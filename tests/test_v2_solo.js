/*
 * V2 — les deux jeux solo refaits : Sudoku et Bonbons.
 * Tests de logique (Node) : chaque bug de l'audit a son contrôle chiffré.
 *
 *   node tests/test_v2_solo.js            (complet)
 *   node tests/test_v2_solo.js sudoku     (une seule partie)
 *   node tests/test_v2_solo.js bonbons
 */
const ROOT = require('path').join(__dirname, '..');
require(ROOT + '/js/games/registry.js');
const sudoku = require(ROOT + '/js/games/sudoku.js');

let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const QUOI = process.argv[2] || 'tout';
function quantile(arr, q) {
  const a = arr.slice().sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(q * (a.length - 1)))];
}
function validSolution(g) {
  for (let u = 0; u < 9; u++) {
    const row = new Set(), col = new Set(), box = new Set();
    for (let k = 0; k < 9; k++) {
      row.add(g[u * 9 + k]);
      col.add(g[k * 9 + u]);
      box.add(g[(Math.floor(u / 3) * 3 + Math.floor(k / 3)) * 9 + (u % 3) * 3 + (k % 3)]);
    }
    if (row.size !== 9 || col.size !== 9 || box.size !== 9) return false;
  }
  return true;
}

/* =====================================================================
 * SUDOKU
 * ===================================================================== */
if (QUOI === 'tout' || QUOI === 'sudoku') {
  console.log('--- Sudoku : 4 niveaux classés par techniques humaines ---');
  const TIERS = { facile: 1, moyen: 1, difficile: 2, expert: 3 };
  const N = 50;
  const bilan = {};
  for (const lvl of ['facile', 'moyen', 'difficile', 'expert']) {
    const times = [], clues = [], techs = {};
    let uniques = 0, bonsNiveaux = 0, valides = 0, coherents = 0, reserve = 0;
    for (let k = 0; k < N; k++) {
      // temps PROCESSEUR du calcul (la machine de test est partagée : l'horloge murale mentirait)
      const c0 = process.cpuUsage();
      const m = sudoku._makePuzzle(lvl, Math.random, 1e9);
      const c1 = process.cpuUsage(c0);
      times.push((c1.user + c1.system) / 1000);
      if (m.reserve) reserve++;
      clues.push(m.clues);
      if (sudoku._countSolutions(m.puzzle, 2) === 1) uniques++;
      if (validSolution(m.solution)) valides++;
      if (m.puzzle.every((v, i) => v === 0 || v === m.solution[i])) coherents++;
      const r = sudoku._rate(m.puzzle); // on re-note de façon indépendante
      if (r.solved && r.tier === TIERS[lvl] && sudoku._convient(lvl, r)) bonsNiveaux++;
      Object.keys(r.used).forEach(t => { techs[t] = (techs[t] || 0) + 1; });
    }
    bilan[lvl] = { p50: quantile(times, 0.5).toFixed(1), p95: quantile(times, 0.95).toFixed(1), max: Math.max(...times).toFixed(1) };
    check(lvl + ' : ' + N + ' grilles à solution unique', uniques === N, uniques);
    check(lvl + ' : solutions valides et indices cohérents', valides === N && coherents === N);
    check(lvl + ' : 100 % des grilles exigent EXACTEMENT les techniques du niveau (palier ' + TIERS[lvl] + ')',
      bonsNiveaux === N, bonsNiveaux);
    console.log('       indices ' + Math.min(...clues) + '–' + Math.max(...clues) + ' · techniques : ' +
      Object.keys(techs).map(t => sudoku._TECH[t].nom + ' ' + Math.round(100 * techs[t] / N) + ' %').join(', '));
    console.log('       génération (Node, temps processeur) : médiane ' + bilan[lvl].p50 + ' ms, 95 % ' +
      bilan[lvl].p95 + ' ms, pire ' + bilan[lvl].max + ' ms' + (reserve ? ' · réserve ×' + reserve : ''));
    // au processeur ×4 tout est ~4 fois plus long : 95 % des grilles en < 60 ms ici (< 240 ms à ×4) ;
    // (budget illimité ici pour mesurer la génération pure ; en jeu, au-delà de 140 ms, la réserve
    // prend le relais — la mesure réelle à ×4 est dans le test navigateur)
    check(lvl + ' : génération rapide (95 % < 60 ms, jamais > 200 ms)',
      quantile(times, 0.95) < 60 && Math.max(...times) < 200, bilan[lvl]);
  }
  check('facile : 38 à 40 cases données', (() => {
    for (let k = 0; k < 10; k++) { const m = sudoku._makePuzzle('facile'); if (m.clues < 38 || m.clues > 40) return false; }
    return true;
  })());
  // bug d'origine : « difficile » contenait des grilles triviales ET des grilles d'expert
  check('difficile : aucune grille triviale (singletons seuls) ni d’expert (X-wing…)', (() => {
    for (let k = 0; k < 40; k++) { const r = sudoku._rate(sudoku._makePuzzle('difficile').puzzle); if (r.tier !== 2) return false; }
    return true;
  })());
  check('expert : jamais de grille résoluble sans technique avancée', (() => {
    for (let k = 0; k < 30; k++) { const r = sudoku._rate(sudoku._makePuzzle('expert').puzzle); if (r.tier !== 3) return false; }
    return true;
  })());
  // le « joueur humain » qui classe les grilles ne se trompe jamais : sur des grilles minimales
  // (les plus dures), chaque chiffre qu'il déduit est celui de la solution, résolue ou non
  check('les techniques humaines ne déduisent jamais un faux chiffre (300 grilles minimales)', (() => {
    const rnd = sudoku._mulberry(5);
    for (let k = 0; k < 300; k++) {
      const sol = sudoku._fullGrid(rnd), r = sudoku._rate(sudoku._dig(sol, 17, rnd).puzzle);
      if (r.grid.some((v, i) => v && v !== sol[i])) return false;
    }
    return true;
  })());
  // réserve de secours : grilles classées, transformées sans changer leur logique
  check('réserve de secours : chaque grille unique et du bon niveau', (() => {
    for (const lvl in sudoku._RESERVE) {
      for (const s of sudoku._RESERVE[lvl]) {
        const g = s.split('').map(c => c === '.' ? 0 : +c);
        if (sudoku._countSolutions(g, 2) !== 1 || !sudoku._convient(lvl, sudoku._rate(g))) return false;
      }
    }
    return true;
  })());
  check('réserve : une grille tirée est transformée, unique, du bon niveau', (() => {
    const rnd = sudoku._mulberry(42);
    for (const lvl of ['facile', 'moyen', 'difficile', 'expert']) {
      for (let k = 0; k < 6; k++) {
        const m = sudoku._deLaReserve(lvl, rnd, 0);
        if (!validSolution(m.solution) || sudoku._countSolutions(m.puzzle, 2) !== 1) return false;
        if (!sudoku._convient(lvl, sudoku._rate(m.puzzle))) return false;
        if (!m.puzzle.every((v, i) => v === 0 || v === m.solution[i])) return false;
      }
    }
    return true;
  })());
  check('budget de temps dépassé → la réserve prend le relais, toujours du bon niveau', (() => {
    const m = sudoku._makePuzzle('expert', Math.random, -1);
    return sudoku._convient('expert', sudoku._rate(m.puzzle)) && sudoku._countSolutions(m.puzzle, 2) === 1;
  })());

  // ---- défi du jour ----
  const d1 = sudoku._makeDaily('2026-09-28'), d1b = sudoku._makeDaily('2026-09-28'), d2 = sudoku._makeDaily('2026-09-29');
  check('défi du jour : la même grille pour tout le monde', d1.puzzle.join('') === d1b.puzzle.join(''));
  check('défi du jour : une autre grille le lendemain', d1.puzzle.join('') !== d2.puzzle.join(''));
  check('défi du jour : niveau du jour respecté, grille unique',
    d1.level === sudoku._niveauDuJour('2026-09-28') && sudoku._convient(d1.level, sudoku._rate(d1.puzzle)) &&
    sudoku._countSolutions(d1.puzzle, 2) === 1, d1.level);
  {
    const st = sudoku.create(['Solo']);
    check('défi du jour : date invalide refusée', !sudoku.apply(st, 0, { t: 'daily', jour: '<img>' }).ok);
    const r = sudoku.apply(st, 0, { t: 'daily', jour: '2026-09-28' });
    check('défi du jour lancé', r.ok && st.daily === '2026-09-28' && st.puzzle.join('') === d1.puzzle.join(''));
  }

  // ---- une partie : notes, notes auto, gomme, annulation illimitée, indice ----
  console.log('--- Sudoku : outils de jeu ---');
  const st = sudoku.create(['Solo']);
  check('niveau expert disponible', sudoku.apply(st, 0, { t: 'level', l: 'expert' }).ok && st.level === 'expert');
  const vides = [];
  st.puzzle.forEach((v, i) => { if (!v) vides.push(i); });
  const a = vides[0], b = vides[1];
  const bonA = st.solution[a], fauxA = bonA % 9 + 1;
  const photo = JSON.stringify({ g: st.grids[0], n: st.notes[0], b: st.bad[0] });
  let r = sudoku.apply(st, 0, { t: 'note', i: a, v: 3 });
  r = sudoku.apply(st, 0, { t: 'note', i: a, v: 7 });
  check('notes au crayon : deux candidats notés', r.ok && st.notes[0][a] === ((1 << 2) | (1 << 6)));
  sudoku.apply(st, 0, { t: 'note', i: a, v: 3 });
  check('note retirée d’un second appui', st.notes[0][a] === (1 << 6));
  r = sudoku.apply(st, 0, { t: 'auto' });
  const cand = (() => {
    let m = 511;
    for (let j = 0; j < 81; j++) {
      if (j === a || !st.grids[0][j]) continue;
      if (Math.floor(j / 9) === Math.floor(a / 9) || j % 9 === a % 9 ||
        (Math.floor(j / 27) === Math.floor(a / 27) && Math.floor((j % 9) / 3) === Math.floor((a % 9) / 3))) {
        m &= ~(1 << (st.grids[0][j] - 1));
      }
    }
    return m;
  })();
  check('notes automatiques : exactement les candidats de chaque case', r.ok && st.notes[0][a] === cand &&
    (st.notes[0][a] & (1 << (bonA - 1))) !== 0);
  r = sudoku.apply(st, 0, { t: 'set', i: a, v: fauxA });
  check('mauvais chiffre : affiché en rouge, erreur comptée', r.ok && st.bad[0][a] === 1 && st.players[0].errors === 1);
  r = sudoku.apply(st, 0, { t: 'erase', i: a });
  check('gomme : le chiffre faux s’efface', r.ok && st.grids[0][a] === 0);
  r = sudoku.apply(st, 0, { t: 'set', i: a, v: bonA });
  check('bon chiffre : juste, et ses notes disparaissent chez les voisines', r.ok && st.bad[0][a] === 0 &&
    st.players[0].filled === 1 && vides.every(j => j === a || !(st.notes[0][j] & (1 << (bonA - 1))) ||
      !(Math.floor(j / 9) === Math.floor(a / 9) || j % 9 === a % 9)));
  check('un chiffre juste ne se change plus (pas d’erreur par mégarde)',
    !sudoku.apply(st, 0, { t: 'set', i: a, v: fauxA }).ok && st.players[0].errors === 1);
  check('case de départ : refus expliqué', /grille de départ/.test(sudoku.apply(st, 0, { t: 'set', i: st.puzzle.findIndex(v => v), v: 1 }).error));
  // annulation illimitée : tout défaire revient à la grille de départ (les erreurs restent comptées)
  for (let k = 0; k < 40; k++) {
    const j = vides[2 + (k % 20)];
    sudoku.apply(st, 0, { t: 'note', i: j, v: 1 + (k % 9) });
  }
  let n = 0;
  while (sudoku.apply(st, 0, { t: 'undo' }).ok) n++;
  check('annulation illimitée : ' + n + ' coups défaits, grille et notes d’origine',
    n >= 45 && JSON.stringify({ g: st.grids[0], n: st.notes[0], b: st.bad[0] }) === photo && st.players[0].filled === 0);
  check('les erreurs ne s’effacent pas en annulant', st.players[0].errors === 1);
  // indice : révèle une case juste, coûte 30 s
  const avant = st.elapsed;
  r = sudoku.apply(st, 0, { t: 'hint', i: b });
  check('indice : la case choisie est révélée, juste et verrouillée', r.ok && st.grids[0][b] === st.solution[b] &&
    st.lock[0][b] === 1 && st.players[0].hints === 1 && st.players[0].filled === 1);
  check('indice : pénalité de 30 s au chrono', st.elapsed - avant >= 30000);
  r = sudoku.apply(st, 0, { t: 'hint' });
  check('indice sans case choisie : une case déductible est révélée', r.ok && st.players[0].hints === 2 && st.players[0].filled === 2);
  // pause : le chrono s'arrête
  sudoku.apply(st, 0, { t: 'pause' });
  const e0 = st.elapsed;
  st.lastTs -= 60000; // une minute passe…
  sudoku.apply(st, 0, { t: 'resume' });
  check('pause : le temps ne court pas', st.elapsed === e0 && st.paused === false);
  // redact : pas de solution côté affichage, mais tout ce qu'il faut pour dessiner
  const red = sudoku.redact(st, 0);
  check('redact : solution masquée, grille, notes et erreurs visibles',
    red.solution === undefined && red.grids[0] && red.notes[0] && red.bad[0]);

  // limite de 3 erreurs → perdu, gagnants = null
  const sl = sudoku.create(['Solo']);
  sudoku.apply(sl, 0, { t: 'level', l: 'facile', err: 3 });
  const vl = sl.puzzle.indexOf(0);
  for (let k = 1; k <= 9 && !sl.finished; k++) if (k !== sl.solution[vl]) sudoku.apply(sl, 0, { t: 'set', i: vl, v: k });
  check('3 erreurs : partie perdue', sl.finished && sl.lost && sl.players[0].errors === 3);
  check('gagnants : null après une défaite', sudoku.gagnants(sl) === null);
  const sn = sudoku.create(['Solo']);
  sudoku.apply(sn, 0, { t: 'level', l: 'facile', err: 0 });
  const vn = sn.puzzle.indexOf(0);
  for (let k = 1; k <= 9; k++) if (k !== sn.solution[vn]) sudoku.apply(sn, 0, { t: 'set', i: vn, v: k });
  check('sans limite : 8 erreurs et la partie continue', !sn.finished && sn.players[0].errors === 8);
  // victoire
  for (let i = 0; i < 81; i++) if (!sn.puzzle[i]) sudoku.apply(sn, 0, { t: 'set', i, v: sn.solution[i] });
  check('grille finie : victoire, gagnants = [0]', sn.finished && sn.players[0].done && JSON.stringify(sudoku.gagnants(sn)) === '[0]');
  check('fin : la vague de validation est annoncée au rendu', sn.fx && sn.fx.win === true);
  check('résumé : temps, erreurs et indices', /Temps/.test(sudoku.summary(sn)) && /Erreurs/.test(sudoku.summary(sn)));
  // une partie enregistrée par l'ancienne version se reprend sans planter
  {
    const m = sudoku._makePuzzle('facile');
    const old = { players: [{ name: 'A', filled: 0, errors: 1, done: false, rank: 0 }], phase: 'play', level: 'moyen',
      puzzle: m.puzzle, solution: m.solution, grids: { 0: m.puzzle.slice() }, toFill: m.puzzle.filter(v => !v).length,
      startTs: Date.now() - 60000, durationSec: 0, finished: false, winner: -1 };
    const i = m.puzzle.indexOf(0);
    const r = sudoku.apply(old, 0, { t: 'set', i, v: m.solution[i] });
    check('ancienne sauvegarde : reprise sans erreur (notes, annulation, chrono ajoutés)',
      r.ok && old.notes && old.undo[0].length === 1 && old.elapsed > 0 && old.players[0].filled === 1);
  }
  // lignes / colonnes / blocs terminés : signalés pour la vague de lumière
  {
    const s2 = sudoku.create(['Solo']);
    sudoku.apply(s2, 0, { t: 'level', l: 'facile' });
    let vu = false;
    for (let i = 0; i < 81 && !vu; i++) {
      if (s2.puzzle[i]) continue;
      sudoku.apply(s2, 0, { t: 'set', i, v: s2.solution[i] });
      if (s2.fx.rows.length || s2.fx.cols.length || s2.fx.boxes.length) vu = true;
    }
    check('ligne / colonne / bloc terminé : signalé au rendu', vu);
  }
}

/* =====================================================================
 * BONBONS
 * ===================================================================== */
if (QUOI === 'tout' || QUOI === 'bonbons') {
  const bb = require(ROOT + '/js/games/bonbons.js');
  const ARC = bb._ARC, ING = bb._ING;
  const rnd = bb._mulberry(2026);
  bb._setRandom(rnd);
  const ri = n => Math.floor(rnd() * n);

  // ---------------------------------------------------------------
  console.log('--- Bonbons : la grille est TOUJOURS stable après un coup (bug 1) ---');
  const COUPS = +(process.env.COUPS || 100000);
  const niveaux = [1, 3, 11, 20, 21, 30, 41, 49, 58, 60, 75, 123, 404];
  let coups = 0, instables = 0, fauxAcceptes = 0, essaisFaux = 0, apresMagique = 0, magiqueInstable = 0;
  let idsDoubles = 0, pertes = 0, melanges = 0, melangesSansPerte = 0, parties = 0, t0 = Date.now();
  const kinds = { match: 0, combo: 0, bomb: 0, wipe: 0 };
  while (coups < COUPS) {
    const st = bb.create(['Solo']);
    bb.apply(st, 0, { t: 'start', lvl: niveaux[parties++ % niveaux.length] });
    const p = st.players[0];
    p.moves = 300;
    while (st.phase === 'play' && coups < COUPS) {
      // des spéciaux injectés au hasard : rayés, enveloppés, sucres magiques
      if (rnd() < 0.3) {
        for (let k = 0; k < 3; k++) {
          const pc = p.board[ri(64)];
          if (pc && pc.t >= 0) { if (rnd() < 0.2) { pc.t = ARC; pc.s = 0; } else pc.s = 1 + ri(3); }
        }
      }
      const E = bb._ctxOf(st, p, null);
      const moves = bb._allMoves(E);
      if (!moves.length) break;
      const speciaux = moves.filter(m => bb._swapKind(E, m[0], m[1]) !== 'match');
      const mv = speciaux.length && rnd() < 0.4 ? speciaux[ri(speciaux.length)] : moves[ri(moves.length)];
      const kind = bb._swapKind(E, mv[0], mv[1]);
      const nAvant = p.board.filter(x => x && x.t !== ING).length;
      const r = bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1], anim: coups % 40 === 0 });
      if (!r.ok) { pertes++; break; }
      kinds[kind]++; coups++;
      if (bb._findRuns(p.board).length) instables++;
      if (kind === 'bomb' || kind === 'wipe') { apresMagique++; if (bb._findRuns(p.board).length) magiqueInstable++; }
      const ids = p.board.filter(Boolean).map(x => x.id);
      if (new Set(ids).size !== ids.length) idsDoubles++;
      if (p.fx && p.fx.shuffled) {
        melanges++;
        const pieces = p.board.filter(x => x && x.t !== ING).length;
        if (pieces > 0 && nAvant > 0) melangesSansPerte++;
      }
      if (st.phase !== 'play') break;
      // l'ancien bug : après un sucre magique, N'IMPORTE QUEL échange était accepté
      for (let e = 0; e < 3; e++) {
        const a = ri(64), dir = [1, -1, 8, -8][ri(4)], b = a + dir;
        if (b < 0 || b >= 64 || (Math.abs(dir) === 1 && (a >> 3) !== (b >> 3))) continue;
        const E2 = bb._ctxOf(st, p, null);
        if (bb._swapKind(E2, a, b)) continue;
        essaisFaux++;
        if (bb.apply(st, 0, { t: 'swap', a, b, anim: false }).ok) fauxAcceptes++;
      }
    }
  }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log('       ' + coups + ' coups en ' + secs + ' s (' + parties + ' parties) : ' + JSON.stringify(kinds) + ', ' + melanges + ' mélanges');
  check('bug 1 : ' + coups + ' coups (spéciaux et combinaisons compris) : aucun alignement en attente', instables === 0 && pertes === 0, { instables, pertes });
  check('bug 1 : après ' + apresMagique + ' sucres magiques joués : grille toujours stable', apresMagique > 1000 && magiqueInstable === 0, { apresMagique, magiqueInstable });
  check('bug 1 : ' + essaisFaux + ' échanges sans alignement tentés : tous refusés', essaisFaux > 10000 && fauxAcceptes === 0, fauxAcceptes);
  check('toutes les combinaisons jouées (rayé/enveloppé entre eux, sucre magique, deux sucres)',
    kinds.combo > 1000 && kinds.bomb > 1000 && kinds.wipe > 20, kinds);
  check('chaque bonbon garde un identifiant unique (animations fiables)', idsDoubles === 0);
  {
    // une partie enregistrée par l'ancienne version (sans objectif ni identifiants)
    const ob = { players: [{ name: 'A', board: bb._buildBoard(5).map(c => ({ t: c.t, s: 0 })), score: 100, moves: 10 }],
      phase: 'play', level: 'aventure', solo: true, soloLvl: 7, types: 5, cible: 2000, coups: 20, startTs: 1, finished: false };
    const r = bb.apply(ob, 0, { t: 'start', lvl: 7 });
    check('ancienne sauvegarde : le niveau repart proprement', r.ok && ob.phase === 'play' && !!ob.goal &&
      ob.players[0].board.every(c => !c || c.id));
  }

  // ---------------------------------------------------------------
  console.log('--- Bonbons : plus de coup possible → mélange animé qui garde les spéciaux (bug 2) ---');
  let okMel = 0, essaisMel = 0, detail = null;
  for (let k = 0; k < 400; k++) {
    const st = bb.create(['Solo']);
    bb.apply(st, 0, { t: 'start', lvl: [1, 2, 41, 11][k % 4] });
    const p = st.players[0];
    // grille morte : damier 2×2 de quatre couleurs (aucun échange ne forme d'alignement)
    const coul = [0, 1, 2, 3, 4].sort(() => rnd() - 0.5);
    for (let i = 0; i < 64; i++) {
      if (!p.board[i]) continue;
      p.board[i] = { t: coul[((i >> 3) % 2) * 2 + (i % 2)], s: 0, id: 1000 + i };
    }
    // 1 à 4 spéciaux non voisins (deux spéciaux voisins feraient un coup)
    const places = [];
    for (let q = 0; q < 40 && places.length < 1 + ri(4); q++) {
      const i = ri(64);
      if (!p.board[i] || places.some(j => Math.abs((j >> 3) - (i >> 3)) + Math.abs((j & 7) - (i & 7)) <= 1)) continue;
      p.board[i].s = 1 + ri(3);
      places.push(i);
    }
    const E0 = bb._ctxOf(st, p, null);
    if (bb._hasMoveE(E0)) continue;
    essaisMel++;
    const avant = p.board.filter(Boolean).map(x => x.id + ':' + x.t + ':' + x.s).sort().join(',');
    const spAvant = p.board.filter(x => x && x.s).map(x => x.t + ':' + x.s).sort().join(',');
    const rec = { steps: [], rows: [], cols: [], bombs: [], pops: [], arc: 0, gain: 0 };
    const E = bb._ctxOf(st, p, rec);
    const fait = bb._ensureMoves(E);
    const apres = p.board.filter(Boolean).map(x => x.id + ':' + x.t + ':' + x.s).sort().join(',');
    const spApres = p.board.filter(x => x && x.s).map(x => x.t + ':' + x.s).sort().join(',');
    const etape = rec.steps.find(s => s.k === 'shuffle');
    const ok = fait && spAvant === spApres && bb._hasMoveE(E) && bb._findRuns(p.board).length === 0 &&
      etape && etape.to.length === p.board.filter(Boolean).length && rec.shuffled === true &&
      (apres === avant || etape.recolor.length > 0); // mêmes bonbons, à d'autres places
    if (ok) okMel++; else if (!detail) detail = { spAvant, spApres, etape: !!etape };
  }
  check('bug 2 : ' + essaisMel + ' grilles mortes : mélange (jamais régénérée), spéciaux conservés, un coup garanti, aucune alignement',
    essaisMel >= 200 && okMel === essaisMel, { okMel, essaisMel, detail });
  check('bug 2 : le mélange est raconté au rendu (message et animation)', melanges > 0 && melangesSansPerte === melanges, { melanges });

  // ---------------------------------------------------------------
  console.log('--- Bonbons : niveaux, objectifs et courbe de difficulté mesurée (bug 3) ---');
  const L = bb._LEVELS_DATA;
  check('60 niveaux dessinés à la main', L.length === 60);
  const types = {};
  L.forEach(d => { types[d.g] = (types[d.g] || 0) + 1; });
  check('objectifs variés : points, gelée, meringues, récolte, noisettes (≥ 6 niveaux chacun)',
    ['score', 'jelly', 'blocks', 'collect', 'ingr'].every(t => types[t] >= 6), types);
  // le joueur « meilleur coup immédiat »
  function joue(n) {
    const st = bb.create(['Bot']);
    bb.apply(st, 0, { t: 'start', lvl: n });
    bb.apply(st, 0, { t: 'go' });
    const p = st.players[0];
    while (st.phase === 'play') {
      const mv = bb._meilleurCoup(st, p);
      if (!mv) break;
      bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1], anim: false });
    }
    return { won: !!(st.res && st.res.won), score: p.score, gagnants: bb.gagnants(st), res: st.res };
  }
  const SIMS = +(process.env.SIMS || 40);
  const taux = [], ecarts = [];
  let gOk = true, finale1 = [];
  const etoiles60 = [0, 0, 0]; // réussites, ≥★★, ★★★ sur les 60 niveaux dessinés
  const t1 = Date.now();
  // les couples boss / respiration se jouent trois fois plus (leur écart est l'objet du contrôle)
  const couples = [10, 11, 20, 21, 30, 31, 40, 41, 50, 51];
  for (let n = 1; n <= 60; n++) {
    let w = 0;
    const nb = couples.includes(n) ? SIMS * 3 : SIMS;
    for (let k = 0; k < nb; k++) {
      const r = joue(n);
      if (r.won) { w++; etoiles60[0]++; if (r.res.stars >= 2) etoiles60[1]++; if (r.res.stars >= 3) etoiles60[2]++; }
      if (JSON.stringify(r.gagnants) !== (r.won ? '[0]' : 'null')) gOk = false;
      if (n === 1 && r.won) finale1.push(L[0].m - (r.res.bonusCoups || 0)); // coups joués avant d'atteindre la cible
    }
    taux.push(w / nb);
    ecarts.push(Math.abs(w / nb - bb._tauxVise(n)));
  }
  for (let m = 0; m < 6; m++) {
    const t = taux.slice(m * 10, m * 10 + 10);
    console.log('       monde ' + (m + 1) + ' : ' + t.map(x => String(Math.round(x * 100)).padStart(3)).join(' ') +
      '   moyenne ' + Math.round(100 * t.reduce((a, b) => a + b) / 10) + ' %');
  }
  console.log('       (' + SIMS + ' parties simulées par niveau, ' + ((Date.now() - t1) / 1000).toFixed(0) + ' s)');
  const moy = m => taux.slice(m * 10, m * 10 + 10).reduce((a, b) => a + b) / 10;
  check('niveau 1 : réussi ≥ 85 % du temps', taux[0] >= 0.85, taux[0]);
  check('la difficulté monte régulièrement : moyenne de chaque monde < celle du précédent',
    [1, 2, 3, 4, 5].every(m => moy(m) < moy(m - 1)), [0, 1, 2, 3, 4, 5].map(m => +moy(m).toFixed(2)));
  check('respiration après chaque boss : le 1er niveau d’un monde est plus facile que le boss',
    [1, 2, 3, 4, 5].every(m => taux[m * 10] > taux[m * 10 - 1]), [1, 2, 3, 4, 5].map(m => [taux[m * 10 - 1], taux[m * 10]]));
  const souffles = [5, 15, 25, 35, 45, 55].map(i => taux[i] - (taux[i - 1] + taux[i + 1]) / 2);
  check('respiration de mi-monde : plus facile que ses voisins (en moyenne)', souffles.reduce((a, b) => a + b) / 6 > 0.03,
    souffles.map(x => +x.toFixed(2)));
  check('mesuré ≈ visé : écart moyen ≤ 9 points, aucun niveau à plus de 30 points',
    ecarts.reduce((a, b) => a + b) / 60 <= 0.09 && Math.max(...ecarts) <= 0.3, { moyen: +(ecarts.reduce((a, b) => a + b) / 60).toFixed(3), max: +Math.max(...ecarts).toFixed(2) });
  check('aucun niveau impossible (tous réussis au moins 15 % du temps)', Math.min(...taux) >= 0.15, Math.min(...taux));
  finale1.sort((a, b) => a - b);
  const med1 = finale1[Math.floor(finale1.length / 2)];
  check('niveau 1 : une cible qui se mérite (atteinte en médiane au ' + med1 + 'e coup sur ' + L[0].m + ', au moins 45 %)', med1 >= 0.45 * L[0].m, finale1.length);
  check('gagnants() : [0] si le niveau est réussi, null sinon', gOk);
  {
    // les trois étoiles sont à portée : seuils posés sur les réussites du bot (85 % valent ★★, 55 % valent ★★★)
    const e2 = Math.round(100 * etoiles60[1] / etoiles60[0]), e3 = Math.round(100 * etoiles60[2] / etoiles60[0]);
    check('les 60 niveaux dessinés : ★★ pour ' + e2 + ' % des réussites du bot, ★★★ pour ' + e3 + ' % (visé 85 % et 55 %, à 7 points près)',
      Math.abs(e2 - 85) <= 7 && Math.abs(e3 - 55) <= 7, etoiles60);
    // … et niveau par niveau : ★★ au-dessus de l'objectif, ★★★ au-dessus de ★★ sans être hors de portée
    const tordus = [];
    for (let n = 1; n <= 60; n++) {
      const d = bb._levelDef(n), bas = d.g === 'score' ? d.n : 0;
      if (!(d.s[1] > bas && d.s[2] > d.s[1] && d.s[2] <= 2.6 * d.s[1])) tordus.push(n + ':' + d.s.join('/'));
    }
    check('les 60 niveaux dessinés : seuils croissants, ★★★ jamais à plus de 2,6 fois ★★', tordus.length === 0, tordus);
  }

  // niveaux générés : jamais de boucle, difficulté tenue
  const vus = new Set();
  let doublons = 0, typesSuite = 0, prec = '';
  for (let n = 61; n <= 1060; n++) {
    const d = bb._levelDef(n), cle = JSON.stringify(d);
    if (vus.has(cle)) doublons++;
    vus.add(cle);
    if (d.g === prec) typesSuite++;
    prec = d.g;
  }
  check('1000 niveaux générés (61 à 1060) tous différents, sans boucle', doublons === 0, doublons);
  check('niveaux générés : l’objectif change d’un niveau à l’autre (rares répétitions)', typesSuite < 150, typesSuite);
  check('ancienne boucle tous les 105 niveaux disparue', JSON.stringify(bb._levelDef(54)) !== JSON.stringify(bb._levelDef(159)) &&
    JSON.stringify(bb._levelDef(70)) !== JSON.stringify(bb._levelDef(175)));
  // de 61 à 1060, chaque niveau généré a été calibré par simulation ; au-delà, le modèle prend le relais
  const mesureNiveaux = (liste, nb) => liste.map(n => {
    let w = 0;
    for (let k = 0; k < nb; k++) if (joue(n).won) w++;
    return w / nb;
  });
  const echantillon = [61, 66, 75, 90, 110, 141, 170, 205, 260, 333, 402, 480, 555, 600, 777, 888, 1001, 1060];
  const tg = mesureNiveaux(echantillon, 60);
  console.log('       niveaux générés calibrés ' + echantillon.map((n, k) => n + ':' + Math.round(tg[k] * 100) + '%').join(' '));
  const moyG = tg.reduce((a, b) => a + b) / tg.length;
  check('niveaux générés (61 à 1060) : réussis de 10 à 90 % du temps, moyenne entre 30 et 65 %',
    tg.every(x => x >= 0.1 && x <= 0.9) && moyG >= 0.3 && moyG <= 0.65, { moyG: +moyG.toFixed(2) });
  const auDela = [1100, 1234, 1500, 2026, 3333];
  const tm = mesureNiveaux(auDela, 30);
  console.log('       au-delà (modèle) ' + auDela.map((n, k) => n + ':' + Math.round(tm[k] * 100) + '%').join(' '));
  check('au-delà de 1060 (modèle ajusté) : aucun niveau impossible ni gratuit (8 à 97 %)', tm.every(x => x >= 0.08 && x <= 0.97), tm);

  // ---------------------------------------------------------------
  console.log('--- Bonbons : sucre final (objectif rempli avant la fin des coups) ---');
  // un niveau joué au « meilleur coup », avec le film du dernier coup
  function joueFilm(n, graine) {
    bb._setRandom(bb._mulberry(graine));
    const st = bb.create(['Bot']);
    bb.apply(st, 0, { t: 'start', lvl: n });
    bb.apply(st, 0, { t: 'go' });
    const p = st.players[0];
    let avant = null;
    while (st.phase === 'play') {
      const mv = bb._meilleurCoup(st, p);
      if (!mv) break;
      avant = { moves: p.moves, score: p.score };
      bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1] });
    }
    return { st, p, res: st.res, avant, steps: (p.fx && p.fx.steps) || [] };
  }
  function partieAvecBonus(n) {
    for (let g = 1; g < 60; g++) { const r = joueFilm(n, 1000 * n + g); if (r.res && r.res.won && r.res.bonusCoups > 0) return r; }
    return null;
  }
  function etoilesAttendues(st, score) { return score >= st.stars[2] ? 3 : score >= st.stars[1] ? 2 : 1; }
  [[1, 'niveau à points'], [3, 'niveau de gelée'], [4, 'niveau de récolte'], [11, 'niveau de meringues'], [21, 'niveau de noisettes']].forEach(([n, nom]) => {
    const r = partieAvecBonus(n);
    check(nom + ' (' + n + ') : objectif rempli avec des coups en réserve, le niveau s’arrête aussitôt', !!r && r.st.phase === 'result' &&
      r.res.bonusCoups === r.avant.moves - 1, r && { coups: r.avant.moves, bonusCoups: r.res.bonusCoups });
    if (!r) return;
    const iFinal = r.steps.findIndex(s => s.k === 'final');
    const fin = r.steps[iFinal] || {};
    check(nom + ' : tous les coups restants partent en sucre final (compteur à 0)', r.p.moves === 0 && fin.n === r.res.bonusCoups);
    const ids = (fin.cells || []).map(c => c[1]), nb = r.res.bonusCoups;
    const suite = r.steps.slice(iFinal + 1), vagues = suite.filter(s => s.k === 'clear');
    const temps = vagues.filter(s => s.fin === 2), salve = Math.max(1, Math.ceil(ids.length / bb._FINAL.temps));
    // chaque coup restant change un bonbon ordinaire en spécial : rayé, et enveloppé un coup sur quatre
    check(nom + ' : chaque coup restant change un bonbon en bonbon spécial (rayé, enveloppé un coup sur quatre)', ids.length === nb &&
      new Set(ids).size === ids.length && fin.cells.every((c, k) => (k % 4 === 3 ? c[2] === 3 : (c[2] === 1 || c[2] === 2)) && c[0] >= 0 && c[0] < 64),
    { coups: nb, cases: ids.length, sortes: (fin.cells || []).map(c => c[2]).join('') });
    // la chaîne : tous éclatent, chacun à son tour (l'explosion d'un autre ne l'emporte pas), et le combo monte
    const partis = id => vagues.some(s => s.pops.some(pp => pp[1] === id));
    const combos = temps.map(s => s.wave);
    check(nom + ' : les spéciaux éclatent en chaîne, chacun à son tour (' + temps.length + ' temps, combos ' + combos.join(' ') + ')',
      ids.every(partis) && temps.length >= 1 && temps.length <= bb._FINAL.temps &&
      temps.every(s => s.pops.filter(pp => ids.includes(pp[1])).length <= salve) &&
      vagues.every(s => s.fin >= 1 && s.transform.length === 0), { temps: temps.length, salve });
    check(nom + ' : le combo part de ×1, monte à chaque temps et ne dépasse pas ×' + bb._FINAL.combo, combos[0] === 1 &&
      combos.every((c, k) => k === 0 || c > combos[k - 1] || c === bb._FINAL.combo) && Math.max(...vagues.map(s => s.wave)) <= bb._FINAL.combo &&
      (nb < 2 || Math.max(...vagues.map(s => s.wave)) >= 2), combos);
    const bouquet = r.steps[r.steps.length - 1];
    check(nom + ' : le film se termine sur le total du bonus (bouquet), aucun spécial n’attend plus son tour',
      bouquet.k === 'bouquet' && bouquet.total === r.res.bonus && bouquet.n === nb && r.p.board.every(pc => !pc || !pc.g), bouquet);
    const ptsFilm = r.steps.slice(iFinal).reduce((a, s) => a + ((s.k === 'clear' || s.k === 'exit' || s.k === 'final') ? (s.pts || 0) : 0), 0);
    const fixe = 1000 * nb + 100 * nb * (nb - 1) / 2;
    check(nom + ' : chaque coup en réserve rapporte sa part, un peu plus grosse à chaque coup (1 000, 1 100… soit ' + fixe + ' pts), en plus de la chaîne',
      fin.pts === fixe && r.res.bonus > fin.pts, { fixe: fin.pts, attendu: fixe, bonus: r.res.bonus, coups: nb });
    check(nom + ' : le bonus est compté (' + r.res.bonus + ' pts) et le film le montre en entier', r.res.bonus > 0 && ptsFilm === r.res.bonus &&
      r.res.score === r.p.score, { bonus: r.res.bonus, ptsFilm });
    check(nom + ' : les étoiles comptent le bonus', r.res.stars === etoilesAttendues(r.st, r.p.score), { stars: r.res.stars, score: r.p.score, seuils: r.st.stars });
    check(nom + ' : le film montre le sucre final APRÈS le dernier échange', iFinal > r.steps.findIndex(s => s.k === 'swap'));
  });
  // niveau raté : pas de sucre final
  let rate = null;
  for (let g = 1; g < 200 && !rate; g++) { const r = joueFilm(59, 7000 + g); if (r.res && !r.res.won) rate = r; }
  check('niveau raté : aucun sucre final', !!rate && rate.res.bonusCoups === 0 && rate.res.bonus === 0 && !rate.steps.some(s => s.k === 'final'));
  // la cible tombe au tout dernier coup : réussi, sans bonus
  {
    bb._setRandom(bb._mulberry(9001));
    const st = bb.create(['A']);
    bb.apply(st, 0, { t: 'start', lvl: 1 });
    bb.apply(st, 0, { t: 'go' });
    const p = st.players[0];
    p.moves = 1;
    p.score = st.goal.n - 30;
    const mv = bb._meilleurCoup(st, p);
    bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1] });
    check('cible atteinte au tout dernier coup : réussi, sans sucre final', st.phase === 'result' && st.res.won && st.res.stars >= 1 &&
      st.res.bonusCoups === 0 && st.res.bonus === 0 && !p.fx.steps.some(x => x.k === 'final'), st.res);
  }
  // plus on finit tôt, plus le bonus est gros : à plateau identique, un coup de plus en réserve rapporte plus
  {
    let croissant = 0, essais = 0;
    const somme = [0, 0, 0];
    for (let g = 0; g < 30; g++) {
      const bonus = [2, 6, 10].map(reserve => {
        bb._setRandom(bb._mulberry(5100 + g));
        const st = bb.create(['A']);
        bb.apply(st, 0, { t: 'start', lvl: 1 });
        bb.apply(st, 0, { t: 'go' });
        const p = st.players[0];
        p.moves = reserve + 1;
        p.score = st.goal.n - 30;
        const mv = bb._meilleurCoup(st, p);
        bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1], anim: false });
        return st.res && st.res.won ? st.res.bonus : null;
      });
      if (bonus.some(x => x === null)) continue;
      essais++;
      bonus.forEach((b, i) => { somme[i] += b; });
      if (bonus[0] < bonus[1] && bonus[1] < bonus[2]) croissant++;
    }
    const moy = somme.map(x => Math.round(x / Math.max(1, essais)));
    // (le combo tient aux coups en réserve, pas à la chance : une cascade chanceuse renverse rarement l'ordre)
    check('sucre final : 2, 6 puis 10 coups en réserve → bonus moyen ' + moy.join(' < ') + ', croissant sur ' + croissant + '/' + essais + ' plateaux',
      essais >= 20 && croissant >= 0.85 * essais && moy[0] < moy[1] && moy[1] < moy[2]);
    // (avant la chaîne : 7 982 pts en moyenne pour 6 coups en réserve, sur ces mêmes graines)
    check('sucre final : le bonus distribué a au moins doublé (6 coups en réserve : ' + moy[1] + ' pts, contre 7 982 avant)', moy[1] >= 2 * 7982, moy);
  }
  // la chaîne : les spéciaux se posent sur des lignes et des colonnes différentes, et attendent leur tour
  {
    let lignes = 0, presque = 0, tours = 0, parties = 0, pire = 0, tempsMax = 0, restes = 0, combo8 = 0;
    for (let g = 0; g < 24; g++) {
      for (const reserve of [8, 20]) {
        bb._setRandom(bb._mulberry(8200 + g));
        const st = bb.create(['A']);
        bb.apply(st, 0, { t: 'start', lvl: 1 });
        bb.apply(st, 0, { t: 'go' });
        const p = st.players[0];
        p.moves = reserve + 1;
        p.score = st.goal.n - 30;
        const mv = bb._meilleurCoup(st, p);
        bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1] });
        if (!st.res || !st.res.won) continue;
        const steps = p.fx.steps, fin = steps.find(x => x.k === 'final'), ids = fin.cells.map(c => c[1]);
        const vagues = steps.slice(steps.indexOf(fin) + 1).filter(x => x.k === 'clear'), temps = vagues.filter(x => x.fin === 2);
        const salve = Math.ceil(ids.length / bb._FINAL.temps);
        if (reserve === 8) {
          parties++;
          // (un spécial déjà sur le plateau peut occuper la dernière case libre : 7 lignes ou colonnes au pire)
          const nl = new Set(fin.cells.map(c => Math.floor(c[0] / 8))).size, nc = new Set(fin.cells.map(c => c[0] % 8)).size;
          if (nl === 8 && nc === 8) lignes++;
          if (nl >= 7 && nc >= 7) presque++;
          if (Math.max(...vagues.map(x => x.wave)) === 8) combo8++;
        }
        temps.forEach(x => { pire = Math.max(pire, x.pops.filter(pp => ids.includes(pp[1])).length - salve); });
        tempsMax = Math.max(tempsMax, temps.length);
        if (ids.every(id => vagues.some(x => x.pops.some(pp => pp[1] === id)))) tours++;
        if (p.board.some(pc => pc && pc.g)) restes++;
      }
    }
    check('sucre final, 8 coups en réserve : 8 spéciaux sur 8 lignes et 8 colonnes différentes (' + lignes + '/' + parties + ', jamais moins de 7), le combo atteint ×8 (' + combo8 + '/' + parties + ')',
      parties >= 20 && lignes >= 0.8 * parties && presque === parties && combo8 === parties, { parties, lignes, presque, combo8 });
    check('sucre final : un spécial n’est jamais emporté par l’explosion d’un autre (au plus une salve par temps, ' + tempsMax + ' temps au plus), tous finissent par éclater',
      pire <= 0 && tempsMax <= bb._FINAL.temps && tours >= 2 * parties - 2 && restes === 0, { pire, tempsMax, tours, restes });
  }
  // un coup de plus en réserve n'écourte pas la chaîne : au-delà de 8 coups, les salves se
  // répartissent sur tous les temps, l'excédent au dernier (9, 17 ou 25 coups ne rapportent pas
  // moins que 8, 16 ou 24) ; 150 parties par réserve, pour mesurer une moyenne et non un hasard
  {
    const mesure = reserve => {
      let bonus = 0, temps = 0, nb = 0;
      for (let g = 0; g < 150; g++) {
        bb._setRandom(bb._mulberry(8600 + g));
        const st = bb.create(['A']);
        bb.apply(st, 0, { t: 'start', lvl: 1 });
        bb.apply(st, 0, { t: 'go' });
        const p = st.players[0];
        p.moves = reserve + 1;
        p.score = st.goal.n - 30;
        const mv = bb._meilleurCoup(st, p);
        bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1] });
        if (!st.res || !st.res.won) continue;
        nb++;
        bonus += st.res.bonus;
        temps += p.fx.steps.filter(x => x.k === 'clear' && x.fin === 2).length;
      }
      return { reserve, nb, bonus: Math.round(bonus / Math.max(1, nb)), temps: +(temps / Math.max(1, nb)).toFixed(2) };
    };
    const paires = [[8, 9], [16, 17], [24, 25]].map(([a, b]) => [mesure(a), mesure(b)]);
    check('sucre final : un coup de plus en réserve n’écourte pas la chaîne ni le bonus (' +
      paires.map(([x, y]) => x.reserve + ' → ' + y.reserve + ' coups : ' + x.temps + ' → ' + y.temps + ' temps, ' + x.bonus + ' → ' + y.bonus + ' pts').join(' ; ') + ')',
    paires.every(([x, y]) => x.nb >= 110 && y.nb >= 110 && y.bonus > x.bonus && y.temps >= x.temps - 0.3 && y.temps <= bb._FINAL.temps), paires);
  }
  // une partie sauvegardée avant le recalage reprend avec les seuils d'étoiles du jour
  {
    bb._setRandom(bb._mulberry(77));
    const st = bb.create(['A']);
    bb.apply(st, 0, { t: 'start', lvl: 1 });
    bb.apply(st, 0, { t: 'go' });
    st.stars = [7600, 14200, 19000];
    delete st.vEt;
    const p = st.players[0];
    const mv = bb._meilleurCoup(st, p);
    bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1], anim: false });
    const d1 = bb._levelDef(1);
    check('ancienne sauvegarde : seuils d’étoiles relus au premier coup', JSON.stringify(st.stars) === JSON.stringify([d1.n, d1.s[1], d1.s[2]]), st.stars);
    // … et la partie en cours de la version précédente (elle porte le numéro d'avant) :
    // au premier coup comme sur « Jouer ! »
    const version = st.vEt;
    [['au premier coup', true], ['sur « Jouer ! »', false]].forEach(([quand, enJeu]) => {
      bb._setRandom(bb._mulberry(78));
      const stB = bb.create(['A']);
      bb.apply(stB, 0, { t: 'start', lvl: 1 });
      if (enJeu) bb.apply(stB, 0, { t: 'go' });
      stB.stars = [7600, 19300, 23500];
      stB.vEt = version - 1;
      if (enJeu) { const m = bb._meilleurCoup(stB, stB.players[0]); bb.apply(stB, 0, { t: 'swap', a: m[0], b: m[1], anim: false }); }
      else bb.apply(stB, 0, { t: 'go' });
      check('sauvegarde de la version précédente (seuils n° ' + (version - 1) + ') : seuils du jour relus ' + quand,
        version >= 3 && stB.vEt === version && JSON.stringify(stB.stars) === JSON.stringify([d1.n, d1.s[1], d1.s[2]]), { stars: stB.stars, vEt: stB.vEt });
    });
    // partie lancée sur un plan retiré depuis (1608 : 5 couleurs et 27 coups à l'époque) :
    // les seuils sont recalculés pour la partie jouée, pas pris au plan qui l'a remplacé
    const st2 = bb.create(['A']);
    bb.apply(st2, 0, { t: 'start', lvl: 1608 });
    st2.types = 5; st2.coups = 27; st2.players[0].moves = 27;
    st2.stars = [0, 1, 2];
    delete st2.vEt;
    bb.apply(st2, 0, { t: 'go' });
    const base = bb._MODELE.score['5-0'][0] * 27, mu = bb._MULT_ETOILES['blocks-5'];
    const attendu = [0, Math.round(base * mu[0] / 100) * 100, Math.round(base * mu[1] / 100) * 100];
    const d1608 = bb._levelDef(1608);
    check('ancienne sauvegarde d’un plan retiré (1608) : seuils recalculés pour la partie jouée (' + attendu.slice(1).join(' / ') + ')',
      JSON.stringify(st2.stars) === JSON.stringify(attendu) && (d1608.c !== 5 || d1608.m !== 27) && d1608.s[1] !== attendu[1], { stars: st2.stars, attendu, d: [d1608.c, d1608.m, d1608.s] });
  }
  // barre d'étoiles du bandeau : trois marqueurs toujours lisibles, la jauge atteint chacun à son seuil
  {
    let pire = 99, horsBarre = 0, recule = 0, decale = 0;
    for (let n = 1; n <= 3000; n++) {
      const d = bb._levelDef(n), st = [d.g === 'score' ? d.n : 0, d.s[1], d.s[2]];
      const seuils = [st[0] || Math.round(st[1] * 0.6), st[1], st[2]], pos = bb._placesEtoiles(seuils, Math.max(1, st[2]));
      pire = Math.min(pire, pos[1] - pos[0], pos[2] - pos[1]);
      if (pos[0] < 2 || pos[2] > 96) horsBarre++;
      let prec = -1;
      for (let k = 0; k <= 40; k++) { const j = bb._jaugeEtoiles(Math.round(st[2] * 1.1 * k / 40), seuils, pos); if (j < prec || j < 0 || j > 100) recule++; prec = j; }
      if (bb._jaugeEtoiles(seuils[0], seuils, pos) !== pos[0] || bb._jaugeEtoiles(seuils[1], seuils, pos) !== pos[1] ||
        bb._jaugeEtoiles(seuils[2], seuils, pos) !== 100 || bb._jaugeEtoiles(0, seuils, pos) !== 0) decale++;
    }
    // 18 % de 96 px : les étoiles de 15 px ne se chevauchent pas (écrit en dur : le test surveille la constante)
    check('barre d’étoiles (niveaux 1 à 3000) : marqueurs écartés d’au moins 18 % de la barre (pire : ' + pire + '), jamais hors de la barre',
      bb._ECART_ETOILES >= 18 && pire >= 18 && horsBarre === 0, { pire, horsBarre, ecart: bb._ECART_ETOILES });
    check('barre d’étoiles : la jauge ne recule jamais et atteint chaque étoile au moment où son seuil est franchi', recule === 0 && decale === 0, { recule, decale });
  }
  // niveaux générés : aucun plan qui ne tiendrait pas (anciens murs 783, 1608, 1638, 1842…)
  {
    let rejetes = 0;
    for (let n = 61; n <= 3000; n++) { const d = bb._levelDef(n); if (!bb._planJouable(d.plan, d.c, d.g)) rejetes++; }
    check('niveaux générés 61 à 3000 : chaque plan tient (les cases réalimentées portent toujours un échange)', rejetes === 0, rejetes);
    // noisettes : la noisette peut rester coincée en haut d'une colonne (ancien 4802)
    const d4802 = bb._levelDef(4802), brut4802 = bb._genLevel(4802, true);
    check('noisette coincée en haut d’une colonne (ancien 4802) : plan retiré, le nouveau tient',
      !bb._planJouable(brut4802.plan, brut4802.c, 'ingr') && bb._planJouable(d4802.plan, d4802.c, 'ingr') && d4802.plan.join('/') !== brut4802.plan.join('/'));
    // de 61 à 1060, la valeur calibrée vaut pour le plan sur lequel elle a été mesurée :
    // aucun plan de la table n'est remplacé en silence (les plans retirés y sont inscrits)
    let remplaces = [];
    for (let n = 61; n <= 1060; n++) if (bb._levelDef(n).plan.join('/') !== bb._genLevel(n, true).plan.join('/')) remplaces.push(n);
    check('niveaux 61 à 1060 : chaque plan joué est celui de la table de calibrage', remplaces.length === 0, remplaces);
    const recales = [93, 272, 783, 980];
    const tr = mesureNiveaux(recales, 60);
    console.log('       plans retirés puis recalés ' + recales.map((n, k) => n + ':' + Math.round(tr[k] * 100) + '%').join(' '));
    check('plans retirés de la table (93, 272, 783, 980) : recalés, réussis de 10 à 90 % du temps', tr.every(x => x >= 0.1 && x <= 0.9), tr);
    const murs = [272, 783, 1355, 1608, 1638, 1686, 1842, 2129, 2186, 2248, 2414, 2420, 2480, 2843, 2907, 4802];
    let fige = 0, bloques = 0, gagnes = 0, parties = 0;
    murs.forEach(n => {
      for (let g = 0; g < 4; g++) {
        bb._setRandom(bb._mulberry(60 + 7 * g + n));
        const st2 = bb.create(['A']);
        bb.apply(st2, 0, { t: 'start', lvl: n });
        if (st2.phase === 'play') bb.apply(st2, 0, { t: 'go' });
        const p2 = st2.players[0];
        let tours = 0;
        while (st2.phase === 'play' && tours++ < 90) { const mv = bb._meilleurCoup(st2, p2); if (!mv) break; bb.apply(st2, 0, { t: 'swap', a: mv[0], b: mv[1], anim: false }); }
        parties++;
        if (st2.phase === 'play') fige++;
        if (st2.res && st2.res.bloque) bloques++;
        if (st2.res && st2.res.won) gagnes++;
      }
    });
    check('anciens murs (' + murs.length + ' niveaux qui se bloquaient) : jamais figés ni bloqués, ' + gagnes + '/' + parties + ' réussis', fige === 0 && bloques === 0 && gagnes >= parties * 0.15, { fige, bloques, gagnes });
  }
  // filet : un plateau qui ne peut plus bouger ne reste jamais figé
  {
    // une partie figée par une ancienne version (plateau sans échange) : « Jouer ! » la mélange
    bb._setRandom(bb._mulberry(5));
    const st = bb.create(['A']);
    bb.apply(st, 0, { t: 'start', lvl: 1 });
    const p = st.players[0];
    let motif = null;
    for (let a = 1; a < 5 && !motif; a++) for (let b = 1; b < 5 && !motif; b++) {
      p.board.forEach((pc, i) => { pc.t = (Math.floor(i / 8) * a + (i % 8) * b) % 5; pc.s = 0; });
      if (!bb._findRuns(p.board).length && !bb._hasMoveE(bb._ctxOf(st, p, null))) motif = [a, b];
    }
    bb.apply(st, 0, { t: 'go' });
    check('ancienne partie figée : « Jouer ! » mélange le plateau, qui redevient jouable', !!motif && st.phase === 'play' && bb._hasMoveE(bb._ctxOf(st, p, null)), motif);
    // un plateau sans échange possible par construction : le niveau se termine, sans compter de défaite
    const st3 = bb.create(['A']);
    bb.apply(st3, 0, { t: 'start', lvl: 1 });
    st3.holes = st3.holes.map((x, i) => (i === 0 || i === 9 || i === 18 || i === 27) ? 0 : 1);
    st3.players[0].board = st3.players[0].board.map((pc, i) => st3.holes[i] ? null : pc);
    bb.apply(st3, 0, { t: 'go' });
    check('plateau sans aucun échange possible : niveau terminé (« bloqué »), pas compté comme une défaite',
      st3.phase === 'result' && !st3.res.won && st3.res.bloque === true && bb.bilan(st3) === null, { phase: st3.phase, res: st3.res });
  }
  const LS = L.map((d, i) => ({ d, n: i + 1 })).filter(x => x.d.g === 'score');
  check('niveaux à points : étoiles croissantes (cible < ★★ < ★★★)', LS.every(x => x.d.s[0] === x.d.n && x.d.n < x.d.s[1] && x.d.s[1] < x.d.s[2]));
  // niveaux générés : seuils aux multiplicateurs de leur groupe (type d'objectif, nombre de couleurs)
  let gen = 0, genOk = 0;
  for (let n = 61; n <= 1500; n++) {
    const d = bb._levelDef(n), mu = bb._MULT_ETOILES[d.g + '-' + d.c];
    const base = d.g === 'score' ? d.n : bb._MODELE.score[d.c + '-0'][0] * d.m + (d.g === 'ingr' ? 1000 * d.n : 0);
    gen++;
    if (mu && d.s[0] === (d.g === 'score' ? d.n : 0) && d.s[1] === Math.round(base * mu[0] / 100) * 100 && d.s[2] === Math.round(base * mu[1] / 100) * 100 &&
      d.s[1] < d.s[2] && (d.g !== 'score' || d.n < d.s[1])) genOk++;
  }
  check('niveaux générés : ★★ et ★★★ aux multiplicateurs de leur groupe (type, couleurs), croissants (' + gen + ' niveaux)', genOk === gen, { gen, genOk });
  // chaque groupe est recalé sur le sucre final en chaîne : 85 % des réussites du bot valent ★★, 55 % valent ★★★
  // (jamais plus dur qu'avant : la gelée à 5 couleurs, déjà à 90 % et 61 %, garde sa part)
  {
    const AVANT = {};
    ['score-5', 'score-6', 'jelly-5', 'jelly-6', 'collect-5', 'collect-6', 'blocks-5', 'blocks-6', 'ingr-5', 'ingr-6'].forEach(k => { AVANT[k] = [85, 55]; });
    AVANT['jelly-5'] = [90, 61];
    const parGroupe = {};
    for (let n = 61; n <= 3000; n++) { const d = bb._levelDef(n), k = d.g + '-' + d.c; (parGroupe[k] = parGroupe[k] || []).push(n); }
    const ecarts = [];
    let pire = 0;
    Object.keys(AVANT).forEach(k => {
      const liste = parGroupe[k] || [];
      let w = 0, s2 = 0, s3 = 0;
      for (let q = 0; q < 16 && liste.length; q++) {
        const n = liste[Math.floor(q * liste.length / 16)];
        for (let g = 0; g < 10; g++) {
          bb._setRandom(bb._mulberry(33000 + 101 * g + n));
          const r = joue(n);
          if (!r.won) continue;
          w++; if (r.res.stars >= 2) s2++; if (r.res.stars >= 3) s3++;
        }
      }
      const e2 = Math.round(100 * s2 / w) - AVANT[k][0], e3 = Math.round(100 * s3 / w) - AVANT[k][1];
      ecarts.push(k + ' ' + (e2 >= 0 ? '+' : '') + e2 + '/' + (e3 >= 0 ? '+' : '') + e3);
      pire = Math.max(pire, Math.abs(e2), Math.abs(e3));
    });
    console.log('       écart des parts ★★/★★★ par groupe (points) : ' + ecarts.join(' · '));
    check('niveaux générés : dans chaque groupe (type, couleurs), ★★ pour 85 % et ★★★ pour 55 % des réussites (90 % et 61 % en gelée à 5 couleurs), à 15 points près', pire <= 15, pire);
    // la gelée à 5 couleurs ne durcit pas, même pour une réussite serrée (sans bonus) : ses multiplicateurs
    // restent ceux d'avant le recalage (1,48 et 2,01 fois la base)
    const mj = bb._MULT_ETOILES['jelly-5'];
    check('gelée à 5 couleurs : étoiles jamais plus dures qu’avant le recalage (multiplicateurs ' + mj.join(' et ') + ', au plus 1,48 et 2,01)', mj[0] <= 1.48 && mj[1] <= 2.01, mj);
  }
  // les trois étoiles sont à portée (elles étaient trop rares : ★★★ pour 15 à 20 % des réussites avant le recalage)
  bb._setRandom(bb._mulberry(4242));
  let gW = 0, g2 = 0, g3 = 0;
  LS.forEach(x => {
    for (let k = 0; k < 40; k++) {
      const r = joue(x.n);
      if (!r.won) continue;
      gW++;
      if (r.res.stars >= 2) g2++;
      if (r.res.stars >= 3) g3++;
    }
  });
  check('niveaux à points : ★★ pour ' + Math.round(100 * g2 / gW) + ' % des réussites du bot, ★★★ pour ' + Math.round(100 * g3 / gW) + ' % (visé 85 % et 55 %, à 10 points près)',
    Math.abs(g2 / gW - 0.85) <= 0.1 && Math.abs(g3 / gW - 0.55) <= 0.1, { gW, g2, g3 });
  // bien jouer paie : un joueur plus fort (il joue chaque échange en entier, cascades comprises, sur
  // 2 tirages de pluie à lui) atteint la cible plus tôt et gagne nettement plus d'étoiles que le bot
  {
    const priv = bb._mulberry(424242);
    let jeu = null;
    const fort = (st, p) => {
      const E = bb._ctxOf(st, p, null);
      let best = null, bv = -1;
      for (const mv of bb._allMoves(E)) {
        let tot = 0;
        for (let k = 0; k < 2; k++) {
          const c = GG.clone(st);
          bb._setRandom(priv);
          if (!bb.apply(c, 0, { t: 'swap', a: mv[0], b: mv[1], anim: false }).ok) { tot = -1e9; break; }
          tot += c.players[0].score - p.score;
        }
        bb._setRandom(jeu);
        if (tot > bv) { bv = tot; best = mv; }
      }
      return best;
    };
    const T = { bot: [0, 0, 0], fort: [0, 0, 0] };
    LS.forEach(x => {
      for (let k = 0; k < 30; k++) {
        for (const qui of ['bot', 'fort']) {
          jeu = bb._mulberry(61000 + 37 * k + x.n);
          bb._setRandom(jeu);
          const st = bb.create(['A']);
          bb.apply(st, 0, { t: 'start', lvl: x.n });
          bb.apply(st, 0, { t: 'go' });
          const p = st.players[0];
          while (st.phase === 'play') { const mv = qui === 'fort' ? fort(st, p) : bb._meilleurCoup(st, p); if (!mv) break; bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1], anim: false }); }
          if (!st.res || !st.res.won) continue;
          T[qui][0]++;
          if (st.res.stars >= 2) T[qui][1]++;
          if (st.res.stars >= 3) T[qui][2]++;
        }
      }
    });
    const pc = (t, i) => Math.round(100 * t[i] / t[0]);
    // (les ★★ plafonnent : 85 % des réussites du bot les valent déjà ; l'écart se lit sur les ★★★ et sur les réussites)
    check('bien jouer paie : joueur fort ' + T.fort[0] + ' réussites, ≥★★ ' + pc(T.fort, 1) + ' % / ★★★ ' + pc(T.fort, 2) + ' % ; bot ' + T.bot[0] + ' réussites, ' +
      pc(T.bot, 1) + ' % / ' + pc(T.bot, 2) + ' % (plus de réussites, plus de ★★, au moins 10 points d’avance sur les ★★★)',
      T.fort[0] > T.bot[0] && pc(T.fort, 1) > pc(T.bot, 1) && pc(T.fort, 2) >= pc(T.bot, 2) + 10, T);
  }
  // la course à plusieurs n'est pas touchée : la cible atteinte, on joue tous ses coups
  {
    bb._setRandom(bb._mulberry(99));
    const st = bb.create(['A', 'B']);
    bb.apply(st, 0, { t: 'level', l: 'facile' });
    const p = st.players[0];
    while (p.moves > 0 && p.score < st.cible) { const mv = bb._meilleurCoup(st, p); if (!mv) break; bb.apply(st, 0, { t: 'swap', a: mv[0], b: mv[1], anim: false }); }
    check('course à plusieurs : la cible atteinte ne coupe pas la partie (le meilleur score gagne)', p.score >= st.cible && p.moves > 0 &&
      st.phase === 'play' && !st.finished && !st.players[0].fx.bonusMoves, { score: p.score, moves: p.moves });
  }
  bb._setRandom(null);
}

console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nTests V2 solo OK.');
process.exit(failures ? 1 : 0);
