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
 *   GG.sim.quadPhysique.replacer(v, {x, z, cap, vitesse, y})  posé sur ses roues, sans à-coup ; y, facultatif : à quelle hauteur (sur un pont, ou dessous ; sans y, du même côté que lui)
 *   GG.sim.quadPhysique.redresser(v)                   la même chose, là où il est ; ou juste à côté, si l'on n'y tient pas : trou, bourbier, eau, rocher, forte pente
 *   GG.sim.quadPhysique.accrocher(v, {x, y, z} | {vehicule:w}) → bool ;  .decrocher(v)      le treuil. Le câble tire aussi l'autre véhicule. w peut être celui d'un
 *                                                      autre téléphone : le même câble y est calculé, chacun n'en applique que sa moitié. Faux si le
 *                                                      véhicule n'a pas de treuil, ou si l'ancre est à plus de 15 m
 *   GG.sim.quadPhysique.toucher(v, w, retard) → bool   avant pas(), pour chaque autre véhicule proche : contact doux ; seul v est repoussé. w : un véhicule d'ici, ou
 *                                                      ce que l'on sait d'un autre téléphone, vieux de « retard » secondes
 *   GG.sim.quadPhysique.energie(v) → J                 mécanique : mouvement, hauteur, ressorts et pneus ; pour les essais
 *
 *   joueur = {direction −1..1 (+ = droite), gaz 0..1, freins 0..1, arriere:bool, mode:'2rm'|'4rm'|'bloque', blocageAr:bool, gamme:'H'|'L', treuil −1|0|1,
 *             penche:{avant −1..1, cote −1..1}, debout:bool, monter, descendre (rapports du quad sport), pousser:bool (en quad : descendre et pousser)}
 *   ordres = la même forme, après les aides ; et parking:bool, neutre:bool, boite:'auto'|'manuelle', dosage 0..1 : part du frein qui va à l'arrière (−1 : tout seul),
 *             tient (m/s) : le choc qui le désarçonne, rattrape et pese 0..1 : voir rattraper()
 *   reglages = {niveau:'assiste'|'normal'|'realiste', boite:'auto'|'manuelle', seul:bool (en assisté, les ponts restent l'affaire du joueur)}
 *
 * L'état lisible (v.x, v.q, v.roues[i], v.moteur…) est décrit au § 5 du cahier, événements compris. Angles en degrés pour cap, tangage et roulis, en
 * radians ailleurs. S'y ajoutent :
 *   v.conseil   le réglage qui aiderait, là, maintenant (§ 5.4) ; null le plus souvent ; avec 'recule', v.bute : ce qui le retient ('arbre', 'mur', 'rocher', '' sinon)
 *   v.allure    m/s : sur une piste, l'allure qui passe les prochains virages et les bosses (40 : rien devant, 0 : hors piste) ; en assisté seulement
 *   v.effort    −1..1 : ce que le guidon renvoie dans les mains          v.racle    0..1 : le ventre ou l'arceau frotte
 *   v.freins    0..1 : le frein après les aides, pour les feux           v.pilote.apied    0..1 : descendu de la selle, il pousse
 *
 * Repère : x est, y haut, z sud ; nez du véhicule vers −z, droite vers +x. cap 0 = nord, 90 = est. Tangage > 0 : nez en l'air ; roulis > 0 : penché à droite.
 *
 * Principe : § 5.1 du cahier. Un seul système articulé, résolu à chaque sous-pas ; amortisseurs, butées, freins et embrayage sont traités de façon implicite : rien ne vibre.
 * La physique ne triche pas : les aides du joueur sont toutes dans aider(), qui ne fait que transformer des ordres.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  if (!GG.sim.quadSol && typeof require === 'function' && typeof module !== 'undefined') { try { require('./quad-sol.js'); } catch (e) { /* le jeu l'a déjà chargé */ } }

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, G = 9.81, RHO = 1.2, EAU = 1000;
  var TR = 60 / (2 * PI);      /* rad/s → tr/min */
  var FERME = 24, TIENT = 0.62, PALE = 210, AUBE = 4;      /* sous la vase, un fond ferme : ce qu'il porte, ce qu'il tient ; et ce que les crampons poussent en la brassant : voir terre() */
  var TASSE = 0.125;      /* un sol tassé à fond a déjà cédé d'autant (m) : voir creuser() dans quad-sol.js */
  var sin = Math.sin, cos = Math.cos, tan = Math.tan, atan = Math.atan, atan2 = Math.atan2, asin = Math.asin, acos = Math.acos, exp = Math.exp, log = Math.log;
  var abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min, floor = Math.floor, pow = Math.pow;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }      /* nombre fini, sinon défaut */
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
   *   boite               genre 'variateur' : cvt [court, long], pont, gammeL (démultiplication de la courte), regime [gaz fermés, plein gaz] ; retient : la part du frein
   *                       moteur qui passe en courte, pouces levés (elle descend au pas) ; la longue, elle, file ; sans ce nombre, un moteur ordinaire ;
   *                       genre 'rapports' : rapports, pont ; arriere : démultiplication ; rendement ; embraye [début, prise] (tr/min)
   *   motrices            '2' ou '4' ; pontAr 'rigide' | 'bloquable' ; blocageAv : le train avant se bloque ; serrage : ce que son
   *                       différentiel, ouvert, oppose de lui-même à deux roues qui tournent l'une plus vite que l'autre (N·m)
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
        nom: 'monocylindre 695 cm³', puissance: 60, couple: [[1000, 44], [1500, 65], [2500, 82], [3500, 94], [4500, 99], [5500, 97], [6500, 88.5], [7000, 80], [7400, 61]],
        ralenti: 1450, maxi: 7050, inertie: 0.034, frein: 16.5, reponse: 0.10
      },
      boite: { genre: 'variateur', cvt: [3.30, 0.72], pont: 9.60, gammeL: 2.66, retient: 0.65, arriere: 1.55, regime: [2700, 6350], embraye: [1750, 3300], rendement: 0.80 },
      motrices: '4', pontAr: 'rigide', blocageAv: true, serrage: 10, vmax: 120, vmaxL: 45,
      frein: [330, 280], braquage: 36, chasse: 5, scx: 0.80,
      assise: { x: 0, y: 0.90, z: 0.20 }, poignees: { x: 0.36, y: 1.16, z: -0.22 }, pieds: { x: 0.38, y: 0.40, z: 0.02 },
      eau: { prise: 0.98, volume: 0.105, haut: 0.92 }, treuil: { y: 0.46, z: -0.98, force: 11000, cable: 15 }
    },

    /* ------------------------------------------------ petit quad : léger, court, facile ; deux roues motrices et un pont rigide */
    grillon: {
      nom: 'Grillon 300', type: 'Petit quad facile', genre: 'quad', masse: 200, pilote: 78,
      essieux: [-0.570, 0.570], voies: [0.400, 0.390], rayon: [0.280, 0.278], largeur: [0.180, 0.250], jante: 0.254, axe: [0.270, 0.270], ecrase: [0.0145, 0.0150],
      roue: { masse: [7.5, 9.5], inertie: [0.27, 0.36], pont: 13 },
      gabarit: { l: 1.78, L: 1.02, h: 1.10 }, garde: 0.21, debattement: { av: [0.09, 0.06], ar: [0.10, 0.06] },
      suspension: { av: 'triangles', ar: 'pont', f: [1.90, 1.95], zc: [0.28, 0.28], zd: [0.54, 0.54], antiroulis: [0, 0], pente: [4, 8], bras: 0.46 },
      inertie: [19, 21, 7.5], cg: { y: 0.43, z: 0.02 },
      moteur: {
        nom: 'monocylindre 270 cm³', puissance: 27, couple: [[1000, 18.5], [1700, 27], [3000, 34.5], [4500, 39.5], [5500, 40.5], [6500, 38.8], [7000, 36.8], [7600, 30]],
        ralenti: 1600, maxi: 7300, inertie: 0.015, frein: 7.5, reponse: 0.10
      },
      boite: { genre: 'variateur', cvt: [3.40, 0.80], pont: 11.5, gammeL: 1, arriere: 1.35, regime: [2900, 6500], embraye: [2000, 3500], rendement: 0.78 },
      motrices: '2', pontAr: 'rigide', blocageAv: false, vmax: 80, vmaxL: 0,
      frein: [165, 185], braquage: 38, chasse: 4, scx: 0.70,
      assise: { x: 0, y: 0.80, z: 0.18 }, poignees: { x: 0.34, y: 1.03, z: -0.20 }, pieds: { x: 0.34, y: 0.33, z: 0.02 },
      eau: { prise: 0.80, volume: 0.060, haut: 0.80 }, treuil: null
    },

    /* ------------------------------------------------ quad sport : cinq rapports, pont rigide, il se place au poids et aux gaz */
    sauterelle: {
      nom: 'Sauterelle 450', type: 'Quad sport', genre: 'quad', masse: 178, pilote: 78,
      essieux: [-0.635, 0.635], voies: [0.510, 0.470], rayon: [0.267, 0.254], largeur: [0.180, 0.260], jante: 0.254, axe: [0.258, 0.245], ecrase: [0.0145, 0.0150],
      roue: { masse: [7.5, 9], inertie: [0.21, 0.28], pont: 14 },
      gabarit: { l: 1.85, L: 1.24, h: 1.10 }, garde: 0.25, debattement: { av: [0.16, 0.09], ar: [0.17, 0.10] },
      suspension: { av: 'triangles', ar: 'pont', f: [1.65, 1.70], zc: [0.28, 0.28], zd: [0.50, 0.50], antiroulis: [0, 0], pente: [4, 9], bras: 0.52 },
      inertie: [17.5, 19, 5.8], cg: { y: 0.42, z: 0.03 },
      moteur: {
        nom: 'monocylindre 449 cm³', puissance: 48, couple: [[1500, 27], [2500, 40.5], [3500, 49.5], [5000, 59], [6500, 63], [7500, 61], [8500, 55], [9300, 45]],
        ralenti: 1750, maxi: 9200, inertie: 0.016, frein: 13, reponse: 0.06
      },
      boite: { genre: 'rapports', rapports: [2.45, 1.75, 1.35, 1.09, 0.92], pont: 7.05, arriere: 2.60, duree: 0.16, embraye: [2200, 4000], rendement: 0.89 },
      motrices: '2', pontAr: 'rigide', blocageAv: false, vmax: 130, vmaxL: 0,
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
        nom: 'bicylindre 999 cm³', puissance: 135, couple: [[1000, 76], [1500, 105], [2500, 135], [4000, 162], [5500, 176], [6800, 179], [7600, 169], [8200, 154], [8700, 125]],
        ralenti: 1250, maxi: 8400, inertie: 0.052, frein: 24, reponse: 0.08
      },
      boite: { genre: 'variateur', cvt: [3.30, 0.72], pont: 11.40, gammeL: 2.90, retient: 0.65, arriere: 1.50, regime: [2800, 7700], embraye: [1650, 3300], rendement: 0.80 },
      motrices: '4', pontAr: 'bloquable', blocageAv: true, serrage: 20, vmax: 140, vmaxL: 48,
      frein: [820, 640], braquage: 35, chasse: 6, scx: 1.25,
      assise: { x: 0.34, y: 0.62, z: 0.22 }, poignees: { x: -0.34, y: 0.95, z: -0.24 }, pieds: { x: -0.34, y: 0.42, z: -0.68 },
      eau: { prise: 1.12, volume: 0.21, haut: 1.0 }, treuil: { y: 0.60, z: -1.42, force: 16000, cable: 15 }
    }
  };

  /* ================================================================== 2. constantes déduites */

  var NST = 15;      /* points du profil sous chaque tranche de pneu (9 pour les véhicules lointains) */
  var PRETS = {}, PAR_ID = {};      /* PAR_ID : la fiche sans rien dessus, rendue sans rien créer, ni objet ni clé : un contact la demande à chaque image */

  /* appui d'une tranche de pneu de rayon r dont le moyeu est à la hauteur h, pour une raideur unité : ∫ (r − h/cos a)·cos a da */
  function appui(r, h) { if (h >= r) return 0; return 2 * (sqrt(r * r - h * h) - h * acos(h / r)); }

  /*
   * Tout ce qui ne change plus : masses et bras de levier depuis le point C (centre de gravité au repos), raideurs, amortissements, pneus, points de
   * contact de la caisse. Les ressorts sont réglés pour le pilote seul ; une charge ou un passager les enfonce.
   */
  function preparer(id, o) {
    if (!o) return PAR_ID[id] || (PAR_ID[id] = preparer(id, {}));
    var F = VEHICULES[id], cle, K, i, j, a, b, c;
    if (!F) throw new Error('véhicule inconnu : ' + id);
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
      c = a / 2 / G - mw[i];      /* masse portée par ce coin */
      K.k[i] = c * pow(2 * PI * S.f[j], 2);
      b = 2 * sqrt(K.k[i] * c); K.cc[i] = b * S.zc[j]; K.cd[i] = b * S.zd[j];
      K.haut[i] = (j ? F.debattement.ar : F.debattement.av)[0]; K.bas[i] = -(j ? F.debattement.ar : F.debattement.av)[1];
      K.arb[i] = S.antiroulis[j];
      /* pneu : trois tranches de même raideur, les bords un peu moins hauts que le milieu */
      K.kt[i] = a / 2 / (appui(K.R[i], F.axe[j]) + 2 * appui(K.R[i] - 0.35 * F.ecrase[j], F.axe[j])) * (basse ? 0.55 : 1);
      K.dj[i] = K.R[i] - F.jante / 2 - 0.022;      /* écrasement au-delà duquel la jante talonne */
      K.ct[i] = 0.55;      /* amortissement de la gomme, s/m : part de force ajoutée par m/s d'écrasement */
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
    K.cvt = B.genre === 'variateur'; K.file = B.retient || 0;
    K.coupleMax = 0; F.moteur.couple.forEach(function (q) { K.coupleMax = max(K.coupleMax, q[1]); });
    K.braquage = F.braquage * RAD; K.chasse = F.chasse * RAD;
    K.ssf = (F.voies[0] + F.voies[1]) / 2 / K.yc;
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
    function deux(x, y, z, t) { pts.push([-x, y, z, t]); pts.push([x, y, z, t]); }      /* t : 0 métal, 1 plastique et caoutchouc, 2 casque */
    if (q) {
      deux(F.pieds.x + 0.10, F.pieds.y - 0.04, -0.16, 0); deux(F.pieds.x + 0.10, F.pieds.y - 0.04, 0.20, 0);
      deux(0.20, g + 0.30, -l, 0); deux(0.24, g + 0.42, l, 0); pts.push([0, g + 0.30, -l, 0], [0, g + 0.42, l, 0]);
      deux(0.30, h * 0.74, -l + 0.24, 1); deux(0.32, h * 0.76, l - 0.10, 1);
      deux(F.voies[0] + 0.05, F.rayon[0] * 2 + 0.13, za, 1); deux(F.voies[1] + 0.05, F.rayon[1] * 2 + 0.15, zb, 1);
      deux(F.poignees.x + 0.05, F.poignees.y, F.poignees.z, 1);
      pts.push([0, F.assise.y + 0.84, F.assise.z - 0.08, 2]);
      pts.push([0, h * 0.90, -0.30, 1]);
    } else {
      deux(0.70, g + 0.05, -0.55, 0); deux(0.70, g + 0.05, 0.10, 0); deux(0.70, g + 0.05, 0.62, 0);
      deux(0.34, g + 0.24, -l, 0); deux(0.42, g + 0.42, l, 0); pts.push([0, g + 0.24, -l, 0], [0, g + 0.42, l, 0]);
      deux(0.62, 0.98, -0.92, 1); deux(0.66, 1.02, 0.95, 1);
      deux(0.74, 1.02, -0.42, 0); deux(0.74, 1.02, 0.55, 0);
      deux(0.56, h, -0.18, 0); deux(0.58, h - 0.02, 0.62, 0); deux(0.52, h - 0.45, 1.05, 0);
    }
    K.np = pts.length; K.cx = f64(K.np); K.cy = f64(K.np); K.cz = f64(K.np); K.cm = f64(K.np); K.cg = f64(K.np); K.casque = -1;
    for (i = 0; i < K.np; i++) { a = pts[i]; K.cx[i] = a[0] - K.xc; K.cy[i] = a[1] - K.yc; K.cz[i] = a[2] - K.zc; K.cm[i] = a[3]; if (a[3] === 2) K.casque = i; if (a[1] < g + 0.45) K.cg[i] = a[1] - g + 0.03; }
    /* vu du ciel, pour les troncs et les murs : la caisse, un segment épais */
    K.capA = -l + (q ? 0.24 : 0.60) - K.zc; K.capB = l - (q ? 0.24 : 0.60) - K.zc; K.capR = q ? 0.24 : 0.60; K.capY = (q ? 0.55 : 0.70) - K.yc; K.flanc = q ? 0.18 : 0;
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
    NAT = { n: n, dur: new Uint8Array(n), mu: f64(n), muG: f64(n), pousse: f64(n), mouille: f64(n), c: f64(n), t: f64(n), K: f64(n), kz: f64(n), e: f64(n), fond: f64(n), roule: f64(n), creuse: f64(n), ferme: f64(n), noie: f64(n), vase: new Uint8Array(n) };
    for (i = 0; i < n; i++) {
      a = T[i];
      NAT.dur[i] = a.dur ? 1 : 0; NAT.mu[i] = a.mu; NAT.muG[i] = a.dur ? a.muG / a.mu : a.muG; NAT.pousse[i] = a.pousse || 1; NAT.mouille[i] = a.mouille; NAT.c[i] = a.c * 1000; NAT.t[i] = tan(a.phi * RAD);
      NAT.K[i] = a.K || 0.01; NAT.kz[i] = a.kz * 1000; NAT.e[i] = a.n || 1; NAT.fond[i] = a.fond || 0; NAT.roule[i] = a.roule; NAT.creuse[i] = a.creuse; NAT.vase[i] = a.id === 'boue' ? 1 : 0;
      NAT.noie[i] = NAT.pousse[i] > 2 && (a.dur || a.id === 'sable') ? 0.2 : a.id === 'herbe' ? 1 : 0.4;      /* ce que l'eau retire aux crampons ; des galets, du gravier, du sable se poussent sous l'eau comme au sec */
      NAT.ferme[i] = a.dur ? 0.07 : NAT.vase[i] ? 0.30 : borne(0.7 * NAT.fond[i], 0.12, 0.30);      /* ce que la caisse peut y entrer, m, avant de buter pour de bon */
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
    var fF = 0, fD = 0, fA = 0, mF = 0, mD = 0, GhF = 0, GhD = 0, Gh = 0, GhR = 0, Ghm = 0, GsF = 0, GsD = 0, Gs = 0, GsR = 0, GsK = 0, Gsm = 0, Gp = 0, Rr = 0, cx = 0, cy = 0, cw = 0, som = 0, aire = 0, mou = 0, cede = 0, nature = -1, best = 0, ecr = 0;
    S.N[i] = 0; S.G[i] = 0; S.touche[i] = 0; S.fx[i] = S.fy[i] = S.fz[i] = S.mx[i] = S.my[i] = S.mz[i] = 0; S.Rr[i] = 0; S.mou[i] = 0;
    if (c < 0.34) return;      /* roue couchée : points() s'en occupe */
    var kt = K.kt[i] * (c < 0.62 ? lisse(0.34, 0.62, c) : 1);
    Fx = az / c; Fz = -ax / c; Dx = ax * ay / c; Dz = az * ay / c;
    S.Fx[i] = Fx; S.Fz[i] = Fz; S.Dx[i] = Dx; S.Dy[i] = -c; S.Dz[i] = Dz;
    /* les points du profil restent où ils sont pendant que la roue avance */
    ph = S.ph[i] + (hx - S.hpx[i]) * Fx + (hz - S.hpz[i]) * Fz; if (!(abs(ph) < 1e4)) ph = 0;
    ph -= floor(ph / pas + 0.5) * pas; S.ph[i] = ph; S.hpx[i] = hx; S.hpz[i] = hz;
    S.fav[i] = S.far[i] = 9; S.dansRoc[i] = 0;
    /* en l'air ? trois coups de sonde le disent. Au-dessus d'un vide, on regarde aussi sous les bords : une roue tient sur la moitié de sa bande */
    var SO0 = sol.sonde(hx, hz, SO, hy).h;
    if (SO0 > hy && NAT.ferme[SO.t] < 0.2) S.dansRoc[i] = SO0 - hy;
    h = max(max(SO0, sol.sonde(hx + 0.8 * R * Fx, hz + 0.8 * R * Fz, SO, hy).h), sol.sonde(hx - 0.8 * R * Fx, hz - 0.8 * R * Fz, SO, hy).h);
    if (hy - h > R + 0.30) {
      for (t = K.leger ? 0 : -1; t < 2; t += K.leger ? 9 : 1) for (k = -2; k < 3; k++) h = max(h, sol.sonde(hx + 0.42 * k * R * Fx + t * we * ax, hz + 0.42 * k * R * Fz + t * we * az, SO, hy).h);
      if (hy - h > R + 0.30) { S.tasse[i] = 0; return; }
    }

    /* ---- le profil */
    for (t = 0; t < 3; t++) {
      if (K.leger && t !== 1) continue;
      w = (t - 1) * we; bx = hx + w * ax; by = hy + w * ay; bz = hz + w * az;
      h = ph + (t - 1) * pas / 3; if (h >= pas / 2) h -= pas; else if (h < -pas / 2) h += pas;
      X0 = -mi * pas - h; base = t * NST; eg = R;
      for (k = 0; k < n; k++) {
        xi = X0 + k * pas;
        sol.sonde(bx + xi * Fx + eg * Dx, bz + xi * Fz + eg * Dz, SO, hy);
        q = SO.t; h = SO.h; if (!(h - h === 0)) h = by - 9;
        if (!NAT.dur[q]) h -= e;
        y = (by - h) / c; if (y > 3) y = 3;
        if (y < -0.02 && t === 1 && NAT.ferme[q] < 0.2) { if (xi > 0) { if (xi < S.fav[i]) S.fav[i] = xi; } else if (-xi < S.far[i]) S.far[i] = -xi; }      /* une paroi, plus haute que le moyeu : voir parois() */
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
          if (xb * my - yb * mx <= 0) continue;      /* caché */
          dx = xb - xa; dy = yb - ya; l = sqrt(dx * dx + dy * dy); p = (xb * ya - xa * yb) / l;
          if (p < Rt && p > -0.05) {
            if (p < 0.02) p = 0.02;      /* moyeu au ras du sol, ou dessous : on ressort */
            ux = dx / l; uy = dy / l; sa = xa * ux + ya * uy; sb = xb * ux + yb * uy;
            if (xa * my - ya * mx < -1e-9) { s = mx * -uy + my * ux; if (s > 1e-6) { s = p / s * (mx * ux + my * uy); if (s > sa) sa = s; } }
            s = sqrt(Rt * Rt - p * p); if (sa < -s) sa = -s; if (sb > s) sb = s;
            if (sb > sa + 1e-7) {
              ra = sqrt(p * p + sa * sa); rb = sqrt(p * p + sb * sb); dphi = atan2(p * (sb - sa), p * p + sa * sb);
              In = Rt * (sb / rb - sa / ra) - p * dphi; It = Rt * p * (1 / ra - 1 / rb) + p * log(ra / rb);
              sm = (sa + sb) / 2; rm = sqrt(p * p + sm * sm); d = Rt - rm; s = d / K.dj[i]; if (s > ecr) ecr = s;
              f = kt * (1 + (s > 0.45 ? 9 * (s - 0.45) * (s - 0.45) * (s > 1 ? 3 : 1) : 0));
              fx = -f * (It * ux - In * uy); fy = -f * (In * ux + It * uy);      /* ce que le sol rend à la roue : fy < 0, vers le haut */
              f = sqrt(fx * fx + fy * fy);
              xm = p * -uy + sm * ux; ym = p * ux + sm * uy;
              q = (xa * xa + ya * ya < xb * xb + yb * yb) === (sens > 0) ? base + k : base + k + 1; q = PT[q];
              /* sol meuble : la terre ne rend pas plus que ce qu'elle porte à cette profondeur */
              cap = K.W[i] / K.tr * (sb - sa);
              if (!NAT.dur[q]) {
                zl = sqrt(max(0, Rt * Rt - xm * xm)) - ym; if (zl < 0) zl = 0;
                s = 1.5 * cap * NAT.kz[q] * pow(zl + e + S.tasse[i] * TASSE + 0.004, NAT.e[q]); if (NAT.vase[q]) s *= 1 + FERME * S.fdF[i];
                if (f > s) { cede += s; s /= f; fx *= s; fy *= s; f *= s; }
              }
              if (t === 1) { MF[k] = fx * sens; MD[k] = fy; }
              /* ---- en travers : la pente du sol sous la largeur du pneu, ou un flanc qui bute */
              g = 0;
              if (!K.leger) {
                if (t === 1) {
                  nb1 = voisin(0, sens * xm, pas, n); nb2 = voisin(2, sens * xm, pas, n);
                  ra = 1 - lisse(0, 0.03, nb1 - R); rb = 1 - lisse(0, 0.03, nb2 - R);
                  sa = (nb1 - ym) / we; s = (ym - nb2) / we;      /* > 0 : le sol monte vers la droite */
                  g = sa * s <= 0 ? 0 : abs(sa) < abs(s) ? sa : s;
                  g = ra * rb * g + ra * (1 - rb) * sa + rb * (1 - ra) * s;
                } else {
                  nb1 = voisin(1, sens * xm, pas, n); g = (nb1 - ym) / we;
                  if (g * we > 0.045) {
                    /* le bord du pneu est entré dans quelque chose de plus haut que le milieu : de combien, en travers ? */
                    sa = 0; sb = 1; s = 0; ra = nb1; rb = ym; zl = (nb1 + ym) / 2;
                    for (u = 0; u < 3; u++) {
                      s = (sa + sb) / 2; xi = sens * xm;
                      h = sol.sonde(hx + s * w * ax + xi * Fx + zl * Dx, hz + s * w * az + xi * Fz + zl * Dz, SO, hy).h; if (!NAT.dur[SO.t]) h -= e;
                      y = (hy + s * w * ay - h) / c;
                      if (y < zl) { sb = s; rb = y; } else { sa = s; ra = y; }
                    }
                    s = sa + (sb - sa) * borne((ra - zl) / max(1e-4, ra - rb), 0, 1);
                    s = we * (1 - s);      /* entrée en travers, m */
                    ra = lisse(0.8, 1.6, d / (s + 0.004)) * lisse(0.045, 0.075, g * we);
                    if (ra > 0) {
                      rb = 0.8 * kt * s * min(1, (nb1 - ym) / (0.5 * R)) * min(dphi, 0.6) * ra;      /* le flanc : une force d'axe en axe */
                      s = t === 0 ? rb : -rb;
                      fA += s; mF -= ym * s; mD += sens * xm * s;
                      s = NAT.dur[q] ? NAT.mu[q] * rb : NAT.t[q] * rb;
                      rb = sens * xm / rm; h = ym / rm;
                      GhF += s * h; GhD -= s * rb; Gh += s; GhR += s * rm; Ghm += s * NAT.muG[q]; Gp += s * NAT.pousse[q];
                      fx = fx * (1 - ra) + ra * MF[k] * sens; fy = fy * (1 - ra) + ra * MD[k];
                      f = sqrt(fx * fx + fy * fy); g *= 1 - ra;
                    }
                  }
                  g = t === 2 ? g : -g;
                  g *= 1 - lisse(0, 0.03, nb1 - R);      /* bord d'une pierre : le dessus est plat, il n'y a pas de pente */
                }
                if (g > 2.5) g = 2.5; else if (g < -2.5) g = -2.5;
                if (g > 0.01 || g < -0.01) {      /* la force suit la normale du sol, non le plan de la roue */
                  s = 1 / (1 + g * g); fx *= s; fy *= s; s = -g * f * s; f *= 1 / sqrt(1 + g * g);
                  fA += s; mF -= ym * s; mD += sens * xm * s;
                }
              }
              if (f > 0) {
                fx *= sens; xm *= sens;
                fF += fx; fD += fy; mF += w * fy; mD -= w * fx; som += f; aire += cap;
                cx += f * xm; cy += f * ym; cw += f * w;
                rb = sqrt(fx * fx + fy * fy) || 1; ra = -fy / rb; rb = fx / rb;      /* tangente vers l'avant : ra·F + rb·D */
                if (NAT.dur[q]) { s = NAT.mu[q] * f; GhF += s * ra; GhD += s * rb; Gh += s; GhR += s * rm; Ghm += s * NAT.muG[q]; }
                else { s = NAT.c[q] * cap + (NAT.vase[q] ? NAT.t[q] + (TIENT - NAT.t[q]) * S.fdF[i] : NAT.t[q]) * f; GsF += s * ra; GsD += s * rb; Gs += s; GsR += s * rm; GsK += s * NAT.K[q]; Gsm += s * NAT.muG[q]; mou += f; }
                Gp += s * NAT.pousse[q]; Rr += f * NAT.roule[q] * rm;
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
      if (hy > SO0 + 0.12 * R || S.paroi[i]) return;      /* contre une paroi, c'est de côté que l'on ressort */
      som = best = 1; fD = -5 * K.N0[i]; cy = R; nature = S.sousRoue[i]; Gh = GhF = GhR = 0;      /* moyeu passé sous le sol : on le remonte, sans adhérence */
    }

    /* ---- amortissement de la gomme, et forces dans le repère du monde */
    x3(Fx, Fz, Dx, -c, Dz, fF, fD, fA, ax, ay, az);
    y = TMP[3];      /* norme de la force */
    if (y < 1e-6) return;
    h = -(S.Vx[i] * TMP[0] + S.Vy[i] * TMP[1] + S.Vz[i] * TMP[2]) / y;      /* vitesse d'enfoncement */
    d = 1 + (h < 0 ? K.ct[i] + 4 * min(1, cede / som) : K.ct[i]) * h; if (d < 0.1) d = 0.1; else if (d > 2.5) d = 2.5;      /* la terre écrasée ne rend rien */
    s = 14 * K.N0[i] * (1 + 4 * lisse(0.8, 1.25, ecr)); if (y * d > s) d = s / y;      /* au-delà, la jante porte : elle ne cède plus */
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
    c = S.sol.gras; S.Gp[i] = Gh + Gs > 0 ? 1 + (Gp / (Gh + Gs) - 1) * (1 - (c || (nature < 0 ? 0.75 : NAT.noie[nature])) * borne(u, 0, c ? 1 : 0.25)) * S.vir : 1;      /* les crampons mordent un peu moins dans un sol mouillé ; bien moins s'il est gras, comme à la leçon */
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
      transmission: { mode: '2rm', avant: false, arriere: K.pontRigide || F.pontAr === 'rigide', engage: 0, auto: false },
      pilote: { avant: 0, cote: 0, debout: 0, appui: 0, ejecte: false, apied: 0 }, treuil: null, eau: { profondeur: 0, flotte: 0 }, conseil: null, bute: '', allure: 0, freins: 0, effort: 0, racle: 0, evenements: []
    };
    S = {
      K: K, F: F, sol: sol, reste: 0, pose: false,
      gx: 0, gy: 0, gz: 0, qx: 0, qy: 0, qz: 0, qw: 1, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0, up: 1, vav: 0, alat: 0, along: 0, avert: 0,
      /* roues */
      s: f64(4), sd: f64(4), om: f64(4), ang: f64(4), zx: f64(4), zy: f64(4), qs: f64(4), e: f64(4), ec: f64(4), dc: f64(4), zc: f64(4), ph: f64(4), hpx: f64(4), hpz: f64(4), fondu: f64(4), mol: f64(4), creux: f64(4), tMol: f64(4), fdF: f64(4), pale: f64(4), delta: f64(4),
      hx: f64(4), hy: f64(4), hz: f64(4), ax: f64(4), ay: f64(4), az: f64(4), Vx: f64(4), Vy: f64(4), Vz: f64(4), Fx: f64(4), Fz: f64(4), Dx: f64(4), Dy: f64(4), Dz: f64(4), rx: f64(4), ry: f64(4), rz: f64(4),
      N: f64(4), G: f64(4), fx: f64(4), fy: f64(4), fz: f64(4), mx: f64(4), my: f64(4), mz: f64(4), nx: f64(4), ny: f64(4), nz: f64(4), px: f64(4), py: f64(4), pz: f64(4), cy: f64(4), cw: f64(4),
      GhF: f64(4), GhD: f64(4), Gh: f64(4), GhR: f64(4), Gg: f64(4), GsF: f64(4), GsD: f64(4), Gs: f64(4), GsR: f64(4), Gk: f64(4), Gm: f64(4), Gp: f64(4), gp: f64(4),
      Rr: f64(4), aire: f64(4), mou: f64(4), hum: f64(4), tasse: f64(4), tasseAv: f64(4), mur: f64(4), rl: f64(4), rf: f64(4), rb: f64(4), rv: f64(4), vl: f64(4), vt: f64(4), vr: f64(4), gli: f64(4), slip: f64(4), pat: f64(4), Td: f64(4), Fl: f64(4), Ft: f64(4), eauR: f64(4), derive: f64(4),
      touche: new Uint8Array(4), nature: new Int8Array(4), sousRoue: new Uint8Array(4), tenue: f64(4), Nt: f64(4),
      /* force de traction dans le repère de la roue, et son écriture linéaire en fonction de la rotation */
      tF: f64(4), tD: f64(4), rho: f64(4), kx: f64(4), ky: f64(4), ar: f64(4), Dl: f64(4), lx: f64(4), ly: f64(4), lz: f64(4), tw: f64(4), tp: f64(4), bf: f64(4), wa: f64(4), niv: f64(4), Rt: f64(4),
      /* moteur, boîte, trains */
      wm: 0, ws: 0, gaz: 0, file: 0, cvt: K.cvt ? F.boite.cvt[0] : 1, marche: 1, gamme: 'H', rapport: 1, tPasse: 9, cible: 1, coupure: false, parc: false, vivant: true, noye: 0, tNoye: 0, chargeM: 0, relance: 0,
      e4: 0, eAv: 0, eAr: K.pontRigide || F.pontAr === 'rigide' ? 1 : 0, omd: f64(4), wmd: 0, dose: 1, mord: 1, leste: 1, vir: 1, nl: 0, le: new Int8Array(NL),
      /* pilote : posture et ses vitesses ; sa course verticale propre */
      la: 0, lc: 0, ld: 0, lav: 0, lcv: 0, ldv: 0, laa: 0, lca: 0, lda: 0, pr: 0, prv: 0, pilote: true, pied: 0, hisse: 0,
      /* caisse */
      phl: 0, lpx: 0, lpz: 0, ltx: f64(K.nl), ltz: f64(K.nl), pgap: f64(K.np), ptx: f64(K.np), pty: f64(K.np), ptz: f64(K.np), lgap: 0, frotte: 0, racle: 0, tChoc: 9, dvx: 0, dvy: 0, dvz: 0, dax: 0, daz: 0, pic: 0, dernier: 0, bruit: 0, tObs: 9, picR: -1, picX: 0, picY: 0, picZ: 0, tRetourne: 0, ditRetourne: false,
      flx: f64(16), fly: f64(16), flz: f64(16), but: f64(84), nBut: 0, quoi: '', tQuoi: 9, dos: false, fav: f64(4), far: f64(4), dansRoc: f64(4), paroi: new Uint8Array(4),
      /* sommes de forces : au point C, repère du monde */
      Px: 0, Py: 0, Pz: 0, Mx: 0, My: 0, Mz: 0, ix: 0, iy: 0, iz: 0, jx: 0, jy: 0, jz: 0,
      M6: f64(36), L6: f64(36), b6: f64(6), a6: f64(6), g6: f64(6), h6: f64(6),
      nTr: 0, nMu: 0, troncs: [], murs: [], tVois: 0, nBu: 0, bux: f64(12), buz: f64(12), bur: f64(12), buh: f64(12),
      air: 0, dansAir: false, vSaut: 0, auSol: 4, appuiC: 0, Ec: 0, prof: 0, flotte: 0, eauY: -1e9, cour: { x: 0, z: 0 }, tEau: 0, tPlante: 0, plante: false, ddx: 0, ddz: 0, tChute: 0, vTouche: 0, dTouche: 9, tTouche: 0, effort: 0,
      racX: 0, racY: 0, racZ: 0, tGap: 0, ptV: 0, tirX: 0, tirY: 0, tirZ: 0, tirA: 0, tirB: 0, tirC: 0, bra: 0, ratio: 0, TmPrec: 0,
      tr: null, vTr: null, ej: false, autres: [], nAu: 0, tAu: 0, bous: 0, sur: f64(32), iSur: 0, ux: 0, uz: 0,
      /* ordres du moment */
      o: { direction: 0, gaz: 0, freins: 0, mode: 0, bAr: false, L: false, arriere: false, neutre: false, parking: false, treuil: 0, dosage: -1, pousse: false, tient: TIENS, rattrape: 0, pese: 0, avant: 0, cote: 0, debout: 0, auto: true },
      mPrec: false, dPrec: false, ev: [], nEv: 0,
      /* deux derniers états, pour l'image : position, attitude, courses, angles */
      p0: f64(24), p1: f64(24)
    };
    A = aideVide();
    for (i = 0; i < 4; i++) v.roues.push({ x: 0, y: 0, z: 0, course: 0, braquage: 0, angle: 0, omega: 0, charge: K.N0[i], glisse: 0, derive: 0, enfonce: 0, contact: true, nature: 0, moteur: 0, patine: 0, nx: 0, ny: 1, nz: 0, px: 0, py: 0, pz: 0, eau: 0 });
    for (i = 0; i < 24; i++) S.ev.push({ t: '', force: 0, x: 0, y: 0, z: 0, roue: -1, duree: 0, nature: -1 });
    Object.defineProperty(v, '_s', { value: S });      /* cachés : ni copiés, ni enregistrés avec l'état */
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
        else if (change && !seul) continue;      /* une borne ne se relâche que lorsque plus rien ne dépasse */
        else {      /* une contrainte qui glisse doit freiner le glissement, sinon elle reprend */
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

  /*
   * Ce que le moteur retient, gaz fermés (N·m au vilebrequin). D'abord comme tout moteur : on lève le pouce, il freine. Puis, sur une boîte à deux gammes (retient),
   * au bout d'une demi-seconde la courroie se détend : en longue il ne retient presque plus à bas régime, la machine file ; en courte il retient d'autant plus qu'il
   * tourne vite, et la machine descend au pas, un peu plus vite quand c'est plus raide, sans jamais s'emballer. S.file : où l'on en est, de 0 à 1.
   */
  function retenue(S, K, tr) {
    var Mo = K.F.moteur, r = tr / Mo.maxi, a = 0.35 + 0.65 * r;
    return Mo.frein * (S.file > 0 ? a + ((S.marche > 0 && S.gamme === 'L' ? K.file * r * sqrt(r) * pow(r, 0.25) : r) - a) * S.file : a);
  }

  var RECUL = 6.2;      /* m/s */
  function transmission(S, K, F, h) {
    var B = F.boite, Mo = F.moteur, O = S.o, i, j, k, a, x, y, g, tr = S.wm * TR, Tm = 0, Gt, cap, big = 1e9, rE = -1;
    /* ---- gaz et moteur */
    x = O.gaz; if (S.tPasse < (B.duree || 0)) x = 0; if (!S.vivant) x = 0;
    S.gaz += (x - S.gaz) * min(1, h / Mo.reponse);
    x = S.marche < 0 ? -S.ws * K.R[2] : 0;      /* en marche arrière, l'allumage se coupe à 22 km/h : aucun de ces engins n'y va plus vite */
    if (S.coupure) { if (tr < Mo.maxi * 0.985 && x < RECUL - 0.3) S.coupure = false; } else if (tr > Mo.maxi || x > RECUL) S.coupure = true;
    g = S.coupure ? 0 : S.gaz;
    if (K.file) S.file = g > 0.05 ? max(0, S.file - h / 0.1) : min(1, S.file + h / 0.6);
    /* ---- variateur : le rapport qui tient le régime demandé par les gaz */
    if (K.cvt) {
      x = S.marche < 0 ? B.arriere : S.gamme === 'L' ? B.gammeL : 1;
      k = B.regime[0]; if (S.gamme === 'L' && S.marche > 0) { k *= 1.35; k += (0.85 * Mo.maxi - k) * S.file; }      /* en courte, il garde du régime : c'est lui qui retient dans les descentes */
      y = k + (B.regime[1] - k) * pow(g, 0.8);
      y = borne(y / (max(0.5, abs(S.ws)) * TR * B.pont * x), B.cvt[1], B.cvt[0]);
      S.cvt += borne((y - S.cvt) * h / 0.12, -4.0 * h, 5.0 * h);
    }
    Gt = demul(S); S.ratio = Gt;
    if (S.vivant) {
      Tm = g * couple(F, tr) - (1 - g) * retenue(S, K, tr);
      if (tr < Mo.ralenti * 1.15) { x = (Mo.ralenti - tr) * 0.10 + Mo.frein * 0.45; if (x > 0) Tm = max(Tm, min(x, 0.5 * K.coupleMax)); }      /* le ralenti se tient tout seul */
      if (S.noye > 0) Tm *= 1 - 0.8 * S.noye;
    } else Tm = -min(Mo.frein * 1.6, S.wm * Mo.inertie / h);
    Tm *= Tm > 0 ? B.rendement : 1.1;      /* ce que la transmission garde pour elle, dans les deux sens */
    S.chargeM = g;

    /* ---- masses qui tournent, sol compris (de façon implicite) */
    for (i = 0; i < 4; i++) {
      a = S.Dl[i] + S.pale[i]; x = S.rho[i] * (S.kx[i] * S.ar[i] * h + a);      /* N de traction par rad/s */
      DI[i] = K.Iw[i] + h * S.rho[i] * x;
      OF[i] = (K.Iw[i] * S.om[i] - h * S.rho[i] * (S.kx[i] * S.ar[i] * (S.zx[i] - h * S.vl[i]) - a * S.vl[i])) / DI[i];
    }
    DI[4] = 0.05 + 0.10 * K.Iw[2]; OF[4] = S.ws;
    DI[5] = Mo.inertie; OF[5] = S.wm + h * Tm / Mo.inertie;

    /* ---- les liaisons */
    nl = 0;
    if (S.eAr > 0) { cap = S.eAr >= 1 ? big : h * 3000 * S.eAr * S.eAr; k = ligne(-cap, cap); LJ[k + 2] = 1; LJ[k + 3] = -1; }
    k = ligne(-big, big); LJ[k + 4] = 1; LJ[k + 2] = LJ[k + 3] = -0.5;      /* pont arrière */
    if (S.e4 > 0) {
      cap = S.e4 >= 1 ? big : h * 2500 * S.e4 * S.e4; k = ligne(-cap, cap); LJ[k + 4] = 1; LJ[k] = LJ[k + 1] = -0.5;
      cap = S.eAv >= 1 ? big : h * (F.serrage + 2500 * S.eAv * S.eAv); k = ligne(-cap, cap); LJ[k] = 1; LJ[k + 1] = -1;      /* ouvert, il frotte quand même un peu */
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
    /* freins, résistance au roulement, frein de parking. Un seul ordre pour la main et le pied : à l'arrière, le pilote dose selon ce qui pèse encore dessus, sauf si
       les ordres lui disent combien (dosage) */
    S.dose += (borne((S.N[2] + S.N[3]) / (K.N0[2] + K.N0[3]), 0.2, 1) - S.dose) * h / 0.12;
    for (i = 0; i < 4; i++) {
      cap = h * (F.frein[i >> 1] * O.freins * (i < 2 ? 1 : O.dosage < 0 ? S.dose : O.dosage) + S.Rr[i] + 0.6 + (S.parc && i > 1 ? 1500 : 0) + S.eauR[i] * 2);
      k = ligne(-cap, cap); LJ[k + i] = 1;
    }
    if (S.nl === nl) for (i = 0; i < nl; i++) LE[i] = S.le[i];      /* on repart de ce qui tenait et de ce qui glissait il y a un instant */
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
    S.TmPrec = rE >= 0 ? LP[rE] / h : 0;      /* ce qui passe dans l'embrayage, N·m au moteur */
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
      S.G[i] = 0; S.kx[i] = S.ky[i] = S.Dl[i] = 0; S.ar[i] = 1; S.rho[i] = K.R[i]; S.vl[i] = S.Vx[i] * S.Fx[i] + S.Vz[i] * S.Fz[i]; S.vt[i] = 0; S.vr[i] = 0; S.zx[i] *= 0.9; S.zy[i] *= 0.9; S.qs[i] *= 0.98; S.tw[i] = S.tp[i] = 0; S.gp[i] = 1;
      return;
    }
    c = S.slip[i] * S.marche > 0 ? max(0.3, 1 - 2 * (S.Gp[i] - 1)) : 1;       /* des crampons qui poussent gardent leur mordant même en patinant : ils se vident en jetant la terre */
    lh = 1 - (1 - S.Gg[i]) * S.niv[i] * c; ls = 1 - (1 - S.Gm[i]) * lisse(0.8, 5, abs(S.slip[i])) * c; a = lh * S.Gh[i]; S.tp[i] = (S.leste + (S.Gp[i] - S.leste) * S.mord) * (a + ls * S.Gs[i]);
    ls *= 1 - min(0.6, 0.10 + 20 * S.Gk[i]) * exp(-S.qs[i] / (2 * S.Gk[i])); b = ls * S.Gs[i]; W = a + b;
    tF = (lh * S.GhF[i] + ls * S.GsF[i]) / W; tD = (lh * S.GhD[i] + ls * S.GsD[i]) / W; rho = (lh * S.GhR[i] + ls * S.GsR[i]) / W;
    if (S.bous) W *= 1 - 0.5 * S.bous;      /* un autre vient de nous bousculer : on ripe, on ne se couche pas */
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
    S.gp[i] = zx * S.marche > 0 ? S.leste + (S.Gp[i] - S.leste) * S.mord : 1;      /* les crampons sont taillés pour pousser : ils ne freinent, ni ne tiennent de côté, davantage */
    S.kx[i] = S.gp[i] * W * k / K.zx0; S.ky[i] = W * k / K.zy0[i];
    S.Dl[i] = 1.7 * S.gp[i] * W * max(0, 1 - vr / 2.5) * max(0, 1 - sg * sg);      /* amortit la gomme tant qu'elle colle ; quand elle glisse, le frottement suffit */
  }

  /* la rotation est connue : force de traction, moment au moyeu, mémoire du pneu */
  function tirer(S, K, i, h) {
    var W = S.tw[i], gp = S.gp[i], slip, zx, zy, fx, fy, f, sx, sy, sg, a, tF, tD, x, y, z, cx, cy, cz, k;
    if (!(W > 0)) { S.Fl[i] = S.Ft[i] = 0; S.slip[i] = S.om[i] * K.R[i] - S.vl[i]; S.gli[i] *= 0.9; S.niv[i] *= 0.95; return; }
    slip = S.om[i] * S.rho[i] - S.vl[i]; S.slip[i] = slip;
    zx = S.ar[i] * (S.zx[i] + h * slip); zy = (S.zy[i] - h * S.vt[i]) / (1 + h * S.vr[i] / K.Ly);
    fx = S.kx[i] * zx + S.Dl[i] * slip; fy = S.ky[i] * zy - S.Dl[i] * S.vt[i];
    f = sqrt(fx * fx / gp / gp + fy * fy); if (f > W) { fx *= W / f; fy *= W / f; }
    fx += S.pale[i] * slip;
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
   * et son tassement. Écraser la terre qui arrive devant la roue demande une force : c'est la résistance à l'avancement. Elle se compte sur l'épaisseur que la
   * roue peut écraser (zp, un peu plus quand elle patine), jamais sur ce que ses crampons ont emporté : le trou, lui, retient par sa forme.
   *
   * La vase a une épaisseur, et dessous un fond ferme (mol : ce qu'il en reste sous la roue). En la traversant, la roue ne trouve presque rien ; à six centimètres du
   * fond elle commence à porter, au fond elle porte et tient comme sur de la terre (fdF, de 0 à 1). Et des crampons qui brassent la vase la jettent en arrière : c'est une
   * poussée, comme des pales, qui ne doit rien au poids et tout à la vitesse des roues (pale, N par m/s). D'où la conduite : on garde ses gaz.
   */
  function terre(S, K, i, h) {
    var q = S.nature[i], e = S.e[i], m = S.mou[i], vF = S.Vx[i] * S.Fx[i] + S.Vz[i] * S.Fz[i], v = abs(vF), p, d, da, kz, n, zb, zp, A, x, r, fond, W = K.W[i], hum, R = K.R[i], k;
    var vase, creux = 0;
    S.Rt[i] = 0;
    if (q >= 0 && NAT.dur[q]) q = S.sousRoue[i];
    vase = q >= 0 && NAT.vase[q]; if (!vase || !S.touche[i]) S.fdF[i] = S.pale[i] = S.tMol[i] = 0;
    if (!S.touche[i] || m < 0.03 || NAT.dur[q]) { S.e[i] = e * max(0, 1 - h * (v / 0.12 + 1)); S.zc[i] = 0; return; }
    n = NAT.e[q]; hum = S.hum[i]; kz = NAT.kz[q] * (1 - 0.5 * hum); fond = 0.6 * NAT.fond[q]; k = kz;
    if (vase) {
      S.tMol[i] -= h * (1 + v);
      if (S.tMol[i] <= 0) { S.tMol[i] = 0.05; S.creux[i] = S.sol.profondeur ? max(0, S.sol.profondeur(S.hx[i], S.hz[i])) : 0; S.mol[i] = max(0, (S.sol.vase ? S.sol.vase(S.hx[i], S.hz[i]) : NAT.fond[q]) - S.creux[i]); }
      fond = S.mol[i]; k *= 1 + FERME * S.fdF[i];
    }
    d = S.tasse[i] * TASSE; da = S.tasseAv[i] * TASSE;
    A = S.aire[i] + 0.35 * W * sqrt(2 * K.R[i] * (e + d + 0.001));
    p = S.N[i] * m / A;
    zp = pow(p / k, 1 / n); zb = zp - d; if (zb < 0) zb = 0;
    if (zb > e) e += (zb - e) * min(1, h * (v / 0.12 + 5)); else e += (zb - e) * min(1, h * v / 0.12);
    /*
     * Patiner creuse, d'autant plus que la roue est chargée et que le sol la porte mal, jusqu'au fond ferme. Au-delà de 5 m/s, les crampons n'ont plus le
     * temps de se remplir : tourner plus vite ne creuse pas plus vite. Une terre sèche ne donne que sa croûte, quelques centimètres.
     */
    x = min(5, abs(S.slip[i]));
    if (S.fondu[i] <= 0 && x > 0.15) e += h * (0.040 + 0.7 * min(zp, 0.15)) * NAT.creuse[q] * (1 + 0.5 * hum) * (x - 0.15) * pow(p / 20000, 0.7) * (vase ? 1 - S.fdF[i] : kz > 2.4e6 ? max(0, 1 - d / 0.08) : 1);
    if (S.fondu[i] > 0) { S.fondu[i] -= h * (0.3 + v * 4); if (e > zb) e += (zb - e) * min(1, h * 8); }
    if (e > fond) e = fond;
    /* l'enfoncement passe dans le sol */
    S.dc[i] += v * h; S.ec[i] += h;
    if (e > 0.003 && !S.pose && (S.dc[i] > 0.05 + 0.006 * v || S.ec[i] > 0.06 && e > 0.006)) {
      x = min(e, 0.03); d = 0.75 * W; r = 0;      /* le plat du creux est un peu plus large que le pneu : ses bords ne le portent pas */
      if (S.sol.sonde(S.hx[i], S.hz[i], SO, S.hy[i]).h < S.hy[i] - R - 0.015) {      /* la roue ne porte plus que sur les deux lèvres du trou : c'est là que les crampons emportent la terre */
        for (n = -1; n < 2; n += 2) {
          for (k = 0.8; k > 0.15; k -= 0.1) if (S.sol.sonde(S.hx[i] + n * k * R * S.Fx[i], S.hz[i] + n * k * R * S.Fz[i], SO, S.hy[i]).h > S.hy[i] - R * sqrt(1 - k * k) - 0.004) break;
          if (k > 0.15) r = max(r, S.sol.creuser(S.hx[i] + n * k * R * S.Fx[i], S.hz[i] + n * k * R * S.Fz[i], d, x));
        }
        n = NAT.e[q];
      }
      if (!(r > 0)) r = S.sol.creuser(S.px[i], S.pz[i], d, x);
      if (!(r > 0)) r = 0; e -= min(r, e);
      if (vase) { S.mol[i] = max(0, S.mol[i] - r); S.creux[i] += r; } else if (r < 0.15 * x) S.fondu[i] = 0.5;      /* plus rien ne cède : le fond est ferme */
      if (S.dc[i] < 0.05) {      /* sur place, le trou prend la forme de la roue : ses deux bords cèdent aussi */
        for (n = -2 * d; n < 3 * d; n += 4 * d) {
          p = S.sol.sonde(S.hx[i] + n * S.Fx[i], S.hz[i] + n * S.Fz[i], SO, S.hy[i]).h - (S.hy[i] - sqrt(max(0, K.R[i] * K.R[i] - n * n)) + 0.010);
          if (p > 0 && !NAT.dur[SO.t]) S.sol.creuser(S.hx[i] + n * S.Fx[i], S.hz[i] + n * S.Fz[i], d, min(p, 0.03));
        }
        n = NAT.e[q]; d = S.tasse[i] * TASSE;
      } else d = S.tasse[i] * TASSE;
      S.dc[i] = 0; S.ec[i] = 0;
    }
    S.e[i] = e;
    if (vase) { creux = min(0.6, S.creux[i] + e); S.fdF[i] += (1 - lisse(0, 0.06, S.mol[i] - e) - S.fdF[i]) * min(1, h / 0.03); S.pale[i] = PALE * W * min(0.30, creux) * (0.5 + min(9.5, abs(S.slip[i]))); }
    /* devant et derrière, la paroi du trou cède dès que le pneu est plus ferme qu'elle : l'ornière avance avec la roue, le trou s'allonge quand on balance */
    S.mur[i] -= h * (v < 2.5 ? 1 + 2.5 * v : 1);
    if (S.mur[i] <= 0 && !S.pose) {
      S.mur[i] = 0.04; r = S.zc[i] < 0 ? -1 : 1;
      S.tasseAv[i] = S.sol.sonde(S.hx[i] + r * 1.25 * R * S.Fx[i], S.hz[i] + r * 1.25 * R * S.Fz[i], SO, S.hy[i]).tasse;
      if (d + e > 0.02) for (k = -2; k < 3; k++) {
        if (k === 0) continue;
        x = (k === 1 || k === -1 ? 0.45 : 0.78) * R * (k < 0 ? -1 : 1);
        p = S.sol.sonde(S.hx[i] + x * S.Fx[i], S.hz[i] + x * S.Fz[i], SO, S.hy[i]).h - e - (S.hy[i] - sqrt(R * R - x * x)) - 0.008;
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
    x = min(1, abs(S.slip[i]) / max(S.vr[i], 0.05)); x = vase ? creux : min(d + e, zp * (1 + x) / (1 - 0.5 * x)); r = x > da && !(S.rl[i] < S.rf[i] - 0.012 && S.rl[i] > S.rb[i] + 0.012) ? W * kz / (n + 1) * (pow(x, n + 1) - pow(da, n + 1)) * m : 0;
    p = S.N[i] * (S.nx[i] * ROT[2] + S.ny[i] * ROT[5] + S.nz[i] * ROT[8]) * (S.zc[i] < 0 ? -1 : 1);
    r = vase ? min(r * min(1, K.M / 430), 0.5 * K.M * G) : min(r, 1.1 * S.N[i]);      /* une machine légère flotte mieux sur la vase */
    S.Rt[i] = r; r = max(0, r - max(0, p));
    S.zc[i] = borne(S.zc[i] + vF * h, -0.012, 0.012);
    r = -r * S.zc[i] / 0.012;
    S.fx[i] += r * S.Fx[i]; S.fz[i] += r * S.Fz[i];
  }

  /* ================================================================== 8. la caisse contre le sol */

  function pousser(S, fx, fy, fz, rx, ry, rz) {      /* une force du monde, en un point repéré depuis C */
    S.Px += fx; S.Py += fy; S.Pz += fz;
    S.Mx += ry * fz - rz * fy; S.My += rz * fx - rx * fz; S.Mz += rx * fy - ry * fx;
  }

  /*
   * Ce qui bute pour de bon : quand la tôle ou la jante a fini de s'écraser, le véhicule n'entre pas plus loin, quelle que soit sa vitesse. Un contact trop
   * enfoncé est noté ici pendant le calcul des forces, puis arrêté par parois(), d'une impulsion exacte sur tout le système : elle ne rend jamais d'élan.
   */
  function noter(S, X, Y, Z, nx, ny, nz, trop) {
    var k = S.nBut * 7, B = S.but; if (S.nBut >= 12) return;
    S.nBut++; B[k] = X; B[k + 1] = Y; B[k + 2] = Z; B[k + 3] = nx; B[k + 4] = ny; B[k + 5] = nz; B[k + 6] = trop;
  }

  /*
   * Le sabot et ses deux pentes, le long de lignes. Comme sous les pneus, les points de mesure restent fixes au sol pendant que la caisse glisse : une
   * arête passe d'un point à l'autre sans secousse. La force suit la normale de la plaque ; le frottement garde en mémoire quelques millimètres.
   * Un relief entré par un bout, plus haut qu'il n'est avancé, est une paroi : affaire des points et des jantes.
   */
  var PE = f64(64), PZ = f64(64), PL = f64(64), PQ = new Uint8Array(64);
  function plaques(S, K, r, h) {
    var i, k, k0, n1, dl = 0.08, ph, zx = r[2], zz = r[8], l = sqrt(zx * zx + zz * zz), z, za, zb, y, w, x, X, Y, Z, e, n, f, nx, ny, nz, vx, vy, vz, wx = r[9], wy = r[10], wz = r[11], q, cap, som = 0, plus = -9, kp, gap = 9, g, d, bout, but, trop;
    if (l > 0.2) { ph = S.phl + ((S.gx - S.lpx) * zx + (S.gz - S.lpz) * zz) / l; ph -= floor(ph / dl + 0.5) * dl; if (!(abs(ph) < 1)) ph = 0; S.phl = ph; }
    S.lpx = S.gx; S.lpz = S.gz;
    S.lgap -= (abs(S.vx) + abs(S.vy) + abs(S.vz) + 1.6 * (abs(wx) + abs(wy) + abs(wz))) * h;
    if (S.lgap > 0.02) return 0;
    for (i = 0; i < K.nl; i++) {
      x = K.lx[i]; za = K.lz0[i]; zb = K.lz1[i];
      nx = r[1] * K.lny[i] + r[2] * K.lnz[i]; ny = r[4] * K.lny[i] + r[5] * K.lnz[i]; nz = r[7] * K.lny[i] + r[8] * K.lnz[i];
      kp = 140 * K.M * lisse(0.08, 0.45, ny);      /* une plaque de chant ne porte pas : ce sont les points qui touchent */
      if (!(kp > 0)) { gap = min(gap, 0); S.ltx[i] = S.ltz[i] = 0; continue; }
      k0 = floor((za + S.phl) / dl + 0.5); n1 = min(63, floor((zb + S.phl) / dl + 0.5) - k0); d = -9;
      for (k = 0; k <= n1; k++) {
        z = (k + k0) * dl - S.phl; w = dl;
        if (k === 0) { w = z + dl / 2 - za; z = za + w / 2; } else if (k === n1) { w = zb - (z - dl / 2); z = zb - w / 2; }
        y = K.ly0[i] + (K.ly1[i] - K.ly0[i]) * (z - za) / (zb - za); Y = S.gy + r[3] * x + r[4] * y + r[5] * z;
        e = S.sol.sonde(S.gx + r[0] * x + r[1] * y + r[2] * z, S.gz + r[6] * x + r[7] * y + r[8] * z, SO, Y).h - Y;
        PE[k] = e; PZ[k] = z; PL[k] = w; PQ[k] = SO.t; if (e > d) d = e;
      }
      if (-d < gap) gap = -d;
      if (!(d > 0)) { S.ltx[i] = S.ltz[i] = 0; continue; }
      if (d > 0.10) for (bout = 0; bout < 2; bout++) {
        q = bout ? -1 : 1; g = l = 0; for (k = bout ? n1 : 0; k >= 0 && k <= n1 && PE[k] > 0.02; k += q) { l += PL[k]; if (PE[k] > g) g = PE[k]; }
        if (g > max(0.10, 1.2 * l)) for (k -= q; k >= 0 && k <= n1; k -= q) PE[k] = 0;
      }
      var fn = 0, sx = 0, sy = 0, sz = 0, mu = 0;
      but = -1; trop = 0;
      for (k = 0; k <= n1; k++) {
        e = PE[k]; w = PL[k]; if (!(e > 0) || w < 1e-5) continue;
        z = PZ[k]; y = K.ly0[i] + (K.ly1[i] - K.ly0[i]) * (z - za) / (zb - za); q = PQ[k];
        X = r[0] * x + r[1] * y + r[2] * z; Y = r[3] * x + r[4] * y + r[5] * z; Z = r[6] * x + r[7] * y + r[8] * z;
        if (e * ny - NAT.ferme[q] > trop) { trop = e * ny - NAT.ferme[q]; but = k; }
        if (e > 0.20) e = 0.20;
        vx = S.vx + wy * Z - wz * Y; vy = S.vy + wz * X - wx * Z; vz = S.vz + wx * Y - wy * X;
        f = kp * (w / dl) * (e * ny - 0.02 * (vx * nx + vy * ny + vz * nz));
        if (f <= 0) continue;
        cap = w * 0.5 * abs(K.lx[0] - K.lx[2]);
        if (!NAT.dur[q]) { n = 1.5 * cap * NAT.kz[q] * pow(e * ny + 0.004, NAT.e[q]); if (f > n) f = n; mu += NAT.vase[q] ? NAT.c[q] * cap * 0.3 + f * 0.10 : NAT.c[q] * cap * 0.5 + f * max(0.28, 0.9 * NAT.t[q]); } else mu += f * 0.40;
        fn += f; sx += f * X; sy += f * Y; sz += f * Z; S.Ec += kp * (w / dl) * e * e * ny * ny / 2;
      }
      if (but >= 0) { z = PZ[but]; y = K.ly0[i] + (K.ly1[i] - K.ly0[i]) * (z - za) / (zb - za); noter(S, r[0] * x + r[1] * y + r[2] * z, r[3] * x + r[4] * y + r[5] * z, r[6] * x + r[7] * y + r[8] * z, nx, ny, nz, trop); }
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
   * Un point est e mètres sous la surface : par où sort-il ? Par le haut, le long de la pente qui est au-dessus de lui ; ou de côté, par une face, à la distance s
   * dans le sens où le sol descend. Le plus court chemin donne la normale et l'enfoncement vrais, dans SN {nx, ny, nz, enfoncement} : une pente, un dessus de
   * pierre, une paroi. Chercher de côté coûte une vingtaine de coups de sonde : seulement au-delà de 3 cm.
   */
  var SN = f64(4);
  function sortie(sol, x, y, z, e) {
    var gx = (sol.sonde(x + 0.05, z, SO, y).h - sol.sonde(x - 0.05, z, SO, y).h) * 10, gz = (sol.sonde(x, z + 0.05, SO, y).h - sol.sonde(x, z - 0.05, SO, y).h) * 10, a = sqrt(gx * gx + gz * gz), l = sqrt(1 + a * a), p = e / l, s, b, i, u, w, m;
    if (!(l < 1e6)) { SN[0] = SN[2] = 0; SN[1] = 1; SN[3] = e; return; }
    SN[0] = -gx / l; SN[1] = 1 / l; SN[2] = -gz / l; SN[3] = p;
    if (e < 0.03) return;
    if (a < 0.10) {      /* plat au-dessus de lui : un bord, plus loin ? */
      for (s = 0.12; s < 0.75; s *= 1.8) {
        gx = sol.sonde(x + s, z, SO, y).h - sol.sonde(x - s, z, SO, y).h; gz = sol.sonde(x, z + s, SO, y).h - sol.sonde(x, z - s, SO, y).h;
        a = sqrt(gx * gx + gz * gz); if (a > 0.08) break;
      }
      if (!(a > 0.08)) return;
    }
    u = -gx / a; w = -gz / a; a = b = 0;
    for (s = 0.04; s < 0.8; s *= 1.8) { if (sol.sonde(x + u * s, z + w * s, SO, y).h < y) { b = s; break; } a = s; }
    if (!b) return;
    for (i = 0; i < 4; i++) { s = (a + b) / 2; if (sol.sonde(x + u * s, z + w * s, SO, y).h < y) b = s; else a = s; }
    a = (sol.sonde(x + u * (b - 0.03), z + w * (b - 0.03), SO, y).h - sol.sonde(x + u * (b + 0.03), z + w * (b + 0.03), SO, y).h) / 0.06; if (!(a > e / b)) a = e / b;
    l = sqrt(1 + a * a); s = b * a / l; m = lisse(0.75, 1.35, p / s);
    gx = SN[0] * (1 - m) + u * a / l * m; gz = SN[2] * (1 - m) + w * a / l * m; i = SN[1] * (1 - m) + m / l; l = sqrt(gx * gx + gz * gz + i * i) || 1;
    SN[0] = gx / l; SN[1] = i / l; SN[2] = gz / l; SN[3] = min(p, s);
  }

  /* un point dur (compté depuis C) contre le sol ; m : mémoire du frottement */
  function point(S, X, Y, Z, k0, mu0, mx, my, mz, j, w, h) {
    var y = S.gy + Y, e = S.sol.sonde(S.gx + X, S.gz + Z, SO, y).h - y, q = SO.t, nx, ny, nz, p, vx, vy, vz, vn, f, mu, tx, ty, tz, l, a, b, s;
    if (!(e > 0)) { mx[j] = my[j] = mz[j] = 0; S.tGap = -e; return 0; }
    S.tGap = 0; sortie(S.sol, S.gx + X, y, S.gz + Z, e); nx = SN[0]; ny = SN[1]; nz = SN[2]; p = SN[3];
    if (p > NAT.ferme[q]) noter(S, X, Y, Z, nx, ny, nz, p - NAT.ferme[q]);
    if (p > 0.25) p = 0.25;
    vx = S.vx + w[10] * Z - w[11] * Y; vy = S.vy + w[11] * X - w[9] * Z; vz = S.vz + w[9] * Y - w[10] * X;
    vn = vx * nx + vy * ny + vz * nz;
    f = k0 * borne(p - 3.2 * min(p, 0.04) * vn, 0.12 * p, 1.7 * p);      /* la tôle plie et ne rend presque rien */
    S.Ec += k0 * p * p / 2;
    mu = mu0;
    if (!NAT.dur[q]) { s = 1.5 * 0.02 * NAT.kz[q] * pow(p + 0.01, NAT.e[q]); if (f > s) f = s; mu = NAT.vase[q] ? 0.2 : max(mu0, 0.55); }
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
      if (i === K.casque && (!S.pilote || S.pied > 0.5)) continue;
      x = K.cx[i]; y = K.cy[i]; z = K.cz[i];
      if (i === K.casque) { x += 0.24 * S.lc; y += 0.13 * S.ld; z -= 0.16 * S.ld + (S.la > 0 ? 0.30 : 0.17) * min(1, S.la); }      /* la tête suit le pilote, aux cotes de celui que l’on voit */
      X = r[0] * x + r[1] * y + r[2] * z; Y = r[3] * x + r[4] * y + r[5] * z; Z = r[6] * x + r[7] * y + r[8] * z;
      f = point(S, X, Y, Z, K.cm[i] ? 0.55 * k0 : k0, K.cm[i] ? 0.5 : 0.42, S.ptx, S.pty, S.ptz, i, r, h);
      S.pgap[i] = S.tGap > 0.10 ? 0.10 : S.tGap;      /* haut au-dessus du sol, mais peut-être à deux pas d'une paroi : on y regarde tous les dix centimètres */
      if (S.tGap < K.cg[i]) S.lgap = 0;      /* sous le pare-chocs, le sol monte plus haut que le sabot : il va y toucher */
      if (f > 0) { som += f; S.racX = S.gx + X; S.racY = S.gy + Y; S.racZ = S.gz + Z; if (i === K.casque && f > 1200 && S.up < 0.7) S.ej = true; S.frotte = max(S.frotte, min(1, f / (K.M * G) * min(1, S.ptV / 2))); }
    }
    /* roue couchée : c'est le flanc du pneu qui porte, en quatre points qui ne tournent pas avec elle */
    for (i = 0; i < 4; i++) {
      ay = S.ay[i]; if (abs(ay) < 0.5) continue;
      x = S.ax[i]; z = S.az[i]; s = ay > 0 ? -0.5 * K.W[i] : 0.5 * K.W[i];
      a = r[1] * x + r[4] * ay + r[7] * z; X = a * x - r[1]; Y = a * ay - r[4]; Z = a * z - r[7]; c = 0.92 * K.R[i] / sqrt(X * X + Y * Y + Z * Z); X *= c; Y *= c; Z *= c;
      for (j = 0; j < 4; j++) {
        D = j < 2 ? 1 - 2 * j : 0; F = j < 2 ? 0 : 5 - 2 * j; w = i * 4 + j;      /* bas, haut, avant, arrière de la roue */
        som += point(S, S.rx[i] + s * x + D * X + F * (ay * Z - z * Y), S.ry[i] + s * ay + D * Y + F * (z * X - x * Z), S.rz[i] + s * z + D * Z + F * (x * Y - ay * X), 0.4 * k0, 0.65, S.flx, S.fly, S.flz, w, r, h);
      }
    }
    return som;
  }

  /* ================================================================== 9. troncs, murs, parois : on s'arrête, on glisse le long, jamais au travers */

  /* au point (X, Y, Z) compté depuis C, la vitesse le long de n ne descend pas sous « but ». Impulsion exacte, sur tout le système, frottement compris ; la rend (N·s) */
  function arreter(S, r, X, Y, Z, nx, ny, nz, but, mu) {
    var vx = S.vx + r[10] * Z - r[11] * Y, vy = S.vy + r[11] * X - r[9] * Z, vz = S.vz + r[9] * Y - r[10] * X, vn = vx * nx + vy * ny + vz * nz, e, l, tx, ty, tz, vt;
    if (!(vn < but)) return 0;
    e = impulsion(S, r, X, Y, Z, nx, ny, nz); l = (but - vn) / e; bouger(S, r, l);
    /* le long de l'obstacle */
    vx = S.vx + r[10] * Z - r[11] * Y; vy = S.vy + r[11] * X - r[9] * Z; vz = S.vz + r[9] * Y - r[10] * X;
    e = vx * nx + vy * ny + vz * nz; tx = vx - e * nx; ty = vy - e * ny; tz = vz - e * nz; vt = sqrt(tx * tx + ty * ty + tz * tz);
    if (vt > 1e-3) { tx /= vt; ty /= vt; tz /= vt; e = impulsion(S, r, X, Y, Z, tx, ty, tz); bouger(S, r, -min(mu * l, vt / e)); }
    return l;
  }
  /* une butée verticale : point du monde, normale horizontale vers le véhicule, distance qui reste (négative : dedans) */
  function buter(S, r, x, y, z, nx, nz, gap, mu, h, rebond) {
    var X = x - S.gx, Y = y - S.gy, Z = z - S.gz, vn = (S.vx + r[10] * Z - r[11] * Y) * nx + (S.vz + r[9] * Y - r[10] * X) * nz, but = gap > 0 ? -gap / h : min(1.2, -gap * 0.2 / h);
    if (gap < 0.02 && vn < -0.5) but = max(but, -rebond * vn);
    return arreter(S, r, X, Y, Z, nx, 0, nz, but, mu);
  }

  /* depuis (x, z), à la hauteur y, dans la direction (u, w) : où le sol dépasse-t-il y ? entre a, libre, et b, dedans */
  function jusqua(sol, x, y, z, u, w, a, b) {
    var i, s;
    if (!(sol.sonde(x + u * b, z + w * b, SO, y).h > y)) return b;
    for (i = 0; i < 5; i++) { s = (a + b) / 2; if (sol.sonde(x + u * s, z + w * s, SO, y).h > y) b = s; else a = s; }
    return b;
  }

  /*
   * Les parois du terrain (rocher, marche plus haute que les moyeux) et les contacts à bout de course. Le pneu s'écrase, puis la jante bute : la distance
   * à la face, mesurée sur les deux bords de la roue, donne aussi son orientation. Rien ne pousse vers le haut : on ne grimpe pas sur un mur en le heurtant.
   */
  function parois(S, K, r, h) {
    var sol = S.sol, i, k, s, d, a, b, c, jr, w, fx, fz, ux, uz, nx, nz, l, x, y, z, imp = 0, p, B = S.but, va = sqrt(S.vx * S.vx + S.vz * S.vz) * h;
    for (i = 0; i < 4; i++) {
      S.paroi[i] = 0; jr = K.R[i] - K.dj[i]; x = S.hx[i]; y = S.hy[i]; z = S.hz[i];
      if (S.dansRoc[i] > 0.02) {      /* le moyeu est déjà dedans : il ressort de côté, s'il le peut */
        sortie(sol, x, y, z, S.dansRoc[i]);
        if (SN[1] < 0.6) { S.paroi[i] = 1; p = arreter(S, r, S.rx[i], S.ry[i], S.rz[i], SN[0], SN[1], SN[2], min(0.8, SN[3] * 8), 0.3); if (p > imp) { imp = p; S.racX = x; S.racY = y; S.racZ = z; } continue; }
      }
      if (S.fav[i] > jr + K.pas[i] + va && S.far[i] > jr + K.pas[i] + va) continue;
      c = sqrt(S.ax[i] * S.ax[i] + S.az[i] * S.az[i]) || 1; ux = S.ax[i] / c; uz = S.az[i] / c; w = 0.44 * K.W[i];
      for (s = 1; s > -2; s -= 2) {
        d = s > 0 ? S.fav[i] : S.far[i]; if (d > jr + K.pas[i] + va) continue;
        fx = s * S.Fx[i]; fz = s * S.Fz[i];
        d = jusqua(sol, x, y, z, fx, fz, max(0, d - K.pas[i]), d); if (d > jr + va + 0.01) continue;
        a = jusqua(sol, x + w * ux, y, z + w * uz, fx, fz, max(0, d - 2 * w), d + 2 * w); b = jusqua(sol, x - w * ux, y, z - w * uz, fx, fz, max(0, d - 2 * w), d + 2 * w);
        nx = -2 * w * fx + (a - b) * ux; nz = -2 * w * fz + (a - b) * uz; l = sqrt(nx * nx + nz * nz); nx /= l; nz /= l;
        a = a < b ? w : a > b ? -w : 0; k = 2 * w / l;      /* c'est le bord le plus proche de la face qui la touche */
        p = buter(S, r, x + jr * fx + a * ux, y, z + jr * fz + a * uz, nx, nz, (d - jr) * k - abs(a) * sqrt(max(0, 1 - k * k)), 0.35, h, 0.05); if (p > 0) { S.paroi[i] = 1; retenir(S, r, nx, nz, 'rocher'); }
        if (p > imp) { imp = p; S.racX = x + d * fx; S.racY = y; S.racZ = z + d * fz; }
      }
    }
    for (i = 0; i < S.nBut; i++) {
      k = i * 7; p = arreter(S, r, B[k], B[k + 1], B[k + 2], B[k + 3], B[k + 4], B[k + 5], min(0.4, B[k + 6] * 6), 0.35);
      if (p > imp) { imp = p; S.racX = S.gx + B[k]; S.racY = S.gy + B[k + 1]; S.racZ = S.gz + B[k + 2]; }
    }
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
    if (j === 4 || j > 5) { a = 0; b = K.capY; c = j > 5 ? K.flanc : 0; q = K.capB - c; SG[6] = K.capR + c; c += K.capA; } else { a = K.quad ? 0.38 : 0.66; b = K.quad ? K.F.poignees.y - K.yc : 1.2 - K.yc; c = K.quad ? K.F.poignees.z - K.zc : -0.35 - K.zc; q = c; SG[6] = 0.07; }
    SG[0] = S.gx - r[0] * a + r[1] * b + r[2] * c; SG[1] = S.gy - r[3] * a + r[4] * b + r[5] * c; SG[2] = S.gz - r[6] * a + r[7] * b + r[8] * c;
    SG[3] = S.gx + r[0] * a + r[1] * b + r[2] * q; SG[4] = S.gy + r[3] * a + r[4] * b + r[5] * q; SG[5] = S.gz + r[6] * a + r[7] * b + r[8] * q;
  }

  /* ce qui l'arrête dans le sens où il va : n, horizontale, de l'obstacle vers lui */
  function retenir(S, r, nx, nz, quoi) { if ((nx * r[2] + nz * r[8]) * S.marche > 0.5) { S.quoi = quoi; S.tQuoi = 0; S.dos = S.marche < 0; } }
  function obstacles(S, K, r, h) {
    var i, j, t, dx, dz, l, u, x, z, d, nx, nz, imp = 0, p, marge = (abs(S.vx) + abs(S.vz) + 3) * h + 0.02, c, s, a, k, q, hx, hz, X, Z;
    for (j = 0; j < 6; j++) {
      segment(S, K, r, j === 4 ? 6 : j);      /* le corps comble l'espace entre les roues : un tronc mince y entrait de 40 cm */
      dx = SG[3] - SG[0]; dz = SG[5] - SG[2]; l = dx * dx + dz * dz;
      for (i = 0; i < S.nTr; i++) {
        t = S.troncs[i]; if (!t || t.essence > 7) continue;      /* les buissons plient : voir buissons() */
        u = l > 1e-9 ? borne(((t.x - SG[0]) * dx + (t.z - SG[2]) * dz) / l, 0, 1) : 0;
        x = SG[0] + u * dx; z = SG[2] + u * dz; nx = x - t.x; nz = z - t.z; d = sqrt(nx * nx + nz * nz); if (d < 1e-4) { nx = 1; nz = 0; d = 1; }
        q = SG[1] + u * (SG[4] - SG[1]); if (q > nb(t.y, -1e9) + nb(t.h, 99) && t.y !== undefined) continue;
        nx /= d; nz /= d; d -= t.r + SG[6]; if (d > marge) continue;
        p = buter(S, r, x - nx * SG[6], q, z - nz * SG[6], nx, nz, d, 0.35, h, 0.08); if (p > 0) retenir(S, r, nx, nz, 'arbre'); if (p > imp) { imp = p; S.racX = x; S.racY = q; S.racZ = z; }
      }
      for (i = 0; i < S.nMu; i++) {
        t = S.murs[i]; if (!t) continue;
        q = (SG[1] + SG[4]) / 2; if (q > nb(t.y1, 99) || q < nb(t.y0, -99) - 0.3) continue;
        a = nb(t.cap, 0) * RAD; c = cos(a); s = sin(a); hx = t.l / 2; hz = t.L / 2;
        for (k = 0; k < 6; k++) {
          if (k < 2) {      /* un bout du segment contre la boîte */
            x = k ? SG[3] : SG[0]; z = k ? SG[5] : SG[2]; X = (x - t.x) * c + (z - t.z) * s; Z = -(x - t.x) * s + (z - t.z) * c;
            u = borne(X, -hx, hx); a = borne(Z, -hz, hz); nx = X - u; nz = Z - a; d = sqrt(nx * nx + nz * nz);
            if (d > 1e-6) { nx /= d; nz /= d; } else if (hx - abs(X) < hz - abs(Z)) { d = abs(X) - hx; nx = X > 0 ? 1 : -1; nz = 0; } else { d = abs(Z) - hz; nx = 0; nz = Z > 0 ? 1 : -1; }
            u = nx * c - nz * s; nz = nx * s + nz * c; nx = u;
          } else {      /* un coin de la boîte contre le milieu du segment */
            if (l < 1e-9) break;
            X = k & 1 ? hx : -hx; Z = k > 3 ? hz : -hz; p = t.x + X * c - Z * s; a = t.z + X * s + Z * c;
            u = ((p - SG[0]) * dx + (a - SG[2]) * dz) / l; if (u <= 0 || u >= 1) continue;
            x = SG[0] + u * dx; z = SG[2] + u * dz; nx = x - p; nz = z - a; d = sqrt(nx * nx + nz * nz); if (d < 1e-6 || nx * (x - t.x) + nz * (z - t.z) < 0) continue;
            nx /= d; nz /= d;
          }
          d -= SG[6]; if (d > marge || d < -1.2) continue;
          p = buter(S, r, x - nx * SG[6], q, z - nz * SG[6], nx, nz, d, 0.35, h, 0.08); if (p > 0) retenir(S, r, nx, nz, 'mur'); if (p > imp) { imp = p; S.racX = x; S.racY = q; S.racZ = z; }
        }
      }
    }
  }

  /* ================================================================== 10. l'air, l'eau, le treuil, les autres */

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
    if (S.pilote || S.vivant || S.noye > 0) {      /* la prise d'air */
      y = S.gy + r[4] * (E.prise - K.yc) + r[5] * (-0.10 - K.zc);
      if (y < H) { S.tNoye += h; if (S.vivant && S.tNoye > (S.marche < 0 && S.o.rattrape >= 1 ? 5 : 2)) { S.vivant = false; S.noye = 1; dire(v, 'noye', 1, S.gx, y, S.gz); } } else S.tNoye = max(0, S.tNoye - 2 * h);
    }
    if (H < S.gy - 1.6) { for (i = 0; i < 4; i++) S.eauR[i] = 0; S.flotte = 0; return; }
    for (i = 0; i < 4; i++) {
      d = H - (S.hy[i] - K.R[i]); f = borne(d / (2 * K.R[i]), 0, 1); x = f < 0.5 ? 2 * f : 1.6 - 1.2 * f; f = f * f * (3 - 2 * f); S.eauR[i] = 7 * f; if (d > S.prof) S.prof = d;
      if (f <= 0) continue;
      /* les crampons sont aussi des aubes : le bas de la roue jette l'eau derrière elle, et ça pousse */
      y = S.om[i] * K.R[i] - (S.Vx[i] - cx) * S.Fx[i] - (S.Vz[i] - cz) * S.Fz[i]; y = borne(y, -11, 11); y *= AUBE * K.W[i] * x * abs(y); S.eauR[i] += 0.5 * K.R[i] * abs(y);
      pousser(S, y * S.Fx[i], 0, y * S.Fz[i], S.rx[i], S.ry[i], S.rz[i]);
      k = EAU * G * PI * K.R[i] * K.R[i] * K.W[i] * 0.68 * f; som += k;      /* le pneu flotte ; la jante, ouverte, se remplit */
      vx = S.Vx[i] - cx; vy = S.Vy[i]; vz = S.Vz[i] - cz; n = sqrt(vx * vx + vy * vy + vz * vz); a = -500 * (i < 2 ? 0.65 : 0.40) * 2 * K.R[i] * K.W[i] * f * n - 12 * f;      /* les roues arrière suivent dans le sillage */
      pousser(S, a * vx, k + a * vy, a * vz, S.rx[i], S.ry[i], S.rz[i]);
    }
    for (i = 0; i < 4; i++) {      /* la coque : quatre flotteurs, et la surface qu'elle oppose */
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

  /*
   * Le câble ne fait que tirer ; il s'enroule à 30 cm/s à vide, 15 à pleine charge (deux fois un vrai : on n'attend pas une minute), et l'embrayage patine à la force maximale. Au bout, un point
   * fixe ou un autre véhicule : calculé ici, il reçoit aussitôt la force opposée ; venu d'un autre téléphone, on ne tire que le nôtre, l'autre fera sa moitié.
   * T.passif : c'est son treuil qui tire, nous n'avons que le crochet ; le câble est alors un peu plus souple, le réseau n'aime pas les à-coups.
   */
  function treuil(S, K, F, r, h) {
    var T = S.tr, U = T.U, w = T.w, x, y, z, a, b, c, X, Y, Z, l, vx, vy, vz, f, W = w && w._s, L, wx = 0, wy = 0, wz = 0, ox, oy, oz, t = S.tAu, kc = 130000;
    a = T.ax - K.xc; b = T.ay - K.yc; c = T.az - K.zc; X = r[0] * a + r[1] * b + r[2] * c; Y = r[3] * a + r[4] * b + r[5] * c; Z = r[6] * a + r[7] * b + r[8] * c;
    if (W) {
      ox = T.bx - W.K.xc; oy = T.by - W.K.yc; oz = T.bz - W.K.zc; rot(W, RB);
      x = RB[0] * ox + RB[1] * oy + RB[2] * oz; y = RB[3] * ox + RB[4] * oy + RB[5] * oz; z = RB[6] * ox + RB[7] * oy + RB[8] * oz;
      wx = W.vx + RB[10] * z - RB[11] * y; wy = W.vy + RB[11] * x - RB[9] * z; wz = W.vz + RB[9] * y - RB[10] * x;
      T.x = W.gx + x + wx * t; T.y = W.gy + y + wy * t; T.z = W.gz + z + wz * t; ox = x; oy = y; oz = z;
    } else if (w) {
      L = preparer(w.id); if (!ailleurs(w, RB)) { S.tr = null; return; }
      x = RB[0] * T.bx + RB[1] * T.by + RB[2] * T.bz; y = RB[3] * T.bx + RB[4] * T.by + RB[5] * T.bz; z = RB[6] * T.bx + RB[7] * T.by + RB[8] * T.bz;
      ox = x - RB[0] * L.xc - RB[1] * L.yc - RB[2] * L.zc; oy = y - RB[3] * L.xc - RB[4] * L.yc - RB[5] * L.zc; oz = z - RB[6] * L.xc - RB[7] * L.yc - RB[8] * L.zc;
      wx = w.v.x + RB[10] * oz - RB[11] * oy; wy = w.v.y + RB[11] * ox - RB[9] * oz; wz = w.v.z + RB[9] * oy - RB[10] * ox;
      T.x = w.x + x + wx * t; T.y = w.y + y + wy * t; T.z = w.z + z + wz * t; kc = 30000;
    }
    x = T.x - (S.gx + X); y = T.y - (S.gy + Y); z = T.z - (S.gz + Z); l = sqrt(x * x + y * y + z * z) || 1e-6; x /= l; y /= l; z /= l;
    a = T.passif ? (w.treuil ? w.treuil.sens : 0) : S.o.treuil;
    if (a > 0) T.L -= 0.30 * (1 - 0.50 * min(1, T.F / U.force)) * h; else if (a < 0) T.L += 0.22 * h;
    if (T.passif && w.treuil && w.treuil.cable > 0) T.L += (w.treuil.cable - T.L) * min(1, h / 0.4);      /* sa longueur, telle que son téléphone l'annonce */
    T.L = borne(T.L, 0.35, U.cable + 25);
    f = 0; a = l - T.L;
    if (a > 0) {
      vx = S.vx + r[10] * Z - r[11] * Y - wx; vy = S.vy + r[11] * X - r[9] * Z - wy; vz = S.vz + r[9] * Y - r[10] * X - wz;
      f = kc * a - 5200 * (vx * x + vy * y + vz * z); if (f < 0) f = 0;
      if (f > U.force) { if (!T.passif) T.L = l - U.force / kc; f = U.force; T.patine = 0.2; }
      pousser(S, f * x, f * y, f * z, X, Y, Z);
      if (W) { W.jx -= f * x * h; W.jy -= f * y * h; W.jz -= f * z * h; W.ix -= (oy * z - oz * y) * f * h; W.iy -= (oz * x - ox * z) * f * h; W.iz -= (ox * y - oy * x) * f * h; }
    }
    T.F += (f - T.F) * min(1, h / 0.03); T.d = l; T.patine = max(0, T.patine - h);
    if (l > U.cable + 26) S.tr = null;
  }

  /* attitude d'un véhicule dont on n'a que l'état publié : matrice, puis rotation dans le monde ; faux si l'état ne tient pas debout (il vient peut-être du réseau) */
  function ailleurs(w, r) {
    var q = w.q, x = q.x, y = q.y, z = q.z, u = q.w, l = 1 / sqrt(x * x + y * y + z * z + u * u), o = w.w, V = w.v; x *= l; y *= l; z *= l; u *= l;
    r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y - z * u); r[2] = 2 * (x * z + y * u); r[3] = 2 * (x * y + z * u); r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z - x * u);
    r[6] = 2 * (x * z - y * u); r[7] = 2 * (y * z + x * u); r[8] = 1 - 2 * (x * x + y * y);
    r[9] = r[0] * o.x + r[1] * o.y + r[2] * o.z; r[10] = r[3] * o.x + r[4] * o.y + r[5] * o.z; r[11] = r[6] * o.x + r[7] * o.y + r[8] * o.z;
    l = r[0] + r[9] + r[10] + r[11] + w.x + w.y + w.z + V.x + V.y + V.z; return l - l === 0;
  }

  /*
   * Un autre véhicule tout près, avant pas() : on note où sont ses roues, sa caisse et son guidon, et pas() repousse le nôtre, doucement, comme deux grosses
   * bouées. Lui n'est pas touché : son téléphone fait la même chose de son côté. On ne tombe pas de sa machine pour cela. retard : de combien de secondes
   * date ce que l'on sait de lui (il est prolongé d'autant). Rend vrai s'il est assez près pour compter.
   */
  function toucher(v, w, retard) {
    var S = v._s, K = S.K, L, W, r = RB, i, k, a, b, c, d, B, x, y, z;
    if (!w || w === v || !w.q || !w.v || !w.w || !w.roues || !VEHICULES[w.id] || w.present < 0.5 || S.nAu > 4 || !ailleurs(w, r)) return false;
    L = preparer(w.id); x = w.x - v.x; y = w.y - v.y; z = w.z - v.z; a = w.v.x - S.vx; b = w.v.z - S.vz; d = K.rayon + L.rayon + 0.3 + 0.12 * min(60, sqrt(a * a + b * b));
    if (!(x * x + z * z < d * d) || !(abs(y) < 3)) return false;
    W = S.autres[S.nAu] || (S.autres[S.nAu] = { s: f64(49), gx: 0, gz: 0, vx: 0, vy: 0, vz: 0, o: 0, M: 1, tot: 0, dx: 0, dz: 0, x: 0, z: 0, t: 0 }); B = W.s;
    for (i = 0; i < 6; i++) {
      k = i * 7;
      if (i < 4) {
        c = w.roues[i]; a = -c.braquage || 0; b = L.R[i] - 0.05; x = -sin(a) * b; z = -cos(a) * b;
        B[k] = c.x - r[0] * x - r[2] * z; B[k + 2] = c.z - r[6] * x - r[8] * z; B[k + 3] = c.x + r[0] * x + r[2] * z; B[k + 5] = c.z + r[6] * x + r[8] * z; B[k + 1] = B[k + 4] = c.y; B[k + 6] = L.W[i] / 2;
      } else {
        a = i < 5 ? 0 : L.quad ? 0.38 : 0.66; b = i < 5 ? L.capY + L.yc : L.quad ? L.F.poignees.y : 1.2; c = i < 5 ? L.capA + L.zc : L.quad ? L.F.poignees.z : -0.35; d = i < 5 ? L.capB + L.zc : c;
        B[k] = w.x - r[0] * a + r[1] * b + r[2] * c; B[k + 1] = w.y - r[3] * a + r[4] * b + r[5] * c; B[k + 2] = w.z - r[6] * a + r[7] * b + r[8] * c;
        B[k + 3] = w.x + r[0] * a + r[1] * b + r[2] * d; B[k + 4] = w.y + r[3] * a + r[4] * b + r[5] * d; B[k + 5] = w.z + r[6] * a + r[7] * b + r[8] * d; B[k + 6] = i < 5 ? L.capR : 0.07;
      }
    }
    a = 0.375 * L.F.gabarit.L; b = L.F.gabarit.l / 2 - a; B[42] = w.x - r[2] * b; B[43] = B[46] = w.y; B[44] = w.z - r[8] * b; B[45] = w.x + r[2] * b; B[47] = w.z + r[8] * b; B[48] = a;      /* le noyau : d'un pare-chocs à l'autre */
    W.t = borne(nb(retard, 0), 0, 0.4); W.dx = v.x - w.x; W.dz = v.z - w.z; W.x = S.gx; W.z = S.gz; W.gx = w.x; W.gz = w.z; W.vx = borne(w.v.x, -60, 60); W.vy = borne(w.v.y, -60, 60); W.vz = borne(w.v.z, -60, 60); W.o = borne(r[10], -14, 14); W.M = L.M;
    x = 0; for (i = 0; i < 49; i++) x += B[i]; if (x - x !== 0) return false;
    S.nAu++; return true;
  }
  /* la plus courte distance entre deux segments, vue du ciel : place sur le premier, puis du second au premier dx, dz, longueur */
  var RP = f64(4);
  function rapprocher(x, z, ux, uz, X, Z, tx, tz) {
    var wx = x - X, wz = z - Z, a = ux * ux + uz * uz, b = ux * tx + uz * tz, c = tx * tx + tz * tz, d = ux * wx + uz * wz, e = tx * wx + tz * wz, l = a * c - b * b, s = l > 1e-6 ? borne((b * e - c * d) / l, 0, 1) : 0.5, u;
    u = c > 1e-6 ? borne((b * s + e) / c, 0, 1) : 0; s = a > 1e-6 ? borne((b * u - d) / a, 0, 1) : 0;
    RP[0] = s; RP[1] = wx + s * ux - u * tx; RP[2] = wz + s * uz - u * tz; RP[3] = sqrt(RP[1] * RP[1] + RP[2] * RP[2]);
  }
  /*
   * Deux noyaux arrondis, d'un pare-chocs à l'autre, disent de quel côté s'écarter ; les roues, les caisses et les guidons, où l'on se touche vraiment. Une
   * roue passée derrière celle de l'autre ne le retient donc pas : on glisse l'un le long de l'autre, on ne reste pas accroché.
   */
  function autres(S, K, r, h) {
    var n, i, j, k, W, B, t = S.tAu, m, q, ox, oz, ux, uz, ca, cb, cx, cz, a, b, e, l, u, nx, nz, X, Y, Z, vx, vz, vn, f, g, sx = 0, sz = 0;
    ca = 0.375 * K.F.gabarit.L; cb = K.F.gabarit.l / 2 - ca; cx = S.gx - r[0] * K.xc - r[1] * K.yc - r[2] * K.zc; cz = S.gz - r[6] * K.xc - r[7] * K.yc - r[8] * K.zc;
    for (n = 0; n < S.nAu; n++) {
      W = S.autres[n]; B = W.s; ox = W.vx * (t + W.t); oz = W.vz * (t + W.t); m = 2 * K.M * W.M / (K.M + W.M);
      a = W.dx + S.gx - W.x - ox; b = W.dz + S.gz - W.z - oz; l = sqrt(a * a + b * b);
      if (l < 0.8) {      /* l'un dans l'autre (posés au même endroit, ou croisés trop vite) : ils se traversent, et s'écartent au pas */
        if (l < 0.02) continue; nx = a / l; nz = b / l; vn = (S.vx - W.vx) * nx + (S.vz - W.vz) * nz;
        f = m * 1.5 * G * (1 - lisse(0.4, 1.4, vn)) * min(1, l * 8); S.Px += f * nx; S.Pz += f * nz; sx += f * nx; sz += f * nz; continue;
      }
      rapprocher(cx - r[2] * cb, cz - r[8] * cb, 2 * r[2] * cb, 2 * r[8] * cb, B[42] + ox, B[44] + oz, B[45] - B[42], B[47] - B[44]);
      if (RP[3] > 0.05) { a = RP[1] / RP[3]; b = RP[2] / RP[3]; } else { a /= l; b /= l; }      /* de lui à nous */
      /* tous les contacts ensemble : pas plus de sept fois le poids ; davantage au-dessus de 30 km/h l'un contre l'autre, sinon ils se traverseraient */
      q = G * m * max(1, -((S.vx - W.vx) * a + (S.vz - W.vz) * b) / 8); g = W.tot > 7 * q ? 7 * q / W.tot : 1; W.tot = 0;
      for (j = 0; j < 7; j++) {
        if (j < 6) { segment(S, K, r, j); ux = SG[3] - SG[0]; uz = SG[5] - SG[2]; Y = (SG[1] + SG[4]) / 2; }
        for (i = j < 6 ? 0 : 6; i < (j < 6 ? 6 : 7); i++) {
          k = i * 7;
          if (j < 6) {
            if (abs(Y - (B[k + 1] + B[k + 4]) / 2 - W.vy * (t + W.t)) > 0.6) continue;
            rapprocher(SG[0], SG[2], ux, uz, B[k] + ox, B[k + 2] + oz, B[k + 3] - B[k], B[k + 5] - B[k + 2]);
            l = RP[3]; e = SG[6] + B[k + 6] - l; if (!(e > 0)) continue;
            if (l < 0.1) { nx = a; nz = b; } else { nx = RP[1] / l; nz = RP[2] / l; if (nx * a + nz * b < -0.2) continue; }
            X = SG[0] + RP[0] * ux - nx * SG[6] - S.gx; Z = SG[2] + RP[0] * uz - nz * SG[6] - S.gz;
          } else {
            rapprocher(cx - r[2] * cb, cz - r[8] * cb, 2 * r[2] * cb, 2 * r[8] * cb, B[42] + ox, B[44] + oz, B[45] - B[42], B[47] - B[44]);
            e = ca + B[48] - RP[3]; if (!(e > 0)) continue;
            nx = a; nz = b; Y = S.gy; f = (2 * RP[0] - 1) * cb; X = cx + r[2] * f - nx * ca - S.gx; Z = cz + r[8] * f - nz * ca - S.gz;
          }
          vx = S.vx + r[10] * Z - r[11] * (Y - S.gy) - W.vx - W.o * (S.gz + Z - W.gz - oz); vz = S.vz + r[9] * (Y - S.gy) - r[10] * X - W.vz + W.o * (S.gx + X - W.gx - ox); vn = vx * nx + vz * nz;
          f = min(5 * q, m * (vn < 0 ? 260 * min(e, 0.35) - 16 * vn : 260 * min(e, 0.35) * (1 - lisse(0.3, 1.5, vn)))); W.tot += f; f *= g; if (!(f > 0)) continue;      /* il écarte sans jamais lancer */
          vx -= vn * nx; vz -= vn * nz; l = sqrt(vx * vx + vz * vz); u = l > 1e-3 ? min(0.25 * f, 8 * m * l) / l : 0;
          pousser(S, f * nx - u * vx, 0, f * nz - u * vz, 0.5 * X, 0.5 * (Y - S.gy), 0.5 * Z); sx += f * nx - u * vx; sz += f * nz - u * vz; S.racX = S.gx + X; S.racY = Y; S.racZ = S.gz + Z;
        }
      }
    }
    a = sqrt(sx * sx + sz * sz) / (K.M * G); if (a > 0.8) S.bous = max(S.bous, min(1, a - 0.8));
    S.dax += sx / K.M * h; S.daz += sz / K.M * h;      /* choc() n'en fera pas tomber le pilote */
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

  var FS = f64(3);      /* force du ressort et de l'amortisseur, raideur et amortissement à traiter de façon implicite */
  function ressort(S, K, i) {
    var s = S.s[i], d = S.sd[i], k = K.k[i], H = K.haut[i], B = K.bas[i], f = K.Fs0[i] + k * s, kd = k, c, a, x;
    if (s > 0) { f += 0.40 * k * s * s / H; kd += 0.80 * k * s / H; }
    if (f < 0) { f = 0; kd = 0; }      /* ressort détendu : il ne tire pas */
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
    if (S.pied > 0) O.avant = O.cote = O.debout = 0;
    b = O.avant; a = w * w * (b - S.la) - 2 * w * S.lav; a = borne(a, -30, 30); S.laa = a; S.lav = borne(S.lav + h * a, -3.2, 3.2); S.la += h * S.lav;
    b = O.cote; a = w * w * (b - S.lc) - 2 * w * S.lcv; a = borne(a, -30, 30); S.lca = a; S.lcv = borne(S.lcv + h * a, -3.2, 3.2); S.lc += h * S.lcv;
    b = O.debout; a = w * w * (b - S.ld) - 2 * w * S.ldv; a = borne(a, -34, 34); S.lda = a; S.ldv = borne(S.ldv + h * a, -3.6, 3.6); S.ld += h * S.ldv;
  }

  /* ================================================================== 13. un sous-pas */

  var GJ = f64(5 * 6), QJ = f64(5), MJ = f64(5), BI = f64(3);

  /* accélération qui reste à une masse portée par une caisse qui tourne : ω × (ω × r) + 2 ω × v relative */
  function biais(S, x, y, z, vx, vy, vz) {
    var a = S.wx, b = S.wy, c = S.wz, p = b * z - c * y + 2 * vx, q = c * x - a * z + 2 * vy, s = a * y - b * x + 2 * vz;
    /* ω × (ω × r + 2 v) */
    BI[0] = b * s - c * q; BI[1] = c * p - a * s; BI[2] = a * q - b * p;
  }

  /*
   * En assisté, et moitié moins en normal (ordres.rattrape) : sur deux roues, ou en l'air, la machine revient d'elle-même vers ses quatre roues, comme si le pilote se jetait de l'autre côté.
   * De quoi rattraper une roue montée sur une pierre, un nez qui se lève, pas de quoi tenir couché dans un dévers. On peut cabrer : plus haut en normal.
   * À tous les niveaux (ordres.pese), il se couche sur le guidon : dans une montée, dès que l'avant s'allège ; à plat, dès que le nez passe quinze degrés.
   */
  function rattraper(S, K, r) {
    var N = S.N, g = N[0] + N[2], d = N[1] + N[3], t = g + d, p = S.o.rattrape * K.M * G, a = atan2(-r[3], r[4]), sol = t > 0.05 * K.M * G, q = sol ? (g > d) === (a > 0) ? 0 : lisse(0.75, 1, abs(g - d) / t) : S.air > 0.05 ? 0.4 : 0, m;
    if (!S.pilote || abs(a) > 1.35) return;
    if (q > 0) { m = p * q * remet(a, 0.16, S.wz, 0.30); S.Mx += m * r[2]; S.My += m * r[5]; S.Mz += m * r[8]; }
    d = 2 * (N[2] + N[3]) > t;
    if (sol) { q = lisse(0.80, 1, abs(2 * (N[2] + N[3]) - t) / t); a = cabre(S, d ? 2 : 0); if ((a > 0) !== d) q = 0; } else a = asin(borne(-r[5], -1, 1));
    m = q > 0 ? p * q * remet(-a, 0.62 - 0.45 * S.o.rattrape, S.wx, 0.35) : 0; q = (N[2] + N[3]) / t;
    if (sol && q > 0.8 && r[5] < -0.14) {
      a = asin(min(1, -r[5])); d = max(0, cabre(S, 2)); m -= S.o.pese * K.M * G * lisse(0.8, 1, q) * max(lisse(0.12, 0.26, a - d), lisse(0.26, 0.42, d)) * min(0.5, 0.9 * max(0, S.wx) + 2 * max(0, a - atan((K.pz[2] + 0.28 * S.la * K.mr / K.M) / K.yc) + 28 * RAD));
    }
    S.Mx += m * r[0]; S.My += m * r[3]; S.Mz += m * r[6];
  }
  function remet(a, jeu, w, fort) { var b = max(0, abs(a) - jeu); return borne(0.9 * (a > 0 ? b : -b) - 0.10 * w, -fort, fort) * lisse(0, 0.10, b + abs(w) * 0.05); }

  var POUSSE = 800, LEVE = 800;      /* N : ce qu'un pilote à pied pousse et soulève, à chaque coup d'épaule */

  function sousPas(v) {
    var S = v._s, K = S.K, F = S.F, O = S.o, h = K.h, r = ROT, i, j, k, a, b, c, d, x, y, z, m, q, n, up;
    rot(S, r); up = r[4]; S.up = up;
    S.vav = -(S.vx * r[2] + S.vy * r[5] + S.vz * r[8]);
    commander(v, S, K, F, h); posture(S, h);
    /* un quad ne pousse pas plus fort que ce qui garde son nez au sol : l'avant s'allège, les crampons lâchent avant qu'il ne se retourne ; dans du très raide, ils tiennent assez pour qu'il y passe */
    if (K.quad) { i = S.marche < 0 ? 2 : 0; S.mord += (lisse(0, 0.07, (S.N[i] + S.N[i + 1]) / (K.M * G)) - S.mord) * h / 0.10; S.leste = 0.75 + 0.25 * lisse(0.17, 0.42, abs(r[5])); }

    /* ---- direction : au plus 4,5 rad/s ; la roue intérieure braque davantage ; la chasse couche un peu les roues dans le virage */
    S.bra = vers(S.bra, O.direction * K.braquage, 4.5 * h);
    a = tan(S.bra) / K.L; b = 0.7 * F.voies[0];
    S.delta[0] = atan(a * K.L / (1 + a * b)); S.delta[1] = atan(a * K.L / (1 - a * b));
    S.vir = (1 - 0.9 * lisse(0.12, 0.40, S.vav * S.vav * abs(a) / G)) * (1 - 0.6 * lisse(0.3, 0.8, abs(S.bra) / K.braquage));      /* lancé dans un virage, ou guidon braqué, les crampons portent de côté : ils poussent moins, et l'arrière tourne */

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
      if (S.touche[i]) { n++; if (NAT.vase[S.nature[i]]) { S.tenue[i] = VASE; S.Nt[i] = S.N[i]; } else S.tenue[i] = 0; } else if (S.tenue[i] > 0) S.tenue[i] -= h;
      S.Px += S.fx[i]; S.Py += S.fy[i]; S.Pz += S.fz[i];
      S.Mx += S.mx[i] + S.ry[i] * S.fz[i] - S.rz[i] * S.fy[i]; S.My += S.my[i] + S.rz[i] * S.fx[i] - S.rx[i] * S.fz[i]; S.Mz += S.mz[i] + S.rx[i] * S.fy[i] - S.ry[i] * S.fx[i];
    }
    S.auSol = n;

    /* ---- la caisse : sol, air, eau, câble, tractions venues d'ailleurs */
    S.Ec = 0; S.nBut = 0; a = plaques(S, K, r, h); b = points(S, K, r, h); S.appuiC = a + b;
    air(S, F, r);
    if (S.nBu) buissons(S);
    if (S.eauY > -1e8 || S.tNoye > 0 || S.prof > 0 || S.flotte > 0) eau(v, S, K, F, r, h);      /* une fois encore en sortant : il sèche */
    if (S.tr) treuil(S, K, F, r, h);
    if (S.nAu) autres(S, K, r, h);
    if (S.pied > 0.9 && O.pousse && S.marche) {      /* il est descendu : à grands coups d'épaule, il soulève le bout le plus lourd et pousse ; plus rien au petit trot */
      S.hisse += h; a = 1.2 * borne(1 - S.vav * S.marche / 1.6, 0, 1) * lisse(-0.5, 0.6, sin(5 * S.hisse)); b = POUSSE * a; c = LEVE * a; a = 0.5 * K.L * S.marche;
      pousser(S, -r[2] * b * S.marche, -r[5] * b * S.marche + c, -r[8] * b * S.marche, r[2] * a, r[5] * a, r[8] * a);
    } else S.hisse = 0;
    if (O.pese > 0) rattraper(S, K, r);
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
      if (K.arm && i > 1) e += -S.bf[i] * K.arm - S.Td[i] * 1.36;      /* bras oscillant : le frein l'écrase, la chaîne le détend */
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
    var assis = S.pilote && K.mr > 0 && S.pied < 0.98;
    if (assis) {
      m = K.mr * (1 - S.pied); x = K.rx + 0.26 * S.lc; y = K.ry + S.pr + 0.24 * S.ld; z = K.rz - 0.28 * S.la - 0.05 * S.ld;
      mt += m; sx += m * x; sy += m * y; sz += m * z;
      xx += m * (y * y + z * z); yy += m * (x * x + z * z); zz += m * (x * x + y * y); xy -= m * x * y; xz -= m * x * z; yz -= m * y * z;
      biais(S, x, y, z, 0.26 * S.lcv, S.prv + 0.24 * S.ldv, -0.28 * S.lav - 0.05 * S.ldv);
      a = m * (BI[0] + 0.26 * S.lca); b = m * (BI[1] + 0.24 * S.lda); c = m * (BI[2] - 0.28 * S.laa - 0.05 * S.lda);
      fx -= a; fy -= b; fz -= c; mx -= y * c - z * b; my -= z * a - x * c; mz -= x * b - y * a;
      q = borne(S.ld, 0, 1); k = m * (270 - 195 * q); d = m * (12 + 1 * q);
      e = -k * S.pr - d * S.prv + m * G; if (S.pr < -0.05 - 0.17 * q) { e -= m * 1800 * (S.pr + 0.05 + 0.17 * q); k += m * 1800; } else if (S.pr > 0.05) { e -= m * 700 * (S.pr - 0.05); k += m * 700; }
      if (e < -4 * m) { e = -4 * m; k = 0; }      /* il se tient au guidon, sans plus */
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
    if (S.nTr || S.nMu || S.nBut || min(min(S.fav[0], S.fav[1]), min(S.fav[2], S.fav[3])) < 1 || min(min(S.far[0], S.far[1]), min(S.far[2], S.far[3])) < 1) {
      x = S.vx; y = S.vy; z = S.vz; if (S.nTr || S.nMu) obstacles(S, K, r, h); parois(S, K, r, h); x -= S.vx; y -= S.vy; z -= S.vz; if (x * x + y * y + z * z > 4e-4) S.tObs = 0;
      /* l'impulsion reçue entraîne aussi les courses */
      x = (S.vx - ox) / h; y = (S.vy - oy) / h; z = (S.vz - oz) / h;
      A6[0] = r[0] * x + r[3] * y + r[6] * z; A6[1] = r[1] * x + r[4] * y + r[7] * z; A6[2] = r[2] * x + r[5] * y + r[8] * z; A6[3] = (S.wx - o3) / h; A6[4] = (S.wy - o4) / h; A6[5] = (S.wz - o5) / h;
    }
    /* ce que la caisse a changé de vitesse, poids à part, en sept centièmes de seconde : voir choc() */
    a = 1 - h / 0.07; S.dax *= a; S.daz *= a; S.dvx = S.dvx * a + S.vx - ox; S.dvy = S.dvy * a + S.vy - oy + G * h; S.dvz = S.dvz * a + S.vz - oz;
    for (j = 0; j < nj; j++) {
      q = j * 6; a = QJ[j]; for (i = 0; i < 6; i++) a -= GJ[q + i] * A6[i]; a = a / MJ[j] * h;
      if (assis && j === nj - 1) { S.prv = borne(S.prv + a, -6, 6); S.pr = borne(S.pr + h * S.prv, -0.3, 0.16); if (S.pr >= 0.16 && S.prv > 0 || S.pr <= -0.3 && S.prv < 0) S.prv = 0; continue; }
      i = j; b = S.sd[i] + a; if (b > 9) b = 9; else if (b < -9) b = -9;
      c = S.s[i] + h * b; if (c > K.haut[i] + 0.03) { c = K.haut[i] + 0.03; if (b > 0) b = 0; } else if (c < K.bas[i] - 0.02) { c = K.bas[i] - 0.02; if (b < 0) b = 0; }
      S.sd[i] = b; S.s[i] = c; if (K.pontRigide && i === 2) { S.sd[3] = b; S.s[3] = c; }
    }
    if (S.pose >= 1) { a = S.pose >= 2 ? 0 : 0.92; b = S.pose % 1 ? 0.965 : 0.94; S.vx *= a; S.vz *= a; S.wy *= a; S.vy *= b; S.wx *= b; S.wz *= b; }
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
    /* descendre de la selle pour pousser, ou y remonter : une petite seconde, au pas */
    S.pied = vers(S.pied, O.pousse && S.pilote && S.up > 0.6 && abs(S.vav) < (S.pied > 0 ? 2.2 : 1.2) ? 1 : 0, h / 0.9);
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
          else {      /* en rétrogradant, c'est la vitesse du véhicule qui compte : une roue bloquée ne trompe pas la boîte */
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
      S.relance = S.up > 0.35 && S.tNoye <= 0 && S.pilote ? S.relance + h : 0;      /* pilote tombé : le coupe-circuit reste tiré */
      if (S.relance > (S.noye > 0 ? 3 : 1.2)) { S.vivant = true; S.relance = 0; S.tChute = 0; }
    }
  }

  /*
   * Le choc, quoi que l'on heurte : la vitesse que la caisse a perdue ou prise en sept centièmes de seconde. Au-delà de ce que tiennent des bras et des jambes
   * (ordres.tient, m/s), le pilote part ; le siège l'aide à encaisser une chute. On le dit une fois passé, avec sa pointe, un seul par quart de seconde ; sur une piste cassée,
   * il en faut un plus fort pour sortir du lot.
   */
  var TIENS = 5.4;
  function choc(v, S, K, h) {
    var x = S.dvx, y = S.dvy, z = S.dvz, r = ROT, a, b, i;
    S.tChoc += h; S.tObs += h; S.tQuoi += h;
    y = y > 0.7 ? y - 0.7 : y < 0 ? y : 0; a = sqrt(x * x + y * y + z * z);
    if (a > 5) {      /* sans compter ce que lui a donné un autre véhicule */
      x -= S.dax; z -= S.daz; b = x * r[1] + y * r[4] + z * r[7];
      if (sqrt(max(0, x * x + y * y + z * z - b * b) + b * b * (b > 0 ? 0.42 - 0.08 * S.ld : 1)) > S.o.tient) S.ej = true;
    }
    S.bruit += (a - S.bruit) * h / 1.5;
    if (a > S.pic) {
      S.pic = a; S.picR = -1; S.picX = S.racX; S.picY = S.racY; S.picZ = S.racZ;
      if (S.tObs > 0.05) for (b = 2.5, i = 0; i < 4; i++) if (S.touche[i] && S.N[i] > b * K.N0[i]) { b = S.N[i] / K.N0[i]; S.picR = i; S.picX = S.px[i]; S.picY = S.py[i]; S.picZ = S.pz[i]; }
    } else if (a < 0.8 * S.pic) {
      if (S.pic > max(S.tObs < 0.2 ? 0.45 : 1.1, 2.5 * S.bruit) && (S.tChoc > 0.28 || S.pic > 2 * S.dernier)) { dire(v, 'choc', S.pic, S.picX, S.picY, S.picZ, S.picR); S.tChoc = 0; S.dernier = S.pic; }
      S.pic = a;
    }
  }

  /* ce qui vient de se passer : vols, chutes, enlisement */
  function suivre(v, S, K, h) {
    var i, a, b, c, sol = S.auSol > 0 || S.appuiC > 0, O = S.o;
    if (!S.pose) choc(v, S, K, h);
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
    /* ---- le pilote : on ne tient plus sur un quad couché, ni dans un choc trop fort */
    if (S.pied > 0.5) S.ej = false;      /* il est à côté */
    if (S.pilote && K.mr > 0 && !S.pose) {
      if (S.ej || S.up < 0.16) { S.pilote = S.vivant = S.ej = false; S.prv = 0; dire(v, 'ejecte', sqrt(S.vx * S.vx + S.vy * S.vy + S.vz * S.vz), S.gx, S.gy + 0.4, S.gz); }
    }
    /* ---- couché */
    if (S.up < 0.42) { S.tRetourne += h; if (S.tRetourne > 1 && !S.ditRetourne) { S.ditRetourne = true; dire(v, 'retourne', 1, S.gx, S.gy, S.gz); } }
    else if (S.up > 0.6) { S.tRetourne = 0; S.ditRetourne = false; }
    /* ---- de deux mètres en deux mètres, la place où il tenait bien debout : voir redresser() */
    if (S.auSol > 2 && S.up > 0.86 && !S.pose && (S.gx - S.ux) * (S.gx - S.ux) + (S.gz - S.uz) * (S.gz - S.uz) > 4) {
      S.ux = S.gx; S.uz = S.gz; a = place(S, S.gx, S.gz, atan2(-ROT[2], ROT[8]) * DEG, S.gy + 0.4, false);
      if (a === a) { S.iSur = i = (S.iSur + 1) % 8; i *= 4; S.sur[i] = S.gx; S.sur[i + 1] = S.gz; S.sur[i + 2] = a; S.sur[i + 3] = S.gy; }
    }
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

  /* cet arbre s'arrête-t-il plus bas que y ? */
  function dessous(sol, t, y) { return (t.y === undefined ? nb(sol.hauteur(t.x, t.z), y) : t.y) + nb(t.h, 99) < y; }

  /* arbres, buissons, murs, eau du voisinage : relus dix fois par seconde */
  function voisinage(S, K, h) {
    var sol = S.sol, r, i, j, a, b, P, n = 0, dx, dz, d, haut;
    S.tVois -= h;
    if (S.tVois <= 0) {
      S.tVois = 0.1; r = K.rayon + 0.6 + 0.12 * sqrt(S.vx * S.vx + S.vz * S.vz);
      S.nTr = sol.troncs ? sol.troncs(S.gx, S.gz, r, S.troncs) : 0; S.nMu = sol.murs ? sol.murs(S.gx, S.gz, r, S.murs) : 0;
      haut = sol.ponts && sol.ponts.length > 0 && S.gy - nb(sol.hauteur(S.gx, S.gz), S.gy) > 2;      /* sur un pont : les arbres de la rive n'y montent pas tous */
      if (haut) for (i = j = 0; i < S.nTr; i++) { P = S.troncs[i]; if (!dessous(sol, P, S.gy - 0.3)) { S.troncs[i] = S.troncs[j]; S.troncs[j++] = P; } } if (haut) S.nTr = j;
      if (sol.plantesDe && !K.leger) {
        for (a = floor((S.gx - r - sol.x0) / 32); a <= floor((S.gx + r - sol.x0) / 32); a++) for (b = floor((S.gz - r - sol.z0) / 32); b <= floor((S.gz + r - sol.z0) / 32); b++) {
          P = sol.plantesDe(a, b);
          if (P) for (i = 0; i < P.n && n < 12; i++) {
            if (P.essence[i] < 8 || P.h[i] < 0.35 || haut) continue;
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

  /* un buisson plie et retient, sans jamais arrêter : dans le maquis le plus serré, c'est une côte de six degrés, jamais un mur */
  function buissons(S) {
    var i, dx, dz, d, v = sqrt(S.vx * S.vx + S.vz * S.vz), f = 0, m = 0.11 * S.K.M * G;
    if (v < 0.05) return;
    for (i = 0; i < S.nBu; i++) {
      dx = S.bux[i] - S.gx; dz = S.buz[i] - S.gz; d = S.bur[i] + 0.75 - sqrt(dx * dx + dz * dz);
      if (d > 0) f += 330 * min(1, d / 0.8) * min(1.6, S.buh[i]);
    }
    if (f > 0) { f = m * (1 - exp(-f / m)) * min(1, v / 0.6) * (1 + 0.05 * v) / v; pousser(S, -f * S.vx, 0, -f * S.vz, 0, 0.05, 0); }
  }

  /* ================================================================== 15. poser, avancer, publier */

  function lire(S, o) {
    var O = S.o, p;
    if (!o || typeof o !== 'object') {      /* laissé seul : il freine, puis se tient */
      O.gaz = 0; O.freins = abs(S.vav) > 0.5 ? 0.45 : 1; O.parking = true; O.arriere = S.marche < 0; O.neutre = false; O.treuil = 0; O.passe = 0; O.direction = 0; O.dosage = -1; O.pousse = false;
      return;
    }
    O.direction = borne(nb(o.direction, 0), -1, 1); O.gaz = part(o.gaz); O.freins = part(o.freins); O.dosage = o.dosage >= 0 ? part(o.dosage) : -1; O.pousse = !!o.pousser && S.K.quad; O.tient = o.tient > TIENS ? min(12, o.tient) : TIENS; O.rattrape = part(o.rattrape); O.pese = part(o.pese);
    O.arriere = !!o.arriere; O.neutre = !!o.neutre; O.parking = !!o.parking;
    O.mode = o.mode === 'bloque' ? 2 : o.mode === '4rm' ? 1 : 0; O.bAr = !!o.blocageAr; O.L = o.gamme === 'L';
    O.treuil = o.treuil > 0 ? 1 : o.treuil < 0 ? -1 : 0;
    p = o.penche; O.avant = p ? borne(nb(p.avant, 0), -1, 1.5) : 0; O.cote = p ? borne(nb(p.cote, 0), -1, 1) : 0; O.debout = part(o.debout);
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
    for (i = 0; i < 4; i++) { S.s[i] = S.sd[i] = S.om[i] = S.omd[i] = S.zx[i] = S.zy[i] = S.qs[i] = S.e[i] = S.ec[i] = S.dc[i] = S.zc[i] = S.fondu[i] = S.tMol[i] = S.mol[i] = S.creux[i] = S.fdF[i] = S.pale[i] = S.niv[i] = S.gli[i] = S.slip[i] = S.pat[i] = S.derive[i] = S.delta[i] = S.Td[i] = S.bf[i] = S.vl[i] = S.vt[i] = S.mur[i] = S.rl[i] = S.rf[i] = S.rb[i] = S.rv[i] = S.eauR[i] = S.tenue[i] = S.Nt[i] = 0; }
    for (i = 0; i < K.nl; i++) S.ltx[i] = S.ltz[i] = 0;
    for (i = 0; i < K.np; i++) S.pgap[i] = S.ptx[i] = S.pty[i] = S.ptz[i] = 0;
    for (i = 0; i < 16; i++) S.flx[i] = S.fly[i] = S.flz[i] = 0;
    S.la = S.lc = S.ld = S.lav = S.lcv = S.ldv = S.laa = S.lca = S.lda = S.pr = S.prv = 0;
    S.bra = 0; S.wmd = 0; S.gaz = S.file = 0; S.air = 0; S.dansAir = false; S.tRetourne = 0; S.ditRetourne = false; S.tPlante = 0; S.plante = false; S.lgap = 0; S.tVois = S.tEau = 0;
    S.eauY = -1e9; S.prof = S.flotte = S.tNoye = S.noye = 0; S.vivant = true; S.relance = 0; S.tChute = 0; S.pilote = true; S.pied = 0; S.tChoc = S.tObs = S.tQuoi = S.dTouche = 9; S.quoi = ''; S.dvx = S.dvz = S.dax = S.daz = S.pic = S.dernier = S.bruit = 0; S.dvy = 0.7; S.frotte = 0; S.effort = 0; S.dose = S.mord = 1; S.nl = 0;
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
   * creuser, pour que ressorts, pneus et adhérence prennent leur charge. Il ne tombe pas, il ne glisse pas : il est déjà là. S'il y a un pont, c'est dessus ;
   * dessous, avec o.y plus bas que le tablier.
   */
  function placer(v, o) {
    var S = v._s, K = S.K, F = S.F, sol = S.sol, O = S.o, i, j, x = nb(o.x, S.gx), z = nb(o.z, S.gz), cap = nb(o.cap, v.cap) * RAD, oeil = nb(o.y, 1e9), vit = borne(nb(o.vitesse, 0), -10, 45);
    var c = cos(cap), s = sin(cap), h = f64(4), L = K.L / 2, a, b, y = 0, haut = 0, X, Z, r = ROT, pre = [O.gaz, O.freins, O.parking, O.direction, O.dosage];
    vider(S, K);
    if (S.tr) S.tr = null;
    for (i = 0; i < 4; i++) { X = (i & 1 ? 1 : -1) * F.voies[i >> 1]; Z = (i > 1 ? 1 : -1) * L; h[i] = nb(sol.sonde(x + X * c - Z * s, z + X * s + Z * c, SO, oeil).h, 0); y += h[i] / 4; }
    a = (h[0] + h[1] - h[2] - h[3]) / 2 / K.L; b = (h[1] + h[3] - h[0] - h[2]) / 2 / (F.voies[0] + F.voies[1]);
    orienter(S, c, b, s, -s, -a, c); rot(S, r);
    /* rien ne doit traverser : roues sur leurs appuis, sabot au-dessus des pierres */
    for (i = 0; i < 4; i++) haut = max(haut, h[i] - (y + ((i & 1 ? 1 : -1) * F.voies[i >> 1]) * b + (i > 1 ? -1 : 1) * L * a) - 0.05);
    for (i = -1; i <= 1; i++) for (j = -2; j <= 2; j++) {
      X = i * F.gabarit.L * 0.30; Z = j * F.gabarit.l * 0.22;
      haut = max(haut, nb(sol.sonde(x + X * c - Z * s, z + X * s + Z * c, SO, oeil).h, y) + 0.03 - (y + X * b - Z * a + F.garde));
    }
    y += borne(haut, 0, 3) + 0.01;
    S.gx = x + r[0] * K.xc + r[1] * K.yc + r[2] * K.zc; S.gy = y + r[3] * K.xc + r[4] * K.yc + r[5] * K.zc; S.gz = z + r[6] * K.xc + r[7] * K.yc + r[8] * K.zc;
    for (i = 0; i < 4; i++) { S.ph[i] = 0; S.hpx[i] = 1e9; S.hpz[i] = 1e9; }
    S.lpx = S.gx; S.lpz = S.gz; S.phl = 0; S.wm = F.moteur.ralenti / TR; S.ws = 0; S.cvt = K.cvt ? F.boite.cvt[0] : 1; S.rapport = S.cible = 1; S.marche = 1; S.tPasse = 9; S.TmPrec = 0;
    O.gaz = 0; O.freins = 1; O.parking = true; O.arriere = O.neutre = false; O.direction = 0; O.passe = 0; O.treuil = 0; O.dosage = -1; O.pousse = false; S.nAu = 0; S.tAu = 0;
    j = abs(a) + abs(b) + haut < 0.2;      /* sur un sol presque plat, c'est fait en moitié moins de temps */
    S.pose = j ? 2.5 : 2; for (i = 0; i < (j ? 0.30 : 0.45) / K.h; i++) sousPas(v);
    S.pose = j ? 1.5 : 1; for (i = 0; i < (j ? 0.25 : 0.55) / K.h; i++) sousPas(v);
    /* en pente, gomme et terre cèdent encore de quelques centimètres avant de tenir : on attend que ce soit fait */
    S.pose = 0.5; a = S.gx; b = S.gz; j = 0;
    if (vit === 0) for (i = 0; i < 3 / K.h && j < 0.08 / K.h; i++) {
      sousPas(v); X = S.gx - a; Z = S.gz - b; if (X * X + Z * Z > 0.06 || S.up < 0.3) break;
      j = abs(S.vx) + abs(S.vy) + abs(S.vz) + abs(S.wx) + abs(S.wy) + abs(S.wz) < 0.006 ? j + 1 : 0;
    }
    S.pose = 0; S.ej = false; S.dvx = S.dvz = S.pic = S.bruit = 0; S.dvy = 0.7;
    O.gaz = pre[0]; O.freins = pre[1]; O.parking = pre[2]; O.direction = pre[3]; O.dosage = pre[4];
    if (!sain(S)) { S.gx = x; S.gy = y + K.yc; S.gz = z; vider(S, K); }
    S.vx = S.vy = S.vz = S.wx = S.wy = S.wz = 0; for (i = 0; i < 4; i++) S.sd[i] = 0;
    S.prv = 0; S.reste = 0; S.nEv = 0; v.evenements.length = 0; S.ddx = S.gx; S.ddz = S.gz;
    S.ux = S.gx; S.uz = S.gz; for (i = 0; i < 32; i += 4) { S.sur[i] = S.gx; S.sur[i + 1] = S.gz; S.sur[i + 2] = cap * DEG; S.sur[i + 3] = S.gy; }
    aideNeuve(v._a); v.conseil = null; v.bute = ''; v.allure = 0; if (vit !== 0) v._a.tenu = 0;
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

  /* net, là où elle est : son élan est perdu, roues, arbre et moteur compris, et le frein de parc la tient ; en l'air, elle retombe d'aplomb (js/sim/quad-jeu.js, au retour d'un téléphone verrouillé) */
  function immobiliser(v) {
    var S = v._s, i;
    lancerA(S, S.K, S.F, 0); S.rapport = S.cible = 1; S.wx = S.wy = S.wz = 0; S.parc = true; for (i = 0; i < 4; i++) S.sd[i] = 0;
    S.reste = 0; garder(S, S.p1); garder(S, S.p0); publier(v, 1); return v;
  }

  /* avance de dt secondes */
  function pas(v, ordres, dt) {
    var S = v._s, K = S.K, h = K.h, n, k;
    v.evenements.length = 0; S.nEv = 0;
    dt = borne(nb(dt, 0), 0, 0.1);
    lire(S, ordres);
    if (!S.pilote) { S.o.gaz = S.o.direction = 0; S.o.freins = 0.35; S.o.dosage = -1; S.o.parking = true; S.o.passe = 0; }      /* personne aux commandes : le moteur calé, resté en prise, le retient */
    S.reste += dt; n = floor(S.reste / h + 1e-6); S.reste = max(0, S.reste - n * h);
    if (n > 0) {      /* ce qu'un autre véhicule a tiré au bout de son câble depuis la dernière fois */
      k = 1 / (n * h); S.tirX = S.jx * k; S.tirY = S.jy * k; S.tirZ = S.jz * k; S.tirA = S.ix * k; S.tirB = S.iy * k; S.tirC = S.iz * k;
      S.jx = S.jy = S.jz = S.ix = S.iy = S.iz = 0;
    }
    for (k = 0; k < n; k++) {
      S.tAu = k * h; garder(S, S.p0); voisinage(S, K, h);
      sousPas(v);
      if (!sain(S)) secours(v);
      garder(S, S.p1);
    }
    S.nAu = 0; S.tAu = 0; S.bous = max(0, S.bous - dt);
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

  /* dans la vase, une roue lancée flotte d'un appui à l'autre, quelques millièmes de seconde : elle n'en sort pas. On la publie posée tant qu'elle y a touché depuis moins d'un dixième de seconde,
     sous son moyeu, à sa dernière charge ; sinon le pneu, le bruit et les projections clignotent. Les forces, elles, n'en savent rien. */
  var VASE = 0.1;
  /* de combien le bas de la roue est sous le sol d'origine : l'ornière creusée, et ce qui cède encore sous elle */
  function enfonce(S, K, i) {
    if (!S.touche[i] && !(S.tenue[i] > 0) || S.touche[i] && S.mou[i] < 0.03) return 0;
    return max(0, S.e[i], (S.sol.profondeur ? nb(S.sol.profondeur(S.hx[i], S.hz[i]), 0) : 0) + S.sol.sonde(S.hx[i], S.hz[i], SO, S.hy[i]).h - S.hy[i] + K.R[i] - (S.touche[i] ? borne(K.R[i] - S.cy[i], 0, 0.03) : 0));
  }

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
    v.vitesse = S.vav; v.auSol = S.auSol; v.air = S.air; v.retourne = S.tRetourne; v.effort = S.effort; v.racle = S.frotte; v.freins = S.o.parking ? 0 : S.o.freins;
    for (i = 0; i < 4; i++) {
      w = v.roues[i]; s = entre(P, Q, 7 + i, a); x = K.px[i]; y = K.py[i] + K.uy[i] * s; z = K.pz[i] + K.uz[i] * s;
      w.x = entre(P, Q, 0, a) + r[0] * x + r[1] * y + r[2] * z; w.y = entre(P, Q, 1, a) + r[3] * x + r[4] * y + r[5] * z; w.z = entre(P, Q, 2, a) + r[6] * x + r[7] * y + r[8] * z;
      w.course = s; w.braquage = i < 2 ? entre(P, Q, 15 + i, a) : 0; w.angle = abs(Q[11 + i] - P[11 + i]) > 100 ? Q[11 + i] : entre(P, Q, 11 + i, a);
      w.omega = S.om[i]; w.charge = S.touche[i] ? S.N[i] : S.tenue[i] > 0 ? S.Nt[i] : 0; w.glisse = S.gli[i]; w.derive = S.derive[i]; w.enfonce = enfonce(S, K, i); w.contact = S.touche[i] === 1 || S.tenue[i] > 0; if (S.touche[i]) w.nature = S.nature[i];
      w.moteur = S.Td[i]; w.patine = S.pat[i]; if (S.touche[i]) { w.nx = S.nx[i]; w.ny = S.ny[i]; w.nz = S.nz[i]; w.px = S.px[i]; w.py = S.py[i]; w.pz = S.pz[i]; } else if (w.contact) { w.px = w.x - w.nx * K.R[i]; w.py = w.y - w.ny * K.R[i]; w.pz = w.z - w.nz * K.R[i]; } w.eau = min(1, S.eauR[i] / 7);
    }
    v.moteur.tours = S.wm * TR; v.moteur.regime = borne(S.wm * TR / F.moteur.maxi, 0, 1.05); v.moteur.charge = S.chargeM; v.moteur.marche = S.vivant; v.moteur.noye = S.noye;
    v.boite.gamme = S.gamme; v.boite.ratio = abs(S.ratio); v.boite.rapport = S.parc ? 'P' : S.marche < 0 ? 'R' : S.marche === 0 ? 'N' : K.cvt ? S.gamme : S.rapport;
    v.transmission.mode = S.e4 < 0.5 ? '2rm' : S.eAv < 0.5 ? '4rm' : 'bloque'; v.transmission.avant = S.eAv >= 1; v.transmission.arriere = S.eAr >= 1; v.transmission.engage = S.e4;
    v.pilote.avant = min(1, entre(P, Q, 17, a)); v.pilote.cote = entre(P, Q, 18, a); v.pilote.debout = entre(P, Q, 19, a); v.pilote.appui = entre(P, Q, 20, a); v.pilote.ejecte = !S.pilote;
    v.pilote.apied = S.pied; v.eau.profondeur = S.prof; v.eau.flotte = S.flotte;
    if (S.tr && !S.tr.passif) { w = v.treuil || (v.treuil = S.vTr || (S.vTr = { x: 0, y: 0, z: 0, longueur: 0, force: 0, sens: 0, tendu: false, cable: 0 })); w.x = S.tr.x; w.y = S.tr.y; w.z = S.tr.z; w.longueur = S.tr.d; w.force = S.tr.F; w.sens = S.o.treuil; w.tendu = S.tr.F > 30; w.cable = S.tr.L; }
    else v.treuil = null;
  }

  /* ================================================================== 16. remettre sur ses roues, treuil, énergie */

  /* sans y, là où il y a un pont : dessous si le véhicule est tout près, et plus bas qu'à mi-hauteur ; sinon, dessus */
  function replacer(v, o) {
    var S = v._s, sol = S.sol, x, z, h, d;
    o = o || {}; if (nb(o.y, 1e9) < 1e9 || !sol.ponts || !sol.ponts.length) return placer(v, o);
    x = nb(o.x, S.gx); z = nb(o.z, S.gz); h = nb(sol.hauteur(x, z), 0); d = sol.sonde(x, z, SO, 1e9).h;
    return placer(v, d > h + 2 && S.gy < (h + d) / 2 && (x - S.gx) * (x - S.gx) + (z - S.gz) * (z - S.gz) < 3600 ? { x: x, z: z, y: h + 0.6, cap: o.cap, vitesse: o.vitesse } : o);
  }

  var MURS = [], TRONCS = [];
  /* à combien du mur m est le point (x, z) ? S.murs en rend de plus lointains ; et sur un pont la pile est dessous, dessous le parapet est au-dessus */
  function contre(m, x, z, h) {
    var a = nb(m.cap, 0) * RAD, c = cos(a), s = sin(a), X = abs((x - m.x) * c + (z - m.z) * s) - m.l / 2, Z = abs((z - m.z) * c - (x - m.x) * s) - m.L / 2;
    return nb(m.y1, 1e9) < h + 0.2 || nb(m.y0, -1e9) > h + 1.7 ? 1e9 : X > 0 && Z > 0 ? sqrt(X * X + Z * Z) : max(X, Z);
  }

  /*
   * Peut-on poser le véhicule en (x, z) ? Rend le cap à lui donner : le sien, ou celui de la pente si elle le prendrait trop de travers ; NaN si l'endroit ne
   * vaut rien : trop raide, trop mou, déjà creusé, sous l'eau, contre un tronc ou un mur. force : l'endroit est imposé, on ne demande que le cap.
   */
  function place(S, x, z, cap, y, force) {
    var K = S.K, F = S.F, sol = S.sol, e = 0.45 * K.L, a, b, c, d, i, k, h = 0, q, r = F.gabarit.L / 2 + 0.12;
    a = sol.sonde(x + e, z, SO, y).h - sol.sonde(x - e, z, SO, y).h; b = sol.sonde(x, z + e, SO, y).h - sol.sonde(x, z - e, SO, y).h; d = sqrt(a * a + b * b) / (2 * e);      /* la pente ; (a, b) la monte */
    if (!(d < 0.62) && !force) return NaN;
    c = cos(cap * RAD); i = sin(cap * RAD); q = abs(a * c + b * i) / (2 * e);      /* ce qui en reste en travers */
    if (q > 0.40) { a = atan2(a, -b) * DEG; b = ((a - cap) % 360 + 540) % 360 - 180; cap = abs(b) < 90 ? a : a + 180; c = cos(cap * RAD); i = sin(cap * RAD); }
    if (force) return cap;
    for (d = -1; d < 2; d++) {
      a = x + i * d * 0.8 * e; b = z - c * d * 0.8 * e; q = sol.sonde(a, b, SO, y); h = q.h; q = q.t;
      if (!NAT.dur[q] && (pow(26000 / (NAT.kz[q] * (1 - 0.5 * SO.m)), 1 / NAT.e[q]) > 0.07 || sol.profondeur && sol.profondeur(a, b) > 0.09)) return NaN;
      if (sol.eau && sol.eau(a, b) - h > 0.35) return NaN;
      if (sol.murs) for (k = sol.murs(a, b, r, MURS); k > 0; k--) if (contre(MURS[k - 1], a, b, h) < r) return NaN;
      if (sol.troncs) for (k = sol.troncs(a, b, r + 0.2, TRONCS); k > 0; k--) if (TRONCS[k - 1].essence < 8 && !dessous(sol, TRONCS[k - 1], h)) return NaN;
    }
    return cap;
  }

  /*
   * Remettre sur ses roues, au plus près : là où il est, sinon à la dernière place où il tenait bien debout (dans la boue, c'est le bord), sinon tout autour,
   * jamais plus haut. En travers d'une forte pente, il est posé dans le sens de la pente : il ne retombera pas.
   */
  function redresser(v) {
    var S = v._s, x = v.x, z = v.z, y = S.gy + 0.4, h0 = S.sol.sonde(x, z, SO, y).h, i, k, a, b, c = place(S, x, z, v.cap, y, false), d;
    S.tVois = 0;
    for (i = 0; i < 8 && c !== c; i++) {
      k = ((S.iSur + 8 - i) % 8) * 4; a = S.sur[k] - x; b = S.sur[k + 1] - z; if (a * a + b * b > 400) break;
      d = S.sur[k + 3] + 0.4; c = place(S, S.sur[k], S.sur[k + 1], S.sur[k + 2], d, false); if (c === c) { x += a; z += b; y = d; }
    }
    for (d = 1.5; d < 14 && c !== c; d += 1.5) for (k = 0; k < 12 && c !== c; k++) {
      a = d * sin(k * PI / 6); b = d * cos(k * PI / 6); c = S.sol.sonde(x + a, z + b, SO, y).h - h0; if (c > 0.4 || c < -0.4 - d) { c = NaN; continue; }      /* ni en bas du pont, ni de la falaise */
      c = place(S, x + a, z + b, v.cap, y, false); if (c === c) { x += a; z += b; }
    }
    return placer(v, { x: x, z: z, y: y, cap: c === c ? c : place(S, x, z, v.cap, y, true) });
  }

  /* du point (a, b, c) du véhicule V au point (x, y, z) du monde : v porte son état complet, ou seulement ce qu'il publie ; r : son attitude */
  function ecart(v, r, a, b, c, x, y, z) {
    var S = v._s, K = S && S.K;
    if (S) { a -= K.xc; b -= K.yc; c -= K.zc; }
    x -= (S ? S.gx : v.x) + r[0] * a + r[1] * b + r[2] * c; y -= (S ? S.gy : v.y) + r[3] * a + r[4] * b + r[5] * c; z -= (S ? S.gz : v.z) + r[6] * a + r[7] * b + r[8] * c;
    EC[0] = x; EC[1] = y; EC[2] = z; return sqrt(x * x + y * y + z * z);
  }
  var EC = f64(3);

  /*
   * Le treuil. c : {x, y, z}, un point fixe (y facultatif : cinquante centimètres au-dessus du sol), ou {vehicule: w}. Avec un véhicule d'un autre téléphone, un quad
   * sans treuil s'accroche aussi : c'est alors le treuil de l'autre qui tire (parLui : même si l'on en a un).
   */
  function accrocher(v, c) {
    var S = v._s, U = S.F.treuil, w = c && c.vehicule, W = w && w._s, T, F, Q, b, d = 1e9, e, l, z, r = ROT;
    if (!c || w === v || c.vehicule !== undefined && (!w || !w.q || !w.v || !w.w || !VEHICULES[w.id])) return false;
    T = { x: c.x, y: c.y, z: c.z, w: w || null, U: U, passif: !!w && !W && (!U || !!c.parLui), ax: 0, ay: 0, az: 0, bx: 0, by: 0, bz: 0, L: 0, F: 0, d: 0, patine: 0 };
    if (T.passif) T.U = VEHICULES[w.id].treuil;
    if (!T.U) return false;
    rot(S, r);
    if (!w) {
      if (T.y === undefined) T.y = S.sol.sonde(T.x, T.z, SO, S.gy + 3).h + 0.5;
      T.ay = U.y; T.az = U.z; d = ecart(v, r, 0, U.y, U.z, T.x, T.y, T.z);
    } else {
      if (W) rot(W, RB); else if (!ailleurs(w, RB)) return false;
      /* d'un côté la sortie du câble, de l'autre l'attache la plus proche, devant ou derrière */
      F = T.passif ? w : v; Q = T.passif ? v : w; b = VEHICULES[F.id].treuil; ecart(F, T.passif ? RB : r, 0, b.y, b.z, 0, 0, 0); T.x = -EC[0]; T.y = -EC[1]; T.z = -EC[2];
      F = VEHICULES[Q.id];
      for (e = -1; e < 2; e += 2) {
        z = e * (F.gabarit.l / 2 - 0.08); l = ecart(Q, T.passif ? r : RB, 0, F.garde + 0.18, z, T.x, T.y, T.z); if (!(l < d)) continue; d = l;
        if (T.passif) { T.ay = F.garde + 0.18; T.az = z; T.by = b.y; T.bz = b.z; } else { T.ay = b.y; T.az = b.z; T.by = F.garde + 0.18; T.bz = z; }
      }
      if (!T.passif && d < 1e9) { ecart(Q, RB, 0, T.by, T.bz, T.x, T.y, T.z); T.x -= EC[0]; T.y -= EC[1]; T.z -= EC[2]; }
    }
    if (!(d < T.U.cable + (T.passif ? 3 : 0)) || d < 0.3) return false;      /* trop loin, trop près, ou un point qui n'en est pas un */
    T.d = d; T.L = d + 0.02; S.tr = T; publier(v, S.reste / S.K.h);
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
    if (S.pilote && K.mr > 0 && S.pied < 0.98) {
      m = K.mr * (1 - S.pied); x = K.rx + 0.26 * S.lc; y = K.ry + S.pr + 0.24 * S.ld; z = K.rz - 0.28 * S.la - 0.05 * S.ld;
      a = 270 - 195 * borne(S.ld, 0, 1); E += masse(m, x, y, z, 0, S.prv, 0) + m * (a * S.pr * S.pr / 2 - G * S.pr);
    }
    return E + S.Ec + S.F.moteur.inertie * S.wm * S.wm / 2;
  }
  /* ================================================================== 17. les aides : elles changent des ordres, jamais des forces */

  function aideVide() {
    return {
      dir: 0, gaz: 0, lim: 0, tient: 0, leve: false, auto: 0, tAuto: 0, retenu: false, vivant: false, marge: 4 * RAD, sol: 0, tenu: 0, tTenu: 0, rate: 0, ar: false, relache: false, tFrein: 0, bloc: 1, avant: 0, cote: 0, debout: 0, secousse: 0, rude: 0, brasse: 0, tSaut: 0, descend: 0, gm: 1, main: 9, vRef: 4, tAllure: 0,
      patine: 0, pointe: 0, report: 0, lat: 0, derive: 0, vire: 0, sort: 0, vide: 0, ecart: 0, coince: 0, vase: 0, bute: 0, candidat: null, dernier: null, tCand: 0, tCons: 0, calme: 0, tLibre: 9, piste: null, autre: 0, PI: {}, QI: {}, PB: {}, garde: 0, vise: 0, lacet: 0, echecs: 0, fixe: 0, fx: 0, fz: 0, ex: 0, ez: 0, tx: 0, tz: 0, compte: false,
      ordres: { direction: 0, gaz: 0, freins: 0, dosage: -1, pousser: false, tient: TIENS, rattrape: 0, pese: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, parking: false, neutre: false, boite: 'auto' }
    };
  }
  /* véhicule reposé : le pilote se rassoit, tout repart */
  function aideNeuve(A) {
    A.dir = A.gaz = A.patine = A.pointe = A.report = A.lat = A.derive = A.vire = A.sort = A.vide = A.ecart = A.coince = A.vase = A.bute = A.avant = A.cote = A.debout = A.secousse = A.rude = A.brasse = A.tSaut = A.descend = A.tFrein = A.tTenu = A.tCand = A.tCons = A.calme = A.tient = A.lim = A.rate = A.garde = A.vise = A.lacet = A.fixe = A.auto = A.tAuto = 0; A.bloc = A.gm = A.tenu = 1; A.main = A.tLibre = 9; A.vRef = 4;
    A.mains = A.ar = A.relache = A.retenu = A.vivant = A.compte = false; A.candidat = A.dernier = A.piste = null;
  }
  function tend(v, but, dt, tau) { return v + (but - v) * (1 - exp(-dt / tau)); }

  /*
   * La part de gaz qui donne juste ce que les roues motrices peuvent passer au sol : le couple que la terre tient, plus celui qu'il faut au moteur pour
   * prendre ses tours pendant que le véhicule accélère (en courte, c'est presque tout). Plus de 1 : le sol tient tout ce que le moteur donne.
   */
  function tenable(S, A, K, dt, monte, leve) {
    var W = S.tp, F = K.F, tr = S.wm * TR, B = F.moteur.frein * (0.35 + 0.65 * tr / F.moteur.maxi), q = max(4, abs(S.ratio)), u = S.alat / 0.62, a, b;
    a = S.eAr > 0.5 ? W[2] + W[3] : 2 * min(W[2], W[3]); if (S.e4 > 0.5) a += S.eAv > 0.5 ? W[0] + W[1] : 2 * min(W[0], W[1]);
    a *= sqrt(1 - min(0.9, u * u)); A.leve = a > leve; a = min(a, leve);
    b = 0.7 * max(0, (a - S.Rt[0] - S.Rt[1] - S.Rt[2] - S.Rt[3]) / K.M - G * monte);
    if (K.cvt) b *= lisse(0.93, 0.995, q / (F.boite.cvt[0] * F.boite.pont * (S.gamme === 'L' ? F.boite.gammeL : 1)));      /* la courroie change de rapport : les tours du moteur ne montent plus */
    a = a * K.R[2] / q / F.boite.rendement + F.moteur.inertie * b * q / K.R[2];
    A.tient = tend(A.tient || a, a, dt, a > A.tient ? 0.08 : 0.16);
    a = (A.tient + B) / (couple(F, tr) + B);
    return tr < F.boite.embraye[0] * 1.06 ? max(a, 0.65) : a;      /* l'embrayage n'a pas encore pris */
  }

  /* la poussée (N) qui lèverait l'avant : le poids tient sur l'empattement, pilote compris. marge : ce qu'on laisse sur l'avant (part du poids), pour guider */
  function levier(S, K, tang, marge) {
    var b = K.pz[2] + 0.28 * S.la * K.mr / K.M, p = S.e4 < 0.5 ? 0 : 0.8 * S.o.pese * lisse(0.12, 0.26, tang) * min(0.5, 2 * max(0, tang - atan(b / K.yc) + 28 * RAD));      /* p : le pilote couché sur le guidon, voir rattraper() */
    return K.M * G * max(0.2, (cos(tang) * b - marge * K.L + p) / (K.yc + 0.02) - 0.5 * max(0, S.wx));
  }
  /* pouce enfoncé et guidon braqué, c'est tourner qu'il veut : la part de gaz qui lui reste à cette vitesse. Une petite correction, un coup de guidon bref n'ôtent rien */
  function tourne(A, vit, mini, marge) {
    return A.vire > 0.25 ? 1 - lisse(0.85, 1.15 + marge, vit / (mini + 32 * pow((1 - A.vire) / 0.75, 1.7))) : 1;
  }

  /* de combien le nez est levé par rapport au sol que touchent les roues arrière (j = 2), ou avant (j = 0) ; rad */
  function cabre(S, j) {
    var x = 0, y = 0, z = 0, i;
    for (i = j; i < j + 2; i++) if (S.touche[i]) { x += S.nx[i]; y += S.ny[i]; z += S.nz[i]; }
    i = sqrt(x * x + y * y + z * z); return i > 0 ? asin(borne(-(ROT[2] * x + ROT[5] * y + ROT[8] * z) / i, -1, 1)) : 0;
  }

  /* la pente du terrain sous le véhicule (rad, > 0 : nez en haut), sans compter les trous que ses roues y ont creusés : enlisé de l'arrière, on est à plat quand même */
  function penteVraie(S, K, tang) {
    var sol = S.sol, x = S.hx, z = S.hz;
    return sol.profondeur ? tang - (sol.profondeur(x[2], z[2]) + sol.profondeur(x[3], z[3]) - sol.profondeur(x[0], z[0]) - sol.profondeur(x[1], z[1])) / 2 / K.L : tang;
  }

  /*
   * Une fois par image, avant pas(). joueur : ce que font les doigts et l'inclinaison du téléphone ; reglages.niveau :
   *   'assiste'   direction : bornée et adoucie selon la vitesse, elle contre-braque quand l'arrière part, ouvre le virage quand deux roues se lèvent, ramène du bord de la piste ;
   *               gaz : retenus quand ça patine, que le nez se lève, que la caisse penche, au-delà de v.allure (on freine aussi, s'il le faut), ou qu'il braque pour rester sur la
   *               piste et élargit quand même ; freins : l'avant ne se bloque pas ; et l'assiette en l'air, la retenue en descente, le maintien en pente, la posture, les conseils
   *   'normal'    gaz à peine retenus (tête-à-queue, trou qui se creuse), freins bruts, sauf une touche quand un quad va passer par-dessus ; maintien en pente, posture
   *   'realiste'  gaz et freins bruts ; posture, tant que le joueur ne se penche pas lui-même
   * Sans assistance, le guidon tourne d'autant moins que l'on va vite, comme sous des bras (à 40 km/h, quatre degrés suffisent à se coucher : un téléphone
   * n'a pas cette finesse), sans jamais empêcher la faute ; et il suit un peu l'arrière qui part.
   * Partout : à l'arrêt, le frein relâché puis tenu un instant passe la marche arrière ; planté à plat, elle passe aussitôt, pour balancer. La pédale
   * de frein devient alors celle des gaz ; celle des gaz arrête, puis repart en avant. joueur.arriere la commande directement, pédales inchangées.
   */
  function aider(v, joueur, reglages, dt, ordres) {
    var S = v._s, A = v._a, K = S.K, j = joueur || A.ordres, O = ordres || A.ordres, niveau = reglages && reglages.niveau, assiste = niveau === 'assiste', realiste = niveau === 'realiste';
    var vit = S.vav, av = abs(vit), dir = borne(nb(j.direction, 0), -1, 1), gaz = part(j.gaz), frein = part(j.freins), ar = !!j.arriere, a, b, c, i, x, tang = asin(borne(-(2 * (S.qy * S.qz - S.qx * S.qw)), -1, 1));
    if (!joueur) { dir = gaz = frein = 0; ar = false; }
    dt = borne(nb(dt, 1 / 60), 0, 0.1);

    /* ---- ce qui passe tel quel */
    O.mode = j.mode === 'bloque' || j.mode === '4rm' ? j.mode : '2rm'; O.blocageAr = !!j.blocageAr || O.mode === 'bloque'; O.gamme = j.gamme === 'L' ? 'L' : 'H'; O.treuil = j.treuil > 0 ? 1 : j.treuil < 0 ? -1 : 0;
    O.monter = !!j.monter; O.descendre = !!j.descendre; O.parking = !!j.parking; O.neutre = !!j.neutre; O.pousser = !!j.pousser && K.quad; O.tient = assiste ? 8 : realiste ? TIENS : 6.6; O.rattrape = assiste ? 1 : realiste ? 0 : 0.45; O.pese = realiste ? 0.7 : 1; O.boite = !assiste && reglages && reglages.boite === 'manuelle' ? 'manuelle' : 'auto';
    if (!O.penche) O.penche = { avant: 0, cote: 0 };

    /* ---- marche arrière au frein ; planté à plat, il s'agit de balancer d'avant en arrière : elle passe aussitôt */
    c = A.coince > 0.4 && abs(penteVraie(S, K, tang)) < 0.14; x = c ? 1 : 0.35;
    if (ar) { A.ar = A.relache = false; A.tFrein = 0; }
    else if (A.ar) {
      if (gaz > 0.05) { if (vit < -x) { frein = max(gaz, 0.35); gaz = 0; ar = true; } else { A.ar = A.relache = false; A.tFrein = 0; frein = 0; } }
      else { gaz = frein; frein = 0; ar = true; }
    } else if (av > x) { A.relache = false; A.tFrein = 0; }
    else if (frein < 0.05) { A.relache = true; A.tFrein = 0; }
    else if (A.relache || c || (b = v.conseil) === 'profond' || b === 'recule' || b === 'contourne') { A.tFrein += dt; if (A.tFrein >= (c ? 0.1 : 0.4)) { A.ar = true; A.relache = false; ar = true; gaz = frein; frein = 0; } }
    /* la boîte n'obéit que presque à l'arrêt : d'ici là, demander l'autre sens, c'est demander de s'arrêter */
    if (gaz > 0.05 && av >= 1.25 && S.marche === (ar ? 1 : -1)) { frein = max(frein, gaz, 0.35); gaz = 0; }
    O.arriere = ar; var voulu = gaz;

    /*
     * ---- en assisté, une roue s'emballe sans que l'on avance, ou l'on est au pied d'une côte : les quatre roues s'engagent, puis les ponts se bloquent, d'eux-mêmes, et se
     * libèrent une fois lancé ; v.transmission.auto le dit à l'affichage. reglages.seul : le joueur s'en charge (les leçons qui apprennent ces boutons)
     */
    A.mains = !(assiste && K.quatre && !reglages.seul);      /* les ponts sont l'affaire du joueur */
    if (!A.mains && S.vivant) {
      x = av < 2.5 ? tang * (ar ? -1 : 1) * DEG + 8 * S.hum[2] : 0; if (x > 14) A.auto = max(A.auto, x > 23 && A.vire < 0.25 ? 2 : 1);
      if (A.auto > 1 && A.vire > 0.5 && A.coince <= 0) A.auto = 1;      /* un pont bloqué élargit les virages */
      if (A.auto < 2 && voulu > 0.3 && av < 2.5 && (A.ecart > 0.7 || A.coince > 0.3 || A.pointe > 1.6 + 0.4 * av)) { A.tAuto += dt; if (A.tAuto > 0.2) { A.auto = O.mode === '2rm' && A.auto < 1 ? 1 : 2; A.tAuto = 0; } }
      else if (A.auto && x < 12 && (av > 5 || voulu < 0.05)) { A.tAuto += dt; if (A.tAuto > 1.2) A.auto = A.tAuto = 0; }
      else A.tAuto = 0;
    } else A.auto = A.tAuto = 0;
    if (A.auto && O.mode !== 'bloque') { O.mode = A.auto > 1 ? 'bloque' : '4rm'; O.blocageAr = O.blocageAr || A.auto > 1; v.transmission.auto = true; } else v.transmission.auto = false;

    /* ---- ce que sent le pilote : adhérence, patinage, charges de chaque côté, secousses */
    var sens = S.marche < 0 ? -1 : 1, moteurs = S.e4 > 0.5 ? 0 : 2, gauche = S.N[0] + S.N[2], droite = S.N[1] + S.N[3], tout = gauche + droite, report;
    var glisse = 0, pire = 0, avantL = S.N[0] + S.N[1], beta, vol = S.auSol === 0 && S.air > 0.05;
    A.lat = tend(A.lat, S.alat, dt, 0.10);
    x = tout > 0.25 * K.M * G ? (gauche - droite) / tout : 0; report = A.report = tend(A.report, x, dt, 0.17 - 0.13 * lisse(0.35, 0.6, abs(A.lat)));       /* une bosse n'est pas une bascule */
    A.vire = tend(A.vire, abs(dir), dt, abs(dir) > A.vire ? 0.30 : 0.12);
    rot(S, ROT);      /* dérive de l'arrière de la caisse, et celle qu'il aura dans un instant si rien ne l'arrête */
    beta = S.touche[2] || S.touche[3] ? atan2(S.vx * ROT[0] + S.vy * ROT[3] + S.vz * ROT[6] + S.wy * K.pz[2], max(av, 0.8)) : 0; A.derive = tend(A.derive, S.wy + G * (S.alat - ROT[3]) / max(av, 2), dt, 0.07);
    c = 0; for (i = moteurs; i < 4; i++) { x = (S.om[i] * K.R[i] - S.vl[i]) * sens; if (x > pire) pire = x; a = S.touche[i] ? S.N[i] + 0.15 * K.N0[i] : 0.15 * K.N0[i]; glisse += max(0, x) * a; c += a; }
    glisse /= c || 1;
    x = 0; for (i = moteurs; i < 4; i++) if (S.touche[i] && NAT.vase[S.nature[i]]) x += moteurs ? 0.5 : 0.25; A.vase = tend(A.vase, max(x, 0.9 * lisse(0.24, 0.36, S.prof)), dt, 0.12);
    A.patine = tend(A.patine, glisse, dt, 0.10); A.pointe = tend(A.pointe, pire, dt, 0.12);
    A.gm = tend(A.gm, S.avert, dt, 1.5); x = vol ? 0.5 : abs(S.avert - A.gm); A.secousse = tend(A.secousse, x, dt, x > A.secousse ? 0.25 : 1.1);
    /* plus on va vite, plus ce terrain secoue ; un tremplin posé là, un saut et sa réception n'en disent rien */
    if (S.air > 0.40 || S.sol.sonde((S.hx[0] + S.hx[1]) / 2, (S.hz[0] + S.hz[1]) / 2, SO, S.gy).objet >= 0) A.tSaut = 1.5; else if (A.tSaut > 0) A.tSaut -= dt;
    else if (av > 3) { x = min(0.7, x); A.brasse = tend(A.brasse, x, dt, x > A.brasse ? 0.25 : 1.1); A.rude = tend(A.rude, A.brasse / max(5, av), dt, A.brasse > A.rude * av ? 0.8 : 6); }

    /* ---- direction. Guidon lâché, il file droit, malgré un pilote assis d'un côté ou un léger dévers */
    A.lacet = !realiste && abs(dir) < 0.04 && vit > 2 && !vol ? borne(A.lacet + S.wy * dt, -0.05, 0.05) : tend(A.lacet, 0, dt, 0.15);
    if (assiste) {
      a = av; i = S.nature[0]; A.sol = tend(A.sol, S.touche[0] && NAT.dur[i] ? lisse(0.55, 0.85, NAT.mu[i]) : 0, dt, 0.35);      /* 1 : dur et accrocheur ; 0 : meuble ou glissant */
      b = K.quad ? 0.55 * K.ssf + 0.04 * A.sol : 0.45 + 0.10 * A.sol; A.marge = (3.8 - 1.3 * A.sol) * RAD;
      x = min(K.braquage, atan(K.L * max(0.14, b - (K.quad ? 0.3 * abs(sin(tang)) + 0.3 * abs(sin(v.roulis * RAD)) : 0)) * G / (a * a + 0.8)) + A.marge * (K.quad ? lisse(4, 10, a) : lisse(2, 8, a)));      /* au-delà, l'avant glisse ou l'on se couche : inutile d'y aller */
      c = dir * x;
      b = abs(c) < abs(A.dir) || c * A.dir < 0 ? 0.055 : 0.075 + 0.07 * lisse(5, 18, a);      /* le retour au centre est plus vif que le braquage */
      A.dir = tend(A.dir, c, dt, b); c = A.dir;
      /* il va mordre hors de la piste : quatre degrés au plus le ramènent, douze s'il y a le vide, à moins qu'il ne pousse vers le dehors */
      i = 0.3 * A.vide; x = A.sort && sens > 0 ? (A.sort > 0 ? -1 : 1) * (4 + 8 * A.vide) * RAD * lisse(0, 0.7, abs(A.sort)) * lisse(3, 6, vit) * (1 - lisse(0.25 + i, 0.6 + i, A.sort > 0 ? dir : -dir)) : 0;
      A.garde = tend(A.garde, x, dt, 0.12); c = borne(c + A.garde, -K.braquage, K.braquage);
      c += 0.45 * A.lacet;
      if (vit > 1.5 && !vol) {
        /* l'arrière part : on accompagne, d'un petit coup de guidon ; et l'on calme le lacet */
        i = (2.5 + 7 * min(0.6, abs(A.lat))) * RAD;      /* un pneu qui tient de côté dérive toujours un peu, dans un virage comme dans un dévers */
        x = beta + 0.2 * A.derive; x = abs(x) < i ? 0 : x - (x > 0 ? i : -i); a = -S.wy - vit * tan(c) / (K.L + 0.02 * vit * vit);
        c += (borne(x, -18 * RAD, 18 * RAD) - borne(0.11 * a, -7 * RAD, 7 * RAD)) * lisse(1.5, 4, vit);
      }
      if (K.quad && av > 0.6 && !vol) { x = abs(S.wy) - 1.25 * av * abs(tan(c)) / K.L - 0.25; if (x > 0 && S.wy * c < 0) c *= 1 - 0.9 * lisse(0, 0.5, x); }      /* il pivote plus vite que ne le demande le guidon : on ouvre */
      if (vit > 0.6 && !vol) {
        /* deux roues se lèvent, ou vont se lever : on ouvre le virage, puis on tourne du côté où l'on tombe ; pas vers le vide : on freine */
        x = c < 0 ? -1 : 1; c *= 1 - max(lisse(0.50, 0.85, x * report) * lisse(0.6, 1.5, vit), lisse(0.6, 1.0, x * (report + 0.3 * S.wz)) * lisse(0.6, 1.5, vit));
        if (abs(report) > 0.86 && vit > 3.5) c -= (report > 0 ? 1 : -1) * lisse(0.86, 1, abs(report)) * 6 * RAD * (A.sort * report < 0 ? 1 - A.vide : 1);
      }
      O.direction = borne(c / K.braquage, -1, 1);
    } else {
      /* la même poussée tourne moins un guidon à mesure que l'on va vite : il reste de quoi dépasser la limite, et toujours de quoi contre-braquer */
      x = min(K.braquage, atan(K.L * (realiste ? 1.1 : 0.865) * G / (av * av + 0.8)) + (realiste ? 5 : 3) * RAD * lisse(2, 8, av));
      a = vit > 1.5 && !vol ? (realiste ? 0.6 : 1) * lisse(1.5, 4, vit) : 0; if (dir * beta > 0 && vit > 1.5) x = min(K.braquage, x + (1 - a) * abs(beta));
      c = dir * x;
      /* et quand l'arrière part, la chasse ramène les roues avant dans la direction où l'on va : un pilote le sent dans ses mains, et laisse faire */
      if (abs(beta) > 4 * RAD) c += a * borne(beta - (beta > 0 ? 4 : -4) * RAD, -20 * RAD, 20 * RAD);
      if (!realiste) {      /* un pouce fait tout d'un coup ce que des bras font en un dixième de seconde ; et s'il tourne plus vite que demandé, on le calme */
        c = tend(A.dir, c, dt, abs(c) < abs(A.dir) || c * A.dir < 0 ? 0.045 : 0.06 + 0.05 * lisse(5, 18, av)); A.dir = c; c += 0.4 * A.lacet;
        if (vit > 1.5 && !vol) { a = -S.wy - vit * tan(c) / (K.L + 0.02 * vit * vit); a = abs(a) > 0.40 ? a - (a > 0 ? 0.40 : -0.40) : 0; c -= borne(0.24 * a, -14 * RAD, 14 * RAD) * lisse(1.5, 4, vit); }
      } else A.dir = c;
      O.direction = borne(c / K.braquage, -1, 1);
    }

    /* ---- gaz. guide : à plat, en roulant, l'avant garde de quoi tourner ; dans la pente ou arrêté, il faut d'abord avancer */
    var guide = A.vire * A.vire * (1 - lisse(4 * RAD, 14 * RAD, tang)) * lisse(0.7, 2, vit);
    if (assiste) {
      a = gaz > A.gaz ? 6 : 10; A.gaz = vers(A.gaz, gaz, a * dt); gaz = min(gaz, A.gaz);
      if (!vol) {
        /* un peu de glissement tire mieux que pas du tout ; trop, on creuse. Et en virage, une roue qui patine ne tient plus de côté */
        b = max(abs(A.dir) / (4 * RAD + A.marge), abs(beta) / (7 * RAD)); b = lisse(0.15, 0.9, b) * (0.35 + 0.65 * lisse(2.5, 7, av));
        x = (0.6 + 0.16 * av + (tang > 0 ? 1.2 * sin(tang) : 0)) * (1 - b) + (0.22 + 0.05 * av) * b;
        /* rien ne bouge : dans la vase ou le sable, inutile de creuser ; ailleurs, le moteur prend ses tours et les crampons grattent */
        i = lisse(0.45, 0.75, NAT.creuse[S.nature[2] < 0 ? 0 : S.nature[2]]); c = lisse(0.25, 1.2, A.coince) * (1 - lisse(0.3, 0.9, av)); x += c * ((1 - i) * 2.2 - i * 0.65 * x);
        a = borne(x - A.patine, -1.6, 0.6);
        i = tenable(S, A, K, dt, sin(tang) * sens, sens > 0 ? levier(S, K, tang, 0.04 + 0.30 * guide) : 1e9);
        c = max(0.12, (1 + A.lim) * i + (0.30 - 0.17 * lisse(2, 6, av)) * (1 - 0.7 * (1 - A.vire) * lisse(8 * RAD, 18 * RAD, tang * sens)) * min(0, a), brasse(A));      /* le pouce sait ce que le sol tient, et corrige : plus de gaz tant que rien ne patine, moins dès que ça patine trop */
        A.lim = A.leve ? min(0, A.lim) : a < 0 || gaz > c && A.tenu === 0 ? borne(A.lim + (a < 0 ? 0.4 : 1.8) * a * dt, -0.35, 1.5) : tend(A.lim, 0, dt, 0.5);
        A.retenu = gaz > c + 0.02; gaz = min(gaz, c);
        if (av > 1.5) gaz *= 1 - 0.85 * lisse(6 * RAD, 20 * RAD, abs(beta));
        if (vit > 3) gaz *= 1 - max(0.8 * lisse(0.55, 0.9, abs(report)), lisse(13 * RAD, 27 * RAD, abs(v.roulis) * RAD) * lisse(4, 8, vit));      /* il monte dans le talus */
        /* dans un dévers, guidon poussé vers l'amont : lancé, tourner le coucherait, et il n'obéit pas ; on ralentit, et il remonte */
        if (dir * v.roulis < 0) { x = lisse(0.4, 0.9, abs(dir)) * lisse(14, 24, abs(v.roulis)) * lisse(2.5, 5, vit); gaz *= 1 - x; frein = max(frein, 0.4 * x); }
        if (sens < 0) gaz *= 1 - lisse(3.4, 5.6, av);      /* en arrière, au pas de course, pas plus */
        else if (!(v.allure > 0) || A.sort * dir > 0) gaz *= tourne(A, vit, 5.5, 0);      /* sur une piste, l'allure s'en charge */
        /* il braque pour rester sur la piste, et il élargit quand même : on lève le pouce, on freine. S'il veut en sortir, on le laisse faire */
        A.descend = tend(A.descend, max(0, -sin(tang) * sens), dt, 0.4);
        if (A.sort * dir < 0 && vit > 3) { x = lisse(0, 1.4, abs(A.sort)); gaz *= 1 - x * lisse(0.10, 0.45, abs(dir)); x *= max(lisse(0.30, 0.75, abs(dir)), A.vide); frein = max(frein, (0.4 + 1.2 * A.descend) * x * lisse(2, 3.6, vit)); }
        if (A.sort * report < 0 && vit > 2.5) { x = A.vide * lisse(0.6, 0.95, abs(report)); gaz *= 1 - x; frein = max(frein, 0.6 * x); }
        x = v.allure > 0 ? vit / v.allure : 0;
        if (x > 0) gaz *= 1 - lisse(0.98, 1.12, x + 4 * max(0, S.along - sin(tang)) / v.allure);      /* l'allure qu'il aura dans quatre dixièmes de seconde */
        /* le pouce reste enfoncé, le virage arrive : on freine pour lui, d'autant plus que ça descend ; moins quand il tourne déjà fort, ou l'arrière passerait devant */
        if (x > 1.04 && part(j.gaz) > 0.05) frein = max(frein, min(0.8, 0.65 * lisse(1.06, 1.35, x) + 1.2 * A.descend * lisse(1.04, 1.12, x)) * (1 - 0.7 * lisse(0.6, 1.3, abs(S.wy) * vit / (0.45 * G))));
        /* jamais tout à fait fermés en virage : le frein moteur, sur le seul train arrière, le ferait partir */
        gaz = max(gaz, min(part(j.gaz) + 0.10 * b, 0.17) * lisse(2, 6, vit) * sens * lisse(0.05, 0.4, b) * (1 - lisse(1.05, 1.2, x)));
        /* le nez se lève dans la pente : on rend les gaz avant de basculer, et un coup de frein arrière le ramène */
        if (sens > 0 && avantL < 0.09 * K.M * G && tang > 6 * RAD) {
          x = S.wx + max(1.6 * max(0, tang - 40 * RAD), 1.8 * max(0, cabre(S, 2) - 9 * RAD)); gaz *= 1 - lisse(0.05, 0.55, x);
          if (S.wx > 0.25 && tang > 38 * RAD) frein = max(frein, 0.5 * lisse(0.25, 0.9, S.wx));
        }
      }
    } else if (!realiste && !vol) {
      /* normal : la roue peut patiner, deux fois plus qu'en assisté, et l'arrière partir ; on ne retient que ce qui finirait en tête-à-queue ou au fond d'un trou */
      A.gaz = gaz; b = lisse(0.5, 1.5, max(abs(A.dir) / (11 * RAD), abs(beta) / (18 * RAD))) * (0.3 + 0.7 * lisse(2.5, 7, av));
      x = (0.9 + 0.26 * av + (tang > 0 ? 1.5 * sin(tang) : 0)) * (1 - b) + (0.5 + 0.10 * av) * b; a = borne(x - A.patine, -2, 0.8);
      c = max(0.25, (1 + A.lim) * tenable(S, A, K, dt, sin(tang) * sens, sens > 0 ? levier(S, K, tang, 0.15 * guide) : 1e9) + 0.22 * min(0, a), brasse(A)); A.lim = a < 0 || gaz > c ? borne(A.lim + 0.6 * a * dt, -0.35, 0.35) : tend(A.lim, 0, dt, 0.5);
      A.retenu = gaz > c + 0.02; gaz = min(gaz, c); if (av > 1.5) gaz *= 1 - 0.85 * lisse(17 * RAD, 36 * RAD, abs(beta));
      if (sens > 0) gaz *= 0.15 + 0.85 * tourne(A, vit, 7.5, 0.15);
      if (sens > 0 && avantL < 0.04 * K.M * G) {      /* on peut cabrer, pas se retourner d'un pouce trop vif */
        gaz *= 1 - lisse(0.3, 1.1, S.wx + 2.5 * max(0, cabre(S, 2) - 12 * RAD)); if (K.quad && S.wx > 0.4 && tang > 35 * RAD && cabre(S, 2) > 6 * RAD) frein = max(frein, 0.6 * lisse(0.4, 1.2, S.wx));
      } else if (K.quad && sens > 0 && av < 2.5) gaz *= 1 - 0.75 * lisse(1.3, 2.1, S.wx);      /* l'avant bondit sur une marche : on le laisse retomber */
    } else { A.gaz = gaz; A.lim = 0; A.retenu = false; }
    if (S.pied > 0.1 && !realiste) gaz = min(gaz, 0.32);      /* il pousse, le pouce doux : la roue doit mordre, pas creuser */

    /* ---- en l'air : gaz, le nez monte ; frein, il descend. Dès que l'avant a quitté la bosse, un coup de frein ne ferait que piquer du nez : on l'oublie */
    x = assiste && sens > 0 && !S.touche[0] && !S.touche[1] && tang < 25 * RAD; if (x && av > 3) frein = 0;
    if (assiste && frein > 0.02 && vit > 6 && !x && !vol && levre(S, K, vit)) frein = 0;      /* et trop tard pour s'arrêter avant le saut */
    if (assiste && sens > 0 && (vol && S.air > 0.10 || x && av > 5)) {
      x = 3 * RAD - tang - 0.28 * S.wx;
      if (x > 0.05) gaz = max(gaz, borne(3.2 * x, 0, 1)); else if (x < -0.10 && vol) { gaz = 0; frein = max(frein, borne(-1.6 * x, 0, 0.8)); }
    }

    /* ---- freins : l'avant doit continuer à tourner, sinon plus de direction */
    if (assiste && frein > 0.1 && av > 3 && !vol) {
      a = max((S.vl[0] - S.om[0] * K.R[0]) * sens, (S.vl[1] - S.om[1] * K.R[1]) * sens) / av;
      A.bloc = borne(A.bloc + (a > 0.24 ? -6 : 2.2) * dt, 0.45, 1); frein *= A.bloc;
    } else A.bloc = 1;
    /* en descente, pied levé, il ne s'emballe pas */
    if (voulu > 0.02 || av < 2) A.vRef = max(4, av); else if (assiste && tang * sens < -7 * RAD && frein < 0.3 && av > A.vRef && !vol) frein = max(frein, borne(0.10 * (av - A.vRef), 0, 0.30 + 1.3 * max(0, -tang * sens - 18 * RAD)));

    /* ---- maintien en pente : tenu tant que le moteur ne pousse pas assez */
    if (!realiste && !(S.tr && S.tr.F > 60) && !O.neutre && O.treuil === 0) {
      x = -vit * sens; A.rate = max(0, A.rate - dt);
      if (assiste && x > 0.35 && !vol && tang * sens < 0.6) {      /* la pente gagne, on redescend : gaz lâchés, les quatre freins, on reprendra. Passé 34°, ils ne tiendraient pas : on pousse */
        gaz *= 1 - lisse(0.35, 1, x); frein = max(frein, lisse(0.3, 1.5, x)); if (tang * sens > 6 * RAD) { A.rate = 1.3; A.tenu = min(1, x); }
      }
      if (part(j.freins) > 0.05 || part(j.gaz) > 0.05) A.vivant = true;
      if (gaz < 0.04) { if ((av < 0.22 || A.tenu > 0 && av < 1.5) && !(A.vivant && tang * sens < -4 * RAD && part(j.freins) < 0.03)) { A.tenu = min(1, A.tenu + 8 * dt); A.tTenu = 0; } else if (A.rate <= 0) A.tenu = 0; }
      else if (A.tenu > 0) {
        A.tTenu += dt; x = K.M * G * sin(tang) * sens;      /* ce qui tire vers le bas */
        a = (S.marche === (ar ? -1 : 1) ? abs(S.TmPrec * S.ratio) : 0) / K.R[2];
        if (A.rate <= 0 && (a > 0.92 * x || A.tTenu > 1.6) || vit * sens > 0.3) A.tenu = max(0, A.tenu - 9 * dt); else if (A.rate > 0) A.tenu = min(1, A.tenu + 6 * dt);
      }
      frein = max(frein, A.tenu);
    } else A.tenu = 0;
    O.gaz = gaz; O.freins = frein; O.dosage = j.dosage >= 0 ? part(j.dosage) : assiste && K.quad && frein > 0.05 && av > 0.6 ? S.dose * (1 - 0.85 * max(lisse(0.35, 0.9, abs(S.wy)), lisse(5, 14, abs(O.direction) * K.braquage / RAD))) : -1;
    /* il recule dans la pente, le nez léger : le frein arrière le retournerait. Celui de devant, et le reste quand le nez pèse */
    if (!realiste && K.quad && !(j.dosage >= 0) && vit < -0.3 && tang > 8 * RAD) O.dosage = S.dose * lisse(0.04, 0.22, avantL / (K.M * G));
    /* il pousse et rien ne bouge : depuis combien de temps ? */
    A.coince = voulu > 0.22 && S.vivant && av < 0.45 && (A.pointe > 0.25 || A.retenu || A.rate > 0) ? A.coince + dt : max(0, A.coince - (av > 0.8 ? 3 : 0.6) * dt);

    corps(S, A, K, j, O, dt, dir, tang, vol);
    conseiller(v, S, A, K, O, voulu, dt, tang, sens, assiste);
    if (assiste) allure(v, S, A, dt); else v.allure = A.vise = 0;
    return O;
  }

  /* dans la vase, ce sont des roues qui brassent qui poussent, pas des roues qui mordent : on laisse les gaz, jusqu'à quarante kilomètres à l'heure de patinage */
  function brasse(A) { return A.vase * (1 - 0.7 * lisse(10, 13, A.patine)); }

  /* le sol se dérobe-t-il, juste devant les roues avant, plus vite que l'on ne tombe ? Alors, dans un instant, on vole */
  function levre(S, K, vit) {
    var x = (S.hx[0] + S.hx[1]) / 2, y = (S.hy[0] + S.hy[1]) / 2 - K.R[0], z = (S.hz[0] + S.hz[1]) / 2, d = max(1.6, 0.16 * vit), n = 1 / sqrt(ROT[2] * ROT[2] + ROT[8] * ROT[8] + 1e-9), vh = sqrt(S.vx * S.vx + S.vz * S.vz) + 0.1;
    return S.sol.sonde(x - ROT[2] * n * d, z - ROT[8] * n * d, SO, y + K.R[0]).h < y + d * (-ROT[5] * n) - G * d * d / (2 * vh * vh) - 0.10;
  }

  /*
   * Le corps du pilote. Il se penche comme le lui dit son oreille : vers l'amont dans un dévers, vers l'intérieur dans un virage (c'est la même accélération) ;
   * en avant dans la montée, en arrière dans la descente ; debout quand ça secoue. S'il est pris en main par le joueur, il obéit.
   */
  function corps(S, A, K, j, O, dt, dir, tang, vol) {
    var p = j.penche, pa = p ? borne(nb(p.avant, 0), -1, 1) : 0, pc = p ? borne(nb(p.cote, 0), -1, 1) : 0, pd = part(j.debout), a, c, d, x;
    if (abs(pa) > 0.04 || abs(pc) > 0.04 || pd > 0) A.main = 0; else A.main = min(9, A.main + dt);
    if (!K.quad) { a = c = d = 0; }      /* attaché dans son baquet */
    else {
      x = tang * DEG; a = x > 0 ? lisse(3, 26, x) + 0.5 * lisse(22, 34, x) : -lisse(4, 24, -x);      /* du très raide : il monte sur le réservoir, la poitrine au guidon */
      a += borne(0.9 * (S.along - sin(tang)), -0.35, 0.35);      /* il résiste à l'accélération et au freinage */
      if (S.marche < 0) a = borne(a, -1, 0.6);
      /* deux roues motrices, planté à plat ou dans l'eau : il s'assoit tout derrière, sur celles qui poussent */
      if (S.e4 < 0.5 && !vol) { x = lisse(0.1, 0.25, O.gaz) * (1 - lisse(1.5, 3, abs(S.vav))) * (1 - lisse(7, 14, tang * DEG)) * max(lisse(0.2, 0.8, A.coince), lisse(0.15, 0.30, S.prof)); a += (-1 - a) * x; }
      x = S.vav > 0.5 ? borne(S.vav * (S.vav * tan(O.direction * K.braquage) / (K.L + 0.02 * S.vav * S.vav) + S.wy) / G, -0.6, 0.6) : 0;      /* ce que le guidon va demander de plus : il passe de l'autre côté sans attendre d'être poussé */
      c = 2.4 * (S.alat + 0.7 * x) + 0.35 * dir * lisse(3, 9, S.vav);
      if (vol) { a = borne(-2.2 * (tang + 0.25 * S.wx) + 0.05, -1, 1); c *= 0.3; }
      d = max(lisse(0.09, 0.30, A.secousse) * lisse(1.2, 3.5, abs(S.vav)), vol ? 1 : 0);
      x = abs(S.s[0] - S.s[1]) + abs(S.s[2] - S.s[3]); d = max(d, 0.6 * lisse(0.08, 0.20, x));      /* ponts croisés : sur ses jambes */
      if (tang > 0) d *= 1 - 0.7 * lisse(14 * RAD, 30 * RAD, tang);      /* raide : le corps près du guidon, bas */
      if (abs(S.alat) > 0.25) d *= 1 - 0.8 * lisse(0.25, 0.45, abs(S.alat));
      a = borne(a, -1, 1.5); c = borne(c, -1, 1);
    }
    /* au pas, il prend son temps : son poids fait pencher la machine, et courir après elle les ferait se balancer */
    x = 2 * (1 - lisse(0.3, 0.8, abs(S.vav))) * (1 - lisse(0.05, 0.25, O.gaz));
    A.avant = tend(A.avant, a, dt, 0.16 + x); A.cote = tend(A.cote, c, dt, 0.13 + max(x, 1.6 * (1 - lisse(2.5, 6, abs(S.vav))))); A.debout = tend(A.debout, d, dt, (d > A.debout ? 0.10 : 0.45) + x);
    /* le joueur s'en charge : il garde la main deux secondes après son dernier geste */
    x = A.main < 2 ? 1 : A.main < 2.8 ? (2.8 - A.main) / 0.8 : 0;
    O.penche.avant = A.avant + (pa - A.avant) * x; O.penche.cote = A.cote + (pc - A.cote) * x; O.debout = A.debout + (pd - A.debout) * x;
  }

  /*
   * Quel réglage aiderait, là, maintenant ? Un seul conseil, si sa raison dure ; il reste au moins trois secondes, s'en va dès qu'il est suivi.
   * Dans une montée trop raide : les quatre roues, la courte, reculer, le blocage, et le treuil en dernier. À plat : les quatre roues, le blocage, balancer, le treuil. Sans treuil, descendre et pousser, ou passer ailleurs.
   * Un arbre, un mur, un rocher : aucun réglage n'y fera rien, on recule, ou l'on avance s'il est derrière (v.bute dit quoi). Rien de la boîte ni du pont en marche arrière ou en l'air.
   * L'eau qui va noyer le moteur passe avant tout.
   */
  function conseiller(v, S, A, K, O, voulu, dt, tang, sens, tout) {
    var c = null, delai = 0.6, quatre = K.quatre, mode = quatre ? O.mode : '2rm', B = K.F.boite, courte = K.cvt && B.gammeL > 1, av = abs(S.vav), pousse = voulu > 0.22 && S.vivant, mou = 0, enf = 0, i, x, y, ecart, pente = (A.coince > 0.4 ? penteVraie(S, K, tang) : tang) * sens * DEG, faible = A.pointe < 1 && O.gaz > 0.8 * voulu;      /* rien ne patine : c'est la force qui manque */
    if (!S.vivant && S.noye <= 0 || S.tRetourne > 0 || !S.pilote && K.quad) { v.conseil = null; v.bute = ''; A.candidat = null; A.bute = A.tCons = A.tCand = 0; return; }
    for (i = 0; i < 4; i++) { mou += S.touche[i] ? S.mou[i] / 4 : 0; x = v.roues[i].enfonce; if (x > enf) enf = x; }
    ecart = quatre ? abs(S.om[0] - S.om[1]) * K.R[0] : 0; if (K.F.pontAr === 'bloquable' && S.eAr < 0.5) ecart = max(ecart, abs(S.om[2] - S.om[3]) * K.R[2]);
    A.ecart = tend(A.ecart, ecart - 2.2 * abs(tan(S.bra)) * av * K.px[1] / K.L, dt, 0.25);      /* ce que le virage n'explique pas */
    y = S.appuiC > 0.18 * K.M * G;      /* posé sur le ventre */
    /* arrêté dans une montée : combien de fois déjà, à cet endroit ? */
    x = (S.gx - A.ex) * (S.gx - A.ex) + (S.gz - A.ez) * (S.gz - A.ez);
    if (A.coince > 1.6) { if (!A.compte) { A.compte = true; A.echecs = A.echecs && x < 150 ? A.echecs + 1 : 1; A.ex = S.gx; A.ez = S.gz; } } else if (A.compte && x > 0.6 || A.coince <= 0) A.compte = false;
    /* et depuis combien de temps s'escrime-t-il sur place ? */
    if ((S.gx - A.fx) * (S.gx - A.fx) + (S.gz - A.fz) * (S.gz - A.fz) > 2.2) { A.fx = S.gx; A.fz = S.gz; A.fixe = 0; } else if (pousse) A.fixe += dt;
    A.bute = S.tQuoi < 0.15 && av < 0.3 && voulu > 0.22 ? A.bute + dt : max(0, A.bute - 2 * dt); x = A.bute > (S.quoi === 'rocher' ? 2.5 : 1) && (S.quoi !== 'rocher' || !quatre || mode !== '2rm');
    if (S.tr || S.pied > 0) c = null;      /* le câble est accroché, ou il pousse déjà : on se tait */
    else if (sens > 0 && S.prof > 0.1 && S.vivant && noie(S, K, 1.5 + av)) c = 'profond';
    else if (x) { c = S.dos ? 'avance' : 'recule'; delai = 0; }
    else if (A.bute > 0.2 && S.quoi !== 'rocher') c = null;      /* il vient d'y toucher : encore un instant */
    else if (S.noye > 0 && !S.vivant) { if (K.F.treuil) c = 'treuil'; }
    else if (quatre && A.mains && mode === '2rm' && pousse && (A.coince > 0.5 || A.pointe > 1.3 + 0.35 * av && av < 7 || pente > 17 && av < 4 || mou > 0.5 && enf > 0.08 && av < 5)) c = '4rm';
    else if (courte && O.gamme === 'H' && pousse && pente > 15 && faible && (av < 1.5 || A.coince > 0.4)) { c = 'L'; delai = 1.2; }      /* la courte ne s'engage qu'au pas : tant qu'il monte, on le laisse monter */
    else if (pente > 14 && pousse && S.vav * sens < -0.6) { c = 'contourne'; delai = 0.8; }      /* gaz ouverts, il redescend */
    else if (pente > 14 && pente < 34 && A.coince > 1.8 && A.echecs < 2 && A.fixe < 9 && libre(S, K, sens)) c = 'recule';
    else if (quatre && A.mains && mode === '4rm' && pousse && av < 2.2 && (A.ecart > 0.7 || A.coince > 1.6 && A.ecart > 0.3)) c = 'bloque';      /* une roue tourne vraiment plus vite que l'autre */
    else if (A.fixe > 1.8 && A.fixe < 9 && !A.coince && av < 0.1 && (voulu > 0.6 || v.conseil)) c = 'recule';      /* roues bloquées net */
    else if (A.coince > 2.2 && av < 0.8 || (y && pente < 14 || A.fixe > 14) && A.coince > 0.6 || A.fixe > 6 && av < 0.1) c = pente > 14 ? (K.F.treuil ? 'treuil' : pente < 26 ? 'pousser' : 'contourne') : A.coince > 9 || A.fixe > 14 || y || enf > 0.12 ? (K.F.treuil ? 'treuil' : pente > -8 && libre(S, K, -sens) ? 'pousser' : 'balancer') : 'balancer';
    else if (courte && O.gamme === 'H' && (pente < -15 && av < 7 && av > 0.5 || pousse && A.coince > 0.9 && faible || mode === 'bloque' && A.mains && av < 1.2 && pousse)) c = 'L';
    else if (courte && O.gamme === 'L' && S.vav > 0.80 * K.F.boite.regime[1] / TR / (B.cvt[1] * B.pont * B.gammeL) * K.R[2] && abs(pente) < 8 && voulu > 0.5) { c = 'H'; delai = 1.4; }
    else if (mode === 'bloque' && !A.auto && av > 5 && A.ecart < 0.5 && A.pointe < 1 && abs(pente) < 12) { c = '4rm'; delai = 3; }
    else if (quatre && mode === '4rm' && av > 13 && A.pointe < 1 && mou < 0.3 && abs(pente) < 7) { c = '2rm'; delai = 5; }
    /* sans assistance, on ne souffle rien à qui roule ; planté, l'écran parle à tout le monde */
    if (!tout && A.coince < (v.conseil ? 0.4 : 2) && A.bute < 1 && A.fixe < (av < 0.1 ? 2.5 : 5) && S.noye <= 0 || (S.marche < 0 || S.air > 0.05) && (c === '4rm' || c === 'bloque' || c === '2rm' || c === 'L' || c === 'H')) c = null;
    /* le treuil, ou descendre pousser : il faut le temps de s'y mettre. Tant qu'il n'a pas bougé d'un mètre, le conseil tient, même pouce levé */
    i = (S.gx - A.tx) * (S.gx - A.tx) + (S.gz - A.tz) * (S.gz - A.tz) > 1;
    if (!i && !S.tr && S.pied <= 0 && (v.conseil === 'treuil' || v.conseil === 'pousser')) c = v.conseil;

    if (c && (c === A.candidat || A.candidat && A.fixe > 3)) { A.candidat = c; A.tCand += dt; } else { A.candidat = c; A.tCand = 0; }      /* planté depuis trois secondes, il n'attend plus que l'on hésite entre deux conseils */
    A.tLibre += dt; x = v.conseil;
    if (c === 'profond' && x !== c) { v.conseil = c; A.tCons = A.calme = 0; }      /* celui-là n'attend pas son tour */
    else if (v.conseil) {
      A.tCons += dt;
      y = x === O.mode || x === O.gamme || x === '4rm' && O.mode === 'bloque' && c !== '4rm' || x === 'treuil' && S.tr || x === 'pousser' && S.pied > 0 || (x === 'recule' || x === 'avance') && i && S.tQuoi > 0.6 && (av > 0.8 || (x === 'recule' ? -S.vav : S.vav) > 0.3) || x === 'profond' && S.marche < 0 || x === 'balancer' && i && av > 1.2;      /* suivi */
      if (y || A.tCons > 3 && c !== x && A.calme > 1.2) { A.dernier = x; v.conseil = null; A.tLibre = 0; A.tCand = 0; }
      else if (c && c !== x && A.tCons > 3 && A.tCand > delai) { v.conseil = c; A.tCons = 0; }
      A.calme = c === v.conseil ? 0 : A.calme + dt;
    } else if (c && A.tCand >= delai && (A.tLibre > 1.5 && (c !== A.dernier || A.fixe > 6) || A.tLibre > 6)) { v.conseil = c; A.tCons = 0; A.calme = 0; }
    if (v.conseil !== x) { A.tx = S.gx; A.tz = S.gz; }
    v.bute = v.conseil === 'recule' || v.conseil === 'avance' ? A.bute > 1 ? S.quoi : v.bute : '';
  }

  /* là-devant, dans une seconde, l'eau noierait-elle le moteur ? */
  function noie(S, K, d) {
    var x, z; d += 0.5 * K.L; x = S.gx - ROT[2] * d; z = S.gz - ROT[8] * d;
    return S.sol.eau(x, z) - S.sol.sonde(x, z, SO, S.gy).h > K.F.eau.prise - 0.1;
  }
  /* la voie est-elle libre derrière, sur quatre mètres ? ni ressaut, ni ravin ; le pied de la côte n'en est pas un */
  function libre(S, K, sens) {
    var d, h, n = 0, a = ROT[2] * sens, b = ROT[8] * sens;
    for (d = 0.5 * K.L; d < K.L + 4; d += 0.8) { h = S.sol.sonde(S.gx + a * d, S.gz + b * d, SO, S.gy).h; if (d > K.L && (h - n > 0.45 || n - h > 1.1)) return false; n = h; }
    return true;
  }

  /*
   * Sur une piste, l'allure qui passe les soixante-dix prochains mètres, virages et bosses : v.allure (m/s), 0 hors piste. Au-delà, en assisté, le pouce se lève, puis les freins mordent.
   * Un virage qui penche vers l'extérieur ou qui descend se prend moins vite ; une piste à flanc, au bord
   * du vide, d'autant moins qu'elle penche vers lui et qu'elle descend ; et quand ça secoue, on lève le pied.
   * Au bout d'une piste, on continue sur celle qui la prolonge, ou sur le pont ; sinon, on arrive au pas.
   */
  function allure(v, S, A, dt) {
    A.tAllure -= dt; if (A.tAllure <= 0) { A.tAllure = 0.2; viser(v, S, A); for (var d = 0.5; d < 15 && S.vav > 1; d += 1.5) if (noie(S, S.K, d)) { d = sqrt(2 + 5 * max(0, d - 1)); A.vise = A.vise > 0 ? min(A.vise, d) : d; break; } }      /* devant l'eau où le moteur boirait, au pas */
    v.allure = A.vise > 0 ? (v.allure > 0 ? (A.vise < v.allure ? tend(v.allure, A.vise, dt, 0.12) : min(A.vise, v.allure + 4 * dt * (1 - 0.8 * lisse(0.5, 0.95, A.vire)))) : A.vise) : 0;      /* elle baisse aussitôt, et ne remonte que sans se presser */
  }
  /*
   * Le chemin entre deux points de l'axe, sous ses roues, demi-mètre par demi-mètre : là où le profil casse (bosse, marche, trou), une roue quitte le sol dès que
   * v² × cassure dépasse la pesanteur. Un tremplin posé là, c'est fait pour sauter.
   */
  var PR = f64(7), nPR = 0, yPR = 0;
  function bosses(sol, ax, az, bx, bz, ec, cap, d, h0, recul, tient, m) {
    var i, j, x, z, X = cos(cap * RAD), Z = sin(cap * RAD), h, k;
    for (i = 1; i <= 8; i++) {
      x = ax + (bx - ax) * i / 8 + ec * X; z = az + (bz - az) * i / 8 + ec * Z;
      h = sol.sonde(x - 0.45 * X, z - 0.45 * Z, SO, yPR + 1.5).h; j = SO.objet; h = (h + sol.sonde(x + 0.45 * X, z + 0.45 * Z, SO, yPR + 1.5).h) / 2;
      if (j >= 0 || SO.objet >= 0) { nPR = 0; continue; }
      for (j = 0; j < 6; j++) PR[j] = PR[j + 1];
      PR[6] = yPR = h; if (++nPR < 7) continue;
      k = abs(PR[0] + 2 * PR[1] - PR[2] - 4 * PR[3] - PR[4] + 2 * PR[5] + PR[6]) / 4;      /* de combien la pente change en un mètre */
      x = d - 5.5 + i / 2; if (k > 0.03 && x > -1) m = min(m, sqrt(tient / k + 2 * borne(2.6 - G * (h0 - h) / max(4, x), 1.2, 3.4) * max(0, x - recul)));
    }
    return m;
  }
  function viser(v, S, A) {
    var sol = S.sol, p, q, s, d, sens, m = 40, k, cap, x, c, n, e, h0, kp, sp, db = 0, L, sauts = 0, r, g;
    A.sort = A.vide = 0; p = sol.pistePres && sol.surPiste && S.vav > -0.5 ? sol.pistePres(S.gx, S.gz, 6, A.PI) : null;
    if (!p) { A.vise = sol.pont ? sol.pont(S.gx, S.gz, S.gy, v.cap) : 0; A.piste = null; return; }
    /* à un croisement, la piste la plus proche change un instant : on attend d'être vraiment sur l'autre */
    if (A.piste !== null && p.piste !== A.piste && p.piste !== A.suite && ++A.autre < 4) return;
    A.piste = kp = p.piste; A.autre = 0; A.suite = null; sp = p.s; L = sol.pistes[kp].longueur;
    var tient = 3 * (1 - 0.45 * lisse(0.08, 0.40, A.rude * (S.vav + min(20, A.vise || S.vav)) / 2)), recul = 3 + 0.35 * S.vav;      /* une roue qui rebondit ne tient pas le virage ; le temps de s'y mettre */
    cap = p.cap; k = ((v.cap - cap) % 360 + 540) % 360 - 180; sens = abs(k) < 90 ? 1 : -1; h0 = sol.sonde(p.x, p.z, SO, S.gy).h;
    /* où le mènent son élan et son virage dans huit dixièmes de seconde, et la piste à cet endroit : de combien il l'aura mordue (m ; > 0 : par sa droite) */
    x = 0.8 * sqrt(S.vx * S.vx + S.vz * S.vz); g = atan2(S.vx, -S.vz) - 0.4 * S.wy; q = sol.surPiste(kp, borne(sp + sens * x, 0, L), A.QI); c = q.cap * RAD;
    x = ((S.gx + x * sin(g) - q.x) * cos(c) + (S.gz - x * cos(g) - q.z) * sin(c)) * sens; e = max(0.5, q.largeur / 2 - S.K.F.gabarit.L / 2 - 0.15);
    if (sol.vide && abs(x) > e - 0.5) { A.vide = sol.vide(q, x * sens < 0 ? -1 : 1, sol.sonde(q.x, q.z, SO, S.gy + 1).h); e -= 0.5 * A.vide; }      /* le vide de ce côté : un demi-mètre de marge en plus */
    A.sort = x > e ? x - e : x < -e ? x + e : 0;
    /* des points fixes : tous les quatre mètres de piste, à partir de celui qu'il vient de passer */
    var ec = borne(p.ecart, 0.6 - p.largeur / 2, p.largeur / 2 - 0.6), px, pz; nPR = 0; yPR = h0;
    x = 4 * (sens > 0 ? floor(sp / 4) : -floor(-sp / 4)); q = sol.surPiste(kp, borne(x, 0, L), A.QI); cap = q.cap; px = q.x; pz = q.z;
    for (d = 4 - abs(x - sp); d <= 72; d += 4) {
      s = sp + sens * (d - db);
      if (s < 0 || s > L) {      /* le bout : un pont ? tout droit, à droite, à gauche, une autre piste ? */
        s = sens > 0 ? L : 0; x = db + abs(s - sp); q = sol.surPiste(kp, s, A.QI); g = q.cap + (sens < 0 ? 180 : 0); r = null;
        if (sol.pont && (c = sol.pont(q.x, q.z, 1e9, g))) { m = min(m, sqrt(c * c + 5 * max(0, x - recul))); break; }
        for (n = 0; n < 3 && !r && sauts < 3; n++) { e = (g + (n === 1 ? 50 : n === 2 ? -50 : 0)) * RAD; r = sol.pistePres(q.x + 7 * sin(e), q.z - 7 * cos(e), 3.5, A.PB); if (r && r.piste === kp) r = null; }
        if (!r) { c = borne(2.6 - G * (h0 - sol.sonde(q.x, q.z, SO, 1e9).h) / max(4, x), 1.2, 3.4); m = min(m, sqrt(16 + 2 * c * max(0, x - recul))); break; }
        sens = abs(((g - r.cap) % 360 + 540) % 360 - 180) < 90 ? 1 : -1; g = ((r.cap + (sens < 0 ? 180 : 0) - g) % 360 + 540) % 360 - 180;
        if (abs(g) > 12) m = min(m, sqrt(tient * 7 / (abs(g) * RAD) + 5.2 * max(0, x - recul)));      /* le coude du raccord, sur sept mètres */
        if (!sauts) A.suite = r.piste;
        kp = r.piste; db = x + 7; sp = r.s; L = sol.pistes[kp].longueur; cap = r.cap; sauts++; d = max(d, db); px = r.x; pz = r.z; nPR = 0; continue;
      }
      q = sol.surPiste(kp, s, A.QI); x = (((q.cap - cap) % 360 + 540) % 360 - 180) * RAD / 4; cap = q.cap;
      if (d <= 52) { m = bosses(sol, px, pz, q.x, q.z, ec, cap, d, h0, recul, (S.K.quad ? 1.0 : 1.4) * G, m); px = q.x; pz = q.z; }
      g = sol.sonde(q.x, q.z, SO, 1e9).h; r = (h0 - g) / max(4, d);
      if (sol.abrupt && d <= 34) { c = sol.abrupt(q, g, r); if (c > 0) m = min(m, sqrt(pow(max(4.5, 14 - 8 * c + 90 * max(0, 0.25 - c)), 2) + 4 * max(0, d - recul))); }
      if (abs(x) < 0.008) continue;
      e = min(0.9, q.largeur / 3); c = cos(cap * RAD) * e; n = sin(cap * RAD) * e;
      k = sens * (x < 0 ? -1 : 1) * (sol.sonde(q.x - c, q.z - n, SO, g + 1).h - sol.sonde(q.x + c, q.z + n, SO, g + 1).h) / (2 * e);      /* + : relevé du bon côté */
      c = borne(2.6 - G * r, 1.2, 3.4);
      m = min(m, sqrt(max(1.6, tient - 6 * borne(r, 0, 0.35) + G * borne(k, -0.22, 0.12)) / abs(x) + 2 * c * max(0, d - recul)));
    }
    A.vise = A.rude > 0 ? min(m, max(4, 0.42 / A.rude)) : m;      /* sur un sol qui secoue sans répit, les roues ne touchent plus assez pour guider */
  }

  /* ================================================================== 18. ce que le fichier donne */

  var MOD = GG.sim.quadPhysique = {
    VEHICULES: VEHICULES, preparer: preparer, creer: creer, aider: aider, pas: pas, immobiliser: immobiliser, replacer: replacer, redresser: redresser, toucher: toucher, accrocher: accrocher, decrocher: decrocher, energie: energie,
    _natures: natures      /* pour les essais : relire la table des sols */
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
