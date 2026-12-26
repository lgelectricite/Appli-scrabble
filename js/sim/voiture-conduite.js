/*
 * GGgames — Corniche : la conduite (pur calcul, sans DOM ni WebGL, testé dans Node). Cahier : docs/JEU-VOITURE.md, § 5.
 *
 *   GG.sim.conduite.VOITURES[id]                  fiche de la voiture (masses, moteur, boîte, pneus, freins…)
 *   v = GG.sim.conduite.creer(id, options)        options : {x, y, z, cap, q (abscisse sur le parcours), vitesse (m/s), rapport, moteur, charge (kg), carburant 0..1, graine,
 *                                                 dommages:bool (un gros choc fausse un peu la direction ; sinon, tout reste cosmétique)}
 *   GG.sim.conduite.aider(v, joueur, milieu, reglages, sortie) → ordres      UNE fois par image, avant pas()
 *   GG.sim.conduite.pas(v, ordres, milieu, dt)    avance de dt secondes (0 à 0,1), par sous-pas fixes de 1/240 s
 *   GG.sim.conduite.replacer(v, {x, y, z, cap, q, vitesse, cause})           la voiture droite, posée sur le sol, sans à-coup ; q = abscisse sur le parcours
 *                                                 (une boucle passe deux fois au même endroit : sans q, l'aide garde le passage d'où l'on vient)
 *   GG.sim.conduite.demarrer(v, bool)             met en marche ou coupe le moteur
 *   GG.sim.conduite.braquageMax(v, niveau) → rad  ce que donne « direction » à fond en ce moment (§ 5.4)
 *   GG.sim.conduite.preparer(id) → constantes déduites de la fiche (raideurs, portées, bras de levier)
 *
 *   ordres  = {direction −1..1 (+ = droite ; 1 = roues en butée), gaz, freins, freinMain 0..1, monter, descendre, arriere (bool),
 *              embrayage 0..1 (1 = pédale enfoncée, lu seulement si calage)}
 *             et, posés par aider() : boite 'auto'|'manuelle', abs, asr, esp (bool ; absents = ceux de la voiture), calage (bool)
 *   joueur  = les mêmes ordres, tels que la main les donne (abs, asr, esp, boite et calage n'y sont pas lus)
 *   reglages = {niveau 'assiste'|'normal'|'realiste', autoGaz, boite 'auto'|'manuelle', guide 0..1, parcours P|null, limite (respecter la vitesse permise),
 *              eco (autoGaz économe : on laisse filer, un filet de gaz seulement quand la voiture s'essouffle),
 *              devant {distance, vitesse, genre 'pieton'|'cycliste'|'auto' ou personne:true ; 'virage' : personne, mais une vitesse à ne pas dépasser ; bord : de combien il mord
 *              sur la trajectoire, en mètres}|null, vitesse (m/s, plafond d'autoGaz), decale (m, à droite de la voie), aides {abs, asr, esp : false pour débrayer},
 *              embrayage (bool : pédale au joueur, elle peut caler), arriereAuto:false (pas de marche arrière au frein), guideFort (le guide a toute autorité, le temps de contourner un obstacle ou de
 *              croiser quelqu'un de près), croise (quelqu'un arrive en face, de près : le guide reprend sa ligne plus vite)}
 *   milieu  = {sol(x, z, y, s, k) → s, contacts(x, z, y, rayon, liste) → n, mouille 0..1, vent(x, y, z, t, s), t,
 *              Un segment de contacts() qui porte leger > 0 (kg), objet (nom) et sorte cède au choc : événement {t:'renverse', objet, sorte, x, y, z, vx, vz,
 *              force} ; au jeu de le coucher à l'écran et d'appeler GG.sim.route : r.renverser(objet).
 *              mobiles(x, z, y, rayon, liste) → n     facultatif : les autres voitures, {x, z, y, cap, long, large, haut, vx, vz, masse} ;
 *              un choc y ajoute dvx, dvz (m/s) et dlacet (rad/s) : la secousse que l'autre reçoit, à lui appliquer puis à remettre à zéro}
 *
 * Repère : x est, y haut, z sud ; nez de la voiture vers −z, droite vers +x. cap 0 = nord, 90 = est. tangage > 0 : nez en l'air ;
 * roulis > 0 : penchée à droite ; derive > 0 : elle part à droite de son nez ; alat > 0 : poussée vers la droite (virage à droite).
 *
 * Principe
 * --------
 * Une caisse à six degrés de liberté posée sur quatre roues qui montent et descendent chacune pour soi (masse non suspendue, ressort,
 * amortisseur, butées, barre antiroulis) et qui tournent chacune à sa vitesse. Chaque pneu garde en mémoire sa déformation, en long et en
 * travers : c'est elle qui fait la force. En roulant, elle suit le glissement avec un retard de quelques dizaines de centimètres ; à l'arrêt,
 * elle devient un ressort qui retient la voiture en pente. Un seul modèle, donc, de l'arrêt à 280 km/h, sans cas particulier.
 * La rotation des roues, l'embrayage et le moteur sont résolus ensemble, de façon implicite : rien ne vibre, même roue bloquée.
 *
 * La physique ne triche pas. Les aides du joueur (guide, ralentissement avant virage, arrêt devant un obstacle, contre-braquage naturel)
 * sont toutes dans aider(), qui ne fait que transformer des ordres. Seuls l'antiblocage, l'antipatinage, l'antidérapage et la boîte
 * automatique vivent dans pas() : ce sont des organes de la voiture, qui ont besoin de 240 mesures par seconde ; aider() dit s'ils sont armés.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, G = 9.81, RHO = 1.2;
  var H = 1 / 240, TR = 60 / (2 * PI);                        /* sous-pas ; rad/s → tr/min */
  var RELAX = 0.35, CX = 1.45, BX = 1.885, PENTE0 = CX * BX;  /* pneu : longueur de relaxation, forme de la courbe, pente à l'origine */
  var sin = Math.sin, cos = Math.cos, tan = Math.tan, atan = Math.atan, atan2 = Math.atan2, asin = Math.asin;
  var abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min, floor = Math.floor;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }        /* nombre fini, sinon défaut */
  function vers(v, but, p) { return v < but ? min(but, v + p) : max(but, v - p); }
  function part(v) { return typeof v === 'number' && v > 0 ? (v < 1 ? v : 1) : v === true ? 1 : 0; }

  /* ================================================================== les voitures */

  /*
   * Lecture d'une fiche
   *   masse         kg, conducteur compris ; inertie [tangage, lacet, roulis] kg·m² ; cg.h hauteur du centre de gravité, cg.avant part du poids devant
   *   pneu          rayon (m, en charge), mu adhérence sur enrobé sec, alpha0 / kappa0 : dérive (degrés) et glissement au maximum d'adhérence ;
   *                 av : adhérence du train avant (facteur) ; ar:[adhérence, dérive] facteurs du train arrière : c'est là que se règle le caractère.
 *                 Plus de dérive (> 0,9), et la voiture louvoie sous une main qui tarde ; le survirage au lever de pied vient du frein moteur
   *   suspension    f [av, ar] fréquences propres (Hz), zeta amortissement, debattement (m, en tout), antiroulis [av, ar] (N/m)
   *   moteur        couple [[tr/min, N·m]…], reponse (s), frein (N·m, pied levé au régime maxi), puissance rendue aux roues = rendement
   *   boite         rapports, arriere, pont, duree d'un passage (s), vmax (km/h, bridage)
   *   frein         couple (N·m, les quatre roues, pédale à fond), avant 0..1, main (N·m, les deux roues arrière), disques [av, ar] kg
   *   gabarit       l longueur, L largeur, h hauteur ; porteAv, porteAr : ce qui dépasse de l'essieu ; garde : garde au sol
   */
  var VOITURES = {

    /* ------------------------------------------------ petite citadine : vive, facile, elle pardonne */
    pitchoun: {
      nom: 'Pitchoun', type: 'Petite citadine', genre: 'essence',
      masse: 965, inertie: [1130, 1200, 320], empattement: 2.42, voies: [1.41, 1.40], cg: { h: 0.54, avant: 0.62 },
      pneu: { rayon: 0.286, mu: 0.95, alpha0: 8, kappa0: 0.11, av: 1.04, ar: [1.12, 0.86], raideur: 190000, masse: 28, inertie: 0.65 },
      suspension: { f: [1.45, 1.65], zeta: 0.30, debattement: 0.17, antiroulis: [11000, 8000] },
      moteur: {
        couple: [[800, 62], [1500, 80], [2500, 91], [3600, 95], [4800, 92], [5800, 84], [6400, 68]],
        ralenti: 820, maxi: 6400, inertie: 0.075, frein: 20, reponse: 0.10
      },
      boite: { rapports: [3.73, 2.05, 1.32, 0.97, 0.76], arriere: 3.55, pont: 4.06, duree: 0.35 }, motrices: 'av', repartition: 1, differentiel: 0,
      frein: { couple: 3700, avant: 0.76, main: 1300, disques: [5.0, 3.6] }, scx: 0.66, portance: 0.06, rendement: 0.92,
      braquage: 33, demultiplication: 13.6, abs: true, asr: false, esp: false, recuperation: 0, reservoir: 35, conso: 5.4,
      gabarit: { l: 3.55, L: 1.62, h: 1.50, porteAv: 0.62, porteAr: 0.51, garde: 0.15 }
    },

    /* ------------------------------------------------ cabriolet des années 60 : légère, propulsion, sans aucune aide */
    farandole: {
      nom: 'Farandole', type: 'Cabriolet ancien', genre: 'essence',
      masse: 935, inertie: [1060, 1140, 270], empattement: 2.25, voies: [1.28, 1.27], cg: { h: 0.47, avant: 0.50 },
      pneu: { rayon: 0.313, mu: 0.82, alpha0: 10, kappa0: 0.11, av: 1.03, ar: [1.09, 0.86], raideur: 170000, masse: 30, inertie: 0.75 },
      suspension: { f: [1.35, 1.45], zeta: 0.26, debattement: 0.18, antiroulis: [9000, 500] },
      moteur: {
        couple: [[800, 82], [1500, 102], [2500, 113], [3500, 115], [4500, 110], [5600, 99], [6200, 80]],
        ralenti: 850, maxi: 6200, inertie: 0.11, frein: 60, reponse: 0.14
      },
      boite: { rapports: [3.75, 2.30, 1.49, 1.00], arriere: 3.75, pont: 4.10, duree: 0.35 }, motrices: 'ar', repartition: 0, differentiel: 0.25,
      frein: { couple: 3350, avant: 0.70, main: 1500, disques: [4.5, 3.6] }, scx: 0.72, portance: 0.10, rendement: 0.91,
      braquage: 34, demultiplication: 13.2, abs: false, asr: false, esp: false, recuperation: 0, reservoir: 40, conso: 7.6,
      gabarit: { l: 3.95, L: 1.55, h: 1.25, porteAv: 0.75, porteAr: 0.95, garde: 0.14 }
    },

    /* ------------------------------------------------ coupé à moteur central : précis, rapide, exigeant */
    girelle: {
      nom: 'Girelle', type: 'Coupé sportif', genre: 'essence',
      masse: 1395, inertie: [1650, 1820, 450], empattement: 2.55, voies: [1.56, 1.58], cg: { h: 0.44, avant: 0.42 },
      pneu: { rayon: 0.340, mu: 1.10, alpha0: 7, kappa0: 0.10, ar: [1.05, 0.92], raideur: 260000, masse: 38, inertie: 1.10 },
      suspension: { f: [1.80, 1.95], zeta: 0.36, debattement: 0.14, antiroulis: [26000, 15000] },
      moteur: {
        couple: [[1000, 215], [2000, 265], [3500, 305], [5200, 330], [6500, 322], [7200, 312], [7800, 280]],
        ralenti: 900, maxi: 7800, inertie: 0.15, frein: 62, reponse: 0.06
      },
      boite: { rapports: [3.40, 2.20, 1.60, 1.25, 1.02, 0.84], arriere: 3.20, pont: 3.55, duree: 0.12 }, motrices: 'ar', repartition: 0, differentiel: 0.35,
      frein: { couple: 8000, avant: 0.62, main: 3300, disques: [10.5, 9.0] }, scx: 0.64, portance: -0.06, rendement: 0.92,
      braquage: 31, demultiplication: 12.6, abs: true, asr: true, esp: true, recuperation: 0, reservoir: 65, conso: 11.5,
      gabarit: { l: 4.25, L: 1.83, h: 1.29, porteAv: 0.90, porteAr: 0.80, garde: 0.12 }
    },

    /* ------------------------------------------------ berline électrique : silencieuse, lourde, elle bondit et rend le courant */
    nacre: {
      nom: 'Nacre', type: 'Berline électrique', genre: 'electrique',
      masse: 1965, inertie: [2850, 3050, 700], empattement: 2.80, voies: [1.60, 1.61], cg: { h: 0.46, avant: 0.49 },
      pneu: { rayon: 0.338, mu: 1.00, alpha0: 8, kappa0: 0.11, ar: [1.04, 0.92], raideur: 260000, masse: 42, inertie: 1.20 },
      suspension: { f: [1.40, 1.52], zeta: 0.33, debattement: 0.17, antiroulis: [26000, 19000] },
      moteur: {
        couple: [[0, 480], [5000, 480], [7000, 341], [9000, 265], [11000, 217], [13000, 184], [15000, 159]],
        ralenti: 0, maxi: 16000, inertie: 0.08, frein: 4, reponse: 0.10
      },
      boite: { rapports: [9.6], arriere: 9.6, pont: 1, duree: 0.05, vmax: 200 }, motrices: '4', repartition: 0.45, differentiel: 0,
      frein: { couple: 9400, avant: 0.68, main: 3700, disques: [11.0, 9.5] }, scx: 0.56, portance: 0.04, rendement: 0.95,
      braquage: 35, demultiplication: 12.8, abs: true, asr: true, esp: true, recuperation: 70, reservoir: 72, conso: 16,
      gabarit: { l: 4.55, L: 1.86, h: 1.46, porteAv: 0.85, porteAr: 0.90, garde: 0.14 }
    },

    /* ------------------------------------------------ fourgonnette : haute, chargée, elle freine tard et penche */
    bastidon: {
      nom: 'Bastidon', type: 'Fourgonnette de livraison', genre: 'diesel',
      masse: 1405, inertie: [2050, 2150, 640], empattement: 2.70, voies: [1.48, 1.50], cg: { h: 0.68, avant: 0.58 },
      pneu: { rayon: 0.308, mu: 0.90, alpha0: 10, kappa0: 0.11, av: 1.06, ar: [1.20, 0.84], raideur: 235000, masse: 34, inertie: 0.85 },
      suspension: { f: [1.30, 1.65], zeta: 0.29, debattement: 0.20, antiroulis: [10000, 15000] },
      moteur: {
        couple: [[900, 110], [1500, 200], [1750, 220], [2600, 216], [3800, 166], [4400, 130], [4700, 90]],
        ralenti: 800, maxi: 4700, inertie: 0.17, frein: 40, reponse: 0.24
      },
      boite: { rapports: [3.45, 1.87, 1.16, 0.82, 0.62], arriere: 3.40, pont: 4.05, duree: 0.38 }, motrices: 'av', repartition: 1, differentiel: 0,
      frein: { couple: 4300, avant: 0.74, main: 2300, disques: [4.8, 4.0] }, scx: 0.86, portance: 0.08, rendement: 0.91,
      braquage: 35, demultiplication: 12.8, abs: true, asr: false, esp: false, recuperation: 0, reservoir: 50, conso: 6.2,
      gabarit: { l: 4.15, L: 1.75, h: 1.85, porteAv: 0.75, porteAr: 0.70, garde: 0.16 }, chargeMax: 400, chargeEn: { y: 0.85, z: 0.75 }
    }
  };

  /*
   * L'eau : ce qu'il reste d'adhérence selon le revêtement (l'enrobé draine, la peinture et les pavés deviennent du savon). Le sable, lui, se tasse.
   */
  var EAU = {
    chaussee: 0.72, marquage: 0.63, paves: 0.62, trottoir: 0.70, beton: 0.70, accotement: 0.80, terre: 0.68, herbe: 0.62, gravier: 0.95, sable: 1.10, roche: 0.65, eau: 1
  };
  var DUR = { chaussee: 1, marquage: 1, paves: 1, trottoir: 1, beton: 1, roche: 1 };
  var SUR_ROUTE = { chaussee: 1, marquage: 1, paves: 1 };

  /* ================================================================== constantes déduites */

  var PRETS = {};
  function preparer(id) {
    var F = VOITURES[id];
    if (!F) throw new Error('voiture inconnue : ' + id);
    if (PRETS[id]) return PRETS[id];
    var K = { id: id, F: F }, i, L = F.empattement, P = F.pneu, mu = P.masse, ms = F.masse - 4 * mu, u = F.suspension, w, k;
    K.L = L; K.R = P.rayon; K.ms = ms;
    K.zAv = -L / 2; K.zAr = L / 2;
    K.zcg = L * (0.5 - F.cg.avant);                                    /* > 0 : derrière le milieu des essieux */
    K.x = [-F.voies[0] / 2, F.voies[0] / 2, -F.voies[1] / 2, F.voies[1] / 2];
    K.z = [-L / 2, -L / 2, L / 2, L / 2];
    K.N0 = []; K.Fs0 = []; K.k = []; K.cc = []; K.cd = []; K.mu = []; K.ta0 = []; K.bas = []; K.haut = []; K.R0 = [];
    for (i = 0; i < 4; i++) {
      w = i < 2 ? F.cg.avant : 1 - F.cg.avant;
      K.N0[i] = F.masse * G * w / 2;
      K.Fs0[i] = K.N0[i] - mu * G;
      k = K.Fs0[i] / G * Math.pow(2 * PI * u.f[i < 2 ? 0 : 1], 2);
      K.k[i] = k;
      K.cc[i] = 2 * u.zeta * sqrt(k * K.Fs0[i] / G); K.cd[i] = K.cc[i] * 1.27;               /* compression, détente */
      K.mu[i] = P.mu * (i < 2 ? P.av || 1 : P.ar[0]);
      K.ta0[i] = tan(P.alpha0 * RAD * (i < 2 ? 1 : P.ar[1]));
      K.haut[i] = u.debattement * 0.46; K.bas[i] = -u.debattement * 0.54;                      /* course au-dessus et au-dessous de l'assiette de repos */
      K.R0[i] = P.rayon + K.N0[i] / P.raideur;
    }
    K.muMoy = P.mu;
    K.lock = F.braquage * RAD;
    K.volantMax = F.braquage * F.demultiplication;
    K.rapports = F.boite.rapports.length;
    K.coupleMax = 0;
    F.moteur.couple.forEach(function (c) { K.coupleMax = max(K.coupleMax, c[1]); });
    K.elec = F.genre === 'electrique';
    /* les trains moteurs : chacun son différentiel ; deux moteurs sur la Nacre */
    K.chaines = F.motrices === '4' ? [{ g: 0, d: 1, part: F.repartition }, { g: 2, d: 3, part: 1 - F.repartition }] : [{ g: F.motrices === 'av' ? 0 : 2, d: F.motrices === 'av' ? 1 : 3, part: 1 }];
    K.moteurIci = [F.motrices !== 'ar', F.motrices !== 'ar', F.motrices !== 'av', F.motrices !== 'av'];
    K.decelMax = F.frein.couple / (P.rayon * F.masse);                   /* m/s² demandés, pédale à fond, si le sol suivait */
    /* gabarit */
    K.avant = L / 2 + F.gabarit.porteAv; K.arriere = L / 2 + F.gabarit.porteAr; K.demi = F.gabarit.L / 2;
    K.rayonChoc = sqrt(max(K.avant, K.arriere) * max(K.avant, K.arriere) + K.demi * K.demi);
    PRETS[id] = K;
    return K;
  }

  function coupleMax(F, tr) {
    var c = F.moteur.couple, i;
    if (tr <= c[0][0]) return c[0][1] * (c[0][0] > 0 ? lisse(0.2, 1, tr / c[0][0]) : 1);
    for (i = 1; i < c.length; i++) if (tr <= c[i][0]) return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * (tr - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
    return c[c.length - 1][1];
  }

  /* ================================================================== création */

  function f64(n) { return new Float64Array(n); }

  function creer(id, o) {
    var K = preparer(id), F = K.F, i, v, S, A;
    o = o || {};
    v = {
      id: id, x: 0, y: 0, z: 0, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 },
      vitesse: 0, cap: 0, tangage: 0, roulis: 0, regime: 0, rapport: 1, embraye: 0, moteur: true, gaz: 0, freins: 0, freinMain: 0, volant: 0, effort: 0,
      alat: 0, along: 0, derive: 0, roues: [],
      route: { t: -1, u: 0, d: 0, noeud: -1, tunnel: 0 }, surRoute: true, distance: 0, carburant: 1, energie: 0, conso: 0, frein: { usure: 0 },
      frotte: 0, enLair: 0, dommages: { av: 0, ar: 0, g: 0, d: 0, total: 0, chocs: 0, direction: 0 },
      aides: { abs: false, asr: false, esp: false, urgence: false, conseil: 0, ralentit: false, guide: 0, marche: 1, assiste: false },
      effets: { moteur: 1, freins: 1, freinMain: 1, direction: 1, pneus: [1, 1, 1, 1], charge: 0 },
      evenements: []
    };
    S = {
      K: K, F: F, L: K.L, temps: 0, reste: 0, tour: 0, aPoser: true, phase: 0, dommages: !!o.dommages,
      m: F.masse, ms: K.ms, h: F.cg.h, zcg: K.zcg, Ix: 1, Iy: 1, Iz: 1, charge: 0, chargeFixe: 0,
      gx: 0, gy: 0, gz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
      ax: 0, ay: 0, az: 0, dwx: 0, dwy: 0, dwz: 0, upY: 1,
      t: f64(4), td: f64(4), om: f64(4), ux: f64(4), uy: f64(4), yf: f64(4), N: f64(4), Fx: f64(4), Fy: f64(4), sx: f64(4), sy: f64(4), delta: f64(4), mu: f64(4),
      tf: f64(4), chaleur: f64(4), p: f64(4), bEsp: f64(4), glisse: f64(4), dur: new Uint8Array(4), touche: new Uint8Array(4), hx: f64(4), hy: f64(4), hz: f64(4), tCri: f64(4), tBord: f64(4), chaud: new Uint8Array(4),
      /* scratch d'un sous-pas */
      fx: f64(4), fy: f64(4), fz: f64(4), rx: f64(4), ry: f64(4), rz: f64(4), vl: f64(4), vt: f64(4), a: f64(4), A0: f64(4), B0: f64(4), Di: f64(4), Ri: f64(4), Bi: f64(4), Br: f64(4), Ti: f64(4), Dl: f64(4), px: f64(4), pyc: f64(4), pz: f64(4), nx: f64(4), ny: f64(4), nz: f64(4),
      sol: [], mem: [{}, {}, {}, {}], solC: solVide(), memC: {}, memP: {},
      aUp: 0, vFwd: 0, vAvant: 0, dMoy: 0, glisseM: 0, puiss: 0, coupeInj: false, absOn: false, patine: 0, gazEsp: 1, dist: 0, evChoc: null, solP: solVide(),
      Cx: 0, Cy: 0, Cz: 0, Kx: 0, Ky: 0, Kz: 0,
      wm: f64(2), gazM: 0, gazEff: 0, embr: 0, rapport: 1, cible: 1, tBoite: -1, tPasse: 0, tDesc: 9, pied: 0, tAppui: 0, asr: 1, coupure: false, regen: 0,
      volant: 0, beta: 0, betaAv: 0, alphaAr: 0, along: 0, alat: 0, adh: F.pneu.mu, adhSol: 1, pente: 0,
      air: 0, vent: { x: 0, y: 0, z: 0 }, tAbs: 0, tAsr: 0, tEsp: 0, choc: 0, tChoc: 0, frotte: 0,
      mur: [], nMur: 0, M: f64(12 * 48), Mtype: [], Mleger: f64(48), Mobjet: [], Msorte: [], couches: ['', '', '', '', '', '', '', ''], nCouche: 0, pousse: 0, liste: [], mob: [], nMob: 0, graine: 0, mPrec: false, dPrec: false, cale: 0, fini: false,
      o: { direction: 0, gaz: 0, freins: 0, freinMain: 0, embrayage: 0, arriere: false, auto: true, abs: false, asr: false, esp: false, calage: false }
    };
    A = {
      t: 0, d: 0, enSecours: false, tDanger: 0, bute: 0, marche: 1, tFrein: 0, neuf: false, k: {}, q: -1, P: null, s: solVide(), s2: solVide(), secours: 0, gazI: 0, tenue: false, vPrec: 0,
      o: { direction: 0, gaz: 0, freins: 0, freinMain: 0, monter: false, descendre: false, arriere: false, embrayage: 0, boite: 'auto', abs: true, asr: true, esp: true, calage: false }
    };
    for (i = 0; i < 4; i++) {
      S.sol.push(solVide());
      v.roues.push({ contact: true, charge: K.N0[i], tasse: 0, rot: 0, vrot: 0, braquage: 0, kappa: 0, alpha: 0, glisse: 0, type: 'chaussee', temp: 20, x: 0, y: 0, z: 0 });
    }
    Object.defineProperty(v, '_s', { value: S });                      /* cachés : ni copiés, ni enregistrés avec l'état */
    Object.defineProperty(v, '_a', { value: A });
    S.graine = nb(o.graine, 1) % 1000; S.phase = S.graine * 0.7311;
    v.carburant = borne(nb(o.carburant, 1), 0, 1);
    S.chargeFixe = max(0, nb(o.charge, 0));
    v.moteur = o.moteur !== false;
    place(v, o);
    return v;
  }
  function solVide() {
    return { y: 0, nx: 0, ny: 1, nz: 0, type: 'chaussee', adherence: 1, roulement: 0.012, grain: 0, t: -1, u: 0, d: 0, noeud: -1, tunnel: 0, pont: 0 };
  }

  /* la charge : du poids en plus, haut et en arrière */
  function peser(S, v) {
    var K = S.K, F = S.F, c = S.chargeFixe + max(0, nb(v.effets.charge, 0)), e = F.chargeEn || { y: 0.65, z: 0.25 * K.L }, m = F.masse + c, z = (F.masse * K.zcg + c * e.z) / m, h = (F.masse * F.cg.h + c * e.y) / m, r = c * F.masse / m, dz = e.z - K.zcg, dh = e.y - F.cg.h;
    if (!S.aPoser) {                                                     /* le centre de gravité bouge, la voiture non */
      var ox = 0, oy = h - S.h, oz = z - S.zcg;
      S.gx += tourneX(S, ox, oy, oz); S.gy += tourneY(S, ox, oy, oz); S.gz += tourneZ(S, ox, oy, oz);
    }
    S.charge = c; S.m = m; S.ms = m - 4 * F.pneu.masse; S.zcg = z; S.h = h;
    S.Ix = F.inertie[0] + r * (dz * dz + dh * dh); S.Iy = F.inertie[1] + r * dz * dz; S.Iz = F.inertie[2] + r * dh * dh;
  }
  function tourneX(S, x, y, z) { return (1 - 2 * (S.qy * S.qy + S.qz * S.qz)) * x + 2 * (S.qx * S.qy - S.qz * S.qw) * y + 2 * (S.qx * S.qz + S.qy * S.qw) * z; }
  function tourneY(S, x, y, z) { return 2 * (S.qx * S.qy + S.qz * S.qw) * x + (1 - 2 * (S.qx * S.qx + S.qz * S.qz)) * y + 2 * (S.qy * S.qz - S.qx * S.qw) * z; }
  function tourneZ(S, x, y, z) { return 2 * (S.qx * S.qz - S.qy * S.qw) * x + 2 * (S.qy * S.qz + S.qx * S.qw) * y + (1 - 2 * (S.qx * S.qx + S.qy * S.qy)) * z; }

  /* demande de pose : le sol n'est connu qu'au prochain pas(), qui posera la voiture dessus, déjà assise sur ses ressorts */
  function place(v, o) {
    var S = v._s, K = S.K, c = nb(o.cap, 0) * RAD, i, g;
    S.aPoser = true; S.reste = 0;
    S.x0 = nb(o.x, 0); S.y0 = nb(o.y, 0); S.z0 = nb(o.z, 0); S.cap0 = c; S.v0 = nb(o.vitesse, 0);
    S.qx = 0; S.qy = sin(-c / 2); S.qz = 0; S.qw = cos(c / 2);
    S.wx = S.wy = S.wz = 0; S.ax = S.ay = S.az = 0; S.dwx = S.dwy = S.dwz = 0;
    S.vx = sin(c) * S.v0; S.vy = 0; S.vz = -cos(c) * S.v0;
    S.volant = 0; S.beta = S.betaAv = S.alphaAr = 0; S.along = S.alat = 0; S.air = 0; S.frotte = 0; S.choc = 0; S.gazM = 0; S.asr = 1; S.gazEsp = 1; S.aUp = 0; S.vFwd = S.vAvant = S.v0; S.glisseM = 0; S.dMoy = 0; S.coupure = false; S.tBoite = -1; S.tPasse = S.tDesc = 9; S.pied = S.tAppui = 0; S.cale = 0; S.regen = 0;
    S.adh = S.F.pneu.mu; S.upY = 1; S.nMur = S.nMob = 0; S.memC = {}; S.memP = {};
    g = o.rapport;
    if (typeof g !== 'number') {
      g = S.v0 < -0.5 ? -1 : 1;
      if (S.v0 > 0) while (g < K.rapports && S.v0 / K.R * S.F.boite.rapports[g] * S.F.boite.pont * TR > 0.38 * S.F.moteur.maxi) g++;
    }
    S.rapport = S.cible = borne(Math.round(g), -1, K.rapports);
    g = S.v0 / K.R * demul(S, S.rapport);
    for (i = 0; i < 4; i++) {
      S.t[i] = S.td[i] = S.ux[i] = S.uy[i] = S.bEsp[i] = S.Fx[i] = 0; S.om[i] = S.v0 / K.R; S.tf[i] = S.tf[i] || 20; S.touche[i] = 1; S.mem[i] = {}; S.N[i] = K.N0[i];
      v.roues[i].rot = 0;
    }
    S.wm[0] = S.wm[1] = v.moteur ? max(K.elec ? 0 : S.F.moteur.ralenti / TR, g) : max(0, g);
    S.embr = S.rapport !== 0 && (K.elec || g > S.F.moteur.ralenti * 1.2 / TR) ? 1 : 0;
    peser(S, v);
    /* un parcours peut passer deux fois au même endroit : on cherche autour de l'abscisse donnée, sinon de la dernière connue */
    v._a.q = nb(o.q, v._a.q); v._a.k = v._a.q >= 0 ? { vers: v._a.q } : {};
    v._a.marche = S.rapport < 0 ? -1 : 1; v._a.tFrein = 0; v._a.neuf = false; v._a.pris = false; v._a.t = S.temps; v._a.gazI = 0;
    S.gx = S.x0 + tourneX(S, 0, S.h, S.zcg); S.gy = S.y0 + S.h; S.gz = S.z0 + tourneZ(S, 0, S.h, S.zcg);
    publier(v, 0);
  }
  function demul(S, g) { return g === 0 ? 0 : (g > 0 ? S.F.boite.rapports[g - 1] : -S.F.boite.arriere) * S.F.boite.pont; }

  function replacer(v, o) {
    o = o || {};
    var c = { x: nb(o.x, v.x), y: nb(o.y, v.y), z: nb(o.z, v.z), cap: nb(o.cap, v.cap), vitesse: nb(o.vitesse, 0), rapport: o.rapport, q: o.q };
    place(v, c);
    if (!v.moteur && v.carburant > 0 && v._s.cale) demarrer(v, true);
    ev(v, { t: 'replace', cause: o.cause || 'jeu' });
    return v;
  }
  function demarrer(v, marche) {
    var S = v._s;
    v.moteur = marche !== false && v.carburant > 0;
    if (v.moteur && !S.K.elec) S.wm[0] = max(S.wm[0], S.F.moteur.ralenti / TR);
    return v.moteur;
  }

  /* interroge le sol et complète ce qui manque : le jeu peut n'y mettre que « y » */
  function lireSol(m, x, z, y, s, k) {
    var r = m && m.sol ? m.sol(x, z, y, s, k) : null;
    if (!r) { s.y = nb(s.y, 0); return s; }
    if (r !== s) { s.y = r.y; s.nx = nb(r.nx, 0); s.ny = nb(r.ny, 1); s.nz = nb(r.nz, 0); s.type = r.type || 'chaussee'; s.adherence = nb(r.adherence, 1); s.roulement = nb(r.roulement, 0.012); s.grain = nb(r.grain, 0); s.t = r.t; s.u = r.u; s.d = r.d; s.noeud = r.noeud; s.tunnel = r.tunnel; s.pont = r.pont; s.flaque = r.flaque; }
    if (s.y - s.y !== 0) s.y = y - 0.3;
    if (!(s.ny > 0.2)) { s.nx = 0; s.ny = 1; s.nz = 0; }
    return s;
  }

  /* pose la voiture sur le sol réel, ressorts et pneus déjà en équilibre (y compris en pente et en dévers) */
  function poser(v, m) {
    var S = v._s, K = S.K, F = S.F, c = S.cap0, fx = sin(c), fz = -cos(c), dx = cos(c), dz = sin(c), i, y = [0, 0, 0, 0], s, n = 0;
    for (i = 0; i < 4; i++) {
      s = lireSol(m, S.x0 + dx * K.x[i] - fx * K.z[i], S.z0 + dz * K.x[i] - fz * K.z[i], S.y0 + 0.3, S.sol[i], S.mem[i]);
      y[i] = s.y; n += s.y / 4;
    }
    var L = K.L, tv = (F.voies[0] + F.voies[1]) / 2, avY = (y[0] + y[1]) / 2, arY = (y[2] + y[3]) / 2, pl = (avY - arY) / L, pt = ((y[1] + y[3]) - (y[0] + y[2])) / 2 / tv;
    /* charges à l'arrêt, puis enfoncement des ressorts et des pneus par essieu */
    var ct = 1 / sqrt(1 + pl * pl), st = pl * ct, cd = 1 / sqrt(1 + pt * pt), d = [0, 0], l;
    var Wav = S.m * G * (ct * (0.5 - S.zcg / L) - st * S.h / L), War = S.m * G * ct - Wav;
    var WW = [Wav * cd / 2, Wav * cd / 2, War * cd / 2, War * cd / 2], ec = S.m * G * pt * cd * S.h / tv;            /* le dévers charge le côté bas */
    for (i = 0; i < 4; i++) {
      l = (i % 2 ? -1 : 1) * ec / 2;
      S.t[i] = borne((WW[i] - F.pneu.masse * G - K.Fs0[i]) / K.k[i] + l / (K.k[i] + 2 * F.suspension.antiroulis[i < 2 ? 0 : 1]), K.bas[i], K.haut[i]);
      WW[i] = max(200, WW[i] + l);
      S.N[i] = WW[i]; S.yf[i] = y[i];
      d[i < 2 ? 0 : 1] += (K.R0[i] - WW[i] / F.pneu.raideur - K.R - S.t[i]) / 2;
    }
    pl += (d[0] - d[1]) / L;
    var gl = 0;
    for (i = 0; i < 4; i++) gl += (i % 2 ? -1 : 1) * (K.R0[i] - WW[i] / F.pneu.raideur - K.R - S.t[i]) / 2;                /* la caisse penche un peu vers le bas du dévers */
    pt -= gl / tv;
    /* repère : F vers l'avant, D vers la droite, U = D × F */
    var Fx = fx, Fy = pl, Fz = fz, Dx = dx, Dy = pt, Dz = dz, Ux, Uy, Uz;
    l = sqrt(1 + pl * pl); Fx /= l; Fy /= l; Fz /= l;
    Ux = Dy * Fz - Dz * Fy; Uy = Dz * Fx - Dx * Fz; Uz = Dx * Fy - Dy * Fx;
    l = sqrt(Ux * Ux + Uy * Uy + Uz * Uz); Ux /= l; Uy /= l; Uz /= l;
    Dx = Fy * Uz - Fz * Uy; Dy = Fz * Ux - Fx * Uz; Dz = Fx * Uy - Fy * Ux;
    quat(S, Dx, Ux, -Fx, Dy, Uy, -Fy, Dz, Uz, -Fz);
    var by = n + (d[0] + d[1]) / 2;
    S.gx = S.x0 + Ux * S.h - Fx * S.zcg; S.gy = by + Uy * S.h - Fy * S.zcg; S.gz = S.z0 + Uz * S.h - Fz * S.zcg;
    S.vx = Fx * S.v0; S.vy = Fy * S.v0; S.vz = Fz * S.v0;
    /* les pneus retiennent déjà la pente */
    if (abs(S.v0) < 0.01) for (i = 0; i < 4; i++) {
      l = PENTE0 * K.mu[i] * S.sol[i].adherence / RELAX;
      S.ux[i] = borne(Fy / (l / F.pneu.kappa0), -0.03, 0.03); S.uy[i] = borne(Dy / (l / K.ta0[i]), -0.03, 0.03);
    }
    S.upY = Uy; S.aPoser = false; S.tour = 0; S.y0 = n;
  }
  /* matrice (par lignes) → quaternion */
  function quat(S, a, b, c, d, e, f, g, h, i) {
    var t = a + e + i, r;
    if (t > 0) { r = sqrt(1 + t) * 2; S.qw = r / 4; S.qx = (h - f) / r; S.qy = (c - g) / r; S.qz = (d - b) / r; }
    else if (a > e && a > i) { r = sqrt(1 + a - e - i) * 2; S.qw = (h - f) / r; S.qx = r / 4; S.qy = (b + d) / r; S.qz = (c + g) / r; }
    else if (e > i) { r = sqrt(1 + e - a - i) * 2; S.qw = (c - g) / r; S.qx = (b + d) / r; S.qy = r / 4; S.qz = (f + h) / r; }
    else { r = sqrt(1 + i - a - e) * 2; S.qw = (d - b) / r; S.qx = (c + g) / r; S.qy = (f + h) / r; S.qz = r / 4; }
  }

  function ev(v, e) { if (v.evenements.length < 48) v.evenements.push(e); }

  /* ================================================================== un pas */

  var VIDE = {};
  function pas(v, o, m, dt) {
    var S = v._s, O = S.o, F = S.F, n, i;
    o = o || VIDE; m = m || VIDE;
    dt = borne(nb(dt, 0), 0, 0.1);
    /* les ordres, une fois par image, méfiance comprise */
    O.direction = borne(nb(o.direction, 0), -1, 1); O.gaz = part(o.gaz); O.freins = part(o.freins); O.freinMain = part(o.freinMain); O.embrayage = part(o.embrayage);
    O.arriere = !!o.arriere; O.auto = o.boite !== 'manuelle'; O.calage = !!o.calage;
    O.abs = o.abs === undefined ? F.abs : !!o.abs; O.asr = o.asr === undefined ? F.asr : !!o.asr; O.esp = o.esp === undefined ? F.esp : !!o.esp;
    if (nb(v.effets.charge, 0) + S.chargeFixe !== S.charge) peser(S, v);
    if (S.aPoser) poser(v, m);
    if (o.monter && !S.mPrec) demande(v, S.cible + 1);
    if (o.descendre && !S.dPrec) demande(v, S.cible - 1);
    S.mPrec = !!o.monter; S.dPrec = !!o.descendre;
    S.reste += dt;
    n = floor(S.reste * 240 + 1e-6);
    S.reste -= n * H;
    for (i = 0; i < n; i++) {
      if (S.tour % 4 === 0) lent(v, m);
      sousPas(v, m);
      S.tour++; S.temps += H;
    }
    if (n && !(abs(S.gx + S.gy + S.gz + S.vx + S.vy + S.vz + S.wx + S.wy + S.wz + S.qw + S.om[0] + S.om[1] + S.om[2] + S.om[3]) < 1e9)) {
      place(v, { x: v.x, y: v.y, z: v.z, cap: v.cap }); ev(v, { t: 'replace', cause: 'calcul' });      /* ne doit jamais arriver ; et si cela arrive, le jeu continue */
      return v;
    }
    publier(v, max(0, S.reste));
    return v;
  }

  /* ------------------------------------------------------------------ boîte */

  /* demande un rapport ; refusé si le moteur s'emballerait, ou si la voiture roule trop pour la marche arrière */
  function demande(v, g) {
    var S = v._s, K = S.K, c, av = abs(v.vitesse);
    if (g < -1 || g > K.rapports || g === S.cible) return false;
    if (g === -1 && v.vitesse > 1.5 || g > 0 && S.cible === -1 && v.vitesse < -1.5) return false;
    c = av / K.R * abs(demul(S, g)) * TR;
    if (c > S.F.moteur.maxi * 1.03) return false;
    S.cible = g;
    if (S.tBoite < 0) S.tBoite = 0; else if (S.tBoite > 0.42 * S.F.boite.duree) S.tBoite = 0.2 * S.F.boite.duree;
    return true;
  }

  /*
   * La boîte automatique : regarde soixante fois par seconde, comme un bon chauffeur. Un pouce lâche et reprend les gaz sans cesse : elle se souvient donc de son dernier appui (S.pied,
   * oublié en quatre à six secondes), ne monte que si cet appui, repris, ne la ferait pas redescendre, et pas dans les deux secondes qui suivent une rétrogradation, sauf moteur
   * près de la zone rouge. Sans cela elle hésitait : douze allers et retours par minute, que l'on entendait dans le moteur. À fond, ou au frein, elle répond tout de suite.
   */
  function boiteAuto(v) {
    var S = v._s, F = S.F, O = S.o, K = S.K, g = S.cible, max_ = F.moteur.maxi, r = F.boite.rapports, tr, gaz = O.gaz, haut, bas, apres, frein = O.freins > 0.2, descente = S.pente < -0.025 && gaz < 0.1;
    S.pied = max(gaz, S.pied - 0.16 * 4 * H); S.tDesc += 4 * H; S.tAppui = gaz > 0.3 ? S.tAppui + 4 * H : 0;
    if (O.arriere) { if (g !== -1 && abs(v.vitesse) < 1.5) demande(v, -1); return; }
    if (g < 0) { if (abs(v.vitesse) < 1.5) demande(v, 1); return; }
    if (g === 0) { demande(v, 1); return; }
    if (S.tBoite >= 0 || K.rapports < 2) return;
    tr = abs(S.vAvant) / K.R * r[g - 1] * F.boite.pont * TR;
    haut = max_ * (0.42 + 0.545 * Math.pow(S.pied, 1.2));
    if (descente) haut = max(haut, 0.78 * max_);                                      /* en descente, pied levé : on garde le frein moteur */
    if (g < K.rapports) {
      apres = tr * r[g] / r[g - 1];
      if ((tr > haut || gaz > 0.8 && tr > 0.72 * max_ && coupleMax(F, apres) * r[g] > coupleMax(F, tr) * r[g - 1] * 1.01) && S.tPasse > 0.6 && !frein && apres > F.moteur.ralenti * 1.4 && (tr > 0.93 * max_ || S.tDesc > 2.2 && apres > 1.1 * max_ * (0.215 + 0.30 * S.pied)) && !(abs(S.alat) > 0.35 && tr < 0.93 * max_) && S.glisseM < 0.6) { demande(v, g + 1); return; }
    }
    if (g > 1) {
      apres = tr * r[g - 2] / r[g - 1];
      bas = max_ * (0.215 + 0.30 * gaz);
      if ((tr < F.moteur.ralenti * 1.25 && apres < 0.8 * max_ || S.tPasse > 0.5 && (
        tr < bas && apres < 0.88 * haut && (gaz < 0.3 || S.tAppui > 0.4) ||
        gaz > 0.93 && apres < 0.84 * max_ ||
        frein && apres < 0.60 * max_ ||
        descente && apres < 0.62 * max_ && S.along > 0.012)) && demande(v, g - 1)) S.tDesc = 0;
    }
  }

  /* ------------------------------------------------------------------ ce qui se fait 60 fois par seconde */

  function lent(v, m) {
    var S = v._s, K = S.K, F = S.F, dt = 4 * H, i, n, s, O = S.o, P, x;
    /* le vent, les murs, les autres voitures */
    if (m.vent) { P = m.vent(v.x, S.gy, v.z, nb(m.t, S.temps), S.vent); if (P && P !== S.vent) { S.vent.x = nb(P.x, 0); S.vent.y = 0; S.vent.z = nb(P.z, 0); } if (S.vent.x - S.vent.x !== 0 || S.vent.z - S.vent.z !== 0) S.vent.x = S.vent.z = 0; }
    var px = S.gx - tourneX(S, 0, S.h, S.zcg), py = S.gy - tourneY(S, 0, S.h, S.zcg), pz = S.gz - tourneZ(S, 0, S.h, S.zcg), av = sqrt(S.vx * S.vx + S.vz * S.vz), ray = K.rayonChoc + 0.4 + av * dt * 1.2;
    S.nMur = m.contacts ? lireMurs(S, m, px, pz, py, ray) : 0;
    S.nMob = m.mobiles ? min(8, m.mobiles(px, pz, py, ray + 3.5, S.mob) || 0) : 0;
    /* où l'on est sur la route */
    s = lireSol(m, px, pz, py + 0.3, S.solC, S.memC);
    P = v.route; P.t = nb(s.t, -1); P.u = nb(s.u, 0); P.d = nb(s.d, 0); P.noeud = nb(s.noeud, -1); P.tunnel = s.tunnel ? s.tunnel === true ? 1 : s.tunnel : 0;
    v.surRoute = !!SUR_ROUTE[s.type] || P.noeud >= 0;
    S.pente = tourneY(S, 0, 0, -1);
    S.tPasse += dt; S.vAvant = S.vFwd;
    if (O.auto) boiteAuto(v); else if (O.arriere && S.cible !== -1) demande(v, -1);
    /* énergie */
    var pm = 0, we = S.wm[0], c, tr = we * TR;
    if (K.elec) {
      pm = S.puiss;                                                                   /* W aux moteurs : > 0 = consommés, < 0 = rendus */
      c = (pm > 0 ? pm / 0.90 : pm * 0.88) + (v.moteur ? 450 : 0);
      c *= dt / 3.6e6;
      v.energie += c; v.carburant = borne(v.carburant - c / F.reservoir, 0, 1);
    } else if (v.moteur) {
      /* droite de Willans : le carburant paie le travail et les frottements */
      c = S.coupeInj ? 0 : max(0, S.puiss + F.moteur.frein * 0.62 * (0.30 + 0.70 * tr / F.moteur.maxi) * we) / (F.genre === 'diesel' ? 0.42 : 0.37);
      c *= dt / 3.6e6;
      v.energie += c; v.carburant = borne(v.carburant - c / (F.genre === 'diesel' ? 9.96 : 8.90) / F.reservoir, 0, 1);
    }
    if (v.carburant <= 0 && v.moteur) { v.moteur = false; ev(v, { t: 'panne-seche' }); }
    S.dist += av * dt; v.distance = S.dist;
    if (S.dist > 50) v.conso = v.energie / (K.elec ? 1 : F.genre === 'diesel' ? 9.96 : 8.90) / S.dist * 1e5;
    /* freins : chaleur, usure */
    for (i = 0; i < 4; i++) {
      x = F.frein.disques[i < 2 ? 0 : 1] * 480;
      S.tf[i] += (S.chaleur[i] * 0.93 - (4 + 0.30 * av * (i < 2 ? 1.15 : 0.9)) * (S.tf[i] - 20) * dt) / x;
      v.frein.usure = min(1, v.frein.usure + S.chaleur[i] * (1 + 4 * lisse(350, 700, S.tf[i])) / 6e9);
      S.chaleur[i] = 0;
      if (S.tf[i] > 430 && !S.chaud[i]) { S.chaud[i] = 1; ev(v, { t: 'surchauffe', roue: i }); } else if (S.tf[i] < 300) S.chaud[i] = 0;
    }
    /* crissements */
    n = 0;
    for (i = 0; i < 4; i++) {
      S.tCri[i] = max(0, S.tCri[i] - dt); S.tBord[i] = max(0, S.tBord[i] - dt);
      if (S.touche[i] && S.dur[i] && S.glisse[i] > 0.22 && av > 3) { if (S.tCri[i] <= 0) ev(v, { t: 'crissement', roue: i, force: S.glisse[i] }); S.tCri[i] = 0.45; }
      n = max(n, S.touche[i] ? S.glisse[i] : 0);
    }
    S.glisseM = n;
    S.tAbs = max(0, S.tAbs - dt); S.tAsr = max(0, S.tAsr - dt); S.tEsp = max(0, S.tEsp - dt);
    S.tChoc = max(0, S.tChoc - dt); if (S.tChoc <= 0) S.choc = 0;
    S.frotte = max(0, S.frotte - dt * 4);
  }

  /* recopie les segments proches et repère les coins : partagés par deux murs, ou libres (bout de muret, poteau) */
  function lireMurs(S, m, x, z, y, ray) {
    var n = min(48, m.contacts(x, z, y, ray, S.liste) || 0), M = S.M, i, j, w, k = 0, o, l;
    S.pousse = max(0, S.pousse - H);
    for (i = 0; i < n; i++) {
      w = S.liste[i];
      if (!w || !(nb(w.haut, 1e9) > y + 0.12) || !(nb(w.bas, -1e9) < y + 1.3)) continue;
      l = sqrt((w.bx - w.ax) * (w.bx - w.ax) + (w.bz - w.az) * (w.bz - w.az));
      if (!(l > 0.01) || (w.leger > 0 && S.couches.indexOf(w.objet) >= 0)) continue;                            /* déjà couché par cette voiture */
      o = 12 * k;
      M[o] = w.ax; M[o + 1] = w.az; M[o + 2] = (w.bx - w.ax) / l; M[o + 3] = (w.bz - w.az) / l; M[o + 4] = l;
      /* la normale est recalculée d'aplomb sur le segment, du côté indiqué */
      j = -M[o + 3] * w.nx + M[o + 2] * w.nz;
      if (!(j <= 0 || j > 0) || j === 0) j = -M[o + 3] * (x - w.ax) + M[o + 2] * (z - w.az);                     /* sans normale : du côté où l'on est */
      j = j >= 0 ? 1 : -1;
      M[o + 5] = -M[o + 3] * j; M[o + 6] = M[o + 2] * j; M[o + 7] = borne(nb(w.mou, 0), 0, 1);
      S.Mtype[k] = w.type; S.Mleger[k] = nb(w.leger, 0); S.Mobjet[k] = w.objet || ''; S.Msorte[k] = nb(w.sorte, -1); k++;
    }
    for (i = 0; i < k; i++) { M[12 * i + 8] = -1; M[12 * i + 9] = -1; }
    for (i = 0; i < k; i++) for (j = 0; j < k; j++) if (i !== j) {
      /* bout b de i contre bout a ou b de j, puis bout a */
      o = 12 * i; w = 12 * j;
      var ax = M[o], az = M[o + 1], bx = ax + M[o + 2] * M[o + 4], bz = az + M[o + 3] * M[o + 4], cx = M[w], cz = M[w + 1], ex = cx + M[w + 2] * M[w + 4], ez = cz + M[w + 3] * M[w + 4];
      if (pres(ax, az, cx, cz) || pres(ax, az, ex, ez)) M[o + 8] = j;
      if (pres(bx, bz, cx, cz) || pres(bx, bz, ex, ez)) M[o + 9] = j;
    }
    return k;
  }
  function pres(a, b, c, d) { return (a - c) * (a - c) + (b - d) * (b - d) < 0.04; }

  /* ================================================================== le sous-pas (1/240 s) */

  function sousPas(v, m) {
    var S = v._s, K = S.K, F = S.F, P = F.pneu, O = S.o, E = v.effets, i, j, k, c, d, a, b;
    var R = K.R, t = S.t, td = S.td, om = S.om, ux = S.ux, uy = S.uy, N = S.N;

    /* ---- repère de la caisse */
    var qx = S.qx, qy = S.qy, qz = S.qz, qw = S.qw;
    var r00 = 1 - 2 * (qy * qy + qz * qz), r01 = 2 * (qx * qy - qz * qw), r02 = 2 * (qx * qz + qy * qw);
    var r10 = 2 * (qx * qy + qz * qw), r11 = 1 - 2 * (qx * qx + qz * qz), r12 = 2 * (qy * qz - qx * qw);
    var r20 = 2 * (qx * qz - qy * qw), r21 = 2 * (qy * qz + qx * qw), r22 = 1 - 2 * (qx * qx + qy * qy);
    var wx = S.wx, wy = S.wy, wz = S.wz, vx = S.vx, vy = S.vy, vz = S.vz;
    var bvx = r00 * vx + r10 * vy + r20 * vz, bvy = r01 * vx + r11 * vy + r21 * vz, bvz = r02 * vx + r12 * vy + r22 * vz;      /* vitesse du centre de gravité, dans la caisse */
    var vav = -bvz, zAv = K.zAv - S.zcg, zAr = K.zAr - S.zcg, bas = -S.h;
    S.vFwd = vav; S.upY = r11;

    /* ---- direction : le volant tourne au plus à 540°/s, moins vite et moins loin si l'assistance lâche */
    a = nb(E.direction, 1);
    c = O.direction * K.volantMax;
    S.volant = vers(S.volant, c, (60 + 480 * a) * H);
    d = S.volant / F.demultiplication * RAD + v.dommages.direction * RAD;
    a = tan(d); b = 0.7 * F.voies[0] / (2 * K.L);
    S.delta[0] = atan(a / (1 + a * b)); S.delta[1] = atan(a / (1 - a * b)); S.delta[2] = S.delta[3] = 0;
    S.dMoy = d;

    /* ---- freinage demandé */
    var fr = O.freins * borne(nb(E.freins, 1), 0, 1), fm = O.freinMain * borne(nb(E.freinMain, 1), 0, 1), cf = F.frein.couple * fr, recup = 0;
    if (K.elec) {
      /* récupération : au lever de pied, puis au début de la pédale ; les plaquettes ne font que le reste */
      a = abs(vav);
      if (v.moteur && S.rapport !== 0 && a > 0.3 && v.carburant < 0.995) {
        b = min(F.recuperation * 1000 / max(a, 1), 0.21 * S.m * G) * lisse(0.6, 2.8, a) * nb(E.moteur, 1);                         /* N, au plus */
        recup = b * max(0.62 * lisse(0.09, 0.0, O.gaz), fr > 0 ? borne(0.62 + fr * 3, 0, 1) : 0) * (S.absOn ? 0.3 : 1);
        c = max(0, recup - 0.62 * b * lisse(0.09, 0.0, O.gaz));
        cf = max(0, cf - c * R);
      }
      S.regen += (recup - S.regen) * H / 0.12;
      recup = S.regen;
    }

    /* ---- chaque roue : où est le sol, combien elle porte, comment elle glisse */
    var vert = 0, adhS = 0, adhN = 0, mouille = part(m.mouille), auSol = 0, sens = vav >= 0 ? 1 : -1;
    for (i = 0; i < 4; i++) {
      var px = K.x[i], pz = i < 2 ? zAv : zAr, py = bas + R + t[i];
      var hx = S.gx + r00 * px + r01 * py + r02 * pz, hy = S.gy + r10 * px + r11 * py + r12 * pz, hz = S.gz + r20 * px + r21 * py + r22 * pz;
      S.hx[i] = hx; S.hy[i] = hy; S.hz[i] = hz;
      var s = lireSol(m, hx, hz, hy, S.sol[i], S.mem[i]), nx = s.nx, ny = s.ny, nz = s.nz;
      /* vitesse du moyeu, repère monde */
      var ex = bvx + wy * pz - wz * py, ey = bvy + wz * px - wx * pz + td[i], ez = bvz + wx * py - wy * px;
      var Vx = r00 * ex + r01 * ey + r02 * ez, Vy = r10 * ex + r11 * ey + r12 * ez, Vz = r20 * ex + r21 * ey + r22 * ez;
      /* le pneu enveloppe les marches : la hauteur du sol suit la pente, et rattrape les ressauts en une dizaine de centimètres */
      a = sqrt(Vx * Vx + Vz * Vz);
      b = -(nx * Vx + nz * Vz) / ny;
      var monte = borne(b, -0.4 * a, 0.4 * a) * H; S.yf[i] += monte;
      c = s.y - S.yf[i];
      if (abs(c) > 0.045 && a > 0.5 && S.tBord[i] <= 0 && S.touche[i] && S.tour > 8) { S.tBord[i] = 0.3; ev(v, { t: 'bordure', roue: i, force: min(1, abs(c) * a / 1.2) }); }
      b = (a / 0.10 + 25) * H;
      d = c * b / (1 + b);
      if (c > 0.16) d = min(d, max(max(1.8, min(0.25 * a, 2.4)) * H, min(monte, 0.22 * a * H)) - max(0, monte));                      /* plus haut qu'un trottoir (talus, bord d'une route en contre-haut) : elle y monte, elle n'est pas lancée en l'air */
      S.yf[i] += d;
      d = S.yf[i];
      if (s.grain > 0 && a > 0.05) d += min(0.03, s.grain) * bruit(hx, hz, S.phase);
      /* gonflage : à plat, le pneu s'écrase, traîne et n'accroche plus */
      var gonfle = E.pneus ? borne(nb(E.pneus[i], 1), 0, 1) : 1, R0 = K.R0[i] - (1 - gonfle) * 0.045;
      c = R0 - (hy - d) * ny;
      var n = c > 0 ? P.raideur * c - 700 * (Vx * nx + Vy * ny + Vz * nz) : 0;
      if (n < 0) n = 0; else if (n > 14 * K.N0[i]) n = 14 * K.N0[i];
      N[i] = n; S.touche[i] = n > 0 ? 1 : 0; if (n > 0) auSol++;
      S.dur[i] = DUR[s.type] ? 1 : 0;
      S.nx[i] = nx; S.ny[i] = ny; S.nz[i] = nz;
      /* axes de la roue sur le sol : f vers l'avant, r = f × n vers la droite */
      var sd = sin(S.delta[i]), cd = -cos(S.delta[i]);
      var fx = r00 * sd + r02 * cd, fy = r10 * sd + r12 * cd, fz = r20 * sd + r22 * cd;
      a = fx * nx + fy * ny + fz * nz; fx -= a * nx; fy -= a * ny; fz -= a * nz;
      a = 1 / (sqrt(fx * fx + fy * fy + fz * fz) || 1); fx *= a; fy *= a; fz *= a;
      var rx = fy * nz - fz * ny, ry = fz * nx - fx * nz, rz = fx * ny - fy * nx;
      S.fx[i] = fx; S.fy[i] = fy; S.fz[i] = fz; S.rx[i] = rx; S.ry[i] = ry; S.rz[i] = rz;
      /* vitesse au point de contact */
      var pc = py - (R0 - max(0, c));
      ex = bvx + wy * pz - wz * pc; ey = bvy + wz * px - wx * pz; ez = bvz + wx * pc - wy * px;
      Vx = r00 * ex + r01 * ey + r02 * ez; Vy = r10 * ex + r11 * ey + r12 * ez; Vz = r20 * ex + r21 * ey + r22 * ez;
      var vl = Vx * fx + Vy * fy + Vz * fz, vt = Vx * rx + Vy * ry + Vz * rz;
      S.vl[i] = vl; S.vt[i] = vt; S.px[i] = px; S.pyc[i] = pc; S.pz[i] = pz;
      /* adhérence : pneu × sol × eau × charge */
      var mu = K.mu[i] * s.adherence * (1 - 0.35 * (1 - gonfle));
      if (mouille > 0) {
        a = EAU[s.type]; mu *= 1 - (1 - (a === undefined ? 0.72 : a)) * mouille;
        a = max(part(s.flaque), 0.35 * lisse(0.75, 1, mouille)) * lisse(20, 38, abs(vl)); if (a > 0 && DUR[s.type]) mu *= 1 - 0.75 * a;            /* aquaplanage */
      }
      adhS += mu * n; adhN += n;
      mu *= borne(1 - 0.08 * (n / K.N0[i] - 1), 0.72, 1.08);
      S.mu[i] = mu;
      /* pneu : raideur sécante au point de fonctionnement */
      var wR = om[i] * R, vr = max(abs(vl), abs(wR), 0.3 * abs(vt)), tA = K.ta0[i];
      var sx = ux[i] / (RELAX * P.kappa0), sy = uy[i] / (RELAX * tA), sg = sqrt(sx * sx + sy * sy);
      var gs = sg < 1e-6 ? PENTE0 * mu * n : mu * n * sin(CX * atan(BX * sg)) / sg;
      a = 1 / (1 + H * vr / RELAX);
      var ks = gs / (RELAX * P.kappa0), D = 1.7 * mu * n * max(0, 1 - vr / 2.5);
      S.a[i] = a; S.Dl[i] = D;
      S.A0[i] = ks * a * (ux[i] - H * vl) - D * vl; S.B0[i] = R * (ks * a * H + D);
      S.Di[i] = P.inertie + H * R * S.B0[i];
      S.Ri[i] = -R * (S.A0[i] + S.B0[i] * om[i]);
      /* freins de cette roue */
      b = cf * (i < 2 ? F.frein.avant : 1 - F.frein.avant) / 2 * (1 - 0.45 * lisse(420, 660, S.tf[i]));
      if (O.abs && i > 1) b *= 1 - 0.8 * lisse(0.30, 0.75, abs(S.alat) / S.adh);                   /* répartiteur : freiner en virage ne doit pas décrocher l'arrière */
      /* antiblocage : laisse juste le couple que le sol rend, plus ou moins de quoi garder la roue au maximum d'adhérence (moins si elle tourne) */
      S.p[i] = 1e9;
      if (O.abs && b > 0 && vr > 1.4 && sens * vl > 0) {
        k = (i < 2 ? 0.98 : 0.85) * sqrt(max(0.15, 1 - 0.75 * sy * sy)) + 0.16 * sin(S.temps * 62 + i);
        S.p[i] = max(0.02 * b, R * (abs(S.Fx[i]) + 1.6 * mu * n * (k + sx * sens)));
      }
      S.Bi[i] = b;
    }
    if (O.abs && cf > 0 && vav > 3) S.p[2] = S.p[3] = min(S.p[2], S.p[3]);                       /* à l'arrière, la roue la moins chargée commande : la voiture reste droite */
    S.absOn = false;
    for (i = 0; i < 4; i++) {
      if (S.p[i] < 0.97 * S.Bi[i] && abs(vav) > 1.5) { S.absOn = true; S.tAbs = 0.12; }
      S.Bi[i] = min(S.Bi[i], S.p[i]) + S.bEsp[i] + (i > 1 ? F.frein.main * fm / 2 : 0);
      S.Br[i] = S.sol[i].roulement * N[i] * R * (1 + 3 * (1 - (E.pneus ? borne(nb(E.pneus[i], 1), 0, 1) : 1)));                /* résistance au roulement ; à plat, elle quadruple */
    }
    if (adhN > 100) { S.adh += (adhS / adhN - S.adh) * H / 0.08; }
    if (auSol) { if (S.air > 0.18) ev(v, { t: 'saut', duree: S.air }); S.air = 0; } else S.air += H;

    /* ---- moteur, embrayage, roues motrices */
    transmission(v, S, K, F, O, E, vav, recup, sens);
    antiderapage(S, K, F, O, vav, bvx, wy, fm);

    /* ---- forces au sol */
    var Fpx = 0, Fpy = 0, Fpz = 0, Mx = 0, My = 0, Mz = 0, Sup = 0, ch, mus = P.masse, U = F.suspension;
    for (i = 0; i < 4; i++) {
      /* rotation : couple moteur, réaction du sol, puis le frein qui ne peut que ralentir */
      var w1 = om[i] + H * (S.Ti[i] + S.Ri[i]) / S.Di[i], B = S.Bi[i] + S.Br[i], db = H * B / S.Di[i];
      w1 = abs(w1) <= db ? 0 : w1 > 0 ? w1 - db : w1 + db;
      if (abs(w1) > 420) w1 = w1 > 0 ? 420 : -420;
      S.chaleur[i] += S.Bi[i] * abs(w1) * H;
      om[i] = w1; v.roues[i].rot += w1 * H;
      a = S.a[i];
      ux[i] = a * (ux[i] + H * (w1 * R - S.vl[i])); uy[i] = a * (uy[i] - H * S.vt[i]);
      sx = ux[i] / (RELAX * P.kappa0); sy = uy[i] / (RELAX * K.ta0[i]); sg = sqrt(sx * sx + sy * sy);
      n = N[i];
      if (n > 0) {
        c = S.mu[i] * n;
        gs = sg < 1e-6 ? PENTE0 * c : c * sin(CX * atan(BX * sg)) / sg;
        a = gs * sx + S.Dl[i] * (w1 * R - S.vl[i]); b = gs * sy - S.Dl[i] * S.vt[i];
        d = sqrt(a * a + b * b); if (d > c) { a *= c / d; b *= c / d; }
      } else { a = b = 0; ux[i] *= 0.9; uy[i] *= 0.9; sg = 0; }
      S.Fx[i] = a; S.Fy[i] = b; S.sx[i] = sx; S.sy[i] = sy;
      S.glisse[i] += (borne((sg - 1.05) / 1.6, 0, 1) - S.glisse[i]) * H / 0.03;
      /* force totale du sol dans la caisse */
      Vx = a * S.fx[i] + b * S.rx[i] + n * S.nx[i]; Vy = a * S.fy[i] + b * S.ry[i] + n * S.ny[i]; Vz = a * S.fz[i] + b * S.rz[i] + n * S.nz[i];
      ex = r00 * Vx + r10 * Vy + r20 * Vz; ey = r01 * Vx + r11 * Vy + r21 * Vz; ez = r02 * Vx + r12 * Vy + r22 * Vz;
      /* ressort, amortisseur, butées, barre antiroulis */
      j = i ^ 1; d = td[i];
      ch = K.Fs0[i] + K.k[i] * t[i] + U.antiroulis[i < 2 ? 0 : 1] * (t[i] - t[j]);
      c = d > 0 ? K.cc[i] : K.cd[i];
      ch += abs(d) < 0.5 ? c * d : c * (d > 0 ? 0.5 + (d - 0.5) * 0.45 : -0.5 + (d + 0.5) * 0.45);
      if (t[i] > K.haut[i] * 0.55) { c = t[i] - K.haut[i] * 0.55; ch += K.k[i] * 1.6 * c + (t[i] > K.haut[i] ? 130000 * (t[i] - K.haut[i]) + 1500 * d : 0); }
      else if (t[i] < K.bas[i]) ch += 110000 * (t[i] - K.bas[i]) + 1500 * d;
      /* la roue monte et descend : masse non suspendue, vue de la caisse qui accélère elle aussi */
      c = S.dwz * S.px[i] - S.dwx * S.pz[i] + S.aUp;
      td[i] = borne(d + H * ((ey - ch) / mus - G * r11 - c), -9, 9);
      t[i] += H * td[i];
      Sup += ch;
      Fpx += ex; Fpz += ez;
      c = ch + mus * G * r11;                                                                       /* le centre de gravité est celui de toute la voiture, roues comprises */
      Mx += -S.pz[i] * c + S.pyc[i] * ez; My += S.pz[i] * ex - S.px[i] * ez; Mz += S.px[i] * c - S.pyc[i] * ex;
    }

    /* ---- l'air */
    ex = vx - S.vent.x; ez = vz - S.vent.z;
    a = r00 * ex + r10 * vy + r20 * ez; b = r02 * ex + r12 * vy + r22 * ez; c = 0.5 * RHO * sqrt(a * a + b * b);
    Fpz -= c * F.scx * b; d = -c * F.gabarit.l * F.gabarit.h * 0.85 * a; Fpx += d;
    My += d * (-0.10 * K.L);                                                                      /* le vent de travers pousse un peu devant : il faut corriger */
    a = 0.5 * RHO * F.portance * b * b; Sup += a;

    /* ---- la caisse touche le sol : bas de caisse, ou toit si l'on est sur le flanc */
    S.Cx = S.Cy = S.Cz = S.Kx = S.Ky = S.Kz = 0;
    if (r11 < 0.86 || S.air > 0 || t[0] > K.haut[0] * 0.5 || t[1] > K.haut[1] * 0.5 || t[2] > K.haut[2] * 0.5 || t[3] > K.haut[3] * 0.5) {
      racler(v, S, K, F, m, r00, r01, r02, r10, r11, r12, r20, r21, r22, bvx, bvy, bvz);
      Fpx += S.Cx; Fpy += S.Cy; Fpz += S.Cz; Mx += S.Kx; My += S.Ky; Mz += S.Kz;
    }

    /* ---- jamais couchée : passé dix degrés de gîte sur la pente, un couple la redresse (la conduite normale n'y arrive pas ; un muret qui retient la caisse, si) */
    if (auSol || S.Cy > 0) {
      a = r00 * (S.nx[0] + S.nx[1] + S.nx[2] + S.nx[3]) / 4 + r10 * (S.ny[0] + S.ny[1] + S.ny[2] + S.ny[3]) / 4 + r20 * (S.nz[0] + S.nz[1] + S.nz[2] + S.nz[3]) / 4;
      b = lisse(0.17, 0.42, r11 > 0 ? abs(a) : 1);
      if (b > 0) Mz -= b * ((a > 0 ? 1 : -1) * 0.8 * S.m * G * K.x[1] * 2 + 10 * S.Iz * wz);
    }

    /* ---- mouvement : la masse suspendue seule bouge verticalement, toute la voiture en plan */
    a = Fpx / S.m; b = Sup / S.ms + Fpy / S.m; c = Fpz / S.m;
    ex = r00 * a + r01 * b + r02 * c; ey = r10 * a + r11 * b + r12 * c - G; ez = r20 * a + r21 * b + r22 * c;
    S.aUp = r01 * ex + r11 * ey + r21 * ez;
    S.vx += ex * H; S.vy += ey * H; S.vz += ez * H;
    a = (Mx - (S.Iz - S.Iy) * wy * wz) / S.Ix; b = (My - (S.Ix - S.Iz) * wz * wx) / S.Iy; c = (Mz - (S.Iy - S.Ix) * wx * wy) / S.Iz;
    S.dwx = borne(a, -300, 300); S.dwy = borne(b, -300, 300); S.dwz = borne(c, -300, 300);
    S.wx = borne(wx + a * H, -9, 9); S.wy = borne(wy + b * H, -9, 9); S.wz = borne(wz + c * H, -9, 9);
    /* accélérations ressenties, adoucies */
    a = r00 * ex + r10 * ey + r20 * ez; b = -(r02 * ex + r12 * ey + r22 * ez);
    S.alat += (a / G - S.alat) * H / 0.05; S.along += (b / G - S.along) * H / 0.05;

    if (S.nMur) murs(v, S, K);
    if (S.nMob) mobiles(v, S, K);

    S.gx += S.vx * H; S.gy += S.vy * H; S.gz += S.vz * H;
    tourner(S, H);

    /* angles utiles aux aides */
    a = max(1.5, abs(vav));
    S.beta = atan2(bvx + wy * S.zcg * -1, a) * lisse(0.5, 3, abs(vav) + abs(bvx));
    S.betaAv = atan2(bvx + wy * zAv, a); S.alphaAr = atan2(bvx + wy * zAr, a);
  }

  /* relief fin du revêtement, sans tirage : trois ondes qui ne se répètent pas à l'œil (−1..1) */
  function bruit(x, z, ph) { return 0.42 * sin(7.3 * x + 4.1 * z + ph) + 0.33 * sin(-3.7 * x + 9.1 * z + 2 * ph) + 0.25 * sin(17 * x - 13 * z + 3 * ph); }

  function tourner(S, h) {
    var qx = S.qx, qy = S.qy, qz = S.qz, qw = S.qw, a = S.wx * h / 2, b = S.wy * h / 2, c = S.wz * h / 2, l;
    S.qx = qx + qw * a + qy * c - qz * b; S.qy = qy + qw * b + qz * a - qx * c; S.qz = qz + qw * c + qx * b - qy * a; S.qw = qw - qx * a - qy * b - qz * c;
    l = 1 / sqrt(S.qx * S.qx + S.qy * S.qy + S.qz * S.qz + S.qw * S.qw);
    S.qx *= l; S.qy *= l; S.qz *= l; S.qw *= l;
  }

  /* ------------------------------------------------------------------ du moteur aux roues */

  function transmission(v, S, K, F, O, E, vav, recup, sens) {
    var Mo = F.moteur, i, n, g, c, ch, Gt, A, B, D0, D1, R0, R1, wc, s, Te, Tf, tr, Tc, cap, we, marche = v.moteur, eff, w, gaz = O.gaz, Ie, x, passe = S.tBoite >= 0, dep;
    for (i = 0; i < 4; i++) S.Ti[i] = 0;

    /* un passage : on débraye, on change, on rembraye ; le moteur se met tout seul au bon régime */
    if (passe) {
      S.tBoite += H; x = S.tBoite / F.boite.duree;
      if (S.rapport !== S.cible && x > 0.4) { ev(v, { t: 'rapport', de: S.rapport, a: S.cible }); S.rapport = S.cible; S.tPasse = 0; }
      if (x >= 1) { S.tBoite = -1; passe = false; }
    }
    Gt = demul(S, S.rapport);

    S.patine = 0;
    for (n = 0; n < K.chaines.length; n++) { ch = K.chaines[n]; S.patine = max(S.patine, S.touche[ch.g] ? S.sx[ch.g] * (Gt < 0 ? -1 : 1) : 0, S.touche[ch.d] ? S.sx[ch.d] * (Gt < 0 ? -1 : 1) : 0); }
    if (S.gazEsp < 1) gaz *= S.gazEsp;

    dep = gaz;
    if (F.boite.vmax && vav * 3.6 > F.boite.vmax - 2) dep *= borne((F.boite.vmax - vav * 3.6) / 2, 0, 1);
    S.gazM += (dep - S.gazM) * H / Mo.reponse;
    S.puiss = 0; S.coupeInj = false;
    eff = marche ? borne(nb(E.moteur, 1), 0, 1) : 0;

    for (n = 0; n < K.chaines.length; n++) {
      ch = K.chaines[n]; g = ch.g; c = ch.d; we = S.wm[n]; tr = abs(we) * TR;
      /* antipatinage : le moteur ne donne pas plus que ce que les deux roues peuvent poser au sol */
      S.asr = 1;
      if (O.asr && Gt) {
        x = 0;
        for (i = 0; i < 2; i++) { w = i ? c : g; x += S.mu[w] * S.N[w] * (0.94 * sqrt(max(0.1, 1 - 0.8 * S.sy[w] * S.sy[w])) + 2.2 * min(0, 0.85 - S.sx[w] * (Gt < 0 ? -1 : 1))); }
        S.asr = borne(x * K.R / (abs(Gt) * F.rendement * coupleMax(F, tr) * (K.elec ? ch.part : 1)) + (K.elec ? 0 : 0.04), 0, 1);
        if (S.asr < S.gazM) S.tAsr = 0.15;
      }
      Ie = Mo.inertie * (K.elec ? 0.5 : 1);
      /* freins des roues motrices, prévus dès maintenant pour que moteur et roues ralentissent ensemble */
      D0 = S.Di[g]; D1 = S.Di[c];
      R0 = S.Ri[g]; x = S.om[g] + H * R0 / D0; R0 -= x === 0 ? 0 : (x > 0 ? 1 : -1) * min(S.Bi[g] + S.Br[g], abs(x) * D0 / H);
      R1 = S.Ri[c]; x = S.om[c] + H * R1 / D1; R1 -= x === 0 ? 0 : (x > 0 ? 1 : -1) * min(S.Bi[c] + S.Br[c], abs(x) * D1 / H);
      wc = (S.om[g] + S.om[c]) / 2;
      if (K.elec) {
        /* moteur électrique : toujours en prise, donc solidaire des roues */
        Te = min(S.gazM, S.asr) * coupleMax(F, tr) * eff * ch.part * F.rendement * (S.rapport ? 1 : 0);
        x = recup * K.R / abs(Gt || 1) * ch.part * sens;                                        /* couple rendu, au rotor (signe des roues) */
        if (tr < 40) x = 0;
        Te = Te * (Gt < 0 ? -1 : 1) - x;
        S.puiss += Te * wc * abs(Gt || 1);
        x = abs(Gt || 9.6); Ie *= x * x;
        A = 0.5 * (R0 / D0 + R1 / D1); B = 0.25 * (1 / D0 + 1 / D1);
        Tc = (Te * x - Ie * A) / (1 + Ie * B);
        S.Ti[g] = S.Ti[c] = Tc / 2;
        S.wm[n] = abs(wc * x);
        if (S.rapport === 0) S.Ti[g] = S.Ti[c] = 0;
        S.embr = S.rapport ? 1 : 0;
        S.gazEff = S.gazM;
      } else {
        /* moteur thermique */
        x = we * TR;
        Tf = Mo.frein * (0.30 + 0.70 * tr / Mo.maxi) * (we > 0 ? 1 : 0);
        if (S.coupure) { if (tr < Mo.maxi * 0.985) S.coupure = false; } else if (tr > Mo.maxi * 1.005) S.coupure = true;
        w = min(S.gazM, S.asr);
        if (passe && Gt) w = borne((wc * Gt - we) * 0.012 + 0.10, 0, 0.9);                             /* accorde le régime pendant le passage */
        if (S.coupure) w = 0;
        Te = marche ? w * coupleMax(F, tr) * eff - (1 - w) * Tf : -Tf * 1.4;
        S.coupeInj = marche && w < 0.02 && tr > Mo.ralenti * 1.5;
        if (marche && tr < Mo.ralenti * 1.12) Te += borne(Tf + (Mo.ralenti - x) * 0.09, 0, 0.45 * K.coupleMax);      /* le ralenti se tient tout seul */
        S.gazEff = w;
        S.puiss = max(0, Te) * we;
        /* embrayage : automatique (il patine au démarrage, comme un bon pied gauche) ou laissé au joueur */
        A = 0.5 * (R0 / D0 + R1 / D1); B = 0.25 * (1 / D0 + 1 / D1);
        s = we - wc * Gt;
        if (!Gt) w = 0;
        else if (passe && S.tBoite < 0.4 * F.boite.duree) w = 1 - lisse(0, 0.25, S.tBoite / F.boite.duree);
        else if (O.calage) w = 1 - lisse(0.25, 0.75, O.embrayage);
        else if (!marche) w = v.carburant > 0 && S.rapport !== 0 && abs(vav) > 2 ? 1 : 0;                /* moteur coupé en roulant : il freine ; réservoir vide, on débraye, et l'on finit en roue libre */
        else {
          w = wc * Gt * TR;
          x = Mo.ralenti * 1.10 + O.gaz * 0.16 * Mo.maxi;
          if (w < (abs(S.rapport) === 1 ? max(Mo.ralenti * 1.18, 0.9 * x) : Mo.ralenti * 1.18)) { w = borne((we * TR - x) / (0.13 * Mo.maxi), 0, 1); w = w * w * (3 - 2 * w); if (O.gaz < 0.02) w = 0; }
          else w = 1;
          if (we * TR < 0.6 * Mo.ralenti) { w = 0; S.embr = 0; }                                       /* sans pédale d'embrayage, on ne cale jamais */
        }
        if (passe && Gt && S.tBoite >= 0.4 * F.boite.duree) w = S.rapport === S.cible ? w * lisse(0.45, 0.9, S.tBoite / F.boite.duree) : 0;
        S.embr = vers(S.embr, w, (passe ? 1 / (0.25 * F.boite.duree) : w < S.embr ? 14 : 6) * H);
        cap = 1.7 * K.coupleMax * S.embr;
        /* couple qui accorderait exactement moteur et roues à la fin du sous-pas ; au-delà de ce qu'il tient, il patine */
        Tc = (s / H + Te / Ie - Gt * A) / (1 / Ie + Gt * Gt * B);
        Tc = borne(Tc, -cap, cap);
        we += H * (Te - Tc) / Ie;
        if (we < 0) we = 0;
        /* rendement : ce que la boîte garde pour elle, seulement quand le moteur pousse */
        x = Tc * Gt * (Tc > 0 ? F.rendement : 1);
        /* différentiel : passe du couple à la roue la plus lente */
        w = 0;
        if (F.differentiel > 0) { cap = F.differentiel * (abs(x) + 60); w = borne(70 * (S.om[g] - S.om[c]), -cap, cap) / 2; }
        S.Ti[g] = x / 2 - w; S.Ti[c] = x / 2 + w;
        S.wm[n] = we;
        /* calé */
        if (marche && O.calage && we * TR < 0.45 * Mo.ralenti && S.embr > 0.2) { v.moteur = marche = false; S.cale = 1; ev(v, { t: 'cale' }); }
      }
      if (O.asr && S.gazM > 0.05) {
        x = (S.om[g] - S.om[c]) * sens; w = borne(abs(x) * 90 - 60, 0, 900);
        if (w > 0 && S.patine > 1) S.Bi[x > 0 ? g : c] += w;
      }
    }
  }

  /* ------------------------------------------------------------------ antidérapage : freine la bonne roue */

  function antiderapage(S, K, F, O, vav, bvx, wy, fm) {
    var i, r, ref, lim, e, x, b;
    S.gazEsp = min(1, S.gazEsp + 2.5 * H);
    for (i = 0; i < 4; i++) S.bEsp[i] = max(0, S.bEsp[i] - 9000 * H);
    if (!O.esp || vav < 4 || fm > 0.15) return;
    r = -wy;                                                                          /* lacet mesuré, > 0 à droite */
    lim = 0.92 * S.adh * G / vav;
    ref = borne(vav * tan(S.dMoy) / (K.L * (1 + vav * vav / 900)), -lim, lim);
    b = atan2(bvx, vav);
    e = r - ref;
    x = r > 0 ? 1 : -1;
    /* l'arrière part : on freine la roue avant extérieure */
    if (e * x > 0.10 + 0.25 / vav || abs(b) > 0.11 && b * x < 0) {
      e = max(0, e * x - 0.06) * 5200 + max(0, abs(b) - 0.10) * 9000;
      e = min(e, 0.5 * F.frein.couple * F.frein.avant);
      i = x > 0 ? 0 : 1;
      if (e > 60) { S.bEsp[i] = max(S.bEsp[i], e); S.gazEsp = max(0, S.gazEsp - 9 * H); S.tEsp = 0.2; }
    /* l'avant glisse tout droit : on lève le pied, on freine la roue arrière intérieure */
    } else if (abs(ref) - r * (ref > 0 ? 1 : -1) > 0.14 && (abs(S.sy[0]) > 1.1 || abs(S.sy[1]) > 1.1)) {
      i = ref > 0 ? 3 : 2;
      S.bEsp[i] = max(S.bEsp[i], min(900, 2600 * (abs(ref) - abs(r)))); S.gazEsp = max(0.15, S.gazEsp - 6 * H); S.tEsp = 0.2;
    }
  }

  /* ------------------------------------------------------------------ la caisse contre le sol */

  function racler(v, S, K, F, m, r00, r01, r02, r10, r11, r12, r20, r21, r22, bvx, bvy, bvz) {
    var i, px, py, pz, x, y, z, s, e, ex, ey, ez, Vx, Vy, Vz, n, f, l, a, b, c, vifs = 0, couche = r11 < 0.86, g = F.gabarit;
    for (i = 0; i < (couche ? 8 : 4); i++) {
      px = (i & 1 ? 1 : -1) * K.demi * (i > 3 ? 0.78 : 0.86); pz = (i & 2 ? K.arriere * (i > 3 ? 0.65 : 0.96) : -K.avant * (i > 3 ? 0.45 : 0.96)) - S.zcg; py = (i > 3 ? g.h : g.garde) - S.h;
      x = S.gx + r00 * px + r01 * py + r02 * pz; y = S.gy + r10 * px + r11 * py + r12 * pz; z = S.gz + r20 * px + r21 * py + r22 * pz;
      if (couche) s = lireSol(m, x, z, max(y, S.gy) + 0.2, S.solP, S.memP).y;
      else s = S.yf[i & 3] + (S.yf[i & 2 ? 2 : 0] + S.yf[i & 2 ? 3 : 1] - S.yf[i & 2 ? 0 : 2] - S.yf[i & 2 ? 1 : 3]) / 2 * 0.3;
      e = s - y;
      if (!(e > 0)) continue;
      ex = bvx + S.wy * pz - S.wz * py; ey = bvy + S.wz * px - S.wx * pz; ez = bvz + S.wx * py - S.wy * px;
      Vx = r00 * ex + r01 * ey + r02 * ez; Vy = r10 * ex + r11 * ey + r12 * ez; Vz = r20 * ex + r21 * ey + r22 * ez;
      n = borne(90000 * min(e, 0.35) - 7000 * Vy, 0, 6 * S.m * G);
      l = sqrt(Vx * Vx + Vz * Vz); f = l > 0.05 ? min(0.45 * n, l * 3000) / l : 0;
      a = -f * Vx; b = n; c = -f * Vz;
      ex = r00 * a + r10 * b + r20 * c; ey = r01 * a + r11 * b + r21 * c; ez = r02 * a + r12 * b + r22 * c;
      S.Cx += ex; S.Cy += ey; S.Cz += ez;
      S.Kx += py * ez - pz * ey; S.Ky += pz * ex - px * ez; S.Kz += px * ey - py * ex;
      vifs = max(vifs, n / (S.m * G) * min(1, l / 3));
    }
    if (vifs > 0.1) S.frotte = min(1, max(S.frotte, vifs));
  }

  /* ================================================================== les chocs
   *
   * Vus du ciel : un rectangle contre des segments. On n'enlève que la vitesse qui entre dans le mur, un peu de celle qui le longe, et
   * jamais on ne s'accroche : un raccord entre deux murets ne peut pas arrêter la voiture. Le tangage et le roulis ne reçoivent qu'une secousse
   * bornée : ni tonneau, ni saut.
   */

  function murs(v, S, K) {
    var M = S.M, tours, k, o, i, fait, fx, fz, dx, dz, l, cx, cz, x, z, d, s, nx, nz, j, u, w, e, qx, qz, uni, x0 = S.gx, z0 = S.gz, n = 0, ax = 0, az = 0, pince = false;
    /* axes horizontaux de la voiture */
    fx = -tourneX(S, 0, 0, 1); fz = -tourneZ(S, 0, 0, 1); l = sqrt(fx * fx + fz * fz);
    if (l < 0.3) return;                                                      /* debout sur le nez : le sol s'en occupe */
    fx /= l; fz /= l; dx = -fz; dz = fx;
    for (tours = 0; tours < 3; tours++) {
      fait = false;
      for (k = 0; k < S.nMur; k++) {
        if (S.Mleger[k] < 0) continue;                                        /* couché à l'instant */
        o = 12 * k; nx = M[o + 5]; nz = M[o + 6];
        cx = S.gx + fx * S.zcg; cz = S.gz + fz * S.zcg;                        /* milieu des essieux */
        d = (cx - M[o]) * nx + (cz - M[o + 1]) * nz;
        if (d > K.rayonChoc || d < -0.3) continue;                             /* trop loin, ou derrière le mur : ce n'est pas notre côté */
        /* les coins passés de l'autre côté du segment : une seule poussée, au point moyen (à plat contre un mur, elle ne pivote pas) */
        e = u = w = qx = 0;
        for (i = 0; i < 4; i++) {
          x = cx + fx * (i < 2 ? K.avant : -K.arriere) + dx * (i & 1 ? K.demi : -K.demi); z = cz + fz * (i < 2 ? K.avant : -K.arriere) + dz * (i & 1 ? K.demi : -K.demi);
          d = (x - M[o]) * nx + (z - M[o + 1]) * nz;
          if (d >= 0 || d < -2.5) continue;
          s = (x - M[o]) * M[o + 2] + (z - M[o + 1]) * M[o + 3];
          if (s < -0.06 || s > M[o + 4] + 0.06) continue;
          e = max(e, -d); u -= d; w -= d * (x - S.gx); qx -= d * (z - S.gz);
        }
        if (u > 0) {
          if (S.Mleger[k] > 0) { if (couche(v, S, k, w / u, qx / u, nx, nz)) continue; }
          if (n++) pince = pince || ax * nx + az * nz < 0; else { ax = nx; az = nz; }
          if (heurte(v, S, K, w / u, qx / u, nx, nz, e, M[o + 7], S.Mtype[k], null)) fait = true;
        }
        /* les bouts entrés dans la voiture : coin de maison, bout de muret, poteau */
        for (i = 0; i < 2; i++) {
          j = M[o + 8 + i];
          x = M[o] + (i ? M[o + 2] * M[o + 4] : 0) - cx; z = M[o + 1] + (i ? M[o + 3] * M[o + 4] : 0) - cz;
          u = x * fx + z * fz; w = x * dx + z * dz;
          if (u > K.avant || u < -K.arriere || w > K.demi || w < -K.demi) continue;
          /* un raccord presque droit entre deux murs n'est pas un coin : on pousse droit devant le mur, jamais en long */
          uni = j >= 0 && nx * M[12 * j + 5] + nz * M[12 * j + 6] > 0.90;
          e = 1e9; qx = nx; qz = nz;
          if (!uni || -(fx * nx + fz * nz) > 0.35) if (K.avant - u < e) { e = K.avant - u; if (!uni) { qx = -fx; qz = -fz; } }
          if (!uni || fx * nx + fz * nz > 0.35) if (K.arriere + u < e) { e = K.arriere + u; if (!uni) { qx = fx; qz = fz; } }
          if (!uni || dx * nx + dz * nz > 0.35) if (K.demi + w < e) { e = K.demi + w; if (!uni) { qx = dx; qz = dz; } }
          if (!uni || -(dx * nx + dz * nz) > 0.35) if (K.demi - w < e) { e = K.demi - w; if (!uni) { qx = -dx; qz = -dz; } }
          if (e > 0.8) continue;
          if (S.Mleger[k] > 0 && couche(v, S, k, x + cx - S.gx, z + cz - S.gz, qx, qz)) break;
          if (n++) pince = pince || ax * qx + az * qz < 0; else { ax = qx; az = qz; }
          if (heurte(v, S, K, x + cx - S.gx, z + cz - S.gz, qx, qz, e, M[o + 7], S.Mtype[k], null)) fait = true;
        }
      }
      if (!fait) break;
    }
    /* prise en coin entre deux glissières qui se rejoignent, chacune la renvoie vers l'autre : ce que les murs viennent de reculer est de l'élan perdu, elle n'avance plus */
    if (pince) {
      x = S.gx - x0; z = S.gz - z0; l = sqrt(x * x + z * z); d = l > 1e-6 ? (S.vx * x + S.vz * z) / l : 0;
      if (d < 0) { d = max(d, -l / H) / l; S.vx -= d * x; S.vz -= d * z; }
    }
  }

  /*
   * Une impulsion au point r (relatif au centre de gravité), normale n (vers la voiture), enfoncement e. Rend vrai si la voiture entrait.
   * b : l'autre voiture, s'il y en a une.
   */
  function heurte(v, S, K, rx, rz, nx, nz, e, mou, type, b) {
    var w = S.wy, vx = S.vx + w * rz, vz = S.vz - w * rx, im = 1 / S.m, rn = rz * nx - rx * nz, k = im + rn * rn / S.Iy, bn = 0, bx = 0, bz = 0, vn, vt, j, f, tx = -nz, tz = nx, rt, kt, r, perte;
    if (b) {
      bx = b.rx; bz = b.rz;
      vx -= b.vx + (b.dvx || 0) + (b.dlacet || 0) * bz; vz -= b.vz + (b.dvz || 0) - (b.dlacet || 0) * bx;
      bn = bz * nx - bx * nz; k += b.im + bn * bn * b.ii;
    }
    vn = vx * nx + vz * nz;
    /* repousse dehors */
    f = min(e, 0.4) * (0.45 - 0.35 * mou) * (b ? im / (im + b.im) : 1);
    S.gx += nx * f; S.gz += nz * f;
    if (vn >= -0.001) return false;
    r = 0.12 / (1 + 0.12 * -vn);                                                /* rebond : 12 % au pas, presque rien à vive allure */
    j = -(1 + r) * vn / k * (1 - 0.9 * mou);
    S.vx += j * nx * im; S.vz += j * nz * im; S.wy += j * rn / S.Iy;
    /* le long du mur */
    rt = rz * tx - rx * tz; kt = im + rt * rt / S.Iy;
    if (b) kt += b.im + (bz * tx - bx * tz) * (bz * tx - bx * tz) * b.ii;
    vt = vx * tx + vz * tz;
    f = borne(-vt / kt, -0.35 * j, 0.35 * j);
    S.vx += f * tx * im; S.vz += f * tz * im; S.wy += f * rt / S.Iy;
    if (b) {
      b.o.dvx = nb(b.o.dvx, 0) - (j * nx + f * tx) * b.im; b.o.dvz = nb(b.o.dvz, 0) - (j * nz + f * tz) * b.im; b.o.dlacet = nb(b.o.dlacet, 0) - (j * bn + f * (bz * tx - bx * tz)) * b.ii;
      b.dvx = b.o.dvx; b.dvz = b.o.dvz; b.dlacet = b.o.dlacet;
    }
    perte = j * im;                                                             /* m/s encaissés */
    S.frotte = min(1, max(S.frotte, min(0.8, abs(vt) / 12) * min(1, 0.3 + perte * 4)));
    if (perte > 0.02) {
      /* secousse de la caisse, bornée */
      var fx = -tourneX(S, 0, 0, 1), fz = -tourneZ(S, 0, 0, 1), al = nx * fx + nz * fz, at = nx * -fz + nz * fx;
      S.wx = borne(S.wx + al * min(perte, 6) * 0.10, -2.2, 2.2); S.wz = borne(S.wz - at * min(perte, 6) * 0.10, -2.2, 2.2);
    }
    if (perte > 0.25) cabosse(v, S, K, rx, rz, perte, type || (b ? 'voiture' : 'mur'));
    return true;
  }

  /*
   * Un objet léger (panneau, poubelle, plot, table…) : sa base casse, il est emporté. La voiture y laisse un peu d'élan : la rupture, et la masse qu'elle entraîne.
   * Touché au pas, il tient un instant, puis plie. Rend vrai s'il est couché ; l'événement dit lequel, et la vitesse qu'il prend, pour le dessiner.
   */
  function couche(v, S, k, rx, rz, nx, nz) {
    var w = S.wy, vx = S.vx + w * rz, vz = S.vz - w * rx, vn = -(vx * nx + vz * nz), kg = S.Mleger[k], id = S.Mobjet[k], p, i;
    if (vn < 0.6) { if (vn > -0.05) S.pousse += H; if (S.pousse < 0.4) return false; }
    S.pousse = 0; vn = max(vn, 0.1);
    p = min(vn * 0.6, vn * 1.3 * kg / (kg + S.m) + 16 * kg / (vn * S.m));                /* un poteau de 22 kg : 350 J pour casser la base */
    S.vx += nx * p; S.vz += nz * p; S.wy += (rz * nx - rx * nz) * p * S.m / S.Iy * 0.5;
    for (i = 0; i < S.nMur; i++) if (S.Mobjet[i] === id) S.Mleger[i] = -1;
    S.couches[S.nCouche] = id; S.nCouche = (S.nCouche + 1) % S.couches.length;
    ev(v, { t: 'renverse', objet: id, sorte: S.Msorte[k], x: S.gx + rx, y: S.gy, z: S.gz + rz, vx: vx * 0.9, vz: vz * 0.9, force: p });
    return true;
  }

  function cabosse(v, S, K, rx, rz, perte, type) {
    var fx = -tourneX(S, 0, 0, 1), fz = -tourneZ(S, 0, 0, 1), u = (rx * fx + rz * fz) / K.avant, w = (rx * -fz + rz * fx) / K.demi, D = v.dommages, q, e;
    /* un seul événement par choc : le même qui grandit, pas une rafale */
    S.choc += perte;
    if (S.tChoc <= 0) { e = { t: 'choc', force: perte, type: type, x: S.gx + rx, y: S.gy, z: S.gz + rz }; S.evChoc = e; ev(v, e); D.chocs++; }
    else if (S.evChoc) S.evChoc.force = max(S.evChoc.force, S.choc);
    S.tChoc = 0.35;
    q = min(0.5, perte * perte / 400 + perte / 90);
    if (abs(u) > abs(w) * 0.8) { if (u > 0) D.av = min(1, D.av + q); else D.ar = min(1, D.ar + q); }
    if (abs(w) > 0.6) { if (w > 0) D.d = min(1, D.d + q); else D.g = min(1, D.g + q); }
    D.total = min(1, (D.av + D.ar + D.g + D.d) / 3);
    /* un vrai choc sur une roue avant fausse un peu la géométrie : le volant tire, sans plus */
    if (S.dommages && perte > 4 && u > 0.2) D.direction = borne(D.direction + (w > 0 ? 1 : -1) * 0.12 * min(4, perte - 4), -0.8, 0.8);
  }

  /* une autre voiture : deux rectangles, l'axe où ils se touchent le moins (axes séparateurs) */
  var AXE = { im: 0, ii: 0, rx: 0, rz: 0, vx: 0, vz: 0, dvx: 0, dvz: 0, dlacet: 0, o: null };
  function mobiles(v, S, K) {
    var k, b, fx = -tourneX(S, 0, 0, 1), fz = -tourneZ(S, 0, 0, 1), l = sqrt(fx * fx + fz * fz) || 1, m, bl, bd;
    fx /= l; fz /= l;
    var dx = -fz, dz = fx, mi = (K.avant - K.arriere) / 2, ax = S.gx + fx * (S.zcg + mi), az = S.gz + fz * (S.zcg + mi), al = (K.avant + K.arriere) / 2, ad = K.demi, e, best, nx, nz, i, ux, uz, p, q, d;
    for (k = 0; k < S.nMob; k++) {
      b = S.mob[k]; if (!b) continue;
      if (abs(nb(b.y, S.gy) - S.gy) > 2.2) continue;
      m = max(150, nb(b.masse, 1100)); bl = nb(b.long, 4) / 2; bd = nb(b.large, 1.7) / 2;
      /* elle avance entre deux relevés */
      l = (S.tour % 4 + 1) * H;
      var bx = b.x + nb(b.vx, 0) * l, bz = b.z + nb(b.vz, 0) * l, c = nb(b.cap, 0) * RAD, gx = sin(c), gz = -cos(c), hx = -gz, hz = gx, ex = ax - bx, ez = az - bz;
      best = 1e9;
      for (i = 0; i < 4; i++) {
        ux = i === 0 ? fx : i === 1 ? dx : i === 2 ? gx : hx; uz = i === 0 ? fz : i === 1 ? dz : i === 2 ? gz : hz;
        p = al * abs(fx * ux + fz * uz) + ad * abs(dx * ux + dz * uz) + bl * abs(gx * ux + gz * uz) + bd * abs(hx * ux + hz * uz);
        d = ex * ux + ez * uz; e = p - abs(d);
        if (e <= 0) { best = -1; break; }
        if (e < best) { best = e; nx = d >= 0 ? ux : -ux; nz = d >= 0 ? uz : -uz; }
      }
      if (best <= 0) continue;
      /* point de contact : moyenne des coins de l'une qui sont dans l'autre */
      p = q = 0; e = 0;
      for (i = 0; i < 4; i++) {
        ux = ax + fx * (i < 2 ? al : -al) + dx * (i & 1 ? ad : -ad) - bx; uz = az + fz * (i < 2 ? al : -al) + dz * (i & 1 ? ad : -ad) - bz;
        if (abs(ux * gx + uz * gz) < bl + 0.02 && abs(ux * hx + uz * hz) < bd + 0.02) { p += ux + bx; q += uz + bz; e++; }
        ux = bx + gx * (i < 2 ? bl : -bl) + hx * (i & 1 ? bd : -bd) - ax; uz = bz + gz * (i < 2 ? bl : -bl) + hz * (i & 1 ? bd : -bd) - az;
        if (abs(ux * fx + uz * fz) < al + 0.02 && abs(ux * dx + uz * dz) < ad + 0.02) { p += ux + ax; q += uz + az; e++; }
      }
      if (e) { p /= e; q /= e; } else { p = (ax + bx) / 2; q = (az + bz) / 2; }
      AXE.im = 1 / m; AXE.ii = 1 / (m * (bl * bl + bd * bd) / 3); AXE.rx = p - bx; AXE.rz = q - bz; AXE.vx = nb(b.vx, 0); AXE.vz = nb(b.vz, 0);
      AXE.dvx = nb(b.dvx, 0); AXE.dvz = nb(b.dvz, 0); AXE.dlacet = nb(b.dlacet, 0); AXE.o = b;
      heurte(v, S, K, p - S.gx, q - S.gz, nx, nz, best, 0.15, 'voiture', AXE);
    }
  }

  /* ================================================================== ce que le jeu lit */

  function publier(v, h) {
    var S = v._s, K = S.K, F = S.F, i, w, a, b, c, q = v.q, qx = S.qx, qy = S.qy, qz = S.qz, qw = S.qw, gx = S.gx, gy = S.gy, gz = S.gz;
    /* entre deux sous-pas, on prolonge le mouvement : à 60 images/s irrégulières, la route défile sans saccade */
    if (h > 0) { S.gx += S.vx * h; S.gy += S.vy * h; S.gz += S.vz * h; tourner(S, h); }
    q.x = S.qx; q.y = S.qy; q.z = S.qz; q.w = S.qw;
    v.x = S.gx - tourneX(S, 0, S.h, S.zcg); v.y = S.gy - tourneY(S, 0, S.h, S.zcg); v.z = S.gz - tourneZ(S, 0, S.h, S.zcg);
    v.w.x = S.wx; v.w.y = S.wy; v.w.z = S.wz;
    /* vitesse du milieu des essieux (celle que l'on donne au repère du modèle) */
    a = S.wy * -S.zcg + S.wz * S.h; b = -S.wz * 0 + S.wx * S.zcg; c = -S.wx * S.h;
    v.v.x = S.vx + tourneX(S, a, b, c); v.v.y = S.vy + tourneY(S, a, b, c); v.v.z = S.vz + tourneZ(S, a, b, c);
    a = tourneX(S, 0, 0, 1); b = tourneY(S, 0, 0, 1); c = tourneZ(S, 0, 0, 1);
    v.vitesse = -(S.vx * a + S.vy * b + S.vz * c);
    v.tangage = asin(borne(-b, -1, 1)) * DEG;
    w = atan2(-a, c) * DEG; v.cap = w < 0 ? w + 360 : w;
    v.roulis = atan2(-tourneY(S, 1, 0, 0), tourneY(S, 0, 1, 0)) * DEG;
    v.regime = v.moteur || S.wm[0] > 1 ? max(S.wm[0], S.wm[1] * (K.elec ? 1 : 0)) * TR : 0;
    v.rapport = S.rapport; v.embraye = S.embr; v.gaz = S.gazEff || 0; v.freins = S.o.freins * nb(v.effets.freins, 1); v.freinMain = S.o.freinMain * nb(v.effets.freinMain, 1);
    v.volant = S.volant; v.alat = S.alat; v.along = S.along;
    c = S.vx * tourneX(S, 1, 0, 0) + S.vy * tourneY(S, 1, 0, 0) + S.vz * tourneZ(S, 1, 0, 0);
    v.derive = atan2(c, max(1, abs(v.vitesse))) * DEG * lisse(0.6, 2.5, sqrt(c * c + v.vitesse * v.vitesse));
    v.effort = borne((S.Fy[0] * (1 - S.glisse[0]) + S.Fy[1] * (1 - S.glisse[1])) / (K.muMoy * (K.N0[0] + K.N0[1])), -1, 1);           /* ce que le volant renvoie dans les mains */
    v.frotte = S.frotte; v.enLair = S.air; v.aides.abs = S.tAbs > 0; v.aides.asr = S.tAsr > 0; v.aides.esp = S.tEsp > 0;
    for (i = 0; i < 4; i++) {
      w = v.roues[i]; a = R_(K, S, i);
      w.contact = !!S.touche[i]; w.charge = S.N[i]; w.tasse = S.t[i]; w.vrot = S.om[i]; w.braquage = S.delta[i]; w.kappa = S.sx[i] * F.pneu.kappa0; w.alpha = atan(S.sy[i] * K.ta0[i]); w.glisse = S.glisse[i];
      w.type = S.sol[i].type; w.temp = S.tf[i];
      w.x = S.gx + tourneX(S, K.x[i], a, K.z[i] - S.zcg); w.y = S.gy + tourneY(S, K.x[i], a, K.z[i] - S.zcg); w.z = S.gz + tourneZ(S, K.x[i], a, K.z[i] - S.zcg);
      if (w.rot > 1e4) w.rot -= 1e4 - 1e4 % (2 * PI); else if (w.rot < -1e4) w.rot += 1e4 - 1e4 % (2 * PI);
    }
    S.gx = gx; S.gy = gy; S.gz = gz; S.qx = qx; S.qy = qy; S.qz = qz; S.qw = qw;
  }
  function R_(K, S, i) { return K.R - S.h + S.t[i]; }

  /* ================================================================== les aides : des ordres du joueur aux ordres de la voiture */

  var PART = { assiste: 0.85, normal: 1.1, realiste: 1.4 };           /* part de l'adhérence que « direction » à fond peut demander (§ 5.4) */
  var CHASSE = { assiste: 0.85, normal: 0.70, realiste: 0.55 };         /* contre-braquage naturel : les roues avant suivent la route quand l'arrière part */

  function braquageMax(v, niveau) {
    var S = v._s, a = (PART[niveau] || PART.assiste) * S.adh * G, w = v.vitesse;
    if (w < 0) return S.K.lock * (1 - 0.45 * min(1, -w / 9));
    return min(S.K.lock, S.K.L * a / max(1, w * w) + 0.3 * RAD * a / G + sousvirage(S, a));
  }
  /* ce que les pneus avant demandent de plus que les pneus arrière près de la limite : sans cela, une voiture sous-vireuse n'irait jamais au bout */
  function sousvirage(S, a) {
    var K = S.K, x = borne(a / (S.adh * G), 0, 0.97), s = tan(asin(x) / CX) / BX;
    return max(0, atan(s * K.ta0[0]) - atan(s * K.ta0[2])) * 0.8;
  }

  function aider(v, j, m, r, o) {
    var S = v._s, A = v._a, K = S.K, F = S.F, V = v.vitesse, av = abs(V), dt = S.temps - A.t, i;
    j = j || VIDE; m = m || VIDE; r = r || VIDE; o = o || A.o;
    A.t = S.temps; if (!(dt >= 0 && dt < 0.5)) dt = 0;
    var niveau = r.niveau === 'realiste' ? 'realiste' : r.niveau === 'normal' ? 'normal' : 'assiste', assiste = niveau === 'assiste', reel = niveau === 'realiste';
    var P = r.parcours || null, auto = r.boite !== 'manuelle' || assiste, dir = borne(nb(j.direction, 0), -1, 1), jg = part(j.gaz), jf = part(j.freins), jm = part(j.freinMain), adh = S.adh, D = r.devant || null, ad = r.aides || VIDE, info = v.aides;
    var gaz, freins, s = null, q = 0, vc = 1e3, a, b, c, d, e;

    info.urgence = false; info.ralentit = false; info.guide = 0; info.conseil = 0; info.assiste = assiste;

    /* ---- marche avant, marche arrière : à l'arrêt, on lâche le frein, on le reprend, et au bout d'une demi-seconde elle recule */
    if (auto) {
      if (jf < 0.1) A.neuf = av < 0.6;
      if (j.arriere === true && av < 1.2) A.marche = -1;
      if (A.marche > 0) {
        if (r.arriereAuto !== false && av < 0.5 && jf > 0.3 && jg < 0.1 && A.neuf) { A.tFrein += dt; if (A.tFrein >= 0.5) { A.marche = -1; A.tFrein = 0; A.neuf = false; } } else A.tFrein = 0;
        gaz = jg; freins = jf;
      } else {
        if (jg > 0.08 && V > -0.5 && j.arriere !== true) { A.marche = 1; A.neuf = false; }
        if (j.arriere === true) { gaz = jg; freins = jf; } else { gaz = A.marche < 0 ? jf * 0.6 : jg; freins = A.marche < 0 ? jg : jf; }
        if (V > 0.6 && A.marche < 0) { freins = max(freins, 0.5); gaz = 0; }
        /* « Je ne fais que tourner » : il n'a pas de pédale pour repartir en avant. Le frein lâché, elle s'arrête et repart d'elle-même */
        if (r.autoGaz && A.marche < 0 && jf < 0.1 && j.arriere !== true) { freins = max(freins, 0.5); A.tFrein += dt; if (A.tFrein > 0.4 && av < 0.6) { A.marche = 1; A.tFrein = 0; A.neuf = false; } } else if (A.marche < 0) A.tFrein = 0;
        if (V < -7) gaz = 0;                                               /* 25 km/h en marche arrière, c'est déjà beaucoup */
      }
      if (assiste && A.marche < 0 && V < -3.5) gaz *= borne((5 + V) / 1.5, 0, 1);
    } else { A.marche = S.rapport < 0 ? -1 : 1; gaz = jg; freins = jf; }
    info.marche = A.marche;

    /* ---- où est-on sur le parcours ? */
    if (P !== A.P) { if (A.P) { A.k = P && P.depuis >= 0 ? { vers: P.depuis } : {}; A.q = -1; } A.P = P; }             /* un autre parcours : tout est à retrouver */
    if (P && P.proche) {
      s = P.proche(v.x, v.z, v.y, A.s, A.k);
      if (s && abs(nb(s.d, 0)) < 18) { q = A.q = nb(s.q, 0); A.d = nb(s.d, 0); } else s = null;
    }

    /* ---- le volant : sa course utile dépend de la vitesse et de l'adhérence, et s'ouvre quand l'arrière part */
    var lim = braquageMax(v, niveau), cote = K.lock, glis = 0, delta;
    if (V > 3) {
      a = abs(S.alphaAr); b = atan(K.ta0[2]);
      glis = lisse(1.1 * b, 1.1 * b + 0.12, a);
    }
    delta = dir * (lim + glis * 9 * RAD) + CHASSE[niveau] * glis * S.betaAv;

    /* ---- le guide de voie : il lit la courbe juste devant, d'une main légère */
    A.vire = 1e3; e = r.guide === undefined ? (assiste ? 1 : 0) : part(r.guide);
    if (e > 0 && s && A.marche > 0 && V > 1.5 && jm < 0.1) {
      a = regard(P, q, v, S, A, K, r, A.d);
      /* Le geste du joueur s'ajoute toujours au travail du guide, il n'est jamais annulé. On sépare ce que la courbe demande (A.courbe) du reste du geste :
         - tant qu'il braque dans le sens de la courbe sans en faire trop, le guide complète ce qui manque, aux quatre cinquièmes : la voiture suit sa voie, en se
           décalant un peu vers l'extérieur si l'on ne tourne pas du tout ;
         - ce qu'il fait de plus, ou à l'opposé, passe en entier dans les roues : la voiture part de ce côté tout de suite. Le guide la rappelle comme un ressort vers le milieu de
           la voie : une petite inclinaison la décale un peu, une plus grande davantage, sans marche ni zone morte ;
         - à mesure que ce geste grandit (d'un dixième aux trois quarts de la course), le ressort s'efface en continu, sans palier : le joueur a la main entière, pour doubler
           ou tourner. Tant qu'il s'efface, ce qui reste ralentit seulement l'approche du bord de la chaussée (A.retient). */
      d = (r.guideFort ? 1 : 0.35) * max(lim, 3 * RAD) * e * (1 - glis);
      b = A.courbe > 0 ? borne(delta, 0, A.courbe) : borne(delta, A.courbe, 0);
      i = abs(delta - b) / (lim || 1);
      c = borne((r.guideFort ? 1 : 0.8) * (A.courbe - b), -d, d) + borne(a - A.courbe, -d, d);
      if (r.guideFort) c = borne(c - 0.6 * (delta - b) * (1 - lisse(0.5, 0.9, i)), -d, d); else c = (c + borne(A.retient, -lim, lim)) * (1 - lisse(0.10, 0.75, i));
      delta += c; info.guide = c / (lim || 1);
      if (abs(delta) > lim && glis < 0.01 && abs(delta) > abs(dir) * lim) delta = delta > 0 ? max(lim, dir * lim) : min(-lim, dir * lim);
    }

    /* ---- la bonne vitesse avant un virage */
    var gazAuto = r.autoGaz && A.marche > 0, doux = s && (assiste || gazAuto) ? nb(P.doux, 0) : 0;
    /* des freins fatigués : on ralentit de plus loin, et « Je ne fais que tourner » s'aide du frein à main */
    var fr = nb(v.effets.freins, 1), las = fr < 0.6 ? borne(0.7 * (K.decelMax * fr + G * min(0, S.pente)), 0.7, 3.5) : 3.5;
    if (s && P.conseil) {
      /* chargement fragile : la voiture qui tient ses pédales roule comme avec des œufs ; si le joueur a les siennes, elle ne fait que la moitié du chemin */
      vc = nb(doux ? P.conseil(q, 1, gazAuto ? doux : 1.45 * doux, min(las, gazAuto ? 2.2 : 2.8), assiste) : P.conseil(q, adh, assiste ? 0.60 : 0.85, las, assiste), 1e3); info.conseil = vc;
      if (assiste && r.limite && P.limite) vc = min(vc, nb(P.limite(q), 1e3) + 0.3);
      if (assiste) vc = min(vc, max(3.5, A.vire));                          /* encore de travers à la sortie d'une épingle : on ne relance pas vers le trottoir d'en face */
      if (P.mur) vc = min(vc, sqrt(2 * 2.2 * max(0, P.long - 7 - q)));     /* rue fermée au bout : elle s'arrête devant la barrière */
    }
    if (assiste && A.marche > 0) {
      if (!s) vc = min(vc, abs(dir) > 0.8 ? sqrt(adh * G * 0.85 * K.L / max(0.02, abs(tan(borne(delta, -K.lock, K.lock))))) * 1.25 : 1e3);
      /* sorti de la chaussée : on lève le pied, on revient, on repart */
      if (!v.surRoute && av > 9) vc = min(vc, 9);
    }

    /* ---- quelqu'un devant */
    var but = 1e3, danger = A.tDanger; A.tDanger = max(0, danger - 0.5 * dt);
    if (D && D.genre === 'virage') { if (assiste || gazAuto) but = max(3, nb(D.vitesse, 1e3)); } else if (D && A.marche > 0 && nb(D.distance, 1e9) < 250) {
      a = max(0, nb(D.vitesse, 0)); d = max(0, D.distance);
      var personne = D.personne === true || D.genre === 'pieton' || D.genre === 'cycliste' || D.genre === 'personne';
      c = V > a ? (V - a) * (V - a) / (2 * max(0.3, d - (personne ? 2.5 : 1.2))) : 0;                 /* décélération nécessaire */
      if (d < (personne ? 2.5 : 1.0) && V > 0.2 && V > a) c = 20;
      /* une tôle que l'on ne ferait que frôler, dans une rue juste : tant qu'un coup de volant suffit, c'est au conducteur. Et la trajectoire qui balaie la voiture d'en face, le temps
         d'une image ou deux, n'est pas un danger. Ce dixième de seconde de doute ne se paie qu'une fois : le danger reconnu, on s'en souvient une seconde ; et au pas, on s'arrête tout de suite */
      if (!personne) { e = d / max(V - a, 1); if (nb(D.bord, 9) < min(0.4, 2.5 * e * e)) c = 0; if (c > 0.6 * adh * G) A.tDanger = min(0.6, danger + dt); if (A.tDanger < 0.1 && V > 3) c = 0; }
      if (personne) { if (c > 0.5 * adh * G) A.secours = 0.4; }
      else if (niveau === 'normal') { if (c > 0.78 * adh * G) A.secours = 0.3; }
      if (assiste || gazAuto) { e = d - 2.5 - 0.5 * a - 0.5 * V; but = e > 0 ? sqrt(a * a + 2 * 2.6 * e) : a * borne(d / 4, 0, 1); }
      if (assiste && c > 0.6 * adh * G) A.secours = 0.25;
    }

    if (gazAuto) {
      /* « Je ne fais que tourner » : la voiture tient la vitesse conseillée, et s'arrête au bout */
      a = min(vc, but);
      if (s && P.limite && r.limite !== false) a = min(a, nb(P.limite(q), 1e3));
      if (!s) a = min(a, 14 * (1 - 0.45 * abs(dir)));
      if (r.vitesse) a = min(a, r.vitesse);
      if (s && P.long && !P.boucle) a = min(a, sqrt(2 * 1.8 * max(0, P.long - 3 - q)));
      allure(v, S, K, F, a, doux ? 1.8 : 2.4, 5);
      if (jf > 0.05) { gaz = 0; freins = jf; } else { gaz = max(PED.gaz, 0); freins = PED.freins; if (r.eco && a > 4) gaz = min(gaz, borne((0.85 * a - V) / 3, 0, 0.35)); }
      /* le nez contre un mur, surtout en descente, un filet de gaz ne dirait rien : comme un pied, elle appuie de plus en plus, et la partie voit qu'elle est coincée */
      A.bute = gaz > 0 && a > 1 && av < 0.2 ? A.bute + dt : 0; if (A.bute > 1) gaz = max(gaz, min(0.6, gaz + 0.4 * (A.bute - 1)));
      if (fr < 0.6 && V > a + 0.4) jm = max(jm, borne(0.10 + 0.09 * (V - a), 0, 0.45) * (1 - fr));
      info.ralentit = PED.freins > 0.02;
    } else if (assiste && A.marche > 0) {
      a = min(vc, but);
      if (V > a - 1.2) {
        allure(v, S, K, F, a, 2.4, 5.5);
        if (gaz > PED.gaz) gaz = PED.gaz;
        /* le pied du joueur n'est corrigé que s'il le faut vraiment */
        if (V > a + 0.15 && PED.freins > freins) { freins = PED.freins; gaz = 0; info.ralentit = true; }
      }
    }

    if (A.secours > 0) {
      A.secours -= dt; info.urgence = true; gaz = 0; freins = 1;
      if (!A.enSecours) ev(v, { t: 'secours' });
      A.enSecours = true;
      if (av < 0.3) freins = 0.6;
    } else A.enSecours = false;

    /* ---- à l'arrêt, elle se tient toute seule ; en « Réaliste », seulement jusqu'au premier coup de gaz ou de frein : au départ d'une côte, elle attend son conducteur */
    if (jg > 0.05 || jf > 0.05 || jm > 0.1) A.pris = true;
    if ((!reel || !A.pris) && gaz < 0.03 && freins < 0.35 && av < 0.35) freins = 0.35;
    /* départ en côte : hors « Réaliste », le frein ne lâche que lorsque le moteur pousse plus fort que la pente ne tire */
    a = V * A.marche; b = S.pente * A.marche;
    if (!reel && freins < 0.35 && a < 0.15 && a > -1.5 && b > 0.01 && (S.Ti[0] + S.Ti[1] + S.Ti[2] + S.Ti[3]) / K.R * A.marche < S.m * G * (b + 0.01)) freins = 0.35;
    /* ---- frein à main : en assisté, il pivote sans arracher */
    if (assiste) jm *= 0.75;

    o.direction = borne(delta / K.lock, -1, 1);
    o.gaz = borne(gaz, 0, 1); o.freins = borne(freins, 0, 1); o.freinMain = jm;
    o.monter = !auto && !!j.monter; o.descendre = !auto && !!j.descendre; o.arriere = auto ? A.marche < 0 : !!j.arriere;
    o.boite = auto ? 'auto' : 'manuelle';
    o.calage = reel && !auto && !!r.embrayage; o.embrayage = o.calage ? part(j.embrayage) : 0;
    o.abs = assiste || F.abs && ad.abs !== false; o.asr = assiste || F.asr && ad.asr !== false; o.esp = (assiste || F.esp && ad.esp !== false) && jm < 0.1;
    /* moteur calé ou coupé : le premier appui sur l'accélérateur (ou sur l'embrayage) le relance */
    if (!v.moteur && S.cale && v.carburant > 0 && (o.calage ? o.embrayage > 0.8 : jg > 0.05)) { S.cale = 0; demarrer(v, true); }
    return o;
  }

  /*
   * Braquage qui tiendrait le milieu de la voie : la courbe de la route juste devant, plus de quoi effacer en douceur l'écart et le travers
   * (comme un ressort bien amorti, à une fréquence que la main ne remarque pas).
   */
  function regard(P, q, v, S, A, K, r, d) {
    var V = max(4.5, v.vitesse), u = borne(q + V * 0.22 + 0.6, 0, P.long || 1e9), p = P.lire(u, A.s2), w, e, x, l, c = v.cap * RAD + v.derive * RAD, om = r.croise ? 2.1 : 1.55, biais = 0, kv, i, r_d = nb(r.decale, 0);
    w = P.voie ? P.voie(borne(q, 0, P.long || 1e9), 0) : null;
    if (w) { w = nb(w.d, 0); x = P.voie(u, 0); biais = nb(x.biais, 0); kv = x.courbure; } else { l = nb(p.lg, 3) + nb(p.ld, 3); w = l < 4.6 ? (nb(p.ld, 3) - nb(p.lg, 3)) / 2 : nb(p.ld, 3) / 2; }
    e = borne(d - w - r_d, -2.5, 2.5);
    /* la voie a sa propre courbe : elle contourne les rétrécissements, elle coupe les carrefours */
    if (kv - kv === 0) x = kv; else { x = nb(p.courbure, 0); x /= max(0.3, 1 - x * (d - e)); }
    l = sqrt(p.tx * p.tx + p.tz * p.tz) || 1;
    l = asin(borne((sin(c) * -p.tz - cos(c) * p.tx) / l, -1, 1)) - atan(biais) + x * (V * 0.22 + 0.6);    /* travers par rapport à la voie, ici */
    x = borne(x, -0.3, 0.3); A.courbe = atan(K.L * x) + borne(x * V * V / G, -1, 1) * (0.3 * RAD + sousvirage(S, 0.6 * S.adh * G));
    /* tout près du bord de la chaussée (muret, voie d'en face), le ressort se raffermit */
    i = max(0.25, nb(p.ld, 3) - w - r_d - K.demi - 0.15); i = e > 0 ? i : -max(0.25, nb(p.lg, 3) + w + r_d - K.demi - 0.15); if (abs(e) > 0.7 * abs(i)) e += 0.8 * (e - 0.7 * i);
    /* la voiture file de travers vers le bord : on ralentit cette approche, d'autant plus qu'il est proche. Elle peut l'atteindre, mais doucement */
    kv = V * sin(l); c = (kv > 0 ? nb(p.ld, 3) - d : nb(p.lg, 3) + d) - K.demi - 0.1;
    A.vire = sqrt(0.6 * S.adh * G / (max(0.001, kv > 0 ? -x : x) + sin(l) * sin(l) / (2 * max(0.25, c))));       /* l'allure à laquelle ce travers s'efface avant le bord */
    kv = kv > 0 ? max(0, kv - 0.35 - 1.1 * max(0, c)) : min(0, kv + 0.35 + 1.1 * max(0, c));
    A.retient = -(K.L + 0.3 * RAD / G * V * V) * 4 * kv / (V * V);
    x -= (om * om * e + 1.8 * om * V * sin(l)) / (V * V);
    x = borne(x, -0.3, 0.3);
    return atan(K.L * x) + borne(x * V * V / G, -1, 1) * (0.3 * RAD + sousvirage(S, 0.6 * S.adh * G));
  }

  /* pédales qui mènent à une vitesse : ce que demandent la pente et l'air, plus ce qu'il manque */
  var PED = { gaz: 0, freins: 0 };
  /* au-dessus de la vitesse voulue : tout de suite les 3 m/s² que « conseil » suppose, puis ce qu'il faut pour rattraper le retard */
  function allure(v, S, K, F, but, amax, fmax) {
    var V = v.vitesse, e = but - V, a = borne(e > 0 ? 0.8 * e : 1.6 * e - 3.1 * lisse(0, -0.8, e), -fmax, amax), Gt = abs(demul(S, S.rapport > 0 ? S.rapport : 1)), tr = max(F.moteur.ralenti * 1.5, V / K.R * Gt * TR), f, fm;
    if (but < 0.3) a = min(a, -1.5);
    f = S.m * (a + G * S.pente) + 0.5 * RHO * F.scx * V * abs(V) + 0.013 * S.m * G;
    fm = coupleMax(F, min(tr, F.moteur.maxi)) * Gt * F.rendement / K.R;
    PED.gaz = f > 0 ? borne(f / fm, 0, 1) : 0;
    /* le frein moteur aide déjà : on ne demande aux plaquettes que le reste */
    f = -f - (K.elec ? 0.10 * S.m * G * lisse(1, 3, V) : F.moteur.frein * (0.3 + 0.7 * tr / F.moteur.maxi) * Gt / K.R * lisse(1, 4, V));
    PED.freins = f > 0 && e < 0.1 ? borne(f / S.m / K.decelMax, 0, 1) : 0;
    return PED;
  }

  GG.sim.conduite = {
    VOITURES: VOITURES, creer: creer, pas: pas, aider: aider, replacer: replacer, demarrer: demarrer, braquageMax: braquageMax, preparer: preparer,
    coupleMax: function (id, tr) { return coupleMax(VOITURES[id], tr); }, SOUS_PAS: H, EAU: EAU
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.conduite;
})(typeof self !== 'undefined' ? self : globalThis);
