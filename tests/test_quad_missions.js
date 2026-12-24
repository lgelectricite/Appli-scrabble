/*
 * Crampons — les missions (js/sim/quad-missions.js ; docs/JEU-QUAD.md, § 8) : les textes, les lieux, les règles, puis un conducteur simulé qui joue
 * tout, avec la vraie conduite et le vrai sol (tests/outils/pilote-quad.js).
 *
 *   node tests/test_quad_missions.js            la partie rapide : textes et tables, chaque porte à sa place, les règles du jeu, les chargements, les rivaux
 *   node tests/test_quad_missions.js lecons     l'échec avant la solution : en deux roues ça patine, en quatre ça monte ; pont ouvert, pont bloqué…
 *   node tests/test_quad_missions.js trial      un chapitre joué en entier : ecole, franchir, randonnee, chronos, secours, trial ; ou une seule mission
 *   node tests/test_quad_missions.js tout [n]   tout, en n processus à la fois (4) ; moins de deux minutes sur une machine au repos
 *
 * Un chapitre passe au rouge après un changement du relief ou de la conduite ? node tests/outils/pilote-quad.js recaler refait les temps, le menu, et dit
 * ce qui reste à regarder. Rien ici ne dépend du hasard ni de la vitesse de la machine.
 */
'use strict';
var O = require(process.env.PILOTE || './outils/pilote-quad.js'), QM = O.QM, QP = O.QP, QS = O.QS, DEFS = QM.DEFS, IDS = Object.keys(DEFS);
var T0 = Date.now(), ok = 0, rates = [], DT = 1 / 60, ARG = process.argv[2] || '';
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail ? '  (' + detail + ')' : '')); }
}
function titre(t) { console.log('--- ' + t); }
function f(v, n) { return v.toFixed(n === undefined ? 1 : n).replace('.', ','); }
function suite(l, faire) { return l.reduce(function (p, x) { return p.then(function () { return faire(x); }); }, Promise.resolve()); }

/* ================================================================== 1. les tables et les textes */

/* ce qui cloche dans une phrase française de l'écran */
function typo(t) {
  if (/'/.test(t)) return 'apostrophe droite'; if (/"/.test(t)) return 'guillemet droit'; if (/ {2}|^ | $/.test(t)) return 'espace de trop';
  if (/[^\u00a0][:;!?»]/.test(t.replace(/\d:\d/g, ''))) return 'il manque une espace insécable'; if (/«[^\u00a0]/.test(t)) return 'il manque une espace insécable';
  if (/[\u{1F000}-\u{1FFFF}\u2600-\u27BF]/u.test(t)) return 'dessin'; if (!/^[A-ZÀÂÉÈÊÎÔÛÇŒ«\d]/.test(t)) return 'majuscule'; if (/\.$/.test(t)) return 'point final';
  return '';
}
function tables() {
  var menu = O.menu(), M = menu.MISSIONS, faux = [], longs = [], n = 0, src = require('fs').readFileSync(process.env.QUAD_MISSIONS || require('path').join(__dirname, '..', 'js', 'sim', 'quad-missions.js'), 'utf8');
  titre('Les tables et les textes');
  verifie(IDS.join() === M.map(function (m) { return m.id; }).join(), 'les missions du menu, et elles seules, dans le même ordre', IDS.length + ' missions');
  function lire(id, t, max) { var q; n++; if (!t) { faux.push(id + ' : texte vide'); return; } q = typo(t); if (q) faux.push(id + ', ' + q + ' : ' + t); if (t.length > max) longs.push(id + ' (' + t.length + ') : ' + t); }
  IDS.forEach(function (id) {
    var D = DEFS[id];
    D.etapes.forEach(function (e) { lire(id, e.t, 64); if (e.aide) lire(id, e.aide[1], 64); (e.pts || []).forEach(function (p) { if (p.dit) lire(id, p.dit, 64); }); });
    D.buts.forEach(function (b) { lire(id, QM.texteBut(id, b), 45); });
    if (D.buts.length !== 2) faux.push(id + ' : ' + (D.buts.length + 1) + ' étoiles');
    if (D.etapes.length < 1 || D.etapes.length > 7) faux.push(id + ' : ' + D.etapes.length + ' étapes');
  });
  verifie(!faux.length, 'trois étoiles, une à sept étapes, des phrases bien ponctuées', faux.length ? faux.join(' ; ') : n + ' textes');
  verifie(!longs.length, 'chacun tient sur une ligne en haut de l’écran (64 signes au plus)', longs.join(' ; '));
  faux = IDS.filter(function (id) { return !(QM.TEMPS[id] > 15 && QM.TEMPS[id] < 720); });
  verifie(!faux.length, 'le conducteur simulé a chronométré chacune : temps d’or et étoile de temps en découlent', faux.length ? 'sans temps : ' + faux.join(', ') + ' ; node tests/outils/pilote-quad.js recaler' : '');
  faux = M.filter(function (m) { return m.chrono; }).map(function (m) { return m.id; });
  verifie(faux.length > 6 && faux.every(function (id) { return DEFS[id].genre === 'trial' || DEFS[id].genre === 'chrono'; }), 'les parcours chronométrés des sorties libres ont leur tracé', faux.join(', '));
  verifie(!/\bdocument\b|\bwindow\b|THREE|Math\.random|Date\.now/.test(src.replace(/\/\*[\s\S]*?\*\//g, '')), 'du calcul pur : ni page, ni dessin, ni hasard, ni horloge');
}

/* ================================================================== 2. les lieux : la vraie carte, sans rouler */

function lieux() {
  var menu = O.menu(), n = 0, long = 0, mots = {};
  titre('Les lieux : départs, portes, lignes, reprises, et ce qu’en dit le menu');
  return suite(IDS, function (id) {
    return O.verifier(id, menu).then(function (r) {
      n += r.passages || 0; long += r.ligne || 0; if (r.menu) mots[r.menu.lieu] = 1;
      verifie(!r.fautes.length, id, r.fautes.length ? r.fautes.join(' ; ') : Math.round(r.ligne) + ' m, ' + r.passages + ' passages, ' + r.menu.lieu);
    });
  }).then(function () { verifie(Object.keys(mots).length >= 14, 'de quoi voir du pays', f(long / 1000) + ' km de tracés, ' + n + ' passages, ' + Object.keys(mots).length + ' lieux'); });
}

/* ================================================================== 3. les règles, sur un sol d'essai et avec une machine de papier */

/* une machine qui va où l'on veut : tout ce que M.maj regarde, et rien d'autre */
function papier(x, z, cap) {
  return { x: x, y: 0, z: z, cap: cap || 0, vitesse: 0, v: { x: 0, y: 0, z: 0 }, tangage: 0, roulis: 0, roues: [0, 1, 2, 3].map(function () { return { contact: true, patine: 0 }; }), auSol: 4, air: 0, racle: 0, retourne: 0, evenements: [], treuil: null,
    eau: { profondeur: 0 }, boite: { gamme: 'H', rapport: 1 }, pilote: { debout: 0 } };
}
var J0 = { direction: 0, gaz: 0.3, freins: 0, arriere: false, mode: '4rm', gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0 };
/* la mène en ligne droite jusqu'à (x, z), à vit m/s (< 0 : à reculons) ; rend ce qui a été dit */
function mene(M, v, x, z, vit) {
  var dits = [], dx = x - v.x, dz = z - v.z, d = Math.sqrt(dx * dx + dz * dz), n = Math.max(1, Math.round(d / Math.abs(vit) / DT)), k, m;
  v.vitesse = vit; v.v.x = dx / d * Math.abs(vit); v.v.z = dz / d * Math.abs(vit);
  for (k = 0; k < n; k++) { v.x += dx / n; v.z += dz / n; M.maj(v, J0, DT); if ((m = M.message())) dits.push(m.texte); }
  v.vitesse = 0; v.v.x = v.v.z = 0; return dits;
}
/* la laisse sur place t secondes */
function attend(M, v, t, j) { var dits = [], k, m; for (k = 0; k < t / DT; k++) { M.maj(v, j || J0, DT); if ((m = M.message())) dits.push(m.texte); } return dits; }
/* une mission d'essai : droit au nord depuis (0 ; 0) ; portes à 10 et 30 m, un arrêt à 50, une porte à 90 */
function fiche(plus) {
  var D = { id: 'essai', genre: 'ecole', vehicule: 'sanglier', ligne: [[1000, 1000], '1000,980 1000,960 1000,940 1000,920 1000,900'], buts: [{ t: 'Ne rien heurter', max: ['chocs', 0] }, { t: 'Trente-six à l’heure', max: ['vmax', 36], des: 1 }], etapes: [
    { t: 'Deux portes', pts: [{ s: 10, l: 4 }, { s: 30, l: 4 }] }, { t: 'Un arrêt', pts: [{ s: 50, g: 'arret', r: 2, d: 1 }] }, { t: 'La dernière', pts: [{ s: 90, l: 4 }] }] }, k;
  for (k in plus || {}) D[k] = plus[k];
  DEFS.essai = D; return D;
}
function partie(plus, sol) { var S = QS.essai(sol || { nature: 6 }), M; fiche(plus); M = QM.creer('essai', S, { ms: 1e9 }); delete DEFS.essai; M.S = S; return M; }

function regles() {
  var M, v, d, r, k, S, h, m, menu = O.menu();
  titre('Les règles');

  /* une phrase à la fois */
  M = partie(); v = papier(0, 0); M.maj(v, J0, DT); m = M.message();
  verifie(m && m.texte === 'Deux portes' && m.ton === 'etape' && m.duree > 2 && M.message() === null, 'la première étape s’annonce, une seule fois');
  M.message('Un'); M.message('Deux', 'bien', 2); m = M.message();
  verifie(m.texte === 'Deux' && m.ton === 'bien' && M.message() === null, 'une phrase remplace la précédente : jamais deux en attente');
  M.message('Deux'); r = M.message(); attend(M, v, 7.2); M.message('Deux'); verifie(r === null && (m = M.message()) && m.texte === 'Deux', 'la même ne revient pas avant sept secondes');

  /* les portes */
  M = partie(); v = papier(0, 0); verifie(M.passages.length === 4 && M.portes.length === 3 && M.zones.length === 1 && Math.abs(M.portes[0].z + 10) < 0.2 && Math.abs(M.portes[0].b.x - 2) < 0.05 && Math.abs(M.portes[0].a.x + 2) < 0.05, 'portes et arrêts là où la fiche les met, fanion gauche, fanion droit');
  mene(M, v, 0, -7, 4); verifie(M.cible && M.cible.genre === 'porte' && Math.abs(M.cible.distance - 3) < 0.3 && M.portes[0].etat === 'prochaine', 'la cible : la prochaine porte, et sa distance');
  mene(M, v, 0.4, -14, 4); verifie(M.portes[0].etat === 'passee' && M.passage === 1 && M.portes[1].etat === 'prochaine' && M.reprise.z < -9 && M.reprise.z > -17, 'franchie dans le bon sens, elle compte, et devient le point de reprise');
  d = mene(M, v, 5, -24, 4).concat(mene(M, v, 5, -34, 4)); verifie(M.portes[1].etat === 'prochaine' && d.some(function (t) { return /À côté/.test(t); }), 'passée à côté : on le dit, et elle attend', d.join(' / '));
  mene(M, v, 0, -36, 4); d = mene(M, v, 0, -26, 4); verifie(M.portes[1].etat === 'prochaine' && d.some(function (t) { return /autre sens/.test(t); }), 'prise à l’envers : elle ne compte pas', d.join(' / '));
  mene(M, v, 1.6, -28, 4); mene(M, v, 1.6, -34, 4); verifie(M.portes[1].etat === 'touchee' && M.n.portes === 1 && M.penalites === 0 && M.etape === 1, 'un fanion bousculé se compte, sans rien arrêter');
  mene(M, v, 0, -50, 5); attend(M, v, 0.6); r = M.zones[0].etat; attend(M, v, 0.8); verifie(r === 'prochaine' && M.zones[0].etat === 'passee' && M.etape === 2, 'un arrêt demande de s’arrêter vraiment, le temps voulu');
  r = M.objectifs.map(function (o) { return o.tenu; }); mene(M, v, 0, -92, 8);
  verifie(r.join() === ',,' && M.etat === 'gagne' && M.objectifs.every(function (o) { return o.tenu === true; }) && M.cible === null, 'la dernière porte : gagné, et les objectifs se décident');
  k = M.temps; attend(M, v, 1); verifie(M.temps === k, 'et la montre s’arrête');
  r = M.resultat(); verifie(r.mission === 'essai' && r.reussi && r.etoiles.join('') === '111' && r.temps > 10 && r.distance > 90 && !r.quitte && r.stats.vmax >= 28 && r.stats.vmax <= 30, 'le bilan dit tout', JSON.stringify(r.stats));
  r = M.resultat(true); verifie(!r.reussi && r.quitte && r.etoiles.join('') === '000', 'quitter ne gagne rien');

  /* manquer, trop vite, heurter */
  M = partie({ saute: true }); v = papier(0, 0); mene(M, v, 5, -10, 4); mene(M, v, 0, -26, 4); mene(M, v, 0, -32, 4); verifie(M.passages[0].etat === 'manquee' && M.passages[1].etat === 'passee' && M.n.manquees === 1 && !M.penalites, 'là où la fiche le permet, une porte manquée ne retient personne');
  M = partie(); v = papier(0, 0); mene(M, v, 0, -34, 4); v.evenements = [{ t: 'choc', force: 2, roue: 1 }]; attend(M, v, DT); r = M.n.chocs; v.evenements = [{ t: 'choc', force: 2, roue: -1 }]; attend(M, v, DT); v.evenements = []; attend(M, v, DT);
  verifie(r === 0 && M.n.chocs === 1 && M.objectifs[1].tenu === false && M.etat === 'encours', 'une jante qui talonne n’est pas un choc ; la caisse, si : l’étoile s’en va, la mission continue');
  mene(M, v, 0, -40, 11); verifie(M.objectifs[2].tenu === false, 'un objectif « jamais plus de » tombe dès qu’on le dépasse');

  /* le trial : cinq secondes par faute, et l'on continue */
  k = { genre: 'trial', faute: 5, couloir: 4, buts: [{ t: 'Cinq pénalités au plus', max: ['fautes', 5] }, { t: 'Aucune pénalité', max: ['fautes', 0] }] };
  M = partie(k); v = papier(0, 0); attend(M, v, 4); mene(M, v, 0, 1, -1); h = M.n.reculs; verifie(M.penalites === 0, 'trial : avant la première porte, on se place comme on veut');
  mene(M, v, 0, -14, 3); d = attend(M, v, 3.5); verifie(M.penalites === 5 && M.n.arrets === 1 && /Arrêt/.test(d.join()), 'trial : trois secondes sans avancer', d.join());
  mene(M, v, 0, -16, 3); d = mene(M, v, 0, -15.8, -1); r = M.penalites; d = d.concat(mene(M, v, 0, -15, -1)); verifie(r === 5 && M.penalites === 10 && M.n.reculs === h + 1 && /Recul/.test(d.join()), 'trial : reculer de plus d’un empan', d.join());
  mene(M, v, 0, -17, 3); d = mene(M, v, 4.6, -22, 3); verifie(M.penalites === 15 && /Hors du parcours/.test(d.join()), 'trial : sortir du couloir', d.join());
  mene(M, v, 1.6, -27, 3); d = mene(M, v, 1.6, -34, 3); verifie(M.penalites === 20 && /Porte touchée/.test(d.join()) && M.portes[1].etat === 'touchee' && M.passage === 2, 'trial : toucher un fanion ; la porte est prise quand même', d.join());
  r = M.resultat(); verifie(Math.abs(r.temps - M.temps - 20) < 0.02 && r.penalites === 20 && M.objectifs[2].tenu === false && M.objectifs[1].tenu === null, 'trial : les pénalités sont dans le temps rendu');

  /* le départ au compte, et les étapes qui attendent un geste */
  M = partie({ compte: 3 }); v = papier(0, 0); d = attend(M, v, 2.9); r = M.temps; k = attend(M, v, 0.4); verifie(d.join('') === '321' && r === 0 && /Partez/.test(k.join()) && M.temps > 0, 'départ au compte : 3, 2, 1, et la montre part avec tout le monde');
  M = partie({ etapes: [{ t: 'Engagez les quatre roues', attend: function (M, v, j) { return j.mode === '4rm'; }, aide: [2, 'Le bouton 2RM'] }, { t: 'Allez', pts: [{ s: 20 }] }] }); v = papier(0, 0); k = { mode: '2rm', gaz: 0.5, gamme: 'H' };
  d = attend(M, v, 3, k); r = M.etape; attend(M, v, 0.1); verifie(r === 0 && M.etape === 1 && /Le bouton/.test(d.join()), 'une leçon attend le geste, et finit par souffler', d.join(' / '));

  /* ce que l'on pose s'enlève ; ce que l'on quitte se rend */
  S = QS.essai({ nature: 6 }); fiche({ objets: [{ genre: 'rondin', s: 20, e: 0, cap: 0, a: 3, b: 0.2 }, { forme: 'dalle', s: 40, e: 0, cap: 0, a: 2, b: 0.4, c: 1.5, nature: 0 }] }); M = QM.creer('essai', S, {}); delete DEFS.essai; h = [S.hauteur(0, -20), S.hauteur(0, -40)]; M.detruire();
  verifie(h[0] > 0.2 && h[1] > 0.2 && S.hauteur(0, -20) === 0 && S.hauteur(0, -40) === 0, 'les obstacles posés disparaissent avec elle', h.map(function (x) { return f(x * 100, 0) + ' cm'; }).join(', '));

  /* la bosse à sauter, sur un sol penché : on y monte, on en descend, sans marche nulle part */
  S = QS.essai({ hauteur: function (x, z) { return 0.05 * x - 0.04 * z; }, nature: 6 }); fiche({ objets: [{ genre: 'table', s: 30, a: 2.6, b: 0.75, c: 5, plat: 1, nature: 6 }] }); M = QM.creer('essai', S, {}); delete DEFS.essai;
  for (h = [0, 0], k = -7; k < 7; k += 0.05) for (m = -1; m <= 1; m += 0.5) { d = S.hauteur(m, -30 + k) - 0.05 * m + 0.04 * (-30 + k); h[0] = Math.max(h[0], d); h[1] = Math.max(h[1], Math.abs(S.hauteur(m, -30 + k + 0.05) - S.hauteur(m, -30 + k))); } M.detruire();
  verifie(h[0] > 0.7 && h[0] < 0.95 && h[1] < 0.10 && S.hauteur(0, -30) === 0.04 * 30, 'une bosse à sauter : posée sur la pente, sans marche au pied ni au sommet', f(h[0] * 100, 0) + ' cm, la plus haute arête ' + f(h[1] * 100, 0) + ' cm');

  /* un pont : dessous, les portes sont dans le lit ; dessus, sur le tablier */
  d = { hauteur: function (x, z) { return z > -20 || z < -80 ? 6 : 0; }, nature: 6, ponts: [{ nom: 'essai', x1: 0, z1: -20, y1: 6, x2: 0, z2: -80, y2: 6, largeur: 5 }] };
  h = [false, true].map(function (p) { var M = partie({ pont: p }, d), y = M.zones[0].y; M.detruire(); return y; });
  verifie(h[0] === 0 && Math.abs(h[1] - 6) < 0.05, 'un pont : la fiche dit si l’on passe dessus, et les portes s’y posent', 'dessous ' + f(h[0]) + ' m, dessus ' + f(h[1]) + ' m');

  /* la reprise, avec une vraie machine */
  M = partie(); S = M.S; v = QP.creer('sanglier', S, { x: 0, z: 0, cap: 0 }); k = papier(0, 0); mene(M, k, 0, -13, 4); r = M.reprise; v.x = 6; v.z = -40; M.reprendre(v); for (h = {}, m = 0; m < 60; m++) { QP.aider(v, { direction: 0, gaz: 0, freins: 0, mode: '4rm', gamme: 'H', penche: { avant: 0, cote: 0 } }, { niveau: 'assiste' }, DT, h); QP.pas(v, h, DT); }
  verifie(Math.abs(v.x - r.x) < 0.3 && Math.abs(v.z - r.z) < 0.5 && v.auSol === 4 && Math.abs(v.vitesse) < 0.2 && M.n.reprises === 1 && M.penalites === 0 && M.passage === 1, 'la reprise repose la machine au dernier passage, sans rien reprendre d’autre');

  /* le menu comprend ce qu'on lui rend */
  k = { type: 'fin', mission: 'trial-1', reussi: true, etoiles: [1, 1, 0], temps: 81.25, penalites: 5, distance: 140, quitte: false, stats: M.resultat().stats, fantome: '', vehicule: 'sanglier' }; r = menu._resultat(k);
  verifie(r && r.reussi && r.etoiles.join('') === '110' && r.temps === 81.25 && Object.keys(M.resultat()).every(function (c) { return c in r; }), 'le menu lit chaque ligne du bilan', Object.keys(M.resultat()).join(', '));
}

/* ================================================================== 4. ce que l'on porte */

function charges() {
  var C, v, k, a, b, h;
  titre('Ce que l’on porte');
  function dure(C, v, t, chaque) { for (var k = 0; k < t / DT; k++) { if (chaque) chaque(k * DT); C.maj(v, DT); v.evenements.length = 0; } return C; }
  C = QM.chargement(DEFS.berger.charge); v = papier(0, 0); dure(C, v, 3); a = C.n; v.roulis = 22; dure(C, v, 20); b = C.n; v.roulis = 32; dure(C, v, 1); k = C.n; h = dure(C, v, 5).n;
  verifie(a === C.plein && b === C.plein && k === C.plein && h < C.plein && h > 0 && C.tombees.length === C.plein - h, 'le foin tient en dévers à 22° ; à 32°, il glisse, puis lâche une botte après l’autre', C.plein + ' bottes, ' + k + ' au bout d’une seconde, ' + h + ' au bout de six'); a = C.kg;
  verifie(Math.abs(a - DEFS.berger.charge.kg * C.n / C.plein) < 0.01, 'et la machine s’allège d’autant');
  C = QM.chargement(DEFS.citerne.charge); v = papier(0, 0); dure(C, v, 5); a = C.n; dure(C, v, 3, function () { v.v.z -= 1.2 * DT; }); b = C.n; h = C.penche.z; dure(C, v, 1.2, function () { v.v.z += 5 * DT; }); dure(C, v, 3);
  verifie(a === C.plein && a - b < 1 && h > 0.05 && b - C.n > 3, 'l’eau penche quand on accélère ; un grand coup de frein la jette dehors', f(a - b) + ' l perdus en douceur, ' + f(b - C.n) + ' d’un coup de frein');
  function coup(debout) { var C = QM.chargement(DEFS.colis.charge), v = papier(0, 0), k; v.pilote.debout = debout; dure(C, v, 0.5); for (k = 0; k < 6; k++) { dure(C, v, 0.05, function () { v.v.y += 55 * DT; }); dure(C, v, 0.4, function () { v.v.y *= 0.5; }); } return C.sante; }
  a = coup(0); b = coup(1); verifie(a < 0.9 && b > a + 0.05, 'le colis craint les coups ; debout, les jambes les prennent', 'assis ' + f(a * 100, 0) + ' %, debout ' + f(b * 100, 0) + ' %');
}

/* ================================================================== 5. les mains : tenir au frein, partir en côte */

function mains() {
  function essai(pente, j, tenir, t) {
    var S = QS.essai({ nature: 6, hauteur: function (x, z) { return -z * pente; } }), v = QP.creer('sanglier', S, { x: 0, z: 0, cap: 0 }), o = {}, k, q, bas = 0, z0; for (k = 0; k < 60; k++) { q = { direction: 0, gaz: 0, freins: 0, parking: true, mode: '4rm', gamme: 'H', penche: { avant: 0, cote: 0 } }; QP.aider(v, q, { niveau: 'assiste', boite: 'auto' }, DT, o); QP.pas(v, o, DT); } z0 = v.z;
    for (k = 0; k < t / DT; k++) { q = { direction: 0, gaz: j.gaz, freins: j.freins, arriere: false, mode: '4rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0 }; if (tenir) QM.tenir(v, q); QP.aider(v, q, { niveau: 'assiste', boite: 'auto' }, DT, o); QP.pas(v, o, DT); bas = Math.max(bas, v.z - z0); }
    return { bas: bas, haut: z0 - v.z };
  }
  var a = essai(0, { gaz: 0, freins: 1 }, false, 4), b = essai(0, { gaz: 0, freins: 1 }, true, 4), c = essai(0.3, { gaz: 0, freins: 1 }, true, 4), d = essai(0.3, { gaz: 0.9, freins: 0 }, true, 5);
  titre('Tenir la machine');
  verifie(a.bas > 1 && b.bas < 0.1, 'le frein tenu à l’arrêt recule ; un conducteur qui veut seulement s’arrêter reste là', f(a.bas) + ' m contre ' + f(b.bas, 2));
  verifie(c.bas < 0.25, 'dans une pente à 30 %, il la tient', f(c.bas * 100, 0) + ' cm'); verifie(d.haut > 3 && d.bas < 0.6, 'et repart sans se laisser descendre', f(d.haut) + ' m plus haut, ' + f(d.bas * 100, 0) + ' cm perdus');
}

/* ================================================================== 6. les rivaux : de vrais conducteurs */

function rivaux() {
  var M = partie({ compte: 1.5, ligne: [[1000, 1000], '1000,980 1002,960 1006,940 1012,920 1012,900 1008,880'], etapes: [{ t: 'Jusqu’au bout', pts: [{ s: -4, l: 6 }] }], rivaux: [
    { nom: 'Un', id: 'sanglier', couleur: 1, s: 6, e: -2, niveau: 0.35 }, { nom: 'Deux', id: 'sanglier', couleur: 2, s: 6, e: 2, niveau: 0.6 }, { nom: 'Trois', id: 'sauterelle', couleur: 3, s: 12, e: 0, niveau: 0.85 }] }), v = papier(0, 0), saut = 0, tot = 0, vite = 0, t, x, z, l, avant;
  titre('Les rivaux');
  M.placer(); l = M.adversaires; avant = l.map(function (a) { return [a.v.x, a.v.z]; });
  verifie(l.length === 3 && M.autres.length === 3 && l.every(function (a) { return a.v && a.v.roues.length === 4 && a.v !== v; }), 'trois machines, avec la même conduite que la nôtre', l.map(function (a) { return a.nom + ' en ' + a.id; }).join(', '));
  for (t = 0; t < 45 && !l.every(function (a) { return a.arrive; }); t += DT) {
    l.forEach(function (a, k) { x = a.v.x; z = a.v.z; a.px = x; a.pz = z; }); M.conduire(DT, v); M.maj(v, J0, DT);
    l.forEach(function (a) { var d = Math.sqrt((a.v.x - a.px) * (a.v.x - a.px) + (a.v.z - a.pz) * (a.v.z - a.pz)), vit = Math.sqrt(a.v.v.x * a.v.v.x + a.v.v.z * a.v.v.z); saut = Math.max(saut, d - vit * DT * 1.6 - 0.02); vite = Math.max(vite, vit); });
    if (M.compte > 0) l.forEach(function (a, k) { tot = Math.max(tot, Math.abs(a.v.x - avant[k][0]) + Math.abs(a.v.z - avant[k][1])); });
  }
  verifie(tot < 0.12, 'personne ne part avant l’heure', f(tot * 100, 0) + ' cm'); verifie(saut <= 0 && vite < 20, 'ni bond ni coup de pouce', f(vite * 3.6, 0) + ' km/h au plus');
  verifie(l.every(function (a) { return a.arrive > 0; }) && l[2].arrive < l[0].arrive - 1, 'tous arrivent, et le meilleur devant', l.map(function (a) { return a.nom + ' ' + f(a.arrive) + ' s'; }).join(', '));
  verifie(M.place === 4, 'la place se lit sur le tracé'); M.detruire();
}

/* ================================================================== 7. ailleurs : autre carte, autre machine, simple balade */

function ailleurs() {
  titre('Les sorties libres');
  return O.monde('barnabe', {}).then(function (S) {
    var a = QM.creer('speciale-esterel', S, {}), M = QM.creer({ libre: { jeu: 'chrono', parcours: 'speciale-barnabe', vehicule: 'grillon' } }, S, {}), B = QM.creer({ libre: { jeu: 'balade', depart: S.departs[1].id, vehicule: 'sauterelle' } }, S, {}), v, d;
    verifie(a === null && QM.creer('nulle-part', S, {}) === null, 'une mission d’une autre carte, ou inconnue : rien');
    verifie(M && M.vehicule === 'grillon' && M.depart.mode === '2rm' && M.genre === 'chrono' && M.passages.length > 8 && M.or > 0 && M.libre, 'un parcours chronométré se court avec une autre machine', M.passages.length + ' portes, or en ' + f(M.or) + ' s'); M.detruire();
    v = papier(B.depart.x, B.depart.z, B.depart.cap); B.maj(v, J0, DT); d = mene(B, v, v.x + 20, v.z, 5);
    verifie(Math.abs(B.depart.x - S.departs[1].x) < 0.01 && !d.length && B.cible === null && B.etat === 'encours' && B.objectifs.length === 1 && B.resultat(true).distance === 20, 'une balade : le départ choisi, et le silence');
    verifie(QM.sol('nulle-part') === null && QM.sol({ libre: { jeu: 'balade' } }) === null && QM.sol('treuil').bourbiers.length === 1, 'et le sol sait d’avance ce qu’il doit préparer');
  });
}

/* ================================================================== 8. les leçons : l'échec avant la solution */

/* la mission jouée d'une certaine façon : jusqu'où va-t-on ? */
function autrement(id, mode, gamme, duree, plus) {
  var loin = 0; return O.jouer(id, { duree: duree, garde: true, pilote: function (P) { P.vases = []; P.geste = function (P, dt) { P.force = mode; P.forceG = gamme; return plus ? plus(P, dt) : false; }; }, chaque: function (M) { loin = Math.max(loin, M.avance); } }).then(function (B) { B.loin = loin; B.part = loin / B.ligne; return B; });
}
function dit(B) { return (B.etat === 'gagne' ? 'passe en ' + f(B.temps, 0) + ' s' : 'planté à ' + f(B.loin, 0) + ' m sur ' + f(B.ligne, 0)) + ', ' + f(B.n.patine, 0) + ' s à patiner'; }
function lecons() {
  titre('Les leçons : l’échec avant la solution');
  return suite([
    function () { return autrement('quatre-roues', '2rm', 'H', 40).then(function (B) { verifie(B.etat !== 'gagne' && B.part < 0.5 && B.n.patine > 3, 'la montée en deux roues : ça patine, ça ne monte pas', dit(B)); }); },
    function () { return autrement('quatre-roues', '4rm', 'H', 90).then(function (B) { verifie(B.etat === 'gagne' && !B.reprises, 'en quatre, elle monte', dit(B)); }); },
    function () { return autrement('ponts-croises', '4rm', 'L', 35).then(function (B) { verifie(B.etat !== 'gagne' && B.part < 0.5, 'les ponts croisés, différentiel ouvert : une roue tourne dans le vide', dit(B)); }); },
    function () { return autrement('ponts-croises', 'bloque', 'L', 90).then(function (B) { verifie(B.etat === 'gagne' && !B.reprises, 'bloqués, ils passent', dit(B)); }); },
    function () { return autrement('bourbier', '2rm', 'H', 40).then(function (B) { verifie(B.etat !== 'gagne' && B.part < 0.5, 'la vase en deux roues : elle s’enterre', dit(B)); }); },
    function () { return autrement('treuil', '4rm', 'H', 16).then(function (B) { verifie(B.etat !== 'gagne' && B.loin < 23.5, 'plantée dans la vase, gaz à fond en quatre roues : elle creuse', dit(B)); }); },
    function () { return autrement('treuil', 'bloque', 'L', 16, function (P) { P.j.mode = 'bloque'; P.j.gamme = 'L'; P.j.gaz = 0.8; return true; }).then(function (B) { verifie(B.etat !== 'gagne' && B.loin < 23.5, 'tout bloqué, en courte : elle creuse encore', dit(B)); }); },
    function () { return O.jouer('treuil', {}).then(function (B) { verifie(B.etat === 'gagne' && B.etoiles.join('') === '111' && B.stats.treuil, 'au treuil, elle sort', f(B.temps, 0) + ' s'); }); },
    function () {      /* la descente : un filet de gaz pour partir, puis l'on ne touche plus à rien ; l'allure tenue par le moteur seul, de 6 à 14 m */
      function descend(gamme) {
        var a = 0, b = 0;
        return O.jouer('gamme-courte', { duree: 24, garde: true, pilote: function (P) { P.geste = function (P, dt) { P.C.agir(P.v, P.j, dt); P.j.gaz = P.C.s < 3 ? 0.3 : 0; P.j.freins = 0; P.j.mode = '4rm'; P.j.gamme = gamme; return true; }; },
          chaque: function (M, v, P, S, t) { if (!a && P.C.s >= 6) a = t; if (!b && P.C.s >= 14) b = t; } }).then(function () { return b ? 8 / (b - a) * 3.6 : 0; });
      }
      return descend('H').then(function (H) { return descend('L').then(function (L) { verifie(L > 1 && H > 1.8 * L, 'la descente sans toucher aux freins : la courte retient, la longue file', f(L) + ' km/h contre ' + f(H)); }); });
    }
  ], function (g) { return g(); });
}

/* ================================================================== 9. le conducteur simulé joue tout */

function chapitre(nom) {
  var ids = O.menu().MISSIONS.filter(function (m) { return nom === m.id || m.chapitre === nom; }).map(function (m) { return m.id; }), T = 0;
  if (!ids.length) { console.log('partie inconnue : ' + nom); process.exit(1); }
  titre('Le conducteur simulé : ' + nom);
  return suite(ids, function (id) {
    return O.jouer(id, {}).then(function (B) {
      var bosses = (DEFS[id].objets || []).filter(function (o) { return o.genre === 'table'; }), t = B.temps, r = QM.TEMPS[id] || 0, faux = [], q = B.objectifs.filter(function (o) { return o.tenu !== true; }).map(function (o) { return o.texte; }); T += B.calcul;
      if (B.etat !== 'gagne') faux.push('pas au bout, ' + f(B.distance, 0) + ' m' + (B.cause ? ' : ' + B.cause : '')); else if (q.length) faux.push('étoile perdue : ' + q.join(', '));
      if (B.reprises) faux.push(B.reprises + ' reprise(s)'); if (B.n.tonneaux) faux.push('renversé');
      if (B.sauts.length < bosses.length) faux.push('une bosse à sauter, et il ne décolle pas');
      if (!r) faux.push('aucun temps de référence'); else if (t > r * 1.08) faux.push('plus lent que l’or (' + f(r * 1.08) + ' s)'); else if (t < r * 0.85) faux.push('bien plus rapide que le temps retenu (' + r + ' s) : recaler');
      verifie(!faux.length, id + ' : ' + f(t) + ' s, ' + B.distance + ' m, étoiles ' + B.etoiles.join(''), faux.length ? faux.join(' ; ') : 'or ' + f(r * 1.08) + ', ' + f(B.vmax, 0) + ' km/h au plus, penche de ' + f(Math.abs(B.penche), 0) + '°' + (bosses.length ? ', sauts de ' + B.sauts.map(function (s) { return f(s[1]); }).join(' et ') + ' m' : ''));
    });
  }).then(function () { console.log('       ' + f(T, 0) + ' s de calcul'); });
}

/* ================================================================== 10. tout, en plusieurs processus */

/* du plus long au plus court : le dernier processus finit avec les autres */
var PARTIES = ['tour-plateau', 'rivaux', 'lecons', 'trial', 'secours', 'speciale-barnabe', 'speciale-esterel', 'franchir', 'ecole', '', 'remontee', 'balcon', 'speciale-esteron', 'nuit-monges'];
function tout(n) {
  var file = PARTIES.slice(), rate = 0, somme = 0, cp = require('child_process');
  return new Promise(function (fini) {
    var enCours = 0;
    function suivante() {
      if (!file.length) { if (!enCours) fini(); return; }
      var p = file.shift(), s = ''; enCours++;
      var c = cp.spawn(process.execPath, [__filename].concat(p ? [p] : []), { env: process.env }); c.stdout.on('data', function (d) { s += d; }); c.stderr.on('data', function (d) { s += d; });
      c.on('close', function (code) { var m = /(\d+) réussis, (\d+) ratés/.exec(s); enCours--; if (m) { somme += +m[1]; rate += +m[2]; } if (code && !(m && +m[2])) rate++; process.stdout.write(s.replace(/\n[^\n]*réussis[^\n]*\n(\n[^\n]*)*$/, '\n')); suivante(); });
    }
    for (var k = 0; k < n; k++) suivante();
  }).then(function () { ok = somme; for (var k = 0; k < rate; k++) rates.push('voir plus haut'); });
}

/* ================================================================== */

function fin() {
  console.log('\n' + ok + ' réussis, ' + rates.length + ' ratés, ' + f((Date.now() - T0) / 1000, 0) + ' s'); if (rates.length) { console.log(rates.join('\n')); process.exit(1); }
}
var P = Promise.resolve();
if (!ARG) P = P.then(tables).then(regles).then(charges).then(mains).then(rivaux).then(ailleurs).then(lieux);
else if (ARG === 'tout') P = P.then(function () { return tout(Math.max(1, +process.argv[3] || 4)); });
else if (ARG === 'lecons') P = P.then(lecons);
else P = suite(process.argv.slice(2), chapitre);
P.then(fin, function (e) { console.error(e && e.stack || e); process.exit(1); });
