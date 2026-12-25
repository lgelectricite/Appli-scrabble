/*
 * GGgames — Corniche : les règles des missions (pur calcul, sans image ni son, testé dans Node). Cahier : docs/JEU-VOITURE.md, § 7 et 8.1.
 * Tests : tests/test_voiture_missions.js ; un conducteur automatique y joue toutes les missions sur les vraies routes.
 *
 *   var g = GG.sim.missionsVoiture.creer({ mission, route: r, parcours (facultatif), graine, reprise (facultatif : ce qu’a rendu g.passage()) })
 *
 *   Au départ
 *     g.depart {x, y, z, cap, q, vitesse}   où poser la voiture ; g.parcours : la route à suivre (celle du guide, des panneaux et de l’aide)
 *     g.preparer(v)                         à appeler une fois sur la voiture créée (réservoir de la mission, etc.)
 *   À chaque image, après GG.sim.conduite.pas() et AVANT de vider v.evenements
 *     g.maj(v, trafic, dt) → g              trafic : GG.sim.trafic, ou null
 *   Ce que le jeu lit
 *     g.etape, g.etapes (numéro, combien), g.consigne, g.detail (« 2 sur 5 »), g.cible {x, y, z, q, distance, genre, cap, long, large, derriere} ou null
 *     g.jauges {confort, fragile, respect, energie, temps, carburant, freins}, g.montre [noms des jauges à afficher], g.points, g.ecart (s, régularité : + en avance ; m, derrière la voiture suivie)
 *     g.reste (s)                           ce qui reste avant l’heure limite, quand la mission en a une
 *     g.allure (m/s)                        ce que l’étape demande à la voiture qui tient elle-même ses gaz ; 0 : rien de particulier
 *     g.fini null | 'gagne' | 'perdu', g.raison (phrase), g.chrono (bool), g.guide (faux pendant une manœuvre : ne donnez pas de parcours à aider())
 *     g.evenements [{t: …}]                 à vider par le jeu : etape, passage, radio {qui, txt}, compte {n}, partez, porte {ok}, livre {reste}, photo {note}, propre,
 *                                           cone, plot {ecart}, ebloui, pris (hors de place), question, points {n}, bravo, gagne, perdu, penalite {s}, replanifie
 *     g.acteurs [{actif, role, genre, teinte, x, y, z, cap, tangage, v, stop, phares, long, large, haut}]     les véhicules propres à la mission, simulés ici
 *                                           ceux qui l’accompagnent (mariés, voiture-caméra, cousin) finissent leur route après lui : on appelle maj() tant que la voiture est à l’image, mission finie ou non
 *     g.objets [{genre, x, y, z, cap, long, large, haut, etat}]     cônes, plots, rochers, places, lignes, lit de gravier… etat 1 : couché, posé ou rempli
 *     g.sol, g.contacts, g.mobiles          à donner à la physique à la place de ceux de la route (ils les complètent)
 *     g.devant(v, portee) → {distance, vitesse, genre} | null       le véhicule de mission qui précède, pour l’aide au freinage ; au slalom, genre 'virage' : la vitesse qui passe
 *     g.viseur null | {cap, tangage, tol, nom}      à l’arrêt devant une vue : on peut photographier ; g.question null | {txt, choix}
 *   Ce que le jeu dit
 *     g.agir(quoi, valeur)                  'photo' {cap, tangage, fov} ; 'phares' 0 éteints, 1 codes, 2 phares ; 'plot' ; 'reponse' numéro ; 'partir' (ne plus attendre)
 *     g.emporter(v[, tenable]) → de quoi reprendre à l’endroit même, sinon le dernier passage, sinon null ; tenable : pas d’ici s’il est trop tard pour arriver à l’heure
 *     g.passage() → copie JSON du dernier passage, ou null (une mission de plus d’un quart d’heure se garde aussi en chemin, toutes les deux minutes et demie ; jamais là où il serait trop tard pour l’heure limite) ; g.reprendre(v) → {x, y, z, cap, q, vitesse} où reposer la voiture
 *     g.bilan() → {issue, etoiles: [bool × 3], score, temps, realiste, details: [{txt, valeur, ok}]}
 *   Ce qui se dit : chaque phrase une seule fois par partie. M.propos (ou, à défaut, PROPOS) = [{ f: 0..1 du trajet, dit, qui }] se dit en chemin, dans l’ordre, jamais sur les talons d’une
 *     autre réplique ; les reproches (vite, seme) sont une phrase ou une liste, et l’on se tait quand la liste est finie.
 *
 *   GG.sim.missionsVoiture.duJour('AAAA-MM-JJ') → mission ; .valider(mission, r) → [erreurs] ; .trajet(mission, r) → parcours ; .seuils(temps du pilote) → {bien, or}
 *
 * La forme d’une mission est décrite en tête de js/games/voiture.js.
 *
 * Partis pris
 *   — Les véhicules dont dépend une étoile (le cousin, le convoi, la voiture-caméra, les croisements de nuit, le cycliste) sont simulés ici, le long du
 *     parcours : ce que le pilote automatique a prouvé est ce que l’on joue, circulation ou pas.
 *   — Rien n’est jamais perdu pour un détail : une ligne dépassée, une porte manquée coûtent une étoile, pas la mission.
 *   — Aucune récompense de vitesse sur route ouverte : une étoile de temps y est refusée si « respect » est sous 85 %.
 *   — Rien n’est alloué par maj(), sauf un petit objet par événement.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var RAD = Math.PI / 180, DEG = 180 / Math.PI, G = 9.81;
  var RESPECT_MINI = 85, FEU = 14;                               // un feu grillé pèse quatorze secondes sur le respect de la route
  /* longueur, largeur, avant (du point suivi au pare-chocs avant), arrière : les mêmes que GG.sim.conduite.VOITURES[…].gabarit (vérifié par le test) */
  var GABARITS = { pitchoun: [3.55, 1.62, 1.83, 1.72], farandole: [3.95, 1.55, 1.875, 2.075], girelle: [4.25, 1.83, 2.175, 2.075], nacre: [4.55, 1.86, 2.25, 2.30], bastidon: [4.15, 1.75, 2.10, 2.05] };
  /* véhicules des autres : long, large, haut, masse */
  var GENRES = { citadine: [3.7, 1.65, 1.5, 1050], berline: [4.4, 1.8, 1.45, 1450], cabriolet: [3.95, 1.55, 1.25, 950], coupe: [4.25, 1.83, 1.29, 1400], fourgon: [4.9, 1.95, 2.2, 1900], camera: [4.6, 1.85, 1.7, 1700], velo: [1.75, 0.55, 1.7, 160], agents: [4.6, 1.85, 1.9, 1800] };

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function angle(a) { a = (a % 360 + 540) % 360 - 180; return a; }
  function hasard(graine) {
    var a = (graine >>> 0) || 1;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function virgule(v, n) { return (Math.round(v * Math.pow(10, n)) / Math.pow(10, n)).toFixed(n).replace('.', ','); }
  /* un résultat s’arrondit du côté qui ne ment pas : « 0,5 m au plus » avec une étoile perdue, c’était 0,52 m */
  function plein(v, n) { var k = Math.pow(10, n || 0); return Math.floor(v * k + 1e-6) / k; }
  function comble(v, n) { var k = Math.pow(10, n || 0); return Math.ceil(v * k - 1e-6) / k; }
  function duree(s) { s = Math.max(0, plein(s)); var m = Math.floor(s / 60); return m ? m + '\u00a0min\u00a0' + (s % 60 < 10 ? '0' : '') + s % 60 : s + '\u00a0s'; }
  /* deux étoiles : un débutant qui s’applique ; trois : un cheveu de mieux qu’un conducteur moyen (un bon gagne de deux à sept pour cent sur lui) */
  function seuils(t) { return { bien: Math.ceil(t * 1.15 / 5) * 5, or: Math.ceil(t * 0.98 / 5) * 5 }; }

  /* ================================================================== le trajet */

  /*
   * mission.trajet : { it: 'grande', de: ref, a: ref, sens: 1|-1, apres: m }          un morceau d’itinéraire nommé
   *               ou { par: ['lieu', {t, u}, …], apres: m, eviter, classes }           de lieu en lieu, par le plus court chemin
   * Une référence (ref) est un lieu, ou { q: mètres }, { f: 0..1 }, { fin: mètres avant le bout }, { lieu, plus: mètres }.
   */
  function abscisse(P, r, ref, vers) {
    if (ref === undefined || ref === null) return NaN;
    if (typeof ref === 'number') return ref;
    if (typeof ref === 'object' && ref.f !== undefined) return P.long * ref.f + nb(ref.plus, 0);
    if (typeof ref === 'object' && ref.q !== undefined) return ref.q;
    if (typeof ref === 'object' && ref.fin !== undefined) return P.long - ref.fin;
    var L = ref && ref.it ? null : r.lieu(typeof ref === 'string' ? ref : ref.lieu), s;
    if (!L) return NaN;
    s = P.proche(L.x, L.z, L.y, r.nouveau(), vers === undefined ? {} : { vers: vers });
    return !s || s.dist > 60 ? NaN : borne(s.q + nb(ref.plus, 0), 0, P.long);
  }
  /* le morceau d’un parcours entre deux abscisses */
  function tranche(r, P, a, z) {
    var c = P.codes, s = r.nouveau(), i = 0, j, ua, ub;
    a = borne(a, 0, P.long - 5); z = borne(z, a + 5, P.long);
    while (i < c.length - 1 && P.bornes[i + 1] <= a) i++;
    j = i; while (j < c.length - 1 && P.bornes[j + 1] < z) j++;
    P.lire(a, s); ua = s.t === c[i] >> 1 ? s.u : (c[i] & 1) ? 1e9 : 0;
    P.lire(z, s); ub = s.t === c[j] >> 1 ? s.u : (c[j] & 1) ? 0 : 1e9;
    if (s.t !== c[j] >> 1 && j > i) { j--; ub = (c[j] & 1) ? 0 : 1e9; }
    ua = Math.min(ua, r.troncon(c[i] >> 1).long); ub = Math.min(ub, r.troncon(c[j] >> 1).long);
    return r.parcours(c.slice(i, j + 1), ua, ub);
  }
  /* un point de passage : un lieu, un point {t, u} ou {x, y, z}, ou une abscisse {it, q} sur un itinéraire nommé */
  function point(r, p) {
    if (typeof p === 'string') return r.lieu(p);
    if (p && p.lieu) return r.lieu(p.lieu);
    if (p && p.it) { var P = r.itineraire(p.it), s = r.nouveau(); if (!P) return null; P.lire(borne(p.q, 1, P.long - 1), s); return { t: s.t, u: s.u }; }
    return p;
  }
  /* de point en point ; chaque étape repart dans le sens où l’on est arrivé */
  function enchaine(r, points, o) {
    var codes = [], uA = 0, uB = 0, i, P, prec = null, c, s = r.nouveau(), de, vers, opt = { classes: o.classes || 'AB', eviter: o.eviter };
    for (i = 0; i + 1 < points.length; i++) {
      de = prec || point(r, points[i]); vers = point(r, points[i + 1]);
      P = de && vers ? r.chemin(de, vers, opt) : null;
      if (!P) return null;
      c = P.codes;
      if (!codes.length) { codes = c.slice(); P.lire(0, s); uA = s.u; } else codes = codes.concat(codes[codes.length - 1] === c[0] ? c.slice(1) : c);
      P.lire(P.long, s); uB = s.u;
      prec = { t: c[c.length - 1] >> 1, u: s.u, sens: (c[c.length - 1] & 1) ? -1 : 1 };
    }
    /* quelques mètres de plus après l’arrivée : personne ne s’arrête au bout d’une route qui n’existe plus */
    if (o.apres) {
      var fin = codes[codes.length - 1], reste = (fin & 1) ? uB : r.troncon(fin >> 1).long - uB, l = o.apres, k, m, S;
      while (l > reste) {
        l -= reste; S = r.sorties(r.fin(fin), fin); m = null;
        for (k = 0; k < S.length; k++) if (!m || Math.abs(S[k].angle) < Math.abs(m.angle)) m = S[k];
        if (!m || Math.abs(m.angle) > 100) { l = reste = 0; uB = (fin & 1) ? 0 : 1e9; break; }
        fin = m.code; codes.push(fin); reste = r.troncon(fin >> 1).long; uB = (fin & 1) ? reste : 0;
      }
      if (l > 0) uB = (fin & 1) ? uB - l : uB + l;
      uB = Math.min(uB, r.troncon(fin >> 1).long);
    }
    return r.parcours(codes, uA, uB);
  }
  function trajet(mission, r) {
    var T = mission && mission.trajet, P, a, z;
    if (!T || !r) return null;
    if (T.it) {
      P = r.itineraire(T.it, null, null, T.sens < 0 ? -1 : 1); if (!P) return null;
      a = T.de === undefined ? 0 : abscisse(P, r, T.de); z = T.a === undefined ? P.long : abscisse(P, r, T.a, P.long);
      if (a - a !== 0 || z - z !== 0) return null;
      if (z <= a) return null;
      return tranche(r, P, a, Math.min(P.long, z + nb(T.apres, 0)));
    }
    return T.par ? enchaine(r, T.par, T) : null;
  }

  /* ce qui se dit en chemin dans les missions longues, quand la fiche n’en porte rien. Des mots qui vont à tout le monde : personne ne sait encore si l’on roule bien */
  var PROPOS = {
    taxi: [{ f: 0.3, dit: 'Je relis mon discours. Il y a une faute, mais elle date d’hier.' }, { f: 0.8, dit: 'On m’attend en haut des marches. Je ferai comme si je n’avais pas couru.' }],
    glaces: [{ f: 0.3, dit: 'Je reste au téléphone. Ne raccrochez pas, la vanille me reconnaît à la voix.' }, { f: 0.78, dit: 'Les clients font déjà la queue. Je leur ai parlé de vous, pas de la température.' }],
    noces: [{ f: 0.24, dit: 'Mon oncle chante. L’accordéon essaie de le suivre.' }, { f: 0.5, dit: 'Papa a l’œil humide. Il dit que c’est le vent.' }, { f: 0.78, dit: 'Klaxonnez un peu\u00a0: aujourd’hui, c’est permis.' }],
    cap: [{ f: 0.27, dit: 'Vingt-six à l’heure, c’est l’allure d’un bon vélo. On a le temps de voir les jardins.' }, { f: 0.68, dit: 'On m’a déjà demandé une moyenne plus rapide. J’ai changé la pile, pas la moyenne.' }],
    goutte: [{ f: 0.28, dit: 'Vous entendez\u00a0? Rien. C’est le bruit de la recharge.' }, { f: 0.72, dit: 'Mes étudiants calculent cette descente au tableau. C’est moins joli.' }],
    dixsept: [{ f: 0.5, dit: 'Mi-parcours. Vos pneus sont chauds, mon café ne l’est plus.' }],
    reserve: [{ f: 0.3, dit: 'Pied levé dans la descente, le moteur ne boit rien. Mon grand-père le disait déjà.' }, { f: 0.75, dit: 'Je vous garde la pompe numéro deux. La une ne fait que du bruit.' }]
  };

  /* ================================================================== une partie */

  function creer(o) {
    var M = o.mission, r = o.route, H = hasard(nb(o.graine, 1) * 2654435761 + 7), P = o.parcours || trajet(M, r), P0 = P, GB = GABARITS[M.voiture] || GABARITS.pitchoun;
    var S = r.nouveau(), S2 = r.nouveau(), S3 = r.nouveau(), SC = r.nouveau(), K = {}, KC = {}, i, E = M.etapes || [], e = null, g, der = null, essaiP = 0;
    var DL = GB[1] / 2, AV = GB[2], AR = GB[3];
    /* tout ce qui se compte : des nombres, rien d’autre ; un passage en est la copie */
    var A = {
      temps: 0, chrono: 0, penal: 0, respOk: 5, respTot: 5, confort: 100, fragile: 100, chocs: 0, frotte: 0, vmax: 0, energie: 0, dist: 0,
      propres: 0, sales: 0, portes: 0, ratees: 0, cones: 0, manoeuvres: 0, pireManoeuvres: 0, precision: -1, ecartPorte: 0, photos: 0, noteTotale: 0, reguler: 0, controles: 0,
      bon: 0, bonTot: 0, touche: 0, perdu: 0, eblouis: 0, feuxOk: 0, feuxTot: 0, points: 0, huit: 0, plots: 0, pirePlot: 0, reponses: 0, carburant: 1, gravier: 99, vus: 0, avance: 0, replaces: 0
    };
    var e0 = null, en = null;                                   // énergie au départ ; dernière mesure
    var f1 = 0, f2 = 0, jerk = 0, t0 = 0, loin = 0, hors = 0, derB = -1, joue = true, demarre = false, moi = null;
    var PR = M.propos || PROPOS[M.id] || [], nPropos = 0, tDit = 0, nSeme = 0;      // ce qui se dit en chemin ; ce qui a été dit, et quand
    var Z = zone(M.zone);
    var CHRONO = M.objectifs.some(function (x) { return x.test.type === 'chrono'; });      // là, le temps montré est celui du chrono : après une reprise, il attend que la voiture bouge
    /* un chargement fragile, un client douillet : le parcours le dit aux aides, qui prennent les virages et les freinages plus doucement */
    var DOUX = M.fragile ? 0.27 : M.objectifs.some(function (x) { return x.test.type === 'confort'; }) ? 0.31 : 0; if (P) P.doux = DOUX;

    g = {
      mission: M, etape: 0, etapes: E.length, consigne: '', detail: '', cible: null, points: 0, ecart: 0, fini: null, raison: '', chrono: false, guide: true, parcours: P, origine: P, q: 0, d: 0,
      allure: 0, jauges: { confort: 100, fragile: 100, respect: 100, energie: 0, temps: 0, carburant: 1, freins: 1, limite: 0 }, montre: M.montre || [], evenements: [], acteurs: [], objets: [], portes: null, viseur: null, question: null,
      phares: M.phares === undefined ? 1 : M.phares, compteurs: A, depart: null, zone: Z,
      maj: maj, agir: agir, passage: function () { return der ? JSON.parse(JSON.stringify(der)) : null; }, emporter: emporter, reprendre: reprendre, preparer: preparer, bilan: bilan, sol: sol, contacts: contacts, mobiles: mobiles, devant: devant, replanifier: replanifier
    };
    var cible = { x: 0, y: 0, z: 0, q: -1, distance: 0, genre: 'ligne', cap: 0, long: 0, large: 0, derriere: false };

    function dis(t, a) { if (g.evenements.length < 40) { a = a || {}; a.t = t; g.evenements.push(a); } }
    function radio(qui, txt) { if (txt) { tDit = A.temps; dis('radio', { qui: qui || M.qui || '', txt: txt }); } }
    /* ce qui se dit en chemin : compté depuis l’arrivée, pour tomber au même endroit même si le joueur a changé de route */
    function passe(p, marge) { return P.long - g.q < P0.long * (1 - p.f) - marge; }
    function enChemin() { var p = PR[nPropos]; if (p && P && demarre && passe(p, 0) && A.temps - tDit > 14 && !g.viseur && !g.question) { nPropos++; radio(p.qui, p.dit); } }

    /* ---------- terrains hors route : un rectangle repéré par u (vers l’avant) et w (vers la droite) */
    function zone(z) {
      if (!z) return null;
      var L = z.lieu ? r.lieu(z.lieu) : z, c = nb(z.cap, L.cap) * RAD, q = { x: L.x, y: nb(L.y, 0), z: L.z, cap: nb(z.cap, L.cap), sx: Math.sin(c), sz: -Math.cos(c), long: z.long, large: z.large, type: z.type || 'beton', adherence: nb(z.adherence, 0.95) };
      var u = nb(z.u, 0), w = nb(z.w, 0);
      q.x += q.sx * u - q.sz * w; q.z += q.sz * u + q.sx * w;
      return q;
    }
    function enZone(x, z) { var a = x - Z.x, b = z - Z.z; return Math.abs(a * Z.sx + b * Z.sz) < Z.long / 2 && Math.abs(-a * Z.sz + b * Z.sx) < Z.large / 2; }
    function lieuDe(p, s) {                                                                       // {u, w} dans la zone, {q, d} sur le parcours, ou {x, z}
      if (p.u !== undefined && Z) { s.x = Z.x + Z.sx * p.u - Z.sz * p.w; s.z = Z.z + Z.sz * p.u + Z.sx * p.w; s.cap = Z.cap + nb(p.cap, 0); s.y = hauteur(s.x, s.z, Z.y); s.q = -1; return s; }
      if (p.x !== undefined) { s.x = p.x; s.z = p.z; s.y = hauteur(p.x, p.z, nb(p.y, 5)); s.cap = nb(p.cap, 0); s.q = -1; return s; }
      var q = abscisse(P, r, p.a !== undefined ? p.a : p); P.lire(q, S3);
      var d = p.d === undefined ? P.voie(q, 0).d : p.d === 'droite' ? S3.ld + 1.2 : p.d;                  // une enseigne et ses deux pots font 2,7 m : tout au bord, rien dans la voie
      s.x = S3.x - S3.tz * d; s.z = S3.z + S3.tx * d; s.y = S3.y; s.cap = S3.cap + nb(p.cap, 0); s.q = q;
      return s;
    }
    var SH = {};
    function hauteur(x, z, y) { r.sol(x, z, y + 1.5, SH, null); return nb(SH.y, y); }
    function sol(x, z, y, s, k) {
      var q = r.sol(x, z, y, s, k) || s, l, j;
      if (Z && enZone(x, z)) { q.type = Z.type; q.adherence = Z.adherence; q.roulement = 0.013; q.grain = 0.004; }
      for (j = 0; j < lits.length; j++) {                                                         // lits d’arrêt : du gravier profond sur la voie
        l = lits[j]; var a = x - l.x, b = z - l.z;
        if (Math.abs(a * l.sx + b * l.sz) < l.long / 2 && Math.abs(-a * l.sz + b * l.sx) < l.large / 2) { q.type = 'gravier'; q.adherence = 0.6; q.roulement = 0.42; q.grain = 0.03; }
      }
      return q;
    }
    /* ---------- murs de mission : rochers, voitures garées, pneus */
    var murs = [], lits = [];
    function mur(ax, az, bx, bz, y, h, type, mou, cx, cz) {
      var dx = bx - ax, dz = bz - az, l = Math.sqrt(dx * dx + dz * dz) || 1, nx = -dz / l, nz = dx / l;
      if ((ax - cx) * nx + (az - cz) * nz < 0) { nx = -nx; nz = -nz; }
      murs.push({ ax: ax, az: az, bx: bx, bz: bz, bas: y - 0.5, haut: y + h, nx: nx, nz: nz, type: type, mou: mou });
    }
    function boite(o2, type, mou) {
      var c = o2.cap * RAD, fx = Math.sin(c), fz = -Math.cos(c), l = o2.long / 2, w = o2.large / 2, X = [], Zz = [], k;
      for (k = 0; k < 4; k++) { var a = k < 2 ? l : -l, b = k === 0 || k === 3 ? -w : w; X.push(o2.x + fx * a - fz * b); Zz.push(o2.z + fz * a + fx * b); }
      for (k = 0; k < 4; k++) mur(X[k], Zz[k], X[(k + 1) % 4], Zz[(k + 1) % 4], o2.y, o2.haut || 1, type, mou, o2.x, o2.z);
    }
    var cote = 0;
    function deborde(x, z, y, marge) {
      KC.vers = g.q; P.proche(x, z, y, SC, KC);
      if (Math.abs(SC.q - g.q) > 25 || SC.dist > 20) return false;
      if (Math.abs(SC.d) > Math.abs(cote)) cote = SC.d;
      return SC.d > -marge - SC.lg && SC.d < SC.ld + marge;
    }
    function contacts(x, z, y, rayon, liste) {
      var n = r.contacts(x, z, y, rayon, liste) || 0, k, m, dx, dz, l, t, c, ok;
      /* un relevé n’est jamais parfait : ce qui déborde sur la chaussée du parcours (coin de façade, îlot, poteau) est ramené à son bord, sans quoi il barrerait la route */
      if (P && !Z) for (k = n - 1; k >= 0; k--) {
        c = liste[k]; if (c.type === 'barriere' || c.type === 'rocher' || c.leger > 0) continue;             // un objet léger ne barre rien : la voiture le couche
        dx = c.bx - c.ax; dz = c.bz - c.az; l = dx * dx + dz * dz; t = l > 1e-6 ? borne(((x - c.ax) * dx + (z - c.az) * dz) / l, 0, 1) : 0;
        m = c.type === 'objet' ? 0.6 : 0.4; cote = 0; ok = deborde(c.ax, c.az, y, m); ok = deborde(c.bx, c.bz, y, m) || ok; ok = deborde(c.ax + dx * t, c.az + dz * t, y, m) || ok;
        if (!ok) continue;
        if (c.type === 'objet' || c.type === 'ilot' || (c.type === 'batiment' && c.bas > SC.y + 0.5)) { n--; liste[k] = liste[n]; liste[n] = c; continue; }
        /* SC : le point du parcours en face du plus proche ; un mètre de bord de chaque côté */
        l = cote > 0 ? Math.max(SC.d, SC.ld + 0.1, P.voie(SC.q, 0).d + DL + 0.4) : Math.min(SC.d, -SC.lg - 0.1); dx = SC.x - SC.tz * l; dz = SC.z + SC.tx * l;
        c.ax = dx - SC.tx; c.az = dz - SC.tz; c.bx = dx + SC.tx; c.bz = dz + SC.tz; c.nx = cote > 0 ? SC.tz : -SC.tz; c.nz = cote > 0 ? -SC.tx : SC.tx;
      }
      for (k = 0; k < murs.length; k++) {
        m = murs[k]; if (y > m.haut + 1 || y < m.bas - 2) continue;
        dx = m.bx - m.ax; dz = m.bz - m.az; l = dx * dx + dz * dz; if (l < 1e-6) continue;
        t = borne(((x - m.ax) * dx + (z - m.az) * dz) / l, 0, 1); dx = m.ax + dx * t - x; dz = m.az + dz * t - z;
        if (dx * dx + dz * dz > rayon * rayon) continue;
        c = liste[n] || (liste[n] = {}); n++;
        c.ax = m.ax; c.az = m.az; c.bx = m.bx; c.bz = m.bz; c.bas = m.bas; c.haut = m.haut; c.nx = m.nx; c.nz = m.nz; c.type = m.type; c.mou = m.mou; c.leger = 0; c.objet = ''; c.sorte = -1;
      }
      return n;
    }
    function objet(genre, p, o2) {
      var s = lieuDe(p, {}), k, q = { genre: genre, x: s.x, y: s.y, z: s.z, cap: s.cap, q: s.q, long: 0.3, large: 0.3, haut: 0.5, etat: 0 };
      for (k in o2) q[k] = o2[k];
      g.objets.push(q);
      return q;
    }

    /* ---------- les véhicules de la mission, le long du parcours */
    function acteur(role, genre, o2) {
      var T = GENRES[genre], a = { actif: true, role: role, genre: genre, teinte: 0, q: 0, dv: 0, v: 0, vise: 0, sens: 1, x: 0, y: 0, z: 0, cap: 0, tangage: 0, vx: 0, vz: 0, long: T[0], large: T[1], haut: T[2], masse: T[3], stop: false, phares: 1, ecart: 0, dvx: 0, dvz: 0, dlacet: 0, pousse: 0, compte: 0, passe: false, biais: 0, dvA: 0, clef: {} }, k;
      for (k in o2) a[k] = o2[k]; a.dvA = a.dv;
      g.acteurs.push(a);
      return a;
    }
    /* se mettre à d de l’axe, sans se presser */
    function range(a, d, dt) { a.dv += borne((d - a.dv) * 1.5, -1.5, 1.5) * dt; }
    /* avance a.v vers « but » et place le véhicule ; dv : écart à l’axe, dans le sens du parcours */
    function roule(a, but, dt, frein) {
      var acc = but > a.v ? 1.8 : -(frein || 3.5), d;
      a.stop = but < a.v - 0.4;
      a.v = acc > 0 ? Math.min(but, a.v + acc * dt) : Math.max(but, a.v + acc * dt); if (a.v < 0) a.v = 0;
      a.q += a.v * a.sens * dt;
      if (a.q < 0 || a.q > P.long) { a.actif = false; return; }
      if (a.dvx || a.dvz) { a.pousse = borne(a.pousse + (a.dvx * -S2.tz + a.dvz * S2.tx) * 0.2, -0.6, 0.6); a.dvx = a.dvz = a.dlacet = 0; }
      a.pousse *= Math.max(0, 1 - dt);
      P.lire(a.q, S2);
      d = a.dv + a.pousse;
      var x = S2.x - S2.tz * d, z = S2.z + S2.tx * d;
      a.vx = S2.tx * a.v * a.sens; a.vz = S2.tz * a.v * a.sens;
      a.x = x; a.y = S2.y; a.z = z; a.tangage = Math.atan(S2.pente) * DEG * a.sens;
      if (dt > 0) a.biais += ((a.v > 1 ? borne((a.dv - a.dvA) / (a.v * dt), -0.25, 0.25) * DEG * a.sens : 0) - a.biais) * Math.min(1, dt * 5); a.dvA = a.dv;      // elle change de place : de biais, jamais de côté
      a.cap = (S2.cap + (a.sens > 0 ? 0 : 180) + a.biais + 360) % 360;
    }
    /* Ceux qui roulent avec le joueur vivent jusqu’au bout, quelle que soit l’étape, et encore pendant le bilan. « file » : derrière lui, l’un derrière l’autre, ils gardent leurs
       distances et s’arrêtent quand il s’arrête (le convoi ; la voiture-caméra, la scène tournée). « libre » : devant, il poursuit sa route et se range au bout (celui que l’on suivait). */
    var file = [], vieux = [], age = 0, melee = 0, flot = null, KV = { j: -1, vers: 0 };
    function convoi() { for (var k = g.etape; k >= 0; k--) if (E[k] && E[k].type === 'convoi') return E[k]; return null; }
    function forme(e2) {      // rangées derrière lui, serrées ; celles qui n’ont pas la place attendent qu’il ait avancé
      var k, a, q = g.q - AR;
      file.forEach(function (b) { b.actif = false; b.role = 'parti'; }); vieux = vieux.concat(file); age = 0; file = [];
      for (k = 0; k < e2.nombre; k++) {
        a = acteur('convoi', e2.genres ? e2.genres[k % e2.genres.length] : 'berline', { teinte: k, ordre: k }); q -= 3.2 + a.long / 2;
        a.q = Math.max(2, q); a.dv = P.voie(a.q, 0).d; roule(a, 0, 0); a.actif = q >= 2 && !demarre; q -= a.long / 2; file.push(a);
      }
    }
    function avancent(v, dt) {
      var k, a, qd = g.q - AR, vd = Math.max(0, v.vitesse), gap, s, but, acc;
      if (vieux.length && (age += dt) > 1) { g.acteurs = g.acteurs.filter(function (b) { return vieux.indexOf(b) < 0; }); vieux = []; }      // le temps de s’effacer à l’image
      a = file[0]; melee = a && a.actif && a.role === 'convoi' && a.q > g.q ? melee + dt : 0; if (melee > 5) forme(convoi());      // il a fait demi-tour : on ne lui barre pas la route
      for (k = 0; k < file.length; k++) {
        a = file[k]; if (!a.actif) { if (qd - 3 < 2 + a.long / 2) break; a.actif = true; a.v = vd; }      // la file se reforme une voiture après l’autre
        gap = qd - a.q - a.long / 2;
        but = Math.min(P.conseil(a.q, 0.9, 0.34), 19); s = 3 + 1.1 * a.v + a.v * (a.v - vd) / 5.3;
        acc = 1.6 * (1 - Math.pow(a.v / Math.max(1, but), 4) - Math.pow(Math.max(0, s) / Math.max(0.5, gap), 2));
        but = Math.max(0, a.v + borne(acc, -6, 1.6) * dt); if (gap > 2) range(a, contourne(a, P.voie(a.q, 0).d), dt);      // elle ne se rabat qu’une fois derrière
        a.v = but; roule(a, but, dt); a.stop = acc < -0.5; qd = a.q - a.long / 2; vd = a.v;
      }
    }
    /* elle s’écarte du cycliste qu’elle rattrape au bord de la route, comme le joueur vient de le faire, et du nez de la voiture qui, en face, attend que tous soient passés */
    function contourne(a, d) { return flot ? ecarte(flot.cyclistes, a, ecarte(flot.autos, a, d, false), true) : d; }
    function ecarte(liste, a, d, velo) {
      for (var k = 0, m, W, face, l; liste && k < liste.length; k++) {
        W = liste[k]; if (!W.actif || Math.abs(W.x - a.x) > 18 || Math.abs(W.z - a.z) > 18 || Math.abs(W.y - a.y) > 3) continue;
        for (m = 0, face = true; m < 3 && face; m++) {              // son milieu, puis, s’il est en face, son nez et sa queue
          l = m ? (m - 1.5) * W.long : 0; KV.j = -1; KV.vers = a.q; P.proche(W.x + Math.sin(W.cap * RAD) * l, W.z - Math.cos(W.cap * RAD) * l, W.y, S3, KV);
          if (!m) { face = Math.cos((W.cap - S3.cap) * RAD) < 0; if (!face && !velo) break; }
          if (S3.dist > 6 || S3.q < a.q - a.long / 2 - 1.5 || S3.q > a.q + 16) continue;
          l = (a.large + W.large) / 2;
          if (face) d = Math.max(d, Math.min(S3.d + l + a.long * a.long / 8 * Math.max(0, S3.courbure) + 0.2, S3.ld - a.large / 2 - 0.1)); else if (S3.d > d - l - 0.6) d = Math.min(d, Math.max(S3.d - l - 0.6, a.large / 2 + 0.25 - S3.lg));
        }
      }
      return d;
    }
    function laisse(a) { if (a.q < g.q) file.push(a); else a.libre = true; }
    function auBout(q, but) { return q > P.long - 140 ? Math.min(but, Math.sqrt(6 * Math.max(0, P.long - 6 - q))) : but; }      // de quoi s’arrêter avant la fin de la route tracée
    function mobiles(x, z, y, rayon, liste) {
      var n = 0, k, a;
      for (k = 0; k < g.acteurs.length && n < 8; k++) { a = g.acteurs[k]; if (!a.actif || a.genre === 'velo') continue; if ((a.x - x) * (a.x - x) + (a.z - z) * (a.z - z) < (rayon + 3) * (rayon + 3) && Math.abs(a.y - y) < 4) liste[n++] = a; }
      return n;
    }
    var DEV = { distance: 0, vitesse: 0, genre: 'auto' };
    function devant(v, portee) {
      var m = 1e9, k, a, dd;
      for (k = 0; k < g.acteurs.length; k++) {
        a = g.acteurs[k]; if (!a.actif || a.sens < 0) continue;
        dd = a.q - a.long / 2 - g.q - AV;
        if (dd < -2 || dd > (portee || 80) || dd > m) continue;
        if (Math.abs(a.dv + a.pousse - g.d) > (a.large + GB[1]) / 2 + (a.genre === 'velo' ? 0.25 : 0.1)) continue;
        m = dd; DEV.distance = Math.max(0, dd); DEV.vitesse = a.v; DEV.genre = a.genre === 'velo' ? 'cycliste' : 'auto';
      }
      return m < 1e9 ? DEV : Z && e && E[g.etape] && E[g.etape].type === 'portes' ? virage(v) : null;
    }
    /* Au slalom, la vitesse à laquelle les portes qui viennent se prennent sans élargir : le rayon de l’arc qui mène de la voiture à la première, puis de porte en porte.
       « Assistée » et « Je ne fais que tourner » s’en servent pour lever le pied avant le demi-tour ; les autres freinent eux-mêmes */
    var VIR = { distance: 99, vitesse: 0, genre: 'virage' };
    function arc(x, z, cap, p) {
      var dx = p.x - x, dz = p.z - z, D = Math.sqrt(dx * dx + dz * dz), t = Math.abs(angle(p.cap - cap)) * RAD, b = Math.abs(dz * p.fx - dx * p.fz);
      VIR.pas = D; return Math.max(4.5, Math.sqrt(0.36 * G * Math.min(400, t > 0.5 ? D / (2 * Math.sin(t / 2)) : D * D / Math.max(0.02, 4 * (b - 1)))));
    }
    function virage(v) {
      var i = e.i, p = e.liste[i], m = arc(v.x, v.z, v.cap, p), d = VIR.pas, k;
      for (k = i + 1; k < e.liste.length && d < 60; k++) { m = Math.min(m, Math.sqrt(Math.pow(arc(p.x, p.z, p.cap, e.liste[k]), 2) + 4.4 * Math.max(0, d - 3))); d += VIR.pas; p = e.liste[k]; }
      VIR.vitesse = m; return VIR;
    }

    /* ---------- la cible montrée au joueur */
    function vise(genre, x, y, z, q, cap, long, large) { cible.genre = genre; cible.x = x; cible.y = y; cible.z = z; cible.q = q; cible.cap = cap; cible.long = long; cible.large = large; g.cible = cible; }
    function viseQ(genre, q, long) { P.lire(q, S3); var w = P.voie(q, 0); vise(genre, S3.x - S3.tz * w.d, S3.y, S3.z + S3.tx * w.d, q, S3.cap, long || 0, w.largeur); }

    /* ================================================================ les étapes */
    var T = {};
    /* rouler jusqu’à un point */
    T.rouler = {
      entre: function (e2) { e.qa = e2.a === undefined ? P.long - 6 : abscisse(P, r, e2.a, g.q + 1); viseQ('passage', e.qa); },
      maj: function (e2) { return g.q >= e.qa - 1; }
    };
    /* s’arrêter dans une zone ; ligne: true mesure l’écart entre le pare-chocs et la ligne */
    T.arreter = {
      entre: function (e2) { e.qa = abscisse(P, r, e2.a, g.q + 1); e.long = nb(e2.long, 16); e.tenu = 0; viseQ('arret', e.qa, e.long); if (e2.ligne) e.objet = objet('ligne', { q: e.qa }, { large: 3, long: 0.3 }); },
      maj: function (e2, v, dt) {
        var nez = g.q + AV - e.qa;                                                                // + : la ligne est passée
        if (Math.abs(v.vitesse) < 0.3 && nez > -e.long && nez < (e2.ligne ? 60 : Math.max(25, e.long))) {
          e.tenu += dt;
          if (e.tenu > nb(e2.duree, 0.8)) { if (e2.ligne) A.precision = Math.abs(nez); if (e.objet) e.objet.etat = 1; return true; }
        } else e.tenu = 0;
        cible.derriere = nez > 6;
        return false;
      }
    };
    /* un arrêt, une personne ou un colis */
    T.embarquer = {
      entre: function (e2) { T.arreter.entre({ a: e2.a, long: nb(e2.long, 18) }); e.fait = 0; g.monte = false; cible.genre = 'client'; if (g.q >= e.qa - e.long && demarre === false) e.fait = 0; },
      maj: function (e2, v, dt) {
        if (e.fait > 0) { e.fait += dt; return e.fait > nb(e2.duree, 1.6); }
        if (T.arreter.maj({ duree: 0.5, long: e2.long }, v, dt)) { e.fait = 0.001; if (e2.dit) radio(e2.qui, e2.dit); g.monte = true; dis('embarque', { colis: !!e2.colis }); }
        return false;
      }
    };
    /* plusieurs portes, dans l’ordre que l’on veut */
    T.livrer = {
      entre: function (e2) {
        e.liste = e2.lieux.map(function (l) { var q = { q: abscisse(P, r, l.a, l.vers === undefined ? undefined : l.vers), nom: l.nom, dit: l.dit, fait: false }; q.o = objet('porte', { q: q.q, d: 'droite' }, { nom: l.nom, large: 1 }); return q; });
        e.liste.forEach(function (q) { P.lire(q.q, S3); q.x = S3.x; q.y = S3.y; q.z = S3.z; });
        e.reste = e.liste.length; e.tenu = 0; e.pause = 0; prochain();
      },
      maj: function (e2, v, dt) {
        var k, l, m = null, ec;
        if (e.pause > 0) { e.pause -= dt; if (e.pause <= 0) { prochain(); return e.reste === 0; } return false; }
        if (Math.abs(v.vitesse) < 0.3) {
          for (k = 0; k < e.liste.length; k++) { l = e.liste[k]; if (!l.fait && Math.abs(l.q - g.q) < nb(e2.tol, 9) && (!m || Math.abs(l.q - g.q) < Math.abs(m.q - g.q))) m = l; }
          e.tenu = m ? e.tenu + dt : 0;
          if (m && e.tenu > 0.7) { m.fait = true; m.o.etat = 1; e.reste--; e.tenu = 0; e.pause = nb(e2.pause, 1.2); ec = Math.abs(m.q - g.q); A.ecartPorte = Math.max(A.ecartPorte, ec); dis('livre', { reste: e.reste, ecart: ec }); if (m.dit) radio(m.nom, m.dit); }
        } else e.tenu = 0;
        g.detail = (e.liste.length - e.reste) + ' sur ' + e.liste.length;
        if (cible.q >= 0) { cible.derriere = cible.q < g.q - 12; if (cible.derriere) prochain(); }
        return false;
      }
    };
    /* la porte suivante : devant si possible, sinon derrière (le parcours se recalcule si le joueur fait demi-tour) */
    function prochain() {
      var k, l, m = null;
      for (k = 0; k < e.liste.length; k++) { l = e.liste[k]; if (l.fait) continue; if (!m || (l.q >= g.q - 12 ? l.q : 1e6 + l.q) < (m.q >= g.q - 12 ? m.q : 1e6 + m.q)) m = l; }
      if (m) { viseQ('porte', m.q, 8); cible.derriere = m.q < g.q - 12; } else g.cible = null;
    }
    /* des portes de cônes à franchir, sur la route (q, d) ou sur un terrain (u, w). Les cônes sont là dès l’attente qui précède ; à la manche d’après, ce sont les mêmes que l’on relève */
    function plante(p) {
      var s = lieuDe(p, {}), c = s.cap * RAD, L = nb(p.large, 3.4) / 2, fx = Math.sin(c), fz = -Math.cos(c);
      [-1, 1].forEach(function (k) {
        var x = s.x - fz * L * k, z = s.z + fx * L * k, o2 = g.objets.filter(function (b) { return b.genre === 'cone' && Math.abs(b.x - x) + Math.abs(b.z - z) < 0.05; })[0];
        if (o2) o2.releve = true; else objet('cone', { x: x, z: z, y: s.y }, { cap: s.cap });
      });
      return { x: s.x, y: s.y, z: s.z, q: s.q, fx: fx, fz: fz, l: L, cap: s.cap };
    }
    T.portes = {
      entre: function (e2) { e.liste = e2.liste.map(plante); e.i = 0; porte(); },
      maj: function (e2, v) {
        var c = v.cap * RAD, x = v.x + Math.sin(c) * AV * 0.6, z = v.z - Math.cos(c) * AV * 0.6, k, p, a, b, n = -1;
        couche(v);
        /* on passe la porte montrée, dedans ou à côté ; ou bien l’une des deux d’après, bien dedans : au demi-tour, qui a coupé trop court n’est pas envoyé en arrière */
        for (k = e.i; k < e.liste.length && k < e.i + 3; k++) {
          p = e.liste[k]; a = (x - p.x) * p.fx + (z - p.z) * p.fz; b = Math.abs(-(x - p.x) * p.fz + (z - p.z) * p.fx);
          if (p.av < 0 && a >= 0 && b < (k === e.i ? 14 : p.l)) n = k;
          p.av = a;
        }
        for (; e.i <= n; e.i++) {
          p = e.liste[e.i]; b = e.i === n && Math.abs(-(x - p.x) * p.fz + (z - p.z) * p.fx) < p.l;
          if (b) A.portes++; else { A.ratees++; if (e2.penalite) { A.penal += e2.penalite; dis('penalite', { s: e2.penalite }); } }
          dis('porte', { ok: b, i: e.i });
        }
        if (e.i >= e.liste.length) { g.detail = ''; return true; }
        if (n >= 0) porte();
        g.detail = (e.i + 1) + ' sur ' + e.liste.length;
        return false;
      }
    };
    function porte() { var p = e.liste[e.i]; g.portes = e.liste.slice(e.i); vise('portes', p.x, p.y, p.z, p.q, p.cap, 0, p.l * 2); }
    /* un cône touché se couche ; celui que l’on relève attend que la voiture s’en soit éloignée */
    function couche(v) {
      var k, o2, c = v.cap * RAD, fx = Math.sin(c), fz = -Math.cos(c), a, b;
      for (k = 0; k < g.objets.length; k++) {
        o2 = g.objets[k]; if (o2.genre !== 'cone') continue;
        a = (o2.x - v.x) * fx + (o2.z - v.z) * fz; b = -(o2.x - v.x) * fz + (o2.z - v.z) * fx;
        if (o2.releve && a * a + b * b > 25) { o2.releve = false; o2.etat = 0; }
        if (!o2.etat && a < AV + 0.12 && a > -AR - 0.12 && Math.abs(b) < DL + 0.12) { o2.etat = 1; A.cones++; dis('cone'); }
      }
    }
    /* se garer : la voiture entière dans la place, dans l’axe, arrêtée */
    T.garer = {
      entre: function (e2) {
        e.place = objet('place', e2.place, { long: e2.place.long, large: e2.place.large, forme: e2.place.forme }); e.dedans = 0; e.sens = 0; e.man = 0; e.par = 0; e.pres = false;
        (e2.voisines || []).forEach(function (p) { var o2 = objet('garee', p, { long: 3.7, large: 1.65, haut: 1.45, teinte: nb(p.teinte, 0) }); boite(o2, 'voiture', 0.4); });
        vise('place', e.place.x, e.place.y, e.place.z, -1, e.place.cap, e.place.long, e.place.large); g.guide = false;
      },
      maj: function (e2, v, dt) {
        var p = e.place, c = p.cap * RAD, fx = Math.sin(c), fz = -Math.cos(c), vc = v.cap * RAD, gx = Math.sin(vc), gz = -Math.cos(vc), k, x, z, a, b, ma = 0, mb = 0, s, ec = angle(v.cap - p.cap);
        for (k = 0; k < 4; k++) {
          a = k < 2 ? AV : -AR; b = k % 2 ? DL : -DL; x = v.x + gx * a - gz * b - p.x; z = v.z + gz * a + gx * b - p.z;
          ma = Math.max(ma, Math.abs(x * fx + z * fz) - p.long / 2); mb = Math.max(mb, Math.abs(-x * fz + z * fx) - p.large / 2);
        }
        if (p.forme !== 'epi' && Math.abs(ec) > 90) ec = angle(ec + 180);
        /* une manœuvre : chaque changement de sens, une fois près de la place */
        a = v.x - p.x; b = v.z - p.z; if (a * a + b * b < 150) {
          s = v.vitesse > 0.25 ? 1 : v.vitesse < -0.25 ? -1 : 0;
          if (s) { e.par += Math.abs(v.vitesse) * dt; if (s !== e.sens) { if (e.sens === 0 || e.par > 0.4) e.man++; e.sens = s; e.par = 0; } }
        }
        g.detail = e.man > 1 ? e.man + '\u00a0manœuvres' : '';
        cible.derriere = a * gx + b * gz > 1.5;                              // la place est dépassée : c’est le moment de reculer
        if (ma < 0.08 && mb < 0.08 && Math.abs(ec) < 9 && Math.abs(v.vitesse) < 0.12) { e.dedans += dt; if (e.dedans > 0.4) { p.etat = 1; A.manoeuvres += e.man; A.pireManoeuvres = Math.max(A.pireManoeuvres, e.man); dis('gare', { n: e.man }); g.detail = ''; return true; } } else e.dedans = 0;
        return false;
      }
    };
    /* photographier : s’arrêter devant la vue, cadrer, déclencher */
    T.photo = {
      entre: function (e2) { e.qa = abscisse(P, r, e2.a, g.q + 1); viseQ('vue', e.qa, 24); e.pris = 0; e.essais = 0; e.qui = lieuDe({ q: e.qa }, {}); },
      maj: function (e2, v, dt) {
        if (e.pris > 0) { e.pris -= dt; if (e.pris <= 0) { g.viseur = null; return true; } return false; }
        var pres = Math.abs(g.q - e.qa) < 26 && Math.abs(v.vitesse) < 0.3;
        if (pres && !g.viseur) { g.viseur = { cap: 0, tangage: 0, tol: nb(e2.tol, 6), nom: e2.sujet || '', fov: nb(e2.fov, 40) }; cadre(e2, v); dis('viseur'); } else if (!pres && g.viseur) g.viseur = null;
        cible.derriere = g.q > e.qa + 26;
        return false;
      },
      photo: function (e2, o2) {
        if (!g.viseur || e.pris > 0) return;
        var x = angle(nb(o2 && o2.cap, 0) - g.viseur.cap), y = nb(o2 && o2.tangage, 0) - g.viseur.tangage, f = nb(o2 && o2.fov, g.viseur.fov), n, ec = Math.sqrt(x * x + y * y);
        n = 5 - Math.max(0, ec - g.viseur.tol * 0.6) / g.viseur.tol * 1.2 - Math.max(0, Math.abs(Math.log(f / g.viseur.fov)) - 0.25) * 2;
        n = Math.round(borne(n, 1, 5) * 2) / 2;
        e.essais++; A.photos++; A.noteTotale += n; e.pris = 1.4; dis('photo', { note: n, nom: g.viseur.nom });
      }
    };
    function cadre(e2, v) {
      var x, y, z, L;
      if (e2.vers) { L = typeof e2.vers === 'string' ? r.lieu(e2.vers) : e2.vers; x = L.x - v.x; z = L.z - v.z; y = nb(L.haut, nb(L.y, 0)) - v.y - 1.2; g.viseur.cap = (Math.atan2(x, -z) * DEG + 360) % 360; g.viseur.tangage = Math.atan2(y, Math.sqrt(x * x + z * z)) * DEG; } else { L = r.lieu(typeof e2.a === 'string' ? e2.a : e2.a.lieu); g.viseur.cap = nb(L && L.vue, 180); g.viseur.tangage = nb(e2.tangage, -3); }
    }
    /* rester à bonne distance de celui qui précède */
    T.suivre = {
      entre: function (e2) { e.qa = abscisse(P, r, e2.a, P.long); if (!e.ami) e.ami = acteur(e2.role || 'ami', e2.genre || 'coupe', { q: Math.min(P.long - 20, g.q + nb(e2.avance, 25)), teinte: nb(e2.teinte, 3) }); e.ami.dv = P.voie(e.ami.q, 0).d; e.pari = 0; roule(e.ami, 0, 0); },
      maj: function (e2, v, dt) {
        var a = e.ami, gap = a.q - a.long / 2 - g.q - AV, but = Math.min(P.conseil(a.q, 0.95, nb(e2.allure, 0.40)), nb(e2.vmax, 25));
        /* il ne sème personne : il lève le pied quand on décroche, et file si on le colle */
        but *= gap > 48 ? borne(1 - (gap - 48) / 60, 0.45, 1) : gap < 22 ? 1.08 : 1;
        if (!demarre && v.vitesse < 0.5 && gap < 40) but = 0;
        but = auBout(a.q, but);
        a.dv += (P.voie(a.q, 0).d - a.dv) * Math.min(1, dt * 1.5); roule(a, but, dt);
        if (demarre && g.q < e.qa - 40) { A.bonTot += dt; if (gap >= e2.min && gap <= e2.max) A.bon += dt; }
        if (gap > nb(e2.perdu, 130)) { e.pari += dt; if (e.pari > 4 && !A.perdu) { A.perdu = 1; radio(e2.qui, e2.seme ? [].concat(e2.seme)[nSeme++] : 'Vous êtes où\u00a0? Je vous attends.'); } } else e.pari = 0;
        g.ecart = gap; g.detail = gap < e2.min ? 'Trop près' : gap > e2.max ? 'Trop loin' : 'Bonne distance';
        vise('suivre', a.x, a.y + 1, a.z, g.q + Math.max(0, gap), a.cap, 0, 0);      // de pare-chocs à pare-chocs, comme l’écart affiché
        return g.q >= e.qa - 1;
      }
    };
    /* ouvrir la marche : n voitures derrière, que l’on ne doit pas semer */
    T.convoi = {
      entre: function (e2) { e.qa = abscisse(P, r, e2.a, P.long); if (!file.length) forme(e2); viseQ('passage', e.qa); },
      maj: function (e2, v, dt) {
        var gap = g.q - file[file.length - 1].q;
        if (demarre) { A.bonTot += dt; if (gap <= e2.ecartMax) A.bon += dt; else if (!e.dit) { e.dit = true; radio(e2.qui, [].concat(e2.seme)[nSeme++]); } if (gap <= e2.ecartMax * 0.8) e.dit = false; }
        g.ecart = gap; g.detail = gap > e2.ecartMax ? 'Le convoi s’étire' : 'Convoi groupé'; g.allure = 15 * borne(1.3 - gap / (1.6 * e2.ecartMax), 0.3, 1);
        return g.q >= e.qa - 1;
      }
    };
    /* rouler à côté d’un véhicule, à une place donnée : plans [{jusque, dq, tol, vitesse, txt}] */
    T.tenir = {
      entre: function (e2) { e.i = 0; e.qs = e2.plans.map(function (p) { return abscisse(P, r, p.a, P.long); }); if (!e.ami) e.ami = acteur(e2.role || 'camera', e2.genre || 'camera', { q: g.q + 8, teinte: nb(e2.teinte, 0), dv: nb(e2.d, -1.8) }); roule(e.ami, 0, 0); e.pret = 0; plan(e2); },
      maj: function (e2, v, dt) {
        var a = e.ami, p = e2.plans[e.i], ec = g.q - a.q - p.dq, but = Math.min(p.vitesse / 3.6, P.conseil(a.q, 0.95, 0.34));
        if (!demarre && v.vitesse < 0.5) but = 0;
        if (ec < -25) but *= borne(1 + (ec + 25) / 50, 0.35, 1);
        P.lire(a.q, S3); a.dv += (Math.max(nb(e2.d, -1.8), 0.95 - S3.lg) - a.dv) * Math.min(1, dt * 1.2); roule(a, but, dt);
        e.pret = Math.abs(ec) < p.tol ? 1 : e.pret;
        if (e.pret) { A.bonTot += dt; if (Math.abs(ec) <= p.tol) A.bon += dt; }
        g.ecart = ec; g.allure = Math.max(1.5, a.v - 0.35 * borne(ec, -16, 16)); g.detail = Math.abs(ec) <= p.tol ? 'Parfait, tenez' : ec < 0 ? 'Avancez de\u00a0' + Math.round(-ec) + '\u00a0m' : 'Reculez de\u00a0' + Math.round(ec) + '\u00a0m';
        P.lire(borne(a.q + p.dq, 0, P.long), S3); var w = P.voie(borne(a.q + p.dq, 0, P.long), 0).d; vise('place', S3.x - S3.tz * w, S3.y, S3.z + S3.tx * w, a.q + p.dq, S3.cap, p.tol * 2, 2);
        if (g.q >= e.qs[e.i] - 1) { e.i++; if (e.i >= e2.plans.length) { g.detail = ''; return true; } e.pret = 0; dis('bravo'); plan(e2); }
        return false;
      }
    };
    function plan(e2) { g.consigne = e2.plans[e.i].txt; if (e2.plans[e.i].dit) radio(e2.qui, e2.plans[e.i].dit); }
    /* dérapages : l’angle, la durée, l’enchaînement */
    T.derapage = {
      entre: function (e2) { e.serie = 0; e.mult = 1; e.creux = 0; e.tour = 0; e.tourAv = 0; e.sensT = 0; e.sg = 0; e.nD = 0; e.derCap = null; g.guide = false; if (Z) vise('zone', Z.x, Z.y, Z.z, -1, Z.cap, Z.long, Z.large); },
      maj: function (e2, v, dt) {
        var a = Math.abs(v.derive), V = Math.sqrt(v.v.x * v.v.x + v.v.z * v.v.z), n, s, dc = e.derCap === null ? 0 : angle(v.cap - e.derCap); e.derCap = v.cap;
        for (n = 0; n < v.evenements.length; n++) if (v.evenements[n].t === 'choc' && v.evenements[n].force > 0.8 && e.serie > 0) { dis('casse', { n: Math.round(e.serie) }); e.serie = 0; e.mult = 1; e.tour = 0; e.tourAv = 0; }
        if (a > 12 && a < 95 && V > 2.8 && v.vitesse > -1) {
          e.creux = 0; n = Math.min(45, a - 8) * (0.5 + Math.min(1.2, V / 11)) * 7.5 * e.mult * dt; e.serie += n; e.nD += dt;
          s = v.derive > 0 ? -1 : 1;                                                               // l’arrière part à droite : on tourne à gauche
          if (s !== e.sg) { if (e.sg !== 0 && e.nD > 0.6) { e.mult = Math.min(4, e.mult + 0.5); dis('enchaine', { x: e.mult }); } e.sg = s; e.nD = 0; }
          e.tour += dc; if (dc * e.tour < 0 && Math.abs(e.tour) < 40) e.tour = 0;
          if (Math.abs(e.tour) > 150) { if (e.tourAv && e.tourAv * e.tour < 0 && !A.huit) { A.huit = 1; e.serie += 500; dis('huit'); } e.tourAv = e.tour; e.tour = 0; e.oubli = 0; }
        } else {
          e.creux += dt; if (Math.abs(e.tour) > 120 && dc * e.tour < 0) e.tour *= 1 - Math.min(1, dt * 2);
          if (e.creux > 1.1) { if (e.serie > 0) { A.points += e.serie; dis('points', { n: Math.round(e.serie) }); } e.serie = 0; e.mult = 1; e.sg = 0; e.tour = 0; }
          e.oubli = (e.oubli || 0) + dt; if (e.oubli > 12) e.tourAv = 0;
        }
        g.points = Math.round(A.points + e.serie);
        g.detail = e.serie > 1 ? '+\u00a0' + Math.round(e.serie) + (e.mult > 1 ? '\u00a0×\u00a0' + virgule(e.mult, 1) : '') : '';
        if (A.temps >= e2.duree + e.t0) { A.points += e.serie; e.serie = 0; g.points = Math.round(A.points); g.detail = ''; return true; }
        g.reste = e2.duree + e.t0 - A.temps;
        return false;
      }
    };
    /* un chronomètre entre deux points, avec contrôles de passage ou de régularité. À la moyenne imposée, « deja » est l’écart que les contrôles d’avant ont compté :
       un retard que l’on traîne ne se paie qu’une fois, le rattraper ne coûte rien, et une demi-seconde est toujours pardonnée. Une reprise repart à l’heure */
    T.chrono = {
      entre: function (e2) { e.qa = abscisse(P, r, e2.a, P.long); e.q0 = g.q; e.i = 0; e.deja = 0; e.c = (e2.controles || []).map(function (c) { return abscisse(P, r, c); }).filter(function (q) { return q > g.q + 30 && q < e.qa - 30; }); e.c.push(e.qa); e.t1 = A.chrono; g.chrono = !e2.moyenne; viseQ(e2.moyenne ? 'controle' : 'passage', e.c[0]); },
      maj: function (e2, v) {
        var t = A.chrono - e.t1, id, n;
        if (e2.moyenne) { id = (g.q - e.q0) / (e2.moyenne / 3.6); g.ecart = id - t; g.detail = Math.abs(g.ecart) < 1 ? 'À l’heure' : Math.round(Math.abs(g.ecart)) + '\u00a0s ' + (g.ecart > 0 ? 'd’avance' : 'de retard'); } else g.detail = e.c.length > 1 ? e.i + ' sur ' + (e.c.length - 1) : '';      // les passages ; le temps, lui, est déjà à l’écran
        if (g.q >= e.c[e.i] - (e.i === e.c.length - 1 ? 1 : 0)) {
          if (e2.moyenne) {
            id = (e.c[e.i] - e.q0) / (e2.moyenne / 3.6); n = id > t ? Math.max(0, id - t - 0.5) : Math.min(0, id - t + 0.5);
            A.reguler += n * e.deja > 0 ? Math.max(0, Math.abs(n) - Math.abs(e.deja)) : Math.abs(n); e.deja = n; A.controles++;
          }
          dis('controle', { i: e.i, ecart: e2.moyenne ? id - t : undefined, temps: A.chrono + A.penal }); e.i++;
          if (e.i >= e.c.length) { g.chrono = false; g.detail = ''; return true; }
          if (e2.passages) garde(v);
          viseQ(e2.moyenne ? 'controle' : 'passage', e.c[e.i]);
        }
        return false;
      }
    };
    /* des freins qui lâchent entre deux points, puis le lit d’arrêt */
    T.panne = {
      entre: function (e2) { e.q0 = abscisse(P, r, e2.de); e.q1 = abscisse(P, r, e2.jusque); e.qa = abscisse(P, r, e2.lit, P.long); e.tenu = 0; var L = nb(e2.long, 60), s, k; for (k = 0; k < 6; k++) { s = lieuDe({ q: e.qa - L / 2 + L * (k + 0.5) / 6, d: 0 }, {}); P.lire(s.q, S3); lits.push({ x: s.x, z: s.z, sx: Math.sin(s.cap * RAD), sz: -Math.cos(s.cap * RAD), long: L / 6 + 1, large: S3.lg + S3.ld + 1 }); objet('gravier', { q: s.q, d: 0 }, { long: L / 6 + 1, large: S3.lg + S3.ld, haut: 0.12 }); } viseQ('gravier', e.qa, L); e.dit = 0; },
      maj: function (e2, v, dt) {
        var k = borne((g.q - e.q0) / Math.max(1, e.q1 - e.q0), 0, 1), L = nb(e2.long, 60);
        v.effets.freins = Math.max(nb(e2.reste, 0), 1 - k); g.jauges.freins = v.effets.freins; g.allure = 8;
        if (k > 0 && !e.dit) { e.dit = 1; radio(e2.qui, e2.dit1); } if (k >= 1 && e.dit === 1) { e.dit = 2; radio(e2.qui, e2.dit2); }
        if (Math.abs(v.vitesse) < 0.3 && Math.abs(g.q - e.qa) < L / 2 + 4) { e.tenu += dt; if (e.tenu > 0.6) { A.gravier = Math.abs(g.q - e.qa); return true; } } else e.tenu = 0;
        if (g.q > e.qa + L / 2 + 6) { A.gravier = 99; if (Math.abs(v.vitesse) < 0.3) return true; }
        return false;
      }
    };
    /* attendre le départ, avec ou sans compte à rebours */
    T.attendre = {
      entre: function (e2) { var s = E[g.etape + 1]; e.reste = e2.s; e.n = Math.ceil(e2.s) + 1; g.cible = null; if (s && s.type === 'portes') g.portes = s.liste.map(plante); },
      maj: function (e2, v, dt) { e.reste -= dt; if (e2.compte && Math.ceil(e.reste) < e.n && e.reste > 0) { e.n = Math.ceil(e.reste); dis('compte', { n: e.n }); } if (e.reste <= 0 || Math.abs(v.vitesse) > 1.5) { if (e2.compte) dis('partez'); return true; } return false; }
    };
    /* passer au ralenti devant une vue, et écouter */
    T.voir = {
      entre: function (e2) { e.qs = e2.vues.map(function (w) { return abscisse(P, r, w.a, w.vers); }); e.i = 0; e.lent = 0; e.presse = 0; viseQ('vue', e.qs[0], 60); },
      maj: function (e2, v, dt) {
        var w = e2.vues[e.i], q = e.qs[e.i];
        if (Math.abs(g.q - q) < 35 && v.vitesse < nb(e2.vmax, 25) / 3.6 + 0.6) e.lent += dt;
        if (g.q > q + 35) {
          if (e.lent > 2.2) { A.vus++; dis('vu', { i: e.i }); } else radio(e2.qui, [].concat(e2.vite)[e.presse++]);      // chaque reproche ne se dit qu’une fois
          e.i++; e.lent = 0;
          if (e.i >= e2.vues.length) { g.detail = ''; return true; }
          viseQ('vue', e.qs[e.i], 60); return false;
        }
        if (g.q > q - 35 && e.dit !== e.i) { e.dit = e.i; radio(e2.qui, w.dit); }
        g.detail = e.i + ' sur ' + e2.vues.length;
        return false;
      }
    };
    /* des questions, à l’arrêt ou presque */
    T.questions = {
      entre: function (e2) { e.i = 0; g.cible = null; g.question = e2.liste[0]; dis('question'); },
      maj: function () { return e.i >= E[g.etape].liste.length; },
      reponse: function (e2, n) { if (!g.question) return; var bon = n === g.question.bonne; if (bon) A.reponses++; dis('reponse', { ok: bon, bonne: g.question.choix[g.question.bonne] }); e.i++; g.question = e2.liste[e.i] || null; if (g.question) dis('question'); }
    };
    /* poser des plots en roulant au pas : le plot tombe au coin arrière droit de la voiture */
    T.plots = {
      entre: function (e2) { e.liste = e2.liste.map(function (p) { return objet('marque', { a: p.a, d: p.d }, { long: 0.4, large: 0.4, haut: 0 }); }); e.i = 0; marque(); g.detail = ''; },
      maj: function (e2, v) {
        var m = e.liste[e.i], c = v.cap * RAD, x = v.x - Math.sin(c) * (AR + 0.35) - (-Math.cos(c)) * (DL - 0.15), z = v.z + Math.cos(c) * (AR + 0.35) + Math.sin(c) * (DL - 0.15);
        e.px = x; e.pz = z; e.py = v.y; g.ecart = Math.sqrt((x - m.x) * (x - m.x) + (z - m.z) * (z - m.z));
        g.detail = (e.i + 1) + ' sur ' + e.liste.length + ' · ' + virgule(g.ecart, 1) + '\u00a0m';
        x = m.q + AR + 0.35 - g.q; g.allure = x < 0.15 ? 0.01 : Math.min(5, Math.max(0.35, 1.3 * Math.sqrt(x)));
        cible.derriere = g.q > m.q + 8;
        return false;
      },
      plot: function (e2, v2) {
        var m = e.liste[e.i], ec = g.ecart; if (!m || ec > 6) return;
        objet('plot', { x: e.px, z: e.pz, y: e.py }, { haut: 0.75 }); m.etat = 1; A.plots++; A.pirePlot = Math.max(A.pirePlot, ec); dis('plot', { ecart: ec }); e.i++;
        if (e.i >= e.liste.length) { g.detail = ''; suivante(v2); } else marque();
      }
    };
    function marque() { var m = e.liste[e.i]; vise('plot', m.x, m.y, m.z, m.q, m.cap, 0.4, 0.4); }
    /* reculer de tant de mètres le long du parcours */
    T.reculer = {
      entre: function (e2) { e.qa = Math.max(3, g.q - e2.m); viseQ('recul', e.qa, 8); g.guide = false; },
      maj: function (e2, v, dt) { g.detail = Math.max(0, Math.round(g.q - e.qa)) + '\u00a0m'; cible.derriere = true; if (g.q < e.qa + 1.5 && Math.abs(v.vitesse) < 0.4) { g.detail = ''; return true; } return false; }
    };

    /* ================================================================ le déroulement */
    function commence(n) {
      g.etape = n; g.guide = true; g.viseur = null; g.question = null; g.cible = null; g.portes = null; g.detail = ''; g.chrono = false; g.allure = 0;
      if (n >= E.length) { finit('gagne'); return; }
      var a = e && e.ami; if (a && !E[n].garde) laisse(a); e = { t0: A.temps, ami: E[n].garde ? a : null };
      g.consigne = E[n].txt || ''; T[E[n].type].entre(E[n]); cible.derriere = false;
      if (E[n].dit && E[n].type !== 'embarquer') radio(E[n].qui, E[n].dit);
      dis('etape', { n: n });
    }
    function suivante(v) { var p = E[g.etape].passage; if (E[g.etape].apres) radio(E[g.etape].qui, E[g.etape].apres); commence(g.etape + 1); if (p && !g.fini && aTemps()) garde(v); }
    function finit(issue, raison) { if (g.fini) return; if (e && e.ami) laisse(e.ami); g.fini = issue; g.raison = raison || (issue === 'gagne' ? M.fin || '' : ''); g.cible = null; g.consigne = ''; dis(issue, { raison: g.raison }); }
    /* un passage : de quoi reprendre ici. Jamais trop tard pour arriver à l’heure : on ne reviendrait que pour manquer le bateau une deuxième fois */
    var tGarde = 0, heure = (M.limites || []).filter(function (a) { return a.type === 'temps'; })[0];
    /* une étoile de temps se perd aussi hors des limites : la jauge du respect s’affiche tant qu’elle est en danger ; il n’y a place que pour deux jauges, elle prend au besoin celle du temps */
    var aVoir = M.montre || [], alerte = false, presse = !M.ferme && aVoir.indexOf('respect') < 0 && (M.objectifs || []).some(function (x) { return [x.test].concat(x.test.liste || []).some(function (t) { return t.type === 'temps' || t.type === 'avance'; }); });
    function aTemps() { return !heure || !P || heure.valeur - A.temps - A.penal > 15 + heure.valeur * (P.long - g.q) / P0.long; }
    function garde(v, muet) {
      var k, c = {}; for (k in A) c[k] = A[k]; if (!muet) tGarde = A.temps;
      der = { mission: M.id, etape: g.etape, q: P === P0 || !P0 ? g.q : P0.proche(v.x, v.z, v.y, S3, {}).q, x: v.x, y: v.y, z: v.z, cap: v.cap, carburant: v.carburant, a: c, phares: g.phares };
      if (!muet) dis('passage', { n: g.etape });
    }
    /* de quoi reprendre à l’endroit même (l’image s’est coupée, on quitte) : là où l’étape se refait sans rien perdre ; ailleurs, le dernier passage. Ne touche pas à la place gardée */
    function emporter(v, tenable) {
      var avant = der, x;
      if (g.fini || !v || !demarre && !(A.temps > 0)) return g.fini ? null : g.passage();
      if (!seRefait() || tenable && !aTemps()) return g.passage();
      garde(v, true); x = g.passage(); der = avant;
      return x;
    }
    function seRefait() { var t = E[g.etape] && E[g.etape].type; return !!P && !Z && !M.ferme && (t === 'rouler' || t === 'arreter' || t === 'embarquer' || t === 'convoi'); }
    /* une reprise relue du téléphone : complète, ou l’on repart du début */
    function lisible(x) { return !!x && typeof x === 'object' && x.mission === M.id && [x.q, x.x, x.y, x.z, x.cap, x.etape].every(function (n) { return typeof n === 'number' && n - n === 0; }) && x.etape >= 0 && x.etape < E.length && !!x.a && typeof x.a === 'object'; }
    function reprendre(v) {
      var k, s, w, lu = der;
      if (!lu) return null;
      for (k in lu.a) if (typeof A[k] === 'number') A[k] = nb(lu.a[k], A[k]); tGarde = A.temps;
      g.fini = null; g.raison = ''; e = null; file = []; vieux = []; g.acteurs.length = 0; g.objets.length = 0; murs.length = 0; lits.length = 0; K = {}; if (P0) P = g.parcours = P0; f1 = f2 = jerk = 0; en = null; g.phares = lu.phares; g.points = Math.round(A.points); monde();
      g.q = lu.q; if (v) { v.effets.freins = 1; if (M.reservoir !== undefined) v.carburant = nb(lu.carburant, v.carburant); }
      /* les cyclistes déjà doublés sont loin derrière ; celui que l’on suivait est devant, il n’est pas retourné à son point de départ */
      for (k = g.evenements.length - 1; k >= 0; k--) if (g.evenements[k].t === 'radio') g.evenements.splice(k, 1);      // ce qui attendait encore d’être dit va l’être, une fois
      k = A.propres + A.sales; g.acteurs.forEach(function (a) { if (a.role !== 'cycliste') return; if (k-- > 0) { a.passe = true; a.actif = false; } else if (a.q < g.q + 25) { a.q = g.q + 25; if (a.q >= a.q1) a.actif = false; } });
      commence(borne(lu.etape | 0, 0, E.length - 1));
      s = convoi(); if (s && !file.length) forme(s);
      demarre = false; e0 = null;
      if (P) while (PR[nPropos] && passe(PR[nPropos], 60)) nPropos++;      // dit avant l’arrêt : on ne revient pas dessus
      if (Z || !P) return { x: lu.x, y: lu.y, z: lu.z, cap: lu.cap, q: -1, vitesse: 0 };
      s = P.lire(borne(lu.q, 2, P.long - 2), S3);
      if (!M.ferme && Math.abs(s.x - lu.x) + Math.abs(s.z - lu.z) > 40 && replanifier({ x: lu.x, y: lu.y, z: lu.z, cap: lu.cap })) return { x: lu.x, y: lu.y, z: lu.z, cap: lu.cap, q: g.q, vitesse: 0 };
      w = P.voie(lu.q, 0).d; K.vers = lu.q;
      return { x: s.x - s.tz * w, y: s.y, z: s.z + s.tx * w, cap: s.cap, q: K.vers, vitesse: 0 };
    }
    /* tout ce qui est posé dans le décor dès le départ */
    function monde() {
      var D = M.decor || {};
      (D.rochers || []).forEach(function (p) { var o2 = objet('rocher', p, { long: nb(p.long, 1.6), large: nb(p.large, 1.4), haut: nb(p.haut, 1.1), cap: 0 }); o2.cap = nb(p.tourne, 20) + (o2.q >= 0 ? (P.lire(o2.q, S3), S3.cap) : 0); boite(o2, 'rocher', 0); });
      (D.pneus || []).forEach(function (p) { var o2 = objet('pneus', p, { long: p.long, large: nb(p.large, 0.6), haut: 0.9 }); boite(o2, 'pneus', 0.5); });
      (D.velos || []).forEach(function (p) { var q = abscisse(P, r, p.a); acteur('cycliste', 'velo', { q: q, vise: nb(p.vitesse, 19) / 3.6, q1: p.jusque === undefined ? P.long : abscisse(P, r, p.jusque), attend: nb(p.attend, 140) }); });
      (D.croise || []).forEach(function (f, k) { acteur('croise', k % 4 === 3 ? 'fourgon' : k % 2 ? 'berline' : 'citadine', { q: 0, rdv: f * (P ? P.long : 0), sens: -1, actif: false, teinte: k, phares: 1 }); });
    }
    function preparer(v) { if (M.reservoir !== undefined) v.carburant = der ? nb(der.carburant, M.reservoir) : M.reservoir;      /* fermer la page ne refait pas le plein */ else if (v.id === 'nacre') v.carburant = Math.min(v.carburant, 0.8);      /* batterie pleine : plus rien à récupérer */
      A.carburant = v.carburant; if (M.effets) for (var k in M.effets) v.effets[k] = M.effets[k]; return v; }

    /* ================================================================ à chaque image */
    function maj(v, trafic, dt) {
      var k, a, q, c;
      if (!(dt > 0)) return g;
      moi = v; flot = trafic;
      if (P) { P.proche(v.x, v.z, v.y, S, K); g.q = S.q; g.d = S.d; g.jauges.limite = P.limite(S.q); }
      if (g.fini) { figurants(v, dt); return g; }                 // plus rien ne compte, mais la route continue de vivre derrière le bilan
      if (P) {
        /* le joueur a pris une autre route : on lui en trace une nouvelle */
        if (!Z && S.dist > Math.max(S.lg, S.ld) + 9 && Math.abs(v.vitesse) > 0.5) { hors += dt; if (hors > 3 && essaiP <= 0) { hors = 0; replanifier(v); } } else hors = 0;
        if (essaiP > 0) essaiP -= dt;
      }
      if (!demarre && Math.abs(v.vitesse) > 0.4) { demarre = true; if (e0 === null) e0 = nb(v.energie, 0) + A.energie; }
      if (demarre || A.temps > 0) A.temps += dt;
      if (demarre) A.chrono += dt;
      evenements(v, trafic);
      if (demarre) mesure(v, dt);
      figurants(v, dt);
      if (g.etape < E.length) { c = E[g.etape]; if (T[c.type].maj(c, v, dt)) suivante(v); }
      if (!g.fini) enChemin();
      if (!g.fini && M.duree > 14 && A.temps - tGarde > 150 && v.vitesse > 4 && seRefait() && aTemps()) garde(v);      // une longue route se garde aussi en chemin : le téléphone peut fermer la page
      /* ce qui met fin à la partie : toujours doux, toujours une phrase */
      if (!g.fini && M.limites) for (k = 0; k < M.limites.length; k++) {
        a = M.limites[k];
        if (a.type === 'fragile' && A.fragile <= a.valeur) finit('perdu', a.txt);
        else if (a.type === 'temps') { g.reste = Math.max(0, a.valeur - A.temps - A.penal); if (g.reste <= 0) finit('perdu', a.txt); }
        else if (a.type === 'panne') { loin = v.carburant <= 0 && Math.abs(v.vitesse) < 0.3 ? loin + dt * (descend() ? 0.06 : 1) : 0; if (loin > 3) finit('perdu', a.txt); } else if (a.type === 'loin' && g.ecart > a.valeur) finit('perdu', a.txt);
      }
      if (g.cible) { q = cible.x - v.x; c = cible.z - v.z; cible.distance = cible.q >= 0 && P && !Z ? Math.max(0, cible.q - g.q) : Math.sqrt(q * q + c * c); }
      g.jauges.temps = (CHRONO ? A.chrono : A.temps) + A.penal; g.jauges.confort = A.confort; g.jauges.fragile = A.fragile; g.jauges.respect = 100 * A.respOk / A.respTot; g.jauges.energie = -A.energie; g.jauges.carburant = v.carburant;
      if (presse && g.jauges.respect < RESPECT_MINI + (alerte ? 7 : 5) !== alerte) { alerte = !alerte; g.montre = !alerte ? aVoir : aVoir.length < 2 ? aVoir.concat('respect') : aVoir.map(function (x) { return x === 'temps' ? 'respect' : x; }); }
      return g;
    }
    function descend() { var y; if (!P || Z) return false; P.lire(g.q, S3); y = S3.y; P.lire(Math.min(P.long, g.q + 12), S3); return y - S3.y > 0.16; }      // assez pour repartir moteur coupé : à sec, on n’a pas perdu tant que la route descend, fût-ce derrière un feu
    function casse(v, n) { A.fragile = Math.max(0, A.fragile - n * (v.aides && v.aides.assiste ? 0.6 : 1)); }      // ce que perd le chargement ; en « Assistée », il est mieux calé
    function evenements(v, trafic) {
      var k, x, L = v.evenements;
      for (k = 0; k < L.length; k++) {
        x = L[k];
        if (x.t === 'choc') { if (x.force >= 1) { A.chocs++; A.confort = Math.max(0, A.confort - Math.min(20, 3 + x.force * 2)); casse(v, Math.min(35, 4 + x.force * 4)); } else A.frotte++; if (x.type === 'voiture') A.touche = 1; } else if (x.t === 'bordure') { A.confort = Math.max(0, A.confort - 1.5); casse(v, 2 * nb((M.fragile || {}).gain, 14) / 14); } else if (x.t === 'renverse') { A.confort = Math.max(0, A.confort - 3); casse(v, 4); } else if (x.t === 'replace') { K = { vers: g.q }; f1 = f2 = jerk = 0; if (demarre) { A.replaces++; if (x.cause !== 'reprise') { A.penal += 5; dis('penalite', { s: 5 }); } } }
      }
      L = trafic && trafic.evenements;
      if (L) for (k = 0; k < L.length; k++) { x = L[k]; if (x.t === 'depasse' && x.propre) { A.propres++; dis('propre'); } else if (x.t === 'depasse' || x.t === 'gene') A.sales++; else if (x.t === 'accrochage') A.touche = 1; }
    }
    function mesure(v, dt) {
      var V = v.vitesse, m, h, j, w, ok, f = 1 - Math.exp(-dt / 0.18), F = M.fragile;
      A.dist += Math.abs(V) * dt; A.vmax = Math.max(A.vmax, Math.abs(V)); if (e0 !== null) A.energie = nb(v.energie, 0) - e0; A.carburant = v.carburant;
      /* confort : rien ne se renverse sous 0,32 g, ni sous 1,5 g par seconde de variation (un départ d’omnibus) */
      m = f1; h = f2; f1 += (nb(v.alat, 0) - f1) * f; f2 += (nb(v.along, 0) - f2) * f;
      j = Math.sqrt((f1 - m) * (f1 - m) + (f2 - h) * (f2 - h)) / dt; jerk += (j - jerk) * f;
      h = Math.sqrt(f1 * f1 + f2 * f2);
      A.confort = Math.max(0, A.confort - (Math.max(0, h - 0.32) * 13 + Math.max(0, jerk - 1.5) * 3) * dt);
      if (F) {
        casse(v, (Math.max(0, h - 0.32) * nb(F.gain, 14) + Math.max(0, jerk - 1.5) * 4) * dt);
        if (F.fond) A.fragile = Math.max(0, A.fragile - F.fond * dt * (v.route && v.route.tunnel || v.ombre ? 0.15 : 1));
      }
      /* respect : la vitesse permise à 5 km/h près, et sa voie. Le temps de doubler un cycliste ne compte pas */
      if (P && !Z && Math.abs(V) > 0.8 && !M.ferme) {
        w = P.voie(S.q, 0); ok = Math.abs(V) <= g.jauges.limite + 1.4; j = Math.abs(S.d - w.d) <= Math.max(1.0, w.largeur / 2 + 0.1);
        if (j || !depasse()) { A.respTot += dt; if (ok && j) A.respOk += dt; }
        if (ok !== joue) { joue = ok; if (!ok) dis('limite'); }
      }
    }
    /* le feu était rouge (la circulation le dit au jeu, qui le dit ici) */
    g.grille = function () { if (!g.fini && !M.ferme) A.respTot += FEU; };
    function depasse() { var k, a; for (k = 0; k < g.acteurs.length; k++) { a = g.acteurs[k]; if (a.actif && a.role === 'cycliste' && Math.abs(a.q - g.q) < 28) return true; } return false; }
    /* cyclistes et croisements : ils vivent toute la mission, quelle que soit l’étape */
    function figurants(v, dt) {
      var k, a, gap, but, ec, joue2 = !g.fini;
      avancent(v, dt);
      for (k = 0; k < g.acteurs.length; k++) {
        a = g.acteurs[k];
        if (a.libre && a.actif) {
          if (a.q - a.long / 2 - g.q - AV > 2) range(a, P.voie(a.q, 0).d, dt);
          roule(a, auBout(a.q, Math.min(P.conseil(a.q, 0.95, 0.36), 22)), dt);
        } else if (a.role === 'cycliste' && a.actif) {
          gap = a.q - g.q; but = gap < a.attend && a.q < a.q1 ? a.vise : 0;      // au bout de sa route il s’arrête au bord, et ne s’efface qu’une fois loin
          if (gap < 0 && Math.abs(g.d - a.dv) < DL + 0.5) but = Math.min(but, Math.sqrt(3 * Math.max(0, -gap - AR - a.long / 2 - 1)));      // une voiture arrêtée devant lui
          P.lire(a.q, S3); ec = S3.ld - 0.45; if (gap < 12 && gap > -4 && Math.abs(g.d - a.dv) < 1.6) ec += 0.35;             // il se serre, toujours
          a.dv += (ec - a.dv) * Math.min(1, dt * 1.5); if (a.v === 0 && a.dv === 0) a.dv = ec;
          roule(a, Math.min(but, P.conseil(a.q, 0.8, 0.3)), dt, 2);
          if (!a.passe && Math.abs(gap) < a.long / 2 + 1.5) a.ecart = a.ecart ? Math.min(a.ecart, Math.abs(a.dv - g.d) - a.large / 2 - DL) : Math.abs(a.dv - g.d) - a.large / 2 - DL;
          if (joue2 && !a.passe && gap < -AR - 2.5) { a.passe = true; if (a.ecart >= 0.95) { A.propres++; dis('propre', { ecart: a.ecart }); } else { A.sales++; dis('serre', { ecart: a.ecart }); } }
          if (gap < (a.q < a.q1 ? -260 : -120)) a.actif = false;
        } else if (a.role === 'croise' && !a.passe) {
          if (!a.actif) { if (g.q > a.rdv - 170 && g.q < a.rdv) {
            for (ec = 0; ec <= 340; ec += 34) { P.lire(Math.min(P.long, g.q + ec), S3); gap = r.troncon(S3.t); if (!(S3.sens < 0 ? gap.vd : gap.vi)) break; }
            if (ec <= 340) { a.rdv += 60; continue; }                                             // personne n’arrive d’en face dans une rue à sens unique
            a.actif = true; a.q = Math.min(P.long - 1, g.q + 340); a.v = 13; P.lire(a.q, S2); a.dv = -Math.max(1.3, S2.lg / 2); a.phares = 2; roule(a, a.v, 0); } continue; }
          P.lire(a.q, S3); a.dv += (-Math.max(1.3, S3.lg / 2) - a.dv) * Math.min(1, dt * 1.5); roule(a, Math.min(14.5, P.conseil(a.q, 0.9, 0.3)), dt);
          gap = a.q - g.q; a.phares = gap < 190 ? 1 : 2;
          if (gap < 140 && gap > 2) { if (g.phares === 2 && visible(a, v)) { a.compte += dt; if (a.compte > 0.9 && a.compte < 50) { a.compte = 99; if (joue2) { A.eblouis++; dis('ebloui'); } } } }
          if (gap < -120 || !a.actif) { a.passe = true; a.actif = false; }
        }
      }
      if (M.nuit && demarre && joue2) { ec = 1e9; for (k = 0; k < g.acteurs.length; k++) { a = g.acteurs[k]; if (a.actif && a.role === 'croise' && a.q > g.q - 3) ec = Math.min(ec, a.q - g.q); } if (ec > 260) { A.feuxTot += dt; if (g.phares === 2) A.feuxOk += dt; } }
    }
    /* en face, et dans le faisceau : moins de 14° de l’axe de la voiture */
    function visible(a, v) { return Math.abs(angle(Math.atan2(a.x - v.x, -(a.z - v.z)) * DEG - v.cap)) < 14; }

    /* une nouvelle route depuis l’endroit où l’on est, par tout ce qui reste à faire */
    function replanifier(v) {
      var T2 = M.trajet, s, N, i2, pts, q, reste = [], a, suit, qa;
      essaiP = 6;
      if (!P || M.ferme) return false;
      s = r.proche(v.x, v.z, v.y, r.nouveau(), null); if (!s || s.dist > 25) return false;
      pts = [{ t: s.t, u: s.u, sens: Math.cos((s.cap - v.cap) * RAD) > 0 ? 1 : -1 }];
      if (e && e.liste && E[g.etape].type === 'livrer') { reste = e.liste.filter(function (l) { return !l.fait; }).sort(function (a, b) { return a.q - b.q; }); for (i2 = 0; i2 < reste.length; i2++) pts.push({ x: reste[i2].x, y: reste[i2].y, z: reste[i2].z }); } else if (T2.par) {
        for (i2 = 1; i2 < T2.par.length; i2++) { q = abscisse(P, r, T2.par[i2]); if (!(q < g.q + 5)) pts.push(T2.par[i2]); }
      }
      if (cible.q >= 0 && pts.length === 1) { P.lire(cible.q, S3); pts.push({ x: S3.x, y: S3.y, z: S3.z }); }
      if (pts.length === 1) { P.lire(P.long, S3); pts.push({ x: S3.x, y: S3.y, z: S3.z }); }
      /* le convoi, lui, n’a pas encore tourné : la nouvelle route part de sa dernière voiture et passe par le joueur ; au pire, il se reforme derrière lui */
      N = null; a = file[file.length - 1];
      if (a && a.actif) {
        s = r.proche(a.x, a.z, a.y, s, null); N = s && enchaine(r, [{ t: s.t, u: s.u, sens: Math.cos((s.cap - a.cap) * RAD) > 0 ? 1 : -1 }].concat(pts), { classes: 'ABC', apres: 40 });
        if (N) { N.proche(v.x, v.z, v.y, S3, { vers: g.q - a.q }); if (S3.dist > 12 || S3.q > 2 * (g.q - a.q) + 120 || Math.cos((S3.cap - v.cap) * RAD) < 0.3) N = null; }
      }
      suit = !!N; if (!N) N = enchaine(r, pts, { classes: 'ABC', apres: 40 });
      if (!N) return false;
      qa = g.q; P = g.parcours = N; P.doux = DOUX; K = { vers: suit ? S3.q : 0 }; melee = 0; P.proche(v.x, v.z, v.y, S, K); g.q = S.q; g.d = S.d; A.replanifie = (A.replanifie || 0) + 1;
      if (!suit && (a = convoi())) forme(a);
      /* chacun garde sa place, à sa nouvelle abscisse ; celui qui n’est plus sur la route s’efface, sauf le cycliste qu’il reste à doubler : on le trouvera plus loin */
      for (i2 = 0; i2 < g.acteurs.length; i2++) {
        a = g.acteurs[i2]; if (!a.actif || !suit && a.role === 'convoi') continue;
        q = a.q; P.proche(a.x, a.z, a.y, S3, { vers: Math.max(0, g.q + q - qa) });
        if (S3.dist < 8) { a.q = S3.q; a.dv = a.dvA = S3.d; } else if (a.role === 'cycliste' && !a.passe) a.q = g.q + Math.max(180, a.q - qa); else a.actif = false;
        if (a.q1) a.q1 += a.q - q;
      }
      /* les repères de l’étape en cours changent de place */
      if (e) { if (e.liste && E[g.etape].type === 'livrer') { e.liste.forEach(function (l) { var s4 = P.proche(l.x, l.z, l.y, S3, {}); l.q = s4.dist < 20 ? s4.q : -1e5; }); prochain(); } else if (e.qa !== undefined) { cible.derriere = false; i2 = g.etape; T[E[i2].type].entre(E[i2]); } }
      dis('replanifie');
      return true;
    }

    function agir(quoi, val) {
      var c = E[g.etape];
      if (g.fini || !c) return g;
      if (quoi === 'phares') g.phares = borne(val | 0, 0, 2);
      else if (quoi === 'photo' && T[c.type].photo) T[c.type].photo(c, val);
      else if (quoi === 'plot' && T[c.type].plot) T[c.type].plot(c, moi);
      else if (quoi === 'reponse' && T[c.type].reponse) T[c.type].reponse(c, val);
      else if (quoi === 'partir' && c.type === 'attendre') e.reste = 0;
      return g;
    }

    /* ================================================================ le bilan */
    /* les pour cent du bilan sont ceux de la jauge, au même arrondi, et ce sont eux qui font l’étoile : qui a lu 90 % jusqu’au bout n’en découvre pas 89 */
    function pourCent(x, seuil) { x = Math.round(x); return { ok: x >= seuil, v: x + '\u00a0%' }; }
    /* sur route ouverte, un temps tenu ne vaut son étoile qu’en respectant à peu près les limites : quand ce sont elles qui l’ôtent, le bilan le dit */
    function poli(ok, v, R) { var trop = !M.ferme && Math.round(R) < RESPECT_MINI; return { ok: ok && !trop, v: v + (ok && trop ? ', limites ' + Math.round(R) + '\u00a0%' : '') }; }
    function mesureDe(t) {
      var moy = A.photos ? A.noteTotale / A.photos : 0, R = 100 * A.respOk / A.respTot;
      switch (t.type) {
        case 'fini': return { ok: g.fini === 'gagne', v: g.fini === 'gagne' ? 'Oui' : 'Pas encore' };
        case 'temps': return poli(A.temps + A.penal <= t.valeur, duree(A.temps + A.penal), R);
        case 'chrono': return { ok: A.chrono + A.penal <= t.valeur, v: duree(A.chrono + A.penal) };
        case 'avance': return poli(t.limite - A.temps - A.penal >= t.valeur, duree(Math.max(0, t.limite - A.temps - A.penal)) + ' d’avance', R);
        case 'intact': return pourCent(A.fragile, t.valeur);
        case 'confort': return pourCent(A.confort, t.valeur);
        case 'soin': return { ok: A.chocs === 0, v: A.chocs ? A.chocs + (A.chocs > 1 ? '\u00a0chocs' : '\u00a0choc') : 'Aucun choc' };
        case 'respect': return pourCent(R, t.valeur);
        case 'precision': return { ok: A.precision >= 0 && A.precision <= t.valeur, v: A.precision < 0 ? '—' : virgule(comble(A.precision, 1), 1) + '\u00a0m' };
        case 'manoeuvres': return { ok: A.pireManoeuvres > 0 && A.pireManoeuvres <= t.valeur, v: A.pireManoeuvres + '\u00a0manœuvre' + (A.pireManoeuvres > 1 ? 's' : '') };
        case 'conso': return { ok: A.carburant * nb(M.litres, 35) >= t.valeur, v: virgule(plein(A.carburant * nb(M.litres, 35), 2), 2) + '\u00a0L' };
        case 'energie': return { ok: -A.energie >= t.valeur, v: virgule(plein(-A.energie, 2), 2) + '\u00a0kWh' };
        case 'photos': return { ok: moy >= t.valeur, v: virgule(plein(moy, 1), 1) + '\u00a0/\u00a05' };
        case 'regularite': return { ok: A.controles > 0 && A.reguler <= t.valeur, v: Math.ceil(A.reguler - 1e-6) + '\u00a0s d’écart' };
        case 'derive': return { ok: A.points >= t.valeur, v: String(Math.floor(A.points)).replace(/\B(?=(\d{3})+$)/g, '\u202f') + '\u00a0points' };
        case 'huit': return { ok: A.huit > 0, v: A.huit ? 'Réussi' : 'Pas encore' };
        case 'ecart': return { ok: A.bonTot > 0 && 100 * A.bon / A.bonTot >= t.valeur, v: Math.floor(100 * A.bon / Math.max(1, A.bonTot)) + '\u00a0%' };
        case 'jamais': return { ok: !A.touche && !A.perdu, v: A.touche ? 'Touché' : A.perdu ? 'Perdu de vue' : 'Jamais' };
        case 'propres': return { ok: A.propres >= t.valeur && A.sales === 0, v: A.sales ? 'Trop près' : A.propres ? A.propres + '\u00a0propre' + (A.propres > 1 ? 's' : '') : 'Aucun' };
        case 'portes': return { ok: A.portes >= t.valeur, v: String(A.portes) };
        case 'cones': return { ok: A.cones <= t.valeur && A.ratees === 0, v: A.cones ? A.cones + '\u00a0couché' + (A.cones > 1 ? 's' : '') : A.ratees ? A.ratees + '\u00a0porte' + (A.ratees > 1 ? 's manquées' : ' manquée') : 'Aucun couché' };
        case 'vitesse': return { ok: A.vmax * 3.6 <= t.valeur + 0.5, v: Math.round(A.vmax * 3.6) + '\u00a0km/h au plus' };
        case 'gravier': return { ok: A.gravier <= t.valeur, v: A.gravier > 90 ? 'À côté' : virgule(comble(A.gravier, 1), 1) + '\u00a0m du centre' };
        case 'eblouis': return { ok: A.eblouis === 0 && A.feuxOk >= A.feuxTot * 0.5, v: A.eblouis ? A.eblouis + '\u00a0ébloui' + (A.eblouis > 1 ? 's' : '') : A.feuxOk >= A.feuxTot * 0.5 ? 'Personne' : 'Phares trop rares' };
        case 'reponses': return { ok: A.reponses >= t.valeur, v: A.reponses + ' sur 3' };
        case 'vus': return { ok: A.vus >= t.valeur, v: String(A.vus) };
        case 'porte': return { ok: A.ecartPorte <= t.valeur, v: virgule(comble(A.ecartPorte, 1), 1) + '\u00a0m au plus' };
        case 'plots': return { ok: A.plots > 0 && A.pirePlot <= t.valeur, v: Math.ceil(A.pirePlot * 100 - 1e-6) + '\u00a0cm au plus' };
        case 'tous': return { ok: t.liste.every(function (x) { return mesureDe(x).ok; }), v: t.liste.map(function (x) { return mesureDe(x).v; }).join(', ') };
      }
      return { ok: false, v: '—' };
    }
    function bilan() {
      var gagne = g.fini === 'gagne', et = [false, false, false], d = [], k, m, s, q, R = 100 * A.respOk / A.respTot;
      for (k = 0; k < 3; k++) { m = mesureDe(M.objectifs[k].test); et[k] = gagne && m.ok; d.push({ txt: M.objectifs[k].txt, valeur: m.v, ok: et[k] }); }
      /* le reste, pour le plaisir de savoir */
      s = {}; for (k = 0; k < 3; k++) { s[M.objectifs[k].test.type] = M.objectifs[k].test.valeur || 1; (M.objectifs[k].test.liste || []).forEach(function (x) { s[x.type] = 1; }); }
      if (!s.temps && !s.chrono && !s.avance) d.push({ txt: 'Temps', valeur: duree(A.temps + A.penal), ok: null });
      if (!s.soin) d.push({ txt: 'Carrosserie', valeur: A.chocs ? A.chocs + (A.chocs > 1 ? '\u00a0chocs' : '\u00a0choc') : 'Intacte', ok: null });
      if (!s.respect && !M.ferme && !Z) d.push({ txt: 'Respect de la route', valeur: pourCent(R).v, ok: null });
      if (A.penal) d.push({ txt: 'Pénalités', valeur: '+\u00a0' + Math.round(A.penal) + '\u00a0s', ok: null });
      /* mille points par étoile, et le soin pour départager : jamais la vitesse sur route ouverte */
      q = A.confort * 3 + (M.ferme ? 100 : R) * 3 + Math.max(0, 100 - A.chocs * 15) * 2;
      m = seuil(M);
      /* route fermée : au-delà des étoiles, chaque seconde ou chaque point de glisse départage encore les joueurs de « Chacun son tour » */
      if (s.derive) q += 199 * borne(A.points / (4 * s.derive), 0, 1); else if (m && M.ferme) q += 199 * borne(1.6 - (A.chrono + A.penal) / m, 0, 1); else q += 1.99 * Math.min(100, A.bonTot ? 100 * A.bon / A.bonTot : A.photos ? A.noteTotale / A.photos * 20 : M.fragile ? A.fragile : 100);
      s = (et[0] ? 1000 : 0) + (et[1] ? 1000 : 0) + (et[2] ? 1000 : 0) + Math.round(borne(q, 0, 999)) * (gagne ? 1 : 0.3);
      return { issue: g.fini || 'encours', etoiles: et, score: Math.round(s), temps: plein((CHRONO ? A.chrono : A.temps) + A.penal, 1), chrono: Math.round((A.chrono + A.penal) * 10) / 10, realiste: !!o.realiste, km: Math.round(A.dist / 10) / 100, details: d, raison: g.raison };
    }

    /* ---------- départ */
    (function () {
      var D = M.depart || {}, s, w;
      monde();
      if (Z && D.u !== undefined) { s = lieuDe(D, {}); g.depart = { x: s.x, y: s.y, z: s.z, cap: (s.cap + 360) % 360, q: -1, vitesse: 0 }; } else {
        w = Math.max(AR + 0.5, nb(D.q, 6), E[0].type === 'convoi' ? 5 + 8 * E[0].nombre : 0); P.lire(w, S3); s = P.voie(w, 0).d; g.q = w; g.d = s;
        g.depart = { x: S3.x - S3.tz * s, y: S3.y, z: S3.z + S3.tx * s, cap: S3.cap, q: S3.q, vitesse: nb(D.vitesse, 0) / 3.6 };
      }
      if (P) P.proche(g.depart.x, g.depart.z, g.depart.y, S, K);
      if (lisible(o.reprise)) { der = JSON.parse(JSON.stringify(o.reprise)); s = reprendre(null); if (s) g.depart = s; } else commence(0);
      g.evenements.length = 0;
      s = E[g.etape]; if (s && s.dit && s.type !== 'embarquer') radio(s.qui, s.dit);      // le mot de l’étape où l’on est ; le client, lui, parle une fois monté
    })();
    return g;
  }
  function seuil(M) { var k, t; for (k = 1; k < 3; k++) { t = M.objectifs[k].test; if (t.type === 'chrono' || t.type === 'temps') return t.valeur; } return 0; }

  /* ================================================================== le défi du jour
   * Une date, une mission : la même pour toute la famille, sans réseau. Un modèle × un coin de la côte (1,5 à 4 km) × une voiture × un ciel.
   * Les temps du conducteur automatique sont relevés d’avance (tests/outils/defis.js) : les seuils en sortent par la formule de seuils(). */

  /* coin, itinéraire, début et fin (dans le sens où l’on roule), sens, nom, belvédères du côté où l’on roule */
  var COINS = [
    ['cap', 'basse', 700, 2850, 1, 'Le cap de Nice', ['bv-falaises', 'bv-cap-nice', 'bv-gaton']],
    ['rade', 'basse', 2950, 5500, 1, 'La rade de Villefranche', ['bv-madame', 'bv-darse']],
    ['mer', 'basse', 8400, 11300, 1, 'Èze, au ras de l’eau', ['bv-cap-roux', 'bv-calanca']],
    ['estel', 'basse', 11200, 13950, 1, 'Le cap Estel', ['bv-estel', 'bv-pissarelles']],
    ['beaulieu', 'moyenne', 3700, 7100, 1, 'Le balcon de Beaulieu', []],
    ['fourche', 'moyenne', 7200, 10050, 1, 'L’arrivée sur Èze', []],
    ['duc', 'moyenne', 10350, 13600, 1, 'Sous les falaises d’Èze', []],
    ['fleuri', 'moyenne', 13700, 16450, 1, 'Le balcon de Monaco', []],
    ['justice', 'grande', 5700, 8900, 1, 'Les crêtes de la Justice', ['bv-leuze', 'bv-justice', 'bv-fourche']],
    ['col', 'grande', 8950, 12250, 1, 'Le col d’Èze', []],
    ['forna', 'grande', 12000, 15300, 1, 'La route de La Turbie', ['bv-simboula', 'bv-forna']],
    ['epingles', 'd53', 3600, 7300, -1, 'Les épingles de La Turbie', []],
    ['tete', 'm37', 300, 4000, 1, 'La Tête de Chien', []],
    ['phare', 'ferrat', 2500, 5600, 1, 'Le phare du cap Ferrat', []]
  ];
  var AUTOS = ['pitchoun', 'bastidon', 'farandole', 'nacre', 'girelle'];
  /* secondes : route fermée × les cinq voitures, route ouverte en Pitchoun ; puis les kWh de la Nacre [rendus en normal, rendus en roulant fin] */
  var RELEVES = {
    cap: [96, 97, 99, 84, 83, 156, [-0.51, -0.37]],
    mer: [143, 127, 130, 112, 114, 212, [-0.54, -0.38]],
    beaulieu: [167, 167, 173, 148, 145, 268, [-1.22, -1.04]],
    duc: [168, 167, 196, 154, 152, 279, [-0.17, 0.28]],
    justice: [184, 183, 190, 156, 152, 279, [-1.6, -1.31]],
    forna: [154, 142, 165, 129, 127, 237, [-0.35, -0.11]],
    tete: [176, 176, 188, 162, 158, 321, [0.73, 0.79]],
    rade: [125, 125, 129, 111, 109, 205, [-0.42, -0.33]],
    estel: [147, 133, 139, 117, 115, 211, [-0.9, -0.72]],
    fourche: [144, 144, 158, 125, 139, 224, [-1.07, -0.83]],
    fleuri: [146, 132, 137, 120, 116, 219, [-0.19, 0.01]],
    col: [171, 173, 180, 155, 152, 279, [-0.81, -0.5]],
    epingles: [250, 252, 259, 217, 213, 381, [-1.88, -1.72]],
    phare: [192, 184, 209, 180, 177, 338, [-0.72, -0.68]]
  };
  var CIELS = [
    [ciel('Grand beau', 0.1, 2000, 45000, 120, 2, 0, 0.1), [8, 10.5, 15, 17.5]], [ciel('Beau temps', 0.3, 1700, 35000, 170, 3, 0, 0.15), [9, 11, 14.5, 16]],
    [ciel('Lumière du soir', 0.3, 1800, 38000, 220, 2, 0, 0.1), [18, 18.5]], [ciel('Brume du matin', 0.4, 900, 8000, 20, 1, 0, 0.1), [7, 7.5]],
    [ciel('Ciel de traîne', 0.55, 1300, 40000, 310, 5, 0, 0.3), [10, 15.5]], [ciel('Petite pluie', 0.8, 900, 9000, 100, 3, 0.35, 0.3), [9.5, 16]]
  ];
  function ciel(nom, nuages, base, visibilite, de, force, pluie, houle) { return { nom: nom, nuages: nuages, base: base, visibilite: visibilite, vent: { de: de, force: force, rafales: 0 }, pluie: pluie, houle: houle }; }
  var MODELES = ['livraison', 'chrono', 'regularite', 'creneau', 'photo', 'eco'];
  var COLIS = [['une pièce montée', 'Trois étages de choux, et des ralentisseurs quelque part.'], ['douze orchidées', 'Elles n’aiment ni les secousses, ni les courants d’air.'], ['un aquarium', 'Le poisson s’appelle Gérard. Il a mal au cœur dans les virages.'],
    ['un service en porcelaine', 'Celui de la grand-mère. Elle a compté les tasses.'], ['une maquette de paquebot', 'Neuf mois de travail, deux mille allumettes.'], ['quarante-huit verres à pied', 'On entendra tout. Vous aussi.']];

  /* un tirage qui ne dépend que de la date : la même suite sur tous les téléphones */
  function melange(n, graine) {
    var l = [], i, j, x, h = (graine * 2654435761 + 974711) >>> 0;
    for (i = 0; i < n; i++) l.push(i);
    for (i = n - 1; i > 0; i--) { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; j = h % (i + 1); x = l[i]; l[i] = l[j]; l[j] = x; }
    return l;
  }
  /* des paquets battus l’un après l’autre : tout passe avant que rien ne revienne, et jamais deux fois de suite */
  function tire(n, jour, sel) {
    var b = Math.floor(jour / n), k = jour - b * n, l = melange(n, b * 7 + sel), av;
    if (n > 1) { av = melange(n, (b - 1) * 7 + sel); if (n > 2 && av[0] === av[n - 1]) av.reverse(); if (l[0] === dernierDe(n, b - 1, sel)) { l[0] = l[1]; l[1] = dernierDe(n, b - 1, sel); } }
    return l[k];
  }
  function dernierDe(n, b, sel) {                                             // le dernier d’un paquet : l’échange du début ne le touche que s’ils ne sont que deux
    return melange(n, b * 7 + sel)[n - 1];
  }
  function numeroDe(date) { var m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(date || ''); return m ? Math.round(Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5) : 0; }

  /* la petite route du phare, tout en bordures, secoue trop pour un colis ; au balcon de Monaco, les limites changent trop pour une moyenne */
  function convient(mo, C) {
    if (mo === 'photo') return C[6].length > 1;
    return !((mo === 'livraison' || mo === 'regularite') && C[0] === 'phare' || mo === 'regularite' && C[0] === 'fleuri');
  }
  function duJour(date) {
    var n = numeroDe(date), mo = MODELES[tire(MODELES.length, n, 1)], au = AUTOS[tire(AUTOS.length, n, 2)], ic = tire(COINS.length, n, 3), c0 = tire(CIELS.length, n, 4);
    while (!convient(mo, COINS[ic])) ic = (ic + 5) % COINS.length;
    if (mo === 'eco') au = 'nacre';
    if ((mo === 'chrono' || mo === 'photo') && c0 === 5) c0 = n % 5;
    return compose(date, n, mo, ic, au, c0);
  }
  /* la mission elle-même ; à part, pour que les essais puissent jouer toutes les combinaisons */
  function compose(date, n, mo, ic, au, c0) {
    var C = COINS[ic], R = RELEVES[C[0]], L = C[3] - C[2], S1 = CIELS[c0], M, t, i, m, fini = { txt: 'Mission accomplie', test: { type: 'fini' } };
    M = { id: 'jour-' + date, n: 0, quotidien: true, date: date, modele: mo, chapitre: '', voiture: au, lieu: C[5], niveau: 2, heure: S1[1][n % S1[1].length], meteo: S1[0], ferme: false, trafic: 0.15, qui: 'Marcel',
      trajet: { it: C[1], de: { q: C[2] }, a: { q: C[3] }, sens: C[4], apres: 60 } };
    M.coin = C[0];
    if (S1[0].pluie) M.mouille = 0.5;
    if (mo === 'livraison') {
      i = COLIS[tire(COLIS.length, n, 5)];
      M.nom = 'Fragile, s’il vous plaît'; M.brief = 'Dans le coffre\u00a0: ' + i[0] + '. ' + i[1]; M.fin = 'Livré entier. On vous a proposé un café et un pourboire.'; M.fragile = { objet: 'colis' };
      M.etapes = [{ type: 'rouler', a: { f: 0.5 }, txt: 'Freinez avant le virage, jamais dedans.', passage: true }, { type: 'arreter', a: { fin: 62 }, long: 30, txt: 'Arrêtez-vous tout doucement\u00a0: on vous attend.' }];
      t = C[0] === 'epingles' ? [50, 78] : [60, 85];
      M.objectifs = [fini, { txt: 'Colis intact à ' + t[0] + '\u00a0%', test: { type: 'intact', valeur: t[0] } }, { txt: 'Colis intact à ' + t[1] + '\u00a0%', test: { type: 'intact', valeur: t[1] } }]; M.montre = ['fragile'];
    } else if (mo === 'chrono') {
      t = seuils(R ? R[AUTOS.indexOf(au)] : L / 12); M.ferme = true; M.trafic = 0;
      M.nom = 'La route est à vous'; M.brief = 'Les commissaires ont fermé la route. Un départ, une arrivée, et personne en face.'; M.fin = 'Le chronomètre est arrêté. La route rouvre, les cigales aussi.'; M.qui = 'La commissaire';
      M.etapes = [{ type: 'attendre', s: 3, compte: true, txt: 'Au signal…' }, { type: 'chrono', a: { fin: 62 }, controles: [{ f: 0.5 }], txt: 'Jusqu’au bout, d’un seul souffle.' }];
      M.objectifs = [fini, { txt: 'Moins de ' + duree(t.bien), test: { type: 'chrono', valeur: t.bien } }, { txt: 'Moins de ' + duree(t.or), test: { type: 'chrono', valeur: t.or } }]; M.montre = ['temps'];
    } else if (mo === 'regularite') {
      m = Math.max(18, Math.floor(0.86 * 3.6 * L / (R ? R[5] : L / 9)));
      M.nom = 'Le métronome'; M.brief = m + '\u00a0km/h de moyenne, ni plus, ni moins. Quatre contrôles.'; M.fin = 'Réglé comme une horloge. L’horloger réclame votre recette.'; M.qui = 'Le chronométreur';
      M.etapes = [{ type: 'attendre', s: 3, compte: true, txt: 'Au signal…' }, { type: 'chrono', a: { fin: 62 }, moyenne: m, controles: [{ f: 0.25 }, { f: 0.5 }, { f: 0.75 }], txt: 'Gardez ' + m + '\u00a0km/h de moyenne.' }];
      M.objectifs = [fini, { txt: 'Moins de 20\u00a0s d’écart cumulé', test: { type: 'regularite', valeur: 20 } }, { txt: 'Moins de 12\u00a0s d’écart cumulé', test: { type: 'regularite', valeur: 12 } }]; M.montre = ['ecart'];
    } else if (mo === 'photo') {
      M.nom = 'Deux cartes postales'; M.brief = 'Suzanne veut deux belles vues, prises de deux belvédères. Garez-vous, visez, respirez.'; M.fin = 'Elles sont déjà sur le réfrigérateur.'; M.qui = 'Suzanne';
      M.etapes = C[6].slice(0, 2).map(function (id, k) { return { type: 'photo', a: id, tol: 9, sujet: 'la vue', txt: (k ? 'Deuxième' : 'Première') + ' vue\u00a0: arrêtez-vous au belvédère.', passage: true }; });
      M.etapes.push({ type: 'arreter', a: { fin: 62 }, long: 30, txt: 'Arrêtez-vous\u00a0: Suzanne regarde les photos.' });
      M.objectifs = [fini, { txt: 'Note moyenne d’au moins 3,5 sur 5', test: { type: 'photos', valeur: 3.5 } }, { txt: 'Au moins 4 sur 5, sans un choc', test: { type: 'tous', liste: [{ type: 'photos', valeur: 4 }, { type: 'soin' }] } }]; M.montre = [];
    } else if (mo === 'eco') {
      t = R ? R[6] : [-L / 6000, -L / 7000]; i = Math.floor((t[0] - Math.abs(t[0]) * 0.15 - 0.03) * 100) / 100; m = Math.floor((t[0] + (t[1] - t[0]) * 0.4) * 100 - 1) / 100;
      M.nom = 'Plume au plancher'; M.brief = 'Même route, moins d’énergie\u00a0: levez le pied tôt, laissez la voiture finir.'; M.fin = 'L’ingénieure a relu le compteur deux fois. Puis elle a souri.'; M.qui = 'L’ingénieure';
      M.etapes = [{ type: 'rouler', a: { f: 0.5 }, txt: 'Du souffle, pas des à-coups.', passage: true }, { type: 'arreter', a: { fin: 62 }, long: 30, txt: 'Arrêtez-vous\u00a0: on relève le compteur.' }];
      M.objectifs = [fini, { txt: kwh(i), test: { type: 'energie', valeur: i } }, { txt: kwh(m), test: { type: 'energie', valeur: m } }]; M.montre = ['energie'];
    } else {
      t = GABARITS[au][0]; m = t + 2.2;
      M.nom = 'Un créneau, un seul'; M.lieu = 'Port de Saint-Jean'; M.brief = virgule(m, 2) + '\u00a0m de place, ' + virgule(t, 2) + '\u00a0m de voiture. La terrasse regarde déjà.'; M.fin = 'La terrasse a hoché la tête. C’est beaucoup, pour une terrasse.'; M.trafic = 0; M.qui = 'Le garçon de café';
      delete M.trajet; delete M.coin; M.zone = { x: 10656.5, y: 1.1, z: -4143, cap: 150, long: 40, large: 34, type: 'chaussee', adherence: 1 }; M.depart = { u: 14, w: -7.6, cap: 180 };
      M.etapes = [{ type: 'garer', txt: 'Dépassez la place, puis reculez dedans.', place: { u: 1, w: -10.5, cap: 180, long: m, large: 2.35, forme: 'creneau' },
        voisines: [{ u: 1 + m / 2 + 2, w: -10.5, cap: 180, genre: 'citadine', teinte: n % 5 }, { u: 1 - m / 2 - 2, w: -10.5, cap: 180, genre: 'citadine', teinte: (n + 2) % 5 }] }];
      M.objectifs = [fini, { txt: 'Quatre manœuvres au plus', test: { type: 'manoeuvres', valeur: 4 } }, { txt: (au === 'nacre' ? 'Trois' : 'Deux') + ' manœuvres, sans rien toucher', test: { type: 'tous', liste: [{ type: 'manoeuvres', valeur: au === 'nacre' ? 3 : 2 }, { type: 'soin' }] } }]; M.montre = [];
    }
    M.duree = M.trajet ? Math.max(2, Math.round((R ? R[5] : L / 9) / 60 + (mo === 'photo' ? 1.5 : 0.4))) : 2;
    if (M.zone) M.carte = { x: M.zone.x, z: M.zone.z, r: 60 };
    return M;
  }
  function kwh(x) { return x >= 0 ? 'Au moins ' + virgule(x, 2) + '\u00a0kWh rendu' : 'Moins de ' + virgule(-x, 2) + '\u00a0kWh dépensé'; }

  /* ================================================================== vérifier une mission */

  var ETAPES = { rouler: 1, arreter: 1, embarquer: 1, livrer: 1, portes: 1, garer: 1, photo: 1, suivre: 1, convoi: 1, tenir: 1, derapage: 1, chrono: 1, panne: 1, attendre: 1, voir: 1, questions: 1, plots: 1, reculer: 1 };
  var TESTS = { fini: 1, temps: 1, chrono: 1, avance: 1, intact: 1, confort: 1, soin: 1, respect: 1, precision: 1, manoeuvres: 1, conso: 1, energie: 1, photos: 1, regularite: 1, derive: 1, huit: 1, ecart: 1, jamais: 1, propres: 1, portes: 1, cones: 1, vitesse: 1, gravier: 1, eblouis: 1, reponses: 1, vus: 1, porte: 1, plots: 1, tous: 1 };
  /* des horaires sur route ouverte : ils se tiennent sous les limites, et l’étoile tombe si « respect » est trop bas */
  var HORAIRES = { boulanger: 1, taxi: 1, album: 1, lune: 1, bateau: 1 };

  function valider(M, r) {
    var E = [], P, Z, k, e, q, avant = -1, refs, o, sauf = M.quotidien;
    function non(c, t) { if (!c) E.push((M && M.id || '?') + '\u00a0: ' + t); }
    if (!M || !M.id) return ['mission sans identifiant'];
    non(GABARITS[M.voiture], 'voiture inconnue ' + M.voiture);
    non(M.etapes && M.etapes.length, 'aucune étape'); non(M.objectifs && M.objectifs.length === 3, 'il faut trois étoiles');
    if (E.length) return E;
    non(M.objectifs[0].test.type === 'fini', 'la première étoile est « Mission accomplie »');
    M.objectifs.forEach(function (o2) { (o2.test.type === 'tous' ? o2.test.liste : [o2.test]).forEach(function (t) { non(TESTS[t.type], 'étoile inconnue ' + t.type); non(M.ferme || (t.type !== 'chrono' && (t.type !== 'temps' && t.type !== 'avance' || HORAIRES[M.id] || sauf)), 'un chronomètre sur route ouverte'); }); });
    M.etapes.forEach(function (x, i) { non(ETAPES[x.type], 'étape inconnue ' + x.type); non(x.txt || x.plans, 'étape ' + i + ' sans consigne'); });
    (M.propos || PROPOS[M.id] || []).forEach(function (x, i, l) { non(M.trajet && x.dit && x.f > (i ? l[i - 1].f : 0) && x.f < 1, 'propos ' + i + ' vide, ou hors de l’ordre du trajet'); });
    if (!r) return E;
    Z = M.zone; if (Z) non(!Z.lieu || r.lieu(Z.lieu), 'terrain inconnu');
    if (!M.trajet) { non(Z, 'ni trajet ni terrain'); return E; }
    P = trajet(M, r); if (!P) { E.push(M.id + '\u00a0: aucune route pour ce trajet'); return E; }
    non(P.long > 60, 'trajet trop court');
    for (k = 0; k < M.etapes.length; k++) {
      e = M.etapes[k]; refs = [];
      if (e.a !== undefined && e.type !== 'reculer') refs.push(e.a);
      if (e.type === 'panne') refs.push(e.lit);
      if (e.vues) refs = refs.concat(e.vues.map(function (w) { return w.a; }));
      if (e.plans) refs = refs.concat(e.plans.map(function (w) { return w.a; }));
      if (e.type === 'plots') refs = refs.concat(e.liste.map(function (w) { return w.a; }));
      if (e.controles) refs = e.controles.concat(refs);
      for (o = 0; o < refs.length; o++) {
        q = abscisse(P, r, refs[o], avant < 0 ? undefined : avant + 1);
        non(q - q === 0, 'étape ' + k + '\u00a0: lieu hors du trajet ' + JSON.stringify(refs[o])); if (q - q !== 0) continue;
        non(q >= avant - 1, 'étape ' + k + '\u00a0: derrière la précédente (' + Math.round(q) + ' après ' + Math.round(avant) + ')'); avant = Math.max(avant, q);
        non(q <= P.long, 'étape ' + k + '\u00a0: après le bout de la route');
      }
      if (e.lieux) e.lieux.forEach(function (w) { var q2 = abscisse(P, r, w.a); non(q2 - q2 === 0 && q2 > 0 && q2 < P.long, 'livraison hors du trajet'); });
    }
    return E;
  }

  GG.sim.missionsVoiture = { creer: creer, trajet: trajet, duJour: duJour, _compose: compose, _convient: convient, COINS: COINS, MODELES: MODELES, AUTOS: AUTOS, RELEVES: RELEVES, valider: valider, seuils: seuils, abscisse: abscisse, duree: duree, GABARITS: GABARITS, ETAPES: ETAPES, TESTS: TESTS, HORAIRES: HORAIRES };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.missionsVoiture;
})(typeof self !== 'undefined' ? self : globalThis);
