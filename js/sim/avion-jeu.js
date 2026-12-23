/*
 * GGgames — Ciel d’Azur : la partie elle-même (docs/JEUX-3D.md, § 4.9 et § 6 à 8).
 *
 *   GG.sim.avionJeu.lancer({ mission, reglages, donnees, noter, regler, surFin }) → Promise (tenue au premier dessin)
 *        mission  : un objet de MISSIONS, ou { libre:true, id:'libre', nom, lieu, avion, depart, heure, meteo }
 *        surFin({ issue:'gagne'|'perdu'|'quitte', etoiles, score, temps, realiste, details, cause, note, affiche, suite }) : une fois, l’écran fermé
 *        noter(res) → { etoiles, gagnees, record, suivante } : au bilan, avant de quitter ; regler(cle, valeur) : réglage changé en pause
 *        pour les bancs d’essai : qualite, echelleFixe, livree
 *   GG.sim.avionJeu.partie({ mission, reglages, monde }) → P        les règles seules (pur calcul, ni DOM ni WebGL : tests Node)
 *        monde : { hauteur, sol, vent, distRivage, pistes, zone, obstacle? }, comme en rend GG.sim.monde.physique(donnees)
 *        P.pas(dt, commandes)   commandes : ce que rend GG.sim.commandes.lire() ; le joueur et les tests passent par là
 *        P.a (avion), P.i (étape), P.etape, P.temps, P.phase ('vol' | 'accident' | 'fini'), P.cible (guidage), P.ils, P.alarme,
 *        P.conseil, P.visee (point de chute prévu), P.evenements [{t, …}] (à vider), P.recommencer(), P.reprendre(), P.reprisePossible(), P.resultat()
 *   GG.sim.test     accroches des bancs d’essai : etat(), avancer(secondes [, muet]), commander(fn(dt, partie, joueur) | null), camera(nom),
 *                   jeu() (la partie en cours : P, m, v, K, H, e, cmd…), voir § 8 ci-dessous
 *
 * Trois étages, dans cet ordre :
 *   1 et 2. LES RÈGLES (creerPartie) : étapes, objectifs, figures, largages, incendies, atterrissages, conseils. Rien d’affiché.
 *   3 à 6.  L’IMAGE : objets du décor, caméras, instruments à l’écran (HUD), panneaux.
 *   7.      LA BOUCLE : physique, puis caméra, puis monde, puis dessin ; sons ; pause ; fin.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, G0 = 9.81;
  var sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function melange(a, b, t) { return a + (b - a) * t; }
  function ecart(d) { return ((d % 360) + 540) % 360 - 180; }          /* angle ramené entre −180 et 180 */
  function cap360(d) { return ((d % 360) + 360) % 360; }
  function capVers(dx, dz) { return cap360(Math.atan2(dx, -dz) * DEG); }
  function hyp(x, z) { return sqrt(x * x + z * z); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function copie(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------- textes ---------- */
  var ESP = '\u00a0';
  function virgule(v, d) { return v.toFixed(d).replace('.', ','); }
  function milliers(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ESP); }
  function duree(s) { s = max(0, Math.round(s)); var m = Math.floor(s / 60); return m ? m + ESP + 'min' + ESP + (s % 60 < 10 ? '0' : '') + (s % 60) : s + ESP + 's'; }
  function montre(s) { s = max(0, s); var m = Math.floor(s / 60), r = Math.floor(s % 60); return m + ':' + (r < 10 ? '0' : '') + r; }

  /* ================================================================
   * 1. Ce que l’on sait de chaque avion, côté jeu
   * ================================================================ */
  var FICHES = {
    cigale: { action: 'colis', cranDeco: 1, approche: 2200, longueur: 8, gazCroisiere: 0.62, vise: 90 },
    mistral: { action: 'fumee', cranDeco: 0, approche: 2600, longueur: 7, gazCroisiere: 0.7, vise: 90 },
    pelican: { action: 'eau', cranDeco: 1, approche: 3200, longueur: 20, gazCroisiere: 0.6, vise: 150 },
    comete: { action: null, cranDeco: 2, approche: 6000, longueur: 38, gazCroisiere: 0.5, vise: 300, crans: true }
  };
  var CAUSES = {
    immeuble: 'Vous avez percuté un immeuble', arbre: 'Vous avez touché les arbres', pylone: 'Vous avez percuté un pylône',
    tour: 'Vous avez percuté la tour', bateau: 'Vous avez percuté un bateau'
  };

  /* ================================================================
   * 2. Les règles
   * ================================================================ */

  /* un sens d’une piste : seuil, fin, direction, cap, point visé */
  function sensPiste(q, nom, vise) {
    var s = q.noms.indexOf(nom) === 1 ? 1 : 0, A = s ? q.b : q.a, B = s ? q.a : q.b, l = hyp(B.x - A.x, B.z - A.z);
    return {
      id: q.id, nom: q.noms[s], aero: q.aero, x: A.x, y: A.y, z: A.z, fx: B.x, fy: B.y, fz: B.z, ux: (B.x - A.x) / l, uz: (B.z - A.z) / l, cap: capVers(B.x - A.x, B.z - A.z),
      longueur: l, largeur: q.largeur, monte: (B.y - A.y) / l, vise: l > 2000 ? vise : l > 900 ? min(vise, 150) : 60, plan: l < 800 ? 4 : 3
    };
  }
  /* position de l’avion dans le repère d’une piste : le long (0 au seuil), de côté (droite positive), hauteur au-dessus du seuil */
  function surAxe(s, x, y, z, o) {
    var dx = x - s.x, dz = z - s.z;
    o.long = dx * s.ux + dz * s.uz; o.cote = -dx * s.uz + dz * s.ux; o.haut = y - s.y;
    return o;
  }

  function creerPartie(o) {
    var mission = o.mission, R = o.reglages || {}, M = o.monde, V = GG.sim.vol, id = mission.avion, F = FICHES[id], fiche = V.AVIONS[id], VT = fiche.vitesses;
    var hRep = V.preparer(id).hRepos, met = mission.meteo || {}, ventM = met.vent || { de: 0, force: 0, rafales: 0 };
    var PISTES = {}, i;
    M.pistes.forEach(function (q) { PISTES[q.id] = q; });
    var P = {
      mission: mission, a: null, i: 0, etape: null, etapes: [], temps: 0, phase: 'vol', issue: null, evenements: [], assiste: true, F: F, fiche: fiche,
      cible: { on: false, x: 0, y: 0, z: 0, type: '', txt: '', dist: 0, rayon: 0, cap: 0 }, ils: { actif: false, loc: 0, pente: 0, distance: 0 }, piste: null,
      visee: { on: false, x: 0, y: 0, z: 0, bon: false, t: 0, type: '' }, alarme: null, conseil: null, zone: null, demiTour: false, progres: 0, feux: [], radeaux: [], colis: [], eaux: [],
      score: 0, stat: null, premier: false, fumee: false, passages: []
    };
    var c = P.c = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, volets: 0, train: true, aerofreins: 0, inverseurs: false, ecope: null, largage: false, figure: null, figures: true };
    var pos = { long: 0, cote: 0, haut: 0 }, pos2 = { long: 0, cote: 0, haut: 0 }, W = { x: 0, y: 0, z: 0 };
    var cran = 0, cranVoulu = 0, lent = 0, tLent = 0, ordres = 0, tFin = 0, tChrono = false, largueT = 0, gratte = 0, sortie = 0, precAuSol = false;

    function dit(t, x) { x = x || {}; x.t = t; if (P.evenements.length < 60) P.evenements.push(x); }
    P.dit = dit;

    /* ---------- le milieu : le monde, plus la colonne d’air chaud au-dessus des feux ---------- */
    var milieu = {
      sol: function (x, z) { return M.sol(x, z); }, pistes: M.pistes, niveauEau: 0,
      vent: function (x, y, z, t, s) {
        s = M.vent(x, y, z, t, s);
        for (var k = 0; k < P.feux.length; k++) {
          var f = P.feux[k];
          if (f.intensite <= 0) continue;
          var dx = x - f.x, dz = z - f.z, d = dx * dx + dz * dz, r = f.r * 1.6;
          if (d < 9 * r * r) s.y += 4.5 * f.intensite * Math.exp(-d / (r * r)) * Math.exp(-max(0, y - f.y) / 260);
        }
        return s;
      }
    };
    /* vent moyen à la hauteur h, sans les rafales : c’est lui qui emporte les parachutes */
    var vX = -sin(ventM.de * RAD) * ventM.force, vZ = cos(ventM.de * RAD) * ventM.force;
    function ventMoyen(h) { var g = borne(Math.log((max(h, 0) + 0.02) / 0.02) / 6.217, 0, 1.4); W.x = vX * g; W.z = vZ * g; return W; }

    /* ---------- les limites : la zone, élargie autour des points de la mission ---------- */
    var Z = M.zone, L = { x0: Z.x0, x1: Z.x0 + Z.l, z0: Z.z0, z1: Z.z0 + Z.h };
    function elargit(x, z) { L.x0 = min(L.x0, x - 2500); L.x1 = max(L.x1, x + 2500); L.z0 = min(L.z0, z - 2500); L.z1 = max(L.z1, z + 2500); }
    (mission.etapes || []).forEach(function (e) { (e.liste || e.cibles || []).forEach(function (q) { elargit(q.x, q.z); }); });
    if (mission.depart.x !== undefined) elargit(mission.depart.x, mission.depart.z);
    P.limites = L;

    /* ---------- où écoper : la plus proche bande de mer libre, face au feu ---------- */
    function planEau(x, z) {
      var best = null, k, r, j;
      for (r = 1500; r <= 7000; r += 500) for (k = 0; k < 24; k++) {
        var an = k * PI / 12, px = x + sin(an) * r, pz = z - cos(an) * r, ok = 0;
        if (M.distRivage(px, pz) > -240) continue;                       /* la carte du rivage plafonne à 254 m : on sonde deux cercles */
        for (j = 0; j < 12; j++) if (M.distRivage(px + sin(j * PI / 6) * 500, pz - cos(j * PI / 6) * 500) < -240 && M.distRivage(px + sin(j * PI / 6) * 1000, pz - cos(j * PI / 6) * 1000) < -200) ok++;
        if (ok < 12) continue;
        if (!best || r < best.r) best = { x: px, z: pz, r: r };
        if (best && r > best.r) return best;
      }
      return best || { x: x, z: z, r: 0 };
    }

    /* ---------- départ, reprise ---------- */
    function options(d) {
      var q, s, op = { assistance: R.assistance === 'realiste' || R.realiste ? 'realiste' : 'assiste', graine: 1 + (mission.n || 0) * 7 };
      if (d.piste) {
        q = PISTES[d.piste]; s = sensPiste(q, d.sens, F.vise);
        var av = 6 + F.longueur;
        op.auSol = true; op.x = s.x + s.ux * av; op.z = s.z + s.uz * av; op.cap = s.cap; op.y = M.hauteur(op.x, op.z); op.vitesse = 0; op.gaz = 0;
        op.volets = fiche.crans[F.cranDeco] || 0; op.train = true;
        P.pisteDepart = s;
      } else {
        op.x = d.x; op.y = d.y; op.z = d.z; op.cap = d.cap; op.vitesse = nb(d.vitesse, VT.croisiere * 0.85); op.pente = nb(d.pente, 0);
        if (d.gaz !== undefined) op.gaz = d.gaz;
        op.volets = nb(d.volets, 0); op.train = d.train === undefined ? !fiche.trainRentrant : d.train; op.temps = 0;
        P.pisteDepart = null;
      }
      return op;
    }
    function poseCrans(v) {
      var k, C = fiche.crans, m = 0;
      for (k = 0; k < C.length; k++) if (abs(C[k] - v) < abs(C[m] - v)) m = k;
      cran = cranVoulu = m; c.volets = C[m]; P.cran = m; P.nCrans = C.length - 1;
    }
    function placer(op) {
      if (P.a) V.replacer(P.a, op); else P.a = V.creer(id, op);
      poseCrans(op.volets || 0);
      c.tangage = c.roulis = c.lacet = 0; c.gaz = P.a.gaz; c.freins = 0; c.train = P.a.train > 0.5; c.aerofreins = 0; P.aeroMain = P.aeroAuto = false; c.inverseurs = false; c.largage = false; c.ecope = null; c.figure = null;
      largueT = 0; gratte = 0; sortie = 0; P.demiTour = false; P.alarme = null; P.conseil = null; P.visee.on = false; tLent = 1; precAuSol = P.a.auSol; P.contact = null;
      FG.vide(); P.enVol = op.auSol ? 0 : 1;
    }
    function etapesNeuves() {
      return (mission.etapes || []).map(function (d) { return { d: d, type: d.type, n: 0, i: 0, t: 0, faits: [], fini: false }; });
    }
    P.recommencer = function () {
      P.phase = 'vol'; P.issue = P.cause = null; P.temps = 0; P.i = 0; P.score = 0; P.evenements.length = 0; P.colis.length = 0; P.eaux.length = 0; P.progres = 0; P.fumee = false; P.passages.length = 0;
      P.stat = { anneaux: 0, totalAnneaux: 0, pylones: 0, totalPylones: 0, largages: 0, ecarts: [], figures: [], touche: null, axe: null, zone: null, rebonds: 0, chocs: 0, altmin: 1e9, altmax: 0, reprises: 0, plein: 0, distance: 0, bonus: 0 };
      P.etapes = etapesNeuves();
      P.feux.length = P.radeaux.length = 0;
      P.etapes.forEach(function (e, n) {
        if (e.type === 'anneaux') P.stat.totalAnneaux += e.d.liste.length;
        if (e.type === 'pylones') P.stat.totalPylones += e.d.liste.length;
        if (e.type === 'feux') e.d.liste.forEach(function (f) { P.feux.push({ x: f.x, z: f.z, y: M.hauteur(f.x, f.z), r: f.r, force: f.force, intensite: 1, etape: n }); });
        if (e.type === 'radeaux') e.d.liste.forEach(function (f) { P.radeaux.push({ x: f.x, z: f.z, vu: false, fait: false, enRoute: false, fusee: 3 }); });
      });
      P.assiste = !(R.assistance === 'realiste' || R.realiste);
      placer(options(mission.depart));
      P.eau0 = P.feux.length && !P.planEau ? (P.planEau = planEau(P.feux[0].x, P.feux[0].z)) : P.planEau;
      tChrono = !P.a.auSol && !(P.etapes[0] && P.etapes[0].type === 'pylones');
      tFin = 0;
      debutEtape();
      passage();
      dit('depart');
    };

    /* photo de la partie à un point de passage : on y revient après un accident */
    function passage() {
      var a = P.a;
      if (P.phase !== 'vol' || a.casse) return;
      if (P.passages.length && (a.auSol || a.flotte || a.hauteur < 25 || abs(a.roulis) > 100)) return;
      P.passages.push({
        t: P.temps, x: a.x, z: a.z, i: P.i, score: P.score, stat: copie(P.stat), etapes: P.etapes.map(function (e) { return { n: e.n, i: e.i, t: 0, faits: e.faits.slice(), fini: e.fini }; }),
        feux: P.feux.map(function (f) { return f.intensite; }), radeaux: P.radeaux.map(function (r) { return { vu: r.vu, fait: r.fait }; }), chrono: tChrono, panne: a.panne,
        op: P.passages.length === 0 ? null : { x: a.x, y: a.y, z: a.z, cap: a.route, vitesse: max(a.vv, 1.35 * a.vs), pente: borne(a.pente, -6, 6), gaz: c.gaz, volets: a.volets, train: a.train > 0.5, carburant: a.carburant, eau: a.eau, assistance: P.assiste ? 'assiste' : 'realiste', moteur: true }
      });
      if (P.passages.length > 1) dit('passage');
    }
    /* reprise : le dernier passage assez loin de l’accident (sinon on y retournerait tout droit) */
    function rangReprise() {
      var a = P.a, k = P.passages.length - 1;
      while (k > 0 && (P.temps - P.passages[k].t < 7 || hyp(P.passages[k].x - a.x, P.passages[k].z - a.z) < 450)) k--;
      return k;
    }
    P.reprisePossible = function () { return rangReprise() > 0; };
    P.reprendre = function () {
      var k = rangReprise(), q;
      if (k <= 0) { var rep = P.stat.reprises; P.recommencer(); P.stat.reprises = rep; return false; }
      q = P.passages[k]; P.passages.length = k + 1;
      var n = P.stat.reprises + 1;
      P.phase = 'vol'; P.issue = P.cause = null; P.i = q.i; P.score = q.score; P.temps = q.t; P.stat = copie(q.stat); P.stat.reprises = n; tChrono = q.chrono; P.colis.length = P.eaux.length = 0; tFin = 0; P.evenements.length = 0;
      q.etapes.forEach(function (e, j) { var x = P.etapes[j]; x.n = e.n; x.i = e.i; x.t = 0; x.faits = e.faits.slice(); x.fini = e.fini; });
      q.feux.forEach(function (v, j) { P.feux[j].intensite = v; }); q.radeaux.forEach(function (v, j) { P.radeaux[j].vu = v.vu; P.radeaux[j].fait = v.fait; P.radeaux[j].enRoute = false; });
      placer(q.op); if (q.panne) V.panne(P.a, true);
      P.etape = P.etapes[P.i] || null; P.derniere = null;
      dit('reprise'); dit('etape', { i: P.i, reprise: true });
      return true;
    };

    /* ---------- les étapes ---------- */
    function debutEtape() {
      var e = P.etape = P.etapes[P.i] || null;
      P.progres = 0; P.derniere = null; FG.vide();
      if (!e) return;
      e.t = 0;
      dit('etape', { i: P.i });
      if (e.type === 'panne') { V.panne(P.a, true); dit('panne'); }
      if (e.type === 'atterrir') P.contact = null;
    }
    function etapeFinie() {
      var e = P.etape;
      if (!e || e.fini) return;
      e.fini = true;
      dit('etape-finie', { i: P.i, type: e.type });
      P.i++;
      if (P.i >= P.etapes.length) { P.etape = null; tFin = 0.01; P.tempsFinal = P.temps; return; }
      debutEtape();
      if (P.etape.type !== 'arreter') passage();
    }
    function point(n) { P.score += Math.round(n); return Math.round(n); }

    /* ---------- largages ---------- */
    function avanceColis(q, dt) {
      q.t += dt;
      var ou = lisse(0.9, 2.6, q.t), sol = M.hauteur(q.x, q.z), v = ventMoyen(q.y - sol), fr = Math.exp(-(0.10 + 1.5 * ou) * dt), vt = melange(-60, -5.6, ou);
      q.vx = v.x * ou + (q.vx - v.x * ou) * fr; q.vz = v.z * ou + (q.vz - v.z * ou) * fr;
      q.vy = ou > 0.02 ? vt + (q.vy - vt) * Math.exp(-(0.3 + 2.4 * ou) * dt) : q.vy - 9.8 * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      if (q.y <= sol) { q.y = sol; return true; }
      return false;
    }
    /* l’eau tombe en nappe : chute freinée, la goutte du milieu dit où (même loi que l’image, js/sim/decor.js) */
    function avanceEau(q, dt) {
      var k = Math.exp(-0.75 * dt);
      q.t += dt; q.vx *= k; q.vz *= k; q.vy = q.vy * k - 13 * dt; q.x += q.vx * dt; q.y += q.vy * dt; q.z += q.vz * dt;
      return q.y <= M.hauteur(q.x, q.z) + 1;
    }
    var essaiC = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, t: 0 };
    function depuisAvion(q) { var a = P.a; q.x = a.x; q.y = a.y - 1.6; q.z = a.z; q.vx = a.v.x; q.vy = a.v.y; q.vz = a.v.z; q.t = 0; return q; }
    function prevoir(type) {
      var q = depuisAvion(essaiC), n = 0;
      if (type === 'eau') {
        while (!avanceEau(q, 0.08) && ++n < 300) {}
        var d = borne(P.a.eau / 3500, 0.7, 2.6); q.x += P.a.v.x * d * 0.5; q.z += P.a.v.z * d * 0.5; q.y = M.hauteur(q.x, q.z);
      } else while (!avanceColis(q, 0.12) && ++n < 900) {}
      return q;
    }
    function typeAction() {
      var e = P.etape;
      if (e && (e.type === 'larguer' || e.type === 'radeaux')) return 'colis';
      if (P.radeaux.length) return 'colis';
      return F.action;
    }
    P.typeAction = typeAction;
    P.largue = function () {
      var a = P.a, ty = typeAction(), e = P.etape, q;
      if (P.phase !== 'vol') return;
      if (ty === 'fumee') { P.fumee = !P.fumee; dit('fumee', { on: P.fumee }); return; }
      if (!ty) return;
      if (a.auSol || (a.flotte && ty === 'eau')) { dit('refus', { txt: 'Attendez d’être en vol' }); return; }
      if (ty === 'eau') {
        if (a.eau < 300) { dit('refus', { txt: 'Soutes vides' + ESP + ': allez écoper en mer' }); return; }
        if (largueT > 0) return;
        q = depuisAvion({ litres: a.eau, impact: null }); q.x0 = a.v.x; q.z0 = a.v.z; q.duree = borne(q.litres / 3500, 0.7, 2.6);
        P.eaux.push(q); largueT = 3; P.stat.largages++;
        dit('largage', { eau: true, litres: q.litres, q: q });
        return;
      }
      if (gratte > 0) return;
      var hmax = e && e.d.hmax;
      if (a.hauteur < 25) { dit('refus', { txt: 'Trop bas' + ESP + ': le parachute n’aurait pas le temps' }); return; }
      if (hmax && a.hauteur > hmax) { dit('refus', { txt: 'Trop haut' + ESP + ': descendez sous ' + hmax + ESP + 'm' }); return; }
      gratte = 1.2;
      q = depuisAvion({ fini: false, cible: null, ecart: 0 });
      var pr = prevoir('colis'), b = null, d, k;
      if (e && e.type === 'larguer') e.d.cibles.forEach(function (v, n) { d = hyp(pr.x - v.x, pr.z - v.z); if (e.faits.indexOf(n) === -1 && (!b || d < b.d)) b = { x: v.x, z: v.z, r: v.r, n: n, d: d }; });
      if (e && e.type === 'radeaux') P.radeaux.forEach(function (v, n) { d = hyp(pr.x - v.x, pr.z - v.z); if (!v.fait && !v.enRoute && (!b || d < b.d)) b = { x: v.x, z: v.z, r: 110, n: n, d: d }; });
      q.cible = b; P.colis.push(q);
      dit('largage', { q: q, prevu: b ? b.d : -1, bon: !!b && b.d <= b.r });
      if (!b) return;
      if (b.d <= b.r) {
        /* la chute est écrite dès le largage : inutile de faire attendre, on passe à la suite */
        P.stat.ecarts.push(b.d); q.bon = true; q.points = point(500 * (1 - 0.8 * b.d / b.r));
        if (e.type === 'larguer') { e.faits.push(b.n); if (e.faits.length >= e.d.cibles.length) etapeFinie(); } else {
          P.radeaux[b.n].enRoute = true;
          for (k = 0, d = 0; k < P.radeaux.length; k++) if (P.radeaux[k].fait || P.radeaux[k].enRoute) d++;
          e.n = d;
          if (d >= P.radeaux.length) etapeFinie(); else { dit('reste', { n: P.radeaux.length - d }); passage(); }
        }
      } else {
        var u = (pr.x - b.x) * a.v.x + (pr.z - b.z) * a.v.z, w = -(pr.x - b.x) * a.v.z + (pr.z - b.z) * a.v.x;
        dit('manque', { txt: (abs(u) > abs(w) ? (u > 0 ? 'Trop tard' : 'Trop tôt') : (w > 0 ? 'Trop à droite' : 'Trop à gauche')) + ESP + ': ' + Math.round(b.d) + ESP + 'm. Refaites un passage.' });
      }
    };
    function majLargages(dt) {
      var k, q, f, j;
      largueT = max(0, largueT - dt); gratte = max(0, gratte - dt);
      c.largage = largueT > 0 && P.a.eau > 0;
      for (k = P.colis.length - 1; k >= 0; k--) {
        q = P.colis[k];
        if (q.fini) continue;
        if (avanceColis(q, dt)) {
          q.fini = true;
          q.d = q.cible ? hyp(q.x - q.cible.x, q.z - q.cible.z) : -1;
          if (q.bon && P.etapes.some(function (e) { return e.type === 'radeaux'; }) && q.cible) P.radeaux[q.cible.n].fait = true;
          dit('pose', { q: q, d: q.d, bon: !!q.bon, eau: M.distRivage(q.x, q.z) < 0, points: q.points || 0 });
        }
      }
      for (k = P.eaux.length - 1; k >= 0; k--) {
        q = P.eaux[k];
        if (!avanceEau(q, dt)) { if (q.t > 30) P.eaux.splice(k, 1); continue; }
        P.eaux.splice(k, 1);
        var v = hyp(q.x0, q.z0) || 1, ux = q.x0 / v, uz = q.z0 / v, lg = max(1, v * q.duree), ry = (14 + sqrt(q.litres) * 0.22) * 0.5, touche = false;
        for (j = 0; j < P.feux.length; j++) {
          f = P.feux[j];
          if (f.intensite <= 0) continue;
          var al = (f.x - q.x) * ux + (f.z - q.z) * uz, la = abs((f.x - q.x) * -uz + (f.z - q.z) * ux), r = f.r + ry;
          if (la > r) continue;
          var co = sqrt(r * r - la * la), t0 = max(0, al - co), t1 = min(lg, al + co);
          if (t1 <= t0) continue;
          var recu = q.litres * (t1 - t0) / lg * (1 - 0.4 * la / r), part = min(1, recu / 3000) / f.force;
          if (part < 0.03) continue;
          touche = true; f.intensite -= part; if (f.intensite < 0.09) f.intensite = 0;
          var pt = point(250 * part * f.force + (f.intensite ? 0 : 500));
          dit('arrose', { i: j, part: part, intensite: f.intensite, points: pt });
          if (!f.intensite) passage();
        }
        dit('eau-sol', { x: q.x, z: q.z, touche: touche });
        if (!touche && P.feux.length) dit('manque', { txt: M.distRivage(q.x, q.z) < 0 ? 'Largage en mer' : 'À côté' + ESP + ': visez le pied des flammes' });
      }
    }

    /* ---------- les figures : on intègre les rotations de l’avion et l’on reconnaît ce qu’il vient de faire ---------- */
    var FG = (function () {
      var g = {}, fw = { x: 0, y: 0, z: 0 }, up = { x: 0, y: 0, z: 0 }, ri = { x: 0, y: 0, z: 0 }, x = {};
      g.fw = fw; g.up = up; g.ri = ri;
      function angle(a, b) { return Math.acos(borne(a.x * b[0] + a.y * b[1] + a.z * b[2], -1, 1)) * DEG; }
      g.vide = function () {
        x.t = 0; x.ang = 0; x.dev = 0; x.y0 = 0; x.f0 = null; x.calme = 0; x.b = 0; x.bdev = 0; x.by = 0; x.bh = 0; x.r0 = null; x.bcalme = 0;
        x.dos = 0; x.dosD = 0; x.dosA = 0; x.dosB = 0; x.dosFait = false; x.tr = 0; x.trD = 0; x.trA = 0; x.trB = 0; x.trFait = false; x.haut = false; x.th = 0; x.lac = 0; x.tan = 0; x.nez = 0; x.vmin = 0; g.x = x;
      };
      function note(nom, p) { p = Math.round(p / 10) * 10; g.derniere = nom; return { nom: nom, points: p }; }
      function part(v, lim) { return max(0, 1 - v / lim); }
      /* rend la figure terminée à cet instant, ou null ; tenue : durée demandée pour le dos et la tranche */
      g.pas = function (a, dt, tenueDos, tenueTr) {
        var q = a.q, w = a.w, res = null, p, y = a.y;
        ri.x = 1 - 2 * (q.y * q.y + q.z * q.z); ri.y = 2 * (q.x * q.y + q.w * q.z); ri.z = 2 * (q.x * q.z - q.w * q.y);
        up.x = 2 * (q.x * q.y - q.w * q.z); up.y = 1 - 2 * (q.x * q.x + q.z * q.z); up.z = 2 * (q.y * q.z + q.w * q.x);
        fw.x = -2 * (q.x * q.z + q.w * q.y); fw.y = -2 * (q.y * q.z - q.w * q.x); fw.z = -(1 - 2 * (q.x * q.x + q.y * q.y));
        if (a.auSol || a.flotte) { g.vide(); return null; }
        x.t += dt;
        /* tonneau : un tour complet autour du nez */
        var pr = -w.z;
        if (abs(pr) > 0.45 && abs(fw.y) < 0.72) {
          if (!x.f0 || x.ang * pr < 0) { x.f0 = [fw.x, fw.y, fw.z]; x.ang = 0; x.dev = 0; x.y0 = y; }
          x.ang += pr * dt; x.calme = 0; x.dev = max(x.dev, angle(fw, x.f0));
        } else if (x.f0) { x.calme += dt; if (x.calme > 1.2 || abs(fw.y) >= 0.72) { x.f0 = null; x.ang = 0; } }
        if (x.f0 && abs(x.ang) > 5.85 && up.y > 0.86) { res = note('tonneau', 600 + 300 * part(max(0, x.dev - 4), 26) + 300 * part(max(0, abs(y - x.y0) - 5), 70)); x.f0 = null; x.ang = 0; }
        /* boucle : un tour complet autour des ailes, qui restent à l’horizontale */
        if (abs(w.x) > 0.12 && abs(ri.y) < 0.6) {
          if (!x.r0 || x.b * w.x < 0) { x.r0 = [ri.x, ri.y, ri.z]; x.b = 0; x.bdev = 0; x.by = y; x.bh = y; }
          x.b += w.x * dt; x.bcalme = 0; x.bdev = max(x.bdev, angle(ri, x.r0)); x.bh = max(x.bh, y);
        } else if (x.r0) { x.bcalme += dt; if (x.bcalme > 1.2) { x.r0 = null; x.b = 0; } }
        if (!res && x.r0 && abs(x.b) > 5.75 && up.y > 0.86 && abs(fw.y) < 0.45) { res = note('boucle', 600 + 300 * part(max(0, x.bdev - 4), 26) + 300 * part(max(0, abs(y - x.by) - 20), 130)); x.r0 = null; x.b = 0; }
        /* vol dos */
        if (up.y < -0.8 && abs(fw.y) < 0.45) {
          if (!x.dos) { x.dosA = x.dosB = y; x.dosD = 0; }
          x.dos += dt; x.dosA = min(x.dosA, y); x.dosB = max(x.dosB, y); x.dosD += abs(ri.y) * DEG * dt;
          if (!res && x.dos >= tenueDos && !x.dosFait) { x.dosFait = true; res = note('dos', 600 + 300 * part(max(0, x.dosB - x.dosA - 6), 60) + 300 * part(max(0, x.dosD / x.dos - 1), 18)); }
        } else { x.dos = 0; x.dosFait = false; }
        /* vol tranche */
        if (abs(ri.y) > 0.88 && abs(fw.y) < 0.5) {
          if (!x.tr) { x.trA = x.trB = y; x.trD = 0; }
          x.tr += dt; x.trA = min(x.trA, y); x.trB = max(x.trB, y); x.trD += abs(up.y) * DEG * dt;
          if (!res && x.tr >= tenueTr && !x.trFait) { x.trFait = true; res = note('vol-tranche', 600 + 300 * part(max(0, x.trB - x.trA - 12), 90) + 300 * part(max(0, x.trD / x.tr - 2), 20)); }
        } else { x.tr = 0; x.trFait = false; }
        /* renversement : montée verticale, pivot sur l’aile (du lacet, pas du tangage), plongée */
        if (fw.y > 0.92) { if (!x.haut) { x.haut = true; x.nez = 0; } x.lac = x.tan = 0; x.th = 0; x.vmin = a.vi; }
        if (x.haut) {
          x.th += dt; x.lac += abs(w.y) * dt; x.tan += abs(w.x) * dt; x.nez = max(x.nez, fw.y); x.vmin = min(x.vmin, a.vi);
          if (fw.y < -0.85) {
            x.haut = false;
            if (!res && x.lac > 1.5 && x.lac > x.tan * 1.1) res = note('renversement', 700 + 300 * lisse(0.93, 0.995, x.nez) + 200 * part(max(0, x.vmin - a.vs * 0.6), a.vs));
          } else if (x.th > 14) x.haut = false;
        }
        g.dos = x.dos; g.tr = x.tr;
        return res;
      };
      /* où en est la figure demandée, de 0 à 1 */
      g.part = function (nom, d) {
        var v = nom === 'tonneau' ? abs(x.ang) / 6.0 : nom === 'boucle' ? abs(x.b) / 5.9 : nom === 'dos' ? x.dos / d : nom === 'vol-tranche' ? x.tr / d : x.haut ? 0.55 + 0.4 * min(1, x.lac / 2.8) : 0.5 * lisse(0.1, 0.95, fw.y);
        return borne(v, 0, 1);
      };
      g.vide();
      return g;
    })();
    P.figures = FG;
    var NOMS_FIG = { tonneau: 'Tonneau', boucle: 'Boucle', dos: 'Vol dos', 'vol-tranche': 'Vol tranche', renversement: 'Renversement' };

    /* ---------- la piste visée : celle de la mission, ou en vol libre celle qui se présente devant ---------- */
    var pisteA = { s: null, plan: 3, d: 0, cote: 0, haut: 0, aligne: false, finale: false, cout: 0 }, sensDe = {};
    function sensConnus(q) { return sensDe[q.id] || (sensDe[q.id] = [sensPiste(q, q.noms[0], F.vise), sensPiste(q, q.noms[1], F.vise)]); }
    function choisirPiste() {
      var a = P.a, e = P.etape, d = null, best = null, bc = 1e9, k, j;
      if (e && (e.type === 'atterrir' || e.type === 'arreter')) d = P.etapes.filter(function (v) { return v.type === 'atterrir'; })[0].d;
      else if (e && e.type === 'anneaux' && P.etapes[P.i + 1] && P.etapes[P.i + 1].type === 'atterrir') d = P.etapes[P.i + 1].d;
      else if (!mission.libre) { P.piste = null; P.ils.actif = false; return; }
      for (k = 0; k < M.pistes.length; k++) {
        var q = M.pistes[k];
        if (d ? d.pistes.indexOf(q.id) === -1 : (id === 'comete' && q.longueur < 2000) || (id === 'pelican' && q.longueur < 1000)) continue;
        for (j = 0; j < 2; j++) {
          var s = sensConnus(q)[j];
          if (d && d.sens && s.nom !== d.sens) continue;
          surAxe(s, a.x, a.y, a.z, pos);
          var av = -pos.long, ex = s.x - s.ux * 700, ez = s.z - s.uz * 700, vers = capVers(ex - a.x, ez - a.z), dist = hyp(ex - a.x, ez - a.z), cout;
          if (d) cout = dist + abs(ecart(vers - a.route)) * 9 + abs(ecart(s.cap - vers)) * 12;
          else {
            if (av > 9000 || av < -s.longueur || a.hauteur > av * 0.25 + 300) continue;
            if (abs(ecart(s.cap - a.route)) > 50 || abs(pos.cote) > 0.6 * max(av, 0) + 60) continue;
            cout = dist + abs(pos.cote) * 4;
          }
          if (pisteA.s === s) cout *= pisteA.finale ? 0.2 : 0.7;               /* on ne change pas de piste en finale */
          if (cout < bc) { bc = cout; best = s; }
        }
      }
      pisteA.s = best; P.piste = best ? pisteA : null;
      if (!best) P.ils.actif = false;
    }
    function majPiste() {
      var a = P.a, s = pisteA.s, I = P.ils;
      if (!P.piste) return;
      surAxe(s, a.x, a.y - hRep, a.z, pos);
      pisteA.plan = a.panne ? 7.5 : s.plan;                                 /* moteur coupé : la pente que tient un planeur un peu pressé */
      var d = -pos.long, dv = d + s.vise, tg = Math.tan(pisteA.plan * RAD);
      pisteA.d = d; pisteA.cote = pos.cote; pisteA.haut = pos.haut;
      pisteA.aligne = d > -s.longueur && abs(ecart(s.cap - a.route)) < 55 && abs(pos.cote) < max(d, 0) * 0.35 + 70;
      pisteA.finale = pisteA.aligne && d < F.approche * 1.25 && d > -s.longueur;
      I.actif = d > -s.longueur && d < 22000 && abs(ecart(s.cap - a.cap)) < 100 && abs(pos.cote) < max(d, 0) * 0.8 + 200;
      I.loc = borne(-pos.cote / ((max(d, 0) + s.longueur * 0.8 + 200) * Math.tan(2.5 * RAD)), -1, 1);
      I.pente = dv > 40 ? borne((dv * tg - pos.haut) / (max(dv, 250) * Math.tan(0.7 * RAD)), -1, 1) : 0;
      I.distance = max(0, d);
    }
    P.surAxe = surAxe;

    /* ---------- le guidage : où regarder maintenant ---------- */
    function viser(type, x, y, z, txt, r, cap) { var g = P.cible; g.on = true; g.type = type; g.x = x; g.y = y; g.z = z; g.txt = txt || ''; g.rayon = r || 0; g.cap = cap; }
    function majCible() {
      var a = P.a, e = P.etape, g = P.cible, k, q, b = null, d;
      g.on = false; g.capSeul = false;
      if (!e) return;
      if (e.type === 'anneaux') { q = e.d.liste[e.i]; if (q) viser('anneau', q.x, q.y, q.z, '', q.r, q.cap); }
      else if (e.type === 'pylones') {
        q = e.d.liste[e.i];
        if (q) { d = q.cote === 'porte' ? 0 : q.cote === 'droite' ? 28 : -28; viser('pylone', q.x + cos(q.cap * RAD) * d, 14, q.z + sin(q.cap * RAD) * d, q.cote === 'porte' ? 'Entre les deux' : 'Par la ' + q.cote, 25, q.cap); }
      } else if (e.type === 'cap') {
        g.capSeul = true; g.cap = e.d.cap;
      } else if (e.type === 'larguer') {
        e.d.cibles.forEach(function (v, n) { if (e.faits.indexOf(n) !== -1) return; d = hyp(v.x - a.x, v.z - a.z); if (!b || d < b.dd) { b = v; b.dd = d; } });
        if (b) viser('cible', b.x, M.hauteur(b.x, b.z), b.z, 'Cible', b.r);
      } else if (e.type === 'ecoper' || (e.type === 'feux' && a.eau < 1500 && largueT <= 0)) {
        if (a.flotte || (M.distRivage(a.x, a.z) < -230 && a.hauteur < 60)) { g.on = false; } else viser('ecope', P.eau0.x, 0, P.eau0.z, 'Écopage', 400);
      } else if (e.type === 'feux') {
        for (k = 0; k < P.feux.length; k++) { q = P.feux[k]; if (q.intensite <= 0) continue; d = hyp(q.x - a.x, q.z - a.z) * (P.feuVise === k ? 0.6 : 1); if (!b || d < b.dd) { b = q; b.dd = d; b.k = k; } }
        if (b) { P.feuVise = b.k; viser('feu', b.x, b.y, b.z, 'Foyer', b.r); }
      } else if (e.type === 'radeaux') {
        for (k = 0; k < P.radeaux.length; k++) { q = P.radeaux[k]; if (q.fait || q.enRoute) continue; d = hyp(q.x - a.x, q.z - a.z); if (!b || d < b.dd) { b = q; b.dd = d; } }
        if (b) viser('radeau', b.x, 0, b.z, b.vu ? 'Radeau' : 'Fusée de détresse', 110);
      } else if (e.type === 'atterrir' && P.piste) {
        var s = pisteA.s, ap = F.approche * (s.longueur < 800 ? 0.6 : 1), tp = Math.tan(pisteA.plan * RAD);
        surAxe(s, a.x, a.y, a.z, pos2);
        if (a.panne) {
          /* l’entrée se place là où la hauteur restante se dépense tout juste : trop haut, le détour s’allonge */
          var long = max(0, pos2.haut) / tp - s.vise, lo = 500, hi = 5000, md;
          for (k = 0; k < 12; k++) { md = (lo + hi) / 2; if (hyp(pos2.long + md, pos2.cote) + md < long) lo = md; else hi = md; }
          ap = lo;
        }
        if ((pisteA.aligne && (!a.panne || -pos2.long < ap * 1.15 || abs(pos2.cote) < 120)) || (-pos2.long < ap * 1.1 && -pos2.long > 0 && abs(pos2.cote) < 500)) viser('piste', s.x + s.ux * s.vise, s.y, s.z + s.uz * s.vise, 'Piste ' + s.nom, s.largeur, s.cap);
        else viser('entree', s.x - s.ux * ap, s.y + (ap + s.vise) * tp, s.z - s.uz * ap, 'Entrée d’approche', 300, s.cap);
      }
      if (g.on) g.dist = sqrt((g.x - a.x) * (g.x - a.x) + (g.y - a.y) * (g.y - a.y) + (g.z - a.z) * (g.z - a.z));
    }

    /* ---------- atterrissages ---------- */
    function sensPose(id2, x, z) {
      var q = PISTES[id2]; if (!q) return null;
      var s = sensConnus(q)[0]; if (abs(ecart(s.cap - P.a.route)) > 90) s = sensConnus(q)[1];
      surAxe(s, x, 0, z, pos);
      return { s: s, axe: abs(pos.cote), zone: pos.long };
    }
    function surTouche(ev) {
      var a = P.a, S = P.stat, e = P.etape, k, p;
      P.contact = { vz: ev.vz, x: a.x, z: a.z, t: P.temps, piste: ev.piste };
      if (ev.eau) { dit('amerri', { vz: ev.vz }); return; }
      p = ev.piste ? sensPose(ev.piste, a.x, a.z) : null;
      dit('touche', { vz: ev.vz, piste: ev.piste, axe: p ? p.axe : null, zone: p ? p.zone : null });
      if (e && e.type === 'arreter' && S.touche !== null) { S.rebonds++; S.touche = max(S.touche, ev.vz); }
      /* posé avant d’avoir fini les anneaux : la mission ne s’en offusque pas */
      if (e && e.type === 'anneaux' && ev.piste) {
        for (k = P.i + 1; k < P.etapes.length && P.etapes[k].type === 'anneaux'; k++) {}
        if (P.etapes[k] && P.etapes[k].type === 'atterrir' && P.etapes[k].d.pistes.indexOf(ev.piste) !== -1) { while (P.i < k) { P.etapes[P.i].fini = true; P.i++; } var ct = P.contact; debutEtape(); P.contact = ct; }
      }
    }
    function qualite(vz, axe) { return vz < 0.8 ? 'Un baiser' : vz < 1.5 ? 'Superbe atterrissage' : vz < 2.3 ? 'Bel atterrissage' : vz < 3.2 ? 'Un peu ferme' : 'Aïe, les amortisseurs'; }
    P.qualite = qualite;

    /* ---------- une image de règles ---------- */
    var av = { x: 0, y: 0, z: 0, ok: false };
    function anneauFranchi(q, a) {
      /* 0 : rien ; sinon la distance au centre, négative si le plan est franchi par l’arrière */
      var nx = sin(q.cap * RAD), nz = -cos(q.cap * RAD), d0 = (av.x - q.x) * nx + (av.z - q.z) * nz, d1 = (a.x - q.x) * nx + (a.z - q.z) * nz;
      if ((d0 < 0) === (d1 < 0)) return null;
      var t = d0 / (d0 - d1), x = av.x + (a.x - av.x) * t - q.x, y = av.y + (a.y - av.y) * t - q.y, z = av.z + (a.z - av.z) * t - q.z;
      ANN.d = sqrt(x * x + y * y + z * z); ANN.avant = d1 > d0;
      return ANN;
    }
    var ANN = { d: 0, avant: true };
    function majEtape(dt) {
      var a = P.a, e = P.etape, S = P.stat, k, q, r, d;
      if (!e) return;
      d = e.d; e.t += dt;
      switch (e.type) {
        case 'decoller': P.progres = a.auSol ? 0.6 * borne(a.vi / VT.vr, 0, 1) : 0.6 + 0.4 * borne(a.hauteur / 15, 0, 1); if (!a.auSol && !a.flotte && a.hauteur > 15) etapeFinie(); break;
        case 'altitude': P.progres = borne(a.y / d.min, 0, 1); if (a.y >= d.min && (!d.max || a.y <= d.max)) etapeFinie(); break;
        case 'vitesse': P.progres = borne(a.vi / d.min, 0, 1); if (a.vi >= d.min) etapeFinie(); break;
        case 'panne': if (e.t > 1.2) etapeFinie(); break;
        case 'cap': e.n = abs(ecart(a.route - d.cap)) < d.tol ? e.n + dt : max(0, e.n - dt * 2); P.progres = borne(e.n / 4, 0, 1); if (e.n >= 4) etapeFinie(); break;
        case 'anneaux':
          for (k = e.i; k < min(e.i + 2, d.liste.length); k++) {
            q = d.liste[k]; r = anneauFranchi(q, a);
            if (!r) continue;
            if (r.d < q.r + fiche.envergure * 0.15) {
              while (e.i < k) { e.faits.push(0); e.i++; dit('anneau', { i: e.i - 1, bon: false }); }
              e.faits.push(1); e.n++; e.i++; S.anneaux++;
              var pr = 1 - borne(r.d / q.r, 0, 1), pt = point(100 + 100 * pr); if (pr > 0.72) S.plein++;
              dit('anneau', { i: k, bon: true, plein: pr > 0.72, points: pt, n: S.anneaux });
              if (e.i < d.liste.length) passage();
              break;
            }
            if (k === e.i && r.avant && r.d < q.r * 9 + 150) { e.faits.push(0); e.i++; dit('anneau', { i: k, bon: false }); break; }
          }
          P.progres = e.i / d.liste.length;
          if (e.i >= d.liste.length) etapeFinie();
          break;
        case 'pylones':
          q = d.liste[e.i]; if (!q) { etapeFinie(); break; }
          var ux = sin(q.cap * RAD), uz = -cos(q.cap * RAD), d0 = (av.x - q.x) * ux + (av.z - q.z) * uz, d1 = (a.x - q.x) * ux + (a.z - q.z) * uz, la = (a.x - q.x) * -uz + (a.z - q.z) * ux;
          /* gonflable : le toucher ne casse rien, mais ne compte pas */
          if (!e.touche && a.hauteur < 26 && abs(d1) < 12) { r = q.cote === 'porte' ? min(abs(la - 35), abs(la + 35)) : abs(la); if (r < fiche.envergure * 0.5 * abs(cos(a.roulis * RAD)) + 2.5) { e.touche = true; dit('pylone-touche'); } }
          if (d0 < 0 && d1 >= 0 && abs(la) < 700) {
            var bon = (q.cote === 'porte' ? abs(la) < 36 : q.cote === 'droite' ? la > 0 && la < 260 : la < 0 && la > -260) && !e.touche, haut = a.hauteur > 48;
            if (!tChrono) { tChrono = true; dit('chrono'); }
            var tou = e.touche; e.faits.push(bon && !haut ? 1 : 0); e.i++; e.touche = false;
            if (bon && !haut) { e.n++; S.pylones++; pt = point(100 + (q.cote === 'porte' ? 100 * (1 - abs(la) / 36) : 100 * borne(1 - (abs(la) - 12) / 90, 0, 1))); dit('pylone', { bon: true, points: pt, i: e.i - 1 }); if (e.i % 4 === 0) passage(); }
            else dit('pylone', { bon: false, i: e.i - 1, txt: tou ? 'Pylône touché' : haut ? 'Trop haut' : q.cote !== 'porte' && abs(la) < 260 ? 'Mauvais côté' : 'Pylône manqué' });
          }
          P.progres = e.i / d.liste.length;
          if (e.i >= d.liste.length) etapeFinie();
          break;
        case 'larguer': P.progres = e.faits.length / d.cibles.length; break;
        case 'radeaux':
          for (k = 0, r = 0; k < P.radeaux.length; k++) {
            q = P.radeaux[k]; if (q.fait || q.enRoute) { r++; continue; }
            var dq = hyp(q.x - a.x, q.z - a.z); q.fusee -= dt;
            if (dq < 9000 && q.fusee < 0) { q.fusee = 14 + 5 * k; dit('fusee', { i: k }); }
            if (!q.vu && dq < 1500) { q.vu = true; dit('radeau-vu', { i: k }); }
          }
          P.progres = r / P.radeaux.length;
          break;
        case 'ecoper': P.progres = borne(a.eau / (fiche.eauMax * 0.92), 0, 1); if (a.eau >= fiche.eauMax * 0.92) etapeFinie(); break;
        case 'feux':
          for (k = 0, r = 0, q = 0; k < P.feux.length; k++) { r += 1 - P.feux[k].intensite; if (P.feux[k].intensite <= 0) q++; }
          e.n = q; P.progres = r / P.feux.length; if (q >= P.feux.length) etapeFinie();
          break;
        case 'figure': P.progres = max(P.progres * (1 - dt * 0.6), FG.part(d.nom, d.duree || 5)); break;
        case 'atterrir':
          if (a.auSol && a.piste && d.pistes.indexOf(a.piste) !== -1 && P.contact) {
            var p = sensPose(a.piste, P.contact.x, P.contact.z);
            S.touche = P.contact.vz; S.axe = p.axe; S.zone = max(0, p.zone);
            S.bonus = Math.round(600 * borne(1 - (S.touche - 0.6) / 3, 0, 1) + 450 * borne(1 - (p.axe - 1) / 16, 0, 1) + 450 * borne(1 - max(0, p.zone - p.s.vise) / 900, 0, 1)); point(S.bonus);
            dit('pose-piste', { vz: S.touche, axe: S.axe, zone: S.zone, txt: qualite(S.touche, S.axe), points: S.bonus });
            etapeFinie();
          } else if (a.auSol && a.vsol < 0.4 && P.contact) { gratteSol += dt; if (gratteSol > 3) { if (a.panne) perdre('Posé en douceur, mais à côté de la piste'); else if (gratteSol > 4 && gratteSol - dt <= 4) dit('refus', { txt: a.piste ? 'Ce n’est pas la bonne piste' + ESP + ': redécollez' : 'Vous n’êtes pas sur la piste' + ESP + ': redécollez' }); } } else gratteSol = 0;
          break;
        case 'arreter':
          if (a.auSol && a.vsol < 0.7) { e.n += dt; if (e.n > 0.5) etapeFinie(); } else e.n = 0;
          if (!a.auSol && a.hauteur > 18) { k = P.i; while (k > 0 && P.etapes[k].type !== 'atterrir') k--; P.score -= S.bonus; S.bonus = 0; S.touche = null; P.etapes[k].fini = false; P.i = k; dit('remise'); debutEtape(); }
          break;
      }
    }
    var gratteSol = 0;

    /* ---------- figures : dans une mission, celle qu’on demande ; en vol libre, toutes ---------- */
    function majFigures(dt) {
      var e = P.etape, voulu = e && e.type === 'figure' ? e.d : null, f;
      if (!voulu && !(mission.libre && id === 'mistral')) return;
      f = FG.pas(P.a, dt, voulu && voulu.nom === 'dos' ? voulu.duree || 5 : 4, voulu && voulu.nom === 'vol-tranche' ? voulu.duree || 3 : 2.5);
      if (!f) return;
      if (voulu && f.nom !== voulu.nom) {
        /* une boucle passe par le dos, un tonneau par la tranche : seule compte la figure demandée */
        if (f.nom !== 'dos' && f.nom !== 'vol-tranche') dit('figure', { nom: NOMS_FIG[f.nom], points: 0, autre: true });
        return;
      }
      point(f.points);
      dit('figure', { nom: NOMS_FIG[f.nom], points: f.points });
      if (voulu) { P.stat.figures.push(f); etapeFinie(); }
    }

    /* ---------- alarmes, conseils, copilote (six fois par seconde) ---------- */
    function terrainDevant() {
      var a = P.a, t, y, s = pisteA.s;
      if (a.auSol || a.flotte || a.hauteur < 1.5) return false;
      if (P.piste && pisteA.finale && c.train) return false;
      if (id === 'pelican' && a.hauteur < 40 && a.vz > -5 && M.distRivage(a.x + a.v.x * 6, a.z + a.v.z * 6) < 0) return false;
      for (t = 1.5; t <= 6; t += 1.5) {
        y = a.y + a.vz * t; var h = M.hauteur(a.x + a.v.x * t, a.z + a.v.z * t);
        if (y < h + (h > 5 ? 8 : 0) && (h > a.y - a.hauteur + 12 || (a.vz < -7 && t < 4))) return true;
      }
      return false;
    }
    function majAlarme() {
      var a = P.a, al = null;
      if (P.phase !== 'vol') { P.alarme = null; return; }
      /* en assisté l’avion se protège seul : on n’alarme que s’il vole vraiment trop lentement, pas dans une boucle serrée */
      if (!a.auSol && !a.flotte && (P.assiste ? a.decrochage > 0.4 && a.vi < VT.vs1 * 1.3 || a.avertisseur && a.vi < VT.vs1 * 1.12 : a.avertisseur || a.decrochage > 0.25)) al = 'decrochage';
      else if (a.survitesse > 0.05) al = 'survitesse';
      else if (terrainDevant()) al = 'terrain';
      else if (fiche.trainRentrant && a.train < 0.9 && !c.train && P.piste && pisteA.finale && pisteA.d < F.approche * 0.45 && a.hauteur < 160) al = 'train';
      else if (P.zone === 'dehors') al = 'zone';
      else if (a.volets > 0.05 && a.vi > VT.vfe * 1.04) al = 'volets';
      P.alarme = al;
    }
    var idC = '', tC = 0;
    function conseil(idn, txt) { if (idC !== idn) { idC = idn; tC = 0; } P.conseil = { id: idn, txt: txt }; return true; }
    /* un conseil, puis, si rien ne vient, le copilote fait le geste à la place du joueur (assisté seulement) */
    function copilote(delai) { return tC > delai; }
    function cranVers(v) { poseCrans(v); tC = 0; dit('copilote', { txt: v > 0.05 ? 'Le copilote sort les volets' : 'Le copilote rentre les volets' }); dit('volets'); }
    function trainVers(v) { c.train = v; dit('copilote', { txt: v ? 'Le copilote sort le train' : 'Le copilote rentre le train' }); dit('train'); }
    function conseiller(dt) {
      var a = P.a, e = P.etape, ty = e ? e.type : '', g = P.cible, q = pisteA, vref = VT.vref;
      tC += dt; P.conseil = null;
      if (!P.assiste || P.phase !== 'vol') return;
      var suit = P.etapes[P.i + 1], finale = P.piste && q.finale && (ty === 'atterrir' || mission.libre || (ty === 'anneaux' && suit && suit.type === 'atterrir')), n = fiche.crans.length;
      /* avion de ligne : on ne vole lentement qu’avec des volets, le copilote les sort cran par cran */
      if (F.crans && !a.auSol && a.vi < 1.40 * a.vs && cran < fiche.crans.length - 1 && a.vi < VT.vfe && c.gaz < 0.9 && P.enVol > 10) { P.lentC = (P.lentC || 0) + dt; if (P.lentC > 1.2) { P.lentC = 0; cranVers(fiche.crans[cran + 1]); } } else P.lentC = 0;
      /* trop vite en approche, gaz réduits : le copilote sort les aérofreins le temps qu’il faut */
      if (fiche.moteur.inverseur && P.piste && !a.auSol) { if (!P.aeroAuto && a.vi > vref * 1.42 && c.gaz < 0.15 && q.d > 0 && q.d < 14000 && a.hauteur > 60 && q.aligne) { P.aeroAuto = true; dit('copilote', { txt: 'Le copilote sort les aérofreins' }); dit('aerofreins'); } else if (P.aeroAuto && (a.vi < vref * 1.28 || c.gaz > 0.3 || a.hauteur < 25)) { P.aeroAuto = false; dit('aerofreins'); } } else P.aeroAuto = false;
      /* configuration : train et volets */
      if (!a.auSol && !a.flotte && !finale && ty !== 'arreter') {
        if (c.volets > 0.05 && a.vi > VT.vfe * 0.98) { cranVers(0); return; }
        if (fiche.trainRentrant && c.train && a.hauteur > 60 && a.vz > 0.5 && P.enVol > 6 && conseil('rentre-train', 'Rentrez le train')) { if (copilote(5)) trainVers(false); return; }
        if (c.volets > 0.05 && a.hauteur > 110 && a.vi > VT.vs1 * 1.42 && P.enVol > 12 && !(P.piste && q.d < F.approche * 2 && q.d > 0) && conseil('rentre-volets', 'Rentrez les volets')) { if (copilote(4)) cranVers(0); return; }
      }
      if (finale && !a.auSol) {
        if (fiche.trainRentrant && !c.train && conseil('sors-train', 'Sortez le train')) { if (copilote(4) || q.d < F.approche * 0.4) trainVers(true); return; }
        if (a.panne) {
          /* sans moteur, les volets servent de frein : juste assez pour finir au seuil, et on les rentre si l’on devient court */
          var pg = Math.atan2(q.haut, max(60, q.d + q.s.vise * 0.8)) * DEG, vp = q.d > 2600 ? 0 : pg > 8.4 ? n - 1 : pg > 7.1 ? min(1, n - 1) : pg < 6.6 && q.d > 250 ? 0 : cran;
          if (vp > cran && conseil('sors-volets', 'Trop haut' + ESP + ': sortez les volets')) { if (copilote(2.5)) cranVers(fiche.crans[cran + 1]); return; }
          if (vp < cran && conseil('rentre-volets', 'Trop court' + ESP + ': rentrez les volets')) { if (copilote(1.5)) cranVers(fiche.crans[cran - 1]); return; }
          if (a.hauteur < 14 && q.d < 260) conseil('arrondi', 'Laissez-la se poser toute seule'); else if (a.vi < VT.vplane * 0.9) conseil('plane', 'Poussez un peu' + ESP + ': gardez de la vitesse');
          return;
        }
        var vv = fiche.crans[n - 1 > 2 ? n - 2 : n - 1];
        if (n > 1 && c.volets < vv - 0.05 && a.vi < VT.vfe * 0.95 && !(a.panne && P.ils.pente > -0.4) && conseil('sors-volets', 'Sortez les volets')) { if (copilote(3.5)) cranVers(vv); return; }
        if (a.hauteur < 14 && q.d < 260 && conseil('arrondi', c.gaz > 0.1 ? 'Gaz au ralenti, laissez-la se poser' : 'Laissez-la se poser toute seule')) return;
        if (a.vi > vref * 1.38 && c.gaz > 0.2 && conseil('reduis', 'Réduisez les gaz')) return;
        if (P.ils.pente < -0.75 && conseil('haut', 'Un peu haut' + ESP + ': poussez doucement')) return;
        if (P.ils.pente > 0.8 && conseil('bas', 'Un peu bas' + ESP + ': ' + (a.vi < vref * 1.12 ? 'remettez un peu de gaz' : 'tirez doucement'))) return;
        if (abs(q.cote) > 25 + max(0, q.d) * 0.035 && conseil('axe', q.cote > 0 ? 'La piste est à gauche' : 'La piste est à droite')) return;
        return;
      }
      if (a.auSol) {
        if (ty === 'arreter' || (P.enVol > 0 && ty !== 'decoller')) { if (a.vsol > 1) conseil('freine', c.gaz > 0.1 ? 'Gaz au ralenti' : 'Maintenez les freins'); return; }
        if (c.gaz < 0.8) { conseil('gaz', 'Poussez la manette des gaz à fond'); return; }
        if (a.vi > VT.vr * 0.92) conseil('tire', 'Tirez doucement le manche'); else conseil('roule', 'Gardez l’axe, elle prend de la vitesse');
        return;
      }
      if (ty === 'atterrir' && !a.panne && P.piste && q.d < F.approche * 2.4 && a.vi > VT.vfe && c.gaz > 0.3 && conseil('ralentis', 'Réduisez les gaz pour l’approche')) return;
      if (ty === 'atterrir' && a.panne) { conseil('plane', a.vi < VT.vplane * 0.93 ? 'Poussez un peu' + ESP + ': gardez de la vitesse' : 'Visez le repère, sans tirer sur le manche'); return; }
      if (ty === 'ecoper' || (ty === 'feux' && a.eau < 1500 && largueT <= 0)) {
        if (c.volets < 0.05 && a.hauteur < 90 && a.vi < VT.vfe * 0.97 && M.distRivage(a.x, a.z) < 0) cranVers(fiche.crans[1]);
        if (a.flotte) conseil('ecope', c.gaz < 0.06 && a.vsol < VT.ecope[0] ? 'Plus de gaz' : a.eau > 100 ? 'Gardez le contact, les soutes se remplissent' : 'Restez posé sur l’eau, l’écope descend');
        else if (a.hauteur < 90 && M.distRivage(a.x + a.v.x * 6, a.z + a.v.z * 6) < -150) conseil('ecope0', a.vi > VT.ecope[1] * 1.12 ? 'Réduisez les gaz, puis effleurez l’eau' : 'Poussez très doucement jusqu’à toucher l’eau');
        return;
      }
      if (ty === 'feux' && (a.flotte || a.hauteur < 25 && a.eau > 3000 && M.distRivage(a.x, a.z) < 0)) { conseil('plein', 'Soutes pleines' + ESP + ': tirez le manche, on remonte'); return; }
      if (ty === 'feux' || ty === 'larguer' || ty === 'radeaux') {
        var hm = e.d.hmax || (ty === 'feux' ? 170 : 260);
        if (g.on && g.dist < 2600 && a.hauteur > hm && conseil('descends', 'Descendez sous ' + hm + ESP + 'm')) return;
        if (P.visee.on && P.visee.bon && conseil('largue', 'Larguez' + ESP + '!')) return;
        if (g.on && g.dist < 1500 && conseil('vise', 'Amenez le viseur sur ' + (ty === 'feux' ? 'les flammes' : ty === 'radeaux' ? 'le radeau' : 'la cible'))) return;
        return;
      }
      if (ty === 'figure') {
        if (a.y < 420 && conseil('remonte', 'Reprenez de l’altitude avant la figure')) return;
        var nom = e.d.nom, dep = FG.x;
        if ((nom === 'boucle' || nom === 'renversement') && a.vi < 68 && P.progres < 0.1 && conseil('vite', 'Pleins gaz, et piquez un peu pour accélérer')) return;
        if (nom === 'renversement' && FG.fw.y > 0.9) conseil('pivote', 'Poussez le manche à droite' + ESP + ': elle pivote sur l’aile');
        else if (nom === 'dos' && FG.up.y < -0.7) conseil('dos', 'Lâchez le manche, elle tient sur le dos');
        else if (nom === 'vol-tranche' && abs(FG.ri.y) > 0.7) conseil('tranche', 'Tenez le manche de ce côté');
        else if (P.progres < 0.1) conseil('geste-' + nom, { tonneau: 'Manche à fond à droite, et tenez', boucle: 'Tirez le manche à fond, et tenez', dos: 'Manche à fond à droite, jusque sur le dos', 'vol-tranche': 'Manche à droite, et tenez trois secondes', renversement: 'Tirez à fond jusqu’à la verticale' }[nom]);
        void dep;
        return;
      }
      if (ty === 'anneaux' && g.on) {
        /* le virage demandé tient-il à cette vitesse ? */
        var ve = abs(ecart(capVers(g.x - a.x, g.z - a.z) - a.route)), ry = a.vsol * a.vsol / (G0 * Math.tan(fiche.assiste.inclinaison * RAD * 0.92));
        if (g.dist > 300 && ve < 100 && 2 * ry * sin(ve * RAD) > g.dist * 1.02 + g.rayon && c.gaz > 0.25 && conseil('vire', 'Virage serré' + ESP + ': réduisez les gaz')) return;
        if (F.crans && g.dist > 900 && c.gaz > 0.3 && a.vi > 1.15 * VT.vfe && P.etape.d.liste[P.etape.i + 1] && P.etape.i > P.etape.d.liste.length - 6 && suit && suit.type === 'atterrir' && conseil('ralentis', 'Réduisez les gaz pour l’approche')) return;
      }
      if (ty === 'pylones' && a.hauteur > 42) { conseil('ras', 'Descendez au ras de l’eau'); return; }
      if (ty === 'altitude') { conseil('monte', a.pente < 2 ? 'Tirez doucement pour monter' : 'Très bien, ça monte'); return; }
      if (ty === 'cap') { conseil('cap', abs(ecart(a.route - e.d.cap)) < e.d.tol ? 'Tenez, encore un instant' : ecart(e.d.cap - a.route) > 0 ? 'Virez à droite' : 'Virez à gauche'); }
    }

    /* le filet : gaz coupés trop tôt et trop bas en finale, le copilote remet ce qu’il faut pour atteindre la piste */
    function majFilet(dt) {
      var a = P.a, q = pisteA, v = 0;
      if (P.assiste && P.phase === 'vol' && P.piste && q.finale && !a.auSol && !a.flotte && !a.panne && q.d > 90 && (P.etape && P.etape.type === 'atterrir' || mission.libre && c.train && c.volets > 0.2)) {
        var plan = (q.d + q.s.vise) * Math.tan(q.plan * RAD);
        v = 0.75 * borne((plan * 0.72 - q.haut) / (plan * 0.3), 0, 1) * lisse(1.45, 1.2, a.vi / VT.vref);
        v = max(v, 0.6 * borne((VT.vref * 0.97 - a.vi) / (VT.vref * 0.08), 0, 1) * lisse(0.95, 0.7, q.haut / plan));
      }
      P.filet += (v - P.filet) * min(1, dt * 1.6);
    }
    P.filet = 0;

    /* ---------- la sortie de zone ---------- */
    function majZone(dt) {
      var a = P.a, de = max(L.x0 - a.x, a.x - L.x1, L.z0 - a.z, a.z - L.z1), cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2, err = ecart(capVers(cx - a.x, cz - a.z) - a.route);
      var dehors = de > 0, bord = de > -1400 && abs(err) > 80, z = dehors ? 'dehors' : bord ? 'bord' : null;
      if (z !== P.zone) { P.zone = z; if (z) dit('zone', { ou: z }); }
      sortie = dehors ? sortie + dt : max(0, sortie - dt);
      if (P.assiste && !P.demiTour && dehors && (sortie > 5 || de > 700)) { P.demiTour = true; dit('demi-tour'); }
      if (P.demiTour) {
        if (de < -900 && abs(err) < 60) { P.demiTour = false; dit('demi-tour-fini'); return; }
        c.roulis = borne(err / 35, -0.8, 0.8); c.gaz = max(c.gaz, 0.6);
        c.tangage = a.y < M.hauteur(a.x + a.v.x * 12, a.z + a.v.z * 12) + 220 ? 0.45 : 0;
      } else if (!P.assiste && de > 12000) perdre('Vous avez quitté la région');
    }

    /* ---------- les commandes du joueur ---------- */
    function commander(k, dt) {
      var a = P.a, j, C = fiche.crans, id2;
      c.tangage = nb(k.tangage, 0); c.roulis = nb(k.roulis, 0); c.lacet = nb(k.lacet, 0); c.gaz = nb(k.gaz, c.gaz); c.freins = nb(k.freins, 0);
      var A = k.actions || [];
      for (j = 0; j < A.length; j++) {
        id2 = A[j];
        if (id2 === 'action') P.largue();
        else if (id2 === 'train') {
          if (!fiche.trainRentrant) dit('refus', { txt: 'Le train de cet avion est fixe' });
          else if (a.auSol && c.train) dit('refus', { txt: 'Au sol, le train reste sorti' });
          else { c.train = !c.train; dit('train'); }
        } else if (id2 === 'volets+' || id2 === 'volets-') {
          var n = borne(cran + (id2 === 'volets+' ? 1 : -1), 0, C.length - 1);
          if (C.length < 2) dit('refus', { txt: 'Cet avion n’a pas de volets' });
          else if (n === cran) dit('refus', { txt: n ? 'Pleins volets' : 'Volets déjà rentrés' });
          else { cran = n; c.volets = C[n]; dit('volets'); }
        } else if (id2 === 'aerofreins') { P.aeroMain = !(P.aeroMain || P.aeroAuto); P.aeroAuto = false; dit('aerofreins'); }
        else if (id2 === 'inverseurs') { if (!a.auSol) dit('refus', { txt: 'Inverseurs' + ESP + ': au sol seulement' }); else { c.inverseurs = !c.inverseurs; dit('inverseurs'); } }
      }
      P.cran = cran; P.nCrans = C.length - 1;
      /* au parking : freins serrés tant que la manette est au ralenti, lâchés dès qu’on la pousse */
      if (a.auSol && P.enVol === 0 && c.gaz < 0.04 && a.vsol < 1.5) c.freins = 1;
      if (P.assiste) {
        if (a.auSol && P.enVol > 0 && c.gaz < 0.05) { c.freins = max(c.freins, 0.35); if (fiche.moteur.inverseur) c.inverseurs = a.vsol > 28; } else if (a.auSol && c.gaz > 0.2) c.inverseurs = false;
      }
      if (!a.auSol) c.inverseurs = false;
      majFilet(dt); if (P.filet > 0.02) c.gaz = max(c.gaz, P.filet);
      if (a.auSol && c.gaz > 0.2) P.aeroMain = P.aeroAuto = false;
      c.aerofreins = P.aeroMain || P.aeroAuto ? 1 : 0;
      var e = P.etape;
      c.ecope = id === 'pelican' && (e && (e.type === 'ecoper' || e.type === 'feux') || mission.libre) && a.eau < fiche.eauMax * 0.995 && (P.assiste ? c.tangage < 0.35 : true) && c.gaz > 0.12 ? true : id === 'pelican' ? false : null;
      /* au ras de l’eau, le copilote tient la vitesse d’écopage à la manette ; soutes pleines, il remet tout pour déjauger */
      P.gazAuto = false;
      if (P.assiste && c.ecope && c.gaz > 0.1) {
        if (a.flotte) { c.gaz = borne(0.62 + (VT.ecope[0] * 1.24 - a.vi) * 0.06, 0.05, 1); P.gazAuto = true; } else if (a.hauteur < 40 && a.vi > VT.ecope[1] * 0.9 && c.tangage < 0.2 && a.vz < 1) { c.gaz = min(c.gaz, 0.12); P.gazAuto = true; }
      } else if (P.assiste && id === 'pelican' && a.flotte && a.eau > 1500 && c.gaz > 0.1) { c.gaz = 1; P.gazAuto = true; }
      c.figure = P.assiste && e && e.type === 'figure' && e.d.nom !== 'tonneau' && e.d.nom !== 'boucle' ? e.d.nom : null;
      c.figures = mission.libre ? a.hauteur > 120 : !!e && e.type === 'figure';
    }

    /* ---------- obstacles : le nez et les deux saumons ---------- */
    function heurte() {
      var a = P.a, b = fiche.envergure * 0.46, r;
      if (!M.obstacle || a.hauteur > 190 || a.auSol && a.vsol < 3) return null;
      FG2(a);
      r = M.obstacle(a.x + fwd.x * F.longueur * 0.4, a.y + fwd.y * F.longueur * 0.4, a.z + fwd.z * F.longueur * 0.4, 1.2) || M.obstacle(a.x + rig.x * b, a.y + rig.y * b, a.z + rig.z * b, 0.6) || M.obstacle(a.x - rig.x * b, a.y - rig.y * b, a.z - rig.z * b, 0.6);
      if (r && r.type === 'pylone') return null;
      return r;
    }
    var fwd = { x: 0, y: 0, z: 0 }, rig = { x: 0, y: 0, z: 0 };
    function FG2(a) {
      var q = a.q;
      rig.x = 1 - 2 * (q.y * q.y + q.z * q.z); rig.y = 2 * (q.x * q.y + q.w * q.z); rig.z = 2 * (q.x * q.z - q.w * q.y);
      fwd.x = -2 * (q.x * q.z + q.w * q.y); fwd.y = -2 * (q.y * q.z - q.w * q.x); fwd.z = -(1 - 2 * (q.x * q.x + q.y * q.y));
    }

    /* ---------- la fin ---------- */
    function perdre(cause) { if (P.phase !== 'vol') return; P.phase = 'fini'; P.issue = 'perdu'; P.cause = cause; dit('perdu', { cause: cause }); }
    function gagner() {
      P.phase = 'fini'; P.issue = 'gagne';
      if (!mission.objectifs.some(function (q) { return q.test.type === 'score'; })) { point(1000); P.bonusTemps = point(borne((mission.duree * 78 - P.tempsFinal) * 4, 0, 1000)); }
      if (!P.assiste) point(P.score * 0.25);
      dit('gagne');
    }
    function moyenne(t) { return t.length ? t.reduce(function (s, v) { return s + v; }, 0) / t.length : null; }
    P.objectif = function (t) {
      var S = P.stat, v, T = t.valeur, fini = P.issue === 'gagne', tps = P.tempsFinal && P.phase === 'fini' ? P.tempsFinal : P.temps, m;
      switch (t.type) {
        case 'fini': return { ok: fini, valeur: fini ? 'Oui' : 'Pas encore' };
        case 'temps': return { ok: fini && tps <= T, valeur: duree(tps) };
        case 'touche': return { ok: S.touche !== null && S.touche <= T, valeur: S.touche === null ? '—' : virgule(S.touche, 1) + ESP + 'm/s' };
        case 'axe': return { ok: S.axe !== null && S.axe <= T, valeur: S.axe === null ? '—' : S.axe < 1 ? 'Pile dessus' : Math.round(S.axe) + ESP + 'm' };
        case 'zone': return { ok: S.zone !== null && S.zone <= T, valeur: S.zone === null ? '—' : Math.round(S.zone) + ESP + 'm' };
        case 'score': return { ok: P.score >= T, valeur: milliers(P.score) };
        case 'precision': m = moyenne(S.ecarts); return { ok: m !== null && m <= T, valeur: m === null ? '—' : Math.round(m) + ESP + 'm' };
        case 'sans-choc': return { ok: !S.chocs, valeur: S.chocs ? S.chocs + ESP + 'chocs' : 'Aucun' };
        case 'anneaux': return { ok: S.anneaux >= T, valeur: S.anneaux + ESP + 'sur' + ESP + S.totalAnneaux };
        case 'pylones': return { ok: S.pylones >= T, valeur: S.pylones + ESP + 'sur' + ESP + S.totalPylones };
        case 'altmax': return { ok: S.altmax <= T, valeur: Math.round(S.altmax) + ESP + 'm' };
        case 'altmin': v = S.altmin > 1e8 ? 0 : S.altmin; return { ok: v >= T, valeur: Math.round(v) + ESP + 'm' };
        case 'largages': return { ok: S.largages <= T, valeur: String(S.largages) };
      }
      return { ok: false, valeur: '—' };
    };
    P.resultat = function () {
      var r = { issue: P.issue || 'quitte', score: max(0, Math.round(P.score)), temps: P.phase === 'fini' && P.issue === 'gagne' ? P.tempsFinal : P.temps, realiste: !P.assiste, etoiles: [], details: [] };
      (mission.objectifs || []).forEach(function (q) { var v = P.objectif(q.test); r.etoiles.push(v.ok && r.issue === 'gagne'); r.details.push({ txt: q.txt, valeur: v.valeur, ok: v.ok && r.issue === 'gagne' }); });
      if (P.cause && r.issue === 'perdu') r.cause = P.cause;
      return r;
    };

    /* ---------- le pas ---------- */
    var tRegles = 0, tVisee = 0, neutre = { tangage: 0, roulis: 0, lacet: 0, gaz: 0.5, freins: 0, actions: [] };
    P.pas = function (dt, k) {
      var a = P.a, ev, e;
      if (dt <= 0) return P;
      if (dt > 0.12) dt = 0.12;
      if (P.phase === 'fini') { neutre.gaz = a.auSol ? 0 : c.gaz; k = neutre; }
      av.x = a.x; av.y = a.y; av.z = a.z;
      commander(k, dt);
      if (P.phase === 'vol') majZone(dt);
      V.pas(a, c, milieu, dt);
      while (a.evenements.length) {
        ev = a.evenements.shift();
        if (ev.t === 'touche') surTouche(ev);
        else if (ev.t === 'decolle') dit('decolle', { vitesse: ev.vitesse, eau: ev.eau });
        else if (ev.t === 'decroche') dit('decroche');
        else if (ev.t === 'ecope') dit('ecope');
        else if (ev.t === 'plein') dit('plein');
      }
      if (P.phase !== 'accident' && !a.casse && (e = heurte())) V.casser(a, CAUSES[e.type] || 'Vous avez percuté un obstacle');
      P.enVol = a.auSol || a.flotte ? P.enVol : P.enVol + dt;
      if (P.phase === 'accident') return P;
      if (a.casse) {
        if (P.phase === 'fini') return P;
        P.phase = 'accident'; P.cause = a.casse; P.alarme = null; P.conseil = null; dit('accident', { cause: a.casse });
        return P;
      }
      if (!tChrono && P.etape && P.etape.type !== 'pylones' && (a.vsol > 1.5 || !a.auSol)) tChrono = true;
      if (tChrono && P.phase === 'vol' && !tFin) P.temps += dt;
      P.stat.distance += a.vsol * dt;
      if (!a.auSol && !a.flotte && P.phase === 'vol' && !tFin) { P.stat.altmax = max(P.stat.altmax, a.hauteur); if (P.enVol > 1) P.stat.altmin = min(P.stat.altmin, a.hauteur); }
      majLargages(dt);
      if (P.phase === 'vol') {
        majPiste(); majEtape(dt); majFigures(dt); majCible();
        tRegles += dt; tVisee += dt;
        if (tRegles > 0.16) { choisirPiste(); majPiste(); majAlarme(); conseiller(tRegles); tRegles = 0; }
        if (tVisee > 0.12) {
          tVisee = 0;
          var ty = typeAction(), v = P.visee; e = P.etape;
          v.on = P.assiste && !a.auSol && !a.flotte && a.hauteur > 25 && ((ty === 'eau' && a.eau > 800 && largueT <= 0) || (ty === 'colis' && (mission.libre || (e && (e.type === 'larguer' || e.type === 'radeaux')))));
          if (v.on) {
            var pr = prevoir(ty), g = P.cible;
            v.x = pr.x; v.y = pr.y; v.z = pr.z; v.t = pr.t; v.type = ty;
            v.bon = g.on && (g.type === 'cible' || g.type === 'feu' || g.type === 'radeau') && hyp(pr.x - g.x, pr.z - g.z) < (g.type === 'feu' ? g.rayon * 0.75 : g.type === 'radeau' ? 45 : g.rayon * 0.6) && !(e && e.d.hmax && a.hauteur > e.d.hmax);
          }
        }
        if (tFin) { tFin += dt; if (tFin > 0.9 && (tFin > 45 || P.colis.every(function (q) { return q.fini; }))) gagner(); }
      }
      return P;
    };
    P.fin = perdre;
    P.nomFigure = function (n) { return NOMS_FIG[n]; };
    P.surPasse = function (s) { return sensConnus(PISTES[s.id]); };
    /* réglages changés en vol */
    P.assister = function (oui) { P.assiste = !!oui; R.assistance = oui ? 'assiste' : 'realiste'; V.assistance(P.a, R.assistance); if (P.passages) P.passages.forEach(function (q) { if (q.op) q.op.assistance = R.assistance; }); };
    P.moteurCoupe = function () { return P.a.panne; };
    P.recommencer();
    return P;
  }

  var MOD = { partie: creerPartie, sensPiste: sensPiste, FICHES: FICHES, _montre: montre, _duree: duree };

  /* ================================================================
   * 3. L’image : ce que la mission ajoute au décor
   *    Tout suit l’état des règles ; refaire() reconstruit l’ensemble (départ, reprise).
   * ================================================================ */
  var THREE = null;

  function creerObjets(P, m, scene) {
    var D = m.decor, O = {}, anneaux = {}, pylones = [], balises = [], feux = [], radeaux = [], paras = [], eaux = [], panaches = [], etape = null, iVu = -1, repere = null, tEcume = 0, tPous = 0;
    function retire(o) { if (!o) return; if (o.retirer) o.retirer(); else if (o.arreter) o.arreter(); }
    function vide(l) { while (l.length) retire(l.pop()); }
    function videAnneaux() { for (var k in anneaux) { retire(anneaux[k].o); delete anneaux[k]; } }

    /* ---- les portes d’approche : des équerres de lumière, le long du plan de descente (pilotage assisté) ---- */
    var NP = 11, portes = (function () {
      var p = [], ix = [], k;
      function barre(x0, y0, x1, y1) { var n = p.length / 3; p.push(x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0); ix.push(n, n + 1, n + 2, n, n + 2, n + 3); }
      for (k = 0; k < 4; k++) {
        var sx = k & 1 ? 1 : -1, sy = k & 2 ? 1 : -1, e = 0.055, lo = 0.36;
        barre(sx, sy * 0.6, sx * (1 - lo), sy * (0.6 - e)); barre(sx, sy * 0.6, sx * (1 - e), sy * (0.6 - lo * 0.75));
      }
      var g = new THREE.InstancedBufferGeometry(), mat = new THREE.ShaderMaterial({
        transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, uniforms: { uC: { value: new THREE.Color(0x7fdcff) } },
        vertexShader: 'attribute vec4 aP; attribute vec4 aE; varying float vA;\nvoid main() { vec3 q = position * vec3(aP.w, aP.w, 1.0); vA = aE.z; vec4 v = viewMatrix * vec4(aP.x + q.x * aE.x, aP.y + q.y, aP.z + q.x * aE.y, 1.0); gl_Position = projectionMatrix * v; }',
        fragmentShader: 'uniform vec3 uC; varying float vA;\nvoid main() { gl_FragColor = vec4(uC, vA);\n#include <colorspace_fragment>\n}'
      });
      g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setIndex(ix);
      g.aP = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4).setUsage(THREE.DynamicDrawUsage); g.aE = new THREE.InstancedBufferAttribute(new Float32Array(NP * 4), 4).setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('aP', g.aP); g.setAttribute('aE', g.aE); g.instanceCount = NP;
      var o = new THREE.Mesh(g, mat); o.frustumCulled = false; o.renderOrder = 60; o.visible = false; o.name = 'portes';
      scene.add(o); return o;
    })();
    function majPortes() {
      var a = P.a, e = P.etape, q = P.piste, s, k, n = 0, voir = P.assiste && q && !a.panne && !a.auSol && P.phase === 'vol' && (e ? e.type === 'atterrir' : P.mission.libre && (P.c.train && P.fiche.trainRentrant || P.c.volets > 0.2) && q.d > 0);
      portes.visible = !!voir;
      if (!voir) return;
      s = q.s;
      var pas = P.F.approche / (s.longueur < 800 ? 11 : 7), tg = Math.tan(q.plan * RAD), A = portes.geometry.aP.array, B = portes.geometry.aE.array, w0 = 9 + P.fiche.envergure * 0.75;
      for (k = 0; k < NP; k++) {
        var d = pas * (k + 0.8), x = s.x - s.ux * d, z = s.z - s.uz * d, y = s.y + (d + s.vise) * tg, av = q.d - d, dist = hyp(x - a.x, z - a.z);
        A[n * 4] = x; A[n * 4 + 1] = y; A[n * 4 + 2] = z; A[n * 4 + 3] = w0 + d * 0.006;
        B[n * 4] = -s.uz; B[n * 4 + 1] = s.ux; B[n * 4 + 2] = av < 0 ? 0 : 0.85 * lisse(10, 90, av) * lisse(P.F.approche * 2.4, P.F.approche * 0.5, dist) * (P.assiste ? 1 : 0); B[n * 4 + 3] = 0; n++;
      }
      portes.geometry.aP.needsUpdate = portes.geometry.aE.needsUpdate = true;
    }

    /* ---- anneaux : on n’en montre que quatre d’avance, le chemin reste clair ---- */
    function majAnneaux(e) {
      var k, q, r;
      for (k in anneaux) if (+k < e.i && anneaux[k].e !== 'passe') { r = anneaux[k]; r.e = 'passe'; r.t = 1.1; if (e.faits[+k]) r.o.etat('passe'); else { retire(r.o); delete anneaux[k]; } }
      for (k = e.i; k < min(e.i + 4, e.d.liste.length); k++) {
        q = e.d.liste[k]; r = anneaux[k];
        if (!r) r = anneaux[k] = { o: D.anneau({ x: q.x, y: q.y, z: q.z, cap: q.cap, pente: q.pente || 0, rayon: q.r, etat: 'suivant' }), e: 'suivant', t: 0 };
        if (k === e.i && r.e !== 'prochain') { r.e = 'prochain'; r.o.etat('prochain'); }
      }
    }
    var COUL_PYL = { droite: '#f0452c', gauche: '#2f7df0', porte: '#ffb52e' };
    function etapeNeuve(e) {
      etape = e; iVu = -1; videAnneaux(); vide(balises); retire(repere); repere = null;
      if (!e) return;
      if (e.type === 'larguer') e.d.cibles.forEach(function (q, n) { var b = D.balise({ x: q.x, z: q.z, rayon: q.r, couleur: '#ff9d2e' }); b.n = n; balises.push(b); if (e.faits.indexOf(n) !== -1) retire(balises.pop()); });
      if (e.type === 'ecoper' && P.eau0) balises.push(D.balise({ x: P.eau0.x, z: P.eau0.z, rayon: 90, couleur: '#4cc3ff' }));
    }

    O.refaire = function () {
      vide(pylones); vide(feux); vide(radeaux); while (paras.length) retire(paras.pop().o); eaux.length = 0; vide(panaches);
      P.etapes.forEach(function (e) {
        if (e.type !== 'pylones') return;
        e.d.liste.forEach(function (q) {
          var ux = cos(q.cap * RAD), uz = sin(q.cap * RAD), c = COUL_PYL[q.cote];
          if (q.cote === 'porte') { pylones.push(D.pylone({ x: q.x + ux * 35, z: q.z + uz * 35, hauteur: 25, couleur: c }), D.pylone({ x: q.x - ux * 35, z: q.z - uz * 35, hauteur: 25, couleur: c })); }
          else pylones.push(D.pylone({ x: q.x, z: q.z, hauteur: 25, couleur: c }));
        });
      });
      P.feux.forEach(function (f) { var o = D.feu({ x: f.x, z: f.z, rayon: f.r }); o.vu = 1; feux.push(o); });
      P.radeaux.forEach(function (r) { radeaux.push(D.radeau({ x: r.x, z: r.z })); });
      etapeNeuve(P.etape);
      O.maj(0);
    };
    O.maj = function (dt) {
      var a = P.a, e = P.etape, k, q, r;
      if (e !== etape) etapeNeuve(e);
      if (e && e.type === 'anneaux') majAnneaux(e);
      for (k in anneaux) if (anneaux[k].e === 'passe' && (anneaux[k].t -= dt) < 0) { retire(anneaux[k].o); delete anneaux[k]; }
      if (e && e.type === 'pylones' && e.i !== iVu) {
        iVu = e.i; retire(repere); repere = null; q = e.d.liste[e.i];
        if (q) { r = q.cote === 'porte' ? 0 : q.cote === 'droite' ? 26 : -26; repere = D.balise({ x: q.x + cos(q.cap * RAD) * r, z: q.z + sin(q.cap * RAD) * r, rayon: 16, couleur: '#4cc3ff' }); }
      }
      if (e && e.type === 'larguer') for (k = balises.length - 1; k >= 0; k--) if (e.faits.indexOf(balises[k].n) !== -1) { retire(balises[k]); balises.splice(k, 1); }
      for (k = 0; k < feux.length; k++) { q = P.feux[k].intensite; if (feux[k].vu - q > 0.001) { feux[k].eteindre(q <= 0 ? 1 : feux[k].vu - q); feux[k].vu = q; } }
      for (k = paras.length - 1; k >= 0; k--) {
        r = paras[k]; q = r.q; r.t += dt;
        if (!q.fini) { r.o.pos.x = q.x; r.o.pos.y = q.y; r.o.pos.z = q.z; r.o.vx = q.vx; r.o.vy = q.vy; r.o.vz = q.vz; }
        r.o.maj(dt);
        if (r.t > 90) { retire(r.o); paras.splice(k, 1); }
      }
      for (k = eaux.length - 1; k >= 0; k--) { r = eaux[k]; r.t -= dt; r.o.suivre(a.x, a.y - 1.4, a.z); if (r.t < 0) eaux.splice(k, 1); }
      for (k = panaches.length - 1; k >= 0; k--) { r = panaches[k]; r.t -= dt; r.x = a.x; r.y = a.y; r.z = a.z; if (r.t < 0) { retire(r); panaches.splice(k, 1); } }
      if (a.flotte && a.vsol > 9 && (tEcume -= dt) < 0) { tEcume = 0.13; D.eclabousse(a.x - a.v.x * 0.03, a.z - a.v.z * 0.03, borne(a.vsol / 45, 0.25, 0.85)); }
      if (a.auSol && a.vsol > 8 && !a.casse && (tPous -= dt) < 0 && a._.typeSol !== 'piste') { tPous = 0.16; D.poussiere(a.x, a.y - V_REPOS[a.id], a.z, 0.5); }
      majPortes();
    };
    O.evenement = function (v) {
      var a = P.a, q;
      if (v.t === 'largage') {
        q = v.q;
        if (v.eau) eaux.push({ t: q.duree, o: D.largageEau({ x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, vz: q.vz, litres: q.litres }) });
        else paras.push({ q: q, t: 0, o: D.parachute({ x: q.x, y: q.y, z: q.z, vx: q.vx, vy: q.vy, vz: q.vz }) });
      } else if (v.t === 'fusee') { if (radeaux[v.i]) radeaux[v.i].fusee(); }
      else if (v.t === 'panne') { for (q = 0; q < 3; q++) { var f = D.fumee({ x: a.x, y: a.y, z: a.z, force: 0.5, couleur: '#5b5a5c' }); f.t = 9 + q * 5; panaches.push(f); } }
      else if (v.t === 'touche' && a.auSol) D.poussiere(a.x, a.y - V_REPOS[a.id], a.z, borne(0.5 + v.vz * 0.35, 0.5, 2.4));
      else if (v.t === 'amerri') D.eclabousse(a.x, a.z, borne(0.8 + v.vz * 0.4, 0.8, 2.4));
      else if (v.t === 'accident') {
        if (m.distRivage(a.x, a.z) < 0 && a.y < 12) { D.eclabousse(a.x, a.z, 3); D.eclabousse(a.x + 4, a.z - 3, 2.4); } else D.explosion(a.x, a.y, a.z);
      }
    };
    O.detruire = function () { scene.remove(portes); portes.geometry.dispose(); portes.material.dispose(); };
    return O;
  }
  var V_REPOS = {};

  /* ================================================================
   * 4. Les caméras
   *    poursuite (souple, un peu en retard), pilote (la tête bouge), aile, tour (un point du sol que l’avion dépasse).
   *    regard.x, regard.y : où le joueur a tourné la tête en glissant le doigt sur l’image.
   * ================================================================ */
  var VUES = ['poursuite', 'pilote', 'aile', 'tour'], NOMS_VUES = { poursuite: 'Poursuite', pilote: 'Poste de pilotage', aile: 'Sur l’aile', tour: 'Passage' };

  function creerCamera(P, m, v, ecran) {
    var C = v.camera, cam = new THREE.PerspectiveCamera(50, ecran.l / ecran.h, 1, 330000);
    var K = { cam: cam, nom: 'poursuite', regard: { x: 0, y: 0 }, tient: false, intro: 0, orbite: false, plonge: 0, releve: 0, relever: false, tremble: 0, proche: 1, neuf: true };
    var qa = new THREE.Quaternion(), pa = new THREE.Vector3(), f = new THREE.Vector3(), u = new THREE.Vector3(), r = new THREE.Vector3(), fc = new THREE.Vector3(), uc = new THREE.Vector3(), rc = new THREE.Vector3(), p = new THREE.Vector3(), but = new THREE.Vector3();
    var M4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), qc = new THREE.Quaternion(), qr = new THREE.Quaternion(), HAUT = new THREE.Vector3(0, 1, 0), DROITE = new THREE.Vector3(1, 0, 0), AXE = new THREE.Vector3(0, 0, 1);
    var volt = 0, rec = 1, fov = 50, temps = 0, gL = 1, gj = 0, hL = 0, tete = new THREE.Vector3(), vire = 0, lent = 0, tour = { x: 0, y: 0, z: 0, on: false, t: 0 }, tenu = 0, taille = P.F.longueur;

    K.choisir = function (nom) {
      if (VUES.indexOf(nom) === -1) return;
      K.nom = nom; K.neuf = true; tour.on = false; K.regard.x = K.regard.y = 0;
      v.vue(nom === 'pilote' ? 'pilote' : 'dehors');
    };
    K.suivante = function () { K.choisir(VUES[(VUES.indexOf(K.nom) + 1) % VUES.length]); return K.nom; };
    K.tourner = function (dx, dy) { K.regard.x = borne(K.regard.x + dx, K.nom === 'pilote' ? -2.4 : -20, K.nom === 'pilote' ? 2.4 : 20); K.regard.y = borne(K.regard.y + dy, -1.0, K.nom === 'pilote' ? 1.0 : 0.6); tenu = 0; };
    K.cadre = function () { cam.aspect = ecran.l / ecran.h; cam.updateProjectionMatrix(); };

    function ondes(k, t) { return sin(t * (17.3 + k * 3.1) + k) * 0.5 + sin(t * (29.7 + k * 5.3) + k * 2.7) * 0.32 + sin(t * (7.9 + k * 1.7) + k * 5.1) * 0.4; }

    K.maj = function (dt) {
      var a = P.a, S = P.fiche.vitesses, t, k, w, R = C.poursuite, tr;
      temps += dt;
      qa.set(a.q.x, a.q.y, a.q.z, a.q.w); pa.set(a.x, a.y, a.z);
      f.set(0, 0, -1).applyQuaternion(qa); u.set(0, 1, 0).applyQuaternion(qa); r.set(1, 0, 0).applyQuaternion(qa);
      /* ce qui secoue : rafales, décrochage, vitesse limite, herbe */
      gL += (a.g - gL) * min(1, dt * 2.5); gj += (abs(a.g - gL) - gj) * min(1, dt * 7);
      tr = P.phase === 'accident' ? 0 : min(1, gj * 1.5 + 0.55 * lisse(0.15, 0.8, a.decrochage) + 0.4 * lisse(0.92, 1.05, a.vi / S.vne) + (a.auSol ? borne(a.vsol / 45, 0, 1) * (a._.typeSol === 'piste' ? 0.16 : 0.7) : 0.035));
      K.tremble += (tr - K.tremble) * min(1, dt * 8);
      /* le regard revient seul devant, un instant après qu’on a levé le doigt */
      tenu += dt;
      if (K.orbite) K.regard.x += dt * 0.16;
      else if (!K.tient && tenu > (K.nom === 'pilote' ? 1.1 : 2.2)) { k = Math.exp(-dt * 3.2); K.regard.x = Math.atan2(sin(K.regard.x), cos(K.regard.x)) * k; K.regard.y *= k; }

      if (K.nom === 'pilote' && !K.orbite) {
        var g0 = C.pilote;
        /* la tête : tassée par les g, portée vers l’avant au freinage, tournée vers l’intérieur du virage */
        k = min(1, dt * 7);
        tete.y += (borne(-(a.g - 1) * 0.022, -0.06, 0.05) + ondes(1, temps) * 0.006 * K.tremble - tete.y) * k;
        tete.x += (borne(-a.bille * 0.02, -0.04, 0.04) + ondes(2, temps) * 0.004 * K.tremble - tete.x) * k;
        vire += (borne(a.roulis, -60, 60) / 60 * (a.auSol ? 0 : 0.17) - vire) * min(1, dt * 1.8);
        p.set(g0.x + tete.x, g0.y + tete.y, g0.z).applyQuaternion(qa).add(pa);
        cam.position.copy(p);
        cam.quaternion.copy(qa).multiply(qr.setFromAxisAngle(HAUT, -vire - K.regard.x)).multiply(qr.setFromAxisAngle(DROITE, g0.tangage * RAD + K.regard.y + ondes(3, temps) * 0.0022 * K.tremble)).multiply(qr.setFromAxisAngle(AXE, vire * 0.35));
        fov += (g0.fov - 8 - fov) * (K.neuf ? 1 : min(1, dt * 4)); K.neuf = false;
        K.proche = m.precision(a.hauteur, true).proche;
        objectif(fov); return;
      }
      if (K.nom === 'aile' && !K.orbite) {
        var c = C.aile;
        p.set(c.x, c.y + ondes(1, temps) * 0.012 * K.tremble, c.z); but.set(c.vers.x, c.vers.y, c.vers.z).sub(p);
        qr.setFromAxisAngle(HAUT, -K.regard.x); but.applyQuaternion(qr); but.y += K.regard.y * but.length();
        p.applyQuaternion(qa).add(pa); but.applyQuaternion(qa).add(p);
        cam.up.copy(u); cam.position.copy(p); cam.lookAt(but);
        fov = 56; K.neuf = false; K.proche = 0.3; objectif(fov); return;
      }
      if (K.nom === 'tour' && !K.orbite) {
        var T = C.tour; k = max(-T.z, a.vsol * 2.6);
        t = tour.on ? sqrt((tour.x - a.x) * (tour.x - a.x) + (tour.y - a.y) * (tour.y - a.y) + (tour.z - a.z) * (tour.z - a.z)) : 0;
        var recule = tour.on && (tour.x - a.x) * a.v.x + (tour.z - a.z) * a.v.z < 0;
        if (!tour.on || (recule && t > k * 1.5) || t > k * 3.2) {
          /* on se poste devant l’avion, à côté de sa route, un coup à droite, un coup à gauche */
          tour.cote = -(tour.cote || -1); w = a.vsol > 4 ? 1 / a.vsol : 0;
          var dx = w ? a.v.x * w : f.x, dz = w ? a.v.z * w : f.z;
          tour.x = a.x + dx * k - dz * T.x * tour.cote; tour.z = a.z + dz * k + dx * T.x * tour.cote;
          var sol = max(0, m.hauteur(tour.x, tour.z));
          tour.y = a.hauteur < 90 ? sol + T.y : max(sol + T.y, a.y + a.vz * 2.6 - T.x * 0.35);
          tour.on = true;
        }
        p.set(tour.x, max(tour.y, m.hauteur(tour.x, tour.z) + 1.5), tour.z);
        cam.up.set(0, 1, 0); cam.position.copy(p); but.copy(pa); cam.lookAt(but);
        t = p.distanceTo(pa); fov = borne(2 * Math.atan(taille * 1.25 / max(t, 1)) * DEG, 7, 44); K.neuf = false;
        K.proche = max(1, min(4, t * 0.1)); objectif(fov); return;
      }

      /* ---- poursuite (et tour d’honneur : la même, qui tourne autour de l’avion) ---- */
      fc.copy(f);
      if (a.vsol > 15 && !a.casse) { k = 0.45 / max(1, sqrt(a.v.x * a.v.x + a.v.y * a.v.y + a.v.z * a.v.z)); fc.multiplyScalar(0.55); fc.x += a.v.x * k; fc.y += a.v.y * k; fc.z += a.v.z * k; }
      /* en voltige la caméra bascule avec l’avion ; le reste du temps elle garde l’horizon presque droit */
      if (abs(f.y) > 0.72) volt = min(1, volt + dt * 2.6); else if (abs(f.y) < 0.4 && u.y > 0.35) volt = max(0, volt - dt * 0.8);
      if (a.casse || a.auSol) volt = 0;
      w = melange(0.3, 1, volt); fc.y *= melange(0.82, 1, volt);
      if (K.orbite) { w = 0; fc.y = 0; if (fc.lengthSq() < 1e-3) fc.set(u.x, 0, u.z); }   /* tour d’honneur : bien à plat */
      fc.normalize();
      uc.set(u.x * w, u.y * w + 1 - w, u.z * w); rc.crossVectors(fc, uc); if (rc.lengthSq() < 1e-4) rc.copy(r); rc.normalize(); uc.crossVectors(rc, fc); fc.negate();
      M4.makeBasis(rc, uc, fc); qt.setFromRotationMatrix(M4);
      if (K.neuf) { qc.copy(qt); rec = 1; } else qc.slerp(qt, 1 - Math.exp(-dt * melange(3.1, 5.2, volt)));
      /* l’avion s’éloigne quand il accélère, se rapproche quand il freine */
      lent += (borne((a.accel.x * f.x + a.accel.y * f.y + a.accel.z * f.z) / 9, -0.6, 1) - lent) * min(1, dt * 1.6);
      if (lent !== lent) lent = 0;
      rec = 1 + 0.10 * lent;
      var ang = -K.regard.x, i = 0, H = R.haut, L = R.recul * rec;
      if (K.intro > 0) { K.intro = max(0, K.intro - dt / 5.2); i = K.intro * K.intro * (3 - 2 * K.intro); ang += i * 2.55; L *= 1 + 0.35 * sin(i * PI); H *= 1 - 0.45 * i; }
      if (K.orbite) { H *= 0.8; L *= 1.02; }
      /* largage en vue : la caméra monte et se penche, on voit le sol sous le nez */
      K.plonge += ((P.visee.on && P.cible.on && P.cible.dist < 2200 && !K.orbite ? 1 : 0) - K.plonge) * min(1, dt * 1.3); H *= 1 + 0.5 * K.plonge;
      qr.copy(qc).multiply(qt.setFromAxisAngle(HAUT, ang)).multiply(qt.setFromAxisAngle(DROITE, -borne(K.regard.y, -0.9, 0.3)));
      f.set(0, 0, -1).applyQuaternion(qr); u.set(0, 1, 0).applyQuaternion(qr); r.set(1, 0, 0).applyQuaternion(qr);
      p.copy(pa).addScaledVector(f, -L).addScaledVector(u, H);
      t = K.tremble * taille * 0.007; p.addScaledVector(u, ondes(1, temps) * t).addScaledVector(r, ondes(2, temps) * t);
      /* tour d’honneur et arrivée : on regarde l’avion ; en vol : loin devant lui */
      k = K.orbite ? 1 : max(i, lisse(0.5, 1.4, abs(ang)));
      but.copy(pa).addScaledVector(f, L * 0.9 * (1 - k)).addScaledVector(u, H * (melange(0.28, 0.1, k) - 0.62 * K.plonge * (1 - k)));
      /* un panneau couvre le bas de l’image : l’avion remonte dans le tiers du haut */
      K.releve += ((K.relever && K.orbite ? 1 : 0) - K.releve) * min(1, dt * 1.8); if (K.releve > 0.01) but.addScaledVector(u, -0.25 * L * K.releve);
      /* jamais sous le sol ni sous la mer */
      t = max(m.hauteur(p.x, p.z), 0) + (a.auSol ? 1.1 : 2.2); hL += (max(0, t - p.y) - hL) * (K.neuf ? 1 : min(1, dt * 6)); p.y += max(hL, t - p.y > 0 ? t - p.y : 0);
      cam.up.copy(u); cam.position.copy(p); cam.lookAt(but);
      t = 47 + 9 * lisse(S.vref, S.vne, a.vi) + 3 * lent; fov += (t - fov) * (K.neuf ? 1 : min(1, dt * 1.5));
      K.neuf = false; K.proche = min(L * 0.3, m.precision(p.y - m.hauteur(p.x, p.z), false).proche);
      objectif(fov);
    };
    function objectif(v2) {
      if (abs(cam.fov - v2) < 0.02 && cam.near === K.proche) return;
      cam.fov = v2; cam.near = K.proche; cam.far = 330000; cam.updateProjectionMatrix();
    }
    return K;
  }

  /* ================================================================
   * 5. Les instruments à l’écran (HUD)
   *    Les textes changent dix fois par seconde, et seulement s’ils ont changé ; les repères bougent par transform.
   * ================================================================ */
  function esc(t) { return GG.esc ? GG.esc(String(t)) : String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function pic(d, w) { return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; }
  var PICS = {
    radio: pic('<path d="M12 13v7M8.500 20h7"/><circle cx="12" cy="10" r="2.200"/><path d="M7.600 14.400a6.200 6.200 0 010-8.800M16.400 5.600a6.200 6.200 0 010 8.800M4.800 17.200a10 10 0 010-14.400M19.200 2.800a10 10 0 010 14.400"/>'),
    main: '<svg viewBox="0 0 60 72" aria-hidden="true"><path d="M24 68c-7-9-15-17-18-25-1.500-4 3.500-6.500 6.500-3l6 7V13c0-6.500 9-6.500 9 0v18l3-.5c2-3 6.500-2.500 7.500.5 3-1.500 6.500 0 7 3 3.500-1 7 1 7 5.500 0 13-2 20-6 28.500z" fill="#fff" stroke="#0a2148" stroke-width="2.500" stroke-linejoin="round"/></svg>',
    tel: '<svg viewBox="0 0 90 56" aria-hidden="true"><rect x="5" y="8" width="80" height="40" rx="7" fill="#0f2a58" stroke="#fff" stroke-width="3"/><path d="M20 38l14-16 10 10 8-7 18 13z" fill="#4cc3ff"/><circle cx="62" cy="19" r="4" fill="#ffd76a"/></svg>'
  };
  var ALARMES = {
    decrochage: ['Décrochage', 'Poussez le manche, pleins gaz'], survitesse: ['Trop vite', 'Réduisez les gaz et redressez'], terrain: ['Terrain', 'Tirez, tirez'],
    train: ['Train rentré', 'Sortez le train'], zone: ['Vous quittez la région', 'Faites demi-tour'], volets: ['Volets', 'Trop vite pour les volets']
  };

  /* en inclinaison, il n’y a plus de manche à l’écran : le moniteur dit le geste du téléphone. Phrase d’origine → phrase dite */
  function motsTel(inverse) {
    var v = inverse ? 'vers l’avant' : 'vers vous', a = inverse ? 'vers vous' : 'vers l’avant', D = ESP + ': ', m = {};
    m['Tirez doucement le manche'] = 'Téléphone ' + v + ', doucement'; m['Tirez doucement pour monter'] = 'Téléphone ' + v + ' pour monter';
    m['Un peu bas' + D + 'tirez doucement'] = 'Un peu bas' + D + 'téléphone ' + v; m['Un peu haut' + D + 'poussez doucement'] = 'Un peu haut' + D + 'téléphone ' + a;
    m['Poussez un peu' + D + 'gardez de la vitesse'] = 'Téléphone ' + a + D + 'gardez de la vitesse'; m['Visez le repère, sans tirer sur le manche'] = 'Visez le repère, sans relever le nez';
    m['Poussez très doucement jusqu’à toucher l’eau'] = 'Très doucement ' + a + ', jusqu’à toucher l’eau'; m['Soutes pleines' + D + 'tirez le manche, on remonte'] = 'Soutes pleines' + D + 'téléphone ' + v + ', on remonte';
    m['Poussez le manche à droite' + D + 'elle pivote sur l’aile'] = 'Penchez à droite' + D + 'elle pivote sur l’aile'; m['Lâchez le manche, elle tient sur le dos'] = 'Revenez au neutre, elle tient sur le dos';
    m['Pleins gaz, puis tirez doucement le manche'] = 'Pleins gaz, puis téléphone ' + v + ', doucement'; m['Un tonneau' + D + 'le manche à fond d’un côté'] = 'Un tonneau' + D + 'penchez à fond d’un côté';
    m['Tenez le manche de ce côté'] = 'Restez penché de ce côté'; m['Manche à fond à droite, et tenez'] = 'Penchez à fond à droite, et tenez'; m['Tirez le manche à fond, et tenez'] = 'Téléphone ' + v + ', à fond, et tenez';
    m['Manche à fond à droite, jusque sur le dos'] = 'Penchez à fond à droite, jusque sur le dos'; m['Manche à droite, et tenez trois secondes'] = 'Penchez à droite, et tenez trois secondes';
    m['Tirez à fond jusqu’à la verticale'] = 'Téléphone ' + v + ', à fond, jusqu’à la verticale'; m['Poussez le manche, pleins gaz'] = 'Téléphone ' + a + ', pleins gaz';
    return m;
  }

  function creerHud(ecran, P, K, R) {
    var H = { mode: 'plein' }, racine = document.createElement('div'), mots = motsTel(R.inverse), mission = P.mission, avia = R.unites === 'aviation', cache = {};
    racine.className = 'av-hud';
    racine.innerHTML =
      '<div class="av-gauche"><div class="av-etape"><div class="av-et-1"><span class="av-pas"></span><b class="av-chrono"></b></div><div class="av-et-txt"></div><div class="av-et-j"><i></i></div><div class="av-et-3"></div></div><div class="av-puces"></div><div class="av-lunette"><u></u><i></i><s></s><b></b></div></div>' +
      '<div class="av-haut"><div class="av-cap"><div class="av-cap-r"></div><i class="av-cap-c"></i><b class="av-cap-v"></b></div></div><div class="av-radio" aria-live="polite">' + PICS.radio + '<span></span></div>' +
      '<div class="av-alarme" role="alert"><b></b><span></span></div>' +
      '<div class="av-toasts"></div>' +
      '<div class="av-bas"><div class="av-conseil"><span></span></div>' +
      '<div class="av-barre"><div class="av-vit"><small>Vitesse</small><b></b><em></em></div><div class="av-alt"><small></small><b></b><em></em></div><div class="av-vz"><small>Montée</small><b></b><em></em></div></div></div>' +
      '<div class="av-horizon"><i></i><i></i></div>' +
      '<svg class="av-vecteur" viewBox="0 0 48 24" aria-hidden="true"><path d="M2 12h13M33 12h13M24 3V-2" /><circle cx="24" cy="12" r="7"/></svg>' +
      '<div class="av-cible"><i></i><i></i><i></i><i></i><span></span></div>' +
      '<div class="av-fleche"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3l15 27-15-7-15 7z"/></svg></div><div class="av-fleche-d"></div>' +
      '<div class="av-visee"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="33"/><circle cx="40" cy="40" r="4"/><path d="M40 2v12M40 66v12M2 40h12M66 40h12"/></svg></div>' +
      '<div class="av-ils"><div class="av-loc"><u></u><u></u><s></s><u></u><u></u><i></i></div><div class="av-gs"><u></u><u></u><s></s><u></u><u></u><i></i></div></div>' +
      '<div class="av-geste"><span class="av-geste-piste"></span><span class="av-geste-main">' + PICS.main + '</span></div>' +
      '<div class="av-titre"><small></small><b></b></div>';
    ecran.hud.appendChild(racine);
    function $(s) { return racine.querySelector(s); }
    var E = {
      etape: $('.av-etape'), pas: $('.av-pas'), chrono: $('.av-chrono'), txt: $('.av-et-txt'), jauge: $('.av-et-j i'), l3: $('.av-et-3'), cap: $('.av-cap'), ruban: $('.av-cap-r'), capV: $('.av-cap-v'), capC: $('.av-cap-c'),
      radio: $('.av-radio'), radioT: $('.av-radio span'), alarme: $('.av-alarme'), alB: $('.av-alarme b'), alS: $('.av-alarme span'), toasts: $('.av-toasts'), conseil: $('.av-conseil'), conseilT: $('.av-conseil span'), puces: $('.av-puces'), barre: $('.av-barre'),
      vit: $('.av-vit'), vitB: $('.av-vit b'), vitE: $('.av-vit em'), altS: $('.av-alt small'), altB: $('.av-alt b'), altE: $('.av-alt em'), vzB: $('.av-vz b'), vzE: $('.av-vz em'), horizon: $('.av-horizon'), vecteur: $('.av-vecteur'), cible: $('.av-cible'), coins: racine.querySelectorAll('.av-cible i'), cibleT: $('.av-cible span'),
      fleche: $('.av-fleche'), flecheD: $('.av-fleche-d'), visee: $('.av-visee'), lunette: $('.av-lunette'), lunI: $('.av-lunette i'), lunB: $('.av-lunette b'), ils: $('.av-ils'), loc: $('.av-loc i'), gs: $('.av-gs i'), geste: $('.av-geste'), piste: $('.av-geste-piste'), main: $('.av-geste-main'), titre: $('.av-titre')
    };
    /* le ruban de cap : gradué de −90 à 450, il glisse sous son repère */
    var PPD = 2.6, r = '', k, NOMS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' };
    for (k = -90; k <= 450; k += 15) { var n = cap360(k); r += '<span class="' + (NOMS[n] !== undefined ? 'p' : '') + '" style="left:' + ((k + 90) * PPD).toFixed(1) + 'px">' + (NOMS[n] !== undefined ? NOMS[n] : n % 30 === 0 ? n : '') + '</span>'; }
    E.ruban.innerHTML = r; E.ruban.style.width = 540 * PPD + 'px';

    function txt(id, el, t) { if (cache[id] !== t) { cache[id] = t; el.textContent = t; } }
    function classe(id, el, c, oui) { oui = !!oui; if (cache[id] !== oui) { cache[id] = oui; el.classList.toggle(c, oui); } }
    function vitesse(v) { return Math.round(avia ? v * 1.94384 : v * 3.6); }
    function altitude(h) { return Math.round(avia ? h * 3.28084 : h); }
    function distance(d) { if (avia) { d /= 1852; return virgule(d, d < 10 ? 1 : 0) + ESP + 'nq'; } return d < 1000 ? Math.round(d / 10) * 10 + ESP + 'm' : virgule(d / 1000, 1) + ESP + 'km'; }
    H.unites = function (n) { avia = n === 'aviation'; cache.uv = null; H.textes(); };
    H.distance = distance;

    /* ---------- projection ---------- */
    var tv = 1, th = 1, el = null, L2 = 0, H2 = 0, V = { x: 0, y: 0, z: 0, k: 0 };
    function prepare() { el = K.cam.matrixWorldInverse.elements; tv = Math.tan(K.cam.fov * RAD / 2); th = tv * K.cam.aspect; L2 = ecran.l / 2; H2 = ecran.h / 2; }
    function versCam(x, y, z, w) { V.x = el[0] * x + el[4] * y + el[8] * z + el[12] * w; V.y = el[1] * x + el[5] * y + el[9] * z + el[13] * w; V.z = -(el[2] * x + el[6] * y + el[10] * z + el[14] * w); if (V.z > 0.01) { V.px = L2 + V.x / V.z / th * L2; V.py = H2 - V.y / V.z / tv * H2; } return V; }
    function place(e, x, y, plus) { e.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)' + (plus || ''); }
    function voir(id, e, oui) { oui = !!oui; if (cache[id] !== oui) { cache[id] = oui; e.style.visibility = oui ? 'visible' : 'hidden'; } }

    /* ---------- les repères, à chaque image ---------- */
    var taille = 60, IL = 0, IP = 0, COINS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    H.image = function (dt) {
      var a = P.a, g = P.cible, dedans = K.nom === 'pilote', vol = P.phase === 'vol' && !K.orbite, q, x, y, s, k;
      prepare();
      /* cap */
      var c = a.auSol && a.vsol < 8 ? a.cap : a.route; if (c > 270) c -= 360; if (H.capL === undefined) H.capL = c; var dc = ecart(c - H.capL); H.capL += dc * min(1, dt * 10 + (dt ? 0 : 1)); if (H.capL > 270) H.capL -= 360; else if (H.capL < -90) H.capL += 360;
      E.ruban.style.transform = 'translate3d(' + (-(H.capL + 90) * PPD).toFixed(1) + 'px,0,0)';
      var vers = g.capSeul ? g.cap : g.on ? capVers(g.x - a.x, g.z - a.z) : null;
      voir('capC', E.capC, vers !== null && vol);
      if (vers !== null) place(E.capC, borne(ecart(vers - c) * PPD, -96, 96), 0);
      /* horizon et vecteur vitesse */
      var w = K.cam.matrixWorld.elements, ry = w[1], uy = w[5], fy = -w[9], n2 = ry * ry + uy * uy;
      var hor = vol && !dedans && !a.auSol && n2 > 0.02 && K.nom === 'poursuite';
      if (hor) { x = -fy * ry / n2 / tv * H2; y = fy * uy / n2 / tv * H2; hor = abs(y) < H2 * 0.92 && abs(x) < L2; if (hor) place(E.horizon, L2 + x, H2 + y, ' rotate(' + (Math.atan2(ry, uy) * DEG).toFixed(2) + 'deg)'); }
      voir('hor', E.horizon, hor);
      var vv = vol && !dedans && a.vsol > 12 && !a.auSol && K.nom === 'poursuite';
      if (vv) { versCam(a.v.x, a.v.y, a.v.z, 0); vv = V.z > 0 && abs(V.px - L2) < L2 * 0.95 && abs(V.py - H2) < H2 * 0.95; if (vv) place(E.vecteur, V.px, V.py); }
      voir('vv', E.vecteur, vv);
      /* la cible : un cadre sur l’image, ou une flèche au bord si elle est hors champ */
      var cad = false, fle = false;
      if (vol && g.on && K.nom !== 'tour') {
        versCam(g.x, g.y, g.z, 1);
        var bx = L2 * 0.90, by = H2 * 0.80;
        if (V.z > 1 && abs(V.px - L2) < bx && abs(V.py - H2) < by) {
          cad = true;
          s = g.type === 'anneau' || g.type === 'cible' || g.type === 'feu' ? borne(g.rayon / V.z / tv * H2 * 1.12, 17, H2 * (g.type === 'anneau' ? 0.62 : 0.3)) : g.type === 'entree' ? 26 : 18;
          taille += (s - taille) * min(1, dt * 12 + (dt ? 0 : 1));
          place(E.cible, V.px, V.py);
          if (abs(taille - (cache.tc || 0)) > 0.4) { cache.tc = taille; for (k = 0; k < 4; k++) E.coins[k].style.transform = 'translate3d(' + (COINS[k][0] * taille).toFixed(1) + 'px,' + (COINS[k][1] * taille).toFixed(1) + 'px,0) rotate(' + k * 90 + 'deg)'; E.cibleT.style.transform = 'translate3d(-50%,' + (taille + 5).toFixed(1) + 'px,0)'; }
          classe('nu', E.cible, 'nu', g.type === 'piste' && P.assiste && !a.panne && g.dist < P.F.approche);
          E.cible.style.opacity = (g.type === 'anneau' ? lisse(1.0, 0.7, taille / (H2 * 0.62)) : 1).toFixed(2);
        } else {
          fle = true; x = V.x; y = -V.y; if (V.z < 0 && abs(x) < abs(V.z) * 0.15) x = x < 0 ? -abs(V.z) : abs(V.z);
          s = Math.atan2(y, x); if (V.z < 0) s = Math.atan2(y * 0.35, x);
          q = 1 / sqrt(pow2(cos(s) / (L2 * 0.5)) + pow2(sin(s) / (H2 * 0.54)));
          x = L2 + cos(s) * q; y = H2 + sin(s) * q;
          place(E.fleche, x, y, ' rotate(' + (s * DEG + 90).toFixed(1) + 'deg)'); place(E.flecheD, x - cos(s) * 34, y - sin(s) * 28);
        }
      }
      voir('cib', E.cible, cad); voir('fle', E.fleche, fle); voir('fleD', E.flecheD, fle);
      /* le point de chute prévu */
      var vi = vol && P.visee.on && K.nom !== 'tour';
      if (vi) {
        versCam(P.visee.x, P.visee.y, P.visee.z, 1); vi = V.z > 5 && abs(V.px - L2) < L2 && abs(V.py - H2) < H2;
        if (vi) { s = borne(24 / V.z / tv * H2, 13, 60) / 33; place(E.visee, V.px, V.py, ' scale(' + s.toFixed(3) + ',' + (s * borne((K.cam.position.y - P.visee.y) / V.z * 1.15, 0.3, 1)).toFixed(3) + ')'); }
      }
      cache.gene = vi && V.py > H2 * 1.24 && abs(V.px - L2) < 200;      /* le rond passe sur le bandeau de conseil */
      voir('vis', E.visee, vi); classe('visB', E.visee, 'bon', P.visee.bon);
      /* la lunette de largage : vue du dessus, au centre le point de chute prévu, l’anneau est la cible */
      var lu = vol && P.visee.on && g.on && (g.type === 'cible' || g.type === 'feu' || g.type === 'radeau') && g.dist < 2600;
      if (lu) {
        x = g.x - P.visee.x; y = g.z - P.visee.z; s = hyp(x, y); q = Math.atan2(x, -y) - a.route * RAD; k = 41 * Math.pow(min(1, s / 900), 0.55);
        place(E.lunI, sin(q) * k, -cos(q) * k);
      }
      if (cache.lu !== lu) { cache.lu = lu; E.lunette.style.display = lu ? 'block' : 'none'; }
      classe('luB', E.lunette, 'bon', P.visee.bon);
      /* ILS : deux échelles, l’aiguille au centre quand on y est */
      var I = P.ils, il = vol && !dedans && K.nom !== 'tour' && I.actif && !a.auSol && P.etape && (P.etape.d.ils || (P.etapes[P.i + 1] && P.etapes[P.i + 1].d.ils) || (P.a.id === 'comete' && P.etape.type === 'atterrir'));
      voir('ils', E.ils, il);
      if (il) { IL += (I.loc - IL) * min(1, dt * 5); IP += (I.pente - IP) * min(1, dt * 5); place(E.loc, IL * 74, 0, ' rotate(45deg)'); place(E.gs, 0, -IP * 56, ' rotate(45deg)'); }
    };
    function pow2(v) { return v * v; }

    /* ---------- les textes ---------- */
    var tT = 0, tR = 0, tA = 0, fileR = [], PU = {}, tConseil = 0, dConseil = '', tVise = 0;
    function puce(id, texte, genre) {
      var p = PU[id];
      if (!texte) { if (p && p.on) { p.on = false; p.el.style.display = 'none'; } return; }
      if (!p) { p = PU[id] = { el: document.createElement('span'), on: false }; E.puces.appendChild(p.el); }
      if (!p.on) { p.on = true; p.el.style.display = ''; }
      if (p.t !== texte) { p.t = texte; p.el.textContent = texte; }
      if (p.g !== genre) { p.g = genre; p.el.className = genre || ''; }
    }
    H.textes = function () {
      var a = P.a, e = P.etape, S = P.fiche.vitesses, C = P.fiche.crans, vol = P.phase === 'vol', t, g = P.cible;
      if (cache.uv !== avia) { cache.uv = avia; E.vitE.textContent = avia ? 'kt' : 'km/h'; E.altE.textContent = avia ? 'ft' : 'm'; E.vzE.textContent = avia ? 'ft/min' : 'm/s'; }
      txt('v', E.vitB, vitesse(a.auSol && a.vi < 4 ? a.vsol : a.vi));
      classe('vb', E.vit, 'bas', !a.auSol && !a.flotte && a.vi < a.vs * 1.18); classe('vh', E.vit, 'haut', a.vi > S.vne * 0.96);
      txt('al', E.altB, milliers(altitude(max(0, a.y))));
      txt('as', E.altS, a.hauteur < 400 && !a.auSol && a.y - a.hauteur > 12 ? 'Sol ' + altitude(max(0, a.hauteur)) : 'Altitude');
      t = avia ? Math.round(a.vz * 196.85 / 50) * 50 : Math.round(a.vz * 10) / 10; txt('vz', E.vzB, (t > 0 ? '+' : t < 0 ? '−' : '') + (avia ? milliers(abs(t)) : virgule(abs(t), 1)));
      txt('cv', E.capV, ('00' + (Math.round(cap360(H.capL || 0)) % 360 || 360)).slice(-3) + '°');
      /* étape */
      voir('et', E.etape, !!e || mission.libre);
      if (e) {
        var n = P.etapes.length; txt('pas', E.pas, 'Étape ' + (P.i + 1) + ' sur ' + n);
        txt('txt', E.txt, R.inclinaison && mots[e.d.txt] || e.d.txt);
        t = e.type === 'anneaux' || e.type === 'pylones' ? (e.type === 'anneaux' ? 'Anneau ' : 'Pylône ') + min(e.i + 1, e.d.liste.length) + ' sur ' + e.d.liste.length : e.type === 'feux' ? e.n + ' éteint' + (e.n > 1 ? 's' : '') + ' sur ' + P.feux.length : e.type === 'radeaux' ? (e.n || 0) + ' secouru' + (e.n > 1 ? 's' : '') + ' sur ' + P.radeaux.length : e.type === 'ecoper' ? milliers(a.eau) + ESP + 'L' : e.type === 'altitude' ? altitude(max(0, a.hauteur)) + ' / ' + altitude(e.d.min) + (avia ? ESP + 'ft' : ESP + 'm') : '';
        txt('l3', E.l3, t);
        var j = P.progres.toFixed(2); if (cache.j !== j) { cache.j = j; E.jauge.style.transform = 'scaleX(' + j + ')'; }
      } else if (mission.libre) { txt('pas', E.pas, 'Vol libre'); txt('txt', E.txt, mission.lieu || 'Côte d’Azur'); txt('l3', E.l3, P.piste && P.piste.aligne && P.piste.d > 0 && !a.auSol ? 'Piste ' + P.piste.s.nom + ' à ' + distance(P.piste.d) : ''); classe('jl', E.etape, 'sansj', true); }
      txt('ch', E.chrono, montre(P.temps));
      /* cible */
      if (cache.lu) txt('lub', E.lunB, P.visee.bon ? 'Larguez' : Math.round(min(9999, hyp(g.x - P.visee.x, g.z - P.visee.z)) / 10) * 10 + ESP + 'm');
      if (g.on && vol) { t = distance(g.dist); txt('cd', E.cibleT, g.dist < 60 || cache.lu ? '' : (g.txt && g.type !== 'anneau' ? g.txt + ' · ' : '') + t); txt('fd', E.flecheD, t); }
      /* conseil : tenu une demi-seconde au moins, il ne clignote pas */
      var co = P.conseil && vol && K.intro < 0.35 ? P.conseil.txt : '';
      if (R.inclinaison) co = mots[co] || co;
      /* « amenez le viseur… » : cinq secondes suffisent, ensuite la lunette et le rond disent tout, et ils ont besoin de la place */
      if (!P.conseil || P.conseil.id !== 'vise') tVise = 0; else if ((tVise += 0.1) > 5 && cache.lu || cache.gene) co = '';
      if (P.zone === 'dehors' && P.demiTour) co = 'Le copilote fait demi-tour';
      if (co !== dConseil) { tConseil += 0.1; if (tConseil > 0.25 || !dConseil) { dConseil = co; tConseil = 0; if (co) txt('co', E.conseilT, co); classe('con', E.conseil, 'on', !!co); } } else tConseil = 0;
      classe('coh', E.conseil, 'haut', !!cache.gene);
      classe('cof', E.conseil, 'fort', P.conseil && (P.conseil.id === 'largue' || P.conseil.id === 'arrondi'));
      /* alarme */
      var al = vol && P.alarme && ALARMES[P.alarme];
      if (al) { txt('ab', E.alB, al[0]); txt('as2', E.alS, R.inclinaison && mots[al[1]] || al[1]); }
      classe('ala', E.alarme, 'on', !!al);
      /* voyants */
      var dedans = K.nom === 'pilote';
      if (C.length > 1) puce('volets', P.cran ? 'Volets ' + P.cran + '/' + P.nCrans : '', '');
      if (P.fiche.trainRentrant) puce('train', a.train > 0.02 && a.train < 0.98 ? 'Train…' : a.train >= 0.98 ? 'Train sorti' : '', a.train >= 0.98 ? 'ok' : 'bouge');
      if (P.fiche.eauMax) puce('eau', a.eau > 50 || a.ecope ? 'Eau ' + milliers(Math.round(a.eau / 50) * 50) + ESP + 'L' : '', a.ecope ? 'bouge' : 'eau');
      puce('aero', a.aerofreins > 0.05 ? 'Aérofreins' : '', 'bouge'); puce('inv', a.inverseurs > 0.1 ? 'Inverseurs' : '', 'bouge');
      puce('fum', P.fumee ? 'Fumigène' : '', 'eau'); puce('panne', a.panne ? 'Moteur coupé' : '', 'mal'); puce('cop', (P.filet > 0.05 || P.gazAuto) && vol ? 'Copilote aux gaz' : '', 'bouge');
      classe('ded', racine, 'dedans', dedans);
    };
    H.texteImage = function (dt) {
      tT += dt; if (tT > 0.1) { tT = 0; H.textes(); }
      if (tR > 0 && (tR -= dt) <= 0) { if (fileR.length) radioSuivante(); else parle(false); }
      if (tA > 0 && (tA -= dt) <= 0) E.titre.classList.remove('on');
    };
    /* ---------- radio, annonces, points ---------- */
    /* la radio prend la place du compas le temps de parler : le ciel devant l’avion reste libre */
    function parle(oui) { E.radio.classList.toggle('on', oui); racine.classList.toggle('parle', oui); }
    function radioSuivante() { var t = fileR.shift(); E.radioT.textContent = t; E.radio.classList.remove('on'); void E.radio.offsetWidth; parle(true); tR = borne(2.4 + t.length * 0.062, 3.6, 10); }
    H.radio = function (t, vite) { if (!t) return; if (vite) fileR.length = 0; fileR.push(t); if (tR <= 0 || vite) radioSuivante(); };
    H.toast = function (t, genre) {
      while (E.toasts.children.length > 2) E.toasts.removeChild(E.toasts.firstChild);
      var d = document.createElement('div'); d.className = 'av-toast ' + (genre || ''); d.textContent = t; E.toasts.appendChild(d);
      setTimeout(function () { if (d.parentNode) d.parentNode.removeChild(d); }, genre === 'long' ? 3400 : 2100);
    };
    H.titre = function (petit, gros, s) { E.titre.firstChild.textContent = petit; E.titre.lastChild.textContent = gros; E.titre.classList.add('on'); tA = s || 3.4; };
    H.neuf = function () { fileR.length = 0; tR = 0; parle(false); E.titre.classList.remove('on'); E.toasts.innerHTML = ''; H.capL = P.a.cap > 270 ? P.a.cap - 360 : P.a.cap; H.geste(null); H.textes(); };
    H.visible = function (oui) { racine.classList.toggle('cache', !oui); };
    H.el = racine;

    /* ---------- le geste à faire, montré par un doigt qui le mime ---------- */
    var gA = null;
    H.geste = function (g) {
      var id = g ? g.id : null;
      if (id === gA) return;
      gA = id; racine.classList.toggle('avec-geste', !!g);
      if (!g) return;
      E.geste.className = 'av-geste ' + g.sens + (g.tel ? ' tel' : '');
      E.main.innerHTML = g.tel ? PICS.tel : PICS.main;
      place(E.geste, g.x, g.y);
      E.geste.style.setProperty('--c', (g.course || 46) + 'px');
    };
    H.place = function () { racine.classList.toggle('realiste', !P.assiste); racine.classList.toggle('gaucher', !!R.gaucher); racine.classList.toggle('penche', !!R.inclinaison); racine.classList.toggle('etroit', ecran.l < 740); gA = undefined; H.geste(null); };
    H.detruire = function () { if (racine.parentNode) racine.parentNode.removeChild(racine); };
    H.place();
    return H;
  }

  /* Où est la commande à montrer ? (repère de l’écran, comme ecran.point) */
  function gesteDe(id, P, cmd, ecran, R) {
    var u = borne(ecran.h / 400, 0.88, 1.25), M = ecran.marges, mx = R.gaucher ? ecran.l - M.d - 104 * u : M.g + 104 * u, my = ecran.h - M.b - 104 * u, tire = R.inverse ? 'haut' : 'bas', pousse = R.inverse ? 'bas' : 'haut', s = null, b;
    function bouton(n) { var e = cmd.el.querySelector('[data-id="' + n + '"]'); if (!e || !e.offsetWidth) return null; return { id: id, sens: n === 'freins' ? 'tenir' : 'appui', x: e.offsetLeft + e.offsetWidth / 2, y: e.offsetTop + e.offsetHeight / 2 }; }
    switch (id) {
      case 'gaz': case 'reduis': case 'ralentis': case 'vire': b = cmd.el.querySelector('.sim-gaz'); return b ? { id: id, sens: id === 'gaz' ? 'haut' : 'bas', x: b.offsetLeft + b.offsetWidth / 2, y: b.offsetTop + b.offsetHeight * 0.5, course: b.offsetHeight * 0.36 } : null;
      case 'freine': return P.c.gaz > 0.1 ? gesteDe('reduis', P, cmd, ecran, R) : bouton('freins');
      case 'arrondi': return P.c.gaz > 0.1 ? gesteDe('reduis', P, cmd, ecran, R) : null;
      case 'rentre-train': case 'sors-train': return bouton('train');
      case 'rentre-volets': return bouton('volets-');
      case 'sors-volets': return bouton('volets+');
      case 'largue': return bouton('action');
      case 'tire': case 'plein': case 'remonte': case 'geste-boucle': case 'geste-renversement': s = tire; break;
      case 'monte': s = P.a.pente < 2 ? tire : null; break;
      case 'descends': case 'ras': case 'ecope0': case 'plane': case 'haut': s = pousse; break;
      case 'bas': s = P.a.vi > P.fiche.vitesses.vref * 1.12 ? tire : null; break;
      case 'axe': s = P.piste && P.piste.cote > 0 ? 'gauche' : 'droite'; break;
      case 'cap': s = abs(ecart(P.cible.cap - P.a.route)) < 6 ? null : ecart(P.cible.cap - P.a.route) > 0 ? 'droite' : 'gauche'; break;
      case 'geste-tonneau': case 'geste-dos': case 'geste-vol-tranche': case 'tranche': case 'pivote': s = 'droite'; break;
    }
    return s ? { id: id + s, sens: s, x: R.inclinaison ? ecran.l / 2 : mx, y: R.inclinaison ? ecran.h * 0.62 : my, course: 44 * u, tel: !!R.inclinaison } : null;
  }

  /* ================================================================
   * 6. Les panneaux : pause, accident, résultat
   * ================================================================ */
  function panneau(ecran, classe, html, actions) {
    var d = document.createElement('div');
    d.className = 'sim-panneau ' + classe; d.setAttribute('role', 'dialog'); d.innerHTML = html;
    /* le doigt qui vient d’appuyer sur « Pause » se relève sur le panneau tout juste ouvert, et le navigateur en fait un clic :
       on n’écoute que les appuis commencés ici (ou au clavier, detail = 0) */
    var arme = false;
    d.addEventListener('pointerdown', function () { arme = true; });
    d.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-a]') : null;
      if (!b || b.disabled || (!arme && ev.detail !== 0)) return;
      try { GG.sfx.play('tap'); GG.haptic('light'); } catch (x) { /* sans son */ }
      actions(b.getAttribute('data-a'), b);
    });
    ecran.el.appendChild(d);
    return { el: d, fermer: function () { if (d.parentNode) d.parentNode.removeChild(d); } };
  }
  function bouton(a, texte, genre) { return '<button type="button" class="sim-btn ' + (genre || '') + '" data-a="' + a + '">' + texte + '</button>'; }
  function segments(nom, titre, choix, actuel) {
    return '<div class="av-regle"><span>' + titre + '</span><div class="av-seg" role="group" aria-label="' + titre + '">' + choix.map(function (c) { return '<button type="button" data-a="' + nom + ':' + c[0] + '" aria-pressed="' + (c[0] === actuel) + '" class="' + (c[0] === actuel ? 'on' : '') + '">' + c[1] + '</button>'; }).join('') + '</div></div>';
  }

  function htmlPause(P, K, R, libre) {
    var son = true; try { son = GG.reglages.get('son') !== false; } catch (x) { /* réglage absent */ }
    var obj = (P.mission.objectifs || []).map(function (q) { var v = P.objectif(q.test); return '<li class="' + (v.ok ? 'ok' : '') + '"><i>★</i><span>' + esc(q.txt) + '</span></li>'; }).join('');
    return '<div class="av-pause sim-defile"><div class="av-pause-g"><small>' + esc(libre ? 'Vol libre' : 'Mission ' + P.mission.n) + '</small><h2>' + esc(libre ? P.mission.lieu : P.mission.nom) + '</h2>' + (obj ? '<ul class="av-obj">' + obj + '</ul>' : '') +
      '<div class="av-pause-b">' + bouton('reprendre', 'Reprendre', 'jeu') + bouton('recommencer', 'Recommencer') + bouton('quitter', 'Quitter') + '</div></div>' +
      '<div class="av-pause-d">' +
      segments('aide', 'Pilotage', [['assiste', 'Assisté'], ['realiste', 'Réaliste']], P.assiste ? 'assiste' : 'realiste') +
      segments('vue', 'Caméra', [['poursuite', 'Dehors'], ['pilote', 'Poste'], ['aile', 'Aile'], ['tour', 'Film']], K.nom) +
      segments('main', 'Commande', [['doigt', 'Au doigt'], ['incline', 'En inclinant']], R.inclinaison ? 'incline' : 'doigt') +
      segments('unites', 'Unités', [['metrique', 'km/h, m'], ['aviation', 'nœuds, ft']], R.unites === 'aviation' ? 'aviation' : 'metrique') +
      segments('qualite', 'Image', [['auto', 'Auto'], ['eco', 'Éco'], ['normale', 'Belle'], ['haute', 'Max']], R.qualite || 'auto') +
      segments('son', 'Sons', [['oui', 'Oui'], ['non', 'Non']], son ? 'oui' : 'non') +
      '<p class="av-note"></p></div></div>';
  }

  function htmlAccident(P) {
    var peut = P.reprisePossible();
    return '<div class="av-carte-fin av-choc"><small>' + esc(P.mission.nom) + '</small><h2>' + esc(P.cause || 'Accident') + '</h2><p>' + esc(consolation(P)) + '</p><div class="sim-panneau-boutons">' +
      (peut ? bouton('passage', 'Reprendre au dernier passage', 'jeu') : '') + bouton('recommencer', 'Recommencer', peut ? '' : 'jeu') + bouton('quitter', 'Quitter') + '</div></div>';
  }
  function consolation(P) {
    var t = P.cause || '';
    if (/mer|eau/i.test(t)) return 'Tout le monde est sain et sauf. Au ras de l’eau, regardez loin devant et gardez un peu de gaz.';
    if (/dur|train|atterri/i.test(t)) return 'Tout le monde est sain et sauf. Près du sol, gaz au ralenti et tirez un tout petit peu, au dernier moment.';
    if (/vitesse|aile/i.test(t)) return 'Tout le monde est sain et sauf. Trop de vitesse abîme l’avion\u00a0: réduisez les gaz en descente.';
    return 'Tout le monde est sain et sauf. Prenez un peu plus de hauteur, et réessayez.';
  }

  function htmlFin(P, res, bilan) {
    var gagne = res.issue === 'gagne', S = P.stat, h = '', k, posee = S.touche !== null && P.etapes.some(function (e) { return e.type === 'atterrir'; });
    for (k = 0; k < 3; k++) h += '<i class="' + (res.etoiles[k] ? 'ok' : bilan && bilan.etoiles && bilan.etoiles[k] ? 'deja' : '') + '" style="--i:' + k + '">★</i>';
    var lignes = res.details.map(function (d, n) { return '<li class="' + (d.ok ? 'ok' : '') + '" style="--i:' + n + '"><i>★</i><span>' + esc(d.txt) + '</span><b>' + esc(d.valeur) + '</b></li>'; }).join('');
    var pose = '';
    if (posee) {
      pose = '<div class="av-pose"><h3>' + esc(P.qualite(S.touche)) + '</h3><dl><div><dt>Toucher</dt><dd>' + virgule(S.touche, 1) + ESP + 'm/s</dd></div><div><dt>Axe</dt><dd>' + (S.axe < 1 ? 'au centre' : Math.round(S.axe) + ESP + 'm') + '</dd></div><div><dt>Distance</dt><dd>' + Math.round(S.zone) + ESP + 'm</dd></div><div><dt>Rebonds</dt><dd>' + (S.rebonds || 'Aucun') + '</dd></div></dl></div>';
    }
    return '<div class="av-fin sim-defile ' + (gagne ? 'gagne' : '') + '"><div class="av-fin-g"><small>Mission ' + P.mission.n + ' · ' + esc(P.mission.nom) + (res.realiste ? ' · Réaliste' : '') + '</small><h2>' + (gagne ? 'Mission accomplie' : esc(P.cause || 'Mission interrompue')) + '</h2>' +
      '<div class="av-etoiles">' + h + '</div><div class="av-points"><b data-v="' + res.score + '">0</b> points · ' + montre(res.temps) + '</div>' + (bilan && bilan.record && gagne ? '<div class="av-record">Votre meilleur score</div>' : '') + '</div>' +
      '<div class="av-fin-d"><ul class="av-obj">' + lignes + '</ul>' + pose + '</div>' +
      '<div class="av-fin-b">' + (gagne && bilan && bilan.suivante ? bouton('suivante', 'Mission suivante', 'jeu') : '') + bouton('recommencer', gagne ? 'Rejouer' : 'Réessayer', gagne && bilan && bilan.suivante ? '' : 'jeu') + (!gagne && P.reprisePossible() ? bouton('passage', 'Dernier passage') : '') + bouton('quitter', 'Carte') + '</div></div>';
  }

  /* ================================================================
   * 7. La partie : chargement, boucle, événements, fin
   * ================================================================ */
  var jeu = null;                                     /* la partie en cours, pour GG.sim.test */
  var refusDit = false;                               /* l’écran « L’inclinaison est bloquée » n’est montré qu’une fois par ouverture de l’appli */

  function depart(mission, donnees) {
    var d = mission.depart, l = donnees.monde.pistes, i, s;
    if (!d.piste) return { x: d.x, y: d.y, z: d.z };
    for (i = 0; i < l.length; i++) if (l[i].id === d.piste) { s = sensPiste(l[i], d.sens, 90); return { x: s.x, y: s.y + 3, z: s.z }; }
    return { x: 0, y: 300, z: 0 };
  }
  function boutonsDe(P) {
    var id = P.a.id, f = P.fiche, t = P.typeAction(), b = [], sert = P.mission.libre || t === 'fumee' || P.etapes.some(function (e) { return e.type === 'larguer' || e.type === 'radeaux' || e.type === 'feux'; });
    if (t && sert) b.push({ id: 'action', icone: t, texte: t === 'eau' ? 'Larguer' : t === 'colis' ? 'Larguer' : 'Fumée' });
    b.push({ id: 'freins', icone: 'freins', texte: 'Freins', maintien: true });
    if (f.trainRentrant) b.push({ id: 'train', icone: 'train', texte: 'Train' });
    if (f.crans.length > 1) b.push({ id: 'volets+', icone: 'volets+', texte: 'Volets +' }, { id: 'volets-', icone: 'volets-', texte: 'Volets −' });
    if (id === 'comete') b.push({ id: 'aerofreins', icone: 'aerofreins', texte: 'Aérof.' }, { id: 'inverseurs', icone: 'inverseurs', texte: 'Inv.', place: [88, 168, 56] });
    b.push({ id: 'camera', icone: 'camera', texte: 'Vue' }, { id: 'pause', icone: 'pause', texte: '' });
    return b;
  }

  MOD.lancer = function (o) {
    THREE = root.THREE;
    var mission = o.mission, R = o.reglages || {}, vivant = true, e, m = null, v = null, P = null, K = null, H = null, OB = null, cmd = null, son = null, scene = null;
    var etat = { ralenti: 1, tAccident: 0, tFin: 0, bilan: null, note: false, panneau: null, guide: -1, forcer: null, tGeste: 0, idGeste: '', vues: 0, doux: false, attente: 0, muet: 0, perdu: false, mot: '', tMot: 0 };
    if (jeu) jeu.finir(null);

    function finir(res) {
      if (!vivant) return;
      vivant = false; jeu = null;
      ferme();
      retire.forEach(function (f) { f(); }); retire = [];
      try { GG.sim.sons.taire(); } catch (x) { /* rien à taire */ }
      [H, cmd, son, OB, v, m].forEach(function (q) { if (q && q.detruire) { try { q.detruire(); } catch (x) { console.error(x); } } });
      if (e && e.ouvert()) e.fermer();
      if (res && o.surFin) o.surFin(res);
    }
    function ferme() { if (etat.panneau) { etat.panneau.fermer(); etat.panneau = null; } }
    function quitter() {
      var r = P ? P.resultat() : { issue: 'quitte', etoiles: [], score: 0, temps: 0, details: [] };
      if (etat.note) r.note = true;
      if (etat.bilan) r.affiche = true; else r.issue = 'quitte';
      finir(r);
    }
    var retire = [], phaseBoutons = 0, dAvant = 0, GESTES_TOUJOURS = { gaz: 1, freine: 1, largue: 1 };
    var ES = { vol: null, interieur: 0, surface: '', pluie: 0, alarme: null, distance: 0, doppler: 1 };      /* ce que l’on dit aux sons, toujours le même objet */
    function ecoute(c, t, f, opt) { c.addEventListener(t, f, opt); retire.push(function () { c.removeEventListener(t, f, opt); }); }

    try {
      e = GG.sim.ecran.ouvrir({ titre: mission.nom, reglages: R, qualite: o.qualite, echelleFixe: o.echelleFixe, surQuitter: function () { quitter(); }, surPause: surPause });
    } catch (x) { return Promise.reject(x); }
    e._annuleJeu = true;

    scene = new THREE.Scene();
    e.chargement(0.6, 'Installation du décor…');
    var prepSon = GG.sim.sons ? GG.sim.sons.preparer(mission.avion).then(null, function () {}) : Promise.resolve();
    return GG.sim.monde.creer({
      donnees: o.donnees, renderer: e.renderer, scene: scene, qualite: e.qualite, depart: depart(mission, o.donnees), heure: mission.heure,
      progres: function (p, t) { if (e.ouvert()) e.chargement(0.6 + 0.26 * p, t); }
    }).then(function (monde) {
      m = monde;
      if (!e.ouvert()) { m.detruire(); m = null; vivant = false; return null; }
      if (mission.meteo) m.meteo(mission.meteo);
      m.heure(mission.heure);
      e.chargement(0.88, 'On sort l’avion du hangar…');
      return new Promise(function (ok) { setTimeout(ok, 30); });
    }).then(function () {
      if (!m || !e.ouvert()) return null;
      P = creerPartie({ mission: mission, reglages: R, monde: { hauteur: m.hauteur, sol: m.sol, vent: m.vent, distRivage: m.distRivage, obstacle: m.obstacle, pistes: o.donnees.monde.pistes, zone: o.donnees.monde.zone } });
      ['cigale', 'mistral', 'pelican', 'comete'].forEach(function (id) { V_REPOS[id] = GG.sim.vol.preparer(id).hRepos; });
      v = GG.sim.modeles.creer(mission.avion, { THREE: THREE, monde: m, qualite: e.qualite, livree: o.livree || 0 });
      scene.add(v.groupe);
      v.unites(R.unites === 'aviation' ? 'aviation' : 'metrique');
      K = creerCamera(P, m, v, e); OB = creerObjets(P, m, scene);
      cmd = GG.sim.commandes.creer({ ecran: e, type: 'avion', reglages: R, boutons: boutonsDe(P), crans: mission.avion === 'comete' ? { haut: 'TO/GA', bas: 'Ralenti' } : { haut: 'Plein gaz', bas: 'Ralenti' } });
      cmd.regler({ avion: mission.avion });           /* la course et la courbe d’inclinaison sont propres à chaque avion */
      H = creerHud(e, P, K, R);
      if (GG.sim.sons) { son = GG.sim.sons.creer(); son.moteur(mission.avion); }
      regardLibre();
      e.surTaille(function () { if (vivant) { K.cadre(); H.place(); } });
      K.choisir('poursuite');
      P.a.ils = P.ils;
      neuf(true);
      /* premier coup de pinceau derrière le rideau : textures nettes, nuanceurs compilés */
      e.chargement(0.92, 'Derniers réglages avant le départ…');
      v.maj(P.a, 0.016); K.maj(0.016); m.maj(0.016, K.cam, P.a);
      return Promise.all([m.preparer(P.a.x, P.a.y, P.a.z, K.cam), prepSon]);
    }).then(function () {
      if (!P || !e.ouvert()) { finir(null); return null; }
      e.chargement(0.97, 'Prêt au décollage');
      return e.renderer.compileAsync ? Promise.race([e.renderer.compileAsync(scene, K.cam), new Promise(function (ok) { setTimeout(ok, 6000); })]).then(null, function () {}) : null;
    }).then(function () {
      if (!P || !vivant || !e.ouvert()) { finir(null); return; }
      dessiner(0);
      jeu = { P: P, m: m, v: v, K: K, H: H, e: e, cmd: cmd, son: son, etat: etat, image: image, finir: finir, pas: pas, R: R, anime: anime, dessiner: dessiner };
      return priseEnMain();
    }).then(function () {
      if (!P || !vivant || !e.ouvert()) { finir(null); return; }
      e.chargement(1, 'Prêt au décollage');
      e.boucle(image);
    }).then(null, function (x) { finir(null); throw x; });

    /* ---------- l’inclinaison : autorisation, prise en main du premier vol, capteur perdu ---------- */
    /* o.accord : la réponse du téléphone, demandée dans le geste « Décoller ». Un refus ou un capteur absent ne changent pas le choix
       gardé du joueur : ce vol-ci se fait au doigt, et la question revient à la prochaine ouverture. */
    function priseEnMain() {
      if (!R.inclinaison) return null;
      if (!cmd.inclinaison) { auDoigt(''); return null; }
      return Promise.resolve(o.accord || 'ok').then(function (r) {
        var I = GG.sim.inclinaison, non = r !== 'ok';
        if (!vivant || !e.ouvert()) return null;
        if (non && refusDit) { auDoigt('Inclinaison refusée' + ESP + ': vous pilotez au doigt'); return null; }
        if (!non && R.essaiFait) return null;
        refusDit = non;
        return I.essai(e, cmd.inclinaison).then(function (m) {
          if (!vivant || m === 'ferme' || !e.ouvert()) return;
          if (m === 'incliner') { garder('essaiFait', true); return; }
          /* au doigt : par choix (gardé), ou faute de capteur. Un téléphone qui ne demande rien et reste muet n’en a pas : on le retient aussi */
          if (!I.raison || (I.raison === 'muet' && !(root.DeviceOrientationEvent && root.DeviceOrientationEvent.requestPermission))) { garder('essaiFait', true); garder('inclinaison', false); }
          auDoigt('');
        });
      });
    }
    function auDoigt(texte) {
      R.inclinaison = false; cmd.regler({ inclinaison: false }); H.place();
      if (texte) { etat.mot = texte; etat.tMot = K.intro > 0.3 ? 3.4 : 0; }
    }
    function veilleCapteur(dt) {                      /* le temps ne compte qu’en vol : au retour de pause, le capteur a le droit de se réveiller */
      etat.muet = R.inclinaison && cmd.inclinaison.muet() ? etat.muet + dt : 0;
      if (etat.muet > 1.4) { etat.muet = 0; etat.perdu = true; vibre('medium'); auDoigt('Capteur muet' + ESP + ': vous pilotez au doigt'); }
    }

    /* ---------- départ, reprise ---------- */
    function neuf(debut) {
      ferme(); etat.ralenti = 1; etat.tAccident = etat.tFin = 0; etat.bilan = null; etat.guide = -1; etat.attente = 0;
      K.orbite = K.relever = false; K.neuf = true; K.regard.x = K.regard.y = 0; K.intro = debut ? 1 : 0;
      if (K.nom === 'tour') K.choisir('poursuite'); else K.choisir(K.nom);
      cmd.visible(true); cmd.calibrer(); cmd.gaz(P.a.auSol ? 0 : P.c.gaz); H.visible(true); H.neuf();
      OB.refaire(); v.fumeeVoltige(false);
      if (debut) H.titre(mission.libre ? 'Vol libre' : 'Mission ' + mission.n, mission.libre ? mission.lieu || 'Côte d’Azur' : mission.nom, 3.6);
    }
    function recommencer() { P.recommencer(); P.a.ils = P.ils; neuf(false); K.intro = 0.55; }
    function reprendre() { P.reprendre(); P.a.ils = P.ils; neuf(false); }

    /* ---------- regarder autour de soi : glisser sur l’image, hors des commandes ---------- */
    function regardLibre() {
      var id = null, x = 0, y = 0;
      function lache(ev) { if (ev.pointerId === id) { id = null; K.tient = false; } }
      ecoute(e.canvas, 'pointerdown', function (ev) { if (id !== null || e.enPause) return; id = ev.pointerId; var q = e.point(ev); x = q.x; y = q.y; K.tient = true; K.intro = min(K.intro, 0.3); try { e.canvas.setPointerCapture(id); } catch (z) { /* sans capture */ } });
      ecoute(e.canvas, 'pointermove', function (ev) { if (ev.pointerId !== id) return; var q = e.point(ev); K.tourner(-(q.x - x) * 0.0062, (q.y - y) * 0.0045); x = q.x; y = q.y; });
      ecoute(e.canvas, 'pointerup', lache); ecoute(e.canvas, 'pointercancel', lache);
    }

    /* ---------- ce qui arrive : sons, radio, annonces ---------- */
    function joue(n, x) { if (son) son.jouer(n, x); }
    function vibre(t) { try { GG.haptic(t); } catch (x) { /* pas de vibreur */ } }
    function parle(t, vite) { H.radio(t, vite); if (son) { if (!son.dire(t)) joue('radio', { volume: 0.5 }); } }
    function points(n) { return n ? '+' + n : ''; }
    function evenement(q) {
      var a = P.a, s;
      OB.evenement(q);
      switch (q.t) {
        case 'etape': s = P.etapes[q.i]; if (s && s.d.radio && !q.reprise) { etat.radio = s.d.radio; etat.tRadio = P.temps === 0 ? 1.6 : 0.9; } break;
        case 'etape-finie': if (q.type !== 'arreter' && q.type !== 'panne') { joue('etape', { volume: 0.8 }); vibre('success'); } break;
        case 'passage': break;
        case 'reprise': H.toast('Reprise au dernier passage'); break;
        case 'anneau': if (q.bon) { joue('anneau', { hauteur: 1 + 0.03 * min(12, q.n || 0) }); vibre('light'); H.toast((q.plein ? 'Plein centre ' : '') + points(q.points), q.plein ? 'or' : ''); } else { joue('declic'); H.toast('Anneau manqué', 'mal'); } break;
        case 'pylone': if (q.bon) { joue('anneau'); vibre('light'); H.toast(points(q.points)); } else { joue('declic'); H.toast(q.txt, 'mal'); } break;
        case 'pylone-touche': joue('choc', { volume: 0.4 }); vibre('medium'); break;
        case 'chrono': joue('bip'); H.toast('Chrono lancé'); break;
        case 'largage': joue(q.eau ? 'eau' : 'largage'); if (!q.eau) joue('parachute', { delai: 0.9, volume: 0.6 }); vibre('medium'); if (q.bon) H.toast('Bien visé', 'or'); break;
        case 'manque': joue('declic'); H.toast(q.txt, 'long'); break;
        case 'refus': joue('declic'); H.toast(q.txt, 'long'); break;
        case 'pose': if (q.bon) { joue('etape', { volume: 0.7 }); H.toast('Colis à ' + Math.round(q.d) + ESP + 'm ' + points(q.points), 'or'); } break;
        case 'arrose': joue('vapeur'); H.toast(q.intensite <= 0 ? 'Foyer éteint ' + points(q.points) : 'Touché\u00a0: il reste ' + Math.round(q.intensite * 100) + ESP + '%', q.intensite <= 0 ? 'or' : ''); if (q.intensite <= 0) vibre('success'); break;
        case 'fusee': joue('fusee', { volume: 0.5 }); break;
        case 'radeau-vu': H.toast('Radeau en vue'); joue('bip'); break;
        case 'panne': joue('choc', { volume: 0.5 }); vibre('heavy'); break;
        case 'touche': joue('touche', { volume: borne(0.25 + q.vz * 0.28, 0.25, 1) }); if (q.piste && q.vz < 3.2) joue('crissement', { volume: 0.55 }); vibre(q.vz > 2 ? 'heavy' : 'medium'); if (mission.libre && q.piste) H.toast(P.qualite(q.vz) + ' · ' + virgule(q.vz, 1) + ESP + 'm/s', q.vz < 1.5 ? 'or' : 'long'); break;
        case 'pose-piste': H.toast(q.txt + ' ' + points(q.points), q.vz < 1.5 ? 'or' : 'long'); break;
        case 'amerri': joue('eclabousse', { volume: 0.8 }); vibre('medium'); break;
        case 'plein': H.toast('Soutes pleines', 'or'); joue('etape', { volume: 0.7 }); break;
        case 'remise': H.toast('Remise des gaz'); break;
        case 'figure': if (q.points) { joue('reussite', { volume: 0.5 }); vibre('success'); H.toast(q.nom + ' ' + points(q.points), 'or'); } break;
        case 'copilote': H.toast(q.txt); break;
        case 'volets': joue('cran'); break;
        case 'train': joue('declic'); break;
        case 'aerofreins': case 'inverseurs': joue('cran'); break;
        case 'fumee': v.fumeeVoltige(q.on); break;
        case 'decroche': vibre('medium'); break;
        case 'zone': if (q.ou === 'dehors') { parle('Vous sortez de notre secteur, revenez vers la côte.', true); } break;
        case 'accident':
          etat.ralenti = 0.16; etat.tAccident = 0.001; joue('choc'); joue(m.distRivage(a.x, a.z) < 0 ? 'eclabousse' : 'explosion', { volume: 0.8 }); vibre('error'); cmd.visible(false); H.geste(null);
          K.regard.x = 0.5; if (K.nom !== 'poursuite') K.choisir('poursuite'); K.orbite = true; break;
        case 'perdu': etat.tFin = 0.001; joue('echec', { volume: 0.7 }); break;
        case 'gagne': etat.tFin = 0.001; joue('reussite'); vibre('success'); break;
      }
    }
    function vider() {
      var l = P.evenements, i;
      for (i = 0; i < l.length; i++) evenement(l[i]);
      l.length = 0;
    }

    /* ---------- le moniteur : au tout premier vol, il pousse les gaz si l’on attend ; et il montre les gestes ---------- */
    function moniteur(dt) {
      var a = P.a, c = P.conseil, g = null, ecole = mission.n && mission.n <= 3;
      if (P.assiste && a.auSol && P.enVol === 0 && P.etape && P.etape.type === 'decoller' && P.phase === 'vol') {
        etat.attente += dt;
        if (etat.guide < 0 && ecole && cmd.gaz() < 0.1 && etat.attente > (mission.n === 1 ? 5.5 : 11)) { etat.guide = 0; H.toast('Le moniteur pousse les gaz', 'long'); }
        if (etat.guide >= 0 && etat.guide < 1) { etat.guide = min(1, etat.guide + dt / 2.4); cmd.gaz(max(cmd.gaz(), etat.guide)); }
      }
      if (c && P.assiste && P.phase === 'vol' && K.intro < 0.1 && !etat.sansGeste && (ecole || GESTES_TOUJOURS[c.id] || /^geste/.test(c.id))) g = gesteDe(c.id, P, cmd, e, R);
      var id = g ? g.id : '';
      if (id !== etat.idGeste) { etat.idGeste = id; etat.tGeste = 0; }
      etat.tGeste += dt;
      /* le doigt se montre après une demi-seconde, quelques secondes, puis laisse l’image libre */
      H.geste(g && etat.tGeste > 0.5 && etat.tGeste < 9 && !(cmd.el.querySelector('.sim-manche.actif') && !g.tel && g.x === undefined) ? g : null);
    }

    /* ---------- une image ---------- */
    function sons(dt) {
      if (!son) return;
      var a = P.a, c = K.cam.position, d = sqrt((c.x - a.x) * (c.x - a.x) + (c.y - a.y) * (c.y - a.y) + (c.z - a.z) * (c.z - a.z)), dedans = K.nom === 'pilote' && !K.orbite;
      ES.vol = a; ES.interieur = dedans ? 1 : 0; ES.surface = a._.typeSol; ES.pluie = m.meteo() && m.meteo().pluie || 0; ES.alarme = P.alarme === 'terrain' || P.alarme === 'survitesse' ? P.alarme : null;
      ES.distance = dedans ? 0 : max(0, d - P.F.longueur * 2);
      ES.doppler = dt > 0 && K.nom === 'tour' ? borne(343 / (343 + (d - dAvant) / dt), 0.6, 1.7) : 1; dAvant = d;
      son.maj(ES);
    }
    function pas(dt, k) {
      P.pas(dt, k); P.a.ils = P.ils;
      if (etat.radio && (etat.tRadio -= dt) <= 0) { parle(etat.radio, true); etat.radio = null; }
      vider();
    }
    /* tout ce qui bouge, sans dessiner (les bancs d’essai s’en servent aussi) */
    function anime(dt) { OB.maj(dt); v.maj(P.a, dt); K.maj(dt); m.maj(dt, K.cam, P.a); }
    function dessiner(dt) {
      var r = e.renderer, d;
      anime(dt);
      H.image(dt); H.texteImage(dt);
      d = K.nom === 'pilote' && !K.orbite;
      if (d) v.rendre(r, scene, K.cam, K.proche, 330000); else r.render(scene, K.cam);
    }
    function image(dt) {
      if (!vivant) return;
      var k, i, q;
      if (dt > 0) {
        k = cmd.lire(dt);
        if (etat.mot && (etat.tMot -= dt) <= 0) { H.toast(etat.mot, 'long'); etat.mot = ''; }
        for (i = 0; i < k.actions.length; i++) if (k.actions[i] === 'centrer') { H.toast('Neutre repris'); joue('declic', { volume: 0.5 }); } else if (k.actions[i] === 'camera' && P.phase !== 'accident') { q = K.suivante(); H.toast(NOMS_VUES[q]); joue('declic', { volume: 0.5 }); }
        if (etat.forcer) k = etat.forcer(dt, P, k) || k;
        if (etat.tAccident) { etat.tAccident += dt; if (etat.tAccident > 1.7) etat.ralenti = min(1, etat.ralenti + dt * 1.2); if (etat.tAccident > 2.6 && !etat.panneau) finAccident(); }
        pas(dt * etat.ralenti, k);
        moniteur(dt);
        if (etat.tFin) { etat.tFin += dt; if (etat.tFin > 1.4 && !etat.bilan) finMission(); }
        phaseBoutons -= dt;
        if (phaseBoutons < 0) { phaseBoutons = 0.15; boutons(); veilleCapteur(0.15); }
      }
      dessiner(dt * (etat.tAccident ? etat.ralenti : 1));
      if (dt > 0) sons(dt);
    }
    function boutons() {
      var a = P.a;
      cmd.montrer('freins', a.auSol || !!P.piste && P.piste.finale && a.hauteur < 60); cmd.montrer('inverseurs', a.auSol); cmd.montrer('aerofreins', !a.auSol);
      cmd.etat('train', P.c.train); cmd.etat('aerofreins', P.c.aerofreins > 0); cmd.etat('inverseurs', P.c.inverseurs);
      cmd.etat('action', P.fumee || P.visee.on && P.visee.bon);
      var b = cmd.el.querySelector('[data-id="action"]'); if (b) b.classList.toggle('pret', P.visee.on && P.visee.bon);
    }

    /* ---------- fins ---------- */
    function finAccident() {
      H.visible(false); K.relever = true;
      etat.panneau = panneau(e, 'av-bas-p', htmlAccident(P), agir);
    }
    function finMission() {
      var res = P.resultat();
      H.visible(false); H.geste(null); cmd.visible(false);
      if (K.nom !== 'poursuite') K.choisir('poursuite');
      K.orbite = true; K.regard.x = 0.6;
      if (mission.libre) { quitter(); return; }
      etat.bilan = (o.noter && o.noter(res)) || {}; etat.note = !!o.noter;
      etat.panneau = panneau(e, 'av-large', htmlFin(P, res, etat.bilan), agir);
      compte(etat.panneau.el);
      for (var i = 0, n = 0; i < 3; i++) if (res.etoiles[i]) joue('bip', { delai: 0.55 + 0.35 * n, hauteur: 1 + 0.16 * n++, volume: 0.7 });
    }
    function compte(el) {
      var b = el.querySelector('[data-v]'), n = b ? +b.getAttribute('data-v') : 0, t0 = 0;
      if (!b) return;
      b.textContent = milliers(n);
      function un(t) { if (!t0) t0 = t; var q = min(1, (t - t0) / 1100); b.textContent = milliers(n * (1 - Math.pow(1 - q, 3))); if (q < 1 && b.isConnected) requestAnimationFrame(un); }
      if (n) requestAnimationFrame(un);
    }

    /* ---------- pause et réglages rapides ---------- */
    function surPause(oui, cause) {
      if (!vivant || !P || !cmd) return;
      if (son) son.pause(oui);
      if (oui) {
        try { GG.sim.sons.taire(); } catch (x) { /* rien */ }
        if (etat.panneau) { if (etat.bilan && cause === 'retour') setTimeout(quitter, 0); return; }     /* un panneau est déjà là : il sert de pause ; sur le bilan, « retour » ramène à la carte */
        etat.pause = panneau(e, 'av-large', htmlPause(P, K, R, mission.libre), agir);
        if (!R.inclinaison && (etat.perdu || refusDit)) note(pourquoiDoigt());
      } else if (etat.pause) { etat.pause.fermer(); etat.pause = null; }
    }
    function garder(cle, val) { R[cle] = val; if (o.regler) o.regler(cle, val); }
    function choisi(b, val) {
      var l = b.parentNode.children, i;
      for (i = 0; i < l.length; i++) { var on = l[i].getAttribute('data-a').split(':')[1] === val; l[i].classList.toggle('on', on); l[i].setAttribute('aria-pressed', String(on)); }
    }
    function note(t) { var n = etat.pause && etat.pause.el.querySelector('.av-note'); if (n) n.textContent = t; }
    function agir(a, b) {
      var i = a.indexOf(':'), val = i > 0 ? a.slice(i + 1) : '';
      if (i > 0) a = a.slice(0, i);
      switch (a) {
        case 'reprendre': e.pause(false); break;
        case 'recommencer': ferme(); recommencer(); if (e.enPause) e.pause(false); break;
        case 'passage': ferme(); reprendre(); if (e.enPause) e.pause(false); break;
        case 'quitter': quitter(); break;
        case 'suivante': var r = P.resultat(); r.note = etat.note; r.affiche = true; r.suite = 'suivante'; finir(r); break;
        case 'aide': P.assister(val === 'assiste'); garder('assistance', val); R.realiste = val === 'realiste'; cmd.regler({ assistance: val }); H.place(); choisi(b, val); note(val === 'realiste' ? 'Commandes directes\u00a0: décrochage et vrille possibles. Le palonnier apparaît en bas.' : 'L’avion se remet à plat quand vous lâchez le manche.'); break;
        case 'vue': K.choisir(val); choisi(b, val); dessiner(0); break;
        case 'unites': garder('unites', val); H.unites(val); v.unites(val); choisi(b, val); break;
        case 'qualite': garder('qualite', val); choisi(b, val); note('La qualité d’image change au prochain décollage.'); break;
        case 'son': try { GG.reglages.set('son', val === 'oui'); } catch (x) { /* rien */ } choisi(b, val); break;
        case 'main':
          if (val === 'doigt') { garder('inclinaison', false); auDoigt(''); choisi(b, val); note(''); break; }
          incliner().then(function (x) {
            if (!vivant) return;
            if (x !== 'ok') { note(pourquoiDoigt()); return; }
            etat.perdu = refusDit = false; garder('inclinaison', true); cmd.regler({ inclinaison: true }); cmd.calibrer(); H.place(); choisi(b, val);
            note('Tenez le téléphone comme il vous plaît\u00a0: la position de reprise devient le neutre.');
          });
          break;
      }
    }
    function incliner() {
      return cmd.inclinaison ? GG.sim.inclinaison.demander() : Promise.resolve('absent');      /* dans le geste : l’iPhone l’exige */
    }
    function pourquoiDoigt() {
      var r = GG.sim.inclinaison ? GG.sim.inclinaison.raison : 'absent';
      if (r === 'absent') return 'Cet appareil n’a pas de capteur d’inclinaison.';
      if (r === 'refus') return 'Inclinaison refusée. Fermez complètement GGgames, rouvrez-le, touchez «\u00a0Décoller\u00a0» puis «\u00a0Autoriser\u00a0».';
      return 'Le capteur ne répondait plus. Touchez «\u00a0En inclinant\u00a0» pour réessayer.';
    }
  };

  /* ================================================================
   * 8. Accroches des bancs d’essai : sans effet sur le jeu tant qu’on ne les appelle pas
   * ================================================================ */
  GG.sim.test = {
    /* un résumé de la partie (nouvel objet, copiable en JSON), ou null */
    etat: function () {
      if (!jeu) return null;
      var P = jeu.P, a = P.a, s = jeu.m.stats();
      return {
        mission: P.mission.id, avion: a.id, phase: P.phase, issue: P.issue, cause: P.cause || null, etape: P.i, type: P.etape ? P.etape.type : null, etapes: P.etapes.length, temps: P.temps, score: P.score, conseil: P.conseil ? P.conseil.id : null, alarme: P.alarme,
        x: a.x, y: a.y, z: a.z, cap: a.cap, tangage: a.tangage, roulis: a.roulis, vi: a.vi, vz: a.vz, hauteur: a.hauteur, auSol: a.auSol, gaz: P.c.gaz, volets: a.volets, train: a.train, eau: a.eau,
        camera: jeu.K.nom, pause: jeu.e.enPause, panneau: !!(jeu.etat.panneau || jeu.etat.pause), bilan: !!jeu.etat.bilan, appels: s.appels, triangles: s.triangles, megaoctets: s.megaoctets, qualite: jeu.e.qualite
      };
    },
    /* fait passer le temps d’un coup, sans dessiner (sauf la dernière image) */
    avancer: function (secondes, muet) {
      if (!jeu) return null;
      var n = Math.max(1, Math.round(secondes * 30)), i, k, j = jeu;
      for (i = 0; i < n && j === jeu; i++) { k = j.cmd.lire(1 / 30); if (j.etat.forcer) k = j.etat.forcer(1 / 30, j.P, k) || k; j.pas(1 / 30, k); if (n - i < 240 && i % 3 === 0 && j === jeu) j.anime(0.1); }
      if (jeu && !muet) jeu.dessiner(1 / 30);
      return GG.sim.test.etat();
    },
    /* fn(dt, partie, commandesDuJoueur) → commandes ; null rend la main au joueur */
    commander: function (fn) { if (jeu) jeu.etat.forcer = fn || null; },
    camera: function (nom) { if (!jeu) return null; if (nom) { jeu.K.intro = 0; jeu.K.choisir(nom); } return jeu.K.nom; },
    jeu: function () { return jeu; }
  };

  GG.sim.avionJeu = MOD;
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
