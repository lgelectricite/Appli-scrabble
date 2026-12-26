/*
 * GGgames — Ciel d’Azur : le contenu qui donne envie de revenir (docs/JEUX-3D.md, § 11.4). Pur calcul : ni DOM, ni THREE, ni réseau, ni stockage.
 *
 *   GG.sim.urgences.MISSIONS        missions 16 à 33, même forme que celles de js/games/avion.js, avec en plus (tout est facultatif) :
 *        pannes     [{ quand, id, options, reste, reagir }]        pannes programmées, voir § 4
 *        repliques  [{ quand, txt, voix }]                         une phrase à la radio, une fois, quand la condition est remplie
 *        etape.voix 'tour' (défaut) | 'copilote' | 'cabine' | …    qui parle (VOIX donne le nom à afficher)
 *        etape.reel 'texte'                                        ce que dit l’étape à la place de etape.txt en pilotage « réaliste »
 *        conseils   { defaut, dur, court, dehors, axe, aile, eau, … }   à lire par conseilEchec
 *        pilote     { autoland:false }                             options de GG.sim.pilote.creer
 *   .CHAPITRES                      les trois chapitres neufs, à ajouter à ceux du jeu
 *   .tirage({ niveau 1..5, graine, avion, sensation }) → mission « Atterrissage d’urgence », toujours faisable (§ 6)
 *   .duJour(date)                   → la même pour tout le monde ce jour-là. date : Date (jour local) ou 'AAAA-MM-JJ'
 *   .faisable(combi) → { ok, raison, points, marges }   ; .combien({ niveau, avion }) → nombre de combinaisons possibles (lent : tests)
 *   .suivre(P, options) → U         le scénariste d’une partie : pannes, répliques, étapes neuves, mesures (§ 4)
 *   .juge(P) → J                    J.pas() à chaque image, J.note(suivi) → note du dernier atterrissage, ou null (§ 5)
 *   U.deplacer(dx, dz), J.deplacer(dx, dz)   l’origine du monde a glissé (docs/EUROPE.md, § 1). U s’occupe de son juge ; J.piste reste au jeu.
 *   .note({ touche, arret, piste, a, s, temps, assiste, fiche, panne, eau }) → { total 0..100, lettre, mention, beurre, phrase, conseil, lignes:[{ id, txt, valeur, points, sur, aide }] }
 *   .GRADES [[étoiles, nom, { txt, notes }]] ; .grade(etoiles, carnet) ; .carnet { vide, lire, ajoute, resume }   carrière (§ 7)
 *   .conseilEchec(mission, cause, P) → phrase
 *
 * Tout est déterministe : même graine, même mission, sur tous les téléphones (aucune fonction transcendante ne départage deux tirages
 * sans avoir été arrondie).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ================================================================
   * 1. Outils
   * ================================================================ */
  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, ESP = '\u00a0';
  var abs = Math.abs, max = Math.max, min = Math.min, sqrt = Math.sqrt, sin = Math.sin, cos = Math.cos, floor = Math.floor;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function rond(v) { return Math.round(v * 10) / 10; }
  function ecart(d) { return ((d % 360) + 540) % 360 - 180; }
  function cap360(d) { return ((d % 360) + 360) % 360; }
  function capVers(dx, dz) { return cap360(Math.atan2(dx, -dz) * DEG); }
  function hyp(x, z) { return sqrt(x * x + z * z); }
  function virgule(v, d) { return v.toFixed(d).replace('.', ','); }
  function milliers(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ESP); }
  function duree(s) { s = max(0, Math.round(s)); var m = floor(s / 60); return m ? m + ESP + 'min' + ESP + (s % 60 < 10 ? '0' : '') + (s % 60) : s + ESP + 's'; }
  function copie(o) { return JSON.parse(JSON.stringify(o)); }
  function brasse(n) { n = n >>> 0; n = Math.imul(n ^ (n >>> 15), 0x2C1B3C6D); n = Math.imul(n ^ (n >>> 12), 0x297A2D39); return (n ^ (n >>> 15)) >>> 0; }
  /* hasard reproductible, propre à ce fichier : le tirage du jour ne doit jamais dépendre d’un autre */
  function hasard(graine) {
    var a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  /* le n-ième élément d’un jeu de cartes rebattu à chaque tour : n et n + 1 ne donnent jamais la même carte */
  function carte(n, taille, sel) {
    if (taille < 2) return 0;
    if (taille === 2) return (n + sel) & 1;
    var bloc = floor(n / taille), p = melange(bloc, taille, sel), q;
    if (n % taille === 0 && bloc > 0) { q = melange(bloc - 1, taille, sel); if (q[taille - 1] === p[0]) return p[1]; }
    if (n % taille === 1 && bloc > 0) { q = melange(bloc - 1, taille, sel); if (q[taille - 1] === p[0]) return p[0]; }
    return p[n - bloc * taille];
  }
  function melange(bloc, taille, sel) {
    var h = hasard(brasse((bloc + 1) * 7919 + sel)), t = [], i, j, v;
    for (i = 0; i < taille; i++) t.push(i);
    for (i = taille - 1; i > 0; i--) { j = floor(h() * (i + 1)); v = t[i]; t[i] = t[j]; t[j] = v; }
    return t;
  }

  /* ================================================================
   * 2. Les pistes, vues de l’avion qui arrive
   *    Mêmes chiffres que data/cote-azur/monde.json (contrôlés par les tests) : ce fichier ne lit aucune donnée.
   * ================================================================ */
  var PISTES = {
    '04R': { id: 'nice-04r', sens: '04R', aero: 'Nice', x: 326, z: 1379, y: 2.8, fx: 2302.5, fz: -825, longueur: 2960, largeur: 45, vise: 300, plan: 3, ils: true, dit: 'la 04 droite' },
    '22L': { id: 'nice-04r', sens: '22L', aero: 'Nice', x: 2302.5, z: -825, y: 3.3, fx: 326, fz: 1379, longueur: 2960, largeur: 45, vise: 300, plan: 3, ils: false, dit: 'la 22 gauche' },
    '04L': { id: 'nice-04l', sens: '04L', aero: 'Nice', x: 479.8, z: 743.8, y: 3.2, fx: 2137.5, fz: -1102.8, longueur: 2481, largeur: 45, vise: 300, plan: 3, ils: true, dit: 'la 04 gauche' },
    '22R': { id: 'nice-04l', sens: '22R', aero: 'Nice', x: 2137.5, z: -1102.8, y: 2.8, fx: 479.8, fz: 743.8, longueur: 2481, largeur: 45, vise: 300, plan: 3, ils: false, dit: 'la 22 droite' },
    '35': { id: 'cannes-17', sens: '35', aero: 'Cannes', x: -19313.9, z: 13917.8, y: 2.4, fx: -19515.5, fz: 12798.9, longueur: 1137, largeur: 45, vise: 90, plan: 3, ils: false, dit: 'la 35' },
    '17': { id: 'cannes-17', sens: '17', aero: 'Cannes', x: -19515.5, z: 12798.9, y: 3.8, fx: -19313.9, fz: 13917.8, longueur: 1137, largeur: 45, vise: 90, plan: 3, ils: false, dit: 'la 17' },
    '04': { id: 'cannes-04', sens: '04', aero: 'Cannes', x: -19118.6, z: 13820, y: 2.2, fx: -18682.6, fz: 13340, longueur: 648, largeur: 18, vise: 60, plan: 4, ils: false, dit: 'la petite 04' },
    '07': { id: 'cipieres-07', sens: '07', aero: 'Cipières', x: -27958, z: -11838, y: 1111.2, fx: -27368, fz: -12014, longueur: 616, largeur: 30, vise: 60, plan: 4, ils: false, dit: 'l’altisurface de Cipières' }
  };
  (function () {
    for (var k in PISTES) {
      var p = PISTES[k], l = hyp(p.fx - p.x, p.fz - p.z);
      p.ux = (p.fx - p.x) / l; p.uz = (p.fz - p.z) / l; p.cap = capVers(p.fx - p.x, p.fz - p.z);
    }
  })();
  /* un point à d mètres avant le seuil et c mètres à droite de l’axe, vu dans le sens de l’atterrissage */
  function enAxe(sens, d, c) { var p = PISTES[sens]; return { x: rond(p.x - p.ux * d - p.uz * c), z: rond(p.z - p.uz * d + p.ux * c) }; }
  /* un départ en vol, posé de la même façon ; o : { y, tourne (cap par rapport à la piste), vitesse, … } */
  function vol(sens, d, c, o) {
    var q = enAxe(sens, d, c), k;
    q.cap = rond(cap360(PISTES[sens].cap + (o.tourne || 0)));
    for (k in o) if (k !== 'tourne') q[k] = o[k];
    return q;
  }
  function anneau(sens, d, c, y, r) { var q = enAxe(sens, d, c); q.y = y; q.cap = rond(PISTES[sens].cap); q.r = r; return q; }

  function vent(de, force, rafales) { return { de: de, force: force, rafales: rafales || 0 }; }

  /* ================================================================
   * 3. Les missions 16 à 33
   * ================================================================ */
  var CHAPITRES = [
    { id: 'imprevus', nom: 'Imprévus', ic: '⚡', seuil: 14, txt: 'Un voyant s’allume, un bruit change\u00a0: lisez, réfléchissez, agissez. Dans cet ordre.' },
    { id: 'urgences', nom: 'Urgences', ic: '🚨', seuil: 22, txt: 'Feu, fuite, glace, altitude\u00a0: chaque seconde compte, et aucune ne se perd à paniquer.' },
    { id: 'maitrise', nom: 'Maîtrise', ic: '🎖️', seuil: 32, txt: 'Les vols que l’on raconte vingt ans après. Les plus beaux, et les plus difficiles.' }
  ];
  /* qui parle, quand ce n’est pas la tour de contrôle */
  var VOIX = { tour: 'Tour de contrôle', copilote: 'Copilote', cabine: 'Chef de cabine', medecin: 'Médecin', mecano: 'Mécanicienne', essais: 'Ingénieure d’essais', monitrice: 'Monitrice', lampe: 'Lampe de la tour', pompiers: 'Pompiers', automate: 'Pilote automatique' };

  var FINI = { txt: 'Mission accomplie', test: { type: 'fini' } };
  function but(txt, type, valeur, plus) { var t = { type: type, valeur: valeur }, k; for (k in plus || {}) t[k] = plus[k]; return { txt: txt, test: t }; }
  function geste(cle, valeur, txt) { return { cle: cle, valeur: valeur, txt: txt }; }

  /* rallumer en vol : le démarreur d’abord ; le robinet quand le moteur tourne assez vite ; c’est fini quand il marche */
  function rallume() {
    var l = [], i, k;
    for (i = 0; i < arguments.length; i++) { k = arguments[i]; l.push(geste('moteur' + k + '.demarrage', true, 'Démarreur du moteur ' + k)); }
    for (i = 0; i < arguments.length; i++) {
      k = arguments[i];
      l.push({ cle: 'moteur' + k + '.robinet', valeur: true, txt: 'Robinet du moteur ' + k + ' ouvert', pret: { cle: 'moteur' + k + '.n2', min: 22 }, vu: { cle: 'moteur' + k + '.marche', valeur: true } });
    }
    return l;
  }

  var MISSIONS = [

    /* ------------------------------------------------------------ Imprévus */

    { id: 'toux', n: 16, nom: 'Le moteur qui tousse', chapitre: 'imprevus', avion: 'cigale', lieu: 'Large de l’Estérel', duree: 4, niveau: 2,
      heure: 9.25, meteo: { nom: 'Matin humide', type: 'couvert', nuages: 0.7, base: 900, visibilite: 12000, vent: vent(345, 3, 1), pluie: 0, houle: 0.2 },
      depart: vol('35', 7200, -900, { y: 560, tourne: 4, vitesse: 48, pente: 0, gaz: 0.55, train: true, volets: 0 }), carte: { x: -21800, z: 19400 },
      brief: 'Air tiède, nuages bas, humidité\u00a0: la recette parfaite pour fabriquer de la glace dans un carburateur. Le moteur va tousser. Une tirette, un peu de patience, et la piste de Cannes vous attend au bout de la baie.',
      pannes: [{ quand: { etape: 1 }, id: 'carburateur', options: { gravite: 3 }, reagir: { cle: 'rechauffe', valeur: true } }],
      etapes: [
        { type: 'cap', cap: 354, tol: 12, txt: 'Tenez le cap 354, vers Cannes', radio: 'Cannes tour à Cigale, piste 35 en service, vous êtes seul dans le circuit. Quelle humidité, ce matin\u00a0!' },
        { type: 'procedure', gestes: [geste('rechauffe', true, 'Réchauffage du carburateur')], attente: 7, txt: 'Réchauffez le carburateur', voix: 'monitrice', radio: 'Vous entendez\u00a0? Il s’étouffe\u00a0: le carburateur givre. Tirez le réchauffage, et baissez un peu le nez pour garder la vitesse.' },
        { type: 'tenir', duree: 12, vitesse: [33, 62], inclinaison: 30, txt: 'Patience\u00a0: tenez la vitesse, la glace fond', voix: 'monitrice', radio: 'Il tousse encore plus fort\u00a0? C’est bon signe\u00a0: la glace fond et passe dans les cylindres. Surtout, on ne touche à rien.' },
        { type: 'atterrir', pistes: ['cannes-17'], sens: '35', txt: 'Posez-vous sur la piste 35', radio: 'Cigale, on vous entend ronronner jusqu’ici. Piste 35, vent de face, autorisée à l’atterrissage.' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'monitrice', radio: 'Vous venez de soigner un moteur en plein ciel. Pas mal, pour un mardi.' }],
      objectifs: [FINI, but('Réchauffer en moins de 15\u00a0secondes', 'reaction', 15), but('Toucher à moins de 1,2\u00a0m/s', 'touche', 1.2)],
      conseils: { defaut: 'Dès que le régime baisse\u00a0: réchauffage tiré, nez légèrement vers le bas. La vitesse d’abord, l’altitude ensuite.', court: 'Restez haut le plus longtemps possible\u00a0: l’altitude est votre réserve tant que le moteur boude.' } },

    { id: 'coque', n: 17, nom: 'Qui a besoin de roues\u00a0?', chapitre: 'imprevus', avion: 'pelican', lieu: 'Golfe Juan', duree: 3, niveau: 2,
      heure: 12.5, meteo: { nom: 'Beau temps', type: 'beau', nuages: 0.25, base: 1600, visibilite: 30000, vent: vent(200, 4, 1), pluie: 0, houle: 0.25 },
      depart: { x: -9200, y: 420, z: 8400, cap: 150, vitesse: 62, pente: 0, gaz: 0.45, train: false, volets: 0 }, carte: { x: -8000, z: 12300 },
      brief: 'Retour de feu, soutes vides, et le train refuse de descendre. Une piste sans roues, ce sont des étincelles et des larmes. Mais vous pilotez un bateau qui vole\u00a0: posez-le sur la mer, face au vent, dans le golfe Juan.',
      pannes: [{ quand: { depart: true }, id: 'trainBloque', options: { gravite: 5 }, reste: true }, { quand: { depart: true }, id: 'maison-train' }],
      etapes: [
        { type: 'procedure', gestes: [geste('train.secours', true, 'Sortie de secours du train')], attente: 7, txt: 'Essayez la sortie de secours du train', voix: 'mecano', radio: 'Pas de trois vertes, Pélican 21. Essayez la manette de secours, on ne sait jamais… Rien\u00a0? Alors j’ai une autre idée.' },
        { type: 'amerrir', zone: { x: -8000, z: 13400, r: 900 }, txt: 'Amerrissez dans le golfe, ailes à plat', voix: 'mecano', radio: 'Vos roues sont coincées, votre coque est intacte. Le golfe est abrité, vent du sud-sud-ouest. Vous savez faire\u00a0!' }],
      repliques: [{ quand: { etape: 1, sous: 60 }, voix: 'copilote', txt: 'Volets sortis, train… non. Oubliez le train. Ailes à plat, doucement, doucement…' }],
      objectifs: [FINI, but('Effleurer l’eau à moins de 1,2\u00a0m/s', 'touche', 1.2), but('Toucher à moins de 500\u00a0m du centre de la zone', 'zoneEau', 500)],
      conseils: { defaut: 'Sur l’eau, tout se joue ailes à plat\u00a0: un ballonnet qui accroche, et c’est le demi-tour. Arrivez à 150\u00a0km/h, nez à peine levé.', dur: 'La mer est dure comme du béton quand on tombe dessus. Réduisez les gaz seulement à deux mètres de l’eau.' } },

    { id: 'stop', n: 18, nom: 'Stop\u00a0!', chapitre: 'imprevus', avion: 'comete', lieu: 'Nice, piste 04 droite', duree: 2, niveau: 3,
      heure: 7, meteo: { nom: 'Petit matin', type: 'beau', nuages: 0.2, base: 2200, visibilite: 35000, vent: vent(30, 3, 0), pluie: 0, houle: 0.1 },
      depart: { piste: 'nice-04r', sens: '04R' }, carte: { x: 1100, z: 2100 },
      brief: 'Cent cinquante cafés à bord. Avant la vitesse de décision, on peut encore s’arrêter\u00a0; après, il faut voler. Un pneu va éclater avant\u00a0: gaz réduits, freins à fond, et restez dans l’axe. Tout se joue en deux secondes.',
      pannes: [{ quand: { vitesse: [44, 58] }, id: 'pneu', options: { cote: 'droite', gravite: 4 }, reagir: { gaz: 0.12 } }],
      etapes: [
        { type: 'attendre', panne: 0, txt: 'Pleins gaz, gardez l’axe', radio: 'Comète 512, vent du 030, 6\u00a0nœuds, autorisée au décollage 04 droite. Bonne journée\u00a0!' },
        { type: 'arreter', sol: true, txt: 'Pneu éclaté\u00a0: gaz réduits, freins à fond\u00a0!', voix: 'copilote', radio: 'Stop\u00a0! Stop, stop, stop\u00a0! J’ai la radio, vous avez l’avion.' },
        { type: 'procedure', gestes: [geste('moteur2.robinet', false, 'Moteur droit coupé')], attente: 5, txt: 'Coupez le moteur droit\u00a0: on refroidit les freins', voix: 'pompiers', radio: 'Pompiers à Comète\u00a0: vos freins sont rouge cerise. Coupez le moteur de notre côté, on approche avec les ventilateurs.' }],
      repliques: [{ quand: { vitesse: 38 }, voix: 'copilote', txt: 'Cent quarante kilomètres à l’heure, tout est vert.' }],
      objectifs: [FINI, but('Réduire les gaz en moins de 2\u00a0secondes', 'reaction', 2), but('Ne jamais s’écarter de plus de 8\u00a0m de l’axe', 'ecartSol', 8)],
      conseils: { defaut: 'Le premier geste, ce sont les gaz. Ensuite les freins, à fond, et les pieds pour rester au milieu.', court: 'Chaque seconde gaz ouverts, ce sont soixante mètres de piste perdus. Réduisez d’abord, réfléchissez après.', hors: 'Roue droite crevée, freins à fond\u00a0: l’avion part à gauche. Contrez tout de suite, avant que l’écart ne grandisse.' } },

    { id: 'medecin', n: 19, nom: 'Contre la montre', chapitre: 'imprevus', avion: 'comete', lieu: 'De Menton à Nice', duree: 4, niveau: 3,
      heure: 18.5, meteo: { nom: 'Soir clair', type: 'beau', nuages: 0.3, base: 1900, visibilite: 40000, vent: vent(130, 2, 0), pluie: 0, houle: 0.2 },
      depart: { x: 21653, y: 1150, z: -7445, cap: 262, vitesse: 122, pente: -1, gaz: 0.35, train: false, volets: 0 }, carte: { x: 14600, z: -3300 },
      brief: 'Un passager a fait un malaise, un médecin le veille, une ambulance attend à Nice. Droit sur la piste 22 gauche, vite, mais en douceur\u00a0: votre malade dort. Et gardez une idée de rechange, le ciel aime les surprises.',
      etapes: [
        { type: 'atterrir', pistes: ['nice-04r'], sens: '22L', jusqua: { distance: 6600 }, txt: 'Droit sur la piste 22 gauche', voix: 'medecin', radio: 'Je suis médecin, place 12C. Son cœur tient bon, mais il lui faut l’hôpital. Vite, commandant. Et sans secousses, s’il vous plaît.' },
        { type: 'atterrir', pistes: ['nice-04l'], sens: '22R', txt: 'Camion en piste\u00a0: passez sur la 22 droite\u00a0!', radio: 'Comète 512, un camion est en panne au milieu de la 22 gauche\u00a0! Glissez à droite, la 22 droite est libre, elle est à vous\u00a0!' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'medecin', radio: 'L’ambulance est déjà là. Il a ouvert un œil, il demande qui pilotait.' }],
      repliques: [{ quand: { distance: 11000 }, txt: 'Comète 512, tous les autres avions s’écartent. Vous êtes numéro un.' }],
      objectifs: [FINI, but('Être arrêté en moins de 4\u00a0min 15', 'temps', 255), but('Ne jamais dépasser 1,3\u00a0g en vol', 'gmax', 1.35)],          /* la fiche arrondit au dixième : 1,3 affiché, c’est moins de 1,35 */
      conseils: { defaut: 'Gagnez du temps loin de la piste, pas en finale\u00a0: arrivez vite jusqu’à dix kilomètres, puis ralentissez franchement, volets sortis.', axe: 'Pour changer de piste, un seul virage doux à droite, puis un à gauche. Trois cents mètres d’écart, pas plus.', court: 'Trop vite au seuil, la piste défile. Réduisez avant d’avoir l’aéroport dans les phares.' } },

    { id: 'noir', n: 20, nom: 'Dans le noir', chapitre: 'imprevus', avion: 'cigale', lieu: 'Du cap Ferrat à Nice', duree: 4, niveau: 3,
      heure: 22.75, meteo: { nom: 'Nuit claire', type: 'beau', nuages: 0.1, base: 2500, visibilite: 40000, vent: vent(230, 2, 0), pluie: 0, houle: 0.1 },
      depart: { x: 12600, y: 430, z: -1500, cap: 262, vitesse: 50, pente: 0, gaz: 0.55, train: true, volets: 0 }, carte: { x: 11800, z: 700 },
      brief: 'Balade de nuit, la baie brille comme une rivière de bijoux. Puis tout s’éteint\u00a0: cadrans, phares, radio, volets. Le moteur, lui, n’a besoin de personne. La tour vous parlera avec une lampe\u00a0: vert fixe, la piste est à vous.',
      pannes: [{ quand: { etape: 1 }, id: 'generatrice', options: { gravite: 5 }, reste: true }, { quand: { etape: 1 }, id: 'maison-noir' }],
      etapes: [
        { type: 'cap', cap: 262, tol: 12, txt: 'Tenez le cap 262, le long de la côte', radio: 'Bonsoir Cigale, Nice tour. Piste 22 gauche, rien ne presse, profitez de la vue.' },
        { type: 'procedure', gestes: [geste('batterie', false, 'Batterie coupée'), geste('batterie', true, 'Batterie rebranchée')], suite: true, attente: 8, txt: 'Coupez la batterie, puis rebranchez-la', voix: 'monitrice', radio: 'Plus rien. Essayez de couper la batterie et de la rebrancher… Non\u00a0? Bon. Regardez dehors\u00a0: c’est là que sont les vrais instruments.' },
        { type: 'atterrir', pistes: ['nice-04r', 'nice-04l'], sens: ['22L', '22R'], txt: 'Vert fixe\u00a0: posez-vous, sans volets ni phare', voix: 'lampe', radio: 'Vert fixe, vert fixe… Ils vous ont vue. La piste est à vous.' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'monitrice', radio: 'Posée au clair de lune. Ça, mes autres élèves ne me croiront jamais.' }],
      repliques: [{ quand: { etape: 2, distance: 2500 }, voix: 'monitrice', txt: 'Sans volets, elle flotte longtemps. Réduisez tôt, et visez le tout début des lumières.' }],
      objectifs: [FINI, but('Se poser à moins de 8\u00a0m de l’axe', 'axe', 8), but('Toucher à moins de 1,2\u00a0m/s', 'touche', 1.2)],
      conseils: { defaut: 'Sans instruments, écoutez\u00a0: l’air qui siffle plus fort, c’est la vitesse qui monte. Gardez les lumières de la piste immobiles dans la vitre.', dur: 'La nuit, on croit toujours être plus haut. Quand les feux de bord filent de chaque côté, la piste est là\u00a0: gaz au ralenti, et tout en douceur.' } },

    { id: 'lourd', n: 21, nom: 'Trop lourd pour se poser', chapitre: 'imprevus', avion: 'zenith', lieu: 'Large du cap Ferrat', duree: 5, niveau: 3,
      heure: 16.5, meteo: { nom: 'Après-midi doré', type: 'voile', nuages: 0.35, base: 2600, visibilite: 38000, vent: vent(60, 3, 1), pluie: 0, houle: 0.2 },
      depart: { x: 9500, y: 1900, z: 9500, cap: 225, vitesse: 128, pente: 0, gaz: 0.5, train: false, volets: 0, carburant: 62000 }, carte: { x: 9000, z: 7200 },
      brief: 'Du kérosène pour l’autre bout du monde, et une porte de soute qui s’allume en rouge au bout de dix minutes. Avant de revenir, il faut maigrir\u00a0: vidangez haut et loin des côtes, puis posez vos tonnes comme une plume.',
      pannes: [{ quand: { depart: true }, id: 'maison-porte' }],
      etapes: [
        { type: 'procedure', gestes: [geste('vidange', true, 'Vidange ouverte')], attente: 8, txt: 'Ouvrez la vidange de carburant', voix: 'copilote', radio: 'Porte de soute mal verrouillée. Rien de grave, mais on rentre. À cette masse, le train n’aimerait pas\u00a0: on vidange\u00a0?' },
        { type: 'tenir', duree: 32, hauteurMin: 1500, inclinaison: 32, vitesse: [95, 150], txt: 'Vidange\u00a0: restez au-dessus de 1\u00a0500\u00a0m, vers le large', voix: 'copilote', radio: 'Deux longs voiles blancs derrière les ailes. Tenez l’altitude\u00a0: le kérosène s’évapore bien avant la mer.' },
        { type: 'ellipse', txt: 'Vingt minutes plus tard', depart: vol('04R', 11500, 700, { y: 640, tourne: -6, vitesse: 92, pente: -1, gaz: 0.42, train: false, volets: 0.25, carburant: 24000 }) },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Posez-vous sur la 04 droite', radio: 'Zénith 70, la piste est inspectée, les pompiers vous suivront jusqu’au parking. Autorisé à l’atterrissage 04 droite.' },
        { type: 'arreter', txt: 'Freinez long, freinez doux', voix: 'copilote', radio: 'Deux cent cinquante tonnes, et pas un café renversé. Bravo.' }],
      objectifs: [FINI, but('Toucher à moins de 1,2\u00a0m/s', 'touche', 1.2), but('S’arrêter avec 500\u00a0m de piste devant soi', 'reste', 500)],
      conseils: { defaut: 'Un gros-porteur se pilote dix secondes à l’avance. Stabilisez tout à dix kilomètres, et ne bougez plus que du bout des doigts.', dur: 'L’inertie est énorme. En réaliste, commencez l’arrondi à vingt mètres, très progressivement\u00a0; en assisté, gaz au ralenti, il se pose tout seul.', court: 'Une vitesse juste au seuil vaut mieux qu’un grand coup de frein\u00a0: chaque dizaine de kilomètres à l’heure en trop mange deux cents mètres.' } },

    /* ------------------------------------------------------------ Urgences */

    { id: 'feu-moteur', n: 22, nom: 'Feu au moteur droit', chapitre: 'urgences', avion: 'comete', lieu: 'Nice, retour immédiat', duree: 6, niveau: 4,
      heure: 10.5, meteo: { nom: 'Matin voilé', type: 'voile', nuages: 0.45, base: 1700, visibilite: 26000, vent: vent(50, 4, 1), pluie: 0, houle: 0.2 },
      depart: { piste: 'nice-04r', sens: '04R' }, carte: { x: 4600, z: -5600 },
      brief: 'Les roues viennent de quitter le sol quand une cloche se met à sonner. Pilotez d’abord\u00a0; puis robinet, poignée, extincteur, dans l’ordre et sans vous tromper de moteur. Ensuite seulement, demi-tour par la mer.',
      pannes: [{ quand: { hauteur: 130 }, id: 'feu', options: { moteur: 2, gravite: 3 } }],
      etapes: [
        { type: 'decoller', txt: 'Pleins gaz, puis tirez doucement à 260\u00a0km/h', radio: 'Comète 512, autorisée au décollage 04 droite, vent du 050, 8\u00a0nœuds.' },
        { type: 'attendre', panne: 0, txt: 'Rentrez le train et montez', voix: 'copilote', radio: 'Vario positif. Rentrez le train.' },
        { type: 'procedure', gestes: [geste('moteur2.robinet', false, 'Robinet du moteur 2 fermé'), geste('moteur2.feu', true, 'Poignée feu du moteur 2 tirée'), geste('moteur2.extincteur1', true, 'Premier extincteur percuté')], attente: 12, txt: 'Feu moteur 2\u00a0: robinet, poignée, extincteur', voix: 'copilote', radio: 'Feu moteur deux\u00a0! Feu moteur deux\u00a0! Je confirme\u00a0: le droit. Volez, je lis la liste.' },
        { type: 'atterrir', pistes: ['nice-04r', 'nice-04l'], sens: ['04R', '04L'], txt: 'Demi-tour par la mer, et revenez vous poser', radio: 'Comète 512, on voit votre fumée. Toutes les pistes sont à vous, virez à droite au-dessus de la mer, les secours vous attendent.' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'pompiers', radio: 'Pompiers à Comète\u00a0: plus de flammes, plus de fumée. Vous pouvez souffler, commandant.' }],
      repliques: [{ quand: { etape: 3, apres: 14 }, voix: 'cabine', txt: 'Cabine à poste. Les passagers sont calmes. Enfin… presque tous.' }, { quand: { etape: 3, apres: 24 }, voix: 'copilote', txt: 'Un seul moteur pousse\u00a0: un peu de pied à gauche, et gardez vingt kilomètres à l’heure de mieux.' }],
      objectifs: [FINI, but('Finir la procédure feu en moins de 40\u00a0secondes', 'reaction', 40), but('Se poser à moins de 10\u00a0m de l’axe', 'axe', 10)],
      conseils: { defaut: 'D’abord voler droit, ensuite éteindre. Un avion qui monte sur un moteur pardonne dix secondes de réflexion, pas une inclinaison à soixante degrés.', decrochage: 'Avec un seul moteur, ne levez pas trop le nez\u00a0: montez doucement, à 270\u00a0km/h au moins.', axe: 'Le moteur vivant pousse l’avion de travers. Un peu de palonnier du côté du moteur qui tourne, et tout redevient droit.' } },

    { id: 'envers', n: 23, nom: 'À l’envers', chapitre: 'urgences', avion: 'mistral', lieu: 'Baie de Cannes', duree: 3, niveau: 4,
      heure: 13.5, meteo: { nom: 'Grand beau', type: 'beau', nuages: 0.1, base: 2400, visibilite: 45000, vent: vent(350, 2, 0), pluie: 0, houle: 0.1 },
      depart: vol('35', 9000, 0, { y: 560, vitesse: 78, pente: 0, gaz: 0.6, train: true, volets: 0 }), carte: { x: -16900, z: 21300 },
      brief: 'Le tuyau qui boit l’essence s’est coincé en haut du réservoir\u00a0: votre moteur ne tourne plus que la tête en bas. Retournez-vous, il repart\u00a0; remettez-vous à l’endroit, il se tait. La piste est à huit kilomètres. À vous de jouer.',
      pannes: [{ quand: { etape: 1 }, id: 'maison-plongeur' }],
      etapes: [
        { type: 'cap', cap: 350, tol: 10, txt: 'Tenez le cap 350, face à la piste', radio: 'Cannes tour, bonjour Mistral. Belle séance\u00a0! Rentrez tranquillement, piste 35.' },
        { type: 'figure', nom: 'dos', duree: 3, txt: 'Moteur muet\u00a0: passez sur le dos\u00a0!', voix: 'mecano', radio: 'Il s’est arrêté\u00a0? Le plongeur doit être coincé en haut… Écoutez-moi bien\u00a0: retournez l’avion. Oui, sur le dos\u00a0!' },
        { type: 'dos', sens: '35', distance: 2700, plancher: true, txt: 'Restez sur le dos jusqu’à l’entrée de la baie', voix: 'mecano', radio: 'Il repart\u00a0! Ha\u00a0! Gardez la tête en bas et poussez un peu pour tenir l’altitude. Vous vous retournerez au dernier moment.' },
        { type: 'atterrir', pistes: ['cannes-17'], sens: '35', txt: 'À l’endroit\u00a0! Planez jusqu’à la piste', radio: 'Mistral, euh… vous êtes à l’envers. Enfin, autorisé à l’atterrissage, dans le sens que vous voudrez.' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'mecano', radio: 'Celle-là, je l’encadre au-dessus de l’établi. Dans le bon sens, promis.' }],
      objectifs: [FINI, but('Sur le dos, rester au-dessus de 250\u00a0m', 'plancher', 250), but('Se poser à moins de 600\u00a0m du seuil', 'zone', 600)],
      conseils: { defaut: 'Sur le dos, tout est à l’envers\u00a0: le geste qui baisse le nez fait monter. Ne touchez à rien, l’avion tient tout seul.', court: 'Montez un peu pendant que le moteur tourne\u00a0: 350\u00a0m à l’entrée de la baie suffisent pour planer jusqu’aux chiffres.', eau: 'Retournez-vous plus tôt\u00a0: chaque seconde à l’endroit, sans moteur, coûte huit mètres.' } },

    { id: 'fuite', n: 24, nom: 'Trois minutes de kérosène', chapitre: 'urgences', avion: 'comete', lieu: 'Au large de Théoule', duree: 5, niveau: 4,
      heure: 14.75, meteo: { nom: 'Beau temps', type: 'beau', nuages: 0.25, base: 1900, visibilite: 35000, vent: vent(10, 3, 0), pluie: 0, houle: 0.2 },
      depart: { x: -24800, y: 1250, z: 21600, cap: 72, vitesse: 112, pente: 0, gaz: 0.4, train: false, volets: 0, carburant: 125 }, carte: { x: -24200, z: 19600 },
      brief: 'Un réservoir percé, trois minutes de vol, deux pistes. Cannes est toute proche, mais courte comme un mouchoir. Nice est longue, mais il faudra sans doute la finir en planeur. Personne ne choisira à votre place.',
      etapes: [
        { type: 'procedure', gestes: [geste('intercom', true, 'Réservoirs reliés'), geste('detresse', true, 'Appel de détresse lancé')], attente: 6, txt: 'Reliez les réservoirs, appelez à l’aide', voix: 'copilote', radio: 'La fuite a tout emporté, sauf cent vingt-cinq kilos. Trois minutes, commandant. Un peu plus, si vous avez la main légère sur les gaz.' },
        { type: 'atterrir', pistes: ['cannes-17', 'nice-04r', 'nice-04l'], sens: ['35', '04R', '04L'], txt: 'Cannes tout de suite, ou Nice en planant\u00a0?', radio: 'Comète 512, Cannes 35 libre, 1\u00a0130\u00a0mètres\u00a0; Nice 04 libre, 2\u00a0960\u00a0mètres. Dites-nous seulement où envoyer les pompiers.' },
        { type: 'arreter', txt: 'Freins à fond, jusqu’à l’arrêt', voix: 'copilote', radio: 'Les moteurs s’éteignent tout seuls. On peut difficilement faire plus juste.' }],
      objectifs: [FINI, but('Toucher à moins de 2\u00a0m/s', 'touche', 2), but('S’arrêter avec 60\u00a0m de piste devant soi', 'reste', 60)],
      conseils: { defaut: 'Décidez dans les dix premières secondes et ne changez plus d’avis\u00a0: un demi-tour coûte plus cher qu’une piste courte.', court: 'Pour Nice, gardez de l’altitude jusqu’au cap d’Antibes\u00a0: la Comète plane dix-sept fois sa hauteur, train rentré. Sortez le train au dernier moment.', long: 'Pour Cannes, arrivez à 250\u00a0km/h, pas un de plus, et posez les roues dans les cent premiers mètres.', dehors: 'Pour Cannes, arrivez à 250\u00a0km/h, pas un de plus, et posez les roues dans les cent premiers mètres.' } },

    { id: 'altitude', n: 25, nom: 'L’air se fait rare', chapitre: 'urgences', avion: 'zenith', lieu: 'Au-dessus de la mer, face à Monaco', duree: 5, niveau: 4,
      heure: 11.25, meteo: { nom: 'Bleu d’altitude', type: 'beau', nuages: 0.3, base: 1600, visibilite: 60000, vent: vent(30, 4, 0), pluie: 0, houle: 0.2 },
      depart: { x: 25500, y: 6600, z: 14500, cap: 262, vitesse: 185, pente: 0, gaz: 0.55, train: false, volets: 0 }, carte: { x: 21800, z: -500 },
      brief: 'À 6\u00a0600\u00a0mètres, un joint cède et l’air de la cabine s’en va. Masque sur le visage, gaz réduits, aérofreins\u00a0: plongez vers l’air épais, sans jamais dépasser la vitesse rouge. En bas, tout le monde respire.',
      pannes: [{ quand: { etape: 1 }, id: 'decompression', options: { gravite: 4 }, reagir: { cle: 'masques', valeur: true } }],
      etapes: [
        { type: 'cap', cap: 262, tol: 10, txt: 'Croisière\u00a0: tenez le cap 262', voix: 'cabine', radio: 'Commandant, le café arrive. Il fait un temps superbe, on voit la Corse d’un côté et les Alpes de l’autre.' },
        { type: 'procedure', gestes: [geste('masques', true, 'Masques sur le visage')], attente: 6, txt: 'Masques d’abord, le reste ensuite', voix: 'copilote', radio: 'Décompression\u00a0! Mettez votre masque, je mets le mien. Vous m’entendez\u00a0? Bien\u00a0: on descend\u00a0!' },
        { type: 'descendre', max: 3000, chrono: true, txt: 'Descente d’urgence\u00a0: passez sous 3\u00a0000\u00a0m', radio: 'Zénith 70, descente d’urgence reçue, l’espace est vide sous vos ailes. Rappelez à 3\u00a0000\u00a0mètres.' },
        { type: 'tenir', duree: 5, vz: [-6, 6], inclinaison: 15, txt: 'Doucement\u00a0: remettez-vous à plat', voix: 'cabine', radio: 'Ici la cabine\u00a0: tout le monde respire. Une dame demande si c’était prévu au programme.' },
        { type: 'ellipse', txt: 'Neuf minutes plus tard', depart: vol('04R', 9500, -500, { y: 540, tourne: 5, vitesse: 90, pente: -1, gaz: 0.42, train: false, volets: 0.25 }) },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Posez-vous sur la 04 droite', radio: 'Zénith 70, autorisé à l’atterrissage 04 droite. Il y a des couvertures et du chocolat chaud pour tout le monde.' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'cabine', radio: 'Écoutez-les applaudir… Même la dame du troisième rang.' }],
      objectifs: [FINI, but('Passer sous 3\u00a0000\u00a0m en moins de 2\u00a0min 40', 'descente', 160), but('Toucher à moins de 1,2\u00a0m/s', 'touche', 1.2)],
      conseils: { defaut: 'Masque, gaz au ralenti, aérofreins, et le nez vers le bas\u00a0: dans cet ordre, sans rien sauter.', survitesse: 'L’aiguille ne doit jamais entrer dans le rouge\u00a0: les aérofreins font descendre plus vite sans accélérer. Sortez-les.' } },

    { id: 'sondes', n: 26, nom: 'L’aiguille menteuse', chapitre: 'urgences', avion: 'comete', lieu: 'Dans les nuages, face à Cannes', duree: 5, niveau: 4,
      heure: 8.75, meteo: { nom: 'Nuages givrants', type: 'givre', nuages: 1, base: 420, visibilite: 6000, vent: vent(60, 4, 1), pluie: 0.2, houle: 0.3 },
      depart: vol('04R', 25500, -600, { y: 1500, tourne: 1, vitesse: 118, pente: 0, gaz: 0.33, train: false, volets: 0 }), carte: { x: -15800, z: 18100 },
      brief: 'La glace a bouché les sondes\u00a0: l’indicateur de vitesse raconte n’importe quoi, et deux alarmes se contredisent. L’avion, lui, va très bien. Nez à quatre degrés, gaz à un tiers, et laissez hurler. Il reste une sonde de secours.',
      pannes: [{ quand: { etape: 1 }, id: 'sondes', options: { gravite: 3 } }],
      etapes: [
        { type: 'cap', cap: 40, tol: 8, txt: 'Tenez le cap 040 et l’altitude', radio: 'Comète 512, cap 040, maintenez 1\u00a0500\u00a0mètres, attendez-vous à la 04 droite. Du givre est signalé dans la couche.' },
        { type: 'tenir', duree: 15, assiette: [1.5, 7], gaz: [0.22, 0.5], inclinaison: 12, ecartAlt: true, txt: 'Nez à 4°, gaz à un tiers\u00a0: ne bougez plus', voix: 'copilote', radio: 'Trop vite\u00a0! Non, trop lent\u00a0! Les deux à la fois\u00a0? C’est impossible\u00a0: les sondes mentent. On revient aux bases, assiette et poussée.' },
        { type: 'procedure', gestes: [geste('sonde.secours', true, 'Sonde de secours en service')], attente: 6, txt: 'Passez sur la sonde de secours', voix: 'copilote', radio: 'Celle de droite est peut-être restée libre. Basculez sur la sonde de secours… Et voilà\u00a0: l’aiguille redevient raisonnable.' },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Descendez aux instruments vers la 04 droite', radio: 'Comète 512, autorisée approche aux instruments 04 droite. Plafond 420\u00a0mètres\u00a0: vous verrez la mer avant nous.', passage: true },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'copilote', radio: 'La prochaine fois qu’une aiguille panique, je lui raconterai cette histoire.' }],
      objectifs: [FINI, but('Alarmes hurlantes, garder l’altitude à 60\u00a0m près', 'ecartAlt', 60), but('Toucher à moins de 1,8\u00a0m/s', 'touche', 1.8)],
      conseils: { defaut: 'Quand la vitesse ment, l’assiette et la poussée disent la vérité\u00a0: quatre degrés, un tiers des gaz, et l’avion vole tout seul.', decrochage: 'L’alarme vous a fait lever le nez\u00a0? C’était le piège. Un avion qui volait bien il y a dix secondes vole encore bien.', survitesse: 'L’alarme vous a fait pousser\u00a0? C’était le piège. Gardez l’assiette, oubliez l’aiguille.' } },

    { id: 'volets', n: 27, nom: 'Un volet sur deux', chapitre: 'urgences', avion: 'pelican', lieu: 'Cannes, piste 35', duree: 4, niveau: 4,
      heure: 15.75, meteo: { nom: 'Fin de mistral', type: 'mistral', nuages: 0.2, base: 2300, visibilite: 55000, vent: vent(320, 7, 2), pluie: 0, houle: 0.45 },
      depart: vol('35', 8800, 1300, { y: 560, tourne: -8, vitesse: 62, pente: 0, gaz: 0.35, train: true, volets: 0.4 }), carte: { x: -16500, z: 15200 },
      brief: 'Le volet droit est sorti, le gauche boude\u00a0: l’avion veut basculer et ne pense qu’à ça. Trouvez d’abord, haut et tranquille, la vitesse où il se laisse encore tenir. Ce sera votre vitesse d’approche, et la piste n’est pas longue.',
      pannes: [{ quand: { depart: true }, id: 'voletsDissym', options: { cote: 'gauche', gravite: 3 } }],
      etapes: [
        { type: 'tenir', duree: 12, vitesse: [47, 58], inclinaison: 14, hauteurMin: 250, txt: 'Essai\u00a0: tenez les ailes à plat entre 175 et 205\u00a0km/h', voix: 'copilote', radio: 'Volet gauche coincé, il penche. Avant d’aller vers le sol, on essaie ici\u00a0: ralentissez jusqu’à ce que ça tienne encore, tout juste.' },
        { type: 'atterrir', pistes: ['cannes-17'], sens: '35', txt: 'Gardez cette vitesse, et posez-vous sur la 35', radio: 'Pélican 21, piste 35, 1\u00a0130\u00a0mètres, vent du 320, 14\u00a0nœuds. On ne vous parle plus, on vous regarde.', passage: true },
        { type: 'arreter', txt: 'Freins et inverseurs, jusqu’à l’arrêt', voix: 'mecano', radio: 'Vous me l’avez ramené en un seul morceau. Je vous embrasse. Enfin, je vous serre la main.' }],
      objectifs: [FINI, but('Toucher à moins de 1,5\u00a0m/s', 'touche', 1.5), but('S’arrêter avec 200\u00a0m de piste devant soi', 'reste', 200)],
      conseils: { defaut: 'Trop lentement, l’aile malade décroche la première\u00a0; trop vite, la piste est trop courte. La bonne vitesse est celle que vous avez essayée là-haut.', aile: 'N’inclinez jamais à plus de quinze degrés\u00a0: du côté du volet rentré, l’avion ne reviendrait pas.', dehors: 'Visez les premiers mètres et cassez la vitesse dès le toucher\u00a0: inverseurs, puis freins.' } },

    /* ------------------------------------------------------------ Maîtrise */

    { id: 'confiance', n: 28, nom: 'Les mains sur les genoux', chapitre: 'maitrise', avion: 'zenith', lieu: 'Nice, sous le brouillard', duree: 4, niveau: 4,
      heure: 6.75, meteo: { nom: 'Purée de pois', type: 'brouillard', nuages: 1, base: 45, visibilite: 600, vent: vent(40, 2, 0), pluie: 0, houle: 0.05 },
      depart: vol('04R', 14500, 500, { y: 700, tourne: -4, vitesse: 96, pente: 0, gaz: 0.42, train: false, volets: 0.25 }), carte: { x: -7100, z: 10400 },
      brief: 'On ne voit pas le bout de l’aile. Cette fois, c’est l’automate qui se pose, et votre métier est de le surveiller. Armez l’approche, les mains sur les genoux… mais gardez-les prêtes\u00a0: les machines ont aussi leurs humeurs.',
      pilote: { autoland: false }, pannes: [{ quand: { etape: 2 }, id: 'maison-automate' }],
      etapes: [
        { type: 'automate', piste: 'nice-04r', sens: '04R', attente: 12, txt: 'Engagez le pilote automatique, mode approche', radio: 'Zénith 70, autorisé approche de précision 04 droite. Visibilité 600\u00a0mètres. On vous entend, c’est déjà ça.' },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, auto: true, jusqua: { hauteur: 55 }, txt: 'Surveillez\u00a0: axe, pente, vitesse', voix: 'automate', radio: 'Axe capturé. Pente capturée. Je m’en occupe.' },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'À vous\u00a0: gardez l’axe, laissez-le se poser', reel: 'À vous\u00a0: gardez l’axe, arrondissez à vingt mètres', voix: 'copilote', radio: 'Débrayé\u00a0! Il a débrayé\u00a0! À vous les commandes, la piste est là, juste là\u00a0!' },
        { type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', radio: 'Zénith 70, bienvenue à Nice. Ne bougez plus\u00a0: la voiture jaune vous cherche aussi.' }],
      repliques: [{ quand: { etape: 1, distance: 5000 }, voix: 'copilote', txt: 'Trois cents mètres. Rien. Blanc partout. J’adore ce métier.' }],
      objectifs: [FINI, but('Se poser à moins de 6\u00a0m de l’axe', 'axe', 6), but('Toucher à moins de 1,2\u00a0m/s', 'touche', 1.2)],
      conseils: { defaut: 'Quand il débraye, l’avion est déjà bien placé. Ne corrigez presque rien\u00a0: gardez l’axe, laissez descendre. En réaliste, arrondissez à vingt mètres.', dur: 'La surprise fait pousser ou figer. Respirez, regardez le bout de la piste, et ne bougez que du bout des doigts.' } },

    { id: 'mouettes', n: 29, nom: 'Un nuage de mouettes', chapitre: 'maitrise', avion: 'comete', lieu: 'Baie des Anges', duree: 3, niveau: 5,
      heure: 17.25, meteo: { nom: 'Fin d’après-midi', type: 'beau', nuages: 0.25, base: 2000, visibilite: 35000, vent: vent(60, 3, 0), pluie: 0, houle: 0.1 },
      depart: { piste: 'nice-04r', sens: '04R' }, carte: { x: 5900, z: -1100 },
      brief: 'Un nuage de mouettes, deux bruits sourds, et plus un moteur. Trop bas pour revenir, la ville devant. Reste la plus belle piste du monde\u00a0: la baie des Anges. Train rentré, ailes à plat, et posez la Comète sur l’eau.',
      pannes: [{ quand: { hauteur: 300 }, id: 'oiseaux', options: { moteur: 1, gravite: 4 } }, { quand: { hauteur: 300 }, id: 'oiseaux', options: { moteur: 2, gravite: 4 } }],
      etapes: [
        { type: 'decoller', txt: 'Pleins gaz, puis tirez doucement à 260\u00a0km/h', radio: 'Comète 512, autorisée au décollage. Quelques mouettes signalées au-dessus de la digue, rien de méchant.' },
        { type: 'attendre', panne: 0, txt: 'Rentrez le train et montez', voix: 'copilote', radio: 'Vario positif, rentrez le train. Tiens, qu’est-ce que… Attention, des oiseaux\u00a0!' },
        { type: 'amerrir', zone: { x: 6100, z: -300, r: 1100 }, txt: 'Virez vers la mer, et amerrissez ailes à plat', voix: 'copilote', radio: 'Plus rien, ni l’un ni l’autre\u00a0! La piste, on ne l’atteindra pas. La baie. Prenez la baie\u00a0!' }],
      repliques: [{ quand: { etape: 2, sous: 170 }, voix: 'copilote', txt: 'Volets, oui. Train, non\u00a0! Gardez la vitesse, et les ailes bien à plat.' }, { quand: { etape: 2, sous: 60 }, voix: 'cabine', txt: 'Têtes baissées\u00a0! Têtes baissées\u00a0!' }],
      objectifs: [FINI, but('Toucher l’eau à moins de 1,8\u00a0m/s', 'touche', 1.8), but('Tout près des bateaux\u00a0: à moins de 800\u00a0m de la zone', 'zoneEau', 800)],
      conseils: { defaut: 'Tout de suite le nez vers le bas\u00a0: sans moteur, votre altitude est votre carburant. Virez vers la mer en douceur, puis ne pensez plus qu’aux ailes à plat.', aile: 'La première aile qui touche fait pivoter l’avion. Horizon bien droit avant tout le reste.', train: 'Un train sorti accroche l’eau et retourne l’avion. Rentrez-le.', relief: 'La ville et la colline sont plus hautes que la piste\u00a0: virez tout de suite vers la mer, en douceur, et gardez votre hauteur jusqu’à elle.', decrochage: 'En dessous de 230\u00a0km/h, elle tombe au lieu de se poser. Poussez, puis arrondissez une seule fois.' } },

    { id: 'essai', n: 30, nom: 'Quatre allumettes', chapitre: 'maitrise', avion: 'zenith', lieu: 'Zone d’essais, au large', duree: 5, niveau: 4,
      heure: 14, meteo: { nom: 'Ciel réservé', type: 'beau', nuages: 0.15, base: 2600, visibilite: 60000, vent: vent(80, 3, 0), pluie: 0, houle: 0.15 },
      depart: { x: 3500, y: 3200, z: 12500, cap: 95, vitesse: 135, pente: 0, gaz: 0.5, train: false, volets: 0 }, carte: { x: 6800, z: 12600 },
      brief: 'Vol d’essai\u00a0: couper les moteurs un par un, puis tous à la fois, et vérifier qu’ils se rallument. Le constructeur dit que oui. Votre assureur préfère ne pas savoir. Altitude de sécurité\u00a0: 2\u00a0000\u00a0mètres.',
      etapes: [
        { type: 'procedure', gestes: [geste('moteur1.robinet', false, 'Moteur 1 coupé')], attente: 5, passage: true, txt: 'Fiche 1\u00a0: coupez le moteur 1', voix: 'essais', radio: 'Enregistreurs en marche. Fiche 1\u00a0: extinction du moteur 1. Quand vous voulez, commandant.' },
        { type: 'tenir', duree: 8, cap: 95, tol: 10, inclinaison: 15, vz: [-6, 6], txt: 'Tenez le cap 95\u00a0sur trois moteurs', voix: 'essais', radio: 'Il tire à gauche, c’est attendu. Tenez votre cap, je mesure.' },
        { type: 'procedure', gestes: rallume(1), suite: true, attente: 7, txt: 'Fiche 2\u00a0: rallumez le moteur 1', voix: 'essais', radio: 'Parfait. Rallumage en vol\u00a0: démarreur, on attend qu’il tourne, et le robinet ensuite.' },
        { type: 'procedure', gestes: [geste('moteur3.robinet', false, 'Moteur 3 coupé'), geste('moteur4.robinet', false, 'Moteur 4 coupé')], attente: 6, txt: 'Fiche 3\u00a0: coupez les moteurs 3 et 4', voix: 'essais', radio: 'Fiche 3, celle que je préfère\u00a0: les deux moteurs de droite. Du pied à gauche, vous allez en avoir besoin.' },
        { type: 'tenir', duree: 10, cap: 95, tol: 12, inclinaison: 18, vz: [-9, 6], txt: 'Dix secondes au cap 95, deux moteurs du même côté', voix: 'essais', radio: 'Dix secondes. Je sais, c’est long. Ne respirez pas si ça vous aide.' },
        { type: 'procedure', gestes: [geste('moteur1.robinet', false, 'Moteur 1 coupé'), geste('moteur2.robinet', false, 'Moteur 2 coupé')], attente: 6, txt: 'Fiche 4\u00a0: coupez aussi les moteurs 1 et 2', voix: 'essais', radio: 'Fiche 4. Les quatre. Oui, les quatre\u00a0: j’ai vérifié trois fois l’orthographe.' },
        { type: 'tenir', duree: 12, vitesse: [98, 170], inclinaison: 20, txt: 'Écoutez\u00a0: douze secondes de silence', voix: 'essais', radio: 'Trois cents tonnes qui planent. On n’entend plus que mon stylo.' },
        { type: 'procedure', gestes: rallume(1, 2, 3, 4), suite: true, attente: 14, plancher: true, txt: 'Fiche 5\u00a0: rallumez les quatre', voix: 'essais', radio: 'Et maintenant, les quatre allumettes, l’une après l’autre. Prenez votre temps. Enfin… pas trop.' },
        { type: 'tenir', duree: 5, vz: [-4, 10], inclinaison: 15, plancher: true, txt: 'Remettez des gaz et volez droit', voix: 'essais', radio: 'Un, deux, trois… quatre\u00a0! Essai concluant. Rentrez, c’est moi qui paie le café.' }],
      objectifs: [FINI, but('Ne jamais passer sous 2\u00a0000\u00a0m', 'plancher', 2000), but('Boucler l’essai en moins de 4\u00a0min 30', 'temps', 270)],
      conseils: { defaut: 'Avant chaque extinction\u00a0: vitesse, cap, ailes à plat. On ne coupe pas un moteur dans un virage.', decrochage: 'Sans moteurs, le nez descend et la vitesse reste. Si vous levez le nez pour garder l’altitude, vous perdez les deux.' } },

    { id: 'orage', n: 31, nom: 'Le souffle de l’orage', chapitre: 'maitrise', avion: 'comete', lieu: 'Nice, sous l’orage', duree: 5, niveau: 5,
      heure: 19, meteo: { nom: 'Orage', type: 'orage', nuages: 1, base: 750, visibilite: 9000, vent: vent(60, 6, 3), pluie: 0.6, houle: 0.5, cellules: 3, rafales: [{ avant: 1500, cote: 0, force: 11, rayon: 1000, debut: 0, duree: 300 }] },
      depart: vol('04R', 9800, -500, { y: 540, tourne: 4, vitesse: 88, pente: -1, gaz: 0.42, train: false, volets: 0.5 }), carte: { x: -3600, z: 5000 },
      brief: 'Sous un orage, l’air tombe du ciel et s’écrase sur la piste\u00a0: l’avion est poussé, puis tiré, puis plaqué. Si l’alarme crie, une seule réponse\u00a0: pleins gaz et le nez vers le haut. La piste sera encore là dans dix minutes.',
      etapes: [
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, jusqua: { hauteur: 140 }, txt: 'Approche 04 droite, prêt à tout', radio: 'Comète 512, autorisée 04 droite. Orage sur l’Estérel, il avance vite. Le précédent a remis les gaz.' },
        { type: 'altitude', min: 450, plancher: true, txt: 'Cisaillement\u00a0: remettez les gaz, tout\u00a0!', voix: 'copilote', radio: 'Cisaillement\u00a0! Cisaillement\u00a0! Pleins gaz, le nez en haut\u00a0! Le train et les volets, seulement quand ça montera.' },
        { type: 'ellipse', txt: 'Douze minutes plus tard', depart: vol('04R', 8200, 400, { y: 455, tourne: -3, vitesse: 86, pente: -1, gaz: 0.42, train: false, volets: 0.5 }), ciel: { nom: 'Éclaircie', type: 'averses', nuages: 0.6, base: 1100, visibilite: 18000, vent: vent(60, 5, 2), pluie: 0.15, houle: 0.45, cellules: 0, rafales: [] } },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'L’orage est passé\u00a0: reposez-la, calmement', radio: 'Comète 512, l’orage est parti vers l’Italie, il nous a laissé l’arc-en-ciel. Piste mouillée, autorisée 04 droite.' },
        { type: 'arreter', txt: 'Piste mouillée\u00a0: freinez long', voix: 'cabine', radio: 'Deux tours de manège pour le prix d’un. Les enfants demandent quand on recommence.' }],
      objectifs: [FINI, but('Remettre les gaz sans passer sous 60\u00a0m', 'plancher', 60), but('Toucher à moins de 1,8\u00a0m/s', 'touche', 1.8)],
      conseils: { defaut: 'Remettre les gaz n’est jamais un échec\u00a0: c’est la manœuvre des grands pilotes. Pleins gaz d’abord, le reste attendra.', dur: 'Le vent de face devient vent de dos en trois secondes\u00a0: la vitesse s’effondre. N’attendez pas de comprendre, mettez tout.' } },

    { id: 'jambe', n: 32, nom: 'Une jambe en l’air', chapitre: 'maitrise', avion: 'comete', lieu: 'Nice, au ras de la tour', duree: 5, niveau: 5,
      heure: 19.5, meteo: { nom: 'Lumière rasante', type: 'beau', nuages: 0.35, base: 1800, visibilite: 32000, vent: vent(45, 3, 0), pluie: 0, houle: 0.15 },
      depart: vol('04R', 7600, 300, { y: 360, tourne: -2, vitesse: 86, pente: -1, gaz: 0.42, train: true, volets: 0.5 }), carte: { x: 2900, z: -2700 },
      brief: 'Deux vertes, une rouge\u00a0: la jambe gauche est restée là-haut. Passez bas devant la tour pour qu’elle regarde. Puis posez-vous sur une seule jambe, l’aile gauche en l’air le plus longtemps possible, comme un funambule.',
      pannes: [{ quand: { depart: true }, id: 'jambe', options: { cote: 'gauche', gravite: 5 }, reste: true }],
      etapes: [
        { type: 'anneaux', txt: 'Passez bas devant la tour', radio: 'Comète 512, approchez, on sort les jumelles. Pas plus bas que l’anneau, s’il vous plaît\u00a0: on tient à nos antennes.', liste: [anneau('04R', 3300, 0, 175, 90), anneau('04R', 400, 0, 75, 60), anneau('04R', -1700, 0, 75, 60)] },
        { type: 'procedure', gestes: [geste('train.secours', true, 'Sortie de secours du train')], attente: 7, txt: 'Pleins gaz, puis essayez la sortie de secours', radio: 'Comète 512, on confirme\u00a0: jambe droite sortie, roue avant sortie, à gauche… rien du tout. Désolés.' },
        { type: 'ellipse', txt: 'Vingt minutes plus tard', depart: vol('04R', 8200, -300, { y: 455, tourne: 2, vitesse: 86, pente: -1, gaz: 0.42, train: true, volets: 0.5 }) },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', ils: true, txt: 'Posez-vous sur la jambe droite', voix: 'copilote', radio: 'Réservoirs presque vides, pompiers des deux côtés. On touche à droite, et vous gardez l’aile gauche en l’air tant qu’elle porte.' },
        { type: 'arreter', txt: 'Manche à droite\u00a0: gardez l’aile gauche en l’air', voix: 'cabine', radio: 'Tout le monde descend. Sur les deux pieds, cette fois.' }],
      objectifs: [FINI, but('Toucher à moins de 1,2\u00a0m/s', 'touche', 1.2), but('Finir à moins de 20\u00a0m de l’axe', 'axeArret', 20)],
      conseils: { defaut: 'Tout est dans la douceur du toucher et dans les ailerons\u00a0: à mesure que l’avion ralentit, inclinez de plus en plus vers la droite.', hors: 'Quand l’aile se pose, l’avion tire à gauche. Contrez au palonnier avant, pas après.' } },

    { id: 'mains-vides', n: 33, nom: 'Les mains vides', chapitre: 'maitrise', avion: 'zenith', lieu: 'Du cap d’Antibes à Nice', duree: 5, niveau: 5,
      heure: 20.25, meteo: { nom: 'Dernière lumière', type: 'voile', nuages: 0.4, base: 2200, visibilite: 30000, vent: vent(42, 5, 0), pluie: 0, houle: 0.15 },
      depart: vol('04R', 15500, -500, { y: 760, tourne: 3, vitesse: 90, pente: 0, gaz: 0.5, train: true, volets: 0.5 }), carte: { x: -8600, z: 14400 },
      brief: 'Plus une goutte de liquide hydraulique\u00a0: le manche ne répond plus. Il reste quatre moteurs. Plus de gaz à gauche, il vire à droite\u00a0; plus de gaz partout, il monte. Des gestes minuscules, très en avance. Personne n’a dit que c’était possible.',
      pannes: [{ quand: { depart: true }, id: 'hydrauliqueTotale', options: { gravite: 5 } }, { quand: { depart: true }, id: 'maison-mains' }],
      gazDifferentiel: true,
      etapes: [
        { type: 'tenir', duree: 12, inclinaison: 14, vz: [-7, 4], txt: 'Apprivoisez-le\u00a0: ailes à plat, aux gaz seulement', voix: 'copilote', radio: 'Le manche est mou comme une cuillère. Essayez les moteurs\u00a0: un peu plus à gauche, il devrait venir à droite… Il vient\u00a0!' },
        { type: 'atterrir', pistes: ['nice-04r'], sens: '04R', txt: 'Vers la 04 droite, par petites touches', radio: 'Zénith 70, toute la côte est à vous. Pas besoin de répondre. On allume la piste comme un soir de fête.', passage: true },
        { type: 'arreter', txt: 'Inverseurs à fond, et tenez l’axe', voix: 'copilote', radio: 'On est par terre. On est… par terre. Commandant, il faudra m’expliquer comment vous avez fait.' }],
      repliques: [{ quand: { etape: 1, distance: 9000 }, voix: 'copilote', txt: 'Il se balance tout seul\u00a0: ne le combattez pas, attendez-le.' }, { quand: { etape: 1, distance: 2500 }, voix: 'copilote', txt: 'Ne réduisez pas encore. Si on coupe, le nez tombe.' }],
      objectifs: [FINI, but('Toucher à moins de 3\u00a0m/s', 'touche', 3), but('Se poser à moins de 15\u00a0m de l’axe', 'axe', 15)],
      conseils: { defaut: 'L’avion répond avec trois secondes de retard\u00a0: donnez un petit ordre, attendez, regardez, recommencez. Celui qui se presse danse avec l’avion.', dur: 'Gardez de la poussée jusqu’au sol\u00a0: c’est elle qui tient le nez.', axe: 'Alignez-vous très loin, à dix kilomètres. Après, il est trop tard pour les grandes corrections.' } }
  ];

  /* ================================================================
   * 4. Le scénariste : ce qu’une mission fait arriver, et ce qu’on en mesure
   *
   *   var U = GG.sim.urgences.suivre(P, { systemes, pilote, graine, replacer })
   *        P         la partie (GG.sim.avionJeu.partie) : lus P.mission, P.a, P.c, P.i, P.etape, P.etapes, P.temps, P.piste, P.contact, P.stat,
   *                  P.assiste ; appelés P.dit(type, details) ; écrit P.progres, P.score, P.stat.touche
   *        systemes, pilote   facultatifs (GG.sim.systemes, GG.sim.pilote) : sans eux, les pannes sont imitées au plus simple
   *        replacer  function (depart, ciel) : ellipse. Replace l’avion, change la météo, refait les systèmes et les rend (ou rien)
   *
   *   U.commander(c, dt)       après avoir lu le joueur et après systemes.pas, avant le modèle de vol : les pannes qui touchent aux commandes ;
   *                            pose aussi c.figure (vol dos à tenir) et c.amerrir (true : le modèle de vol accepte de poser sur l’eau un avion sans coque)
   *   U.pas(dt)                une fois par image, après le modèle de vol
   *   U.etape(e, dt) → bool    étapes neuves : true quand elle est finie (et jamais pour un type inconnu d’ici)
   *   U.jusqua(e) → bool       étape 'atterrir' à interrompre (remise de gaz, changement de piste, automate qui débraye)
   *   U.viser(e, g) → bool     remplit la cible g { type, x, y, z, txt, rayon } (amerrissage)
   *   U.conseil(e) → texte ou null
   *   U.geste(cle, valeur)     à appeler pour chaque commande du tableau acceptée ; U.suivant() → { cle, valeur, txt } : la touche unique
   *   U.objectif(test) → { ok, valeur } ou null si ce n’est pas un test d’ici
   *   U.photo() → texte ; U.remettre(texte)     point de passage ; U.recommencer()
   *   U.noir                   true : plus d’électricité (écrans, phares, radio) ; U.lampe : 'vert' quand la tour répond à la lampe
   *   U.journal                { nomDePanne: instant } ; U.mesures { reaction, descente, plancher, gmax, ecartSol, ecartAlt, axeArret, reste, zoneEau, erreurs }
   *
   * Étapes neuves (d = la description dans la mission)
   *   attendre   { panne: n | duree }                        jusqu’à ce que la panne n arrive
   *   procedure  { gestes:[{ cle, valeur, txt, vu, pret }], suite, attente }   tous les gestes faits (dans l’ordre si suite ; vu : l’effet
   *                                                          qui compte, { cle, valeur } ; pret : { cle, min }, trop tôt sinon). Assisté : le copilote
   *                                                          s’en charge si rien ne vient pendant trois fois « attente » secondes
   *   tenir      { duree, vitesse:[a, b], altitude:[a, b], hauteurMin, assiette:[a, b], inclinaison, vz:[a, b], gaz:[a, b], cap + tol }
   *   descendre  { max }        passer sous une altitude
   *   dos        { sens, distance }   rester sur le dos jusqu’à tant de mètres du seuil
   *   amerrir    { zone:{ x, z, r } }  posé et ralenti sur l’eau
   *   automate   { piste, sens }  pilote automatique engagé en mode approche
   *   ellipse    { depart, ciel }  « Vingt minutes plus tard » : fondu au noir, l’avion est ailleurs
   * Champs ajoutés à des étapes connues : atterrir.jusqua { hauteur | distance }, atterrir.auto, arreter.sol, plancher:true, ecartAlt:true
   *
   * quand : conditions réunies ensemble. depart, temps (s), etape (numéro atteint), apres (s dans cette étape), hauteur (au-dessus de),
   *         sous (au-dessous de, en vol), vitesse (m/s, ou [min, max] tirée au sort à chaque essai), distance (m du seuil)
   * ================================================================ */

  /* pannes que les systèmes ne connaissent pas : elles tiennent au scénario */
  var MAISON = { 'maison-train': 1, 'maison-noir': 1, 'maison-plongeur': 1, 'maison-automate': 1, 'maison-silence': 1, 'maison-porte': 1, 'maison-mains': 1 };

  function suivre(P, o) {
    o = o || {};
    var m = P.mission, PN = m.pannes || [], RE = m.repliques || [], vol = GG.sim.vol, essai = 0, E = null;
    var U = { systemes: o.systemes || null, pilote: o.pilote || null, noir: false, lampe: null, journal: {}, mesures: null, defaut: null, attente: null };
    var suiv = { cle: '', valeur: null, txt: '' }, vu = { ok: false, valeur: '' }, J = juge(P);
    U.juge = J;

    function dit(t, x) { if (P.dit) P.dit(t, x); }
    function systeme(nom) { var s = U.systemes; return s && typeof s[nom] === 'function' ? s : null; }

    U.recommencer = function () {
      var h = hasard(brasse(nb(o.graine, 1) * 131 + (m.n || 0) * 17 + essai++)), i, v;
      E = { p: [], r: [], n: 0, fait: [], tE: 0, iE: -1, tCo: 0, tPanne: null, reaction: null, mesurer: -1, dos: 0, volets: null, y0: 0, roulis: 0, tang: 0, gazRef: null, alt0: null, noir: false, sac: 0, muet: false, g: 0, fini: null };
      for (i = 0; i < PN.length; i++) { v = PN[i].quand.vitesse; E.p.push({ f: false, t: 0, s: v && v.length ? v[0] + (v[1] - v[0]) * h() : v, k: false }); }
      for (i = 0; i < RE.length; i++) E.r.push(false);
      U.mesures = { reaction: null, descente: null, plancher: null, gmax: null, ecartSol: null, ecartAlt: null, axeArret: null, reste: null, zoneEau: null, erreurs: 0 };
      U.journal = {}; U.noir = false; U.lampe = null; U.defaut = null; J.recommencer();
    };
    U.deplacer = function (dx, dz) { J.deplacer(dx, dz); };
    U.photo = function () { return JSON.stringify({ E: E, m: U.mesures, j: U.journal }); };
    U.remettre = function (texte) {
      var q = JSON.parse(texte), i;
      E = q.E; U.mesures = q.m; U.journal = q.j; U.noir = E.noir; U.defaut = null; E.iE = -1; J.recommencer();
      /* moteurs coupés par le scénario : le modèle de vol repart moteurs tournants */
      for (i = 0; i < PN.length; i++) if (E.muet || (E.p[i].f && (PN[i].id === 'maison-silence' || (E.p[i].k && PN[i].id === 'oiseaux')))) silence(true);
    };
    /* nouveaux systèmes (ellipse, reprise) : les pannes qui durent y sont remises */
    U.brancher = function (s, p) {
      var i;
      if (s) { U.systemes = s; for (i = 0; i < PN.length; i++) if (E.p[i].f && PN[i].reste) s.panne(PN[i].id, PN[i].options || {}); }
      if (p) U.pilote = p;
    };

    function quand(q, x) {
      var a = P.a, R = P.piste;
      if (q.temps !== undefined && P.temps < q.temps) return false;
      if (q.etape !== undefined && (P.i < q.etape || (P.i === q.etape && P.etape && P.etape.t < nb(q.apres, 0)))) return false;
      if (q.hauteur !== undefined && (a.auSol || a.hauteur < q.hauteur)) return false;
      if (q.sous !== undefined && (a.auSol || a.hauteur > q.sous)) return false;
      if (q.vitesse !== undefined && a.vi < (x ? x.s : q.vitesse)) return false;
      if (q.distance !== undefined && (!R || !(R.d < q.distance))) return false;
      return true;
    }
    function muet(a) {
      var s = U.systemes, l = s && s.etat ? s.etat.moteurs : null, i;
      if (!l || a.carburant <= 0) return a.carburant <= 0;
      for (i = 0; i < l.length; i++) if (l[i].marche) return false;
      return true;
    }
    function silence(oui) { if (vol && vol.panne) vol.panne(P.a, oui); }

    function declenche(n) {
      var d = PN[n], x = E.p[n], ok = false, s = systeme('panne');
      x.f = true; x.t = P.temps;
      if (!MAISON[d.id] && s) ok = s.panne(d.id, d.options || {});
      x.k = !ok;                                              /* true : c’est ce fichier qui l’imite */
      U.journal[d.id] = P.temps;
      if (E.mesurer < 0) { E.mesurer = n; E.tPanne = 0; }
      if (d.id === 'maison-silence' || (x.k && d.id === 'oiseaux')) silence(true);
      if (d.id === 'maison-noir') { E.noir = U.noir = true; E.volets = P.a.volets; }
      if (d.id === 'maison-automate' && U.pilote && U.pilote.etat && U.pilote.etat.engage) U.pilote.engager(false, P.a);
      if (d.id === 'maison-mains') E.gazRef = P.a.gaz;
      if (d.id === 'fuite' && x.k) E.sac = nb(d.options && d.options.debit, 3);
      dit('panne-systeme', { id: d.id, n: n, options: d.options });
    }

    /* ---------- à chaque image, avant le vol : ce que les pannes font au manche ---------- */
    U.commander = function (c, dt) {
      var i, x, id, a = P.a, k, r, e = P.etape;
      c.amerrir = !!e && e.type === 'amerrir';
      if (e && e.type === 'dos') { if (P.assiste !== false) c.figure = 'dos'; c.figures = true; }
      for (i = 0; i < PN.length; i++) {
        x = E.p[i]; if (!x.f) continue;
        id = PN[i].id;
        if (id === 'maison-train') {
          /* des vérins tordus : ni le levier ni la sortie de secours n’y peuvent rien */
          c.train = false; if (a.effets && a.effets.train) { a.effets.train.bloque = true; a.effets.train.secours = false; }
        }
        else if (id === 'maison-noir') { c.volets = E.volets; if (U.systemes && U.systemes.lire && !(P.etape && P.etape.type === 'procedure') && U.systemes.lire('batterie') === true) U.systemes.commande('batterie', false); }
        else if (id === 'maison-mains') {
          /* plus de gouvernes : l’inclinaison du téléphone passe par les manettes, avec leur retard et leur peu de force */
          k = min(1, dt / 2.1); E.roulis += (borne(c.roulis, -1, 1) - E.roulis) * k; c.roulis = 0.5 * E.roulis;
          k = min(1, dt / 1.7); r = borne(1.2 * (c.gaz - E.gazRef) + 0.6 * c.tangage, -0.75, 0.75); E.tang += (r - E.tang) * k; c.tangage = 0.8 * E.tang; c.train = P.mission.depart.train !== false;
          if (!a.auSol) c.lacet = 0;
          /* au sol, les inverseurs marchent encore (de l’air comprimé, et des moteurs), et le frein de secours aussi, un peu */
          if (a.effets) { for (r = 0; r < a.effets.inverseurs.length; r++) a.effets.inverseurs[r] = true; a.effets.freins = max(a.effets.freins, 0.35); }
          E.gazRef += (borne(c.gaz, 0.12, 0.75) - E.gazRef) * min(1, dt / 9);
        } else if (x.k && id === 'voletsDissym') { k = a.volets * borne(a.vi / 55, 0, 1.4); c.roulis = borne(c.roulis + (PN[i].options.cote === 'gauche' ? -1 : 1) * 0.42 * k, -1, 1); }
        else if (x.k && id === 'pneu' && a.auSol && a.vsol > 6) c.lacet = borne(c.lacet + (PN[i].options.cote === 'gauche' ? -1 : 1) * 0.22, -1, 1);
        else if (x.k && id === 'carburateur' && !E.p[i].g) c.gaz = min(c.gaz, 0.34 + 0.1 * sin(P.temps * 5.1));
      }
    };

    /* ---------- à chaque image, après le vol ---------- */
    U.pas = function (dt) {
      var a = P.a, M = U.mesures, i, x, d, c, h, e = P.etape, up;
      if (a.casse || P.phase !== 'vol') return;
      if (E.iE !== P.i) debut(e);
      E.tE += dt;
      for (i = 0; i < PN.length; i++) {
        x = E.p[i]; d = PN[i];
        if (!x.f) { if (quand(d.quand, x)) declenche(i); else continue; }
        if (d.id === 'maison-plongeur') {
          /* le tuyau est coincé en haut du réservoir : l’essence n’y arrive que sur le dos, et il en reste une seconde dans la durite */
          up = 1 - 2 * (a.q.x * a.q.x + a.q.z * a.q.z);
          E.dos = borne(E.dos + (up < -0.25 ? dt * 1.6 : -dt), 0, 1.2);
          if (E.dos > 0.7) silence(false); else if (E.dos <= 0) silence(true);
        } else if (x.k && d.id === 'fuite') a.carburant = max(0, a.carburant - E.sac * dt);
        if (d.reagir && E.reaction === null && i === E.mesurer) {
          h = d.reagir;
          if (h.gaz !== undefined ? P.c.gaz <= h.gaz : vaut(h.cle, h.valeur)) { E.reaction = E.tPanne; M.reaction = E.reaction; }
        }
      }
      if (E.tPanne !== null) E.tPanne += dt;
      for (i = 0; i < RE.length; i++) if (!E.r[i] && quand(RE[i].quand, null)) { E.r[i] = true; if (RE[i].txt) dit('replique', { txt: RE[i].txt, voix: RE[i].voix || 'tour' }); }
      /* plus un moteur vivant (panne sèche, extinctions) : le guidage doit passer au vol plané, et en revenir au rallumage */
      if (!a.auSol && !a.flotte) {
        x = muet(a);
        if (x && !E.muet) { E.muet = true; silence(true); dit('plus-de-moteur'); } else if (!x && E.muet) { E.muet = false; silence(false); }
      }
      /* mesures */
      if (!a.auSol && !a.flotte && (M.gmax === null || a.g > M.gmax)) M.gmax = a.g;
      if (e && e.d.plancher && !a.auSol && (M.plancher === null || a.hauteur < M.plancher)) M.plancher = a.hauteur;
      if (e && e.d.ecartAlt && E.alt0 !== null) M.ecartAlt = max(nb(M.ecartAlt, 0), abs(a.y - E.alt0));
      J.pas(dt);
      if (a.auSol && P.pisteDepart && P.etapes[P.i] && !J.touche) { c = coteDe(P.pisteDepart, a); M.ecartSol = max(nb(M.ecartSol, 0), abs(c)); }
      if (J.arret) { M.axeArret = J.arret.cote; M.reste = J.arret.reste; }
    };
    function coteDe(s, a) { return -(a.x - s.x) * s.uz + (a.z - s.z) * s.ux; }
    /* une commande vaut-elle ce qu’on demande ? Le tableau de bord d’abord, sinon ce que le joueur a fait */
    function vaut(cle, valeur) {
      var s = systeme('lire'), v;
      if (E.fait.indexOf(cle + '=' + valeur) !== -1) return true;
      if (!s || /demarrage|extincteur/.test(cle)) return false;
      v = s.lire(cle); return v !== undefined && v === valeur;
    }

    function debut(e) {
      E.iE = P.i; E.tE = 0; E.tCo = 0; E.n = 0; U.defaut = null; U.lampe = null;
      if (!e) return;
      E.y0 = P.a.y; E.alt0 = P.a.y;
      if (e.d.voix === 'lampe') U.lampe = 'vert';
      if (e.type === 'procedure') { E.fait.length = 0; E.g = 0; }
      if (e.type === 'ellipse') dit('ellipse', { txt: e.d.txt });
    }

    /* ---------- les étapes neuves ---------- */
    U.etape = function (e, dt) {
      var d = e.d, a = P.a, n, ok, q;
      if (E.iE !== P.i) debut(e);
      switch (e.type) {
        case 'attendre':
          P.progres = d.duree ? borne(e.t / d.duree, 0, 1) : 0;
          return d.panne !== undefined ? E.p[d.panne].f : e.t >= nb(d.duree, 3);
        case 'procedure':
          n = gestesFaits(d); P.progres = n / d.gestes.length; E.tCo += dt;
          if (n > E.n) { E.n = n; E.tCo = 0; }
          if (n >= d.gestes.length) {
            E.fini = nb(E.fini, 0) + dt; if (E.fini < 0.5) return false;
            E.fini = null;
            if (E.reaction === null && E.tPanne !== null) { E.reaction = E.tPanne; U.mesures.reaction = E.reaction; }
            P.score += Math.round(150 + 250 * borne(1 - e.t / (4 * d.attente), 0, 1));
            return true;
          }
          /* assisté : le copilote montre, puis fait. Sans tableau de commandes, il fait tout de suite */
          if (P.assiste !== false && E.tCo > (o.tableau === false ? d.attente / d.gestes.length : 3 * d.attente)) {
            q = U.suivant(); if (q) { if (U.systemes && U.systemes.commande) U.systemes.commande(q.cle, q.valeur); U.geste(q.cle, q.valeur, true); E.tCo = o.tableau === false ? 0 : 2 * d.attente; }
          }
          return false;
        case 'tenir':
          U.defaut = manque(d, a); ok = !U.defaut;
          e.n = ok ? e.n + dt : max(0, e.n - dt * 0.6); P.progres = borne(e.n / d.duree, 0, 1);
          if (e.n < d.duree) return false;
          P.score += 250; return true;
        case 'descendre':
          P.progres = borne((E.y0 - a.y) / max(1, E.y0 - d.max), 0, 1);
          if (a.y > d.max) return false;
          U.mesures.descente = E.tPanne === null ? e.t : E.tPanne; P.score += Math.round(500 * borne(1 - U.mesures.descente / 300, 0, 1));
          return true;
        case 'dos':
          q = PISTES[d.sens]; n = (q.x - a.x) * q.ux + (q.z - a.z) * q.uz;
          P.progres = borne(1 - (n - d.distance) / max(1, 9000 - d.distance), 0, 1);
          if (n > d.distance) return false;
          P.score += 500; return true;
        case 'amerrir':
          q = d.zone; n = hyp(a.x - q.x, a.z - q.z); P.progres = borne(1 - (n - q.r) / 6000, 0, 1);
          if (!a.flotte || !P.contact) return false;
          if (U.mesures.zoneEau === null) {
            U.mesures.zoneEau = hyp(P.contact.x - q.x, P.contact.z - q.z);
            if (P.stat) { P.stat.touche = P.contact.vz; P.score += Math.round(700 * borne(1 - (P.contact.vz - 0.6) / 3, 0, 1) + 500 * borne(1 - U.mesures.zoneEau / (2 * q.r), 0, 1)); }
            dit('pose-eau', { vz: P.contact.vz, zone: U.mesures.zoneEau });
          }
          return a.vsol < 12;
        case 'automate':
          q = U.pilote;
          if (!q || !q.etat) { P.progres = borne(e.t / d.attente, 0, 1); return e.t >= d.attente; }
          if (q.etat.engage && (q.etat.piste || q.etat.approche)) return true;
          if (P.assiste !== false && e.t > 2 * d.attente) { q.mode({ approche: d.piste + '/' + d.sens, vitesse: 'auto' }); q.engager(true, a); }
          return false;
        case 'ellipse':
          /* un fondu d’une demi-seconde, on déplace, et le jour revient */
          if (e.n) { e.n += dt; return e.n > 0.7; }
          if (e.t < 0.5) return false;
          e.n = 0.001;
          if (o.replacer) U.brancher(o.replacer(d.depart, d.ciel || null) || null, null);
          E.volets = P.a.volets; return false;
      }
      return false;
    };
    U.jusqua = function (e) {
      var j = e.d.jusqua, a = P.a, R = P.piste;
      if (!j || a.auSol) return false;
      return (j.hauteur !== undefined && a.hauteur < j.hauteur) || (j.distance !== undefined && !!R && R.d < j.distance);
    };
    /* un geste compte quand la commande a la valeur voulue, ou quand son effet se voit (vu : le moteur tourne) */
    function gesteFait(q) { return q.vu && systeme('lire') ? U.systemes.lire(q.vu.cle) === q.vu.valeur : vaut(q.cle, q.valeur); }
    /* assez de tours pour ouvrir le robinet : ceux du démarreur, ou, quand il n’a plus d’air, ceux que le vent donne (plus lents, il faut de la vitesse) */
    var VENT = 15.3;
    function pret(q) { var v; if (!q.pret || !systeme('lire')) return true; v = U.systemes.lire(q.pret.cle); return typeof v !== 'number' || v >= q.pret.min || (v >= VENT && E.tCo > 4); }
    /* un démarreur qui s’est désengagé (plus d’air, vitesse trop faible) se réenclenche ; un robinet ouvert laisse au moteur le temps de s’allumer */
    var encore = { cle: '', valeur: true, txt: '' };
    function relance(q) {
      var m = q.vu && systeme('lire') ? /^moteur(\d)/.exec(q.cle) : null, n;
      if (!m) return null;
      U.attente = 'Patientez\u00a0: le moteur prend ses tours';
      if (U.systemes.lire('moteur' + m[1] + '.demarrage') !== false || U.systemes.lire('moteur' + m[1] + '.phase') === 'allumage') return null;
      n = U.systemes.lire('moteur' + m[1] + '.n2');
      if (typeof n === 'number' && n < VENT && P.a.vi < 0.85 * nb(P.fiche && P.fiche.vitesses && P.fiche.vitesses.vne, 999)) { U.attente = 'Baissez le nez\u00a0: le vent doit faire tourner le moteur'; return null; }
      encore.cle = 'moteur' + m[1] + '.demarrage'; encore.txt = 'Démarreur du moteur ' + m[1]; return encore;
    }
    function gestesFaits(d) {
      var n = 0, k;
      if (d.suite) { while (E.g < d.gestes.length && gesteFait(d.gestes[E.g])) { E.g++; if (!d.gestes[E.g] || d.gestes[E.g].cle === d.gestes[E.g - 1].cle) { E.fait.length = 0; break; } } return E.g; }
      for (k = 0; k < d.gestes.length; k++) if (gesteFait(d.gestes[k])) n++;
      return n;
    }
    U.geste = function (cle, valeur, copilote) {
      var e = P.etape, d = e && e.type === 'procedure' ? e.d : null, k, m1 = /^moteur(\d)/.exec(cle), bon = false;
      if (valeur === undefined || valeur === null) valeur = true;
      E.fait.push(cle + '=' + valeur);
      if (E.fait.length > 40) E.fait.shift();
      if (!U.systemes && m1 && /robinet$/.test(cle) && vol && vol.panne) vol.panne(P.a, valeur === false, +m1[1] - 1);
      if (!d) return;
      for (k = 0; k < d.gestes.length; k++) if (d.gestes[k].cle === cle && d.gestes[k].valeur === valeur) bon = true;
      /* le mauvais moteur : la faute que l’on n’oublie pas */
      if (!bon && m1) for (k = 0; k < d.gestes.length; k++) if (d.gestes[k].cle.replace(/^moteur\d/, 'moteur') === cle.replace(/^moteur\d/, 'moteur') && d.gestes[k].valeur === valeur) { U.mesures.erreurs++; dit('refus', { grave: true, txt: 'Attention, ce n’est pas le bon moteur\u00a0!' }); break; }
      if (bon) dit(copilote ? 'copilote' : 'geste', { txt: nomGeste(d, cle, valeur) });
    };
    function nomGeste(d, cle, valeur) { for (var k = 0; k < d.gestes.length; k++) if (d.gestes[k].cle === cle && d.gestes[k].valeur === valeur) return d.gestes[k].txt; return ''; }
    U.suivant = function () {
      var e = P.etape, d, k, q = null, s;
      if (e && e.type === 'procedure') {
        d = e.d;
        for (k = d.suite ? E.g : 0; k < d.gestes.length && !q; k++) if (!gesteFait(d.gestes[k])) {
          q = d.gestes[k]; s = q.vu && vaut(q.cle, q.valeur);          /* robinet déjà ouvert : on attend la flamme */
          if (s || !pret(q)) { q = relance(q); if (!q) return null; }
        }
        U.attente = null;
      }
      if (!q) { s = systeme('suivante'); q = s ? s.suivante() : null; }
      if (!q) return null;
      suiv.cle = q.cle; suiv.valeur = q.valeur; suiv.txt = q.txt; return suiv;
    };

    /* ce qui manque pour que « tenir » compte ; textes constants, rien n’est fabriqué en vol */
    function manque(d, a) {
      if (d.inclinaison !== undefined && abs(a.roulis) > d.inclinaison) return 'Remettez les ailes à plat';
      if (d.hauteurMin !== undefined && a.hauteur < d.hauteurMin) return 'Reprenez de la hauteur';
      if (d.vitesse) { if (a.vi < d.vitesse[0]) return 'Un peu plus vite\u00a0: poussez, ou remettez des gaz'; if (a.vi > d.vitesse[1]) return 'Un peu moins vite\u00a0: réduisez les gaz'; }
      if (d.gaz) { if (P.c.gaz < d.gaz[0]) return 'Un peu plus de gaz'; if (P.c.gaz > d.gaz[1]) return 'Un peu moins de gaz'; }
      if (d.assiette) { if (a.tangage < d.assiette[0]) return 'Relevez un peu le nez'; if (a.tangage > d.assiette[1]) return 'Baissez un peu le nez'; }
      if (d.altitude) { if (a.y < d.altitude[0]) return 'Remontez un peu'; if (a.y > d.altitude[1]) return 'Redescendez un peu'; }
      if (d.vz) { if (a.vz < d.vz[0]) return 'Descendez moins vite'; if (a.vz > d.vz[1]) return 'Cessez de monter'; }
      if (d.cap !== undefined) { var x = ecart(d.cap - a.route); if (abs(x) > d.tol) return x > 0 ? 'Virez un peu à droite' : 'Virez un peu à gauche'; }
      return null;
    }
    U.conseil = function (e) {
      var a = P.a, q, v, x;
      switch (e.type) {
        case 'attendre': return a.auSol ? null : a.pente < 2 ? 'Tirez doucement pour monter' : 'Gardez les ailes à plat et montez';
        case 'procedure': q = U.suivant(); return q ? 'À faire\u00a0: ' + q.txt.charAt(0).toLowerCase() + q.txt.slice(1) : U.attente;
        case 'tenir': return U.defaut || 'Très bien, tenez encore';
        case 'descendre': return a.survitesse > 0.02 ? 'Trop vite\u00a0: relevez le nez' : P.c.gaz > 0.1 ? 'Gaz au ralenti, le nez vers le bas' : !(a.aerofreins > 0.3) && a.pente > -9 ? 'Sortez les aérofreins, nez vers le bas' : a.pente > -4 ? 'Baissez franchement le nez' : (U.pousse = a.vz > (U.pousse ? -27 : -25)) ? 'Baissez encore le nez' : 'Parfait, laissez descendre';          /* 24 m/s : ce que demande l’étoile, masques compris */
        case 'feux':
          /* on remonte de l’eau pleins gaz, et l’on oublie la manette : à 100 m/s elle vire sur un kilomètre, en plein relief, et passe le feu en une seconde et demie */
          v = P.fiche.vitesses; q = P.cible;
          return !a.flotte && !a.panne && !P.colline && P.c.gaz > 0.6 && a.hauteur > 60 && a.pente < 4 && a.vi > 1.1 * v.vfe && !(P.visee.on && P.visee.bon) && !(q.type === 'feu' && q.dist < 1500) ? 'Assez vite\u00a0: gaz à moitié' : null;
        case 'anneaux':
          /* en avion de ligne, la vitesse décide du virage : à 160 m/s il lui faut six kilomètres, et l’on tourne autour de l’anneau sans jamais l’atteindre */
          if (!P.F || !P.F.crans || a.panne || a.auSol) return null;
          v = P.fiche.vitesses; q = P.etapes[P.i + 1];
          if (P.c.gaz < 0.2 && a.vi < 1.35 * a.vs / sqrt(max(0.5, cos(a.roulis * RAD)))) return 'Remettez des gaz';          /* en virage, elle s’enfonce plus tôt */
          if (q && q.type === 'atterrir' && e.d.liste.length - e.i < 9 && a.vi > 1.2 * v.vfe && P.c.gaz > 0.2) return 'Réduisez les gaz pour l’approche';
          return a.vi > 0.95 * v.croisiere && a.pente < 2.5 && P.c.gaz > 0.3 ? P.c.gaz > 0.6 ? 'Assez vite\u00a0: gaz à moitié' : 'Encore trop vite\u00a0: moins de gaz' : null;
        case 'dos': return a.vz < -3 ? 'Poussez un peu\u00a0: sur le dos, cela fait monter' : a.vz > 4 ? 'Relâchez, vous montez' : 'Restez la tête en bas';
        case 'amerrir':
          v = P.fiche && P.fiche.vitesses ? P.fiche.vitesses : null; q = e.d.zone;
          if (a.flotte || a.hauteur > 5) U.mouille = !!a.flotte;          /* elle a touché : un rebond d’un mètre ne change pas la consigne */
          if (U.mouille) return 'Laissez-la ralentir, ailes à plat';
          if (a.train > 0.1) return 'Rentrez le train';
          if (a.hauteur < 60 && abs(a.roulis) > 5) return 'Ailes à plat\u00a0!';
          if (v && a.vi < (a.panne ? 0.98 : 0.95) * v.vref && (a.panne || a.hauteur > 16)) return 'Poussez un peu\u00a0: gardez de la vitesse';
          x = ecart(capVers(q.x - a.x, q.z - a.z) - a.route);
          if (a.hauteur > 60 && hyp(a.x - q.x, a.z - q.z) > q.r && abs(x) > (U.vire ? 12 : 30)) { if (!U.vire || abs(x) < 150) U.vire = x > 0 ? 'droite' : 'gauche'; return 'Virez à ' + U.vire + ', vers la zone'; }          /* « droit vers la zone », quand elle est de côté, envoyait tout droit dans la ville */
          U.vire = '';
          if (a.volets < 0.3 && a.hauteur < 260 && v && a.vi < 0.92 * v.vfe) return 'Sortez les volets';
          /* moteurs tournants, elle ne quitte l’air que si on lui retire les gaz : sans le dire, on rase l’eau d’un bout à l’autre du golfe */
          if (!a.panne && v && P.c.gaz > 0.1) {
            if (a.hauteur < 16) return 'Gaz au ralenti, laissez-la se poser';
            if (hyp(a.x - q.x, a.z - q.z) < q.r + 2200 && a.vi > 1.3 * v.vref && P.c.gaz > 0.25) return 'Réduisez les gaz, la zone approche';
          }
          return a.hauteur < 16 ? 'Laissez-la se poser, ailes à plat' : 'Droit vers la zone, ailes à plat';
        case 'automate': return 'Pilote automatique\u00a0: approche, puis engagez';
      }
      return null;
    };
    U.viser = function (e, g) {
      if (e.type !== 'amerrir') return false;
      var q = e.d.zone; g.on = true; g.type = 'ecope'; g.x = q.x; g.y = 0; g.z = q.z; g.txt = 'Zone d’amerrissage'; g.rayon = q.r; return true;
    };

    /* ---------- les étoiles ---------- */
    U.objectif = function (t) {
      var M = U.mesures, v, T = t.valeur, plus = false, n;
      switch (t.type) {
        case 'reaction': v = M.reaction; vu.valeur = v === null ? '—' : virgule(v, 1) + ESP + 's'; break;
        case 'descente': v = M.descente; vu.valeur = v === null ? '—' : duree(v); break;
        case 'gmax': v = M.gmax; vu.valeur = v === null ? '—' : virgule(v, 1) + ESP + 'g'; break;
        case 'ecartSol': v = M.ecartSol; vu.valeur = v === null ? '—' : Math.round(v) + ESP + 'm'; break;
        case 'ecartAlt': v = M.ecartAlt; vu.valeur = v === null ? '—' : Math.round(v) + ESP + 'm'; break;
        case 'axeArret': v = M.axeArret === null ? null : abs(M.axeArret); vu.valeur = v === null ? '—' : Math.round(v) + ESP + 'm'; break;
        case 'zoneEau': v = M.zoneEau; vu.valeur = v === null ? '—' : milliers(v) + ESP + 'm'; break;
        case 'erreurs': v = M.erreurs; vu.valeur = v ? String(v) : 'Aucune'; break;
        case 'plancher': v = M.plancher; plus = true; vu.valeur = v === null ? '—' : milliers(v) + ESP + 'm'; break;
        case 'reste': v = M.reste; plus = true; vu.valeur = v === null ? '—' : milliers(max(0, v)) + ESP + 'm'; break;
        case 'note': n = J.note(U); v = n ? n.total : null; plus = true; vu.valeur = v === null ? '—' : v + ESP + 'sur' + ESP + '100'; break;
        default: return null;
      }
      vu.ok = v !== null && (plus ? v >= T : v <= T);
      return vu;
    };
    /* procédures suivies, pour la note : { suivies, total, erreurs } ou null s’il n’y en avait pas */
    U.procedures = function () {
      var t = 0, f = 0, i, e;
      for (i = 0; i < P.etapes.length; i++) { e = P.etapes[i]; if (e.type === 'procedure') { t++; if (e.fini) f++; } }
      return t ? { suivies: f, total: t, erreurs: U.mesures.erreurs } : null;
    };
    U.recommencer();
    return U;
  }

  /* ================================================================
   * 5. La note de l’instructeur
   *
   * Cent points, neuf lignes. Chaque ligne se lit toute seule : ce qu’on a mesuré, ce que ça rapporte, sur combien.
   *   Douceur 25   vitesse verticale au toucher, ramenée à ce que l’avion supporte (TOLERANCE) : tout jusqu’à 0,7 m/s, plus rien à 3,4
   *   Axe 15       écart au milieu de la piste, ramené à sa largeur : une petite piste demande plus de précision
   *   Point 15     endroit du toucher : la zone marquée au sol (de 40 % de la distance du point visé à 260 m après), jamais avant le seuil
   *   Vitesse 10   de 1,05 à 1,34 fois la vitesse de décrochage du moment : juste même sans volets ou très lourd
   *   Inclinaison 5, Assiette 5, Choc et rebonds 5
   *   Freinage 10  pour moitié, la piste qui reste ; pour moitié, la douceur, comparée à ce que la piste imposait
   *   Procédures 10  celles que la panne demandait ; sans panne, la configuration (train, volets, cap)
   * Une valeur absente ne compte ni pour ni contre : le total est alors ramené à 100. Une seule règle de fond : chaque ligne ne peut
   * que baisser quand on s’éloigne de l’idéal, et l’avion ne change jamais le barème, seulement l’échelle.
   * ================================================================ */
  var TOLERANCE = { cigale: 1, mistral: 1.05, pelican: 1.1, comete: 1.1, zenith: 1.15 };
  var QUEUE = { cigale: 13, mistral: 14, pelican: 11, comete: 10.5, zenith: 10 };

  /* 1 jusqu’à a, 0 à partir de b, droite entre les deux */
  function chute(v, a, b) { return borne((b - v) / (b - a), 0, 1); }

  function note(m) {
    m = m || {};
    var t = m.touche || {}, r = m.arret || {}, p = m.piste || {}, id = typeof m.a === 'string' ? m.a : m.a && m.a.id || 'cigale', s = m.s || null;
    var tol = TOLERANCE[id] || 1, L = nb(p.longueur, 2500), larg = nb(p.largeur, 45), vise = nb(p.vise, L > 2000 ? 300 : L > 900 ? 120 : 60);
    var lignes = [], total = 0, sur = 0, i, x, y, k, v;

    function ligne(cle, txt, valeur, part, points, aide) {
      if (part !== part || part === null) return;
      var q = Math.round(points * borne(part, 0, 1));
      lignes.push({ id: cle, txt: txt, valeur: valeur, points: q, sur: points, aide: aide }); total += q; sur += points;
    }
    v = nb(t.vz, NaN); v = abs(v); y = v / tol;
    x = nb(t.effleure, v);          /* sur l’eau, l’étoile regarde le premier contact et la note le plus dur : la fiche dit les deux */
    ligne('douceur', 'Douceur', virgule(nb(x, 0), 1) + ESP + 'm/s' + (v - x > 0.05 ? ', puis ' + virgule(v, 1) : ''), v === v ? (y <= 0.7 ? 1 : y <= 1.6 ? 1 - 0.32 * (y - 0.7) / 0.9 : 0.68 * chute(y, 1.6, 3.4)) : NaN, 25, 'Moins de 0,7\u00a0m/s\u00a0: tous les points. Au-delà de 3,4, plus aucun.');
    x = abs(nb(t.axe, NaN));
    ligne('axe', 'Axe de piste', x < 1 ? 'pile dessus' : Math.round(nb(x, 0)) + ESP + 'm', chute(x, 0.035 * larg, 0.42 * larg), 15, 'Les roues de part et d’autre de la ligne blanche.');
    x = nb(t.zone, NaN); y = min(vise + 260, 0.36 * L); k = 0.4 * vise;
    ligne('point', 'Point visé', x < 0 ? 'avant la piste' : Math.round(nb(x, 0)) + ESP + 'm du seuil', x !== x ? NaN : x < 0 ? 0 : x < k ? 0.45 + 0.55 * x / k : chute(x, y, y + 0.3 * L), 15, 'La zone idéale\u00a0: de ' + Math.round(k) + ' à ' + Math.round(y) + ' m après le seuil.');
    x = nb(t.vitesse, NaN) / nb(t.vs, NaN);
    ligne('vitesse', 'Vitesse', Math.round(nb(t.vitesse, 0) * 3.6) + ESP + 'km/h', x !== x ? NaN : x < 1.05 ? chute(-x, -1.05, -0.88) : chute(x, 1.34, 1.75), 10, 'Juste au-dessus du décrochage\u00a0: ni trop vite, ni à bout de souffle.');
    x = abs(nb(t.roulis, NaN));
    ligne('inclinaison', 'Ailes à plat', virgule(nb(x, 0), 1) + '°', chute(x, 1.8, 9), 5, 'Moins de deux degrés d’inclinaison.');
    x = nb(t.tangage, NaN); y = QUEUE[id] || 11;
    ligne('assiette', 'Assiette', (x < -0.05 ? '−' : '') + virgule(abs(nb(x, 0)), 1) + '°', x !== x ? NaN : x < 1 ? chute(-x, -1, 2.5) : chute(x, y - 2.5, y + 1), 5, 'Le nez un peu levé, pour poser d’abord les roues principales.');
    x = nb(t.g, NaN); k = max(0, nb(t.rebonds, 0));
    ligne('choc', k ? 'Choc' : 'Choc et rebonds', virgule(nb(x, 1), 1) + ESP + 'g' + (k ? ', ' + k + (k > 1 ? ' rebonds' : ' rebond') : ''), x !== x && t.rebonds === undefined ? NaN : chute(nb(x, 1), 1.45, 2.8) - 0.34 * k, 5, 'Une seule fois, et sans secousse.');
    /* freinage : la moitié pour la marge, la moitié pour la douceur, à piste égale */
    x = nb(r.reste, NaN);
    if (x === x) {
      y = nb(r.decel, 2.2); v = nb(t.vitesse, 50); k = v * v / (2 * max(80, 0.88 * L - max(0, nb(t.zone, vise))));
      ligne('freinage', 'Freinage', 'reste ' + milliers(max(0, x)) + ESP + 'm', 0.5 * borne(x / min(0.16 * L, 260), 0, 1) + 0.5 * chute(y, max(3.1, 1.25 * k), max(6, 2.2 * k)), 10, 'S’arrêter avec de la marge, sans coller tout le monde à la ceinture.');
    }
    if (s && nb(s.total, 0) > 0) {
      k = max(0, nb(s.erreurs, 0));
      ligne('procedures', 'Procédures', s.suivies + ESP + 'sur' + ESP + s.total + (k ? ', ' + k + (k > 1 ? ' erreurs' : ' erreur') : ''), s.suivies / s.total - 0.35 * k, 10, 'Lire la liste, dans l’ordre, sans se tromper de moteur.');
    } else if (t.train !== undefined || t.volets !== undefined || t.travers !== undefined) {
      x = (t.train === undefined || t.train > 0.9 ? 0.4 : 0) + 0.3 * (t.volets === undefined || t.volets === null ? 1 : borne(t.volets / 0.5, 0, 1)) + 0.3 * chute(abs(nb(t.travers, 0)), 3, 11);
      ligne('configuration', 'Avion prêt', abs(nb(t.travers, 0)) < 3 ? 'dans l’axe' : Math.round(abs(t.travers)) + '° de travers', x, 10, 'Train et volets sortis, le nez dans la direction de la piste.');
    }
    if (!sur) return { total: 0, lettre: '—', mention: '', beurre: false, phrase: '', conseil: '', lignes: lignes };
    total = sur === 100 ? total : Math.round(100 * total / sur);
    total = borne(total, 0, 100);
    v = abs(nb(t.vz, 9)) / tol;
    var beurre = v <= 0.45 && !nb(t.rebonds, 0) && nb(t.zone, 1) >= 0, q = LETTRES.length - 1, pire = null, pp = 0.86;
    for (i = 0; i < LETTRES.length; i++) if (total >= LETTRES[i][0]) { q = i; break; }
    for (i = 0; i < lignes.length; i++) { x = lignes[i].points / lignes[i].sur; if (x < pp - 0.0001 && lignes[i].sur - lignes[i].points >= 2) { pp = x; pire = lignes[i].id; } }
    if (pire === 'point') pire = nb(t.zone, 0) < 0.4 * vise ? 'court' : 'long';
    if (pire === 'vitesse') pire = t.vitesse / t.vs < 1.05 ? 'lent' : 'vite';
    if (pire === 'assiette') pire = nb(t.tangage, 0) < 1 ? 'nez' : 'queue';
    if (pire === 'choc' && !nb(t.rebonds, 0)) pire = 'douceur';          /* une secousse sans rebond : c’est l’arrondi qui a manqué */
    if (m.assiste && /^(douceur|nez|queue)$/.test(pire)) pire = 'seul';  /* « assisté » : l’avion arrondit lui-même, relever le nez de loin l’empêcherait de se poser */
    /* et rien que l’avion ne puisse suivre : ni gaz à remettre ou à réduire quand le moteur s’est tu, ni train à sortir quand il est fixe, ou quand on se pose sur l’eau, ni volets quand ils sont bloqués */
    if (m.panne && pire === 'court') pire = 'plane';
    if (pire === 'configuration') pire = abs(nb(t.travers, 0)) > 3 && !(t.train <= 0.9) && !(typeof t.volets === 'number' && t.volets < 0.5) ? 'travers' : m.fiche && !m.fiche.trainRentrant ? 'volets' : pire;
    var dits = pire ? CONSEILS[pire].filter(function (q) { return !(m.panne && /gaz|réduisez/i.test(q)) && !((m.eau || m.fiche && !m.fiche.trainRentrant) && /train/i.test(q)) && !(t.volets === null && pire === 'vite' && /volets/i.test(q)); }) : [];
    /* la phrase dépend des mesures, pas du hasard : le même atterrissage reçoit toujours le même mot */
    k = brasse(Math.round(nb(t.vz, 0) * 100) * 7 + Math.round(nb(t.axe, 0) * 10) * 131 + Math.round(nb(t.zone, 0)) * 31 + Math.round(nb(m.temps, 0)));
    y = beurre && total >= 62 ? PHRASES.beurre : PHRASES[LETTRES[q][3]];
    return {
      total: total, lettre: LETTRES[q][1], mention: beurre ? 'Beurre' : LETTRES[q][2], beurre: beurre, phrase: y[k % y.length],
      conseil: dits.length ? dits[(k >>> 8) % dits.length] : '', lignes: lignes
    };
  }

  var LETTRES = [[95, 'A+', 'Exceptionnel', 'top'], [87, 'A', 'Excellent', 'top'], [76, 'B', 'Très bien', 'bien'], [62, 'C', 'Bien', 'moyen'], [45, 'D', 'Passable', 'faible'], [0, 'E', 'À revoir', 'faible']];
  var PHRASES = {
    beurre: ['Du beurre. On a touché quand, au juste\u00a0?', 'Personne n’a rien senti. Moi non plus, et je regardais.', 'Le café est resté dans la tasse. Le vôtre, le mien, tous.', 'Les roues tournaient déjà quand la cabine s’est mise à applaudir.', 'On aurait dit que la piste montait gentiment à votre rencontre.', 'Un passager vient de demander quand on arrive.', 'Celui-là, il faudrait le mettre sous verre.', 'Le bébé du rang 14 dort toujours.'],
    top: ['Je n’ai rien à dire. Profitez-en, c’est rare.', 'Voilà le genre d’atterrissage que je montre aux élèves.', 'Propre, droit, tranquille. J’ai posé mon crayon.', 'Si tous mes matins commençaient comme ça…', 'La machine et vous, vous étiez du même avis tout du long.', 'Je signe votre carnet sans relire.', 'Du travail d’orfèvre. Et vous avez l’air frais.'],
    bien: ['Très joli. Encore un petit rien, et je n’aurai plus de travail.', 'On sent que l’avion vous fait confiance.', 'Solide. Vous pouvez emmener vos grands-parents.', 'Belle approche, belle fin. Il manque juste la cerise.', 'Je serais monté derrière vous les yeux fermés. Presque.', 'De la méthode, du calme\u00a0: c’est exactement ça.'],
    moyen: ['C’est posé, c’est sûr, c’est déjà beaucoup.', 'L’avion est réutilisable et vous aussi\u00a0: bon atterrissage.', 'On y est arrivé, avec un peu de suspense. Recommençons sans le suspense.', 'Le métier rentre. Je le vois à vos mains, plus calmes qu’hier.', 'Il y a du bon là-dedans. Gardons-le et lissons le reste.', 'Un atterrissage honnête. Le prochain sera joli.'],
    faible: ['Tout le monde marche tout seul jusqu’à la porte\u00a0: c’est l’essentiel.', 'Bon. On va dire que la piste était surprise, elle aussi.', 'J’ai vu bien pire. C’était moi, d’ailleurs, à vos débuts.', 'Vous l’avez ramené par terre, et ce n’était pas gagné. Respirez, et on y retourne.', 'Les amortisseurs demandent une pause. Vous, non\u00a0: encore un tour\u00a0?', 'Rien de cassé, tout à apprendre. J’adore ce moment-là.']
  };
  var CONSEILS = {
    douceur: ['En pilotage réaliste, relevez doucement le nez vers vingt mètres en avion de ligne, vers cinq pour les petits, les yeux sur le bout de la piste.', 'Commencez l’arrondi un peu plus tôt, et laissez l’avion finir de descendre tout seul.', 'Gaz au ralenti seulement quand la piste remplit la vitre\u00a0: trop tôt, l’avion tombe.'],
    seul: ['À la toute fin, gaz au ralenti, et laissez l’avion se poser tout seul.', 'Près du sol, de tout petits gestes\u00a0: en pilotage assisté, l’avion arrondit pour vous.'],
    axe: ['Alignez-vous loin de la piste\u00a0: à deux kilomètres, une correction se voit à peine\u00a0; à cent mètres, elle fait peur.', 'Regardez l’extrémité de la piste, pas son début\u00a0: l’avion va où l’on regarde.', 'De petites inclinaisons, courtes, et tout de suite ramenées à plat.'],
    court: ['Trop court\u00a0: gardez un filet de gaz jusqu’au seuil, et visez les gros traits blancs.', 'Un peu bas dans les derniers mètres. Si le point visé monte dans la vitre, remettez des gaz.'],
    plane: ['Sans moteur, la hauteur est votre seule réserve\u00a0: gardez-en jusqu’à la piste. On peut toujours la perdre, jamais la reprendre.'],
    long: ['La piste derrière vous ne sert plus à rien\u00a0: réduisez un peu plus tôt, et posez dans les premières bandes.', 'L’avion a flotté parce qu’il allait trop vite. La vitesse se règle avant le seuil, pas après.'],
    vite: ['Dix kilomètres à l’heure de trop au seuil, c’est un terrain de football de plus. Ralentissez plus tôt.', 'Sortez train et volets de bonne heure\u00a0: ils freinent pour vous.'],
    lent: ['Vous étiez à la limite de ne plus voler. Gardez un peu plus de vitesse jusqu’à l’arrondi.', 'Quand l’avion devient mou, remettez des gaz avant de lever le nez.'],
    inclinaison: ['Ailes à plat pour toucher\u00a0: finissez les corrections avant les vingt derniers mètres.', 'Un œil sur l’horizon juste avant le toucher\u00a0: c’est lui le niveau à bulle.'],
    nez: ['Posé sur le nez, ou presque. Levez un rien le nez, et les roues principales arrivent d’abord.', 'Relevez le nez de trois degrés avant de toucher\u00a0: la roue avant est fragile.'],
    queue: ['Le nez était bien haut\u00a0: attention à la queue. Levez-le moins, et plus tôt.', 'Trop cabré, on ne voit plus la piste et l’on frotte l’arrière. Un peu plus de vitesse, le nez un peu moins haut.'],
    choc: ['Après un rebond, ne piquez pas\u00a0: gardez l’assiette, et laissez-le revenir.', 'Un rebond, c’est de la vitesse en trop qui repart vers le ciel. Réduisez à fond avant de toucher.'],
    freinage: ['Freinez franchement au début, puis de moins en moins\u00a0: c’est l’inverse qui secoue.', 'Posez plus près du seuil\u00a0: vous aurez toute la piste pour freiner doucement.'],
    procedures: ['Relisez la liste avant d’agir\u00a0: deux secondes de lecture valent mieux qu’un mauvais bouton.', 'Une panne, une liste, un geste à la fois. Le reste attend.'],
    configuration: ['Train, volets, axe\u00a0: récitez-le à mille mètres de hauteur, et encore à trois cents.'],
    volets: ['Les volets font voler plus lentement\u00a0: sortez-les bien avant la piste, et vérifiez-les encore à trois cents mètres.'],
    travers: ['Juste avant de toucher, un peu de palonnier pour remettre le nez dans l’axe.']
  };

  /*
   * Le carnet de l’instructeur : il suit les roues, tout seul. J.pas() après le modèle de vol ; le toucher se voit au changement de
   * P.contact, l’arrêt à la vitesse. J.touche et J.arret sont remplis sur place, sans rien fabriquer pendant le roulage.
   */
  function juge(P) {
    var T = { vz: 0, effleure: NaN, vitesse: 0, vs: 1, tangage: 0, roulis: 0, axe: 0, zone: 0, g: 1, rebonds: 0, train: 1, volets: 0, travers: 0, t: 0 }, A = { reste: 0, distance: 0, cote: 0, decel: 0, duree: 0 };
    var vu = null, depuis = 0, v0 = 0, x0 = 0, z0 = 0, J = { touche: null, arret: null, piste: null }, derniere = null;
    J.recommencer = function () { J.touche = J.arret = J.piste = null; vu = P.contact || null; derniere = null; };
    J.deplacer = function (dx, dz) { x0 -= dx; z0 -= dz; };
    function toucher(k) {
      var a = P.a; depuis = 0;
      T.vz = k.vz; T.effleure = NaN; T.vitesse = a.vi; T.vs = max(5, a.vs); T.tangage = a.tangage; T.roulis = a.roulis; T.g = max(1, a.g); T.rebonds = 0; T.train = a.train; T.t = P.temps;
      T.panne = !!(P.moteurCoupe ? P.moteurCoupe() : a.panne);          /* au toucher : couper les moteurs une fois arrêté est la bonne procédure */
      T.volets = P.fiche && P.fiche.crans && P.fiche.crans.length < 2 || a.effets && a.effets.volets && a.effets.volets.fige ? null : a.volets;          /* bloqués, ils ne comptent ni pour ni contre */
    }
    J.pas = function (dt) {
      var a = P.a, k = P.contact, e = P.etape, s, sens, x, eau;
      if (k && k !== vu) {
        vu = k; eau = !!e && e.type === 'amerrir'; s = null;
        /* posé à côté, dans l’herbe, avant de rejoindre la piste en roulant : cela compte, et cela se voit dans la note */
        if (!k.piste && !eau && !J.touche && P.piste && P.piste.s) { x = P.piste.s; if (abs(-(k.x - x.x) * x.uz + (k.z - x.z) * x.ux) < 300 && (k.x - x.x) * x.ux + (k.z - x.z) * x.uz > -500) s = x; }
        if (eau) {
          if (!J.touche) { toucher(k); T.effleure = k.vz; T.axe = T.zone = T.travers = NaN; T.train = undefined; T.volets = undefined; T.travers = undefined; J.piste = null; J.touche = T; derniere = null; } else { T.rebonds++; if (k.vz > T.vz) T.vz = k.vz; }
        } else if ((k.piste && P.surPasse) || s) {
          if (J.touche && !J.arret && depuis < 9 && J.piste && J.piste.id === k.piste) { T.rebonds++; if (k.vz > T.vz) T.vz = k.vz; }
          else {
            if (!s) { sens = P.surPasse({ id: k.piste }); s = abs(ecart(sens[0].cap - a.route)) > 90 ? sens[1] : sens[0]; }
            J.piste = s; J.touche = T; J.arret = null; derniere = null; toucher(k);
            T.axe = -(k.x - s.x) * s.uz + (k.z - s.z) * s.ux; T.zone = (k.x - s.x) * s.ux + (k.z - s.z) * s.uz; T.travers = ecart(a.cap - s.cap); x0 = k.x; z0 = k.z; v0 = a.vsol;
          }
        }
      }
      if (!J.touche || J.arret) return;
      depuis += dt;
      if (depuis < 1.2 && a.g > T.g) T.g = a.g;
      if (!J.piste) return;                                   /* sur l’eau : pas de freinage à juger */
      if (!a.auSol) { if (a.hauteur > 18) { J.touche = null; derniere = null; } return; }
      if (a.vsol < 0.7) {
        s = J.piste; A.distance = hyp(a.x - x0, a.z - z0); A.reste = s.longueur - ((a.x - s.x) * s.ux + (a.z - s.z) * s.uz); A.cote = -(a.x - s.x) * s.uz + (a.z - s.z) * s.ux;
        A.duree = depuis; A.decel = v0 * v0 / (2 * max(10, A.distance)); J.arret = A;
      }
    };
    /* suivi : le scénariste (ou un objet qui a procedures()), pour la ligne « Procédures » */
    J.note = function (suivi) {
      if (!J.touche) return null;
      if (derniere && derniere.fait === !!J.arret) return derniere;
      derniere = note({ touche: J.touche, arret: J.arret, piste: J.piste, a: P.a, s: suivi && suivi.procedures ? suivi.procedures() : null, temps: P.temps, assiste: P.assiste, fiche: P.fiche, panne: J.touche.panne, eau: !J.piste });
      derniere.fait = !!J.arret; return derniere;
    };
    return J;
  }

  /* ================================================================
   * 6. « Atterrissage d’urgence » : le tirage
   *
   * Une combinaison = avion × panne × (seconde panne) × temps × heure × sens de piste × position de départ.
   * Elle n’est proposée que si faisable() l’accepte. Les règles, dans l’ordre :
   *   lieu        la position est dégagée de ce côté de la piste (relief vérifié sur la carte), la piste reçoit cet avion
   *   compatible  panne connue de l’avion, temps qui va avec (le givre au froid, le carburateur à l’humidité), rien qui s’annule
   *   piste       distance d’arrêt × panne × piste mouillée × vent ≤ longueur, avec 12 % de marge (6 % au niveau 5)
   *   énergie     sans moteur : la hauteur de départ vaut le chemin divisé par ce que l’avion plane VRAIMENT, virages compris, et
   *               l’avion doit pouvoir perdre l’excédent ; avec moteurs : ce qui reste de poussée tient le palier
   *   vent        travers et vent arrière sous les limites de l’avion, réduites par la panne
   *   vue         piste visible, ou guidage d’approche et de quoi le lire
   *   temps       le chemin à vitesse d’approche tient dans les trois quarts du délai
   *   niveau      la somme des difficultés tombe dans la fourchette du niveau demandé
   * Les chiffres des avions viennent de js/sim/avion-vol.js (le test les remesure). Tout est arrondi avant d’être comparé.
   * ================================================================ */

  /* vref, vs1 : m/s ; plane : finesse lisse et tout sorti ; arret : mètres depuis le seuil, avec et sans volets ; travers, arriere : m/s ;
     conso : kg par seconde en approche ; n moteurs ; tient : part des moteurs qui suffit au palier */
  var PERF = {
    cigale: { vref: 33.4, plane: 8.9, sale: 5.9, arret: 420, sans: 520, travers: 7.5, arriere: 3, conso: 0.0068, n: 1, tient: 1, poids: 0, le: 'la Cigale', Le: 'La Cigale', feminin: true, rentrant: false, rapide: 0 },
    mistral: { vref: 41.2, plane: 7.9, sale: 7.6, arret: 690, sans: 690, travers: 6.5, arriere: 2.5, conso: 0.0105, n: 1, tient: 1, poids: 0.5, le: 'le Mistral', Le: 'Le Mistral', feminin: false, rentrant: false, rapide: 0 },
    pelican: { vref: 43.7, plane: 9.6, sale: 4.4, arret: 590, sans: 830, travers: 10, arriere: 4, conso: 0.115, n: 2, tient: 0.5, poids: 0.3, le: 'le Pélican', Le: 'Le Pélican', feminin: false, rentrant: true, rapide: 0 },
    comete: { vref: 69.4, plane: 17.2, sale: 5.8, arret: 1060, sans: 1560, travers: 13, arriere: 5, conso: 0.85, n: 2, tient: 0.5, poids: 0.3, le: 'la Comète', Le: 'La Comète', feminin: true, rentrant: true, rapide: 1 },
    zenith: { vref: 74.6, plane: 17.3, sale: 5.5, arret: 1250, sans: 1800, travers: 13, arriere: 5, conso: 3.4, n: 4, tient: 0.5, poids: 0.7, le: 'le Zénith', Le: 'Le Zénith', feminin: false, rentrant: true, rapide: 1 }
  };
  var AVIONS = ['cigale', 'mistral', 'pelican', 'comete', 'zenith'];
  /* les sens permis, et les positions que le relief interdit (contrôlées sur la carte par le test) */
  var SENS = {
    cigale: ['04R', '04L', '22L', '22R', '35', '17', '04'], mistral: ['04R', '04L', '22L', '22R', '35', '17'], pelican: ['04R', '04L', '22L', '22R', '35', '17', 'mer'],
    comete: ['04R', '04L', '22L', '22R', '35'], zenith: ['04R', '04L', '22L', '22R']
  };
  var RELIEF = { '17': { baseD: 1, arriereD: 1, verticale: 1, largeG: 1 }, '35': { baseG: 1, largeG: 1 }, '04': { baseD: 1, largeD: 1, verticale: 1, longue: 1, arriereG: 1 } };

  /*
   * Positions : d et c en secondes de vol à vref (devant le seuil, à droite de l’axe), tourne = cap par rapport à la piste,
   * chemin = longueur de vol jusqu’au seuil, dans la même unité, virages compris. mi : à la hauteur du milieu de la piste.
   * loin, long : d et chemin d’un avion de ligne qui a ses moteurs — il lui faut huit kilomètres de finale pour se préparer,
   * et on ne le met ni en vent arrière ni à la verticale.
   */
  var POSITIONS = {
    courte: { d: 62, c: 0, tourne: 0, chemin: 62, poids: 0.5, sorti: true, dit: 'en finale courte' },
    finale: { d: 105, c: 5, tourne: -3, chemin: 106, poids: 0, sorti: true, dit: 'en finale' },
    longue: { d: 165, c: -9, tourne: 4, chemin: 167, loin: 122, long: 124, poids: 0, sorti: false, dit: 'en longue finale' },
    baseG: { d: 78, c: -62, tourne: 90, chemin: 128, loin: 112, long: 160, poids: 0.6, sorti: false, dit: 'en base, la piste sur votre gauche' },
    baseD: { d: 78, c: 62, tourne: -90, chemin: 128, loin: 112, long: 160, poids: 0.6, sorti: false, dit: 'en base, la piste sur votre droite' },
    arriereG: { mi: true, c: -52, tourne: 180, chemin: 178, poids: 1, sorti: false, dit: 'en vent arrière, la piste sur votre gauche' },
    arriereD: { mi: true, c: 52, tourne: 180, chemin: 178, poids: 1, sorti: false, dit: 'en vent arrière, la piste sur votre droite' },
    largeG: { d: 140, c: -66, tourne: 48, chemin: 166, poids: 0.4, sorti: false, dit: 'au large, la piste à onze heures' },
    largeD: { d: 140, c: 66, tourne: -48, chemin: 166, poids: 0.4, sorti: false, dit: 'au large, la piste à une heure' },
    verticale: { d: 6, c: -30, tourne: 180, chemin: 196, poids: 1.2, sorti: false, dit: 'à la verticale, dos à la piste' }
  };

  /* temps qu’il fait. freine : distance d’arrêt sur sol mouillé ; type : celui de GG.sim.meteo ; ils : il faut un guidage */
  var METEOS = {
    beau: { type: 'beau', nom: 'Grand beau', nuages: 0.15, base: 2000, visibilite: 40000, vent: [180, 2.5, 0], pluie: 0, houle: 0.15, freine: 1, poids: 0, txt: 'Ciel limpide, mer d’huile.' },
    voile: { type: 'voile', nom: 'Ciel voilé', nuages: 0.5, base: 3000, visibilite: 24000, vent: [100, 3.5, 1], pluie: 0, houle: 0.25, freine: 1, poids: 0, humide: true, txt: 'Le ciel se voile, l’air est calme.' },
    couvert: { type: 'couvert', nom: 'Ciel couvert', nuages: 0.92, base: 620, visibilite: 12000, vent: [80, 4.5, 1.5], pluie: 0, houle: 0.35, freine: 1, poids: 0.4, humide: true, txt: 'Plafond gris à six cents mètres.' },
    pluie: { type: 'pluie', nom: 'Pluie', nuages: 1, base: 480, visibilite: 5500, vent: [110, 6, 3], pluie: 0.55, houle: 0.55, freine: 1.28, poids: 1, humide: true, txt: 'Il pleut, la piste est mouillée.' },
    averses: { type: 'averses', nom: 'Averses', nuages: 0.55, base: 1100, visibilite: 22000, vent: [240, 6, 3], pluie: 0.15, houle: 0.35, freine: 1.18, poids: 0.7, humide: true, txt: 'Des averses traînent sur la baie.' },
    mistral: { type: 'mistral', nom: 'Mistral', nuages: 0.12, base: 2500, visibilite: 60000, vent: [328, 10, 4], pluie: 0, houle: 0.5, freine: 1, poids: 1.6, venteux: true, txt: 'Le mistral souffle, sec et de travers.' },
    levante: { type: 'levante', nom: 'Coup d’est', nuages: 0.9, base: 600, visibilite: 8000, vent: [88, 9.5, 4], pluie: 0.25, houle: 0.8, freine: 1.28, poids: 1.6, humide: true, venteux: true, txt: 'Coup de vent d’est, mer blanche, piste mouillée.' },
    givre: { type: 'givre', nom: 'Froid et givre', nuages: 1, base: 560, visibilite: 8000, vent: [45, 5, 1.5], pluie: 0.2, houle: 0.35, freine: 1.28, poids: 1.1, humide: true, froid: true, txt: 'Trois degrés, de la glace dans les nuages.' },
    orage: { type: 'orage', nom: 'Orages alentour', nuages: 0.78, base: 1000, visibilite: 12000, vent: [225, 6.5, 4], pluie: 0.2, houle: 0.5, freine: 1.22, poids: 1.5, humide: true, venteux: true, txt: 'L’orage tourne autour de la baie et se rapproche.' },
    brouillard: { type: 'brouillard', nom: 'Brouillard', nuages: 1, base: 85, visibilite: 1100, vent: [60, 1.5, 0], pluie: 0.05, houle: 0.1, freine: 1.1, poids: 1.8, humide: true, ils: true, txt: 'Brouillard\u00a0: vous verrez la piste au dernier moment.' }
  };
  var HEURES = {
    aube: { h: 6.9, poids: 0, txt: 'Le jour se lève.' }, matin: { h: 10, poids: 0, txt: '' }, midi: { h: 13.5, poids: 0, txt: '' },
    soir: { h: 18.4, poids: 0, txt: 'Le soleil descend.' }, crepuscule: { h: 20.4, poids: 0.3, sombre: true, txt: 'La nuit tombe.' }, nuit: { h: 22.8, poids: 0.7, sombre: true, txt: 'Il fait nuit.' }
  };

  function G(cle, valeur, txt) { return { cle: cle, valeur: valeur, txt: txt }; }
  /*
   * Les pannes. sens : ce que la main et les yeux auront à faire de neuf (deux tirages de suite n’ont jamais le même).
   *   arret  multiplie la distance d’arrêt ; sansVolets ; travers  part du vent de travers encore acceptable ; plane : plus un moteur
   *   delai  secondes avant le pire ; poids difficulté ; pannes : ce qu’on injecte ; gestes : la liste ; but : la troisième étoile
   *   seconde : peut venir s’ajouter à une autre (niveaux 4 et 5) ; exclut : ne va pas avec
   */
  var PANNES = {
    feu: { sens: 'feu', avions: ['pelican', 'comete', 'zenith'], poids: 2.2, travers: 0.75, arret: 1.12, delai: 420, exclut: ['moteur'], attente: 12,
      pannes: function (c) { return [{ quand: { temps: 2 }, id: 'feu', options: { moteur: c.cote === 'droite' ? c.p.n : 1, gravite: 3 } }]; },
      gestes: function (c) { var m = 'moteur' + (c.cote === 'droite' ? c.p.n : 1), k = c.cote === 'droite' ? c.p.n : 1; return [G(m + '.robinet', false, 'Robinet du moteur ' + k + ' fermé'), G(m + '.feu', true, 'Poignée feu du moteur ' + k + ' tirée'), G(m + '.extincteur1', true, 'Extincteur percuté')]; },
      etape: 'Feu moteur\u00a0: robinet, poignée, extincteur', radio: ['copilote', 'Feu moteur\u00a0! Volez, je lis la liste\u00a0: robinet, poignée, extincteur.'], but: ['reaction', 40, 'Éteindre le feu en moins de 40\u00a0secondes'],
      noms: ['Feu à bord', 'La cloche sonne', 'Flammes sous l’aile'], brief: ['Une cloche, un voyant rouge\u00a0: un moteur de {le} vient de prendre feu.', 'Un passager voit des flammes par le hublot. Il a raison\u00a0: moteur en feu.'], conseil: 'D’abord voler droit, ensuite la liste, dans l’ordre. Un moteur isolé ne brûle plus.' },
    moteur: { sens: 'dissymetrie', avions: ['pelican', 'comete', 'zenith'], poids: 1.4, travers: 0.75, arret: 1.12, exclut: ['feu'], attente: 8,
      pannes: function (c) { return [{ quand: { temps: 2 }, id: 'dommage', options: { moteur: c.cote === 'droite' ? c.p.n : 1, gravite: 3 } }]; },
      gestes: function (c) { var k = c.cote === 'droite' ? c.p.n : 1; return [G('moteur' + k + '.robinet', false, 'Robinet du moteur ' + k + ' fermé')]; },
      etape: 'Moteur détruit\u00a0: fermez son robinet', radio: ['copilote', 'Ça secoue\u00a0! Celui-là ne tire plus, on le coupe avant qu’il ne s’abîme davantage.'], but: ['axe', 8, 'Se poser à moins de 8\u00a0m de l’axe'],
      noms: ['Un moteur de moins', 'Bancal', 'Tout d’un côté'], brief: ['Un grand bruit, des vibrations, puis plus rien d’un côté\u00a0: {le} vole de travers.', 'Un moteur a rendu l’âme. {Le} tient l’air sans lui, mais tire vers le côté muet.'], conseil: 'Un peu de palonnier du côté du moteur qui tourne, et l’avion redevient droit. Gardez de la vitesse.' },
    oiseaux: { sens: 'surprise', avions: ['pelican', 'comete', 'zenith'], poids: 2.4, travers: 0.7, arret: 1.12, exclut: ['feu', 'moteur'], finale: true, jour: true,
      pannes: function (c) { return [{ quand: { distance: Math.round(34 * c.p.vref) }, id: 'oiseaux', options: { moteur: c.cote === 'droite' ? c.p.n : 1, gravite: 4 } }]; },
      noms: ['Des ailes contre des ailes', 'Vol de goélands', 'Rencontre à plumes'], brief: ['Tout va bien, et c’est louche. La tour signale des goélands au bord de la piste.', 'Approche tranquille avec {le}. Seule ombre au tableau\u00a0: un nuage de mouettes, juste dans l’axe.'],
      repliques: function (c) { return [{ quand: { distance: Math.round(34 * c.p.vref) - 40 }, voix: 'copilote', txt: 'Des oiseaux\u00a0! On vient d’en prendre dans le moteur. Remettez des gaz sur l’autre\u00a0!' }]; }, but: ['axe', 10, 'Se poser à moins de 10\u00a0m de l’axe'], conseil: 'Un moteur qui lâche en finale ne change pas la pente\u00a0: remettez des gaz sur l’autre, et tenez l’axe au palonnier.' },
    silence: { sens: 'planeur', avions: AVIONS, poids: 2.6, travers: 0.85, arret: 1.1, plane: true, exclut: ['feu', 'moteur', 'oiseaux', 'jauge', 'huile', 'carburateur', 'remise', 'aerofreins', 'volets', 'electrique', 'dissym', 'givre', 'jambe', 'freins'],
      sec: 2.5, pannes: function () { return []; }, noms: ['Le grand silence', 'Planeur malgré lui', 'Plus un bruit'],
      brief: ['Plus un bruit, sauf le vent. {Le} est devenu{e} un planeur, et la piste est à portée\u00a0: une seule tentative.', 'Les moteurs se sont tus. Votre hauteur est votre carburant\u00a0: dépensez-la lentement.'],
      but: ['zoneRel', 1.3, ''], conseil: 'Ne levez jamais le nez pour aller plus loin\u00a0: c’est la vitesse qui porte. Trop haut, volets et virages\u00a0; trop court, tout rentré.' },
    volets: { sens: 'vitesse', avions: ['cigale', 'pelican', 'comete', 'zenith'], poids: 1, travers: 1, arret: 1, sansVolets: true, seconde: true, exclut: ['dissym'],
      pannes: function () { return [{ quand: { depart: true }, id: 'volets', options: { gravite: 5 } }]; }, noms: ['Sans volets', 'Trop vite, trop plat', 'Aile lisse'],
      brief: ['Les volets de {le} refusent de sortir\u00a0: l’approche sera rapide, et la piste paraîtra courte.', 'Rien ne ralentit {le}\u00a0: volets bloqués, ailes lisses. Posez-vous vite, mais posez-vous juste.'],
      but: ['zoneRel', 1.25, ''], conseil: 'Sans volets, le nez est haut et l’avion flotte. Arrivez à la bonne vitesse dès le seuil, et n’attendez pas pour freiner.' },
    dissym: { sens: 'bascule', avions: ['pelican', 'comete', 'zenith'], poids: 2.3, travers: 0.55, arret: 1.15, exclut: ['volets'], sorti: 0.34,
      pannes: function (c) { return [{ quand: { depart: true }, id: 'voletsDissym', options: { cote: c.cote, gravite: 3 } }]; }, noms: ['Un volet sur deux', 'La mauvaise pente', 'Penché'],
      brief: ['Un volet dehors, l’autre dedans\u00a0: {le} veut basculer, et ne pense qu’à ça.', 'Volets dissymétriques\u00a0: une seconde d’inattention, et {le} part sur l’aile. Ne relâchez rien.'],
      but: ['touche', 1.6, 'Toucher à moins de 1,6\u00a0m/s'], conseil: 'Gardez de la vitesse\u00a0: plus l’avion est lent, plus l’aile malade tombe. Jamais plus de quinze degrés d’inclinaison.' },
    sondes: { sens: 'aveugle', avions: ['pelican', 'comete', 'zenith'], poids: 1.7, travers: 1, arret: 1.1, exclut: ['electrique'], attente: 8,
      pannes: function () { return [{ quand: { temps: 1.5 }, id: 'sondes', options: { gravite: 3 } }]; }, gestes: function () { return [G('sonde.secours', true, 'Sonde de secours en service')]; },
      etape: 'La vitesse ment\u00a0: passez sur la sonde de secours', radio: ['copilote', 'Trop vite\u00a0? Trop lent\u00a0? L’aiguille raconte n’importe quoi. Assiette, puissance, et la sonde de secours.'],
      noms: ['L’aiguille folle', 'Vitesse inconnue', 'Le cadran qui ment'], brief: ['L’indicateur de vitesse de {le} s’est mis à inventer. L’avion vole très bien\u00a0: croyez-le, lui.', 'Trois cents, cent vingt, quatre cents… L’aiguille danse. Sonde bouchée\u00a0: ne la suivez pas.'],
      but: ['touche', 1.5, 'Toucher à moins de 1,5\u00a0m/s'], conseil: 'Quand la vitesse ment, l’assiette et la poussée disent la vérité. Ne poursuivez pas l’aiguille.' },
    electrique: { sens: 'noir', avions: ['cigale', 'pelican', 'comete', 'zenith'], poids: 1.9, travers: 0.9, arret: 1.15, sansVolets: 'cigale', exclut: ['sondes', 'silence'], vue: true, nuit: 0.6, attente: 9,
      pannes: function (c) { return c.avion === 'cigale' ? [{ quand: { temps: 2 }, id: 'generatrice', options: { gravite: 5 }, reste: true }, { quand: { temps: 2 }, id: 'maison-noir' }] : [{ quand: { temps: 2 }, id: 'electrique', options: { gravite: 4 } }]; },
      gestes: function (c) { return c.avion === 'cigale' ? null : c.avion === 'pelican' ? [G('delestage', true, 'Tout le superflu coupé')] : [G('eolienne', true, 'Éolienne de secours sortie')]; },
      etape: function (c) { return c.avion === 'pelican' ? 'Batterie seule\u00a0: coupez tout le superflu' : 'Plus de courant\u00a0: sortez l’éolienne de secours'; },
      radio: function (c) { return ['copilote', c.avion === 'pelican' ? 'Tout s’est éteint, il ne reste que la batterie. Coupez le superflu\u00a0: chaque lampe compte.' : 'Tout s’est éteint. L’éolienne de secours, vite\u00a0: une petite hélice, et un peu de lumière.']; },
      noms: ['Rideau', 'Tout s’éteint', 'À la lampe de poche'], brief: ['Un clac, et le tableau de bord de {le} devient noir. Reste ce que l’on voit dehors.', 'Plus d’écrans, plus de radio, plus de chauffage pour le café. La piste, elle, est toujours là.'],
      but: ['axe', 9, 'Se poser à moins de 9\u00a0m de l’axe'], conseil: 'Regardez dehors, pas les écrans éteints\u00a0: horizon, piste, bruit de l’air. C’est ainsi que l’on volait au début.' },
    jambe: { sens: 'funambule', avions: ['pelican', 'comete', 'zenith'], poids: 2.7, travers: 0.5, arret: 1.3, grande: true, exclut: ['silence', 'coince'],
      pannes: function (c) { return [{ quand: { depart: true }, id: 'jambe', options: { cote: c.cote, gravite: 5 } }]; }, noms: ['Sur une jambe', 'Deux vertes, une rouge', 'Funambule'],
      brief: ['Deux lampes vertes, une rouge\u00a0: il manque une jambe à {le}. Il faudra tenir l’aile en l’air après le toucher.', 'Une roue est restée dans l’aile. Posez {le} sur l’autre, et jouez les funambules.'],
      but: ['touche', 1.4, 'Toucher à moins de 1,4\u00a0m/s'], conseil: 'Touchez très doucement, sur le bon côté, puis inclinez de plus en plus vers la bonne jambe à mesure que l’avion ralentit.' },
    coince: { sens: 'train', avions: ['pelican', 'comete', 'zenith'], poids: 1.1, travers: 1, arret: 1, exclut: ['jambe', 'mer', 'silence'], attente: 8, rentre: true,
      pannes: function () { return [{ quand: { depart: true }, id: 'trainBloque', options: { gravite: 3 } }]; }, gestes: function () { return [G('train.secours', true, 'Sortie de secours du train')]; },
      etape: 'Le train est coincé\u00a0: sortie de secours', radio: ['copilote', 'Rien ne descend. Tirez la sortie de secours\u00a0: il tombera par son propre poids.'],
      noms: ['Trois lampes éteintes', 'Le train fait la tête', 'Roues au placard'], brief: ['Pas une lampe verte\u00a0: le train de {le} boude. Il reste une poignée au plancher, et la gravité.', 'Le train de {le} refuse de descendre. Il a pourtant son propre poids pour l’aider.'],
      but: ['touche', 1.3, 'Toucher à moins de 1,3\u00a0m/s'], conseil: 'Tirez la sortie de secours tôt\u00a0: le train met plus de temps à tomber qu’à descendre normalement.' },
    freins: { sens: 'glissade', avions: AVIONS, poids: 1, travers: 0.9, arret: 1.55, seconde: true, exclut: ['pneu', 'silence'],
      pannes: function () { return [{ quand: { depart: true }, id: 'freins', options: { gravite: 4 } }]; }, noms: ['Pédales molles', 'Presque sans freins', 'La longue glissade'],
      brief: ['Les pédales de {le} s’enfoncent dans le vide\u00a0: à peine un quart des freins. Chaque mètre de piste compte.', 'Presque plus de freins. Posez {le} sur les premiers mètres, à la bonne vitesse, et soyez patient.'],
      but: ['resteRel', 0.12, ''], conseil: 'Sans freins, c’est au toucher que tout se joue\u00a0: tôt, et lentement. Inverseurs tout de suite si l’avion en a.' },
    pneu: { sens: 'derapage', avions: AVIONS, poids: 1.1, travers: 0.7, arret: 1.2, seconde: true, exclut: ['freins', 'jambe', 'mer'],
      pannes: function (c) { return [{ quand: { depart: true }, id: 'pneu', options: { cote: c.cote, gravite: 4 } }]; }, noms: ['Pneu crevé', 'Du caoutchouc sur la piste', 'De travers'],
      brief: ['On a retrouvé des morceaux de pneu sur la piste de départ. C’était le vôtre. {Le} tirera de ce côté.', 'Un pneu a éclaté au décollage. En l’air, aucun souci\u00a0; c’est au sol que {le} voudra tourner.'],
      but: ['ecartArret', 12, 'S’arrêter à moins de 12\u00a0m de l’axe'], conseil: 'Touchez du bon côté de l’axe, freinez doucement, et contrez dès que l’avion part.' },
    jauge: { sens: 'chrono', avions: ['cigale', 'pelican', 'comete', 'zenith'], poids: 1.5, travers: 1, arret: 1, exclut: ['silence', 'malade'], jauge: 2.1, attente: 6,
      pannes: function () { return []; }, gestes: function (c) { return c.avion === 'cigale' ? null : [G('intercom', true, 'Réservoirs reliés')]; },
      etape: 'Reliez les réservoirs, jusqu’à la dernière goutte', radio: ['copilote', 'La jauge est au fond. J’ouvre tout\u00a0: le peu qui reste servira.'],
      noms: ['Les dernières gouttes', 'Jauge à zéro', 'Au fond du réservoir'], brief: ['Une fuite a vidé {le}\u00a0: il reste de quoi finir l’approche, pas de quoi la recommencer.', 'L’aiguille du carburant touche le fond. Une approche, une seule, sans détour et sans gaz inutiles.'],
      but: ['temps', 0, ''], conseil: 'Chaque coup de gaz boit ce qui vous reste. Stabilisez-vous tôt, et ne touchez plus à la manette.' },
    malade: { sens: 'course', avions: ['cigale', 'pelican', 'comete', 'zenith'], poids: 0.7, travers: 1, arret: 1, seconde: true, exclut: ['jauge', 'mer'],
      pannes: function () { return []; }, noms: ['Un malade à bord', 'L’ambulance attend', 'Vite, et en douceur'],
      brief: ['{Le} va très bien, un de vos passagers beaucoup moins. L’ambulance attend au bout de la piste.', 'Un malaise en cabine. Il faut se poser vite, et sans secousse\u00a0: drôle de mélange.'],
      but: ['gmax', 1.6, 'Ne jamais dépasser 1,6\u00a0g en vol'], conseil: 'La vitesse se gagne loin de la piste, pas en finale. Et un virage doux ne fait pas perdre une seconde.' },
    hydraulique: { sens: 'lourdeur', avions: ['pelican', 'comete', 'zenith'], poids: 1.3, travers: 0.75, arret: 1.25, exclut: ['mains', 'gouverne'], attente: 9, rentre: true,
      pannes: function () { return [{ quand: { depart: true }, id: 'hydraulique', options: { circuit: 'A', gravite: 4 } }]; }, gestes: function () { return [G('train.secours', true, 'Sortie de secours du train')]; },
      etape: 'Circuit A vide\u00a0: train en secours', radio: ['copilote', 'Le circuit A se vide. Le train ne descendra pas tout seul\u00a0: sortie de secours.'],
      noms: ['Tuyau percé', 'Le liquide rouge', 'Commandes paresseuses'], brief: ['Une flaque rouge dans la soute\u00a0: {le} perd son liquide hydraulique, et ses réflexes avec.', 'Un circuit hydraulique vient de lâcher. {Le} obéit toujours, mais en traînant les pieds.'],
      but: ['touche', 1.5, 'Toucher à moins de 1,5\u00a0m/s'], conseil: 'Donnez vos ordres plus tôt, et plus petits. Un avion lourd qui répond tard se pilote en avance.' },
    gouverne: { sens: 'lourdeur', avions: AVIONS, poids: 1.6, travers: 0.55, arret: 1.05, exclut: ['mains', 'hydraulique', 'dissym'],
      pannes: function (c) { return [{ quand: { temps: 1 }, id: 'gouverne', options: { axe: c.cote === 'gauche' ? 'roulis' : 'tangage', gravite: 4 } }]; }, noms: ['Le manche en béton', 'Gouverne dure', 'À la force des bras'],
      brief: ['Quelque chose coince dans la commande\u00a0: la gouverne de {le} ne se braque plus qu’à moitié.', 'Le manche de {le} est devenu lourd comme une porte de coffre. Virages larges, gestes précoces.'],
      but: ['axe', 9, 'Se poser à moins de 9\u00a0m de l’axe'], conseil: 'Il reste la moitié du débattement\u00a0: commencez virages et arrondi deux fois plus tôt.' },
    mains: { sens: 'mains', avions: ['comete', 'zenith'], poids: 4.6, travers: 0.3, arret: 1.6, grande: true, calme: true, exclut: ['hydraulique', 'gouverne'], longueFinale: true, large: true, sorti: 0.34,
      pannes: function () { return [{ quand: { depart: true }, id: 'hydrauliqueTotale', options: { gravite: 5 } }, { quand: { temps: 2 }, id: 'maison-mains' }]; }, noms: ['Aux gaz seulement', 'Le manche ne répond plus', 'Les moteurs pour gouvernail'],
      brief: ['Plus une goutte de liquide hydraulique\u00a0: {le} ne se pilote plus qu’avec ses moteurs. Petits gestes, très en avance.', 'Le manche ne commande plus rien. Restent les manettes\u00a0: plus de gaz, {il} monte\u00a0; un peu à gauche, {il} vire à droite.'],
      but: ['touche', 3, 'Toucher à moins de 3\u00a0m/s'], conseil: 'Un petit ordre, trois secondes d’attente, et l’on regarde. Celui qui se presse danse avec l’avion.' },
    fumee: { sens: 'fumee', avions: ['pelican', 'comete', 'zenith'], poids: 1.5, travers: 1, arret: 1, delai: 300, exclut: ['electrique'], attente: 8,
      pannes: function () { return [{ quand: { temps: 1 }, id: 'fumee', options: { gravite: 3 } }]; }, gestes: function (c) { return [G('delestage', true, 'Équipements de confort coupés')]; },
      etape: 'Fumée\u00a0: coupez les équipements de confort', radio: ['cabine', 'Ça sent le brûlé à l’arrière, et ce n’est pas le repas. Coupez tout ce qui n’est pas utile\u00a0!'],
      noms: ['Odeur de brûlé', 'Le four oublié', 'Fumée blanche'], brief: ['Une odeur de brûlé, puis un voile gris dans la cabine de {le}. Coupez le superflu, et posez-vous.', 'De la fumée sort d’un panneau. Tout le monde regarde le pilote\u00a0: c’est vous.'],
      but: ['temps', 0, ''], conseil: 'Coupez d’abord ce qui chauffe, puis rentrez sans traîner. Une approche propre va plus vite qu’une approche pressée.' },
    vitre: { sens: 'vitre', avions: AVIONS, poids: 0.9, travers: 1, arret: 1, seconde: true, exclut: ['mer'],
      pannes: function () { return [{ quand: { temps: 1 }, id: 'vitre', options: { gravite: 3 } }]; }, noms: ['Une toile d’araignée', 'Pare-brise fêlé', 'La fêlure'],
      brief: ['Un craquement\u00a0: une fêlure traverse le pare-brise de {le}. Pas de vitesse inutile, et regardez au travers.', 'Le pare-brise ressemble à une toile d’araignée. Il tiendra, si vous ne le brusquez pas.'],
      but: ['axe', 7, 'Se poser à moins de 7\u00a0m de l’axe'], conseil: 'Regardez la piste par le côté intact, et ne dépassez pas la vitesse d’approche.' },
    givre: { sens: 'givre', avions: ['pelican', 'comete', 'zenith'], poids: 1.8, travers: 0.9, arret: 1.2, froid: true, exclut: ['silence', 'mer'],
      pannes: function () { return [{ quand: { depart: true }, id: 'degivrage', options: { gravite: 4 } }]; }, noms: ['Ailes de glace', 'Une tonne de givre', 'Hiver sur la Riviera'],
      brief: ['Le dégivrage est en panne et la glace habille les ailes\u00a0: {le} est plus lourd{e}, et porte moins.', 'De la glace sur les ailes, des vibrations dans le manche. {Le} réclame de la vitesse\u00a0: donnez-lui-en.'],
      but: ['touche', 1.7, 'Toucher à moins de 1,7\u00a0m/s'], conseil: 'Avec de la glace, l’avion décroche plus vite que d’habitude\u00a0: gardez trente kilomètres à l’heure de mieux, et de la piste devant.' },
    carburateur: { sens: 'toux', avions: ['cigale', 'mistral'], poids: 1, travers: 1, arret: 1, humide: true, exclut: ['silence', 'jauge'], attente: 7,
      pannes: function () { return [{ quand: { temps: 2 }, id: 'carburateur', options: { gravite: 3 } }]; }, gestes: function () { return [G('rechauffe', true, 'Réchauffage du carburateur')]; },
      etape: 'Le moteur tousse\u00a0: réchauffez le carburateur', radio: ['monitrice', 'Il s’étouffe\u00a0! C’est la glace\u00a0: tirez le réchauffage, et laissez-le tousser le temps qu’elle fonde.'],
      noms: ['Quinte de toux', 'Le moteur s’enrhume', 'Glace en plein soleil'], brief: ['Le moteur de {le} tousse, crachote, perd des tours. De la glace, là où passe l’essence.', 'Il fait doux, et pourtant le moteur gèle de l’intérieur. {Le} a besoin d’air chaud.'],
      but: ['reaction', 12, 'Réchauffer en moins de 12\u00a0secondes'], conseil: 'Le réchauffage fait d’abord empirer les choses\u00a0: c’est normal. Gardez-le tiré, et gardez de la vitesse.' },
    aerofreins: { sens: 'vitesse', avions: ['comete', 'zenith'], poids: 0.8, travers: 1, arret: 1.12, seconde: true, exclut: ['silence'],
      pannes: function () { return [{ quand: { depart: true }, id: 'aerofreins', options: { gravite: 3 } }]; }, noms: ['Rien pour ralentir', 'Aérofreins absents', 'Trop bien profilé'],
      brief: ['Les aérofreins de {le} ne sortent plus\u00a0: {il} glisse comme un savon. Réduisez très tôt.', 'Pas d’aérofreins. {Le} adore la vitesse, et n’a plus rien pour la perdre.'],
      but: ['zoneRel', 1.4, ''], conseil: 'Réduisez dès le début, sortez les volets cran par cran\u00a0: c’est l’air qui freine, encore faut-il lui laisser le temps.' },
    mer: { sens: 'mer', avions: ['pelican'], poids: 1.6, travers: 1, arret: 1, eau: true, jour: true,
      pannes: function () { return [{ quand: { depart: true }, id: 'trainBloque', options: { gravite: 5 } }, { quand: { depart: true }, id: 'maison-train' }]; }, noms: ['La mer pour piste', 'Pas de roues, pas de souci', 'Retour à la baille'],
      brief: ['Le train du Pélican est coincé pour de bon. Tant mieux\u00a0: la plus grande piste du monde est bleue.', 'Pas de roues, mais une coque. Posez le Pélican sur l’eau, ailes à plat, face au vent.'],
      but: ['zoneEau', 500, 'Toucher à moins de 500\u00a0m du centre de la zone'], conseil: 'Ailes à plat, nez à peine levé, et laissez l’eau venir. Un ballonnet qui accroche, et l’avion pivote.' },
    aucune: { sens: 'ciel', avions: AVIONS, poids: 0, travers: 1, arret: 1, rude: true,
      pannes: function () { return []; }, noms: ['Plus le temps d’attendre', 'Entre deux grains', 'Le dernier à passer'],
      brief: ['Aucune panne, pour une fois\u00a0: c’est le ciel qui fait des siennes. Impossible d’attendre qu’il se calme.', '{Le} est en pleine forme. Le ciel, beaucoup moins. Et l’aéroport de rechange est déjà fermé.'],
      but: ['axe', 6, 'Se poser à moins de 6\u00a0m de l’axe'], conseil: 'Dans le mauvais temps, ne cherchez pas la perfection à chaque seconde\u00a0: gardez la pente, l’axe suivra.' }
  };
  /* bornes de difficulté de chaque niveau */
  var BORNES = [null, [0.2, 1.5], [1.4, 2.4], [2.3, 3.4], [3.3, 4.7], [4.6, 8.5]];
  var NOTE_BUT = [0, 60, 65, 70, 75, 78];

  function pisteDe(sens) { return PISTES[sens] || null; }
  /* vent dans l’axe (positif de face) et de travers, en m/s, rafales comprises pour le travers */
  function ventSur(M, cap) { var e = ecart(M.vent[0] - cap) * RAD; return { face: rond(M.vent[1] * cos(e)), travers: rond(abs((M.vent[1] + 0.4 * M.vent[2]) * sin(e))) }; }

  /* vitesse d’approche de la combinaison : sans volets, ou l’aile couverte de glace, tout s’allonge d’un quart, et le circuit aussi */
  function lisse(c) { var K = PANNES[c.panne], S = c.panne2 ? PANNES[c.panne2] : null; return K.sansVolets === true || K.sansVolets === c.avion || !!(S && S.sansVolets); }
  function allure(c) {
    var K = PANNES[c.panne];
    return PERF[c.avion].vref * (lisse(c) && c.avion !== 'mistral' ? (PERF[c.avion].rapide ? 1.3 : 1.18) : K.plane && PERF[c.avion].rapide ? 1.15 : 1);
  }
  function loin(c) { return PERF[c.avion].rapide && !PANNES[c.panne].plane && !PANNES[c.panne].large; }
  /* mètres jusqu’au seuil : à vol d’oiseau (d) et en volant (chemin). Un avion de ligne ne part jamais à plus de 8 700 m
     devant ni de 4 900 m sur le côté : derrière, à l’est de
     Nice, le relief monte plus vite que le plan de descente */
  function distanceDe(c, va, L) { var Q = POSITIONS[c.position], d; if (Q.mi) return -0.5 * L; d = (loin(c) && Q.loin ? Q.loin : Q.d) * va; return loin(c) ? min(d, 8700) : d; }
  function cheminDe(c, va, L) { var Q = POSITIONS[c.position], k = loin(c) && Q.long ? Q.long : Q.chemin, d = (loin(c) && Q.loin ? Q.loin : Q.d) * va; return Q.mi ? k * va + 0.5 * L : k * va - (d - distanceDe(c, va, L)); }
  function refus(raison) { return { ok: false, raison: raison, points: 0, marges: null }; }
  function faisable(c) {
    var p = PERF[c.avion], K = PANNES[c.panne], S = c.panne2 ? PANNES[c.panne2] : null, M = METEOS[c.meteo], H = HEURES[c.heure], Q = POSITIONS[c.position], R, w, d, x, pts, mer = c.sens === 'mer';
    if (!p || !K || !M || !H || !Q || (c.panne2 && !S)) return refus('inconnu');
    /* lieu */
    if (SENS[c.avion].indexOf(c.sens) < 0) return refus('piste');
    if (mer !== !!K.eau) return refus('piste');
    if (RELIEF[c.sens] && RELIEF[c.sens][c.position]) return refus('relief');
    R = mer ? { cap: 215, longueur: 9000, largeur: 900, ils: false } : pisteDe(c.sens);
    if (K.grande && R.longueur < 2000) return refus('piste');
    /* compatibilités */
    if (K.avions.indexOf(c.avion) < 0) return refus('avion');
    if (K.froid && !M.froid) return refus('temps');
    if (K.humide && !M.humide) return refus('temps');
    if (K.rude && M.poids < 1) return refus('temps');
    if (K.calme && (M.poids > 0.4 || M.vent[1] > 5)) return refus('temps');
    if (mer && !(Q.tourne < 60 && Q.tourne > -60 && c.position !== 'courte')) return refus('position');   /* sur l’eau, pas de tour de piste */
    if (K.finale && !Q.sorti && c.position !== 'longue') return refus('position');
    if (K.longueFinale && c.position !== 'longue') return refus('position');
    if (K.large && c.sens.charAt(0) !== '0') return refus('relief');                     /* douze kilomètres de finale : par la mer seulement */
    if ((K.jour || K.eau) && H.sombre) return refus('heure');
    if (K.eau && M.houle > 0.45) return refus('temps');
    if (K.eau && M.ils) return refus('vue');
    if (S) {
      if (!S.seconde || S.avions.indexOf(c.avion) < 0 || c.panne2 === c.panne || K.eau || K.rude || K.plane || K.calme) return refus('pannes');
      if ((K.exclut && K.exclut.indexOf(c.panne2) >= 0) || (S.exclut && S.exclut.indexOf(c.panne) >= 0) || S.sens === K.sens) return refus('pannes');
    }
    if (p.rapide && (Q.mi || c.position === 'verticale')) return refus('position');       /* à cent mètres par seconde, le tour de piste prendrait cinq minutes */
    if (p.rapide && lisse(c) && (Q.tourne > 80 || Q.tourne < -80)) return refus('position');     /* sans volets, il vole trop vite pour un virage serré vers la piste */
    if (K.gestes && c.position === 'courte') return refus('temps');                     /* pas le temps de lire une liste */
    if (K.rentre && c.position === 'finale' && p.rapide) return refus('temps');         /* pas le temps de laisser tomber le train */
    /* vue */
    if (M.ils && (!R.ils || p.n < 2 || K.vue || c.panne === 'sondes' || K.plane || (S && S.vue))) return refus('vue');
    if (M.ils && (c.position === 'courte' || c.position === 'verticale' || Q.mi)) return refus('vue');
    if (K.vue && (M.visibilite < 7000 || M.base < 500)) return refus('vue');
    if (K.plane && (M.base < 900 || M.visibilite < 10000)) return refus('vue');
    if (H.sombre && c.sens === '04') return refus('vue');                                 /* la petite piste n’est pas éclairée */
    /* vent */
    w = ventSur(M, R.cap); x = p.travers * K.travers * (S ? S.travers : 1);
    if (!mer && w.travers > rond(x)) return refus('vent');
    if (!mer && -w.face > p.arriere * (K.plane ? 0.5 : 1)) return refus('vent');
    /* piste */
    d = lisse(c) || K.plane ? p.sans : p.arret;
    d *= K.arret * (S ? S.arret : 1) * M.freine * (1 - 1.6 * borne(w.face, -6, 8) / p.vref);
    d = Math.round(d); x = Math.round(R.longueur * (c.niveau === 5 ? 0.94 : 0.88));
    if (!mer && d > x) return refus('longueur');
    /* énergie */
    var va = allure(c), chemin = cheminDe(c, va, R.longueur), h;
    if (K.plane) chemin = Math.round(chemin / (1 - borne(1.3 * w.face, -4, 14) / (1.25 * p.vref)));                /* le vent de face rallonge un plané */
    h = altitude(c, chemin);
    if (K.plane) {
      if (c.position === 'courte') return refus('energie');
      if (h * p.plane < 1.12 * chemin) return refus('energie');                           /* il faut arriver */
      if (h * p.sale > 1.4 * chemin) return refus('energie');                            /* et pouvoir descendre */
      if (h > 1500 || h > M.base - 60) return refus('energie');
    }
    if ((c.panne === 'moteur' || c.panne === 'feu' || c.panne === 'oiseaux') && p.tient > (p.n - 1) / p.n) return refus('energie');
    /* temps */
    x = Math.round(chemin / (1.3 * va)) + 25;
    if (K.delai && x > 0.75 * K.delai) return refus('delai');
    /* difficulté */
    pts = K.poids + (S ? 0.8 + S.poids : 0) + M.poids * (K.rude ? 1.7 : 1) + H.poids + (H.sombre && K.nuit ? K.nuit : 0) + Q.poids + p.poids;
    if (!mer) { pts += w.travers > 0.7 * p.travers ? 0.5 : 0; pts += d > 0.75 * R.longueur ? 0.6 : 0; pts += c.sens === '04' ? 0.6 : 0; }
    pts = rond(pts);
    if (c.niveau && (pts < BORNES[c.niveau][0] || pts > BORNES[c.niveau][1])) return { ok: false, raison: 'niveau', points: pts, marges: null };
    return { ok: true, raison: '', points: pts, marges: { arret: d, longueur: R.longueur, travers: w.travers, face: w.face, chemin: Math.round(chemin), hauteur: h, duree: x, d: Math.round(distanceDe(c, va, R.longueur)), c: Math.round(loin(c) ? borne(Q.c * va, -4900, 4900) : Q.c * va) } };
  }

  /* hauteur de départ au-dessus de la piste : le plan de descente, ou ce qu’un planeur peut dépenser */
  function altitude(c, chemin) {
    var p = PERF[c.avion], K = PANNES[c.panne], pi = PISTES[c.sens], tg = pi && pi.plan === 4 ? 0.0699 : 0.0524, h;
    if (K.plane) return Math.round(chemin / min(0.74 * p.plane, 10) / 5) * 5 + 30;
    h = (chemin + (pi ? pi.vise : 0)) * tg;
    if (c.position === 'verticale' || POSITIONS[c.position].mi) h *= 0.92;
    return Math.round(borne(h, c.position === 'courte' ? 90 : 170, 900) / 5) * 5;
  }

  /* le jeu de cartes : sensations, puis avions, rebattus à chaque tour ; le reste au hasard, jusqu’à une combinaison faisable */
  var SENSATIONS = (function () { var l = [], k; for (k in PANNES) if (l.indexOf(PANNES[k].sens) < 0) l.push(PANNES[k].sens); return l; })();
  function cles(o) { var l = [], k; for (k in o) l.push(k); return l; }
  var CP = cles(PANNES), CM = cles(METEOS), CH = cles(HEURES), CQ = cles(POSITIONS), CS = CP.filter(function (k) { return PANNES[k].seconde; });
  function pris(t, h) { return t[floor(h() * t.length)]; }
  /* sensations possibles à un niveau pour un avion : calculées une fois, par essais, dans un ordre fixe */
  var possibles = {};
  function sensationsDe(niveau, avion) {
    var k = niveau + (avion || ''), l, i;
    if (possibles[k]) return possibles[k];
    l = [];
    for (i = 0; i < SENSATIONS.length; i++) if (cherche(niveau, SENSATIONS[i], avion, hasard(77 + i), 400)) l.push(SENSATIONS[i]);
    return (possibles[k] = l);
  }
  function cherche(niveau, sens, avion, h, essais) {
    var l = CP.filter(function (k) { return PANNES[k].sens === sens && (!avion || PANNES[k].avions.indexOf(avion) >= 0); }), n, c = { niveau: niveau }, f;
    if (!l.length) return null;
    for (n = 0; n < essais; n++) {
      c.panne = pris(l, h); c.avion = avion || pris(PANNES[c.panne].avions, h);
      c.panne2 = niveau >= 4 && h() < (niveau === 5 ? 0.6 : 0.4) ? pris(CS, h) : null;
      c.meteo = pris(CM, h); c.heure = pris(CH, h); c.sens = PANNES[c.panne].eau ? 'mer' : pris(SENS[c.avion], h); c.position = pris(CQ, h);
      f = faisable(c);
      if (f.ok) { c.points = f.points; c.marges = f.marges; return c; }
    }
    return null;
  }

  function tirage(o) {
    o = o || {};
    var niveau = borne(Math.round(nb(o.niveau, 2)), 1, 5), graine = (nb(o.graine, 1) | 0) >>> 0, avion = PERF[o.avion] ? o.avion : null, l, n, h, c = null, s, k;
    l = sensationsDe(niveau, avion); n = floor(graine);
    s = o.sensation && l.indexOf(o.sensation) >= 0 ? l.indexOf(o.sensation) : carte(n, l.length, niveau * 31 + (avion ? AVIONS.indexOf(avion) + 1 : 0));
    h = hasard(brasse(graine * 9973 + niveau * 101 + 17));
    /* à partir de la sensation tirée, la première qui aboutit (la première, en pratique : le test compte les exceptions) */
    for (k = 0; k < l.length && !c; k++) c = cherche(niveau, l[(s + k) % l.length], avion, h, 600);
    return redige(c, graine, h);
  }

  /* « de le Pélican » n’existe pas : articles et accords selon l’avion */
  function accorde(t, p) {
    var f = p.feminin, nom = p.le.slice(3);
    return t.replace(/de \{le\}/g, f ? 'de la ' + nom : 'du ' + nom).replace(/à \{le\}/g, f ? 'à la ' + nom : 'au ' + nom).replace(/\{le\}/g, p.le).replace(/\{Le\}/g, p.Le).replace(/\{e\}/g, f ? 'e' : '').replace(/\{il\}/g, f ? 'elle' : 'il').replace(/\{Il\}/g, f ? 'Elle' : 'Il');
  }

  function dire(v, c) { return typeof v === 'function' ? v(c) : v; }
  /* de la combinaison à la mission : même forme que les autres */
  function redige(c, graine, h) {
    var p = PERF[c.avion], K = PANNES[c.panne], S = c.panne2 ? PANNES[c.panne2] : null, M = METEOS[c.meteo], H = HEURES[c.heure], Q = POSITIONS[c.position], mer = c.sens === 'mer', R = mer ? null : PISTES[c.sens];
    var i, x, d, y, dep, pannes, etapes = [], gestes, v = p.vref, va = allure(c), nom, brief, wd = cap360(M.vent[0] + Math.round(14 * (h() - 0.5))), wf = rond(max(0, M.vent[1] + (h() - 0.5))), but3, sorti;
    c.cote = h() < 0.5 ? 'gauche' : 'droite'; c.p = p;
    pannes = K.pannes(c); if (S) pannes = pannes.concat(S.pannes(c));
    /* où l’on commence */
    sorti = Q.sorti && !K.rentre && !mer && !K.plane;
    y = c.marges.hauteur;
    x = K.plane ? 1.45 * v : sorti ? 1.28 * v : p.rapide ? 1.42 * v : 1.5 * v;
    if (lisse(c) || K.froid) x = max(x, 1.42 * v);
    d = K.sorti !== undefined ? K.sorti : sorti && !lisse(c) ? (p.rapide ? 0.5 : c.avion === 'pelican' ? 0.4 : c.avion === 'cigale' ? 1 / 3 : 0) : p.rapide && !K.plane && !lisse(c) ? 0.25 : 0;
    if (mer) dep = departMer(h, v, y, Q);
    else {
      i = c.marges.d;
      dep = vol(c.sens, i, c.marges.c * (Q.sorti ? (h() < 0.5 ? -1 : 1) : 1), { tourne: Q.tourne, y: Math.round(R.y + y), vitesse: rond(x), pente: sorti ? -2.5 : 0, train: p.rentrant ? sorti || K.sorti !== undefined && !Q.mi : true, volets: rond3(d) });
      if (Q.sorti && dep.cap !== undefined) dep.cap = rond(cap360(capVers(PISTES[c.sens].x - dep.x, PISTES[c.sens].z - dep.z)));
    }
    if (K.sec) dep.carburant = rond3(p.conso * K.sec);                                       /* réservoirs vides : tous les cadrans disent la même chose */
    if (K.jauge) dep.carburant = rond(max(0.8, p.conso * (c.marges.duree + 20) * K.jauge));
    /* les étapes */
    gestes = K.gestes ? K.gestes(c) : null;
    if (gestes) etapes.push({ type: 'procedure', gestes: gestes, attente: K.attente || 8, txt: dire(K.etape, c), voix: dire(K.radio, c)[0], radio: dire(K.radio, c)[1] });
    if (mer) etapes.push({ type: 'amerrir', zone: { x: dep.zone.x, z: dep.zone.z, r: 900 }, txt: 'Amerrissez dans la zone, ailes à plat', radio: 'Pélican 21, la mer est à vous. Une vedette vous attend, moteur tournant.', voix: 'tour' });
    else {
      etapes.push({ type: 'atterrir', pistes: [R.id], sens: c.sens, txt: 'Posez-vous sur ' + R.dit, radio: tour(c, R, M, wd, wf, h), voix: c.panne === 'electrique' ? 'lampe' : 'tour' });
      if (R.ils) etapes[etapes.length - 1].ils = true;
      etapes.push({ type: 'arreter', txt: 'Freinez jusqu’à l’arrêt', voix: 'pompiers', radio: pris(FINS, h) });
    }
    delete dep.zone;
    /* étoiles : fini, la note de l’instructeur, et ce que la panne avait de particulier */
    but3 = K.but[0] === 'zoneRel' ? but('Toucher à moins de ' + milliers(zoneBut(R, K.but[1])) + ' m du seuil', 'zone', zoneBut(R, K.but[1]))
      : K.but[0] === 'resteRel' ? but('S’arrêter avec ' + Math.round(R.longueur * K.but[1] / 10) * 10 + ' m de piste devant soi', 'reste', Math.round(R.longueur * K.but[1] / 10) * 10)
        : K.but[0] === 'temps' ? but('Être arrêté en moins de ' + minutes(tempsBut(c)), 'temps', tempsBut(c))
          : K.but[0] === 'ecartArret' ? but(K.but[2], 'axeArret', K.but[1]) : but(K.but[2], K.but[0], K.but[1]);
    nom = pris(K.noms, h);
    brief = accorde(pris(K.brief, h), p) + (S ? ' ' + accorde(SUITES[c.panne2], p) : '') + ' ' + (S ? '' : phraseCiel(M, H) + ' ') + (mer ? 'Une zone calme vous est réservée, ' + (Q.tourne > 20 ? 'à onze heures.' : Q.tourne < -20 ? 'à une heure.' : 'droit devant.') : 'Vous êtes ' + Q.dit + '.');
    if (brief.length > 256) brief = brief.replace(phraseCiel(M, H) + ' ', '');
    x = {
      id: 'urgence-' + c.niveau + '-' + graine, n: 0, nom: nom, chapitre: 'tirage', avion: c.avion, lieu: mer ? 'Golfe Juan' : R.aero + ', ' + R.dit.replace(/^(la petite |la )/, 'piste ') , duree: borne(Math.round((c.marges.duree + 55) / 60), 2, 8), niveau: c.niveau, heure: H.h,
      meteo: { nom: M.nom, type: M.type, nuages: M.nuages, base: M.base, visibilite: M.visibilite, vent: vent(wd, wf, M.vent[2]), pluie: M.pluie, houle: M.houle },
      depart: dep, carte: { x: dep.x, z: dep.z }, brief: brief, pannes: pannes, etapes: etapes,
      objectifs: [FINI, mer ? but('Effleurer l’eau à moins de 1,3\u00a0m/s', 'touche', 1.3) : but('Obtenir ' + NOTE_BUT[c.niveau] + ' sur 100 de l’instructeur', 'note', NOTE_BUT[c.niveau]), but3],
      conseils: { defaut: K.conseil }, tirage: true, graine: graine, sensation: K.sens, points: c.points, combi: { avion: c.avion, panne: c.panne, panne2: c.panne2, meteo: c.meteo, heure: c.heure, sens: c.sens, position: c.position, niveau: c.niveau }
    };
    if (S) x.conseils.defaut2 = S.conseil;
    if (K.repliques) x.repliques = K.repliques(c);
    if (c.panne === 'mains') x.gazDifferentiel = true;
    return x;
  }
  var SUITES = { volets: 'Et comme si cela ne suffisait pas, les volets sont bloqués.', freins: 'Ajoutez à cela des freins à bout de souffle.', pneu: 'Et un pneu a éclaté au décollage.', malade: 'Et un passager malade attend l’ambulance.', vitre: 'Et le pare-brise vient de se fêler.', aerofreins: 'Et les aérofreins ne sortent plus.' };
  var FINS = ['Pompiers à commandant\u00a0: tout est froid, tout est calme. On range les lances.', 'Vous nous avez fait courir pour rien, commandant, et c’est tant mieux.', 'L’avion est entier, les passagers aussi. On vous doit un café.', 'Arrêté. Les gyrophares s’éteignent un par un.', 'Bienvenue sur la terre ferme. Elle ne bouge pas, vous verrez, on s’y fait.', 'Rien à signaler, sinon un grand sourire au hublot numéro sept.'];
  function rond3(v) { return Math.round(v * 1000) / 1000; }
  function zoneBut(R, k) { return Math.round(k * min(R.longueur > 2000 ? 620 : 0.42 * R.longueur, 620) / 10) * 10; }
  function tempsBut(c) { return Math.round((c.marges.duree * 1.35 + 55) / 5) * 5; }
  function minutes(s) { var m = floor(s / 60); return m ? m + ' min ' + (s % 60 < 10 ? '0' : '') + (s % 60) : s + ' s'; }
  function phraseCiel(M, H) { return H.sombre || M.poids < 0.5 && H.txt ? H.txt + (M.poids >= 0.7 ? ' ' + M.txt : '') : M.txt; }
  function tour(c, R, M, wd, wf, h) {
    var n = Math.round(wf * 1.944), d = Math.round(wd / 10) * 10 || 360, w = 'vent du ' + (d < 100 ? '0' : '') + d + ', ' + n + ' nœuds';
    if (c.panne === 'electrique') return pris(['Vert fixe, vert fixe… La tour vous a vus. La piste est à vous.', 'Une lampe verte, là-bas, au sommet de la tour\u00a0: elle vous regarde, et c’est oui.'], h);
    return pris([
      'Toutes les pistes vous attendent, ' + w + '. Autorisé sur ' + R.dit + ', les pompiers sont en place.', 'Urgence reçue. ' + w.charAt(0).toUpperCase() + w.slice(1) + ', ' + R.dit + ' est à vous, prenez votre temps.',
      'On a fait le vide autour de vous. ' + R.dit.charAt(0).toUpperCase() + R.dit.slice(1) + ', ' + w + '. Pas besoin de répondre.', 'Bien reçu. Cap sur ' + R.dit + ', ' + w + ', tout le monde vous regarde avec affection.'], h);
  }
  /* amerrissage : trois plans d’eau dégagés, et le cap qui y mène au-dessus de la mer (contrôlé sur la carte) */
  var EAUX = [{ x: -8000, z: 13400, cap: 215 }, { x: 5200, z: 600, cap: 300 }, { x: -2600, z: 9800, cap: 215 }];
  function departMer(h, v, y, Q) {
    var q = pris(EAUX, h), cap = q.cap + Math.round(20 * (h() - 0.5)), r = cap * RAD, d = Q.d * v, c = Q.c * v;
    return { x: rond(q.x - sin(r) * d + cos(r) * c), z: rond(q.z + cos(r) * d + sin(r) * c), cap: rond(cap360(cap + Q.tourne * 0.55)), y: max(230, Math.round(y)), vitesse: rond(1.4 * v), pente: 0, train: false, volets: 0, zone: q };
  }

  /* toutes les combinaisons faisables, comptées une par une (quelques secondes : bancs d’essai seulement) */
  function combien(o, visite) {
    o = o || {};
    var n = 0, ia, ip, is, im, ih, iq, ir, c = { niveau: o.niveau || 0 }, avions = o.avion ? [o.avion] : AVIONS, s2 = [null].concat(CS), l, f;
    for (ia = 0; ia < avions.length; ia++) for (ip = 0; ip < CP.length; ip++) {
      c.avion = avions[ia]; c.panne = CP[ip];
      if (PANNES[c.panne].avions.indexOf(c.avion) < 0) continue;
      l = PANNES[c.panne].eau ? ['mer'] : SENS[c.avion];
      for (is = 0; is < s2.length; is++) {
        c.panne2 = s2[is]; if (c.panne2 && o.niveau && o.niveau < 4) continue;
        for (im = 0; im < CM.length; im++) for (ih = 0; ih < CH.length; ih++) for (ir = 0; ir < l.length; ir++) for (iq = 0; iq < CQ.length; iq++) {
          c.meteo = CM[im]; c.heure = CH[ih]; c.sens = l[ir]; c.position = CQ[iq];
          f = faisable(c); if (!f.ok || (!o.niveau && (f.points < BORNES[1][0] || f.points > BORNES[5][1]))) continue;
          n++; if (visite) visite(c, f);
        }
      }
    }
    return n;
  }

  /* ---------- l’urgence du jour ---------- */
  var JOURS = [5, 1, 2, 2, 3, 3, 4];                                  /* de dimanche à samedi : la semaine monte en puissance */
  function cleDuJour(date) {
    var m = typeof date === 'string' ? /^(\d{4})-(\d\d)-(\d\d)/.exec(date) : null, d;
    if (m) return m[1] + '-' + m[2] + '-' + m[3];
    d = date && date.getFullYear ? date : new Date();
    return d.getFullYear() + '-' + (d.getMonth() < 9 ? '0' : '') + (d.getMonth() + 1) + '-' + (d.getDate() < 10 ? '0' : '') + d.getDate();
  }
  /* la première sensation permise dans le jeu du jour ; un jour impair évite celles de la veille et du lendemain */
  function sensationDuJour(n, niveau, avion, evite) {
    var l = SENSATIONS, k = carte(n, l.length, 5), ok = sensationsDe(niveau, avion), i, s;
    for (i = 0; i < l.length; i++) { s = l[(k + i) % l.length]; if (ok.indexOf(s) >= 0 && !(evite && evite.indexOf(s) >= 0)) return s; }
    return ok[0];
  }
  function duJour(date) {
    var cle = cleDuJour(date), t = cle.split('-'), n = Math.round(Date.UTC(+t[0], +t[1] - 1, +t[2]) / 864e5), jour = (n + 4) % 7, niveau = JOURS[jour], k, s, l, a, m;
    /* sensation et avion : deux jeux de cartes battus sur tout le calendrier, donc jamais deux jours pareils de suite */
    a = AVIONS[carte(n, AVIONS.length, 9)]; s = sensationDuJour(n, niveau, a, null);
    if (n % 2) { l = sensationDuJour(n - 1, JOURS[(jour + 6) % 7], AVIONS[carte(n - 1, AVIONS.length, 9)], null); k = sensationDuJour(n + 1, JOURS[(jour + 1) % 7], AVIONS[carte(n + 1, AVIONS.length, 9)], null); s = sensationDuJour(n, niveau, a, [l, k]); }
    m = tirage({ niveau: niveau, graine: brasse(n), avion: a, sensation: s });
    m.id = 'jour-' + cle; m.jour = cle;
    return m;
  }

  /* ================================================================
   * 7. La carrière : grades et carnet de vol
   *
   * 33 missions, 99 étoiles. Les quatre premiers seuils sont ceux d’avant ; les grades du haut demandent en plus quelques belles notes
   * (n atterrissages à tant de points), pour qu’on ne devienne pas instructeur en cassant du bois.
   * Rien n’est enregistré ici : le jeu garde l’objet rendu par carnet.ajoute, et le repasse la fois suivante (carnet.lire répare ce
   * qui viendrait d’une vieille version ou d’un fichier abîmé).
   * ================================================================ */
  var GRADES = [
    [0, 'Élève pilote', { txt: 'Le ciel est grand, le manche est petit. Tout commence ici.' }],
    [4, 'Pilote lâché', { txt: 'Seul à bord pour la première fois. Personne n’oublie ce jour-là.' }],
    [10, 'Pilote privé', { txt: 'Vous pouvez emmener vos amis. Ils peuvent même ouvrir les yeux.' }],
    [18, 'Pilote professionnel', { txt: 'On vous confie du travail, du vent et des avions chargés.' }],
    [28, 'Officier pilote de ligne', { txt: 'Deux galons, une belle casquette et beaucoup de listes à lire.' }],
    [40, 'Commandant de bord', { txt: 'Quatre galons. La dernière décision est toujours la vôtre.' }],
    [54, 'Instructeur', { txt: 'Vous ne volez plus seulement bien\u00a0: vous savez dire pourquoi.', notes: [3, 75] }],
    [68, 'Chef pilote', { txt: 'Quand un vol est compliqué, on demande si vous êtes libre.', notes: [6, 80] }],
    [80, 'Pilote d’essai', { txt: 'Vous volez avec des avions qui n’ont pas encore de mode d’emploi.', notes: [10, 85] }],
    [90, 'As de la Riviera', { txt: 'Les mouettes vous saluent. Certaines vous imitent.', notes: [12, 90] }],
    [99, 'Légende d’Azur', { txt: 'Toutes les étoiles. Il ne vous reste qu’à raconter.' }]
  ];

  /* le grade atteint, et ce qu’il manque pour le suivant */
  function grade(etoiles, carnet) {
    var c = carnetLire(carnet), n = 0, i, g, r, m;
    function ok(q) { var x = q[2].notes; return etoiles >= q[0] && (!x || !carnet || combienA(c, x[1]) >= x[0]); }
    for (i = 0; i < GRADES.length; i++) if (ok(GRADES[i])) n = i; else break;
    g = GRADES[n]; r = { rang: n, nom: g[1], txt: g[2].txt, seuil: g[0], suivant: null };
    if (n + 1 < GRADES.length) {
      m = GRADES[n + 1]; i = max(0, m[0] - etoiles);
      r.suivant = { nom: m[1], seuil: m[0], etoiles: i, notes: 0, points: 0, part: borne((etoiles - g[0]) / max(1, m[0] - g[0]), 0, 1), txt: '' };
      if (m[2].notes && carnet) { r.suivant.notes = max(0, m[2].notes[0] - combienA(c, m[2].notes[1])); r.suivant.points = m[2].notes[1]; }
      r.suivant.txt = (i ? 'Encore ' + i + (i > 1 ? ' étoiles' : ' étoile') : '') + (r.suivant.notes ? (i ? ', et ' : 'Encore ') + r.suivant.notes + (r.suivant.notes > 1 ? ' atterrissages notés ' : ' atterrissage noté ') + r.suivant.points + ' ou mieux' : '');
    }
    return r;
  }
  /* le carnet garde l’histogramme des notes par tranche de 5 : assez pour compter les belles, sans garder tous les vols */
  function combienA(c, note) { var n = 0, i; for (i = Math.ceil(note / 5); i <= 20; i++) n += c.tranches[i]; return n; }

  function carnetVide() {
    var t = [], i; for (i = 0; i <= 20; i++) t.push(0);
    return { v: 1, secondes: 0, nuit: 0, vols: 0, poses: 0, somme: 0, notes: 0, tranches: t, meilleure: null, beurre: 0, urgences: 0, avions: {}, derniers: [], jour: { cle: '', serie: 0, record: 0, note: 0 } };
  }
  function entier(v, a, b) { return borne(Math.round(nb(v, 0)), a, b); }
  function carnetLire(x) {
    var c = carnetVide(), k, i, q;
    if (!x || typeof x !== 'object') return c;
    ['secondes', 'nuit', 'vols', 'poses', 'somme', 'notes', 'beurre', 'urgences'].forEach(function (n) { c[n] = entier(x[n], 0, 1e9); });
    if (x.tranches && x.tranches.length) for (i = 0; i <= 20; i++) c.tranches[i] = entier(x.tranches[i], 0, 1e9);
    if (x.meilleure && PERF[x.meilleure.avion]) c.meilleure = { note: entier(x.meilleure.note, 0, 100), avion: x.meilleure.avion, nom: String(x.meilleure.nom || '').slice(0, 40), jour: String(x.meilleure.jour || '').slice(0, 10) };
    for (k in x.avions || {}) if (PERF[k]) { q = x.avions[k] || {}; c.avions[k] = { s: entier(q.s, 0, 1e9), n: entier(q.n, 0, 1e9), m: entier(q.m, 0, 100) }; }
    if (x.derniers && x.derniers.length) for (i = 0; i < min(12, x.derniers.length); i++) { q = x.derniers[i] || {}; if (PERF[q.a]) c.derniers.push({ j: String(q.j || '').slice(0, 10), a: q.a, nom: String(q.nom || '').slice(0, 40), s: entier(q.s, 0, 1e6), n: q.n === null || q.n === undefined ? null : entier(q.n, 0, 100), b: q.b ? 1 : 0 }); }
    q = x.jour || {}; c.jour = { cle: /^\d{4}-\d\d-\d\d$/.test(q.cle) ? q.cle : '', serie: entier(q.serie, 0, 1e5), record: entier(q.record, 0, 1e5), note: entier(q.note, 0, 100) };
    return c;
  }
  /*
   * Un vol de plus. vol = { avion, nom, secondes, nuit (bool), notes:[les résultats de note()], gagne, urgence (bool), jour (clé AAAA-MM-JJ si
   * c’était l’urgence du jour), date (AAAA-MM-JJ) }. Rend un carnet neuf ; l’ancien n’est pas touché.
   */
  function carnetAjoute(carnet, v) {
    var c = carnetLire(carnet), s = entier(v && v.secondes, 0, 36000), n = null, b = 0, i, q, av;
    if (!v || !PERF[v.avion] || s < 5) return c;
    av = c.avions[v.avion] = c.avions[v.avion] || { s: 0, n: 0, m: 0 };
    c.secondes += s; av.s += s; c.vols++; if (v.nuit) c.nuit += s; if (v.urgence && v.gagne) c.urgences++;
    for (i = 0; i < (v.notes || []).length; i++) {
      q = v.notes[i]; if (!q) continue;
      n = entier(q.total, 0, 100); c.poses++; c.notes++; c.somme += n; c.tranches[floor(n / 5)]++; av.n++; av.m = max(av.m, n);
      if (q.beurre) { b = 1; c.beurre++; }
      if (!c.meilleure || n > c.meilleure.note) c.meilleure = { note: n, avion: v.avion, nom: String(v.nom || '').slice(0, 40), jour: String(v.date || '').slice(0, 10) };
    }
    c.derniers.unshift({ j: String(v.date || '').slice(0, 10), a: v.avion, nom: String(v.nom || '').slice(0, 40), s: s, n: n, b: b }); if (c.derniers.length > 12) c.derniers.length = 12;
    if (v.jour && v.gagne && /^\d{4}-\d\d-\d\d$/.test(v.jour)) {
      if (v.jour === c.jour.cle) c.jour.note = max(c.jour.note, n || 0);
      else if (!c.jour.cle || v.jour > c.jour.cle) { c.jour.serie = c.jour.cle && jours(v.jour) - jours(c.jour.cle) === 1 ? c.jour.serie + 1 : 1; c.jour.cle = v.jour; c.jour.note = n || 0; c.jour.record = max(c.jour.record, c.jour.serie); }
    }
    return c;
  }
  function jours(cle) { var t = cle.split('-'); return Math.round(Date.UTC(+t[0], +t[1] - 1, +t[2]) / 864e5); }
  /* la page du carnet, prête à afficher */
  function carnetResume(carnet) {
    var c = carnetLire(carnet), l = [], k, mieux = null;
    function h(s) { return floor(s / 3600) + ' h ' + (floor(s / 60) % 60 < 10 ? '0' : '') + floor(s / 60) % 60; }
    for (k in c.avions) if (!mieux || c.avions[k].s > c.avions[mieux].s) mieux = k;
    l.push({ id: 'heures', txt: 'Heures de vol', valeur: h(c.secondes) }); if (c.nuit) l.push({ id: 'nuit', txt: 'Dont de nuit', valeur: h(c.nuit) });
    l.push({ id: 'vols', txt: 'Vols', valeur: milliers(c.vols) }); l.push({ id: 'poses', txt: 'Atterrissages', valeur: milliers(c.poses) });
    if (c.meilleure) l.push({ id: 'meilleure', txt: 'Meilleure note', valeur: c.meilleure.note + ' sur 100, avec ' + PERF[c.meilleure.avion].le });
    if (c.notes) l.push({ id: 'moyenne', txt: 'Note moyenne', valeur: Math.round(c.somme / c.notes) + ' sur 100' });
    if (c.beurre) l.push({ id: 'beurre', txt: 'Atterrissages «\u00a0Beurre\u00a0»', valeur: milliers(c.beurre) });
    if (c.urgences) l.push({ id: 'urgences', txt: 'Urgences résolues', valeur: milliers(c.urgences) });
    if (mieux) l.push({ id: 'favori', txt: 'Avion préféré', valeur: PERF[mieux].le.replace(/^l./, 'L' + PERF[mieux].le.charAt(1)) + ', ' + h(c.avions[mieux].s) });
    if (c.jour.record > 1) l.push({ id: 'serie', txt: 'Urgences du jour d’affilée', valeur: c.jour.serie + ', record ' + c.jour.record });
    return l;
  }

  /* ================================================================
   * 8. Après un échec : une phrase utile
   * cause : P.cause. On cherche d’abord ce que la mission prévoit pour ce genre d’accident, puis son conseil général.
   * ================================================================ */
  var ECHECS = [
    ['aile', /aile|ballonnet|saumon/i], ['train', /ventre|sans le train|train rentré|train sorti/i], ['dur', /dur|céd|amortisseur|nez a plongé/i], ['survitesse', /survitesse|trop de g/i],
    ['eau', /mer|eau/i], ['dehors', /bout de (la )?piste|arbres|relief|piste/i], ['decrochage', /décroch/i], ['terrain', /sol|immeuble|pylône|tour|bateau|obstacle/i]
  ];
  function conseilEchec(m, cause, P) {
    var C = m && m.conseils || {}, t = String(cause || ''), i, k = null, R = P && P.piste, a = P && P.a;
    if (a && a.decrochage > 0.3 && C.decrochage) return C.decrochage;
    for (i = 0; i < ECHECS.length && !k; i++) if (ECHECS[i][1].test(t)) k = ECHECS[i][0];
    /* tombé avant la piste, ou sorti au bout : le même accident ne se corrige pas pareil */
    if (R && abs(nb(R.cote, 0)) < 500 && k !== 'dur' && k !== 'train' && k !== 'aile') { if (R.d > 60 && R.d < 6000 && C.court) return C.court; if (R.d < 0 && R.d > -(R.s && R.s.longueur || 3000) - 900 && (C.dehors || C.long)) return C.dehors || C.long; }
    if (C.relief && /relief|colline|arbres|immeuble/i.test(t)) return C.relief;
    if (k && C[k]) return C[k];
    if (a && a.auSol && C.hors) return C.hors;
    return C.defaut || 'Tout le monde est sain et sauf. Reprenez depuis le début, calmement\u00a0: la deuxième fois, on sait ce qui arrive.';
  }

  GG.sim.urgences = {
    MISSIONS: MISSIONS, CHAPITRES: CHAPITRES, VOIX: VOIX, GRADES: GRADES, PERF: PERF, PANNES: PANNES, METEOS: METEOS, HEURES: HEURES, POSITIONS: POSITIONS, SENS: SENS, PISTES: PISTES, EAUX: EAUX, SENSATIONS: SENSATIONS, MAISON: MAISON, RELIEF: RELIEF, BORNES: BORNES,
    tirage: tirage, duJour: duJour, cleDuJour: cleDuJour, faisable: faisable, combien: combien, sensationsDe: sensationsDe, suivre: suivre, juge: juge, note: note, grade: grade,
    carnet: { vide: carnetVide, lire: carnetLire, ajoute: carnetAjoute, resume: carnetResume }, conseilEchec: conseilEchec
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.urgences;
})(typeof self !== 'undefined' ? self : globalThis);
