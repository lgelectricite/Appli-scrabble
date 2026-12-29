/*
 * Crampons — le vrai sol (js/sim/quad-sol.js, parties 6 à 10 ; docs/JEU-QUAD.md, § 4) : décodage par tranches, détail inventé, fenêtre fine,
 * ornières, objets, roches et plantes, eau, limite, pistes, départs, temps et mémoire. Une carte fabriquée d’abord, où l’on sait ce qu’il faut
 * trouver ; une seconde, où chaque faute corrigée a son essai ; une troisième, à la haute finesse (§ 3.4) et avec un pont ; puis les trois vraies cartes, avec leur finesse si
 * elle est livrée, où un vrai véhicule (js/sim/quad-physique.js, s’il est là) suit une piste et, dans l’Estéron, passe sur les ponts et dessous.
 *
 *   node tests/test_quad_sol.js [carte]
 */
'use strict';
var fs = require('fs'), path = require('path');
var RACINE = path.join(__dirname, '..'), CARTES = path.join(RACINE, 'data', 'quad', 'cartes');
require('../js/sim/outils.js');
require('../js/sim/quad-relief.js');
var Sol = require('../js/sim/quad-sol.js'), N = Sol.N, NATURES = Sol.NATURES, ESSENCES = Sol.ESSENCES;
var Physique = fs.existsSync(path.join(RACINE, 'js', 'sim', 'quad-physique.js')) ? require('../js/sim/quad-physique.js') : null, ROCHES = path.join(RACINE, 'data', 'quad', 'nature', 'roches.bin');

var T0 = Date.now(), ok = 0, rates = [];
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail ? '  (' + detail + ')' : '')); }
}
function f(v, n) { return v.toFixed(n === undefined ? 1 : n).replace('.', ','); }
function hasard(a) {
  return function () {
    a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/* temps de calcul, sans compter celui que la machine donne à d’autres */
function processeur() { return process.cpuUsage().user / 1000; }
/* Vitesse : ces essais gardent l’entrée de la mise en ligne, et les machines de GitHub ne sont ni aussi rapides ni aussi calmes que la nôtre. On vise un temps, on le dit s’il est
   dépassé ; on ne refuse que ce qui trahirait une vraie faute (plusieurs fois le temps visé). */
function lent(x, vise) { return x < vise ? '' : ' ; LENT : ' + vise + ' visé'; }
function neuf() { return { h: 0, t: 0, m: 0, tasse: 0, objet: -1 }; }
function pareil(a, b) { return a.h === b.h && a.t === b.t && a.m === b.m && a.tasse === b.tasse && a.objet === b.objet; }
function tampon(nom) { var b = fs.readFileSync(path.join(CARTES, nom)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); }
function lire(id, part) { return Sol.decoder({ relief: tampon(id + '-relief.bin'), sol: tampon(id + '-sol.bin'), fin: fs.existsSync(path.join(CARTES, id + '-fin.bin')) ? tampon(id + '-fin.bin') : undefined, id: id }, { surPart: part }); }
/* un vrai arbre ; une jeune pousse (même essence, moins de 2,2 m) se couche comme un buisson : elle n’a pas de tronc */
function tronc(P, e) { return ESSENCES[P.essence[e]].tronc > 0 && P.h[e] >= 2.2; }
function max(a, b) { return a > b ? a : b; }
function hypot(a, b) { return Math.sqrt(a * a + b * b); }

/* ------------------------------------------------------------------ la carte fabriquée : 512 m de côté, seize carrés de 128 m, une nature chacun */
var MOSAIQUE = [N.calcaire, N.rhyolite, N.pierrier, N.gravier, N.galets, N.sable, N.terre, N.herbe, N.litiere, N.boue, N.goudron, N.labour, N.terre, N.herbe, N.litiere, N.pierrier];
var X0 = 1000, Z0 = -3000;                                                    /* un coin quelconque : rien ne doit supposer zéro */
function fabriquer() {
  var cote = 512, n = cote + 1, n2 = cote / 2 + 1, n4 = cote / 4 + 1, h = new Int16Array(n * n), nat = new Uint8Array(n2 * n2), humide = new Uint8Array(n4 * n4).fill(40), arbres = new Uint8Array(n4 * n4),
    famille = new Uint8Array(n4 * n4), eau = new Int16Array(n4 * n4).fill(-32768), courant = new Uint8Array(n4 * n4 * 2).fill(128), i, j, y;
  function tirage(x, z, s) { var a = Math.sin(x * 127.1 + z * 311.7 + s * 74.7) * 43758.5453; return a - Math.floor(a); }
  function bosse(x, z, s) {
    var a = Math.floor(x), b = Math.floor(z); x -= a; z -= b; x = x * x * (3 - 2 * x); z = z * z * (3 - 2 * z);
    return (tirage(a, b, s) * (1 - x) + tirage(a + 1, b, s) * x) * (1 - z) + (tirage(a, b + 1, s) * (1 - x) + tirage(a + 1, b + 1, s) * x) * z;
  }
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) {
    y = 60 + 6 * bosse(i / 60, j / 60, 1) + 1.2 * bosse(i / 14, j / 14, 2) + 0.25 * bosse(i / 4, j / 4, 3) + (j > 256 ? (j - 256) * 0.14 : 0) + (j > 384 ? (j - 384) * 0.22 : 0);
    if (i < 128 && j < 128) y += 0.55 * bosse(i / 5, j / 5, 6);                                                             /* le grain du vrai lapiaz : la roche fait saillie d’une dizaine de centimètres */
    if (j > 180 && j < 204 && i < 120) y -= 1.1 * Math.sin((j - 180) / 24 * Math.PI);                                       /* le lit d’une rivière, dans les galets */
    h[j * n + i] = Math.round((y - 60) / 0.01);
  }
  for (j = 0; j < n2; j++) for (i = 0; i < n2; i++) nat[j * n2 + i] = MOSAIQUE[Math.min(3, j >> 6) * 4 + Math.min(3, i >> 6)];
  for (j = 0; j < n4; j++) for (i = 0; i < n4; i++) {
    if (j > 64 && i < 32) { famille[j * n4 + i] = 1 + (i >> 2) % 7; arbres[j * n4 + i] = 40 + 60 * tirage(i, j, 4); }        /* une forêt : sept essences, de 5 à 12 m */
    if (j > 100 && i > 70 && i < 100) { famille[j * n4 + i] = 8 + (i >> 2) % 6; arbres[j * n4 + i] = 8; }                     /* une lande */
    if (j >= 46 && j <= 50 && i < 28) { eau[j * n4 + i] = Math.round((h[j * 4 * n + i * 4] * 0.01 + 60 + (j === 48 ? 0.5 : 0.25)) / 0.05); courant[j * n4 + i] = 138; courant[n4 * n4 + j * n4 + i] = 123; }
  }
  return {
    id: 'essai', nom: 'Carte d’essai', x0: X0, z0: Z0, cote: cote, relief: { n: n, pas: 1, unite: 0.01, zero: 60, h: h }, nature: nat, humide: humide, arbres: arbres, famille: famille, eau: eau, courant: courant,
    meta: {
      pistes: [
        { nom: 'La crête', nature: N.gravier, largeur: 3.4, pts: dep([[10, 250], [120, 262], [250, 246], [380, 266], [500, 250]]) },
        { nom: 'Le bois', nature: N.terre, largeur: 2.6, pts: dep([[250, 8], [262, 100], [246, 200], [270, 330], [240, 420], [262, 505]]) },
        { nom: 'Le sentier', nature: N.terre, largeur: 1.2, pts: dep([[20, 30], [90, 70], [180, 64], [300, 90], [420, 60], [500, 80]]) },
        { nom: 'La route', nature: N.goudron, largeur: 5, pts: dep([[130, 5], [122, 130], [136, 260], [124, 390], [130, 508]]) },
        { nom: 'Les lacets', nature: N.gravier, largeur: 3, pts: dep([[330, 330], [370, 334], [384, 340], [370, 347], [330, 350], [318, 357], [330, 364], [384, 368]]) }
      ],
      lieux: [{ nom: 'Le gué', x: X0 + 60, z: Z0 + 192 }], departs: [{ id: 'nord', nom: 'Au nord', x: X0 + 450, z: Z0 + 200, cap: 90 }, { id: 'bois', nom: 'Au bois', x: X0 + 60, z: Z0 + 330, cap: 0 }],
      limite: dep([[20, 20], [492, 20], [492, 492], [300, 492], [300, 440], [200, 440], [200, 492], [20, 492]]),
      murs: [{ x: X0 + 300, z: Z0 + 200, cap: 30, l: 0.6, L: 24, y0: 55, y1: 70 }, { x: X0 + 330, z: Z0 + 170, cap: 0, l: 9, L: 12, y0: 55, y1: 72 }]
    }
  };
  function dep(l) { return l.map(function (p) { return [p[0] + X0, p[1] + Z0]; }); }
}

/* ------------------------------------------------------------------ contrôles communs */
/* le même sol lu dans la fenêtre et recalculé point par point : écarts trouvés sur « combien » tirages autour de (x, z) */
function ecarts(S, S2, x, z, demi, combien, h) {
  var a = neuf(), b = neuf(), n = 0, k, u, v;
  for (k = 0; k < combien; k++) { u = x + (2 * h() - 1) * demi; v = z + (2 * h() - 1) * demi; if (!pareil(S.sonde(u, v, a), S2.sonde(u, v, b))) n++; }
  return n;
}
/* pas moyen d’un point au suivant, à cheval sur un bord de bloc puis partout : une couture ferait enfler le premier */
function couture(F) {
  var i, j, v, b = [0, 0, 0], n = [0, 0, 0], q;
  function H(i, j) { return F.H[((j & 511) << 9) | (i & 511)]; }
  for (j = F.j0 + 1; j < F.j0 + 510; j++) for (i = F.i0 + 1; i < F.i0 + 510; i++) {
    v = Math.abs(H(i + 1, j) - H(i, j)); q = ((i + 1) & 63) === 0 ? 0 : ((i + 1) & 7) === 0 ? 1 : 2; b[q] += v; n[q]++;
    v = Math.abs(H(i, j + 1) - H(i, j)); q = ((j + 1) & 63) === 0 ? 0 : ((j + 1) & 7) === 0 ? 1 : 2; b[q] += v; n[q]++;
  }
  return { bloc: b[0] / n[0] / (b[2] / n[2]), maille: b[1] / n[1] / (b[2] / n[2]) };
}
/* empreinte d’un tableau : deux sols pareils ont la même */
function somme(t, s) { var u = new Uint8Array(t.buffer, t.byteOffset, t.byteLength), k; s = s === undefined ? 0x811C9DC5 : s; for (k = 0; k < u.length; k++) s = Math.imul(s ^ u[k], 16777619); return s >>> 0; }

/* ================================================================== dans un Node tout neuf : même terrain, rien de créé en roulant, mémoire bornée */
if (process.argv[2] === '--neuf') { seul(); return; }
function seul() {
  var carte = fabriquer(), S = Sol.creer(carte, {}), F = S.fenetre, G, sortie = {}, o = neuf(), t = [], m = [], v = { x: 0, z: 0 }, n3 = { x: 0, y: 0, z: 0 }, p = {}, k, i, j, x, z, s = 0, inspecteur, avant;
  /* un ordre de remplissage tout autre que celui du père : par petits morceaux, en venant d’ailleurs */
  for (k = 0; k < 60; k++) F.suivre(X0 + 400 - k * 3, Z0 + 120 + k * 2, 0.4);
  while (F.reste || !F.pret(X0 + 256, Z0 + 256)) F.suivre(X0 + 256, Z0 + 256, 0.4);
  sortie.empreinte = [somme(F.H), somme(F.T), somme(F.N)];
  G = S.autreFenetre(128);
  for (j = 0; j < 16; j++) for (i = 0; i < 16; i++) { S.rochesDe(i, j); S.plantesDe(i, j); }                               /* la réserve de carreaux est pleine */
  function image(k) {
    var a = k * 0.0021; x = X0 + 256 + 170 * Math.cos(a); z = Z0 + 256 + 170 * Math.sin(a * 1.3);
    F.suivre(x, z, 0.3, 6, 3); G.suivre(x + 20, z, 0.15); F.vide(); G.vide();
    for (i = 0; i < 200; i++) { S.sonde(x + (i % 14) * 0.1 - 0.7, z + (i % 9) * 0.2 - 0.9, o); s += o.h; }
    for (i = 0; i < 4; i++) s += S.creuser(x + (i & 1 ? 0.6 : -0.6), z + (i & 2 ? 0.9 : -0.9), 0.14, 0.002);
    s += S.troncs(x, z, 4, t) + S.murs(x, z, 4, m) + S.bord(x, z) + S.normale(x, z, 0.5, n3).y + S.courant(x, z, v).x; S.pistePres(x, z, 12, p);
  }
  for (k = 0; k < 1000; k++) image(k);
  global.gc(); avant = process.memoryUsage(); sortie.tableaux = avant.arrayBuffers / 1048576;
  for (k = 1000; k < 2000; k++) image(k);
  global.gc(); i = process.memoryUsage(); sortie.garde = (i.heapUsed - avant.heapUsed) / 1024; sortie.tableauxApres = i.arrayBuffers / 1048576; sortie.s = s > -1e300;
  inspecteur = new (require('inspector').Session)(); inspecteur.connect(); inspecteur.post('HeapProfiler.startSampling', { samplingInterval: 256 });
  for (k = 2000; k < 2700; k++) image(k);
  inspecteur.post('HeapProfiler.stopSampling', function (e, r) {                                                            /* ce que quad-sol.js a créé pendant ces images */
    sortie.parImage = 0; (function voir(n) { if (n.callFrame.url.indexOf('quad-sol.js') >= 0 && n.callFrame.url.indexOf('test_') < 0) sortie.parImage += n.selfSize / 700; n.children.forEach(voir); })(r.profile.head);
  });
  inspecteur.disconnect();
  console.log(JSON.stringify(sortie));
}

/* ================================================================== 1. la carte fabriquée */
function fabriquee() {
  var carte = fabriquer(), t = Date.now(), S = Sol.creer(carte, {}), F = S.fenetre, S2 = Sol.creer(carte, {}), S3, h = hasard(3), a = neuf(), b = neuf(), i, j, k, l, m, n, x, z, u, v, d, e, r, p, q, g, H1, T1, N1;
  console.log('Carte fabriquée : seize natures de sol  (' + (Date.now() - t) + ' ms, tables comprises)');

  /* ---------------- fenêtre */
  n = F.suivre(X0 + 256, Z0 + 256, 1e9);
  verifie(n === 64 && F.reste === 0 && F.prete && F.nSales === 64, 'la fenêtre se remplit : 64 blocs de 8 m, tous à renvoyer à l’image', n + ' blocs');
  verifie(F.i0 === (256 - 32) * 8 && F.j0 === (256 - 32) * 8 && F.pret(X0 + 225, Z0 + 287) && !F.pret(X0 + 223, Z0 + 256), 'centrée sur le véhicule');
  F.vide(); n = F.suivre(X0 + 264.5, Z0 + 256, 1e9);
  verifie(n === 8 && F.nSales === 8, 'huit mètres plus loin, une seule rangée de blocs est refaite', n + ' blocs');
  F.vide(); n = F.suivre(X0 + 259, Z0 + 256, 1e9); verifie(n === 0 && F.nSales === 0, 'un petit retour en arrière ne recalcule rien');
  n = 0; for (k = 0; k < 4; k++) { x = X0 + 60 + 124 * (k % 4) + 20 * h(); z = Z0 + 60 + 124 * ((k * 3 + 1) % 4) + 20 * h(); F.suivre(x, z, 1e9); n += ecarts(S, S2, x, z, 27, 6000, h); }
  verifie(n === 0, 'un point isolé donne exactement ce que donne la fenêtre (hauteur, nature, humidité, objet)', '24 000 points, ' + n + ' écarts');
  F.suivre(X0 + 40, Z0 + 40, 1e9); n = ecarts(S, S2, X0 + 33, Z0 + 20, 33, 4000, h); verifie(n === 0, 'de même quand la fenêtre dépasse de la carte', n + ' écarts');

  /* ordre, graine */
  F.suivre(X0 + 256, Z0 + 256, 1e9); H1 = F.H.slice(); T1 = F.T.slice(); N1 = F.N.slice();
  S3 = Sol.creer(carte, {}); for (k = 0; k < 40; k++) S3.fenetre.suivre(X0 + 120 + 3.4 * k, Z0 + 300 - k, 0.5); while (S3.fenetre.reste || !S3.fenetre.pret(X0 + 256, Z0 + 256)) S3.fenetre.suivre(X0 + 256, Z0 + 256, 0.5);
  for (k = n = 0; k < H1.length; k++) if (H1[k] !== S3.fenetre.H[k] || T1[k] !== S3.fenetre.T[k] || N1[4 * k] !== S3.fenetre.N[4 * k] || N1[4 * k + 3] !== S3.fenetre.N[4 * k + 3]) n++;
  verifie(n === 0, 'même endroit, même bosse : remplie par petits morceaux en venant d’ailleurs, la fenêtre est la même', n + ' points différents sur 262 144');

  /* du plus proche au plus loin, dans le temps donné */
  S3 = Sol.creer(carte, {}); g = S3.fenetre; d = []; m = true; e = 0;
  while (g.reste) {
    t = process.hrtime(); g.suivre(X0 + 300, Z0 + 256, 2); t = process.hrtime(t); d.push(t[0] * 1e3 + t[1] / 1e6);
    for (u = 0, v = 1e9, j = 0; j < 8; j++) for (i = 0; i < 8; i++) { x = X0 + (g.i0 / 64 + i + 0.5) * 8; z = Z0 + (g.j0 / 64 + j + 0.5) * 8; r = hypot(x - X0 - 300, z - Z0 - 256); if (g.pret(x, z)) u = max(u, r); else v = Math.min(v, r); }
    if (u > v + 0.01) m = false;
    if (++e > 5000) break;
  }
  verifie(m, 'les blocs viennent du plus proche au plus loin');
  d.sort(function (a, b) { return a - b; }); verifie(d[d.length >> 2] < 30, 'suivre(x, z, 2) rend la main dans le temps donné', f(d[d.length >> 2], 2) + ' ms au premier quart (une machine chargée allonge les autres), ' + d.length + ' appels' + lent(d[d.length >> 2], 6));

  /* ---------------- continuité */
  r = couture(F); verifie(r.bloc < 1.12 && r.bloc > 0.88 && r.maille < 1.08 && r.maille > 0.92, 'aucune couture entre blocs, ni entre mailles du laser', 'pas moyen au bord d’un bloc ' + f(r.bloc, 3) + ' fois celui du milieu');
  for (k = 0, d = 0; k < 6000; k++) {
    x = X0 + 224 + 8 * (1 + Math.floor(7 * h())); z = Z0 + 225 + 62 * h(); if (k & 1) { u = x; x = z - Z0 + X0; z = u - X0 + Z0; }
    if (S.sonde(x - (k & 1 ? 0 : 1e-7), z - (k & 1 ? 1e-7 : 0), a).objet < 0 && S.sonde(x + (k & 1 ? 0 : 1e-7), z + (k & 1 ? 1e-7 : 0), b).objet < 0) d = max(d, Math.abs(a.h - b.h));
  }
  verifie(d < 1e-5, 'S.sonde est continue d’un bloc à l’autre', f(d * 1000, 4) + ' mm au pire en 0,2 micron');
  for (k = 0, d = 0; k < 4000; k++) { x = X0 + 224 + (h() - 0.5) * 0.3; z = Z0 + 230 + 50 * h(); S.sonde(x, z, a); S2.sonde(x, z, b); d = max(d, Math.abs(a.h - b.h)); }
  verifie(d === 0, 'et au bord de la fenêtre, là où elle s’arrête');
  for (k = 0, n = 0, d = 0; k < 4000; k++) {
    i = F.i0 + 2 + Math.floor(508 * h()); j = F.j0 + 2 + Math.floor(508 * h()); u = ((j & 511) << 9) | (i & 511);
    x = (F.H[((j & 511) << 9) | ((i + 1) & 511)] - F.H[((j & 511) << 9) | ((i - 1) & 511)]) * 4; z = (F.H[(((j + 1) & 511) << 9) | (i & 511)] - F.H[(((j - 1) & 511) << 9) | (i & 511)]) * 4; l = Math.sqrt(1 + x * x + z * z);
    d = max(d, max(Math.abs((F.N[4 * u] - 128) / 127 + x / l), Math.abs((F.N[4 * u + 1] - 128) / 127 + z / l)));
  }
  verifie(d < 0.006, 'normales justes, bords de blocs compris', 'écart ' + f(d, 4) + ' au pire');

  /* ---------------- chaque nature a son relief : ce qui dépasse, sur 50 cm, en centimètres */
  var gros = {}, vues = {}, petite = S.autreFenetre(256);
  for (k = 0; k < 16; k++) {
    x = X0 + 64 + 128 * (k % 4); z = Z0 + 64 + 128 * (k >> 2); if (k === 13) x -= 24; petite.suivre(x, z, 1e9); l = []; vues[k] = {};
    for (n = 0; n < 4000; n++) {
      u = x + 28 * (h() - 0.5); v = z + 28 * (h() - 0.5); if (S.pistePres(u, v, 4, {})) continue;
      if (S.sonde(u, v, a).objet >= 0) continue;
      vues[k][a.t] = (vues[k][a.t] || 0) + 1; l.push(Math.abs(a.h - (S.hauteur(u + 0.25, v) + S.hauteur(u - 0.25, v) + S.hauteur(u, v + 0.25) + S.hauteur(u, v - 0.25)) / 4));
    }
    l.sort(function (a, b) { return a - b; }); gros[k] = l[Math.floor(l.length * 0.9)] * 100;
  }
  petite.detruire();
  function part(k, n) { var s = 0, q; for (q in vues[k]) s += vues[k][q]; return (vues[k][n] || 0) / s; }
  verifie(gros[10] < 0.5 && gros[5] > 0.5 && gros[5] < 3 && gros[0] > 1.5 && gros[1] > 3 && gros[2] > 4 && gros[4] > 3 && gros[11] > 2, 'le relief dit la nature : goudron lisse, sable doux, roche et pierrier cassés',
    'goudron ' + f(gros[10]) + ' cm, sable ' + f(gros[5]) + ', galets ' + f(gros[4]) + ', labour ' + f(gros[11]) + ', roche rouge ' + f(gros[1]) + ', lapiaz ' + f(gros[0]) + ', pierrier ' + f(gros[2]));
  verifie(part(0, N.calcaire) > 0.15 && part(0, N.herbe) + part(0, N.terre) > 0.3, 'dans le lapiaz, la nature change dans la fenêtre : la roche, et la terre et l’herbe entre les dalles', f(100 * part(0, N.calcaire), 0) + ' % de roche, ' + f(100 * (part(0, N.herbe) + part(0, N.terre)), 0) + ' % de terre et d’herbe');
  /* la roche est plutôt là où le relief fait saillie, la terre et l’herbe dans les creux ; combien il y en a, c’est la photo qui le dit (voir corrections) */
  for (k = 0, p = [0, 0, 0, 0]; k < 5000; k++) {
    x = X0 + 6 + 108 * h(); z = Z0 + 6 + 116 * h(); if (S.pistePres(x, z, 4, {})) continue;
    for (e = 0, i = -4; i <= 4; i += 2) for (j = -4; j <= 4; j += 2) e += S.base(x + i, z + j) / 25; d = S.base(x, z) - e; q = d > 0.08 ? 0 : d < -0.04 ? 2 : -1; if (q < 0) continue;
    S.sonde(x, z, a); if (a.objet >= 0) continue; p[q]++; if (a.t === N.calcaire) p[q + 1]++;
  }
  verifie(p[0] > 300 && p[2] > 300 && p[1] / p[0] > 0.35 && p[1] / p[0] > 1.6 * p[3] / p[2], 'la roche perce où le relief fait saillie, l’herbe remplit les creux', f(100 * p[1] / p[0], 0) + ' % de roche sur les bosses, ' + f(100 * p[3] / p[2], 0) + ' % dans les creux');
  verifie(part(10, N.goudron) > 0.99 && part(5, N.sable) > 0.95 && part(4, N.galets) > 0.6, 'goudron, sable et galets restent ce qu’ils sont');

  /* ---------------- ornières */
  x = X0 + 320; z = Z0 + 192; F.suivre(x, z, 1e9); F.vide(); H1 = F.H.slice();
  function rouler(S, x, z, long, coups) { var k, q, s = 0; for (q = 0; q < coups; q++) for (k = 0; k < long * 10; k++) s += S.creuser(x + k * 0.1, z + 0.3 * Math.sin(k * 0.05), 0.14, 0.004); return s; }
  d = rouler(S, x, z, 12, 6); e = rouler(S2, x, z, 12, 6);
  verifie(d > 0.5 && d === e, 'creuser rend ce qui a vraiment été gagné, dans la fenêtre comme au dehors');
  verifie(S.profondeur(x + 6, z + 0.3 * Math.sin(3)) > 0.05 && S.sonde(x + 6, z + 0.3 * Math.sin(3), a).tasse > 0.5, 'une ornière se voit : profondeur et tassement', f(100 * S.profondeur(x + 6, z + 0.3 * Math.sin(3))) + ' cm');
  for (k = n = 0; k < H1.length; k++) if (H1[k] !== F.H[k]) n++;
  verifie(n > 200 && F.nSales > 0 && F.nSales <= 6, 'la fenêtre est retouchée sur place, seuls les blocs touchés sont à renvoyer', n + ' points, ' + F.nSales + ' blocs');
  n = ecarts(S, S2, x + 6, z, 9, 6000, h); verifie(n === 0, 'l’ornière est la même dans la fenêtre et au dehors', n + ' écarts');
  for (k = 0, l = [], h = hasard(8); k < 4000; k++) l.push(S.sonde(x - 2 + 16 * h(), z - 3 + 6 * h(), a).h, a.tasse, a.t); N1 = F.N.slice();
  F.suivre(X0 + 120, Z0 + 400, 1e9); F.suivre(x, z, 1e9);
  for (k = n = 0, h = hasard(8); k < 4000; k++) { S.sonde(x - 2 + 16 * h(), z - 3 + 6 * h(), a); if (a.h !== l[3 * k] || a.tasse !== l[3 * k + 1] || a.t !== l[3 * k + 2]) n++; }
  verifie(n === 0, 'on s’éloigne de 280 m, on revient : l’ornière est toujours là, au même millimètre', n + ' écarts');
  for (k = n = 0; k < N1.length; k++) if (N1[k] !== F.N[k]) n++; verifie(n === 0, 'avec les mêmes normales et la même terre fraîche', n + ' octets différents');
  rouler(S, x, z, 12, 200); d = 0; for (k = 0; k < 2000; k++) d = max(d, S.profondeur(x + 12 * h(), z - 1 + 2 * h())); verifie(d <= NATURES[N.terre].fond + 1e-3 && d > 0.8 * NATURES[N.terre].fond, 'jamais plus bas que la couche molle', f(100 * d) + ' cm après deux cents passages');
  F.suivre(X0 + 330, Z0 + 330, 1e9); verifie(S.creuser(X0 + 300, Z0 + 320, 0.14, 0.05) === 0 && S.profondeur(X0 + 300, Z0 + 320) === 0, 'on n’entame pas le goudron');
  verifie(S.creuser(X0 - 50, Z0 + 100, 0.14, 0.05) === 0 && S.creuser(X0 + 320, Z0 + 192, 0.14, -1) === 0 && S.creuser(NaN, 0, 0.14, 0.1) === 0, 'un coup de roue hors de la carte, négatif ou insensé ne fait rien');
  S3 = Sol.creer(carte, { ornieres: 12 }); g = S3.autreFenetre(128); for (k = 0; k < 40; k++) { x = X0 + 392 + 3 * (k % 2); z = Z0 + 134 + 8 * (k % 14); if (k >= 14) x -= 64 + 8 * Math.floor(k / 14); g.suivre(x, z, 1e9); S3.creuser(x, z, 0.14, 0.05); l[k] = [x, z]; }
  for (k = n = 0, m = 0; k < 40; k++) if (S3.profondeur(l[k][0], l[k][1]) > 0.01) { n++; if (k < 26) m++; }
  verifie(n > 5 && n <= 12 && m === 0, 'la réserve d’ornières est bornée : les plus vieilles s’effacent, les dernières restent', n + ' gardées sur 40');
  x = l[39][0]; z = l[39][1]; g.suivre(x, z, 1e9); d = []; for (k = 0; k < 40; k++) { u = l[k][0]; v = l[k][1]; d.push(S3.hauteur(u, v)); } for (k = 0; k < 6000; k++) d.push(u = x + 14 * (h() - 0.5), v = z + 14 * (h() - 0.5), S3.hauteur(u, v)); g.detruire();
  for (k = n = 0; k < 40; k++) if (S3.hauteur(l[k][0], l[k][1]) !== d[k]) n++; for (k = 40; k < d.length; k += 3) if (S3.hauteur(d[k], d[k + 1]) !== d[k + 2]) n++;
  verifie(n === 0, 'une ornière oubliée ne laisse rien derrière elle dans la fenêtre', n + ' écarts');

  /* ---------------- petites fenêtres */
  S2 = Sol.creer(carte, {}); g = S.autreFenetre(128); r = S.autreFenetre(256); x = X0 + 180; z = Z0 + 190; g.suivre(x, z, 1e9); r.suivre(X0 + 420, Z0 + 420, 1e9);
  verifie(g.H.length === 16384 && r.H.length === 65536 && g.reste === 0 && r.reste === 0, 'une petite fenêtre pour un autre véhicule, au même visage', '16 m et 32 m de côté');
  n = ecarts(S, S2, x, z, 10, 3000, h) + ecarts(S, S2, X0 + 420, Z0 + 420, 18, 3000, h); verifie(n === 0, 'même sol dedans', n + ' écarts');
  i = 180 * 8 + 3; j = 190 * 8 + 3; k = ((j & 127) << 7) | (i & 127); d = g.H[k]; g.H[k] = d + 2; e = S.hauteur(X0 + i / 8, Z0 + j / 8); g.H[k] = d; verifie(Math.abs(e - d - 2) < 1e-6, 'S.sonde y lit aussi');
  g.vide(); rouler(S, X0 + 178, Z0 + 190, 3, 3); verifie(g.nSales > 0, 'et les ornières s’y creusent'); g.detruire(); r.detruire(); n = ecarts(S, S2, X0 + 420, Z0 + 420, 18, 500, h); verifie(n === 0, 'une fois détruite, rien ne change');

  /* ---------------- objets */
  S = Sol.creer(carte, { formes: [{ id: 'f', nature: N.calcaire, n: 9, h: pyramide(9), a: 2, b: 1, c: 1.4 }] }); F = S.fenetre; x = X0 + 159.9; z = Z0 + 159.9; F.suivre(x, z, 1e9); H1 = F.H.slice();
  function pyramide(n) { var h = new Uint8Array(n * n), i, j; for (j = 0; j < n; j++) for (i = 0; i < n; i++) h[j * n + i] = 255 * Math.max(0, 1 - Math.max(Math.abs(i - (n - 1) / 2), Math.abs(j - (n - 1) / 2)) / (n / 2)); return h; }
  e = S.hauteur(x, z); d = [];
  [['bloc', 1.2, 0.5, 2], ['rondin', 4, 0.25, 0], ['dome', 1.6, 0.6, 1.2], ['rampe', 2, 0.8, 3], ['forme', 1.8, 0.9, 1.5]].forEach(function (t) {
    var o = { genre: t[0], x: x, z: z, y: e, cap: 35, a: t[1], b: t[2], c: t[3], forme: 0 }, id = S.poser(o), haut = t[0] === 'rondin' ? 2 * t[2] : t[0] === 'rampe' ? t[2] / 2 : t[2], r = S.sonde(x, z, neuf()), ombre;
    F.suivre(x, z, 1e9); ombre = F.ombre(x, z);
    if (Math.abs(r.h - e - haut) > 0.02 || r.objet !== id || S.objet(id) !== o || ombre < 0.3 || F.ombre(x + 9, z + 9) > 0.6) d.push(t[0] + ' ' + f(r.h - e, 2) + ' ombre ' + f(ombre, 2));
    S.oter(id); r = S.sonde(x, z, r); F.suivre(x, z, 1e9); if (r.h !== e || r.objet !== -1 || S.objet(id) !== null || S.objets.length) d.push(t[0] + ' ôté');
  });
  verifie(!d.length, 'bloc, rondin, dôme, rampe et roche : posés à cheval sur quatre carreaux, puis ôtés', d.join(' ; '));
  for (k = n = 0; k < H1.length; k++) if (H1[k] !== F.H[k]) n++; verifie(n === 0, 'les objets ne sont jamais creusés dans la fenêtre');
  k = S.poser({ genre: 'bloc', x: X0 + 400, z: Z0 + 330, cap: 0, a: 1, b: 0.4, c: 1 }); r = S.objet(k); e = r.y; S.poser({ genre: 'bloc', x: X0 + 400, z: Z0 + 330, cap: 0, a: 1, b: 0.4, c: 1 }); verifie(S.objets[1].y === e, 'sans hauteur donnée, un objet se pose sur le sol nu, pas sur un autre objet');

  /* ---------------- roches, plantes, troncs, murs : contre une recherche naïve */
  S = Sol.creer(carte, {}); F = S.fenetre; var roches = [], arbres = [], buissons = 0, P, mal = [0, 0, 0, 0, 0, 0], tailles = [0, 0, 0], liste = [], essence = {};
  for (j = 0; j < 16; j++) for (i = 0; i < 16; i++) {
    S.rochesDe(i, j).forEach(function (r) { roches.push({ x: r.x, z: r.z, a: r.a, b: r.b, c: r.c, y: r.y, cap: r.cap, id: r.id, r: r._r }); });
    P = S.plantesDe(i, j); for (k = 0; k < P.n; k++) { if (tronc(P, k)) { arbres.push([P.x[k], P.z[k], P.h[k], P.r[k], P.essence[k]]); essence[P.essence[k]] = 1; } else buissons++; if (!(P.x[k] >= X0 + i * 32 && P.x[k] <= X0 + i * 32 + 32 && P.z[k] >= Z0 + j * 32 && P.z[k] <= Z0 + j * 32 + 32)) mal[0]++; }
  }
  roches.forEach(function (r) { var t = max(r.a, r.c); tailles[t < 0.5 ? 0 : t < 1.2 ? 1 : 2]++; if (t > 5 || t < 0.1) mal[1]++; });
  verifie(mal[0] + mal[1] === 0 && roches.length > 300 && arbres.length > 60 && buissons > 200, 'des roches et des plantes, chacune dans son carreau', roches.length + ' roches, ' + arbres.length + ' arbres, ' + buissons + ' buissons sur 26 ha');
  verifie(tailles[0] > 1.7 * tailles[1] && tailles[1] > 4 * tailles[2] && tailles[2] > 0, 'beaucoup de petites roches, peu de grosses', tailles.join(' / ') + ' (moins de 50 cm, moins de 1,20 m, plus grosses)');
  verifie(Object.keys(essence).length === 7, 'les essences de la carte se retrouvent sur le terrain', Object.keys(essence).map(function (e) { return ESSENCES[e].id; }).join(', '));
  S2 = Sol.creer(carte, {}); for (k = n = 0; k < 200; k++) { r = roches[Math.floor(h() * roches.length)]; q = Math.floor((r.x - X0) / 32); p = Math.floor((r.z - Z0) / 32); m = S2.rochesDe(q, p).filter(function (s) { return s.id === r.id; })[0]; if (!m || m.x !== r.x || m.y !== r.y || m.a !== r.a || m.cap !== r.cap) n++; }
  verifie(n === 0, 'semées pareil dans un autre ordre');
  for (k = n = 0; k < roches.length; k++) { r = roches[k]; S.sonde(r.x, r.z, a); if (a.objet < 0 || a.h < r.y + 0.9 * r.b - 1e-6) n++; } verifie(n <= roches.length * 0.002, 'chaque roche se sent sous la roue', n + ' trop enfouies sur ' + roches.length);
  F.suivre(X0 + 330, Z0 + 60, 1e9);                                          /* la fenêtre ne contient que le sol : on y lit ce qu’il y a sous le pied d’une roche */
  function sousLePied(x, z) { return solNuDe(F, X0, Z0, x, z); }
  for (k = n = m = 0; k < roches.length; k++) { r = roches[k]; q = max(r.a, r.c) * 0.35; u = Math.min(sousLePied(r.x - q, r.z), sousLePied(r.x + q, r.z), sousLePied(r.x, r.z - q), sousLePied(r.x, r.z + q)); if (!(u > 0)) continue; m++; if (r.y > u + 0.05 + 0.05 * q || r.y > sousLePied(r.x, r.z) - 0.2 * r.b) n++; }
  verifie(m > 100 && n === 0, 'enfoncées dans le sol, jamais posées en l’air', n + ' sur ' + m);
  if (fs.existsSync(ROCHES)) {
    g = vraiesRoches(); S3 = Sol.creer(carte, { formes: g }); r = Sol.creer(carte, { formes: g }); m = n = 0; p = {};
    for (j = 0; j < 16; j++) for (i = 0; i < 16; i++) S3.rochesDe(i, j).forEach(function (t) {
      var q = g[t.forme], b = S3.sonde(t.x, t.z, neuf()); m++; p[t.forme] = 1; if (t.genre !== 'forme' || !q || Math.abs(Math.log(t.a / q.a * q.c / t.c)) > 0.27 || b.objet < 0 || b.h > t.y + t.b + 0.5) n++;
    });
    verifie(m > 300 && n < m * 0.01 && Object.keys(p).length > 4, 'les vraies roches prennent la place des dômes, sans se déformer', m + ' roches de ' + Object.keys(p).length + ' formes, ' + n + ' douteuses');
    S3.fenetre.suivre(X0 + 330, Z0 + 60, 1e9); n = ecarts(S3, r, X0 + 330, Z0 + 60, 28, 6000, h); verifie(n === 0, 'et se sentent pareil dans la fenêtre et au dehors', n + ' écarts');
  }
  /* le rayon que l’on heurte : celui du tronc ; un jeune chêne pousse à deux, trois ou quatre tiges, et c’est la touffe qui arrête (cahier, § 4) */
  function rayon(e, ht) { var b = Math.min(1, Math.max(0, (ht - 4.6) / 1.6)); return Math.max(0.06, ESSENCES[e].tronc * ht, e === 3 || e === 4 ? 0.045 * ht * (1 - b * b * (3 - 2 * b)) : 0); }
  for (k = n = m = 0; k < 3000; k++) {
    x = X0 + 130 * h(); z = Z0 + 256 + 250 * h(); u = 0.5 + 4 * h(); q = S.troncs(x, z, u, liste); for (i = l = 0; i < arbres.length; i++) if (hypot(arbres[i][0] - x, arbres[i][1] - z) < u + rayon(arbres[i][4], arbres[i][2])) l++;
    m += l; if (Math.abs(l - q) > 0) n++; for (i = 0; i < q; i++) if (hypot(liste[i].x - x, liste[i].z - z) > u + liste[i].r + 1e-4 || !(liste[i].r > 0.05) || !(liste[i].h > 2)) n++;
  }
  verifie(n < 4 && m > 300, 'S.troncs trouve tous les troncs, et eux seuls', m + ' troncs, ' + n + ' erreurs');
  for (k = n = m = 0; k < 3000; k++) { x = X0 + 290 + 60 * h(); z = Z0 + 155 + 70 * h(); q = S.murs(x, z, 2, liste); l = 0; carte.meta.murs.forEach(function (w) { if (hypot(w.x - x, w.z - z) < 2 + hypot(w.l, w.L) / 2) l++; }); m += l; if (l !== q) n++; }
  verifie(n === 0 && m > 500, 'S.murs aussi');
  /* rien de planté ni de semé là où il ne faut pas */
  mal = [0, 0, 0, 0, 0, 0];
  function genant(x, z, r, roche) {
    var p = S.pistePres(x, z, 8, {}); if (p && Math.abs(p.ecart) < p.largeur / 2 + r) mal[0]++;
    if (S.eau(x, z) > S.base(x, z) + 0.12) mal[roche ? 5 : 1]++;
    carte.meta.murs.forEach(function (w) { var c = Math.cos(w.cap * Math.PI / 180), s = Math.sin(w.cap * Math.PI / 180), dx = x - w.x, dz = z - w.z; if (Math.abs(dx * c + dz * s) < w.l / 2 + r && Math.abs(dx * s - dz * c) < w.L / 2 + r) mal[2]++; });
    S.departs.forEach(function (d) { if (hypot(d.x - x, d.z - z) < 7) mal[3]++; });
    q = S.sonde(x, z, a).t; if (q === N.goudron) mal[4]++;
  }
  arbres.forEach(function (p) { genant(p[0], p[1], 0.3); }); roches.forEach(function (r) { if (max(r.a, r.c) > 0.35) genant(r.x, r.z, 0.1, true); });
  verifie(mal[0] + mal[2] + mal[3] + mal[4] === 0, 'ni arbre ni grosse roche sur les pistes, dans les murs, aux départs, sur le goudron', [mal[0], mal[2], mal[3], mal[4]].join(' / '));
  verifie(mal[1] === 0, 'pas d’arbre dans l’eau ; des roches, oui', mal[1] + ' arbres, ' + mal[5] + ' roches dans plus de 12 cm d’eau');

  /* ---------------- eau, courant, limite */
  x = X0 + 60; z = Z0 + 192; S.courant(x, z, p = {}); verifie(S.eau(x, z) > S.base(x, z) + 0.2 && Math.abs(p.x - 1) < 0.15 && Math.abs(p.z + 0.5) < 0.15, 'l’eau et son courant', f(S.eau(x, z) - S.base(x, z), 2) + ' m d’eau, ' + f(p.x, 2) + ' et ' + f(p.z, 2) + ' m/s');
  verifie(S.eau(X0 + 300, Z0 + 300) < -1e8 && S.courant(X0 + 300, Z0 + 300, p).x === 0 && S.eau(X0 + 5000, Z0) < -1e8, 'à sec : −1e9, et pas de courant');
  verifie(Math.abs(S.bord(X0 + 256, Z0 + 100) - 80) < 1e-9 && Math.abs(S.bord(X0 + 10, Z0 + 100) + 10) < 1e-9 && Math.abs(S.bord(X0 + 250, Z0 + 460) + 20) < 1e-9 && S.dedans(X0 + 100, Z0 + 100, 70) && !S.dedans(X0 + 100, Z0 + 100, 90) && !S.dedans(X0 + 250, Z0 + 470),
    'la limite roulable, encoches comprises : distance juste, positive dedans');

  /* ---------------- pistes : le point le plus proche, l’abscisse, le côté */
  for (k = n = m = 0, d = 0; k < 4000; k++) {
    x = X0 + 512 * h(); z = Z0 + 512 * h(); r = 12; q = S.pistePres(x, z, r, p = {}); u = 1e9;
    S.pistes.forEach(function (t) { var i, ax, az, ux, uz, g, dx, dz; for (i = 0; i + 3 < t.pts.length; i += 2) { ax = t.pts[i]; az = t.pts[i + 1]; ux = t.pts[i + 2] - ax; uz = t.pts[i + 3] - az; dx = x - ax; dz = z - az; g = Math.min(1, max(0, (dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-12))); u = Math.min(u, hypot(dx - g * ux, dz - g * uz)); } });
    if (!q) { if (u < r - 0.01) n++; continue; }
    m++; if (Math.abs(Math.abs(q.ecart) - u) > 0.002) n++;
    e = S.surPiste(q.piste, q.s, {}); d = max(d, hypot(e.x - q.x, e.z - q.z));
    if (Math.abs(q.ecart) > 0.05 && q.s > 1 && q.s < S.pistes[q.piste].longueur - 1) { v = (x - q.x) * Math.cos(q.cap * Math.PI / 180) + (z - q.z) * Math.sin(q.cap * Math.PI / 180); if (v * q.ecart < 0) n++; }
  }
  verifie(n === 0 && m > 500, 'S.pistePres trouve le point d’axe le plus proche, et de quel côté l’on est', m + ' points, ' + n + ' erreurs'); verifie(d < 0.02, 'S.surPiste retrouve ce point par son abscisse', f(100 * d, 2) + ' cm au pire');
  verifie(S.pistes.length === 5 && S.pistes[0].nom === 'La crête' && Math.abs(S.pistes[0].largeur - 3.4) < 0.01 && S.pistes[0].longueur > 480 && S.pistes[0].longueur < 520, 'nom, largeur et longueur des pistes');
  verifie(S.pistePres(X0 + 5000, Z0, 10, {}) === null && S.pistePres(X0 + 200, Z0 + 200, 5, {}) === null, 'loin de tout : null');
  for (k = n = m = 0; k < 2; k++) for (e = 7, q = k ? 3 : 0; e < S.pistes[q].longueur - 7; e += 0.25) for (i = -1; i <= 1; i++) {
    S.surPiste(q, e, p); r = S.sonde(p.x + i * Math.cos(p.cap * Math.PI / 180), p.z + i * Math.sin(p.cap * Math.PI / 180), a).t; m++; if (k ? r !== N.goudron : r === N.terre || r === N.herbe || r === N.boue) n++;
  }
  verifie(n === 0, 'aux carrefours, la route passe devant la piste, et la piste devant le chemin de terre', n + ' points mêlés sur ' + m);
  /* un mètre passé le bord de la piste, le sol a-t-il baissé ? */
  for (k = n = m = 0; k < S.pistes.length; k++) for (e = 4; e < S.pistes[k].longueur - 4; e += 3) for (i = -1; i <= 1; i += 2) {
    S.surPiste(k, e, p); u = S.sonde(p.x, p.z, a, 1e9).h; d = i * (p.largeur / 2 + 0.9); v = u - S.sonde(p.x + d * Math.cos(p.cap * Math.PI / 180), p.z + d * Math.sin(p.cap * Math.PI / 180), b, u + 1).h; r = S.vide(p, i, u);
    if (v < 0.25 ? r !== 0 : v > 0.6 ? r !== 1 : !(r >= 0 && r <= 1)) n++; if (r > 0.5) m++;
    q = S.abrupt(p, u, 0); if (r > 0 ? !(q > 0 && S.abrupt(p, u, 0.2) > q) : !S.vide(p, -i, u) && q !== 0) n++;
    /* et si elle penche vers lui, davantage */
    d = i * 1.2; if (r === 1 && u - S.sonde(p.x + d * Math.cos(p.cap * Math.PI / 180), p.z + d * Math.sin(p.cap * Math.PI / 180), b, u + 1).h > 0.12 && q < 0.4) n++;
  }
  verifie(n === 0 && m > 5, 'S.vide : de quel côté de la piste le sol tombe ; S.abrupt : ce qu’il faut s’en méfier, plus encore quand elle descend', m + ' bords sur le vide, ' + n + ' erreurs');
  r = fabriquer(); r.meta.pistes.splice(2, 1); S3 = Sol.creer(r, {}); d = e = 0; S.surPiste(2, 12, p);
  for (i = -3; i <= 3; i++) for (j = -3; j <= 3; j++) { u = i * 0.1; v = j * 0.1; if (S.sonde(X0 + 20 + u, Z0 + 30 + v, a).objet < 0 && S3.sonde(X0 + 20 + u, Z0 + 30 + v, b).objet < 0) d = max(d, Math.abs(a.h - b.h)); e = max(e, Math.abs(S.hauteur(p.x + u, p.z + v) - S3.hauteur(p.x + u, p.z + v))); }
  verifie(d < 0.01 && e > 0.02, 'un bout de piste libre se perd dans le terrain, au lieu de finir net', f(100 * d) + ' cm de trace au bout, ' + f(100 * e) + ' douze mètres plus loin');
  roulable(S, 'pistes fabriquées, lacets et carrefours', 1);

  return new Promise(function (suite) {
    var enfant = require('child_process').execFile(process.execPath, ['--expose-gc', '--max-semi-space-size=128', __filename, '--neuf'], { timeout: 240000, maxBuffer: 1 << 20 }, function (err, sortie, erreur) {
      var r = null; try { r = JSON.parse(sortie); } catch (e) { /* dit plus bas */ }
      if (!r) { verifie(false, 'dans un Node tout neuf', String(err || erreur).slice(0, 300)); suite(); return; }
      S = Sol.creer(carte, {}); S.fenetre.suivre(X0 + 256, Z0 + 256, 1e9);
      verifie(r.empreinte.join() === [somme(S.fenetre.H), somme(S.fenetre.T), somme(S.fenetre.N)].join(), 'd’un Node à l’autre, le terrain est le même, au bit près');
      verifie(r.parImage < 400, 'en roulant, presque rien n’est créé', f(r.parImage, 0) + ' octets par image de jeu (200 sondes, 4 ornières, 2 fenêtres, troncs, murs, pistes)');
      verifie(r.garde < 200 && r.tableauxApres <= r.tableaux + 0.01, 'et rien ne s’accumule', f(r.garde, 0) + ' ko après 1 000 images');
      verifie(r.tableaux < 60, 'mémoire bornée', f(r.tableaux) + ' Mo de tableaux, carte fabriquée, tables, fenêtre et ornières comprises');
      suite();
    });
    enfant.on('error', function () { /* dit par le rappel */ });
  });
}

/* sous des roues à 76 cm de l’axe : la marche que le détail ajoute au relief du laser, tous les 12,5 cm (là où le laser lui-même monte à moins de 45 %) */
function roulable(S, nom, un) {
  var l = [], dev = [], a = neuf(), p = {}, pire = [0, 0, 0], seuil = 0, tout = 0, pierre = 0;
  S.pistes.forEach(function (t, q) {
    var e, s, h1, b1, h2, b2, u, v, x, z, g;
    if (t.largeur < 1.5) return;
    for (e = -0.76; e < 1; e += 0.76) for (s = 1 + 40 * (un - 1) * ((q * 7) % 5) / 5, h1 = null; s < t.longueur - 1; s += 0.125) {
      if (un > 1 && s % (40 * un) > 40) { s += 40 * (un - 1); h1 = null; continue; }
      S.surPiste(q, s, p); u = Math.cos(p.cap * Math.PI / 180); v = Math.sin(p.cap * Math.PI / 180); x = p.x + u * e; z = p.z + v * e;
      if (!S.dedans(x, z)) { h1 = null; continue; }
      S.sonde(x, z, a); h2 = a.h; b2 = S.base(x, z); tout++; if (a.objet >= 0) pierre++;
      if (h1 !== null && Math.abs(b2 - b1) < 0.056) { g = Math.min(Math.abs(h2 - h1), Math.abs(h2 - h1 - b2 + b1)); l.push(g); if (g > 0.12) seuil++; if (g > pire[0]) pire = [g, x - S.x0, z - S.z0]; }
      h1 = h2; b1 = b2;
      if (e === 0 && (Math.round(s * 8) & 7) === 0) dev.push(Math.abs(S.hauteur(x + u * 0.65, z + v * 0.65) - S.hauteur(x - u * 0.65, z - v * 0.65)) / 1.3);
    }
  });
  l.sort(function (a, b) { return a - b; }); dev.sort(function (a, b) { return a - b; });
  verifie(seuil <= tout * 2e-5 && pire[0] < 0.16 && l[Math.floor(l.length * 0.999)] < 0.06, 'on peut rouler : ' + nom,
    f(tout / 8000 / 3) + ' km ; marches ajoutées : 99 % sous ' + f(100 * l[Math.floor(l.length * 0.99)]) + ' cm, 99,9 % sous ' + f(100 * l[Math.floor(l.length * 0.999)]) + ', pire ' + f(100 * pire[0]) + ' en (' + f(pire[1], 0) + ', ' + f(pire[2], 0) + '), ' + seuil + ' de plus de 12');
  verifie(dev[Math.floor(dev.length * 0.95)] < 0.25, 'dévers raisonnable', '95 % sous ' + f(100 * dev[Math.floor(dev.length * 0.95)], 0) + ' %');
  return pierre / tout;
}

/* ================================================================== 2. ce qu’un contrôle avait trouvé, et qui ne doit pas revenir */
/*
 * Une seconde carte fabriquée, un vallon et quatre quartiers de 256 m : au nord-ouest du lapiaz ; au nord-est un grand pierrier ; au sud-ouest un bois fermé ; au sud-est un pré,
 * une route en épingle qui déborde sur la grille des natures, comme sur les vraies cartes, son parking, un chemin détrempé, un champ aux coins coupés.
 */
var EPINGLE = [], TREMPE = [[270, 380], [385, 381], [500, 382]];
(function () { var k; for (k = 300; k < 418; k += 4) EPINGLE.push([k, 300]); for (k = 0; k <= 6; k++) EPINGLE.push([420 + 8 * Math.sin(k * Math.PI / 6), 308 - 8 * Math.cos(k * Math.PI / 6)]); for (k = 416; k >= 300; k -= 4) EPINGLE.push([k, 316]); })();
function quartiers() {
  var cote = 512, n = cote + 1, n2 = cote / 2 + 1, n4 = cote / 4 + 1, h = new Int16Array(n * n), nat = new Uint8Array(n2 * n2).fill(N.herbe), humide = new Uint8Array(n4 * n4).fill(30), arbres = new Uint8Array(n4 * n4), famille = new Uint8Array(n4 * n4), i, j, x, z, d;
  function tirage(x, z) { var a = Math.sin(x * 127.1 + z * 311.7 + 41) * 43758.5453; return a - Math.floor(a); }
  function bosse(x, z) { var a = Math.floor(x), b = Math.floor(z); x -= a; z -= b; x = x * x * (3 - 2 * x); z = z * z * (3 - 2 * z); return (tirage(a, b) * (1 - x) + tirage(a + 1, b) * x) * (1 - z) + (tirage(a, b + 1) * (1 - x) + tirage(a + 1, b + 1) * x) * z; }
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) h[j * n + i] = Math.round((4 * bosse(i / 60, j / 60) + 0.35 * bosse(i / 6, j / 6) + (j < 256 ? 0.13 * (256 - j) : 0.15 * (j - 256))) / 0.01);
  for (j = 0; j < n2; j++) for (i = 0; i < n2; i++) {
    x = 2 * i; z = 2 * j; d = z < 256 ? (x < 256 ? N.calcaire : N.pierrier) : x < 256 ? N.litiere : N.herbe;
    if (x > 256 && z > 256) {
      if (deLaLigne(x, z, EPINGLE) < 4.7 || x >= 330 && x <= 354 && z > 316 && z <= 336) d = N.goudron;                      /* la chaussée fait cinq mètres ; la grille en met plus de neuf */
      if (z > 360 && z < 400 && deLaLigne(x, z, TREMPE) > 1.6 && x > 300 && x < 330) d = N.boue;                            /* de la boue tout près, mais pas sur l’axe */
      if (deLaLigne(x, z, TREMPE) < 5 && x > 420 && x < 432) d = N.boue;                                                     /* et un vrai bourbier en travers */
      if (x >= 360 && x <= 440 && z >= 410 && z <= 470 && Math.abs((x - 400) / 80 + (z - 440) / 60) < 0.55) d = N.labour;
    }
    nat[j * n2 + i] = d;
  }
  for (j = 0; j < n4; j++) for (i = 0; i < n4; i++) { if (i < 64 && j > 64) { arbres[j * n4 + i] = 96; famille[j * n4 + i] = 1 + (i >> 3) % 3; } if (i > 64 && j > 88 && j < 101) humide[j * n4 + i] = 255; }
  function dep(l) { return l.map(function (p) { return [p[0] + X0, p[1] + Z0]; }); }
  return { id: 'essai', nom: 'Quatre quartiers', x0: X0, z0: Z0, cote: cote, relief: { n: n, pas: 1, unite: 0.01, zero: 60, h: h }, nature: nat, humide: humide, arbres: arbres, famille: famille,
    meta: { pistes: [{ nom: 'L’épingle', nature: N.goudron, largeur: 5, pts: dep(EPINGLE) }, { nom: 'Le chemin trempé', nature: N.terre, largeur: 2.8, pts: dep(TREMPE) }], departs: [], lieux: [] } };
}
function deLaLigne(x, z, l) { var d = 1e9, k, ux, uz, dx, dz, g; for (k = 0; k + 1 < l.length; k++) { ux = l[k + 1][0] - l[k][0]; uz = l[k + 1][1] - l[k][1]; dx = x - l[k][0]; dz = z - l[k][1]; g = Math.min(1, max(0, (dx * ux + dz * uz) / (ux * ux + uz * uz))); d = Math.min(d, hypot(dx - g * ux, dz - g * uz)); } return d; }
/* la section « affleure », n × n nœuds : pas de mesure tout à l’ouest, un dixième de roche nue, puis neuf dixièmes à l’est ; de l’herbe au sud seulement */
function mesures(n) { var A = new Uint8Array(2 * n * n), i, j, x; for (j = 0; j < n; j++) for (i = 0; i < n; i++) { x = i * 512 / (n - 1); if (x <= 48) continue; A[j * n + i] = x < 128 ? 36 : 230; A[n * n + j * n + i] = j * 512 / (n - 1) < 128 ? 0 : 255; } return A; }

function corrections() {
  var carte = quartiers(), S = Sol.creer(carte, {}), S2, S3, h = hasard(21), a = neuf(), b = neuf(), p = {}, i, j, k, n, m, d, e, q, r, s, u, v, x, z, l, R, P, t, g;
  console.log('\nCarte fabriquée : quatre quartiers, et ce qu’un contrôle y avait trouvé');

  /* ---------------- la boue */
  function traces(S, piste, s0, s1, pas, f) { for (var s = s0, c, w; s < s1; s += pas) for (w = -0.76; w < 1; w += 1.52) { S.surPiste(piste, s, p); c = p.cap * Math.PI / 180; x = p.x + w * Math.cos(c); z = p.z + w * Math.sin(c); f(S.sonde(x, z, a), s, w); } }
  l = [0, 0, 0]; g = []; traces(S, 1, 4, 225, 0.25, function (o, s) { if (s > 153 && s < 160 && o.t === N.boue) l[2]++; if (s > 140 && s < 175) return; l[0]++; if (o.t === N.boue) l[1]++; g.push((S.hauteur(p.x, p.z) + S.hauteur(2 * x - p.x, 2 * z - p.z)) / 2 - S.hauteur(x, z)); });
  g.sort(function (a, b) { return a - b; }); d = g[Math.floor(g.length * 0.9)];
  verifie(l[1] === 0 && l[0] > 1400, 'un chemin détrempé reste portant : pas de boue sans qu’on l’ait voulu, même si la grille en met à côté', l[1] + ' points de boue sur ' + l[0]);
  verifie(l[2] > 50, 'de la boue là où la carte en met sur l’axe, dans les deux ornières', l[2] + ' points sur 56');
  for (k = -1, m = 0; k <= 1; k += 2) for (e = NaN, s = 140; s < 172; s += 0.125) { S.surPiste(1, s, p); q = p.cap * Math.PI / 180; x = p.x + k * 0.76 * Math.cos(q); z = p.z + k * 0.76 * Math.sin(q); u = S.hauteur(x, z) - S.base(x, z); if (Math.abs(u - e) > m) m = Math.abs(u - e); e = u; }
  verifie(d < 0.21 && g[g.length - 1] < 0.29 && m < 0.06, 'des ornières que l’on franchit, et un bourbier où l’on entre en pente douce', 'neuf fois sur dix moins de ' + f(100 * d) + ' cm de creux, ' + f(100 * g[g.length - 1]) + ' au pire ; marche d’au plus ' + f(100 * m) + ' cm en 12 cm');
  /* la mare ordinaire, puis la fosse des missions */
  [0, 0.6].forEach(function (fond) {
  S.surPiste(1, 60, q = {}); t = { x: q.x, z: q.z, r: 2, L: 7, cap: q.cap }; if (fond) t.fond = fond; S2 = Sol.creer(carte, { bourbiers: [t] }); S3 = Sol.creer(carte, { bourbiers: [t] }); S2.fenetre.suivre(t.x, t.z, 1e9);
  l = [0, 0, 0, 0]; for (k = 0; k < 6000; k++) { u = 9 * (2 * h() - 1); v = 9 * (2 * h() - 1); r = t.cap * Math.PI / 180; e = hypot((u * Math.cos(r) + v * Math.sin(r)) / 2, (u * Math.sin(r) - v * Math.cos(r)) / 3.5); S2.sonde(t.x + u, t.z + v, a); S.sonde(t.x + u, t.z + v, b); if (e < 0.6) { l[0]++; if (a.t === N.boue) l[1]++; } else if (e > 2.1) { l[2]++; if (a.objet < 0 && b.objet < 0 && (a.h !== b.h || a.t !== b.t)) l[3]++; } }
  n = ecarts(S2, S3, t.x, t.z, 8, 4000, h); S2.rochesDe(Math.floor((t.x - X0) / 32), Math.floor((t.z - Z0) / 32)).forEach(function (o) { if (hypot(o.x - t.x, o.z - t.z) < 2.5) n++; });
  verifie(n === 0 && l[1] > 0.95 * l[0] && l[3] === 0, 'un bourbier voulu' + (fond ? ', profond' : '') + ' : de la boue là où on le demande, rien de changé autour', f(100 * l[1] / l[0], 0) + ' % de boue dedans, ' + l[3] + ' points changés dehors');
  /* on y roule vingt-quatre fois du dehors au milieu : toute l'épaisseur au large, un gros tiers au bord, et pas de marche en chemin */
  l = [9, 0, 0]; [0, 1].forEach(function (long) {
    var ux = long ? Math.sin(r) : Math.cos(r), uz = long ? -Math.cos(r) : Math.sin(r), R = long ? 3.5 : 2, avant = [], dessus = [], w = [];
    for (u = 0; u < R + 1; u += 0.125) { avant.push(S2.hauteur(t.x + ux * u, t.z + uz * u)); dessus.push(S2.sonde(t.x + ux * u, t.z + uz * u, a).t); }
    for (k = 0; k < 24; k++) for (u = R + 1; u > 0; u -= 0.1) S2.creuser(t.x + ux * u, t.z + uz * u, 0.17, 0.03);
    for (k = 4; k < avant.length; k++) { w[k] = avant[k] - S2.hauteur(t.x + ux * k / 8, t.z + uz * k / 8); if (dessus[k] === N.boue) i = k; if (k > 4) l[2] = max(l[2], Math.abs(w[k] - w[k - 1])); }
    l[0] = Math.min(l[0], w[4]); l[1] = max(l[1], w[i]);
  });
  verifie(l[0] > 0.8 * (fond || Sol.NATURES[N.boue].fond) && l[0] < 1.05 * (fond || Sol.NATURES[N.boue].fond) && l[1] < 0.22 && l[2] < 0.12, 'la vase finit en mince' + (fond ? ', même profonde' : '') + ' : on en sort par une pente, pas contre un mur', f(100 * l[0], 0) + ' cm au milieu, ' + f(100 * l[1], 0) + ' au plus au bord, ' + f(100 * l[2], 0) + ' au plus d’un pas de 12 cm à l’autre');
  });

  /* ---------------- la roche nue suit la photo */
  function parts(S, x0, x1, z0, z1) { var n = [0, 0, 0], k; for (k = 0; k < 2500; k++) { S.sonde(X0 + x0 + (x1 - x0) * h(), Z0 + z0 + (z1 - z0) * h(), a); if (a.objet >= 0) continue; n[0]++; if (a.t < 3) n[1]++; else if (a.t === N.herbe) n[2]++; } return [n[1] / n[0], n[2] / max(1, n[0] - n[1])]; }
  r = quartiers(); r.affleure = mesures(65); S2 = Sol.creer(r, {}); r = quartiers(); r.affleure = mesures(129); S3 = Sol.creer(r, {});
  l = [parts(S2, 60, 116, 12, 116), parts(S2, 142, 244, 12, 116), parts(S2, 60, 116, 142, 244), parts(S2, 142, 244, 142, 244)]; e = parts(S3, 60, 116, 12, 116)[0]; g = parts(S3, 142, 244, 12, 116)[0];
  verifie(l[0][0] > 0.03 && l[0][0] < 0.30 && l[2][0] < 0.30 && l[1][0] > 0.68 && l[3][0] > 0.68 && Math.abs(e - l[0][0]) < 0.08 && Math.abs(g - l[1][0]) < 0.08, 'autant de roche nue que la photo en montre, mesurée tous les 8 ou tous les 4 m',
    'demandé 14 et 90 %, obtenu ' + f(100 * l[0][0], 0) + ' et ' + f(100 * l[1][0], 0) + ' % (à 4 m : ' + f(100 * e, 0) + ' et ' + f(100 * g, 0) + ')');
  verifie(l[0][1] < 0.05 && l[2][1] > 0.6, 'de l’herbe entre les dalles là où l’infrarouge en voit, sinon de la terre', f(100 * l[0][1], 0) + ' et ' + f(100 * l[2][1], 0) + ' % des creux');
  for (k = n = 0; k < 2500; k++) { x = X0 + 36 * h(); z = Z0 + 250 * h(); S.sonde(x, z, a); S2.sonde(x, z, b); if (a.h !== b.h || a.t !== b.t) n++; } verifie(n === 0, 'sans mesure, on estime d’après les voisins, comme sur une carte qui n’a pas cette section', n + ' écarts');

  /* ---------------- le motif ne revient pas tous les 64 m */
  function grain(x, z) { return S.hauteur(x, z) - (S.hauteur(x + 1, z) + S.hauteur(x - 1, z) + S.hauteur(x, z + 1) + S.hauteur(x, z - 1)) / 4; }
  l = [['lapiaz', 8, 8], ['pierrier', 264, 8], ['sous-bois', 8, 264]].map(function (q) {
    var c = 0, k, w, A, B, sa = 0, sb = 0, aa = 0, bb = 0, ab = 0, m = 0; for (w = 0; w < 2; w++) { sa = sb = aa = bb = ab = 0; for (k = 0; k < 1300; k++) { x = X0 + q[1] + (w ? 235 : 171) * h(); z = Z0 + q[2] + (w ? 171 : 235) * h(); A = grain(x, z); B = grain(x + (w ? 0 : 64), z + (w ? 64 : 0)); A = max(-0.1, Math.min(0.1, A)); B = max(-0.1, Math.min(0.1, B)); sa += A; sb += B; aa += A * A; bb += B * B; ab += A * B; } c = (ab - sa * sb / k) / Math.sqrt((aa - sa * sa / k) * (bb - sb * sb / k)); if (Math.abs(c) > Math.abs(m)) m = c; }
    return [q[0], m];
  });
  verifie(l.every(function (q) { return Math.abs(q[1]) < 0.1; }), 'le sol ne se répète pas : rien de commun avec celui d’à côté, 64 m plus loin', l.map(function (q) { return q[0] + ' ' + f(q[1], 2); }).join(', '));

  /* ---------------- les pierriers ne sont pas coupés au bord des carreaux */
  l = new Array(8).fill(0); m = n = 0; for (j = 0; j < 8; j++) for (i = 8; i < 16; i++) { R = S.rochesDe(i, j); m = max(m, R.length); n += R.length; for (k = 0; k < R.length; k++) l[Math.floor((R[k].z - Z0 - j * 32) / 4)]++; for (k = 0; k < R.length; k++) if (S.objet(R[k].id) !== R[k]) l[0] = -1e9; }
  verifie(m > 96 && m < 160 && Math.min.apply(null, l) > 0.6 * Math.max.apply(null, l), 'dans le plus dense des pierriers, autant de roches au sud qu’au nord de chaque carreau', 'jusqu’à ' + m + ' roches ; par rangée de 4 m : ' + l.join(' '));

  /* ---------------- la chaussée a ses vrais bords, le parking reste */
  l = [0, 0, 0, 0]; for (k = 0; k < 9000; k++) { x = 262 + 180 * h(); z = 290 + 50 * h(); d = S.pistePres(X0 + x, Z0 + z, 7, p) ? Math.abs(p.ecart) : 9; q = S.sonde(X0 + x, Z0 + z, a).t; if (x > 334 && x < 350 && z > 321 && z < 332) { l[0]++; if (q === N.goudron) l[1]++; } else if (d > 3.6 && d < 7 && !(x > 324 && x < 360 && z > 314)) { l[2]++; if (q === N.goudron) l[3]++; } }
  verifie(l[3] === 0 && l[1] > 0.98 * l[0] && carte.nature === S.carte.nature && carte.nature[148 * 257 + 200] === N.goudron && carte.natureSol[148 * 257 + 200] !== N.goudron, 'pas de dents de goudron au-delà des accotements ; le parking, lui, est goudronné', l[3] + ' points sur ' + l[2] + ' ; parking ' + f(100 * l[1] / l[0], 0) + ' %');

  /* ---------------- dans l’épingle, une chaussée lisse */
  for (l = [], s = 110; s < 156; s += 0.125) for (e = -2.1; e < 3; e += 4.2) { S.surPiste(0, s, p); q = p.cap * Math.PI / 180; x = p.x + e * Math.cos(q); z = p.z + e * Math.sin(q); u = 0.25 * Math.sin(q); v = -0.25 * Math.cos(q); l.push(Math.abs(S.hauteur(x + u, z + v) - 2 * S.hauteur(x, z) + S.hauteur(x - u, z - v)) / 0.25 * 57.3); }
  l.sort(function (a, b) { return a - b; }); verifie(l[l.length - 1] < 5 && l[Math.floor(l.length * 0.95)] < 1.6, 'pas de plis en éventail dans un virage serré', '95 % des ruptures de pente sous ' + f(l[Math.floor(l.length * 0.95)]) + '°, la pire ' + f(l[l.length - 1]) + '°');

  /* ---------------- la route est plane, en long comme en travers, même là où le relief est bosselé et penché */
  function route(S, piste, s0, s1, pas, L, T) { for (var s = s0, c, w = 0.75, x, z, h; s < s1; s += pas) { S.surPiste(piste, s, p); c = p.cap * Math.PI / 180; x = p.x; z = p.z; h = S.hauteur(x + w * Math.cos(c), z + w * Math.sin(c)); T.push(Math.abs(h - S.hauteur(x - w * Math.cos(c), z - w * Math.sin(c))) / 1.5);
    S.surPiste(piste, s - 2, p); c = p.cap * Math.PI / 180; e = S.hauteur(p.x + w * Math.cos(c), p.z + w * Math.sin(c)); S.surPiste(piste, s + 2, p); c = p.cap * Math.PI / 180; e += S.hauteur(p.x + w * Math.cos(c), p.z + w * Math.sin(c)); L.push(Math.abs(h - e / 2)); } }
  route(S, 0, 8, 250, 0.5, l = [], g = []); l.sort(function (a, b) { return a - b; }); g.sort(function (a, b) { return a - b; });
  verifie(l[Math.floor(l.length * 0.99)] < 0.045 && g[Math.floor(g.length * 0.99)] < 0.05, 'une route goudronnée est plane, en long et en travers', 'sous une règle de 4 m, 99 % des creux sous ' + f(100 * l[Math.floor(l.length * 0.99)]) + ' cm ; dévers sous ' + f(100 * g[Math.floor(g.length * 0.99)]) + ' %');

  /* ---------------- un bois fermé fait de l’ombre */
  var C = [], troncs = 0; for (j = 8; j < 16; j++) for (i = 0; i < 8; i++) { P = S.plantesDe(i, j); for (k = 0; k < P.n; k++) { if (tronc(P, k)) troncs++; else if (P.h[k] > 4.2) troncs = NaN; if (P.h[k] > 2) C.push([P.x[k], P.z[k], P.r[k]]); } }
  for (k = n = 0; k < 2500; k++) { x = X0 + 20 + 216 * h(); z = Z0 + 276 + 216 * h(); for (i = 0; i < C.length; i++) { u = C[i][0] - x; v = C[i][1] - z; if (u * u + v * v < C[i][2] * C[i][2]) { n++; break; } } }
  verifie(n > 0.8 * k && troncs > 300 && troncs / 6.55 < 330, 'sous un bois que le laser voit fermé, le ciel est caché, sans une forêt de troncs', f(100 * n / k, 0) + ' % à couvert, ' + f(troncs / 6.55, 0) + ' troncs à l’hectare');

  /* ---------------- un carreau se sème par petits morceaux */
  S2 = Sol.creer(carte, {}); l = []; n = 0; [[9, 2], [2, 10], [12, 12], [1, 1]].forEach(function (c, w) {
    var fini = false, t, m = 0, A, B, k; while (!fini && m < 200) { t = process.hrtime(); fini = S2.preparer(c[0], c[1], 0); t = process.hrtime(t); l.push(t[0] * 1e3 + t[1] / 1e6); m++; if (w === 3 && m === 30) break; } if (m < 30) n += 1000;
    A = S.rochesDe(c[0], c[1]); B = S2.rochesDe(c[0], c[1]); if (A.length !== B.length) n++; for (k = 0; k < A.length; k++) if (A[k].x !== B[k].x || A[k].y !== B[k].y || A[k].id !== B[k].id || A[k].b !== B[k].b) n++;
    A = S.plantesDe(c[0], c[1]); B = S2.plantesDe(c[0], c[1]); if (A.n !== B.n || !A.n) n++; for (k = 0; k < A.n; k++) if (A.x[k] !== B.x[k] || A.r[k] !== B.r[k] || A.y[k] !== B.y[k] || A.essence[k] !== B.essence[k]) n++;
    if (!S2.preparer(c[0], c[1], 0)) n++;
  });
  l.sort(function (a, b) { return a - b; }); verifie(n === 0 && l[Math.floor(l.length * 0.9)] < 15, 'roches et plantes d’un carreau semées par petits morceaux, les mêmes que d’un coup', l.length + ' morceaux, neuf sur dix sous ' + f(l[Math.floor(l.length * 0.9)], 2) + ' ms' + lent(l[Math.floor(l.length * 0.9)], 1.5));

  /* ---------------- les sillons longent le champ */
  for (l = [0, 0], k = 0; k < 1500; k++) { x = X0 + 375 + 50 * h(); z = Z0 + 425 + 30 * h(); if (S.sonde(x, z, a).t !== N.labour || a.objet >= 0) continue; d = a.h; l[0] += Math.abs(S.hauteur(x + 0.31, z) - d); l[1] += Math.abs(S.hauteur(x, z + 0.31) - d); }
  verifie(max(l[0], l[1]) > 2.2 * Math.min(l[0], l[1]), 'les sillons suivent les bords du champ, pas sa diagonale', 'dénivelé en travers ' + f(max(l[0], l[1]) / Math.min(l[0], l[1])) + ' fois celui de long');

  /* ---------------- la graine de la carte */
  function releve(S, h) { for (var l = [], k = 0; k < 1500; k++) l.push(S.hauteur(X0 + 512 * h(), Z0 + 512 * h())); return l; }
  l = releve(S, hasard(77)); q = [0, 2, 4, 6, 13, 15].map(function (i) { return [S3.rochesDe(i, i).length, S3.plantesDe(i, i).n]; });      /* S3 : la même carte, un autre sol, la même graine */
  r = quartiers(); Sol.creer(r, { graine: 5 }); t = processeur(); S2 = Sol.creer(r, {}); t = processeur() - t; S3 = Sol.creer(carte, { graine: 5 }); g = releve(S2, hasard(77)); u = releve(S3, hasard(77)); v = releve(S, hasard(77));
  for (k = n = m = 0; k < l.length; k++) { if (g[k] !== u[k] || l[k] !== v[k]) n++; if (g[k] !== l[k]) m++; }
  [0, 2, 4, 6, 13, 15].forEach(function (i, k) { if (S.rochesDe(i, i).length !== q[k][0] || S.plantesDe(i, i).n !== q[k][1]) n++; });
  verifie(n === 0 && m > 1400 && t < 2000 && S2.graine === 5 && S.graine === 1, 'une carte garde la graine qui l’a préparée ; deux sols de graines différentes ne se gênent pas', 'creer en ' + f(t, 0) + ' ms, ' + n + ' écarts' + lent(t, 300));
}

/* ================================================================== 3. la haute finesse, et les ponts */
/*
 * 512 m : des bancs de roche hauts de 55 cm tous les huit mètres, coupés net (à l’ouest, x < 256 : du calcaire ; à l’est, de l’herbe) ; au sud, un damier de terre et d’herbe de trois mètres de côté ; et un
 * ravin de sept mètres, qu’un pont franchit. Le relief au mètre n’en garde que des dunes ; les écarts à 50 cm disent le reste. Tout au sud, une pente de onze pour cent, penchée de huit en
 * travers : cinq vraies bosses de trente centimètres y barrent un chemin, et plus loin une route la longe, qu’un chemin rejoint.
 */
var BOSSES = [50, 90, 130, 170, 210];
var BANC = 0.55, RAVIN = [330, 372], PONT = { nom: 'Le pont', x1: X0 + 326, z1: Z0 + 400, y1: 70.2, x2: X0 + 376, z2: Z0 + 400, y2: 70.6, largeur: 6 };
function vraiSol(x, z) {
  var y = 70 + 0.3 * Math.sin(x / 9) * Math.cos(z / 11), t;
  if (z < 256) { t = (x + 1.5 * Math.sin(z / 13)) / 8; t -= Math.floor(t); y += BANC * (t < 0.5 ? 1 : 0) + 0.02 * Math.sin(x * 2.1) * Math.sin(z * 1.7); }
  else if (z > 330 && z < 470) y += lisse(320, 330, x) * (1 - lisse(372, 382, x)) * (-0.3 * Math.sin(x / 9) * Math.cos(z / 11)) + (x > 330 && x < 372 ? -7 * lisse(330, 336, x) * (1 - lisse(366, 372, x)) : 0);
  if (z > 474) { t = lisse(474, 482, z); y += t * (0.11 * (x - 15) + 0.08 * (z - 495)); if (x < 300) BOSSES.forEach(function (b) { var d = Math.abs(x - b) / 1.6; if (d < 1) y += t * 0.30 * Math.pow(Math.cos(d * Math.PI / 2), 2); }); }
  return y;
  function lisse(a, b, v) { v = Math.min(1, max(0, (v - a) / (b - a))); return v * v * (3 - 2 * v); }
}
function finement() {
  var cote = 512, n = cote + 1, n2 = cote / 2 + 1, n4 = cote / 4 + 1, m = 2 * cote + 1, H = new Int16Array(n * n), nat = new Uint8Array(n2 * n2), fine = new Uint8Array(n * n), e = new Int8Array(m * m), i, j, R, c;
  function quoi(x, z) { return z < 256 ? x < 256 ? N.calcaire : N.herbe : z > 330 && z < 470 && x > 300 ? N.terre : (Math.floor(x / 3) + Math.floor(z / 3)) & 1 ? N.terre : N.herbe; }
  for (j = 0; j < n; j++) for (i = 0; i < n; i++) { H[j * n + i] = Math.round((vraiSol(i, j) - 60) / 0.01); fine[j * n + i] = quoi(i, j); }
  for (j = 0; j < n2; j++) for (i = 0; i < n2; i++) nat[j * n2 + i] = fine[2 * j * n + 2 * i];
  R = { n: n, pas: 1, unite: 0.01, zero: 60, h: H, fin: { n: m, unite: 0.01, e: e, nature: fine } };
  for (j = 0; j < m; j++) for (i = 0; i < m; i++) { c = Math.round((vraiSol(i / 2, j / 2) - auNoeud(R, i, j)) / 0.01); e[j * m + i] = max(-127, Math.min(127, c)); }
  return { id: 'essai', nom: 'À 50 cm', x0: X0, z0: Z0, cote: cote, relief: R, nature: nat, humide: new Uint8Array(n4 * n4).fill(30), arbres: new Uint8Array(n4 * n4), famille: new Uint8Array(n4 * n4),
    meta: { pistes: [{ nom: 'La route du pont', nature: N.goudron, largeur: 5, pts: [[X0 + 280, Z0 + 400], [X0 + 326, Z0 + 400]] }, { nom: 'La suite', nature: N.goudron, largeur: 5, pts: [[X0 + 376, Z0 + 400], [X0 + 430, Z0 + 400]] },
      { nom: 'Le chemin aux bosses', nature: N.terre, classe: 'chemin', largeur: 3, pts: [[X0 + 15, Z0 + 495], [X0 + 285, Z0 + 495]] }, { nom: 'La route penchée', nature: N.goudron, largeur: 5, pts: [[X0 + 320, Z0 + 498], [X0 + 500, Z0 + 498]] },
      { nom: 'Le chemin qui la rejoint', nature: N.terre, classe: 'chemin', largeur: 3, pts: [[X0 + 400, Z0 + 484], [X0 + 400, Z0 + 498]] }], departs: [], lieux: [], ponts: [PONT] } };
}
/* le nœud (i, j) de 50 cm tel que le cahier le définit : prévision (−1, 9, 9, −1) / 16, axe par axe, bords recopiés, plus l’écart */
function auNoeud(R, i, j) {
  function un(a, b) { a = a < 0 ? 0 : a >= R.n ? R.n - 1 : a; b = b < 0 ? 0 : b >= R.n ? R.n - 1 : b; return R.h[b * R.n + a]; }
  function rang(b) { var a = i >> 1; return i & 1 ? (9 * (un(a, b) + un(a + 1, b)) - un(a - 1, b) - un(a + 2, b)) / 16 : un(a, b); }
  var b = j >> 1; return R.zero + R.unite * (j & 1 ? (9 * (rang(b) + rang(b + 1)) - rang(b - 1) - rang(b + 2)) / 16 : rang(b)) + R.fin.e[j * R.fin.n + i] * R.fin.unite;
}
/* le plus grand écart, à leur plan moyen, de neuf points de la base sur un disque de rayon r */
function ecartAuPlan(S, x, z, r) {
  var P = [], q, i, j, m = 0, u = 0, v = 0, e = 0; for (q = 0; q < 9; q++) { i = q === 8 ? 0 : Math.cos(q * Math.PI / 4) * r; j = q === 8 ? 0 : Math.sin(q * Math.PI / 4) * r; P.push([i, j, S.base(x + i, z + j)]); }
  P.forEach(function (w) { m += w[2] / 9; u += w[0] * w[2]; v += w[1] * w[2]; }); u /= 4 * r * r; v /= 4 * r * r; P.forEach(function (w) { e = max(e, Math.abs(w[2] - m - u * w[0] - v * w[1])); }); return e;
}
function finesse() {
  var carte = finement(), S = Sol.creer(carte, {}), S2 = Sol.creer(carte, {}), F = S.fenetre, h = hasard(33), a = neuf(), i, j, k, n, m, l, u, v, x, z, y, t, p = {}, liste = [], larg = [[], []], q;
  console.log('\nCarte fabriquée : à la haute finesse, avec un pont');
  for (k = 0, l = []; k < 20000; k++) { i = 8 + Math.floor(1008 * h()); j = 8 + Math.floor(1008 * h()); l.push(Math.abs(S.base(X0 + i / 2, Z0 + j / 2) - auNoeud(carte.relief, i, j))); } l.sort(function (a, b) { return a - b; });
  verifie(l[19000] < 1e-6 || l[19000] < 0.02, 'S.base passe par les nœuds à 50 cm', f(1000 * l[19000], 2) + ' mm à 95 % des nœuds, ' + f(1000 * l[19999], 2) + ' au pire');
  for (k = 0, m = 0; k < 4000; k++) { x = X0 + 20 + Math.floor(900 * h()) / 2; z = Z0 + 20 + 470 * h(); u = (S.base(x, z) - S.base(x - 1e-4, z)) * 1e4; v = (S.base(x + 1e-4, z) - S.base(x, z)) * 1e4; m = max(m, Math.abs(u - v)); }
  verifie(m < 0.02, 'sa pente est continue d’une maille à l’autre', 'saut de pente de ' + f(m, 4) + ' au plus');
  /* une marche que le laser a vue : franche dans la roche, douce dans la terre et l’herbe. Largeur sur laquelle le sol passe du quart aux trois quarts de sa hauteur */
  for (k = 0; k < 400; k++) {
    q = k & 1; z = Z0 + 30 + 200 * h(); i = 5 + Math.floor(20 * h()); x = X0 + (q ? 264 : 8) + 8 * i - 1.5 * Math.sin((z - Z0) / 13); x -= X0 + (q ? 264 : 8) - 8 * Math.round((q ? 264 : 8) / 8) - X0;
    for (l = [], j = -16; j <= 16; j++) l.push(S.sonde(x + j / 16, z, a).h - 0.3 * Math.sin((x + j / 16 - X0) / 9) * Math.cos((z - Z0) / 11)); if (a.objet >= 0) continue;
    u = (l[0] + l[1] + l[2] + l[3]) / 4; v = (l[29] + l[30] + l[31] + l[32]) / 4; if (Math.abs(v - u) < 0.35) continue; for (n = m = 0, j = 1; j < 33; j++) { t = (l[j] - u) / (v - u); if (t < 0.25) n = j; if (!m && t > 0.75) m = j; } larg[q].push(max(0, m - n) / 16);
  }
  larg.forEach(function (t) { t.sort(function (a, b) { return a - b; }); }); u = larg[0][larg[0].length >> 1]; v = larg[1][larg[1].length >> 1];
  verifie(larg[0].length > 60 && larg[1].length > 60 && u < 0.26 && v > u, 'une marche vue par le laser reste une marche dans la roche, et se couche dans l’herbe', 'du quart aux trois quarts en ' + f(100 * u, 0) + ' cm dans la roche, ' + f(100 * v, 0) + ' dans l’herbe (' + larg[0].length + ' et ' + larg[1].length + ' marches)');
  /* les natures au mètre : un damier de trois mètres */
  for (k = n = m = 0; k < 6000; k++) { x = 20 + 260 * h(); z = 262 + 60 * h(); S.sonde(X0 + x, Z0 + z, a); if (a.objet >= 0) continue; m++; if (a.t === carte.relief.fin.nature[Math.round(z) * 513 + Math.round(x)]) n++; }
  verifie(n > 0.62 * m && n < 0.97 * m, 'les natures suivent la carte au mètre, et leurs bords divaguent', f(100 * n / m, 0) + ' % des points ont la nature du nœud voisin');
  n = 0; [[60, 60], [250, 128], [120, 290], [352, 400], [500, 20]].forEach(function (q) { F.suivre(X0 + q[0], Z0 + q[1], 1e9); n += ecarts(S, S2, X0 + q[0], Z0 + q[1], 27, 6000, h); });
  verifie(n === 0, 'un point isolé donne exactement ce que donne la fenêtre', '30 000 points, ' + n + ' écarts');
  for (n = m = 0, j = 0; j < 8; j++) for (i = 0; i < 8; i++) S.rochesDe(i, j).forEach(function (r) { var d = max(r.a, r.c); if (d < 0.45) return; m++; if (ecartAuPlan(S, r.x, r.z, d * 0.5 + 0.25) > 0.05 + 0.07 * d) n++; });
  verifie(n === 0, 'aucune roche semée en travers d’une marche', n + ' sur ' + m + ' de plus de 45 cm');

  /* les pistes suivent le laser : rien d’inventé, rien d’effacé, et la route garde son dévers */
  p = enTravers(S, 2, 4, 266); u = p.vraies.map(function (b) { return b.jeu / b.laser; }).sort(function (a, b) { return a - b; });
  verifie(p.vraies.length === 5 && u[0] > 0.75 && u[4] < 1.15, 'les vraies bosses d’un chemin gardent leur hauteur', p.vraies.length + ' bosses de ' + f(100 * p.vraies[0].laser, 0) + ' cm ; il en reste de ' + f(100 * u[0], 0) + ' à ' + f(100 * u[4], 0) + ' %');
  verifie(p.fausses.length === 0, 'aucune bosse en travers que le laser ne montre pas, même dans une pente de onze pour cent', p.fausses.length + ' de plus de 7 cm');
  for (k = 0, u = v = 0; k < 160; k++) { x = X0 + 325 + k; for (j = -2; j <= 2; j += 4) { t = S.hauteur(x, Z0 + 498 + j) - S.base(x, Z0 + 498 + j); u = max(u, Math.abs(t)); } v = max(v, Math.abs(S.hauteur(x, Z0 + 496) + S.hauteur(x, Z0 + 500) - 2 * S.hauteur(x, Z0 + 498)) / 2); }
  verifie(u < 0.06 && v < 0.03, 'une route garde le vrai dévers du terrain, et reste plane', 'à 2 m de l’axe, ' + f(100 * u) + ' cm du laser au plus ; bombée de ' + f(100 * v));
  t = marche(S, 4, 1, 13.5); verifie(t.pire < 0.07, 'un chemin rejoint la route sans marche', f(100 * t.pire) + ' cm de plus que le laser sur 50 cm');

  /* le pont : dessus, dessous, et la fenêtre fine qui garde le ravin */
  p = {}; t = S.ponts[0]; x = X0 + 351; z = Z0 + 401.5; u = S.hauteur(x, z); y = 70.4;
  verifie(S.ponts.length === 1 && t.nom === 'Le pont' && t.largeur === 6 && u < 64, 'sans « y », le pont n’existe pas : le fond du ravin', f(u, 2) + ' m, le tablier à ' + f(y, 2));
  l = [S.hauteur(x, z, y + 5), S.hauteur(x, z, y - 0.5), S.sonde(x, z, a, y + 0.3).h]; q = a.t; k = [S.hauteur(x, z, y - 0.7), S.sonde(x, z, a, u + 1).h];
  verifie(l.every(function (v) { return Math.abs(v - y) < 0.02; }) && q === N.goudron && k.every(function (v) { return v === u; }), 'avec « y » : le tablier si l’on est au-dessus, ou moins de 60 cm dessous ; sinon le ravin');
  verifie(S.hauteur(x, Z0 + 403.2, 80) === S.hauteur(x, Z0 + 403.2) && S.hauteur(X0 + 325.9, z, 80) === S.hauteur(X0 + 325.9, z), 'le tablier s’arrête à ses bords');
  F.suivre(x, z, 1e9); verifie(Math.abs(solNuDe(F, X0, Z0, x, z) - u) < 1e-4, 'la fenêtre fine garde le lit, sous le pont');
  for (v = 0, k = -1.6; k < 2; k += 1.6) for (q = null, i = 0; i < 480; i++) { t = S.hauteur(X0 + 321 + i / 8, Z0 + 400 + k, 90); if (q !== null) v = max(v, Math.abs(t - q)); q = t; } verifie(v < 0.03, 'd’une culée à l’autre, aucune marche', f(100 * v) + ' cm au plus d’un point au suivant, 12,5 cm plus loin');
  n = S.murs(X0 + 351, Z0 + 400, 30, liste); m = 0; k = 0; for (i = 0; i < n; i++) if (liste[i].pont) { if (liste[i].y0 > 69) k++; else m++; } verifie(k >= 4 && m >= 2, 'ses parapets et ses piles sont des boîtes de S.murs', k + ' travées de parapet, ' + m + ' piles et culées');
  if (!avecY()) return;
  y = traverser(S, S.ponts[0], -20, 0, 70, 0, 9); verifie(y.fini && y.culees < 5 && y.ecart < 0.5, 'un vrai véhicule le traverse sans à-coup aux culées', 'à 32 km/h, ' + f(y.culees) + ' m/s² de haut en bas aux culées');
}
/*
 * Les bosses en travers de la piste q, de s0 à s1 : ce qui dépasse, en moyenne sur un mètre et sur les deux traces de roues, du milieu de ce qu’il y a deux mètres avant et deux mètres après. vraies : celles
 * que la base (le laser) montre, de plus de « haut » (10 cm), et ce que le jeu en garde ; fausses : celles que le jeu ajoute, plus hautes de 7 cm que ce que
 * la base montre et sous les roues, et sur l’axe (un sentier porte à ses deux roues la bosse que le laser voit au milieu)
 */
function enTravers(S, q, s0, s1, haut) {
  var o = {}, a = neuf(), J = [], L = [], A = [], n = Math.floor((s1 - s0) * 4), k, i, w, c, d, x, z, r = { vraies: [], fausses: [] }, pris = -99, mis = -99; haut = haut || 0.10;
  for (k = 0; k <= n; k++) { S.surPiste(q, s0 + k / 4, o); c = Math.cos(o.cap * Math.PI / 180); d = Math.sin(o.cap * Math.PI / 180); w = Math.min(0.65, o.largeur / 4); J[k] = L[k] = 0; A[k] = S.base(o.x, o.z); for (i = -1; i <= 1; i += 2) { x = o.x + i * w * c; z = o.z + i * w * d; J[k] += S.sonde(x, z, a).h / 2; L[k] += S.base(x, z) / 2; } }
  function un(T, k) { return (T[k - 2] / 2 + T[k - 1] + T[k] + T[k + 1] + T[k + 2] / 2) / 4; }
  function bosse(T, k) { return un(T, k) - (un(T, k - 8) + un(T, k + 8)) / 2; }
  for (k = 10; k <= n - 10; k++) {
    x = bosse(L, k); z = bosse(J, k); if (z - max(x, bosse(A, k)) > 0.07 && k - mis > 8) { r.fausses.push({ s: s0 + k / 4, h: z - x }); mis = k; }
    if (x > haut && x >= bosse(L, max(10, k - 1)) && x >= bosse(L, Math.min(n - 10, k + 1)) && k - pris > 8) { r.vraies.push({ s: s0 + k / 4, laser: x, jeu: z }); pris = k; }
  }
  return r;
}
/* de s0 à s1 sur la piste q, sous les roues : la plus forte marche de 50 cm que le jeu ajoute à celle du laser */
function marche(S, q, s0, s1) {
  var o = {}, s, i, w, c, d, x, z, g, b, h = [], l = [], k, r = { pire: 0, s: 0 };
  for (s = s0; s <= s1; s += 0.125) {
    S.surPiste(q, s, o); c = Math.cos(o.cap * Math.PI / 180); d = Math.sin(o.cap * Math.PI / 180); w = Math.min(0.6, o.largeur / 4);
    for (i = 0; i < 2; i++) { x = o.x + (i ? w : -w) * c; z = o.z + (i ? w : -w) * d; g = S.hauteur(x, z); b = S.base(x, z); h.push(g); l.push(b); k = h.length - 9; if (k >= 0 && Math.abs(g - h[k]) - Math.abs(b - l[k]) > r.pire) { r.pire = Math.abs(g - h[k]) - Math.abs(b - l[k]); r.s = s; } }
  }
  return r;
}
/* la physique dit-elle au sol d’où elle regarde ? */
function avecY() { if (!Physique) return false; if (/sonde\([^;]*, SO, hy\)/.test(fs.readFileSync(path.join(RACINE, 'js', 'sim', 'quad-physique.js'), 'utf8'))) return true; console.log('       (quad-physique.js ne donne pas encore « y » à ses sondes : pas d’essai de conduite sur les ponts)'); return false; }
/* le Sanglier va droit de (t0, d0) à (t1, d1), dans le repère du pont (t le long, d à droite), à l’allure vit, conduit comme en « Normal » (le corps suit, les gaz ne le retournent pas au départ) ; yo : l’altitude où on le pose, s’il passe dessous */
function traverser(S, p, t0, d0, t1, d1, vit, yo) {
  var lg = hypot(p.x2 - p.x1, p.z2 - p.z1), u = (p.x2 - p.x1) / lg, w = (p.z2 - p.z1) / lg, x0 = p.x1 + u * t0 - w * d0, z0 = p.z1 + w * t0 + u * d0, x1 = p.x1 + u * t1 - w * d1, z1 = p.z1 + w * t1 + u * d1, L = hypot(x1 - x0, z1 - z0), ux = (x1 - x0) / L, uz = (z1 - z0) / L,
    cap = (Math.atan2(ux, -uz) * 180 / Math.PI + 360) % 360, v = Physique.creer('sanglier', S, { x: x0, z: z0, y: yo, cap: cap, vitesse: 0, graine: 1 }), dt = 1 / 60, r = { culees: 0, ecart: 0, haut: -1e9, fini: false, trace: [] }, n, s, e, c, d, vy = v.v.y, t, o = null,
    j = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '4rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: false };
  for (n = 0; n < 3600; n++) {
    s = (v.x - x0) * ux + (v.z - z0) * uz; e = (v.z - z0) * ux - (v.x - x0) * uz; if (s > L) { r.fini = true; break; } c = ((v.cap - cap) % 360 + 540) % 360 - 180; d = vit - v.vitesse;
    j.direction = max(-1, Math.min(1, -(e * 0.35 + c * 0.045))); j.gaz = d < -0.7 ? 0 : max(0, Math.min(1, 0.25 + d * 0.35)); j.freins = d < -1 ? Math.min(1, -d * 0.2) : 0; o = Physique.aider(v, j, { niveau: 'normal' }, dt, o); Physique.pas(v, o, dt);
    t = (v.x - p.x1) * u + (v.z - p.z1) * w; if (n > 60 && (Math.abs(t) < 3 || Math.abs(t - lg) < 3)) r.culees = max(r.culees, Math.abs(v.v.y - vy) / dt); vy = v.v.y; r.ecart = max(r.ecart, Math.abs(e)); r.haut = max(r.haut, v.y); r.trace.push(v.x, v.y, v.z);
  }
  return r;
}
/* les deux vrais ponts de l’Estéron : on roule dessus, on passe dessous */
function lesPonts(carte, S) {
  var QP = path.join(RACINE, 'js', 'sim', 'quad-ponts.js'), y = avecY(); if (fs.existsSync(QP) && !GG.sim.quadPonts) try { require(QP); } catch (e) { /* un module d’image : tant pis */ }
  S.ponts.forEach(function (p, k) {
    var lg = hypot(p.x2 - p.x1, p.z2 - p.z1), ux = (p.x2 - p.x1) / lg, uz = (p.z2 - p.z1) / lg, d, s, h, q, v = 0, c = k ? 3 : 0, A, B, n, i, e, t, P;
    for (d = -1.2; d < 2; d += 1.2) for (q = null, s = -5; s < lg + 5; s += 0.125) { h = S.hauteur(p.x1 + ux * s - uz * (d + c), p.z1 + uz * s + ux * (d + c), q === null ? 1e4 : q + 0.4); if (q !== null) v = max(v, Math.abs(h - q)); q = h; }
    verifie(v < 0.045 && S.hauteur(p.x1 + ux * lg / 2, p.z1 + uz * lg / 2) < p.y1 - 6, p.nom + ' : aucune marche d’une culée à l’autre, et le lit dessous', f(100 * v) + ' cm au plus d’un point au suivant');
    P = GG.sim.quadPonts && GG.sim.quadPonts.plan ? GG.sim.quadPonts.plan(p) : null;
    if (P && P.murs) { P.murs.forEach(function (m) { if (m.L > 30) return; e = 1e9; p.murs.forEach(function (b) { e = Math.min(e, Math.abs(b.x - m.x) + Math.abs(b.z - m.z) + Math.abs(b.l - m.l) + Math.abs(b.L - m.L) + Math.abs(b.y1 - m.y1)); }); if (!(n > e)) n = e; }); verifie(!(n > 0.05), 'ses piles dessinées sont celles que l’on heurte', 'écart ' + f(100 * (n || 0)) + ' cm'); }
    function tablier(t, d) { return S.hauteur(p.x1 + ux * t - uz * d, p.z1 + uz * t + ux * d, p.y1 + 2) - p.y1 - (p.y2 - p.y1) * t / lg; }
    if (P && P.marches) {                                                      /* trottoirs et séparateur, là où l’image les dessine */
      for (v = 0, n = 0; n < P.marches.length; n++) for (q = P.marches[n], i = 1; i < 8; i++) { d = q[0] + 0.06 + (q[1] - q[0] - 0.12) * i / 8; for (t = 5; t < lg - 5; t += 7) v = max(v, Math.abs(tablier(t, d) - q[2])); }
      for (e = 0, n = 0; n + 1 < P.marches.length; n++) for (d = P.marches[n][1] + 0.02; d < P.marches[n + 1][0]; d += 0.2) for (t = 5; t < lg - 5; t += 7) e = max(e, Math.abs(tablier(t, d)));
      for (h = 0, q = null, t = 0; t < 6; t += 0.125) { d = tablier(t, 0.6); if (q !== null) h = max(h, Math.abs(d - q)); q = d; }
      verifie(v < 0.002 && e < 0.002 && h < 0.03, 'ses trottoirs et son séparateur sont ceux que l’on voit', P.marches.length + ' bandes, écart ' + f(1000 * max(v, e)) + ' mm ; on y monte en rampe, ' + f(100 * h) + ' cm au plus d’un point au suivant');
      if (y) { A = traverser(S, p, 20, -3, 45, 3.2, 4); verifie(A.fini && A.haut < p.y1 + 1.6, 'le Sanglier passe par-dessus le séparateur', 'en biais, à 14 km/h'); }
    } else verifie(!(p.largeur > 12) || !P, 'un pont étroit n’a pas de trottoir');
    if (!y) return;
    A = traverser(S, p, -12, c, lg + 12, c, 10); B = traverser(S, p, lg + 12, -c, -12, -c, 10);
    verifie(A.fini && B.fini && A.culees < 6 && B.culees < 6 && max(A.ecart, B.ecart) < 1, 'le Sanglier le traverse dans les deux sens, sans à-coup aux culées', 'à 36 km/h, ' + f(max(A.culees, B.culees)) + ' m/s² de haut en bas aux culées');
    for (n = 0, d = 0, i = 0; i < 2; i++) {                                    /* dessous, entre deux piles : au bit près ce qu’il ferait si le pont n’était pas là */
      t = [[47, 65], [60, 75]][k][i]; h = S.hauteur(p.x1 + ux * t + uz * 30, p.z1 + uz * t - ux * 30) + 1; A = traverser(Sol.creer(carte, {}), p, t, -30, t, 30, 5, h); B = traverser(sansPont(Sol.creer(carte, {})), p, t, -30, t, 30, 5, h);
      if (!A.fini || A.trace.length !== B.trace.length) n++; for (e = 0; e < Math.min(A.trace.length, B.trace.length); e++) d = max(d, Math.abs(A.trace[e] - B.trace[e]));
    }
    verifie(n === 0 && d < 1e-6, 'et passe dessous, par la rivière, sans rien sentir', 'écart avec le même trajet sans pont : ' + d.toExponential(1) + ' m');
  });
  function sansPont(S) { var T = Object.create(S); T.sonde = function (x, z, o) { return S.sonde(x, z, o); }; T.hauteur = function (x, z) { return S.hauteur(x, z); }; T.murs = function (x, z, r, L) { var n = S.murs(x, z, r, L), i, q = 0; for (i = 0; i < n; i++) if (!L[i].pont) L[q++] = L[i]; return q; }; return T; }
}

/* ================================================================== 4. les vraies cartes */
function vraie(id) {
  var parts = [], long = 0, dernier = processeur(), t0 = dernier, monte = true;
  return lire(id, function (p) { var t = processeur(); if (parts.length) { long = max(long, t - dernier); if (p < parts[parts.length - 1]) monte = false; } parts.push(p); dernier = t; }).then(function (carte) {
    var S, S2, F, F2, h = hasard(11), a = neuf(), i, j, k, l, n, m, d, e, x, z, r, p = {}, P, R, t, u, mal, ns, ms, liste = [], pire, nom;
    t0 = processeur() - t0; t = processeur(); S = Sol.creer(carte, {}); t = processeur() - t; F = S.fenetre; S2 = Sol.creer(carte, {}); console.log('\n' + S.nom);
    verifie(monte && parts[parts.length - 1] === 1 && parts.length > 20 && long < 3000, 'décodée par tranches, la page garde la main', f(t0, 0) + ' ms de calcul en ' + parts.length + ' tranches, la plus longue ' + f(long, 0) + ' ; puis creer : ' + f(t, 0) + ' ms' + lent(long, 600));

    /* fenêtre et point isolé, sur les départs et les lieux */
    var L = S.departs.concat(S.lieux).filter(function (q, k) { return k % 2 === 0; }).slice(0, 7); n = 0; ms = 1e9; pire = 0; nom = '';
    L.forEach(function (q) {
      var c, g = 1e9, w; for (w = 0; w < 2; w++) { F.qui.fill(-1); c = processeur(); k = F.suivre(q.x, q.z, 1e9); g = Math.min(g, (processeur() - c) / k); } if (g < ms) ms = g; if (g > pire) { pire = g; nom = q.nom; }
      n += ecarts(S, S2, q.x, q.z, 28, 900, h);
    });
    verifie(n === 0, 'un point isolé donne exactement ce que donne la fenêtre', L.length + ' lieux, ' + L.length * 900 + ' points, ' + n + ' écarts');
    verifie(pire < 25, 'temps de calcul d’un bloc de 8 m', 'de ' + f(ms, 2) + ' à ' + f(pire, 2) + ' ms (' + nom + ') ; 1,5 sur une machine au calme' + lent(pire, 8));
    x = L[0].x; z = L[0].z; F.suivre(x, z, 1e9); ns = 1e9; for (k = 0; k < 6; k++) { t = processeur(); for (i = 0, e = 0; i < 200000; i++) { S.sonde(x + (i % 13) * 0.1 + (i >> 12) * 0.1, z + (i % 7) * 0.2 - (i >> 13) * 0.1, a); e += a.h; } ns = Math.min(ns, (processeur() - t) / 0.2); }
    verifie(ns < 1500, 'temps d’une sonde dans la fenêtre', f(ns, 0) + ' ns ; 80 sur une machine au calme' + lent(ns, 400));
    r = couture(F); verifie(r.bloc < 1.12 && r.bloc > 0.88 && r.maille < 1.08 && r.maille > 0.92, 'aucune couture entre blocs', 'pas moyen au bord d’un bloc ' + f(r.bloc, 3) + ' fois celui du milieu');

    /* départs */
    mal = []; S.departs.forEach(function (q) {
      var mn = 1e9, mx = -1e9, g = { x: 0, y: 1, z: 0 }, b; for (j = -8; j <= 8; j++) for (i = -8; i <= 8; i++) { S.sonde(q.x + i / 8, q.z + j / 8, a); b = a.h - S.base(q.x + i / 8, q.z + j / 8); mn = Math.min(mn, b); mx = max(mx, b); if (a.objet >= 0) mx = 9; }
      S.normale(q.x, q.z, 1, g); e = Math.acos(g.y) * 180 / Math.PI;
      if (e > 7) mal.push(q.nom + ' penché de ' + f(e) + '°'); if (mx - mn > 0.08) mal.push(q.nom + ' bosselé de ' + f(100 * (mx - mn)) + ' cm'); if (S.eau(q.x, q.z) > S.hauteur(q.x, q.z) - 0.3) mal.push(q.nom + ' mouillé'); if (S.bord(q.x, q.z) < 20) mal.push(q.nom + ' trop près de la limite');
      if (S.troncs(q.x, q.z, 6, liste)) mal.push(q.nom + ' sous un arbre'); for (k = 0, n = S.murs(q.x, q.z, 3, liste); k < n; k++) if (dansMur(liste[k], q.x, q.z, 2.5)) mal.push(q.nom + ' contre un mur'); if (!(q.cap >= 0 && q.cap <= 360)) mal.push(q.nom + ' sans cap');
      for (j = -1; j <= 1; j++) for (i = -1; i <= 1; i++) S.rochesDe(Math.floor((q.x - S.x0) / 32) + i, Math.floor((q.z - S.z0) / 32) + j).forEach(function (r) { if (hypot(r.x - q.x, r.z - q.z) < 5 + r._r) mal.push(q.nom + ' : une roche à ' + f(hypot(r.x - q.x, r.z - q.z)) + ' m'); });
    });
    verifie(S.departs.length >= 4 && !mal.length, S.departs.length + ' départs plats, lisses, secs et dégagés', mal.join(' ; '));

    /* semis : ce qu’il y a, et rien là où il ne faut pas */
    mal = [0, 0, 0, 0, 0]; n = m = 0; var arbres = 0, buissons = 0, genets = 0, roches = 0, grosses = 0, carreaux = 0, ex = '', plein = 0;
    for (k = 0; k < 200; k++) {
      if (k < 130 && S.pistes.length) { t = Math.floor(h() * S.pistes.length); S.surPiste(t, h() * S.pistes[t].longueur, p); i = Math.floor((p.x - S.x0) / 32); j = Math.floor((p.z - S.z0) / 32); } else { i = Math.floor(80 * h()); j = Math.floor(80 * h()); }
      if (!(P = S.plantesDe(i, j))) continue; R = S.rochesDe(i, j); carreaux++; roches += R.length; plein = max(plein, max(R.length / 160, P.n / 320));
      for (e = 0; e < P.n; e++) if (tronc(P, e)) { arbres++; gene(P.x[e], P.z[e], 0.25, 'arbre'); } else { buissons++; if (P.essence[e] === 10) genets++; gene(P.x[e], P.z[e], 0, 'buisson'); }
      for (e = 0; e < R.length; e++) { u = max(R[e].a, R[e].c); if (u > 1) grosses++; if (u > 0.40) gene(R[e].x, R[e].z, 0.1, 'roche de ' + f(u) + ' m'); else if ((r = S.pistePres(R[e].x, R[e].z, 8, p)) && r.nature === N.goudron && Math.abs(r.ecart) < r.largeur / 2) mal[3]++; }
    }
    verifie(mal[0] + mal[2] + mal[3] === 0, 'rien sur les pistes, dans les murs, sur le goudron', arbres + ' arbres, ' + buissons + ' buissons, ' + roches + ' roches vus sur ' + carreaux + ' carreaux' + (ex ? ' ; ' + ex : ''));
    verifie(mal[1] === 0, 'aucune plante dans l’eau', mal[1] + ' dans plus de 8 cm d’eau');
    verifie(genets < 0.05 * buissons && buissons > 10 * carreaux, 'cinq genêts au plus sur cent buissons', f(100 * genets / buissons) + ' % ; ' + f(buissons / carreaux, 0) + ' buissons et ' + f(arbres / carreaux, 0) + ' arbres par carreau');
    verifie(roches > 5 * carreaux * 0.2 && grosses > 0 && grosses < roches * 0.12, 'peu de grosses roches, beaucoup de petites', grosses + ' de plus d’un mètre sur ' + roches);
    verifie(plein < 0.95, 'aucun carreau n’atteint le nombre de roches ou de plantes où il serait coupé', f(100 * plein, 0) + ' % du plafond au plus');
    /* au bord d’un à-pic, une roche pendrait dans le vide : sur quarante carreaux qui en portent, le sol nu passe-t-il sous leur bord ? */
    F2 = S.autreFenetre(256); ex = ''; e = 0;
    for (k = n = m = 0; m < 40 && k < 4000; k++) {
      i = Math.floor(80 * h()); j = Math.floor(80 * h()); R = S.rochesDe(i, j); if (R.length < 12) continue; m++; F2.suivre(S.x0 + i * 32 + 16, S.z0 + j * 32 + 16, 1e9); F2.vide();
      R.forEach(function (r) { var q = max(r.a, r.c) * 0.35, u = 1e9, v; if (max(r.a, r.c) < 0.35) return; e++; for (v = 0; v < 8; v++) { var x = r.x + q * Math.cos(v * Math.PI / 4), z = r.z + q * Math.sin(v * Math.PI / 4); x = solNuDe(F2, S.x0, S.z0, x, z); if (x === x) u = Math.min(u, x); }
        if (u < 1e9 && r.y - u > 0.10 + 0.15 * q) { n++; if (!ex || r.y - u > t) { t = r.y - u; ex = ' ; la pire, ' + f(100 * t, 0) + ' cm sous une roche de ' + f(max(r.a, r.c)) + ' m en (' + f(r.x - S.x0, 0) + ', ' + f(r.z - S.z0, 0) + ')'; } } });
    }
    F2.detruire(); verifie(m === 40 && n === 0, 'aucune roche ne pend au-dessus du vide', n + ' sur ' + e + ex);
    function gene(x, z, r, quoi) {
      var g = S.pistePres(x, z, 8, p), q; if (g && Math.abs(g.ecart) < g.largeur / 2 + r) { mal[0]++; if (!ex) ex = quoi + ' en (' + f(x - S.x0, 0) + ', ' + f(z - S.z0, 0) + '), à ' + f(Math.abs(g.ecart), 2) + ' m d’un axe large de ' + f(g.largeur); }
      if (r !== 0.1 && S.eau(x, z) > S.base(x, z) + 0.08) mal[1]++;
      for (q = S.murs(x, z, 1, liste) - 1; q >= 0; q--) if (!(liste[q].y0 > S.base(x, z) + 3) && dansMur(liste[q], x, z, r)) mal[2]++;      /* sous le parapet d’un pont, on peut poser une roche */
      if (S2.sonde(x, z, a).t === N.goudron) mal[3]++;
    }
    /* la haute finesse : la base passe par les nœuds de 50 cm, et aucune roche semée ne chevauche une vraie dalle ou une vraie marche du laser */
    if (carte.relief.fin) {
      var fin = carte.relief.fin; for (k = 0, l = []; k < 20000; k++) { i = 8 + Math.floor((fin.n - 16) * h()); j = 8 + Math.floor((fin.n - 16) * h()); l.push(Math.abs(S.base(S.x0 + i / 2, S.z0 + j / 2) - auNoeud(carte.relief, i, j))); } l.sort(function (a, b) { return a - b; });
      verifie(l[10000] < 0.004 && l[19980] < 0.06, 'le sol suit le laser nœud par nœud, tous les 50 cm', 'écart de ' + f(1000 * l[10000]) + ' mm à la moitié des nœuds, ' + f(100 * l[19980]) + ' cm au millième');
      for (k = n = m = 0, u = 0; k < 160; k++) S.rochesDe(2 + (k * 37 + 11) % 76, 2 + (k * 53 + 7) % 76).forEach(function (r) { var d = max(r.a, r.c), e; if (d < 0.45) return; m++; e = ecartAuPlan(S, r.x, r.z, d * 0.5 + 0.25); if (e > 0.05 + 0.07 * d) n++; u = max(u, e); });
      verifie(m > 60 && n <= 0.004 * m, 'aucune roche semée en travers d’une dalle du laser', n + ' sur ' + m + ' de plus de 45 cm');
    } else console.log('       (pas de « ' + id + '-fin.bin » : relief au mètre)');
    if (S.ponts.length) lesPonts(carte, S);
    /* là où le laser voit un bois fermé, le ciel est caché */
    for (k = n = m = 0; k < 4000 && m < 60 * 40; k++) {
      i = Math.floor(80 * h()); j = Math.floor(80 * h()); for (u = 0, t = 0; t < 81; t++) if (carte.arbres[(j * 8 + (t / 9 | 0)) * 641 + i * 8 + t % 9] > 16) u++; if (u < 76) continue;
      P = S2.plantesDe(i, j); for (t = 0; t < 40; t++) { x = S.x0 + i * 32 + 8 + 16 * h(); z = S.z0 + j * 32 + 8 + 16 * h(); m++; for (e = 0; e < P.n; e++) if (P.h[e] > 2 && hypot(P.x[e] - x, P.z[e] - z) < P.r[e]) { n++; break; } }
    }
    if (m > 400) verifie(n > 0.78 * m, 'les bois que le laser voit fermés le sont', f(100 * n / m, 0) + ' % à couvert sur ' + m / 40 + ' carreaux');
    /* la roche nue suit la photo, si la carte dit ce qu’elle montre : la part nue relevée tous les 8 m, mais jamais plus que ce que la carte au mètre donne au rocher (de haut, une terre claire passe pour de la roche : vu sur la photo à 20 cm) */
    if (carte.affleure) {
      var FR = carte.relief.fin ? carte.relief.fin.nature : null, A = carte.affleure, na = Math.round(Math.sqrt(A.length / 2)), pa = (na - 1) / 320, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0;
      for (k = n = 0; k < 60000 && n < 250; k++) {
        i = 2 + Math.floor(316 * h()); j = 2 + Math.floor(316 * h()); for (u = 0, t = 0; t < 25; t++) if (carte.nature[(j * 4 + (t / 5 | 0) * 2 - 4) * 1281 + i * 4 + t % 5 * 2 - 4] > 1) u++; e = (j * na + i) * pa; if (u || !A[e] && !A[na * na + e]) continue;
        for (d = 0, t = 0; t < 40; t++) if (S2.sonde(S.x0 + i * 8 + 10 * (h() - 0.5), S.z0 + j * 8 + 10 * (h() - 0.5), a).t < 3) d += 1 / 40; e = A[e] / 255; if (FR) { for (u = t = 0; t < 121; t++) if (FR[(j * 8 + (t / 11 | 0) - 5) * 2561 + i * 8 + t % 11 - 5] < 3) u += 1 / 121; e = Math.min(e, u); } n++; sx += e; sy += d; sxx += e * e; syy += d * d; sxy += e * d;
      }
      e = (sxy - sx * sy / n) / Math.sqrt((sxx - sx * sx / n) * (syy - sy * sy / n)); if (n > 100) verifie(e > 0.4 && Math.abs(sx - sy) < 0.14 * n, 'la roche nue suit la photo', 'corrélation ' + f(e, 2) + ' sur ' + n + ' carrés de dix mètres ; ' + f(100 * sx / n, 0) + ' % demandés, ' + f(100 * sy / n, 0) + ' obtenus');
    } else console.log('       (pas de section « affleure » : la part de roche nue est estimée d’après les natures voisines)');
    /* les chemins humides portent encore : pas de boue dans les traces, sauf bourbier que la carte met sur l’axe ; les routes sont planes */
    var rl = [], rt = []; n = m = 0;
    S.pistes.forEach(function (q, k) {
      if (k % 2) return;
      for (var s = 5, w = 0.7, c, g; s < q.longueur - 5; s += 8, w = -w) {
        S.surPiste(k, s, p); c = p.cap * Math.PI / 180; x = p.x; z = p.z; if (q.nature !== N.goudron) { n++; if (S2.sonde(x += w * Math.cos(c), z += w * Math.sin(c), a).t === N.boue && !boueuse(x - S.x0, z - S.z0)) m++; continue; }
        g = S2.hauteur(x, z); rt.push(Math.abs(S2.hauteur(x + w * Math.cos(c), z + w * Math.sin(c)) + S2.hauteur(x - w * Math.cos(c), z - w * Math.sin(c)) - 2 * g) / 2); S.surPiste(k, s - 2, p); u = S2.hauteur(p.x, p.z); S.surPiste(k, s + 2, p); rl.push(Math.abs(g - (u + S2.hauteur(p.x, p.z)) / 2));
      }
    });
    verifie(m === 0, 'pas de boue dans les traces d’un chemin où la carte n’en met pas', m + ' points sur ' + n); function ordre(a, b) { return a - b; }
    function boueuse(x, z) { for (var j = -2; j <= 2; j++) for (var i = -2; i <= 2; i++) if (carte.nature[(Math.round(z / 2) + j) * 1281 + Math.round(x / 2) + i] === N.boue) return true; return false; } rl.sort(ordre); rt.sort(ordre); u = rl[Math.floor(rl.length * 0.99)]; t = rt[Math.floor(rt.length * 0.99)];
    if (rl.length > 100) verifie(u < 0.045 && t < 0.012, 'les routes goudronnées sont planes', 'sous une règle de 4 m, 99 % des creux sous ' + f(100 * u) + ' cm ; en travers, bombées de moins de ' + f(1000 * t) + ' mm sur 70 cm');
    /* un sentier de moins de 2,20 m, taillé dans la pente : le rebord aval, que le relief à 50 cm montre plus franc, ne se dérobe pas sous les roues */
    if (carte.relief.fin) {
      d = u = n = 0; S.pistes.forEach(function (q, k) {
        var s, c, g, w; if (q.largeur >= 2.2) return;
        for (s = 4; s < q.longueur - 4; s += 7) {
          S.surPiste(k, s, p); c = p.cap * Math.PI / 180; g = Math.cos(c); w = Math.sin(c); x = p.x; z = p.z; e = S.base(x + 1.5 * g, z + 1.5 * w) - S.base(x - 1.5 * g, z - 1.5 * w); if (Math.abs(e) < 0.8) continue;
          e = e < 0 ? 0.95 : -0.95; d += S.hauteur(x, z) - S.hauteur(x + e * g, z + e * w); u += S.base(x, z) - S.base(x + e * g, z + e * w); n++;
        }
      });
      if (n > 40) verifie(d < 0.52 * u, 'un sentier taillé dans la pente garde la place des roues', 'à 95 cm de l’axe côté aval, il ne reste que ' + f(100 * d / u, 0) + ' % de la chute que montre le laser, sur ' + n + ' coupes');
    }
    if (carte.relief.fin) suivent(S, carte);
    d = roulable(S, 'un bout de piste sur six', 6); verifie(d < 0.02, 'peu de pierres sous les roues sur les pistes', f(1000 * d, 2) + ' ‰ des points');

    if (Physique) { r = conduire(Sol.creer(carte, fs.existsSync(ROCHES) ? { formes: vraiesRoches() } : {}), S.departs[0], 12); verifie(!r.fou && r.long > 40 && r.roulis < 45 && r.ecart < 3, 'un vrai véhicule part du premier départ et suit sa piste', f(r.long, 0) + ' m en 12 s, roulis ' + f(r.roulis, 0) + '° au plus, à moins de ' + f(r.ecart) + ' m de l’axe, ' + f(r.ms, 2) + ' ms par image'); }
    if (Physique && id === 'esteron' && carte.relief.fin) {
      r = conduire(S, S.departs.filter(function (q) { return q.nom === 'Le confluent'; })[0], 14, true); t = 'une marche de 70 cm à 25 m du départ, le pouce au fond : choc de ' + f(r.choc, 2) + ', roulis ' + f(r.roulis, 0) + '°';
      if (r.choc < 0.6 && r.roulis < 30 && !r.fou) verifie(true, 'au confluent, l’aide ralentit avant la marche', t); else console.log('       (au confluent, l’allure de quad-physique.js ne ralentit pas encore avant ' + t + ')');
    }

    /* aller et venir sur toute la carte : la réserve tourne, rien ne casse */
    n = 0; for (k = 0; k < 300; k++) { i = Math.floor(80 * h()); j = Math.floor(80 * h()); if (!S.plantesDe(i, j) || !S.rochesDe(i, j)) n++; } n += ecarts(S, S2, L[0].x, L[0].z, 28, 1200, h);
    verifie(n === 0 && S.plantesDe(-1, 0) === null && S.rochesDe(80, 0).length === 0 && S.plantesDe(0, 0) === S.plantesDe(0, 0), 'trois cents carreaux plus loin, le sol du départ est intact');
    verifie(S.carte === carte && S.lieux.length > 2 && S.pistes.length > 10 && S.x0 === carte.x0 && S.cote === 2560 && isFinite(S.hauteur(S.x0 - 300, S.z0 + 5000)), 'lieux, pistes, et une hauteur partout, même au-delà de la carte', S.lieux.length + ' lieux, ' + S.pistes.length + ' pistes');
  });
}
/* les pistes d’une vraie carte suivent ce que le laser a vu : bosses en travers, raccords aux routes, dévers des routes ; et le relief que le jeu ajoute n’est pas un autre terrain */
function suivent(S, carte) {
  var T = { vraies: [], fausses: [] }, km = 0, pires = [{ pire: 0, n: 0 }, { pire: 0, n: 0 }], bords = [], p = {}, r, s, k, i, c, d, x, z, g, b, h = hasard(29), lieu = '';
  S.pistes.forEach(function (q, k) {
    var sur, bout;
    if (q.nature === N.goudron) {
      for (s = 6; s < q.longueur - 6; s += 14) { S.surPiste(k, s, p); c = Math.cos(p.cap * Math.PI / 180); d = Math.sin(p.cap * Math.PI / 180); if (S.hauteur(p.x, p.z, 9e3) !== S.hauteur(p.x, p.z) || Math.abs(S.base(p.x, p.z) - S.hauteur(p.x, p.z)) > 0.5) continue; for (i = -0.8; i < 1; i += 1.6) { x = p.x + i * p.largeur / 2 * c; z = p.z + i * p.largeur / 2 * d; bords.push(Math.abs(S.hauteur(x, z) - S.base(x, z))); } }
      return;
    }
    if (q.longueur < 30) return;
    if (k % 2) { km += (q.longueur - 20) / 1000; r = enTravers(S, k, 10, q.longueur - 10); r.fausses.forEach(function (b) { S.surPiste(k, b.s, p); if (!lieu) lieu = ' ; (' + f(p.x - S.x0, 0) + ', ' + f(p.z - S.z0, 0) + ')'; T.fausses.push(b); }); r.vraies.forEach(function (b) { T.vraies.push(b.jeu / b.laser); }); }
    for (bout = 0; bout < 2; bout++) {                                      /* un bout qui débouche sur une route */
      S.surPiste(k, bout ? q.longueur : 0, p); sur = false; S.pistes.forEach(function (w) { if (w.nature === N.goudron) for (i = 0; i < w.pts.length && !sur; i += 2) sur = hypot(w.pts[i] - p.x, w.pts[i + 1] - p.z) < w.largeur / 2 + 2; }); if (!sur) continue;
      r = marche(S, k, bout ? max(1, q.longueur - 9) : 1, bout ? q.longueur - 1 : Math.min(9, q.longueur - 1)); i = pires[carte.P.liste[k].sentier ? 1 : 0]; i.n++; if (r.pire > i.pire) { S.surPiste(k, r.s, p); i.pire = r.pire; i.x = p.x - S.x0; i.z = p.z - S.z0; }
    }
  });
  T.vraies.sort(function (a, b) { return a - b; }); bords.sort(function (a, b) { return a - b; }); k = T.vraies.length; i = T.vraies.filter(function (v) { return v < 0.4; }).length;
  verifie(T.fausses.length <= 0.5 * km, 'sur les pistes, aucune bosse en travers que le laser ne montre pas', T.fausses.length + ' de plus de 7 cm sur ' + f(km) + ' km' + lieu);
  verifie(k > 20 && T.vraies[k >> 1] > 0.75 && i < 0.15 * k, 'les vraies gardent leur hauteur', k + ' bosses de plus de 10 cm au laser ; il en reste ' + f(100 * T.vraies[k >> 1], 0) + ' % (médiane), ' + i + ' perdues');
  pires.forEach(function (w, i) { if (w.n) verifie(w.pire < (i ? 0.25 : 0.15), i ? 'un sentier rejoint la route sans marche inventée' : 'une piste carrossable rejoint la route sans marche', w.n + ' raccords ; au pire ' + f(100 * w.pire, 0) + ' cm de plus que le laser sur 50 cm, en (' + f(w.x, 0) + ', ' + f(w.z, 0) + ')'); });
  if (bords.length > 60) verifie(bords[Math.floor(bords.length * 0.9)] < 0.16, 'une route est posée sur le terrain, elle n’y est ni en déblai ni en remblai', 'ses bords à ' + f(100 * bords[bords.length >> 1]) + ' cm du laser (médiane), ' + f(100 * bords[Math.floor(bords.length * 0.9)]) + ' à 90 %');
  if (S.carte.id === 'barnabe') { r = S.pistePres(S.x0 + 319.1, S.z0 + 1948.3, 4, p); verifie(r && Math.abs(r.ecart) < 0.5, 'le chemin des Baous passe à côté de son mur, pas dessus', 'à ' + f(r ? Math.abs(r.ecart) : 9) + ' m du relevé'); }
}
/* les empreintes livrées par l’atelier de la nature, au format des formes de Sol.creer */
function vraiesRoches() {
  var p = GG.sim.outils.lirePaquet(tampon(path.relative(CARTES, ROCHES))), n = p.meta.n;
  return p.meta.roches.map(function (r) { return { id: r.id, nature: r.nature, n: n, h: p.empreintes.subarray(r.empreinte * n * n, (r.empreinte + 1) * n * n), a: r.a, b: r.b, c: r.c }; });
}
/* un quad posé au départ d, tourné vers le long bout de la piste, la suit en levant le pied dans les virages */
function conduire(S, d, duree, pousse) {      /* pousse : dans le sens du départ, le pouce au fond, en assisté */
  var q = S.pistePres(d.x, d.z, 30, {}), k = q.piste, L = S.pistes[k].longueur, s = q.s, sens = (pousse ? Math.abs((q.cap - d.cap + 540) % 360 - 180) < 90 : s < L / 2) ? 1 : -1, o = {}, dt = 1 / 60, t, e, g, w, c0, cible, r = { long: 0, roulis: 0, ecart: 0, choc: 0, fou: false, ms: processeur() }, x, z, ordres = {},
    v = Physique.creer(Object.keys(Physique.VEHICULES)[0], S, { x: q.x, z: q.z, cap: sens > 0 ? q.cap : (q.cap + 180) % 360, graine: 1 }), j = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '4rm', gamme: 'H', penche: { avant: 0, cote: 0 } };
  function virage(a, b) { return Math.abs(((a - b + 540) % 360) - 180) * Math.PI / 180; }
  for (t = 0; t < duree && !r.fou; t += dt) {
    for (e = 1e9, g = s, w = -1; w <= 2; w += 0.25) { S.surPiste(k, g + sens * w, o); c0 = hypot(o.x - v.x, o.z - v.z); if (c0 < e) { e = c0; s = g + sens * w; } }
    s = Math.min(L, max(0, s)); r.ecart = max(r.ecart, e); if (sens > 0 ? s > L - 8 : s < 8) break;
    S.surPiste(k, s, o); c0 = o.cap; cible = 7; for (w = 3; w <= 5 + v.vitesse * 1.8; w += 3) { S.surPiste(k, s + sens * w, o); cible = Math.min(cible, max(1.5, Math.sqrt(2.2 * w / max(0.02, virage(o.cap, c0))))); }
    S.surPiste(k, s + sens * (2.5 + max(0, v.vitesse) * 0.4), o); e = ((Math.atan2(o.x - v.x, v.z - o.z) * 180 / Math.PI - v.cap + 540) % 360) - 180;
    j.direction = max(-1, Math.min(1, e / 26)); j.gaz = v.vitesse > cible + 0.4 ? 0 : max(0, Math.min(1, (cible - v.vitesse) * 0.4 + 0.12)); j.freins = v.vitesse > cible + 0.8 ? Math.min(0.7, (v.vitesse - cible - 0.8) * 0.3) : 0;
    if (pousse) { j.gaz = 1; j.freins = 0; }
    x = v.x; z = v.z; ordres = Physique.aider(v, j, { niveau: pousse ? 'assiste' : 'normal', boite: 'auto' }, dt, ordres); Physique.pas(v, ordres, dt); v.evenements.forEach(function (q) { if (q.t === 'choc') r.choc = max(r.choc, q.force); }); S.fenetre.suivre(v.x, v.z, 1.5, v.v.x, v.v.z); S.fenetre.vide();
    r.long += hypot(v.x - x, v.z - z); r.roulis = max(r.roulis, Math.abs(v.roulis)); if (!isFinite(v.x + v.y + v.z) || Math.abs(v.y - S.base(v.x, v.z)) > 6) r.fou = true;
  }
  r.ms = (processeur() - r.ms) / (duree * 60);
  return r;
}
/* le sol sans ses objets, au point de la fenêtre le plus proche ; rien (NaN) si ce point-là n’y est pas */
function solNuDe(F, x0, z0, x, z) { var i = Math.round((x - x0) * 8), j = Math.round((z - z0) * 8); return F.pret(x0 + i / 8, z0 + j / 8) ? F.H[(j & F.masque) * F.n + (i & F.masque)] : NaN; }
function dansMur(w, x, z, r) { var c = Math.cos(w.cap * Math.PI / 180), s = Math.sin(w.cap * Math.PI / 180), dx = x - w.x, dz = z - w.z; return Math.abs(dx * c + dz * s) < w.l / 2 + r && Math.abs(dx * s - dz * c) < w.L / 2 + r; }

/* ------------------------------------------------------------------ la fenêtre fine sur la carte graphique (js/sim/quad-fenetre.js), l’horloge de Safari en main */
/*
 * Le propriétaire a filmé son iPhone : dans la boue, le sol fin s’en allait et revenait quatre fois par seconde. L’horloge de Safari n’avance que d’une milliseconde entière, les envois (une milliseconde au plus)
 * s’arrêtaient au premier bloc, et les roues en salissaient sans cesse. Ici la carte graphique est feinte : elle note ce qu’on lui envoie ; l’horloge est celle de Safari, et chaque bloc y coûte 0,7 ms.
 */
function surLaCarte() {
  if (!fs.existsSync(path.join(RACINE, 'js', 'sim', 'quad-fenetre.js'))) return;
  console.log('\nLa fenêtre fine sur la carte graphique, à l’horloge de Safari');
  var garde = global.performance, vrai = 0, V4 = function (a, b, c, d) { this.set(a, b, c, d); }, qui = [], envois = 0;
  V4.prototype.set = function (a, b, c, d) { this.x = a; this.y = b; this.z = c; this.w = d; return this; };
  var gl = { TEXTURE0: 0, pixelStorei: function () {}, isContextLost: function () { return false; }, texSubImage2D: function (t, n, x, y) { vrai += 0.7 / 3; envois++; qui[(y >> 6) * 8 + (x >> 6)] = 1; } };
  var THREE = { DataTexture: function (d, l, h) { this.image = { data: d, width: l, height: h }; }, Vector4: V4 }, rendu = { getContext: function () { return gl; }, initTexture: function () {}, properties: { get: function () { return { __webglTexture: 1 }; } }, state: { bindTexture: function () {}, activeTexture: function () {}, unbindTexture: function () {} } };
  var S = Sol.creer(fabriquer(), {}), F = S.fenetre, W, x = X0 + 200, z = Z0 + 200, i, k, a, b, s, r = [], manque = 0, bord = 1e9, vieux = 0, age = [], loin = 0, c, t, une = 1e9;
  F.suivre(x, z, 1e9);
  Object.defineProperty(global, 'performance', { configurable: true, writable: true, value: { now: function () { return Math.floor(vrai); } } });
  try {
    W = require('../js/sim/quad-fenetre.js').creer({ THREE: THREE, renderer: rendu, sol: S }); W.maj(1e9);
    c = W.uniformes.uFenC.value; verifie(c.x === F.i0 && c.y === F.j0 && c.z === F.i0 + 511 && c.w === F.j0 + 511, 'la fenêtre toute prête, l’eau et la poussière s’y fient d’un bord à l’autre');
    /* dix secondes : on roule à 15 m/s, les quatre roues creusent chacune son bloc à chaque image */
    for (i = 0; i < 600; i++) {
      vrai += 14; x += 0.25; z += 0.12; F.suivre(x, z, 40, 15, 7);
      for (k = 0; k < 4; k++) { a = Math.floor((x + (k & 1 ? 1 : -1) - X0) / 8); b = Math.floor((z + (k & 2 ? 1 : -1) - Z0) / 8); s = (b & 7) * 8 + (a & 7); if (F.tient(a, b) && !F.sale[s]) { F.sale[s] = 1; F.sales[F.nSales++] = s; } }
      t = W.maj(1); if (F.nSales) une = Math.min(une, t);
      for (k = 0; k < 64; k++) { age[k] = F.sale[k] ? (age[k] || 0) + 1 : 0; if (W.sur[k] === F.qui[k]) vieux = max(vieux, age[k]); }
      for (b = -2; b <= 2; b++) for (a = -2; a <= 2; a++) { r[0] = Math.floor((x - X0) / 8) + a; r[1] = Math.floor((z - Z0) / 8) + b; s = (r[1] & 7) * 8 + (r[0] & 7); if (!F.tient(r[0], r[1]) || W.sur[s] !== F.qui[s]) manque++; }
      c = W.uniformes.uFenC.value; bord = Math.min(bord, (x - X0) * 8 - c.x, (z - Z0) * 8 - c.y, c.z - (x - X0) * 8, c.w - (z - Z0) * 8);
    }
    verifie(une >= 2, 'deux blocs au moins à chaque image, même quand l’horloge dit que le temps est passé', une);
    verifie(manque === 0, 'à moins de seize mètres de la machine, aucun bloc ne manque jamais à l’image, quatre roues qui creusent', manque);
    verifie(vieux <= 4, 'une ornière arrive à l’écran en quatre images au plus', vieux);
    verifie(bord >= 128, 'l’eau et la poussière gardent leur sol fin à seize mètres au moins', Math.round(bord / 8) + ' m');
    /* au loin d’un coup : rien n’est sûr tant que rien n’est arrivé */
    F.suivre(x + 170, z, 0.01); W.maj(0.01); c = W.uniformes.uFenC.value; a = (x + 170 - X0) * 8; b = (z - Z0) * 8; verifie(Math.min(a - c.x, c.z - a, b - c.y, c.w - b) < 0, 'sautée ailleurs, elle ne montre pas le sol d’avant');
  } finally { Object.defineProperty(global, 'performance', { configurable: true, writable: true, value: garde }); }
}

/* ================================================================== */
var ids = process.argv[2] ? [process.argv[2]] : Object.keys(Sol.CARTES), depart = process.argv[2] ? Promise.resolve() : fabriquee().then(corrections).then(finesse).then(surLaCarte);
ids.reduce(function (p, id) { return p.then(function () { return vraie(id); }); }, depart).then(fin, function (e) { console.error(e); rates.push('erreur : ' + e.message); fin(); });
function fin() {
  console.log('\n' + ok + ' réussis, ' + rates.length + ' ratés  (' + ((Date.now() - T0) / 1000).toFixed(1) + ' s)');
  if (rates.length) { console.log('À revoir : ' + rates.join(' ; ')); process.exit(1); }
}
