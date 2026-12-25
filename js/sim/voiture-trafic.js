/*
 * GGgames — Corniche : la circulation et les passants (pur calcul, ni image ni son, testé dans Node). Cahier : docs/JEU-VOITURE.md, § 6.1 et 6.2.
 * Tests : tests/test_voiture_trafic.js, sur les vraies routes.
 *
 *   var c = GG.sim.trafic.creer({ route: r, graine, densite 0..1, plafond (24 voitures au plus), pietons 0..1, cyclistes 0..1, heure 0..24, conduite: GG.sim.conduite (facultatif) })
 *   c.maj(dt, v, { nuit, pluie, camera: {x, y, z, dx, dz}, phares: 0|1|2, autres: g.acteurs, parcours: P, repos })
 *         à appeler une fois par image, APRÈS GG.sim.conduite.pas(v, …). v : la voiture du joueur, ou null. autres : véhicules des missions, à respecter aussi ; ceux de rôle 'convoi' suivent le joueur à la file, et personne ne coupe cette file.
 *         repos : depuis combien de secondes le joueur est arrêté sans rien demander (sans lui, depuis combien de temps il est arrêté). Au bout de vingt, il est garé : ceux qu’il gêne attendent ou le contournent, ils ne s’effacent plus sous ses yeux.
 *
 *   Ce que le jeu dessine — tableaux de taille fixe, objets réutilisés, à lire quand « actif » :
 *     c.autos [24]    { actif, id, genre, teinte, role, x, y, z (milieu, au sol), cap, tangage, roulis (degrés, mêmes signes que v), v, vx, vz, long, large, haut, masse,
 *                       stop, g, d, warnings, phares (0, 1 codes, 2 pleins), codes, appel (coup de phares), klaxon, braquage (degrés), roue (radians), fondu 0..1 }
 *     c.cyclistes [6] même forme ; genre 'velo' ; cadence (tours de pédale par seconde)
 *     c.pietons [24]  { actif, id, x, y, z, cap, allure (m/s), pas (mètres marchés, pour le balancement des jambes), pose, habits 0..63, taille, fondu }
 *                       pose : 'marche', 'arret', 'telephone', 'parle', 'salue', 'recule', 'accoude', 'assis'
 *     genres : 'petite', 'compacte', 'break', 'camionnette', 'vieille', 'bus'
 *   Ce que la conduite lit
 *     c.mobiles(x, z, y, rayon, liste) → n          pour milieu.mobiles : les véhicules, JAMAIS une personne. Un choc y ajoute dvx, dvz, dlacet ; maj() les applique
 *     c.devant(v, portee) → { distance, vitesse, genre: 'pieton'|'cycliste'|'auto', id, bord (de combien il mord sur la trajectoire, m) } | null       pour reglages.devant (GG.sim.conduite.aider)
 *   Ce que le jeu demande
 *     c.libre(x, z, y, rayon) → bool ; c.feu(noeud[, code]) et c.feuEn(x, z, cap) → 'vert' | 'orange' | 'rouge' (cap : là où regarde le feu) ; c.klaxon(x, z)
 *     c.fermer(bool) route fermée : chacun se range puis disparaît hors de vue, et passer au rouge n’est plus une faute ; c.densite(d) ; c.pietonsPart(p) ; c.cyclistesPart(p) ; c.heure(h) ; c.vider() (après un replacement lointain)
 *     c.poser('c_r', paquetB), c.retirer('c_r')     facultatif : des gens s’assoient aux terrasses et sur les bancs du secteur
 *     c.ajouter({ genre, teinte, parcours: P, q, vitesse, role: 'convoi'|'ami'|'ouvreur'|'gene'|'camera', ecart, decale }) → véhicule, avec en plus
 *           q (abscisse sur P), vise(vitesse m/s), suivre(ecart m : > 0 devant le joueur, < 0 derrière), garer(), repartir(), retirer()
 *     c.personne({ x, z, y, cap, pose, habits }) → passant fixe, avec retirer()      (l’étal du marché, le client du taxi…) ; refusé (null) sur la chaussée
 *     c.evenements, à vider par le jeu : { t:'depasse', id, genre, propre, ecart } { t:'gene', id } { t:'frole', id, ecart } { t:'accrochage', id, force } { t:'merci', id }
 *           { t:'rouge' } { t:'trottoir' } { t:'ebloui', id }
 *     c.stats() → { autos, cyclistes, pietons, crees, retires, forces, us }
 *
 * COMMENT ÇA MARCHE. À la création, chaque sens de chaque rue (classes A et B) devient un « arc » : le milieu de sa voie, un point tous les deux mètres,
 * avec la vitesse que la courbe permet. Entre deux rues, une courbe de liaison qui reste sur le bitume. Un véhicule suit une suite d’arcs ; il regarde
 * devant lui dix fois par seconde (chacun son tour), et freine selon le modèle du conducteur intelligent.
 *   Carrefours : on réserve le mouvement, jusqu’au bout, et la place derrière lui. Au bout de sept à seize secondes d’attente générale, le premier qui se lasse passe au pas.
 *   Feux : le vert long va à la plus grande des routes ; là où deux rues se rejoignent, chacune a son tour, et le vert long va à celle qui sort d’un tunnel ou qui continue au-delà. Quand un carrefour a deux nœuds, la rue qui les relie ne s’arrête pas si personne ne la coupe, et deux feux trop proches pour que l’on attende entre eux passent au vert ensemble.
 *   Au vert, celui qui guette depuis quelques secondes un trou pour tourner à gauche finit par l’avoir : un de ceux d’en face, assez loin pour s’arrêter, le laisse passer.
 *   Giratoires : chaque sortie a sa part, selon la rue ; on n’en fait presque jamais le tour pour repartir d’où l’on vient.
 *   Passages de moins de 3,90 m : chacun son tour, on attend là où l’autre peut sortir. Le joueur et son cortège passent d’abord ; tant qu’il est dedans, même arrêté, personne d’autre ne s’y engage en face de lui, le passage fût-il long de plusieurs rues.
 *   Là où la voie du joueur prend toute la rue (une épingle, un coin serré : virages), celui d’en face attend avant, s’il n’y est pas déjà.
 *   Se croiser dans une rue juste : on fait avancer les deux voitures d’avance (rencontre) ; si elles se touchaient, l’une attend. Nez à nez avec le joueur, ou nez contre sa portière quand il tourne au coin d’une rue, c’est l’autre qui recule, puis il attend que le joueur soit passé. Entre deux voitures, l’une recule et laisse passer l’autre.
 *   Une camionnette ou un bus ne prend que des rues où l’on peut le croiser jusqu’au bout (PASSE) ; un seul bus à la fois.
 *   Dernier recours, hors de tout cela : arrêté plus de 23 s sans raison (ni feu, ni file), quarante sous les yeux du joueur, un véhicule s’efface en fondu ; c’est compté dans stats().forces. Le jeu peut le demander plus tôt (a.efface = true) : on n’obéit pas
 *   si ce véhicule roule, recule ou va le faire (degage), deux fois de suite au plus. Un cycliste, lui, se range au premier endroit droit et assez large, et repart quand la file est passée (seRange, bonEndroit, laisseFile).
 * Les personnes ne sont jamais des obstacles : elles reculent, la voiture freine, et au tout dernier moment elles s’effacent. À l’arrêt, on ne leur fait plus peur.
 *
 * Les rues calculées sont gardées d’une partie à l’autre : UNE SEULE circulation vivante à la fois (creer() remet les réservations à zéro).
 * Aucune allocation dans maj() (sauf le premier passage dans une rue, pour ses trottoirs).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var RAD = Math.PI / 180, DEG = 180 / Math.PI;
  var NA = 24, NV = 6, NP = 24;
  /* long, large, haut (m), masse (kg), empattement, accélération, part dans la circulation, gabarit (0 : passe partout, 1 et 2 : seulement là où la route est assez large jusqu’au bout, voir PASSE) */
  var GENRES = {
    petite: { long: 3.6, large: 1.62, haut: 1.48, masse: 950, emp: 2.35, acc: 1.4, part: 30, gab: 0 },
    compacte: { long: 4.1, large: 1.76, haut: 1.46, masse: 1250, emp: 2.6, acc: 1.5, part: 32, gab: 0 },
    'break': { long: 4.5, large: 1.80, haut: 1.48, masse: 1450, emp: 2.75, acc: 1.4, part: 14, gab: 0 },
    camionnette: { long: 4.9, large: 1.95, haut: 2.20, masse: 1900, emp: 3.1, acc: 1.1, part: 13, gab: 1 },
    vieille: { long: 3.9, large: 1.55, haut: 1.38, masse: 850, emp: 2.35, acc: 1.0, part: 7, gab: 0 },
    bus: { long: 10.5, large: 2.50, haut: 3.05, masse: 11000, emp: 5.8, acc: 0.8, part: 4, gab: 2 },
    velo: { long: 1.75, large: 0.60, haut: 1.75, masse: 85, emp: 1.0, acc: 0.7, part: 0, gab: 0 }
  };
  var PASSE = [0, 4.05, 4.6];                                     // largeur de bitume pour y croiser une voiture, en mètres ; un resserrement de huit mètres au plus se passe chacun son tour
  var AUTOS = ['petite', 'compacte', 'break', 'camionnette', 'vieille', 'bus'];
  /* les missions disent parfois autre chose */
  var AUSSI = { citadine: 'petite', berline: 'compacte', coupe: 'compacte', cabriolet: 'vieille', fourgon: 'camionnette', agents: 'camionnette', camera: 'break', utilitaire: 'camionnette' };
  var POSES = ['marche', 'arret', 'telephone', 'parle', 'salue', 'recule', 'accoude', 'assis'];
  var LATERAL = 2.2, RECUL = 2.0, PAS = 2, ELAN = 1.6;                  // ELAN : on accélère plus franchement pour doubler un cycliste
  /* part de la foule selon l’heure : voitures, piétons, cyclistes */
  var HEURES = [0, 5, 6.5, 8, 9.5, 12, 14, 17, 19, 20.5, 22, 24];
  var FA = [0.12, 0.10, 0.45, 1, 0.75, 0.9, 0.75, 1, 1, 0.7, 0.4, 0.12];
  var FP = [0.08, 0.03, 0.25, 0.6, 0.9, 1, 0.8, 0.95, 1, 0.9, 0.55, 0.08];
  var FV = [0, 0, 0.5, 1, 1, 0.8, 0.7, 0.9, 0.6, 0.15, 0, 0];

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function hasardDe(graine) {
    var a = graine >>> 0;
    return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function selonHeure(F, h) { var i = 0; h = ((h % 24) + 24) % 24; while (i < HEURES.length - 2 && h > HEURES[i + 1]) i++; return F[i] + (F[i + 1] - F[i]) * borne((h - HEURES[i]) / (HEURES[i + 1] - HEURES[i]), 0, 1); }

  /* un plan quadrillé : pour chaque carré de « pas » mètres, une liste de numéros ; ni texte ni objet à fabriquer pour le consulter */
  function grille(B, pas) {
    var x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, k, g;
    for (k = 0; k < B.x.length; k += 4) { x0 = Math.min(x0, B.x[k]); x1 = Math.max(x1, B.x[k]); z0 = Math.min(z0, B.z[k]); z1 = Math.max(z1, B.z[k]); }
    g = { pas: pas, a: Math.floor(x0 / pas) - 1, b: Math.floor(z0 / pas) - 1, l: 0, h: 0, c: [] };
    g.l = Math.floor(x1 / pas) + 2 - g.a; g.h = Math.floor(z1 / pas) + 2 - g.b;
    for (k = 0; k < g.l * g.h; k++) g.c.push(null);
    return g;
  }
  function range2(g, x, z, n) { var k = Math.floor(x / g.pas) - g.a + (Math.floor(z / g.pas) - g.b) * g.l, l = g.c[k] || (g.c[k] = []); if (l[l.length - 1] !== n) l.push(n); }
  function carre(g, i, j) { i -= g.a; j -= g.b; return i < 0 || j < 0 || i >= g.l || j >= g.h ? null : g.c[i + j * g.l]; }

  /* ================================================================== les voies : arcs, liaisons, carrefours.  Calculé une fois par réseau. */

  function voies(r) {
    var R = r.reseau, NT = R.nb.length, NC = NT * 2, SUITE = r.brut.suite, NG = R.ng, T = [], arcs = [], i, c;
    var P = r.nouveau(), SN = r.nouveau(), p0 = { x: 0, y: 0, z: 0, tx: 0, tz: 0 }, p1 = { x: 0, y: 0, z: 0, tx: 0, tz: 0 }, OB = { x: 0, z: 0 };
    for (i = 0; i < NT; i++) T.push(r.troncon(i));
    function ab(code) { return T[code >> 1].classe !== 'C'; }
    /* le code qui continue la même route, ou −1 */
    function prolonge(code) { return SUITE[(code & ~1) | ((code & 1) ? 0 : 1)]; }
    function deuxSens(code) { var F = T[code >> 1]; return F.vd > 0 && F.vi > 0; }
    function anneau(code) { var F = T[code >> 1]; return NG[F.na] === 2 && NG[F.nz] === 2 && F.long < 120 && !deuxSens(code); }
    function ecart(t, sens, u) { return sens * r.voie(t, sens, 0, u).d; }
    function nouvelArc(code, n, long, lim) {
      return { code: code, noeud: -1, n: n, long: long, pas: long / (n - 1), lim: lim, mini: 9, etr: null, anneau: false, ville: false, deux: false, id: 0,
        x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n), v: new Float32Array(n), md: new Float32Array(n), mg: new Float32Array(n), rl: new Float32Array(n), ms: new Float32Array(n), dr: new Uint8Array(n) };
    }
    function arcDe(code) {
      if (arcs[code]) return arcs[code];
      var t = code >> 1, sens = (code & 1) ? -1 : 1, F = T[t], L = F.long, n = Math.max(2, Math.round(L / PAS) + 1), A = nouvelArc(code, n, L, F.limite / 3.6), pas = A.pas;
      var d = [], k, u, m, s, w, q, h, bd, bg, av = prolonge(code), ar = prolonge(code ^ 1), W = 5, ville = 0;
      if (ar >= 0) ar ^= 1;
      for (k = -W; k < n + W; k++) {                              // écart à l’axe, dans le sens de la marche, rues voisines comprises : la voie ne fait pas de marche entre deux rues
        q = k < 0 ? ar : k >= n ? av : code;
        if (q < 0) { d.push(NaN); continue; }
        m = T[q >> 1].long; u = k < 0 ? m + k * pas : k >= n ? (k - n + 1) * pas : k * pas; u = borne(u, 0, m);
        d.push(ecart(q >> 1, (q & 1) ? -1 : 1, (q & 1) ? m - u : u));
      }
      for (k = 0; k < n; k++) {
        s = 0; w = 0;
        for (q = -W; q <= W; q++) { m = d[k + W + q]; if (m === m) { s += m * (W + 1 - Math.abs(q)); w += W + 1 - Math.abs(q); } }
        m = s / w; u = sens < 0 ? L - k * pas : k * pas; r.lire(t, u, P);
        h = Math.sqrt(P.tx * P.tx + P.tz * P.tz) || 1; bd = sens > 0 ? P.ld : P.lg; bg = sens > 0 ? P.lg : P.ld;
        m = bg + bd < 1.9 ? (bd - bg) / 2 : borne(m, 0.95 - bg, bd - 0.95); q = m * sens;
        A.x[k] = P.x - P.tz / h * q; A.z[k] = P.z + P.tx / h * q; A.y[k] = P.y + q * P.devers; A.rl[k] = -Math.atan(P.devers * sens) * DEG; A.dr[k] = P.dr;
        q = GG.sim.route && GG.sim.route.trottoir ? GG.sim.route.trottoir(sens > 0 ? P.bd : P.bg, P.dr) : false;
        A.md[k] = bd - m + (!q && (sens > 0 ? P.bd : P.bg) <= 1 ? Math.min(0.35, sens > 0 ? P.ad : P.ag) : 0); A.mg[k] = bg + m;
        A.ms[k] = Math.min(0.6, Math.max(0, (sens > 0 ? P.ad : P.ag) - A.md[k] - m + bd));      // ce qu’on peut encore prendre à droite, deux roues sur le bord, quand on est vraiment coincé
        A.mini = Math.min(A.mini, A.md[k] + A.mg[k]); if (P.dr & 4) ville++;
      }
      A.noeud = r.fin(code); A.anneau = anneau(code); A.ville = ville > n / 2; A.deux = deuxSens(code);
      vitesses(A);
      return (arcs[code] = A);
    }
    /* passage à 2,2 m/s² de côté, courbure lissée sur ± 4 m */
    function vitesses(A) {
      var n = A.n, k, a, b, m, t1, t2, w = Math.max(1, Math.round(4 / A.pas)), da;
      for (k = 0; k < n; k++) {
        a = Math.max(0, k - w); b = Math.min(n - 1, k + w); if (b - a < 2) { A.v[k] = A.lim; continue; }
        m = (a + b) >> 1; t1 = Math.atan2(A.x[m] - A.x[a], A.z[a] - A.z[m]); t2 = Math.atan2(A.x[b] - A.x[m], A.z[m] - A.z[b]);
        da = Math.abs(Math.atan2(Math.sin(t2 - t1), Math.cos(t2 - t1))) / ((b - a) / 2 * A.pas);
        A.v[k] = Math.max(2.8, Math.min(A.lim, Math.sqrt((A.anneau ? 3.1 : LATERAL) / Math.max(1e-4, da))));
      }
    }
    function pose(A, s, o) {
      var f = borne(s / A.pas, 0, A.n - 1), k = Math.min(A.n - 2, f | 0), g = f - k, a = Math.max(0, k - 1), b = Math.min(A.n - 1, k + 2), tx, tz, h;
      o.x = A.x[k] + (A.x[k + 1] - A.x[k]) * g; o.y = A.y[k] + (A.y[k + 1] - A.y[k]) * g; o.z = A.z[k] + (A.z[k + 1] - A.z[k]) * g;
      tx = (A.x[k + 1] - A.x[a]) * (1 - g) + (A.x[b] - A.x[k]) * g; tz = (A.z[k + 1] - A.z[a]) * (1 - g) + (A.z[b] - A.z[k]) * g; h = Math.sqrt(tx * tx + tz * tz) || 1;
      o.tx = tx / h; o.tz = tz / h;
      return o;
    }

    /* ---------- courbes de liaison : la cubique la plus ronde qui reste sur le bitume et ne mord pas sur la voie d’en face ---------- */
    var ESSAIS = [0.3, 1.5, 3, 5, 6.5, 8, 10.5, 14, 18], N = 12, BX = new Float64Array(N + 1), BZ = new Float64Array(N + 1);
    var bx0 = 0, bz0 = 0, bx1 = 0, bz1 = 0, bx2 = 0, bz2 = 0, bx3 = 0, bz3 = 0;
    function bez(t) { var u = 1 - t, a = u * u * u, b = 3 * u * u * t, e = 3 * u * t * t, d = t * t * t; OB.x = a * bx0 + b * bx1 + e * bx2 + d * bx3; OB.z = a * bz0 + b * bz1 + e * bz2 + d * bz3; }
    /* entre p0 et p1 ; rend le plus petit rayon, ou −1 */
    function trace() {
      var dx = p1.x - p0.x, dz = p1.z - p0.z, D = Math.sqrt(dx * dx + dz * dz), den = p0.tx * p1.tz - p0.tz * p1.tx, cs = p0.tx * p1.tx + p0.tz * p1.tz, a, b, k, th, i2, m = 1e9, da, ds, ax, az, lx, lz, ll, lp = 0;
      if (D < 0.4 || (dx * p0.tx + dz * p0.tz < 0.1 * D && cs > 0)) return -1;
      a = (dx * p1.tz - dz * p1.tx) / den; b = (dx * p0.tz - dz * p0.tx) / den; th = Math.acos(borne(cs, -1, 1));
      if (Math.abs(den) > 0.05 && a > 0.05 * D && -b > 0.05 * D && a < 4 * D && -b < 4 * D && th < 2.7) { k = 4 / 3 * Math.tan(th / 4) / Math.tan(th / 2); a *= k; b *= -k; } else a = b = 0.4 * D;
      bx0 = p0.x; bz0 = p0.z; bx1 = p0.x + p0.tx * a; bz1 = p0.z + p0.tz * a; bx2 = p1.x - p1.tx * b; bz2 = p1.z - p1.tz * b; bx3 = p1.x; bz3 = p1.z;
      for (i2 = 0; i2 <= N; i2++) { bez(i2 / N); BX[i2] = OB.x; BZ[i2] = OB.z; }
      ax = p0.tx; az = p0.tz;
      for (i2 = 1; i2 <= N + 1; i2++) {
        if (i2 <= N) { lx = BX[i2] - BX[i2 - 1]; lz = BZ[i2] - BZ[i2 - 1]; ll = Math.sqrt(lx * lx + lz * lz) || 1e-6; lx /= ll; lz /= ll; } else { lx = p1.tx; lz = p1.tz; }
        da = Math.abs(Math.atan2(ax * lz - az * lx, ax * lx + az * lz)); ds = i2 === 1 ? ll / 2 : i2 > N ? lp / 2 : (ll + lp) / 2;
        if (da > 1e-4 && ds / da < m) m = ds / da;
        ax = lx; az = lz; lp = ll;
      }
      return m;
    }
    function empiete(A, k, sens) {
      if (!A.deux) return 0;
      var k2 = k + sens, tx = (A.x[k2] - A.x[k]) * sens, tz = (A.z[k2] - A.z[k]) * sens, h = Math.sqrt(tx * tx + tz * tz) || 1, n = 0, i2, dx, dz;
      for (i2 = 0; i2 <= N; i2++) { dx = BX[i2] - A.x[k]; dz = BZ[i2] - A.z[k]; if ((dx * tx + dz * tz) / h * sens > 0.5 && Math.abs(dz * tx - dx * tz) / h > 0.8) n++; }
      return n;
    }
    function roulable(x, y, z) { r.sol(x, z, y + 0.6, SN, null); var q = SN.type; return q === 'chaussee' || q === 'marquage' || q === 'paves' || q === 'beton'; }
    function lien(c0, d0) {
      var A = arcDe(c0), B = arcDe(d0), i2, j, k, q, l = [], ok = null, pire = 1e9, hors, m, tx, tz, h, y, ea, eb, max;
      var pa = A.anneau ? 0.55 : A.long < 14 && prolonge(c0 ^ 1) >= 0 ? 0.9 : 0.48, pb = B.anneau ? 0.64 : B.long < 14 && prolonge(d0) >= 0 ? 0.9 : 0.48;      // une rue très courte peut être presque toute mangée par le virage
      for (i2 = 0; i2 < ESSAIS.length; i2++) {
        ea = ESSAIS[i2]; if (ea > pa * A.long) break;
        pose(A, A.long - ea, p0);
        for (j = 0; j < ESSAIS.length; j++) {
          eb = ESSAIS[j]; if (eb > pb * B.long) break;
          pose(B, eb, p1); q = trace();
          if (q >= 2.7) l.push({ n: Math.min(q, 8) - 0.10 * (ea + eb) - 0.5 * (empiete(A, A.n - 1, -1) + empiete(B, 0, 1)), ea: ea, eb: eb, r: q });
        }
      }
      l.sort(function (a, b) { return b.n - a.n; });
      for (k = 0; k < l.length && k < 26; k++) {
        m = l[k]; pose(A, A.long - m.ea, p0); pose(B, m.eb, p1); trace(); hors = 0; max = Math.min(3.5, pire + m.n * 0.4);
        for (i2 = 1; i2 < N && hors < max; i2++) {
          tx = BX[i2 + 1] - BX[i2 - 1]; tz = BZ[i2 + 1] - BZ[i2 - 1]; h = Math.sqrt(tx * tx + tz * tz) || 1; tx *= 0.8 / h; tz *= 0.8 / h; y = p0.y + (p1.y - p0.y) * i2 / N;
          if (!roulable(BX[i2] - tz, y, BZ[i2] + tx)) hors++;
          if (!roulable(BX[i2] + tz, y, BZ[i2] - tx)) hors++;
        }
        if (hors < max) { pire = hors - m.n * 0.4; ok = m; }
        if (!hors) break;
      }
      if (!ok) return null;
      pose(A, A.long - ok.ea, p0); pose(B, ok.eb, p1); trace();
      for (h = 0, i2 = 1; i2 <= N; i2++) h += Math.sqrt((BX[i2] - BX[i2 - 1]) * (BX[i2] - BX[i2 - 1]) + (BZ[i2] - BZ[i2 - 1]) * (BZ[i2] - BZ[i2 - 1]));
      h *= 1.002;
      var n = Math.max(4, Math.round(h / 0.8) + 1), K = nouvelArc(-1, n, h, Math.min(A.lim, B.lim)), s = 0, xa = p0.x, za = p0.z, ds, f;
      K.ea = ok.ea; K.eb = ok.eb; K.rayon = ok.r; K.mini = 2.6;
      for (k = 0, i2 = 0; i2 <= 64 && k < n; i2++) {              // points à pas égal le long de la courbe
        bez(i2 / 64); ds = Math.sqrt((OB.x - xa) * (OB.x - xa) + (OB.z - za) * (OB.z - za));
        while (k < n && s + ds >= k * K.pas - 1e-6) { f = ds > 1e-9 ? borne((k * K.pas - s) / ds, 0, 1) : 0; K.x[k] = xa + (OB.x - xa) * f; K.z[k] = za + (OB.z - za) * f; k++; }
        s += ds; xa = OB.x; za = OB.z;
      }
      for (; k < n; k++) { K.x[k] = p1.x; K.z[k] = p1.z; }
      for (k = 0; k < n; k++) {
        y = p0.y + (p1.y - p0.y) * k / (n - 1); r.sol(K.x[k], K.z[k], y + 0.6, SN, null);
        K.y[k] = k && k < n - 1 && Math.abs(SN.y - y) < 0.5 ? SN.y : y; K.md[k] = K.mg[k] = 1.3; K.dr[k] = A.dr[A.n - 1];
      }
      vitesses(K);
      return K;
    }

    /* ---------- où peut-on aller ? ---------- */
    var suites = [], S, q, q0, o, l, K, n, km = 0;
    function capDe(A, k) { var a = Math.max(0, k - 1), b = Math.min(A.n - 1, k + 1); return Math.atan2(A.x[b] - A.x[a], A.z[a] - A.z[b]) * DEG; }
    function angle(a) { a = (a % 360 + 540) % 360 - 180; return a; }
    /* deux rues qui se suivent : les deux lignes se rejoignent au même point, l’écart se fond sur une douzaine de mètres */
    function raccorde(A, B) {
      var dx = (B.x[0] - A.x[A.n - 1]) / 2, dz = (B.z[0] - A.z[A.n - 1]) / 2, dy = (B.y[0] - A.y[A.n - 1]) / 2, k, m, f, d, tx = A.x[A.n - 1] - A.x[A.n - 2], tz = A.z[A.n - 1] - A.z[A.n - 2], h = Math.sqrt(tx * tx + tz * tz) || 1;
      if (Math.abs(dx) + Math.abs(dz) < 0.01 || dx * dx + dz * dz > 1) return;
      d = (dz * tx - dx * tz) / h;
      m = Math.min(7, A.n - 1); for (k = 0; k < m; k++) { f = 1 - k / m; f = f * f * (3 - 2 * f); A.x[A.n - 1 - k] += dx * f; A.z[A.n - 1 - k] += dz * f; A.y[A.n - 1 - k] += dy * f; A.md[A.n - 1 - k] -= d * f; A.mg[A.n - 1 - k] += d * f; }
      m = Math.min(7, B.n - 1); for (k = 0; k < m; k++) { f = 1 - k / m; f = f * f * (3 - 2 * f); B.x[k] -= dx * f; B.z[k] -= dz * f; B.y[k] -= dy * f; B.md[k] += d * f; B.mg[k] -= d * f; }
    }
    for (c = 0; c < NC; c++) if (ab(c) && r.permis(c)) arcDe(c);
    for (c = 0; c < NC; c++) { q = prolonge(c); if (arcs[c] && q >= 0 && arcs[q]) raccorde(arcs[c], arcs[q]); }
    for (c = 0; c < NC; c++) {
      if (!ab(c) || !r.permis(c)) continue;
      suites[c] = [];
      if (arcs[c].mini < 2.6 && !arcs[c].anneau) { suites[c] = null; continue; }        // trop étroit pour une voiture
      S = r.sorties(r.fin(c), c); l = [];
      for (i = 0, q = 180; i < S.length; i++) if (S[i].classe !== 'C') q = Math.min(q, Math.abs(S[i].angle));
      q0 = q;
      for (i = 0; i < S.length; i++) if (S[i].classe !== 'C' && Math.abs(S[i].angle) <= (q < 100 ? 148 : 150)) l.push(S[i].code);       // on ne fait demi-tour que s’il n’y a rien d’autre
      for (i = 0; i < l.length; i++) {
        q = l[i]; K = null;
        if (prolonge(c) !== q) { K = lien(c, q); if (!K && T[q >> 1].long < 14 && (a = prolonge(q)) >= 0 && ab(a) && r.permis(a) && (K = lien(c, a))) q = a; if (!K) continue; }        // rue minuscule : on vire directement dans la suivante
        K && (K.id = -1);
        o = angle(capDe(arcDe(q), 0) - capDe(arcs[c], arcs[c].n - 1));
        suites[c].push({ c: c, d: q, K: K, angle: o, n: arcs[c].noeud, J: null, rang: 2, bit: 0, conf: 0, clign: 0, sortie: K ? K.long - K.ea + 3 : 8,
          poids: (K && q0 < 70 && Math.abs(o) > 100 ? 0.06 : K ? 1 : 3.2) * (T[q >> 1].classe === 'A' ? 1.7 : 0.8) * (1 + 0.25 * T[q >> 1].importance) });
      }
    }
    /* on ne garde que les rues d’où l’on rejoint le grand réseau : un quartier qui avale les voitures finirait en bouchon */
    function courbe(A, k) { var a = Math.max(0, k - 2), b = Math.min(A.n - 1, k + 2), m = (a + b) >> 1, t1, t2; if (b - a < 2) return 0; t1 = Math.atan2(A.x[m] - A.x[a], A.z[a] - A.z[m]); t2 = Math.atan2(A.x[b] - A.x[m], A.z[m] - A.z[b]); return Math.min(0.12, Math.abs(Math.atan2(Math.sin(t2 - t1), Math.cos(t2 - t1))) / ((b - a) / 2 * A.pas)); }
    function troncons(A) {                                        // passages où il reste moins de 3,90 m, dans le sens de l’arc
      var l = [], k, d = -1, e;
      if (!A.deux) return l;
      for (k = 0; k <= A.n; k++) { e = k < A.n && A.md[k] + A.mg[k] - 4.5 * courbe(A, k) < 3.9; if (e && d < 0) d = k; if (!e && d >= 0) { if (l.length && d * A.pas - l[l.length - 1].b < 26) l[l.length - 1].b = (k - 1) * A.pas; else l.push({ g: null, a: d * A.pas, b: (k - 1) * A.pas, dir: 0 }); d = -1; } }
      return l;
    }
    var av = [], arr = [], VU = new Uint8Array(NC), VR = new Uint8Array(NC), PILE = new Int32Array(NC), depart = -1;
    for (c = 0; c < NC; c++) { av.push([]); arr.push([]); }
    for (c = 0; c < NC; c++) if (suites[c]) for (i = 0; i < suites[c].length; i++) if (suites[suites[c][i].d]) { av[c].push(suites[c][i].d); arr[suites[c][i].d].push(c); }
    function parcourt(dep, graphe, vu2) { var h = 1, y, k; vu2.fill(0); vu2[dep] = 1; PILE[0] = dep; while (h) { y = PILE[--h]; for (k = 0; k < graphe[y].length; k++) if (!vu2[graphe[y][k]] && suites[graphe[y][k]]) { vu2[graphe[y][k]] = 1; PILE[h++] = graphe[y][k]; } } }
    function etendue(dep) { var k, som = 0; parcourt(dep, av, VU); parcourt(dep, arr, VR); for (k = 0; k < NC; k++) if (VR[k]) som += arcs[k].long * (VU[k] ? 1 : 0.5); return som; }
    n = 0;
    for (c = 0, i = 0; c < NC && i < 12; c += 1) if (suites[c] && T[c >> 1].classe === 'A' && !VR[c]) { i++; q = etendue(c); if (q > n) { n = q; depart = c; } c += 41; }
    /* une longue rue où l’on ne se croise pas : la circulation ne la prend que dans un sens, si cela n’enclave pas plus de six cents mètres de rues. Deux files qui s’y attendent l’une l’autre ne repartiraient jamais */
    for (c = 0; c < NC && depart >= 0; c += 2) if (suites[c] && suites[c + 1] && c !== (depart & ~1)) {
      l = troncons(arcs[c]); for (i = 0, q = 0; i < l.length; i++) q += l[i].b - l[i].a;
      if (q < 40) continue;
      o = suites[c]; suites[c] = null; a = etendue(depart); suites[c] = o; o = suites[c + 1]; suites[c + 1] = null; b = etendue(depart); suites[c + 1] = o;
      if (Math.max(a, b) > n - arcs[c].long - 600) { suites[a >= b ? c : c + 1] = null; n = Math.max(a, b); }
    }
    if (depart >= 0) { etendue(depart); for (c = 0; c < NC; c++) if (suites[c] && !VR[c]) suites[c] = null; }
    for (c = 0; c < NC; c++) if (suites[c]) for (i = suites[c].length - 1; i >= 0; i--) if (!suites[suites[c][i].d]) suites[c].splice(i, 1);
    for (c = 0; c < NC; c++) if (suites[c]) km += arcs[c].long / 1000;
    /* où passent la camionnette et le bus : la rue est assez large, et il en part au moins une autre qui l’est aussi */
    var passe = [null], change, k;
    for (n = 1; n < PASSE.length; n++) {
      l = new Uint8Array(NC); passe.push(l);
      for (c = 0; c < NC; c++) if (suites[c]) { o = arcs[c]; for (k = 0, a = 0, b = 0; k < o.n; k++) if (o.md[k] + o.mg[k] + (o.deux ? 0 : 1.5) < PASSE[n]) { a += o.pas; b = Math.max(b, a); } else a = 0; l[c] = o.anneau || b <= 8 ? 1 : 0; }
      do { change = false; for (c = 0; c < NC; c++) if (l[c]) { for (i = 0, a = 0; i < suites[c].length; i++) a |= l[suites[c][i].d]; if (!a) { l[c] = 0; change = true; } } } while (change);
    }

    /* ---------- carrefours : qui gêne qui, qui passe d’abord ---------- */
    var noeuds = {}, liste = [];
    for (c = 0; c < NC; c++) if (suites[c]) for (i = 0; i < suites[c].length; i++) (noeuds[arcs[c].noeud] || (noeuds[arcs[c].noeud] = [])).push(suites[c][i]);
    function pointsDe(M) {
      var A = arcs[M.c], B = arcs[M.d], p = [], q = [], s, a = M.K ? A.long - M.K.ea : A.long, k, l = A.long;      // q : mètres parcourus au-delà du bout de la rue
      for (s = Math.max(0, l - 13); s < a; s += 1) { pose(A, s, p0); p.push(p0.x, p0.z); q.push(s - l); }
      if (M.K) for (k = 0; k < M.K.n; k++) { p.push(M.K.x[k], M.K.z[k]); q.push(k * M.K.pas - M.K.ea); }
      a = M.K ? M.K.eb : 0; l = M.K ? M.K.long - M.K.ea - a : 0;
      for (s = a; s < Math.min(B.long * 0.6, a + (M.K ? 4 : 7)); s += 1) { pose(B, s, p0); p.push(p0.x, p0.z); q.push(l + s); }
      M.sp = new Float32Array(q); M.deb = 99; M.fin = -99;
      return new Float32Array(p);
    }
    function croise(M, W) {
      if (M.c === W.c) return false;                              // ils se suivent
      if (!M.K && !W.K && W.c === (M.d ^ 1)) return false;        // ils se croisent sur la même route
      var a = M.pts, b = W.pts, i2, j, oui = false, e, e1 = 99, e2 = -99;
      for (i2 = 0; i2 < a.length; i2 += 2) for (j = 0; j < b.length; j += 2) if ((a[i2] - b[j]) * (a[i2] - b[j]) + (a[i2 + 1] - b[j + 1]) * (a[i2 + 1] - b[j + 1]) < 3.6) { oui = true; e = M.sp[i2 / 2]; if (e < e1) e1 = e; e2 = e; break; }
      if (M.d === W.d) e2 = Math.min(e2, e1 + 2.5);                 // ensuite, ils se suivent
      if (oui) { M.deb = Math.min(M.deb, e1); M.fin = Math.max(M.fin, e2); }
      return oui;
    }
    function mord(M, l) {                                          // arrêté à sa ligne, gêne-t-il encore ceux qui passent ? Deux rues qui arrivent côte à côte ne se séparent que loin du carrefour
      var A = arcs[M.c], b, i2, p, dx, dz, u, w;
      pose(A, Math.max(0.1, A.long - M.ligne - 2.2), p0);
      for (b = 0; b < l.length; b++) if (l[b].c !== M.c && (l[b].bit & M.conf)) for (p = l[b].pts, i2 = 0; i2 < p.length; i2 += 2) {
        dx = p[i2] - p0.x; dz = p[i2 + 1] - p0.z; u = Math.abs(dx * p0.tx + dz * p0.tz) - 2.2; w = Math.abs(dz * p0.tx - dx * p0.tz) - 0.95;
        if (u < 1.3 && w < 1.3 && (u < 0 || w < 0 || u * u + w * w < 1.7)) return true;
      }
      return false;
    }
    for (n in noeuds) {
      l = noeuds[n]; var vus = {}, nc = 0, genre = NG[n], J, a, b, conflit = false, grande = 0;
      for (i = 0; i < l.length; i++) { if (!vus[l[i].c]) { vus[l[i].c] = 1; nc++; } l[i].pts = pointsDe(l[i]); grande = Math.max(grande, T[l[i].c >> 1].importance); }
      if (l.length > 30) l.length = 30;
      for (a = 0; a < l.length; a++) { l[a].bit = 1 << a; for (b = 0; b < l.length; b++) if (a !== b && croise(l[a], l[b])) { l[a].conf |= 1 << b; conflit = true; } }
      for (a = 0; a < l.length; a++) {
        o = l[a]; if (o.fin > -99) o.sortie = Math.max(0.5, o.fin + 0.6); else { o.deb = 0; o.fin = 0; }
        o.clign = genre === 2 && !arcs[o.d].anneau ? 1 : genre === 2 ? 0 : o.K && o.angle > 25 ? 1 : o.K && o.angle < -25 ? -1 : 0;
        if (genre === 2) o.rang = arcs[o.c].anneau ? 2 : 0;
        else if (prolonge(o.c) >= 0 || (T[o.c >> 1].importance === grande && genre !== 4)) o.rang = o.K && o.angle < -20 ? 1 : 2;
        else o.rang = 0;
        if (genre === 3) o.rang = o.K && o.angle < -20 ? 1 : 2;
      }
      if ((nc < 2 || !conflit) && genre !== 3) continue;
      J = { n: +n, genre: genre, mvts: l, occ: [], occM: [], nocc: 0, feu: null, x: R.nxm ? r.noeud(+n).x : 0, z: r.noeud(+n).z, rayon: 6 };
      for (a = 0; a < l.length; a++) { l[a].J = J; for (b = 0; b < l[a].pts.length; b += 2) J.rayon = Math.max(J.rayon, Math.min(28, Math.sqrt(Math.pow(l[a].pts[b] - J.x, 2) + Math.pow(l[a].pts[b + 1] - J.z, 2)))); }
      for (a = 0; a < l.length; a++) l[a].ligne = borne(0.8 - l[a].deb, genre === 3 ? 3.4 : l[a].rang > 1 ? 2.2 : 1.3, Math.max(1.3, Math.min(12, arcs[l[a].c].long * 0.6)));      // la ligne d’arrêt, en mètres avant le bout de la rue : toujours avant le premier croisement
      for (a = 0; a < l.length; a++) { o = l[a]; q = o.ligne; while (mord(o, l) && o.ligne < Math.min(24, arcs[o.c].long * 0.6)) o.ligne += 1; if (mord(o, l)) o.ligne = q; }
      for (a = 0; a < 12; a++) { J.occ.push(null); J.occM.push(null); }
      noeuds[n] = J; liste.push(J);
    }
    /* un giratoire est un tout : pas plus de voitures dans l’anneau qu’il n’en tient */
    var anneaux = [null], nAnneaux = 0;
    for (c = 0; c < NC; c++) if (arcs[c] && arcs[c].anneau && !arcs[c].id) {
      nAnneaux++; q = c; l = 0;
      for (i = 0; i < 40 && arcs[q] && !arcs[q].id; i++) {
        arcs[q].id = nAnneaux; l += arcs[q].long; S = r.sorties(r.fin(q), q);
        for (a = 0, b = -1; a < S.length; a++) if (anneau(S[a].code)) b = S[a].code;
        if (b < 0) break; q = b; if (!arcs[q] && ab(q)) arcDe(q);
      }
      anneaux[nAnneaux] = { long: l, max: Math.max(2, Math.floor(l / 14)), nb: 0 };
    }

    /* ---------- passages étroits : là où deux voitures ne se croisent pas, c’est chacun son tour ---------- */
    var etroits = [];
    for (c = 0; c < NC; c += 2) if (arcs[c] && arcs[c + 1] && deuxSens(c)) {
      l = troncons(arcs[c]); if (!l.length) continue;
      arcs[c].etr = l; arcs[c + 1].etr = [];
      for (i = l.length - 1; i >= 0; i--) arcs[c + 1].etr.push({ g: null, a: arcs[c].long - l[i].b, b: arcs[c].long - l[i].a, dir: 1 });
    }
    for (c = 0; c < NC; c++) if (suites[c]) for (i = 0; i < suites[c].length; i++) { l = arcs[suites[c][i].d].etr; q = 0; if (l) for (a = 0; a < l.length; a++) q += l[a].b - l[a].a; if (q > 15) suites[c][i].poids *= q > 40 ? 0.15 : 0.45; }      // on évite les rues où l’on ne se croise pas
    /* où l’on attend : à quatre mètres et demi de l’entrée, ou plus loin s’il faut cela pour que l’autre sorte à l’aise (pres : la ligne la plus proche, celle qui compte pour le joueur, dans son sens). Mieux encore, au premier
       endroit large de cinq mètres depuis dix mètres déjà, jusqu’à cinquante mètres avant : qui sort du passage a le temps de reprendre sa droite, au lieu de frotter toute la file */
    function attente(A) {
      function largeur(s, l) { for (var k = Math.max(0, Math.floor((s - l) / A.pas)), m = 9; k <= Math.ceil(s / A.pas) && k < A.n; k++) m = Math.min(m, A.md[k] + A.mg[k]); return m; }
      for (var j = 0, e, m, x, d; j < A.etr.length; j++) {
        e = A.etr[j]; e.att = 4.5;
        while (e.att < 14 && e.a - e.att > 7 && largeur(e.a - e.att, 4.5) < 4.7) e.att += 1;
        e.pres = e.att; m = Math.min(4.4, largeur(e.a - e.att, 6));
        for (d = e.att + 1; m < 5.05 && d < 50 && e.a - d > (j ? A.etr[j - 1].b + 24 : 18); d++) { x = largeur(e.a - d + 10, 16); if (x > m) { m = x + 0.05; e.att = d; if (x >= 5) break; } }
      }
    }
    for (c = 0; c < NC; c++) if (arcs[c] && arcs[c].etr) attente(arcs[c]);
    function range(code, i2, g, dir) {                            // donne le passage au groupe g, puis à la rue d’après s’il continue
      var n2 = 0, m = 0, e, A;
      while (n2++ < 12) {
        A = arcs[code]; e = A.etr[i2]; if (e.g) return;
        e.g = g; e.dir = dir; g.long += e.b - e.a + (m ? m + e.a : 0); m = A.long - e.b; A = arcs[code ^ 1].etr[A.etr.length - 1 - i2]; A.g = g; A.dir = 1 - dir;
        if (e.b < arcs[code].long - 14) return;
        code = prolonge(code); if (code < 0 || !arcs[code] || !arcs[code].etr || arcs[code].etr[0].a > 14) return;
        i2 = 0;
      }
    }
    for (c = 0; c < NC; c += 2) if (arcs[c] && arcs[c].etr) for (i = 0; i < arcs[c].etr.length; i++) if (!arcs[c].etr[i].g) {
      o = { mvt: -9, nb: [0, 0], vu: [-9, -9], depuis: [0, 0], long: 0, jT: -9, jd: 0, jdir: 0 }; etroits.push(o); range(c, i, o, 0);
      l = arcs[c].etr[i]; if (l.a < 14) { q = prolonge(c ^ 1); if (q >= 0 && arcs[q] && arcs[q].etr && arcs[q].etr[0].a < 14) range(q, 0, o, 1); }
    }

    /* ---------- feux : les nœuds voisins forment un seul carrefour, à deux phases ---------- */
    var feux = [], grappe, reste = [], m, cap0, m0, fusion;
    /* ce que porte un axe : 2, une rue qui sort d’un tunnel, où personne ne doit faire la queue ; 1, une rue qui continue au-delà ; 0, rien de tel */
    function porte(m2, axe) { return m2.arrivees.reduce(function (p, A) { return A.axe === axe ? Math.max(p, T[A.code >> 1].tunnel ? 2 : prolonge(A.code) >= 0 ? 1 : 0) : p; }, 0); }
    for (n = 0; n < NG.length; n++) if (NG[n] === 3) reste.push(r.noeud(n));
    while (reste.length) {
      grappe = [reste.pop()];
      for (i = 0; i < grappe.length; i++) for (a = reste.length - 1; a >= 0; a--) if (Math.pow(reste[a].x - grappe[i].x, 2) + Math.pow(reste[a].z - grappe[i].z, 2) < 2025) grappe.push(reste.splice(a, 1)[0]);
      m = { arrivees: [], decale: (grappe[0].n * 7.3) % 34, seul: true }; grande = 99; cap0 = 0; fusion = false;      // importance : de 1, un grand axe, à 6, une ruelle
      for (i = 0; i < grappe.length; i++) for (a = 0; a < grappe[i].codes.length; a++) {
        q = grappe[i].codes[a] ^ 1; if (!r.permis(q)) continue;
        o = T[q >> 1]; r.lire(q >> 1, (q & 1) ? 0 : o.long, P); b = (q & 1) ? P.cap + 180 : P.cap;
        m.arrivees.push({ code: q, noeud: grappe[i].n, cap: angle(b), x: P.x, z: P.z, axe: 0 });
        m0 = o.importance - (o.classe === 'A' ? 0.5 : 0); if (m0 < grande) { grande = m0; cap0 = b; }
      }
      for (i = 0; i < m.arrivees.length; i++) { b = Math.abs(angle(m.arrivees[i].cap - cap0)); m.arrivees[i].axe = b > 45 && b < 135 ? 1 : 0; if (m.arrivees[i].axe) m.seul = false; }
      for (i = 0; i < m.arrivees.length; i++) for (a = 0; a < i; a++) if (m.arrivees[i].noeud === m.arrivees[a].noeud && m.arrivees[i].axe === m.arrivees[a].axe && Math.abs(angle(m.arrivees[i].cap - m.arrivees[a].cap)) < 60 && T[m.arrivees[i].code >> 1].classe !== 'C' && T[m.arrivees[a].code >> 1].classe !== 'C') { b = T[m.arrivees[i].code >> 1].importance < T[m.arrivees[a].code >> 1].importance ? a : i; m.arrivees[b].axe = 1 - m.arrivees[b].axe; m.seul = false; fusion = true; }      // deux rues qui se rejoignent : chacune son tour
      if (fusion && porte(m, 1) > porte(m, 0)) m.arrivees.forEach(function (A) { A.axe = 1 - A.axe; });      // celle qui a cédé son tour était la grande route : le vert long lui revient
      /* les rues intérieures au carrefour, d’un nœud à l’autre : celle qui débouche là où personne ne la coupe ne s’arrête pas (axe 2, toujours vert), sinon elle se remplit et le bouche ;
         et si l’on ne peut entrer que dans une rue trop courte pour y attendre, les deux feux passent au vert ensemble, sinon jamais personne ne passerait */
      for (i = 0; i < m.arrivees.length; i++) { o = m.arrivees[i]; if (!grappe.some(function (N) { return N.n === r.fin(o.code ^ 1); })) continue; o.dedans = true; if (!m.arrivees.some(function (A) { return A.noeud === o.noeud && A.axe === 1 - o.axe; })) o.axe = 2; }
      for (i = 0; i < m.arrivees.length; i++) {
        S = suites[m.arrivees[i].code] || []; q = -1;
        for (a = 0; a < S.length; a++) { o = null; for (b = 0; b < m.arrivees.length; b++) if (m.arrivees[b].dedans && m.arrivees[b].code === S[a].d) o = m.arrivees[b]; q = o && arcs[o.code] && arcs[o.code].long < 14 && (q < 0 || q === o.axe) ? o.axe : 9; }
        if (q === 0 || q === 1) m.arrivees[i].axe = q;
      }
      feux.push(m);
      for (i = 0; i < m.arrivees.length; i++) if (noeuds[m.arrivees[i].noeud] && noeuds[m.arrivees[i].noeud].mvts) noeuds[m.arrivees[i].noeud].feu = m;
    }

    /* ---------- points d’apparition, un tous les 24 m, rangés par carrés de 200 m ---------- */
    var carres = grille(r.brut, 200), points = { code: [], s: [], x: [], z: [], y: [] };
    for (c = 0; c < NC; c++) {
      if (!suites[c] || arcs[c].anneau || arcs[c].long < 26) continue;
      for (i = 10; i < arcs[c].long - 14; i += 24) {
        pose(arcs[c], i, p0); range2(carres, p0.x, p0.z, points.code.length);
        points.code.push(c); points.s.push(i); points.x.push(p0.x); points.z.push(p0.z); points.y.push(p0.y);
      }
    }
    var rues = grille(r.brut, 160);
    for (i = 0; i < NT; i++) for (o = T[i], a = o.debut; a < o.debut + o.nb; a += 6) range2(rues, r.brut.x[a], r.brut.z[a], i);
    return { rues: rues, passe: passe, T: T, arcDe: arcDe, arcs: arcs, suites: suites, noeuds: noeuds, carrefours: liste, feux: feux, anneaux: anneaux, etroits: etroits, carres: carres, points: points, pose: pose, prolonge: prolonge, nouvelArc: nouvelArc, vitesses: vitesses, km: km };
  }

  /* ================================================================== une circulation */

  /* les voies ne se calculent qu’une fois par réseau ; ce qu’une partie précédente y a laissé s’efface ici (une seule circulation vivante à la fois) */
  var memoireVoies = { r: null, v: null };
  function remetAZero(G) {
    var k, q, e;
    for (k = 0; k < G.carrefours.length; k++) { for (q = 0; q < 12; q++) G.carrefours[k].occ[q] = G.carrefours[k].occM[q] = null; G.carrefours[k].nocc = 0; }
    for (k = 0; k < G.etroits.length; k++) { e = G.etroits[k]; e.nb[0] = e.nb[1] = e.depuis[0] = e.depuis[1] = 0; e.vu[0] = e.vu[1] = e.mvt = e.jT = -9; }
  }
  function creer(o) {
    o = o || {};
    var r = o.route, H = hasardDe(Math.round(nb(o.graine, 1) * 7919) + 17), T = 0;
    if (memoireVoies.r !== r) { memoireVoies.v = voies(r); memoireVoies.r = r; }
    remetAZero(memoireVoies.v);
    var G = memoireVoies.v, arcs = G.arcs, suites = G.suites, C = o.conduite || GG.sim.conduite || null;
    var dens = nb(o.densite, 0.7), densP = nb(o.pietons, 0.7), densV = nb(o.cyclistes, 0.7), heure = nb(o.heure, 11), plafond = Math.min(NA, nb(o.plafond, NA)), ferme = false, nuit = 0, pluie = 0, gare, premier = true, autres = null, pJoueur = null;
    var st = { autos: 0, cyclistes: 0, pietons: 0, crees: 0, retires: 0, forces: 0, us: 0 }, ids = 1, i;
    var c = { autos: [], cyclistes: [], pietons: [], evenements: [], temps: 0 };

    /* ---------- événements : objets réutilisés ---------- */
    var EV = [], iEv = 0;
    for (i = 0; i < 40; i++) EV.push({ t: '', id: 0, genre: '', propre: false, ecart: 0, force: 0 });
    function dis(t, V) {
      if (c.evenements.length >= 32) return null;
      var e = EV[iEv = (iEv + 1) % 40];
      e.t = t; e.id = V ? V.id : 0; e.genre = V ? V.genre : ''; e.propre = false; e.ecart = 0; e.force = 0;
      c.evenements.push(e);
      return e;
    }

    /* ---------- les véhicules ---------- */
    var MAXP = 22;
    function vehicule(k) {
      var V = {
        actif: false, id: 0, genre: 'petite', teinte: 0, role: '', x: 0, y: 0, z: 0, cap: 0, tangage: 0, roulis: 0, v: 0, vx: 0, vz: 0, long: 4, large: 1.7, haut: 1.5, masse: 1000,
        stop: false, g: false, d: false, warnings: false, phares: 0, codes: false, appel: 0, klaxon: 0, braquage: 0, roue: 0, fondu: 0, cadence: 0, dvx: 0, dvz: 0, dlacet: 0,
        q: 0, vise: vise, suivre: suivre, garer: garer, repartir: repartir, retirer: retirer,
        /* ce qui suit ne regarde que ce fichier */
        velo: k < 0, fx: 0, fz: -1, pa: [], pm: [], pc: new Float64Array(MAXP + 1), p0: new Float64Array(MAXP), p1: new Float64Array(MAXP), np: 0, ip: 0, S: 0, P: null, emp: 2.5,
        e: 0, ev: 0, eb: 0, a: 0, vc: 9, zele: 1, acc: 1.4, tour: k < 0 ? -k * 0.013 : k * 0.004, gap: 1e9, vl: 0, lead: null, arret: 1e9, urg: 0, M: null, en: [null, null, null, null], ea: [0, 0, 0, 0], tArr: 0, attend: 0, bloque: 0, cede: 0, feu: 0, motif: '', pq: null, mArret: 0, vRep: 0, urgT: 0, reprend: 0, vlac: 0, serre: 0, pe: [null, null, null], pd: [0, 0, 0], pf: [0, 0, 0], pr: 0, garde: 0, touche: null, pose: 0, grimpe: 0, nS: -1, n1x: 0, n1z: -1, n2x: 0, n2z: -1, allonge: 1,
        face: null, dep: null, depT: 0, colle: 0, honk: 0, gene: 0, recule: 0, nez: 0, loin: 0, choc: 0, va: 0, ve: 0, lacet: 0, clign: 0, vp: 0, mode: '', ecart: 0, decale: 0, range: false, devantJ: false, ecMin: 9, frole: 0, eblouiT: 0, efface: false, sursis: 0, laisse: 0, dou: -1, poli: null, poliT: 0, poliJ: 0, sort: false, base: 6, sauf: 0, viseA: -9, viseDe: -9, cedeJ: -9
      };
      for (var j = 0; j < MAXP; j++) { V.pa.push(null); V.pm.push(null); }
      return V;
      function vise(x) { V.vp = Math.max(0, x); V.mode = 'vitesse'; V.range = false; }
      function suivre(m) { V.ecart = m; V.mode = 'ecart'; V.range = false; }
      function garer() { V.range = true; }
      function repartir() { V.range = false; }
      function retirer() { V.sort = true; }
    }
    for (i = 0; i < NA; i++) c.autos.push(vehicule(i));
    for (i = 0; i < NV; i++) c.cyclistes.push(vehicule(-1 - i));
    var tous = c.autos.concat(c.cyclistes);

    /* le joueur, vu comme un corps de plus */
    var J = { la: false, id: -1, joueur: true, velo: false, x: 0, y: 0, z: 0, fx: 0, fz: -1, long: 4, large: 1.7, v: 0, vx: 0, vz: 0, w: 0, choc: 0, courbe: 0, code: -1, noeud: -1, dist: 1e9, d: 0, voie: 0, arret: 0, x0: 0, z0: 0, surPlace: 0, phares: 0, av: 2, s: r.nouveau(), k: {}, rouge: -1, off: false, tr: 0, limite: 14 };
    var NJ = 11, DTJ = 0.2, JX = new Float64Array(NJ), JZ = new Float64Array(NJ), JFX = new Float64Array(NJ), JFZ = new Float64Array(NJ);
    var corps = [], nc = 0, cam = { x: 0, z: 0, y: 0, dx: 0, dz: 0, la: false };

    /* ---------- le chemin d’un véhicule : des morceaux d’arcs bout à bout, abscisses cumulées ---------- */
    var o1 = { x: 0, y: 0, z: 0, tx: 0, tz: 0, rl: 0, md: 0, mg: 0, dr: 0 }, o2 = { x: 0, y: 0, z: 0, tx: 0, tz: 0, rl: 0, md: 0, mg: 0, dr: 0 };
    function ou(V, s) { var i2 = V.ip; while (i2 < V.np - 1 && s >= V.pc[i2 + 1]) i2++; while (i2 > 0 && s < V.pc[i2]) i2--; return i2; }
    function finDe(V) { return V.pc[V.np]; }
    function sur(V, s, q) {
      var i2 = ou(V, s), A = V.pa[i2], f = borne((V.p0[i2] + s - V.pc[i2]) / A.pas, 0, A.n - 1), k = Math.min(A.n - 2, f | 0), g = f - k, dx, dz, h;
      q.x = A.x[k] + (A.x[k + 1] - A.x[k]) * g; q.y = A.y[k] + (A.y[k + 1] - A.y[k]) * g; q.z = A.z[k] + (A.z[k + 1] - A.z[k]) * g;
      dx = A.x[k + 1] - A.x[k]; dz = A.z[k + 1] - A.z[k]; h = Math.sqrt(dx * dx + dz * dz) || 1;
      q.tx = dx / h; q.tz = dz / h; q.rl = A.rl[k]; q.md = A.md[k]; q.mg = A.mg[k]; q.dr = A.dr[k];
      return q;
    }
    function empile(V, A, a, z) { var n = V.np; V.pa[n] = A; V.p0[n] = a; V.p1[n] = z; V.pm[n] = null; V.pc[n + 1] = V.pc[n] + z - a; V.np = n + 1; }
    /* la rue d’après, au hasard ; une rue où il a la place */
    function prolongeChemin(V) {
      var n = V.np - 1, A = V.pa[n], L = suites[A.code], i2, M, s = 0, t, m = null, g = GENRES[V.genre].gab;
      if (!L || V.np > MAXP - 3) return false;
      for (i2 = 0; i2 < L.length; i2++) { M = L[i2]; M._p = va(V, M, n, g) ? (A.anneau ? auRond(V, M, g) : M.poids) * (g > 1 && M.K && M.K.rayon < 6 ? 0.03 : 1) : 0; s += M._p; }
      if (s <= 0) for (i2 = 0; i2 < L.length; i2++) { M = L[i2]; M._p = va(V, M, n, 0) ? M.poids : 0; s += M._p; }
      if (s <= 0) return false;
      t = H() * s;
      for (i2 = 0; i2 < L.length; i2++) { M = L[i2]; if (M._p > 0) { m = M; t -= M._p; if (t <= 0) break; } }
      V.pm[n] = m; if (!A.anneau) V.dou = A.code;
      if (m.K) { V.p1[n] = A.long - m.K.ea; V.pc[n + 1] = V.pc[n] + V.p1[n] - V.p0[n]; empile(V, m.K, 0, m.K.long); empile(V, arcs[m.d], m.K.eb, arcs[m.d].long); } else empile(V, arcs[m.d], 0, arcs[m.d].long);
      return true;
    }
    function va(V, M, n, g) { return !(arcs[M.c].anneau && arcs[M.d].anneau && tours(V, n) > G.anneaux[arcs[M.c].id].long * 0.8 && suites[M.c].length > 1) && !(M.K && arcs[M.c].long - M.K.ea < V.p0[n] + 0.3) && !(g && !G.passe[g][M.d]) && !(V.pa[n].anneau && M.K && !arcs[M.d].anneau && n < 1); }
    /* dans un giratoire, chaque sortie a sa part, selon la rue ; on n’en fait presque jamais le tour pour repartir d’où l’on vient (V.dou) */
    function auRond(V, M, g) {
      var q = V.dou < 0 ? -1 : V.dou ^ 1, d = M.d, s = 0, i2, j, L;
      if (!arcs[d].anneau) return d === q ? 0.03 : M.poids;
      for (j = 0; j < 16 && d >= 0 && d !== M.c && (L = suites[d]); j++) for (i2 = 0, d = -1; i2 < L.length; i2++) if (arcs[L[i2].d].anneau) d = L[i2].d; else if (L[i2].d === q) return s + 0.03; else if (!g || G.passe[g][L[i2].d]) s += L[i2].poids;
      return s + 0.03;
    }
    function tours(V, n) { var s = 0; while (n >= 0 && (V.pa[n].anneau || V.pa[n].code < 0)) { if (V.pa[n].anneau) s += V.p1[n] - V.p0[n]; n--; } return s; }
    function oublieDerriere(V, garde) {
      while (V.np > 1 && V.pc[1] < V.S - garde) {
        for (var i2 = 1; i2 < V.np; i2++) { V.pa[i2 - 1] = V.pa[i2]; V.pm[i2 - 1] = V.pm[i2]; V.p0[i2 - 1] = V.p0[i2]; V.p1[i2 - 1] = V.p1[i2]; V.pc[i2 - 1] = V.pc[i2]; }
        V.pc[V.np - 1] = V.pc[V.np]; V.np--; V.pa[V.np] = null; V.pm[V.np] = null; V.ip = Math.max(0, V.ip - 1);
      }
    }
    /* un parcours imposé devient un seul long arc */
    function arcDuParcours(P) {
      if (P._arc) return P._arc;
      var n = Math.max(2, Math.round(P.long / 1.5) + 1), A = G.nouvelArc(-2, n, P.long, 25), s = r.nouveau(), k, q, w, h, sens;
      for (k = 0; k < n; k++) {
        q = Math.min(P.long, k * A.pas); P.lire(q, s); w = P.voie ? P.voie(q, 0) : null; h = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1;
        w = w ? w.d : s.ld / 2; sens = 1;
        A.x[k] = s.x - s.tz / h * w; A.z[k] = s.z + s.tx / h * w; A.y[k] = s.y + w * s.devers; A.rl[k] = -Math.atan(s.devers * sens) * DEG; A.md[k] = s.ld - w; A.mg[k] = s.lg + w; A.dr[k] = s.dr;
      }
      G.vitesses(A);
      for (k = 0; k < n; k++) if (P.limite) A.v[k] = Math.min(A.v[k], P.limite(k * A.pas));
      return (P._arc = A);
    }

    /* ---------- pose : deux essieux sur la trajectoire ---------- */
    function place(V) {
      var h = V.emp / 2, dx, dz, l, q, y;
      V.ip = ou(V, V.S);
      sur(V, V.S + h, o1); sur(V, V.S - h, o2);
      /* décalé de sa ligne, il suit une direction qui tourne avec lui : celle des tronçons saute d’un point à l’autre, et au bord d’un petit giratoire un vélo avancerait par bonds */
      q = V.nS < 0 ? 1 : Math.min(1, Math.abs(V.S - V.nS) / 1.2); V.nS = V.S;
      V.n1x += (o1.tx - V.n1x) * q; V.n1z += (o1.tz - V.n1z) * q; V.n2x += (o2.tx - V.n2x) * q; V.n2z += (o2.tz - V.n2z) * q;
      o1.x -= V.n1z * V.e; o1.z += V.n1x * V.e; o2.x -= V.n2z * V.eb; o2.z += V.n2x * V.eb;
      dx = o1.x - o2.x; dz = o1.z - o2.z; l = Math.sqrt(dx * dx + dz * dz) || 1; dx /= l; dz /= l;
      if (V.lacet) { q = V.lacet * RAD; y = dx * Math.cos(q) - dz * Math.sin(q); dz = dx * Math.sin(q) + dz * Math.cos(q); dx = y; }
      V.fx = dx; V.fz = dz; V.x = (o1.x + o2.x) / 2; V.z = (o1.z + o2.z) / 2; V.y = (o1.y + o2.y) / 2;
      q = Math.atan2(dx, -dz) * DEG; V.cap = q < 0 ? q + 360 : q;
      V.tangage = Math.atan((o1.y - o2.y) / l) * DEG + V.a * 0.35; V.roulis = o1.rl;
      V.vx = dx * V.v; V.vz = dz * V.v;
      q = V.n1x * V.n2z - V.n1z * V.n2x; V.braquage = borne(-Math.asin(borne(q, -1, 1)) * DEG * 1.1, -38, 38);
    }
    /* de combien deux rectangles (agrandis de m) se recouvrent ; 0 : pas du tout */
    function recouvre(a, b, m) {
      var ex = b.x - a.x, ez = b.z - a.z, al = a.long / 2 + m, ad = a.large / 2 + m, bl = b.long / 2, bd = b.large / 2, cs, sn, p, q;
      if (ex * ex + ez * ez > (al + bl + 1.6) * (al + bl + 1.6) || Math.abs(a.y - b.y) > 2.6) return 0;
      cs = Math.abs(a.fx * b.fx + a.fz * b.fz); sn = Math.abs(a.fx * b.fz - a.fz * b.fx);
      p = al + bl * cs + bd * sn - Math.abs(ex * a.fx + ez * a.fz); if (p <= 0) return 0;
      q = ad + bl * sn + bd * cs - Math.abs(ez * a.fx - ex * a.fz); if (q <= 0) return 0; if (q < p) p = q;
      q = bl + al * cs + ad * sn - Math.abs(ex * b.fx + ez * b.fz); if (q <= 0) return 0; if (q < p) p = q;
      q = bd + al * sn + ad * cs - Math.abs(ez * b.fx - ex * b.fz); if (q <= 0) return 0;
      return q < p ? q : p;
    }

    /* ---------- regarder devant : la route, les autres, les carrefours.  Dix fois par seconde, chacun son tour ---------- */
    var NQ = 66, QX = new Float64Array(NQ), QY = new Float64Array(NQ), QZ = new Float64Array(NQ), QTX = new Float64Array(NQ), QTZ = new Float64Array(NQ), QD = new Float64Array(NQ), QG = new Float64Array(NQ), QS = new Float64Array(NQ), nq = 0, sansFin = false;
    function balaye(V, D) {                                        // le couloir devant lui, un point tous les 2 m
      var n = Math.min(NQ - 1, Math.ceil(D / PAS)), i2 = V.ip, k, s, A, f, j, g, w, v2 = 1e4, fin = finDe(V), adh = pluie > 0.3 ? 0.75 : 1, h, dx, dz;
      nq = 0;
      for (k = 0; k <= n; k++) {
        s = V.S + k * PAS; if (s > fin) break;
        while (i2 < V.np - 1 && s >= V.pc[i2 + 1]) i2++;
        A = V.pa[i2]; f = borne((V.p0[i2] + s - V.pc[i2]) / A.pas, 0, A.n - 1); j = Math.min(A.n - 2, f | 0); g = f - j;
        QX[k] = A.x[j] + (A.x[j + 1] - A.x[j]) * g; QY[k] = A.y[j] + (A.y[j + 1] - A.y[j]) * g; QZ[k] = A.z[j] + (A.z[j + 1] - A.z[j]) * g; QD[k] = A.md[j]; QG[k] = A.mg[j]; QS[k] = A.ms[j];
        w = A.v[j]; w = w < A.lim - 0.01 ? w * (V.velo ? 0.9 : adh * (0.96 + 0.1 * (V.zele - 0.85))) : w * V.zele;
        w = w * w + 2 * 1.5 * Math.max(0, k * PAS - 1.5); if (w < v2) v2 = w;
        nq++;
      }
      for (k = 0; k < nq; k++) { j = k + 1 < nq ? k : k - 1; if (j < 0) { QTX[0] = V.fx; QTZ[0] = V.fz; break; } dx = QX[j + 1] - QX[j]; dz = QZ[j + 1] - QZ[j]; h = Math.sqrt(dx * dx + dz * dz) || 1; QTX[k] = dx / h; QTZ[k] = dz / h; }
      V.vc = Math.sqrt(v2); sansFin = nq <= n;
    }
    var rG = 0, rB = 0, rC = 0, rK = 0;
    /* où est ce corps dans mon couloir ? rG : m entre pare-chocs ; rB : son milieu, à droite de ma ligne ; rC : cosinus des caps.  faux : hors du couloir */
    function dansCouloir(V, W, e0, e1, marge) {
      var n2 = W.long > 6 ? 5 : W.long > 2.5 ? 3 : 2, rw = W.large / 2, q, f, px, pz, k, m, kk, d, a, b, s, ok = false, av = V.long / 2;
      rG = 1e9;
      for (q = 0; q < n2; q++) {
        f = (q / (n2 - 1) * 2 - 1) * (W.long / 2 - rw); px = W.x + W.fx * f; pz = W.z + W.fz * f; m = 1e9; kk = 0;
        for (k = 0; k < nq; k++) { a = px - QX[k]; b = pz - QZ[k]; d = a * a + b * b; if (d < m) { m = d; kk = k; } }
        if (m > 49) continue;
        a = (px - QX[kk]) * QTX[kk] + (pz - QZ[kk]) * QTZ[kk]; b = (pz - QZ[kk]) * QTX[kk] - (px - QX[kk]) * QTZ[kk]; s = kk * PAS + a;
        if (kk === nq - 1 && a > PAS) continue;
        if (Math.abs(W.y - QY[kk]) > 2.4 || s < av * 0.6) continue;                       // déjà à côté de lui, ou derrière
        if (Math.abs(b - (s < av + 7 ? e0 : e1)) > V.large / 2 + rw + marge) continue;
        if (s - rw - av < rG) { rG = s - rw - av; rB = b; rC = W.fx * QTX[kk] + W.fz * QTZ[kk]; rK = kk; ok = true; }
      }
      return ok;
    }
    function placeADroite(V, k1) { var k, m = 9, g = V.grimpe > 0 ? 1 : 0; for (k = 0; k <= k1 && k < nq; k++) if (QD[k] + g * QS[k] < m) m = QD[k] + g * QS[k]; return Math.max(0, m - V.large / 2 - 0.07); }
    function placeAGauche(V, k1) { var k, m = 9; for (k = 0; k <= k1 && k < nq; k++) if (QG[k] < m) m = QG[k]; return Math.max(0, m - V.large / 2 - 0.15); }

    function voir(V) {
      var D = borne(16 + V.v * 3 + V.v * V.v / 3.4, 26, 124), k, W, m1 = 1e9, L = null, vl = 0, F = null, fG = 1e9, fB = 0, fK = 0, Lk = 0, dx, dz, e, x, y, repos = V.velo ? Math.max(0, V.vRep) : 0, libre, devantLui = V.lead;
      if (!V.P) { while (finDe(V) - V.S < 150) if (!prolongeChemin(V)) break; }
      balaye(V, D);
      if (V.velo) { V.vRep = V.vRep || 0; repos = Math.max(0, placeADroite(V, 4) - 0.32); V.vRep = repos; if (V.laisse < 0 && bonEndroit(V)) V.laisse = 20; else if (!V.laisse && devantLui && devantLui.laisse > 1 && V.gap < 6) V.laisse = devantLui.laisse; if (V.colle > 8 || V.laisse > 0) repos = Math.max(0, placeADroite(V, 5) - 0.12); }      // on patiente derrière lui : il serre à droite et lève le pied
      V.ev = V.dep ? V.ev : repos + V.decale;
      if (V.colle > 5 && !V.velo && !V.dep) V.ev = Math.min(0.45, placeADroite(V, 6) * 0.6);        // le joueur est pressé : on serre un peu
      if (V.range) V.ev = placeADroite(V, 8);
      for (k = 0; k < nc; k++) {
        W = corps[k]; if (W === V) continue;
        dx = W.x - V.x; dz = W.z - V.z; if (dx * dx + dz * dz > (D + 9) * (D + 9)) continue;
        if (dx * V.fx + dz * V.fz < -8) continue;
        if (!dansCouloir(V, W, V.e, V.ev, W.velo ? (V.velo ? 0.3 : W.laisse > 0 ? 0.38 : 0.85) : W.fx * V.fx + W.fz * V.fz < -0.2 ? 0.6 : 0.22)) continue;
        if (rC < -0.35) { if (rG < fG) { fG = rG; F = W; fB = rB; fK = rK; } continue; }
        x = Math.max(0, W.v * rC);
        y = rG + x * 1.2;                                          // plus gênant : le plus proche, et le plus lent
        if (y < m1) { m1 = y; L = W; V.gap = rG; vl = x; Lk = rK; }
      }
      if (!L) V.gap = 1e9;
      V.lead = L; V.vl = vl;
      /* ---- un véhicule en face, qui mord sur mon passage : on serre à droite, on ralentit, au pire on s’arrête */
      V.face = F;
      V.pr = placeADroite(V, 3);
      if (F && !V.dep) {
        x = placeADroite(V, fK + 2); y = fB - (F.pr !== undefined && !F.velo ? Math.max(0, F.pr - F.e) : 0);        // lui aussi va se pousser
        e = Math.max(1, Math.min(nq - 2, fK)); e = Math.abs(QTX[e + 1] * QTZ[e - 1] - QTZ[e + 1] * QTX[e - 1]) / (2 * PAS); e = Math.min(0.5, e * (V.long * V.long + F.long * F.long) / 9);      // dans un virage, les carrosseries prennent plus de place
        e += y + (V.large + F.large) / 2 + (F.velo ? 0.6 : 0.45);     // où il faudrait être pour se croiser à l’aise
        V.ev = Math.max(V.ev, Math.min(x, e)); e = e - x;             // ce qui manque
        if (F.joueur && e > 0.15) V.cedeJ = T;                        // il l’a vu : on ne passera pas de front, ou au pas
        if (e > (F.joueur || F.velo ? 0.3 : 0.38)) {                 // pas la place : le premier arrêté laisse passer, et si c’est le joueur, il a raison
          y = F.joueur ? 4 : F.velo ? 1.2 : 0.6;                    // au joueur, de quoi braquer pour revenir dans sa voie
          e = fG * (V.v + 0.5) / (V.v + Math.max(0, F.v) + 0.5) - y;
          if (e < V.gap) { V.gap = Math.max(0.05, e); V.vl = 0; V.lead = F; L = F; }
        } else if (e > 0 && fG < V.v * 2.5 + 8) V.vc = Math.min(V.vc, e > 0.15 ? 3 : 5.5); else if (e > -0.3 && fG < V.v * 2.5 + 8) V.vc = Math.min(V.vc, F.large > 2.2 ? 5 : 9);
        if (F.joueur && F.v < 1 && F.v > -0.5 && fG < 16) { e = jusquA(V, F, fG + 9) - 1; if (e < V.gap) { V.gap = Math.max(0.05, e); V.vl = 0; V.lead = F; L = F; } }       // il s’est arrêté de travers : on ne vient pas s’accrocher à son aile
        if (F.pa && !F.velo && fG < 34) {                    // on vérifie en les faisant avancer d’avance : si ça ne passe pas, l’un attend, l’autre passe au pas
          x = rencontre(V, F);
          if (x < 9) { V.ev = placeADroite(V, fK + 2); x = rencontre(V, F); if (x > 8) V.vc = Math.min(V.vc, 5); }       // chacun bien à droite
          if (x < 9) {
            if (V.P && !F.P ? false : F.P && !V.P || F.dep || V.v < 0.3 && F.v > 0.5 || (F.long > V.long + 0.6 || Math.abs(F.long - V.long) <= 0.6 && V.id > F.id) && !(F.v < 0.3 && V.v > 0.5)) { e = Math.max(0.05, V.v * (x - 0.3) - 0.3); if (e < V.gap) { V.gap = e; V.vl = 0; V.lead = F; L = F; } if (x < 1.3 && V.v > 2) { V.urg = Math.max(V.urg, 5.5); V.urgT = 0.15; } } else V.vc = Math.min(V.vc, 2.5);
          }
        }
      }
      /* ---- dépasser : un cycliste, ou quelqu’un d’arrêté pour de bon ; jamais une voiture qui roule */
      if (!V.dep && !V.velo && V.e < -0.35) for (k = NA; k < tous.length; k++) {               // un cycliste encore à côté : on ne se rabat pas sur lui
        W = tous[k]; if (!W.actif) continue; dx = W.x - V.x; dz = W.z - V.z; x = dx * V.fx + dz * V.fz; y = dz * V.fx - dx * V.fz;
        if (Math.abs(x) < V.long / 2 + 2.4 && y > 0 && y < 2.6 && Math.abs(W.y - V.y) < 2) { V.dep = W; V.depT = 0; V.ev = V.e; break; }
      }
      V.pres = 0; V.pas = 1e9;
      if (V.dep && V.dep.velo && !V.velo && devantLui && devantLui.joueur && V.v < 0.3 && (V.bloque > 4 || V.loin > 0) && dansCouloir(V, devantLui, V.e, V.ev, 0.5)) {      // à côté d’un cycliste arrêté comme lui derrière le joueur : c’est le joueur qu’il double
        V.dep = null; V.gap = rG; V.vl = 0; V.lead = devantLui; commenceDepassement(V, devantLui, rK, D); if (!V.dep) V.ev = V.e;
      } else if (V.dep) finitDepassement(V, D); else if (L && !(V.velo && L.velo) && V.gap < 30) commenceDepassement(V, L, Lk, D);
      if (V.dep) { L = null; libre = 1e9; for (k = 0; k < nc; k++) { W = corps[k]; if (W === V || W === V.dep) continue; if (dansCouloir(V, W, V.e, V.ev, W.velo ? 0.2 : 0.5) && rC > -0.35 && rG < libre) { libre = rG; L = W; vl = Math.max(0, W.v * rC); } } V.gap = libre; V.lead = L; V.vl = vl; }
      if (serre(V) && V.touche && !V.dep) { dx = V.touche.x - V.x; dz = V.touche.z - V.z; V.ev = dz * V.fx - dx * V.fz > 0.2 ? Math.min(V.e, -Math.min(0.5, placeAGauche(V, 3))) : Math.max(V.e, placeADroite(V, 3)); }      // portière contre portière : on s’écarte
      if (V.velo && V.lead && V.gap < 0.6 && V.e > 0.3) V.ev = Math.max(V.ev, V.e);       // un cycliste à hauteur d’une aile ne se rabat pas sur elle
      carrefour(V, D); etroit(V, D); laisseTourner(V, D);
      if ((W = V.poli)) { if (T > V.poliT || !W.actif || (W.x - V.x) * V.fx + (W.z - V.z) * V.fz < 0) V.poli = null; else if (V.recule <= 0) V.arret = Math.min(V.arret, V.S); }      // il a reculé pour celui-là : il le laisse passer
      if (V.poliJ > T && V.recule <= 0) {                                                       // il a reculé pour le joueur : il ne lui revient pas sous le nez, il attend qu’il soit passé, ou qu’il ait renoncé (il recule, ou ne bouge plus)
        x = (J.x - V.x) * V.fx + (J.z - V.z) * V.fz;
        if (!J.la || x < 0 || x > 36 || J.v < -0.5) V.poliJ = 0; else { V.arret = Math.min(V.arret, V.S); if (J.v > 0.7) V.poliJ = Math.max(V.poliJ, T + 5); }
      }
      if (V.clign > 0 && !V.velo) for (k = NA; k < tous.length; k++) {                          // il tourne à droite : le cycliste qui remonte à côté de lui passe d’abord
        W = tous[k]; if (!W.actif || W.v < 1) continue; dx = W.x - V.x; dz = W.z - V.z; x = dx * V.fx + dz * V.fz; y = dz * V.fx - dx * V.fz;
        if (x > -V.long / 2 - 5 && x < V.long / 2 + 3 && y > 0.6 && y < 3.4 && W.fx * V.fx + W.fz * V.fz > 0.7) { V.arret = Math.min(V.arret, V.S + 0.2); V.motif = 'velo'; }
      }
      x = V.touche; if (V.velo && x && !x.velo && !x.joueur && x.touche === V && V.v < 0.5 && V.bloque < 12 && contre(x, V)) V.arret = Math.min(V.arret, V.S);      // une voiture a tourné contre lui : il la laisse finir
      if (sansFin && !V.P) V.arret = Math.min(V.arret, finDe(V) - 1);
      if (V.P && V.S > finDe(V) - 6) V.range = true;
    }
    /* ces deux-là se toucheront-ils en se croisant ?  On les fait avancer d’avance, chacun sur sa ligne ; rend le temps qui reste, ou 9 */
    var FA1 = { x: 0, y: 0, z: 0, fx: 0, fz: -1, long: 4, large: 1.7 }, FB1 = { x: 0, y: 0, z: 0, fx: 0, fz: -1, long: 4, large: 1.7 };
    function fantome(V, t, F1, va) {
      var v = va || V.v, s = V.S + v * t, h = V.emp / 2, m = Math.min(1.1, Math.abs(v) * 0.22) * t, e = V.e + borne(V.ev - V.e, -m, m), dx, dz, l;
      sur(V, s + h, o1); sur(V, s - h, o2); dx = o1.x - o1.tz * e - o2.x + o2.tz * e; dz = o1.z + o1.tx * e - o2.z - o2.tx * e; l = Math.sqrt(dx * dx + dz * dz) || 1;
      F1.fx = dx / l; F1.fz = dz / l; F1.x = (o1.x + o2.x - (o1.tz + o2.tz) * e) / 2; F1.z = (o1.z + o2.z + (o1.tx + o2.tx) * e) / 2; F1.y = o1.y; F1.long = V.long; F1.large = V.large;
    }
    function rencontre(V, W) { for (var t = 0.25; t < 2.6; t += 0.25) { fantome(V, t, FA1); fantome(W, t, FB1); if (recouvre(FA1, FB1, 0.12) > 0) return t; } return 9; }
    function jusquA(V, W, loin) { for (var t = 0.25; t * 2 < loin; t += 0.25) { fantome(V, t, FA1, 2); if (recouvre(FA1, W, 0.12) > 0) return t * 2; } return 1e9; }      // en allant au pas, à combien de mètres accrocherait-il celui-là, qui ne bouge pas ?
    function attendAuFeu(W) { return W.M !== undefined && W.arret < 1e8 && W.arret - W.S < 30; }
    function commenceDepassement(V, L, k0, D) {
      var clair, e, long, T1, k, W, lent = Math.max(L.v, 1), but = Math.min(V.vc, V.base), sinue = 0, a, loin = V.gap, place = placeAGauche(V, k0 + 8), presse, laisse = L.joueur && nb(gare, J.arret) > 25, velo = L.velo && !(L.laisse > 0), chez = false;      // une voiture laissée là se contourne même près d’un carrefour ; un cycliste qui s’est rangé, comme une voiture arrêtée
      if (L.velo ? L.v > but * 0.72 : (L.v > 0.3 || L.bloque === undefined && !L.joueur)) return;
      if (!L.velo) { if (L.joueur ? J.arret < 4 || (J.noeud >= 0 && J.dist < 14 && !laisse) : !(L.warnings || L.range) || attendAuFeu(L)) return; }
      if (V.M && V.arret < 1e8 && V.arret - V.S < 45) return;
      clair = velo ? (V.pa[V.ip].ville || V.pa[V.ip].lim < 14 ? 1.05 : 1.55) : L.velo ? 0.55 : 0.65;
      a = Math.abs(L.fx * QTZ[k0] - L.fz * QTX[k0]);                // où il faut passer : de biais, une voiture prend plus de place
      e = (L.z - QZ[k0]) * QTX[k0] - (L.x - QX[k0]) * QTZ[k0] - (L.large * Math.sqrt(Math.max(0, 1 - a * a)) + L.long * a + V.large) / 2 - clair;
      if (L.velo && !velo && !(chez = V.pa[V.ip].deux ? V.large / 2 - e < (QG[k0] - QD[k0]) / 2 + 0.2 : -e < place)) e -= 0.25;      // rangé au bord, il laisse presque toujours de quoi passer sans quitter sa voie : rien à guetter en face
      if (e > (V.velo ? Math.max(0, V.ev) : 0) - 0.15) return;      // un cycliste roule au bord : c’est de là qu’il s’écarte
      if (-e > place) { if (velo || -e - 0.35 > place) return; e = -place; clair = 0.3; }                 // un autobus, dans une rue juste : au ras, et au pas
      if (!velo && V.e > e + clair - 0.1) { a = (V.e - e - clair + 0.1) / 0.4 + 0.6; if (V.loin) V.loin = Math.max(V.loin, a - 1.6); if (V.v < 2 && a > V.gap) { V.pres = a - V.gap; return; } }      // le nez dans son coffre, on accrocherait son coin : on recule d’abord
      if (L.velo) for (sinue = 0; sinue < 2; sinue++) for (k = NA; k < tous.length; k++) {       // un groupe se double d’un seul coup
        W = tous[k]; if (!W.actif || W === L) continue; a = (W.x - V.x) * V.fx + (W.z - V.z) * V.fz - V.long / 2; if (a > loin && a < loin + 13 && Math.abs((W.z - V.z) * V.fx - (W.x - V.x) * V.fz) < 6 && W.fx * V.fx + W.fz * V.fz > 0.5) loin = a;
      }
      sinue = 0; presse = velo ? 0 : L.velo ? borne(V.bloque / 6, 0, 1) : borne(V.bloque / 20 - 0.5, 0, 1); long = loin + L.long + V.long * 1.5 + 5 - 3 * presse;      // à force d’attendre, on se contente d’un trou plus court
      if (velo) { a = Math.max(1.8, but * 0.9 - lent); long += 5; T1 = long / a + Math.pow(Math.max(0, a + lent - V.v), 2) / (2 * a * V.acc * ELAN); if (T1 > 9) return; long += V.v * 0.5 + lent * T1 + 8; if (long > 118) return; }      // le temps de prendre son élan compris
      else T1 = long / Math.min(6, Math.max(V.v * 0.9, Math.sqrt(long * 0.8))) + (V.v < 2 ? 1.5 - 0.7 * presse : 0);      // devant quelqu’un d’arrêté, on part souvent de zéro : c’est plus long
      for (k = 1; k < nq && k * PAS < long; k++) sinue += Math.abs(QTX[k] * QTZ[k - 1] - QTZ[k] * QTX[k - 1]);
      if (!chez && (sinue > 0.55 + (V.velo ? 1.4 : 0.7) * presse || nq * PAS < Math.min(D, long) - 4)) return;      // on ne voit pas assez loin (à force d’attendre dans un virage, on y va au pas)
      if (distanceCarrefour(V) < long * 0.9 && !laisse && !chez) return;
      for (k = 0; k < nc; k++) {                                    // personne en face, ni devant lui
        W = corps[k]; if (W === V || W === L) continue;
        var px = W.x - V.x, pz = W.z - V.z; if (px * px + pz * pz > 200 * 200 || px * V.fx + pz * V.fz < 0) continue;
        if (!chez && !W.velo && (W.fx * V.fx + W.fz * V.fz) < 0.2 && px * px + pz * pz < Math.pow(velo ? long + Math.max(16, W.v + 1) * T1 : long + 8 - 6 * presse + borne(W.v + 0.6 * T1, 6, 16) * T1, 2) && Math.abs(px * V.fz - pz * V.fx) < 80) return;
        if (dansCouloir(V, W, e, e, 0.3) && rG < (chez && rC > 0 ? 3 : long)) return;
      }
      V.dep = L; V.ev = e; V.depT = V.bloque = 0; V.depE = velo ? 1e9 : e + clair - 0.1;
    }
    function finitDepassement(V, D) {
      var L = V.dep, dx = L.x - V.x, dz = L.z - V.z, a = dx * V.fx + dz * V.fz, b = dz * V.fx - dx * V.fz, k, W, face = 1e9;
      V.depT += 0.1;
      if ((L.actif === false) || a < -(L.long / 2 + V.long / 2 + 2.5) || Math.abs(b) > 9 || V.depT > 16) { V.dep = null; V.ev = 0; return; }
      if (V.depE < 1e8) {
        if (L.joueur && L.v > 1 && a > -1) { if (a > (V.long + L.long) / 2 - 0.5) { renonce(V, L, a); return; } V.pas = Math.max(0.6, L.v - 1.5); }      // il repart : on le laisse passer
        else {                                                     // au pas tant que son coin n’est pas passé, puis sans foncer
          k = Math.abs(L.fx * V.fx + L.fz * V.fz); k = a - V.long / 2 - (L.long * k + L.large * Math.sqrt(Math.max(0, 1 - k * k))) / 2; b = V.e - V.depE; V.pas = V.ev - V.depE > -0.4 ? 2 : 6;
          if (b > 0 && k > -1) { if (k < b / 0.6 - 0.1) { renonce(V, L, a); return; } V.pas = k - 0.3 > b / 0.4 ? 2.7 : 1.2; }
        }
      }
      if (V.velo) return;
      for (k = 0; k < nc; k++) { W = corps[k]; if (W === V || W === L) continue; if (dansCouloir(V, W, V.ev, V.ev, 0.15) && rC < -0.2 && rG < face) face = rG; }
      if (face < 1e8 && face < (V.v + 13) * 2.2 + 6) {              // quelqu’un arrive : on renonce si l’on n’est pas déjà à sa hauteur
        if (a > V.long / 2 + L.long / 2 - 0.5) renonce(V, L, a); else V.vc = Math.max(V.vc, L.v + 3);
      }
    }
    function renonce(V, L, a) { V.dep = null; V.ev = 0; V.gap = Math.max(0.1, a - V.long / 2 - L.long / 2); V.lead = L; V.vl = L.v; V.urg = Math.max(V.urg, 3); }
    function distanceCarrefour(V) { var i2; for (i2 = V.ip; i2 < V.np - 1; i2++) if (V.pm[i2] && V.pm[i2].J) return V.pc[i2 + 1] - V.S; return 1e9; }

    /* ---------- carrefours ---------- */
    function couleur(m, axe) {                                     // cycle : 14 s de vert et 3 d’orange pour la grande route, 9 et 3 pour l’autre, 1,5 s de rouge partout entre les deux
      var t = (T + m.decale) % 32;
      if (axe === 2) return 'vert';
      if (m.seul) return t < 21 ? 'vert' : t < 24 ? 'orange' : 'rouge';
      if (axe === 0) return t < 14 ? 'vert' : t < 17 ? 'orange' : 'rouge';
      return t < 18.5 || t >= 30.5 ? 'rouge' : t < 27.5 ? 'vert' : 'orange';
    }
    function couleurPour(m, code) { for (var i2 = 0; i2 < m.arrivees.length; i2++) if (m.arrivees[i2].code === code) return couleur(m, m.arrivees[i2].axe); return 'vert'; }
    /* un véhicule peut tenir jusqu’à quatre carrefours à la fois (dans un giratoire, ils se touchent) */
    function lache(V, q) {
      var J2 = V.en[q].J, i2, M = V.en[q]; V.en[q] = null;
      for (i2 = 0; i2 < J2.nocc; i2++) if (J2.occ[i2] === V && J2.occM[i2] === M) { J2.nocc--; J2.occ[i2] = J2.occ[J2.nocc]; J2.occM[i2] = J2.occM[J2.nocc]; J2.occ[J2.nocc] = null; return; }
    }
    function relache(V) { for (var q = 0; q < 4; q++) if (V.en[q]) lache(V, q); }
    function tient(V, J2) { var e = V.en; return !!e && ((e[0] && e[0].J === J2) || (e[1] && e[1].J === J2) || (e[2] && e[2].J === J2) || (e[3] && e[3].J === J2)); }
    /* le joueur, ou un véhicule de mission, va-t-il passer par là d’ici tc secondes ? */
    var jCode = -1;
    function joueurApres(x) {                                       // la rue qu’il prendra après celle-là : son parcours, sinon tout droit
      var j; if (pJoueur) { j = pJoueur.codes.indexOf(x); if (j >= 0 && j + 1 < pJoueur.codes.length) return pJoueur.codes[j + 1]; }
      return G.prolonge(x);
    }
    function joueurVers(n) {                                        // distance du joueur à ce nœud, par les trois rues qui viennent ; −1 : il n’y va pas
      for (var d = J.dist, k = 0, x = J.code; k < 3 && x >= 0; k++) { if (r.fin(x) === n) { jCode = x; return d; } x = joueurApres(x); if (x < 0) return -1; d += G.T[x >> 1].long; }
      return -1;
    }
    function gens(V, M, J2, tc) {
      var k, W, q, px, pz, d, m, p = M.pts, t, tr;
      for (k = 0; k < nc; k++) {
        W = corps[k]; if (W.tour !== undefined && !W.P) continue;    // ceux de la circulation se gèrent par réservation
        if (W === V) continue;
        d = Math.sqrt((W.x - J2.x) * (W.x - J2.x) + (W.z - J2.z) * (W.z - J2.z));
        if (d > 70 || Math.abs(W.y - V.y) > 5) continue;
        if (W.joueur) {
          q = joueurVers(J2.n);                                     // il y sera dans combien de mètres ?
          if (J.v > 1.2 && q >= 0 && q / J.v < tc + 1.6 && jCode !== M.c) {
            tr = rangDe(J2, jCode);
            if (tr >= M.rang || J.v * J.v > 2 * 3.2 * Math.max(0.5, q - 1.5)) return W;       // il a la priorité, ou il ne s’arrêtera pas
          }
        }
        m = (W.x - V.x) * V.fx + (W.z - V.z) * V.fz; if (m < 0 && (W.fx * V.fx + W.fz * V.fz > 0.7 || W.joueur && J.code === M.c)) continue;       // il me suit : ce n’est pas lui que l’on attend
        if (W.v < 0.8) { if (d < J2.rayon + 2) for (q = 0; q < p.length; q += 4) if (V.attend < 8 && (p[q] - W.x) * (p[q] - W.x) + (p[q + 1] - W.z) * (p[q + 1] - W.z) < 5) return W; continue; }      // arrêté en plein passage : on lui laisse le temps de partir
        if (W.x === V.x) continue;
        for (t = 0; t < tc + 0.8; t += 0.4) {
          px = W.x + W.fx * W.v * t; pz = W.z + W.fz * W.v * t;
          for (q = 0; q < p.length; q += 4) if ((p[q] - px) * (p[q] - px) + (p[q + 1] - pz) * (p[q + 1] - pz) < 4.4) return W;
        }
      }
      return null;
    }
    /* une noce passe d’un bloc : le joueur arrive à ce carrefour, ou l’a franchi, et ses invités pas encore. On ne se glisse pas entre eux */
    function noce(J2, M) {
      var q = J.queue && pJoueur && J.arret < 8 ? qJoueur(pJoueur) : -1, k, d, i2, W; if (q < 0) return false;
      for (k = 1; k < pJoueur.codes.length; k++) {
        d = q - pJoueur.bornes[k]; if (-d > J.v * 5) return false;
        if (d > J.queue + 6 || r.fin(pJoueur.codes[k - 1]) !== J2.n) continue;
        if (d < 0 && J2.feu && couleurPour(J2.feu, pJoueur.codes[k - 1]) !== 'vert') return false;      // il s’arrêtera au rouge
        for (i2 = 0; i2 < J2.mvts.length; i2++) { W = J2.mvts[i2]; if (W.c === pJoueur.codes[k - 1] && W.d === pJoueur.codes[k]) return !!(W.bit & M.conf); }
        return true;
      }
      return false;
    }
    function ligne(M) { return M.ligne; }
    function rangDe(J2, code) { var i2, m = 0; for (i2 = 0; i2 < J2.mvts.length; i2++) if (J2.mvts[i2].c === code) m = Math.max(m, J2.mvts[i2].rang); return m; }
    function delai(V, D) { var v = V.v, a = V.acc * 0.85, h = Math.max(4.5, Math.min(V.vc, 9)), d1; if (D <= 0) return 0; d1 = v < h ? (h * h - v * v) / (2 * a) : 0; return d1 >= D ? (Math.sqrt(v * v + 2 * a * D) - v) / a : (v < h ? (h - v) / a : 0) + (D - d1) / h; }
    var pourquoi = null, auRouge = 0, motif = '', bouchon = null;
    /* V.feu : il attend un feu, ou quelqu’un qui attend un feu, et ainsi de suite (0 : non). Ce n’est pas un bouchon. La chaîne est bornée : s’ils s’attendent en rond, elle casse */
    function enchaine(W, V) { return W && W.feu && W.feu < 16 && !(V && V.face === W && W.face === V) ? W.feu + 1 : 0; }      // nez à nez, ce n’est pas une file
    function attendV(W, V) {                                       // il est arrêté derrière V, ou dans la file de V : là où deux rues se rejoignent en Y, l’attendre, ce serait s’attendre l’un l’autre
      for (var k = 0; W && W.v < 0.3 && k < 6; k++) { W = W.lead; if (W === V) return true; }
      return false;
    }
    function peutPasser(V, M, dist, tc) {
      var J2 = M.J, k, W, dw, tw, f, L, rond = J2.genre === 2, t1, t2, l = dist + ligne(M);
      pourquoi = bouchon = null; auRouge = 0; motif = '';
      if (J2.feu) { f = couleurPour(J2.feu, M.c); if (f === 'rouge' || (f === 'orange' && V.v * V.v < 2 * 2.6 * Math.max(0.5, dist))) { auRouge = 1; motif = 'feu'; return false; } }
      for (k = 0; k < J2.nocc; k++) if (J2.occ[k] !== V && (J2.occM[k].bit & M.conf) && !attendV(J2.occ[k], V)) { pourquoi = J2.occ[k]; motif = 'occupe'; return false; }
      if (arcs[M.d].anneau && !arcs[M.c].anneau) { L = G.anneaux[arcs[M.d].id]; if (L && L.nb >= L.max) { motif = 'plein'; return false; } }
      for (k = 0; k < tous.length; k++) {
        W = tous[k]; if (!W.actif || W === V || W.M !== null && W.M.J !== J2 || !W.M || tient(W, J2) || W.P) continue;
        if (!(W.M.bit & M.conf)) continue;
        if (J2.feu && couleurPour(J2.feu, W.M.c) === 'rouge') continue;
        dw = W.mArret - W.S; if (W.M.rang < M.rang) continue;
        if (W.lead && W.gap < dw - 1 && W.lead.v < 0.5 || W.motif === 'cede' && W.pq === V || W.v < 0.5 && !etroitLibre(W, W.M, dw + ligne(W.M))) continue;     // il est lui-même bloqué derrière quelqu’un, il lui fait signe de passer, ou il attend qu’on sorte d’un passage étroit
        if (W.v < 0.3 && W.motif && V.attend > 2 && W.attend > 1) continue;          // il a la priorité, mais il ne peut pas en profiter
        tw = Math.max(0, dw + ligne(W.M) + W.M.deb - 1) / Math.max(2.5, W.v + 0.5);
        t1 = delai(V, l + M.deb); t2 = M.d === W.M.d ? t1 + 1.5 : delai(V, l + M.fin + V.long);          // j’y suis ; j’en suis sorti (ou lancé devant lui, si nous allons au même endroit)
        if (W.M.rang === M.rang) { if (W.attend > V.attend + 0.4 || (Math.abs(W.attend - V.attend) <= 0.4 && W.id < V.id) || tw < t1 - 1) { if (W.v < 0.4 && V.attend > 6 && V.id < W.id) continue; if (tw < t2 + 0.6) { pourquoi = W; return false; } } continue; }
        if (V.attend > (rond ? 6 : 10) && dw > 1.6 + W.v * W.v / 4) continue;          // il attend depuis longtemps : les autres le laissent entrer
        if (tw < t2 + (V.attend > 6 ? 0 : 0.8)) { pourquoi = W; return false; }
      }
      W = gens(V, M, J2, tc); if (W) { pourquoi = W; motif = 'gens'; return false; }
      if (noce(J2, M)) { pourquoi = J; motif = 'gens'; return false; }
      if (!etroitLibre(V, M, l)) { L = arcs[M.d].etr; motif = 'etroit'; auRouge = tourDe(L[0], M.d); if (T - L[0].g.vu[L[0].dir] > 0.6) L[0].g.depuis[L[0].dir] = T; L[0].g.vu[L[0].dir] = T; return false; }      // la rue d’après est trop étroite et occupée : on n’attend pas au milieu
      return true;
    }
    /* la rue d’après commence-t-elle par un passage étroit, et peut-il y entrer ? */
    function etroitLibre(V, M, l) { var L = arcs[M.d].etr; return !L || V.velo || L[0].a >= (M.K ? M.K.eb : 0) + V.long + 16 || passageLibre(V, L[0], M.d, l); }
    function sortieLibre(V, M) {
      var k, W, dx, dz, A = arcs[M.d], m = V.long + 3, sx, sz, q, j;
      bouchon = null;
      G.pose(A, Math.min(A.long - 0.5, (M.K ? M.K.eb : 0) + m * 0.7), o1); sx = o1.x; sz = o1.z;
      for (k = 0; k < nc; k++) { W = corps[k]; if (W === V || W.v > 1.2 || Math.abs(W.y - o1.y) > 4) continue; dx = W.x - sx; dz = W.z - sz; if (dx * dx + dz * dz < (m * 0.55 + W.long / 2) * (m * 0.55 + W.long / 2) && W.fx * o1.tx + W.fz * o1.tz > 0.3 && Math.abs(dz * o1.tx - dx * o1.tz) < 1.8) { bouchon = W; return false; } }
      if (A.long < 45 && !A.anneau) {                              // rue courte : y a-t-il encore de la place dans la file ?
        for (k = 0, m = V.long + 1.5; k < tous.length; k++) {
          W = tous[k]; if (W === V || !W.actif || !W.np || W.P) continue;
          for (q = W.pa[W.ip] === A ? 1 : 0, j = 0; j < 4; j++) if (W.en[j]) { if (W.en[j].c === M.d) q = -9; else if (W.en[j].d === M.d) q++; }      // il y est, ou il y vient ; mais pas s’il a déjà le carrefour d’après : il n’y restera pas
          if (q > 0) { m += W.long + 2; bouchon = W; }
        }
        if (m > V.long + 1.6 && m > A.long - finSortie(M) - 2) return false;
        bouchon = null;
      }
      return true;
    }
    function finSortie(M) { return Math.max(0, M.K ? M.sortie - M.K.long + M.K.ea + M.K.eb : M.sortie); }      // où, sur la rue d’après, l’arrière a quitté le carrefour
    function carrefour(V, D) {
      var i2, M = null, N, n1, dist = 1e9, s, tc, ok, j, A, L, chaine = 0;
      V.arret = 1e9; V.clign = 0; V.feu = 0; V.motif = '';
      if (V.P) { V.M = null; return; }
      for (j = 0; j < 4; j++) if (V.en[j] && V.S - V.long / 2 > V.ea[j]) lache(V, j);
      for (i2 = V.ip > 0 && V.pa[V.ip].code === -1 ? V.ip - 1 : V.ip; i2 < V.np - 1; i2++) {        // sur la liaison, le carrefour est encore devant
        if (!V.pm[i2]) continue;
        s = V.pc[i2 + 1] + (V.pm[i2].K ? V.pm[i2].K.ea : 0);          // bout de la rue, là où commence le carrefour
        if (s - V.S > D + 12) break;
        if (V.pm[i2].clign && s - V.S < Math.max(28, V.v * 3.4)) V.clign = V.clign || V.pm[i2].clign;
        if (!V.pm[i2].J) continue;
        s -= ligne(V.pm[i2]) + V.long / 2; j = V.en.indexOf(V.pm[i2]);
        if (j >= 0) {                                               // déjà réservé ; mais si le feu a changé, ou qu’une noce passe, et qu’il peut encore s’arrêter, il s’arrête
          M = V.pm[i2]; tc = V.S + 0.5 + V.v * V.v / 5.2; ok = s > tc && plusVert(V, i2, j, s) || s + ligne(M) + M.deb - 1.2 > tc && noce(M.J, M); M = null; if (!ok) continue;
          for (lache(V, j), j = 0; j < 4; j++) if (V.en[j] && V.pm.indexOf(V.en[j], i2) > i2) lache(V, j);      // et il rend aussi les carrefours d’après : un feu y est peut-être vert pour d’autres
        }
        if (s < V.S - 1.2) {                                        // la ligne est passée : on s’arrête encore avant le croisement, ou bien l’on y est et l’on finit
          if (s + ligne(V.pm[i2]) + V.pm[i2].deb - 1.2 < V.S) { if (s + ligne(V.pm[i2]) + V.pm[i2].fin + V.long > V.S && V.pm[i2].J.nocc < 12) engager(V, V.pm[i2], s); continue; }
          s = V.S;
        }
        M = V.pm[i2]; dist = s - V.S; V.mArret = s; break;
      }
      if (V.M !== M) { V.M = M; V.attend = V.vain = 0; }
      if (!M) return;
      tc = Math.max(1.2, dist / Math.max(3, (V.v + 5) / 2)) + (M.sortie + V.long + 2) / 5.5;
      ok = dist < V.v * V.v / 3.2 + V.v * 1.1 + 5;                   // il est temps de se décider
      if (M.J.genre === 4 && M.rang === 0 && V.attend < 0.7) { V.arret = V.mArret; if (dist < 2.2 && V.v < 0.4) V.attend += 0.1; return; }        // stop : on marque l’arrêt
      if (ok && dist > V.v * V.v / 5 - 0.25 && (V.v > 0.5 || V.attend < 5) && M.rang > 1 && !arcs[M.c].anneau && !tient(V, M.J)) for (j = 0; j < tous.length; j++) {      // quelqu’un attend depuis longtemps : on lui laisse sa chance
        N = tous[j]; if (!N.M || N.M.J !== M.J || !(M.J.feu ? N.vain > 4 : N.attend > (dist > V.v * V.v / 4 + 1.5 ? 7 : 11)) || N.attend < V.attend || N.M.rang >= M.rang || !(N.M.bit & M.conf) || N.feu) continue;
        if (dist < 3 && V.v < 0.6) V.attend += 0.1;
        V.arret = V.mArret; V.motif = 'cede'; V.pq = N; return;
      }
      if (!ok && dist > 45) return;
      if (dist < 3 && V.v < 0.6) V.attend += 0.1;
      if ((V.lead && V.gap < dist - 0.6 && !tient(V.lead, M.J)) || (V.dep && V.dep.velo && !tient(V.dep, M.J) && (V.dep.x - V.x) * V.fx + (V.dep.z - V.z) * V.fz > 0)) { V.arret = V.mArret; V.motif = 'file'; V.feu = enchaine(V.lead, V); return; }       // quelqu’un attend devant : chacun son tour
      if (!peutPasser(V, M, dist, tc) || (!sortieLibre(V, M) && V.attend < 16)) {
        /* tout le monde attend tout le monde : au bout d’un moment, le premier qui se lasse passe au pas */
        j = motif === 'etroit' ? 7 : 16;
        if (!(V.attend > j && V.bloque > j && M.J.nocc === 0 && !(M.J.feu && couleurPour(M.J.feu, M.c) === 'rouge') && !(pourquoi && pourquoi.joueur))) {
          V.arret = V.mArret; if (dist < 25 && arcs[M.c].deux && arcs[M.c].mini < 5.4) V.ev = Math.max(V.ev, placeADroite(V, 5));      // rue étroite : on attend bien à droite, les autres sortent
          V.feu = auRouge || enchaine(pourquoi || bouchon); V.motif = motif || (pourquoi ? 'priorite' : 'sortie'); V.pq = pourquoi || bouchon;
          if (pourquoi && pourquoi.joueur && V.v < 1) V.cede = 1;
          if (dist < 3 && V.v < 0.6 && motif !== 'feu') V.vain += 0.1;      // au vert, il guette un trou
          return;
        }
      }
      if (!ok) return;
      /* rues trop courtes pour s’y arrêter : il faut aussi que le carrefour d’après soit libre */
      if (M.J.nocc >= 12) { V.arret = V.mArret; return; }
      engager(V, M, V.mArret); L = arcs[M.d].etr; if (L && !V.velo && L[0].a < (M.K ? M.K.eb : 0) + V.long + 16) prendPassage(V, L[0], V.pc[i2 + 1] + (M.K ? M.K.long - M.K.eb : 0) + L[0].b);
      if (V.cede && J.la) { V.cede = 0; if (J.v < 1 && distJ(V) < 40) { V.appel = 0.8; dis('merci', V); } }
      V.M = null;
      /* rue trop courte pour s’y arrêter : on ne s’engage que si le carrefour d’après est libre aussi, et l’on prend les deux */
      for (j = i2 + 1, n1 = V.en.indexOf(M), A = M; j < V.np - 1 && chaine < 2; j++) {
        N = V.pm[j]; if (!N) continue;
        if (!N.J || (arcs[N.c].anneau && arcs[N.d].anneau) || V.en.indexOf(N) >= 0) break;
        s = V.pc[j + 1] + (N.K ? N.K.ea : 0) - ligne(N);              // là où il faudrait s’arrêter
        if (s - (V.pc[j] - V.p0[j]) - finSortie(A) > V.long + 0.5) break;
        if (!peutPasser(V, N, dist + 8, tc + 1.5)) { lache(V, n1); if (chaine) relache(V); V.M = M; V.arret = V.mArret; V.motif = motif || 'priorite'; V.pq = pourquoi; V.feu = auRouge || enchaine(pourquoi); return; }
        if (N.J.nocc < 12) engager(V, N, s - V.long / 2);
        A = N; chaine++;
      }
    }
    /* Le feu du carrefour réservé a changé, ou celui d’un carrefour d’après pris avec lui : on s’arrête avant le premier. Mais qui s’arrêterait au milieu de celui d’avant finit de passer */
    function plusVert(V, i2, j, s) {
      var q, M;
      for (q = 0; q < 4; q++) if (V.en[q] && V.ea[q] < V.ea[j] && V.ea[q] > s - V.long / 2) return false;
      for (; i2 < V.np - 1; i2++) { M = V.pm[i2]; if (!M || !M.J) continue; if (V.en.indexOf(M) < 0) return false; if (M.J.feu && couleurPour(M.J.feu, M.c) !== 'vert') return true; }
      return false;
    }
    function engager(V, M, s) { var B = M.J, q = 0; if (tient(V, B) && V.en.indexOf(M) >= 0) return; while (q < 3 && V.en[q]) q++; if (V.en[q]) lache(V, q); B.occ[B.nocc] = V; B.occM[B.nocc] = M; B.nocc++; V.en[q] = M; V.ea[q] = s + V.long / 2 + ligne(M) + M.sortie; }
    /* ---------- passages étroits ---------- */
    /* Le joueur et les passages de son chemin : le sens où il les prend, et ce qui l’en sépare (0 : il y est, lui ou sa file, ou il s’est arrêté là où l’autre doit sortir). On regarde tout le passage, qui peut tenir plusieurs rues :
       sinon, dès qu’il s’y arrête devant une voiture, toutes les autres s’engagent derrière elle */
    function sonChemin() {
      var x = J.v < -0.5 ? J.code ^ 1 : J.code, d, k, i2, A = arcs[x], e;      // il recule : son chemin est toujours devant lui
      if (!J.la || J.off && J.arret > 8 || !A) return;           // contre un mur, il bouche encore ; garé à l’écart, non
      d = (x & 1) ? J.s.u - A.long : -J.s.u;
      for (k = pJoueur && J.queue ? pJoueur.codes.indexOf(x) : 0; k > 0 && -d < J.queue && arcs[pJoueur.codes[k - 1]]; ) { x = pJoueur.codes[--k]; d -= arcs[x].long; }
      for (k = 0; k < 14 && d < 320 && (A = arcs[x]); k++) {
        if (A.etr) for (i2 = 0; i2 < A.etr.length; i2++) { e = A.etr[i2]; if (e.g && e.g.jT !== T && d + e.b > -3 - J.queue) { e.g.jT = T; e.g.jd = Math.max(0, d + e.a - e.pres + 1 - J.long / 2 - J.tete); e.g.jdir = e.dir; } }
        d += A.long; x = joueurApres(x);
      }
    }
    function joueurDans(e, code, tc) {                            // il est dedans, ou y arrive d’en face avant que j’en sorte ?
      var g = e.g, s;
      if (!J.la) return false;
      if (g && T - g.jT < 1.5 && (g.jdir !== e.dir || g.jd <= 0 && J.v < 2.5)) return g.jd <= 0 || J.v > 1.5 && arrive(g.jd) < tc;      // au milieu d’un carrefour, on perd un instant son chemin de vue ; et s’il est en travers du passage, peu importe son sens
      if (J.off || J.code !== code || J.v >= 1) return false;
      s = (code & 1) ? arcs[code].long - J.s.u : J.s.u; return s > e.a - 5 && s < e.b + 3;      // arrêté au milieu, dans mon sens
    }
    function arrive(d) {                                          // dans combien de temps le joueur sera-t-il là ? Qui sort d’un virage au pas aura vite repris de l’allure
      var m = Math.max(J.v, nb(J.limite, 14) * 1.1, 14), t = (m - J.v) / 2, x = (m + J.v) / 2 * t;
      return x > d ? (Math.sqrt(J.v * J.v + 4 * d) - J.v) / 2 : t + (d - x) / m;
    }
    function passageLibre(V, e, code, dist) {
      var g = e.g, o = 1 - e.dir;
      if (!g || V.pe.indexOf(g) >= 0) return true;
      if (g.nb[o] > 0) return false;
      if (T - g.vu[o] < 0.6 && T - g.depuis[o] > 7 && (T - g.vu[e.dir] > 0.6 || g.depuis[o] < g.depuis[e.dir]) && !(T - g.jT < 1.5 && g.jdir === e.dir && g.jd < 60 && J.surPlace < 12)) return false;        // en face, on attend depuis plus longtemps ; mais on ne s’arrête pas là si le joueur suit : il n’aurait pas la place de laisser sortir l’autre
      return !joueurDans(e, code, (Math.max(0, dist) + e.att + g.long + V.long) / 6 + 1.5);
    }
    /* attendre son tour n’est pas être bloqué, tant que celui d’en face avance, ou qu’il attend lui-même à un feu (même mesure que V.feu) */
    function tourDe(e, code) {
      var k, W, q;
      if (T - e.g.mvt < 3 || joueurDans(e, code, 2.5)) return 1;
      for (k = 0; k < NA; k++) { W = c.autos[k]; if (W.actif && W.feu && (q = W.pe.indexOf(e.g)) >= 0 && W.pd[q] !== e.dir && (q = enchaine(W))) return q; }
      return 0;
    }
    function prendPassage(V, e, sf) {                             // trois à la fois au plus : celui d’où il sort, celui où il entre
      var q = V.pe.indexOf(e.g);
      if (q < 0) { q = V.pe.indexOf(null); if (q < 0) { q = 0; V.pe[0].nb[V.pd[0]]--; } V.pe[q] = e.g; V.pd[q] = e.dir; V.pf[q] = sf; e.g.nb[e.dir]++; } else V.pf[q] = Math.max(sf, V.pf[q]);
    }
    function rendPassages(V) { for (var q = 0; q < 3; q++) if (V.pe[q]) { V.pe[q].nb[V.pd[q]]--; V.pe[q] = null; } }
    function etroit(V, D) {
      var i2, k, A, e, s0, dist;
      if (V.velo || V.P) return;
      for (k = 0; k < 3; k++) if (V.pe[k]) { if (V.S - V.long / 2 > V.pf[k]) { V.pe[k].nb[V.pd[k]]--; V.pe[k] = null; } else if (V.v > 0.5) V.pe[k].mvt = T; }
      for (i2 = V.ip; i2 < V.np; i2++) {
        A = V.pa[i2]; s0 = V.pc[i2] - V.p0[i2]; if (V.pc[i2] - V.S > D) return;
        if (!A.etr) continue;
        for (k = 0; k < A.etr.length; k++) {
          e = A.etr[k]; if (s0 + e.b < V.S - V.long / 2 || e.b < V.p0[i2] || e.a > V.p1[i2]) continue;
          if (V.pe.indexOf(e.g) >= 0) { prendPassage(V, e, s0 + e.b); continue; }
          dist = s0 + e.a - e.att - V.long / 2 - V.S;
          if (dist < 1.2 - e.att) { prendPassage(V, e, s0 + e.b); continue; }       // déjà dedans
          if (dist > V.v * V.v / 3.2 + V.v * 1.1 + 6) return;
          if (passageLibre(V, e, A.code, dist)) { prendPassage(V, e, s0 + e.b); continue; }
          if (dist < -1.5) dist += e.att - e.pres;                  // la première ligne est passée : l’autre, plus près
          if (V.arret > V.S + dist) { V.arret = V.S + dist; V.motif = 'etroit'; }
          if (dist < -1.5 && V.v < 0.2 && V.recule <= 0) { V.nez = 3; if (marcheArriereLibre(V)) V.recule = Math.min(4, 0.8 - dist / 1.6); }      // arrêté trop loin, là où l’autre doit sortir : il revient à sa place
          if (dist < 25) V.ev = placeADroite(V, 5);                 // il se range pour laisser sortir l’autre
          V.feu = tourDe(e, A.code);
          if (T - e.g.vu[e.dir] > 0.6) e.g.depuis[e.dir] = T;
          e.g.vu[e.dir] = T;
          return;
        }
      }
    }
    /* Une épingle, un coin serré : sa voie passe le milieu de la rue, il lui faut toute la largeur. On lit son parcours deux cent cinquante mètres d’avance ; celui d’en face attend avant, comme sur une route de montagne */
    var ZJ = [], zP = null, zq = 0, zo = null, sZ = r.nouveau();
    function virages() {
      var q = pJoueur && J.la ? qJ.q : -1, n, k, L, z;
      if (pJoueur !== zP || q >= 0 && (zq < q - 60 || zq > q + 400)) { zP = pJoueur; ZJ.length = 0; zo = null; zq = Math.max(0, q - 10); }      // autre parcours, ou reposé ailleurs
      if (q < 0) return;
      while (ZJ.length && ZJ[0] !== zo && ZJ[0].b < q - 25 - J.queue) ZJ.shift();
      for (n = 0; n < 12 && zq < pJoueur.long && zq < q + 250; n++, zq += 2) {
        pJoueur.lire(zq, sZ);
        if (sZ.t >= 0 && r.permis(sZ.t * 2) && r.permis(sZ.t * 2 + 1) && sZ.lg + sZ.ld > 4.5 && pJoueur.voie(zq, 0).d < 0.7) { if (!zo) ZJ.push(zo = { a: zq, b: 0, code: 0, s: 0 }); }
        else if (zo) {
          zo.b = zq; zo.code = sZ.t * 2 + (sZ.sens < 0 ? 0 : 1); zo.s = sZ.sens < 0 ? sZ.u : G.T[sZ.t].long - sZ.u; zo = null; z = ZJ[ZJ.length - 1];      // où il aura retrouvé sa place, vu de qui vient en face
          for (L = arcs[z.code] && arcs[z.code].etr, k = 0; L && k < L.length; k++) if (z.s > L[k].a - 4 && z.s < L[k].b + 8) { ZJ.pop(); break; }      // au débouché d’un passage étroit, c’est le passage qui règle le tour : attendre là, ce serait le boucher
        }
      }
    }
    function laisseTourner(V, D) {
      var k, z, i2, d, dj;
      if (V.velo || V.P || J.off || J.arret > 8) return;
      for (k = 0; k < ZJ.length; k++) {
        z = ZJ[k]; if (z === zo || qJ.q > z.b + 2 + J.queue) continue;
        for (i2 = V.ip; i2 < V.np && V.pc[i2] - V.S < D; i2++) if (V.pa[i2].code === z.code) {
          d = V.pc[i2] - V.p0[i2] + z.s - V.long / 2 - 1.5 - V.S; dj = z.a - qJ.q - 2 - J.tete;      // ce qui leur reste, à chacun, avant d’y entrer
          if (d < -2 || d > V.v * V.v / 3.2 + V.v * 1.1 + 6) break;      // il y est déjà, ou il a le temps
          if (dj <= 0 || J.v > 1.2 && dj / J.v < (Math.max(0, d) + z.b - z.a + V.long) / Math.max(4, V.v) + 1.5) { V.feu = V.feu || 1; V.motif = 'etroit'; if (d < 25) V.ev = placeADroite(V, 5); }
          else if (V.arret > V.S + d + z.b - z.a) break;            // il a le temps de passer ; mais pas de s’y arrêter, à la ligne d’un carrefour
          V.arret = Math.min(V.arret, V.S + Math.max(0, d)); break;
        }
      }
    }
    function distJ(V) { return Math.sqrt((V.x - J.x) * (V.x - J.x) + (V.z - J.z) * (V.z - J.z)); }

    /* ---------- le joueur ---------- */
    function joueur(v, dt, phares) {
      var g, F, s, m, q, t, n, h, w, k, x, z, a, f, b, w2;
      if (!v) { J.la = false; J.v = 0; J.noeud = -1; J.code = -1; return; }
      F = C && C.VOITURES && C.VOITURES[v.id]; g = F ? F.gabarit : null;
      if (g) { J.long = g.l; J.large = g.L; a = (F.empattement !== undefined ? F.empattement : g.l - g.porteAv - g.porteAr) / 2; J.av = (g.porteAv - g.porteAr) / 2; } else { J.long = nb(v.long, 4); J.large = nb(v.large, 1.75); J.av = 0; }
      h = v.cap * RAD; J.fx = Math.sin(h); J.fz = -Math.cos(h);
      J.x = v.x + J.fx * J.av; J.z = v.z + J.fz * J.av; J.y = v.y;
      J.vx = v.v ? nb(v.v.x, 0) : J.fx * v.vitesse; J.vz = v.v ? nb(v.v.z, 0) : J.fz * v.vitesse;
      J.v = J.vx * J.fx + J.vz * J.fz; J.w = v.w ? -nb(v.w.y, 0) : 0; J.courbe = v.roues && F ? Math.tan((nb(v.roues[0].braquage, 0) + nb(v.roues[1].braquage, 0)) / 2) / F.empattement : 0; J.phares = nb(phares, nuit > 0.5 ? 1 : 0);
      J.arret = Math.abs(J.v) < 0.4 ? J.arret + dt : 0; J.la = true;
      for (J.choc = q = 0; v.evenements && q < v.evenements.length; q++) if (v.evenements[q].t === 'choc' && v.evenements[q].type === 'voiture') J.choc = Math.max(J.choc, v.evenements[q].force);
      if ((J.x - J.x0) * (J.x - J.x0) + (J.z - J.z0) * (J.z - J.z0) > 9) { J.x0 = J.x; J.z0 = J.z; J.surPlace = 0; } else J.surPlace += dt;      // il avance, il recule, et il est toujours là
      /* sa trajectoire des deux prochaines secondes, à cap tournant constant */
      x = J.x; z = J.z; f = J.fx; w = J.fz; a = J.vx; b = J.vz; q = J.w * DTJ; m = Math.cos(q); t = Math.sin(q);
      for (k = 0; k < NJ; k++) {
        JX[k] = x; JZ[k] = z; JFX[k] = f; JFZ[k] = w;
        x += (a * (1 + m) - b * t) / 2 * DTJ; z += (b * (1 + m) + a * t) / 2 * DTJ;
        n = a * m - b * t; b = a * t + b * m; a = n; w2 = f * m - w * t; w = f * t + w * m; f = w2;
      }
      s = r.proche(v.x, v.z, v.y, J.s, J.k); w = J.code; m = J.dist; q = J.noeud;
      if (!s || s.dist > 14) { J.code = -1; J.noeud = -1; J.dist = 1e9; J.off = true; J.d = 99; return; }
      h = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1; a = (J.fx * s.tx + J.fz * s.tz) / h; if (J.v < -0.5) a = -a;
      J.code = s.t * 2 + (a < 0 ? 1 : 0); F = G.T[s.t]; J.noeud = r.fin(J.code); J.dist = Math.max(0, (a < 0 ? s.u : F.long - s.u) - J.long / 2); J.limite = F.limite / 3.6;
      J.d = a < 0 ? -s.d : s.d; J.droit = Math.abs(a); J.tr = s.dr;
      J.off = s.d > 0 ? s.d + J.large / 2 > s.ld + 0.35 : -s.d + J.large / 2 > s.lg + 0.35;
      J.trottoir = J.off && GG.sim.route && GG.sim.route.trottoir && GG.sim.route.trottoir(s.d > 0 ? s.bd : s.bg, s.dr) && Math.abs(s.d) < (s.d > 0 ? s.ld + s.ad : s.lg + s.ag) + 0.5;
      /* passé au rouge ? la ligne est à trois mètres du bout de la rue. Sur une route fermée, les feux ne commandent plus personne */
      if (!ferme && w >= 0 && w === J.code && m > 2.6 && J.dist <= 2.6 && J.v > 1 && J.droit > 0.7) { t = G.noeuds[q] && G.noeuds[q].feu; if (t && couleurPour(t, w) === 'rouge') dis('rouge', null); }
    }

    /* ---------- le joueur arrive de travers : tout le monde l’évite ---------- */
    function menace(V) {
      var k, t, s, dx, dz, R1, a, q, px, pz, touche = false, dj, dv;
      if (!J.la || Math.abs(J.v) < 0.8) return;
      dx = J.x - V.x; dz = J.z - V.z; if (dx * dx + dz * dz > 55 * 55 || Math.abs(J.y - V.y) > 5) return;
      R1 = (V.large + J.large) / 2 + 0.15; dj = J.long / 2 - J.large / 2; dv = V.long / 2 - V.large / 2;
      for (k = 1; k < NJ && !touche; k++) {
        t = k * DTJ; s = V.S + V.v * t; sur(V, s, o1); o1.x -= o1.tz * V.e; o1.z += o1.tx * V.e;
        dx = JX[k] - o1.x; dz = JZ[k] - o1.z; if (dx * dx + dz * dz > Math.pow(dj + dv + R1, 2)) continue;
        for (q = 0; q < 9 && !touche; q++) {
          px = dx + JFX[k] * dj * ((q % 3) - 1) - o1.tx * dv * ((q / 3 | 0) - 1); pz = dz + JFZ[k] * dj * ((q % 3) - 1) - o1.tz * dv * ((q / 3 | 0) - 1);
          if (px * px + pz * pz < R1 * R1) { touche = true; a = (dx * o1.tx + dz * o1.tz); }
        }
      }
      if (!touche || a < -0.2 * V.long) { return; }                 // rien, ou il vient de derrière : freiner n’arrangerait rien
      if (JFX[0] * V.fx + JFZ[0] * V.fz > 0.8 && a > 0 && J.v > V.v - 1 && (J.x - V.x) * V.fx + (J.z - V.z) * V.fz < V.long / 2) { s = V.v * t; }       // il se rabat devant : un simple coup de frein
      s = Math.max(0.6, V.v * t - 0.5); q = borne(V.v * V.v / (2 * s), 2.5, 8);
      if (JFX[0] * V.fx + JFZ[0] * V.fz < -0.3) V.ev = Math.max(V.ev, placeDroiteIci(V));
      V.urg = Math.max(V.urg, q); V.urgT = 0.25;
      if (V.v > 2.5 && q > 3.2 && T - V.gene > 6) { V.gene = T; dis('gene', V); }
      if (t < 1.4 && T - V.honk > 9 && !V.velo) { V.honk = T; V.klaxon = 0.7; }
    }
    function placeDroiteIci(V) { sur(V, V.S + 3, o2); return Math.max(0, o2.md + (V.grimpe > 0 ? 0.4 : 0) - V.large / 2 - 0.12); }

    /* ---------- pédales : le modèle du conducteur intelligent ---------- */
    function suitA(v, v0, gap, vl, s0, T0, a, b) { var s = s0 + Math.max(0, v * T0 + v * (v - vl) / (2 * Math.sqrt(a * b))), q = s / Math.max(0.12, gap); return a * (1 - Math.pow(v / v0, 4) - q * q); }
    function conduit(V, dt) {
      var v0 = Math.max(0.5, V.P ? V.vc : Math.min(V.vc, V.velo ? V.base : 99)), a, x, d, acc = V.acc * (V.dep && V.dep.velo && !V.velo ? ELAN : 1);
      if (V.velo) { sur(V, V.S + 2, o1); sur(V, V.S - 2, o2); x = (o1.y - o2.y) / 4; v0 = Math.min(v0, borne(V.base * (1 - x * 7), 2.3, 10.5)); }
      if (V.P) v0 = imposee(V, v0);
      if (ferme && !V.P) v0 = Math.min(v0, 8);
      if (V.colle > (V.velo ? 8 : 5)) v0 *= V.velo ? 0.7 : 0.92;
      if (V.dep) v0 = Math.min(V.pas, Math.max(v0, Math.min(V.vc + 2, V.dep.v + 3)));
      if (V.choc > 0 || V.range || V.laisse > 0) v0 = 0.01;
      if (V.pose > 0) { V.pose -= dt; v0 = 0.01; }
      if (V.recule > 0) {
        V.recule -= dt; V.pose = 4; if (V.poliJ > T) V.poliJ = Math.max(V.poliJ, T + 8);      // tant qu’il recule pour le joueur, il n’oublie pas pourquoi
        if (V.face && V.face.joueur && V.recule < 0.6 && distJ(V) < 17) {      // face au joueur, il recule jusqu’à l’endroit où l’on peut se croiser
          sur(V, V.S - V.long / 2 - 1, o1); sur(V, V.S + V.long / 2, o2); if (Math.min(o1.md + o1.mg, o2.md + o2.mg) < V.large + J.large + 0.8) V.recule = 0.6;
        }
        a = V.recule > 0 && marcheArriereLibre(V) ? -Math.min(V.poliJ > T ? 3.2 : V.face && V.face.joueur ? 2.3 : 1.6, 0.6 + 5 * V.recule) : 0;      // il a deux mètres et demi derrière lui : de quoi s’arrêter en freinant
        V.v += borne(a - V.v, -1.6 * dt, 5 * dt); V.a = 0; if (!a) { V.recule = V.v < -0.15 ? 0.01 : 0; if (!V.recule) V.v = 0; } return; }
      a = V.v > v0 ? -Math.min(3, (V.v - v0) * 1.6 + 0.2) : acc * (1 - Math.pow(V.v / v0, 4));
      if (V.gap < 1e8) { V.gap -= (V.v - V.vl) * dt; a = Math.min(a, suitA(V.v, Math.max(v0, V.v), V.gap, V.vl, (V.velo ? 1.2 : 1.9) + (V.lead && V.lead.joueur ? V.loin : 0), V.velo ? 1.0 : V.serre || 1.6, V.acc, RECUL)); }
      if (V.arret < 1e8) { d = V.arret - V.S; a = Math.min(a, d < 0.25 ? -4 : suitA(V.v, Math.max(v0, V.v), d + 0.4, 0, 0.35, 0.7, V.acc, RECUL)); }
      if ((V.range || V.laisse > 0) && V.v > 0 && V.gap > 3) a = Math.max(a, -2.2);
      if (V.urgT > 0) { V.urgT -= dt; a = Math.min(a, -V.urg); } else V.urg = 0;
      a = borne(a, V.urg > 0 ? -8 : -6, acc);
      V.a += borne(a - V.a, -(V.urg > 0 ? 60 : 14) * dt, 5 * dt);
      if (V.v < 0.05 && a < 0) V.a = 0;
      V.v = Math.max(0, V.v + V.a * dt); if (V.v < 0.06 && V.a <= 0) V.v = 0;
    }
    function apres(V, W) { return !!V.P !== !!W.P ? !!W.P : V.id > W.id; }        // qui recule ? jamais celui de la mission, sinon le plus récent
    function joueurDerriere(V) { var dx = J.x - V.x, dz = J.z - V.z, a = dx * V.fx + dz * V.fz; return J.la && a < 0 && a > -(V.long / 2 + J.long / 2 + 2.5) && Math.abs(dz * V.fx - dx * V.fz) < (V.large + J.large) / 2 + 0.4; }
    /* personne juste derrière dans l’axe ; et s’il a déjà essayé en vain, c’est qu’il touche du flanc celui qui est contre son aile arrière : on lui fera de la place (nez, plus bas) au lieu d’insister */
    function marcheArriereLibre(V) {
      var k, W = V.touche, dx, dz, a;
      if (V.S - V.pc[0] < V.long / 2 + 1.5) return false;
      if (V.garde > 4 && W && (W.actif || W.joueur) && (W.x - V.x) * V.fx + (W.z - V.z) * V.fz < 0 && recouvre(V, W, 0.12) > 0) return false;
      for (k = 0; k < nc; k++) { W = corps[k]; if (W === V) continue; dx = W.x - V.x; dz = W.z - V.z; a = dx * V.fx + dz * V.fz; if (a < 0 && a > -(V.long / 2 + W.long / 2 + 2.5) && Math.abs(dz * V.fx - dx * V.fz) < (V.large + W.large) / 2 + 0.4 && Math.abs(W.y - V.y) < 3) return false; }
      return true;
    }
    /* véhicules imposés (convoi, ami, ouvreur…) : une vitesse, ou une distance élastique avec le joueur */
    function imposee(V, v0) {
      var d, q;
      if (V.mode === 'vitesse') return Math.min(V.vp, v0 * 1.25);
      if (V.mode === 'ecart' && J.la) {
        q = qJoueur(V.P); if (q < 0) return v0;
        d = V.S - q; d = V.ecart > 0 ? V.ecart - (d - V.long / 2 - J.long / 2) : V.ecart - (d + V.long / 2 + J.long / 2);         // > 0 : il faut avancer
        return borne(J.v + d * 0.22, V.ecart > 0 && J.v < 1 && d < 0 ? 0.01 : 0, v0 * (1.1 + 0.3 * borne(d / 20, 0, 1)));
      }
      return v0;
    }
    var qJ = { P: null, q: -1, t: -1, s: r.nouveau(), k: {} };
    function qJoueur(P) { if (qJ.P !== P) { qJ.P = P; qJ.k = {}; qJ.t = -1; } if (qJ.t !== T) { qJ.t = T; var s = P.proche(J.x, J.z, J.y, qJ.s, qJ.k); qJ.q = s && s.dist < 30 ? s.q : -1; } return qJ.q; }

    /* dernière garde : qui empêche ce pas-là ?  Personne n’entre dans personne */
    function empeche(V, x0, z0, fx, fz) {
      var k, W, dx, dz, m, l1, x = V.x, z = V.z, tx = V.fx, tz = V.fz, marge;
      for (k = 0; k < nc; k++) {
        W = corps[k]; if (W === V) continue;
        dx = W.x - x; dz = W.z - z; m = (V.long + W.long) / 2 + 1.2; if (dx * dx + dz * dz > m * m) continue;
        marge = W.joueur ? 0.05 : 0.05 - Math.min(0.08, V.garde * 0.02);       // entre eux, plus ils sont coincés, plus ils se frôlent
        m = recouvre(V, W, marge); if (!m) continue;
        if (V.v >= 0 && W.joueur && (W.x - x0) * fx + (W.z - z0) * fz < 0) continue;          // le joueur pousse par derrière
        V.x = x0; V.z = z0; V.fx = fx; V.fz = fz; l1 = recouvre(V, W, marge); V.x = x; V.z = z; V.fx = tx; V.fz = tz;
        if (l1 > 0 && m <= l1 + 1e-4) continue;                     // ils se touchaient déjà, et ils s’écartent
        return W;
      }
      return null;
    }
    var AV = new Float64Array(6);                                   // où en était celui qui avance, avant ce pas-là
    function remet(V, s, e, eb) { V.S = s; V.nS = AV[0]; V.n1x = AV[1]; V.n1z = AV[2]; V.n2x = AV[3]; V.n2z = AV[4]; V.lacet = AV[5]; V.e = e; V.eb = eb; place(V); }
    function avance(V, dt) {
      var S0 = V.S, S1, e0 = V.e, x0 = V.x, z0 = V.z, fx = V.fx, fz = V.fz, W, m, ec, eb0 = V.eb, dx, dz;
      AV[0] = S0; AV[1] = V.n1x; AV[2] = V.n1z; AV[3] = V.n2x; AV[4] = V.n2z; AV[5] = V.lacet;
      if (V.dvx || V.dvz || V.dlacet) heurte(V);
      if (V.choc > 0) {                                            // après un choc : il glisse un peu, warnings, reprend son souffle
        V.choc -= dt; m = Math.exp(-dt * 3.2); V.S += V.va * dt; V.e = borne(V.e + V.ve * dt, -Math.max(0, placeGaucheIci(V)), placeDroiteIci(V) + 0.05); V.eb = V.e; V.va *= m; V.ve *= m; V.lacet = borne(V.lacet + V.vlac * dt, -70, 70); V.vlac *= m;
        if (V.choc <= 0) { V.va = V.ve = V.vlac = 0; V.reprend = 3; }
      } else {
        V.S += V.v * dt / V.allonge;                                /* à l’extérieur d’un virage serré, le chemin est plus long que sa ligne */
        m = Math.min(1.1, Math.max((V.grimpe > 0 || V.touche && V.touche.velo && serre(V)) && Math.abs(V.e - V.eb) < 0.15 * V.emp ? 0.3 : 0, Math.abs(V.v) * (V.depE > 1e8 ? 0.22 : Math.abs(V.v) < 1.3 ? 0.6 : 0.4))) * dt; V.e += borne(V.ev - V.e, -m, m);
        V.eb += (V.e - V.eb) * Math.min(1, Math.abs(V.v) * dt / V.emp);
        if (V.lacet) { m = Math.abs(V.v) * dt * 14; V.lacet -= borne(V.lacet, -m, m); if (Math.abs(V.lacet) < 0.05) V.lacet = 0; }
        if (V.reprend > 0) V.reprend -= dt;
      }
      if (V.S < V.pc[0] + V.emp / 2) V.S = V.pc[0] + V.emp / 2;
      place(V);
      if (V.v > 0.5 && V.S - S0 > 0.001 && !(V.choc > 0)) { dx = V.x - x0; dz = V.z - z0; V.allonge += (borne(Math.sqrt(dx * dx + dz * dz) / (V.S - S0), 1, 3) - V.allonge) * Math.min(1, dt * 6); }
      if ((V.S !== S0 || V.e !== e0) && (W = empeche(V, x0, z0, fx, fz))) {
        S1 = V.S; ec = V.e - e0;
        if (!(V.choc > 0)) {
          if (S1 !== S0 && ec) { remet(V, S1, e0, eb0); if (!empeche(V, x0, z0, fx, fz)) W = null; }                       // on ne se rabat pas encore : on longe
          if (W && (ec > 0 || ec && W.velo) && serre(V)) { remet(V, S0, e0 + ec, eb0 + ec); if (!empeche(V, x0, z0, fx, fz)) { W = null; V.v = 0; } }      // coincés portière contre portière : on se pousse, sans avancer
        }
        if (W) { remet(V, S0, e0, eb0); V.v = 0; V.va = V.ve = 0; if (V.recule) V.recule = 0; V.garde += dt * 2; V.touche = W; if (W.velo) W.touche = V; }
      }
      V.garde = Math.max(0, V.garde - dt);
      if (V.P) V.q = V.S;
      oublieDerriere(V, 34);
      V.roue = (V.roue + V.v * dt / 0.31) % (Math.PI * 2); if (V.velo) V.cadence = V.v > 0.5 && V.a > -0.4 ? borne(V.v / 5.2, 0.5, 1.5) : 0;
    }
    function placeGaucheIci(V) { sur(V, V.S + 1, o2); return o2.mg - V.large / 2 - 0.1; }
    function heurte(V) {
      var a = V.dvx * V.fx + V.dvz * V.fz, b = V.dvz * V.fx - V.dvx * V.fz, f = Math.sqrt(V.dvx * V.dvx + V.dvz * V.dvz), e;
      V.va = (V.choc > 0 ? V.va : V.v) + a; V.ve = (V.choc > 0 ? V.ve : 0) + b; V.vlac = (V.vlac || 0) - V.dlacet * DEG; V.dvx = V.dvz = V.dlacet = 0;
      if (f > 0.15) {
        if ((V.velo ? f > 0.5 : J.choc >= 1) && T - (V.constat || -9) > 1.2) { V.constat = T; e = dis('accrochage', V); if (e) e.force = f; }      // en dessous d’un mètre par seconde encaissé, le bilan dit « intacte » : pas de constat
        V.v = 0; V.a = 0; V.dep = null; V.recule = 0; V.choc = Math.max(V.choc, borne(2.2 + f, 3, 6)); relache(V);
      } else if (V.choc <= 0) V.va = V.ve = V.vlac = 0;
    }

    /* ---------- humeur : clignotants, feux, patience ---------- */
    function humeur(V, dt) {
      var dj = J.la ? distJ(V) : 1e9, derr, x, k, o;
      V.d = V.clign > 0 || (V.range && V.v > 0.3); V.g = V.clign < 0 || !!(V.dep && V.ev < V.e - 0.1); V.warnings = V.choc > 0 || V.reprend > 0 || (V.range && V.v < 0.3) || (V.role === 'convoi' || V.role === 'ouvreur') && !V.sort || V.recule > 0;
      V.stop = V.a < -0.7 || (V.v < 0.2 && !V.range);
      V.phares = nuit > 0.35 || pluie > 0.4 || (o1.dr & 1) ? 1 : 0; if (V.velo && V.phares) V.phares = 1;
      if (V.phares && nuit > 0.6 && !V.velo && !V.pa[V.ip].ville && !(V.face || V.lead) && dj > 160) V.phares = 2;
      if (V.appel > 0) { V.appel -= dt; if (V.phares < 2 && (V.appel * 5 | 0) % 2 === 0) V.phares = 2; }
      V.codes = V.phares === 1; if (V.klaxon > 0) V.klaxon -= dt;
      V.fondu = V.efface ? Math.max(0, V.fondu - dt / 0.15) : Math.min(1, V.fondu + dt / 0.7);
      /* le joueur le colle ? est-il bloqué ? */
      if (V.velo && J.la) { derr = (J.x - V.x) * V.fx + (J.z - V.z) * V.fz; V.colle = derr < -2 && dj < 14 && J.v > 0.8 && J.fx * V.fx + J.fz * V.fz > 0.8 ? Math.min(16, V.colle + dt) : Math.max(0, V.colle - dt); } else
      if (J.la && !V.velo && dj < 18 && J.v > 4 && V.v > 4) { derr = (J.x - V.x) * V.fx + (J.z - V.z) * V.fz; V.colle = derr < 0 && J.fx * V.fx + J.fz * V.fz > 0.8 && -derr - V.long / 2 - J.long / 2 < 3 + J.v * 0.45 ? V.colle + dt : Math.max(0, V.colle - dt); } else V.colle = Math.max(0, V.colle - dt);
      if (V.lead && V.v < 0.3 && V.gap < 6 && !V.feu) V.feu = V.lead.lead && V.lead.lead.joueur ? 1 : enchaine(V.lead, V);        // derrière le joueur arrêté, la file patiente
      if (V.laisse) laisseFile(V, dt);
      V.bloque = V.v < 0.3 && !V.range && !(V.laisse > 0) && !(V.choc > 0) ? V.bloque + (V.feu || V.v < -0.5 || V.pose > 0 && V.garde < 3 ? 0 : dt) : 0;
      if (V.lead && V.lead.joueur && V.v < 0.5 && V.gap < 9 && V.bloque > 5 && T - V.honk > 25 && !V.velo && !(J.noeud >= 0 && J.dist < 18)) { V.honk = T; V.klaxon = 0.5; dis('gene', V); }
      /* nez à nez avec le joueur, ou nez contre sa portière au coin d’une rue où il voudrait entrer : c’est l’autre qui recule, même s’il attendait son tour devant un passage étroit */
      if (contreJoueur(V) && (!V.feu || V.motif === 'etroit') && V.v < 0.2 && (Math.abs(J.v) < 0.7 || J.surPlace > 4) && dj < 14 + V.long / 2) { V.nez += V.face && V.face.joueur ? dt : dt / 2; if (V.nez > 2.5 && V.recule <= 0 && marcheArriereLibre(V)) { V.recule = V.face && V.face.joueur ? 3.6 : 5; V.nez = 0; V.dep = null; V.loin = 5; if (V.face && V.face.joueur) V.poliJ = T + 13; } } else V.nez = Math.max(0, V.nez - dt);
      if (V.loin && !(J.surPlace > 2)) V.loin = 0;                 // après avoir reculé pour lui, on l’attend de plus loin, tant qu’il n’a pas bougé
      else if (V.lead && V.lead.joueur && J.arret > 1.5 && V.gap > 7 && !(J.noeud >= 0 && J.dist < 14)) V.loin = Math.max(V.loin, 4);       // il est arrêté là : on garde de quoi le contourner
      /* derrière un véhicule arrêté : trop près pour déboîter, ou resté de travers après avoir renoncé ; on recule dans sa voie */
      x = V.dep || V.depE > 1e8 ? 0 : Math.max(0, -V.e, Math.abs(V.eb - V.e)); if (!V.dep && x < 0.12) V.depE = 1e9;
      if ((V.pres > 0 || x > 0.3) && V.v < 0.2 && V.recule <= 0 && !V.feu && !(V.choc > 0)) { V.nez = 3; if (V.lead && V.lead.joueur) V.loin = Math.max(V.loin, 4); if (marcheArriereLibre(V)) V.recule = 1 + Math.max(V.pres + 0.3, x * 2.6 + 1) / 1.6; }
      if (V.lead && V.lead.nez > 2.5 && V.lead.poli !== V && V.gap < 5 && V.v < 0.2) { V.nez = 3; if (V.recule <= 0 && marcheArriereLibre(V)) V.recule = 3; }      // celui de devant voudrait reculer : on lui fait la place
      /* deux autos nez à nez : l’une recule et laisse passer ; si elle est serrée de près, c’est l’autre, ou ceux qui la suivent avec elle. Qui attend son tour à l’entrée d’un passage cède */
      x = V.face; if (x && !x.joueur && !x.velo && V.v < 0.1 && x.v < 0.1 && V.bloque > 2.5 && x.face === V && V.recule <= 0 && !(x.recule > 0) && x.poli !== V && V.poli !== x && (V.gap < 4 || V.garde > 1.5)) {
        k = marcheArriereLibre(V); o = marcheArriereLibre(x);
        o = x.feu ? x : k !== o ? (k ? V : x) : !k && joueurDerriere(V) ? x : !k && joueurDerriere(x) || apres(V, x) ? V : x;
        o.poli = o === V ? x : V; o.poliT = T + 14;
      }
      o = V.poli; if (o && V.recule <= 0 && V.v < 0.2 && (V.lead === o && V.gap < 4 || V.face === o && Math.abs((o.x - V.x) * V.fx + (o.z - V.z) * V.fz) < (V.long + o.long) / 2 + 3)) {
        if (marcheArriereLibre(V)) V.recule = 3.5; else if (joueurDerriere(V) && !joueurDerriere(o)) { V.poli = null; o.poli = V; o.poliT = T + 14; } else V.nez = 3;
      }
      if (V.grimpe > 0) V.grimpe -= dt; else if (V.bloque > 2.5 && !V.velo && (V.face || V.garde > 1) && !V.motif && !V.feu && personneAutour(V)) V.grimpe = 9;      // coincé pour de bon : deux roues sur le bord
      if (V.garde > 2.5 && V.touche && V.touche.garde !== undefined && V.recule <= 0 && !(V.touche.recule > 0) && (apres(V, V.touche) || V.touche.garde < 1 || !marcheArriereLibre(V.touche)) && marcheArriereLibre(V)) V.recule = 1.6;
      /* en tournant, son flanc toucherait celui qui s’est arrêté contre son aile arrière, et il ne peut pas reculer non plus : c’est l’autre qui recule un peu, en s’écartant */
      x = V.touche; if (V.garde > 1.2 && x && x.garde !== undefined && x.v < 0.1 && x.recule <= 0 && V.recule <= 0 && !x.P && !(x.choc > 0) && (x.x - V.x) * V.fx + (x.z - V.z) * V.fz < 0 && marcheArriereLibre(x)) { x.recule = 1.2; x.garde = Math.max(x.garde, 1); x.touche = V; }
      if (V.lead && !V.lead.joueur && V.lead.v < 0.3 && V.gap < 0.5 && V.bloque > 1.5 && V.recule <= 0 && V.id > V.lead.id - 1e6 * (V.lead.gap > 1e8 ? 1 : 0) && marcheArriereLibre(V)) V.recule = 1.3;      // nez contre portière : on redonne un mètre
      /* ébloui par ses pleins phares */
      if (J.la && J.phares === 2 && nuit > 0.5 && dj < 110 && V.eblouiT < T && !V.velo) { x = (V.x - J.x) * J.fx + (V.z - J.z) * J.fz; if (x > 8 && x > dj * 0.93 && V.fx * J.fx + V.fz * J.fz < -0.8) { V.eblouiT = T + 12; V.appel = 0.8; dis('ebloui', V); } }
    }

    function parLui(V) {                                            // la file, le nez à nez ou le détour de V vient-il du joueur ?
      for (var k = 0; V && k < 12; k++) { if (V.joueur || V.dep && V.dep.joueur) return true; V = V.lead || V.face || V.touche; }
      return false;
    }
    /* La partie demande qu’il dégage la file (a.efface) : pas s’il roule ou recule déjà, ni s’il va le faire ; on ne disparaît pas sous les yeux de qui aurait attendu trois secondes de plus. Deux sursis, pas davantage : si la file ne bouge toujours pas, c’est qu’il bouche.
       Reculer, c’est bouger : coincé depuis trois secondes (garde), il a beau être en marche arrière, il ne recule pas */
    function degage(V) { return Math.abs(V.v) > 1 || V.recule > 0 && V.garde < 3 || !V.feu && (contreJoueur(V) ? V.nez < 2.6 && marcheArriereLibre(V) : V.bloque < 12) && V.sursis++ < 2; }
    function contre(V, W) { return W.actif && (W.x - V.x) * (W.x - V.x) + (W.z - V.z) * (W.z - V.z) < V.long * V.long / 2; }
    function serre(V) { var W = V.touche; return V.garde > 0.8 || !!W && W.velo && W.v < 0.3 && contre(V, W); }      // coincé contre quelqu’un ; un cycliste, on lui laisse sa place jusqu’à ce qu’on l’ait passé
    /* À un cycliste, elle demande de laisser passer la file qu’il mène : hors de vue, il s’efface ; sinon, au premier endroit droit, assez large et loin d’un carrefour, il se range et attend qu’on l’ait doublé
       (V.laisse : < 0, il cherche ; > 0, il attend). Il ne s’efface sous les yeux du joueur que s’il s’est rangé pour rien, ou à la quatrième demande sans avoir trouvé où */
    function seRange(V) {
      var d; if (V.laisse > 0) return true;
      d = Math.sqrt((V.x - cam.x) * (V.x - cam.x) + (V.z - cam.z) * (V.z - cam.z)); if (V.sursis++ > 2 || cache(V.x, V.z, V.y, d)) return false;
      if (!V.laisse) V.laisse = -12; return true;
    }
    function bonEndroit(V) {
      var k, s = 0, x = 0, z = 0, w = 99, W, a;
      if (distanceCarrefour(V) < 60 || V.S - V.pc[V.ip] < 25) return false;      // ni devant un carrefour (le jeu n’y propose pas de doubler), ni juste après : la file resterait en travers
      for (k = -1; k < 9; k++) { sur(V, V.S + k * 5, o2); w = Math.min(w, o2.md + o2.mg); if (k > -1) s += Math.abs(o2.tx * z - o2.tz * x); x = o2.tx; z = o2.tz; }
      if (w < 4 || s > 0.45) return false;
      if (V.pa[V.ip].deux && w < 5.9) for (k = 0; k < nc; k++) { W = corps[k]; a = (W.x - V.x) * V.fx + (W.z - V.z) * V.fz; if (!W.velo && a > 0 && a < 90 && W.fx * V.fx + W.fz * V.fz < -0.2) return false; }      // pour le doubler, il faudrait mordre sur la voie d’en face, et quelqu’un y vient
      return true;
    }
    function laisseFile(V, dt) {
      var k, W, a, b, derriere = false, double = false;
      if (V.laisse < 0) { V.laisse = Math.min(0, V.laisse + dt); return; }
      for (k = 0; k < nc; k++) { W = corps[k]; if (W.velo || W.fx * V.fx + W.fz * V.fz < 0.5) continue; a = (W.x - V.x) * V.fx + (W.z - V.z) * V.fz; b = Math.abs((W.z - V.z) * V.fx - (W.x - V.x) * V.fz); if (b < 6 && a < 3 && a > -22) { derriere = true; if (a > -3 || W.dep === V) double = true; } }
      V.laisse = Math.max(0, V.laisse - (double ? dt : 2 * dt));      // tant qu’on le double, il attend ; si personne n’y arrive, il n’insiste pas
      if (!V.laisse) V.sursis = derriere ? 9 : 0; else if (!derriere && V.v < 0.3 && V.laisse < 18) V.laisse = V.sursis = 0;      // tout le monde est passé
    }
    function contreJoueur(V) { return !!(V.face && V.face.joueur) || V.garde > 1.5 && !!V.touche && !!V.touche.joueur || !!V.lead && V.lead.joueur && V.gap < 2.5 && V.fx * J.fx + V.fz * J.fz < (V.velo ? 0.94 : 0.5); }      // un cycliste, dès qu’il est de biais
    function personneAutour(V) { for (var k = 0; k < NP; k++) { var p = c.pietons[k]; if (p.actif && (p.x - V.x) * (p.x - V.x) + (p.z - V.z) * (p.z - V.z) < 49) return false; } return true; }

    /* ---------- naître et partir hors de vue ---------- */
    function cache(x, z, y, d) {                                   // ce point est-il hors de la vue du joueur ?
      var dx = x - cam.x, dz = z - cam.z, a, k, h, ok;
      if (d > 330) return true;
      if (!cam.la) return d > 160;
      a = (dx * cam.dx + dz * cam.dz) / (d || 1);
      if (a < 0.3 && d > 45) return true;
      if (d < 70) return false;
      for (k = 1; k < 14; k++) { h = r.terrain(cam.x + dx * k / 14, cam.z + dz * k / 14); ok = cam.y + 1.4 + (y + 1.2 - cam.y - 1.4) * k / 14; if (h - ok > 1.2) return true; }
      return false;
    }
    function passeParLa(genre, code) { var g = GENRES[genre].gab; return (!g || G.passe[g][code] === 1) && (g < 2 || !unBus()); }
    function unBus() { for (var k = 0; k < NA; k++) if (c.autos[k].actif && c.autos[k].genre === 'bus') return true; return false; }      // un seul à la fois : deux bus ne se croisent pas partout
    function genreAuHasard(code) { var k, s = 0, t; for (k = 0; k < AUTOS.length; k++) if (passeParLa(AUTOS[k], code)) s += GENRES[AUTOS[k]].part; t = H() * s; for (k = 0; k < AUTOS.length; k++) if (passeParLa(AUTOS[k], code)) { t -= GENRES[AUTOS[k]].part; if (t <= 0) return AUTOS[k]; } return 'petite'; }
    function habille(V, genre) {
      var g = GENRES[genre];
      V.genre = genre; V.long = g.long; V.large = g.large; V.haut = g.haut; V.masse = g.masse; V.emp = g.emp; V.acc = g.acc * (0.85 + 0.3 * H()); V.id = ids++; V.teinte = Math.floor(H() * 24); V.role = '';
      V.zele = 0.85 + 0.17 * H(); V.base = V.velo ? (18 + 7 * H()) / 3.6 : 99; V.actif = true; V.sort = false; V.efface = false; V.P = null; V.np = 0; V.ip = 0; V.S = 0; V.pc[0] = 0;
      V.e = V.ev = V.eb = V.a = V.v = V.colle = V.nez = V.loin = V.pres = V.recule = V.choc = V.va = V.ve = V.vlac = V.lacet = V.reprend = V.bloque = V.attend = V.vain = V.urg = V.urgT = V.klaxon = V.appel = V.decale = V.clign = V.cede = 0; V.gene = V.honk = V.eblouiT = -30;
      V.dep = V.lead = V.face = V.M = V.poli = null; V.pr = V.garde = V.pose = V.grimpe = V.sursis = V.laisse = V.poliJ = 0; V.nS = V.dou = -1; V.allonge = 1; V.touche = null; V.gap = V.arret = V.depE = V.pas = 1e9; V.vRep = 0; V.range = false; V.devantJ = false; V.dvx = V.dvz = V.dlacet = 0; V.mode = ''; V.serre = 0; V.fondu = 0;
    }
    var aCode = -1, aS = 0, pN = { x: 0, y: 0, z: 0, tx: 0, tz: 0 };
    function surMaRoute() {                                         // un point de la route que suit le joueur, deux à quatre cents mètres devant lui, dans un sens ou dans l’autre
      var q = qJoueur(pJoueur), k; if (q < 0) return false;
      q += 190 + 240 * H(); if (q > pJoueur.long - 5) return false;
      for (k = 0; k < pJoueur.codes.length - 1 && pJoueur.bornes[k + 1] <= q; k++) {}
      aCode = pJoueur.codes[k]; aS = q - pJoueur.bornes[k];
      if (H() < 0.7 && suites[aCode ^ 1]) { aCode ^= 1; aS = G.T[aCode >> 1].long - aS; }
      if (!suites[aCode] || arcs[aCode].anneau || arcs[aCode].long < 20) return false;
      aS = borne(aS, 6, arcs[aCode].long - 8);
      return true;
    }
    function essaieNaissance(V, dmin, dmax, visible) {
      var q, cx, cz, k, l = null, n = 0, p, d, i2, W, x, z, y, A, code, s;
      if (!visible && J.la && pJoueur && H() < 0.6 && surMaRoute()) { code = aCode; s = aS; G.pose(arcs[code], s, pN); x = pN.x; y = pN.y; z = pN.z; } else {
      for (k = 0; k < 6 && !l; k++) { cx = Math.floor((centre.x + (H() * 2 - 1) * dmax) / 200); cz = Math.floor((centre.z + (H() * 2 - 1) * dmax) / 200); l = carre(G.carres, cx, cz); }
      if (!l) return false;
      p = l[Math.floor(H() * l.length)]; x = G.points.x[p]; z = G.points.z[p]; y = G.points.y[p]; code = G.points.code[p]; s = G.points.s[p]; }
      d = Math.sqrt((x - centre.x) * (x - centre.x) + (z - centre.z) * (z - centre.z));
      if (d < dmin || d > dmax) return false;
      A = arcs[code]; if ((J.tete || J.queue) && pJoueur && (A.mini < 4.7 && pJoueur.codes.indexOf(code ^ 1) >= 0 || V.velo && pJoueur.codes.indexOf(code) >= 0)) return false;      // un cortège passe : personne en face dans les rues justes, et pas de cycliste que toute la file devrait doubler
      if (V.velo ? A.lim > 20 || (A.dr[A.n >> 1] & 1) : H() > (A.lim > 13 ? 1 : 0.8)) return false;
      if (!visible && !cache(x, z, y, d)) return false;
      if (J.la && J.v > 5 && (x - centre.x) * J.fx + (z - centre.z) * J.fz < 0 && H() < 0.8) return false;        // plutôt devant : derrière, on ne les verrait jamais
      if (A.etr) for (k = 0; k < A.etr.length; k++) if (s > A.etr[k].a - A.etr[k].att - 30 && s < A.etr[k].b + 10) return false;      // ni dedans, ni trop près pour s’arrêter à l’entrée
      n = V.velo ? 14 : 24;
      for (i2 = 0; i2 < nc; i2++) { W = corps[i2]; if ((W.x - x) * (W.x - x) + (W.z - z) * (W.z - z) < Math.pow(n + W.long / 2, 2)) return false; }
      q = V.velo ? 'velo' : genreAuHasard(code);
      apparait(V, q, code, s);
      return true;
    }
    function apparait(V, genre, code, s) {
      habille(V, genre);
      empile(V, arcs[code], 0, arcs[code].long); V.S = Math.max(V.long / 2 + 0.5, s);
      while (finDe(V) - V.S < 90) if (!prolongeChemin(V)) break;
      place(V); balaye(V, 40); V.v = Math.min(V.vc, V.base) * 0.9; if (V.velo) { V.e = V.eb = V.ev = Math.max(0, placeADroite(V, 3) - 0.32); } place(V);
      corps[nc++] = V; st.crees++;
    }
    function libere(V) { relache(V); rendPassages(V); if (V.dep) V.dep = null; V.actif = false; V.fondu = 0; V.M = null; V.lead = V.face = V.poli = null; st.retires++; for (var k = 0; k < tous.length; k++) { if (tous[k].lead === V) { tous[k].lead = null; tous[k].gap = 1e9; } if (tous[k].face === V) tous[k].face = null; if (tous[k].poli === V) tous[k].poli = null; if (tous[k].dep === V) { tous[k].dep = null; tous[k].ev = 0; } } }
    var centre = { x: 0, z: 0 }, hN = 0, voulus = 0, vVoulus = 0, hC = 0;
    function combien() {                                           // selon l’heure et les rues d’alentour
      var cx = Math.floor(centre.x / 200), cz = Math.floor(centre.z / 200), a, b, l, n = 0, k, p;
      for (a = -2; a <= 2; a++) for (b = -2; b <= 2; b++) { l = carre(G.carres, cx + a, cz + b); if (l) for (k = 0; k < l.length; k += 2) { p = l[k]; if (Math.pow(G.points.x[p] - centre.x, 2) + Math.pow(G.points.z[p] - centre.z, 2) < 440 * 440) n++; } }
      n = n * 2 * 24 / 1000;                                        // km de voies, à moins de 440 m
      voulus = ferme ? 0 : Math.round(borne(n * 15 * dens * selonHeure(FA, heure) + (dens > 0 && n > 0.3 ? 0.6 : 0), 0, plafond));
      vVoulus = ferme || nuit > 0.6 ? 0 : Math.round(borne(NV * densV * selonHeure(FV, heure) * (1 - 0.8 * pluie), 0, NV));
    }
    function peuple(dt) {
      var k, V, d, n = 0, m = 0, l = null, w = null, tour;
      if (premier || (hC -= dt) <= 0) { hC = 1; combien(); }
      for (k = 0; k < tous.length; k++) {
        V = tous[k]; if (!V.actif) { if (V.velo) w = w || V; else l = l || V; continue; }
        if (V.velo) m++; else if (!V.P) n++;
        d = Math.sqrt((V.x - centre.x) * (V.x - centre.x) + (V.z - centre.z) * (V.z - centre.z));
        if (V.efface && V.fondu <= 0) { libere(V); continue; }
        if (V.P) { if (V.sort && (d > 400 || cache(V.x, V.z, V.y, d))) libere(V); continue; }
        if (J.la && J.v > 4 && d > 110 && (V.x - J.x) * J.fx + (V.z - J.z) * J.fz < -0.5 * d && V.fx * J.fx + V.fz * J.fz < 0.4 && cache(V.x, V.z, V.y, d)) { libere(V); continue; }      // croisé, et déjà loin derrière : il resservira devant
        if (d > 470 || ((ferme || V.sort || V.bloque > 20) && d > 50 && cache(V.x, V.z, V.y, d))) { libere(V); continue; }
        tour = V.bloque > 11 && nb(gare, J.arret) > 20 && parLui(V) && !cache(V.x, V.z, V.y, d);      // le joueur est garé, il ne cherche pas à passer : ceux qu’il gêne patientent, plutôt que de disparaître sous ses yeux
        if (!tour && V.bloque > 11 && contreJoueur(V) && J.surPlace > 8 && !(V.recule > 0) && !marcheArriereLibre(V) && !V.efface) { V.efface = true; st.forces++; }      // nez à nez avec le joueur, et impossible de reculer
        if (!tour && V.bloque > 23.5 && !(V.lead && V.lead.joueur) && !(V.face && V.face.joueur) && (V.bloque > 40 || (cam.la ? d > 90 || (V.x - cam.x) * cam.dx + (V.z - cam.z) * cam.dz < 0 : d > 25)) && !V.efface) { V.efface = true; st.forces++; }        // jamais un bouchon qui dure : au pire, il s’efface, si possible hors du champ
        if ((V.velo ? m > vVoulus : n > voulus) && d > 60 && H() < 0.02 && cache(V.x, V.z, V.y, d)) { libere(V); if (V.velo) m--; else n--; }
      }
      st.autos = n; st.cyclistes = m;
      if (premier) {                                                // tout de suite du monde, sans attendre
        premier = false;
        for (tour = 0; tour < 900 && (n < voulus || m < vVoulus); tour++) for (k = 0; k < tous.length; k++) { V = tous[k]; if (V.actif || (V.velo ? m >= vVoulus : n >= voulus)) continue; if (essaieNaissance(V, 45, 420, true)) { V.fondu = 1; if (V.velo) { m++; m += compagnons(V); } else n++; } break; }
        for (tour = 0; tour < 300 && m < vVoulus; tour++) { for (k = NA; k < tous.length && tous[k].actif; k++) {} if (k >= tous.length) break; if (essaieNaissance(tous[k], 45, 420, true)) { tous[k].fondu = 1; m++; } }
        return;
      }
      if ((hN -= dt) > 0) return;
      hN = 0.12;
      if (n < voulus && l) { essaieNaissance(l, 90, 430, false); if (!l.actif) essaieNaissance(l, 90, 430, false); }
      if (m < vVoulus && w && H() < 0.25 && essaieNaissance(w, 70, 330, false)) compagnons(w);
    }
    function compagnons(V) {                                        // on roule volontiers à deux ou trois
      var n = 0, k, W;
      if (H() < 0.45) return 0;
      for (k = NA; k < tous.length && n < 2; k++) { W = tous[k]; if (W.actif || st.cyclistes + n + 1 >= vVoulus) continue; if (V.S - 5.5 * (n + 1) < 1.5) break; apparait(W, 'velo', V.pa[0].code, V.S - 5.5 * (n + 1)); W.base = V.base; W.np = 0; W.ip = 0; for (var j = 0; j < V.np; j++) { W.pa[j] = V.pa[j]; W.pm[j] = V.pm[j]; W.p0[j] = V.p0[j]; W.p1[j] = V.p1[j]; W.pc[j] = V.pc[j]; } W.pc[V.np] = V.pc[V.np]; W.np = V.np; place(W); W.fondu = V.fondu; n++; }
      return n;
    }

    /* ================================================================== les passants */

    /* une promenade : un trottoir d’un seul tenant, avec, tous les deux mètres, la bande où l’on marche (écarts à l’axe, signés) */
    var NT = G.T.length, vue = new Uint8Array(NT), nbProm = new Uint8Array(NT), listeProm = [], aFaire = new Int32Array(400), nFaire = 0, sP = r.nouveau(), sP2 = r.nouveau(), contactsP = [], assis = {}, listeAssis = [];
    var PT = { t: -1, cote: -1, k: 0, n: 0, pas: 2, P: null };         // la rue en cours de relevé : quelques mètres par image, jamais une rue entière d’un coup
    function gene(x, z, y) { return r.contacts ? r.contacts(x, z, y + 0.4, 0.34, contactsP) > 0 : false; }
    function commencePromenade(t) { vue[t] = 1; PT.t = t; PT.cote = -1; PT.k = 0; PT.n = Math.max(2, Math.round(G.T[t].long / PAS) + 1); PT.pas = G.T[t].long / (PT.n - 1); PT.P = null; }
    function promene(combien) {
      var l, dd, acc, h, P, ok, a, b, x, z, y, f, essai, d, t = PT.t, k;
      while (PT.t >= 0 && combien-- > 0) {
        ok = false; k = PT.k; P = PT.P;
        if (k < PT.n) {
          r.lire(t, k * PT.pas, sP); l = PT.cote > 0 ? sP.ld : sP.lg; acc = PT.cote > 0 ? sP.ad : sP.ag;
          if (!(sP.dr & 1) && acc >= 0.9 && GG.sim.route.trottoir(PT.cote > 0 ? sP.bd : sP.bg, sP.dr)) {
            a = l + 0.55; b = l + acc - 0.30; h = Math.sqrt(sP.tx * sP.tx + sP.tz * sP.tz) || 1;
            for (essai = 0; essai < 4 && !ok; essai++) {             // on contourne bancs, poteaux et jardinières
              f = essai === 0 ? 0.72 : essai === 1 ? 0.25 : essai === 2 ? 0.98 : 0.5; d = Math.max(a, a + (b - a) * f); dd = PT.cote * d;
              x = sP.x - sP.tz / h * dd; z = sP.z + sP.tx / h * dd; y = sP.y + dd * sP.devers;
              r.sol(x, z, y + 0.8, sP2, null);
              ok = sP2.type === 'trottoir' && Math.abs(sP2.y - y) < 0.6 && !gene(x, z, sP2.y);
            }
          }
        }
        if (ok) {
          if (!P) P = PT.P = { t: t, cote: PT.cote, u0: k * PT.pas, pas: PT.pas, n: 0, d: [], b: [], m: [], y: [], x: 0, z: 0, long: 0, nb: 0 };
          P.d.push(d); P.b.push(Math.max(d, b)); P.m.push(l + 0.32); P.y.push(sP2.y); P.n++;
        } else if (P) {
          if (P.n >= 6) { P.long = (P.n - 1) * P.pas; for (a = 0; a < 3; a++) for (b = 1; b < P.n - 1; b++) P.d[b] = Math.max(P.d[b] - 0.12, Math.min(P.d[b] + 0.12, (P.d[b - 1] + P.d[b] * 2 + P.d[b + 1]) / 4)); r.lire(t, P.u0 + P.long / 2, sP); P.x = sP.x; P.z = sP.z; nbProm[t]++; listeProm.push(P); }
          PT.P = null;
        }
        if (++PT.k > PT.n) { PT.k = 0; PT.P = null; PT.cote += 2; if (PT.cote > 1) PT.t = -1; }
      }
    }
    /* un passant sur une promenade : point, à l’abscisse s, décalé de w vers la façade */
    function surTrottoir(P, s, w, q) {
      var f = borne(s / P.pas, 0, P.n - 1), k = Math.min(P.n - 2, f | 0), g = f - k, d = P.d[k] + (P.d[k + 1] - P.d[k]) * g, b = P.b[k] + (P.b[k + 1] - P.b[k]) * g, h;
      d = Math.min(b, Math.max(d + w, Math.max(P.m[k], P.m[k + 1]))); r.lire(P.t, P.u0 + s, sP); d *= P.cote; h = Math.sqrt(sP.tx * sP.tx + sP.tz * sP.tz) || 1;
      q.x = sP.x - sP.tz / h * d; q.z = sP.z + sP.tx / h * d; q.y = P.y[k] + (P.y[k + 1] - P.y[k]) * g; q.cap = sP.cap; q.nx = -sP.tz / h * P.cote; q.nz = sP.tx / h * P.cote; q.place = b - Math.abs(d);
      return q;
    }
    var qP = { x: 0, y: 0, z: 0, cap: 0, nx: 0, nz: 0, place: 0 };
    function passant() { return { actif: false, id: 0, x: 0, y: 0, z: 0, cap: 0, allure: 0, pas: 0, pose: 'marche', habits: 0, taille: 1.7, fondu: 0, P: null, s: 0, w: 0, wv: 0, dir: 1, but: 1.2, pause: 0, humeur: 0, avec: null, efface: false, fixe: false, peur: 0, nx: 0, nz: 0, capV: 0, salue: 0, place: 0, chef: null, cote: 0, bx: 0, bz: 0, siege: null }; }
    for (i = 0; i < NP; i++) c.pietons.push(passant());
    function vetu(p) { p.id = ids++; p.habits = Math.floor(H() * 64); p.taille = 1.55 + 0.32 * H(); p.actif = true; p.efface = false; p.peur = 0; p.wv = 0; p.fondu = 0; p.pas = H() * 3; p.avec = null; p.pause = 0; p.salue = 0; p.siege = null; p.fixe = false; p.allure = 0; p.chef = null; p.cote = 0; }
    function naitPassant(p, dmin, dmax, visible) {
      var q, P, s, d, k, w;
      if (listeAssis.length && H() < 0.35) {                       // quelqu’un à une terrasse, sur un banc
        q = listeAssis[Math.floor(H() * listeAssis.length)]; d = Math.sqrt(Math.pow(q.x - centre.x, 2) + Math.pow(q.z - centre.z, 2));
        if (q.pris || d > dmax || d < dmin || (!visible && d < 85 && !cache(q.x, q.z, q.y, d))) return false;
        vetu(p); p.P = null; p.siege = q; q.pris = true; p.x = p.bx = q.x; p.y = q.y; p.z = p.bz = q.z; p.cap = p.capV = q.cap; p.pose = 'assis'; p.humeur = 9; p.nx = q.nx; p.nz = q.nz; p.w = 0;
        return true;
      }
      if (!listeProm.length) return false;
      P = listeProm[Math.floor(H() * listeProm.length)]; if (P.nb > P.long / 9 + 1 || Math.abs(P.x - centre.x) > dmax + 90 || Math.abs(P.z - centre.z) > dmax + 90) return false;
      s = 1 + H() * (P.long - 2); surTrottoir(P, s, 0, qP); d = Math.sqrt((qP.x - centre.x) * (qP.x - centre.x) + (qP.z - centre.z) * (qP.z - centre.z));
      if (d < dmin || d > dmax || (!visible && d < 85 && !cache(qP.x, qP.z, qP.y, d))) return false;
      for (k = 0; k < NP; k++) { w = c.pietons[k]; if (w.actif && Math.abs(w.x - qP.x) + Math.abs(w.z - qP.z) < 2.2) return false; }
      vetu(p); p.P = P; P.nb++; p.s = s; p.w = p.wv = -0.25 * H() * Math.min(1, qP.place * 2); p.dir = H() < 0.5 ? -1 : 1; p.but = 0.95 + 0.55 * H(); w = H(); p.humeur = w < 0.68 ? 0 : w < 0.80 ? 1 : w < 0.92 ? 2 : 3;
      p.pose = 'marche'; surTrottoir(P, s, p.w, qP); p.cap = p.capV = p.dir > 0 ? qP.cap : qP.cap + 180; p.x = qP.x; p.y = qP.y; p.z = qP.z; p.place = qP.place;
      return true;
    }
    /* on se promène volontiers à deux, côte à côte si le trottoir le permet, l’un derrière l’autre sinon */
    function accompagne(p) {
      var k, q = null, P = p.P, j;
      if (!P || p.siege || H() > 0.42) return false;
      for (k = 0; k < NP && !q; k++) if (!c.pietons[k].actif) q = c.pietons[k];
      if (!q) return false;
      vetu(q); q.P = P; P.nb++; q.chef = p; j = Math.min(P.n - 1, Math.round(p.s / P.pas)); q.cote = P.d[j] + p.w - P.m[j] > 0.62 ? -0.62 : 0; q.humeur = 0; q.but = p.but; q.dir = p.dir; q.fondu = p.fondu; q.pose = 'marche';
      q.s = borne(p.s - (q.cote ? 0.12 : 1.0) * p.dir, 0.6, P.long - 0.6); q.w = q.wv = p.w + q.cote; surTrottoir(P, q.s, q.w, qP); q.x = qP.x; q.y = qP.y; q.z = qP.z; q.place = qP.place; q.cap = p.cap;
      return true;
    }
    function partPassant(p) { if (p.P) p.P.nb--; if (p.siege) p.siege.pris = false; if (p.avec) { p.avec.avec = null; p.avec.pause = Math.min(p.avec.pause, 2); } p.avec = null; p.actif = false; p.fondu = 0; p.P = null; }
    /* distance d’un point au rectangle du joueur, à l’instant k de sa trajectoire */
    function ecartJ(x, z, k) { var dx = x - JX[k], dz = z - JZ[k], a = Math.abs(dx * JFX[k] + dz * JFZ[k]) - J.long / 2, b = Math.abs(dz * JFX[k] - dx * JFZ[k]) - J.large / 2; return a > 0 && b > 0 ? Math.sqrt(a * a + b * b) : Math.max(a, b); }
    /* dans combien de temps le joueur passe-t-il à moins de m mètres de ce point ? (9 : jamais). La trajectoire est lue finement entre deux instants */
    function dansCombien(x, z, m) {
      var k, a, b, j, dx, dz;
      if (!J.la) return 9;
      dx = x - J.x; dz = z - J.z; a = Math.abs(J.v) * 2.1 + J.long + m + 1; if (dx * dx + dz * dz > a * a) return 9;
      b = ecartJ(x, z, 0); if (b < m) return 0;
      for (k = 0; k < NJ - 1; k++) {
        a = b; b = ecartJ(x, z, k + 1);
        if (Math.min(a, b) - Math.abs(J.v) * DTJ * 0.75 > m) continue;
        for (j = 1; j <= 5; j++) { dx = entre(x, z, k, j / 5); if (dx < m) return (k + j / 5) * DTJ; }
      }
      return 9;
    }
    function entre(x, z, k, f) { var dx = x - JX[k] - (JX[k + 1] - JX[k]) * f, dz = z - JZ[k] - (JZ[k + 1] - JZ[k]) * f, a = JFX[k] + (JFX[k + 1] - JFX[k]) * f, b = JFZ[k] + (JFZ[k + 1] - JFZ[k]) * f, u = Math.abs(dx * a + dz * b) - J.long / 2, v = Math.abs(dz * a - dx * b) - J.large / 2; return u > 0 && v > 0 ? Math.sqrt(u * u + v * v) : Math.max(u, v); }
    var MARGEP = 0.30, URGENCE = 0.26;
    function unPassant(p, dt) {
      var P = p.P, d2 = J.la ? (p.x - J.x) * (p.x - J.x) + (p.z - J.z) * (p.z - J.z) : 1e9, t = 9, v = 0, cible, a, m, q, x0 = p.x, z0 = p.z, h = Math.abs(p.y - J.y) < 4;
      p.fondu = p.efface ? Math.max(0, p.fondu - dt / 0.15) : Math.min(1, p.fondu + dt / 0.6);
      if (p.efface && p.fondu <= 0) { partPassant(p); return; }
      if (d2 < 3600 && h && (J.arret < 1.5 || J.trottoir)) t = dansCombien(p.x, p.z, 0.75 + (J.trottoir ? 0.5 : 0));
      /* une trajectoire le menace à moins de six mètres, ou d’une seconde et quart : un pas vers la façade, et il regarde la voiture */
      if (t < (!J.off && J.droit > 0.985 ? 0.9 : 1.25) || (t < 2.1 && Math.abs(J.v) * t < 6)) { p.peur = 1.6; if (p.pose !== 'assis') p.pose = 'recule'; } else if (p.peur > 0) p.peur -= dt;
      if (h && t < URGENCE + dt && J.arret < 1.5 && dansCombien(p.x, p.z, MARGEP) < URGENCE + dt) p.efface = true;                       // dernier recours
      if (J.la && ecartJ(p.x, p.z, 0) < 0.24 && Math.abs(p.y - J.y) < 3) { partPassant(p); return; }      // et de toute façon, jamais touché
      if (p.siege || p.fixe) {
        a = p.peur > 0 ? 0.55 : 0; m = 1.9 * dt; p.w += borne(a - p.w, -m, m); p.x = p.bx + p.nx * p.w; p.z = p.bz + p.nz * p.w;
        if (J.la && ecartJ(p.x, p.z, 0) < 0.24 && Math.abs(p.y - J.y) < 3) { partPassant(p); return; }
        if (p.fixe && p.peur <= 0 && p.pose === 'recule') p.pose = p.pose0;
        return;
      }
      if (p.peur > 0) { cible = 1; if (p.avec) { p.avec = null; } } else {
        cible = p.wv;
        if (p.pose === 'recule') { p.pose = 'arret'; p.pause = 0.8 + H(); if (d2 < 400 && Math.abs(J.v) < 2) { p.pose = 'salue'; p.pause = 1.6; } }
        if (p.chef && (!p.chef.actif || p.chef.P !== P || p.chef.peur > 0)) p.chef = null;
        if (p.chef) {                                               // il règle son pas sur l’autre
          q = p.chef; p.dir = q.dir; p.wv = q.wv + p.cote; a = (q.s - p.s) * q.dir - (p.cote ? 0.12 : 1.0); v = borne(q.allure + a * 0.9, 0, 2.2); p.pose = q.pose === 'marche' || q.allure > 0.3 ? 'marche' : q.pose === 'telephone' ? 'arret' : q.pose === 'recule' ? 'arret' : q.pose;
        } else if (p.pause > 0) {
          p.pause -= dt; if (p.pause <= 0) { p.pose = 'marche'; p.avec = null; if (H() < 0.3) p.dir = -p.dir; }
        } else {
          v = p.but * (pluie > 0.4 ? 1.25 : 1);
          if (H() < dt * (p.humeur === 0 ? 0.012 : 0.05)) { p.pause = 3 + 9 * H(); p.pose = p.humeur === 1 ? 'telephone' : p.humeur === 3 && p.place < 0.5 ? 'accoude' : 'arret'; }
          else if (d2 < 260 && d2 > 16 && J.v < 1.5 && J.arret > 1.5 && p.salue < T && H() < dt * 0.7) { p.salue = T + 40; p.pause = 2.2; p.pose = 'salue'; }        // il vous laisse passer : il attend et salue
        }
      }
      m = (p.peur > 0 ? 1.7 : 0.5) * dt; a = p.w; p.w += borne(cible - p.w, -m, m); if (p.w - a > p.place) p.w = a + Math.max(0, p.place);
      p.allure += borne(v - p.allure, -3 * dt, 2 * dt);
      p.s += p.allure * p.dir * dt; p.pas += p.allure * dt;
      if (p.s < 0.6 || p.s > P.long - 0.6) { p.s = borne(p.s, 0.6, P.long - 0.6); p.dir = p.s < 1 ? 1 : -1; p.allure = 0; }
      surTrottoir(P, p.s, p.w, qP); p.x = qP.x; p.y = qP.y; p.z = qP.z; p.place = qP.place;
      if (h && d2 < 60 && J.arret > 1 && p.allure > 0 && (a = ecartJ(p.x, p.z, 0)) < 0.5 && a < ecartJ(x0, z0, 0)) {      // une voiture arrêtée sur son chemin : il fait demi-tour
        p.s -= p.allure * p.dir * dt; p.dir = -p.dir; p.allure = 0; p.x = x0; p.z = z0; p.chef = null; p.avec = null;
      }
      /* où il regarde */
      if (p.pose === 'recule' || p.pose === 'salue') a = Math.atan2(J.x - p.x, p.z - J.z) * DEG;
      else if (p.pose === 'accoude') a = Math.atan2(qP.nx, -qP.nz) * DEG;
      else if (p.avec) a = Math.atan2(p.avec.x - p.x, p.z - p.avec.z) * DEG;
      else a = p.dir > 0 ? qP.cap : qP.cap + 180;
      a = ((a - p.cap) % 360 + 540) % 360 - 180; m = 260 * dt; p.cap = (p.cap + borne(a, -m, m) + 360) % 360;
      if (p.pas - p.pas !== 0) p.pas = 0;
      p.nx = qP.nx; p.nz = qP.nz;
      if (J.la && ecartJ(p.x, p.z, 0) < 0.24 && Math.abs(p.y - J.y) < 3) partPassant(p);
    }
    var hP = 0, iP = 0;
    function passants(dt) {
      var k, p, q, n = 0, voulu, d, tour, t, premierP = c.temps <= dt + 1e-9;
      /* on repère les trottoirs des alentours, une rue à la fois */
      if ((hP -= dt) <= 0) {
        hP = 0.25;
        for (k = 0, n = 0; k < listeProm.length; k++) { q = listeProm[k]; if (!q.nb && Math.abs(q.x - centre.x) + Math.abs(q.z - centre.z) > 1100) { if (!--nbProm[q.t]) vue[q.t] = 0; } else listeProm[n++] = q; }
        listeProm.length = n; n = 0;
        ruesPres();
      }
      for (tour = 0; tour < (premierP ? 60 : 1) && (PT.t >= 0 || nFaire); tour++) { if (PT.t < 0) { t = aFaire[--nFaire]; if (vue[t]) continue; commencePromenade(t); } promene(premierP ? 1e6 : 14); }
      voulu = ferme && !listeAssis.length ? 0 : Math.round(NP * densP * selonHeure(FP, heure) * (1 - 0.65 * pluie) * borne((kmTrottoir() + listeAssis.length * 0.03) / 0.22, 0, 1));
      for (k = 0; k < NP; k++) {
        p = c.pietons[k]; if (!p.actif) continue;
        unPassant(p, dt); if (!p.actif) continue;
        n++; if (p.fixe) continue;
        d = Math.sqrt((p.x - centre.x) * (p.x - centre.x) + (p.z - centre.z) * (p.z - centre.z));
        if (d > 185 || (d > 60 && n > voulu && cache(p.x, p.z, p.y, d)) || (d > 45 && J.la && J.v > 3 && (p.x - J.x) * J.fx + (p.z - J.z) * J.fz < -0.6 * d)) partPassant(p);
      }
      st.pietons = n;
      if (n < voulu) for (tour = 0; tour < (premierP ? 400 : 2) && n < voulu; tour++) { iP = (iP + 1) % NP; p = c.pietons[iP]; if (p.actif) continue; if (naitPassant(p, premierP ? 14 : 30, 165, premierP)) { n++; if (premierP) p.fondu = 1; if (n < voulu && accompagne(p)) n++; } }
      /* deux personnes qui se croisent s’arrêtent parfois pour parler */
      iP = (iP + 1) % NP; p = c.pietons[iP];
      if (p.actif && p.P && p.pose === 'marche' && !p.avec && !p.chef) for (k = 0; k < NP; k++) { q = c.pietons[k]; if (q === p || !q.actif || q.P !== p.P || q.pose !== 'marche' || q.avec || q.chef || Math.abs(q.s - p.s) > 1.5 || Math.abs(q.s - p.s) < 0.7 || H() > 0.04) continue; p.avec = q; q.avec = p; p.pose = q.pose = 'parle'; p.pause = q.pause = 12 + 20 * H(); }
    }
    function kmTrottoir() { var s = 0, k, q; for (k = 0; k < listeProm.length; k++) { q = listeProm[k]; if (Math.abs(q.x - centre.x) < 170 && Math.abs(q.z - centre.z) < 170) s += q.long; } return s / 1000; }
    var rues = G.rues;
    function ruesPres() {                                          // rues des alentours, toutes classes, par carrés de 160 m ; les plus proches à la fin
      var a, b, t, k, x = Math.floor(centre.x / 160), z = Math.floor(centre.z / 160), q;
      nFaire = 0;
      for (a = 2; a >= 0; a--) for (b = -a; b <= a; b++) for (k = -a; k <= a; k++) { if (Math.max(Math.abs(b), Math.abs(k)) !== a) continue; q = carre(rues, x + b, z + k); if (q) for (t = 0; t < q.length; t++) if (!vue[q[t]] && nFaire < 400) aFaire[nFaire++] = q[t]; }
    }
    /* terrasses et bancs d’un secteur (paquet b) : ot 12 table et parasol, 3 banc */
    function poserGens(cle, B) {
      var k, q = cle.split('_'), I = r.index, x, z, y, cap, l = [], j, a, S = I.secteur;
      if (!B || !B.ot || assis[cle]) return;
      for (k = 0; k < B.ot.length; k++) {
        if (B.ot[k] !== 12 && B.ot[k] !== 3) continue;
        for (j = 0; j < (B.ot[k] === 12 ? 2 : 1); j++) {
          cap = B.oc[k] * 360 / 256; a = (cap + (B.ot[k] === 12 ? 90 + 180 * j : 0)) * RAD; x = I.zone.x0 + q[0] * S + B.ox[k] / 32; z = I.zone.z0 + q[1] * S + B.oz[k] / 32; y = B.oy[k] * 0.05 - 20;
          if (B.ot[k] === 12) { x += Math.sin(a) * 0.62; z -= Math.cos(a) * 0.62; }
          if (!horsChaussee(x, z, y, 0.4)) continue;
          l.push({ cle: cle, x: x, y: y, z: z, cap: B.ot[k] === 12 ? (cap + 270 + 180 * j) % 360 : cap, nx: B.ot[k] === 12 ? 0 : -Math.sin(cap * RAD), nz: B.ot[k] === 12 ? 0 : Math.cos(cap * RAD), pris: false });
        }
      }
      assis[cle] = l; listeAssis = listeAssis.concat(l);
    }
    function retirerGens(cle) { var k; if (!assis[cle]) return; for (k = 0; k < NP; k++) if (c.pietons[k].siege && c.pietons[k].siege.cle === cle) partPassant(c.pietons[k]); listeAssis = listeAssis.filter(function (q) { return q.cle !== cle; }); delete assis[cle]; }
    function horsChaussee(x, z, y, m) {
      var k, q;
      for (k = 0; k < 5; k++) { r.sol(x + (k === 1 ? m : k === 2 ? -m : 0), z + (k === 3 ? m : k === 4 ? -m : 0), y + 0.8, sP2, null); q = sP2.type; if (q === 'chaussee' || q === 'marquage' || q === 'paves' || q === 'eau') return false; }
      return true;
    }

    /* ================================================================== ce que la conduite et le jeu lisent */

    function mobiles(x, z, y, rayon, liste) {
      var n = 0, k, V, d;
      for (k = 0; k < NA; k++) { V = c.autos[k]; if (!V.actif || V.fondu < 0.3) continue; d = rayon + V.long / 2 + 0.3; if ((V.x - x) * (V.x - x) + (V.z - z) * (V.z - z) < d * d && Math.abs(V.y - y) < 4) liste[n++] = V; }
      return n;
    }
    /* qui est devant le joueur ? son couloir : d’abord là où il va vraiment (cap tournant constant), puis la route, au même endroit de la voie */
    var DEV = { distance: 0, vitesse: 0, genre: 'auto', id: 0, bord: 9 }, mK = 0, eK = 0, KX = new Float64Array(64), KZ = new Float64Array(64), KTX = new Float64Array(64), KTZ = new Float64Array(64), KY = new Float64Array(64), nk = 0, nT = 0, rE = 0, sK = { x: 0, y: 0, z: 0, tx: 0, tz: 0 };
    function couloirJoueur(portee, suite) {                        // suite : combien de secondes de cap tournant avant de suivre la route
      var V = Math.abs(J.v), k, n1, t, f, j, s, code = J.code, A, e, n = Math.min(63, Math.ceil(portee / 1.5)), dx, dz, h = Math.sin(J.courbe * 1.5), q, tour, L, c = Math.cos(J.courbe * 1.5), x = J.x, z = J.z, f1 = J.fx, f2 = J.fz;
      nk = eK = 0;
      n1 = nT = Math.min(n, Math.ceil(Math.max(V * suite, 5 * suite) / 1.5));
      for (k = 0; k <= n1; k++) { t = V > 0.5 ? k * 1.5 / V : 0; f = Math.min(t / DTJ, NJ - 1.001); j = f | 0; f -= j; if (V > 0.5) { KX[k] = JX[j] + (JX[j + 1] - JX[j]) * f; KZ[k] = JZ[j] + (JZ[j + 1] - JZ[j]) * f; } else { KX[k] = x; KZ[k] = z; x += f1 * 1.5; z += f2 * 1.5; q = f1 * c - f2 * h; f2 = f1 * h + f2 * c; f1 = q; } KY[k] = J.y; nk++; }      // à l’arrêt, là où pointent ses roues : dans une épingle, celui qui monte n’est pas devant lui
      if (code >= 0 && J.droit > 0.86 && !J.off) {
        A = code < G.T.length * 2 ? G.arcDe(code) : null; s = (code & 1) ? A.long - J.s.u : J.s.u; s += nk * 1.5; G.pose(A, s - nk * 1.5, sK); e = eK = (J.z - sK.z) * sK.tx - (J.x - sK.x) * sK.tz;        // son écart au milieu de la voie
        for (k = nk, tour = 0; k <= n; k++, s += 1.5) {
          while (s > A.long && tour < 6) {
            tour++; L = -1; if (pJoueur) { q = pJoueur.codes.indexOf(code); if (q >= 0 && q + 1 < pJoueur.codes.length) L = pJoueur.codes[q + 1]; }
            if (L < 0) L = G.prolonge(code); if (L < 0) { A = null; break; }
            s -= A.long; code = L; A = G.arcDe(code);
          }
          if (!A) break;
          G.pose(A, s, sK); KX[k] = sK.x - sK.tz * e; KZ[k] = sK.z + sK.tx * e; KY[k] = sK.y; nk++;
        }
      }
      for (k = 0; k < nk; k++) { j = Math.min(k, nk - 2); if (j < 0) { KTX[k] = J.fx; KTZ[k] = J.fz; continue; } dx = KX[j + 1] - KX[j]; dz = KZ[j + 1] - KZ[j]; h = Math.sqrt(dx * dx + dz * dz); KTX[k] = h > 0.01 ? dx / h : J.fx; KTZ[k] = h > 0.01 ? dz / h : J.fz; }
    }
    function vise2(x, z, y, demi, long, flanc) {                   // m le long du couloir jusqu’à ce point, ou −1 s’il n’y est pas ; flanc : ce que l’on retire à la largeur du couloir pour qui est à côté, derrière le pare-chocs
      var k, m = 1e9, kk = 0, a, b;
      for (k = 0; k < nk; k++) { a = x - KX[k]; b = z - KZ[k]; a = a * a + b * b; if (a < m) { m = a; kk = k; } }
      if (m > 25 || Math.abs(y - KY[kk]) > 3) return -1;
      a = (x - KX[kk]) * KTX[kk] + (z - KZ[kk]) * KTZ[kk]; b = Math.abs((z - KZ[kk]) * KTX[kk] - (x - KX[kk]) * KTZ[kk]);
      if (b > demi) return -1;
      a += kk * 1.5 - J.long / 2 - long; rK = kk; rE = b; mK = demi - b;
      return a < -J.long * 0.8 || a < 0 && mK < (flanc || 0) ? -1 : Math.max(0, a);
    }
    /* Ceux qui arrivent en face roulent de leur côté : on les croise, on ne s’arrête pas pour eux. Ils ne comptent que si l’on va vraiment se toucher, lui en avançant de son
       pas et nous du nôtre, dans les 1,25 s qui viennent, et pas seulement le temps d’une image où les roues sont tournées vers eux */
    function croise(V, a) {
      var t, q, f = V.long / 2 - V.large / 2, m = 9;
      if (!V.velo && a <= 14 && V.face && V.face.joueur && (V.v < 1.5 || Math.abs(J.v) < 1.5)) return false;                  // l’un des deux arrêté, l’autre au milieu : un vrai obstacle, l’aide s’arrête et l’autre recule
      for (t = 0; t < 1.25 && m > 0; t += 0.1) for (q = -1; q <= 1; q++) m = Math.min(m, ecartJinter(V.x + V.fx * (q * f + V.v * t), V.z + V.fz * (q * f + V.v * t), t) - V.large / 2);
      if (V.velo && rK > nT && rE < (V.large + J.large) / 2 && a < (Math.abs(J.v) + V.v) * 2.4) m = 0;     // plus loin, il est en plein sur notre ligne, le long de la route : on roule de son côté
      if (m > 0) return true;
      if (T - V.viseA > 0.3) V.viseDe = T; V.viseA = T;                                             // 0,3 s : même à cinq images par seconde
      return T - V.viseDe < 0.15 || !V.velo && a > 14;                                              // une auto, encore loin, va se ranger
    }
    /* La rue est trop étroite pour deux, et il vient de décider de s’arrêter pour nous : voilà où il sera arrêté. Sans cela, l’aide attendait qu’il ne bouge plus, à quinze mètres :
       trop tard pour qui tient les gaz. Là où l’on peut se croiser, il ne compte jamais de si loin */
    function barre(V, a) {
      if (V.velo || T - V.cedeJ > 1.2 || mK < 0.25) return -1;
      a = Math.max(0, a - V.v * V.v / 14); if (a > Math.max(14, J.v * J.v / 9)) return -1;
      sur(V, V.S - V.long / 2, o1); sur(V, V.S + V.long / 2, o2); return Math.min(o1.md + o1.mg, o2.md + o2.mg) < V.large + J.large + 0.8 ? a : -1;
    }
    function devant(v, portee) {
      var k, V, p, m = 1e9, a, q, f, cs, t, court = false, w;
      portee = Math.min(90, portee || 70);
      if (!J.la) return null;
      couloirJoueur(portee, 1);
      for (k = 0; k < tous.length; k++) {
        V = tous[k]; if (!V.actif || V.efface || (V.x - J.x) * (V.x - J.x) + (V.z - J.z) * (V.z - J.z) > (portee + 12) * (portee + 12)) continue;
        for (w = 0, q = -1; q <= 1; q++) {
          f = q * (V.long / 2 - V.large / 2); a = vise2(V.x + V.fx * f, V.z + V.fz * f, V.y, (V.large + J.large) / 2 + (V.velo ? 0.45 : 0.08), V.large / 2, V.velo ? 0.35 : 0.12);      // celui qui est contre la portière n’est pas devant : il attend que l’on parte, on ne va pas l’attendre aussi
          if (a >= 0) { w = Math.max(w, mK); if (DEV.id === V.id && m < 1e9) DEV.bord = w; }
          if (a < 0 || a >= m || a > portee) continue;
          cs = V.fx * KTX[rK] + V.fz * KTZ[rK]; if (cs < -0.3 && (t = barre(V, a)) >= 0) a = Math.min(a, t); else if (cs < -0.3 && (!V.velo && Math.abs(J.v) < 2 && V.v < 2 && mK < Math.min(-eK, 0.15 * a) || (V.velo || V.v > 0.3 ? croise(V, a) : a > Math.max(14, J.v * J.v / 14)))) continue;      // en face : presque arrêtés tous deux, et le joueur a la place de revenir dans sa voie ; ou bien on se croise. Une auto arrêtée nez à nez, ou qui recule devant nous : un obstacle comme un autre
          m = a; DEV.distance = a; DEV.vitesse = Math.max(0, V.v * cs); DEV.genre = V.velo ? 'cycliste' : 'auto'; DEV.id = V.id; DEV.bord = w;
        }
      }
      for (k = 0; k < NP; k++) {                                    // une personne : seulement si l’on va vraiment vers elle
        p = c.pietons[k]; if (!p.actif || p.efface || Math.abs(p.x - J.x) > 45 || Math.abs(p.z - J.z) > 45 || Math.abs(p.y - J.y) > 4 || (p.x - J.x) * J.fx + (p.z - J.z) * J.fz < J.long / 2 - 0.4) continue;
        if (Math.abs(J.v) < 1.5 && Math.abs((p.z - J.z) * J.fx - (p.x - J.x) * J.fz) > J.large / 2 + 0.2) continue;      // à l’arrêt, à côté du capot : il ne gêne pas
        t = dansCombien(p.x, p.z, 0.45); if (t > (J.off || J.droit < 0.96 ? 2.0 : 1.3)) continue;
        if (!J.off && J.droit > 0.985 && t > 0.6) { if (!court) { court = true; couloirJoueur(portee, 0.45); } if (vise2(p.x, p.z, p.y, J.large / 2 + 0.5, 0.25) < 0) continue; }      // il suit sa voie, et c’est la route qui tourne
        a = Math.max(0, Math.abs(J.v) * t);
        if (a < m) { m = a; DEV.distance = a; DEV.vitesse = 0; DEV.genre = 'pieton'; DEV.id = p.id; DEV.bord = 9; }
      }
      return m < 1e9 ? DEV : null;
    }

    /* ---------- ce que le joueur a fait aux autres ---------- */
    var tTrottoir = -9;
    function observe(dt) {
      var k, V, dx, dz, a, b, e, g, p;
      if (!J.la) return;
      for (k = 0; k < tous.length; k++) {
        V = tous[k]; if (!V.actif) continue;
        dx = V.x - J.x; dz = V.z - J.z; if (dx * dx + dz * dz > 900 || Math.abs(V.y - J.y) > 3) { V.devantJ = false; continue; }
        a = dx * J.fx + dz * J.fz; b = dz * J.fx - dx * J.fz; g = (V.long + J.long) / 2;
        e = Math.abs(b) - (V.large + J.large) / 2;
        if (V.fx * J.fx + V.fz * J.fz > 0.6 && !V.range && !(V.choc > 0)) {
          if (a > g) { V.devantJ = true; V.ecMin = 9; } else if (a > -g) { V.ecMin = Math.min(V.ecMin, e); } else if (V.devantJ) {
            V.devantJ = false;
            if (Math.abs(b) < 6 && J.v > V.v + 0.3 && J.v > 1) { p = dis('depasse', V); if (p) { p.ecart = Math.max(0, V.ecMin); p.propre = V.ecMin > (V.velo ? ((J.tr & 4) || J.limite < 14 ? 1 : 1.5) : 0.6) && T - derniereGene > 4 && J.v < J.limite + 2.5; } }
          }
        } else if (a < -g) V.devantJ = false;
        if (J.v > 1 && Math.abs(a) < g && e < 0.28 && e > 0 && Math.sqrt(Math.pow(J.vx - V.vx, 2) + Math.pow(J.vz - V.vz, 2)) > 4 && T - V.frole > 4) { V.frole = T; p = dis('frole', V); if (p) p.ecart = e; }
        if (T === V.gene) derniereGene = T;
      }
      if (J.trottoir && J.v > 0.5 && T - tTrottoir > 5) for (k = 0; k < NP; k++) { p = c.pietons[k]; if (p.actif && (p.x - J.x) * (p.x - J.x) + (p.z - J.z) * (p.z - J.z) < 100) { tTrottoir = T; dis('trottoir', null); break; } }
    }
    var derniereGene = -9;
    /* le cycliste que le joueur menace : il serre à droite ; au tout dernier moment, il s’efface */
    function veilleVelo(V, dt) {
      var t, q, k, f, m = 0.30 + Math.min(MARGEP, 0.10 + 0.1 * Math.abs(J.v));      // le long d’une voiture arrêtée, il se glisse de plus près
      if (!J.la || distJ(V) > Math.abs(J.v) * 2.2 + 8) return;
      for (t = 9, k = 1, q = -1; q <= 1; q++) { f = q * 0.6; k = dansCombien(V.x + V.fx * f, V.z + V.fz * f, 0.30 + MARGEP); t = Math.min(t, k > 8 ? 9 : k); }
      if (t < 1.6) { V.ev = Math.max(V.ev, placeDroiteIci(V)); V.urgT = 0; }
      /* sa vitesse propre compte : on relit la même chose dans son repère */
      for (q = -1; q <= 1 && !V.efface; q++) for (k = 0; k <= 3; k++) {
        f = k * 0.1; if (ecartJinter(V.x + V.fx * (q * 0.6 + V.v * f), V.z + V.fz * (q * 0.6 + V.v * f), f) < m) { V.efface = true; break; }
      }
      for (q = -1, f = 9; q <= 1; q++) f = Math.min(f, ecartJ(V.x + V.fx * q * 0.75, V.z + V.fz * q * 0.75, 0));
      if ((V.efface && V.fondu <= 0) || ((f < V.large / 2 + 0.06 || recouvre(J, V, 0.05) > 0) && Math.abs(V.y - J.y) < 3)) libere(V);      // jamais touché, quoi qu’il arrive
    }
    function ecartJinter(x, z, t) { var f = t / DTJ, k = Math.min(NJ - 2, f | 0); return entre(x, z, k, f - k); }

    /* ================================================================== une image */

    function corpsDe() {
      var k, V, a, W, q, x = J.x, z = J.z, l = 0;
      nc = 0; if (J.la) corps[nc++] = J;
      J.tete = J.queue = 0; for (k = 0; k < NA; k++) if (c.autos[k].actif && c.autos[k].P && c.autos[k].mode === 'ecart') { J.tete = Math.max(J.tete, c.autos[k].ecart + 8); J.queue = Math.max(J.queue, 8 - c.autos[k].ecart); }      // l’ouvreur et le cortège passent avec le joueur
      for (k = 0; k < tous.length; k++) if (tous[k].actif && !tous[k].efface) corps[nc++] = tous[k];
      if (autres) for (k = 0; k < autres.length && k < EXT.length; k++) {
        a = autres[k]; if (!a || a.actif === false) continue;
        W = EXT[k]; V = a.cap * RAD; W.fx = Math.sin(V); W.fz = -Math.cos(V); W.x = a.x; W.y = a.y; W.z = a.z; W.v = nb(a.v, 0); W.long = nb(a.long, 4.4); W.large = nb(a.large, 1.8); W.velo = a.genre === 'velo'; W.warnings = !!a.warnings || W.v < 0.2; W.range = W.v < 0.2; W.vx = W.fx * W.v; W.vz = W.fz * W.v; corps[nc++] = W;
        if (a.role === 'convoi') { l += Math.sqrt((a.x - x) * (a.x - x) + (a.z - z) * (a.z - z)); x = a.x; z = a.z; J.queue = Math.max(J.queue, l + W.long / 2); }      // les voitures de la noce, l’une derrière l’autre
        else if (!W.velo && a.role !== 'croise') { V = (a.x - J.x) * J.fx + (a.z - J.z) * J.fz; if (V > 0 && V < 60) J.tete = Math.max(J.tete, V + W.long / 2); }
      }
      for (k = 1; k < G.anneaux.length; k++) G.anneaux[k].nb = 0;
      for (k = 0; k < tous.length; k++) {                          // qui est dans quel giratoire, ou s’y engage
        V = tous[k]; if (!V.actif || !V.np) continue;
        W = V.pa[V.ip]; q = W.anneau ? W.id : W.code === -1 && V.ip < V.np - 1 && V.pa[V.ip + 1].anneau ? V.pa[V.ip + 1].id : 0;
        for (a = 0; a < 4 && !q; a++) if (V.en[a] && arcs[V.en[a].d].anneau) q = arcs[V.en[a].d].id;
        if (q) G.anneaux[q].nb++;
      }
    }
    var EXT = []; for (i = 0; i < 16; i++) EXT.push({ id: -2 - i, fx: 0, fz: -1, x: 0, y: 0, z: 0, v: 0, vx: 0, vz: 0, long: 4, large: 1.8, velo: false, warnings: false, range: false });
    function image(dt, v, phares) {
      var k, V;
      T += dt; c.temps = T;
      joueur(v, dt, phares); if (J.la && pJoueur) qJoueur(pJoueur);      // à chaque pas : passé une épingle, on ne le cherche pas sur l’autre branche
      sonChemin(); virages();
      if (J.la) { centre.x = J.x; centre.z = J.z; } else { centre.x = cam.x; centre.z = cam.z; }
      corpsDe(); peuple(dt); corpsDe();
      for (k = 0; k < tous.length; k++) {
        V = tous[k]; if (!V.actif) continue;
        if (V.efface && V.fondu === 1 && (V.velo ? seRange(V) : degage(V))) V.efface = false;
        if (V.velo) veilleVelo(V, dt);
        if (!V.actif || V.efface) { if (V.actif) humeur(V, dt); continue; }
        if ((V.tour -= dt) <= 0) { V.tour += 0.1; if (V.tour < 0) V.tour = 0; voir(V); }
        menace(V); conduit(V, dt);
      }
      for (k = 0; k < tous.length; k++) { V = tous[k]; if (!V.actif || V.efface) continue; avance(V, dt); sur(V, V.S, o1); humeur(V, dt); }
      passants(dt); observe(dt);
    }
    c.maj = function (dt, v, p) {
      var q = p && p.camera, n, k;
      nuit = p ? nb(+p.nuit, nuit) : nuit; pluie = p ? nb(+p.pluie, pluie) : pluie; autres = p && p.autres || null; pJoueur = p && p.parcours || null; gare = p ? p.repos : undefined;
      if (q) { cam.la = true; cam.x = q.x; cam.z = q.z; cam.y = nb(q.y, v ? v.y : 0); n = Math.sqrt(q.dx * q.dx + q.dz * q.dz) || 1; cam.dx = q.dx / n; cam.dz = q.dz / n; } else if (v) { cam.la = true; cam.x = v.x; cam.z = v.z; cam.y = nb(v.y, 0); cam.dx = Math.sin(v.cap * RAD); cam.dz = -Math.cos(v.cap * RAD); }
      dt = borne(nb(dt, 0), 0, 0.25); if (!dt) return c;
      n = Math.ceil(dt / 0.05); for (k = 0; k < n; k++) image(dt / n, v, p ? p.phares : undefined);
      return c;
    };
    c.mobiles = mobiles; c.devant = devant;
    c.libre = function (x, z, y, rayon) {
      var k, W, d;
      for (k = 0; k < tous.length; k++) { W = tous[k]; if (!W.actif || (y !== undefined && y !== null && Math.abs(W.y - y) > 4)) continue; d = rayon + W.long / 2; if ((W.x - x) * (W.x - x) + (W.z - z) * (W.z - z) < d * d) return false; }
      for (k = 0; k < NP; k++) { W = c.pietons[k]; if (W.actif && (W.x - x) * (W.x - x) + (W.z - z) * (W.z - z) < (rayon + 0.4) * (rayon + 0.4)) return false; }
      return true;
    };
    c.feu = function (n, code) {
      var m, k, q;
      for (k = 0; k < G.feux.length; k++) { m = G.feux[k]; for (q = 0; q < m.arrivees.length; q++) if (m.arrivees[q].noeud === n && (code === undefined || m.arrivees[q].code === code)) return couleur(m, code === undefined ? 0 : m.arrivees[q].axe); }
      return 'vert';
    };
    var FX = new Int32Array(1024), FZ = new Int32Array(1024), FC = new Int16Array(1024), FM = [], FA2 = new Uint8Array(1024);
    for (i = 0; i < 1024; i++) FM.push(null);
    c.feuEn = function (x, z, cap) {                                // le poteau posé là, qui regarde vers « cap » (le conducteur arrive en face)
      var kx = Math.round(x * 2), kz = Math.round(z * 2), kc = Math.round(cap), h = (Math.imul(kx, 73856093) ^ Math.imul(kz, 19349663) ^ kc) & 1023, k, q, m, a, d, best = 400, f = null, axe = 0, n = 0;
      while (FM[h] && n++ < 1000 && !(FX[h] === kx && FZ[h] === kz && FC[h] === kc)) h = (h + 1) & 1023;
      if (!FM[h] || n >= 1000) {                                    // première fois : la rue la plus proche qui arrive face à lui
        for (k = 0; k < G.feux.length; k++) { m = G.feux[k]; for (q = 0; q < m.arrivees.length; q++) { a = m.arrivees[q]; d = (a.x - x) * (a.x - x) + (a.z - z) * (a.z - z); if (d < best && Math.abs(((a.cap + 180 - cap) % 360 + 540) % 360 - 180) < 50) { best = d; f = m; axe = a.axe; } } }
        FX[h] = kx; FZ[h] = kz; FC[h] = kc; FM[h] = f || SANSFEU; FA2[h] = axe;
      }
      return FM[h] === SANSFEU ? 'vert' : couleur(FM[h], FA2[h]);
    };
    var SANSFEU = { decale: 0 };
    c.klaxon = function (x, z) {                                    // on se range un peu, on se retourne ; personne n’est effrayé
      var k, V, d;
      for (k = 0; k < NA; k++) { V = c.autos[k]; if (!V.actif || V.P) continue; d = Math.sqrt((V.x - x) * (V.x - x) + (V.z - z) * (V.z - z)); if (d < 35 && (V.x - x) * J.fx + (V.z - z) * J.fz > 0 && V.fx * J.fx + V.fz * J.fz > 0.6) V.colle = Math.max(V.colle, 7); }
    };
    c.fermer = function (b) { ferme = b !== false; premier = false; hC = 0; for (var k = 0; k < tous.length; k++) if (tous[k].actif && !tous[k].P) { if (ferme) { tous[k].sort = true; tous[k].range = tous[k].v < 6; } else tous[k].range = tous[k].sort = false; } };
    c.densite = function (d) { if (d !== undefined) dens = borne(nb(d, 0), 0, 1); hC = 0; return dens; };
    c.pietonsPart = function (d) { if (d !== undefined) densP = borne(nb(d, 0), 0, 1); return densP; };
    c.cyclistesPart = function (d) { if (d !== undefined) densV = borne(nb(d, 0), 0, 1); hC = 0; return densV; };
    c.heure = function (h) { if (h !== undefined) heure = nb(h, 11); hC = 0; return heure; };
    c.vider = function () { var k; for (k = 0; k < tous.length; k++) if (tous[k].actif && !tous[k].P) libere(tous[k]); for (k = 0; k < NP; k++) if (c.pietons[k].actif && !c.pietons[k].fixe) partPassant(c.pietons[k]); premier = true; hC = 0; };
    c.poser = poserGens; c.retirer = retirerGens;
    c.ajouter = function (a) {
      var k, V = null, P = a.parcours, A, g, q;
      if (!P) return null;
      for (k = 0; k < NA && !V; k++) if (!c.autos[k].actif) V = c.autos[k];
      if (!V) { q = -1; for (k = 0; k < NA; k++) { g = c.autos[k]; if (g.P) continue; A = J.la ? distJ(g) : 1; if (A > q) { q = A; V = g; } } if (!V) return null; libere(V); }
      g = GENRES[a.genre] ? a.genre : AUSSI[a.genre] || 'compacte'; habille(V, g);
      A = arcDuParcours(P); V.P = P; V.role = a.role || 'gene'; if (a.teinte !== undefined) V.teinte = a.teinte; V.decale = nb(a.decale, 0); V.ecart = nb(a.ecart, V.role === 'convoi' ? -8 : 30); V.serre = V.role === 'convoi' ? 0.85 : 1.1; V.zele = 1; V.acc = 2.2;
      empile(V, A, 0, A.long); V.S = borne(nb(a.q, 5), V.emp / 2 + 0.5, A.long - 1); V.q = V.S; V.v = nb(a.vitesse, 0); V.vp = V.v; V.mode = a.role === 'gene' || a.role === 'camera' ? 'vitesse' : 'ecart'; V.fondu = 1;
      if (V.role === 'camera' || V.mode === 'vitesse') V.vp = V.v;
      V.e = V.eb = V.ev = V.decale; V.ip = 0; place(V); st.crees++;
      return V;
    };
    c.personne = function (a) {
      var k, p = null, y = nb(a.y, NaN);
      if (y !== y) { r.proche(a.x, a.z, undefined, sP, {}); y = sP.y; }
      if (!horsChaussee(a.x, a.z, y, 0.3)) return null;
      for (k = 0; k < NP && !p; k++) if (!c.pietons[k].actif) p = c.pietons[k];
      if (!p) { for (k = 0; k < NP; k++) if (!c.pietons[k].fixe) p = c.pietons[k]; if (!p) return null; partPassant(p); }
      vetu(p); p.fixe = true; r.sol(a.x, a.z, y + 0.8, sP2, null); p.x = p.bx = a.x; p.z = p.bz = a.z; p.y = sP2.y; p.cap = nb(a.cap, 0); p.pose = p.pose0 = a.pose || 'arret'; if (a.habits !== undefined) p.habits = a.habits; p.w = 0; p.fondu = 1;
      var s = r.proche(a.x, a.z, p.y, sP, {}); if (s) { k = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1; k = (s.d > 0 ? 1 : -1) / k; p.nx = -s.tz * k; p.nz = s.tx * k; } else p.nx = p.nz = 0;
      p.retirer = function () { if (p.fixe && p.actif) partPassant(p); p.fixe = false; };
      return p;
    };
    c.stats = function () { st.km = G.km; st.voulus = voulus; st.promenades = listeProm.length; return st; };
    c._voies = G; c._joueur = J;                                    // pour les tests
    c._naitre = function (genre, code, s) { var k, l = genre === 'velo' ? c.cyclistes : c.autos; for (k = 0; k < l.length; k++) if (!l[k].actif) { apparait(l[k], genre, code, s); return l[k]; } return null; };
    return c;
  }

  var trafic = { creer: creer, GENRES: GENRES, AUTOS: AUTOS, POSES: POSES, _voies: voies };
  GG.sim.trafic = trafic;
  if (typeof module !== 'undefined' && module.exports) module.exports = trafic;
})(typeof self !== 'undefined' ? self : globalThis);
