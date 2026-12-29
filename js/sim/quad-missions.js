/*
 * GGgames — Crampons (quads et buggys) : les missions (pur calcul, sans DOM ni WebGL, jouées dans Node par un conducteur simulé). Cahier : docs/JEU-QUAD.md, § 8.
 *
 *   GG.sim.quadMissions.DEFS[id]           la fiche d'une mission : tracé, passages, règles (§ 1) ; mêmes identifiants que js/games/quad.js
 *   GG.sim.quadMissions.sol(id | {libre}) → {degage, bourbiers, humidite, gras} | null      à joindre aux options de quadSol.creer : la vase à creuser, le passage à débarrasser de ses pierres
 *   M = GG.sim.quadMissions.creer(id | {libre:{jeu, parcours, depart, vehicule…}}, S, {vehicule, couleur, ms, aide})      null si la mission n'est pas de cette carte ;
 *                                          aide : 'assiste' (sans rien dire), 'normal' ou 'realiste', celle du joueur ; ses rivaux roulent avec la même. couleur : la sienne, qu'aucun d'eux ne porte
 *                                          sortie libre sans parcours : une balade, sans étape ni but ; ms : temps par image pour le sol des autres véhicules
 *
 *   Dans l'ordre, à chaque image :  quadPhysique.aider → quadPhysique.pas → M.conduire(dt, v) → M.maj(v, joueur, dt).  Rien pendant l'exposé ni en pause.
 *
 *   M.depart {x, z, cap, mode, gamme}      où poser la machine, et comment la régler ('2rm' | '4rm', 'H' | 'L') : le joueur change ensuite ce qu'il veut
 *   M.charge {genre 'foin'|'eau'|'colis', kg, n, plein, sante 0..1, penche {x, z}, tombees [{x, z, cap}]} | null
 *                                          kg : à donner à quadPhysique.creer (charge) ; eau : n litres sur « plein », la surface penchée (tangentes) ; foin : n bottes
 *   M.etat 'encours' | 'gagne' | 'perdu'   M.cause : une phrase si c'est perdu       M.maj rend l'état
 *   M.etapes [{texte}], M.etape            l'étape en cours ; son texte est aussi dit par M.message
 *   M.objectifs [{texte, tenu: true | false | null}]                                 trois ; null : rien n'est encore joué
 *   M.portes, M.zones                      les passages, dans l'ordre : {genre 'porte'|'zone'|'arret', x, y, z, cap, largeur, rayon, duree, n, etat 'avenir' |
 *                                          'prochaine' | 'passee' | 'touchee' | 'manquee', a {x, y, z}, b {x, y, z}} ; a, b : pieds des fanions gauche et droit
 *                                          zone : un cercle à traverser ; arret : un cercle où s'immobiliser « duree » secondes
 *   M.passages, M.passage                  les deux mêlés, et le rang du prochain ; tableau fixe, objets fixes : on peut y accrocher un modèle
 *   M.cible {x, y, z, genre, distance} | null      où aller maintenant ; genre : celui du passage, ou 'vehicule'
 *   M.message() → {texte, ton 'etape'|'bien'|'info'|'attention'|'compte', duree (s)} | null      une seule phrase en attente, prise une seule fois. Ce qui vient d'arriver
 *                                          (une porte manquée, un choc) passe devant ; ce qu'il faut faire ensuite attend que l'on ait lu (deux à trois secondes) ; un mot du
 *                                          pays (notes) ne se dit que s'il reste de la place. La même ne revient pas avant sept secondes.  M.message(texte, ton, duree) en pose une.
 *   M.reprise {x, z, cap, vitesse, mode, gamme, s}      le dernier passage ;  M.reprendre(v) y repose la machine (câble lâché) : au milieu du fondu. Cela compte comme un recul,
 *                                          et coûte une faute en trial ; rien de plus juste après une chute. « Repartir », qui repose sur place, compte de même : M.maj le voit
 *   M.emporter() → un objet à garder, ou null (rien de passé encore, ou d'autres machines sur le parcours) ;  M.retrouver(objet) dans une mission neuve, puis reprendre(v) :
 *                                          pour une image perdue en route. Que des nombres et des mots : il supporte JSON
 *   M.temps, M.penalites                   secondes ; le temps court dès que l'on touche aux gaz, ou au bout de M.compte (secondes avant le départ, course)
 *   M.or, M.argent                         le temps d'or, celui du moniteur : ce que met un bon conducteur qui connaît le tracé et s'applique, plus huit pour cent (0 là où le temps
 *                                          ne compte pas ; il faut aussi le premier objectif et toutes les portes) ; l'étoile de temps (1,30 fois le temps du conducteur simulé ;
 *                                          1,15 sur les spéciales) ; 0 : pas encore mesuré
 *   M.ancres [{x, y, z}] | null            des points d'ancrage pour le treuil, en plus des arbres
 *   M.sansSecours                          vrai là où l'on ne sort qu'au câble : « Repartir » n'y dépanne pas, il ramène au dernier passage
 *   M.avance, M.ligne                      mètres faits sur le tracé ; le tracé {n, long, x[], z[], cap[]} (un point par mètre), utile à la carte
 *   M.fait                                 les mêmes, mais vraiment roulés : qui a coupé n'a pas avancé, ni pour les portes, ni pour la place en course
 *   M.n                                    ce qui est compté : chocs, chutes, ventre, reculs, arrets, cales, eau (arrêts dans l'eau), hors, manquees, patine (s), fond (s), frein (s, en roulant), vmax…
 *   M.autre                                la machine à dépanner {nom, id, couleur, x, z, cap, v} | null       M.autres : elle et les rivaux
 *   M.adversaires [{nom, id, couleur, v, arrive (s)}], M.place                       trois vrais conducteurs : la même physique, en détail léger. Ils partent devant ;
 *                                          celui que l'on suit de près une seconde se range à droite et lève le pied : c'est la règle des rallyes-raids
 *   M.placer()                             crée leurs machines (a.v) et leur bout de sol : derrière le rideau ;  M.conduire(dt, v) les fait vivre.
 *                                          a.v est un véhicule comme un autre : à dessiner, à faire entendre ; a.v.treuil porte le câble du dépannage
 *   M.abandonner(cause)                    perdu, et pourquoi            M.resultat(quitte) → res (§ 8.1), plus « cause », « moniteur » (le temps d'or est battu) et stats.chutes
 *   M.detruire()                           rend au sol ses rondins et ses pierres, et la place des autres véhicules
 *
 *   Et les outils : ligne(S, points), conducteur(S, L, machine, options), allures, chargement(fiche), versMur(S, x, z, r) → distance (99 : rien), argent(id), texteBut(id, but) ;
 *   tenir(v, joueur) : pour qui conduit par programme, juste avant quadPhysique.aider ; à l'arrêt, un frein tenu y reste un frein au lieu de passer la marche arrière
 *
 * Idées directrices
 * -----------------
 * Une mission ne dit que l'essentiel : quelques points sur les vrais chemins, des étapes, des buts. Le tracé est cherché sur le réseau des pistes, les portes
 * sont posées là où leurs piquets tiennent, les reprises là où la machine tient. Si le relief ou un chemin bouge d'un mètre, tout suit ; un essai refait tout
 * (node tests/outils/pilote-quad.js recaler).
 *
 * Rien n'est décidé d'avance : pas de pente où l'on glisserait « exprès », pas de rival attaché au joueur (dépassé, il s'accroche, mais jamais au-delà de ce qu'il
 * sait faire, et sans rien gagner sur la physique). Ce qui rate en deux roues motrices rate parce que la
 * physique le dit ; ce qui passe bloqué passe de même. Une faute se compte sans interrompre : on n'est jamais renvoyé au départ.
 *
 * Et rien ne se gagne à côté : une porte ne se laisse derrière soi qu'après avoir roulé vingt mètres de plus que là où elle est, deux de suite au plus, jamais en trial ni à la
 * porte d'un gué ; là où le temps compte elle coûte dix secondes, quinze dans une chicane, plus que ce que l'on gagne à l'éviter. Se faire reposer se compte. Arriver les mains vides
 * n'est pas livrer.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, G = 9.81;
  var sin = Math.sin, cos = Math.cos, atan = Math.atan, atan2 = Math.atan2, sqrt = Math.sqrt, abs = Math.abs, max = Math.max, min = Math.min, floor = Math.floor, ceil = Math.ceil, exp = Math.exp, pow = Math.pow;
  var ACCROCHE = 12, PRES = 5;                                               /* m : un point à moins de 12 m d’une piste est dessus ; deux pistes à moins de 5 m se rejoignent */

  /* ================================================================== 1. les missions */

  /*
   * Les lieux sont donnés en mètres depuis le coin nord-ouest de la carte (vers l’est, vers le sud), comme dans js/games/quad.js.
   *   ligne     [x, z] : on y va par les pistes ; 'x,z x,z …' : hors piste, en courbe douce d’un point à l’autre
   *   etapes    {t: ce que l’on dit, sinon: {si(M), t} : ce que l’on dit à la place, pts: [passages], attend: ce qu’il faut avoir fait pour continuer,
   *             conseils: [{t, d, si(M, v, j, S)}] : ce que souffle le moniteur quand « si » dure depuis d secondes}
   *             passage : {p: [x, z] sur la ligne, ou s (m ; négatif : depuis l’arrivée), g: 'porte' | 'zone' | 'arret' | 'semis' (des portes tous les « pas » mètres)
   *             | 'chicane' (n portes tous les « pas » mètres, à « e » mètres à droite puis à gauche de la ligne), e: à tant de mètres à droite de la ligne,
   *             loin: à chercher plus loin que ces mètres-là, quand la ligne passe deux fois au même endroit,
   *             l: largeur, r: rayon, d: durée d’arrêt, dit: phrase au passage, rep: [x, z, cap] pour une reprise ailleurs qu’ici, oblige: true, on n’ira pas plus loin sans elle}
   *   buts      les deuxième et troisième étoiles : {t, temps | max: [compteur, n] | min: [compteur, n] | test(M, fin), des: compté à partir de cette étape,
   *             jusqu: acquis en arrivant à celle-ci}      temps: true, l’étoile de temps (1,3 fois le temps du conducteur simulé, 1,15 sur les spéciales ; le texte s’écrit tout
   *             seul, ou « % » dans t le reçoit) ; minute : ce que l’on dit une minute avant qu’elle ne se perde
   *   notes     [{s (m), t, ton}] : ce que dirait quelqu’un du pays en passant là ; jamais plus d’une minute sans rien
   *   objets    ce que l’on ajoute au terrain, le long de la ligne : {genre, ou forme : le nom d’une roche, s, e (m à droite), cap, a, b, c, nature} ;
   *             une bosse à sauter : {genre: 'table', s, a, b, c, plat, nature}
   *   pont      true : la ligne passe sur les ponts (portes et objets se posent sur leur tablier) ; sinon, dessous
   *   genre     'ecole' | 'franchir' | 'randonnee' | 'chrono' | 'course' | 'secours' | 'trial' ; en trial, un arrêt, un recul, un piquet, une reprise coûtent chacun « faute » secondes
   *   ciel, mode, gamme     le ciel du jour (celui du menu ; 'beau' si rien n’est dit), et les réglages au départ
   *   seul      true : en assisté, la machine n’engage pas ses ponts d’elle-même (la leçon les apprend)
   *   faute     secondes par faute         couloir   on ne s’écarte pas de la ligne de plus de tant de mètres
   *   manque    une porte manquée coûte deux fautes, trois dans une chicane, et l’on continue          saute     elle est seulement comptée ; sans l’un ni l’autre, on revient la prendre
   *   pierres   true : une roue montée sur un objet de la fiche compte comme un choc          ancres    [{s, e, dy}] : des points d’ancrage le long de la ligne
   *   sansSecours   n : jusqu’à la n-ième étape, « Repartir » ne remplace pas le treuil
   *   compte    secondes avant le départ (course)        rivaux    [{nom, id, couleur, s, e : où ils partent, niveau, allant : comme ci-dessous,
   *             fond : l’allant dont il est capable, et qu’il prend une fois dépassé}]
   *   autre     la machine que l’on dépanne          charge    ce que l’on porte (§ 4)          sol       ce que le terrain doit savoir avant de naître
   *   pour le conducteur simulé seulement (sans effet sur le joueur) : allure (m/s au plus), niveau (0 promeneur … 1 pilote), allant (part de l’allure permise
   *             qu’il s’autorise), doux (m/s² au plus : charge ou remorque), conduite [{s, v, m, t, e}] (à partir de là, l’allure, le mode, la gamme, l’écart à droite), vif {allure :
   *             fois celle-ci, niveau, allant} : le même, quand il s’applique, pour le temps d’or (1,4 fois l’allure et le niveau 0,7 si rien n’est dit)
   */
  var DEFS = {}, TEMPS = {}, ORS = {};
  /* TEMPS : ce que met le conducteur simulé (s) ; ORS : les temps d’or, ce que met le même quand il s’applique (« vif »), plus huit pour cent, et toujours moins que TEMPS, spéciales à part. Écrits par : node tests/outils/pilote-quad.js recaler */
  TEMPS = {
    'premiers-tours': 56.8, 'quatre-roues': 21.9, 'gamme-courte': 52.7, 'ponts-croises': 44.5, treuil: 25.8, lapiaz: 71.1, escalier: 101.6,
    'pierrier-rouge': 114.2, gue: 120.5, bourbier: 28.5, 'tour-plateau': 319.2, balcon: 157.2, remontee: 240, 'nuit-monges': 126.2,
    'speciale-barnabe': 169.5, 'speciale-esterel': 180.6, 'speciale-esteron': 128.8, rivaux: 240.1, depannage: 157.1, berger: 70.2, citerne: 230.8,
    colis: 168.6, 'trial-1': 70.2, 'trial-2': 58.5, 'trial-3': 66.9, 'trial-4': 56.5, 'trial-5': 121.2
  };
  ORS = {
    treuil: 24.4, balcon: 150.4, remontee: 157.9, 'speciale-barnabe': 181.4, 'speciale-esterel': 195.1, 'speciale-esteron': 118.2, depannage: 150.4,
    citerne: 229.2, colis: 165.5, 'trial-1': 54.9, 'trial-2': 48.9, 'trial-3': 54.7, 'trial-4': 44.4, 'trial-5': 95.9
  };
  /* FIN DES TEMPS */
  function def(id, d) { d.id = id; DEFS[id] = d; }

  /* des gaz, et rien n’avance : le moment où l’on comprend */
  function patine(v) { var w = v.roues, i, f = 0; for (i = 0; i < 4; i++) if (w[i].contact && w[i].patine > f) f = w[i].patine; return f; }
  function essaye(M, v, j, duree) { if ((j.gaz > 0.25 || patine(v) > 0.3) && abs(v.vitesse) < 0.6) M.n.essai += M.dt; return M.n.essai > duree; }
  /* des gaz, on ne gagne plus un pas depuis « duree » secondes, et une roue, en l’air ou presque, tourne seule quand sa voisine d’essieu ne bouge pas : c’est elle qui prend toute la force */
  function enLair(M, v, j, duree) {
    var n = M.n, w = v.roues, i;
    n.leve = max(0, n.leve - M.dt); for (i = 0; i < 4; i += 2) if (!w[i].contact || !w[i + 1].contact || abs(w[i].patine - w[i + 1].patine) > 0.4) n.leve = 1;
    if (M.avance > n.loin + 0.4) { n.loin = M.avance; n.essai = 0; } else if (j.gaz > 0.25) n.essai += M.dt;
    return n.essai > duree && n.leve > 0.4;
  }
  /* planté pour de bon, dans une côte : des gaz, et l’on n’avance pas. Si les pneus ne tournent pas, il en faut plus ; s’ils tournent dans le vide, il en faut moins */
  function planteEnCote(M, v, j) { return j.gaz > 0.25 && abs(v.vitesse) < 0.5; }
  var PLUS = function (t) { return { t: t, d: 2, si: function (M, v, j) { return planteEnCote(M, v, j) && patine(v) < 0.4; } }; }, MOINS = { t: 'Moins de gaz\u00a0: laissez les pneus mordre', d: 2, si: function (M, v, j) { return planteEnCote(M, v, j) && patine(v) >= 0.4; } };

  /* planté dans les pierres : d’abord le réglage qui manque, puis le geste */
  var COINCE = [
    { t: 'Arrêtez-vous, et passez en courte\u00a0: touchez H', d: 2, si: function (M, v, j) { return planteEnCote(M, v, j) && v.boite.gamme === 'H'; } },
    { t: 'Bloquez tout\u00a0: les quatre roues tireront ensemble', d: 2, si: function (M, v, j) { return planteEnCote(M, v, j) && j.mode !== 'bloque' && v.transmission.mode !== 'bloque'; } }, MOINS
  ];

  /* à combien de mètres, roues avant, du bourbier que l’on a devant soi (0 : au moins un essieu dedans : on y reste aussi par les seules roues arrière) */
  function vase(M, v, S) {
    var l = M.def.sol.bourbiers, i, dx, dz, u, d = 99, c = v.cap * RAD;
    for (i = 0; i < l.length; i++) { dx = S.x0 + l[i].x - v.x; dz = S.z0 + l[i].z - v.z; u = dx * sin(c) - dz * cos(c); if (abs(dx * cos(c) + dz * sin(c)) < l[i].r + 1 && u > -l[i].L / 2 - 1.2) d = min(d, max(0, u - l[i].L / 2 - 1.2)); }
    return d;
  }
  var VASE = [
    { t: 'Ouvrez les gaz avant la vase, et gardez-les', d: 0.3, si: function (M, v, j, S) { var d = vase(M, v, S); return d > 0 && d < 1.2 * v.vitesse && v.vitesse > 0.5 && j.gaz < 0.45 - 0.06 * v.vitesse; } },      /* dans la seconde qui précède. Mesuré : moins on arrive vite, plus il en faut, quatre dixièmes au pas, trois à dix à l’heure, un à vingt ; en dessous, on s’y plante */
    { t: 'Passez en 4RM\u00a0: l’avant tirera aussi', d: 0.8, si: function (M, v, j, S) { return j.mode === '2rm' && v.transmission.mode === '2rm' && vase(M, v, S) < 0.1 && planteEnCote(M, v, j); } },
    { t: 'Tous les gaz, et gardez-les\u00a0: les crampons travaillent', d: 0.8, si: function (M, v, j, S) { return !(M.n.vase > 6) && !v.treuil && vase(M, v, S) < 0.1 && abs(v.vitesse) < 0.5; } },
    { t: 'Planté\u00a0: touchez Treuil, le câble ira au bloc devant vous', d: 0.2, si: function (M, v, j, S) { var y = vase(M, v, S) < 0.1 && planteEnCote(M, v, j); M.n.vase = y ? (M.n.vase || 0) + M.dt : 0; return M.n.vase > 6; } }
  ];

  /* ---------------------------------------------------------------- l’école */

  def('premiers-tours', {
    carte: 'barnabe', vehicule: 'grillon', genre: 'ecole', saute: true, discret: true, allure: 7.5,
    ligne: ['1401,1224.3 1409,1224.2 1418,1224 1424.5,1226.3 1431,1231 1441,1241 1450,1251 1455,1263 1454,1276 1447,1286 1437,1291 1429,1297.5 1427,1307 1430,1318 1435.5,1328 1438.5,1339 1441.2,1348.5 1443.9,1354.8 1446,1359.3 1446.8,1363 1446,1367.5 1446.4,1372 1447.6,1377 1448.8,1382 1448,1388 1446,1394 1444.3,1399', [1447, 1463]],
    etapes: [
      { t: 'Un filet de gaz, jusqu’à la première porte', pts: [{ p: [1418.5, 1224.2], l: 5 }] },
      { t: 'Virage à droite\u00a0: regardez déjà la porte suivante', pts: [{ p: [1441, 1241], l: 5 }, { p: [1455, 1263], l: 5 }, { p: [1447, 1286], l: 5 }] },
      { t: 'À gauche, maintenant, en rendant un peu les gaz', pts: [{ p: [1427, 1307], l: 5 }, { p: [1435.5, 1328], l: 5 }] },
      { t: 'Entre les pins\u00a0: visez la porte, jamais l’arbre', pts: [{ p: [1444.2, 1355.4], l: 3.6 }, { p: [1446.4, 1372], l: 3.6 }, { p: [1448.4, 1386.5], l: 3.8 }] },
      { t: 'La piste, jusqu’à la ferme des Crotes', pts: [{ p: [1447.5, 1411] }, { p: [1450, 1430] }] },
      { t: 'Relâchez, freinez\u00a0: on s’arrête devant la ferme', pts: [{ s: -4, g: 'arret', r: 5, d: 0.6 }] },
      { t: 'Reculez un peu\u00a0: lâchez le frein, puis tenez-le', attend: function (M, v) { if (v.vitesse < -0.2) M.n.marche = (M.n.marche || 0) - v.vitesse * M.dt; return M.n.marche > 2.5; } }
    ],
    buts: [{ t: 'Passer toutes les portes', max: ['manquees', 0] }, { t: 'Ne rien heurter', max: ['chocs', 0] }]
  });

  /* arrêté au milieu d’une côte de 16° sur l’herbe grasse et détrempée : les quatre roues repartent toujours ; les deux de l’arrière patinent sur place, à tous les niveaux d’aide. Avec sept à onze mètres d’élan,
     elles passent en patinant : toujours en « Assisté », souvent en « Normal », jamais en « Réaliste » */
  def('quatre-roues', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'ecole', saute: true, ciel: 'humide', mode: '2rm', seul: true, allure: 5, sol: { humidite: 0.72, gras: 1 },
    ligne: ['1698,1861.6 1702,1861.4 1706,1861 1712,1860.5 1720,1860.2 1728,1860 1736,1859.5 1744,1858 1752,1860 1760,1866'],
    etapes: [
      { t: 'Montez, puis arrêtez-vous entre les fanions jaunes', pts: [{ s: 19.5, g: 'arret', r: 3.5, d: 0.5 }], conseils: [{ t: MOINS.t, d: 1.5, si: function (M, v, j) { return j.gaz > 0.4 && patine(v) > 0.4 && v.vitesse < 1.2; } }, { t: 'Reculez jusqu’en bas, et reprenez avec de l’élan', d: 2, si: planteEnCote }] },
      { t: 'Et maintenant, repartez', attend: function (M, v, j) { return j.mode !== '2rm' || essaye(M, v, j, 1.4) || M.avance > 33; } },
      { t: 'Ça patine\u00a0: touchez 2RM, l’avant tirera aussi', sinon: { t: 'Passé à l’élan\u00a0! Touchez 2RM\u00a0: l’avant tirera aussi', si: function (M) { return M.avance > 33; } }, attend: function (M, v, j) { return j.mode !== '2rm'; }, conseils: [{ t: 'Elle monte en patinant\u00a0: touchez 2RM, l’avant tirera', d: 0.2, si: function (M) { return M.avance > 33; } }] },
      { t: 'Gardez les gaz\u00a0: les quatre roues tirent', pts: [{ p: [1746, 1858.3], l: 5 }], conseils: [PLUS('Plus de gaz\u00a0: les quatre roues accrochent'), MOINS] },
      { t: 'Voilà le plateau\u00a0: roulez jusqu’à la dernière porte', pts: [{ s: -2, l: 5 }] }
    ],
    buts: [{ t: 'Repartir du premier coup', max: ['reculs', 0], des: 3, jusqu: 4 }, { t: 'Patiner moins de quinze secondes', max: ['patine', 15] }]
  });

  /* on descend l’adrech, de dix à vingt degrés avec deux ressauts à trente, on remonte l’ubac, en face, à dix-huit : sans rien toucher, la longue arrive en bas à 20 km/h, la courte à 9 ; et, d’un filet de gaz (un quart), la courte grimpe, la longue ne repart pas */
  def('gamme-courte', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'ecole', seul: true, allure: 4,
    ligne: ['1548,1427 1546.6,1433 1545.2,1439 1544.3,1445 1543.8,1451 1543.2,1457 1542.5,1463 1541.8,1469 1541.2,1475 1540.2,1480.5 1538.4,1485.5 1537.9,1490.5 1538.2,1495.5 1539.4,1500.5 1541.6,1505.5 1544.6,1510 1548.4,1513.6'],
    etapes: [
      { t: 'En longue, descendez, et arrêtez-vous aux fanions jaunes', pts: [{ p: [1544.6, 1442.5], g: 'arret', r: 4, d: 0.3 }] },
      { t: 'À l’arrêt, touchez H\u00a0: passez en courte', attend: function (M, v) { return v.boite.gamme === 'L'; } },
      { t: 'Ni gaz, ni frein\u00a0: le moteur retient la machine', pts: [{ p: [1543.4, 1455], l: 4 }], conseils: [{ t: 'Passez en 4RM\u00a0: l’avant retient aussi', d: 1, si: function (M, v, j) { return j.mode === '2rm' && v.vitesse > 2; } }, { t: 'Trop retenue\u00a0? Un filet de gaz, et elle descend', d: 3, si: function (M, v) { return v.vitesse < 0.35; } }] },
      { t: 'Ça plonge\u00a0: bien en face, et ne touchez à rien', pts: [{ p: [1542.3, 1465], l: 4 }, { p: [1541, 1476.5], l: 4 }] },
      { t: 'Au fond, arrêtez-vous entre les pins', pts: [{ p: [1538.2, 1487], g: 'arret', r: 3.6, d: 0.4 }] },
      { t: 'L’ubac, en face\u00a0: un filet de gaz, et sans élan', pts: [{ p: [1538.7, 1498], l: 4, v: 1.5 }, { s: -2, l: 4 }], conseils: [{ t: 'En longue, un filet ne suffit pas\u00a0: passez en courte', d: 2, si: function (M, v, j) { return planteEnCote(M, v, j) && v.boite.gamme === 'H'; } }, PLUS('Un peu plus de gaz\u00a0: elle va mordre'), MOINS] }
    ],
    buts: [{ t: 'Descendre sans toucher au frein', max: ['frein', 1], des: 2, jusqu: 4 }, { t: 'Rester sous 11\u00a0km/h dans la descente', max: ['vmax', 11], des: 2, jusqu: 4 }]
  });

  /*
   * Une croupe d’herbe détrempée, à dix ou douze degrés, et des bosses en quinconce, à l’empattement du buggy : à chaque bout, une roue quitte le sol. Différentiels ouverts, toute la
   * force s’en va par là, et l’on reste pris ; bloqué, les deux roues posées tirent, et l’on passe au pas. Il faut deux différentiels ouverts pour l’apprendre : le Sanglier a un pont
   * arrière rigide, qui pousse toujours. Lancé, on traverserait d’un rebond à l’autre, sans rien apprendre : on s’arrête donc dans le premier creux, et c’est de là que l’on essaie de
   * repartir. En « Réaliste », les roues lancées à fond dans le vide finissent parfois par l’en arracher : la seconde série est là pour comparer.
   */
  def('ponts-croises', {
    carte: 'barnabe', vehicule: 'tarasque', genre: 'ecole', ciel: 'humide', gamme: 'L', seul: true, allure: 3, sol: { gras: 1 },
    ligne: ['421,1284 418.5,1272 415.5,1260 413.5,1248 413,1236 412.5,1224'],
    objets: (function () { var l = [], i; for (i = 0; i < 10; i++) l.push({ genre: 'table', s: 13 + 2.29 * i + (i > 6 ? 5.5 : 0), e: i & 1 ? 0.75 : -0.75, a: 1.3, b: i < 2 ? 0.44 : i < 4 ? 0.5 : 0.4, c: 1.2, plat: 1, nature: 6 }); return l; })(),
    etapes: [
      { t: 'Montez au pas, jusqu’au pied des bosses', pts: [{ s: 10, l: 4 }] },
      { t: 'Dans les bosses, arrêtez-vous entre les fanions jaunes', pts: [{ s: 13, g: 'arret', r: 2, d: 0.5 }], conseils: [
        { t: 'Elle ne recule plus\u00a0: touchez 4RM, et bloquez', d: 1.5, si: function (M, v, j) { return v.boite.rapport === 'R' && max(j.gaz, j.freins) > 0.3 && abs(v.vitesse) < 0.3 && j.mode !== 'bloque'; } },
        { t: 'Trop loin\u00a0: reculez jusqu’aux fanions jaunes', d: 1, si: function (M) { return M.avance > 14 && !!M.cible && M.cible.distance > 2.6; } }
      ] },
      { t: 'Et maintenant, repartez', attend: function (M, v, j) { M.n.force = M.avance > 29 ? 1 : 0; return j.mode === 'bloque' || M.n.force || enLair(M, v, j, 1.8) || M.n.essai > 4; } },
      { t: 'La roue en l’air tourne à vide\u00a0: touchez 4RM, et bloquez', sinon: { t: 'Passé en force\u00a0! Touchez 4RM, bloquez, et comparez', si: function (M) { return M.n.force; } }, attend: function (M, v, j) { return j.mode === 'bloque'; }, conseils: [
        { t: 'Reculez dans les bosses, bloquez, et comparez', d: 1, si: function (M) { return M.avance > 42; } },
        { t: 'Passé en force\u00a0! Touchez 4RM, bloquez, et comparez', d: 0.2, si: function (M) { return M.avance > 29; } }
      ] },
      { t: 'Un filet de gaz, et elle passe', pts: [{ s: 43, l: 4 }], conseils: [
        { t: 'Reculez dans les bosses, et repassez bloqué', d: 1, si: function (M) { return !!(M.n.trop = M.avance > (M.n.trop ? 42 : 44.5)); } }, COINCE[0], COINCE[1], PLUS('Un peu plus de gaz\u00a0: les quatre roues poussent'),
        { t: 'Reculez un peu, et reprenez avec de l’élan', d: 2.5, si: planteEnCote }
      ] },
      { t: 'Débloquez\u00a0: la direction redevient légère', attend: function (M, v, j) { return j.mode !== 'bloque'; }, pts: [{ s: -2, l: 4 }] }
    ],
    buts: [{ t: 'Rester sous 15\u00a0km/h dans les bosses', max: ['vmax', 15], des: 1, jusqu: 5 }, { t: 'Reculer une fois au plus', max: ['reculs', 1], des: 4, jusqu: 5 }]
  });

  /*
   * On commence planté au milieu de la vase, et rien n’en sort sans câble : ni la marche arrière, ni le balancement, ni les gaz. Sauf en « Réaliste », en 4RM ou bloqué, le pouce tout en haut : elle s’en
   * arrache deux fois sur trois, en cinq secondes ou en plus d’une minute. On le dit, et la leçon continue : on ne renvoie pas dans la vase celui qui en est sorti. S’il y retombe, ou s’il a lâché
   * le câble, il est planté comme au début : on lui redit de toucher Treuil.
   */
  def('treuil', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'ecole', ciel: 'humide', allure: 6, depart: [1882.8, 1171.1, 146],
    sol: { bourbiers: [{ x: 1881.5, z: 1169.1, r: 2.6, L: 9.6, cap: 146, fond: 0.6 }] },
    sansSecours: 3,
    ligne: [[1870, 1152], [1927, 1236]],
    objets: [{ genre: 'rampe', p: [1883.9, 1172.7], cap: 146, a: 2.6, b: 0.42, c: 2.2, nature: 6, dy: -0.38, noye: true }],      /* sous la vase, à la sortie, et l’on ne la voit pas : les deux côtés remontent ensemble */
    etapes: [
      { t: 'Vous voilà planté. Essayez d’en sortir aux gaz', attend: function (M, v, j) { return !!v.treuil || essaye(M, v, j, 2.2); } },
      { t: 'Touchez Treuil\u00a0: le câble va à l’arbre devant vous', attend: function (M, v) { M.n.force = !v.treuil && M.avance > 25 ? 1 : 0; return !!v.treuil || !!M.n.force; } },
      { t: 'Tenez ce bouton\u00a0: le treuil enroule et vous tire de là', sinon: { t: 'Elle s’arrache sans le treuil\u00a0: passez la porte', si: function (M) { return M.n.force; } }, pts: [{ p: [1885, 1174.3], l: 4.4 }], conseils: [
        { t: 'Au sec\u00a0: revenez à la porte, câble décroché', d: 1, si: function (M) { return M.avance > 29 && !M.n.force; } },
        { t: 'Tenez ce bouton\u00a0: le treuil enroule et vous tire de là', d: 0.2, si: function (M, v) { if (v.treuil) M.n.force = 0; return !!v.treuil; } },
        { t: 'Planté\u00a0: touchez Treuil, il vous tirera de là', d: 1.5, si: function (M, v, j) { return !v.treuil && abs(v.vitesse) < 0.5 && (M.avance < 25 || j.gaz > 0.25); } }
      ] },
      { t: 'Au sec. Un toucher bref, et le câble se décroche', sinon: { t: 'Sorti en force\u00a0! Plus profond, il faudra le treuil', si: function (M) { return M.n.force; } }, attend: function (M, v, j, S, t) { return !v.treuil && !(M.n.force && t < 3); } },
      { t: 'La piste vous attend, jusqu’à la rivière', pts: [{ g: 'semis', pas: 38 }, { s: -2, l: 4 }] }
    ],
    buts: [{ t: 'Sortir sans gaz à fond', max: ['fond', 1.5], des: 2, jusqu: 4 }, { temps: true }]
  });

  /* ---------------------------------------------------------------- franchissement */

  /*
   * On monte par le sud, de dalle en dalle ; en haut, vingt mètres de calcaire fendu : au milieu, des lames un peu plus hautes que la garde au sol (29 cm), que l’on passe au pas, en courte et
   * tout bloqué, une roue après l’autre ; de part et d’autre, de plus hautes. En longue et en deux roues motrices, on y recule dix fois. Lancé, on passe en sautant de l’une à l’autre : cela ne
   * s’empêche pas, mais on y laisse l’étoile de l’allure, et le plus souvent celle des reculs avec.
   */
  def('lapiaz', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'franchir', gamme: 'L', mode: 'bloque', allure: 1.6,
    ligne: ['747,1592 747,1588 747,1584 749,1580 750.5,1576 751.7,1572 753.3,1568 754,1564 754.3,1560 755.2,1556 757,1552 759,1548 761,1544 762.6,1540 763.4,1536 763.4,1532 762.8,1528.5 761.2,1525.6 758.4,1522.8 753,1521.4 748,1519 742.6,1518 737.5,1515.6 732.5,1513.8'],
    objets: (function () {
      var l = [], i, k, h = [0, 7, 3, 9, 1, 6, 8, 2, 5, 4];      /* de quoi ne jamais répéter la même pierre */
      for (i = 0; i < 12; i++) for (k = -1; k < 2; k++) l.push({ forme: (i + k) & 1 ? 'lames-a' : 'lames-b', s: 69.7 + 1.7 * i + 0.1 * (h[(i + 3) % 10] - 4) * k, e: 2.45 * k, cap: (h[(i * 3 + k + 1) % 10] - 4.5) * 3 + (h[(i + k + 1) % 10] & 1 ? 180 : 0), a: 2.5, b: (k ? 0.45 + 0.008 * h[(i + 5) % 10] : 0.40 + 0.005 * h[i % 10]) * (k && (i < 2 || i > 9) ? i > 10 ? 0.45 : 0.65 : 1), c: 1.65, nature: 0, dy: k ? -0.03 : -0.05 });
      return l;
    })(),
    conduite: [{ s: 0, m: 'bloque', t: 'L' }],
    etapes: [
      { t: 'Montez par les dalles, une roue après l’autre', pts: [{ s: 14, l: 4 }, { s: 31, l: 4 }, { s: 47, l: 4 }], conseils: COINCE },
      { t: 'Les lames\u00a0: roues sur leur tranche, jamais entre deux', pts: [{ s: 67.7, l: 3.6 }, { s: 77.7, l: 3 }, { s: 85.7, l: 3 }, { s: 95.2, l: 3.6 }], conseils: COINCE },
      { t: 'Arrêtez-vous au bout des dalles', pts: [{ s: -1.5, g: 'arret', r: 4, d: 0.8 }] }
    ],
    buts: [{ t: 'Au pas\u00a0: jamais plus de 12\u00a0km/h', max: ['vmax', 12] }, { t: 'Reculer une fois au plus', max: ['reculs', 1] }]
  });

  /* trente-cinq mètres de dénivelé en ligne droite, par-dessus deux pistes. Au-dessus de la seconde, un mètre de talus : tout droit, il se monte le plus souvent, mais on s’y retourne parfois ; il s’abaisse huit mètres à gauche, et c’est là qu’il faut lire le terrain */
  def('escalier', {
    carte: 'barnabe', vehicule: 'tarasque', genre: 'franchir', gamme: 'L', mode: 'bloque', allure: 1.75,
    ligne: ['2176,374 2166,370 2158,362 2154.5,352 2154,342 2154,334 2154.5,324 2155.5,314 2156.5,304 2156.5,294 2155.8,286 2154,281.5 2150.8,279 2148.3,276 2147.4,271 2147.8,264 2150,257.5 2153.8,251.5 2158.3,246 2162,239 2165,232'],
    conduite: [{ s: 0, m: 'bloque', t: 'L' }],
    etapes: [
      { t: 'La première volée\u00a0: bien en face, au pas', pts: [{ p: [2156, 356], l: 5 }, { p: [2154, 336], l: 5 }], conseils: COINCE },
      { t: 'La grande volée\u00a0: une marche après l’autre', pts: [{ p: [2155.5, 313], l: 5 }, { p: [2156, 289], l: 5 }], conseils: COINCE },
      { t: 'Le talus est raide ici\u00a0: passez à gauche, il est plus bas', pts: [{ p: [2147.5, 272], l: 4.5 }], conseils: COINCE },
      { t: 'Encore quelques bancs, et arrêtez-vous là-haut', pts: [{ p: [2153.8, 251.5], l: 5 }, { s: -2, g: 'arret', r: 4, d: 0.8 }], conseils: COINCE }
    ],
    buts: [{ t: 'Ne jamais dépasser 12\u00a0km/h', max: ['vmax', 12] }, { t: 'Reculer deux fois au plus', max: ['reculs', 2] }]
  });

  def('pierrier-rouge', {
    carte: 'esterel', vehicule: 'sanglier', genre: 'franchir', mode: '4rm', allure: 2, couloir: 4.5,
    ligne: [[1609, 1194], [1639, 1236], '1646,1237.5 1649,1238.5 1652,1240 1654.5,1242.5 1656,1245.5 1657.5,1247.5 1659.5,1249 1661.5,1250.5 1662.7,1252.5 1663.7,1254.5 1665.5,1256.5 1667.5,1258.3 1669.2,1260.3 1671.3,1261.3 1673.2,1260.6 1674.6,1258.8 1675.1,1256.6 1675.6,1254.4 1677.2,1252.6 1679.5,1252.3 1681.9,1253.8 1684,1256 1686,1257.3 1688,1258.4 1690,1258.4 1691.8,1257 1693.2,1255 1694.8,1253 1696.8,1251.3 1699,1250.2 1703,1250 1712,1250', [1735, 1254]],
    conduite: [{ s: 50, m: 'bloque', t: 'L', v: 1.5 }, { s: 85, v: 1.1 }, { s: 97, v: 1.4 }, { s: 103, v: 1.1 }, { s: 116, v: 1.4 }, { s: 122, v: 3 }],
    etapes: [
      { t: 'Suivez le sentier jusqu’à l’éboulis', pts: [{ p: [1622, 1224] }, { p: [1650, 1238], l: 4.5 }] },
      { t: 'En L et au pas, un peu en biais\u00a0: les pierres roulent', pts: [{ p: [1659.5, 1249], l: 4.5 }, { p: [1668.4, 1259.3], l: 4 }], conseils: COINCE },
      { t: 'Zigzaguez\u00a0: si ça penche trop, braquez vers le bas', pts: [{ p: [1678.6, 1252.4], l: 4 }, { p: [1689, 1258.5], l: 4 }, { p: [1698.5, 1250.4], l: 4.5 }], conseils: COINCE },
      { t: 'Reprenez le sentier', pts: [{ s: -4 }] }
    ],
    buts: [{ t: 'Rester dans le couloir', max: ['dors', 0] }, { t: 'Ne pas se retourner', max: ['chutes', 0] }]
  });

  def('gue', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'franchir', mode: '4rm', saute: true, allure: 4,
    notes: [{ s: 238, t: 'Au bout du banc, l’épingle\u00a0: large, et au pas' }],
    ligne: [[2330, 1742], [2370, 1787], [2436, 1803], [2447, 1868], [2471, 1917], [2484, 1870], [2460, 1824], '2457.5,1817 2453,1811.5 2448,1806 2443,1801 2432,1790 2421,1779 2412,1773.8 2405,1770.4'],
    etapes: [
      { t: 'D’abord le petit gué, pour sentir le courant', pts: [{ g: 'semis', pas: 45, l: 5 }, { p: [2424, 1800], l: 5, oblige: true }, { p: [2446, 1807], l: 5, oblige: true }] },
      { t: 'Faites le tour du banc de galets', pts: [{ g: 'semis', pas: 45 }, { p: [2461, 1826], l: 4.6 }] },
      { t: 'Le grand gué\u00a0: quatre roues, gaz constants', pts: [{ p: [2443, 1801], l: 5, oblige: true }, { p: [2421, 1779], l: 4.6, oblige: true }] },
      { t: 'Remontez au sec, sur le banc de galets', pts: [{ s: -2, l: 5 }] }
    ],
    buts: [{ t: 'Passer les gués sans s’arrêter', max: ['eau', 0] }, { t: 'Passer toutes les portes', max: ['manquees', 0] }]
  });

  /*
   * Ce qui passe la vase, ce sont des gaz francs : lancé, on traverse ; arrêté au milieu, gaz à fond, les crampons brassent et ressortent la machine en quelques secondes ; d’un filet de gaz, on s’y
   * plante, dans tous les modes, et l’étoile de l’arrêt est perdue. Il reste alors le câble : après chaque bourbier, un bloc au bord de la piste, à portée.
   */
  def('bourbier', {
    carte: 'esteron', vehicule: 'tarasque', genre: 'franchir', ciel: 'pluie', mode: '4rm', allure: 5,
    sol: { bourbiers: [{ x: 2064.8, z: 1821.6, r: 2.5, L: 5, cap: 33, fond: 0.30 }, { x: 2048.3, z: 1846.6, r: 2.5, L: 6, cap: 34, fond: 0.36 }, { x: 2028.3, z: 1875.3, r: 2.5, L: 7, cap: 37, fond: 0.42 }] },
    ligne: [[2085, 1797.6], [1997.3, 1918.3]],
    objets: [
      { forme: 'arrondie', s: 42.5, e: -3.4, cap: 25, a: 1.3, b: 0.95, c: 1.3, nature: 4, dy: -0.15 }, { forme: 'arrondie', s: 73, e: -3.5, cap: 200, a: 1.4, b: 0.9, c: 1.3, nature: 4, dy: -0.15 }, { forme: 'arrondie', s: 108.5, e: -3.4, cap: 110, a: 1.3, b: 1.0, c: 1.4, nature: 4, dy: -0.15 }
    ],
    ancres: [{ s: 42.5, e: -3.4, dy: 0.5 }, { s: 73, e: -3.5, dy: 0.5 }, { s: 108.5, e: -3.4, dy: 0.5 }],
    etapes: [
      { t: 'La pluie a noyé la piste\u00a0: trois bourbiers vous attendent', pts: [{ p: [2074.5, 1807], l: 4.6 }] },
      { t: 'Entrez lancé, bien droit, et gardez vos gaz', pts: [{ p: [2057, 1833.5], l: 4.6 }, { p: [2039, 1860], l: 4.6 }], conseils: VASE },
      { t: 'Le dernier est le plus long\u00a0: gardez vos gaz', pts: [{ p: [2019, 1888], l: 4.6 }], conseils: VASE },
      { t: 'Roulez jusqu’à la grève', pts: [{ s: -3 }] }
    ],
    buts: [{ t: 'Sans le treuil', max: ['treuil', 0] }, { t: 'Sans s’arrêter au milieu', max: ['arrets', 0] }]
  });

  /* ---------------------------------------------------------------- randonnées */

  def('tour-plateau', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'randonnee', mode: '2rm', saute: true, allure: 9,
    ligne: [[1547, 1200], [1236, 1060], [878, 894], [702, 1205], [539, 1544], [350, 1869], [445, 2092]],
    objets: [
      { forme: 'dalle', s: 432, e: -0.75, cap: 12, a: 2.0, b: 0.20, c: 1.7, nature: 0, dy: -0.04 }, { forme: 'dalle', s: 433.6, e: 0.8, cap: 188, a: 2.0, b: 0.22, c: 1.7, nature: 0, dy: -0.04 }, { forme: 'dalle', s: 436.4, e: -0.1, cap: 4, a: 2.6, b: 0.24, c: 1.6, nature: 0, dy: -0.04 },
      { genre: 'rondin', s: 1790, e: 0, cap: 9, a: 4.2, b: 0.13, dy: -0.03 }
    ],
    conduite: [{ s: 412, v: 2.2 }, { s: 440, v: 99 }, { s: 1772, v: 1.8 }, { s: 1794, v: 99 }],
    notes: [
      { s: 385, t: 'Des dalles en travers\u00a0: au pas, bien en face', ton: 'etape' }, { s: 725, t: 'Au carrefour, à gauche\u00a0: plein sud, le long du bord' }, { s: 1150, t: 'À droite, le Collet de Pary' },
      { s: 1330, t: 'Devant vous, le Serre de la Lune' }, { s: 1722, t: 'Un pin est tombé sur la piste\u00a0: bien en face, au pas', ton: 'etape' }, { s: 1985, t: 'Sur votre gauche, Pousseires' }
    ],
    etapes: [
      { t: 'Quittez le hameau par la piste d’Eynesi, vers l’ouest', pts: [{ g: 'semis', pas: 210 }, { p: [762, 1078], g: 'arret', r: 5, d: 1.5, dit: 'Toute la côte, de l’Estérel à Nice' }] },
      { t: 'Longez le bord du plateau, jusqu’au Serre de la Lune', pts: [{ g: 'semis', pas: 210 }, { p: [557, 1533], g: 'arret', r: 5, d: 1.5, dit: 'Plein sud, la mer' }] },
      { t: 'Descendez vers les bergeries de Pousseires', pts: [{ g: 'semis', pas: 210 }, { p: [304, 2000], g: 'arret', r: 5, d: 1.5, dit: 'Le bord du plateau\u00a0: ici, tout s’arrête' }] },
      { t: 'La dernière épingle, puis les prés du sud', pts: [{ g: 'semis', pas: 120 }, { s: -4, g: 'arret', r: 5, d: 1 }] }
    ],
    buts: [{ t: 'S’arrêter aux trois points de vue', min: ['vues', 3], jusqu: 3 }, { t: 'Arriver sans un choc', max: ['chocs', 0] }]
  });

  def('balcon', {
    carte: 'esterel', vehicule: 'grillon', genre: 'randonnee', saute: true, allure: 9,
    ligne: [[1750, 1456], [1606, 1294], [1517, 1123], [1560, 975], [2150, 787]],
    notes: [{ s: 62, t: 'Freinez avant le virage, jamais dedans' }, { s: 300, t: 'La crête rouge\u00a0: filez, sans couper les virages' }, { s: 790, t: 'Droit devant, La Californie' }, { s: 1035, t: 'La dernière côte, et c’est le balcon' }],
    etapes: [
      { t: 'Remontez la crête jusqu’au carrefour', pts: [{ g: 'semis', pas: 90 }, { p: [1516, 1072] }] },
      { t: 'Prenez le balcon, vers la mer', pts: [{ g: 'semis', pas: 90 }, { s: -4, g: 'arret', r: 5, d: 1 }] }
    ],
    buts: [{ t: 'Avant le coucher du soleil, dans %', temps: true, minute: 'Encore une minute avant le coucher du soleil' }, { t: 'Ne pas quitter la piste', max: ['hors', 0] }]
  });

  def('remontee', {
    carte: 'esteron', vehicule: 'tarasque', genre: 'randonnee', ciel: 'voile', saute: true, allure: 9, vif: { allure: 2, allant: 2.4 },      /* le lit est large et sans piège : qui ose y roule deux fois plus vite */
    notes: [{ s: 225, t: 'Sur les galets, une allure régulière\u00a0: les pneus flottent' }, { s: 625, t: 'Visez bien les portes\u00a0: ailleurs, l’eau est profonde' }, { s: 930, t: 'Les iscles\u00a0: ici, la rivière s’étale' }, { s: 1075, t: 'Encore deux cents mètres' }],
    ligne: [[2470, 1885], [2436, 1803], [2360, 1780], '2360,1774 2358,1768 2355,1762 2352,1756 2349,1750 2345,1744 2340.5,1739 2336.5,1733 2334,1727 2333,1721 2331.5,1715 2328.5,1709 2323.5,1704 2318.5,1699 2313.5,1694 2309.5,1686 2306.5,1680 2303.5,1674 2300.5,1668 2299,1662 2299,1656 2298,1650 2296,1644 2295,1638 2292,1632 2289,1626 2286,1620 2283.5,1614 2282.5,1608 2282.5,1602 2282.5,1592 2289,1556 2265,1527 2235,1480 2200,1410 2150,1385 2106,1368 2089,1351 2075,1334 2068,1306 2055,1230 2010,1170 1950,1105 1900,1060 1850,990 1800,915'],
    etapes: [
      { t: 'Premier gué, à la sortie du banc', pts: [{ p: [2424, 1800], l: 6, oblige: true }] },
      { t: 'Longez la digue jusqu’au bras mort', pts: [{ g: 'semis', pas: 60, l: 6 }, { p: [2288, 1628], l: 6, oblige: true }] },
      { t: 'Traversez la rivière sous le pont', pts: [{ p: [2262, 1523], l: 6, oblige: true }] },
      { t: 'Deux bras à passer, autour de l’îlot', pts: [{ g: 'semis', pas: 60, l: 6 }, { p: [2106, 1368], l: 6, oblige: true }, { p: [2065, 1290], l: 6, oblige: true }] },
      { t: 'Tout droit jusqu’au Moulin Noù', pts: [{ g: 'semis', pas: 60, l: 6 }, { s: -3, l: 6 }] }
    ],
    buts: [{ t: 'Passer les gués sans s’arrêter', max: ['eau', 0] }, { temps: true }]
  });

  /*
   * Des pierres tombées sur la piste, d’un côté puis de l’autre, assez près du milieu pour qu’il faille s’écarter. À vitesse de phares, on les voit à temps. Vers la fin, il y en a deux à dix
   * mètres l’une de l’autre, à droite puis à gauche : à fond, on prend la seconde, même en sachant qu’elle est là. D’autres paires, plus tôt, mettaient par terre jusqu’aux prudents : le vide est à droite.
   */
  def('nuit-monges', {
    carte: 'esterel', vehicule: 'sanglier', genre: 'randonnee', saute: true, allure: 6.5, pierres: true,
    ligne: [[1381, 2461], [1591, 2141], [1604, 2106], [1552, 1977], [1611, 1933]],
    objets: [
      { forme: 'bloc', s: 158, e: 0.9, cap: 20, a: 1.1, b: 0.75, c: 1.3, nature: 1, dy: -0.12 },
      /* deux d’affilée, là où la piste est droite et rapide : à la vue des phares, on passe ; le pouce collé, jamais */
      { forme: 'chaos', s: 188, e: -0.9, cap: 110, a: 1.2, b: 0.6, c: 1.1, nature: 1, dy: -0.1 }, { forme: 'bloc', s: 198, e: 0.9, cap: 75, a: 1.2, b: 0.8, c: 1.2, nature: 1, dy: -0.12 },
      { forme: 'chaos', s: 238, e: -0.9, cap: 75, a: 1.2, b: 0.65, c: 1.1, nature: 1, dy: -0.1 },
      { forme: 'bloc', s: 334, e: 0.9, cap: 130, a: 1.0, b: 0.7, c: 1.2, nature: 1, dy: -0.12 }, { forme: 'plaque', s: 426, e: -0.9, cap: 40, a: 1.3, b: 0.6, c: 1.2, nature: 1, dy: -0.08 },
      { forme: 'bloc', s: 604, e: 0.9, cap: 60, a: 1.2, b: 0.8, c: 1.2, nature: 1, dy: -0.12 }, { forme: 'chaos', s: 666, e: -0.9, cap: 10, a: 1.2, b: 0.7, c: 1.2, nature: 1, dy: -0.1 }
    ],
    conduite: [
      { s: 136, e: -0.9 }, { s: 164, e: 0 }, { s: 172, e: 0.95 }, { s: 189.4, e: -0.9 }, { s: 202, e: 0 }, { s: 216, e: 0.95 }, { s: 244, e: 0 }, { s: 312, e: -0.9 }, { s: 340, e: 0 }, { s: 404, e: 0.95 }, { s: 432, e: 0 },
      { s: 582, e: -0.9 }, { s: 610, e: 0 }, { s: 644, e: 0.95 }, { s: 672, e: 0 }
    ],
    notes: [{ s: 95, t: 'Des pierres sont tombées sur la piste\u00a0: ouvrez l’œil', ton: 'etape' }, { s: 165, t: 'Deux d’affilée\u00a0: d’un côté, puis de l’autre', ton: 'attention' }, { s: 285, t: 'Une ombre longue\u00a0: c’est une pierre' },
      { s: 545, t: 'Les pierres, encore\u00a0: levez le pied' }],
    etapes: [
      { t: 'Ne roulez jamais plus vite que vos phares n’éclairent', pts: [{ g: 'semis', pas: 70 }, { p: [1592, 2124] }] },
      { t: 'Voilà le col. Montez encore, jusqu’en haut de la crête', pts: [{ g: 'semis', pas: 70 }, { s: -3, g: 'arret', r: 5, d: 0.6 }] }
    ],
    buts: [{ t: 'Ne pas sortir de la piste', max: ['hors', 0] }, { t: 'Ne toucher aucun rocher', max: ['chocs', 0] }]
  });

  /* ---------------------------------------------------------------- chronos */

  def('speciale-barnabe', {
    carte: 'barnabe', vehicule: 'sauterelle', genre: 'chrono', faute: 5, manque: true, niveau: 0.65,
    /* les deux chicanes sortent des ornières : on y a ôté les pierres du bas-côté (l’une dépassait de trente centimètres), qui couchaient surtout le Sanglier */
    sol: { degage: [[830, 931], [828, 937], [826, 942], [823, 948], [821, 953], [818, 959], [815, 964], [813, 970], [811, 975], [807, 980], [782, 1036], [779, 1041], [777, 1047], [774, 1052], [772, 1058], [770, 1063], [768, 1069], [764, 1074], [762, 1079], [759, 1085]].map(function (p) { return { x: p[0], z: p[1], r: 4.4 }; }) },
    ligne: [[1547, 1200], [1236, 1060], [878, 894], [702, 1205], [539, 1544]],
    objets: [{ genre: 'table', s: 460, a: 2.7, b: 0.75, c: 5, plat: 1, nature: 6 }, { genre: 'table', s: 1050, a: 2.6, b: 0.75, c: 5, plat: 1, nature: 6 }],
    notes: [{ s: 200, t: 'Des bouts droits, des virages larges\u00a0: regardez loin' }, { s: 560, t: 'Gardez de l’élan\u00a0: ça monte jusqu’au carrefour' }, { s: 735, t: 'À gauche au carrefour\u00a0: freinez tôt' }, { s: 786, t: 'Juste après le virage, une chicane\u00a0: levez le pied', ton: 'attention' }, { s: 908, t: 'Une autre chicane\u00a0: ralentir, c’est gagner du temps', ton: 'attention' }, { s: 1160, t: 'À flanc de colline\u00a0: restez dans la trace' }],
    etapes: [
      { t: 'Huit cents mètres jusqu’au carrefour des Baous', pts: [{ g: 'semis', pas: 70 }, { s: 424, dit: 'Une bosse\u00a0: bien droit, les gaz réguliers', ton: 'etape' }, { g: 'semis', pas: 70 }, { p: [840, 905] }] },
      { t: 'Une chicane\u00a0: levez le pied, trois portes décalées', pts: [{ g: 'chicane', s: 856, n: 3, pas: 18, e: 1.6, l: 2.8, v: 6.5 }] },      /* moins écartées, on filait tout droit en couchant les six fanions ; à quinze mètres l’une de l’autre, le Grillon et le Sanglier s’y couchaient dès que l’aide baissait */
      { t: 'Plein sud, le long du Serre', pts: [{ g: 'chicane', s: 972, n: 3, pas: 18, e: -1.6, l: 2.8, v: 7.5 }, { s: 1014, dit: 'Encore une bosse, en descente', ton: 'etape' }, { g: 'semis', pas: 70 }, { s: -4 }] }
    ],
    buts: [{ temps: true }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  def('speciale-esterel', {
    carte: 'esterel', vehicule: 'tarasque', genre: 'chrono', faute: 5, manque: true, niveau: 0.8,
    ligne: [[1182, 2344], [1604, 2106], [1591, 1954], [1698, 1798], [1629, 1616], [1747, 1459], [1606, 1294], [1517, 1123], [1481, 1033]],
    etapes: [
      { t: 'Du Trayas au col des Monges', pts: [{ g: 'semis', pas: 75 }, { g: 'chicane', s: 454, n: 3, pas: 16, e: 1.6, l: 2.8, v: 7.5 }, { p: [1604, 2106] }] },      /* tous les seize mètres : à quatorze, sans l’aide complète, un bon joueur manquait trois portes sur six */
      { t: 'À gauche en dosant, puis cap sur la crête', pts: [{ g: 'semis', pas: 75 }, { p: [1747, 1459] }] },
      { t: 'La crête, jusqu’à la Cadière', pts: [{ g: 'chicane', s: 1326, n: 3, pas: 16, e: -1.6, l: 2.8, v: 7.5 }, { g: 'semis', pas: 75 }, { s: -4 }] }
    ],
    notes: [{ s: 390, t: 'Une chicane\u00a0: levez le pied, trois portes décalées', ton: 'attention' }, { s: 600, t: 'Épingle à droite, puis la crête' }, { s: 765, t: 'Virage serré à gauche\u00a0: freinez en ligne' }, { s: 1040, t: 'La piste plonge\u00a0: laissez filer, sans freiner dedans' }, { s: 1256, t: 'La chicane\u00a0: ralentir, c’est gagner du temps', ton: 'attention' }, { s: 1660, t: 'Les deux cents derniers mètres' }],
    buts: [{ temps: true }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  def('speciale-esteron', {
    carte: 'esteron', vehicule: 'tarasque', genre: 'chrono', ciel: 'voile', faute: 5, manque: true, niveau: 0.8, vif: { niveau: 0.8, allant: 1.4 },
    /* la chicane est hors piste : on y a ôté les galets, comme sous la ligne elle-même */
    sol: { degage: [[2380, 1750], [2377, 1745], [2374, 1741], [2371, 1738], [2367, 1734], [2364, 1730], [2360, 1727], [2357, 1723], [2354, 1719], [2350, 1716], [2347, 1712], [2344, 1708], [2341, 1704], [2338, 1700], [2335, 1696], [2332, 1692], [2329, 1688]].map(function (p) { return { x: p[0], z: p[1], r: 4.4 }; }) },
    ligne: [[2262, 1648], [2283.7, 1671.3], '2286.7,1674.3 2289.5,1677.2 2292.2,1680.3 2294.4,1683.6 2296.5,1687 2298.5,1690.5 2300.4,1694 2302,1697.7 2303.3,1701.6 2304.3,1705.6 2305.6,1709.4', [2360, 1783], [2436, 1803], [2447, 1868], [2471, 1917], [2484, 1870], [2460, 1824], '2457.5,1817 2453,1811.5 2447,1808.5 2441,1806.3',      /* sur la rampe, la trace longe un ressaut de soixante centimètres : on passe trois mètres à gauche, à plat */ [2400, 1796], '2380,1750 2350,1715 2312,1665 2290,1642 2282,1610 2262,1575'],
    etapes: [
      { t: 'La rampe, puis le gué sans lever le pied', pts: [{ g: 'semis', pas: 60 }, { p: [2446, 1807] }] },
      { t: 'Le tour du banc, et retour par le gué', pts: [{ g: 'semis', pas: 60 }, { p: [2422, 1800], dans: 400 }] },
      { t: 'Par les galets jusqu’au grand banc de sable', pts: [{ g: 'semis', pas: 55, l: 5.5 }, { g: 'chicane', s: 641, n: 4, pas: 16, e: -2.2, l: 3.4, v: 7 }, { g: 'semis', pas: 55, l: 5.5 }, { s: -3, l: 5.5 }] }      /* ici, et la première à gauche : à droite, un talus ; plus loin, la dernière porte rendait la main sur un ressaut de quarante centimètres, où le Sanglier et la Sauterelle se couchaient ; et à seize mètres l’une de l’autre : à treize, on en manquait une */
    ],
    notes: [{ s: 325, t: 'L’épingle est au bout du banc\u00a0: large, et tôt' }, { s: 402, t: 'Une marche à descendre\u00a0: gaz coupés, laissez filer', ton: 'attention' }, { s: 584, t: 'Une chicane\u00a0: levez le pied, quatre portes décalées', ton: 'attention' }],
    buts: [{ temps: true }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  def('rivaux', {
    carte: 'esterel', vehicule: 'sauterelle', genre: 'course', compte: 3, saute: true, niveau: 0.85,
    ligne: [[505, 770], [600, 870], [651, 1291], [690, 1420], [770, 1275], [750, 807], [560, 846]],
    rivaux: [
      { nom: 'Malo', id: 'sauterelle', couleur: '#e6e4dc', s: 140, e: 0.7, niveau: 0.25, allant: 0.66, fond: 0.88 },
      { nom: 'Inès', id: 'sauterelle', couleur: '#2f6f9e', s: 85, e: -0.7, niveau: 0.45, allant: 0.7, fond: 0.93 },
      { nom: 'Bastien', id: 'sauterelle', couleur: '#d8a021', s: 35, e: -0.7, niveau: 0.65, allant: 0.7, fond: 0.97 }
    ],
    etapes: [
      { t: 'Par le Pont Sarrazin, puis le vallon', pts: [{ g: 'semis', pas: 90 }, { p: [690, 1420] }] },
      { t: 'Remontez par la Rague', pts: [{ s: 787 }, { g: 'semis', pas: 90 }, { p: [750, 807] }] },
      { t: 'La descente en épingles, et l’arrivée', pts: [{ g: 'semis', pas: 70 }, { s: -22 }] }
    ],
    notes: [{ s: 330, t: 'Le Pont Sarrazin\u00a0: tout droit, mais gardez de quoi freiner' }, { s: 752, t: 'Épingle à gauche\u00a0: freinez en ligne' }, { s: 1003, t: 'Virage serré à gauche' }, { s: 1325, t: 'La piste se resserre\u00a0: patience avant de doubler' }, { s: 1706, t: 'Talus à gauche, vide à droite\u00a0: restez au milieu', ton: 'attention' }],
    conduite: [{ s: 1555, v: 7, e: 0.3 }, { s: 1600, v: 99, e: 0 }, { s: 1722, v: 5, e: 0.3 }, { s: 1755, v: 4, e: 0.4 }, { s: 1795, v: 99, e: 0 }],      /* à flanc, le vide à droite */
    buts: [{ t: 'Finir premier', test: function (M, fin) { return fin ? M.place === 1 : null; } }, { t: 'Ne toucher personne', max: ['contacts', 0] }]
  });

  /* ---------------------------------------------------------------- coups de main */

  /* deux cent soixante-dix mètres au bout d’un câble : la remorquée pèse deux fois le quad. Il la tire à plat ; en descente, elle freine derrière lui (un câble ne fait que tirer) ; dans le pré, il ne la monterait pas */
  def('depannage', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'secours', mode: '4rm', allure: 4, doux: 0.7, niveau: 0.1,
    autre: { nom: 'La Tarasque en panne', id: 'tarasque', couleur: '#c9b458', p: [626, 456.3], cap: 159 },
    ligne: [[583, 406], [622, 441], [671, 494], [710, 486], [745, 533], [744, 573], [760, 602.3], '762.5,604.4 766,607 769,609.7 771,612.6 771.6,615.6 770.8,618.8 769,622 766.6,625.4 764.6,628.6 763.6,631.6 763.2,634.6 763,637'],
    etapes: [
      { t: 'Au bord de la route, un buggy attend de l’aide', vers: 'autre', pts: [{ s: 79, g: 'arret', r: 3, d: 0.5 }] },
      { t: 'On vous accroche par l’arrière. Tendez le câble doucement', attend: function (M) { return M.n.crochet > 0 && abs(M.autre.v.vitesse) > 0.6; } },      /* jusqu’à ce qu’il suive */
      { t: 'Emmenez-le vers la ferme du Plan, sans à-coup', pts: [{ s: 112, l: 5 }, { s: 148, l: 5 }] },
      { t: 'Ça descend\u00a0: au pas, et gardez le câble tendu', pts: [{ s: 168, l: 5 }, { s: 188, l: 5 }, { g: 'semis', pas: 60, l: 5 }, { s: 262, l: 4.6 }] },
      { t: 'La route plonge\u00a0: passez en courte, le moteur retient', pts: [{ s: 288, l: 5 }, { s: 312, l: 5 }] },
      { t: 'À droite dans le pré\u00a0: large, car le buggy coupe le virage', pts: [{ s: 326, l: 5 }] },
      { t: 'Le Plan\u00a0: arrêtez-vous au plat, sous la ferme', pts: [{ s: -4, g: 'arret', r: 4, d: 0.8 }] }
    ],
    notes: [{ s: 196, t: 'Suivez la route, au-dessus des prés de la ferme' }],
    conduite: [{ s: 48, e: -1 }, { s: 74, e: 0 }, { s: 148, v: 2.05 }, { s: 186, v: 3.7 }, { s: 258, v: 1.25, t: 'L' }, { s: 318, v: 1.75 }],
    remorque: remorquer, reprise: reprendreRemorque,
    buts: [{ t: 'Sans à-coup sur le câble', max: ['accoups', 0] }, { temps: true }]
  });

  def('berger', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'secours', ciel: 'brume', allure: 4,
    charge: { genre: 'foin', kg: 66, n: 3, rien: 'Plus une botte à livrer' },
    ligne: [[470, 2097], [380, 2079.5], '376,2077.5 373.5,2074 372,2070 371.5,2066 370.5,2062 370.5,2058 369.8,2054 370.5,2050 373,2046 374.7,2042 376.3,2038 377,2034 377.7,2030 379.5,2026 382.5,2022.5 386.5,2019.7 389.5,2016 392,2012 392.5,2008 391.7,2004 391.7,2000 393,1996 393,1988 391.5,1980 391,1976 391,1968 392.5,1964 395,1960 396,1956 396,1936 396,1932 394,1928 391.5,1924'],
    etapes: [
      { t: 'Trois bottes à l’arrière\u00a0: longez le champ, en douceur', pts: [{ p: [420, 2089] }, { p: [370.7, 2063], l: 4.5 }] },
      { t: 'Le sentier penche\u00a0: tout doux, le foin glisse', pts: [{ p: [377, 2034], l: 4.5 }, { p: [391.2, 2013], l: 4.5 }] },
      { t: 'De terrasse en terrasse, sans lever l’avant', pts: [{ p: [393, 1992], l: 4.5 }, { p: [392.5, 1966], l: 4.5 }] },
      { t: 'Encore un replat sous les pins, et voilà les ruines', pts: [{ p: [396, 1944], l: 4.5 }, { s: -2.5, g: 'arret', r: 4, d: 0.8 }] }
    ],
    buts: [{ t: 'Sans perdre une botte', test: function (M, fin) { return M.charge.n < M.charge.plein ? false : fin ? true : null; } }, { t: 'Garder l’avant au sol', max: ['levees', 0] }]
  });

  def('citerne', {
    carte: 'esterel', vehicule: 'tarasque', genre: 'secours', ciel: 'voile', saute: true, allure: 7, doux: 0.7, niveau: 0.1, allant: 0.72, vif: { allure: 1.1, niveau: 0.1, allant: 0.72 },      /* plus vite dans les virages, l’eau s’en va */
    charge: { genre: 'eau', kg: 225, n: 200, bac: { max: 330, L: 1.05, l: 0.95 }, rien: 'La citerne arrive vide' },
    ligne: [[1002, 445], [939, 533], [1113, 1086], [1365, 1246]],
    etapes: [
      { t: 'La benne est pleine\u00a0: partez en douceur', pts: [{ g: 'semis', pas: 100 }, { p: [1113, 1086] }] },
      { t: 'Encore trois cents mètres jusqu’à la citerne', pts: [{ g: 'semis', pas: 90 }, { s: -4, g: 'arret', r: 5, d: 1 }] }
    ],
    notes: [{ s: 165, t: 'L’eau continue quand vous freinez\u00a0: levez le pied tôt' }, { s: 415, t: 'Ça grimpe\u00a0: un filet de gaz, sans à-coup' }, { s: 610, t: 'Vous passez au-dessus du vallon de la Rague' }, { s: 728, t: 'Virage serré à gauche\u00a0: au pas' }, { s: 935, t: 'La citerne est au bout de la montée' }],
    buts: [{ t: 'Arriver avec plus de 180\u00a0litres', test: function (M, fin) { return M.charge.n < 180 ? false : fin ? true : null; } }, { temps: true }]
  });

  /* huit renvois d’eau en travers de la piste, comme en ont les vraies pistes en pente : à quinze à l’heure on les arrondit, à trente on décolle, et le colis avec */
  def('colis', {
    carte: 'barnabe', vehicule: 'sauterelle', genre: 'secours', saute: true, allure: 9,
    charge: { genre: 'colis', kg: 6, n: 1, supporte: 0.92, rien: 'Le colis arrive en miettes' },
    ligne: [[2433, 1153], [1765, 1260]],
    objets: [234, 258, 282, 450, 586, 604, 692, 712].map(function (s) { return { genre: 'table', s: s, a: s > 650 ? 4.6 : 3.4, b: 0.28, c: 1.3, plat: 0.5, nature: 6 }; }),
    conduite: [{ s: 220, v: 3.8 }, { s: 286, v: 99 }, { s: 436, v: 3.8 }, { s: 454, v: 99 }, { s: 572, v: 3.8 }, { s: 608, v: 99 }, { s: 678, v: 3.8 }, { s: 716, v: 99 }],
    etapes: [
      { t: 'Le colis est dans votre dos\u00a0: arrondissez les bosses', pts: [{ g: 'semis', pas: 100 }, { p: [2065, 1400] }] },
      { t: 'La route, puis le hameau', pts: [{ g: 'semis', pas: 100 }, { s: -4, g: 'arret', r: 5, d: 1 }] }
    ],
    notes: [
      { s: 60, t: 'Le pilote se lève seul\u00a0: ses jambes portent le colis' }, { s: 196, t: 'Trois bosses en travers, pour chasser l’eau\u00a0: au pas', ton: 'etape' }, { s: 288, t: 'La piste serpente, puis serre à gauche\u00a0: freinez doux' },
      { s: 420, t: 'Encore une bosse\u00a0: levez le pied avant, jamais dessus' }, { s: 556, t: 'Deux bosses, coup sur coup', ton: 'etape' }, { s: 660, t: 'Les deux dernières, dans la descente', ton: 'etape' },
      { s: 724, t: 'Virage serré à droite\u00a0: tout en douceur' }, { s: 880, t: 'Les maisons du hameau\u00a0: presque arrivé' }
    ],
    buts: [{ t: 'Colis intact', test: function (M, fin) { return M.charge.sante < 0.95 ? false : fin ? true : null; } }, { temps: true }]
  });

  /* ---------------------------------------------------------------- trial : cinq secondes par faute, quoi qu’il arrive on continue */

  def('trial-1', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'trial', manque: true, faute: 5, allure: 2.2, couloir: 5, gamme: 'L', conduite: [{ s: 0, t: 'L' }],
    ligne: [[1443, 1470], '1437,1467 1429,1466 1425,1464.5 1421,1462.5 1417,1460.5 1409,1458.5 1401,1459 1397,1461 1393,1463 1387,1469 1383,1471 1379,1473 1376.5,1476.5 1376.5,1480.5 1378,1484 1381.5,1485.7 1384.5,1487.2 1385.5,1490.5 1385.5,1494.5 1387,1498.5 1390,1502 1391,1506 1391,1509 1390.5,1516.5 1391,1520.5 1395,1528.5 1397,1532.5'],
    objets: [{ genre: 'rondin', s: 42, e: 0, cap: 4, a: 3.4, b: 0.10, dy: -0.03 }, { forme: 'dalle', s: 78, e: -0.55, cap: 20, a: 2.2, b: 0.22, c: 1.6, nature: 0, dy: -0.03 }, { forme: 'dalle', s: 79.5, e: 0.7, cap: 200, a: 2.2, b: 0.20, c: 1.6, nature: 0, dy: -0.03 }, { genre: 'rondin', s: 115, e: 0, cap: 6, a: 3.4, b: 0.12, dy: -0.03 }],
    notes: [{ s: 37, t: 'Un rondin\u00a0: bien en face, sur un filet de gaz' }, { s: 72, t: 'Deux dalles décalées\u00a0: une roue se lève, c’est normal' }],
    etapes: [{ t: 'Six portes\u00a0: sans toucher, sans reculer, sans s’arrêter', pts: [{ p: [1417, 1460.5], l: 3 }, { p: [1393, 1463], l: 2.8 }, { p: [1376.5, 1480], l: 2.8 }, { p: [1385.5, 1493], l: 2.8 }, { p: [1390.5, 1504], l: 2.8 }, { s: -2, l: 2.8 }] }],
    buts: [{ t: 'Cinq fautes au plus', max: ['fautes', 5] }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  def('trial-2', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'trial', manque: true, faute: 5, allure: 2, couloir: 4.5, gamme: 'L', conduite: [{ s: 0, t: 'L' }],
    ligne: [[2450, 1842], '2452,1848 2454,1852.5 2457,1855.8 2460.3,1856.8 2464,1857.2 2468,1858.8 2471.6,1861.6 2473,1866 2472.4,1871 2467,1875 2459,1873.5 2453.5,1879 2456,1886 2463,1888.5 2469,1884 2473,1878.6 2477,1875.6 2484,1875'],
    objets: [
      { forme: 'arrondie', s: 12, e: -2.1, cap: 30, a: 1.5, b: 0.95, c: 1.5, nature: 4, dy: -0.12 }, { forme: 'usee', s: 12.5, e: 2.2, cap: 80, a: 2.0, b: 0.90, c: 1.2, nature: 4, dy: -0.12 },
      { genre: 'rondin', s: 26.6, e: 0.2, cap: -8, a: 3.8, b: 0.10, dy: -0.03 },
      { forme: 'usee', s: 29, e: 1.7, cap: 10, a: 1.7, b: 0.75, c: 1.2, nature: 4, dy: -0.12 }, { forme: 'arrondie', s: 33, e: -1.8, cap: 140, a: 1.6, b: 0.85, c: 1.5, nature: 4, dy: -0.12 },
      { forme: 'dalle', s: 43, e: -0.6, cap: 15, a: 2.1, b: 0.24, c: 1.7, nature: 4, dy: -0.04 }, { forme: 'dalle', s: 44.6, e: 0.65, cap: 190, a: 2.1, b: 0.22, c: 1.7, nature: 4, dy: -0.04 },
      { forme: 'arrondie', s: 55, e: 1.8, cap: 60, a: 1.5, b: 0.8, c: 1.4, nature: 4, dy: -0.12 }, { forme: 'usee', s: 60, e: -1.8, cap: 100, a: 1.9, b: 0.8, c: 1.2, nature: 4, dy: -0.12 },
      { genre: 'rondin', s: 69, e: 0.1, cap: 10, a: 3.8, b: 0.13, dy: -0.03 }, { genre: 'rondin', s: 71.6, e: -0.2, cap: -7, a: 3.4, b: 0.10, dy: -0.03 }
    ],
    notes: [{ s: 22, t: 'Un rondin entre deux blocs\u00a0: bien en face' }, { s: 63, t: 'Deux rondins de suite\u00a0: gardez un filet de gaz' }],
    etapes: [{ t: 'Sept portes entre les blocs\u00a0: au ralenti', pts: [{ s: 12, l: 2.8 }, { s: 22.8, l: 2.8 }, { s: 36, l: 2.8 }, { s: 47, l: 2.8 }, { s: 57.5, l: 2.8 }, { s: 74, l: 2.8 }, { s: -2, l: 2.8 }] }],
    buts: [{ t: 'Cinq fautes au plus', max: ['fautes', 5] }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  def('trial-3', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'trial', manque: true, ciel: 'voile', faute: 5, allure: 1.7, couloir: 4.5, gamme: 'L', mode: 'bloque',
    ligne: [[742, 1284], '734,1283.5 730,1284 722,1284 718,1285 714,1285.5 706,1285.5 702,1284.5 698,1282.5 694,1282 691.5,1286 693,1290 695,1294 694.5,1298 694.5,1306 696.5,1310 698.5,1314 700,1318 701.5,1322 704.5,1325 707.5,1328 711.5,1331'],
    conduite: [{ s: 0, m: 'bloque', t: 'L' }],
    notes: [{ s: 14, t: 'La dalle monte\u00a0: une roue va se lever, gardez l’allure' }, { s: 76, t: 'Ça descend en penchant\u00a0: braquez un peu vers le haut' }],
    etapes: [{ t: 'Sept portes dans les dalles\u00a0: lisez loin', pts: [{ p: [718, 1285], l: 2.8, rep: [726, 1284, 271] }, { p: [702, 1284.5], l: 2.8 }, { p: [694, 1291.8], l: 3.2 }, { p: [694.5, 1302], l: 2.8 }, { p: [698.5, 1314], l: 2.8 }, { p: [703, 1323.5], l: 2.8 }, { s: -2, l: 2.8 }] }],      /* la première porte est au milieu de la dalle : arrêté là, on n’en repart pas ; on reprend donc à son pied */
    buts: [{ t: 'Cinq fautes au plus', max: ['fautes', 5] }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  def('trial-4', {
    carte: 'esterel', vehicule: 'tarasque', genre: 'trial', manque: true, faute: 5, allure: 1.8, couloir: 5, gamme: 'L', mode: '4rm',
    ligne: [[1530, 2180], '1533,2176 1537,2173.5 1541,2172 1545,2173.5 1549,2176 1552,2179 1556,2180 1560,2179.5 1564,2177.5 1568,2175.5 1572,2173.5 1576,2171.5 1580,2169 1579,2165 1575,2163 1571,2159.5 1568,2156.5 1565,2153 1561,2154.5 1558,2157.5 1557.5,2160.5'],
    objets: [
      { forme: 'bloc', s: 10, e: -2.5, cap: 6, a: 2.1, b: 1.25, c: 2.7, nature: 1, dy: -0.15 }, { forme: 'chaos', s: 11, e: 2.2, cap: -12, a: 1.4, b: 0.95, c: 2.0, nature: 1, dy: -0.12 },
      { forme: 'bloc', s: 32, e: -2.75, cap: 20, a: 2.5, b: 1.7, c: 2.5, nature: 1, dy: -0.2 }, { forme: 'bloc', s: 33, e: 2.45, cap: -4, a: 2.0, b: 1.15, c: 2.6, nature: 1, dy: -0.15 },
      { forme: 'plaque', s: 36.6, e: -0.7, cap: 80, a: 1.5, b: 0.36, c: 1.0, nature: 1, dy: -0.04 }, { forme: 'plaque', s: 38.4, e: 0.75, cap: 260, a: 1.5, b: 0.36, c: 1.0, nature: 1, dy: -0.04 },
      { forme: 'bloc', s: 52, e: -2.4, cap: 0, a: 2.0, b: 1.2, c: 2.7, nature: 1, dy: -0.15 }, { forme: 'chaos', s: 53, e: 2.15, cap: 14, a: 1.4, b: 0.9, c: 1.9, nature: 1, dy: -0.12 },
      { forme: 'plaque', s: 66.5, e: 0, cap: 0, a: 2.6, b: 0.34, c: 1.3, nature: 1, dy: -0.04 },
      { forme: 'plaque', s: 85, e: 0.75, cap: 90, a: 1.5, b: 0.42, c: 1.0, nature: 1, dy: -0.04 }, { forme: 'plaque', s: 86.9, e: -0.7, cap: 270, a: 1.5, b: 0.42, c: 1.0, nature: 1, dy: -0.04 }
    ],
    conduite: [{ s: 0, m: '4rm', t: 'L' }],
    notes: [{ s: 46, t: 'Entre deux blocs\u00a0: visez avec la roue avant' }],
    etapes: [{ t: 'Six portes sur le rocher rouge\u00a0: montez en face', pts: [{ s: 11, l: 2.9 }, { p: [1549.6, 2176.7], l: 3 }, { s: 33, e: -0.1, l: 3.1 }, { s: 52.5, l: 2.9 }, { s: 70, l: 3 }, { s: -1.5, l: 3 }] }],
    buts: [{ t: 'Cinq fautes au plus', max: ['fautes', 5] }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  def('trial-5', {
    carte: 'barnabe', vehicule: 'tarasque', genre: 'trial', manque: true, faute: 5, allure: 1.9, couloir: 5, gamme: 'L', mode: '4rm',
    ligne: [[2043, 682], '2051,678 2059,674 2067,670 2074,663.5 2073.5,655.5 2067.5,649.5 2063,643 2055,648 2048.5,646 2048.5,638 2049,630 2057,630 2065,632.5 2073,630 2081,633.5 2084.5,641.5 2090,649.5 2091.5,657.5 2090.5,665.5 2085,672.5 2079,678.5 2072,684 2064,686 2056,690'],
    objets: [
      { forme: 'usee', s: 25.5, e: 1.0, cap: 90, a: 1.7, b: 0.44, c: 1.2, nature: 0, dy: -0.06 }, { forme: 'usee', s: 27.8, e: -1.0, cap: 270, a: 1.7, b: 0.44, c: 1.2, nature: 0, dy: -0.06 },
      { forme: 'dalle', s: 100, e: 0, cap: 3, a: 3.6, b: 0.40, c: 1.7, nature: 0, dy: -0.03 }, { forme: 'dalle', s: 103.4, e: -0.35, cap: 184, a: 3.6, b: 0.42, c: 1.7, nature: 0, dy: -0.03 },
      { forme: 'usee', s: 178, e: -1.15, cap: 80, a: 1.5, b: 0.5, c: 1.2, nature: 0, dy: -0.06 }, { forme: 'usee', s: 194, e: 0.8, cap: 95, a: 1.7, b: 0.42, c: 1.2, nature: 0, dy: -0.06 }
    ],
    notes: [
      { s: 20, t: 'Deux blocs décalés\u00a0: ça va pencher d’un coup' }, { s: 94, t: 'Deux marches à descendre\u00a0: au pas, sur le moteur' },
      { s: 136, t: 'La pente vous pousse dehors\u00a0: braquez un peu vers le haut' }, { s: 187, t: 'Le dernier bloc penche fort\u00a0: au ralenti' }
    ],
    conduite: [{ s: 0, m: '4rm', t: 'L' }, { s: 22, m: 'bloque' }, { s: 34, m: '4rm' }],
    etapes: [
      { t: 'Entrez dans le chaos, au pas', pts: [{ p: [2059, 674], l: 3.3 }, { p: [2074, 663.5], l: 3.3 }, { p: [2067.5, 649.5], l: 3.3 }, { p: [2055, 648], l: 3.3 }] },
      { t: 'Quatre portes de faites. Le plus raide arrive', pts: [{ p: [2048.5, 637.5], l: 3.3 }, { p: [2065, 632.5], l: 3.3 }, { p: [2084.5, 641.5], l: 3.3 }, { p: [2090.5, 665.5], l: 3.3 }, { p: [2079, 678.5], l: 3.3 }, { s: -2, l: 3.3 }] }
    ],
    buts: [{ t: 'Cinq fautes au plus', max: ['fautes', 5] }, { t: 'Aucune faute', max: ['fautes', 0] }]
  });

  /* ---------------------------------------------------------------- le dépannage : le câble de l’un au crochet de l’autre */

  /*
   * La machine en panne est au point mort, son conducteur au volant et au frein. Dès que l’on s’arrête devant elle, l’arrière vers son pare-chocs, il accroche. Ensuite il
   * suit : il vise l’arrière de celui qui le tire, et freine juste assez pour que le câble ne traîne pas par terre.
   */
  function remorquer(M, a, v, dt) {
    var w = a.v, o = a.ordres, Q = GG.sim.quadPhysique, F = Q.VEHICULES[a.id], c = v.cap * RAD, k = w.cap * RAD, x = v.x - sin(c) * 0.9, z = v.z + cos(c) * 0.9, dx = x - w.x - sin(k) * 1.4, dz = z - w.z + cos(k) * 1.4, d = sqrt(dx * dx + dz * dz), e = cap180(capVers(dx, dz) - w.cap), f;
    if (!w.treuil) {
      o.freins = 1; o.parking = true; o.direction = 0;
      if (M.etape >= 1 && d < 10 && d > 0.6 && abs(e) < 70 && abs(v.vitesse) < 0.3 && (M.n.pret = (M.n.pret || 0) + dt) > 1.2 && Q.accrocher(w, { vehicule: v })) { M.n.crochet = 1; M.n.pret = 0; }
      return;
    }
    o.parking = false; o.direction = borne(atan2(2 * (F.essieux[1] - F.essieux[0]) * sin(borne(e, -80, 80) * RAD), max(1.5, d + 1)) / (F.braquage * RAD), -1, 1);
    f = w.treuil.force || 0; e = w.vitesse - v.vitesse * cos(cap180(v.cap - w.cap) * RAD);
    /* un bon conducteur de remorquée garde le câble tendu : un peu de frein dès qu’il mollit, davantage s’il rattrape celui qui le tire */
    a.frein = borne((a.frein || 0) + borne((300 - f) / 300, -2.5, 1) * 0.30 * dt, 0, 0.22); o.freins = borne((v.vitesse < 0.12 && w.vitesse < 0.12 ? (f > 450 ? 0 : 0.5) : a.frein) + 0.7 * max(0, e - 0.05), 0, 0.9);
    /* un à-coup : le câble claque */
    M.n.force = max(f, (M.n.force || 0) - 6000 * dt); if (f > 5200) { if (!(M.n.sec > 0)) { M.n.accoups++; M.message('À-coup sur le câble\u00a0: tendez-le au pas, puis tirez', 'attention', 3); } M.n.sec = 1.2; } else M.n.sec = (M.n.sec || 0) - dt;
  }
  /* reposés ensemble : lui derrière nous, dans nos traces, tourné vers nous, et le câble presque tendu */
  function reprendreRemorque(M, v, S) {
    var a = M.autre, Q = GG.sim.quadPhysique, L = M.ligne, o, c, e, x, z; if (!a.v || !M.n.crochet) return;
    o = L.en(M.avance, {}); c = o.cap * RAD; e = borne((v.x - o.x) * cos(c) + (v.z - o.z) * sin(c), -1.2, 1.2);
    L.en(M.avance - 6.2, o); c = o.cap * RAD; x = o.x + cos(c) * e; z = o.z + sin(c) * e; a.frein = 0; M.n.force = 0; M.n.sec = 0;
    Q.decrocher(a.v); if (a.fenetre) a.fenetre.suivre(x, z, 1e9, 0, 0); Q.replacer(a.v, { x: x, z: z, cap: capVers(v.x - x, v.z - z), vitesse: 0 }); Q.accrocher(a.v, { vehicule: v });
  }
  /* ================================================================== 2. la géométrie : pistes, carrefours, lignes */

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function cap180(a) { return ((a % 360) + 540) % 360 - 180; }
  function capVers(dx, dz) { var c = atan2(dx, -dz) * DEG; return c < 0 ? c + 360 : c; }

  /*
   * Le réseau d’une carte : ses pistes, et les carrefours où l’une débouche sur l’autre. Les missions ne donnent que quelques points de passage ; le
   * chemin entre eux est cherché ici, sur les vrais axes. Si les données bougent d’un mètre, les tracés suivent.
   */
  var RESEAU = new WeakMap();                                                /* gardé tant que la carte l’est, pas plus : une partie finie rend son terrain */
  function reseau(S) {
    var cle = S.carte || S;
    if (RESEAU.has(cle)) return RESEAU.get(cle);
    var P = S.pistes || [], n = P.length, N = [], T = [], B = [], q, r, k, e, a, m, x, z, s, d, u, w, ux, uz, best, bs, bx, bz, o = {}, C = {}, X = [], l, b;
    function noeud(q, s, x, z) {
      var l = T[q], i;
      for (i = 0; i < l.length; i++) if (abs(N[l[i]].s - s) < 1.2) return l[i];
      N.push({ q: q, s: s, x: x, z: z, v: [], d: 0, p: -1, l: 0, vu: false }); l.push(N.length - 1);
      return N.length - 1;
    }
    for (q = 0; q < n; q++) {
      T.push([]); a = P[q].pts; m = a.length; w = [1e9, 1e9, -1e9, -1e9];
      for (k = 0; k < m; k += 2) { if (a[k] < w[0]) w[0] = a[k]; if (a[k + 1] < w[1]) w[1] = a[k + 1]; if (a[k] > w[2]) w[2] = a[k]; if (a[k + 1] > w[3]) w[3] = a[k + 1]; }
      B.push(w); S.surPiste(q, 0, o); noeud(q, 0, o.x, o.z); S.surPiste(q, P[q].longueur, o); noeud(q, P[q].longueur, o.x, o.z);
    }
    for (q = 0; q < n; q++) for (e = 0; e < 2; e++) {
      x = N[T[q][e]].x; z = N[T[q][e]].z; s = N[T[q][e]].s;
      for (r = 0; r < n; r++) {
        w = B[r]; if (x < w[0] - PRES || z < w[1] - PRES || x > w[2] + PRES || z > w[3] + PRES) continue;
        a = P[r].pts; best = PRES * PRES; bs = -1; d = 0;
        for (k = 0; k + 3 < a.length; k += 2) {
          ux = a[k + 2] - a[k]; uz = a[k + 3] - a[k + 1]; m = sqrt(ux * ux + uz * uz) || 1e-6; u = borne(((x - a[k]) * ux + (z - a[k + 1]) * uz) / (m * m), 0, 1);
          bx = a[k] + ux * u - x; bz = a[k + 1] + uz * u - z; bx = bx * bx + bz * bz;
          if (bx < best && !(r === q && abs(d + u * m - s) < 25)) { best = bx; bs = d + u * m; }
          d += m;
        }
        if (bs < 0) continue;
        S.surPiste(r, bs * P[r].longueur / d, o); k = noeud(r, o.s, o.x, o.z); u = T[q][e]; best = sqrt(best) + 0.01;
        if (k !== u) { N[u].v.push(k, best); N[k].v.push(u, best); }
      }
    }
    /* et les croisements : deux pistes qui se coupent en leur milieu, cherchés par cases de 32 m */
    for (q = 0; q < n; q++) for (a = P[q].pts, k = 0, d = 0; k + 3 < a.length; k += 2) {
      ux = a[k + 2] - a[k]; uz = a[k + 3] - a[k + 1]; m = sqrt(ux * ux + uz * uz); e = floor((a[k] + ux / 2) / 32) + ',' + floor((a[k + 1] + uz / 2) / 32); (C[e] = C[e] || []).push([q, a[k], a[k + 1], ux, uz, d, m]); d += m;
    }
    for (e in C) for (r = 0; r < 4; r++) {                                   /* la case, et ses voisines à l’est, au sud et au sud-est */
      l = e.split(','); w = C[e]; b = r ? C[(+l[0] + (r & 1)) + ',' + (+l[1] + (r >> 1))] : w; if (!b) continue;
      for (k = 0; k < w.length; k++) for (m = r ? 0 : k + 1; m < b.length; m++) {
        if (w[k][0] === b[m][0] || !(d = w[k][3] * b[m][4] - w[k][4] * b[m][3])) continue;
        x = b[m][1] - w[k][1]; z = b[m][2] - w[k][2]; u = (x * b[m][4] - z * b[m][3]) / d; best = (x * w[k][4] - z * w[k][3]) / d; if (u < 0 || u > 1 || best < 0 || best > 1) continue;
        X.push(w[k][0], w[k][5] + u * w[k][6], b[m][0], b[m][5] + best * b[m][6]);
      }
    }
    for (k = 0; k < X.length; k += 4) {
      S.surPiste(X[k], X[k + 1], o); a = noeud(X[k], o.s, o.x, o.z); S.surPiste(X[k + 2], X[k + 3], o); b = noeud(X[k + 2], o.s, o.x, o.z); N[a].v.push(b, 0.01); N[b].v.push(a, 0.01);
    }
    for (q = 0; q < n; q++) {                                                /* le long d’une piste, d’un carrefour au suivant */
      T[q].sort(function (a, b) { return N[a].s - N[b].s; });
      for (k = 0; k + 1 < T[q].length; k++) { a = T[q][k]; m = T[q][k + 1]; N[a].v.push(m, N[m].s - N[a].s); N[m].v.push(a, N[m].s - N[a].s); }
    }
    o = { N: N, T: T }; RESEAU.set(cle, o); return o;
  }

  /* le plus court chemin par les pistes : [{q, a, b}…] (de l’abscisse a à l’abscisse b de la piste q), ou null */
  function chemin(S, a, b) {
    var R = reseau(S), N = R.N, n = N.length, i, j, k, d, best = a.piste === b.piste ? abs(a.s - b.s) : 1e9, fin = -1, l = [], c;
    for (i = 0; i < n; i++) { N[i].d = N[i].q === a.piste ? abs(N[i].s - a.s) : 1e9; N[i].p = -1; N[i].vu = false; }
    for (;;) {
      j = -1; d = best; for (i = 0; i < n; i++) if (!N[i].vu && N[i].d < d) { d = N[i].d; j = i; }
      if (j < 0) break;
      N[j].vu = true;
      if (N[j].q === b.piste && d + abs(N[j].s - b.s) < best) { best = d + abs(N[j].s - b.s); fin = j; }
      for (k = 0; k < N[j].v.length; k += 2) { c = N[N[j].v[k]]; if (!c.vu && d + N[j].v[k + 1] < c.d) { c.d = d + N[j].v[k + 1]; c.p = j; } }
    }
    if (best > 1e8) return null;
    if (fin < 0) return [{ q: a.piste, a: a.s, b: b.s }];
    l.unshift({ q: b.piste, a: N[fin].s, b: b.s });
    for (j = fin; N[j].p >= 0; j = N[j].p) if (N[N[j].p].q === N[j].q) l.unshift({ q: N[j].q, a: N[N[j].p].s, b: N[j].s });
    l.unshift({ q: a.piste, a: a.s, b: N[j].s });
    return l;
  }

  /*
   * La ligne d’une mission, un point par mètre : L = {n, long, x, z, cap, k (courbure, rad/m), w (demi-largeur de la piste, 0 : hors piste)}.
   *   points  [[x, z] | 'x,z x,z …', …] depuis le coin nord-ouest ; vers [x, z] on suit les pistes ; une suite 'x,z x,z' : tout droit, en courbe douce
   *   L.en(s, o)   le point d’abscisse s, interpolé        L.proche(x, z, s, ar, av)   l’abscisse du point le plus proche, cherchée de s − ar à s + av
   */
  function ligne(S, points) {
    var X = [], Z = [], W = [], i, j, k, n, a, b, c, l, o = {}, pa, pb, t, m, f, g, h, e;
    points = points.reduce(function (r, q) { return r.concat(typeof q === 'string' ? q.split(' ').map(function (t) { t = t.split(','); return [+t[0], +t[1], 'droit']; }) : [q]); }, []);
    function pt(i) { i = borne(i, 0, points.length - 1); return [S.x0 + points[i][0], S.z0 + points[i][1]]; }
    function mets(x, z, w) { n = X.length; if (n && abs(X[n - 1] - x) + abs(Z[n - 1] - z) < 0.25) return; X.push(x); Z.push(z); W.push(w); }
    for (i = 0; i + 1 < points.length; i++) {
      a = pt(i); b = pt(i + 1); c = null;
      if (points[i + 1][2] !== 'droit') { pa = S.pistePres(a[0], a[1], ACCROCHE, {}); pb = S.pistePres(b[0], b[1], ACCROCHE, {}); c = pa && pb ? chemin(S, pa, pb) : null; }
      if (c) for (j = 0; j < c.length; j++) {
        l = c[j]; m = max(1, ceil(abs(l.b - l.a)));
        for (k = 0; k <= m; k++) { S.surPiste(l.q, l.a + (l.b - l.a) * k / m, o); mets(o.x, o.z, o.largeur / 2); }
      } else {                                                               /* hors piste : une courbe de Catmull et Rom, qui passe par les points donnés */
        f = i > 0 && points[i][2] === 'droit' ? pt(i - 1) : [2 * a[0] - b[0], 2 * a[1] - b[1]]; g = i + 2 < points.length && points[i + 2][2] === 'droit' ? pt(i + 2) : [2 * b[0] - a[0], 2 * b[1] - a[1]];
        if (X.length) { a = [X[X.length - 1], Z[Z.length - 1]]; }
        m = max(2, ceil(sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1]))));
        for (k = 0; k <= m; k++) {
          t = k / m; e = t * t; h = e * t;
          mets(0.5 * (2 * a[0] + (b[0] - f[0]) * t + (2 * f[0] - 5 * a[0] + 4 * b[0] - g[0]) * e + (3 * a[0] - f[0] - 3 * b[0] + g[0]) * h), 0.5 * (2 * a[1] + (b[1] - f[1]) * t + (2 * f[1] - 5 * a[1] + 4 * b[1] - g[1]) * e + (3 * a[1] - f[1] - 3 * b[1] + g[1]) * h), 0);
        }
      }
    }
    return ligneDe(X, Z, W);
  }
  /* un point tous les mètres, les carrefours arrondis, puis caps et courbures */
  function ligneDe(X, Z, W) {
    var n = X.length, C = [0], i, j = 0, k, m, t, x, z, w, L, u, a, b;
    for (i = 1; i < n; i++) C.push(C[i - 1] + sqrt((X[i] - X[i - 1]) * (X[i] - X[i - 1]) + (Z[i] - Z[i - 1]) * (Z[i] - Z[i - 1])));
    m = max(2, Math.round(C[n - 1])) + 1; x = new Float64Array(m); z = new Float64Array(m); w = new Float32Array(m);
    for (i = 0; i < m; i++) {
      t = C[n - 1] * i / (m - 1); while (j < n - 2 && C[j + 1] < t) j++;
      u = borne((t - C[j]) / (C[j + 1] - C[j] + 1e-9), 0, 1); x[i] = X[j] + (X[j + 1] - X[j]) * u; z[i] = Z[j] + (Z[j + 1] - Z[j]) * u; w[i] = u < 0.5 ? W[j] : W[j + 1];
    }
    for (k = 0; k < 3; k++) { a = x[0]; b = z[0]; for (i = 1; i < m - 1; i++) { t = x[i]; u = z[i]; x[i] = a * 0.25 + t * 0.5 + x[i + 1] * 0.25; z[i] = b * 0.25 + u * 0.5 + z[i + 1] * 0.25; a = t; b = u; } }
    L = { n: m, long: m - 1, x: x, z: z, w: w, cap: new Float32Array(m), k: new Float32Array(m) };
    for (i = 0; i < m; i++) L.cap[i] = capVers(x[min(m - 1, i + 1)] - x[max(0, i - 1)], z[min(m - 1, i + 1)] - z[max(0, i - 1)]);
    for (i = 0; i < m; i++) { a = max(0, i - 2); b = min(m - 1, i + 2); L.k[i] = cap180(L.cap[b] - L.cap[a]) * RAD / (b - a); }
    L.en = function (s, o) {
      s = borne(s, 0, m - 1); var i = min(m - 2, floor(s)), t = s - i;
      o.x = x[i] + (x[i + 1] - x[i]) * t; o.z = z[i] + (z[i + 1] - z[i]) * t; o.cap = (L.cap[i] + cap180(L.cap[i + 1] - L.cap[i]) * t + 360) % 360; o.k = L.k[i] + (L.k[i + 1] - L.k[i]) * t; o.w = w[i]; o.s = s;
      return o;
    };
    L.proche = function (px, pz, s, ar, av) {
      var i, i1 = min(m - 2, floor(s + av)), d = 1e18, r = s, ux, uz, t, dx, dz;
      for (i = max(0, floor(s - ar)); i <= i1; i++) {
        ux = x[i + 1] - x[i]; uz = z[i + 1] - z[i]; dx = px - x[i]; dz = pz - z[i]; t = borne((dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-9), 0, 1); dx -= t * ux; dz -= t * uz; dx = dx * dx + dz * dz;
        if (dx < d) { d = dx; r = i + t; }
      }
      L.d = sqrt(d);
      return r;
    };
    L.d = 0;                                                                 /* distance trouvée par le dernier appel de proche() */
    return L;
  }

  /* ================================================================== 3. les passages : portes à fanions et endroits où s’arrêter */

  var TR = [], MU = [];
  /* à quelle distance est le mur le plus proche (0 : dedans ; 99 : rien à moins de r) ; S.murs ne donne que des candidats, et les parapets n’ont pas de pied au sol */
  function versMur(S, x, z, r) {
    var n = S.murs ? S.murs(x, z, r, MU) : 0, i, m, c, s, u, v, d = 99;
    for (i = 0; i < n; i++) { m = MU[i]; if (m.air) continue; c = cos(m.cap * RAD); s = sin(m.cap * RAD); u = max(0, abs((x - m.x) * c + (z - m.z) * s) - m.l / 2); v = max(0, abs((x - m.x) * s - (z - m.z) * c) - m.L / 2); d = min(d, sqrt(u * u + v * v)); }
    return d < r ? d : 99;
  }
  /* un piquet peut-il tenir là ? ni tronc, ni mur, ni eau profonde */
  function libre(S, x, z, r) {
    if (S.troncs(x, z, r, TR) || versMur(S, x, z, r) < r || !S.dedans(x, z, 4)) return false;
    var e = S.eau(x, z), h = S.base(x, z);
    return e < -1e8 || e - h < 0.35;
  }
  /* pose un passage à l’abscisse s de la ligne, ou là où il est dit */
  function passage(S, L, p, s, etape) {
    var o = L.en(s, {}), P = { genre: p.g || 'porte', x: o.x, y: 0, z: o.z, cap: nb(p.cap, o.cap), largeur: nb(p.l, 0), rayon: nb(p.r, 0), duree: nb(p.d, 0), etat: 'avenir', s: s, etape: etape, n: 0, a: null, b: null, dit: p.dit || '', ton: p.ton || 'bien', def: p, reprise: null }, c, u, w;
    if (p.p && p.la) { P.x = S.x0 + p.p[0]; P.z = S.z0 + p.p[1]; }
    if (p.e) { c = P.cap * RAD; P.x += cos(c) * p.e; P.z += sin(c) * p.e; }
    P.y = S.hauteur(P.x, P.z, L.haut);
    if (P.genre === 'porte') {
      if (!P.largeur) P.largeur = max(3, 2 * o.w + 0.8);
      c = P.cap * RAD; u = cos(c) * P.largeur / 2; w = sin(c) * P.largeur / 2;
      P.a = { x: P.x - u, y: 0, z: P.z - w }; P.b = { x: P.x + u, y: 0, z: P.z + w }; P.a.y = S.hauteur(P.a.x, P.a.z, L.haut); P.b.y = S.hauteur(P.b.x, P.b.z, L.haut);
    } else if (!P.rayon) P.rayon = 4;
    return P;
  }
  /* des portes semées le long de la ligne, tous les « pas » mètres à peu près, là où les deux piquets tiennent debout */
  function semer(S, L, p, s0, s1, etape, sortie) {
    var n = max(1, Math.round((s1 - s0) / p.pas)), i, s, k, d, l, o = {}, c, u, w;
    for (i = 1; i < n; i++) {
      s = s0 + (s1 - s0) * i / n;
      for (k = 0; k < 13; k++) {
        d = s + (k & 1 ? -1 : 1) * ((k + 1) >> 1) * 1.5; L.en(d, o); l = nb(p.l, max(3, 2 * o.w + 0.8)); c = o.cap * RAD; u = cos(c) * l / 2; w = sin(c) * l / 2;
        if (libre(S, o.x - u, o.z - w, 0.35) && libre(S, o.x + u, o.z + w, 0.35) && libre(S, o.x, o.z, 0.9)) break;
      }
      sortie.push(passage(S, L, { g: 'porte', l: l }, k < 13 ? d : s, etape));
    }
  }
  /* où l’on repart après un passage : sur la ligne, un peu plus loin, à l’endroit le plus sage des six mètres qui suivent */
  function pointDeReprise(S, L, P) {
    var s, best = 1e9, bs = P.s, o = {}, c, a, b, e, r = P.def.rep;
    if (r) return { x: S.x0 + r[0], z: S.z0 + r[1], cap: r[2], s: P.s };
    for (s = P.s; s <= min(nb(P.max, L.long), P.s + 6); s += 1) {
      L.en(s, o); c = o.cap * RAD;
      a = S.base(o.x + cos(c), o.z + sin(c)) - S.base(o.x - cos(c), o.z - sin(c)); b = S.base(o.x + sin(c) * 1.2, o.z - cos(c) * 1.2) - S.base(o.x - sin(c) * 1.2, o.z + cos(c) * 1.2);
      e = S.eau(o.x, o.z); e = abs(a) * 1.4 + abs(b) + (s - P.s) * 0.02 + (e > -1e8 && e - S.base(o.x, o.z) > 0.2 ? 2 : 0) + S.troncs(o.x, o.z, 0.8, TR) * 3;
      if (e < best) { best = e; bs = s; }
    }
    L.en(bs, o);
    return { x: o.x, z: o.z, cap: o.cap, s: bs };
  }

  /* les roches du jeu, par leur nom : pays, longueur, hauteur, largeur (m). Leur rang change quand on en ajoute : on prend la plus ressemblante de celles qui sont là */
  var ROCHES = { arrondie: [0, 1.41, 0.97, 1.45], usee: [0, 2.05, 0.96, 1.10], dalle: [0, 2.21, 0.39, 1.55], bloc: [1, 2.06, 1.12, 2.64], chaos: [1, 2.16, 0.95, 1.78], plaque: [1, 1.92, 0.65, 1.52], 'lames-a': [0, 2.70, 1.51, 1.70], 'lames-b': [0, 2.16, 1.56, 1.44] };
  function roche(S, nom) {
    var r = ROCHES[nom], l = S.formes || [], i, f, d, best = 1e9, k = -1;
    for (i = 0; r && i < l.length; i++) { f = l[i]; d = (f.nature === r[0] ? 0 : 0.4) + abs(Math.log(f.a / r[1])) + abs(Math.log(f.b / r[2])) + abs(Math.log(f.c / r[3])); if (d < best) { best = d; k = i; } }
    return k;
  }
  /*
   * Les obstacles ajoutés, là où le terrain ne suffit pas : [{genre | forme (le nom d’une roche), p:[x, z] | s, e, cap, dy, a, b, c, nature}…]. p : depuis le coin de la
   * carte ; s, e : le long de la ligne et à droite d’elle (cap : alors relatif à la ligne). dy : enfoncé (< 0) ou relevé. Les hauteurs sont lues avant de rien poser.
   * genre 'table', la bosse à sauter des terrains de motocross : une montée, un dessus plat, une descente. Au pas, on passe par-dessus sans piquer du nez ; lancé, on
   * s’envole. a : largeur, b : hauteur, c : longueur de chaque pan, plat : longueur du dessus. Le bas des deux pans se cale sur le sol, si penché soit-il.
   */
  function table(S, t, x, z, cap, T) {
    var C = cos(cap * RAD), N = sin(cap * RAD), H = S.hauteur(x, z) + t.b, p = nb(t.plat, 1) / 2, d = p + t.c / 2;
    function bas(d) { var m = 1e9, e; for (e = -0.5; e <= 0.5; e += 0.25) m = min(m, S.hauteur(x + N * d + C * t.a * e, z - C * d + N * t.a * e)); return m - 0.03; }
    function piece(genre, d, l, y, c) { T.push({ genre: genre, x: x + N * d, y: y, z: z - C * d, cap: (c % 360 + 360) % 360, a: t.a, b: H - y, c: l, nature: t.nature }); }
    piece('rampe', -d, t.c, bas(-p - t.c), cap); if (p > 0) piece('bloc', 0, 2 * p + 0.04, bas(0), cap); piece('rampe', d, t.c, bas(p + t.c), cap + 180);
  }
  function poser(S, L, l, poses) {
    var i, t, o = {}, c, T = [], k;
    for (i = 0; i < l.length; i++) {
      t = l[i]; c = nb(t.cap, 0);
      if (t.s !== undefined) { L.en(t.s < 0 ? L.long + t.s : t.s, o); c += o.cap; o.x += cos(o.cap * RAD) * nb(t.e, 0); o.z += sin(o.cap * RAD) * nb(t.e, 0); } else { o.x = S.x0 + t.p[0]; o.z = S.z0 + t.p[1]; }
      if (t.genre === 'table') { table(S, t, o.x, o.z, c, T); continue; }
      k = t.forme ? roche(S, t.forme) : -1;
      T.push({ genre: t.forme ? (k < 0 ? 'dome' : 'forme') : t.genre, x: o.x, y: S.hauteur(o.x, o.z, L ? L.haut : undefined) + nb(t.dy, 0), z: o.z, cap: (c % 360 + 360) % 360, a: t.a, b: t.b, c: t.c, forme: k, nature: t.nature, noye: t.noye });
    }
    for (i = 0; i < T.length; i++) poses.push(S.poser(T[i]));
    return T;
  }

  /* ================================================================== 4. ce que l’on porte : foin, eau, colis fragile */

  /*
   * Le chargement vit de ce que ressent la machine : une force de côté, une bosse, un coup de frein. C.maj(v, dt) rend un message, ou rien.
   *   foin    des bottes sanglées ; en dévers ou en virage, elles glissent peu à peu, puis lâchent l’une après l’autre ; un grand choc les arrache
   *   eau     un bac ouvert : la surface balance (période propre du bac) ; ce qui passe par-dessus le bord est perdu
   *   colis   sur le dos du pilote : ses jambes amortissent quand il est debout ; chaque coup au-delà de ce qu’il supporte (en pesanteurs) l’abîme, à proportion
   */
  function chargement(d) {
    var C = { genre: d.genre, kg: d.kg, n: d.n, plein: d.n, sante: 1, penche: { x: 0, z: 0 }, tombees: [], place: d.place || 'arriere' };
    var ax = 0, az = 0, wx = 0, wz = 0, px = 0, py = 0, pz = 0, neuf = true, cote = 0, glisse = 0, repos = 0, choc = 0, gx = 0, gz = 0, pic = 0;
    /* litres au-dessus du bord, quand la surface penche de t (tangente) sur la longueur L ; b : ce qu’il reste jusqu’au bord. Si penchée qu’elle découvre le fond, à H sous le bord, l’eau qui tient encore dans l’angle y reste */
    function coin(t, L, l, b) {
      var T = abs(t), h = T * L / 2 - b, H = d.bac.max / 1000 / (d.bac.L * d.bac.l), e = h > 0 ? 500 * h * h / T * l : 0;
      return e > 0 && T * L > H ? borne(1000 * (H - b) * L * l - 500 * l * H * H / T, 0, e) : e;
    }
    C.maj = function (v, dt) {
      if (dt <= 0) return '';
      var S0 = 1 / dt, vx = v.v.x, vy = v.v.y, vz = v.v.z, c = v.cap * RAD, a, b, e, i, k, dit = '', t = v.tangage * RAD, r = v.roulis * RAD;
      if (neuf) { neuf = false; px = vx; py = vy; pz = vz; ax = gx = sin(r); az = gz = sin(t); }
      e = (vy - py) * S0; a = ((vx - px) * sin(c) - (vz - pz) * cos(c)) * S0; b = ((vx - px) * cos(c) + (vz - pz) * sin(c)) * S0; px = vx; py = vy; pz = vz;      /* m/s² : haut, avant, droite */
      e = borne(e, -60, 60); a = borne(a, -40, 40); b = borne(b, -40, 40);
      gz += (a / G + sin(t) - gz) * (1 - exp(-dt / 0.06)); gx += (-b / G + sin(r) - gx) * (1 - exp(-dt / 0.06));      /* pesanteur apparente : > 0, vers l’arrière ; > 0, vers la droite */
      if (d.genre === 'foin') {
        cote += (abs(gx) - cote) * (1 - exp(-dt / 0.25)); choc = 0;
        for (i = 0; i < v.evenements.length; i++) if (v.evenements[i].t === 'choc' || v.evenements[i].t === 'reception') choc = max(choc, v.evenements[i].force);
        repos -= dt; a = 0.22 + 0.05 * (C.plein - C.n);                      /* au-delà de vingt-cinq degrés (0,42), une botte glisse peu à peu sous sa sangle ; un écart bref ne fait rien */
        b = glisse; glisse = max(0, glisse + (cote > 0.42 ? cote - 0.42 : -0.03) * dt);
        if (C.n > 0 && b < 0.45 * a && glisse >= 0.45 * a) dit = 'Une botte glisse\u00a0: redressez';
        if (C.n > 0 && repos <= 0 && (glisse > a || choc > 2.6 + 0.4 * (C.plein - C.n) || v.retourne > 0.3)) {
          glisse = 0; C.n--; C.kg = d.kg * C.n / C.plein; repos = 1.2; C.sante = C.n / C.plein;
          C.tombees.push({ x: v.x - sin(c) * 1.3 + cos(c) * 0.7 * (gx > 0 ? 1 : -1), z: v.z + cos(c) * 1.3 + sin(c) * 0.7 * (gx > 0 ? 1 : -1), cap: v.cap + 40 });
          dit = C.n > 1 ? 'Une botte est tombée' : C.n ? 'Il n’en reste qu’une' : 'Plus une botte';
        }
      } else if (d.genre === 'eau') {
        /* la surface suit la pesanteur apparente, avec le balancement du bac, que ses cloisons amortissent */
        a = 2 * PI * 0.85; k = 2 * nb(d.bac.amorti, 0.22) * a; for (i = 0; i < 4; i++) { b = dt / 4; wx += (a * a * (gx - ax) - k * wx) * b; wz += (a * a * (gz - az) - k * wz) * b; ax += wx * b; az += wz * b; }
        C.penche.x = ax; C.penche.z = az;
        b = (d.bac.max - C.n) / 1000 / (d.bac.L * d.bac.l);                   /* du niveau au bord (m) ; ce qui dépasse en coin s’en va en deux dixièmes de seconde */
        e = coin(ax, d.bac.L, d.bac.l, b) + coin(az, d.bac.l, d.bac.L, b);
        if (v.retourne > 0.5) { C.n = max(0, C.n - 120 * dt); repos = 0; }
        else if (e > 0 && C.n > 0) {
          a = min(C.n, e * min(1, dt / 0.2)); C.n -= a; choc += a;
          if (choc > 6 && repos <= 0) { choc = 0; repos = 9; dit = 'L’eau passe par-dessus bord'; }
        }
        repos -= dt; C.kg = d.kg - d.n + C.n; C.sante = C.n / C.plein;
      } else {
        a = 1 - 0.55 * borne(v.pilote.debout, 0, 1); b = abs(e / G) * a; choc += (b - choc) * (1 - exp(-dt / 0.03));
        for (b = choc, i = 0; i < v.evenements.length; i++) if (v.evenements[i].t === 'choc') b = max(b, 0.45 * v.evenements[i].force);      /* heurter un arbre à dix kilomètres à l’heure : un bon coup dans le dos */
        repos -= dt; e = C.sante; k = pic;
        if (b > pic) { if (b > d.supporte) C.sante = max(0, C.sante - (b - max(pic, d.supporte)) * 0.5); pic = b; } else if (b < 0.5 * d.supporte) pic = 0;
        if (v.retourne > 0.5) C.sante = min(C.sante, 0.4);
        if (C.sante < e && (repos <= 0 || (e > 0.5) !== (C.sante > 0.5))) { repos = 6; dit = C.sante > 0.5 ? 'Le colis a cogné' : 'Le colis est bien cabossé'; }
        else if (k < 0.8 * d.supporte && pic >= 0.8 * d.supporte && C.sante === 1 && repos <= 0) { repos = 25; dit = 'C’était la limite pour le colis\u00a0: un peu moins vite'; }
        C.force = choc;
      }
      return dit;
    };
    C.vide = function () { return d.genre === 'eau' ? C.n < 0.1 * C.plein : d.genre === 'foin' ? !C.n : C.sante < 0.05; };      /* plus rien qui vaille d’être livré */
    C.neuve = function () { C.rendre({ n: d.n, kg: d.kg, sante: 1, tombees: [], glisse: 0 }); };
    C.garder = function () { return { n: C.n, kg: C.kg, sante: C.sante, tombees: C.tombees.slice(), glisse: glisse }; };
    C.rendre = function (g) { C.n = g.n; C.kg = g.kg; C.sante = g.sante; C.tombees = g.tombees.slice(); glisse = g.glisse; neuf = true; ax = az = wx = wz = choc = pic = 0; };
    return C;
  }

  /* un rival ne porte jamais la couleur du joueur : trop proche de la sienne, il court en vert vif */
  function livree(c, j) {
    var e = 0, k, d; for (k = 1; k < 6; k += 2) { d = parseInt(String(c).substr(k, 2), 16) - parseInt(String(j).substr(k, 2), 16); e += d * d; }
    return e < 3600 ? '#3f8f3c' : c;
  }

  /* ================================================================== 5. un conducteur : pour les rivaux, et pour les essais */

  /*
   * L’allure que la ligne permet à cette machine (m/s, un nombre par mètre) : virages, dévers, descentes, crêtes où l’on décollerait, largeur ; puis,
   * à rebours, de quoi freiner à temps. niveau 0..1 : du promeneur au pilote ; allant : la part de cette allure qu’il se permet (1 : toute).
   */
  function allures(S, L, id, niveau, plafond, allant) {
    var n = L.n, V = new Float32Array(n), H = new Float32Array(n), F = GG.sim.quadPhysique ? GG.sim.quadPhysique.VEHICULES[id] : null, i, a, b, c, p, k, t = 2.3 + 2.2 * niveau, m = min(nb(plafond, 99), (id === 'grillon' ? 12 : id === 'sanglier' ? 15 : 19) * (0.62 + 0.38 * niveau));
    for (i = 0; i < n; i++) H[i] = S.base(L.x[i], L.z[i]);
    for (i = 0; i < n; i++) {
      a = max(0, i - 2); b = min(n - 1, i + 2); p = (H[b] - H[a]) / (b - a); c = L.cap[i] * RAD;
      k = (S.base(L.x[i] - cos(c), L.z[i] - sin(c)) - S.base(L.x[i] + cos(c), L.z[i] + sin(c))) / 2 * (L.k[i] < 0 ? -1 : 1);      /* > 0 : relevé du bon côté */
      V[i] = min(m, sqrt(max(0.6, t * (L.w[i] > 0 ? 0.55 + 0.45 * min(1, L.w[i] / 1.5) : 0.8) + G * borne(k, -0.2, 0.1)) / max(0.004, abs(L.k[i]))));      /* moins vite là où l’on n’a pas la place de s’écarter */
      if (p < -0.16) V[i] = min(V[i], 7.5 + 2 * niveau - 14 * (-p - 0.16)); if (p > 0.30) V[i] = min(V[i], 6);
      if (abs(k) > 0.2) V[i] = min(V[i], 4 - 7 * (abs(k) - 0.2));
      a = max(0, i - 3); b = min(n - 1, i + 3); if (b - a === 6) { k = (2 * H[i] - H[a] - H[b]) / 9; if (k > 0.004) V[i] = min(V[i], sqrt((0.75 + 0.5 * niveau) * G / k)); }      /* la crête : pas plus vite que la pesanteur ne ramène au sol */
      if (L.w[i] > 0) V[i] = min(V[i], (2.2 + 8 * L.w[i]) * (0.68 + 0.32 * niveau)); else V[i] = min(V[i], 4.5 + 2 * niveau);
      V[i] = max(V[i], 1.6);
    }
    for (i = n - 2; i >= 0; i--) V[i] = min(V[i], sqrt(V[i + 1] * V[i + 1] + 2 * max(0.8, 1.5 + 1.3 * niveau + G * (H[i + 1] - H[i]))));
    a = nb(allant, 1) * (F && F.genre === 'buggy' ? 0.96 : 1); if (a !== 1) for (i = 0; i < n; i++) V[i] = max(1.5, V[i] * a);
    return V;
  }

  /*
   * À l’arrêt, le frein tenu passe la marche arrière : c’est ainsi que recule un joueur, et une machine plantée recule aussitôt. Qui veut seulement tenir
   * garde la pédale du frein pour ce qu’elle est, en demandant lui-même la marche arrière (sans gaz, elle ne fait rien) ; et les deux pédales ensemble,
   * pour partir en côte, c’est le frein de parking. À appeler une fois j rempli, juste avant quadPhysique.aider.
   */
  function tenir(v, j) {
    var a = abs(v.vitesse); j.parking = false;
    if (j.arriere || !(j.freins > 0.05) || a > 1.1) return j;
    if (j.gaz > 0.05 && a < 0.45) { j.freins = 0; j.parking = true; } else { j.gaz = 0; j.arriere = true; }
    return j;
  }

  /*
   * Jusqu’où s’écarter de la ligne, à gauche (L.bg) et à droite (L.bd), un nombre par mètre : avant qu’une roue ne monte au talus ou ne parte dans le vide (treize degrés de
   * dévers) ; et, là où la piste est étroite, jusque sur le bas-côté s’il est libre : ni tronc, ni roche, ni mur. C’est là que se range un pilote poli.
   */
  function bords(S, L) {
    var n = L.n, h = [], i, j, k, c, u, w, l, x, z; L.bg = new Float32Array(n); L.bd = new Float32Array(n);
    for (i = 0; i < n; i += 2) {
      c = L.cap[i] * RAD; u = cos(c) / 2; w = sin(c) / 2; for (k = -5; k <= 5; k++) h[k + 5] = S.base(L.x[i] + u * k, L.z[i] + w * k);
      for (j = -1; j < 2; j += 2) {
        for (k = 1; k < 5 && abs(h[5 + j * (k + 1)] - h[5 + j * (k - 1)]) < 0.24; k++) {
          if (L.w[i] <= 0 || L.w[i] > 1.75 || k / 2 < L.w[i] - 0.6) continue;
          x = L.x[i] + u * j * k; z = L.z[i] + w * j * k; if (S.troncs(x, z, 0.85, TR) || S.hauteur(x, z) - S.base(x, z) > 0.18 || versMur(S, x, z, 0.9) < 0.9) break;
        }
        l = j < 0 ? L.bg : L.bd; l[i] = l[min(n - 1, i + 1)] = k > 4 ? 2.2 : k > 1 ? (k - 1) / 2 - 0.2 : 0.15;
      }
    }
  }
  /*
   * C = conducteur(S, L, id, {niveau, ecart, V}) ; C.agir(v, j, dt) remplit j comme le ferait un joueur : il vise un point devant lui sur la ligne et
   * tient l’allure. C.s : où il en est. Il ne sait rien de plus qu’un humain qui connaît la piste.
   */
  function conducteur(S, L, id, o) {
    o = o || {};
    var F = GG.sim.quadPhysique.VEHICULES[id], Fl = F.gabarit.L, Fg = F.gabarit.l, E = F.essieux[1] - F.essieux[0], B = F.braquage * RAD, p = {}, C = { rang: nb(o.niveau, 0.6), s: nb(o.s, 0), ecart: nb(o.ecart, 0), V: o.V || allures(S, L, id, nb(o.niveau, 0.6), o.plafond, o.allant), cumul: 0.1, but: 0, err: 0, vit: 0, elan: 0, cote: 0, suivi: 0, courtois: !!o.courtois, doux: nb(o.doux, 0), pied: 0, frein: 0, prise: 0, part: 1 };      /* part : ce qu’il prend, en ce moment, de l’allure que donne V */
    /* de l’angle de roue voulu à la place du guidon : la conversion inverse de l’aide à la conduite */
    C.volant = function (a, vit) { var x = min(B, atan(E * 0.45 * G / (vit * vit + 0.8)) + 3.2 * RAD * lisse(2, 8, abs(vit))); return borne((a < 0 ? -1 : 1) * pow(min(1, abs(a) / x), 0.8), -1, 1); };
    C.viser = function (v, x, z) { var e = cap180(capVers(x - v.x, z - v.z) - v.cap), d = max(1.2, sqrt((x - v.x) * (x - v.x) + (z - v.z) * (z - v.z))); C.err = e; return C.volant(atan2(2 * E * sin(borne(e, -90, 90) * RAD), d), v.vitesse); };
    /* tenir une allure : la pente se compense d’avance, aux gaz comme aux freins ; au pas, on insiste sans s’énerver, et l’on relâche dès que ça vient */
    C.gaz = function (v, j, but, dt) {
      if (C.doux) {                                                          /* un chargement, une remorque : c’est l’accélération que l’on tient, et rien de brusque */
        var q = but - v.vitesse, b = borne(0.55 * q, -C.doux, 0.75 * C.doux); C.but = but; C.elan += ((v.vitesse - C.vit) / max(dt, 1e-3) - C.elan) * (1 - exp(-dt / 0.15)); C.vit = v.vitesse;
        if (but < 0.05 && abs(v.vitesse) < 0.4) { C.pied = 0; C.frein = min(1, C.frein + 1.5 * dt); } else {
          b -= C.elan; C.pied = borne(C.pied + borne(0.22 * b, -0.7, abs(v.vitesse) < 0.3 ? 0.35 : 0.22) * dt, 0, 0.8);
          C.frein = borne(C.frein + (C.pied < 0.02 && b < 0 && q < 0.15 ? borne(-0.20 * b, 0, 0.6) : borne(-0.35 * b, -0.9, 0)) * dt, 0, 0.7); if (C.frein > 0.02) C.pied = 0;
        }
        j.gaz = C.pied; j.freins = C.frein;
        if (v.vitesse > 1) C.prise = 0;
        if (but > 0.3 && v.vitesse < 0.12) {                                 /* en côte, on ne lâche le frein que lorsqu’elle tire */
          if (v.vitesse < -0.06 && j.freins < 0.5) C.prise = min(0.7, C.pied + 0.10);      /* jamais plus que ce que donne le pied, sans quoi il garderait les deux pédales pour toujours */
          if (C.pied < max(C.prise, 0.12 + 3 * max(0, sin(v.tangage * RAD)))) { j.freins = 0.7; C.pied += 0.25 * dt; }
        }
        return q;
      }
      var e = but - v.vitesse, t = sin(v.tangage * RAD), a = borne(1.4 * e, -4.5, 2.5) + G * t, L = v.boite.gamme === 'L', pas = but < 3.2; C.but = but;
      C.elan += ((v.vitesse - C.vit) / max(dt, 1e-3) - C.elan) * (1 - exp(-dt / 0.08)); C.vit = v.vitesse;
      C.cumul = borne(C.cumul + borne(e, -2, pas ? 0.9 : 1.5) * 0.35 * dt, 0, L ? 0.62 : 0.8); if (e < 0) C.cumul *= 1 - min(1, (pas ? 2.5 : 1.8) * dt);
      j.gaz = borne((C.cumul + 0.28 * e + 0.55 * max(0, t)) * (L ? 0.7 : 1) - (pas ? 0.09 * max(0, C.elan - 1.2) : 0), 0, 1); j.freins = 0;      /* en courte, le couple est doublé */
      if (e < -0.35 && a < -0.9) { j.gaz = 0; j.freins = borne((-a - 0.9) / 6, 0, 1); C.cumul *= 1 - min(1, 3 * dt); }
      else if (pas && e < -0.9) { j.gaz = 0; j.freins = borne(-0.12 * e, 0, 0.4); }
      return e;
    };
    /*
     * Les autres machines, [{v, s : où elle en est sur la ligne}]. Il passe là où c’est large et droit ; sinon il reste derrière, sans pousser. Et s’il a, lui, quelqu’un
     * sur les talons, et pas un plus lent qu’il vient de passer, il serre à droite, sur le bas-côté s’il le faut, et lève un peu le pied (C.courtois) : c’est la règle des
     * rallyes-raids, et la seule façon de doubler sur un chemin. Règle C.ecart ; rend l’allure à ne pas dépasser (m/s). « ou » : son écart de croisière.
     */
    function cote(v, s) { L.en(s, p); var k = p.cap * RAD; return (v.x - p.x) * cos(k) + (v.z - p.z) * sin(k); }      /* à combien de mètres à droite de la ligne */
    C.doubler = function (v, autres, ou, dt) {
      var vit = max(0, v.vitesse), i, b, u, q, e = cote(v, C.s), l = false, k = false, d = 99, eb = 0, vb = 0, mg = 9, md = 9, bg = 9, bd = 9, but = ou, suivi = false, droit = true, epingle = false, g = Fl + 0.5, r = 99;
      C.attend = false; if (!L.bg) bords(S, L);
      for (i = 0; i < autres.length; i++) {
        b = autres[i]; if (!b.v || b.v === v) continue;
        u = b.s - C.s; if (u > 6 + 1.6 * vit || u < -7 - 0.5 * vit) continue;
        q = cote(b.v, b.s); if (abs(q) > (p.w > 0 ? p.w : 2.5) + 1.2) continue;      /* sorti de la piste : il ne gêne personne, et l’on ne le suit pas */
        if (u < 0.6 && !(b.C && b.C.rang < C.rang)) suivi = true; if (u > -3.4 && u < d) { d = u; eb = q; vb = b.v.vitesse; }      /* passée d’une longueur et demie, pas avant : on ne se rabat pas sur elle */
      }
      for (i = -3; i <= max(15, 6 + 1.4 * vit); i += 3) {                      /* jamais dans une épingle, ni juste avant : on n’y tient pas à deux de front, et l’on s’y emmêlerait */
        L.en(C.s + i, p); if (i >= 0 && i < 13) { q = floor(p.s); mg = min(mg, p.w > 0 ? p.w : 2.5); bg = min(bg, L.bg[q]); bd = min(bd, L.bd[q]); }
        if (abs(p.k) > 0.11) epingle = true; else if (i >= 0 && i <= 6 + 1.4 * vit && abs(p.k) * vit * vit > 2.6) droit = false;
      }
      if (epingle) { droit = suivi = false; if (C.suivi > 0) C.suivi = 0; }
      md = max(0.15, mg - Fl / 2 - 0.05); mg = min(md, max(0.15, bg)); md = min(md, max(0.15, bd)); bg = max(mg, bg); bd = max(md, bd);      /* mg, md : en restant sur la piste ; bg, bd : le bas-côté compris */
      q = min(bd, max(md, g + 0.3 - mg));                                      /* là où il se range : de quoi laisser passer une machine à sa gauche */
      C.suivi = !C.courtois ? 0 : suivi ? C.suivi + dt : C.suivi > 0 ? max(0, C.suivi - 2 * dt) : min(0, C.suivi + dt); if (C.suivi > 7) C.suivi = -4;      /* il ne passe pas ? tant pis, on repart */
      if (d > 90) { C.cote = 0; if (C.suivi > 0.4) but = q; }
      else if (d < 2.6) { C.cote = e < eb ? -1 : 1; but = eb + C.cote * (g + 0.2); }      /* côte à côte : chacun de son côté, et l’on finit */
      else {
        if (droit || C.cote && d < 6) { l = eb - g >= -min(bg, mg + 0.4); k = eb + g <= min(bd, md + 0.4); }      /* la place à gauche, la place à droite */
        C.cote = l && k ? C.cote || (abs(eb - e) > 0.15 ? (eb > e ? -1 : 1) : ou > 0 ? 1 : -1) : l ? -1 : k ? 1 : 0;
        but = C.cote ? eb + C.cote * (g + 0.2) : C.courtois ? md : 0;
      }
      C.ecart += borne(borne(but, -bg, bd) - C.ecart, -1.4 * dt, 1.4 * dt);      /* sans coup de volant : lancé en travers, on finit dans le talus d’en face */
      if (d < 90 && d > 0.6 && (!C.cote || abs(eb - e) < g - 0.15)) r = max(0, vb + 0.7 * (d - Fg - 1 - 0.2 * vit));
      if (epingle && d > 0 && d < 2.6) r = min(r, max(0, 0.6 * vb));           /* de front à l’entrée d’une épingle : le dernier des deux laisse passer l’autre */
      C.attend = r < 0.8;
      if (C.suivi > 1 && q + mg > g) r = min(r, max(2.6, 0.55 * C.but));
      return r;
    };
    /* plafond : ce que la situation permet, en plus de la ligne (m/s) */
    C.agir = function (v, j, dt, plafond) {
      var vit = max(0, v.vitesse), d = borne(1.9 + 0.48 * vit, 2.2, 11), c, k;
      C.s = max(C.s - 2, L.proche(v.x, v.z, C.s, 3, 4 + 3 * vit * max(dt, 0.02) + 4));
      L.en(C.s, p); c = p.cap * RAD; k = (v.x - p.x) * cos(c) + (v.z - p.z) * sin(c) - C.ecart;      /* de combien on est à droite de là où l’on voudrait être : en dévers, on vise au-dessus */
      L.en(C.s + d, p); c = p.cap * RAD; k = C.ecart - borne(0.8 * k, -0.9, 0.9); j.direction = C.viser(v, p.x + cos(c) * k, p.z + sin(c) * k);
      d = min(L.n - 1, floor(C.s + 0.2 * vit)); c = C.V[d]; for (k = min(L.n - 1, floor(C.s + 0.7 * vit)); k > d; k--) c = min(c, C.V[k]); if (abs(C.err) > 28) c = min(c, 3.2);
      C.gaz(v, j, min(max(min(c, 1.5), c * C.part), nb(plafond, 99)), dt);
      j.arriere = false;
      return j;
    };
    return C;
  }

  /* ================================================================== 6. la mission en cours */

  var BALADE = { id: null, genre: 'balade', etapes: [], buts: [] };
  var COINS = { barnabe: [-15360, -12288], esterel: [-23040, 16896], esteron: [-4608, -19968] };
  /* ce qu’il faut dire au sol avant même que la mission existe (en coordonnées du monde) */
  function sol(id) {
    var li = id && typeof id === 'object' ? id.libre || id : null, D = li ? (li.jeu === 'balade' ? null : DEFS[li.parcours]) : DEFS[id];
    if (!D || !D.carte) return null;
    var c = COINS[D.carte], q = D.sol || {}, f = function (l) { return (l || []).map(function (t) { return { x: t.x + c[0], z: t.z + c[1], r: t.r, L: t.L, cap: t.cap, fond: t.fond }; }); }, l = f(q.degage).concat(couloir(D, c));
    if (!l.length && !q.bourbiers) return null;
    l = { degage: l, bourbiers: f(q.bourbiers) }; if (q.humidite) l.humidite = q.humidite; if (q.gras) l.gras = q.gras; return l;      /* plus trempé que ne le dit le ciel, et gras */
  }
  /*
   * Là où la ligne quitte les pistes, on a fait le ménage : une roche semée au hasard n’a rien à faire sous les roues, et la difficulté ne doit pas changer le jour où l’on
   * redessine les roches. Un rond par mètre, de la largeur de la machine. Les vraies marches, les vraies dalles restent : elles sont dans le relief. À l’école, on élargit : sept
   * mètres de chaque côté sans une roche ; un débutant ne suit pas la ligne au mètre près, et une pierre cachée dans l’herbe ne lui apprend rien.
   */
  function couloir(D, c) {
    var l = D.ligne || [], r = [], i, k, L, a = null, S = { x0: c[0], z0: c[1] }, F = GG.sim.quadPhysique && GG.sim.quadPhysique.VEHICULES[D.vehicule], g = (F ? F.gabarit.L / 2 : 0.6) - 0.15;
    for (i = 0; i < l.length; i++) {
      if (typeof l[i] !== 'string') { a = l[i]; continue; }
      L = ligne(S, a ? [a, l[i]] : [l[i]]); for (k = 0; k < L.n; k++) { r.push({ x: L.x[k], z: L.z[k], r: g }); if (D.genre === 'ecole' && !(k % 3)) r.push({ x: L.x[k], z: L.z[k], r: 7, roches: true }); }
      a = l[i].split(' ').pop().split(',').map(Number);
    }
    return r;
  }
  /* l’étoile de temps : 1,3 fois le temps du conducteur simulé, 1,15 sur les spéciales, arrondi à la dizaine de secondes ; et ce qu’on en dit */
  function argent(id) { return TEMPS[id] ? ceil(TEMPS[id] * (DEFS[id].genre === 'chrono' ? 0.115 : 0.13)) * 10 : 0; }
  /* là où le temps compte : une étoile de temps, une spéciale, une zone. Ailleurs, pas de chrono à l’écran, et pas de temps d’or */
  function chronometre(D) { return D.genre === 'chrono' || D.genre === 'trial' || D.buts.some(function (b) { return b.temps; }); }
  function texteBut(id, b) {
    var s = argent(id), m = floor(s / 60); s -= m * 60; s = m ? m + (s ? '\u00a0min\u00a0' + s : m > 1 ? '\u00a0minutes' : '\u00a0minute') : s + '\u00a0secondes';
    return (b.t ? b.t.replace('%', s) : 'En moins de ' + s).replace('de 1\u00a0minute', 'd’une minute');
  }
  function creer(qui, S, o) {
    o = o || {};
    var li = qui && typeof qui === 'object' ? qui.libre || qui : null, D = li ? (li.parcours && li.jeu !== 'balade' ? DEFS[li.parcours] : BALADE) : DEFS[qui];
    if (!D || D.carte && D.carte !== S.id) return null;
    var id = o.vehicule || li && li.vehicule || D.vehicule || 'sanglier', F = GG.sim.quadPhysique.VEHICULES[id], FL = F.gabarit.L / 2, Fl = F.gabarit.l / 2, P = [], L = null, i, j, k, e, p, q, s, x, z;
    var poses = [], pierres = [], TOMBEES = [], px = 0, pz = 0, neuf = true, coupees = 0, loin = 0, aTerre = false, dTerre = 0, sChute = -99, memes = 0, tEau = 0, enEau = false, tPierre = 0, prevenu = false, horloge = 0, tHors = 0, tPiste = 0, tArret = 0, tRecul = 0, dRecul = 0, enRecul = false, tRacle = 0, tLeve = 0, tChoc = 0, tChute = 0, tDuree = 0, tEtape = 0, tLoin = 0, tOubli = 0, dehors = false, immobile = false, PI = {}, PV = {}, quand = -99, parole = 0, dernier = '', boite = null, SUITE = '', DES = [], ZERO = [0, 0], MSG = { texte: '', ton: '', duree: 0 }, vu = 0, contact = 0, pousse = 0, VERS = [0, 0];
    var TROP = D.genre === 'trial' ? 3 : 2, NOTES = [], iNote = 0, CONSEILS = [], TEXTE = D.etapes.length ? D.etapes[0].t : '';

    /* ---- la ligne, les obstacles posés, les passages */
    if (D.ligne) { L = ligne(S, D.ligne); L.haut = D.pont ? 1e9 : undefined; }      /* sans altitude, le sol rend la rivière, sous le tablier : juste pour qui passe dessous */
    if (D.objets) pierres = poser(S, L, D.objets, poses);
    s = 0;
    for (i = 0; L && i < D.etapes.length; i++) {
      e = D.etapes[i];
      for (j = 0; e.pts && j < e.pts.length; j++) {
        p = e.pts[j];
        if (p.g === 'semis') { P.push({ semis: p, etape: i }); continue; }
        if (p.p) { s += nb(p.loin, 0); x = L.proche(S.x0 + p.p[0], S.z0 + p.p[1], s, 0, nb(p.dans, 1e9)); if (p.dans === undefined) { for (q = s; q < L.long; q += 1) if (abs(L.x[floor(q)] - S.x0 - p.p[0]) + abs(L.z[floor(q)] - S.z0 - p.p[1]) < L.d + 3) { x = L.proche(S.x0 + p.p[0], S.z0 + p.p[1], q, 0, 8); break; } } s = x; }
        else if (p.s !== undefined) s = p.s < 0 ? L.long + p.s : p.s;
        if (p.g === 'chicane') { for (q = 0; q < p.n; q++) P.push(passage(S, L, { l: p.l, e: q & 1 ? -p.e : p.e, v: p.v, chicane: q + 1 }, s + q * p.pas, i)); s += (p.n - 1) * p.pas; continue; }
        P.push(passage(S, L, p, s, i));
      }
    }
    for (i = P.length - 1; i >= 0; i--) if (P[i].semis) {
      e = []; semer(S, L, P[i].semis, i ? P[i - 1].s : 0, i + 1 < P.length ? P[i + 1].s : L.long, P[i].etape, e); e.unshift(i, 1); P.splice.apply(P, e);
    }
    var M = {
      id: D.id, carte: S.id, genre: D.genre, vehicule: id, libre: !!li, ligne: L,
      depart: null, reprise: null, etat: 'encours', cause: '', etapes: [], etape: 0, portes: [], zones: [], passages: P, passage: 0, cible: null, objectifs: [], or: 0, argent: 0,
      temps: 0, penalites: 0, distance: 0, parti: false, dt: 0, ancres: null, compte: nb(D.compte, 0), avance: 0, fait: 0, sansSecours: D.sansSecours > 0,
      n: { chocs: 0, talons: 0, touches: 0, ventre: 0, racle: 0, reculs: 0, arrets: 0, cales: 0, tonneaux: 0, hors: 0, levees: 0, fond: 0, frein: 0, patine: 0, air: 0, vmax: 0, treuil: 0, reprises: 0, portes: 0, manquees: 0, fautes: 0, contacts: 0, accoups: 0, place: 1, vues: 0, dors: 0, chutes: 0, essai: 0, leve: 0, loin: 0, eau: 0 },
      charge: D.charge ? chargement(D.charge) : null, autres: [], autre: null, adversaires: [], place: 1
    }, N0 = M.n, CIBLE = { x: 0, y: 0, z: 0, genre: '', distance: 0 };
    if (D.id) { M.argent = argent(D.id); if (chronometre(D)) M.or = ORS[D.id] || 0; }
    if (L && D.notes) for (i = 0, s = 0; i < D.notes.length; i++) { q = D.notes[i]; if (q.p) { L.d = 99; s = L.proche(S.x0 + q.p[0], S.z0 + q.p[1], s + nb(q.loin, 0), 0, nb(q.dans, 1e9)); } else s = q.s; NOTES.push({ s: s, t: q.t, ton: q.ton, d: q.p ? L.d : 0 }); }
    M.notes = NOTES;
    if (D.ancres) M.ancres = D.ancres.map(function (t) { var q = L.en(t.s, {}), c = q.cap * RAD, x = q.x + cos(c) * t.e, z = q.z + sin(c) * t.e; return { x: x, y: S.base(x, z) + nb(t.dy, 0.5), z: z }; });
    for (i = 0; i < P.length; i++) {
      p = P[i]; if (p.genre === 'porte') M.portes.push(p); else M.zones.push(p);
      p.n = p.genre === 'porte' ? M.portes.length : M.zones.length; p.reprise = pointDeReprise(S, L, p);
    }
    for (i = 0; i < D.etapes.length; i++) M.etapes.push({ texte: D.etapes[i].t, fin: 0 });
    for (i = 0; i < P.length; i++) M.etapes[P[i].etape].fin = i + 1;
    for (i = 1; i < M.etapes.length; i++) if (!M.etapes[i].fin) M.etapes[i].fin = M.etapes[i - 1].fin;
    M.objectifs.push({ texte: 'Mission accomplie', tenu: null }); for (i = 0; i < D.buts.length; i++) M.objectifs.push({ texte: texteBut(D.id, D.buts[i]), tenu: null });

    /* ---- le départ */
    if (D.grille) { L.en(D.grille[0], PI); k = PI.cap; x = PI.x + cos(k * RAD) * D.grille[1]; z = PI.z + sin(k * RAD) * D.grille[1]; }
    else if (D.depart) { x = D.depart[0] + S.x0; z = D.depart[1] + S.z0; k = D.depart[2]; if (k === undefined) k = L.cap[0]; }
    else if (L) { x = L.x[0]; z = L.z[0]; k = L.cap[1]; }
    else { q = S.departs[0]; for (i = 0; i < S.departs.length; i++) if (S.departs[i].id === (li && li.depart)) q = S.departs[i]; x = q.x; z = q.z; k = q.cap; }
    M.depart = { x: x, z: z, cap: k, mode: F.motrices === '4' ? D.mode || '4rm' : '2rm', gamme: D.gamme || 'H' };
    M.reprise = { x: x, z: z, cap: k, vitesse: 0, mode: M.depart.mode, gamme: M.depart.gamme, etape: 0, s: 0 };
    if (L && (D.depart || D.grille)) M.reprise.s = M.avance = M.fait = loin = L.proche(x, z, 0, 0, 60);

    /* ---- les autres véhicules : celui qu’on dépanne, ceux que l’on court */
    if (D.autre) {
      M.autre = { role: 'panne', nom: D.autre.nom, id: D.autre.id, couleur: D.autre.couleur, x: S.x0 + D.autre.p[0], z: S.z0 + D.autre.p[1], cap: D.autre.cap, detail: 'leger', charge: 0, v: null, fenetre: null, accroche: false, ordres: { direction: 0, gaz: 0, freins: 1, mode: '2rm', gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, parking: true, neutre: true, arriere: false } };
      M.autres.push(M.autre);
    }
    if (D.rivaux) for (i = 0; i < D.rivaux.length; i++) {
      q = D.rivaux[i]; L.en(q.s, PI); k = PI.cap * RAD;
      p = { role: 'rival', nom: q.nom, id: q.id || id, couleur: livree(q.couleur, o.couleur), devant: true, vu: false, x: PI.x + cos(k) * q.e, z: PI.z + sin(k) * q.e, cap: PI.cap, detail: 'leger', charge: 0, v: null, fenetre: null, niveau: q.niveau, C: null, arrive: 0, rang: 0, coince: 0, secours: 0, ordres: {}, joueur: { direction: 0, gaz: 0, freins: 1, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: false } };
      p.C = conducteur(S, L, p.id, { niveau: q.niveau, allant: q.fond || q.allant, s: q.s, ecart: q.e, courtois: true }); p.e0 = q.e; p.s = q.s; p.tenue = p.C.part = q.fond ? q.allant / q.fond : 1; M.autres.push(p); M.adversaires.push(p);
    }

    /* ================= ce que l’on dit : une phrase à la fois, jamais deux fois la même en sept secondes. Ce qu’il faut faire ensuite laisse le temps de lire ce qui vient d’être dit */
    function mettre(texte, ton, duree) {
      if (!texte || texte === dernier && horloge - quand < 7) return false;
      dernier = texte; quand = horloge; MSG.texte = texte; MSG.ton = ton || 'info'; MSG.duree = duree || 3; boite = MSG; return true;
    }
    function dire(texte, ton, duree) { if (mettre(texte, ton, duree)) parole = horloge + (ton === 'compte' ? 1 : borne(MSG.duree, 2, 3)); }
    function parler() {
      var q;
      if (horloge < parole) return;
      if (SUITE) { q = SUITE; SUITE = ''; if (mettre(q, 'etape', 4)) parole = horloge + 2.5; }
      else if (iNote < NOTES.length && M.avance >= NOTES[iNote].s) { q = NOTES[iNote++]; if (M.avance < q.s + 60 && L.d < 15) dire(q.t, q.ton || 'info', 3.5); }      /* un mot du pays, là où il a un sens */
      else if (TOMBEES.length && !aTerre) dire(TOMBEES.shift(), 'info', 3);                               /* une étoile vient de tomber : dit une fois, après ce qui l’a fait tomber, et sur ses roues */
    }
    M.message = function (texte, ton, duree) { if (texte) { dire(texte, ton, duree); return null; } var b = boite; boite = null; return b; };

    function fauter(genre, texte, n) {
      N0[genre]++; if (!D.faute) return false;
      n = n || 1; N0.fautes += n; M.penalites += n * D.faute; dire(texte + '\u00a0: + ' + n * D.faute + ' s', 'attention', 2.5); return true;
    }
    /* une chute : elle se compte une fois, comme un choc, et coûte ce que coûte une faute */
    function chute() {
      if (tChute <= 0) {
        N0.chocs++; tChoc = 2; N0.chutes++; if (D.faute) { N0.fautes++; M.penalites += D.faute; } dire(D.faute ? 'Couché, + ' + D.faute + ' s\u00a0: remettez-vous sur vos roues' : 'Couché\u00a0: remettez-vous sur vos roues', 'attention', 4);
        if (abs(M.avance - sChute) < 12) memes++; else { memes = 1; sChute = M.avance; }
      }
      tChute = 5; aTerre = true; dTerre = M.distance;
    }
    /* se faire reposer, c’est reculer : cela se compte comme un recul, et coûte une faute en trial. Pas deux fois : juste après une chute, c’est la chute qui a coûté */
    function payer() {
      var du = aTerre; aTerre = false; tChute = 0;                           /* sur ses roues : la prochaine chute en sera une autre */
      if (D.genre !== 'trial') N0.reculs++; else if (!du && M.passage > 0) fauter('reculs', 'Reprise');
    }
    function prochaine() {
      var p = P[M.passage], e = D.etapes[M.etape];
      if (p && p.etape === M.etape) { p.etat = 'prochaine'; CIBLE.x = p.x; CIBLE.y = p.y; CIBLE.z = p.z; CIBLE.genre = p.genre; M.cible = CIBLE; }
      else if (e && e.vers === 'autre' && M.autre) { CIBLE.x = M.autre.v ? M.autre.v.x : M.autre.x; CIBLE.z = M.autre.v ? M.autre.v.z : M.autre.z; CIBLE.y = S.base(CIBLE.x, CIBLE.z); CIBLE.genre = 'vehicule'; M.cible = CIBLE; }
      else M.cible = null;
    }
    /* presque : à côté, mais de peu ; on continue, et l’on repartira d’ici */
    function franchir(p, etat, v, j, presque) {
      p.etat = etat; M.passage++; vu = coupees = 0; tDuree = tOubli = 0;
      if (etat !== 'manquee' || presque) { q = p.reprise; M.reprise.x = q.x; M.reprise.z = q.z; M.reprise.cap = q.cap; M.reprise.s = q.s; M.reprise.etape = M.etape; if (j) { M.reprise.mode = j.mode; M.reprise.gamme = j.gamme; } }
      if (etat !== 'manquee') { if (p.genre === 'arret' && p.dit) N0.vues++; dire(p.dit, p.ton, p.genre === 'arret' ? 4 : 2.5); }      /* un point de vue est un arrêt qui a quelque chose à dire ; l’arrivée n’en est pas un */
      avancer(v, j);
    }
    /* l’étape est-elle finie ? la suivante commence, et le dit */
    function avancer(v, j) {
      var e, n = 0;
      while (M.etape < D.etapes.length && n++ < 9) {
        e = D.etapes[M.etape]; if (M.passage < M.etapes[M.etape].fin || e.attend && !(v && e.attend(M, v, j || {}, S, tEtape))) break;
        if (e.fin) e.fin(M, v, j);
        M.etapes[M.etape].texte = e.t; M.etape++; tEtape = dRecul = 0; CONSEILS.length = 0; M.sansSecours = D.sansSecours > M.etape; if (dernier === TEXTE) parole = min(parole, horloge); e = D.etapes[M.etape]; TEXTE = e ? e.sinon && e.sinon.si(M) ? e.sinon.t : e.t : ''; if (e) M.etapes[M.etape].texte = TEXTE; SUITE = TEXTE;
      }
      if (M.etape >= D.etapes.length && D.etapes.length) finir('gagne');
      else prochaine();
    }
    /* les conseils d’une étape, [{t, d (s), si(M, v, j, S)}] : dits quand leur raison dure depuis d secondes ; le bandeau les garde tant qu’elle tient, et ils ne reviennent pas avant vingt secondes */
    function conseiller(v, j, dt) {
      var e = D.etapes[M.etape], l = e && e.conseils, i, c, dit = '';
      M.souffle = ''; if (!l) return;
      for (i = 0; i < l.length; i++) {
        c = CONSEILS[i] = CONSEILS[i] || { t: 0, q: -99 }; c.t = l[i].si(M, v, j, S) ? min(c.t + dt, l[i].d + 1.5) : max(0, c.t - dt);
        if (c.t < l[i].d || dit) continue;
        dit = l[i].t; if (horloge - c.q > 20 && horloge >= parole && !SUITE) { c.q = horloge; dire(dit, 'info', 4); }
      }
      M.etapes[M.etape].texte = dit || TEXTE; M.souffle = dit;
    }
    function juger(fin) {
      var i, b, r, t = M.temps + M.penalites, k = M.objectifs;
      for (i = 0; i < D.buts.length; i++) {
        b = D.buts[i]; if (k[i + 1].tenu === false || b.jusqu && k[i + 1].tenu || b.des > M.etape && !fin) continue;
        if (b.des && !DES[i]) { DES[i] = true; ZERO[i] = b.max && b.max[0] !== 'vmax' ? N0[b.max[0]] : 0; if (b.max && b.max[0] === 'vmax') N0.vmax = 0; }      /* on ne compte qu’à partir de cette étape */
        if (b.temps) r = M.argent && t > M.argent ? false : fin ? true : null;
        else if (b.max) r = N0[b.max[0]] - ZERO[i] > b.max[1] ? false : fin ? true : null;
        else if (b.min) r = N0[b.min[0]] >= b.min[1] ? true : fin ? false : null;
        else r = b.test(M, fin);
        if (b.jusqu && M.etape >= b.jusqu && r === null) r = !b.min;           /* ce qui comptait est passé : c’est acquis ; ou perdu, s’il fallait l’avoir fait */
        k[i + 1].tenu = r; if (r === false && !fin && !li && !D.discret) TOMBEES.push(b.temps ? 'Étoile du temps perdue' : 'Étoile perdue\u00a0: ' + k[i + 1].texte.charAt(0).toLowerCase() + k[i + 1].texte.slice(1).replace(/\u00a0:/, ',').replace(/(\d) /g, '$1\u00a0'));
        /* l’étoile de temps va se perdre : on le dit une fois, une minute avant, quand la sortie est longue ; hors mission, il n’y a pas d’étoile */
        if (b.temps && !li && r === null && !prevenu && M.argent > 150 && t > M.argent - 60) { prevenu = true; dire(b.minute || 'Encore une minute pour l’étoile du temps', 'info', 3.5); }
      }
    }
    /* le temps d’or : dans les règles de la sortie, par toutes les portes et son premier objectif tenu (les litres, le colis, cinq fautes au plus) ; le temps seul ne suffit pas */
    function battu() { var k = M.objectifs[1]; return M.etat === 'gagne' && M.or > 0 && M.temps + M.penalites <= M.or && (!k || !!k.tenu) && !N0.manquees; }
    function finir(etat, cause) {
      if (M.etat !== 'encours') return;
      if (etat === 'gagne' && M.charge && M.charge.vide()) { etat = 'perdu'; cause = D.charge.rien; }      /* on est arrivé, mais les mains vides */
      M.etat = etat; M.cause = cause || ''; M.objectifs[0].tenu = etat === 'gagne'; M.cible = null; juger(true);
      if (etat !== 'gagne') for (var i = 1; i < M.objectifs.length; i++) M.objectifs[i].tenu = false;
      else if (battu()) M.objectifs[0].texte = 'Mission accomplie, temps d’or battu';
    }
    M.abandonner = function (cause) { finir('perdu', cause); };
    /* plus rien à livrer : ce qu’il reste à faire, en message, puis à la place de la consigne ; « Dernière porte » rend un chargement neuf */
    M.vide = function () { return M.charge && M.charge.vide() ? 'Plus rien à livrer\u00a0: en pause, touchez «\u00a0' + (M.passage ? 'Dernière porte' : 'Recommencer') + '\u00a0»' : ''; };

    /* ================= une fois par image, après pas() */
    function piquet(v, q) { var dx = q.x - v.x, dz = q.z - v.z, c = cos(v.cap * RAD), s = sin(v.cap * RAD); return abs(dx * c + dz * s) < FL + 0.03 && abs(dz * c - dx * s) < Fl && abs(v.y - q.y) < 1.4; }
    /* une porte que l’on n’a pas prise : là où le temps compte, dix secondes, quinze dans une chicane, plus que l’on n’en gagne jamais à l’éviter ; ailleurs, elle est seulement comptée */
    function prix(p) { return p.def.chicane ? 3 : 2; }
    function manquer(p, v, j) { if (D.manque) fauter('manquees', 'Porte manquée', prix(p)); else N0.manquees++; franchir(p, 'manquee', v, j); }
    function passages(v, j, saute, dt) {
      var p = P[M.passage], c, a0, a1, l, i, k, passe;
      if (p && p.etape === M.etape) {
        CIBLE.distance = sqrt((p.x - v.x) * (p.x - v.x) + (p.z - v.z) * (p.z - v.z) + (p.y - v.y) * (p.y - v.y));
        if (p.genre === 'porte') {
          c = p.cap * RAD; a1 = (v.x - p.x) * sin(c) - (v.z - p.z) * cos(c); l = (v.x - p.x) * cos(c) + (v.z - p.z) * sin(c); a0 = (px - p.x) * sin(c) - (pz - p.z) * cos(c); k = abs(l) - p.largeur / 2;      /* k : de combien on passe à côté */
          if (!saute && a0 < 0 && a1 >= 0 && k <= 0.1) { franchir(p, p.etat === 'touchee' ? 'touchee' : 'passee', v, j); return; }
          if (!saute && a0 < 0 && a1 >= 0 && abs(l) < 14 && !vu && (!L || abs(M.avance - p.s) < 25)) {
            vu = 1; passe = !p.def.oblige;
            if (D.manque && passe) { manquer(p, v, j); return; }
            /* de peu : à l’école, trois mètres ; ailleurs, un. Pas de demi-tour pour si peu, mais la porte n’est pas prise */
            if (k < (D.genre === 'ecole' ? 3 : 1)) { N0.manquees++; dire('Presque\u00a0: visez entre les deux piquets', 'info', 2.5); franchir(p, 'manquee', v, j, true); return; }
            if (D.saute && passe) { manquer(p, v, j); return; }
            dire('À côté de la porte\u00a0: revenez la prendre', 'attention', 3.5);
          }
          if (!saute && a0 >= 0 && a1 < 0 && abs(l) <= p.largeur / 2) dire('Prenez-la dans l’autre sens', 'attention', 3);
          if (a1 < -1) vu = 0;
        } else if (CIBLE.distance < p.rayon + (p.genre === 'zone' ? 0 : 0.5)) {
          vu = 0; if (p.genre === 'zone' || abs(v.vitesse) < 0.35 && (tDuree += dt) >= p.duree) { franchir(p, 'passee', v, j); return; }
        } else {
          tDuree = 0; c = p.cap * RAD; a1 = (v.x - p.x) * sin(c) - (v.z - p.z) * cos(c);
          if (p.genre === 'arret' && !vu && v.vitesse > 0.5 && a1 > p.rayon + 1.5 && a1 < 40 && (!L || abs(M.avance - p.s) < 40)) { vu = 1; dire('Arrêt dépassé\u00a0: revenez', 'attention', 3.5); }
        }
        /*
         * Une porte passée loin à côté, par un autre chemin ; un point de vue où l’on ne s’est pas arrêté : on continue, à condition d’avoir vraiment fait le chemin (M.fait), et deux fois
         * de suite au plus. Qui a coupé revient à la porte : la flèche la montre, et « Dernière porte » y ramène. En trial, et aux portes d’un gué, on y revient toujours.
         */
        passe = L && (D.manque || D.saute) && D.genre !== 'trial' && !p.def.oblige && coupees < 2 && M.passage < P.length - 1; k = p.s + (!passe ? 15 : p.genre === 'arret' ? 60 : 22);
        if (passe && M.fait > k) { if (p.genre === 'arret') dire('Point de vue manqué\u00a0: la piste continue', 'info', 3); i = coupees + 1; manquer(p, v, j); coupees = i; return; }
        if (L && M.avance > k && L.d < 8 && (tOubli += dt) > 3) { tOubli = -27; dire(p.genre !== 'porte' ? 'Arrêt dépassé\u00a0: revenez' : M.avance > M.fait + 20 ? 'Vous avez coupé\u00a0: revenez à la porte que montre la flèche' : 'Il manque une porte, derrière vous', 'attention', 3.5); }
      } else if (M.cible) { if (CIBLE.genre === 'vehicule' && M.autre.v) { CIBLE.x = M.autre.v.x; CIBLE.y = M.autre.v.y; CIBLE.z = M.autre.v.z; } CIBLE.distance = sqrt((CIBLE.x - v.x) * (CIBLE.x - v.x) + (CIBLE.z - v.z) * (CIBLE.z - v.z)); }
      /* les piquets : ceux de la porte que l’on prend, ceux de la dernière prise */
      for (i = max(0, M.passage - 1); i <= M.passage && i < P.length; i++) {
        p = P[i]; if (p.genre !== 'porte' || p.etat === 'touchee' || p.etat === 'manquee') continue;
        if (piquet(v, p.a) || piquet(v, p.b)) { p.etat = 'touchee'; if (D.genre === 'trial') fauter('portes', 'Porte touchée'); else N0.portes++; }
      }
    }
    function surPierre(w) { for (var i = 0, t, r; i < pierres.length; i++) { t = pierres[i]; r = 0.5 * max(t.a, t.c) + 0.25; if ((t.x - w.px) * (t.x - w.px) + (t.z - w.pz) * (t.z - w.pz) < r * r) return true; } return false; }
    function compter(v, j, dt, d) {
      var i, e, f = 0, w = v.roues, vit = v.vitesse, a = abs(vit);
      M.distance += d; if (a * 3.6 > N0.vmax) N0.vmax = a * 3.6;
      if (v.auSol === 0 && v.air > 0.12) N0.air += dt;
      tChoc -= dt;
      for (i = 0; i < v.evenements.length; i++) {
        e = v.evenements[i];
        if (e.t === 'choc') { if (e.roue >= 0) N0.talons++; else if (e.force >= 1.1 && tChoc <= 0) { N0.chocs++; tChoc = 0.8; } }      /* une jante qui talonne n’est pas un choc : seule la caisse compte */
        else if (e.t === 'touche' && e.force >= 0.25) N0.touches++;
        else if (e.t === 'cale' || e.t === 'noye') { N0.cales++; dire(v.eau.profondeur > 0.3 ? 'Le moteur a bu la tasse' : 'Le moteur a calé', 'attention', 3); }
        else if (e.t === 'retourne') { N0.tonneaux++; chute(); }
        else if (e.t === 'ejecte') chute();
      }
      tChute -= dt; if (v.retourne > 0 || v.pilote && v.pilote.ejecte) { tArret = dRecul = 0; dTerre = M.distance; } else if (aTerre && M.distance > dTerre + 3) aTerre = false;      /* à terre, plus rien d’autre ne se compte */
      if (v.racle > 0.2) { tRacle += dt; N0.racle += dt; if (tRacle > 0.35 && tRacle - dt <= 0.35) N0.ventre++; } else tRacle = max(0, tRacle - 2 * dt);
      for (i = 0; i < 4; i++) if (w[i].contact && w[i].patine > f) f = w[i].patine;
      if (f > 0.45) N0.patine += dt;
      if (v.treuil && v.treuil.force > 80) N0.treuil += dt;
      /* une roue sur une pierre posée là : on l’a touchée, même sans choc ; un caillou du bas-côté, lui, ne compte pas */
      if (D.pierres) { tPierre -= dt; for (i = 0; i < 4; i++) if (w[i].contact && w[i].py - S.base(w[i].px, w[i].pz) > 0.12 && surPierre(w[i])) { if (tPierre <= 0) { N0.chocs++; dire('Une roue est montée sur une pierre', 'attention', 2.5); } tPierre = 2; break; } }
      /* arrêté dans l’eau, plus d’une seconde */
      if (v.eau.profondeur > 0.12 && a < 0.25) { tEau += dt; if (tEau > 1 && !enEau) { enEau = true; N0.eau++; } } else if (a > 0.6 || v.eau.profondeur < 0.04) { tEau = 0; enEau = false; }
      if (j && j.gaz > 0.96) N0.fond += dt; if (j && j.freins > 0.1 && v.vitesse > 0.3) N0.frein += dt;
      /* l’avant qui se lève */
      if (!w[0].contact && !w[1].contact && v.auSol > 0 && v.tangage > 4) { tLeve += dt; if (tLeve > 0.35 && tLeve - dt <= 0.35) N0.levees++; } else tLeve = 0;
      /* un recul : plus de 35 cm en arrière, d’une traite */
      if (vit < -0.12) { tRecul = 0; dRecul -= vit * dt; if (dRecul > 0.35 && !enRecul) { enRecul = true; if (D.genre === 'trial' && M.passage > 0) fauter('reculs', 'Recul'); else N0.reculs++; } }
      else if (vit > 0.15) { tRecul += dt; if (tRecul > 0.25) { enRecul = false; dRecul = 0; } }
      /* un arrêt : trois secondes sans avancer */
      if (a < 0.1 && M.passage > 0) { tArret += dt; if (tArret > 3 && !immobile) { immobile = true; if (D.genre === 'trial') fauter('arrets', 'Arrêt'); else N0.arrets++; } } else if (a > 0.3) { tArret = 0; immobile = false; }
      /* hors de la piste, hors du parcours */
      tPiste -= dt;
      if (tPiste <= 0) {
        tPiste = 0.1; e = S.pistePres ? S.pistePres(v.x, v.z, 9, PI) : null; f = e ? abs(e.ecart) - e.largeur / 2 - 0.85 : 9;
        if (f > 0) { tHors += 0.1; if (tHors > 0.45 && !dehors) { dehors = true; N0.hors++; } } else if (f < -0.3) { tHors = 0; dehors = false; }
        if (D.couloir && L) { if (L.d > D.couloir) { if (!N0.dehors) { N0.dehors = 1; fauter('dors', 'Hors du parcours'); } } else if (L.d < D.couloir - 0.8) N0.dehors = 0; }
      }
    }
    M.maj = function (v, j, dt) {
      if (M.etat !== 'encours') return M.etat;
      dt = M.dt = borne(nb(dt, 0), 0, 0.1); horloge += dt;
      var dx = v.x - px, dz = v.z - pz, d = sqrt(dx * dx + dz * dz), i, e, saute = neuf || d > 1 + 1.6 * sqrt(v.v.x * v.v.x + v.v.z * v.v.z) * max(dt, 1 / 60), pose = saute && !neuf;
      if (neuf) { neuf = false; px = v.x; pz = v.z; prochaine(); SUITE = TEXTE; }
      if (M.compte > 0) {
        e = ceil(M.compte); M.compte = max(0, M.compte - dt); if (M.compte === 0) { M.parti = true; dire('Partez\u00a0!', 'bien', 1.5); } else if (ceil(M.compte) !== e || M.compte + dt >= D.compte) dire(String(ceil(M.compte)), 'compte', 1);
        px = v.x; pz = v.z; return M.etat;
      }
      if (!M.parti && (j && j.gaz > 0.15 || abs(v.vitesse) > 0.4 || d > 0.02 && !saute && sqrt((v.x - M.depart.x) * (v.x - M.depart.x) + (v.z - M.depart.z) * (v.z - M.depart.z)) > 0.8)) M.parti = true;
      if (M.parti) { M.temps += dt; tEtape += dt; compter(v, j, dt, saute ? 0 : d); }
      e = L ? L.d : 0; if (L) situer(v, saute, d, dt); if (pose && M.parti) reposer(v, e);
      if (M.charge) { i = M.charge.vide(); e = M.charge.maj(v, saute ? 0 : dt); if (!i && M.charge.vide()) dire(M.vide(), 'attention', 5); else if (e && !i) dire(e, 'attention', 3); }
      if (M.etape < D.etapes.length) {
        passages(v, j, saute, dt);
        if (M.etat === 'encours' && M.etape < D.etapes.length && D.etapes[M.etape].attend) avancer(v, j);
        if (M.etat === 'encours' && M.parti) conseiller(v, j || {}, dt);
      }
      if (M.adversaires.length) course(v, dt);
      if (D.maj) D.maj(M, v, j, dt, dire);
      px = v.x; pz = v.z;
      if (M.etat === 'encours') { juger(false); parler(); }
      return M.etat;
    };
    /*
     * Où l’on en est sur le tracé. Pas à pas, d’ordinaire. Après un saut (« Repartir », le demi-tour du bord de la carte), on cherche autour de là où l’on était, puis de plus en
     * plus loin : là où le tracé repasse près de lui-même, on ne se retrouve pas au tour suivant. De même pour qui a coupé, dès qu’il a rejoint le tracé.
     */
    function chercher(v, seuil, r) { var e; for (;; r *= 3) { e = L.proche(v.x, v.z, M.avance, r, r); if (L.d < seuil || r > L.long) return e; } }
    function situer(v, saute, d, dt) {
      var e, s;
      if (saute) { M.avance = chercher(v, 15, 40); tLoin = d = 0; }
      else {
        M.avance = L.proche(v.x, v.z, M.avance, 4, 12 + d); tLoin = L.d > 15 ? tLoin + dt : 0;
        if (tLoin > 1) { tLoin = 0.5; e = L.d; s = chercher(v, 6, 40); if (L.d < 6) { M.avance = s; tLoin = 0; } else L.d = e; }
      }
      M.fait = min(M.avance, M.fait + 1.4 * d); loin = max(loin, M.fait);      /* le chemin vraiment fait : couper ne rapproche pas de l’arrivée ; l’intérieur d’un virage est plus court que son milieu */
    }
    /*
     * « Repartir » et le demi-tour du bord de la carte reposent la machine sans passer par ici : on le voit, et on le compte. Jamais plus loin que là où l’on était arrivé, jamais ailleurs que
     * près du tracé, jamais hors de ce dont on ne sort qu’au câble : sinon, c’est au dernier passage. À moins de cinq mètres du départ, c’est au départ, tourné comme il faut. Tombé deux fois au
     * même endroit (trois en trial) : de l’autre côté.
     */
    function reposer(v, d) {
      payer(); tArret = -3; enRecul = immobile = false; dRecul = 0;
      if (!L || !M.sansSecours && memes < TROP && (M.passage || loin > M.reprise.s + 5) && M.avance < loin + 5 && (L.d < 20 || L.d < d + 5)) { if (M.autre && D.reprise) D.reprise(M, v, S); return; }      /* ce que l’on tire revient avec nous */
      if (M.sansSecours) dire('Ici, seul le câble vous sortira', 'attention', 3.5);
      remettre(v, true);
    }
    /*
     * La machine au dernier passage ; ou, si l’on est tombé deux fois au même endroit (trois en trial), un peu plus loin que lui, et c’est de là que l’on repartira : personne ne reste
     * prisonnier d’un trou. La porte qui est dans le trou, ou juste derrière, y reste : elle est manquée, et coûte ce que coûte une porte manquée. L’arrivée, elle, ne se manque pas.
     */
    function remettre(v, seul) {
      var q = M.reprise, p = P[M.passage], n = 0, e, Q = GG.sim.quadPhysique;
      function bord() { return p ? p.s - (p.genre === 'porte' ? 3 : 0) : L.long - 3; }
      if (memes >= TROP && L && !M.sansSecours) {
        for (; p && bord() < sChute + 2 && M.passage < P.length - 1; p = P[M.passage]) { n += prix(p); if (D.manque) fauter('manquees', 'Porte manquée', prix(p)); else N0.manquees++; franchir(p, 'manquee', v, null, true); }
        if (bord() > sChute) {
          e = pointDeReprise(S, L, { s: min(sChute + 7, bord()), max: bord() + 1, def: {} }); q.x = e.x; q.z = e.z; q.cap = e.cap; q.s = e.s;
          dire('Ça ne passe pas\u00a0: on vous pose plus loin' + (n && D.manque ? ', + ' + n * D.faute + ' s' : ''), 'info', 3.5);
        }
        memes = 0;
      }
      if (seul && S.fenetre) S.fenetre.suivre(q.x, q.z, 60, 0, 0);
      Q.decrocher(v); Q.replacer(v, q); px = v.x; pz = v.z; if (L) M.avance = M.fait = L.proche(v.x, v.z, q.s, 8, 8);
      if (M.autre && D.reprise) D.reprise(M, v, S);
      return q;
    }

    /* ================= la course : qui est devant, qui touche qui */
    function touchent(a, FA, b, FB) {                                         /* deux caisses vues de dessus ; VERS : de a vers b, par où elles se touchent */
      var i, u, w, c, s, dx = b.x - a.x, dz = b.z - a.z, ca = cos(a.cap * RAD), sa = sin(a.cap * RAD), cb = cos(b.cap * RAD), sb = sin(b.cap * RAD), A, B, moins = 99;
      for (i = 0; i < 4; i++) {
        c = i < 2 ? ca : cb; s = i < 2 ? sa : sb; if (i & 1) { u = -s; w = c; } else { u = c; w = s; }
        A = abs(u * ca + w * sa) * FA.L / 2 + abs(w * ca - u * sa) * FA.l / 2; B = abs(u * cb + w * sb) * FB.L / 2 + abs(w * cb - u * sb) * FB.l / 2; c = dx * u + dz * w; A += B - abs(c);
        if (A < 0) return false; if (A < moins) { moins = A; VERS[0] = c < 0 ? -u : u; VERS[1] = c < 0 ? -w : w; }
      }
      return true;
    }
    /*
     * Qui a touché qui : celui des deux qui allait vers l’autre. Rattraper quelqu’un, serrer sur lui, c’est notre faute ; se faire pousser par derrière, non. Un frôlement (moins de
     * deux kilomètres à l’heure de l’un vers l’autre) n’est rien, sauf à pousser du nez une seconde durant. Tant que l’on se touche, c’est le même choc.
     */
    function heurter(v, a, dt) {
      var n = v.v.x * VERS[0] + v.v.z * VERS[1], l = -a.v.v.x * VERS[0] - a.v.v.z * VERS[1], nez = VERS[0] * sin(v.cap * RAD) - VERS[1] * cos(v.cap * RAD) > 0.7;
      if (contact > 0) { contact = max(contact, 0.6); return; }
      pousse = nez && v.vitesse > 0.3 ? pousse + dt : 0; if (n + l < 0.55 && pousse < 1) return;
      contact = 1.5; pousse = 0;
      if (n >= l) { N0.contacts++; dire('Vous avez touché ' + a.nom, 'attention', 2.5); } else dire(a.nom + ' vous a touché\u00a0: ça ne compte pas', 'info', 2.5);
    }
    function course(v, dt) {
      var i, a, r = 1, u, d = 30, q = null, w = null, p = null, pres = false; contact = max(0, contact - dt);
      for (i = 0; i < M.adversaires.length; i++) {
        a = M.adversaires[i]; if (a.arrive || a.C.s > M.fait) r++;
        u = a.C.s - M.fait; if (a.devant && u < -3 && !a.arrive) { a.devant = false; q = a; } else if (!a.devant && u > 3) { a.devant = true; w = a; }
        if (a.devant && u < d && !a.arrive) { d = u; p = a; }                 /* le plus proche de ceux de devant, à moins de trente mètres : c’est lui que l’on suit */
        if (a.v && abs(a.v.x - v.x) + abs(a.v.z - v.z) < 5 && touchent(v, F.gabarit, a.v, GG.sim.quadPhysique.VEHICULES[a.id].gabarit)) { pres = true; heurter(v, a, dt); }
      }
      if (!pres) pousse = 0;
      M.place = N0.place = r;
      if (q) dire('Vous passez ' + q.nom + '\u00a0: ' + (r === 1 ? 'vous voilà en tête' : r === 2 ? 'plus qu’un devant' : 'plus que deux devant'), 'bien', 2.5); else if (w) dire(w.nom + ' vous repasse', 'info', 2.5);
      else if (p && !p.vu && horloge >= parole) { p.vu = true; dire(p.nom + ' est devant\u00a0: restez dans ses roues', 'info', 3); }
    }
    /* crée les autres véhicules (derrière le rideau) ; le jeu peut aussi remplir a.v lui-même */
    M.placer = function () {
      if (M.adversaires.length && !L.bg) bords(S, L);
      for (var i = 0, a, Q = GG.sim.quadPhysique; i < M.autres.length; i++) {
        a = M.autres[i]; if (!a.fenetre && S.autreFenetre) { a.fenetre = S.autreFenetre(128); a.fenetre.suivre(a.x, a.z, 1e9, 0, 0); }
        if (!a.v) a.v = Q.creer(a.id, S, a);
      }
      return M.autres;
    };
    /* fait vivre les autres véhicules : une fois par image, avant maj() ; v : celui du joueur, que l’on évite */
    M.conduire = function (dt, v) {
      var i, a, Q = GG.sim.quadPhysique; JOUEUR.v = v; JOUEUR.s = M.avance;
      for (i = 0; i < M.autres.length; i++) {
        a = M.autres[i]; if (!a.v) continue;
        if (a.fenetre) a.fenetre.suivre(a.v.x, a.v.z, nb(o.ms, 0.6), a.v.v.x, a.v.v.z);
        if (a.role === 'panne') { if (D.remorque) D.remorque(M, a, v, dt); }
        else {
          if (M.compte > 0 || !M.parti && D.compte) { a.joueur.gaz = 0; a.joueur.freins = 1; a.joueur.arriere = false; } else rival(a, dt);
          Q.aider(a.v, tenir(a.v, a.joueur), a.role === 'rival' && o.aide && o.aide !== 'assiste' ? NORMAL : ASSISTE, dt, a.ordres);
        }
        Q.pas(a.v, a.ordres, dt);
      }
    };
    var JOUEUR = { v: null, s: 0 }, VOISINS = [JOUEUR].concat(M.autres);
    function rival(a, dt) {
      var w = a.v, j = a.joueur, m; a.s = a.C.s;
      if (a.arrive) { m = L.long - 4 - 4.5 * a.rang; a.C.ecart = a.e0 * 1.6; a.C.agir(w, j, dt, a.C.s > m - 1 ? 0 : 3); if (a.C.s > m) { j.gaz = 0; j.freins = 1; } return; }      /* passé la ligne, il laisse la place : le premier s’arrête au bout, les suivants derrière lui */
      if (a.tenue < 1) {                                                     /* loin devant, il ménage sa machine ; suivi, il tient son allure ; dépassé, il s’accroche, jusqu’à tout ce qu’il sait faire, jamais plus. Il y met quinze secondes : on ne le voit pas changer */
        m = M.fait - a.C.s; m = a.tenue * (m < 0 ? 1 - 0.06 * lisse(60, 130, -m) : 1) + (1 - a.tenue) * lisse(8, 30, m); a.C.part += borne(m - a.C.part, -0.012 * dt, 0.012 * dt);
      }
      m = a.C.doubler(w, VOISINS, a.e0 * 0.35, dt); a.C.agir(w, j, dt, m);
      if (abs(w.vitesse) < 0.5) a.coince += a.C.attend ? dt * 0.25 : dt; else a.coince = max(0, a.coince - dt);      /* arrêté derrière un autre : il attend, il n’est pas coincé */
      if (a.coince > 3.5 || w.retourne > 2.5) { a.coince = 0; a.secours++; L.en(a.C.s + 1.5, PV); GG.sim.quadPhysique.replacer(w, { x: PV.x, z: PV.z, cap: PV.cap, vitesse: 2 }); }      /* il repart comme repart un joueur, mais lancé : on ne le voit pas naître à l’arrêt */
      if (a.C.s > P[P.length - 1].s) { a.arrive = M.temps || 1; a.rang = 0; M.adversaires.forEach(function (q) { if (q !== a && q.arrive) a.rang++; }); }
    }

    /* ================= reprise, bilan, sortie */
    /* repose la machine au dernier passage : à appeler au milieu du fondu. Le chargement perdu en route y attend, tout neuf ; son étoile, non */
    M.reprendre = function (v) {
      N0.reprises++; enRecul = immobile = dehors = false; dRecul = tHors = tDuree = tLoin = tOubli = vu = 0; tArret = -3; N0.dehors = 0;      /* trois secondes de plus pour se remettre en route */
      payer(); if (M.charge && M.charge.vide()) M.charge.neuve();
      return remettre(v);
    };
    /*
     * L’image perdue (un téléphone qui change d’appli peut la reprendre) : on emporte où l’on en était, on rebâtit tout, on retrouve. null : pas encore de porte passée, ou
     * d’autres machines sur le parcours, que l’on ne saurait pas remettre là où elles étaient. Rien que des nombres et des mots : cela se garde.
     */
    M.emporter = function () {
      var n = {}, r = {}, k;
      if (M.etat !== 'encours' || !M.passage || M.autres.length) return null;
      for (k in N0) n[k] = N0[k]; for (k in M.reprise) r[k] = M.reprise[k];
      return { passage: M.passage, etape: M.etape, temps: M.temps, penalites: M.penalites, distance: M.distance, n: n, reprise: r, etats: P.map(function (p) { return p.etat; }), tenus: M.objectifs.map(function (q) { return q.tenu; }),
        des: DES.slice(), zero: ZERO.slice(), note: iNote, charge: M.charge ? M.charge.garder() : null };
    };
    M.retrouver = function (g) {
      var i, k;
      M.passage = g.passage; M.etape = g.etape; M.temps = g.temps; M.penalites = g.penalites; M.distance = g.distance; M.parti = true; M.compte = 0; DES = g.des.slice(); ZERO = g.zero.slice(); iNote = g.note;
      for (k in g.n) N0[k] = g.n[k]; for (k in g.reprise) M.reprise[k] = g.reprise[k];
      for (i = 0; i < P.length; i++) P[i].etat = g.etats[i];
      for (i = 0; i < M.objectifs.length; i++) M.objectifs[i].tenu = g.tenus[i];
      if (M.charge && g.charge) M.charge.rendre(g.charge);
      neuf = false; px = M.reprise.x; pz = M.reprise.z; M.avance = M.fait = loin = M.reprise.s; M.sansSecours = D.sansSecours > M.etape; if (L) L.proche(px, pz, M.avance, 8, 8); N0.dehors = 0; CONSEILS.length = 0; prochaine(); SUITE = TEXTE = D.etapes[M.etape].t; parole = horloge;
    };
    M.resultat = function (quitte) {
      var g = M.etat === 'gagne' && !quitte, k = M.objectifs, r = function (x) { return Math.round(x * 100) / 100; };
      return {
        mission: M.id, reussi: g, etoiles: [g ? 1 : 0, g && k[1] && k[1].tenu ? 1 : 0, g && k[2] && k[2].tenu ? 1 : 0], temps: r(M.temps + M.penalites), penalites: r(M.penalites), distance: Math.round(M.distance), quitte: !!quitte,
        stats: { vmax: Math.round(N0.vmax), air: r(N0.air), tonneaux: N0.tonneaux, chutes: N0.chutes, treuil: N0.treuil > 0, patine: r(N0.patine) }, fantome: '', cause: M.cause, moniteur: g && battu()
      };
    };
    M.detruire = function () {
      for (var i = 0; i < poses.length; i++) S.oter(poses[i]); poses.length = 0;
      for (i = 0; i < M.autres.length; i++) { if (M.autres[i].fenetre) M.autres[i].fenetre.detruire(); M.autres[i].fenetre = null; M.autres[i].v = null; }
      M.cible = null;
    };
    M.def = D; prochaine();
    return M;
  }
  var ASSISTE = { niveau: 'assiste', boite: 'auto' }, NORMAL = { niveau: 'normal', boite: 'auto' };      /* un rival roule avec l’aide du joueur ; sans aucune, il ne saurait pas doser : il garde celle du milieu */

  var MOD = GG.sim.quadMissions = { DEFS: DEFS, TEMPS: TEMPS, ORS: ORS, chronometre: chronometre, sol: sol, creer: creer, ligne: ligne, chemin: chemin, conducteur: conducteur, tenir: tenir, allures: allures, chargement: chargement, libre: libre, versMur: versMur, argent: argent, texteBut: texteBut };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
