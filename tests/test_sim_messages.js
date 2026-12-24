/*
 * Les messages courts des jeux 3D (js/sim/messages.js) : une seule ligne, rien ne s’empile, rien ne se répète tant que l’on insiste.
 * Demande du 23/12/2026 : « volet au max s’affiche en plein milieu autant de fois que l’on clique ».
 */
const messages = require('../js/sim/messages.js');
let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); } }

/* suite : [seconde, texte, genre]… ; on regarde vingt fois par seconde. Rend [seconde, ligne à l’écran] à chaque changement */
function joue(suite, duree, chaque) {
  let T = 100, ligne = '', poses = 0; const vus = [], m = messages.creer({ heure: () => T, montre: (t) => { ligne = t; poses++; }, cache: () => { ligne = ''; } });
  let i = 0;
  for (let k = 0; k <= duree * 20; k++) {
    T = 100 + k / 20;
    while (i < suite.length && suite[i][0] <= k / 20 + 1e-6) { const s = suite[i++]; if (s[1] === 'obei') m.obei(s[2]); else if (s[1] === 'tait') m.tait(s[2]); else if (s[1] === 'confirme') m.confirme(); else if (s[1] === 'neuf') m.neuf(); else m.dit(s[1], s[2], s[3]); }
    m.maj(); if (chaque) chaque(ligne, m);
    if (!vus.length ? ligne : vus[vus.length - 1][1] !== ligne) vus.push([k / 20, ligne]);
  }
  vus.poses = poses; return vus;
}
const presse = (t, n, pas, genre) => Array.from({ length: n }, (v, i) => [i * pas, t, genre || 'refus']);

console.log('--- Insister ---');
let v = joue(presse('Volets sortis à fond', 40, 0.15), 12);
check('quarante appuis en six secondes : une seule apparition', v.poses === 1 && v.length === 2, v);
check('… lue deux à trois secondes, puis plus rien', v[1][0] > 1.6 && v[1][0] < 3.5 && v[1][1] === '', v);
v = joue(presse('Volets sortis à fond', 200, 0.5), 110);
check('cent secondes à insister : toujours une seule', v.poses === 1, v.poses);
v = joue([[0, 'Volets sortis à fond', 'refus'], [9, 'Volets sortis à fond', 'refus']], 14);
check('on y revient plus tard : on le redit', v.poses === 2, v);
v = joue(presse('Volets sortis à fond', 6, 0.2).concat([[1.5, 'Trop vite pour les volets', 'refus'], [1.7, 'Volets sortis à fond', 'refus']]), 8);
check('un autre refus prend la place du premier, déjà lu, qui ne revient pas aussitôt', v.poses === 2 && v[1][1] === 'Trop vite pour les volets', v);

v = joue(Array.from({ length: 25 }, (x, i) => [i * 5, 'Laissez le trottoir aux piétons', 'long', 30]), 125);
check('un conseil que le jeu redonne toutes les cinq secondes ne revient qu’après trente', v.poses === 5, v.poses);
v = joue([0, 0.4, 0.9, 4, 9].map(s => [s, 'Les freins chauffent', 'mal', 20]), 30);
check('un conseil par roue : dit une fois', v.poses === 1, v);
v = joue([[0, 'Pneu éclaté', 'mal'], [0.5, 'Les freins chauffent', 'mal', 20], [6, 'Les freins chauffent', 'mal', 20], [23, 'Les freins chauffent', 'mal', 20]], 30);
check('… même quand il a dû attendre son tour', v.poses === 3 && v.filter(x => /freins/.test(x[1])).length === 2, v);

{
  let T = 0; const m = messages.creer({ heure: () => T, montre() {}, cache() {} }), r = [];
  const va = s => { while (T < s - 1e-6) { T = Math.min(s, T + 0.05); m.maj(); } };
  for (const s of [0, 0.3, 0.6, 5, 12, 21]) { va(s); r.push(m.dit('Les freins chauffent', 'mal', 20)); }
  check('le bip qui va avec ne sonne qu’avec le message', JSON.stringify(r) === JSON.stringify([true, false, false, false, false, true]), r);
  m.neuf(); T = 100; r.length = 0; r.push(m.dit('Pneu éclaté', 'mal')); T = 100.2; r.push(m.dit('Les freins chauffent', 'mal', 20)); T = 100.4; r.push(m.dit('Les freins chauffent', 'mal', 20)); T = 100.6; r.push(m.dit('Volets déjà rentrés', 'refus'));
  check('… ni deux fois quand le message attend son tour', JSON.stringify(r) === JSON.stringify([true, true, false, false]), r);
}

v = joue([[0, 'Trop vite pour les volets', 'refus'], [0.3, 'Volets sortis à fond', 'refus'], [0.6, 'Trop vite pour les volets', 'refus'], [1.6, 'Trop vite pour les volets', 'refus'], [1.8, 'Volets sortis à fond', 'refus'], [2, 'Trop vite pour les volets', 'refus']], 9);
check('une réponse partie avant d’avoir été lue revient une fois, quand la ligne a pu l’être', v.poses === 3 && v[0][1] === 'Trop vite pour les volets' && v[2][1] === 'Trop vite pour les volets' && v[2][0] >= 1.55, v);
v = joue([0, 1, 2, 3, 4, 5, 6].map(s => [s, 'Le copilote rentre le train', 'aide']), 14);
check('ce que fait le copilote : dit une fois, même si le joueur insiste', v.poses === 1, v);
v = joue([[0, 'Chrono lancé'], [0.3, 'Le copilote rentre le train', 'aide']], 8);
check('… et chacun son tour, comme une nouvelle', v[1][1] === 'Le copilote rentre le train' && v[1][0] >= 1.05, v);

console.log('--- Une seule ligne ---');
const mots = ['Poursuite', 'Poste de pilotage', 'Sur l’aile', 'Passage'], beaucoup = Array.from({ length: 60 }, (x, i) => [i * 0.25, mots[i % 4], 'etat']);
v = joue(beaucoup, 20, (l, m) => { if (l !== m.texte) failures++; });
check('soixante changements de vue : le nom à l’écran est toujours le dernier', v.filter(x => x[1]).length === 60 && v[59][1] === mots[3], v.length);

console.log('--- Qui passe avant qui ---');
v = joue([[0, 'Chrono lancé'], [0.3, '+100', 'or']], 6);
check('deux nouvelles de suite : la première se lit, la seconde attend son tour', v[0][1] === 'Chrono lancé' && v[1][1] === '+100' && v[1][0] >= 1.05 && v[1][0] < 1.3, v);
v = joue([[0, 'Moteur en marche'], [0.2, 'Pneu éclaté', 'mal'], [0.5, 'Volets déjà rentrés', 'refus'], [0.8, 'Remise des gaz']], 8);
check('une mauvaise nouvelle passe tout de suite et un refus ne la chasse pas', v[1][1] === 'Pneu éclaté' && v[1][0] <= 0.25 && v[2][1] === 'Remise des gaz' && v[2][0] >= 2.15 && !v.some(x => /Volets/.test(x[1])), v);
v = joue([[0, 'Volets déjà rentrés', 'refus'], [0.1, 'Colis à 12 m', 'or']], 6);
check('la réponse à un bouton s’efface devant une nouvelle', v[1][1] === 'Colis à 12 m' && v[1][0] <= 0.15, v);
v = joue([[0, 'Choc d’oiseaux', 'mal'], [0.3, 'Les gouvernes ne suffisent plus', 'mal'], [0.6, 'Chrono lancé']], 9);
check('dans la file, la mauvaise nouvelle garde sa place', /gouvernes/.test(v[1][1]) && !v.some(x => /Chrono/.test(x[1])), v);
v = joue([[0, 'Pneu éclaté', 'mal'], [0.2, 'Chrono lancé']], 9);
check('ce qui attend finit par se dire', v[1][1] === 'Chrono lancé', v);

console.log('--- Le reste ---');
v = joue([[0, 'Volets sortis à fond', 'refus'], [0.6, 'obei']], 4);
check('la commande obéit : le refus s’efface', v[1][0] <= 0.65 && v[1][1] === '', v);
v = joue([[0, 'Pneu éclaté', 'mal'], [0.6, 'obei']], 4);
check('… mais pas une nouvelle', v[1][0] > 2, v);
v = joue([[0, 'Volets sortis à fond', 'refus'], [0.6, 'obei', /train/i]], 4);
check('… une autre commande obéit : le refus reste', v[1][0] > 1.6, v);
v = joue([[0, 'Couper le moteur 1\u00a0: touchez encore', 'long'], [0.4, 'Moteur en feu', 'long'], [0.8, 'confirme']], 5);
check('la deuxième touche est donnée : « touchez encore » s’en va, le suivant passe', v[1][0] <= 0.85 && v[1][1] === 'Moteur en feu', v);
v = joue([[0, 'Pneu éclaté', 'mal'], [0.4, 'Pilote automatique coupé', 'long'], [0.8, 'tait', /automatique coupé/]], 6);
check('ce qui n’est plus vrai quitte aussi la file', v.length === 2 && v[1][1] === '' && v[1][0] > 2, v);
{
  let T = 0, ligne = ''; const m = messages.creer({ heure: () => T, montre: t => { ligne = t; }, cache: () => { ligne = ''; } }), va = s => { while (T < s - 1e-6) { T = Math.min(s, T + 0.05); m.maj(); } };
  m.dit('Les gouvernes ne suffisent plus', 'mal'); va(0.5); m.dit('Relief devant', 'mal'); va(1); T = 41; m.maj(); const apres = ligne; va(43); const suivant = ligne;
  check('quarante secondes de pause : le message est encore là, et celui qui attendait se dit', apres === 'Les gouvernes ne suffisent plus' && suivant === 'Relief devant', [apres, suivant]);
}
v = joue([[0, 'Volets sortis à fond', 'refus'], [1, 'neuf'], [1.2, 'Volets sortis à fond', 'refus']], 6);
check('nouveau départ : tout est oublié', v.poses === 2, v);
v = joue([[0, '', 'refus'], [0.1, null, 'mal'], [0.2, undefined]], 1);
check('un texte vide n’affiche rien', v.poses === 0, v);
v = joue([[0, 'Oui'], [5, 'Les gouvernes ne suffisent plus\u00a0: à vous de reprendre les commandes, doucement', 'mal']], 14).filter(x => !x[1]).map(x => x[0]);
check('un mot reste plus d’une seconde et demie, une longue phrase plus de quatre', v[0] >= 1.6 && v[1] - 5 >= 4, v);

console.log(failures ? failures + ' ÉCHEC(S)' : '\nMessages courts OK.');
process.exit(failures ? 1 : 0);
