/*
 * GGgames — Ciel d’Azur : le ralenti de cinéma (docs/JEUX-3D.md, § 11.6). Pur calcul : ni DOM, ni THREE.
 *
 *   var r = GG.sim.ralenti.creer({ secondes: 180, hz: 25, monde, cameras, tours })
 *        monde    { hauteur(x, z), obstacle(x, y, z, rayon) facultatif } : pour ne jamais filmer sous terre ni dans un immeuble
 *        cameras  v.camera de GG.sim.modeles (facultatif : une géométrie de secours existe pour chaque avion)
 *        tours    [{x, z, h}] tours de contrôle (celles de Nice et de Cannes par défaut) ; r.tours(liste) les change en cours de vol
 *
 * Enregistrer (pendant le vol, à chaque image)
 *   r.noter(a, s, temps, fumee)     a : état de vol ; s : systèmes (ou null) ; temps du jeu (sinon a.temps) ; fumee : voltige.
 *                                   Mémoire fixe : au-delà de la durée prévue, le plus ancien s’efface. Si le temps recule (reprise
 *                                   au point de passage), la suite abandonnée s’efface aussi.
 *   r.evenement(t, infos, temps)    ajoute un moment fort que l’état de vol ne montre pas ({moteur, txt, vz})
 *   r.evenements                    [{t, temps, x, y, z, moteur, vz, txt, poids}] triés. t : 'decollage' 'touche' 'amerrissage' 'arret'
 *                                   'casse' 'panne' 'feu' 'feu-eteint' 'largage' 'ecope' 'train' 'decroche' 'inverseurs' 'voltige'
 *   r.debut, r.fin, r.duree, r.octets, r.vider()
 *   r.deplacer(dx, dz)              l’origine du monde a glissé (docs/EUROPE.md, § 1) : tout ce qui est noté recule d’autant
 *
 * Relire (vol terminé ou en pause)
 *   r.lire(temps, sortie)           → état de vol complet (a.nord compris), à donner à v.maj, à GG.sim.sons… ; sortie.systemes = {etat, effets} : le
 *                                   miroir de s.etat et de s.effets, tel que GG.sim.systemes les range ; sortie.fumee
 *   r.camera(temps, plan, sortie)   → { x, y, z, cible:{x,y,z}, haut:{x,y,z}, fov (verticale, °), vue:'pilote'|'exterieur', proche,
 *                                   plan (celui qu’on voit vraiment), numero (change à chaque coupe) }
 *                                   plans : GG.sim.ralenti.PLANS. Fonction du temps seul : on peut reculer, sauter, ralentir.
 *   r.poser(camera, vue)            applique cette sortie à une THREE.PerspectiveCamera (format portrait compris)
 *   r.plans()                       [{t0, t1, plan}] du montage automatique : les repères du curseur
 *   r.lecteur                       .aller(temps), .part(0..1), .jouer(), .pause(), .marche, .vitesse (−2..2 : 0.25, 0.5, 1, 2, ou négative),
 *                                   .cinema (ralentit seul aux moments forts), .plan, .maj(dt) → temps, .auBout
 *
 * Exactitude : entre deux notes, la position suit la cubique qui respecte les vitesses, l’assiette celle qui respecte les vitesses de
 * rotation. L’écart avec le vrai vol se compte en millimètres.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI;
  var sqrt = Math.sqrt, abs = Math.abs, max = Math.max, min = Math.min, sin = Math.sin, cos = Math.cos, floor = Math.floor, exp = Math.exp;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function fini(v) { return typeof v === 'number' && v - v === 0; }
  function nb(v, d) { return fini(v) ? v : d; }
  function des(k) { k = Math.imul(k ^ (k >>> 15), 0x2C1B3C6D); k = Math.imul(k ^ (k >>> 12), 0x297A2D39); return ((k ^ (k >>> 15)) >>> 0) / 4294967296; }

  var PLANS = [
    { id: 'auto', nom: 'Montage' }, { id: 'poursuite', nom: 'Poursuite' }, { id: 'aile', nom: 'Aile' }, { id: 'moteur', nom: 'Moteur' }, { id: 'passage', nom: 'Passage' },
    { id: 'piste', nom: 'Bord de piste' }, { id: 'tour', nom: 'Tour' }, { id: 'drone', nom: 'Drone' }, { id: 'poste', nom: 'Poste' }
  ];
  var IPOURSUITE = 1, IAILE = 2, IMOTEUR = 3, IPASSAGE = 4, IPISTE = 5, ITOUR = 6, IDRONE = 7, IPOSTE = 8;
  /* importance d’un moment, pour le montage et le ralenti automatique */
  var POIDS = { touche: 1, amerrissage: 1, casse: 1, feu: 0.95, decollage: 0.9, largage: 0.85, panne: 0.8, decroche: 0.6, voltige: 0.5, 'feu-eteint': 0.45, inverseurs: 0.35, ecope: 0.7, train: 0.3, arret: 0.4 };

  /* prises de vues : m, repère de l’avion (x droite, y haut, z arrière) ; « moteur » et « aile » côté gauche, retournées pour l’autre côté */
  var GEO = {
    cigale: { l: 11, bas: 1.6, poursuite: { recul: 15, haut: 3.6 }, pilote: { x: -0.28, y: 0.47, z: 0.10, fov: 62, tangage: -1.2 }, aile: { x: -4.3, y: 1.35, z: 3.6, vers: { x: 0.6, y: 0.1, z: -3 } }, moteur: { x: -2.7, y: 0.05, z: -5.0, vers: { x: 0.1, y: 0.05, z: -0.6 }, centre: 0 } },
    mistral: { l: 7.8, bas: 1.4, poursuite: { recul: 13, haut: 2.9 }, pilote: { x: 0, y: 0.65, z: 0.12, fov: 62, tangage: -2 }, aile: { x: -3.1, y: 0.75, z: 3.0, vers: { x: 0.5, y: 0.2, z: -3 } }, moteur: { x: -2.4, y: 0.15, z: -4.7, vers: { x: 0.1, y: 0.1, z: -0.5 }, centre: 0 } },
    pelican: { l: 28.6, bas: 3, poursuite: { recul: 34, haut: 8.5 }, pilote: { x: -0.5, y: 0.62, z: -5.55, fov: 62, tangage: -2 }, aile: { x: -11.5, y: 3.4, z: 9, vers: { x: 1.5, y: 0.2, z: -6 } }, moteur: { x: -8.6, y: 3.0, z: -9.6, vers: { x: -3.2, y: 1.5, z: -2.6 }, centre: 3.9 } },
    comete: { l: 37.5, bas: 3.8, poursuite: { recul: 52, haut: 11.5 }, pilote: { x: -0.53, y: 0.9, z: -14.9, fov: 62, tangage: -2 }, aile: { x: -3.3, y: 1.7, z: 11.5, vers: { x: -9.5, y: -0.9, z: -1.5 } }, moteur: { x: -10.2, y: -0.7, z: -12.4, vers: { x: -4.6, y: -0.9, z: -3.4 }, centre: 5.75 } }
  };
  function geometrie(id, cam) {
    var P = GG.sim.vol && GG.sim.vol.AVIONS && GG.sim.vol.AVIONS[id], b = GEO[id], g = {}, k, i, E;
    if (!b) {          /* avion que ce fichier ne connaît pas : la Comète, mise à l’échelle */
      k = P ? P.longueur / 37.5 : 1; E = GEO.comete; b = { l: max(P ? P.longueur : 37.5, P ? P.envergure : 34), bas: E.bas * k };
      b.poursuite = { recul: E.poursuite.recul * k, haut: E.poursuite.haut * k }; b.pilote = { x: -0.53, y: 0.9, z: -(P ? P.longueur : 37.5) * 0.4, fov: 62, tangage: -2 };
      ['aile', 'moteur'].forEach(function (n) { var q = E[n]; b[n] = { x: q.x * k, y: q.y * k, z: q.z * k, vers: { x: q.vers.x * k, y: q.vers.y * k, z: q.vers.z * k } }; });
      b.moteur.centre = 5.75 * k;
    }
    for (k in b) g[k] = b[k];
    if (cam) ['poursuite', 'pilote', 'aile', 'moteur'].forEach(function (n) { if (cam[n]) g[n] = cam[n]; });
    g.x = P && P.moteur && P.moteur.x && P.moteur.x.length ? P.moteur.x : g.moteur.centre ? [-g.moteur.centre, g.moteur.centre] : [0];
    /* moteur que montre cette prise de vues : le plus proche de l’endroit visé. Pour les autres (quadriréacteur), on la décale le long de l’aile */
    g.centre = abs(g.x[0]); for (i = 1; i < g.x.length; i++) if (abs(abs(g.x[i]) - abs(g.moteur.vers.x)) < abs(g.centre - abs(g.moteur.vers.x))) g.centre = abs(g.x[i]);
    if (P && P.roues) for (i = 0; i < P.roues.length; i++) g.bas = max(i ? g.bas : 0, -P.roues[i].y);
    return g;
  }

  /* ================================================================== 1. création */

  var NC = 61, NR = 8, NM = 4;          /* canaux rapides ; roues et moteurs au plus */
  var B_SOL = 1, B_FLOTTE = 2, B_AVERT = 4, B_PROTEGE = 8, B_AUTO = 16, B_ECOPE = 32, B_LARGUE = 64, B_PANNE = 128, B_CASSE = 256, B_ILS = 512, B_TRAIN = 1024, B_FUMEE = 2048, B_COUPE = 4096, B_ROUE = 65536;
  var CENT = { secondes: 180, hz: 25 };

  function etatVide(id) {
    var e = {
      id: id || '', nom: '', x: 0, y: 0, z: 0, q: { x: 0, y: 0, z: 0, w: 1 }, v: { x: 0, y: 0, z: 0 }, w: { x: 0, y: 0, z: 0 },
      vi: 0, vv: 0, vz: 0, vsol: 0, vs: 0, mach: 0, vmax: 0, cap: 0, nord: 0, route: 0, tangage: 0, roulis: 0, alpha: 0, beta: 0, pente: 0, g: 1, bille: 0, accel: { x: 0, y: 0, z: 0 },
      altitude: 0, hauteur: 0, regime: 0, tours: 0, charge: 0, poussee: 0, gaz: 0, inverseurs: 0, regimes: [0, 0],
      volets: 0, train: 1, aerofreins: 0, decrochage: 0, avertisseur: false, survitesse: 0, protege: false, automanette: false, auSol: false, flotte: false,
      roues: [], gouvernes: { aileron: 0, profondeur: 0, direction: 0, roulette: 0 }, compensateur: 0, vitesseRoue: 0,
      carburant: 0, eau: 0, debitEau: 0, ecope: false, fret: 0, masse: 0, panne: false, casse: null, piste: null, axe: null, evenements: [], temps: 0, _: { typeSol: 'piste' },
      ils: { actif: false, loc: 0, pente: 0, distance: 0 }, commandes: { train: true, aerofreins: 0, inverseurs: 0, largage: false }, largage: false, fumee: false, systemes: { etat: null, effets: null }, effets: null, ralenti: true
    };
    return e;
  }

  function creer(o) {
    o = o || {};
    var secondes = borne(nb(o.secondes, CENT.secondes), 5, 900), hz = borne(nb(o.hz, CENT.hz), 5, 60), M = o.monde || null;
    /* six notes de plus par seconde au maximum, réservées aux chocs */
    var CAP = Math.ceil(secondes * (hz + 6)) + 8, T = new Float64Array(CAP), X = new Float64Array(CAP), Y = new Float64Array(CAP), Z = new Float64Array(CAP), D = new Float32Array(CAP * NC), F = new Uint32Array(CAP), TS = new Uint8Array(CAP), PST = new Uint8Array(CAP);
    var n = 0, tete = 0, nRoues = 3, nMot = 2, version = 0, causes = [''], MOTS = [null];
    /* 0 prochaine note, 1 dernier temps vu, 2 jetons de choc, 3 vz, 4 carburant…  (un tableau : rien ne se crée quand un nombre change) */
    var H = new Float64Array(16), avant = 0, G = null, idAvion = '', EV = [], RES = [], i;
    for (i = 0; i < 80; i++) RES.push({ t: '', temps: 0, x: 0, y: 0, z: 0, moteur: 0, vz: 0, txt: '', poids: 0 });

    var r = { debut: 0, fin: 0, duree: 0, evenements: EV, octets: 0, etat: etatVide(), secondes: secondes, monde: M };

    function rang(k) { k = tete - n + k; return k < 0 ? k + CAP : k; }
    function mot(v) { var j = MOTS.indexOf(v); if (j < 0) { if (MOTS.length > 250) return 0; j = MOTS.push(v) - 1; } return j; }
    function bornes() {
      if (!n) { r.debut = r.fin = r.duree = 0; return; }
      r.fin = T[rang(n - 1)]; r.debut = max(T[rang(0)], r.fin - secondes); r.duree = r.fin - r.debut;
    }

    /* ---------------------------------------------------------------- noter */
    function noter(a, s, temps, fumee) {
      if (!a) return;
      var t = nb(temps, a.temps), j, c, dt, coupe = false, choc, du, f, k, e, R = a.roues || [];
      if (!fini(t) || !fini(a.x + a.y + a.z)) return;
      if (a.id !== idAvion) { if (n) vider(); idAvion = a.id; G = geometrie(a.id, r.cameras || o.cameras); nRoues = min(NR, R.length); nMot = min(NM, max(1, (a.regimes || []).length)); }
      if (n && t < H[1] - 1e-9) { reculer(t); coupe = true; }
      if (n && t - H[1] < 1e-7) return;                      /* pause : rien de neuf */
      dt = n ? t - H[1] : 0;
      guetter(a, s, t, dt);
      H[1] = t; H[2] = min(12, H[2] + dt * 6);

      /* une note tous les 1/hz ; et tout de suite quand une roue touche ou que la vitesse saute */
      f = (a.auSol ? B_SOL : 0) | (a.flotte ? B_FLOTTE : 0) | (a.avertisseur ? B_AVERT : 0) | (a.protege ? B_PROTEGE : 0) | (a.automanette ? B_AUTO : 0) | (a.ecope ? B_ECOPE : 0) | (a.debitEau > 1 || a.largage || a.commandes && a.commandes.largage ? B_LARGUE : 0) |
        (a.panne ? B_PANNE : 0) | (a.casse ? B_CASSE : 0) | (a.ils && a.ils.actif ? B_ILS : 0) | (!a.commandes || a.commandes.train !== false ? B_TRAIN : 0) | (fumee ? B_FUMEE : 0);
      for (j = 0; j < nRoues; j++) if (R[j] && R[j].contact) f |= B_ROUE << j;
      choc = false;
      if (n) {
        k = rang(n - 1); c = k * NC;
        choc = ((f ^ F[k]) & (B_CASSE | B_ROUE * 255)) !== 0 || abs(a.v.x - D[c]) + abs(a.v.y - D[c + 1]) + abs(a.v.z - D[c + 2]) > 1.6;
        /* l’avion n’est pas allé là en volant : reprise, départ ailleurs. On ne dessinera rien entre les deux */
        e = t - T[k]; du = 6 + 1.6 * e * (abs(a.v.x) + abs(a.v.y) + abs(a.v.z) + abs(D[c]) + abs(D[c + 1]) + abs(D[c + 2]));
        if (abs(a.x - X[k]) + abs(a.y - Y[k]) + abs(a.z - Z[k]) > du || e > 2) coupe = true;
      }
      du = !n || t >= H[0] - 1e-6;
      if (!du && !coupe && !(choc && H[2] >= 1)) return;
      if (du) { H[0] += 1 / hz; if (H[0] < t - 1 / hz || H[0] > t + 1 / hz || !n) H[0] = t + 1 / hz; } else H[2] -= 1;

      k = tete; c = k * NC; tete = (tete + 1) % CAP; if (n < CAP) n++;
      T[k] = t; X[k] = a.x; Y[k] = a.y; Z[k] = a.z; F[k] = f | (coupe ? B_COUPE : 0); TS[k] = mot(a._ && a._.typeSol || 'piste'); PST[k] = mot(a.piste || null);
      D[c] = a.v.x; D[c + 1] = a.v.y; D[c + 2] = a.v.z; D[c + 3] = a.q.x; D[c + 4] = a.q.y; D[c + 5] = a.q.z; D[c + 6] = a.q.w; D[c + 7] = a.w.x; D[c + 8] = a.w.y; D[c + 9] = a.w.z;
      D[c + 10] = a.vi; D[c + 11] = a.vv; D[c + 12] = a.vs; D[c + 13] = a.mach; D[c + 14] = a.alpha; D[c + 15] = a.beta; D[c + 16] = a.g; D[c + 17] = a.bille; D[c + 18] = a.hauteur; D[c + 19] = a.regime;
      D[c + 20] = a.tours; D[c + 21] = a.gaz; D[c + 22] = +a.inverseurs; D[c + 23] = a.volets; D[c + 24] = +a.train; D[c + 25] = a.aerofreins; D[c + 26] = +a.decrochage; D[c + 27] = a.charge; D[c + 28] = a.poussee; D[c + 29] = +a.survitesse;
      e = a.gouvernes; D[c + 30] = e.aileron; D[c + 31] = e.profondeur; D[c + 32] = e.direction; D[c + 33] = e.roulette || 0;
      D[c + 34] = a.compensateur || 0; D[c + 35] = a.vitesseRoue || 0; D[c + 36] = a.carburant || 0; D[c + 37] = a.eau || 0; D[c + 38] = a.debitEau || 0; D[c + 39] = a.fret || 0; D[c + 40] = a.masse || 0;
      e = a.accel; if (e) { D[c + 41] = e.x; D[c + 42] = e.y; D[c + 43] = e.z; }
      e = a.ils; D[c + 44] = e && e.loc || 0; D[c + 45] = e && e.pente || 0; D[c + 46] = e && e.distance || 0;
      e = a.regimes; for (j = 0; j < NM; j++) D[c + 47 + j] = e && j < e.length ? e[j] : 0;
      for (j = 0; j < NR; j++) D[c + 51 + j] = j < nRoues && R[j] ? R[j].tasse : 0;
      D[c + 59] = nb(a.altitude, a.y); D[c + 60] = nb(a.nord, 0);
      noterLent(a, s, t);
      version++; bornes(); purger();
    }

    /* le temps est revenu en arrière : on oublie la suite */
    function reculer(t) {
      while (n && T[rang(n - 1)] >= t - 1e-9) { n--; tete = (tete - 1 + CAP) % CAP; }
      while (nL && TL[(teteL - 1 + CAPL) % CAPL] >= t - 1e-9) { nL--; teteL = (teteL - 1 + CAPL) % CAPL; }
      while (EV.length && EV[EV.length - 1].temps > t) RES.push(EV.pop());
      H[0] = t; H[1] = n ? T[rang(n - 1)] : 0; avant = 0; H[4] = 0; version++; bornes();
    }
    function vider() { n = tete = nL = teteL = 0; H.fill(0); avant = 0; while (EV.length) RES.push(EV.pop()); causes.length = 1; version++; bornes(); }

    /* ---------------------------------------------------------------- moments forts, déduits de l’état de vol */
    function purger() { while (EV.length && (EV[0].temps < r.debut - 1e-6 || EV.length > 64)) { RES.push(EV[0]); for (var j = 1; j < EV.length; j++) EV[j - 1] = EV[j]; EV.length--; } }
    function ajoute(t, temps, a, moteur, vz, txt) {
      var j, e;
      for (j = EV.length - 1; j >= 0 && EV[j].temps > temps - 1; j--) if (EV[j].t === t && EV[j].moteur === (moteur || 0) && abs(EV[j].temps - temps) < 1) { if (txt) EV[j].txt = txt; if (vz) EV[j].vz = vz; return EV[j]; }
      e = RES.pop(); if (!e) return null;
      e.t = t; e.temps = temps; e.moteur = moteur || 0; e.vz = vz || 0; e.txt = txt || ''; e.poids = POIDS[t] || 0.5; e.x = a ? a.x : 0; e.y = a ? a.y : 0; e.z = a ? a.z : 0;
      EV.push(e); for (j = EV.length - 1; j > 0 && EV[j - 1].temps > EV[j].temps; j--) { EV[j] = EV[j - 1]; EV[j - 1] = e; }
      return e;
    }
    /* H : 3 vz d’avant, 4 depuis quand rien ne touche, 5 vitesse au sol la plus forte, 6 eau d’avant, 7 fret, 8 train, 9 pannes connues, 10 11 12 où l’on a quitté le sol, 13 vitesse de chute au toucher.
       avant (bits) : 1 on touche, 2 cassé, 4 panne, 8 décroché, 16 inverseurs, 32 voltige, 64 on largue, 128 on écope, 256 flotte, 512 déjà vu, 1024 a quitté le sol, 4096… feu par moteur */
    function guetter(a, s, t, dt) {
      var j, sol = !!a.flotte, e, m, neuf = !(avant & 512), b = avant, d;
      if (a.roues) for (j = 0; j < a.roues.length; j++) if (a.roues[j] && a.roues[j].contact) sol = true;
      if (neuf) { b = 512 | (sol ? 1 : 0) | (a.flotte ? 256 : 0) | (a.casse ? 2 : 0) | (a.panne ? 4 : 0); H[4] = 0; H[5] = 0; }
      else {
        if (sol && !(b & 1)) {
          if (H[4] > 0.4) { if (a.flotte) ajoute('amerrissage', t, a, 0, max(0, -H[3])); else if (!(b & 1024) || H[4] > 1) ajoute('touche', t, a, 0, max(0, -H[3])); }
          b = (b | 1) & ~1024; H[4] = 0; H[5] = nb(a.vsol, 0);
        } else if (!sol) {
          if (b & 1) { b = b & ~1 | 1024; H[4] = 0; H[10] = a.x; H[11] = a.y; H[12] = a.z; H[14] = t; }
          H[4] += dt;
          if ((b & 1024) && H[4] > 1 && a.hauteur > 3) { b &= ~1024; e = ajoute('decollage', H[14], a); if (e) { e.x = H[10]; e.y = H[11]; e.z = H[12]; } }
        } else { H[5] = max(H[5], nb(a.vsol, 0)); if (H[5] > 12 && a.vsol < 0.4) { ajoute('arret', t, a); H[5] = 0; } }
        if (a.casse && !(b & 2)) { b |= 2; ajoute('casse', t, a, 0, 0, typeof a.casse === 'string' ? a.casse : ''); causes[1] = a.casse; }
        if (a.panne && !(b & 4)) { b |= 4; ajoute('panne', t, a); } else if (!a.panne) b &= ~4;
        if (a.decrochage > 0.6 && !sol) { if (!(b & 8)) ajoute('decroche', t, a); b |= 8; } else if (a.decrochage < 0.2) b &= ~8;
        if (a.inverseurs > 0.4 && sol) { if (!(b & 16)) ajoute('inverseurs', t, a); b |= 16; } else if (!(a.inverseurs > 0.1)) b &= ~16;
        d = abs(nb(a.roulis, 0)); if (!sol && !a.casse && (d > 110 || abs(nb(a.tangage, 0)) > 55)) { if (!(b & 32)) ajoute('voltige', t, a); b |= 32; } else if (d < 45 && abs(nb(a.tangage, 0)) < 30) b &= ~32;
        d = dt > 0 && nb(a.eau, 0) < H[6] - 60 * dt; if (d || nb(a.fret, 0) < H[7] - 1) { if (!(b & 64)) ajoute('largage', t, a); b |= 64; } else if (dt > 0) b &= ~64;
        if (a.ecope) { if (!(b & 128)) ajoute('ecope', t, a); b |= 128; } else b &= ~128;
        if ((+a.train > 0.5) !== (H[8] > 0.5) && !sol) ajoute('train', t, a, 0, 0, +a.train > 0.5 ? 'sorti' : 'rentré');
      }
      m = s && s.etat && s.etat.moteurs;
      if (m) for (j = 0; j < m.length && j < 8; j++) {
        d = 4096 << j;
        if (m[j] && m[j].feu) { if (!(b & d) && !neuf) ajoute('feu', t, a, j + 1); b |= d; } else { if (b & d) ajoute('feu-eteint', t, a, j + 1); b &= ~d; }
      }
      if (s && s.pannes) { if (s.pannes.length > H[9] && !neuf) { e = s.pannes[s.pannes.length - 1]; if (e && !/feu|incendie/.test(e.id || '')) ajoute('panne', t, a, nb(e.moteur, 0), 0, e.nom || ''); } H[9] = s.pannes.length; }
      avant = b; H[3] = nb(a.vz, 0); H[6] = nb(a.eau, 0); H[7] = nb(a.fret, 0); H[8] = +a.train;
    }

    /* ---------------------------------------------------------------- systèmes : un miroir de s.etat et de s.effets, cinq fois par seconde */
    /*
     * On parcourt une fois la structure pour en relever toutes les valeurs simples ; ensuite, on les recopie sans rien créer. Le
     * miroir reste donc juste si les systèmes gagnent des cadrans.
     */
    var HL = 5, CAPL = Math.ceil(secondes * HL) + 6, TL = new Float64Array(CAPL), DL = null, nL = 0, teteL = 0, NOEUDS = [], FEUILLES = [], LUL = new Float64Array(3), PUITS = {}, miroir = { etat: null, effets: null }, DIT = [null, '', true, false];
    function visiter(src, but, parent, prof) {
      var iN = NOEUDS.length, k, v, l = Array.isArray(src) ? src.length : -1, cles, j;
      NOEUDS.push({ parent: parent.i, cle: parent.cle, src: src });
      cles = l < 0 ? Object.keys(src) : null; l = cles ? cles.length : l;
      for (j = 0; j < l; j++) {
        k = cles ? cles[j] : j; v = src[k];
        if (typeof v === 'function' || (cles && k.charAt(0) === '_')) continue;
        if (v && typeof v === 'object') { if (prof < 4) { but[k] = Array.isArray(v) ? [] : {}; visiter(v, but[k], { i: iN, cle: k }, prof + 1); } } else if (FEUILLES.length < 420) { but[k] = v; FEUILLES.push({ i: iN, cle: k, but: but, genre: typeof v === 'number' ? 0 : typeof v === 'boolean' ? 1 : 2 }); }
      }
    }
    function noterLent(a, s, t) {
      var j, q, v, c, N, L = FEUILLES.length, eff = s && s.effets || a.effets;
      if (!(s && s.etat) && !eff) return;
      if (!DL) {
        var src = { etat: s && s.etat || null, effets: eff || null };
        NOEUDS.push({ parent: -1, cle: '', src: src });
        if (src.etat) { miroir.etat = {}; visiter(src.etat, miroir.etat, { i: 0, cle: 'etat' }, 0); }
        if (src.effets) { miroir.effets = {}; visiter(src.effets, miroir.effets, { i: 0, cle: 'effets' }, 0); }
        L = FEUILLES.length; DL = new Float32Array(CAPL * max(1, L)); peser();
      }
      if (nL && t < TL[(teteL - 1 + CAPL) % CAPL] + 1 / HL - 1e-6) return;
      N = NOEUDS; N[0].src.etat = s && s.etat || PUITS; N[0].src.effets = eff || PUITS;
      for (j = 1; j < N.length; j++) { v = N[N[j].parent].src[N[j].cle]; N[j].src = v && typeof v === 'object' ? v : PUITS; }
      c = teteL * L; TL[teteL] = t; teteL = (teteL + 1) % CAPL; if (nL < CAPL) nL++;
      for (j = 0; j < L; j++) {
        q = FEUILLES[j]; v = N[q.i].src[q.cle];
        if (q.genre === 0) DL[c + j] = typeof v === 'number' && v - v === 0 ? v : 0; else if (q.genre === 1) DL[c + j] = v ? 1 : 0; else { v = v === undefined ? null : v; q = DIT.indexOf(v); if (q < 0) q = DIT.length < 400 ? DIT.push(v) - 1 : 0; DL[c + j] = q; }
      }
    }
    function lireLent(t, sortie) {
      var a = 0, b = nL - 1, m, i0, i1, u, j, q, L = FEUILLES.length, base = teteL - nL, c0, c1;
      sortie.systemes.etat = miroir.etat; sortie.systemes.effets = sortie.effets = miroir.effets;
      if (!nL) return;
      while (a < b) { m = (a + b + 1) >> 1; if (TL[(base + m + CAPL) % CAPL] <= t) a = m; else b = m - 1; }
      i0 = (base + a + CAPL) % CAPL; i1 = a < nL - 1 ? (i0 + 1) % CAPL : i0; u = TL[i1] - TL[i0]; u = u > 0 && u < 1 ? borne((t - TL[i0]) / u, 0, 1) : 0; c0 = i0 * L; c1 = i1 * L;
      for (j = 0; j < L; j++) { q = FEUILLES[j]; q.but[q.cle] = q.genre === 0 ? DL[c0 + j] + (DL[c1 + j] - DL[c0 + j]) * u : q.genre === 1 ? DL[c0 + j] > 0.5 : DIT[DL[c0 + j]]; }
    }
    function peser() { r.octets = T.byteLength + X.byteLength * 3 + D.byteLength + F.byteLength + TS.byteLength * 2 + TL.byteLength + (DL ? DL.byteLength : 0) + NK * 8 * CH.length + 6 * MAXP * 8; }

    /* ---------------------------------------------------------------- lire */
    /* E : 0-2 position, 3-5 vitesse, 6-9 assiette ; I0, I1 et E[10] : les deux notes voisines et la part de la seconde */
    var E = new Float64Array(14), I0 = 0, I1 = 0;
    function chercher(t) {
      var a = 0, b = n - 1, m;
      while (a < b) { m = (a + b + 1) >> 1; if (T[rang(m)] <= t) a = m; else b = m - 1; }
      return a;
    }
    function situer(t) {
      var k = chercher(t), h, u, u2, u3, a, b, c, d, i0 = rang(k), i1 = k < n - 1 ? rang(k + 1) : i0, p = i0 * NC, q = i1 * NC, x, y, z, w, wx, wy, wz, s, l;
      if (i1 !== i0 && F[i1] & B_COUPE) i1 = i0;
      I0 = i0; I1 = i1; h = T[i1] - T[i0]; u = h > 0 ? borne((t - T[i0]) / h, 0, 1) : 0; E[10] = u;
      if (i1 === i0) {
        E[0] = X[i0]; E[1] = Y[i0]; E[2] = Z[i0]; for (a = 0; a < 7; a++) E[3 + a] = D[p + a];
        /* hors de l’enregistrement ou au bord d’une coupe : on prolonge tout droit, un instant */
        u = borne(t - T[i0], -0.5, 0.5); E[0] += E[3] * u; E[1] += E[4] * u; E[2] += E[5] * u; return;
      }
      u2 = u * u; u3 = u2 * u; a = 2 * u3 - 3 * u2 + 1; b = (u3 - 2 * u2 + u) * h; c = 3 * u2 - 2 * u3; d = (u3 - u2) * h;
      E[0] = a * X[i0] + b * D[p] + c * X[i1] + d * D[q]; E[1] = a * Y[i0] + b * D[p + 1] + c * Y[i1] + d * D[q + 1]; E[2] = a * Z[i0] + b * D[p + 2] + c * Z[i1] + d * D[q + 2];
      E[3] = D[p] + (D[q] - D[p]) * u; E[4] = D[p + 1] + (D[q + 1] - D[p + 1]) * u; E[5] = D[p + 2] + (D[q + 2] - D[p + 2]) * u;
      /* dq/dt = ½ q ⊗ ω, ω dans les axes de l’avion */
      s = D[p + 3] * D[q + 3] + D[p + 4] * D[q + 4] + D[p + 5] * D[q + 5] + D[p + 6] * D[q + 6] < 0 ? -1 : 1;
      x = D[p + 3]; y = D[p + 4]; z = D[p + 5]; w = D[p + 6]; wx = 0.5 * D[p + 7]; wy = 0.5 * D[p + 8]; wz = 0.5 * D[p + 9];
      E[6] = a * x + b * (w * wx + y * wz - z * wy); E[7] = a * y + b * (w * wy + z * wx - x * wz); E[8] = a * z + b * (w * wz + x * wy - y * wx); E[9] = a * w - b * (x * wx + y * wy + z * wz);
      x = s * D[q + 3]; y = s * D[q + 4]; z = s * D[q + 5]; w = s * D[q + 6]; wx = 0.5 * D[q + 7]; wy = 0.5 * D[q + 8]; wz = 0.5 * D[q + 9];
      E[6] += c * x + d * (w * wx + y * wz - z * wy); E[7] += c * y + d * (w * wy + z * wx - x * wz); E[8] += c * z + d * (w * wz + x * wy - y * wx); E[9] += c * w - d * (x * wx + y * wy + z * wz);
      l = 1 / (sqrt(E[6] * E[6] + E[7] * E[7] + E[8] * E[8] + E[9] * E[9]) || 1); E[6] *= l; E[7] *= l; E[8] *= l; E[9] *= l;
    }
    function L(k) { var p = I0 * NC + k; return D[p] + (D[I1 * NC + k] - D[p]) * E[10]; }          /* un canal, à l’instant situé */
    function lire(t, e) {
      e = e || r.etat; t = borne(nb(t, r.fin), r.debut, r.fin);
      if (!n) return e;
      if (!e.systemes || !e.gouvernes || !e.ils) { var v0 = etatVide(idAvion), k0; for (k0 in v0) if (e[k0] === undefined) e[k0] = v0[k0]; }
      situer(t);
      var f = F[I0], j, x = E[6], y = E[7], z = E[8], w = E[9], vh;
      e.id = idAvion; e.temps = t; e.x = E[0]; e.y = E[1]; e.z = E[2]; e.v.x = E[3]; e.v.y = E[4]; e.v.z = E[5]; e.q.x = x; e.q.y = y; e.q.z = z; e.q.w = w; e.w.x = L(7); e.w.y = L(8); e.w.z = L(9);
      vh = sqrt(E[3] * E[3] + E[5] * E[5]); e.vz = E[4]; e.vsol = vh; e.pente = vh > 1 ? Math.atan2(E[4], vh) * DEG : 0;
      /* mêmes formules que le modèle de vol */
      e.tangage = Math.asin(borne(-2 * (y * z - x * w), -1, 1)) * DEG; e.roulis = Math.atan2(-2 * (x * y + z * w), 1 - 2 * (x * x + z * z)) * DEG; e.cap = (Math.atan2(-2 * (x * z + y * w), 1 - 2 * (x * x + y * y)) * DEG + 360) % 360; e.route = vh > 1 ? (Math.atan2(E[3], -E[5]) * DEG + 360) % 360 : e.cap;
      e.vi = L(10); e.vv = L(11); e.vs = L(12); e.mach = L(13); e.alpha = L(14); e.beta = L(15); e.g = L(16); e.bille = L(17); e.hauteur = L(18); e.regime = L(19); e.tours = L(20); e.gaz = L(21); e.inverseurs = L(22); e.volets = L(23); e.train = L(24);
      e.aerofreins = L(25); e.decrochage = L(26); e.charge = L(27); e.poussee = L(28); e.survitesse = L(29); e.gouvernes.aileron = L(30); e.gouvernes.profondeur = L(31); e.gouvernes.direction = L(32); e.gouvernes.roulette = L(33);
      e.compensateur = L(34); e.vitesseRoue = L(35); e.carburant = L(36); e.eau = L(37); e.debitEau = L(38); e.fret = L(39); e.masse = L(40); e.accel.x = L(41); e.accel.y = L(42); e.accel.z = L(43); e.ils.loc = L(44); e.ils.pente = L(45); e.ils.distance = L(46); e.altitude = L(59); e.nord = L(60);
      while (e.regimes.length < nMot) e.regimes.push(0); for (j = 0; j < nMot; j++) e.regimes[j] = L(47 + j);
      while (e.roues.length < nRoues) e.roues.push({ contact: false, tasse: 0, x: 0, y: 0, z: 0 });
      var P = GG.sim.vol && GG.sim.vol.AVIONS && GG.sim.vol.AVIONS[idAvion], o_, rx, ry, rz;
      /* la vitesse limite baisse avec l’altitude : même formule que le modèle de vol, l’air rare se lisant dans l’écart entre les deux vitesses */
      e.vmax = P ? GG.sim.vol.vitesseLimite ? GG.sim.vol.vitesseLimite(P, e.vv > 5 ? borne(e.vi * e.vi / (e.vv * e.vv), 0.1, 1.2) : 1) : P.vitesses.vne : 0;
      for (j = 0; j < nRoues; j++) {
        o_ = e.roues[j]; o_.contact = (f & (B_ROUE << j)) !== 0; o_.tasse = L(51 + j);
        if (P && P.roues[j]) { rx = P.roues[j].x; ry = P.roues[j].y + o_.tasse; rz = P.roues[j].z; o_.x = e.x + tourneX(x, y, z, w, rx, ry, rz); o_.y = e.y + tourneY(x, y, z, w, rx, ry, rz); o_.z = e.z + tourneZ(x, y, z, w, rx, ry, rz); }
      }
      e.auSol = (f & B_SOL) !== 0; e.flotte = (f & B_FLOTTE) !== 0; e.avertisseur = (f & B_AVERT) !== 0; e.protege = (f & B_PROTEGE) !== 0; e.automanette = (f & B_AUTO) !== 0; e.ecope = (f & B_ECOPE) !== 0; e.largage = e.commandes.largage = (f & B_LARGUE) !== 0;
      e.panne = (f & B_PANNE) !== 0; e.casse = f & B_CASSE ? causes[1] || 'perdu' : null; e.ils.actif = (f & B_ILS) !== 0; e.commandes.train = (f & B_TRAIN) !== 0; e.commandes.aerofreins = e.aerofreins; e.commandes.inverseurs = e.inverseurs; e.fumee = (f & B_FUMEE) !== 0;
      e._.typeSol = MOTS[TS[I0]] || 'piste'; e.piste = MOTS[PST[I0]] || null;
      if (DL) lireLent(t, e);
      return e;
    }
    function tourneX(x, y, z, w, a, b, c) { return (1 - 2 * (y * y + z * z)) * a + 2 * (x * y - z * w) * b + 2 * (x * z + y * w) * c; }
    function tourneY(x, y, z, w, a, b, c) { return 2 * (x * y + z * w) * a + (1 - 2 * (x * x + z * z)) * b + 2 * (y * z - x * w) * c; }
    function tourneZ(x, y, z, w, a, b, c) { return 2 * (x * z - y * w) * a + 2 * (y * z + x * w) * b + (1 - 2 * (x * x + y * y)) * c; }

    /* ================================================================== 2. la préparation des prises de vues */
    /*
     * Un cadreur voit venir l’avion : il ne le suit pas image par image, il anticipe. Comme tout le vol est connu, chaque trajet de
     * caméra se calcule d’avance : des nœuds tous les dixièmes de seconde, lissés sur ce qui précède ET sur ce qui suit, relevés
     * au-dessus du terrain, puis reliés par une spline dont l’accélération est continue. Aucun à-coup possible, dans les deux sens.
     */
    var PN = 0.1, NK = Math.ceil(secondes / PN) + 12, CH = [], nk = 0, TN0 = 0, fait = -1;
    function canal() { var c = new Float64Array(NK); CH.push(c); return c; }
    var BX = canal(), BY = canal(), BZ = canal(), PX = canal(), PY = canal(), PZ = canal(), DX = canal(), DY = canal(), DZ = canal(), UX = canal(), UY = canal(), UZ = canal(), A1 = canal(), A2 = canal(), A3 = canal(), SH = canal();
    var QX = canal(), QY = canal(), QZ = canal(), RX = canal(), RY = canal(), RZ = canal(), GL = canal(), WX = canal(), WY = canal(), WZ = canal(), SG = new Int16Array(NK), SA = [], SB = [], ST0 = [], ST1 = [];

    /* moyenne en cloche, arrêtée aux coupes ; au bord, on prolonge en miroir autour du dernier point (une ligne droite reste droite) */
    var NOYAU = new Float64Array(80);
    function bord(c, i, a, b) { return i < a ? 2 * c[a] - c[min(b, 2 * a - i)] : i > b ? 2 * c[b] - c[max(a, 2 * b - i)] : c[i]; }
    function adoucir(src, but, sigma) {
      var R = min(79, Math.ceil(3 * sigma / PN)), j, k, s, w = 0, a, b;
      for (j = 0; j <= R; j++) { NOYAU[j] = exp(-0.5 * j * j * PN * PN / (sigma * sigma)); w += (j ? 2 : 1) * NOYAU[j]; }
      for (k = 0; k < nk; k++) { a = SA[SG[k]]; b = SB[SG[k]]; s = NOYAU[0] * src[k]; for (j = 1; j <= R; j++) s += NOYAU[j] * (bord(src, k - j, a, b) + bord(src, k + j, a, b)); SH[k] = s / w; }
      for (k = 0; k < nk; k++) but[k] = SH[k];
    }
    /* de quoi rester au-dessus : maximum glissant, puis cloche pas plus large que la fenêtre du maximum → jamais en dessous du besoin.
       Plus il faut monter haut, plus on s’y prend tôt : environ 1 g au plus */
    function relever(cx, cy, cz, marge) {
      var k, j, a, b, m, R, w = 0, s, sg;
      for (k = 0; k < nk; k++) { m = plancher(cx[k], cy[k], cz[k], marge); if (k + 1 < nk && SG[k + 1] === SG[k]) m = max(m, plancher((cx[k] + cx[k + 1]) / 2, (cy[k] + cy[k + 1]) / 2, (cz[k] + cz[k + 1]) / 2, marge)); A1[k] = max(0, m - cy[k]); }
      for (m = 0, k = 0; k < nk; k++) m = max(m, A1[k]);
      if (!(m > 0)) return;
      sg = borne(sqrt(m * 0.242 / 9), 0.4, 1.8) / PN; R = Math.ceil(3 * sg);
      for (k = 0; k < nk; k++) { a = max(SA[SG[k]], k - R); b = min(SB[SG[k]], k + R); m = 0; for (j = a; j <= b; j++) m = max(m, A1[j]); A2[k] = m; }
      for (j = 0; j <= R; j++) { NOYAU[j] = exp(-0.5 * j * j / (sg * sg)); w += (j ? 2 : 1) * NOYAU[j]; }
      for (k = 0; k < nk; k++) { a = SA[SG[k]]; b = SB[SG[k]]; s = NOYAU[0] * A2[k]; for (j = 1; j <= R; j++) s += NOYAU[j] * (A2[max(a, k - j)] + A2[min(b, k + j)]); SH[k] = s / w; }
      for (k = 0; k < nk; k++) cy[k] += SH[k];
    }
    function sol(x, z) { return M && M.hauteur ? max(0, M.hauteur(x, z)) : 0; }
    function gene(x, y, z, rayon) { var q; if (!M || !M.obstacle) return 0; q = M.obstacle(x, y, z, rayon); return q ? nb(q.haut, y + 10) : 0; }
    function plancher(x, y, z, marge) { var h = sol(x, z) + marge, g = y < h + 260 ? gene(x, max(y, h), z, 6) : 0; return g ? max(h, g + 4) : h; }

    /* ligne de visée : 1 si rien ne cache l’avion, sinon 0. Points serrés aux deux bouts, là où un mur ou une crête gêne le plus */
    function visee(cx, cy, cz, t) {
      var j, x, y, z, u, d;
      situer(t); x = E[0]; y = E[1]; z = E[2]; d = sqrt((x - cx) * (x - cx) + (y - cy) * (y - cy) + (z - cz) * (z - cz));
      for (j = 1; j < 22; j++) {
        u = 0.5 - 0.5 * cos(PI * j / 22); if (u * d < 2.5 || (1 - u) * d < G.l * 0.4) continue;
        var px = cx + (x - cx) * u, py = cy + (y - cy) * u, pz = cz + (z - cz) * u, h = sol(px, pz);
        if (py < h + 0.05) return 0;
        if (py < h + 90 && gene(px, py, pz, 0.8)) return 0;
      }
      return 1;
    }

    function preparer() {
      if (fait === version) return;
      fait = version; nk = 0; nP = 0; TUI.length = 0; MOM.length = 0;
      if (n < 2) return;
      var k, t, seg = 0, s, x, y, z, w, fx, fy, fz, ux, uy, uz, vx, vy, vz, l, m, g, a, b;
      G = geometrie(idAvion, r.cameras || o.cameras); M = r.monde || M;
      TN0 = floor(r.debut / PN) * PN; nk = min(NK, Math.ceil((r.fin - TN0) / PN) + 2);
      SA.length = SB.length = ST0.length = ST1.length = 0; SA.push(0); ST0.push(r.debut);
      /* coupes : instants où l’avion a été déplacé */
      for (k = 1; k < n; k++) { m = rang(k); if (F[m] & B_COUPE && T[m] > r.debut) { t = T[m]; a = min(nk, Math.ceil((t - TN0) / PN - 1e-9)); ST1.push(t - 1e-6); ST0.push(t); SB.push(max(SA[SA.length - 1], a - 1)); SA.push(a); } }
      SB.push(nk - 1); ST1.push(r.fin);
      for (k = 0; k < nk; k++) {
        t = TN0 + k * PN; while (seg < SA.length - 1 && k >= SA[seg + 1]) seg++; SG[k] = seg;
        /* un nœud hors de son morceau (bords) : on prolonge tout droit */
        s = borne(t, ST0[seg], ST1[seg]); situer(s); l = t - s;
        BX[k] = E[0] + E[3] * l; BY[k] = E[1] + E[4] * l; BZ[k] = E[2] + E[5] * l;
        x = E[6]; y = E[7]; z = E[8]; w = E[9]; fx = -2 * (x * z + y * w); fy = -2 * (y * z - x * w); fz = -(1 - 2 * (x * x + y * y)); ux = 2 * (x * y - z * w); uy = 1 - 2 * (x * x + z * z); uz = 2 * (y * z + x * w);
        vx = E[3]; vy = E[4]; vz = E[5]; l = sqrt(vx * vx + vy * vy + vz * vz); g = 0.6 * lisse(4, 18, l) / max(l, 1);
        /* direction que suit la caméra : de haut en bas, moitié nez, moitié route ; de côté, le nez seul : elle reste dans l’axe, même si l’avion marche en crabe dans le vent. Mais s’il n’avance
           plus devant lui (l’épave qui glisse à reculons) ou s’il monte à la verticale, la route reprend sa part : le nez et elle s’annuleraient, et l’image se retournerait d’un coup */
        w = fx * fx + fz * fz; m = vx * fx + vz * fz; l = lisse(0.05, 0.48, w) * lisse(0.2, 0.8, m / (sqrt(w * (vx * vx + vz * vz)) || 1)); w = w > 1e-6 ? l * m / w : 0; l = (1 - l) * g;
        DX[k] = fx * 0.4 + fx * w * g + vx * l; DY[k] = fy * 0.4 + vy * g; DZ[k] = fz * 0.4 + fz * w * g + vz * l; UX[k] = ux; UY[k] = uy; UZ[k] = uz; GL[k] = D[I0 * NC + 16];
      }
      adoucir(BX, PX, 0.14); adoucir(BY, PY, 0.14); adoucir(BZ, PZ, 0.14);
      adoucir(DX, DX, 0.8); adoucir(DY, DY, 0.8); adoucir(DZ, DZ, 0.8); adoucir(GL, GL, 0.35);
      for (k = 0; k < nk; k++) { l = 1 / (sqrt(DX[k] * DX[k] + DY[k] * DY[k] + DZ[k] * DZ[k]) || 1); DX[k] *= l; DY[k] *= l; DZ[k] *= l; A3[k] = lisse(0.55, 0.85, abs(DY[k])); }
      /*
       * Le haut de l’image : on le transporte le long du trajet sans le laisser rouler, puis on le ramène doucement vers le ciel. Une
       * boucle se filme ainsi dans son plan, la tête en bas au sommet ; un tonneau tourne devant une caméra qui reste droite.
       */
      for (k = 0; k < nk; k++) {
        a = SA[SG[k]]; b = min(SB[SG[k]], k + 16); fx = DX[k]; fy = DY[k]; fz = DZ[k];
        if (k === a) { m = lisse(0.8, 0.95, abs(fy)); ux = UX[k] * m; uy = UY[k] * m + 1 - m; uz = UZ[k] * m; }
        l = ux * fx + uy * fy + uz * fz; ux -= l * fx; uy -= l * fy; uz -= l * fz; l = 1 / (sqrt(ux * ux + uy * uy + uz * uz) || 1); ux *= l; uy *= l; uz *= l;
        for (m = 0, l = max(a, k - 16); l <= b; l += 2) m = max(m, A3[l]);
        /* angle entre ce haut et la verticale, vu dans l’axe de la caméra */
        x = -fy * fx; y = 1 - fy * fy; z = -fy * fz; w = Math.atan2((uy * fz - uz * fy) * x + (uz * fx - ux * fz) * y + (ux * fy - uy * fx) * z, ux * x + uy * y + uz * z);
        w = borne(1.7 * w, -1.5, 1.5) * (1 - m) * PN; x = fy * uz - fz * uy; y = fz * ux - fx * uz; z = fx * uy - fy * ux; ux = ux * cos(w) - x * sin(w); uy = uy * cos(w) - y * sin(w); uz = uz * cos(w) - z * sin(w);
        BX[k] = ux; BY[k] = uy; BZ[k] = uz;
      }
      adoucir(BX, UX, 0.5); adoucir(BY, UY, 0.5); adoucir(BZ, UZ, 0.5);
      /* l’avion se brise : lui s’arrête net, la caméra continue sur sa lancée et s’arrête après lui */
      tCasse = 1e18; for (k = 0; k < EV.length; k++) if (EV[k].t === 'casse') { tCasse = EV[k].temps; break; }
      for (k = 0; k < nk; k++) { WX[k] = PX[k]; WY[k] = PY[k]; WZ[k] = PZ[k]; }
      if (tCasse < r.fin) {
        situer(max(r.debut, tCasse - 0.15)); l = borne(2.2 * G.l / max(1, sqrt(E[3] * E[3] + E[4] * E[4] + E[5] * E[5])), 0.3, 1.2);
        adoucir(PX, WX, l); adoucir(PY, WY, l); adoucir(PZ, WZ, l);
        for (k = 0; k < nk; k++) { m = lisse(6 * l, 3 * l, abs(TN0 + k * PN - tCasse)); WX[k] = PX[k] + (WX[k] - PX[k]) * m; WY[k] = PY[k] + (WY[k] - PY[k]) * m; WZ[k] = PZ[k] + (WZ[k] - PZ[k]) * m; }
      }
      var R = G.poursuite, az = 0, az0 = 0, tr;
      for (k = 0; k < nk; k++) {
        fx = DX[k]; fy = DY[k]; fz = DZ[k]; ux = UX[k]; uy = UY[k]; uz = UZ[k]; l = ux * fx + uy * fy + uz * fz; ux -= l * fx; uy -= l * fy; uz -= l * fz; l = 1 / (sqrt(ux * ux + uy * uy + uz * uz) || 1); ux *= l; uy *= l; uz *= l; UX[k] = ux; UY[k] = uy; UZ[k] = uz;
        t = TN0 + k * PN; w = R.recul * (0.98 + 0.10 * sin(t * 0.21));
        QX[k] = WX[k] - fx * w + ux * R.haut; QY[k] = WY[k] - fy * w + uy * R.haut; QZ[k] = WZ[k] - fz * w + uz * R.haut;
        /* drone : il tourne lentement autour de l’avion, sans se laisser entraîner par ses virages */
        tr = Math.atan2(fx, -fz); if (!k || SG[k] !== SG[k - 1]) az = az0 = tr; az += Math.atan2(sin(tr - az0), cos(tr - az0)); az0 = tr; A2[k] = az;
      }
      adoucir(A2, A1, 3.5);
      for (k = 0; k < nk; k++) {
        t = TN0 + k * PN; w = G.l * (1.75 + 0.25 * sin(t * 0.13)); m = A1[k] + 0.5 + t * 0.085; g = G.l * (0.42 + 0.22 * sin(t * 0.11 + 2));
        RX[k] = WX[k] + sin(m) * w; RZ[k] = WZ[k] - cos(m) * w; RY[k] = WY[k] + g;
      }
      relever(QX, QY, QZ, 3.4); relever(RX, RY, RZ, 4.5);
      for (k = 0; k < EV.length; k++) if (EV[k].temps >= r.debut && (EV[k].t === 'touche' || EV[k].t === 'decollage')) MOM.push(EV[k]);
      monter();
    }
    /* B-spline uniforme : courbure continue. seg : morceau où l’on est, on n’en déborde jamais */
    var segT = 0, tCasse = 1e18;
    function morceau(t) { segT = 0; while (segT < ST0.length - 1 && t >= ST0[segT + 1]) segT++; }
    function courbe(c, t) {
      var u = (t - TN0) / PN, a = SA[segT], b = SB[segT], i = floor(u), v2, v3;
      if (b <= a) return c[a];
      u -= i; v2 = u * u; v3 = v2 * u;
      return (bord(c, i - 1, a, b) * (1 - 3 * u + 3 * v2 - v3) + bord(c, i, a, b) * (4 - 6 * v2 + 3 * v3) + bord(c, i + 1, a, b) * (1 + 3 * u + 3 * v2 - 3 * v3) + bord(c, i + 2, a, b) * v3) / 6;
    }

    /* ---------------------------------------------------------------- caméras posées au sol ou en l’air */
    var MAXP = 200, PT0 = new Float64Array(MAXP), PT1 = new Float64Array(MAXP), PXX = new Float64Array(MAXP), PYY = new Float64Array(MAXP), PZZ = new Float64Array(MAXP), PRF = new Float64Array(MAXP), PG = new Uint8Array(MAXP), PC = new Int8Array(MAXP), PMO = new Uint8Array(MAXP), nP = 0;
    var MOM = [], TUI = [], FI = { x: 0, y: 0, z: 0, ref: 1, note: 0 };
    var TOURS = [], OX = 0, OZ = 0;          /* OX, OZ : ce dont l’origine a glissé depuis la création */
    r.tours = function (l) { TOURS = (l || []).map(function (q) { return { x: q.x, z: q.z, h: q.h }; }); version++; return r; };
    r.tours(o.tours || [{ x: 826, z: -187, h: 42 }, { x: -19266, z: 13166, h: 26 }]);

    /* 0 si l’avion ne s’approche jamais à moins de d ; vers 1 s’il fonce sur la caméra */
    function frole(cx, cy, cz, t0, t1, d) {
      var j, m = 1e18, q;
      for (j = 0; j <= 16; j++) { situer(t0 + (t1 - t0) * j / 16); q = (E[0] - cx) * (E[0] - cx) + (E[1] - cy) * (E[1] - cy) + (E[2] - cz) * (E[2] - cz); if (q < m) m = q; }
      return borne(1 - sqrt(m) / d, 0, 1);
    }
    function poserPassage(t0, t1, cote) {
      var tc = t0 + 0.46 * (t1 - t0), x, y, z, ux, uz, v, h, bas, j, s, L, dy, best = -1, cx, cy, cz, q, note, sens = des(Math.round(t0 * 10) + 5) < 0.3 ? -0.9 : 1;          /* deux fois sur trois vu d’un peu plus haut : la mer ou la ville derrière l’avion */
      situer(tc); x = E[0]; y = E[1]; z = E[2]; v = sqrt(E[3] * E[3] + E[5] * E[5]); if (v > 2) { ux = E[3] / v; uz = E[5] / v; } else { morceau(tc); ux = courbe(DX, tc); uz = courbe(DZ, tc); q = sqrt(ux * ux + uz * uz) || 1; ux /= q; uz /= q; }
      v = sqrt(v * v + E[4] * E[4]);
      h = y - sol(x, z); bas = h < 45;
      for (j = 0; j < 14; j++) {
        s = j % 2 ? -cote : cote; q = floor(j / 2); L = max(G.l * 1.15, v * 0.95) * [1, 1.35, 0.85, 1.8, 2.5, 3.4, 4.6][q];
        dy = bas ? 0 : L * [0.24, 0.24, -0.3, -0.12, 0.35, 0.5, 0.3][q] * (q < 4 ? sens : 1);
        cx = x - uz * L * s; cz = z + ux * L * s; h = sol(cx, cz); cy = bas ? h + (q % 2 ? 4.5 : 1.8) : max(y + dy, h + 6);
        if (gene(cx, cy, cz, 5)) { cy = gene(cx, cy, cz, 5) + 3; if (cy > y + L * 0.7) continue; }
        note = visee(cx, cy, cz, tc) * 2 + visee(cx, cy, cz, t0 + 0.1) + visee(cx, cy, cz, (t0 + tc) / 2) + visee(cx, cy, cz, (t1 + tc) / 2) + visee(cx, cy, cz, t1 - 0.1) - 0.08 * j - 5 * frole(cx, cy, cz, t0, t1, max(G.l * 1.05, 0.7 * v));
        if (note > best) { best = note; FI.x = cx; FI.y = cy; FI.z = cz; FI.ref = L; if (note > 5.7) break; }
      }
      FI.note = best < 0 ? 0 : best / 6;
      if (best < 0) { FI.x = x; FI.y = max(y, sol(x, z)) + 60; FI.z = z + 60; FI.ref = 80; }
      return FI;
    }
    /* ras du sol, au bord de la piste, un peu après l’endroit où l’avion touche ou s’envole */
    function poserPiste(e, cote) {
      var t = e.temps, ux, uz, v, j, s, av, L, cx, cy, cz, best = -1, note;
      situer(t); v = sqrt(E[3] * E[3] + E[5] * E[5]) || 1; ux = E[3] / v; uz = E[5] / v;
      for (j = 0; j < 12; j++) {
        s = j % 2 ? -cote : cote; av = borne(v * 2.1, 45, 170) * [1, 0.7, 1.4, 0.4, 1.9, 1][j >> 1]; L = [37, 37, 40, 42, 45, 60][j >> 1];
        cx = e.x + ux * av - uz * L * s; cz = e.z + uz * av + ux * L * s; cy = sol(cx, cz) + 1.15;
        if (gene(cx, cy, cz, 3)) continue;
        note = 2 * visee(cx, cy, cz, t) + visee(cx, cy, cz, max(r.debut, t - 2.5)) + visee(cx, cy, cz, min(r.fin, t + 2.5)) - 0.08 * j;
        if (note > best) { best = note; FI.x = cx; FI.y = cy; FI.z = cz; FI.ref = max(48, av * 0.45); if (note > 3.8) break; }
      }
      FI.note = best < 0 ? 0 : best / 4;
      if (best < 0) return poserPassage(max(r.debut, t - 3), min(r.fin, t + 3), cote);
      return FI;
    }
    function poserTour(t0, t1) {
      var tc = (t0 + t1) / 2, j, d, x, z, y, best = 1e18, q = null, a, R, cx, cy, cz, note, bn = -1e9, loin = min(3000, 900 + 55 * G.l);
      situer(tc); x = E[0]; y = E[1]; z = E[2];
      for (j = 0; j < TOURS.length; j++) { d = (TOURS[j].x - x) * (TOURS[j].x - x) + (TOURS[j].z - z) * (TOURS[j].z - z); if (d < best) { best = d; q = TOURS[j]; } }
      if (q && best < loin * loin) {
        FI.x = q.x; FI.z = q.z; FI.y = sol(q.x, q.z) + q.h + 2.6; FI.ref = max(300, sqrt(best)); FI.note = (visee(FI.x, FI.y, FI.z, t0) + visee(FI.x, FI.y, FI.z, tc) + visee(FI.x, FI.y, FI.z, t1)) / 3; if (FI.note > 0) return FI;
      }
      /* loin des aéroports : le promontoire le plus haut des environs, d’où l’on voit l’avion */
      for (j = 0; j < 40; j++) {
        a = j * 2.399963; R = 300 + 10 * G.l + (200 + 40 * G.l) * sqrt(j / 40); cx = x + sin(a) * R; cz = z - cos(a) * R; cy = sol(cx, cz) + 4; if (gene(cx, cy, cz, 4)) cy = gene(cx, cy, cz, 4) + 3;
        note = 3 * visee(cx, cy, cz, tc) + visee(cx, cy, cz, t0) + visee(cx, cy, cz, t1) + 0.9 * borne(cy / max(60, y), 0, 1.1) - R / 6000;
        if (note > bn) { bn = note; FI.x = cx; FI.y = cy; FI.z = cz; FI.ref = R; }
      }
      FI.note = borne(bn / 5, 0, 0.8);
      return FI;
    }
    /* plan demandé à la main : des tranches de temps fixes, une position par tranche, calculée une fois */
    function tuile(genre, t) {
      var j, q, W = genre === IPASSAGE ? 8 : 24, k, m, t0, t1;
      for (k = 0; k < MOM.length - 1 && t > (MOM[k].temps + MOM[k + 1].temps) / 2; k++) { /* le moment le plus proche */ }
      if (genre === IPISTE && MOM.length && abs(t - MOM[k].temps) < 15) {
        for (j = 0; j < TUI.length; j++) if (TUI[j].g === genre && TUI[j].k === k) return TUI[j];
        poserPiste(MOM[k], 1); q = { g: genre, k: k };
      } else {
        if (genre === IPISTE) W = 9;
        k = floor(t / W); m = segT * 100000 + k;
        for (j = 0; j < TUI.length; j++) if (TUI[j].g === genre && TUI[j].k === m) return TUI[j];
        t0 = max(k * W, ST0[segT]); t1 = min(k * W + W, ST1[segT]); q = { g: genre, k: m };
        if (genre === ITOUR) poserTour(t0, t1); else poserPassage(t0, t1, k % 2 ? 1 : -1);
      }
      q.x = FI.x; q.y = FI.y; q.z = FI.z; q.ref = FI.ref; q.numero = genre * 1000000 + Math.round((FI.x + OX) * 7 + (FI.z + OZ) * 13) % 1000000;
      TUI.push(q);
      return q;
    }

    /* ================================================================== 3. le montage automatique */
    /*
     * Comme un réalisateur : d’abord les moments forts, chacun avec sa suite de plans ; puis on remplit les intervalles, jamais deux
     * fois de suite le même plan, des plans de 3 à 9 secondes, et l’avion filmé du même côté tant que rien n’oblige à en changer.
     */
    var SUITES = {
      touche: [[-13, -6.2, ITOUR], [-6.2, -2.3, IAILE], [-2.3, 3.2, IPISTE], [3.2, 7.4, IMOTEUR], [7.4, 12.5, IPOURSUITE]], amerrissage: [[-6, -2, IPOSTE], [-2, 3.5, IPASSAGE], [3.5, 8, IDRONE]],
      decollage: [[-9.5, -5.2, IMOTEUR], [-5.2, -1.6, IPOSTE], [-1.6, 3.4, IPISTE], [3.4, 7.6, IAILE], [7.6, 13, IPOURSUITE]], casse: [[-7, -3, IPOURSUITE], [-3, 600, IDRONE]],
      feu: [[-1.2, 3.6, IMOTEUR], [3.6, 8, IPOURSUITE]], panne: [[-1, 3.2, IPOSTE], [3.2, 7.5, IDRONE]], largage: [[-2.6, 4.2, IPASSAGE], [4.2, 9, IPOURSUITE]], decroche: [[-1.5, 2.6, IAILE], [2.6, 7, IPASSAGE]], voltige: [[-1, 4, IPOURSUITE], [4, 8, IPASSAGE]],
      ecope: [[-3, 2, IPASSAGE], [2, 7, IAILE]], 'feu-eteint': [[-1.5, 2.5, IMOTEUR]], arret: [[-2.5, 6, IDRONE]]
    };
    var ORDRE = ['casse', 'touche', 'amerrissage', 'feu', 'decollage', 'largage', 'panne', 'ecope', 'decroche', 'voltige', 'feu-eteint', 'arret'];
    /* part du plan où rien ne passe entre l’avion et la caméra qui l’accompagne */
    function degage(g, t0, t1) {
      var j, u, note = 0;
      for (j = 0; j < 6; j++) { u = t0 + (t1 - t0) * (j + 0.5) / 6; morceau(u); note += g === IDRONE ? visee(courbe(RX, u), courbe(RY, u), courbe(RZ, u), u) : visee(courbe(QX, u), courbe(QY, u), courbe(QZ, u), u); }
      return note / 6;
    }
    function monter() {
      var L = [], j, k, e, S, q, a, b, seg, l, m, prec, prec2, g, t, cote = -1, x, best, bn, nt, lib, tmp;
      function libre(t0, t1) {          /* retaille [t0, t1] sur ce qui est déjà placé ; null s’il reste trop peu */
        for (var i2 = 0; i2 < L.length; i2++) { var p = L[i2]; if (p.t1 <= t0 || p.t0 >= t1) continue; if (p.t0 <= t0 && p.t1 >= t1) return null; if (p.t0 <= t0) t0 = p.t1; else if (p.t1 >= t1) t1 = p.t0; else if (p.t0 - t0 > t1 - p.t1) t1 = p.t0; else t0 = p.t1; }
        return t1 - t0 >= 2.2 ? [t0, t1] : null;
      }
      for (j = 0; j < ORDRE.length; j++) for (k = 0; k < EV.length; k++) {
        e = EV[k]; if (e.t !== ORDRE[j] || !(S = SUITES[e.t])) continue;
        morceau(e.temps); seg = segT;
        for (q = 0; q < S.length; q++) {
          a = max(ST0[seg], e.temps + S[q][0]); b = min(ST1[seg], e.temps + S[q][1]); if (!(tmp = libre(a, b))) continue;
          L.push({ t0: tmp[0], t1: tmp[1], g: S[q][2], e: e, tenu: S[q][0] <= 0 && S[q][1] > 0, moteur: e.moteur });
        }
      }
      L.sort(function (p, s) { return p.t0 - s.t0; });
      /* intervalles à remplir, morceau par morceau */
      var pleins = L; L = [];
      for (seg = 0; seg < ST0.length; seg++) {
        t = ST0[seg];
        for (j = 0; j <= pleins.length; j++) {
          e = pleins[j]; if (e && (e.t0 < ST0[seg] - 1e-9 || e.t0 >= ST1[seg])) continue;
          b = e ? e.t0 : ST1[seg]; l = b - t;
          if (l > 0) {
            q = L[L.length - 1];
            if (l < 2.8 && q && abs(q.t1 - t) < 1e-6 && t > ST0[seg]) q.t1 = b; else if (l < 2.8 && e) e.t0 = t; else {
              m = max(1, Math.round(l / (5.2 + 2.2 * des(Math.round(t * 10))))); while (l / m > 9) m++; while (m > 1 && l / m < 3.2) m--;
              a = t; g = l / m;          /* coupes irrégulières : un montage au métronome se remarque */
              for (k = 0; k < m; k++) { x = k === m - 1 ? b : t + g * (k + 1 + 0.42 * (des(Math.round(t * 10) + 71 * k) - 0.5)); L.push({ t0: a, t1: x, g: 0, e: null, moteur: 0 }); a = x; }
            }
          }
          if (e) { L.push(e); t = e.t1; }
        }
      }
      nP = 0; prec = prec2 = 0;
      for (j = 0; j < L.length && nP < MAXP; j++) {
        q = L[j]; t = (q.t0 + q.t1) / 2; g = q.g; lib = L[j + 1] ? L[j + 1].g : 0;
        if (g && g === prec && !q.tenu) g = 0;                      /* une suite tronquée qui répéterait le plan d’avant */
        for (m = 0; m < 9; m++) {
          if (!g || m) {
            nt = lire(t, r.etat); bn = -1e9; best = IPOURSUITE; x = nt.hauteur;
            for (k = 1; k <= IPOSTE; k++) {
              a = k === IPOURSUITE ? 2.3 : k === IDRONE ? 2.2 : k === IAILE ? 2.2 : k === IPASSAGE ? 2.4 : k === IMOTEUR ? 1.2 : k === IPOSTE ? 1.5 : k === ITOUR ? 0.7 : -50;
              if (nt.auSol) a += k === IAILE || k === IMOTEUR ? 0.6 : k === IDRONE ? (nt.vsol < 3 ? 1.2 : -1) : k === IPASSAGE && nt.vsol < 5 ? -4 : k === ITOUR ? 0.6 : 0; else if (x < 150) a += k === IPASSAGE ? 1 : k === IPOSTE ? 0.8 : k === IDRONE ? -0.8 : k === ITOUR ? 0.7 : 0;
              if (abs(nt.roulis) > 75 || abs(nt.tangage) > 45) a += k === IPOURSUITE || k === IPASSAGE ? 1.2 : k === IDRONE ? -1.5 : k === IAILE ? 0.3 : -0.3;
              if (nt.casse) a += k === IDRONE ? 6 : k === IPASSAGE || k === IPOURSUITE ? 1 : -20;
              if (k === prec) a -= 7; if (k === prec2) a -= 1.4; if (k === lib) a -= 5; if (q['non' + k]) a -= 60;
              a += 1.7 * des(Math.round(q.t0 * 10) * 31 + k * 977);
              if (a > bn) { bn = a; best = k; }
            }
            g = best;
          }
          FI.note = 1; FI.x = FI.y = FI.z = 0; FI.ref = 1;
          if (g === IPISTE && q.e) poserPiste(q.e, cote); else if (g === IPASSAGE || g === IPISTE) poserPassage(q.t0, q.t1, cote); else if (g === ITOUR) { poserTour(q.t0, q.t1); situer(t); if ((FI.x - E[0]) * (FI.x - E[0]) + (FI.z - E[2]) * (FI.z - E[2]) > 3000 * 3000) FI.note = 0; }
          else if (g === IDRONE || g === IPOURSUITE) FI.note = degage(g, q.t0, q.t1);
          if (FI.note > 0.55) break;
          q['non' + g] = true; if (q.e && g === IPISTE) { g = IPASSAGE; poserPassage(q.t0, q.t1, cote); if (FI.note > 0.55) break; q['non' + g] = true; }
        }
        k = nP++; PT0[k] = q.t0; PT1[k] = q.t1; PG[k] = g; PXX[k] = FI.x; PYY[k] = FI.y; PZZ[k] = FI.z; PRF[k] = FI.ref; PC[k] = q.moteur && G.x[q.moteur - 1] > 0 ? 1 : cote; PMO[k] = q.moteur;
        /* de quel côté est la caméra qu’on vient de poser ? on y reste */
        if (g === IPASSAGE || g === IPISTE) { situer(t); a = (FI.x - E[0]) * -E[5] + (FI.z - E[2]) * E[3]; cote = a > 0 ? 1 : -1; }
        prec2 = prec; prec = g;
      }
    }

    /* ================================================================== 4. la caméra */
    var V3 = new Float64Array(3);
    function monteSur(s, g, cote, dx, dz) {          /* fixée sur l’avion ; cote −1 : gauche ; dx, dz : décalage vers un autre moteur */
      var x = E[6], y = E[7], z = E[8], w = E[9], m = cote > 0 ? -1 : 1;
      s.x = E[0] + tourneX(x, y, z, w, g.x * m + dx, g.y, g.z + dz); s.y = E[1] + tourneY(x, y, z, w, g.x * m + dx, g.y, g.z + dz); s.z = E[2] + tourneZ(x, y, z, w, g.x * m + dx, g.y, g.z + dz);
      s.cible.x = E[0] + tourneX(x, y, z, w, g.vers.x * m + dx, g.vers.y, g.vers.z + dz); s.cible.y = E[1] + tourneY(x, y, z, w, g.vers.x * m + dx, g.vers.y, g.vers.z + dz); s.cible.z = E[2] + tourneZ(x, y, z, w, g.vers.x * m + dx, g.vers.y, g.vers.z + dz);
      s.haut.x = tourneX(x, y, z, w, 0, 1, 0); s.haut.y = tourneY(x, y, z, w, 0, 1, 0); s.haut.z = tourneZ(x, y, z, w, 0, 1, 0); s.vue = 'exterieur'; s.proche = 0.3;
    }
    /* focale : l’avion occupe une part à peu près constante de l’image, sans jamais dépasser ce que permet un vrai objectif */
    function focale(d, ref, puissance, part, mini, maxi) {
      var t = 0.5 * G.l / (part * 2.1) / ref * Math.pow(ref / max(d, 1), puissance), a = Math.tan(mini * RAD / 2), b = Math.tan(maxi * RAD / 2);
      t = sqrt(t * t + a * a); t = t / sqrt(sqrt(1 + Math.pow(t / b, 4)));
      return 2 * Math.atan(t) * DEG;
    }
    function posee(s, t, x, y, z, ref, genre) {          /* sur pied : seul l’objectif bouge */
      var dx, dy, dz, d, a;
      s.x = x; s.y = y; s.z = z; s.cible.x = courbe(PX, t); s.cible.y = courbe(PY, t); s.cible.z = courbe(PZ, t); s.haut.x = 0; s.haut.y = 1; s.haut.z = 0; s.vue = 'exterieur';
      dx = s.cible.x - x; dy = s.cible.y - y; dz = s.cible.z - z; d = sqrt(dx * dx + dy * dy + dz * dz);
      s.fov = genre === ITOUR ? focale(d, 1000, 0.92, 0.34, 1.5, 34) : genre === IPISTE ? focale(d, ref, 0.7, 0.62, 6, 50) : focale(d, ref, 0.72, 0.5, 6, 46);
      /* la main du cadreur : un souffle, proportionnel au champ */
      a = d * s.fov * 0.00006; s.cible.x += a * (sin(t * 1.9) + 0.6 * sin(t * 3.1 + 1)) * dz / (abs(dx) + abs(dz) + 1); s.cible.z -= a * (sin(t * 1.9) + 0.6 * sin(t * 3.1 + 1)) * dx / (abs(dx) + abs(dz) + 1); s.cible.y += a * (sin(t * 1.6 + 2) + 0.5 * sin(t * 2.7));
      s.proche = borne(d * 0.08, 0.6, 4);
    }
    function filmer(s, t, g, cote, moteur, x, y, z, ref) {
      var k, q, c, w, a, d;
      situer(t);
      switch (g) {
        case IAILE: monteSur(s, G.aile, cote, 0, 0); s.fov = 48; break;
        case IMOTEUR:
          k = 0; if (moteur && G.x[moteur - 1] !== undefined) { cote = G.x[moteur - 1] > 0 ? 1 : -1; k = G.x[moteur - 1] - cote * G.centre; }
          monteSur(s, G.moteur, cote, k, abs(k) * (k * cote > 0 ? 0.55 : -0.55)); s.fov = 40; break;
        case IPOSTE:
          q = G.pilote; c = E; w = borne(-(courbe(GL, t) - 1) * 0.02, -0.05, 0.05); a = nb(q.tangage, -2) * RAD;
          V3[0] = q.x; V3[1] = q.y + w; V3[2] = q.z;
          s.x = c[0] + tourneX(c[6], c[7], c[8], c[9], V3[0], V3[1], V3[2]); s.y = c[1] + tourneY(c[6], c[7], c[8], c[9], V3[0], V3[1], V3[2]); s.z = c[2] + tourneZ(c[6], c[7], c[8], c[9], V3[0], V3[1], V3[2]);
          V3[1] += sin(a) * 40; V3[2] -= cos(a) * 40;
          s.cible.x = c[0] + tourneX(c[6], c[7], c[8], c[9], V3[0], V3[1], V3[2]); s.cible.y = c[1] + tourneY(c[6], c[7], c[8], c[9], V3[0], V3[1], V3[2]); s.cible.z = c[2] + tourneZ(c[6], c[7], c[8], c[9], V3[0], V3[1], V3[2]);
          s.haut.x = tourneX(c[6], c[7], c[8], c[9], 0, 1, 0); s.haut.y = tourneY(c[6], c[7], c[8], c[9], 0, 1, 0); s.haut.z = tourneZ(c[6], c[7], c[8], c[9], 0, 1, 0);
          s.fov = nb(q.fov, 62) - 8; s.vue = 'pilote'; s.proche = 0.25; return;
        case IDRONE:
          s.x = courbe(RX, t); s.y = courbe(RY, t); s.z = courbe(RZ, t); s.cible.x = courbe(PX, t); s.cible.y = courbe(PY, t); s.cible.z = courbe(PZ, t); s.haut.x = s.haut.z = 0; s.haut.y = 1; s.vue = 'exterieur';
          d = sqrt((s.x - s.cible.x) * (s.x - s.cible.x) + (s.y - s.cible.y) * (s.y - s.cible.y) + (s.z - s.cible.z) * (s.z - s.cible.z)); s.fov = focale(d, G.l * 1.8, 0.8, 0.56, 8, 44); s.proche = 1; break;
        case IPISTE: case IPASSAGE: case ITOUR: posee(s, t, x, y, z, ref, g); break;
        default:
          s.x = courbe(QX, t); s.y = courbe(QY, t); s.z = courbe(QZ, t); a = G.poursuite.haut * 0.18;
          s.haut.x = courbe(UX, t); s.haut.y = courbe(UY, t); s.haut.z = courbe(UZ, t); s.cible.x = courbe(PX, t) + s.haut.x * a; s.cible.y = courbe(PY, t) + s.haut.y * a; s.cible.z = courbe(PZ, t) + s.haut.z * a; s.vue = 'exterieur';
          s.fov = 38 + 2.5 * sin(t * 0.19); s.proche = 1;
      }
      /* dernier rempart (avion retourné au sol, par exemple) */
      d = sol(s.x, s.z) + 0.45; if (s.y < d) s.y = d;
    }
    function camera(t, plan, s) {
      s = s || r.vue; if (!s.cible) s.cible = { x: 0, y: 0, z: 0 }; if (!s.haut) s.haut = { x: 0, y: 1, z: 0 };
      t = borne(nb(t, r.fin), r.debut, r.fin);
      preparer();
      if (n < 2) { s.x = n ? X[rang(0)] : 0; s.y = (n ? Y[rang(0)] : 0) + 20; s.z = (n ? Z[rang(0)] : 0) + 60; s.cible.x = s.x; s.cible.y = s.y - 20; s.cible.z = s.z - 60; s.fov = 45; s.vue = 'exterieur'; s.proche = 1; s.plan = 'poursuite'; s.numero = 0; return s; }
      var g = 0, k, a, b, q;
      morceau(t);
      if (!plan || plan === 'auto') {
        for (a = 0, b = nP - 1; a < b;) { k = (a + b + 1) >> 1; if (PT0[k] <= t) a = k; else b = k - 1; }
        g = PG[a]; q = g; if (t >= tCasse && (g === IAILE || g === IMOTEUR || g === IPOSTE)) g = IDRONE;
        filmer(s, t, g, PC[a], PMO[a], PXX[a], PYY[a], PZZ[a], PRF[a]);
        /* un très léger mouvement d’avancée tout au long du plan */
        if (g !== IPOSTE) s.fov *= 1.03 - 0.06 * borne((t - PT0[a]) / max(1, PT1[a] - PT0[a]), 0, 1);
        s.numero = g === q ? a + 1 : a + 1.5;
      } else {
        for (k = 1; k < PLANS.length; k++) if (PLANS[k].id === plan) g = k === 1 ? IPOURSUITE : k === 2 ? IAILE : k === 3 ? IMOTEUR : k === 4 ? IPASSAGE : k === 5 ? IPISTE : k === 6 ? ITOUR : k === 7 ? IDRONE : IPOSTE;
        if (!g) g = IPOURSUITE;
        if (t >= tCasse && (g === IAILE || g === IMOTEUR || g === IPOSTE)) g = IDRONE;          /* plus d’avion où accrocher la caméra */
        if (g === IPISTE || g === IPASSAGE || g === ITOUR) { q = tuile(g, t); filmer(s, t, g, -1, 0, q.x, q.y, q.z, q.ref); s.numero = q.numero; } else { k = 0; for (a = 0; a < EV.length; a++) if (EV[a].t === 'feu' && EV[a].temps <= t + 1) k = EV[a].moteur; filmer(s, t, g, -1, k, 0, 0, 0, 1); s.numero = g * 1000000 + segT; }
      }
      s.plan = PLANS[g].id;
      return s;
    }

    /* ================================================================== 5. le lecteur */
    var lec = r.lecteur = { temps: 0, marche: false, vitesse: 1, cinema: false, plan: 'auto', auBout: false, elan: 0 };
    lec.aller = function (t) { lec.temps = borne(nb(t, r.debut), r.debut, r.fin); lec.auBout = false; if (!lec.marche) lec.elan = 0; return lec.temps; };
    lec.part = function (p) { if (p !== undefined) lec.aller(r.debut + borne(nb(p, 0), 0, 1) * r.duree); return r.duree > 0 ? (lec.temps - r.debut) / r.duree : 0; };
    lec.jouer = function (v) {
      if (fini(v)) lec.vitesse = borne(v, -2, 2);
      if (lec.temps < r.debut || lec.temps > r.fin) lec.aller(lec.temps);
      if (lec.vitesse >= 0 && lec.temps >= r.fin - 0.02) lec.temps = r.debut; else if (lec.vitesse < 0 && lec.temps <= r.debut + 0.02) lec.temps = r.fin;
      lec.marche = true; lec.auBout = false; return lec;
    };
    lec.pause = function () { lec.marche = false; return lec; };
    /* aux moments forts, le mode cinéma ralentit de lui-même, et repart */
    lec.allure = function (t) {
      var j, k = 1, e, p;
      if (!lec.cinema) return 1;
      for (j = 0; j < EV.length; j++) { e = EV[j]; if (e.poids < 0.8) continue; p = lisse(-1.1, -0.35, t - e.temps) * (1 - lisse(1.3, 2.3, t - e.temps)); k = min(k, 1 - 0.7 * p); }
      return k;
    };
    lec.maj = function (dt) {
      var but = lec.marche ? lec.vitesse * lec.allure(lec.temps) : 0;
      dt = borne(nb(dt, 0), 0, 0.25); lec.elan += (but - lec.elan) * (1 - exp(-dt / 0.09)); if (abs(lec.elan - but) < 0.002) lec.elan = but;
      lec.temps += lec.elan * dt;
      if (lec.temps >= r.fin && lec.elan > 0) { lec.temps = r.fin; lec.elan = 0; lec.marche = false; lec.auBout = true; } else if (lec.temps <= r.debut && lec.elan < 0) { lec.temps = r.debut; lec.elan = 0; lec.marche = false; lec.auBout = true; }
      lec.temps = borne(lec.temps, r.debut, r.fin);
      return lec.temps;
    };

    r.vue = { x: 0, y: 0, z: 0, cible: { x: 0, y: 0, z: 0 }, haut: { x: 0, y: 1, z: 0 }, fov: 45, vue: 'exterieur', proche: 1, plan: '', numero: 0 };
    r.noter = noter; r.lire = lire; r.camera = camera; r.preparer = preparer; r.vider = vider; r.cameras = o.cameras || null;
    r.evenement = function (t, infos, temps) { var e; infos = infos || {}; if (!n || !t) return null; e = nb(temps, H[1]); situer(borne(e, r.debut, r.fin)); r.etat.x = E[0]; r.etat.y = E[1]; r.etat.z = E[2]; version++; return ajoute(String(t), e, r.etat, infos.moteur, infos.vz, infos.txt); };
    r.plans = function () { var l = [], j; preparer(); for (j = 0; j < nP; j++) l.push({ t0: PT0[j], t1: PT1[j], plan: PLANS[PG[j]].id }); return l; };
    /* fov : pensée pour un écran deux fois plus large que haut ; plus étroit, on élargit pour garder l’avion entier */
    r.poser = function (cam, s) {
      s = s || r.vue; cam.position.set(s.x, s.y, s.z); cam.up.set(s.haut.x, s.haut.y, s.haut.z); cam.lookAt(s.cible.x, s.cible.y, s.cible.z);
      cam.fov = cam.aspect < 1.7 ? 2 * Math.atan(Math.tan(s.fov * RAD / 2) * 1.7 / max(0.4, cam.aspect)) * DEG : s.fov; if (cam.fov > 100) cam.fov = 100; cam.near = s.proche; cam.updateProjectionMatrix(); return cam;
    };
    r.deplacer = function (dx, dz) {
      var k;
      for (k = 0; k < CAP; k++) { X[k] -= dx; Z[k] -= dz; }
      for (k = 0; k < EV.length; k++) { EV[k].x -= dx; EV[k].z -= dz; }
      for (k = 0; k < TOURS.length; k++) { TOURS[k].x -= dx; TOURS[k].z -= dz; }
      H[10] -= dx; H[12] -= dz;
      OX += dx; OZ += dz;
      version++;          /* les prises de vues se recalculent à la prochaine image du film */
      return r;
    };
    peser();
    return r;
  }

  GG.sim.ralenti = { creer: creer, PLANS: PLANS, POIDS: POIDS };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.ralenti;
})(typeof self !== 'undefined' ? self : globalThis);
