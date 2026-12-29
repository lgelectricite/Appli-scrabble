/*
 * Crampons — les missions (js/sim/quad-missions.js ; docs/JEU-QUAD.md, § 8) : les textes, les lieux, les règles, puis un conducteur simulé qui joue
 * tout, avec la vraie conduite et le vrai sol (tests/outils/pilote-quad.js).
 *
 *   node tests/test_quad_missions.js            la partie rapide : textes et tables, chaque porte à sa place, les règles du jeu, les chargements, les rivaux
 *   node tests/test_quad_missions.js lecons     l'échec avant la solution, dans les trois aides : en deux roues ça patine, en quatre ça monte ; pont ouvert, pont bloqué…
 *   node tests/test_quad_missions.js chocs      dans une course, qui a touché qui
 *   node tests/test_quad_missions.js trial      un chapitre joué en entier : ecole, franchir, randonnee, chronos, secours, trial ; ou une seule mission
 *   node tests/test_quad_missions.js debutants [n]   n débutants (12) dans la première leçon ; reprises : « Dernier passage » en pleine action, « Repartir » en remorquage ; fond : le pouce collé aux gaz ;
 *                                               or : le bon joueur qui s’applique a le temps d’or, le conducteur prudent non (IDS=a,b : ces missions-là)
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
/* tout ce qu'une mission peut dire : étapes, leur autre texte, passages, mots du pays, conseils du moniteur */
function phrases(D, conseils) {
  var l = []; D.etapes.forEach(function (e) { if (conseils !== true) { l.push(e.t); if (e.sinon) l.push(e.sinon.t); (e.pts || []).forEach(function (p) { if (p.dit) l.push(p.dit); }); } if (conseils !== false) (e.conseils || []).forEach(function (c) { l.push(c.t); }); });
  if (conseils !== true) (D.notes || []).forEach(function (n) { l.push(n.t); }); return l;
}
/* ce qu'aucun pouce ne peut faire : en assisté, le pilote se penche et se lève tout seul, et le câble choisit son arbre */
var IMPOSSIBLE = /corps vers|penchez-vous|penché en avant|penchez le corps|debout|repose-pieds|levez-vous|visez l’arbre/i;
function tables() {
  var menu = O.menu(), M = menu.MISSIONS, faux = [], longs = [], n = 0, src = require('fs').readFileSync(process.env.QUAD_MISSIONS || require('path').join(__dirname, '..', 'js', 'sim', 'quad-missions.js'), 'utf8');
  titre('Les tables et les textes');
  verifie(IDS.join() === M.map(function (m) { return m.id; }).join(), 'les missions du menu, et elles seules, dans le même ordre', IDS.length + ' missions');
  function lire(id, t, max) { var q; n++; if (!t) { faux.push(id + ' : texte vide'); return; } q = typo(t); if (q) faux.push(id + ', ' + q + ' : ' + t); if (t.length > max) longs.push(id + ' (' + t.length + ') : ' + t); }
  IDS.forEach(function (id) {
    var D = DEFS[id];
    phrases(D).forEach(function (t) { lire(id, t, 58); });
    D.buts.forEach(function (b) { lire(id, QM.texteBut(id, b), 45); });
    if (D.buts.length !== 2) faux.push(id + ' : ' + (D.buts.length + 1) + ' étoiles');
    if (D.etapes.length < 1 || D.etapes.length > 7) faux.push(id + ' : ' + D.etapes.length + ' étapes');
  });
  verifie(!faux.length, 'trois étoiles, une à sept étapes, des phrases bien ponctuées', faux.length ? faux.join(' ; ') : n + ' textes');
  verifie(!longs.length, 'chacun tient en deux lignes dans la fiche (58 signes au plus)', longs.join(' ; '));
  faux = []; IDS.forEach(function (id, i) { phrases(DEFS[id]).concat(M[i].conseil).forEach(function (t) { if (IMPOSSIBLE.test(t)) faux.push(id + ' : ' + t); }); });
  verifie(!faux.length, 'rien n’est demandé que le pouce ne sache faire : le pilote se penche et se lève tout seul', faux.join(' ; '));
  faux = M.filter(function (m) { return m.id !== 'nuit-monges' && !(m.heure > 6.9 && m.heure <= 18.25); }).map(function (m) { return m.id + ' à ' + m.heure + ' h'; });
  verifie(!faux.length, 'le jour est levé, et le soleil encore au-dessus de l’horizon : l’heure ne bouge pas pendant une mission', faux.join(', '));
  faux = IDS.filter(function (id) { return !(QM.TEMPS[id] > 15 && QM.TEMPS[id] < 720); });
  verifie(!faux.length, 'le conducteur simulé a chronométré chacune : l’étoile de temps en découle', faux.length ? 'sans temps : ' + faux.join(', ') + ' ; node tests/outils/pilote-quad.js recaler' : '');
  faux = IDS.filter(function (id) { return QM.chronometre(DEFS[id]) ? !(QM.ORS[id] > 0.5 * QM.TEMPS[id] && QM.ORS[id] < 1.1 * QM.TEMPS[id]) : QM.ORS[id]; });
  verifie(!faux.length, 'et là où le temps compte, et là seulement, il y a un temps d’or', faux.length ? faux.join(', ') : Object.keys(QM.ORS).length + ' temps d’or');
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
/*
 * Deux choses que le conducteur simulé, lui, ne verrait pas : il suit le tracé, et ne se fait jamais reposer ailleurs.
 *   droites   à l'école, un débutant vise la porte suivante, tout droit : ce chemin-là n'est pas plus raide que la leçon elle-même, et la toute première est douce ;
 *   repères   « Repartir » repose la machine quelques mètres plus haut : la mission sait encore où elle en est, même là où le tracé se croise ou se longe ;
 *   côtés     quand le jeu annonce un virage à gauche, le premier vrai virage, ou le plus fort de ceux qui suivent, tourne à gauche ; et quand il dit le vide à droite, le sol y descend
 */
function reperes() {
  var pentes = [], perdus = [], sauts = 0, envers = [], annonces = 0, roches = [], vides = 0;
  titre('Tout droit d’une porte à l’autre, et reposé plus haut');
  return suite(IDS, function (id) {
    return O.mondeDe(id).then(function (S) {
      var M = QM.creer(id, S, { ms: 1e9 }), L = M.ligne, v = papier(M.depart.x, M.depart.z), o = {}, a = M.depart, propre = 0, pire = 0, ou = '', s;
      function raide(x, z, u, w) { return Math.abs(Math.atan((S.base(x + u * 0.65, z + w * 0.65) - S.base(x - u * 0.65, z - w * 0.65)) / 1.3)) * 57.3; }
      if (M.genre === 'ecole') {
        /* une pierre cachée dans l’herbe, à deux mètres de la ligne, a couché un débutant dans sa toute première leçon (27 décembre 2026) */
        for (s = 0; s < L.long; s += 2) { L.en(s, o); if (S.pistePres(o.x, o.z, 0.5, {})) continue; vides++; [-1, 0, 1].forEach(function (i) { [-1, 0, 1].forEach(function (j) { S.rochesDe(Math.floor((o.x - S.x0) / 32) + i, Math.floor((o.z - S.z0) / 32) + j).forEach(function (r) { if (Math.sqrt((r.x - o.x) * (r.x - o.x) + (r.z - o.z) * (r.z - o.z)) < 6.5 && roches.length < 9) roches.push(id + ' à ' + s + ' m : ' + f(r.x - S.x0, 0) + ' ; ' + f(r.z - S.z0, 0)); }); }); }); }
        for (s = 1; s < L.long; s++) { L.en(s, o); propre = Math.max(propre, raide(o.x, o.z, Math.sin(o.cap / 57.3), -Math.cos(o.cap / 57.3))); }
        M.passages.forEach(function (p, i) {
          var d = Math.sqrt((p.x - a.x) * (p.x - a.x) + (p.z - a.z) * (p.z - a.z)), u = (p.x - a.x) / d, w = (p.z - a.z) / d, k, q;
          for (k = 1; d < 60 && k < d - 1; k += 0.5) { q = raide(a.x + u * k, a.z + w * k, u, w); if (q > pire) { pire = q; ou = 'avant la porte ' + (i + 1) + ', en ' + f(a.x + u * k - S.x0, 0) + ' ; ' + f(a.z + w * k - S.z0, 0); } }
          a = p;
        });
        if (pire > (id === IDS[0] ? 15 : propre + 5)) pentes.push(id + ' : ' + f(pire, 0) + '° ' + ou + ' (le tracé : ' + f(propre, 0) + '°)'); else pentes[id] = f(pire, 0) + '°';
      }
      (DEFS[id].notes || []).map(function (n) { return [n.s, n.t]; }).concat(DEFS[id].etapes.map(function (e, i) { var k = 0; while (k < M.passages.length && M.passages[k].etape < i) k++; return [k ? M.passages[k - 1].s : 0, e.t]; })).forEach(function (n) {
        var t = n[1], c = /à droite/i.test(t) ? 1 : /à gauche/i.test(t) ? -1 : 0, k, a, fort = 0, tot = 0, bas = 0;
        if (!c || !/virage|épingle|carrefour|vide|^à (gauche|droite) (en|dans)|^à (gauche|droite), maintenant/i.test(t)) return;
        if (/vide à/.test(t)) { c = /vide à droite/.test(t) ? 1 : -1; for (k = 14; k <= 62; k += 2) { L.en(n[0] + k, o); a = o.cap / 57.3; bas += (S.base(o.x + Math.cos(a) * 4, o.z + Math.sin(a) * 4) - S.base(o.x - Math.cos(a) * 4, o.z - Math.sin(a) * 4)) / 25; } fort = -bas * 20; }
        else for (k = 0; k <= 96 && n[0] + k + 24 <= L.long; k += 2) { a = ((L.en(n[0] + k + 24, o).cap - L.en(n[0] + k, {}).cap) % 360 + 540) % 360 - 180; if (Math.abs(a) > Math.abs(fort)) fort = a; if (!tot && Math.abs(a) > 25) tot = a; }
        annonces++; if (c * fort < 20 && c * tot < 20) envers.push(id + ' à ' + f(n[0], 0) + ' m, « ' + t + ' » : ' + f(fort, 0));
      });
      /* en avant, elle roule, et vite ; en arrière, elle saute, comme avec « Repartir ». (Au treuil, c'est interdit, et tout près du départ, on y retourne : d'autres règles, vues plus haut) */
      function va(s, recule) { L.en(s, o); v.x = o.x; v.z = o.z; v.v.z = recule ? 0 : 600; if (recule) M.sansSecours = false; M.maj(v, J0, DT); M.message(); sauts++; if (Math.abs(M.avance - s) > 3 && perdus.length < 9) perdus.push(id + ' à ' + s + ' m : on se croit à ' + f(M.avance, 0)); }
      M.compte = 0; M.maj(v, J0, DT); a = M.avance; for (s = Math.max(4, Math.ceil(a)); s < L.long - 2 && M.etat === 'encours'; s += 4) { va(s); if (s > a + 12 && M.etat === 'encours') { va(s - 8, true); va(s); } }
      if (M.n.dors) perdus.push(id + ' : « Hors du parcours », ' + M.n.dors + ' fois'); M.detruire();
    });
  }).then(function () {
    verifie(!roches.length && vides > 100, 'à l’école, hors des pistes, pas une roche à six mètres de la ligne', roches.length ? roches.join(' ; ') : f(2 * vides, 0) + ' m regardés');
    verifie(!pentes.length, 'à l’école, de porte en porte, tout droit : rien de plus raide que la leçon', pentes.length ? pentes.join(' ; ') : Object.keys(pentes).map(function (k) { return k + ' ' + pentes[k]; }).join(', '));
    verifie(annonces > 12 && !envers.length, 'ce que le jeu annonce à gauche ou à droite l’est vraiment', envers.length ? envers.join(' ; ') : annonces + ' annonces');
    verifie(!perdus.length, 'reposé huit mètres plus haut, n’importe où : la mission ne s’y perd jamais', perdus.length ? perdus.join(' ; ') : sauts + ' fois');
  });
}
/* chaque conseil du moniteur finit par se dire : à qui reste planté là, les roues tournant dans le vide ou non, en deux roues ou en quatre, en longue ou en courte ; à qui attend, à qui se laisse emporter, et à qui ne recule plus */
function souffles() {
  var muets = [], n = 0, ETATS = [];
  [0, 0.8].forEach(function (patine) { ['2rm', '4rm', 'bloque'].forEach(function (mode) { ['L', 'H'].forEach(function (gamme) { ETATS.push([patine, mode, gamme, 0.5, 0]); }); }); }); ETATS.push([0, '2rm', 'L', 0, 0], [0, '2rm', 'L', 0, 2.5], [0, '4rm', 'L', 0.5, 0, 'R'], [0, 'bloque', 'L', 0, 0, 0, true]);
  titre('Le moniteur');
  return suite(IDS.filter(function (id) { return DEFS[id].etapes.some(function (e) { return e.conseils; }); }), function (id) {
    return O.mondeDe(id).then(function (S) {
      DEFS[id].etapes.forEach(function (e, i) {
        if (!e.conseils) return;
        var d = [], lieux = [-1, -2, -3]; ((DEFS[id].sol || {}).bourbiers || []).forEach(function (b) { lieux.push([b, b.L / 2 + 3], [b, 0]); });      /* juste après la porte, juste avant la suivante, et six mètres trop loin ; et, s'il y a de la vase, devant elle et dedans */
        lieux.forEach(function (ou) { ETATS.forEach(function (E) {
          if (e.conseils.every(function (c) { return d.indexOf(c.t) >= 0; })) return;
          var M = QM.creer(id, S, { ms: 1e9 }), k = 0, v, o = {}; while (k < M.passages.length && M.passages[k].etape < i) k++;
          M.ligne.en(ou[0] ? M.ligne.proche(S.x0 + ou[0].x, S.z0 + ou[0].z, 0, 0, 1e9) - ou[1] : ou < -1 && M.passages[k] ? Math.min(M.passages[k].s + (ou < -2 ? 6 : -2), M.ligne.long) : k ? M.passages[k - 1].s + 4 : 4, o);
          M.retrouver({ passage: k, etape: i, temps: 1, penalites: 0, distance: 0, n: {}, reprise: { x: o.x, z: o.z, s: o.s }, etats: M.passages.map(function () { return 'avenir'; }), tenus: [null, null, null], des: [], zero: [0, 0], note: 99, charge: null });
          v = papier(o.x, o.z, o.cap); v.vitesse = E[4]; v.boite.gamme = E[2]; if (E[5]) v.boite.rapport = E[5]; if (E[6]) v.treuil = { cable: 6, force: 0 }; v.transmission.mode = E[1]; v.roues.forEach(function (r) { r.patine = E[0]; });
          d = d.concat(attend(M, v, 9, { direction: 0, gaz: E[3], freins: 0, mode: E[1], gamme: E[2], penche: {} })); M.detruire();
        }); });
        e.conseils.forEach(function (c) { n++; if (d.indexOf(c.t) < 0) muets.push(id + ' : ' + c.t); });
      });
    });
  }).then(function () {
    verifie(!muets.length, 'chacun de ses conseils finit par se dire', muets.length ? muets.join(' ; ') : n + ' conseils');
    return O.mondeDe('treuil');
  }).then(function (S) {
    /* la fosse du treuil : elle s'en arrache sans le câble, y retombe, et le câble finit par servir ; il le lâche, le pouce levé, et il est encore planté. À chaque fois, le bandeau doit dire ce qu'il faut faire là */
    var M = QM.creer('treuil', S, { ms: 1e9 }), v = papier(M.depart.x, M.depart.z, M.depart.cap), o = {}, l = [], cable = { cable: 6, force: 900 };
    function va(s, vit) { M.ligne.en(s, o); mene(M, v, o.x, o.z, vit); }
    function ici(t, gaz) { attend(M, v, t, { direction: 0, gaz: gaz, freins: 0, mode: 'bloque', gamme: 'L', penche: {} }); l.push(M.etapes[M.etape].texte); }
    ici(3, 1); va(25.6, 2); ici(0.5, 0.3); va(22, -2); ici(3, 1); v.treuil = cable; ici(1, 0); v.treuil = null; ici(3, 0); v.treuil = cable; va(27.3, 1); ici(0.5, 0); v.treuil = null; ici(0.5, 0); M.detruire();
    verifie([/^Touchez Treuil/, /^Elle s’arrache/, /touchez Treuil/, /^Tenez ce bouton/, /touchez Treuil/, /^Au sec. Un toucher/, /^La piste/].every(function (r, i) { return r.test(l[i]); }), 'sorti de la fosse sans le treuil, puis retombé dedans : on redit de le toucher', l.join(' ; '));
  });
}
/* une partie finie rend son terrain : trente mégaoctets que rien ne doit retenir */
function memoire() {
  require('v8').setFlagsFromString('--expose_gc');
  var ramasse = require('vm').runInNewContext('gc'), temoin, k = 0;
  (function () {
    var P = [{ pts: [0, 0, 100, 0], longueur: 100, largeur: 3 }, { pts: [100, 0, 100, 100], longueur: 100, largeur: 3 }], S = { id: 'x', carte: { x: 1 }, x0: 0, z0: 0, pistes: P,
      surPiste: function (q, s, o) { o.x = q ? 100 : s; o.z = q ? s : 0; o.s = s; o.largeur = 3; return o; },
      pistePres: function (x, z, r, o) { o.piste = x < 99 ? 0 : 1; o.s = x < 99 ? x : z; o.ecart = 0; o.largeur = 3; return o; } };
    temoin = new WeakRef(S.carte); QM.ligne(S, [[10, 0], [100, 80]]);
  })();
  return new Promise(function (oui) {
    (function tour() { ramasse(); if (++k < 4) { setTimeout(tour, 10); return; } verifie(!temoin.deref(), 'une partie finie rend son terrain : la réserve des pistes ne le retient pas'); oui(); })();
  });
}

/* ================================================================== 3. les règles, sur un sol d'essai et avec une machine de papier */

/* une machine qui va où l'on veut : tout ce que M.maj regarde, et rien d'autre */
function papier(x, z, cap) {
  return { x: x, y: 0, z: z, cap: cap || 0, vitesse: 0, v: { x: 0, y: 0, z: 0 }, tangage: 0, roulis: 0, roues: [0, 1, 2, 3].map(function () { return { contact: true, patine: 0 }; }), auSol: 4, air: 0, racle: 0, retourne: 0, evenements: [], treuil: null,
    eau: { profondeur: 0 }, boite: { gamme: 'H', rapport: 1 }, transmission: { mode: '4rm' }, pilote: { debout: 0 } };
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
function partie(plus, sol, couleur) { var S = QS.essai(sol || { nature: 6 }), M; fiche(plus); M = QM.creer('essai', S, { ms: 1e9, couleur: couleur }); delete DEFS.essai; M.S = S; return M; }

function regles() {
  var M, v, d, r, k, S, h, m, menu = O.menu();
  titre('Les règles');

  /* une phrase à la fois */
  M = partie(); v = papier(0, 0); M.maj(v, J0, DT); m = M.message();
  verifie(m && m.texte === 'Deux portes' && m.ton === 'etape' && m.duree > 2 && M.message() === null, 'la première étape s’annonce, une seule fois');
  M.message('Un'); M.message('Deux', 'bien', 2); m = M.message();
  verifie(m.texte === 'Deux' && m.ton === 'bien' && M.message() === null, 'une seule phrase en attente : la dernière');
  M.message('Deux'); r = M.message(); attend(M, v, 7.2); M.message('Deux'); verifie(r === null && (m = M.message()) && m.texte === 'Deux', 'la même ne revient pas avant sept secondes');

  /* ce qui vient d'arriver se lit d'abord ; la suite attend deux ou trois secondes ; un mot du pays ne se dit que là où il a un sens */
  M = partie({ etapes: [{ t: 'Deux portes', pts: [{ s: 10, l: 4 }, { s: 30, l: 4, dit: 'Bien vu', ton: 'bien' }] }, { t: 'La dernière', pts: [{ s: 90, l: 4 }] }], notes: [{ s: 20, t: 'Le vieux pin' }, { s: 40, t: 'La source' }, { s: 60, t: 'Le col' }] }); v = papier(0, 0); d = [];
  for (k = 0; k < 95 / 4 / DT; k++) { v.z -= 4 * DT; v.v.z = -4; v.vitesse = 4; M.maj(v, J0, DT); if ((m = M.message())) d.push([k * DT, m.texte]); }
  r = d.map(function (q) { return q[1]; }).join(' / '); verifie(r === 'Deux portes / Le vieux pin / Bien vu / La dernière / La source / Le col', 'dans l’ordre, chacune à sa place', r);
  r = d.map(function (q, i) { return i ? q[0] - d[i - 1][0] : 9; }); verifie(Math.min.apply(null, r) >= 1.95, 'et jamais deux en moins de deux secondes', 'la plus pressée, ' + f(Math.min.apply(null, r)) + ' s après l’autre');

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
  M = partie({ saute: true }); v = papier(0, 0); mene(M, v, 8, -10, 4); mene(M, v, 8, -14, 4); mene(M, v, 0, -26, 4); mene(M, v, 0, -32, 4); verifie(M.passages[0].etat === 'manquee' && M.passages[1].etat === 'passee' && M.n.manquees === 1 && !M.penalites, 'là où la fiche le permet, une porte manquée ne retient personne');
  M = partie(); v = papier(0, 0); d = mene(M, v, 3.6, -14, 4); verifie(M.passages[0].etat === 'manquee' && M.passage === 1 && M.n.manquees === 1 && M.reprise.z < -9 && /Presque/.test(d.join()), 'à l’école, passer à côté de peu ne fait pas faire demi-tour ; la porte, elle, n’est pas prise', d.join(' / '));
  M = partie({ manque: true, faute: 5 }); v = papier(0, 0); d = mene(M, v, 3.6, -14, 4); verifie(M.passages[0].etat === 'manquee' && M.passage === 1 && M.penalites === 10 && /Porte manquée/.test(d.join()), 'sur une spéciale, une porte manquée coûte dix secondes, et l’on continue', d.join(' / '));
  M = partie({ genre: 'trial', manque: true, faute: 5 }); v = papier(0, 0); mene(M, v, 5, -14, 4); verifie(M.penalites === 10 && M.passage === 1, 'en trial, dix');
  M = partie({ manque: true, faute: 5, etapes: [{ t: 'Une chicane', pts: [{ g: 'chicane', s: 20, n: 3, pas: 13, e: 1.9, l: 3 }, { s: 90, l: 4 }] }] }); r = M.portes.map(function (p) { return Math.round(p.x * 10) / 10 + ' à ' + Math.round(-p.z); }).join(', '); v = papier(0, 0); mene(M, v, 0, -60, 9);
  verifie(r === '1.9 à 20, -1.9 à 33, 1.9 à 46, 0 à 90' && M.penalites === 45 && M.passage === 3, 'une chicane : qui file tout droit manque les trois portes, à quinze secondes chacune', r);
  M = partie(); v = papier(0, 0); mene(M, v, 0, -14, 4); v.retourne = 1; v.evenements = [{ t: 'ejecte', force: 3, roue: -1 }]; d = attend(M, v, DT); v.evenements = []; attend(M, v, 0.5); v.evenements = [{ t: 'retourne', force: 0, roue: -1 }]; attend(M, v, DT); v.evenements = []; d = d.concat(attend(M, v, 1));
  verifie(M.n.chutes === 1 && M.n.chocs === 1 && M.objectifs[1].tenu === false && M.resultat().stats.chutes === 1 && /Couché/.test(d.join()), 'se coucher se voit au bilan, une seule fois, et l’étoile « rien heurté » s’en va', d.join(' / '));
  M = partie(); v = papier(0, 0); mene(M, v, 0, -34, 4); v.evenements = [{ t: 'choc', force: 2, roue: 1 }]; attend(M, v, DT); r = M.n.chocs; v.evenements = [{ t: 'choc', force: 2, roue: -1 }]; attend(M, v, DT); v.evenements = []; attend(M, v, DT);
  verifie(r === 0 && M.n.chocs === 1 && M.objectifs[1].tenu === false && M.etat === 'encours', 'une jante qui talonne n’est pas un choc ; la caisse, si : l’étoile s’en va, la mission continue');
  mene(M, v, 0, -40, 11); verifie(M.objectifs[2].tenu === false, 'un objectif « jamais plus de » tombe dès qu’on le dépasse');

  /* le trial : cinq secondes par faute, et l'on continue */
  k = { genre: 'trial', faute: 5, couloir: 4, buts: [{ t: 'Cinq fautes au plus', max: ['fautes', 5] }, { t: 'Aucune faute', max: ['fautes', 0] }] };
  M = partie(k); v = papier(0, 0); attend(M, v, 4); mene(M, v, 0, 1, -1); h = M.n.reculs; verifie(M.penalites === 0, 'trial : avant la première porte, on se place comme on veut');
  mene(M, v, 0, -14, 3); attend(M, v, 0.2); d = attend(M, v, 3.5); verifie(M.penalites === 5 && M.n.arrets === 1 && /Arrêt/.test(d.join()), 'trial : trois secondes sans avancer', d.join());
  mene(M, v, 0, -16, 3); d = mene(M, v, 0, -15.8, -1); r = M.penalites; d = d.concat(mene(M, v, 0, -15, -1)); verifie(r === 5 && M.penalites === 10 && M.n.reculs === h + 1 && /Recul/.test(d.join()), 'trial : reculer de plus d’un empan', d.join());
  mene(M, v, 0, -17, 3); d = mene(M, v, 4.6, -22, 3); verifie(M.penalites === 15 && /Hors du parcours/.test(d.join()), 'trial : sortir du couloir', d.join());
  mene(M, v, 1.6, -27, 3); d = mene(M, v, 1.6, -34, 3); verifie(M.penalites === 20 && /Porte touchée/.test(d.join()) && M.portes[1].etat === 'touchee' && M.passage === 2, 'trial : toucher un fanion ; la porte est prise quand même', d.join());
  r = M.resultat(); verifie(Math.abs(r.temps - M.temps - 20) < 0.02 && r.penalites === 20 && M.objectifs[2].tenu === false && M.objectifs[1].tenu === null, 'trial : les pénalités sont dans le temps rendu');

  /* le départ au compte, et les étapes qui attendent un geste */
  M = partie({ compte: 3 }); v = papier(0, 0); d = attend(M, v, 2.9); r = M.temps; k = attend(M, v, 0.4); verifie(d.join('') === '321' && r === 0 && /Partez/.test(k.join()) && M.temps > 0, 'départ au compte : 3, 2, 1, et la montre part avec tout le monde');
  M = partie({ etapes: [{ t: 'Engagez les quatre roues', attend: function (M, v, j) { return j.mode === '4rm'; }, conseils: [{ t: 'Le bouton 2RM', d: 2, si: function (M, v, j) { return j.gaz > 0.25; } }] }, { t: 'Allez', sinon: { t: 'Allez donc', si: function (M) { return M.n.chocs; } }, pts: [{ s: 20 }] }] }); v = papier(0, 0); k = { mode: '2rm', gaz: 0.5, gamme: 'H' };
  d = attend(M, v, 4, k); r = M.etape; h = M.etapes[0].texte; attend(M, v, 9, k); d = d.concat(attend(M, v, 9, k)); m = attend(M, v, 0.1); verifie(r === 0 && M.etape === 1 && d.filter(function (t) { return /Le bouton/.test(t); }).length === 1 && h === 'Le bouton 2RM', 'une leçon attend le geste, et finit par souffler, sans rabâcher ; le bandeau garde le conseil', d.join(' / '));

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

  /* l'image perdue : ce que l'on emporte tient en texte, et l'on se retrouve au même point */
  k = { saute: true, notes: [{ s: 20, t: 'Le vieux pin' }], charge: { genre: 'foin', kg: 45, n: 3 }, buts: [{ t: 'Ne rien heurter', max: ['chocs', 0] }, { t: 'Trente-six à l’heure', max: ['vmax', 36], des: 1 }] };
  M = partie(k); r = M.emporter(); v = papier(0, 0); mene(M, v, 0, -14, 4); mene(M, v, 8, -32, 4); mene(M, v, 0, -40, 4); v.evenements = [{ t: 'choc', force: 2, roue: -1 }]; attend(M, v, DT); v.evenements = []; h = JSON.parse(JSON.stringify(M.emporter())); m = M; M = partie(k); M.retrouver(h);
  v = papier(M.reprise.x, M.reprise.z); d = attend(M, v, 1); verifie(r === null && M.passage === 2 && M.etape === 1 && M.passages[0].etat === 'passee' && M.passages[1].etat === 'manquee' && Math.abs(M.temps - m.temps) < 1.1 && M.objectifs[1].tenu === false && M.objectifs[2].tenu === null && M.reprise.s === m.reprise.s && d.join() === 'Un arrêt',
    'l’image se perd en route : on repart de la dernière porte, temps, fautes et étoiles compris', d.join(' / '));
  mene(M, v, 0, -50, 5); attend(M, v, 1.2); mene(M, v, 0, -92, 8); verifie(M.etat === 'gagne' && M.resultat().etoiles.join('') === '101' && Math.abs(M.distance - m.distance) > 30, 'et l’on finit comme si de rien n’était', M.resultat().etoiles.join(''));

  /* la reprise, avec une vraie machine */
  M = partie(); S = M.S; v = QP.creer('sanglier', S, { x: 0, z: 0, cap: 0 }); k = papier(0, 0); mene(M, k, 0, -13, 4); r = M.reprise; v.x = 6; v.z = -40; M.reprendre(v); for (h = {}, m = 0; m < 60; m++) { QP.aider(v, { direction: 0, gaz: 0, freins: 0, mode: '4rm', gamme: 'H', penche: { avant: 0, cote: 0 } }, { niveau: 'assiste' }, DT, h); QP.pas(v, h, DT); }
  verifie(Math.abs(v.x - r.x) < 0.3 && Math.abs(v.z - r.z) < 0.5 && v.auSol === 4 && Math.abs(v.vitesse) < 0.2 && M.n.reprises === 1 && M.penalites === 0 && M.passage === 1, 'la reprise repose la machine au dernier passage, sans rien reprendre d’autre');

  M = partie({ genre: 'trial', faute: 5, couloir: 4, manque: true }); S = M.S; v = QP.creer('sanglier', S, { x: 0, z: 0, cap: 0 }); k = papier(0, 0); mene(M, k, 0, -28, 4); v.x = 0; v.z = -28; M.reprendre(v); d = []; for (h = {}, m = 0; m < 180; m++) { QP.aider(v, { direction: 0, gaz: 0, freins: 1, mode: '4rm', gamme: 'H', arriere: true, penche: { avant: 0, cote: 0 } }, { niveau: 'assiste' }, DT, h); QP.pas(v, h, DT); M.maj(v, J0, DT); if ((r = M.message())) d.push(r.texte); }
  verifie(M.penalites === 5 && M.n.fautes === 1 && M.n.reculs === 1 && M.n.reprises === 1 && Math.abs(M.avance - 11.5) < 3 && d.join() === 'Reprise\u00a0: + 5 s', 'en trial, se faire reposer coûte une faute, et une seule : ni recul de plus, ni « hors du parcours »', d.join(' / '));

  /* le menu comprend ce qu'on lui rend */
  k = { type: 'fin', mission: 'trial-1', reussi: true, etoiles: [1, 1, 0], temps: 81.25, penalites: 5, distance: 140, quitte: false, stats: M.resultat().stats, fantome: '', vehicule: 'sanglier' }; r = menu._resultat(k);
  verifie(r && r.reussi && r.etoiles.join('') === '110' && r.temps === 81.25 && Object.keys(M.resultat()).every(function (c) { return c in r || c === 'moniteur'; }), 'le menu lit chaque ligne du bilan', Object.keys(M.resultat()).join(', '));
}

/* ================================================================== 3 bis. rien ne se gagne à côté */

/* un tracé en épingle : 60 m au nord, 60 m au sud, l’arrivée à 16 m du départ */
var EPINGLE = [[1000, 1000], '1000,980 1000,960 1000,945 1003,934 1008,930 1013,934 1016,945 1016,960 1016,980 1016,1000'];
function juge() {
  var M, v, d, r, k, h, dites = [], q = {}, ici = { reussite: 0 }, plus = { ligne: EPINGLE, etapes: [{ t: 'Un aller, un retour', pts: [{ s: 20, l: 4 }, { s: 45, l: 4 }, { s: 95, l: 4 }, { s: -3, l: 4 }] }] };
  titre('Rien ne se gagne à côté');
  function avec(p) { var o = {}, c; for (c in plus) o[c] = plus[c]; for (c in p || {}) o[c] = p[c]; return o; }
  function bond(M, v, x, z) { var t = '', m; v.x = x; v.z = z; v.vitesse = v.v.x = v.v.z = 0; M.maj(v, J0, DT); if ((m = M.message())) t = m.texte; return t; }      /* reposée sans prévenir, comme le fait « Repartir » */
  function tombe(M, v) { v.evenements = [{ t: 'ejecte', force: 2, roue: -1 }]; M.maj(v, J0, DT); v.evenements = []; }
  function vraie(M, z) { var v = QP.creer('sanglier', M.S, { x: 0, z: z, cap: 0 }); v.evenements = []; return v; }
  function suit(M, v, a, b, vit) { var s, d = []; for (s = a; s <= b; s += 1) { M.ligne.en(s, q); d = d.concat(mene(M, v, q.x, q.z, vit)); } return d; }      /* le long du tracé */

  /* couper : droit sur l'arrivée, sans avoir fait le tour */
  [{ manque: true, faute: 5 }, { saute: true }, {}, { genre: 'trial', manque: true, faute: 5 }].forEach(function (p) {
    M = partie(avec(p)); v = papier(0, 0); mene(M, v, 0, -8, 6); mene(M, v, 16, -12, 6); d = mene(M, v, 16, 4, 6).concat(attend(M, v, 5));
    ici.n = (ici.n || 0) + (M.etat === 'encours' && M.passage <= 1 && /Vous avez coupé/.test(d.join()) ? 1 : 0); ici.dit = d.pop();
  });
  verifie(ici.n === 4, 'couper droit à l’arrivée : elle ne compte pas, et on le dit', ici.dit);
  M = partie(avec({ manque: true, faute: 5 })); v = papier(0, 0); mene(M, v, 0, -8, 6); mene(M, v, 16, -12, 6); mene(M, v, 16, 4, 6); mene(M, v, 0, -8, 6); suit(M, v, 8, M.ligne.long, 6);
  verifie(M.etat === 'gagne' && M.penalites <= 10, 'qui revient faire le tour gagne', M.penalites + ' s de pénalité');
  M = partie({ manque: true, faute: 5 }); v = papier(0, 0); mene(M, v, 7, -4, 6); mene(M, v, 7, -57, 6); r = M.passage; h = M.penalites; mene(M, v, 7, -99, 6); verifie(r === 2 && h === 20 && M.etat === 'encours', 'hors du tracé, une porte est manquée vingt mètres plus loin ; l’arrivée, elle, ne se manque pas', r + ' portes, ' + h + ' s');
  M = partie({ saute: true, etapes: [{ t: 'Le gué', pts: [{ s: 20, l: 4, oblige: true }, { s: 60, l: 4 }, { s: 90, l: 4 }] }] }); v = papier(0, 0); d = mene(M, v, 6, -10, 4).concat(mene(M, v, 6, -80, 4)); verifie(M.passage === 0 && /À côté de la porte|Il manque une porte/.test(d.join()), 'la porte d’un gué ne se saute pas', d.join(' / '));

  /* se faire reposer : cela se compte, une fois */
  M = partie(); v = papier(0, 0); mene(M, v, 0, -20, 4); bond(M, v, 2.5, -19); attend(M, v, 1); verifie(M.n.reculs === 1 && !M.penalites && Math.abs(M.avance - 19) < 1.5, '« Repartir » compte comme un recul');
  M = partie({ genre: 'trial', faute: 5 }); v = papier(0, 0); mene(M, v, 0, -7, 4); bond(M, v, 2, -3); attend(M, v, 0.5); r = M.penalites; mene(M, v, 0, -20, 4); d = bond(M, v, 2.5, -19); attend(M, v, 1); verifie(r === 0 && M.penalites === 5 && /Reprise/.test(d), 'en trial, il coûte une faute ; avant la première porte, rien', d);
  M = partie({ genre: 'trial', faute: 5 }); v = vraie(M, 0); M.maj(v, J0, DT); v.cap = 73; bond(M, v, 1.2, -2); verifie(!M.penalites && Math.hypot(v.x, v.z) < 0.1 && Math.abs(Math.sin(v.cap / 57.3)) < 0.01, 'touché avant d’avoir roulé, il repose au départ, tourné comme il faut', 'à ' + f(Math.hypot(v.x, v.z), 2) + ' m, cap ' + f(v.cap, 0) + '°');
  M = partie({ genre: 'trial', faute: 5 }); v = papier(0, 0); mene(M, v, 0, -20, 4); tombe(M, v); r = M.penalites; bond(M, v, 2.5, -19); attend(M, v, 1); verifie(r === 5 && M.penalites === 5 && M.n.fautes === 1, 'juste après une chute, la chute a déjà coûté');
  M = partie(); v = vraie(M, -13); mene(M, papier(0, 0), 0, -13, 4); M.maj(v, J0, DT); r = M.reprise; bond(M, v, 0, -45); verifie(Math.abs(v.z - r.z) < 1 && M.avance < 16, 'reposé plus loin que là où l’on était arrivé : retour au dernier passage', f(-v.z) + ' m');
  M = partie({ sansSecours: 1 }); v = vraie(M, 0); M.maj(v, J0, DT); mene(M, k = papier(0, 0), 0, -7, 4); v.x = 0; v.z = -7; M.maj(v, J0, DT); d = bond(M, v, 2.5, -5.5); verifie(M.sansSecours && Math.abs(v.z) < 1 && Math.abs(v.x) < 1 && /seul le câble/.test(d), 'là où la leçon est le treuil, « Repartir » ne sort personne', d);

  /* tomber toujours au même endroit : la deuxième fois (la troisième en trial), on est remis de l'autre côté */
  [['ecole', 2], ['trial', 3]].forEach(function (g) {
    M = partie({ genre: g[0], faute: g[0] === 'trial' ? 5 : 0, etapes: [{ t: 'Loin', pts: [{ s: 10, l: 4 }, { s: 80, l: 4 }] }] }); mene(M, papier(0, 0), 0, -40, 4); v = vraie(M, -40); M.maj(v, J0, DT);
    for (k = 0, h = []; k < g[1]; k++) { mene(M, papier(0, -40), 0, -40.5, 4); v.x = 0; v.z = -40.5; M.maj(v, J0, DT); tombe(M, v); bond(M, v, 1.6, -40.5); h.push(-v.z); }
    ici[g[0]] = h[g[1] - 1] > 45 && h[g[1] - 1] < 52 && h.slice(0, -1).every(function (z) { return z < 41; }) && M.n.chutes === g[1]; ici.ou = (ici.ou ? ici.ou + ' ; ' : '') + h.map(function (z) { return f(z, 0); }).join(', ');
  });
  verifie(ici.ecole && ici.trial, 'tombé deux fois au même endroit, trois en trial : on repart de l’autre côté', ici.ou + ' m');
  /* le trou est au pied d'une porte : elle reste derrière, manquée, et l'on ne revient plus devant */
  M = partie({ genre: 'trial', faute: 5, manque: true, etapes: [{ t: 'Trois portes', pts: [{ s: 10, l: 4 }, { s: 43, l: 4 }, { s: 80, l: 4 }] }] }); mene(M, papier(0, 0), 0, -40, 4); v = vraie(M, -40); M.maj(v, J0, DT);
  for (k = 0; k < 3; k++) { mene(M, papier(v.x, v.z), 0, -40.5, 4); v.x = 0; v.z = -40.5; M.maj(v, J0, DT); tombe(M, v); d = bond(M, v, 1.6, -40.5); } r = -v.z; h = M.penalites; M.reprendre(v);
  verifie(r > 45 && r < 54 && M.passages[1].etat === 'manquee' && M.passage === 2 && h === 25 && /\+ 10 s/.test(d) && -v.z > 45 && M.etat === 'encours', 'le trou est au pied d’une porte : elle reste derrière, manquée', f(r, 0) + ' m, ' + h + ' s ; ' + d);

  /* ce que les étoiles disent */
  M = partie({ etapes: [{ t: 'Tout droit', pts: [{ s: 90, l: 4 }] }], buts: [{ t: 'Sans s’arrêter dans l’eau', max: ['eau', 0] }, { t: 'Aucun choc', max: ['chocs', 0] }], pierres: true, objets: [{ genre: 'bloc', s: 31, e: 0.5, a: 1, b: 0.4, c: 1, nature: 1 }] }); v = papier(0, 0); v.roues.forEach(function (w) { w.px = w.pz = w.py = 0; });
  mene(M, v, 0, -20, 4); v.eau.profondeur = 0.3; mene(M, v, 0, -26, 4); attend(M, v, 0.7); r = M.n.eau; attend(M, v, 0.6); h = M.n.eau; attend(M, v, 3); mene(M, v, 0, -30, 4); v.eau.profondeur = 0;
  verifie(r === 0 && h === 1 && M.n.eau === 1 && M.objectifs[1].tenu === false, 's’arrêter dans l’eau se compte, au bout d’une seconde'); r = M.n.chocs; v.roues[1].py = 0.3; v.roues[1].pz = -10; attend(M, v, 0.2); r += M.n.chocs; v.roues[1].px = 0.4; v.roues[1].pz = -31; d = mene(M, v, 0, -31, 2); v.roues[1].py = 0; mene(M, v, 0, -40, 2); verifie(r === 0 && M.n.chocs === 1 && /montée sur une pierre/.test(d.join()), 'et une roue sur une pierre tombée là aussi ; sur un caillou du bas-côté, non', d.join());
  M = partie({ charge: { genre: 'colis', kg: 6, n: 1, supporte: 0.92, rien: 'Le colis arrive en miettes' } }); v = papier(0, 0); mene(M, v, 0, -14, 4); for (k = 0; k < 40 && !M.charge.vide(); k++) { v.v.y = k & 1 ? 6 : -6; attend(M, v, 0.1); } v.v.y = 0; r = M.charge.vide(); mene(M, v, 0, -34, 4); mene(M, v, 0, -50, 4); attend(M, v, 1.4); mene(M, v, 0, -92, 6);
  verifie(r && M.etat === 'perdu' && M.cause === 'Le colis arrive en miettes', 'arriver les mains vides, ce n’est pas livrer', M.cause);
  M = partie({ charge: { genre: 'eau', kg: 225, n: 200, bac: { max: 330, L: 1.05, l: 0.95 }, rien: 'Vide' } }); v = vraie(M, -14); mene(M, papier(0, 0), 0, -14, 4); M.maj(v, J0, DT); k = M.charge.garder(); k.n = k.sante = 0; M.charge.rendre(k); r = M.charge.vide(); M.reprendre(v); verifie(r && !M.charge.vide() && M.charge.n > 100, '« Dernière porte » rend un chargement neuf', f(M.charge.n, 0) + ' l');
  h = [0, 45, 0].map(function (g, i) { if (!i) { M = partie({ charge: { genre: 'eau', kg: 225, n: 200, bac: { max: 330, L: 1.05, l: 0.95 }, rien: 'Vide' } }); v = papier(0, 0); mene(M, v, 0, -14, 4); } v.roulis = g; attend(M, v, 12); return M.charge.n; });
  verifie(h[0] === 200 && h[1] > 66 && h[1] < 80 && h[2] === h[1], 'penchée de quarante-cinq degrés, la benne garde l’eau qui tient dans son angle', h.map(function (n) { return f(n, 0); }).join(', ') + ' l');

  /* le temps d'or */
  h = [[0, 0], [1, 0], [0, 1]].map(function (g) {
    DEFS.essai = 0; QM.TEMPS.essai = 50; QM.ORS.essai = 40; M = partie({ saute: true, etapes: [{ t: 'Tout droit', pts: [{ s: 30, l: 4 }, { s: 90, l: 4 }] }], buts: [{ t: 'Aucun choc', max: ['chocs', 0] }, { temps: true }] }); delete QM.TEMPS.essai; delete QM.ORS.essai;
    v = papier(0, 0); if (g[0]) { v.evenements = [{ t: 'choc', force: 2, roue: -1 }]; attend(M, v, DT); v.evenements = []; } mene(M, v, g[1] * 6, -24, 6); mene(M, v, g[1] * 6, -36, 6); mene(M, v, 0, -92, 6); return [M.or, M.argent, M.resultat().moniteur, M.objectifs[0].texte, M.resultat().etoiles.join('')].join();
  });
  verifie(h[0] === '40,70,true,Mission accomplie, temps d’or battu,111' && h[1] === '40,70,false,Mission accomplie,101' && h[2] === '40,70,false,Mission accomplie,111', 'le temps d’or : dans les règles, par toutes les portes ; et on l’annonce', h.join(' | '));

  /* l'étoile du temps : on prévient une minute avant, et celle qui tombe se dit une fois ; en course entre amis, sur le même parcours, il n'y a pas d'étoile */
  h = ['essai', { libre: { jeu: 'course', parcours: 'essai' } }].map(function (qui) {
    QM.TEMPS.essai = 150; fiche({ buts: [{ t: 'Aucun choc', max: ['chocs', 0] }, { temps: true }] }); M = QM.creer(qui, QS.essai({ nature: 6 }), { ms: 1e9 }); delete DEFS.essai; delete QM.TEMPS.essai;
    v = papier(0, 0); mene(M, v, 0, -5, 4); r = attend(M, v, M.argent - 62).filter(minute).length + ' ' + attend(M, v, 5).filter(minute).length;
    for (k = 0, d = []; k < 2; k++) { v.evenements = [{ t: 'choc', force: 2, roue: -1 }]; d = d.concat(attend(M, v, DT)); v.evenements = []; d = d.concat(attend(M, v, 9)); }
    dites.push(d.concat(attend(M, v, 60)).filter(function (t) { return /Étoile/.test(t); }).join(', ')); return r;
  });
  function minute(t) { return /Encore une minute/.test(t); }
  verifie(h[0] === '0 1' && h[1] === '0 0', '« Encore une minute pour l’étoile du temps » : une fois, à temps ; jamais là où il n’y a pas d’étoile', h.join(' | '));
  verifie(dites[0] === 'Étoile perdue\u00a0: aucun choc, Étoile du temps perdue' && !dites[1], 'une étoile qui tombe se dit, une seule fois', dites.join(' | '));
  h = [{ discret: true }, {}].map(function (plus) {
    M = partie(plus); v = papier(0, 0); mene(M, v, 0, -14, 4); v.retourne = 1; v.evenements = [{ t: 'choc', force: 2, roue: -1 }, { t: 'retourne', force: 0, roue: -1 }]; d = attend(M, v, DT); v.evenements = []; v.retourne = 3; d = d.concat(attend(M, v, 6)); r = d.filter(function (t) { return /Étoile/.test(t); }).length;
    v.retourne = 0; d = mene(M, v, 0, -19, 4); return r + ' ' + d.concat(attend(M, v, 5)).filter(function (t) { return /Étoile/.test(t); }).length + ' ' + M.objectifs[1].tenu;
  });
  verifie(h[0] === '0 0 false' && h[1] === '0 1 false' && DEFS['premiers-tours'].discret === true, 'couché, on ne lui parle pas d’étoile : on attend qu’il soit relevé ; et dans la toute première leçon, jamais', h.join(' | '));
  /* la consigne faite, la suivante arrive : on ne laisse pas à l'écran ce qui est déjà fait */
  M = partie({ etapes: [{ t: 'Une porte', pts: [{ s: 4, l: 4 }] }, { t: 'La suivante', pts: [{ s: 90, l: 4 }] }] }); v = papier(0, 0); d = []; h = 0; for (k = 0; k < 6 / DT; k++) { var m; if (k * DT > 1) { v.z = Math.max(-8, v.z - 4 * DT); v.v.z = -4; v.vitesse = 4; } M.maj(v, J0, DT); if ((m = M.message())) d.push([k * DT, m.texte]); if (M.etape === 1 && !h) h = k * DT; }
  verifie(d.length === 2 && d[1][1] === 'La suivante' && d[1][0] - h < 0.4, 'consigne faite : la suivante sans attendre', 'faite à ' + f(h) + ' s, la suivante dite à ' + f(d[1] && d[1][0]) + ' s');
  /* le mot du moniteur, tant que sa raison dure : la partie se tait pendant ce temps-là */
  M = partie({ etapes: [{ t: 'Tout droit', pts: [{ s: 90, l: 4 }], conseils: [{ t: 'Un filet de gaz', d: 1, si: function (M, v) { return v.vitesse < 1; } }] }] }); v = papier(0, 0); attend(M, v, 0.5); r = [M.souffle || '']; attend(M, v, 1.5); r.push(M.souffle); mene(M, v, 0, -20, 4); attend(M, v, 0); r.push(M.souffle);
  verifie(r.join('|') === '|Un filet de gaz|', 'le mot du moniteur se sait tant qu’il vaut', r.join(' | '));
}
/* sur les vraies cartes : une machine de papier vole droit du départ à l'arrivée, qu'elle passe dans le bon sens */
function raccourcis() {
  var l = [], loin = 0; titre('Droit à l’arrivée, sur les vraies cartes');
  return suite(IDS, function (id) { return O.mondeDe(id).then(function (S) {
    var M = QM.creer(id, S, { ms: 1e9 }), L = M.ligne, p = M.passages[M.passages.length - 1], o = {}, v = papier(M.depart.x, M.depart.z, M.depart.cap), d = Math.sqrt((p.x - v.x) * (p.x - v.x) + (p.z - v.z) * (p.z - v.z));
    if (d > 0.7 * L.long) { M.detruire(); return; }
    loin++; M.compte = 0; M.sansSecours = false; L.en(p.s - 12, o); mene(M, v, o.x, o.z, 12); mene(M, v, p.x, p.z, 6); if (p.genre === 'porte') { L.en(L.long, o); mene(M, v, o.x + (o.x - p.x), o.z + (o.z - p.z), 6); } attend(M, v, 6, { direction: 0, gaz: 0.3, freins: 0, mode: '4rm', gamme: 'L', penche: {} });
    if (M.etat !== 'encours') l.push(id + ' : ' + M.etat + ', ' + M.passage + ' passages sur ' + M.passages.length); M.detruire();
  }); }).then(function () { verifie(!l.length && loin >= 10, 'personne ne gagne en coupant', l.length ? l.join(' ; ') : loin + ' missions dont l’arrivée est bien plus près à vol d’oiseau'); });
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
  function coup(debout) { var C = QM.chargement(DEFS.colis.charge), v = papier(0, 0), k; v.pilote.debout = debout; dure(C, v, 0.5); for (k = 0; k < 2; k++) { dure(C, v, 0.12, function () { v.v.y += 14 * DT; }); dure(C, v, 0.4, function () { v.v.y *= 0.9; }); } return C.sante; }      /* deux bosses prises vite */
  a = coup(0); b = coup(1); verifie(a < 0.9 && a > 0.2 && b === 1, 'le colis craint les coups ; debout, les jambes les prennent', 'assis ' + f(a * 100, 0) + ' %, debout ' + f(b * 100, 0) + ' %');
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

function rivaux() { titre('Les rivaux'); livrees(); course(-26, 'de la place après l’arrivée'); course(-4, 'l’arrivée au bout du chemin'); devant(); }
function course(bout, ou) {
  var M = partie({ compte: 1.5, ligne: [[1000, 1000], '1000,980 1002,960 1006,940 1012,920 1012,900 1008,880' + (bout < -4 ? ' 1004,860 1002,840' : '')], etapes: [{ t: 'Jusqu’au bout', pts: [{ s: bout, l: 6 }] }], rivaux: [
    { nom: 'Un', id: 'sanglier', couleur: 1, s: 6, e: -2, niveau: 0.35 }, { nom: 'Deux', id: 'sanglier', couleur: 2, s: 6, e: 2, niveau: 0.6 }, { nom: 'Trois', id: 'sauterelle', couleur: 3, s: 12, e: 0, niveau: 0.85 }] }), v = papier(0, 0), saut = 0, tot = 0, vite = 0, t, x, z, l, avant;
  M.placer(); l = M.adversaires; avant = l.map(function (a) { return [a.v.x, a.v.z]; });
  verifie(l.length === 3 && M.autres.length === 3 && l.every(function (a) { return a.v && a.v.roues.length === 4 && a.v !== v; }), ou + '\u00a0: trois machines, avec la même conduite que la nôtre', l.map(function (a) { return a.nom + ' en ' + a.id; }).join(', '));
  for (t = 0; t < 60 && !l.every(function (a) { return a.arrive; }); t += DT) {
    l.forEach(function (a, k) { x = a.v.x; z = a.v.z; a.px = x; a.pz = z; }); M.conduire(DT, v); M.maj(v, J0, DT);
    l.forEach(function (a) { var d = Math.sqrt((a.v.x - a.px) * (a.v.x - a.px) + (a.v.z - a.pz) * (a.v.z - a.pz)), vit = Math.sqrt(a.v.v.x * a.v.v.x + a.v.v.z * a.v.v.z); saut = Math.max(saut, d - vit * DT * 1.6 - 0.02); vite = Math.max(vite, vit); });
    if (M.compte > 0) l.forEach(function (a, k) { tot = Math.max(tot, Math.abs(a.v.x - avant[k][0]) + Math.abs(a.v.z - avant[k][1])); });
  }
  verifie(tot < 0.12, 'personne ne part avant l’heure', f(tot * 100, 0) + ' cm'); verifie(saut <= 0 && vite < 20 && l.every(function (a) { return !a.secours; }), 'ni bond ni coup de pouce', f(vite * 3.6, 0) + ' km/h au plus, ' + (saut > 0 ? 'un bond de ' + f(saut * 100, 0) + ' cm' : 'personne remis en place'));
  verifie(l.every(function (a) { return a.arrive > 0; }) && l[2].arrive < l[0].arrive - 1, 'tous arrivent, et le meilleur devant', l.map(function (a) { return a.nom + ' ' + f(a.arrive) + ' s'; }).join(', '));
  verifie(M.place === 4, 'la place se lit sur le tracé'); M.detruire();
}
/* on se repère à la couleur : quelle que soit celle du joueur, les quatre machines de la course se distinguent */
function livrees() {
  require('../js/games/registry.js'); var C = require('../js/games/quad.js').COULEURS, pire = 1e9, ou = '';
  function part(h, k) { return parseInt(h.substr(1 + 2 * k, 2), 16); }
  function ecart(a, b) { var e = 0, k; for (k = 0; k < 3; k++) e += Math.pow(part(a, k) - part(b, k), 2); return Math.sqrt(e); }
  C.forEach(function (c) {
    var M = partie({ rivaux: DEFS.rivaux.rivaux }, null, c[0]), l = [c[0]].concat(M.adversaires.map(function (a) { return a.couleur; })), i, j, e; M.detruire();
    for (i = 0; i < l.length; i++) for (j = 0; j < i; j++) if ((e = ecart(l[i], l[j])) < pire) { pire = e; ou = c[1] + '\u00a0: ' + l[j] + ' et ' + l[i]; }
  });
  verifie(C.length === 6 && pire >= 60, 'chacun sa couleur, celle du joueur n’est à aucun d’eux', 'les plus proches, en ' + ou + ' (' + f(pire, 0) + ')');
}
/* « Untel est devant » : celui que l'on suit, pas un autre qui entre dans les trente mètres un peu plus loin ; chacun à son tour, quand c'est lui */
function devant() {
  var M = partie({ rivaux: [{ nom: 'Loin', id: 'sanglier', couleur: 1, s: 66, e: 0, niveau: 0.5 }, { nom: 'Pres', id: 'sanglier', couleur: 2, s: 36, e: 2, niveau: 0.5 }] }), v = papier(0, 0), d = mene(M, v, 0, -33, 3), r = d.filter(suivi).join(), t;
  function suivi(t) { return /est devant/.test(t); }
  d = mene(M, v, 0, -62, 3); t = d.filter(function (x) { return /Vous passez|est devant/.test(x); }).join(' | '); M.detruire();
  verifie(/^Pres est devant[^,]*$/.test(r) && /^Vous passez Pres.*\| Loin est devant/.test(t), 'on annonce celui que l’on suit, puis le suivant quand il est doublé', r + ' | ' + t);
}

/* deux machines de papier qui se touchent : qui a touché qui ? la nôtre roule au nord ; lui part de (x, z) ; chacune a sa vitesse (m/s, vers l'est et vers le nord) */
function chocs() {
  titre('Qui a touché qui');
  function heurt(nom, x, z, lui, nous, t, veut, phrase) {
    var M = partie({ genre: 'course', compte: 0, rivaux: [{ nom: 'Malo', id: 'sanglier', couleur: 1, s: 20, e: 0, niveau: 0.5 }], buts: [{ t: 'Finir premier', test: function () { return null; } }, { t: 'Ne toucher personne', max: ['contacts', 0] }] }), v = papier(0, -20), a = M.adversaires[0].v = papier(x, -20 + z), d = [], k, m;
    M.parti = true; M.maj(v, J0, DT); M.message(); v.v.x = nous[0]; v.v.z = -nous[1]; v.vitesse = nous[1]; a.v.x = lui[0]; a.v.z = -lui[1]; a.vitesse = lui[1];
    for (k = 0; k < t / DT; k++) { v.x += v.v.x * DT; v.z += v.v.z * DT; a.x += a.v.x * DT; a.z += a.v.z * DT; M.maj(v, J0, DT); if ((m = M.message())) d.push(m.texte); }
    d = d.filter(function (t) { return /touché/.test(t); }); verifie(M.n.contacts === veut && d.join() === phrase && M.objectifs[2].tenu === (veut ? false : null), nom, d.join(' / ') || 'rien'); M.detruire();
  }
  var NOUS = 'Vous avez touché Malo', LUI = 'Malo vous a touché\u00a0: ça ne compte pas';
  heurt('on lui rentre dedans par derrière : un contact, et un seul tant que l’on se touche', 0, -2.6, [0, 4], [0, 6], 1, 1, NOUS);
  heurt('c’est lui qui nous pousse : on le dit, et l’étoile reste', 0, 2.6, [0, 6], [0, 4], 1, 0, LUI);
  heurt('arrêté sur la piste, il nous arrive dessus : ce n’est pas nous', 0, 2.6, [0, 3], [0, 0], 0.6, 0, LUI);
  heurt('côte à côte, on serre sur lui', 1.5, 0, [0, 6], [1, 6], 1, 1, NOUS); heurt('côte à côte, c’est lui qui serre', 1.5, 0, [-1, 6], [0, 6], 1, 0, LUI);
  heurt('un frôlement, coude à coude, n’est rien', 1.3, 0, [0, 6], [0.3, 6], 1, 0, ''); heurt('le nez collé à son pare-chocs, à la même allure : au bout d’une seconde, c’est pousser', 0, -1.95, [0, 5], [0, 5.02], 1.4, 1, NOUS);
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
function autrement(id, mode, gamme, duree, plus, aide) {
  var loin = 0, repris = 0; return O.jouer(id, { duree: duree, garde: true, aide: aide || 'assiste', pilote: function (P) { P.vases = []; P.geste = function (P, dt) { P.force = mode; P.forceG = gamme; return plus ? plus(P, dt) : false; }; }, chaque: function (M, v, P) { if (M.avance > loin) { loin = M.avance; repris = P.reprises; } } }).then(function (B) { B.loin = loin; B.repris = repris; B.part = loin / B.ligne; return B; });      /* repris : combien de reprises pour aller jusque-là */
}
function dit(B) { return (B.etat === 'gagne' ? 'passe en ' + f(B.temps, 0) + ' s' : B.part > 0.95 ? 'passe tout' : 'planté à ' + f(B.loin, 0) + ' m sur ' + f(B.ligne, 0)) + ', ' + f(B.n.patine, 0) + ' s à patiner'; }
/* au pas, comme la leçon le demande, ou un peu plus vite : ni élan, ni recul, et le même filet de gaz dans les deux modes ; ou bien, une fois arrêté dans les bosses, le pouce tout en haut */
function venu(vite, gaz) { return function (P) { P.vmax = vite; P.patient = P.o.lourd = true; P.pousse = P.M.etape < 2 ? 0.45 : gaz; return false; }; }
/* la même chose dans les trois aides */
var AIDES = [['assiste', 'assisté'], ['normal', 'normal'], ['realiste', 'réaliste']];
function lecons() {
  var l = [];
  titre('Les leçons : l’échec avant la solution');
  function essai(id, mode, gamme, duree, plus, bon, nom, aides) { (aides || AIDES).forEach(function (a) { l.push(function () { return autrement(id, mode, gamme, duree, plus, a[0]).then(function (B) { verifie(bon(B), nom + ' (' + a[1] + ')', dit(B)); }); }); }); }
  /* seize secondes : le temps d’arriver aux fanions, de s’y arrêter, et d’essayer de repartir ; sur cette herbe grasse, elle reste à dix-huit mètres sur soixante-cinq, à tous les niveaux */
  essai('quatre-roues', '2rm', 'H', 16, function (P) { P.patient = true; return false; }, function (B) { return B.etat !== 'gagne' && B.part < 0.4 && B.n.patine > 4; }, 'arrêtée dans la montée, en deux roues : ça patine, ça ne repart pas');
  essai('quatre-roues', '4rm', 'H', 90, null, function (B) { return B.etat === 'gagne' && !B.reprises; }, 'en quatre, elle monte');
  /* arrêtée dans le premier creux, différentiels ouverts, elle y reste, d’un filet de gaz comme à fond (sauf en « Réaliste » : à fond, sans antipatinage, elle s’en arrache une fois sur trois) ; bloquée, elle passe les deux séries (sans débloquer, la leçon ne finit pas : on regarde jusqu’où elle va) */
  [[1.3, 'au pas'], [2.5, 'à neuf à l’heure']].forEach(function (V) {
    function prise(B) { return B.etat !== 'gagne' && B.loin < 20; }
    essai('ponts-croises', '4rm', 'L', 20, venu(V[0], 0.45), prise, 'les ponts croisés ' + V[1] + ', différentiels ouverts : une roue tourne dans le vide');
    essai('ponts-croises', '4rm', 'L', 30, venu(V[0], 1), prise, 'gaz à fond, elle n’en sort pas davantage', AIDES.slice(0, 2));
    essai('ponts-croises', 'bloque', 'L', 60, venu(V[0], 0.45), function (B) { return B.loin > 43 && !B.repris; }, 'bloqués, à la même allure, ils passent');
  });
  /* en assisté, la machine bloque d’elle-même là où une roue tourne dans le vide : elle va plus loin ; sans cette aide, c’est au pilote de le faire */
  AIDES.forEach(function (a) { l.push(function () { return autrement('escalier', '4rm', 'L', 60, null, a[0]).then(function (B) { var seule = a[0] === 'assiste'; verifie(B.etat !== 'gagne' && (seule ? B.loin > 60 : B.loin < 60), seule ? 'l’escalier, en assisté : elle bloque d’elle-même, et passe les premières marches' : 'l’escalier, différentiels ouverts : il s’arrête aux premières marches (' + a[1] + ')', dit(B)); }); }); });
  /* demande du propriétaire : une boue ordinaire rend toujours la machine, gaz ouverts, sans élan et sans câble */
  essai('bourbier', 'bloque', 'H', 75, function (P) {
    var w = P.v.roues, j = P.j; P.vmax = 3.5; if (w[0].enfonce + w[1].enfonce + w[2].enfonce + w[3].enfonce < 0.3) return false;
    j.mode = 'bloque'; j.gamme = 'H'; j.direction = j.freins = 0; j.gaz = 1; j.arriere = false; return true;
  }, function (B) { return B.part > 0.95 && !B.stats.treuil && !B.reprises; }, 'les bourbiers au pas, puis les gaz ouverts : elle s’en sort, sans le treuil');
  /* la courte : au pas jusqu'au bord, puis plus rien, ni gaz ni frein : l'allure la plus vive, de vingt à soixante mètres. Et en face, arrêtée au fond : ce que chaque gamme fait d'un filet de gaz, en neuf secondes */
  function courte(gamme, aide, monter) {
    var r = 0, t = 0, pied = 0;
    return O.jouer('gamme-courte', { duree: monter ? 75 : 50, garde: true, aide: aide, pilote: function (P) { P.geste = function (P, dt) {
      var s = P.C.s, v = P.v, j = P.j;
      P.C.agir(v, j, dt, monter ? s < 61.5 ? Math.min(2.5, Math.sqrt(2 * (62 - s)) + 0.2) : 0 : 1.6); j.mode = '4rm'; j.gamme = gamme; j.arriere = false;
      if (!monter) { if (s > 20) { j.gaz = j.freins = 0; if (s < 60) r = Math.max(r, v.vitesse * 3.6); } return true; }
      if (!t && s > 60.5 && Math.abs(v.vitesse) < 0.15) { t = dt; pied = s; }
      if (t) { t += dt; j.gaz = t > 1 ? 0.25 : 0; j.freins = t > 1 ? 0 : 1; if (t < 10) r = Math.max(r, s - pied); }
      return true;
    }; } }).then(function () { return r; });
  }
  AIDES.forEach(function (a) { l.push(function () { return courte('H', a[0]).then(function (H) { return courte('L', a[0]).then(function (L) { return courte('H', a[0], true).then(function (h) { return courte('L', a[0], true).then(function (b) {
    verifie(L > 5 && L < 12 && H > 1.5 * L, 'la descente sans rien toucher : la courte retient, la longue file (' + a[1] + ')', f(L) + ' km/h contre ' + f(H));
    verifie(b > 8 && h < 2, 'arrêtée au fond, puis un filet de gaz : la courte monte, la longue reste là (' + a[1] + ')', f(b) + ' m contre ' + f(h));
  }); }); }); }); }); });
  AIDES.forEach(function (a) { l.push(function () { return autrement('treuil', '4rm', 'H', 16, null, a[0]).then(function (B) { verifie(B.etat !== 'gagne' && B.loin < 23.5, 'plantée dans la vase, en quatre roues : elle creuse (' + a[1] + ')', dit(B)); }); }); });
  /*
   * Bloqué, le pouce tout en haut, sans aide : elle s'arrache de la vase, et la leçon doit continuer, sans réclamer un câble qui ne sert plus à rien. À un millimètre près, elle est dehors en vingt-cinq secondes
   * quatre fois sur cinq ; sinon elle y reste, ou se couche et y retombe, et là, le câble sert. On essaie donc jusqu'à la première sortie franche, le guidon tourné d'un rien de plus, en courte puis en longue.
   */
  l.push(function () {
    var k = 0;
    function force() {
      var dehors = false, o = { duree: 120, garde: true, aide: 'realiste', lourd: true };
      o.pilote = function (P) { P.geste = function (P) { var v = P.v, j = P.j; if (P.M.avance > 27 || v.retourne > 2 || v.pilote.ejecte) return false; j.mode = 'bloque'; j.gamme = k % 2 ? 'H' : 'L'; j.gaz = 1; j.freins = 0; j.direction = 0.05 * k; j.arriere = false; return true; }; };
      o.chaque = function (M, v, P, S, t) { if (M.avance > 30) dehors = true; if (!dehors && t > 25) o.duree = 0.01; };
      return O.jouer('treuil', o).then(function (B) { return dehors || ++k > 7 ? B : force(); });
    }
    return force().then(function (B) {
      var dits = B.messages.map(function (m) { return m[1]; }); verifie(B.etat === 'gagne' && !B.stats.treuil && dits.some(function (t) { return /^Sorti en force/.test(t); }) && !dits.some(function (t) { return /^Tenez ce bouton|^Au sec/.test(t); }),
        'bloqué et gaz à fond en réaliste : elle s’en arrache, et la leçon continue', 'essai ' + (k + 1) + ', ' + B.etat + ', ' + dits.join(' ; '));
    });
  });
  /*
   * Deux conseils pour qui s'entête en deux roues, avec chaque fois le bouton à toucher. Dans la leçon : elle ne repart pas des fanions, mais il recule de neuf mètres, reprend de l'élan, et monte en patinant.
   * Au milieu du grand bourbier : d'un filet de gaz, elle y reste. Il y entre au pas, pour s'arrêter dedans : lancé, il ne s'arrêtait plus qu'après.
   */
  l.push(function () { var ph = 0, s0 = 0; return O.jouer('quatre-roues', { duree: 40, garde: true, lourd: true, pilote: function (P) { P.geste = function (P, dt) {
    var e = P.M.etape, v = P.v, j = P.j, C = P.C; P.force = '2rm'; P.forceG = 'H'; P.patient = true; if (e < 1) return false;
    C.agir(v, j, dt); j.mode = '2rm'; j.gamme = 'H'; j.arriere = false; j.gaz = 1; j.freins = 0; if (e === 1) return true;
    if (!ph) { ph = 1; s0 = C.s; } if (ph === 1 && s0 - C.s > 9) ph = 2; if (ph === 2 && Math.abs(v.vitesse) < 0.1) ph = 3;
    if (ph === 1) { j.arriere = true; j.direction = -j.direction; j.gaz = v.vitesse > -2.5 ? 0.2 : 0; j.freins = v.vitesse < -3 ? 0.4 : 0; } else if (ph === 2) { j.gaz = 0; j.freins = 1; } return true;
  }; } }).then(function (B) { verifie(B.M.avance > 33 && B.messages.some(function (m) { return /^Elle monte en patinant/.test(m[1]); }), 'montée en deux roues, avec de l’élan, en patinant : on redit de toucher 2RM', f(B.M.avance, 0) + ' m, ' + B.messages.map(function (m) { return m[1]; }).join(' ; ')); }); });
  l.push(function () { var t = 0, ou = 9; return O.jouer('bourbier', { duree: 40, garde: true, aide: 'normal', lourd: true, pilote: function (P) { P.vases = []; P.geste = function (P, dt) {
    var j = P.j, v = P.v, b = P.M.def.sol.bourbiers[2], d = Math.hypot(P.S.x0 + b.x - v.x, P.S.z0 + b.z - v.z); P.force = '2rm'; P.forceG = 'H'; if (d < 14) P.vmax = 3; if (!t && d > 1.8) return false;
    t += dt; j.mode = '2rm'; j.gamme = 'H'; j.direction = 0; j.arriere = false; j.freins = ou < 9 ? 0 : 1; j.gaz = ou < 9 ? 0.3 : 0; if (ou === 9 && Math.abs(v.vitesse) < 0.1) ou = d; return t < 9;
  }; } }).then(function (B) { verifie(ou < 2 && B.messages.some(function (m) { return /^Passez en 4RM/.test(m[1]); }), 'arrêtée au milieu du bourbier, en deux roues : on dit de passer en 4RM', 'à ' + f(ou) + ' m du milieu, ' + B.messages.map(function (m) { return m[1]; }).join(' ; ')); }); });
  l.push(
    function () { return autrement('treuil', 'bloque', 'L', 16, function (P) { P.j.mode = 'bloque'; P.j.gamme = 'L'; P.j.gaz = 0.8; return true; }).then(function (B) { verifie(B.etat !== 'gagne' && B.loin < 23.5, 'tout bloqué, en courte : elle creuse encore', dit(B)); }); },
    function () { return O.jouer('treuil', {}).then(function (B) { verifie(B.etat === 'gagne' && B.etoiles.join('') === '111' && B.stats.treuil, 'au treuil, elle sort', f(B.temps, 0) + ' s'); }); },
    function () { return autrement('bourbier', '2rm', 'H', 60).then(function (B) { verifie(B.etat === 'gagne' && !B.stats.treuil && !B.reprises, 'la vase en deux roues, lancée : elle passe', dit(B)); }); },
    /* le même conducteur, au même endroit, les mêmes gestes : la gamme longue dans le pierrier, sans antipatinage ; puis le frein à fond, un colis dans la remorque */
    /* le propriétaire a voulu des machines plus fortes (27 décembre) : on y passe parfois en longue. La leçon reste vraie : en courte, c'est le moteur qui retient */
    function () {
      function dans(g) {
        var frein = 0, duree = 0;
        return O.jouer('pierrier-rouge', { duree: 200, aide: 'realiste', pilote: function (P) { var d = P.decider; P.decider = function (dt) { var j = d.call(P, dt), s = P.C.s; if (s > 50 && s < 122) { j.gamme = g; duree += dt; if (j.freins > 0.05) frein += dt; } return j; }; } })
          .then(function (B) { return { B: B, frein: frein, duree: duree }; });
      }
      return dans('L').then(function (L) { return dans('H').then(function (H) {
        verifie(L.B.etoiles.join('') === '111' && L.frein < 4 && (H.B.reprises || H.frein > 12 && H.duree > L.duree * 1.1), 'le pierrier : en courte, le moteur retient ; en longue, on se couche, ou l’on tient le frein tout du long',
          'au frein ' + f(L.frein, 0) + ' s sur ' + f(L.duree, 0) + ' en courte ; ' + f(H.frein, 0) + ' s sur ' + f(H.duree, 0) + ' en longue, ' + H.B.reprises + ' reprise(s)');
      }); });
    },
    /* six dixièmes de seconde à fond à chaque coup de frein : le colis y laisse son étoile, intact à 94 % au mieux en quarante tirages, pour 95. À un tiers de seconde, il s’en tirait une fois sur quatre.
       S’il s’en tirait encore, on le livre une seconde fois, en tenant un dixième de plus */
    function () { var fond = 0.6; function livre() { return O.jouer('colis', { duree: 300, pilote: function (P) { var d = P.decider, tenu = 0; P.decider = function (dt) { var j = d.call(P, dt), v = P.v.vitesse; if (j.freins > 0.05 && v > 1 && !j.arriere) tenu = fond; if ((tenu -= dt) > 0 && v > 0.8) { j.freins = 1; j.gaz = 0; } return j; }; } }).then(function (B) { if (!B.etoiles[1] || fond > 0.6) return B; fond = 0.7; return livre(); }); } return livre().then(function (B) { verifie(B.etat === 'gagne' && B.etoiles[1] === 0, 'le colis, en ne freinant qu’à fond : arrivé, mais abîmé', 'intact à ' + f(100 * B.charge.sante, 0) + ' %, ' + f(B.temps, 0) + ' s'); }); }
  );
  return suite(l, function (g) { return g(); });
}

/* ================================================================== 9. le conducteur simulé joue tout */

function chapitre(nom) {
  var ids = O.menu().MISSIONS.filter(function (m) { return nom === m.id || m.chapitre === nom; }).map(function (m) { return m.id; }), T = 0;
  if (!ids.length) { console.log('partie inconnue : ' + nom); process.exit(1); }
  titre('Le conducteur simulé : ' + nom);
  return suite(ids, function (id) {
    var pres = 0, garde = DEFS[id].genre === 'course' ? function (M) { if (M.etat === 'encours') pres = Math.min.apply(null, M.adversaires.map(function (a) { return M.avance - a.C.s; })); } : null;      /* le rival le plus proche, en mètres derrière nous */
    return O.jouer(id, garde ? { chaque: garde } : {}).then(function (B) {
      var bosses = DEFS[id].genre === 'chrono' ? (DEFS[id].objets || []).filter(function (o) { return o.genre === 'table'; }) : [], t = B.temps, r = QM.TEMPS[id] || 0, faux = [], q = B.objectifs.filter(function (o) { return o.tenu !== true; }).map(function (o) { return o.texte; }); T += B.calcul;
      if (B.etat !== 'gagne') faux.push('pas au bout, ' + f(B.distance, 0) + ' m' + (B.cause ? ' : ' + B.cause : '')); else if (q.length) faux.push('étoile perdue : ' + q.join(', '));
      var dits = B.messages.map(function (m) { return m[1]; }), tait = phrases(DEFS[id], false).filter(function (t) { return dits.indexOf(t) < 0 && !DEFS[id].etapes.some(function (e) { return e.sinon && (e.t === t || e.sinon.t === t); }); }), long = 0, avant = 0;
      B.messages.concat([[B.duree]]).forEach(function (m) { long = Math.max(long, m[0] - avant); avant = m[0]; });
      if (tait.length) faux.push('jamais dit : ' + tait.join(' ; ')); if (long > 60) faux.push(f(long, 0) + ' s sans un mot');
      if (B.reprises) faux.push(B.reprises + ' reprise(s)'); if (B.n.tonneaux) faux.push('renversé');
      if (B.sauts.length < bosses.length) faux.push('une bosse à sauter, et il ne décolle pas');
      if (garde && !(pres > 0 && pres < 80)) faux.push('une course sans suspense : le second à ' + f(pres, 0) + ' m');
      if (!r) faux.push('aucun temps de référence'); else if (t > r * 1.08 || t < r * 0.85) faux.push('ce n’est plus le temps retenu (' + r + ' s) : recaler');
      verifie(!faux.length, id + ' : ' + f(t) + ' s, ' + B.distance + ' m, étoiles ' + B.etoiles.join(''), faux.length ? faux.join(' ; ') : (QM.ORS[id] ? 'or ' + f(QM.ORS[id]) + ', ' : '') + f(B.vmax, 0) + ' km/h au plus, penche de ' + f(Math.abs(B.penche), 0) + '°' + (bosses.length ? ', sauts de ' + B.sauts.map(function (s) { return f(s[1]); }).join(' et ') + ' m' : '') + (garde ? ', le second à ' + f(pres, 0) + ' m' : ''));
    });
  }).then(function () { console.log('       ' + f(T, 0) + ' s de calcul'); });
}

/* le temps d’or se mérite : le bon joueur qui s’applique l’a, le conducteur prudent non */
function or() {
  titre('Le temps d’or : à qui s’applique, pas à qui se promène');
  return suite((process.env.IDS || Object.keys(QM.ORS).join()).split(','), function (id) {
    return O.jouer(id, { vif: true, duree: 700 }).then(function (A) { return O.jouer(id, { niveau: 0.25, duree: 700 }).then(function (B) {
      verifie(A.or && !B.or && B.etat === 'gagne', id + ' : ' + f(QM.ORS[id]) + ' s', 'appliqué ' + f(A.temps) + ' s, étoiles ' + A.etoiles.join('') + ' ; prudent ' + f(B.temps) + ' s, étoiles ' + B.etoiles.join(''));
    }); });
  });
}

/* ================================================================== 10. ceux qui jouent autrement */

/* le conducteur simulé, sur qui l'on appuie : après chaque passage, à mi-chemin du suivant, on demande « Dernier passage » */
function reprises() {
  titre('« Dernier passage », en pleine action : on repart, et cela ne coûte que ce qui est dit');
  return suite(['pierrier-rouge', 'trial-1', 'trial-2', 'trial-3', 'trial-4', 'trial-5', 'speciale-esteron'], function (id) {
    var vus = {}, n = 0, dues = 0, la = null;
    return O.jouer(id, { chaque: function (M, v, P, S, t) {
      var k = M.passage, p = M.passages[k], q = M.passages[k - 1]; if (la && t - la[1] > 4) { dues += M.penalites - la[0]; la = null; } if (!q || !p || vus[k] || M.avance < q.s + 0.6 * (p.s - q.s)) return;
      vus[k] = 1; n++; la = [M.penalites, t]; P.reprendre('essai');
    } }).then(function (B) { var juste = DEFS[id].genre === 'trial' ? 5 * n : 0; if (la) dues += B.penalites - la[0]; verifie(B.etat === 'gagne' && dues === juste && !B.n.dors && B.reprises === n && n >= 3, id, n + ' reprises, ' + f(B.temps, 0) + ' s, pénalités dues à la reprise ' + dues + ' pour ' + juste + ', autres ' + (B.penalites - dues) + (B.etat === 'gagne' ? '' : ', pas au bout')); });
  }).then(remorque);
}
/* « Repartir », le buggy au bout du câble : on est reposé quatre mètres en arrière, dans nos traces, donc presque sur lui. Il doit revenir derrière nous, le câble presque tendu */
function remorque() {
  var ou = [140, 240, 305], traces = [], k = 0, ecarts = [];
  function loin(a, b) { return Math.sqrt((a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z)); }
  return O.jouer('depannage', { duree: 400, chaque: function (M, v, P) {
    var q = traces[traces.length - 1], i, a = M.autre.v; if (v.auSol > 3 && v.vitesse > 0.6 && (!q || loin(q, v) > 2)) traces.push({ x: v.x, z: v.z, cap: v.cap, y: v.y, vitesse: 0 });
    if (k >= ou.length || !M.n.crochet || M.avance < ou[k]) return;
    k++; for (i = traces.length - 1; i > 0 && loin(traces[i], v) < 4; i--) { } QP.replacer(v, traces[i]); M.maj(v, J0, DT); P.C.s = P.sp = P.sMax = P.L.proche(v.x, v.z, M.avance, 8, 8); ecarts.push(loin(a, v)); traces.length = 0;
  } }).then(function (B) { verifie(B.etat === 'gagne' && k === 3 && !B.n.accoups && B.n.reculs >= 3 && ecarts.every(function (d) { return d > 4.6 && d < 7; }), 'depannage : « Repartir » trois fois, la remorquée revient derrière nous et le câble ne claque pas', ecarts.map(function (d) { return f(d); }).join(', ') + ' m d’une machine à l’autre, ' + f(B.temps, 0) + ' s, à-coups ' + B.n.accoups); });
}
/* le pouce collé en haut de la pédale : on ne fait que diriger, de porte en porte, sans connaître les pierres par cœur ; et, la nuit, même en les connaissant (« ! ») */
function fond() {
  titre('Le pouce collé aux gaz, en assisté : jamais trois étoiles là où l’allure est la question');
  return suite(process.env.IDS ? process.env.IDS.split(',') : ['speciale-barnabe', 'speciale-esterel', 'speciale-esteron', 'nuit-monges', 'nuit-monges!', 'colis'], function (id) {
    var su = id.slice(-1) === '!'; if (su) id = id.slice(0, -1);
    return O.jouer(id, { duree: 420, pilote: function (P) {
      var d = P.decider; P.consignes = P.consignes.map(function (c) { return { s: c.s, v: c.v, m: c.m, t: c.t, e: su ? c.e : 0 }; }); P.decider = function (dt) { var j = d.call(P, dt), c = P.M.cible, v = P.v; if (P.phase === 'rouler' && !(c && c.genre === 'arret' && Math.abs(c.x - v.x) + Math.abs(c.z - v.z) < 16)) { j.gaz = 1; j.freins = 0; } return j; };
    } }).then(function (B) { verifie(B.etoiles.join('') !== '111', id + (su ? ', en sachant où sont les pierres' : ''), (B.etat === 'gagne' ? '' : 'pas au bout, ') + f(B.temps, 0) + ' s, étoiles ' + B.etoiles.join('') + ', pénalités ' + B.penalites + ', ' + f(B.vmax, 0) + ' km/h au plus' + (B.n.chutes ? ', couché ' + B.n.chutes + ' fois' : '')); });
  });
}
/*
 * Des débutants, dans la première leçon : ils réagissent avec un quart de seconde de retard, tremblent un peu, visent la porte que montre la flèche et freinent un peu tard.
 * Chacun a son tempérament, toujours le même d'une fois sur l'autre.
 */
function debutants(combien, duree) {
  var couches = 0, portes = 0, loin = [], l = [], k; for (k = 1; k <= combien; k++) l.push(k);
  titre('Des débutants, dans la première leçon');
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  return suite(l, function (n) {
    var g = 7919 * n + 13, br = 0, cumul = 0, t = 0, fd = [], fp = [], recule = 0, bloque = 0, Q = {}, nerfs, vite, tombe = false;
    function alea() { g = (g * 1103515245 + 12345) & 0x7fffffff; return g / 0x7fffffff; }
    nerfs = 0.8 + 0.6 * alea(); vite = 6.5 * (0.8 + 0.5 * alea());
    return O.jouer(IDS[0], { duree: duree, garde: true, pilote: function (P) {
      P.agir = function (dt) {
        var v = this.v, S = this.S, j = this.j, c = this.M.cible, vit = v.vitesse, dir = 0, gaz = 0, fr = 0, d, x, z, r, q, a, u, but; t += dt;
        if (c) {
          d = Math.sqrt((c.x - v.x) * (c.x - v.x) + (c.z - v.z) * (c.z - v.z)); x = c.x; z = c.z;
          if (d > 12 && (r = S.pistePres(v.x, v.z, 12, {})) && Math.abs(r.ecart) < 7) { a = Math.atan2(c.x - v.x, v.z - c.z); u = Math.cos(r.cap / 57.2958 - a) >= 0 ? 1 : -1; q = S.surPiste(r.piste, r.s + u * (5 + 0.8 * Math.max(0, vit)), Q); if (q && Math.sqrt((c.x - q.x) * (c.x - q.x) + (c.z - q.z) * (c.z - q.z)) < d + 3) { x = q.x; z = q.z; } }
          a = (((Math.atan2(x - v.x, v.z - z) * 57.2958 - v.cap) % 360) + 540) % 360 - 180; br += ((alea() + alea() + alea() + alea() - 2) * 0.9 - br) * dt * 3; dir = borne(nerfs * a / 30 + br * 0.1, -1, 1);
          but = Math.min(vite, Math.max(2, 1.6 + d * 0.4)); if (Math.abs(a) > 35) but = Math.min(but, 3.2); if (Math.abs(a) > 80) but = Math.min(but, 2.2); if (c.genre === 'arret' && d < 2) but = 0;
          u = but - vit; cumul = borne(cumul + u * 0.25 * dt, 0, 0.6); gaz = borne(cumul + 0.22 * u + 0.6 * Math.max(0, Math.sin(v.tangage / 57.2958)), 0, 1); if (u < -1 || but === 0) { gaz = 0; fr = borne(-u * 0.25 + (but === 0 ? 0.3 : 0), 0, 0.8); cumul *= 0.9; }
          if (recule > 0) recule -= dt; else if (Math.abs(vit) < 0.25 && gaz > 0.3) { bloque += dt; if (bloque > 4) { bloque = 0; recule = 2.2; } } else bloque = Math.max(0, bloque - dt);
        }
        fd.push([t, dir]); fp.push([t, gaz, fr]); while (fd.length > 1 && fd[1][0] <= t - 0.15) fd.shift(); while (fp.length > 1 && fp[1][0] <= t - 0.25) fp.shift();
        j.direction = fd[0][1]; j.gaz = fp[0][1]; j.freins = fp[0][2]; j.arriere = recule > 0; if (recule > 0) { j.gaz = 0.4; j.freins = 0; j.direction = -j.direction; } return j;
      };
    }, chaque: function (M, v) { if (v.retourne > 0 || v.pilote.ejecte) tombe = true; } }).then(function (B) { if (tombe) couches++; portes += B.n.manquees; loin.push(B.M.avance); });
  }).then(function () { loin.sort(function (a, b) { return a - b; }); verifie(couches <= Math.ceil(combien / 12), 'presque personne ne se couche', couches + ' sur ' + combien + ' en ' + duree + ' s, ' + portes + ' portes manquées, le plus lent à ' + f(loin[0], 0) + ' m, le plus rapide à ' + f(loin[combien - 1], 0)); });
}

/* ================================================================== 11. tout, en plusieurs processus */

/* du plus long au plus court : le dernier processus finit avec les autres */
var PARTIES = ['or', 'rivaux', 'fond', 'reprises', 'debutants', 'lecons', 'tour-plateau', 'trial', 'secours', 'franchir', 'speciale-barnabe', 'speciale-esterel', '', 'ecole', 'remontee', 'balcon', 'speciale-esteron', 'nuit-monges'];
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
if (!ARG) P = P.then(tables).then(regles).then(juge).then(raccourcis).then(charges).then(mains).then(chocs).then(rivaux).then(memoire).then(ailleurs).then(souffles).then(reperes).then(lieux);
else if (ARG === 'tout') P = P.then(function () { return tout(Math.max(1, +process.argv[3] || 4)); });
else if (ARG === 'chocs') P = P.then(chocs); else if (ARG === 'lecons') P = P.then(lecons); else if (ARG === 'reprises') P = P.then(reprises); else if (ARG === 'fond') P = P.then(fond); else if (ARG === 'or') P = P.then(or);
else if (ARG === 'debutants') P = P.then(function () { return debutants(Math.max(1, +process.argv[3] || 12), Math.max(5, +process.argv[4] || 45)); });
else P = suite(process.argv.slice(2), chapitre);
P.then(fin, function (e) { console.error(e && e.stack || e); process.exit(1); });
