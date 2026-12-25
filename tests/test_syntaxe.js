/*
 * Le garde-fou le plus bête et le plus utile : TOUS les fichiers JavaScript
 * livrés doivent se parser.
 *
 * Une apostrophe droite glissée dans un texte français entre apostrophes
 * (« d'une main ») casse le fichier entier — donc un jeu — sans qu'aucun
 * autre test ne s'en aperçoive tant que ce fichier n'est pas chargé.
 * On délègue à `node --check`, qui sait lire aussi bien les scripts que les
 * modules ES (le relais).
 */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');

let failures = 0;

function lister(dir, acc) {
  for (const nom of fs.readdirSync(dir)) {
    if (nom === 'node_modules' || nom === '.git') continue;
    const p = path.join(dir, nom);
    if (fs.statSync(p).isDirectory()) lister(p, acc);
    else if (nom.endsWith('.js')) acc.push(p);
  }
  return acc;
}

const fichiers = lister(ROOT, []).sort();
console.log('--- Syntaxe de ' + fichiers.length + ' fichiers JavaScript ---');

fichiers.forEach(function (f) {
  const rel = path.relative(ROOT, f);
  try {
    execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
  } catch (e) {
    failures++;
    const sortie = String(e.stderr || e.message).split('\n')
      .filter(function (l) { return /SyntaxError|Error:/.test(l); })[0] || 'erreur de syntaxe';
    console.log('  FAIL ' + rel + ' → ' + sortie.trim());
  }
});

if (!failures) console.log('  OK  les ' + fichiers.length + ' fichiers se parsent');

/*
 * Une valeur donnée après le « return » de sa fonction ne l'est jamais : le nom existe (il est remonté en tête de la fonction), mais il vaut
 * undefined. Les fonctions, elles, sont bien remontées : le piège ne se voit donc qu'en jouant. On se fie au retrait des lignes.
 */
function jamaisPosees(texte) {
  const l = texte.split('\n'), R = {}, trouve = [];
  l.forEach(function (x, i) {
    const t = x.trim(), n = x.length - x.trimStart().length;
    if (!t) return;
    Object.keys(R).forEach(function (k) { if (+k > n) delete R[k]; });
    if (/^\};?$/.test(t) || /^(case |default:)/.test(t)) delete R[n];
    else if (/^return\b/.test(t)) R[n] = i + 1;
    else if (R[n] && /^(var|let|const)\s[^;]*=/.test(t)) trouve.push('ligne ' + (i + 1) + ', après le return de la ligne ' + R[n] + ' : ' + t.slice(0, 80));
  });
  return trouve;
}
const piege = 'function a() {\n  return new Promise(function (ok) {\n    ok();\n  });\n  function b() { return x.t; }\n  var x = { t: 0 };\n}\n';
const sain = 'function a(q) {\n  if (q) {\n    return 1;\n  }\n  var x = 2;\n  return x;\n}\nvar y = a(0);\n';
if (jamaisPosees(piege).length !== 1 || jamaisPosees(sain).length) { failures++; console.log('  FAIL le chercheur de valeurs jamais posées ne voit plus son exemple'); }
let perdues = 0;
fichiers.forEach(function (f) {
  if (/[\\/]vendor[\\/]/.test(f)) return;
  jamaisPosees(fs.readFileSync(f, 'utf8')).forEach(function (x) { perdues++; failures++; console.log('  FAIL ' + path.relative(ROOT, f) + ' → ' + x); });
});
if (!perdues) console.log('  OK  aucune valeur posée après le return de sa fonction');

/*
 * Un fichier qui dessine par morceaux (WEBGL_multi_draw) n'a aucune valeur « flat » dans ses nuanceurs : Safari réserve alors, à chaque morceau,
 * la place de tout ce qui le précède dans la réserve. En version 66, cela faisait plus d'un gigaoctet par image, et l'iPhone fermait la page.
 */
let plats = 0;
fichiers.forEach(function (f) {
  if (/[\\/](vendor|tests)[\\/]/.test(f)) return;
  const texte = fs.readFileSync(f, 'utf8'); if (!/_multiDrawStarts|multiDraw(Elements|Arrays)|BatchedMesh\(/.test(texte)) return;
  texte.split('\n').forEach(function (l, i) { if (/['"`;]\s*flat\s+(varying|in|out)\s/.test(l)) { plats++; failures++; console.log('  FAIL ' + path.relative(ROOT, f) + ' → ligne ' + (i + 1) + ' : « flat » dans un fichier qui dessine par morceaux'); } });
});
if (!plats) console.log('  OK  aucune valeur « flat » là où l’on dessine par morceaux');

/* chaque suite de logique est rangée dans un lot : une suite que personne ne joue ne prouve rien */
const { LOTS, AILLEURS } = require('./lot.js'), rangees = [].concat(AILLEURS, ...Object.keys(LOTS).map(function (l) { return LOTS[l]; }));
const suites = fs.readdirSync(__dirname).filter(function (f) { return /^test_.*\.js$/.test(f); }).map(function (f) { return f.slice(5, -3); });
const mal = suites.filter(function (x) { return rangees.indexOf(x) < 0; }).concat(rangees.filter(function (x, i) { return suites.indexOf(x) < 0 || rangees.indexOf(x) !== i; }));
if (mal.length) { failures++; console.log('  FAIL tests/lot.js → suites oubliées, absentes ou en double : ' + mal.join(', ')); } else console.log('  OK  les ' + suites.length + ' suites de logique sont rangées par lots');
console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nSyntaxe OK.');
process.exit(failures ? 1 : 0);
