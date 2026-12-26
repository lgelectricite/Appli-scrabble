/*
 * GGgames — Ciel d’Azur : le temps qu’il fait (docs/JEUX-3D.md, § 11.3). Pur calcul, plus une lecture réseau facultative.
 *
 *   var t = GG.sim.meteo.creer({ graine, type, options, monde })
 *        type     voir GG.sim.meteo.TYPES ; sans type, il se déduit des options (une météo de mission suffit : { nuages, base, vent… })
 *        options  { nuages, base, visibilite, vent:{de, force, rafales}, pluie, houle        remplacent les valeurs du type
 *                   temperature (°C au sol), iso0 (m), humidite 0..1,
 *                   piste:{x, z, cap}                                      seuil d’atterrissage : repère des rafales ci-dessous
 *                   rafales:[{ avant (m avant le seuil) | x, z ; cote, force (m/s), rayon (m), debut, duree (s), route (deg), vitesse }]
 *                   inversion:{ y, epaisseur, de, force }                  de, force : ce que le vent gagne au-dessus
 *                   front:{ x, z, debut, vitesse, force }                  front de rafales qui s’étale depuis ce point
 *                   cellules: nombre | [{ x, z, route, vitesse, rayon, force 0..1, debut, duree }]
 *                   brume:{ vers (deg), position (m), vitesse, haut, visibilite }                 brume de mer qui avance
 *                   centre:{ x, z, alt, lat }, origine:{ x, z }              ailleurs que sur la Côte d’Azur : voir « En voyage » ci-dessous
 *                   remous: 0..2 (1), relief: false, calmes:[[x1, z1, x2, z2, marge]] }      turbulences ; pas d’ondes ; couloirs que les orages évitent
 *        monde    facultatif : hauteur(x, z), distRivage(x, z) (GG.sim.monde ou sa partie physique), pour les effets du relief
 *
 *   t.vent(x, y, z, temps, sortie)      ce qui s’AJOUTE au vent du monde (monde.vent : vent moyen, gradient de sol, rafales
 *                                       ordinaires, pentes). sortie est remplie, pas additionnée.
 *   t.ajouter(x, y, z, temps, sortie)   le même, additionné à sortie
 *   t.brancher(ventDuMonde)             → fonction (x, y, z, t, s) toute prête pour milieu.vent
 *   t.maj(dt, sujet, dansNuage)         sujet : état de vol (son horloge « temps » fait foi) ou {x, y, z} ; dansNuage 0..1
 *                                       facultatif, en vue à bord seulement (monde.decor.dansNuage)
 *   t.caler(temps[, sujet])             « Recommencer », reprise au point de passage : même horloge que l’avion. En voyage, sujet : où il est à présent
 *   t.deplacer(dx, dz)                  l’origine du monde a glissé : tout recule d’autant, les bruits restent attachés au terrain
 *   t.monde, t.versionMonde             à donner à monde.meteo() quand le numéro change (jamais à chaque image)
 *   t.givrage(x, y, z), t.pluie(x, z[, y]), t.grele(x, y, z), t.nuage(x, y, z), t.brume(x, y, z), t.remous(x, y, z)  0..1
 *   t.visibilite(x, y, z) m ; t.temperature(y) °C
 *   t.eclairs                           file à vider par le jeu : {t:'eclair', x, y, z, sol, energie, distance, delai (tonnerre, s)}
 *   t.lueur                             éclat des éclairs en cours, 0..1
 *   t.radar(x, z, cap, portee, taille)  → Uint8Array (avion en bas au milieu, nez vers le haut) ; t.balayage −1..1
 *   t.cisaillement(a)                   → {alerte, force (facteur F), phase:'devant'|'dedans'|null, preavis s, distance m, texte}
 *   t.bulletin({unites, depuis})        → {titre, texte, lignes, avis}
 *   GG.sim.meteo.reelle({lieu})         → Promise<options>, jamais rejetée (voir § 7) ; sans lieu : Nice
 *
 * En voyage (docs/EUROPE.md) : options.centre {x, z, alt, lat} = l’aéroport, dans le repère du moment (lat : pour la température ; facultative si
 *   europe.js est là), options.origine = l’origine glissante (local + origine = absolu), options.piste = le seuil où l’on se pose, options.horloge = le
 *   temps de vol où ce ciel commence (0). base, brume et inversion se comptent AU-DESSUS du terrain ; orages et averses se suivent sur toute la route,
 *   les ondes accompagnent l’avion. Mêmes fonctions qu’à la maison, et en plus :
 *   t.destination({type, graine, options:{centre, piste, …}} | null)
 *                                       le temps qu’il fera là-bas. On passe de l’un à l’autre en chemin, sans à-coup. Sans type ni réglage : le même
 *                                       temps, au-dessus de cet autre terrain. À rappeler quand le but change (options.arrivee : la même chose dès la création).
 *                                       null : on se promène, le même temps se pose au-dessus du terrain le plus proche (monde.pistes, la liste vivante)
 *   t.part                              0..1 : part du temps de l’arrivée dans celui qu’il fait
 *   t.bulletin({unites, depuis, nord, ou:'arrivee'})      le bulletin du terrain où l’on va
 *   t.monde.sol                         altitude (m) du terrain auquel se rapporte la visibilité annoncée
 *   monde.meteoActuelle                 s’il est là (monde.js) : le vent que le monde souffle vraiment, à la place de celui de t.monde
 *
 * Principe
 * --------
 * Tous les champs de vent sont écrits à partir d’une fonction de courant : l’air qui descend ressort sur les côtés, au centième
 * près. Rien n’est posé « à la main ». Un avion qui traverse une rafale descendante rencontre donc, dans cet ordre et sans aucun
 * cas particulier, le vent de face qui le gonfle, la descendante, puis le vent arrière qui lui retire sa vitesse.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, KT = 0.514444, G = 9.80665;
  var exp = Math.exp, sqrt = Math.sqrt, abs = Math.abs, max = Math.max, min = Math.min, sin = Math.sin, cos = Math.cos, floor = Math.floor;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mel(a, b, t) { return a + (b - a) * t; }
  function fini(v) { return typeof v === 'number' && v - v === 0; }
  function nb(v, d) { return fini(v) ? v : d; }
  function hyp(a, b) { return sqrt(a * a + b * b); }
  function cap360(d) { return ((d % 360) + 360) % 360; }
  function hasard(graine) {
    var a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ================================================================== 1. le catalogue */

  /* Nice : centre de l’aéroport et seuil 04R, dans le repère du monde */
  var NICE = { x: 800, z: 0 }, SEUIL = { x: 326, z: 1379, cap: 41.89 };
  /* couloirs tenus à l’écart des cellules orageuses : axes de Nice dans les deux sens, Cannes */
  var CALMES = [[326, 1379, -7020, 9567, 3600], [2302, -825, 8300, -7500, 2600], [-19200, 13400, -19200, 13401, 5200]];

  /*
   * Chaque type rend un temps complet, varié d’une graine à l’autre. r : hasard reproductible. Force du vent en m/s. ailleurs : son nom loin
   * de la Côte d’Azur.
   * « beau » à « givre » sont sans piège : on peut les donner à n’importe quelle mission. « rafale », « inversion » et « brume »
   * sont des épreuves, à annoncer dans le briefing.
   */
  var TYPES = {
    beau: { nom: 'Grand beau', ic: '☀️', f: function (r) { return { nuages: 0.08 + 0.2 * r(), base: 1600 + 600 * r(), visibilite: 34000 + 12000 * r(), vent: v(150 + 70 * r(), 1.5 + 2.5 * r(), 0), pluie: 0, houle: 0.12 + 0.12 * r(), temperature: 22 + 5 * r(), humidite: 0.55 }; } },
    voile: { nom: 'Ciel voilé', ic: '🌤️', f: function (r) { return { nuages: 0.44 + 0.12 * r(), base: 3000 + 500 * r(), visibilite: 20000 + 8000 * r(), vent: v(90 + 60 * r(), 2 + 2.5 * r(), 1), pluie: 0, houle: 0.2 + 0.1 * r(), temperature: 17 + 4 * r(), humidite: 0.65 }; } },
    couvert: { nom: 'Ciel couvert', ic: '☁️', f: function (r) { return { nuages: 0.86 + 0.1 * r(), base: 700 + 400 * r(), visibilite: 11000 + 5000 * r(), vent: v(70 + 60 * r(), 3 + 3 * r(), 1.5), pluie: 0, houle: 0.3 + 0.1 * r(), temperature: 13 + 4 * r(), humidite: 0.82 }; } },
    brouillard: { nom: 'Brouillard', ic: '🌫️', f: function (r) { return { nuages: 1, base: 80 + 30 * r(), visibilite: 900 + 500 * r(), vent: v(40 + 60 * r(), 0.8 + 1.2 * r(), 0), pluie: 0.05, houle: 0.1, temperature: 11 + 3 * r(), humidite: 0.99 }; } },
    pluie: { nom: 'Pluie', ic: '🌧️', f: function (r) { return { nuages: 0.92 + 0.08 * r(), base: 450 + 250 * r(), visibilite: 5000 + 3000 * r(), vent: v(90 + 50 * r(), 5 + 3 * r(), 3), pluie: 0.42 + 0.23 * r(), houle: 0.5 + 0.15 * r(), temperature: 12 + 4 * r(), humidite: 0.94 }; } },
    orage: { nom: 'Orage', ic: '⛈️', f: function (r) { return { nuages: 0.72 + 0.08 * r(), base: 900 + 300 * r(), visibilite: 11000 + 4000 * r(), vent: v(200 + 60 * r(), 5 + 3 * r(), 4), pluie: 0, houle: 0.4 + 0.15 * r(), temperature: 22 + 5 * r(), humidite: 0.85, cellules: 3 + floor(2.99 * r()), front: {} }; } },
    mistral: { nom: 'Mistral', ailleurs: 'Grand vent', ic: '💨', f: function (r) { return { nuages: 0.08 + 0.1 * r(), base: 2400 + 300 * r(), visibilite: 55000 + 15000 * r(), vent: v(300 + 25 * r(), 11 + 3 * r(), 4 + 2 * r()), pluie: 0, houle: 0.5 + 0.15 * r(), temperature: 12 + 5 * r(), humidite: 0.35 }; } },
    givre: { nom: 'Froid et givre', ic: '❄️', f: function (r) { return { nuages: 0.9 + 0.1 * r(), base: 800 + 300 * r(), visibilite: 7000 + 3000 * r(), vent: v(30 + 50 * r(), 4 + 3 * r(), 1.5), pluie: 0.16 + 0.1 * r(), houle: 0.35, temperature: 3 + 1.5 * r(), iso0: 420 + 180 * r(), humidite: 0.95 }; } },
    averses: { nom: 'Averses', ic: '🌦️', f: function (r) { return { nuages: 0.5 + 0.1 * r(), base: 1000 + 300 * r(), visibilite: 22000 + 8000 * r(), vent: v(220 + 50 * r(), 5 + 3 * r(), 3), pluie: 0, houle: 0.35, temperature: 16 + 4 * r(), humidite: 0.75, cellules: 4, averses: true }; } },
    levante: { nom: 'Coup d’est', ailleurs: 'Vent et pluie', ic: '🌊', f: function (r) { return { nuages: 0.86 + 0.08 * r(), base: 550 + 200 * r(), visibilite: 8000 + 3000 * r(), vent: v(85 + 30 * r(), 10 + 3 * r(), 4 + 1.5 * r()), pluie: 0.18 + 0.12 * r(), houle: 0.8 + 0.15 * r(), temperature: 14 + 3 * r(), humidite: 0.88 }; } },
    rafale: { nom: 'Rafale descendante', ic: '⚠️', epreuve: true, f: function (r) { return { nuages: 0.6, base: 1100 + 200 * r(), visibilite: 14000 + 5000 * r(), vent: v(30 + 30 * r(), 3 + 2 * r(), 1.5), pluie: 0, houle: 0.3, temperature: 27 + 4 * r(), humidite: 0.6, rafales: [{ avant: 2100 + 900 * r(), cote: 300 * (r() - 0.5), force: 15 + 3 * r(), rayon: 850 + 200 * r(), debut: -150, duree: 900, vitesse: 1 + r() }] }; } },
    inversion: { nom: 'Cisaillement d’altitude', ic: '⚠️', epreuve: true, f: function (r) { return { nuages: 0.12, base: 2200, visibilite: 9000 + 5000 * r(), vent: v(20 + 30 * r(), 1.5 + r(), 0), pluie: 0, houle: 0.1, temperature: 6 + 3 * r(), humidite: 0.8, inversion: { y: 150 + 60 * r(), epaisseur: 55 + 25 * r(), de: 15 + 40 * r(), force: 9 + 3 * r() } }; } },
    brume: { nom: 'Brume de mer', ailleurs: 'Banc de brume', ic: '🌁', epreuve: true, f: function (r) { return { nuages: 0.15, base: 1900, visibilite: 24000 + 6000 * r(), vent: v(170 + 40 * r(), 2 + 1.5 * r(), 0), pluie: 0, houle: 0.15, temperature: 16 + 3 * r(), humidite: 0.9, brume: {} }; } }
  };
  function v(de, force, rafales) { return { de: de, force: force, rafales: rafales }; }

  /* ================================================================== 2. les briques du vent (sans divergence) */

  /*
   * Profil vertical d’un courant à symétrie de révolution, de fonction de courant ψ = V(r)·r·G(h) :
   *     vent horizontal  = V(r)·G′(h)            vent vertical = −(1/r)·d(r·V)/dr·G(h)
   * d’où une divergence nulle quel que soit G. Pour une rafale descendante, G′ part de zéro au sol (frottement), culmine vers
   * 50 m, décroît, change de signe au cœur de l’anneau (vers 700 m) : au-dessus, l’air est aspiré vers le centre.
   *   genre 0 : rafale descendante ; 1 : descendante large d’un orage ; 2 : colonne ascendante ; 3 : front de rafales
   */
  var PA = [500, 650, 0, 900], PB = [14, 18, 0, 12], PH = [1400, 2200, 4500, 900], PN = [1, 1, 1, 1], GP = new Float64Array(2);
  function profil(genre, h) {
    if (h <= 0) { GP[0] = GP[1] = 0; return; }
    var H = PH[genre], T, P, ea, eb;
    if (genre === 2) { ea = h / H; eb = ea * exp(2 * (1 - ea)); GP[0] = -ea * eb; GP[1] = -2 * (1 - ea) * eb / H; return; }
    ea = exp(-h / PA[genre]); eb = exp(-h / PB[genre]); T = exp(-(h * h) / (H * H)) * PN[genre]; P = PA[genre] * (1 - ea) - PB[genre] * (1 - eb);
    GP[0] = P * T; GP[1] = T * (ea - eb - 2 * P * h / (H * H));
  }
  (function () {          /* G′ vaut 1 à son maximum : « force » est alors le plus fort vent horizontal */
    [0, 1, 3].forEach(function (g) { var m = 0, h; for (h = 1; h < 500; h++) { profil(g, h); m = max(m, GP[1]); } PN[g] = 1 / m; });
  })();

  /*
   * Remous : rotationnel d’un potentiel aléatoire lissé (degré 5), donc lui aussi sans divergence. Vitesse efficace ≈ 1 par axe.
   * Une seule lecture de la maille donne les trois composantes et leurs dérivées.
   */
  var RE = new Float64Array(6);          /* résultat (cumulé) ; 3 à 5 : point à lire — passer des nombres par un tableau évite d’en semer dans le tas */
  function remousBrut(k) {
    var x = RE[3], y = RE[4], z = RE[5];
    var ix = floor(x), iy = floor(y), iz = floor(z), fx = x - ix, fy = y - iy, fz = z - iz;
    var px = 30 * fx * fx * (fx - 1) * (fx - 1), py = 30 * fy * fy * (fy - 1) * (fy - 1), pz = 30 * fz * fz * (fz - 1) * (fz - 1);
    fx = fx * fx * fx * (fx * (fx * 6 - 15) + 10); fy = fy * fy * fy * (fy * (fy * 6 - 15) + 10); fz = fz * fz * fz * (fz * (fz * 6 - 15) + 10);
    var u = 0, v = 0, w = 0, i, h, X, Y, Z, dx, dy, dz, a, b, c;
    for (i = 0; i < 8; i++) {
      h = Math.imul(ix + (i & 1), 0x27d4eb2d) ^ Math.imul(iy + ((i >> 1) & 1), 0x165667b1) ^ Math.imul(iz + (i >> 2), 0x5bd1e995);
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
      if (i & 1) { X = fx; dx = px; } else { X = 1 - fx; dx = -px; }
      if (i & 2) { Y = fy; dy = py; } else { Y = 1 - fy; dy = -py; }
      if (i & 4) { Z = fz; dz = pz; } else { Z = 1 - fz; dz = -pz; }
      dx *= Y * Z; dy *= X * Z; dz *= X * Y;
      a = (h & 1023) / 511.5 - 1; b = ((h >>> 10) & 1023) / 511.5 - 1; c = ((h >>> 20) & 1023) / 511.5 - 1;
      u += c * dy - b * dz; v += a * dz - c * dx; w += b * dx - a * dy;
    }
    k *= 1.25; RE[0] += u * k; RE[1] += v * k; RE[2] += w * k;
  }
  /* bruit simple à deux dimensions, −1..1 : grain de la pluie, bord de la brume, amas de nuages */
  function bruit2(x, z) {
    var ix = floor(x), iz = floor(z), fx = x - ix, fz = z - iz, s = 0, i, h;
    fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
    for (i = 0; i < 4; i++) {
      h = Math.imul(ix + (i & 1), 0x27d4eb2d) ^ Math.imul(iz + (i >> 1), 0x5bd1e995); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13;
      s += (i & 1 ? fx : 1 - fx) * (i & 2 ? fz : 1 - fz) * ((h & 1023) / 511.5 - 1);
    }
    return s;
  }
  /* distance d’un point à un segment */
  function aSegment(x, z, s) {
    var dx = s[2] - s[0], dz = s[3] - s[1], t = borne(((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
    return hyp(x - s[0] - t * dx, z - s[1] - t * dz);
  }

  /*
   * Ondes de relief : par vent fort, l’air qui a franchi les crêtes continue d’onduler sous le vent, jusqu’au-dessus de la mer. Les
   * rabattants sont la partie descendante de cette onde. On lisse le relief à 1 km, on retire la forme générale, on le fait
   * résonner dans le sens du vent (grille calculée une fois), et l’on en tire un courant sans divergence.
   */
  var RP = 1000, RN = 89, RM = 73;
  /* rend un chantier : avance(n) fait n lignes de calcul et dit si tout est fini ; onde est alors la grille, nulle si rien n’ondule */
  function ondes(monde, de, U, forceMax, x0, z0, plaine) {
    var n = RN * RM, h = new Float32Array(n), l = new Float32Array(n), g = new Float32Array(n), tm = new Float32Array(n), i, k, a, b, s, c, x, z, d = -sin(de * RAD), e = cos(de * RAD);
    var onde = borne(560 * U, 5000, 10500), pas = onde / 14, EX = new Float64Array(25), SI = new Float64Array(25), file = [], iF = 0, iL = 0, C = { total: 0, fait: 0, onde: null };
    for (k = 1; k <= 24; k++) { EX[k] = exp(-k * pas / (1.1 * onde)); SI[k] = sin(2 * PI * k / 14); }
    function ajoute(n, f) { file.push({ n: n, f: f }); C.total += n; }
    function moyenne(src, but, r) {          /* carré de côté 2r + 1, en deux passes */
      ajoute(RM, function (j) { for (i = 0; i < RN; i++) { s = c = 0; for (a = max(0, i - r); a <= min(RN - 1, i + r); a++) { s += src[j * RN + a]; c++; } tm[j * RN + i] = s / c; } });
      ajoute(RM, function (j) { for (i = 0; i < RN; i++) { s = c = 0; for (b = max(0, j - r); b <= min(RM - 1, j + r); b++) { s += tm[b * RN + i]; c++; } but[j * RN + i] = s / c; } });
    }
    function lu(gx, gz) {
      if (gx < 0 || gz < 0 || gx >= RN - 1 || gz >= RM - 1) return 0;
      var p = gx | 0, q = gz | 0, fx = gx - p, fz = gz - q, o = q * RN + p;
      return (h[o] * (1 - fx) + h[o + 1] * fx) * (1 - fz) + (h[o + RN] * (1 - fx) + h[o + RN + 1] * fx) * fz;
    }
    ajoute(RM, function (j) {
      for (i = 0; i < RN; i++) {
        x = x0 + i * RP; z = z0 + j * RP; s = 0;
        for (k = 0; k < 4; k++) s += (monde.hauteur.large || monde.hauteur)(x + (k & 1 ? 250 : -250), z + (k & 2 ? 250 : -250));
        h[j * RN + i] = s / 4;
      }
    });
    moyenne(h, l, 1); moyenne(l, g, 6);
    ajoute(1, function () { C.sol = 0; for (k = 0; k < n; k++) { C.sol += g[k] / n; h[k] = l[k] - g[k]; } });
    ajoute(RM, function (j) {
      for (i = 0; i < RN; i++) {
        for (s = 0, k = 1; k <= 24; k++) s += lu(i - d * k * pas / RP, j - e * k * pas / RP) * EX[k] * SI[k];
        g[j * RN + i] = s * lisse(0, 5, min(i, j, RN - 1 - i, RM - 1 - j));
      }
    });
    moyenne(g, l, 1);
    ajoute(1, function () {
      /* mise à l’échelle : la plus forte descendante (à très peu de points près) vaut forceMax */
      var t = new Float64Array((RN - 2) * (RM - 2)), j;
      for (c = 0, j = 1; j < RM - 1; j++) for (i = 1; i < RN - 1; i++) { k = j * RN + i; t[c++] = abs((l[k + 1] - l[k - 1]) * d + (l[k + RN] - l[k - RN]) * e) / (2 * RP); }
      t.sort();
      s = t[floor(t.length * 0.99)];
      C.onde = { g: null, dx: d, dz: e, h: 1500, force: 0, x0: x0, z0: z0, y0: 0 };
      if (!(s > 1e-6)) return;
      if (plaine) forceMax *= min(1, s / 0.30);          /* une plaine n’ondule pas comme les Alpes */
      for (k = 0; k < n; k++) l[k] *= forceMax / s;
      C.onde.g = l; C.onde.force = forceMax; if (plaine) C.onde.y0 = 0.8 * max(0, C.sol);          /* sur un haut plateau, elle commence au-dessus du plateau */
    });
    C.avance = function (n) {
      for (; n > 0 && iF < file.length; n--) { file[iF].f(iL); C.fait++; if (++iL >= file[iF].n) { iF++; iL = 0; } }
      return iF >= file.length;
    };
    C.deplacer = function (dx, dz) { x0 -= dx; z0 -= dz; };
    return C;
  }

  /* ================================================================== 3. création */

  var PAS = 16, NSRC = 18, NCEL = 6;          /* une source de vent : x0 z0 vx vz t0 durée r0 force genre sol0 sol1 | cx cz rayon k sol */
  var NLOIN = 60, PORTEE = 130000, MAILLE = 22000, PERIODE = 3400, JAMAIS = 1e12;          /* en voyage : cellules suivies, jusqu’où, maille et rythme du champ d’orages */
  var SC = 1.25;                               /* le radar trace un rayon tous les 1,25° */

  /*
   * Givre : il faut de l’eau encore liquide (nuage, bruine) au-dessous de zéro. Le pire se situe entre −2 et −12 °C ; plus froid,
   * tout est déjà glace et rebondit sur l’avion.
   */
  function givre(t, C, x, y, z, orages) {
    var T = t.temperature(y), f = lisse(1, -2.5, T) * (1 - lisse(-13, -26, T)), n, p;
    if (f < 0.005) return 0;
    n = t.nuage(x, y, z); p = t.pluie(x, z) * (y < C.base + EPAIS || orages ? 1 : 0);
    return min(1, f * max(n * (0.45 + 0.55 * C.humidite) * (C.nuages > 0.6 ? 1 : 0.7), 1.5 * p));
  }
  var EPAIS = 320;                           /* couche continue : la même épaisseur que celle que dessine decor.js */

  /* deux couloirs de onze kilomètres dans l’axe de la piste, un de chaque côté */
  function couloirs(p) {
    var ux = sin(p.cap * RAD), uz = -cos(p.cap * RAD), fx = p.x + ux * 2500, fz = p.z + uz * 2500;
    return [[p.x, p.z, p.x - ux * 11000, p.z - uz * 11000, 3600], [fx, fz, fx + ux * 9000, fz + uz * 9000, 2600]];
  }

  /* ---------- radar météo ---------- */
  /*
   * Une antenne balaie ± 60° en quatre secondes. Les échos sont rangés par direction vraie (un rayon tous les 1,25°) : quand
   * l’avion vire, l’image tourne et les échos restent à leur place. Le long de chaque rayon, la pluie traversée mange une
   * part de l’onde (bande X) : derrière un cœur violent, l’écran est vide. Ce noir n’est pas du beau temps.
   *   t : le temps ; s : { pluie(x, z), coupe(x, y, z) → [x, y, z], hauteur(x, z), danger(x, z) }
   */
  function antenne(t, s) {
    var RAYONS = 288, BINS = 72, PO = new Uint8Array(RAYONS * BINS), AGE = new Float64Array(RAYONS).fill(-1e9), IM = null, TAZ = null, TR = null, R = { taille: 0, portee: 0, t: -1e9, angle: -60, sens: 1 };
    function preparerImage(taille) {
      var i, j, x, y, d, a, q; R.taille = taille; IM = new Uint8Array(taille * taille); TAZ = new Int16Array(taille * taille); TR = new Uint8Array(taille * taille);
      for (j = 0; j < taille; j++) for (i = 0; i < taille; i++) {
        x = i + 0.5 - taille / 2; y = taille - j - 0.5; d = hyp(x, y) / taille; a = Math.atan2(x, y) / RAD; q = j * taille + i;
        TR[q] = d < 1 && abs(a) <= 60 ? floor(d * BINS) : 255; TAZ[q] = Math.round(a / SC);
      }
    }
    function cisaille(x, z, ux, uz) {          /* facteur F qu’y rencontrerait un avion en approche dans la direction du rayon */
      var a, b, w, y = s.hauteur(x, z) + 110, V = 72, S = s.coupe(x - ux * 260, y, z - uz * 260);
      a = S[0] * ux + S[2] * uz; w = S[1]; S = s.coupe(x + ux * 260, y, z + uz * 260); b = S[0] * ux + S[2] * uz; w = 0.5 * (w + S[1]);
      return V / G * (b - a) / 520 - w / V;
    }
    function rayonner(n, x, z, portee, pres) {
      var an = n * SC * RAD, ux = sin(an), uz = -cos(an), pas = portee / BINS, i, p, d, px, pz, m, dbz, perte = 0, o = n * BINS;
      for (i = 0; i < BINS; i++) {
        d = (i + 0.5) * pas; px = x + ux * d; pz = z + uz * d; p = s.pluie(px, pz);
        m = 4 * p / (1.02 - p);                                                     /* pluie en mm/h */
        dbz = m > 0.01 ? 23 + 6.9487 * Math.log(m) - perte : 0; perte += 0.02 * exp(1.21 * Math.log(m + 1e-6)) * pas / 1000;
        PO[o + i] = dbz >= 40 ? 3 : dbz >= 30 ? 2 : dbz >= 20 ? 1 : 0;
        if (pres && d < 9300 && d > 400 && cisaille(px, pz, ux, uz) > 0.10) PO[o + i] = 4;
      }
      AGE[n] = t.temps;
    }
    return {
      vider: function () { AGE.fill(-1e9); R.t = -1e9; }, fermer: function () { IM = null; R.taille = 0; },
      image: function (x, z, cap, portee, taille) {
        taille = borne(taille | 0 || 96, 16, 512); portee = borne(nb(portee, 20000), 2000, 120000);
        if (R.taille !== taille) preparerImage(taille);
        var tout = R.portee !== portee || t.temps < R.t || t.temps - R.t > 8, dt = t.temps - R.t, i, n, q, a0, a1, pres = s.danger(x, z), base = Math.round(cap / SC), j;
        R.portee = portee; R.t = t.temps;
        if (tout) { AGE.fill(-1e9); for (i = -48; i <= 48; i++) rayonner(((base + i) % RAYONS + RAYONS) % RAYONS, x, z, portee, pres); } else {
          a0 = R.angle; a1 = a0 + R.sens * 30 * dt; n = Math.ceil(abs(a1 - a0) / SC);
          for (i = 0; i < n; i++) { R.angle += R.sens * SC; if (abs(R.angle) > 60) { R.sens = -R.sens; R.angle = borne(R.angle, -60, 60); } rayonner(((base + Math.round(R.angle / SC)) % RAYONS + RAYONS) % RAYONS, x, z, portee, pres); }
        }
        t.balayage = R.angle / 60;
        for (q = 0, n = taille * taille; q < n; q++) {
          i = TR[q]; if (i === 255) { IM[q] = 0; continue; }
          j = base + TAZ[q]; j = ((j % RAYONS) + RAYONS) % RAYONS;
          IM[q] = t.temps - AGE[j] < 12 ? PO[j * BINS + i] : 0;
        }
        return IM;
      }
    };
  }

  /* ---------- cisaillement devant l’avion ---------- */
  /*
   * Le facteur F mesure ce que le vent retire à la capacité de monter : variation du vent de face le long de la route, plus la
   * descendante. F = 0,1 coûte autant que perdre un dixième du poids en poussée ; un biréacteur chargé plein gaz dispose de
   * 0,15 à 0,2. Comme sur les vrais appareils, on moyenne sur un kilomètre et l’on alerte au-dessus de 0,105.
   *   s : { actif() : y a-t-il de quoi s’inquiéter ?, coupe(x, y, z, vrai) → [x, y, z], hauteur(x, z) }
   */
  function guet(t, s) {
    var NE = 56, VT = new Float64Array(NE + 1), VW = new Float64Array(NE + 1), CI = { alerte: false, force: 0, phase: null, preavis: 0, distance: 0, texte: '', ici: 0 }, jusqua = -1;
    return { vider: function () { jusqua = -1; }, lire: function (a) {
      var vs = nb(a.vsol, hyp(a.v ? a.v.x : 0, a.v ? a.v.z : 0)), V = max(30, nb(a.vv, vs)), ux, uz, tg, pas, i, x, y, z, d, f, pire = 0, ou = 0, haut = nb(a.hauteur, a.y), H = 0, m, S;
      CI.alerte = false; CI.force = CI.preavis = CI.distance = CI.ici = 0; CI.phase = null; CI.texte = '';
      if (a.auSol && vs < 15 || haut > 650 || a.casse || !s.actif()) return CI;
      if (vs > 5 && a.v) { ux = a.v.x / vs; uz = a.v.z / vs; tg = borne(a.v.y / vs, -0.16, 0.2); } else { ux = sin((a.cap || 0) * RAD); uz = -cos((a.cap || 0) * RAD); tg = 0; }
      pas = borne(vs * 45, 1500, 3700) / (NE - 10);
      for (i = 0; i <= NE; i++) {
        d = (i - 5) * pas; x = a.x + ux * d; z = a.z + uz * d; y = max(s.hauteur(x, z) + 25, a.y + tg * d); if (a.auSol) y = max(y, s.hauteur(x, z) + 25 + max(0, d - 900) * 0.09);
        S = s.coupe(x, y, z, true); VT[i] = S[0] * ux + S[2] * uz; VW[i] = S[1];
      }
      m = max(2, Math.round(1000 / pas));                                          /* fenêtre d’un kilomètre */
      for (i = 0; i + m <= NE; i++) {
        for (d = 0, H = i; H <= i + m; H++) d += VW[H]; d /= m + 1;
        f = V / G * (VT[i + m] - VT[i]) / (m * pas) - d / V;
        if (f > pire) { pire = f; ou = i; }
        if (i === 5) CI.ici = f;
      }
      CI.force = pire; CI.distance = max(0, (ou - 5) * pas); CI.preavis = vs > 1 ? CI.distance / vs : 0;
      /* l’alerte tient tant que le danger dépasse 0,06, et au moins quatre secondes : une voix qui bégaie n’aide personne */
      if (pire > 0.105) jusqua = t.temps + 4; else if (t.temps < jusqua && pire > 0.06) jusqua = max(jusqua, t.temps + 0.5);
      CI.alerte = t.temps < jusqua;
      if (CI.alerte) { CI.phase = ou <= 5 ? 'dedans' : 'devant'; CI.texte = CI.phase === 'devant' ? 'Cisaillement devant' : 'Cisaillement de vent'; }
      return CI;
    } };
  }

  /* ---------- le temps d’un aéroport ---------- */
  function nomDe(type, loin) { return loin && TYPES[type].ailleurs || TYPES[type].nom; }
  function creer(o) { o = o || {}; var c = o.options && o.options.centre; return c && fini(c.x) && fini(c.z) ? voyage(o) : moteur(o); }

  /*
   * Un temps, celui d’un aéroport. En voyage plusieurs se mélangent (voir voyage) : fond = nuages et plafond du mélange, o.sujet et o.eclairs = l’avion
   * et la file des éclairs, communs à tous ; poids = la part de ce temps-ci dans ce que l’avion ressent, rang = la somme des parts de ceux qui le précèdent.
   */
  function moteur(o, fond) {
    var opt = o.options || {}, graine = (nb(o.graine, nb(opt.graine, 1)) | 0) >>> 0, M = o.monde || opt.monde || null, type = o.type, i, k;
    if (type === 'reelle') { if (!fini(opt.nuages) && !opt.vent) opt = fond ? { centre: opt.centre, origine: opt.origine, piste: opt.piste } : {}; type = opt.fond; }
    if (!TYPES[type]) type = deduire(opt);
    var r = hasard(Math.imul(graine ^ 0x5F3759DF, 0x2C1B3C6D) >>> 0), C = TYPES[type].f(r), vo = opt.vent || {};
    ['nuages', 'base', 'visibilite', 'pluie', 'houle', 'temperature', 'iso0', 'humidite'].forEach(function (n) { if (fini(opt[n])) C[n] = opt[n]; });
    C.vent = { de: cap360(nb(vo.de, C.vent.de)), force: max(0, nb(vo.force, C.vent.force)), rafales: max(0, nb(vo.rafales, C.vent.rafales)) };
    ['rafales', 'inversion', 'front', 'cellules', 'brume', 'averses'].forEach(function (n) { if (opt[n] !== undefined) C[n] = opt[n]; });
    if (!fini(C.iso0) || (fini(opt.temperature) && !fini(opt.iso0))) C.iso0 = max(-500, C.temperature / 0.0065);
    C.remous = borne(nb(opt.remous, 1), 0, 2);
    var CE0 = fond ? opt.centre : null, CEN = { x: CE0 ? CE0.x : NICE.x, z: CE0 ? CE0.z : NICE.z, alt: CE0 ? nb(CE0.alt, 0) : 0 }, ORI = opt.origine || {}, OX = nb(ORI.x, 0), OZ = nb(ORI.z, 0);          /* OX, OZ : local + O = absolu */
    var PI0 = opt.piste && fini(opt.piste.x) ? CE0 ? { x: opt.piste.x, z: opt.piste.z, cap: nb(opt.piste.cap, 0) } : opt.piste : CE0 ? { x: CEN.x, z: CEN.z, cap: C.vent.de } : SEUIL, calmes = opt.calmes || (CE0 ? couloirs(PI0) : CALMES);
    if (CE0) {
      /* tout est donné à l’aéroport : on le ramène au niveau de la mer, le zéro de tout le jeu. Un temps du catalogue pense à Nice : plus au nord et
         plus haut, il fait plus froid (sauf « givre », qui reste ce qu’il est) */
      i = GG.sim.europe && GG.sim.europe.versGeo; i = nb(CE0.lat, i ? i(CEN.x + OX, CEN.z + OZ).lat : 43.7);
      k = C.temperature; if (!fini(opt.temperature) && type !== 'givre') k -= 0.45 * (i - 43.7) + 0.0065 * CEN.alt;
      C.base += CEN.alt; i = fini(opt.iso0) ? opt.iso0 : type === 'givre' ? C.iso0 + CEN.alt : 0;
      if (i > 50 && i > CEN.alt + 100) { C.iso0 = i; C.temperature = k * i / (i - CEN.alt); } else { C.temperature = k + 0.0065 * CEN.alt; C.iso0 = max(-500, C.temperature / 0.0065); }
    }
    var F = fond || C, H0 = nb(opt.horloge, 0), CHAMP = !!CE0 && !Array.isArray(C.cellules) && C.cellules > 0, NC = CHAMP ? NLOIN : NCEL;

    var W = C.vent, wx = -sin(W.de * RAD), wz = cos(W.de * RAD), SR = new Float64Array((CHAMP ? 2 * NC + 6 : NSRC) * PAS), nS = CHAMP ? 2 * NC : 0;
    var CE = new Float64Array(NC * 6), GR = new Float64Array(NC), cellules = [], front = null, inversion = null, brume = null, onde = null;          /* GR : grain propre à chaque cellule */
    for (i = 0; i < NC; i++) GR[i] = i;

    var t = {
      type: o.type === 'reelle' ? 'reelle' : type, fond: type, nom: opt.nom || nomDe(type, CE0 && hyp(CEN.x + OX - NICE.x, CEN.z + OZ - NICE.z) > 200000), ic: opt.ic || TYPES[type].ic, graine: graine, temps: nb(o.temps, 0), config: C, reelle: o.type === 'reelle' ? opt : null,
      monde: { nom: '', nuages: C.nuages, base: C.base, visibilite: C.visibilite, vent: { de: W.de, force: W.force, rafales: W.rafales }, pluie: C.pluie, houle: C.houle }, versionMonde: 1,
      sujet: o.sujet || { x: CEN.x, y: CEN.alt + 300, z: CEN.z }, poids: 1, rang: 0, eclairs: o.eclairs || [], lueur: 0, balayage: -1, cellules: cellules, rafales: [], front: null, inversion: null, bancDeBrume: null
    };
    t.monde.nom = t.nom;

    var PLANCHER = min(0, CEN.alt);
    function hauteur(x, z) { return M && M.hauteur ? max(PLANCHER, M.hauteur(x, z)) : 0; }
    function source(x, z, vx, vz, t0, duree, rayon, force, genre, place) {
      if (place === undefined) { if (nS * PAS >= SR.length) return; place = nS++; }
      var q = place * PAS;
      SR[q] = x; SR[q + 1] = z; SR[q + 2] = vx; SR[q + 3] = vz; SR[q + 4] = t0; SR[q + 5] = max(60, duree); SR[q + 6] = rayon; SR[q + 7] = force; SR[q + 8] = genre;
      /* le pied de la colonne suit le relief en pente douce, de l’endroit où elle naît à celui où elle meurt */
      SR[q + 9] = hauteur(x, z); SR[q + 10] = hauteur(x + vx * duree, z + vz * duree);
    }

    /* --- cellules orageuses et averses : loin des couloirs d’approche pendant toute leur vie --- */
    var DIR = W.de + 180 + 15;
    function garnir(e, r) {
      e.route = DIR + 30 * (r() - 0.5); e.vitesse = (C.averses ? 7 : 5) + 4 * r(); e.rayon = C.averses ? 1100 + 700 * r() : 1900 + 900 * r(); e.force = C.averses ? 0.35 + 0.2 * r() : 0.68 + 0.32 * r();
      return e;
    }
    /* les deux courants d’une cellule : l’air qui monte à l’avant, celui qui retombe dessous */
    function lancer(e, place) {
      e.vx = sin(e.route * RAD) * e.vitesse; e.vz = -cos(e.route * RAD) * e.vitesse;
      e.sommet = C.averses ? 3500 + 2500 * e.force : 7000 + 5000 * e.force; if (CE0) e.sommet = max(e.sommet, C.base + 2000); e.grele = !C.averses && e.force > 0.75; e.cx = e.x; e.cz = e.z; e.vie = 0; e.cadence = C.averses ? 0 : 1.5 + 9 * e.force * e.force; e.suivant = 0;
      var av = 0.95 * e.rayon, ux = sin(e.route * RAD), uz = -cos(e.route * RAD);
      source(e.x + ux * av, e.z + uz * av, e.vx, e.vz, e.debut, e.duree, 1.05 * e.rayon, (C.averses ? 5 : 19) * e.force, 2, place);
      source(e.x, e.z, e.vx, e.vz, e.debut, e.duree, 0.8 * e.rayon, (C.averses ? 5 : 10) * e.force, 1, place === undefined ? place : place + 1);
    }
    if (!CHAMP) (function () {
      var l = C.cellules, n = Array.isArray(l) ? l.length : l | 0, j, m, e, q;
      n = min(n, NCEL);
      for (i = 0; i < n; i++) {
        if (Array.isArray(l)) {
          q = l[i];
          e = { x: +q.x || 0, z: +q.z || 0, route: nb(q.route, DIR), vitesse: nb(q.vitesse, 8), rayon: nb(q.rayon, 2200), force: borne(nb(q.force, 0.8), 0.1, 1), debut: H0 + nb(q.debut, -600), duree: nb(q.duree, 2700) };
        } else {
          var mieux = -1e9, but = null;
          for (j = 0; j < 60; j++) {
            q = r() * 2 * PI; m = 9500 + 14500 * sqrt(r());
            e = garnir({ x: CEN.x + sin(q) * m, z: CEN.z - cos(q) * m }, r); e.debut = -700 * r() - 100 + H0; e.duree = 2400 + 900 * r();
            var pire = 1e9, u, cx, cz;
            for (u = -300; u <= 1200; u += 100) {
              cx = e.x + sin(e.route * RAD) * e.vitesse * u; cz = e.z - cos(e.route * RAD) * e.vitesse * u;
              for (k = 0; k < calmes.length; k++) pire = min(pire, aSegment(cx, cz, calmes[k]) - calmes[k][4] - e.rayon * 1.3);
              for (k = 0; k < cellules.length; k++) pire = min(pire, hyp(cx - cellules[k].x - sin(cellules[k].route * RAD) * cellules[k].vitesse * u, cz - cellules[k].z + cos(cellules[k].route * RAD) * cellules[k].vitesse * u) - 1.5 * (e.rayon + cellules[k].rayon));
            }
            if (pire > mieux) { mieux = pire; but = e; }
            if (pire > 0) break;
          }
          e = but;
          if (mieux < -e.rayon) continue;                       /* pas de place sûre : une cellule de moins */
        }
        lancer(e); cellules.push(e);
      }
    })();

    /*
     * En voyage, un champ d’orages sans bord. Chaque maille de 22 km du terrain porte une suite de cellules, l’une après l’autre ; ses voisines sont
     * décalées d’un quart de période : il y en a toujours deux ou trois en pleine force autour d’un aéroport, et par bancs de cent kilomètres en route.
     * Tout se tire au sort d’après la maille, le rang et la graine : on peut s’éloigner, revenir, sauter une heure, le ciel est le même.
     */
    var calmesA = enAbsolu(calmes), CX = CEN.x + OX, CZ = CEN.z + OZ, tSeme = -1e9, xSeme = 0, zSeme = 0, VUES = [];
    if (CHAMP) for (i = 0; i < NC; i++) { cellules.push({ cle: '', x: 0, z: 0, cx: 0, cz: 0, vx: 0, vz: 0, route: 0, vitesse: 0, rayon: 1000, force: 0, debut: 0, duree: 60, sommet: 0, grele: false, vie: 0, r: null, cadence: 0, suivant: 0 }); liberer(i); }
    function enAbsolu(l) { return l.map(function (c) { return [c[0] + OX, c[1] + OZ, c[2] + OX, c[3] + OZ, c[4]]; }); }
    function liberer(s) {
      var e = cellules[s], q = 2 * s * PAS;
      e.cle = ''; e.debut = -JAMAIS; e.duree = 60; e.vie = e.force = 0; e.suivant = JAMAIS; SR[q + 4] = SR[q + PAS + 4] = -JAMAIS; SR[q + 5] = SR[q + PAS + 5] = 60;
    }
    function naitre(a, b, n) {          /* la cellule n de la maille (a, b), ou null ; en absolu */
      var r = hasard(Math.imul(a, 0x27d4eb2d) ^ Math.imul(b, 0x165667b1) ^ Math.imul(n + 7, 0x5bd1e995) ^ Math.imul(graine + 1, 0x2C1B3C6D)), X = (a + 0.5) * MAILLE, Z = (b + 0.5) * MAILLE, e = null, j, k, u, d, p;
      p = hyp(X - CX, Z - CZ) < 36000 ? min(1, C.cellules / (C.averses ? 4 : 3)) : 0.85 * lisse(C.averses ? -0.3 : 0, C.averses ? 0.4 : 0.5, bruit2(X / 150000 + graine * 0.37, Z / 150000 - graine * 0.21));
      if (r() >= p) return null;
      for (j = 0; j < 10; j++) {
        e = garnir({}, r); e.debut = 0; e.duree = 2400 + 900 * r();
        e.x = X + MAILLE * 0.7 * (r() - 0.5) - sin(e.route * RAD) * e.vitesse * e.duree / 2; e.z = Z + MAILLE * 0.7 * (r() - 0.5) + cos(e.route * RAD) * e.vitesse * e.duree / 2;
        for (d = 1, u = 0; d > 0 && u <= e.duree; u += 150) for (k = 0; d > 0 && k < calmesA.length; k++) d = aSegment(e.x + sin(e.route * RAD) * e.vitesse * u, e.z - cos(e.route * RAD) * e.vitesse * u, calmesA[k]) - calmesA[k][4] - e.rayon * 1.3;
        if (d > 0) return e;
      }
      return null;
    }
    /* tient à jour les cellules les plus proches de l’avion ; les plus lointaines ne se voient que sur le radar */
    function semer(T) {
      var X = t.sujet.x + OX, Z = t.sujet.z + OZ, R = PORTEE, a, b, n, k, g, e, d, f, v, s;
      tSeme = T; xSeme = X; zSeme = Z; VUES.length = 0;
      for (a = floor((X - R) / MAILLE); a <= floor((X + R) / MAILLE); a++) for (b = floor((Z - R) / MAILLE); b <= floor((Z + R) / MAILLE); b++) {
        d = hyp((a + 0.5) * MAILLE - X, (b + 0.5) * MAILLE - Z); if (d > R) continue;
        f = ((a & 1) + 2 * (b & 1)) / 4 * PERIODE; n = floor((T - f) / PERIODE);
        VUES.push({ cle: a + '/' + b + '/' + n, a: a, b: b, n: n, debut: f + n * PERIODE, d: d });
      }
      VUES.sort(function (p, q) { return p.d - q.d || (p.cle < q.cle ? -1 : 1); });
      for (k = 0, n = 0; k < VUES.length; k++) {          /* on garde celles qui existent, dans l’ordre des distances */
        v = VUES[k]; v.e = null; for (s = 0; s < NC; s++) if (cellules[s].cle === v.cle) v.e = cellules[s];
        if (n < NC && (v.e || (v.neuve = naitre(v.a, v.b, v.n)))) VUES[n++] = v;
      }
      VUES.length = n;
      for (s = 0; s < NC; s++) { e = cellules[s]; if (e.cle && !VUES.some(function (v) { return v.e === e; })) liberer(s); }
      for (k = 0; k < n; k++) if (!VUES[k].e) {
        v = VUES[k]; for (s = 0; cellules[s].cle; s++) { /* la première place libre */ }
        e = cellules[s]; for (f in v.neuve) e[f] = v.neuve[f];
        g = Math.imul(v.a, 7919) ^ Math.imul(v.b, 104729) ^ v.n; GR[s] = g & 1023;
        e.x -= OX; e.z -= OZ; e.debut = v.debut; lancer(e, 2 * s); e.cle = v.cle; tonner(e, g, e.debut); while (e.suivant <= T) foudre(e, true);
      }
      /* le relief arrive peu à peu : on repose le pied des colonnes tant que l’avion n’y est pas */
      for (s = 0; s < NC; s++) { e = cellules[s]; if (!e.cle) continue; d = hyp(e.x + e.vx * (T - e.debut) - t.sujet.x, e.z + e.vz * (T - e.debut) - t.sujet.z); if (d > 12000 && d < 50000) for (k = 2 * s; k < 2 * s + 2; k++) { f = k * PAS; SR[f + 9] = hauteur(SR[f], SR[f + 1]); SR[f + 10] = hauteur(SR[f] + e.vx * e.duree, SR[f + 1] + e.vz * e.duree); } }
      A[4] = NaN;
    }

    /* --- rafales descendantes --- */
    function lieuRafale(e) {          /* à tant de mètres avant le seuil, un peu de côté */
      var ux = sin(PI0.cap * RAD), uz = -cos(PI0.cap * RAD);
      return { x: PI0.x - ux * e.avant - uz * e.cote, z: PI0.z - uz * e.avant + ux * e.cote };
    }
    (C.rafales || []).forEach(function (q) {
      var x = q.x, z = q.z, ro = nb(q.route, W.de + 180) * RAD, vi = nb(q.vitesse, 2);
      var e = { force: borne(nb(q.force, 15), 3, 26), rayon: borne(nb(q.rayon, 900), 400, 2500), debut: nb(q.debut, 0), duree: borne(nb(q.duree, 600), 120, 1800) };
      e.vx = sin(ro) * vi; e.vz = -cos(ro) * vi; e.avant = null;
      if (!fini(x) || !fini(z)) {
        /* la rafale passe au point voulu au milieu de sa pleine force, quelle que soit sa dérive */
        e.avant = nb(q.avant, 2400); e.cote = nb(q.cote, 0); q = lieuRafale(e); x = q.x - e.vx * (e.debut + 0.4 * e.duree); z = q.z - e.vz * (e.debut + 0.4 * e.duree);
      }
      e.x = x; e.z = z; e.place = nS;
      if (CE0) { if (t.rafales.length === 6) return; e.depuis = e.debut; e.debut = JAMAIS; e.tenue = false; } else e.debut += H0;
      t.rafales.push(e);
      source(x, z, e.vx, e.vz, e.debut, e.duree, e.rayon, e.force, 0);
    });

    /* --- front de rafales : l’air froid craché par l’orage s’étale en cercle --- */
    if (C.front) {
      var cf = !CHAMP && cellules[0] || { x: CEN.x - 9000, z: CEN.z + 12000 }, fr = C.front;
      front = t.front = { x: nb(fr.x, cf.x), z: nb(fr.z, cf.z), debut: CE0 ? JAMAIS : nb(fr.debut, 0) + H0, vitesse: nb(fr.vitesse, 11 + 2 * r()), force: borne(nb(fr.force, 9 + 3 * r()), 0, 20), rayon0: 1800, rayon: 0, k: 0 };
      /* sans date imposée, il est déjà en route et balaie l’aéroport entre la cinquième et la dixième minute */
      front.retard = fini(fr.debut) ? null : 300 + 300 * r();
      if (!CE0 && front.retard !== null) front.debut = lacher(H0);
    }
    function lacher(T) { return T + front.retard - max(0, hyp(front.x - CEN.x, front.z - CEN.z) - front.rayon0) / front.vitesse; }
    /* --- inversion : au-dessus, un autre vent --- */
    if (C.inversion) {
      var iv = C.inversion, fi = borne(nb(iv.force, 10), 0, 25), di = nb(iv.de, W.de) * RAD;
      inversion = t.inversion = { y: nb(iv.y, 180) + CEN.alt, epaisseur: borne(nb(iv.epaisseur, 70), 25, 600), de: cap360(di / RAD), force: fi, ux: -sin(di) * fi, uz: cos(di) * fi, dx: -sin(di), dz: cos(di), creux: 9, k: 2 * PI / 950, c: 0.5 * fi };
    }
    /* --- brume de mer : un banc bas qui remonte vers la terre --- */
    if (C.brume) {
      var br = C.brume, vb = nb(br.vers, W.de + 180) * RAD;
      brume = t.bancDeBrume = { texte: CE0 ? 'Banc de brume, il avance vers la piste.' : 'Banc de brume sur la mer, il avance vers la côte.', dx: sin(vb), dz: -cos(vb), p: 0, vitesse: nb(br.vitesse, 4 + 2 * r()), haut: nb(br.haut, 150 + 60 * r()) + CEN.alt, visibilite: borne(nb(br.visibilite, 420 + 180 * r()), 150, 4000) };
      /* position : distance qui sépare le bord du banc du milieu de l’aéroport, au début (positive : il n’est pas encore là) */
      brume.position = nb(br.position, 3200 + 1500 * r());
      brume.p0 = CE0 ? -JAMAIS : (CEN.x * brume.dx + CEN.z * brume.dz) - brume.position - brume.vitesse * H0;
    }
    /*
     * En voyage, ce qui met à l’épreuve attend l’avion : au départ tout commence avec le vol ; à l’arrivée, rafales, front et banc de brume se forment
     * quand il est à neuf minutes de là. Une rafale reste à pleine force tant qu’il n’est pas à sa porte.
     */
    var armee = !CE0, tArme = -1e9;
    function naitreRafale(e, debut) {
      var q = e.place * PAS, l; e.debut = debut; e.tenue = false;
      if (e.avant !== null) { l = lieuRafale(e); e.x = l.x - 0.4 * e.duree * e.vx; e.z = l.z - 0.4 * e.duree * e.vz; }
      SR[q] = e.x; SR[q + 1] = e.z; SR[q + 4] = debut; SR[q + 9] = hauteur(e.x, e.z); SR[q + 10] = hauteur(e.x + e.vx * e.duree, e.z + e.vz * e.duree);
    }
    function armer(T, depart) {
      var k, e, d, m = 40000;
      armee = true; A[4] = NaN; tArme = depart ? -1e9 : T;
      t.rafales.forEach(function (e) { naitreRafale(e, T + (depart ? e.depuis : 0)); });
      if (front) {          /* il sort du plus proche orage */
        for (k = 0; CHAMP && k < NC; k++) { e = cellules[k]; if (T < e.debut || T > e.debut + e.duree) continue; d = hyp(e.x + e.vx * (T - e.debut) - CEN.x, e.z + e.vz * (T - e.debut) - CEN.z); if (d < m) { m = d; front.x = e.x + e.vx * (T - e.debut); front.z = e.z + e.vz * (T - e.debut); } }
        front.debut = front.retard === null ? T + C.front.debut : lacher(T); front.passe = front.debut + (hyp(front.x - CEN.x, front.z - CEN.z) - front.rayon0) / front.vitesse;
      }
      if (brume) {          /* au départ, à la distance dite du milieu du terrain ; à l’arrivée, elle aura gagné le seuil quand l’avion s’y présentera */
        e = depart || fini(C.brume.position) ? CEN : PI0; d = e === CEN ? brume.position : 0.5 * brume.vitesse * hyp(t.sujet.x - CEN.x, t.sujet.z - CEN.z) / max(40, nb(t.sujet.vsol, 80));
        brume.p0 = (e.x * brume.dx + e.z * brume.dz) - d - brume.vitesse * T;
      }
    }
    function desarmer() { armee = false; A[4] = NaN; t.rafales.forEach(function (e) { e.debut = SR[e.place * PAS + 4] = JAMAIS; }); if (front) front.debut = JAMAIS; if (brume) brume.p0 = -JAMAIS; }
    function guetter(T) {
      var S = t.sujet, d = hyp(S.x - CEN.x, S.z - CEN.z), k, e, u;
      if (!armee) { if (d < borne(540 * nb(S.vsol, 80), 15000, 60000)) armer(T, false); return; }
      for (k = 0; k < t.rafales.length; k++) {
        e = t.rafales[k]; u = (T - e.debut) / e.duree;
        if (hyp(S.x - e.x, S.z - e.z) < borne(0.2 * e.duree * nb(S.vsol, 80), 2500, 7000)) { e.tenue = false; continue; }
        if (u >= 1) naitreRafale(e, T); else if (e.tenue || u > 0.35 && u < 0.4) { e.tenue = true; e.debut = SR[e.place * PAS + 4] = T - 0.35 * e.duree; }
      }
    }
    /* une autre piste est en service : les orages à venir l’éviteront, et ce qui attendait l’avion l’attend là */
    function viser(p) {
      if (!p || !fini(p.x) || !fini(p.z) || (abs(p.x - PI0.x) + abs(p.z - PI0.z) < 1 && p.cap === PI0.cap)) return;
      PI0 = { x: p.x, z: p.z, cap: nb(p.cap, 0) }; calmesA = enAbsolu(couloirs(PI0));
      t.rafales.forEach(function (e) { if (armee && e.avant !== null && hyp(t.sujet.x - e.x, t.sujet.z - e.z) > 7000) naitreRafale(e, t.temps); });
    }

    /* --- ondes sous le vent des reliefs --- */
    var ondule = !!(M && M.hauteur) && opt.relief !== false && W.force >= 5, passee = null, chantier = null, tOnde = -1e9, tChantier = 0, attente = null;
    function preparerOndes(x, z) { return ondes(M, W.de, 1.35 * W.force, borne(0.030 * W.force * W.force, 0, 6.5), x, z, !!CE0); }
    if (ondule && !CE0) { chantier = preparerOndes(CEN.x - 44800, CEN.z - 36000); chantier.avance(JAMAIS); onde = chantier.onde.g ? chantier.onde : null; chantier = null; }
    t.ondes = onde;
    /* en voyage, la grille suit l’avion : la prochaine se calcule par petits morceaux en huit secondes de vol, puis prend la place de l’autre en vingt */
    function suivreRelief(T, saut) {
      var S = t.sujet, v = S.v, k = v ? hyp(v.x, v.z) : 0, bord = onde ? min(S.x - onde.x0, onde.x0 + (RN - 1) * RP - S.x, S.z - onde.z0, onde.z0 + (RM - 1) * RP - S.z) : 0;
      if (saut) { chantier = passee = attente = null; tOnde = -1e9; if (bord < 14000) onde = t.ondes = null; } else if (passee && T > tOnde + 20) passee = null;
      if (!chantier && !passee && bord < 14000 && S.y < (onde ? onde.y0 : CEN.alt) + 8500) {
        if (attente === null) attente = T;
        if (M.solPret && !M.solPret(S.x, S.z) && T - attente < 40) return;          /* le relief d’ici n’est pas encore arrivé */
        k = k > 20 ? 20000 / k : 0; attente = null; tChantier = T;
        chantier = preparerOndes(Math.round((S.x + OX + (k ? v.x * k : 0)) / RP) * RP - 44000 - OX, Math.round((S.z + OZ + (k ? v.z * k : 0)) / RP) * RP - 36000 - OZ);
      }
      if (chantier && chantier.avance(saut ? JAMAIS : Math.ceil(chantier.total * (T - tChantier) / 8) - chantier.fait)) {
        passee = onde; onde = chantier.onde; chantier = null; if (!saut) tOnde = T; t.ondes = onde.g ? onde : null;
      }
    }

    /* ---------------------------------------------------------------- 4. les champs */
    var A = new Float64Array(5);          /* cumul x, y, z ; 3 : force des remous ; 4 : instant où l’on a placé les sources */
    A[4] = NaN;

    /* où en sont sources, cellules et front à l’instant « temps » */
    function placer(temps) {
      A[4] = temps;
      var q, j, u, e, dt;
      for (j = 0; j < nS; j++) {
        q = j * PAS; dt = temps - SR[q + 4]; u = dt / SR[q + 5];
        if (u <= 0 || u >= 1) { SR[q + 14] = 0; continue; }
        SR[q + 11] = SR[q] + SR[q + 2] * dt; SR[q + 12] = SR[q + 1] + SR[q + 3] * dt; SR[q + 15] = mel(SR[q + 9], SR[q + 10], u);
        if (SR[q + 8] === 0) {          /* la rafale grandit en s’affaiblissant */
          SR[q + 13] = SR[q + 6] * (0.78 + 0.55 * u); SR[q + 14] = SR[q + 7] * lisse(0, 0.2, u) * (1 - lisse(0.6, 1, u)) * 1.2840254 / SR[q + 13];
        } else {
          SR[q + 13] = SR[q + 6]; e = lisse(0, 0.18, u) * (1 - lisse(0.72, 1, u));
          SR[q + 14] = SR[q + 8] === 2 ? 0.5 * SR[q + 7] * e : SR[q + 7] * e * 1.2840254 / SR[q + 13];
        }
      }
      for (j = 0; j < cellules.length; j++) {
        e = cellules[j]; dt = temps - e.debut; u = dt / e.duree; q = j * 6;
        CE[q] = e.x + e.vx * dt; CE[q + 1] = e.z + e.vz * dt; CE[q + 2] = e.rayon; CE[q + 3] = u <= 0 || u >= 1 ? 0 : e.force * lisse(0, 0.18, u) * (1 - lisse(0.72, 1, u)); CE[q + 4] = e.sommet; CE[q + 5] = e.grele ? 1 : 0;
      }
      if (front) {
        dt = temps - front.debut; front.rayon = front.rayon0 + front.vitesse * max(0, dt);
        front.k = front.force * lisse(0, 150, dt) * (1 - lisse(1900, 2700, dt)) * sqrt(sqrt(front.rayon0 / front.rayon)); if (CE0) front.k *= lisse(tArme, tArme + 90, temps);
      }
      if (brume) brume.p = brume.p0 + brume.vitesse * temps;
    }

    /* rafales, courants des orages, front : résultat ajouté à A */
    function souffles(x, y, z, fines) {
      var j, q, dx, dz, r2, R, a, f, k, g;
      for (j = 0; j < nS; j++) {
        q = j * PAS; k = SR[q + 14]; if (k < 1e-6) continue;
        g = SR[q + 8]; if (fines && g > 1) continue;
        dx = x - SR[q + 11]; dz = z - SR[q + 12]; r2 = dx * dx + dz * dz; R = SR[q + 13]; a = r2 / (R * R);
        if (a > 7.3) continue;
        a *= a; f = k * exp(-0.25 * a); profil(g, y - SR[q + 15]);
        A[0] += dx * f * GP[1]; A[2] += dz * f * GP[1]; A[1] -= 2 * f * (1 - 0.5 * a) * GP[0];
        if (g < 2) A[3] += 0.09 * k * R * exp(-0.25 * a);
      }
      if (front && front.k > 0.01) {
        dx = x - front.x; dz = z - front.z; r2 = sqrt(dx * dx + dz * dz) + 1e-6; a = front.rayon - r2;
        if (a > -900 && a < 11000) {
          var E = exp(-a / 2600), D = 1 / (1 + exp(-a / 95)), c = exp(-r2 * r2 / 2.25e6), V = front.k * E * D * (1 - c);
          var dV = V * (1 / 2600 - (1 - D) / 95) + front.k * E * D * c * 2 * r2 / 2.25e6;
          f = CE0 ? hauteur(x, z) : 0; profil(3, y - f);
          A[0] += dx / r2 * V * GP[1]; A[2] += dz / r2 * V * GP[1]; A[1] -= (dV + V / r2) * GP[0];
          A[3] += 0.9 * front.k * exp(-(a - 350) * (a - 350) / 5e5) * exp(-(y - f) / 900) * 0.18;
        }
      }
    }

    /* l’onde de relief au point (x, y, z), ajoutée à A ; f : sa part pendant qu’une grille remplace l’autre */
    function rabattre(onde, f, x, y, z) {
      var a = (x - onde.x0) / RP, b = (z - onde.z0) / RP, p, q, s, c, h, u;
      if (!(a > 1 && b > 1 && a < RN - 2 && b < RM - 2 && y > onde.y0)) return;
      /* parabole-spline : surface à pente continue, dérivée exacte */
      p = floor(a + 0.5); q = floor(b + 0.5); a -= p; b -= q;
      var w0 = 0.5 * (0.5 - a) * (0.5 - a), w1 = 0.75 - a * a, w2 = 0.5 * (0.5 + a) * (0.5 + a), g = onde.g, o = (q - 1) * RN + p - 1;
      var l0 = g[o] * w0 + g[o + 1] * w1 + g[o + 2] * w2, d0 = g[o] * (a - 0.5) - g[o + 1] * 2 * a + g[o + 2] * (a + 0.5); o += RN;
      var l1 = g[o] * w0 + g[o + 1] * w1 + g[o + 2] * w2, d1 = g[o] * (a - 0.5) - g[o + 1] * 2 * a + g[o + 2] * (a + 0.5); o += RN;
      var l2 = g[o] * w0 + g[o + 1] * w1 + g[o + 2] * w2, d2 = g[o] * (a - 0.5) - g[o + 1] * 2 * a + g[o + 2] * (a + 0.5);
      var v0 = 0.5 * (0.5 - b) * (0.5 - b), v1 = 0.75 - b * b, v2 = 0.5 * (0.5 + b) * (0.5 + b);
      s = l0 * v0 + l1 * v1 + l2 * v2;
      c = ((d0 * v0 + d1 * v1 + d2 * v2) * onde.dx + (l0 * (b - 0.5) - l1 * 2 * b + l2 * (b + 0.5)) * onde.dz) / RP;
      /* près du sol, la pente est déjà dans le vent du monde (même loi en exp(−h/380)) : on prend le relais au-dessus. Seul endroit
         où ce champ, pris seul, n’est pas exactement conservatif : c’est la somme des deux qui compte */
      h = 1 - exp(-max(0, y - hauteur(x, z)) / 380); u = (y - onde.y0) / onde.h; a = u * exp(2 * (1 - u));
      A[1] += h * c * u * a * f; b = -h * s * 2 * (1 - u) * a / onde.h * f; A[0] += b * onde.dx; A[2] += b * onde.dz;
      A[3] += 0.10 * onde.force * h * lisse(0.3, 1, abs(c) / onde.force) * exp(-(y - onde.y0) / 2500) * f;
    }

    function champ(x, y, z, temps) {
      var p, q, a, b, s, c, h, u;
      if (temps !== A[4]) placer(temps);
      A[0] = A[1] = A[2] = A[3] = 0;
      if (nS || front) souffles(x, y, z, false);
      if (inversion) {
        /* surface d’inversion ondulée : l’air glisse en suivant ses vagues, ce qui ajoute la petite composante verticale */
        q = inversion; u = ((x + OX) * q.dx + (z + OZ) * q.dz - q.c * temps) * q.k; b = q.creux * sin(u);
        a = borne((y - b - q.y) / q.epaisseur + 0.5, 0, 1);
        if (a > 0) {
          s = a * a * (3 - 2 * a) * (1 - 0.45 * lisse(q.y + 700, q.y + 2600, y));
          A[0] += q.ux * s; A[2] += q.uz * s; A[1] += q.force * s * q.creux * q.k * cos(u);
          if (a < 1) A[3] += 0.35 * q.force * a * (1 - a);
        }
      }
      if (onde) {
        u = tOnde < 0 ? 1 : lisse(tOnde, tOnde + 20, temps);
        if (onde.g && u > 0) rabattre(onde, u, x, y, z);
        if (passee && passee.g && u < 1) rabattre(passee, 1 - u, x, y, z);
      }
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (CE[q + 3] < 0.01) continue;
        a = x - CE[q]; b = z - CE[q + 1]; c = (a * a + b * b) / (CE[q + 2] * CE[q + 2]);
        if (c < 5 && y < CE[q + 4] + 800) A[3] += (C.averses ? 2.5 : 6.5) * CE[q + 3] * exp(-c) * (0.35 + 0.65 * lisse(F.base - 500, F.base + 400, y)) * (1 - lisse(CE[q + 4], CE[q + 4] + 800, y));
      }
      if (A[3] > 0.04) {
        h = CE0 ? hauteur(x, z) : 0; s = A[3] * C.remous * lisse(-4, 25, y - h); a = x + OX - wx * W.force * 0.9 * temps; b = z + OZ - wz * W.force * 0.9 * temps;
        RE[0] = RE[1] = RE[2] = 0;
        RE[3] = a / 380; RE[4] = y / 380 + temps * 0.011; RE[5] = b / 380; remousBrut(0.62);
        RE[3] = a / 130 + 41; RE[4] = y / 130 + temps * 0.03; RE[5] = b / 130; remousBrut(0.38);
        RE[3] = a / 47; RE[4] = y / 47 + 9 + temps * 0.08; RE[5] = b / 47; remousBrut(0.20);
        A[0] += s * RE[0]; A[1] += s * RE[1] * min(1, (y - h) / 40); A[2] += s * RE[2];
      }
    }
    t.vent = function (x, y, z, temps, s) {
      s = s || { x: 0, y: 0, z: 0 };
      champ(x, y, z, temps === undefined ? t.temps : temps);
      s.x = A[0]; s.y = A[1]; s.z = A[2];
      return s;
    };
    t.ajouter = function (x, y, z, temps, s) {
      champ(x, y, z, temps === undefined ? t.temps : temps);
      s.x += A[0] * t.poids; s.y += A[1] * t.poids; s.z += A[2] * t.poids;
      return s;
    };
    t.brancher = function (vent) { return function (x, y, z, temps, s) { return t.ajouter(x, y, z, temps, vent(x, y, z, temps, s)); }; };
    /* force des remous (m/s efficaces), pour le bruit de la cellule, les verres qui tremblent, l’étiquette « turbulences » */
    t.remous = function (x, y, z) { champ(x, y, z, t.temps); return A[3]; };

    /* ---------------------------------------------------------------- pluie, grêle, nuages, brume, température, givre */
    function cel(x, z, large) {          /* averse d’une cellule, 0..1 : contour déchiqueté, noyaux multiples */
      var p, q, a, b, c, s = 1, R;
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (CE[q + 3] < 0.01) continue;
        a = x - CE[q]; b = z - CE[q + 1]; R = CE[q + 2]; c = (a * a + b * b) / (R * R * large);
        if (c > 9) continue;
        c *= 1 + 0.75 * bruit2(a / (0.95 * R) + 13 * GR[p] + 3, b / (0.95 * R)) + 0.35 * bruit2(a / (0.36 * R) + 13 * GR[p], b / (0.36 * R) + 5);
        s *= 1 - min(0.99, 1.12 * CE[q + 3] * exp(-c) * (1 + 0.25 * bruit2(a / (0.5 * R) + 31, b / (0.5 * R) + 7 * GR[p])));
      }
      return 1 - s;
    }
    /* y, facultatif : au-dessus des nuages il ne pleut plus ; au cœur d’un orage, il pleut jusque très haut */
    function pluie(x, z, y) {
      var p = C.pluie, c = cellules.length ? cel(x, z, 0.72) : 0, g;
      if (y !== undefined) { p *= 1 - lisse(F.base + 300, F.base + 1500, y); c *= 1 - lisse(6000, 8000, y); }
      if (p + c < 0.004) return 0;
      g = bruit2((x + OX - wx * W.force * t.temps) / 1500, (z + OZ - wz * W.force * t.temps) / 1500);
      return 1 - (1 - borne(p * (1 + 0.28 * g), 0, 1)) * (1 - borne(c * (1 + 0.16 * g), 0, 1));
    }
    t.pluie = function (x, z, y) { if (A[4] !== t.temps) placer(t.temps); return pluie(x, z, y); };
    t.grele = function (x, y, z) {
      var p, q, a, b, s = 0;
      if (A[4] !== t.temps) placer(t.temps);
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (!CE[q + 5] || CE[q + 3] < 0.5) continue;
        a = x - CE[q]; b = z - CE[q + 1];
        s = max(s, CE[q + 3] * exp(-(a * a + b * b) / (0.14 * CE[q + 2] * CE[q + 2])) * (1 - lisse(CE[q + 4] - 2500, CE[q + 4], y)) * lisse(0.68, 0.95, CE[q + 3]) * 1.3);
      }
      return min(1, s);
    };
    function nuage(x, y, z) {
      var n = F.nuages, B = F.base, st = lisse(0.62, 0.80, n), s = 0, p, q, a, b;
      if (y > B - 60 && y < B + EPAIS + 60) s = st * lisse(B - 50, B + 50, y) * (1 - lisse(B + EPAIS - 60, B + EPAIS + 40, y));
      if (st < 1 && n > 0.03 && y > B - 60 && y < B + 620) {
        a = 0.5 + 0.5 * bruit2((x + OX - wx * W.force * 1.4 * t.temps) / 1100 + 7, (z + OZ - wz * W.force * 1.4 * t.temps) / 1100);
        s = max(s, (1 - st) * lisse(1 - n, 1.12 - n, a) * lisse(B - 40, B + 60, y) * (1 - lisse(B + 300, B + 600, y)));
      }
      for (p = 0; p < cellules.length; p++) {
        q = p * 6; if (CE[q + 3] < 0.05) continue;
        a = x - CE[q]; b = z - CE[q + 1]; a = sqrt(a * a + b * b) / CE[q + 2];
        s = max(s, (1 - lisse(0.95, 1.3, a)) * lisse(0.05, 0.3, CE[q + 3]) * lisse(B - 60, B + 40, y) * (1 - lisse(CE[q + 4] - 300, CE[q + 4] + 200, y)));
      }
      return s;
    }
    var vu = -1;                               /* « dans un nuage » vu par le décor, prioritaire autour de l’avion */
    t.nuage = function (x, y, z) {
      if (A[4] !== t.temps) placer(t.temps);
      if (vu >= 0 && abs(x - t.sujet.x) + abs(y - t.sujet.y) + abs(z - t.sujet.z) < 400) return vu;
      return nuage(x, y, z);
    };
    t.temperature = function (y) {
      var T0 = C.temperature, T;
      T = y < C.iso0 && C.iso0 > 50 ? T0 * (1 - y / C.iso0) : (C.iso0 > 50 ? 0 : T0) - 0.0065 * (y - (C.iso0 > 50 ? C.iso0 : 0));
      if (inversion) T += 5 * lisse(inversion.y - inversion.epaisseur, inversion.y + inversion.epaisseur, y) * (1 - lisse(inversion.y + 300, inversion.y + 1800, y));
      return T;
    };
    t.givrage = function (x, y, z) { return givre(t, C, x, y, z, cellules.length > 0); };
    t.brume = function (x, y, z) {
      if (!brume) return 0;
      if (A[4] !== t.temps) placer(t.temps);
      var B = brume, l = -(x + OX) * B.dz + (z + OZ) * B.dx, s = B.p + 420 * bruit2(l / 1900, t.temps / 400) + 130 * bruit2(l / 520 + 9, t.temps / 160) - (x * B.dx + z * B.dz);
      if (s <= 0) return 0;
      /* elle s’effiloche en entrant dans les terres et ne grimpe pas les collines ; loin de chez nous, un banc de trente kilomètres autour du terrain */
      var h = B.haut - CEN.alt, p = lisse(0, 750, s) * (1 - lisse(CEN.alt + h * 0.75, CEN.alt + h * 1.2, y)) * (1 - lisse(CEN.alt + h * 0.35, CEN.alt + h * 0.9, hauteur(x, z)));
      return CE0 ? p * (1 - lisse(24000, 36000, hyp(x - CEN.x, z - CEN.z))) * lisse(tArme, tArme + 120, t.temps) : p;
    };
    t.visibilite = function (x, y, z) {
      if (A[4] !== t.temps) placer(t.temps);
      var c = cellules.length ? cel(x, z, 0.72) : 0, i = 1 / C.visibilite;
      if (c > 0.02) i += c * sqrt(c) / 1700;
      if (brume) i += t.brume(x, y, z) / brume.visibilite;
      return borne(1 / i, 60, 90000);
    };

    /* ---------------------------------------------------------------- 5. l’horloge : éclairs, temps local */
    var FL = new Float64Array(5 * 4), nF = 0, tLocal = 0, tVersion = -1e9, L = { n: C.nuages, v: C.visibilite, p: C.pluie }, D = { n: C.nuages, v: C.visibilite, p: C.pluie }, POOL = [], iP = 0, neuf = true;
    for (i = 0; i < 24; i++) POOL.push({ t: 'eclair', temps: 0, x: 0, y: 0, z: 0, sol: false, ySol: 0, energie: 0, distance: 0, delai: 0, graine: 0 });

    function tonner(e, n, debut) { e.r = hasard(Math.imul(graine + n, 0x27d4eb2d) >>> 0); e.suivant = e.cadence ? debut - Math.log(1 - e.r()) * 60 / e.cadence : JAMAIS; }
    function amorcer() { if (!CHAMP) cellules.forEach(function (e, j) { tonner(e, 101 * (j + 1), H0); }); }
    /* tirages en nombre fixe par éclair : la suite est la même à 20 ou 120 images par seconde */
    function foudre(e, muet) {
      var a = e.r() * 2 * PI, d = e.rayon * 0.8 * sqrt(e.r()), u = e.r(), s = e.r(), h = e.r(), x, z, q;
      var part = lisse(0, 0.18, (e.suivant - e.debut) / e.duree) * (1 - lisse(0.72, 1, (e.suivant - e.debut) / e.duree));
      x = e.x + e.vx * (e.suivant - e.debut) + sin(a) * d; z = e.z + e.vz * (e.suivant - e.debut) - cos(a) * d;
      if (!muet && u >= part * t.rang && u < part * (t.rang + t.poids) && !(CHAMP && hyp(x - t.sujet.x, z - t.sujet.z) > 45000)) {
        q = POOL[iP = (iP + 1) % POOL.length];
        q.temps = e.suivant; q.x = x; q.z = z; q.ySol = hauteur(x, z); q.sol = s < 0.35; q.y = q.sol ? F.base + 250 : F.base + 900 + 2600 * h; q.energie = borne(0.35 + 0.65 * h * h + (q.sol ? 0.15 : 0), 0, 1); q.graine = floor(h * 65535);
        var S = t.sujet, dy = q.sol ? max(0, S.y - q.y) + max(0, q.ySol - S.y) : q.y - S.y;          /* un éclair au sol : on entend son point le plus proche */
        q.distance = sqrt((x - S.x) * (x - S.x) + (z - S.z) * (z - S.z) + dy * dy); q.delai = q.distance / 340;
        if (t.eclairs.length >= 12) t.eclairs.shift(); t.eclairs.push(q);
        d = nF++ % 5 * 4; FL[d] = e.suivant; FL[d + 1] = q.energie / (1 + q.distance * q.distance / 1.4e8); FL[d + 2] = 0.05 + 0.05 * s; FL[d + 3] = 0.13 + 0.12 * h;
      }
      e.suivant += -Math.log(1 - e.r()) * 60 / e.cadence;
    }
    function lueur(temps) {
      var s = 0, j, d, k, f;
      for (j = 0; j < 5; j++) {          /* trois décharges de plus en plus faibles par éclair */
        k = j * 4; d = temps - FL[k]; if (d < 0 || d > 1.2 || !FL[k + 1]) continue;
        f = exp(-d / 0.055); if (d > FL[k + 2]) f = max(f, 0.75 * exp(-(d - FL[k + 2]) / 0.05)); if (d > FL[k + 3]) f = max(f, 0.55 * exp(-(d - FL[k + 3]) / 0.16));
        s = max(s, f * FL[k + 1]);
      }
      return min(1, s);
    }
    function publier() {
      var m = t.monde; m.nuages = Math.round(L.n * 500) / 500; m.visibilite = Math.round(L.v); m.pluie = Math.round(L.p * 500) / 500;
      D.n = L.n; D.v = L.v; D.p = L.p; tVersion = t.temps; t.versionMonde++;
    }
    /* temps « local », celui que l’image doit montrer à l’avion : brume et averses s’épaississent en y entrant */
    function local(pas) {
      var S = t.sujet, k = neuf ? 1 : 1 - exp(-pas / 2.5), n = C.nuages, v = C.visibilite, p = C.pluie, c, q, j, a;
      if (cellules.length) {
        c = cel(S.x, S.z, 0.72); p = 1 - (1 - p) * (1 - c * (1 - lisse(F.base + 300, F.base + 1500, S.y)));
        for (j = 0, a = 0; j < cellules.length; j++) { q = j * 6; a = max(a, lisse(2.2, 1.1, hyp(S.x - CE[q], S.z - CE[q + 1]) / CE[q + 2]) * lisse(0.05, 0.4, CE[q + 3])); }
        n = mel(n, max(n, C.averses ? 0.85 : 0.97), a);
      }
      if (cellules.length || brume) v = t.visibilite(S.x, S.y, S.z);
      if (v < 500) v = 500;                                              /* plancher de monde.js */
      L.n += (n - L.n) * k; L.p += (p - L.p) * k; L.v = 1 / (1 / L.v + (1 / v - 1 / L.v) * k); neuf = false;
      /* refaire le ciel coûte cher au téléphone : seulement si cela se voit, et jamais plus d’une fois toutes les deux secondes */
      if (!fond && t.temps - tVersion > 2 && (abs(L.n - D.n) > 0.03 || abs(L.p - D.p) > 0.05 || abs(Math.log(L.v / D.v)) > 0.09)) publier();
    }
    t.maj = function (dt, sujet, dansNuage) {
      var j, e, T;
      /* l’état de vol porte sa propre horloge, celle que reçoit milieu.vent : on la suit, sauts compris (« Recommencer ») */
      T = sujet && fini(sujet.temps) ? sujet.temps : t.temps + borne(nb(dt, 0), 0, 5);
      if (T < t.temps - 1e-6 || T > t.temps + 30) t.caler(T);
      dt = T - t.temps; t.temps = T;
      if (sujet && !fond) { t.sujet.x = nb(sujet.x, t.sujet.x); t.sujet.y = nb(sujet.y, t.sujet.y); t.sujet.z = nb(sujet.z, t.sujet.z); }
      vu = fini(dansNuage) ? borne(dansNuage, 0, 1) : -1;
      if (CE0) {
        if (CHAMP && (T - tSeme > 5 || hyp(t.sujet.x + OX - xSeme, t.sujet.z + OZ - zSeme) > 2500)) semer(T);
        guetter(T); if (ondule) suivreRelief(T, false);
      }
      placer(t.temps);
      for (j = 0; j < cellules.length; j++) { e = cellules[j]; e.cx = CE[j * 6]; e.cz = CE[j * 6 + 1]; e.vie = CE[j * 6 + 3] * t.poids; }
      for (;;) {          /* dans l’ordre du temps, quelle que soit la cellule */
        for (e = null, j = 0; j < cellules.length; j++) if (cellules[j].suivant <= t.temps && (!e || cellules[j].suivant < e.suivant)) e = cellules[j];
        if (!e) break;
        foudre(e, false);
      }
      t.lueur = nF ? lueur(t.temps) : 0;
      tLocal += dt; if (tLocal > 0.25 || neuf) { local(neuf ? 0.25 : tLocal); tLocal = 0; }
      return t;
    };
    /* doux : l’avion n’a pas sauté, c’est ce temps-ci qui commence à compter ; ses ondes viendront à leur heure */
    t.caler = function (temps, doux) {
      t.temps = nb(temps, 0); if (!doux) t.eclairs.length = 0; nF = 0; FL.fill(0); t.lueur = 0; amorcer();
      if (CE0) {
        for (i = 0; CHAMP && i < NC; i++) liberer(i);
        if (CHAMP) semer(t.temps);
        if (o.depart) armer(H0, true); else desarmer();
        if (ondule) { if (doux) chantier = passee = null; suivreRelief(t.temps, !doux); }
      }
      cellules.forEach(function (e) { while (e.suivant <= t.temps) foudre(e, true); });
      placer(t.temps); neuf = true; tVersion = -1e9; local(0.25); if (RADAR) { RADAR.vider(); ALERTE.vider(); }
      return t;
    };

    /* ---------------------------------------------------------------- radar et alerte */
    /* ce qui fait un cisaillement en ce point : rafales, fronts (et l’inversion si « tout »), sans l’ascendance des orages */
    function coupe(x, y, z, tout) {
      var m; A[0] = A[1] = A[2] = 0; if (nS || front) souffles(x, y, z, true);
      if (tout && inversion) { m = lisse(inversion.y - inversion.epaisseur / 2, inversion.y + inversion.epaisseur / 2, y); A[0] += inversion.ux * m; A[2] += inversion.uz * m; }
      return A;
    }
    function danger(x, z) {          /* une source de cisaillement à moins de treize kilomètres, et l’avion assez bas pour s’en soucier */
      var j, q, S = t.sujet; if (!nS || S.y - (CE0 ? hauteur(S.x, S.z) : 0) >= 1000) return false;
      for (j = 0; j < nS; j++) { q = j * PAS; if (SR[q + 8] < 2 && SR[q + 14] > 1e-3 && hyp(SR[q + 11] - x, SR[q + 12] - z) < 13000) return true; }
      return false;
    }
    function actif() { if (!(nS || front || inversion)) return false; if (t.temps !== A[4]) placer(t.temps); return true; }
    var RADAR = fond ? null : antenne(t, { pluie: pluie, coupe: coupe, hauteur: hauteur, danger: danger }), ALERTE = fond ? null : guet(t, { actif: actif, coupe: coupe, hauteur: hauteur });
    if (fond) { t._coupe = function (x, y, z, tout) { if (A[4] !== t.temps) placer(t.temps); return coupe(x, y, z, tout); }; t._danger = danger; t._actif = actif; t._local = L; t._viser = viser; t._vent = { x: wx * W.force, z: wz * W.force }; } else {
      t.radar = function (x, z, cap, portee, taille) { if (A[4] !== t.temps) placer(t.temps); return RADAR.image(x, z, cap, portee, taille); };
      t.cisaillement = ALERTE.lire;
    }

    t.centre = CEN;
    t.deplacer = function (dx, dz) {
      var j, q, e;
      OX += dx; OZ += dz; CEN.x -= dx; CEN.z -= dz;
      if (onde) { onde.x0 -= dx; onde.z0 -= dz; }
      if (passee) { passee.x0 -= dx; passee.z0 -= dz; }
      if (chantier) chantier.deplacer(dx, dz);
      for (j = 0; j < nS; j++) { q = j * PAS; SR[q] -= dx; SR[q + 1] -= dz; SR[q + 11] -= dx; SR[q + 12] -= dz; }
      for (j = 0; j < cellules.length; j++) { e = cellules[j]; q = j * 6; e.x -= dx; e.z -= dz; e.cx -= dx; e.cz -= dz; CE[q] -= dx; CE[q + 1] -= dz; }
      for (j = 0; j < t.rafales.length; j++) { e = t.rafales[j]; e.x -= dx; e.z -= dz; }
      if (CE0) { PI0.x -= dx; PI0.z -= dz; }
      if (front) { front.x -= dx; front.z -= dz; }
      if (brume) { q = dx * brume.dx + dz * brume.dz; brume.p0 -= q; brume.p -= q; }
      if (!fond) { t.sujet.x -= dx; t.sujet.z -= dz; }
      for (j = 0; j < POOL.length; j++) { POOL[j].x -= dx; POOL[j].z -= dz; }          /* t.eclairs montre ces mêmes objets */
    };
    t.bulletin = function (q) { return bulletin(t, q || {}); };
    t.detruire = function () { cellules.length = 0; t.eclairs.length = 0; if (RADAR) RADAR.fermer(); };
    if (o.depart) { if (CHAMP) semer(t.temps); armer(H0, true); if (ondule) suivreRelief(t.temps, true); }
    amorcer(); cellules.forEach(function (e) { while (e.suivant <= t.temps) foudre(e, true); }); placer(t.temps);
    return t;
  }

  /* ---------- en voyage ---------- */
  /*
   * Plusieurs temps à la fois : celui d’où l’on vient, celui où l’on va. Chacun est un moteur, ancré à son aéroport, avec son vent, ses orages et ses
   * nuages à lui ; l’avion reçoit leur mélange. La part de l’arrivée suit la route (rien avant le tiers, tout aux deux tiers) et ne varie jamais de plus
   * d’un centième par seconde. Le monde, lui, n’est mis au courant que de loin en loin (refaire le ciel coûte cher) : l’écart entre le vent du moment et
   * celui qu’il souffle est ajouté ici, si bien que l’avion ne sent aucune marche.
   */
  var MARCHE = 90, PRES = 8;          /* secondes au moins pour passer d’un temps à l’autre ; orages montrés au jeu */
  function voyage(o) {
    var opt = o.options, M = o.monde || opt.monde || null, OX = nb(opt.origine && opt.origine.x, 0), OZ = nb(opt.origine && opt.origine.z, 0), c0 = opt.centre;
    var F = { nuages: 0, base: 0 }, N = [], but = null, chef = null, HO = { temps: 0 }, AV = new Float64Array(3), W = { x: 0, z: 0, rafales: 0 }, EX = 0, EZ = 0, vuDe = NaN, vuF = NaN, vu = -1, neuf = true, tPoids = 0, tVersion = -1e9, tLocal = 0, flane = true, tFlane = -1e9, i;
    var S = { x: c0.x, y: nb(c0.alt, 0) + 300, z: c0.z, v: null, vsol: 0 }, D = { n: 0, v: 1, p: 0, b: 0, x: 0, z: 0, r: 0, h: 0, sol: 0, juste: false }, LO = { n: 0, v: 1, p: 0 }, G = [];
    for (i = 0; i < PRES; i++) G.push({ x: 0, z: 0, cx: 0, cz: 0, rayon: 0, vie: 0, force: 0, debut: 0, duree: 0, sommet: 0, grele: false, d: 0 });
    var C = { nuages: 0, base: 0, visibilite: 1, vent: { de: 0, force: 0, rafales: 0 }, pluie: 0, houle: 0, temperature: 0, iso0: 0, humidite: 0, remous: 1, cellules: 0, averses: false };
    var t = {
      type: '', fond: '', nom: '', ic: '', graine: 1, temps: nb(o.temps, nb(opt.horloge, 0)), config: C, reelle: null,
      monde: { nom: '', nuages: 0, base: 0, visibilite: 1, vent: { de: 0, force: 0, rafales: 0 }, pluie: 0, houle: 0, sol: 0 }, versionMonde: 0,
      sujet: S, part: 0, eclairs: [], lueur: 0, balayage: -1, cellules: [], rafales: [], front: null, inversion: null, bancDeBrume: null, ondes: null, centre: { x: c0.x, z: c0.z, alt: nb(c0.alt, 0) }
    };

    function fabriquer(d, depart) {
      var p = {}, k, e;
      for (k in d.options) p[k] = d.options[k];
      p.origine = { x: OX, z: OZ };
      e = moteur({ graine: d.graine, type: d.type, options: p, monde: M, sujet: S, eclairs: t.eclairs, temps: t.temps, depart: depart }, F);
      e.poids = 0; e.X = p.centre.x + OX; e.Z = p.centre.z + OZ; e.commande = d; e.cle = cleDe(d); e.eveille = depart; N.push(e);
      return e;
    }
    /* ce qui distingue deux temps, à part l’endroit */
    function cleDe(d) { return JSON.stringify([d.type, d.graine, d.options], function (k, v) { return /^(centre|piste|calmes|origine|monde|arrivee|horloge|date|etat)$/.test(k) ? undefined : v; }); }
    function lourd(sauf) { var e = null, k; for (k = 0; k < N.length; k++) if (N[k] !== sauf && (!e || N[k].poids > e.poids)) e = N[k]; return e; }

    t.destination = function (d) {
      var c = d && d.options && d.options.centre;
      flane = !(c && fini(c.x) && fini(c.z)); tFlane = -1e9;
      if (flane) but = null; else aller(d);
      return t;
    };
    function aller(d) {
      var q = d.options, c = q.centre, k, e, p;
      if (!d.type && !fini(q.nuages) && !q.vent) {          /* le même temps qu’ici, transposé là-bas : on laisse ce qui était posé à un endroit précis */
        e = chef; p = {}; for (k in e.commande.options) p[k] = e.commande.options[k];
        p.centre = c; p.piste = q.piste; p.calmes = p.arrivee = undefined; if (Array.isArray(p.cellules)) p.cellules = undefined; if (p.front && fini(p.front.x)) p.front = {}; if (p.rafales) p.rafales = p.rafales.filter(function (r) { return !fini(r.x); });
        d = { type: e.commande.type, graine: e.commande.graine, options: p };
      } else d = { type: d.type, graine: nb(d.graine, nb(q.graine, t.graine)), options: q };
      p = cleDe(d);
      for (k = 0, e = null; k < N.length; k++) if (N[k].cle === p && hyp(c.x + OX - N[k].X, c.z + OZ - N[k].Z) < 500) e = N[k];
      if (e) e._viser(q.piste); else e = fabriquer(d, false);
      if (e !== but) { e.deX = S.x + OX; e.deZ = S.z + OZ; e.acquis = e.poids; but = e; }
    }
    /* en promenade : le terrain le plus proche, les longues pistes d’abord ; on n’en change que pour un autre nettement plus près */
    function flaner() {
      var l = M && M.pistes || [], e = but || chef, ici = 1e12, b = 1e12, p = null, k, q, d;
      tFlane = t.temps;
      for (k = 0; k < l.length; k++) {
        q = l[k]; d = hyp(q.a.x - S.x, q.a.z - S.z) / (q.longueur + 500);
        if (hyp(q.a.x + OX - e.X, q.a.z + OZ - e.Z) < 4000) ici = min(ici, d); else if (d < b) { b = d; p = q; }
      }
      if (!p || b > 0.6 * ici) return;
      q = cos((C.vent.de - p.cap) * RAD) < 0 ? p.b : p.a;          /* le seuil face au vent */
      aller({ options: { centre: { x: (p.a.x + p.b.x) / 2, z: (p.a.z + p.b.z) / 2, alt: min(p.a.y, p.b.y) }, piste: { x: q.x, z: q.z, cap: q === p.a ? p.cap : cap360(p.cap + 180) } } });
    }

    /* la part de chacun. tout : l’avion a sauté (reprise, croisière passée), on ne lisse rien */
    function peser(dt, tout) {
      var pas = tout ? 1 : dt / MARCHE, Q = lourd(but), k, e, v, s = 0, av, a, b;
      for (k = N.length - 1; k >= 0; k--) {          /* ceux qui ne sont ni d’ici ni de là-bas s’effacent */
        e = N[k]; if (e === Q || e === but) continue;
        e.poids = max(0, e.poids - pas); tPoids = t.temps; s += e.poids;
        if (!e.poids) { e.detruire(); N.splice(k, 1); }
      }
      if (but) {
        a = hyp(S.x + OX - but.deX, S.z + OZ - but.deZ); b = hyp(S.x + OX - but.X, S.z + OZ - but.Z);
        v = flane || hyp(but.X - but.deX, but.Z - but.deZ) < 3000 ? 1 : lisse(0.3, 0.7, a / (a + b + 1)); v = but.acquis + (1 - but.acquis) * v;
        av = but.poids; but.poids = Q ? borne(v, av - pas, av + pas) : 1; if (but.poids !== av) tPoids = t.temps; s += but.poids;
      }
      if (Q) Q.poids = max(0, 1 - s);
      for (k = 0, s = 0; k < N.length; k++) { e = N[k]; e.rang = s; s += e.poids; }
      t.part = but ? but.poids : 0;
    }
    /* les grandeurs du mélange : ce que lisent le bulletin, le givre, les nuages */
    function melanger() {
      var k, e, p, c, iv = 0, il = 0, sol = 0, n = 0, w = C.vent, plus = null;
      C.nuages = C.base = C.pluie = C.houle = C.temperature = C.iso0 = C.humidite = C.remous = LO.n = LO.p = W.x = W.z = W.rafales = 0;
      for (k = 0; k < N.length; k++) {
        e = N[k]; p = e.poids; if (!p) continue; c = e.config; n++; if (!plus || p > plus.poids) plus = e;
        C.nuages += p * c.nuages; C.base += p * c.base; C.pluie += p * c.pluie; C.houle += p * c.houle; C.temperature += p * c.temperature; C.iso0 += p * c.iso0; C.humidite += p * c.humidite; C.remous += p * c.remous; iv += p / c.visibilite;
        W.x += p * e._vent.x; W.z += p * e._vent.z; W.rafales += p * c.vent.rafales; LO.n += p * e._local.n; LO.p += p * e._local.p; il += p / e._local.v; sol += p * e.centre.alt;
      }
      F.nuages = C.nuages; F.base = C.base; C.visibilite = 1 / iv; LO.v = 1 / il; w.rafales = W.rafales;
      if (n === 1) { w.force = plus.config.vent.force; w.de = plus.config.vent.de; } else { w.force = hyp(W.x, W.z); if (w.force > 0.05) w.de = cap360(Math.atan2(-W.x, W.z) / RAD); }
      t.centre.x = plus.centre.x; t.centre.z = plus.centre.z; t.centre.alt = sol; t.front = plus.front; t.inversion = plus.inversion; t.bancDeBrume = plus.bancDeBrume; t.ondes = plus.ondes; t.rafales = plus.rafales;
      if (plus !== chef) { chef = plus; t.type = plus.type; t.fond = plus.fond; t.nom = plus.nom; t.ic = plus.ic; t.graine = plus.graine; t.reelle = plus.reelle; C.cellules = plus.config.cellules; C.averses = plus.config.averses; }
      ecarter(souffle());
    }
    /* les orages les plus proches de l’avion d’abord ; une cellule commune à deux temps n’en fait qu’une */
    function grouper() {
      var k, j, i, e, c, l, d, q, n = 0;
      for (k = 0; k < N.length; k++) {
        e = N[k]; if (!e.poids) continue;
        for (j = 0, l = e.cellules; j < l.length; j++) {
          c = l[j]; if (c.vie < 0.005) continue;
          d = hyp(c.cx - S.x, c.cz - S.z); for (i = 0; i < n; i++) if (abs(G[i].cx - c.cx) + abs(G[i].cz - c.cz) < 1) break;
          if (i < n) { G[i].vie += c.vie; continue; }
          if (n === PRES && d >= G[n - 1].d) continue;
          if (n < PRES) n++;
          for (i = n - 1, q = G[i]; i > 0 && G[i - 1].d > d; i--) G[i] = G[i - 1];
          G[i] = q; q.d = d; q.cx = c.cx; q.cz = c.cz; q.rayon = c.rayon; q.vie = c.vie; q.force = c.force; q.debut = c.debut; q.duree = c.duree; q.sommet = c.sommet; q.grele = c.grele;
        }
      }
      t.cellules.length = n; for (i = 0; i < n; i++) t.cellules[i] = G[i];
    }

    /* --- le vent que le monde souffle déjà, et ce qui lui manque --- */
    function souffle() { return M && (M.meteoActuelle ? M.meteoActuelle.vent : M.meteoVent) || t.monde.vent; }
    function ecarter(w) { vuDe = w.de; vuF = w.force; EX = W.x + sin(vuDe * RAD) * vuF; EZ = W.z - cos(vuDe * RAD) * vuF; if (abs(EX) + abs(EZ) < 1e-9) EX = EZ = 0; }
    t.ajouter = function (x, y, z, temps, s) {
      var k, w = souffle(), z0, g;
      if (temps === undefined) temps = t.temps;
      for (k = 0; k < N.length; k++) if (N[k].poids) N[k].ajouter(x, y, z, temps, s);
      if (w.de !== vuDe || w.force !== vuF) ecarter(w);
      if (EX || EZ) {          /* le même profil près du sol que monde.vent */
        z0 = M && M.distRivage && M.distRivage(x, z) < 0 ? 0.002 : 0.06; g = borne(Math.log((max(y - hauteur(x, z), 0.3) + z0) / z0) / Math.log((10 + z0) / z0), 0, 1.5);
        s.x += EX * g; s.z += EZ * g;
      }
      return s;
    };
    t.vent = function (x, y, z, temps, s) { s = s || { x: 0, y: 0, z: 0 }; s.x = s.y = s.z = 0; return t.ajouter(x, y, z, temps, s); };
    t.brancher = function (vent) { return function (x, y, z, temps, s) { return t.ajouter(x, y, z, temps, vent(x, y, z, temps, s)); }; };

    /* --- ce qu’il fait en un point --- */
    function hauteur(x, z) { return M && M.hauteur ? max(min(0, t.centre.alt), M.hauteur(x, z)) : 0; }
    function somme(nom) { return function (x, y, z) { for (var s = 0, k = 0; k < N.length; k++) if (N[k].poids) s += N[k].poids * N[k][nom](x, y, z); return s; }; }
    t.remous = somme('remous'); t.grele = somme('grele'); t.brume = somme('brume'); t.temperature = somme('temperature');
    var pleut = somme('pluie'), voile = somme('nuage');
    function ici(x, y, z) { return abs(x - S.x) + abs(y - S.y) + abs(z - S.z) < 400; }
    /* sans y, pour l’avion lui-même, son altitude compte : à dix mille mètres le pare-brise est sec */
    t.pluie = function (x, z, y) { return pleut(x, z, y === undefined && ici(x, S.y, z) ? S.y : y); };
    t.nuage = function (x, y, z) { return vu >= 0 && ici(x, y, z) ? vu : voile(x, y, z); };
    t.givrage = function (x, y, z) { return givre(t, C, x, y, z, t.cellules.length > 0); };
    t.visibilite = function (x, y, z) { for (var s = 0, k = 0; k < N.length; k++) if (N[k].poids) s += N[k].poids / N[k].visibilite(x, y, z); return borne(1 / s, 60, 90000); };

    /* --- ce qu’on montre --- */
    function publier() {
      var m = t.monde, w = C.vent;
      m.nom = t.nom; m.nuages = Math.round(LO.n * 500) / 500; m.visibilite = Math.round(LO.v); m.pluie = Math.round(LO.p * 500) / 500; m.base = Math.round(C.base); m.houle = Math.round(C.houle * 100) / 100; m.sol = Math.round(t.centre.alt);
      m.vent.de = w.de; m.vent.force = w.force; m.vent.rafales = Math.round(w.rafales * 10) / 10;
      D.n = LO.n; D.v = LO.v; D.p = LO.p; D.b = C.base; D.x = W.x; D.z = W.z; D.r = W.rafales; D.h = C.houle; D.sol = t.centre.alt; D.juste = t.temps - tPoids > 5; tVersion = t.temps; t.versionMonde++;
    }
    /* tout : l’avion a sauté, le moindre écart se montre ; sinon seulement ce qui se voit (de loin, une couche peut bouger plus sans qu’on le voie), et
       jamais plus d’une fois toutes les deux secondes ; par petits pas : monde.js refait alors le ciel en tâche de fond */
    function montrer(tout) {
      var b = abs(C.base - D.b), w = hyp(W.x - D.x, W.z - D.z), r = abs(W.rafales - D.r), h = abs(C.houle - D.h), a = abs(t.centre.alt - D.sol), n = abs(LO.n - D.n), p = abs(LO.p - D.p), l = abs(Math.log(LO.v / D.v)), reste = b > 1 || w > 0.05 || r > 0.05 || h > 0.01 || a > 1;
      if (tout) { if (reste || n > 0.004 || p > 0.004 || l > 0.01) publier(); return; }
      if (t.temps - tVersion < 2) return;
      if (n > 0.03 || p > 0.05 || l > 0.09 || b > min(150, 10 + 0.04 * max(0, C.base - t.centre.alt) + 0.06 * abs(S.y - C.base)) || w > 1 || r > 0.8 || h > 0.05 || a > min(75, 40 + 0.06 * max(0, S.y - t.centre.alt))) publier();
      else if (!D.juste && t.temps - tPoids > 5) { if (reste) publier(); else D.juste = true; }          /* le mélange ne bouge plus : on finit juste */
    }

    /* --- l’horloge --- */
    function reprendre() {
      var k; neuf = false; t.eclairs.length = 0; peser(0, true);
      for (k = 0; k < N.length; k++) { N[k].eveille = N[k].poids > 0; if (N[k].eveille) N[k].caler(t.temps); }
      RADAR.vider(); ALERTE.vider(); melanger(); grouper(); t.lueur = 0; tPoids = t.temps - 9; montrer(true);
    }
    function situer(q) { S.x = nb(q.x, S.x); S.y = nb(q.y, S.y); S.z = nb(q.z, S.z); S.v = q.v || null; S.vsol = nb(q.vsol, S.v ? hyp(S.v.x, S.v.z) : 0); }
    t.maj = function (dt, sujet, dansNuage) {
      var T = sujet && fini(sujet.temps) ? sujet.temps : t.temps + borne(nb(dt, 0), 0, 5), k, e, l = 0;
      dt = T - t.temps; if (sujet && hyp(nb(sujet.x, S.x) - S.x, nb(sujet.z, S.z) - S.z) > 6000 + 400 * max(0, dt)) neuf = true;
      t.temps = T; if (sujet) situer(sujet);
      vu = fini(dansNuage) ? borne(dansNuage, 0, 1) : -1;
      if (flane && (neuf || abs(T - tFlane) > 10)) flaner();
      if (neuf || dt < -1e-6 || dt > 30) reprendre(); else peser(dt, false);
      HO.temps = T;
      for (k = 0; k < N.length; k++) {
        e = N[k]; if (!e.poids) { e.eveille = false; continue; }
        if (!e.eveille) { e.eveille = true; e.caler(T, true); }
        e.maj(0, HO); l = max(l, e.lueur);
      }
      t.lueur = l; melanger(); grouper();
      tLocal += dt; if (tLocal > 0.25) { tLocal = 0; montrer(); }
      return t;
    };
    /* sujet, facultatif : où est l’avion à présent (sinon on l’apprend au prochain maj) */
    t.caler = function (temps, sujet) { t.temps = nb(temps, 0); if (sujet) situer(sujet); reprendre(); neuf = !sujet; return t; };

    /* --- radar, alerte, bulletin --- */
    function coupe(x, y, z, tout) {
      var k, a, p; AV[0] = AV[1] = AV[2] = 0;
      for (k = 0; k < N.length; k++) { p = N[k].poids; if (!p) continue; a = N[k]._coupe(x, y, z, tout); AV[0] += p * a[0]; AV[1] += p * a[1]; AV[2] += p * a[2]; }
      return AV;
    }
    function lequel(nom) { return function (x, z) { for (var k = 0; k < N.length; k++) if (N[k].poids > 0.05 && N[k][nom](x, z)) return true; return false; }; }
    var RADAR = antenne(t, { pluie: pleut, coupe: coupe, hauteur: hauteur, danger: lequel('_danger') }), ALERTE = guet(t, { actif: lequel('_actif'), coupe: coupe, hauteur: hauteur });
    t.radar = RADAR.image; t.cisaillement = ALERTE.lire;
    t.bulletin = function (q) {
      q = q || {}; var e = q.ou === 'arrivee' && but ? but : null, d = e ? hyp(S.x - e.centre.x, S.z - e.centre.z) : 0;
      return bulletin(e && e !== chef ? e : t, q, !e ? 'ici' : d > 60000 ? 'loin' : 'pres');
    };

    t.deplacer = function (dx, dz) {
      var k; OX += dx; OZ += dz; S.x -= dx; S.z -= dz; t.centre.x -= dx; t.centre.z -= dz;
      for (k = 0; k < N.length; k++) N[k].deplacer(dx, dz);
      for (k = 0; k < PRES; k++) { G[k].cx -= dx; G[k].cz -= dz; }
    };
    t.detruire = function () { N.forEach(function (e) { e.detruire(); }); t.cellules.length = t.eclairs.length = 0; RADAR.fermer(); };

    fabriquer({ type: o.type, graine: nb(o.graine, nb(opt.graine, 1)), options: opt }, true).poids = 1;
    melanger(); grouper(); if (opt.arrivee) t.destination(opt.arrivee);
    tPoids = t.temps - 9; publier();
    return t;
  }

  /* quel temps est-ce ? (options venues d’une mission ou du ciel réel, sans type) */
  function deduire(p) {
    var f = p.vent ? nb(p.vent.force, 0) : 0, de = p.vent ? cap360(nb(p.vent.de, 0)) : 0, n = nb(p.nuages, 0.2);
    if (p.orage > 0.3) return 'orage';
    if (nb(p.visibilite, 40000) < 2500) return 'brouillard';
    if (nb(p.temperature, 15) < 4 && n > 0.6) return 'givre';
    if (nb(p.pluie, 0) > 0.12) return de > 60 && de < 140 && f > 8.5 ? 'levante' : 'pluie';
    if (f >= 8.5 && (de >= 280 || de <= 20)) return 'mistral';
    return n > 0.72 ? 'couvert' : n > 0.42 ? 'voile' : 'beau';
  }

  /* ================================================================== 6. le bulletin */

  var ESP = '\u00a0', OU = ['au nord', 'au nord-est', 'à l’est', 'au sud-est', 'au sud', 'au sud-ouest', 'à l’ouest', 'au nord-ouest'];
  function milliers(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ESP); }
  function rond(v, p) { return Math.round(v / p) * p; }
  function txtVitesse(v, av) { return av ? Math.round(v / KT) + ESP + 'nœuds' : Math.round(v * 3.6) + ESP + 'km/h'; }
  function txtHaut(h, av) { return av ? milliers(rond(h / 0.3048, 100)) + ESP + 'pieds' : milliers(rond(h, h < 200 ? 10 : 50)) + ESP + 'm'; }
  function txtLoin(d, av) { return av ? Math.max(1, Math.round(d / 1852)) + ESP + 'milles' : d < 1000 ? milliers(rond(d, 50)) + ESP + 'm' : (d < 9500 ? String(Math.round(d / 100) / 10).replace('.', ',') : Math.round(d / 1000)) + ESP + 'km'; }
  function txtVent(w, av, nord) {
    if (w.force < 0.8) return 'vent calme';
    var c = rond(cap360(w.de + nord), 10) % 360 || 360;
    return 'vent ' + c + '° ' + txtVitesse(w.force, av) + (w.rafales > 2 ? ', rafales ' + txtVitesse(w.force + w.rafales, av) : '');
  }
  function majuscule(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  /*
   * q : { unites, depuis: {x, z} d’où compter les distances (l’avion ; à défaut le terrain), nord: ce qui sépare le haut du quadrillage du vrai nord (degrés) }.
   * En voyage, ou : 'ici', 'pres' (l’arrivée est à moins de 60 km) ou 'loin' (ses orages n’ont pas encore de place).
   */
  function bulletin(t, q, ou) {
    var av = q.unites === 'aviation', C = t.config, P = q.depuis && ou !== 'loin' ? q.depuis : t.centre, alt = t.centre.alt, nord = nb(q.nord, 0), l = [], avis = [], titre = t.nom, i, e, d, b = null, bd = 1e9, vis = C.visibilite, T;
    for (i = 0; i < t.cellules.length; i++) { e = t.cellules[i]; d = hyp(e.cx - P.x, e.cz - P.z); if (d < bd && (e.vie > 0.1 || t.temps < e.debut + e.duree * 0.5)) { bd = d; b = e; } }
    var averse = !!C.averses, vague = !!ou && C.cellules > 0 && !(b && bd < 60000), dir;
    if (b && !(ou && bd > 60000) || vague) {
      dir = vague ? 'dans les environs' : OU[Math.round(cap360(Math.atan2(b.cx - P.x, P.z - b.cz) / RAD + nord) / 45) % 8];
      if (!vague) titre = (averse ? 'Averses ' : 'Orage ') + dir;
      l.push((averse ? 'Averses ' : vague ? 'Orages ' : 'Orage ') + dir + (vague ? '' : ' à ' + txtLoin(bd, av)));
      if (!averse) { avis.push('Contournez les cœurs rouges du radar d’au moins ' + txtLoin(av ? 9260 : 10000, av)); if (vague || b.grele) avis.push('Grêle au cœur de l’orage'); }
    } else if (t.fond === 'brouillard') l.push('Brouillard'); else if (C.pluie > 0.6) l.push('Forte pluie'); else if (C.pluie > 0.3) l.push('Pluie'); else if (C.pluie > 0.08) l.push(t.fond === 'givre' ? 'Bruine verglaçante' : 'Bruine');
    l.push(l.length ? txtVent(C.vent, av, nord) : majuscule(txtVent(C.vent, av, nord)));
    var phrase = l.join(', ') + '.', suite = [phrase];
    if (t.bancDeBrume) { suite.push(t.bancDeBrume.texte); avis.push('Visibilité ' + txtLoin(t.bancDeBrume.visibilite, false) + ' dans la brume, plafond ' + txtHaut(t.bancDeBrume.haut - alt, av)); }
    suite.push('Visibilité ' + (vis >= 10000 ? 'supérieure à 10' + ESP + 'km' : txtLoin(vis, false)) + '.');
    suite.push(C.nuages < 0.12 ? 'Pas de nuage gênant.' : (C.nuages > 0.72 ? 'Couche de nuages à ' : C.nuages > 0.42 ? 'Nuages nombreux à ' : 'Quelques nuages à ') + txtHaut(C.base - alt, av) + '.');
    T = Math.round(alt ? t.temperature(alt) : C.temperature); suite.push('Température ' + (T < 0 ? '−' : '') + abs(T) + ESP + '°C.');
    if (C.iso0 < C.base + (t.cellules.length ? 1500 : 320) && C.nuages > 0.5) avis.push('Givrage au-dessus de ' + txtHaut(max(0, C.iso0 - alt), av) + ', dans les nuages');
    if (t.rafales.length) avis.push('Rafales descendantes signalées en approche');
    if (t.front && t.front.force > 0 && !(t.front.passe + 60 < t.temps)) avis.push('Front de rafales attendu, le vent tournera d’un coup');
    if (t.inversion) avis.push('Le vent change vers ' + txtHaut(t.inversion.y - alt, av) + ESP + ': gardez une marge de vitesse');
    if (t.ondes && t.ondes.force > 2.5) avis.push('Rabattants sous le vent des reliefs');
    if (C.vent.force > 9 && C.vent.rafales > 3) avis.push('Turbulences près du sol');
    if (C.vent.force > 14) avis.push('Vent très fort, à réserver aux pilotes aguerris');
    return { titre: titre, texte: suite.join(' '), lignes: suite, avis: avis, source: t.reelle && t.reelle.source || '' };
  }

  /* ================================================================== 7. la météo réelle */
  /*
   * Une seule requête, à un service météo ouvert et gratuit, sans compte ni clé. Elle ne contient que les coordonnées FIXES d’un
   * aéroport, celui de Nice ou celui que l’on a choisi (lieu) : ni la position du joueur, ni aucune information sur lui. La réponse est gardée
   * 30 minutes. Hors ligne, on reprend la dernière météo connue ; à défaut, un temps de saison. La Promise n’est jamais rejetée.
   * À afficher à côté : GG.sim.meteo.SOURCE.texte (licence CC BY 4.0).
   */
  var SOURCE = { texte: 'Météo' + ESP + ': Open-Meteo.com (CC BY 4.0)', url: 'https://open-meteo.com/' };
  var CHAMPS = '&current=temperature_2m,relative_humidity_2m,precipitation,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m' +
    '&hourly=visibility,cloud_cover_low,cloud_cover_mid,cloud_cover_high,freezing_level_height&forecast_hours=1&wind_speed_unit=ms&timezone=';
  function adresse(l) { return 'https://api.open-meteo.com/v1/forecast?latitude=' + (l ? l.lat.toFixed(2) + '&longitude=' + l.lon.toFixed(2) + '&elevation=' + Math.round(nb(l.alt, 0)) + CHAMPS + 'auto' : '43.66&longitude=7.21' + CHAMPS + 'Europe%2FParis'); }
  var ADRESSE = adresse(null);
  var CLE = 'gggames-meteo-nice', GARDE = 30 * 60000, enCours = {}, LIEUX = 'gggames-meteo-lieux', GARDES = 6;          /* aéroports dont on garde la météo */

  function entre(o, cle, a, b) { var v = o ? o[cle] : undefined; if (Array.isArray(v)) v = v[0]; return fini(v) && v >= a && v <= b ? v : null; }

  /* réponse du service → options pour creer() ; null si elle n’a pas la forme attendue */
  function interpreter(j, maintenant, lieu) {
    if (!j || typeof j !== 'object' || j.error || !j.current || typeof j.current !== 'object') return null;
    var c = j.current, h = j.hourly && typeof j.hourly === 'object' ? j.hourly : {};
    var T = entre(c, 'temperature_2m', -30, 50), de = entre(c, 'wind_direction_10m', 0, 360), f = entre(c, 'wind_speed_10m', 0, 70);
    if (T === null || de === null || f === null) return null;
    var raf = entre(c, 'wind_gusts_10m', 0, 100), hu = entre(c, 'relative_humidity_2m', 0, 100), code = entre(c, 'weather_code', 0, 99), tot = entre(c, 'cloud_cover', 0, 100), pl = entre(c, 'precipitation', 0, 200);
    var bas = entre(h, 'cloud_cover_low', 0, 100), moy = entre(h, 'cloud_cover_mid', 0, 100), hau = entre(h, 'cloud_cover_high', 0, 100), vis = entre(h, 'visibility', 0, 200000), iso = entre(h, 'freezing_level_height', -500, 8000);
    if (hu === null) hu = 60; if (code === null) code = 0; if (tot === null) tot = code > 2 ? 90 : code * 30; if (pl === null) pl = 0;
    if (bas === null) bas = tot * 0.7; if (moy === null) moy = tot * 0.5; if (hau === null) hau = 0;
    var iv = entre(c, 'interval', 60, 7200) || 900, mmh = pl * 3600 / iv, brouillard = code === 45 || code === 48, orage = code >= 95 ? (code >= 96 ? 1 : 0.7) : 0;
    /* base des cumulus : 125 m par degré d’écart entre la température et le point de rosée (formule de Magnus) */
    var ga = Math.log(max(hu, 5) / 100) + 17.62 * T / (243.12 + T), rosee = 243.12 * ga / (17.62 - ga);
    var o = {
      type: 'reelle', nuages: borne(max(0.92 * bas, 0.62 * moy, 0.34 * hau, bas + moy > 20 ? 0.55 * tot : 0) / 100, 0.03, 1), base: borne(rond(125 * (T - rosee), 50), 250, 2600), visibilite: vis === null ? 25000 : borne(vis, 700, 60000),
      vent: { de: Math.round(cap360(de - (lieu ? nb(lieu.gamma, 0) : 0))) % 360, force: borne(f, 0, 21), rafales: 0 }, pluie: 0, houle: 0, temperature: Math.round(T * 10) / 10, humidite: hu / 100, orage: orage, code: code
    };
    if (bas < 25 && moy > 40) o.base = 2600;
    o.vent.rafales = raf === null ? 0 : borne(raf - f, 0, 12); if (o.vent.rafales < 2.5) o.vent.rafales = 0;
    o.vent.force = Math.round(o.vent.force * 10) / 10; o.vent.rafales = Math.round(o.vent.rafales * 10) / 10;
    if (iso !== null) o.iso0 = T <= 0 ? 0 : max(iso, 100);
    if (code >= 51) { o.pluie = max(mmh > 0 ? 1 - exp(-mmh / 5) : 0, code === 65 || code === 82 || code === 67 ? 0.7 : code === 63 || code === 81 ? 0.4 : code >= 95 ? 0.3 : 0.16); o.nuages = max(o.nuages, 0.8); }
    else if (mmh > 0.2) { o.pluie = 1 - exp(-mmh / 5); o.nuages = max(o.nuages, 0.8); }
    o.pluie = Math.round(borne(o.pluie, 0, 0.9) * 100) / 100; o.nuages = Math.round(o.nuages * 100) / 100;
    if (o.pluie > 0.12) o.visibilite = min(o.visibilite, mel(15000, 3500, o.pluie));
    if (brouillard) { o.nuages = 1; o.base = 90; o.visibilite = borne(vis === null ? 1100 : vis, 700, 1500); o.vent.force = min(o.vent.force, 4); o.vent.rafales = 0; }
    if (orage) { o.cellules = orage === 1 ? 4 : 3; o.front = {}; o.pluie = min(o.pluie, 0.25); o.nuages = borne(o.nuages, 0.75, 0.85); o.base = borne(o.base, 700, 1300); }
    o.houle = Math.round(borne(0.08 + 0.045 * o.vent.force, 0.1, 0.9) * 100) / 100;
    o.fond = deduire(o); if (o.fond === 'orage' && !orage) o.fond = 'pluie';
    var hr = /T(\d\d):(\d\d)/.exec(typeof c.time === 'string' ? c.time : '');
    o.heure = hr ? borne(+hr[1] + hr[2] / 60, 0, 23.99) : null; o.releve = hr ? +hr[1] + ESP + 'h' + ESP + hr[2] : '';
    if (lieu) { o.lieu = lieu.id; o.decalage = nb(j.utc_offset_seconds, 0); }
    o.date = maintenant; o.nom = orage ? 'Orage' : brouillard ? 'Brouillard' : nomDe(o.fond, loinDeNice(lieu)); o.ic = TYPES[o.fond].ic; o.source = SOURCE.texte; o.url = SOURCE.url;
    return o;
  }
  function loinDeNice(l) { return !!l && (abs(l.lat - 43.66) > 1.8 || abs(l.lon - 7.21) > 2.5); }
  /* temps de saison, quand on n’a rien d’autre : celui de Nice, ou, ailleurs, plus frais et plus gris vers le nord, plus froid en altitude */
  function saison(ms, lieu) {
    var m = new Date(ms).getMonth(), ete = 0.5 - 0.5 * cos((m - 0.5) / 12 * 2 * PI), n;
    var o = { type: 'reelle', fond: 'beau', nom: 'Temps de saison', ic: TYPES.beau.ic, nuages: mel(0.35, 0.15, ete), base: mel(1200, 1900, ete), visibilite: mel(30000, 24000, ete), vent: { de: ete > 0.5 ? 170 : 330, force: 3, rafales: 0 }, pluie: 0, houle: 0.2, temperature: Math.round(mel(9, 26, ete)), humidite: 0.65, orage: 0, date: ms, heure: null, releve: '', source: '', url: '', etat: 'defaut' };
    if (lieu) {
      n = nb(lieu.lat, 43.7) - 43.7; o.lieu = lieu.id;
      o.temperature = Math.round(mel(9 - 0.6 * n, 26 - 0.4 * max(-6, n), ete) - 0.0065 * nb(lieu.alt, 0));
      if (loinDeNice(lieu)) { o.nuages = borne(o.nuages + 0.012 * n, 0.08, 0.6); o.base = borne(o.base - 15 * n, 900, 2200); o.vent.de = Math.round(cap360(240 - nb(lieu.gamma, 0))); o.vent.force = 4; }
    }
    return o;
  }
  function relire(st, ms, cle) {
    try {
      var g = JSON.parse(st.getItem(cle) || 'null'), o = g && g.v === 1 ? g.o : null;
      if (!o || !fini(g.t) || g.t > ms + 60000 || !o.vent || !fini(o.vent.de) || !fini(o.vent.force) || !fini(o.nuages) || !fini(o.base) || !fini(o.visibilite) || !fini(o.temperature) || !TYPES[o.fond]) return null;
      o.date = g.t; return o;
    } catch (e) { return null; }
  }
  /* on ne garde que la météo des derniers aéroports demandés */
  function ranger(st, id) {
    var l; try { l = JSON.parse(st.getItem(LIEUX) || '[]'); } catch (e) { l = []; }
    l = [id].concat((Array.isArray(l) ? l : []).filter(function (q) { return typeof q === 'string' && q !== id; }));
    while (l.length > GARDES) st.removeItem('gggames-meteo-' + l.pop());
    st.setItem(LIEUX, JSON.stringify(l));
  }
  /*
   * q (facultatif) : { lieu, forcer, delai (ms, 4 000), fetch, stockage, maintenant } — les trois derniers pour les tests.
   *   lieu : { id, lat, lon, alt (m), gamma (degrés) } d’un aéroport ; sans lui, Nice.
   * Résultat : options de creer(), plus etat 'direct' | 'cache' | 'ancienne' | 'defaut', date (ms), heure (locale, 0..24), releve ('18 h 45'),
   * source et url à afficher (vides pour 'defaut'). Avec lieu : lieu (son identifiant), decalage (secondes entre son heure et l’heure universelle),
   * et vent.de dans le quadrillage ; il reste à donner centre, origine et piste pour en faire le ciel d’un vol.
   */
  function reelle(q) {
    q = q || {};
    var lieu = q.lieu || null, cle = lieu ? 'gggames-meteo-' + lieu.id : CLE, ms = q.maintenant ? q.maintenant() : Date.now(), st = q.stockage, va = q.fetch || (root.fetch ? function (u, p) { return root.fetch(u, p); } : null), garde;
    if (!st) { try { st = root.localStorage; } catch (e) { st = null; } }
    garde = st ? relire(st, ms, cle) : null;
    if (garde && !q.forcer && ms - garde.date < GARDE) { garde.etat = 'cache'; return Promise.resolve(garde); }
    function repli() { if (garde) { garde.etat = 'ancienne'; return garde; } return saison(ms, lieu); }
    if (!va || (!q.fetch && root.navigator && root.navigator.onLine === false)) return Promise.resolve(repli());
    if (enCours[cle] && !q.fetch) return enCours[cle];
    var fini_ = false, p = new Promise(function (ok) {
      var arret = null, minuteur = null;
      function rendre(o) { if (fini_) return; fini_ = true; clearTimeout(minuteur); if (enCours[cle] === p) delete enCours[cle]; ok(o); }
      minuteur = setTimeout(function () { rendre(repli()); if (arret) { try { arret.abort(); } catch (e) { /* rien */ } } }, nb(q.delai, 4000));
      try {
        if (typeof AbortController !== 'undefined') arret = new AbortController();
        var pr = { method: 'GET', mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer', cache: 'no-store' };
        if (arret) pr.signal = arret.signal;
        va(adresse(lieu), pr).then(function (r) { if (!r || !r.ok) throw new Error('météo indisponible'); return r.json(); }).then(function (j) {
          var o = interpreter(j, ms, lieu);
          if (!o) throw new Error('réponse inattendue');
          o.etat = 'direct';
          try { if (st) { st.setItem(cle, JSON.stringify({ v: 1, t: ms, o: o })); if (lieu) ranger(st, String(lieu.id)); } } catch (e) { /* mémoire pleine ou fermée : tant pis */ }
          rendre(o);
        })['catch'](function () { rendre(repli()); });
      } catch (e) { rendre(repli()); }
    });
    if (!q.fetch && !fini_) enCours[cle] = p;
    return p;
  }

  GG.sim.meteo = {
    creer: creer, reelle: reelle, TYPES: TYPES, SOURCE: SOURCE, deduire: deduire,
    _interpreter: interpreter, _adresse: ADRESSE, _cle: CLE, _profil: function (g, h) { profil(g, h); return [GP[0], GP[1]]; }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.meteo;
})(typeof self !== 'undefined' ? self : globalThis);
