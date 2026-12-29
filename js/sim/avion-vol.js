/*
 * GGgames — Ciel d’Azur : le modèle de vol (pur calcul, sans DOM ni WebGL, testé dans Node).
 *
 *   GG.sim.vol.AVIONS[id]                     fiche de l’avion (masses, vitesses en m/s, géométrie du train…)
 *   GG.sim.vol.creer(id, options) → a         options : {x, y, z, cap, vitesse, pente, auSol, flotte, moteur, gaz, volets, train,
 *                                             carburant, eau, fret, assistance:'assiste'|'realiste', graine}
 *   GG.sim.vol.replacer(a, options)           mêmes options, sans rien recréer (« Recommencer », reprise au point de passage)
 *   GG.sim.vol.pas(a, commandes, milieu, dt)  avance le vol de dt secondes
 *        commandes : {tangage, roulis, lacet, gaz, freins, volets, train, aerofreins, inverseurs, ecope, largage,
 *                     amerrir (avion sans coque : posé à plat, lentement, train rentré, il flotte au lieu de se briser),
 *                     figure : null | 'dos' | 'vol-tranche' | 'renversement' (assisté : la figure que l’élève prépare, que l’aide finit de tenir),
 *                     figures : false = manche à fond, l’avion s’incline mais ne part jamais en tonneau ni en boucle (assisté),
 *                     presse : vrai = le relief arrive, tirer franchement lève le nez deux fois plus vite (assisté),
 *                     pieds : false = au roulage en « réaliste », personne ne tient l’axe de l’avion de ligne (voir tenirLigne),
 *                     direct : vrai = tangage est le braquage calculé par le pilote automatique ; sinon, c’est la main du joueur, qui demande
 *                     des g en l’air et une vitesse de rotation au sol (voir loiRealiste)}
 *        milieu    : {sol(x, z), vent(x, y, z, t, sortie), pistes (facultatif : aide d’axe)}
 *                    sol → {y, nx, ny, nz, type, piste, surface} ; type : 'piste' | 'voie' (taxiway, parking) | 'herbe' | 'terre' | 'ville' |
 *                    'foret' | 'mer' = de l’eau, y en est le niveau (0 pour la mer, l’altitude d’un lac) ;
 *                    surface d’une piste : 'dur' | 'herbe' | 'terre' | 'neige' (à défaut, celle de sa fiche dans pistes)
 *   GG.sim.vol.trimer(id, {altitude, vitesse, pente, volets, train, masse}) → {alpha, tangage, gaz, profondeur, …}
 *   GG.sim.vol.panne(a, bool, numero)         moteur(s) coupé(s) par la mission : numero de 0 (à gauche) à 3, tous si absent
 *   GG.sim.vol.casser(a, cause)               accident décidé par le jeu (immeuble, arbre, pylône…)
 *   GG.sim.vol.incassable(a, bool) → a        vol libre : ni les g, ni la vitesse, ni un atterrissage dur ne cassent plus l’avion (le relief, l’eau, les arbres, si) ; gardé par replacer
 *   GG.sim.vol.arrondi(a, bool) → a           « réaliste », avion tenu à la main : le copilote aide à l’arrondi (voir arrondir) ; gardé par replacer
 *   GG.sim.vol.decrochageA(a) → m/s           vitesse indiquée de décrochage à 1 g, dans la configuration du moment
 *   GG.sim.vol.deplacer(a, dx, dz)            l’origine du monde a glissé de (dx, dz) (docs/EUROPE.md, § 1) : l’avion recule d’autant
 *
 * Pannes : si a.effets existe (rempli par GG.sim.systemes, js/sim/avion-systemes.js), chaque pas en tient compte (moteurs, volets,
 * train, gouvernes, givre, masse…). S’il est absent, le vol est exactement celui d’un avion en parfait état.
 * a.regimes : un régime par moteur (2, ou 4 pour un quadriréacteur).
 *
 * Principe
 * --------
 * Corps rigide à six degrés de liberté, intégré par petits pas (1/120 s au plus : à 30, 60 ou 120 images/s le calcul est
 * exactement le même). Le repère de l’avion est celui de Three.js (x aile droite, y haut, z arrière) ; à l’intérieur, les
 * calculs d’aérodynamique se font dans les axes habituels du métier : X avant, Y droite, Z bas ; p = roulis à droite,
 * q = cabrer, r = lacet à droite.
 *
 * La voilure est coupée en quatre tranches qui volent chacune à leur propre incidence. L’amortissement en roulis, le lacet
 * inverse, le départ sur une aile au décrochage et l’autorotation en vrille en découlent sans cas particulier. Le reste
 * (empennages, fuselage) est décrit par des dérivées classiques. Les coefficients sont calés à la création pour que
 * l’avion décroche exactement aux vitesses de sa fiche : on règle un avion en changeant ses vitesses, pas des formules.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, KT = 0.514444;
  var G = 9.80665, RHO0 = 1.225, EAU = 1025;
  var sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min;
  var exp = Math.exp, atan2 = Math.atan2, asin = Math.asin, pow = Math.pow;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }        /* nombre fini, sinon défaut */
  function angleRad(d) { while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d; }
  function vers(v, cible, pas) { return v < cible ? min(cible, v + pas) : max(cible, v - pas); }
  function kt(v) { return v * KT; }

  /* ================================================================== les avions */

  /*
   * Lecture d’une fiche
   *   vitesses    m/s, indiquées, à la masse de référence : vs1 décrochage lisse, vs0 pleins volets, vr rotation,
   *               vy meilleure montée, vplane meilleure finesse, vref approche, vfe volets sortis, vne à ne jamais dépasser
   *   portance    pente (par radian), cl0 (à incidence nulle), volets (gain à incidence égale), negatif (décrochage dos),
   *               franc (étendue du décrochage en degrés : petit = il lâche d’un coup), vrillage (retard du bout d’aile, degrés)
   *               mmo (avions de ligne) : nombre de Mach à ne pas dépasser ; en altitude, il arrive avant vne
   *   trainee     cx0, induite (k de Cx = Cx0 + k·Cz²), puis suppléments : volets, train, aerofreins, derapage ;
   *               onde (avions de ligne) : Mach où l’air commence à passer le mur du son sur l’aile et à freiner l’avion
   *   moteur      réacteurs : poussee0 (à l’arrêt, au sol, plein gaz), residuelle (part qui reste au ralenti), dosage (pente de la
   *               manette au début de sa course : la moitié basse se dose finement, la grosse poussée est en haut)
   *   tangage     stabilite (Cmα), amorti (Cmq), profondeur (plein manche), effets des volets et du train, piqué au décrochage ;
   *               amortiAile (facultatif, ici et au lacet) : part de l’amortissement due à l’aile, perdue quand elle décroche
   *   roulis      ailerons (plein manche), diedre (Clβ)
   *   lacet       stabilite (Cnβ), amorti (Cnr), direction (plein palonnier), inverse (lacet inverse des ailerons)
   *   lateral     derapage (Cyβ), direction (Cyδr)
   *   roues       x droite, y haut, z arrière, depuis le centre de gravité, jante pendante (amortisseur détendu) : point de
   *               contact du pneu. ecrase = enfoncement à l’arrêt, course = enfoncement maximal normal. tient = part de « touche »
   *               qu’elle supporte (1 ; roulette de nez 0,9). La roulette de queue, au bout d’une longue lame souple, n’a derrière
   *               elle que I/z² ≈ 60 kg : quand le train principal se pose et que la queue retombe, elle encaisse sans céder.
   *   touche      vitesse de chute (m/s) où une jambe de train cède. De vrais avions de ligne ont tenu à 6,8 et 7,3 m/s, un train avant a cédé à 6 (rapports
   *               d’enquête) : de 3 à 6 m/s l’atterrissage est dur, l’avion est à inspecter, mais il roule
   *   reel        commandes réelles : centre = finesse au milieu de la course (petit = doux), course = vitesse de la main (courses par
   *               seconde), effort = facteur de charge que donne environ une traction franche ; au-delà, il faut tirer à fond. C’est le
   *               roulis, et le tangage du pilote automatique
   *               main : le tangage quand c’est le joueur qui tient le manche (voir loiRealiste).
   *               haut, bas = g en plus ou en moins à fond de course ; vite = vitesse où il les a (en dessous, la même main demande la même
   *               vitesse du nez) ; centre = finesse au milieu ; course = vitesse de la main ; lent = retard de l’avion sur elle, en secondes ;
   *               sol = rotation au décollage à fond de course (°/s). Avions de ligne, à commandes électriques : kQ = vivacité du nez,
   *               elan = combien il va plus vite au départ, le temps de prendre l’incidence, kAlpha = fermeté de la butée d’incidence
   *               arrondi : l’aide du copilote (voir arrondir) ; pose = descente qu’il laisse au toucher (m/s), fond = secondes : à la hauteur h, il en laisse h / fond de plus
   *   assiste     tauxRoulis (°/s) et elanRoulis (°/s²) : la vitesse à laquelle l’avion s’incline, et la douceur de son départ ;
   *               vif, vifBas : g en plus ou en moins pour cabrer et piquer ; vifSol : le même près du sol, où l’arrondi reste franc
   *               main (petits avions) : les mêmes quand c’est le joueur qui tient le manche, réduits sous la vitesse « lent »
   *               figure (voltige) : boucle = g visés, manche au bout ; engage = g de plus par seconde ; facteur, facteurMin = g permis
   *   forme       points durs de la cellule : nez, queue, saumons (demi-envergure), ventre
   */
  var AVIONS = {

    /* ------------------------------------------------ avion-école à aile haute */
    cigale: {
      nom: 'Cigale', type: 'Monomoteur à aile haute, 4 places', genre: 'piston',
      masse: 1100, carburant: { max: 150, depart: 100 }, eauMax: 0,
      envergure: 11, surface: 16.2, corde: 1.5, longueur: 8.2,
      inertie: { roulis: 1290, tangage: 1830, lacet: 2670 },
      vitesses: { vs0: kt(48), vs1: kt(53), vr: kt(55), vy: kt(74), vplane: kt(68), vref: kt(65), vfe: kt(90), croisiere: kt(120), vne: kt(160) },
      portance: { pente: 4.9, cl0: 0.31, volets: 0.62, negatif: -1.0, franc: 1.5, vrillage: 1.2 },
      trainee: { cx0: 0.0280, induite: 0.066, volets: 0.050, train: 0, aerofreins: 0, derapage: 0.35 },
      tangage: { stabilite: -0.92, amorti: -16, profondeur: 0.36, volets: -0.035, train: 0, decrochage: 0.13 },
      roulis: { ailerons: 0.056, diedre: -0.075 },
      lacet: { stabilite: 0.080, amorti: -0.115, direction: 0.028, inverse: 0.006 },
      lateral: { derapage: -0.45, direction: -0.07 },
      souffle: { aile: 0.12, empennage: 0.75 },
      moteur: {
        genre: 'piston', x: [0], y: 0, puissance: 134000, poussee0: 2400, rendement: 0.82, diametre: 1.93,
        tours: 2700, ralenti: 700, tourne: 1, moulinet: 0.108, reponse: 0.45, conso: 0.30, couple: 1, spirale: 0.030, pfactor: 0.35
      },
      roues: [
        { x: 0, y: -1.28, z: -1.28, rayon: 0.18, ecrase: 0.05, course: 0.18, amorti: 0.40, frein: 0, dirige: 1 },
        { x: -1.27, y: -1.28, z: 0.36, rayon: 0.21, ecrase: 0.08, course: 0.24, amorti: 0.42, frein: 1, dirige: 0 },
        { x: 1.27, y: -1.28, z: 0.36, rayon: 0.21, ecrase: 0.08, course: 0.24, amorti: 0.42, frein: 1, dirige: 0 }
      ],
      patin: { y: -0.42, z: 4.6 },
      forme: { nez: [-0.10, -2.05], queue: [0.35, 5.6], saumon: [0.85, 0.05], ventre: -0.75, helice: 0.965 },
      braquage: 26, freinage: 0.42, trainRentrant: false,
      crans: [0, 1 / 3, 2 / 3, 1], degresVolets: 30, tempsVolets: 6, tempsTrain: 0,
      charge: { max: 3.8, min: -1.5 }, touche: 5.4,
      reel: { arrondi: { pose: 1.1, fond: 2.8 }, centre: 0.36, course: 3, effort: 2.5, main: { haut: 1.8, bas: 1.3, vite: kt(112), centre: 0.30, course: 1.6, lent: 0.10, sol: 11 } },
      assiste: {
        inclinaison: 55, monte: 16, descend: 14, facteur: 2.4, facteurMin: 0.1, touche: 0.65, arrondi: 2.8, reserve: 1.33, plonge: 1.5,
        kGamma: 1.0, kAlpha: 3.2, kQ: 9, kPhi: 1.9, kP: 6.5, tauxRoulis: 16, elanRoulis: 30, kBeta: 2.0, kR: 5, derape: 9, montee: 5.5, rotation: 9, vif: 0.30, vifBas: 0.26, vifSol: 0.55, main: { vif: 0.30, vifBas: 0.26, vifManche: 0, lent: kt(115) }
      }
    },

    /* ------------------------------------------------ voltige, aile basse, train classique (roulette de queue) */
    mistral: {
      nom: 'Mistral', type: 'Avion de voltige biplace', genre: 'piston',
      masse: 800, carburant: { max: 120, depart: 60 }, eauMax: 0,
      envergure: 7.8, surface: 10.4, corde: 1.4, longueur: 6.9,
      inertie: { roulis: 520, tangage: 960, lacet: 1330 },
      vitesses: { vs0: kt(58), vs1: kt(58), vr: kt(65), vy: kt(95), vplane: kt(85), vref: kt(80), vfe: kt(200), croisiere: kt(180), vne: kt(220) },
      portance: { pente: 4.5, cl0: 0.03, volets: 0, negatif: -1.30, franc: 0.9, vrillage: 0.3 },
      trainee: { cx0: 0.0270, induite: 0.064, volets: 0, train: 0, aerofreins: 0, derapage: 0.45 },
      tangage: { stabilite: -0.50, amorti: -11, amortiAile: -5, profondeur: 0.30, volets: 0, train: 0, decrochage: 0.07 },
      roulis: { ailerons: 0.121, diedre: -0.018 },
      lacet: { stabilite: 0.085, amorti: -0.16, amortiAile: -0.06, direction: 0.052, inverse: 0.006 },
      lateral: { derapage: -0.50, direction: -0.12 },
      souffle: { aile: 0.10, empennage: 0.85 },
      moteur: {
        genre: 'piston', x: [0], y: 0, puissance: 224000, poussee0: 5000, rendement: 0.82, diametre: 2.0,
        tours: 2700, ralenti: 750, tourne: 1, moulinet: 0.10, reponse: 0.25, conso: 0.30, couple: 1, spirale: 0.022, pfactor: 0.30
      },
      roues: [
        { x: -0.95, y: -1.20, z: -0.52, rayon: 0.19, ecrase: 0.06, course: 0.20, amorti: 0.55, frein: 1, dirige: 0 },
        { x: 0.95, y: -1.20, z: -0.52, rayon: 0.19, ecrase: 0.06, course: 0.20, amorti: 0.55, frein: 1, dirige: 0 },
        { x: 0, y: -0.42, z: 3.95, rayon: 0.08, ecrase: 0.04, course: 0.20, amorti: 0.45, frein: 0, dirige: -1, tient: 1.6 }
      ],
      patin: null,
      forme: { nez: [0, -2.15], queue: [0.30, 4.6], saumon: [-0.15, 0.05], ventre: -0.62, helice: 1.0 },
      braquage: 22, freinage: 0.30, trainRentrant: false,
      crans: [0], degresVolets: 0, tempsVolets: 1, tempsTrain: 0,
      charge: { max: 8, min: -8 }, touche: 5.6,
      reel: { arrondi: { pose: 1.1, fond: 1.9 }, centre: 0.35, course: 5, effort: 5.5, main: { haut: 5.4, bas: 4.2, vite: kt(178), centre: 0.23, course: 2.4, lent: 0.07, sol: 12 } },
      assiste: {
        inclinaison: 65, monte: 38, descend: 38, facteur: 4.5, facteurMin: -1.5, touche: 0.6, arrondi: 1.9, reserve: 1.33, plonge: 1.5,
        kGamma: 1.7, kAlpha: 5, kQ: 14, kPhi: 3.2, kP: 12, tauxRoulis: 60, elanRoulis: 150, kBeta: 2.6, kR: 7, derape: 9, montee: 8, rotation: 12, vif: 0.60, vifBas: 0.40, vifManche: 1.2, vifSol: 2.0, main: { vif: 0.60, vifBas: 0.50, vifManche: 0.7, lent: kt(245) },
        figure: { roulis: 200, elan: 700, facteur: 6, facteurMin: -4, boucle: 5, engage: 4 }
      }
    },

    /* ------------------------------------------------ bombardier d’eau amphibie */
    pelican: {
      nom: 'Pélican', type: 'Bombardier d’eau amphibie', genre: 'turboprop',
      masse: 13000, carburant: { max: 4600, depart: 1500 }, eauMax: 6000, masseMax: 19000,
      envergure: 28.6, surface: 100, corde: 3.5, longueur: 19.8,
      inertie: { roulis: 215000, tangage: 200000, lacet: 385000 },
      vitesses: { vs0: kt(57), vs1: kt(70), vr: kt(72), vy: kt(110), vplane: kt(105), vref: kt(85), vfe: kt(135), croisiere: kt(180), vne: kt(220), ecope: [kt(65), kt(110)] },
      portance: { pente: 4.9, cl0: 0.38, volets: 0.85, negatif: -0.95, franc: 1.6, vrillage: 1.4 },
      trainee: { cx0: 0.0385, induite: 0.047, volets: 0.075, train: 0.018, aerofreins: 0, derapage: 0.35 },
      tangage: { stabilite: -1.15, amorti: -24, profondeur: 0.62, volets: -0.05, train: -0.004, decrochage: 0.16 },
      roulis: { ailerons: 0.075, diedre: -0.075 },
      lacet: { stabilite: 0.095, amorti: -0.16, direction: 0.055, inverse: 0.012 },
      lateral: { derapage: -0.60, direction: -0.13 },
      souffle: { aile: 0.22, empennage: 0.45 },
      moteur: {
        genre: 'turboprop', x: [-3.9, 3.9], y: 1.35, puissance: 1780000, poussee0: 33000, rendement: 0.80, diametre: 3.97,
        tours: 1200, ralenti: 720, tourne: 1, moulinet: 0.05, reponse: 1.1, conso: 0.32, couple: 0.6, spirale: 0.006, pfactor: 0.12, inverseur: 0.45
      },
      roues: [
        { x: 0, y: -2.95, z: -6.3, rayon: 0.37, ecrase: 0.14, course: 0.40, amorti: 0.45, frein: 0, dirige: 1 },
        { x: -2.65, y: -2.95, z: 0.95, rayon: 0.50, ecrase: 0.18, course: 0.45, amorti: 0.45, frein: 1, dirige: 0 },
        { x: 2.65, y: -2.95, z: 0.95, rayon: 0.50, ecrase: 0.18, course: 0.45, amorti: 0.45, frein: 1, dirige: 0 }
      ],
      patin: { y: -1.10, z: 7.6 },
      forme: { nez: [-0.6, -8.4], queue: [1.2, 11], saumon: [1.35, 0.1], ventre: -2.10, helice: 1.98 },
      /* coque : [x, y, z, surface d’appui (m²), effet hydroplane, calage (degrés)] ; les deux derniers sont les ballonnets d’aile */
      coque: {
        points: [[0, -1.72, -6.2, 3.0, 220, 7], [0, -2.06, -3.0, 4.2, 480, 3], [0, -2.10, 0.35, 4.4, 620, 2], [0, -1.75, 3.6, 3.2, 90, -4], [0, -1.25, 6.8, 2.0, 40, -6],
          [-12.4, -1.32, 0.6, 1.5, 120, 4], [12.4, -1.32, 0.6, 1.5, 120, 4]],
        bosse: 0.17, vBosse: 14, frottement: 0.0035, touche: 3.4, derive: 1.0
      },
      ecopage: 520, largage: 3400,
      braquage: 40, freinage: 0.36, trainRentrant: true,
      crans: [0, 0.4, 0.7, 1], degresVolets: 25, tempsVolets: 8, tempsTrain: 7,
      charge: { max: 3.25, min: -1 }, touche: 5.8,
      reel: { arrondi: { pose: 1.4, fond: 3.8 }, centre: 0.46, course: 3, effort: 2.2, main: { haut: 1.4, bas: 1.0, vite: kt(170), centre: 0.30, course: 1.3, lent: 0.14, sol: 8 } },
      assiste: {
        inclinaison: 45, monte: 12, descend: 12, facteur: 2.0, facteurMin: 0.2, touche: 0.7, arrondi: 3.8, reserve: 1.36, plonge: 1.5,
        kGamma: 0.75, kAlpha: 2.0, kQ: 5, kPhi: 1.1, kP: 3.6, tauxRoulis: 12, elanRoulis: 15, kBeta: 0.9, kR: 2.6, derape: 8, montee: 4.5, rotation: 8, vif: 0.25, vifBas: 0.22, vifSol: 0.40
      }
    },

    /* ------------------------------------------------ biréacteur moyen-courrier */
    comete: {
      nom: 'Comète', type: 'Biréacteur moyen-courrier, 150 places', genre: 'jet',
      masse: 62000, carburant: { max: 15000, depart: 6000 }, eauMax: 0,
      envergure: 34, surface: 123, corde: 4.2, longueur: 37.5,
      inertie: { roulis: 1.25e6, tangage: 3.3e6, lacet: 4.4e6 },
      vitesses: { vs0: kt(109), vs1: kt(150), vr: kt(138), vy: kt(230), vplane: kt(205), vref: kt(135), vfe: kt(200), croisiere: kt(280), vne: kt(350), mmo: 0.84 },
      portance: { pente: 5.5, cl0: 0.22, volets: 1.02, negatif: -0.8, franc: 1.4, vrillage: 1.6 },
      trainee: { cx0: 0.0190, induite: 0.043, volets: 0.066, train: 0.020, aerofreins: 0.045, derapage: 0.40, onde: 0.70 },
      tangage: { stabilite: -1.25, amorti: -28, profondeur: 0.80, volets: -0.09, train: -0.01, decrochage: 0.20 },
      roulis: { ailerons: 0.048, diedre: -0.13 },
      lacet: { stabilite: 0.130, amorti: -0.24, direction: 0.055, inverse: 0.003 },
      lateral: { derapage: -0.75, direction: -0.16 },
      souffle: { aile: 0, empennage: 0 },
      moteur: {
        genre: 'jet', x: [-5.75, 5.75], y: -1.25, poussee0: 110000, diametre: 2.0, tours: 100, ralenti: 22,
        reponse: 1, conso: 0.0000105, inverseur: 0.38, residuelle: 0.0376, dosage: 0.74
      },
      roues: [
        { x: 0, y: -3.72, z: -11.4, rayon: 0.38, ecrase: 0.16, course: 0.42, amorti: 0.55, frein: 0, dirige: 1 },
        { x: -3.8, y: -3.80, z: 1.25, rayon: 0.58, ecrase: 0.24, course: 0.52, amorti: 0.55, frein: 1, dirige: 0 },
        { x: 3.8, y: -3.80, z: 1.25, rayon: 0.58, ecrase: 0.24, course: 0.52, amorti: 0.55, frein: 1, dirige: 0 }
      ],
      patin: { y: -1.35, z: 12.8 },
      forme: { nez: [-0.7, -17.5], queue: [0.9, 19], saumon: [0.45, 4.2], ventre: -2.15, nacelle: [-2.55, 5.75, -2.2] },
      braquage: 60, freinage: 0.38, trainRentrant: true,
      crans: [0, 0.25, 0.5, 0.75, 1], degresVolets: 40, tempsVolets: 14, tempsTrain: 9,
      charge: { max: 2.5, min: -1 }, touche: 6.8, amortiLacet: 1.1, spoilersAuto: true,
      reel: { arrondi: { pose: 2.1, fond: 4.2 }, centre: 0.55, course: 4, effort: 2.1, main: { haut: 1.5, bas: 1.1, vite: kt(335), centre: 0.31, course: 1.05, lent: 0.17, sol: 6.2, elan: 1.2, kAlpha: 2.0, kQ: 3.8 } },
      assiste: {
        inclinaison: 38, monte: 14, descend: 9, facteur: 1.7, facteurMin: 0.3, touche: 0.75, arrondi: 4.2, reserve: 1.20, plonge: 1.0, automanette: 130,
        kGamma: 0.62, kAlpha: 1.45, kQ: 3.6, kPhi: 0.95, kP: 2.9, tauxRoulis: 7.5, elanRoulis: 7.5, kBeta: 0.7, kR: 2.0, derape: 6, montee: 7, rotation: 9, vif: 0.18, vifBas: 0.16, vifSol: 0.26
      }
    },

    /* ------------------------------------------------ quadriréacteur long-courrier
     * 230 t sans carburant, 270 t en croisière d’approche, 285 t au plus à l’atterrissage, 350 t pleins faits. Le train principal a
     * quatre bogies (deux sous l’aile, deux sous le ventre) : chaque « roue » de la fiche porte les deux bogies de son côté. */
    zenith: {
      nom: 'Zénith', type: 'Quadriréacteur long-courrier, 380 places', genre: 'jet',
      masse: 270000, carburant: { max: 120000, depart: 40000 }, eauMax: 0, masseAtterrissage: 285000,
      envergure: 64, surface: 470, corde: 8.4, longueur: 66,
      inertie: { roulis: 1.9e7, tangage: 4.3e7, lacet: 6.0e7 },
      vitesses: { vs0: kt(118), vs1: kt(160), vr: kt(150), vy: kt(250), vplane: kt(228), vref: kt(145), vfe: kt(215), croisiere: kt(300), vne: kt(360), mmo: 0.89 },
      portance: { pente: 5.4, cl0: 0.22, volets: 1.0, negatif: -0.8, franc: 1.4, vrillage: 1.6 },
      trainee: { cx0: 0.0185, induite: 0.045, volets: 0.066, train: 0.020, aerofreins: 0.045, derapage: 0.40, onde: 0.76 },
      tangage: { stabilite: -1.15, amorti: -26, profondeur: 0.97, volets: -0.09, train: -0.01, decrochage: 0.20 },
      roulis: { ailerons: 0.058, diedre: -0.13 },
      lacet: { stabilite: 0.165, amorti: -0.26, direction: 0.078, inverse: 0.003 },
      lateral: { derapage: -0.68, direction: -0.16 },
      souffle: { aile: 0, empennage: 0 },
      moteur: {
        genre: 'jet', x: [-20.8, -11.7, 11.7, 20.8], y: -2.4, poussee0: 240000, diametre: 2.7, tours: 100, ralenti: 22,
        reponse: 1, conso: 0.0000098, inverseur: 0.42, residuelle: 0.045, dosage: 0.89
      },
      roues: [
        { x: 0, y: -5.70, z: -22, rayon: 0.60, ecrase: 0.20, course: 0.50, amorti: 0.55, frein: 0, dirige: 1 },
        { x: -5.5, y: -5.80, z: 1.8, rayon: 0.62, ecrase: 0.30, course: 0.62, amorti: 0.55, frein: 1, dirige: 0 },
        { x: 5.5, y: -5.80, z: 1.8, rayon: 0.62, ecrase: 0.30, course: 0.62, amorti: 0.55, frein: 1, dirige: 0 }
      ],
      patin: { y: -2.95, z: 16.5 },
      forme: { nez: [-1.5, -32], queue: [2.2, 34], saumon: [1.3, 12.5], ventre: -3.9, nacelle: [-3.55, 20.8, -1.0] },
      braquage: 60, freinage: 0.36, trainRentrant: true,
      crans: [0, 0.25, 0.5, 0.75, 1], degresVolets: 40, tempsVolets: 20, tempsTrain: 13,
      charge: { max: 2.5, min: -1 }, touche: 6.8, amortiLacet: 1.1, spoilersAuto: true,
      reel: { arrondi: { pose: 2.1, fond: 6.5 }, centre: 0.6, course: 4, effort: 2.0, main: { haut: 1.45, bas: 1.1, vite: kt(385), centre: 0.29, course: 0.85, lent: 0.22, sol: 5.2, elan: 0.95, kAlpha: 1.6, kQ: 3.25 } },
      assiste: {
        inclinaison: 38, monte: 12, descend: 9, facteur: 1.6, facteurMin: 0.4, touche: 0.75, arrondi: 6.5, reserve: 1.20, plonge: 1.0, automanette: 200,
        kGamma: 0.62, kAlpha: 1.45, kQ: 3.6, kPhi: 0.95, kP: 2.9, tauxRoulis: 6, elanRoulis: 5.5, kBeta: 0.6, kR: 1.7, derape: 6, montee: 7, rotation: 8, vif: 0.16, vifBas: 0.15, vifSol: 0.24
      }
    }
  };

  /* ================================================================== calage des coefficients */

  /* tranches de voilure : bout gauche, emplanture gauche, emplanture droite, bout droit */
  var COTE = [-1, -1, 1, 1], BOUT = [1, 0, 0, 1], BRAS = [-0.31, -0.10, 0.10, 0.31];

  /* part de l’écoulement qui reste collée à l’incidence al (1 = tout, 0 = décroché) */
  function colle(al, haut, bas, w) { return 1 / ((1 + exp((al - haut) / w)) * (1 + exp((bas - al) / w))); }
  /* gain de portance maximale selon le braquage des volets : les premiers degrés rapportent le plus */
  function gainVolets(v) { return v * (1.5 - 0.5 * v); }
  function table5(t, v) { var x = borne(v, 0, 1) * 4, i = min(3, x | 0); return t[i] + (t[i + 1] - t[i]) * (x - i); }

  /* polaire équilibrée (profondeur comprise), sans vitesse de rotation : sert au calage et à trimer() */
  var PO = { cz: 0, cx: 0, de: 0, x: 0 };
  function polaire(P, al, vol, haut) {
    var K = P._, po = P.portance, i, cz = 0, cx = 0, xm = 0;
    var att = po.cl0 + po.volets * vol + po.pente * al, pl = 1.05 * sin(2 * al), s2 = sin(al) * sin(al);
    for (i = 0; i < 2; i++) {
      var x = colle(al, haut + (i ? po.vrillage * RAD : 0), K.bas, K.w);
      cz += 0.5 * (x * att + (1 - x) * pl);
      cx += 0.5 * (x * P.trainee.induite * att * att + (1 - x) * 1.7 * s2);
      xm += 0.5 * x;
    }
    PO.de = borne(-(K.cm0 + P.tangage.stabilite * sin(al) + P.tangage.volets * vol - P.tangage.decrochage * (1 - xm)) / P.tangage.profondeur, -1, 1);
    PO.cz = cz + K.clDe * PO.de; PO.cx = cx; PO.x = xm;
    return PO;
  }

  function preparer(P) {
    if (P._) return P._;
    var K = P._ = {}, po = P.portance, vi = P.vitesses, M = P.moteur, i, j, n, a, m = P.masse, poids = m * G;
    K.b = P.envergure; K.c = P.corde; K.S = P.surface;
    K.y = BRAS.map(function (b) { return b * K.b; });
    K.w = po.franc * RAD;
    K.bas = (po.negatif - po.cl0) / po.pente;
    /* gouverne de direction, profondeur : effort sur l’empennage = moment / bras de levier */
    K.clDe = -P.tangage.profondeur * K.c / (0.48 * P.longueur);
    /* ailerons : gain de portance d’une tranche de bout d’aile pour donner le moment de roulis voulu */
    K.clDa = P.roulis.ailerons / (0.5 * 0.31);
    /* en croisière, à la masse de référence, la profondeur est au neutre */
    var qc = 0.5 * RHO0 * vi.croisiere * vi.croisiere, clc = poids / (qc * K.S);
    K.alCr = (clc - po.cl0) / po.pente;
    K.cm0 = -P.tangage.stabilite * sin(K.alCr);
    /* incidence de décrochage, réglée pour tomber sur vs1 (lisse) et vs0 (pleins volets) */
    K.clMax = []; K.haut = []; K.alMax = []; K.alProt = []; K.alAlarme = []; K.alLibre = []; K.trimMax = [];
    var c1 = 2 * poids / (RHO0 * K.S * vi.vs1 * vi.vs1), c0 = 2 * poids / (RHO0 * K.S * vi.vs0 * vi.vs0);
    for (i = 0; i < 5; i++) {
      var vol = i / 4, but = c1 + (c0 - c1) * gainVolets(vol), lo = 4 * RAD, hi = 34 * RAD, best = 0;
      for (n = 0; n < 26; n++) {
        var mid = 0.5 * (lo + hi), mx = 0;
        for (a = mid - 6 * RAD; a < mid + 7 * RAD; a += 0.25 * RAD) if (polaire(P, a, vol, mid).cz > mx) { mx = PO.cz; best = a; }
        if (mx < but) lo = mid; else hi = mid;
      }
      K.clMax.push(but); K.haut.push(0.5 * (lo + hi)); K.alMax.push(best);
      /* incidences où la portance équilibrée vaut celle de 1,07 Vs (protection) et 1,09 Vs (avertisseur) */
      [1.07, 1.10].forEach(function (f, k) {
        a = best;
        while (a > -0.2 && polaire(P, a, vol, 0.5 * (lo + hi)).cz > but / (f * f)) a -= 0.05 * RAD;
        (k ? K.alAlarme : K.alProt).push(a);
      });
      K.trimMax.push(PO.de * 0.92);                             /* le compensateur ne va pas chercher le décrochage */
      while (polaire(P, a, vol, 0.5 * (lo + hi)).cz > but / 1.4) a -= 0.05 * RAD;
      K.alLibre.push(a);                                        /* celle de 1,18 Vs : un avion de ligne à commandes électriques n’y reste pas, manche lâché */
    }
    /* calages d’usine : couple et souffle de l’hélice compensés en croisière */
    K.lTab = K.nTab = 0;
    if (M.genre !== 'jet') {
      var tc = qc * K.S * (P.trainee.cx0 + P.trainee.induite * clc * clc) / M.x.length;
      var uc = tc * vi.croisiere / (M.rendement * M.puissance);
      K.aire = PI * M.diametre * M.diametre / 4;
      K.lTab = M.couple * M.x.length * uc * M.puissance / (M.tours * PI / 30) / (qc * K.S * K.b);
      K.nTab = M.x.length * M.spirale * tc * M.diametre / (qc * K.S * K.b);
    }
    /* train : raideur d’après l’enfoncement à l’arrêt, la charge se partage selon les bras de levier */
    var za = 0, zr = 0, na = 0, nr = 0;
    for (i = 0; i < P.roues.length; i++) if (P.roues[i].z < 0) { za = P.roues[i].z; na++; } else { zr = P.roues[i].z; nr++; }
    K.zAv = za; K.zAr = zr; K.empattement = zr - za;
    K.contacts = [];
    var yAv = 0, yAr = 0;
    for (i = 0; i < P.roues.length; i++) {
      var r = P.roues[i], av = r.z < 0, n0 = poids * (av ? zr : -za) / (zr - za) / (av ? na : nr);
      K.contacts.push(contactNeuf(r, n0));
      if (av) yAv = r.y + r.ecrase; else yAr = r.y + r.ecrase;
    }
    var pente = (yAr - yAv) / (zr - za);
    K.tgRepos = Math.atan(pente);
    K.hRepos = -(yAr - zr * pente) * cos(K.tgRepos);
    K.tgQueue = P.patin ? atan2(P.patin.y - yAr, P.patin.z - zr) : 1;          /* assiette où la queue touche la piste */
    K.vRoue2 = 3.6 * K.empattement / (P.braquage * RAD);         /* la roulette perd du débattement avec la vitesse : jamais plus de 0,37 g en virage */
    K.classique = P.roues[P.roues.length - 1].dirige < 0;       /* roulette de queue */
    K.nRoues = P.roues.length;
    /* le freinage de la fiche est celui de l’avion entier : chaque roue freinée en prend sa part */
    var nf = 0;
    for (i = 0; i < K.nRoues; i++) if (P.roues[i].frein) nf += K.contacts[i].n0;
    K.partFrein = poids / nf;
    if (P.patin) K.contacts.push(contactNeuf({ x: 0, y: P.patin.y, z: P.patin.z, ecrase: 0.12, course: 0.3, amorti: 0.5, frein: 0, dirige: 0, patin: true }, 0.12 * poids));
    K.yBas = 0;
    for (i = 0; i < P.roues.length; i++) K.yBas = min(K.yBas, P.roues[i].y);
    /* points durs : [x, y, z, cause] */
    var f = P.forme;
    K.durs = [
      [0, f.nez[0], f.nez[1], 'nez'], [0, f.queue[0], f.queue[1], 'queue'],
      [-0.49 * K.b, f.saumon[0], f.saumon[1], 'aile'], [0.49 * K.b, f.saumon[0], f.saumon[1], 'aile'], [0, f.ventre, 0, 'ventre'],
      [0, f.ventre * 0.8, f.nez[1] * 0.6, 'ventre']
    ];
    if (f.helice && M.x.length === 1) K.durs.push([0, -f.helice, f.nez[1] + 0.05, 'helice']);
    if (f.nacelle) { K.durs.push([f.nacelle[1], f.nacelle[0], f.nacelle[2], 'nacelle']); K.durs.push([-f.nacelle[1], f.nacelle[0], f.nacelle[2], 'nacelle']); }
    /* tirant d’eau à l’arrêt */
    if (P.coque) {
      var e0 = 0, e1 = 4, f0;
      for (n = 0; n < 30; n++) {
        f0 = 0;
        for (i = 0; i < 5; i++) f0 += EAU * G * P.coque.points[i][3] * max(0, -P.coque.points[i][1] - 0.5 * (e0 + e1));
        if (f0 > poids) e0 = 0.5 * (e0 + e1); else e1 = 0.5 * (e0 + e1);
      }
      K.hEau = 0.5 * (e0 + e1);
    }
    return K;
  }
  function contactNeuf(r, n0) {
    var k = n0 / r.ecrase, me = n0 / G;
    return {
      x: r.x, y: r.y, z: r.z, n0: n0, k: k, c: 2 * r.amorti * sqrt(k * me), course: r.course, frein: r.frein, dirige: r.dirige, patin: !!r.patin, tient: r.tient || (r.dirige > 0 ? 0.9 : 1),
      kt: 25 * n0, ct: 0.9 * sqrt(25 * n0 * me)          /* gomme : raideur et amortissement tangents */
    };
  }

  /* ================================================================== moteurs */

  /*
   * Poussée d’une hélice : à l’arrêt elle est bornée par la quantité de mouvement (poussee0), en vitesse par la puissance
   * (rendement × P / V) ; les deux régimes se raccordent en douceur. Une hélice sans puissance tourne en moulinet et freine.
   */
  function pousseeHelice(M, K, charge, V, rho) {
    var sig = rho / RHO0, t0 = M.poussee0 * pow(max(charge, 0), 0.6667) * pow(sig, 0.3333), t = t0;
    if (V > 1 && t0 > 0) { var r = t0 * V / (M.rendement * M.puissance * max(charge, 1e-4)); r *= r; t = t0 / sqrt(sqrt(1 + r * r)); }
    var libre = 1 - min(1, charge * 1.6);
    return t - M.moulinet * 0.5 * rho * V * V * K.aire * libre;
  }
  /*
   * Réacteur double flux. Plein gaz, la poussée baisse avec la vitesse puis se stabilise (à Mach 0,55 il en reste les deux tiers, comme
   * sur les vrais), et suit à peu près la densité de l’air en altitude. Au ralenti, elle disparaît bien plus vite : c’est ce qui permet
   * de descendre. Un biréacteur de 62 tonnes monte ainsi à 3 000 pieds par minute à 10 000 pieds sans perdre un nœud.
   */
  function pousseeJet(M, charge, V, rho) {
    var sig = rho / RHO0, ma = V / son(sig), bas = M.poussee0 * M.residuelle * max(0.1, 1 - 1.30 * ma + 0.50 * ma * ma);
    return (bas + dosage(M, charge) * (M.poussee0 * (1 - 0.90 * ma + 0.58 * ma * ma) - bas)) * pow(sig, 0.8) - 900 * ma;
  }
  /* part de la poussée pour une position de manette */
  function dosage(M, charge) { var k = nb(M.dosage, 1); return charge * (k + (1 - k) * charge * charge * charge); }
  /* vitesse du son (m/s) d’après la densité relative : l’air des hauteurs est froid, le son y va moins vite */
  function son(sig) { return 340.3 * pow(sig, 0.1175); }
  /* traînée d’onde : nulle en dessous du Mach critique, puis de plus en plus raide */
  function trainOnde(P, ma) { var x = P.trainee.onde ? ma - P.trainee.onde : 0; return x > 0 ? 20 * x * x * x * x : 0; }
  /* vitesse indiquée à ne pas dépasser ici : vne, ou en altitude celle du Mach limite */
  function vitesseLimite(P, sig) { var v = P.vitesses; return v.mmo ? min(v.vne, v.mmo * son(sig) * sqrt(sig)) : v.vne; }
  function altitudeMoteur(M, sig) { return M.genre === 'piston' ? max(0, 1.13 * sig - 0.13) : M.genre === 'turboprop' ? min(1, pow(sig, 0.7) * 1.06) : 1; }
  function densite(y) { return RHO0 * pow(max(0.2, 1 - 2.25577e-5 * y), 4.2559); }

  /* avance l’état des moteurs ; résultats dans S : T (poussée totale), Ty (dissymétrie), Q (couple), ws (souffle) */
  function moteurs(a, P, K, I, uAir, rho, h) {
    var M = P.moteur, n = M.x.length, i, V = max(0, uAir), sig = rho / RHO0, inv = I.inv, E = a.effets || null;
    S.T = 0; S.Ty = 0; S.Q = 0; S.ws = 0; S.regime = 0; S.charge = 0; S.tours = 0;
    var vCr = P.vitesses.croisiere;
    for (i = 0; i < n; i++) {
      var em = E ? E.moteurs[i] : null, vivant = I.marche && !I.panne[i] && a.carburant > 0 && (!em || em.marche);
      var gaz = max(I.c.gaz, I.auto), t, tr;
      if (I.assiste && gaz > I.plafond) gaz = I.plafond;
      inv = E && !E.inverseurs[i] ? 0 : I.inv;
      if (I.inv > 0.05) gaz = I.c.inverse ? max(0.75, gaz) * inv : 0;
      if (em && gaz > em.gaz) gaz = em.gaz;
      if (M.genre === 'jet') {
        /* corps haute pression : lent à partir du ralenti, vif ensuite */
        var but = vivant ? 0.22 + 0.78 * pow(gaz, 0.62) : 0.06 * min(1, V / 100), nn = I.n[i];
        nn = vers(nn, but, h * (but > nn ? 0.05 + 0.42 * max(0, nn - 0.2) : (vivant ? 0.24 : 0.12)));
        /* mise en route au sol : les systèmes l’amènent au ralenti (depart), et il l’a donc quand ils le disent en marche. Sinon, des gaz mis aussitôt poussaient d’un seul côté */
        if (em && a.auSol && nn < 0.22) nn = vivant ? 0.22 : max(nn, em.depart || 0);
        I.n[i] = nn;
        var ch = nn <= 0.22 ? 0 : pow((nn - 0.22) / 0.78, 1 / 0.62);
        I.u[i] = ch;
        t = vivant || nn > 0.22 ? pousseeJet(M, ch, V, rho) : -0.02 * 0.5 * rho * V * V * 3;
        t *= 1 - (1 + M.inverseur) * inv;
        if (em) t = t * em.poussee - em.trainee * 0.35 * 0.5 * rho * V * V * PI * M.diametre * M.diametre / 4;
        tr = nn;
        if (!E) a.carburant = max(0, a.carburant - h * M.conso * (vivant ? M.poussee0 * (0.067 + dosage(M, ch)) * pow(sig, 0.8) : 0));
      } else {
        var fa = altitudeMoteur(M, sig), cible = vivant ? (M.genre === 'turboprop' && gaz < 0.02 && I.solF > 0.5 ? 0.008 : 0.03 + 0.97 * gaz) : 0;     /* au sol, pas d’hélice à plat au ralenti */
        I.u[i] += (cible - I.u[i]) * min(1, h / M.reponse);
        var u = I.u[i] * fa;
        t = pousseeHelice(M, K, u, V, rho);
        if (inv > 0) t = t * (1 - inv) - inv * M.inverseur * M.poussee0 * pow(u, 0.6667);
        if (em) { if (t > 0 || inv > 0) t *= em.poussee; t -= em.trainee * 0.2 * 0.5 * rho * V * V * K.aire; }
        if (t > 0) S.ws += (sqrt(V * V + 2 * t / (rho * K.aire)) - V) / n;
        S.Q += M.couple * M.tourne * u * (em ? em.poussee : 1) * M.puissance / (M.tours * PI / 30);
        /* régime : l’hélice emballe un peu avec la vitesse ; moteur coupé, elle tourne en moulinet tant que l’air la pousse */
        tr = vivant ? M.ralenti + (M.tours - M.ralenti) * pow(I.u[i], M.genre === 'piston' ? 0.45 : 0.30) * (0.88 + 0.12 * min(1.2, V / vCr)) : M.tours * 0.42 * lisse(0.28, 0.75, V / vCr);
        tr /= M.tours;
        I.n[i] += (tr - I.n[i]) * min(1, h / (vivant ? 0.35 : 0.9));
        if (!vivant && I.n[i] < 0.01) I.n[i] = 0;
        tr = I.n[i];
        if (!E) a.carburant = max(0, a.carburant - h * I.u[i] * M.puissance * M.conso / 3.6e6);
      }
      S.T += t; S.Ty += t * M.x[i]; S.regime += tr / n; S.charge += I.u[i] / n;
      I.t1[i] = t;
    }
    S.tours = S.regime * M.tours;
  }

  /* ================================================================== brouillons de calcul (jamais recréés) */

  var S = {
    T: 0, Ty: 0, Q: 0, ws: 0, regime: 0, charge: 0, tours: 0,
    r00: 1, r01: 0, r02: 0, r10: 0, r11: 1, r12: 0, r20: 0, r21: 0, r22: 1,
    fx: 0, fy: 0, fz: 0, tx: 0, ty: 0, tz: 0,                         /* forces et moments, repère monde (contacts) */
    V: 0, vi: 0, alpha: 0, beta: 0, q: 0, qe: 0, rho: RHO0, sig: 1,
    p: 0, qq: 0, r: 0, phi: 0, theta: 0, gamma: 0, cap: 0,
    L0: 0, M0: 0, N0: 0, Lda: 1, Mde: 1, Ndr: 1, nz: 1, lat: 0, nA: 5, X: 1, ax: 0, az: 0, nzTot: 1, avant: 0, flotte: false, noyade: false, ecopeOk: false, q0: 0,
    ySol: 0, nx: 0, ny: 1, nz2: 0, mer: false, h: 0, vSol: 0, vs: 25, contact: 0
  };
  var W1 = { x: 0, y: 0, z: 0 }, W2 = { x: 0, y: 0, z: 0 };
  var GO = { da: 0, de: 0, dr: 0, roue: 0 };                          /* ordres aux gouvernes */
  var SOL_PLAT = { y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null };

  /* frottement de roulement, adhérence, freinage possible ; nom : ce que les roues ont sous elles (a._.revetement) */
  var SOLS = {
    piste: { nom: 'dur', roule: 0.018, adhere: 0.80, frein: 1 }, ville: { nom: 'dur', roule: 0.022, adhere: 0.75, frein: 1 },
    herbe: { nom: 'herbe', roule: 0.062, adhere: 0.50, frein: 0.75 }, terre: { nom: 'terre', roule: 0.095, adhere: 0.50, frein: 0.75 },
    foret: { nom: 'foret', roule: 0.35, adhere: 0.60, frein: 0.75 }, mer: { nom: 'mer', roule: 0.35, adhere: 0.3, frein: 0 }
  };
  SOLS.voie = SOLS.piste;                                             /* voies de circulation et aires de stationnement */
  /* les pistes : la terre y est damée ; sur la neige tassée on roule presque aussi bien, mais on freine et on tourne trois fois moins */
  var PISTES = { dur: SOLS.piste, herbe: SOLS.herbe, terre: { nom: 'terre', roule: 0.040, adhere: 0.60, frein: 0.85 }, neige: { nom: 'neige', roule: 0.050, adhere: 0.28, frein: 0.32 } };
  function typeSol(m, so) {
    if (so.type !== 'piste' || !so.piste) return SOLS[so.type] || SOLS.terre;
    var s = so.surface, p = s ? null : piste(m, so.piste);
    return PISTES[p ? p.surface : s] || SOLS.piste;
  }
  /* chaque roue le demande à chaque petit pas : on regarde d’abord la dernière case trouvée (la liste vit, son identifiant fait foi) */
  var CASE = 0;
  function piste(m, id) {
    var l = m.pistes, i;
    if (!l) return null;
    if (CASE < l.length && l[CASE].id === id) return l[CASE];
    for (i = 0; i < l.length; i++) if (l[i].id === id) { CASE = i; return l[i]; }
    return null;
  }

  function evenement(a, e) { if (a.evenements.length < 40) a.evenements.push(e); }
  function casser(a, cause, vz, tient) {
    if (a.casse) return;
    a.casse = cause; a._.marche = false; a._.tCasse = 0;
    evenement(a, vz > 0 ? { t: 'casse', cause: cause, vz: vz, tient: tient } : { t: 'casse', cause: cause });
  }

  /* ================================================================== contacts avec le sol */

  /* ajoute une force (repère monde) appliquée au point r (depuis le centre de gravité) */
  function pousse(fx, fy, fz, rx, ry, rz) {
    S.fx += fx; S.fy += fy; S.fz += fz;
    S.tx += ry * fz - rz * fy; S.ty += rz * fx - rx * fz; S.tz += rx * fy - ry * fx;
  }

  /*
   * Roues et patin de queue. Vertical : ressort et amortisseur. Au sol : la gomme est une petite brosse élastique (enfoncements
   * bl en travers, bt en long). En roulant, elle donne une force proportionnelle à l’angle de dérive ; à l’arrêt elle devient un
   * vrai frottement statique : l’avion ne glisse pas d’un millimètre, même sur une piste en pente.
   */
  function roues(a, m, P, K, I, ox, oy, oz, h) {
    var i, n = K.contacts.length, sorti = a.train > 0.97, assiste = I.assiste, E = a.effets || null, frein = E ? max(I.c.freins, E.freinAuto) * E.freins : I.c.freins;
    S.contact = 0; S.avant = 0;
    for (i = 0; i < n; i++) {
      var c = K.contacts[i], roue = i < K.nRoues, e = 0, rx = 0, ry = 0, rz = 0, so = null, touche = false;
      var jb = c.x < 0 ? 1 : c.x > 0 ? 2 : 0;
      if (!roue || (sorti && (!E || E.train.jambes[jb] > 0.97))) {
        rx = S.r00 * c.x + S.r01 * c.y + S.r02 * c.z; ry = S.r10 * c.x + S.r11 * c.y + S.r12 * c.z; rz = S.r20 * c.x + S.r21 * c.y + S.r22 * c.z;
        so = m.sol ? m.sol(a.x + rx, a.z + rz) : SOL_PLAT;
        e = (so.y - a.y - ry) * so.ny;
        if (roue) { var ro = a.roues[i]; ro.x = a.x + rx; ro.y = a.y + ry + max(0, e); ro.z = a.z + rz; }
        if (e > 0 && so.type === 'mer') { if (!P.coque) { S.noyade = true; I.yEau = so.y; } e = 0; }
      }
      if (e > 0) {
        touche = true;
        var nx = so.nx, ny = so.ny, nz = so.nz, mat = typeSol(m, so), ts = so.type, idp = so.piste;
        var vx = a.v.x + oy * rz - oz * ry, vy = a.v.y + oz * rx - ox * rz, vz = a.v.z + ox * ry - oy * rx;
        var vn = vx * nx + vy * ny + vz * nz;
        if (!I.tch[i]) {
          var choc = -vn;
          if (roue && c.dirige <= 0 && choc > I.choc) I.choc = choc;
          if (choc > P.touche * (assiste ? 1.3 : 1) * c.tient && !(I.incassable && choc < 14 && ny > 0.98)) {
            casser(a, choc > 1.65 * P.touche ? 'L’avion a percuté le sol' : c.dirige > 0 ? 'Le train avant a cédé : posé sur le nez' : 'Atterrissage trop dur : le train a cédé', choc, P.touche * (assiste ? 1.3 : 1) * c.tient);
            return;
          }
          if (ts === 'foret' && S.vSol > 14) { casser(a, 'L’avion a fini dans les arbres'); return; }
        }
        var N = c.k * e;
        if (e > c.course) N *= 1 + 4 * (e / c.course - 1);
        N -= c.c * vn * min(1, e * c.k / c.n0);
        if (N < 0) N = 0;
        /* direction de roulement, dans le plan du sol */
        var dir = c.dirige ? c.dirige * I.roue * P.braquage * RAD / (1 + S.vSol * S.vSol / K.vRoue2) : 0, cd = cos(dir), sd = sin(dir);
        var tx = -S.r02 * cd + S.r00 * sd, ty = -S.r12 * cd + S.r10 * sd, tz = -S.r22 * cd + S.r20 * sd;
        var pr = tx * nx + ty * ny + tz * nz; tx -= pr * nx; ty -= pr * ny; tz -= pr * nz;
        pr = 1 / (sqrt(tx * tx + ty * ty + tz * tz) || 1); tx *= pr; ty *= pr; tz *= pr;
        var sx = ty * nz - tz * ny, sy = tz * nx - tx * nz, sz = tx * ny - ty * nx;
        var vt = vx * tx + vy * ty + vz * tz, vs = vx * sx + vy * sy + vz * sz;
        var adh = mat.adhere * N * (c.patin ? 0.6 : 1), mou = 1 / (1 + 0.5 * abs(vt));
        /* en travers */
        I.bl[i] = (I.bl[i] + vs * h) / (1 + abs(vt) * h / 0.4);
        var fs = -(c.kt * I.bl[i] + c.ct * vs * mou);
        /* en long : roulement et freins, bornés par l’adhérence */
        var fm = min(adh, N * (c.patin ? 0.35 : mat.roule * (mat === SOLS.piste || S.vSol > 3 ? 1 : 0.8) + (E && roue ? E.train.roule[jb] : 0)) + c.frein * frein * (E ? E.train.freins[jb] : 1) * P.freinage * mat.frein * K.partFrein * N);
        I.bt[i] = borne(I.bt[i] + vt * h, -fm / c.kt, fm / c.kt);
        var ft = borne(-(c.kt * I.bt[i] + c.ct * vt), -fm, fm);
        /* cercle d’adhérence : ce que prend le freinage manque au guidage */
        var libre = sqrt(max(0, adh * adh - 0.7 * ft * ft));
        if (abs(fs) > libre) { fs = fs > 0 ? libre : -libre; I.bl[i] = borne(I.bl[i], -libre / c.kt, libre / c.kt); }
        pousse(N * nx + ft * tx + fs * sx, N * ny + ft * ty + fs * sy, N * nz + ft * tz + fs * sz, rx, ry, rz);
        if (roue) { if (c.dirige === 0) { S.contact++; I.piste = idp; I.typeSol = ts; I.revetement = mat.nom; } else S.avant = 1; }
        if (ts === 'foret' && S.vSol > 14) { casser(a, 'L’avion a fini dans les arbres'); return; }
      } else { I.bl[i] = 0; I.bt[i] = 0; }
      I.tch[i] = touche ? 1 : 0;
      if (roue) { a.roues[i].contact = touche; a.roues[i].tasse = touche ? e : 0; }
    }
  }

  /* cellule : saumons, nez, ventre, hélice. Au contact, l’avion casse ; à très basse vitesse il se contente de s’appuyer. Une aile, un réacteur ou la queue
     qui frôlent la piste au toucher y laissent de la peinture, pas l’avion (RACLE) : il faut insister, ou taper, pour casser. */
  var CAUSES = {
    aile: 'Une aile a touché le sol', nez: 'Le nez a heurté le sol', queue: 'La queue a heurté le sol', ventre: 'Posé sur le ventre, train rentré',
    helice: 'L’hélice a touché le sol', nacelle: 'Un réacteur a touché le sol'
  };
  var RACLE = { aile: 3, nacelle: 3.4, queue: 3 };         /* m/s : ce que chacun encaisse sans casser */
  function cellule(a, m, P, K, I, ox, oy, oz, h) {
    var i, n = K.durs.length, exact = I.tour++ % n, plat, racle = false;
    for (i = 0; i < n; i++) {
      var d = K.durs[i];
      var rx = S.r00 * d[0] + S.r01 * d[1] + S.r02 * d[2], ry = S.r10 * d[0] + S.r11 * d[1] + S.r12 * d[2], rz = S.r20 * d[0] + S.r21 * d[1] + S.r22 * d[2];
      /* d’abord le plan du sol sous l’avion ; le relief exact quand ça sent le roussi (et à tour de rôle) */
      var e = S.ySol - (S.nx * rx + S.nz2 * rz) / S.ny - a.y - ry;
      if (e < -0.4 && i !== exact) continue;
      var so = m.sol ? m.sol(a.x + rx, a.z + rz) : SOL_PLAT;
      e = so.y - a.y - ry;
      if (e <= 0) continue;
      if (so.type === 'mer') {
        if (P.coque) { if (d[3] === 'aile' && S.vSol > 15) { casser(a, 'Une aile a touché l’eau'); return; } continue; }
        S.noyade = true; I.yEau = so.y; continue;
      }
      var vx = a.v.x + oy * rz - oz * ry, vy = a.v.y + oz * rx - ox * rz, vz = a.v.z + ox * ry - oy * rx;
      var vn = -(vx * so.nx + vy * so.ny + vz * so.nz);
      plat = so.ny > 0.98 && so.type !== 'foret';
      if (d[3] === 'helice' && S.avant && (e -= 0.12) <= 0) continue;                              /* roulette écrasée à fond : les pales passent au ras */
      var solide = I.incassable && plat && vn < 14 && (S.contact || a.train > 0.97 && S.r11 > 0.94);
      if (!solide && (vn > 7 || (S.V > 25 && (d[3] === 'nez') && !S.contact))) { casser(a, so.ny > 0.96 ? 'L’avion a percuté le sol' : 'L’avion a percuté le relief'); return; }
      if (d[3] === 'ventre' && P.coque && !so.piste && S.vSol < 6) { /* la coque s’échoue doucement */ }
      else if (a.effets && min(a.effets.train.jambes[0], a.effets.train.jambes[1], a.effets.train.jambes[2]) < 0.5 && so.ny > 0.98 && a.v.y > -3.2 && vn < 8 && so.type !== 'foret') a.frotte = true;
      else if (plat && vn < RACLE[d[3]] && I.tRacle < 1.5) { racle = true; if (!I.racle) evenement(a, { t: 'racle', ou: d[3] }); I.racle = 0.6; }
      else if (!solide && (S.vSol > 7 || vn > 2.5)) { casser(a, P.trainRentrant && a.train < 0.97 && d[3] !== 'aile' ? CAUSES.ventre : d[3] === 'ventre' ? 'Atterrissage trop dur : le train a cédé' : CAUSES[d[3]]); return; }
      var kp = a.masse * G / 0.10, N = max(0, kp * min(e, 0.6) + 0.5 * sqrt(kp * a.masse) * vn), vh = sqrt(vx * vx + vz * vz) + 0.3;
      var mu = a.frotte || racle || I.incassable ? 0.2 : 0.5;                                                         /* la tôle glisse sur le bitume */
      pousse(-mu * N * vx / vh, N, -mu * N * vz / vh, rx, ry, rz);
    }
    I.racle = max(0, I.racle - h); I.tRacle = racle ? I.tRacle + h : max(0, I.tRacle - h);
  }

  /*
   * Coque et ballonnets du Pélican. À basse vitesse l’avion flotte (Archimède), puis il déjauge : une lame d’eau de quelques
   * centimètres suffit à le porter (effet hydroplane). Entre les deux, la « bosse » de traînée à franchir plein gaz.
   */
  function flotter(a, m, P, K, I, ox, oy, oz, h) {
    var pts = P.coque.points, n = pts.length, i, lh = sqrt(S.r02 * S.r02 + S.r22 * S.r22) || 1, tx = -S.r02 / lh, tz = -S.r22 / lh;
    var mouille = 0;
    S.flotte = false; S.ecopeOk = false;
    for (i = 0; i < n; i++) {
      var p = pts[i], flotteur = i >= n - 2;
      var rx = S.r00 * p[0] + S.r01 * p[1] + S.r02 * p[2], ry = S.r10 * p[0] + S.r11 * p[1] + S.r12 * p[2], rz = S.r20 * p[0] + S.r21 * p[1] + S.r22 * p[2];
      var niv = m.niveauEau ? m.niveauEau(a.x + rx, a.z + rz, I.t) : S.ySol, d = niv - a.y - ry;
      if (d <= 0) { I.che[i] = 0; continue; }
      var vx = a.v.x + oy * rz - oz * ry, vy = a.v.y + oz * rx - ox * rz, vz = a.v.z + ox * ry - oy * rx;
      var ut = vx * tx + vz * tz, us = -vx * tz + vz * tx, A = p[3], au = abs(ut);
      if (!flotteur) { mouille++; if (i === 2) S.ecopeOk = d > 0.03; }
      if (!I.che[i]) {
        I.che[i] = 1;
        if (!flotteur && -vy > I.choc) I.choc = -vy;
        if (-vy > P.coque.touche * (I.assiste ? 1.3 : 1) * (flotteur ? 1.6 : 1)) { casser(a, 'Amerrissage trop dur'); return; }
      }
      if (i === 0 && au > 22 && d > 0.55 && S.theta < -0.02) { casser(a, 'Le nez a plongé dans l’eau'); return; }
      if (flotteur && au > 20 && d > 1.15) { casser(a, 'Un ballonnet d’aile a accroché l’eau'); return; }
      var dd = min(d, 1.7), arch = EAU * G * A * dd, amo = 0.22 * EAU * G * A * min(1, d / 0.3);
      var fy = arch - amo * vy, fx = 0;
      if (ut > 2) {
        var ang = borne(S.theta + p[5] * RAD - vy / ut, 0, 0.4), pl = p[4] * min(d, 0.7) * ut * ut * ang;
        fy += pl; fx -= pl * ang * 0.9;
      }
      var x = ut / P.coque.vBosse; x *= x;
      fx -= (ut > 0 ? 1 : -1) * (P.coque.bosse * arch * 2 * x / (1 + x * x) + 0.5 * EAU * P.coque.frottement * A * min(1, d / 0.4) * ut * ut);
      fx -= ut * A * 40 * min(1, d);                                        /* traînée visqueuse à très basse vitesse */
      var fs = -P.coque.derive * 0.5 * EAU * A * min(d, 1) * (0.8 * us + 0.5 * us * abs(us));
      if (fy < 0) fy = 0;
      pousse(fx * tx - fs * tz, fy, fx * tz + fs * tx, rx, ry, rz);
    }
    if (mouille) {
      S.flotte = true;
      /* gouvernail d’eau et poussée différentielle : utile surtout à basse vitesse */
      S.ty -= I.roue * (34000 + 900 * min(400, S.vSol * S.vSol));
      /* train sorti dans l’eau : gros frein */
      if (a.train > 0.3) pousse(-a.v.x * 1600, 0, -a.v.z * 1600, 0, -1.5, 0);
    }
  }

  /* écopage et largage */
  function eau(a, P, K, I, h) {
    var c = I.c, av = a.eau;
    a.ecope = false;
    if (c.largage && a.eau > 0) {
      a.eau = max(0, a.eau - P.largage * h * (0.35 + 0.65 * min(1, a.eau / 1500)));
      if (!I.largue) { I.largue = true; evenement(a, { t: 'largue', eau: av }); }
      a.debitEau = (av - a.eau) / h;
      if (a.eau < 1) { a.eau = 0; evenement(a, { t: 'vide' }); }
      return;
    }
    I.largue = false; a.debitEau = 0;
    var ec = P.vitesses.ecope, veut = c.ecope === null ? (c.gaz > 0.3 && I.tEau > 0.8) : c.ecope;
    if (!veut || !S.flotte || !S.ecopeOk || a.eau >= P.eauMax || S.vSol < ec[0] || S.vSol > ec[1]) {
      if (I.ecopait && (I.tEco += h) > 1.5) I.ecopait = false;                 /* sauter d’une vague à l’autre ne recommence pas l’écopage */
      return;
    }
    I.tEco = 0;
    var q = P.ecopage * S.vSol / 41;
    a.eau = min(P.eauMax, a.eau + q * h); a.ecope = true;
    /* l’eau embarquée était immobile : la mettre en vitesse freine l’avion */
    pousse(-q * a.v.x, 0, -q * a.v.z, 0, -1.2, 0);
    if (!I.ecopait) { I.ecopait = true; evenement(a, { t: 'ecope' }); }
    if (a.eau >= P.eauMax) evenement(a, { t: 'plein' });
  }

  /* après l’accident : l’avion glisse, s’arrête, et ne bouge plus. Aucun effet violent. */
  function epave(a, P, K, I, m, h) {
    I.tCasse += h;
    matrice(a.q);
    var so = m.sol ? m.sol(a.x, a.z) : SOL_PLAT, mer = so.type === 'mer', k, bas = mer ? 0.35 : -P.forme.ventre * 0.92;
    if (a.train > 0.97 && /^(Une aile|Le nez|L’hélice|La queue)/.test(a.casse)) bas = K.hRepos * 0.92;
    var ys = so.y + bas, nx = so.nx, ny = so.ny, nz = so.nz;
    if (a.y > ys + 0.05) {
      k = min(1, h * 0.10);
      a.v.y -= G * h; a.v.x -= a.v.x * k; a.v.z -= a.v.z * k; a.v.y -= a.v.y * h * 0.12;
      a.w.x -= (a.w.x + 0.15 * (S.r12 < 0.5 ? 1 : 0)) * min(1, h * 0.8); a.w.y -= a.w.y * min(1, h * 0.6); a.w.z -= a.w.z * min(1, h * 0.6);
    } else {
      var v = sqrt(a.v.x * a.v.x + a.v.z * a.v.z), dv = h * ((mer ? 5 : 6) + v * (mer ? 0.9 : 0.5));
      k = v > dv ? 1 - dv / v : 0;
      a.v.x *= k; a.v.z *= k;
      a.v.y = mer ? -0.02 : -(a.v.x * nx + a.v.z * nz) / ny;
      if (!mer || a.y < ys) a.y = a.y < ys - 0.6 ? ys - 0.6 : a.y + (ys - a.y) * min(1, h * 8);
      if (v < 0.05 && !mer) { a.v.x = a.v.y = a.v.z = 0; }
      /* la cellule se couche sur la pente du terrain */
      var roul = atan2(-S.r10, S.r11), tan = asin(borne(-S.r12, -1, 1)), cp = atan2(-S.r02, S.r22);
      var fxh = sin(cp), fzh = -cos(cp), pt = Math.atan(-(nx * fxh + nz * fzh) / ny), pl = Math.atan((nx * -fzh + nz * fxh) / ny);
      if (abs(roul) > 1.6) pl += roul > 0 ? PI : -PI;
      a.w.x += (borne((pt - tan) * 3, -2, 2) - a.w.x) * min(1, h * 6);
      a.w.z += (borne(-(pl + 0.05 * I.asym - roul) * 3, -2, 2) - a.w.z) * min(1, h * 6);
      a.w.y -= a.w.y * min(1, h * 3);
    }
    a.x += a.v.x * h; a.y += a.v.y * h; a.z += a.v.z * h;
    tourner(a, h);
    for (k = 0; k < 4; k++) { I.u[k] = 0; I.n[k] *= max(0, 1 - 2.5 * h); I.t1[k] = 0; }
    S.regime = I.n[0]; S.tours = S.regime * P.moteur.tours; S.charge = 0;
    S.ySol = so.y; S.mer = mer; S.h = max(0, a.y - so.y - K.hRepos); S.nzTot = 1; S.lat = 0;
    S.V = S.vSol = sqrt(a.v.x * a.v.x + a.v.y * a.v.y + a.v.z * a.v.z); S.vi = S.V; S.alpha = S.beta = 0; S.X = 1; S.ax = 0;
    S.contact = 0; S.flotte = mer && a.y < so.y + 1;
  }

  /* ================================================================== le petit pas */

  function matrice(q) {
    var x = q.x, y = q.y, z = q.z, w = q.w;
    S.r00 = 1 - 2 * (y * y + z * z); S.r01 = 2 * (x * y - z * w); S.r02 = 2 * (x * z + y * w);
    S.r10 = 2 * (x * y + z * w); S.r11 = 1 - 2 * (x * x + z * z); S.r12 = 2 * (y * z - x * w);
    S.r20 = 2 * (x * z - y * w); S.r21 = 2 * (y * z + x * w); S.r22 = 1 - 2 * (x * x + y * y);
  }
  /* q ← q ⊗ exp(ω h / 2), ω dans le repère de l’avion */
  function tourner(a, h) {
    var w = a.w, q = a.q, n = sqrt(w.x * w.x + w.y * w.y + w.z * w.z), t = 0.5 * n * h, k = n > 1e-9 ? sin(t) / n : 0.5 * h, c = cos(t);
    var bx = w.x * k, by = w.y * k, bz = w.z * k, x = q.x, y = q.y, z = q.z, s = q.w;
    q.x = s * bx + x * c + y * bz - z * by;
    q.y = s * by - x * bz + y * c + z * bx;
    q.z = s * bz + x * by - y * bx + z * c;
    q.w = s * c - x * bx - y * by - z * bz;
    n = 1 / (sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) || 1);
    q.x *= n; q.y *= n; q.z *= n; q.w *= n;
  }

  function sousPas(a, m, h) {
    var I = a._, P = I.P, K = P._, po = P.portance, tr = P.trainee, i;
    I.t += h;
    if (a.casse) { epave(a, P, K, I, m, h); return; }
    var c = I.c;

    /* --- mouvements lents : volets, train, aérofreins, inverseurs --- */
    /* en assisté, les volets ne rentrent qu’au rythme où la vitesse le permet : rentrés trop tôt après le décollage, l’avion s’enfoncerait
       (au sol, ils obéissent ; et le seuil ne dépasse jamais la vitesse limite volets sortis : un gros-porteur plein y resterait coincé) */
    var E = a.effets || null, vc = E ? (E.volets.fige ? a.volets : min(c.volets, max(E.volets.max, min(a.volets, c.volets)))) : c.volets;
    if (P.crans.length < 2) a.volets = 0;
    else if (!(I.assiste && !a.auSol && !a.flotte && vc < a.volets && S.vi < min(1.32 - 0.13 * a.volets, max(1.16, 0.995 * P.vitesses.vfe / S.vs)) * S.vs * sqrt(borne(I.nC, 1, 2)))) a.volets = vers(a.volets, vc, h / P.tempsVolets * (E ? E.volets.vitesse : 1));
    if (P.trainRentrant) { if (E && E.train.secours) a.train = vers(a.train, 1, h / (1.5 * P.tempsTrain)); else if (E && E.train.bloque) { /* il reste où il est */ } else if (!(a.auSol && !c.train)) a.train = vers(a.train, c.train ? 1 : 0, h / P.tempsTrain); } else a.train = 1;
    var af = tr.aerofreins ? c.aerofreins : 0;
    if (P.spoilersAuto && (I.solF > 0.6) && c.gaz < 0.08 && S.vSol > 12) af = 1;
    if (E) af *= E.aerofreins;
    a.aerofreins = vers(a.aerofreins, af, h / (I.solF > 0.6 ? 0.5 : 1.2));
    var peutInv = P.moteur.inverseur && c.inverse && (I.solF > 0.6 || a.flotte);
    if (peutInv) I.inv = vers(I.inv, 1, h / 1.2);
    else if (P.moteur.genre === 'jet' ? I.n[0] < 0.32 : I.u[0] < 0.15) I.inv = vers(I.inv, 0, h / 1.2);     /* on ne les referme qu’au ralenti */
    a.masse = I.base + a.carburant + a.eau + a.fret + (E ? E.masse : 0);
    var ma = a.masse, fi = 0.75 + 0.25 * ma / P.masse, vol = a.volets;
    var It = P.inertie.tangage * fi, Il = P.inertie.lacet * fi, Ir = P.inertie.roulis * fi;

    /* --- attitude --- */
    matrice(a.q);
    S.theta = asin(borne(-S.r12, -1, 1)); S.phi = atan2(-S.r10, S.r11); S.cap = atan2(-S.r02, S.r22);
    S.vSol = sqrt(a.v.x * a.v.x + a.v.z * a.v.z);

    /* --- sol sous l’avion --- */
    var so = I.pres ? (m.sol ? m.sol(a.x, a.z) : SOL_PLAT) : null;
    if (so) { S.ySol = so.y; S.nx = so.nx; S.ny = so.ny; S.nz2 = so.nz; S.mer = so.type === 'mer'; }
    S.h = a.y - S.ySol - (S.mer && P.coque ? K.hEau : K.hRepos);

    /* --- air : vent aux deux bouts d’aile (moyenne et gradient, qui fait rouler l’avion dans les remous) --- */
    var wx = 0, wy = 0, wz = 0, pg = 0;
    if (m.vent) {
      var d = 0.3 * K.b, ve = m.vent(a.x - S.r00 * d, a.y - S.r10 * d, a.z - S.r20 * d, I.t, W1) || W1;
      var x1 = ve.x, y1 = ve.y, z1 = ve.z;
      ve = m.vent(a.x + S.r00 * d, a.y + S.r10 * d, a.z + S.r20 * d, I.t, W2) || W2;
      wx = 0.5 * (x1 + ve.x); wy = 0.5 * (y1 + ve.y); wz = 0.5 * (z1 + ve.z);
      pg = borne(((ve.x - x1) * S.r01 + (ve.y - y1) * S.r11 + (ve.z - z1) * S.r21) / (2 * d), -0.5, 0.5);
      if (wx - wx !== 0 || wy - wy !== 0 || wz - wz !== 0) { wx = wy = wz = pg = 0; }
    }
    if (I.neuf) { if (!a.auSol && !a.flotte) { a.v.x += wx; a.v.y += wy; a.v.z += wz; } I.neuf = false; }
    var ax = a.v.x - wx, ay = a.v.y - wy, az = a.v.z - wz;
    var u = -(S.r02 * ax + S.r12 * ay + S.r22 * az), v = S.r00 * ax + S.r10 * ay + S.r20 * az, w = -(S.r01 * ax + S.r11 * ay + S.r21 * az);
    var V = sqrt(u * u + v * v + w * w), rho = densite(a.y), p = -a.w.z, q = a.w.x, r = -a.w.y;
    S.V = V; S.rho = rho; S.sig = rho / RHO0; S.vi = V * sqrt(S.sig);
    S.alpha = V > 0.5 ? atan2(w, u) : 0; S.beta = V > 0.5 ? asin(borne(v / V, -1, 1)) : 0;
    S.p = p; S.qq = q; S.r = r;
    S.gamma = asin(borne(a.v.y / max(V, 5), -1, 1));

    moteurs(a, P, K, I, u, rho, h);

    /* --- voilure, tranche par tranche --- */
    var qs = 0.5 * rho * K.S, FX = 0, FY = 0, FZ = 0, L0 = 0, M0 = 0, N0 = 0, Lda = 0, Nda = 0, da = I.da, xm = 0;
    var haut = table5(K.haut, vol), hs = max(0, S.h + K.hRepos + P.forme.saumon[0]) / K.b, f16 = 256 * hs * hs, induite = tr.induite * f16 / (1 + f16);
    var colSol = 1 + 0.10 * exp(-6 * hs), att0 = po.cl0 + po.volets * vol - 0.30 * a.aerofreins * (I.solF > 0.5 ? 2.4 : 1), tauX = 5 * K.c / max(V, 12);
    for (i = 0; i < 4; i++) {
      var y = K.y[i], ui = u - r * y + (BOUT[i] ? 0 : P.souffle.aile * S.ws), wi = w + (p + pg) * y, vi2 = ui * ui + wi * wi;
      var al = atan2(wi, ui), sa = sin(al), ca = cos(al), xi = I.X[i];
      var seuil = haut - 0.035 * (1 - xi) + (BOUT[i] ? po.vrillage * RAD + COTE[i] * da * 0.02 : 0) + COTE[i] * I.asym;
      xi += (colle(al, seuil, K.bas - (BOUT[i] ? 0 : 0.01), K.w) - xi) * min(1, h / tauX);
      I.X[i] = xi; xm += 0.25 * xi;
      var att = (att0 + po.pente * al - (E ? COTE[i] * E.volets.asymetrie * 0.5 * po.volets : 0)) * colSol * (E ? E.portance : 1), cl = xi * att + (1 - xi) * 1.05 * 2 * sa * ca, cd = xi * induite * att * att + (1 - xi) * 1.7 * sa * sa;
      var qi = 0.25 * qs * vi2, fz = -(cl * ca + cd * sa) * qi, fx = (cl * sa - cd * ca) * qi;
      FZ += fz; FX += fx; L0 += y * fz; N0 -= y * fx;
      if (BOUT[i]) Lda += abs(y) * K.clDa * (0.25 + 0.75 * xi) * ca * qi;
    }
    S.X = xm;

    /* --- fuselage, empennages, configuration --- */
    var q0 = qs * V * V, sb = V > 0.5 ? v / V : 0, ue = u + P.souffle.empennage * S.ws, qe = qs * ue * abs(ue), Vt = max(V, abs(ue));
    var cx = tr.cx0 + tr.volets * vol * sqrt(vol) + tr.train * (P.trainRentrant ? a.train : 1) + tr.aerofreins * a.aerofreins + tr.derapage * sb * sb + (E ? 2 * tr.cx0 * E.trainee : 0) + (tr.onde ? trainOnde(P, V / son(S.sig)) : 0);
    if (V > 0.1) { var kx = q0 * cx / V; FX -= kx * u; FY -= kx * v; FZ -= kx * w; }
    FY += q0 * P.lateral.derapage * sb;
    var sal = sin(S.alpha), cal = cos(S.alpha), g0 = P.tangage;
    M0 += K.c * (q0 * (K.cm0 * cal + g0.stabilite * sal + g0.volets * vol + g0.train * a.train - g0.decrochage * (1 - xm) * (sal < 0 ? -1 : 1)
      - 0.02 * exp(-6 * hs)) + 0.25 * rho * K.S * Vt * K.c * (g0.amorti + (g0.amortiAile || 0) * xm) * q) - S.T * P.moteur.y;
    N0 += K.b * (q0 * P.lacet.stabilite * sb * (0.35 + 0.65 * xm) + 0.25 * rho * K.S * Vt * K.b * (P.lacet.amorti + (P.lacet.amortiAile || 0) * xm) * r) - S.Ty;
    L0 += K.b * q0 * sb * (P.roulis.diedre * (0.3 + 0.7 * xm) - 0.10 * (1 - xm));      /* décroché, le pied décide du côté où l’avion part */
    if (E) L0 += E.balourd * P.masse * G * 0.02 * K.b * S.r11;                          /* une aile plus lourde que l’autre */
    if (P.moteur.genre !== 'jet') {
      L0 += K.lTab * q0 * K.b - S.Q;
      N0 += K.nTab * q0 * K.b - (P.moteur.spirale + P.moteur.pfactor * 0.3 * max(0, S.alpha)) * max(0, S.T) * P.moteur.diametre;
    }
    Nda = -q0 * K.b * P.lacet.inverse * (0.4 + abs(S.nz) * 0.6) * (S.nz < 0 ? -1 : 1);
    var Mde = qe * K.c * g0.profondeur, Ndr = qe * K.b * P.lacet.direction * (0.55 + 0.45 * xm);

    /* --- grandeurs utiles aux lois de pilotage --- */
    S.L0 = L0 - Ndr * I.dr * 0.12; S.M0 = M0; S.N0 = N0 + Nda * I.da; S.Lda = Lda; S.Mde = Mde; S.Ndr = Ndr; S.q0 = q0;
    var pds = ma * G;
    S.nz = (qe * K.clDe * I.de - FZ) / pds; S.lat = FY / pds; S.nA = max(0.5, q0 * po.pente * max(0.15, xm) / pds);
    S.vs = sqrt(2 * pds / (RHO0 * K.S * table5(K.clMax, vol) * (E ? E.portance : 1)));
    if (V > 5) I.gpot += (((FX + S.T) * u + FY * v + FZ * w) / (V * pds) - I.gpot) * min(1, h / 0.35);

    /* --- contacts : sol, eau --- */
    S.fx = S.fy = S.fz = S.tx = S.ty = S.tz = 0; S.contact = 0; S.flotte = false; S.noyade = false; I.choc = 0;
    var ox = 0, oy = 0, oz = 0;
    if (I.pres && S.h < 0.6 * K.b + 4) {
      ox = S.r00 * a.w.x + S.r01 * a.w.y + S.r02 * a.w.z; oy = S.r10 * a.w.x + S.r11 * a.w.y + S.r12 * a.w.z; oz = S.r20 * a.w.x + S.r21 * a.w.y + S.r22 * a.w.z;
      roues(a, m, P, K, I, ox, oy, oz, h); if (a.casse) return;
      cellule(a, m, P, K, I, ox, oy, oz, h); if (a.casse) return;
      if (P.coque && S.mer) { flotter(a, m, P, K, I, ox, oy, oz, h); if (a.casse) return; }
      if (S.noyade && !I.flotteur && c.amerrir && -a.v.y <= 3.2 && abs(S.phi) < 6 * RAD && S.theta > 1 * RAD && S.theta < 15 * RAD && a.train < 0.1) { I.flotteur = true; I.choc = max(I.choc, -a.v.y); }
      if (S.noyade && I.flotteur) { porter(a, P, I, ma); S.noyade = false; S.flotte = true; } else if (I.flotteur && a.y < I.yEau + 6) S.flotte = true;
      if (S.noyade && c.amerrir && a.train >= 0.1 && -a.v.y <= 3.2 && abs(S.phi) < 6 * RAD && S.theta > 1 * RAD && S.theta < 15 * RAD) { casser(a, 'Le train sorti a accroché l’eau'); return; }          /* tout le reste était bon */
      if (S.noyade) { casser(a, S.vSol > 45 || a.v.y < -5 ? (I.yEau > 1 ? 'L’avion est tombé dans l’eau' : 'L’avion est tombé à la mer') : 'Cet avion ne flotte pas : il a fini dans l’eau'); return; }
    } else for (i = 0; i < K.nRoues; i++) { a.roues[i].contact = false; a.roues[i].tasse = 0; I.tch[i] = 0; }
    if (P.eauMax) eau(a, P, K, I, h);

    /* --- posé ou en l’air ? --- */
    var pose = S.contact > 0 || S.flotte;
    I.solF += ((pose ? 1 : 0) - I.solF) * min(1, h / 0.2);
    if (S.flotte) I.tEau += h; else I.tEau = 0;
    if (pose) {
      if (!a.auSol && !a.flotte) {
        evenement(a, { t: 'touche', vz: I.choc, piste: S.flotte ? null : I.piste, sol: S.flotte ? 'mer' : I.typeSol, eau: S.flotte, roulis: S.phi * DEG, vitesse: S.vi, tangage: S.theta * DEG });
        I.montee = false;
      }
      I.tAir = 0; I.tSol += h; a.auSol = !S.flotte; a.flotte = S.flotte;
    } else {
      I.tAir += h;
      if ((a.auSol || a.flotte) && I.tAir > 0.45 && (S.h > 0.6 || I.tAir > 1.2)) {          /* un petit rebond ne compte pas */
        evenement(a, { t: 'decolle', vitesse: S.vi, eau: a.flotte }); if (c.gaz > 0.5) I.montee = true;
        a.auSol = a.flotte = false; I.tSol = 0;
      }
    }

    /* moment de tangage exercé par le sol, lissé (pour les lois de pilotage) */
    I.mSol += ((S.r00 * S.tx + S.r10 * S.ty + S.r20 * S.tz) - I.mSol) * min(1, h / 0.07);
    I.nSol += (-(S.r01 * S.tx + S.r11 * S.ty + S.r21 * S.tz) - I.nSol) * min(1, h / 0.07);

    /* --- pilote ou commandes de vol, puis vérins --- */
    GO.roue = 0;
    if (I.assiste) loiAssistee(a, m, P, K, I, It, Il, Ir, h); else loiRealiste(a, m, P, K, I, It, Il, Ir, h);
    I.roue = GO.roue;
    var gv = E ? E.gouvernes : NEUTRE, ver = I.verin * (1 - 0.8 * gv.lenteur), tauV = 1 / ver * 0.25, kv = min(1, h / tauV), dm = ver * h;
    I.da += borne((borne(GO.da, -gv.roulis, gv.roulis) - I.da) * kv, -dm, dm);
    I.de += borne((borne(GO.de, -gv.tangage, gv.tangage) - I.de) * kv, -dm, dm);
    I.dr += borne((borne(GO.dr, -gv.lacet, gv.lacet) - I.dr) * kv, -dm, dm);

    /* --- sommes --- */
    FY += qe * P.lateral.direction * I.dr;
    FZ -= qe * K.clDe * I.de;
    var L = L0 + Lda * I.da - Ndr * I.dr * 0.12, M = M0 + Mde * I.de, N = N0 + Ndr * I.dr + Nda * I.da;
    var bx = FY, by = -FZ, bz = -(FX + S.T);
    var Fx = S.r00 * bx + S.r01 * by + S.r02 * bz + S.fx, Fy = S.r10 * bx + S.r11 * by + S.r12 * bz + S.fy, Fz = S.r20 * bx + S.r21 * by + S.r22 * bz + S.fz;
    var Mx = M + S.r00 * S.tx + S.r10 * S.ty + S.r20 * S.tz, My = -N + S.r01 * S.tx + S.r11 * S.ty + S.r21 * S.tz, Mz = -L + S.r02 * S.tx + S.r12 * S.ty + S.r22 * S.tz;

    /* --- ce que ressent le pilote (tout sauf la pesanteur), repère avion --- */
    S.ax = (S.r00 * Fx + S.r10 * Fy + S.r20 * Fz) / pds; S.nzTot = (S.r01 * Fx + S.r11 * Fy + S.r21 * Fz) / pds; S.az = (S.r02 * Fx + S.r12 * Fy + S.r22 * Fz) / pds;

    /* --- mouvement : vitesses d’abord, positions ensuite (schéma semi-implicite, stable) --- */
    var o = a.w, wx1 = o.x + h * (Mx - (Ir - Il) * o.y * o.z) / It, wy1 = o.y + h * (My - (It - Ir) * o.z * o.x) / Il, wz1 = o.z + h * (Mz - (Il - It) * o.x * o.y) / Ir;
    o.x = borne(wx1, -9, 9); o.y = borne(wy1, -9, 9); o.z = borne(wz1, -9, 9);
    var vx0 = a.v.x, vy0 = a.v.y, vz0 = a.v.z;
    a.v.x += h * Fx / ma; a.v.y += h * (Fy / ma - G); a.v.z += h * Fz / ma;
    a.x += 0.5 * h * (vx0 + a.v.x); a.y += 0.5 * h * (vy0 + a.v.y); a.z += 0.5 * h * (vz0 + a.v.z);
    tourner(a, h);

    /* --- limites de la cellule --- */
    var ex = S.vi / vitesseLimite(P, S.sig);
    I.tVne = ex > 1.06 ? I.tVne + h * (ex > 1.2 ? 4 : 1) : max(0, I.tVne - h);
    if (I.tVne > 5 && !I.assiste && !I.incassable) casser(a, 'Survitesse : la structure a lâché');      // en assisté, l’alarme suffit : on n’arrache pas les ailes d’un débutant
    if (!I.assiste && !pose) {
      I.tG = S.nzTot > P.charge.max * 1.5 || S.nzTot < P.charge.min * 1.5 ? I.tG + h : 0;
      if (I.tG > 0.15 && !I.incassable) casser(a, 'Trop de g : les ailes ont lâché');
    }
    if (S.X < 0.64 && V > 10 && !pose) { if (!I.decr) { I.decr = true; evenement(a, { t: 'decroche' }); } } else if (S.X > 0.85) I.decr = false;
  }

  /* la manette ne compte que si un moteur la suit : en vol plané, laissée haute, elle ne remet pas les gaz */
  function gazVrais(a, P, I) { if (!I.marche || !(a.carburant > 0)) return 0; for (var i = 0, n = P.moteur.x.length; i < n; i++) if (!I.panne[i] && (!a.effets || !a.effets.moteurs[i] || a.effets.moteurs[i].marche)) return I.c.gaz; return 0; }
  function moteurVivant(a) { var E = a.effets, i; if (!E) return true; for (i = 0; i < E.moteurs.length; i++) if (E.moteurs[i].marche) return true; return false; }

  /* la coque improvisée : l’eau porte le ventre, freine fort, redresse l’assiette et les ailes */
  function porter(a, P, I, ma) {
    var W = ma * G, d = borne((P.forme.ventre * -1 - (a.y - I.yEau) + 0.6) / 1.2, 0, 2.4), v = max(1, S.vSol);
    S.fy += W * d * 0.9 - ma * 1.6 * a.v.y;
    var f = W * min(0.34, 0.10 + v * 0.0035) * min(1, d * 2) * min(1, v / 3);
    S.fx -= f * a.v.x / v; S.fz -= f * a.v.z / v;
    var It = P.inertie.tangage, Il = P.inertie.lacet, Ir = P.inertie.roulis, mt = It * (0.9 * (0.05 - S.theta)) - It * 1.6 * a.w.x, mr = Ir * (1.4 * S.phi) - Ir * 1.8 * a.w.z, ml = -Il * 1.2 * a.w.y;
    S.tx += S.r00 * mt + S.r02 * mr; S.ty += S.r10 * mt + S.r12 * mr + ml; S.tz += S.r20 * mt + S.r22 * mr;
  }

  /* ================================================================== lois de pilotage */

  /*
   * « Assisté » : le manche demande une inclinaison et une pente, les commandes de vol s’en chargent. Trois boucles emboîtées
   * (trajectoire → incidence → vitesse de rotation), puis calcul direct du braquage nécessaire puisque l’on connaît les moments
   * que subit l’avion. Résultat : la même douceur à toutes les vitesses, sans dépassement.
   *
   * Les protections raisonnent en énergie : gpot est la pente que l’avion peut tenir à vitesse constante. On ne monte jamais
   * plus que ce qui ramènerait la vitesse au plancher, on ne descend jamais plus que ce qui la porterait au plafond.
   */
  /*
   * Figures préparées par l’élève et tenues par l’aide (c.figure) — I.tenue :
   *   1 vol dos : le manche a fait passer l’avion sur le dos, il y reste, manche lâché ;
   *   2 vol tranche : manche tenu d’un côté, l’aile vient à la verticale et n’en bouge plus ;
   *   3 montée verticale (manche tiré à fond), 4 pivot sur l’aile du côté où l’on pousse le manche, 5 plongée.
   */
  function figureTenue(I, c, rol, tg, h) {
    var f = c.figure, t = I.tenue, nez = -S.r12, haut = S.h;
    I.tTenue += h;
    if (t && f !== (t === 1 ? 'dos' : t === 2 ? 'vol-tranche' : 'renversement')) t = I.tenue = 0;
    if (!f) return;
    if (haut < 60 && t < 4) { I.tenue = 0; return; }
    if (f === 'dos') {
      if (t !== 1 && I.figR && abs(S.phi) > 2.45 && abs(nez) < 0.7) { t = 1; I.tTenue = 0; I.figR = false; }
      else if (t === 1 && I.tTenue > 1.2 && abs(rol) > 0.8) t = 0;
    } else if (f === 'vol-tranche') {
      if (abs(rol) > 0.3) { if (t !== 2) { t = 2; I.tTenue = 0; } I.coteR = rol > 0 ? 1 : -1; I.figR = false; } else t = 0;
    } else if (f === 'renversement') {
      if (t < 3 && I.figP && tg > 0 && nez > 0.85 && S.r11 > -0.35) { t = 3; I.tTenue = 0; }
      if (t === 3) {
        I.figP = false;
        if ((abs(rol) > 0.4 && I.tTenue > 0.35) || S.vi < 0.62 * S.vs) { t = 4; I.tTenue = 0; if (abs(rol) > 0.1) I.coteR = rol > 0 ? 1 : -1; }
        else if (tg < -0.3) t = 0;
      } else if (t === 4 && (nez < -0.985 || I.tTenue > 7)) { t = 5; I.tTenue = 0; }
      else if (t === 5 && (S.vi > 1.35 * S.vs || I.tTenue > 4)) t = 0;
      if (t >= 3) I.figR = I.figP = false;
    }
    I.tenue = t;
  }

  function loiAssistee(a, m, P, K, I, It, Il, Ir, h) {
    var c = I.c, A = P.assiste, V = max(S.V, 6), gV = G / V, sig = sqrt(S.sig), pose = I.solF, solide = a.auSol || a.flotte;
    var haut = max(0, S.h), vsV = S.vs / sig, rol = c.roulis, tg = c.tangage, neutreR = abs(rol) < 0.05, neutreT = abs(tg) < 0.05;
    var cphi = cos(S.phi), F = A.figure, ax = I.axe, pC, i;

    /* pente du sol dans le sens du vol, en m/s de montée : l’arrondi suit une piste inclinée */
    var pSol = haut < 60 ? I.penteSol : 0;
    var prepare = (a.train > 0.5 || ((P.coque || c.amerrir) && S.mer)) && !I.montee;                     /* configuration d’atterrissage */

    /* ---------- roulis ---------- */
    var phiV = Math.acos(1 / max(1.03, pow(S.vi / (1.12 * S.vs), 2))), phiMax = min(A.inclinaison * RAD, max(phiV, 10 * RAD));
    phiMax = min(phiMax, (5 + haut * 46 / K.b) * RAD);                                    /* jamais une aile dans l’herbe */
    var phiT = rol * phiMax;
    if (!neutreR || abs(c.lacet) > 0.1 || abs(S.phi) > 0.25 || I.figP) I.capVol = null;
    if (neutreR) {
      /* manche lâché : ailes à plat, et l’avion garde le cap où il se trouve ; devant une piste, il glisse vers l’axe */
      if (I.capVol === null && abs(S.phi) < 0.05 && abs(S.p) < 0.05) I.capVol = S.cap;
      phiT = ax.actif ? borne(ax.phi, -phiMax, phiMax) : I.capVol !== null ? borne(V / G * 0.35 * angleRad(I.capVol - S.cap), -0.07, 0.07) : 0;
      if (ax.actif) I.capVol = null;
    }
    /* la consigne d’inclinaison a du poids : elle prend son élan, tient la vitesse de roulis de l’avion, puis ralentit avant d’arriver.
       Seul l’ordre du pilote est ainsi freiné ; contre une rafale, l’avion garde toute sa vivacité. */
    var bas = haut < 0.3 * K.b ? 1.5 : 1, fort = F ? 1 + 1.2 * lisse(1.0, 1.6, abs(S.phi)) : 1, taux = A.tauxRoulis * fort * RAD;
    if (I.figR || I.figP || I.tenue || I.dos || I.cabre) { I.phiC = S.phi; I.vPhi = borne(S.p, -taux, taux); }
    else {
      var elan = A.elanRoulis * fort * bas * RAD, freine = 0.6 * elan, reste0 = angleRad(phiT - I.phiC), c0 = freine / (A.kPhi * 1.4);
      var vR = min(taux, sqrt(2 * freine * abs(reste0) + c0 * c0) - c0);
      I.vPhi = vers(I.vPhi, reste0 < 0 ? -vR : vR, h * elan);
      I.phiC = S.phi + borne(angleRad(I.phiC + h * I.vPhi - S.phi), -0.35, 0.35);
    }
    I.dos = !!F && !I.montee && abs(S.phi) > 1.75 && tg < -0.12 && abs(rol) < 0.35 && haut > 25;                 /* vol dos : on pousse, il reste sur le dos */
    pC = borne((I.dos ? 0 : I.vPhi) + A.kPhi * bas * angleRad((I.dos ? (S.phi > 0 ? PI : -PI) : I.phiC) - S.phi), -1.7 * taux, 1.7 * taux);
    pC *= borne(sqrt(S.r10 * S.r10 + S.r11 * S.r11) / 0.35, 0, 1);                       /* à la verticale, l’inclinaison ne veut rien dire */
    if (F) {
      /* figures : manche à fond, il commande des vitesses de rotation */
      var permis = c.figures && haut > (S.vi < 1.6 * S.vs ? 80 : 12);                  /* bas et lent, en finale : pas de figure, l’enfant qui tire à fond veut remonter */
      if (abs(rol) > 0.88 && permis) I.figR = true; else if (abs(rol) < 0.6) I.figR = false;
      if (abs(tg) > 0.88 && permis) I.figP = true; else if (abs(tg) < 0.55) I.figP = false;
      if (I.figR) { I.vF = vers(I.vF, rol * F.roulis * RAD * min(1, S.vi / (1.6 * S.vs)), h * F.elan * RAD); pC = I.vF; } else I.vF = S.p;
      if (!I.figR && I.figP && neutreR) pC = borne(2.5 * S.r10 * (S.r11 >= 0 ? 1 : -1), -1.2, 1.2) * lisse(0.12, 0.45, abs(S.r11));  /* ailes dans le plan de la boucle */
      figureTenue(I, c, rol, tg, h);
      if (I.tenue === 1) pC = borne(A.kPhi * angleRad((S.phi > 0 ? PI : -PI) - S.phi), -F.roulis * RAD, F.roulis * RAD);
      else if (I.tenue === 2) pC = borne(A.kPhi * 1.6 * angleRad(I.coteR * PI / 2 - S.phi), -F.roulis * RAD, F.roulis * RAD);
      else if (I.tenue >= 3) pC = 0;
    }

    /* figure lâchée le nez au ciel : on repasse d’abord par l’horizon (en poussant, ou en tirant si l’on est sur le dos) */
    var cabre = !!F && !I.figR && !I.figP && !I.tenue && S.gamma > (I.cabre ? 0.45 : 0.8);
    I.cabre = cabre;
    if (cabre) pC = borne(2.5 * S.r10 * (S.r11 >= 0 ? 1 : -1), -1.2, 1.2) * lisse(0.12, 0.45, abs(S.r11));

    /* ---------- pente ---------- */
    var gT = (tg > 0 ? A.monte : A.descend) * RAD * tg * (0.6 + 0.4 * abs(tg)), vz = a.v.y;
    if (I.montee) {
      if (haut > 150 || tg < -0.15 || c.gaz < 0.35) { I.montee = false; I.tient = false; }
      else gT = max(gT, A.montee * RAD);
      neutreT = false;
    }
    if (neutreT) {
      /* manche lâché : on garde l’altitude */
      if (!I.tient) { gT = 0; if (abs(S.gamma) < 1.5 * RAD) { I.tient = true; I.altC = a.y + vz * 0.5 / A.kGamma; } }
      if (I.tient) { if (abs(I.altC - a.y) > 30) I.altC = a.y; gT = borne(0.32 * A.kGamma * (I.altC - a.y) / V, -3.5 * RAD, 3.5 * RAD); }
    } else I.tient = false;

    /* avion de ligne : gaz coupés trop tôt en finale, l’automanette garde la vitesse d’approche jusqu’à l’arrondi ; et tant que la piste est encore devant,
       jusqu’à elle, même si le joueur en laisse un peu : il finissait à la mer, à trois cents mètres du seuil */
    var court = !!A.automanette && prepare && !solide && I.marche && moteurVivant(a) && haut < A.automanette && !!ax.piste && ax.avant > 0;
    var secours = !!A.automanette && prepare && !solide && I.marche && moteurVivant(a) && haut < A.automanette && (court || haut > A.arrondi * (tg > 0.15 ? 1.2 : 2.6)) && c.gaz < (court ? 0.6 : 0.35) && !c.inverse;
    I.auto = vers(I.auto, secours ? borne(0.28 + 0.04 * (max(P.vitesses.vref, 1.22 * S.vs) - S.vi), 0, 0.65) : 0, h * (secours ? 0.5 : 1));

    /* près du sol : l’arrondi. La vitesse de descente permise fond avec la hauteur. */
    var posee = prepare && !solide && c.gaz < 0.2 && (tg < 0.5 || S.vi < 1.5 * P.vitesses.vref) && ax.piste && ax.avant < 0 && haut < A.arrondi * 4 && tg > -0.1, finit = posee ? lisse(1.6, 1, ax.reste / (V * V / 5 + 250)) : 0;          /* la piste s’use : il se pose plus franchement */
    var toucher = A.touche * max(0.4 + 0.6 * lisse(1.32, 1.1, S.vi / S.vs), 2 * finit), plancher = false, hPrevu = max(0, haut + min(0, vz - pSol) * 0.65 / A.kGamma), vMin = -(toucher + hPrevu / A.arrondi) + pSol;
    if (haut < (secours ? A.automanette : 80) && !I.figP) {
      var vC = V * sin(gT);
      if (prepare && (secours || haut < A.arrondi * 4) && c.gaz < 0.85 && tg < 0.3 && (c.gaz < (ax.piste || I.surPiste ? 0.32 : 0.22) || (tg < 0.1 && (ax.piste || I.surPiste) && haut < A.arrondi * 1.6 && S.vi < 1.5 * P.vitesses.vref))) {
        /* gaz réduits (ou manche rendu au ras de la piste) : il se pose tout seul */
        vC = min(vC, max(vMin, -0.053 * V + pSol) + max(0, tg) * 1.5); I.tient = false; plancher = haut < A.arrondi * 2.2;
      }
      /* gaz coupés au-dessus de la piste, le joueur tire encore : l’avion se pose quand même, plus doucement. Il flottait sans fin, et finissait au bout */
      if (posee) { vC = min(vC, pSol + (vMin - pSol) * (1 - 0.4 * min(1, max(0, tg) / 0.3))); I.tient = false; plancher = haut < A.arrondi * 2.2; }
      /* la piste est encore devant : il n’y descend pas plus court que son seuil */
      if (court) vC = max(vC, min(0, -V * (a.y - K.hRepos - ax.bout - A.arrondi * 1.3) / max(ax.avant, 60)));
      if (P.coque && c.ecope && S.mer && haut < 6 && tg < 0.3 && a.eau < P.eauMax) { vC = min(vC, -0.7 - haut * 0.4); I.tient = false; }
      if (vC < vMin) { vC = vMin; plancher = true; }
      gT = asin(borne(vC / V, -0.9, 0.9));
    }
    /* avion de ligne resté plein gaz en palier : près de la vitesse limite, l’automanette réduit d’elle-même, sans faire cabrer l’avion */
    I.plafond = A.automanette && !solide ? borne((0.975 - S.vi / vitesseLimite(P, S.sig)) / 0.035, 0, 1) : 1;
    /* énergie : plancher et plafond de vitesse */
    var charge = max(1, min(I.nC, 3)), marge = 1.31 - 0.13 * a.volets - 0.06 * max(0, tg);
    if (prepare) {
      /* gaz réduits et manche lâché en approche : le nez descend pour garder la vitesse qui servira à arrondir (si le pilote tire,
         c’est lui qui décide). Puis, d’autant plus haut que l’on descend vite, on dépense cette réserve. */
      marge = max(marge, marge + (A.reserve - marge) * (I.marche && moteurVivant(a) ? lisse(0.30, 0.15, c.gaz) : 1) * (1 - lisse(0, 0.25, tg)));
      var hArr = A.arrondi * max(4, -1.4 * (vz - pSol)), reste = min(1, haut / hArr);
      marge = 1.04 + (marge - 1.04) * reste * reste;
    }
    /* avion très lourd, volets rentrés : le plancher reste juste sous la vitesse limite des volets, sinon on ne pourrait plus jamais les sortir */
    if (P.crans.length > 1) marge = min(marge, max(1.16, 0.965 * P.vitesses.vfe / (S.vs * (A.automanette ? sqrt(charge) : 1))));          /* avion de ligne : en virage aussi */
    if (I.montee || solide) marge = min(marge, 1.16);
    var vPlancher = vsV * marge * sqrt(charge), vPlafond = 0.97 * vitesseLimite(P, S.sig) / sig;
    var gHaut = I.gpot + (V - vPlancher) / (G * (prepare && haut < A.arrondi * 2 ? 0.9 : 2.2)), gBas = I.gpot - (vPlafond - V) / (G * 2.5);
    if (prepare && !solide && haut < 80 && S.X > 0.9) gHaut = max(gHaut, I.gpot - A.plonge * RAD);       /* si bas, on ne plonge pas pour regagner trois nœuds */
    if (prepare && haut < A.arrondi * 2) gHaut = max(gHaut, min(gT, pSol / V) - 3 * RAD * haut / (A.arrondi * 2));      /* au ras du sol, on laisse l’avion s’asseoir */
    a.protege = false;
    if (gT > gHaut) { gT = max(gHaut, -22 * RAD); I.altC = a.y; if (!plancher) a.protege = V < vPlancher * 1.04; }
    if (gT < gBas) { gT = min(gBas, 25 * RAD); I.altC = a.y; a.protege = true; }

    /* A.main : la vivacité quand c’est le joueur qui tient le manche (le pilote automatique garde la sienne ; devant le relief, l’avion rend toute la
       sienne). Plus il vole lentement, plus les mêmes g demandent de lever le nez : la main en demande moins */
    var kG = A.kGamma * (plancher ? 1.6 : 1), dG, vive = !c.direct && !c.presse && A.main || A, lent = vive.lent && !neutreT ? min(1, S.V / vive.lent) : 1;
    if (haut < A.arrondi * 5) {
      /* près du sol, au plus court */
      var pasG = h * (!c.direct && (I.montee || solide && c.gaz > 0.5) ? vive.vif * lent : A.vifSol || A.vif) * gV * (plancher ? 2.2 : 1);          /* « vifSol » est fait pour arrondir : au décollage, il cabrait l’avion d’un coup */
      dG = borne((gT - I.gamC) * min(1, h * A.kGamma * 3.5), -min(pasG, h * 0.45 * gV), pasG);        /* jamais de piqué brusque près du sol */
      I.gamC += dG; I.gamD = I.gamC; I.vG = dG / h; dG *= 0.8;
    } else {
      /* ailleurs, une consigne que l’avion sait suivre : elle part et s’arrête en douceur (I.gamC), et l’on compare la pente réelle
         à cette consigne retardée du temps que met l’avion à prendre son facteur de charge (I.gamD). D’où l’absence de dépassement. */
      var kv = A.kAlpha * 1.8, plus = 1 + (vive.vifManche || 0) * abs(tg) + (F ? 0 : 0.35 * lisse(0.85, 1, abs(tg))) + (c.presse ? 1.6 * lisse(0.4, 0.8, tg) : 0), vh = vive.vif * plus * lent, vb = vive.vifBas * plus * lent;
      if (F && S.gamma < -0.45) vh += (4.2 - vh) * lisse(-0.45, -0.8, S.gamma);        /* lâché en plein piqué : ressource franche */
      I.vG += (borne((gT - I.gamC) * kv * 0.25, -vb * gV, vh * gV) - I.vG) * min(1, h * kv);
      dG = I.vG * h; I.gamC += dG; I.gamD += (I.gamC - I.gamD) * min(1, h * A.kAlpha * 0.69);
    }
    if (solide) a.protege = false;
    if (abs(I.gamC - S.gamma) > 0.6) I.gamC = S.gamma + borne(I.gamC - S.gamma, -0.6, 0.6);
    if (abs(I.gamD - S.gamma) > 0.6) I.gamD = S.gamma + borne(I.gamD - S.gamma, -0.6, 0.6);

    /* ---------- facteur de charge → incidence ---------- */
    var nMax = A.facteur, nMin = A.facteurMin;
    var nT = (cos(S.gamma) + V / G * (kG * (I.gamD - S.gamma) + dG / h)) * cphi / max(cphi * cphi, 0.14);
    if (F) {
      if (I.dos) nT = -cos(S.gamma) - V / G * A.kGamma * ((0.5 + tg) * -30 * RAD - S.gamma);     /* sur le dos : manche à mi-course vers l’avant = palier */
      else if (abs(S.phi) > max(1.1, A.inclinaison * RAD + 0.12) && !I.figR) nT = S.gamma > 0.5 ? 1.5 : 0.6 * max(0, S.gamma + 0.6);                 /* d’abord remettre les ailes à l’endroit */
      if (cabre) nT = S.r11 >= 0 ? -1.8 : 3.5;
      if (I.figR) nT = 0.45 + 0.9 * cphi - 2.2 * S.gamma * cphi;
      /* la boucle s’engage en tirant de plus en plus, comme le fait un pilote. D’un coup, un degré de téléphone de plus faisait passer le nez de 6 à 40° par
         seconde. Devant le relief (« Terrain ! »), l’avion garde toute sa vivacité */
      if (I.figP) nT = tg > 0 ? tg * (c.presse ? F.facteur : F.boucle) : -tg * F.facteurMin;
      I.nF = I.figP && !c.presse ? vers(I.nF, nT, h * F.engage) : S.nz;
      if (I.figP && !c.presse) nT = I.nF;
      if (I.tenue === 1) nT = -cos(S.gamma) - V / G * A.kGamma * (-0.6 * tg * 30 * RAD - S.gamma);
      else if (I.tenue === 2) nT = 0;
      if (I.figP || I.dos || I.tenue || abs(S.phi) > max(1.1, A.inclinaison * RAD + 0.12) || abs(S.gamma) > 0.8) { nMax = F.facteur; nMin = F.facteurMin; }
    }
    if (P.coque && c.ecope && S.mer && haut < 1.5 && tg < 0.3 && a.eau < P.eauMax) nT = min(nT, 0.7);     /* écopage : on reste collé à l’eau, sans ricocher */
    I.nC += (borne(nT, nMin, nMax) - I.nC) * min(1, h * A.kAlpha * 2.2);
    var alMax = table5(K.alProt, a.volets), alMin = K.bas * 0.8;
    if (I.montee || haut < A.arrondi * 2) alMax += 0.012;
    var al = S.alpha, alC = borne(al + (I.nC - S.nz) / S.nA, alMin, alMax);
    var qC = gV * (S.nz - S.r11) + A.kAlpha * (alC - al);
    qC = borne(qC, -1.6, 1.6);
    /* montée ou plongée verticale : on tient le nez, pas la trajectoire (ventre et dos à la verticale) */
    if (I.tenue >= 3) qC = borne(-3 * S.r12 * S.r11, -1.2, 1.2);
    if (a.train > 0.5 && haut < 3) qC = min(qC, 1.6 * max(0, (K.tgRepos + A.rotation * 1.25 * RAD) + I.pl - S.theta) + 0.01);
    var Mde = max(S.Mde, 0.02 * S.q0 * K.c + 1), de = (It * A.kQ * (qC - S.qq) - S.M0) / Mde;

    /* ---------- lacet : virage coordonné, dérapage à la demande ---------- */
    var beC = -c.lacet * A.derape * RAD;
    /* dernier moment avant de toucher : on aligne le fuselage sur la piste (décrabage) */
    var decrabe = prepare && !solide && haut < K.b * 0.28 && c.gaz < 0.9 ? 1 - haut / (K.b * 0.28) : 0;
    if (decrabe > 0 && abs(c.lacet) < 0.1) {
      var cible = ax.piste ? ax.cap : atan2(a.v.x, -a.v.z);
      beC = borne(S.beta + angleRad(S.cap - cible), -14 * RAD, 14 * RAD) * min(1, decrabe * 1.7);
    }
    var rC = gV * (-S.r10 + S.lat) + S.p * al + A.kBeta * (S.beta - beC);
    if (I.tenue === 2) rC = S.p * al + borne(-I.coteR * 2.2 * (borne(0.10 - 1.4 * S.gamma, 0, 0.30) - S.theta), -0.9, 0.9);
    else if (I.tenue === 4) rC = I.coteR * 1.2 * lisse(0, 0.5, I.tTenue);
    else if (I.tenue >= 3) rC = borne(-3 * S.r12 * S.r10, -0.8, 0.8);
    var dr = (Il * A.kR * (borne(rC, -1.2, 1.2) - S.r) - S.N0) / max(S.Ndr, 0.004 * S.q0 * K.b + 1);
    var da = (Ir * A.kP * (pC - S.p) - S.L0) / max(S.Lda, 0.004 * S.q0 * K.b + 1);

    /* ---------- au sol ---------- */
    if (pose > 0.01) {
      var g = auSolAssiste(a, P, K, I, A, It, Il, h);
      /* ailerons dans le vent : l’avion reste à plat sur ses roues */
      if (g) da = borne((Ir * A.kP * 0.6 * (borne(-A.kPhi * S.phi, -0.3, 0.3) - S.p) - S.L0) / max(S.Lda, 1), -0.8, 0.8) * lisse(10, 30, S.V) * pose + da * (1 - pose);
      de = GO.de * pose + de * (1 - pose); dr = GO.dr * pose + dr * (1 - pose);
      if (solide) {
        I.phiC = 0; I.vPhi = 0; I.altC = a.y; I.tient = false; I.figR = I.figP = false;
        if (pose > 0.5 || c.gaz < 0.5 || c.direct) { I.gamC = I.gamD = S.gamma; I.vG = 0; I.nC = 1; }          /* au décollage, dès que les roues quittent le sol, le nez continue sur sa lancée */
      }
    } else I.capRef = null;
    GO.da = da; GO.de = de; GO.dr = dr;
  }

  /* roulage assisté : tenue d’axe, rotation dosée, nez reposé en douceur. Le manche à gauche/droite dirige aussi. */
  function auSolAssiste(a, P, K, I, A, It, Il, h) {
    var c = I.c, V = S.vSol, dir = borne(c.lacet + 0.8 * c.roulis, -1, 1), ax = I.axe, rC;
    var vr = P.vitesses.vr * sqrt(a.masse / P.masse), eau = a.flotte;
    if (abs(dir) > 0.07) {
      I.capRef = null;
      rC = dir * (V < 12 ? 0.1 + 0.03 * V : 0.46 * 12 / V);
    } else {
      if (I.capRef === null) I.capRef = S.cap;
      var but = I.capRef;
      if (ax.piste && V > 6) but = ax.cap - borne(ax.ecart * (eau ? 0.6 : 0.9) / max(V, 18), -0.09, 0.09);
      rC = borne(angleRad(but - S.cap) * min(1.1, A.kR * 0.24), -0.2, 0.2);
    }
    var cible;
    if (eau) cible = borne((rC - S.r) * 3 + dir * 0.6, -1, 1);
    else cible = V < 0.3 ? 0 : borne((Math.atan(rC * K.empattement / max(V, 1.5)) * (1 + V * V / K.vRoue2) + 0.35 * (rC - S.r)) / (P.braquage * RAD), -1, 1);
    GO.roue = cible;
    GO.dr = V > 6 ? borne((Il * A.kR * 0.8 * (rC - S.r) - S.N0 - (K.classique ? I.nSol * 0.7 : 0)) / max(S.Ndr, 1), -1, 1) : dir * 0.6;

    /* tangage */
    var tire = max(0, c.tangage), th = S.theta - I.pl, de, qC;
    if (S.vi > vr * 1.04 && c.gaz > 0.5 && c.tangage > -0.25 && !(eau && c.ecope && a.eau < P.eauMax)) tire = max(tire, 0.75);   /* il décolle de lui-même */
    if (eau) {
      if (S.vi < 9) de = 0.5;
      else {
        qC = borne(0.9 * (((S.vi < vr * 0.93 ? 4.5 : 3.2 + 6 * tire) + 3 * min(0, c.tangage)) * RAD - S.theta), -0.05, 0.06);
        de = (It * A.kQ * 0.7 * (qC - S.qq) - S.M0 - I.mSol) / max(S.Mde, 1);
      }
    } else if (tire > 0.05 && S.vi > vr * 0.9) {
      qC = borne(1.4 * ((K.classique ? 0 : K.tgRepos) + tire * A.rotation * RAD - th), -0.05, 0.055 + 0.02 * (P.masse < 5000 ? 1 : 0));
      de = (It * A.kQ * 0.6 * (qC - S.qq) - S.M0 - I.mSol) / max(S.Mde, 1);
    } else if (K.classique) {
      /* roulette de queue : plaquée à basse vitesse, puis queue levée pour l’accélération */
      if (S.vi < 0.62 * vr) de = 0.45;
      else { qC = borne(1.5 * ((c.gaz < 0.5 ? K.tgRepos - 5 * RAD * lisse(0.7 * vr, vr, S.vi) : 3 * RAD) - th), -0.12, 0.12); de = (It * A.kQ * 0.6 * (qC - S.qq) - S.M0 - I.mSol) / max(S.Mde, 1); }
    } else if (!S.avant && S.vi > 0.5 * vr) {
      de = (It * A.kQ * 0.6 * (-0.045 - S.qq) - S.M0 - I.mSol) / max(S.Mde, 1);
    } else de = c.tangage * 0.6;
    GO.de = borne(de, -1, 1);
    return true;
  }

  /* course du manche → part du braquage : x·(k + (1 − k)·x²), et son inverse pour le pilote automatique */
  function manche(x, k) { return x * (k + (1 - k) * x * x); }
  function mancheInverse(y, k) {
    var u = min(1, abs(y)), t = min(u / k, pow(u, 0.6)), i;
    for (i = 0; i < 6; i++) t -= (t * (k + (1 - k) * t * t) - u) / (k + 3 * (1 - k) * t * t);
    return borne(y < 0 ? -t : t, -1, 1);
  }
  /* effort au manche de profondeur : part du braquage permise en plus de « dur », rendue tout entière quand on tire vraiment à fond */
  function effort(v, dur, P, x) {
    var e = v * v > P.reel.effort ? min(1, P.reel.effort / (v * v) / dur) : 1;
    return e + (1 - e) * lisse(0.93, 1, abs(x));
  }

  /* aux ailerons, l’effort se sent surtout en croisière */
  function effortRoulis(v, x) { var e = 1 - 0.4 * lisse(1.4, 2.2, v); return e + (1 - e) * lisse(0.93, 1, abs(x)); }

  /* le compensateur, lent : il reprend le braquage que la main tient, et l’assiette quand on ne touche à rien. qC : la vitesse que la main veut donner au
     nez ; s’il n’y va pas, ou s’il va dans l’autre sens, le compensateur l’y ramène. Sans cela, à la remise de gaz, le nez montait encore pendant que la
     main poussait un peu, alors que manche lâché il ne bougeait pas */
  function compenser(a, P, K, I, tg, dur, h, qC) {
    var c = I.c, dt = 0.11 * tg * dur, tMax = table5(K.trimMax, a.volets), monte = S.qq * cos(S.phi) - S.r * sin(S.phi);
    if (qC && (monte - qC) * qC < 0 && abs(S.phi) < 1) dt -= 0.3 * (monte - qC);
    if (abs(c.tangage) < 0.04 && abs(S.phi) < 1) {
      /* manche libre : l’assiette tient ; trop lent ou trop cabré l’avion baisse le nez, trop vite il le relève, comme un vrai avion bien compensé.
         Un avion de ligne ne le relève que s’il ne monte pas déjà : là-haut, où rien n’amortit, il partait en montagnes russes */
      dt = -0.45 * monte - 0.30 * max(0, 1.24 - S.vi / S.vs) - 0.16 * max(0, S.theta - 0.30)
        + 0.16 * max(0, -0.22 - S.theta) + (P.vitesses.mmo ? 0.4 * max(0, S.vi / vitesseLimite(P, S.sig) - 0.95) * lisse(0.026, -0.03, S.gamma) : 0.4 * max(0, S.vi / P.vitesses.vne - 0.92));
    }
    if (dt > 0 && (S.X < 0.92 || S.alpha > table5(K.alAlarme, a.volets))) dt = 0;
    I.trim = borne(I.trim + h * dt, -0.5, max(tMax, 0.02));
    if (S.X < 0.9) I.trim = vers(I.trim, min(I.trim, tMax * 0.5), h * 0.15);
  }

  /* la gouverne en direct : c’est la loi que le pilote automatique connaît et sait inverser (ordresReels, js/sim/avion-pilote.js) */
  function tangageDirect(a, P, K, I, dur, vol, h) {
    var tg = I.mT = vers(I.mT, manche(I.c.tangage, P.reel.centre) * effort(S.vi / S.vs, dur, P, I.c.tangage), h * P.reel.course);
    if (vol && S.vi > 0.9 * S.vs) compenser(a, P, K, I, tg, dur, h);
    GO.de = tg * dur * (1 - 0.4 * abs(I.trim)) + I.trim;
    I.aMain = false;
  }

  function tangageDemande(a, P, K, I, It, dur, vol, h) {
    var Q = P.reel.main, neuf = !I.aMain, sol = I.solF, f = manche(I.c.tangage, Q.centre), de = 0, x, rend;
    if (neuf) {
      /* le pilote automatique vient de rendre la main : ce qu’il tenait passe au compensateur, la main part du neutre, et le peu de braquage
         qui les sépare s’efface en une demi-seconde. L’avion ne bronche pas. */
      I.aMain = true; I.mA = I.mB = 0;
      if (vol) I.trim = borne(I.de, -0.5, max(table5(K.trimMax, a.volets), 0.02));
    }
    /* la main a du poids : elle traverse sa course en presque une seconde, et l’avion met un instant à la suivre. Le retour au neutre va deux fois plus
       vite, comme un manche que son ressort ramène : le nez s’arrête où on le laisse */
    rend = f * I.mA < 0 || abs(f) < abs(I.mA) ? 2 : 1;
    I.mA = vers(I.mA, f, h * Q.course * rend); I.mB += (I.mA - I.mB) * min(1, h * rend / (Q.kQ ? Q.lent : Q.lent * min(1, S.V / Q.vite))); x = mancheInverse(I.mB, Q.centre);
    var main = I.mB; I.fA = vol && I.arrondi ? arrondir(a, P, K, I) : 0;
    if (I.fA) { I.mB = borne(main + I.fA, -1, 1); x = mancheInverse(I.mB, Q.centre); }
    if (sol < 0.999) de = Q.kQ ? tangageElectrique(a, P, K, I, It, x, vol, h) : tangageCables(a, P, K, I, vol, h);
    if (I.fA) { I.mB = main; x = mancheInverse(main, Q.centre); }
    if (sol > 0.001) de += (tangageAuSol(a, P, K, I, It, x) - de) * sol;
    if (neuf) I.reste = borne(I.de - de, -0.6, 0.6);
    I.reste -= I.reste * min(1, h / 0.18);
    GO.de = borne(de + I.reste, -1, 1);
    I.mT = borne((GO.de - I.trim) / (dur * (1 - 0.4 * abs(I.trim))), -1, 1);          /* là d’où partirait le pilote automatique */
  }

  /*
   * L’aide à l’arrondi (« réaliste », se coupe dans les réglages). À quinze ou vingt mètres, la Comète ne restait entière que de 3 à 10° de téléphone :
   * en dessous, le train cédait ; au-dessus, l’avion remontait, perdait sa vitesse et retombait (demande du joueur du 29/12/2026 : « impossible d’atterrir sans
   * casser l’avion »). Un vrai pilote a pour lui la vue large, le siège et des centaines d’atterrissages. Le copilote ajoute donc à la main ce qui lui manque :
   *   - l’avion s’enfonce plus vite que sa hauteur ne le permet : il tire un peu plus, juste ce qu’il faut ;
   *   - gaz réduits, il ne descend plus, ou remonte : il rend la main du joueur, jusqu’au neutre, jamais plus loin, et l’avion continue à descendre doucement ;
   *   - la queue descend vers la piste : il cesse de tirer.
   * La main garde le dernier mot : pousser franchement fait descendre, remettre les gaz fait repartir, et un bel arrondi reste plus doux que le sien.
   * Il ne se mêle que d’un avion qui se pose : lent, train sorti (ou une coque, ou un amerrissage), ailes à peu près à plat.
   * Rend des g, en part de ce que la main sait demander (comme I.mB). Le pilote automatique, lui, ne passe pas par ici (c.direct).
   */
  function arrondir(a, P, K, I) {
    var c = I.c, gz = gazVrais(a, P, I), R = P.reel.arrondi, haut = max(0, S.h), f = I.mB, vz = a.v.y - (I.surPiste || I.penteSol < 0 ? I.penteSol : I.penteSol * lisse(14, 6, haut)), v = S.vi / S.vs, part, gMain, e, x;
    if (haut > 80 || a.train < 0.9 && !c.train && !(S.mer && (P.coque || c.amerrir))) return 0;
    part = lisse(0.75, 0.5, gz) * lisse(0.7, 0.45, abs(S.phi)) * lisse(80, 50, haut) * lisse(2.4, 2.1, v);
    if (!(part > 0)) return 0;
    gMain = P.reel.main.haut * min(1, S.V / P.reel.main.vite);
    /* la descente permise fond avec la hauteur, celle où l’avion sera quand il aura répondu ; qui pousse en demande plus */
    e = -(R.pose + max(0, haut + min(0, vz) * 0.6) / R.fond) + 6 * min(0, f + 0.03) - vz;
    if (e > 0) return part * min(1.3 * e / G / gMain, 0.6) * lisse(1.02, 1.12, v);
    if (f > 0 && haut < 30) {
      x = 4 * max(0, vz + 0.5 + 0.05 * haut) / G / gMain + (haut < 6 ? f * lisse(K.tgQueue - 3.5 * RAD, K.tgQueue - 1.5 * RAD, S.theta - I.pl) : 0) + f * lisse(1, 3, haut) * lisse(1.22, 1.08, v);
      return -part * lisse(0.5, 0.38, gz) * lisse(30, 22, haut) * lisse(2.0, 1.75, v) * min(f, x);
    }
    return 0;
  }

  /* g de plus (ou de moins) que demande la main : à demi-course un virage serré, à fond tout ce que l’avion supporte. Quand on vole lentement, les g
     baissent avec la vitesse : c’est alors une vitesse du nez que l’on demande, la même à toutes les vitesses, et l’avion se sent toujours pareil.
     Gouverne dure (panne) : la même main n’obtient que la part qui reste ; sinon, l’avion trouvant seul son braquage, la panne ne se sentirait pas */
  function demande(a, P, f) {
    var Q = P.reel.main, g = a.effets && a.effets.gouvernes;
    return f * (f > 0 ? Q.haut : Q.bas) * min(1, S.V / Q.vite) * (g && g.tangage < 1 ? g.tangage : 1);
  }

  /* avions à câbles : le braquage qui donne ces g se lit dans la fiche (l’incidence à prendre contre la stabilité, la rotation contre l’amortissement).
     L’avion répond avec sa propre vivacité ; la vitesse, les volets, le décrochage, le compensateur se sentent comme avant. */
  function tangageCables(a, P, K, I, vol, h) {
    var tg = P.tangage, Mde = max(S.Mde, 0.05 * S.q0 * K.c + 1);
    var parG = K.c * (-tg.stabilite * a.masse * G / P.portance.pente + 0.25 * S.rho * K.S * K.c * -(tg.amorti + (tg.amortiAile || 0)) * G) / Mde, dn = demande(a, P, I.mB), de = dn * parG;
    if (vol && S.vi > 0.9 * S.vs) compenser(a, P, K, I, de, 1, h, dn * G / max(S.V, 15));
    return de + I.trim;
  }

  /*
   * avions de ligne : des commandes de vol électriques. Au neutre, le nez reste où on l’a mis, et l’avion garde son altitude en virage jusqu’à 40°
   * d’inclinaison (33 sur un vrai, mais son manche a un ressort : le tenir en arrière ne fatigue pas). Le nez va d’abord un peu plus vite que sa
   * vitesse finale, le temps de prendre l’incidence ; quand la main revient, il s’arrête au lieu de revenir en arrière.
   */
  function tangageElectrique(a, P, K, I, It, x, vol, h) {
    var Q = P.reel.main, V = max(S.V, 25), gV = G / V, ph = min(abs(S.phi), 40 * RAD), al = S.alpha, tMax = table5(K.trimMax, a.volets);
    var tient = gV * cos(S.gamma) * sin(ph) * sin(ph) / cos(ph) * lisse(1.7, 1.0, abs(S.phi)), n1 = S.r11 + tient / gV;          /* n1 : les g de l’avion quand la main ne demande rien */
    var dn = borne(demande(a, P, I.mB), P.charge.min + (a.volets > 0.1 ? 1 : 0) - n1, P.charge.max - (a.volets > 0.1 ? 0.5 : 0) - n1), manque = dn - (S.nz - n1), sens = borne(8 * x, -1, 1);
    var part = 0.15 + (manque * sens > 0 ? 0.85 * abs(sens) : 0), libre = 1 - lisse(0.04, 0.2, abs(x));
    var qC = tient + gV * (dn + part * manque * Q.elan);
    /* manche libre : trop cabré, trop piqué ou trop lent, le nez revient doucement ; trop vite, il se relève, sauf si l’avion monte déjà */
    if (libre > 0) qC += libre * (-0.4 * max(0, S.theta - 0.30) + 0.4 * max(0, -0.22 - S.theta) - 0.5 * max(0, al - table5(K.alLibre, a.volets)) + gV * min(0.25, 4 * max(0, S.vi / vitesseLimite(P, S.sig) - 0.95)) * lisse(0.026, -0.03, S.gamma));
    /* incidence permise : juste sous le décrochage ; à fond seulement, l’avion décroche */
    var alM = table5(K.alProt, a.volets) + (table5(K.haut, a.volets) + 0.06 - table5(K.alProt, a.volets)) * lisse(0.75, 1, I.fA ? min(x, mancheInverse(I.mB - I.fA, Q.centre)) : x);
    qC = borne(qC, gV * (S.nz - S.r11) + Q.kAlpha * (K.bas * 0.8 - al), gV * (S.nz - S.r11) + Q.kAlpha * (alM - al));
    if (vol) I.trim += (borne(I.de, -0.5, max(tMax, 0.02)) - I.trim) * min(1, h / 2.5);          /* le compensateur suit tout seul */
    return (It * raideur(a, I, Q.kQ) * (borne(qC, -0.6, 0.6) - S.qq) - S.M0) / max(S.Mde, 0.02 * S.q0 * K.c + 1);
  }
  /* une gouverne lente (panne) ne suit pas une correction vive : corriger trop fort ferait battre le nez */
  function raideur(a, I, k) { var g = a.effets && a.effets.gouvernes; return g && g.lenteur > 0 ? min(k, 1.6 * I.verin * (1 - 0.8 * g.lenteur)) : k; }

  /*
   * roues au sol : la main demande une vitesse de rotation, la même quel que soit le poids, et la gouverne trouve le braquage. Tant que l’avion est trop
   * lent pour lever le nez, elle ne fait que suivre le manche. Au neutre et vers l’avant, le nez se repose de lui-même ; sur les avions de ligne, les
   * commandes électriques retiennent sa chute : il tombait à 7 degrés par seconde sur son train avant.
   */
  function tangageAuSol(a, P, K, I, It, x) {
    var Q = P.reel.main, vr = P.vitesses.vr * sqrt(a.masse / P.masse), pose = lisse(0.5, 0.25, I.c.gaz), simple = I.trim + manche(x, P.reel.centre) * (1 - 0.4 * abs(I.trim)), de, q, k;
    if (K.classique && S.vi < 0.5 * P.vitesses.vr) simple = max(simple, 0.35);
    if (Q.kQ && !S.avant) simple = min(1, max(simple, pourTourner(a, K, I, It, Q.kQ, -(2.5 + 3.5 * max(0, -x)) * RAD)));
    k = lisse(0.03, 0.16, x);
    if (!k) return simple;
    q = min((Q.sol * x - 2 * pose) * RAD, 1.5 * (K.tgQueue - 1.5 * RAD + 0.14 * lisse(0.8, 1, x) + I.pl - S.theta));          /* gaz réduits, la même main ne fait que retenir le nez qui descend ; et la queue ne touche que si on le veut vraiment */
    de = min(pourTourner(a, K, I, It, Q.kQ || 8, q), simple + (1 - simple) * lisse(0.82, 0.98, S.vi / vr));
    return simple + (max(de, -0.6 + (I.trim + 0.6) * pose) - simple) * k;
  }
  /* roues au sol, la gouverne qui donne au nez la vitesse q. Roulette de queue : ce qu’elle pousse disparaît d’un coup quand elle quitte le sol ; le
     compenser ferait bondir le nez */
  function pourTourner(a, K, I, It, k, q) { return (It * raideur(a, I, k) * 0.6 * (q - S.qq) - S.M0 - (K.classique ? 0 : I.mSol)) / max(S.Mde, 0.02 * S.q0 * K.c + 1); }

  /*
   * « Réaliste ». Le roulis et le lacet : le manche et le palonnier braquent les gouvernes ; ils durcissent avec la vitesse (au-delà de la vitesse
   * de manœuvre, plein manche ne donne plus plein braquage).
   *
   * Le tangage, lui, ne se braque pas, il se demande. Un vrai pilote est retenu par l’effort au manche, des dizaines de kilos par g ; dans un
   * téléphone, rien ne retient la main, et une demi-course prise pour un braquage faisait près de trois g sur un avion de ligne. La main demande
   * donc des g en l’air (tangageCables, tangageElectrique), une vitesse de rotation roues au sol (tangageAuSol), et la gouverne se braque de ce qu’il faut.
   * Le pilote automatique, qui calcule lui-même son braquage, garde la gouverne en direct (c.direct).
   */
  function loiRealiste(a, m, P, K, I, It, Il, Ir, h) {
    var c = I.c, va = S.vs * sqrt(P.charge.max), dur = S.vi > va ? pow(va / S.vi, 2) : 1, vol = !(a.auSol || a.flotte);
    if (c.direct) tangageDirect(a, P, K, I, dur, vol, h); else tangageDemande(a, P, K, I, It, dur, vol, h);
    var rl = I.mR = vers(I.mR, manche(c.roulis, P.reel.centre) * effortRoulis(S.vi / S.vs, c.roulis), h * P.reel.course);
    I.auto = 0;
    GO.da = rl * (S.vi > va ? sqrt(dur) : 1);
    GO.dr = c.lacet * dur;
    /* amortisseur de lacet, comme sur les vrais avions de ligne */
    if (P.amortiLacet && vol) GO.dr += P.amortiLacet * borne((G / max(S.V, 30) * -S.r10 - S.r) * 2.5, -0.4, 0.4);
    if (K.classique && !vol && S.vi < 0.5 * P.vitesses.vr) GO.de = max(GO.de, 0.35);
    GO.roue = c.lacet;
    if (P.amortiLacet && !vol && c.pieds && !boite(a, P)) tenirLigne(a, m, P, K, I, Il); else I.ligne.on = false;
    a.protege = false;
  }

  /*
   * Avion de ligne en « réaliste », au roulage, palonnier lâché : l’équipage tient des pieds la ligne où l’avion roule. Sans cela, le moindre vent de travers le
   * faisait tourner comme une girouette dès la mise des gaz. Un coup de palonnier fait tourner comme par temps calme ; en le lâchant, c’est la nouvelle ligne qui est tenue.
   * Posé en crabe, le nez est remis dans l’axe et l’avion revient sur la ligne où ses roues ont touché, au lieu de filer dans l’herbe.
   * Une panne d’un seul côté, elle, tire toujours : au joueur de la contrer. Et le pilote automatique a ses propres pieds (c.pieds : false).
   */
  function tenirLigne(a, m, P, K, I, Il) {
    var L = I.ligne, A = P.assiste, V = S.vSol, route = atan2(a.v.x, -a.v.z), rC = 0, p, d, e;
    if (a.v.x * sin(S.cap) - a.v.z * cos(S.cap) < -0.3) { L.on = false; return; }                        /* il recule (inverseurs restés ouverts) : rien à tenir */
    if (abs(I.c.lacet) >= 0.02) { L.on = false; if (V > 6) GO.dr = borne(GO.dr - S.N0 / max(S.Ndr, 1), -1, 1); return; }      /* le pied du joueur s’ajoute à celui qui tient le vent */
    if (!L.on && (abs(S.r) < 0.012 || V < 1 || I.tSol < 1)) {                                            /* une fois le virage fini, ou dès que les roues touchent */
      L.on = true; L.fixe = false; L.piste = null; L.cap = V > 12 ? route : S.cap;
    }
    if (L.on && a.piste && a.piste !== L.piste) {                                                        /* à peu près dans le sens de la piste : parallèle à elle. Posé en crabe, on en est plus loin */
      p = piste(m, a.piste);
      if (p) {
        d = angleRad(atan2(p.b.x - p.a.x, p.a.z - p.b.z) - L.cap); if (abs(d) > PI / 2) d = angleRad(d + PI);
        if (abs(d) < (V > 30 && !L.piste ? 0.2 : 0.07)) { L.cap += d; L.fixe = false; }
      }
      L.piste = a.piste;
    }
    if (L.on) {
      d = angleRad(L.cap - S.cap);
      if (!L.fixe) { L.x = a.x; L.z = a.z; L.fixe = I.tSol < 1.5 || abs(d) < 0.02 && abs(S.r) < 0.02; }  /* la ligne passe où les roues ont touché ; sinon, là où le nez est redressé */
      e = (a.x - L.x) * cos(L.cap) + (a.z - L.z) * sin(L.cap);                                          /* > 0 : à droite de la ligne */
      rC = borne((d - borne(e * 0.35 / max(V, 18) + angleRad(route - L.cap) * borne((V - 15) / 10, 0, 1), -0.12, 0.12)) * min(1.1, A.kR * 0.24), -0.2, 0.2);
    }
    GO.roue = V < 0.3 ? 0 : borne((Math.atan(rC * K.empattement / max(V, 1.5)) * (1 + V * V / K.vRoue2) + 0.35 * (rC - S.r)) / (P.braquage * RAD), -1, 1);
    if (V > 6) GO.dr = borne((Il * A.kR * 0.8 * (rC - S.r) - S.N0) / max(S.Ndr, 1), -1, 1);
  }
  /* l’avion boite : poussée d’un seul côté, pneu éclaté ou jambe absente */
  function boite(a, P) {
    var T = a.effets && a.effets.train;
    return abs(S.Ty) > 0.05 * P.moteur.poussee0 || !!T && (abs(T.roule[1] - T.roule[2]) > 0.01 || abs(T.jambes[1] - T.jambes[2]) > 0.05);
  }

  /*
   * Aide d’axe (assisté) : quand on se présente à peu près devant une piste, manche lâché, l’avion glisse vers l’axe.
   * Discret : jamais plus de quelques degrés d’inclinaison, et le manche a toujours raison.
   */
  function aideAxe(a, m, P, K, I) {
    var ax = I.axe, l = m.pistes, i, s, mieux = 1e9;
    ax.actif = false; ax.piste = ax.seuil = null;
    if (!I.assiste || !l || a.casse) return;
    var vx = a.v.x, vz = a.v.z, vs = sqrt(vx * vx + vz * vz), haut = a.y - S.ySol;
    if (haut > 260) return;
    var route = vs > 3 ? atan2(vx, -vz) : S.cap;
    for (i = 0; i < l.length; i++) for (s = 0; s < 2; s++) {
      var p = l[i], d = s ? p.b : p.a, f = s ? p.a : p.b, dx = f.x - d.x, dz = f.z - d.z, lg = sqrt(dx * dx + dz * dz), loin = 3600 + lg + p.largeur;
      if (!(lg > 1) || abs(a.x - d.x) > loin || abs(a.z - d.z) > loin) break;            /* ni par un bout ni par l’autre */
      dx /= lg; dz /= lg;
      var le = (a.x - d.x) * dx + (a.z - d.z) * dz, tr = -(a.x - d.x) * dz + (a.z - d.z) * dx, cap = atan2(dx, -dz), ec = angleRad(route - cap);
      if (abs(ec) > 25 * RAD || le < -3200 || le > lg - 60) continue;
      var large = p.largeur * 0.5 + 25 + max(0, -le) * 0.10;
      if (abs(tr) > large || abs(tr) > mieux) continue;
      mieux = abs(tr); ax.piste = p.id; ax.cap = cap; ax.ecart = tr; ax.reste = lg - le;
      ax.seuil = p.pentes ? d.y : null; ax.bout = d.y; ax.avant = -le; ax.pente = (f.y - d.y) / lg;
      if (I.solF > 0.5 || I.montee || (a.train < 0.5) || a.v.y > 2 || abs(I.c.roulis) > 0.05) continue;
      if (I.c.gaz > 0.9) continue;
      var L = max(160, vs * 5.5), but = -borne(Math.atan(tr / L), -0.21, 0.21);
      ax.phi = borne(vs / G * 0.55 * (but - ec), -14 * RAD, 14 * RAD) * lisse(260, 120, haut) * lisse(3200, 2200, -le);
      ax.actif = true;
    }
  }

  /* ================================================================== équilibre (départs en vol sans à-coup) */

  /* forces en vol symétrique : mêmes formules que sousPas, sans vitesse de rotation */
  var EQ = { L: 0, D: 0, M0: 0, Mde: 1 };
  function symetrique(P, K, al, de, V, rho, vol, train, ws, T) {
    var po = P.portance, tr = P.trainee, g = P.tangage, u = V * cos(al), w = V * sin(al), qs = 0.5 * rho * K.S, q0 = qs * V * V, i, FX = 0, FZ = 0, xm = 0;
    var haut = table5(K.haut, vol);
    for (i = 0; i < 2; i++) {
      var ui = u + (i ? 0 : P.souffle.aile * ws), a2 = atan2(w, ui), sa = sin(a2), ca = cos(a2), qi = 0.5 * qs * (ui * ui + w * w);
      var x = colle(a2, haut + (i ? po.vrillage * RAD : 0), K.bas - (i ? 0 : 0.01), K.w), att = po.cl0 + po.volets * vol + po.pente * a2;
      var cl = x * att + (1 - x) * 2.1 * sa * ca, cd = x * tr.induite * att * att + (1 - x) * 1.7 * sa * sa;
      FZ -= (cl * ca + cd * sa) * qi; FX += (cl * sa - cd * ca) * qi; xm += 0.5 * x;
    }
    var cx = tr.cx0 + tr.volets * vol * sqrt(vol) + tr.train * train + (tr.onde ? trainOnde(P, V / son(rho / RHO0)) : 0), ue = u + P.souffle.empennage * ws, qe = qs * ue * abs(ue);
    FX -= q0 * cx * cos(al); FZ -= q0 * cx * sin(al) + qe * K.clDe * de;
    EQ.L = -(FZ * cos(al)) + FX * sin(al); EQ.D = -(FX * cos(al)) - FZ * sin(al);
    EQ.M0 = K.c * q0 * (K.cm0 * cos(al) + g.stabilite * sin(al) + g.volets * vol + g.train * train - g.decrochage * (1 - xm)) - T * P.moteur.y;
    EQ.Mde = qe * K.c * g.profondeur;
    return EQ;
  }
  function pousseeTotale(P, K, gaz, V, rho) {
    var M = P.moteur, n = M.x.length;
    if (gaz < 0) return M.genre === 'jet' ? -0.03 * rho * V * V * n : n * pousseeHelice(M, K, 0, V, rho);
    return M.genre === 'jet' ? n * pousseeJet(M, gaz, V, rho) : n * pousseeHelice(M, K, (0.03 + 0.97 * gaz) * altitudeMoteur(M, rho / RHO0), V, rho);
  }
  function trimer(id, o) {
    var P = AVIONS[id], K = preparer(P), i, k;
    o = o || {};
    var alt = nb(o.altitude, 500), V = max(5, nb(o.vitesse, P.vitesses.croisiere)), gam = nb(o.pente, 0) * RAD, vol = P.crans.length > 1 ? borne(nb(o.volets, 0), 0, 1) : 0;
    var train = P.trainRentrant ? borne(nb(+o.train, 0), 0, 1) : 1, masse = nb(o.masse, P.masse), rho = densite(alt), W = masse * G;
    var al = 0.03, de = 0, T = W / 12, ws = 0, gaz = 0.5, possible = true, coupe = o.moteur === false, M = P.moteur, n = M.x.length;
    for (i = 0; i < 80; i++) {
      symetrique(P, K, al, de, V, rho, vol, train, ws, T);
      al = borne(al + 0.6 * (W * cos(gam) - T * sin(al) - EQ.L) / (0.5 * rho * V * V * K.S * P.portance.pente), -0.2, table5(K.alProt, vol) + 0.02);
      de = borne(-EQ.M0 / EQ.Mde, -1, 1);
      var but = (EQ.D + W * sin(gam)) / cos(al);
      if (coupe) { gaz = -1; T = pousseeTotale(P, K, -1, V, rho); }
      else if (pousseeTotale(P, K, 1, V, rho) < but) { gaz = 1; possible = false; T = pousseeTotale(P, K, 1, V, rho); }
      else if (pousseeTotale(P, K, 0, V, rho) > but) { gaz = 0; possible = false; T = pousseeTotale(P, K, 0, V, rho); }
      else {
        var lo = 0, hi = 1;
        for (k = 0; k < 22; k++) { gaz = 0.5 * (lo + hi); if (pousseeTotale(P, K, gaz, V, rho) < but) lo = gaz; else hi = gaz; }
        T = but; possible = true;
      }
      /* poussée insuffisante ou de trop : la pente s’adapte */
      if (!possible || coupe) gam += 0.3 * (asin(borne((T * cos(al) - EQ.D) / W, -0.9, 0.9)) - gam);
      ws = K.aire && T > 0 ? sqrt(V * V + 2 * T / n / (rho * K.aire)) - V : 0;
    }
    return { alpha: al * DEG, tangage: (gam + al) * DEG, pente: gam * DEG, gaz: max(0, gaz), profondeur: de, poussee: T, trainee: EQ.D, vitesse: V, altitude: alt, volets: vol, train: train, possible: coupe ? false : abs(gam * DEG - nb(o.pente, 0)) < 0.05, masse: masse };
  }

  /* ================================================================== création, lecture des commandes, publication */

  function creer(id, o) {
    var P = AVIONS[id];
    if (!P) throw new Error('avion inconnu : ' + id);
    var K = preparer(P), nc = K.contacts.length, i;
    var a = {
      id: id, nom: P.nom, x: 0, y: 0, z: 0, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 },
      vi: 0, vv: 0, vz: 0, vsol: 0, vs: 0, vmax: P.vitesses.vne, mach: 0, cap: 0, route: 0, tangage: 0, roulis: 0, alpha: 0, beta: 0, pente: 0, g: 1, bille: 0, accel: { x: 0, y: 0, z: 0 },
      altitude: 0, hauteur: 0, regime: 0, tours: 0, charge: 0, poussee: 0, gaz: 0, inverseurs: 0, regimes: P.moteur.x.length > 2 ? [0, 0, 0, 0] : [0, 0],
      volets: 0, train: 1, aerofreins: 0, decrochage: 0, avertisseur: false, survitesse: 0, protege: false, automanette: false, auSol: false, flotte: false,
      roues: [], gouvernes: { aileron: 0, profondeur: 0, direction: 0, roulette: 0 }, compensateur: 0, vitesseRoue: 0,
      carburant: 0, eau: 0, debitEau: 0, ecope: false, fret: 0, masse: P.masse, panne: false, casse: null, piste: null, axe: null, evenements: [], temps: 0, _: null
    };
    for (i = 0; i < K.nRoues; i++) a.roues.push({ contact: false, tasse: 0, x: 0, y: 0, z: 0 });
    a._ = {
      P: P, t: 0, tick: 0, tour: 0, assiste: true, asym: 0, base: 0, verin: P.masse < 5000 ? (id === 'mistral' ? 9 : 6) : P.masse < 30000 ? 3.2 : 2.6,
      c: { tangage: 0, roulis: 0, lacet: 0, pieds: true, direct: false, gaz: 0, freins: 0, volets: 0, train: true, aerofreins: 0, inverse: false, ecope: null, largage: false, figure: null, figures: true, presse: false },
      marche: true, panne: [false, false, false, false], u: new Float64Array(4), n: new Float64Array(4), t1: new Float64Array(4), flotteur: false, yEau: 0, inv: 0,
      X: new Float64Array(4), bl: new Float64Array(nc), bt: new Float64Array(nc), tch: new Uint8Array(nc), che: new Uint8Array(8),
      da: 0, de: 0, dr: 0, roue: 0, trim: 0, solF: 0, gpot: 0, phiC: 0, gamC: 0, gamD: 0, vG: 0, vPhi: 0, vF: 0, mT: 0, mR: 0, mA: 0, mB: 0, reste: 0, aMain: true, nC: 1, nF: 1, altC: 0, g: 1, bille: 0, choc: 0, mSol: 0, nSol: 0, capVol: null,
      tient: false, montee: false, dos: false, cabre: false, figR: false, figP: false, tenue: 0, tTenue: 0, coteR: 1, capRef: null, pres: true, poser: false, neuf: true, surPiste: false, piste: null, typeSol: 'terre', revetement: 'terre',
      penteSol: 0, pl: 0, pt: 0, tAir: 0, tSol: 0, tEau: 0, tEco: 0, auto: 0, plafond: 1, tVne: 0, tG: 0, tCasse: 0, racle: 0, tRacle: 0, decr: false, ecopait: false, largue: false,
      axe: { actif: false, piste: null, cap: 0, ecart: 0, reste: 0, phi: 0, seuil: null, bout: 0, avant: 0, pente: 0 }, ligne: { on: false, fixe: false, x: 0, z: 0, cap: 0, piste: null }, incassable: false, arrondi: false, fA: 0
    };
    return replacer(a, o);
  }

  function orienter(q, cap, tan, rou) {          /* radians ; lacet, puis tangage, puis roulis */
    var y = -cap / 2, x = tan / 2, z = -rou / 2, cy = cos(y), sy = sin(y), cx = cos(x), sx = sin(x), cz = cos(z), sz = sin(z);
    q.x = cy * sx * cz + sy * cx * sz; q.y = sy * cx * cz - cy * sx * sz; q.z = cy * cx * sz - sy * sx * cz; q.w = cy * cx * cz + sy * sx * sz;
  }

  function replacer(a, o) {
    var I = a._, P = I.P, K = P._, i, vit = P.vitesses;
    o = o || {};
    I.assiste = (o.assistance || (I.assiste ? 'assiste' : 'realiste')) !== 'realiste';
    a.assistance = I.assiste ? 'assiste' : 'realiste';
    var g = nb(o.graine, 7) >>> 0; g = Math.imul(g ^ (g >>> 15), 0x2C1B3C6D) >>> 0; g = ((g ^ (g >>> 13)) >>> 0) / 4294967296;
    /* une aile n’est jamais exactement pareille à l’autre : au décrochage réaliste, l’avion part d’un côté */
    I.asym = I.assiste ? 0 : (g < 0.5 ? -1 : 1) * (0.15 + 0.25 * abs(2 * g - 1)) * RAD;
    a.auSol = !!o.auSol; a.flotte = !!o.flotte && !!P.coque;
    a.carburant = borne(nb(o.carburant, P.carburant.depart), 0, P.carburant.max);
    a.eau = borne(nb(o.eau, 0), 0, P.eauMax); a.fret = max(0, nb(o.fret, 0));
    I.base = P.masse - P.carburant.depart; a.masse = I.base + a.carburant + a.eau + a.fret;
    a.volets = P.crans.length > 1 ? borne(nb(o.volets, 0), 0, 1) : 0;
    a.train = P.trainRentrant ? (o.train === undefined ? (a.auSol ? 1 : 0) : borne(+o.train, 0, 1)) : 1;
    a.aerofreins = 0; I.inv = 0;
    I.marche = o.moteur !== false; I.panne[0] = I.panne[1] = I.panne[2] = I.panne[3] = false; a.panne = false; I.flotteur = false; I.yEau = 0;
    a.casse = null; a.evenements.length = 0; a.protege = false; a.automanette = false; a.decrochage = 0; a.debitEau = 0; a.ecope = false;
    a.x = nb(o.x, 0); a.y = nb(o.y, a.auSol || a.flotte ? 0 : 500); a.z = nb(o.z, 0);
    var cap = nb(o.cap, 0) * RAD, pose = a.auSol || a.flotte, V = nb(o.vitesse, pose ? 0 : vit.croisiere * 0.85), gaz = nb(o.gaz, -1);
    a.w.x = a.w.y = a.w.z = 0;
    I.da = I.de = I.dr = I.roue = 0; I.trim = 0;
    if (pose) {
      var hh = a.flotte ? K.hEau : K.hRepos;
      orienter(a.q, cap, a.flotte ? 0.02 : K.tgRepos, 0); a.y += hh;
      a.v.x = sin(cap) * V; a.v.y = 0; a.v.z = -cos(cap) * V;
      if (gaz < 0) gaz = 0;
      /* compensateur réglé pour la montée initiale */
      var td = trimer(a.id, { altitude: a.y, vitesse: 1.35 * vit.vs1, volets: a.volets, pente: 3, masse: a.masse, train: 1 });
      I.trim = td.profondeur * 0.8;
    } else {
      var e = trimer(a.id, { altitude: a.y, vitesse: V, pente: nb(o.pente, 0), volets: a.volets, train: a.train, masse: a.masse, moteur: I.marche });
      orienter(a.q, cap, e.tangage * RAD, 0);
      var gm = e.pente * RAD;
      a.v.x = sin(cap) * cos(gm) * V; a.v.y = sin(gm) * V; a.v.z = -cos(cap) * cos(gm) * V;
      I.de = I.trim = e.profondeur; if (gaz < 0) gaz = e.gaz;
      I.gamC = I.gamD = gm; I.vG = 0;
    }
    a.gaz = gaz; I.c.gaz = gaz;
    for (i = 0; i < 4; i++) {
      var viv = I.marche;
      I.u[i] = !viv ? 0 : P.moteur.genre === 'jet' ? gaz : 0.03 + 0.97 * gaz;
      I.n[i] = P.moteur.genre === 'jet' ? (viv ? 0.22 + 0.78 * pow(gaz, 0.62) : 0.03)
        : viv ? (P.moteur.ralenti + (P.moteur.tours - P.moteur.ralenti) * pow(I.u[i], P.moteur.genre === 'piston' ? 0.45 : 0.3) * 0.92) / P.moteur.tours : 0;
      I.t1[i] = 0;
    }
    for (i = 0; i < 4; i++) I.X[i] = 1;
    for (i = 0; i < I.bl.length; i++) I.bl[i] = I.bt[i] = I.tch[i] = 0;
    for (i = 0; i < 8; i++) I.che[i] = 0;
    var c = I.c;
    c.tangage = c.roulis = c.lacet = 0; c.freins = pose && V < 1 ? 1 : 0; c.volets = a.volets; c.train = a.train > 0.5; c.aerofreins = 0; c.inverse = false; c.ecope = null; c.largage = false; c.figure = null; I.tenue = 0;
    I.solF = pose ? 1 : 0; I.gpot = 0; I.phiC = 0; I.vPhi = I.vF = I.mT = I.mR = I.mA = I.mB = I.reste = 0; I.aMain = true; I.nC = 1; I.altC = a.y; I.tient = !pose && abs(nb(o.pente, 0)) < 0.5; I.montee = false;
    I.dos = I.cabre = I.figR = I.figP = false; I.nF = 1; I.capRef = null; I.g = 1; I.bille = 0; I.mSol = I.nSol = 0; I.capVol = null; I.tick = 0; I.t = nb(o.temps, 0);
    I.poser = pose; I.neuf = true; I.pres = true; I.piste = null; I.typeSol = I.revetement = 'terre'; I.surPiste = false;
    I.plafond = 1; I.penteSol = I.pl = I.pt = 0; I.tAir = pose ? 0 : 10; I.tSol = pose ? 10 : 0; I.tEau = I.tEco = I.auto = I.tVne = I.tG = I.tCasse = I.racle = I.tRacle = 0; I.decr = I.ecopait = I.largue = false;
    I.axe.actif = false; I.axe.piste = null; I.ligne.on = false;
    S.nz = 1; S.vSol = V; S.V = V; S.vi = V * sqrt(densite(a.y) / RHO0); S.ySol = pose ? a.y - (a.flotte ? K.hEau : K.hRepos) : 0; S.nx = S.nz2 = 0; S.ny = 1; S.mer = a.flotte; S.h = pose ? 0 : a.y;
    S.ax = S.az = S.lat = 0; S.nzTot = 1; S.beta = 0; S.X = 1; S.T = pose || !I.marche ? 0 : pousseeTotale(P, K, gaz, V, densite(a.y)); S.regime = I.n[0]; S.tours = I.n[0] * P.moteur.tours; S.charge = I.u[0]; S.vs = decrochageA(a);          /* le pilote automatique part de cette poussée-là, et la lit avant le premier pas */
    S.alpha = 0; S.rho = densite(a.y); S.sig = S.rho / RHO0;
    publier(a);
    return a;
  }

  /* premier contact avec le vrai sol du milieu : posé pile sur ses roues, dans la pente */
  function poserAuSol(a, m, P, K, I) {
    I.poser = false;
    var so = m.sol ? m.sol(a.x, a.z) : null;
    if (!so) return;
    matrice(a.q);
    var cap = atan2(-S.r02, S.r22), fx = sin(cap), fz = -cos(cap), nx = so.nx, ny = so.ny, nz = so.nz;
    if (a.flotte) { a.y = so.y + K.hEau; return; }
    var pl = Math.atan(-(nx * fx + nz * fz) / ny), pt = Math.atan(-(nx * -fz + nz * fx) / ny);
    orienter(a.q, cap, K.tgRepos + pl, -pt);
    a.y = so.y + K.hRepos / ny;
    var v = a.v.x * fx + a.v.z * fz; a.v.y = v * Math.tan(pl);
  }

  function lire(I, c, a) {
    var d = I.c;
    if (!c) return;
    d.tangage = borne(nb(c.tangage, 0), -1, 1); d.roulis = borne(nb(c.roulis, 0), -1, 1); d.lacet = borne(nb(c.lacet, 0), -1, 1);
    d.gaz = borne(nb(c.gaz, d.gaz), 0, 1); d.freins = borne(nb(c.freins, 0), 0, 1); d.volets = borne(nb(c.volets, d.volets), 0, 1);
    if (c.train !== undefined && c.train !== null) d.train = !!c.train;
    d.aerofreins = borne(nb(c.aerofreins, 0), 0, 1); d.inverse = !!c.inverseurs;
    d.ecope = c.ecope === undefined || c.ecope === null ? null : !!c.ecope; d.largage = !!c.largage; d.figure = c.figure || null; d.figures = c.figures !== false; d.presse = !!c.presse; d.amerrir = !!c.amerrir; d.pieds = c.pieds !== false; d.direct = c.direct === true;
    a.gaz = d.gaz;
  }

  /* ce qui n’a pas besoin d’être refait 120 fois par seconde : relief devant l’avion, aide d’axe (tous les 4 petits pas) */
  function guet(a, m, P, K, I) {
    var so = m.sol ? m.sol(a.x, a.z) : SOL_PLAT, haut, vh = sqrt(a.v.x * a.v.x + a.v.z * a.v.z), ax = I.axe;
    S.ySol = so.y; S.nx = so.nx; S.ny = so.ny; S.nz2 = so.nz; S.mer = so.type === 'mer';
    I.surPiste = so.type === 'piste'; a.piste = I.surPiste ? so.piste : null;
    haut = a.y - S.ySol;
    matrice(a.q);
    var fx = -S.r02, fz = -S.r22, l = sqrt(fx * fx + fz * fz) || 1;
    I.pl = Math.atan(-(S.nx * fx + S.nz2 * fz) / (S.ny * l));
    var ici = -(S.nx * a.v.x + S.nz2 * a.v.z) / S.ny;
    I.pres = haut < 30 + K.b + max(0, -a.v.y) * 0.3;
    if (haut < 100 && vh > 8 && m.sol && !a.casse) {
      so = m.sol(a.x + a.v.x * 1.3, a.z + a.v.z * 1.3);
      var devant = (so.y - S.ySol) / 1.3;
      ici = I.solF > 0.5 ? ici : 0.35 * ici + 0.65 * devant;
      /* en Europe, piste droit devant, au bout d’un sol plus bas qu’elle (falaise, talus, vallon) : la descente passe déjà par-dessus, seule compte la pente de la piste */
      if (ax.seuil !== null && ax.avant > 0 && so.y < ax.seuil + max(0, vh * 1.3 - ax.avant) * ax.pente + 2) ici = min(ici, max(0, ax.pente * vh));
      /* et un sol qui retombe vers elle (bosse, terrain plus haut que la piste) ne l’entraîne pas avec lui : il n’aurait plus la place d’arrondir */
      if (ax.seuil !== null && ax.avant > 0) ici = max(ici, min(0, ax.pente * vh));
    }
    I.penteSol += (borne(ici, -12, 12) - I.penteSol) * 0.25;
    aideAxe(a, m, P, K, I);
  }

  function pas(a, c, m, dt) {
    dt = nb(dt, 0);
    if (dt <= 0) return a;
    if (dt > 0.25) dt = 0.25;
    var I = a._, P = I.P, K = P._, n = max(1, Math.ceil(dt * 120 - 0.02)), h = dt / n, i;
    m = m || VIDE;
    lire(I, c, a);
    if (a.effets) { a.carburant = a.effets.carburant; a.frotte = false; }
    if (I.poser) poserAuSol(a, m, P, K, I);
    for (i = 0; i < n; i++) {
      if (I.tick++ % 4 === 0) guet(a, m, P, K, I);
      sousPas(a, m, h);
      var k = min(1, h / 0.05);
      I.g += (borne(S.nzTot, -20, 20) - I.g) * k; I.bille += (borne(-S.ax / 0.16, -1.2, 1.2) - I.bille) * min(1, h / 0.18);
    }
    a.temps = I.t;
    publier(a);
    return a;
  }
  var VIDE = {}, NEUTRE = { tangage: 1, roulis: 1, lacet: 1, lenteur: 0 };

  function publier(a) {
    var I = a._, P = I.P, K = P._, ve = P.vitesses;
    matrice(a.q);
    a.tangage = asin(borne(-S.r12, -1, 1)) * DEG; a.roulis = atan2(-S.r10, S.r11) * DEG;
    var cp = atan2(-S.r02, S.r22) * DEG; a.cap = cp < 0 ? cp + 360 : cp;
    a.vi = S.vi; a.vv = S.V; a.vz = a.v.y; a.vsol = sqrt(a.v.x * a.v.x + a.v.z * a.v.z); a.mach = S.V / son(S.sig);
    if (a.vsol > 1) { cp = atan2(a.v.x, -a.v.z) * DEG; a.route = cp < 0 ? cp + 360 : cp; } else a.route = a.cap;
    a.alpha = S.vi > 3 ? S.alpha * DEG : 0; a.beta = S.vi > 3 ? S.beta * DEG : 0; a.pente = a.vsol + abs(a.vz) > 2 ? atan2(a.vz, a.vsol) * DEG : 0;
    a.g = I.g; a.bille = borne(I.bille, -1, 1); a.accel.x = S.ax || 0; a.accel.y = I.g; a.accel.z = S.az || 0;
    a.altitude = a.y; a.hauteur = max(0, a.y - S.ySol - (S.mer && P.coque ? K.hEau : K.hRepos));
    a.regime = S.regime; a.regimes[0] = I.n[0]; a.regimes[1] = P.moteur.x.length > 1 ? I.n[1] : I.n[0]; if (P.moteur.x.length > 2) { a.regimes[2] = I.n[2]; a.regimes[3] = I.n[3]; } a.tours = S.tours; a.charge = S.charge; a.poussee = S.T; a.inverseurs = I.inv;
    a.vs = S.vs;
    var pose = a.auSol || a.flotte || a.casse;
    a.decrochage = pose ? 0 : borne((1 - S.X) * 1.25 - 0.05, 0, 1);
    a.avertisseur = !pose && a.hauteur > 0.5 && S.vi > 0.4 * S.vs && S.alpha > table5(K.alAlarme, a.volets);
    a.vmax = vitesseLimite(P, S.sig); a.survitesse = borne((S.vi / a.vmax - 1) / 0.15, 0, 1);
    a.gouvernes.aileron = I.da; a.gouvernes.profondeur = I.de; a.gouvernes.direction = I.dr; a.gouvernes.roulette = I.roue;
    a.compensateur = I.assiste ? I.de : I.trim;
    a.vitesseRoue = a.auSol ? a.vsol : a.vitesseRoue * 0.97;
    a.axe = I.axe.piste; a.automanette = I.auto > 0.02 || I.assiste && I.plafond < I.c.gaz - 0.02;
  }

  function decrochageA(a) {
    var P = a._.P, K = P._;
    return sqrt(2 * a.masse * G / (RHO0 * K.S * table5(K.clMax, a.volets) * (a.effets ? a.effets.portance : 1)));
  }
  function panne(a, oui, numero) {
    var I = a._;
    var i, n = I.P.moteur.x.length, k = 0;
    if (numero === undefined || numero === null) for (i = 0; i < 4; i++) I.panne[i] = !!oui; else I.panne[borne(numero | 0, 0, 3)] = !!oui;
    for (i = 0; i < n; i++) if (I.panne[i]) k++;
    a.panne = n > 2 ? k === n : k > 0;
    return a;
  }
  function moteur(a, oui) { a._.marche = !!oui; return a; }
  /* vol libre : ni les g, ni la vitesse, ni un atterrissage dur ne cassent plus l’avion (le relief, l’eau, les arbres, si). Gardé d’un replacer à l’autre ; remis en cours de route, on repart de zéro */
  function incassable(a, oui) { var I = a._; I.incassable = !!oui; I.tG = I.tVne = 0; return a; }
  /* « réaliste » : le copilote aide à l’arrondi. Gardé d’un replacer à l’autre */
  function arrondiAide(a, oui) { a._.arrondi = !!oui; a._.fA = 0; return a; }
  function assistance(a, mode) {          /* changer d’aide en vol, sans à-coup */
    var I = a._, r = mode === 'realiste';
    if (r === !I.assiste) return a;
    I.assiste = !r; a.assistance = r ? 'realiste' : 'assiste';
    if (r) { I.mT = I.mR = 0; I.aMain = false; I.ligne.on = false; I.trim = borne(I.de, -0.55, 0.6); I.asym = I.asym || 0.35 * RAD; }
    else { I.asym = 0; I.phiC = S.phi; I.vPhi = 0; I.gamC = I.gamD = S.gamma; I.vG = 0; I.nC = 1; I.tient = false; I.altC = a.y; I.capRef = I.capVol = null; }
    return a;
  }

  /* l’origine du monde a glissé : rien d’autre dans l’état de vol n’est une position du plan (ligne : celle que l’avion de ligne tient au roulage) */
  function deplacer(a, dx, dz) {
    a.x -= dx; a.z -= dz; a._.ligne.x -= dx; a._.ligne.z -= dz;
    a.roues.forEach(function (r) { r.x -= dx; r.z -= dz; });
    return a;
  }

  GG.sim.vol = {
    AVIONS: AVIONS, creer: creer, replacer: replacer, pas: pas, deplacer: deplacer, trimer: trimer, panne: panne, moteur: moteur, casser: casser, incassable: incassable, arrondi: arrondiAide, assistance: assistance,
    manche: manche, mancheInverse: mancheInverse, effort: effort, effortRoulis: effortRoulis,
    decrochageA: decrochageA, preparer: function (id) { return preparer(AVIONS[id]); }, KT: KT,
    pousseeJet: pousseeJet, dosage: dosage, son: son, trainOnde: trainOnde, vitesseLimite: vitesseLimite, densite: densite
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.vol;
})(typeof self !== 'undefined' ? self : globalThis);
