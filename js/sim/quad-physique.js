/*
 * GGgames — Crampons (quads et buggys) : la conduite (pur calcul, sans DOM ni WebGL, testé dans Node). Cahier : docs/JEU-QUAD.md, § 5.
 *
 *   GG.sim.quadPhysique.VEHICULES[id]                  fiche : cotes, masses, moteur, boîte, suspension, pneus, freins (§ 5.2)
 *   GG.sim.quadPhysique.preparer(id, {pression, charge, passager}) → constantes déduites de la fiche
 *   v = GG.sim.quadPhysique.creer(id, sol, {x, z, cap, vitesse, pression:'normale'|'basse', charge (kg), passager:bool, detail:'leger'})
 *                                                      'leger' : un véhicule lointain ou celui d'un autre joueur, trois fois moins de calcul. Rien n'est tiré au
 *                                                      hasard : une graine serait sans effet
 *   GG.sim.quadPhysique.aider(v, joueur, reglages, dt, ordres) → ordres        une fois par image, avant pas()
 *   GG.sim.quadPhysique.pas(v, ordres, dt)             avance de dt secondes (0 à 0,1), par sous-pas fixes de 1/240 s ; ordres absent : le véhicule est
 *                                                      laissé seul, frein de parking serré dès l'arrêt
 *   GG.sim.quadPhysique.replacer(v, {x, z, cap, vitesse})  posé sur ses roues, sans à-coup ;  .redresser(v)  la même chose, là où il est
 *   GG.sim.quadPhysique.accrocher(v, {x, y, z} | {vehicule:w}) → bool ;  .decrocher(v)      le treuil (le câble tire aussi l'autre véhicule) ; faux si
 *                                                      le véhicule n'en a pas, ou si l'ancre est à plus de 15 m
 *   GG.sim.quadPhysique.energie(v) → J                 mécanique : mouvement, hauteur, ressorts et pneus ; pour les essais
 *
 *   joueur = {direction −1..1 (+ = droite), gaz 0..1, freins 0..1, arriere:bool, mode:'2rm'|'4rm'|'bloque', blocageAr:bool, gamme:'H'|'L', treuil −1|0|1,
 *             penche:{avant −1..1, cote −1..1}, debout:bool, monter, descendre (rapports du quad sport)}
 *   ordres = la même forme, après les aides ; et parking:bool, neutre:bool, boite:'auto'|'manuelle'
 *   reglages = {niveau:'assiste'|'normal'|'realiste', boite:'auto'|'manuelle'}
 *
 * L'état lisible (v.x, v.q, v.roues[i], v.moteur…) est décrit au § 5 du cahier, événements compris. Angles en degrés pour cap, tangage et roulis, en
 * radians ailleurs. S'y ajoutent :
 *   v.conseil   le réglage qui aiderait, là, maintenant (§ 5.4) ; null le plus souvent
 *   v.allure    m/s : sur une piste, l'allure qui passe les prochains virages (40 : rien devant, 0 : hors piste) ; en assisté seulement
 *   v.effort    −1..1 : ce que le guidon renvoie dans les mains          v.racle    0..1 : le ventre ou l'arceau frotte
 *
 * Repère : x est, y haut, z sud ; nez du véhicule vers −z, droite vers +x. cap 0 = nord, 90 = est. Tangage > 0 : nez en l'air ; roulis > 0 : penché à droite.
 *
 * Principe
 * --------
 * Un seul système articulé : la caisse (six degrés de liberté), une course par roue (une seule pour les deux roues d'un pont rigide) et le pilote, masse
 * mobile suspendue à ses jambes. À chaque sous-pas on écrit les équations exactes de l'ensemble, on élimine les courses (complément de Schur) et l'on
 * résout les six qui restent par Cholesky. Amortisseurs, butées, freins et embrayage sont traités de façon implicite : rien ne vibre.
 *
 * Le pneu enveloppe. Trois tranches coupent le sol sous chaque roue ; le profil y est relevé en des points qui restent fixes au sol pendant que la roue
 * avance (sinon l'appui tremblerait), puis l'écrasement de la gomme est intégré exactement le long de ce profil, vu du moyeu. Il en sort une force et sa
 * direction : sur le plat elle porte, contre une marche elle retient, sur l'arête la traction devient verticale et la roue grimpe. Aucun cas
 * particulier. Un flanc qui bute contre un rocher est cherché de la même façon, en travers.
 *
 * L'adhérence passe par une déformation gardée en mémoire (la gomme se tord, la terre se cisaille) : en roulant elle suit le glissement avec quelques
 * décimètres de retard, à l'arrêt c'est un ressort qui retient le véhicule en pente. Sur sol meuble s'y ajoutent l'enfoncement (Bekker), la traction par
 * cisaillement (Janosi et Hanamoto) et l'ornière, que l'on creuse vraiment dans le sol.
 *
 * Roues, arbres, différentiels, freins, embrayage et moteur tournent ensemble : un petit système à contraintes exactes, bornées par ce que chaque organe
 * sait tenir. C'est de là que vient tout le tout-terrain : la roue en l'air qui emporte un différentiel ouvert, le pont bloqué qui passe.
 *
 * La physique ne triche pas : les aides du joueur sont toutes dans aider(), qui ne fait que transformer des ordres.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  if (!GG.sim.quadSol && typeof require === 'function' && typeof module !== 'undefined') { try { require('./quad-sol.js'); } catch (e) { /* le jeu l'a déjà chargé */ } }

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, G = 9.81, RHO = 1.2, EAU = 1000;
  var TR = 60 / (2 * PI);                                                /* rad/s → tr/min */
  var TASSE = 0.125;                                                    /* un sol tassé à fond a déjà cédé d'autant (m) : voir creuser() dans quad-sol.js */
  var sin = Math.sin, cos = Math.cos, tan = Math.tan, atan = Math.atan, atan2 = Math.atan2, asin = Math.asin, acos = Math.acos, exp = Math.exp, log = Math.log;
  var abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min, floor = Math.floor, pow = Math.pow;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }          /* nombre fini, sinon défaut */
  function vers(v, but, p) { return v < but ? min(but, v + p) : max(but, v - p); }
  function part(v) { return typeof v === 'number' && v > 0 ? (v < 1 ? v : 1) : v === true ? 1 : 0; }
  function f64(n) { return new Float64Array(n); }

  /* ================================================================== 1. les véhicules */

  /*
   * Lecture d'une fiche (mètres, kilogrammes ; [avant, arrière] quand il y a deux valeurs)
   *   masse, pilote       à vide, tous pleins faits ; conducteur équipé
   *   essieux, voies      z des essieux ; x des roues (demi-voies)
   *   rayon, largeur, jante (diamètre), axe    pneu libre ; axe : hauteur du moyeu au repos ; ecrase : ce que la gomme et ses crampons cèdent au repos
   *   roue                masse non suspendue d'une roue, inertie de rotation (kg·m²)
   *   gabarit, garde      hors tout ; garde au sol
   *   debattement         [compression, détente] de chaque train
   *   suspension          type ; f fréquences propres en charge (Hz) ; zc, zd amortissement en compression et en détente ; antiroulis (N/m) ;
   *                       pente : inclinaison de la course (degrés, > 0 : la roue recule en montant)
   *   inertie             caisse seule, sans les roues ni le pilote [tangage, lacet, roulis] (kg·m²)
   *   moteur              couple à pleins gaz [[tr/min, N·m]…], ralenti, maxi (limiteur), inertie, frein (N·m, gaz fermés, au régime maxi), reponse (s)
   *   boite               genre 'variateur' : cvt [court, long], pont, gammeL (démultiplication de la courte), regime [gaz fermés, plein gaz] ;
   *                       genre 'rapports' : rapports, pont ; arriere : démultiplication ; rendement ; embraye [début, prise] (tr/min)
   *   motrices            '2' ou '4' ; pontAr 'rigide' | 'bloquable' ; blocageAv : le train avant se bloque
   *   frein               couple par roue, commande à fond (N·m)
   *   braquage            degrés, en butée
   *   eau                 {prise: hauteur de la prise d'air, volume: de la coque (m³), haut}
   *   treuil              {y, z: sortie du câble, force (N), cable (m)}
   */
  var VEHICULES = {

    /* ------------------------------------------------ quad utilitaire : le mulet, lourd, long débattement, tout-terrain complet */
    sanglier: {
      nom: 'Sanglier 700', type: 'Quad utilitaire 4×4', genre: 'quad', masse: 350, pilote: 78,
      essieux: [-0.650, 0.650], voies: [0.475, 0.465], rayon: [0.330, 0.330], largeur: [0.205, 0.255], jante: 0.305, axe: [0.318, 0.318], ecrase: [0.0150, 0.0155],
      roue: { masse: [13, 15], inertie: [0.62, 0.76] },
      gabarit: { l: 2.12, L: 1.20, h: 1.22 }, garde: 0.29, debattement: { av: [0.14, 0.10], ar: [0.15, 0.10] },
      suspension: { av: 'triangles', ar: 'triangles', f: [1.62, 1.72], zc: [0.30, 0.30], zd: [0.56, 0.54], antiroulis: [0, 5200], pente: [4, 3] },
      inertie: [54, 58, 19], cg: { y: 0.50, z: 0.02 },
      moteur: {
        nom: 'monocylindre 695 cm³', puissance: 35, couple: [[1000, 26], [1500, 38], [2500, 48], [3500, 55], [4500, 58], [5500, 57], [6500, 52], [7000, 47], [7400, 36]],
        ralenti: 1450, maxi: 7050, inertie: 0.034, frein: 13, reponse: 0.10
      },
      boite: { genre: 'variateur', cvt: [3.10, 0.72], pont: 10.95, gammeL: 2.33, arriere: 1.55, regime: [2700, 6350], embraye: [1750, 3300], rendement: 0.80 },
      motrices: '4', pontAr: 'rigide', blocageAv: true, vmax: 105, vmaxL: 45,
      frein: [330, 280], braquage: 36, chasse: 5, scx: 0.80,
      assise: { x: 0, y: 0.90, z: 0.20 }, poignees: { x: 0.36, y: 1.16, z: -0.22 }, pieds: { x: 0.38, y: 0.40, z: 0.02 },
      eau: { prise: 0.98, volume: 0.105, haut: 0.92 }, treuil: { y: 0.46, z: -0.98, force: 11000, cable: 15 }
    },

    /* ------------------------------------------------ petit quad : léger, court, facile ; deux roues motrices et un pont rigide */
    grillon: {
      nom: 'Grillon 300', type: 'Petit quad facile', genre: 'quad', masse: 200, pilote: 78,
      essieux: [-0.570, 0.570], voies: [0.400, 0.390], rayon: [0.280, 0.278], largeur: [0.180, 0.250], jante: 0.254, axe: [0.270, 0.270], ecrase: [0.0125, 0.0135],
      roue: { masse: [7.5, 9.5], inertie: [0.27, 0.36], pont: 13 },
      gabarit: { l: 1.78, L: 1.02, h: 1.10 }, garde: 0.21, debattement: { av: [0.09, 0.06], ar: [0.10, 0.06] },
      suspension: { av: 'triangles', ar: 'pont', f: [1.90, 1.95], zc: [0.28, 0.28], zd: [0.54, 0.54], antiroulis: [0, 0], pente: [4, 8], bras: 0.46 },
      inertie: [19, 21, 7.5], cg: { y: 0.43, z: 0.02 },
      moteur: {
        nom: 'monocylindre 270 cm³', puissance: 16, couple: [[1000, 11], [1700, 16], [3000, 20.5], [4500, 23.5], [5500, 24], [6500, 23], [7000, 21.8], [7600, 18]],
        ralenti: 1600, maxi: 7300, inertie: 0.015, frein: 6, reponse: 0.10
      },
      boite: { genre: 'variateur', cvt: [3.00, 0.80], pont: 14.1, gammeL: 1, arriere: 1.35, regime: [2900, 6500], embraye: [2000, 3500], rendement: 0.78 },
      motrices: '2', pontAr: 'rigide', blocageAv: false, vmax: 65, vmaxL: 0,
      frein: [165, 150], braquage: 38, chasse: 4, scx: 0.70,
      assise: { x: 0, y: 0.80, z: 0.18 }, poignees: { x: 0.34, y: 1.03, z: -0.20 }, pieds: { x: 0.34, y: 0.33, z: 0.02 },
      eau: { prise: 0.80, volume: 0.060, haut: 0.80 }, treuil: null
    },

    /* ------------------------------------------------ quad sport : cinq rapports, pont rigide, il se place au poids et aux gaz */
    sauterelle: {
      nom: 'Sauterelle 450', type: 'Quad sport', genre: 'quad', masse: 178, pilote: 78,
      essieux: [-0.635, 0.635], voies: [0.510, 0.470], rayon: [0.267, 0.254], largeur: [0.180, 0.260], jante: 0.254, axe: [0.258, 0.245], ecrase: [0.0120, 0.0130],
      roue: { masse: [7.5, 9], inertie: [0.21, 0.28], pont: 14 },
      gabarit: { l: 1.85, L: 1.24, h: 1.10 }, garde: 0.25, debattement: { av: [0.16, 0.09], ar: [0.17, 0.10] },
      suspension: { av: 'triangles', ar: 'pont', f: [1.65, 1.70], zc: [0.28, 0.28], zd: [0.50, 0.50], antiroulis: [0, 0], pente: [4, 9], bras: 0.52 },
      inertie: [17.5, 19, 5.8], cg: { y: 0.42, z: 0.03 },
      moteur: {
        nom: 'monocylindre 449 cm³', puissance: 32, couple: [[1500, 18], [2500, 27], [3500, 33], [5000, 39.5], [6500, 42], [7500, 40.5], [8500, 36.5], [9300, 30]],
        ralenti: 1750, maxi: 9200, inertie: 0.016, frein: 11, reponse: 0.06
      },
      boite: { genre: 'rapports', rapports: [2.45, 1.75, 1.35, 1.09, 0.92], pont: 7.95, arriere: 2.60, duree: 0.16, embraye: [2200, 4000], rendement: 0.89 },
      motrices: '2', pontAr: 'rigide', blocageAv: false, vmax: 115, vmaxL: 0,
      frein: [235, 200], braquage: 36, chasse: 6, scx: 0.66,
      assise: { x: 0, y: 0.81, z: 0.20 }, poignees: { x: 0.37, y: 1.05, z: -0.24 }, pieds: { x: 0.36, y: 0.32, z: 0.04 },
      eau: { prise: 0.78, volume: 0.045, haut: 0.78 }, treuil: null
    },

    /* ------------------------------------------------ buggy à deux places : long, large, il avale les bosses ; pilote attaché, arceau */
    tarasque: {
      nom: 'Tarasque 1000', type: 'Buggy 4×4 à deux places', genre: 'buggy', masse: 690, pilote: 78,
      essieux: [-1.145, 1.145], voies: [0.695, 0.690], rayon: [0.381, 0.381], largeur: [0.250, 0.275], jante: 0.356, axe: [0.368, 0.368], ecrase: [0.0160, 0.0175],
      roue: { masse: [25, 28], inertie: [1.75, 1.95] },
      gabarit: { l: 3.10, L: 1.66, h: 1.83 }, garde: 0.36, debattement: { av: [0.26, 0.18], ar: [0.28, 0.18] },
      suspension: { av: 'triangles', ar: 'bras', f: [1.32, 1.46], zc: [0.29, 0.29], zd: [0.52, 0.52], antiroulis: [2500, 4500], pente: [5, 5] },
      inertie: [350, 395, 105], cg: { y: 0.60, z: 0.15 },
      moteur: {
        nom: 'bicylindre 999 cm³', puissance: 80, couple: [[1000, 45], [1500, 62], [2500, 80], [4000, 96], [5500, 104], [6800, 106], [7600, 100], [8200, 91], [8700, 74]],
        ralenti: 1250, maxi: 8400, inertie: 0.052, frein: 19, reponse: 0.08
      },
      boite: { genre: 'variateur', cvt: [3.10, 0.72], pont: 13.05, gammeL: 2.54, arriere: 1.50, regime: [2800, 7700], embraye: [1650, 3300], rendement: 0.80 },
      motrices: '4', pontAr: 'bloquable', blocageAv: true, vmax: 122, vmaxL: 48,
      frein: [820, 640], braquage: 35, chasse: 6, scx: 1.25,
      assise: { x: 0.34, y: 0.62, z: 0.22 }, poignees: { x: -0.34, y: 0.95, z: -0.24 }, pieds: { x: -0.34, y: 0.42, z: -0.68 },
      eau: { prise: 1.12, volume: 0.21, haut: 1.0 }, treuil: { y: 0.60, z: -1.42, force: 16000, cable: 15 }
    }
  };

  /* ================================================================== 2. constantes déduites */

  var NST = 15;                                                         /* points du profil sous chaque tranche de pneu (9 pour les véhicules lointains) */
  var PRETS = {};

  /* appui d'une tranche de pneu de rayon r dont le moyeu est à la hauteur h, pour une raideur unité : ∫ (r − h/cos a)·cos a da */
  function appui(r, h) { if (h >= r) return 0; return 2 * (sqrt(r * r - h * h) - h * acos(h / r)); }

  /*
   * Tout ce qui ne change plus : masses et bras de levier depuis le point C (centre de gravité au repos), raideurs, amortissements, pneus, points de
   * contact de la caisse. Les ressorts sont réglés pour le pilote seul ; une charge ou un passager les enfonce.
   */
  function preparer(id, o) {
    var F = VEHICULES[id], cle, K, i, j, a, b, c;
    if (!F) throw new Error('véhicule inconnu : ' + id);
    o = o || {};
    var charge = borne(nb(o.charge, 0), 0, 400), passager = !!o.passager && F.genre === 'buggy', basse = o.pression === 'basse', leger = o.detail === 'leger';
    cle = id + '|' + charge + '|' + passager + '|' + basse + '|' + leger;
    if (PRETS[cle]) return PRETS[cle];
    K = { id: id, F: F, quad: F.genre === 'quad', basse: basse, leger: leger, pontRigide: F.suspension.ar === 'pont' };

    /* ---- masses, dans le repère du véhicule */
    var mw = [F.roue.masse[0], F.roue.masse[0], F.roue.masse[1], F.roue.masse[1]], sm = 0, sy = 0, sz = 0;
    if (K.pontRigide) { mw[2] += F.roue.pont / 2; mw[3] += F.roue.pont / 2; }
    K.mw = f64(4); K.Iw = f64(4); K.px = f64(4); K.py = f64(4); K.pz = f64(4); K.uy = f64(4); K.uz = f64(4); K.R = f64(4); K.W = f64(4); K.we = f64(4);
    for (i = 0; i < 4; i++) {
      j = i >> 1;
      K.mw[i] = mw[i]; K.Iw[i] = F.roue.inertie[j]; K.W[i] = F.largeur[j]; K.we[i] = 0.44 * F.largeur[j];
      K.px[i] = (i & 1 ? 1 : -1) * F.voies[j]; K.py[i] = F.axe[j]; K.pz[i] = F.essieux[j];
      a = F.suspension.pente[j] * RAD; K.uy[i] = cos(a); K.uz[i] = sin(a);
      K.R[i] = F.axe[j] + F.ecrase[j];
      sm += mw[i]; sy += mw[i] * K.py[i]; sz += mw[i] * K.pz[i];
    }
    var ms = F.masse - sm, xs = 0, ys = (F.masse * F.cg.y - sy) / ms, zs = (F.masse * F.cg.z - sz) / ms, I = F.inertie.slice(), nom;
    /* le pilote d'un quad est une masse à part ; dans le buggy il est attaché, comme le passager et la charge */
    K.pil = { m: K.quad ? F.pilote : 0, x: 0, y: F.assise.y + 0.20, z: F.assise.z - 0.03 };
    function ajoute(m, x, y, z) {
      var t = ms + m, r = ms * m / t, dx = x - xs, dy = y - ys, dz = z - zs;
      I[0] += r * (dy * dy + dz * dz); I[1] += r * (dx * dx + dz * dz); I[2] += r * (dx * dx + dy * dy);
      xs += dx * m / t; ys += dy * m / t; zs += dz * m / t; ms = t;
    }
    if (!K.quad) ajoute(F.pilote, -F.assise.x, F.assise.y + 0.20, F.assise.z - 0.10);
    function centre() {
      var m = ms + sm + K.pil.m;
      return { m: m, x: ms * xs / m, y: (ms * ys + sy + K.pil.m * K.pil.y) / m, z: (ms * zs + sz + K.pil.m * K.pil.z) / m };
    }
    nom = centre();

    /* ---- charges au repos, pilote seul : ressorts et pneus se règlent dessus */
    var L = F.essieux[1] - F.essieux[0], S = F.suspension, Wav = nom.m * G * (F.essieux[1] - nom.z) / L, War = nom.m * G - Wav;
    K.L = L; K.N0 = f64(4); K.Fs0 = f64(4); K.k = f64(4); K.cc = f64(4); K.cd = f64(4); K.haut = f64(4); K.bas = f64(4); K.arb = f64(4); K.kt = f64(4); K.dj = f64(4); K.ct = f64(4);
    for (i = 0; i < 4; i++) {
      j = i >> 1; a = j ? War : Wav;
      K.N0[i] = a / 2 * (1 + (i & 1 ? 1 : -1) * nom.x / F.voies[j]);
      K.Fs0[i] = K.uy[i] * (K.N0[i] - mw[i] * G);
      c = a / 2 / G - mw[i];                                              /* masse portée par ce coin */
      K.k[i] = c * pow(2 * PI * S.f[j], 2);
      b = 2 * sqrt(K.k[i] * c); K.cc[i] = b * S.zc[j]; K.cd[i] = b * S.zd[j];
      K.haut[i] = (j ? F.debattement.ar : F.debattement.av)[0]; K.bas[i] = -(j ? F.debattement.ar : F.debattement.av)[1];
      K.arb[i] = S.antiroulis[j];
      /* pneu : trois tranches de même raideur, les bords un peu moins hauts que le milieu */
      K.kt[i] = a / 2 / (appui(K.R[i], F.axe[j]) + 2 * appui(K.R[i] - 0.35 * F.ecrase[j], F.axe[j])) * (basse ? 0.55 : 1);
      K.dj[i] = K.R[i] - F.jante / 2 - 0.022;                              /* écrasement au-delà duquel la jante talonne */
      K.ct[i] = 0.55;                                                      /* amortissement de la gomme, s/m : part de force ajoutée par m/s d'écrasement */
    }
    K.tr = leger ? 1 : 3;
    if (leger) for (i = 0; i < 4; i++) K.kt[i] = (i > 1 ? War : Wav) / 2 / appui(K.R[i], F.axe[i >> 1]) * (basse ? 0.55 : 1);
    K.pt = f64(4); for (i = 0; i < 4; i++) K.pt[i] = 1.5 * (i > 1 ? War : Wav) / 2 / (K.W[i] * 2 * sqrt(2 * K.R[i] * F.ecrase[i >> 1])) * (basse ? 0.6 : 1);      /* pression du pneu au sol */
    K.bombe = f64(4); for (i = 0; i < 4; i++) K.bombe[i] = 0.35 * F.ecrase[i >> 1];
    K.arm = K.pontRigide ? 1 / F.suspension.bras : 0;

    /* ---- la charge, le passager */
    if (passager) ajoute(F.pilote, F.assise.x, F.assise.y + 0.20, F.assise.z - 0.10);
    if (charge > 0) ajoute(charge, 0, K.quad ? F.gabarit.h * 0.80 : 0.95, F.essieux[1] + 0.05);
    nom = centre();
    K.M = nom.m; K.ms = ms; K.mr = K.pil.m; K.xc = nom.x; K.yc = nom.y; K.zc = nom.z;
    K.xs = xs - nom.x; K.ys = ys - nom.y; K.zs = zs - nom.z; K.Ix = I[0]; K.Iy = I[1]; K.Iz = I[2];
    for (i = 0; i < 4; i++) { K.px[i] -= nom.x; K.py[i] -= nom.y; K.pz[i] -= nom.z; }
    K.rx = -nom.x; K.ry = K.pil.y - nom.y; K.rz = K.pil.z - nom.z;

    /* ---- adhérence : longueurs de relaxation, déformation au mieux de l'adhérence */
    a = basse ? 1.12 : 1;
    K.Lx = 0.27 * a + 0.12 * (F.rayon[0] - 0.267) / 0.114; K.Ly = K.Lx * 1.1;
    K.zx0 = K.Lx * 0.16 * a;
    K.zy0 = f64(4); for (i = 0; i < 4; i++) K.zy0[i] = K.Ly * tan((i < 2 ? 13 : 9.5) * a * RAD);      /* l'avant, plus étroit, dérive davantage : le véhicule reste sage */
    /* profil : pas entre deux points, pour couvrir toujours le rayon du plus gros pneu */
    K.n = leger ? 9 : NST; K.mi = (K.n - 1) / 2; K.pas = f64(4);
    for (i = 0; i < 4; i++) K.pas[i] = (K.R[i] + 0.012) / (K.mi - 0.5);
    K.h = leger ? 1 / 120 : 1 / 240;

    /* ---- moteur et boîte */
    var B = F.boite;
    K.cvt = B.genre === 'variateur';
    K.coupleMax = 0; F.moteur.couple.forEach(function (q) { K.coupleMax = max(K.coupleMax, q[1]); });
    K.braquage = F.braquage * RAD; K.chasse = F.chasse * RAD;
    K.quatre = F.motrices === '4';
    formes(K, F);
    PRETS[cle] = K;
    return K;
  }

  /*
   * Ce que la caisse peut poser au sol. Des plaques (sabot, avant et arrière du sabot), suivies le long de lignes : chacune a sa propre normale, une arête
   * de rocher y glisse sans accrocher. Et des points (pare-chocs, marchepieds, porte-bagages, ailes, poignées, arceau), qui suivent la pente du sol.
   */
  function formes(K, F) {
    var g = F.garde, l = F.gabarit.l / 2, h = F.gabarit.h, za = F.essieux[0], zb = F.essieux[1], q = K.quad, lig = [], pts = [], a, i;
    var x1 = q ? 0.15 : 0.30, av = za + (q ? 0.13 : 0.22), ar = zb - (q ? 0.15 : 0.22), hav = g + (q ? 0.20 : 0.17), har = g + (q ? 0.24 : 0.26);
    /* plaques : x, y, z de départ, y et z d'arrivée */
    [-x1, 0, x1].forEach(function (x) { lig.push([x, g, av, g, ar]); });
    [-x1, x1].forEach(function (x) { lig.push([x, hav, -l + 0.05, g, av]); lig.push([x, g, ar, har, l - 0.08]); });
    K.nl = lig.length; K.lx = f64(K.nl); K.ly0 = f64(K.nl); K.lz0 = f64(K.nl); K.ly1 = f64(K.nl); K.lz1 = f64(K.nl); K.lny = f64(K.nl); K.lnz = f64(K.nl);
    for (i = 0; i < K.nl; i++) {
      a = lig[i]; K.lx[i] = a[0] - K.xc; K.ly0[i] = a[1] - K.yc; K.lz0[i] = a[2] - K.zc; K.ly1[i] = a[3] - K.yc; K.lz1[i] = a[4] - K.zc;
      var dy = a[3] - a[1], dz = a[4] - a[2], n = sqrt(dy * dy + dz * dz); K.lny[i] = dz / n; K.lnz[i] = -dy / n;      /* vers l'intérieur de la caisse */
    }
    function deux(x, y, z, t) { pts.push([-x, y, z, t]); pts.push([x, y, z, t]); }                /* t : 0 métal, 1 plastique et caoutchouc, 2 casque */
    if (q) {
      deux(F.pieds.x + 0.10, F.pieds.y - 0.04, -0.16, 0); deux(F.pieds.x + 0.10, F.pieds.y - 0.04, 0.20, 0);
      deux(0.20, g + 0.30, -l, 0); deux(0.24, g + 0.42, l, 0);
      deux(0.30, h * 0.74, -l + 0.24, 1); deux(0.32, h * 0.76, l - 0.10, 1);
      deux(F.voies[0] + 0.05, F.rayon[0] * 2 + 0.13, za, 1); deux(F.voies[1] + 0.05, F.rayon[1] * 2 + 0.15, zb, 1);
      deux(F.poignees.x + 0.05, F.poignees.y, F.poignees.z, 1);
      pts.push([0, F.assise.y + 0.84, F.assise.z - 0.08, 2]);
      pts.push([0, h * 0.90, -0.30, 1]);
    } else {
      deux(0.70, g + 0.05, -0.55, 0); deux(0.70, g + 0.05, 0.10, 0); deux(0.70, g + 0.05, 0.62, 0);
      deux(0.34, g + 0.24, -l, 0); deux(0.42, g + 0.42, l, 0);
      deux(0.62, 0.98, -0.92, 1); deux(0.66, 1.02, 0.95, 1);
      deux(0.74, 1.02, -0.42, 0); deux(0.74, 1.02, 0.55, 0);
      deux(0.56, h, -0.18, 0); deux(0.58, h - 0.02, 0.62, 0); deux(0.52, h - 0.45, 1.05, 0);
    }
    K.np = pts.length; K.cx = f64(K.np); K.cy = f64(K.np); K.cz = f64(K.np); K.cm = f64(K.np); K.casque = -1;
    for (i = 0; i < K.np; i++) { a = pts[i]; K.cx[i] = a[0] - K.xc; K.cy[i] = a[1] - K.yc; K.cz[i] = a[2] - K.zc; K.cm[i] = a[3]; if (a[3] === 2) K.casque = i; }
    /* vu du ciel, pour les troncs et les murs : la caisse, un segment épais */
    K.capA = -l + (q ? 0.24 : 0.60) - K.zc; K.capB = l - (q ? 0.24 : 0.60) - K.zc; K.capR = q ? 0.24 : 0.60; K.capY = (q ? 0.55 : 0.70) - K.yc;
    K.rayon = sqrt(l * l + F.gabarit.L * F.gabarit.L / 4) + 0.15;
  }

  /* couple à pleins gaz (N·m), à tr tours par minute */
  function couple(F, tr) {
    var c = F.moteur.couple, i, n = c.length;
    if (tr <= c[0][0]) return c[0][1] * (0.35 + 0.65 * max(0, tr) / c[0][0]);
    for (i = 1; i < n; i++) if (tr <= c[i][0]) return c[i - 1][1] + (c[i][1] - c[i - 1][1]) * (tr - c[i - 1][0]) / (c[i][0] - c[i - 1][0]);
    return c[n - 1][1];
  }

  /* ================================================================== 3. les sols, en tableaux (lus une fois dans quadSol.NATURES) */

  var NAT = null;
  function natures(neuf) {
    if (NAT && !neuf) return NAT;
    var T = GG.sim.quadSol && GG.sim.quadSol.NATURES, n = T ? T.length : 0, i, a;
    if (!n) throw new Error('quad-physique : GG.sim.quadSol manque');
    NAT = { n: n, dur: new Uint8Array(n), mu: f64(n), muG: f64(n), mouille: f64(n), c: f64(n), t: f64(n), K: f64(n), kz: f64(n), e: f64(n), fond: f64(n), roule: f64(n), creuse: f64(n) };
    for (i = 0; i < n; i++) {
      a = T[i];
      NAT.dur[i] = a.dur ? 1 : 0; NAT.mu[i] = a.mu; NAT.muG[i] = a.dur ? a.muG / a.mu : a.muG; NAT.mouille[i] = a.mouille; NAT.c[i] = a.c * 1000; NAT.t[i] = tan(a.phi * RAD);
      NAT.K[i] = a.K || 0.01; NAT.kz[i] = a.kz * 1000; NAT.e[i] = a.n || 1; NAT.fond[i] = a.fond || 0; NAT.roule[i] = a.roule; NAT.creuse[i] = a.creuse;
    }
    return NAT;
  }

  /* ================================================================== 4. le pneu */

  /* brouillons partagés : rien n'est créé pendant un pas */
  var PX = f64(3 * NST), PY = f64(3 * NST), PT = new Uint8Array(3 * NST), PS = f64(3 * NST), MF = f64(NST), MD = f64(NST);
  var SO = { h: 0, t: 0, m: 0, tasse: 0, objet: -1 };

  /*
   * Où la roue i touche-t-elle, et qu'est-ce que le sol lui rend ?
   * Repère de la roue : F vers l'avant (horizontal), D vers le bas dans le plan de la roue, a son axe (vers la droite). Le profil du sol y est une ligne
   * brisée (xi, eta) par tranche. Chaque segment pris dans le cercle du pneu écrase la gomme : on intègre exactement, sur l'angle vu du moyeu,
   * k·(R − rho)·direction. En s'éloignant du bas de la roue, ce qui est déjà caché par un relief plus proche ne compte pas.
   */
  function pneu(S, K, i) {
    var sol = S.sol, n = K.n, mi = K.mi, pas = K.pas[i], R = K.R[i], we = K.we[i], hx = S.hx[i], hy = S.hy[i], hz = S.hz[i], ax = S.ax[i], ay = S.ay[i], az = S.az[i];
    var c = sqrt(max(0, 1 - ay * ay)), Fx, Fz, Dx, Dz, ph, q, t, w, bx, by, bz, X0, xi, eg, k, h, y, o, u, e = S.e[i], base;
    var fF = 0, fD = 0, fA = 0, mF = 0, mD = 0, GhF = 0, GhD = 0, Gh = 0, GhR = 0, Ghm = 0, GsF = 0, GsD = 0, Gs = 0, GsR = 0, GsK = 0, Gsm = 0, Rr = 0, cx = 0, cy = 0, cw = 0, som = 0, aire = 0, mou = 0, cede = 0, nature = -1, best = 0;
    S.N[i] = 0; S.G[i] = 0; S.touche[i] = 0; S.fx[i] = S.fy[i] = S.fz[i] = S.mx[i] = S.my[i] = S.mz[i] = 0; S.Rr[i] = 0; S.mou[i] = 0;
    if (c < 0.34) return;                                                   /* roue couchée : points() s'en occupe */
    var kt = K.kt[i] * (c < 0.62 ? lisse(0.34, 0.62, c) : 1);
    Fx = az / c; Fz = -ax / c; Dx = ax * ay / c; Dz = az * ay / c;
    S.Fx[i] = Fx; S.Fz[i] = Fz; S.Dx[i] = Dx; S.Dy[i] = -c; S.Dz[i] = Dz;
    /* les points du profil restent où ils sont pendant que la roue avance */
    ph = S.ph[i] + (hx - S.hpx[i]) * Fx + (hz - S.hpz[i]) * Fz; if (!(abs(ph) < 1e4)) ph = 0;
    ph -= floor(ph / pas + 0.5) * pas; S.ph[i] = ph; S.hpx[i] = hx; S.hpz[i] = hz;
    /* en l'air ? trois coups de sonde suffisent */
    h = max(max(sol.sonde(hx, hz, SO).h, sol.sonde(hx + 0.8 * R * Fx, hz + 0.8 * R * Fz, SO).h), sol.sonde(hx - 0.8 * R * Fx, hz - 0.8 * R * Fz, SO).h);
    if (hy - h > R + 0.30) { S.tasse[i] = 0; return; }
    var SO0 = sol.sonde(hx, hz, SO).h;

    /* ---- le profil */
    for (t = 0; t < 3; t++) {
      if (K.leger && t !== 1) continue;
      w = (t - 1) * we; bx = hx + w * ax; by = hy + w * ay; bz = hz + w * az;
      h = ph + (t - 1) * pas / 3; if (h >= pas / 2) h -= pas; else if (h < -pas / 2) h += pas;
      X0 = -mi * pas - h; base = t * NST; eg = R;
      for (k = 0; k < n; k++) {
        xi = X0 + k * pas;
        sol.sonde(bx + xi * Fx + eg * Dx, bz + xi * Fz + eg * Dz, SO);
        q = SO.t; h = SO.h; if (!(h - h === 0)) h = by - 9;
        if (!NAT.dur[q]) h -= e;
        y = (by - h) / c; if (y > 3) y = 3;
        PX[base + k] = xi; PY[base + k] = y; PT[base + k] = q; PS[base + k] = SO.tasse;
        eg = y < 0.2 * R ? 0.2 * R : y > 1.2 * R ? 1.2 * R : y;
      }
    }
    S.hum[i] = SO.m;

    /* ---- l'écrasement, tranche par tranche, le milieu d'abord */
    for (o = 0; o < 3; o++) {
      t = o === 0 ? 1 : o === 1 ? 0 : 2;
      if (K.leger && t !== 1) continue;
      w = (t - 1) * we; base = t * NST; X0 = PX[base];
      var Rt = t === 1 ? R : R - K.bombe[i], kc = floor(-X0 / pas), sens, xa, ya, xb, yb, mx, my, dx, dy, l, p, ux, uy, sa, sb, s, ra, rb, dphi, In, It, sm, rm, d, f, fx, fy, nb1, nb2, g, xm, ym, cap, zl;
      if (kc > n - 2) kc = n - 2;
      for (sens = 1; sens >= -1; sens -= 2) {
        k = sens > 0 ? kc : kc - 1;
        mx = sens * PX[base + kc]; my = PY[base + kc];
        for (; sens > 0 ? k < n - 1 : k >= 0; k += sens) {
          if (sens > 0) { xa = PX[base + k]; ya = PY[base + k]; xb = PX[base + k + 1]; yb = PY[base + k + 1]; }
          else { xa = -PX[base + k + 1]; ya = PY[base + k + 1]; xb = -PX[base + k]; yb = PY[base + k]; }
          if (t === 1) MF[k] = MD[k] = 0;
          if (xb * my - yb * mx <= 0) continue;                                /* caché */
          dx = xb - xa; dy = yb - ya; l = sqrt(dx * dx + dy * dy); p = (xb * ya - xa * yb) / l;
          if (p < Rt && p > -0.05) {
            if (p < 0.02) p = 0.02;                                            /* moyeu au ras du sol, ou dessous : on ressort */
            ux = dx / l; uy = dy / l; sa = xa * ux + ya * uy; sb = xb * ux + yb * uy;
            if (xa * my - ya * mx < -1e-9) { s = mx * -uy + my * ux; if (s > 1e-6) { s = p / s * (mx * ux + my * uy); if (s > sa) sa = s; } }
            s = sqrt(Rt * Rt - p * p); if (sa < -s) sa = -s; if (sb > s) sb = s;
            if (sb > sa + 1e-7) {
              ra = sqrt(p * p + sa * sa); rb = sqrt(p * p + sb * sb); dphi = atan2(p * (sb - sa), p * p + sa * sb);
              In = Rt * (sb / rb - sa / ra) - p * dphi; It = Rt * p * (1 / ra - 1 / rb) + p * log(ra / rb);
              sm = (sa + sb) / 2; rm = sqrt(p * p + sm * sm); d = Rt - rm; s = d / K.dj[i];
              f = kt * (1 + (s > 0.45 ? 9 * (s - 0.45) * (s - 0.45) * (s > 1 ? 3 : 1) : 0));
              fx = -f * (It * ux - In * uy); fy = -f * (In * ux + It * uy);          /* ce que le sol rend à la roue : fy < 0, vers le haut */
              f = sqrt(fx * fx + fy * fy);
              xm = p * -uy + sm * ux; ym = p * ux + sm * uy;
              q = (xa * xa + ya * ya < xb * xb + yb * yb) === (sens > 0) ? base + k : base + k + 1; q = PT[q];
              /* sol meuble : la terre ne rend pas plus que ce qu'elle porte à cette profondeur */
              cap = K.W[i] / K.tr * (sb - sa);
              if (!NAT.dur[q]) {
                zl = sqrt(max(0, Rt * Rt - xm * xm)) - ym; if (zl < 0) zl = 0;
                s = 1.5 * cap * NAT.kz[q] * pow(zl + e + S.tasse[i] * TASSE + 0.004, NAT.e[q]);
                if (f > s) { cede += s; s /= f; fx *= s; fy *= s; f *= s; }
              }
              if (t === 1) { MF[k] = fx * sens; MD[k] = fy; }
              /* ---- en travers : la pente du sol sous la largeur du pneu, ou un flanc qui bute */
              g = 0;
              if (!K.leger) {
                if (t === 1) {
                  nb1 = voisin(0, sens * xm, pas, n); nb2 = voisin(2, sens * xm, pas, n);
                  ra = 1 - lisse(0, 0.03, nb1 - R); rb = 1 - lisse(0, 0.03, nb2 - R);
                  sa = (nb1 - ym) / we; s = (ym - nb2) / we;                          /* > 0 : le sol monte vers la droite */
                  g = sa * s <= 0 ? 0 : abs(sa) < abs(s) ? sa : s;
                  g = ra * rb * g + ra * (1 - rb) * sa + rb * (1 - ra) * s;
                } else {
                  nb1 = voisin(1, sens * xm, pas, n); g = (nb1 - ym) / we;
                  if (g * we > 0.045) {
                    /* le bord du pneu est entré dans quelque chose de plus haut que le milieu : de combien, en travers ? */
                    sa = 0; sb = 1; s = 0; ra = nb1; rb = ym; zl = (nb1 + ym) / 2;
                    for (u = 0; u < 3; u++) {
                      s = (sa + sb) / 2; xi = sens * xm;
                      h = sol.sonde(hx + s * w * ax + xi * Fx + zl * Dx, hz + s * w * az + xi * Fz + zl * Dz, SO).h; if (!NAT.dur[SO.t]) h -= e;
                      y = (hy + s * w * ay - h) / c;
                      if (y < zl) { sb = s; rb = y; } else { sa = s; ra = y; }
                    }
                    s = sa + (sb - sa) * borne((ra - zl) / max(1e-4, ra - rb), 0, 1);
                    s = we * (1 - s);                                                /* entrée en travers, m */
                    ra = lisse(0.8, 1.6, d / (s + 0.004)) * lisse(0.045, 0.075, g * we);
                    if (ra > 0) {
                      rb = 0.8 * kt * s * min(1, (nb1 - ym) / (0.5 * R)) * min(dphi, 0.6) * ra;      /* le flanc : une force d'axe en axe */
                      s = t === 0 ? rb : -rb;
                      fA += s; mF -= ym * s; mD += sens * xm * s;
                      s = NAT.dur[q] ? NAT.mu[q] * rb : NAT.t[q] * rb;
                      rb = sens * xm / rm; h = ym / rm;
                      GhF += s * h; GhD -= s * rb; Gh += s; GhR += s * rm; Ghm += s * NAT.muG[q];
                      fx = fx * (1 - ra) + ra * MF[k] * sens; fy = fy * (1 - ra) + ra * MD[k];
                      f = sqrt(fx * fx + fy * fy); g *= 1 - ra;
                    }
                  }
                  g = t === 2 ? g : -g;
                  g *= 1 - lisse(0, 0.03, nb1 - R);                                   /* bord d'une pierre : le dessus est plat, il n'y a pas de pente */
                }
                if (g > 2.5) g = 2.5; else if (g < -2.5) g = -2.5;
                if (g > 0.01 || g < -0.01) {                                      /* la force suit la normale du sol, non le plan de la roue */
                  s = 1 / (1 + g * g); fx *= s; fy *= s; s = -g * f * s; f *= 1 / sqrt(1 + g * g);
                  fA += s; mF -= ym * s; mD += sens * xm * s;
                }
              }
              if (f > 0) {
                fx *= sens; xm *= sens;
                fF += fx; fD += fy; mF += w * fy; mD -= w * fx; som += f; aire += cap;
                cx += f * xm; cy += f * ym; cw += f * w;
                rb = sqrt(fx * fx + fy * fy) || 1; ra = -fy / rb; rb = fx / rb;                 /* tangente vers l'avant : ra·F + rb·D */
                if (NAT.dur[q]) { s = NAT.mu[q] * f; GhF += s * ra; GhD += s * rb; Gh += s; GhR += s * rm; Ghm += s * NAT.muG[q]; }
                else { s = NAT.c[q] * cap + NAT.t[q] * f; GsF += s * ra; GsD += s * rb; Gs += s; GsR += s * rm; GsK += s * NAT.K[q]; Gsm += s * NAT.muG[q]; mou += f; }
                Rr += f * NAT.roule[q] * rm;
                if (f > best) { best = f; nature = q; }
              }
            }
          }
          mx = xb; my = yb;
        }
      }
    }
    /* tassement du sol dessous */
    S.tasse[i] = PS[NST + borne(floor(-PX[NST] / pas + 0.5), 0, n - 1)];
    S.sousRoue[i] = PT[NST + borne(floor(-PX[NST] / pas + 0.5), 0, n - 1)];
    if (som <= 0) {
      if (hy > SO0 + 0.12 * R) return;
      som = best = 1; fD = -5 * K.N0[i]; cy = R; nature = S.sousRoue[i]; Gh = GhF = GhR = 0;      /* moyeu passé sous le sol : on le remonte, sans adhérence */
    }

    /* ---- amortissement de la gomme, et forces dans le repère du monde */
    x3(Fx, Fz, Dx, -c, Dz, fF, fD, fA, ax, ay, az);
    y = TMP[3];                                                              /* norme de la force */
    if (y < 1e-6) return;
    h = -(S.Vx[i] * TMP[0] + S.Vy[i] * TMP[1] + S.Vz[i] * TMP[2]) / y;                  /* vitesse d'enfoncement */
    d = 1 + (h < 0 ? K.ct[i] + 4 * min(1, cede / som) : K.ct[i]) * h; if (d < 0.1) d = 0.1; else if (d > 2.5) d = 2.5;      /* la terre écrasée ne rend rien */
    s = 14 * K.N0[i]; if (y * d > s) d = s / y;
    S.fx[i] = TMP[0] * d; S.fy[i] = TMP[1] * d; S.fz[i] = TMP[2] * d;
    mF *= d; mD *= d;
    S.mx[i] = mF * Fx + mD * Dx; S.my[i] = -mD * c; S.mz[i] = mF * Fz + mD * Dz;
    S.nx[i] = TMP[0] / y; S.ny[i] = TMP[1] / y; S.nz[i] = TMP[2] / y;
    S.N[i] = y * d; S.touche[i] = 1; S.nature[i] = nature; S.aire[i] = aire; S.mou[i] = mou / som;
    cx /= som; cy /= som; cw /= som; S.cy[i] = cy; S.cw[i] = cw;
    S.px[i] = hx + cx * Fx + cy * Dx + cw * ax; S.py[i] = hy - cy * c + cw * ay; S.pz[i] = hz + cx * Fz + cy * Dz + cw * az;
    S.Rr[i] = Rr * d;
    /* adhérence disponible : baisse avec la charge et l'eau */
    s = 1 - 0.06 * (S.N[i] / K.N0[i] - 1); s = (s < 0.72 ? 0.72 : s > 1.05 ? 1.05 : s) * d;
    u = S.hum[i]; if (u > 0 && nature >= 0) s *= 1 - (1 - NAT.mouille[nature]) * min(1, u);
    S.GhF[i] = GhF * s; S.GhD[i] = GhD * s; S.Gh[i] = Gh * s; S.GhR[i] = GhR * s; S.Gg[i] = Gh > 0 ? Ghm / Gh : 1;
    S.GsF[i] = GsF * s; S.GsD[i] = GsD * s; S.Gs[i] = Gs * s; S.GsR[i] = GsR * s; S.Gk[i] = Gs > 0 ? GsK / Gs : 0.02; S.Gm[i] = Gs > 0 ? Gsm / Gs : 1;
    S.G[i] = S.Gh[i] + S.Gs[i];
  }

  /* profondeur du profil de la tranche t à l'abscisse xi */
  function voisin(t, xi, pas, n) {
    var b = t * NST, g = (xi - PX[b]) / pas, k = floor(g);
    if (k < 0) return PY[b]; if (k > n - 2) return PY[b + n - 1];
    g -= k; return PY[b + k] * (1 - g) + PY[b + k + 1] * g;
  }
  var TMP = f64(8);
  function x3(Fx, Fz, Dx, Dy, Dz, f, d, a, ax, ay, az) {
    var x = f * Fx + d * Dx + a * ax, y = d * Dy + a * ay, z = f * Fz + d * Dz + a * az;
    TMP[0] = x; TMP[1] = y; TMP[2] = z; TMP[3] = sqrt(x * x + y * y + z * z);
  }

  /* ================================================================== 5. création */

  function creer(id, sol, o) {
    o = o || {};
    natures();
    var K = preparer(id, o), F = K.F, i, v, S, A;
    v = {
      id: id, x: 0, y: 0, z: 0, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 },
      cap: 0, tangage: 0, roulis: 0, vitesse: 0, auSol: 4, air: 0, retourne: 0, roues: [],
      moteur: { tours: 0, regime: 0, charge: 0, marche: true, noye: 0 }, boite: { rapport: K.cvt ? 'H' : 1, gamme: 'H', ratio: 0 },
      transmission: { mode: '2rm', avant: false, arriere: K.pontRigide || F.pontAr === 'rigide', engage: 0 },
      pilote: { avant: 0, cote: 0, debout: 0, appui: 0, ejecte: false }, treuil: null, eau: { profondeur: 0, flotte: 0 }, conseil: null, allure: 0, effort: 0, racle: 0, evenements: []
    };
    S = {
      K: K, F: F, sol: sol, reste: 0, pose: false,
      gx: 0, gy: 0, gz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, up: 1, vav: 0, alat: 0, along: 0, avert: 0,
      /* roues */
      s: f64(4), sd: f64(4), om: f64(4), ang: f64(4), zx: f64(4), zy: f64(4), qs: f64(4), e: f64(4), ec: f64(4), dc: f64(4), zc: f64(4), ph: f64(4), hpx: f64(4), hpz: f64(4), fondu: f64(4), delta: f64(4),
      hx: f64(4), hy: f64(4), hz: f64(4), ax: f64(4), ay: f64(4), az: f64(4), Vx: f64(4), Vy: f64(4), Vz: f64(4), Fx: f64(4), Fz: f64(4), Dx: f64(4), Dy: f64(4), Dz: f64(4), rx: f64(4), ry: f64(4), rz: f64(4),
      N: f64(4), G: f64(4), fx: f64(4), fy: f64(4), fz: f64(4), mx: f64(4), my: f64(4), mz: f64(4), nx: f64(4), ny: f64(4), nz: f64(4), px: f64(4), py: f64(4), pz: f64(4), cy: f64(4), cw: f64(4),
      GhF: f64(4), GhD: f64(4), Gh: f64(4), GhR: f64(4), Gg: f64(4), GsF: f64(4), GsD: f64(4), Gs: f64(4), GsR: f64(4), Gk: f64(4), Gm: f64(4),
      Rr: f64(4), aire: f64(4), mou: f64(4), hum: f64(4), tasse: f64(4), tasseAv: f64(4), mur: f64(4), rl: f64(4), rf: f64(4), rb: f64(4), rv: f64(4), vl: f64(4), vt: f64(4), vr: f64(4), gli: f64(4), slip: f64(4), pat: f64(4), Td: f64(4), Fl: f64(4), Ft: f64(4), eauR: f64(4), derive: f64(4),
      touche: new Uint8Array(4), nature: new Int8Array(4), sousRoue: new Uint8Array(4),
      /* force de traction dans le repère de la roue, et son écriture linéaire en fonction de la rotation */
      tF: f64(4), tD: f64(4), rho: f64(4), kx: f64(4), ky: f64(4), ar: f64(4), Dl: f64(4), lx: f64(4), ly: f64(4), lz: f64(4), tw: f64(4), bf: f64(4), wa: f64(4), niv: f64(4), Rt: f64(4),
      /* moteur, boîte, trains */
      wm: 0, ws: 0, gaz: 0, cvt: K.cvt ? F.boite.cvt[0] : 1, marche: 1, gamme: 'H', rapport: 1, tPasse: 9, cible: 1, coupure: false, parc: false, vivant: true, noye: 0, tNoye: 0, chargeM: 0, relance: 0,
      e4: 0, eAv: 0, eAr: K.pontRigide || F.pontAr === 'rigide' ? 1 : 0, omd: f64(4), wmd: 0, dose: 1, nl: 0, le: new Int8Array(NL),
      /* pilote : posture et ses vitesses ; sa course verticale propre */
      la: 0, lc: 0, ld: 0, lav: 0, lcv: 0, ldv: 0, laa: 0, lca: 0, lda: 0, pr: 0, prv: 0, pilote: true,
      /* caisse */
      phl: 0, lpx: 0, lpz: 0, ltx: f64(K.nl), ltz: f64(K.nl), pgap: f64(K.np), ptx: f64(K.np), pty: f64(K.np), ptz: f64(K.np), lgap: 0, frotte: 0, racle: 0, tChoc: 9, vChoc: 0, tRetourne: 0, ditRetourne: false,
      flx: f64(16), fly: f64(16), flz: f64(16),
      /* sommes de forces : au point C, repère du monde */
      Px: 0, Py: 0, Pz: 0, Mx: 0, My: 0, Mz: 0, ix: 0, iy: 0, iz: 0, jx: 0, jy: 0, jz: 0,
      M6: f64(36), L6: f64(36), b6: f64(6), a6: f64(6), g6: f64(6), h6: f64(6),
      nTr: 0, nMu: 0, troncs: [], murs: [], tVois: 0, nBu: 0, bux: f64(12), buz: f64(12), bur: f64(12), buh: f64(12),
      air: 0, dansAir: false, vSaut: 0, auSol: 4, appuiC: 0, Ec: 0, prof: 0, flotte: 0, eauY: -1e9, cour: { x: 0, z: 0 }, tEau: 0, tPlante: 0, plante: false, ddx: 0, ddz: 0, tChute: 0, vTouche: 0, dTouche: 9, tTouche: 0, tRoue: f64(4), effort: 0,
      racX: 0, racY: 0, racZ: 0, tGap: 0, ptV: 0, tirX: 0, tirY: 0, tirZ: 0, tirA: 0, tirB: 0, tirC: 0, dejaT: 0, bra: 0, ratio: 0, TmPrec: 0,
      tr: null, vTr: null, ej: false,
      /* ordres du moment */
      o: { direction: 0, gaz: 0, freins: 0, mode: 0, bAr: false, L: false, arriere: false, neutre: false, parking: false, treuil: 0, avant: 0, cote: 0, debout: 0, auto: true },
      mPrec: false, dPrec: false, ev: [], nEv: 0,
      /* deux derniers états, pour l'image : position, attitude, courses, angles */
      p0: f64(24), p1: f64(24)
    };
    A = aideVide();
    for (i = 0; i < 4; i++) v.roues.push({ x: 0, y: 0, z: 0, course: 0, braquage: 0, angle: 0, omega: 0, charge: K.N0[i], glisse: 0, derive: 0, enfonce: 0, contact: true, nature: 0, moteur: 0, patine: 0, nx: 0, ny: 1, nz: 0, px: 0, py: 0, pz: 0, eau: 0 });
    for (i = 0; i < 24; i++) S.ev.push({ t: '', force: 0, x: 0, y: 0, z: 0, roue: -1, duree: 0, nature: -1 });
    Object.defineProperty(v, '_s', { value: S });                          /* cachés : ni copiés, ni enregistrés avec l'état */
    Object.defineProperty(v, '_a', { value: A });
    placer(v, o);
    return v;
  }

  /* un événement ; ses objets sont réutilisés */
  function dire(v, t, force, x, y, z, roue, duree) {
    var S = v._s, e;
    if (S.nEv >= S.ev.length) return;
    e = S.ev[S.nEv++]; e.t = t; e.force = force || 0; e.x = x; e.y = y; e.z = z; e.roue = roue === undefined ? -1 : roue; e.duree = duree || 0;
    v.evenements.push(e);
  }

  /* ================================================================== 6. du moteur aux roues */

  /*
   * Inconnues : les quatre roues, l'arbre de sortie (compté en tours de roue), le moteur. Chaque organe est une contrainte sur leurs vitesses, bornée par
   * le couple qu'il tient : l'embrayage patine, un frein bloque ou ralentit, un crabot en cours d'engagement glisse, un pont rigide ne cède jamais. On résout
   * les contraintes tenues exactement, on regarde lesquelles dépassent leur borne, on recommence. On part de ce qui tenait l'instant d'avant : un seul tour suffit
   * presque toujours.
   */
  var NL = 11, LJ = f64(NL * 6), LO = f64(NL), HI = f64(NL), LP = f64(NL), LE = new Int8Array(NL), LA = f64(NL * NL), LB = f64(NL), LX = f64(NL), LM = f64(NL * NL), LI = new Int8Array(NL), LK = new Int8Array(NL), nl = 0;
  var DI = f64(6), OF = f64(6), ON = f64(6);

  function ligne(lo, hi) { var k = nl++, i; for (i = 0; i < 6; i++) LJ[k * 6 + i] = 0; LO[k] = lo; HI[k] = hi; LE[k] = 0; return k * 6; }

  function resoudre() {
    var r, c, i, k, m, s, tours, change, seul, x, d;
    for (r = 0; r < nl; r++) {
      s = 0; for (i = 0; i < 6; i++) s += LJ[r * 6 + i] * OF[i]; LB[r] = -s;
      for (c = 0; c <= r; c++) { s = 0; for (i = 0; i < 6; i++) s += LJ[r * 6 + i] * LJ[c * 6 + i] / DI[i]; LA[r * NL + c] = LA[c * NL + r] = s; }
      LP[r] = 0;
    }
    for (tours = 0; tours < 60; tours++) {
      m = 0; for (r = 0; r < nl; r++) if (LE[r] === 0) LI[m++] = r; else LP[r] = LE[r] > 0 ? HI[r] : LO[r];
      /* Cholesky sur les contraintes tenues ; une contrainte en trop (les deux freins d'un pont rigide) reçoit un peu de souplesse */
      for (r = 0; r < m; r++) {
        i = LI[r]; x = LB[i]; for (c = 0; c < nl; c++) if (LE[c] !== 0) x -= LA[i * NL + c] * LP[c];
        LX[r] = x;
        for (c = 0; c <= r; c++) {
          s = LA[i * NL + LI[c]]; if (c === r) s *= 1.0002;
          for (k = 0; k < c; k++) s -= LM[r * NL + k] * LM[c * NL + k];
          if (c === r) LM[r * NL + r] = sqrt(max(s, 1e-12)); else LM[r * NL + c] = s / LM[c * NL + c];
        }
      }
      for (r = 0; r < m; r++) { s = LX[r]; for (k = 0; k < r; k++) s -= LM[r * NL + k] * LX[k]; LX[r] = s / LM[r * NL + r]; }
      for (r = m - 1; r >= 0; r--) { s = LX[r]; for (k = r + 1; k < m; k++) s -= LM[k * NL + r] * LX[k]; LX[r] = s / LM[r * NL + r]; }
      for (r = 0; r < m; r++) LP[LI[r]] = LX[r];
      /* trois tours où l'on corrige tout d'un coup ; s'ils n'ont pas suffi, une seule liaison à la fois, la première : on ne tourne jamais en rond */
      seul = tours > 2; change = false;
      for (r = 0; r < nl; r++) {
        if (LE[r] === 0) k = LP[r] > HI[r] ? 1 : LP[r] < LO[r] ? -1 : 0;
        else if (change && !seul) continue;                                    /* une borne ne se relâche que lorsque plus rien ne dépasse */
        else {                                                                /* une contrainte qui glisse doit freiner le glissement, sinon elle reprend */
          k = LE[r]; d = -LB[r]; for (c = 0; c < nl; c++) d += LA[r * NL + c] * LP[c];
          if (d * k > 1e-9) k = 0;
        }
        LK[r] = k; if (k !== LE[r]) { change = true; if (seul) { LE[r] = k; break; } }
      }
      if (!change) break;
      if (!seul) {
        x = 0; for (r = 0; r < nl; r++) if (LE[r] === 0 && LK[r] !== 0) x = 1;
        for (r = 0; r < nl; r++) if (x ? LE[r] === 0 : LE[r] !== 0) LE[r] = LK[r];
      }
    }
    for (r = 0; r < nl; r++) LP[r] = borne(LP[r], LO[r], HI[r]);
    for (i = 0; i < 6; i++) { s = 0; for (r = 0; r < nl; r++) s += LJ[r * 6 + i] * LP[r]; ON[i] = OF[i] + s / DI[i]; }
  }

  /* démultiplication du moteur à la roue, marche arrière négative */
  function demul(S) {
    var B = S.F.boite;
    if (S.marche === 0) return 0;
    if (S.K.cvt) return S.cvt * B.pont * (S.marche < 0 ? -B.arriere : S.gamme === 'L' ? B.gammeL : 1);
    return S.marche < 0 ? -B.arriere * B.pont : B.rapports[S.rapport - 1] * B.pont;
  }

  function transmission(S, K, F, h) {
    var B = F.boite, Mo = F.moteur, O = S.o, i, j, k, x, y, g, tr = S.wm * TR, Tm = 0, Gt, cap, big = 1e9, rE = -1;
    /* ---- gaz et moteur */
    x = O.gaz; if (S.tPasse < (B.duree || 0)) x = 0; if (!S.vivant) x = 0;
    S.gaz += (x - S.gaz) * min(1, h / Mo.reponse);
    if (S.coupure) { if (tr < Mo.maxi * 0.985) S.coupure = false; } else if (tr > Mo.maxi) S.coupure = true;
    g = S.coupure ? 0 : S.gaz;
    /* ---- variateur : le rapport qui tient le régime demandé par les gaz */
    if (K.cvt) {
      x = S.marche < 0 ? B.arriere : S.gamme === 'L' ? B.gammeL : 1;
      k = B.regime[0] * (S.gamme === 'L' && S.marche > 0 ? 1.35 : 1);              /* en courte, il garde du régime : c'est lui qui retient dans les descentes */
      y = k + (B.regime[1] - k) * pow(g, 0.8);
      y = borne(y / (max(0.5, abs(S.ws)) * TR * B.pont * x), B.cvt[1], B.cvt[0]);
      S.cvt += borne((y - S.cvt) * h / 0.12, -4.0 * h, 5.0 * h);
    }
    Gt = demul(S); S.ratio = Gt;
    if (S.vivant) {
      Tm = g * couple(F, tr) - (1 - g) * Mo.frein * (0.35 + 0.65 * tr / Mo.maxi);
      if (tr < Mo.ralenti * 1.15) { x = (Mo.ralenti - tr) * 0.10 + Mo.frein * 0.45; if (x > 0) Tm = max(Tm, min(x, 0.5 * K.coupleMax)); }      /* le ralenti se tient tout seul */
      if (S.noye > 0) Tm *= 1 - 0.8 * S.noye;
    } else Tm = -min(Mo.frein * 1.6, S.wm * Mo.inertie / h);
    Tm *= Tm > 0 ? B.rendement : 1.1;                                       /* ce que la transmission garde pour elle, dans les deux sens */
    S.chargeM = g;

    /* ---- masses qui tournent, sol compris (de façon implicite) */
    for (i = 0; i < 4; i++) {
      x = S.rho[i] * (S.kx[i] * S.ar[i] * h + S.Dl[i]);                       /* N de traction par rad/s */
      DI[i] = K.Iw[i] + h * S.rho[i] * x;
      OF[i] = (K.Iw[i] * S.om[i] - h * S.rho[i] * (S.kx[i] * S.ar[i] * (S.zx[i] - h * S.vl[i]) - S.Dl[i] * S.vl[i])) / DI[i];
    }
    DI[4] = 0.05 + 0.10 * K.Iw[2]; OF[4] = S.ws;
    DI[5] = Mo.inertie; OF[5] = S.wm + h * Tm / Mo.inertie;

    /* ---- les liaisons */
    nl = 0;
    if (S.eAr > 0) { cap = S.eAr >= 1 ? big : h * 3000 * S.eAr * S.eAr; k = ligne(-cap, cap); LJ[k + 2] = 1; LJ[k + 3] = -1; }
    k = ligne(-big, big); LJ[k + 4] = 1; LJ[k + 2] = LJ[k + 3] = -0.5;                /* pont arrière */
    if (S.e4 > 0) {
      cap = S.e4 >= 1 ? big : h * 2500 * S.e4 * S.e4; k = ligne(-cap, cap); LJ[k + 4] = 1; LJ[k] = LJ[k + 1] = -0.5;
      if (S.eAv > 0) { cap = S.eAv >= 1 ? big : h * 2500 * S.eAv * S.eAv; k = ligne(-cap, cap); LJ[k] = 1; LJ[k + 1] = -1; }
    }
    if (Gt !== 0) {
      /* embrayage centrifuge : il prend avec le régime ; dans l'autre sens une roue libre se verrouille, d'où le frein moteur */
      x = borne((tr - B.embraye[0]) / (B.embraye[1] - B.embraye[0]), 0, 1); cap = 2.4 * K.coupleMax * x * x;
      if (!K.cvt && S.tPasse < B.duree * 1.6) cap *= lisse(B.duree * 0.5, B.duree * 1.6, S.tPasse);
      y = K.cvt || S.rapport > 1 || max(tr, Gt * S.ws * TR) > Mo.ralenti * 1.1 ? 2.4 * K.coupleMax : 0;
      if (!K.cvt && S.tPasse < B.duree) y = 0;
      rE = nl;
      k = ligne(-h * y, h * cap); LJ[k + 5] = -1; LJ[k + 4] = Gt;
    }
    /* freins, résistance au roulement, frein de parking ; un seul ordre pour la main et le pied : à l'arrière, le pilote dose selon ce qui pèse encore dessus */
    S.dose += (borne((S.N[2] + S.N[3]) / (K.N0[2] + K.N0[3]), 0.2, 1) - S.dose) * h / 0.12;
    for (i = 0; i < 4; i++) {
      cap = h * (F.frein[i >> 1] * O.freins * (i > 1 ? S.dose : 1) + S.Rr[i] + 0.6 + (S.parc && i > 1 ? 1500 : 0) + S.eauR[i] * 2);
      k = ligne(-cap, cap); LJ[k + i] = 1;
    }
    if (S.nl === nl) for (i = 0; i < nl; i++) LE[i] = S.le[i];                 /* on repart de ce qui tenait et de ce qui glissait il y a un instant */
    resoudre();
    S.nl = nl; for (i = 0; i < nl; i++) S.le[i] = LE[i];
    /* ---- résultat */
    for (i = 0; i < 4; i++) {
      x = borne(ON[i], -260, 260); S.omd[i] = (x - S.om[i]) / h; S.om[i] = x;
      S.Td[i] = 0; S.bf[i] = LP[nl - 4 + i] / h;
    }
    for (j = 0; j < nl - 4; j++) for (i = 0; i < 4; i++) S.Td[i] += LJ[j * 6 + i] * LP[j] / h;
    y = max(0, ON[5]); if (y * TR > Mo.maxi * 1.25) y = Mo.maxi * 1.25 / TR;
    S.wmd = (y - S.wm) / h; S.wm = y; S.ws = ON[4];
    S.TmPrec = rE >= 0 ? LP[rE] / h : 0;                                     /* ce qui passe dans l'embrayage, N·m au moteur */
  }

  /* ================================================================== 7. l'adhérence, la terre */

  /*
   * Prépare la traction de la roue i : ce qu'elle peut tenir, dans quelle direction, à quelle vitesse elle glisse, et l'écriture de la force en fonction
   * de la rotation à venir (S.kx, S.ar, S.Dl), que la transmission résout d'un bloc.
   *   zx, zy   déformation élastique (gomme et crampons), bornée : c'est elle qui retient à l'arrêt
   *   niv      ce qui reste d'adhérence sur sol dur quand on dépasse le glissement idéal
   *   qs       cisaillement déjà fait dans la terre : elle ne donne tout qu'après avoir un peu cédé
   */
  function prise(S, K, i, h, r) {
    var lh, ls, W, tF, tD, rho, Fx = S.Fx[i], Fz = S.Fz[i], Dx = S.Dx[i], Dy = S.Dy[i], Dz = S.Dz[i], VF, VD, a, b, c, lx, ly, lz, vt, vl, vr, zx, zy, sx, sy, sg, k, wx, wy, wz, cx, cy, cz;
    if (!(S.G[i] > 0) || !S.touche[i]) {
      S.G[i] = 0; S.kx[i] = S.ky[i] = S.Dl[i] = 0; S.ar[i] = 1; S.rho[i] = K.R[i]; S.vl[i] = S.Vx[i] * S.Fx[i] + S.Vz[i] * S.Fz[i]; S.vt[i] = 0; S.vr[i] = 0; S.zx[i] *= 0.9; S.zy[i] *= 0.9; S.qs[i] *= 0.98; S.tw[i] = 0;
      return;
    }
    lh = 1 - (1 - S.Gg[i]) * S.niv[i]; ls = (1 - 0.32 * exp(-S.qs[i] / (2 * S.Gk[i]))) * (1 - (1 - S.Gm[i]) * lisse(0.8, 5, abs(S.slip[i])));
    a = lh * S.Gh[i]; b = ls * S.Gs[i]; W = a + b;
    tF = (lh * S.GhF[i] + ls * S.GsF[i]) / W; tD = (lh * S.GhD[i] + ls * S.GsD[i]) / W; rho = (lh * S.GhR[i] + ls * S.GsR[i]) / W;
    S.tF[i] = tF; S.tD[i] = tD; S.rho[i] = rho; S.tw[i] = W;
    VF = S.Vx[i] * Fx + S.Vz[i] * Fz; VD = S.Vx[i] * Dx + S.Vy[i] * Dy + S.Vz[i] * Dz;
    vl = VF * tF + VD * tD + rho * S.wa[i];
    /* de côté : perpendiculaire à l'appui */
    a = S.ax[i] * S.nx[i] + S.ay[i] * S.ny[i] + S.az[i] * S.nz[i];
    lx = S.ax[i] - a * S.nx[i]; ly = S.ay[i] - a * S.ny[i]; lz = S.az[i] - a * S.nz[i]; b = 1 / (sqrt(lx * lx + ly * ly + lz * lz) || 1); lx *= b; ly *= b; lz *= b;
    S.lx[i] = lx; S.ly[i] = ly; S.lz[i] = lz;
    cx = S.px[i] - S.hx[i]; cy = S.py[i] - S.hy[i]; cz = S.pz[i] - S.hz[i]; wx = r[9]; wy = r[10]; wz = r[11];
    vt = (S.Vx[i] + wy * cz - wz * cy) * lx + (S.Vy[i] + wz * cx - wx * cz) * ly + (S.Vz[i] + wx * cy - wy * cx) * lz;
    c = S.om[i] * rho; vr = max(abs(vl), abs(c), 0.3 * abs(vt));
    S.vl[i] = vl; S.vt[i] = vt; S.vr[i] = vr;
    a = 1 / (1 + h * vr / K.Lx); S.ar[i] = a;
    zx = a * (S.zx[i] + h * (c - vl)); zy = (S.zy[i] - h * vt) / (1 + h * vr / K.Ly);
    sx = zx / K.zx0; sy = zy / K.zy0[i]; sg = sqrt(sx * sx + sy * sy);
    k = sg < 1 ? 3 - 3 * sg + sg * sg : 1 / sg;
    S.kx[i] = W * k / K.zx0; S.ky[i] = W * k / K.zy0[i];
    S.Dl[i] = 1.7 * W * max(0, 1 - vr / 2.5) * max(0, 1 - sg * sg);              /* amortit la gomme tant qu'elle colle ; quand elle glisse, le frottement suffit */
  }

  /* la rotation est connue : force de traction, moment au moyeu, mémoire du pneu */
  function tirer(S, K, i, h) {
    var W = S.tw[i], slip, zx, zy, fx, fy, f, sx, sy, sg, a, tF, tD, x, y, z, cx, cy, cz, k;
    if (!(W > 0)) { S.Fl[i] = S.Ft[i] = 0; S.slip[i] = S.om[i] * K.R[i] - S.vl[i]; S.gli[i] *= 0.9; S.niv[i] *= 0.95; return; }
    slip = S.om[i] * S.rho[i] - S.vl[i]; S.slip[i] = slip;
    zx = S.ar[i] * (S.zx[i] + h * slip); zy = (S.zy[i] - h * S.vt[i]) / (1 + h * S.vr[i] / K.Ly);
    fx = S.kx[i] * zx + S.Dl[i] * slip; fy = S.ky[i] * zy - S.Dl[i] * S.vt[i];
    f = sqrt(fx * fx + fy * fy); if (f > W) { fx *= W / f; fy *= W / f; }
    sx = zx / K.zx0; sy = zy / K.zy0[i]; sg = sqrt(sx * sx + sy * sy);
    if (sg > 1) { zx /= sg; zy /= sg; }
    S.zx[i] = zx; S.zy[i] = zy; S.Fl[i] = fx; S.Ft[i] = fy;
    /* glissement rapporté à celui qui donne le plus d'adhérence */
    a = max(S.vr[i], 0.6); sx = slip * K.Lx / (a * K.zx0); sy = -S.vt[i] * K.Ly / (a * K.zy0[i]); sg = sqrt(sx * sx + sy * sy);
    k = 2 * sg / (1 + sg * sg); k = sg > 1 ? 1 - k * k : 0;
    S.niv[i] += (k - S.niv[i]) * min(1, h / 0.03);
    S.gli[i] += (sx - S.gli[i]) * min(1, h / 0.04);
    f = sqrt(slip * slip + S.vt[i] * S.vt[i]); S.qs[i] = min(0.5, (S.qs[i] + h * f) / (1 + h * S.vr[i] / 0.28));
    /* au moyeu, repère du monde */
    tF = S.tF[i]; tD = S.tD[i];
    x = tF * S.Fx[i] + tD * S.Dx[i]; y = tD * S.Dy[i]; z = tF * S.Fz[i] + tD * S.Dz[i];
    S.fx[i] += fx * x + fy * S.lx[i]; S.fy[i] += fx * y + fy * S.ly[i]; S.fz[i] += fx * z + fy * S.lz[i];
    a = fx * S.rho[i]; k = S.cw[i] * fx;
    cx = S.px[i] - S.hx[i]; cy = S.py[i] - S.hy[i]; cz = S.pz[i] - S.hz[i];
    S.mx[i] += a * S.ax[i] + k * (S.ay[i] * z - S.az[i] * y) + fy * (cy * S.lz[i] - cz * S.ly[i]);
    S.my[i] += a * S.ay[i] + k * (S.az[i] * x - S.ax[i] * z) + fy * (cz * S.lx[i] - cx * S.lz[i]);
    S.mz[i] += a * S.az[i] + k * (S.ax[i] * y - S.ay[i] * x) + fy * (cx * S.ly[i] - cy * S.lx[i]);
  }

  /*
   * La terre cède sous la roue i. L'enfoncement e s'ajoute à l'ornière déjà creusée ; il tend vers celui qui porte la charge (p = kz·z^n), avec un retard
   * d'une longueur de contact, et une roue qui patine l'augmente. Dès qu'il compte, il passe dans le sol (creuser) : la roue suivante trouve l'ornière,
   * et son tassement. Écraser la terre qui arrive devant la roue demande une force : c'est la résistance à l'avancement.
   */
  function terre(S, K, i, h) {
    var q = S.nature[i], e = S.e[i], m = S.mou[i], vF = S.Vx[i] * S.Fx[i] + S.Vz[i] * S.Fz[i], v = abs(vF), p, d, da, kz, n, zb, A, x, r, fond, W = K.W[i], hum, R = K.R[i], k;
    S.Rt[i] = 0;
    if (q >= 0 && NAT.dur[q]) q = S.sousRoue[i];
    if (!S.touche[i] || m < 0.03 || NAT.dur[q]) { S.e[i] = e * max(0, 1 - h * (v / 0.12 + 1)); S.zc[i] = 0; return; }
    n = NAT.e[q]; hum = S.hum[i]; kz = NAT.kz[q] * (1 - 0.5 * hum); fond = NAT.fond[q];
    d = S.tasse[i] * TASSE; da = S.tasseAv[i] * TASSE;
    A = S.aire[i] + 0.35 * W * sqrt(2 * K.R[i] * (e + d + 0.001));
    p = S.N[i] * m / A;
    zb = pow(p / kz, 1 / n) - d; if (zb < 0) zb = 0;
    if (zb > e) e += (zb - e) * min(1, h * (v / 0.12 + 5)); else e += (zb - e) * min(1, h * v / 0.12);
    /* patiner creuse, d'autant plus que la roue est chargée ; jusqu'au fond ferme */
    x = abs(S.slip[i]);
    if (S.fondu[i] <= 0 && x > 0.15) e += h * 0.055 * NAT.creuse[q] * (1 + 0.5 * hum) * (x - 0.15) * pow(p / 20000, 0.7);
    if (S.fondu[i] > 0) { S.fondu[i] -= h * (0.3 + v * 4); if (e > zb) e += (zb - e) * min(1, h * 8); }
    if (e > 0.6 * fond) e = 0.6 * fond;
    /* l'enfoncement passe dans le sol */
    S.dc[i] += v * h; S.ec[i] += h;
    if (e > 0.003 && !S.pose && (S.dc[i] > 0.05 + 0.006 * v || S.ec[i] > 0.06 && e > 0.006)) {
      x = min(e, 0.03); d = 0.55 * W; r = S.sol.creuser(S.px[i], S.pz[i], d, x);
      if (!(r > 0)) r = 0; e -= min(r, e);
      if (r < 0.15 * x) S.fondu[i] = 0.5;                                       /* plus rien ne cède : le fond est ferme */
      if (S.dc[i] < 0.05) {                                                    /* sur place, le trou prend la forme de la roue : ses deux bords cèdent aussi */
        for (n = -2 * d; n < 3 * d; n += 4 * d) {
          p = S.sol.sonde(S.hx[i] + n * S.Fx[i], S.hz[i] + n * S.Fz[i], SO).h - (S.hy[i] - sqrt(max(0, K.R[i] * K.R[i] - n * n)) + 0.010);
          if (p > 0 && !NAT.dur[SO.t]) S.sol.creuser(S.hx[i] + n * S.Fx[i], S.hz[i] + n * S.Fz[i], d, min(p, 0.03));
        }
        n = NAT.e[q]; d = S.tasse[i] * TASSE;
      } else d = S.tasse[i] * TASSE;
      S.dc[i] = 0; S.ec[i] = 0;
    }
    S.e[i] = e;
    /* devant et derrière, la paroi du trou cède dès que le pneu est plus ferme qu'elle : l'ornière avance avec la roue, le trou s'allonge quand on balance */
    S.mur[i] -= h * (v < 2.5 ? 1 + 2.5 * v : 1);
    if (S.mur[i] <= 0 && !S.pose) {
      S.mur[i] = 0.04; r = S.zc[i] < 0 ? -1 : 1;
      S.tasseAv[i] = S.sol.sonde(S.hx[i] + r * 1.25 * R * S.Fx[i], S.hz[i] + r * 1.25 * R * S.Fz[i], SO).tasse;
      if (d + e > 0.02) for (k = -2; k < 3; k++) {
        if (k === 0) continue;
        x = (k === 1 || k === -1 ? 0.45 : 0.78) * R * (k < 0 ? -1 : 1);
        p = S.sol.sonde(S.hx[i] + x * S.Fx[i], S.hz[i] + x * S.Fz[i], SO).h - e - (S.hy[i] - sqrt(R * R - x * x)) - 0.008;
        if (p > 0.004 && !NAT.dur[SO.t] && NAT.kz[SO.t] * pow(SO.tasse * TASSE + 0.01, NAT.e[SO.t]) < K.pt[i]) S.sol.creuser(S.hx[i] + x * S.Fx[i], S.hz[i] + x * S.Fz[i], 0.5 * W, min(p, 0.03));
      }
    }
    da = S.tasseAv[i] * TASSE;
    /*
     * Résistance : le travail pour écraser, sur un mètre, ce qui n'est pas encore tassé devant, moins ce que la paroi oppose déjà sous le pneu. Dans le
     * bout d'ornière que la roue vient de rouler (de rb à rf, compté le long de sa route), plus rien à écraser : c'est l'élan que l'on prend en balançant.
     */
    S.rl[i] += vF * h; S.rv[i] += abs(S.vt[i]) * h;
    if (S.rv[i] > 0.6 * W) { S.rv[i] = 0; S.rf[i] = S.rb[i] = S.rl[i]; }
    if (S.rl[i] > S.rf[i]) { S.rf[i] = S.rl[i]; S.rb[i] = max(S.rb[i], S.rf[i] - 1); } else if (S.rl[i] < S.rb[i]) { S.rb[i] = S.rl[i]; S.rf[i] = min(S.rf[i], S.rb[i] + 1); }
    x = d + e; r = x > da && !(S.rl[i] < S.rf[i] - 0.012 && S.rl[i] > S.rb[i] + 0.012) ? W * kz / (n + 1) * (pow(x, n + 1) - pow(da, n + 1)) * m : 0;
    p = S.N[i] * (S.nx[i] * ROT[2] + S.ny[i] * ROT[5] + S.nz[i] * ROT[8]) * (S.zc[i] < 0 ? -1 : 1);
    r = min(r, 1.1 * S.N[i]); S.Rt[i] = r; r = max(0, r - max(0, p));
    S.zc[i] = borne(S.zc[i] + vF * h, -0.012, 0.012);
    r = -r * S.zc[i] / 0.012;
    S.fx[i] += r * S.Fx[i]; S.fz[i] += r * S.Fz[i];
  }

  /* ================================================================== 8. la caisse contre le sol */

  function pousser(S, fx, fy, fz, rx, ry, rz) {                           /* une force du monde, en un point repéré depuis C */
    S.Px += fx; S.Py += fy; S.Pz += fz;
    S.Mx += ry * fz - rz * fy; S.My += rz * fx - rx * fz; S.Mz += rx * fy - ry * fx;
  }

  /*
   * Le sabot et ses deux pentes, le long de lignes. Comme sous les pneus, les points de mesure restent fixes au sol pendant que la caisse glisse : une
   * arête passe d'un point à l'autre sans secousse. La force suit la normale de la plaque ; le frottement garde en mémoire quelques millimètres.
   */
  function plaques(S, K, r, h) {
    var i, k, k0, k1, dl = 0.08, ph, zx = r[2], zz = r[8], l = sqrt(zx * zx + zz * zz), z, za, zb, y, w, x, X, Y, Z, e, n, f, nx, ny, nz, vx, vy, vz, wx = r[9], wy = r[10], wz = r[11], q, cap, som = 0, plus = -9;
    if (l > 0.2) { ph = S.phl + ((S.gx - S.lpx) * zx + (S.gz - S.lpz) * zz) / l; ph -= floor(ph / dl + 0.5) * dl; if (!(abs(ph) < 1)) ph = 0; S.phl = ph; }
    S.lpx = S.gx; S.lpz = S.gz;
    S.lgap -= (abs(S.vx) + abs(S.vy) + abs(S.vz) + 1.6 * (abs(wx) + abs(wy) + abs(wz))) * h;
    if (S.lgap > 0.02) return 0;
    var kp, gap = 9;
    for (i = 0; i < K.nl; i++) {
      x = K.lx[i]; za = K.lz0[i]; zb = K.lz1[i];
      nx = r[1] * K.lny[i] + r[2] * K.lnz[i]; ny = r[4] * K.lny[i] + r[5] * K.lnz[i]; nz = r[7] * K.lny[i] + r[8] * K.lnz[i];
      k0 = floor((za + S.phl) / dl + 0.5); k1 = floor((zb + S.phl) / dl + 0.5);
      var fn = 0, sx = 0, sy = 0, sz = 0, mu = 0;
      kp = 140 * K.M * lisse(0.08, 0.45, ny);                                   /* une plaque de chant ne porte pas : ce sont les points qui touchent */
      if (!(kp > 0)) gap = min(gap, 0); else for (k = k0; k <= k1; k++) {
        z = k * dl - S.phl; w = dl;
        if (k === k0) { w = z + dl / 2 - za; z = za + w / 2; } else if (k === k1) { w = zb - (z - dl / 2); z = zb - w / 2; }
        if (w < 1e-5) continue;
        y = K.ly0[i] + (K.ly1[i] - K.ly0[i]) * (z - za) / (zb - za);
        X = r[0] * x + r[1] * y + r[2] * z; Y = r[3] * x + r[4] * y + r[5] * z; Z = r[6] * x + r[7] * y + r[8] * z;
        S.sol.sonde(S.gx + X, S.gz + Z, SO); e = SO.h - (S.gy + Y); if (-e < gap) gap = -e;
        if (!(e > 0)) continue;
        if (e > 0.5) e = 0.5;
        vx = S.vx + wy * Z - wz * Y; vy = S.vy + wz * X - wx * Z; vz = S.vz + wx * Y - wy * X;
        q = SO.t; f = kp * (w / dl) * (e * ny - 0.02 * (vx * nx + vy * ny + vz * nz));
        if (f <= 0) continue;
        cap = w * 0.5 * abs(K.lx[0] - K.lx[2]);
        if (!NAT.dur[q]) { n = 1.5 * cap * NAT.kz[q] * pow(e * ny + 0.004, NAT.e[q]); if (f > n) f = n; mu += NAT.c[q] * cap * 0.5 + f * max(0.28, 0.9 * NAT.t[q]); } else mu += f * 0.40;
        fn += f; sx += f * X; sy += f * Y; sz += f * Z; S.Ec += kp * (w / dl) * e * e * ny * ny / 2;
      }
      if (fn > 0) {
        X = sx / fn; Y = sy / fn; Z = sz / fn;
        pousser(S, fn * nx, fn * ny, fn * nz, X, Y, Z);
        /* frottement : le long de la plaque et en travers */
        vx = S.vx + wy * Z - wz * Y; vy = S.vy + wz * X - wx * Z; vz = S.vz + wx * Y - wy * X;
        var tx = r[2] * K.lny[i] - r[1] * K.lnz[i], ty = r[5] * K.lny[i] - r[4] * K.lnz[i], tz = r[8] * K.lny[i] - r[7] * K.lnz[i], v1 = vx * tx + vy * ty + vz * tz, v2 = vx * r[0] + vy * r[3] + vz * r[6];
        S.ltx[i] += v1 * h; S.ltz[i] += v2 * h;
        l = sqrt(S.ltx[i] * S.ltx[i] + S.ltz[i] * S.ltz[i]) / 0.008; if (l > 1) { S.ltx[i] /= l; S.ltz[i] /= l; }
        n = -mu * (S.ltx[i] / 0.008 + 1.6 * v1); f = -mu * (S.ltz[i] / 0.008 + 1.6 * v2);
        l = sqrt(n * n + f * f); if (l > mu) { n *= mu / l; f *= mu / l; }
        pousser(S, n * tx + f * r[0], n * ty + f * r[3], n * tz + f * r[6], X, Y, Z);
        som += fn; plus = max(plus, sqrt(v1 * v1 + v2 * v2));
        S.racX = S.gx + X; S.racY = S.gy + Y; S.racZ = S.gz + Z;
      } else { S.ltx[i] = S.ltz[i] = 0; }
    }
    S.lgap = gap > 1 ? 1 : gap;
    if (som > 0) { S.racle = max(S.racle, som); S.frotte = max(S.frotte, min(1, som / (K.M * G) * min(1, plus / 1.5))); }
    return som;
  }

  /*
   * Un point dur (repère du monde, compté depuis C) contre le sol. En pente raide ou contre un flanc de rocher, on cherche aussi la sortie à l'horizontale :
   * la profondeur verticale e et la sortie s donnent la normale et l'enfoncement vrais d'une pente comme d'un mur. m : mémoire du frottement.
   */
  function point(S, X, Y, Z, k0, mu0, mx, my, mz, j, w, h) {
    var sol = S.sol, x = S.gx + X, y = S.gy + Y, z = S.gz + Z, H = sol.sonde(x, z, SO).h, e = H - y, q = SO.t, gx, gz, l, s, a, b, i, nx = 0, ny = 1, nz = 0, p, vx, vy, vz, vn, f, mu, tx, ty, tz;
    if (!(e > 0)) { mx[j] = my[j] = mz[j] = 0; S.tGap = -e; return 0; }
    S.tGap = 0; p = e;
    gx = sol.sonde(x + 0.05, z, SO).h - sol.sonde(x - 0.05, z, SO).h; gz = sol.sonde(x, z + 0.05, SO).h - sol.sonde(x, z - 0.05, SO).h;
    l = sqrt(gx * gx + gz * gz);
    if (l > 0.006) {
      gx /= -l; gz /= -l; a = 0; b = 0;
      for (s = 0.05; s < 0.45; s *= 2) { if (sol.sonde(x + gx * s, z + gz * s, SO).h < y) { b = s; break; } a = s; }
      if (b > 0) {
        for (i = 0; i < 4; i++) { s = (a + b) / 2; if (sol.sonde(x + gx * s, z + gz * s, SO).h < y) b = s; else a = s; }
        s = b; l = sqrt(e * e + s * s); nx = gx * e / l; ny = s / l; nz = gz * e / l; p = e * s / l;
      } else { l = sqrt(1 + 100 * l * l); nx = gx * sqrt(1 - 1 / (l * l)); nz = gz * sqrt(1 - 1 / (l * l)); ny = 1 / l; p = e * ny; }
    }
    if (p > 0.4) p = 0.4;
    vx = S.vx + w[10] * Z - w[11] * Y; vy = S.vy + w[11] * X - w[9] * Z; vz = S.vz + w[9] * Y - w[10] * X;
    vn = vx * nx + vy * ny + vz * nz;
    f = k0 * borne(p - 3.2 * min(p, 0.04) * vn, 0.12 * p, 1.7 * p);                               /* la tôle plie et ne rend presque rien */
    S.Ec += k0 * p * p / 2;
    mu = mu0;
    if (!NAT.dur[q]) { s = 1.5 * 0.02 * NAT.kz[q] * pow(p + 0.01, NAT.e[q]); if (f > s) f = s; mu = max(mu0, 0.55); }
    if (f > 9 * S.K.M * G) f = 9 * S.K.M * G;
    tx = vx - vn * nx; ty = vy - vn * ny; tz = vz - vn * nz;
    mx[j] += tx * h; my[j] += ty * h; mz[j] += tz * h;
    s = mx[j] * nx + my[j] * ny + mz[j] * nz; mx[j] -= s * nx; my[j] -= s * ny; mz[j] -= s * nz;
    l = sqrt(mx[j] * mx[j] + my[j] * my[j] + mz[j] * mz[j]) / 0.008; if (l > 1) { mx[j] /= l; my[j] /= l; mz[j] /= l; }
    a = mx[j] / 0.008 + 1.6 * tx; b = my[j] / 0.008 + 1.6 * ty; s = mz[j] / 0.008 + 1.6 * tz; l = sqrt(a * a + b * b + s * s); l = l > 1 ? mu * f / l : mu * f;
    pousser(S, f * nx - l * a, f * ny - l * b, f * nz - l * s, X, Y, Z);
    S.ptV = sqrt(tx * tx + ty * ty + tz * tz);
    return f;
  }

  function points(S, K, r, h) {
    var i, j, x, y, z, X, Y, Z, f, som = 0, va = (abs(S.vx) + abs(S.vy) + abs(S.vz) + (K.rayon + 0.3) * (abs(r[9]) + abs(r[10]) + abs(r[11]))) * h, k0 = 110 * K.M, a, s, c, ay, D, F, w;
    for (i = 0; i < K.np; i++) {
      S.pgap[i] -= va; if (S.pgap[i] > 0.01) continue;
      if (i === K.casque && !S.pilote) continue;
      x = K.cx[i]; y = K.cy[i]; z = K.cz[i];
      if (i === K.casque) { x += 0.36 * S.lc; y += 0.20 * S.ld; z -= 0.34 * S.la; }                /* la tête suit le pilote */
      X = r[0] * x + r[1] * y + r[2] * z; Y = r[3] * x + r[4] * y + r[5] * z; Z = r[6] * x + r[7] * y + r[8] * z;
      f = point(S, X, Y, Z, K.cm[i] ? 0.55 * k0 : k0, K.cm[i] ? 0.5 : 0.42, S.ptx, S.pty, S.ptz, i, r, h);
      S.pgap[i] = S.tGap > 1 ? 1 : S.tGap;
      if (f > 0) { som += f; S.racX = S.gx + X; S.racY = S.gy + Y; S.racZ = S.gz + Z; if (i === K.casque && f > 1200) S.ej = true; S.frotte = max(S.frotte, min(1, f / (K.M * G) * min(1, S.ptV / 2))); }
    }
    /* roue couchée : c'est le flanc du pneu qui porte, en quatre points qui ne tournent pas avec elle */
    for (i = 0; i < 4; i++) {
      ay = S.ay[i]; if (abs(ay) < 0.5) continue;
      x = S.ax[i]; z = S.az[i]; s = ay > 0 ? -0.5 * K.W[i] : 0.5 * K.W[i];
      a = r[1] * x + r[4] * ay + r[7] * z; X = a * x - r[1]; Y = a * ay - r[4]; Z = a * z - r[7]; c = 0.92 * K.R[i] / sqrt(X * X + Y * Y + Z * Z); X *= c; Y *= c; Z *= c;
      for (j = 0; j < 4; j++) {
        D = j < 2 ? 1 - 2 * j : 0; F = j < 2 ? 0 : 5 - 2 * j; w = i * 4 + j;          /* bas, haut, avant, arrière de la roue */
        som += point(S, S.rx[i] + s * x + D * X + F * (ay * Z - z * Y), S.ry[i] + s * ay + D * Y + F * (z * X - x * Z), S.rz[i] + s * z + D * Z + F * (x * Y - ay * X), 0.4 * k0, 0.65, S.flx, S.fly, S.flz, w, r, h);
      }
    }
    return som;
  }

  /* ================================================================== 9. troncs et murs : on s'arrête, on glisse le long, jamais au travers */

  /* une butée verticale : point du monde, normale horizontale vers le véhicule, distance qui reste (négative : dedans). Impulsion exacte, sur tout le système */
  function buter(S, r, x, y, z, nx, nz, gap, mu, h, rebond) {
    var X = x - S.gx, Y = y - S.gy, Z = z - S.gz, vx, vy, vz, vn, but, e, l, tx, ty, tz, vt, k;
    vx = S.vx + r[10] * Z - r[11] * Y; vy = S.vy + r[11] * X - r[9] * Z; vz = S.vz + r[9] * Y - r[10] * X;
    vn = vx * nx + vz * nz; but = gap > 0 ? -gap / h : min(1.2, -gap * 0.2 / h);
    if (vn >= but) return 0;
    if (gap < 0.02 && vn < -0.5) but = max(but, -rebond * vn);
    e = impulsion(S, r, X, Y, Z, nx, 0, nz);
    l = (but - vn) / e; bouger(S, r, l);
    /* le long de l'obstacle */
    vx = S.vx + r[10] * Z - r[11] * Y; vy = S.vy + r[11] * X - r[9] * Z; vz = S.vz + r[9] * Y - r[10] * X;
    k = vx * nx + vz * nz; tx = vx - k * nx; ty = vy; tz = vz - k * nz; vt = sqrt(tx * tx + ty * ty + tz * tz);
    if (vt > 1e-3) { tx /= vt; ty /= vt; tz /= vt; e = impulsion(S, r, X, Y, Z, tx, ty, tz); bouger(S, r, -min(mu * l, vt / e)); }
    return l;
  }
  /* réponse de tout le système à une impulsion unité au point (X, Y, Z), direction n : vitesse gagnée dans S.h6, et le long de n en retour */
  function impulsion(S, r, X, Y, Z, nx, ny, nz) {
    var g = S.g6, mx = Y * nz - Z * ny, my = Z * nx - X * nz, mz = X * ny - Y * nx;
    g[0] = r[0] * nx + r[3] * ny + r[6] * nz; g[1] = r[1] * nx + r[4] * ny + r[7] * nz; g[2] = r[2] * nx + r[5] * ny + r[8] * nz;
    g[3] = r[0] * mx + r[3] * my + r[6] * mz; g[4] = r[1] * mx + r[4] * my + r[7] * mz; g[5] = r[2] * mx + r[5] * my + r[8] * mz;
    descendre6(S.L6, g, S.h6);
    var h = S.h6; return h[0] * g[0] + h[1] * g[1] + h[2] * g[2] + h[3] * g[3] + h[4] * g[4] + h[5] * g[5];
  }
  function bouger(S, r, l) {
    var b = S.h6;
    S.vx += l * (r[0] * b[0] + r[1] * b[1] + r[2] * b[2]); S.vy += l * (r[3] * b[0] + r[4] * b[1] + r[5] * b[2]); S.vz += l * (r[6] * b[0] + r[7] * b[1] + r[8] * b[2]);
    S.wx += l * b[3]; S.wy += l * b[4]; S.wz += l * b[5];
    r[9] = r[0] * S.wx + r[1] * S.wy + r[2] * S.wz; r[10] = r[3] * S.wx + r[4] * S.wy + r[5] * S.wz; r[11] = r[6] * S.wx + r[7] * S.wy + r[8] * S.wz;
  }

  /* les pièces du véhicule vues du ciel, six segments épais : les roues, la caisse, le guidon ou l'arceau. SG : x, y, z de départ, x, y, z d'arrivée, rayon */
  var SG = f64(7);
  function segment(S, K, r, j) {
    var a, b, c, q;
    if (j < 4) { q = K.R[j] - 0.05; SG[0] = S.gx + S.rx[j] - q * S.Fx[j]; SG[1] = S.gy + S.ry[j]; SG[2] = S.gz + S.rz[j] - q * S.Fz[j]; SG[3] = S.gx + S.rx[j] + q * S.Fx[j]; SG[4] = SG[1]; SG[5] = S.gz + S.rz[j] + q * S.Fz[j]; SG[6] = K.W[j] / 2; return; }
    if (j === 4) { a = 0; b = K.capY; c = K.capA; q = K.capB; SG[6] = K.capR; } else { a = K.quad ? 0.38 : 0.66; b = K.quad ? K.F.poignees.y - K.yc : 1.2 - K.yc; c = K.quad ? K.F.poignees.z - K.zc : -0.35 - K.zc; q = c; SG[6] = 0.07; }
    SG[0] = S.gx - r[0] * a + r[1] * b + r[2] * c; SG[1] = S.gy - r[3] * a + r[4] * b + r[5] * c; SG[2] = S.gz - r[6] * a + r[7] * b + r[8] * c;
    SG[3] = S.gx + r[0] * a + r[1] * b + r[2] * q; SG[4] = S.gy + r[3] * a + r[4] * b + r[5] * q; SG[5] = S.gz + r[6] * a + r[7] * b + r[8] * q;
  }

  function obstacles(S, K, r, h) {
    var i, j, t, dx, dz, l, u, x, z, d, nx, nz, imp = 0, p, marge = (abs(S.vx) + abs(S.vz) + 3) * h + 0.02, c, s, a, k, q, hx, hz, X, Z;
    for (j = 0; j < 6; j++) {
      segment(S, K, r, j); dx = SG[3] - SG[0]; dz = SG[5] - SG[2]; l = dx * dx + dz * dz;
      for (i = 0; i < S.nTr; i++) {
        t = S.troncs[i]; if (!t || t.essence > 7) continue;                      /* les buissons plient : voir buissons() */
        u = l > 1e-9 ? borne(((t.x - SG[0]) * dx + (t.z - SG[2]) * dz) / l, 0, 1) : 0;
        x = SG[0] + u * dx; z = SG[2] + u * dz; nx = x - t.x; nz = z - t.z; d = sqrt(nx * nx + nz * nz); if (d < 1e-4) { nx = 1; nz = 0; d = 1; }
        q = SG[1] + u * (SG[4] - SG[1]); if (q > nb(t.y, -1e9) + nb(t.h, 99) && t.y !== undefined) continue;
        nx /= d; nz /= d; d -= t.r + SG[6]; if (d > marge) continue;
        p = buter(S, r, x - nx * SG[6], q, z - nz * SG[6], nx, nz, d, 0.35, h, 0.08); if (p > imp) { imp = p; S.racX = x; S.racY = q; S.racZ = z; }
      }
      for (i = 0; i < S.nMu; i++) {
        t = S.murs[i]; if (!t) continue;
        q = (SG[1] + SG[4]) / 2; if (q > nb(t.y1, 99) || q < nb(t.y0, -99) - 0.3) continue;
        a = nb(t.cap, 0) * RAD; c = cos(a); s = sin(a); hx = t.l / 2; hz = t.L / 2;
        for (k = 0; k < 6; k++) {
          if (k < 2) {                                                        /* un bout du segment contre la boîte */
            x = k ? SG[3] : SG[0]; z = k ? SG[5] : SG[2]; X = (x - t.x) * c + (z - t.z) * s; Z = -(x - t.x) * s + (z - t.z) * c;
            u = borne(X, -hx, hx); a = borne(Z, -hz, hz); nx = X - u; nz = Z - a; d = sqrt(nx * nx + nz * nz);
            if (d > 1e-6) { nx /= d; nz /= d; } else if (hx - abs(X) < hz - abs(Z)) { d = abs(X) - hx; nx = X > 0 ? 1 : -1; nz = 0; } else { d = abs(Z) - hz; nx = 0; nz = Z > 0 ? 1 : -1; }
            u = nx * c - nz * s; nz = nx * s + nz * c; nx = u;
          } else {                                                            /* un coin de la boîte contre le milieu du segment */
            if (l < 1e-9) break;
            X = k & 1 ? hx : -hx; Z = k > 3 ? hz : -hz; p = t.x + X * c - Z * s; a = t.z + X * s + Z * c;
            u = ((p - SG[0]) * dx + (a - SG[2]) * dz) / l; if (u <= 0 || u >= 1) continue;
            x = SG[0] + u * dx; z = SG[2] + u * dz; nx = x - p; nz = z - a; d = sqrt(nx * nx + nz * nz); if (d < 1e-6 || nx * (x - t.x) + nz * (z - t.z) < 0) continue;
            nx /= d; nz /= d;
          }
          d -= SG[6]; if (d > marge || d < -1.2) continue;
          p = buter(S, r, x - nx * SG[6], q, z - nz * SG[6], nx, nz, d, 0.35, h, 0.08); if (p > imp) { imp = p; S.racX = x; S.racY = q; S.racZ = z; }
        }
      }
    }
  }

  /* ================================================================== 10. l'air, l'eau, le treuil */

  function air(S, F, r) {
    var x = S.vx, y = S.vy, z = S.vz, a = r[0] * x + r[3] * y + r[6] * z, b = r[1] * x + r[4] * y + r[7] * z, c = r[2] * x + r[5] * y + r[8] * z, n, s = F.scx, X = 0.06 * r[1], Y = 0.06 * r[4], Z = 0.06 * r[7];
    n = -0.5 * RHO * sqrt(a * a + b * b + c * c);
    a *= n * s * 1.7; b *= n * s * 1.9; c *= n * s;
    pousser(S, r[0] * a + r[1] * b + r[2] * c, r[3] * a + r[4] * b + r[5] * c, r[6] * a + r[7] * b + r[8] * c, X, Y, Z);
  }

  /* poussée d'Archimède (les gros pneus flottent), traînée, courant ; la prise d'air finit par boire */
  function eau(v, S, K, F, r, h) {
    var H = S.eauY, i, d, f, k, x, y, z, vx, vy, vz, n, E = F.eau, cx = S.cour.x, cz = S.cour.z, som = 0, X, Y, Z, a, b, c;
    S.prof = 0;
    if (S.pilote || S.vivant || S.noye > 0) {                                /* la prise d'air */
      y = S.gy + r[4] * (E.prise - K.yc) + r[5] * (-0.10 - K.zc);
      if (y < H) { S.tNoye += h; if (S.vivant && S.tNoye > 2) { S.vivant = false; S.noye = 1; dire(v, 'noye', 1, S.gx, y, S.gz); } } else S.tNoye = max(0, S.tNoye - 2 * h);
    }
    if (H < S.gy - 1.6) { for (i = 0; i < 4; i++) S.eauR[i] = 0; S.flotte = 0; return; }
    for (i = 0; i < 4; i++) {
      d = H - (S.hy[i] - K.R[i]); f = borne(d / (2 * K.R[i]), 0, 1); f = f * f * (3 - 2 * f); S.eauR[i] = 7 * f; if (d > S.prof) S.prof = d;
      if (f <= 0) continue;
      k = EAU * G * PI * K.R[i] * K.R[i] * K.W[i] * 0.80 * f; som += k;
      vx = S.Vx[i] - cx; vy = S.Vy[i]; vz = S.Vz[i] - cz; n = sqrt(vx * vx + vy * vy + vz * vz); a = -500 * 0.9 * 2 * K.R[i] * K.W[i] * f * n - 12 * f;
      pousser(S, a * vx, k + a * vy, a * vz, S.rx[i], S.ry[i], S.rz[i]);
    }
    for (i = 0; i < 4; i++) {                                                 /* la coque : quatre flotteurs, et la surface qu'elle oppose */
      x = (i & 1 ? 1 : -1) * F.gabarit.L * 0.19 - K.xc; z = (i & 2 ? 1 : -1) * F.gabarit.l * 0.19 - K.zc; y = F.garde - K.yc; c = E.haut - F.garde;
      Y = r[3] * x + r[4] * y + r[5] * z; d = H - (S.gy + Y); if (d <= 0) continue;
      f = min(1, d / c); y += f * c / 2;
      X = r[0] * x + r[1] * y + r[2] * z; Y = r[3] * x + r[4] * y + r[5] * z; Z = r[6] * x + r[7] * y + r[8] * z;
      k = EAU * G * E.volume / 4 * f; som += k;
      vx = S.vx + r[10] * Z - r[11] * Y - cx; vy = S.vy + r[11] * X - r[9] * Z; vz = S.vz + r[9] * Y - r[10] * X - cz;
      a = r[0] * vx + r[3] * vy + r[6] * vz; b = r[1] * vx + r[4] * vy + r[7] * vz; n = r[2] * vx + r[5] * vy + r[8] * vz;
      a = -f * c * (500 * F.gabarit.l * 0.22 * abs(a) + 60) * a; b = -f * (500 * F.gabarit.L * F.gabarit.l * 0.14 * abs(b) + 90) * b; n = -f * c * (500 * F.gabarit.L * 0.20 * abs(n) + 60) * n;
      pousser(S, r[0] * a + r[1] * b + r[2] * n, k + r[3] * a + r[4] * b + r[5] * n, r[6] * a + r[7] * b + r[8] * n, X, Y, Z);
    }
    S.flotte = min(1, som / (K.M * G));
  }

  /* le câble ne fait que tirer ; il s'enroule à 12 cm/s à vide, 8 à mi-charge, 4 à pleine charge, et l'embrayage patine à la force maximale */
  function treuil(S, K, F, r, h) {
    var T = S.tr, U = F.treuil, w = T.w, x, y, z, X = r[0] * -K.xc + r[1] * (U.y - K.yc) + r[2] * (U.z - K.zc), Y = r[3] * -K.xc + r[4] * (U.y - K.yc) + r[5] * (U.z - K.zc), Z = r[6] * -K.xc + r[7] * (U.y - K.yc) + r[8] * (U.z - K.zc), l, vx, vy, vz, a, f, W, wx = 0, wy = 0, wz = 0, ox, oy, oz;
    if (w) {
      W = w._s; ox = T.bx - W.K.xc; oy = T.by - W.K.yc; oz = T.bz - W.K.zc; rot(W, RB);
      x = RB[0] * ox + RB[1] * oy + RB[2] * oz; y = RB[3] * ox + RB[4] * oy + RB[5] * oz; z = RB[6] * ox + RB[7] * oy + RB[8] * oz;
      wx = W.vx + RB[10] * z - RB[11] * y; wy = W.vy + RB[11] * x - RB[9] * z; wz = W.vz + RB[9] * y - RB[10] * x;
      T.x = W.gx + x + wx * S.dejaT; T.y = W.gy + y + wy * S.dejaT; T.z = W.gz + z + wz * S.dejaT; S.dejaT += h; ox = x; oy = y; oz = z;
    }
    x = T.x - (S.gx + X); y = T.y - (S.gy + Y); z = T.z - (S.gz + Z); l = sqrt(x * x + y * y + z * z) || 1e-6; x /= l; y /= l; z /= l;
    if (S.o.treuil > 0) T.L -= 0.125 * (1 - 0.70 * min(1, T.F / U.force)) * h; else if (S.o.treuil < 0) T.L += 0.22 * h;
    T.L = borne(T.L, 0.35, U.cable + 25);
    f = 0; a = l - T.L;
    if (a > 0) {
      vx = S.vx + r[10] * Z - r[11] * Y - wx; vy = S.vy + r[11] * X - r[9] * Z - wy; vz = S.vz + r[9] * Y - r[10] * X - wz;
      f = 130000 * a - 5200 * (vx * x + vy * y + vz * z); if (f < 0) f = 0;
      if (f > U.force) { T.L = l - U.force / 130000; f = U.force; T.patine = 0.2; }
      pousser(S, f * x, f * y, f * z, X, Y, Z);
      if (w) { W.jx -= f * x * h; W.jy -= f * y * h; W.jz -= f * z * h; W.ix -= (oy * z - oz * y) * f * h; W.iy -= (oz * x - ox * z) * f * h; W.iz -= (ox * y - oy * x) * f * h; }
    }
    T.F += (f - T.F) * min(1, h / 0.03); T.d = l; T.patine = max(0, T.patine - h);
    if (l > U.cable + 26) S.tr = null;
  }

  var ROT = f64(12), RB = f64(12);
  /* matrice de rotation caisse → monde (par lignes), puis vitesse de rotation dans le monde */
  function rot(S, r) {
    var x = S.qx, y = S.qy, z = S.qz, w = S.qw;
    r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y - z * w); r[2] = 2 * (x * z + y * w);
    r[3] = 2 * (x * y + z * w); r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z - x * w);
    r[6] = 2 * (x * z - y * w); r[7] = 2 * (y * z + x * w); r[8] = 1 - 2 * (x * x + y * y);
    r[9] = r[0] * S.wx + r[1] * S.wy + r[2] * S.wz; r[10] = r[3] * S.wx + r[4] * S.wy + r[5] * S.wz; r[11] = r[6] * S.wx + r[7] * S.wy + r[8] * S.wz;
  }

  /* ================================================================== 11. six inconnues : Cholesky */

  function factoriser(M, L) {
    var i, j, k, s;
    for (i = 0; i < 6; i++) for (j = 0; j <= i; j++) {
      s = M[i * 6 + j]; for (k = 0; k < j; k++) s -= L[i * 6 + k] * L[j * 6 + k];
      if (i === j) L[i * 7] = sqrt(s > 1e-6 ? s : 1e-6); else L[i * 6 + j] = s / L[j * 7];
    }
  }
  function descendre6(L, b, x) {
    var i, k, s;
    for (i = 0; i < 6; i++) { s = b[i]; for (k = 0; k < i; k++) s -= L[i * 6 + k] * x[k]; x[i] = s / L[i * 7]; }
    for (i = 5; i >= 0; i--) { s = x[i]; for (k = i + 1; k < 6; k++) s -= L[k * 6 + i] * x[k]; x[i] = s / L[i * 7]; }
  }

  /* ================================================================== 12. la suspension, le pilote */

  var FS = f64(3);                                                       /* force du ressort et de l'amortisseur, raideur et amortissement à traiter de façon implicite */
  function ressort(S, K, i) {
    var s = S.s[i], d = S.sd[i], k = K.k[i], H = K.haut[i], B = K.bas[i], f = K.Fs0[i] + k * s, kd = k, c, a, x;
    if (s > 0) { f += 0.40 * k * s * s / H; kd += 0.80 * k * s / H; }
    if (f < 0) { f = 0; kd = 0; }                                            /* ressort détendu : il ne tire pas */
    if (K.arb[i] > 0) { f += K.arb[i] * (s - S.s[i ^ 1]); kd += K.arb[i]; }
    x = s - 0.66 * H; if (x > 0) { a = 30 * K.Fs0[i] / (H * H); f += a * x * x; kd += 2 * a * x; if (s > H) { x = s - H; f += 260 * K.Fs0[i] * x; kd += 260 * K.Fs0[i]; } }      /* butée de caoutchouc, puis métal */
    x = B + 0.012 - s; if (x > 0) { f -= 95 * K.Fs0[i] * x; kd += 95 * K.Fs0[i]; }
    /* amortisseur : ferme à basse vitesse, il s'ouvre au-delà de 25 cm/s */
    a = abs(d); c = d > 0 ? K.cc[i] : K.cd[i]; if (a > 0.25) c *= (0.25 + (a - 0.25) * 0.42) / a;
    if (s > H - 0.02 || s < B + 0.02) c += 0.9 * K.cd[i];
    FS[0] = f; FS[1] = kd; FS[2] = c;
  }

  /* la posture suit l'ordre comme un corps : jamais d'à-coup (deuxième ordre), et pas plus vite qu'un pilote ne bouge */
  function posture(S, h) {
    var O = S.o, w = 9, a, b;
    b = O.avant; a = w * w * (b - S.la) - 2 * w * S.lav; a = borne(a, -30, 30); S.laa = a; S.lav = borne(S.lav + h * a, -3.2, 3.2); S.la += h * S.lav;
    b = O.cote; a = w * w * (b - S.lc) - 2 * w * S.lcv; a = borne(a, -30, 30); S.lca = a; S.lcv = borne(S.lcv + h * a, -3.2, 3.2); S.lc += h * S.lcv;
    b = O.debout; a = w * w * (b - S.ld) - 2 * w * S.ldv; a = borne(a, -34, 34); S.lda = a; S.ldv = borne(S.ldv + h * a, -3.6, 3.6); S.ld += h * S.ldv;
  }

  /* ================================================================== 13. un sous-pas */

  var GJ = f64(5 * 6), QJ = f64(5), MJ = f64(5), MB = f64(4), BI = f64(3);

  /* accélération qui reste à une masse portée par une caisse qui tourne : ω × (ω × r) + 2 ω × v relative */
  function biais(S, x, y, z, vx, vy, vz) {
    var a = S.wx, b = S.wy, c = S.wz, p = b * z - c * y + 2 * vx, q = c * x - a * z + 2 * vy, s = a * y - b * x + 2 * vz;
    /* ω × (ω × r + 2 v) */
    BI[0] = b * s - c * q; BI[1] = c * p - a * s; BI[2] = a * q - b * p;
  }

  function sousPas(v) {
    var S = v._s, K = S.K, F = S.F, O = S.o, h = K.h, r = ROT, i, j, k, a, b, c, d, x, y, z, m, q, n, up;
    rot(S, r); up = r[4]; S.up = up;
    S.vav = -(S.vx * r[2] + S.vy * r[5] + S.vz * r[8]);
    commander(v, S, K, F, h); posture(S, h);

    /* ---- direction : au plus 4,5 rad/s ; la roue intérieure braque davantage ; la chasse couche un peu les roues dans le virage */
    S.bra = vers(S.bra, O.direction * K.braquage, 4.5 * h);
    a = tan(S.bra) / K.L; b = 0.7 * F.voies[0];
    S.delta[0] = atan(a * K.L / (1 + a * b)); S.delta[1] = atan(a * K.L / (1 - a * b));

    /* ---- les roues : où elles sont, comment elles bougent */
    for (i = 0; i < 4; i++) {
      x = K.px[i]; y = K.py[i] + K.uy[i] * S.s[i]; z = K.pz[i] + K.uz[i] * S.s[i];
      a = r[0] * x + r[1] * y + r[2] * z; b = r[3] * x + r[4] * y + r[5] * z; c = r[6] * x + r[7] * y + r[8] * z;
      S.rx[i] = a; S.ry[i] = b; S.rz[i] = c; S.hx[i] = S.gx + a; S.hy[i] = S.gy + b; S.hz[i] = S.gz + c;
      d = S.sd[i]; y = d * K.uy[i]; z = d * K.uz[i];
      S.Vx[i] = S.vx + r[10] * c - r[11] * b + r[1] * y + r[2] * z; S.Vy[i] = S.vy + r[11] * a - r[9] * c + r[4] * y + r[5] * z; S.Vz[i] = S.vz + r[9] * b - r[10] * a + r[7] * y + r[8] * z;
      if (i < 2) { d = sin(S.delta[i]); x = cos(S.delta[i]); y = -d * sin(K.chasse); z = d * cos(K.chasse); } else { x = 1; y = z = 0; }
      S.ax[i] = r[0] * x + r[1] * y + r[2] * z; S.ay[i] = r[3] * x + r[4] * y + r[5] * z; S.az[i] = r[6] * x + r[7] * y + r[8] * z;
      S.wa[i] = r[9] * S.ax[i] + r[10] * S.ay[i] + r[11] * S.az[i];
      pneu(S, K, i); prise(S, K, i, h, r);
    }

    /* ---- moteur, transmission, freins ; puis les forces au sol */
    transmission(S, K, F, h);
    S.Px = S.Py = S.Pz = S.Mx = S.My = S.Mz = 0; n = 0;
    for (i = 0; i < 4; i++) {
      tirer(S, K, i, h); terre(S, K, i, h);
      if (S.touche[i]) n++;
      S.Px += S.fx[i]; S.Py += S.fy[i]; S.Pz += S.fz[i];
      S.Mx += S.mx[i] + S.ry[i] * S.fz[i] - S.rz[i] * S.fy[i]; S.My += S.my[i] + S.rz[i] * S.fx[i] - S.rx[i] * S.fz[i]; S.Mz += S.mz[i] + S.rx[i] * S.fy[i] - S.ry[i] * S.fx[i];
    }
    S.auSol = n;

    /* ---- la caisse : sol, air, eau, câble, tractions venues d'ailleurs */
    S.Ec = 0; a = plaques(S, K, r, h); b = points(S, K, r, h); S.appuiC = a + b;
    air(S, F, r);
    if (S.nBu) buissons(S);
    if (S.eauY > -1e8 || S.tNoye > 0 || S.prof > 0 || S.flotte > 0) eau(v, S, K, F, r, h);      /* une fois encore en sortant : il sèche */
    if (S.tr) treuil(S, K, F, r, h);
    if (S.tirX || S.tirY || S.tirZ) { S.Px += S.tirX; S.Py += S.tirY; S.Pz += S.tirZ; S.Mx += S.tirA; S.My += S.tirB; S.Mz += S.tirC; }

    /* ---- les équations, dans le repère de la caisse */
    var M = S.M6, B6 = S.b6, A6 = S.a6, nj = 0, mt, sx, sy, sz, xx, yy, zz, xy, xz, yz, g0 = -G * r[3], g1 = -G * r[4], g2 = -G * r[5], fx, fy, fz, mx, my, mz, uy, uz, e, Mo = F.moteur.inertie;
    fx = r[0] * S.Px + r[3] * S.Py + r[6] * S.Pz; fy = r[1] * S.Px + r[4] * S.Py + r[7] * S.Pz; fz = r[2] * S.Px + r[5] * S.Py + r[8] * S.Pz;
    mx = r[0] * S.Mx + r[3] * S.My + r[6] * S.Mz; my = r[1] * S.Mx + r[4] * S.My + r[7] * S.Mz; mz = r[2] * S.Mx + r[5] * S.My + r[8] * S.Mz;
    /* caisse */
    m = K.ms; x = K.xs; y = K.ys; z = K.zs; mt = m; sx = m * x; sy = m * y; sz = m * z;
    xx = K.Ix + m * (y * y + z * z); yy = K.Iy + m * (x * x + z * z); zz = K.Iz + m * (x * x + y * y); xy = -m * x * y; xz = -m * x * z; yz = -m * y * z;
    biais(S, x, y, z, 0, 0, 0); a = m * BI[0]; b = m * BI[1]; c = m * BI[2]; fx -= a; fy -= b; fz -= c; mx -= y * c - z * b; my -= z * a - x * c; mz -= x * b - y * a;
    mx -= (K.Iz - K.Iy) * S.wy * S.wz; my -= (K.Ix - K.Iz) * S.wz * S.wx; mz -= (K.Iy - K.Ix) * S.wx * S.wy;
    /* roues : chacune sa course, ou une seule pour un pont rigide */
    for (i = 0; i < 4; i++) {
      uy = K.uy[i]; uz = K.uz[i]; m = K.mw[i]; x = K.px[i]; y = K.py[i] + uy * S.s[i]; z = K.pz[i] + uz * S.s[i]; d = S.sd[i];
      mt += m; sx += m * x; sy += m * y; sz += m * z;
      xx += m * (y * y + z * z); yy += m * (x * x + z * z); zz += m * (x * x + y * y); xy -= m * x * y; xz -= m * x * z; yz -= m * y * z;
      biais(S, x, y, z, 0, uy * d, uz * d); a = m * BI[0]; b = m * BI[1]; c = m * BI[2]; fx -= a; fy -= b; fz -= c; mx -= y * c - z * b; my -= z * a - x * c; mz -= x * b - y * a;
      ressort(S, K, i);
      /* le long de la course : le sol, le poids, le ressort */
      e = (r[1] * uy + r[2] * uz) * S.fx[i] + (r[4] * uy + r[5] * uz) * S.fy[i] + (r[7] * uy + r[8] * uz) * S.fz[i] + m * (g1 * uy + g2 * uz) - uy * b - uz * c - FS[0] - (FS[2] + h * FS[1]) * d;
      if (K.arm && i > 1) e += -S.bf[i] * K.arm - S.Td[i] * 1.36;                 /* bras oscillant : le frein l'écrase, la chaîne le détend */
      if (K.pontRigide && i === 3) j = nj - 1; else { j = nj++; for (k = 0; k < 6; k++) GJ[j * 6 + k] = 0; QJ[j] = 0; MJ[j] = 0; }
      k = j * 6; GJ[k + 1] += m * uy; GJ[k + 2] += m * uz; GJ[k + 3] += m * (y * uz - z * uy); GJ[k + 4] -= m * x * uz; GJ[k + 5] += m * x * uy;
      QJ[j] += e; MJ[j] += m + h * (FS[2] + h * FS[1]);
      /* inertie des roues qui tournent : gaz en l'air, le nez monte ; et l'effet de toupie */
      if (i < 2) { d = sin(S.delta[i]); a = cos(S.delta[i]); b = -d * sin(K.chasse); c = d * cos(K.chasse); } else { a = 1; b = c = 0; }
      d = K.Iw[i] * S.omd[i]; e = K.Iw[i] * S.om[i];
      mx += d * a + e * (S.wy * c - S.wz * b); my += d * b + e * (S.wz * a - S.wx * c); mz += d * c + e * (S.wx * b - S.wy * a);
    }
    mx += Mo * S.wmd; my += Mo * S.wm * S.wz; mz -= Mo * S.wm * S.wy;
    /* pilote : sur sa selle, ou debout sur ses jambes, qui amortissent */
    if (S.pilote && K.mr > 0) {
      m = K.mr; x = K.rx + 0.26 * S.lc; y = K.ry + S.pr + 0.24 * S.ld; z = K.rz - 0.28 * S.la - 0.05 * S.ld;
      mt += m; sx += m * x; sy += m * y; sz += m * z;
      xx += m * (y * y + z * z); yy += m * (x * x + z * z); zz += m * (x * x + y * y); xy -= m * x * y; xz -= m * x * z; yz -= m * y * z;
      biais(S, x, y, z, 0.26 * S.lcv, S.prv + 0.24 * S.ldv, -0.28 * S.lav - 0.05 * S.ldv);
      a = m * (BI[0] + 0.26 * S.lca); b = m * (BI[1] + 0.24 * S.lda); c = m * (BI[2] - 0.28 * S.laa - 0.05 * S.lda);
      fx -= a; fy -= b; fz -= c; mx -= y * c - z * b; my -= z * a - x * c; mz -= x * b - y * a;
      q = borne(S.ld, 0, 1); k = m * (270 - 195 * q); d = m * (12 + 1 * q);
      e = -k * S.pr - d * S.prv + m * G; if (S.pr < -0.05 - 0.17 * q) { e -= m * 1800 * (S.pr + 0.05 + 0.17 * q); k += m * 1800; } else if (S.pr > 0.05) { e -= m * 700 * (S.pr - 0.05); k += m * 700; }
      if (e < -4 * m) { e = -4 * m; k = 0; }                                    /* il se tient au guidon, sans plus */
      j = nj++; q = j * 6; GJ[q] = 0; GJ[q + 1] = m; GJ[q + 2] = 0; GJ[q + 3] = -m * z; GJ[q + 4] = 0; GJ[q + 5] = m * x;
      QJ[j] = m * g1 - b + e - h * k * S.prv; MJ[j] = m + h * (d + h * k);
    }
    /* poids */
    fx += mt * g0; fy += mt * g1; fz += mt * g2; mx += sy * g2 - sz * g1; my += sz * g0 - sx * g2; mz += sx * g1 - sy * g0;
    /* matrice (triangle bas) */
    M[0] = M[7] = M[14] = mt; M[6] = M[12] = M[13] = 0;
    M[18] = 0; M[19] = -sz; M[20] = sy; M[24] = sz; M[25] = 0; M[26] = -sx; M[30] = -sy; M[31] = sx; M[32] = 0;
    M[21] = xx; M[27] = xy; M[28] = yy; M[33] = xz; M[34] = yz; M[35] = zz;
    B6[0] = fx; B6[1] = fy; B6[2] = fz; B6[3] = mx; B6[4] = my; B6[5] = mz;
    for (j = 0; j < nj; j++) { q = j * 6; a = 1 / MJ[j]; for (i = 0; i < 6; i++) { b = GJ[q + i] * a; if (b === 0) continue; B6[i] -= b * QJ[j]; for (k = 0; k <= i; k++) M[i * 6 + k] -= b * GJ[q + k]; } }
    factoriser(M, S.L6); descendre6(S.L6, B6, A6);

    /* ---- vitesses, puis positions */
    a = A6[0]; b = A6[1]; c = A6[2]; x = r[0] * a + r[1] * b + r[2] * c; y = r[3] * a + r[4] * b + r[5] * c; z = r[6] * a + r[7] * b + r[8] * c;
    S.alat += ((a - g0) / G - S.alat) * h / 0.05; S.along += (-(c - g2) / G - S.along) * h / 0.05; S.avert += ((b - g1) / G - S.avert) * h / 0.05;
    var ox = S.vx, oy = S.vy, oz = S.vz, o3 = S.wx, o4 = S.wy, o5 = S.wz;
    S.vx += h * x; S.vy += h * y; S.vz += h * z; S.wx += h * A6[3]; S.wy += h * A6[4]; S.wz += h * A6[5];
    if (S.nTr || S.nMu) {
      x = S.vx; y = S.vy; z = S.vz; obstacles(S, K, r, h); x -= S.vx; y -= S.vy; z -= S.vz; a = sqrt(x * x + y * y + z * z);
      /* un choc dure plusieurs sous-pas : on le dit une fois, trois centièmes après, avec tout ce qu'il a absorbé */
      if (a > 0.02 && (S.tChoc > 0.25 || S.tChoc > 0.034 && a > 2 * S.vChoc)) S.tChoc = S.vChoc = 0;
      if (S.tChoc < 0.034) { S.vChoc += a; if (S.vChoc > 5) S.ej = true; if (S.tChoc + h >= 0.034 && S.vChoc > 0.3) dire(v, 'choc', S.vChoc, S.racX, S.racY, S.racZ); }
      /* l'impulsion reçue entraîne aussi les courses */
      x = (S.vx - ox) / h; y = (S.vy - oy) / h; z = (S.vz - oz) / h;
      A6[0] = r[0] * x + r[3] * y + r[6] * z; A6[1] = r[1] * x + r[4] * y + r[7] * z; A6[2] = r[2] * x + r[5] * y + r[8] * z; A6[3] = (S.wx - o3) / h; A6[4] = (S.wy - o4) / h; A6[5] = (S.wz - o5) / h;
    }
    for (j = 0; j < nj; j++) {
      q = j * 6; a = QJ[j]; for (i = 0; i < 6; i++) a -= GJ[q + i] * A6[i]; a = a / MJ[j] * h;
      if (S.pilote && K.mr > 0 && j === nj - 1) { S.prv = borne(S.prv + a, -6, 6); S.pr = borne(S.pr + h * S.prv, -0.3, 0.16); if (S.pr >= 0.16 && S.prv > 0 || S.pr <= -0.3 && S.prv < 0) S.prv = 0; continue; }
      i = j; b = S.sd[i] + a; if (b > 9) b = 9; else if (b < -9) b = -9;
      c = S.s[i] + h * b; if (c > K.haut[i] + 0.03) { c = K.haut[i] + 0.03; if (b > 0) b = 0; } else if (c < K.bas[i] - 0.02) { c = K.bas[i] - 0.02; if (b < 0) b = 0; }
      S.sd[i] = b; S.s[i] = c; if (K.pontRigide && i === 2) { S.sd[3] = b; S.s[3] = c; }
    }
    if (S.pose >= 1) { a = S.pose > 1 ? 0 : 0.92; S.vx *= a; S.vz *= a; S.wy *= a; S.vy *= 0.94; S.wx *= 0.94; S.wz *= 0.94; }
    else { S.wx = borne(S.wx, -14, 14); S.wy = borne(S.wy, -14, 14); S.wz = borne(S.wz, -14, 14); }
    S.gx += h * S.vx; S.gy += h * S.vy; S.gz += h * S.vz;
    tourner(S, h);
    for (i = 0; i < 4; i++) { S.ang[i] += h * S.om[i]; if (S.ang[i] > 2000 * PI) S.ang[i] -= 2000 * PI; else if (S.ang[i] < -2000 * PI) S.ang[i] += 2000 * PI; }
    suivre(v, S, K, h);
  }

  function tourner(S, h) {
    var x = S.qx, y = S.qy, z = S.qz, w = S.qw, a = S.wx * h / 2, b = S.wy * h / 2, c = S.wz * h / 2, l;
    S.qx = x + w * a + y * c - z * b; S.qy = y + w * b + z * a - x * c; S.qz = z + w * c + x * b - y * a; S.qw = w - x * a - y * b - z * c;
    l = 1 / sqrt(S.qx * S.qx + S.qy * S.qy + S.qz * S.qz + S.qw * S.qw);
    S.qx *= l; S.qy *= l; S.qz *= l; S.qw *= l;
  }

  /* ================================================================== 14. les organes obéissent, chacun à son rythme */

  /* sens de marche, gammes, crabots, rapports, moteur qui cale ou repart. Rien de tout cela ne dépend de la cadence de l'image */
  function commander(v, S, K, F, h) {
    var O = S.o, B = F.boite, lent = abs(S.vav) < 1.3, tr = S.wm * TR, k, a, b, n;
    S.tPasse += h;
    /* marche avant, arrière, point mort : seulement presque à l'arrêt */
    k = O.neutre ? 0 : O.arriere ? -1 : 1;
    if (k !== S.marche && (k === 0 || lent)) { if (!K.cvt) S.tPasse = 0; S.marche = k; S.rapport = S.cible = 1; }
    k = O.L && B.gammeL > 1 ? 'L' : 'H';
    if (k !== S.gamme && lent) S.gamme = k;
    /* les quatre roues s'engagent en marche ; les blocages, seulement au-dessous de 30 km/h */
    a = abs(S.vav) < 8.33;
    S.e4 = vers(S.e4, K.quatre && O.mode > 0 ? 1 : 0, h / 0.28);
    S.eAv = vers(S.eAv, K.quatre && F.blocageAv && O.mode > 1 && S.e4 > 0.5 && (a || S.eAv > 0) ? 1 : 0, h / 0.32);
    if (F.pontAr === 'bloquable') S.eAr = vers(S.eAr, O.bAr && (a || S.eAr > 0) ? 1 : 0, h / 0.32);
    /* boîte à rapports : on coupe, on passe, on reprend */
    if (!K.cvt && S.marche > 0) {
      n = B.rapports.length; b = S.gaz;
      if (O.auto) {
        if (S.tPasse > B.duree + 0.30 && S.air < 0.1) {
          if (tr > 4300 + 4600 * pow(b, 1.3) && S.rapport < n && b > 0.03) { S.cible = S.rapport + 1; S.tPasse = 0; }
          else {                                                              /* en rétrogradant, c'est la vitesse du véhicule qui compte : une roue bloquée ne trompe pas la boîte */
            k = max(tr, 0.95 * S.vav / K.R[2] * B.rapports[S.rapport - 1] * B.pont * TR);
            if (k < 2500 + 2700 * b + 1500 * O.freins && S.rapport > 1) { S.cible = S.rapport - 1; S.tPasse = 0; }
          }
        }
      } else if (O.passe && S.tPasse > B.duree * 0.7) { k = borne(S.rapport + O.passe, 1, n); if (k !== S.rapport) { S.cible = k; S.tPasse = 0; } }
      if (S.cible !== S.rapport && S.tPasse > B.duree * 0.45) S.rapport = S.cible;
    }
    O.passe = 0;
    S.parc = O.parking && abs(S.vav) < 0.5;
    /* couché, l'huile n'arrive plus : le moteur se coupe ; il repart une fois sur ses roues, et sorti de l'eau */
    if (S.vivant) {
      S.tChute = S.up < 0.2 ? S.tChute + h : 0;
      if (S.tChute > 1.5) { S.vivant = false; S.relance = 0; dire(v, 'cale', 1, S.gx, S.gy, S.gz); }
      S.noye = max(0, S.noye - h / 8);
    } else {
      S.relance = S.up > 0.35 && S.tNoye <= 0 && S.pilote ? S.relance + h : 0;            /* pilote tombé : le coupe-circuit reste tiré */
      if (S.relance > (S.noye > 0 ? 3 : 1.2)) { S.vivant = true; S.relance = 0; S.tChute = 0; }
    }
  }

  /* ce qui vient de se passer : vols, chocs, chutes, enlisement */
  function suivre(v, S, K, h) {
    var i, a, b, c, sol = S.auSol > 0 || S.appuiC > 0, O = S.o;
    S.tChoc += h;
    /* ---- en l'air, puis la réception */
    if (!sol) {
      if (S.air <= 0) S.vSaut = S.vy;
      S.air += h;
      if (S.air > 0.16 && !S.dansAir) { S.dansAir = true; dire(v, 'saut', max(0, S.vSaut), S.gx, S.gy, S.gz); }
    } else {
      if (S.dansAir) {
        a = 0; b = -1; for (i = 0; i < 4; i++) if (S.touche[i]) { c = -(S.Vx[i] * S.nx[i] + S.Vy[i] * S.ny[i] + S.Vz[i] * S.nz[i]); if (c > a) { a = c; b = i; } }
        if (b < 0) a = max(0, -S.vy);
        dire(v, 'reception', a, b < 0 ? S.racX : S.px[b], b < 0 ? S.racY : S.py[b], b < 0 ? S.racZ : S.pz[b], b, S.air);
      }
      S.dansAir = false; S.air = 0;
    }
    /* ---- la caisse touche : ce que le contact a absorbé de vitesse dans ses cinq premiers centièmes */
    if (S.appuiC > 0) {
      if (S.dTouche > 0.18) { S.vTouche = 0; S.tTouche = 0; }
      S.dTouche = 0; S.vTouche += S.appuiC / K.M * h; a = S.tTouche; S.tTouche += h;
      if (a < 0.05 && S.tTouche >= 0.05 && S.vTouche > 0.55) dire(v, 'touche', S.vTouche - 0.49, S.racX, S.racY, S.racZ);
    } else S.dTouche += h;
    S.frotte *= 1 - h / 0.06; S.racle = 0;
    /* ---- une jante talonne */
    for (i = 0; i < 4; i++) {
      S.tRoue[i] += h;
      if (S.touche[i] && S.N[i] > 5.5 * K.N0[i] && S.tRoue[i] > 0.35 && !S.pose) { S.tRoue[i] = 0; dire(v, 'choc', S.N[i] / K.N0[i] * 0.25, S.px[i], S.py[i], S.pz[i], i); }
    }
    /* ---- le pilote : on ne tient plus sur un quad couché, ni dans un choc trop fort */
    if (S.pilote && K.mr > 0 && !S.pose) {
      if (S.ej || S.up < 0.16) { S.pilote = S.vivant = S.ej = false; S.prv = 0; dire(v, 'ejecte', sqrt(S.vx * S.vx + S.vy * S.vy + S.vz * S.vz), S.gx, S.gy + 0.4, S.gz); }
    }
    /* ---- couché */
    if (S.up < 0.42) { S.tRetourne += h; if (S.tRetourne > 1 && !S.ditRetourne) { S.ditRetourne = true; dire(v, 'retourne', 1, S.gx, S.gy, S.gz); } }
    else if (S.up > 0.6) { S.tRetourne = 0; S.ditRetourne = false; }
    /* ---- planté : des gaz, des roues qui tournent, et l'on ne va nulle part */
    if ((S.gx - S.ddx) * (S.gx - S.ddx) + (S.gz - S.ddz) * (S.gz - S.ddz) > 0.25) { S.ddx = S.gx; S.ddz = S.gz; S.tPlante = 0; S.plante = false; }
    else if ((O.gaz > 0.25 || max(S.pat[0], S.pat[1], S.pat[2], S.pat[3]) > 0.5) && S.vivant && S.marche !== 0) { S.tPlante += h; if (S.tPlante > 2.5 && !S.plante) { S.plante = true; dire(v, 'plante', 1, S.gx, S.gy, S.gz); } }
    /* ---- ce que l'image et le son lisent, lissé */
    for (i = 0; i < 4; i++) {
      a = S.om[i] * K.R[i]; b = S.vl[i]; c = a * (S.marche < 0 ? -1 : 1) - b * (S.marche < 0 ? -1 : 1);
      c = borne((c - 0.25) / (0.8 + 0.5 * abs(b)), 0, 1); S.pat[i] += (c - S.pat[i]) * min(1, h / 0.06);
      a = max(abs(b), 0.8); S.derive[i] += (atan2(S.vt[i], a) - S.derive[i]) * min(1, h / 0.05);
    }
    a = -(S.Ft[0] + S.Ft[1]) * (0.75 * K.R[0] * K.chasse + 0.018) + (S.Fl[0] - S.Fl[1]) * 0.045;
    a = borne(a / (K.N0[0] * 0.075), -1, 1); S.effort = nb(S.effort, 0) + (a - nb(S.effort, 0)) * min(1, h / 0.03);
  }

  /* arbres, buissons, murs, eau du voisinage : relus dix fois par seconde */
  function voisinage(S, K, h) {
    var sol = S.sol, r, i, j, a, b, P, n = 0, dx, dz, d;
    S.tVois -= h;
    if (S.tVois <= 0) {
      S.tVois = 0.1; r = K.rayon + 0.6 + 0.12 * sqrt(S.vx * S.vx + S.vz * S.vz);
      S.nTr = sol.troncs ? sol.troncs(S.gx, S.gz, r, S.troncs) : 0; S.nMu = sol.murs ? sol.murs(S.gx, S.gz, r, S.murs) : 0;
      if (sol.plantesDe && !K.leger) {
        for (a = floor((S.gx - r - sol.x0) / 32); a <= floor((S.gx + r - sol.x0) / 32); a++) for (b = floor((S.gz - r - sol.z0) / 32); b <= floor((S.gz + r - sol.z0) / 32); b++) {
          P = sol.plantesDe(a, b);
          if (P) for (i = 0; i < P.n && n < 12; i++) {
            if (P.essence[i] < 8 || P.h[i] < 0.35) continue;
            dx = P.x[i] - S.gx; dz = P.z[i] - S.gz; d = r + P.r[i]; if (dx * dx + dz * dz > d * d) continue;
            S.bux[n] = P.x[i]; S.buz[n] = P.z[i]; S.bur[n] = P.r[i]; S.buh[n] = P.essence[i] > 11 ? 0.35 * P.h[i] : P.h[i]; n++;
          }
        }
      }
      for (j = 0; j < S.nTr; j++) if (S.troncs[j].essence > 7 && n < 12) { P = S.troncs[j]; S.bux[n] = P.x; S.buz[n] = P.z; S.bur[n] = max(P.r, 0.4); S.buh[n] = nb(P.h, 1); n++; }
      S.nBu = n;
    }
    S.tEau -= h;
    if (S.tEau <= 0) {
      S.tEau = 1 / 30; a = sol.eau ? sol.eau(S.gx, S.gz) : -1e9; S.eauY = a - a === 0 ? a : -1e9;
      if (S.eauY > -1e8 && sol.courant) sol.courant(S.gx, S.gz, S.cour);
    }
  }

  /* un buisson plie et retient, sans jamais arrêter */
  function buissons(S) {
    var i, dx, dz, d, v = sqrt(S.vx * S.vx + S.vz * S.vz), f;
    if (v < 0.05) return;
    for (i = 0; i < S.nBu; i++) {
      dx = S.bux[i] - S.gx; dz = S.buz[i] - S.gz; d = S.bur[i] + 0.75 - sqrt(dx * dx + dz * dz); if (d <= 0) continue;
      f = 330 * min(1, d / 0.8) * min(1.6, S.buh[i]) * min(1, v / 0.6) * (1 + 0.05 * v) / v;
      pousser(S, -f * S.vx, 0, -f * S.vz, 0, 0.05, 0);
    }
  }

  /* ================================================================== 15. poser, avancer, publier */

  function lire(S, o) {
    var O = S.o, p;
    if (!o || typeof o !== 'object') {                                      /* laissé seul : il freine, puis se tient */
      O.gaz = 0; O.freins = abs(S.vav) > 0.5 ? 0.45 : 1; O.parking = true; O.arriere = S.marche < 0; O.neutre = false; O.treuil = 0; O.passe = 0; O.direction = 0;
      return;
    }
    O.direction = borne(nb(o.direction, 0), -1, 1); O.gaz = part(o.gaz); O.freins = part(o.freins);
    O.arriere = !!o.arriere; O.neutre = !!o.neutre; O.parking = !!o.parking;
    O.mode = o.mode === 'bloque' ? 2 : o.mode === '4rm' ? 1 : 0; O.bAr = !!o.blocageAr; O.L = o.gamme === 'L';
    O.treuil = o.treuil > 0 ? 1 : o.treuil < 0 ? -1 : 0;
    p = o.penche; O.avant = p ? borne(nb(p.avant, 0), -1, 1) : 0; O.cote = p ? borne(nb(p.cote, 0), -1, 1) : 0; O.debout = part(o.debout);
    O.auto = o.boite !== 'manuelle'; O.passe = 0;
    if (o.monter && !S.mPrec) O.passe = 1; else if (o.descendre && !S.dPrec) O.passe = -1;
    S.mPrec = !!o.monter; S.dPrec = !!o.descendre;
  }

  function garder(S, P) {
    var i;
    P[0] = S.gx; P[1] = S.gy; P[2] = S.gz; P[3] = S.qx; P[4] = S.qy; P[5] = S.qz; P[6] = S.qw;
    for (i = 0; i < 4; i++) { P[7 + i] = S.s[i]; P[11 + i] = S.ang[i]; }
    P[15] = S.delta[0]; P[16] = S.delta[1]; P[17] = S.la; P[18] = S.lc; P[19] = S.ld; P[20] = S.pr;
  }

  function sain(S) {
    var a = S.gx + S.gy + S.gz + S.qx + S.qy + S.qz + S.qw + S.vx + S.vy + S.vz + S.wx + S.wy + S.wz + S.wm + S.ws + S.cvt + S.pr + S.prv, i;
    for (i = 0; i < 4; i++) a += S.s[i] + S.sd[i] + S.om[i] + S.zx[i] + S.zy[i] + S.e[i] + S.qs[i] + S.niv[i];
    return a - a === 0 && abs(S.vx) + abs(S.vy) + abs(S.vz) < 400;
  }

  /* tout ce qui a une mémoire repart de zéro */
  function vider(S, K) {
    var i;
    S.vx = S.vy = S.vz = S.wx = S.wy = S.wz = 0;
    for (i = 0; i < 4; i++) { S.s[i] = S.sd[i] = S.om[i] = S.omd[i] = S.zx[i] = S.zy[i] = S.qs[i] = S.e[i] = S.ec[i] = S.dc[i] = S.zc[i] = S.fondu[i] = S.niv[i] = S.gli[i] = S.slip[i] = S.pat[i] = S.derive[i] = S.delta[i] = S.Td[i] = S.bf[i] = S.vl[i] = S.vt[i] = S.mur[i] = S.rl[i] = S.rf[i] = S.rb[i] = S.rv[i] = S.eauR[i] = S.tRoue[i] = 0; }
    for (i = 0; i < K.nl; i++) S.ltx[i] = S.ltz[i] = 0;
    for (i = 0; i < K.np; i++) S.pgap[i] = S.ptx[i] = S.pty[i] = S.ptz[i] = 0;
    for (i = 0; i < 16; i++) S.flx[i] = S.fly[i] = S.flz[i] = 0;
    S.la = S.lc = S.ld = S.lav = S.lcv = S.ldv = S.laa = S.lca = S.lda = S.pr = S.prv = 0;
    S.bra = 0; S.wmd = 0; S.gaz = 0; S.air = 0; S.dansAir = false; S.tRetourne = 0; S.ditRetourne = false; S.tPlante = 0; S.plante = false; S.lgap = 0; S.tVois = S.tEau = 0;
    S.eauY = -1e9; S.prof = S.flotte = S.tNoye = S.noye = 0; S.vivant = true; S.relance = 0; S.tChute = 0; S.pilote = true; S.tChoc = 9; S.dTouche = 9; S.frotte = 0; S.effort = 0; S.dose = 1; S.nl = 0;
    S.tirX = S.tirY = S.tirZ = S.tirA = S.tirB = S.tirC = S.ix = S.iy = S.iz = S.jx = S.jy = S.jz = 0;
  }

  /* attitude donnée par ses axes : droite r, dos b (repère direct : haut = b × r) */
  function orienter(S, rx, ry, rz, bx, by, bz) {
    var l, ux, uy, uz, t, s;
    ux = by * rz - bz * ry; uy = bz * rx - bx * rz; uz = bx * ry - by * rx; l = 1 / sqrt(ux * ux + uy * uy + uz * uz); ux *= l; uy *= l; uz *= l;
    l = 1 / sqrt(bx * bx + by * by + bz * bz); bx *= l; by *= l; bz *= l;
    rx = uy * bz - uz * by; ry = uz * bx - ux * bz; rz = ux * by - uy * bx;
    t = rx + uy + bz;
    if (t > 0) { s = sqrt(t + 1) * 2; S.qw = s / 4; S.qx = (uz - by) / s; S.qy = (bx - rz) / s; S.qz = (ry - ux) / s; }
    else if (rx > uy && rx > bz) { s = sqrt(1 + rx - uy - bz) * 2; S.qw = (uz - by) / s; S.qx = s / 4; S.qy = (ux + ry) / s; S.qz = (bx + rz) / s; }
    else if (uy > bz) { s = sqrt(1 + uy - rx - bz) * 2; S.qw = (bx - rz) / s; S.qx = (ux + ry) / s; S.qy = s / 4; S.qz = (by + uz) / s; }
    else { s = sqrt(1 + bz - rx - uy) * 2; S.qw = (ry - ux) / s; S.qx = (bx + rz) / s; S.qy = (by + uz) / s; S.qz = s / 4; }
  }

  /*
   * Pose le véhicule sur ses roues en (x, z), nez au cap : le plan des quatre appuis d'abord, puis une seconde de vraie physique, freins serrés et sans
   * creuser, pour que ressorts, pneus et adhérence prennent leur charge. Il ne tombe pas, il ne glisse pas : il est déjà là.
   */
  function placer(v, o) {
    var S = v._s, K = S.K, F = S.F, sol = S.sol, O = S.o, i, j, x = nb(o.x, S.gx), z = nb(o.z, S.gz), cap = nb(o.cap, v.cap) * RAD, vit = borne(nb(o.vitesse, 0), -10, 45);
    var c = cos(cap), s = sin(cap), h = f64(4), L = K.L / 2, a, b, y = 0, haut = 0, X, Z, r = ROT, pre = [O.gaz, O.freins, O.parking, O.direction];
    vider(S, K);
    if (S.tr) S.tr = null;
    for (i = 0; i < 4; i++) { X = (i & 1 ? 1 : -1) * F.voies[i >> 1]; Z = (i > 1 ? 1 : -1) * L; h[i] = nb(sol.sonde(x + X * c - Z * s, z + X * s + Z * c, SO).h, 0); y += h[i] / 4; }
    a = (h[0] + h[1] - h[2] - h[3]) / 2 / K.L; b = (h[1] + h[3] - h[0] - h[2]) / 2 / (F.voies[0] + F.voies[1]);
    orienter(S, c, b, s, -s, -a, c); rot(S, r);
    /* rien ne doit traverser : roues sur leurs appuis, sabot au-dessus des pierres */
    for (i = 0; i < 4; i++) haut = max(haut, h[i] - (y + ((i & 1 ? 1 : -1) * F.voies[i >> 1]) * b + (i > 1 ? -1 : 1) * L * a) - 0.05);
    for (i = -1; i <= 1; i++) for (j = -2; j <= 2; j++) {
      X = i * F.gabarit.L * 0.30; Z = j * F.gabarit.l * 0.22;
      haut = max(haut, nb(sol.sonde(x + X * c - Z * s, z + X * s + Z * c, SO).h, y) + 0.03 - (y + X * b - Z * a + F.garde));
    }
    y += borne(haut, 0, 3) + 0.01;
    S.gx = x + r[0] * K.xc + r[1] * K.yc + r[2] * K.zc; S.gy = y + r[3] * K.xc + r[4] * K.yc + r[5] * K.zc; S.gz = z + r[6] * K.xc + r[7] * K.yc + r[8] * K.zc;
    for (i = 0; i < 4; i++) { S.ph[i] = 0; S.hpx[i] = 1e9; S.hpz[i] = 1e9; }
    S.lpx = S.gx; S.lpz = S.gz; S.phl = 0; S.wm = F.moteur.ralenti / TR; S.ws = 0; S.cvt = K.cvt ? F.boite.cvt[0] : 1; S.rapport = S.cible = 1; S.marche = 1; S.tPasse = 9; S.TmPrec = 0;
    O.gaz = 0; O.freins = 1; O.parking = true; O.arriere = O.neutre = false; O.direction = 0; O.passe = 0; O.treuil = 0;
    S.pose = 2; for (i = 0; i < 0.45 / K.h; i++) sousPas(v);
    S.pose = 1; for (i = 0; i < 0.55 / K.h; i++) sousPas(v);
    /* en pente, gomme et terre cèdent encore de quelques centimètres avant de tenir : on attend que ce soit fait */
    S.pose = 0.5; a = S.gx; b = S.gz; j = 0;
    if (vit === 0) for (i = 0; i < 3 / K.h && j < 0.08 / K.h; i++) {
      sousPas(v); X = S.gx - a; Z = S.gz - b; if (X * X + Z * Z > 0.06 || S.up < 0.3) break;
      j = abs(S.vx) + abs(S.vy) + abs(S.vz) + abs(S.wx) + abs(S.wy) + abs(S.wz) < 0.006 ? j + 1 : 0;
    }
    S.pose = 0; S.ej = false;
    O.gaz = pre[0]; O.freins = pre[1]; O.parking = pre[2]; O.direction = pre[3];
    if (!sain(S)) { S.gx = x; S.gy = y + K.yc; S.gz = z; vider(S, K); }
    S.vx = S.vy = S.vz = S.wx = S.wy = S.wz = 0; for (i = 0; i < 4; i++) S.sd[i] = 0;
    S.prv = 0; S.reste = 0; S.nEv = 0; v.evenements.length = 0; S.ddx = S.gx; S.ddz = S.gz;
    aideNeuve(v._a); v.conseil = null; v.allure = 0; if (vit !== 0) v._a.tenu = 0;
    if (vit !== 0) lancerA(S, K, F, vit);
    garder(S, S.p1); garder(S, S.p0); publier(v, 1);
    return v;
  }

  /* déjà lancé : roues, arbre, courroie ou rapport, moteur à l'unisson */
  function lancerA(S, K, F, vit) {
    var r = ROT, i, B = F.boite, w = vit / (0.985 * K.R[2]);
    rot(S, r); S.vx = -r[2] * vit; S.vy = -r[5] * vit; S.vz = -r[8] * vit;
    for (i = 0; i < 4; i++) { S.om[i] = vit / (0.985 * K.R[i]); S.zx[i] = S.zy[i] = 0; }
    S.ws = w; S.marche = vit < 0 ? -1 : 1;
    if (K.cvt) S.cvt = borne(4200 / TR / max(0.5, abs(w) * B.pont * (S.marche < 0 ? B.arriere : S.gamme === 'L' ? B.gammeL : 1)), B.cvt[1], B.cvt[0]);
    else if (vit > 0) { i = 0; while (i < B.rapports.length - 1 && w * TR * B.pont * B.rapports[i] > 6000) i++; S.rapport = S.cible = i + 1; }
    S.wm = max(F.moteur.ralenti / TR, min(F.moteur.maxi / TR, w * demul(S)));
  }

  /* avance de dt secondes */
  function pas(v, ordres, dt) {
    var S = v._s, K = S.K, h = K.h, n, k;
    v.evenements.length = 0; S.nEv = 0;
    dt = borne(nb(dt, 0), 0, 0.1);
    lire(S, ordres);
    if (!S.pilote) { S.o.gaz = S.o.direction = 0; S.o.freins = 0.35; S.o.parking = true; S.o.passe = 0; }      /* personne aux commandes : le moteur calé, resté en prise, le retient */
    S.reste += dt; n = floor(S.reste / h + 1e-6); S.reste = max(0, S.reste - n * h); S.dejaT = 0;
    if (n > 0) {                                                              /* ce qu'un autre véhicule a tiré au bout de son câble depuis la dernière fois */
      k = 1 / (n * h); S.tirX = S.jx * k; S.tirY = S.jy * k; S.tirZ = S.jz * k; S.tirA = S.ix * k; S.tirB = S.iy * k; S.tirC = S.iz * k;
      S.jx = S.jy = S.jz = S.ix = S.iy = S.iz = 0;
    }
    for (k = 0; k < n; k++) {
      garder(S, S.p0); voisinage(S, K, h);
      sousPas(v);
      if (!sain(S)) secours(v);
      garder(S, S.p1);
    }
    publier(v, S.reste / h);
    return v;
  }

  /* un état impossible ne va jamais jusqu'à l'image : on repart du dernier bon, à l'arrêt ; sous terre, on repose le véhicule */
  function saine(P) { var i, a = 0; for (i = 0; i < 21; i++) a += P[i]; return a - a === 0; }
  function secours(v) {
    var S = v._s, K = S.K, P = saine(S.p0) ? S.p0 : S.p1, i;
    vider(S, K);
    if (!saine(P)) { P[0] = P[2] = P[3] = P[4] = P[5] = 0; P[1] = nb(S.sol.hauteur(0, 0), 0) + K.yc; P[6] = 1; }
    S.gx = P[0]; S.gy = P[1]; S.gz = P[2]; S.qx = P[3]; S.qy = P[4]; S.qz = P[5]; S.qw = P[6];
    for (i = 0; i < 4; i++) { S.s[i] = borne(nb(P[7 + i], 0), K.bas[i], K.haut[i]); S.ang[i] = nb(P[11 + i], 0); S.hpx[i] = 1e9; }
    S.wm = S.F.moteur.ralenti / TR; S.ws = 0; S.cvt = K.cvt ? S.F.boite.cvt[0] : 1; S.phl = 0;
  }

  function entre(P, Q, i, a) { return P[i] + (Q[i] - P[i]) * a; }

  function publier(v, a) {
    var S = v._s, K = S.K, F = S.F, P = S.p0, Q = S.p1, r = RB, i, w, x, y, z, s, l, q = v.q;
    if (!(a >= 0)) a = 1; else if (a > 1) a = 1;
    x = entre(P, Q, 3, a); y = entre(P, Q, 4, a); z = entre(P, Q, 5, a); w = entre(P, Q, 6, a);
    if (P[3] * Q[3] + P[4] * Q[4] + P[5] * Q[5] + P[6] * Q[6] < 0) { x = Q[3]; y = Q[4]; z = Q[5]; w = Q[6]; }
    l = 1 / sqrt(x * x + y * y + z * z + w * w); x *= l; y *= l; z *= l; w *= l; q.x = x; q.y = y; q.z = z; q.w = w;
    r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y - z * w); r[2] = 2 * (x * z + y * w); r[3] = 2 * (x * y + z * w); r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z - x * w);
    r[6] = 2 * (x * z - y * w); r[7] = 2 * (y * z + x * w); r[8] = 1 - 2 * (x * x + y * y);
    v.x = entre(P, Q, 0, a) - (r[0] * K.xc + r[1] * K.yc + r[2] * K.zc); v.y = entre(P, Q, 1, a) - (r[3] * K.xc + r[4] * K.yc + r[5] * K.zc); v.z = entre(P, Q, 2, a) - (r[6] * K.xc + r[7] * K.yc + r[8] * K.zc);
    v.v.x = S.vx; v.v.y = S.vy; v.v.z = S.vz; v.w.x = S.wx; v.w.y = S.wy; v.w.z = S.wz;
    l = atan2(-r[2], r[8]) * DEG; v.cap = l < 0 ? l + 360 : l; v.tangage = -asin(borne(r[5], -1, 1)) * DEG; v.roulis = atan2(-r[3], r[4]) * DEG;
    v.vitesse = S.vav; v.auSol = S.auSol; v.air = S.air; v.retourne = S.tRetourne; v.effort = S.effort; v.racle = S.frotte;
    for (i = 0; i < 4; i++) {
      w = v.roues[i]; s = entre(P, Q, 7 + i, a); x = K.px[i]; y = K.py[i] + K.uy[i] * s; z = K.pz[i] + K.uz[i] * s;
      w.x = entre(P, Q, 0, a) + r[0] * x + r[1] * y + r[2] * z; w.y = entre(P, Q, 1, a) + r[3] * x + r[4] * y + r[5] * z; w.z = entre(P, Q, 2, a) + r[6] * x + r[7] * y + r[8] * z;
      w.course = s; w.braquage = i < 2 ? entre(P, Q, 15 + i, a) : 0; w.angle = abs(Q[11 + i] - P[11 + i]) > 100 ? Q[11 + i] : entre(P, Q, 11 + i, a);
      w.omega = S.om[i]; w.charge = S.N[i]; w.glisse = S.gli[i]; w.derive = S.derive[i]; w.enfonce = S.touche[i] ? S.e[i] + S.tasse[i] * TASSE : 0; w.contact = S.touche[i] === 1; if (S.touche[i]) w.nature = S.nature[i];
      w.moteur = S.Td[i]; w.patine = S.pat[i]; if (S.touche[i]) { w.nx = S.nx[i]; w.ny = S.ny[i]; w.nz = S.nz[i]; w.px = S.px[i]; w.py = S.py[i]; w.pz = S.pz[i]; } w.eau = min(1, S.eauR[i] / 7);
    }
    v.moteur.tours = S.wm * TR; v.moteur.regime = borne(S.wm * TR / F.moteur.maxi, 0, 1.05); v.moteur.charge = S.chargeM; v.moteur.marche = S.vivant; v.moteur.noye = S.noye;
    v.boite.gamme = S.gamme; v.boite.ratio = abs(S.ratio); v.boite.rapport = S.parc ? 'P' : S.marche < 0 ? 'R' : S.marche === 0 ? 'N' : K.cvt ? S.gamme : S.rapport;
    v.transmission.mode = S.e4 < 0.5 ? '2rm' : S.eAv < 0.5 ? '4rm' : 'bloque'; v.transmission.avant = S.eAv >= 1; v.transmission.arriere = S.eAr >= 1; v.transmission.engage = S.e4;
    v.pilote.avant = entre(P, Q, 17, a); v.pilote.cote = entre(P, Q, 18, a); v.pilote.debout = entre(P, Q, 19, a); v.pilote.appui = entre(P, Q, 20, a); v.pilote.ejecte = !S.pilote;
    v.eau.profondeur = S.prof; v.eau.flotte = S.flotte;
    if (S.tr) { w = v.treuil || (v.treuil = S.vTr || (S.vTr = { x: 0, y: 0, z: 0, longueur: 0, force: 0, sens: 0, tendu: false })); w.x = S.tr.x; w.y = S.tr.y; w.z = S.tr.z; w.longueur = S.tr.d; w.force = S.tr.F; w.sens = S.o.treuil; w.tendu = S.tr.F > 30; }
    else v.treuil = null;
  }

  /* ================================================================== 16. remettre sur ses roues, treuil, énergie */

  function replacer(v, o) { return placer(v, o || {}); }
  function redresser(v) { return placer(v, { x: v.x, z: v.z, cap: v.cap }); }

  function accrocher(v, c) {
    var S = v._s, U = S.F.treuil, w, W, x, y, z, d, a, b, r = ROT;
    if (!U || !c) return false;
    w = c.vehicule && c.vehicule._s && c.vehicule !== v ? c.vehicule : null;
    if (c.vehicule && !w) return false;
    rot(S, r);
    x = S.gx - r[0] * S.K.xc + r[1] * (U.y - S.K.yc) + r[2] * (U.z - S.K.zc); y = S.gy - r[3] * S.K.xc + r[4] * (U.y - S.K.yc) + r[5] * (U.z - S.K.zc); z = S.gz - r[6] * S.K.xc + r[7] * (U.y - S.K.yc) + r[8] * (U.z - S.K.zc);
    a = { x: nb(c.x, x), y: nb(c.y, y), z: nb(c.z, z), w: w, bx: 0, by: 0, bz: 0, L: 0, F: 0, d: 0, patine: 0 };
    if (w) {                                                                 /* l'attache la plus proche : devant ou derrière */
      W = w._s; rot(W, RB); d = 1e9;
      for (b = -1; b <= 1; b += 2) {
        var by = W.F.garde + 0.18, bz = b * (W.F.gabarit.l / 2 - 0.08), ex = W.gx - RB[0] * W.K.xc + RB[1] * (by - W.K.yc) + RB[2] * (bz - W.K.zc), ey = W.gy - RB[3] * W.K.xc + RB[4] * (by - W.K.yc) + RB[5] * (bz - W.K.zc), ez = W.gz - RB[6] * W.K.xc + RB[7] * (by - W.K.yc) + RB[8] * (bz - W.K.zc), e = sqrt((ex - x) * (ex - x) + (ey - y) * (ey - y) + (ez - z) * (ez - z));
        if (e < d) { d = e; a.x = ex; a.y = ey; a.z = ez; a.by = by; a.bz = bz; }
      }
    }
    d = sqrt((a.x - x) * (a.x - x) + (a.y - y) * (a.y - y) + (a.z - z) * (a.z - z));
    if (!(d < U.cable) || d < 0.3) return false;
    a.d = d; a.L = d + 0.02; S.tr = a; publier(v, S.reste / S.K.h);
    return true;
  }
  function decrocher(v) { v._s.tr = null; v.treuil = null; }

  /* énergie mécanique (J) : mouvement de tout ce qui bouge ou tourne, hauteur, ressorts, gomme. Pour les essais */
  function energie(v) {
    var S = v._s, K = S.K, r = ROT, E, i, m, x, y, z, a, b, c, d, vx, vy, vz, bx, by, bz, s, H, u;
    rot(S, r);
    bx = r[0] * S.vx + r[3] * S.vy + r[6] * S.vz; by = r[1] * S.vx + r[4] * S.vy + r[7] * S.vz; bz = r[2] * S.vx + r[5] * S.vy + r[8] * S.vz;
    function masse(m, x, y, z, ux, uy, uz) {
      vx = bx + S.wy * z - S.wz * y + ux; vy = by + S.wz * x - S.wx * z + uy; vz = bz + S.wx * y - S.wy * x + uz;
      return m * ((vx * vx + vy * vy + vz * vz) / 2 + G * (S.gy + r[3] * x + r[4] * y + r[5] * z));
    }
    E = masse(K.ms, K.xs, K.ys, K.zs, 0, 0, 0) + (K.Ix * S.wx * S.wx + K.Iy * S.wy * S.wy + K.Iz * S.wz * S.wz) / 2;
    for (i = 0; i < 4; i++) {
      s = S.s[i]; H = K.haut[i];
      E += masse(K.mw[i], K.px[i], K.py[i] + K.uy[i] * s, K.pz[i] + K.uz[i] * s, 0, K.uy[i] * S.sd[i], K.uz[i] * S.sd[i]) + K.Iw[i] * S.om[i] * S.om[i] / 2;
      d = max(s, -K.Fs0[i] / K.k[i]); E += K.Fs0[i] * d + K.k[i] * d * d / 2 + (s > 0 ? 0.40 * K.k[i] * s * s * s / (3 * H) : 0) + K.arb[i] * (s - S.s[i ^ 1]) * (s - S.s[i ^ 1]) / 4;
      u = s - 0.66 * H; if (u > 0) E += 10 * K.Fs0[i] / (H * H) * u * u * u; u = s - H; if (u > 0) E += 130 * K.Fs0[i] * u * u; u = K.bas[i] + 0.012 - s; if (u > 0) E += 47.5 * K.Fs0[i] * u * u;
      if (S.touche[i]) E += S.N[i] * max(0, K.R[i] - S.cy[i]) / 2.5 + (S.kx[i] * S.zx[i] * S.zx[i] + S.ky[i] * S.zy[i] * S.zy[i]) / 2;
    }
    if (S.pilote && K.mr > 0) {
      m = K.mr; x = K.rx + 0.26 * S.lc; y = K.ry + S.pr + 0.24 * S.ld; z = K.rz - 0.28 * S.la - 0.05 * S.ld;
      a = 270 - 195 * borne(S.ld, 0, 1); E += masse(m, x, y, z, 0, S.prv, 0) + m * (a * S.pr * S.pr / 2 - G * S.pr);
    }
    return E + S.Ec + S.F.moteur.inertie * S.wm * S.wm / 2;
  }
  /* ================================================================== 17. les aides : elles changent des ordres, jamais des forces */

  function aideVide() {
    return {
      dir: 0, gaz: 0, lim: 0, tient: 0, retenu: false, marge: 4 * RAD, sol: 0, tenu: 0, tTenu: 0, rate: 0, ar: false, relache: false, tFrein: 0, bloc: 1, avant: 0, cote: 0, debout: 0, secousse: 0, gm: 1, main: 9, vRef: 4, tAllure: 0,
      patine: 0, pointe: 0, report: 0, lat: 0, derive: 0, sort: 0, ecart: 0, coince: 0, candidat: null, dernier: null, tCand: 0, tCons: 0, calme: 0, tLibre: 9, piste: null, autre: 0, PI: {}, QI: {},
      ordres: { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, parking: false, neutre: false, boite: 'auto' }
    };
  }
  /* véhicule reposé : le pilote se rassoit, tout repart */
  function aideNeuve(A) {
    A.dir = A.gaz = A.patine = A.pointe = A.report = A.lat = A.derive = A.sort = A.ecart = A.coince = A.avant = A.cote = A.debout = A.secousse = A.tFrein = A.tTenu = A.tCand = A.tCons = A.calme = A.tient = A.lim = A.rate = 0; A.bloc = A.gm = A.tenu = 1; A.main = A.tLibre = 9; A.vRef = 4;
    A.ar = A.relache = A.retenu = false; A.candidat = A.dernier = A.piste = null;
  }
  function tend(v, but, dt, tau) { return v + (but - v) * (1 - exp(-dt / tau)); }

  /*
   * La part de gaz qui donne juste ce que les roues motrices peuvent passer au sol : le couple que la terre tient, plus celui qu'il faut au moteur pour
   * prendre ses tours pendant que le véhicule accélère (en courte, c'est presque tout). Plus de 1 : le sol tient tout ce que le moteur donne.
   */
  function tenable(S, A, K, dt, monte) {
    var W = S.tw, F = K.F, tr = S.wm * TR, B = F.moteur.frein * (0.35 + 0.65 * tr / F.moteur.maxi), q = max(4, abs(S.ratio)), u = S.alat / 0.62, a, b;
    a = S.eAr > 0.5 ? W[2] + W[3] : 2 * min(W[2], W[3]); if (S.e4 > 0.5) a += S.eAv > 0.5 ? W[0] + W[1] : 2 * min(W[0], W[1]);
    a *= sqrt(1 - min(0.9, u * u));
    b = 0.7 * max(0, (a - S.Rt[0] - S.Rt[1] - S.Rt[2] - S.Rt[3]) / K.M - G * monte);
    a = a * K.R[2] / q / F.boite.rendement + F.moteur.inertie * b * q / K.R[2];
    A.tient = tend(A.tient || a, a, dt, a > A.tient ? 0.08 : 0.16);
    a = (A.tient + B) / (couple(F, tr) + B);
    return tr < F.boite.embraye[0] * 1.06 ? max(a, 0.65) : a;               /* l'embrayage n'a pas encore pris */
  }

  /* la pente du terrain sous le véhicule (rad, > 0 : nez en haut), sans compter les trous que ses roues y ont creusés : enlisé de l'arrière, on est à plat quand même */
  function penteVraie(S, K, tang) {
    var sol = S.sol, x = S.hx, z = S.hz;
    return sol.profondeur ? tang - (sol.profondeur(x[2], z[2]) + sol.profondeur(x[3], z[3]) - sol.profondeur(x[0], z[0]) - sol.profondeur(x[1], z[1])) / 2 / K.L : tang;
  }

  /*
   * Une fois par image, avant pas(). joueur : ce que font les doigts et l'inclinaison du téléphone ; reglages.niveau :
   *   'assiste'   direction : bornée et adoucie selon la vitesse, elle contre-braque quand l'arrière part et ouvre le virage quand deux roues se lèvent ;
   *               gaz : retenus quand ça patine, quand le nez se lève, quand la caisse penche, au-delà de l'allure du prochain virage (v.allure) ou quand le
   *               joueur braque pour rester sur la piste et qu'il élargit quand même ; freins : l'avant ne se bloque pas ;
   *               et l'assiette tenue en l'air, la retenue en descente, le maintien en pente, la posture, les conseils (v.conseil)
   *   'normal'    gaz et freins bruts ; maintien en pente, posture
   *   'realiste'  gaz et freins bruts ; posture, tant que le joueur ne se penche pas lui-même
   * Sans assistance, le guidon tourne d'autant moins que l'on va vite, comme sous des bras (à 40 km/h, quatre degrés suffisent à se coucher : un téléphone
   * n'a pas cette finesse), sans jamais empêcher la faute ; et il suit un peu l'arrière qui part.
   * Partout : à l'arrêt, le frein relâché puis tenu une demi-seconde passe la marche arrière ; planté à plat, elle passe aussitôt, pour balancer. La pédale
   * de frein devient alors celle des gaz ; celle des gaz arrête, puis repart en avant. joueur.arriere la commande directement, pédales inchangées.
   */
  function aider(v, joueur, reglages, dt, ordres) {
    var S = v._s, A = v._a, K = S.K, j = joueur || A.ordres, O = ordres || A.ordres, niveau = reglages && reglages.niveau, assiste = niveau === 'assiste', realiste = niveau === 'realiste';
    var vit = S.vav, av = abs(vit), dir = borne(nb(j.direction, 0), -1, 1), gaz = part(j.gaz), frein = part(j.freins), ar = !!j.arriere, a, b, c, i, x, tang = asin(borne(-(2 * (S.qy * S.qz - S.qx * S.qw)), -1, 1));
    if (!joueur) { dir = gaz = frein = 0; ar = false; }
    dt = borne(nb(dt, 1 / 60), 0, 0.1);

    /* ---- ce qui passe tel quel */
    O.mode = j.mode === 'bloque' || j.mode === '4rm' ? j.mode : '2rm'; O.blocageAr = !!j.blocageAr || O.mode === 'bloque'; O.gamme = j.gamme === 'L' ? 'L' : 'H'; O.treuil = j.treuil > 0 ? 1 : j.treuil < 0 ? -1 : 0;
    O.monter = !!j.monter; O.descendre = !!j.descendre; O.parking = !!j.parking; O.neutre = !!j.neutre; O.boite = !assiste && reglages && reglages.boite === 'manuelle' ? 'manuelle' : 'auto';
    if (!O.penche) O.penche = { avant: 0, cote: 0 };

    /* ---- marche arrière au frein ; planté à plat, il s'agit de balancer d'avant en arrière : elle passe aussitôt */
    c = A.coince > 0.4 && abs(penteVraie(S, K, tang)) < 0.14; x = c ? 1 : 0.35;
    if (ar) { A.ar = A.relache = false; A.tFrein = 0; }
    else if (A.ar) {
      if (gaz > 0.05) { if (vit < -x) { frein = max(gaz, 0.35); gaz = 0; ar = true; } else { A.ar = A.relache = false; A.tFrein = 0; frein = 0; } }
      else { gaz = frein; frein = 0; ar = true; }
    } else if (av > x) { A.relache = false; A.tFrein = 0; }
    else if (frein < 0.05) { A.relache = true; A.tFrein = 0; }
    else if (A.relache || c) { A.tFrein += dt; if (A.tFrein >= (c ? 0.1 : 0.5)) { A.ar = true; A.relache = false; ar = true; gaz = frein; frein = 0; } }
    O.arriere = ar; var voulu = gaz;

    /* ---- ce que sent le pilote : adhérence, patinage, charges de chaque côté, secousses */
    var sens = S.marche < 0 ? -1 : 1, moteurs = S.e4 > 0.5 ? 0 : 2, gauche = S.N[0] + S.N[2], droite = S.N[1] + S.N[3], tout = gauche + droite, report;
    var glisse = 0, pire = 0, avantL = S.N[0] + S.N[1], beta, vol = S.auSol === 0 && S.air > 0.05;
    A.lat = tend(A.lat, S.alat, dt, 0.10);
    x = tout > 0.25 * K.M * G ? (gauche - droite) / tout : 0; report = A.report = tend(A.report, x, dt, 0.17 - 0.13 * lisse(0.35, 0.6, abs(A.lat)));       /* une bosse n'est pas une bascule */
    rot(S, ROT);                                                              /* dérive de l'arrière de la caisse, et celle qu'il aura dans un instant si rien ne l'arrête */
    beta = S.touche[2] || S.touche[3] ? atan2(S.vx * ROT[0] + S.vy * ROT[3] + S.vz * ROT[6] + S.wy * K.pz[2], max(av, 0.8)) : 0; A.derive = tend(A.derive, S.wy + G * (S.alat - ROT[3]) / max(av, 2), dt, 0.07);
    c = 0; for (i = moteurs; i < 4; i++) { x = (S.om[i] * K.R[i] - S.vl[i]) * sens; if (x > pire) pire = x; a = S.touche[i] ? S.N[i] + 0.15 * K.N0[i] : 0.15 * K.N0[i]; glisse += max(0, x) * a; c += a; }
    glisse /= c || 1;
    A.patine = tend(A.patine, glisse, dt, 0.10); A.pointe = tend(A.pointe, pire, dt, 0.12);
    A.gm = tend(A.gm, S.avert, dt, 1.5); x = vol ? 0.5 : abs(S.avert - A.gm); A.secousse = tend(A.secousse, x, dt, x > A.secousse ? 0.25 : 1.1);

    /* ---- direction */
    if (assiste) {
      a = av; i = S.nature[0]; A.sol = tend(A.sol, S.touche[0] && NAT.dur[i] ? lisse(0.55, 0.85, NAT.mu[i]) : 0, dt, 0.35);      /* 1 : dur et accrocheur ; 0 : meuble ou glissant */
      b = (K.quad ? 0.40 : 0.45) + 0.10 * A.sol; A.marge = (3.8 - 1.3 * A.sol) * RAD;
      x = min(K.braquage, atan(K.L * b * G / (a * a + 0.8)) + A.marge * lisse(2, 8, a));                  /* au-delà, l'avant glisse ou l'on se couche : inutile d'y aller */
      c = (dir < 0 ? -1 : 1) * pow(abs(dir), 1.25) * x;
      b = abs(c) < abs(A.dir) || c * A.dir < 0 ? 0.055 : 0.075 + 0.07 * lisse(5, 18, a);                  /* le retour au centre est plus vif que le braquage */
      A.dir = tend(A.dir, c, dt, b); c = A.dir;
      if (vit > 1.5 && !vol) {
        /* l'arrière part : on accompagne, d'un petit coup de guidon ; et l'on calme le lacet */
        i = (2.5 + 7 * min(0.6, abs(A.lat))) * RAD;                               /* un pneu qui tient de côté dérive toujours un peu, dans un virage comme dans un dévers */
        x = beta + 0.2 * A.derive; x = abs(x) < i ? 0 : x - (x > 0 ? i : -i); a = -S.wy - vit * tan(c) / (K.L + 0.02 * vit * vit);
        c += (borne(x, -18 * RAD, 18 * RAD) - borne(0.11 * a, -7 * RAD, 7 * RAD)) * lisse(1.5, 4, vit);
        /* deux roues se lèvent : on ouvre le virage, puis on tourne du côté où l'on tombe */
        x = report * (c < 0 ? -1 : 1); if (x > 0.62) c *= 1 - lisse(0.62, 0.95, x) * lisse(2, 5.5, vit); if (abs(report) > 0.86 && vit > 3.5) c -= (report > 0 ? 1 : -1) * lisse(0.86, 1, abs(report)) * 6 * RAD;
      }
      O.direction = borne(c / K.braquage, -1, 1);
    } else {
      /* la même poussée tourne moins un guidon à mesure que l'on va vite : il reste de quoi dépasser la limite, et toujours de quoi contre-braquer */
      x = min(K.braquage, atan(K.L * (realiste ? 1.1 : 0.75) * G / (av * av + 0.8)) + (realiste ? 5 : 3) * RAD * lisse(2, 8, av));
      a = vit > 1.5 && !vol ? (realiste ? 0.6 : 1) * lisse(1.5, 4, vit) : 0; if (dir * beta > 0 && vit > 1.5) x = min(K.braquage, x + (1 - a) * abs(beta));
      c = dir * x;
      /* et quand l'arrière part, la chasse ramène les roues avant dans la direction où l'on va : un pilote le sent dans ses mains, et laisse faire */
      if (abs(beta) > 4 * RAD) c += a * borne(beta - (beta > 0 ? 4 : -4) * RAD, -20 * RAD, 20 * RAD);
      A.dir = c; O.direction = borne(c / K.braquage, -1, 1);
    }

    /* ---- gaz */
    if (assiste) {
      a = gaz > A.gaz ? 6 : 10; A.gaz = vers(A.gaz, gaz, a * dt); gaz = min(gaz, A.gaz);
      if (!vol) {
        /* un peu de glissement tire mieux que pas du tout ; trop, on creuse. Et en virage, une roue qui patine ne tient plus de côté */
        b = max(abs(A.dir) / (4 * RAD + A.marge), abs(beta) / (7 * RAD)); b = lisse(0.15, 0.9, b) * (0.35 + 0.65 * lisse(2.5, 7, av));
        x = (0.45 + 0.13 * av + (tang > 0 ? 0.9 * sin(tang) : 0)) * (1 - b) + (0.22 + 0.05 * av) * b; x *= 1 - 0.65 * lisse(0.6, 1.8, A.coince);      /* rien ne bouge : inutile de creuser */
        a = borne(x - A.patine, -1.6, 0.6);
        c = max(0.12, (1 + A.lim) * tenable(S, A, K, dt, sin(tang) * sens) + 0.30 * min(0, a));                               /* le pouce sait ce que le sol tient, et corrige */
        A.lim = a < 0 || gaz > c && A.tenu === 0 ? borne(A.lim + 0.8 * a * dt, -0.35, 0.40) : tend(A.lim, 0, dt, 0.5);
        A.retenu = gaz > c + 0.02; gaz = min(gaz, c);
        if (av > 1.5) gaz *= 1 - 0.85 * lisse(6 * RAD, 20 * RAD, abs(beta));
        if (vit > 3) gaz *= 1 - max(0.8 * lisse(0.55, 0.9, abs(report)), lisse(13 * RAD, 27 * RAD, abs(v.roulis) * RAD) * lisse(4, 8, vit));      /* il monte dans le talus */
        if (sens < 0) gaz *= 1 - lisse(3.4, 5.6, av);                         /* en arrière, au pas de course, pas plus */
        /* il braque pour rester sur la piste, et il élargit quand même : on lève le pouce, on effleure les freins. S'il veut en sortir, on le laisse faire */
        if (A.sort * dir < 0 && vit > 4) { x = lisse(0, 1.4, abs(A.sort)) * lisse(0.45, 0.9, abs(dir)); gaz *= 1 - x; frein = max(frein, 0.3 * x * lisse(5, 10, vit)); }
        if (v.allure > 0) gaz *= 1 - lisse(1, 1.25, (vit + 4 * max(0, S.along - sin(tang))) / v.allure);      /* l'allure qu'il aura dans quatre dixièmes de seconde */
        /* jamais tout à fait fermés en virage : le frein moteur, sur le seul train arrière, le ferait partir */
        gaz = max(gaz, min(part(j.gaz) + 0.10 * b, 0.17) * lisse(2, 6, vit) * sens);
        /* le nez se lève dans la pente : on rend les gaz avant de basculer, et un coup de frein arrière le ramène */
        if (sens > 0 && avantL < 0.09 * K.M * G && tang > 6 * RAD) {
          x = S.wx + 1.6 * max(0, tang - 40 * RAD); gaz *= 1 - lisse(0.05, 0.55, x);
          if (S.wx > 0.25 && tang > 38 * RAD) frein = max(frein, 0.5 * lisse(0.25, 0.9, S.wx));
        }
      }
    } else { A.gaz = gaz; A.lim = 0; }

    /* ---- en l'air : gaz, le nez monte ; frein, il descend */
    if (assiste && vol && S.air > 0.10 && sens > 0) {
      x = 3 * RAD - tang - 0.28 * S.wx;
      if (x > 0.05) gaz = max(gaz, borne(3.2 * x, 0, 1)); else if (x < -0.10) { gaz = 0; frein = max(frein, borne(-1.6 * x, 0, 0.8)); }
    }

    /* ---- freins : l'avant doit continuer à tourner, sinon plus de direction */
    if (assiste && frein > 0.1 && av > 3 && !vol) {
      a = max((S.vl[0] - S.om[0] * K.R[0]) * sens, (S.vl[1] - S.om[1] * K.R[1]) * sens) / av;
      A.bloc = borne(A.bloc + (a > 0.24 ? -6 : 2.2) * dt, 0.45, 1); frein *= A.bloc;
    } else A.bloc = 1;
    /* en descente, pied levé, il ne s'emballe pas */
    if (gaz > 0.02 || av < 2) A.vRef = max(4, av); else if (assiste && tang * sens < -7 * RAD && frein < 0.3 && av > A.vRef && !vol) frein = max(frein, borne(0.10 * (av - A.vRef), 0, 0.30));

    /* ---- maintien en pente : tenu tant que le moteur ne pousse pas assez */
    if (!realiste && !(S.tr && S.tr.F > 60) && !O.neutre && O.treuil === 0) {
      x = -vit * sens; A.rate = max(0, A.rate - dt);
      if (assiste && x > 0.35 && !vol) {                                      /* la pente gagne, on redescend : on lâche les gaz, on freine des quatre roues, et l'on reprendra dans un instant */
        gaz *= 1 - lisse(0.35, 1, x); frein = max(frein, lisse(0.3, 1.5, x)); if (tang * sens > 6 * RAD) { A.rate = 1.3; A.tenu = min(1, x); }
      }
      if (gaz < 0.04) { if (av < 0.22 || A.tenu > 0 && av < 0.6) { A.tenu = min(1, A.tenu + 8 * dt); A.tTenu = 0; } else if (A.rate <= 0) A.tenu = 0; }
      else if (A.tenu > 0) {
        A.tTenu += dt; x = K.M * G * sin(tang) * sens;                          /* ce qui tire vers le bas */
        a = (S.marche === (ar ? -1 : 1) ? abs(S.TmPrec * S.ratio) : 0) / K.R[2];
        if (A.rate <= 0 && (a > 0.92 * x || A.tTenu > 1.6) || vit * sens > 0.3) A.tenu = max(0, A.tenu - 9 * dt); else if (A.rate > 0) A.tenu = min(1, A.tenu + 6 * dt);
      }
      frein = max(frein, A.tenu);
    } else A.tenu = 0;
    O.gaz = gaz; O.freins = frein;
    /* il pousse et rien ne bouge : depuis combien de temps ? */
    A.coince = voulu > 0.22 && S.vivant && av < 0.45 && (A.pointe > 0.25 || A.retenu || A.rate > 0) ? A.coince + dt : max(0, A.coince - (av > 0.8 ? 3 : 0.6) * dt);

    corps(S, A, K, j, O, dt, dir, tang, vol);
    if (assiste) { conseiller(v, S, A, K, O, voulu, dt, tang, sens); allure(v, S, A, dt); }
    else { v.conseil = null; v.allure = 0; A.candidat = null; A.tCons = 0; A.tCand = 0; }
    return O;
  }

  /*
   * Le corps du pilote. Il se penche comme le lui dit son oreille : vers l'amont dans un dévers, vers l'intérieur dans un virage (c'est la même accélération) ;
   * en avant dans la montée, en arrière dans la descente ; debout quand ça secoue. S'il est pris en main par le joueur, il obéit.
   */
  function corps(S, A, K, j, O, dt, dir, tang, vol) {
    var p = j.penche, pa = p ? borne(nb(p.avant, 0), -1, 1) : 0, pc = p ? borne(nb(p.cote, 0), -1, 1) : 0, pd = part(j.debout), a, c, d, x;
    if (abs(pa) > 0.04 || abs(pc) > 0.04 || pd > 0) A.main = 0; else A.main = min(9, A.main + dt);
    if (!K.quad) { a = c = d = 0; }                                         /* attaché dans son baquet */
    else {
      x = tang * DEG; a = x > 0 ? lisse(3, 26, x) : -lisse(4, 24, -x);
      a += borne(0.9 * (S.along - sin(tang)), -0.35, 0.35);                    /* il résiste à l'accélération et au freinage */
      if (S.marche < 0) a = borne(a, -1, 0.6);
      c = 2.4 * S.alat + 0.35 * dir * lisse(3, 9, S.vav);
      if (vol) { a = borne(-2.2 * (tang + 0.25 * S.wx) + 0.05, -1, 1); c *= 0.3; }
      d = max(lisse(0.09, 0.30, A.secousse) * lisse(1.2, 3.5, abs(S.vav)), vol ? 1 : 0);
      x = abs(S.s[0] - S.s[1]) + abs(S.s[2] - S.s[3]); d = max(d, 0.6 * lisse(0.08, 0.20, x));             /* ponts croisés : sur ses jambes */
      if (tang > 0) d *= 1 - 0.7 * lisse(14 * RAD, 30 * RAD, tang);             /* raide : le corps près du guidon, bas */
      if (abs(S.alat) > 0.25) d *= 1 - 0.8 * lisse(0.25, 0.45, abs(S.alat));
      a = borne(a, -1, 1); c = borne(c, -1, 1);
    }
    A.avant = tend(A.avant, a, dt, 0.16); A.cote = tend(A.cote, c, dt, 0.13); A.debout = tend(A.debout, d, dt, d > A.debout ? 0.10 : 0.45);
    /* le joueur s'en charge : il garde la main deux secondes après son dernier geste */
    x = A.main < 2 ? 1 : A.main < 2.8 ? (2.8 - A.main) / 0.8 : 0;
    O.penche.avant = A.avant + (pa - A.avant) * x; O.penche.cote = A.cote + (pc - A.cote) * x; O.debout = A.debout + (pd - A.debout) * x;
  }

  /*
   * Quel réglage aiderait, là, maintenant ? Un conseil n'apparaît que si sa raison dure, reste affiché au moins trois secondes, s'en va dès qu'il est suivi, et ne
   * revient pas aussitôt. Jamais deux à la fois : le plus utile gagne.
   */
  function conseiller(v, S, A, K, O, voulu, dt, tang, sens) {
    var c = null, delai = 0.6, quatre = K.quatre, mode = quatre ? O.mode : '2rm', B = K.F.boite, courte = K.cvt && B.gammeL > 1, av = abs(S.vav), pousse = voulu > 0.22 && S.vivant, mou = 0, enf = 0, i, x, ecart, pente = (A.coince > 0.4 ? penteVraie(S, K, tang) : tang) * sens * DEG;
    if (!S.vivant && S.noye <= 0 || S.up < 0.5 || !S.pilote && K.quad) { v.conseil = null; A.candidat = null; A.tCons = A.tCand = 0; return; }
    for (i = 0; i < 4; i++) { mou += S.touche[i] ? S.mou[i] / 4 : 0; x = S.touche[i] ? S.e[i] + S.tasse[i] * TASSE : 0; if (x > enf) enf = x; }
    ecart = quatre ? abs(S.om[0] - S.om[1]) * K.R[0] : 0; if (K.F.pontAr === 'bloquable' && S.eAr < 0.5) ecart = max(ecart, abs(S.om[2] - S.om[3]) * K.R[2]);
    A.ecart = tend(A.ecart, ecart - 2.2 * abs(tan(S.bra)) * av * K.px[1] / K.L, dt, 0.25);          /* ce que le virage n'explique pas */
    x = S.appuiC > 0.18 * K.M * G;                                            /* posé sur le ventre */
    if (S.tr) c = null;                                                       /* le câble est accroché : on se tait */
    else if (S.noye > 0 && !S.vivant) { if (K.F.treuil) c = 'treuil'; }
    else if (quatre && mode === '2rm' && pousse && (A.coince > 0.5 || A.pointe > 1.3 + 0.35 * av && av < 7 || pente > 17 && av < 4 || mou > 0.5 && enf > 0.06 && av < 5)) c = '4rm';
    else if (quatre && mode === '4rm' && pousse && av < 2.2 && (A.ecart > 0.7 || A.coince > 1.6)) c = 'bloque';
    else if (A.coince > 2.2 || x && A.coince > 0.8) c = K.F.treuil && (A.coince > 9 || x || enf > 0.22 || pente > 14) ? 'treuil' : pente > 14 ? null : 'balancer';
    else if (courte && O.gamme === 'H' && (pousse && pente > 16 && av < 4.5 || pente < -15 && av < 7 && av > 0.5 || pousse && A.coince > 0.9 || mode === 'bloque' && av < 1.2 && pousse)) c = 'L';
    else if (courte && O.gamme === 'L' && S.vav > 0.80 * K.F.boite.regime[1] / TR / (B.cvt[1] * B.pont * B.gammeL) * K.R[2] && abs(pente) < 8 && voulu > 0.5) { c = 'H'; delai = 1.4; }
    else if (mode === 'bloque' && av > 5 && A.ecart < 0.5 && A.pointe < 1 && abs(pente) < 12) { c = '4rm'; delai = 3; }
    else if (quatre && mode === '4rm' && av > 13 && A.pointe < 1 && mou < 0.3 && abs(pente) < 7) { c = '2rm'; delai = 5; }

    if (c && c === A.candidat) A.tCand += dt; else { A.candidat = c; A.tCand = 0; }
    A.tLibre += dt;
    if (v.conseil) {
      A.tCons += dt;
      x = v.conseil === O.mode || v.conseil === O.gamme || v.conseil === '4rm' && O.mode === 'bloque' && c !== '4rm' || v.conseil === 'treuil' && S.tr;           /* suivi */
      if (x || A.tCons > 3 && c !== v.conseil && A.calme > 1.2) { A.dernier = v.conseil; v.conseil = null; A.tLibre = 0; A.tCand = 0; }
      else if (c && c !== v.conseil && A.tCons > 3 && A.tCand > delai) { v.conseil = c; A.tCons = 0; }
      A.calme = c === v.conseil ? 0 : A.calme + dt;
    } else if (c && A.tCand >= delai && (A.tLibre > 1.5 && c !== A.dernier || A.tLibre > 6)) { v.conseil = c; A.tCons = 0; A.calme = 0; }
  }

  /*
   * Sur une piste, l'allure qui passe les prochains virages : v.allure (m/s), 0 hors piste. L'affichage la montre ; au-delà, en assisté, le pouce se relève
   * de lui-même. Un virage qui penche vers l'extérieur se prend moins vite, une descente demande de s'y prendre plus tôt.
   */
  function allure(v, S, A, dt) {
    var sol = S.sol, p, q, s, d, sens, m = 40, k, cap, x, c, n, e, h0;
    A.tAllure -= dt; if (A.tAllure > 0) return; A.tAllure = 0.2;
    A.sort = 0; p = sol.pistePres && sol.surPiste && S.vav > -0.5 ? sol.pistePres(S.gx, S.gz, 6, A.PI) : null;
    if (!p) { v.allure = 0; A.piste = null; return; }
    /* à un croisement, la piste la plus proche change un instant : on attend d'être vraiment sur l'autre */
    if (A.piste !== null && p.piste !== A.piste && ++A.autre < 4) return;
    A.piste = p.piste; A.autre = 0;
    var tient = 3 * (1 - 0.45 * lisse(0.08, 0.40, A.secousse));                  /* une roue qui rebondit ne tient pas le virage */
    cap = p.cap; k = ((v.cap - cap) % 360 + 540) % 360 - 180; sens = abs(k) < 90 ? 1 : -1; h0 = sol.sonde(p.x, p.z, SO).h;
    /* où il sera, de côté, dans huit dixièmes de seconde : de combien il aura mordu hors de la piste (m ; > 0 : par sa droite) */
    x = (p.ecart + 0.8 * S.vav * sin(k * RAD)) * sens; e = max(0.6, p.largeur / 2 - 0.5); A.sort = x > e ? x - e : x < -e ? x + e : 0;
    for (d = 4; d <= 48; d += 4) {
      s = p.s + sens * d; if (s < 0 || s > sol.pistes[p.piste].longueur) break;
      q = sol.surPiste(p.piste, s, A.QI); x = (((q.cap - cap) % 360 + 540) % 360 - 180) * RAD / 4; cap = q.cap;
      if (abs(x) < 0.008) continue;
      e = min(0.9, q.largeur / 3); c = cos(cap * RAD) * e; n = sin(cap * RAD) * e;
      k = sens * (x < 0 ? -1 : 1) * (sol.sonde(q.x - c, q.z - n, SO).h - sol.sonde(q.x + c, q.z + n, SO).h) / (2 * e);               /* + : relevé du bon côté */
      c = borne(2.6 - G * (h0 - sol.sonde(q.x, q.z, SO).h) / d, 1.2, 3.4);                                                            /* de quoi ralentir avant */
      m = min(m, sqrt((tient + G * borne(k, -0.22, 0.12)) / abs(x) + 2 * c * max(0, d - 3 - 0.35 * S.vav)));
    }
    v.allure = m;
  }

  /* ================================================================== 18. ce que le fichier donne */

  var MOD = GG.sim.quadPhysique = {
    VEHICULES: VEHICULES, preparer: preparer, creer: creer, aider: aider, pas: pas, replacer: replacer, redresser: redresser, accrocher: accrocher, decrocher: decrocher, energie: energie,
    _natures: natures                                                       /* pour les essais : relire la table des sols */
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
