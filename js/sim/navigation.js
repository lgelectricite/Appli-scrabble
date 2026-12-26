/*
 * GGgames — Ciel d’Azur : la navigation dans toute l’Europe (pur calcul, sans DOM ni WebGL, testé dans Node ; contrat : docs/EUROPE.md, § 5.5).
 *
 *   Tout est ABSOLU (docs/EUROPE.md, § 1), caps du quadrillage en degrés, vitesses indiquées en m/s (sauf depart.vitesse, vraie), kg, secondes.
 *   Une piste et son sens s’écrivent « id/nom » : 'LFPG-08R-26L/26L'. Rien de ce que rend la base n’est modifié ; un vol fabriqué ne change plus.
 *   Au menu, il suffit de : outils, europe, avion-vol, avion-pilote, navigation.
 *
 *   var N = GG.sim.navigation;
 *   N.preparer({plan, avion, vent: {de, force}, ventArrivee, base, realiste})          ventArrivee : celui de là-bas, quand on le connaît ; à défaut, vent
 *        → {vol, depart, destination, piste, alertes: [texte]} | {refus: texte}       d’un plan enregistré à tout ce qu’il faut pour partir
 *        depart : {piste, sens, carburant} ou, en vol, {x, y, z, cap, vitesse (vraie), pente, gaz, volets, train, carburant}
 *        destination : {piste, sens} | null ; piste : 'id/nom' de l’arrivée, à défaut du départ ; vol : null si l’on se promène
 *   N.fabriquer({de, vers, approche, etapes, avion, vent, ventArrivee, alt, carburant, base, realiste}) → vol | {refus}
 *        de : 'LFPO', 'id/nom' ou {x, y, z, cap, nom} en vol ; vers : 'LIRF' | null ; approche : 'id/nom' imposée ; etapes : [{aero} | {x, z, nom}]
 *        vol = {nom, de, vers, avion, depart, points, approche: 'id/nom' | null, piste: la piste absolue | null, longueur, duree, carburant (à emporter),
 *               reserve, consomme, croisiere: {alt, vitesse, mach}, alertes}
 *        points[k] = {nom, genre, x, z, alt, vitesse, dist, temps, carburant} ; dist et temps CUMULÉS depuis le départ, carburant : ce qui reste à bord.
 *        genre : 'montee' | 'croisiere' | 'route' | 'etape' | 'descente' | 'arrivee' | 'base' | 'axe'. Le dernier point est l’entrée de l’axe de la piste.
 *   N.depuisIci({x, y, z, cap, vitesse, carburant}, 'id/nom', {avion, base, vent, ventArrivee}) → vol         d’où l’on est jusqu’à cette piste
 *   N.locale(vol, origine, a) → route pour p.mode({route})     points locaux, k (même numérotation que vol.points), piste 'id/nom' ; le pilote arme
 *                                                 l’approche lui-même quand la piste est là et proche
 *   N.suivi(vol, {x, z, vsol, route?, carburant?}, k, sortie) → {i, nom, dist, cap, ete, reste, arrivee, carburant, reserve}
 *                                                 k : le i d’avant (il avance seul ; −1 : à chercher) ; après le dernier point i = points.length, c’est la piste ;
 *                                                 dist et reste en mètres, ete et arrivee en secondes, carburant : à l’arrivée, reserve : ce qu’il doit en rester (kg)
 *   N.utilisable(avion, piste, s, {vent, realiste, decollage, masse}) → {ok, besoin, raison, juste}       raison : refus, ou mise en garde si ok ; besoin (m) :
 *                                                 15 % de marge comprise ; sans masse : le plein ordinaire au départ, ce qu’il en reste à l’arrivée
 *   N.meilleurePiste(avion, A, vent, base, {decollage, vers: {x, z}, realiste, masse}) → 'id/nom' | null
 *   N.barre(avion, piste, s, base) → même sans vent, le pilote automatique renoncerait à s’y poser, trop haut au sortir des montagnes
 *   N.ailleurs(avion, A, vent, base, {realiste}) → le nom de l’aéroport de ligne le plus proche de A où un avion de ligne se pose tout seul, ou ''
 *   N.ils(piste, s, {x, y, z, avion?}, sortie) → {actif, loc, pente, planRecu, distance, dme, nom, aero, freq, cap, plan}
 *                                                 loc > 0 : l’axe est à droite ; pente > 0 : le plan est au-dessus ; distance le long de l’axe, dme
 *                                                 en ligne droite (m) ; plan : degrés. « avion » : son identifiant, pour viser son point de toucher
 *   N.survol(base, x, z) → 'Près de Paris' | 'Mer du Nord' | ''             où l’on est, quand on se promène ; '' : ni ville ni terrain à la ronde
 *   N.frequence(id, nom, base?) → '109,95'       deux bouts d’un même aéroport n’ont jamais la même
 *   N.rayonAction(avion, kg) → {autonomie (m, réserve comprise), plafond (m)}
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, G = 9.80665, RHO0 = 1.225, KT = 0.514444;
  var sin = Math.sin, cos = Math.cos, tan = Math.tan, abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min, pow = Math.pow, atan2 = Math.atan2, ceil = Math.ceil, round = Math.round;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function hyp(x, z) { return sqrt(x * x + z * z); }
  function angle(d) { while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d; }
  function degres(r) { return (r / RAD % 360 + 360) % 360; }
  function versCap(p, q) { return atan2(q.x - p.x, -(q.z - p.z)); }
  /* 1950 → « 1 950 », avec une espace fine insécable */
  function milliers(n) { n = String(round(n)); return n.length > 3 ? n.slice(0, -3) + '\u202f' + n.slice(-3) : n; }
  function Vol() { return GG.sim.vol; }
  function Pilote() { return GG.sim.pilote; }

  /* ================================================================== ce que la fiche de vol ne dit pas */

  /*
   * haut : croisière des longues étapes (m) ; toit : jusqu’où l’on monte pour passer une montagne ; garde : hauteur tenue au-dessus des sommets ;
   * reserve : trois quarts d’heure d’attente (kg) ; bas, haute : pentes de piste que le pilote automatique accepte pour se poser, en descente et en montée
   * (tangente) ; reel : la même en montée, quand l’avion est réglé sur « réaliste » ; envol : de quoi retrouver les distances de décollage mesurées sur le
   * modèle de vol, à mieux que 20 % près de 0 à 2 500 m, de −6 à +6 % de pente, léger ou plein (roulement, secondes en l’air, part de la montée).
   */
  var FICHES = {
    cigale: { haut: 2400, toit: 4600, garde: 300, reserve: 19, bas: -0.04, haute: 0.12, reel: 0.15, envol: [1.12, 4.1, 1.26] },
    mistral: { haut: 3000, toit: 4600, garde: 300, reserve: 32, bas: -0.03, haute: 0.04, reel: 0.15, envol: [1.73, 6.7, 1] },
    pelican: { haut: 4500, toit: 6600, garde: 300, reserve: 530, bas: -0.025, haute: 0.15, reel: 0.15, envol: [1.46, 3.5, 1] },
    comete: { haut: 11000, toit: 12000, garde: 600, reserve: 1300, bas: -0.02, haute: 0.15, reel: 0.15, envol: [1.03, -2.1, 6.9] },
    zenith: { haut: 11000, toit: 12000, garde: 600, reserve: 4900, bas: -0.025, haute: 0.15, reel: 0.15, envol: [1.02, -0.8, 6] }
  };

  /* tout ce qui se déduit de la fiche, une fois par avion */
  var AVIONS = {}, PAS = 1000, NIVEAUX = 14;
  function avionDe(id) {
    if (AVIONS[id]) return AVIONS[id];
    var P = Vol() && Vol().AVIONS[id], F = FICHES[id];
    if (!P || !F) return null;
    var K = Vol().preparer(id), R = Pilote().reglages(P), jet = R.jet, v = P.vitesses, T = { id: id, P: P, F: F, R: R, K: K, jet: jet, hR: K.hRepos }, i, j;
    T.vC = (jet ? 0.97 : 0.88) * v.croisiere; T.vA = min(T.vC, 250 * KT); T.vB = min(T.vC, (jet ? 1.45 : 1.40) * v.vref);          /* croisière, sous 3 000 m, dernières étapes */
    T.vM = jet ? T.vA : min(T.vC, 1.15 * v.vy);                  /* en montée : un avion à hélice monte moins vite qu’il ne vole */
    T.pente = jet ? 0.045 : 0.035; T.raide = jet ? 0.055 : 0.05; T.marge = jet ? 8000 : 3000;          /* descente prévue, descente au plus, distance pour ralentir */
    T.dE = 1.15 * R.dInt + 1000;                                 /* l’entrée de l’axe, avant l’endroit où le pilote le prend */
    T.rayon = function (w, y) { return w * w / (G * tan(0.88 * R.phi)) * (y ? RHO0 / Vol().densite(min(y, 3500)) : 1); };          /* w : vitesse indiquée ; y : altitude */
    T.large = jet ? 2500 : 1200;          /* largeur surveillée de chaque côté de la route */
    T.vide = P.masse - P.carburant.depart; T.plein = P.carburant.max; T.arrive = min(P.carburant.depart, max(2 * F.reserve, 0.4 * P.carburant.depart));          /* arrive : ce qu’il reste d’ordinaire en approche (kg) */
    T.table = [[], []];
    for (i = 0; i < 2; i++) for (j = 0; j < NIVEAUX; j++) T.table[i].push(regime(T, j * PAS, T.vide + (i ? T.plein : F.reserve)));
    return (AVIONS[id] = T);
  }

  /* à cette altitude et à cette masse : vitesses vraies, consommations (kg/s) et montée, avec les courbes du modèle de vol et des systèmes */
  function regime(T, y, m) {
    var P = T.P, V = Vol(), A = Pilote(), rho = V.densite(y), sg = rho / RHO0, th = max(0.7519, 1 - 2.25577e-5 * y), W = m * G, M = P.moteur, n = M.x.length, k, v, d, t, vz, o = {};
    function trainee(w) { var q = 0.5 * rho * P.surface * w * w, c = W / q; return q * (P.trainee.cx0 + (P.trainRentrant ? 0 : P.trainee.train) + P.trainee.induite * c * c + V.trainOnde(P, w / V.son(sg))); }
    function pousse(w) { return n * A.poussee(P, 1, w, rho); }
    function debit(w, f) {
      var g = A.gazPour(P, max(0, f) / n, w, rho), x = min(0.9, w / 335);
      if (T.jet) return n * M.conso * M.poussee0 * (0.067 + V.dosage(M, g)) * pow(th, 5.7559) * pow(1 + 0.2 * x * x, 3.5);
      return n * M.puissance * M.conso / 3.6e6 * max(0.04, (0.03 + 0.97 * g) * (M.genre === 'piston' ? max(0.1, 1.13 * sg - 0.13) : min(1, pow(sg, 0.7) * 1.06)));
    }
    v = min(y < 2900 ? T.vA : T.vC, 0.93 * V.vitesseLimite(P, sg)) / sqrt(sg);
    for (k = 0; k < 40 && pousse(v) < 1.02 * trainee(v); k++) v *= 0.98;          /* l’air manque : il vole moins vite */
    d = trainee(v); o.v = v; o.q = debit(v, d); o.qd = debit(v, d - W * T.pente);
    vz = v * (0.96 * pousse(v) - d) / W;
    if (!T.jet && v > T.vM / sqrt(sg)) { v = T.vM / sqrt(sg); vz = v * (0.96 * pousse(v) - trainee(v)) / W; }
    if (vz < T.R.vzM) { v = max(0.8 * v, v - (T.jet ? 6 : 4) / sqrt(sg)); d = trainee(v); t = 0.96 * pousse(v); vz = v * (t - d) / W; }          /* plein gaz, le pilote laisse un peu de vitesse pour monter */
    o.vm = v; o.vz = min(vz, T.R.vzM); o.qm = debit(v, trainee(v) + W * o.vz / v);
    return o;
  }
  var ETAT = { v: 0, q: 0, qd: 0, vm: 0, vz: 0, qm: 0 };
  function etat(T, y, kg) {
    var x = borne(y / PAS, 0, NIVEAUX - 1.001), j = x | 0, u = x - j, w = borne((kg - T.F.reserve) / (T.plein - T.F.reserve), 0, 1), a = T.table[0], b = T.table[1], k;
    for (k in ETAT) ETAT[k] = (1 - w) * (a[j][k] * (1 - u) + a[j + 1][k] * u) + w * (b[j][k] * (1 - u) + b[j + 1][k] * u);
    return ETAT;
  }
  /* jusqu’où il monte encore franchement (m) */
  function plafond(T, kg) { var y = 1000; while (y < T.F.toit && etat(T, y + 100, kg).vz > (T.jet ? 2 : 0.8)) y += 100; return y; }

  function rayonAction(id, kg) {
    var T = avionDe(id), y, e, c;
    if (!T) return null;
    kg = nb(kg, T.plein); y = min(T.F.haut, plafond(T, kg)); e = etat(T, y, kg / 2);
    c = kg - T.F.reserve - y / max(1, e.vz) * (etat(T, y / 2, kg).qm - etat(T, y, kg / 2).q) - (T.jet ? 0.1 : 0.05) * T.F.reserve;          /* la montée coûte plus que la croisière */
    e = etat(T, y, kg / 2);
    return { autonomie: max(0, c / 1.05 / e.q * e.v), plafond: plafond(T, kg) };
  }

  /* ================================================================== pistes */

  function base() { return GG.sim.europe && GG.sim.europe.charge ? GG.sim.europe.charge.prete() : null; }
  /* 'id/nom' → {q, s} ; le nom peut manquer */
  function bout(B, cle) {
    var m = String(cle || '').split('/'), q = B && B.piste(m[0]);
    if (!q) return null;
    return { q: q, s: m[1] === q.noms[1] ? 1 : 0, cle: q.id + '/' + (m[1] === q.noms[1] ? q.noms[1] : q.noms[0]) };
  }
  function parNom(B, A, nom) {
    var l = B.pistes(A), i, s;
    for (i = 0; i < l.length; i++) for (s = 0; s < 2; s++) if (l[i].noms[s] === nom) return { q: l[i], s: s, cle: l[i].id + '/' + nom };
    return null;
  }
  function sensDe(T, q, s) { return Pilote().sensPiste(q, s, T.P); }
  /* jusqu’où l’axe est dégagé devant ce bout (m) ; la base ne le dit pas pour les pistes de la Côte d’Azur : mesuré sur leur relief détaillé */
  var ICI = { 'nice-04r': [24000, 8200], 'nice-04l': [24000, 8700], 'cannes-17': [13200, 24000], 'cannes-04': [6600, 24000], 'cipieres-07': [24000, 24000] };
  function portee(q, s) { return (q.portees || ICI[q.id] || [24000, 24000])[s]; }
  function molle(q) { return (q.surface || 'dur') !== 'dur'; }
  /* vent dans le dos (m/s, négatif : de face) */
  function dos(vent, cap) { return vent && vent.force ? -vent.force * cos(cap - nb(vent.de, 0) * RAD) : 0; }
  function laBas(o) { return o.ventArrivee || o.vent; }

  /* de quoi se poser et s’arrêter : le calcul du pilote automatique quand il juge sa piste */
  function besoinPose(T, q, S, o) {
    var P = T.P, m = nb(o.masse, T.vide + T.arrive), w = dos(o.vent, S.cap), h = molle(q);
    var v = max((P.crans.length < 2 ? 1.03 : 1) * P.vitesses.vref, 1.24 * P.vitesses.vs0) * sqrt(m / P.masse) / sqrt(Vol().densite(S.y) / RHO0) + (w > 0 ? w : 0.5 * w);
    var dec = max(0.8, P.freinage * G * (T.K.classique ? 0.68 : 1) * (h ? 0.75 : 1) + G * S.monte + (h ? 0.6 : 0));
    return Pilote().jusquAuxFreins(T.id, P, S, v, o.realiste) + pow(0.96 * v, 2) / (2 * dec);
  }
  /* de quoi décoller, en m : {roule: jusqu’à quitter le sol, passe: jusqu’à 15 m de haut} ; 1e5 : il n’y arrivera pas */
  function besoinDeco(T, q, S, o) {
    var P = T.P, V = Vol(), rho = V.densite(S.y), m = nb(o.masse, P.masse), n = P.moteur.x.length, w = dos(o.vent, S.cap), v = 1.07 * P.vitesses.vr * sqrt(m / P.masse) / sqrt(rho / RHO0), h = molle(q), vs = max(8, v + (w > 0 ? w : 0.5 * w)), r;
    var a = n * Pilote().poussee(P, 1, 0.7 * v, rho) / m - G * (0.045 + (h ? 0.03 : 0) + S.monte), g = n * Pilote().poussee(P, 1, v, rho) / (m * G) - 0.095 - S.monte;
    if (a < 0.3 || g < 0.01) return { roule: 1e5, passe: 1e5 };
    r = T.F.envol[0] * vs * vs / (2 * a);
    return { roule: r, passe: r + T.F.envol[1] * vs + T.F.envol[2] * 15 / min(g, 0.2) };
  }

  function utilisable(id, q, s, o) {
    var T = avionDe(id), r = { ok: true, besoin: 0, raison: '', juste: false }, S, F, lg, n, p, v, w, mini;
    if (!T || !q) { r.ok = false; r.raison = 'Piste inconnue'; return r; }
    o = o || {}; S = sensDe(T, q, s); F = T.F; lg = S.fin === undefined ? S.lg : S.fin;
    function garde(t) { r.juste = true; if (!r.raison) r.raison = t; }
    if (o.decollage) {
      if (T.jet && q.pentes && !q.pentes[1 - s]) { r.ok = false; r.raison = 'Relief trop proche pour cet avion'; return r; }
      p = besoinDeco(T, q, S, o); n = p.roule + (p.passe - p.roule) * borne(1 + 8 * S.monte, 0.25, 1); mini = 1.15 * p.roule; p = 1.1 * n;          /* en descente, le sol s’éloigne tout seul au bout de la piste */
    } else {
      if (!S.plan) { r.ok = false; r.raison = 'Relief dans l’axe'; return r; }
      n = besoinPose(T, q, S, o); mini = (o.realiste ? 1 : 1.02) * n + 0.4 * T.P.envergure; p = 1.15 * n;          /* l’arrondi assisté est un peu moins régulier */
    }
    r.besoin = n > 9e4 ? 0 : ceil(p / 10) * 10;
    if (lg < mini) { r.ok = false; r.raison = n > 9e4 ? 'Trop haut ou trop pentu pour décoller avec cet avion' : 'Piste de ' + milliers(lg) + '\u00a0m, il en faut ' + milliers(r.besoin); return r; }
    if (lg < p) garde('Piste courte\u00a0: ' + milliers(lg) + '\u00a0m, il en faudrait ' + milliers(r.besoin));
    /* à partir de 6 m/s dans le dos, le pilote automatique remet les gaz : c’est dit avant tout le reste, et rien ne sert d’essayer l’autre bout s’il est barré */
    w = dos(o.vent, S.cap); if (w >= 6) r.raison = ''; if (w > 5) garde('Vent arrière\u00a0: ' + milliers(w * 3.6) + '\u00a0km/h' + (o.decollage || w < 6 || S.autre ? '' : ', posez-vous à la main'));
    if (!o.decollage) {
      if (S.monte < (o.realiste ? max(F.bas, -0.022) : F.bas) || S.monte > (o.realiste ? F.reel : F.haute) + 0.01) { if (w < 6) r.raison = ''; garde('Piste en forte pente\u00a0: posez-vous à la main'); }          /* ce que le joueur aura à faire passe avant « piste courte » */
      if (portee(q, s) < 3000) garde('Guidage court\u00a0: finissez à la main');
      v = T.P.vitesses.vref / sqrt(Vol().densite(S.y) / RHO0);          /* vent dans le dos, la descente est plus raide dans l’air que sur le sol */
      if (S.plan > 4.45) garde('Descente ' + (S.tan * (v + w) / v > 1.02 * tan(T.R.raide * RAD) ? 'très raide' : 'raide') + '\u00a0: ' + String(S.plan).replace('.', ',') + '°');
    }
    if (T.P.masse > 40000 && molle(q)) garde('Piste ' + (q.surface === 'herbe' ? 'en herbe' : q.surface === 'neige' ? 'en neige' : 'en terre') + '\u00a0: trop molle pour cet avion');
    if (q.largeur < 0.45 * T.P.envergure + 4) garde('Piste étroite\u00a0: ' + milliers(q.largeur) + '\u00a0m');
    return r;
  }

  /*
   * Les bouts de piste d’un aéroport, du meilleur au moins bon : assez longs, face au vent, l’axe dégagé, du dur, sans détour inutile. c : ce qui déplaît,
   * en mètres de détour qu’on ferait pour l’éviter. Un avion trop grand pour toutes les pistes : liste vide.
   */
  function classer(id, A, vent, B, o) {
    var T = avionDe(id), l = B.pistes(A), r = [], i, s, u, q, S, c, w, d, p, lg;
    for (i = 0; i < l.length; i++) for (s = 0; s < 2; s++) {
      q = l[i]; u = utilisable(id, q, s, { vent: vent, realiste: o.realiste, decollage: o.decollage, masse: o.masse });
      if (!u.ok) continue;
      S = sensDe(T, q, s); w = dos(vent, S.cap); d = o.decollage ? 1 - s : s; p = portee(q, d);          /* on décolle au-dessus de l’axe d’en face */
      c = (w > 0 ? 14 * w : 3 * max(w, -6)) + (vent && vent.force ? abs(vent.force * sin(S.cap - nb(vent.de, 0) * RAD)) : 0);
      c += 45 * max(0, 1 - p / (T.jet ? 20000 : 11000)) + (q.pentes ? q.pentes[d] ? 12 * (q.pentes[d] - 3) : 200 : 0);
      c += molle(q) ? T.P.masse > 9000 ? 80 : 4 : 0;
      lg = S.fin === undefined ? S.lg : S.fin; c -= min(24, 14 * (lg / max(1, u.besoin) - 1)) + min(10, 0.2 * q.largeur);
      if (u.juste) c += lg < u.besoin ? 160 : w > 5 ? 200 : 40;          /* une piste courte, seulement faute de mieux */
      if (o.decollage) c += 150 * max(0, S.monte - 0.02) - 60 * max(0, min(0.1, -S.monte)); else c += 200 * max(0, -S.monte - 0.01) + min(150, max(0, exces(T, B, S, p, 30000)) / 4);
      if (o.vers) c += 5 * abs(angle(S.cap - (o.decollage ? versCap(S, o.vers) : versCap(o.vers, S))));
      r.push({ cle: q.id + '/' + S.nom, q: q, s: s, S: S, p: p, c: 300 * c });
    }
    return r.sort(function (a, b) { return a.c - b.c; });
  }
  /* de combien le relief de l’axe, passé la portée, laisse l’avion trop haut pour retrouver le plan de descente (m) : au-delà de 0, le pilote ferait un tour de plus */
  function exces(T, B, S, port, loin) {
    var d, e = -1e4, x, z;
    for (d = port + 500; d <= loin; d += 2000) { x = S.x - S.ux * d; z = S.z - S.uz * d; e = max(e, B.sommet(x, z, x, z, 800) + 150 - S.y - (d + S.vise) * S.tan - permis(T, S, d)); }
    return e;
  }
  /* hauteur au-dessus du plan que le pilote sait encore rattraper, à la distance d de la piste ; sur un plan déjà raide, presque rien */
  function permis(T, S, d) {
    var k = borne((T.R.raide - S.plan) / 3, 0.15, 1);
    return 25 * k + max(0.045 * k, 0.78 * (min(0.14, 0.9 * tan(T.R.raide * RAD)) - S.tan)) * max(0, d - max(0.2 * T.R.dInt, 130 / S.tan));
  }

  /*
   * Un avion de ligne qui débouche des montagnes trop haut (trop : m au-dessus de ce que le pilote rattrape) n’a pas la place de tourner dans la vallée : passé
   * cette hauteur, d’autant plus petite que le plan est raide et l’air rare, le pilote automatique renonce ; au-delà de 5,6°, il ne rattrape plus rien. Avec sept
   * kilomètres d’axe dégagé (p), la vallée a la place de ses cercles, penchés dans le vent : il y descend de bien plus haut (Sion 07, Tivat 32), sauf aux terrains
   * les plus hauts (Samedan). Mesuré sur 400 voyages ; dans toute l’Europe, elle sonne à quinze bouts de piste.
   */
  function renoncera(T, S, trop, p) { return T.jet && trop > (S.plan > 5.6 ? 10 : max(10, 1650 - 500 * (S.plan - 3) - 0.33 * S.y, p < 6900 ? 0 : 2200 - S.y)); }
  /* renoncerait-il à ce bout-là, d’après ce que l’axe survole ? Vingt-cinq mètres de plus : le vol entier arrive un peu plus haut. À 6 m/s dans le dos, il remet les gaz. e : {S, p : la partie dégagée de l’axe} */
  function refuse(T, B, e, vent) { return dos(vent, e.S.cap) >= 6 || e.p >= 3000 && renoncera(T, e.S, exces(T, B, e.S, e.p, 30000) + 25, e.p); }
  /* s’y poserait-il tout seul ? Moins de trois kilomètres d’axe dégagé, il finit à la main */
  function seposera(T, B, e, vent) { return e.p >= 3000 && !refuse(T, B, e, vent); }

  /* le terrain de ligne le plus proche de A où cet avion de ligne se pose tout seul, D excepté : celui d’où l’on part. Son nom, '' : aucun à moins de 300 km */
  function ailleurs(T, B, A, D, vent, realiste) {
    var l = T.jet ? B.pres(A.x, A.z, 300000) : [], i, v, e;
    for (i = 0; i < l.length; i++) {
      v = l[i].a; if (v === A || v === D || !v.ligne) continue;
      e = classer(T.id, v, vent, B, { realiste: realiste })[0];
      if (e && seposera(T, B, e, vent) && !utilisable(T.id, e.q, e.s, { vent: vent, realiste: realiste }).raison) return B.lieu(v) === B.lieu(A) ? B.titre(v) : B.lieu(v);
    }
    return '';
  }
  /* il renoncerait au bout b de l’aéroport A : un autre bout où il se pose ({vol} : ce vol-ci, vers ce bout-là), sinon un autre aéroport. ou : son nom. o : ce qu’a reçu fabriquer */
  function mieux(o, T, B, D, A, b) {
    var w = laBas(o), l = classer(T.id, A, w, B, { realiste: o.realiste }), q = { seul: true }, i, k, v;
    for (k in o) q[k] = o[k];
    for (i = 0; i < l.length; i++) if (l[i].cle !== b.cle && seposera(T, B, l[i], w)) { q.approche = l[i].cle; v = fabriquer(q); if (!v.refus && !/à la main/.test(v.alertes.join())) return { vol: v, ou: 'la piste\u00a0' + l[i].S.nom }; }
    return { ou: ailleurs(T, B, A, D, w, o.realiste) };
  }

  /* un avion de ligne arrive de préférence par un bout où son pilote automatique ne renoncerait pas */
  function meilleurePiste(id, A, vent, B, o) {
    var T = avionDe(id), l, i;
    B = B || base(); o = o || {};
    if (typeof A === 'string') A = B && B.aeroport(A);
    if (!T || !A || !B) return null;
    l = classer(id, A, vent, B, o);
    if (T.jet && !o.decollage && l[1] && refuse(T, B, l[0], vent)) for (i = 1; i < l.length; i++) if (seposera(T, B, l[i], vent)) return l[i].cle;
    return l.length ? l[0].cle : null;
  }

  /* ================================================================== ILS */

  /* quarante canaux, comme les vrais : 108,10 ; 108,15 ; 108,30 … 111,95. Ceux de Nice sont les vrais, les autres sont inventés. */
  var VRAIES = { 'nice-04r/04R': 19, 'nice-04l/04L': 26 }, CANAUX = {};
  function canal(n) { n = 10810 + 20 * (n >> 1) + 5 * (n & 1); return (n / 100).toFixed(2).replace('.', ','); }
  function hache(t) { var h = 2166136261, i; for (i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return h >>> 0; }
  function frequence(id, nom, B) {
    var cle = id + '/' + nom, q, l, i, s, h, n, pris = {}, m = /^(.*)-[^-]*-[^-]*$/.exec(id);
    if (CANAUX[cle]) return CANAUX[cle];
    if (VRAIES[cle] !== undefined) return (CANAUX[cle] = canal(VRAIES[cle]));
    B = B || base(); q = B && B.piste(id);
    /* sans la base, on ne connaît pas les voisines : le canal vient de l’identifiant seul, et n’est pas retenu */
    if (!q) { h = hache(m ? m[1] : id); return canal((h + 7 * (hache(cle) % 40)) % 40); }
    /* tout l’aéroport d’un coup : un départ tiré de son nom, puis un pas premier avec 40 */
    l = B.pistes(q.terrain); h = hache(q.terrain); n = h % 40;
    for (i = 0; i < l.length; i++) for (s = 0; s < 2; s++) { cle = l[i].id + '/' + l[i].noms[s]; if (VRAIES[cle] !== undefined) pris[VRAIES[cle]] = 1; }
    for (i = 0; i < l.length; i++) for (s = 0; s < 2; s++) {
      cle = l[i].id + '/' + l[i].noms[s];
      if (VRAIES[cle] !== undefined) { CANAUX[cle] = canal(VRAIES[cle]); continue; }
      do n = (n + 11) % 40; while (pris[n] && Object.keys(pris).length < 40);
      pris[n] = 1; CANAUX[cle] = canal(n);
    }
    return CANAUX[id + '/' + nom] || canal(h % 40);
  }

  /* mêmes formules que les aiguilles du jeu et que le directeur de vol */
  function ils(q, s, p, o) {
    var a = s ? q.b : q.a, b = s ? q.a : q.b, dx = b.x - a.x, dz = b.z - a.z, l = sqrt(dx * dx + dz * dz), ux = dx / l, uz = dz / l, T = p.avion ? avionDe(p.avion) : null;
    var x = p.x - a.x, z = p.z - a.z, d = -(x * ux + z * uz), c = -x * uz + z * ux, plan = q.pentes ? q.pentes[s] : l < 800 ? 4 : 3, vise, dv, haut, y;
    vise = T ? sensDe(T, q, s).vise : l > 2000 ? 300 : l > 900 ? 150 : 60;
    dv = d + vise; y = p.y - (T ? T.hR : 0); haut = y - a.y;
    o = o || {};
    o.nom = q.noms[s]; o.aero = q.terrain || q.aero; o.freq = frequence(q.id, o.nom); o.cap = degres(atan2(dx, -dz)); o.plan = plan;
    o.distance = max(0, d); o.dme = sqrt(x * x + z * z + haut * haut);
    o.actif = !!plan && d < 46000 && d > -l && (d <= 0 ? abs(c) < 400 : abs(c) < 0.7002 * (d + 0.8 * l + 200));          /* ± 35° depuis l’antenne, au bout de la piste */
    o.planRecu = o.actif && dv > 40 && dv < 18500 && abs(c) < 0.14 * dv + 100;
    o.loc = o.actif ? borne(-c / ((max(d, 0) + 0.8 * l + 200) * 0.043661), -1, 1) : 0;
    o.pente = o.planRecu ? borne((dv * tan(plan * RAD) - haut) / (max(dv, 250) * 0.012218), -1, 1) : 0;
    return o;
  }

  /* ================================================================== le relief */

  /*
   * Ce qu’il faut d’altitude sur un petit morceau de route (m). La base ne dit que le plus haut sommet de chaque carré de 8 km : trop large au fond d’une
   * vallée. Près d’une piste, on sait mieux : son axe est dégagé des deux côtés sous la pente de son guidage, jusqu’à sa portée ; à côté de l’axe, les
   * versants montent de moins de 40 % (mesuré sur 799 pistes de montagne, vrai 97 fois sur 100).
   * C : {T, B, bouts: [les pistes du départ et de l’arrivée], part: ce qu’on garde de la marge, 1 en route, un tiers en montant}
   */
  function couloir(C, x, z) {
    var h = 1e9, i, q, S, l, c, d, e;
    for (i = 0; i < C.bouts.length; i++) {
      q = C.bouts[i]; S = q.S; l = (x - S.x) * S.ux + (z - S.z) * S.uz; d = l < 0 ? -l : max(0, l - S.lg); e = l < 0 ? 0 : 1;          /* devant le seuil, ou au-delà de l’autre bout */
      if (d >= q.p[e] || !q.t[e]) continue;
      c = abs(-(x - S.x) * S.uz + (z - S.z) * S.ux) - 120 - 0.035 * d;
      h = min(h, (l < 0 ? S.y : S.y + S.monte * min(l, S.lg)) + 0.8 * d * q.t[e] + 20 + (c > 0 ? 60 + 0.4 * c : 0));
    }
    return h;
  }
  function plancher(C, x0, z0, x1, z1) {
    var T = C.T, x = 0.5 * (x0 + x1), z = 0.5 * (z0 + z1), g = T.F.garde, h, i, d;
    for (i = 0; i < C.bouts.length; i++) { d = hyp(x - C.bouts[i].S.x, z - C.bouts[i].S.z); g = min(g, 100 + max(0, d - 6000) * (T.F.garde - 100) / 20000); }
    h = couloir(C, x, z); if (h < 1e9) h = max(h, couloir(C, x0, z0), couloir(C, x1, z1));
    return min(h, C.B.sommet(x0, z0, x1, z1, T.large) + g * (C.part || 1));
  }
  function terrain(T, b) { var q = b.q, s = b.s, S = b.S || sensDe(T, q, s); return { S: S, p: [portee(q, s), portee(q, 1 - s)], t: [S.tan, sensDe(T, q, 1 - s).tan] }; }
  /* le relief de la branche p → q, morceau par morceau : f(distance jusqu’à q, altitude qu’il faut) */
  function sonder(C, p, q, f) {
    var dx = q.x - p.x, dz = q.z - p.z, L = hyp(dx, dz), n = max(1, ceil(L / (L < 60000 ? 2000 : 4000))), k;
    for (k = 0; k < n; k++) f(L * (1 - (k + 0.5) / n), plancher(C, p.x + dx * k / n, p.z + dz * k / n, p.x + dx * (k + 1) / n, p.z + dz * (k + 1) / n));
  }
  function plusHaut(C, p, q) { var h = 0; sonder(C, p, q, function (r, b) { h = max(h, b); }); return h; }
  /* aucun point sous le relief des deux branches qu’il touche ; le pilote garde son altitude, puis descend à 3,6 % au moins (voler) */
  function relever(C, dep, pts, n) {
    var i, p, q, fort;
    function vu(r, b) { if (b > q.alt + 0.036 * max(0, r - 600)) q.alt = ceil((b - 0.036 * max(0, r - 600)) / 10) * 10; fort = max(fort, b); }
    for (i = pts.length - 1; i >= n; i--) { p = i ? pts[i - 1] : dep; q = pts[i]; fort = 0; sonder(C, p, q, vu); if (i && p.alt < fort) p.alt = ceil(fort / 10) * 10; }
    return pts;
  }

  /* contourner ce qu’on ne peut pas survoler : le plus court chemin dans les carrés de 8 km où l’on passe, puis tendu comme une corde ; null : pas de passage */
  var DETOURS = {}, COTE = 8192;
  function contourner(C, p, q, haut) {
    var i0 = Math.floor(p.x / COTE), j0 = Math.floor(p.z / COTE), i1 = Math.floor(q.x / COTE), j1 = Math.floor(q.z / COTE), marge = 24, cle = [C.T.id, i0, j0, i1, j1, round(haut / 100)].join(' ');
    if (DETOURS[cle] !== undefined) return DETOURS[cle];
    var a = min(i0, i1) - marge, b = min(j0, j1) - marge, l = abs(i1 - i0) + 2 * marge + 1, h = abs(j1 - j0) + 2 * marge + 1, cout = new Float64Array(l * h).fill(1e9), par = new Int32Array(l * h).fill(-1), tas = [], prio = [], k, m, n, x, z, u, w, c, but = (j1 - b) * l + i1 - a;
    function libre(X0, Z0, X1, Z1) { return C.B.sommet(X0, Z0, X1, Z1, C.T.large) + C.T.F.garde <= haut; }
    function mettre(v, e) { var y = tas.length, z2; tas.push(v); prio.push(e); while (y > 0 && prio[z2 = (y - 1) >> 1] > e) { tas[y] = tas[z2]; prio[y] = prio[z2]; y = z2; } tas[y] = v; prio[y] = e; }
    function oter() { var v = tas[0], e = prio.pop(), t = tas.pop(), y = 0, z2, y2 = tas.length; if (y2) { while ((z2 = 2 * y + 1) < y2) { if (z2 + 1 < y2 && prio[z2 + 1] < prio[z2]) z2++; if (prio[z2] >= e) break; tas[y] = tas[z2]; prio[y] = prio[z2]; y = z2; } tas[y] = t; prio[y] = e; } return v; }
    k = (j0 - b) * l + i0 - a; cout[k] = 0; mettre(k, 0);
    while (tas.length) {
      k = oter(); if (k === but) break;
      x = k % l; z = (k - x) / l; c = cout[k];
      if (par[k] === -2) continue;
      for (m = 0; m < 8; m++) {
        u = x + [1, -1, 0, 0, 1, 1, -1, -1][m]; w = z + [0, 0, 1, -1, 1, -1, 1, -1][m];
        if (u < 0 || w < 0 || u >= l || w >= h) continue;
        n = w * l + u; if (c + (m < 4 ? 1 : 1.4142) >= cout[n]) continue;
        if (n !== but && C.B.sommet((u + a + 0.5) * COTE, (w + b + 0.5) * COTE, (u + a + 0.5) * COTE, (w + b + 0.5) * COTE, C.T.large) + C.T.F.garde > haut) continue;
        cout[n] = c + (m < 4 ? 1 : 1.4142); par[n] = k; mettre(n, cout[n] + hyp(u + a - i1, w + b - j1));
      }
    }
    if (cout[but] > 1e8) return (DETOURS[cle] = null);
    var chemin = [q], r = [], d; for (k = par[but]; k >= 0 && par[k] >= 0; k = par[k]) chemin.push({ x: (k % l + a + 0.5) * COTE, z: (Math.floor(k / l) + b + 0.5) * COTE });
    chemin.push(p); chemin.reverse();
    for (k = 0; k < chemin.length - 1; k = d) { for (d = chemin.length - 1; d > k + 1 && !libre(chemin[k].x, chemin[k].z, chemin[d].x, chemin[d].z); d--); if (d < chemin.length - 1) r.push({ x: chemin[d].x, z: chemin[d].z }); }
    return (DETOURS[cle] = r);
  }

  /* ================================================================== voler la route, sur le papier */

  /*
   * La route est volée comme le pilote automatique la vole : il monte dès qu’il peut, reste haut, puis descend vers le point suivant. Remplit dist, temps,
   * carburant et y de chaque point ; rend le profil [s, x, z, y …], qui sert à juger le relief. dep : {x, y, z, auSol, roule} ; kg : carburant au départ.
   */
  function voler(T, dep, pts, vent, kg) {
    var x = dep.x, z = dep.z, y = dep.y, s = 0, t = 0, f = vent && vent.force ? 1.5 * vent.force : 0, a = f ? nb(vent.de, 0) * RAD : 0, wx = -f * sin(a), wz = f * cos(a), prof = [0, x, z, y], i, q, L, r, ux, uz, w, e, dy, vs, ds, p, sg;
    for (i = 0; i < pts.length; i++) {
      q = pts[i]; L = hyp(q.x - x, q.z - z); r = L; ux = (q.x - x) / max(L, 1); uz = (q.z - z) / max(L, 1); w = wx * ux + wz * uz;
      if (!i && dep.auSol) { ds = min(dep.roule, 0.8 * L); p = 0.55 * T.P.vitesses.vr; e = etat(T, y, kg); t += ds / p + 8; kg -= e.qm * (ds / p + 8); s += ds; r -= ds; prof.push(s, x + ux * ds, z + uz * ds, y); }
      while (r > 0.5) {
        e = etat(T, y, kg); dy = q.alt - y; sg = q.vitesse / sqrt(pow(1 - 2.25577e-5 * y, 4.2559));
        if (dy > 1 && e.vz > 0.05) { vs = max(15, min(e.vm, sg) + w); ds = min(r, 3000, dy / e.vz * vs); y += e.vz * ds / vs; kg -= e.qm * ds / vs; }
        else if (dy < -1 && -dy >= 0.0359 * max(300, r - 600)) { vs = max(15, min(e.v, sg) + w); p = min(-dy / max(300, r - 600), 1.35 * T.R.vzD / vs); ds = min(r, 2500, -dy / p); y -= p * ds; kg -= e.qd * ds / vs; }
        else { vs = max(15, min(e.v, sg) + w); ds = dy < -1 ? max(200, min(r, r - 600 + dy / 0.036)) : r; ds = min(ds, 25000); kg -= e.q * ds / vs; }
        t += ds / vs; s += ds; r -= ds;
        prof.push(s, q.x - ux * r, q.z - uz * r, y);
      }
      q.dist = s; q.temps = t; q.carburant = kg; q.y = y; x = q.x; z = q.z;
    }
    return prof;
  }
  /* ce qui manque pour passer le relief, pendant la montée d’un profil et jusqu’au premier point de l’arrivée, qui a ses propres règles (m) */
  function manque(C, prof, pts) {
    var m = 0, k, n, j, L, a, b, haut = 0, loin = 0;
    for (k = 3; k < prof.length; k += 4) haut = max(haut, prof[k]);
    for (k = 0; k < pts.length && !(k && /arrivee|base|axe/.test(pts[k - 1].genre)); k++) loin = pts[k].dist;
    for (k = 4; k < prof.length && (prof[k - 4] < loin || prof[k - 1] < haut - 1); k += 4) {
      L = prof[k] - prof[k - 4]; n = max(1, ceil(L / 2000));
      for (j = 0; j < n; j++) { a = j / n; b = (j + 1) / n; m = max(m, plancher(C, prof[k - 3] + (prof[k + 1] - prof[k - 3]) * a, prof[k - 2] + (prof[k + 2] - prof[k - 2]) * a, prof[k - 3] + (prof[k + 1] - prof[k - 3]) * b, prof[k - 2] + (prof[k + 2] - prof[k - 2]) * b) - prof[k - 1] - (prof[k + 3] - prof[k - 1]) * 0.5 * (a + b)); }
    }
    return m;
  }
  /* de l’entrée de l’axe jusqu’à l’arrêt : vitesse d’approche, train et volets sortis ; trop : ce qu’il faut d’abord perdre en tournant (m) */
  function finale(T, S, dE, y, kg, trop) {
    var e = etat(T, y, kg), v = (dE > 1.6 * T.dE ? 1 : 0.86) * T.vB / sqrt(Vol().densite(y) / RHO0), d = dE + S.vise + 600 + (trop > 60 ? (trop + 150) / T.R.vzD * v : 0);
    return { dist: d, temps: d / v + 25, carburant: 1.5 * e.q * d / v };
  }

  /* distance qu’il faut pour monter de y0 à y1 */
  function montee(T, y0, y1, kg) { var d = 0, y = y0, e, h; while (y < y1) { h = min(500, y1 - y); e = etat(T, y + h / 2, kg); if (e.vz < 0.2) return 1e9; d += h * e.vm / e.vz; y += h; } return d; }

  /* ================================================================== les derniers points avant la piste */

  function lieu(S, d, c) { return { x: S.x - S.ux * d - S.uz * c, z: S.z - S.uz * d + S.ux * c }; }
  function jalon(nom, genre, p, alt, v) { return { nom: nom, genre: genre, x: p.x, z: p.z, alt: round(alt), vitesse: v }; }
  function longueur(de, l) { var d = 0, i; for (i = 0; i < l.length; i++) { d += hyp(l[i].x - de.x, l[i].z - de.z); de = l[i]; } return d; }

  /*
   * Ce que coûtent les virages d’un bout de route (m) : un peu s’ils sont larges, très cher un demi-tour ou un virage à peine amorcé que le suivant arrive.
   * LAID : la part qu’on ne veut pas voir. Les allers et retours de la montée ont la place qu’il faut ; « doux » : le premier virage, qu’un crochet arrondira
   */
  var LAID = 0;
  function virages(T, p, route, l, doux) {
    var i, q, r, u, w = route, c = 0;
    LAID = 0;
    for (i = 0; i < l.length; i++) {
      q = l[i]; r = T.rayon(min(q.vitesse, T.vA), q.alt); u = w === null ? 0 : abs(angle(versCap(p, q) - w)); c += 1.5 * r * max(0, u - 0.6);
      if (q.genre !== 'montee') { u = r * (12 * max(0, u - 1.9) + 60 * max(0, u - 2.45)); LAID += doux && !i ? min(u, 4 * r) : u; }
      LAID += 8 * max(0, 2.2 * r - hyp(q.x - p.x, q.z - p.z)); w = versCap(p, q); p = q;
    }
    return c + LAID;
  }

  /* et le dernier, pour prendre l’axe */
  function prendre(T, S, l) {
    var q = l[l.length - 1], p = l.length > 1 ? l[l.length - 2] : null, u = p ? abs(angle(S.cap - versCap(p, q))) : 0;
    return T.rayon(T.vB, S.y) * (1.5 * max(0, u - 0.6) + 12 * max(0, u - 1.7) + 60 * max(0, u - 2));
  }

  /*
   * Règle d’arrivée, essayée avec le pilote : l’axe se prend à dE de la piste, un peu sous le plan, à petite vitesse ; de côté ou de dos, une étape de base
   * avant l’axe ; et de quoi ralentir avant elle. cote : 0 de face, 1 par la droite, −1 par la gauche. « de » : d’où l’on vient ; H : à quelle altitude.
   */
  function arriver(T, S, de, H, cote, dE) {
    var v = T.vB, r = T.rayon(v, S.y + 600), L = 0, hE = min(H, S.y + (0.93 * dE + S.vise) * S.tan + T.hR), axe = lieu(S, dE, 0), l = [jalon('Axe de la piste ' + S.nom, 'axe', axe, hE, v)], but = axe, h = hE, A, D, k;
    if (cote) {
      but = lieu(S, dE, cote * 2.6 * r); D = abs(angle(atan2(cote * S.uz, cote * S.ux) - versCap(de, but)));          /* le virage pour s’y mettre : plus il est serré, plus la branche doit être longue */
      L = max(2.6 * r, r * (1.3 + 1.1 * tan(min(D, 2.2) / 2))); but = lieu(S, dE, cote * L); h = min(H, hE + 0.04 * L); l.unshift(jalon('Étape de base', 'base', but, h, v));
    }
    A = max(T.jet ? 9000 : 5000, (min(H, max(3000, S.y + 2000)) - h) / T.pente);
    D = hyp(de.x - but.x, de.z - but.z);
    if (cote ? D > A + 4000 : D > 1.35 * A + 4000) {
      k = min(1, A / max(D, 1));
      l.unshift(jalon('Arrivée', 'arrivee', cote ? { x: but.x + (de.x - but.x) * k, z: but.z + (de.z - but.z) * k } : lieu(S, dE + A, 0), min(H, h + A * T.pente), T.vA));
    }
    return l;
  }
  /* bien trop haut, trop près : un point plus loin dans l’axe prolongé allonge le chemin de ce qu’il faut ; null : inutile, le chemin direct suffit */
  function perdre(T, S, a, H, cote, dE) {
    var l = arriver(T, S, { x: S.x - S.ux * dE, z: S.z - S.uz * dE }, H, cote, dE), q = l[0], besoin = (H - q.alt) / T.raide + T.marge, lo = 0, hi = 400000, i, m, e, r, h, w;
    function chemin(x) { e = lieu(S, dE + x, cote * 2.6 * T.rayon(T.vA, S.y + 1500)); return hyp(a.x - e.x, a.z - e.z) + hyp(e.x - q.x, e.z - q.z); }
    if (chemin(4000) > besoin) return null;
    for (i = 0; i < 30; i++) { m = 0.5 * (lo + hi); if (chemin(m) < besoin) lo = m; else hi = m; }
    chemin(hi); r = hyp(e.x - q.x, e.z - q.z); h = min(H, q.alt + max(0, r - T.marge) * T.raide);
    if (h > 3200 && r > 30000) { w = ((3000 - q.alt) / T.raide + T.marge) / r; if (w < 0.9) l.unshift(jalon('Arrivée', 'arrivee', { x: q.x + (e.x - q.x) * w, z: q.z + (e.z - q.z) * w }, 3000, T.vA)); }
    l.unshift(jalon('Perte d’altitude', 'descente', e, h, T.vA));
    return l;
  }

  /*
   * Quelle piste, par quel côté, d’aussi loin que le relief le demande : chaque façon d’arriver est essayée sur le papier. bouts : pistes possibles, déjà classées ;
   * de : le point d’avant (route : le cap qu’on y a, y : l’altitude déjà atteinte ou H) ; haut : l’altitude que l’avion ne dépasse pas. Rend {pts, b, dE, trop (m au-dessus de ce que le pilote rattrape)}
   */
  function choisirArrivee(C, bouts, de, H, haut, kg) {
    var T = C.T, r = T.rayon(T.vB), best = null, bc = 1e18, i, k, m, b, S, l, c, d, trop, p, q, D, n, dep = { x: de.x, y: nb(de.y, H), z: de.z }, C1, V, k0, u;
    for (i = 0; i < bouts.length && (i < 1 || bouts[i].c - bouts[0].c < bc - bouts[0].c - hyp(de.x - bouts[0].S.x, de.z - bouts[0].S.z) + 20000); i++) {
      b = bouts[i]; S = b.S; if (!S.plan) continue;
      C1 = { T: T, B: C.B, bouts: C.bouts.concat([terrain(T, b)]) }; D = [T.dE];
      if (b.p < T.dE) D = [max(min(T.dE, T.jet ? 5000 : 3500), b.p), T.dE];
      [1.5, 2.2, 3.2, 4.4].forEach(function (x) { if (x * T.dE < 27000) D.push(x * T.dE); }); D.push(30000);
      for (m = 0, n = false; m < D.length && !n; m++) for (k = 0; k < 5; k++) {
        if (k > 2 && m) continue;
        d = D[m]; l = k > 2 ? perdre(T, S, de, H, k > 3 ? -1 : 1, d) : arriver(T, S, de, H, k > 1 ? -1 : k, d); if (!l) continue; q = l[l.length - 1];
        if (!k) { k0 = abs(angle(S.cap - versCap(de, q))); if (k0 > 1.85 || hyp(de.x - q.x, de.z - q.z) < (k0 > 1.1 ? 2.6 * r : 3000)) continue; }
        if (d > b.p + 300) l.push(jalon('', '', lieu(S, b.p, 0), 0, 0));          /* l’axe pris au-delà de sa partie dégagée : il faut aussi passer ce qu’il survole */
        relever(C1, de, l, 0);
        if (l[l.length - 1] !== q) { l.pop(); for (V = l.length - 1; V > 0; V--) l[V - 1].alt = max(l[V - 1].alt, round(l[V].alt - 0.02 * hyp(l[V].x - l[V - 1].x, l[V].z - l[V - 1].z))); }
        voler(T, dep, l, null, kg); trop = q.y - S.y - (d + S.vise) * S.tan - permis(T, S, d); if (d > b.p) trop = max(trop, exces(T, C.B, S, b.p, d));
        c = longueur(de, l) + d + b.c + 100 * max(0, trop) + (renoncera(T, S, max(0, trop), b.p) ? 80000 : 0) + 40 * max(0, l[0].alt - H) + virages(T, de, nb(de.route, null), l, de.sol) + prendre(T, S, [de].concat(l));
        for (V = 0, u = 0, q = de, p = dep.y; V < l.length; V++) { c += 1000 * max(0, l[V].alt - haut); u += max(0, p - l[V].alt - 150 - T.raide * hyp(l[V].x - q.x, l[V].z - q.z)); q = l[V]; p = q.alt; }
        c += 150 * u;                                               /* trop raide entre deux points : un détour vaut mieux */
        if (c < bc) { bc = c; best = { pts: l, b: b, dE: d, trop: max(0, trop) }; n = trop <= 0 && u <= 0 && LAID < 2 * r && longueur(de, l) + d < 1.1 * hyp(de.x - S.x, de.z - S.z) + 12000; }          /* n : ça passe, sans plonger, ni virer serré, ni grand détour ; inutile d’essayer de plus loin */
      }
    }
    return best;
  }

  /* ================================================================== les noms */

  function deLieu(n) { return /^Les /.test(n) ? 'Des ' + n.slice(4) : /^Le /.test(n) ? 'Du ' + n.slice(3) : /^[aeiouyhâéèêîïôœ]/i.test(n) ? 'D’' + n : 'De ' + n; }
  function aLieu(n) { return /^Les /.test(n) ? 'aux ' + n.slice(4) : /^Le /.test(n) ? 'au ' + n.slice(3) : 'à ' + n; }
  function phrase(B, A, t) { var n = B.titre(A); return (n.length > 40 ? B.lieu(A) : n) + (/\u00a0: /.test(t) ? ', ' : '\u00a0: ') + t.charAt(0).toLowerCase() + t.slice(1); }      /* un seul deux-points par phrase */

  function grand(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
  /* la ville la plus connue à la ronde : sa distance, plus « poids » mètres par rang, moins « capitale » pour une capitale. → {k (−1 : aucune), s} ; vus : les noms déjà pris */
  function villePres(B, x, z, vus, loin, poids, capitale) {
    var v = B.villes, q = { k: -1, s: loin }, k, s;
    for (k = 0; k < v.n; k++) { if (abs(v.x[k] - x) > loin || abs(v.z[k] - z) > loin) continue; s = hyp(v.x[k] - x, v.z[k] - z) + poids * v.rang[k] - (v.capitale[k] ? capitale : 0); if (s < q.s && !vus[grand(v.nom(k))]) { q.s = s; q.k = k; } }
    return q;
  }
  function surTerre(B, x, z) { return B.sommet(x, z, x, z, 20000) > 30; }
  /* au large : une île, un golfe, une mer ; '' : rien */
  function merPres(B, x, z, vus) {
    var r = B.reperes, bs = 300000, best = -1, k, s;
    for (k = 0; k < r.n; k++) { if (r.genre[k] !== 3 && !(r.genre[k] === 1 && r.rang[k] < 4)) continue; s = hyp(r.x[k] - x, r.z[k] - z) * (r.genre[k] === 1 ? 4 : 1); if (s < bs && !vus[r.nom(k)]) { bs = s; best = k; } }
    if (best < 0 && z > -250000 && x > -1150000 && x < 3000000) return vus['Mer Méditerranée'] ? '' : 'Mer Méditerranée';
    return best < 0 ? '' : r.nom(best);
  }
  /* le lieu le plus connu à portée de vue d’un point : une ville (la plus grande, la plus proche), à défaut un aérodrome ; au large, une île ou une mer. null : rien */
  function lieuPres(B, x, z, vus, loin, poids) {
    var v = B.villes, q = villePres(B, x, z, vus, loin, poids, 0), n;
    if (q.k >= 0) return { nom: grand(v.nom(q.k)), x: v.x[q.k], z: v.z[q.k] };
    if (surTerre(B, x, z)) {
      n = B.pres(x, z, min(loin, 40000), 6).filter(function (e) { return !vus[grand(B.lieu(e.a))]; })[0];
      return n ? { nom: grand(B.lieu(n.a)), x: n.a.x, z: n.a.z } : null;
    }
    n = merPres(B, x, z, vus);
    return n ? { nom: n, x: x, z: z } : null;
  }
  /* où l’on est, quand on se promène. L’aéroport des lignes compte comme une petite ville, l’aérodrome comme un bourg : au-dessus de la tour Eiffel, on lit Paris, pas
     Vélizy-Villacoublay */
  function survol(B, x, z) {
    var q = villePres(B, x, z, {}, 50000, 7000, 7000), s = q.s, n = q.k < 0 ? '' : B.villes.nom(q.k);
    B.pres(x, z, 40000, 300).forEach(function (e) { var t = e.d + (e.a.iata ? 18000 : 28000); if (t < s) { s = t; n = B.lieu(e.a); } });
    return n ? 'Près d' + deLieu(n).slice(1) : surTerre(B, x, z) ? '' : merPres(B, x, z, {});
  }
  /* des points de passage sur une longue ligne droite, au droit des grandes villes : la route se raconte, la ligne ne bouge pas. serre : près du relief, plus souvent */
  function jalonner(T, B, p, q, vus, H, v, serre) {
    var L = hyp(q.x - p.x, q.z - p.z), pas = serre ? 45000 : T.jet ? 200000 : T.P.masse > 9000 ? 130000 : 80000, n = Math.floor(L / pas + 0.3), l = [], i, t, w, u, ux = (q.x - p.x) / L, uz = (q.z - p.z) / L;
    for (i = 1; i < n; i++) {
      t = L * i / n; w = lieuPres(B, p.x + ux * t, p.z + uz * t, vus, 75000, 9000);
      if (w) { vus[w.nom] = 1; u = (w.x - p.x) * ux + (w.z - p.z) * uz; t = borne(u, t - 0.3 * L / n, t + 0.3 * L / n); }
      l.push(jalon(w ? w.nom : 'Point ' + (vus.n = (vus.n || 0) + 1), 'route', { x: p.x + ux * t, z: p.z + uz * t }, H, v));
    }
    return l;
  }

  /* ================================================================== fabriquer un vol */

  function non(t) { return { refus: t }; }

  /* la plus haute croisière qui laisse le temps de monter et de descendre */
  function croisiere(T, y0, y1, lg, kg) {
    var bas = max(y0 + (T.jet ? 450 : 300), y1 + (T.jet ? 300 : 150)), lo = bas, hi = max(lo, min(T.F.haut, plafond(T, kg))), i, m;
    function long(h) { return montee(T, y0, h, kg) + (h - y1) / T.pente + T.marge > 0.8 * lg; }
    if (long(hi)) for (i = 0; i < 12; i++) { m = 0.5 * (lo + hi); if (long(m)) hi = m; else lo = m; } else lo = hi;
    return round(max(Math.floor(lo / 100) * 100, bas));
  }

  function lireEtape(B, e) {
    var A = e && e.aero ? B.aeroport(e.aero) : null;
    if (A) return { nom: B.lieu(A), x: A.x, z: A.z };
    return e && nb(e.x, null) !== null && nb(e.z, null) !== null ? { nom: e.nom || 'Étape', x: e.x, z: e.z } : null;
  }

  /* le haut de la montée quand la suite est plus bas : l’altitude H, ou la plus haute d’où l’on peut encore redescendre ; null : inutile */
  function palier(T, dep, l, q, H, v, kg) {
    var p = l.length ? l[l.length - 1] : dep, L = hyp(q.x - p.x, q.z - p.z), y, bas, lo, hi = H, i, m;
    if (l.length) voler(T, dep, l, null, kg);
    y = l.length ? p.y : dep.y; bas = lo = max(y, q.alt);
    function tient(h) { return montee(T, y, h, kg) + (h - q.alt) / T.pente + 1500 < L; }
    if (H < bas + 60) return null;
    if (tient(H)) lo = H; else for (i = 0; i < 10; i++) { m = 0.5 * (lo + hi); if (tient(m)) lo = m; else hi = m; }
    if (lo < bas + 60) return null;
    m = max(montee(T, y, lo, kg), 2.2 * T.rayon(v)) / L; if (m > 0.7) return null;
    return jalon('Croisière', 'croisiere', { x: p.x + (q.x - p.x) * m, z: p.z + (q.z - p.z) * m }, lo, T.jet ? v : T.vM);
  }

  /*
   * La montée : tout droit dans l’axe de la piste, plus ou moins loin, puis vers la suite. Si le relief est trop proche, des allers et retours dans l’axe,
   * là où l’on sait que c’est dégagé, jusqu’à l’altitude qu’il faut. Rend {pts, manque}
   */
  function partir(C, dep, b, suite, H, v, kg) {
    var T = C.T, S = b.S, vm = T.jet ? min(v, T.vA) : T.vM, serre = { T: T, B: C.B, bouts: C.bouts, part: 0.35 }, d0 = T.jet ? 7000 : T.P.masse > 9000 ? 4000 : 2500, port = C.bouts[0].p[1], D = [], n, i, j, k, l, m, c, best = null, bc = 1e18, r = 2.3 * T.rayon(vm, S.y + 1500), cote, fin = suite.slice(0, 4), haut, p;
    [1, 2, 3.2, 5].forEach(function (x) { if (x * d0 < port - 800) D.push(x * d0); });
    if (!D.length || port < 24000) D.push(max(1500, port - 800));
    for (n = 0; n < 6; n++) {
      for (i = 0; i < D.length; i++) for (cote = -1; cote < 2; cote += 2) {
        if (n && i < D.length - 2) continue;
        l = [jalon('Montée', 'montee', lieu(S, -S.lg - D[i], 0), H, vm)];
        if (!n && fin.length && abs(angle(versCap(l[0], fin[0]) - S.cap)) > 2) l.push(jalon('Montée', 'montee', lieu(S, -S.lg - D[i], cote * r), H, vm));
        for (j = 0; j < n; j++) l.push(jalon('Montée', 'montee', lieu(S, max(D[i] - 1500, 3.5 * r) - S.lg - D[i], cote * r), H, vm), jalon('Montée', 'montee', lieu(S, -S.lg - D[i], 0), H, vm));
        if (n && fin.length && abs(angle(versCap(l[l.length - 2], fin[0]) - S.cap)) > 1.8) l.pop();          /* la suite est derrière : inutile de repartir vers l’avant */
        if (fin.length && (haut = palier(T, dep, l, fin[0], H, v, kg))) l.push(haut);
        p = l.concat(fin); m = manque(serre, voler(T, dep, p, null, kg), p); c = longueur(dep, l.concat(fin)) + virages(T, dep, S.cap, l.concat(fin)) + (m > 40 ? 40000 + 200 * m : 0);
        if (c < bc) { bc = c; best = { pts: l, manque: m }; }
      }
      if (best.manque <= 40) break;
    }
    return best;
  }

  function fabriquer(o) {
    var B = o.base || base(), T = avionDe(o.avion), al = [], A0 = null, A1 = null, b0 = null, b1 = null, L0 = [null], L1 = null, et = [], i, k, l, p, q, u, kg, kg0, best, pts, dep, ar, fin, brule, besoin, der, H, trop = 0, bute, ou = '';
    if (!T) return non('Avion inconnu');
    if (!B) return non('La carte de l’Europe n’est pas chargée');
    function alerte(t) { if (t && al.indexOf(t) < 0) al.push(t); }
    function seul(cle) { var b = bout(B, cle); if (b) { b.S = sensDe(T, b.q, b.s); b.p = portee(b.q, b.s); b.c = 0; } return b; }

    /* --- étapes --- */
    for (i = 0, l = o.etapes || []; i < l.length; i++) { p = lireEtape(B, l[i]); if (!p) { alerte('Une étape inconnue a été oubliée'); continue; } q = et[et.length - 1]; if (!q || hyp(p.x - q.x, p.z - q.z) > 2000) et.push(p); }
    /* --- d’où, et vers où --- */
    if (o.approche) { b1 = seul(o.approche); if (!b1) return non('Piste d’arrivée inconnue'); A1 = B.aeroport(b1.q.terrain); }
    else if (o.vers) { A1 = B.aeroport(o.vers); if (!A1) return non('Aéroport d’arrivée inconnu\u00a0: ' + o.vers); }
    if (typeof o.de === 'string') {
      if (o.de.indexOf('/') > 0) { b0 = seul(o.de); A0 = b0 && B.aeroport(b0.q.terrain); } else A0 = B.aeroport(o.de);
      if (!A0) return non('Aéroport de départ inconnu\u00a0: ' + o.de);
    } else if (!o.de) return non('Choisissez un aéroport de départ');
    if (b0) L0 = [b0];
    else if (A0) { p = et[0] || A1; L0 = classer(o.avion, A0, o.vent, B, { decollage: true, realiste: o.realiste, vers: p && p !== A0 ? p : null }).slice(0, 4); if (!L0.length) return non(phrase(B, A0, tropCourt(T, B, A0, o, true))); }
    if (b1) { L1 = [b1]; if (!b1.S.plan) return non('Relief dans l’axe de la piste ' + b1.S.nom + ' ' + aLieu(B.lieu(A1))); }
    else if (A1) { L1 = classer(o.avion, A1, laBas(o), B, { realiste: o.realiste }); if (!L1.length) return non(phrase(B, A1, tropCourt(T, B, A1, o, false))); }

    /* --- bien au-delà des pleins, même le vent dans le dos : inutile de chercher un chemin --- */
    u = 0; p = A0 || o.de; et.concat(A1 || []).forEach(function (e) { u += hyp(e.x - p.x, e.z - p.z); p = e; });
    if (nb(o.carburant, null) === null && u > (1.2 + 2 * nb(o.vent && o.vent.force, 0) / T.vC) * rayonAction(o.avion, T.plein).autonomie) return non(tropLoin(o.avion, T));

    /* --- le chemin, puis ce qu’il brûle : cinq pour cent de plus, et trois quarts d’heure de réserve. Bien plus lourd que prévu, il monte moins vite : on recommence --- */
    kg = kg0 = nb(o.carburant, T.P.carburant.depart);
    for (k = 0; k < 2; k++) {
      best = null;
      for (i = 0; i < L0.length; i++) {                          /* un départ qui ne passe pas le relief fait essayer un autre bout de piste */
        u = chemin(L0[i]);
        if (!best || best.refus && !u.refus || !u.refus && u.manque < best.manque - 100) best = u;
        if (!best.refus && best.manque <= 40) break;
      }
      if (best.refus) return best;
      pts = best.pts; dep = best.dep; ar = best.ar; b0 = L0[0] && best.b0; b1 = ar ? ar.b : null;
      for (i = 0; i < 4; i++) {
        voler(T, dep, pts, o.vent, kg); der = pts[pts.length - 1];
        if (ar) trop = max(ar.trop, der.y - b1.S.y - (ar.dE + b1.S.vise) * b1.S.tan - permis(T, b1.S, ar.dE));          /* de combien il arrive trop haut (m) */
        fin = ar ? finale(T, b1.S, ar.dE, der.y, max(der.carburant, 0), trop) : { dist: 0, temps: 0, carburant: 0 };
        brule = kg - der.carburant + fin.carburant; besoin = 1.05 * brule + T.F.reserve;
        u = T.jet ? 100 : T.P.masse > 9000 ? 50 : 5; u = nb(o.carburant, min(T.plein, ceil(max(besoin, T.P.carburant.depart) / u) * u));
        if (abs(u - kg) < 0.01 * kg) break;
        kg = u;
      }
      if (kg < 1.15 * kg0) break;
    }
    if (nb(o.carburant, null) === null) { if (besoin > 1.002 * T.plein) return non(tropLoin(o.avion, T)); }
    else if (brule + 0.3 * T.F.reserve > kg) alerte('Carburant insuffisant pour aller jusque-là');
    else if (besoin > kg) alerte('Carburant juste\u00a0: la réserve sera entamée');

    /* --- ce qu’il faut savoir du relief, d’après le vol tel qu’il sera --- */
    p = voler(T, dep, pts, null, kg);
    if (best.manque > 40 && manque({ T: T, B: B, bouts: best.bouts, part: 1e-6 }, p, pts) > 250) alerte('Montagnes au départ\u00a0: montez en tournant');
    bute = !!ar && b1.p >= 3000 && renoncera(T, b1.S, trop, b1.p);
    if (b1 && !o.seul && (bute || dos(laBas(o), b1.S.cap) >= 6)) {
      u = mieux(o, T, B, A0, A1, b1); if (u.vol && !o.approche && A0 !== A1) return u.vol;          /* le joueur n’a pas choisi la piste : celle où le pilote automatique se pose */
      if (u.ou) ou = 'Pilote automatique\u00a0: choisissez ' + u.ou;
    }
    if (bute) { alerte('Arrivée entre les montagnes\u00a0: posez-vous à la main'); alerte(ou); }
    else if (trop > 60) alerte('Arrivée entre les montagnes\u00a0: descente ' + (b1.p < 3000 ? 'à la main' : 'en tournant'));
    else if (ar) {
      u = der.y - b1.S.y - (ar.dE + b1.S.vise) * b1.S.tan > 60 + 0.047 * ar.dE;
      for (i = 1; i < pts.length; i++) if (pts[i - 1].alt - pts[i].alt > 100 + 0.066 * hyp(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z)) u = true;
      if (u) alerte('Arrivée entre les montagnes\u00a0: descente raide');
    }

    /* --- les pistes, avec les masses de ce vol --- */
    if (b0) {
      u = utilisable(o.avion, b0.q, b0.s, { decollage: true, vent: o.vent, masse: T.vide + kg });
      if (!u.ok && nb(o.carburant, null) === null && besoin < kg) { kg = ceil(besoin); u = utilisable(o.avion, b0.q, b0.s, { decollage: true, vent: o.vent, masse: T.vide + kg }); }
      if (!u.ok) return non(phrase(B, A0, u.raison));
      alerte(u.raison && phrase(B, A0, u.raison));
    }
    if (b1) {
      u = utilisable(o.avion, b1.q, b1.s, { vent: laBas(o), realiste: o.realiste, masse: T.vide + max(T.F.reserve, kg - brule) });
      if (!u.ok && !o.libre) return non(phrase(B, A1, u.raison));
      alerte(u.raison && phrase(B, A1, b1.p < 3000 ? 'Guidage court\u00a0: finissez à la main' : u.raison));          /* c’est ce que le joueur aura à faire qui compte le plus */
      alerte(ou);
    }

    voler(T, dep, pts, o.vent, kg); dep.carburant = kg; H = 0;
    for (i = 0; i < pts.length; i++) { q = pts[i]; H = max(H, q.y); if (q.y > q.alt + 30) q.alt = round(q.y); }          /* trop court pour descendre jusque-là : le plan dit la vraie altitude */
    u = etat(T, H, kg / 2).v; i = Vol().densite(H) / RHO0;
    p = A0 ? B.lieu(A0) : dep.nom; q = A1 ? B.lieu(A1) : '';
    if (p && p === q && A0 !== A1) { p = A0 ? B.titre(A0) : ''; q = B.titre(A1); }
    return {
      nom: A1 && A0 === A1 ? 'Boucle ' + deLieu(p).replace(/^D/, 'd') : !q ? 'Au départ ' + deLieu(p).replace(/^D/, 'd') : p ? deLieu(p) + ' ' + aLieu(q) : 'Vers ' + q, de: A0 ? A0.id : null, vers: A1 ? A1.id : null, avion: o.avion, depart: dep, points: pts,
      approche: b1 ? b1.q.id + '/' + b1.S.nom : null, piste: b1 ? b1.q : null, longueur: der.dist + fin.dist, duree: der.temps + fin.temps, carburant: kg, consomme: brule, reserve: T.F.reserve,
      croisiere: { alt: round(H), vitesse: u * sqrt(i), mach: u / Vol().son(i) }, alertes: al
    };

    /* du bout de piste b (null : d’où l’on est) jusqu’à l’entrée de l’axe : {pts, dep, ar, b0, bouts, manque, c} ou {refus} */
    function chemin(b) {
      var S0 = b ? b.S : null, la = L1, dep, route = [], p, q, i, lg, H0, haut, v, x, y;
      /* un tour de piste finit dans le sens où il a commencé, sur la même piste ou sa voisine */
      if (b && A0 === A1 && !et.length && !o.approche) { la = L1.filter(function (e) { return cos(e.S.cap - S0.cap) > 0.9; }); if (!la.length) la = L1; }
      if (b) dep = { x: S0.x, y: S0.y, z: S0.z, cap: degres(S0.cap), route: S0.cap, auSol: true, roule: min(0.8 * S0.lg, besoinDeco(T, b.q, S0, {}).roule), piste: b.q.id, sens: S0.nom, nom: B.lieu(A0) };
      else dep = { x: o.de.x, y: o.de.y, z: o.de.z, cap: nb(o.de.cap, 0), route: nb(o.de.cap, 0) * RAD, vitesse: o.de.vitesse, auSol: false, nom: o.de.nom || '' };
      dep.alt = dep.y;
      p = b ? lieu(S0, -S0.lg - (T.jet ? 7000 : 2500), 0) : dep; p = { x: p.x, z: p.z, route: dep.route, y: b ? undefined : dep.y, sol: !!b };
      for (i = 0; i < et.length; i++) {
        q = et[i]; if (!i && A0 && hyp(q.x - A0.x, q.z - A0.z) < 3000 || i === et.length - 1 && A1 && hyp(q.x - A1.x, q.z - A1.z) < 3000) continue;
        route.push(q); p = { x: q.x, z: q.z, route: versCap(p, q) };
      }
      if (!route.length && !A1) return non('Choisissez une étape ou une arrivée');
      lg = longueur(b ? S0 : dep, route) + (A1 ? hyp(p.x - A1.x, p.z - A1.z) + T.dE : 0);
      haut = plafond(T, kg) - 100;
      H0 = o.alt ? borne(o.alt, dep.y + 150, haut) : croisiere(T, dep.y, A1 ? la[0].S.y + T.dE * la[0].S.tan : dep.y, lg, kg);
      if (!b) H0 = max(H0, min(dep.y, haut));
      v = T.jet && H0 <= 3000 ? lg < 70000 ? min(T.vA, 1.12 * T.vB) : T.vA : T.vC;
      x = tracer(p);
      /* un vol très court : l’arrivée se choisit mieux de là où la montée laisse l’avion */
      for (i = 0; i < 2 && b && !x.refus && !route.length && lg < (T.jet ? 120000 : 50000); i++) { y = tracer(x.fin); if (y.refus || y.c > x.c - 500) break; x = y; }
      return x;

      function tracer(p) {
        var C = { T: T, B: B, bouts: b ? [terrain(T, b)] : [] }, H = H0, vus = {}, w = [], r = { manque: 0 }, ar = null, fixes, i, j, k, n, a, d, q, pas;
        if (A0) vus[B.lieu(A0)] = 1;
        if (A1) vus[B.lieu(A1)] = 1;
        fixes = route.map(function (e) { vus[e.nom] = 1; return jalon(e.nom, 'etape', e, H, v); });
        if (A1) {
          ar = choisirArrivee(C, la, p, b || route.length ? H : dep.y, haut, kg) || choisirArrivee(C, L1, p, b || route.length ? H : dep.y, haut, kg); if (!ar) return non('Relief dans l’axe de toutes les pistes ' + aLieu(B.lieu(A1)));
          C.bouts.push(terrain(T, ar.b)); fixes.push(ar.pts[0]);
        }
        /* --- d’étape en étape : par-dessus le relief, ou autour --- */
        d = p = b ? lieu(S0, -S0.lg - 2500, 0) : dep;
        for (i = 0; i < fixes.length; i++) {
          q = fixes[i]; pas = [q]; a = H < 6300 ? plusHaut(C, p, q) : 0;
          if (a > haut) {
            n = contourner(C, p, q, haut); if (!n) return non('Relief trop haut pour cet avion');
            pas = n.map(function (e) { var g = lieuPres(B, e.x, e.z, vus, 30000, 4000); if (g) vus[g.nom] = 1; return jalon(g ? g.nom : 'Point ' + (vus.n = (vus.n || 0) + 1), 'route', e, H, v); }).concat([q]);
          }
          for (j = 0; j < pas.length; j++) { k = pas[j]; w = w.concat(jalonner(T, B, p, k, vus, H, v, a > H)); if (k !== q || i < route.length) w.push(k); p = k; }
        }
        n = w.length; if (ar) w = w.concat(ar.pts);
        if (H < 6300) { relever(C, dep, w, 0); H = min(haut, max(H, w[0].alt, ceil(plusHaut(C, d, w[0]) / 10) * 10)); } else if (ar) relever(C, dep, w, n);
        /* --- la montée, puis les repères --- */
        if (b) for (j = 0; j < 3; j++) {
          r = partir(C, dep, b, w, H, v, kg); if (H >= haut) break;
          for (i = r.pts.length - 1; i > 0 && r.pts[i].genre !== 'montee'; i--);
          a = ceil(plusHaut(C, r.pts[i], w[0]) / 10) * 10; if (a <= H + 30) break;          /* de là où la montée laisse l’avion, la suite demande plus haut */
          H = min(haut, a);
        } else { q = palier(T, dep, [], w[0], H, v, kg); r.pts = q ? [q] : []; }
        for (i = r.pts.length - 1; i > 0 && r.pts[i].genre !== 'montee'; i--);
        q = r.pts[i]; p = i > 0 ? r.pts[i - 1] : dep; q = q && { x: q.x, z: q.z, route: versCap(p, q) };          /* où, et vers où, la montée laisse l’avion */
        w = r.pts.concat(w); n += r.pts.length;
        a = longueur(dep, w) + virages(T, dep, dep.route, w) + (r.manque > 40 ? 40000 + 200 * r.manque : 0) + (ar ? 100 * ar.trop + ar.b.c + prendre(T, ar.b.S, w) : 0);
        if (ar) w = descendre(T, dep, w, n, H);
        return { pts: monter(T, dep, w, H, o.vent, kg), dep: dep, ar: ar, b0: b, bouts: C.bouts, manque: r.manque, c: a, fin: q };
      }
    }
  }
  function tropLoin(id, T) { return 'Trop loin\u00a0: ' + milliers(Math.floor(rayonAction(id, T.plein).autonomie / 50000) * 50) + '\u00a0km d’autonomie'; }
  /* pourquoi aucune piste de cet aéroport ne va : la plus longue le dit */
  function tropCourt(T, B, A, o, deco) {
    var l = B.pistes(A), i, s, u, best = 'Pas de piste', bl = -1;
    for (i = 0; i < l.length; i++) for (s = 0; s < 2; s++) { u = utilisable(T.id, l[i], s, { decollage: deco, vent: deco ? o.vent : laBas(o), realiste: o.realiste }); if (l[i].longueur + (u.besoin ? 1 : 0) > bl) { bl = l[i].longueur + (u.besoin ? 1 : 0); best = u.raison; } }
    return best;
  }

  /* un point à r mètres avant pts[i], sur la branche qui y mène */
  function avantPoint(dep, pts, i, r) { var q = pts[i], p = i ? pts[i - 1] : dep, L = max(1, hyp(q.x - p.x, q.z - p.z)); return { x: q.x + (p.x - q.x) * r / L, z: q.z + (p.z - q.z) * r / L, L: L }; }

  /* les altitudes avant l’arrivée : on reste en croisière tant que la descente le permet, et l’on marque où elle commence. n : premier point de l’arrivée */
  function descendre(T, dep, pts, n, H) {
    var i, q, h, p, r, lim;
    for (i = n; i >= 0; i--) {
      q = pts[i]; p = i ? pts[i - 1] : dep; h = i ? p.alt : H;
      r = (h - q.alt) / T.pente + (i === n && h - q.alt > 300 ? T.marge : 0); lim = hyp(q.x - p.x, q.z - p.z);
      if (r < 0) break;
      if (r <= lim) { if (h - q.alt > 300 && lim - r > 5000) { p = avantPoint(dep, pts, i, r); pts.splice(i, 0, jalon('Début de descente', 'descente', p, h, i ? pts[i - 1].vitesse : T.jet && h > 3000 ? T.vC : T.vA)); } break; }
      if (i) p.alt = round(max(q.alt, q.alt + (lim - (r - (h - q.alt) / T.pente)) * T.pente));
    }
    return pts;
  }
  /* la montée : à 3 000 m les avions de ligne accélèrent, et l’on marque où la croisière commence */
  function monter(T, dep, pts, H, vent, kg) {
    var prof = voler(T, dep, pts, vent, kg), k, j, d, h, l = [], haut = 0;
    function passe(y) { for (k = 4; k < prof.length; k += 4) if (prof[k + 3] >= y) return prof[k]; return -1; }
    for (k = 3; k < prof.length; k += 4) haut = max(haut, prof[k]);
    if (T.jet && H > 3600 && dep.y < 2700) l.push([passe(3000), 'Montée', 'montee', 3000, T.vA]);
    if (haut >= H - 1 && H - dep.y > 400 && !pts.some(function (q) { return q.genre === 'croisiere'; })) l.push([passe(H - 1), 'Croisière', 'croisiere', H, T.jet ? T.vC : T.vM]);
    l.forEach(function (m) {
      if (m[0] < 0) return;
      if (m[2] === 'croisiere') for (j = 0; j < pts.length; j++) if (pts[j].genre === 'montee') m[0] = max(m[0], pts[j].dist + 1);          /* pas au milieu d’un aller et retour */
      for (j = 0; j < pts.length && pts[j].dist < m[0]; j++);
      if (j >= pts.length || pts[j].genre === 'base' || pts[j].genre === 'axe') return;
      m[0] = max(m[0], (j ? pts[j - 1].dist : 0) + 2.2 * T.rayon(m[4])); d = pts[j].dist - m[0];
      if (d < 3000) return;
      var p = avantPoint(dep, pts, j, d), q = jalon(m[1], m[2], p, m[3], m[4]); q.dist = m[0]; pts.splice(j, 0, q);
    });
    /* les points passés en montant : l’altitude où l’on sera, un peu de marge pour ne pas se mettre en palier */
    for (k = 0; k < pts.length; k++) if (pts[k].genre === 'montee' && pts[k].alt > 3000 || pts[k].y < pts[k].alt - 60 && pts[k].genre !== 'croisiere' && nb(pts[k].y, 1e9) < H - 60) pts[k].alt = min(pts[k].alt, round((pts[k].y + 0.12 * (pts[k].y - dep.y) + 80) / 50) * 50);
    for (k = pts.length - 2; k >= 0; k--) if (pts[k].genre === 'montee' && /montee|croisiere/.test(pts[k + 1].genre)) pts[k].alt = min(pts[k].alt, pts[k + 1].alt);
    return pts;
  }

  /* d’où l’on est jusqu’à une piste ; en vol on prévient, on n’interdit pas (sauf un axe barré par le relief) */
  function depuisIci(a, cle, o) {
    return fabriquer({ de: { x: a.x, y: a.y, z: a.z, cap: nb(a.route, nb(a.cap, 0)), vitesse: a.vitesse }, approche: cle, avion: o.avion, base: o.base, vent: o.vent, ventArrivee: o.ventArrivee, realiste: o.realiste, carburant: a.carburant, libre: true });
  }

  /* ================================================================== d’un plan enregistré à tout ce qu’il faut pour partir */

  /* gaz et vitesse vraie d’un vol stable : on ne commence ni trop lent, ni moteurs au ralenti */
  function stable(T, y, m, vi, volets, train, pente) {
    var P = T.P, rho = Vol().densite(y), v = vi * sqrt(m / P.masse) / sqrt(rho / RHO0), q = 0.5 * rho * P.surface * v * v, c = m * G / q, r = P.trainee, n = P.moteur.x.length;
    var d = q * (r.cx0 + r.volets * volets * sqrt(volets) + r.train * (P.trainRentrant && !train ? 0 : 1) + r.induite * c * c + Vol().trainOnde(P, v / Vol().son(rho / RHO0))) + m * G * sin(pente * RAD);
    return { vitesse: v, gaz: Pilote().gazPour(P, max(0, d) / n, v, rho) };
  }

  function preparer(o) {
    var B = o.base || base(), T = avionDe(o.avion), plan = o.plan || {}, debut = plan.debut || 'piste', al = [], A0, A1, q, c0 = null, c1 = null, v, dep, p, y, S, kg, u, d, par = plan.par || [], premiere = null, i;
    if (!T) return non('Avion inconnu');
    if (!B) return non('La carte de l’Europe n’est pas chargée');
    A0 = plan.de ? B.aeroport(plan.de) : null; A1 = plan.vers ? B.aeroport(plan.vers) : null;
    if (plan.de && !A0) return non('Aéroport de départ inconnu\u00a0: ' + plan.de);
    if (plan.vers && !A1) return non('Aéroport d’arrivée inconnu\u00a0: ' + plan.vers);
    if (A0 && plan.deP) { q = parNom(B, A0, plan.deP); if (q) c0 = q.cle; else al.push(phrase(B, A0, 'Pas de piste ' + plan.deP)); }
    if (A1 && plan.versP) { q = parNom(B, A1, plan.versP); if (q) c1 = q.cle; else al.push(phrase(B, A1, 'Pas de piste ' + plan.versP)); }
    if (debut === 'approche') return approcher(T, B, A1 || (A0 && !par.length ? A0 : null), c1 || (A1 ? null : c0), o, al);
    if (!A0 && debut === 'piste') return non('Choisissez un aéroport de départ');
    for (i = 0; i < par.length && !premiere; i++) premiere = lireEtape(B, par[i]);
    premiere = premiere || (A1 && A1 !== A0 ? A1 : null);

    if (debut === 'piste') {
      v = null; kg = T.P.carburant.depart;
      if (A1 || par.length) { v = fabriquer({ de: c0 || A0.id, vers: A1 ? A1.id : null, approche: c1, etapes: par, avion: o.avion, vent: o.vent, ventArrivee: o.ventArrivee, base: B, realiste: o.realiste }); if (v.refus) return v; c0 = v.depart.piste + '/' + v.depart.sens; kg = v.carburant; }
      else {
        c0 = c0 || meilleurePiste(o.avion, A0, o.vent, B, { decollage: true, realiste: o.realiste });
        if (!c0) return non(phrase(B, A0, tropCourt(T, B, A0, o, true)));
        q = bout(B, c0); u = utilisable(o.avion, q.q, q.s, { decollage: true, vent: o.vent });
        if (!u.ok) return non(phrase(B, A0, u.raison));
        if (u.raison) al.push(phrase(B, A0, u.raison));
        if (portee(q.q, 1 - q.s) < 5000) al.push('Montagnes au départ\u00a0: montez en tournant');
      }
      q = c0.split('/'); dep = { piste: q[0], sens: q[1], carburant: kg };
    } else {
      /* en vol : au-dessus du terrain de départ, déjà tourné vers la suite, assez haut pour le relief et pas trop pour la distance */
      if (!A0 && !premiere) return non('Choisissez un aéroport');
      p = A0 || { x: premiere.x + 60000, z: premiere.z + 20000, nom: '' }; d = premiere ? hyp(premiere.x - p.x, premiere.z - p.z) : 0;
      y = A0 || A1 ? B.pistes(A0 || A1)[0].a.y : B.sommet(premiere.x, premiere.z, premiere.x, premiere.z, 4000);
      y = max(y + borne(0.03 * d, T.jet ? 1000 : 500, T.jet ? 3500 : 1200), min(A0 ? A0.sur : 1e9, B.sommet(p.x, p.z, premiere ? p.x + (premiere.x - p.x) * min(1, 15000 / max(d, 1)) : p.x, premiere ? p.z + (premiere.z - p.z) * min(1, 15000 / max(d, 1)) : p.z, 4000) + T.F.garde));
      y = min(round(y / 50) * 50, plafond(T, T.P.carburant.depart));
      p = { x: p.x, y: y, z: p.z, cap: premiere ? degres(versCap(p, premiere)) : B.pistes(A0)[0].cap, nom: A0 ? B.lieu(A0) : '', aero: A0 ? A0.id : null };
      kg = T.P.carburant.depart; v = null;
      if (A1 || par.length) { v = fabriquer({ de: p, vers: A1 ? A1.id : null, approche: c1, etapes: par, avion: o.avion, vent: o.vent, ventArrivee: o.ventArrivee, base: B, realiste: o.realiste }); if (v.refus) return v; kg = v.carburant; }
      u = stable(T, y, T.vide + kg, min(T.jet && y > 3000 ? T.vC : T.vA, 0.9 * Vol().vitesseLimite(T.P, Vol().densite(y) / RHO0)) / sqrt((T.vide + kg) / T.P.masse), 0, false, 0);
      dep = { x: p.x, y: y, z: p.z, cap: p.cap, vitesse: u.vitesse, pente: 0, gaz: u.gaz, volets: 0, train: false, carburant: kg };
    }
    q = v && v.approche ? v.approche.split('/') : null;
    return { vol: v, depart: dep, destination: q ? { piste: q[0], sens: q[1] } : null, piste: q ? v.approche : c0, alertes: al.concat(v ? v.alertes : []) };
  }

  /* déjà en approche : dans l’axe, à la bonne hauteur, à la bonne vitesse ; plus près et tout sorti quand le relief ne laisse voir la piste que de près */
  function approcher(T, B, A, cle, o, al) {
    var b, S, port, d, y, m, kg, u, C = T.P.crans, vol, train, pente, p, axe, v, r;
    if (!A) return non('Choisissez l’aéroport où se poser');
    cle = cle || meilleurePiste(T.id, A, laBas(o), B, { realiste: o.realiste });
    if (!cle) return non(phrase(B, A, tropCourt(T, B, A, o, false)));
    b = bout(B, cle); S = sensDe(T, b.q, b.s);
    if (!S.plan) return non('Relief dans l’axe de la piste ' + S.nom + ' ' + aLieu(B.lieu(A)));
    kg = T.arrive; m = T.vide + kg;
    u = utilisable(T.id, b.q, b.s, { vent: laBas(o), realiste: o.realiste, masse: m });
    if (!u.ok) return non(phrase(B, A, u.raison));
    if (u.raison) al.push(phrase(B, A, u.raison));
    port = portee(b.q, b.s); d = T.dE + (T.jet ? 4000 : 2000);          /* au large de l’entrée de l’axe, le temps de regarder */
    p = lieu(S, d, 0); axe = lieu(S, 0.7 * d, 0); y = round(S.y + (0.93 * T.dE + S.vise) * S.tan + T.hR);
    if (port >= d && B.sommet(p.x, p.z, axe.x, axe.z, 400) + 0.6 * T.R.marge < y) { vol = T.jet ? C[1] : 0; train = false; pente = 0; r = T.vB; }
    else { d = max(1500, min(port - 200, 0.93 * T.dE)); y = round(S.y + (d + S.vise) * S.tan + T.hR); pente = -S.plan; u = d < 0.8 * T.R.dInt; vol = u ? C[C.length - 1] : C[C.length >> 1]; train = true; r = (u ? 1.06 : 1.28) * T.P.vitesses.vref; }
    p = lieu(S, d, 0); axe = lieu(S, min(T.dE, 0.7 * d), 0); u = stable(T, y, m, r, vol, train, pente);
    v = { nom: 'Approche ' + deLieu(B.lieu(A)).replace(/^D/, 'd'), de: null, vers: A.id, avion: T.id, depart: { x: p.x, y: y, alt: y, z: p.z, cap: degres(S.cap), route: S.cap, auSol: false, nom: '', carburant: kg },
      points: [jalon('Axe de la piste ' + S.nom, 'axe', axe, min(y, S.y + (0.93 * min(T.dE, 0.7 * d) + S.vise) * S.tan + T.hR), T.vB)], approche: b.cle, piste: b.q, reserve: T.F.reserve, carburant: kg, croisiere: { alt: y, vitesse: r, mach: u.vitesse / Vol().son(Vol().densite(y) / RHO0) }, alertes: al };
    voler(T, v.depart, v.points, o.vent, kg); r = finale(T, S, min(T.dE, 0.7 * d), y, kg, 0); p = v.points[0];
    v.longueur = p.dist + r.dist; v.duree = p.temps + r.temps; v.consomme = kg - p.carburant + r.carburant;
    return { vol: v, depart: { x: v.depart.x, y: y, z: v.depart.z, cap: v.depart.cap, vitesse: u.vitesse, pente: pente, gaz: u.gaz, volets: vol, train: train, carburant: kg }, destination: { piste: b.q.id, sens: S.nom }, piste: b.cle, alertes: al };
  }

  /* ================================================================== en vol */

  /*
   * Le point k est-il passé ? La branche d’après commence un peu avant lui, d’autant plus tôt que le virage est serré : la règle du pilote automatique. À la main,
   * on peut aussi s’en retourner avant d’y être : c’est la route suivie qui le dit. Le dernier point se passe en prenant l’axe de la piste.
   */
  function passe(vol, a, k) {
    var l = vol.points, q = l[k], p = k ? l[k - 1] : vol.depart || q, n = l[k + 1], T = avionDe(vol.avion), x = a.x - q.x, z = a.z - q.z, c = versCap(p, q), r = 0, d, v;
    if (n || vol.piste) {
      d = n ? versCap(q, n) : sensDe(T, vol.piste, sensVol(vol)).cap; v = nb(a.vsol, 0) > 20 ? a.vsol : q.vitesse;
      if (nb(a.route, null) !== null && cos(a.route * RAD - d) > 0.7 && x * sin(d) - z * cos(d) > 0) return true;
      r = min(T.rayon(v) * tan(min(abs(angle(d - c)), 2.1) / 2) + 0.9 * v * T.R.tauPhi, n ? 0.48 * hyp(n.x - q.x, n.z - q.z) : 1e9, max(0.6 * hyp(q.x - p.x, q.z - p.z), 1500));
    }
    return z * cos(c) - x * sin(c) < r;
  }
  function sensVol(vol) { return vol.approche === vol.piste.id + '/' + vol.piste.noms[1] ? 1 : 0; }

  /* le prochain point d’un vol, de là où l’on est : la branche la plus proche, jamais un point qu’on a dépassé. a : {x, z, route ou cap} absolus */
  function rang(vol, a) {
    var l = vol.points, p = vol.depart || l[0], k = 0, b = 1e18, i, q, dx, dz, t, d, c = nb(a.route, nb(a.cap, null));
    for (i = 0; i < l.length; i++) {
      q = l[i]; dx = q.x - p.x; dz = q.z - p.z; t = borne(((a.x - p.x) * dx + (a.z - p.z) * dz) / max(1, dx * dx + dz * dz), 0, 1); d = hyp(a.x - p.x - dx * t, a.z - p.z - dz * t);
      if (d <= b + 1) { b = d; k = i; }
      p = q;
    }
    while (k < l.length - 1 && (passe(vol, a, k) || c !== null && hyp(l[k].x - a.x, l[k].z - a.z) < 6000 && abs(angle(versCap(a, l[k]) - c * RAD)) > 1.7)) k++;
    return k;
  }

  /* la route du pilote automatique : une copie dans le repère du monde, qui dit où l’on en est. a : l’avion, en local */
  function locale(vol, origine, a) {
    var ox = origine ? origine.x : 0, oz = origine ? origine.z : 0;
    return {
      nom: vol.nom, piste: vol.approche || null, k: a ? rang(vol, { x: a.x + ox, z: a.z + oz, vsol: a.vsol, route: nb(a.vsol, 99) > 4 ? a.route : a.cap }) : 0,
      points: vol.points.map(function (q) { return { nom: q.nom, genre: q.genre, x: q.x - ox, z: q.z - oz, alt: q.alt, vitesse: q.vitesse }; })
    };
  }

  /*
   * Où l’on en est. k : le rang rendu la fois d’avant, il avance tout seul quand un point est passé (−1 : on le cherche) ; après le dernier, i vaut points.length
   * et c’est la piste. Les durées partent du plan, corrigées par la vitesse du moment. Rien n’est créé si « o » est donné.
   */
  function suivi(vol, a, k, o) {
    var l = vol.points, n = l.length, q, S, r, v = nb(a.vsol, 0), f, t;
    o = o || {};
    if (!(k >= 0) || k > n) k = rang(vol, a);
    while (k < n - (vol.piste ? 0 : 1) && passe(vol, a, k)) k++;
    o.i = k;
    if (k < n) {
      q = l[k]; r = hyp(q.x - a.x, q.z - a.z); t = q.temps - (k ? l[k - 1].temps : 0); f = q.dist - (k ? l[k - 1].dist : 0);
      o.nom = q.nom; o.dist = r; o.cap = degres(versCap(a, q)); o.ete = r / max(v, f > 1 ? 0.7 * f / max(t, 1) : 20);
      o.reste = r + max(0, vol.longueur - q.dist); o.arrivee = o.ete + max(0, vol.duree - q.temps);
    } else {
      S = sensDe(avionDe(vol.avion), vol.piste, sensVol(vol)); r = hyp(S.x - a.x, S.z - a.z); t = avionDe(vol.avion).P.vitesses.vref;
      o.nom = 'Piste ' + S.nom; o.dist = r; o.cap = degres(versCap(a, S)); o.ete = r / max(v, 0.8 * t); o.reste = r + S.vise + 600; o.arrivee = o.ete + (S.vise + 600) / (0.7 * t);
    }
    o.reserve = vol.reserve;
    o.carburant = max(0, nb(a.carburant, vol.carburant - vol.consomme * borne((vol.longueur - o.reste) / max(vol.longueur, 1), 0, 1)) - vol.consomme * borne(o.reste / max(vol.longueur, 1), 0, 1));
    return o;
  }

  GG.sim.navigation = {
    preparer: preparer, fabriquer: fabriquer, depuisIci: depuisIci, locale: locale, suivi: suivi, rang: rang, utilisable: utilisable, meilleurePiste: meilleurePiste,
    barre: function (id, q, s, B) { var T = avionDe(id); return refuse(T, B || base(), { S: sensDe(T, q, s), p: portee(q, s) }, null); }, ailleurs: function (id, A, vent, B, o) { return ailleurs(avionDe(id), B || base(), A, null, vent, (o || {}).realiste); },
    portee: portee, ils: ils, survol: survol, frequence: frequence, rayonAction: rayonAction,
    _: { avionDe: avionDe, etat: etat, voler: voler, bout: bout, besoinPose: besoinPose, besoinDeco: besoinDeco, FICHES: FICHES, montee: montee, plancher: plancher, manque: manque, contexte: function (v, B) { var T = avionDe(v.avion), l = [], b; if (v.depart.piste) { b = bout(B, v.depart.piste + '/' + v.depart.sens); l.push(terrain(T, b)); } if (v.approche) l.push(terrain(T, bout(B, v.approche))); return { T: T, B: B, bouts: l }; } }          /* pour les bancs d’essai */
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.navigation;
})(typeof self !== 'undefined' ? self : globalThis);
