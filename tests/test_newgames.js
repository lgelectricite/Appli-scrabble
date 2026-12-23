const ROOT = require('path').join(__dirname, '..');
/* Tests : Quiz, Le Plus Proche, 8 américain, Discussion. */
require(ROOT + '/js/games/registry.js');
const quiz = require(ROOT + '/js/games/quiz.js');
const proche = require(ROOT + '/js/games/proche.js');
const huit = require(ROOT + '/js/games/huit.js');
const chat = require(ROOT + '/js/games/chat.js');

let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}

/* ================= QUIZ ================= */
console.log('--- Quiz ---');
{
  const B = quiz._BANK;
  check('banque : au moins 5 000 questions', B.length >= 5000, B.length);
  check('thèmes : 21 thèmes de 130 questions ou plus (et « Depuis 2016 »)',
    quiz._THEMES.filter(t => t.id !== 'melange' && t.id !== 'recent' && quiz._themeCount(t.id) >= 130).length >= 21 &&
    quiz._themeCount('recent') >= 130,
    quiz._THEMES.map(t => t.id + ':' + quiz._themeCount(t.id)).join(' '));
  check('banque : 7 champs partout (thème connu, niveau 1 à 3)', B.every(e => {
    const p = e.split('|');
    return p.length === 7 && /^[123]r?$/.test(p[6]) && quiz._THEMES.some(t => t.id === p[5] && t.id !== 'melange' && t.id !== 'recent');
  }), B.find(e => { const p = e.split('|'); return p.length !== 7 || !/^[123]r?$/.test(p[6]); }));
  check('banque : pas de doublon de question', new Set(B.map(e => e.split('|')[0])).size === B.length);
  check('banque : quatre réponses distinctes', B.every(e => {
    const p = e.split('|');
    return new Set([p[1], p[2], p[3], p[4]].map(x => x.toLowerCase())).size === 4 && p.slice(1, 5).every(x => x.trim());
  }));
  check('banque : apostrophes typographiques (aucune apostrophe droite)', B.every(e => e.indexOf("'") === -1));
  const niv = [1, 2, 3].map(n => B.filter(e => e.split('|')[6][0] === String(n)).length);
  check('trois niveaux : au moins 10 % de questions difficiles', niv[2] >= B.length * 0.1 && niv[0] > 0 && niv[1] > 0, niv);
  const rec = B.filter(e => /r$/.test(e.split('|')[6])).length;
  check('au moins 150 questions récentes (depuis 2016)', rec >= 150, rec);
  const jamel = B.find(e => /Jamel Debbouze/.test(e) && /série H/.test(e));
  check('la série H : Jamel Debbouze est le standardiste', jamel && jamel.split('|')[1] === 'Un standardiste', jamel);

  let g = quiz.create(['A', 'B', 'C']);
  check('phase de réglages', g.phase === 'setup');
  check('réglages réservés à l’hôte', !quiz.apply(g, 1, { t: 'go', opts: { th: 'melange' } }).ok);
  check('réponse avant le lancement refusée', !quiz.apply(g, 0, { t: 'answer', i: 0 }).ok);
  check('thème inconnu refusé', !quiz.apply(g, 0, { t: 'go', opts: { th: 'bidule' } }).ok);
  check('nombre de questions invalide refusé', !quiz.apply(g, 0, { t: 'go', opts: { nb: 7 } }).ok);
  check('chrono invalide refusé', !quiz.apply(g, 0, { t: 'go', opts: { chrono: 15 } }).ok);
  let res = quiz.apply(g, 0, { t: 'go', opts: { th: 'melange', diff: 'progressif', nb: 10, chrono: 20 } });
  check('lancement : 10 questions et un chrono de 20 s (échéance dans l’état)',
    res.ok && g.qs.length === 10 && g.phase === 'question' && g.ech && g.ech.fin - g.debut === 20000 &&
    res.timer && res.timer.action.t === 'expire' && res.timer.ms >= 20000, [res, g.ech]);
  check('difficulté progressive : du facile au difficile',
    g.qs[0].niv === 1 && g.qs[9].niv === 3 && g.qs.every((q, k) => k === 0 || q.niv >= g.qs[k - 1].niv), g.qs.map(q => q.niv).join(''));
  check('la bonne réponse est bien indexée', g.qs.every(q => {
    const src = B.find(e => e.split('|')[0] === q.q);
    return src && q.choices[q.correct] === src.split('|')[1] && q.choices.length === 4;
  }));
  // B juste en 5 s, A faux, C juste en 10 s
  const c0 = g.qs[0].correct;
  g.debut = Date.now() - 5000;
  quiz.apply(g, 1, { t: 'answer', i: c0 });
  check('re-réponse refusée', !quiz.apply(g, 1, { t: 'answer', i: (c0 + 1) % 4 }).ok);
  let red = quiz.redact(g, 0);
  check('réseau : bonnes réponses masquées', red.qs.every(q => q.correct === undefined));
  check('réseau : les questions à venir ne circulent pas', red.qs[5].q === undefined && red.qs[0].q === g.qs[0].q);
  check('réseau : réponse d’autrui masquée, drapeau visible',
    typeof red.players[1].answer !== 'number' && red.players[1].hasAnswered === true && red.players[0].hasAnswered === false);
  red = quiz.redact(g, 1);
  check('compteur d’attente juste (bug « 4/4 ») : 1 réponse sur 3',
    red.players.filter(p => p.hasAnswered).length === 1 && red.players[1].answer === c0);
  check('aucun point avant la révélation', g.players[1].score === 0);
  quiz.apply(g, 0, { t: 'answer', i: (c0 + 1) % 4 });
  g.debut = Date.now() - 10000;
  quiz.apply(g, 2, { t: 'answer', i: c0 });
  check('révélation dès la dernière réponse', g.phase === 'reveal' && g.reveal.correct === c0 && g.ech === null);
  check('points dégressifs : 875 en 5 s, 750 en 10 s, 0 si faux',
    g.players[1].score === 875 && g.players[2].score === 750 && g.players[0].score === 0, g.players.map(p => p.score));
  check('le plus rapide est désigné', g.reveal.premier === 1);
  check('réponse tardive refusée', !quiz.apply(g, 0, { t: 'answer', i: c0 }).ok);
  check('révélation visible sur le réseau', quiz.redact(g, 2).reveal.correct === c0);
  check('seul l’hôte enchaîne', !quiz.apply(g, 1, { t: 'next', k: 0 }).ok);
  res = quiz.apply(g, 0, { t: 'next', k: 0 });
  check('question suivante : réponses remises à zéro, nouveau chrono',
    g.idx === 1 && g.phase === 'question' && g.players.every(p => p.answer === -1) && res.timer, g.idx);
  check('double appui sur « suivant » sans effet', quiz.apply(g, 0, { t: 'next', k: 0 }).ok && g.idx === 1 && g.phase === 'question');
  // série : B et C répondent juste immédiatement → bonus de série
  const c1 = g.qs[1].correct;
  g.debut = Date.now();
  quiz.apply(g, 1, { t: 'answer', i: c1 });
  quiz.apply(g, 2, { t: 'answer', i: (c1 + 1) % 4 });
  // A absent : le chrono tranche
  check('fin de chrono prématurée ignorée', quiz.apply(g, -1, { t: 'expire', k: g.ech.k }).ok && g.phase === 'question');
  check('fin de chrono périmée ignorée', quiz.apply(g, -1, { t: 'expire', k: 'q0:0' }).ok && g.phase === 'question');
  g.ech.fin = Date.now() - 10;
  quiz.apply(g, -1, { t: 'expire', k: g.ech.k });
  check('chrono écoulé : on révèle sans l’absent (bug de l’absent)', g.phase === 'reveal' && g.reveal.pourquoi === 'temps');
  check('série : 2 bonnes réponses d’affilée = +100 de bonus', g.reveal.gains[1] >= 1000 && g.players[1].serie === 2, g.reveal.gains);
  check('série cassée par une erreur', g.players[2].serie === 0);
  quiz.apply(g, 0, { t: 'next', k: 1 });
  // l'hôte passe sans attendre
  quiz.apply(g, 1, { t: 'answer', i: 0 });
  check('« ne plus attendre » : réservé à l’hôte', !quiz.apply(g, 1, { t: 'skip', k: g.ech.k }).ok);
  check('« ne plus attendre » : l’hôte révèle', quiz.apply(g, 0, { t: 'skip', k: g.ech.k }).ok && g.phase === 'reveal');
  // le robot ne répond jamais plus vite que la réalité
  quiz.apply(g, 0, { t: 'next', k: 2 });
  g.debut = Date.now() - 4000;
  quiz.apply(g, 1, { t: 'answer', i: 0, dt: 0 });
  check('temps de réponse jamais inférieur au temps réel', g.players[1].t >= 4000, g.players[1].t);
  // partie jusqu'au bout
  while (!g.finished) {
    if (g.phase === 'question') { g.players.forEach((p, i) => { if (p.answer === -1) quiz.apply(g, i, { t: 'answer', i: g.qs[g.idx].correct }); }); }
    if (g.phase === 'reveal') quiz.apply(g, 0, { t: 'next', k: g.idx });
  }
  check('partie finie après la 10e question', g.finished === true && quiz.over(g));
  check('podium et classement', /🥇/.test(quiz.summary(g)) && /🏆/.test(quiz.summary(g)));
  const top = Math.max(...g.players.map(p => p.score));
  const gg = quiz.gagnants(g);
  check('gagnants : le meilleur score (ou [] si égalité)',
    Array.isArray(gg) && (gg.length === 0 || g.players[gg[0]].score === top), gg);

  // ----- mode animateur : un téléphone, aucun passage -----
  let a = quiz.create(['Léa', 'Marc', 'Nina']);
  res = quiz.apply(a, 0, { t: 'go', opts: { th: 'cinema', mode: 'animateur', chrono: 0 } });
  check('animateur : lancé sans chrono', res.ok && !res.timer && a.ech === null && a.opts.mode === 'animateur');
  check('animateur : l’écran reste chez l’animateur (aucun passage)', quiz.viewerOf(a) === 0);
  check('animateur : seul l’animateur note', !quiz.apply(a, 1, { t: 'answer', i: 0, pour: 1 }).ok);
  const ca = a.qs[0].correct;
  quiz.apply(a, 0, { t: 'answer', i: ca, pour: 0 });
  quiz.apply(a, 0, { t: 'answer', i: ca, pour: 1 });
  quiz.apply(a, 0, { t: 'answer', i: (ca + 1) % 4, pour: 2 });
  quiz.apply(a, 0, { t: 'answer', i: (ca + 1) % 4, pour: 2 });   // retouché : effacé
  check('animateur : retoucher une forme efface la réponse', a.players[2].answer === -1);
  quiz.apply(a, 0, { t: 'answer', i: (ca + 2) % 4, pour: 2 });
  check('animateur : pas de révélation automatique (on peut corriger)', a.phase === 'question' && quiz.viewerOf(a) === 0);
  check('animateur : les réponses notées restent visibles', quiz.redact(a, 0).players[1].answer === ca);
  quiz.apply(a, 0, { t: 'skip' });
  check('animateur : révélation, 1 000 points par bonne réponse',
    a.phase === 'reveal' && a.players[0].score === 1000 && a.players[1].score === 1000 && a.players[2].score === 0, a.players.map(p => p.score));
  check('animateur : les robots ne jouent pas', quiz.bot(JSON.parse(JSON.stringify(a)), 1) === null);

  // ----- chacun son tour : réponses secrètes -----
  let h = quiz.create(['A', 'B', 'C']);
  quiz.apply(h, 0, { t: 'go', opts: { mode: 'secret', chrono: 20 } });
  check('chacun son tour : sans chrono', h.opts.chrono === 0 && h.ech === null);
  quiz.apply(h, 0, { t: 'answer', i: 0 });
  check('chacun son tour : l’écran passe au suivant', quiz.viewerOf(h) === 1);
  quiz.apply(h, 1, { t: 'answer', i: 1 });
  quiz.apply(h, 2, { t: 'answer', i: 2 });
  check('chacun son tour : la révélation reste chez le dernier (pas de passage inutile)',
    h.phase === 'reveal' && quiz.viewerOf(h) === 2);
  check('chacun son tour : le dernier peut enchaîner', quiz.apply(h, 2, { t: 'next', k: 0 }).ok && h.idx === 1);
  check('chacun son tour : l’ordre tourne', quiz.viewerOf(h) === 1);

  // ----- solo -----
  let s1 = quiz.create(['Solo']);
  quiz.apply(s1, 0, { t: 'go', opts: { mode: 'animateur' } });
  check('seul : toujours au chrono', s1.opts.mode === 'chrono' && s1.ech);
  s1.players[0].bons = 6; s1.qs.length = 10;
  check('solo : gagné à 5 bonnes réponses sur 10 ou plus', JSON.stringify(quiz.gagnants(s1)) === '[0]');
  s1.players[0].bons = 3;
  check('solo : perdu en dessous', quiz.gagnants(s1) === null);
  check('égalité : aucun gagnant', JSON.stringify(quiz.gagnants({ players: [{ score: 5 }, { score: 5 }], qs: [] })) === '[]');

  // ----- niveaux de l'ordinateur : mesure -----
  const mesure = {};
  ['facile', 'moyen', 'difficile'].forEach(nv => {
    let pts = 0, justes = 0, nq = 0;
    for (let k = 0; k < 40; k++) {
      const st = quiz.create(['🤖 x', '🤖 y']);
      quiz.apply(st, 0, { t: 'go', opts: { nb: 10, diff: 'moyen' } });
      while (!st.finished) {
        if (st.phase === 'question') {
          for (let i = 0; i < 2; i++) { const ac = quiz.bot(JSON.parse(JSON.stringify(st)), i, { niveau: nv }); if (ac) quiz.apply(st, i, ac); }
        } else quiz.apply(st, 0, { t: 'next', k: st.idx });
      }
      st.players.forEach(p => { pts += p.score; justes += p.bons; nq += 10; });
    }
    mesure[nv] = { pts: Math.round(pts / nq), justes: Math.round(100 * justes / nq) };
  });
  console.log('    ordinateur (points par question, % juste) : ' + JSON.stringify(mesure));
  check('niveaux de l’ordinateur réellement différents',
    mesure.facile.pts < mesure.moyen.pts && mesure.moyen.pts < mesure.difficile.pts, mesure);
  check('« difficile » fait transpirer : plus de 80 % de bonnes réponses, plus de 800 points par question',
    mesure.difficile.justes >= 80 && mesure.difficile.pts >= 800, mesure.difficile);

  // ----- une partie reprise d'une ancienne version -----
  const vieux = { players: [{ name: 'A', score: 10, answer: -1 }, { name: 'B', score: 0, answer: -1 }],
    qs: [{ q: 'x', choices: ['a', 'b', 'c', 'd'], correct: 0 }, { q: 'y', choices: ['a', 'b', 'c', 'd'], correct: 1 }],
    theme: 'melange', idx: 0, phase: 'reveal', order: [], reveal: { correct: 0, first: -1, answers: [0, 1] }, gameTs: 1, finished: false };
  check('reprise d’une partie V1 : elle continue', quiz.apply(vieux, 0, { t: 'next' }).ok && vieux.idx === 1 && vieux.phase === 'question');
}

/* ================= LE PLUS PROCHE ================= */
console.log('--- Le Plus Proche ---');
{
  const B = proche._BANK;
  check('banque : au moins 150 questions', B.length >= 150, B.length);
  check('banque : réponse entière, unité, source et catégorie partout', B.every(e => {
    const p = e.split('|');
    return p.length === 5 && /^\d+$/.test(p[1]) && p[2] && p[3].length >= 3 && proche._CATEGORIES[p[4]];
  }), B.find(e => { const p = e.split('|'); return p.length !== 5 || !/^\d+$/.test(p[1]); }));
  check('banque : pas de doublon', new Set(B.map(e => e.split('|')[0])).size === B.length);
  let g = proche.create(['A', 'B', 'C']);
  check('phase de réglages', g.phase === 'setup');
  check('réglages réservés à l’hôte', !proche.apply(g, 1, { t: 'go', opts: {} }).ok);
  check('estimation avant le lancement refusée', !proche.apply(g, 0, { t: 'guess', n: '5' }).ok);
  check('nombre de manches invalide refusé', !proche.apply(g, 0, { t: 'go', opts: { nb: 7 } }).ok);
  let res = proche.apply(g, 0, { t: 'go', opts: { nb: 8, chrono: 45 } });
  check('lancement : 8 manches, chrono de 45 s (échéance dans l’état)',
    res.ok && g.qs.length === 8 && g.phase === 'guess' && g.ech.fin - g.debut === 45000 && res.timer && res.timer.action.t === 'expire');
  check('tirage varié : jamais deux fois la même catégorie d’affilée, au plus une date',
    g.qs.every((q, k) => k === 0 || q.cat !== g.qs[k - 1].cat) && g.qs.filter(q => q.unit === 'année').length <= 1,
    g.qs.map(q => q.cat).join(' '));
  // question connue pour mesurer les points
  g.qs[0] = { q: 'Test', a: 1000, unit: 'm', src: 'Source test', cat: 'geo' };
  check('estimation invalide refusée', !proche.apply(g, 0, { t: 'guess', n: 'abc' }).ok && !proche.apply(g, 0, { t: 'guess', n: '-5' }).ok);
  check('espaces et points de milliers acceptés', proche._lireNombre('1 000') === 1000 && proche._lireNombre('2.500') === 2500);
  proche.apply(g, 0, { t: 'guess', n: '1000' });
  check('estimation déjà donnée refusée', !proche.apply(g, 0, { t: 'guess', n: '5' }).ok);
  let red = proche.redact(g, 1);
  check('réseau : réponse et source masquées pendant la manche', red.qs[0].a === undefined && red.qs[0].src === undefined);
  check('réseau : manches à venir masquées', red.qs[3].q === undefined);
  check('réseau : estimations d’autrui masquées, drapeau visible', red.players[0].guess === null && red.players[0].hasGuessed === true);
  check('compteur d’attente juste : 1 estimation sur 3', red.players.filter(p => p.hasGuessed).length === 1);
  proche.apply(g, 1, { t: 'guess', n: '1500' });
  g.debut -= 1000;
  proche.apply(g, 2, { t: 'guess', n: '2500' });
  check('révélation dès la dernière estimation', g.phase === 'reveal' && g.reveal.answer === 1000 && g.reveal.src === 'Source test');
  check('points selon la distance : exact 100 + 30 + 50, à mi-chemin 50, au-delà du double 0',
    g.players[0].score === 180 && g.players[1].score === 50 && g.players[2].score === 0, g.players.map(p => p.score));
  check('la réponse circule après la révélation', proche.redact(g, 2).qs[0].a === 1000);
  check('dates : 25 ans d’écart = 50 points', proche._points(1842, { a: 1817, unit: 'année' }) === 50 &&
    proche._points(1900, { a: 1817, unit: 'année' }) === 0);
  check('seul l’hôte enchaîne', !proche.apply(g, 1, { t: 'next', k: 0 }).ok);
  res = proche.apply(g, 0, { t: 'next', k: 0 });
  check('manche suivante, estimations remises à zéro', res.ok && g.idx === 1 && g.players.every(p => p.guess === null) && res.timer);
  check('double appui sur « suivant » sans effet', proche.apply(g, 0, { t: 'next', k: 0 }).ok && g.idx === 1);
  // un absent : le chrono tranche
  proche.apply(g, 0, { t: 'guess', n: String(g.qs[1].a) });
  check('fin de chrono prématurée ignorée', proche.apply(g, -1, { t: 'expire', k: g.ech.k }).ok && g.phase === 'guess');
  g.ech.fin = Date.now() - 10;
  proche.apply(g, -1, { t: 'expire', k: g.ech.k });
  check('chrono écoulé : on révèle sans les absents (0 point)', g.phase === 'reveal' && g.reveal.gains[1] === 0 && g.reveal.gains[0] >= 180);
  proche.apply(g, 0, { t: 'next', k: 1 });
  proche.apply(g, 1, { t: 'guess', n: '3' });
  check('« ne plus attendre » réservé à l’hôte', !proche.apply(g, 1, { t: 'skip', k: g.ech.k }).ok);
  check('« ne plus attendre » : l’hôte révèle', proche.apply(g, 0, { t: 'skip', k: g.ech.k }).ok && g.phase === 'reveal');
  while (!g.finished) {
    if (g.phase === 'guess') g.players.forEach((p, i) => { if (p.guess === null) proche.apply(g, i, { t: 'guess', n: String(g.qs[g.idx].a + i) }); });
    else proche.apply(g, 0, { t: 'next', k: g.idx });
  }
  check('partie finie après 8 manches', g.finished === true && proche.over(g));
  check('podium final', /🥇/.test(proche.summary(g)) && /🏆/.test(proche.summary(g)));
  const gg2 = proche.gagnants(g);
  check('gagnants : le meilleur score', Array.isArray(gg2) && (gg2.length === 0 || g.players[gg2[0]].score === Math.max(...g.players.map(p => p.score))));

  // ----- un seul téléphone : on se le passe -----
  let h = proche.create(['A', 'B', 'C']);
  proche.apply(h, 0, { t: 'go', opts: { mode: 'secret', chrono: 45 } });
  check('un téléphone : pas de chrono', h.opts.chrono === 0 && h.ech === null);
  proche.apply(h, 0, { t: 'guess', n: '10' });
  check('un téléphone : l’écran passe au suivant', proche.viewerOf(h) === 1);
  proche.apply(h, 1, { t: 'guess', n: '20' });
  proche.apply(h, 2, { t: 'guess', n: '30' });
  check('un téléphone : la révélation reste chez le dernier', h.phase === 'reveal' && proche.viewerOf(h) === 2);
  check('un téléphone : le dernier peut enchaîner', proche.apply(h, 2, { t: 'next', k: 0 }).ok && h.idx === 1);

  // ----- niveaux de l'ordinateur -----
  const mes = {};
  ['facile', 'moyen', 'difficile'].forEach(nv => {
    let pts = 0, n = 0;
    for (let k = 0; k < 60; k++) {
      const st = proche.create(['🤖 x', '🤖 y']);
      proche.apply(st, 0, { t: 'go', opts: { nb: 10 } });
      while (!st.finished) {
        if (st.phase === 'guess') { for (let i = 0; i < 2; i++) { const a = proche.bot(JSON.parse(JSON.stringify(st)), i, { niveau: nv }); if (a) proche.apply(st, i, a); } }
        else proche.apply(st, 0, { t: 'next', k: st.idx });
      }
      st.players.forEach(p => { pts += p.score; n += 10; });
    }
    mes[nv] = Math.round(pts / n);
  });
  console.log('    ordinateur (points par manche) : ' + JSON.stringify(mes));
  check('niveaux de l’ordinateur réellement différents', mes.facile < mes.moyen && mes.moyen < mes.difficile, mes);

  // ----- reprise d'une partie V1 -----
  const v1 = { players: [{ name: 'A', score: 3, guess: null }, { name: 'B', score: 0, guess: null }],
    qs: [{ q: 'x', a: 10, unit: 'm' }, { q: 'y', a: 20, unit: 'm' }], idx: 0, phase: 'guess', reveal: null, finished: false };
  proche.apply(v1, 0, { t: 'guess', n: '10' });
  proche.apply(v1, 1, { t: 'guess', n: '12' });
  check('reprise d’une partie V1 : elle continue', v1.phase === 'reveal' && proche.apply(v1, 0, { t: 'next' }).ok && v1.idx === 1);
}

/* ================= 8 AMÉRICAIN ================= */
console.log('--- 8 américain ---');
g = huit.create(['A', 'B']);
check('2 joueurs : 7 cartes chacun', g.players.every(p => p.hand.length === 7));
check('première carte visible ≠ 8', g.discard[0].r !== '8');
check('52 cartes en tout', g.pile.length + 14 + 1 === 52, g.pile.length);
g = huit.create(['A', 'B', 'C', 'D']);
check('4 joueurs : 5 cartes chacun', g.players.every(p => p.hand.length === 5));
check('hors tour refusé', !huit.apply(g, (g.current + 1) % 4, { t: 'draw' }).ok);
// main truquée pour tester les effets
g = huit.create(['A', 'B', 'C']);
// main truquée : on neutralise aussi l'effet éventuel de la 1re carte (un 2 retourné)
g.current = 0; g.dir = 1; g.pending2 = 0;
g.discard = [{ r: '5', s: '♠' }];
g.players[0].hand = [{ r: '5', s: '♥' }, { r: 'V', s: '♠' }, { r: 'A', s: '♠' },
  { r: '2', s: '♠' }, { r: '8', s: '♦' }, { r: '9', s: '♦' }];
check('carte injouable refusée (9♦ sur 5♠)', !huit.apply(g, 0, { t: 'play', i: 5 }).ok);
check('même valeur acceptée (5♥ sur 5♠)', huit.apply(g, 0, { t: 'play', i: 0 }).ok);
check('le tour passe', g.current === 1);
// Valet : saute un joueur
g.current = 0; g.discard.push({ r: '7', s: '♠' });
huit.apply(g, 0, { t: 'play', i: 0 }); // V♠ sur 7♠
check('valet : saute le joueur suivant', g.current === 2, g.current);
// As : change le sens
g.current = 0; g.dir = 1; g.discard.push({ r: '3', s: '♠' });
huit.apply(g, 0, { t: 'play', i: 0 }); // A♠
check('as : sens inversé', g.dir === -1 && g.current === 2, [g.dir, g.current]);
// 2 : pioche cumulable
g.current = 0; g.dir = 1; g.discard.push({ r: '6', s: '♠' });
huit.apply(g, 0, { t: 'play', i: 0 }); // 2♠
check('2 : +2 en attente', g.pending2 === 2 && g.current === 1);
g.players[1].hand.unshift({ r: '2', s: '♥' });
huit.apply(g, 1, { t: 'play', i: 0 }); // 2♥ empilé
check('2 empilé : +4 en attente', g.pending2 === 4 && g.current === 2);
const before2 = g.players[2].hand.length;
check('seul un 2 est jouable sous pénalité',
  !huit.apply(g, 2, { t: 'play', i: g.players[2].hand.findIndex(c => c.r !== '2' && c.r !== '8') }).ok ||
  g.players[2].hand.every(c => c.r === '2' || c.r === '8'));
huit.apply(g, 2, { t: 'draw' });
check('pioche de pénalité : +4 cartes et tour passé',
  g.players[2].hand.length === before2 + 4 && g.pending2 === 0 && g.current === 0);
// 8 : couleur obligatoire
g.current = 0;
g.players[0].hand = [{ r: '8', s: '♦' }, { r: '9', s: '♦' }];
check('8 sans couleur refusé', !huit.apply(g, 0, { t: 'play', i: 0 }).ok);
check('8 avec couleur accepté', huit.apply(g, 0, { t: 'play', i: 0, suit: '♥' }).ok);
check('couleur imposée retenue', g.chosenSuit === '♥');
check('la couleur imposée s’applique',
  huit._playable(g, { r: '4', s: '♥' }) && !huit._playable(g, { r: '4', s: '♠' }));
// pioche simple puis passe
g.current = 1; g.hasDrawn = false;
check('passer sans piocher refusé', !huit.apply(g, 1, { t: 'pass' }).ok);
const b1 = g.players[1].hand.length;
huit.apply(g, 1, { t: 'draw' });
check('pioche : +1 carte, on reste au joueur', g.players[1].hand.length === b1 + 1 && g.current === 1);
check('seconde pioche refusée', !huit.apply(g, 1, { t: 'draw' }).ok);
huit.apply(g, 1, { t: 'pass' });
check('passe après pioche', g.current === 2);
// victoire et score
g = huit.create(['A', 'B']);
g.current = 0; g.pending2 = 0;
g.discard = [{ r: '5', s: '♠' }];
g.players[0].hand = [{ r: '5', s: '♦' }];
g.players[1].hand = [{ r: '8', s: '♠' }, { r: 'R', s: '♥' }, { r: '7', s: '♣' }, { r: 'A', s: '♦' }];
huit.apply(g, 0, { t: 'play', i: 0 });
check('main vide : manche gagnée', g.finished && g.winner === 0);
check('score = 50+10+7+1 = 68', g.players[0].score === 68, g.players[0].score);
check('nouvelle manche réservée à l’hôte', !huit.apply(g, 1, { t: 'again' }).ok);
huit.apply(g, 0, { t: 'again' });
check('redistribution, scores conservés', g.manche === 2 && !g.finished &&
  g.players[0].score === 68 && g.players.every(p => p.hand.length === 7));
// redact : mains et pioche secrètes
const redH = huit.redact(g, 0);
check('ma main visible, la sienne non',
  Array.isArray(redH.players[0].hand) && redH.players[1].hand === undefined &&
  redH.players[1].cards === 7);
check('pioche cachée (seul le compte circule)',
  redH.pile === undefined && typeof redH.pileCount === 'number' && redH.discard.length === 1);
// rebattage quand la pioche est vide
g = huit.create(['A', 'B']);
g.discard = g.discard.concat(g.pile.splice(0, g.pile.length)); // pioche vidée
const totalBefore = g.discard.length + g.players[0].hand.length + g.players[1].hand.length;
const got = huit._drawCards(g, 0, 2);
check('défausse rebattue pour repiocher', got === 2 && g.discard.length === 1 &&
  g.discard.length + g.pile.length + g.players[0].hand.length + g.players[1].hand.length === totalBefore);

/* ================= MOTS FLÉCHÉS (V2) ================= */
console.log('--- Mots fléchés ---');
require(ROOT + '/js/games/fleches-data.js');
const fleches = require(ROOT + '/js/games/fleches.js');
const FL_PF = fleches._PAR_FORCE;
check('au moins 1 000 grilles par force (' + FL_PF + ')', FL_PF >= 1000);
// intégrité : VRAIS fléchés — grille pleine, définitions dans les cases,
// chaque flèche part de la case voisine du mot, croisements cohérents
let flBad = 0, flDef = 0, flTotal = 0, flPerdues = 0, flCells = 0, flTrop = 0;
const flTailles = [];
for (let f = 1; f <= 5; f++) {
  for (let gn = 0; gn < 12; gn++) {
    const grid = fleches._grille(f, gn);
    if (!grid) { flBad++; continue; }
    if (gn === 0) flTailles.push(grid.w * grid.h);
    const NC = grid.w * grid.h, W = grid.w;
    flCells += NC;
    const cellMap = {};
    const defCells = {};
    for (const w of grid.mots) {
      flTotal++;
      if (w.def) flDef++;
      // la case-définition est bien la voisine du départ (droite ou coudée)
      const attendu = { hd: w.cells[0] - 1, hc: w.cells[0] - W, vd: w.cells[0] - W, vc: w.cells[0] - 1 }[w.fleche];
      if (attendu !== w.defCell || w.defCell < 0 || (w.dir === 'h') !== (w.fleche[0] === 'h')) flBad++;
      defCells[w.defCell] = (defCells[w.defCell] || 0) + 1;
      w.cells.forEach((c, k) => {
        if (c < 0 || c >= NC) flBad++;
        if (cellMap[c] && cellMap[c] !== w.w[k]) flBad++;
        cellMap[c] = w.w[k];
      });
    }
    // une case-définition n'est jamais une lettre, et porte 1 ou 2 définitions
    for (const dc in defCells) { if (cellMap[dc]) flBad++; if (defCells[dc] > 2) flTrop++; }
    // grille PLEINE : chaque case est une lettre d’un mot ou une case-définition utilisée
    for (let c = 0; c < NC; c++) if (!cellMap[c] && !defCells[c]) flPerdues++;
    // toute suite de 2+ lettres correspond à un mot déclaré (rien d'accidentel)
    const runs = [];
    for (let r = 0; r < grid.h; r++) {
      let c = 0;
      while (c < W) {
        if (!cellMap[r * W + c]) { c++; continue; }
        let txt = ''; const s0 = c;
        while (c < W && cellMap[r * W + c]) { txt += cellMap[r * W + c]; c++; }
        if (txt.length >= 2) runs.push(txt + '@' + (r * W + s0) + 'h');
      }
    }
    for (let c = 0; c < W; c++) {
      let r = 0;
      while (r < grid.h) {
        if (!cellMap[r * W + c]) { r++; continue; }
        let txt = ''; const s0 = r;
        while (r < grid.h && cellMap[r * W + c]) { txt += cellMap[r * W + c]; r++; }
        if (txt.length >= 2) runs.push(txt + '@' + (s0 * W + c) + 'v');
      }
    }
    const posEnc = new Set(grid.mots.map(w2 => w2.w + '@' + w2.cells[0] + (w2.dir === 'v' ? 'v' : 'h')));
    if (runs.length !== posEnc.size || runs.some(x => !posEnc.has(x))) flBad++;
  }
}
check('60 grilles (5 forces) : de VRAIS fléchés cohérents', flBad === 0, flBad);
check('chaque mot a sa définition (' + flTotal + ' mots)', flDef === flTotal, flTotal - flDef);
check('aucune case perdue (0 case ornée sur ' + flCells + ')', flPerdues === 0, flPerdues);
check('jamais plus de 2 définitions par case', flTrop === 0, flTrop);
check('les forces montent en taille', flTailles.every((t, i) => i === 0 || t > flTailles[i - 1]), flTailles);
check('grille déterministe', fleches._grille(3, 77).sol === fleches._grille(3, 77).sol &&
  fleches._grille(3, 77).sol !== fleches._grille(3, 78).sol);
g = fleches.create(['A', 'B']);
check('phase de choix de la force', g.phase === 'setup');
check('force réservée à l’hôte', !fleches.apply(g, 1, { t: 'force', f: 1 }).ok);
fleches.apply(g, 0, { t: 'force', f: 2, g: 7 });
check('grille n°8 de force 2 chargée', g.force === 2 && g.gnum === 7 && g.words.length >= 20);
const fw = g.words[0];
check('mauvaise longueur refusée', !fleches.apply(g, 0, { t: 'claim', i: 0, text: 'X' }).ok);
fleches.apply(g, 1, { t: 'claim', i: 0, text: fw.w.toLowerCase() });
check('mot trouvé : points = longueur', fw.ok && fw.by === 1 && g.players[1].points === fw.w.length);
const redF = fleches.redact(g, 0);
check('solutions non trouvées masquées (réseau)',
  redF.words.every((w, i) => i === 0 ? w.w === fw.w : (w.ok || w.w === undefined)));
let flTimer = null;
for (let i = 1; i < g.words.length; i++) {
  if (g.words[i].ok) continue;
  const rr = fleches.apply(g, 0, { t: 'claim', i, text: g.words[i].w });
  if (rr.timer) flTimer = rr.timer;
}
check('grille complète → célébration puis fin', g.complete && !!flTimer && !g.finished);
fleches.apply(g, -1, flTimer.action);
check('grille finie', g.finished === true && g.durationSec >= 1 && fleches.over(g));


/* ================= BONBONS (match-3) ================= */
console.log('--- Bonbons ---');
const bonbons = require(ROOT + '/js/games/bonbons.js');
const BN = bonbons._N;
const mkCell = t => ({ t, s: 0 });
// grille de base sans aucun alignement : t = (ligne + 2*colonne) % 5
function safeBoard() {
  const b = new Array(BN * BN);
  for (let r = 0; r < BN; r++) for (let c = 0; c < BN; c++) b[r * BN + c] = mkCell((r + 2 * c) % 5);
  return b;
}
check('grille témoin sans alignement', bonbons._findRuns(safeBoard()).length === 0);

let bg = bonbons.create(['Ana', 'Bob']);
check('niveau réservé à l’hôte', bonbons.apply(bg, 1, { t: 'level', l: 'facile' }).ok === false);
check('niveau inconnu refusé', bonbons.apply(bg, 0, { t: 'level', l: 'sucre' }).ok === false);
bonbons.apply(bg, 0, { t: 'level', l: 'facile' });
check('64 bonbons servis, 25 coups', bg.players[0].board.length === 64 && bg.players[0].moves === 25);
check('grille de départ sans alignement', bonbons._findRuns(bg.players[0].board).length === 0);
check('même grille pour tous', JSON.stringify(bg.players[0].board) === JSON.stringify(bg.players[1].board));
check('au moins un coup jouable garanti', bonbons._hasMove(bg.players[0].board) === true);
check('échange non voisin refusé', bonbons.apply(bg, 0, { t: 'swap', a: 0, b: 9 }).ok === false);

// échange qui ne forme rien : refusé, aucun coup consommé
{
  const st = bonbons.create(['Solo']);
  bonbons.apply(st, 0, { t: 'level', l: 'facile' });
  st.players[0].board = safeBoard(); // aucun échange 0↔1 ne forme d'alignement ici
  const r = bonbons.apply(st, 0, { t: 'swap', a: 0, b: 1 });
  check('échange sans alignement refusé', r.ok === false && st.players[0].moves === 25);
}

// alignement de 3 : points, coup consommé, grille toujours pleine
{
  const st = bonbons.create(['Solo']);
  bonbons.apply(st, 0, { t: 'level', l: 'facile' });
  const b = safeBoard();
  // ligne 7 (en bas, loin des chutes) : XX.X → l'échange vertical amène le 3e
  b[56].t = 4; b[57].t = 4; b[59].t = 4; b[58].t = 0; b[50].t = 4;
  b[48].t = 1; b[49].t = 2; b[51].t = 2; // évite tout autre alignement
  st.players[0].board = b;
  if (bonbons._findRuns(b).length !== 0) { failures++; console.log('  FAIL grille du scénario 3-match déjà alignée'); }
  const ok = bonbons.apply(st, 0, { t: 'swap', a: 50, b: 58 });
  check('alignement de 3 accepté', ok.ok === true);
  check('au moins 30 points (3 × 10)', st.players[0].score >= 30, st.players[0].score);
  check('un coup consommé', st.players[0].moves === 24);
  check('la grille reste pleine (64 bonbons)', st.players[0].board.every(c => c && typeof c.t === 'number'));
}

// alignement de 4 : un bonbon rayé apparaît (sauf s'il part dans la cascade)
{
  const b = safeBoard();
  b[56].t = 4; b[57].t = 4; b[58].t = 4; b[59].t = 4; // 4 à l'horizontale, prêts
  const res = bonbons._resolve(b, 5, 57);
  check('4 alignés : au moins 40 points', res.pts >= 40, res.pts);
  check('4 alignés : bonbon rayé créé (ou déjà croqué en cascade)',
    b.some(c => c && c.s > 0) || res.combo > 1);
}

// alignement de 5 : le sucre magique apparaît
{
  const b = safeBoard();
  b[56].t = 4; b[57].t = 4; b[58].t = 4; b[59].t = 4; b[60].t = 4;
  const res = bonbons._resolve(b, 5, 58);
  check('5 alignés : sucre magique créé', b.some(c => c && c.t === -1));
  check('5 alignés : au moins 50 points', res.pts >= 50, res.pts);
}

// sucre magique échangé : toute la couleur y passe
{
  const st = bonbons.create(['Solo']);
  bonbons.apply(st, 0, { t: 'level', l: 'facile' });
  const b = safeBoard();
  b[0] = { t: -1, s: 0 }; // sucre magique dans le coin
  st.players[0].board = b;
  const cible = b[1].t;
  const avant = b.filter(c => c.t === cible).length;
  const ok = bonbons.apply(st, 0, { t: 'swap', a: 0, b: 1 });
  const gain = st.players[0].lastGain;
  check('sucre magique : échange accepté', ok.ok === true);
  // V2 : la couleur entière est croquée d'un coup (première vague), PUIS la grille retombe
  // et les alignements formés en tombant éclatent aussi (l'ancien moteur les oubliait) :
  // le gain compte donc au moins toute la couleur.
  const vague1 = st.players[0].fx.steps.find(e => e.k === 'clear');
  check('sucre magique : toute la couleur croquée (' + avant + ' bonbons)',
    vague1 && vague1.eats[0].cells.length === avant && gain >= avant * 20, { gain, eats: vague1 && vague1.eats[0].cells.length });
  check('sucre magique : puis la grille se stabilise (aucun alignement en attente)',
    bonbons._findRuns(st.players[0].board).length === 0);
  check('sucre magique : coup consommé', st.players[0].moves === 24);
}

// grille morte détectée
{
  const dead = new Array(BN * BN);
  for (let r = 0; r < BN; r++) for (let c = 0; c < BN; c++) {
    dead[r * BN + c] = mkCell((r % 2) * 2 + (c % 2)); // damier 0101/2323 : aucun coup
  }
  check('grille morte : aucun coup détecté', bonbons._hasMove(dead) === false);
}

// course à deux : la partie se termine quand tout le monde a épuisé ses coups
{
  const st = bonbons.create(['Ana', 'Bob']);
  bonbons.apply(st, 0, { t: 'level', l: 'facile' });
  st.players.forEach(p => { p.moves = 1; });
  function findSwap(b) {
    for (let i = 0; i < BN * BN; i++) {
      if (b[i].t === -1) continue;
      const c = i % BN;
      if (c < BN - 1 && bonbons._wouldMatch(b, i, i + 1)) return [i, i + 1];
      if (i < BN * (BN - 1) && bonbons._wouldMatch(b, i, i + BN)) return [i, i + BN];
    }
    return null;
  }
  const s1 = findSwap(st.players[0].board);
  bonbons.apply(st, 0, { t: 'swap', a: s1[0], b: s1[1] });
  check('un joueur fini, l’autre pas : la course continue', st.finished === false);
  const s2 = findSwap(st.players[1].board);
  bonbons.apply(st, 1, { t: 'swap', a: s2[0], b: s2[1] });
  check('tous à court de coups : partie terminée', st.finished === true);
  check('classement au score avec 🏆', /🏆/.test(bonbons.summary(st)));
  check('rejouer après la fin refusé', bonbons.apply(st, 0, { t: 'swap', a: 0, b: 1 }).ok === false);
}


// ===== mode aventure : niveaux infinis =====
{
  const cfgs = [1, 2, 7, 25, 100, 500].map(n => bonbons._levelCfg(n));
  // V2 : 60 niveaux dessinés puis générés ; coups, cibles et étoiles viennent du calibrage
  // (la courbe de difficulté mesurée est dans tests/test_v2_solo.js)
  check('aventure : réglages déterministes et jouables',
    cfgs.every(c => c.coups >= 10 && c.coups <= 45 && (c.types === 5 || c.types === 6) && c.cible > 0 && !!c.goal) &&
    JSON.stringify([1, 2, 7, 25, 100, 500].map(n => bonbons._levelCfg(n))) === JSON.stringify(cfgs), cfgs);
  check('aventure : la difficulté visée grimpe (taux de réussite visé en baisse)',
    bonbons._tauxVise(59) < bonbons._tauxVise(29) && bonbons._tauxVise(29) < bonbons._tauxVise(2));
  check('aventure : des mondes qui ne tournent jamais en boucle',
    bonbons._mondeDe(1) === 0 && bonbons._mondeDe(11) === 1 && bonbons._mondeDe(81) === 8 &&
    new Set(Array.from({ length: 262 }, (_, w) => bonbons._monde(w).nom)).size === 262);
  check('étoiles : 1 à l’objectif, 3 au double',
    bonbons._stars(999, 1000) === 0 && bonbons._stars(1000, 1000) === 1 &&
    bonbons._stars(1400, 1000) === 2 && bonbons._stars(1900, 1000) === 3);

  const st = bonbons.create(['Solo']);
  check('aventure réservée au solo',
    bonbons.apply(bonbons.create(['A', 'B']), 0, { t: 'start', lvl: 1 }).ok === false);
  check('niveau lancé', bonbons.apply(st, 0, { t: 'start', lvl: 3 }).ok === true &&
    st.solo === true && st.soloLvl === 3 && st.players[0].moves === bonbons._levelCfg(3).coups);
  check('re-lancer en pleine partie refusé', bonbons.apply(st, 0, { t: 'start', lvl: 4 }).ok === false);
  // on vide les coups : résultat sur place, jamais de fin de partie
  st.players[0].moves = 1;
  function findSwapA(b) {
    for (let i = 0; i < BN * BN; i++) {
      if (b[i].t === -1) continue;
      const c = i % BN;
      if (c < BN - 1 && bonbons._wouldMatch(b, i, i + 1)) return [i, i + 1];
      if (i < BN * (BN - 1) && bonbons._wouldMatch(b, i, i + BN)) return [i, i + BN];
    }
    return null;
  }
  const sw = findSwapA(st.players[0].board);
  bonbons.apply(st, 0, { t: 'swap', a: sw[0], b: sw[1] });
  check('coups épuisés → écran de résultat, PAS de fin',
    st.phase === 'result' && bonbons.over(st) === false);
  check('rejouer le niveau depuis le résultat',
    bonbons.apply(st, 0, { t: 'start', lvl: 3 }).ok === true && st.phase === 'play');
  st.players[0].moves = 0;
  st.phase = 'result';
  check('retour à la carte', bonbons.apply(st, 0, { t: 'backmap' }).ok === true && st.phase === 'setup');
}

// ===== rapport d'effets : le moteur raconte les explosions au rendu =====
{
  const st = bonbons.create(['Solo']);
  bonbons.apply(st, 0, { t: 'start', lvl: 1 });
  const b = safeBoard();
  // ligne 7 : un bonbon RAYÉ (raye sa ligne) au milieu d'un futur alignement
  b[56].t = 4; b[57] = { t: 4, s: 1 }; b[59].t = 4; b[58].t = 0; b[50].t = 4;
  b[48].t = 1; b[49].t = 2; b[51].t = 2;
  st.players[0].board = b;
  bonbons.apply(st, 0, { t: 'swap', a: 50, b: 58 });
  const fx = st.players[0].fx;
  check('explosion : le rayon de la ligne 7 est signalé au rendu',
    fx && fx.rows.indexOf(7) !== -1, fx);
  check('explosion : combo transmis', fx && fx.combo >= 1);

  const st2 = bonbons.create(['Solo']);
  bonbons.apply(st2, 0, { t: 'start', lvl: 1 });
  const b2 = safeBoard();
  b2[0] = { t: -1, s: 0 };
  st2.players[0].board = b2;
  bonbons.apply(st2, 0, { t: 'swap', a: 0, b: 1 });
  const fx2 = st2.players[0].fx;
  check('explosion : la déflagration du sucre magique est signalée',
    fx2 && fx2.arc > 0, fx2);
}

// ===== liaisons en L, en T et en carré : le bonbon enveloppé =====
{
  // L : 3 en ligne (56-58) + 3 en colonne (42-50-58), coin partagé en 58
  const b = safeBoard();
  b[56].t = 4; b[57].t = 4; b[58].t = 4; b[50].t = 4; b[42].t = 4;
  const runs = bonbons._findRuns(b);
  check('liaison en L : les deux branches détectées', runs.length === 2);
  const pr = bonbons._promoteFor(runs, b, 58);
  check('liaison en L : UN bonbon enveloppé naît au coin',
    pr.length === 1 && pr[0].i === 58 && pr[0].s === 3 && pr[0].t === 4, pr);
}
{
  // T : 4 en ligne (56-59) + 3 en colonne (41-49-57), croisement en 57
  const b = safeBoard();
  b[56].t = 4; b[57].t = 4; b[58].t = 4; b[59].t = 4;
  b[41].t = 4; b[49].t = 4;
  const runs = bonbons._findRuns(b);
  const pr = bonbons._promoteFor(runs, b, 57);
  check('liaison en T : l’enveloppé prime sur le rayé',
    pr.length === 1 && pr[0].i === 57 && pr[0].s === 3, pr);
}
{
  // carré 2×2 : détecté comme alignement, il donne aussi un enveloppé
  const b = safeBoard();
  b[48].t = 4; b[49].t = 4; b[56].t = 4; b[57].t = 4;
  const runs = bonbons._findRuns(b);
  check('carré 2×2 : détecté comme alignement',
    runs.length === 1 && runs[0].dir === 'q' && runs[0].cells.length === 4, runs);
  const pr = bonbons._promoteFor(runs, b, 49);
  check('carré 2×2 : un bonbon enveloppé naît sur la case échangée',
    pr.length === 1 && pr[0].i === 49 && pr[0].s === 3, pr);
}
{
  // un échange qui ferme un carré est un coup valable
  const b = safeBoard();
  b[48].t = 4; b[49].t = 4; b[56].t = 4; b[57].t = 0; b[58].t = 4;
  check('échange fermant un carré accepté', bonbons._wouldMatch(b, 57, 58) === true);
}
{
  // l'enveloppé marqué explose son carré de 3×3 et le signale au rendu
  const b = safeBoard();
  b[27] = { t: 2, s: 3 }; // ligne 3, colonne 3 : plein centre
  const marks = { 27: true };
  const fx = { rows: [], cols: [], bombs: [], pops: [] };
  bonbons._spread(b, marks, fx);
  const attendu = [18, 19, 20, 26, 27, 28, 34, 35, 36];
  check('enveloppé : tout le 3×3 est croqué',
    attendu.every(i => marks[i]) && Object.keys(marks).length === 9, Object.keys(marks));
  check('enveloppé : la déflagration est signalée au rendu', fx.bombs.length === 1 && fx.bombs[0] === 27);
}
{
  // chaque bonbon croqué est signalé au rendu (les « pops » des éclatements)
  const b = safeBoard();
  b[56].t = 4; b[57].t = 4; b[58].t = 4; b[50].t = 4; b[42].t = 4;
  const fx = { rows: [], cols: [], bombs: [], pops: [], arc: 0, wipe: false };
  bonbons._resolve(b, 5, 58, fx);
  check('éclatements : la première vague est racontée au rendu',
    fx.pops.filter(pp => pp.w === 0).length >= 5 &&
    fx.pops.every(pp => pp.i >= 0 && pp.i < 64 && typeof pp.t === 'number'), fx.pops.length);
}
// ===== combos de bonbons spéciaux : échanger deux spéciaux entre eux =====
{
  // rayé + rayé : la croix — toute la ligne 3 et toute la colonne 4
  const st = bonbons.create(['Solo']);
  bonbons.apply(st, 0, { t: 'start', lvl: 1 });
  const b = safeBoard();
  b[27] = { t: 0, s: 1 }; b[28] = { t: 1, s: 2 };
  st.players[0].board = b;
  const ok = bonbons.apply(st, 0, { t: 'swap', a: 27, b: 28 });
  const fx = st.players[0].fx;
  check('combo rayé+rayé accepté sans alignement', ok.ok === true);
  check('combo rayé+rayé : la croix est signalée au rendu',
    fx && fx.rows.indexOf(3) !== -1 && fx.cols.indexOf(4) !== -1, fx && { r: fx.rows, c: fx.cols });
  check('combo rayé+rayé : au moins 15 bonbons croqués (225 pts)',
    st.players[0].lastGain >= 225, st.players[0].lastGain);
  check('combo : un coup consommé', st.players[0].moves === bonbons._levelCfg(1).coups - 1);
}
{
  // enveloppé + enveloppé : déflagration 5×5
  const st = bonbons.create(['Solo']);
  bonbons.apply(st, 0, { t: 'start', lvl: 1 });
  const b = safeBoard();
  b[27] = { t: 0, s: 3 }; b[28] = { t: 1, s: 3 };
  st.players[0].board = b;
  bonbons.apply(st, 0, { t: 'swap', a: 27, b: 28 });
  const fx = st.players[0].fx;
  check('combo enveloppé+enveloppé : double déflagration signalée',
    fx && fx.bombs.length >= 2, fx && fx.bombs);
  check('combo enveloppé+enveloppé : au moins 25 bonbons croqués (375 pts)',
    st.players[0].lastGain >= 375, st.players[0].lastGain);
}
{
  // rayé + enveloppé : trois lignes ET trois colonnes
  const st = bonbons.create(['Solo']);
  bonbons.apply(st, 0, { t: 'start', lvl: 1 });
  const b = safeBoard();
  b[27] = { t: 0, s: 2 }; b[28] = { t: 1, s: 3 };
  st.players[0].board = b;
  bonbons.apply(st, 0, { t: 'swap', a: 27, b: 28 });
  const fx = st.players[0].fx;
  check('combo rayé+enveloppé : 3 lignes et 3 colonnes signalées',
    fx && [2, 3, 4].every(r => fx.rows.indexOf(r) !== -1) &&
    [3, 4, 5].every(c => fx.cols.indexOf(c) !== -1), fx && { r: fx.rows, c: fx.cols });
  check('combo rayé+enveloppé : au moins 39 bonbons croqués (585 pts)',
    st.players[0].lastGain >= 585, st.players[0].lastGain);
}
{
  // deux spéciaux voisins comptent comme un coup jouable (grille jamais morte)
  const dead = new Array(BN * BN);
  for (let r = 0; r < BN; r++) for (let c = 0; c < BN; c++) {
    dead[r * BN + c] = mkCell((r % 2) * 2 + (c % 2));
  }
  check('damier mort : toujours aucun coup', bonbons._hasMove(dead) === false);
  dead[0].s = 1; dead[1].s = 3;
  check('deux spéciaux voisins : un coup existe', bonbons._hasMove(dead) === true);
}

/* ===== les jokers de l'aventure, la tirelire et la Confiserie (docs/consigne-jokers-bonbons.md) =====
 * Joueur simulé et graines fixes : les mesures sont les mêmes partout. */
// un niveau de l'aventure lancé (fenêtre de début fermée), hasard à graine fixe
function jkNiveau(lvl, graine) {
  const st = bonbons.create(['Solo']);
  bonbons._setRandom(bonbons._mulberry(graine));
  bonbons.apply(st, 0, { t: 'start', lvl });
  bonbons.apply(st, 0, { t: 'go' });
  return st;
}
// le joueur simulé joue jusqu'au résultat (sans film : c'est bien plus rapide)
function jkFinit(st) {
  for (let n = 0; n < 400 && st.phase === 'play'; n++) {
    const m = bonbons._meilleurCoup(st, st.players[0]);
    if (!m || !bonbons.apply(st, 0, { t: 'swap', a: m[0], b: m[1], anim: false }).ok) break;
  }
  return st.res;
}

// T15 : la garde du hasard. Sans joker, une partie à graine fixe donne exactement le score relevé
// AVANT le chantier (v57) : aucun tirage de hasard en plus, aucun changement de barème.
{
  const T15_V57 = ['1:28360G', '8:29700G', '15:25120G', '22:39260G', '29:14060G', '36:14580G', '43:21680G', '50:25080P', '57:23420G', '4:46720G', '11:30920G', '18:11160G', '25:5420P', '32:12040G', '39:9020P', '46:15780G', '53:6900P', '60:9280P', '7:23880G', '14:25740G'];
  const vus = T15_V57.map((_, k) => {
    const L = 1 + (7 * k) % 60, r = jkFinit(jkNiveau(L, 910000 + k));
    return L + ':' + r.score + (r.won ? 'G' : 'P');
  });
  check('T15 garde du hasard : vingt parties sans joker donnent les scores de la v57',
    JSON.stringify(vus) === JSON.stringify(T15_V57), vus);
}
// ----- moteur des jokers : la Petite Cuillère, l'Éclair, le Rab -----
const JK_ING = bonbons._ING, JK_ARC = bonbons._ARC;
const jkCuillere = (i, plus) => Object.assign({ t: 'joker', k: 'cuillere', i }, plus);
const jkEclair = (i, plus) => Object.assign({ t: 'joker', k: 'croix', i }, plus);
// une action refusée, avec le message attendu, ne change rien à l'état (JSON identique)
function jkRefusIntact(st, action, message, joueur) {
  const avant = JSON.stringify(st), r = bonbons.apply(st, joueur || 0, action);
  return r.ok === false && r.error === message && JSON.stringify(st) === avant;
}
// un vrai dernier coup perdu, à « manque » points du but (objectif « points »)
function jkEchec(st, manque) {
  const p = st.players[0];
  st.goal = { k: 'score', n: 1e9 };
  p.moves = 1;
  const m = bonbons._meilleurCoup(st, p);
  bonbons.apply(st, 0, { t: 'swap', a: m[0], b: m[1] });
  st.goal.n = p.score + manque;
  st.res.left = manque;
}
// un plateau choisi (grille témoin), un objectif gelée jamais fini par hasard
function jkPlateau(prepare) {
  const st = jkNiveau(1, 77), p = st.players[0];
  p.board = safeBoard();
  st.goal = { k: 'jelly' };
  p.jelly[63] = 9;
  prepare(p, st);
  return st;
}
// rejoue un film (p.fx) depuis fx.before ; vrai s'il retombe exactement sur p.board
function filmJuste(p) {
  const fx = p.fx, pos = {};
  fx.before.b.forEach((x, i) => { if (x) pos[x[0]] = i; });
  const ou = i => Object.keys(pos).find(id => pos[id] === i);
  fx.steps.forEach(st => {
    if (st.k === 'swap' && st.kind === 'match') { const a = ou(st.a), b = ou(st.b); pos[a] = st.b; pos[b] = st.a; }
    else if (st.k === 'clear') { st.pops.forEach(pp => { delete pos[pp[1]]; }); st.born.forEach(bn => { pos[bn[1]] = bn[0]; }); }
    else if (st.k === 'fall') st.ticks.forEach((mv, t) => {
      mv.forEach(m => { pos[m[0]] = m[2]; });
      st.spawns.forEach(sp => { if (sp[3] === t) pos[sp[0]] = sp[4]; });
    });
    else if (st.k === 'exit') st.ingr.forEach(x => { delete pos[x[1]]; });
    else if (st.k === 'shuffle') st.to.forEach(x => { pos[x[0]] = x[1]; });
  });
  const g = new Array(64).fill(null);
  for (const id in pos) { if (g[pos[id]] !== null) return false; g[pos[id]] = +id; }
  return g.every((id, i) => id === (p.board[i] ? p.board[i].id : null));
}

// T8 : un refus ne change rien
{
  const PAS_LA = 'Les jokers ne sont pas disponibles.', CASE = 'Choisissez une case du plateau.', RIEN = 'Rien à reprendre.';
  // niveau 22 : des noisettes et des trous
  const n22 = jkNiveau(22, 4101), noisette = n22.players[0].board.findIndex(pc => pc && pc.t === JK_ING), trou = n22.holes.indexOf(1);
  check('T8 refus : la cuillère ne croque pas une noisette', noisette >= 0 &&
    jkRefusIntact(n22, jkCuillere(noisette), 'La cuillère ne croque pas une noisette.'), noisette);
  check('T8 refus : un trou ne se vise ni à la cuillère ni à l’Éclair', trou >= 0 &&
    jkRefusIntact(n22, jkCuillere(trou), CASE) && jkRefusIntact(n22, jkEclair(trou), CASE), trou);
  check('T8 refus : case hors du plateau, ou qui n’est pas un entier',
    [-1, 64, 1.5, NaN, Infinity, '3', null, undefined, [3]].every(i => jkRefusIntact(n22, jkCuillere(i), CASE) && jkRefusIntact(n22, jkEclair(i), CASE)));
  check('T8 refus : joker inconnu',
    ['rab', 'marteau', '', undefined, '__proto__', 'constructor'].every(k => jkRefusIntact(n22, { t: 'joker', k, i: 27 }, 'Joker inconnu.')));
  const vide = jkPlateau(p => { p.board[27] = null; });
  check('T8 refus : rien à croquer sur une case vide', jkRefusIntact(vide, jkCuillere(27), 'Rien à croquer ici.'));
  const sec = jkNiveau(1, 4102);
  sec.players[0].moves = 0;
  check('T8 refus : plus de coups', jkRefusIntact(sec, jkCuillere(27), 'Plus de coups.') && jkRefusIntact(sec, jkEclair(27), 'Plus de coups.'));

  const intro = bonbons.create(['Solo']);
  bonbons.apply(intro, 0, { t: 'start', lvl: 1 });
  check('T8 refus : pas de joker tant que la fenêtre de début est ouverte',
    jkRefusIntact(intro, jkCuillere(27), 'Le niveau n’a pas commencé.') && jkRefusIntact(intro, jkEclair(27), 'Le niveau n’a pas commencé.'));
  const course = bonbons.create(['Ana', 'Bob']);
  bonbons.apply(course, 0, { t: 'level', l: 'facile' });
  check('T8 refus : rien pendant une course à plusieurs, ni joker ni Rab',
    [0, 1].every(j => jkRefusIntact(course, jkCuillere(27), 'Les jokers ne servent que dans l’aventure.', j) &&
      jkRefusIntact(course, jkEclair(27), 'Les jokers ne servent que dans l’aventure.', j) && jkRefusIntact(course, { t: 'rab' }, RIEN, j)));

  const jeu = jkNiveau(1, 4103);
  check('T8 refus : pas de Rab pendant le niveau', jkRefusIntact(jeu, { t: 'rab' }, RIEN));
  jkEchec(jeu, 3500);
  check('T8 refus : pas de Rab à 3 500 points du but', jkRefusIntact(jeu, { t: 'rab' }, 'Le Rab se propose quand le but est tout près.') &&
    bonbons._refusRab(jeu, jeu.players[0]) !== null);
  check('T8 refus : pas de joker une fois le niveau terminé', jkRefusIntact(jeu, jkCuillere(27), 'La partie n’a pas commencé.') &&
    bonbons._refusJoker(jeu, jeu.players[0], 'croix', 27) === 'Le niveau n’a pas commencé.');
  jeu.goal.n = jeu.players[0].score + 3000;
  check('T8 : à 3 000 points du but, le Rab est à portée', bonbons._refusRab(jeu, jeu.players[0]) === null);
  // la portée de chaque objectif : à la limite oui, un de plus non
  const p0 = jeu.players[0], limites = [];
  [['jelly', n => { p0.jelly = new Array(64).fill(0); p0.jelly[5] = n; }, 3],
    ['blocks', n => { p0.block = new Array(64).fill(0); p0.block[5] = n; }, 3],
    ['collect', n => { jeu.goal = { k: 'collect', c: { 0: n - 2 + (p0.got.collect[0] || 0), 1: 2 + (p0.got.collect[1] || 0) } }; }, 15]
  ].forEach(([k, pose, max]) => {
    jeu.goal = { k };
    pose(max); limites.push(bonbons._refusRab(jeu, p0) === null);
    pose(max + 1); limites.push(jkRefusIntact(jeu, { t: 'rab' }, 'Le Rab se propose quand le but est tout près.'));
  });
  p0.block = new Array(64).fill(0);
  check('T8 : portée du Rab, 3 gelées, 3 couches de meringue, 15 bonbons en tout ; au-delà, refus', limites.every(Boolean), limites);

  const noix = jkNiveau(22, 4104);
  jkEchec(noix, 10);
  noix.goal = { k: 'ingr', n: 1, max: 1 };
  noix.players[0].got.ingr = 0;
  check('T8 refus : pas de Rab sur un niveau à noisettes', jkRefusIntact(noix, { t: 'rab' }, 'Pas de Rab sur les niveaux à noisettes.'));
  const gagne = jkNiveau(11, 511000);
  bonbons.apply(gagne, 0, jkEclair(24, { anim: false }));
  check('T8 refus : pas de Rab après une réussite', gagne.res && gagne.res.won === true && jkRefusIntact(gagne, { t: 'rab' }, RIEN), gagne.res);

  // Rab à portée, mais deux cases ouvertes seulement : même mélangé, aucun échange n'existe
  const mur = jkNiveau(1, 4105), pm = mur.players[0];
  mur.goal = { k: 'score', n: pm.score + 2000 };
  mur.phase = 'result';
  mur.res = { won: false, stars: 0, score: pm.score, lvl: 1, left: 2000, ts: 1, bonusCoups: 0, bonus: 0 };
  for (let i = 1; i < 63; i++) { pm.block[i] = 1; pm.board[i] = null; }
  check('T8 refus : Rab impossible quand même le mélange échoue (plateau intact)',
    bonbons._refusRab(mur, pm) === null && jkRefusIntact(mur, { t: 'rab' }, 'Plateau bloqué : pas de Rab possible.'));
  mur.res.bloque = true;
  check('T8 refus : jamais de Rab sur « Plateau bloqué ! »', jkRefusIntact(mur, { t: 'rab' }, 'Plateau bloqué : pas de Rab possible.') &&
    bonbons._refusRab(mur, pm) === 'Plateau bloqué : pas de Rab possible.');

  // l'interrupteur : tout s'éteint
  const eteint = jkNiveau(1, 4106), echec = jkNiveau(1, 4107);
  jkEchec(echec, 1000);
  bonbons._jokersActifs(false);
  const refusEteint = jkRefusIntact(eteint, jkCuillere(27), PAS_LA) && jkRefusIntact(eteint, jkEclair(27), PAS_LA) && jkRefusIntact(echec, { t: 'rab' }, PAS_LA);
  bonbons._jokersActifs(true);
  check('T8 refus : interrupteur éteint, ni joker ni Rab ; rallumé, tout revient', refusEteint &&
    bonbons._refusJoker(eteint, eteint.players[0], 'cuillere', 27) === null && bonbons._refusRab(echec, echec.players[0]) === null);
}

// T9 : les limites d'une tentative
{
  const st = jkNiveau(1, 4201), p = st.players[0], coups = p.moves;
  st.goal = { k: 'score', n: 1e9 };
  const joues = [9, 27, 45].map(i => bonbons.apply(st, 0, jkCuillere(i)).ok);
  check('T9 limites : trois cuillères jouées, la quatrième refusée',
    joues.every(Boolean) && st.jk.cuillere === 3 && jkRefusIntact(st, jkCuillere(18), 'Trois cuillères au plus par partie.'), st.jk);
  check('T9 limites : un Éclair joué, le second refusé',
    bonbons.apply(st, 0, jkEclair(36)).ok && st.jk.croix === 1 && jkRefusIntact(st, jkEclair(18), 'Un seul Éclair par partie.'), st.jk);
  check('T9 : quatre jokers, quatre films numérotés, aucun coup dépensé', st.nf === 4 && p.fx.n === 'j4' && st.n === 0 && p.moves === coups, [st.nf, p.moves]);
  jkEchec(st, 1500);
  const premier = bonbons.apply(st, 0, { t: 'rab' }).ok;
  jkEchec(st, 1500);
  check('T9 limites : un Rab servi, le second refusé', premier && st.jk.rab === 1 && jkRefusIntact(st, { t: 'rab' }, 'Rab déjà servi pour cette partie.'), st.jk);
  check('T9 : les jokers joués ne se remettent pas à zéro pendant la tentative', st.jk.cuillere === 3 && st.jk.croix === 1 && st.rabTs > 0);
  bonbons.apply(st, 0, { t: 'start', lvl: 1 });
  check('T9 : une nouvelle tentative remet les compteurs à zéro', JSON.stringify(st.jk) === '{}' && st.nf === 0 && st.rabTs === 0, [st.jk, st.nf, st.rabTs]);
  // une partie sauvegardée avant les jokers n'a aucun de ces champs
  bonbons.apply(st, 0, { t: 'go' });
  delete st.jk; delete st.nf; delete st.rabTs;
  check('T9 : une ancienne sauvegarde (sans ces champs) accepte les jokers', bonbons.apply(st, 0, jkCuillere(27)).ok && st.jk.cuillere === 1 && st.players[0].fx.n === 'j1');
  // … et ses vieux seuils d'étoiles se remettent à jour au premier joker, comme au premier échange
  const vieux = jkNiveau(1, 4242), justes = JSON.stringify(vieux.stars);
  vieux.stars = [7600, 14200, 19000];
  delete vieux.vEt;
  check('T9 : ancienne sauvegarde, un joker relit les seuils d’étoiles', bonbons.apply(vieux, 0, jkCuillere(27)).ok && JSON.stringify(vieux.stars) === justes && justes !== '[7600,14200,19000]', [justes, vieux.stars]);
}

// T10 : les effets
{
  const PT = bonbons._PTS;
  // joue le joker ; première vague, et les contrôles communs à tous les jokers
  function joue(st, action) {
    const p = st.players[0], coups = p.moves, n = st.n, r = bonbons.apply(st, 0, action), fx = p.fx;
    const v = r.ok ? fx.steps[0] : {};
    return { v, p, commun: r.ok === true && fx.n === 'j1' && fx.cout === 0 && fx.kind === 'joker' && fx.joker === action.k && fx.at === action.i &&
      v.k === 'clear' && v.wave === 1 && v.joker === action.k && v.at === action.i && fx.steps.filter(e => e.joker).length === 1 &&
      st.n === n && p.moves === coups && st.phase === 'play' && fx.gain === p.score && p.lastGain === fx.gain &&
      bonbons._valeursAvant(st, p, fx).moves === p.moves && filmJuste(p) && bonbons._findRuns(p.board).length === 0 };
  }
  let r = joue(jkPlateau(p => { p.jelly[27] = 2; }), jkCuillere(27));
  check('T10 cuillère sur un bonbon : croqué, une couche de gelée en moins, aucun coup dépensé, film exact',
    r.commun && r.v.pops.length === 1 && r.v.pops[0][0] === 27 && JSON.stringify(r.v.jelly) === '[[27,1]]' && r.v.pts === PT.bonbon + PT.gelee, r.v);
  r = joue(jkPlateau(p => { p.block[27] = 2; p.board[27] = null; p.jelly[27] = 1; }), jkCuillere(27));
  check('T10 cuillère sur une meringue : une couche de moins, la gelée dessous ne bouge pas',
    r.commun && JSON.stringify(r.v.blocks) === '[[27,1]]' && r.p.block[27] === 1 && r.p.jelly[27] === 1 && !r.v.pops.length && !r.v.jelly.length && r.p.score === PT.meringue, r.v);
  r = joue(jkPlateau(p => { p.board[27] = { t: 1, s: 1 }; }), jkCuillere(27));
  check('T10 cuillère sur un bonbon rayé : il se déclenche (toute la ligne)',
    r.commun && JSON.stringify(r.v.rows) === '[3]' && !r.v.cols.length && r.v.pops.map(x => x[0]).join() === '24,25,26,27,28,29,30,31', r.v.pops);
  r = joue(jkPlateau(p => { p.board[27] = { t: 1, s: 3 }; }), jkCuillere(27));
  check('T10 cuillère sur un bonbon enveloppé : il explose (le carré 3×3)',
    r.commun && JSON.stringify(r.v.bombs) === '[27]' && r.v.pops.map(x => x[0]).join() === '18,19,20,26,27,28,34,35,36', r.v.pops);
  const compte = {};
  const magique = jkPlateau(p => {
    p.board[27] = { t: JK_ARC, s: 0 };
    p.board[0].t = 2; // la couleur 2 devient la plus présente
    p.board.forEach(pc => { compte[pc.t] = (compte[pc.t] || 0) + 1; });
  });
  const cible = [0, 1, 2, 3, 4].sort((a, b) => compte[b] - compte[a] || a - b)[0];
  r = joue(magique, jkCuillere(27));
  check('T10 cuillère sur un sucre magique : il croque la couleur la plus présente',
    r.commun && r.v.eats.length === 1 && r.v.eats[0].from === 27 && r.v.eats[0].color === cible && r.v.eats[0].cells.length === compte[cible], [r.v.eats, compte]);
  r = joue(jkPlateau(p => { p.board[51] = { t: JK_ING, s: 0 }; }), jkCuillere(59));
  check('T10 cuillère : une noisette qui atteint la sortie en tombant est comptée', r.commun && r.p.got.ingr === 1 && r.p.fx.steps.some(e => e.k === 'exit'), r.p.got);

  // l'Éclair : un trou (31), une noisette (25), une meringue (43) sur sa croix, de la gelée partout
  const noisette = { t: JK_ING, s: 0 }, croix = [3, 11, 19, 24, 26, 27, 28, 29, 30, 35, 51, 59];
  const st = jkPlateau((p, s) => {
    s.holes = s.holes.slice(); s.holes[31] = 1; p.board[31] = null;
    p.board[25] = noisette;
    p.block[43] = 2; p.board[43] = null;
    for (let i = 0; i < 63; i++) if (i !== 31) p.jelly[i] = 2;
  });
  r = joue(st, jkEclair(27));
  check('T10 Éclair : la ligne et la colonne éclatent en une seule vague, à ×1',
    r.commun && JSON.stringify([r.v.rows, r.v.cols]) === '[[3],[3]]' && r.v.pops.map(x => x[0]).join() === croix.join(), r.v.pops);
  check('T10 Éclair : gelée de la croix −1 (sous la noisette aussi), une seule fois au centre ; meringue −1, sa gelée intacte',
    r.v.jelly.map(x => x.join(':')).join() === croix.concat(25).sort((a, b) => a - b).map(i => i + ':1').join() &&
    JSON.stringify(r.v.blocks) === '[[43,1]]' && r.p.jelly[43] === 2 && r.v.pts === 12 * PT.bonbon + 13 * PT.gelee + PT.meringue, [r.v.jelly, r.v.blocks, r.v.pts]);
  check('T10 Éclair : la noisette reste en jeu', r.p.board.indexOf(noisette) >= 0 || r.p.got.ingr === 1);
  const centre = jkPlateau(p => { p.board[25] = { t: JK_ING, s: 0 }; p.block[43] = 1; p.board[43] = null; });
  check('T10 Éclair : une noisette ou une meringue peuvent en être le centre',
    [25, 43].every(i => bonbons._refusJoker(centre, centre.players[0], 'croix', i) === null) && joue(centre, jkEclair(43)).commun);
  r = joue(jkPlateau(p => { p.board[29] = { t: 1, s: 2 }; }), jkEclair(27));
  check('T10 Éclair : un spécial touché se déclenche en chaîne', r.commun && r.v.cols.slice().sort().join() === '3,5' && r.v.pops.some(x => x[0] === 61), r.v.cols);

  // objectif rempli par le joker : réussite, sucre final avec TOUS les coups restants
  const fin = jkPlateau(p => { p.jelly[63] = 0; p.jelly[27] = 1; }), pf = fin.players[0], reste = pf.moves;
  bonbons.apply(fin, 0, jkCuillere(27));
  check('T10 : objectif rempli à la cuillère, sucre final avec tous les coups restants', fin.phase === 'result' && fin.res.won && fin.res.stars >= 1 &&
    fin.res.bonusCoups === reste && pf.fx.bonusMoves === reste && pf.moves === 0 && filmJuste(pf), fin.res);
  const onze = jkNiveau(11, 511000), po = onze.players[0], coupsOnze = po.moves;
  bonbons.apply(onze, 0, jkEclair(24));
  check('T10 : un Éclair au coup 0 finit le niveau 11 ; le compteur du film part de tous les coups', onze.res && onze.res.won && po.moves === 0 &&
    po.fx.bonusMoves === coupsOnze && bonbons._valeursAvant(onze, po, po.fx).moves === coupsOnze && po.fx.gain === po.score && filmJuste(po), onze.res);
  // contre-épreuve de filmJuste : ce film privé de sa dernière chute ne retombe plus sur le plateau
  const chute = po.fx.steps.map((e, i) => e.k === 'fall' && e.ticks.some(mv => mv.length) ? i : -1).filter(i => i >= 0).pop();
  const ampute = { board: po.board, fx: { before: po.fx.before, steps: po.fx.steps.filter((e, i) => i !== chute) } };
  check('T10 contre-épreuve : un film privé de sa dernière chute est rejeté', chute > 0 && filmJuste(ampute) === false);

  // plus aucun échange après le joker, même mélangé : « Plateau bloqué ! », le joker est consommé
  const mur = jkPlateau((p, s) => {
    for (let i = 1; i < 63; i++) { p.block[i] = 1; p.board[i] = null; }
    p.block[27] = 2; s.goal = { k: 'blocks' };
  });
  const okMur = bonbons.apply(mur, 0, jkCuillere(27)).ok;
  check('T10 : plus aucun échange possible après le joker, « Plateau bloqué ! »', okMur && mur.phase === 'result' && mur.res.bloque === true && mur.jk.cuillere === 1 &&
    bonbons.bilan(mur) === null && bonbons._refusRab(mur, mur.players[0]) === 'Plateau bloqué : pas de Rab possible.', mur.res);
}

// T11 : le Rab
{
  const st = jkNiveau(1, 4301), p = st.players[0];
  jkEchec(st, 2000);
  const plateau = JSON.stringify(p.board), score = p.score, fx = p.fx, ts = st.res.ts, n = st.n;
  const ok = bonbons.apply(st, 0, { t: 'rab' }).ok;
  check('T11 Rab : +5 coups, le niveau reprend sur le même plateau, même score, sans film', ok && p.moves === 5 && p.moves === bonbons._JOKERS.rab.coups &&
    st.phase === 'play' && st.res === null && !st.intro && JSON.stringify(p.board) === plateau && p.score === score && p.fx === fx && st.n === n && st.rabTs === ts && st.jk.rab === 1);

  // plateau sans échange : mélangé, puis servi (les mêmes bonbons, pas un de plus)
  const mort = jkNiveau(1, 4302), pm = mort.players[0];
  jkEchec(mort, 2000);
  for (let i = 0; i < 64; i++) { pm.board[i].t = (Math.floor(i / 8) % 2) * 2 + (i % 2); pm.board[i].s = 0; }
  pm.board[0].s = 1;
  const sansCoup = !bonbons._hasMoveE(bonbons._ctxOf(mort, pm, null)), ids = pm.board.map(pc => pc.id).sort((a, b) => a - b).join();
  const servi = bonbons.apply(mort, 0, { t: 'rab' }).ok;
  check('T11 Rab : un plateau sans échange est mélangé, puis servi', sansCoup && servi && pm.moves === 5 &&
    bonbons._hasMoveE(bonbons._ctxOf(mort, pm, null)) && bonbons._findRuns(pm.board).length === 0 &&
    pm.board.map(pc => pc.id).sort((a, b) => a - b).join() === ids && pm.board.filter(pc => pc.s === 1).length === 1);

  // statistiques : de vraies parties, l'horloge ARRÊTÉE (tous les résultats tombent dans la même
  // milliseconde, le pire cas) ; sans la dernière ligne de finDuCoup, la réussite reprend l'id de l'échec
  const horloge = Date.now;
  let servis = 0, reussites = 0, echecs = 0;
  const faux = [];
  try {
    Date.now = () => 1700000000000;
    for (let c = 0; c < 4; c++) for (let L = 1; L <= 60; L++) {
      const s = jkNiveau(L, 9000000 + 100000 * c + 1000 * L);
      jkFinit(s);
      if (bonbons._refusRab(s, s.players[0]) !== null) continue;
      const b1 = bonbons.bilan(s), t1 = s.res.ts;
      if (!bonbons.apply(s, 0, { t: 'rab' }).ok) continue;
      servis++;
      const enCours = bonbons.bilan(s);
      jkFinit(s);
      const b2 = bonbons.bilan(s);
      const juste = b1.issue === 'perdu' && enCours === null && s.res.ts > t1 && s.res.ts > s.rabTs &&
        (s.res.won ? b2.issue === 'gagne' && b2.id !== b1.id : (s.res.bloque || s.n > 0) && b2.issue === 'perdu' && b2.id === b1.id);
      if (s.res.won) reussites++; else echecs++;
      if (!juste) faux.push([c, L, b1, b2]);
    }
  } finally { Date.now = horloge; }
  check('T11 bilan (' + servis + ' Rab servis) : échec, Rab, échec = une seule défaite ; échec, Rab, réussite = une défaite et une victoire',
    reussites >= 5 && echecs >= 5 && !faux.length, { reussites, echecs, faux });
}

// T17 : la Pochette-surprise, le joker d'avant-niveau (un rayé et un enveloppé posés par « Jouer ! »)
const jkGo = plus => Object.assign({ t: 'go', pochette: true }, plus);
/* un niveau resté sur sa fenêtre de début */
function jkIntro(lvl, graine) {
  const st = bonbons.create(['Solo']);
  bonbons._setRandom(bonbons._mulberry(graine));
  bonbons.apply(st, 0, { t: 'start', lvl });
  return st;
}
const jkEcart = (a, b) => Math.max(Math.abs((a >> 3) - (b >> 3)), Math.abs(a % 8 - b % 8));
{
  const PLACE = 'Pas de place pour la Pochette-surprise sur ce plateau.', AVANT = 'La Pochette-surprise s’ouvre avant le premier coup.', SEULE = 'Une seule Pochette-surprise par partie.';
  // tous les niveaux dessinés, des niveaux générés : trois plateaux chacun
  const niveaux = [];
  for (let L = 1; L <= 60; L++) niveaux.push(L);
  [61, 77, 104, 300, 1234, 3002].forEach(L => niveaux.push(L));
  const faux = [], sens = { 1: 0, 2: 0 }, cases = new Set();
  let plateaux = 0, gardes = 0;
  niveaux.forEach(L => {
    for (let k = 0; k < 3; k++) {
      const st = jkIntro(L, 1700000 + 100 * L + k), p = st.players[0], E = () => bonbons._ctxOf(st, p, null);
      const avant = GG.clone(p), coups = bonbons._allMoves(E()).length, trous = st.holes.slice();
      const oui = bonbons._refusPochette(st, p) === null, r = bonbons.apply(st, 0, jkGo());
      const poses = [], b = p.board;
      let ailleurs = true;
      for (let i = 0; i < 64; i++) {
        const x = avant.board[i], y = b[i];
        if (!x !== !y || (x && (x.t !== y.t || x.id !== y.id))) ailleurs = false; // couleur ou place changée
        else if (x && x.s !== y.s) poses.push(i);
      }
      const rayes = poses.filter(i => b[i].s === 1 || b[i].s === 2), enveloppes = poses.filter(i => b[i].s === 3), apres = bonbons._allMoves(E()).length;
      const bon = poses.length === 2 && rayes.length === 1 && enveloppes.length === 1 && jkEcart(poses[0], poses[1]) >= 2 &&
        poses.every(i => avant.board[i].t >= 0 && avant.board[i].s === 0 && !trous[i] && !avant.block[i]);
      const film = p.fx && p.fx.n === 'j1' && p.fx.cout === 0 && p.fx.gain === 0 && p.fx.kind === 'joker' && p.fx.joker === 'pochette' && p.fx.steps.length === 1 &&
        p.fx.steps[0].k === 'pochette' && JSON.stringify(p.fx.steps[0].cells) === JSON.stringify([rayes[0], enveloppes[0]].map(i => [i, b[i].id, b[i].s])) &&
        p.fx.before.b.every((x, i) => (x ? x[2] : 0) === (avant.board[i] ? avant.board[i].s : 0)) && filmJuste(p) && bonbons._valeursAvant(st, p, p.fx).moves === p.moves;
      const reste = st.phase === 'play' && st.intro === false && st.jk.pochette === 1 && st.nf === 1 && st.n === 0 && p.score === 0 && p.lastGain === 0 && p.moves === avant.moves &&
        JSON.stringify([p.jelly, p.block, p.got]) === JSON.stringify([avant.jelly, avant.block, avant.got]);
      plateaux++;
      if (bonbons._findRuns(b).length === 0 && apres >= coups && apres > 0 && bonbons._hasMoveE(E())) gardes++;
      if (!(oui && r.ok && ailleurs && bon && film && reste)) { if (faux.length < 5) faux.push([L, k, r, { oui, ailleurs, bon, film, reste }, poses]); }
      else { sens[b[rayes[0]].s]++; poses.forEach(i => cases.add(i)); }
    }
  });
  check('T17 pochette, ' + plateaux + ' plateaux : un rayé et un enveloppé sur deux bonbons ordinaires jamais voisins, couleurs intactes, ni coup ni point, film exact', !faux.length, faux);
  check('T17 pochette : aucun alignement créé, aucun échange possible perdu', gardes === plateaux, [gardes, plateaux]);
  check('T17 pochette : rayures dans les deux sens, partout sur le plateau', sens[1] > 60 && sens[2] > 60 && cases.size === 64, [sens, cases.size]);

  // les refus : l'état ne change pas d'un octet
  const st = jkIntro(8, 1790001), p = st.players[0];
  const pose = bonbons.apply(st, 0, jkGo()).ok;
  check('T17 refus : une seule pochette par partie', pose && jkRefusIntact(st, jkGo(), SEULE) && bonbons._refusPochette(st, p) === SEULE);
  const jeu = jkNiveau(8, 1790002);
  check('T17 refus : le niveau a commencé', jkRefusIntact(jeu, jkGo(), AVANT));
  jkEchec(jeu, 100);
  check('T17 refus : niveau terminé, ou carte ouverte', jkRefusIntact(jeu, jkGo(), 'Aucun niveau en cours.') && bonbons._refusPochette(jeu, jeu.players[0]) === AVANT &&
    jkRefusIntact(bonbons.create(['Solo']), jkGo(), 'Aucun niveau en cours.'));
  const course = bonbons.create(['Ana', 'Bob']);
  bonbons.apply(course, 0, { t: 'level', l: 'facile' });
  check('T17 refus : jamais dans une course à plusieurs', [0, 1].every(j => jkRefusIntact(course, jkGo(), 'Les jokers ne servent que dans l’aventure.', j)));
  check('T17 refus : la pochette n’est pas un joker de plateau', jkRefusIntact(jkNiveau(8, 1790003), { t: 'joker', k: 'pochette', i: 27 }, 'Joker inconnu.'));
  const eteint = jkIntro(8, 1790004);
  bonbons._jokersActifs(false);
  const refusEteint = jkRefusIntact(eteint, jkGo(), 'Les jokers ne sont pas disponibles.');
  const sans = bonbons.apply(eteint, 0, { t: 'go' }).ok;
  bonbons._jokersActifs(true);
  check('T17 interrupteur éteint : la pochette se refuse, « Jouer ! » marche toujours', refusEteint && sans && eteint.intro === false && !eteint.jk.pochette && eteint.players[0].fx === null);

  // les plateaux serrés : que des voisins, un seul bonbon ordinaire, aucun échange possible
  const serre = (garde, prepare) => { const x = jkIntro(1, 1790005), q = x.players[0]; q.board = safeBoard(); for (let i = 0; i < 64; i++) if (garde.indexOf(i) < 0) prepare(q, i, x); return x; };
  const mur = (q, i) => { q.block[i] = 1; q.board[i] = null; };
  check('T17 refus : pas la place de deux cases séparées', [[27, 28, 35, 36], [27], [], [9, 10, 11].slice(0, 2)].every(g => jkRefusIntact(serre(g, mur), jkGo(), PLACE)));
  const speciaux = serre([0, 9], (q, i) => { q.board[i].s = 1 + i % 3; });
  check('T17 refus : jamais sur un spécial (restent deux cases voisines en diagonale)', jkRefusIntact(speciaux, jkGo(), PLACE));
  const fige = jkIntro(1, 1790006), pf = fige.players[0];
  for (let i = 0; i < 64; i++) { pf.board[i].t = (Math.floor(i / 8) % 2) * 2 + (i % 2); pf.board[i].s = 0; }
  check('T17 refus : plateau sans aucun échange (ancienne sauvegarde) ; sans pochette, « Jouer ! » le mélange',
    jkRefusIntact(fige, jkGo(), PLACE) && bonbons.apply(fige, 0, { t: 'go' }).ok && bonbons._hasMoveE(bonbons._ctxOf(fige, pf, null)));
  // une seule paire possible : 0 et 63 (tout le reste est spécial, sucre magique, noisette ou meringue)
  const paire = serre([0, 63], (q, i) => { if (i % 4 === 1) q.board[i] = { t: JK_ING, s: 0 }; else if (i % 4 === 2) q.board[i] = { t: JK_ARC, s: 0 }; else if (i % 8 === 3) mur(q, i); else q.board[i].s = 1 + i % 3; });
  const avantP = JSON.stringify(paire.players[0].board.map((c, i) => i === 0 || i === 63 ? 0 : c && [c.t, c.s])), okP = bonbons.apply(paire, 0, jkGo()).ok, bp = paire.players[0].board;
  check('T17 : une seule paire possible, c’est elle ; rien d’autre ne bouge', okP && [bp[0].s, bp[63].s].sort().join().replace('2', '1') === '1,3' &&
    JSON.stringify(bp.map((c, i) => i === 0 || i === 63 ? 0 : c && [c.t, c.s])) === avantP, [bp[0], bp[63]]);

  // d'une tentative à l'autre, et les anciennes sauvegardes
  jkFinit(st);
  bonbons.apply(st, 0, { t: 'start', lvl: 8 });
  check('T17 : « Rejouer » repart sans pochette, et on peut en reprendre une', st.intro === true && !st.jk.pochette && st.nf === 0 && st.players[0].fx === null &&
    st.players[0].board.every(c => !c || c.s === 0) && bonbons._refusPochette(st, st.players[0]) === null);
  bonbons.apply(st, 0, { t: 'backmap' });
  check('T17 : quitter la fenêtre de début ne pose rien', st.phase === 'setup' && !st.jk.pochette);
  const vieux = jkIntro(8, 1790007);
  delete vieux.jk; delete vieux.nf; delete vieux.rabTs;
  check('T17 : une ancienne sauvegarde arrêtée sur la fenêtre de début accepte la pochette', bonbons.apply(vieux, 0, jkGo()).ok && vieux.jk.pochette === 1 && vieux.players[0].fx.n === 'j1');
  // sans film (parties simulées) : le même plateau ; et les autres jokers gardent leurs limites
  const a1 = jkIntro(8, 1790008), a2 = jkIntro(8, 1790008);
  bonbons._setRandom(bonbons._mulberry(5)); bonbons.apply(a1, 0, jkGo());
  bonbons._setRandom(bonbons._mulberry(5)); bonbons.apply(a2, 0, jkGo({ anim: false }));
  check('T17 : sans film, exactement le même plateau', JSON.stringify(a1.players[0].board) === JSON.stringify(a2.players[0].board) && a2.players[0].fx.steps === null);
  check('T17 : les jokers de plateau se jouent ensuite comme avant', bonbons.apply(a1, 0, jkCuillere(a1.players[0].board.findIndex(c => c && c.t >= 0))).ok && a1.players[0].fx.n === 'j2' && JSON.stringify(a1.jk) === '{"pochette":1,"cuillere":1}', a1.jk);
}

// T16 : une marche au hasard dans le moteur
{
  const h = bonbons._mulberry(20260722), tire = n => Math.floor(h() * n); // hasard de la marche, distinct de celui du jeu
  const niveaux = [1, 2, 3, 5, 8, 11, 13, 14, 17, 18, 21, 22, 24, 28, 30, 33, 40, 47, 56, 60, 300, 3002];
  const nb = { actions: 0, films: 0, jokers: 0, rab: 0, refus: 0, finals: 0, pochettes: 0 }, faux = [];
  for (let tour = 0; nb.actions < 5000; tour++) {
    const lvl = niveaux[tour % niveaux.length], st = tour % 4 === 1 ? jkIntro(lvl, 770000 + tour) : jkNiveau(lvl, 770000 + tour), p = st.players[0];
    if (st.intro) { // une partie sur quatre s'ouvre avec la Pochette-surprise
      if (bonbons.apply(st, 0, jkGo()).ok && filmJuste(p)) nb.pochettes++; else faux.push(['pochette', lvl, 770000 + tour]);
    }
    if (tour % 3) p.moves = 2 + tire(10); // des échecs (donc des Rab) plus souvent
    for (let k = 0; k < 40 && nb.actions < 5000; k++) {
      const x = h(), fini = st.phase === 'result';
      let action;
      if (fini ? x < 0.55 : x < 0.03) action = { t: 'rab' };
      else if (fini ? x < 0.6 : x < 0.25) action = { t: 'joker', k: h() < 0.7 ? 'cuillere' : 'croix', i: tire(68) - 2 };
      else if (fini ? x < 0.65 : x < 0.32) { const a = tire(64); action = { t: 'swap', a, b: a + [1, -1, 8, -8, 9][tire(5)] }; }
      else if (fini) break;
      else { // un coup valable : une fois sur deux le meilleur, sinon au hasard
        const m = bonbons._allMoves(bonbons._ctxOf(st, p, null)), c = h() < 0.5 ? bonbons._meilleurCoup(st, p) : m[tire(m.length)];
        action = { t: 'swap', a: c[0], b: c[1] };
      }
      const avant = JSON.stringify(st), film = p.fx, coups = p.moves;
      const r = bonbons.apply(st, 0, action);
      nb.actions++;
      const note = quoi => { if (faux.length < 5) faux.push([quoi, lvl, 770000 + tour, k, action]); };
      if (!r.ok) { nb.refus++; if (JSON.stringify(st) !== avant) note('un refus a changé l’état'); continue; }
      if (action.t === 'rab') nb.rab++;
      if (action.t === 'joker') { nb.jokers++; if (st.phase === 'play' && p.moves !== coups) note('un joker a coûté un coup'); }
      if (p.moves < 0) note('coups négatifs');
      if (st.phase === 'play' && bonbons._findRuns(p.board).length) note('alignement en attente');
      const ids = p.board.filter(Boolean).map(pc => pc.id);
      if (new Set(ids).size !== ids.length || ids.some(id => !id)) note('identifiants en double');
      if (p.fx !== film) {
        nb.films++;
        if (st.res && st.res.bonusCoups) nb.finals++;
        if (!filmJuste(p)) note('film faux');
      } else if (action.t === 'joker') note('joker sans film');
    }
  }
  check('T16 marche au hasard : ' + nb.actions + ' actions, ' + nb.films + ' films justes, ' + nb.jokers + ' jokers, ' + nb.rab + ' Rab, ' + nb.finals + ' sucres finaux, ' + nb.pochettes + ' pochettes, ' + nb.refus + ' refus sans trace',
    !faux.length && nb.jokers > 300 && nb.pochettes > 30 && nb.rab > 20 && nb.finals > 50 && nb.refus > 300, { nb, faux });
}

// ----- la tirelire : fonctions pures (mod._sac) -----
const SAC = bonbons._sac, JK = bonbons._JOKERS;
const gagne = (lvl, score, ts) => ({ won: true, stars: 1, score, lvl, ts });
const perdu = (lvl, score, ts) => ({ won: false, stars: 0, score, lvl, ts });
{
  // T1 : crédit idempotent
  const s = SAC.vide(), un = SAC.crediter(s, gagne(4, 12345, 1000)), apres = JSON.stringify(s);
  check('T1 crédit : 12 345 points de record neuf = 12 pépites', un === 12 && s.pts === 12 && s.rec[4] === 12345 && s.der.id === '1000-4' && s.der.gain === 12 && s.der.plein === 0, s);
  check('T1 crédit idempotent : le même résultat une seconde fois ne donne rien', SAC.crediter(s, gagne(4, 12345, 1000)) === 0 && JSON.stringify(s) === apres);
  check('T1 : le même score, un autre résultat, ne donne rien non plus', SAC.crediter(s, gagne(4, 12345, 2000)) === 0 && s.pts === 12 && s.der.gain === 0);
  check('T1 : seuls les milliers nouveaux du record comptent (12 345 puis 13 001 : 1 pépite)', SAC.crediter(s, gagne(4, 13001, 3000)) === 1 && s.pts === 13 && s.rec[4] === 13001);

  // T2 : un échec ne verse rien, même avec un score plus haut que le record
  const avant = JSON.stringify(s);
  check('T2 : un échec verse 0 et ne touche pas au record', SAC.crediter(s, perdu(4, 99000, 4000)) === 0 && SAC.crediter(s, perdu(5, 99000, 4001)) === 0 && JSON.stringify(s) === avant);

  // T3 : dix réussites du même niveau
  const d = SAC.vide(), scores = [8200, 7999, 15400, 15399, 9000, 22999, 23000, 4000, 31750, 30000];
  const somme = scores.reduce((t, x, k) => t + SAC.crediter(d, gagne(9, x, 5000 + k)), 0);
  check('T3 : dix réussites du même niveau rapportent en tout les milliers du meilleur score', somme === 31 && d.pts === 31 && d.rec[9] === 31750, [somme, d.pts]);

  // T4 : chaque opération et son contraire
  const paires = [
    ['prendre puis rendre', x => SAC.prendre(x, 'cuillere'), x => SAC.rendre(x, 'cuillere')],
    ['prendre puis rendre un Éclair', x => SAC.prendre(x, 'croix'), x => SAC.rendre(x, 'croix')],
    ['acheter puis annuler', x => SAC.acheter(x, 'cuillere'), x => SAC.annuler(x, 'cuillere')],
    ['acheter puis annuler un Éclair', x => SAC.acheter(x, 'croix'), x => SAC.annuler(x, 'croix')],
    ['prendre puis rendre une pochette', x => SAC.prendre(x, 'pochette'), x => SAC.rendre(x, 'pochette')],
    ['acheter puis annuler une pochette', x => SAC.acheter(x, 'pochette'), x => SAC.annuler(x, 'pochette')],
    ['pochette du stock servie puis rendue', x => SAC.payerPochette(x, '5-8'), x => SAC.rendrePochette(x, '5-8')],
    ['pochette payée en pépites puis rendue', x => { x.stock.pochette = 0; return SAC.payerPochette(x, '5-8'); }, x => { SAC.rendrePochette(x, '5-8'); x.stock.pochette = 1; }],
    ['Rab payé puis remboursé', x => SAC.payerRab(x, false), x => SAC.rembourserRab(x, false)],
    ['Rab offert puis rendu', x => SAC.payerRab(x, true), x => SAC.rembourserRab(x, true)]
  ];
  paires.forEach(([nom, faire, defaire]) => {
    const x = SAC.normaliser({ v: 1, pts: 200, stock: { cuillere: 1, croix: 1, pochette: 1 }, rabOffert: 0 }), a = JSON.stringify(x);
    const fait = faire(x) === true, change = JSON.stringify(x) !== a;
    defaire(x);
    check('T4 aller-retour : ' + nom + ' = même tirelire', fait && change && JSON.stringify(x) === a, x);
  });

  // T5 : plafonds et refus
  const p = SAC.normaliser({ v: 1, pts: 9990 });
  check('T5 : la tirelire s’arrête à 9 999 pépites et le dit (der.plein)', SAC.crediter(p, gagne(1, 25000, 1)) === 9 && p.pts === 9999 && p.der.gain === 9 && p.der.plein === 1 && p.rec[1] === 25000, p);
  const juste = SAC.normaliser({ v: 1, pts: 9990 });
  check('T5 : pleine tout juste, rien n’est rogné', SAC.crediter(juste, gagne(1, 9000, 1)) === 9 && juste.pts === 9999 && juste.der.plein === 0, juste);
  const riche = SAC.normaliser({ v: 1, pts: 9999, stock: { cuillere: 2, croix: 3 } });
  check('T5 : trois au plus en stock', SAC.acheter(riche, 'cuillere') === true && SAC.acheter(riche, 'cuillere') === false && SAC.acheter(riche, 'croix') === false &&
    riche.stock.cuillere === 3 && riche.stock.croix === 3 && riche.pts === 9999 - JK.cuillere.prix && SAC.rendre(riche, 'cuillere') && riche.stock.cuillere === 3, riche);
  const r2 = SAC.normaliser({ v: 1, pts: 9999 }), a2 = JSON.stringify(r2);
  check('T5 : le Rab et un joker inconnu ne s’achètent pas au stock', ['rab', 'marteau', '__proto__', 'constructor', undefined].every(k =>
    SAC.acheter(r2, k) === false && SAC.prendre(r2, k) === false && SAC.rendre(r2, k) === false && SAC.annuler(r2, k) === false) && JSON.stringify(r2) === a2);
  check('T5 : il manque une pépite, pas d’achat ; le compte exact suffit', ['cuillere', 'croix', 'pochette'].every(k => {
    const x = SAC.normaliser({ v: 1, pts: JK[k].prix - 1 }), a = JSON.stringify(x), y = SAC.normaliser({ v: 1, pts: JK[k].prix });
    return SAC.acheter(x, k) === false && JSON.stringify(x) === a && SAC.acheter(y, k) === true && y.pts === 0 && y.stock[k] === 1;
  }));
  check('T5 : stock vide, rien à prendre ni à annuler', ['cuillere', 'croix', 'pochette'].every(k => SAC.prendre(r2, k) === false && SAC.annuler(r2, k) === false) && JSON.stringify(r2) === a2);
  const o = SAC.normaliser({ v: 1, pts: 50 }), pris = SAC.payerRab(o, true), apresO = JSON.stringify(o);
  check('T5 : le Rab offert ne se prend qu’une fois et ne touche jamais aux pépites', pris === true && o.rabOffert === 1 && o.pts === 50 && SAC.payerRab(o, true) === false && JSON.stringify(o) === apresO, o);
  const pauvre = SAC.normaliser({ v: 1, pts: JK.rab.prix - 1 }), aP = JSON.stringify(pauvre);
  check('T5 : il manque une pépite, pas de Rab payant', SAC.payerRab(pauvre, false) === false && JSON.stringify(pauvre) === aP);
  check('T5 : table des jokers et tirelire d’accord sur le stock', JK.cuillere.stock === SAC.STOCK_MAX && JK.croix.stock === SAC.STOCK_MAX && JK.pochette.stock === SAC.STOCK_MAX && SAC.PLAFOND === 9999 && SAC.DOTATION_MAX === 300);

  // T6 : migration d'un joueur existant, puis kit
  const m1 = SAC.migrer({ lvl: 5, stars: { 1: 3, 2: 1, 3: 0, 4: 2 }, best: { 1: 12900, 2: 4999, 3: 50000, 4: 7000, 5: 80000, x: 9000, 0: 9000 } });
  check('T6 migration : seuls les niveaux réussis (une étoile au moins) comptent, somme exacte des milliers',
    JSON.stringify(m1.rec) === '{"1":12900,"2":4999,"4":7000}' && m1.pts === 12 + 4 + 7 && m1.kit === 0 && m1.rabOffert === 0 && m1.der === null, m1);
  const gros = { lvl: 41, stars: {}, best: {} };
  for (let L = 1; L <= 40; L++) { gros.stars[L] = 2; gros.best[L] = 20000; }
  const m2 = SAC.migrer(gros);
  check('T6 migration : dotation plafonnée à 300 pépites, records gardés', m2.pts === 300 && Object.keys(m2.rec).length === 40, m2.pts);
  check('T6 migration : rien, ou une carte abîmée, donne une tirelire vide', [undefined, null, {}, { best: null, stars: 3 }, { best: { 1: 'abc', 2: -5000 }, stars: { 1: 3, 2: 3 } }]
    .every(x => JSON.stringify(SAC.migrer(x)) === JSON.stringify(SAC.vide())));
  const k = SAC.vide();
  check('T6 kit : rien aux niveaux 1 et 2, une cuillère et un Éclair au niveau 3, une seule fois',
    SAC.ouvrir(k, 1) === false && SAC.ouvrir(k, 2) === false && k.kit === 0 && SAC.ouvrir(k, 3) === true && k.kit === 1 && k.stock.cuillere === 1 && k.stock.croix === 1 &&
    SAC.ouvrir(k, 4) === false && k.stock.cuillere === 1 && k.stock.croix === 1 && k.pts === 0, k);

  // T7 : données abîmées
  const sale = JSON.parse('{"v":1,"pts":"250","rec":{"0":5000,"x":5000,"1234567":5000,"__proto__":9000,"7":"8000","8":-3,"9":1e30,"10":12.7,"11":null,"12":{"a":1},"13":[5]},' +
    '"stock":{"cuillere":99,"croix":"2","pochette":2.9,"rab":3,"marteau":5,"__proto__":{"x":1}},"kit":7,"rabOffert":-2,"demo":"3","der":{"id":"12-7","gain":1e9,"plein":"oui","kit":0,"z":1},"poch":{"id":"12-7","pep":"oui","z":1},"pirate":true}');
  sale.rec['15'] = NaN;
  const n = SAC.normaliser(sale);
  check('T7 lecture : valeurs bornées, clés de niveau et stock filtrés, champs inconnus retirés',
    JSON.stringify(n) === JSON.stringify({ v: 1, pts: 250, rec: { 7: 8000, 9: 99999999, 10: 12 }, stock: { cuillere: 3, croix: 2, pochette: 2 }, kit: 2, rabOffert: 0, demo: 3, der: { id: '12-7', gain: 9999, plein: 1, kit: 0 }, poch: { id: '12-7', pep: 1 } }), n);
  check('T7 lecture : rien n’a fui dans les prototypes', ({}).x === undefined && Object.getPrototypeOf(n.rec) === Object.prototype && Object.getPrototypeOf(n.stock) === Object.prototype);
  const nan = JSON.parse('{"v":1,"stock":{}}');
  nan.pts = NaN; nan.stock.cuillere = Infinity; nan.kit = -Infinity;
  check('T7 lecture : NaN et l’infini valent zéro', JSON.stringify(SAC.normaliser(nan)) === JSON.stringify(SAC.vide()), SAC.normaliser(nan));
  check('T7 lecture : der sans id, ou id trop long, tombe', [{ id: 'a'.repeat(41), gain: 3 }, { gain: 3 }, { id: 7 }, 'x', [1], 5].every(der => SAC.normaliser({ v: 1, der }).der === null));
  check('T7 lecture : poch sans id, ou id trop long, tombe', [{ id: 'a'.repeat(41), pep: 1 }, { pep: 1 }, { id: '' }, { id: 7 }, 'x', [1], 5].every(poch => SAC.normaliser({ v: 1, poch }).poch === null));
  check('T7 lecture : n’importe quoi donne une tirelire vide, sans exception',
    [null, undefined, 0, 'sac', true, [], [1, 2], { rec: 5, stock: 'non', pts: {} }, { rec: [], stock: [3, 3] }].every(x => JSON.stringify(SAC.normaliser(x)) === JSON.stringify(SAC.vide())));
  const propre = JSON.stringify(n);
  check('T7 lecture : relire une tirelire propre ne la change pas', JSON.stringify(SAC.normaliser(JSON.parse(propre))) === propre);
}

// ----- T18 : chaque Pochette-surprise posée se paie, et se rend là où elle a été prise -----
{
  const P = JK.pochette.prix, neuf = plus => SAC.normaliser(Object.assign({ v: 1 }, plus));
  let x = neuf({ pts: 500, stock: { cuillere: 1, croix: 2, pochette: 2 } });
  const un = SAC.payerPochette(x, '100-8');
  check('T18 : le stock d’abord, les pépites et les autres jokers ne bougent pas', un === true && x.stock.pochette === 1 && x.pts === 500 && x.stock.cuillere === 1 && x.stock.croix === 2 && JSON.stringify(x.poch) === '{"id":"100-8","pep":0}', x);
  const apres = JSON.stringify(x);
  check('T18 : une autre tentative ne peut pas se faire rembourser celle-ci', SAC.rendrePochette(x, '101-8') === false && SAC.rendrePochette(x, '') === false && JSON.stringify(x) === apres);
  // (le même début de niveau ouvert dans deux onglets : deux pochettes posées, deux débitées)
  check('T18 : la même tentative dans un second onglet se paie aussi', SAC.payerPochette(x, '100-8') === true && x.stock.pochette === 0 && x.pts === 500 && JSON.stringify(x.poch) === '{"id":"100-8","pep":0}', x);
  SAC.payerPochette(x, '300-9');
  check('T18 : stock vide, elle se paie en pépites', x.stock.pochette === 0 && x.pts === 500 - P && JSON.stringify(x.poch) === '{"id":"300-9","pep":1}', x);
  check('T18 : rendue là où elle a été prise, une seule fois', SAC.rendrePochette(x, '300-9') === true && x.pts === 500 && x.stock.pochette === 0 && x.poch === null && SAC.rendrePochette(x, '300-9') === false && x.pts === 500, x);
  x = neuf({ pts: P - 1 });
  const pauvre = JSON.stringify(x);
  check('T18 : il manque une pépite, rien ne se passe ; le compte exact suffit', SAC.payerPochette(x, '1-8') === false && JSON.stringify(x) === pauvre && (() => { const y = neuf({ pts: P }); return SAC.payerPochette(y, '1-8') && y.pts === 0; })());
  x = neuf({ pts: 9999, stock: { pochette: 3 }, poch: { id: '1-8', pep: 0 } });
  const y = neuf({ pts: 9999, poch: { id: '1-8', pep: 1 } });
  check('T18 : un remboursement ne dépasse jamais les plafonds', SAC.rendrePochette(x, '1-8') && x.stock.pochette === 3 && SAC.rendrePochette(y, '1-8') && y.pts === 9999);
  const st = jkIntro(8, 1800001), id = SAC.idPochette(st);
  bonbons.apply(st, 0, { t: 'go' });
  jkFinit(st);
  st.startTs -= 5; // (la tentative suivante commence plus tard, même sur une machine très rapide)
  const idAvant = SAC.idPochette(st);
  bonbons.apply(st, 0, { t: 'start', lvl: 8 });
  check('T18 : l’identité de la tentative suit la partie, et change avec « Rejouer »', /^\d+-8$/.test(id) && SAC.idPochette(JSON.parse(JSON.stringify(st))) === SAC.idPochette(st) && SAC.idPochette(st) !== idAvant, [id, idAvant]);
}

// ----- T12 : lecture et écriture, avec un localStorage factice -----
{
  const CLE = 'gg-bonbons-sac', CARTE = 'gg-bonbons-map';
  let boite = {}, bloque = false;
  global.localStorage = {
    getItem: k => Object.prototype.hasOwnProperty.call(boite, k) ? boite[k] : null,
    setItem: (k, v) => { if (bloque) throw new Error('plein'); boite[k] = String(v); },
    removeItem: k => { delete boite[k]; }
  };
  try {
    const sac = () => JSON.parse(boite[CLE]), carte = () => JSON.parse(boite[CARTE]);
    const pose = (c, s) => { boite = {}; if (c) boite[CARTE] = JSON.stringify(c); if (s) boite[CLE] = typeof s === 'string' ? s : JSON.stringify(s); };
    const fini = (lvl, score, ts, plus) => ({ solo: true, phase: 'result', soloLvl: lvl, res: Object.assign({ won: true, stars: 2, score, lvl, ts }, plus) });
    const plein = plus => Object.assign({ v: 1, pts: 40, rec: {}, stock: { cuillere: 0, croix: 0 }, kit: 2, rabOffert: 1, demo: 3, der: null }, plus);

    pose({ lvl: 5, stars: { 1: 3, 2: 2, 3: 1, 4: 1 }, best: { 1: 20500, 2: 9000, 3: 8000, 4: 7000, 5: 30000 } });
    let s = bonbons._lisSac();
    check('T12 première lecture : migration, kit, et la clé est écrite aussitôt', s.pts === 44 && s.kit === 1 && s.stock.cuillere === 1 && s.stock.croix === 1 && !s.rec[5] &&
      JSON.stringify(sac()) === JSON.stringify(s), s);
    s = bonbons._lisSac();
    check('T12 deuxième lecture : ni seconde dotation, ni second kit', s.pts === 44 && s.stock.cuillere === 1 && s.stock.croix === 1);

    // crédit d'une vraie réussite, par la fonction même de l'écran
    pose({ lvl: 5, stars: { 1: 3 }, best: { 1: 20500 }, theme: 'nuit', autre: [1, 2] }, plein());
    const st5 = fini(5, 17800, 9001);
    bonbons._enregistreResultat({}, st5);
    check('T12 réussite : la tirelire est créditée, la carte avance et garde ses clés inconnues',
      sac().pts === 57 && sac().rec[5] === 17800 && sac().der.id === '9001-5' && sac().der.gain === 17 && sac().der.kit === 0 &&
      carte().lvl === 6 && carte().best[5] === 17800 && carte().stars[5] === 2 && carte().theme === 'nuit' && carte().autre.length === 2, [sac(), carte()]);
    const fige = JSON.stringify(boite);
    bonbons._enregistreResultat({}, st5);
    check('T12 réussite : un second appel (reprise, nouveau rendu) ne crédite rien', JSON.stringify(boite) === fige);
    bonbons._enregistreResultat({}, fini(6, 50000, 9002, { won: false, stars: 0 }));
    check('T12 échec : aucune pépite, aucun record de réussite ; la carte n’avance pas', sac().pts === 57 && !sac().rec[6] && sac().der.id === '9001-5' && carte().lvl === 6 && carte().best[6] === 50000, sac());

    pose({ lvl: 5, stars: { 1: 3 }, best: { 1: 10000 } });
    bonbons._enregistreResultat({}, fini(1, 25300, 9012));
    check('T12 joueur existant, premier résultat sur un ancien niveau : migration d’abord, puis le seul progrès',
      sac().pts === 10 + 15 && sac().der.gain === 15 && sac().rec[1] === 25300 && sac().kit === 1 && sac().der.kit === 0 && sac().stock.croix === 1, sac());

    // un sac relu juste avant d'écrire : l'achat et le gain d'un autre onglet ne sont pas perdus
    pose({ lvl: 9, stars: {}, best: {} }, plein());
    const lu = bonbons._lisSac();
    lu.pts += 50; lu.stock.croix = 3;
    boite[CLE] = JSON.stringify(lu);
    bonbons._enregistreResultat({}, fini(8, 21000, 9003));
    check('T12 deux onglets : ce que l’autre a écrit reste', sac().pts === 40 + 50 + 21 && sac().stock.croix === 3, sac());

    // la carte : "7" devient 7
    pose({ lvl: '7', stars: {}, best: {} }, plein());
    bonbons._enregistreResultat({}, fini(7, 15000, 9004));
    check('T12 carte abîmée : un niveau écrit en texte ne bloque plus la progression', carte().lvl === 8, carte());
    pose({ lvl: 4, stars: 'x', best: 3 }, plein());
    bonbons._enregistreResultat({}, fini(4, 15000, 9005));
    check('T12 carte abîmée : étoiles et records illisibles repartent de zéro', carte().lvl === 5 && carte().best[4] === 15000 && carte().stars[4] === 2, carte());
    const carteLue = JSON.stringify({ lvl: '7', stars: {}, best: {} });
    boite = {}; boite[CARTE] = carteLue;
    bonbons._lisSac();
    check('T12 : lire la carte ne la réécrit jamais', boite[CARTE] === carteLue);

    // le kit
    pose({ lvl: 5, stars: {}, best: {} }, plein({ kit: 0, stock: { cuillere: 1, croix: 0 } }));
    s = bonbons._lisSac();
    check('T12 kit : une tirelire restée à kit 0 le reçoit à la lecture, et c’est écrit', s.kit === 1 && s.stock.cuillere === 2 && s.stock.croix === 1 && s.pts === 40 && JSON.stringify(sac()) === JSON.stringify(s), s);
    pose({ lvl: 2, stars: { 1: 2 }, best: { 1: 9000 } }, plein({ kit: 0 }));
    bonbons._enregistreResultat({}, fini(2, 12000, 9006));
    const ouvre = sac();
    bonbons._enregistreResultat({}, fini(3, 12000, 9007));
    check('T12 kit : la réussite du niveau 2 ouvre la Confiserie et le dit (der.kit), la suivante non',
      ouvre.der.kit === 1 && ouvre.der.id === '9006-2' && ouvre.kit === 1 && ouvre.stock.cuillere === 1 && ouvre.stock.croix === 1 && sac().der.kit === 0 && sac().kit === 1 && sac().stock.croix === 1, [ouvre, sac()]);
    boite = {};
    bonbons._enregistreResultat({}, fini(1, 12000, 9008));
    check('T12 tout premier niveau, sans aucune donnée : crédité, pas encore de kit', sac().pts === 12 && sac().kit === 0 && sac().stock.cuillere === 0 && carte().lvl === 2, sac());

    // le sac d'un joueur du lot 1, avant la Pochette-surprise : lu tel quel, rien de perdu, rien d'offert
    const lot1 = { v: 1, pts: 137, rec: { 4: 18200, 40: 31999 }, stock: { cuillere: 2, croix: 3 }, kit: 2, rabOffert: 1, demo: 3, der: { id: '9001-40', gain: 5, plein: 0, kit: 0 } };
    pose({ lvl: 41, stars: { 4: 3, 40: 1 }, best: { 4: 18200, 40: 31999 } }, lot1);
    const brut = boite[CLE];
    s = bonbons._lisSac();
    check('T12 sac d’avant la Pochette-surprise : lu sans rien perdre ni offrir, et sans être réécrit', boite[CLE] === brut &&
      JSON.stringify(s) === JSON.stringify(Object.assign({}, lot1, { stock: { cuillere: 2, croix: 3, pochette: 0 }, poch: null })), s);
    bonbons._enregistreResultat({}, fini(40, 33100, 9020));
    check('T12 sac d’avant la Pochette-surprise : le gain suivant s’ajoute au reste', sac().pts === 139 && sac().rec[4] === 18200 && sac().rec[40] === 33100 && sac().stock.cuillere === 2 && sac().stock.croix === 3 &&
      sac().stock.pochette === 0 && sac().kit === 2 && sac().rabOffert === 1 && sac().demo === 3, sac());

    // l'appli tuée juste après « Jouer ! » : la partie enregistrée attend encore sur sa fenêtre de début
    const partieDe = (st, jeu) => { boite['gg-partie'] = JSON.stringify({ v: 2, type: 'mini', jeu: jeu || 'bonbons', bots: 0, state: st, me: 0, ts: 1 }); };
    const debut = jkIntro(8, 1800002), servie = SAC.normaliser({ v: 1, poch: { id: SAC.idPochette(debut), pep: 1 } });
    partieDe(debut);
    const perdueLa = bonbons._pochettePerdue(servie), autre = bonbons._pochettePerdue(SAC.normaliser({ v: 1, poch: { id: '5-8', pep: 1 } })), rien = bonbons._pochettePerdue(SAC.vide());
    partieDe(debut, 'sudoku');
    const autreJeu = bonbons._pochettePerdue(servie);
    bonbons.apply(debut, 0, jkGo());
    partieDe(debut);
    const jouee = bonbons._pochettePerdue(servie);
    const abimees = ['{pas du json', '5', '{"jeu":"bonbons"}', '{"jeu":"bonbons","state":7}', null].map(v => { if (v === null) delete boite['gg-partie']; else boite['gg-partie'] = v; return bonbons._pochettePerdue(servie); });
    check('T12 pochette perdue : seulement si la partie enregistrée est cette tentative, encore sur sa fenêtre de début', perdueLa === true && autre === false && rien === false && autreJeu === false && jouee === false && abimees.every(v => v === false),
      { perdueLa, autre, rien, autreJeu, jouee, abimees });

    // clé illisible : comme une clé absente, on migre depuis la carte
    const carteM = { lvl: 4, stars: { 1: 2, 2: 1, 3: 3 }, best: { 1: 10000, 2: 11000, 3: 12000 } };
    check('T12 clé illisible, d’une autre version ou d’un autre type : migrée depuis la carte, puis réécrite',
      ['{"v":1,"pts":', 'null', '"sac"', '[1,2]', '{"v":2,"pts":9999}', '{"pts":9999}'].every(x => {
        pose(carteM, x);
        const y = bonbons._lisSac();
        return y.v === 1 && y.pts === 33 && y.kit === 1 && y.stock.cuillere === 1 && y.stock.croix === 1 && JSON.stringify(y.rec) === '{"1":10000,"2":11000,"3":12000}' && JSON.stringify(sac()) === JSON.stringify(y);
      }));
    pose({ lvl: 41, stars: {}, best: {} });
    s = bonbons._lisSac();
    check('T12 carte à 41 sans tirelire : un seul kit, pas de pépites', s.kit === 1 && s.stock.cuillere === 1 && s.stock.croix === 1 && s.pts === 0, s);

    // stockage plein ou interdit : rien ne casse
    bloque = true; boite = {};
    let casse = null;
    try { s = bonbons._lisSac(); bonbons._enregistreResultat({}, fini(1, 5000, 9009)); } catch (e) { casse = String(e); }
    bloque = false;
    check('T12 stockage refusé par le navigateur : aucune exception, une tirelire vide à l’écran', casse === null && s.v === 1 && s.pts === 0 && !boite[CLE], casse);

    // interrupteur éteint : la tirelire n'est ni lue ni écrite, la carte s'enregistre comme avant
    pose({ lvl: 5, stars: {}, best: {} });
    bonbons._jokersActifs(false);
    try { bonbons._enregistreResultat({}, fini(5, 17800, 9010)); } finally { bonbons._jokersActifs(true); }
    check('T12 interrupteur éteint : aucune tirelire, la carte avance quand même', !boite[CLE] && carte().lvl === 6 && carte().best[5] === 17800);
  } finally { delete global.localStorage; }
}

// ----- les prix tiennent : mesures à graines fixes (re-mesure complète : tests/sim_bonbons_jokers.js) -----
{
  // T14 : sentinelle de revenu. Huit campagnes ; chaque niveau de 1 à 60 joué sans joker jusqu'à la
  // première réussite ; chaque résultat, échec compris, passe par la vraie règle de la tirelire.
  const BASE = 14732; // relevé sur la v57, avant les jokers (± 25 % : casse si le barème des points bouge)
  const campagnes = [], faux = [];
  let parties = 0;
  for (let c = 0; c < 8; c++) {
    const sac = SAC.vide();
    for (let L = 1; L <= 60; L++) {
      let reussi = false;
      for (let a = 0; a < 200 && !reussi; a++) {
        const r = jkFinit(jkNiveau(L, 9000000 + 100000 * c + 1000 * L + a));
        r.ts = ++parties;
        const verse = SAC.crediter(sac, r);
        if (verse !== (r.won ? Math.floor(r.score / 1000) : 0)) faux.push([c, L, a, r.score, verse]);
        reussi = r.won;
      }
      if (!reussi) faux.push([c, L, 'jamais réussi']);
    }
    campagnes.push(sac.pts);
  }
  const total = campagnes.reduce((s, x) => s + x, 0);
  check('T14 revenu : ' + total + ' pépites pour 480 niveaux neufs (' + (total / 480).toFixed(1) + ' par niveau, ' + parties + ' parties) ; un échec ne verse rien',
    !faux.length && total >= BASE * 0.75 && total <= BASE * 1.25, { campagnes, faux: faux.slice(0, 5) });
}
{
  // T13 : un Éclair joué d'entrée sur un niveau déjà réussi ne rapporte jamais plus que son prix,
  // face au meilleur score obtenu sans joker (quatre graines par niveau)
  const graine = (L, k) => 500000 + 1000 * L + k, prix = JK.croix.prix;
  let sansJoker = 0, reussites = 0, parties = 0, pire = { gain: -1 };
  const exclus = [], trop = [];
  for (let L = 1; L <= 60; L++) {
    let R = 0;
    for (let k = 0; k < 4; k++) { const r = jkFinit(jkNiveau(L, graine(L, k))); if (r.won) { sansJoker++; R = Math.max(R, r.score); } }
    if (!R) { exclus.push(L); continue; }
    for (let k = 0; k < 4; k++) {
      const st = jkNiveau(L, graine(L, k));
      let mieux = null;
      for (let i = 0; i < 64; i++) {
        if (st.holes[i]) continue;
        const e = GG.clone(st);
        bonbons._setRandom(bonbons._mulberry(graine(L, k) * 7 + i));
        bonbons.apply(e, 0, jkEclair(i, { anim: false }));
        const v = (e.res && e.res.won ? 1e9 : 0) - bonbons._goalLeft(e, e.players[0]) * 1000 + e.players[0].score;
        if (!mieux || v > mieux.v) mieux = { i, v };
      }
      bonbons._setRandom(bonbons._mulberry(graine(L, k)));
      bonbons.apply(st, 0, jkEclair(mieux.i, { anim: false }));
      const r = jkFinit(st);
      parties++;
      if (!r.won) continue;
      reussites++;
      const gain = Math.floor(Math.max(R, r.score) / 1000) - Math.floor(R / 1000);
      if (gain > pire.gain) pire = { gain, L, k };
      if (gain > prix) trop.push([L, k, gain]);
    }
  }
  check('T13 Éclair au coup 0 : ' + pire.gain + ' pépites au plus (niveau ' + pire.L + ') pour un prix de ' + prix + ' ; ' + reussites + ' réussites sur ' + parties + ' (sans joker : ' + sansJoker + ' sur 240)' +
    ' ; niveaux écartés, faute de réussite sans joker : ' + exclus.join(', '), !trop.length && reussites > 150, trop);
}
{
  // T19 : une Pochette-surprise ouverte sur un niveau déjà réussi rapporte en moyenne bien moins que
  // son prix, face au meilleur score obtenu sans joker (quatre graines par niveau, deux poses chacune)
  const graine = (L, k) => 500000 + 1000 * L + k, prix = JK.pochette.prix, pose = bonbons._mulberry(20261223), faux = [];
  let sans = 0, avec = 0, parties = 0, somme = 0, pire = 0;
  for (let L = 1; L <= 60; L++) {
    let R = 0;
    for (let k = 0; k < 4; k++) { const r = jkFinit(jkNiveau(L, graine(L, k))); if (r.won) { sans += 2; R = Math.max(R, r.score); } }
    for (let q = 0; q < 8; q++) {
      const st = jkIntro(L, graine(L, q >> 1));
      const g = bonbons._mulberry(graine(L, q >> 1) * 7 + q);
      bonbons._setRandom(pose);
      if (!bonbons.apply(st, 0, jkGo({ anim: false })).ok) { faux.push([L, q]); continue; }
      bonbons._setRandom(g);
      const r = jkFinit(st);
      if (r.won) avec++;
      if (!R) continue;
      parties++;
      const gain = r.won ? Math.max(0, Math.floor(r.score / 1000) - Math.floor(R / 1000)) : 0;
      somme += gain;
      pire = Math.max(pire, gain);
    }
  }
  check('T19 Pochette-surprise : ' + (somme / parties).toFixed(1) + ' pépites en moyenne pour un prix de ' + prix + ' (' + pire + ' au plus sur une partie) ; ' + avec + ' réussites sur 480 (sans joker : ' + sans + ')',
    !faux.length && parties > 400 && somme / parties < prix / 3 && avec > sans, { faux, somme, parties });
}

bonbons._setRandom(null);
// (fin des jokers)

/* ================= DISCUSSION ================= */
console.log('--- Discussion ---');
{
  check('réseau uniquement, 2 à 12 téléphones',
    chat.netOnly === true && chat.hotseat === false && chat.min === 2 && chat.max === 12);
  const c = chat.create(['Léa', 'Marc', 'Nina']);
  check('salon créé, aucun message', c.messages.length === 0 && c.players.length === 3);
  check('pas de tour de parole', chat.turnOf(c) === -1);
  check('une discussion ne se termine jamais', chat.over(c) === false);
  let r = chat.apply(c, 0, { t: 'msg', txt: '  Coucou   tout le monde ! ' });
  check('message accepté et rangé', r.ok && c.messages.length === 1);
  check('espaces superflus nettoyés', c.messages[0].txt === 'Coucou tout le monde !');
  check("l'auteur et l'heure sont notés",
    c.messages[0].p === 0 && /^\d\d:\d\d$/.test(c.messages[0].h));
  r = chat.apply(c, 1, { t: 'msg', txt: '   ' });
  check('message vide refusé', !r.ok && c.messages.length === 1);
  r = chat.apply(c, 7, { t: 'msg', txt: 'fantôme' });
  check('expéditeur inconnu refusé', !r.ok);
  r = chat.apply(c, 2, { t: 'msg', txt: 'x'.repeat(900) });
  check('message trop long tronqué à 300 caractères',
    r.ok && c.messages[1].txt.length === 300);
  for (let i = 0; i < 600; i++) chat.apply(c, i % 3, { t: 'msg', txt: 'm' + i });
  check('la conversation garde les 500 derniers messages',
    c.messages.length === 500 && c.messages[499].txt === 'm599');
  check('pas de fuite : aucune censure nécessaire (tout est public)', !chat.redact);
  // V2 : identifiants, réactions (liste blanche), « en train d'écrire »
  const d = chat.create(['Léa', 'Marc']);
  chat.apply(d, 0, { t: 'msg', txt: 'Salut' });
  chat.apply(d, 1, { t: 'msg', txt: 'Yo' });
  check('chaque message a un identifiant unique', d.messages[0].id === 1 && d.messages[1].id === 2);
  check('réaction acceptée', chat.apply(d, 1, { t: 'react', id: 1, e: '❤️' }).ok && d.messages[0].re['❤️'].join() === '1');
  chat.apply(d, 0, { t: 'react', id: 1, e: '❤️' });
  check('réactions cumulées', d.messages[0].re['❤️'].length === 2);
  chat.apply(d, 1, { t: 'react', id: 1, e: '❤️' });
  check('second appui : la réaction est retirée', d.messages[0].re['❤️'].join() === '0');
  check('réaction hors liste refusée (sécurité)', !chat.apply(d, 0, { t: 'react', id: 1, e: '<img src=x onerror=alert(1)>' }).ok &&
    !chat.apply(d, 0, { t: 'react', id: 1, e: 'constructor' }).ok);
  check('réaction sur un message inconnu refusée', !chat.apply(d, 0, { t: 'react', id: 99, e: '👍' }).ok);
  check('« en train d’écrire » signalé', chat.apply(d, 1, { t: 'typing', on: true }).ok && d.typing[1] === 1);
  chat.apply(d, 1, { t: 'typing', on: true });
  check('chaque frappe signalée change le compteur', d.typing[1] === 2);
  chat.apply(d, 1, { t: 'msg', txt: 'fini' });
  check('envoyer efface « en train d’écrire »', d.typing[1] === undefined);
  chat.apply(d, 0, { t: 'typing', on: true });
  chat.apply(d, 0, { t: 'typing', on: false });
  check('arrêt de frappe', d.typing[0] === undefined);
  check('un salon ancien (sans identifiants) accepte les nouveaux messages',
    chat.apply({ players: [{ name: 'A' }], messages: [{ p: 0, txt: 'x', h: '10:00' }] }, 0, { t: 'msg', txt: 'y' }).ok);
}

/* contrôle qualité des jeux de soirée : rien ne bloque la table */
{
  console.log('--- Quiz / Plus Proche : le mode suit la table ---');
  const LOC = { mode: 'local' }, HOTE = { mode: 'host' };
  let q = quiz.create(['A', 'B']);
  quiz.apply(q, 0, { t: 'go', opts: { th: 'melange', mode: 'chrono' } }, LOC);
  check('quiz : deux humains sur un téléphone → réponse secrète (le joueur 2 peut jouer)', q.opts.mode === 'secret', q.opts);
  q = quiz.create(['A', '🤖 Margot']);
  quiz.apply(q, 0, { t: 'go', opts: { th: 'melange', mode: 'animateur' } }, LOC);
  check('quiz : seul contre un robot → chrono (le robot répond)', q.opts.mode === 'chrono', q.opts);
  q = quiz.create(['A', 'B']);
  quiz.apply(q, 0, { t: 'go', opts: { th: 'melange', mode: 'animateur' } }, LOC);
  check('quiz : l’animateur reste possible sur un téléphone', q.opts.mode === 'animateur');
  let pr = proche.create(['A', 'B']);
  proche.apply(pr, 0, { t: 'go', opts: { mode: 'chrono' } }, LOC);
  check('plus proche : deux humains sur un téléphone → chacun son tour', pr.opts.mode === 'secret', pr.opts);
  pr = proche.create(['A', 'B']);
  proche.apply(pr, 0, { t: 'go', opts: { mode: 'secret' } }, HOTE);
  check('plus proche : en ligne → chrono, chacun sur son écran', pr.opts.mode === 'chrono', pr.opts);

  console.log('--- Imposteur : personne ne reste bloqué ---');
  const I = require(ROOT + '/js/games/imposteur.js');
  let g = I.create(['A', 'B', 'C', 'D']);
  I.apply(g, 0, { t: 'deal', opts: { oral: false, chrono: false } });
  check('donne faite : chacun regarde son mot', g.phase === 'reveal');
  [0, 1, 2].forEach(i => I.apply(g, i, { t: 'seen' }));
  check('un joueur ne regarde pas son mot : la partie attend', g.phase === 'reveal');
  const k = 'reveal:' + g.manche + ':' + g.mancheId;
  check('seul l’hôte peut passer', !I.apply(g, 1, { t: 'skip', k }).ok && g.phase === 'reveal');
  check('l’hôte lance la manche sans le retardataire', I.apply(g, 0, { t: 'skip', k }).ok && g.phase === 'clue', g.phase);
  check('un « passer » en double est sans effet', I.apply(g, 0, { t: 'skip', k }).ok && g.phase === 'clue');
  g = I.create(['Vous', '🤖 Margot', '🤖 Ernest']);
  I.apply(g, 0, { t: 'deal', opts: { oral: true } });
  check('avec des robots, les indices s’écrivent (pas d’oral)', g.opts.oral === false);
  check('chaque partie a son identité (les réglages d’une autre partie ne la suivent pas)',
    typeof I.create(['A', 'B', 'C']).partie === 'number' && I.create(['A', 'B', 'C']).partie !== I.create(['A', 'B', 'C']).partie);
}

console.log(failures ? failures + ' ÉCHEC(S)' : '\nTests nouveaux jeux OK.');
process.exit(failures ? 1 : 0);
