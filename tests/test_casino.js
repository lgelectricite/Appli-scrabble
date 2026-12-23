const ROOT = require('path').join(__dirname, '..');
/* Tests : cagnotte de jetons, Blackjack, Solitaire, encaissement Poker. */
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}

// localStorage factice (les modules l'utilisent sous try/catch)
const store = {};
global.localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};

global.GG = {
  register(m) { global.GG.byId = global.GG.byId || {}; global.GG.byId[m.id] = m; },
  esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
  clone: x => JSON.parse(JSON.stringify(x)),
  shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      const t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
};
global.self = global;

const wallet = require(ROOT + '/js/wallet.js');
const blackjack = require(ROOT + '/js/games/blackjack.js');
const solitaire = require(ROOT + '/js/games/solitaire.js');
const poker = require(ROOT + '/js/games/poker.js');
const cartes = require(ROOT + '/js/games/cartes.js');

/* ================= CARTES À JOUER (dessin « grand index ») ================= */
console.log('--- Cartes à jouer ---');
{
  const NOMS = ['Deux', 'Trois', 'Quatre', 'Cinq', 'Six', 'Sept', 'Huit', 'Neuf',
    'Dix', 'Valet', 'Dame', 'Roi', 'As'];
  const COUL = ['pique', 'cœur', 'carreau', 'trèfle'];
  let bons = 0;
  for (let r = 0; r < 13; r++) for (let c = 0; c < 4; c++) {
    const h = cartes.carte(r, c, {});
    const svg = (h.match(/<svg /g) || []).length;
    const rouge = / rouge/.test(h.slice(0, 40));
    if (h.indexOf('aria-label="' + NOMS[r] + ' de ' + COUL[c] + '"') !== -1 &&
        svg === 2 && rouge === (c === 1 || c === 2) &&
        /<span class="jc-i"><b[^>]*>(10|[2-9VDRA])<\/b>/.test(h)) bons++;
  }
  check('les 52 cartes : nom complet, rang, 2 symboles vectoriels, bonne couleur', bons === 52, bons);
  check('« 10 » resserré pour tenir dans le coin', /<b class="dix">10<\/b>/.test(cartes.carte(8, 0)));
  check('valet, dame, roi marqués comme figures (fond doré)',
    [9, 10, 11].every(r => / fig/.test(cartes.carte(r, 0))) && !/ fig/.test(cartes.carte(12, 0)));
  check('dos de carte sans rien révéler',
    /jc dos/.test(cartes.carteDos({})) && !/<svg/.test(cartes.carteDos({})));
}

/* ================= CAGNOTTE ================= */
console.log('--- Cagnotte de jetons ---');
check('démarre à 10 000', wallet.get() === 10000);
check('dépense possible', wallet.spend(1500) === true && wallet.get() === 8500);
check('dépense refusée au-delà du solde', wallet.spend(999999) === false && wallet.get() === 8500);
wallet.add(2500);
check('gains crédités', wallet.get() === 11000);
check('dépense nulle/négative refusée', wallet.spend(0) === false && wallet.spend(-5) === false);
check('format lisible (espace fine française)', wallet.fmt(1234567) === '1 234 567', wallet.fmt(1234567));

// recharge hebdomadaire : on antidate la dernière recharge de 8 jours
let d = JSON.parse(store['gg-jetons']);
d.n = 3000; d.ts = Date.now() - 8 * 24 * 3600 * 1000;
store['gg-jetons'] = JSON.stringify(d);
check('recharge hebdo : remonte à 10 000 sous le plancher', wallet.get() === 10000);
d = JSON.parse(store['gg-jetons']);
d.n = 25000; d.ts = Date.now() - 8 * 24 * 3600 * 1000;
store['gg-jetons'] = JSON.stringify(d);
check('recharge hebdo : ne touche pas aux gains au-dessus du plancher', wallet.get() === 25000);
check('compte à rebours de recharge cohérent (≤ 7 jours)',
  wallet.nextRefillMs() >= 0 && wallet.nextRefillMs() <= 7 * 24 * 3600 * 1000);

/* ================= BLACKJACK ================= */
console.log('--- Blackjack ---');
const C = (suit, rank) => suit * 13 + rank; // rang 0 = As, 9 = 10, 12 = Roi

let b = blackjack.create(['Ana', 'Bob']);
check('création : phase de mises', b.phase === 'bet' && b.players.length === 2);
check('mises farfelues refusées (0, négative, fractionnaire, texte, au-delà du plafond)',
  [0, -5, 2.5, '25', 5001, NaN, null].every(v => blackjack.apply(b, 0, { t: 'bet', v: v }).ok === false));
check('mise minimale de 1 jeton acceptée', blackjack.apply(b, 0, { t: 'bet', v: 1 }).ok === true);
check('double mise refusée', blackjack.apply(b, 0, { t: 'bet', v: 100 }).ok === false);
check('jouer avant la donne refusé', blackjack.apply(b, 0, { t: 'hit' }).ok === false);
check('mise de 25 valide', blackjack.apply(b, 1, { t: 'bet', v: 25 }).ok === true);
// la suite dépend des cartes : jeu normal, manche déjà réglée, ou assurance proposée (as du croupier)
check('donne : 2 cartes par joueur + 2 au croupier',
  b.players.every(p => p.hand.length === 2) && b.dealer.length >= 2 &&
  (b.phase === 'play' || b.phase === 'result' || (b.phase === 'assurance' && b.dealer[0] % 13 === 0)),
  [b.phase, b.dealer, b.players.map(p => p.hand)]);
if (b.phase === 'play') {
  check('hors tour refusé', blackjack.apply(b, 1 - b.turn, { t: 'hit' }).ok === false);
}

// scénarios forcés : on pose les mains nous-mêmes
function forced(hands, dealer, shoe) {
  const s = blackjack.create(hands.map((_, i) => 'J' + i));
  s.phase = 'play';
  s.round = 1;
  s.players.forEach((p, i) => { p.bet = 100; p.hand = hands[i].slice(); p.done = false; });
  s.dealer = dealer.slice();
  s.shoe = shoe.slice(); // tiré par pop() (fin du tableau d'abord)
  s.turn = 0;
  return s;
}

// blackjack naturel payé 3:2 face à un croupier à 17
let s1 = forced([[C(0, 0), C(1, 9)]], [C(2, 9), C(3, 6)], [C(0, 5)]);
s1.players[0].done = false;
blackjack.apply(s1, 0, { t: 'stand' });
check('blackjack naturel : +150 pour 100 misés',
  s1.phase === 'result' && s1.players[0].outcome === 'bj' && s1.players[0].net === 150,
  s1.players[0]);

// as multiples : A+A+10 = 12 (pas 32, pas 22)
let s2 = forced([[C(0, 0), C(1, 0), C(2, 9)]], [C(2, 9), C(3, 6)], [C(0, 5)]);
blackjack.apply(s2, 0, { t: 'stand' });
check('as multiples : A+A+10 vaut 12 et perd contre 17',
  s2.players[0].outcome === 'lose' && s2.players[0].net === -100, s2.players[0]);

// le croupier tire jusqu'à 17 : à 16 il tire, puis saute → victoire
let s3 = forced([[C(0, 8), C(1, 8)]], [C(2, 9), C(3, 5)], [C(0, 9)]); // croupier 16 + 10 = 26
blackjack.apply(s3, 0, { t: 'stand' });
check('croupier saute : victoire 1 pour 1',
  s3.players[0].outcome === 'win' && s3.players[0].net === 100, s3.players[0]);

// égalité
let s4 = forced([[C(0, 9), C(1, 6)]], [C(2, 9), C(3, 6)], [C(0, 5)]); // 17 vs 17
blackjack.apply(s4, 0, { t: 'stand' });
check('égalité : mise rendue (net 0)', s4.players[0].outcome === 'push' && s4.players[0].net === 0);

// doubler : uniquement avec 2 cartes, une seule carte ensuite
let s5 = forced([[C(0, 4), C(1, 5)]], [C(2, 9), C(3, 6)], [C(0, 8), C(1, 9)]); // 11 + 10 = 21
check('doubler accepté à 2 cartes', blackjack.apply(s5, 0, { t: 'double' }).ok === true);
check('mise doublée + une seule carte + main finie',
  s5.players[0].bet === 200 && s5.players[0].hand.length === 3 && s5.phase === 'result');
check('doubler gagnant : net +200', s5.players[0].net === 200, s5.players[0].net);
let s6 = forced([[C(0, 4), C(1, 5), C(2, 1)]], [C(2, 9), C(3, 6)], [C(0, 8)]);
check('doubler à 3 cartes refusé', blackjack.apply(s6, 0, { t: 'double' }).ok === false);

// dépassement : bust immédiat
let s7 = forced([[C(0, 11), C(1, 11)]], [C(2, 9), C(3, 6)], [C(0, 11)]); // 10+10, tire 10 → 30
blackjack.apply(s7, 0, { t: 'hit' });
check('dépassé = perdu direct', s7.players[0].outcome === 'lose' && s7.phase === 'result');

// expurgation : carte cachée du croupier + sabot jamais transmis
let s8 = forced([[C(0, 4), C(1, 5)]], [C(2, 9), C(3, 6)], [C(0, 8)]);
let r8 = blackjack.redact(s8, 0);
check('carte cachée du croupier expurgée', r8.dealer[1] === -1);
check('sabot jamais transmis', r8.shoe === undefined && typeof r8.shoeCount === 'number');
blackjack.apply(s8, 0, { t: 'stand' });
let r8b = blackjack.redact(s8, 0);
check('carte du croupier révélée au résultat', r8b.dealer[1] === C(3, 6));

// manche suivante + cumul
let s9 = forced([[C(0, 0), C(1, 9)]], [C(2, 9), C(3, 6)], [C(0, 5)]);
blackjack.apply(s9, 0, { t: 'stand' });
const totAvant = s9.players[0].total;
check('again réservé à l’hôte', blackjack.apply(s9, 0, { t: 'again' }).ok === true && s9.round === 2);
check('cumul conservé entre les manches', s9.players[0].total === totAvant);
check('fin de partie : summary avec 🏆', /🏆/.test(blackjack.summary(s9)));

// quitter en pleine manche : la main est jouée d'office (on reste), la mise
// n'est JAMAIS simplement rendue (bug : +11,4 % d'espérance en quittant)
{
  const bq = forced([[C(0, 9), C(1, 1)]], [C(2, 9), C(3, 9)], [C(0, 5)]); // 12 contre 20
  bq.players[0].engage = 100;
  blackjack._regler(bq, 0); // la mise a été débitée par l'écran
  const avant = wallet.get();
  blackjack.cashout(bq, 0);
  check('quitter en pleine main (12 contre 20) : la mise n’est pas rendue', wallet.get() === avant, wallet.get() - avant);
  let br = blackjack.create(['Solo']);
  br.phase = 'result'; br.players[0].bet = 100; br.players[0].outcome = 'lose';
  const avant2 = wallet.get();
  blackjack.cashout(br, 0);
  check('au résultat, rien n’est rendu deux fois', wallet.get() === avant2);
}

// ===== split : la paire séparée en deux mains =====
{
  // paire de 8 : split accepté, chaque main reçoit une carte et sa mise
  let sp = forced([[C(0, 7), C(1, 7)]], [C(2, 9), C(3, 6)], [C(2, 5), C(1, 9), C(0, 9)]);
  check('split refusé sans paire',
    blackjack.apply(forced([[C(0, 7), C(1, 8)]], [C(2, 9), C(3, 6)], [C(0, 5)]), 0, { t: 'split' }).ok === false);
  check('split accepté sur une paire', blackjack.apply(sp, 0, { t: 'split' }).ok === true);
  check('deux mains de 2 cartes, mise doublée en jeu',
    sp.players[0].hand.length === 2 && sp.players[0].hand2.length === 2 &&
    sp.players[0].bet2 === sp.players[0].bet && sp.players[0].split === true);
  check('un seul split par manche', blackjack.apply(sp, 0, { t: 'split' }).ok === false);
  // main 1 : 8+10=18, on reste → la MAIN 2 devient active, le tour ne passe pas
  blackjack.apply(sp, 0, { t: 'stand' });
  check('après la main 1, la main 2 est active', sp.players[0].hi === 1 && sp.phase === 'play');
  blackjack.apply(sp, 0, { t: 'stand' });
  check('deux mains 18 contre 17 : +100 et +100, cumul +200',
    sp.phase === 'result' && sp.players[0].outcome === 'win' && sp.players[0].outcome2 === 'win' &&
    sp.players[0].net === 100 && sp.players[0].net2 === 100 && sp.players[0].total === 200,
    sp.players[0]);

  // paire d'as : une carte par main et les mains sont terminées
  let sa = forced([[C(0, 0), C(1, 0)]], [C(2, 9), C(3, 6)], [C(2, 4), C(1, 9), C(0, 9)]);
  blackjack.apply(sa, 0, { t: 'split' });
  check('as séparés : une carte chacun, manche résolue',
    sa.phase === 'result' && sa.players[0].hand.length === 2 && sa.players[0].hand2.length === 2);
  check('as+10 après split ne compte pas blackjack naturel (paye 1:1)',
    sa.players[0].outcome !== 'bj' && sa.players[0].outcome2 !== 'bj');

  // doubler la seconde main après un split
  let sd = forced([[C(0, 4), C(1, 4)]], [C(2, 9), C(3, 6)], [C(2, 10), C(0, 4), C(3, 5), C(1, 4)]);
  blackjack.apply(sd, 0, { t: 'split' }); // main1: 5+5=10, main2: 5+6=11
  blackjack.apply(sd, 0, { t: 'stand' }); // main 1 reste à 10
  check('doubler la main 2 après split',
    blackjack.apply(sd, 0, { t: 'double' }).ok === true &&
    sd.players[0].bet2 === 200 && sd.players[0].doubled2 === true, sd.players[0]);
  check('manche résolue après le double', sd.phase === 'result');

  // doubler la MAIN 1 : la main 2 doit rester à jouer, séparément
  let s1 = forced([[C(0, 2), C(1, 2)]], [C(2, 4), C(3, 8)], [C(2, 5), C(3, 4), C(1, 0), C(0, 0)]);
  blackjack.apply(s1, 0, { t: 'split' }); // 3/3 → (3,A) et (3,A), comme la capture
  check('doubler la main 1 accepté', blackjack.apply(s1, 0, { t: 'double' }).ok === true);
  check('après le double de la main 1, la MAIN 2 reste à jouer',
    s1.phase === 'play' && s1.players[0].hi === 1 && s1.players[0].done === false &&
    s1.players[0].doubled === true && s1.players[0].bet === 200 && s1.players[0].bet2 === 100,
    { phase: s1.phase, hi: s1.players[0].hi });
  check('la main 2 se joue bien séparément (tirer)',
    blackjack.apply(s1, 0, { t: 'hit' }).ok === true);
  if (s1.phase === 'play') blackjack.apply(s1, 0, { t: 'stand' });
  check('les deux mains réglées chacune pour soi',
    s1.phase === 'result' && s1.players[0].outcome !== null && s1.players[0].outcome2 !== null);

  // quitter en pleine manche avec un split doublé : rien n'est rendu d'office,
  // les deux mains sont jouées (on reste) et réglées normalement
  let sq = forced([[C(0, 7), C(1, 7)]], [C(2, 9), C(3, 9)], [C(2, 5), C(1, 3), C(0, 3)]); // croupier 20
  sq.players[0].engage = 100;
  blackjack._regler(sq, 0);
  blackjack.apply(sq, 0, { t: 'split' });            // 8+4 / 8+4 : 12 et 12
  blackjack._regler(sq, 0);                          // l'écran débite la 2e mise
  const avantQ = wallet.get();
  blackjack.cashout(sq, 0);
  check('quitter avec un split (deux 12 contre 20) : aucune mise rendue', wallet.get() === avantQ, wallet.get() - avantQ);
}

/* ================= SOLITAIRE ================= */
console.log('--- Solitaire ---');
let g = solitaire.create(['Ana', 'Bob']);
check('choix du niveau réservé au joueur 0', solitaire.apply(g, 1, { t: 'level', l: 'facile' }).ok === false);
check('niveau inconnu refusé', solitaire.apply(g, 0, { t: 'level', l: 'extreme' }).ok === false);
solitaire.apply(g, 0, { t: 'level', l: 'facile' });
check('donne : colonnes 1..7, stock 24',
  g.players[0].board.tab.map(c => c.length).join(',') === '1,2,3,4,5,6,7' &&
  g.players[0].board.stock.length === 24);
check('même donne pour tous',
  JSON.stringify(g.players[0].board) === JSON.stringify(g.players[1].board));
check('seule la dernière carte de chaque colonne est visible',
  g.players[0].board.tab.every(col => col.every((c, i) => c.up === (i === col.length - 1))));

solitaire.apply(g, 0, { t: 'draw' });
check('pioche facile : 1 carte', g.players[0].board.waste.length === 1);
let gd = solitaire.create(['Solo']);
solitaire.apply(gd, 0, { t: 'level', l: 'difficile' });
solitaire.apply(gd, 0, { t: 'draw' });
check('pioche difficile : 3 cartes', gd.players[0].board.waste.length === 3);

// plateau contrôlé pour tester les règles de déplacement
const S = (suit, rank) => suit * 13 + rank;
function board(p) {
  return {
    stock: [S(3, 5)], waste: [S(1, 6)], // 7♥ dans la défausse
    found: [[], [], [], []],
    tab: [
      [{ c: S(0, 7), up: true }],                      // 8♠
      [{ c: S(2, 7), up: true }],                      // 8♦ (rouge)
      [{ c: S(0, 12), up: false }, { c: S(1, 4), up: true }], // (cachée) + 5♥
      [], [], [],
      [{ c: S(3, 12), up: true }]                      // R♣
    ]
  };
}
let gs = solitaire.create(['Ana', 'Bob']);
gs.phase = 'play'; gs.level = 'facile'; gs.draw = 1; gs.startTs = Date.now();
gs.players[0].board = board(); gs.players[1].board = board();

check('7♥ sur 8♠ (alternance ok)',
  solitaire.apply(gs, 0, { t: 'move', src: { k: 'waste' }, dst: { k: 'tab', col: 0 } }).ok === true);
check('7♥ arrivé sur la colonne', gs.players[0].board.tab[0].length === 2);
check('rouge sur rouge refusé',
  solitaire.apply(gs, 1, { t: 'move', src: { k: 'waste' }, dst: { k: 'tab', col: 1 } }).ok === false);
check('le plateau de Bob n’a pas bougé quand Ana joue',
  gs.players[1].board.tab[0].length === 1);
check('colonne vide : seul un Roi',
  solitaire.apply(gs, 0, { t: 'move', src: { k: 'tab', col: 2, idx: 1 }, dst: { k: 'tab', col: 3 } }).ok === false);
check('Roi accepté sur colonne vide',
  solitaire.apply(gs, 0, { t: 'move', src: { k: 'tab', col: 6, idx: 0 }, dst: { k: 'tab', col: 3 } }).ok === true);
check('carte face cachée injouable',
  solitaire.apply(gs, 0, { t: 'move', src: { k: 'tab', col: 2, idx: 0 }, dst: { k: 'tab', col: 4 } }).ok === false);
check('fondation : 5♥ refusé avant l’As',
  solitaire.apply(gs, 0, { t: 'move', src: { k: 'tab', col: 2, idx: 1 }, dst: { k: 'found', pile: 1 } }).ok === false);

// retournement automatique : on vide la carte du dessus de la colonne 2
gs.players[0].board.tab[4] = [{ c: S(3, 5), up: true }]; // 6♣ pour accueillir 5♥
check('5♥ sur 6♣',
  solitaire.apply(gs, 0, { t: 'move', src: { k: 'tab', col: 2, idx: 1 }, dst: { k: 'tab', col: 4 } }).ok === true);
check('la carte cachée en dessous se retourne', gs.players[0].board.tab[2][0].up === true);

// déplacement multi-cartes : 6♣+5♥ ensemble sur 7♥
check('groupe 6♣+5♥ déplacé sur 7♥',
  solitaire.apply(gs, 0, { t: 'move', src: { k: 'tab', col: 4, idx: 0 }, dst: { k: 'tab', col: 0 } }).ok === true &&
  gs.players[0].board.tab[0].length === 4);

// recyclage de la pioche
let gr = solitaire.create(['Solo']);
gr.phase = 'play'; gr.level = 'facile'; gr.draw = 1; gr.startTs = Date.now();
gr.players[0].board = { stock: [], waste: [S(0, 1), S(0, 2), S(0, 3)], found: [[], [], [], []], tab: [[], [], [], [], [], [], []] };
solitaire.apply(gr, 0, { t: 'draw' });
check('défausse retournée en pioche', gr.players[0].board.stock.length === 3 && gr.players[0].board.waste.length === 0);

// expurgation : pioche et cartes cachées
let gred = solitaire.redact(gs, 0);
check('redact : pioche expurgée', gred.players[0].board.stock.every(c => c === -1));
check('redact : cartes face cachée expurgées (tous les plateaux)',
  gred.players.every(pp => pp.board.tab.every(col => col.every(c => c.up || c.c === -1))));

// victoire en course : Ana termine → partie finie, Bob classé à ses fondations
let gw = solitaire.create(['Ana', 'Bob']);
gw.phase = 'play'; gw.level = 'facile'; gw.draw = 1; gw.startTs = Date.now() - 60000;
const fullFound = [[], [], [], []];
for (let su = 0; su < 4; su++) for (let rk = 0; rk < 13; rk++) fullFound[su].push(S(su, rk));
gw.players[0].board = { stock: [], waste: [], found: GG.clone(fullFound), tab: [[], [], [], [], [], [], []] };
gw.players[0].board.found[3].pop(); // il manque le R♣
gw.players[0].board.tab[0] = [{ c: S(3, 12), up: true }];
gw.players[1].board = { stock: [], waste: [], found: [[S(0, 0)], [], [], []], tab: [[], [], [], [], [], [], []] };
check('dernière carte → victoire et fin de course',
  solitaire.apply(gw, 0, { t: 'move', src: { k: 'tab', col: 0, idx: 0 }, dst: { k: 'found', pile: 3 } }).ok === true &&
  gw.players[0].done === true && solitaire.over(gw) === true);
check('résumé : Ana gagnante', /Ana/.test(solitaire.summary(gw)) && /🏆/.test(solitaire.summary(gw)));

// abandon général : ex æquo au nombre de cartes
let gq = solitaire.create(['Ana', 'Bob']);
gq.phase = 'play'; gq.level = 'facile'; gq.draw = 1; gq.startTs = Date.now();
gq.players[0].board = { stock: [], waste: [], found: [[], [], [], []], tab: [[], [], [], [], [], [], []] };
gq.players[1].board = GG.clone(gq.players[0].board);
solitaire.apply(gq, 0, { t: 'giveup' });
check('partie continue tant qu’il reste un joueur', solitaire.over(gq) === false);
solitaire.apply(gq, 1, { t: 'giveup' });
check('tous abandonnent → partie finie', solitaire.over(gq) === true);
check('résumé : ex æquo affiché', /🏆/.test(solitaire.summary(gq)));

/* ================= POKER : encaissement cagnotte ================= */
console.log('--- Poker : cagnotte ---');
d = JSON.parse(store['gg-jetons']); d.n = 5000; d.ts = Date.now(); store['gg-jetons'] = JSON.stringify(d);
let pk = poker.create(['Ana', 'Bob']);
store['gg-poker-open'] = JSON.stringify({ gameId: pk.gameId, invested: 1000 });
pk.players[0].chips = 1750;
poker.cashout(pk, 0);
check('cashout : la pile retourne dans la cagnotte', wallet.get() === 6750);
check('cashout : marqueur libéré', store['gg-poker-open'] === undefined);
poker.cashout(pk, 0);
check('cashout : jamais deux fois', wallet.get() === 6750);

/* ================= POKER : la main nommée comme à une vraie table ================= */
console.log('--- Poker : nom de la main en direct ---');
const K = (r, s) => (r << 2) | s; // rang 0..12 (2..As), couleur 0..3
const nomme = (hole, board) => poker._nomMainVive(hole, board);
check('donne : paire de six', nomme([K(4, 2), K(4, 0)], []) === 'Paire de six');
check('donne : paire d’as', nomme([K(12, 2), K(12, 0)], []) === 'Paire d’as');
check('donne : hauteur as, assortis', nomme([K(12, 0), K(5, 0)], []) === 'Hauteur as, assortis');
check('donne : hauteur dame (dépareillés)', nomme([K(10, 0), K(5, 1)], []) === 'Hauteur dame');
check('flop : deux paires, as et six',
  nomme([K(4, 2), K(4, 0)], [K(12, 0), K(12, 1), K(2, 3)]) === 'Deux paires, as et six');
check('flop : brelan de quatre', nomme([K(2, 1), K(2, 2)], [K(2, 3), K(7, 3), K(6, 0)]) === 'Brelan de quatre');
check('flop : suite à la dame', nomme([K(10, 1), K(9, 2)], [K(8, 1), K(7, 3), K(6, 0)]) === 'Suite à la dame');
check('flop : full aux as par les rois',
  nomme([K(12, 2), K(12, 0)], [K(12, 1), K(11, 1), K(11, 3)]) === 'Full aux as par les rois');
check('turn (6 cartes) : carré de dix',
  nomme([K(8, 1), K(8, 2)], [K(8, 3), K(8, 0), K(6, 0), K(1, 1)]) === 'Carré de dix');
check('turn (6 cartes) : quinte flush au cinq (roue)',
  nomme([K(12, 0), K(0, 0)], [K(1, 0), K(2, 0), K(3, 0), K(9, 1)]) === 'Quinte flush au cinq');
check('river (7 cartes) : couleur à l’as',
  nomme([K(12, 1), K(11, 1)], [K(3, 1), K(9, 1), K(1, 1), K(0, 0), K(0, 2)]) === 'Couleur à l’as');
check('quinte flush royale', nomme([K(12, 0), K(11, 0)], [K(10, 0), K(9, 0), K(8, 0)]) === 'Quinte flush royale');
check('rien : hauteur valet', nomme([K(9, 1), K(2, 2)], [K(0, 3), K(7, 3), K(5, 0)]) === 'Hauteur valet');
check('sans cartes : rien à dire', nomme([], []) === '');

/* ================= POKER : les 5 cartes qui gagnent brillent ================= */
console.log('--- Poker : cartes gagnantes à l’abattage ---');
function abattageTruque(mainA, mainB, tapis) {
  const s = poker.create(['Ana', 'Bob']);
  poker.apply(s, 0, { t: 'mode', m: 'cash' });
  s.players[0].hole = mainA.slice();
  s.players[1].hole = mainB.slice();
  // le paquet se dépile par la fin : flop (3), turn, river
  s.deck = [tapis[4], tapis[3], tapis[2], tapis[1], tapis[0]];
  for (let k = 0; k < 30 && !s.handOver; k++) {
    const p = s.players[s.current];
    poker.apply(s, s.current, s.maxBet > p.bet ? { t: 'call' } : { t: 'check' });
  }
  return s;
}
const trie = a => a.slice().sort((x, y) => x - y).join(',');
let sd = abattageTruque([K(12, 0), K(11, 0)], [K(0, 1), K(1, 2)],
  [K(10, 0), K(9, 0), K(8, 0), K(2, 3), K(3, 1)]);
check('quinte flush royale : A♠ R♠ D♠ V♠ 10♠ brillent, le 4♣ et le 5♥ non',
  sd.resultat && trie(sd.resultat.cinq) === trie([K(12, 0), K(11, 0), K(10, 0), K(9, 0), K(8, 0)]),
  sd.resultat && sd.resultat.cinq);
sd = abattageTruque([K(12, 1), K(5, 2)], [K(11, 1), K(6, 3)],
  [K(12, 3), K(7, 0), K(3, 2), K(2, 1), K(1, 3)]);
check('paire d’as : les deux as et les trois meilleures cartes d’accompagnement (9, 7, 5)',
  sd.resultat && trie(sd.resultat.cinq) === trie([K(12, 1), K(12, 3), K(7, 0), K(5, 2), K(3, 2)]),
  sd.resultat && sd.resultat.cinq);
sd = abattageTruque([K(0, 0), K(1, 1)], [K(0, 2), K(1, 3)],
  [K(12, 0), K(11, 1), K(10, 2), K(9, 3), K(8, 0)]);
check('le tapis joue pour les deux (partage) : ses 5 cartes brillent, pas les mains',
  sd.resultat && sd.resultat.gagnants.length === 2 &&
  trie(sd.resultat.cinq) === trie([K(12, 0), K(11, 1), K(10, 2), K(9, 3), K(8, 0)]),
  sd.resultat);
// à trois : Carla se couche d'entrée, ses cartes ne doivent jamais briller
{
  const s = poker.create(['Ana', 'Bob', 'Carla']);
  poker.apply(s, 0, { t: 'mode', m: 'cash' });
  s.players[0].hole = [K(4, 2), K(4, 0)];
  s.players[1].hole = [K(6, 1), K(6, 3)];
  s.players[2].hole = [K(12, 0), K(12, 1)];
  s.deck = [K(7, 0), K(0, 2), K(11, 3), K(9, 1), K(2, 0)];
  for (let k = 0; k < 40 && !s.handOver; k++) {
    const p = s.players[s.current];
    const a = s.current === 2 ? { t: 'fold' } : (s.maxBet > p.bet ? { t: 'call' } : { t: 'check' });
    poker.apply(s, s.current, a);
  }
  const vue = poker.redact(s, 2);
  check('la joueuse couchée : ses cartes restent secrètes et ne brillent jamais',
    s.handOver && vue.resultat.cinq.length === 5 &&
    vue.resultat.cinq.every(c => s.players[2].hole.indexOf(c) === -1) &&
    vue.resultat.cinq.every(c => s.community.indexOf(c) !== -1 ||
      s.players.some(p => p.show && p.hole.indexOf(c) !== -1)),
    vue.resultat);
}
{
  const s = poker.create(['Ana', 'Bob']);
  poker.apply(s, 0, { t: 'mode', m: 'cash' });
  poker.apply(s, s.current, { t: 'fold' });
  check('main gagnée sans abattage : aucune carte à faire briller (rien n’est montré)',
    s.handOver && s.resultat && s.resultat.sansAbattage && !s.resultat.cinq, s.resultat);
}

console.log(failures ? failures + ' ÉCHEC(S)' : '\nTests casino/cagnotte OK.');
process.exit(failures ? 1 : 0);
