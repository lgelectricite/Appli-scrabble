/*
 * GGgames — Ciel d’Azur : le pilote automatique et le directeur de vol (pur calcul, sans DOM ni WebGL, testé dans Node).
 *
 *   var p = GG.sim.pilote.creer(id, options)      options : {pistes, autoland, config:'auto'|'manuel', manche:'inclinaison'|'doigt'}
 *   p.engager(bool, a, raison) → bool             false si refusé (raison dans p.refus) ; sans mode choisi, il tient ce que fait l’avion ; raison : ce qu’il dit en se coupant
 *   p.mode({vitesse: m/s | 'auto' | null, cap: deg | null, route: plan | null, altitude: m | null, vz: m/s | null, approche: idPiste | null})
 *                                                 vitesse 'auto' : celles du plan et de l’approche ; null : gaz rendus au joueur
 *                                                 approche : 'nice-04r' (sens choisi tout seul) ou 'nice-04r/22L'
 *   p.joueur(tangage, roulis, lacet, gaz, dt)     à chaque image, les vrais ordres du joueur : c’est ce qui permet de reprendre la main
 *   p.pas(a, milieu, dt, sortie) → sortie         commandes du modèle de vol. N’écrit que ce qu’il commande (gaz si automanette,
 *                                                 volets, train et aérofreins si config 'auto') ; débrayé, ne touche à rien
 *   p.remise(raison) → bool                       remise de gaz ; false s’il n’y a pas d’approche en cours (raison dans p.refus)
 *   p.limites {vitesse:[min, max], vz:[min, max]} ce que l’avion accepte (m/s) : bornes des boutons de la console
 *   p.debraye                                     raison en français s’il a rendu la main, sinon null ; p.alerte : texte à montrer, ou null
 *   p.etat                                        {engage, lateral, vertical, manette, arme:[], ecarts:{…}, message, piste, distance, arret, …}
 *                                                 limite : null | 'puissance' (moteurs à fond : le taux de montée choisi ne tient pas) |
 *                                                 'gaz' (automanette coupée, manette trop basse pour ce taux) |
 *                                                 'bride' (manette du joueur trop haute : près de la vitesse limite, il réduit) |
 *                                                 'sol' (descente choisie trop près du sol) | 'relief' (le relief devant la retient) |
 *                                                 'mach' (vitesse choisie trop grande pour cette altitude) ; mach : celui qu’il vise alors
 *                                                 arret : où l’avion s’arrêtera, en mètres après le seuil ; au-delà du bout de piste, il remet les gaz
 *   p.evenements                                  file vidée par le jeu : {t:'engage'|'debraye'|'capture'|'arme'|'remise'|'pose'|'arret'|'point'|'relief', …}
 *                                                 et 'tour' (trop haut, il refait un tour), 'refus' {txt} (piste inconnue, axe barré ou trop haut : à montrer),
 *                                                 'fin' {nom} (bout du plan, il tourne en attendant), 'nouvelle-approche' {piste} (il se représente de lui-même)
 *   p.deplacer(dx, dz)                            l’origine du monde a glissé : tout ce que le pilote garde recule d’autant
 *
 *   En Europe, la route vient de GG.sim.navigation.locale() : {points, k, piste: 'id/nom'}. k : l’indice du prochain point (à défaut, le pilote cherche sa
 *   branche) ; il ne revient jamais vers un point dépassé. Elle dit aussi altitudes et vitesses, sauf si l’appel en donne d’autres. La piste s’arme d’elle-même
 *   dès qu’elle est dans milieu.pistes et à moins de 60 km. Sans piste au bout, il tourne autour du dernier point. etat.iPoint : l’indice du prochain point
 *   (−1 sans route) ; etat.resteRoute : mètres jusqu’au dernier ; etat.lateral 'ATTENTE' : il tourne. Une piste a sa pente à chaque bout (pentes, 0 : axe barré)
 *   et la distance jusqu’où elle guide (portees) : sous 3 000 m, il ne se pose pas tout seul ; au-delà, c’est le relief qui commande la descente.
 *
 *   p.guide(a, milieu) → g                        directeur de vol, même débrayé (toujours le même objet, relu à chaque image) :
 *        g.actif                                  y a-t-il quelque chose à suivre ?
 *        g.barres {x, y}                          −1…1 ; x > 0 : penchez à droite, y > 0 : levez le nez
 *        g.tangageVise, g.roulisVise              les mêmes en degrés d’assiette ; g.vitesseVisee, g.voletsVises, g.trainVise : conseils
 *        g.ecartLateral, g.ecartVertical          mètres, + = à droite de l’axe / au-dessus du plan ; g.distance : mètres jusqu’au seuil ou au point
 *        g.loc, g.pente                           −1…1, aiguilles d’approche : l’axe est à droite si loc > 0, le plan est au-dessus si pente > 0
 *        g.stable                                 dans les limites d’une approche stabilisée
 *        g.vecteur {x, y, z, cap, pente}          point visé par la trajectoire, à 1 000 m devant ; g.trajet[6] {x, y, z, t} : dans 3, 6 … 18 s
 *        g.vitessePrevue, g.altitudePrevue        dans dix secondes, si rien ne change
 *        g.couloir[9] {on, x, y, z, cap, pente, l, h, d}   cadres à traverser : centre, orientation (degrés), largeur et hauteur, distance (m)
 *   GG.sim.pilote.plan({de, vers, par, avion}) → {nom, approche, depart, points:[{nom, x, z, alt, vitesse}]} ; à donner à p.mode({route: …})
 *   GG.sim.pilote.DEMOS                           trois itinéraires de démonstration, arguments tout prêts pour plan()
 *
 * Principe
 * --------
 * Trois étages. En haut, la trajectoire : quelle inclinaison et quelle vitesse verticale pour rejoindre le cap, la route, l’altitude,
 * l’axe ou le plan de descente. Au milieu, la poussée : celle qui équilibre la traînée et la pente voulues, plus une correction. En
 * bas, les ordres au manche : en « assisté » il suffit de retourner la loi du manche ; en « réaliste » on calcule le braquage qui
 * donne la rotation voulue à partir de la fiche de l’avion (masse, inerties, efficacité des gouvernes), et un terme intégral absorbe
 * ce que la fiche ne dit pas : moteur en panne, givre, gouvernes amoindries. Aucun réglage n’est propre à un avion : tout se déduit
 * de AVIONS[id], de la vitesse et de la masse du moment. Une seule mesure l’est : la longueur de l’arrondi en Europe (ARRONDI).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, G = 9.80665, RHO0 = 1.225, KT = 0.514444;
  var sin = Math.sin, cos = Math.cos, tan = Math.tan, abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min;
  var atan = Math.atan, atan2 = Math.atan2, asin = Math.asin, acos = Math.acos, exp = Math.exp, pow = Math.pow, log = Math.log;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function angle(d) { while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d; }
  function vers(v, c, p) { return v < c ? min(c, v + p) : max(c, v - p); }
  function signe(v) { return v < 0 ? -1 : 1; }
  function hyp(x, z) { return sqrt(x * x + z * z); }
  function table5(t, v) { var x = borne(v, 0, 1) * 4, i = min(3, x | 0); return t[i] + (t[i + 1] - t[i]) * (x - i); }
  /* manche à donner pour obtenir l’effet x quand la course répond en t·(c + (1 − c)·|t|) */
  function retourne(x, c) { var u = abs(x), d = 1 - c, t = (sqrt(c * c + 4 * d * u) - c) / (2 * d); return borne(x < 0 ? -t : t, -1, 1); }

  /* ================================================================== réglages déduits de la fiche */

  function reglages(P) {
    var A = P.assiste || {}, jet = P.moteur.genre === 'jet', m = P.masse, v = P.vitesses;
    var kPhi = nb(A.kPhi, 1.2 * pow(m / 60000, -0.18)), taux = nb(A.tauxRoulis, 14), kGa = nb(A.kGamma, 0.7);
    var R = {
      jet: jet, kPhi: min(kPhi, 1.9), kP: min(nb(A.kP, 3), 7), kGa: min(kGa, 1.1), kAl: min(nb(A.kAlpha, 1.6), 3.4), kQ: min(nb(A.kQ, 4), 9),
      kBe: nb(A.kBeta, 0.8), kR: min(nb(A.kR, 2.2), 5), monte: nb(A.monte, 14), descend: nb(A.descend, 10), incl: nb(A.inclinaison, 40), arrondi: nb(A.arrondi, 4),
      phi: (jet ? 25 : 30) * RAD, p: borne(0.75 * taux, 3.5, 13) * RAD
    };
    R.kChi = borne(0.30 * R.kPhi, 0.16, 0.55);                  /* route → inclinaison */
    R.kY = 0.30 * R.kChi;                                       /* écart à l’axe → route */
    R.kH = borne(0.25 * R.kGa, 0.08, 0.26);                     /* écart d’altitude → vitesse verticale */
    R.kPlan = 1.45 * R.kH;
    R.aV = (jet ? 0.045 : 0.06) * G;                            /* mise en palier : à peine sentie */
    R.kV = jet ? 0.11 : 0.21;
    R.aMax = jet ? 0.75 : 1.0;
    R.vzM = jet ? 15.3 : borne(0.075 * v.vy, 2.5, 9);          /* avion de ligne : 3 000 pieds par minute, tant que les moteurs suivent */
    R.vzD = jet ? 8.5 : borne(0.075 * v.vy, 2.5, 6);
    R.retard = 1.25 / R.kGa;                                     /* temps que met l’avion à prendre une pente (assisté) */
    R.tauPhi = 1 / R.kPhi + 0.4;
    R.dInt = borne(150 * v.vref, 4500, 12500);                  /* distance d’interception de l’axe */
    R.marge = jet ? 300 : 200;                                   /* hauteur gardée au-dessus du relief avant l’axe */
    var q = 0.5 * RHO0 * v.vref * v.vref * P.surface, c = m * G / q, r = P.trainee;          /* la plus forte pente (degrés) qu’il tient au ralenti, tout sorti, sans prendre de vitesse */
    R.raide = asin(borne((q * (r.cx0 + r.volets + r.train + 0.6 * nb(r.aerofreins, 0) + r.induite * c * c) - P.moteur.x.length * pousseeUn(P, 0, v.vref, RHO0)) / (m * G), 0.02, 0.5)) / RAD;
    return R;
  }

  /* ================================================================== moteurs : mêmes courbes que le modèle de vol */

  function pousseeUn(P, gaz, V, rho) {
    var M = P.moteur, sg = rho / RHO0;
    if (M.genre === 'jet') return GG.sim.vol.pousseeJet(M, gaz, V, rho);
    var u = (0.03 + 0.97 * gaz) * (M.genre === 'piston' ? max(0, 1.13 * sg - 0.13) : min(1, pow(sg, 0.7) * 1.06));
    var t0 = M.poussee0 * pow(u, 0.6667) * pow(sg, 0.3333), t = t0, r;
    if (V > 1 && t0 > 0) { r = t0 * V / (M.rendement * M.puissance * max(u, 1e-4)); r *= r; t = t0 / sqrt(sqrt(1 + r * r)); }
    return t - M.moulinet * 0.5 * rho * V * V * PI * M.diametre * M.diametre / 4 * (1 - min(1, u * 1.6));
  }
  function gazPour(P, T, V, rho) {
    var lo = 0, hi = 1, k, m;
    if (pousseeUn(P, 0, V, rho) >= T) return 0;
    if (pousseeUn(P, 1, V, rho) <= T) return 1;
    for (k = 0; k < 12; k++) { m = 0.5 * (lo + hi); if (pousseeUn(P, m, V, rho) < T) lo = m; else hi = m; }
    return 0.5 * (lo + hi);
  }

  /* ================================================================== pistes */

  /* un sens d’une piste ; « vise » : point de toucher visé, en mètres après le seuil (mêmes valeurs que le jeu) */
  function sensPiste(q, s, P) {
    var A = s ? q.b : q.a, B = s ? q.a : q.b, l = hyp(B.x - A.x, B.z - A.z), m = P.masse, v = m > 200000 ? 400 : m > 40000 ? 300 : m > 9000 ? 150 : 90;
    var plan = q.pentes ? q.pentes[s] : l < 800 ? 4 : 3;          /* en Europe, chaque bout a sa pente ; 0 : le relief barre l’axe */
    var cote = !!q.portees && (B.y - A.y) / l > 0.045;          /* une vraie côte, comme les altiports : l’arrondi se fait au moteur, et finit en montant */
    return {
      id: q.id, nom: q.noms[s], aero: q.aero, x: A.x, y: A.y, z: A.z, ux: (B.x - A.x) / l, uz: (B.z - A.z) / l, cap: atan2(B.x - A.x, -(B.z - A.z)),
      lg: l, fin: l + (q.avant ? q.avant[1 - s] || 0 : 0), largeur: q.largeur, surface: q.surface || 'dur', monte: (B.y - A.y) / l, vise: l > 2000 ? v : l > 900 ? min(v, 150) : cote ? 20 : 60, plan: plan, tan: tan(plan * RAD),
      portee: q.portees ? q.portees[s] : undefined, cote: cote,          /* portee : jusqu’où l’axe est dégagé sous le plan (m) ; inconnue sur la Côte d’Azur, où l’on arrive par la mer */
      autre: q.portees && q.pentes && q.pentes[1 - s] && q.portees[1 - s] > 3000 ? q.noms[1 - s] : null          /* l’autre bout, si l’on peut s’y présenter */
    };
  }

  /*
   * Où commence le freinage à fond, en mètres après le seuil, à la vitesse sol v : le bout du plan, puis l’arrondi, qui éteint la descente en t secondes jusqu’à u m/s ;
   * plus le plan est raide, plus il commence haut et s’allonge. En assisté, l’avion s’arrondit d’après le sol : la pente de la piste n’y change presque rien.
   * ARRONDI : ce qu’il faut y ajouter pour tomber juste, en secondes, mesuré sur 3 000 atterrissages dans toute l’Europe : en assisté, en assisté quand on connaît déjà
   * le point où il touchera (toucherPrevu), en réaliste, puis face à une vraie côte, assisté et réaliste. Une piste qui descend en demande un peu plus.
   */
  var ARRONDI = {
    cigale: [3.2, 2.6, 2.6, 2.2, 0.2], mistral: [2.45, 1.6, 2, 1.1, -0.6], pelican: [1.2, 0.6, 0.5, 4.3, -1.7],
    comete: [1.65, 1.5, -0.25, 6, -2.2], zenith: [1.45, 0.2, -1.45, 6, -2.2]
  };
  function arrondi(id, S, i) { return (ARRONDI[id] || ARRONDI.comete)[i] + 35 * max(0, -S.monte); }
  function jusquAuxFreins(id, P, S, v, reel) {
    var A = P.assiste, t = (reel ? 1.02 : 1) * A.arrondi, u = reel ? 0.55 : A.touche, s = reel ? max(0.02, S.tan + S.monte) : S.tan;
    return S.vise * S.tan / s + t * (v * log(v * s / u) - v + u / s) + arrondi(id, S, S.cote ? reel ? 4 : 3 : reel ? 2 : 0) * v;
  }

  /* de combien il peut descendre plus raide que le plan (tangente), tout sorti et moteurs réduits, sans prendre de vitesse */
  function plusRaide(R, S) { return max(0, min(0.14, 0.9 * tan(R.raide * RAD)) - S.tan); }

  /* inclinaison permise au toucher : ni saumon ni nacelle près du sol */
  function rouliSol(P, b) {
    var i, yr = 0, xr = 0, lim = 7 * RAD, M = P.moteur, f = P.forme || {}, r;
    for (i = 0; i < P.roues.length; i++) { r = P.roues[i]; if (abs(r.x) >= xr) { xr = abs(r.x); yr = r.y + nb(r.ecrase, 0); } }
    if (M.genre === 'jet') for (i = 0; i < M.x.length; i++) if (abs(M.x[i]) > xr + 0.5) lim = min(lim, 0.6 * atan2(max(0.3, M.y - 0.65 * M.diametre - yr), abs(M.x[i]) - xr));
    if (f.saumon) lim = min(lim, 0.55 * atan2(max(0.3, f.saumon[0] - yr), 0.5 * b - xr));
    return max(lim, 2.5 * RAD);
  }

  /* une route à soi : le pilote la déplace quand l’origine du monde glisse. « suite » : ce qui reste après chaque point (m) ; « nav » : elle vient d’un plan de navigation, avec son rang k et sa piste */
  function copieRoute(r) {
    var c = {}, l = [], k, i, q, d = 0;
    for (k in r) c[k] = r[k];
    for (i = 0; i < r.points.length; i++) { q = {}; for (k in r.points[i]) q[k] = r.points[i][k]; l.push(q); }
    c.points = l; c.suite = []; c.nav = typeof r.k === 'number' || !!r.piste;
    for (i = l.length - 1; i >= 0; i--) { c.suite[i] = d; if (i) d += hyp(l[i].x - l[i - 1].x, l[i].z - l[i - 1].z); }
    return c;
  }

  /* ================================================================== le pilote */

  function creer(id, o) {
    o = o || {};
    var Vol = GG.sim.vol, P = o.fiche || Vol.AVIONS[id];
    if (!P) throw new Error('avion inconnu\u00a0: ' + id);
    var K = P._ || Vol.preparer(id), R = reglages(P), VT = P.vitesses, C0 = P.crans || [0], nM = P.moteur.x.length, It0 = P.inertie, b = P.envergure, phiSol = rouliSol(P, b), hDecrabe = min(0.26 * b, 1.15 * R.arrondi);
    var opt = { autoland: o.autoland === undefined ? R.jet : !!o.autoland, config: o.config || 'auto', manche: o.manche || 'inclinaison', autofrein: nb(o.autofrein, 0.45), dureteRemise: 1 };

    var p = { id: id, engage: false, debraye: null, refus: null, alerte: null, evenements: [], options: opt };
    p.limites = { vitesse: [1.2 * VT.vs0, 0.93 * VT.vne], vz: R.jet ? [-20.32, 30.48] : P.masse > 9000 ? [-10.16, 12.7] : VT.vy > 45 ? [-17.78, 17.78] : [-7.62, 7.62] };
    var ecarts = { cap: 0, route: 0, altitude: 0, vitesse: 0, axe: 0, plan: 0 };
    var etat = p.etat = {
      engage: false, lateral: 'ARRÊT', vertical: 'ARRÊT', manette: 'MANUEL', arme: [], ecarts: ecarts, message: '', piste: null, distance: 0, arret: 0, point: null, reste: 0,
      vitesse: 0, cap: 0, altitude: 0, vz: 0, volets: 0, train: true, config: opt.config, reprise: 0, limite: null, mach: 0, vent: { de: 0, force: 0 }, iPoint: -1, resteRoute: 0
    };
    /* modes demandés */
    var M = { vitesse: null, cap: null, route: null, altitude: null, vz: null, approche: null, gazManuel: false };
    /* mesures du moment */
    var E = {
      V: 60, vs: 60, chi: 0, psi: 0, phi: 0, tht: 0, gam: 0, al: 0, be: 0, rho: RHO0, q0: 1, pds: 1, part: 1, vivants: nM, Ty: 0, Vf: 0, vsP: 0, chiP: 0, wx: 0, wy: 0, wz: 0, raf: 0, n: 1,
      hw: 0, haut: 0, t: 0, neuf: true, vLim: VT.vne, D: 0, tDispo: 0, tMini: 0, ax: 0, derive: 0, neufD: true, reel: false
    };
    /* consignes calculées */
    var C = { phi: 0, phiR: 0, vz: 0, az: 0, gam: 0, V: 0, gaz: 0.3, volets: 0, train: true, aero: 0, freins: 0, inv: false, lacet: 0, libre: false };
    /* boucles : intégrales, restes, chronos */
    var B = {
      iV: 0, iQ: 0, iP: 0, iR: 0, iG: 0, nC: 1, rG: 0, rP: 0, axf: 0, sens: 0, force: 0, tSat: 0, tInst: 0, tMot: 0, tLent: 0, tHors: 0, tArret: 0, tFin: 0, relief: -1, tRel: 0, yRel: 0, gazMax: 0, gRel: 0,
      descend: false, alt: false, tEng: 0, lie: false, vzC: null, gC: null, bride: false, filet: 0, aeroOui: false, tLim: 0, tVit: 0, tBride: 0, tBas: 0, tDev: 0, vers: false, iF: 0, ns: 0, tSol: 0, iL: 0
    };
    /* approche en cours, route en cours, remise de gaz */
    var Ap = null, Rt = { k: -1, ox: 0, oz: 0, fini: false, guet: 0, attente: null, piste: null, essais: 0, tours: 0, tourne: false }, Rg = { on: false, y0: 0, alt: 0, cap: null, t: 0 };
    /* montée en tournant, quand le relief est trop haut devant */
    var Tm = { on: false, x: 0, z: 0, r: 1, k: 1, v: 0, alt: 0, guet: 0, t: 0, y: 0, lu: 0, n: 0, mini: 0, mieux: 0, bx: 0, bz: 0, br: 1, bk: 1 };
    var pistes = o.pistes || null, W = { x: 0, y: 0, z: 0 };
    /* le joueur */
    var J = { connu: false, t: 0, r: 0, l: 0, gaz: null, bt: 0, br: 0, bg: 0, tenu: 0, tenuG: 0, fondu: 0, ft: 0, fr: 0, fl: 0 };

    function dit(t, x) { x = x || {}; x.t = t; if (p.evenements.length < 40) p.evenements.push(x); }
    function message(t) { if (etat.message !== t) etat.message = t; }

    /* ---------------------------------------------------------------- mesures */

    /* vitesse de décrochage de l’avion d’aujourd’hui avec les volets « vol » */
    function decrochage(vol) { return sqrt(2 * E.pds / (RHO0 * K.S * table5(K.clMax, C0.length > 1 ? vol : 0) * E.portance)); }
    E.portance = 1; E.eT = E.eR = E.eL = 1;

    /* un plan de navigation, une piste dont l’axe est connu, ou un tour sur place : on n’est plus sur la Côte d’Azur d’origine */
    function enEurope() { return !!(M.route && M.route.nav || Tm.on || Rt.attente || Ap && Ap.s.portee !== undefined); }

    function mesurer(a, dt) {
      var ef = a.effets, i, r, ch, t, vv = max(a.vv, 8), regs = a.regimes;
      E.reel = a.assistance === 'realiste';
      E.V = vv; E.vs = max(a.vsol, 1); E.chi = a.vsol > 4 ? a.route * RAD : a.cap * RAD; E.psi = a.cap * RAD; E.phi = a.roulis * RAD; E.tht = a.tangage * RAD;
      E.gam = asin(borne(a.vz / vv, -0.9, 0.9)); E.al = a.alpha * RAD; E.be = a.beta * RAD;
      E.rho = RHO0 * pow(max(0.2, 1 - 2.25577e-5 * a.y), 4.2559); E.q0 = 0.5 * E.rho * K.S * vv * vv; E.pds = a.masse * G;
      E.hw = a.y - K.hRepos; E.haut = a.hauteur; E.n = a.g;
      E.portance = ef ? borne(nb(ef.portance, 1), 0.5, 1) : 1;
      var g = ef && ef.gouvernes;
      E.eT = g ? borne(nb(g.tangage, 1), 0.12, 1) : 1; E.eR = g ? borne(nb(g.roulis, 1), 0.12, 1) : 1; E.eL = g ? borne(nb(g.lacet, 1), 0.12, 1) : 1;
      /* moteurs : qui pousse, et de quel côté */
      E.vivants = 0; E.part = 0; E.Ty = 0;
      for (i = 0; i < nM; i++) {
        r = regs && regs.length > i ? regs[i] : a.regime;
        var vif = P.moteur.genre === 'jet' ? r > 0.17 : r > (P.moteur.genre === 'turboprop' ? 0.5 : 0.2) || nM === 1;
        /* une hélice entraînée par le vent tourne sans tirer */
        if (a.carburant <= 0 || nM === 1 && a.panne) vif = false;
        if (vif) {
          t = ef && ef.moteurs && ef.moteurs[i] ? borne(nb(ef.moteurs[i].poussee, 1), 0, 1.05) : 1;
          E.vivants += t > 0.1 ? 1 : 0; E.part += t / nM;
          if (P.moteur.genre === 'jet') ch = r <= 0.22 ? 0 : pow((r - 0.22) / 0.78, 1 / 0.62);
          else ch = pow(borne((r * P.moteur.tours - P.moteur.ralenti) / ((P.moteur.tours - P.moteur.ralenti) * (0.88 + 0.12 * min(1.2, vv / VT.croisiere))), 0, 1), P.moteur.genre === 'piston' ? 2.22 : 3.33);
          E.Ty += t * pousseeUn(P, borne(ch, 0, 1), vv, E.rho) * P.moteur.x[i];
        } else E.Ty += -0.01 * E.rho * vv * vv * P.moteur.diametre * P.moteur.x[i];
      }
      /* vitesse filtrée : l’inertie dit les variations rapides, l’anémomètre la moyenne. Les rafales ne font pas pomper les gaz. */
      if (E.neuf) { E.Vf = a.vi; E.vsP = a.vsol; E.chiP = E.chi; E.wx = E.wz = 0; E.ax = 0; E.neufD = true; }
      if (enEurope()) {
        /* en virage, la vitesse sol change avec le côté d’où vient le vent, pas celle de l’avion dans l’air : sans cela, il se croirait plus rapide en tournant sur place */
        i = E.wx * cos(E.chi) + E.wz * sin(E.chi); r = E.wx * sin(E.chi) - E.wz * cos(E.chi);
        E.Vf += sqrt(E.rho / RHO0) * (a.vsol - E.vsP - i * E.vs / max(8, E.vs - r) * angle(E.chi - E.chiP)) + (a.vi - E.Vf) * min(1, dt / 4.5);
      } else E.Vf += (a.vsol - E.vsP) + (a.vi - E.Vf) * min(1, dt / 4.5);
      E.vsP = a.vsol; E.chiP = E.chi;
      E.raf += (abs(a.vi - E.Vf) - E.raf) * min(1, dt / 12);
      /* vent : vitesse sol moins vitesse dans l’air */
      if (!a.auSol) {
        var vh = sqrt(max(1, vv * vv - a.vz * a.vz)), pa = E.psi + E.be, k = E.neuf ? 1 : min(1, dt / 2.5);
        E.wx += (a.v.x - vh * sin(pa) - E.wx) * k; E.wz += (a.v.z + vh * cos(pa) - E.wz) * k;
        E.wy += E.neuf ? -E.wy : (a.vz - vv * (cos(E.al) * sin(E.tht) - sin(E.al) * cos(E.phi) * cos(E.tht)) - E.wy) * min(1, dt / 3);          /* l’air qui monte ou descend le long des pentes */
        etat.vent.force = hyp(E.wx, E.wz); etat.vent.de = (atan2(-E.wx, E.wz) * DEG + 360) % 360;
      }
      /* poussée latérale de l’air sur le fuselage : à compenser par un peu d’inclinaison (décrabe, moteur en panne) */
      E.derive += (angle(E.psi - E.chi) - E.derive) * (E.neufD ? 1 : min(1, dt / 5)); E.neufD = false;
      E.ax += (borne(a.accel.x, -0.3, 0.3) - E.ax) * min(1, dt / 0.6);
      /* traînée en ligne droite, puis pentes possibles à plein gaz et au ralenti */
      var cl = E.pds / E.q0, vo = a.volets, tr = P.trainee;
      E.D = E.q0 * (tr.cx0 + tr.volets * vo * sqrt(vo) + tr.train * (P.trainRentrant ? a.train : 1) + tr.aerofreins * a.aerofreins + tr.induite * cl * cl + Vol.trainOnde(P, vv / Vol.son(E.rho / RHO0)));
      E.vLim = Vol.vitesseLimite(P, E.rho / RHO0);
      E.tDispo = pousseeUn(P, 1, vv, E.rho) * nM * E.part; E.tMini = pousseeUn(P, 0, vv, E.rho) * nM * E.part;
      E.neuf = !!(a._ && a._.neuf);          /* avion qu’on vient de poser en vol : le vent n’entre dans sa vitesse sol qu’au premier pas du modèle. Pris pour une accélération, il faisait couper les gaz plusieurs secondes */
    }

    /* ---------------------------------------------------------------- choix de la piste */

    function chercherPiste(a, m) {
      var l = m && m.pistes || pistes, q = String(M.approche).split('/'), i, s, c, best = null, bc = 1e18, S;
      if (!l) return null;
      for (i = 0; i < l.length; i++) for (s = 0; s < 2; s++) {
        if (l[i].id !== q[0] && l[i].aero !== q[0] && l[i].noms[s] !== q[0]) continue;
        if (q[1] && l[i].noms[s] !== q[1]) continue;
        if (l[i].id !== q[0] && l[i].noms[s] !== q[0] && l[i].longueur < (R.jet ? 2000 : P.masse > 9000 ? 900 : 500)) continue;
        S = sensPiste(l[i], s, P);
        /* le chemin le plus court, sans vent arrière */
        var d = -((a.x - S.x) * S.ux + (a.z - S.z) * S.uz), ec = abs(angle(S.cap - E.chi)), dos = E.wx * S.ux + E.wz * S.uz;
        c = hyp(a.x - (S.x - S.ux * R.dInt), a.z - (S.z - S.uz * R.dInt)) + ec * 2500 + max(0, dos - 2) * 6000 + (d < 0 ? 4000 : 0) - S.lg;
        if (c < bc) { bc = c; best = S; }
      }
      return best;
    }

    function solEn(m, x, z) { var s = m && m.sol ? m.sol(x, z) : null; return s ? s.y : 0; }

    /* la piste d’un plan de navigation s’arme d’elle-même : le monde ne la montre qu’à quelques dizaines de kilomètres */
    function guetter(a, m, dt) {
      var l = m && m.pistes || pistes, q, i;
      if (!M.route || !M.route.piste || M.approche || Ap || Rg.on || (Rt.guet -= dt) > 0) return;
      Rt.guet = 1; q = M.route.piste.split('/')[0];
      for (i = 0; l && i < l.length; i++) if (l[i].id === q && hyp(a.x - l[i].a.x, a.z - l[i].a.z) < 60000) { M.approche = M.route.piste; break; }
    }

    function ouvrirApproche(a, m) {
      var S = chercherPiste(a, m);
      if (!S || !S.plan) {
        /* jamais en silence : le jeu montre l’évènement ; la route, elle, continue */
        p.refus = S ? 'Relief dans l’axe de la piste ' + S.nom : 'Piste inconnue'; M.approche = null; dit('refus', { txt: p.refus });
        if (M.route) M.route.piste = null; else if (M.cap === null) M.cap = E.psi * DEG;
        if (M.altitude === null && !M.route) M.altitude = a.y;
        return;
      }
      Ap = { s: S, phase: '', vertical: 'attente', cote: 1, d: 0, c: 0, dv: 0, chi: 0, haut: 0, ev: 0, R: 1500, stable: true, contact: false, dInt: 0, dj: 0, alt: 0, sur: -1e4, tSur: 0, gx: a.x, gz: a.z, dt: 0, attend: 0, ic: 0, cercle: null, place: null, touche: 0, tTouche: 0, barre: false, tBarre: 0, sorti: false, large: false, trop: false, libre: false, droit: 0, montes: 0, rallies: 0, souple: S.portee === undefined ? 1 : borne((R.raide - S.plan) / 3, 0.15, 1), chute: S.portee === undefined ? 0 : plusRaide(R, S), tot: false };
      /* distance d’interception : rapprochée si le relief gêne sous le plan */
      var d = R.dInt, x;
      for (x = 3000; x <= R.dInt + 1500; x += 500) if (S.y + (x + S.vise) * S.tan - solEn(m, S.x - S.ux * x, S.z - S.uz * x) < 110) { d = max(3500, x - 1500); break; }
      Ap.dInt = d; Ap.dj = 0.80 * d; Ap.alt = S.y + (0.92 * d + S.vise) * S.tan;
      situer(a);
      if (M.cap !== null || (M.route && !Rt.fini)) Ap.phase = 'armee';
      else rallier(a, m);
      etat.piste = S.nom; d = S.id + '/' + S.nom;
      if (S.portee !== undefined && Rt.piste !== d) { Rt.piste = d; Rt.essais = Rt.tours = 0; Rt.tourne = false; }
      dit('arme', { quoi: 'approche', piste: S.id, nom: S.nom });
    }
    function rayon(v) { return v * v / (G * tan(0.88 * R.phi)); }

    /* où est l’avion par rapport à la piste */
    function situer(a) {
      var S = Ap.s, dx = a.x - S.x, dz = a.z - S.z;
      Ap.d = -(dx * S.ux + dz * S.uz); Ap.c = -dx * S.uz + dz * S.ux; Ap.dv = Ap.d + S.vise; Ap.chi = angle(E.chi - S.cap);
      Ap.haut = E.hw - (S.y + S.monte * borne(-Ap.d, 0, S.lg)); Ap.ev = E.hw - (S.y + max(0, Ap.dv) * S.tan);
      if (S.cote && !E.reel) Ap.ev += 1.8 * R.arrondi * lisse(900, 250, Ap.d);          /* en côte, l’avion assisté redresse de lui-même, et haut : on vise plus court */
    }

    /* hauteur rattrapable avant d’être sur l’axe, à la distance « dj » : trop haut, on ne se présente pas */
    function hauteurPossible(a) {
      var S = Ap.s, long = max(0, Ap.d - Ap.dj) + abs(Ap.c);
      return a.y - (S.y + (Ap.dj + S.vise) * S.tan) < long * 0.75 * R.vzD / E.vs + (S.portee === undefined ? 0.022 * Ap.dj + 15 : 0.7 * permis(Ap.dj));
    }
    /* peut-on se présenter directement, ou faut-il d’abord s’éloigner pour revenir face à la piste ? */
    function directPossible(a) {
      var r = rayon(E.vs) * 1.05, c = abs(Ap.c), vers = -signe(Ap.c) * Ap.chi, conso;
      if (!hauteurPossible(a)) return false;
      if (vers > 0.15 && vers < 2.9 && r * (1 - cos(vers)) + E.vs * sin(vers) * R.tauPhi * 0.8 - c > 0.12 * r) return false;          /* on couperait l’axe sans pouvoir s’y aligner */
      conso = cos(Ap.chi) < 0 ? r : (c > 2 * r ? 2 * r : sqrt(max(0, 4 * r * c - c * c))) + 0.4 * r * max(0, 1 - 2 * vers);
      return Ap.d > Ap.dj + conso || abs(Ap.chi) < 0.5 && c < 0.2 * Ap.d && Ap.d > 0.42 * Ap.dInt && Ap.ev < 60;
    }
    /* vitesse indiquée d’un tour de piste, le premier cran de volets sorti sur un réacteur */
    function vTour() { return R.jet ? 1.32 * decrochage(C0.length > 1 ? C0[1] : 0) : 1.42 * VT.vref * sqrt(E.pds / (P.masse * G)); }
    /* vitesse indiquée des cercles de descente : lente, pour tourner court, sans toucher à la réserve de vitesse. serre : tout sorti, un avion de ligne tourne deux fois plus court */
    function vCercle(serre) { return serre ? 1.06 * seuilCran(voletsFin()) : 1.08 * plancherLisse(decrochage(R.jet ? C0[1] : 0)); }
    /* ce qu’il sait encore rattraper sur l’axe, à la distance d (m au-dessus du plan) : presque rien quand le plan est aussi raide que sa descente au ralenti */
    function permis(d) { return Ap.s.portee === undefined ? 40 + 0.047 * max(0, d - 0.2 * Ap.dInt) : 28 * Ap.souple + max(0.047 * Ap.souple, 0.95 * Ap.chute) * max(0, d - etabli()); }
    /* … et au sortir d’un cercle, près de la piste, il en garde moins ; trouve : au-dessus du plan, de combien peut descendre un cercle de rayon r qui touche l’axe à d, pour en sortir un peu avant */
    function sortant(d) { return permis(d) * lisse(0.2 * R.dInt, 0.9 * R.dInt, d); }
    function trouve(d, r, k) { r *= 0.28; return r * Ap.s.tan + k * sortant(d + r); }
    /* où l’approche doit être stable : à 130 m de haut, on ne rattrape plus rien */
    function etabli() { return max(0.2 * Ap.dInt, 130 / Ap.s.tan); }
    /*
     * Au milieu des montagnes, un tour de piste passerait au-dessus des crêtes : il resterait trop haut. Un cercle qui touche l’axe, là où la vallée est assez large
     * et assez basse, le ramène sur le plan de descente. Du plus commode au moins commode, le premier que l’on peut rejoindre sans rien heurter. Rend faux s’il n’y en a pas.
     * Le vent n’élargit guère les cercles : il s’incline davantage là où il l’a dans le dos (penche : plus encore, 30° et un peu plus, quand rien d’autre ne tient dans la vallée ; bord : jusqu’où il
     * regarde le sol autour du cercle, en rayons : un peu moins loin en dernier recours).
     */
    function descendreEnTournant(a, m) { return Ap.s.portee !== undefined && Rt.tours < 4 && (cercler(a, m, 1.2) || cercler(a, m, 1.02) || R.jet && (cercler(a, m, 1.05, true) || cercler(a, m, 1.05, true, true) || cercler(a, m, 1, true, true, 1.25))); }
    function cercler(a, m, large, serre, penche, bord) {
      var S = Ap.s, phi = penche ? 30 * RAD : R.phi, v = vCercle(serre) / pow(1 - 2.25577e-5 * (S.y + 500), 2.128), w = hyp(E.wx, E.wz), r = large * max(v * v / tan(0.88 * phi), (v + w) * (v + w) / tan(min(1.06 * phi, 29 * RAD))) / G, d, k, h, y, c, x, z, l = [], q, i, garde = R.jet ? 160 : 110;
      for (d = 0.66 * Ap.dInt; d <= min(S.portee, 2.6 * Ap.dInt); d += 400) for (k = -1; k <= 1; k += 2) {
        x = S.x - S.ux * d - S.uz * k * r; z = S.z - S.uz * d + S.ux * k * r; h = couronne(m, x, z, r, bord) + garde; y = S.y + (d + S.vise) * S.tan;
        if (h > y + trouve(d, r, 0.7)) continue;
        c = hyp(a.x - x, a.z - z) + 2 * max(0, h - y) + 0.6 * abs(d - 1.15 * Ap.dInt) + 0.4 * r * abs(angle(atan2(x - a.x, -(z - a.z)) - E.chi)); for (i = 1; i < 10; i++) c += 40 * max(0, solEn(m, a.x + (x - a.x) * i / 10, a.z + (z - a.z) * i / 10) + 120 - a.y);
        l.push({ x: x, z: z, r: r, k: k, d: d, y: y, bas: max(h, y - 8 - 330 * S.tan), t: 0, c: c, entree: 0, pris: false, sur: 0, lu: 2, garde: garde, serre: serre, phi: min(phi + min(5 * RAD, 0.012 * w), 32 * RAD) });
      }
      l.sort(function (p, q) { return p.c - q.c; });
      for (i = 0; i < l.length && i < 8; i++) {
        q = l[i]; for (k = 0; k < 144; k++) q.bas = max(q.bas, solEn(m, q.x + sin(k * PI / 24) * q.r * (0.92 + 0.08 * (k % 3)), q.z - cos(k * PI / 24) * q.r * (0.92 + 0.08 * (k % 3))) + garde);
        if (q.bas < q.y + trouve(q.d, q.r, 0.8) && entrer(a, m, q)) break;
      }
      if (i >= l.length || i >= 8) return false;
      Rt.tours++; Ap.cercle = q; Ap.phase = 'spirale'; Ap.vertical = 'attente'; Ap.gx = q.x; Ap.gz = q.z; Ap.tSur = 0; Ap.sorti = Ap.tot = false; B.sens = B.force = 0;
      message('Trop haut\u00a0: il descend en tournant'); dit('tour', { quoi: 'descente' });
      return true;
    }
    /*
     * Le chemin jusqu’au cercle q, volé d’avance avec le vent, l’allure et le temps de s’incliner, jusqu’à ce que l’avion y tourne pour de bon : parti du milieu du cercle, il en
     * sort d’abord. q.entree : l’altitude à garder d’ici là, le sol à côté compris (la route prévue n’est jamais exacte). Faux si l’avion devrait trop monter. Revu toutes
     * les deux secondes en chemin : il descend dès que ce qui reste à survoler le permet.
     */
    function entrer(a, m, q) {
      var x = a.x, z = a.z, chi = E.chi, f = E.phi, va = E.V, vc = vCercle(q.serre) * sqrt(max(0.5, cos(f)) * RHO0 / E.rho), t, h, l, v, w, sx = sin(chi), sz = -cos(chi), n = 0;
      q.entree = q.bas;
      for (t = 0; t < 150 && n < 6; t += 2) {
        l = min(0.2 * q.r, 60 + 0.08 * va * t); h = max(solEn(m, x, z), solEn(m, x - sz * l, z + sx * l), solEn(m, x + sz * l, z - sx * l)) + q.garde; q.entree = max(q.entree, h); if (h > a.y + 0.03 * va * t) return false;
        n = surCercle(q, x, z, chi) ? n + 1 : 0;
        w = E.wz * sx - E.wx * sz; v = max(10, E.wx * sx + E.wz * sz + sqrt(max(100, va * va - w * w)));
        f = vers(f, borne(versCercle(x - q.x, z - q.z, chi, q.r, q.k, v, true), -q.phi, q.phi), 1.6 * R.p); va = max(vc / sqrt(cos(f)), va - 0.3);
        chi += 2 * G / v * tan(f); sx = sin(chi); sz = -cos(chi); x += 2 * v * sx; z += 2 * v * sz;
      }
      return true;
    }
    /* il tourne sur ce cercle : à la bonne distance, dans le bon sens, et sans s’en écarter (3° vers le dehors au plus : au-delà il ne fait que passer) */
    function surCercle(q, x, z, chi) { return hyp(x - q.x, z - q.z) < 1.15 * q.r && abs(q.k * angle(atan2(x - q.x, -(z - q.z)) + q.k * PI / 2 - chi) + 0.15) < 0.2; }
    /* le plus haut du sol sous le dernier virage d’un tour de piste, qui déborde du point visé */
    function debord(m, k, dt) {
      for (var S = Ap.s, i = 1, h = -1e4, d, c; i < 4; i++) { d = dt + Ap.R * sin(i * PI / 6); c = k * Ap.R * (1.3 + cos(i * PI / 6)); h = max(h, solEn(m, S.x - S.ux * d - S.uz * c, S.z - S.uz * d + S.ux * c)); }
      return h;
    }
    function rallier(a, m) {
      var S = Ap.s, best = 1e18, k, i, trop;
      Ap.R = rayon(min(E.vs, 1.32 * VT.vref + hyp(E.wx, E.wz))); Ap.attend = 0; Ap.tSur = 0; Ap.cercle = null;
      if (S.portee !== undefined && p.engage && ++Ap.rallies > 5) { Ap.trop = true; return; }          /* on ne tourne pas sans fin sous le même message */
      if (S.portee !== undefined && Ap.rallies > 1) Ap.dj = max(Ap.dj, min(1.18 * Ap.dj, S.portee - 400));          /* trop haut la première fois : il rejoint l’axe plus loin */
      if (directPossible(a)) { Ap.phase = 'interception'; return; }
      Ap.phase = 'eloignement';
      for (k = -1; k <= 1; k += 2) {
        var w = 2.3 * Ap.R * k, dt = Ap.dInt + 1.3 * Ap.R, h = 0, h2 = 0, gx, gz;
        if (S.portee !== undefined) { dt = min(dt, max(S.portee - Ap.R, 0.66 * Ap.dInt + Ap.R)); h2 = debord(m, k, dt); }          /* le tour ne va pas plus loin que la partie dégagée de l’axe */
        gx = S.x - S.ux * dt - S.uz * w; gz = S.z - S.uz * dt + S.ux * w;
        for (i = 0; i <= 10; i++) { h2 = max(h2, solEn(m, gx + (S.x - S.ux * Ap.dInt * 0.8 - gx) * i / 10, gz + (S.z - S.uz * Ap.dInt * 0.8 - gz) * i / 10)); h = max(h, h2, solEn(m, a.x + (gx - a.x) * i / 10, a.z + (gz - a.z) * i / 10)); }
        var c = hyp(gx - a.x, gz - a.z) + max(0, h + R.marge - Ap.alt) * 40 + abs(angle(atan2(gx - a.x, -(gz - a.z)) - E.chi)) * Ap.R;
        if (c < best) { best = c; Ap.cote = k; Ap.gx = gx; Ap.gz = gz; Ap.dt = dt; trop = max(h2, h - 0.15 * Ap.R); }
      }
      /* entre les montagnes, ce tour-là ne ferait que le ramener trop haut : un cercle dans la vallée, ou rien */
      if (S.portee !== undefined && trop + 0.55 * R.marge > S.y + (Ap.dInt + S.vise) * S.tan + permis(Ap.dInt)) {
        if (descendreEnTournant(a, m)) return;
        if (Ap.montes++ > 3 || a.y > hautAutour(a, m) - 80) { Ap.trop = true; return; }
        /* trop bas pour rejoindre ce cercle, après une remise de gaz : il monte d’abord, sur place */
        Ap.phase = ''; Ap.gx = S.x - S.ux * Ap.dInt; Ap.gz = S.z - S.uz * Ap.dInt; Tm.n = 0; while (!essayerTour(a, m)); monterEnTournant(a); Tm.mini = a.y + 250;
      }
      coteVirage(a, m, atan2(Ap.gx - a.x, -(Ap.gz - a.z)));
      if (S.portee !== undefined && Ap.phase === 'eloignement') virageLibre(a, m);
    }
    /* en Europe, le virage vers le tour de piste, volé d’avance : s’il ne passe le relief ni d’un côté ni de l’autre, il continue d’abord tout droit, en montant (Ap.droit : secondes avant de regarder encore) */
    function virageLibre(a, m) {
      var q = { x: Ap.gx, z: Ap.gz }, e = angle(atan2(q.x - a.x, -(q.z - a.z)) - E.chi), k = B.force || B.sens || signe(e), h = brancheVolee(a, m, 0, k, q), g = h < 90 ? brancheVolee(a, m, 0, -k, q) : -1e9;
      if (g > h) { h = g; B.sens = -k; B.force = k * e > 0 ? -k : 0; }
      Ap.droit = h < 90 && hyp(a.x - Ap.s.x, a.z - Ap.s.z) < 15000 && brancheVolee(a, m, E.chi, 0) > h + 20 ? 1 : 0;
    }
    /* de quel côté virer : au plus court, sauf si le relief y est plus haut que ce qu’on peut survoler */
    function coteVirage(a, m, cap) {
      var e = angle(cap - E.chi), v = E.vs, ray = v * v / (G * tan(min(0.88 * R.phi, E.vivants < nM ? 17 * RAD : 1))), best = 1e18, k, i, n, w, h, c, t;
      var pente = borne((E.tDispo - E.D) / E.pds * 0.7 - 0.01, 0, 0.12);
      B.sens = 0; B.force = 0;
      if (abs(e) < 0.7) return;
      for (k = -1; k <= 1; k += 2) {
        w = k * e >= 0 ? abs(e) : 2 * PI - abs(e); n = Math.ceil(w / 0.35); h = 0;
        for (i = 1; i <= n + 2; i++) {
          t = E.chi + k * min(w, i * 0.35); c = max(0, i - n) * 900;          /* deux points de plus tout droit, à la sortie du virage */
          h = max(h, solEn(m, a.x - k * ray * (cos(t) - cos(E.chi)) + sin(t) * c, a.z - k * ray * (sin(t) - sin(E.chi)) - cos(t) * c) + 170 - a.y - pente * (min(w, i * 0.35) * ray + c));
        }
        c = h * 200 + w;
        if (c < best) { best = c; B.sens = k; B.force = k * e < 0 ? k : 0; }
      }
    }
    /* en Europe, sur l’axe mais plus loin que sa partie dégagée : c’est le relief qui commande, pas encore le plan de descente, à moins qu’il ne passe bien au-dessus */
    function loinDansLAxe() { return Ap.s.portee !== undefined && Ap.d > max(Ap.s.portee, 5000) && !Ap.libre; }
    /* altitude de sécurité sur le chemin qui reste jusqu’à l’axe : on ne descend pas dans les vallées pour gagner du temps */
    function securite(a, m, dt) {
      var S = Ap.s, i, n, h = -1e4, d = max(Ap.dj, min(Ap.d, Ap.dInt)), jx = S.x - S.ux * d, jz = S.z - S.uz * d, gx = Ap.gx, gz = Ap.gz, e = Ap.phase === 'eloignement' || Ap.phase === 'spirale';
      Ap.tSur -= dt;
      if (Ap.tSur > 0) return;
      Ap.tSur = 1.5;
      if (S.portee !== undefined && Ap.phase === 'axe') for (Ap.libre = true, i = max(S.portee, 5000); Ap.libre && i < Ap.d; i += 250) Ap.libre = S.y + (S.vise + i) * S.tan - solEn(m, S.x - S.ux * i, S.z - S.uz * i) > 90;
      if (!(Ap.phase === 'axe' && Ap.d < Ap.dInt)) {
        if (!e) { gx = jx; gz = jz; }
        n = S.portee === undefined ? 12 : borne(Math.ceil(hyp(gx - a.x, gz - a.z) / 400), 12, 80);
        for (i = 0; i <= n; i++) h = max(h, solEn(m, a.x + (gx - a.x) * i / n, a.z + (gz - a.z) * i / n));
        if (e) for (i = 1; i <= 10; i++) h = max(h, solEn(m, gx + (jx - gx) * i / 10, gz + (jz - gz) * i / 10));
        if (Ap.phase === 'eloignement' && S.portee !== undefined) h = max(h, debord(m, Ap.cote, Ap.dt));
        x = E.chi; for (i = 1; i <= 5; i++) h = max(h, solEn(m, a.x + sin(x) * E.vs * 7 * i, a.z - cos(x) * E.vs * 7 * i));
        if (Ap.attend && S.portee !== undefined) h = max(h, couronne(m, Ap.place.x, Ap.place.z, Ap.place.r));
      }
      var x = h + (Ap.phase === 'axe' && loinDansLAxe() ? max(140, 0.55 * R.marge) : R.marge * (!e && Ap.d < Ap.dInt && abs(Ap.c) < 1.5 * Ap.R ? 0.55 : 1));
      Ap.sur = Ap.sur < -9000 || x < -9000 || abs(x - Ap.sur) > 15 ? x : Ap.sur;
    }

    /* ---------------------------------------------------------------- trajectoire dans le plan horizontal → inclinaison */

    /* rejoindre puis suivre une droite : e écart à droite (m), chi route par rapport à elle (rad), angle d’interception au plus */
    function suivre(e, chi, large) {
      /* piloté à la main par les barres : des virages plus calmes, une main met plus d’une seconde à suivre */
      var m = p.engage ? 1 : 0.66, v = E.vs, r = rayon(v) * 1.2, c = 1 - max(0, abs(e) - v * sin(min(1.5, abs(chi))) * R.tauPhi * 0.8) / r;
      var x = min(large, R.kY * m * abs(e) / v, c > -1 ? acos(c) : PI);
      x = -signe(e) * x; C.chiV = E.chi + angle(x - chi);
      return borne(v / G * m * (R.kChi * angle(x - chi) - (abs(x) < large * 0.98 ? R.kY * m * sin(chi) : 0)), -1.2, 1.2);
    }
    /* tourner vers une direction : on redresse au moment juste */
    function tourner(err) {
      var v = E.vs, x = abs(err);
      if (B.force) { if (err * B.force > 0) B.force = 0; else { x = 2 * PI - x; err = x * B.force; } }          /* par le long côté, à cause du relief */
      else if (x > 2.6 && B.sens) err = x * B.sens; else B.sens = signe(err);          /* demi-tour : on ne change pas d’avis en route */
      C.chiV = E.chi + err;
      return signe(err) * min(1.2, v / G * R.kChi * (E.reel ? 1 : 1.1) * x, (E.reel ? 0.92 : 0.65) * sqrt(2 * v * R.p * x / G));
    }

    /* ---- en Europe, relief trop haut droit devant : il monte en tournant, du côté le plus bas, et reprend sa route une fois assez haut ---- */

    /* l’altitude qu’il faut ici pour passer ce qui vient, en continuant de monter */
    function besoinDevant(a, m) {
      var l = [], i, j, n, q, x = a.x, z = a.z, L, c, w, s = 0, h = -1e4, loin = 200 * E.vs, g = 0.6 * max(0, (0.96 * E.tDispo - E.D) / E.pds);
      if (Ap && Ap.phase !== 'armee') { if (Ap.phase === 'eloignement') l.push({ x: Ap.gx, z: Ap.gz }); l.push({ x: Ap.s.x - Ap.s.ux * Ap.dInt, z: Ap.s.z - Ap.s.uz * Ap.dInt }); }
      else for (i = Rt.k; M.route && i < M.route.points.length; i++) l.push(M.route.points[i]);
      for (i = 0; i < l.length && s < loin; i++) {
        q = l[i]; L = hyp(q.x - x, q.z - z); n = Math.ceil(L / 350);
        for (j = 1; j <= n && s + L * j / n < loin; j++) { c = x + (q.x - x) * j / n; w = z + (q.z - z) * j / n; h = max(h, max(solEn(m, c, w), solEn(m, c - (q.z - z) / L * 170, w + (q.x - x) / L * 170), solEn(m, c + (q.z - z) / L * 170, w - (q.x - x) / L * 170)) + 160 - g * (s + L * j / n)); }
        s += L; x = q.x; z = q.z;
      }
      return h;
    }
    /*
     * Où tourner ? Un cercle essayé à la fois : à gauche, à droite, un peu en arrière, puis dans les huit directions, là où la vallée est plus large
     * et du côté où l’air monte. Vrai quand tous sont vus ; Tm.bx, Tm.bz, Tm.bk : le meilleur.
     */
    function essayerTour(a, m) {
      var n = Tm.n++, k = n & 1 ? 1 : -1, j = n >> 1, s = sin(E.chi), u = cos(E.chi), r, d = 0, t, x, z, c;
      if (!n) { Tm.v = max(1.05 * plancherV(a) * decrochage(volMontee(a)) / decrochage(a.volets), R.jet ? 0 : 0.98 * VT.vy); Tm.br = 1.25 * rayon(Tm.v / sqrt(E.rho / RHO0) + hyp(E.wx, E.wz)); Tm.mieux = Tm.on ? 25 + tourVole(a, m, Tm.bx = Tm.x, Tm.bz = Tm.z, Tm.br, Tm.bk = Tm.k, 0) : -1e9; }          /* déjà en train de tourner : on ne change que pour nettement mieux */
      r = Tm.br;
      if (j < 3) { x = a.x + r * (k * u - 0.9 * j * s); z = a.z + r * (k * s + 0.9 * j * u); }
      else { t = E.chi + (j - 3) * PI / 4; d = (j < 11 ? 1.2 : 2.8) * r; x = a.x + d * sin(t); z = a.z - d * cos(t); }
      c = tourVole(a, m, x, z, r, k, d) - 4 * j;
      if (c > Tm.mieux) { Tm.mieux = c; Tm.bx = x; Tm.bz = z; Tm.bk = k; }
      return n > 36;
    }
    /* le relief approche : les 37 cercles sont vus en 0,6 s, que l’image soit fluide ou non */
    function chercherTour(a, m, dt) {
      for (var i = max(1, Math.round(60 * dt)); i > 0; i--) if (essayerTour(a, m)) return true;
      return false;
    }
    /* le chemin en cours, volé d’avance (noteChemin) */
    function cheminVole(a, m) {
      var q = Ap && Ap.phase !== 'armee' ? { x: Ap.gx, z: Ap.gz } : M.route && Rt.k >= 0 ? pointRoute(Rt.k) : null;
      return Ap && Ap.droit || !q ? brancheVolee(a, m, E.chi, 0) : brancheVolee(a, m, 0, B.force || (abs(E.phi) > 0.2 ? signe(E.phi) : 0), q, Ap && Ap.phase !== 'armee' ? null : M.route.points.slice(Rt.k + 1));
    }
    function monterEnTournant(a) {
      if (!Tm.on) { Tm.y = a.y; Tm.alt = a.y + 100; Tm.mini = -1e4; message('Relief devant\u00a0: il monte en tournant'); dit('tour', { quoi: 'montee' }); }
      Tm.on = true; Tm.x = Tm.bx; Tm.z = Tm.bz; Tm.k = Tm.bk; Tm.r = Tm.br; Tm.t = Tm.lu = 0;
    }
    /*
     * La note d’un chemin volé d’avance. « bas » : ce qu’il reste au-dessus du sol avec les trois quarts de ce que l’avion sait monter ; « faut » : la part de cette montée
     * qu’il faut pour passer à 30 m du sol. S’il passe largement : « bas ». Sinon de 30 à −200 selon cette part, des trois quarts à tout. S’il touche de toute façon :
     * −1 000, et cinq de plus par seconde gagnée, car on cherchera encore en route.
     */
    function noteChemin(bas, faut, t) { return bas > 30 ? bas : faut < 1 ? 30 - 920 * (faut - 0.75) : 5 * min(t, 150) - 1000; }
    /* un tour de ce cercle, volé d’avance avec le vent et l’air qui monte ou descend le long des pentes (noteChemin, 180 m au plus) */
    function tourVole(a, m, cx, cz, r, k, loin) {
      var x = a.x, z = a.z, y = a.y + 3 * min(0, a.vz), chi = E.chi, f = E.phi, va = Tm.v / sqrt(E.rho / RHO0), g = 0.75 * max(0, (0.96 * E.tDispo - E.D) / E.pds), T = (7 * r + loin) / va, p = min(2, T / 48), i, v, w, sx, sz, h, l, y1 = 1, t = 0, bas = 180, faut = 0;
      for (i = 0; i < 48 && faut < 1; i++) {
        if (i === 12) p = (T - 12 * p) / 36;          /* les premières secondes de près : c’est là que la montagne est */
        w = E.wx * cos(chi) + E.wz * sin(chi); v = max(10, E.wx * sin(chi) - E.wz * cos(chi) + sqrt(max(100, va * va - w * w)));
        f = vers(f, borne(versCercle(x - cx, z - cz, chi, r, k, v), -0.85 * R.phi, 0.85 * R.phi), 0.8 * R.p * p); chi += p * G / v * tan(f); sx = sin(chi); sz = -cos(chi);
        x += p * v * sx; z += p * v * sz; y += p * (g * va + (m.vent ? borne(m.vent(x, y, z, a.temps, W).y, -4, 1) : 0)); y1 += p * g * va; t += p; l = min(0.2 * r, 60 + 0.08 * va * t);          /* à côté aussi, de plus en plus loin : la route prévue n’est jamais exacte */
        h = max(solEn(m, x, z), solEn(m, x - sz * l, z + sx * l), solEn(m, x + sz * l, z - sx * l));
        bas = min(bas, y - h); faut = max(faut, 0.75 * (h + 30 - y + y1) / y1);
      }
      return noteChemin(bas, faut, t);
    }
    function lateralMontee(a, m, dt) {
      var q;
      Tm.t += dt; Tm.lu -= dt;
      if (Tm.lu <= 0) { Tm.lu = 2; Tm.besoin = max(Tm.mini, besoinDevant(a, m)); Tm.alt = max(Tm.alt, Tm.besoin + 40, a.y + 40); }
      if (Tm.t > 150) {
        if (a.y < Tm.y + 12) { Tm.on = false; Rt.attente = { x: Tm.x, z: Tm.z, r: Tm.r, k: Tm.k, v: Tm.v }; M.route = null; Rt.k = -1; Rt.piste = null; M.approche = null; Ap = null; etat.piste = null; M.cap = M.vz = null; M.altitude = a.y; p.refus = 'Relief trop haut pour cet avion'; message(p.refus + '\u00a0: changez de route'); dit('refus', { txt: p.refus }); return cercle(a, Rt.attente, Tm.r, Tm.k); }
        Tm.t = 60; Tm.y = a.y;
      }
      q = Ap && Ap.phase === 'axe' ? { x: Ap.s.x - Ap.s.ux * Ap.dInt, z: Ap.s.z - Ap.s.uz * Ap.dInt } : Ap && Ap.phase !== 'armee' ? { x: Ap.gx, z: Ap.gz } : M.route && Rt.k >= 0 ? pointRoute(Rt.k) : null;
      if (!q || a.y > Tm.besoin && (hyp(q.x - Tm.x, q.z - Tm.z) < 1.3 * Tm.r || abs(angle(atan2(q.x - a.x, -(q.z - a.z)) - E.chi) - 0.1 * Tm.k) < 0.2)) {          /* face à ce point ; s’il est dans le cercle, il ne serait jamais devant */
          Tm.on = false; Tm.guet = -10; B.descend = false; message('Assez haut\u00a0: il reprend sa route'); return C.phi;
      }
      return cercle(a, Tm, Tm.r, Tm.k);
    }

    function pointRoute(k) { return M.route.points[k]; }
    function ouvrirRoute(a) {
      var l = M.route.points, i, best = 1e18, dm = [];
      Rt.fini = false; Rt.attente = null; Rt.ox = a.x; Rt.oz = a.z; Rt.k = 0; B.descend = false;
      if (typeof M.route.k === 'number') {
        /* le rang est donné : droit vers ce point, ou le long de sa branche si l’on en est tout près */
        Rt.k = i = borne(M.route.k | 0, 0, l.length - 1);
        if (i > 0) { var bx = l[i].x - l[i - 1].x, bz = l[i].z - l[i - 1].z, bn = max(1, hyp(bx, bz)), be = abs(-(a.x - l[i].x) * bz + (a.z - l[i].z) * bx) / bn; if (be < 3000 && be < 0.12 * -((a.x - l[i].x) * bx + (a.z - l[i].z) * bz) / bn) { Rt.ox = l[i - 1].x; Rt.oz = l[i - 1].z; } }
        return;
      }
      /* repris en cours de route : la première branche qui passe à peu près ici */
      for (i = 1; i < l.length; i++) {
        var p0 = l[i - 1], p1 = l[i], dx = p1.x - p0.x, dz = p1.z - p0.z, n = max(1, dx * dx + dz * dz), t = borne(((a.x - p0.x) * dx + (a.z - p0.z) * dz) / n, 0, 1);
        dm[i] = hyp(a.x - p0.x - dx * t, a.z - p0.z - dz * t) + abs(angle(atan2(dx, -dz) - E.chi)) * 500; best = min(best, dm[i]);
      }
      if (best < 2500 && hyp(a.x - l[0].x, a.z - l[0].z) > best) for (i = 1; i < l.length; i++) if (dm[i] < best + 800) { Rt.k = i; Rt.ox = l[i - 1].x; Rt.oz = l[i - 1].z; break; }
    }
    function pointSuivant(a) {
      var l = M.route.points, q = l[Rt.k];
      dit('point', { nom: q.nom, i: Rt.k });
      Rt.ox = q.x; Rt.oz = q.z; Rt.k++; B.descend = false;
      if (Rt.k >= l.length) {
        Rt.fini = true; Rt.k = l.length - 1; M.cap = E.psi * DEG; if (M.altitude === null) M.altitude = q.alt;
        if (Ap && Ap.phase === 'armee') { M.cap = null; Ap.phase = ''; }
        else if (M.route.nav) { M.cap = null; Rt.attente = { x: q.x, z: q.z, v: q.vitesse }; message(M.route.piste ? 'Piste encore trop loin\u00a0: il tourne en attendant' : 'Fin du plan de vol\u00a0: il tourne en attendant'); dit('fin', { nom: q.nom }); }
      }
    }
    /* cercle d’attente, par la droite, autour du dernier point */
    function lateralAttente(a, m) {
      var q = Rt.attente, r;
      if (q.n >= 0) {          /* des montagnes plus hautes que lui tout autour : le cercle qui passe le mieux entre elles */
        if (!cercleLibre(a, m, q.n++)) { C.chiV = E.chi; return 0; }
        q.x = Tm.bx; q.z = Tm.bz; q.r = Tm.br; q.k = Tm.bk; q.v = Tm.v; q.n = -1;
      }
      r = q.r || 1.7 * rayon(E.vs);
      if (hyp(a.x - q.x, a.z - q.z) < 0.2 * r) return tourner(angle(E.psi - E.chi));          /* au-dessus du point : tout droit d’abord */
      return cercle(a, q, r, q.k || 1);
    }
    /* tourner autour de q {x, z}, à r mètres, par la droite (k = 1) ou par la gauche (−1). juste : de loin il vise la tangente du cercle, pas son centre ; il y entre sans le couper ni le déborder */
    function versCercle(dx, dz, chi, r, k, v, juste) {
      var d = hyp(dx, dz);
      return borne(k * v * v / (G * r) * lisse(1.8 * r, 1.1 * r, d) + v / G * R.kChi * angle(atan2(dx, -dz) + k * (PI / 2 + max(-1.3, min((d - r) / (0.6 * r), juste ? acos(min(1, r / d)) : 1.45))) - chi), -0.9, 0.9);
    }
    function cercle(a, q, r, k, juste) { C.chiV = E.chi + k * 7; return versCercle(a.x - q.x, a.z - q.z, E.chi, r, k, E.vs, juste); }
    /* le plus haut du sol sur une couronne, de r à « bord » fois r (1,35) (m) */
    function couronne(m, cx, cz, r, bord) {
      var i, t, w, h = -1e4;
      for (i = 0; i < 36; i++) { t = (i >> 1) * PI / 9; w = r * (i & 1 ? bord || 1.35 : 1); h = max(h, solEn(m, cx + sin(t) * w, cz - cos(t) * w)); }
      return h;
    }
    /* de combien tourner avant le point q pour prendre la route du suivant, s */
    function avanceVirage(q, s, cap, v) { return min(rayon(v) * tan(min(abs(angle(atan2(s.x - q.x, -(s.z - q.z)) - cap)), 2.1) / 2) + v * R.tauPhi * 0.9, 0.48 * hyp(s.x - q.x, s.z - q.z)); }
    function lateralRoute(a) {
      var l = M.route.points, q = l[Rt.k], dx = q.x - Rt.ox, dz = q.z - Rt.oz, n = max(1, hyp(dx, dz)), ux = dx / n, uz = dz / n, cap = atan2(dx, -dz);
      var x = a.x - q.x, z = a.z - q.z, reste = -(x * ux + z * uz), e = -x * uz + z * ux, avance = E.vs * 1.0, s = l[Rt.k + 1];
      if (s && !q.survol) {
        avance = min(avanceVirage(q, s, cap, E.vs), max(0.6 * n, 1500));
      }
      Rt.reste = reste; Rt.e = e; Rt.capB = cap; Rt.chi = angle(E.chi - cap);
      if (reste < avance) { pointSuivant(a); if (Rt.fini) return tourner(angle(cap - E.chi)); return lateralRoute(a); }
      ecarts.route = e;
      return suivre(e, Rt.chi, 0.9);
    }

    function lateral(a, m, dt) {
      var f, c;
      if (Ap) situer(a);
      if (Tm.on && !Rg.on) f = lateralMontee(a, m, dt);
      else if (Ap) {
        if (Rg.on) f = lateralRemise(a, m, dt);
        else {
          if (Ap.phase === '') rallier(a, m);
          if (Ap.phase === 'armee') {
            /* cap ou route en cours : l’axe se prend quand le virage tient juste */
            var x = min(abs(Ap.chi), 1.6);
            if (Ap.d > 1500 && Ap.d < 32000 && abs(Ap.chi) < 1.8 && (Ap.c * Ap.chi < 0 || abs(Ap.c) < 80) && (!M.route || Rt.fini || Rt.k >= M.route.points.length - 2) &&
              abs(Ap.c) < 1.2 * rayon(E.vs) * (1 - cos(x)) + E.vs * sin(x) * R.tauPhi * 1.4 + 60) { Ap.phase = 'interception'; M.cap = null; }
          }
          if (Ap.phase === 'eloignement') {
            c = hyp(Ap.gx - a.x, Ap.gz - a.z);
            if (Ap.attend) {
              /* encore trop haut : on tourne sur place en descendant */
              Ap.tAttend += dt;
              /* en Europe, déjà au plus bas que le relief permet : tourner encore ne servirait à rien */
              if (directPossible(a) || Ap.tAttend > 420 || Ap.s.portee !== undefined && Ap.tAttend > 3 && a.y < Ap.sur + 12) Ap.phase = 'interception'; else f = Ap.s.portee === undefined ? Ap.attend * 0.8 * R.phi : cercle(a, Ap.place, Ap.place.r, Ap.attend);          /* près du relief, un cercle que le vent ne déplace pas */
            } else if (directPossible(a)) Ap.phase = 'interception';
            else if (c < 0.7 * Ap.R || Ap.d > Ap.dt - 0.2 * Ap.R && abs(Ap.c) > 1.4 * Ap.R) {
              if (hauteurPossible(a)) Ap.phase = 'interception';
              else { Ap.attend = signe(angle(Ap.s.cap - Ap.cote * 1.57 - E.chi)); Ap.tAttend = 0; c = 1.2 * rayon(E.V + hyp(E.wx, E.wz)); Ap.place = { x: a.x + Ap.attend * c * cos(E.chi), z: a.z + Ap.attend * c * sin(E.chi), r: c }; }
            } else {
              if (Ap.droit > 0 && (Ap.droit -= dt) <= 0) virageLibre(a, m);
              if (Ap.droit > 0) { C.chiV = E.chi; f = 0; } else f = tourner(angle(atan2(Ap.gx - a.x, -(Ap.gz - a.z)) - E.chi));
            }
          }
          if (Ap.phase === 'spirale') {
            /* il quitte le cercle là où il touche l’axe, dès qu’il est assez bas pour retrouver le plan */
            c = Ap.cercle; c.t += dt; c.sur = surCercle(c, a.x, a.z, E.chi) ? c.sur + dt : 0; if (c.sur > 10) c.pris = true;
            if (!c.pris && (c.lu -= dt) <= 0) { c.lu = 2; entrer(a, m, c); }
            if (abs(angle(Ap.s.cap - E.chi) - 0.12 * c.k) < 0.2 && abs(Ap.c) < 0.4 * c.r && Ap.d > 0.5 * Ap.dInt && Ap.ev < 0.85 * sortant(Ap.d)) Ap.phase = 'interception';
            else if (c.t > 1500) Ap.trop = true;
            else f = cercle(a, c, c.r, c.k, true);
          }
          if (Ap.phase === 'interception' || Ap.phase === 'axe') {
            /* étape de base plus ou moins ouverte, pour couper l’axe là où il faut */
            f = suivre(Ap.c, Ap.chi, borne(atan2(abs(Ap.c), Ap.d - 0.92 * Ap.dInt - 0.7 * rayon(E.vs)), Ap.chute && Ap.d > Ap.dInt ? 0.6 + 0.8 * lisse(0.4, 0.7, Ap.ev / permis(Ap.d)) : 0.6, 1.5));          /* haut entre les montagnes : droit vers l’axe, le chemin le plus long */
            if (p.engage && Ap.phase === 'axe' && abs(Ap.c) < 30 && Ap.vertical !== 'arrondi') Ap.ic = borne(Ap.ic - Ap.c * dt * 0.25 * R.kChi * R.kChi * R.kY / G, -0.07, 0.07);          /* moteur en panne : un petit écart qui dure se rattrape */
            else if (Ap.vertical === 'arrondi') Ap.ic *= 1 - min(1, 0.35 * dt);          /* les gaz se réduisent, la dissymétrie aussi */
            f += Ap.ic;
            if (Ap.phase === 'interception') {
              if (abs(Ap.c) < 60 + 0.012 * max(0, Ap.d) && abs(Ap.chi) < 0.16) { Ap.phase = 'axe'; dit('capture', { quoi: 'axe', piste: Ap.s.nom }); }
              else if (p.engage && Ap.d < 0.40 * Ap.dInt && abs(Ap.c) > 0.06 * Ap.d + 60) rallier(a, m);          /* raté : on refait un tour */
            } else if (p.engage && Ap.vertical !== 'arrondi' && (Ap.d > 0.3 * Ap.dInt || Ap.s.portee !== undefined && Ap.d > 0 && Ap.ev > 150) && Ap.ev > permis(Ap.d) && (Ap.d < Ap.dInt || Ap.s.portee !== undefined && Ap.ev > 28 + max(0.054, 0.95 * Ap.chute) * (Ap.d - etabli()) && !Ap.large)) {
              /* décidément trop haut : un tour de plus vaut mieux qu’une remise de gaz à 150 m */
              Ap.vertical = 'attente';
              if (!descendreEnTournant(a, m)) {
                if (Ap.d > Ap.dInt) Ap.large = true;          /* pas la place de tourner : il descend dans l’axe tant qu’il peut */
                else if (Ap.s.portee !== undefined && ++Rt.tours > 2) Ap.trop = true;
                else { dit('tour'); message('Trop haut\u00a0: un tour pour descendre'); rallier(a, m); }
              }
            }
            ecarts.axe = Ap.c;
          }
        }
        etat.distance = max(0, Ap.d);
        if (Ap.trop) { renoncer(a, m); f = undefined; } else if (f === undefined && Ap.phase !== 'armee' && M.route && M.route.nav) f = C.phi;          /* l’approche a commencé : la route ne se déroule plus */
      }
      if (f === undefined) {
        if (M.route && Rt.k < 0) ouvrirRoute(a);
        if (M.route && !Rt.fini) f = lateralRoute(a);
        else if (Rt.attente) f = lateralAttente(a, m);
        else if (M.cap !== null) { ecarts.cap = angle(M.cap * RAD - E.psi) * DEG; f = tourner(angle(M.cap * RAD - E.chi - E.derive)); }          /* la route, corrigée de la dérive moyenne : le nez qui se dandine ne fait pas rouler l’avion */
        else f = 0;
      }
      /* on ne serre pas le virage plus que la vitesse ne le permet, et moins près du sol */
      var lim = min(Ap && Ap.phase === 'spirale' ? Ap.cercle.phi : R.phi, max(0.09, acos(min(1, 1 / max(1.02, pow(a.vi / (1.19 * a.vs), 2))))));
      if (E.vivants < nM) lim = min(lim, 18 * RAD);
      if (B.bride) lim = min(lim, 15 * RAD);
      lim = min(lim, phiSol + max(0, E.haut - 1.5) * 0.35 * RAD);
      var ff = Ap && Ap.vertical === 'arrondi' ? 1 : 0.6;
      B.axf = -atan(E.ax) * ff;                                  /* la poussée latérale se compense à l’inclinaison */
      C.phiR = borne(f + B.axf, -lim, lim);
      C.phi = vers(C.phi, C.phiR, R.p * dt * (1 + 2 * lisse(0.25, 0.05, E.haut / (4 * b))));
    }

    /* l’altitude pour attendre sur place, au-dessus de tout ce qui l’entoure */
    function hautAutour(a, m) {
      var k, h = 0;
      for (k = 0; k < 24; k++) h = max(h, solEn(m, a.x + sin(k * 0.2618) * (k & 1 ? 7000 : 3500), a.z - cos(k * 0.2618) * (k & 1 ? 7000 : 3500)));
      return max(a.y, h + R.marge);
    }
    /* en Europe, il attend la suite en tournant sur place, au-dessus des montagnes */
    function attendre(a, m) { M.altitude = hautAutour(a, m); Rt.attente = { x: a.x, z: a.z, v: 1.42 * VT.vref, n: M.altitude > a.y + 30 ? 0 : -1 }; }
    /* l’autre bout de la piste, s’il est assez long pour cet avion : la partie le sait (p.convient) */
    function autreBout(S) { return S.autre && (!p.convient || p.convient(S.id, S.autre)) ? S.autre : null; }
    /* trois fois trop haut à cause des montagnes : il n’insiste pas, il le dit, et il attend au-dessus d’elles */
    function renoncer(a, m) {
      var S = Ap.s, rate = Ap.rallies > 5;
      M.approche = null; M.route = null; M.cap = M.vz = null; attendre(a, m); Ap = null; Rt.k = -1; Rt.piste = null; etat.piste = null;
      var w = E.wx * S.ux + E.wz * S.uz, f = Rt.fermes || (Rt.fermes = {}); f[S.id + '/' + S.nom] = true;          /* l’autre sens ne se conseille que s’il n’a pas déjà été refusé, et si le vent l’y laisse (à cette hauteur il souffle moitié plus fort qu’au sol) */
      var t = 'Piste ' + S.nom + '\u00a0: ' + (w > 4 ? 'vent arrière, ' : rate ? 'approche manquée, ' : 'trop haut, '), n = autreBout(S) && !f[S.id + '/' + S.autre] && w > -7.5 ? 'essayez l’autre sens' : S.portee < 3000 ? 'posez-vous à la main' : '';
      if (!n) { n = p.ailleurs && p.ailleurs(S.id); n = n && (t + n).length < 40 ? 'choisissez ' + n : 'changez d’aéroport'; }          /* la partie sait où il se poserait (p.ailleurs) ; cinquante signes au plus */
      p.refus = t + n; message(p.refus); dit('refus', { txt: p.refus });
    }

    /* après une remise de gaz : l’axe d’abord, puis le côté dégagé */
    function lateralRemise(a, m, dt) {
      Rg.t += dt;
      if (Ap.s.portee !== undefined) return degager(a, m);
      if (Rg.cap === null && Rg.t > 6 && (a.y - Rg.y0 > 110 || Rg.t > 20 && a.hauteur > 70)) {
        /* une branche de 9 km dans chaque direction : la mer plutôt que la montagne */
        var best = 1e9, k, i, h, c, capA = Ap.s.cap;
        for (k = 0; k < 11; k++) {
          c = capA + (k % 2 ? 1 : -1) * ((k + 1) >> 1) * 30 * RAD; h = 0;
          for (i = 1; i <= 9; i++) h = max(h, solEn(m, a.x + sin(c) * i * 1000, a.z - cos(c) * i * 1000));
          h = h * 3 + k * 14 + (h > Rg.alt - 200 ? 5000 : 0);
          if (h < best) { best = h; Rg.cap = c; B.sens = 0; }
        }
      }
      if (Rg.cap === null) return suivre(Ap.c, Ap.chi, 0.3);
      return tourner(angle(Rg.cap - E.chi));
    }

    /*
     * En Europe, par où s’en aller après une remise de gaz ? Onze directions, une par image, volées d’avance avec la montée dont l’avion est capable : la moins
     * écartée de l’axe parmi celles qui passent bien ; si aucune ne passe, il monte d’abord en tournant, là où la vallée est la plus large.
     */
    function degager(a, m) {
      var k = Rg.k, c, h;
      if (Rg.cercle) return cercle(a, Rg.cercle, Rg.cercle.r, Rg.cercle.k);
      if (Rg.cap !== null) return tourner(angle(Rg.cap - E.chi));
      if (k || Rg.t > 6 && a.hauteur > 45 && (a.y - Rg.y0 > 110 || Rg.t > 12)) {
        Rg.k++;
        if (k < 11) {
          c = Ap.s.cap + (k % 2 ? 1 : -1) * ((k + 1) >> 1) * 30 * RAD; h = brancheVolee(a, m, c, 0) - 5 * k;
          if (!k || h > Rg.mieux) { Rg.mieux = h; Rg.vers = c; }
        } else if (Rg.mieux >= 40) { Rg.cap = Rg.vers; B.sens = 0; }
        else if (cercleLibre(a, m, k - 11)) {
          Rg.cap = Rg.vers; B.sens = 0;
          if (Tm.mieux > Rg.mieux) { Rg.haut = Rg.haut && !R.jet; Rg.cercle = { x: Tm.bx, z: Tm.bz, r: Tm.br, k: Tm.bk }; message('Relief devant\u00a0: il monte en tournant'); dit('tour', { quoi: 'montee' }); }
        }
      }
      return suivre(Ap.c, Ap.chi, 0.3);
    }
    /* le meilleur cercle pour monter d’ici, un essai par image (n : 0, 1, 2…) ; vrai quand tous sont vus */
    function cercleLibre(a, m, n) { Tm.n = n; if (!essayerTour(a, m)) return false; Tm.n = 0; return true; }
    /* virer vers ce cap, ou vers le point q et ceux qui suivent (par la gauche, k < 0, ou la droite, k > 0 ; 0 : au plus court) puis monter tout droit, 6 km en tout, avec le vent (noteChemin, 150 m au plus) */
    function brancheVolee(a, m, cap, k, q, suite) {
      var x = a.x, z = a.z, y = a.y, chi = E.chi, f = E.phi, va = Rg.on || !Ap || Ap.phase === 'armee' ? E.V : max(E.V, vTour() / sqrt(E.rho / RHO0)), g = 0.75 * max(0, (0.96 * E.tDispo - E.D) / E.pds), p = 100 / va, i, v, w, e, sx, sz, l, h, y1 = 1, bas = 150, faut = 0;
      for (i = 0; i < 60 && faut < 1; i++) {
        w = E.wx * cos(chi) + E.wz * sin(chi); v = max(10, E.wx * sin(chi) - E.wz * cos(chi) + sqrt(max(100, va * va - w * w)));
        if (q) {
          if (hyp(q.x - x, q.z - z) < (suite && suite.length ? max(300, avanceVirage(q, suite[0], chi, v)) : 300)) { q = suite && suite.shift(); if (!q) break; }
          cap = atan2(q.x - x, -(q.z - z));
        }
        e = angle(cap - chi); if (e * k < 0) e += 2 * PI * k; else k = 0;
        f = vers(f, borne(v / G * R.kChi * e, -0.85 * R.phi, 0.85 * R.phi), 0.8 * R.p * p); chi += p * G / v * tan(f); sx = sin(chi); sz = -cos(chi);
        x += p * v * sx; z += p * v * sz; y += p * (g * va + (m.vent ? borne(m.vent(x, y, z, a.temps, W).y, -4, 1) : 0)); y1 += p * g * va; l = 60 + 3 * i;
        h = max(solEn(m, x, z), solEn(m, x - sz * l, z + sx * l), solEn(m, x + sz * l, z - sx * l)); bas = min(bas, y - h); faut = max(faut, 0.75 * (h + 30 - y + y1) / y1);
      }
      return noteChemin(bas, faut, p * i);
    }

    /* ---------------------------------------------------------------- trajectoire verticale → vitesse verticale */

    /* piste en côte (altiport) : la hauteur se compte depuis son plan, prolongé vers le bas avant le seuil ; l’avion redresse franchement, puis s’assoit
       le long de la pente comme à une mise en palier. On compte aussi ce qu’il perd avant d’obéir. */
    function surCote() { return E.hw - Ap.s.y + Ap.s.monte * Ap.d; }
    function poserEnCote(a, v) {
      var x = max(0, Ap.s.monte * v - a.vz), h = max(0, surCote() - x * (E.reel ? 0.25 : 0.4) * R.retard), k = 0.6 / R.retard, a0 = (E.reel ? 3.6 : 2.5) * R.aV, l = a0 / (k * k);
      C.az = h < l ? k * k * h : a0;
      return Ap.s.monte * v - min(0.9 + (h < l ? k * h : sqrt(2 * a0 * h - l * a0)), (Ap.s.monte + Ap.s.tan) * v);
    }
    /* aller à une altitude et s’y poser sans dépasser : freinage constant puis approche exponentielle */
    function versAltitude(alt, y, vM, vD) {
      var d = alt - y, x = abs(d), k = R.kH, a0 = R.aV, l = a0 / (k * k), v = x < l ? k * x : sqrt(2 * a0 * x - l * a0), lim = d > 0 ? vM : vD;
      C.az = v < lim ? -signe(d) * (x < l ? k * k * x : a0) : 0;
      ecarts.altitude = d;
      B.alt = x < 12;
      return signe(d) * min(v, lim);
    }

    function vertical(a, m, dt) {
      var vz, h, v, x, alt;
      C.az = 0; C.libre = false;
      if (Rg.on) {
        /* remise de gaz : la pente que donnent les moteurs, sans tirer trop fort */
        /* un avion qui monte mal ne s’en va pas au bout de la mer : à 14 km, l’altitude atteinte suffit */
        if (Rg.cap !== null && a.hauteur > 280 && hyp(a.x - Ap.s.x, a.z - Ap.s.z) > 14000) Rg.alt = min(Rg.alt, a.y + 5);
        alt = Rg.alt; v = (E.tDispo * 0.96 - E.D) / E.pds;
        vz = versAltitude(alt, a.y, E.V * borne(v * 0.85, 0.015, R.jet ? 0.13 : 0.12), R.vzD);
        etat.vertical = B.alt ? 'ALT' : 'REMISE'; etat.altitude = alt;
        if (B.alt && Rg.cap !== null && abs(angle(Rg.cap - E.chi)) < 0.1) finirRemise(a, m);
        C.vz = vz; return limiter(a, m, dt, true);
      }
      if (Tm.on) { C.vz = versAltitude(Tm.alt, a.y, R.vzM, R.vzD); etat.altitude = Tm.alt; etat.vertical = B.alt ? 'ALT' : 'MONTÉE'; return limiter(a, m, dt, false); }
      if (Ap && Ap.phase !== 'armee' || Ap && Ap.phase === 'armee' && Ap.vertical !== 'attente') {
        if (Ap.vertical === 'attente' && Ap.phase === 'axe' && Ap.dv > 0 && !loinDansLAxe()) {
          if (Ap.ev > -(E.vs * Ap.s.tan * 2.2 + 4)) { Ap.vertical = 'plan'; B.iG = 0; dit('capture', { quoi: 'plan', piste: Ap.s.nom }); }
        }
        if (Ap.vertical === 'plan') {
          v = E.vs * cos(Ap.chi); ecarts.plan = Ap.ev;
          B.iG = p.engage ? borne(B.iG - Ap.ev * dt * 0.012, -0.5, 0.5) : 0;
          x = Ap.chute; if (x) x += max(0, min(0.17, tan(R.raide * RAD) * E.V / E.vs) - Ap.s.tan - x) * lisse(0.6, 1, Ap.ev / permis(Ap.d));          /* au-delà de ce qu’il rattrape à l’aise : tout ce que l’avion sait faire */
          var doux = Ap.s.portee === undefined || E.reel ? 1 : lisse(15, 80, surBosse() ? min(Ap.haut, E.haut) : Ap.haut);          /* un talus avant le seuil soulève l’avion assisté : il ne plonge pas pour rattraper le plan, il se pose un peu plus loin */
          vz = -Ap.s.tan * v + borne(-R.kPlan * (p.engage ? 1 : 0.55) * Ap.ev + B.iG, min(-2.6 - 0.02 * E.vs, -x * E.vs) * (0.25 + 0.75 * doux), 2.6);
          vz = borne(vz, -(Ap.s.tan + max(0.055 * Ap.souple, x)) * E.vs, 0.3);
          if (x && B.bride) vz = max(vz, -max(0.5 * Ap.s.tan, (E.D - E.tMini) / E.pds - 0.04) * E.vs);          /* trop vite pour sortir les volets : ralentir passe avant descendre */
          C.az = 0;
          etat.vertical = 'PLAN';
          h = Ap.d < 0 && a.piste ? E.haut : Ap.haut;
          /* arrondi : la descente fond avec la hauteur */
          if (p.engage && jusquAuSol() || !p.engage) {
            var tau = R.arrondi * 1.02, vf = -(0.55 + max(0, h - 0.1) / tau) + Ap.s.monte * v;
            if (Ap.s.cote) { vf = poserEnCote(a, v) > -Ap.s.tan * v + 0.05 ? 1e3 : -1e3; C.az = 0; }
            if (h < 45 && (vf > vz || h < 2) && !surBosse()) { Ap.vertical = 'arrondi'; dit('capture', { quoi: 'arrondi' }); }
          }
        }
        if (Ap.vertical === 'arrondi') {
          h = Ap.d < 30 && a.piste ? E.haut : Ap.haut; v = E.vs * cos(Ap.chi); tau = R.arrondi * 1.02;
          vz = -(0.55 + max(0, h - 0.1) / tau); C.az = -(a.vz - Ap.s.monte * v) / tau * lisse(0, 1.5, h);
          vz = Ap.s.cote ? poserEnCote(a, v) : vz + Ap.s.monte * v; C.libre = true; etat.vertical = 'ARRONDI';
        }
        if (Ap.vertical === 'attente') {
          if (Ap.phase === 'armee') alt = M.altitude !== null ? M.altitude : a.y; else { securite(a, m, dt); alt = max(min(Ap.alt, Ap.phase === 'eloignement' ? 1e9 : Ap.s.y + (max(0, Ap.d) + 0.3 * abs(Ap.c) + Ap.s.vise) * Ap.s.tan), Ap.sur); if (Ap.phase === 'spirale') alt = Ap.cercle.pris ? Ap.cercle.bas : Ap.cercle.entree; else if (Ap.cercle) alt = min(alt, Ap.cercle.bas); }
          vz = versAltitude(alt, a.y, R.vzM, R.vzD * (a.y - alt > 300 ? 1.25 : 1)); etat.altitude = alt; etat.vertical = B.alt ? 'ALT' : a.y < alt ? 'MONTÉE' : 'DESCENTE';
        }
        C.vz = vz;
        return limiter(a, m, dt, Ap.vertical !== 'attente' && !(Ap.d > Ap.s.portee));          /* plus loin que l’axe dégagé, le relief commande encore */
      }
      if (M.route && !Rt.fini && M.altitude === null && Rt.k >= 0) {
        var q = pointRoute(Rt.k), dy = q.alt - a.y, reste = max(300, Rt.reste - 600);
        if (dy < -12 && !B.descend && -dy / reste < 0.036) { if (B.palier === undefined || abs(B.palier - a.y) > 60) B.palier = a.y; alt = B.palier; vz = versAltitude(alt, a.y, 2, 2); }
        else {
          if (dy < -12) B.descend = true;
          B.palier = undefined; alt = q.alt; v = dy < 0 ? borne(E.vs * -dy / reste, 1.5, 1.35 * R.vzD) : R.vzM;
          vz = versAltitude(alt, a.y, v, v);
        }
        etat.altitude = alt; etat.vertical = B.alt ? 'ALT' : dy > 0 ? 'MONTÉE' : 'DESCENTE';
      } else if (M.altitude !== null) {
        alt = M.altitude; etat.altitude = alt;
        /* taux nul, ou qui s’éloigne de l’altitude choisie : on fait ce que dit le taux ; sinon il mène à l’altitude, qui prend le relais.
           Une altitude à moins de 30 m est celle qu’on quitte : elle n’arrête pas la montée. */
        if (M.vz !== null && abs(M.vz) > 0.2 && (alt - a.y) * signe(M.vz) > 30) B.vers = true;
        if (M.vz !== null && !B.vers) { vz = M.vz; ecarts.altitude = alt - a.y; B.alt = false; etat.vertical = 'VZ'; }
        else {
          v = M.vz !== null ? abs(M.vz) : 0;
          vz = versAltitude(alt, a.y, v || R.vzM, v || R.vzD); etat.vertical = B.alt ? 'ALT' : v ? 'VZ' : alt > a.y ? 'MONTÉE' : 'DESCENTE';
          if (B.alt && M.vz !== null) { M.vz = null; B.vers = false; dit('capture', { quoi: 'altitude' }); }
        }
      } else if (M.vz !== null) { vz = M.vz; etat.vertical = 'VZ'; B.alt = false; }
      else { vz = 0; etat.vertical = 'PALIER'; }
      C.vz = vz;
      limiter(a, m, dt, false);
    }

    /* relief devant, puis énergie : on ne demande que ce que l’avion peut tenir */
    function limiter(a, m, dt, finale) {
      var V = E.V, g, gh, gb, vz, i, x, z, h, chi, om, t, q, som;
      /* la consigne ne saute jamais : changer de pente se fait en quelques secondes, à moins d’un dixième de g (un dixième pour un taux choisi) */
      if (B.vzC === null) B.vzC = a.vz;
      if (!finale && !C.libre && C.vz < 0) C.vz = max(C.vz, -max(2.5, sqrt(3 * R.aV * max(0, a.hauteur - 160))));          /* taux de descente fort : on garde de quoi redresser au-dessus du sol */
      var besoin = B.relief && a.vz < 0 ? min(9, 1.3 * a.vz * a.vz / (2 * max(40, a.hauteur - 80)) / R.aV) : 0, urge = max(besoin, B.relief ? 2.2 + 2.8 * lisse(0.02, 0.08, B.gRel) : 2.2);          /* relief lointain : on monte sans secouer ; relief proche : franchement */
      x = !C.libre && !B.relief && etat.vertical === 'VZ' ? 0.1 * G * dt : (C.libre ? 4 : B.relief ? min(urge, max(3, besoin)) : finale ? 1.6 : 1.5) * R.aV * dt; vz = vers(B.vzC, C.vz, x);
      if (abs(vz - C.vz) > 1e-6) C.az = (vz - B.vzC) / dt;
      B.vzC = vz;
      if (finale && !Rg.on) p.alerte = null;          /* sur le plan de descente, celle d’avant n’a plus lieu d’être */
      else {
        B.tRel -= dt;
        if (B.tRel <= 0 && m && m.sol) {
          B.tRel = 0.4; g = -9; som = -1e4; om = G * tan(E.phi) / E.vs; x = a.x; z = a.z; chi = E.chi;
          t = borne(0.55 * E.pds / max(0.05 * E.pds, E.tDispo - E.D), 4, 6.5);          /* moins l’avion monte bien, plus il regarde loin */
          for (i = 1; i <= 11; i++) {
            h = om * t * lisse(0, 0.05, abs(C.phiR));
            /* le virage en cours s’arrêtera à la route voulue : c’est là qu’il faut regarder, pas au bout d’un cercle */
            if (h * (C.chiV - chi) <= 0) h = 0; else if (abs(h) > abs(C.chiV - chi)) h = C.chiV - chi;
            chi += h; x += sin(chi) * E.vs * t; z -= cos(chi) * E.vs * t;
            q = 90 + 7 * i;          /* on regarde aussi à côté : la route prévue n’est jamais exacte */
            h = max(solEn(m, x, z), solEn(m, x + cos(chi) * q, z + sin(chi) * q), solEn(m, x - cos(chi) * q, z - sin(chi) * q)); som = max(som, h); h += Rg.on || Ap && Ap.phase !== 'armee' && !(Ap.d > Ap.s.portee) ? 90 : 140;
            g = max(g, (h - a.y) / (E.vs * t * i));
          }
          B.gRel = B.relief ? max(g, B.gRel - 0.008) : g;          /* on ne relâche pas la montée à chaque creux */
          B.leve = som > a.y - a.hauteur + 30;          /* devant, le sol monte pour de bon. Sinon, bas après l’envol, il ne manque que de la hauteur : rien à dire */
        }
        if (B.gRel * E.vs > vz + 0.3 && B.gRel > -0.05) {
          vz = min(B.gRel * E.vs * 1.15 + 0.5, 0.25 * V); C.az = 0; if (B.gRel > 0) etat.vertical = 'RELIEF';
          if (!B.relief && B.gRel > 0) { B.relief = true; dit('relief'); }
          B.tFin = 4;
          x = B.gRel > (E.tDispo - E.D) / E.pds + 0.02 + (enEurope() ? min(0, E.wy / V) : 0); p.alerte = x && B.leve && !Tm.on ? 'Relief devant\u00a0: virez' : null;
          if (!(x && B.leve) || Tm.on && Tm.t < 12 || !p.engage || Rg.on || a.volets > 0.05 && !(Ap && Ap.phase !== 'armee') && !(M.route && M.route.nav) || a.hauteur < 70 || Ap && (Ap.phase === 'axe' && !loinDansLAxe() || Ap.phase === 'spirale' || Ap.vertical !== 'attente') || !(M.route && M.route.nav && !Rt.fini || Ap && Ap.phase !== 'armee' && Ap.s.portee !== undefined)) { Tm.guet = min(0, Tm.guet + dt); Tm.n = 0; }
          else if ((Tm.guet += dt) > 0.5 && chercherTour(a, m, dt)) { Tm.guet = Tm.n = 0; if (Tm.mieux > 30 || Tm.mieux > cheminVole(a, m)) monterEnTournant(a); else Tm.guet = -1; }
        } else if (B.relief) { if (C.vz < B.gRel * E.vs + 0.3 && !Rg.on && !Ap) { B.tFin = 4; etat.vertical = 'RELIEF'; } else if ((B.tFin -= dt) <= 0) { B.relief = false; p.alerte = null; } }          /* tant que la garde au sol retient l’avion, c’est elle qui commande */
        else p.alerte = null;
      }
      g = asin(borne(vz / V, -0.6, 0.6));
      if (!C.libre) {
        /* plein gaz et trop lent : on monte moins ; ralenti et trop vite : on descend moins */
        var vc = C.V || E.Vf, ind = E.D * (1 / max(0.5, cos(E.phi) * cos(E.phi)) - 1) * 0.5, taux = etat.vertical === 'VZ';
        gh = B.gLibre = (E.tDispo * 0.98 - E.D - ind) / E.pds + (enEurope() ? min(0, E.wy / V) : 0);          /* sous le vent d’une crête, l’air descend : on monte moins qu’on ne croit */
        /* loin de la vitesse voulue : on accélère en montant moins, jamais en plongeant ; près du décrochage, la vitesse passe avant tout */
        /* taux choisi par le joueur : il passe avant la vitesse, comme sur un vrai avion. Les gaz vont à fond, et la vitesse ne cède que si
           les moteurs n’y suffisent pas, jamais en dessous de celle de la meilleure montée. */
        /* la vitesse à garder en montant : la choisie, ou celle de meilleure montée si elle est plus basse ; plus lent que cela, l’avion accélère sans cesser de monter */
        /* en Europe, un relief qui demande presque tout ce que l’avion sait monter : la pente la plus forte, sans prendre de vitesse */
        q = B.relief && enEurope() && B.gRel > 0.6 * gh ? 0 : 0.95 * VT.vy * sqrt(E.pds / (P.masse * G));
        if (taux || B.relief && B.gRel > 0 && !Rg.on && !Ap && !Tm.on) gh = min(gh + (E.Vf - plancherV(a) * 0.98) / (G * 5), max(gh + (E.Vf - min(vc, max(plancherV(a) * 1.02, q))) / (G * 5), 0.4 * max(gh, 0)));
        else gh = min(gh + (E.Vf - plancherV(a) * 0.98) / (G * 5), max(gh + (E.Vf - vc + (Rg.on || Tm.on ? 1 : !R.jet ? 4 : a.volets > 0.04 && !Ap && !montsDevant() ? 3 : 6)) / (G * 5), 0.4 * max(gh, 0)));          /* en tournant près du relief, la vitesse permet de virer court ; volets encore sortis, elle permet de les rentrer */
        if (enEurope()) gh = min(gh, (a.vi - 1.13 * a.vs) / (G * 2) + (a.vi > 1.13 * a.vs ? 1 : 0));          /* une rafale lui ôte sa vitesse : il rend la main sans attendre la moyenne */
        gb = (E.tMini - E.D) / E.pds + (E.Vf - (taux ? a.volets > 0.04 ? 0.97 * VT.vfe : 0.95 * E.vLim : min(vc + (R.jet ? 9 : 6), 0.95 * E.vLim))) / (G * 5);
        if (taux) gh = min(gh, max(0.05, (23 - a.alpha) * RAD));          /* nez à 23 degrés au plus : au-delà de 27 le pilote rend la main */
        if (M.gazManuel && p.engage) gh = min(gh, (E.Vf - 1.22 * a.vs) / (G * 3) + (a.poussee - E.D - ind) / E.pds);
        B.tLim = taux && C.vz > 0.5 && gh < min(C.vz / V, 0.6) * 0.96 ? min(3, B.tLim + dt) : max(0, B.tLim - dt);
        if (g > gh) { g = max(gh, -0.14); C.az = 0; }
        if (!finale && g < gb && g < 0) { g = min(gb, 0); C.az = max(0, C.az); }
        if (E.Vf > 0.99 * E.vLim) g = max(g, 0.02);
        /* ces limites-là aussi arrivent en douceur, sauf quand la vitesse manque vraiment */
        if (B.gC !== null && a.vi > 1.12 * a.vs) g = vers(B.gC, g, urge * R.aV / V * dt);
      }
      B.gC = g;
      if (abs(V * sin(g) - vz) > 0.05) B.vzC = V * sin(g);
      C.gam = g; etat.vz = V * sin(g);
      if (C.libre) B.tLim = B.tVit = 0;
      else B.tVit = taux && !M.gazManuel && C.vz > 0.5 && g > B.gLibre && E.Vf < C.V - 5 ? min(3, B.tVit + dt) : max(0, B.tVit - dt);          /* la pente dépasse ce que les moteurs tiennent : la vitesse baisse. Une accélération normale, elle, ne dit rien */
      q = etat.limite === 'puissance' ? 0.85 : 0.93;          /* on ne dit « moteurs à fond » que s’ils y sont */
      x = B.tLim > 2 || B.tLim > 0 && (etat.limite === 'puissance' || etat.limite === 'gaz') ? C.gaz > q ? 'puissance' : M.gazManuel ? 'gaz' : null : B.tVit > 2 || B.tVit > 0 && etat.limite === 'vitesse' ? 'vitesse' : typeof M.vitesse === 'number' && !Ap && E.vLim < 0.995 * VT.vne && M.vitesse > 0.93 * E.vLim + 1 ? 'mach' : null;
      etat.mach = 0.93 * E.vLim / sqrt(E.rho / RHO0) / Vol.son(E.rho / RHO0);
      if (!x && (B.tBride > 1 || B.tBride > 0 && etat.limite === 'bride')) x = 'bride';
      B.tBas = Rg.on || Ap || C.vz > 0 ? 0 : B.relief && B.gRel < 0.02 && C.vz < -1 && a.hauteur < (B.tBas > 0 ? 320 : 240) ? 4 : max(0, B.tBas - dt);
      if (!x && B.tBas > 0) x = 'sol';          /* un taux de descente choisi trop près du sol. La phrase tient quatre secondes, au lieu de clignoter au gré des collines, et s’en va dès qu’on lui demande de monter ; à cinq cents mètres, en redescendant derrière une montagne, l’avion n’est pas « trop bas » */
      /* plus haut, c’est le relief devant qui retient la descente choisie : on le dit aussi, au bout de deux secondes, et jusqu’à quatre secondes après */
      B.tDev = Rg.on || Ap || C.vz > 0 || M.altitude === null && M.vz === null ? 0 : B.relief && C.vz < -1 && etat.vz > 0.4 * C.vz ? B.tDev > 2 ? 6 : B.tDev + dt : max(0, B.tDev - dt);
      if (!x && B.tDev > 2) x = 'relief';
      if (x !== etat.limite) {
        if (x === 'sol') message('Trop bas\u00a0: l’avion garde 130 m au-dessus du sol');
        else if (x === 'relief') message('Relief devant\u00a0: il descendra après');
        else if (x === 'gaz') message('Gaz trop faibles\u00a0: poussez la manette, ou VITESSE');
        else if (x === 'bride') message('Vitesse limite\u00a0: le pilote réduit les gaz');
        else if (x === 'puissance') message('Moteurs à fond\u00a0: il ne peut pas monter plus vite');
        else if (x === 'vitesse') message('Moteurs à fond\u00a0: la montée passe avant la vitesse');
        else if (x === 'mach') message('L’air est rare ici\u00a0: Mach ' + etat.mach.toFixed(2).replace('.', ',') + ' au plus');
        else message('Pilote automatique engagé');
        etat.limite = x;
      }
    }

    /* ---------------------------------------------------------------- vitesse visée, volets, train */

    /* vitesse sous laquelle on ne descend pas ; l’avion assisté a la sienne, on se cale dessus */
    function plancherLisse(vs1) { return (E.reel ? 1.23 : 1.32) * vs1 / sqrt(max(0.5, cos(E.phi))); }
    /* les volets pour monter en tournant : un réacteur déjà ralenti garde le premier cran, lisse il piquerait pour reprendre de la vitesse */
    function volMontee(a) { return R.jet && a.volets > 0.05 && C0.length > 1 ? C0[1] : 0; }
    function seuilCran(vol) { return (E.reel ? 1.25 : 1.34 - 0.14 * vol) * decrochage(vol) / sqrt(max(0.5, cos(E.phi))); }          /* assez vite pour voler avec ce cran-là */
    /* le premier cran d’un avion de ligne supporte un peu plus, et un peu plus encore le temps de rentrer, sans aller jusqu’à l’alarme (quatre pour cent) ; bloqué par une panne, on ne le force pas */
    function limiteVolets(vol, a) { var ef = a.effets; return (C0.length > 2 && vol <= C0[1] && R.jet && !(ef && ef.volets && ef.volets.fige) ? vol < 0.01 ? 1.035 : 1.02 : 0.97) * VT.vfe; }
    /* assez vite pour passer du cran vol au cran i. Un avion de ligne lourd n’y arriverait jamais : ce que les volets supportent le retient plus bas, et en montée il s’établit encore six mètres par
       seconde dessous. On rentre donc juste avant, avec toujours 15 % de marge sur le décrochage */
    function seuilRentre(i, vol, a) {
      var vs = decrochage(C0[i]) / sqrt(max(0.5, cos(E.phi))), v = i ? seuilCran(C0[i]) : 1.015 * plancherLisse(decrochage(0));
      return R.jet ? min(v, max(1.15 * vs, limiteVolets(vol, a) - 7)) : v;
    }
    /* devant, le sol monte et l’avion le passe de peu : monter d’abord, à petite vitesse, et rentrer les volets ensuite */
    function montsDevant() { return B.leve && B.gRel > -0.03; }
    function plancherV(a) {
      var k = E.reel ? 1.20 : 1.32 - 0.14 * a.volets;
      if (!E.reel && C0.length > 1 && Ap && Ap.phase !== 'armee') k = min(k, max(1.16, 0.965 * VT.vfe / a.vs));          /* en approche, l’avion assisté ralentit assez pour sortir ses volets, même lourd : sans cela, l’avion de ligne plein ne se posait jamais */
      /* assisté, train sorti et gaz réduits : l’avion garde de lui-même une réserve de vitesse pour l’arrondi */
      if (!E.reel && a.train > 0.5 && nb(P.assiste.reserve, 0) > k) k += (P.assiste.reserve - k) * lisse(0.30, 0.15, C.gaz);
      return k * a.vs / sqrt(max(0.5, cos(E.phi)));
    }

    function vApproche() {
      var fin = voletsFin(), vsF = decrochage(fin), S = Ap.s, face = -(E.wx * S.ux + E.wz * S.uz);
      var plus = borne(0.35 * max(0, face) + 1.2 * E.raf, 0, R.jet ? 7 : 4);
      if (E.reel && !R.jet) plus *= lisse(5, 30, Ap.haut);          /* la marge prise pour le vent se rend avant le toucher : sinon un avion léger, nez bas, roulerait longtemps sur sa seule roue avant */
      return max(VT.vref * sqrt(E.pds / (P.masse * G)) * (fin < 0.99 ? 1.03 : 1), 1.24 * vsF) + plus;
    }
    /* un guidage reçu à moins de 3 km de la piste ne suffit pas pour se poser tout seul ; en réaliste, une piste qui descend fort non plus : l’avion y flotte sans fin, ou freine mal */
    function jusquAuSol() { return opt.autoland && !(Ap && (Ap.s.portee < 3000 || Ap.s.portee !== undefined && E.reel && Ap.s.monte < -0.022)); }
    function voletsFin() { var n = C0.length; return n < 2 ? 0 : n > 3 && E.vivants < nM ? C0[E.part < 0.6 ? n >> 1 : n - 2] : C0[n - 1]; }          /* moteur en panne : moins de volets, pour garder de quoi remonter */

    function allure(a) {
      var v = null, n = C0.length, vol = C.volets, train = C.train, d, fait = false, vs1 = decrochage(0);
      if (Rg.on) {
        /* les volets rentrent cran par cran, chacun quand la vitesse suffit pour le suivant ; on n’accélère qu’une fois bien haut */
        v = max(Rg.v || 0, 1.25 * decrochage(a.volets));
        d = n - 1; while (d > 0 && C0[d] > vol + 0.02) d--;
        if (d > 0) {
          var vs = seuilCran(C0[d - 1]);
          if (!(Rg.cercle && R.jet) && (E.vivants < nM ? a.hauteur > 40 : a.y - Rg.y0 > 110)) Rg.haut = true;          /* moteur en panne : la traînée des volets empêche de monter, on les rentre plus tôt */
          if (abs(a.volets - C0[d]) < 0.03 && a.vi > vs && a.vz > -0.5 && (d === n - 1 || Rg.haut)) vol = C0[d - 1];
          if (Rg.haut) v = max(v, 1.04 * vs);
        } else v = max(v, 1.05 * seuilCran(0));
        C.V = v;
        if (P.trainRentrant && (a.vz > 1 && a.hauteur > 12 || a.vz > -0.6 && a.hauteur > 30)) train = false;
        fait = true;
      } else if (Tm.on) { vol = volMontee(a); v = Tm.v + min(4, 1.2 * E.raf); train = P.trainRentrant ? false : train; fait = true; }
      else if (Ap && Ap.phase !== 'armee') {
        d = Ap.d;
        var plan = Ap.vertical !== 'attente', dS = Ap.s.portee === undefined ? Ap.dInt : R.dInt;          /* le relief fait prendre le plan plus près, mais les volets et le train sortent toujours à la même distance */
        var pres = plan || Ap.phase === 'axe' && Ap.ev > -0.35 * d * Ap.s.tan && d < 1.12 * dS;
        if (Ap.chute && (plan && Ap.ev > 60 + 0.02 * d || Ap.phase === 'interception' && d < 1.8 * dS && Ap.ev > 0.5 * permis(d))) Ap.tot = true;          /* bien trop haut : tout sorti, à petite vitesse, il descend deux fois plus raide */
        if (plan && d < 0.74 * dS || Ap.tot && (plan || Ap.phase === 'interception' || Ap.phase === 'axe') || d < 0.5 * dS && Ap.phase === 'axe') { vol = voletsFin(); train = true; v = vApproche(); }
        else if (pres && !(plan && !Ap.sorti && Ap.s.portee !== undefined && Ap.s.tan < 0.06 && Ap.ev < 60 && d > 1.2 * dS)) { Ap.sorti = true; vol = n > 1 ? C0[n >> 1] : 0; train = true; v = max(1.30 * decrochage(vol), vApproche() + 3); }
        else if (Ap.phase === 'spirale' && Ap.cercle.serre) { vol = voletsFin(); train = true; v = vCercle(true); }
        else if (d < 2.2 * dS + 6000 || Ap.phase === 'eloignement' || Ap.phase === 'spirale') { vol = n > 1 && R.jet ? C0[1] : 0; v = Ap.phase === 'spirale' ? vCercle() : vTour(); }
        else v = null;
        fait = true;
      } else if (P.trainRentrant && a.hauteur > 60 && a.vz > -1 && !(Ap && Ap.d < 9000)) train = false;
      if (!fait && a.vi > 1.015 * plancherLisse(vs1) && a.hauteur > 90) vol = 0;
      if (v === null && !Rg.on) {
        v = typeof M.vitesse === 'number' ? M.vitesse : M.route && !Rt.fini && Rt.k >= 0 && nb(pointRoute(Rt.k).vitesse, 0) ? pointRoute(Rt.k).vitesse : Rt.attente && Rt.attente.v || B.vEng || 0.88 * VT.croisiere;
        if (M.route && M.route.nav && M.vitesse === 'auto' && !R.jet && !Rt.fini && Rt.k >= 0) {          /* un avion à hélice monte à sa vitesse de montée, pas à celle de croisière */
          d = pointRoute(Rt.k).alt - a.y; B.grimpe = d > (B.grimpe ? 15 : 60); if (B.grimpe) v = min(v, 1.15 * VT.vy);
        }
      }
      if (!Rg.on) C.V = v;
      /* vitesse demandée au-delà de ce que les volets supportent : ils rentrent cran par cran. Il attendait la vitesse de l’avion lisse, que les volets sortis lui interdisaient : chargé, l’avion de ligne restait à 200 nœuds pour tout le vol */
      if (!fait && vol > 0.01 && a.hauteur > 90 && !montsDevant() && v > limiteVolets(vol, a) && a.volets < vol + 0.03) {
        d = n - 1; while (d > 0 && C0[d] > vol - 0.02) d--;
        if (a.vi > seuilRentre(d, vol, a)) vol = C0[d];
      }
      /* trop vite pour sortir un cran ? le premier supporte un peu plus. En assisté, l’avion refuse de voler moins vite tant qu’il est lisse. */
      B.bride = false;
      if (E.reel && Ap && (Ap.contact || Ap.vertical === 'arrondi' && a.roues[0].contact) && !P.trainee.aerofreins) vol = 0;          /* sans aérofreins, les volets rentrent dès qu’une roue touche : sur une piste qui descend, l’avion flotterait encore et ne freinerait pas */
      if (vol > a.volets + 0.01 && a.vi > (a.volets < 0.02 ? 1.035 : 0.97) * VT.vfe) { B.bride = a.volets < 0.02; vol = min(vol, a.volets > 0.02 ? max(C.volets, 0) : 0); }
      else if (vol > C0[1] && a.vi > 0.97 * VT.vfe) vol = C0[1];
      C.volets = vol; C.train = P.trainRentrant ? train : true;
      /* protections : jamais trop près du décrochage, ni au-delà des limites des volets et de la cellule */
      if (abs(a.volets - vol) < 0.03 || a.volets !== B.volP) B.volT = a.temps;
      B.volP = a.volets; d = a.temps - B.volT > 6;          /* demandés et immobiles : volets bloqués, on viendra plus vite */
      if (B.bride) C.V = min(C.V, 1.01 * VT.vfe);          /* il attend d’avoir assez ralenti pour le premier cran */
      if (opt.config !== 'auto' || a.volets < vol - 0.02 || !fait || !E.reel) C.V = max(C.V, plancherV(a) * (d ? 1.045 : 1.01));
      C.V = min(C.V, a.volets > 0.04 || C.volets > 0.04 ? limiteVolets(C.volets, a) : 0.93 * E.vLim);
      ecarts.vitesse = C.V - E.Vf; etat.vitesse = C.V; etat.volets = vol; etat.train = C.train;
    }

    /* ---------------------------------------------------------------- automanette */

    /* au-dessus d’une bosse, ou d’un terrain plus haut que la piste où l’on va : gaz faibles, l’avion assisté s’y poserait, ou plongerait derrière elle */
    function surBosse() { return !E.reel && Ap.s.portee !== undefined && Ap.d > (Ap.s.cote ? 120 : 40) && Ap.haut > E.haut + 3; }

    function manette(a, dt) {
      var e = C.V - E.Vf, m = a.masse, T, g, lim, cphi = max(0.6, cos(E.phi)), aC = borne(R.kV * e, -R.aMax, R.aMax), dA = E.q0 * nb(P.trainee.aerofreins, 0), toutA = min(1, 1.2 * E.pds / E.q0), manque,          /* toutA : ils cassent la portance, moins loin quand l’avion va vite */
        filet = !E.reel && nb(P.assiste && P.assiste.automanette, 0) && Ap && Ap.vertical === 'plan' && E.haut < P.assiste.automanette + 25;
      if (Ap && Ap.vertical === 'arrondi') {
        /* gaz réduits pendant l’arrondi : d’un coup de main en réaliste, franchement en assisté (c’est le signal que l’avion attend) */
        if (Ap.s.cote && surCote() > 1.5) {          /* en côte, il faut des gaz jusqu’en haut de l’arrondi ; la vitesse, elle, fond avec la hauteur */
          e = 1.17 * a.vs + max(0, C.V - 1.17 * a.vs) * lisse(0, 14, surCote()) - E.Vf;
          C.gaz = vers(C.gaz, gazPour(P, (E.D + E.pds * sin(max(0, 0.5 * (C.gam + E.gam))) + 0.14 * m * e) / nM, E.V, E.rho), dt * 0.8); C.aero = 0; etat.manette = 'VITESSE'; return;
        }
        lim = E.reel ? lisse(0.4, 2.0 * R.arrondi, Ap.d < 30 ? E.haut : Ap.haut) : 0;
        C.gaz = vers(C.gaz, min(C.gaz, B.gazFin * lim), dt * 0.5); C.aero = 0; etat.manette = 'RALENTI';
        return;
      }
      /* la montée manque de puissance : le retard que l’automanette gardait d’une descente se vide en une seconde ou deux (sinon elle resterait à 85 %),
         sans saut : au ras de la limite, la manette battrait */
      if (B.tLim > 0 && B.iV < 0) B.iV *= 1 - min(1, dt);
      T = E.D + E.D * (1 / (cphi * cphi) - 1) * 0.5 + E.pds * (etat.vertical === 'VZ' && C.vz > 0.5 ? max(sin(C.gam), min(0.6, min(C.vz, a.vz + 8) / E.V)) : sin(C.gam + borne(E.gam - C.gam, -0.02, 0.02) * 0.5)) + m * aC + B.iV;          /* montée choisie : les gaz de la montée demandée, pas de celle qu’on a déjà */
      /* les aérofreins qu’il a sortis pour ralentir ne se compensent pas avec des gaz : il pousserait contre eux, les rentrerait, couperait, les ressortirait, et la
         manette battrait sans fin (vidéo du joueur, 29/12/2026) */
      if (!filet && dA > 0) T -= dA * min(a.aerofreins, C.aero);
      manque = dA > 0 ? (E.tMini - T) / dA : 0;          /* ce qu’il faut d’aérofreins quand le ralenti ne suffit pas */
      g = E.part > 0.02 ? gazPour(P, T / (nM * E.part), E.V, E.rho) : 0;
      /* bien plus lent que la vitesse choisie, juste après le décollage : tous les gaz, sinon la montée demandée attend. Seulement là : au ras de la limite, la manette tremblerait */
      if (B.tLim > 0 && etat.vertical === 'VZ' && C.vz > 0.5) g += (1 - g) * min(1, B.tLim) * lisse(3, 8, (typeof M.vitesse === 'number' ? M.vitesse : C.V) - E.Vf);
      /* remise de gaz : tout, puis de quoi tenir la vitesse une fois qu’elle est là. Peu à peu : d’un coup, la manette battait entre 30 et 100 % à chaque seconde */
      if (Rg.on && !B.alt) { g += (1 - g) * (Rg.t < 1.5 ? 1 : lisse(C.V + 11, C.V + 5, E.Vf)); etat.manette = 'POUSSÉE'; } else etat.manette = g <= 0.001 ? 'RALENTI' : 'VITESSE';
      /* gaz en butée ou imposés : l’intégrale ne se charge pas (sauf si des aérofreins qui répondent font le travail : en panne, elle se chargerait pour rien) ; dans le mauvais sens, elle se vide toujours */
      if (B.iV * e < 0 || !(g >= 1 && e > 0) && !(g <= 0 && e < 0 && !(B.aeroOui && manque < toutA && a.aerofreins > 0.9 * C.aero - 0.05)) && abs(e) < 8 && etat.manette !== 'POUSSÉE') B.iV = borne(B.iV + 0.25 * R.kV * R.kV * e * m * dt, -0.12 * E.pds, 0.12 * E.pds);
      /* en assisté, sous 130 m et gaz faibles, l’avion prend la main pour se poser : on reste juste au-dessus de ce seuil tant qu’il
         faut tenir le plan, avec au besoin un filet d’aérofreins (avion léger, vent de face) */
      B.filet = 0;
      if (filet && g < 0.352) {
        var dC = dA, tenu = Ap.s.tan * E.vs < 0.062 * E.V || E.haut < 65 && surBosse();          /* sur un plan raide, la descente qu’il prend de lui-même ne gêne pas : garder des gaz ferait seulement prendre de la vitesse */
        if (dC > 0) B.filet = borne((pousseeUn(P, tenu ? 0.352 : max(g, a.gaz), E.V, E.rho) * nM * E.part - T) / dC + a.aerofreins, 0, 0.7);
        if (tenu && (g > 0.2 && E.Vf < C.V + 4 || dC > 0)) g = 0.352;
      }
      if (Ap && Ap.vertical === 'plan' && E.haut < 5 * R.arrondi && surBosse()) g = max(g, 0.34);
      lim = dt * (Rg.on || B.relief ? 0.8 : R.jet ? 0.22 : 0.35);
      C.gaz = vers(C.gaz, g, lim); B.gazFin = C.gaz;
      /* aérofreins : seulement si le ralenti ne suffit pas */
      if (P.trainee.aerofreins > 0) {
        /* ils cassent la portance : sortis peu à peu, et moins loin quand l’avion va vite, personne ne décolle de son siège */
        if (B.aeroOui ? manque < 0.02 || E.haut < 120 || C.gaz > 0.12 || Rg.on : false) B.aeroOui = false;
        else if (!B.aeroOui && e < -6 && C.gaz < 0.03 && manque > 0.05 && E.haut > 170 && !Rg.on) B.aeroOui = true;
        C.aero = vers(C.aero, B.aeroOui ? borne(manque, 0, toutA) : B.filet, (Rg.on ? 0.8 : 0.16) * dt);
      }
    }

    /* ---------------------------------------------------------------- ordres au manche */

    /* en dessous de 5 % de course, l’avion assisté croit le manche lâché : les tout petits ordres sont donnés par petites touches */
    function touches(x, seuil, haut, bas, dt, cle) {
      if (x > seuil || x < -seuil) { B[cle] *= 0.9; return x; }
      B[cle] += x * dt;
      var s = B[cle] > 0 ? haut : bas;
      B[cle] = borne(B[cle] - s * dt, -0.05, 0.05);
      return s;
    }

    function ordresAssistes(a, s, dt) {
      var x = C.gam, h = E.haut, lim, r, g, f = Ap && Ap.vertical === 'arrondi' && !(Ap.s.cote && surCote() > 1);
      if (f) { s.tangage = borne((C.vz - a.vz) * 0.22, 0, 0.27); if (s.tangage < 0.052) s.tangage = 0; } else {
        /* l’avion met un moment à prendre sa pente : on demande un peu en avance */
        g = x + (Ap && Ap.vertical === 'arrondi' ? 0.6 * (C.az - G * (E.n * cos(E.phi) - cos(E.gam))) : C.az) / E.V * R.retard;          /* en côte, au ras du sol, il a de l’élan : on retient ce qu’il a déjà pris */
        var u = 0.0503, hp = R.monte * RAD * u * (0.6 + 0.4 * u), hd = -R.descend * RAD * u * (0.6 + 0.4 * u);
        if (g < hp && g > hd) g = touches(g, 1, hp, hd, dt, 'rG');
        s.tangage = retourne(g / ((g > 0 ? R.monte : R.descend) * RAD), 0.6);
        if (Ap && Ap.vertical === 'plan' && h < 1.8 * P.assiste.arrondi && surBosse()) s.tangage = max(s.tangage, 0.101);          /* au ras de la bosse, manche rendu ou poussé, il croirait qu’on veut s’y poser */
      }
      lim = min(R.incl * RAD, max(acos(1 / max(1.03, pow(a.vi / (1.12 * a.vs), 2))), 10 * RAD)); lim = min(lim, (5 + h * 46 / b) * RAD);
      r = borne(C.phi / lim, -0.95, 0.95);
      s.roulis = touches(r, 0.0503, 0.0503, -0.0503, dt, 'rP');
      /* l’avion assisté se décrabe de lui-même, mais de très haut : un soupçon de palonnier le fait patienter jusqu’aux derniers mètres */
      s.lacet = f && h > hDecrabe || Ap && Ap.vertical === 'plan' && h < 0.3 * b ? (E.wx * cos(E.psi) + E.wz * sin(E.psi) > 0 ? 0.101 : -0.101) : 0;
    }

    /* rotation voulue → braquage, d’après la fiche de l’avion */
    function ordresReels(a, s, dt) {
      var V = E.V, gV = G / V, q0 = E.q0, w = a.w, pR = -w.z, qR = w.x, rR = -w.y, fi = 0.75 + 0.25 * a.masse / P.masse, fr = 0.45 / dt;
      var It = It0.tangage * fi, Ir = It0.roulis * fi, Il = It0.lacet * fi, cphi = cos(E.phi), ct = cos(E.tht), tg = P.tangage, vol = a.volets, hs = max(0, a.hauteur + K.hRepos) / b;
      var va = a.vs * sqrt(P.charge.max), dur = a.vi > va ? pow(va / a.vi, 2) : 1, sol = a.auSol, qe = q0, ws = 0;
      if (P.souffle && P.souffle.empennage > 0 && a.poussee > 0) { ws = sqrt(V * V + 2 * a.poussee / nM / (E.rho * K.aire)) - V; qe = q0 * pow((V + P.souffle.empennage * ws) / V, 2); }

      /* tangage */
      var vif = C.libre && !sol ? 1.2 : 1, kAl = R.kAl * vif, kQ = min(R.kQ * vif, fr), nT, al = E.al, nA = max(0.5, q0 * P.portance.pente / E.pds), nz = E.n, qC, M0, Mde = qe * K.c * tg.profondeur * E.eT, de, x, trim = a.compensateur;
      if (C.libre) B.iF = borne(B.iF + (C.gam - E.gam) * 0.25 * dt, -0.010, 0.010); else B.iF = 0;
      if (!sol) {
        nT = (cos(E.gam) + V / G * R.kGa * (C.libre ? 1.5 : 1) * borne(C.gam - E.gam + (C.libre ? B.iF : 0), -0.12, 0.12) + C.az / G) * cphi / max(cphi * cphi, 0.4);
        B.nC += (borne(nT, 0.55, R.jet ? 1.45 : 1.8) - B.nC) * min(1, dt * kAl * 2.6);
        x = min(al + borne((B.nC - nz) / nA, -0.12, 0.12), table5(K.alProt, vol));
        qC = borne(gV * (nz - cphi * ct) + kAl * (x - al), -0.22, 0.22);
        if (C.libre && E.haut < 2.5) qC = min(qC, 1.5 * max(0, K.tgRepos + (nb(P.assiste && P.assiste.rotation, 9) + 1) * RAD + (Ap && Ap.s.cote ? atan(Ap.s.monte) : 0) - E.tht) + 0.01);          /* la queue ne touche pas */
        if (Ap && Ap.vertical === 'arrondi' && a.roues[0].contact && !K.classique) qC = max(qC, 0);          /* la roue avant a touché la première : pousser encore garderait les autres en l’air */
      } else qC = 0;
      M0 = K.c * (q0 * (K.cm0 * cos(al) + tg.stabilite * sin(al) + tg.volets * vol + tg.train * a.train - 0.02 * exp(-6 * hs)) + 0.25 * E.rho * K.S * V * K.c * tg.amorti * qR) - a.poussee * P.moteur.y;
      if (sol) {
        /* roulage : le nez se repose tout seul, sans tomber */
        var pose = a.roues[0].contact && P.roues[0].dirige > 0, cl = K.classique;
        if (cl) qC = a.vi < 0.62 * VT.vr ? 0.05 : borne(1.5 * (K.tgRepos - 4 * RAD * lisse(0.7 * VT.vr, VT.vr, a.vi) - E.tht), -0.1, 0.1);
        else qC = pose ? -0.03 : -0.045;
        M0 -= max(0, E.pds * (1 - q0 * (0.35 + P.portance.volets * vol * 0.5) / E.pds)) * K.zAr * (pose || cl ? 0 : 0.8);
        if (pose) { s.tangage = vers(nb(s.tangage, 0), 0, 1); B.iQ = 0; }
      }
      if (!(sol && pose)) {
        B.iQ = borne(B.iQ + 0.9 * It * kQ * (qC - qR) / Mde * dt, -0.6, 0.6);
        de = (It * kQ * (qC - qR) - M0) / Mde + B.iQ;
        x = (de - trim) / (dur * GG.sim.vol.effort(a.vi / a.vs, dur, P, B.xT || 0) * (1 - 0.4 * abs(trim)));
        s.tangage = B.xT = GG.sim.vol.mancheInverse(borne(x, -1, 1), P.reel.centre); B.satT = abs(x) > 1.05 ? (x > 0 ? 1 : -1) : 0;
        if (B.satT) B.iQ -= 0.9 * It * kQ * (qC - qR) / Mde * dt;
      }

      /* roulis */
      var kP = min(R.kP, fr), pC = borne(R.kPhi * ((sol ? 0 : C.phi) - E.phi), -2.2 * R.p, 2.2 * R.p), Lda = max(1, q0 * b * P.roulis.ailerons * E.eR), sb = sin(E.be);
      var L0 = q0 * b * sb * P.roulis.diedre - 0.0531 * q0 * b * b * P.portance.pente * pR / V, da;
      L0 -= q0 * b * P.lacet.direction * a.gouvernes.direction * 0.12; da = (Ir * kP * (pC - pR) - L0) / Lda;
      B.iP = borne(B.iP + 0.5 * Ir * kP * (pC - pR) / Lda * dt, -0.7, 0.7);
      x = (da + B.iP) / ((a.vi > va ? sqrt(dur) : 1) * GG.sim.vol.effortRoulis(a.vi / a.vs, B.xR || 0)); B.satR = abs(x) > 1.05 ? signe(x) : 0;
      if (B.satR) B.iP -= 0.5 * Ir * kP * (pC - pR) / Lda * dt;
      B.xR = GG.sim.vol.mancheInverse(borne(x, -1, 1), P.reel.centre); s.roulis = B.xR * (sol ? 0.8 * lisse(14, 34, V) : 1);

      /* lacet */
      var kR = min(R.kR, fr), Ndr = max(1, qe * b * P.lacet.direction * E.eL), rC, beC = 0, dr;
      var N0 = b * (q0 * P.lacet.stabilite * sb + 0.25 * E.rho * K.S * V * b * P.lacet.amorti * rR) - E.Ty - q0 * b * P.lacet.inverse * (0.4 + 0.6 * abs(nz)) * a.gouvernes.aileron;
      if (!sol) {
        /* décrabe : dans les derniers mètres, le fuselage revient dans l’axe de la piste */
        x = Ap && Ap.vertical === 'arrondi' ? lisse(hDecrabe * 1.15, hDecrabe * 0.45, E.haut) : 0;
        if (x > 0) beC = borne(E.be + angle(E.psi - Ap.s.cap), -14 * RAD, 14 * RAD) * x;
        rC = gV * (ct * sin(E.phi) + a.accel.x) + pR * al + R.kBe * (1 + x) * (E.be - beC);
        B.iR = borne(B.iR + 0.35 * Il * kR * (borne(rC, -0.3, 0.3) - rR) / Ndr * dt, -0.7, 0.7);
        dr = (Il * kR * (borne(rC, -0.3, 0.3) - rR) - N0) / Ndr + B.iR;
        if (P.amortiLacet) dr -= P.amortiLacet * borne((G / max(V, 30) * ct * sin(E.phi) - rR) * 2.5, -0.4, 0.4);
        B.satL = abs(dr) > 1.1 * dur ? signe(dr) : 0; if (B.satL) B.iR *= 1 - min(1, dt);
        s.lacet = borne(dr / dur, -1, 1);
      } else s.lacet = axeAuSol(a, dt, N0, Ndr, Il, rR);
    }

    /* rouler sur l’axe : la dérive tant que l’air porte, la roulette ensuite */
    function axeAuSol(a, dt, N0, Ndr, Il, rR) {
      var v = max(a.vsol, 1), kC = min(1.1, R.kR * 0.40), but = Ap ? Ap.s.cap - borne((Ap.c * 0.34 * kC + B.iL) / max(v, 12), -0.09, 0.09) : E.psi, rC;
      rC = borne((angle(but - E.psi) * 0.4 + angle(but - E.chi) * 0.6 * min(1, v / 15)) * kC, -0.12, 0.12);
      if (Ap) B.iL = borne(B.iL + Ap.c * 0.02 * dt, -1.5, 1.5);
      var roue = (atan(rC * K.empattement / max(v, 1.5)) * (1 + v * v / K.vRoue2) + 0.35 * (rC - rR)) / (P.braquage * RAD);
      /* roulette de queue : les roues sont devant le centre de gravité, leur accrochage veut mettre l’avion en travers. On le mesure
         (accélération latérale) et la dérive le contre. */
      if (K.classique) { B.ns += (E.pds * borne(a.accel.x, -0.8, 0.8) * -P.roues[0].z - B.ns) * min(1, dt / 0.06); N0 += B.ns; }
      var dr = (Il * R.kR * (K.classique ? 1.3 : 0.8) * (rC - rR) - N0) / Ndr, k = K.classique ? lisse(8, 18, v) : lisse(20, 45, v);
      return borne(borne(roue, -1, 1) * (1 - k) + borne(dr, -1, 1) * k, -1, 1);
    }

    /* ---------------------------------------------------------------- au sol, après le toucher */

    function rouler(a, m, dt, s) {
      var S = Ap.s, reste, dec;
      situer(a); ecarts.axe = Ap.c; etat.distance = 0;
      if (!Ap.contact) { Ap.contact = true; B.iL = 0; B.iQ = 0; B.iP = 0; dit('pose', { piste: S.id, nom: S.nom, axe: Ap.c, long: -Ap.d, vitesse: a.vi }); }
      B.tSol += dt; etat.lateral = 'ROULAGE'; etat.vertical = 'SOL'; etat.manette = 'RALENTI';
      C.gaz = 0; C.phi = 0; C.aero = 1;
      reste = max(10, S.lg + Ap.d - 180); dec = a.vsol * a.vsol / (2 * reste);          /* 180 m gardés avant le bout ; entamés, on freine à fond jusqu’à l’arrêt */
      C.freins = B.tSol > 0.6 && (a.roues[0].contact || B.tSol > 4 || P.roues[0].dirige <= 0) ? borne(max(opt.autofrein, dec / (P.freinage * G) * 1.15), 0, 1) * lisse(0, 1.2, B.tSol - 0.6) : 0;
      if (K.classique && a.vsol > 0.4 * VT.vr) C.freins *= max(0.4, min(1, 1.2 * dec / (P.freinage * G) / max(C.freins, 0.05)));          /* freiner fort mettrait l’avion sur le nez : seulement si la piste est courte */
      C.inv = !!P.moteur.inverseur && E.vivants === nM && a.vsol > 28 && B.tSol > 0.5;          /* d’un seul côté, ils jetteraient l’avion hors de l’axe */
      if (E.reel) ordresReels(a, s, dt); else { s.tangage = s.roulis = s.lacet = 0; }
      if (a.vsol < 0.35) { B.tArret += dt; C.freins = 1; } else B.tArret = 0;
      s.gaz = 0; s.freins = C.freins; s.inverseurs = C.inv;
      if (P.trainee.aerofreins > 0) s.aerofreins = 1;
      if (P.trainRentrant) s.train = true;
      if (B.tArret > 1) { dit('arret', { piste: S.id, axe: Ap.c }); finir('Avion arrêté sur la piste\u00a0: à vous'); s.freins = 1; }
    }

    /* ---------------------------------------------------------------- remise de gaz */

    function remettre(raison, a) {
      var i = 0;
      if (!Ap || Rg.on) return false;
      Rg.on = true; Rg.neuf = Rg.haut = false; Rg.t = 0; Rg.y0 = a ? a.y : E.hw + K.hRepos; Rg.cap = null; Rg.k = 0; Rg.cercle = null; Tm.on = false; Rg.v = E.Vf < VT.vref ? VT.vref : min(E.Vf, 1.15 * VT.vref);
      Rg.alt = max(Ap.s.y + (R.jet ? E.vivants < nM ? 500 : 750 : 350), min(Ap.alt, 900) + 60); Rg.raison = raison || 'Remise de gaz';
      if (Ap.s.portee !== undefined && Ap.vertical === 'arrondi') { while (i < C0.length - 1 && C0[i] < B.volP - 0.02) i++; C.volets = max(C.volets, C0[i]); }          /* une roue avait touché, les volets rentraient : ils s’arrêtent au premier cran */
      Ap.vertical = 'attente'; B.alt = false; B.iV = 0; C.aero = 0; C.freins = 0; C.inv = false; Ap.contact = false; B.tSol = 0; B.tInst = 0;
      message('Remise de gaz' + (raison && raison !== 'demandée' ? '\u00a0: ' + raison : '')); dit('remise', { raison: raison || null });
      return true;
    }
    function finirRemise(a, m) {
      if (Rg.neuf && M.route) {          /* un autre plan est arrivé pendant la remise de gaz (« Y aller ») : c’est lui que l’on suit maintenant */
        M.approche = null; Ap = null; Rg.on = false; etat.piste = null; B.vEng = C.V; Rt.attente = null;
        message('Pilote automatique engagé'); dit('remise-finie');
        return;
      }
      /* vent dans le dos : le temps a tourné pendant le vol, on se pose dans l’autre sens (une fois) */
      var autre = Rt.piste && !Rt.tourne && /arrière/.test(Rg.raison) ? autreBout(Ap.s) : null;
      if (autre) { Rt.piste = Ap.s.id + '/' + autre; Rt.tourne = true; Rt.essais = Rt.tours = 0; }
      if (Rt.piste && (autre || ++Rt.essais < 4 && !/courte|arrière|relief/.test(Rg.raison))) {
        /* arrivée d’un plan de navigation : il revient se présenter de lui-même */
        M.approche = Rt.piste; M.cap = M.altitude = M.vz = null; M.route = null; Rt.attente = null; Ap = null; Rg.on = false; B.vEng = C.V;
        if (typeof M.vitesse !== 'number') M.vitesse = 'auto';
        message(autre ? 'Vent arrière\u00a0: il change de sens, piste ' + autre : 'Nouvelle approche de la piste ' + Rt.piste.split('/')[1]); dit('nouvelle-approche', { piste: Rt.piste });
        return;
      }
      M.cap = Rg.cap * DEG; if (M.cap < 0) M.cap += 360; M.altitude = Rg.alt; M.route = null; M.vz = null;
      if (Ap.s.portee !== undefined) { Rt.piste = null; attendre(a, m); }
      M.approche = null; Ap = null; Rg.on = false; etat.piste = null; B.vEng = C.V; Rg.suite = true;          /* cap choisi par lui : une nouvelle approche le remplace */
      if (typeof M.vitesse !== 'number') M.vitesse = max(C.V, 1.42 * decrochage(0));
      message('Remise de gaz terminée\u00a0: choisissez la suite');
      dit('remise-finie');
    }

    /* où l’avion s’arrêtera, en mètres après le seuil : flottement, puis freinage à fond, avec le vent, la pente et l’herbe de la piste */
    function arretPrevu(S, flotte) {
      var h = S.surface !== 'dur', v = E.vs * 0.96, dec = P.freinage * G * (K.classique ? 0.68 : 1) * (h ? 0.75 : 1) + G * S.monte + (h ? 0.6 : 0);
      if (h) dec *= 1 - 0.02 * min(10, abs(E.wz * S.ux - E.wx * S.uz));          /* de travers sur l’herbe, une roue porte moins */
      return flotte + v * v / (2 * max(0.8, dec));
    }

    /*
     * En Europe, assisté : où les roues toucheront (m après le seuil). Près du sol, l’avion s’arrondit de lui-même d’après le terrain qu’il survole : un talus juste
     * avant la piste l’emmène plus loin. On refait d’avance ses quatre-vingts derniers mètres de descente, avec la loi du modèle de vol, le retard de l’avion à la
     * suivre et la vitesse qui se perd : à trente mètres près neuf fois sur dix (900 atterrissages des cinq avions ; le quadriréacteur, à cent mètres près).
     */
    function toucherPrevu(a, m) {
      var S = Ap.s, A = P.assiste, v0 = E.vs, v = v0, dt = 0.15, e = v0 * dt, x0 = S.vise - 80 / S.tan, y = S.y + 80, w = -v0 * S.tan, g = [], x, u, i, k, h, s, f, ax = a._ && a._.axe;
      if (-Ap.d > x0) { x0 = -Ap.d; y = E.hw; w = min(0, a.vz); }
      function sol(k) { var d = x0 + k * e; return g[k] === undefined ? (g[k] = solEn(m, S.x + S.ux * d, S.z + S.uz * d)) : g[k]; }
      for (i = 0, x = x0, u = w; i < 500; i++) {
        k = Math.round((x - x0) / e); h = y - sol(k); if (h <= 0) break;
        s = h < 60 ? borne((0.35 * (sol(k + 1) - sol(k)) + 0.072 * (sol(k + 9) - sol(k))) / dt, -4, 4) : 0;          /* montée du sol, ici et une seconde plus loin */
        if (ax && ax.seuil !== undefined && x < 0 && sol(k + 9) < S.y + max(0, x + 1.3 * v) * S.monte + 2) s = min(s, max(0, S.monte * v));          /* un modèle de vol qui ne confond pas le talus et la piste */
        f = S.monte * v - 0.55 - max(0, x > -30 ? h : y - S.y) / (1.02 * R.arrondi); if (y - S.y < 45 && f > -v0 * S.tan) v -= 0.35 * dt;
        f = max(-v * S.tan, f, s - A.touche * (0.4 + 0.6 * lisse(1.32, 1.1, 1.24 * v / v0)) - max(0, h + min(0, w - s) * 0.65 / A.kGamma) / A.arrondi);
        u += (f - u) * min(1, 1.45 * A.kGamma * dt); w += (u - w) * min(1, 0.83 * A.kAlpha * dt); y += w * dt; x += v * dt;
      }
      return x;
    }

    /* le sol détaillé monte jusque dans le plan avant la piste : une bosse que la base des pistes ne connaît pas ; un relief encore flou ne compte pas */
    function barree(m) {
      for (var S = Ap.s, d = 30 * Math.floor(min(2800, Ap.d) / 30), x, z; d > 60; d -= 30) {
        x = S.x - S.ux * d; z = S.z - S.uz * d;
        if (solEn(m, x, z) > S.y + (S.vise + d) * S.tan - 1 && (!m.solPret || m.solPret(x, z))) return true;
      }
      return false;
    }

    /* l’approche est-elle stable ? jugée de 150 m du sol jusqu’à l’arrondi */
    function juger(a, m, dt) {
      var S = Ap.s, r = null, h = Ap.haut, d = max(0, Ap.d), v = max(vApproche(), C.V), b = a.effets && a.effets.train && a.effets.train.bloque, large = 0;
      var lg = S.portee === undefined ? 1.06 * S.lg : S.fin - 0.4 * P.envergure;          /* en Europe, la mer ou le ravin commencent parfois au bout : le nez aussi doit rester sur la piste */
      if (Ap.vertical === 'arrondi') {
        etat.arret = arretPrevu(S, max(S.vise, -Ap.d) + E.vs * 0.5);
        if (S.cote) return;
        if (h > 1.2 && -Ap.d > min((S.plan > 4 ? 0.55 : 0.42) * S.lg, S.vise + 900) && (S.portee === undefined || etat.arret + 0.4 * E.vs * h > 0.98 * S.fin) || h > 0.4 && -Ap.d > S.vise && etat.arret > lg) r = 'trop long sur la piste';
        else if (h > 1 && abs(Ap.c) > 0.36 * S.largeur) r = 'trop écarté de l’axe';
        if (r && (B.tInst += dt) > 0.25) remettre(r, a); else if (!r) B.tInst = 0;
        return;
      }
      etat.arret = arretPrevu(S, S.portee === undefined ? S.vise + E.vs * (E.reel ? 2.5 : 3.3) : jusquAuxFreins(id, P, S, E.vs, E.reel));
      if (Ap.vertical !== 'plan' || h > 150 && !(S.portee !== undefined && Ap.d < 0) || h < (S.cote ? 50 : 3)) { B.tInst = 0; return; }          /* face à la côte, sous 50 m, on ne repart plus : on se pose */
      if (S.portee !== undefined && h > 40 && (Ap.tBarre -= dt) <= 0) { Ap.tBarre = 2; Ap.barre = barree(m); }          /* relu de temps en temps : le relief détaillé arrive parfois pendant la finale */
      if (S.portee !== undefined && !E.reel && !S.cote) {
        if (!Ap.touche || h > 60 && (Ap.tTouche -= dt) <= 0) { Ap.tTouche = 2; Ap.touche = toucherPrevu(a, m); }          /* refait toutes les deux secondes, tant que l’arrondi n’a pas commencé */
        etat.arret = arretPrevu(S, Ap.touche + arrondi(id, S, 1) * E.vs);
      }
      if (S.portee !== undefined) large = borne(0.8 * S.tan * (lg - etat.arret), 0, 15);          /* le talus d’avant le seuil soulève l’avion assisté : sur une piste assez longue, il se pose un peu plus loin */
      if (Ap.barre) r = 'relief dans l’axe';
      else if (abs(Ap.c) > 14 + 0.014 * d) r = 'trop écarté de l’axe';
      else if (Ap.ev > 6 + large + 0.010 * d) r = 'trop haut';
      else if (Ap.ev < -(4.5 + 0.008 * d)) r = 'trop bas';
      else if (E.Vf < max(0.88 * v - 1.2, 1.13 * a.vs)) r = 'trop lent';
      else if (E.Vf > 1.14 * v + 3 || S.portee !== undefined && B.bride) r = S.autre && E.wx * S.ux + E.wz * S.uz > 4 ? 'trop de vent arrière' : 'trop vite';
      else if (h > 15 && E.wx * S.ux + E.wz * S.uz > 11) r = 'trop de vent arrière';
      else if (h > 20 && etat.arret > (S.portee === undefined ? lg : 1.08 * lg) && (S.portee === undefined || jusquAuSol() || E.wx * S.ux + E.wz * S.uz > 1.5)) r = E.wx * S.ux + E.wz * S.uz > 1.5 ? 'piste courte, vent arrière' : 'piste trop courte';          /* la piste a été acceptée au départ, avec son avertissement : on ne la refuse en vol que s’il manque vraiment de la place, et jamais quand c’est au joueur de finir */
      else if (P.trainRentrant && a.train < 0.95 && !b) r = 'le train n’est pas sorti';
      else if (h < 60 && abs(a.roulis) > 13) r = 'ailes trop inclinées';
      else if (h < 60 && (S.portee === undefined ? abs(a.vz + E.vs * S.tan) : -a.vz - E.vs * S.tan) > 3.2) r = 'descente irrégulière';
      if (r) { B.tInst += dt; if (B.tInst > (h < 40 ? 0.7 : 1.6)) remettre(r, a); } else B.tInst = max(0, B.tInst - 2 * dt);
    }

    /* ---------------------------------------------------------------- garder ou rendre la main */

    function finir(raison) {
      p.engage = etat.engage = false; p.debraye = raison; p.alerte = null; J.fondu = J.connu ? 1 : 0;
      etat.lateral = etat.vertical = 'ARRÊT'; etat.manette = 'MANUEL'; etat.arme.length = 0; message(raison);
      dit('debraye', { raison: raison });
    }

    function surveiller(a, m, dt) {
      var r = null;
      B.tEng += dt;
      if (a.casse) return finir('L’avion est perdu');
      if (a.flotte) return finir('L’avion est posé sur l’eau');
      if (a.auSol && !(Ap && (Ap.vertical === 'arrondi' || Ap.contact || Ap.vertical === 'plan'))) { if (!(Rg.on && Rg.t < 8)) return finir('L’avion est au sol'); }
      /* le joueur reprend le manche */
      if (J.connu && J.tenu >= 1) return finir('Vous avez repris les commandes');
      B.tMot = E.vivants === 0 && !(Ap && (Ap.vertical === 'arrondi' || Ap.contact)) && !a.auSol ? B.tMot + dt : 0;
      if (B.tMot > 1.5) return finir('Plus aucun moteur\u00a0: planez à ' + Math.round(VT.vplane * 3.6 / 5) * 5 + '\u00a0km/h');
      B.tLent = !a.auSol && !(Ap && Ap.vertical === 'arrondi') && (a.vi < 1.05 * a.vs || a.decrochage > 0.35) ? B.tLent + dt : max(0, B.tLent - dt);
      if (B.tLent > 1.2) return finir('Vitesse trop faible\u00a0: baissez le nez, gaz à fond');
      B.tHors = !a.auSol && (abs(a.roulis) > 50 || a.tangage > 27 || a.tangage < -22) ? B.tHors + dt : max(0, B.tHors - dt);
      if (B.tHors > 1) return finir('Avion trop incliné\u00a0: redressez-le');
      /* gouvernes en butée et l’avion ne suit pas */
      if (!a.auSol) {
        var s1 = E.reel && B.satT && signe(B.satT) === signe(C.gam - E.gam) && abs(C.gam - E.gam) > 0.05, s2 = E.reel && B.satR && abs(C.phi - E.phi) > 0.14;
        var s3 = !E.reel && !a.protege && (abs(C.phi - E.phi) > 0.30 || abs(C.gam - E.gam) > 0.14);
        var s4 = E.reel && B.satL && abs(E.be) > 0.16 && !(Ap && Ap.vertical === 'arrondi');
        B.tSat = s1 || s2 || s3 || s4 ? B.tSat + dt : max(0, B.tSat - 2 * dt);
        if (B.tSat > 4) return finir('Les gouvernes ne suffisent plus\u00a0: à vous');
      }
      if (Ap && Ap.vertical === 'plan' && !jusquAuSol() && Ap.haut < 60) return finir('Hauteur de décision\u00a0: à vous de poser');
      if (Ap && Ap.vertical === 'plan' && Ap.s.portee < 3000 && B.relief && Ap.d < 5000) return finir('Relief tout près de l’axe\u00a0: à vous de poser');
    }

    /* ================================================================ façade */

    function vider() {
      B.iV = B.iQ = B.iP = B.iR = B.iG = B.rG = B.rP = B.iL = 0; B.nC = 1; B.sens = B.force = 0; B.tSat = B.tInst = B.tMot = B.tLent = B.tHors = B.tArret = B.tSol = B.tEng = 0;
      p.alerte = null; B.relief = B.leve = false; B.tRel = 0; B.gRel = -9; B.satT = B.satR = B.satL = 0; B.palier = undefined; B.volT = 1e9; B.volP = -1; B.gazFin = C.gaz; B.vzC = null; B.gC = null; B.aeroOui = false; B.filet = 0; B.tLim = B.tVit = B.tBride = B.tBas = B.tDev = 0; B.vers = false; B.grimpe = false; etat.limite = null; armeCle = -1; Tm.on = false; Tm.guet = 0;
    }

    p.engager = function (oui, a, raison) {
      p.refus = null;
      if (!oui) { if (p.engage) { finir(raison || 'Pilote automatique coupé'); } return true; }
      if (p.engage) return true;
      if (a) {
        if (a.casse) p.refus = 'L’avion est perdu';
        else if (a.auSol || a.flotte || a.hauteur < 25) p.refus = 'Trop bas\u00a0: engagez-le au-dessus de 25 mètres';
        else if (abs(a.roulis) > 45) p.refus = 'Remettez d’abord les ailes à plat';
        else if (abs(a.tangage) > 25) p.refus = a.tangage > 0 ? 'Baissez d’abord le nez' : 'Relevez d’abord le nez';
        else if (a.vi < 1.1 * a.vs) p.refus = 'Trop lent\u00a0: prenez de la vitesse d’abord';
        if (p.refus) return false;
      }
      p.engage = etat.engage = true; p.debraye = null; E.neuf = true; B.neuf = true; vider();
      J.tenu = J.tenuG = 0; J.bt = J.t; J.br = J.r; J.bg = J.gaz; J.fondu = 0;
      message('Pilote automatique engagé'); dit('engage');
      return true;
    };

    p.mode = function (q) {
      var k;
      p.refus = null;
      if (q.cap || q.route !== undefined || q.approche !== undefined) Tm.on = false;
      if (q.vitesse !== undefined) { if (p.engage && M.gazManuel && q.vitesse !== null) message('Pilote automatique engagé'); M.vitesse = q.vitesse; M.gazManuel = q.vitesse === null; }
      if (q.cap !== undefined && q.cap !== null) { Rg.suite = false; M.cap = ((q.cap % 360) + 360) % 360; M.route = null; Rt.k = -1; Rt.fini = false; Rt.attente = null; B.sens = B.force = 0; if (Ap && !Rg.on && Ap.vertical === 'attente') Ap.phase = 'armee'; if (Rg.on && Ap) { Rg.cap = M.cap * RAD; Rg.cercle = null; } }
      else if (q.cap === null) M.cap = null;
      if (q.route !== undefined) {
        M.route = q.route && q.route.points && q.route.points.length ? copieRoute(q.route) : null; Rt.k = -1; Rt.fini = false; Rt.attente = null; Rt.guet = 0;
        if (M.route) {
          M.cap = null; Rt.piste = M.route.piste || null; Rt.essais = 0; Rt.tourne = false;
          if (q.approche === undefined && M.route.approche) q = { altitude: q.altitude, vz: q.vz, approche: M.route.approche };
          else if (M.route.nav) {
            /* un plan de navigation dit tout : altitudes, vitesses, et la piste, qui s’armera à son heure */
            if (p.engage && !Rg.on) message('Pilote automatique engagé');
            if (q.vitesse === undefined) { M.vitesse = 'auto'; M.gazManuel = false; }
            q = { altitude: q.altitude === undefined ? null : q.altitude, vz: q.vz === undefined ? null : q.vz, approche: q.approche || null };
            /* tout près du sol, on remet d’abord les gaz ; le plan neuf attend la fin de la remise */
            if (p.engage && Ap && !Rg.on && !Ap.contact && Ap.vertical !== 'attente' && E.haut < 60 && !q.approche) remettre('demandée', null);
            Rg.neuf = Rg.on;
          }
        }
      }
      if (q.altitude !== undefined) { M.altitude = q.altitude; if (q.vz === undefined) M.vz = null; B.alt = false; }
      if (q.vz !== undefined) M.vz = q.vz;
      if (q.vz !== undefined || q.altitude !== undefined) B.vers = false;
      if (q.approche !== undefined) { if (Rg.on && q.approche) Rg.on = false; if (!Rg.on) { if (q.approche) { Rt.piste = null; Rt.attente = null; } M.approche = q.approche || null; Ap = null; etat.piste = null; if (q.approche && Rg.suite) { M.cap = M.altitude = null; Rg.suite = false; } } }
      for (k in ecarts) ecarts[k] = 0;
      if (!p.engage) armer();
      armeCle = -1;          /* la liste se refait au pas suivant, avec le bon sens de marche : refaite ici, ALTITUDE clignoterait à chaque réglage */
      return p;
    };
    p.modes = M;

    /* l’origine du monde a glissé de (dx, dz) (docs/EUROPE.md, § 1) : tout ce que le pilote garde recule d’autant */
    p.deplacer = function (dx, dz) {
      var i, l;
      function recule(q) { if (q) { q.x -= dx; q.z -= dz; } }
      if (Ap) { recule(Ap.s); Ap.gx -= dx; Ap.gz -= dz; recule(Ap.cercle); recule(Ap.place); }
      Rt.ox -= dx; Rt.oz -= dz; recule(Rt.attente); recule(Rg.cercle); recule(Tm); Tm.bx -= dx; Tm.bz -= dz;
      if (M.route) for (l = M.route.points, i = 0; i < l.length; i++) recule(l[i]);
      recule(Gd.vecteur);
      for (i = 0; i < NT; i++) recule(Gd.trajet[i]);
      for (i = 0; i < NC; i++) recule(Gd.couloir[i]);
      return p;
    };

    p.remise = function (raison) {
      var loin = !!Ap && !Rg.on && Ap.vertical === 'attente' && (E.hw - Ap.s.y > 1500 || hyp(Ap.d, Ap.c) > 25000);          /* en croisière, il quitterait sa route et descendrait plusieurs minutes, jusqu’à la hauteur d’un tour de piste */
      p.refus = Rg.on ? 'Remise de gaz déjà en cours' : !Ap ? 'Choisissez d’abord une approche' : loin ? 'Remise de gaz\u00a0: trop loin de la piste' : null;
      return loin ? false : remettre(raison || 'demandée', null);          /* débrayé, les barres du directeur montrent la remise de gaz */
    };
    p.regler = function (q) { for (var k in q) if (opt[k] !== undefined) opt[k] = q[k]; etat.config = opt.config; return p; };

    /*
     * Reprise en main. Téléphone incliné : la tenue bouge toute seule de quelques degrés, on la suit doucement (bt, br). Un geste
     * franc s’en écarte vite ET s’éloigne du neutre : les deux à la fois. Reposer lentement le téléphone ne débraye rien. En tangage, d’un geste
     * d’une demi-seconde : 17 à 18° de téléphone en « réaliste » (0,52 ; 21° pour le Mistral), 11 à 13° en « assisté » (0,46) ; au doigt, trois cinquièmes de sa course (0,50 et 0,30).
     */
    p.joueur = function (t, r, l, gaz, dt) {
      t = nb(t, 0); r = nb(r, 0); l = nb(l, 0); dt = nb(dt, 0);
      if (!J.connu) { J.connu = true; J.bt = t; J.br = r; }
      J.t = t; J.r = r; J.l = l;
      var doigt = opt.manche === 'doigt', st = doigt ? E.reel ? 0.50 : 0.30 : E.reel ? 0.52 : 0.46, sr = doigt ? 0.30 : 0.42, k = min(1, dt / (doigt ? 6 : 1.3));
      var et = abs(t) > st * 0.85 ? abs(t - J.bt) / st : 0, er = abs(r) > sr * 0.85 ? abs(r - J.br) / sr : 0, e = max(et, er, abs(l) > 0.6 ? 1.2 : 0);
      if (e > 1) J.tenu += dt * (e > 1.5 ? 6 : 3.2); else J.tenu = max(0, J.tenu - 3 * dt);
      if (J.tenu < 0.05) { J.bt += (t - J.bt) * k; J.br += (r - J.br) * k; } else { J.bt += (t - J.bt) * k * 0.4; J.br += (r - J.br) * k * 0.4; }
      etat.reprise = min(1, max(J.tenu, 0.8 * e));
      /* pousser la manette des gaz coupe la seule automanette */
      if (gaz !== undefined && gaz !== null) {
        if (J.gaz === null || J.bg === null) J.bg = gaz;
        J.gaz = gaz;
        if (abs(gaz - J.bg) > 0.12) { J.tenuG += dt; if (p.engage && !M.gazManuel && J.tenuG > 0.12 && !Rg.on) { M.gazManuel = true; M.vitesse = null; J.bg = gaz; dit('automanette', { on: false }); message('Automanette coupée\u00a0: les gaz sont à vous'); } } else { J.tenuG = 0; J.bg += (gaz - J.bg) * min(1, dt / 3); }
        if (M.gazManuel) J.bg = gaz;
      } else if (p.engage && !M.gazManuel) J.gaz = J.bg = C.gaz;          /* la manette suit l’automanette : un geste part de là où elle est, pas de là où elle était à l’engagement */
    };

    function armer() {
      var l = etat.arme; l.length = 0;
      if (M.approche && (!Ap || Ap.phase !== 'axe') && !Rg.on) l.push('AXE');
      if (M.approche && (!Ap || Ap.vertical === 'attente') && !Rg.on) l.push('PLAN');
      if (Ap && Ap.vertical === 'plan' && jusquAuSol()) l.push('ARRONDI');
      if (M.altitude !== null && !B.alt && (M.vz === null || B.vers) && (!Ap || Ap.vertical === 'attente') && !Rg.on) l.push('ALT');
    }
    var armeCle = -1;
    function afficher() {
      if (Rg.on) etat.lateral = Rg.cap === null ? 'AXE' : 'CAP';
      else if (Tm.on || Ap && Ap.phase === 'spirale') etat.lateral = 'ATTENTE';
      else if (Ap && Ap.phase === 'axe') etat.lateral = 'AXE';
      else if (Ap && Ap.phase !== 'armee') etat.lateral = 'RALLIEMENT';
      else etat.lateral = M.route && !Rt.fini ? 'ROUTE' : Rt.attente ? 'ATTENTE' : M.cap !== null ? 'CAP' : 'AILES À PLAT';
      etat.point = M.route && !Rt.fini && Rt.k >= 0 ? pointRoute(Rt.k).nom : null; etat.reste = M.route && !Rt.fini ? nb(Rt.reste, 0) : 0;
      etat.iPoint = etat.point === null ? -1 : Rt.k; etat.resteRoute = etat.point === null ? 0 : max(0, etat.reste) + M.route.suite[Rt.k];
      etat.cap = M.cap !== null ? M.cap : Ap ? (Ap.s.cap * DEG + 360) % 360 : 0;
      if (M.gazManuel) etat.manette = 'MANUEL';
      var c = (Ap ? 1 : 0) + (Ap && Ap.phase === 'axe' ? 2 : 0) + (Ap && Ap.vertical === 'plan' ? 4 : 0) + (Ap && Ap.vertical === 'arrondi' ? 8 : 0) + (B.alt ? 16 : 0) + (Rg.on ? 32 : 0) + (M.approche ? 64 : 0) + (B.vers ? 128 : 0) + (M.vz !== null ? 256 : 0) + (M.altitude !== null ? 512 : 0);
      if (c !== armeCle) { armeCle = c; armer(); }
    }

    /* premières consignes : ce que l’avion fait déjà */
    function tenirCeQuOnFait(a) {
      B.neuf = false;
      C.phi = E.phi; C.gam = E.gam; C.gaz = nb(a.gaz, 0.4); C.volets = a.volets; C.train = a.train > 0.5; C.aero = a.auSol ? 0 : a.aerofreins; B.nC = a.g; B.gazFin = C.gaz;
      B.vEng = a.vi;
      if (M.vitesse === null && !M.gazManuel) M.vitesse = M.route || M.approche ? 'auto' : a.vi;
      if (M.cap === null && !M.route && !M.approche) M.cap = abs(a.roulis) < 5 ? a.cap : (a.cap + a.roulis * 0.35 + 360) % 360;
      if (M.altitude === null && M.vz === null && !M.route && !M.approche) M.altitude = a.y + borne(a.vz * 3, -60, 60);
      /* poussée du moment = point de départ de l’automanette : pas d’à-coup */
      B.iV = borne(a.poussee - E.D - E.pds * sin(E.gam), -0.05 * E.pds, 0.05 * E.pds) * 0.5;
    }

    p.pas = function (a, m, dt, sortie) {
      var s = sortie || (sortie = { tangage: 0, roulis: 0, lacet: 0, gaz: a.gaz, freins: 0, volets: a.volets, train: a.train > 0.5, aerofreins: 0, inverseurs: false });
      dt = borne(nb(dt, 0), 0, 0.25);
      if (dt <= 0) return s;
      if (!p.engage) {
        s.direct = false;
        /* passage de témoin sans à-coup : une seconde s’il rend la main de lui-même, un quart de seconde quand le joueur la prend */
        if (J.fondu > 0) {
          J.fondu -= dt / (/^Vous/.test(p.debraye || '') ? 0.28 : 1.0);
          if (J.fondu > 0 && !a.auSol) { if (!E.reel) s.tangage = nb(s.tangage, 0) * (1 - J.fondu) + J.ft * J.fondu; s.roulis = nb(s.roulis, 0) * (1 - J.fondu) + J.fr * J.fondu; s.lacet = nb(s.lacet, 0) * (1 - J.fondu) + J.fl * J.fondu; }
        }
        return s;
      }
      s.pieds = false;                                        /* au roulage, il tient l’axe lui-même (voir tenirLigne, avion-vol.js) */
      s.direct = true;                                        /* en « réaliste », ses ordres sont des braquages ; ceux du joueur, des g (voir loiRealiste, avion-vol.js) */
      mesurer(a, dt); guetter(a, m, dt);
      if (M.approche && !Ap) ouvrirApproche(a, m);
      if (B.neuf) tenirCeQuOnFait(a);
      surveiller(a, m, dt);
      if (!p.engage) { s.tangage = J.ft; s.roulis = J.fr; s.lacet = J.fl; return s; }
      if (a.auSol && Ap && !Rg.on) { rouler(a, m, dt, s); return s; }
      s.freins = 0; s.inverseurs = false;
      if (M.route && Rt.k < 0) ouvrirRoute(a);
      lateral(a, m, dt);
      allure(a);
      vertical(a, m, dt);
      if (Ap && !Rg.on && !(Ap.phase === 'armee')) juger(a, m, dt);
      var v = nb(s.gaz, a.gaz);
      if (!M.gazManuel || Rg.on) { manette(a, dt); s.gaz = C.gaz; } else if (Ap && Ap.vertical === 'arrondi') s.gaz = min(nb(s.gaz, 0), B.gazFin = max(0, B.gazFin - dt * 0.4)); else { s.gaz = min(v, borne((0.985 - a.vi / E.vLim) / 0.035, 0, 1)); C.gaz = B.gazFin = s.gaz; C.aero = 0; }
      B.tBride = M.gazManuel && !Rg.on && !(Ap && Ap.vertical === 'arrondi') && v - s.gaz > 0.05 ? min(2, B.tBride + dt) : max(0, B.tBride - dt);          /* les gaz sont au joueur, mais plus haut la structure casserait : on réduit, et on le dit */
      if (opt.config === 'auto') {
        if (C0.length > 1) s.volets = C.volets;
        if (P.trainRentrant) s.train = C.train;
        if (P.trainee.aerofreins > 0) s.aerofreins = C.aero;
      }
      if (E.reel) ordresReels(a, s, dt); else ordresAssistes(a, s, dt);
      J.ft = abs(s.tangage) < 0.06 ? 0 : s.tangage; J.fr = abs(s.roulis) < 0.06 ? 0 : s.roulis; J.fl = s.lacet;
      if (s.tangage - s.tangage !== 0 || s.roulis - s.roulis !== 0 || s.lacet - s.lacet !== 0) { s.tangage = s.roulis = s.lacet = 0; finir('Calcul impossible\u00a0: à vous'); }
      afficher();
      return s;
    };

    /* ================================================================ directeur de vol */

    var NC = 9, NT = 6, Gd = {
      actif: false, ecartLateral: 0, ecartVertical: 0, loc: 0, pente: 0, distance: 0, tangageVise: 0, roulisVise: 0, barres: { x: 0, y: 0 }, piste: null, point: null,
      vecteur: { cap: 0, pente: 0, x: 0, y: 0, z: 0 }, trajet: [], vitessePrevue: 0, altitudePrevue: 0, couloir: [], nCouloir: 0, vitesseVisee: 0, voletsVises: 0, trainVise: true, stable: true
    }, i, tG = null, vP = 0, acc = 0, alF = null;
    for (i = 0; i < NT; i++) Gd.trajet.push({ x: 0, y: 0, z: 0, t: (i + 1) * 3 });
    for (i = 0; i < NC; i++) Gd.couloir.push({ on: false, x: 0, y: 0, z: 0, cap: 0, pente: 0, l: 0, h: 0, d: 0 });

    p.guide = function (a, m) {
      var g = Gd, dt = tG === null ? 0 : borne(a.temps - tG, 0, 0.25), k, q, v, om, chi, x, y, z, t, t0;
      if (dt > 0) acc += (borne((a.vi - vP) / dt, -5, 5) - acc) * min(1, dt / 1.2);
      vP = a.vi; tG = a.temps;
      v = a.tangage - a.pente; alF = alF === null || a.auSol ? v : alF + (v - alF) * min(1, dt / 2.2);
      if (!p.engage) {
        /* débrayé : les mêmes lois, sans toucher aux commandes */
        mesurer(a, dt); guetter(a, m, dt);
        if (M.approche && !Ap) ouvrirApproche(a, m);
        if (M.route && Rt.k < 0) ouvrirRoute(a);
        C.V = C.V || a.vi;
        if (a.auSol) { if (Ap) situer(a); C.phi = 0; } else { lateral(a, m, dt); allureLibre(a); vertical(a, m, dt); }
        if (Ap && Ap.vertical !== 'attente' && a.auSol && a.vsol < 20) { Ap = null; M.approche = null; etat.piste = null; }          /* posé : le travail est fini */
      }
      g.actif = !!(Ap || M.route || M.cap !== null || M.altitude !== null || M.vz !== null);
      g.roulisVise = C.phi * DEG;
      /* assiette à prendre : la pente voulue plus l’incidence du moment (lissée). La main n’a qu’une assiette à tenir, pas une pente qui répond en retard. */
      g.tangageVise = a.tangage + borne(C.gam * DEG + alF - a.tangage, -8, 8); g.vitesseVisee = C.V; g.voletsVises = C.volets; g.trainVise = C.train;
      g.barres.x = borne((g.roulisVise - a.roulis) / 25, -1, 1); g.barres.y = borne((g.tangageVise - a.tangage) / 6, -1, 1);
      if (Ap) {
        g.ecartLateral = Ap.c; g.ecartVertical = Ap.ev; g.distance = max(0, Ap.d); g.piste = Ap.s.nom;
        g.loc = borne(-Ap.c / ((max(Ap.d, 0) + Ap.s.lg * 0.8 + 200) * 0.04366), -1, 1); g.pente = Ap.dv > 40 ? borne(-Ap.ev / (max(Ap.dv, 250) * 0.012217), -1, 1) : 0;
        g.stable = abs(Ap.c) < 14 + 0.014 * max(0, Ap.d) && abs(Ap.ev) < 6 + 0.01 * max(0, Ap.d);
      } else { g.ecartLateral = M.route && Rt.k >= 0 ? nb(Rt.e, 0) : 0; g.ecartVertical = -ecarts.altitude; g.distance = M.route && Rt.k >= 0 ? nb(Rt.reste, 0) : 0; g.loc = borne(-g.ecartLateral / 1500, -1, 1); g.pente = borne(-g.ecartVertical / 150, -1, 1); g.piste = null; }
      g.point = M.route && !Rt.fini && Rt.k >= 0 ? pointRoute(Rt.k).nom : null;
      /* où l’avion va vraiment : vecteur vitesse, puis dix-huit secondes de trajet au virage du moment */
      g.vecteur.cap = a.route; g.vecteur.pente = a.pente; v = max(a.vsol, 1); chi = a.route * RAD; om = G * tan(borne(a.roulis * RAD, -1.1, 1.1)) / v; if (a.auSol) om = 0;
      g.vecteur.x = a.x + sin(chi) * 1000; g.vecteur.z = a.z - cos(chi) * 1000; g.vecteur.y = a.y + a.vz / v * 1000;
      x = a.x; y = a.y; z = a.z; t0 = 0;
      for (k = 0; k < NT; k++) { q = g.trajet[k]; t = q.t - t0; t0 = q.t; chi += om * t * 0.5; x += sin(chi) * v * t; z -= cos(chi) * v * t; chi += om * t * 0.5; y += a.vz * t; q.x = x; q.y = y; q.z = z; }
      g.vitessePrevue = a.vi + acc * 10; g.altitudePrevue = a.y + a.vz * 10;
      couloir(g, a);
      return g;
    };
    /* à la main, les mêmes conseils que ceux que le pilote automatique se donne : vitesse, volets et train de l’étape en cours */
    function allureLibre(a) {
      if (Ap && (Rg.on || Ap.phase !== 'armee')) { allure(a); return; }
      C.V = typeof M.vitesse === 'number' ? M.vitesse : M.route && Rt.k >= 0 && !Rt.fini ? nb(pointRoute(Rt.k).vitesse, a.vi) : a.vi; C.volets = a.volets; C.train = a.train > 0.5;
    }

    /*
     * Couloir : des cadres à traverser. En approche, le long du plan de descente, à partir du premier multiple de l’intervalle
     * devant l’avion (les cadres ne bougent donc pas quand on avance). Sur une route, le long des branches.
     */
    function cadre(g, n, x, y, z, cap, pente, l, h, d) { var c = g.couloir[n]; c.on = true; c.x = x; c.y = y; c.z = z; c.cap = cap; c.pente = pente; c.l = l; c.h = h; c.d = d; }
    function couloir(g, a) {
      var n = 0, k, d, S, pas, q0, q1, dx, dz, lg, r, y0, y1;
      if (Ap && !Rg.on && Ap.phase !== 'armee' && !a.auSol) {
        S = Ap.s; pas = R.jet ? 800 : 450;
        for (k = Math.floor((Ap.d - 60) / pas); k >= 0 && n < NC; k--) {
          d = k * pas + pas * 0.35;
          if (d > Ap.dInt * 1.25 || d > Ap.d - 60) continue;
          cadre(g, n++, S.x - S.ux * d, min(S.y + (d + S.vise) * S.tan, max(Ap.alt, S.y + (Ap.dInt + S.vise) * S.tan)) + K.hRepos, S.z - S.uz * d, S.cap * DEG, -S.plan, (S.largeur > 30 ? 1.6 : 2.2) * b + 26 + d * 0.022, 0.55 * b + 14 + d * 0.012, Ap.d - d);
        }
      } else if (M.route && Rt.k >= 0 && !Rt.fini && !a.auSol) {
        pas = 1500; q1 = pointRoute(Rt.k); dx = q1.x - Rt.ox; dz = q1.z - Rt.oz; lg = max(1, hyp(dx, dz)); y1 = q1.alt; y0 = Rt.k > 0 ? pointRoute(Rt.k - 1).alt : y1; r = nb(Rt.reste, 0);
        for (k = Math.floor((r - 200) / pas); k >= 0 && n < NC; k--) { d = k * pas; if (d > lg) continue; cadre(g, n++, q1.x - dx / lg * d, y1 + (y0 - y1) * borne(d / lg, 0, 1), q1.z - dz / lg * d, atan2(dx, -dz) * DEG, 0, 6 * b + 60, 2 * b + 50, r - d); }
        q0 = q1;
        for (var j = Rt.k + 1; j < M.route.points.length && n < NC; j++) {
          q1 = pointRoute(j); dx = q1.x - q0.x; dz = q1.z - q0.z; lg = max(1, hyp(dx, dz));
          for (d = pas; d <= lg && n < NC; d += pas) cadre(g, n++, q0.x + dx / lg * d, q0.alt + (q1.alt - q0.alt) * d / lg, q0.z + dz / lg * d, atan2(dx, -dz) * DEG, 0, 6 * b + 60, 2 * b + 50, r + d);
          r += lg; q0 = q1;
        }
      }
      g.nCouloir = n;
      for (; n < NC; n++) g.couloir[n].on = false;
    }

    p._ = { C: C, B: B, E: E, R: R, get: function () { return { Ap: Ap, Rt: Rt, Rg: Rg, Tm: Tm }; } };          /* pour les bancs d’essai */
    return p;
  }

  /* ================================================================== itinéraires */

  /* mêmes pistes que data/cote-azur/monde.json, pour préparer un plan avant que le monde soit chargé (le test vérifie qu’elles concordent) */
  var PISTES = [
    { id: 'nice-04r', aero: 'nice', noms: ['04R', '22L'], a: { x: 326, z: 1379, y: 2.8 }, b: { x: 2302.5, z: -825, y: 3.3 }, largeur: 45, longueur: 2960.4 },
    { id: 'nice-04l', aero: 'nice', noms: ['04L', '22R'], a: { x: 479.8, z: 743.8, y: 3.2 }, b: { x: 2137.5, z: -1102.8, y: 2.8 }, largeur: 45, longueur: 2481.5 },
    { id: 'cannes-17', aero: 'cannes', noms: ['17', '35'], a: { x: -19515.5, z: 12798.9, y: 3.8 }, b: { x: -19313.9, z: 13917.8, y: 2.4 }, largeur: 45, longueur: 1136.9 }
  ];
  /* points de passage : au large des lieux qu’ils nomment, pour voir la côte de la fenêtre sans survoler les villes */
  var REPERES = {
    anges: { nom: 'Baie des Anges', x: 6200, z: 900 }, ferrat: { nom: 'Cap Ferrat', x: 12000, z: 1800 }, monaco: { nom: 'Monaco', x: 18800, z: -6000 },
    menton: { nom: 'Large de Menton', x: 25200, z: -6800 }, italie: { nom: 'Large de Monaco', x: 23500, z: 2500 }, large: { nom: 'Large de Nice', x: 8000, z: 12000 },
    antibes: { nom: 'Cap d’Antibes', x: 1000, z: 17200 }, lerins: { nom: 'Îles de Lérins', x: -8500, z: 19200 }, croisette: { nom: 'La Croisette', x: -13500, z: 15200 },
    napoule: { nom: 'Golfe de La Napoule', x: -18600, z: 17400 }, sud: { nom: 'Grand large', x: 9500, z: 18800 }
  };
  /* où l’avion commence, déjà en vol : juste après un décollage, ou loin en mer */
  var DEPARTS = { nice: { nom: 'Nice', x: 3500, z: -700, cap: 80 }, cannes: { nom: 'Cannes', x: -19150, z: 14900, cap: 170 }, sud: { nom: 'Le large', x: 16500, z: 18200, cap: 268 } };
  var CHEMINS = {
    'nice>nice': ['anges', 'ferrat', 'monaco', 'menton', 'italie', 'large'], 'cannes>nice': ['napoule', 'croisette'], 'sud>nice': ['sud', 'antibes'],
    'nice>cannes': ['anges', 'large', 'antibes', 'lerins'], 'sud>cannes': ['sud', 'antibes', 'lerins'], 'cannes>cannes': ['napoule', 'lerins', 'antibes', 'lerins']
  };
  var DEMOS = [
    { id: 'monaco', nom: 'Nice, tour par Monaco', de: 'nice', vers: 'nice', par: ['monaco'] },
    { id: 'cannes-nice', nom: 'De Cannes à Nice', de: 'cannes', vers: 'nice', par: [] },
    { id: 'sud', nom: 'Arrivée par la mer', de: 'sud', vers: 'nice', par: [] }
  ];

  /*
   * plan({de:'nice'|'cannes'|'sud', vers:'nice'|'cannes'|'nice-04r/22L'…, par:['monaco' | {nom, x, z, alt}], avion:'comete', alt:m, pistes})
   *   → {nom, de, vers, avion, approche:'nice-04r/04R', depart:{x, z, cap, alt, vitesse}, points:[{nom, x, z, alt, vitesse}], longueur}
   * Le dernier point est l’entrée de l’axe de la piste. null si le lieu est inconnu. « par » vide ou absent : le chemin habituel.
   */
  function plan(o) {
    o = o || {};
    var P = GG.sim.vol.AVIONS[o.avion || 'comete'], de = String(o.de || 'nice').split('-')[0], vers = String(o.vers || 'nice'), l = o.pistes || PISTES, q = null, i, s = 0, S, k, noms, pts = [], x, z, prec, n, c;
    if (!P || !DEPARTS[de]) return null;
    var R = reglages(P), VT = P.vitesses, jet = R.jet, H = nb(o.alt, jet ? 1000 : P.masse > 9000 ? 550 : 450), vC = (jet ? 0.80 : 0.88) * VT.croisiere, vB = min(vC, (jet ? 1.45 : 1.40) * VT.vref);
    if (vers === 'nice') vers = 'nice-04r/04R'; else if (vers === 'cannes') vers = 'cannes-17/35';
    c = vers.split('/');
    for (i = 0; i < l.length; i++) if (l[i].id === c[0]) { q = l[i]; s = c[1] === l[i].noms[1] ? 1 : 0; }
    if (!q) return null;
    S = sensPiste(q, s, P);
    var hR = (P._ || GG.sim.vol.preparer(o.avion || 'comete')).hRepos, dE = 1.15 * R.dInt + 1000;
    /* l’axe doit commencer dans la zone dessinée */
    while (dE > 4500 && (abs(S.z - S.uz * dE) > 19800 || abs(S.x - S.ux * dE) > 28000)) dE -= 250;
    function pose(p, alt, v) { pts.push({ nom: p.nom, x: p.x, z: p.z, alt: Math.round(nb(p.alt, alt)), vitesse: nb(p.vitesse, v) }); }
    noms = o.par || [];
    k = de + '>' + q.aero;
    /* un détour demandé qui est déjà sur le chemin habituel ne change rien ; sinon il s’y ajoute */
    var hab = CHEMINS[k] || [], liste = [], vu = noms.length === 0;
    for (i = 0; i < noms.length; i++) if (typeof noms[i] === 'string' && hab.indexOf(noms[i]) >= 0) vu = true;
    if (vu) liste = hab.slice(); else liste = noms.slice();
    for (i = 0; i < liste.length; i++) { x = typeof liste[i] === 'string' ? REPERES[liste[i]] : liste[i]; if (!x) return null; pose(x, H, vC); }
    /* de quel côté arrive-t-on ? s’il faut se retourner pour s’aligner, une étape de base évite le demi-tour sur l’axe */
    x = S.x - S.ux * dE; z = S.z - S.uz * dE; prec = pts.length ? pts[pts.length - 1] : DEPARTS[de];
    n = angle(S.cap - atan2(x - prec.x, -(z - prec.z)));
    var hE = min(H, S.y + (0.93 * dE + S.vise) * S.tan + hR);
    if (abs(n) > 1.75) {
      c = (prec.x - S.x) * -S.uz + (prec.z - S.z) * S.ux > 0 ? 1 : -1;
      var L = 2.6 * vB * vB / (G * tan(0.88 * R.phi));
      pose({ nom: 'Étape de base', x: x - S.uz * c * L, z: z + S.ux * c * L }, min(H, hE + 0.04 * L), vB);
    }
    pose({ nom: 'Axe de la piste ' + S.nom, x: x, z: z }, hE, vB);
    var D = DEPARTS[de], lg = 0; prec = D;
    for (i = 0; i < pts.length; i++) { lg += hyp(pts[i].x - prec.x, pts[i].z - prec.z); prec = pts[i]; }
    return {
      nom: (de === 'sud' ? 'Du large à ' : de === q.aero ? 'Boucle depuis ' : 'De ' + D.nom + ' à ') + (q.aero === 'nice' ? 'Nice' : 'Cannes'), de: de, vers: q.aero, avion: o.avion || 'comete', approche: S.id + '/' + S.nom,
      depart: { x: D.x, z: D.z, cap: D.cap, alt: de === 'sud' ? H : jet ? 450 : 300, vitesse: de === 'sud' ? vC : vB }, points: pts, longueur: lg + dE
    };
  }

  GG.sim.pilote = { creer: creer, plan: plan, DEMOS: DEMOS, REPERES: REPERES, PISTES: PISTES, sensPiste: sensPiste, jusquAuxFreins: jusquAuxFreins, reglages: reglages, poussee: pousseeUn, gazPour: gazPour, KT: KT };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.pilote;
})(typeof self !== 'undefined' ? self : globalThis);
