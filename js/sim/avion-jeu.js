/*
 * GGgames — Ciel d’Azur : la partie elle-même (docs/JEUX-3D.md, § 4.9 et § 6 à 8).
 *
 *   GG.sim.avionJeu.lancer({ mission, reglages, donnees, noter, regler, surFin }) → Promise (tenue au premier dessin)
 *        mission  : un objet de MISSIONS (menu : 1 à 15 ; GG.sim.urgences.MISSIONS : 16 à 33), ou { libre:true, id:'libre', nom, lieu, avion, depart, heure, meteo }
 *            en vol libre, en plus : froid: true (départ de piste moteurs éteints, mise en route guidée), demo: 'finale' | 'monaco' | 'cannes-nice' | 'sud'
 *            (atterrissage de démonstration : l’avion arrive et se pose tout seul ; pencher le téléphone rend la main)
 *            l’Europe entière (docs/EUROPE.md, § 5.9) : europe: true, avec plan (celui du menu) et navigation (rendu par GG.sim.navigation.preparer)
 *        reglages : ceux du menu, plus directeur (barres de guidage ; absent = oui) et arrondi (« réaliste » : l’aide à l’atterrissage ; absent = oui)
 *        surFin({ issue:'gagne'|'perdu'|'quitte', etoiles, score, temps, realiste, details, cause, note, atterrissage, auto, affiche, suite }) : une fois, l’écran fermé
 *            atterrissage : la note de l’instructeur { total, lettre, mention, phrase, conseil, lignes } ou null ; auto : posé par le pilote automatique
 *        noter(res) → { etoiles, gagnees, record, suivante } : au bilan, avant de quitter ; regler(cle, valeur) : réglage changé en pause
 *        pour les bancs d’essai : qualite, echelleFixe, livree, poste: false (garde le poste de pilotage simple)
 *   GG.sim.avionJeu.partie({ mission, reglages, monde }) → P        les règles seules (pur calcul, ni DOM ni WebGL : tests Node)
 *        monde : { hauteur, sol, vent, distRivage, pistes, zone, obstacle? }, comme en rend GG.sim.monde.physique(donnees)
 *        P.pas(dt, commandes)   commandes : ce que rend GG.sim.commandes.lire() ; le joueur et les tests passent par là
 *        P.a (avion), P.i (étape), P.etape, P.temps, P.phase ('vol' | 'accident' | 'fini'), P.cible (guidage), P.ils, P.alarme,
 *        P.conseil, P.visee (point de chute prévu), P.evenements [{t, …}] (à vider), P.recommencer(), P.reprendre(), P.reprisePossible(), P.resultat()
 *        P.peutRevenir(), P.revenir() : vol libre, sorti de la région ; l’avion est rendu dedans, le nez vers la côte
 *        P.systemes, P.pilote, P.meteo, P.U : les pièces du bord (avion-systemes, avion-pilote, avion-meteo, avion-urgences), null si leur fichier manque ;
 *        neuves après chaque départ (P.versionPieces change). P.montrer() : se laisser poser ; P.guide() : barres de tendance ; P.noteAtterrissage()
 *        En Europe, tout ce que tient la partie est LOCAL (absolu − monde.origine), sauf P.vol. P.deplacer(dx, dz) : l’origine a glissé ;
 *        P.destination {piste, sens}, P.vol (le plan suivi), P.suivi (prochain point, reste, heure d’arrivée), P.ils (nom, fréquence, distance compris) ;
 *        P.suivre(vol), P.approcher('id/nom') → true ou un texte de refus, P.choisirIls('id/nom' | null), P.ici() et P.depart() en absolu
 *   GG.sim.test     accroches des bancs d’essai : etat(), avancer(secondes [, muet]), commander(fn(dt, partie, joueur) | null), camera(nom),
 *                   jeu() (la partie en cours : P, m, v, K, H, e, cmd, bord, film…), systemes(cle, valeur), panne(id, options), console(onglet),
 *                   pilote(oui), ralenti(moment | false), voir § 10 ci-dessous
 *
 * L’ordre d’un pas : ordres du joueur (ou du pilote automatique) → systèmes et pannes → suivi des urgences → vol → météo → étapes et objectifs.
 *
 * Trois étages, dans cet ordre :
 *   1 et 2. LES RÈGLES (creerPartie) : étapes, objectifs, figures, largages, incendies, atterrissages, conseils. Rien d’affiché.
 *   3 à 6.  L’IMAGE : objets du décor, caméras, instruments à l’écran (HUD), panneaux.
 *   7 et 8. LE BORD ET LE FILM : tableau de commandes, poste réaliste, ciel vivant, secours, alarmes ; ralenti de cinéma.
 *   9.      LA BOUCLE : physique, puis caméra, puis monde, puis dessin ; sons ; pause ; fin.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /*
   * Une page ouverte avant la version 64 et restée dans le menu pendant la mise à jour garde en mémoire les anciens compagnons de ce fichier, et son
   * chargeur ne le voit pas : au premier message, le vol s’arrêtait. « Décoller » recharge alors l’appli, une seule fois ; elle revient sur la mission.
   */
  if (GG.sim.charge && !GG.sim.charge.coherent && typeof sessionStorage !== 'undefined') {
    try {
      if (!sessionStorage.getItem('gg-marie')) {
        sessionStorage.setItem('gg-essai', '1'); sessionStorage.removeItem('gg-essai');
        GG.sim.avionJeu = { lancer: function (o) {
          sessionStorage.setItem('gg-marie', '1'); sessionStorage.setItem('gg-reprise', 'avion');
          var vue = GG.byId.avion._vue();
          sessionStorage.setItem('gg-avion-ou', JSON.stringify({ m: o.mission.libre || o.mission.tirage ? '' : o.mission.id, o: vue.onglet, p: o.mission.europe || vue.vue === 'plan' ? 1 : undefined }));
          location.reload();
          return new Promise(function () {});
        } };
        return;
      }
    } catch (x) { /* mémoire refusée : on vole avec ce qu’on a */ }
  }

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
  /* « 35 min », « 1 h 05 » */
  function delai(s) { var m = max(1, Math.round(s / 60)), r = m % 60; return m < 60 ? m + ESP + 'min' : Math.floor(m / 60) + ESP + 'h' + (r ? ESP + (r < 10 ? '0' : '') + r : ''); }
  /* « de Rome », « d’Annecy », « du Havre » ; « à Rome », « au Havre », « aux Sables-d’Olonne » */
  function deVille(n) { return /^Le /.test(n) ? 'du ' + n.slice(3) : /^Les /.test(n) ? 'des ' + n.slice(4) : (/^[aeiouyàâäéèêëîïôöûü]/i.test(n) ? 'd’' : 'de ') + n; }
  function aVille(n) { return /^Le /.test(n) ? 'au ' + n.slice(3) : /^Les /.test(n) ? 'aux ' + n.slice(4) : 'à ' + n; }
  /* le cap que montrent les instruments : celui du quadrillage, plus l’écart du nord d’ici (a.nord ; docs/EUROPE.md, § 1), nul sur la Côte d’Azur */
  function capVu(c, a) { return a.nord ? cap360(c + a.nord) : c; }
  /* là où finit la croisière d’un plan : au début de la descente ; quand il n’en a pas (un petit avion, ou la descente part d’un point de la route), au point d’où l’on ne fait plus que descendre jusqu’à la piste. Passé les montagnes, un petit avion baisse de palier en palier : ce n’est pas encore l’arrivée */
  function finCroisiere(l) {
    var k, n = 0;
    for (k = 0; k < l.length; k++) if (l[k].genre === 'descente') return l[k];
    while (n < l.length - 1 && !/^(arrivee|base|axe)$/.test(l[n].genre)) n++;
    while (n > 0 && l[n - 1].alt - l[n].alt > 0.015 * (l[n].dist - l[n - 1].dist)) n--;
    return l[n];
  }

  /* ================================================================
   * 1. Ce que l’on sait de chaque avion, côté jeu
   * ================================================================ */
  var FICHES = {
    cigale: { action: 'colis', cranDeco: 1, approche: 2200, longueur: 8, gazCroisiere: 0.62, vise: 90 },
    mistral: { action: 'fumee', cranDeco: 0, approche: 2600, longueur: 7, gazCroisiere: 0.7, vise: 90 },
    pelican: { action: 'eau', cranDeco: 1, approche: 3200, longueur: 20, gazCroisiere: 0.6, vise: 150 },
    comete: { action: null, cranDeco: 2, approche: 6000, longueur: 38, gazCroisiere: 0.5, vise: 300, crans: true },
    zenith: { action: null, cranDeco: 2, approche: 7500, longueur: 66, gazCroisiere: 0.5, vise: 400, crans: true }
  };
  var CAUSES = {
    immeuble: 'Vous avez percuté un immeuble', arbre: 'Vous avez touché les arbres', pylone: 'Vous avez percuté un pylône',
    tour: 'Vous avez percuté la tour', bateau: 'Vous avez percuté un bateau', avion: 'Vous avez percuté un avion garé',
    hangar: 'Vous avez percuté un hangar', aerogare: 'Vous avez percuté l’aérogare'
  };

  /* ================================================================
   * 2. Les règles
   * ================================================================ */

  /* un sens d’une piste : seuil, fin, direction, cap, point visé, pente du plan de descente (0 : sens barré par le relief) */
  function sensPiste(q, nom, vise) {
    var s = q.noms.indexOf(nom) === 1 ? 1 : 0, A = s ? q.b : q.a, B = s ? q.a : q.b, l = hyp(B.x - A.x, B.z - A.z);
    return {
      id: q.id, nom: q.noms[s], aero: q.aero, terrain: q.terrain || q.aero, x: A.x, y: A.y, z: A.z, fx: B.x, fy: B.y, fz: B.z, ux: (B.x - A.x) / l, uz: (B.z - A.z) / l, cap: capVers(B.x - A.x, B.z - A.z),
      longueur: l, largeur: q.largeur, monte: (B.y - A.y) / l, vise: l > 2000 ? vise : l > 900 ? min(vise, 150) : 60, plan: q.pentes ? q.pentes[s] : l < 800 ? 4 : 3, portee: GG.sim.navigation ? GG.sim.navigation.portee(q, s) : 24000
    };
  }
  /* 'LFPG-09R-27L/27L' → {piste, sens} ; le nom d’une piste n’a jamais de « / » */
  function lisRef(t) { var k = t ? String(t).lastIndexOf('/') : -1; return k > 0 ? { piste: t.slice(0, k), sens: t.slice(k + 1) } : null; }
  /*
   * L’origine du monde qui convient au point absolu (X, Z) (docs/EUROPE.md, § 1), dans s. o : celle d’aujourd’hui, ou null pour un départ. Chez nous
   * c’est (0, 0), et l’on n’en sort pas au même endroit que l’on y entre ; ailleurs elle ne bouge que si l’on s’en est éloigné.
   */
  function origineDe(X, Z, o, s) {
    var chez = !!o && !o.x && !o.z;
    if (abs(X) < (chez ? 61440 : 57344) && abs(Z) < (chez ? 53248 : 49152)) s.x = s.z = 0;
    else if (o && !chez && abs(X - o.x) <= 32768 && abs(Z - o.z) <= 32768) { s.x = o.x; s.z = o.z; }
    else { s.x = Math.round(X / 4096) * 4096; s.z = Math.round(Z / 4096) * 4096; }
    return s;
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
    var EU = !!mission.europe, OR = M.origine || { x: 0, z: 0 }, NV = GG.sim.navigation, choix = null;          /* choix : l’ILS réglé par le joueur, {piste, sens} */
    var P = {
      mission: mission, a: null, i: 0, etape: null, etapes: [], temps: 0, phase: 'vol', issue: null, evenements: [], assiste: true, F: F, fiche: fiche,
      europe: EU, destination: null, vol: null, suivi: null, ilsChoisi: null,
      cible: { on: false, x: 0, y: 0, z: 0, type: '', txt: '', dist: 0, rayon: 0, cap: 0 }, ils: { actif: false, loc: 0, pente: 0, distance: 0 }, piste: null,
      visee: { on: false, x: 0, y: 0, z: 0, bon: false, t: 0, type: '' }, alarme: null, conseil: null, zone: null, demiTour: false, progres: 0, feux: [], radeaux: [], colis: [], eaux: [],
      score: 0, stat: null, premier: false, fumee: false, colline: 0, passages: []
    };
    var c = P.c = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, volets: 0, train: true, aerofreins: 0, inverseurs: false, ecope: null, largage: false, figure: null, figures: true, presse: false };
    var pos = { long: 0, cote: 0, haut: 0 }, pos2 = { long: 0, cote: 0, haut: 0 }, W = { x: 0, y: 0, z: 0 };
    var cran = 0, cranVoulu = 0, lent = 0, tLent = 0, ordres = 0, tFin = 0, tChrono = false, largueT = 0, gratte = 0, sortie = 0, precAuSol = false, retour = false;

    function dit(t, x) { x = x || {}; x.t = t; if (P.evenements.length < 60) P.evenements.push(x); }
    P.dit = dit;

    /* une piste d’après son nom. En Europe la liste change en route, et la base les connaît toutes : on la copie alors en local */
    function pisteDe(i) {
      var k, q, r;
      for (k = 0; k < M.pistes.length; k++) if (M.pistes[k].id === i) return M.pistes[k];
      q = EU && M.base && M.base.piste(i); if (!q) return null;
      r = Object.create(q); r.a = { x: q.a.x - OR.x, y: q.a.y, z: q.a.z - OR.z }; r.b = { x: q.b.x - OR.x, y: q.b.y, z: q.b.z - OR.z };
      return r;
    }

    /*
     * ---------- les grandes pièces : systèmes de l’avion, ciel vivant, pilote automatique, scénario d’urgence ----------
     * Chacune est facultative (le banc d’essai peut n’en charger aucune) et refaite à chaque départ : P.versionPieces change alors, et
     * l’écran rebranche la console et le ralenti.
     */
    var UR = GG.sim.urgences, SY = GG.sim.systemes, ME = GG.sim.meteo, PL = GG.sim.pilote, SYS = null, U = null, PA = null, T = null;
    var dehors = { exterieur: 15, givrage: 0, pluie: 0, relief: 0, amerrir: false }, CIS = null, tCis = 0, demo = null, demoOn = false, armee = '', tSuivi = 0, tReprise = 0, tArret = 0, escale = false;
    P.versionPieces = 0; P.systemes = P.pilote = P.meteo = P.cisaillement = null; P.demo = null; P.froid = !!mission.froid;
    function systemesNeufs(op) {
      SYS = SY ? SY.creer(id, { depart: op.auSol && P.froid ? 'froid' : 'vol', carburant: op.carburant, graine: op.graine, demarrage: 4 }) : null;
      P.systemes = P.a.systemes = SYS; P.a.effets = SYS ? SYS.effets : null; relief.v = relief.m = 0; relief.k = 0; P.versionPieces++;
      return SYS;
    }
    /* le ciel : une météo de mission suffit. Les trois premières missions gardent l’air lisse d’un matin d’été : on y apprend à voler */
    function cielNeuf(m) {
      var x = copie(m || {}), k, d, q;
      if (mission.n && mission.n <= 3) { x.remous = 0; x.relief = false; }
      for (k = 0; k < (mission.etapes || []).length && !x.piste; k++) { d = mission.etapes[k]; q = d.type === 'atterrir' && pisteDe(d.pistes[0]); if (q && q.aero !== 'nice') { q = sensPiste(q, typeof d.sens === 'string' ? d.sens : q.noms[0], F.vise); x.piste = { x: q.x, z: q.z, cap: q.cap }; } }
      if (EU) { q = terrainDuCiel(); k = q ? cielSur(q) : { centre: { x: P.a.x, z: P.a.z, alt: M.hauteur(P.a.x, P.a.z) } }; x.origine = OR; x.centre = k.centre; x.piste = k.piste; x.arrivee = cielBut(); }
      T = ME ? ME.creer({ graine: mission.graine || mission.n || 1, type: x.type, options: x, monde: M }) : null;
      P.meteo = T; CIS = P.cisaillement = null; P.versionPieces++;
    }
    function cielSur(s) { return { centre: { x: (s.x + s.fx) / 2, z: (s.z + s.fz) / 2, alt: min(s.y, s.fy) }, piste: { x: s.x, z: s.z, cap: s.cap } }; }
    /* le temps qu’il fera là où l’on va : le vrai s’il est connu, sinon celui du départ, posé au-dessus de l’autre terrain ; null si l’on se promène */
    var laBas = null;
    function cielBut() {
      var s = sensVoulu(), q = s && cielSur(s), k;
      if (!s) return null;
      if (!laBas || laBas.terrain !== s.terrain) return { options: q };
      for (k in laBas.options) if (!q[k]) q[k] = laBas.options[k];
      return { type: 'reelle', options: q };
    }
    function viserCiel() { if (EU && T) T.destination(cielBut()); }
    P.tempsLaBas = function (terrain, options) {
      laBas = { terrain: terrain, options: options }; viserCiel();
      if (bonSens()) dit('tourne', { nom: P.versOu().nom, piste: P.destination.sens });
    };
    /* la piste du plan a été choisie avec le vent d’ici : si, d’après le temps de là-bas, l’on y arrive vent dans le dos, ce sera l’autre sens. Vrai si elle change */
    function bonSens() {
      var s = sensVoulu(), v = s && laBas && laBas.terrain === s.terrain && laBas.options.vent, r;
      if (!aNous || !P.vol || choix || !v || v.force * cos((v.de - s.cap) * RAD) > -2.5 || P.suivi && P.suivi.reste < 40000) return false;
      r = laMeilleure(s.terrain);
      return !!r && r !== P.voulue() && P.approcher(r) === true;
    }
    function calerCiel() { if (T) T.caler(P.a.temps, EU ? P.a : undefined); }
    /* en Europe, le temps se joue autour d’un aéroport : celui d’où l’on part, sinon celui où l’on arrive s’il est proche, sinon le plus près de l’avion */
    function terrainDuCiel() {
      var a = P.a, s = P.pisteDepart, k, q, d, b = 1e12;
      if (s) return s;
      s = sensVoulu(); if (s && hyp(s.x - a.x, s.z - a.z) < 90000) return s;
      for (k = 0, s = null; k < M.pistes.length; k++) { q = M.pistes[k]; d = hyp(q.a.x - a.x, q.a.z - a.z) / (q.longueur + 500); if (d < b) { b = d; s = sensConnus(q)[0]; } }
      return s;
    }
    function piloteNeuf() {
      var q = mission.pilote || {};
      PA = PL ? PL.creer(id, { pistes: M.pistes, autoland: q.autoland, config: q.config, manche: R.inclinaison ? 'inclinaison' : 'doigt' }) : null;
      if (PA && EU && NV) {
        /* le relief se lit sur la piste de la base, en mètres absolus : celle de la partie suit l’origine */
        PA.convient = function (idp, nom) { var p = pisteDe(idp), s = p && p.noms.indexOf(nom) === 1 ? 1 : 0, q = p && M.base && M.base.piste(idp); return !!p && NV.utilisable(id, p, s, { vent: ventIci(), realiste: !P.assiste }).ok && !(q && NV.barre(id, q, s, M.base)); };
        PA.ailleurs = function (idp) { var p = pisteDe(idp), A = p && M.base && M.base.aeroport(p.terrain); return A ? NV.ailleurs(id, A, ventLaBas(p.terrain), M.base, { realiste: !P.assiste }) : ''; };
      }
      P.pilote = PA; armee = ''; if (U) U.pilote = PA;
    }
    /* le plus haut sommet des environs, un point sondé par image : c’est lui qui borne les altitudes conseillées par les procédures */
    var relief = { k: 0, m: 0, v: 0 };
    function sonderRelief(a) {
      var k = relief.k++, r = 1200 + (k % 5) * 1900, an = k * 2.399963;
      relief.m = max(relief.m, M.hauteur(a.x + sin(an) * r, a.z + cos(an) * r));
      if (relief.k > 70) { relief.v = relief.m; relief.m = 0; relief.k = 0; }
    }
    if (UR && !mission.libre) U = P.U = UR.suivre(P, { graine: 1 + (mission.n || 0) * 7 + (mission.graine || 0), tableau: o.tableau,
      replacer: function (d, ciel) {
        var op = options(d);
        placer(op); P.contact = null; piloteNeuf(); systemesNeufs(op); P.saut = (P.saut || 0) + 1;
        if (ciel) { cielNeuf(ciel); dit('ciel', { meteo: ciel }); }
        calerCiel();
        return SYS;
      } });

    /* ---------- le milieu : le monde, plus la colonne d’air chaud au-dessus des feux ---------- */
    var milieu = {
      sol: function (x, z) { return M.sol(x, z); }, solPret: M.solPret, pistes: M.pistes, niveauEau: 0,
      vent: function (x, y, z, t, s) {
        s = M.vent(x, y, z, t, s);
        for (var k = 0; k < P.feux.length; k++) {
          var f = P.feux[k];
          if (f.intensite <= 0) continue;
          var dx = x - f.x, dz = z - f.z, d = dx * dx + dz * dz, r = f.r * 1.6;
          if (d < 9 * r * r) s.y += 4.5 * f.intensite * Math.exp(-d / (r * r)) * Math.exp(-max(0, y - f.y) / 260);
        }
        if (T) T.ajouter(x, y, z, t, s);
        return s;
      }
    };
    /* vent moyen à la hauteur h, sans les rafales : c’est lui qui emporte les parachutes */
    var vX = -sin(ventM.de * RAD) * ventM.force, vZ = cos(ventM.de * RAD) * ventM.force;
    function ventMoyen(h) {
      var g = borne(Math.log((max(h, 0) + 0.02) / 0.02) / 6.217, 0, 1.4), v;
      if (EU) { v = ventIci(); vX = -sin(v.de * RAD) * v.force; vZ = cos(v.de * RAD) * v.force; }
      W.x = vX * g; W.z = vZ * g; return W;
    }

    /* ---------- les limites : la zone, élargie autour des points de la mission ; en Europe, celles de la carte, où tout se compte plus large ---------- */
    var Z = M.zone, L = EU ? { x0: -3260000 - OR.x, x1: 3880000 - OR.x, z0: -3360000 - OR.z, z1: 1950000 - OR.z } : { x0: Z.x0, x1: Z.x0 + Z.l, z0: Z.z0, z1: Z.z0 + Z.h };
    var BORD = EU ? { pres: 15000, hors: 3000, rentre: 8000, perdu: 40000 } : { pres: 1400, hors: 700, rentre: 900, perdu: 12000 };
    function elargit(x, z) { L.x0 = min(L.x0, x - 2500); L.x1 = max(L.x1, x + 2500); L.z0 = min(L.z0, z - 2500); L.z1 = max(L.z1, z + 2500); }
    (mission.etapes || []).forEach(function (e) { (e.liste || e.cibles || []).forEach(function (q) { elargit(q.x, q.z); }); });
    if (!EU && mission.depart && mission.depart.x !== undefined) elargit(mission.depart.x, mission.depart.z);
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
        q = pisteDe(d.piste); s = sensPiste(q, d.sens, F.vise);
        var av = 6 + F.longueur;
        op.auSol = true; op.x = s.x + s.ux * av; op.z = s.z + s.uz * av; op.cap = s.cap; op.y = M.hauteur(op.x, op.z); op.vitesse = 0; op.gaz = 0;
        op.volets = fiche.crans[F.cranDeco] || 0; op.train = true;
        P.pisteDepart = s;
      } else {
        op.x = d.x - OR.x; op.y = d.y; op.z = d.z - OR.z; op.cap = d.cap; op.vitesse = nb(d.vitesse, VT.croisiere * 0.85); op.pente = nb(d.pente, 0);
        if (EU) op.y = max(op.y, M.hauteur(op.x, op.z) + 60);
        if (d.gaz !== undefined) op.gaz = d.gaz;
        op.volets = nb(d.volets, 0); op.train = d.train === undefined ? !fiche.trainRentrant : d.train; op.temps = 0;
        P.pisteDepart = null;
      }
      if (d.carburant !== undefined) op.carburant = d.carburant; if (d.fret !== undefined) op.fret = d.fret;
      return op;
    }
    function poseCrans(v) {
      var k, C = fiche.crans, m = 0;
      for (k = 0; k < C.length; k++) if (abs(C[k] - v) < abs(C[m] - v)) m = k;
      cran = cranVoulu = m; c.volets = C[m]; P.cran = m; P.nCrans = C.length - 1;
    }
    function placer(op) {
      if (P.a) V.replacer(P.a, op); else P.a = V.arrondi(V.incassable(V.creer(id, op), mission.incassable), R.arrondi !== false);
      poseCrans(op.volets || 0);
      c.tangage = c.roulis = c.lacet = 0; c.gaz = P.a.gaz; c.freins = 0; c.train = P.a.train > 0.5; c.aerofreins = 0; P.aeroMain = P.aeroAuto = false; c.inverseurs = P.inverseMain = P.inverseChoix = false; c.largage = false; c.ecope = P.ecopeMain = null; P.parc = false; c.figure = null;
      largueT = 0; gratte = 0; sortie = 0; P.demiTour = false; P.alarme = null; P.conseil = null; P.visee.on = false; tLent = 1; precAuSol = P.a.auSol; P.contact = null;
      FG.vide(); aMoi.train = aMoi.volets = false; P.tropLong = repart = refait = false; P.colline = 0; P.enVol = op.auSol ? 0 : 1; tArret = 0; escale = false; tReprise = 120; pisteA.vers = null;
    }
    function etapesNeuves() {
      return (mission.etapes || []).map(function (d) { return { d: d, type: d.type, n: 0, i: 0, t: 0, faits: [], fini: false }; });
    }
    P.navigation = mission.navigation || null; P.escale = '';
    P.recommencer = function () {
      var h0 = P.passages.length ? P.passages[0].h : 0;                      /* l’horloge du bord, là où ce vol a commencé */
      P.phase = 'vol'; P.issue = P.cause = P.choc = P.retour = null; P.frontiere = false; P.temps = 0; P.i = 0; P.score = 0; P.evenements.length = 0; P.colis.length = 0; P.eaux.length = 0; P.progres = 0; P.fumee = false; P.passages.length = 0;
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
      demo = null; demoOn = false; P.demo = null; P.h = h0; P.saut = (P.saut || 0) + 1;
      if (EU) { var nv = P.navigation || {}, pl = mission.plan; P.escale = ''; aNous = nv.nous !== undefined ? nv.nous : !!pl && !pl.versP && pl.debut !== 'approche'; choix = P.ilsChoisi = null; P.vol = nv.vol || null; P.destination = nv.destination || mission.destination || null; P.suivi = null; }
      var op0 = options(depart0()); placer(op0); cielNeuf(met); calerCiel(); dit('ciel', { meteo: met }); piloteNeuf(); systemesNeufs(op0); if (U) { U.systemes = SYS; U.recommencer(); }
      if (JU) JU.recommencer();
      if (P.vol) { majSuivi(); donnerRoute(); bonSens(); }
      if (mission.demo) P.montrer();
      P.eau0 = P.feux.length && !P.planEau ? (P.planEau = planEau(P.feux[0].x, P.feux[0].z)) : P.planEau;
      tChrono = !P.a.auSol && !(P.etapes[0] && P.etapes[0].type === 'pylones');
      tFin = 0;
      debutEtape();
      passage();
      dit('depart');
    };

    /* ---------- démonstration : le pilote automatique vole et se pose, on regarde, et on reprend la main quand on veut ---------- */
    function itineraire(nom) {
      var i, d = null;
      if (!PL) return null;
      for (i = 0; i < PL.DEMOS.length; i++) if (PL.DEMOS[i].id === nom || (nom === true && PL.DEMOS[i].id === 'sud')) d = PL.DEMOS[i];
      if (!d) return null;
      return PL.plan({ de: d.de, vers: id === 'cigale' || id === 'mistral' ? 'cannes' : d.vers, par: d.par, avion: id, pistes: M.pistes });
    }
    /* mission.demo : 'monaco', 'cannes-nice', 'sud' (un vrai voyage, six à treize minutes en jet), ou 'finale' : l’avion arrive de biais, à deux minutes de la piste */
    function depart0() {
      if (EU) return P.navigation && P.navigation.depart || mission.depart || { piste: M.pistes[0].id, sens: M.pistes[0].noms[0] };
      var q = mission.demo && itineraire(mission.demo), s, D, al;
      demo = q;
      if (mission.demo && !q) {
        s = sensPiste(pisteDe(F.crans || id === 'pelican' ? 'nice-04r' : 'cannes-17') || M.pistes[0], F.crans || id === 'pelican' ? '04R' : '35', F.vise); D = F.crans ? 11500 : 5200; al = D * Math.tan(s.plan * RAD) * 0.78;
        return { x: s.x - s.ux * D - s.uz * D * -0.14, y: s.y + al, z: s.z - s.uz * D + s.ux * D * -0.14, cap: cap360(s.cap + 24), vitesse: VT.vref * 1.42, gaz: 0.45 };
      }
      if (q) { elargit(q.depart.x, q.depart.z); q.points.forEach(function (p) { elargit(p.x, p.z); }); }
      return q ? { x: q.depart.x, y: q.depart.alt, z: q.depart.z, cap: q.depart.cap, vitesse: q.depart.vitesse } : mission.depart;
    }
    P.itineraire = itineraire;
    /* la piste la plus commode : l’arrivée du plan ou l’ILS choisi, sinon celle que l’on a devant soi, sinon la plus proche, face au vent de préférence.
       « nice-04r/04R », ou null */
    P.pisteCommode = function () {
      var a = P.a, b = null, bc = 1e9, w = voulue();
      if (w && M.pistes.some(function (q) { return q.id === w.piste; })) return w.piste + '/' + w.sens;
      if (P.piste) return pisteA.s.id + '/' + pisteA.s.nom;
      M.pistes.forEach(function (q) {
        if ((F.crans && q.longueur < 2000) || (id === 'pelican' && q.longueur < 1000)) return;
        sensConnus(q).forEach(function (s) {
          if (!s.plan) return;
          var ex = s.x - s.ux * 5000, ez = s.z - s.uz * 5000, v = ventIci(), w = v.force * cos((v.de - s.cap) * RAD), k = hyp(ex - a.x, ez - a.z) + abs(ecart(s.cap - a.route)) * 25 - w * 500;
          if (k < bc) { bc = k; b = s; }
        });
      });
      return b ? b.id + '/' + b.nom : null;
    };
    /* en vol : se laisser poser. L’itinéraire de la démonstration, sinon la piste la plus commode */
    P.montrer = function () {
      var a = P.a, plan = demo, b = null;
      if (!PA || P.phase !== 'vol') return false;
      if (plan) PA.mode({ route: plan, vitesse: 'auto' });
      else if (P.vol && P.destination) donnerRoute();
      else {
        b = P.pisteCommode(); if (!b) return false;
        PA.mode({ cap: null, route: null, altitude: null, vz: null, approche: b, vitesse: 'auto' });
      }
      PA.regler({ autoland: true, config: 'auto' });
      if (!PA.engager(true, a)) { dit('refus', { txt: PA.refus }); return false; }
      demoOn = true; P.demo = { plan: plan, piste: plan ? plan.approche : b }; dit('demo');
      return true;
    };

    /* ---------- le plan de vol, la destination, l’ILS choisi (Europe) ---------- */
    var ABS = { x: 0, z: 0, vsol: 0, route: 0, carburant: 0 }, SUI = {};
    /* la piste que veut le joueur : l’ILS qu’il a réglé, sinon l’arrivée de son plan */
    function voulue() { return choix || P.destination; }
    P.voulue = function () { var w = voulue(); return w ? w.piste + '/' + w.sens : null; };
    function estVoulue(s) { var w = voulue(); return !!w && !!s && w.piste === s.id && w.sens === s.nom; }
    function sensVoulu() {
      var w = voulue(), l = w && sensDe[w.piste], q;
      if (w && !l) { q = pisteDe(w.piste); l = q && sensConnus(q); }
      return l ? l[l[1].nom === w.sens ? 1 : 0] : null;
    }
    /*
     * Le prochain point du plan. Il ne fait qu’avancer : à moins de dix kilomètres de la branche suivie on garde le fil, même quand l’arrivée repasse au même
     * endroit ; plus loin, on le reprend à la branche la plus proche, jamais en arrière. −1 : un plan neuf, on cherche où l’on en est
     */
    function fil() {
      var s = P.suivi, l = P.vol.points, q, p, dx, dz, t;
      if (!s || s.i >= l.length) return s ? s.i : -1;
      q = l[s.i]; p = s.i ? l[s.i - 1] : P.vol.depart || q; dx = q.x - p.x; dz = q.z - p.z; t = borne(((ABS.x - p.x) * dx + (ABS.z - p.z) * dz) / max(1, dx * dx + dz * dz), 0, 1);
      return hyp(ABS.x - p.x - dx * t, ABS.z - p.z - dz * t) < 10000 ? s.i : max(s.i, NV.rang(P.vol, ABS));
    }
    /* où l’on en est du plan : au point que vise le pilote automatique s’il suit la route, sinon au bout du fil. k : le rang, quand on le sait déjà */
    function majSuivi(k) {
      var a = P.a, i = PA && PA.etat.engage ? PA.etat.iPoint : -1;
      if (!P.vol || !NV) { P.suivi = null; return; }
      ABS.x = a.x + OR.x; ABS.z = a.z + OR.z; ABS.vsol = a.vsol; ABS.route = a.vsol > 4 ? a.route : a.cap; ABS.carburant = a.carburant;
      P.suivi = NV.suivi(P.vol, ABS, k >= 0 ? k : i >= 0 ? max(i, P.suivi ? P.suivi.i : 0) : fil(), SUI);
    }
    /* la route au pilote automatique, à partir de là où l’on en est ; il s’en sert dès qu’on l’engage, et ses barres la montrent avant */
    function donnerRoute() {
      var r;
      if (!PA || !NV || !P.vol) return;
      r = NV.locale(P.vol, OR, P.a); if (P.suivi) r.k = min(P.suivi.i, r.points.length - 1);
      PA.mode({ cap: null, route: r, altitude: null, vz: null, vitesse: 'auto' }); armee = '';
    }
    /* le vent du moment : celui du ciel vivant quand il change en route, sinon celui de la mission */
    function ventIci() { return EU && T && T.monde && T.monde.vent || ventM; }
    P.vent = ventIci;
    /* celui du terrain où l’on va, quand on le connaît (aNous : la piste d’arrivée est notre choix, pas celui du joueur : ce vent-là peut en changer) */
    var aNous = false;
    function ventLaBas(terrain) { return laBas && laBas.terrain === terrain && laBas.options.vent || ventIci(); }
    P.ici = function () { return { x: P.a.x + OR.x, z: P.a.z + OR.z, cap: P.a.cap }; };
    /* le nom d’un aéroport : sa ville (« Rome »), ou en entier (« Rome Fiumicino ») */
    P.lieu = function (id2, entier) { var B = M.base, A = B && B.aeroport(id2); return !A ? '' : entier ? B.titre ? B.titre(A) : A.nom : B.lieu ? B.lieu(A) : A.ville || A.nom; };
    var vers = { piste: '', nom: '', terrain: '' };
    /* où l’on va : {piste, terrain, nom}, ou null */
    P.versOu = function () {
      var d = P.destination, q;
      if (!d) return null;
      if (vers.piste !== d.piste) { q = M.base && M.base.piste(d.piste); vers.piste = d.piste; vers.terrain = q ? q.terrain || q.aero : ''; vers.nom = P.lieu(vers.terrain); }
      return vers;
    };
    /* où commence le vol, où reprend la partie : l’image doit y porter le monde d’abord */
    P.depart = function () { var d = depart0(), q = d.piste && pisteDe(d.piste); return q ? { x: q.a.x + OR.x, z: q.a.z + OR.z } : { x: d.x, z: d.z }; };
    P.reprisEn = function () { var k = rangReprise(), q = k > 0 && P.passages[k]; return q ? { x: q.x + OR.x, z: q.z + OR.z } : P.depart(); };
    /* vol : celui de GG.sim.navigation, en absolu ; null : plus de plan */
    P.suivre = function (vol) {
      P.vol = vol || null; P.suivi = null;
      if (vol) { P.destination = lisRef(vol.approche) || P.destination; choix = P.ilsChoisi = null; donnerRoute(); majSuivi(); } else { P.destination = null; choix = P.ilsChoisi = null; if (PA) PA.mode({ route: null, approche: null }); }
      viserCiel(); dit('plan');
      return true;
    };
    P.choisirIls = function (ref) {
      var r = lisRef(ref), q = r && pisteDe(r.piste);
      if (ref && (!q || q.pentes && !q.pentes[q.noms.indexOf(r.sens) === 1 ? 1 : 0])) return false;
      choix = r; P.ilsChoisi = r ? ref : null; nommee = null; choisirPiste(); majPiste(); viserCiel();
      return true;
    };
    /* « Y aller » : un plan d’ici jusqu’à cette piste, et son ILS. Vrai, ou pourquoi l’on n’ira pas */
    P.approcher = function (ref) {
      var r = lisRef(ref), q = r && pisteDe(r.piste), s, a = P.a, v, de;
      if (!EU || !NV || !q) return 'Cette piste n’est pas dans la carte';
      s = q.noms.indexOf(r.sens) === 1 ? 1 : 0;
      if (q.pentes && !q.pentes[s]) { v = NV.utilisable(id, q, 1 - s, { vent: ventLaBas(q.terrain), realiste: !P.assiste }); return v.ok ? 'Relief dans l’axe' + ESP + ': choisissez l’autre sens' : v.raison || 'Relief dans l’axe'; }
      v = NV.utilisable(id, q, s, { vent: ventLaBas(q.terrain), realiste: !P.assiste }); if (!v.ok) return v.raison;
      /* pas encore décollé : le plan part du bout de la piste ; en l’air, d’où l’on est. Changer seulement de piste garde les étapes qui restent */
      de = P.pisteDepart;
      v = dIci(ref, a.auSol && P.enVol === 0 && de && hyp(a.x - de.x, a.z - de.z) < de.longueur ? de.id + '/' + de.nom : null,
        !P.vol || P.vol.vers !== q.terrain ? [] : P.vol.points.filter(function (p, i) { return p.genre === 'etape' && i >= (P.suivi ? P.suivi.i : 0); }));
      if (v.refus) return v.refus;
      aNous = ref === laMeilleure(q.terrain);
      return P.suivre(v);
    };
    function dIci(ref, de, etapes) {
      var a = P.a;
      return NV.fabriquer({ de: de || { x: a.x + OR.x, y: a.y, z: a.z + OR.z, cap: a.vsol > 4 ? a.route : a.cap, vitesse: a.vv }, approche: ref, etapes: etapes,
        avion: id, vent: ventIci(), base: M.base, realiste: !P.assiste, carburant: a.carburant, libre: true });
    }
    /* trop de vent dans le dos pour se poser : le pilote automatique se présente de lui-même à l’autre bout. L’arrivée, son ILS et le trait de la carte l’y suivent ;
       il garde la main, et sa propre approche */
    function autreBout(ref) {
      var r = lisRef(ref), v;
      if (!EU || !r || !P.destination || ref === P.voulue()) return;
      if (P.vol) { v = dIci(ref, null, []); if (!v.refus) P.vol = v; }
      P.destination = r; P.suivi = null; P.choisirIls(null); majSuivi(); dit('plan');
    }
    function laMeilleure(terrain) { return NV.meilleurePiste(id, terrain, ventLaBas(terrain), M.base, { realiste: !P.assiste }); }
    /* à l’escale : le vol suivant jusqu’à cette piste, le plein fait, au départ de la piste qu’il faut. Rend ce que P.repartir attend, ou {refus} */
    P.preparer = function (ref) {
      var r = lisRef(ref), q = r && pisteDe(r.piste), v = q ? NV.fabriquer({ de: P.escale, vers: q.terrain, approche: ref, avion: id, vent: ventIci(), base: M.base, realiste: !P.assiste }) : { refus: 'Cette piste n’est pas dans la carte' };
      return v.refus ? v : { vol: v, depart: { piste: v.depart.piste, sens: v.depart.sens, carburant: v.carburant }, destination: r, nous: ref === laMeilleure(q.terrain) };
    };
    /* on repart : c’est un nouveau vol, à l’heure et par le temps qu’il est */
    P.repartir = function (n) {
      if (laBas && laBas.terrain === P.escale) { met = copie(met); met.type = 'reelle'; for (var k in laBas.options) met[k] = laBas.options[k]; }
      P.navigation = n; P.passages.length = 1; P.passages[0].h = P.h; P.recommencer();
    };
    /* le plan pour le pilote automatique et son tableau : une copie dans le repère du monde, ou null */
    P.route = function () { return P.vol && NV ? NV.locale(P.vol, OR, P.a) : null; };
    P.arrivee = function () { var d = P.destination, l = P.versOu(); return l ? { id: l.terrain, nom: l.nom, piste: d.piste, sens: d.sens } : null; };
    /* le pilote automatique suit le plan, dès maintenant : vrai, ou pourquoi il ne peut pas */
    P.laisser = function () {
      if (!PA) return 'Pas de pilote automatique ici';
      if (!P.vol) return 'Choisissez d’abord une arrivée sur la carte';
      donnerRoute();
      return PA.etat.engage || PA.engager(true, P.a) ? true : PA.refus || 'Impossible pour le moment';
    };
    /* quel bout de chaque piste convient, et ce qui empêche les autres : pour la carte. A : un aéroport de la base */
    P.bouts = function (A) {
      var B = M.base, o = { vent: ventLaBas(A.id), realiste: !P.assiste }, l = [], m = laMeilleure(A.id);
      B.pistes(A).forEach(function (q) {
        [0, 1].forEach(function (s) {
          var u = NV.utilisable(id, q, s, o), r = q.id + '/' + q.noms[s], barre = !!q.pentes && !q.pentes[s];
          l.push({ ref: r, nom: q.noms[s], longueur: q.longueur, herbe: q.surface !== 'dur', ok: u.ok, raison: u.raison, juste: u.juste, mieux: r === m, freq: barre ? '' : NV.frequence(q.id, q.noms[s], B), portee: barre ? 0 : q.portees ? q.portees[s] : 46000 });
        });
      });
      return l.sort(function (a, b) { return (b.mieux - a.mieux) || (b.ok - a.ok) || (a.juste - b.juste) || b.longueur - a.longueur || (a.nom < b.nom ? -1 : 1); });
    };

    /* photo de la partie à un point de passage : on y revient après un accident. Quand l’étape commence au ras du sol ou de l’eau (les soutes pleines, les roues qui quittent la piste), il est promis, et se note dès vingt-cinq mètres */
    var promis = false;
    function passage() {
      var a = P.a;
      if (P.phase !== 'vol' || a.casse) return;
      if (P.passages.length && !reprenable()) { promis = true; return; }
      promis = false; P.passages.push(photo());
      if (P.passages.length > 1) dit('passage');
    }
    /* si près de la piste, un pilote automatique que l’on rengage ne saurait plus se poser : il remettrait les gaz. On le reprend au passage d’avant, s’il est récent */
    function tropBas(q) { return !!(PA && PA.etat.engage) && P.a.hauteur < 130 && P.a.vz < 0 && P.h - q.h < 300; }
    function reprenable() { var a = P.a; return !(a.auSol || a.flotte || a.hauteur < 25 || abs(a.roulis) > 100); }
    function photo() {
      var a = P.a;
      return {
        u: U ? U.photo() : null, s: SYS ? SYS.instantane() : null, vol: P.vol, destination: P.destination, nous: aNous, engage: !!(PA && PA.etat.engage), rang: P.suivi ? P.suivi.i : -1,
        t: P.temps, h: P.h, x: a.x, z: a.z, i: P.i, score: P.score, stat: copie(P.stat), etapes: P.etapes.map(function (e) { return { n: e.n, i: e.i, t: 0, faits: e.faits.slice(), fini: e.fini }; }),
        feux: P.feux.map(function (f) { return f.intensite; }), radeaux: P.radeaux.map(function (r) { return { vu: r.vu, fait: r.fait }; }), chrono: tChrono, panne: a.panne,
        op: P.passages.length === 0 ? null : { x: a.x, y: a.y, z: a.z, cap: a.route, vitesse: max(a.vv, 1.35 * a.vs), pente: borne(a.pente, -6, 6), gaz: c.gaz, volets: a.volets, train: a.train > 0.5, carburant: a.carburant, eau: a.eau, assistance: P.assiste ? 'assiste' : 'realiste', moteur: true }
      };
    }
    /* un long vol se reprend toutes les trois minutes de vol tranquille, sans rien en dire ; on garde le départ et les six derniers */
    function jalon(dt) {
      var a = P.a;
      if (a.hauteur < 150 || abs(a.roulis) > 30 || P.alarme || P.demiTour || a.panne || !reprenable() || (tReprise += dt) < 180) return;
      tReprise = 0; P.passages.push(photo()); if (P.passages.length > 7) P.passages.splice(1, 1);
    }
    /* vol libre : l’entrée en finale aussi, une fois par approche. Un atterrissage raté se refait de là, pas depuis le parking, ni trois minutes plus tôt */
    var finaleNotee = false;
    function jalonFinale() {
      var a = P.a, q = pisteA;
      if (!P.piste || a.auSol || !q.finale) { finaleNotee = false; return; }
      if (finaleNotee || P.enVol < 15 || q.vers !== q.s || q.d > F.approche * 0.85 || q.d < F.approche * 0.25 || abs(q.cote) > 40 + q.d * 0.1 || a.hauteur < 40 || a.vz > 0.5 || abs(a.roulis) > 20 || P.alarme || P.demiTour || a.panne || PA && PA.etat.engage) return;
      finaleNotee = true; tReprise = 0; q = photo(); q.finale = true; P.passages.push(q); if (P.passages.length > 7) P.passages.splice(1, 1);
    }
    /* reprise : le dernier passage assez loin de l’accident (sinon on y retournerait tout droit) */
    function rangReprise() {
      var a = P.a, k = P.passages.length - 1;
      while (k > 0 && (P.temps - P.passages[k].t < 7 || hyp(P.passages[k].x - a.x, P.passages[k].z - a.z) < 450)) k--;
      return k;
    }
    P.reprisePossible = function () { return rangReprise() > 0; };
    P.repriseEnFinale = function () { return !!P.passages[rangReprise()].finale; };
    /*
     * Le téléphone a coupé l’image, ou fermé l’appli : on emporte la partie telle qu’elle est, et on la retrouve dans une autre (même mission).
     * Après un accident, le dernier passage, celui que la carte proposait, s’il y en a un.
     * En Europe, tout y est en absolu et tient dans un texte JSON : l’autre partie n’aura pas la même origine.
     */
    P.emporter = function () {
      var l = P.passages, n = l.length, rend = P.phase === 'fini' && P.peutRevenir(), k = !rend && (EU ? P.phase !== 'vol' : P.phase === 'accident') ? rangReprise() : 0;
      if (rend && !EU) return l.concat(P.retour);                                      /* sorti de la région, la carte à l’écran : on se retrouvera dedans, demi-tour fait */
      if (!rend && !k && (P.phase !== 'vol' || P.a.casse)) return null;
      if (!EU) { if (k) return l.slice(0, k + 1); passage(); return P.passages.length > 1 ? P.passages.slice() : null; }
      l = rend ? [l[0], P.retour] : k ? [l[0], l[k]] : reprenable() && !(n > 1 && tropBas(l[n - 1])) ? [l[0], photo()] : n > 1 && P.enVol > 0 ? [l[0], l[n - 1]] : null;
      return l && { v: 1, vol: P.vol, choix: P.ilsChoisi, reste: P.suivi ? Math.round(P.suivi.reste) : null, passages: l.map(function (q) { q = recule(q, -OR.x, -OR.z); q.vol = null; return q; }) };
    };
    function recule(q, dx, dz) { var r = copie(q); r.vol = q.vol; r.x -= dx; r.z -= dz; if (r.op) { r.op.x -= dx; r.op.z -= dz; } return r; }
    P.retrouver = function (l) {
      var r = l && l.v === 1 ? l : null;
      if (r) l = r.passages.map(function (q) { q = recule(q, OR.x, OR.z); q.vol = r.vol; return q; });
      if (!l || l.length < 2) return false;
      l.forEach(function (q) { if (q.op) q.op.assistance = P.assiste ? 'assiste' : 'realiste'; });          /* l’aide a pu changer au menu depuis */
      P.passages = l; P.reprendre(l.length - 1); P.stat.reprises--; if (r && r.choix) P.choisirIls(r.choix); if (r && r.modes && PA && PA.etat.engage) PA.mode(r.modes); return true;
    };
    P.reprendre = function (rang) {
      var k = rang === undefined ? rangReprise() : rang, q;
      if (k <= 0) { var rep = P.stat.reprises; P.recommencer(); P.stat.reprises = rep; return false; }
      q = P.passages[k]; P.passages.length = k + 1; promis = false; finaleNotee = !!q.finale;
      var n = P.stat.reprises + 1;
      P.phase = 'vol'; P.issue = P.cause = P.choc = P.retour = null; P.frontiere = false; P.i = q.i; P.score = q.score; P.temps = q.t; P.stat = copie(q.stat); P.stat.reprises = n; tChrono = q.chrono; P.colis.length = P.eaux.length = 0; tFin = 0; P.evenements.length = 0; P.fumee = false;
      q.etapes.forEach(function (e, j) { var x = P.etapes[j]; x.n = e.n; x.i = e.i; x.t = 0; x.faits = e.faits.slice(); x.fini = e.fini; });
      q.feux.forEach(function (v, j) { P.feux[j].intensite = v; }); q.radeaux.forEach(function (v, j) { P.radeaux[j].vu = v.vu; P.radeaux[j].fait = v.fait; P.radeaux[j].enRoute = false; });
      placer(q.op); piloteNeuf(); systemesNeufs(q.op); P.h = q.h; P.saut = (P.saut || 0) + 1;
      if (q.panne) V.panne(P.a, true); if (SYS && q.s) SYS.reprendre(q.s); if (U) { U.systemes = SYS; if (q.u) U.remettre(q.u); }
      if (EU) { P.vol = q.vol; P.destination = q.destination; P.suivi = null; aNous = !!q.nous; viserCiel(); }
      calerCiel();
      P.etape = P.etapes[P.i] || null; P.derniere = null;
      if (EU && P.vol) { majSuivi(q.rang); donnerRoute(); bonSens(); }
      /* le pilote automatique reprend : en Europe toujours, avec le plan s’il y en a un ; après un demi-tour, droit devant, à l’altitude et à la vitesse demandées */
      if (PA && (q.pa || EU && q.engage) && PA.engager(true, P.a) && q.pa && !(EU && P.vol)) PA.mode({ cap: q.op.cap, altitude: max(q.pa.altitude, q.op.y), vitesse: q.pa.vitesse });
      dit('reprise', { retour: retour || !!q.retour, gaz: !!q.remis }); dit('etape', { i: P.i, reprise: true });
      return true;
    };
    /* vol libre « Réaliste », sorti de la région ou de l’Europe : l’avion n’a rien, le vol non plus. On le retrouve dans la zone, trois kilomètres après le bord, le nez vers le milieu,
       avec son altitude, sa vitesse (sous la limite), ses gaz (de quoi tenir le palier, au moins), son pilote automatique, son carburant, ses pannes, son plan et son chrono. La photo se prend au moment où l’on sort : pendant que la carte est à l’écran, plus personne ne pilote */
    function photoRetour() {
      var a = P.a, q = photo(), o = q.op, cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2, h = -1e9, n;
      o.x = borne(o.x, L.x0 + 3000, L.x1 - 3000); o.z = borne(o.z, L.z0 + 3000, L.z1 - 3000); o.cap = capVers(cx - o.x, cz - o.z); o.pente = 0;
      for (n = 0; n <= 24; n++) h = max(h, M.hauteur(o.x + sin(o.cap * RAD) * n * 500, o.z - cos(o.cap * RAD) * n * 500));
      o.y = max(o.y, h + 450); q.x = o.x; q.z = o.z; if (a.vi > 0.95 * a.vmax) o.vitesse *= 0.95 * a.vmax / a.vi;
      q.pa = PA && PA.etat.engage ? { altitude: PA.modes.altitude, vitesse: PA.modes.vitesse } : null; q.retour = true;
      /* manette au ralenti, l’avion rendu descendrait vers le relief : il repart avec au moins de quoi tenir sa hauteur, et on le dit. Pas avec un moteur en panne : pousser les autres le ferait virer */
      h = moteursVifs() === 1 ? V.trimer(id, { altitude: o.y, vitesse: o.vitesse, volets: o.volets, train: o.train, masse: a.masse }).gaz : 0;
      if (o.gaz < h) { q.remis = h > o.gaz + 0.05 && !(q.pa && !PA.modes.gazManuel); o.gaz = h; }
      return q;
    }
    P.peutRevenir = function () { return !!P.retour && (P.phase === 'fini' || P.frontiere); };
    /* vol libre de la Côte d’Azur, au bord de la région : de quoi le continuer dans une partie d’Europe (P.retrouver), pilote automatique compris. Ici l’origine n’a jamais
       bougé : tout est déjà en absolu */
    P.emigrer = function () {
      var o = PA && PA.etat.engage ? PA.modes : null;
      return !EU && P.frontiere && P.passages.length ? { v: 1, vol: null, choix: null, reste: null, passages: [P.passages[0], photo()], modes: o && !o.route && !o.approche ? { cap: o.cap, altitude: o.altitude, vz: o.vz, vitesse: o.vitesse } : null } : null;
    };
    P.retourEn = function () { return { x: P.retour.x + OR.x, z: P.retour.z + OR.z }; };
    P.revenir = function () {
      var l = P.passages.slice();
      if (!P.peutRevenir()) return false;
      P.passages.push(P.retour); retour = true; P.reprendre(P.passages.length - 1); retour = false; P.stat.reprises--; P.passages = l;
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
      e.fini = true; P.ecopeMain = null;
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
      if (a.auSol || (a.flotte && ty === 'eau')) { dit('refus', { id: 'action', txt: 'Attendez d’être en vol' }); return; }
      if (ty === 'eau') {
        if (a.eau < 300) { dit('refus', { id: 'action', txt: 'Soutes vides' + ESP + ': allez écoper ' + (EU ? 'sur un lac ou ' : '') + 'en mer' }); return; }
        if (largueT > 0) return;
        q = depuisAvion({ litres: a.eau, impact: null }); q.x0 = a.v.x; q.z0 = a.v.z; q.duree = borne(q.litres / 3500, 0.7, 2.6);
        P.eaux.push(q); largueT = 3; P.stat.largages++;
        dit('largage', { eau: true, litres: q.litres, q: q });
        return;
      }
      if (gratte > 0) return;
      var hmax = e && e.d.hmax;
      if (a.hauteur < 25) { dit('refus', { id: 'action', txt: 'Trop bas' + ESP + ': le parachute n’aurait pas le temps' }); return; }
      if (hmax && a.hauteur > hmax) { dit('refus', { id: 'action', txt: 'Trop haut' + ESP + ': descendez sous ' + hmax + ESP + 'm' }); return; }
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
          if (mission.libre) P.colis.splice(k, 1);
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

    /* ---------- la piste visée : celle de la mission, ou en vol libre celle du plan, sinon celle qui se présente devant ---------- */
    var pisteA = { s: null, plan: 3, d: 0, cote: 0, haut: 0, aligne: false, finale: false, cout: 0, vers: null }, sensDe = {}, nommee = null;
    /* le faisceau d’alignement, en Europe : 46 km (25 milles) devant le seuil, 35° de part et d’autre, vu de l’antenne, au bout de la piste */
    function recu(d, cote, s) { return d > -s.longueur && d < 46300 && abs(cote) < 0.7 * (d + s.longueur) + 100; }
    function sensConnus(q) { return sensDe[q.id] || (sensDe[q.id] = [sensPiste(q, q.noms[0], F.vise), sensPiste(q, q.noms[1], F.vise)]); }
    function choisirPiste() {
      var a = P.a, e = P.etape, d = null, best = null, bc = 1e9, pres = null, bp = 1e9, tot = false, auto = PA && PA.etat.engage && PA.modes.approche, k, j;
      if (e && (e.type === 'atterrir' || e.type === 'arreter')) { for (k = P.i; k > 0 && P.etapes[k].type !== 'atterrir'; k--) {} d = P.etapes[k].type === 'atterrir' ? P.etapes[k].d : null; if (!d) { P.piste = null; return; } }
      else if (e && e.type === 'anneaux' && P.etapes[P.i + 1] && P.etapes[P.i + 1].type === 'atterrir') d = P.etapes[P.i + 1].d;
      else if (!mission.libre) { P.piste = null; P.ils.actif = false; return; }
      for (k = 0; k < M.pistes.length; k++) {
        var q = M.pistes[k], w = d ? null : voulue(), chez = !!w && w.piste === q.id;
        if (d ? d.pistes.indexOf(q.id) === -1 : !chez && (F.crans && q.longueur < 2000 || id === 'pelican' && q.longueur < 1000)) continue;
        for (j = 0; j < 2; j++) {
          var s = sensConnus(q)[j];
          if (!s.plan || d && d.sens && (typeof d.sens === 'string' ? s.nom !== d.sens : d.sens.indexOf(s.nom) < 0)) continue;
          surAxe(s, a.x, a.y, a.z, pos);
          var av = -pos.long, ex = s.x - s.ux * 700, ez = s.z - s.uz * 700, vers = capVers(ex - a.x, ez - a.z), dist = hyp(ex - a.x, ez - a.z), cout;
          if (d) cout = dist + abs(ecart(vers - a.route)) * 9 + abs(ecart(s.cap - vers)) * 12;
          else if (chez && w.sens === s.nom) {
            /* la piste du plan l’emporte dès que son faisceau est reçu, sauf si l’on est en train de se poser sur une autre */
            if (!recu(av, pos.cote, s)) continue;
            cout = (dist + abs(pos.cote) * 4) * (abs(ecart(s.cap - a.route)) < 55 ? 0.1 : 0.5);
          } else {
            if (av > 13000 || av < -s.longueur || (EU ? pos.haut > av * 0.12 + 150 : a.hauteur > av * 0.25 + 300)) continue;
            if (abs(ecart(s.cap - a.route)) > 50 || abs(pos.cote) > 0.6 * max(av, 0) + 60) continue;
            cout = (dist + abs(pos.cote) * 12) * (auto === s.id + '/' + s.nom ? 0.1 : 1);          /* deux pistes côte à côte : celle où le pilote automatique se présente ; à la main, celle dans l’axe de laquelle on arrive, pas la plus proche */
          }
          if (pisteA.s === s) cout *= pisteA.finale && (d || chez || abs(pos.cote) < 60 + 0.03 * max(av, 0)) ? 0.2 : 0.7;               /* on ne change pas de piste en finale */
          if (cout < bc) { bc = cout; best = s; tot = !d && !(chez && w.sens === s.nom) && av > 9000; }
          if (av <= 9000 && cout < bp) { bp = cout; pres = s; }
        }
      }
      if (tot) best = pres && pres.terrain !== best.terrain ? pres : null;     /* à plus de neuf kilomètres on ne montre rien, et surtout pas sa voisine du même aéroport, un peu plus proche */
      pisteA.s = best; P.piste = best ? pisteA : null;
      if (!best) P.ils.actif = false;
    }
    /* de quel ILS on parle : son nom, sa fréquence, sa pente */
    function nommer(s) {
      var I = P.ils;
      if (nommee === s) return;
      nommee = s; I.id = s ? s.id + '/' + s.nom : ''; I.nom = s ? s.nom : ''; I.aero = s ? s.terrain : ''; I.cap = s ? s.cap : 0; I.plan = s ? s.plan : 0;
      I.freq = s && NV && NV.frequence ? NV.frequence(s.id, s.nom, M.base) : '';
    }
    /* au-delà de la portée de la piste, le relief dépasse parfois le plan de descente : l’aiguille suit alors la plus faible pente qui passe au-dessus de tout ce qui reste à franchir. Relu chaque seconde */
    var planVu = { s: null, t: -9, tg: 0 };
    function penteSure(s, d, tg) {
      P.ils.barre = false;
      if (!EU || d < s.portee) return tg;
      if (planVu.s !== s || P.temps < planVu.t || P.temps >= planVu.t + 1) {
        planVu.s = s; planVu.t = P.temps; planVu.tg = 0;
        for (var k = s.portee, c, x, z; k < min(d, 18500) + 100; k += 200) for (c = -0.02; c < 0.03; c += 0.02) { x = s.x - s.ux * k - s.uz * c * k; z = s.z - s.uz * k + s.ux * c * k; planVu.tg = max(planVu.tg, (M.hauteur(x, z) + 30 + 0.004 * k - s.y) / (k + s.vise)); }
      }
      P.ils.barre = planVu.tg > tg;          /* barre : le plan de descente traverse le relief, ses cadres ne se dessinent pas là-bas */
      return max(tg, planVu.tg);
    }
    function majPiste() {
      var a = P.a, s = pisteA.s, I = P.ils;
      if (!P.piste) {
        I.montre = false;
        if (EU) { s = sensVoulu(); nommer(s); I.loc = I.pente = 0; I.dme = I.distance = s ? hyp(s.x - a.x, s.z - a.z) : 0; }          /* pas encore reçu : on sait déjà lequel, et à quelle distance */
        return;
      }
      surAxe(s, a.x, a.y - hRep, a.z, pos);
      pisteA.plan = a.panne ? F.crans ? 5.2 : 7.5 : s.plan;                 /* moteur coupé : la pente que tient un planeur un peu pressé. L’avion de ligne plane bien mieux : 3,2 degrés tout rentré, 7,6 tout sorti */
      var d = -pos.long, dv = d + s.vise, tg = Math.tan(pisteA.plan * RAD);
      pisteA.d = d; pisteA.cote = pos.cote; pisteA.haut = pos.haut;
      pisteA.aligne = d > -s.longueur && abs(ecart(s.cap - a.route)) < 55 && abs(pos.cote) < max(d, 0) * 0.35 + 70;
      pisteA.finale = pisteA.aligne && d < F.approche * (a.panne && F.crans ? 2 : 1.25) && d > -s.longueur;          /* un avion de ligne sans moteur prépare son arrivée de bien plus loin */
      I.actif = EU ? recu(d, pos.cote, s) : d > -s.longueur && d < 22000 && abs(ecart(s.cap - a.cap)) < 100 && abs(pos.cote) < max(d, 0) * 0.8 + 200;
      I.loc = borne(-pos.cote / ((max(d, 0) + s.longueur * 0.8 + 200) * Math.tan(2.5 * RAD)), -1, 1);
      I.glisse = !EU || dv < 18500;                                         /* le plan de descente porte moins loin que l’alignement */
      I.pente = I.glisse && dv > 40 ? borne((dv * penteSure(s, d, tg) - pos.haut) / (max(dv, 250) * Math.tan(0.7 * RAD)), -1, 1) : 0;
      I.distance = max(0, d); I.dme = hyp(s.x - a.x, s.z - a.z); nommer(s);
      /* vol libre : l’ILS se montre quand on vient vers la piste, pas quand on en décolle, ni quand le pilote automatique ne fait que survoler un terrain */
      if (d > 100 && !a.auSol) pisteA.vers = s; else if (pisteA.vers !== s) pisteA.vers = null;
      I.montre = !!mission.libre && I.actif && pisteA.vers === s && (estVoulue(s) || pisteA.aligne && !(EU && PA && PA.etat.engage && PA.modes.route && !PA.modes.approche));
    }
    P.surAxe = surAxe;
    /* trop haut pour ce qu’il reste de piste : en plongeant à huit degrés, on toucherait trop loin pour s’arrêter. On remet les gaz et l’on refait
       un tour ; le repère repart alors vers l’entrée d’approche, et y reste jusqu’à ce que l’on s’en rapproche */
    P.tropLong = false;
    function majTropLong(dt) {
      var a = P.a, q = pisteA, e = P.etape, roule, touche;
      if (!P.assiste || a.auSol || a.flotte || a.panne || !P.piste || !e || e.type !== 'atterrir' || PA && PA.etat.engage) { P.tropLong = false; tLong = 0; return; }
      if (P.tropLong) { if (q.d > F.approche * 0.7 || a.hauteur < 6 && q.finale) P.tropLong = false; return; }
      roule = a.vi * a.vi / 5; touche = max(0, a.hauteur - 3) / 0.14 - q.d;
      tLong = q.finale && q.d < F.approche * 0.35 && a.hauteur > 12 && touche + roule > q.s.longueur * 0.97 ? tLong + dt : 0;
      if (tLong > 0.6) { P.tropLong = true; tLong = 0; }
    }
    var tLong = 0;
    /* en finale à la main, le pilote automatique débrayé calcule quand même : ses barres de tendance disent où aller, et il est prêt si on l’engage */
    function armer() {
      var e = P.etape, q = P.piste && (e && e.type === 'atterrir' || mission.libre && (pisteA.finale || P.ils.actif && estVoulue(pisteA.s))) ? pisteA.s.id + '/' + pisteA.s.nom : '';
      if (!PA || PA.etat.engage || P.a.auSol || q === armee) return;
      armee = q; if (!EU || (PA.modes.approche || '') !== q) PA.mode({ approche: q || null });
    }
    P.guide = function () { return PA ? PA.guide(P.a, milieu) : null; };
    P.milieu = milieu;

    /* ---------- le guidage : où regarder maintenant ---------- */
    function viser(type, x, y, z, txt, r, cap) { var g = P.cible; g.on = true; g.type = type; g.x = x; g.y = y; g.z = z; g.txt = txt || ''; g.rayon = r || 0; g.cap = cap; }
    /* ce que dit le repère au bout de la route : un lieu, ou ce qui va s’y passer. Un point de la montée n’a rien à dire, et « Arrivée » ferait croire à la piste */
    function repere(q) { return q.genre === 'montee' || q.genre === 'croisiere' ? '' : q.genre === 'arrivee' ? 'Approche' : q.nom; }
    function majCible() {
      var a = P.a, e = P.etape, g = P.cible, k, q, s, b = null, d;
      g.on = false; g.capSeul = false;
      if (!e && !EU) return;
      if (!e) {
        /* en Europe : la piste où l’on va dès qu’on la reçoit, sinon le prochain point du plan */
        s = pisteA.s; q = P.suivi && P.vol.points[P.suivi.i];
        if (a.auSol) return;
        if (P.piste && estVoulue(s) && pisteA.d > -s.vise) viser('piste', s.x + s.ux * s.vise, s.y, s.z + s.uz * s.vise, 'Piste ' + s.nom, s.largeur, s.cap);
        else if (q && !(P.piste && estVoulue(s) && pisteA.finale)) viser('route', q.x - OR.x, nb(q.alt, a.y), q.z - OR.z, repere(q), 800, P.suivi.cap);          /* au-dessus de la piste, on se pose : le repère ne retourne pas à une étape */
      }
      else if (e.type === 'anneaux') { q = e.d.liste[e.i]; if (q) viser('anneau', q.x, q.y, q.z, '', q.r, q.cap); }
      else if (e.type === 'pylones') {
        q = e.d.liste[e.i];
        if (q) { d = q.cote === 'porte' ? 0 : q.cote === 'droite' ? 28 : -28; viser('pylone', q.x + cos(q.cap * RAD) * d, 14, q.z + sin(q.cap * RAD) * d, q.cote === 'porte' ? 'Entre les deux' : 'Par la ' + q.cote, 25, q.cap); }
      } else if (e.type === 'cap') {
        g.capSeul = true; g.cap = e.d.cap;
      } else if (e.type === 'larguer') {
        e.d.cibles.forEach(function (v, n) { if (e.faits.indexOf(n) !== -1) return; d = hyp(v.x - a.x, v.z - a.z); if (!b || d < b.dd) { b = v; b.dd = d; } });
        if (b) viser('cible', b.x, M.hauteur(b.x, b.z), b.z, 'Cible', b.r);
      } else if (e.type === 'ecoper' || (e.type === 'feux' && a.eau < (a.flotte ? fiche.eauMax * 0.92 : 1500) && largueT <= 0)) {
        if (a.flotte || (M.distRivage(a.x, a.z) < -230 && a.hauteur < 60)) { g.on = false; } else viser('ecope', P.eau0.x, 0, P.eau0.z, 'Écopage', 400);
      } else if (e.type === 'feux') {
        for (k = 0; k < P.feux.length; k++) { q = P.feux[k]; if (q.intensite <= 0) continue; d = hyp(q.x - a.x, q.z - a.z) * (P.feuVise === k ? 0.6 : 1); if (!b || d < b.dd) { b = q; b.dd = d; b.k = k; } }
        if (b) { P.feuVise = b.k; viser('feu', b.x, b.y, b.z, 'Foyer', b.r); }
      } else if (e.type === 'radeaux') {
        for (k = 0; k < P.radeaux.length; k++) { q = P.radeaux[k]; if (q.fait || q.enRoute) continue; d = hyp(q.x - a.x, q.z - a.z); if (!b || d < b.dd) { b = q; b.dd = d; } }
        if (b) viser('radeau', b.x, 0, b.z, b.vu ? 'Radeau' : 'Fusée de détresse', 110);
      } else if (e.type === 'atterrir' && P.piste) {
        s = pisteA.s; var ap = F.approche * (s.longueur < 800 ? 0.6 : 1), tp = Math.tan(pisteA.plan * RAD);
        surAxe(s, a.x, a.y, a.z, pos2);
        if (a.panne) {
          /* l’entrée se place là où la hauteur restante se dépense tout juste : trop haut, le détour s’allonge */
          var long = max(0, pos2.haut) / tp - s.vise, lo = 500, hi = 5000, md;
          for (k = 0; k < 12; k++) { md = (lo + hi) / 2; if (hyp(pos2.long + md, pos2.cote) + md < long) lo = md; else hi = md; }
          ap = lo;
        }
        if (!P.tropLong && (pisteA.aligne && (!a.panne || -pos2.long < ap * 1.15 || abs(pos2.cote) < 120) || -pos2.long < ap * 1.1 && -pos2.long > 0 && abs(pos2.cote) < 500)) viser('piste', s.x + s.ux * s.vise, s.y, s.z + s.uz * s.vise, 'Piste ' + s.nom, s.largeur, s.cap);
        else viser('entree', s.x - s.ux * ap, s.y + (ap + s.vise) * tp, s.z - s.uz * ap, 'Entrée d’approche', 300, s.cap);
      }
      else if (U) U.viser(e, g);
      if (g.on) g.dist = sqrt((g.x - a.x) * (g.x - a.x) + (g.y - a.y) * (g.y - a.y) + (g.z - a.z) * (g.z - a.z));
    }

    /* ---------- atterrissages ---------- */
    function sensPose(id2, x, z) {
      var q = pisteDe(id2); if (!q) return null;
      var s = sensConnus(q)[0]; if (abs(ecart(s.cap - P.a.route)) > 90) s = sensConnus(q)[1];
      surAxe(s, x, 0, z, pos);
      return { s: s, axe: abs(pos.cote), zone: pos.long };
    }
    function surTouche(ev) {
      var a = P.a, S = P.stat, e = P.etape, k, p = ev.piste ? sensPose(ev.piste, a.x, a.z) : null, sur = p ? ev.piste : null;          /* une bande que personne ne connaît compte comme de l’herbe */
      P.contact = { vz: ev.vz, x: a.x, z: a.z, t: P.temps, piste: sur };
      if (PA && PA.etat.engage && !mission.pilote && !mission.libre) { S.auto = true; }
      if (ev.eau) { dit('amerri', { vz: ev.vz }); return; }
      dit('touche', { vz: ev.vz, piste: sur, axe: p ? p.axe : null, zone: p ? p.zone : null });
      if (e && e.type === 'arreter' && S.touche !== null) { S.rebonds++; S.touche = max(S.touche, ev.vz); }
      /* posé avant d’avoir fini les anneaux : la mission ne s’en offusque pas */
      if (e && e.type === 'anneaux' && ev.piste) {
        for (k = P.i + 1; k < P.etapes.length && P.etapes[k].type === 'anneaux'; k++) {}
        if (P.etapes[k] && P.etapes[k].type === 'atterrir' && P.etapes[k].d.pistes.indexOf(ev.piste) !== -1) { while (P.i < k) { P.etapes[P.i].fini = true; P.i++; } var ct = P.contact; debutEtape(); P.contact = ct; }
      }
    }
    function qualite(vz, axe) { return vz < 0.8 ? 'Un baiser' : vz < 1.5 ? 'Superbe atterrissage' : vz < 2.3 ? 'Bel atterrissage' : vz < 3.2 ? 'Un peu ferme' : vz < 4.5 ? 'Aïe, les amortisseurs' : 'Très dur, l’avion est à inspecter'; }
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
          if (U && U.jusqua(e)) { etapeFinie(); break; }
          if (a.auSol && a.piste && d.pistes.indexOf(a.piste) !== -1 && P.contact) {
            var p = sensPose(a.piste, P.contact.x, P.contact.z);
            S.touche = P.contact.vz; S.axe = p.axe; S.zone = max(0, p.zone);
            S.bonus = Math.round(600 * borne(1 - (S.touche - 0.6) / 3, 0, 1) + 450 * borne(1 - (p.axe - 1) / 16, 0, 1) + 450 * borne(1 - max(0, p.zone - p.s.vise) / 900, 0, 1)); point(S.bonus);
            dit('pose-piste', { vz: S.touche, axe: S.axe, zone: S.zone, txt: qualite(S.touche, S.axe), points: S.bonus });
            etapeFinie();
          }
          break;
        case 'arreter':
          if (a.auSol && a.vsol < 0.7) { e.n += dt; if (e.n > 0.5) etapeFinie(); } else e.n = 0;
          if (d.sol) { if (!a.auSol && a.hauteur > 4) perdre('Il fallait rester au sol'); break; }
          if (!a.auSol && a.hauteur > 18) { k = P.i; while (k > 0 && P.etapes[k].type !== 'atterrir') k--; P.score -= S.bonus; S.bonus = 0; S.touche = null; P.etapes[k].fini = false; P.i = k; dit('remise'); debutEtape(); }
          break;
        default: if (U && U.etape(e, dt)) etapeFinie();
      }
      immobile(dt);
    }
    /* arrêté au mauvais endroit : le conseil le dit tout de suite, et la mission s’arrête là au bout de quelques secondes, au lieu de laisser
       attendre dans un champ. Qui remet les gaz a le temps de repartir ; sans moteur, inutile d’attendre */
    var gratteSol = 0, EN_VOL = { atterrir: 1, anneaux: 1, pylones: 1, larguer: 1, radeaux: 1, ecoper: 1, feux: 1, figure: 1, altitude: 1, cap: 1 };
    /* un avion de ligne arrêté dans l’herbe n’en repart pas : à pleins gaz, la place lui manquait, et il finissait dans la mer */
    function enlise() { return !!F.crans && !P.a.piste; }
    /* arrêté au mauvais endroit sans pouvoir repartir : moteur coupé, avion de ligne dans l’herbe, ou panne qui voulait qu’on se pose là */
    function sansRetour() { return !!(P.a.panne || mission.pannes || enlise()); }
    function immobile(dt) {
      var a = P.a, e = P.etape;
      if (P.phase !== 'vol' || !e || e.fini || !EN_VOL[e.type] || !a.auSol || a.vsol > 1 || P.enVol === 0 || mission.demo) { gratteSol = 0; return; }
      gratteSol += dt;
      if (gratteSol > (sansRetour() ? 3 : c.gaz > 0.5 ? 14 : 5.5)) perdre(a.piste ? 'Posé en douceur, mais sur une autre piste' : 'Posé en douceur, mais à côté de la piste');
    }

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
      /* secondes d’avance : en « réaliste », un avion lourd en met deux à cabrer, et la main de la Cigale s’est adoucie elle aussi. Prévenus six secondes plus tôt, ils finissaient dans la
         montagne. Le Mistral y reste : il vole exprès entre les pylônes et au fond des vallées, et neuf secondes y sonneraient pour rien */
      var a = P.a, t, y, s = pisteA.s, loin = P.assiste ? 6 : F.crans ? 12 : id === 'mistral' ? 6 : 9;
      if (a.auSol || a.flotte || a.hauteur < 1.5) return false;
      if (P.piste && pisteA.finale && c.train && !(EU && pisteA.d > pisteA.s.portee)) return false;
      for (t = 1.5; t <= loin; t += 1.5) {
        y = a.y + a.vz * t; var h = M.hauteur(a.x + a.v.x * t, a.z + a.v.z * t);
        if (y < h + (h > 5 ? 8 : 0) && (h > a.y - a.hauteur + 12 || (a.vz < -7 && t < loin * 0.67))) return true;
      }
      return false;
    }
    function majAlarme() {
      var a = P.a, al = null;
      if (P.phase !== 'vol') { P.alarme = null; return; }
      /* en assisté l’avion se protège seul : on n’alarme que s’il vole vraiment trop lentement, pas dans une boucle serrée */
      if (!a.auSol && !a.flotte && !(P.piste && pisteA.finale && a.hauteur < 4) && (P.assiste ? a.decrochage > 0.4 && a.vi < VT.vs1 * 1.3 || a.avertisseur && a.vi < VT.vs1 * 1.12 : a.avertisseur || a.decrochage > 0.25 && a.alpha > 0)) al = 'decrochage';
      else if (a.survitesse > 0.05) al = 'survitesse';
      else if (CIS && CIS.alerte && !a.auSol && a.hauteur < 500) al = 'cisaillement';
      else if (terrainDevant()) al = 'terrain';
      else if (fiche.trainRentrant && a.train < 0.9 && !c.train && P.piste && pisteA.finale && pisteA.d < F.approche * 0.45 && a.hauteur < 160 && !(a.vz > -0.7) && !(PA && PA.etat.engage && PA.etat.vertical === 'REMISE')) al = 'train';          /* sans descendre, on ne se pose pas : une remise de gaz le rentre exprès */
      else if (P.zone === 'dehors') al = 'zone';
      else if (a.volets > 0.05 && a.vi > VT.vfe * 1.04 && !(P.assiste && c.volets < 0.05)) al = 'volets';          /* le copilote les rentre déjà : rien à dire */
      P.alarme = al;
    }
    /* bien avant l’alarme : ce qui monte devant, de 5 à 17 secondes de vol, passe-t-on par-dessus ? 1 : oui, en tirant ; 2 : non, il faut virer.
       En virage, on regarde là où l’on tourne, pas là où l’on ne va plus */
    var RL = { n: 0, t: 0, txt: '' };
    function reliefDevant(lim) {      /* lim : le feu ou la cible que l’on vise ; on ne regarde que ce qui se dresse avant */
      var a = P.a, v = a.vsol, sol = a.y - a.hauteur, pire = 0, t, h, r, vir;
      if (v < 15 || a.hauteur > 900) return 0;
      vir = G0 * Math.tan(borne(a.roulis, -50, 50) * RAD) / v * 0.5;
      for (t = 5; t <= 17 && v * t < lim; t += 3) {
        r = a.route * RAD + vir * min(t, 8); h = M.hauteur(a.x + sin(r) * v * t, a.z - cos(r) * v * t);
        if (h > sol + 25) pire = max(pire, (h + (lim < 1500 || t < 8 ? 20 : 45) - a.y) / (v * t));
      }
      if (pire < 0.02 || pire < a.vz / v + 0.015) return 0;
      return pire < Math.tan(fiche.assiste.montee * 1.4 * RAD) && !sansMoteur() && !(RL.n === 1 && c.gaz > 0.9 && c.tangage > 0.3 && tC > 2) ? 1 : 2;
    }
    function sansMoteur() { return P.a.panne || P.a.carburant <= 0 || !!SYS && SYS.etat.moteurs.every(function (m) { return !m.marche; }); }
    /* le conseil tient une seconde et demie, et le côté où virer ne change pas en route */
    function direRelief(dt, lim) {
      var n = reliefDevant(lim), a, r, d;
      RL.t -= dt; if (RL.t <= 0) RL.n = 0;
      if (n > RL.n) {
        RL.n = n; a = P.a; r = a.route * RAD; d = a.vsol * 12;
        RL.txt = 'Relief devant' + ESP + ': ' + (n === 1 ? 'pleins gaz, et tirez' : 'virez à ' + (M.hauteur(a.x + sin(r - 0.9) * d, a.z - cos(r - 0.9) * d) < M.hauteur(a.x + sin(r + 0.9) * d, a.z - cos(r + 0.9) * d) ? 'gauche' : 'droite'));
      }
      if (n) RL.t = 3;
      if (RL.n === 0 || RL.t <= 1.5) return false;
      P.colline = 6; return conseil('relief', RL.txt);          /* pendant six secondes encore, on ne dit pas de réduire les gaz que l’on vient de demander */
    }
    var idC = '', tC = 0, enFinale = false, remet = 0, repart = false, refait = false;
    /* en vol libre, le train et les volets que le joueur vient de sortir lui-même restent sortis, comme tout ce qui l’est devant une piste : on ne dit de les rentrer que s’il remet les gaz */
    var aMoi = { train: false, volets: false };
    function laisse(quoi) { var q = pisteA; return !!mission.libre && c.gaz < 0.75 && (aMoi[quoi] || !!P.piste && q.d > 0 && q.aligne && P.ils.montre); }
    function conseil(idn, txt) { if (idC !== idn) { idC = idn; tC = 0; } P.conseil = { id: idn, txt: txt }; return true; }
    /* ce que fait le pilote automatique. En Europe, ce qu’il vient de décider se lit une demi-minute ; ce qui dure reste : il tourne en attendant, il est à sa limite, les gaz sont au joueur */
    var motP = '', tMot = 0, motV = '', tVire = 0;
    function motPilote() {
      var e = PA.etat, t = e.message || 'Pilote automatique engagé';
      if (t !== motP) { motP = t; tMot = 0; }
      return EU && tMot > 30 && !e.limite && !PA.modes.gazManuel && /^(ROUTE|AXE|RALLIEMENT|ROULAGE)$/.test(e.lateral) ? 'Pilote automatique engagé' : t;
    }
    /* un conseil, puis, si rien ne vient, le copilote fait le geste à la place du joueur (assisté seulement) */
    function copilote(delai) { return tC > delai; }
    function cranVers(v) { poseCrans(v); tC = 0; dit('copilote', { txt: v > 0.05 ? 'Le copilote sort les volets' : 'Le copilote rentre les volets' }); dit('volets'); }
    function trainVers(v) { c.train = v; dit('copilote', { txt: v ? 'Le copilote sort le train' : 'Le copilote rentre le train' }); dit('train'); }
    function conseiller(dt) {
      var a = P.a, e = P.etape, ty = e ? e.type : '', g = P.cible, q = pisteA, figes = !!(a.effets && a.effets.volets && a.effets.volets.fige), vref = figes ? max(VT.vref, 1.27 * a.vs) : VT.vref;
      tC += dt; P.conseil = null; P.colline = max(0, P.colline - dt);
      if (P.phase !== 'vol') return;
      /* arrêté au mauvais endroit : les gaz remis, la consigne tient jusqu’à quarante mètres de haut, petits rebonds compris, au lieu de demander les freins dès que l’avion roule, puis de se
         reposer dans l’herbe dès qu’il vole */
      repart = a.auSol && gratteSol > 0.3 || repart && c.gaz > 0.3 && !a.flotte && (a.auSol || a.hauteur < 40);
      /* le pilote automatique tient l’avion : on dit ce qu’il fait, le copilote ne touche à rien. Contre une pente qu’un petit avion monte tout juste, « Relief devant : virez » allait et
         venait toutes les trois secondes : il reste huit secondes de plus */
      if (PA && PA.etat.engage) {
        if (PA.alerte) { motV = PA.alerte; tVire = EU && a.hauteur < 90 && !reliefDevant(1e9) ? 0 : 8; }          /* au ras de la piste, le pilote qui remet les gaz prend pour du relief la hauteur qui lui manque */
        else if (/il monte en tournant$/.test(PA.etat.message)) tVire = 0;          /* il a trouvé seul : plus rien à demander au joueur */
        P.aeroAuto = false; conseil('pilote', tVire > 0 ? motV : motPilote()); return;
      }
      tVire = 0;
      majTropLong(dt);
      if (!P.assiste) { rappels(ty, figes, vref); return; }
      if (CIS && CIS.alerte && !a.auSol && a.hauteur < 350 && CIS.phase === 'dedans' && c.gaz < 0.95 && conseil('cisaille', 'Pleins gaz, le nez en haut' + ESP + '!')) return;
      var suit = P.etapes[P.i + 1], finale = P.piste && q.finale && (ty === 'atterrir' || mission.libre && q.vers === q.s || (ty === 'anneaux' && suit && suit.type === 'atterrir' && q.d > 0)), n = fiche.crans.length;
      /* vol libre, pleins gaz et l’avion monte : on remet les gaz. Plus un mot de l’atterrissage tant qu’il ne redescend pas */
      remet = mission.libre && finale && !a.auSol && (remet > 1 ? a.vz > -1 : c.gaz > 0.9 && a.vz > 1) ? remet + dt : 0; if (remet > 1) finale = false;
      enFinale = !!finale;
      if (!a.auSol && !a.flotte && (!finale || EU && q.d > q.s.portee) && !a.panne && !P.demiTour && ty !== 'anneaux' && ty !== 'pylones' && ty !== 'figure') { if (direRelief(dt, (ty === 'feux' || ty === 'larguer') && g.on ? g.dist * 0.8 : 1e9)) return; } else RL.n = 0;
      if (!P.tropLong) refait = false;
      if (repart && !a.auSol && ty === 'atterrir') { P.tropLong = refait = true; if (a.pente < (idC === 'remise' ? 0 : 2)) conseil('redecolle', 'Tirez doucement pour monter'); else conseil('remise', 'Pleins gaz, on refait un tour'); return; }
      /* avion de ligne : on ne vole lentement qu’avec des volets, le copilote les sort cran par cran. Moteurs morts, ils freinent : c’est la piste visée qui dit quand les sortir ou les rentrer, et sans
         piste, on ne les sort que près de l’eau */
      if (F.crans && !figes && (!a.panne || ty === 'amerrir' || !finale && a.hauteur < 250) && !a.auSol && a.vi < 1.40 * a.vs && cran < fiche.crans.length - 1 && a.vi < VT.vfe * 0.985 && !(P.h - P.tVolets < 5 && P.h >= P.tVolets) && c.gaz < 0.9 && P.enVol > 10) { P.lentC = (P.lentC || 0) + dt; if (P.lentC > 1.2) { P.lentC = 0; cranVers(fiche.crans[cran + 1]); } } else P.lentC = 0;
      /* trop vite en approche, gaz réduits : le copilote sort les aérofreins le temps qu’il faut. Il les rentre dès qu’il n’y a plus de vitesse à perdre, virage compris : l’avion lourd, volets
         rentrés, s’enfonçait alors de six degrés même en tirant, et finissait dans la mer */
      if (F.crans && finale && a.panne && !a.auSol) {
        /* sans moteur, encore trop haut tout sorti, ou trop vite pour sortir les volets : les aérofreins */
        var pq = plane(q), sorti = c.volets > 0.95, ouvre = a.hauteur > 60 && (P.aeroAuto ? pq > (sorti ? 7.2 : 5) && (sorti || a.vi > VT.vfe * 0.93) : pq > (sorti ? 8 : 5.6) && (sorti || a.vi > VT.vfe * 0.985));
        if (P.aeroAuto !== ouvre) { P.aeroAuto = ouvre; if (ouvre) dit('copilote', { txt: 'Le copilote sort les aérofreins' }); dit('aerofreins'); }
      } else if (fiche.moteur.inverseur && P.piste && !a.auSol && !a.panne) { if (!P.aeroAuto && a.vi > max(vref * 1.42, 1.06 * vMini()) && c.gaz < 0.15 && q.d > 0 && q.d < 14000 && a.hauteur > 60 && q.aligne) { P.aeroAuto = true; dit('copilote', { txt: 'Le copilote sort les aérofreins' }); dit('aerofreins'); } else if (P.aeroAuto && (a.vi < max(vref * 1.28, 1.01 * vMini()) || c.gaz > 0.3 || a.hauteur < 25)) { P.aeroAuto = false; dit('aerofreins'); } } else P.aeroAuto = false;
      /* configuration : train et volets */
      if (!a.auSol && !a.flotte && !finale && ty !== 'arreter') {
        if (!figes && c.volets > 0.05 && a.vi > VT.vfe * 1.005) { cranVers(0); P.tVolets = P.h; return; }
        if (fiche.trainRentrant && c.train && a.hauteur > 60 && a.vz > 0.5 && P.enVol > 6 && !laisse('train') && ty !== 'procedure' && ty !== 'tenir' && conseil('rentre-train', 'Rentrez le train')) { if (copilote(5)) trainVers(false); return; }
        if (ty !== 'amerrir' && !figes && c.volets > 0.05 && a.hauteur > 110 && a.vi > VT.vs1 * 1.42 && P.enVol > 12 && !(P.piste && q.d < F.approche * 2 && q.d > 0) && !laisse('volets') && conseil('rentre-volets', 'Rentrez les volets')) { if (copilote(4)) cranVers(0); return; }
      }
      if (P.tropLong && conseil('remise', refait ? 'Pleins gaz, on refait un tour' : 'Trop long' + ESP + ': pleins gaz, on refait un tour')) return;
      if (finale && !a.auSol) {
        if (fiche.trainRentrant && !c.train && (!a.panne || q.d < 22 * a.vsol || q.haut > (F.crans ? 0.098 : 0.13) * (q.d + q.s.vise)) && conseil('sors-train', 'Sortez le train')) { if (copilote(4) || q.d < F.approche * 0.4) trainVers(true); return; }
        if (a.panne) {
          /* sans moteur, les volets servent de frein : juste assez pour finir au seuil, et on les rentre si l’on devient court */
          var pg = Math.atan2(q.haut, max(60, q.d + q.s.vise * 0.8)) * DEG, vp = q.d > 2600 ? 0 : pg > 8.4 ? n - 1 : pg > 7.1 ? min(1, n - 1) : pg < 6.6 && q.d > 250 ? 0 : cran;
          /* l’avion de ligne : train sorti, chaque cran a sa pente, de 4,4 degrés à 7,6. On prend celui qui mène au seuil, un cran à la fois ; trop vite pour eux, ce sont les aérofreins qui travaillent */
          if (F.crans) { pg = plane(q); vp = 4.3 + 3.3 * c.volets; vp = pg > vp + 0.4 && a.vi < VT.vfe * 0.985 ? min(cran + 1, n - 1) : pg < vp - 0.6 && q.d > 250 ? max(cran - 1, 0) : cran; }
          if (!figes && vp > cran && conseil('sors-volets', 'Trop haut' + ESP + ': sortez les volets')) { if (copilote(2.5)) cranVers(fiche.crans[cran + 1]); return; }
          if (!figes && vp < cran && conseil('rentre-volets', 'Trop court' + ESP + ': rentrez les volets')) { if (copilote(1.5)) cranVers(fiche.crans[cran - 1]); return; }
          if (a.hauteur < 14 && q.d < 260) conseil('arrondi', 'Laissez-la se poser toute seule'); else if (a.vi < VT.vplane * 0.9) conseil('plane', 'Poussez un peu' + ESP + ': gardez de la vitesse');
          return;
        }
        var vv = fiche.crans[n - 1 > 2 ? n - 2 : n - 1];
        if (n > 1 && !figes && c.volets < vv - 0.05 && a.vi < VT.vfe * 0.95 && !(a.panne && P.ils.pente > -0.4) && conseil('sors-volets', 'Sortez les volets')) { if (copilote(3.5)) cranVers(vv); return; }
        if (a.hauteur < 14 && q.d < 260 && conseil('arrondi', c.gaz > 0.1 ? 'Gaz au ralenti, laissez-la se poser' : 'Laissez-la se poser toute seule')) return;
        if (a.vi > vref * 1.38 && c.gaz > 0.12 && P.filet < 0.02 && conseil('reduis', 'Réduisez les gaz')) return;
        if (P.ils.pente < -0.75 && conseil('haut', 'Un peu haut' + ESP + ': poussez doucement')) return;
        if (P.ils.pente > 0.8 && conseil('bas', 'Un peu bas' + ESP + ': ' + (a.vi < vref * 1.12 ? 'remettez un peu de gaz' : 'tirez doucement'))) return;
        if (abs(q.cote) > 25 + max(0, q.d) * 0.035 && conseil('axe', q.cote > 0 ? 'La piste est à gauche' : 'La piste est à droite')) return;
        return;
      }
      if (U && e) { var cu = U.conseil(e); if (cu) { conseil('u-' + ty, cu); return; } }
      if (a.auSol) {
        /* moteurs éteints : la mise en route d’abord, une touche à la fois */
        if (P.froid && P.enVol === 0 && SYS && eteint()) { var su = SYS.suivante(); conseil('froid', su ? su.txt : 'Patientez' + ESP + ': le moteur prend ses tours'); return; }
        if (repart && EN_VOL[ty]) { conseil('redecolle', a.vi > VT.vr * 0.92 ? 'Tirez doucement le manche' : (a.piste ? 'Ce n’est pas la bonne piste' : 'Vous n’êtes pas sur la piste') + (sansRetour() ? '' : ESP + ': pleins gaz, on redécolle')); return; }
        if (ty === 'arreter' || (P.enVol > 0 && ty !== 'decoller')) { if (a.vsol > 1) conseil('freine', c.gaz > 0.1 ? 'Gaz au ralenti' : 'Maintenez les freins'); return; }
        if (escale && c.gaz < 0.1) return;                                   /* posé, arrêté : on souffle ; les conseils du départ reviennent avec les gaz */
        if (c.gaz < 0.8) { conseil('gaz', 'Poussez la manette des gaz à fond'); return; }
        if (a.vi > VT.vr * 0.92) conseil('tire', 'Tirez doucement le manche'); else conseil('roule', 'Gardez l’axe, elle prend de la vitesse');
        return;
      }
      if (ty === 'atterrir' && !a.panne && !P.colline && P.filet < 0.02 && P.piste && q.d < F.approche * 2.4 && a.vi > VT.vfe && c.gaz > 0.12 && conseil('ralentis', 'Réduisez les gaz pour l’approche')) return;
      if (ty === 'atterrir' && a.panne) { conseil('plane', a.vi < VT.vplane * 0.93 ? 'Poussez un peu' + ESP + ': gardez de la vitesse' : 'Visez le repère, sans tirer sur le manche'); return; }
      if (ty === 'ecoper' || (ty === 'feux' && a.eau < (a.flotte ? fiche.eauMax * 0.92 : 1500) && largueT <= 0)) {
        if (c.volets < 0.05 && a.hauteur < 90 && a.vi < VT.vfe * 0.97 && M.distRivage(a.x, a.z) < 0) cranVers(fiche.crans[1]);
        if (eauLente() && conseil('gaz-eau', 'Plus de gaz')) { if (copilote(4)) { c.gaz = 0.5; tC = 0; dit('copilote', { txt: 'Le copilote remet des gaz' }); dit('manette', { gaz: 0.5 }); } return; }
        if (a.flotte) conseil('ecope', a.eau > 100 ? 'Gardez le contact, les soutes se remplissent' : 'Restez posé sur l’eau, l’écope descend');
        else if (a.hauteur < 90 && M.distRivage(a.x + a.v.x * 6, a.z + a.v.z * 6) < -150) conseil('ecope0', a.vi > VT.ecope[1] * 1.12 && c.gaz > 0.15 ? 'Réduisez les gaz, puis effleurez l’eau' : 'Poussez très doucement jusqu’à toucher l’eau');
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
        if (g.dist > 300 && ve < 100 && 2 * ry * sin(ve * RAD) > g.dist * 1.02 + g.rayon && c.gaz > 0.25 && !(F.crans && a.vi < 1.55 * a.vs / Math.sqrt(max(0.5, Math.cos(a.roulis * RAD)))) && conseil('vire', 'Virage serré' + ESP + ': réduisez les gaz')) return;
        if (F.crans && g.dist > 900 && c.gaz > 0.12 && a.vi > 1.15 * VT.vfe && P.etape.d.liste[P.etape.i + 1] && P.etape.i > P.etape.d.liste.length - 6 && suit && suit.type === 'atterrir' && conseil('ralentis', 'Réduisez les gaz pour l’approche')) return;
      }
      if (ty === 'pylones' && a.hauteur > 42) { conseil('ras', 'Descendez doucement vers l’eau'); return; }
      if (ty === 'altitude') { conseil('monte', a.pente < 2 ? 'Tirez doucement pour monter' : 'Très bien, ça monte'); return; }
      if (ty === 'cap') { conseil('cap', abs(ecart(a.route - e.d.cap)) < e.d.tol ? 'Tenez, encore un instant' : ecart(e.d.cap - a.route) > 0 ? 'Virez à droite' : 'Virez à gauche'); }
    }

    /* en réaliste, personne ne pilote à votre place : juste les rappels qu’un collègue ferait d’un mot. En vol libre aussi, quand on vient vers une piste */
    var redit = '';          /* le rappel de l’image d’avant : il a un cran de marge pour partir, sinon il clignote avec les rafales */
    function rappels(ty, figes, vref) {
      var a = P.a, q = pisteA, n = fiche.crans.length, bas = fiche.assiste.arrondi * 3;          /* bas : la hauteur où l’on commence à arrondir */
      if (a.flotte) { if (eauLente()) conseil('gaz-eau', 'Plus de gaz'); return; }
      var av = redit; redit = '';
      if (a.auSol || a.panne || /^(decrochage|cisaillement)$/.test(P.alarme) || !P.piste || !q.finale || !(ty === 'atterrir' || mission.libre && q.vers === q.s && a.vz < (av ? 1.5 : 0.5) && c.gaz < 0.9) || q.d > F.approche * 0.8) return;
      if (fiche.trainRentrant && !c.train) conseil('sors-train', 'Le train');
      else if (a.hauteur > bas * 1.6 && n > 1 && !figes && c.volets < fiche.crans[n - 1 > 2 ? n - 2 : n - 1] - 0.05 && a.vi < VT.vfe * (av === 'sors-volets' ? 1.04 : 1)) conseil('sors-volets', 'Les volets');
      else if (q.d > q.s.vise) { if (a.hauteur > bas && a.vi > vref * (av === 'reduis' ? 1.15 : 1.22) && a.hauteur < 250 && c.gaz > 0.12) conseil('reduis', 'Trop vite' + ESP + ': réduisez les gaz'); }
      else if (a.hauteur < bas * 1.6 && c.gaz > 0.25 && c.gaz < 0.9) conseil('coupe', 'Gaz au ralenti');
      else if (a.hauteur < bas && a.vz < -1) conseil('arrondi', 'Relevez doucement le nez');
      redit = P.conseil ? P.conseil.id : '';
    }
    /* posé sur l’eau pour la remplir, mais trop lent pour que l’écope débite (elle ne prend rien sous VT.ecope[0]) */
    function eauLente() {
      var a = P.a, ty = P.etape ? P.etape.type : '';
      return a.flotte && (ty === 'ecoper' || ty === 'feux') && (a.vsol < VT.ecope[0] * 1.1 || c.gaz <= 0.12 && a.vsol < VT.ecope[1]) && a.eau < fiche.eauMax * 0.92;
    }
    function eteint() { for (var k = 0, l = SYS.etat.moteurs; k < l.length; k++) if (!l[k].marche) return true; return false; }
    P.moteursEteints = function () { return !!SYS && eteint(); };

    /* moteurs morts : la pente, en degrés, qui mène l’avion au seuil, écart de côté compris */
    function plane(q) { return Math.atan2(q.haut, max(60, hyp(q.d + q.s.vise * 0.8, q.cote))) * DEG; }
    /* la plus petite vitesse que l’aide laisse prendre, virage compris (loiAssistee, avion-vol.js) */
    function vMini() { var a = P.a, w = a.vs / sqrt(max(0.5, Math.cos(a.roulis * RAD))); return max(1.16 * w, min(1.3 * w, 0.965 * VT.vfe)); }
    /* le filet : gaz coupés trop tôt et trop bas en finale, le copilote remet ce qu’il faut pour atteindre la piste */
    function majFilet(dt) {
      var a = P.a, q = pisteA, g = P.cible, v = 0;
      if (P.assiste && P.phase === 'vol' && P.piste && q.finale && !a.auSol && !a.flotte && !a.panne && q.d > 90 && (P.etape && P.etape.type === 'atterrir' || mission.libre && c.train && c.volets > 0.2)) {
        var plan = (q.d + q.s.vise) * Math.tan(q.plan * RAD);
        var vr = a.effets && a.effets.volets.fige ? max(VT.vref, 1.35 * a.vs) : VT.vref;
        v = 0.75 * borne((plan * 0.72 - q.haut) / (plan * 0.3), 0, 1) * lisse(1.45, 1.2, a.vi / vr);
        v = max(v, 0.6 * borne((vr * 0.97 - a.vi) / (vr * 0.08), 0, 1) * lisse(0.95, 0.7, q.haut / plan));
      }
      /* avion de ligne, gaz réduits pour un virage ou pour l’approche, puis oubliés : la vitesse tombe au plus bas, l’aide baisse le nez pour la garder, et l’avion s’enfonce même si l’on tire. Tant qu’il
         n’est pas au-dessus de son chemin, le copilote tient juste assez de gaz pour garder la hauteur. En finale, le filet du dessus suffit : deux fois des gaz, et un nez tenu trop haut faisait des dents de scie */
      if (F.crans && P.assiste && P.phase === 'vol' && !(P.piste && q.finale && q.d > 0) && !a.auSol && !a.flotte && !a.panne && P.enVol > 10 && P.etape && /^(atterrir|anneaux)$/.test(P.etape.type) && c.gaz < 0.4 && a.hauteur > (P.tropLong ? 6 : 15)
        && (P.piste && q.aligne && q.d > 0 ? P.ils.pente > 0.1 : g.on && a.y < g.y + 20)) v = max(v, 0.6 * borne((vMini() * 1.03 - a.vi) / (vMini() * 0.06), 0, 1));
      P.filet += (v - P.filet) * min(1, dt * 1.6);
    }
    P.filet = 0;

    /* ---------- la sortie de zone ---------- */
    /*
     * Le demi-tour du copilote, volé d’avance comme l’avion assisté le volera, avec le vent : l’avion continue d’abord comme il est pendant « avant » secondes, puis tout
     * droit pendant « att » secondes, puis il vire par la gauche (k = −1) ou par la droite (1), à « incl » de l’inclinaison permise, vers le milieu de la région, à « vers »
     * degrés près, et file 25 secondes de plus une fois rentré. monte : gaz à fond et en montée ; sinon il tient sa hauteur. fin : on s’arrête là (s).
     * Rend ce qu’il reste au plus bas sous lui et sur ses côtés ; DT.duree : quand il est rentré.
     */
    var DT = { t: 0, neuf: true, k: 1, vers: 0, att: 0, incl: 0.8, monte: 0, duree: 0, rend: 0, pilote: false }, KF = V.preparer(id), tVeille = 0;
    function moteursVifs() { var l = SYS && SYS.etat.moteurs, k, n = 0; if (P.a.panne || P.a.carburant <= 0) return 0; if (!l) return 1; for (k = 0; k < l.length; k++) if (l[k].marche) n++; return n / l.length; }
    function volerTour(k, vers, att, monte, incl, avant, fin) {
      var a = P.a, A = fiche.assiste, Q = fiche.trainee, w = ventMoyen(a.hauteur), wx = w.x, wz = w.z, rho = V.densite(a.y), rs = sqrt(rho / 1.225), cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2, pds = a.masse * G0;
      var x = a.x, y = a.y, z = a.z, ax = a.v.x - wx, az = a.v.z - wz, v = max(20, sqrt(ax * ax + az * az + a.vz * a.vz)), chi = Math.atan2(ax, -az), ga = a.vz / v, phi = a.roulis * RAD, vs = a.vs / rs, taux = 0.85 * A.tauxRoulis * RAD;
      var cd0 = Q.cx0 + Q.volets * a.volets * sqrt(a.volets) + Q.train * (fiche.trainRentrant ? a.train : 1) + Q.aerofreins * a.aerofreins, vC = max(1.5 * VT.vs1, 0.62 * VT.vne) / rs, vif = A.vif * (2.6 + (A.vifManche || 0) + (A.figure ? 0 : 0.35));
      var nM = monte && PL ? fiche.moteur.x.length * moteursVifs() / pds : 0, v0 = 1.2 * vs, f0 = nM && nM * PL.poussee(fiche, 1, v0, rho), f1 = nM && (nM * PL.poussee(fiche, 1, v0 + 40, rho) - f0) / 40, pousse = a.poussee / pds, elan = fiche.moteur.genre === 'jet' ? 0.28 : 0.8;
      var t = 0, marge = 1e9, dedans = 0, haut = a.y + 700, p, q, cl, n, gp, gT, phT, lim, e, l, h, de, gx, gz, vole, debut;
      while (t < (fin || 170)) {
        p = t < 16 ? 1 : 2; vole = t >= avant; debut = vole && t < avant + 1; e = 0;
        if (vole && t >= avant + att) { e = ecart((Math.atan2(cx - x, z - cz) - Math.atan2(v * sin(chi) + wx, v * cos(chi) - wz)) * DEG + vers) * RAD; if (k * e < 0 && abs(e) > 0.45) e += 2 * PI * k; else k = 0; }
        lim = min(A.inclinaison * RAD, max(Math.acos(1 / max(1.03, v * v / (1.254 * vs * vs))), 0.175)); phT = vole ? borne(e / (35 * RAD), -incl, incl) * lim : phi; l = taux * p * (debut ? 0.5 : 1); phi += borne(phT - phi, -l, l);
        n = 1 / max(0.5, cos(phi)); q = 0.5 * rho * v * v * KF.S / pds; cl = 1 / q;
        if (vole && monte) pousse += (f0 + f1 * (v - v0) - pousse) * min(1, elan * p);
        gp = pousse - q * (cd0 + Q.induite * cl * cl * n * n);
        gT = !vole ? ga : monte && y < haut ? min(A.monte * RAD, gp + (v - vs * (1.25 - 0.13 * a.volets) * sqrt(n)) / (2.2 * G0)) : 0;
        ga += borne(gT - ga, -0.12 * G0 / v * p, max(0.02, min(vif, A.facteur / n - 1)) * 0.8 * G0 / v * p * (debut ? 0.3 : 1));
        if (vole) v += monte && y < haut ? G0 * (gp - ga) * p : borne(vC - v, -0.5 * p, 0.8 * p);
        chi += p * G0 * Math.tan(phi) / v; x += p * (v * sin(chi) + wx); z += p * (wz - v * cos(chi)); y += p * v * ga; t += p;
        l = min(220, 40 + 5 * t); gx = l * cos(chi); gz = l * sin(chi); h = max(M.hauteur(x, z), M.hauteur(x + gx, z + gz), M.hauteur(x - gx, z - gz)); marge = min(marge, y - h);
        de = max(L.x0 - x, x - L.x1, L.z0 - z, z - L.z1); if (de < -BORD.rentre && vole && t > avant + att && abs(e) < 1.05) dedans += p;
        if (marge < -150 || dedans > 25) break;
      }
      DT.duree = t; return marge;
    }
    /*
     * Par où faire demi-tour ? Au plus court et sans monter, si rien ne gêne. Sinon, des deux côtés et un peu à côté du milieu de la région, puis plus tard ou moins serré :
     * le chemin qui passe le mieux, et le plus court de ceux qui passent bien. On n’en change en route que pour nettement mieux. Rend la marge du chemin choisi.
     */
    function choisirTour(err, avant) {
      var k1 = DT.neuf ? 0 : DT.k, k0 = k1 && (err * k1 > 0 || abs(err) > 90) ? k1 : err < 0 ? -1 : 1, v1 = DT.vers, marge = volerTour(k0, 0, 0, 0, 0.8, avant), t0 = DT.duree, note = -1e9, i, m;
      if (!k1 && abs(err) > 90 && (m = volerTour(-k0, 0, 0, 0, 0.8, avant)) > 100 && DT.duree < t0 - 3) { k0 = -k0; marge = m; t0 = DT.duree; }          /* le plus court en degrés n’est pas toujours le plus vite rentré : en biais, on vire du côté du bord */
      function essaie(k, vers, att, incl) {
        var m = volerTour(k, vers, att, 0, incl, avant), g = m < 220 ? max(m, volerTour(k, vers, att, 1, incl, avant)) : m, w = min(g, 100) - max(0, DT.duree - t0) - abs(vers) / 10 + (k === k1 ? 15 : 0) + (k1 && vers === v1 ? 5 : 0);
        if (w > note) { note = w; marge = g; DT.k = k; DT.vers = vers; DT.att = att; DT.incl = incl; DT.monte = borne((220 - m) / 150, 0, 1); }
      }
      if (marge > 100) { DT.k = k0; DT.vers = DT.att = 0; DT.monte = borne((220 - marge) / 150, 0, 1); DT.incl = 0.8; return marge; }
      for (i = 0; i < 10; i++) essaie(i & 1 ? -k0 : k0, [0, 30, -30, 60, -60][i >> 1], 0, 0.8);
      if (marge < 80) for (v1 = DT.vers, i = 0; i < 6; i++) essaie(i & 1 ? -k0 : k0, v1, i < 2 ? 0 : i < 4 ? 5 : 10, i < 2 ? 0.5 : 0.8);
      return marge;
    }
    /*
     * Le copilote laisse cinq secondes ou 700 m au joueur. Mais quand le relief de dehors ne lui laisserait alors plus la place de passer, il prend la main au
     * dernier moment où il passe encore, quitte à le faire un peu avant le bord. Dedans, et s’il est déjà trop tard, il laisse la main : le joueur fait aussi bien.
     */
    function tropTard(dt, de, err) {
      var a = P.a, v = max(L.x0 - a.x - a.v.x, a.x + a.v.x - L.x1, L.z0 - a.z - a.v.z, a.z + a.v.z - L.z1) - de, seuil = min(100, 0.5 * a.hauteur), t, attendre;
      if (a.auSol || a.flotte || PA && PA.etat.engage || v < 5 || de < -min(10 * v, 1500) || (tVeille -= dt) > 0) return false;
      tVeille = 0.25; DT.neuf = true; t = de > 0 ? max(0, min(5 - sortie, (BORD.hors - de) / v)) : -de / v + min(5, BORD.hors / v);
      attendre = choisirTour(err, t); if (attendre > seuil || choisirTour(err, min(t, 1.5)) > seuil) return false;
      t = choisirTour(err, 0); return t > attendre + 5 + 0.3 * max(0, attendre) && (de > 0 || t > 25);
    }
    function majZone(dt) {
      var a = P.a, de = max(L.x0 - a.x, a.x - L.x1, L.z0 - a.z, a.z - L.z1), cx = (L.x0 + L.x1) / 2, cz = (L.z0 + L.z1) / 2, err = ecart(capVers(cx - a.x, cz - a.z) - a.route);
      var dehors = de > 0, bord = de > -BORD.pres && abs(err) > 80, z = dehors ? 'dehors' : bord ? 'bord' : null;
      /* la suite de la carte est prête (P.suite, posé par l’image : l’Europe) : au bord, ni alarme ni demi-tour ; le jeu demande une fois si l’on continue */
      if (P.suite && !P.demiTour) {
        P.zone = null; sortie = 0;
        if (dehors && !P.frontiere) { P.frontiere = true; P.retour = photoRetour(); dit('frontiere'); } else if (!dehors) P.frontiere = false;
        return;
      }
      if (z !== P.zone) { P.zone = z; if (z) dit('zone', { ou: z }); }
      sortie = dehors ? sortie + dt : max(0, sortie - dt);
      if (P.assiste && !P.demiTour && (dehors && (sortie > 5 || de > BORD.hors) || tropTard(dt, de, err))) { P.demiTour = true; DT.t = DT.rend = 0; DT.neuf = true; DT.pilote = false; dit('demi-tour'); }
      if (P.demiTour) {
        /* il rend la main quand rien ne barre la route pendant 25 secondes, même si le joueur ne touche à rien ; s’il faut attendre, il en demande de moins en moins */
        if (de < -BORD.rentre && abs(err) < 75) { DT.rend += dt; if (volerTour(1, 0, 999, 0, 0, 0, max(10, 25 - DT.rend / 2)) > max(50, 80 - DT.rend)) { P.demiTour = false; if (DT.pilote && PA.engager(true, a) && PA.modes.cap !== null) PA.mode({ cap: a.route }); dit('demi-tour-fini'); return; } }
        /* pilote automatique engagé : c’est à lui qu’on demande le demi-tour, sinon ils tirent chacun de leur côté et il rend la main.
           En approche ou sur un itinéraire, il revient de lui-même : lui imposer un cap l’empêcherait de se poser. */
        if (PA && PA.etat.engage && PA.alerte) { PA.engager(false, a, 'Relief\u00a0: le copilote prend la main'); DT.pilote = true; DT.t = 0; DT.neuf = true; }          /* plus haut que ce qu’il sait monter : le copilote reprend le manche, et le lui rendra */
        if (PA && PA.etat.engage) { var cc = cap360(capVers(cx - a.x, cz - a.z)), mo = PA.modes; if (mo.cap === null ? !mo.approche && !mo.route : abs(ecart(cc - mo.cap)) > 20) PA.mode({ cap: cc }); return; }
        if ((DT.t -= dt) <= 0) { DT.t = 0.5; choisirTour(err, 0); DT.neuf = false; } else DT.att -= dt;
        /* à vitesse de virage, gaz réglés : plus un avion va vite, plus il s’éloigne en tournant */
        err = ecart(err + DT.vers); if (err * DT.k < 0 && abs(err) > 25) err += 360 * DT.k;
        c.roulis = DT.att > 0 ? 0 : borne(err / 35, -DT.incl, DT.incl); c.tangage = DT.monte; c.gaz = DT.monte > 0.5 ? 1 : borne(0.6 + 0.04 * (max(1.5 * VT.vs1, 0.62 * VT.vne) - a.vi), 0.1, 1);
        c.presse = DT.monte > 0.9; c.direct = true; c.figures = false;          /* le braquage est celui que volerTour a prévu, pas la main d’un joueur ; un avion de voltige à qui l’on demande toute la montée ferait une boucle */
      } else if (!P.assiste && de > BORD.perdu) { P.retour = mission.libre ? photoRetour() : null; perdre(EU ? 'Vous avez quitté l’Europe' : 'Vous avez quitté la région'); }
    }

    /* ---------- les commandes du joueur ---------- */
    function commander(k, dt) {
      var a = P.a, j, C = fiche.crans, id2, auto;
      c.tangage = nb(k.tangage, 0); c.roulis = nb(k.roulis, 0); c.lacet = nb(k.lacet, 0); c.gaz = nb(k.gaz, c.gaz); c.freins = nb(k.freins, 0); c.pieds = true; c.direct = false;      /* le pilote automatique, une fois engagé, a ses propres pieds, et la gouverne en direct */
      /* ce que veut le joueur, avant que le copilote ou le pilote automatique ne s’en mêlent. gazTenus : la manette suit toute seule, il n’y touche pas */
      if (PA && P.phase === 'vol') { PA.joueur(c.tangage, c.roulis, c.lacet, k.gazTenus ? null : c.gaz, nb(k.reel, dt)); tMot += nb(k.reel, dt); tVire -= nb(k.reel, dt); }          /* k.reel : le temps du joueur, quand celui du vol est accéléré */
      auto = !!(PA && PA.etat.engage);
      var A = k.actions || [];
      for (j = 0; j < A.length; j++) {
        id2 = A[j];
        if (id2 === 'action') P.largue();
        else if (id2 === 'train') {
          if (!fiche.trainRentrant) dit('refus', { id: id2, txt: 'Le train de cet avion est fixe' });
          else if (a.auSol && c.train) dit('refus', { id: id2, txt: 'Au sol, le train reste sorti' });
          else if (!P.auPilote(id2)) { c.train = !c.train; aMoi.train = c.train && !a.auSol; dit('train'); }
        } else if (id2 === 'volets+' || id2 === 'volets-') {
          var n = borne(cran + (id2 === 'volets+' ? 1 : -1), 0, C.length - 1);
          if (C.length < 2) dit('refus', { id: id2, txt: 'Cet avion n’a pas de volets' });
          else if (P.auPilote(id2)) continue;
          else if (n === cran) dit('refus', { id: id2, txt: n ? 'Volets sortis à fond' : 'Volets déjà rentrés' });
          else if (n > cran && P.tropVite()) dit('refus', { id: id2, txt: 'Trop vite pour les volets' + ESP + ': ralentissez' });
          else { aMoi.volets = n > 0 && !a.auSol && (n > cran || aMoi.volets); cran = n; c.volets = C[n]; dit('volets'); }
        } else if (id2 === 'aerofreins') { if (!P.auPilote(id2)) P.poseAerofreins(P.aeroMain || P.aeroAuto ? 0 : 1); }
        else if (id2 === 'pilote') {
          if (P.vol && PA && !PA.etat.engage && PA.modes.route) donnerRoute();          /* on a pu s’en écarter à la main : il la reprend d’ici */
          if (!PA) dit('refus', { txt: 'Pas de pilote automatique ici' }); else if (!PA.engager(!PA.etat.engage, a)) dit('refus', { txt: PA.refus }); auto = !!(PA && PA.etat.engage);
        }
        else if (id2 === 'inverseurs') { if (!a.auSol) dit('refus', { id: id2, txt: 'Inverseurs' + ESP + ': au sol seulement' }); else if (P.assiste && !c.inverseurs && c.gaz > 0.2) dit('refus', { id: id2, txt: 'Inverseurs' + ESP + ': gaz au ralenti d’abord' }); else { P.inverseChoix = true; c.inverseurs = !c.inverseurs; dit('inverseurs'); } }
      }
      P.cran = cran; P.nCrans = C.length - 1;
      /* au parking : freins serrés tant que la manette est au ralenti, lâchés dès qu’on la pousse */
      if (a.auSol && P.enVol === 0 && c.gaz < 0.04 && a.vsol < 1.5) c.freins = 1;
      if (P.assiste && !auto) {
        if (a.auSol && P.enVol > 0 && c.gaz < 0.05) { c.freins = max(c.freins, 0.35); if (fiche.moteur.inverseur && !P.inverseChoix) c.inverseurs = a.vsol > 28; } else if (a.auSol && c.gaz > 0.2 && !P.inverseMain) c.inverseurs = false;
      }
      if (!a.auSol) c.inverseurs = P.inverseMain = P.inverseChoix = false; else if (P.inverseMain) c.inverseurs = true;       /* inverseChoix : le joueur y a touché, le copilote n’y revient plus */
      if (auto) P.filet = 0; else { majFilet(dt); if (P.filet > 0.02) c.gaz = max(c.gaz, P.filet); }
      if (a.auSol && c.gaz > 0.2) P.aeroMain = P.aeroAuto = false;
      c.aerofreins = P.aeroAuto ? 1 : borne(+P.aeroMain || 0, 0, 1);
      var e = P.etape;
      c.ecope = id === 'pelican' && (e && (e.type === 'ecoper' || e.type === 'feux') || mission.libre && a.hauteur < 120 && (EU ? M.sol(a.x, a.z).type === 'mer' : M.distRivage(a.x, a.z) < 0)) && a.eau < fiche.eauMax * 0.995 && (P.assiste ? c.tangage < 0.35 : true) && c.gaz > 0.12 ? true : id === 'pelican' ? false : null;
      if (P.ecopeMain !== null) c.ecope = P.ecopeMain && a.eau < fiche.eauMax * 0.995;     /* le levier jaune du poste : la main passe avant l’automatisme, jusqu’à l’étape suivante */
      if (P.parc) { if (!a.auSol || c.gaz > 0.3) P.parc = false; else c.freins = 1; }
      /* au ras de l’eau, le copilote tient la vitesse d’écopage à la manette ; soutes pleines, il remet tout pour déjauger */
      P.gazAuto = false;
      if (P.assiste && c.ecope && c.gaz > 0.1) {
        if (a.flotte) { c.gaz = borne(0.62 + (VT.ecope[0] * 1.24 - a.vi) * 0.06, 0.05, 1); P.gazAuto = true; } else if (a.hauteur < 40 && a.vi > VT.ecope[1] * 0.9 && c.tangage < 0.2 && a.vz < 1) { c.gaz = min(c.gaz, 0.12); P.gazAuto = true; }
      } else if (P.assiste && id === 'pelican' && a.flotte && a.eau > 1500 && c.gaz > 0.1) { c.gaz = 1; P.gazAuto = true; }
      c.figure = P.assiste && e && e.type === 'figure' && e.d.nom !== 'tonneau' && e.d.nom !== 'boucle' ? e.d.nom : null;
      c.presse = P.alarme === 'terrain';      /* « Terrain ! » : celui qui tire franchement est obéi tout de suite */
      c.figures = mission.libre ? a.hauteur > 120 : !!e && (e.type === 'figure' || e.type === 'dos');
      if (a.auSol && mission.etapes && e && e.d.sol && c.gaz < 0.05) c.freins = max(c.freins, 0.35);
      if (PA) piloter(dt, auto);
    }
    /* le pilote automatique passe en dernier : il écrit par-dessus ; débrayé, il rend la main en une seconde. Puis on range les leviers où il les a mis */
    function piloter(dt, auto) {
      var a = P.a, C = fiche.crans, tr = c.train, j, ev;
      if (P.phase === 'vol') PA.pas(a, milieu, dt, c);
      P.gazPilote = auto && PA.etat.engage && !(PA.modes && PA.modes.gazManuel);
      if (auto) {
        for (j = 0; j < C.length; j++) if (abs(C[j] - c.volets) < abs(C[cran] - c.volets)) { cran = cranVoulu = j; dit('volets'); }
        if (c.train !== tr) dit('train');
        P.cran = cran; P.aeroMain = c.aerofreins; P.aeroAuto = false;
      }
      while (PA.evenements.length) { ev = PA.evenements.shift(); if (P.evenements.length < 60) P.evenements.push({ t: 'pilote', quoi: ev.t, d: ev }); if (ev.t === 'nouvelle-approche') autreBout(ev.piste); if (ev.t === 'debraye') { demoOn = false; } if (ev.t === 'arret' && demoOn) { demoOn = false; dit('demo-finie'); } }
    }
    /* ce que les leviers de la console et les ordres des procédures demandent au vol ; vrai si l’avion a obéi */
    /* en assisté, trop vite pour des volets, le copilote les rentrerait aussitôt (conseiller) : on le dit d’avance, au lieu de les sortir pour rien */
    P.tropVite = function () { var a = P.a, e = P.etape; return P.assiste && P.phase === 'vol' && !a.auSol && !a.flotte && !enFinale && a.vi > VT.vfe * 1.005 && !(e && e.type === 'arreter') && !(PA && PA.etat.engage) && !(a.effets && a.effets.volets && a.effets.volets.fige); };
    /* pilote automatique engagé : train, volets et aérofreins sont à lui, il remettrait aussitôt ce que l’on change. auPilote le dit (id2 : le bouton qui dit non), et rend vrai */
    P.aLui = function () { return !!(PA && PA.etat.engage && PA.etat.config === 'auto'); };
    P.auPilote = function (id2) { if (!P.aLui()) return false; dit('refus', { id: id2, txt: 'Le pilote automatique s’en charge' }); return true; };
    P.poseVolets = function (v, ordre) {
      var n = cran;
      if (fiche.crans.length < 2) { dit('refus', { txt: 'Cet avion n’a pas de volets' }); return false; }
      if (!ordre && v > c.volets + 0.01 && P.tropVite()) { dit('refus', { txt: 'Trop vite pour les volets' + ESP + ': ralentissez' }); return false; }
      poseCrans(v); tC = 0; aMoi.volets = !ordre && cran > 0 && !P.a.auSol && (cran > n || aMoi.volets); if (cran !== n) dit('volets'); return true;
    };
    P.poseTrain = function (v) {
      if (!fiche.trainRentrant) { dit('refus', { txt: 'Le train de cet avion est fixe' }); return false; }
      if (P.a.auSol && !v) { dit('refus', { txt: 'Au sol, le train reste sorti' }); return false; }
      if (c.train !== !!v) { c.train = !!v; aMoi.train = c.train && !P.a.auSol; dit('train'); } return true;
    };
    P.poseAerofreins = function (v) {
      if (!(fiche.trainee.aerofreins > 0)) { dit('refus', { txt: 'Cet avion n’a pas d’aérofreins' }); return false; }
      P.aeroMain = borne(+v || 0, 0, 1); P.aeroAuto = false; dit('aerofreins'); return true;
    };
    P.poseInverseurs = function (v) {
      if (v && !P.a.auSol) { dit('refus', { txt: 'Inverseurs' + ESP + ': au sol seulement' }); return false; }
      P.inverseChoix = true; P.inverseMain = !!v; if (c.inverseurs !== !!v) { c.inverseurs = !!v; dit('inverseurs'); } return true;
    };
    P.poseEcope = function (v) {
      if (id !== 'pelican') return false;
      if (v && P.a.eau >= fiche.eauMax * 0.995) { dit('refus', { txt: 'Les soutes sont déjà pleines' }); return false; }
      P.ecopeMain = !!v; dit('levier', { txt: v ? 'Écope descendue' : 'Écope relevée' }); return true;
    };
    P.poseParc = function (v) {
      if (v && (!P.a.auSol || P.a.vsol > 12)) { dit('refus', { txt: 'Frein de parc' + ESP + ': à l’arrêt seulement' }); return false; }
      if (!v && !P.parc && P.a.auSol && P.enVol === 0 && c.gaz < 0.04 && P.a.vsol < 1.5) { dit('refus', { txt: 'Poussez les gaz\u00a0: le frein de parc se desserre' }); return false; }
      P.parc = !!v; dit('levier', { txt: v ? 'Frein de parc serré' : 'Frein de parc desserré' }); return true;
    };
    /* {t:'ordre'} des systèmes : une procédure demande un geste de pilotage */
    function ordre(cle, v) {
      if (cle === 'train') P.poseTrain(v); else if (cle === 'volets') P.poseVolets(v, true); else if (cle === 'aerofreins') P.poseAerofreins(v);
      else if (cle === 'gaz') { c.gaz = v; dit('manette', { gaz: v }); }
      else if (PA && PA.etat.engage) PA.mode(cle === 'vol.altitude' ? { altitude: v } : { vitesse: v });
      else dit('consigne', { cle: cle, valeur: v });
    }
    function majSystemes(dt) {
      var a = P.a, ev;
      sonderRelief(a); dehors.relief = relief.v; dehors.amerrir = !!P.etape && P.etape.type === 'amerrir';
      dehors.exterieur = 15 - 0.0065 * a.y;
      if (T) { dehors.exterieur = T.temperature(a.y); dehors.givrage = T.givrage(a.x, a.y, a.z); dehors.pluie = T.pluie(a.x, a.z); }
      SYS.pas(a, dehors, dt);
      while (SYS.evenements.length) {
        ev = SYS.evenements.shift();
        if (ev.t === 'ordre') ordre(ev.cle, ev.valeur);
        else if (P.evenements.length < 60) P.evenements.push({ t: 'systeme', quoi: ev.t, d: ev });
      }
      if (SYS.perte && !a.casse) V.casser(a, SYS.perte);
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
    function perdre(cause) { if (P.phase !== 'vol') return; P.phase = 'fini'; P.issue = 'perdu'; P.cause = cause; P.alarme = P.conseil = null; dit('perdu', { cause: cause }); }
    function gagner() {
      P.phase = 'fini'; P.issue = 'gagne';
      if (!mission.objectifs.some(function (q) { return q.test.type === 'score'; })) { point(1000); P.bonusTemps = point(borne((mission.duree * 78 - P.tempsFinal) * 4, 0, 1000)); }
      if (!P.assiste) point(P.score * 0.25);
      dit('gagne');
    }
    var AUTO = { touche: 1, axe: 1, zone: 1, note: 1, axeArret: 1, reste: 1 };
    function moyenne(t) { return t.length ? t.reduce(function (s, v) { return s + v; }, 0) / t.length : null; }
    P.objectif = function (t) {
      var S = P.stat, v, T = t.valeur, fini = P.issue === 'gagne', tps = P.tempsFinal && P.phase === 'fini' ? P.tempsFinal : P.temps, m;
      if (S.auto && AUTO[t.type]) return { ok: false, valeur: 'Pilote automatique' };
      switch (t.type) {
        case 'fini': return { ok: fini, valeur: fini ? 'Oui' : 'Pas encore' };
        case 'temps': return { ok: fini && tps <= T, valeur: duree(Math.floor(tps)) };          /* les secondes entières, comme la montre du bord */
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
      v = U && U.objectif(t); if (v) return v;
      return { ok: false, valeur: '—' };
    };
    P.resultat = function () {
      var r = { issue: P.issue || 'quitte', score: max(0, Math.round(P.score)), temps: P.phase === 'fini' && P.issue === 'gagne' ? P.tempsFinal : P.temps, realiste: !P.assiste, etoiles: [], details: [] };
      (mission.objectifs || []).forEach(function (q) { var v = P.objectif(q.test); r.etoiles.push(v.ok && r.issue === 'gagne'); r.details.push({ txt: q.txt, valeur: v.valeur, ok: v.ok && r.issue === 'gagne' }); });
      if (P.cause && r.issue === 'perdu') r.cause = P.cause;
      r.auto = !!(P.stat && P.stat.auto); r.atterrissage = P.noteAtterrissage();
      return r;
    };

    /* la note de l’instructeur, ligne par ligne ; hors mission, un juge suit aussi le vol libre */
    var JU = UR && !U ? UR.juge(P) : null;
    P.noteAtterrissage = function () { var n; if (P.stat && P.stat.auto) return null; n = U ? U.juge.note(U) : JU ? JU.note(null) : null; return n ? copie(n) : null; };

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
      P.h += dt;
      if (SYS) majSystemes(dt);
      if (U && P.phase === 'vol') U.commander(c, dt);
      V.pas(a, c, milieu, dt);
      if (T) { T.maj(dt, a, P.dansNuage); if ((tCis += dt) > 0.3) { tCis = 0; CIS = P.cisaillement = T.cisaillement(a); } }
      while (a.evenements.length) {
        ev = a.evenements.shift();
        if (ev.t === 'touche') surTouche(ev);
        else if (ev.t === 'decolle') dit('decolle', { vitesse: ev.vitesse, eau: ev.eau });
        else if (ev.t === 'decroche') dit('decroche');
        else if (ev.t === 'ecope') dit('ecope');
        else if (ev.t === 'plein') dit('plein');
        else if (ev.t === 'casse') P.choc = ev.vz > 0 ? { vz: ev.vz, tient: ev.tient } : null;          /* le train a cédé au toucher : à quelle vitesse, et ce qu’il tenait */
        else if (ev.t === 'racle') dit('racle', { ou: ev.ou });
      }
      if (P.phase !== 'accident' && !a.casse && (e = heurte())) V.casser(a, CAUSES[e.type] || 'Vous avez percuté un obstacle');
      P.enVol = a.auSol || a.flotte ? P.enVol : P.enVol + dt;
      if (P.phase === 'accident') return P;
      if (a.casse) {
        if (P.phase === 'fini') return P;
        P.phase = 'accident'; P.cause = a.casse; P.alarme = null; P.conseil = null; dit('accident', { cause: a.casse });
        return P;
      }
      if (!tChrono && (mission.libre || P.etape && P.etape.type !== 'pylones') && (a.vsol > 1.5 || !a.auSol)) tChrono = true;
      if (tChrono && P.phase === 'vol' && !tFin) P.temps += dt;
      if (mission.libre && !mission.demo && P.enVol > 0 && P.phase === 'vol') { if (!a.auSol || a.vsol > 0.7) tArret = 0; else if ((tArret += dt) > 3) poser(); }
      P.stat.distance += a.vsol * dt;
      if (!a.auSol && !a.flotte && P.phase === 'vol' && !tFin) { P.stat.altmax = max(P.stat.altmax, a.hauteur); if (P.enVol > 1) P.stat.altmin = min(P.stat.altmin, a.hauteur); }
      majLargages(dt);
      if (U) U.pas(dt); else if (JU) JU.pas(dt);
      if (P.phase === 'vol') {
        majPiste(); majEtape(dt); majFigures(dt); majCible();
        tRegles += dt; tVisee += dt;
        if (tRegles > 0.16) { choisirPiste(); majPiste(); armer(); majAlarme(); conseiller(tRegles); if (promis && reprenable()) passage(); tRegles = 0; }
        if (mission.libre) jalonFinale();
        if (EU) { jalon(dt); if ((tSuivi += dt) > 0.5) { tSuivi = 0; majSuivi(); } }
        if (tVisee > 0.12) {
          tVisee = 0;
          var ty = typeAction(), v = P.visee; e = P.etape;
          v.on = !a.auSol && !a.flotte && a.hauteur > 25 && ((ty === 'eau' && a.eau > 800 && largueT <= 0) || (ty === 'colis' && (mission.libre || (e && (e.type === 'larguer' || e.type === 'radeaux')))));
          if (v.on) {
            var pr = prevoir(ty), g = P.cible;
            v.x = pr.x; v.y = pr.y; v.z = pr.z; v.t = pr.t; v.type = ty;
            v.bon = P.assiste && g.on && (g.type === 'cible' || g.type === 'feu' || g.type === 'radeau') && hyp(pr.x - g.x, pr.z - g.z) < (g.type === 'feu' ? g.rayon * 0.75 : g.type === 'radeau' ? 45 : g.rayon * 0.6) && !(e && e.d.hmax && a.hauteur > e.d.hmax);
          }
        }
        if (tFin) { tFin += dt; if (tFin > 0.9 && (tFin > 45 || P.colis.every(function (q) { return q.fini; }))) gagner(); }
      }
      return P;
    };
    /* vol libre : posé, arrêté depuis trois secondes. L’escale commence : le prochain décollage aura ses conseils ; au bout du plan, on est arrivé */
    function poser() {
      var d = P.destination && pisteDe(P.destination.piste), q = P.contact && P.contact.piste && pisteDe(P.contact.piste);
      P.enVol = 0; tArret = 0; escale = true; pisteA.vers = null; P.escale = q && q.terrain || '';
      if (!d || !q || (d.terrain || d.aero) !== (q.terrain || q.aero)) return;
      P.vol = P.suivi = P.destination = null; choix = P.ilsChoisi = null; if (PA) PA.mode({ route: null, approche: null }); viserCiel();
      dit('arrive', { terrain: q.terrain });
    }
    /*
     * L’origine du monde a glissé de (dx, dz) (docs/EUROPE.md, § 1) : tout ce que le vol libre tient en coordonnées locales recule d’autant, SUR PLACE, une
     * seule fois (deux points de reprise ont le même départ ; la piste en vue, la piste jugée et souvent celle du départ sont des sens de sensDe).
     * M.pistes a déjà bougé ; P.vol est absolu ; dans P.eaux, x0 et z0 sont des vitesses. Les missions, elles, ne quittent pas leur origine.
     */
    P.deplacer = function (dx, dz) {
      var faits = [], la = {}, k;
      function neuf(o) { if (!o || faits.indexOf(o) >= 0) return false; faits.push(o); return true; }
      function point(o) { if (neuf(o)) { o.x -= dx; o.z -= dz; } }
      function sens(s) { if (neuf(s)) { s.x -= dx; s.z -= dz; s.fx -= dx; s.fz -= dz; } }
      V.deplacer(P.a, dx, dz);
      [P.cible, P.visee, P.contact].concat(P.eaux, P.colis).forEach(point);
      P.passages.concat(P.retour || []).forEach(function (q) { point(q); point(q.op); });
      M.pistes.forEach(function (q) { la[q.id] = 1; }); if (pisteA.s) la[pisteA.s.id] = 1; if (JU && JU.piste) la[JU.piste.id] = 1;
      for (k in sensDe) { if (la[k]) sensDe[k].forEach(sens); else delete sensDe[k]; }          /* sortie des environs : elle sera relue si l’on y revient */
      sens(P.pisteDepart);
      L.x0 -= dx; L.x1 -= dx; L.z0 -= dz; L.z1 -= dz;
      if (PA && PA.deplacer) PA.deplacer(dx, dz);
      if (T) T.deplacer(dx, dz);
      if (JU) JU.deplacer(dx, dz);
    };
    P.fin = perdre;
    P.nomFigure = function (n) { return NOMS_FIG[n]; };
    P.surPasse = function (s) { var q = pisteDe(s.id); return q ? sensConnus(q) : null; };
    /* réglages changés en vol */
    /* « réaliste » : l’aide à l’atterrissage (avion-vol.js, arrondir) */
    P.arrondir = function (oui) { R.arrondi = !!oui; V.arrondi(P.a, oui); };
    /* vol libre : ni les g, ni la vitesse, ni un atterrissage dur ne cassent l’avion. mission.incassable absent (missions, urgences) : la question ne se pose pas */
    P.solide = function (oui) { mission.incassable = !!oui; V.incassable(P.a, oui); };
    P.assister = function (oui) { if (!oui) P.demiTour = false; P.assiste = !!oui; R.assistance = oui ? 'assiste' : 'realiste'; V.assistance(P.a, R.assistance); (P.passages || []).concat(P.retour || []).forEach(function (q) { if (q.op) q.op.assistance = R.assistance; }); };
    P.moteurCoupe = sansMoteur;
    P.recommencer();
    return P;
  }

  var MOD = { partie: creerPartie, sensPiste: sensPiste, FICHES: FICHES, _montre: montre, _duree: duree, _numero: numero, _consolation: consolation, _motsTel: motsTel, _origineDe: origineDe, _capVu: capVu, _finCroisiere: finCroisiere, _berceau: berceau, _geste: gesteDe, _camera: function (T, P, m, v, ecran) { THREE = T; return creerCamera(P, m, v, ecran); } };

  /* ================================================================
   * 3. L’image : ce que la mission ajoute au décor
   *    Tout suit l’état des règles ; refaire() reconstruit l’ensemble (départ, reprise).
   * ================================================================ */
  var THREE = null;

  /* ce que l’avion a sous les roues est meuble : de la poussière, et l’on tremble. En Europe une piste peut être en herbe, et une voie de circulation est dure */
  function meuble(a, m) { return m.europe && a._.revetement ? a._.revetement !== 'dur' : a._.typeSol !== 'piste'; }
  /* le niveau de l’eau en ce point, ou null à terre : la mer, et en Europe les lacs, à leur altitude */
  function niveauEau(m, x, z) { var s; if (!m.europe) return m.distRivage(x, z) < 0 ? 0 : null; s = m.sol(x, z); return s.type === 'mer' ? s.y : null; }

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
        B[n * 4] = -s.uz; B[n * 4 + 1] = s.ux; B[n * 4 + 2] = av < 0 || P.ils.barre && d > s.portee ? 0 : 0.85 * lisse(10, 90, av) * lisse(P.F.approche * 2.4, P.F.approche * 0.5, dist) * (P.assiste ? 1 : 0); B[n * 4 + 3] = 0; n++;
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
      /* écume, fumée des pneus, traces de gomme : le modèle de l’avion s’en charge ; reste la poussière de l’herbe */
      if (a.auSol && a.vsol > 8 && !a.casse && (tPous -= dt) < 0 && meuble(a, m)) { tPous = 0.16; D.poussiere(a.x, a.y - V_REPOS[a.id], a.z, 0.5); }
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
      else if (v.t === 'touche' && a.auSol && (m.europe ? meuble(a, m) : !v.piste)) D.poussiere(a.x, a.y - V_REPOS[a.id], a.z, borne(0.5 + v.vz * 0.35, 0.5, 2.4));
      else if (v.t === 'amerri') D.eclabousse(a.x, a.z, borne(0.8 + v.vz * 0.4, 0.8, 2.4), niveauEau(m, a.x, a.z) || 0);
      else if (v.t === 'accident') {
        q = niveauEau(m, a.x, a.z);
        if (q !== null && a.y - q < 12) { D.eclabousse(a.x, a.z, 3, q); D.eclabousse(a.x + 4, a.z - 3, 2.4, q); } else D.explosion(a.x, a.y, a.z);
      }
    };
    /* pendant le film : ni portes, ni anneaux, ni balises */
    O.visible = function (oui) {
      var k;
      if (!oui) { portes.visible = false; videAnneaux(); vide(balises); retire(repere); repere = null; } else etapeNeuve(P.etape);
      void k;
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
    var C = v.camera, POSTE = C.pilote, LOIN = m.precision(0, false).loin, cam = new THREE.PerspectiveCamera(50, ecran.l / ecran.h, 1, LOIN);
    var K = { cam: cam, loin: LOIN, nom: 'poursuite', regard: { x: 0, y: 0 }, tient: false, pose: 0, intro: 0, orbite: false, plonge: 0, releve: 0, relever: false, couvre: 0, monte: 0, tremble: 0, proche: 1, neuf: true };
    var qa = new THREE.Quaternion(), pa = new THREE.Vector3(), f = new THREE.Vector3(), u = new THREE.Vector3(), r = new THREE.Vector3(), fc = new THREE.Vector3(), uc = new THREE.Vector3(), rc = new THREE.Vector3(), p = new THREE.Vector3(), but = new THREE.Vector3();
    var M4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), qc = new THREE.Quaternion(), qr = new THREE.Quaternion(), HAUT = new THREE.Vector3(0, 1, 0), DROITE = new THREE.Vector3(1, 0, 0), AXE = new THREE.Vector3(0, 0, 1);
    var volt = 0, rec = 1, fov = 50, temps = 0, gL = 1, gj = 0, hL = 0, tete = new THREE.Vector3(), vire = 0, lent = 0, tour = { x: 0, y: 0, z: 0, on: false, t: 0 }, tenu = 0, taille = P.F.longueur, capC = 0, lacet = 0;

    K.choisir = function (nom) {
      if (VUES.indexOf(nom) === -1) return;
      K.nom = nom; K.neuf = true; tour.on = false; K.regard.x = K.regard.y = 0; if (K.rend) K.rend();
      v.vue(nom === 'pilote' ? 'pilote' : 'dehors');
    };
    K.poste = function (p) { POSTE = p; if (K.nom === 'pilote') K.neuf = true; };     /* l’œil du poste réaliste, une fois chargé */
    K.suivante = function () { K.choisir(VUES[(VUES.indexOf(K.nom) + 1) % VUES.length]); return K.nom; };
    K.tourner = function (dx, dy) { K.regard.x = borne(K.regard.x + dx, K.nom === 'pilote' ? -2.4 : -20, K.nom === 'pilote' ? 2.4 : 20); K.regard.y = borne(K.regard.y + dy, -1.0, K.nom === 'pilote' ? 1.0 : 0.6); tenu = 0; };
    K.cadre = function () { cam.aspect = ecran.l / ecran.h; cam.updateProjectionMatrix(); };
    /* l’origine du monde a glissé : la caméra recule avec tout le reste, et le point du sol où elle s’était postée aussi */
    K.deplacer = function (dx, dz) { tour.x -= dx; tour.z -= dz; cam.position.x -= dx; cam.position.z -= dz; cam.updateMatrixWorld(); };

    function ondes(k, t) { return sin(t * (17.3 + k * 3.1) + k) * 0.5 + sin(t * (29.7 + k * 5.3) + k * 2.7) * 0.32 + sin(t * (7.9 + k * 1.7) + k * 5.1) * 0.4; }

    K.maj = function (dt) {
      var a = P.a, S = P.fiche.vitesses, t, k, w, R = C.poursuite, tr;
      temps += dt;
      if (K.nom !== 'poursuite') K.intro = 0;          /* la caméra d’ouverture ne tourne que derrière l’avion : ailleurs, rien ne la finissait, et le tableau, le pilote automatique et les conseils restaient cachés tout le vol */
      qa.set(a.q.x, a.q.y, a.q.z, a.q.w); pa.set(a.x, a.y, a.z);
      f.set(0, 0, -1).applyQuaternion(qa); u.set(0, 1, 0).applyQuaternion(qa); r.set(1, 0, 0).applyQuaternion(qa);
      /* ce qui secoue : rafales, décrochage, vitesse limite, herbe */
      gL += (a.g - gL) * min(1, dt * 2.5); gj += (abs(a.g - gL) - gj) * min(1, dt * 7);
      tr = P.phase === 'accident' ? 0 : min(1, gj * 1.5 + 0.55 * lisse(0.15, 0.8, a.decrochage) + 0.4 * lisse(0.92, 1.05, a.vi / nb(a.vmax, S.vne)) + (a.auSol ? borne(a.vsol / 45, 0, 1) * (meuble(a, m) ? 0.7 : 0.16) : 0.035));
      K.tremble += (tr - K.tremble) * min(1, dt * 8);
      /* le regard revient seul devant, un instant après qu’on a levé le doigt */
      tenu += dt; if (K.tient && (K.pose += dt) > 3 && abs(K.regard.x) < 0.2 && abs(K.regard.y) < 0.2) { tenu = 9; K.tient = false; if (K.rend) K.rend(); }      /* un doigt immobile, à moins de 11° de l’axe : il tient le téléphone, il ne regarde pas */
      if (K.orbite) K.regard.x += dt * 0.16;
      else if (!K.tient && tenu > (K.nom === 'pilote' ? 1.1 : 2.2)) { k = Math.exp(-dt * 3.2); K.regard.x = Math.atan2(sin(K.regard.x), cos(K.regard.x)) * k; K.regard.y *= k; }

      if (K.nom === 'pilote' && !K.orbite) {
        var g0 = POSTE;
        /* la tête : tassée par les g, d’un centimètre par g, ce que cède un corps assis ; davantage, le tableau de bord monte devant l’horizon et le nez paraît plus vif qu’il n’est. Portée vers l’avant au freinage, tournée vers l’intérieur du virage */
        k = min(1, dt * 7);
        tete.y += (borne(-(a.g - 1) * 0.010, -0.06, 0.05) + ondes(1, temps) * 0.006 * K.tremble - tete.y) * k;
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
        fov = 56; K.neuf = false; K.proche = max(0.3, m.precision(a.hauteur, true).proche); objectif(fov); return;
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
      /* de haut en bas, elle suit moitié le nez, moitié la trajectoire ; de côté, le nez seul : elle reste dans l’axe de l’avion, même s’il marche en crabe dans le vent. (2 - w) vaut 1 / w à
         plat, et s’efface sans à-coup quand le nez passe par la verticale, où il n’a plus de côté */
      fc.copy(f);
      if (a.vsol > 15 && !a.casse) {
        k = 0.45 / max(1, sqrt(a.v.x * a.v.x + a.v.y * a.v.y + a.v.z * a.v.z)); w = f.x * f.x + f.z * f.z; w = (2 - w) * (a.v.x * f.x + a.v.z * f.z);
        fc.multiplyScalar(0.55); fc.x += f.x * w * k; fc.y += a.v.y * k; fc.z += f.z * w * k;
      }
      /* en voltige la caméra bascule avec l’avion ; le reste du temps elle garde l’horizon presque droit */
      if (abs(f.y) > 0.72) volt = min(1, volt + dt * 2.6); else if (abs(f.y) < 0.4 && u.y > 0.35) volt = max(0, volt - dt * 0.8);
      if (a.casse || a.auSol) volt = 0;
      w = melange(0.3, 1, volt); fc.y *= melange(0.82, 1, volt);
      if (K.orbite) { w = 0; fc.y = 0; if (fc.lengthSq() < 1e-3) fc.set(u.x, 0, u.z); }   /* tour d’honneur : bien à plat */
      fc.normalize(); k = Math.atan2(fc.x, -fc.z); var tourne = dt > 0 && !K.neuf && !volt && !a.casse ? borne(Math.atan2(sin(k - capC), cos(k - capC)) / dt, -1, 1) : 0; capC = k;
      uc.set(u.x * w, u.y * w + 1 - w, u.z * w); rc.crossVectors(fc, uc); if (rc.lengthSq() < 1e-4) rc.copy(r); rc.normalize(); uc.crossVectors(rc, fc); fc.negate();
      M4.makeBasis(rc, uc, fc); qt.setFromRotationMatrix(M4);
      /* souple, mais pas en retard : dans un virage qui dure, elle finit par tourner aussi vite que le nez, sans quoi elle resterait à côté de l’axe */
      lacet = K.neuf ? 0 : lacet + (tourne - lacet) * min(1, dt * 2.5); qc.premultiply(qr.setFromAxisAngle(HAUT, -lacet * dt));
      if (K.neuf) { qc.copy(qt); rec = 1; } else qc.slerp(qt, 1 - Math.exp(-dt * melange(3.1, 5.2, volt)));
      /* l’avion s’éloigne quand il accélère, se rapproche quand il freine */
      lent += (borne((a.accel.x * f.x + a.accel.y * f.y + a.accel.z * f.z) / 9, -0.6, 1) - lent) * min(1, dt * 1.6);
      if (lent !== lent) lent = 0;
      rec = 1 + 0.10 * lent;
      var ang = -K.regard.x, i = 0, H = R.haut, L = R.recul * rec;
      if (K.intro > 0) { K.intro = max(0, K.intro - dt / 5.2); i = K.intro * K.intro * (3 - 2 * K.intro); ang += i * 2.55; L *= 1 + 0.35 * sin(i * PI); H *= 1 - 0.45 * i; }
      if (K.orbite) { H *= 0.8; L *= 1.02; }
      /* largage en vue : la caméra monte et se penche, on voit le sol sous le nez */
      K.plonge += ((P.visee.on && P.cible.on && P.cible.dist < 2200 && !K.orbite && !P.mission.libre ? 1 : 0) - K.plonge) * min(1, dt * 1.3); H *= 1 + 0.5 * K.plonge;
      /* le tableau de commandes couvre le bas : la caméra se baisse derrière l’avion et vise plus bas, il passe au-dessus du panneau, l’horizon reste en vue */
      K.monte += ((K.orbite ? 0 : K.couvre) - K.monte) * (K.neuf ? 1 : min(1, dt * 3.5)); if (K.monte < 0.002) K.monte = 0; H *= 1 - 1.1 * K.monte;
      qr.copy(qc).multiply(qt.setFromAxisAngle(HAUT, ang)).multiply(qt.setFromAxisAngle(DROITE, -borne(K.regard.y, -0.9, 0.3)));
      f.set(0, 0, -1).applyQuaternion(qr); u.set(0, 1, 0).applyQuaternion(qr); r.set(1, 0, 0).applyQuaternion(qr);
      p.copy(pa).addScaledVector(f, -L).addScaledVector(u, H);
      t = K.tremble * taille * 0.007; p.addScaledVector(u, ondes(1, temps) * t).addScaledVector(r, ondes(2, temps) * t);
      /* tour d’honneur et arrivée : on regarde l’avion ; en vol : loin devant lui */
      k = K.orbite ? 1 : max(i, lisse(0.5, 1.4, abs(ang)));
      but.copy(pa).addScaledVector(f, L * 0.9 * (1 - k)).addScaledVector(u, H * (melange(0.28, 0.1, k) - 0.62 * K.plonge * (1 - k)));
      /* un panneau couvre le bas de l’image : l’avion remonte dans le tiers du haut */
      K.releve += ((K.relever && K.orbite ? 1 : 0) - K.releve) * min(1, dt * 1.8); if (K.releve > 0.01) but.addScaledVector(u, -0.25 * L * K.releve);
      if (K.monte) but.addScaledVector(u, -0.9 * L * K.monte);
      /* jamais sous le sol ni sous la mer */
      t = max(m.hauteur(p.x, p.z), 0) + (a.auSol ? 1.1 : 2.2); hL += (max(0, t - p.y) - hL) * (K.neuf ? 1 : min(1, dt * 6)); p.y += max(hL, t - p.y > 0 ? t - p.y : 0);
      cam.up.copy(u); cam.position.copy(p); cam.lookAt(but);
      t = 47 + 9 * lisse(S.vref, S.vne, a.vi) + 3 * lent; fov += (t - fov) * (K.neuf ? 1 : min(1, dt * 1.5));
      K.neuf = false; K.proche = min(L * 0.3, m.precision(p.y - m.hauteur(p.x, p.z), false).proche);
      objectif(fov);
    };
    function objectif(v2) {
      if (abs(cam.fov - v2) < 0.02 && cam.near === K.proche) return;
      cam.fov = v2; cam.near = K.proche; cam.far = LOIN; cam.updateProjectionMatrix();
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
    cisaillement: ['Cisaillement', 'Pleins gaz, le nez en haut'], train: ['Train rentré', 'Sortez le train'], zone: ['Vous quittez la région', 'Faites demi-tour'], volets: ['Volets', 'Trop vite pour les volets'],
    europe: ['Vous quittez l’Europe', 'Faites demi-tour']
  };

  /*
   * En inclinaison, il n’y a plus de manche à l’écran : le moniteur, la radio et les panneaux disent le geste du téléphone. D’abord les
   * phrases connues, mot pour mot ; puis quelques tournures, pour les textes qui viennent d’ailleurs (missions, urgences). Rend une
   * fonction phrase → phrase dite. tests/test_avion_missions.js vérifie qu’aucune consigne n’y échappe.
   */
  var TOURNURES = [
    [/tirez,? (?=tirez)/i, function () { return ''; }],
    [/tirez( franchement| doucement| à peine| un tout petit peu| un peu)?( le manche)?(?!-| (d’abord |le |la |les |sur |une ))/i, function (r, v) { return 'téléphone' + (r[1] || '') + ' ' + v; }],
    [/poussez( très doucement| doucement| un peu)?( le manche)?(?!-| (d’abord |le |la |les |un |une |à fond|votre ))/i, function (r, v, a) { return 'téléphone' + (r[1] || '') + ' ' + a; }],
    [/manche (à fond )?à (droite|gauche)/i, function (r) { return 'penchez ' + (r[1] || '') + 'à ' + r[2]; }],
    [/lâchez le manche|relâchez(?=,)/i, function () { return 'revenez au neutre'; }]
  ];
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
    m['Pleins gaz, le nez en haut'] = 'Pleins gaz, téléphone ' + v; m['Pleins gaz, le nez en haut' + ESP + '!'] = 'Pleins gaz, téléphone ' + v + ESP + '!';
    m['Un peu plus vite' + D + 'poussez, ou remettez des gaz'] = 'Un peu plus vite' + D + 'téléphone ' + a + ', ou des gaz'; m['Poussez un peu' + D + 'sur le dos, cela fait monter'] = 'Téléphone ' + a + D + 'sur le dos, cela fait monter';
    m['Relâchez, vous montez'] = 'Revenez au neutre, vous montez'; m['Tirez, tirez'] = 'Téléphone ' + v + ESP + '!'; m['Relief devant' + D + 'pleins gaz, et tirez'] = 'Relief devant' + D + 'pleins gaz, téléphone ' + v;
    m['Une boucle' + D + 'pleins gaz et tirez jusqu’au bout'] = 'Une boucle' + D + 'pleins gaz, téléphone ' + v + ' jusqu’au bout';
    m['Manche à droite' + D + 'gardez l’aile gauche en l’air'] = 'Penchez à droite' + D + 'gardez l’aile gauche en l’air';
    m['L’avion se remet à plat quand vous lâchez le manche.'] = 'L’avion se remet à plat dès que vous revenez au neutre.';
    m['Il repart' + ESP + '! Ha' + ESP + '! Gardez la tête en bas et poussez un peu pour tenir l’altitude. Vous vous retournerez au dernier moment.'] = 'Il repart' + ESP + '! Ha' + ESP + '! Gardez la tête en bas, le téléphone un peu ' + a + ' pour tenir l’altitude. Vous vous retournerez au dernier moment.';
    return function (t) {
      var i, r, x;
      if (!t || m[t]) return t ? m[t] : t;
      for (i = 0; i < TOURNURES.length; i++) while ((r = TOURNURES[i][0].exec(t))) {
        x = TOURNURES[i][1](r, v, a);
        if (/[A-Z]/.test(r[0].charAt(0))) { if (x) x = x.charAt(0).toUpperCase() + x.slice(1); }
        t = t.slice(0, r.index) + x + t.slice(r.index + r[0].length);
      }
      return t;
    };
  }

  /* le bouton « Carte » et la carte n’existent qu’en Europe, et seulement si js/sim/carte.js est là */
  function avecCarte(P) { return !!(P.europe && GG.sim.carte); }

  function creerHud(ecran, P, K, R) {
    var H = { mode: 'plein' }, racine = document.createElement('div'), mots = motsTel(R.inverse), dire = H.dire = function (t) { return R.inclinaison ? mots(t) : t; }, mission = P.mission, avia = R.unites === 'aviation', cache = {};
    racine.className = 'av-hud';
    racine.innerHTML =
      '<div class="av-visee"><svg viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="33"/><circle cx="40" cy="40" r="4"/><path d="M40 2v12M40 66v12M2 40h12M66 40h12"/></svg></div>' +          /* le point de chute et le cadre du but sont posés sur le paysage : dessinés avant les panneaux, ils passent dessous */
      '<div class="av-cible"><i></i><i></i><i></i><i></i><span></span></div>' +
      '<div class="av-gauche"><div class="av-etape"><div class="av-et-1"><span class="av-pas"></span><b class="av-chrono"></b></div><div class="av-et-txt"></div><div class="av-et-j"><i></i></div><div class="av-et-3"></div></div><div class="av-puces"></div><div class="av-lunette"><u></u><i></i><s></s><b></b></div></div>' +
      '<div class="av-haut"><div class="av-cap"><div class="av-cap-r"></div><i class="av-cap-c"></i><b class="av-cap-v"></b></div></div><div class="av-radio" aria-live="polite">' + PICS.radio + '<p><small></small><span></span></p></div>' +
      '<div class="av-alarme" role="alert"><b></b><span></span></div>' +
      '<div class="av-toasts" role="status"><p class="av-toast"></p></div>' +
      '<div class="av-bas"><div class="av-conseil"><span></span><button type="button" class="av-conseil-b"></button></div>' +
      '<div class="av-barre"><div class="av-capb"><small>Cap</small><b></b></div><div class="av-vit"><small>Vitesse</small><b></b><em></em></div><div class="av-alt"><small></small><b></b><em></em></div><div class="av-vz"><small>Montée</small><b></b><em></em></div></div></div>' +
      '<div class="av-horizon"><i></i><i></i></div>' +
      '<svg class="av-vecteur" viewBox="0 0 48 24" aria-hidden="true"><path d="M2 12h13M33 12h13M24 3V-2" /><circle cx="24" cy="12" r="7"/></svg>' +
      '<div class="av-fleche"><svg viewBox="0 0 40 40" aria-hidden="true"><path d="M20 3l15 27-15-7-15 7z"/></svg></div><div class="av-fleche-d"></div>' +
      '<div class="av-ils"><div class="av-loc"><u></u><u></u><s></s><u></u><u></u><i></i></div><div class="av-gs"><u></u><u></u><s></s><u></u><u></u><i></i></div></div>' +
      '<div class="av-fd"><i></i><s></s></div>' +
      '<div class="av-geste"><span class="av-geste-piste"></span><span class="av-geste-main">' + PICS.main + '</span></div>' +
      '<div class="av-titre"><small></small><b></b></div>';
    ecran.hud.appendChild(racine);
    function $(s) { return racine.querySelector(s); }
    var E = {
      etape: $('.av-etape'), pas: $('.av-pas'), chrono: $('.av-chrono'), txt: $('.av-et-txt'), jauge: $('.av-et-j i'), l3: $('.av-et-3'), cap: $('.av-cap'), ruban: $('.av-cap-r'), capV: $('.av-cap-v'), capC: $('.av-cap-c'),
      radio: $('.av-radio'), radioT: $('.av-radio span'), radioN: $('.av-radio small'), conseilB: $('.av-conseil-b'), fd: $('.av-fd'), fdI: $('.av-fd i'), fdS: $('.av-fd s'), alarme: $('.av-alarme'), alB: $('.av-alarme b'), alS: $('.av-alarme span'), toasts: $('.av-toasts'), toast: $('.av-toast'), conseil: $('.av-conseil'), conseilT: $('.av-conseil span'), puces: $('.av-puces'), barre: $('.av-barre'),
      capB: $('.av-capb b'), vit: $('.av-vit'), vitB: $('.av-vit b'), vitE: $('.av-vit em'), altS: $('.av-alt small'), altB: $('.av-alt b'), altE: $('.av-alt em'), vzB: $('.av-vz b'), vzE: $('.av-vz em'), haut: $('.av-haut'), bas: $('.av-bas'), horizon: $('.av-horizon'), vecteur: $('.av-vecteur'), cible: $('.av-cible'), coins: racine.querySelectorAll('.av-cible i'), cibleT: $('.av-cible span'),
      fleche: $('.av-fleche'), flecheD: $('.av-fleche-d'), visee: $('.av-visee'), lunette: $('.av-lunette'), lunI: $('.av-lunette i'), lunB: $('.av-lunette b'), ils: $('.av-ils'), loc: $('.av-loc i'), gs: $('.av-gs i'), gsE: $('.av-gs'), geste: $('.av-geste'), piste: $('.av-geste-piste'), main: $('.av-geste-main'), titre: $('.av-titre')
    };
    /* le ruban de cap : gradué de −90 à 450, il glisse sous son repère */
    var PPD = 2.6, r = '', k, NOMS = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SO', 270: 'O', 315: 'NO' };
    for (k = -90; k <= 450; k += 15) { var n = cap360(k); r += '<span class="' + (NOMS[n] !== undefined ? 'p' : '') + '" style="left:' + ((k + 90) * PPD).toFixed(1) + 'px">' + (NOMS[n] !== undefined ? NOMS[n] : n % 30 === 0 ? n : '') + '</span>'; }
    E.ruban.innerHTML = r; E.ruban.style.width = 540 * PPD + 'px';

    function txt(id, el, t) { if (cache[id] !== t) { cache[id] = t; el.textContent = t; } }
    function classe(id, el, c, oui) { oui = !!oui; if (cache[id] !== oui) { cache[id] = oui; el.classList.toggle(c, oui); } }
    function vitesse(v) { return Math.round(avia ? v * 1.94384 : v * 3.6); }
    function altitude(h) { return Math.round(avia ? h * 3.28084 : h); }
    function distance(d) { if (avia) { d /= 1852; return (d < 1000 ? virgule(d, d < 10 ? 1 : 0) : milliers(d)) + ESP + 'NM'; } return d < 1000 ? Math.round(d / 10) * 10 + ESP + 'm' : (d < 1e5 ? virgule(d / 1000, 1) : milliers(d / 1000)) + ESP + 'km'; }
    H.unites = function (n) { avia = n === 'aviation'; cache.uv = null; H.textes(); };
    H.distance = distance;
    /* le bouton du bandeau de conseil : « Montrer », « Faire », « Reprendre » ; H.surConseil et H.boutonConseil viennent du bord */
    E.conseilB.addEventListener('click', function () { if (H.surConseil) H.surConseil(); });

    /* ---------- projection ---------- */
    var tv = 1, th = 1, el = null, L2 = 0, H2 = 0, V = { x: 0, y: 0, z: 0, k: 0 };
    function prepare() { el = K.cam.matrixWorldInverse.elements; tv = Math.tan(K.cam.fov * RAD / 2); th = tv * K.cam.aspect; L2 = ecran.l / 2; H2 = ecran.h / 2; }
    function versCam(x, y, z, w) { V.x = el[0] * x + el[4] * y + el[8] * z + el[12] * w; V.y = el[1] * x + el[5] * y + el[9] * z + el[13] * w; V.z = -(el[2] * x + el[6] * y + el[10] * z + el[14] * w); if (V.z > 0.01) { V.px = L2 + V.x / V.z / th * L2; V.py = H2 - V.y / V.z / tv * H2; } return V; }
    function place(e, x, y, plus) { e.style.transform = 'translate3d(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px,0)' + (plus || ''); }
    function voir(id, e, oui) { oui = !!oui; if (cache[id] !== oui) { cache[id] = oui; e.style.visibility = oui ? 'visible' : 'hidden'; } }

    /* le bandeau de panne (.sk-mot) est posé sur un côté (H.annonce : sa place, voir avion-console.js) : la flèche passe à côté de lui, sa distance reste lisible */
    H.annonce = false; H.couvre = 0;
    function contourne(x, y, dedans) {
      var M = ecran.marges, z = H.annonce, y0 = M.h + (dedans ? z.py : z.y), b = (dedans ? z.px : z.x) + z.l + 27;
      if (y < y0 - 26 || y > y0 + (z.h || 59) + 29) return x;
      return R.gaucher ? min(x, ecran.l - M.d - b) : max(x, M.g + b);
    }

    /* ---------- les repères, à chaque image ---------- */
    var taille = 60, sous = 65, FX = 0, FY = 0, IL = 0, IP = 0, COINS = [[-1, -1], [1, -1], [1, 1], [-1, 1]], bande = null, descente = 0, sePose = false;
    /* le texte du cadre : 0 dessous, 1 dessus, 2 à droite, 4 à gauche. Là, passerait-il sur le bandeau de conseil (bande : sa place, mesurée par placeConseil), sur « Volets », derrière le
       bandeau de panne, ou derrière le tableau ouvert et les chiffres posés dessus ? */
    function masque(k) {
      var b = bande, c = !H.couvre && colonne(), l = max(60, demi()), x = V.px + (k === 2 ? taille + 8 + l : k === 4 ? -taille - 8 - l : decale(k)), y = hautDe(k), r = cache.tcd === k ? 2 : 8;
      if (k > 1 && (x + l > ecran.l - r || x - l < r)) return true;
      if (c && y + 20 > c.h - r && y < c.b + r && (R.gaucher ? x - l < c.x + r : x + l > c.x - r)) return true;
      if (H.couvre) { if (y + 20 > ecran.h - H.couvre - 50 - r) return true; }
      else if (H.annonce) {
        var z = H.annonce, M = ecran.marges, poste = K.nom === 'pilote', x0 = (poste ? z.px : z.x) + z.l / 2, y0 = M.h + (poste ? z.py : z.y);
        if (y + 20 > y0 - r && y < y0 + (z.h || 59) + 9 + r && abs(x - (R.gaucher ? ecran.l - M.d - x0 : M.g + x0)) < z.l / 2 + l + r) return true;
      }
      return !!b && !!cache.con && !cache.cot && abs(x - b.x) < b.l + l + 6 && y + 20 > b.y - r && y < b.y + b.h + r;
    }
    /* la moitié de la largeur du texte, et le haut de sa ligne */
    function demi() { return 3.6 * (cache.cd || '').length + 4; }
    function hautDe(k) { return V.py + (k === 2 || k === 4 ? -10 : k ? -taille - 24 : sous); }
    /* Dehors, par fort vent de travers, la piste vient contre les touches « Volets ». Son texte, dessous ou dessus, ne passe pas derrière elles : il s’arrête à leur bord, et reste contre son cadre */
    var biais = 0;
    function decale(k) {
      var c = !H.couvre && K.nom !== 'pilote' && colonne(), l = max(60, demi()), y, e; if (!c) return 0;
      y = hautDe(k); e = R.gaucher ? c.x + 8.5 - V.px + l : V.px + l + 8.5 - c.x;
      return e > 0 ? (R.gaucher ? 1 : -1) * min(e, taille + l) * borne(min(y + 52 - c.h, c.b + 32 - y) / 24, 0, 1) : 0;
    }
    /* la distance du cadre ne se lit ni sous le rond du vecteur vitesse (x, y), ni sous les barres du directeur : elle descend juste dessous, et n’en remonte que s’il y a de la marge ; trop loin de son cadre, elle passe au-dessus de lui, si le ruban de cap lui laisse la place */
    function descend(x, y, croix) {
      sous = taille + 5;
      for (var k = 0; k < 2; k++) {          /* deux fois : juste sous l’un, il peut y avoir l’autre */
        evite(x, y, 24, 12); if (croix) { evite(x, y - FY * 46, 42, 2); evite(x + FX * 58, y, 1, 42); }
      }
      cache.bas = sous !== taille + 5;
    }
    /* (x, y) : le milieu de ce qui gêne, l et h : ses demi-côtés */
    function evite(x, y, l, h) {
      var r = cache.bas ? 8 : 0, t = V.py + sous;
      if (abs(V.px + decale(0) - x) < l + demi() + r && t + 18 > y - h - r && t < y + h + r) sous = max(sous, y + h + 2 - V.py);
    }
    /* dessus ou à côté du cadre, le rond ou une barre passerait-il sur le texte ? */
    function barre(k, x, y, croix) {
      var l = demi(), r = cache.tcd === k ? 0 : 6, u = V.px + (k === 2 ? taille + 8 + l : k === 4 ? -taille - 8 - l : decale(k)), t = hautDe(k);
      function sur(x, y, a, h) { return abs(u - x) < a + l + r && t + 18 > y - h - r && t < y + h + r; }
      return sur(x, y, 24, 12) || croix && (sur(x, y - FY * 46, 42, 2) || sur(x + FX * 58, y, 1, 42));
    }
    /* L’échelle de pente se lit à droite du milieu. Par vent de gauche, la piste y est aussi : la caméra regarde où va le nez, qui n’est pas dans l’axe de la piste. L’échelle passe alors de l’autre côté,
       contre ce qui est affiché à cette hauteur (étape, pastilles, bandeau de panne), et en revient quand la place est libre. nom, rond : où sont, en largeur, le nom de la piste et le vecteur vitesse
       (NaN : ils n’y sont pas) ; croix : avec ses deux barres */
    var gsX = 124, tGs = 0;
    function autreCote() {
      var g = E.etape.parentNode, M = ecran.marges, z = R.gaucher ? null : H.annonce, y = E.gsE.offsetTop, x = L2 - (racine.classList.contains('mini') ? 84 : 124), l = E.puces.children, i;
      function contre(d, h, b) { if (h < y + 62 && b > y - 62) x = max(x, d + 15); }
      function piece(q) { if (q.offsetWidth) contre(g.offsetLeft + q.offsetLeft + q.offsetWidth, g.offsetTop + q.offsetTop, g.offsetTop + q.offsetTop + q.offsetHeight); }
      piece(E.etape); for (i = 0; i < l.length; i++) piece(l[i]);
      if (z) contre(M.g + z.x + z.l, M.h + z.y, M.h + z.y + (z.h || 59));
      return E.haut.offsetTop + E.cap.offsetHeight > y - 62 && x > L2 - E.cap.offsetWidth / 2 - 13 ? 0 : x - L2;      /* 0 : pas de place, le ruban de cap est là */
    }
    function rangeEchelle(dt, nom, rond, croix) {
      var la = cache.gsx || 0, x = 0;
      function pris(x, r) { return abs(L2 + x - nom) < demi() + 15 + r || abs(L2 + x - rond) < (croix ? 58 : 24) + 15 + r; }
      if ((tGs -= dt) > 0) return;
      tGs = 0.4; if (!la) gsX = E.gsE.offsetLeft - L2;
      if (gsX > 0 && !H.couvre && pris(gsX, la ? 24 : 0) && !(cache.parle && ecran.el.classList.contains('bas'))) { x = autreCote(); if (!x || pris(x, la ? -4 : 0)) x = 0; }      /* écran bas : la phrase de la tour prend ce côté-là */
      x = x ? Math.round(L2 + x) : 0; if (x !== la) { cache.gsx = x; E.gsE.style.left = x ? x + 'px' : ''; }
    }
    H.image = function (dt) {
      var a = P.a, g = P.cible, dedans = K.nom === 'pilote', vol = P.phase === 'vol' && !K.orbite, nom = NaN, q, x, y, s, k;
      prepare();
      /* cap */
      var c = capVu(a.auSol && a.vsol < 8 ? a.cap : a.route, a); if (c > 270) c -= 360; if (H.capL === undefined) H.capL = c; var dc = ecart(c - H.capL); H.capL += dc * min(1, dt * 10 + (dt ? 0 : 1)); if (H.capL > 270) H.capL -= 360; else if (H.capL < -90) H.capL += 360;
      E.ruban.style.transform = 'translate3d(' + (-(H.capL + 90) * PPD).toFixed(1) + 'px,0,0)';
      var vers = g.capSeul ? g.cap : g.on ? capVers(g.x - a.x, g.z - a.z) : null;
      voir('capC', E.capC, vers !== null && vol);
      if (vers !== null) place(E.capC, borne(ecart(capVu(vers, a) - c) * PPD, -96, 96), 0);
      /* horizon et vecteur vitesse */
      var w = K.cam.matrixWorld.elements, ry = w[1], uy = w[5], fy = -w[9], n2 = ry * ry + uy * uy;
      var hor = vol && !dedans && !a.auSol && n2 > 0.02 && K.nom === 'poursuite';
      if (hor) { x = -fy * ry / n2 / tv * H2; y = fy * uy / n2 / tv * H2; hor = abs(y) < H2 * 0.92 && abs(x) < L2; if (hor) place(E.horizon, L2 + x, H2 + y, ' rotate(' + (Math.atan2(ry, uy) * DEG).toFixed(2) + 'deg)'); }
      voir('hor', E.horizon, hor);
      var vv = vol && !dedans && a.vsol > 12 && !a.auSol && K.nom === 'poursuite';
      if (vv) { versCam(a.v.x, a.v.y, a.v.z, 0); vv = V.z > 0 && abs(V.px - L2) < L2 * 0.95 && abs(V.py - H2) < H2 * 0.95; if (vv) place(E.vecteur, V.px, V.py); }
      voir('vv', E.vecteur, vv);
      /* le directeur de vol : deux barres autour du vecteur vitesse. On amène l’avion sur leur croisement */
      var G = vv && H.guide ? H.guide() : null; q = !!(G && G.barres);
      if (q) { FX += (borne(G.barres.x, -1, 1) - FX) * min(1, dt * 6); FY += (borne(G.barres.y, -1, 1) - FY) * min(1, dt * 6); place(E.fd, V.px, V.py); E.fdI.style.transform = 'translate3d(' + (FX * 58).toFixed(1) + 'px,0,0)'; E.fdS.style.transform = 'translate3d(0,' + (-FY * 46).toFixed(1) + 'px,0)'; classe('fdok', E.fd, 'juste', abs(FX) < 0.13 && abs(FY) < 0.13); }
      voir('fd', E.fd, q);
      var vx = V.px, vy = V.py, croix = q;
      /* la cible : un cadre sur l’image, ou une flèche au bord si elle est hors champ */
      var cad = false, fle = false, courte = !!P.piste && P.piste.finale && a.hauteur < 60;
      if (vol && g.on && K.nom !== 'tour') {
        versCam(g.x, g.y, g.z, 1);
        var bx = L2 * 0.90, by = H2 * 0.80;
        if (V.z > 1 && abs(V.px - L2) < bx && abs(V.py - H2) < by && V.py < ecran.h - H.couvre - 8) {
          cad = true;
          s = g.type === 'anneau' || g.type === 'cible' || g.type === 'feu' ? borne(g.rayon / V.z / tv * H2 * 1.12, 17, H2 * (g.type === 'anneau' ? 0.62 : 0.3)) : g.type === 'entree' ? 26 : 18;
          taille += (s - taille) * min(1, dt * 12 + (dt ? 0 : 1));
          place(E.cible, V.px, V.py);
          if (vv) descend(vx, vy, croix); else sous = taille + 5;
          q = cache.tcd === 1; k = dedans ? taille < 60 ? 2 : 1 : sous - taille > (q ? 46 : 52) && V.py - taille > ecran.marges.h + (q ? 72 : 80) && !masque(1) ? 1 : 0; if (masque(k)) k = k === 2 ? masque(4) ? 3 : 4 : k || masque(1) ? 3 : 1;          /* 3 : pas de place, il se tait */
          if (vv && k === 1 && barre(1, vx, vy, croix)) k = !masque(2) && !barre(2, vx, vy, croix) ? 2 : !masque(4) && !barre(4, vx, vy, croix) ? 4 : 3;
          biais = decale(k === 1 ? 1 : 0);
          if (abs(taille - (cache.tc || 0)) > 0.4 || cache.tcd !== k || abs(sous - (cache.tdy || 0)) > 0.6 || abs(biais - (cache.tdx || 0)) > 0.6) { cache.tc = taille; cache.tdy = sous; cache.tdx = biais; cache.tcd = q = k; E.cibleT.style.opacity = q === 3 ? '0' : ''; for (k = 0; k < 4; k++) E.coins[k].style.transform = 'translate3d(' + (COINS[k][0] * taille).toFixed(1) + 'px,' + (COINS[k][1] * taille).toFixed(1) + 'px,0) rotate(' + k * 90 + 'deg)'; if (q !== 3) E.cibleT.style.transform = q === 4 ? 'translate3d(-100%,-10px,0) translateX(' + (-taille - 8).toFixed(1) + 'px)' : q === 2 ? 'translate3d(' + (taille + 8).toFixed(1) + 'px,-10px,0)' : 'translate3d(-50%,' + (q ? -taille - 24 : sous).toFixed(1) + 'px,0) translateX(' + biais.toFixed(1) + 'px)'; }    // au poste, à côté : dessous, il y a les boutons, et dessus le conseil
          k = cache.tcd; nom = V.px + (k === 2 ? taille + 8 + demi() : k === 4 ? -taille - 8 - demi() : biais);
          classe('nu', E.cible, 'nu', g.type === 'piste' && P.assiste && !a.panne && g.dist < P.F.approche);
          E.cible.style.opacity = (g.type === 'anneau' ? lisse(1.0, 0.7, taille / (H2 * 0.62)) : 1).toFixed(2);
        } else {
          fle = g.type === 'piste' ? !courte || g.dist > 160 && abs(V.x) > abs(V.z) * 0.7 : g.dist > 160 || g.type !== 'feu' && g.type !== 'cible' && g.type !== 'radeau';      /* juste au-dessus du but, une flèche vers le bas ne dit plus rien ; en courte finale non plus. Piste dépassée ou quittée, elle revient */
          x = V.x; y = -V.y; if (V.z < 0 && abs(x) < abs(V.z) * 0.15) x = x < 0 ? -abs(V.z) : abs(V.z);
          s = Math.atan2(y, x); if (V.z < 0) s = Math.atan2(y * 0.35, x);
          q = 1 / sqrt(pow2(cos(s) / (L2 * 0.5)) + pow2(sin(s) / (H2 * 0.54)));
          x = L2 + cos(s) * q; y = H2 + sin(s) * q;
          if (H.couvre > 0) y = (ecran.h - H.couvre) / 2 + sin(s) * (ecran.h - H.couvre) * 0.3;
          else if (!dedans) y = min(y, ecran.h - ecran.marges.b - (P.assiste || R.inclinaison ? 87 : 133));      /* en bas de l’image, elle reste au-dessus des chiffres… */
          if (H.annonce) x = contourne(x, y, dedans);
          k = !H.couvre && colonne(); if (k && y > k.h - 24 && y < k.b + 24) { x = R.gaucher ? max(x, k.x + 24) : min(x, k.x - 24); if (H.annonce && contourne(x, y, dedans) !== x) y = ecran.marges.h + (dedans ? H.annonce.py : H.annonce.y) - 30; }      /* 667 px, au poste : pas de place entre le bandeau de panne et les touches, elle passe au-dessus */
          k = bande; if (k && !H.couvre && !dedans && !haut && cache.con && !cache.cot) { y = min(y, k.y - 24 + 3 * max(0, abs(x - k.x) - k.l - 64)); if (H.annonce) x = contourne(x, y, dedans); }      /* … et du conseil, quand il y en a un */
          place(E.fleche, x, y, ' rotate(' + (s * DEG + 90).toFixed(1) + 'deg)'); place(E.flecheD, x - cos(s) * 34, y - sin(s) * 28);
        }
      }
      voir('cib', E.cible, cad); voir('fle', E.fleche, fle); voir('fleD', E.flecheD, fle);
      /* le point de chute prévu. En vol libre, en courte finale, l’avion qui descend se pose : pas de rond ; celui qui la survole à plat peut larguer */
      descente += (a.vz - descente) * min(1, dt); sePose = mission.libre && courte && descente < (sePose ? -0.3 : -0.8);
      var vi = vol && P.visee.on && !sePose && K.nom !== 'tour';
      if (vi) {
        versCam(P.visee.x, P.visee.y, P.visee.z, 1); vi = V.z > 5 && abs(V.px - L2) < L2 && abs(V.py - H2) < H2 + (cache.vis ? 24 : 0);      /* au bord de l’image, il finit de sortir : il ne clignote pas */
        if (vi) { s = borne(24 / V.z / tv * H2, 13, 60) / 33; place(E.visee, V.px, V.py, ' scale(' + s.toFixed(3) + ',' + (s * borne((K.cam.position.y - P.visee.y) / V.z * 1.15, 0.3, 1)).toFixed(3) + ')'); }
      }
      cache.gene = vi && V.py > H2 * 1.24 && abs(V.px - L2) < 200;      /* le rond passe sous le bandeau de conseil ou sous les chiffres */
      voir('vis', E.visee, vi); classe('visB', E.visee, 'bon', P.visee.bon); classe('visS', E.barre, 'dense', cache.gene);
      /* la lunette de largage : vue du dessus, au centre le point de chute prévu, l’anneau est la cible */
      var lu = vol && P.visee.on && g.on && (g.type === 'cible' || g.type === 'feu' || g.type === 'radeau') && g.dist < 2600;
      if (lu) {
        x = g.x - P.visee.x; y = g.z - P.visee.z; s = hyp(x, y); q = Math.atan2(x, -y) - a.route * RAD; k = 41 * Math.pow(min(1, s / 900), 0.55);
        place(E.lunI, sin(q) * k, -cos(q) * k);
      }
      if (cache.lu !== lu) { cache.lu = lu; E.lunette.style.display = lu ? 'block' : 'none'; }
      classe('luB', E.lunette, 'bon', P.visee.bon);
      /* ILS : deux échelles, l’aiguille au centre quand on y est */
      var I = P.ils, il = vol && !dedans && K.nom !== 'tour' && I.actif && !a.auSol && (P.etape ? P.etape.d.ils || (P.etapes[P.i + 1] && P.etapes[P.i + 1].d.ils) || (P.F.crans && P.etape.type === 'atterrir') : I.montre);
      voir('ils', E.ils, il); voir('gs', E.gsE, il && I.glisse !== false); classe('ilsC', racine, 'ils', il); if (il) rangeEchelle(dt, nom, vv ? vx : NaN, croix);
      if (il) { IL += (I.loc - IL) * min(1, dt * 5); IP += (I.pente - IP) * min(1, dt * 5); place(E.loc, IL * 74, 0, ' rotate(45deg)'); place(E.gs, 0, -IP * 56, ' rotate(45deg)'); }
    };
    function pow2(v) { return v * v; }

    /* ---------- les textes ---------- */
    var tT = 0, tR = 0, tA = 0, fileR = [], PU = {}, tConseil = 0, dConseil = '', tVise = 0, tAlarme = 0, sousAlarme = false, nPuces = 0, cleR = '';
    function puce(id, texte, genre) {
      var p = PU[id];
      if (!texte) { if (p && p.on) { p.on = false; p.el.style.display = 'none'; nPuces++; } return; }
      if (!p) { p = PU[id] = { el: document.createElement('span'), on: false }; E.puces.appendChild(p.el); }
      if (!p.on) { p.on = true; p.el.style.display = ''; nPuces++; }
      if (p.t !== texte) { if ((p.t || '').length !== texte.length) nPuces++; p.t = texte; p.el.textContent = texte; }
      if (p.g !== genre) { p.g = genre; p.el.className = genre || ''; }
    }
    /* « ILS 27L · 109,30 · 12,3 km » */
    function lisIls() { var I = P.ils; return 'ILS ' + I.nom + (I.freq && ecran.l >= 620 ? ' · ' + I.freq : '') + ' · ' + distance(I.dme); }
    /* le terrain où l’on est posé ; en vol, la ville ou la mer que l’on survole, à défaut le terrain le plus proche */
    var OU = { x: 1e9, z: 0, vole: null, nom: '' };
    function lieuDIci() {
      var q = P.ici(), v = P.enVol > 0, B = H.base, l, n;
      if (OU.vole === v && hyp(q.x - OU.x, q.z - OU.z) < 3000) return OU.nom;
      OU.vole = v; OU.x = q.x; OU.z = q.z;
      if (v && B && (n = GG.sim.navigation.survol(B, q.x, q.z))) return (OU.nom = n);
      l = B ? B.pres(q.x, q.z, v ? 40000 : 8000, 1)[0] || B.pres(q.x, q.z, 300000, 1)[0] : null; n = l ? P.lieu(l.a.id, !v) : '';
      return (OU.nom = !n ? mission.lieu || 'Europe' : !v ? n : l.d < 40000 ? 'Près ' + deVille(n) : 'À ' + distance(l.d) + ' ' + deVille(n));
    }
    /* ce que fait l’avion jusqu’au point q du plan, ou le nom du lieu : « Début de descente » est encore de la croisière */
    function enTrain(q, a) {
      var h = q.alt - a.y;
      return q.genre === 'croisiere' || q.genre === 'descente' ? h > 150 ? 'Montée' : 'Croisière' : q.genre === 'arrivee' ? h < -150 ? 'Descente' : 'Approche' : q.nom;
    }
    /* en Europe : où l’on va, puis ce que fait l’avion ou la ville que l’on survole, puis l’ILS reçu ou le temps qu’il reste */
    function carton(a) {
      var d = P.versOu(), s = P.suivi, q = s && P.enVol > 0 ? P.vol.points[s.i] : null, e = !d && P.escale && a.auSol && P.enVol === 0;
      txt('pas', E.pas, d && d.nom ? 'Vers ' + d.nom : e ? 'Escale' : 'Vol libre');
      txt('txt', E.txt, q ? enTrain(q, a) : s && !a.auSol && P.piste && P.piste.finale ? 'En finale' : e ? P.lieu(P.escale) : lieuDIci());
      txt('l3', E.l3, P.ils.montre ? lisIls() : s && !a.auSol && s.arrivee < 360000 ? 'Arrivée dans ' + delai(s.arrivee) : e && H.carte ? 'Repartir' + ESP + ': touchez Carte' : '');
      classe('jl', E.etape, 'sansj', true);
    }
    H.textes = function () {
      var a = P.a, e = P.etape, S = P.fiche.vitesses, C = P.fiche.crans, vol = P.phase === 'vol', t, g = P.cible;
      if (cache.uv !== avia) { cache.uv = avia; E.barre.classList.toggle('avia', avia); E.vitE.textContent = avia ? 'kt' : 'km/h'; E.altE.textContent = avia ? 'ft' : 'm'; E.vzE.textContent = avia ? 'ft/min' : 'm/s'; }
      /* sondes bouchées par le givre : l’écran montre ce que montrent les instruments, faux et vrai mêlés */
      var an = a.systemes && a.systemes.etat.anemo, faux = !!(an && an.fiable === false);
      classe('faux', E.barre, 'faux', faux);
      txt('v', E.vitB, vitesse(a.auSol && (!faux || a.vi < 4) ? melange(a.vsol, a.vi, lisse(4, 20, a.vsol)) : faux ? an.vitesse : a.vi));          /* arrêté face au vent, c’est zéro */
      classe('vb', E.vit, 'bas', !a.auSol && !a.flotte && a.vi < a.vs * 1.18); /* en assisté, l’avion de ligne réduit seul et se cale à 96 % de la limite : le seuil reste au-dessus, sinon le chiffre clignote */
      classe('vh', E.vit, 'haut', a.vi > nb(a.vmax, S.vne) * (P.assiste && S.mmo ? 0.985 : 0.96));
      txt('al', E.altB, milliers(altitude(max(0, faux ? an.altitude : a.y))));
      txt('as', E.altS, a.hauteur < 400 && !a.auSol && a.y - a.hauteur > 12 ? 'Sol ' + altitude(max(0, a.hauteur)) : 'Altitude');
      t = faux ? an.vz : a.vz; t = avia ? Math.round(t * 196.85 / 50) * 50 : Math.round(t * 10) / 10; txt('vz', E.vzB, (t > 0 ? '+' : t < 0 ? '−' : '') + (avia ? milliers(abs(t)) : virgule(abs(t), 1)));
      txt('cv', E.capV, t = ('00' + (Math.round(cap360(H.capL || 0)) % 360 || 360)).slice(-3) + '°'); txt('cv2', E.capB, t);
      /* étape */
      voir('et', E.etape, !!e || mission.libre);
      if (e) {
        var n = P.etapes.length; txt('pas', E.pas, 'Étape ' + (P.i + 1) + ' sur ' + n);
        txt('txt', E.txt, dire(!P.assiste && e.d.reel || e.d.txt));
        t = e.type === 'anneaux' || e.type === 'pylones' ? (e.type === 'anneaux' ? 'Anneau ' : 'Pylône ') + min(e.i + 1, e.d.liste.length) + ' sur ' + e.d.liste.length : e.type === 'feux' ? e.n + ' éteint' + (e.n > 1 ? 's' : '') + ' sur ' + P.feux.length : e.type === 'radeaux' ? (e.n || 0) + ' secouru' + (e.n > 1 ? 's' : '') + ' sur ' + P.radeaux.length : e.type === 'ecoper' ? milliers(a.eau) + ESP + 'L' : e.type === 'altitude' ? altitude(max(0, a.hauteur)) + ' / ' + altitude(e.d.min) + (avia ? ESP + 'ft' : ESP + 'm') : '';
        txt('l3', E.l3, t);
        var j = P.progres.toFixed(2); if (cache.j !== j) { cache.j = j; E.jauge.style.transform = 'scaleX(' + j + ')'; }
      } else if (P.europe) carton(a);
      else if (mission.libre) { txt('pas', E.pas, 'Vol libre'); txt('txt', E.txt, mission.lieu || 'Côte d’Azur'); txt('l3', E.l3, P.ils.montre ? lisIls() : P.piste && P.piste.aligne && P.piste.d > 0 && !a.auSol ? 'Piste ' + P.piste.s.nom + ' à ' + distance(P.piste.d) : ''); classe('jl', E.etape, 'sansj', true); }
      txt('ch', E.chrono, P.europe && P.temps >= 3600 ? Math.floor(P.temps / 3600) + ':' + ('0' + montre(P.temps % 3600)).slice(-5) : montre(P.temps));
      /* cible */
      if (cache.lu) txt('lub', E.lunB, P.visee.bon ? 'Larguez' : Math.round(min(9999, hyp(g.x - P.visee.x, g.z - P.visee.z)) / 10) * 10 + ESP + 'm');
      if (g.on && vol) { t = distance(P.europe && g.type === 'piste' && P.ils.montre ? P.ils.dme : g.dist); txt('cd', E.cibleT, g.dist < 60 || cache.lu ? '' : (g.txt && g.type !== 'anneau' && K.nom !== 'pilote' ? g.txt + ' · ' : '') + t); txt('fd', E.flecheD, t); }          /* vers une piste, la même distance que sous « En finale » */
      /* conseil : tenu une demi-seconde au moins, il ne clignote pas */
      var co = P.conseil && vol && K.intro < 0.35 ? P.conseil.txt : '';
      co = dire(co);
      /* « amenez le viseur… » : cinq secondes suffisent, ensuite la lunette et le rond disent tout, et ils ont besoin de la place */
      if (!P.conseil || P.conseil.id !== 'vise') tVise = 0; else if ((tVise += 0.1) > 5 && cache.lu || cache.gene) co = '';
      if (P.demiTour) co = 'Le copilote fait demi-tour';
      if (P.europe && K.nom === 'pilote' && P.conseil && P.conseil.id === 'pilote' && P.conseil.txt === 'Pilote automatique engagé' && P.piste && P.piste.finale && P.piste.d < 4000) co = '';          /* au poste, la piste d’abord : le pilote qui n’a rien à dire se tait, un geste suffit pour le reprendre */
      if (co !== dConseil) { tConseil += 0.1; if (tConseil > 0.25 || !dConseil) { dConseil = co; tConseil = 0; if (co) txt('co', E.conseilT, co); classe('con', E.conseil, 'on', !!co); } } else tConseil = 0;
      t = co && H.boutonConseil ? H.boutonConseil() : ''; txt('cob', E.conseilB, t); classe('cobv', E.conseil, 'avec', !!t);
      placeConseil(vol && K.nom === 'poursuite' && (cache.gene || a.auSol || a.flotte));
      classe('cof', E.conseil, 'fort', P.conseil && (P.conseil.id === 'largue' || P.conseil.id === 'arrondi'));
      /* alarme */
      var al = vol && P.alarme && ALARMES[P.europe && P.alarme === 'zone' ? 'europe' : P.alarme];
      if (al) { txt('ab', E.alB, al[0]); txt('as2', E.alS, P.vient && P.alarme === 'zone' ? 'L’Europe se charge' : dire(P.alarme === 'decrochage' && P.moteurCoupe() ? 'Poussez le manche' : al[1])); }          /* réseau lent : la suite arrive, il suffit de l’attendre près du bord */
      classe('ala', E.alarme, 'on', !!al); classe('ala2', racine, 'alarmee', !!al); tAlarme = al ? 15 : max(0, tAlarme - 1);      /* ni aiguille ni pastille par-dessus la consigne */
      /* voyants */
      var dedans = K.nom === 'pilote';
      if (C.length > 1) puce('volets', P.cran ? 'Volets ' + P.cran + '/' + P.nCrans : '', '');
      if (P.fiche.trainRentrant) puce('train', a.train > 0.02 && a.train < 0.98 ? 'Train…' : a.train >= 0.98 ? 'Train sorti' : '', a.train >= 0.98 ? 'ok' : 'bouge');
      if (P.fiche.eauMax) puce('eau', a.eau > 50 || a.ecope ? 'Eau ' + milliers(Math.round(a.eau / 50) * 50) + ESP + 'L' : '', a.ecope ? 'bouge' : 'eau');
      puce('aero', a.aerofreins > 0.05 ? 'Aérofreins' : '', 'bouge'); puce('inv', a.inverseurs > 0.1 ? 'Inverseurs' : '', 'bouge');
      puce('fum', P.fumee ? 'Fumigène' : '', 'eau'); puce('panne', a.panne ? 'Moteur coupé' : '', 'mal'); puce('cop', (P.filet > 0.05 || P.gazAuto) && vol ? 'Copilote aux gaz' : '', 'bouge');
      puce('pa', vol && P.pilote && P.pilote.etat.engage ? 'Pilote auto' + (P.gazPilote ? '' : ', gaz à vous') : '', 'ok'); puce('faux', faux ? 'Vitesse peu fiable' : '', 'mal');
      n = a.systemes && a.systemes.etat.givre; puce('givre', n && n.ailes > 0.12 ? 'Givre sur les ailes' : '', 'mal');
      classe('ded', racine, 'dedans', dedans); range(dedans);
    };
    /* juste sous l’étape commence le bandeau de panne, ou celui d’une alarme, ou « Centrer » au-dessus du tableau ouvert, ou, chez le gaucher, la manette des gaz. Si l’étape y descend, on garde
       la consigne et les pastilles (train, volets) et l’on tait la jauge et le compte, puis on serre la lettre ; si c’est encore trop, les pastilles. L’alarme éteinte, rien ne bouge avant une
       seconde et demie : celle qui hésite ne fait pas danser le carton */
    function range(dedans) {
      var k = cache.txt + !!cache.l3 + nPuces + (tAlarme ? cache.ab + cache.as2 : '') + dedans + H.couvre + !!H.annonce + R.gaucher + R.inclinaison + (dedans && P.a.auSol) + ecran.l + '/' + ecran.h, M = ecran.marges, u = borne(ecran.h / 400, 0.88, 1.25), g = E.etape.parentNode, c = racine.classList, lE = 9999, lP = 9999;
      if (k === cleR && (sousAlarme || !cache.ala)) return;
      cleR = k; sousAlarme = cache.ala; c.remove('court', 'fin', 'sanspuces'); c.toggle('sous-alarme', sousAlarme);
      if (H.couvre) { lP = ecran.h - H.couvre - 47; if (R.inclinaison && !R.gaucher) lE = lP = ecran.h - H.couvre - 9 - 66 * u; }
      else if (dedans && !R.gaucher) { if (R.inclinaison && P.a.auSol) lE = ecran.h - M.b - 243 * u; }      /* « Freins », au-dessus de « Centrer » */
      else if (R.gaucher) { k = ecran.el.querySelector('.sim-gaz'); if (k) lE = k.offsetTop - 1; if (!dedans) lP = ecran.h - M.b - 226 * u; }
      else if (H.annonce && !dedans) lE = lP = M.h + H.annonce.y - 1;
      if (cache.ala && E.alarme.offsetLeft < g.offsetLeft + E.etape.offsetWidth + 4) lE = min(lE, E.alarme.offsetTop - 3);
      function trop() { return g.offsetTop + E.etape.offsetHeight > lE || E.puces.offsetHeight && g.offsetTop + E.puces.offsetTop + E.puces.offsetHeight > lP; }
      if (trop()) c.add('court'); else return;
      if (trop()) c.add('fin'); else return;
      if (!trop()) return;
      c.remove('court', 'fin'); c.add('sanspuces'); if (trop()) c.add('court'); if (trop()) c.add('fin');
    }
    /*
     * Le conseil se lit juste au-dessus des chiffres. Au sol et sur l’eau, l’avion est à cet endroit-là : le bandeau monte dans le ciel,
     * sous le compas, ou sous la radio tant qu’elle parle. Un rebond ne le fait pas danser.
     */
    var haut = false, tHaut = 0, cleC = '', portee = document.createRange();
    H.carte = avecCarte(P); H.sous = false;          /* H.sous : le bouton du temps accéléré est là, sous « Carte » */
    /* les touches « Volets », en colonne dehors, en rangée au poste : leur bord côté image, leur haut et leur bas ; relus quand l’écran ou la vue change */
    var volets = { l: 0, h: 0, q: null }, touches = null, aero = null;
    function colonne() {
      var a, b, p, aeroVu; touches = touches || ecran.el.querySelector('.sim-cmd'); p = !!touches && touches.classList.contains('au-poste');
      aero = aero || touches && touches.querySelector('[data-id="aerofreins"]'); aeroVu = !!aero && !aero.classList.contains('cache');      /* « Aérof. » : au poste, au bout de la rangée, côté image ; dehors, contre le bord de l’écran, plus haut que « Volets + » */
      if (volets.l !== ecran.l || volets.h !== ecran.h || volets.g !== R.gaucher || volets.p !== p || volets.a !== aeroVu) {
        a = ecran.el.querySelector('.sim-cmd [data-id="volets+"]'); b = ecran.el.querySelector('.sim-cmd [data-id="volets-"]');
        volets = { l: ecran.l, h: ecran.h, g: R.gaucher, p: p, a: aeroVu, q: a && b && a.offsetWidth ? { x: R.gaucher ? a.offsetLeft + a.offsetWidth : a.offsetLeft, h: min(a.offsetTop, b.offsetTop), b: max(a.offsetTop + a.offsetHeight, b.offsetTop + b.offsetHeight) } : null };
        if (aeroVu && volets.q && aero.offsetWidth) { if (!p) volets.q.h = min(volets.q.h, aero.offsetTop); else volets.q.x = R.gaucher ? max(volets.q.x, aero.offsetLeft + aero.offsetWidth) : min(volets.q.x, aero.offsetLeft); }
      }
      return volets.q;
    }
    /* la largeur que prennent, en haut à droite, les boutons ronds et les voyants du tableau */
    function droite(u, lampe) { var d = max(138, 60 + 86 * u) + (H.carte ? 62 * u : 0), v = 131 + 86 * u; return !lampe ? d : H.carte ? max(d, v) : v; }
    /* entre g et d, au milieu de l’écran si possible ; sur deux lignes, pas plus large que son texte */
    function cale(g, d, L, serre) {
      var S = E.conseil.style, w;
      S.width = ''; S.left = '0px'; S.maxWidth = Math.floor(d - g) + 'px'; E.conseil.classList.remove('sansb');
      E.conseil.classList.toggle('sansb', !!cache.cob && (cache.cob !== 'Reprendre' || H.carte) && E.conseil.offsetHeight > 50);      /* trop serré pour « Montrer » : la touche du tableau et le bandeau de panne font la même chose ; pour « Reprendre », un geste suffit */
      if (E.conseil.offsetHeight > 46 && (!cache.cob || E.conseil.classList.contains('sansb'))) { portee.selectNodeContents(E.conseilT); w = portee.getBoundingClientRect(); S.width = Math.ceil(w.width + (serre ? 29 : 37)) + 'px'; }
      w = E.conseil.offsetWidth / 2 + 1; S.left = Math.round(max(0, w - L / 2 + g) - max(0, w - d + L / 2)) + 'px';
    }
    /* au poste, le haut de la rangée de boutons ronds : ce que dit le pilote automatique est parfois long, il se range au-dessus */
    function rangee(y) { var l = ecran.el.querySelectorAll('.sim-cmd .sim-rond'), i, h = 9999; for (i = 0; i < l.length; i++) if (l[i].offsetTop > y) h = min(h, l[i].offsetTop); return h; }
    var couvrait = 0;          /* le tableau vient de se refermer : le bandeau redescend tout de suite, « Carte » est revenue à sa place */
    function placeConseil(veut) {
      if (H.couvre) { haut = true; tHaut = 0; } else if (H.carte && (couvrait || K.nom === 'pilote')) { haut = !!veut; tHaut = 0; } else if (!!veut === haut) tHaut = 0; else if ((tHaut += 0.1) > (veut ? 0.15 : 0.85)) { haut = !!veut; tHaut = 0; }
      couvrait = H.couvre; classe('coh', E.conseil, 'haut', haut); classe('coc', racine, 'conseille', !!(dConseil && H.couvre));
      if (!dConseil) { cleC = ''; classe('cot', E.conseil, 'tait', false); return; }
      var L = ecran.l, serre = L < 740, dedans = K.nom === 'pilote', lampe = ecran.el.classList.contains('voyant'), voix = cache.parle && (haut || dedans);
      var k = dConseil + cache.cob + '/' + haut + K.nom + L + H.couvre + lampe + R.inclinaison + (H.annonce ? H.annonce.h + '/' + H.annonce.x : '') + H.sous + (dedans || haut ? cleR : '') + (voix ? E.radioT.textContent : '') + (H.couvre && (cache.ils || P.ils.montre));
      if (k === cleC) return;
      cleC = k; classe('ded', racine, 'dedans', dedans);      /* on va mesurer : la page doit déjà être celle de cette vue */
      /*
       * Sa place : au-dessus des chiffres, entre le manche (ou « Centrer ») et les boutons ronds ; en haut, entre l’étape et les boutons ; au poste, entre les
       * montants et la tirette ; tableau ouvert, à la place du compas (le cap passe avec les chiffres), l’avion reste en vue entre les deux.
       * Il se décale plutôt que d’en sortir, passe sur deux lignes s’il le faut, et ne prend que la largeur de son texte.
       */
      var u = borne(ecran.h / 400, 0.88, 1.25), M = ecran.marges, S = E.conseil.style, b = (P.fiche.crans.length > 1 ? 210 : 156) * u + 8, m = R.inclinaison ? 84 * u + 8 : 166 * u + 8, g = R.gaucher ? b : m, d = R.gaucher ? m : b, y, r, bE = E.etape.parentNode.offsetTop + E.etape.offsetHeight, Y = cache.parle ? E.radio.offsetTop + E.radio.offsetHeight : H.couvre ? M.h : E.haut.offsetTop + E.cap.offsetHeight;
      if (H.couvre) { g = serre ? 218 : 246; d = 138; }
      else if (dedans) { g = d = 84 * u + 8; if (R.gaucher) { g = max(g, 136); if (lampe) d = max(d, 141); } else d = max(d, (lampe ? 131 : 60) + 86 * u); if (H.sous) d = max(d, 200 * u + 8); }
      else if (haut && voix) g = max(R.gaucher ? b : 12, bE > Y + 6 ? serre ? 218 : 246 : E.puces.offsetHeight && E.puces.offsetTop + E.puces.offsetHeight + M.h + 10 > Y + 6 ? E.puces.offsetLeft + E.puces.offsetWidth + 20 : 0);
      else if (haut) { g = serre ? 218 : 246; d = droite(u, lampe && !R.gaucher); }
      g += M.g; d = L - M.d - d;
      S.top = '0px'; cale(g, d, L, serre);
      if (dedans && !H.couvre) {
        /* sous le carton d’étape, au-dessus des boutons ronds et du bandeau de panne ; s’il n’y a pas la place, à côté du carton */
        r = Math.ceil(bE + 3 - E.bas.offsetTop);
        var rang = H.carte ? rangee(E.bas.offsetTop + 10) - 4 - E.bas.offsetTop : 999;
        var fond = function () { return min(rang - E.conseil.offsetHeight, H.annonce ? min(8, Math.floor(M.h + H.annonce.py - 3 - E.conseil.offsetHeight - E.bas.offsetTop)) : 6); }, deux = function () { return min(E.conseil.offsetHeight > 46 ? -6 : 0, H.carte ? fond() : 0); };
        if (r > fond()) { g = max(g, M.g + (serre ? 218 : 246)); r = -99; cale(g, d, L, serre); }
        y = voix ? Math.ceil(Y + 2 - E.bas.offsetTop) : -99;
        S.top = min(fond(), max(deux(), r, y)) + 'px'; r = y > fond();
      }
      /* deux lignes, et le bandeau de panne juste à côté : on se range de l’autre côté de lui */
      if (H.annonce && !dedans && !haut && E.bas.offsetTop + E.conseil.offsetTop < M.h + H.annonce.y + (H.annonce.h || 59) + 2) {
        r = H.annonce.x + H.annonce.l + 6; if (R.gaucher) d = min(d, L - M.d - r); else g = max(g, M.g + r);
        if (d - g > 160) cale(g, d, L, serre);
      }
      if (haut) S.setProperty('--ch', Math.round(Y + 8 - E.bas.offsetTop - E.conseil.offsetTop) + 'px');
      bande = { x: L / 2 + (parseFloat(S.left) || 0), l: E.conseil.offsetWidth / 2, y: haut ? Y + 8 : E.bas.offsetTop + E.conseil.offsetTop, h: E.conseil.offsetHeight };
      /* une longue radio passe d’abord, quand il n’y a de place que pour l’un des deux : au poste, ou dehors au-dessus du bandeau de panne, ou tableau ouvert au-dessus de l’axe de l’ILS (posé 53 px au-dessus du tableau) */
      classe('cot', E.conseil, 'tait', voix && (H.couvre ? (cache.ils || P.ils.montre) && Y + 8 + E.conseil.offsetHeight > ecran.h - H.couvre - 65 : dedans ? r : !!H.annonce && Y + 10 + E.conseil.offsetHeight > M.h + H.annonce.y));
    }
    H.texteImage = function (dt) {
      tT += dt; if (tT > 0.1) { tT = 0; H.textes(); }
      if (tR > 0 && !(mot.texte && perche) && (tR -= dt) <= 0) { if (fileR.length) radioSuivante(); else parle(false); }
      if (tA > 0 && (tA -= dt) <= 0) { E.titre.classList.remove('on'); racine.classList.remove('titree'); }
      if (mot.texte) { mot.maj(); if (mot.texte) placeMessage(); }
    };
    /* ---------- radio, annonces, points ---------- */
    /* la radio prend la place du compas le temps de parler : le ciel devant l’avion reste libre */
    function parle(oui) { cache.parle = oui; tGs = 0; E.radio.classList.toggle('on', oui); racine.classList.toggle('parle', oui); }
    function radioSuivante() { var t = fileR.shift(), nom = fileR.shift(); E.radioT.textContent = t; E.radioN.textContent = nom; E.radio.classList.remove('on'); void E.radio.offsetWidth; parle(true); tR = borne(2.4 + t.length * 0.062, 3.6, 10); }
    H.radio = function (t, vite, nom) { if (!t) return; t = dire(t); if (vite) fileR.length = 0; fileR.push(t, nom || ''); if (tR <= 0 || vite) radioSuivante(); };
    /*
     * LES MESSAGES COURTS (js/sim/messages.js) : une ligne, une seule, en haut de l’image ; le milieu reste au paysage. Un message prend la place du précédent, rien
     * ne s’empile, et insister ne le répète pas. H.toast(texte, genre) : '' | 'long' | 'or' | 'rate' | 'mal' | 'aide' pour ce qui arrive, 'refus' | 'geste' | 'etat'
     * pour la réponse à un bouton (qui, lui, dit non à chaque fois : cmd.refuse).
     */
    var PRESSE = /^(largue|arrondi|cisaille|relief|remise|tire|plane|freine)$/, cleM = '', perche = false;
    var mot = GG.sim.messages.creer({
      montre: function (t, g) {
        E.toast.textContent = t; E.toast.className = 'av-toast ' + g; void E.toast.offsetWidth; E.toast.classList.add('neuf');
        cleM = ''; racine.classList.add('message'); placeMessage();
      },
      /* le texte s’en va aussi, une fois fondu : VoiceOver ne lit pas une nouvelle périmée */
      cache: function () { racine.classList.remove('message'); setTimeout(function () { if (!mot.texte) E.toast.textContent = ''; }, 250); }
    });
    H.toast = function (t, genre) { mot.dit(t ? dire(t) : '', genre); };
    H.obei = mot.obei; H.tait = mot.tait; H.confirme = mot.confirme;
    /*
     * Sa place : sous le compas, ou sous la radio tant qu’elle parle ; tout en haut au poste et quand le tableau est ouvert. Entre l’étape et les boutons, au milieu si
     * possible. Un conseil qui presse ou qui porte un bouton reste : le message se range dessous ; un autre s’efface le temps de le lire. Et jamais plus bas que les deux
     * cinquièmes de l’image, ni sur une alarme : il monte alors à la place du compas ou de la radio, dont le temps de parole s’arrête en attendant.
     */
    function placeMessage() {
      var L = ecran.l, M = ecran.marges, S = E.toasts.style, c = E.conseil, al = E.alarme.classList.contains('on'), dedans = K.nom === 'pilote', lampe = ecran.el.classList.contains('voyant'), titre = racine.classList.contains('titree'),
        tient = !!dConseil && !cache.cot && (cache.cof || cache.cobv && !H.couvre || !!P.conseil && PRESSE.test(P.conseil.id)), k = K.nom + H.couvre + (cache.parle ? E.radioT.textContent : '') + lampe + titre + L + '/' + ecran.h + R.gaucher + cleR + '/' + cleC + tient + al, u, y, g, d, a, b, m, h;
      if (k === cleM) return;
      cleM = k; u = borne(ecran.h / 400, 0.88, 1.25);
      d = L - M.d - droite(u, lampe && !R.gaucher);
      a = E.bas.offsetTop + c.offsetTop + (haut ? parseFloat(c.style.getPropertyValue('--ch')) || 0 : 0); b = a + c.offsetHeight;
      function touche() { return !!dConseil && !cache.cot && y < b + 2 && y + h > a - 2; }
      function pose(y0) {
        var e = E.etape.parentNode, p, q, w;
        y = y0; g = y > e.offsetTop + E.etape.offsetHeight + 5 ? M.g + ((H.couvre ? R.inclinaison && !R.gaucher : R.gaucher || R.inclinaison && dedans) ? 84 : 12) : e.offsetLeft + E.etape.offsetWidth + 10;
        S.width = ''; S.left = '0px'; S.maxWidth = Math.floor(d - g) + 'px'; h = E.toasts.offsetHeight;
        if (h > 40) { p = 110; q = d - g; while (q - p > 6) { w = (p + q) / 2; S.width = w + 'px'; if (E.toasts.offsetHeight > h) p = w; else q = w; } S.width = Math.ceil(q) + 'px'; }      /* sur deux lignes, pas plus large que son texte */
      }
      m = M.h + 8; pose(cache.parle ? E.radio.offsetTop + E.radio.offsetHeight + 6 : H.couvre || dedans ? m : E.haut.offsetTop + E.cap.offsetHeight + 7);
      if (tient && touche()) y = b + 6;
      if (y + h > 0.4 * ecran.h || al && y + h > E.alarme.offsetTop - 2 || dedans && titre) { pose(m); if (tient && touche()) y = max(M.h + 2, a - h - 2); }
      perche = y <= m; racine.classList.toggle('perche', perche);
      classe('coq', c, 'couvert', touche());
      S.top = Math.round(y) + 'px'; S.left = Math.round(borne((L - E.toasts.offsetWidth) / 2, g, max(g, d - E.toasts.offsetWidth))) + 'px';
    }
    H.titre = function (petit, gros, s) { E.titre.firstChild.textContent = petit; E.titre.lastChild.innerHTML = esc(gros).replace(/ ([a-zà-ÿ]+-[a-zà-ÿ]+)/g, ' <span>$1</span>'); E.titre.classList.add('on'); racine.classList.add('titree'); tA = s || 3.4; };
    H.neuf = function () { fileR.length = 0; tR = 0; parle(false); E.titre.classList.remove('on'); racine.classList.remove('titree'); mot.neuf(); H.capL = capVu(P.a.cap, P.a); if (H.capL > 270) H.capL -= 360; H.geste(null); H.textes(); };
    H.visible = function (oui) { racine.classList.toggle('cache', !oui); };
    H.el = racine;

    /* ---------- le geste à faire, montré par un doigt qui le mime ---------- */
    var gA = null, gX = 0, gY = 0;
    H.geste = function (g) {
      var id = g ? g.id : null;
      if (id === gA && (!g || abs(g.x - gX) < 2 && abs(g.y - gY) < 2)) return;      /* au changement de vue, le bouton a changé de place */
      if (g) { gX = g.x; gY = g.y; }
      gA = id; racine.classList.toggle('avec-geste', !!g);
      if (!g) return;
      E.geste.className = 'av-geste ' + g.sens + (g.tel ? ' tel' : '');
      E.main.innerHTML = g.tel ? PICS.tel : PICS.main;
      place(E.geste, g.x, g.y);
      E.geste.style.setProperty('--c', (g.course || 46) + 'px');
    };
    H.place = function () { racine.classList.toggle('cartee', H.carte); racine.classList.toggle('realiste', !P.assiste); racine.classList.toggle('gaucher', !!R.gaucher); racine.classList.toggle('penche', !!R.inclinaison); racine.classList.toggle('etroit', ecran.l < 740); racine.classList.toggle('mini', ecran.l < 620); gA = undefined; H.geste(null); cleC = cleM = ''; if (mot.texte) placeMessage(); };
    H.detruire = function () { if (racine.parentNode) racine.parentNode.removeChild(racine); };
    H.place();
    return H;
  }

  /* Où est la commande à montrer ? (repère de l’écran, comme ecran.point) */
  function gesteDe(id, P, cmd, ecran, R) {
    var u = borne(ecran.h / 400, 0.88, 1.25), M = ecran.marges, mx = R.gaucher ? ecran.l - M.d - 104 * u : M.g + 104 * u, my = ecran.h - M.b - 104 * u, tire = R.inverse ? 'haut' : 'bas', pousse = R.inverse ? 'bas' : 'haut', s = null, b;
    function bouton(n) { var e = cmd.el.querySelector('[data-id="' + n + '"]'); if (!e || !e.offsetWidth) return null; return { id: id, sens: n === 'freins' ? 'tenir' : 'appui', x: e.offsetLeft + e.offsetWidth / 2, y: e.offsetTop + e.offsetHeight / 2 }; }
    switch (id) {
      case 'gaz': case 'gaz-eau': case 'remise': case 'redecolle': case 'reduis': case 'ralentis': case 'vire':
        /* le geste dit la même chose que la phrase : « tirez », ou la manette tant qu’elle n’est pas en haut. « Vous n’êtes pas sur la piste », sans suite : on ne repart pas d’ici, rien à montrer */
        if (id === 'redecolle' && P.conseil && !/gaz/.test(P.conseil.txt)) { s = /^Tirez/.test(P.conseil.txt) ? tire : null; break; }
        if (P.c.gaz > 0.95 && (id === 'remise' || id === 'redecolle')) break;
        b = cmd.el.querySelector('.sim-gaz'); return b ? { id: id, sens: id === 'reduis' || id === 'ralentis' || id === 'vire' ? 'bas' : 'haut', x: b.offsetLeft + b.offsetWidth / 2, y: b.offsetTop + b.offsetHeight * 0.5, course: b.offsetHeight * 0.36 } : null;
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
  function panneau(ecran, classe, html, actions, sourd) {
    var d = document.createElement('div'), ne = Date.now();
    d.className = 'sim-panneau ' + classe; d.setAttribute('role', 'dialog'); d.innerHTML = html;
    /* le doigt qui vient d’appuyer sur « Pause » se relève sur le panneau tout juste ouvert, et le navigateur en fait un clic :
       on n’écoute que les appuis commencés ici (ou au clavier, detail = 0). sourd : les ms où l’on n’écoute pas encore, quand la carte s’ouvre toute seule sous un doigt qui pilote */
    var arme = false;
    d.addEventListener('pointerdown', function () { if (Date.now() - ne >= (sourd || 0)) arme = true; });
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
  function segments(nom, titre, choix, actuel, cache) {
    return '<div class="av-regle" data-r="' + nom + '"' + (cache ? ' hidden' : '') + '><span>' + titre + '</span><div class="av-seg" role="group" aria-label="' + titre + '">' + choix.map(function (c) { return '<button type="button" data-a="' + nom + ':' + c[0] + '" aria-pressed="' + (c[0] === actuel) + '" class="' + (c[0] === actuel ? 'on' : '') + '">' + c[1] + '</button>'; }).join('') + '</div></div>';
  }

  /* « Mission 12 », ou l’urgence tirée au sort, qui n’a pas de numéro */
  function numero(q) { return q.jour ? 'Urgence du jour' : q.tirage || !q.n ? 'Urgence surprise' : 'Mission ' + q.n; }
  function outil(a, texte, on) { return '<button type="button" class="av-outil' + (on ? ' on' : '') + '" data-a="' + a + '"' + (on === undefined ? '' : ' aria-pressed="' + !!on + '"') + '>' + texte + '</button>'; }
  function htmlPause(P, K, R, libre, outils, mot) {
    var son = true; try { son = GG.reglages.get('son') !== false; } catch (x) { /* réglage absent */ }
    var obj = (P.mission.objectifs || []).map(function (q) { var v = P.objectif(q.test); return '<li class="' + (v.ok ? 'ok' : '') + '"><i>★</i><span>' + esc(q.txt) + '</span></li>'; }).join('');
    return '<div class="av-pause"><div class="av-pause-g sim-defile"><small>' + esc(mot || (libre ? 'Vol libre' : numero(P.mission))) + '</small><h2>' + esc(libre ? P.versOu() ? 'Vers ' + P.versOu().nom : P.escale ? 'Escale ' + aVille(P.lieu(P.escale)) : P.mission.lieu : P.mission.nom) + '</h2>' + (obj ? '<ul class="av-obj">' + obj + '</ul>' : '') +
      (outils || '') + '</div><div class="av-pause-d sim-defile">' +
      segments('aide', 'Pilotage', [['assiste', 'Assisté'], ['realiste', 'Réaliste']], P.assiste ? 'assiste' : 'realiste') +
      segments('arrondi', 'Aide à l’atterrissage', [['oui', 'Oui'], ['non', 'Non']], R.arrondi === false ? 'non' : 'oui', P.assiste) +
      (P.mission.incassable === undefined ? '' : segments('casse', 'Rupture', [['oui', 'Oui'], ['non', 'Non']], P.mission.incassable ? 'non' : 'oui', P.assiste)) +
      segments('vue', 'Caméra', [['poursuite', 'Dehors'], ['pilote', 'Poste'], ['aile', 'Aile'], ['tour', 'Film']], K.nom) +
      segments('main', 'Commande', [['doigt', 'Au doigt'], ['incline', 'En inclinant']], R.inclinaison ? 'incline' : 'doigt') +
      segments('unites', 'Unités', [['metrique', 'km/h, m'], ['aviation', 'nœuds, ft']], R.unites === 'aviation' ? 'aviation' : 'metrique') +
      segments('qualite', 'Image', [['auto', 'Auto'], ['eco', 'Éco'], ['normale', 'Belle'], ['haute', 'Max']], R.qualite || 'auto') +
      segments('son', 'Sons', [['oui', 'Oui'], ['non', 'Non']], son ? 'oui' : 'non') +
      '</div><div class="av-pause-b"><p class="av-note"></p>' + bouton('reprendre', 'Reprendre', 'jeu') + bouton('recommencer', 'Recommencer') + bouton('quitter', 'Quitter') + '</div></div>';
  }

  function htmlAccident(P, film, dire) {
    var demi = P.peutRevenir(), peut = !demi && P.reprisePossible(), casse = P.mission.incassable === false && (/^(Trop de g|Survitesse)/.test(P.cause || '') || !!P.choc && P.choc.vz < 14 && !/relief/.test(P.cause));
    return '<div class="av-carte-fin av-choc"><small>' + esc(P.mission.nom) + '</small><h2>' + esc(P.cause || 'Accident') + '</h2><p>' + esc((dire || String)(consolation(P))) + '</p><div class="sim-panneau-boutons' + (peut && (casse || film) ? ' deux-rangs' : '') + '">' +
      (demi ? bouton('revenir', 'Faire demi-tour', 'jeu') : '') + (peut ? bouton('passage', P.repriseEnFinale && P.repriseEnFinale() ? 'Reprendre en finale' : 'Reprendre au dernier passage', 'jeu') : '') + bouton('recommencer', 'Recommencer', peut || demi ? '' : 'jeu') + (casse ? bouton('solide', 'Voler sans rupture') : '') + (film ? bouton('film', 'Revoir') : '') + bouton('quitter', 'Quitter') + '</div></div>';
  }
  /* vol libre, au bord de la Côte d’Azur, l’Europe à portée : on demande, on ne coupe pas le vol en deux sans le dire */
  function htmlFrontiere(P) {
    return '<div class="av-carte-fin av-choc"><small>' + esc(P.mission.nom) + '</small><h2>La suite, c’est l’Europe</h2><p>Vous quittez la Côte d’Azur. La grande carte prend le relais\u00a0: quelques secondes, et le vol continue d’ici.</p><div class="sim-panneau-boutons">' +
      bouton('continuer', 'Continuer le vol', 'jeu') + bouton('revenir', 'Faire demi-tour') + bouton('quitter', 'Quitter') + '</div></div>';
  }
  /* le train a cédé : à quelle vitesse, et ce qu’il tient. On sait alors de combien on s’est trompé */
  function chocDePiste(P) { return !!(P.choc && P.choc.vz < 14 && P.piste && P.piste.finale); }          /* un atterrissage raté, pas une montagne ni un piqué */
  function chiffreChoc(P) { return P.choc ? 'Touché à ' + virgule(P.choc.vz, 1) + ESP + 'm/s, le train tient jusqu’à ' + virgule(P.choc.tient, 1) + '. ' : ''; }
  function consolation(P) {
    var t = P.cause || '', UR = GG.sim.urgences, C = P.mission.conseils, q;
    if (/^Trop de g/.test(t)) return 'Tout le monde est sain et sauf. À grande vitesse, un geste trop fort suffit à casser l’avion.';
    /* la phrase de la mission ; ou celle d’ici, quand la mission n’a rien prévu pour cette faute-là : son conseil général parlerait d’autre chose */
    if (C && UR && (C.survitesse || !/^Survitesse/.test(t))) { q = UR.conseilEchec(P.mission, t, P); if (q !== C.defaut || !/a cédé/.test(t) && (P.mission.tirage || !/ventre/.test(t))) return q; }
    if (P.etape && P.etape.type === 'ecoper' && /mer|eau|retourn/i.test(t)) return 'Tout le monde est sain et sauf. Effleurez l’eau presque à plat, et gardez des gaz\u00a0: il faut plus de 120\u00a0km/h pour remplir les soutes.';
    if (/à côté de la piste|autre piste/.test(t)) return 'L’avion est entier, c’est l’essentiel. Alignez-vous plus tôt, et regardez le bout de la piste.';
    if (/l’Europe|région/.test(t)) return 'L’avion va très bien, mais la carte s’arrête là. ' + (P.peutRevenir() ? 'Faites demi-tour\u00a0: le vol continue.' : 'Gardez la côte en vue, et repartez.');
    if (/a cédé/.test(t) || chocDePiste(P)) return 'Tout le monde est sain et sauf. ' + chiffreChoc(P) + (P.assiste ? 'Au-dessus de la piste, gaz au ralenti\u00a0: l’avion se pose tout seul.' : 'Vers ' + (P.F.crans ? 'vingt' : 'cinq') + ' mètres du sol, gaz au ralenti, et relevez doucement le nez.');
    if (/^(Le feu|La fumée|L’équipage)/.test(t)) return 'Tout le monde est sain et sauf. Déroulez la liste d’urgence dès la première alarme, puis posez-vous au plus vite.';
    if (/(touché|heurté) le sol/.test(t)) return 'Tout le monde est sain et sauf. Près du sol, gardez les ailes à plat, et le nez ni trop haut ni trop bas.';
    if (/percuté le sol/.test(t)) return 'Tout le monde est sain et sauf. Près du sol, descendez moins vite\u00a0: redressez plus tôt, et gardez un peu de gaz jusqu’à la piste.';
    if (/mer|eau/i.test(t)) return 'Tout le monde est sain et sauf. Au ras de l’eau, regardez loin devant et gardez un peu de gaz.';
    if (/train|ventre/i.test(t) && P.etape && /^(ecoper|feux|amerrir)$/.test(P.etape.type)) return 'Tout le monde est sain et sauf. La coque ne se pose que sur l’eau\u00a0: au-dessus de la terre, gardez de la hauteur.';
    if (/train|ventre/i.test(t)) return 'Tout le monde est sain et sauf. Sortez le train avant la piste\u00a0: le bouton «\u00a0Train\u00a0», dès que vous la voyez devant vous.';
    if (/vitesse|aile/i.test(t)) return 'Tout le monde est sain et sauf. Trop de vitesse abîme l’avion\u00a0: réduisez les gaz en descente.';
    return 'Tout le monde est sain et sauf. Prenez un peu plus de hauteur, et réessayez.';
  }

  /* la note de l’instructeur : le total, une phrase, puis une barre par critère */
  function htmlNote(n) {
    return '<div class="av-note-at"><div class="av-na-t"><b>' + n.total + '</b><small>sur 100</small></div><div class="av-na-m"><h3>' + esc(n.mention) + '</h3><p>' + esc(n.phrase || '') + '</p></div><ul>' +
      n.lignes.map(function (l) { return '<li><span>' + esc(l.txt) + '</span><b>' + esc(l.valeur) + '</b><i class="' + (l.points >= l.sur * 0.85 ? 'bien' : l.points >= l.sur * 0.5 ? '' : 'mal') + '"><u style="width:' + Math.round(100 * l.points / max(1, l.sur)) + '%"></u></i></li>'; }).join('') + '</ul>' + (n.conseil ? '<p class="av-na-c">' + esc(n.conseil) + '</p>' : '') + '</div>';
  }
  function htmlFin(P, res, bilan, film) {
    var gagne = res.issue === 'gagne', S = P.stat, h = '', k, posee = S.touche !== null && P.etapes.some(function (e) { return e.type === 'atterrir'; });
    for (k = 0; k < 3; k++) h += '<i class="' + (res.etoiles[k] ? 'ok' : bilan && bilan.etoiles && bilan.etoiles[k] ? 'deja' : '') + '" style="--i:' + k + '">★</i>';
    var lignes = res.details.map(function (d, n) { return '<li class="' + (d.ok ? 'ok' : '') + '" style="--i:' + n + '"><i>★</i><span>' + esc(d.txt) + '</span><b>' + esc(d.valeur) + '</b></li>'; }).join('');
    var pose = '';
    if (res.atterrissage) pose = htmlNote(res.atterrissage);
    else if (res.auto) pose = '<div class="av-pose"><h3>Posé par le pilote automatique</h3></div>';
    else if (posee) {
      pose = '<div class="av-pose"><h3>' + esc(P.qualite(S.touche)) + '</h3><dl><div><dt>Toucher</dt><dd>' + virgule(S.touche, 1) + ESP + 'm/s</dd></div><div><dt>Axe</dt><dd>' + (S.axe < 1 ? 'au centre' : Math.round(S.axe) + ESP + 'm') + '</dd></div><div><dt>Distance</dt><dd>' + Math.round(S.zone) + ESP + 'm</dd></div><div><dt>Rebonds</dt><dd>' + (S.rebonds || 'Aucun') + '</dd></div></dl></div>';
    }
    return '<div class="av-fin sim-defile ' + (gagne ? 'gagne' : '') + (res.atterrissage ? ' notee' : '') + '"><div class="av-fin-g"><small>' + numero(P.mission) + ' · ' + esc(P.mission.nom) + (res.realiste ? ' · Réaliste' : '') + '</small><h2>' + (gagne ? 'Mission accomplie' : esc(P.cause || 'Mission interrompue')) + '</h2>' +
      '<div class="av-etoiles">' + h + '</div><div class="av-points"><b data-v="' + res.score + '">0</b> points · ' + montre(res.temps) + '</div>' + (bilan && bilan.record && gagne ? '<div class="av-record">Votre meilleur score</div>' : '') + '</div>' +
      '<div class="av-fin-d"><ul class="av-obj">' + lignes + '</ul>' + (res.atterrissage ? '' : pose) + '</div>' + (res.atterrissage ? pose : '') +
      '<div class="av-fin-b">' + (gagne && bilan && bilan.suivante ? bouton('suivante', 'Mission suivante', 'jeu') : '') + bouton('recommencer', gagne ? 'Rejouer' : 'Réessayer', gagne && bilan && bilan.suivante ? '' : 'jeu') + (!gagne && P.reprisePossible() ? bouton('passage', 'Dernier passage') : '') + (film ? bouton('film', 'Revoir') : '') + bouton('quitter', 'Carte') + '</div></div>';
  }

  /* ================================================================
   * 7. Le bord : tableau de commandes, poste réaliste, ciel vivant, secours, bruits et voix des systèmes
   *    g : { P, m, v, K, H, e, cmd, son, R, mission, donnees, joue, vibre, parle, vivant() }
   *    Tout reste replié et muet tant qu’il ne se passe rien ; dans les trois premières missions, le tableau n’apparaît qu’en cas d’alarme.
   * ================================================================ */
  function creerBord(g) {
    var P = g.P, m = g.m, v = g.v, K = g.K, H = g.H, e = g.e, cmd = g.cmd, R = g.R, mission = g.mission, D = m.decor || {}, joue = g.joue, vibre = g.vibre;
    var B = { tableau: null, poste: null, reel: false }, version = -1, ciel = -1, tCiel = 0, tLent = 9, suivi = null, tenu = 0, secours = null, vuAl = null, tAl = 0, vent = false, poste = false, guide = false, masque = null, temps = 0, piege = '', tPiege = -9;
    var pluies = [], reserve = [], foudres = [{ t: -1 }, { t: -1 }, { t: -1 }, { t: -1 }, { t: -1 }, { t: -1 }], hab = null;
    function dire(t) { if (g.son && t) g.son.dire(H.dire(t)); }
    /* au poste de pilotage, les boutons passent en une rangée sur la vitre, juste au-dessus du tableau de bord : jamais sur un instrument */
    (function () {
      var l = cmd.el.querySelector('[data-id="action"]') ? [['action'], ['volets-'], ['volets+'], ['train', 'freins'], ['aerofreins', 'inverseurs']] : [['train', 'freins'], ['volets-'], ['volets+'], ['aerofreins', 'inverseurs']], x = 88;
      l.forEach(function (ids) { var n = 0; ids.forEach(function (id) { var b = cmd.el.querySelector('[data-id="' + id + '"]'); if (b) { if (id !== 'freins' || cmd.el.querySelector('[data-id="train"]') || ids.length === 1) n++; b.style.setProperty('--p', x); } }); if (n) x += ids[0] === 'action' ? 76 : 62; });
      var fr = cmd.el.querySelector('[data-id="freins"]'); if (fr && !cmd.el.querySelector('[data-id="train"]')) fr.style.setProperty('--p', x);
    })();
    B.ecole = function () { return !!mission.n && mission.n <= 3 && P.assiste; };
    /* l’horloge du bord, en heures : elle avance avec le vol */
    B.heure = function () { return mission.heure + P.h / 3600; };

    /* ce que le tableau demande pour la route et l’approche. En Europe : le plan du joueur, les pistes d’ici et la base ; l’itinéraire de la Côte d’Azur n’y vaut que chez nous */
    var NAVI = {
      plan: function () { return P.demo && P.demo.plan || P.route() || (mission.libre && !(m.europe && (m.origine.x || m.origine.z)) ? P.itineraire('sud') : null); },
      piste: function () { return P.pisteCommode(); }
    };
    if (P.europe) {
      NAVI.base = m.base; NAVI.pistes = function () { return m.pistes; }; NAVI.choisi = P.voulue; NAVI.choisir = P.choisirIls; NAVI.approcher = g.aller;
      NAVI.suivre = P.laisser; NAVI.suivi = function () { return P.suivi; }; NAVI.arrivee = P.arrivee; NAVI.heure = B.heure; NAVI.vent = P.vent; if (avecCarte(P)) NAVI.carte = g.carte;
    }
    /* ce que montre l’écran de navigation du poste (c.naviguer le relit à chaque dessin) */
    var ECRAN = P.europe ? { origine: m.origine, base: m.base, pistes: m.pistes, points: [], k: 0, suivant: null, ils: null, destination: null, depart: null, heure: mission.heure } : null, but = null;
    function majNavigation() {
      var q = P.pisteDepart, w = P.voulue();
      ECRAN.points = P.vol ? P.vol.points : []; ECRAN.k = P.suivi ? P.suivi.i : 0; ECRAN.suivant = P.suivi; ECRAN.ils = w; ECRAN.destination = P.destination;
      ECRAN.depart = q ? { piste: q.id, sens: q.nom } : null; ECRAN.heure = B.heure();
      if (w !== but) { but = w; if (D.arrivee) D.arrivee(w); }      /* sa rampe s’allume, même là où il n’y en a pas d’ordinaire */
    }
    if (P.europe && D.avion) D.avion({ vise: P.F.vise, roues: V_REPOS[mission.avion] });

    /* ---------- le tableau de commandes ---------- */
    if (GG.sim.console && (P.systemes || P.pilote)) {
      B.tableau = GG.sim.console.creer({
        ecran: e, avion: mission.avion, systemes: P.systemes, pilote: P.pilote, meteo: P.meteo, unites: R.unites === 'aviation' ? 'aviation' : 'metrique', reglages: R, sons: g.son, nuit: m.nuit, consignes: P.c, surCommande: surCommande, surMot: function (t) { H.toast(t, 'refus'); },
        navigation: NAVI
      });
      B.tableau.regler({ nuit: m.nuit, assistance: P.assiste ? 'assiste' : 'realiste' });
    }
    /* ce que le joueur touche au tableau et qui revient au modèle de vol */
    function surCommande(cle, x, ok) {
      if (!g.vivant() || P.phase !== 'vol') return;
      switch (cle) {
        case 'gaz': cmd.gaz(x); break;
        case 'volets': if (!P.auPilote()) P.poseVolets(x); break;
        case 'aerofreins': if (!P.auPilote()) P.poseAerofreins(x); break;
        case 'train': if (!P.auPilote()) P.poseTrain(x); break;
        case 'inverseurs': P.poseInverseurs(x); break;
        case 'sonnerie': joue('sonnerie', { volume: 0.7 }); break;
        default: if (ok) { H.obei(); if (P.U) P.U.geste(cle, x); }
      }
    }
    /* une commande venue d’ailleurs que du tableau : le bouton « Faire », un doigt sur le poste de pilotage */
    B.commande = function (cle, x) {
      var S = P.systemes, ok = S ? S.commande(cle, x) !== false : false;
      if (ok) { H.obei(); if (P.U) P.U.geste(cle, S.lire(cle)); joue('cran', { volume: 0.7 }); vibre('light'); } else { H.toast(S && S.refus || 'Sans effet pour le moment', 'refus'); vibre('warning'); }
      return ok;
    };
    /* le geste à faire maintenant, s’il se fait au tableau : on le montre, puis on le fait */
    B.suivant = function () { var q = P.U ? P.U.suivant() : P.systemes && P.systemes.suivante ? P.systemes.suivante() : null; return q && q.cle ? q : null; };
    B.aider = function () {
      var q, S = P.pilote;
      if (S && S.etat.engage) { S.engager(false, P.a); return; }
      if (P.etape && P.etape.type === 'automate' && B.tableau) { B.tableau.ouvrir('pilote'); return; }
      q = B.suivant(); if (!q) return;
      if (!B.tableau || B.tableau.ouvert) B.commande(q.cle, q.valeur); else B.tableau.montrer(q.cle);
    };
    B.bouton = function () {
      var S = P.pilote, U = P.U, ty = P.etape ? P.etape.type : '';
      if (P.phase !== 'vol') return '';
      if (S && S.etat.engage) return 'Reprendre';
      if (ty === 'automate' && B.tableau && B.tableau.ouvert !== 'pilote') return 'Montrer';
      if (P.assiste && (ty === 'procedure' && U && U.suivant() || P.froid && P.conseil && P.conseil.id === 'froid' && B.suivant())) return B.tableau && !B.tableau.ouvert ? 'Montrer' : 'Faire';
      return '';
    };

    /* ---------- la manette suit l’automanette, et la main reprend la main ---------- */
    B.avant = function (k) {
      k.gazTenus = false;
      if (!P.gazPilote || suivi === null) return;
      if (tenu <= 0 && abs(k.gaz - suivi) < 0.04) k.gazTenus = true; else if (abs(k.gaz - suivi) >= 0.04) tenu = 0.6;
    };
    B.apres = function (dt) {
      if (!P.gazPilote) { suivi = null; tenu = 0; return; }
      if (tenu > 0) { tenu -= dt; suivi = cmd.gaz(); return; }
      suivi = cmd.gaz(P.c.gaz);
    };

    /* ---------- le poste réaliste (GG.sim.cockpit) : il prend la place de l’habitacle simple dès qu’il est chargé ---------- */
    B.charger = function (donnees) {
      var C = GG.sim.cockpit;
      hab = v.habitacle;
      if (!C || !C.creer || !C.habitacle || !hab || !donnees || !donnees.cockpit) return Promise.resolve(false);
      return Promise.resolve().then(function () {
        return C.creer(mission.avion, { THREE: THREE, monde: m, renderer: e.renderer, donnees: donnees.cockpit, qualite: e.qualite, unites: R.unites === 'aviation' ? 'aviation' : 'metrique' });
      }).then(function (c) {
        if (!g.vivant()) { c.detruire(); return false; }
        var h = C.habitacle(c, v.camera), vieux = hab.groupe;
        /* sous un ciel sans soleil (orage au crépuscule), sa carte d’ombre n’est jamais dessinée : on la réserve d’avance, sinon le tableau de bord ne s’affiche pas */
        h.groupe.traverse(function (q) { var u = q.material && q.material.uniforms, t = u && u.tOmbre && u.tOmbre.value; if (t && t.isDepthTexture && !t.version) t.needsUpdate = true; });
        h.groupe.visible = true; v.cockpit.add(h.groupe); v.cockpit.remove(vieux);      /* sortir de la scène suffit : l’habitacle simple rend alors sa mémoire */
        hab.groupe = h.groupe; hab.triangles = h.triangles; hab.unites = h.unites;
        /* ses leviers suivent les commandes demandées (volets, train, écope, frein de parc) ; le film, lui, apporte les siennes */
        hab.maj = function (a, dt) { var moi = a === P.a; h.systemes = a && a.systemes || null; h.pilote = B.film ? null : P.pilote; h.guide = B.film ? null : B.guide(); if (moi) { a.commandes = P.c; a.freinParc = a.auSol && (P.parc || P.enVol === 0 && a.vsol < 1.5 && P.c.freins > 0.9); } h.maj(a, dt); if (moi) a.commandes = null; };
        K.poste(h.camera.pilote); B.poste = c; B.reel = true; B.camera = h.camera;
        if (ECRAN && c.naviguer) { majNavigation(); c.naviguer(ECRAN); }
        return true;
      }).then(null, function (x) { if (x && x.message !== 'absent' && root.console) root.console.info('Poste simple', x && x.message); return false; });
    };
    /* un doigt sur un bouton du poste : il s’enfonce, et il agit. Les commandes sous capot demandent deux touches */
    var rayon = { origin: new THREE.Vector3(), direction: new THREE.Vector3() }, LUM = { 'lum.tableau': 'tableau', 'lum.plafond': 'plafond', 'lum.ecrans': 'ecrans' }, lum = { tableau: 1, plafond: 1, ecrans: 1 };
    B.toucher = function (x, y) {
      var c = B.poste, cle, S = P.systemes, l, i, k, q, A = P.pilote;
      if (!c || K.nom !== 'pilote' || P.phase !== 'vol' || B.ecole()) return null;
      rayon.direction.set(x / e.l * 2 - 1, 1 - y / e.h * 2, 0.5).unproject(K.cam); rayon.origin.setFromMatrixPosition(K.cam.matrixWorld); rayon.direction.sub(rayon.origin).normalize();
      cle = c.toucher(rayon); if (!cle || /gaz$|^manche|^volant|^pedale|^voy/.test(cle)) return null;     /* la manette et le manche ont déjà leur place sous les pouces */
      c.appuyer(cle); joue('declic'); vibre('light');
      if (/^nd\./.test(cle)) return cle;               /* l’échelle de l’écran de navigation : le poste s’en charge */
      if (LUM[cle]) { q = LUM[cle]; lum[q] = lum[q] > 0.8 ? 0.45 : lum[q] > 0.3 ? 0.12 : 1; i = {}; i[q] = lum[q]; c.lumieres(i); return cle; }
      if (/^(train|volets|aerofreins)$/.test(cle) && P.auPilote()) return cle;
      if (cle === 'train') P.poseTrain(!P.c.train);
      else if (cle === 'volets') { l = P.fiche.crans; P.poseVolets(l[(P.cran + 1) % l.length]); }
      else if (cle === 'largage' || cle === 'fumee') P.largue();
      else if (cle === 'ecope') P.poseEcope(!P.c.ecope);
      else if (cle === 'aerofreins') P.poseAerofreins(P.c.aerofreins > 0.5 ? 0 : 1);
      else if (/^inverseur\d/.test(cle)) P.poseInverseurs(!P.c.inverseurs);
      else if (cle === 'frein.parc') P.poseParc(!P.a.freinParc);
      else if (/^pa\./.test(cle)) {
        if (!A) return cle;
        if (cle === 'pa.tenue' || cle === 'pa.manette') { if (!A.engager(!A.etat.engage, P.a)) H.toast(A.refus || '', 'refus'); }
        else if (cle === 'pa.approche') { A.mode({ approche: A.modes && A.modes.approche ? null : P.pisteCommode() }); if (A.refus) H.toast(A.refus, 'refus'); }
        else if (B.tableau) B.tableau.ouvrir('pilote');
      } else {
        l = S && S.cles ? S.cles() : [];
        for (i = 0; i < l.length; i++) if (l[i].cle === cle) {
          /* sous capot, ou qui couperait un moteur en marche : deux touches */
          if ((l[i].type === 'garde' || /robinet$/.test(cle) && S.lire(cle) !== false) && (piege !== cle || temps - tPiege > 5)) { piege = cle; tPiege = temps; H.toast(l[i].nom + ESP + ': touchez encore', 'long'); return cle; }
          piege = ''; H.confirme();
          if (l[i].type === 'rotatif') { q = l[i].etats; for (k = 0; k < q.length && q[k].valeur !== S.lire(cle); k++) { /* on cherche la position actuelle */ } q = q[(k + 1) % q.length]; if (B.commande(cle, q.valeur)) H.toast(l[i].nom + ESP + ': ' + q.nom, 'etat'); return cle; }
          if (!B.commande(cle)) { piege = cle; tPiege = temps; }      /* elle refuse : on a déjà confirmé, la question ne revient pas à chaque touche */
          return cle;
        }
        if (cle === 'alarme.acquit' && S) S.commande(cle, true); else if (/^essuie/.test(cle)) c.regler('essuie-glace', c.valeur('essuie-glace') > 0.7 ? 0 : c.valeur('essuie-glace') > 0.2 ? 1 : 0.5); else if (!/^inverseur|feu$/.test(cle)) c.regler(cle, c.valeur(cle) ? 0 : 1);
      }
      return cle;
    };

    /* ---------- le directeur de vol ---------- */
    B.guide = function () {
      var q;
      if (!P.pilote || P.phase !== 'vol' || P.a.auSol || R.directeur === false || B.ecole()) return null;
      q = P.guide(); return q && q.actif ? q : null;
    };

    /* ---------- le ciel vivant ---------- */
    function majCiel(dt) {
      var T = P.meteo, k, q, n, o, u;
      if (!T) return;
      P.dansNuage = K.nom === 'pilote' ? D.dansNuage : undefined;
      tCiel += dt;
      if (T.versionMonde !== ciel && tCiel > 1) { ciel = T.versionMonde; tCiel = 0; m.meteo(T.monde); }
      while (T.eclairs.length) {
        q = T.eclairs.shift(); if (D.eclair) D.eclair(q);
        if (q.distance < 15000) for (k = 0; k < foudres.length; k++) if (foudres[k].t < 0) { foudres[k].t = q.delai; foudres[k].d = q.distance; break; }
      }
      for (k = 0; k < foudres.length; k++) if (foudres[k].t >= 0 && (foudres[k].t -= dt) < 0) { foudres[k].t = -1; joue('tonnerre', { volume: borne(1.35 * Math.exp(-foudres[k].d / 4200), 0.07, 1.2), hauteur: 0.78 + 0.4 * Math.exp(-foudres[k].d / 1800) }); if (foudres[k].d < 1200) vibre('heavy'); }
      if (tLent < 0.5 || !D.rideaux || !(T.cellules.length || T.rafales.length || pluies.length)) return;
      n = 0;
      for (k = 0; k < T.cellules.length; k++) { q = T.cellules[k]; if (q.vie > 0.03) { o = rideau(n++); o.x = q.cx; o.z = q.cz; o.rayon = q.rayon * 0.8; o.force = q.vie; o.rafale = 0; } }
      for (k = 0; k < T.rafales.length; k++) { q = T.rafales[k]; u = (T.temps - q.debut) / q.duree; if (u > 0 && u < 1) { o = rideau(n++); o.x = q.x + q.vx * (T.temps - q.debut); o.z = q.z + q.vz * (T.temps - q.debut); o.rayon = q.rayon * 0.62; o.force = 0.5 * lisse(0, 0.12, u) * lisse(1, 0.75, u); o.rafale = 0.9; } }
      pluies.length = n; D.rideaux(pluies);
    }
    function rideau(n) { if (!reserve[n]) reserve[n] = { x: 0, z: 0, rayon: 900, force: 0, base: 900, rafale: 0 }; reserve[n].base = P.meteo.config.base; return (pluies[n] = reserve[n]); }

    /* ---------- pompiers et ambulances : dès que le cas est grave et que l’on sait où l’on se pose ---------- */
    function majSecours() {
      var S = P.systemes, q = P.piste && P.piste.s, a = P.a, k, feu = false, M2 = S && S.etat.moteurs;
      if (!S || !D.secours || mission.demo) return;
      if (!secours && q && P.piste.d < 12000 && P.enVol > 0 && (S.lire('detresse') === true || S.pannes.some(function (p) { return p.gravite >= 4; }))) secours = D.secours(P.europe ? q : q.nom, true);
      if (secours) { for (k = 0; M2 && k < M2.length; k++) if (M2[k].feu) feu = true; if (S.etat.freins && S.etat.freins.temperature && max(S.etat.freins.temperature[0], S.etat.freins.temperature[1]) > 620) feu = true; if (a.auSol && a.vsol < 4 && (feu || a.casse)) secours.arroser(true); }
    }

    /* ---------- les événements des systèmes et du pilote automatique : ce qu’on entend, ce qu’on lit ---------- */
    var ORD = ['', ' 1', ' 2', ' 3', ' 4'];
    B.systeme = function (q) {
      var d = q.d, n = P.a.regimes && P.a.regimes.length > 1 ? ORD[d.moteur] || '' : '';
      switch (q.quoi) {
        case 'feu': joue('explosion', { volume: 0.3, hauteur: 1.3 }); joue('sonnerie', { delai: 0.5 }); vibre('error'); break;
        case 'feu-eteint': joue('etape', { volume: 0.7 }); vibre('success'); H.toast('Feu éteint', 'or'); break;
        case 'extincteur': joue('vapeur', { volume: 0.6 }); break;
        case 'pompage': joue('explosion', { volume: 0.45, hauteur: 1.7 }); vibre('heavy'); break;
        case 'moteur-arrete': joue('choc', { volume: 0.22, hauteur: 0.7 }); break;
        case 'demarre': if (P.temps > 0.5 || P.froid) { joue('etape', { volume: 0.5 }); H.toast('Moteur' + n + ' en marche'); } break;
        case 'dommage': joue('choc', { volume: 0.6 }); vibre('heavy'); break;
        case 'oiseaux': joue('choc', { volume: 0.7, hauteur: 1.5 }); vibre('heavy'); H.toast('Choc d’oiseaux', 'mal'); break;
        case 'pneu': joue('explosion', { volume: 0.5, hauteur: 1.9 }); vibre('heavy'); H.toast('Pneu éclaté', 'mal'); break;
        case 'decompression': joue('explosion', { volume: 0.8, hauteur: 1.2 }); joue('vapeur', { volume: 0.9, delai: 0.1 }); vibre('error'); break;
        case 'masques': joue('verrou'); break;
        case 'vitre': joue('choc', { volume: 0.4, hauteur: 2.2 }); break;
        case 'noir': joue('verrou', { hauteur: 0.7 }); break;
        case 'eolienne': joue('verrou'); break;
        case 'vidange': joue(d.actif ? 'eau' : 'declic', { volume: 0.35 }); break;
        case 'cabine': joue('gong'); H.toast('Cabine prévenue', 'geste'); break;
        case 'detresse': joue('radio'); H.toast('Détresse déclarée', 'long'); break;
        case 'voix': dire(d.texte); break;
        case 'procedure': if (d.finie) joue('etape', { volume: 0.45 }); break;
      }
    };
    B.pilote = function (q) {
      var d = q.d;
      switch (q.quoi) {
        case 'engage': joue('declic'); joue('bip', { hauteur: 1.3, volume: 0.35, delai: 0.08 }); H.obei(); H.tait(/ilote automatique coupé|repris les commandes/); break;      /* le bandeau « Pilote automatique engagé » et la pastille le disent déjà */
        case 'debraye':
          for (var k = 0; k < 3; k++) joue('bip', { hauteur: k % 2 ? 1.5 : 1.12, volume: 0.6, delai: k * 0.17 });
          vibre('medium'); H.tait(/automatique s’en charge/); H.toast(d.raison || 'À vous les commandes', /^Pilote automatique coupé/.test(d.raison || '') ? 'geste' : /^Vous avez repris|au sol|arrêté|sur l’eau|décision/.test(d.raison || '') ? 'long' : 'mal');
          /* le téléphone a pu bouger pendant qu’il volait. S’il rend la main sans qu’on l’ait prise en penchant, la position du moment devient le neutre */
          if (cmd.penche() && !/^Vous avez repris/.test(d.raison || '')) cmd.calibrer();
          break;
        case 'capture': case 'arme': joue('bip', { hauteur: 1.6, volume: 0.2 }); break;
        /* en Europe, ce qu’il décide seul se lit dans son bandeau : un bip pour lever les yeux, et jamais la même phrase deux fois à l’écran */
        case 'tour': case 'nouvelle-approche': case 'fin': if (P.europe) joue('bip', { hauteur: 1.2, volume: 0.35 }); break;
        case 'refus': if (P.europe) { joue('bip', { hauteur: 0.8, volume: 0.4 }); if (!P.pilote.etat.engage || P.pilote.etat.message.indexOf(d.txt)) H.toast(d.txt, 'mal'); } break;
        case 'remise': if (P.europe) joue('bip', { hauteur: 0.8, volume: 0.4 }); else H.toast('Remise des gaz'); break;
        case 'pose': case 'arret': break;
      }
    };

    /* ---------- à chaque image ---------- */
    B.maj = function (dt) {
      var S = P.systemes, al, C, cache;
      temps += dt; tLent += dt;
      if (P.versionPieces !== version) B.rebrancher();
      if (B.tableau && guide !== !!B.bouton()) { guide = !guide; B.tableau.el.classList.toggle('guide', guide); }     /* un seul conseil à la fois : le bandeau, ou l’alerte */
      if (poste !== (K.nom === 'pilote')) { poste = K.nom === 'pilote'; cmd.el.classList.toggle('au-poste', poste); if (B.tableau) B.tableau.el.classList.toggle('au-poste', poste); }
      majCiel(dt);
      if (tLent >= 0.5) { tLent = 0; majSecours(); if (ECRAN) majNavigation(); }
      if (S) {
        al = P.phase === 'vol' ? S.alarme : null;
        if (al !== vuAl) { if (al === 'alarme') { joue('alarme', { volume: 0.8 }); vibre('error'); } else if (al === 'alerte' && vuAl !== 'alarme') { joue('gong', { volume: 0.8 }); vibre('warning'); } vuAl = al; tAl = 0; }
        else if (al === 'alarme' && (tAl += dt) > 6) { tAl = 0; joue('alarme', { volume: 0.5 }); }
      }
      C = P.cisaillement; al = !!(C && C.alerte && P.phase === 'vol' && !P.a.auSol && P.a.hauteur < 500);
      if (al !== vent) { vent = al; if (al) { dire('Cisaillement de vent, cisaillement de vent'); joue('alarme', { volume: 0.7 }); vibre('error'); } }
      if (B.tableau) {
        cache = !!(g.cache() || B.ecole() && !(S && (S.alarme || S.alertes.some(grave))));
        if (cache !== masque) { masque = cache; B.tableau.visible(!cache); if (cache && B.tableau.ouvert) B.tableau.ouvrir(null); }
        if (!cache) B.tableau.maj(P.a, dt);
        H.couvre = B.tableau.hauteur; K.couvre = H.couvre / e.h; H.annonce = !cache && !guide && !H.couvre && B.tableau.annonce || false;
      }
    };
    function grave(q) { return q.niveau !== 'info'; }
    /* quelque chose réclame le pilote : une panne, le relief, la vitesse, le vent */
    B.alerte = function () { var S = P.systemes; return !!(P.alarme || vent || S && (S.alarme || S.alertes.some(grave))); };
    /* l’origine du monde a glissé : les rideaux de pluie seront reposés dans la même image */
    B.deplacer = function (dx, dz) { tLent = 9; if (B.poste && B.poste.deplacer) B.poste.deplacer(dx, dz); };
    B.rebrancher = function () {
      version = P.versionPieces; ciel = P.meteo ? P.meteo.versionMonde : -1; tCiel = 0;
      if (B.tableau) B.tableau.brancher({ systemes: P.systemes, pilote: P.pilote, meteo: P.meteo, consignes: P.c });
    };
    /* nouveau départ : on renvoie les pompiers, on oublie les coups de tonnerre en route */
    B.neuf = function () {
      if (D.secours) D.secours(null); secours = null; vuAl = null; vent = false; suivi = null; tenu = 0; tLent = 9; foudres.forEach(function (f) { f.t = -1; });
      if (D.rideaux && pluies.length) { pluies.length = 0; D.rideaux(pluies); }
      if (D.effacerTraces) D.effacerTraces();
      if (B.tableau && B.tableau.ouvert) B.tableau.ouvrir(null);
    };
    B.masquer = function () { masque = null; if (B.tableau && B.tableau.ouvert) B.tableau.ouvrir(null); };
    B.pluie = function () { var T = P.meteo; return T ? T.pluie(P.a.x, P.a.z) : m.meteo() && m.meteo().pluie || 0; };
    B.regler = function (r) { if (B.tableau) B.tableau.regler(r); if (r.unites && hab && hab.unites) hab.unites(r.unites); };
    B.detruire = function () { if (B.tableau) B.tableau.detruire(); if (B.poste) B.poste.detruire(); };
    return B;
  }

  /* ================================================================
   * 8. Le film : revoir son vol au ralenti, sous neuf angles (GG.sim.ralenti)
   *    On enregistre sans arrêt les trois dernières minutes ; on regarde quand on veut (pause, accident, bilan), et l’on quitte d’un geste.
   * ================================================================ */
  var VITESSES = [['Cinéma', 1, true], ['×\u00a01', 1, false], ['×\u00a0½', 0.5, false], ['×\u00a0¼', 0.25, false], ['×\u00a02', 2, false], ['Arrière', -1, false]];
  function creerFilm(g) {
    var P = g.P, m = g.m, v = g.v, K = g.K, e = g.e, RA = GG.sim.ralenti, D = m.decor || {};
    if (!RA) return null;
    var F = { actif: false }, R = RA.creer({ secondes: 180, monde: { hauteur: m.hauteur, obstacle: m.obstacle }, cameras: v.camera }), L = R.lecteur, E = {}, C = {}, el = null, fin = null, allure = 0, calme = 0, vu = '', nomPlan = '', part = -1, icone = null, numero = -1, tAvant = 0, dernier = 0, x0 = 0, bougeP = false;
    F.r = R;
    if (m.europe) R.deplacer(m.origine.x, m.origine.z);          /* les tours de contrôle qu’il connaît sont celles de Nice et de Cannes, dans le repère de chez nous */
    F.noter = function () { R.noter(P.a, P.systemes, P.h, P.fumee); };
    F.dispo = function () { return R.duree > 3; };
    F.vider = function () { R.vider(); };
    /* où commencer : un peu avant le dernier moment fort, sinon les trente dernières secondes */
    function debut(quoi) {
      var l = R.evenements, k, t = R.fin - 30;
      for (k = l.length - 1; k >= 0; k--) if (quoi === 'pose' ? /^(touche|amerrissage)$/.test(l[k].t) : quoi === 'choc' ? l[k].t === 'casse' : false) { t = l[k].temps - (quoi === 'choc' ? 9 : 14); break; }
      return max(R.debut, t);
    }
    function minutes(s) { return montre(max(0, s)); }
    F.ouvrir = function (quoi, surFin) {
      if (F.actif || !F.dispo()) return false;
      if (m.europe && D.tours) R.tours(D.tours());
      if (g.oeil()) { R.cameras = { poursuite: v.camera.poursuite, aile: v.camera.aile, moteur: v.camera.moteur, pilote: g.oeil() }; R.preparer(); }     /* le poste réaliste a son propre œil */
      F.actif = true; fin = surFin; calme = 0; part = -1; icone = null; vu = ''; numero = -1; nomPlan = ''; allure = 0;
      el = document.createElement('div'); el.className = 'av-film';
      el.innerHTML = '<div class="av-film-n"></div><div class="av-film-h"><button type="button" class="av-film-x" data-f="quitter">' + pic('<path d="M6 6l12 12M18 6L6 18"/>', 2.6) + '<span>Quitter</span></button><b class="av-film-t"></b></div>' +
        '<div class="av-film-b"><div class="av-film-plans" role="group" aria-label="Caméras">' + RA.PLANS.map(function (p) { return '<button type="button" data-f="plan:' + p.id + '" aria-pressed="' + (p.id === 'auto') + '">' + esc(p.nom) + '</button>'; }).join('') + '</div>' +
        '<div class="av-film-l"><button type="button" class="av-film-j" data-f="jouer" aria-label="Lecture"></button><div class="av-film-c" role="slider" tabindex="0" aria-label="Position dans le film" aria-valuemin="0" aria-valuemax="100"><u></u><i></i><em></em></div><span class="av-film-s"></span><button type="button" class="av-film-v" data-f="vitesse"></button></div></div>';
      e.el.appendChild(el);
      var piste = el.querySelector('.av-film-c'), l = R.evenements, h = '', k;
      for (k = 0; k < l.length; k++) if (l[k].poids >= 0.4) h += '<s style="left:' + ((l[k].temps - R.debut) / max(1, R.duree) * 100).toFixed(2) + '%" title="' + esc(l[k].txt || '') + '"></s>';
      el.querySelector('.av-film-c u').innerHTML = h;
      F.piste = piste; F.plein = piste.querySelector('i'); F.tete = piste.querySelector('em'); F.jouer = el.querySelector('.av-film-j'); F.titre = el.querySelector('.av-film-t'); F.nom = el.querySelector('.av-film-n'); F.temps = el.querySelector('.av-film-s'); F.vit = el.querySelector('.av-film-v');
      el.addEventListener('click', function (ev) { var b = ev.target.closest ? ev.target.closest('[data-f]') : null; calme = 0; if (b) agir(b.getAttribute('data-f'), b); });
      el.addEventListener('pointerdown', function () { calme = 0; if (e.enPause) e.pause(false); });
      function va(ev) { var x = e.point(ev).x, n = piste; while (n && n !== e.el) { x -= n.offsetLeft; n = n.offsetParent; } L.part(borne(x / max(1, piste.offsetWidth), 0, 1)); calme = 0; }
      piste.addEventListener('pointerdown', function (ev) { bougeP = true; x0 = L.marche; L.pause(); try { piste.setPointerCapture(ev.pointerId); } catch (z) { /* sans capture */ } va(ev); });
      piste.addEventListener('pointermove', function (ev) { if (bougeP) va(ev); });
      function lache() { if (bougeP) { bougeP = false; if (x0) L.jouer(); } }
      piste.addEventListener('pointerup', lache); piste.addEventListener('pointercancel', lache);
      piste.addEventListener('keydown', function (ev) { var s = ev.key === 'ArrowLeft' ? -2 : ev.key === 'ArrowRight' ? 2 : 0; if (s) { L.aller(L.temps + s); ev.preventDefault(); ev.stopPropagation(); } });
      L.plan = 'auto'; vite(0); L.aller(debut(quoi)); L.jouer(); dernier = L.temps;
      if (g.objets) g.objets(false);
      return true;
    };
    function vite(k) { allure = k; L.cinema = VITESSES[k][2]; L.vitesse = VITESSES[k][1]; F.vit.textContent = VITESSES[k][0]; F.vit.setAttribute('aria-label', 'Vitesse' + ESP + ': ' + VITESSES[k][0]); }
    function agir(q, b) {
      var k, l;
      try { GG.sfx.play('tap'); GG.haptic('light'); } catch (x) { /* sans son */ }
      if (q === 'quitter') { F.fermer(); return; }
      if (q === 'jouer') { if (L.marche) L.pause(); else L.jouer(); return; }
      if (q === 'vitesse') { vite((allure + 1) % VITESSES.length); if (!L.marche) L.jouer(); return; }
      L.plan = q.slice(5); l = b.parentNode.children;
      for (k = 0; k < l.length; k++) l[k].setAttribute('aria-pressed', String(l[k] === b));
    }
    F.calme = function () { return calme > 3.4; };
    F.montrer = function (oui) { calme = oui || F.calme() ? 0 : 9; };          /* un doigt sur l’image : les commandes viennent ou s’en vont */
    /* une image du film */
    F.image = function (dt) {
      var r = e.renderer, t = L.maj(dt), dt2 = dt * abs(L.elan), q = R.lire(t, E), c = R.camera(t, L.plan, C), dedans = c.vue === 'pilote', k;
      if (vu !== c.vue) { vu = c.vue; v.vue(dedans ? 'pilote' : 'dehors'); }
      /* ce que l’enregistrement ne contient pas : l’explosion d’un accident */
      if (t > dernier) for (k = 0; k < R.evenements.length; k++) { var ev = R.evenements[k], eau; if (ev.t === 'casse' && ev.temps > dernier && ev.temps <= t) { eau = niveauEau(m, ev.x, ev.z); if (eau !== null && ev.y - eau < 12) D.eclabousse(ev.x, ev.z, 3, eau); else D.explosion(ev.x, ev.y, ev.z); } }
      dernier = t;
      v.fumeeVoltige(!!q.fumee); v.maj(q, dt2); R.poser(K.cam, c); m.maj(dt, K.cam, q);
      if (dedans) v.rendre(r, m.scene || g.scene, K.cam, c.proche, K.loin); else r.render(m.scene || g.scene, K.cam);
      F.etat = q; F.vue = c;
      if (c.numero !== numero) { numero = c.numero; for (k = 0; k < RA.PLANS.length; k++) if (RA.PLANS[k].id === c.plan) nomPlan = RA.PLANS[k].nom; F.nom.textContent = nomPlan; }
      calme += L.marche && !bougeP ? dt : 0;
      k = F.calme(); if (el.k !== k) { el.k = k; el.classList.toggle('calme', k); }
      if (icone !== L.marche) { icone = L.marche; F.jouer.innerHTML = pic(icone ? '<path d="M8 5v14M16 5v14"/>' : '<path d="M8 5l11 7-11 7z" fill="currentColor"/>', icone ? 3.4 : 2); F.jouer.setAttribute('aria-label', icone ? 'Pause' : 'Lecture'); if (!icone) calme = 0; }
      k = L.part();
      if (abs(k - part) > 0.0012) { part = k; F.plein.style.transform = 'scaleX(' + k.toFixed(4) + ')'; F.tete.style.left = (k * 100).toFixed(2) + '%'; }
      tAvant += dt;
      if (tAvant > 0.2) { tAvant = 0; F.temps.textContent = minutes(L.temps - R.debut) + ' / ' + minutes(R.duree); F.piste.setAttribute('aria-valuenow', String(Math.round(k * 100))); F.titre.textContent = 'Votre vol, ' + (L.elan < 0 ? 'en arrière' : abs(L.elan) > 0.02 && abs(L.elan) < 0.9 ? 'au ralenti' : 'en images'); }
    };
    F.fermer = function () {
      if (!F.actif) return;
      F.actif = false; L.pause(); if (el && el.parentNode) el.parentNode.removeChild(el); el = null;
      v.fumeeVoltige(!!P.fumee); K.choisir(K.nom); v.maj(P.a, 0);
      if (g.objets) g.objets(true);
      var f = fin; fin = null; if (f) f();
    };
    F.detruire = function () { fin = null; F.actif = false; if (el && el.parentNode) el.parentNode.removeChild(el); el = null; R.vider(); };
    return F;
  }


  /* ================================================================
   * 8 bis. La carte en vol (docs/EUROPE.md, § 5.9) : tout l’écran, par-dessus l’image
   *    Toucher un aéroport ouvre sa fiche : l’ILS de chaque bout de piste, et « Y aller ». Piloté à la main, le vol attend dessous ; sous pilote
   *    automatique il continue, et la barre du bas règle la vitesse du temps.
   *    g : { P, m, e, trace, distance(m), aller(ref), laisser(), allure(n), allureDe(), passable(), passer(), fermer() } ; aller et laisser rendent
   *    vrai ou le refus, allure et passer '' ou le refus.
   * ================================================================ */
  var ALLURES = [1, 2, 4, 8, 16];
  var STYLE_CARTE = [
    '.av-carte { position: absolute; inset: 0; z-index: 28; overflow: hidden; background: #0e2b40; animation: avCarte .22s ease-out; } @keyframes avCarte { from { opacity: 0; } }',
    '.av-ca-toile { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }',
    '.av-ca-cote { position: absolute; top: calc(var(--sa-h) + 10px); right: calc(var(--sa-d) + 14px); display: grid; gap: 8px; }',
    '#sim-plein .av-ca-r { display: grid; place-items: center; width: 50px; height: 50px; padding: 0; border-radius: 50%; border: 1px solid rgba(255, 255, 255, .26); background: rgba(9, 24, 56, .86); } .av-ca-r svg { width: 25px; height: 25px; } #sim-plein .av-ca-r:active { transform: scale(.94); }',
    '.av-ca-cote [data-a="suivre"] { visibility: hidden; } .av-carte.libre .av-ca-cote [data-a="suivre"] { visibility: visible; }',
    '.av-ca-bas { position: absolute; left: calc(var(--sa-g) + 12px); right: calc(var(--sa-d) + 14px); bottom: calc(var(--sa-b) + 10px); display: flex; align-items: center; gap: 10px; box-sizing: border-box; min-height: 62px; padding: 6px 7px 6px 16px; border-radius: 20px; background: rgba(9, 24, 56, .92); border: 1px solid rgba(255, 255, 255, .2); }',
    '.av-ca-bas p { flex: 1 1 0; min-width: 0; margin: 0; } .av-ca-bas p b, .av-ca-bas p small { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .av-ca-bas p b { display: flex; font: 600 18.5px/1.2 var(--f-titre); } .av-ca-bas b span { overflow: hidden; text-overflow: ellipsis; } .av-ca-bas b i { flex: none; font-style: normal; white-space: pre; } .av-ca-bas p small { font-size: 14.5px; line-height: 1.25; font-weight: 700; color: #c3d8f1; font-variant-numeric: tabular-nums; } .av-ca-bas p.dit small { color: #ffdc85; white-space: normal; }',
    '.av-ca-b { display: flex; align-items: center; gap: 8px; } #sim-plein .av-ca-b .sim-btn { min-width: 0; min-height: 48px; padding: 5px 15px; font-size: 16px; } #sim-plein .av-ca-b .av-seg button { flex: none; width: 46px; min-height: 48px; font-size: 15px; }',
    '.av-ca-fiche { position: absolute; top: calc(var(--sa-h) + 10px); left: calc(var(--sa-g) + 12px); bottom: calc(var(--sa-b) + 10px); width: 306px; box-sizing: border-box; display: none; flex-direction: column; padding: 12px; border-radius: 22px; background: rgba(9, 24, 56, .94); border: 1px solid rgba(255, 255, 255, .2); box-shadow: 0 16px 40px rgba(0, 8, 30, .45); }',
    '.av-carte.fiche .av-ca-fiche { display: flex; } .av-carte.fiche .av-ca-bas { display: none; }',
    '.av-ca-t { position: relative; padding: 0 52px 9px 4px; } .av-ca-t h2 { margin: 0; font: 600 20px/1.12 var(--f-titre); text-wrap: balance; } .av-ca-t p { margin: 3px 0 0; font-size: 14.5px; font-weight: 700; line-height: 1.25; color: #c3d8f1; } .av-ca-t .av-ca-r { position: absolute; right: -4px; top: -4px; width: 48px; height: 48px; border: 0; background: rgba(255, 255, 255, .1); }',
    '.av-ca-l { flex: 1 1 auto; min-height: 0; margin: 0; padding: 0; list-style: none; overflow-y: auto; touch-action: pan-x pan-y; scrollbar-width: none; } .av-ca-l::-webkit-scrollbar { display: none; } .av-ca-l li { margin-bottom: 6px; }',
    '#sim-plein .av-ca-l button { display: grid; grid-template-columns: 62px 1fr; align-items: center; width: 100%; min-height: 54px; padding: 5px 10px 5px 0; text-align: left; border-radius: 14px; border: 2px solid transparent; background: rgba(255, 255, 255, .1); touch-action: pan-x pan-y; } #sim-plein .av-ca-l button[aria-pressed="true"] { background: rgba(76, 195, 255, .26); border-color: #7fd6ff; }',
    '.av-ca-l b { font: 600 22px/1 var(--f-titre); text-align: center; } .av-ca-l span { font-size: 15.5px; font-weight: 800; line-height: 1.2; } .av-ca-l small { display: block; font-size: 14px; font-weight: 700; color: #c3d8f1; } .av-ca-l .non, .av-ca-l .non small { color: #ffb4a4; } .av-ca-l .juste small { color: #ffd59a; }',
    '.av-ca-non { margin: 0; padding: 2px 4px 8px; font-size: 14.5px; font-weight: 700; line-height: 1.25; color: #ffd59a; } .av-ca-non:empty { display: none; } #sim-plein .av-ca-fiche > .sim-btn { min-height: 52px; padding: 6px 12px; margin-top: 4px; } #sim-plein .av-ca-fiche > .sim-btn.non { animation: avNon .4s; } @keyframes avNon { 20%, 60% { transform: translateX(-6px); } 40%, 80% { transform: translateX(6px); } }',
    '.mince .av-ca-bas { flex-direction: column; align-items: stretch; gap: 2px; padding: 5px 8px 6px 14px; } .mince .av-ca-cote { top: calc(var(--sa-h) + 7px); gap: 4px; } .mince .av-ca-bas { bottom: calc(var(--sa-b) + 6px); } .mince .av-ca-bas p { display: flex; align-items: baseline; gap: 10px; flex: none; } .mince .av-ca-b { justify-content: space-between; }',
    '.petit .av-ca-fiche { width: 270px; padding: 9px; } #sim-plein.petit .av-ca-b .av-seg button { width: 44px; } #sim-plein.petit .av-ca-b .sim-btn { padding: 4px 10px; font-size: 15px; line-height: 1.05; }',
    /* la vignette du voyage tient sur une ligne ; avec « Carte », la rangée du haut a un bouton de plus : le bandeau radio s’arrête avant */
    '.av-hud.cartee:not(.dedans) .av-titre { left: calc(var(--sa-g) + 165px); right: calc(var(--sa-d) + 205px); text-wrap: balance; } .av-hud.cartee.gaucher:not(.dedans) .av-titre { left: calc(var(--sa-g) + 205px); right: calc(var(--sa-d) + 165px); } .av-hud.cartee:not(.dedans) .av-titre b { font-size: 30px; } .av-hud.cartee.etroit:not(.dedans) .av-titre b { font-size: 24px; }',
    '.av-pas { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .av-hud.cartee .av-radio { right: calc(var(--sa-d) + 60px + var(--sk-g, 1) * 148px); } .voyant .av-hud.cartee:not(.gaucher) .av-radio { right: calc(var(--sa-d) + max(60px + var(--sk-g, 1) * 148px, 132px + var(--sk-g, 1) * 86px)); }',
    /* l’échelle de pente : au-dessus du bandeau du pilote automatique ; à côté des chiffres quand le tableau est ouvert ; plus petite sur un petit écran */
    '.av-hud.cartee .av-gs { top: min(47%, calc(100% - var(--sa-b) - 175px)); } .av-hud.cartee.etroit .av-gs { top: 42%; transform: scale(.82); } .av-hud.cartee.mini .av-gs { top: 38%; left: calc(50% + 84px); } .av-hud.cartee.mini .av-loc { transform: scale(.82); } .console-ouverte .av-hud.cartee .av-gs { top: 35%; left: calc(50% + 188px); }'
  ].join('\n');
  function habiller() {
    var s;
    if (document.getElementById('av-carte-style')) return;
    s = document.createElement('style'); s.id = 'av-carte-style'; s.textContent = STYLE_CARTE; document.head.appendChild(s);
  }

  function creerCarte(g) {
    var P = g.P, m = g.m, e = g.e, B = m.base, el = document.createElement('div'), O = {}, C, A = null, bouts = [], ref = null, dit = '', puis = [], tDit = 0, cleBas = '', vol = null, arme = false, fini = false, horloge, retour;
    var ICI = { x: 0, z: 0, cap: 0 }, ENVOI = { position: ICI, suivant: null };
    function $(s) { return el.querySelector(s); }
    function rond(a, nom, d) { return '<button type="button" class="av-ca-r" data-a="' + a + '" aria-label="' + nom + '">' + pic(d, 2.6) + '</button>'; }
    var CROIX = '<path d="M6 6l12 12M18 6L6 18"/>';
    el.className = 'av-carte'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'Carte de l’Europe');
    el.innerHTML = '<canvas class="av-ca-toile" role="img" aria-label="La carte, votre route et l’avion"></canvas><div class="av-ca-cote">' + rond('fermer', 'Fermer la carte', CROIX) + rond('plus', 'Rapprocher', '<path d="M12 5v14M5 12h14"/>') + rond('moins', 'Éloigner', '<path d="M5 12h14"/>') +
      rond('suivre', 'Recentrer sur l’avion', '<circle cx="12" cy="12" r="6"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>') + '</div><section class="av-ca-fiche"></section><div class="av-ca-bas"><p><b><span></span><i></i></b><small role="status"></small></p><div class="av-ca-b"></div></div>';
    e.el.appendChild(el);

    function ici() { var a = P.a; ICI.x = a.x + m.origine.x; ICI.z = a.z + m.origine.z; ICI.cap = a.vsol > 4 ? a.route : a.cap; var s = P.suivi; ICI.vsol = s && P.enVol > 0 && s.arrivee > 0 && s.arrivee < 360000 ? s.reste / s.arrivee : 0; return ICI; }
    function marges() { var M = e.marges; return { h: M.h + 6, d: M.d + 72, b: M.b + (A ? 8 : e.l < 620 ? 104 : 80), g: M.g + (A ? $('.av-ca-fiche').offsetWidth + 20 : 8) }; }
    /* tout ce que la carte montre, d’un coup : au début, et quand le plan ou la fiche changent */
    function montrer() {
      var l = P.versOu();
      vol = P.vol;
      C.maj({ plan: vol, depart: vol && vol.de || null, arrivee: l ? l.terrain : null, choisi: A ? A.id : null, sens: A ? ref : P.voulue(), avion: P.mission.avion, trace: g.trace, nuit: m.nuit > 0.5, marges: marges() });
    }
    function cadrer() { C.cadrer([ici()].concat(vol.points.slice(P.suivi ? P.suivi.i : 0)), 46); }
    /* l : ce qui se dira ensuite, une ligne à la fois, six secondes chacune */
    function parler(t, l) { dit = t; puis = l || []; tDit = t ? 24 : 0; bas(); }

    /* ---------- la fiche d’un aéroport ---------- */
    function choisir(a, info) {
      var d = P.destination, bon;
      if (!a) { quitter(); return; }
      function a2(r) { return bouts.some(function (q) { return q.ref === r; }) ? r : null; }
      A = a; bouts = P.bouts(a); bon = bouts.filter(function (q) { return q.ok; })[0] || bouts.filter(function (q) { return q.freq; })[0] || bouts[0];
      ref = a2(info && info.piste) || a2(d && d.piste + '/' + d.sens) || (bon ? bon.ref : null);
      ecrire(''); montrer();
    }
    function quitter() { if (!A) return; A = null; ref = null; el.classList.remove('fiche'); montrer(); }
    function vaDeja() { var d = P.destination; return !!d && ref === d.piste + '/' + d.sens; }
    function ecrire(non) {
      var q = bouts.filter(function (b) { return b.ref === ref; })[0], l = $('.av-ca-l'), haut = l ? l.scrollTop : 0, code = A.iata || (/^[A-Z][A-Z0-9]{3}$/.test(A.id) ? A.id : '');
      $('.av-ca-fiche').innerHTML = '<div class="av-ca-t"><h2>' + esc(P.lieu(A.id, true)) + '</h2><p>' + esc([code, B.nomPays ? B.nomPays(A.pays) : '', 'à ' + g.distance(hyp(A.x - ICI.x, A.z - ICI.z))].filter(Boolean).join(' · ')) + '</p>' + rond('quitter', 'Fermer la fiche', CROIX) + '</div>' +
        '<ul class="av-ca-l sim-defile">' + bouts.map(function (b) {
          var t = milliers(b.longueur) + ESP + 'm' + (b.herbe ? ', en herbe' : '');
          return '<li><button type="button" data-a="bout" data-v="' + esc(b.ref) + '" aria-pressed="' + (b.ref === ref) + '"><b>' + esc(b.nom) + '</b><span class="' + (b.ok ? b.juste ? 'juste' : '' : 'non') + '">' + (b.freq ? 'ILS ' + b.freq : 'Relief dans l’axe') +
            '<small>' + esc(b.freq && b.raison ? b.raison : (b.mieux ? 'Conseillée · ' : '') + t) + '</small></span></button></li>';
        }).join('') + '</ul><p class="av-ca-non" role="status">' + esc(non) + '</p>' + (q ? bouton('aller', vaDeja() ? 'Ne plus y aller' : 'Y aller, piste ' + esc(q.nom), q.ok && !vaDeja() ? 'jeu' : '') : '');
      el.classList.add('fiche'); l = $('.av-ca-l'); l.scrollTop = haut;
    }
    function aller() {
      var r = vaDeja() ? P.suivre(null) : g.aller(ref), b;
      if (fini) return;                                /* parti d’une escale : la carte s’est refermée */
      if (r !== true) { ecrire(r); b = $('.av-ca-fiche > .sim-btn'); if (b) b.classList.add('non'); return; }
      quitter(); if (vol) cadrer(); else C.suivre(true);
      b = vol ? vol.alertes.filter(function (t) { return /^(Carburant|Montagnes|Arrivée|Pilote)/.test(t); }) : [];          /* ce qui tient à la piste, la fiche l’a déjà dit */
      parler(b[0] || '', b.slice(1));
    }

    /* ---------- la barre du bas : où l’on va, qui pilote, à quelle vitesse passe le temps ---------- */
    function bas() {
      var l = P.versOu(), s = P.suivi, S = P.pilote, lui = !!(S && S.etat.engage), p = $('.av-ca-bas p'), t, u, k, b, o;
      t = l ? 'Vers ' + l.nom : 'Où allons-nous' + ESP + '?'; b = p.firstChild; o = l ? ', piste ' + P.destination.sens : '';
      u = dit || (s && P.enVol > 0 ? g.distance(s.reste) + (s.arrivee < 360000 ? ' · arrivée dans ' + delai(s.arrivee) : '') : l ? g.distance(vol ? vol.longueur : 0) : 'Touchez un aéroport pour y aller');
      if (b.firstChild.textContent !== t) b.firstChild.textContent = t;
      if (b.lastChild.textContent !== o) b.lastChild.textContent = o;
      if (p.lastChild.textContent !== u) p.lastChild.textContent = u;
      p.className = dit ? 'dit' : '';
      k = lui ? 'x' + g.allureDe() + g.passable() : P.vol && P.enVol > 0 ? 'pilote' : '';
      if (k === cleBas) return;
      cleBas = k;
      $('.av-ca-b').innerHTML = lui ? '<div class="av-seg" role="group" aria-label="Vitesse du temps">' + ALLURES.map(function (n) { var on = n === g.allureDe(); return '<button type="button" data-a="allure" data-v="' + n + '" aria-label="Temps ' + (n > 1 ? 'accéléré ' + n + ' fois' : 'normal') + '" aria-pressed="' + on + '" class="' + (on ? 'on' : '') + '">×' + ESP + n + '</button>'; }).join('') + '</div>' + (g.passable() ? bouton('passer', 'Passer la croisière') : '') :
        k ? bouton('laisser', 'Pilote automatique', 'jeu') : '';
    }
    function agir(a, v) {
      var r;
      switch (a) {
        case 'fermer': g.fermer(); break;
        case 'plus': C.zoom(1.8); break;
        case 'moins': C.zoom(1 / 1.8); break;
        case 'suivre': C.suivre(true); break;
        case 'quitter': quitter(); break;
        case 'bout': ref = v; ecrire(''); montrer(); break;
        case 'aller': aller(); break;
        case 'laisser': r = g.laisser(); parler(r === true ? '' : r); break;
        case 'allure': parler(g.allure(+v)); break;
        case 'passer': r = g.passer(); if (r) parler(r); break;
      }
    }
    /* le doigt qui vient d’ouvrir la carte se relève peut-être dessus : seuls comptent les appuis commencés ici, ou au clavier (detail = 0) */
    el.addEventListener('pointerdown', function () { arme = true; });
    el.addEventListener('click', function (ev) {
      var b = ev.target.closest ? ev.target.closest('[data-a]') : null;
      if (!b || (!arme && ev.detail !== 0)) return;
      try { GG.sfx.play('tap'); GG.haptic('light'); } catch (x) { /* sans son */ }
      agir(b.getAttribute('data-a'), b.getAttribute('data-v'));
    });
    /* tant que la carte est là, le clavier ne pilote plus : Échap ferme la fiche, puis la carte */
    function clavier(ev) {
      if (ev.key === 'Escape' || (ev.key || '').toLowerCase() === 'm') { ev.preventDefault(); if (A && ev.key === 'Escape') quitter(); else g.fermer(); }
      ev.stopPropagation();
    }
    root.addEventListener('keydown', clavier, true);
    retour = GG.sim.surRetour(function () { if (A) quitter(); else g.fermer(); return true; });
    /* même quand le vol attend : la barre, le bouton « Recentrer », les petits mots qui s’en vont */
    function tic() {
      if (tDit && !--tDit) parler(puis[0] || '', puis.slice(1));
      if (P.vol !== vol) montrer();
      ENVOI.suivant = P.suivi ? P.suivi.i : null; ici(); C.maj(ENVOI);
      el.classList.toggle('libre', !C.suit()); bas();
    }

    /* pendant que le vol continue : l’avion avance sur la carte, à chaque image */
    O.maj = function () { ici(); C.maj(ENVOI); };
    O.dire = parler;
    O.taille = function () { C.maj({ marges: marges() }); C.taille(); };
    O.detruire = function () {
      fini = true; clearInterval(horloge); root.removeEventListener('keydown', clavier, true); retour(); C.detruire();
      if (el.parentNode) el.parentNode.removeChild(el);
    };
    C = GG.sim.carte.creer({ toile: $('.av-ca-toile'), base: B, charge: GG.sim.europe.charge, choisir: choisir, point: function (ev) { return e.point(ev, {}); }, marges: marges(), nuit: m.nuit > 0.5 });
    O.C = C;
    montrer(); ici(); C.maj(ENVOI);
    if (vol) cadrer(); else { C.vue({ x: ICI.x, z: ICI.z, mpp: 400 }); C.suivre(true); }
    tic(); horloge = setInterval(tic, 250);
    return O;
  }

  /* ================================================================
   * 9. La partie : chargement, boucle, événements, fin
   * ================================================================ */
  var jeu = null;                                     /* la partie en cours, pour GG.sim.test */
  var refusDit = false;                               /* l’écran « L’inclinaison est bloquée » n’est montré qu’une fois par ouverture de l’appli */

  function depart(mission, donnees, reprise) {
    var d = mission.depart, l = donnees.monde.pistes, i, s = reprise && reprise[reprise.length - 1].op;
    if (s) return { x: s.x, y: s.y, z: s.z };
    if (!d) return { x: 0, y: 600, z: 0 };            /* démonstration : les règles choisissent d’où l’avion arrive, au large de Nice ou de Cannes */
    if (!d.piste) return { x: d.x, y: d.y, z: d.z };
    for (i = 0; i < l.length; i++) if (l[i].id === d.piste) { s = sensPiste(l[i], d.sens, 90); return { x: s.x, y: s.y + 3, z: s.z }; }
    return { x: 0, y: 300, z: 0 };
  }
  var CLE_VOL = 'gg-avion-vol';                        /* le vol à reprendre après une fermeture de l’appli ; le menu le propose pendant deux jours */
  var PRES = 'Bientôt l’arrivée' + ESP + ': temps normal';
  var DEMANDE = /^(accident|perdu|systeme|ciel|manette|tourne)$/;      /* croisière passée : ce que l’on n’a pas vu, mais qu’il faut dire */
  /*
   * Où naît le monde d’Europe, en absolu : là où l’on reprend le vol, sinon la piste ou le point du départ. null : ce vol, gardé depuis hier, parle d’une
   * piste que la carte de l’Europe, refaite entre-temps, ne connaît plus
   */
  function berceau(o, B) {
    var l = o.reprise && o.reprise.v === 1 && o.reprise.passages, q = l && l[l.length - 1], n = o.mission.navigation || {}, d = n.depart || o.mission.depart || {}, s;
    if ([d, n.destination || o.mission.destination, q && q.destination].some(function (w) { return !!w && !!w.piste && !B.piste(w.piste); })) return null;
    if (q || !d.piste) { q = q ? q.op : d; return { x: q.x, y: q.y, z: q.z }; }
    s = sensPiste(B.piste(d.piste), d.sens, 90); return { x: s.x, y: s.y + 3, z: s.z };
  }
  function boutonsDe(P) {
    var f = P.fiche, t = P.typeAction(), b = [], sert = P.mission.libre || t === 'fumee' || P.etapes.some(function (e) { return e.type === 'larguer' || e.type === 'radeaux' || e.type === 'feux'; });
    if (t && sert) b.push({ id: 'action', icone: t, texte: t === 'eau' ? 'Larguer' : t === 'colis' ? 'Larguer' : 'Fumée' });
    b.push({ id: 'freins', icone: 'freins', texte: 'Freins', maintien: true });
    if (f.trainRentrant) b.push({ id: 'train', icone: 'train', texte: 'Train' });
    if (f.crans.length > 1) b.push({ id: 'volets+', icone: 'volets+', texte: 'Volets', nom: 'Sortir les volets' }, { id: 'volets-', icone: 'volets-', texte: 'Volets', nom: 'Rentrer les volets' });
    if (f.crans.length > 1 && P.F.crans) b.push({ id: 'aerofreins', icone: 'aerofreins', texte: 'Aérof.' }, { id: 'inverseurs', icone: 'inverseurs', texte: 'Inv.', place: [88, 168, 56] });
    b.push({ id: 'camera', icone: 'camera', texte: 'Vue' }, { id: 'pause', icone: 'pause', texte: '' });
    if (avecCarte(P)) b.push({ id: 'carte', icone: 'carte', texte: 'Carte', place: 'haut', fixe: true, lever: true }, { id: 'allure', icone: 'allure', texte: '×' + ESP + '1', nom: 'Accélérer le temps', place: 'sous', fixe: true });
    return b;
  }

  MOD.lancer = function (o) {
    THREE = root.THREE;
    var mission = o.mission, R = o.reglages || {}, vivant = true, e, m = null, v = null, P = null, K = null, H = null, OB = null, cmd = null, son = null, scene = null;
    var etat = { ralenti: 1, tAccident: 0, tFin: 0, bilan: null, note: false, panneau: null, guide: -1, forcer: null, tGeste: 0, idGeste: '', vues: 0, doux: false, attente: 0, muet: 0, perdu: false, mot: '', tMot: 0, fige: 0, voile: null, poste: null, garde: null, essais: o.essais || 0, guet: false, tGuet: 0, vient: 0 };
    var BO = null, FI = null;                          /* le bord (tableau, ciel, secours) et le film */
    /* en Europe : la carte ouverte, l’origine que l’on vise, les commandes de personne (la carte ouverte, la croisière passée), et ce que le voyage laisse derrière lui */
    var EU = !!mission.europe, CA = null, ORI = { x: 0, z: 0 }, PERSONNE = { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: [], maintenus: {}, gazTenus: true };
    var VO = { allure: 1, passe: null, trace: o.reprise && o.reprise.trace || [], tTrace: -9, tNote: o.suite ? 20 : 0, tSol: 0, tCoupe: 0, coupe: false, note: !!o.reprise, dit: EU && !!o.reprise, heure: 0, temps: '', tCarte: 0 };          /* dit : le titre ou le rideau vient de dire que le vol reprend */
    if (EU && !(GG.sim.europe && GG.sim.navigation)) return Promise.reject(new Error('Il manque un morceau du jeu pour voler en Europe. Rechargez l’application avec Internet, puis réessayez.'));
    if (jeu) jeu.finir(null);

    function finir(res, enchaine) {
      if (!vivant) return;
      vivant = false; jeu = null;
      ferme();
      retire.forEach(function (f) { f(); }); retire = [];
      try { GG.sim.sons.taire(); } catch (x) { /* rien à taire */ }
      if (etat.voile && etat.voile.parentNode) etat.voile.parentNode.removeChild(etat.voile);
      [CA, FI, H, BO, cmd, son, OB, v, m].forEach(function (q) { if (q && q.detruire) { try { q.detruire(); } catch (x) { console.error(x); } } });
      if (e && e.ouvert()) e.fermer(enchaine);
      if (res && !res.note) res.essais = Math.round(etat.essais);      /* secondes volées dans les essais recommencés */
      if (res && o.surFin) o.surFin(res);
    }
    /* image perdue en plein vol : on referme tout, on rouvre plus léger, et l’on se retrouve où l’on était. Dans le geste du bouton */
    function relancer() {
      var x = {}, k, vide = { issue: 'quitte', etoiles: [], score: 0, temps: 0, details: [] };
      for (k in o) x[k] = o[k];
      /* après une escale : on rejoue le vol en cours, pas le premier ; repris en l’air, P.h porte déjà le décalage de l’horloge */
      if (EU && P && P.navigation && P.navigation !== mission.navigation) {
        x.mission = {}; for (k in mission) x.mission[k] = mission[k];
        x.mission.navigation = P.navigation; if (P.vol) x.mission.nom = P.vol.nom;
        if (!etat.garde && P.passages[0]) x.mission.heure = (mission.heure + P.passages[0].h / 3600) % 24;
      }
      /* ce que l’on ne revolera pas a été volé quand même : comme dans repart, le carnet le compte */
      k = etat.garde && (etat.garde.passages || etat.garde);
      x.reprise = etat.garde; x.allegee = true; x.essais = etat.essais + (etat.note || !P ? 0 : max(0, P.temps - (k ? k[k.length - 1].t : 0)));
      finir(null, true);
      GG.sim.ecran.preparer({ titre: mission.nom, sousTitre: mission.lieu, surAnnuler: function () { if (o.surFin) o.surFin(vide); } });
      return MOD.lancer(x).then(null, function (z) { console.error(z); if (o.surFin) o.surFin(vide); });
    }
    function ferme() { if (etat.panneau) { etat.panneau.fermer(); etat.panneau = null; } }
    function quitter() {
      var r = P ? P.resultat() : { issue: 'quitte', etoiles: [], score: 0, temps: 0, details: [] };
      if (etat.note) r.note = true;
      if (etat.bilan) r.affiche = true; else if (mission.libre || !P || P.issue !== 'gagne') r.issue = 'quitte';      /* gagnée, et quittée avant le bilan : gagnée quand même, le menu montrera le bilan */
      if (P && EU) { if (P.phase === 'vol' && !P.a.auSol && !P.a.flotte) noterVol(); else if (VO.note) oublierVol(); }      /* quitté en plein ciel, le vol se reprendra au menu ; au sol, il est fini */
      finir(r);
    }
    var retire = [], arrete = false, phaseBoutons = 0, dAvant = 0, GESTES_TOUJOURS = { gaz: 1, 'gaz-eau': 1, remise: 1, redecolle: 1, freine: 1, largue: 1 };
    var ES = { vol: null, interieur: 0, surface: '', pluie: 0, alarme: null, distance: 0, doppler: 1 };      /* ce que l’on dit aux sons, toujours le même objet */
    function ecoute(c, t, f, opt) { c.addEventListener(t, f, opt); retire.push(function () { c.removeEventListener(t, f, opt); }); }

    try {
      e = GG.sim.ecran.ouvrir({ titre: mission.nom, reglages: R, qualite: o.qualite, echelleFixe: o.echelleFixe, surQuitter: function () { quitter(); }, surPause: surPause,
        surPanne: function () { if (son) son.pause(true); try { GG.sim.sons.taire(); } catch (x) { /* rien */ } },
        allegee: o.allegee, surReprendre: relancer, peutReprendre: function () { etat.garde = P && jeu && !mission.demo ? P.emporter() : null; if (EU && etat.garde) etat.garde.trace = VO.trace; return etat.garde ? 'vol' : etat.bilan ? '' : 'debut'; } });
    } catch (x) { return Promise.reject(x); }
    e._annuleJeu = true;

    scene = new THREE.Scene();
    e.chargement(0.6, 'Installation du décor…');
    var prepSon = GG.sim.sons ? GG.sim.sons.preparer(mission.avion).then(null, function () {}) : Promise.resolve();
    function ouvrirMonde(B) {
      var op = {
        donnees: o.donnees, renderer: e.renderer, scene: scene, qualite: e.qualite, depart: null, heure: mission.heure,
        progres: function (p, t) { if (e.ouvert()) e.chargement(0.6 + 0.26 * p, t); }
      }, d;
      if (!e.ouvert()) return null;
      if (!EU) op.depart = depart(mission, o.donnees, o.reprise);
      else {
        d = berceau(o, B);
        if (!d) { if (o.reprise) oublierVol(); throw new Error('Une piste de ce vol n’est plus dans la carte de l’Europe. Choisissez un autre plan de vol.'); }
        origineDe(d.x, d.z, null, ORI); op.depart = { x: d.x - ORI.x, y: d.y, z: d.z - ORI.z }; op.europe = { base: B, origine: { x: ORI.x, z: ORI.z } };
      }
      return GG.sim.monde.creer(op);
    }
    return (EU ? GG.sim.europe.charge.base({}).then(ouvrirMonde) : ouvrirMonde(null)).then(function (monde) {
      m = monde;
      if (!e.ouvert()) { if (m) m.detruire(); m = null; vivant = false; return null; }
      if (mission.meteo) m.meteo(mission.meteo);
      m.heure(mission.heure);
      e.chargement(0.88, 'On sort l’avion du hangar…');
      return new Promise(function (ok) { setTimeout(ok, 30); });
    }).then(function () {
      if (!m || !e.ouvert()) return null;
      var MO = { hauteur: m.hauteur, sol: m.sol, vent: m.vent, distRivage: m.distRivage, obstacle: m.obstacle, pistes: EU ? m.pistes : o.donnees.monde.pistes, zone: o.donnees.monde.zone };
      if (EU) { MO.origine = m.origine; MO.base = m.base; MO.solPret = m.solPret; Object.defineProperty(MO, 'meteoActuelle', { get: function () { return m.meteoActuelle; } }); }
      P = creerPartie({ mission: mission, reglages: R, monde: MO });
      ['cigale', 'mistral', 'pelican', 'comete', 'zenith'].forEach(function (id) { if (GG.sim.vol.AVIONS[id]) V_REPOS[id] = GG.sim.vol.preparer(id).hRepos; });
      v = GG.sim.modeles.creer(mission.avion, { THREE: THREE, monde: m, qualite: e.qualite, livree: o.livree || 0 });
      scene.add(v.groupe);
      v.unites(R.unites === 'aviation' ? 'aviation' : 'metrique');
      K = creerCamera(P, m, v, e); OB = creerObjets(P, m, scene);
      cmd = GG.sim.commandes.creer({ ecran: e, type: 'avion', reglages: R, boutons: boutonsDe(P), crans: { haut: 'Plein gaz', bas: 'Ralenti' } });
      cmd.regler({ avion: mission.avion });           /* la course et la courbe d’inclinaison sont propres à chaque avion */
      if (avecCarte(P)) habiller();
      H = creerHud(e, P, K, R); H.base = m.base;
      if (GG.sim.sons) { son = GG.sim.sons.creer(); son.moteur(mission.avion); }
      BO = creerBord({ P: P, m: m, v: v, K: K, H: H, e: e, cmd: cmd, son: son, R: R, mission: mission, joue: joue, vibre: vibre, parle: parle, carte: ouvrirCarte, aller: aller, vivant: function () { return vivant; }, cache: function () { return !!(etat.panneau || etat.tAccident || etat.tFin || etat.fige > 0 || FI && FI.actif || K.intro > 0.35 || K.orbite); } });
      FI = creerFilm({ P: P, m: m, v: v, K: K, e: e, scene: scene, oeil: function () { return BO.camera && BO.camera.pilote; }, objets: function (oui) { OB.visible(oui); } });
      H.guide = BO.guide; H.surConseil = BO.aider; H.boutonConseil = BO.bouton;
      regardLibre();
      e.surTaille(function () { if (vivant) { K.cadre(); H.place(); if (CA) CA.taille(); } });
      K.choisir('poursuite');
      if (o.reprise) P.retrouver(o.reprise);
      P.a.ils = P.ils;
      if (EU) { majHeure(); tempsLaBas(); }
      neuf(true);
      /* le poste de pilotage réaliste : on l’attend un peu, jamais longtemps ; en retard, il s’installe en vol */
      e.chargement(0.91, 'Le poste de pilotage…');
      etat.poste = o.poste === false ? Promise.resolve(false) : BO.charger(o.donnees);
      return Promise.race([etat.poste, new Promise(function (ok) { setTimeout(ok, 9000); })]);
    }).then(function () {
      if (!P || !vivant || !e.ouvert()) { finir(null); return null; }
      /* premier coup de pinceau derrière le rideau : textures nettes, nuanceurs compilés */
      e.chargement(0.92, 'Derniers réglages avant le départ…');
      v.maj(P.a, 0.016); K.maj(0.016); m.maj(0.016, K.cam, P.a);
      return Promise.all([m.preparer(P.a.x, P.a.y, P.a.z, K.cam), prepSon]);
    }).then(function () {
      if (!P || !e.ouvert()) { finir(null); return null; }
      e.chargement(0.97, pret());
      return e.renderer.compileAsync ? Promise.race([e.renderer.compileAsync(scene, K.cam), new Promise(function (ok) { setTimeout(ok, 6000); })]).then(null, function () {}) : null;
    }).then(function () {
      if (!P || !vivant || !e.ouvert()) { finir(null); return; }
      dessiner(0);
      jeu = { P: P, m: m, v: v, K: K, H: H, e: e, cmd: cmd, son: son, bord: BO, film: FI, revoir: revoir, etat: etat, image: image, finir: finir, pas: pas, R: R, anime: anime, dessiner: dessiner, voyage: VO, ouvrirCarte: ouvrirCarte, fermerCarte: fermerCarte, carte: function () { return CA; }, allure: allure, passer: passer };
      return priseEnMain();
    }).then(function () {
      if (!P || !vivant || !e.ouvert()) { finir(null); return; }
      e.chargement(1, pret());
      e.boucle(image);
    }).then(null, function (x) { finir(null); throw x; });

    function pret() { return P.a.auSol ? 'Prêt au décollage' : 'Prêt à voler'; }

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
      R.inclinaison = false; cmd.regler({ inclinaison: false }); H.place(); if (P.pilote) P.pilote.regler({ manche: 'doigt' });
      if (texte) { etat.mot = texte; etat.tMot = K.intro > 0.3 ? 3.4 : 0; }
    }
    function veilleCapteur(dt) {                      /* le temps ne compte qu’en vol : au retour de pause, le capteur a le droit de se réveiller */
      etat.muet = R.inclinaison && cmd.inclinaison.muet() ? etat.muet + dt : 0;
      if (etat.muet > 1.4) { etat.muet = 0; etat.perdu = true; vibre('medium'); auDoigt('Capteur muet' + ESP + ': vous pilotez au doigt'); }
      /* téléphone debout, ou joueur couché sur le côté : pas de neutre à prendre, pencher ne fait rien. On dit pourquoi, et on le redit de loin en loin */
      var sans = R.inclinaison && P.phase === 'vol' && !etat.panneau && !(P.pilote && P.pilote.etat.engage) && cmd.inclinaison.attend() > 2;
      if (sans && !(etat.tDroit > 0)) { etat.tDroit = 9; H.toast('Redressez l’image pour piloter', 'long'); }
      etat.tDroit = sans ? etat.tDroit - dt : 0;
      /* posé sur la table en plein vol : il n’y a plus de pilote. Le pilote automatique, lui, peut continuer sans personne */
      if (R.inclinaison && cmd.inclinaison.pose && cmd.inclinaison.pose() && P.phase === 'vol' && !etat.panneau && !etat.forcer && (!P.a.auSol || P.a.vsol > 5) && !(P.pilote && P.pilote.etat.engage)) e.pause(true, 'pose');
    }

    function aPlat() { return R.inclinaison && cmd.inclinaison ? abs(cmd.inclinaison.haut({}).z) : 0; }      /* 1 : posé à plat ; 0,7 : tenu à 45 degrés */

    /* ---------- départ, reprise ---------- */
    function neuf(debut) {
      ferme(); etat.ralenti = 1; etat.tAccident = etat.tFin = 0; etat.bilan = null; etat.guide = -1; etat.attente = 0;
      K.orbite = K.relever = false; K.neuf = true; K.regard.x = K.regard.y = 0; K.intro = debut ? 1 : 0;
      if (K.nom === 'tour') K.choisir('poursuite'); else K.choisir(K.nom);
      cmd.visible(true); cmd.calibrer(); cmd.gaz(P.a.auSol ? 0 : P.c.gaz); H.visible(true); H.neuf();
      OB.refaire(); v.fumeeVoltige(false); etat.fige = 0; if (etat.voile) voile('');
      BO.neuf(); BO.rebrancher();
      if (debut) H.titre(mission.demo ? 'Il se pose tout seul' : EU ? o.reprise ? o.suite ? 'Le vol continue' : 'Le vol reprend' : mission.lieu : mission.libre ? 'Vol libre' : numero(mission), EU ? P.vol ? P.vol.nom : mission.nom : mission.libre ? mission.lieu || 'Côte d’Azur' : mission.nom, 3.6);
    }
    /* ce que l’on efface en repartant a été volé quand même : le carnet compte ces secondes. Un vol fini y est déjà écrit : le morceau repris au
       dernier passage se retranche alors, pour ne pas compter deux fois */
    function repart(f) { var t = etat.note ? 0 : P.temps; f(); etat.essais += t - P.temps; etat.note = false; P.a.ils = P.ils; neuf(false); }
    function recommencer() { ailleurs(P.depart, P.recommencer, 'Retour au départ'); if (!etat.fige) K.intro = 0.55; }
    function reprendre() { ailleurs(P.reprisEn, function () { P.reprendre(); }, 'Reprise du vol'); }
    /* en Europe, on repart parfois de très loin : le monde s’y porte d’abord, et un rideau tombe le temps que le paysage arrive */
    function ailleurs(ou, f, t, rideau) {
      var q, a = P.a, loin, h = P.h;
      if (!EU) { repart(f); return; }
      q = ou(); loin = hyp(q.x - a.x - m.origine.x, q.z - a.z - m.origine.z) > 4000;
      allure(1); origineDe(q.x, q.z, m.origine, ORI); porter(ORI.x, ORI.z);
      repart(f); majHeure(); tempsLaBas();
      /* la trace s’arrête là où l’on reprend : elle a un point toutes les cinq secondes ; le vol suivant commence la sienne */
      VO.trace.length = rideau ? 0 : max(0, VO.trace.length - 2 * Math.ceil((h - P.h) / 5)); VO.tTrace = -9;
      VO.dit = loin || !!rideau; if (VO.dit) ellipse(t);
    }
    /* « Y aller » : en l’air, un plan à partir d’ici ; à l’escale, le plein, et l’avion attend au départ de la bonne piste. Vrai, ou le refus */
    function aller(ref) {
      var n;
      if (!P.escale || !P.a.auSol || P.enVol > 0) return P.approcher(ref);
      n = P.preparer(ref); if (n.refus) return n.refus;
      fermerCarte();
      ailleurs(function () { return m.base.piste(n.depart.piste).a; }, function () { P.repartir(n); }, n.vol.nom + ' · le plein est fait', true);
      return true;
    }

    /* ---------- le monde glisse sous l’avion : tout recule dans la même image, files d’événements vides (docs/EUROPE.md, § 1) ---------- */
    function porter(x, z) {
      var dx = x - m.origine.x, dz = z - m.origine.z;
      if (!dx && !dz) return;
      m.deplacer(dx, dz);
      [P, v, K, BO, FI.r].forEach(function (q) { q.deplacer(dx, dz); });
    }
    function glisse() {
      if (!EU || P.phase === 'accident') return;
      origineDe(P.a.x + m.origine.x, P.a.z + m.origine.z, m.origine, ORI); porter(ORI.x, ORI.z);
    }

    /* ---------- le voyage : l’heure avance, la trace s’allonge, le vol se garde pour plus tard ---------- */
    function majHeure() {
      VO.heure = P.h; m.heure(BO.heure());
      if (abs(m.nuit - (VO.nuit || 0)) > 0.01) { VO.nuit = m.nuit; BO.regler({ nuit: m.nuit }); }
    }
    function noterTrace() {
      var t = VO.trace, k;
      if (P.h - VO.tTrace < 5 && P.h >= VO.tTrace) return;
      VO.tTrace = P.h; t.push(Math.round(P.a.x + m.origine.x), Math.round(P.a.z + m.origine.z));
      if (t.length > 3000) { for (k = 0; k < t.length / 4; k++) { t[2 * k] = t[4 * k]; t[2 * k + 1] = t[4 * k + 1]; } t.length = 2 * k; }      /* un point sur deux, sans changer d’objet : la carte le tient */
    }
    /* un vol sans plan se garde aussi : c’est celui du joueur qui vient de quitter la Côte d’Azur. Lui est fini dès qu’il est posé */
    function noterVol() {
      var s = P.emporter(), t = VO.trace, n = Math.ceil(t.length / 480), k;
      if (!s) { if (P.phase !== 'vol' || VO.note && !P.vol && P.a.auSol) oublierVol(); return; }
      s.quand = Date.now(); s.cible = {}; for (k in mission) if (k !== 'reprise') s.cible[k] = mission[k];
      s.cible.navigation = P.navigation; s.cible.nom = P.vol ? P.vol.nom : 'Vol libre';
      s.trace = t.filter(function (x, i) { return (i >> 1) % n === 0; });
      try { root.localStorage.setItem(CLE_VOL, JSON.stringify(s)); VO.note = true; } catch (x) { /* mémoire pleine : le vol continue, sans filet */ }
    }
    function oublierVol() { VO.note = false; try { root.localStorage.removeItem(CLE_VOL); } catch (x) { /* rien */ } }
    function enRoute(dt) {
      if (abs(P.h - VO.heure) > 60) majHeure();
      noterTrace();
      if ((VO.tNote += dt) > 20) { VO.tNote = 0; noterVol(); }
      if (!VO.coupe && (VO.tSol += dt) > 2) { VO.tSol = 0; reseauCoupe(); }
    }
    /* plus de réseau, et il manque du paysage depuis dix secondes : on le dit, une fois par vol. Le sol déjà là reste, le vol aussi */
    function reseauCoupe() {
      var s = m.etat && m.etat().sol;
      VO.tCoupe = s && s.coupures > 0 && s.attente > 0 ? VO.tCoupe + 1 : 0;
      if (VO.tCoupe > 5) { VO.coupe = true; H.toast('Pas de réseau' + ESP + ': le sol sera moins net', 'long'); }
    }
    /* le vrai temps du terrain où l’on va, si le joueur a choisi le vrai temps : une demande par terrain. Sans réseau, celui du départ continue */
    function tempsLaBas() {
      var l = mission.vrai && P.versOu(), A = l && m.base.aeroport(l.terrain), E = GG.sim.europe, q;
      if (!A || VO.temps === A.id || !GG.sim.meteo) return;
      VO.temps = A.id; q = E.versGeo(A.x, A.z);
      GG.sim.meteo.reelle({ lieu: { id: A.id, nom: l.nom, lat: q.lat, lon: q.lon, alt: (m.base.pistes(A)[0] || { a: { y: 0 } }).a.y, gamma: E.gamma(q.lon) } }).then(function (r) { if (vivant && r && r.etat !== 'defaut') P.tempsLaBas(A.id, r); });
    }

    /* ---------- la carte en vol ---------- */
    function lui() { return !!(P.pilote && P.pilote.etat.engage); }
    function ouvrirCarte() {
      if (CA || !avecCarte(P) || P.phase !== 'vol' || etat.panneau || etat.fige > 0 || VO.passe || FI.actif) return;
      if (etat.pause) { etat.pause.fermer(); etat.pause = null; }
      H.geste(null); cmd.visible(false);
      CA = creerCarte({ P: P, m: m, e: e, trace: VO.trace, distance: H.distance, aller: aller, laisser: laisser, allure: choisirAllure, allureDe: function () { return VO.allure; }, passable: function () { return avantDescente() > 40000; }, passer: passer, fermer: fermerCarte });
      if (!lui()) e.pause(true, 'carte');
      e.sansMesure(true);
    }
    /* on retire la carte ; fermerCarte rend aussi les commandes : la main a bougé, sa position du moment devient le neutre */
    function rangerCarte() {
      if (!CA) return;
      CA.detruire(); CA = null; cmd.visible(true); K.neuf = true; arrete = true; e.sansMesure(VO.allure > 2);
    }
    function fermerCarte() { rangerCarte(); if (e.enPause) e.pause(false); }
    /* le pilote automatique suit le plan, la carte toujours ouverte : le vol reprend dessous */
    function laisser() { var r = P.laisser(); if (r === true && e.enPause) e.pause(false); return r; }
    function imageCarte(dt) {
      cmd.lire(dt); PERSONNE.gaz = P.c.gaz;
      pas(dt, PERSONNE);
      if (!CA) return;
      if ((VO.tCarte += dt) > 0.1) { anime(VO.tCarte); VO.tCarte = 0; }
      CA.maj(); H.texteImage(dt); sons(dt);          /* dessous, les messages vivent et s’effacent : aucun n’attend que l’on referme la carte */
      if (!lui() || BO.alerte()) { CA.dire(lui() ? 'Alerte à bord' + ESP + ': fermez la carte' : 'Le pilote automatique vous rend la main'); e.pause(true, 'carte'); }
    }

    /* ---------- le temps accéléré, sous pilote automatique ---------- */
    /* pourquoi le temps doit rester normal ; '' : on peut l’accélérer */
    function presse() {
      var a = P.a, s = P.suivi, M = P.pilote && P.pilote.modes;
      if (!lui()) return 'D’abord le pilote automatique';
      if (a.auSol || a.flotte || a.hauteur < (VO.passe ? 120 : 300)) return 'Trop près du sol';          /* croisière passée : un petit avion frôle les 300 m au-dessus des sommets, on ne s’arrête pas pour si peu */
      if (BO.alerte()) return 'Une alerte réclame le pilote';
      return s && s.reste < 30000 || !s && M && M.approche && P.ils.id && P.ils.dme < 30000 ? PRES : '';
    }
    function allure(n) {
      if (n === VO.allure) return;
      VO.allure = n; cmd.etat('allure', '×' + ESP + n);
      if (n > 2 && K.nom === 'tour') K.choisir('poursuite');
      e.sansMesure(!!CA || n > 2);          /* une image vaut alors une seconde de vol : elle ne dit plus rien du téléphone */
    }
    function choisirAllure(n) { var r = n > 1 ? presse() : ''; if (!r) { allure(n); joue('declic', { volume: 0.5 }); } return r; }
    /* le moindre geste, une alarme, l’arrivée : le temps redevient normal aussitôt */
    function surveiller(geste) {
      var r;
      if (VO.allure === 1) return;
      r = geste || P.pilote && P.pilote.etat.reprise > 0.5 ? 'geste' : presse();
      if (r) allure(1);
      if (r === PRES) { H.toast(PRES, 'long'); if (CA) CA.dire(PRES); }
    }

    /* ---------- « Passer la croisière » : le vol se fait pour de bon, sans image, jusqu’à vingt kilomètres de la descente ---------- */
    /* ce qu’il reste avant de descendre, en mètres ; 0 : rien à passer */
    function avantDescente() {
      var q = P.vol && P.suivi && !presse() && finCroisiere(P.vol.points);
      return q ? max(0, q.dist - P.vol.longueur + P.suivi.reste) : 0;
    }
    function passer() {
      var d = avantDescente(), r;
      if (d < 40000) return 'La descente est trop proche';
      r = P.laisser(); if (r !== true) return r;
      rangerCarte(); allure(1);
      VO.passe = { d: d, h: P.h, mieux: d, haut: P.a.y, t: 9 }; m.croisiere(true); H.geste(null); rideau(d);
      if (e.enPause) e.pause(false);
      return '';
    }
    function rideau(d) { voile((P.versOu() ? 'En route vers ' + P.versOu().nom : 'En route') + ' · ' + H.distance(d)); }
    function imagePasse(dt) {
      var q = VO.passe, t0 = performance.now(), d = 0, i, l = P.evenements, encore;
      cmd.lire(dt);
      do {
        for (i = 0; i < 20 && P.phase === 'vol'; i++) { PERSONNE.gaz = P.c.gaz; P.pas(0.05, PERSONNE); }
        for (i = 0; i < l.length; i++) if (DEMANDE.test(l[i].t) || l[i].t === 'pilote' && /^(debraye|refus)$/.test(l[i].quoi)) evenement(l[i]);
        l.length = 0; P.a.ils = P.ils; glisse(); noterTrace();
        d = avantDescente(); if (P.vol !== q.vol) { q.vol = P.vol; q.mieux = d + 1000; }          /* une autre piste : le chemin a pu s’allonger, on recommence à compter */
        if (d < q.mieux - 500 || P.a.y > q.haut + 50) { q.mieux = d; q.haut = max(P.a.y, q.haut); q.h = P.h; }          /* monter compte aussi : avant un col, un petit avion prend sa hauteur en tournant, et recule parfois */
        encore = P.phase === 'vol' && d > 20000 && P.h - q.h < 120;
      } while (encore && performance.now() - t0 < 14);
      if ((q.t += dt) > 0.25) { q.t = 0; K.neuf = true; K.maj(0); P.a.nord = m.nord(); m.maj(0.25, K.cam, P.a); rideau(d); }
      if (encore) return;
      VO.passe = null; m.croisiere(false); FI.r.vider(); majHeure(); noterVol();
      if (P.phase === 'vol') ellipse(presse() === PRES || d && d <= 20000 && /^(base|axe)$/.test(finCroisiere(P.vol.points).genre) ? 'Bientôt l’arrivée' : d && d <= 20000 ? 'Début de la descente' : 'À vous de jouer'); else voile('');
    }

    /* ---------- regarder autour de soi : glisser sur l’image, hors des commandes ----------
       Un vrai glissement : un pouce posé sur l’image pour tenir le téléphone bouge toujours un peu, et la caméra restait de travers tant qu’il était là. Ses douze premiers points, de part et d’autre
       de l’endroit où il s’est posé, ne comptent pas ; revenu là, il l’a remise dans l’axe, même sans se lever. Posé un peu plus loin et immobile, il ne regarde pas non plus : K.maj la remet, et
       l’on repart d’où il est. Chaque doigt se juge à part : le pouce qui tient le téléphone n’empêche pas l’autre de regarder, ni de toucher un levier du poste. */
    function regardLibre() {
      var D = {}, vise = null;      /* les doigts posés sur l’image ; celui qui tourne la vue. Le premier doigt sur l’écran (isPrimary) efface ceux dont le départ n’a pas été dit */
      function franc(d) { return d > 12 ? d - 12 : d < -12 ? d + 12 : 0; }
      function ancre(d) { d.x = d.mx = d.X; d.y = d.my = d.Y; d.gx = d.gy = 0; }
      function lache(ev) { var d = D[ev.pointerId]; delete D[ev.pointerId]; if (d && d === vise) { vise = null; K.tient = false; } }
      K.rend = function () { if (vise) ancre(vise); vise = null; K.tient = false; };
      ecoute(e.canvas, 'pointerdown', function (ev) { if (FI && FI.actif) { FI.montrer(e.enPause); if (e.enPause) e.pause(false); return; } if (e.enPause) return; if (ev.isPrimary) { D = {}; K.rend(); } var q = e.point(ev), d = D[ev.pointerId] = { X: q.x, Y: q.y, t: ev.timeStamp, loin: false }; ancre(d); K.intro = min(K.intro, 0.3); try { e.canvas.setPointerCapture(ev.pointerId); } catch (z) { /* sans capture */ } });
      ecoute(e.canvas, 'pointermove', function (ev) {
        var d = D[ev.pointerId], q, x, y; if (!d) return;
        q = e.point(ev); d.X = q.x; d.Y = q.y;
        if (vise && vise !== d) { if (abs(d.X - d.x) > 12 || abs(d.Y - d.y) > 12) { d.loin = true; ancre(d); } return; }      /* un autre doigt regarde déjà : celui-ci peut encore toucher un levier */
        if (abs(d.X - d.mx) > 6 || abs(d.Y - d.my) > 6) { d.mx = d.X; d.my = d.Y; K.pose = 0; }
        x = franc(d.X - d.x); y = franc(d.Y - d.y); if (x === d.gx && y === d.gy) return;
        d.loin = true; K.tourner(-(x - d.gx) * 0.0062, (y - d.gy) * 0.0045); d.gx = x; d.gy = y; K.tient = !!(x || y); vise = K.tient ? d : null;
      });
      ecoute(e.canvas, 'pointerup', function (ev) { var d = D[ev.pointerId]; if (d && !d.loin && ev.timeStamp - d.t < 450) BO.toucher(d.x, d.y); lache(ev); }); ecoute(e.canvas, 'pointercancel', lache); ecoute(e.canvas, 'lostpointercapture', lache);
    }

    /* ---------- ce qui arrive : sons, radio, annonces ---------- */
    function joue(n, x) { if (son) son.jouer(n, x); }
    function vibre(t) { try { GG.haptic(t); } catch (x) { /* pas de vibreur */ } }
    function parle(t, vite, voix) { t = H.dire(t); var V = GG.sim.urgences && GG.sim.urgences.VOIX; H.radio(t, vite, voix && V && V[voix] || ''); if (son) { if (!son.dire(t)) joue('radio', { volume: 0.5 }); } }
    function points(n) { return n ? '+' + n : ''; }
    function evenement(q) {
      var a = P.a, s;
      OB.evenement(q);
      switch (q.t) {
        case 'etape': s = P.etapes[q.i]; if (s && s.d.radio && !q.reprise) { etat.radio = s.d.radio; etat.voix = s.d.voix || (mission.n > 15 || mission.tirage ? 'tour' : ''); etat.tRadio = P.temps === 0 ? 1.6 : 0.9; } break;
        case 'etape-finie': if (!/^(arreter|panne|attendre|ellipse)$/.test(q.type)) { joue('etape', { volume: 0.8 }); vibre('success'); } break;
        case 'passage': break;
        case 'frontiere': frontiere(); break;
        case 'reprise': if (q.gaz) H.toast('Gaz remis pour tenir la hauteur', 'long'); else if (!VO.dit && !q.retour) H.toast(EU ? 'Le vol reprend' : 'Reprise au dernier passage'); VO.dit = false; break;
        case 'plan': if (!P.vol && VO.note) noterVol(); tempsLaBas(); break;
        case 'tourne': H.toast('Le vent a tourné ' + (q.nom.length < 20 ? aVille(q.nom) : 'là-bas') + ESP + ': piste ' + q.piste); break;
        case 'arrive': oublierVol(); VO.temps = ''; s = P.lieu(q.terrain); if (s) { H.toast('Bienvenue ' + aVille(s), 'or'); vibre('success'); } break;
        case 'anneau': if (q.bon) { joue('anneau', { hauteur: 1 + 0.03 * min(12, q.n || 0) }); vibre('light'); H.toast((q.plein ? 'Plein centre ' : '') + points(q.points), q.plein ? 'or' : ''); } else { joue('declic'); H.toast('Anneau manqué', 'rate'); } break;
        case 'pylone': if (q.bon) { joue('anneau'); vibre('light'); H.toast(points(q.points)); } else { joue('declic'); H.toast(q.txt, 'rate'); } break;
        case 'pylone-touche': joue('choc', { volume: 0.4 }); vibre('medium'); break;
        case 'chrono': joue('bip'); H.toast('Chrono lancé'); break;
        case 'largage': joue(q.eau ? 'eau' : 'largage'); if (!q.eau) joue('parachute', { delai: 0.9, volume: 0.6 }); vibre('medium'); if (q.bon) H.toast('Bien visé', 'or'); break;
        case 'manque': joue('declic'); H.toast(q.txt, 'long'); break;
        case 'refus': joue('declic', { hauteur: 0.55, volume: 0.6 }); vibre('light'); if (q.id) cmd.refuse(q.id); H.toast(q.txt, q.grave ? 'mal' : 'refus'); break;
        case 'pose': if (q.bon) { joue('etape', { volume: 0.7 }); H.toast('Colis à ' + Math.round(q.d) + ESP + 'm ' + points(q.points), 'or'); } break;
        case 'arrose': joue('vapeur'); H.toast(q.intensite <= 0 ? 'Foyer éteint ' + points(q.points) : 'Touché\u00a0: il reste ' + Math.round(q.intensite * 100) + ESP + '%', q.intensite <= 0 ? 'or' : ''); if (q.intensite <= 0) vibre('success'); break;
        case 'fusee': joue('fusee', { volume: 0.5 }); break;
        case 'radeau-vu': H.toast('Radeau en vue'); joue('bip'); break;
        case 'panne': joue('choc', { volume: 0.5 }); vibre('heavy'); break;
        case 'touche': joue('touche', { volume: borne(0.25 + q.vz * 0.28, 0.25, 1) }); if (q.piste && q.vz < 3.2) joue('crissement', { volume: 0.55 }); vibre(q.vz > 2 ? 'heavy' : 'medium'); if (mission.libre && q.piste) H.toast(P.qualite(q.vz) + ' · ' + virgule(q.vz, 1) + ESP + 'm/s', q.vz < 1.5 ? 'or' : 'long'); break;
        case 'racle': joue('choc', { volume: 0.4 }); vibre('heavy'); H.toast((q.ou === 'aile' ? 'Une aile' : q.ou === 'queue' ? 'La queue' : 'Un réacteur') + ' a raclé la piste', 'long'); break;
        case 'pose-piste': H.toast(q.txt + ' ' + points(q.points), q.vz < 1.5 ? 'or' : 'long'); break;
        case 'amerri': joue('eclabousse', { volume: 0.8 }); vibre('medium'); break;
        case 'plein': H.toast('Soutes pleines', 'or'); joue('etape', { volume: 0.7 }); break;
        case 'remise': H.toast('Remise des gaz'); break;
        case 'figure': if (q.points) { joue('reussite', { volume: 0.5 }); vibre('success'); H.toast(q.nom + ' ' + points(q.points), 'or'); } break;
        case 'copilote': H.toast(q.txt, 'aide'); break;
        case 'volets': joue('cran'); H.obei(/volets/i); break;
        case 'aerofreins': joue('cran'); H.obei(/aérofreins/i); break;
        case 'inverseurs': joue('cran'); H.obei(/inverseurs/i); break;
        case 'train': joue('declic'); H.obei(/train/i); break;
        case 'levier': joue('cran'); H.toast(q.txt, 'etat'); break;
        case 'fumee': v.fumeeVoltige(q.on); break;
        case 'decroche': vibre('medium'); break;
        case 'zone': if (q.ou === 'dehors') { parle(EU ? 'Vous sortez de la carte, faites demi-tour.' : 'Vous sortez de notre secteur, revenez vers la côte.', true); } break;
        case 'ciel': m.meteo(P.meteo ? P.meteo.monde : q.meteo); break;
        case 'replique': parle(q.txt, false, q.voix); break;
        case 'systeme': BO.systeme(q); break;
        case 'pilote': BO.pilote(q); break;
        case 'manette': cmd.gaz(q.gaz); break;
        case 'consigne': H.toast(q.cle === 'vol.altitude' ? (q.valeur > a.y ? 'Montez' : 'Descendez') + ' vers ' + milliers(R.unites === 'aviation' ? q.valeur * 3.28084 : q.valeur) + ESP + (R.unites === 'aviation' ? 'ft' : 'm') : 'Prenez ' + Math.round(R.unites === 'aviation' ? q.valeur * 1.94384 : q.valeur * 3.6) + ESP + (R.unites === 'aviation' ? 'kt' : 'km/h'), 'long'); break;
        case 'geste': joue('declic'); if (q.txt) H.toast(q.txt, 'geste'); break;
        case 'pose-eau': H.toast(q.zone === false ? 'Hors de la zone' : 'Posé sur l’eau', 'or'); break;
        case 'plus-de-moteur': H.toast('Plus aucun moteur', 'mal'); vibre('error'); break;
        case 'ellipse': ellipse(q.txt); break;
        case 'demo': H.toast(P.vol ? 'Il suit le plan jusqu’à la piste' : 'Regardez' + ESP + ': il se pose tout seul', 'long'); break;
        case 'demo-finie': H.toast('Posé. À vous !', 'or'); joue('reussite', { volume: 0.6 }); break;
        case 'accident':
          rangerCarte(); allure(1); if (EU) noterVol();
          etat.ralenti = 0.16; etat.tAccident = 0.001; joue('choc'); joue(niveauEau(m, a.x, a.z) !== null ? 'eclabousse' : 'explosion', { volume: 0.8 }); vibre('error'); cmd.visible(false); H.geste(null);
          K.regard.x = 0.5; if (K.nom !== 'poursuite') K.choisir('poursuite'); K.orbite = true; break;
        case 'perdu': rangerCarte(); if (EU) noterVol(); etat.tFin = 0.001; joue('echec', { volume: 0.7 }); break;
        case 'gagne': etat.tFin = 0.001; joue('reussite'); vibre('success'); break;
      }
    }
    /* un saut dans le temps : le rideau tombe, une phrase, et l’on se retrouve plus loin. Le vol attend que le décor soit prêt */
    function voile(t) {
      if (!etat.voile) { etat.voile = document.createElement('div'); etat.voile.className = 'av-ellipse'; e.el.appendChild(etat.voile); }
      if (t) etat.voile.textContent = t; etat.voile.classList.toggle('on', !!t);
    }
    function ellipse(t) {
      var a = P.a, pret = false, id = {};
      etat.fige = 2.6; etat.saut = id; voile(t || 'Quelques minutes plus tard'); K.neuf = true; K.intro = 0; OB.refaire(); P.a.ils = P.ils;
      K.maj(0); Promise.race([m.preparer(a.x, a.y, a.z, K.cam), new Promise(function (ok) { setTimeout(ok, EU ? 12000 : 7000); })]).then(null, function () {}).then(function () { pret = true; if (etat.saut === id) etat.pret = true; });
      etat.pret = pret; cmd.gaz(P.c.gaz); cmd.calibrer();
    }
    function vider() {
      var l = P.evenements, i;
      for (i = 0; i < l.length; i++) evenement(l[i]);
      l.length = 0;
    }

    /* ---------- le moniteur : au tout premier vol, il pousse les gaz si l’on attend ; et il montre les gestes ---------- */
    function moniteur(dt) {
      var a = P.a, c = P.conseil, g = null, ecole = mission.n && mission.n <= 3;
      if (P.assiste && a.auSol && P.enVol === 0 && P.etape && P.etape.type === 'decoller' && P.phase === 'vol' && !(P.froid && P.moteursEteints())) {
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
      ES.vol = a; ES.interieur = dedans ? 1 : 0; ES.surface = EU && a._.typeSol !== 'voie' && a._.typeSol !== 'mer' ? meuble(a, m) ? 'herbe' : 'piste' : a._.typeSol; ES.pluie = BO.pluie(); ES.alarme = P.alarme === 'terrain' || P.alarme === 'survitesse' ? P.alarme : null;
      ES.survitesse = ES.avertisseur = ES.decrochage = P.phase === 'fini' ? 0 : null;      /* le vol est fini : le claquoir et l’avertisseur aussi (null : d’après l’avion) */
      ES.distance = dedans ? 0 : max(0, d - P.F.longueur * 2);
      ES.doppler = dt > 0 && K.nom === 'tour' ? borne(343 / (343 + (d - dAvant) / dt), 0.6, 1.7) : 1; dAvant = d;
      son.maj(ES);
    }
    /* temps accéléré : le vol avance par petits pas d’un vingtième de seconde, l’image et le joueur gardent leur temps à eux. geste : le joueur a touché une commande.
       Une image lente se coupe aussi, en cinquantièmes : le pilote automatique ne corrige qu’une fois par pas, et avec des images d’un dixième il posait le Zénith deux fois plus dur,
       jusqu’à casser son train. À soixante images par seconde, un seul pas. En temps accéléré, on s’arrête au pas où le vol finit */
    function pas(dt, k, geste) {
      var n = 1, d = dt, i, film = FI && !etat.panneau && !(P.phase === 'accident' && etat.tAccident > 2.4);      /* derrière une carte, plus personne ne pilote : le film s’arrête au vol du joueur */
      if (VO.allure > 1) { d = min(dt * VO.allure, 0.8); n = Math.ceil(d / 0.05); d /= n; } else if (dt > 0.0202) { n = Math.ceil(dt / 0.02 - 0.01); d /= n; }
      if (EU) { P.a.nord = m.nord(); k.reel = dt / n; }
      BO.avant(k);
      for (i = 1; i < n && (P.phase === 'vol' || !(VO.allure > 1)); i++) { P.pas(d, k); k.actions.length = 0; if (film) FI.noter(); }
      P.pas(d, k); BO.apres(dt); P.a.ils = P.ils;
      if (film) FI.noter();
      if (etat.radio && (etat.tRadio -= dt) <= 0) { parle(etat.radio, true, etat.voix); etat.radio = null; }
      vider(); glisse(); BO.maj(dt);
      if (EU && P.phase === 'vol') { surveiller(geste); enRoute(dt); }
      if (P.phase === 'vol') guetter(dt);
    }
    /* revoir : depuis la pause, l’accident ou le bilan ; en quittant, on retrouve l’écran d’où l’on vient */
    function revoir(quoi) {
      var suite = etat.panneau, pause = !!etat.pause;
      if (!FI || !FI.dispo() || FI.actif) return false;
      if (pause) { etat.pause.fermer(); etat.pause = null; }
      if (suite) suite.el.style.display = 'none';
      H.visible(false); H.geste(null); cmd.visible(false);
      BO.film = true;
      if (!FI.ouvrir(quoi, function () {
        BO.film = false; if (!vivant) return;
        veilleFilm(false);
        if (suite) { suite.el.style.display = ''; if (etat.tFin || etat.tAccident) { if (K.nom !== 'poursuite') K.choisir('poursuite'); K.orbite = true; }
          setTimeout(function () { if (vivant && etat.panneau === suite && e.repos) e.repos(); }, 0); return; }      /* la carte est revenue : le téléphone peut de nouveau s’éteindre (après l’appui sur « Quitter », qui rallume) */
        H.visible(true); cmd.visible(true); K.neuf = true;
        if (pause) e.pause(true);
      })) return false;
      if (BO.tableau) BO.tableau.visible(false); BO.masquer();
      if (e.enPause) e.pause(false);
      return true;
    }
    /* tout ce qui bouge, sans dessiner (les bancs d’essai s’en servent aussi) */
    function anime(dt) { OB.maj(dt); v.maj(P.a, dt); K.maj(dt); m.maj(dt, K.cam, P.a); }
    function dessiner(dt) {
      var r = e.renderer, d;
      anime(dt);
      H.image(dt); H.texteImage(dt);
      d = K.nom === 'pilote' && !K.orbite;
      if (d) v.rendre(r, scene, K.cam, K.proche, K.loin); else r.render(scene, K.cam);
    }
    function image(dt) {
      if (!vivant) return;
      var k, i, q, veut = false, geste = false;
      if (FI && FI.actif) { arrete = true; FI.image(dt); if (dt > 0 && FI.actif) { sonsFilm(dt); veilleFilm(dt); } return; }
      if (CA) { if (dt > 0) imageCarte(dt); return; }
      if (dt > 0 && arrete) { arrete = false; if (cmd.inclinaison) cmd.inclinaison.reprendre(); }      /* pause ou film : la main a bougé, sa nouvelle position devient le neutre */
      if (VO.passe) { if (dt > 0) imagePasse(dt); return; }
      if (dt > 0 && etat.fige > 0) {
        etat.fige -= dt; if (etat.fige <= 0) { if (!etat.pret && etat.fige > -5) etat.fige = 0.05; else {
          etat.fige = 0; voile(''); K.neuf = true;
          if (cmd.inclinaison) cmd.inclinaison.reprendre();      /* le vol repart maintenant : c’est maintenant que la main donne son neutre, pas quand elle visait le bouton */
          if (aPlat() > 0.94 && etat.plat < 0.85) e.pause(true, 'pose');      /* la carte a été touchée sur la table, le téléphone y est encore */
        } }
        cmd.lire(dt); dessiner(0); return;
      }
      if (dt > 0) {
        k = cmd.lire(dt);
        if (etat.mot && (etat.tMot -= dt) <= 0) { H.toast(etat.mot, 'mal'); etat.mot = ''; }
        for (i = 0; i < k.actions.length; i++) if (k.actions[i] === 'centrer') { H.toast('Neutre repris', 'geste'); joue('declic', { volume: 0.5 }); } else if (k.actions[i] === 'camera' && P.phase !== 'accident') { q = K.suivante(); H.toast(NOMS_VUES[q], 'etat'); joue('declic', { volume: 0.5 }); }
        else if (k.actions[i] === 'carte') veut = true; else if (k.actions[i] === 'allure') { q = choisirAllure(ALLURES[(ALLURES.indexOf(VO.allure) + 1) % ALLURES.length]); if (q) { cmd.refuse('allure'); H.toast(q, 'refus'); } } else geste = true;
        if (etat.forcer) k = etat.forcer(dt, P, k) || k;
        if (etat.tAccident) { etat.tAccident += dt; if (etat.tAccident > 1.7) etat.ralenti = min(1, etat.ralenti + dt * 1.2); if (etat.tAccident > 2.6 && !etat.panneau) finAccident(); }
        if (!(etat.panneau && P.peutRevenir())) pas(dt * etat.ralenti, k, geste);      /* sorti de la région : l’avion attend la réponse du joueur */
        moniteur(dt);
        if (etat.tFin) { etat.tFin += dt; if (etat.tFin > 1.4 && !etat.bilan && !etat.panneau) finMission(); }
        phaseBoutons -= dt;
        if (phaseBoutons < 0) { phaseBoutons = 0.15; boutons(); veilleCapteur(0.15); }
      }
      dessiner(dt * (etat.tAccident ? etat.ralenti : 1));
      if (dt > 0) sons(dt);
      if (veut) ouvrirCarte();
    }
    /* arrêté, ou arrivé au bout, puis laissé là : le téléphone a de nouveau le droit de s’éteindre ; il repart, l’écran reste allumé */
    function veilleFilm(dt) {
      if (!e.repos) return;
      if (dt === false || FI.r.lecteur.marche) { etat.filmFige = 0; if (etat.filmRepos) { etat.filmRepos = false; e.repos(false); } }
      else if ((etat.filmFige = (etat.filmFige || 0) + dt) > 20) { etat.filmFige = 0; etat.filmRepos = true; e.repos(); }
    }
    /* le film a son bruit : celui du vol relu, plus grave au ralenti */
    function sonsFilm(dt) {
      var q = FI.etat, c = FI.vue, d;
      if (!son || !q || !c) return;
      if (FI.r.lecteur.marche === etat.filmMuet) { etat.filmMuet = !FI.r.lecteur.marche; son.pause(etat.filmMuet); }
      d = sqrt((c.x - q.x) * (c.x - q.x) + (c.y - q.y) * (c.y - q.y) + (c.z - q.z) * (c.z - q.z));
      ES.vol = q; ES.interieur = c.vue === 'pilote' ? 1 : 0; ES.surface = 'piste'; ES.alarme = ES.survitesse = ES.avertisseur = ES.decrochage = null; ES.distance = ES.interieur ? 0 : max(0, d - P.F.longueur * 1.5);
      ES.doppler = borne(343 / (343 + borne((d - dAvant) / dt, -160, 160)), 0.7, 1.5) * borne(0.45 + 0.55 * abs(FI.r.lecteur.elan), 0.5, 1.15); dAvant = d;
      son.maj(ES);
    }
    function boutons() {
      var a = P.a, lui = P.aLui();
      var fr = a.auSol || !!P.piste && P.piste.finale && a.hauteur < 60;
      cmd.montrer('freins', fr); cmd.montrer('train', !(fr && K.nom === 'pilote' && !(cmd.penche() && P.assiste)));     /* au poste, au doigt : une seule place pour les deux */
      cmd.montrer('inverseurs', a.auSol); cmd.montrer('aerofreins', !a.auSol);
      cmd.etat('train', P.c.train); cmd.etat('aerofreins', P.c.aerofreins > 0); cmd.etat('inverseurs', P.c.inverseurs);
      cmd.etat('action', P.fumee || P.visee.on && P.visee.bon);
      cmd.bute('volets+', lui || P.cran >= P.nCrans || P.tropVite()); cmd.bute('volets-', lui || !P.cran); cmd.bute('train', lui || a.auSol && P.c.train); cmd.bute('aerofreins', lui); fr = P.typeAction();
      cmd.bute('action', fr === 'eau' ? a.auSol || a.flotte || a.eau < 300 : fr === 'colis' && a.auSol);      /* pâles : ils ne peuvent plus rien */
      var b = cmd.el.querySelector('[data-id="action"]'); if (b) b.classList.toggle('pret', P.visee.on && P.visee.bon);
      if (H.carte) { H.sous = VO.allure > 1 || !presse(); cmd.montrer('allure', H.sous); }
    }

    /* ---------- fins ---------- */
    function affiche(classe, html) { ferme(); etat.panneau = panneau(e, classe, html, agir, 350); if (e.repos) e.repos(); }      /* jamais deux cartes l’une sur l’autre */
    function finAccident() {
      H.visible(false); K.relever = true;
      affiche('av-bas-p', htmlAccident(P, !!FI && FI.dispo(), H.dire));
    }
    /* au bord de la Côte d’Azur, l’Europe est prête : le vol attend, en pause, que le joueur choisisse */
    function frontiere() {
      H.visible(false); H.geste(null); cmd.visible(false); etat.plat = aPlat();
      affiche('av-bas-p', htmlFrontiere(P)); joue('declic', { volume: 0.5 });
      e.pause(true, 'frontiere');
    }
    function demiTour() { var vue = P.phase === 'fini' ? etat.vue : ''; ferme(); ailleurs(P.retourEn, P.revenir, 'Demi-tour'); if (vue && vue !== 'tour') K.choisir(vue); if (!EU) ellipse('Demi-tour, cap sur la côte'); }
    /* même avion, même instant, même endroit : la partie se referme et se rouvre sur la grande carte. Dans le geste du bouton. Si elle ne s’ouvre pas, on se retrouve chez nous, de retour */
    function versEurope() {
      var x = {}, k, g = P.emigrer(), chez = [P.passages[0], P.retour], vide = { issue: 'quitte', etoiles: [], score: 0, temps: 0, details: [] };
      if (!g) return;
      for (k in o) x[k] = o[k];
      x.mission = {}; for (k in mission) x.mission[k] = mission[k];
      x.mission.europe = true; x.mission.plan = x.mission.navigation = null; x.mission.lieu = 'Cap sur l’Europe';
      x.reprise = g; x.suite = true; x.essais = etat.essais;
      function ouvre(titre, sous) {
        GG.sim.ecran.preparer({ titre: titre, sousTitre: sous, surAnnuler: function () { if (o.surFin) o.surFin(vide); } });
        return MOD.lancer(x);
      }
      finir(null, true);
      ouvre('Cap sur l’Europe', 'Le vol continue').then(null, function (z) {
        console.error(z);
        x.mission = mission; x.reprise = chez; x.suite = false;
        return ouvre(mission.nom, 'Demi-tour, cap sur la côte');
      }).then(null, function (z) { console.error(z); if (o.surFin) o.surFin(vide); });
    }
    /* vol libre de la Côte d’Azur : à six kilomètres du bord, ou une minute et demie avant d’y être (3,6 Mo : 72 s à 0,4 Mbit/s), la base de l’Europe se charge, une fois pour
       toutes sur ce téléphone. Dès qu’elle est là, le bord n’en est plus un. Sans réseau, rien ne change : l’alarme, puis le demi-tour. P.vient : il en est arrivé un morceau depuis moins de huit secondes, et cela se dit */
    function auBord(s) { var a = P.a, l = P.limites, x = a.x + s * a.v.x, z = a.z + s * a.v.z; return min(x - l.x0, l.x1 - x, z - l.z0, l.z1 - z); }          /* ce qu’il restera avant le bord de la région dans s secondes (m) */
    function guetter(dt) {
      P.vient = !P.suite && Date.now() - etat.vient < 8000;
      if (EU || !mission.libre || mission.demo || P.suite || etat.guet || (etat.tGuet -= dt) > 0 || !(GG.sim.europe && GG.sim.navigation)) return;
      etat.tGuet = 1;
      if (auBord(0) > 6000 && auBord(90) > 0) return;
      etat.guet = true;
      GG.sim.europe.charge.base({ progres: function (p, t, q) { if (!q || q.octets) etat.vient = Date.now(); } }).then(function () { etat.guet = false; P.suite = true; }, function () { etat.guet = false; etat.tGuet = 20; });
    }
    function finMission() {
      var res = P.resultat();
      H.visible(false); H.geste(null); cmd.visible(false);
      etat.vue = K.nom; etat.plat = aPlat(); if (K.nom !== 'poursuite') K.choisir('poursuite');
      K.orbite = true; K.regard.x = 0.6;
      if (mission.libre && !P.cause) { quitter(); return; }
      if (mission.libre) { affiche('av-bas-p', htmlAccident(P, !!FI && FI.dispo(), H.dire)); return; }     /* sorti de la région en réaliste : on le dit, on propose de faire demi-tour */
      res.essais = Math.round(etat.essais); etat.bilan = (o.noter && o.noter(res)) || {}; etat.note = !!o.noter; if (etat.note) etat.essais = 0;
      affiche('av-large', htmlFin(P, res, etat.bilan, !!FI && FI.dispo()));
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
      if (son) son.pause(oui); etat.filmMuet = false; if (oui) arrete = true;
      if (oui && FI && FI.actif) { FI.r.lecteur.pause(); if (cause === 'retour') setTimeout(function () { if (e.enPause) e.pause(false); FI.fermer(); }, 0); return; }
      if (oui && EU && P.phase === 'vol') noterVol();
      if (cause === 'carte') return;                    /* la carte est là, elle sert de pause */
      if (oui) {
        rangerCarte();
        try { GG.sim.sons.taire(); } catch (x) { /* rien */ }
        if (etat.panneau) { if (etat.bilan && cause === 'retour') setTimeout(quitter, 0); return; }     /* un panneau est déjà là : il sert de pause ; sur le bilan, « retour » ramène à la carte */
        etat.pause = panneau(e, 'av-large', htmlPause(P, K, R, mission.libre, outils(), cause === 'pose' ? 'Téléphone posé' : ''), agir);
        if (cause === 'pose') note('Le vol vous attend. Reprenez le téléphone en main\u00a0: cette position deviendra le neutre.');
        if (!R.inclinaison && (etat.perdu || refusDit)) note(pourquoiDoigt());
      } else if (etat.pause) { etat.pause.fermer(); etat.pause = null; }
      else if (etat.panneau && P.frontiere) { demiTour(); if (e.repos) e.repos(false); }          /* « retour » pendant la question : on ne part pas, on ne reste pas non plus dehors ; et aucun bouton n’a rallumé la veille de l’écran */
    }
    /* les petits plus, rangés dans la pause : revoir, se laisser poser, barres de tendance, moteurs éteints */
    function outils() {
      var h = '', enVol = P.phase === 'vol' && !P.a.auSol && !P.a.flotte;
      if (FI && FI.dispo()) h += outil('film', 'Revoir le vol');
      if (P.pilote && enVol && !BO.ecole() && !(P.pilote.etat.engage && (P.demo || P.vol))) h += outil('montrer', 'Atterrissage automatique');
      if (EU && avantDescente() > 40000) h += outil('croisiere', 'Passer la croisière');
      if (P.pilote && !BO.ecole()) h += outil('directeur', 'Barres de guidage', R.directeur !== false);
      var dep = EU ? P.navigation && P.navigation.depart : mission.depart;
      if (P.systemes && mission.libre && dep && dep.piste) h += outil('froid', 'Moteurs éteints', !!mission.froid);
      return h ? '<div class="av-outils">' + h + '</div>' : '';
    }
    function garder(cle, val) { R[cle] = val; if (o.regler) o.regler(cle, val); }
    function choisi(b, val) {
      var l = b.parentNode.children, i;
      for (i = 0; i < l.length; i++) { var on = l[i].getAttribute('data-a').split(':')[1] === val; l[i].classList.toggle('on', on); l[i].setAttribute('aria-pressed', String(on)); }
    }
    function montreCasse(oui) { ['casse', 'arrondi'].forEach(function (r) { var q = etat.pause && etat.pause.el.querySelector('[data-r="' + r + '"]'); if (q) q.hidden = !oui; }); }      /* en assisté, rien ne casse en vol, et l’avion arrondit tout seul */
    function note(t) { var n = etat.pause && etat.pause.el.querySelector('.av-note'); if (n) n.textContent = H.dire(t); }
    function agir(a, b) {
      var i = a.indexOf(':'), val = i > 0 ? a.slice(i + 1) : '';
      if (i > 0) a = a.slice(0, i);
      switch (a) {
        case 'reprendre': e.pause(false); break;
        case 'recommencer': ferme(); recommencer(); if (e.enPause) e.pause(false); break;
        case 'film': revoir(etat.tAccident ? 'choc' : etat.tFin ? 'pose' : ''); break;
        case 'montrer': if (P.montrer()) e.pause(false); else { vider(); note(P.pilote && P.pilote.refus || 'Impossible pour le moment.'); } break;
        case 'croisiere': i = passer(); if (i) note(i); break;
        case 'directeur': garder('directeur', R.directeur === false); b.classList.toggle('on', R.directeur); b.setAttribute('aria-pressed', String(R.directeur)); note(R.directeur ? 'En approche, amenez l’avion sur le croisement des deux barres roses.' : ''); break;
        case 'froid': mission.froid = !mission.froid; P.froid = !!mission.froid; ferme(); recommencer(); if (e.enPause) e.pause(false); break;
        case 'continuer': versEurope(); break;
        case 'revenir': if (P.peutRevenir()) demiTour(); else { ferme(); recommencer(); } if (e.enPause) e.pause(false); break;
        case 'passage': ferme(); reprendre(); if (e.enPause) e.pause(false); break;
        case 'solide': P.solide(true); garder('casse', false); ferme(); if (P.reprisePossible()) reprendre(); else recommencer(); if (e.enPause) e.pause(false); break;
        case 'casse': P.solide(val === 'non'); garder('casse', val === 'oui'); choisi(b, val); note(val === 'non' ? 'Ni les g, ni la vitesse, ni un atterrissage dur ne cassent plus l’avion.' : 'Trop de g, trop de vitesse, un toucher trop dur, et l’avion casse.'); break;
        case 'arrondi': P.arrondir(val === 'oui'); garder('arrondi', val === 'oui'); choisi(b, val); note(val === 'oui' ? 'Près de la piste, le copilote adoucit la descente avec vous.' : 'L’arrondi est à vous seul' + ESP + ': gaz au ralenti, et le nez se relève doucement.'); break;
        case 'quitter': quitter(); break;
        case 'suivante': var r = P.resultat(); r.note = etat.note; r.affiche = true; r.suite = 'suivante'; finir(r); break;
        case 'aide': P.assister(val === 'assiste'); garder('assistance', val); R.realiste = val === 'realiste'; cmd.regler({ assistance: val }); BO.regler({ assistance: val }); H.place(); choisi(b, val); montreCasse(val === 'realiste'); note(val === 'realiste' ? 'Rien ne se remet à plat tout seul\u00a0; décrochage et vrille possibles. Le palonnier apparaît en bas.' : 'L’avion se remet à plat quand vous lâchez le manche.'); break;
        case 'vue': K.choisir(val); choisi(b, val); dessiner(0); break;
        case 'unites': garder('unites', val); H.unites(val); v.unites(val); BO.regler({ unites: val }); choisi(b, val); break;
        case 'qualite': GG.sim.ecran.oublie(); garder('qualite', val); choisi(b, val); note('La qualité d’image change au prochain décollage.'); break;
        case 'son': try { GG.reglages.set('son', val === 'oui'); } catch (x) { /* rien */ } choisi(b, val); break;
        case 'main':
          if (val === 'doigt') { garder('inclinaison', false); auDoigt(''); choisi(b, val); note(''); break; }
          incliner().then(function (x) {
            if (!vivant) return;
            if (x !== 'ok') { note(pourquoiDoigt()); return; }
            etat.perdu = refusDit = false; garder('inclinaison', true); cmd.regler({ inclinaison: true }); if (P.pilote) P.pilote.regler({ manche: 'inclinaison' }); cmd.calibrer(); H.place(); choisi(b, val);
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
   * 10. Accroches des bancs d’essai : sans effet sur le jeu tant qu’on ne les appelle pas
   * ================================================================ */
  GG.sim.test = {
    /* un résumé de la partie (nouvel objet, copiable en JSON), ou null */
    etat: function () {
      if (!jeu) return null;
      var P = jeu.P, a = P.a, s = jeu.m.stats(), S = P.systemes, A = P.pilote, T = jeu.bord.tableau, F = jeu.film;
      return {
        mission: P.mission.id, avion: a.id, phase: P.phase, issue: P.issue, cause: P.cause || null, etape: P.i, type: P.etape ? P.etape.type : null, etapes: P.etapes.length, temps: P.temps, score: P.score, conseil: P.conseil ? P.conseil.id : null, alarme: P.alarme,
        x: a.x, y: a.y, z: a.z, cap: a.cap, tangage: a.tangage, roulis: a.roulis, vi: a.vi, vz: a.vz, hauteur: a.hauteur, auSol: a.auSol, gaz: P.c.gaz, volets: a.volets, train: a.train, eau: a.eau,
        camera: jeu.K.nom, pause: jeu.e.enPause, panneau: !!(jeu.etat.panneau || jeu.etat.pause), bilan: !!jeu.etat.bilan, appels: s.appels, triangles: s.triangles, megaoctets: s.megaoctets, qualite: jeu.e.qualite,
        systemes: S ? { alarme: S.alarme, alertes: S.alertes.map(function (q) { return q.id; }), pannes: S.pannes.map(function (q) { return q.id; }), suivante: jeu.bord.suivant(), moteurs: S.etat.moteurs.map(function (q) { return { marche: q.marche, feu: q.feu, n1: Math.round(q.n1), phase: q.phase }; }) } : null,
        pilote: A ? { engage: !!A.etat.engage, lateral: A.etat.lateral, vertical: A.etat.vertical, message: A.etat.message, debraye: A.debraye || null, demo: P.demo ? P.demo.piste : null } : null,
        console: T ? { visible: !T.el.classList.contains('cache'), ouvert: T.ouvert } : null, film: F ? { actif: F.actif, duree: F.r.duree, temps: F.r.lecteur.temps, plan: F.r.lecteur.plan, marche: F.r.lecteur.marche } : null,
        poste: jeu.bord.reel ? 'realiste' : 'simple', atterrissage: P.noteAtterrissage(),
        europe: P.europe ? { origine: { x: jeu.m.origine.x, z: jeu.m.origine.z }, X: a.x + jeu.m.origine.x, Z: a.z + jeu.m.origine.z, nord: a.nord, heure: jeu.m.heure(), carte: !!jeu.carte(), allure: jeu.voyage.allure, passe: !!jeu.voyage.passe, destination: P.voulue(), suivi: P.suivi ? { i: P.suivi.i, nom: P.suivi.nom, reste: P.suivi.reste } : null, ils: { actif: P.ils.actif, nom: P.ils.nom, freq: P.ils.freq, dme: P.ils.dme } } : null
      };
    },
    /* fait passer le temps d’un coup, sans dessiner (sauf la dernière image) */
    avancer: function (secondes, muet) {
      if (!jeu) return null;
      var n = Math.max(1, Math.round(secondes * 30)), i, k, j = jeu;
      for (i = 0; i < n && j === jeu; i++) { k = j.cmd.lire(1 / 30); if (j.etat.forcer) k = j.etat.forcer(1 / 30, j.P, k) || k; j.pas(1 / 30, k); if (n - i < 60 && i % 3 === 0 && j === jeu) j.anime(0.1); }
      if (jeu && !muet) jeu.dessiner(1 / 30);
      return GG.sim.test.etat();
    },
    /* fn(dt, partie, commandesDuJoueur) → commandes ; null rend la main au joueur */
    commander: function (fn) { if (jeu) jeu.etat.forcer = fn || null; },
    camera: function (nom) { if (!jeu) return null; if (nom) { jeu.K.intro = 0; jeu.K.choisir(nom); } return jeu.K.nom; },
    jeu: function () { return jeu; },
    /* pièces du bord : une commande des systèmes comme si on la touchait ; le tableau, le pilote automatique ; panne(id, options) ; le film */
    systemes: function (cle, valeur) { return jeu ? cle ? jeu.bord.commande(cle, valeur) : jeu.P.systemes : null; },
    panne: function (id, options) { return jeu && jeu.P.systemes ? jeu.P.systemes.panne(id, options) : false; },
    console: function (nom) { if (!jeu || !jeu.bord.tableau) return null; if (nom !== undefined) jeu.bord.tableau.ouvrir(nom); return jeu.bord.tableau; },
    pilote: function (oui) { if (!jeu || !jeu.P.pilote) return null; if (oui !== undefined) jeu.P.pilote.engager(!!oui, jeu.P.a); return jeu.P.pilote; },
    ralenti: function (quoi) { if (!jeu || !jeu.film) return null; if (quoi === false) jeu.film.fermer(); else if (quoi !== undefined) jeu.revoir(quoi); return jeu.film; }
  };

  GG.sim.avionJeu = MOD;
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
