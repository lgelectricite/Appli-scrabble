/*
 * GGgames — Crampons (quads et buggys) : les missions (pur calcul, sans DOM ni WebGL, jouées dans Node par un conducteur simulé). Cahier : docs/JEU-QUAD.md, § 8.
 *
 *   GG.sim.quadMissions.DEFS[id]           la fiche d'une mission : tracé, passages, règles (§ 1) ; mêmes identifiants que js/games/quad.js
 *   GG.sim.quadMissions.sol(id | {libre}) → {degage, bourbiers} | null      à joindre aux options de quadSol.creer : la vase à creuser, le passage à débarrasser de ses pierres
 *   M = GG.sim.quadMissions.creer(id | {libre:{jeu, parcours, depart, vehicule…}}, S, {vehicule, ms})      null si la mission n'est pas de cette carte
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
 *   M.message() → {texte, ton 'etape'|'bien'|'info'|'attention'|'compte', duree (s)} | null      une seule phrase en attente, prise une seule fois ; la suivante
 *                                          la remplace ; la même ne revient pas avant sept secondes.  M.message(texte, ton, duree) en pose une.
 *   M.reprise {x, z, cap, vitesse, mode, gamme}      le dernier passage ;  M.reprendre(v) y repose la machine (câble lâché) : au milieu du fondu ; jamais de punition
 *   M.temps, M.penalites                   secondes ; le temps court dès que l'on touche aux gaz, ou au bout de M.compte (secondes avant le départ, course)
 *   M.or, M.argent                         le temps d'or (1,08 fois celui du conducteur simulé), l'étoile de temps (1,30 fois) ; 0 : pas encore mesuré
 *   M.ancres [{x, y, z}] | null            des points d'ancrage pour le treuil, en plus des arbres
 *   M.avance, M.ligne                      mètres faits sur le tracé ; le tracé {n, long, x[], z[], cap[]} (un point par mètre), utile à la carte
 *   M.n                                    ce qui est compté : chocs, ventre, reculs, arrets, cales, hors, patine (s), fond (s), vmax…
 *   M.autre                                la machine à dépanner {nom, id, couleur, x, z, cap, v} | null       M.autres : elle et les rivaux
 *   M.adversaires [{nom, id, couleur, v, arrive (s)}], M.place                       trois vrais conducteurs : la même physique, en détail léger. Ils partent devant ;
 *                                          celui que l'on suit de près une seconde se range à droite et lève le pied : c'est la règle des rallyes-raids
 *   M.placer()                             crée leurs machines (a.v) et leur bout de sol : derrière le rideau ;  M.conduire(dt, v) les fait vivre.
 *                                          a.v est un véhicule comme un autre : à dessiner, à faire entendre ; a.v.treuil porte le câble du dépannage
 *   M.abandonner(cause)                    perdu, et pourquoi            M.resultat(quitte) → res (§ 8.1), plus « cause »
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
 * Rien n'est décidé d'avance : pas de pente où l'on glisserait « exprès », pas de rival attaché au joueur. Ce qui rate en deux roues motrices rate parce que la
 * physique le dit ; ce qui passe bloqué passe de même. Une faute se compte sans interrompre : on n'est jamais renvoyé au départ.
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
   *   etapes    {t: ce que l’on dit, pts: [passages], attend: ce qu’il faut avoir fait pour continuer}
   *             passage : {p: [x, z] sur la ligne, ou s (m ; négatif : depuis l’arrivée), g: 'porte' | 'zone' | 'arret' | 'semis' (des portes tous les « pas » mètres),
   *             loin: à chercher plus loin que ces mètres-là, quand la ligne passe deux fois au même endroit,
   *             l: largeur, r: rayon, d: durée d’arrêt, dit: phrase au passage, rep: [x, z, cap] pour une reprise ailleurs qu’ici}
   *   buts      les deuxième et troisième étoiles : {t, temps | max: [compteur, n] | min: [compteur, n] | test(M, fin), des: compté à partir de cette étape}
   *             temps: true, l’étoile de temps (1,3 fois le temps du conducteur simulé ; le texte s’écrit tout seul)
   *   objets    ce que l’on ajoute au terrain, le long de la ligne : {genre, ou forme : le nom d’une roche, s, e (m à droite), cap, a, b, c, nature} ;
   *             une bosse à sauter : {genre: 'table', s, a, b, c, plat, nature}
   *   pont      true : la ligne passe sur les ponts (portes et objets se posent sur leur tablier) ; sinon, dessous
   *   genre     'ecole' | 'franchir' | 'randonnee' | 'chrono' | 'course' | 'secours' | 'trial' ; en trial, un arrêt, un recul, un piquet coûtent chacun « faute » secondes
   *   ciel, mode, gamme     le ciel du jour (celui du menu ; 'beau' si rien n’est dit), et les réglages au départ
   *   faute     secondes par faute         couloir   on ne s’écarte pas de la ligne de plus de tant de mètres
   *   manque    une porte manquée coûte une faute, et l’on continue          saute     elle est seulement comptée ; sans l’un ni l’autre, on revient la prendre
   *   compte    secondes avant le départ (course)        rivaux    [{nom, id, couleur, s, e : où ils partent, niveau, allant : comme ci-dessous}]
   *   autre     la machine que l’on dépanne          charge    ce que l’on porte (§ 4)          sol       ce que le terrain doit savoir avant de naître
   *   pour le conducteur simulé seulement (sans effet sur le joueur) : allure (m/s au plus), niveau (0 promeneur … 1 pilote), allant (part de l’allure permise
   *             qu’il s’autorise), doux (m/s² au plus : charge ou remorque), conduite [{s, v, m, t}] (à partir de là, l’allure, le mode et la gamme)
   */
  var DEFS = {}, TEMPS = {};
  /* TEMPS : ce que met le conducteur simulé (s). Écrit par : node tests/outils/pilote-quad.js recaler */
  TEMPS = {
    'premiers-tours': 94.3, 'quatre-roues': 43.3, 'gamme-courte': 98.6, 'ponts-croises': 38.5, treuil: 51.4, lapiaz: 61.9, escalier: 129.4,
    'pierrier-rouge': 124, gue: 129.6, bourbier: 35.6, 'tour-plateau': 599.7, balcon: 159.3, remontee: 247.9, 'nuit-monges': 127.7,
    'speciale-barnabe': 165.7, 'speciale-esterel': 169.6, 'speciale-esteron': 135.4, rivaux: 230, depannage: 139.3, berger: 71.7, citerne: 232.2,
    colis: 147.1, 'trial-1': 68.1, 'trial-2': 59.7, 'trial-3': 70.6, 'trial-4': 59.4, 'trial-5': 127.6
  };
  /* FIN DES TEMPS */
  function def(id, d) { d.id = id; DEFS[id] = d; }

  /* des gaz, et rien n’avance : le moment où l’on comprend */
  function patine(v) { var w = v.roues, i, f = 0; for (i = 0; i < 4; i++) if (w[i].contact && w[i].patine > f) f = w[i].patine; return f; }
  function essaye(M, v, j, duree) { if ((j.gaz > 0.25 || patine(v) > 0.3) && abs(v.vitesse) < 0.6) M.n.essai = (M.n.essai || 0) + M.dt; return (M.n.essai || 0) > duree; }

  /* ---------------------------------------------------------------- l’école */

  def('premiers-tours', {
    carte: 'barnabe', vehicule: 'grillon', genre: 'ecole', saute: true, allure: 7.5,
    ligne: [[1478, 1183], [1436, 1193.5], '1432,1194.5 1428.7,1196 1427.2,1199 1427.7,1202.5 1429,1206 1430,1209.5 1430,1213 1429.2,1217 1429.2,1221 1431,1225 1434,1229 1438.5,1234 1444,1240 1450.5,1249 1455,1262 1451,1276 1438,1284 1425,1279 1420,1266 1423,1259 1425.3,1252 1425.5,1236 1425,1231 1423,1227.5 1419.5,1225 1414,1224 1408,1223.7 1403,1222.2 1399,1221.2 1395.5,1222.5', [1447, 1462]],
    conduite: [{ s: 40, v: 3 }, { s: 82, v: 7.5 }],
    etapes: [
      { t: 'Un filet de gaz, jusqu’à la première porte', pts: [{ p: [1446, 1191.5] }] },
      { t: 'Quittez la piste\u00a0: descendez l’herbe tout doucement', pts: [{ p: [1430, 1211], l: 4 }] },
      { t: 'Dans le pré\u00a0: regardez déjà la porte suivante', pts: [{ p: [1444, 1240], l: 4 }, { p: [1455, 1262], l: 4 }, { p: [1438, 1284], l: 4 }, { p: [1420, 1266], l: 4 }] },
      { t: 'Reprenez la piste, jusqu’à la ferme des Crotes', pts: [{ p: [1406, 1223], l: 4 }, { p: [1390, 1241] }, { g: 'semis', pas: 50 }, { p: [1451, 1438] }] },
      { t: 'Relâchez, freinez\u00a0: on s’arrête devant la ferme', pts: [{ s: -3, g: 'arret', r: 5, d: 1 }] }
    ],
    buts: [{ t: 'Passer toutes les balises', max: ['manquees', 0] }, { t: 'Ne rien heurter', max: ['chocs', 0] }]
  });

  def('quatre-roues', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'ecole', ciel: 'humide', mode: '2rm', allure: 5,
    ligne: [[1652, 1894], '1667,1885 1692,1873 1716,1860.3 1724,1860 1732,1859.5 1740,1857 1747,1853.5'],
    etapes: [
      { t: 'Avancez jusqu’au pied de la côte, en deux roues motrices', pts: [{ p: [1669, 1884], l: 5 }] },
      { t: 'Montez, pour voir', attend: function (M, v, j) { return j.mode !== '2rm' || essaye(M, v, j, 1.6) || M.avance > 45; } },
      { t: 'Ça patine\u00a0: touchez 2RM, et tirez aussi avec l’avant', attend: function (M, v, j) { return j.mode !== '2rm'; } },
      { t: 'Laissez-la redescendre un peu, et remontez avec de l’élan', pts: [{ p: [1692, 1873], l: 5 }, { p: [1716, 1860], l: 5 }, { s: -2, l: 5 }] }
    ],
    buts: [{ t: 'Remonter du premier coup', max: ['reculs', 1], des: 3 }, { t: 'Patiner moins de douze secondes', max: ['patine', 12] }]
  });

  def('gamme-courte', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'ecole', allure: 4,
    ligne: [[867, 1588], '866.5,1595 866.5,1603 867,1607 867,1611 866.5,1615 865.2,1619 863.7,1623 862,1627 860,1631 858,1635 856.5,1638 852.5,1646 848.5,1654 844.5,1662 841.5,1669 841,1678 837.5,1681.5 833.5,1682 829.5,1680 825.5,1679 821.5,1678.6 817.6,1677.6 814.2,1675.5 812.2,1672.4 811.4,1669 811.3,1665.5 812,1662 812.8,1659'],
    etapes: [
      { t: 'Descendez d’abord en longue, et sentez-la filer', pts: [{ p: [866.5, 1600], g: 'arret', r: 3.5, d: 0.3, v: 1.7 }] },
      { t: 'À l’arrêt, touchez H\u00a0: passez en courte', attend: function (M, v) { return v.boite.gamme === 'L'; } },
      { t: 'Lâchez les gaz\u00a0: le moteur retient la machine', pts: [{ p: [866.5, 1618], l: 4 }, { p: [856.5, 1638], l: 4 }, { p: [844.5, 1662], l: 4 }] },
      { t: 'Le talus\u00a0: bien en face, sans élan', pts: [{ p: [822.5, 1678.6], l: 3.6, v: 1.3 }, { s: -1.5, l: 3.6 }] }
    ],
    buts: [{ t: 'Rester sous 15 km/h en courte', max: ['vmax', 15], des: 2 }, { t: 'Franchir le talus du premier coup', max: ['reculs', 0], des: 3 }]
  });

  def('ponts-croises', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'ecole', allure: 3,
    ligne: [[448, 1248], '441,1236 434,1222 434,1208 442,1194'],
    objets: (function () { var l = [], i; for (i = 0; i < 8; i++) l.push({ genre: 'dome', s: 11 + 1.3 * i, e: i & 1 ? 0.47 : -0.47, a: 0.95, b: 0.27, c: 1.15, nature: 6, dy: -0.02 }); return l; })(),
    etapes: [
      { t: 'Avancez dans les bosses, au pas', pts: [{ s: 6, l: 4 }] },
      { t: 'Une roue en l’air, et plus rien ne tire', attend: function (M, v, j) { return j.mode === 'bloque' || essaye(M, v, j, 1.4) || M.avance > 24; } },
      { t: 'Touchez 4RM pour bloquer l’avant, puis repartez', attend: function (M, v, j) { return j.mode === 'bloque'; } },
      { t: 'Un filet de gaz, elle passe', pts: [{ s: 25, l: 4 }] },
      { t: 'Débloquez\u00a0: la direction redevient légère', pts: [{ s: -2, l: 4 }] }
    ],
    buts: [{ t: 'Repartir sans reculer', max: ['reculs', 0], des: 3 }, { t: 'Débloquer avant l’arrivée', test: function (M, fin) { return fin ? M.reprise.mode !== 'bloque' : null; } }]
  });

  /* on commence planté au milieu de la vase, et rien n’en sort sans câble : ni les gaz, dans aucun mode, ni la marche arrière, ni le balancement */
  def('treuil', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'ecole', ciel: 'humide', allure: 6, depart: [1881.9, 1169.8, 146],
    sol: { bourbiers: [{ x: 1881.1, z: 1168.5, r: 2.6, L: 11, cap: 146 }] },
    ligne: [[1870, 1152], [1927, 1236]],
    objets: [{ genre: 'rampe', p: [1883.3, 1171.9], cap: 146, a: 2.6, b: 0.42, c: 2.2, nature: 6, dy: -0.38 }],      /* noyée sous la vase, à la sortie : les deux côtés remontent ensemble */
    etapes: [
      { t: 'Vous voilà planté. Essayez d’en sortir aux gaz', attend: function (M, v, j) { return !!v.treuil || essaye(M, v, j, 2.2); } },
      { t: 'Inutile de creuser\u00a0: lancez le câble sur un arbre', attend: function (M, v) { return !!v.treuil; } },
      { t: 'Tenez\u00a0: le câble s’enroule. Un filet de gaz l’aide', pts: [{ p: [1885, 1174.3], l: 4.4 }] },
      { t: 'Décrochez le câble avant de repartir', attend: function (M, v) { return !v.treuil; } },
      { t: 'La piste vous attend, jusqu’à la rivière', pts: [{ g: 'semis', pas: 38 }, { s: -2, l: 4 }] }
    ],
    buts: [{ t: 'Sortir sans gaz à fond', max: ['fond', 1.5], des: 2 }, { temps: true }]
  });

  /* ---------------------------------------------------------------- franchissement */

  def('lapiaz', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'franchir', gamme: 'L', mode: 'bloque', allure: 1.6,
    ligne: [[792, 1592], '793.5,1587 795,1582 795.7,1577 795.8,1574 795,1572 793.5,1570 791.5,1569 789.5,1567.5 787.5,1566.5 785.5,1564.8 783.5,1563.5 781.5,1562 779.8,1560.5 779,1558.5 778,1556.5 776,1555 772.5,1554 766.5,1554 760.5,1553 754.5,1550 748.5,1547 742.5,1544.5 738.5,1544'],
    conduite: [{ s: 0, m: 'bloque', t: 'L' }],
    etapes: [
      { t: 'Approchez du champ de pierres', pts: [{ p: [795.7, 1577], l: 4 }] },
      { t: 'Montez en posant les roues sur le haut des lames', pts: [{ p: [787.5, 1566.5], l: 4 }, { p: [779.3, 1559.5], l: 4 }] },
      { t: 'Traversez les dalles jusqu’au bord du Serre', pts: [{ p: [760.5, 1553], l: 4 }, { s: -1.5, g: 'arret', r: 4, d: 0.8 }] }
    ],
    buts: [{ t: 'Ne jamais poser le châssis', max: ['ventre', 0] }, { t: 'Reculer trois fois au plus', max: ['reculs', 3] }]
  });

  def('escalier', {
    carte: 'barnabe', vehicule: 'tarasque', genre: 'franchir', gamme: 'L', mode: 'bloque', allure: 1.75,
    ligne: [[1408, 309], [1420, 294], '1424,291.5 1428,288.5 1431,285 1434.5,281.7 1438.3,280.3 1441.3,281.8 1442.4,285 1442.5,289 1443.8,293 1446.3,296.8 1449.8,298.6 1454,298.5 1458,300 1461.5,303.5 1465.5,305.3 1470,305.5 1474,303 1478,300.5 1482,298.7 1486,298 1490,295.5 1494,293.5 1497.5,291 1497.5,287 1497.5,283 1497.5,279 1497,275 1497.5,271 1499,267 1500.3,263 1500,259 1501,255 1501,251 1501,247 1501.5,244', [1505, 240], [1518, 236]],
    conduite: [{ s: 0, m: 'bloque', t: 'L' }, { s: 45, v: 1.2 }, { s: 64, v: 9 }],
    etapes: [
      { t: 'Descendez par l’herbe, jusqu’au pied des marches', pts: [{ p: [1442.5, 289], l: 5 }, { p: [1461.5, 303.5], l: 5 }] },
      { t: 'Longez les gradins\u00a0: le passage est au bout', pts: [{ p: [1486, 298], l: 5 }] },
      { t: 'La grande volée\u00a0: bien en face, au pas', pts: [{ p: [1498, 286], l: 5 }, { p: [1497, 272], l: 5 }] },
      { t: 'Encore une marche, et c’est la piste', pts: [{ p: [1500.2, 257], l: 5 }, { s: -3, l: 5 }] }
    ],
    buts: [{ t: 'Ne jamais dépasser 10 km/h', max: ['vmax', 10] }, { t: 'Reculer deux fois au plus', max: ['reculs', 2] }]
  });

  def('pierrier-rouge', {
    carte: 'esterel', vehicule: 'sanglier', genre: 'franchir', mode: '4rm', allure: 2, couloir: 4.5,
    ligne: [[1609, 1194], [1639, 1236], '1646,1237.5 1649,1238.5 1652,1240 1654.5,1242.5 1656,1245.5 1657.5,1247.5 1659.5,1249 1661.5,1250.5 1662.7,1252.5 1663.7,1254.5 1665.5,1256.5 1667.5,1258.3 1669.2,1260.3 1671.3,1261.3 1673.2,1260.6 1674.6,1258.8 1675.1,1256.6 1675.6,1254.4 1677.2,1252.6 1679.5,1252.3 1681.9,1253.8 1684,1256 1686,1257.3 1688,1258.4 1690,1258.4 1691.8,1257 1693.2,1255 1694.8,1253 1696.8,1251.3 1699,1250.2 1703,1250 1712,1250', [1735, 1254]],
    conduite: [{ s: 50, m: 'bloque', t: 'L', v: 1.5 }, { s: 85, v: 1.1 }, { s: 97, v: 1.4 }, { s: 103, v: 1.1 }, { s: 116, v: 1.4 }, { s: 122, v: 3 }],
    etapes: [
      { t: 'Suivez le sentier jusqu’à l’éboulis', pts: [{ p: [1622, 1224] }, { p: [1650, 1238], l: 4.5 }] },
      { t: 'Descendez en biais, le corps vers l’amont', pts: [{ p: [1659.5, 1249], l: 4.5 }, { p: [1668.4, 1259.3], l: 4 }] },
      { t: 'Zigzaguez, toujours en biais, sans vous laisser glisser', pts: [{ p: [1678.6, 1252.4], l: 4 }, { p: [1689, 1258.5], l: 4 }, { p: [1698.5, 1250.4], l: 4.5 }] },
      { t: 'Reprenez le sentier', pts: [{ s: -4 }] }
    ],
    buts: [{ t: 'Rester dans le couloir', max: ['dors', 0] }, { t: 'Ne pas se retourner', max: ['tonneaux', 0] }]
  });

  def('gue', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'franchir', mode: '4rm', allure: 4,
    ligne: [[2330, 1742], [2370, 1787], [2436, 1803], [2447, 1868], [2471, 1917], [2484, 1870], [2460, 1824], '2457.5,1817 2453,1811.5 2448,1806 2443,1801 2432,1790 2421,1779 2412,1773.8 2405,1770.4'],
    etapes: [
      { t: 'D’abord le petit gué, pour sentir le courant', pts: [{ g: 'semis', pas: 45, l: 5 }, { p: [2424, 1800], l: 5 }, { p: [2446, 1807], l: 5 }] },
      { t: 'Faites le tour du banc de galets', pts: [{ g: 'semis', pas: 45 }, { p: [2461, 1826], l: 4.6 }] },
      { t: 'Le grand gué\u00a0: quatre roues, gaz constants', pts: [{ p: [2443, 1801], l: 5 }, { p: [2421, 1779], l: 4.6 }] },
      { t: 'Remontez au sec, sur le banc de galets', pts: [{ s: -2, l: 5 }] }
    ],
    buts: [{ t: 'Ne pas caler dans l’eau', max: ['cales', 0] }, { t: 'Sortir entre les balises', max: ['manquees', 0] }]
  });

  def('bourbier', {
    carte: 'esteron', vehicule: 'tarasque', genre: 'franchir', ciel: 'pluie', mode: '4rm', allure: 5,
    sol: { bourbiers: [{ x: 2064.8, z: 1821.6, r: 2.5, L: 5, cap: 33 }, { x: 2048.3, z: 1846.6, r: 2.5, L: 6, cap: 34 }, { x: 2028.3, z: 1875.3, r: 2.5, L: 7, cap: 37 }] },
    ligne: [[2085, 1797.6], [1997.3, 1918.3]],
    etapes: [
      { t: 'La pluie a noyé la piste\u00a0: trois bourbiers vous attendent', pts: [{ p: [2074.5, 1807], l: 4.6 }] },
      { t: 'Bloquez tout, en courte, et des gaz constants', pts: [{ p: [2057, 1833.5], l: 4.6 }, { p: [2039, 1860], l: 4.6 }] },
      { t: 'Le dernier est le plus long\u00a0: gardez votre élan', pts: [{ p: [2019, 1888], l: 4.6 }] },
      { t: 'Roulez jusqu’à la grève', pts: [{ s: -3 }] }
    ],
    buts: [{ t: 'Sans le treuil', max: ['treuil', 0] }, { t: 'Sans s’arrêter au milieu', max: ['arrets', 0] }]
  });

  /* ---------------------------------------------------------------- randonnées */

  def('tour-plateau', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'randonnee', mode: '2rm', saute: true, allure: 9,
    ligne: [[1763, 1259], [1547, 1200], [1236, 1060], [878, 894], [702, 1205], [539, 1544], [350, 1869], [445, 2092], [825, 2078], [1166, 1905], [1435, 1630], [1386, 1253], [1478, 1183], [1763, 1259]],
    etapes: [
      { t: 'Prenez la piste d’Eynesi, vers l’ouest', pts: [{ g: 'semis', pas: 210 }, { p: [762, 1078], g: 'arret', r: 5, d: 1.5, dit: 'Toute la côte, de l’Estérel à Nice' }] },
      { t: 'Longez le Serre de la Lune', pts: [{ g: 'semis', pas: 210 }, { p: [557, 1533], g: 'arret', r: 5, d: 1.5, dit: 'Plein sud, la mer' }] },
      { t: 'Descendez vers les bergeries de Pousseires', pts: [{ g: 'semis', pas: 210 }, { p: [304, 2000], g: 'arret', r: 5, d: 1.5, dit: 'Le bord du plateau. La suite est dans les prés' }] },
      { t: 'Rentrez au hameau par les prés du sud', pts: [{ g: 'semis', pas: 210 }, { s: -3 }] }
    ],
    buts: [{ t: 'S’arrêter aux trois points de vue', min: ['vues', 3] }, { t: 'Rentrer sans un choc', max: ['chocs', 0] }]
  });

  def('balcon', {
    carte: 'esterel', vehicule: 'grillon', genre: 'randonnee', saute: true, allure: 9,
    ligne: [[1750, 1456], [1606, 1294], [1517, 1123], [1560, 975], [2150, 787]],
    etapes: [
      { t: 'Remontez la crête jusqu’au carrefour', pts: [{ g: 'semis', pas: 90 }, { p: [1516, 1072] }] },
      { t: 'Prenez le balcon, vers la mer', pts: [{ g: 'semis', pas: 90 }, { s: -4, g: 'arret', r: 5, d: 1 }] }
    ],
    buts: [{ t: 'Arriver avant le coucher du soleil', temps: true }, { t: 'Ne pas quitter la piste', max: ['hors', 0] }]
  });

  def('remontee', {
    carte: 'esteron', vehicule: 'tarasque', genre: 'randonnee', ciel: 'voile', allure: 9,
    ligne: [[2470, 1885], [2436, 1803], [2360, 1780], '2360,1774 2358,1768 2355,1762 2352,1756 2349,1750 2345,1744 2340.5,1739 2336.5,1733 2334,1727 2333,1721 2331.5,1715 2328.5,1709 2323.5,1704 2318.5,1699 2313.5,1694 2309.5,1686 2306.5,1680 2303.5,1674 2300.5,1668 2299,1662 2299,1656 2298,1650 2296,1644 2295,1638 2292,1632 2289,1626 2286,1620 2283.5,1614 2282.5,1608 2282.5,1602 2282.5,1592 2289,1556 2265,1527 2235,1480 2200,1410 2150,1385 2106,1368 2089,1351 2075,1334 2068,1306 2055,1230 2010,1170 1950,1105 1900,1060 1850,990 1800,915'],
    etapes: [
      { t: 'Premier gué, à la sortie du banc', pts: [{ p: [2424, 1800], l: 6 }] },
      { t: 'Longez la digue jusqu’au bras mort', pts: [{ g: 'semis', pas: 60, l: 6 }, { p: [2288, 1628], l: 6 }] },
      { t: 'Traversez la rivière sous le pont', pts: [{ p: [2262, 1523], l: 6 }] },
      { t: 'Deux bras à passer, autour de l’îlot', pts: [{ g: 'semis', pas: 60, l: 6 }, { p: [2106, 1368], l: 6 }, { p: [2065, 1290], l: 6 }] },
      { t: 'Tout droit jusqu’au Moulin Noù', pts: [{ g: 'semis', pas: 60, l: 6 }, { s: -3, l: 6 }] }
    ],
    buts: [{ t: 'Quatre gués sans caler', max: ['cales', 0] }, { temps: true }]
  });

  def('nuit-monges', {
    carte: 'esterel', vehicule: 'sanglier', genre: 'randonnee', saute: true, allure: 6.5,
    ligne: [[1381, 2461], [1591, 2141], [1604, 2106], [1552, 1977], [1611, 1933]],
    etapes: [
      { t: 'Ne roulez jamais plus vite que vos phares n’éclairent', pts: [{ g: 'semis', pas: 70 }, { p: [1592, 2124] }] },
      { t: 'Voilà le col. Montez encore, jusqu’en haut de la crête', pts: [{ g: 'semis', pas: 70 }, { s: -3, g: 'arret', r: 5, d: 0.6 }] }
    ],
    buts: [{ t: 'Ne pas sortir de la piste', max: ['hors', 0] }, { t: 'Ne toucher aucun rocher', max: ['chocs', 0] }]
  });

  /* ---------------------------------------------------------------- chronos */

  def('speciale-barnabe', {
    carte: 'barnabe', vehicule: 'sauterelle', genre: 'chrono', faute: 5, manque: true, niveau: 0.8,
    ligne: [[1547, 1200], [1236, 1060], [878, 894], [702, 1205], [539, 1544]],
    objets: [{ genre: 'table', s: 460, a: 2.7, b: 0.75, c: 5, plat: 1, nature: 6 }, { genre: 'table', s: 1050, a: 2.6, b: 0.75, c: 5, plat: 1, nature: 6 }],
    etapes: [
      { t: 'Sept cents mètres jusqu’au carrefour des Baous', pts: [{ g: 'semis', pas: 70 }, { s: 424, dit: 'Une bosse\u00a0: bien droit, les gaz réguliers', ton: 'etape' }, { g: 'semis', pas: 70 }, { p: [840, 905] }] },
      { t: 'Plein sud, le long du Serre', pts: [{ g: 'semis', pas: 70 }, { s: 1014, dit: 'Encore une bosse, en descente', ton: 'etape' }, { g: 'semis', pas: 70 }, { s: -4 }] }
    ],
    buts: [{ temps: true }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
  });

  def('speciale-esterel', {
    carte: 'esterel', vehicule: 'tarasque', genre: 'chrono', faute: 5, manque: true, niveau: 0.8,
    ligne: [[1182, 2344], [1604, 2106], [1591, 1954], [1698, 1798], [1629, 1616], [1747, 1459], [1606, 1294], [1517, 1123], [1481, 1033]],
    etapes: [
      { t: 'Du Trayas au col des Monges', pts: [{ g: 'semis', pas: 75 }, { p: [1604, 2106] }] },
      { t: 'Vers la crête\u00a0: la piste serpente', pts: [{ g: 'semis', pas: 75 }, { p: [1747, 1459] }] },
      { t: 'La crête, jusqu’à la Cadière', pts: [{ g: 'semis', pas: 75 }, { s: -4 }] }
    ],
    buts: [{ temps: true }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
  });

  def('speciale-esteron', {
    carte: 'esteron', vehicule: 'tarasque', genre: 'chrono', ciel: 'voile', faute: 5, manque: true, niveau: 0.8,
    ligne: [[2262, 1648], [2360, 1783], [2436, 1803], [2447, 1868], [2471, 1917], [2484, 1870], [2460, 1824], '2457.5,1817 2453,1811.5 2447,1808.5 2441,1806.3', [2400, 1796], '2380,1750 2350,1715 2312,1665 2290,1642 2282,1610 2262,1575'],
    etapes: [
      { t: 'La rampe, puis le gué sans lever le pied', pts: [{ g: 'semis', pas: 60 }, { p: [2446, 1807] }] },
      { t: 'Le tour du banc, et retour par le gué', pts: [{ g: 'semis', pas: 60 }, { p: [2422, 1800], dans: 400 }] },
      { t: 'Par les galets jusqu’au grand banc de sable', pts: [{ g: 'semis', pas: 55, l: 5.5 }, { s: -3, l: 5.5 }] }
    ],
    buts: [{ temps: true }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
  });

  def('rivaux', {
    carte: 'esterel', vehicule: 'sauterelle', genre: 'course', compte: 3, saute: true, niveau: 0.85,
    ligne: [[505, 770], [600, 870], [651, 1291], [690, 1420], [770, 1275], [750, 807], [560, 846]],
    rivaux: [
      { nom: 'Malo', id: 'sauterelle', couleur: '#c8462b', s: 170, e: 0.7, niveau: 0.2, allant: 0.68 },
      { nom: 'Inès', id: 'sauterelle', couleur: '#2f6f9e', s: 95, e: -0.7, niveau: 0.4, allant: 0.73 },
      { nom: 'Bastien', id: 'sauterelle', couleur: '#d8a021', s: 35, e: -0.7, niveau: 0.6, allant: 0.78 }
    ],
    etapes: [
      { t: 'Par le Pont Sarrazin, puis le vallon', pts: [{ g: 'semis', pas: 90 }, { p: [690, 1420] }] },
      { t: 'Remontez par la Rague', pts: [{ g: 'semis', pas: 90 }, { p: [750, 807] }] },
      { t: 'La descente en épingles, et l’arrivée', pts: [{ g: 'semis', pas: 70 }, { s: -22 }] }
    ],
    buts: [{ t: 'Finir premier', test: function (M, fin) { return fin ? M.place === 1 : null; } }, { t: 'Ne toucher personne', max: ['contacts', 0] }]
  });

  /* ---------------------------------------------------------------- coups de main */

  def('depannage', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'secours', ciel: 'humide', mode: '4rm', allure: 4, doux: 0.7, niveau: 0.1,
    autre: { nom: 'La Tarasque en panne', id: 'tarasque', couleur: '#c9b458', p: [666, 498.2], cap: 83 },
    ligne: [[600, 520], [669, 494], [712, 486], [745, 540], [784, 645], [800, 705]],
    etapes: [
      { t: 'Au bord de la route, un buggy attend de l’aide', vers: 'autre', pts: [{ p: [675, 494], g: 'arret', r: 3, d: 0.5, dit: 'On vous accroche par l’arrière. Tendez le câble doucement', ton: 'etape' }] },
      { t: 'Partez au pas, le câble tendu', attend: function (M) { return M.n.crochet > 0; } },
      { t: 'Emmenez-le vers le village, sans à-coup', pts: [{ g: 'semis', pas: 60, l: 5 }, { p: [755, 599.3], l: 5 }] },
      { t: 'Ça descend\u00a0: au pas, il ne faut pas qu’il vous rattrape', pts: [{ p: [774.4, 613.7], l: 5 }, { p: [781.1, 628.5], l: 5 }] },
      { t: 'Le village du Plan\u00a0: arrêtez-vous sur la place', pts: [{ s: -4, g: 'arret', r: 5, d: 0.8 }] }
    ],
    conduite: [{ s: 246, v: 1.7 }, { s: 290, v: 3 }],
    remorque: remorquer, reprise: reprendreRemorque,
    buts: [{ t: 'Sans à-coup sur le câble', max: ['accoups', 0] }, { temps: true }]
  });

  def('berger', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'secours', ciel: 'brume', allure: 4,
    charge: { genre: 'foin', kg: 66, n: 3 },
    ligne: [[470, 2097], [380, 2079.5], '376,2077.5 373.5,2074 372,2070 371.5,2066 370.5,2062 370.5,2058 369.8,2054 370.5,2050 373,2046 374.7,2042 376.3,2038 377,2034 377.7,2030 379.5,2026 382.5,2022.5 386.5,2019.7 389.5,2016 392,2012 392.5,2008 391.7,2004 391.7,2000 393,1996 393,1988 391.5,1980 391,1976 391,1968 392.5,1964 395,1960 396,1956 396,1936 396,1932 394,1928 391.5,1924'],
    etapes: [
      { t: 'Trois bottes à l’arrière\u00a0: longez le champ, en douceur', pts: [{ p: [420, 2089] }, { p: [370.7, 2063], l: 4.5 }] },
      { t: 'Le sentier penche\u00a0: le corps vers l’amont', pts: [{ p: [377, 2034], l: 4.5 }, { p: [391.2, 2013], l: 4.5 }] },
      { t: 'De terrasse en terrasse, penché en avant', pts: [{ p: [393, 1992], l: 4.5 }, { p: [392.5, 1966], l: 4.5 }] },
      { t: 'Encore un replat sous les pins, et voilà les ruines', pts: [{ p: [396, 1944], l: 4.5 }, { s: -2.5, g: 'arret', r: 4, d: 0.8 }] }
    ],
    buts: [{ t: 'Sans perdre une botte', test: function (M, fin) { return M.charge.n < M.charge.plein ? false : fin ? true : null; } }, { t: 'Garder l’avant au sol', max: ['levees', 0] }]
  });

  def('citerne', {
    carte: 'esterel', vehicule: 'tarasque', genre: 'secours', ciel: 'voile', saute: true, allure: 7, doux: 0.7, niveau: 0.1, allant: 0.72,
    charge: { genre: 'eau', kg: 225, n: 200, bac: { max: 330, L: 1.05, l: 0.95 } },
    ligne: [[1002, 445], [939, 533], [1113, 1086], [1365, 1246]],
    etapes: [
      { t: 'La benne est pleine\u00a0: partez en douceur', pts: [{ g: 'semis', pas: 100 }, { p: [1113, 1086] }] },
      { t: 'Encore trois cents mètres jusqu’à la citerne', pts: [{ g: 'semis', pas: 90 }, { s: -4, g: 'arret', r: 5, d: 1 }] }
    ],
    buts: [{ t: 'Arriver avec plus de 180 litres', test: function (M, fin) { return M.charge.n < 180 ? false : fin ? true : null; } }, { temps: true }]
  });

  def('colis', {
    carte: 'barnabe', vehicule: 'sauterelle', genre: 'secours', saute: true, allure: 9,
    charge: { genre: 'colis', kg: 6, n: 1, supporte: 1.6 },
    ligne: [[2433, 1153], [1765, 1260]],
    etapes: [
      { t: 'Le colis est dans votre dos\u00a0: debout dans les bosses', pts: [{ g: 'semis', pas: 100 }, { p: [2065, 1400] }] },
      { t: 'La route, puis le hameau', pts: [{ g: 'semis', pas: 100 }, { s: -4, g: 'arret', r: 5, d: 1 }] }
    ],
    buts: [{ t: 'Colis intact', test: function (M, fin) { return M.charge.sante < 0.98 ? false : fin ? true : null; } }, { temps: true }]
  });

  /* ---------------------------------------------------------------- trial : cinq secondes par faute, quoi qu’il arrive on continue */

  def('trial-1', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'trial', faute: 5, allure: 2.2, couloir: 5,
    ligne: [[1443, 1470], '1437,1467 1429,1466 1425,1464.5 1421,1462.5 1417,1460.5 1409,1458.5 1401,1459 1397,1461 1393,1463 1387,1469 1383,1471 1379,1473 1376.5,1476.5 1376.5,1480.5 1378,1484 1381.5,1485.7 1384.5,1487.2 1385.5,1490.5 1385.5,1494.5 1387,1498.5 1390,1502 1391,1506 1391,1509 1390.5,1516.5 1391,1520.5 1395,1528.5 1397,1532.5'],
    objets: [{ genre: 'rondin', s: 42, e: 0, cap: 4, a: 3.4, b: 0.10, dy: -0.03 }, { forme: 'dalle', s: 78, e: -0.55, cap: 20, a: 2.2, b: 0.22, c: 1.6, nature: 0, dy: -0.03 }, { forme: 'dalle', s: 79.5, e: 0.7, cap: 200, a: 2.2, b: 0.20, c: 1.6, nature: 0, dy: -0.03 }, { genre: 'rondin', s: 115, e: 0, cap: 6, a: 3.4, b: 0.12, dy: -0.03 }],
    etapes: [{ t: 'Six portes\u00a0: sans toucher, sans reculer, sans s’arrêter', pts: [{ p: [1417, 1460.5], l: 3 }, { p: [1393, 1463], l: 2.8 }, { p: [1376.5, 1480], l: 2.8 }, { p: [1385.5, 1493], l: 2.8 }, { p: [1390.5, 1504], l: 2.8 }, { s: -2, l: 2.8 }] }],
    buts: [{ t: 'Cinq pénalités au plus', max: ['fautes', 5] }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
  });

  def('trial-2', {
    carte: 'esteron', vehicule: 'sanglier', genre: 'trial', faute: 5, allure: 2, couloir: 4.5,
    ligne: [[2450, 1842], '2452,1848 2454,1852.5 2457,1855.8 2460.3,1856.8 2464,1857.2 2468,1858.8 2471.6,1861.6 2473,1866 2472.4,1871 2467,1875 2459,1873.5 2453.5,1879 2456,1886 2463,1888.5 2469,1884 2473,1878.6 2477,1875.6 2484,1875'],
    objets: [
      { forme: 'arrondie', s: 12, e: -2.1, cap: 30, a: 1.5, b: 0.95, c: 1.5, nature: 4, dy: -0.12 }, { forme: 'usee', s: 12.5, e: 2.2, cap: 80, a: 2.0, b: 0.90, c: 1.2, nature: 4, dy: -0.12 },
      { genre: 'rondin', s: 26.6, e: 0.2, cap: -8, a: 3.8, b: 0.12, dy: -0.03 },
      { forme: 'usee', s: 29, e: 1.7, cap: 10, a: 1.7, b: 0.75, c: 1.2, nature: 4, dy: -0.12 }, { forme: 'arrondie', s: 33, e: -1.8, cap: 140, a: 1.6, b: 0.85, c: 1.5, nature: 4, dy: -0.12 },
      { forme: 'dalle', s: 43, e: -0.6, cap: 15, a: 2.1, b: 0.24, c: 1.7, nature: 4, dy: -0.04 }, { forme: 'dalle', s: 44.6, e: 0.65, cap: 190, a: 2.1, b: 0.22, c: 1.7, nature: 4, dy: -0.04 },
      { forme: 'arrondie', s: 55, e: 1.8, cap: 60, a: 1.5, b: 0.8, c: 1.4, nature: 4, dy: -0.12 }, { forme: 'usee', s: 60, e: -1.8, cap: 100, a: 1.9, b: 0.8, c: 1.2, nature: 4, dy: -0.12 },
      { genre: 'rondin', s: 69, e: 0.1, cap: 10, a: 3.8, b: 0.13, dy: -0.03 }, { genre: 'rondin', s: 70.6, e: -0.2, cap: -7, a: 3.4, b: 0.10, dy: -0.03 }
    ],
    etapes: [{ t: 'Sept portes entre les blocs\u00a0: au ralenti', pts: [{ s: 12, l: 2.8 }, { s: 22.8, l: 2.8 }, { s: 36, l: 2.8 }, { s: 47, l: 2.8 }, { s: 57.5, l: 2.8 }, { s: 74, l: 2.8 }, { s: -2, l: 2.8 }] }],
    buts: [{ t: 'Cinq pénalités au plus', max: ['fautes', 5] }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
  });

  def('trial-3', {
    carte: 'barnabe', vehicule: 'sanglier', genre: 'trial', ciel: 'voile', faute: 5, allure: 1.7, couloir: 4.5, gamme: 'L', mode: 'bloque',
    ligne: [[742, 1284], '734,1283.5 730,1284 722,1284 718,1285 714,1285.5 706,1285.5 702,1284.5 698,1282.5 694,1282 691.5,1286 693,1290 695,1294 694.5,1298 694.5,1306 696.5,1310 698.5,1314 700,1318 701.5,1322 704.5,1325 707.5,1328 711.5,1331'],
    conduite: [{ s: 0, m: 'bloque', t: 'L' }],
    etapes: [{ t: 'Sept portes dans les dalles\u00a0: lisez loin', pts: [{ p: [718, 1285], l: 2.8 }, { p: [702, 1284.5], l: 2.8 }, { p: [692.7, 1289], l: 2.8 }, { p: [694.5, 1302], l: 2.8 }, { p: [698.5, 1314], l: 2.8 }, { p: [703, 1323.5], l: 2.8 }, { s: -2, l: 2.8 }] }],
    buts: [{ t: 'Cinq pénalités au plus', max: ['fautes', 5] }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
  });

  def('trial-4', {
    carte: 'esterel', vehicule: 'tarasque', genre: 'trial', faute: 5, allure: 1.8, couloir: 5, gamme: 'L', mode: 'bloque',
    ligne: [[1530, 2180], '1533,2176 1537,2173.5 1541,2172 1545,2173.5 1549,2176 1552,2179 1556,2180 1560,2179.5 1564,2177.5 1568,2175.5 1572,2173.5 1576,2171.5 1580,2169 1579,2165 1575,2163 1571,2159.5 1568,2156.5 1565,2153 1561,2154.5 1558,2157.5 1557.5,2160.5'],
    objets: [
      { forme: 'bloc', s: 10, e: -2.5, cap: 6, a: 2.1, b: 1.25, c: 2.7, nature: 1, dy: -0.15 }, { forme: 'chaos', s: 11, e: 2.2, cap: -12, a: 1.4, b: 0.95, c: 2.0, nature: 1, dy: -0.12 },
      { forme: 'bloc', s: 32, e: -2.75, cap: 20, a: 2.5, b: 1.7, c: 2.5, nature: 1, dy: -0.2 }, { forme: 'bloc', s: 33, e: 2.45, cap: -4, a: 2.0, b: 1.15, c: 2.6, nature: 1, dy: -0.15 },
      { forme: 'plaque', s: 36.6, e: -0.7, cap: 80, a: 1.5, b: 0.36, c: 1.0, nature: 1, dy: -0.04 }, { forme: 'plaque', s: 38.4, e: 0.75, cap: 260, a: 1.5, b: 0.36, c: 1.0, nature: 1, dy: -0.04 },
      { forme: 'bloc', s: 52, e: -2.4, cap: 0, a: 2.0, b: 1.2, c: 2.7, nature: 1, dy: -0.15 }, { forme: 'chaos', s: 53, e: 2.15, cap: 14, a: 1.4, b: 0.9, c: 1.9, nature: 1, dy: -0.12 },
      { forme: 'plaque', s: 66.5, e: 0, cap: 0, a: 2.6, b: 0.34, c: 1.3, nature: 1, dy: -0.04 },
      { forme: 'plaque', s: 85, e: 0.75, cap: 90, a: 1.5, b: 0.42, c: 1.0, nature: 1, dy: -0.04 }, { forme: 'plaque', s: 86.9, e: -0.7, cap: 270, a: 1.5, b: 0.42, c: 1.0, nature: 1, dy: -0.04 }
    ],
    conduite: [{ s: 0, m: 'bloque', t: 'L' }],
    etapes: [{ t: 'Six portes sur le rocher rouge\u00a0: montez en face', pts: [{ s: 11, l: 2.9 }, { p: [1549.6, 2176.7], l: 3 }, { s: 33, l: 2.9 }, { s: 52.5, l: 2.9 }, { s: 70, l: 3 }, { s: -1.5, l: 3 }] }],
    buts: [{ t: 'Cinq pénalités au plus', max: ['fautes', 5] }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
  });

  def('trial-5', {
    carte: 'barnabe', vehicule: 'tarasque', genre: 'trial', faute: 5, allure: 1.9, couloir: 5, gamme: 'L', mode: 'bloque',
    ligne: [[2043, 682], '2051,678 2059,674 2067,670 2074,663.5 2073.5,655.5 2067.5,649.5 2063,643 2055,648 2048.5,646 2048.5,638 2049,630 2057,630 2065,632.5 2073,630 2081,633.5 2084.5,641.5 2090,649.5 2091.5,657.5 2090.5,665.5 2085,672.5 2079,678.5 2072,684 2064,686 2056,690'],
    objets: [
      { forme: 'usee', s: 25.5, e: 0.8, cap: 90, a: 1.7, b: 0.5, c: 1.2, nature: 0, dy: -0.06 }, { forme: 'usee', s: 27.8, e: -0.8, cap: 270, a: 1.7, b: 0.5, c: 1.2, nature: 0, dy: -0.06 },
      { forme: 'dalle', s: 100, e: 0, cap: 3, a: 2.6, b: 0.40, c: 1.7, nature: 0, dy: -0.03 }, { forme: 'dalle', s: 103.4, e: 0.1, cap: 184, a: 2.6, b: 0.46, c: 1.7, nature: 0, dy: -0.03 },
      { forme: 'usee', s: 178, e: -0.8, cap: 80, a: 1.7, b: 0.55, c: 1.2, nature: 0, dy: -0.06 }, { forme: 'usee', s: 194, e: 0.8, cap: 95, a: 1.7, b: 0.55, c: 1.2, nature: 0, dy: -0.06 }
    ],
    conduite: [{ s: 0, m: 'bloque', t: 'L' }],
    etapes: [
      { t: 'Entrez dans le chaos, au pas', pts: [{ p: [2059, 674], l: 3 }, { p: [2074, 663.5], l: 3 }, { p: [2067.5, 649.5], l: 3 }, { p: [2055, 648], l: 3 }] },
      { t: 'La moitié est faite. Le plus raide arrive', pts: [{ p: [2049, 630], l: 3 }, { p: [2065, 632.5], l: 3 }, { p: [2084.5, 641.5], l: 3 }, { p: [2090.5, 665.5], l: 3 }, { p: [2079, 678.5], l: 3 }, { s: -2, l: 3 }] }
    ],
    buts: [{ t: 'Cinq pénalités au plus', max: ['fautes', 5] }, { t: 'Aucune pénalité', max: ['fautes', 0] }]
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
    a.frein = borne((a.frein || 0) + borne((300 - f) / 300, -2.5, 1) * 0.30 * dt, 0, 0.22); o.freins = borne((v.vitesse < 0.12 && w.vitesse < 0.12 ? (f > 900 ? 0 : 0.5) : a.frein) + 0.7 * max(0, e - 0.05), 0, 0.9);
    /* un à-coup : le câble claque */
    M.n.force = max(f, (M.n.force || 0) - 6000 * dt); if (f > 5200) { if (!(M.n.sec > 0)) { M.n.accoups++; M.message('Le câble a claqué\u00a0: plus doucement', 'attention', 3); } M.n.sec = 1.2; } else M.n.sec = (M.n.sec || 0) - dt;
  }
  function reprendreRemorque(M, v, S) {
    var a = M.autre, Q = GG.sim.quadPhysique, c = v.cap * RAD; if (!a.v || !M.n.crochet) return;
    Q.decrocher(a.v); Q.replacer(a.v, { x: v.x - sin(c) * 6.2, z: v.z + cos(c) * 6.2, cap: v.cap, vitesse: 0 }); if (a.fenetre) a.fenetre.suivre(a.v.x, a.v.z, 1e9, 0, 0); Q.accrocher(a.v, { vehicule: v });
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
  var RESEAU = null;
  function reseau(S) {
    var cle = S.carte || S;
    if (RESEAU && RESEAU.cle === cle) return RESEAU;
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
    return RESEAU = { cle: cle, N: N, T: T };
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
    if (r) return { x: S.x0 + r[0], z: S.z0 + r[1], cap: r[2] };
    for (s = P.s; s <= min(L.long, P.s + 6); s += 1) {
      L.en(s, o); c = o.cap * RAD;
      a = S.base(o.x + cos(c), o.z + sin(c)) - S.base(o.x - cos(c), o.z - sin(c)); b = S.base(o.x + sin(c) * 1.2, o.z - cos(c) * 1.2) - S.base(o.x - sin(c) * 1.2, o.z + cos(c) * 1.2);
      e = S.eau(o.x, o.z); e = abs(a) * 1.4 + abs(b) + (s - P.s) * 0.02 + (e > -1e8 && e - S.base(o.x, o.z) > 0.2 ? 2 : 0) + S.troncs(o.x, o.z, 0.8, TR) * 3;
      if (e < best) { best = e; bs = s; }
    }
    L.en(bs, o);
    return { x: o.x, z: o.z, cap: o.cap };
  }

  /* les roches du jeu, par leur nom : pays, longueur, hauteur, largeur (m). Leur rang change quand on en ajoute : on prend la plus ressemblante de celles qui sont là */
  var ROCHES = { arrondie: [0, 1.41, 0.97, 1.45], usee: [0, 2.05, 0.96, 1.10], dalle: [0, 2.21, 0.39, 1.55], bloc: [1, 2.06, 1.12, 2.64], chaos: [1, 2.16, 0.95, 1.78], plaque: [1, 1.92, 0.65, 1.52] };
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
      T.push({ genre: t.forme ? (k < 0 ? 'dome' : 'forme') : t.genre, x: o.x, y: S.hauteur(o.x, o.z, L ? L.haut : undefined) + nb(t.dy, 0), z: o.z, cap: (c % 360 + 360) % 360, a: t.a, b: t.b, c: t.c, forme: k, nature: t.nature });
    }
    for (i = 0; i < T.length; i++) poses.push(S.poser(T[i]));
  }

  /* ================================================================== 4. ce que l’on porte : foin, eau, colis fragile */

  /*
   * Le chargement vit de ce que ressent la machine : une force de côté, une bosse, un coup de frein. C.maj(v, dt) rend un message, ou rien.
   *   foin    des bottes sanglées ; en dévers ou en virage, elles glissent peu à peu, puis lâchent l’une après l’autre ; un grand choc les arrache
   *   eau     un bac ouvert : la surface balance (période propre du bac) ; ce qui passe par-dessus le bord est perdu
   *   colis   sur le dos du pilote : ses jambes amortissent quand il est debout ; chaque coup au-delà de ce qu’il supporte l’abîme
   */
  function chargement(d) {
    var C = { genre: d.genre, kg: d.kg, n: d.n, plein: d.n, sante: 1, penche: { x: 0, z: 0 }, tombees: [], place: d.place || 'arriere' };
    var ax = 0, az = 0, wx = 0, wz = 0, px = 0, py = 0, pz = 0, neuf = true, cote = 0, glisse = 0, repos = 0, choc = 0, gx = 0, gz = 0;
    /* litres au-dessus du bord, quand la surface penche de t (tangente) sur la longueur L ; b : ce qu’il reste jusqu’au bord */
    function coin(t, L, l, b) { var h = abs(t) * L / 2 - b; return h > 0 ? 500 * h * h / abs(t) * l : 0; }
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
        repos -= dt;
        if (choc > d.supporte) { e = C.sante; C.sante = max(0, C.sante - (choc - d.supporte) * dt * 0.9); if (repos <= 0 && (e > 0.98) !== (C.sante > 0.98) || (e > 0.5) !== (C.sante > 0.5)) { repos = 5; dit = C.sante > 0.5 ? 'Le colis a cogné' : 'Le colis est bien cabossé'; } }
        if (v.retourne > 0.5) C.sante = min(C.sante, 0.4);
        C.force = choc;
      }
      return dit;
    };
    return C;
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
   * C = conducteur(S, L, id, {niveau, ecart, V}) ; C.agir(v, j, dt) remplit j comme le ferait un joueur : il vise un point devant lui sur la ligne et
   * tient l’allure. C.s : où il en est. Il ne sait rien de plus qu’un humain qui connaît la piste.
   */
  function conducteur(S, L, id, o) {
    o = o || {};
    var F = GG.sim.quadPhysique.VEHICULES[id], Fl = F.gabarit.L, Fg = F.gabarit.l, E = F.essieux[1] - F.essieux[0], B = F.braquage * RAD, p = {}, C = { s: nb(o.s, 0), ecart: nb(o.ecart, 0), V: o.V || allures(S, L, id, nb(o.niveau, 0.6), o.plafond, o.allant), cumul: 0.1, but: 0, err: 0, vit: 0, elan: 0, cote: 0, suivi: 0, courtois: !!o.courtois, doux: nb(o.doux, 0), pied: 0, frein: 0, prise: 0 };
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
          if (v.vitesse < -0.06 && j.freins < 0.5) C.prise = C.pied + 0.10;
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
     * sur les talons, il serre à droite et lève un peu le pied (C.courtois) : c’est la règle des rallyes-raids, et la seule façon de doubler sur un chemin. Règle C.ecart ;
     * rend l’allure à ne pas dépasser (m/s). « ou » : son écart de croisière.
     */
    function cote(v, s) { L.en(s, p); var k = p.cap * RAD; return (v.x - p.x) * cos(k) + (v.z - p.z) * sin(k); }      /* à combien de mètres à droite de la ligne */
    C.doubler = function (v, autres, ou, dt) {
      var vit = max(0, v.vitesse), i, b, u, e = cote(v, C.s), l = false, k = false, d = 99, eb = 0, vb = 0, m = 9, but = ou, suivi = false, droit = true, g = Fl + 0.5, r = 99;
      for (i = 0; i < autres.length; i++) {
        b = autres[i]; if (!b.v || b.v === v) continue;
        u = b.s - C.s; if (u < 0.6 && u > -7 - 0.5 * vit) suivi = true;
        if (u > -2.4 && u < 6 + 1.6 * vit && u < d) { d = u; eb = cote(b.v, b.s); vb = b.v.vitesse; }
      }
      for (i = 0; i <= 6 + 1.4 * vit; i += 3) { L.en(C.s + i, p); if (i < 13) m = min(m, p.w > 0 ? p.w : 2.5); if (abs(p.k) * vit * vit > 2.6) droit = false; }
      m = max(0.15, m - Fl / 2 - 0.05);
      C.suivi = !C.courtois ? 0 : suivi ? C.suivi + dt : C.suivi > 0 ? max(0, C.suivi - 2 * dt) : min(0, C.suivi + dt); if (C.suivi > 7) C.suivi = -4;      /* il ne passe pas ? tant pis, on repart */
      if (d > 90) { C.cote = 0; if (C.suivi > 0.4) but = m; }
      else if (d < 2.6) { C.cote = e < eb ? -1 : 1; but = eb + C.cote * (g + 0.2); }      /* côte à côte : chacun de son côté, et l’on finit */
      else {
        if (droit || C.cote && d < 6) { l = eb - g >= -m; k = eb + g <= m; }      /* la place à gauche, la place à droite */
        C.cote = l && k ? C.cote || (abs(eb - e) > 0.15 ? (eb > e ? -1 : 1) : ou > 0 ? 1 : -1) : l ? -1 : k ? 1 : 0;
        but = C.cote ? eb + C.cote * (g + 0.2) : C.courtois ? m : 0;
      }
      C.ecart += borne(borne(but, -m, m) - C.ecart, -2.2 * dt, 2.2 * dt);
      if (d < 90 && d > 0.6 && (!C.cote || abs(eb - e) < g - 0.15)) r = max(0, vb + 0.7 * (d - Fg - 1 - 0.2 * vit));
      if (C.suivi > 1 && m > 0.85) r = min(r, max(2.6, 0.55 * C.but));
      return r;
    };
    /* plafond : ce que la situation permet, en plus de la ligne (m/s) */
    C.agir = function (v, j, dt, plafond) {
      var vit = max(0, v.vitesse), d = borne(1.9 + 0.48 * vit, 2.2, 11), c, k;
      C.s = max(C.s - 2, L.proche(v.x, v.z, C.s, 3, 4 + 3 * vit * max(dt, 0.02) + 4));
      L.en(C.s, p); c = p.cap * RAD; k = (v.x - p.x) * cos(c) + (v.z - p.z) * sin(c) - C.ecart;      /* de combien on est à droite de là où l’on voudrait être : en dévers, on vise au-dessus */
      L.en(C.s + d, p); c = p.cap * RAD; k = C.ecart - borne(0.8 * k, -0.9, 0.9); j.direction = C.viser(v, p.x + cos(c) * k, p.z + sin(c) * k);
      d = min(L.n - 1, floor(C.s + 0.2 * vit)); c = C.V[d]; for (k = min(L.n - 1, floor(C.s + 0.7 * vit)); k > d; k--) c = min(c, C.V[k]); if (abs(C.err) > 28) c = min(c, 3.2);
      C.gaz(v, j, min(c, nb(plafond, 99)), dt);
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
    var c = COINS[D.carte], q = D.sol || {}, f = function (l) { return (l || []).map(function (t) { return { x: t.x + c[0], z: t.z + c[1], r: t.r, L: t.L, cap: t.cap }; }); }, l = f(q.degage).concat(couloir(D, c));
    return l.length || q.bourbiers ? { degage: l, bourbiers: f(q.bourbiers) } : null;
  }
  /*
   * Là où la ligne quitte les pistes, on a fait le ménage : une roche semée au hasard n’a rien à faire sous les roues, et la difficulté ne doit pas changer le jour où l’on
   * redessine les roches. Un rond par mètre, de la largeur de la machine. Les vraies marches, les vraies dalles restent : elles sont dans le relief.
   */
  function couloir(D, c) {
    var l = D.ligne || [], r = [], i, k, L, a = null, S = { x0: c[0], z0: c[1] }, F = GG.sim.quadPhysique && GG.sim.quadPhysique.VEHICULES[D.vehicule], g = (F ? F.gabarit.L / 2 : 0.6) - 0.15;
    for (i = 0; i < l.length; i++) {
      if (typeof l[i] !== 'string') { a = l[i]; continue; }
      L = ligne(S, a ? [a, l[i]] : [l[i]]); for (k = 0; k < L.n; k++) r.push({ x: L.x[k], z: L.z[k], r: g });
      a = l[i].split(' ').pop().split(',').map(Number);
    }
    return r;
  }
  /* l’étoile de temps : 1,3 fois le temps du conducteur simulé, arrondi à la dizaine de secondes ; et ce qu’on en dit */
  function argent(id) { return TEMPS[id] ? ceil(TEMPS[id] * 0.13) * 10 : 0; }
  function texteBut(id, b) {
    if (b.t) return b.t;
    var s = argent(id), m = floor(s / 60); s -= m * 60;
    return 'En moins de ' + (m ? m + (s ? '\u00a0min\u00a0' + s : m > 1 ? ' minutes' : ' minute') : s + ' secondes');
  }
  function creer(qui, S, o) {
    o = o || {};
    var li = qui && typeof qui === 'object' ? qui.libre || qui : null, D = li ? (li.parcours && li.jeu !== 'balade' ? DEFS[li.parcours] : BALADE) : DEFS[qui];
    if (!D || D.carte && D.carte !== S.id) return null;
    var id = o.vehicule || li && li.vehicule || D.vehicule || 'sanglier', F = GG.sim.quadPhysique.VEHICULES[id], FL = F.gabarit.L / 2, Fl = F.gabarit.l / 2, P = [], L = null, i, j, k, e, p, q, s, x, z;
    var poses = [], fins = [], px = 0, pz = 0, neuf = true, horloge = 0, tHors = 0, tPiste = 0, tArret = 0, tRecul = 0, dRecul = 0, enRecul = false, tRacle = 0, tLeve = 0, tChoc = 0, tDuree = 0, tEtape = 0, aide = false, sArret = 0, dehors = false, immobile = false, PI = {}, PV = {}, quand = -99, dernier = '', boite = null, DES = [], ZERO = [0, 0], MSG = { texte: '', ton: '', duree: 0 }, vu = 0, contact = 0;

    /* ---- la ligne, les obstacles posés, les passages */
    if (D.ligne) { L = ligne(S, D.ligne); L.haut = D.pont ? 1e9 : undefined; }      /* sans altitude, le sol rend la rivière, sous le tablier : juste pour qui passe dessous */
    if (D.objets) poser(S, L, D.objets, poses);
    s = 0;
    for (i = 0; L && i < D.etapes.length; i++) {
      e = D.etapes[i];
      for (j = 0; e.pts && j < e.pts.length; j++) {
        p = e.pts[j];
        if (p.g === 'semis') { P.push({ semis: p, etape: i }); continue; }
        if (p.p) { s += nb(p.loin, 0); x = L.proche(S.x0 + p.p[0], S.z0 + p.p[1], s, 0, nb(p.dans, 1e9)); if (p.dans === undefined) { for (q = s; q < L.long; q += 1) if (abs(L.x[floor(q)] - S.x0 - p.p[0]) + abs(L.z[floor(q)] - S.z0 - p.p[1]) < L.d + 3) { x = L.proche(S.x0 + p.p[0], S.z0 + p.p[1], q, 0, 8); break; } } s = x; }
        else if (p.s !== undefined) s = p.s < 0 ? L.long + p.s : p.s;
        P.push(passage(S, L, p, s, i));
      }
    }
    for (i = P.length - 1; i >= 0; i--) if (P[i].semis) {
      e = []; semer(S, L, P[i].semis, i ? P[i - 1].s : 0, i + 1 < P.length ? P[i + 1].s : L.long, P[i].etape, e); e.unshift(i, 1); P.splice.apply(P, e);
    }
    var M = {
      id: D.id, carte: S.id, genre: D.genre, vehicule: id, libre: !!li, ligne: L,
      depart: null, reprise: null, etat: 'encours', cause: '', etapes: [], etape: 0, portes: [], zones: [], passages: P, passage: 0, cible: null, objectifs: [], or: 0, argent: 0,
      temps: 0, penalites: 0, distance: 0, parti: false, dt: 0, ancres: null, compte: nb(D.compte, 0), avance: 0,
      n: { chocs: 0, talons: 0, touches: 0, ventre: 0, racle: 0, reculs: 0, arrets: 0, cales: 0, tonneaux: 0, hors: 0, levees: 0, fond: 0, patine: 0, air: 0, vmax: 0, treuil: 0, reprises: 0, portes: 0, manquees: 0, fautes: 0, contacts: 0, accoups: 0, redescentes: 0, vite: 0, place: 1, vues: 0, dors: 0 },
      charge: D.charge ? chargement(D.charge) : null, autres: [], autre: null, adversaires: [], place: 1
    }, N0 = M.n, CIBLE = { x: 0, y: 0, z: 0, genre: '', distance: 0 };
    if (TEMPS[D.id]) { M.or = Math.round(TEMPS[D.id] * 1.08 * 10) / 10; M.argent = argent(D.id); }
    if (D.ancres) M.ancres = D.ancres.map(function (t) { return { x: S.x0 + t[0], y: S.base(S.x0 + t[0], S.z0 + t[1]) + nb(t[2], 0.5), z: S.z0 + t[1] }; });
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
    M.reprise = { x: x, z: z, cap: k, vitesse: 0, mode: M.depart.mode, gamme: M.depart.gamme, etape: 0 };

    /* ---- les autres véhicules : celui qu’on dépanne, ceux que l’on court */
    if (D.autre) {
      M.autre = { role: 'panne', nom: D.autre.nom, id: D.autre.id, couleur: D.autre.couleur, x: S.x0 + D.autre.p[0], z: S.z0 + D.autre.p[1], cap: D.autre.cap, detail: 'leger', charge: 0, v: null, fenetre: null, accroche: false, ordres: { direction: 0, gaz: 0, freins: 1, mode: '2rm', gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, parking: true, neutre: true, arriere: false } };
      M.autres.push(M.autre);
    }
    if (D.rivaux) for (i = 0; i < D.rivaux.length; i++) {
      q = D.rivaux[i]; L.en(q.s, PI); k = PI.cap * RAD;
      p = { role: 'rival', nom: q.nom, id: q.id || id, couleur: q.couleur, x: PI.x + cos(k) * q.e, z: PI.z + sin(k) * q.e, cap: PI.cap, detail: 'leger', charge: 0, v: null, fenetre: null, niveau: q.niveau, C: null, arrive: 0, coince: 0, ordres: {}, joueur: { direction: 0, gaz: 0, freins: 1, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: false } };
      p.C = conducteur(S, L, p.id, { niveau: q.niveau, allant: q.allant, s: q.s, ecart: q.e, courtois: true }); p.e0 = q.e; p.s = q.s; M.autres.push(p); M.adversaires.push(p);
    }

    /* ================= ce que l’on dit : une phrase à la fois, jamais deux fois la même en sept secondes */
    function dire(texte, ton, duree) {
      if (!texte || texte === dernier && horloge - quand < 7) return;
      dernier = texte; quand = horloge; MSG.texte = texte; MSG.ton = ton || 'info'; MSG.duree = duree || 3; boite = MSG;
    }
    M.message = function (texte, ton, duree) { if (texte) { dire(texte, ton, duree); return null; } var b = boite; boite = null; return b; };

    function fauter(genre, texte) {
      N0[genre]++; if (!D.faute) return;
      N0.fautes++; M.penalites += D.faute; dire(texte + '\u00a0: + ' + D.faute + ' s', 'attention', 2.5);
    }
    function prochaine() {
      var p = P[M.passage], e = D.etapes[M.etape];
      if (p && p.etape === M.etape) { p.etat = 'prochaine'; CIBLE.x = p.x; CIBLE.y = p.y; CIBLE.z = p.z; CIBLE.genre = p.genre; M.cible = CIBLE; }
      else if (e && e.vers === 'autre' && M.autre) { CIBLE.x = M.autre.v ? M.autre.v.x : M.autre.x; CIBLE.z = M.autre.v ? M.autre.v.z : M.autre.z; CIBLE.y = S.base(CIBLE.x, CIBLE.z); CIBLE.genre = 'vehicule'; M.cible = CIBLE; }
      else M.cible = null;
    }
    function franchir(p, etat, v, j) {
      p.etat = etat; M.passage++; vu = 0; tDuree = 0;
      if (etat !== 'manquee') { q = p.reprise; M.reprise.x = q.x; M.reprise.z = q.z; M.reprise.cap = q.cap; M.reprise.etape = M.etape; if (j) { M.reprise.mode = j.mode; M.reprise.gamme = j.gamme; } if (p.genre === 'arret') N0.vues++; dire(p.dit, p.ton, p.genre === 'arret' ? 4 : 2.5); }
      avancer(v, j);
    }
    /* l’étape est-elle finie ? la suivante commence, et le dit */
    function avancer(v, j) {
      var e, n = 0;
      while (M.etape < D.etapes.length && n++ < 9) {
        e = D.etapes[M.etape]; if (M.passage < M.etapes[M.etape].fin || e.attend && !(v && e.attend(M, v, j || {}, S, tEtape))) break;
        if (e.fin) e.fin(M, v, j);
        M.etape++; tEtape = 0; aide = false; if (M.etape < D.etapes.length) dire(D.etapes[M.etape].t, 'etape', 4);
      }
      if (M.etape >= D.etapes.length && D.etapes.length) finir('gagne');
      else prochaine();
    }
    function juger(fin) {
      var i, b, r, t = M.temps + M.penalites, k = M.objectifs;
      for (i = 0; i < D.buts.length; i++) {
        b = D.buts[i]; if (k[i + 1].tenu === false || b.des > M.etape && !fin) continue;
        if (b.des && !DES[i]) { DES[i] = true; ZERO[i] = b.max && b.max[0] !== 'vmax' ? N0[b.max[0]] : 0; if (b.max && b.max[0] === 'vmax') N0.vmax = 0; }      /* on ne compte qu’à partir de cette étape */
        if (b.temps) r = M.argent && t > M.argent ? false : fin ? true : null;
        else if (b.max) r = N0[b.max[0]] - ZERO[i] > b.max[1] ? false : fin ? true : null;
        else if (b.min) r = N0[b.min[0]] >= b.min[1] ? true : fin ? false : null;
        else r = b.test(M, fin);
        k[i + 1].tenu = r;
      }
    }
    function finir(etat, cause) {
      if (M.etat !== 'encours') return;
      M.etat = etat; M.cause = cause || ''; M.objectifs[0].tenu = etat === 'gagne'; M.cible = null; juger(true);
      if (etat !== 'gagne') for (var i = 1; i < M.objectifs.length; i++) M.objectifs[i].tenu = false;
    }
    M.abandonner = function (cause) { finir('perdu', cause); };

    /* ================= une fois par image, après pas() */
    function piquet(v, q) { var dx = q.x - v.x, dz = q.z - v.z, c = cos(v.cap * RAD), s = sin(v.cap * RAD); return abs(dx * c + dz * s) < FL + 0.03 && abs(dz * c - dx * s) < Fl && abs(v.y - q.y) < 1.4; }
    function passages(v, j, saute, dt) {
      var p = P[M.passage], c, a0, a1, l, i;
      if (p && p.etape === M.etape) {
        CIBLE.distance = sqrt((p.x - v.x) * (p.x - v.x) + (p.z - v.z) * (p.z - v.z) + (p.y - v.y) * (p.y - v.y));
        if (p.genre === 'porte') {
          c = p.cap * RAD; a1 = (v.x - p.x) * sin(c) - (v.z - p.z) * cos(c); l = (v.x - p.x) * cos(c) + (v.z - p.z) * sin(c); a0 = (px - p.x) * sin(c) - (pz - p.z) * cos(c);
          if (!saute && a0 < 0 && a1 >= 0 && abs(l) <= p.largeur / 2 + 0.1) { franchir(p, p.etat === 'touchee' ? 'touchee' : 'passee', v, j); return; }
          if (!saute && a0 < 0 && a1 >= 0 && abs(l) < 14 && !vu) { vu = 1; if (D.manque) { fauter('manquees', 'Porte manquée'); franchir(p, 'manquee', v, j); return; } if (D.saute) { N0.manquees++; franchir(p, 'manquee', v, j); return; } dire('À côté de la porte\u00a0: revenez la prendre', 'attention', 3.5); }
          if (!saute && a0 >= 0 && a1 < 0 && abs(l) <= p.largeur / 2) dire('Prenez-la dans l’autre sens', 'attention', 3);
          if (a1 < -1) vu = 0;
        } else if (CIBLE.distance < p.rayon + (p.genre === 'zone' ? 0 : 0.5)) {
          if (p.genre === 'zone' || abs(v.vitesse) < 0.35 && (tDuree += dt) >= p.duree) { franchir(p, 'passee', v, j); return; }
        } else tDuree = 0;
        /* une porte passée loin à côté, par un autre chemin */
        if (L && (D.manque || D.saute) && p.genre === 'porte' && M.avance > p.s + 22) { if (D.manque) fauter('manquees', 'Porte manquée'); else N0.manquees++; franchir(p, 'manquee', v, j); return; }
      } else if (M.cible) { if (CIBLE.genre === 'vehicule' && M.autre.v) { CIBLE.x = M.autre.v.x; CIBLE.y = M.autre.v.y; CIBLE.z = M.autre.v.z; } CIBLE.distance = sqrt((CIBLE.x - v.x) * (CIBLE.x - v.x) + (CIBLE.z - v.z) * (CIBLE.z - v.z)); }
      /* les piquets : ceux de la porte que l’on prend, ceux de la dernière prise */
      for (i = max(0, M.passage - 1); i <= M.passage && i < P.length; i++) {
        p = P[i]; if (p.genre !== 'porte' || p.etat === 'touchee' || p.etat === 'manquee') continue;
        if (piquet(v, p.a) || piquet(v, p.b)) { p.etat = 'touchee'; if (D.genre === 'trial') fauter('portes', 'Porte touchée'); else N0.portes++; }
      }
    }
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
        else if (e.t === 'retourne') { N0.tonneaux++; dire('Couché\u00a0: remettez-vous sur vos roues', 'attention', 4); }
      }
      if (v.racle > 0.2) { tRacle += dt; N0.racle += dt; if (tRacle > 0.35 && tRacle - dt <= 0.35) N0.ventre++; } else tRacle = max(0, tRacle - 2 * dt);
      for (i = 0; i < 4; i++) if (w[i].contact && w[i].patine > f) f = w[i].patine;
      if (f > 0.45) N0.patine += dt;
      if (v.treuil && v.treuil.force > 80) N0.treuil += dt;
      if (j && j.gaz > 0.96) N0.fond += dt;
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
      var dx = v.x - px, dz = v.z - pz, d = sqrt(dx * dx + dz * dz), i, e, saute = neuf || d > 1 + 1.6 * sqrt(v.v.x * v.v.x + v.v.z * v.v.z) * max(dt, 1 / 60);
      if (neuf) { neuf = false; px = v.x; pz = v.z; prochaine(); if (D.etapes.length) dire(D.etapes[0].t, 'etape', 5); }
      if (M.compte > 0) {
        e = ceil(M.compte); M.compte = max(0, M.compte - dt); if (M.compte === 0) { M.parti = true; dire('Partez\u00a0!', 'bien', 1.5); } else if (ceil(M.compte) !== e || M.compte + dt >= D.compte) dire(String(ceil(M.compte)), 'compte', 1);
        px = v.x; pz = v.z; return M.etat;
      }
      if (!M.parti && (j && j.gaz > 0.15 || abs(v.vitesse) > 0.4 || d > 0.02 && !saute && sqrt((v.x - M.depart.x) * (v.x - M.depart.x) + (v.z - M.depart.z) * (v.z - M.depart.z)) > 0.8)) M.parti = true;
      if (M.parti) { M.temps += dt; tEtape += dt; compter(v, j, dt, saute ? 0 : d); }
      if (L && (e = saute ? L.proche(v.x, v.z, 0, 0, 1e9) : L.proche(v.x, v.z, M.avance, 4, 12 + d)) >= 0) M.avance = e;
      if (M.charge) { e = M.charge.maj(v, saute ? 0 : dt); if (e) dire(e, 'attention', 3); }
      if (M.etape < D.etapes.length) {
        passages(v, j, saute, dt);
        if (M.etat === 'encours' && M.etape < D.etapes.length && D.etapes[M.etape].attend) avancer(v, j);
        e = D.etapes[M.etape]; if (M.etat === 'encours' && e && e.aide && !aide && tEtape > e.aide[0]) { aide = true; dire(e.aide[1], 'info', 5); }
      }
      if (M.adversaires.length) course(v, dt);
      if (D.maj) D.maj(M, v, j, dt, dire);
      px = v.x; pz = v.z;
      if (M.etat === 'encours') juger(false);
      return M.etat;
    };

    /* ================= la course : qui est devant, qui touche qui */
    function touchent(a, FA, b, FB) {                                         /* deux caisses vues de dessus */
      var i, u, w, c, s, dx = b.x - a.x, dz = b.z - a.z, ca = cos(a.cap * RAD), sa = sin(a.cap * RAD), cb = cos(b.cap * RAD), sb = sin(b.cap * RAD), A, B;
      for (i = 0; i < 4; i++) {
        c = i < 2 ? ca : cb; s = i < 2 ? sa : sb; if (i & 1) { u = -s; w = c; } else { u = c; w = s; }
        A = abs(u * ca + w * sa) * FA.L / 2 + abs(w * ca - u * sa) * FA.l / 2; B = abs(u * cb + w * sb) * FB.L / 2 + abs(w * cb - u * sb) * FB.l / 2;
        if (abs(dx * u + dz * w) > A + B) return false;
      }
      return true;
    }
    function course(v, dt) {
      var i, a, r = 1; contact = max(0, contact - dt);
      for (i = 0; i < M.adversaires.length; i++) {
        a = M.adversaires[i]; if (a.arrive || a.C.s > M.avance) r++;
        if (a.v && contact <= 0 && abs(a.v.x - v.x) + abs(a.v.z - v.z) < 5 && touchent(v, F.gabarit, a.v, GG.sim.quadPhysique.VEHICULES[a.id].gabarit)) { contact = 1.5; N0.contacts++; }
      }
      M.place = N0.place = r;
    }
    /* crée les autres véhicules (derrière le rideau) ; le jeu peut aussi remplir a.v lui-même */
    M.placer = function () {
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
          Q.aider(a.v, tenir(a.v, a.joueur), ASSISTE, dt, a.ordres);
        }
        Q.pas(a.v, a.ordres, dt);
      }
    };
    var JOUEUR = { v: null, s: 0 }, VOISINS = [JOUEUR].concat(M.autres);
    function rival(a, dt) {
      var w = a.v, j = a.joueur, m; a.s = a.C.s;
      if (a.arrive) { a.C.ecart = a.e0 * 1.6; a.C.agir(w, j, dt, a.C.s > L.long - 5 ? 0 : 3); if (a.C.s > L.long - 4) { j.gaz = 0; j.freins = 1; } return; }      /* passé la ligne, il laisse la place et s’arrête plus loin */
      m = a.C.doubler(w, VOISINS, a.e0 * 0.35, dt); a.C.agir(w, j, dt, m);
      if (abs(w.vitesse) < 0.5) a.coince += dt; else a.coince = max(0, a.coince - dt);
      if (a.coince > 3.5 || w.retourne > 2.5) { a.coince = 0; L.en(a.C.s + 1.5, PV); GG.sim.quadPhysique.replacer(w, { x: PV.x, z: PV.z, cap: PV.cap, vitesse: 0 }); }      /* il repart comme repart un joueur */
      if (a.C.s > P[P.length - 1].s) { a.arrive = M.temps || 1; }
    }

    /* ================= reprise, bilan, sortie */
    /* repose la machine au dernier passage : à appeler au milieu du fondu */
    M.reprendre = function (v) {
      N0.reprises++; if (enRecul) enRecul = false; dRecul = 0; tArret = 0;
      GG.sim.quadPhysique.decrocher(v); GG.sim.quadPhysique.replacer(v, M.reprise); px = v.x; pz = v.z;
      if (D.genre !== 'trial') N0.reculs++;
      if (M.autre && D.reprise) D.reprise(M, v, S);
      return M.reprise;
    };
    M.resultat = function (quitte) {
      var g = M.etat === 'gagne' && !quitte, k = M.objectifs, r = function (x) { return Math.round(x * 100) / 100; };
      return {
        mission: M.id, reussi: g, etoiles: [g ? 1 : 0, g && k[1] && k[1].tenu ? 1 : 0, g && k[2] && k[2].tenu ? 1 : 0], temps: r(M.temps + M.penalites), penalites: r(M.penalites), distance: Math.round(M.distance), quitte: !!quitte,
        stats: { vmax: Math.round(N0.vmax), air: r(N0.air), tonneaux: N0.tonneaux, treuil: N0.treuil > 0, patine: r(N0.patine) }, fantome: '', cause: M.cause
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
  var ASSISTE = { niveau: 'assiste', boite: 'auto' };

  var MOD = GG.sim.quadMissions = { DEFS: DEFS, TEMPS: TEMPS, sol: sol, creer: creer, ligne: ligne, chemin: chemin, conducteur: conducteur, tenir: tenir, allures: allures, chargement: chargement, libre: libre, versMur: versMur, argent: argent, texteBut: texteBut };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
