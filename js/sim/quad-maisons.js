/*
 * GGgames — Crampons : les maisons du bord des pistes (docs/JEU-QUAD.md, § 6.3).
 *
 *   Pur calcul, sans three.js :
 *   GG.sim.quadMaisons.plans(S, carte, { toits }) → [P]          les plans de toutes les maisons que l’on voit de près
 *   GG.sim.quadMaisons.plan(boite, { sol, voisins, arrivee, rue, toit, graine, hameau, villas }) → P          une seule
 *   GG.sim.quadMaisons.mailler(P, plume, niveau, sortie) → sortie          écrit une maison dans une « plume » (Plume(n) : n faces au plus). niveau : 0, de loin ; 1, de près ; 2, le bord des tuiles en relief
 *   GG.sim.quadMaisons.inscrire(bois, n, cote, x0, z0, murs, sol, unite) → copie de « bois » où les maisons font aussi de l’ombre au loin
 *
 *   Avec three.js :
 *   GG.sim.quadMaisons.creer({ THREE, renderer, scene, monde, sol, carte, habiller, qualite, paquets, demi, aniso, toits[, part, sansImages] }) → Promise<M>
 *        M.maj(camera, x, y, z, tout)     à chaque image ; x, y, z : la machine, autour de qui se fait la carte d’ombres proche ; tout : derrière un rideau, on écrit tout d’un coup
 *        M.cacher(maillage)     efface d’un maillage « bati » du décor commun les boîtes que l’on a bâties ; M.liste, M.portees { pres, bord }, M.stats(), M.objet(), M.detruire()
 *   GG.sim.quadMaisons.pied(THREE, cote, x0, z0, murs, sol) → matière qui ôte au sol le ciel que les murs lui cachent ; GG.sim.quadMaisons.toitsDe(batiments, zone) → fonction (boîte) → la couleur du toit vue d’avion
 *
 * UNE MAISON, UNE BOÎTE. Une maison occupe exactement une boîte de S.murs, celle où la machine se cogne : mêmes murs, même hauteur sous le toit, au centimètre. Rien n’en dépasse de plus de huit centimètres à hauteur de
 * machine ; seuls l’avant-toit, la rive et les cheminées sortent de la boîte, au-dessus des têtes.
 *
 * LE PLAN (§ 2). Sa graine vient de sa place : la même boîte donne toujours la même maison. D’abord son genre (maison de village, mas, villa, cabanon, ferme, hangar), d’après sa surface, sa hauteur, ses voisines et la couleur de
 * son toit sur la photo ; puis la façade du côté où l’on arrive, une porte au niveau du sol, des étages comptés depuis ce seuil, des ouvertures rangées par travées. Une ouverture ne naît que si elle donne sur l’air libre : ni
 * enterrée, ni contre une voisine. Un mur devant lequel passe une piste a presque toujours une fenêtre. Deux maisons proches n’ont jamais le même crépi. Contre une voisine aussi haute, le mur est mitoyen : ni avant-toit, ni
 * gouttière. Une boîte tout entière dans une autre n’est pas bâtie.
 *
 * LE MAILLAGE (§ 3). Des faces de quatre sommets, toutes dans les mêmes tampons, une seule matière, un seul appel de dessin. De loin, une quarantaine de faces : murs, toit, et une ou deux faces peintes par ouverture. De près, les
 * murs sont percés pour de bon : tableau, appui, seuil, volets épais, auvent de l’entrée, génoise, rives, faîtage. De tout près, chaque file de tuiles a son bout arrondi. Les maisons de loin sont écrites une fois pour toutes ; les autres s’écrivent dans une
 * réserve, une par image au plus, quand on approche, et rendent leur place quand on s’éloigne : s’il n’y en a plus, la moins utile cède la sienne. Chaque image, on ne range dans la liste des triangles que les murs tournés vers l’œil.
 * Les mêmes couleurs, les mêmes fenêtres (mFenetre) et les mêmes ombres calculées servent de loin et de près : on ne voit pas le passage.
 *
 * LA LUMIÈRE (§ 4). D.habiller, comme tout ce qui est posé là. Les maisons projettent dans la carte d’ombres proche (leurs volumes simples : l’autre bout de la liste, par leurs faces éclairées, donc sans fuite de jour au pied des
 * murs) et, plus loin, dans celle du terrain (inscrire). L’ombre de l’avant-toit, des volets, des appuis et des tableaux est calculée dans le nuanceur : nette, stable, sans un triangle. Celle des voisines aussi, d’après une petite
 * table (Voisines) : la même de près et de loin.
 *
 * LES IMAGES. data/quad/matieres/maisons-hd.bin (crépi, vieux crépi, pierre, tuiles, bois ; outils/quad/maisons.py) vient avec la haute finesse. Sans lui, les matières du sol (D.matieres) et un peu de calcul en tiennent lieu.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var RAD = Math.PI / 180, abs = Math.abs, min = Math.min, max = Math.max, floor = Math.floor, round = Math.round, sqrt = Math.sqrt, ceil = Math.ceil;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function maintenant() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  /* rendre la main sans attendre : un message à soi-même (setTimeout imposerait 4 ms, 30 en économie d’énergie) */
  function souffler(f) {
    if (typeof setImmediate === 'function') { setImmediate(f); return; }
    if (typeof MessageChannel === 'function') { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0); return; }
    setTimeout(f, 0);
  }
  /* un tirage qui ne dépend que de sa graine */
  function alea(g) { var s = g >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function graineDe(x, z) { return (Math.imul(round(x * 8), 73856093) ^ Math.imul(round(z * 8), 19349663)) >>> 0; }
  function lin(v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  function teinte(r, v, b) { return [lin(r), lin(v), lin(b)]; }

  /* ================================================================== 1. réglages */
  var LOIN = 58;                 // mètres d’une piste en deçà desquels une boîte devient une maison
  var DEPART = 110;              // et d’un départ
  var PLUS = 150, ASSEZ = 120;   // là où elles sont moins de ASSEZ, on va jusqu’à PLUS mètres : la place est là, et tout le pays a les mêmes maisons
  var EP = 0.16;                 // de combien le dessus du toit passe au-dessus de l’arase du mur
  var TUILE = 0.21;              // largeur d’une file de tuiles
  /* les enduits du pays : ocres, sables, blancs cassés, roses de terre. [r, v, b] sRVB, puis : 1, vieux village ; 2, villa ; 3, les deux */
  var CREPIS = [[214, 188, 146, 3], [226, 209, 178, 3], [203, 172, 134, 1], [204, 174, 148, 1], [211, 196, 170, 3], [187, 172, 148, 1], [224, 190, 142, 3], [210, 168, 138, 2], [181, 166, 144, 1], [233, 225, 208, 2], [193, 179, 157, 1], [214, 184, 160, 3], [221, 201, 160, 3], [196, 178, 143, 1],
    [230, 214, 190, 2], [218, 180, 140, 2], [172, 156, 132, 1], [208, 182, 152, 3]];
  var PIERRES = [[190, 178, 156], [180, 170, 152], [198, 184, 158], [172, 160, 140], [186, 168, 142]];
  var VOLETS = [[104, 120, 92], [126, 148, 134], [108, 126, 146], [98, 72, 54], [174, 172, 162], [66, 86, 72], [116, 62, 54], [142, 108, 76], [92, 112, 124], [150, 160, 142], [128, 96, 70], [84, 98, 104]];
  var TUILES = [[194, 146, 118], [184, 134, 108], [202, 160, 130], [176, 136, 114], [190, 150, 126], [170, 124, 102]];
  var TOLES = [[142, 146, 146], [120, 128, 124], [150, 126, 108], [98, 112, 104], [166, 168, 164]];

  /* matières du nuanceur */
  var M_CREPI = 0, M_VIEUX = 1, M_PIERRE = 2, M_PLANCHES = 3, M_TOLE = 4, M_FENETRE = 5, M_VOLET = 6, M_PORTE = 7, M_TUILES = 8, M_GENOISE = 9, M_ENDUIT = 10, M_ZINC = 11, M_TABLEAU = 12, M_LOIN = 13, M_BAC = 14, M_LAMPE = 15;
  /* ce que le mur sait de son ouverture */
  var E_GAUCHE = 1, E_DROITE = 2, E_BANDEAU = 4, E_PIERRE = 8, E_BOIS = 16, E_APPUI = 32, E_LAMPE = 64, E_AUVENT = 128;

  /* ================================================================== 2. le plan */
  function repere(w) { var a = w.cap * RAD; return { x: w.x, z: w.z, s: Math.sin(a), c: Math.cos(a), l: w.l, L: w.L, y0: w.y0, y1: w.y1 }; }
  /* mètres du point à la boîte ; 0 dedans */
  function versBoite(b, x, z) { var dx = x - b.x, dz = z - b.z, u = max(0, abs(dx * b.s - dz * b.c) - b.L / 2), v = max(0, abs(dx * b.c + dz * b.s) - b.l / 2); return sqrt(u * u + v * v); }
  /* le dessus d’une voisine au-dessus du point, −1e9 dehors ; e : mètres ajoutés à son emprise */
  function dessus(b, x, z, e) {
    var dx = x - b.x, dz = z - b.z, u = b.L / 2 + e - abs(dx * b.s - dz * b.c), v = b.l / 2 + e - abs(dx * b.c + dz * b.s);
    return u < 0 || v < 0 ? -1e9 : b.y1 + 0.25 + 0.34 * min(u, v);
  }

  /*
   * Repère d’un mur, vu du dehors : a, de 0 à W, de gauche à droite ; y, l’altitude vraie ; d, vers le dehors. Murs 0 et 2 : les longs côtés (W = L) ; 1 et 3 : les petits (W = l).
   */
  function murs(b) {
    var N = [[b.c, b.s], [b.s, -b.c], [-b.c, -b.s], [-b.s, b.c]], l = [], k, n, W, D, u = 0;
    for (k = 0; k < 4; k++) {
      n = N[k]; W = k & 1 ? b.l : b.L; D = (k & 1 ? b.L : b.l) / 2;
      l.push({ k: k, W: W, nx: n[0], nz: n[1], rx: n[1], rz: -n[0], ox: b.x + n[0] * D - n[1] * W / 2, oz: b.z + n[1] * D + n[0] * W / 2, u0: u, ouv: [], g: null, pas: 0, bas: 0, debord: 0, mitoyen: false, tuyau: -1 });
      u = (ceil((u + W) * 8 + 4) / 8) % 48;
    }
    return l;
  }
  function solDe(m, a) { var t = borne(a / m.pas, 0, m.g.length - 1), i = min(floor(t), m.g.length - 2); return m.g[i] + (m.g[i + 1] - m.g[i]) * (t - i); }
  function solMax(m, a, b) { var h = max(solDe(m, a), solDe(m, b)), i; for (i = ceil(a / m.pas); i * m.pas < b; i++) if (i >= 0 && i < m.g.length && m.g[i] > h) h = m.g[i]; return h; }
  function solMin(m, a, b) { var h = min(solDe(m, a), solDe(m, b)), i; for (i = ceil(a / m.pas); i * m.pas < b; i++) if (i >= 0 && i < m.g.length && m.g[i] < h) h = m.g[i]; return h; }

  /* dessus du toit au point (a, d) du mur 0 : a le long de la maison, d : 0 sur ce mur, −l sur celui d’en face */
  function yToit(P, a, d) {
    var T = P.toit, u;
    if (T.forme === 'plat') return P.y1 + 0.03;
    if (T.forme === 'un') return P.y1 + EP + T.pente * (T.haut === 2 ? -d : P.l + d);
    u = P.l / 2 - abs(d + P.l / 2); if (T.forme === 'quatre') u = min(u, P.L / 2 - abs(a - P.L / 2));
    return P.y1 + EP + T.pente * u;
  }
  /* l’arase du mur k à l’abscisse a : sous les tuiles, au centimètre */
  function arase(P, k, a) {
    var T = P.toit; if (T.forme === 'plat') return P.y1;
    if (T.forme === 'quatre' || (T.forme === 'deux' && !(k & 1)) || (T.forme === 'un' && !(k & 1) && k !== T.haut)) return P.y1 + (T.genoise && !P.murs[k].mitoyen ? 0 : T.matiere === 'tuiles' ? 0.10 : 0.14);      // sans génoise, le mur monte jusque sous les chevrons
    return (k === 0 ? yToit(P, a, 0) : k === 2 ? yToit(P, P.L - a, -P.l) : k === 1 ? yToit(P, P.L, -a) : yToit(P, 0, a - P.l)) - 0.08;
  }
  /* une voisine aussi haute couvre-t-elle plus de la moitié du mur, à son pied ou là où viendrait le bord du toit ? On le regarde en neuf points */
  function mitoyen(P, m, V) {
    var i, j, k, n = 0, a, d, vu, e = max(0.30, m.k & 1 ? P.toit.rive : P.toit.debord); if (P.toit.forme === 'plat' || P.toit.forme === 'quatre') return false;
    for (i = 0; i < 9; i++) { a = m.W * (i + 0.5) / 9; for (k = 0, vu = false; k < 3 && !vu; k++) for (d = k ? k > 1 ? e : 0.15 : 0.02, j = 0; j < V.length && !vu; j++) vu = dessus(V[j], m.ox + m.rx * a + m.nx * d, m.oz + m.rz * a + m.nz * d, 0) > P.y1 - 0.15; if (vu) n++; }
    return n > 4;
  }
  /* où descend l’eau d’une gouttière : au coin gauche du mur, sinon au droit. Il faut un mètre vingt de chute, et la place libre : ni voisine, ni volet, ni auvent. −1 : nulle part */
  function descendre(P, m, V) {
    var q, i, j, a, h, x, z, libre; if (m.mitoyen) return -1;
    for (q = 0; q < 2; q++) {
      a = q ? m.W - 0.12 : 0.12; h = solDe(m, a); libre = h < P.y1 - 1.2;
      for (j = 0; j < 4 && libre; j++) { x = m.ox + m.rx * (a + (j & 1 ? 0.14 : -0.14)) + m.nx * (j & 2 ? 0.30 : 0.08); z = m.oz + m.rz * (a + (j & 1 ? 0.14 : -0.14)) + m.nz * (j & 2 ? 0.30 : 0.08); for (i = 0; i < V.length; i++) if (dessus(V[i], x, z, 0.03) > h + 0.4) libre = false; }
      for (i = 0; i < m.travees.length; i++) if (m.travees[i].a < a + 0.07 && m.travees[i].b > a - 0.07) libre = false;
      for (i = 0; i < m.ouv.length; i++) if (m.ouv[i].auvent && abs(m.ouv[i].a - a) < demiAuvent(m.ouv[i]) + 0.06) libre = false;
      if (libre) return a;
    }
    return -1;
  }

  function choix(al, l) { return l[floor(al() * l.length) % l.length]; }
  function plan(w, o) {
    var b = repere(w), P = { x: b.x, z: b.z, s: b.s, c: b.c, l: b.l, L: b.L, y0: b.y0, y1: b.y1, graine: o.graine === undefined ? graineDe(w.x, w.z) : o.graine }, al = alea(P.graine), sol = o.sol, V = o.voisins || [], A = o.arrivee || null, T = o.toit || null;
    var aire = b.l * b.L, moyen = 0, bas = 1e9, haut = -1e9, n = 0, k, i, a, m, H, g, h, lum = T ? 0.3 * T[0] + 0.59 * T[1] + 0.11 * T[2] : 0.6, vif = T ? (T[0] - T[2]) / max(T[0], 0.05) : 0.3, gris = T && vif < 0.13;
    P.murs = murs(b);
    P.murs.forEach(function (m) {
      n = max(1, ceil(m.W / 1.6)); m.pas = m.W / n; m.g = new Float32Array(n + 1);
      for (i = 0; i <= n; i++) { g = m.g[i] = sol(m.ox + m.rx * i * m.pas, m.oz + m.rz * i * m.pas); if (g < bas) bas = g; if (g > haut) haut = g; moyen += g / (n + 1) / 4; }
    });
    P.bas = bas; P.yb = min(b.y0, bas) - 0.6; P.sol = moyen; H = b.y1 - moyen;

    /* ---- le genre ---- */
    var pres = 0; V.forEach(function (v) { if (v.l * v.L > 24) pres++; });
    if ((aire < 30 && H < 5.5) || (H < 2.5 && aire < 70)) P.genre = 'cabanon';
    else if (aire > 330 && b.y1 - bas < 11 && (gris || (!o.villas && b.l > 17.5 && H < 5.5))) P.genre = 'hangar';      // dix-huit mètres d’une seule portée, et bas : ce n’est pas une maison
    else if (aire > 170 && b.L / b.l > 1.7 && H < 7.5) P.genre = gris && !(o.hameau > 5) ? 'hangar' : 'ferme';
    else P.genre = o.hameau > 5 || pres > 1 ? 'village' : o.villas ? 'villa' : al() < 0.45 ? 'mas' : 'villa';
    var G = P.genre, r = al();
    P.mur = G === 'village' ? (r < 0.26 ? 'pierre' : r < 0.70 ? 'vieux' : 'crepi') : G === 'mas' ? (r < 0.6 ? 'pierre' : 'vieux') : G === 'ferme' ? (r < 0.5 ? 'pierre' : 'vieux') : G === 'cabanon' ? (gris && lum > 0.45 && r < 0.55 ? 'tole' : r < 0.52 ? 'pierre' : r < 0.74 ? 'planches' : 'vieux') : G === 'hangar' ? (r < 0.6 ? 'bac' : 'crepi') : 'crepi';

    /* ---- le toit ---- */
    r = al(); T = P.toit = { forme: 'deux', pente: 0.30 + 0.05 * al(), debord: 0.36 + 0.09 * al(), rive: 0.10, genoise: 2, matiere: 'tuiles', haut: 0 };
    if (G === 'villa') { T.forme = r < 0.42 && b.L / b.l < 2.2 ? 'quatre' : 'deux'; T.genoise = al() < 0.55 ? 1 : 0; T.debord = T.genoise ? 0.34 : 0.45; }
    if (G === 'village' || G === 'mas') T.genoise = al() < 0.72 ? 2 : 1;
    if (G === 'cabanon') { T.forme = r < 0.55 ? 'un' : 'deux'; T.genoise = 0; T.debord = 0.16; T.pente = 0.22 + 0.08 * al(); }
    if (G === 'hangar') { T.pente = 0.14; T.genoise = 0; T.debord = 0.2; T.matiere = 'tole'; }
    if (G === 'ferme') T.genoise = 1;
    if (P.mur === 'tole' || (gris && G === 'cabanon' && al() < 0.6)) T.matiere = 'tole';
    if (gris && lum > 0.62 && G !== 'cabanon' && G !== 'hangar' && al() < 0.5) { T.forme = 'plat'; T.matiere = 'beton'; T.debord = 0.05; T.genoise = 0; }
    if (H < 1.7) { T.forme = 'plat'; T.matiere = 'beton'; T.debord = 0.05; T.genoise = 0; if (P.mur !== 'crepi') P.mur = 'pierre'; }
    /* un appentis descend depuis la maison à laquelle il s’appuie */
    if (T.forme === 'un') { r = [0, 0, 0, 0]; for (k = 0; k < 4; k += 2) for (i = 1; i < 4; i++) V.forEach(function (v) { m = P.murs[k]; a = m.W * i / 4; if (dessus(v, m.ox + m.rx * a + m.nx * 0.5, m.oz + m.rz * a + m.nz * 0.5, 0) > b.y1 + 0.3) r[k]++; }); T.haut = r[2] > r[0] ? 2 : r[0] > r[2] ? 0 : al() < 0.5 ? 0 : 2; T.pente = min(T.pente, 0.9 / b.l + 0.1); }
    r = b.l * T.pente / 2; if (T.forme !== 'un' && r > 3.4) T.pente = 6.8 / b.l;
    /* ce qui dépasse de chaque mur : l’avant-toit, ou la rive. Presque rien sur un mur mitoyen : il entrerait chez la voisine et ressortirait devant ses fenêtres */
    P.murs.forEach(function (m) { m.mitoyen = mitoyen(P, m, V); m.debord = T.forme === 'plat' ? 0 : m.mitoyen ? (m.k & 1 ? 0.012 : 0.03) : T.forme === 'quatre' || !(m.k & 1) ? T.debord : T.rive; });

    /* ---- les couleurs ---- */
    r = PIERRES[floor(al() * PIERRES.length)]; P.couleurs = { pierre: teinte(r[0], r[1], r[2]), mur: null, volet: teinte.apply(null, choix(al, VOLETS)), cadre: null, toit: null, porte: null };
    P.famille = G === 'villa' ? 2 : 1; P.crepi = -1;                                       // plans() choisit, en regardant les voisines
    g = choix(al, T.matiere === 'tole' ? TOLES : TUILES); h = teinte(g[0], g[1], g[2]);
    if (T.matiere === 'tuiles' && o.toit && vif > 0.12) for (i = 0; i < 3; i++) h[i] = 0.55 * h[i] + 0.45 * borne(Math.pow(o.toit[i], 2.2) * (i === 0 ? 0.86 : i === 1 ? 0.72 : 0.62), 0.05, 0.62);
    if (T.matiere === 'beton') h = teinte(176, 168, 152);
    P.couleurs.toit = h;
    P.couleurs.cadre = al() < (G === 'villa' ? 0.85 : 0.5) ? teinte(226, 220, 206) : teinte(120, 88, 62);
    P.couleurs.porte = al() < 0.5 ? P.couleurs.volet : teinte.apply(null, choix(al, [[112, 78, 52], [96, 68, 50], [128, 96, 68], [86, 78, 66]]));
    r = al(); P.volets = G === 'hangar' || (G === 'cabanon' && r < 0.5) ? 'aucun' : G === 'villa' ? (r < 0.72 ? 'persiennes' : r < 0.82 ? 'barres' : 'aucun') : r < 0.55 ? 'persiennes' : r < 0.93 ? 'barres' : 'aucun';
    P.encadre = P.mur === 'pierre' ? (al() < 0.5 ? E_PIERRE : E_BOIS) : G === 'villa' ? (al() < 0.4 ? E_BANDEAU : 0) : G === 'village' || G === 'mas' || G === 'ferme' ? (r = al(), r < 0.45 ? E_BANDEAU : r < 0.7 ? E_PIERRE : 0) : 0;
    P.soubassement = P.mur === 'crepi' || P.mur === 'vieux' ? (al() < 0.55 ? 0.35 + 0.4 * al() : 0) : 0;

    P.rue = o.rue || null; ouvrir(P, V, A, al, sol); P.rue = null; P.murs.forEach(travees);
    cheminees(P, al);
    P.murs.forEach(function (m) { m.bas = min(P.yb, solMin(m, 0, m.W) - 0.6); });
    P.gouttiere = T.matiere !== 'tuiles' || T.forme === 'plat' ? 0 : al() < (G === 'villa' ? 0.7 : 0.3) ? 1 : 0; P.peint = alea(P.graine ^ 0x71e3)() < 0.5;      // une descente sur deux est peinte comme le mur
    if (P.gouttiere) P.murs.forEach(function (m) { if (!(m.k & 1) && (T.forme !== 'un' || m.k !== T.haut)) m.tuyau = descendre(P, m, V); });
    cieux(P, V);
    return P;
  }

  /*
   * Les ouvertures. Une ouverture : { a, y : son milieu et son pied ; l, h : sa largeur et sa hauteur ; genre ; col : sa travée ; fond : son retrait ; volet : 0 sans, 1 ouverts, 2 fermés, 3 le gauche seul ouvert, 4 le droit seul ;
   * graine ; style }. Les abscisses tombent sur des huitièmes de mètre, comptées depuis u0 : le nuanceur en tire un tirage par fenêtre.
   */
  function ouvrir(P, V, A, al, sol) {
    var G = P.genre, T = P.toit, f = -1, mieux = 0, k, m, i, j, a, d, s, q, n, nb, H, e, yP, porte = null, bo = [], c, h, l, y, x, z, essais, vieux = G !== 'villa' && G !== 'hangar', larg = G === 'villa' ? choix(al, [1.0, 1.2, 1.4]) : choix(al, [0.8, 0.9, 1.0]), pasDe = G === 'villa' ? 3.3 : 2.75 + 0.5 * al();
    /* ce qui monte devant le mur, à d mètres : le plus haut des voisines, puis du sol et des voisines */
    function voisine(m, a, d, h) { var x = m.ox + m.rx * a + m.nx * d, z = m.oz + m.rz * a + m.nz * d, i, q; for (i = 0; i < V.length; i++) { q = dessus(V[i], x, z, 0.03); if (q > h) h = q; } return h; }
    function devant(m, a, d) { return voisine(m, a, d, sol(m.ox + m.rx * a + m.nx * d, m.oz + m.rz * a + m.nz * d)); }
    /* rien devant l’ouverture au-dessus de y, sur un mètre ; ni voisine à moins de cinquante-cinq centimètres de ses bords : l’avant-toit barrerait la fenêtre, le mur arrêterait les volets */
    function aLAir(m, a, l, y) {
      var i, j; if (a - l / 2 < 0.28 || a + l / 2 > m.W - 0.28) return false; for (i = -1; i < 2; i++) for (j = 0; j < 3; j++) if (devant(m, a + i * (l / 2 + 0.05), j === 0 ? 0.12 : j === 1 ? 0.55 : 1.15) > y || (i && j < 2 && voisine(m, a + i * (l / 2 + 0.55), j ? 0.55 : 0.25, -1e9) > y)) return false; return true;
    }
    /* l’avant-toit d’une voisine plus basse, au ras de notre mur, passe-t-il devant l’ouverture ? */
    function barree(m, o) {
      var i, j, v, x, z, e; for (i = 0; i < V.length; i++) for (v = V[i], j = -1; j < 2; j++) { x = m.ox + m.rx * (o.a + j * o.l / 2) + m.nx * 0.02 - v.x; z = m.oz + m.rz * (o.a + j * o.l / 2) + m.nz * 0.02 - v.z; e = abs(x * v.c + z * v.s) - v.l / 2; if (e > -0.1 && e < 0.45 && abs(x * v.s - z * v.c) < v.L / 2 && v.y1 + 0.3 > o.y && v.y1 - 0.45 < o.y + o.h) return true; }
      return false;
    }
    function cale(m, a) { return round((m.u0 + a) * 8) / 8 - m.u0; }
    /* le seuil d’une porte : cinq centimètres au-dessus du plus haut du sol, lu au pied même du mur ; 1e9 si le sol y monte de plus de p mètres */
    function pas(m, a, l, p) { var i, h, b = 1e9, t = -1e9; for (i = -3; i < 4; i++) { h = sol(m.ox + m.rx * (a + l * i / 6) + m.nx * 0.04, m.oz + m.rz * (a + l * i / 6) + m.nz * 0.04); if (h < b) b = h; if (h > t) t = h; } return t - b > p ? 1e9 : t + 0.05; }
    function sousToit(m, a, l) { return min(arase(P, m.k, a - l / 2), arase(P, m.k, a + l / 2)) - (m.k & 1 && T.forme === 'deux' ? 0.25 : T.genoise ? 0.18 + 0.12 * T.genoise : 0.2); }
    function poser(m, o) { o.graine = floor(al() * 256); o.volet = o.volet || 0; o.fond = o.fond || (vieux ? 0.19 : 0.15); m.ouv.push(o); return o; }
    /* place pour les volets repliés, entre les coins du mur et les travées voisines */
    function volet(m, a, l, col) {
      var r = al(), k, v = 1, o, p = l + 0.06; if (P.volets === 'aucun') return 0;
      if (a - p < 0.06 || a + p > m.W - 0.06) v = 0; for (k = 0; k < m.ouv.length && v; k++) { o = m.ouv[k]; if (o.col !== col && abs(o.a - a) < p + (o.volet === 1 ? o.l : o.l / 2) + 0.12) v = 0; }
      return r < 0.17 ? 2 : !v ? (r < 0.6 ? 2 : 0) : r < 0.23 ? 3 : r < 0.29 ? 4 : 1;
    }

    /* la façade : longue, dégagée, tournée vers le chemin */
    for (k = 0; k < 4; k++) {
      m = P.murs[k]; n = 0; for (i = 0; i < 5; i++) { a = m.W * (i + 0.5) / 5; h = solDe(m, a); if (devant(m, a, 0.4) < h + 1 && devant(m, a, 1.4) < h + 1.3 && P.y1 - h > 1.75) n++; }
      m.libre = n / 5; m.vers = 0; if (A) { x = A.x - P.x; z = A.z - P.z; d = sqrt(x * x + z * z) || 1; m.vers = (x * m.nx + z * m.nz) / d; } if (P.rue) { d = P.rue(m); if (d < 45) m.vers = max(m.vers, 0.75 - d / 110); }
      s = m.libre * (0.35 + min(m.W, 14) / 14) * (1 + 1.2 * max(-0.5, m.vers)); if (m.libre > 0.15 && s > mieux) { mieux = s; f = k; }
    }
    P.facade = f;

    /* la porte : la travée la plus plane, sur la façade ; son seuil est le niveau zéro de la maison */
    if (f >= 0) {
      m = P.murs[f]; l = G === 'hangar' ? min(4, m.W * 0.5) : G === 'ferme' ? 1.1 : G === 'cabanon' ? 0.8 : 0.95; nb = max(1, round(m.W / pasDe)); mieux = 1e9;
      for (i = 0; i < nb; i++) {
        a = cale(m, m.W * (i + 0.5) / nb); if (a - l / 2 < 0.3) a = cale(m, l / 2 + 0.42); y = pas(m, a, l, 0.9); H = sousToit(m, a, l) - y; if (H < (G === 'cabanon' ? 1.45 : 1.75) || !aLAir(m, a, l, y + 0.45)) continue;
        s = y - solMin(m, a - l / 2, a + l / 2) + 0.6 * max(0, y - 0.05 - devant(m, a, 0.8)) + 0.35 * al() + (nb > 2 && (i === 0 || i === nb - 1) ? 0.25 : 0); if (s < mieux) { mieux = s; porte = { a: a, y: y, l: l, h: min(G === 'hangar' ? 3.6 : G === 'cabanon' ? 1.9 : 2.1, H), col: i }; }
      }
    }
    yP = P.seuil = porte ? porte.y : P.sol + 0.1; H = P.y1 - yP; n = G === 'hangar' || G === 'cabanon' ? 1 : borne(floor((H + 0.3) / 2.6), 1, 5); e = n > 1 ? min(H / n, 3.05) : min(H, 2.9);
    if (H < 1.7 && !porte) return;
    if (porte) { m = P.murs[f]; porte.genre = G === 'hangar' ? 'garage' : 'porte'; porte.fond = G === 'hangar' ? 0.12 : 0.17; porte.style = G === 'hangar' ? 2 : G === 'cabanon' || al() < 0.55 ? 0 : 1; porte.lampe = G !== 'cabanon' && G !== 'hangar' && al() < 0.6; if (G !== 'cabanon' && G !== 'hangar' && n > 1 && porte.h > 2.05) porte.h = min(porte.h, e - 0.35); poser(m, porte); }
    if (G === 'hangar') {
      /* jours en bandeau sous l’avant-toit */
      for (k = 0; k < 4; k++) { m = P.murs[k]; nb = floor(m.W / 5); for (i = 0; i < nb; i++) { a = cale(m, m.W * (i + 0.5) / nb); y = sousToit(m, a, 2) - 0.9; if (porte && k === f && abs(a - porte.a) < porte.l / 2 + 1.3) continue; if (y > solMax(m, a - 1, a + 1) + 1.6 && aLAir(m, a, 2, y)) poser(m, { a: a, y: y, l: 2, h: 0.8, genre: 'jour', col: i, fond: 0.06 }); } }
      return;
    }
    for (k = 0; k < 4; k++) {
      m = P.murs[k]; if (m.W < 2.2) continue; nb = max(1, round(m.W / pasDe)); s = k === f ? 0.96 : m.vers > 0.35 ? 0.9 : k & 1 ? 0.62 : 0.74; if (G === 'cabanon') { nb = 1; s = k === f ? 0 : 0.4; } if (G === 'ferme') s *= 0.75;
      for (i = 0; i < nb; i++) {
        c = m.W * (i + 0.5) / nb; if (vieux && nb > 1) c += (al() - 0.5) * 0.5; c = cale(m, c); if (k === f && porte && i === porte.col) c = porte.a;
        for (j = -1; j < n; j++) {
          q = al(); if (k === f && porte && i === porte.col && j === 0) continue; if (k === f && porte && i === porte.col && j < 0) continue;
          l = larg; h = G === 'villa' ? 1.25 : j <= 0 ? 1.25 : j === n - 1 && n > 2 ? 0.9 : 1.4; y = yP + j * e + (j === n - 1 && n > 2 ? 1.1 : 0.95); x = solMax(m, borne(c - 0.7, 0, m.W), borne(c + 0.7, 0, m.W));
          if (G === 'cabanon') { l = 0.6; h = 0.6; y = yP + 1.05; }
          if (j < 0) {                                                                     // le bas, du côté de la pente : cave, remise
            if (yP - x < 2.3 || q > 0.6) continue;
            if (q < 0.34 && aLAir(m, c, 1.1, x + 0.5)) { l = q < 0.14 && nb > 1 ? 2.2 : 1.0; if (aLAir(m, c, l, x + 0.5)) { y = pas(m, c, l, 0.6); if (yP - y > 1.9) poser(m, { a: c, y: y, l: l, h: min(2.05, yP - 0.2 - y), genre: l > 2 ? 'garage' : 'porte', style: l > 2 ? 3 : 0, col: i, fond: 0.17 }); } continue; }
            l = 0.6; h = 0.5; y = min(yP - 0.95, x + 1.3);
          } else if (q > s) continue;
          /* de plain-pied, là où le sol est au niveau du seuil : porte-fenêtre, garage, porte de remise */
          if (j === 0 && G !== 'cabanon' && abs(x - yP) < 0.3) {
            d = al(); if (G === 'villa' && nb > 2 && (i === 0 || i === nb - 1) && d < 0.3 && pas(m, c, 2.4, 0.4) < 1e8 && aLAir(m, c, 2.4, x + 0.5)) { y = pas(m, c, 2.4, 0.4); z = sousToit(m, c, 2.4); poser(m, { a: c, y: y, l: 2.4, h: min(2.05, z - y, n > 1 ? e - 0.4 : 9), genre: 'garage', style: 2, col: i, fond: 0.15 }); continue; }
            if (G === 'villa' && d < 0.7 && pas(m, c, 1.4, 0.4) < 1e8 && aLAir(m, c, 1.4, x + 0.5)) { y = pas(m, c, 1.4, 0.4); q = poser(m, { a: c, y: y, l: 1.4, h: min(2.15, sousToit(m, c, 1.4) - y, n > 1 ? e - 0.35 : 9), genre: 'baie', col: i }); q.volet = volet(m, c, 1.4, i); continue; }
            if (G !== 'villa' && k === f && nb > 2 && d < 0.22 && pas(m, c, 2, 0.4) < 1e8 && aLAir(m, c, 2.0, x + 0.5)) { y = pas(m, c, 2, 0.4); poser(m, { a: c, y: y, l: 2.0, h: min(2.25, sousToit(m, c, 2) - y, n > 1 ? e - 0.3 : 9), genre: 'garage', style: 3, col: i }); continue; }
          }
          y = ceil((y - P.yb) * 8) / 8 + P.yb; if (y < x + 0.4) { if (j < 0 || y + h < x + 1.1) continue; h = y + h - (x + 0.45); y = x + 0.45; if (h < 0.55) continue; }
          z = sousToit(m, c, l); if (y + h > z) h = z - y; if (h < 0.42) continue; if (h < 0.75) l = min(l, 0.7);
          if (!aLAir(m, c, l, y - 0.12)) { c = cale(m, m.W * 0.3); if (nb > 1 || !aLAir(m, c, l, y - 0.12)) continue; }
          q = poser(m, { a: c, y: y, l: l, h: h, genre: 'fenetre', col: i }); q.volet = h > 0.7 ? volet(m, c, l, i) : 0;
        }
      }
      /* pas de façade aveugle du côté du chemin : on cherche une place, de proche en proche */
      if (!m.ouv.length && m.vers > 0.2 && m.W > 2.6 && (G !== 'cabanon' || m.W > 5)) {
        for (essais = 0; essais < 12 && !m.ouv.length; essais++) { c = cale(m, m.W * (0.5 + (essais & 1 ? -1 : 1) * 0.07 * ((essais + 1) >> 1))); l = 0.7; h = 0.9; y = P.y1 - 1.45 - 0.35 * floor(essais / 4); x = solMax(m, borne(c - 0.5, 0, m.W), borne(c + 0.5, 0, m.W)); h = min(h, sousToit(m, c, l) - y); if (h > 0.5 && y > x + 0.4 && aLAir(m, c, l, y - 0.12)) poser(m, { a: c, y: y, l: l, h: h, genre: 'fenetre', col: 0 }); }
      }
    }
    /* que rien ne se touche */
    P.murs.forEach(function (m) {
      m.ouv = m.ouv.filter(function (o) { return o === porte || !barree(m, o); }); for (i = m.ouv.length - 1; i > 0; i--) { q = m.ouv[i]; for (j = i - 1; j >= 0; j--) { a = m.ouv[j]; if (abs(q.a - a.a) < (q.l + a.l) / 2 + 0.2 && q.y < a.y + a.h + 0.3 && a.y < q.y + q.h + 0.3) { m.ouv.splice(q.genre === 'fenetre' ? i : j, 1); break; } } }
    });
    /* un petit auvent de tuiles au-dessus de l’entrée : beaucoup de villas, quelques vieilles maisons ; là où rien ne le gêne, et au-dessus des têtes */
    if (!porte || T.matiere !== 'tuiles' || T.forme === 'plat' || G === 'cabanon' || alea(P.graine ^ 0x2c7)() > (G === 'villa' ? 0.72 : 0.22)) return;
    m = P.murs[f]; d = demiAuvent(porte); y = porte.y + porte.h; if (porte.a - d < 0.12 || porte.a + d > m.W - 0.12 || sousToit(m, porte.a, 2 * d) < y + 0.62) return;
    for (i = 0; i < m.ouv.length; i++) { q = m.ouv[i]; if (q !== porte && abs(q.a - porte.a) < d + q.l * (q.volet ? 1 : 0.5) + 0.08 && q.y < y + 0.72 && q.y + q.h > y + 0.10) return; }
    for (i = -1; i < 2; i++) for (j = 1; j < 4; j++) if (devant(m, porte.a + i * d, j * 0.28) > y - 2.11) return;
    porte.auvent = 1;
  }

  /* la demi-largeur d’un auvent : un nombre entier de files de tuiles */
  function demiAuvent(o) { return round((o.l + 0.84) / TUILE) * TUILE / 2; }

  /* les travées d’un mur : des intervalles qui se suivent, chacun avec ses ouvertures du bas vers le haut ; a, b : volets compris ; h0, h1 : sans eux */
  function travees(m) {
    var i, o, c, a, b; m.travees = []; m.ouv.sort(function (p, q) { return p.a - q.a || p.y - q.y; });
    for (i = 0; i < m.ouv.length; i++) {
      o = m.ouv[i]; c = m.travees[m.travees.length - 1]; a = o.a - o.l / 2; b = o.a + o.l / 2;
      if (!c || a >= c.h1 + 0.04) m.travees.push(c = { l: [], a: a, b: b, h0: a, h1: b }); c.l.push(o); c.h0 = min(c.h0, a); c.h1 = max(c.h1, b); c.a = min(c.a, a - (o.volet === 1 || o.volet === 3 ? o.l / 2 : 0)); c.b = max(c.b, b + (o.volet === 1 || o.volet === 4 ? o.l / 2 : 0));
    }
    m.travees.forEach(function (c) { c.l.sort(function (p, q) { return p.y - q.y; }); });
  }

  function cheminees(P, al) {
    var T = P.toit, n = P.genre === 'cabanon' ? (al() < 0.25 ? 1 : 0) : P.genre === 'hangar' || T.forme === 'plat' ? 0 : P.L * P.l > 90 && al() < 0.6 ? 2 : 1, i, a, d, q; P.cheminees = [];
    for (i = 0; i < n; i++) {
      q = P.genre === 'cabanon' ? 0.16 : 0.24 + 0.08 * al(); a = P.L * (i ? 0.16 + 0.12 * al() : 0.68 + 0.18 * al()); if (T.forme === 'quatre') a = borne(a, P.l * 0.4 + 0.5, P.L - P.l * 0.4 - 0.5); d = -P.l * (al() < 0.5 ? 0.36 + 0.08 * al() : 0.56 + 0.08 * al());
      P.cheminees.push({ a: a, d: d, u: q + 0.08 * al(), v: q, y: max(yToit(P, a, d) + 0.75, yToit(P, a, -P.l / 2) + (P.genre === 'cabanon' ? 0.35 : 0.5)) });
    }
  }
  /* part du ciel que les voisines laissent à chaque mur : aux deux bouts et au milieu, en bas et en haut */
  function cieux(P, V) {
    var AZ = [-1.1, -0.55, 0, 0.55, 1.1];
    P.murs.forEach(function (m) {
      m.ciel = []; for (var i = 0; i < 6; i++) {
        var a = m.W * (i % 3) / 2, y = i < 3 ? solDe(m, a) + 0.8 : P.y1 - 0.3, x = m.ox + m.rx * a + m.nx * 0.05, z = m.oz + m.rz * a + m.nz * 0.05, so = 0, po = 0;
        AZ.forEach(function (t) {
          var c = Math.cos(t), s = Math.sin(t), dx = m.nx * c + m.rx * s, dz = m.nz * c + m.rz * s, e = 0;
          V.forEach(function (v) {
            var px = x - v.x, pz = z - v.z, u = px * v.s - pz * v.c, w = px * v.c + pz * v.s, du = dx * v.s - dz * v.c, dw = dx * v.c + dz * v.s, a0, a1, b0, b1, t0, t1;
            if (abs(du) < 1e-6) du = 1e-6; if (abs(dw) < 1e-6) dw = 1e-6; a0 = (-v.L / 2 - u) / du; a1 = (v.L / 2 - u) / du; b0 = (-v.l / 2 - w) / dw; b1 = (v.l / 2 - w) / dw; t0 = max(min(a0, a1), min(b0, b1)); t1 = min(max(a0, a1), max(b0, b1));
            if (t1 > max(t0, 0.02) && v.y1 + 0.7 > y) e = max(e, Math.atan2(v.y1 + 0.7 - y, max(t0, 0.15)));
          });
          po += c; so += c * (1 - (2 * e + Math.sin(2 * e)) / Math.PI);
        });
        m.ciel.push(0.20 + 0.80 * so / po);                                                // au fond d’une ruelle, les murs d’en face se renvoient encore le jour
      }
    });
  }

  /*
   * Toutes les maisons d’une carte que l’on voit de près : à moins de LOIN mètres d’une piste (PLUS, s’il y en a peu), à moins de DEPART mètres d’un départ, et, de proche en proche, trois fois, celles qui les touchent. Se fait
   * par petits pas : un(i), pour i de 0 à n − 1 ; puis pris[i] dit celles que l’on bâtit.
   */
  function Choix(S, carte) {
    var L = carte.lesMurs || [], D = (carte.meta || {}).departs || [], B = L.map(repere), pris = [], r = {}, N = L.length, combien = 0;
    if (!Array.isArray(D)) D = Object.keys(D).map(function (q) { return D[q]; });
    function pres(b, d) { var t = S.pistePres ? S.pistePres(b.x, b.z, d + 25, r) : null; return !!t && versBoite(b, t.x, t.z) < d; }
    return { boites: B, pris: pris, n: N * 5, un: function (i) {
      var p = floor(i / N) - 1, b = B[i -= (p + 1) * N], j, k;
      if (p < 0) { if (pres(b, LOIN)) pris[i] = 1; for (k = 0; k < D.length && !pris[i]; k++) if (versBoite(b, D[k].x, D[k].z) < DEPART) pris[i] = 1; if (pris[i]) combien++; return; }
      if (!p) { if (!pris[i] && combien < ASSEZ && pres(b, PLUS)) pris[i] = 1; return; }
      if (pris[i] === p) for (j = 0; j < N; j++) if (!pris[j] && abs(b.x - B[j].x) + abs(b.z - B[j].z) < 40 && touche(b, B[j], 1.2)) pris[j] = p + 1;
    } };
  }
  /* deux boîtes à moins de e mètres l’une de l’autre ? (coins et milieux des côtés) */
  function touche(a, b, e) {
    var k, u, v, q; for (q = 0; q < 2; q++) { for (k = 0; k < 9; k++) { u = (k % 3 - 1) * b.L / 2; v = (floor(k / 3) - 1) * b.l / 2; if (versBoite(a, b.x + b.s * u + b.c * v, b.z - b.c * u + b.s * v) < e) return true; } k = a; a = b; b = k; } return false;
  }
  /* une boîte tout entière dans une autre, et sous son toit : on n’en verrait rien */
  function avalee(a, b) {
    var i, u, v; if (a.l * a.L >= b.l * b.L || a.y1 > dessus(b, a.x, a.z, 0) - 0.1) return false;
    for (i = 0; i < 4; i++) { u = (i & 1 ? 0.5 : -0.5) * a.L; v = (i & 2 ? 0.5 : -0.5) * a.l; if (versBoite(b, a.x + a.s * u + a.c * v, a.z - a.c * u + a.s * v) > 0.05) return false; }
    return true;
  }
  function Plans(S, carte, o) {
    var C = Choix(S, carte), L = carte.lesMurs || [], liste = (o && o.liste) || [], r = {}, me = { liste: liste, n: C.n + L.length, pris: C.pris, avalees: [] }; o = o || {};
    /* mètres d’un mur à la piste qui passe devant lui */
    function rue(m) { var x = m.ox + m.rx * m.W / 2, z = m.oz + m.rz * m.W / 2, t = S.pistePres(x + m.nx * 12, z + m.nz * 12, 45, r); if (!t) return 1e9; x = t.x - x; z = t.z - z; return x * m.nx + z * m.nz > 1 ? sqrt(x * x + z * z) : 1e9; }
    /* d’abord le choix, puis les plans, une boîte par pas */
    me.un = function (i) {
      if (i < C.n) { C.un(i); return; } i -= C.n;
      var w = L[i], b = C.boites[i], V = [], n = 0, j, q, d, t, P; if (!C.pris[i]) return;
      for (j = 0; j < L.length; j++) if (j !== i) { q = C.boites[j]; d = abs(q.x - b.x) + abs(q.z - b.z); if (C.pris[j] && d < 40 && avalee(b, q)) { b.numero = i; me.avalees.push(b); return; } if (d < 34 && q.l * q.L > 20) n++; if (d < 60 && sqrt((q.x - b.x) * (q.x - b.x) + (q.z - b.z) * (q.z - b.z)) < 16 + (q.L + b.L) / 2) V.push(q); }
      t = S.pistePres ? S.pistePres(b.x, b.z, PLUS + 25, r) : null;
      P = plan(w, { rue: S.pistePres ? rue : null, sol: o.sol || S.base, voisins: V, arrivee: t ? { x: t.x, z: t.z } : null, toit: o.toits ? o.toits(w, i) : null, hameau: n, villas: carte.id === 'esterel' }); P.numero = i; peindre(P, liste); liste.push(P);
    };
    return me;
  }
  /* le crépi : du pays, au hasard parmi ceux qui s’écartent assez des voisines. Une même teinte ne revient pas à moins de quatre-vingt-dix mètres si l’on peut l’éviter */
  function peindre(P, liste) {
    var al = alea(P.graine ^ 0x5bd1), k, i, d, q, c, e, mieux = -1e9, v;
    for (k = 0; k < CREPIS.length; k++) {
      d = 30 * al(); if (!(CREPIS[k][3] & P.famille)) continue; c = CREPIS[k]; e = 60;
      for (i = 0; i < liste.length; i++) { v = liste[i]; q = sqrt((v.x - P.x) * (v.x - P.x) + (v.z - P.z) * (v.z - P.z)) - (v.L + P.L) / 2; if (q > 90 || v.crepi < 0) continue; v = CREPIS[v.crepi]; q = max(q, 0); e = min(e, (abs(v[0] - c[0]) + abs(v[1] - c[1]) + abs(v[2] - c[2])) * (0.5 + q / 60) + 0.5 * q); }
      if (e < 10) e -= 60; if (e + d > mieux) { mieux = e + d; P.crepi = k; }
    }
    k = P.crepi; c = CREPIS[k]; c = teinte(c[0], c[1], c[2]); d = 0.94 + 0.1 * al(); P.couleurs.crepi = [c[0] * d, c[1] * d, c[2] * d];
    P.couleurs.mur = P.mur === 'pierre' ? P.couleurs.pierre : P.mur === 'planches' ? teinte(142, 127, 108) : P.mur === 'tole' || P.mur === 'bac' ? teinte.apply(null, TOLES[k % TOLES.length]) : P.couleurs.crepi;
  }
  function plans(S, carte, o) { var C = Plans(S, carte, o), i; for (i = 0; i < C.n; i++) C.un(i); if (o) o.pris = C.pris; return C.liste; }

  /* ================================================================== 3. le maillage */
  /*
   * La plume : des faces de quatre sommets (0, 1, 2, 3 dans le sens contraire des aiguilles, vues du dehors), 44 octets par sommet. Pleine, elle compte encore : une plume de zéro face sert à mesurer.
   *   position  x et z depuis le coin de la carte, y vrai             aN  normale, matière
   *   aU  (4 mm) mur : le long, la hauteur, au-dessus du sol, sous l’arase ; ouverture : …, sous l’arase, retrait ; toit : le long, dans la pente depuis le bord, depuis le faîte, pente
   *   aO  (2 mm) depuis le milieu de l’ouverture, demi-largeur, demi-hauteur             aC  couleur (racine), ciel
   *   aG  graine de la maison, orientation du mur, ce que le mur sait de l’ouverture, débord du toit (1,27 m)             aE  graine et style de l’élément ; soubassement d’un mur (1,27 m), ou hauteur au-dessus du sol de ce qu’il porte (10 cm) ; rang de la maison
   */
  function Plume(n) {
    var p = new Float32Array(n * 12), N = new Int8Array(n * 16), U = new Int16Array(n * 16), O = new Int16Array(n * 16), C = new Uint8Array(n * 16), G = new Uint8Array(n * 16), F = new Uint8Array(n * 16), me = { faces: n, position: p, aN: N, aU: U, aO: O, aC: C, aG: G, aE: F, k: 0, fin: n * 4, plein: false, x0: 0, z0: 0 };
    var nx = 0, ny = 0, nz = 0, mat = 0, cr = 0, cv = 0, cb = 0, ci = 255, g0 = 0, g1 = 0, g2 = 0, g3 = 0, e0 = 0, e1 = 0, e2 = 0, oa = 0, oy = 0, ol = 0, oh = 0;
    me.octets = n * 4 * 44; me.rang = 0;
    me.face = function (x, y, z, m) { nx = round(x * 127); ny = round(y * 127); nz = round(z * 127); mat = m; };
    me.couleur = function (c) { cr = round(255 * sqrt(borne(c[0], 0, 1))); cv = round(255 * sqrt(borne(c[1], 0, 1))); cb = round(255 * sqrt(borne(c[2], 0, 1))); };
    me.ciel = function (c) { ci = round(255 * borne(c, 0, 1)); };
    me.maison = function (g, angle, debord, sou) { g0 = g & 255; g1 = angle; g3 = round(borne(debord / 1.27, 0, 1) * 255); e2 = round(borne(sou / 1.27, 0, 1) * 255); };
    me.etat = function (e) { g2 = e; }; me.element = function (g, s) { e0 = g & 255; e1 = s; }; me.haut = function (h) { e2 = round(borne(h * 10, 0, 255)); };
    me.ouverture = function (a, y, l, h) { oa = a; oy = y; ol = round(l * 250); oh = round(h * 250); };          // milieu (a, y), largeur et hauteur ; demi-mesures en pas de 2 mm
    /* a, b : la place dans le plan du mur, pour l’ouverture ; u, v, w, t : aU */
    me.s = function (x, y, z, u, v, w, t, a, b) {
      var k = me.k, i = k * 4; me.k = k + 1; if (k >= me.fin) { me.plein = true; return; }
      p[k * 3] = x - me.x0; p[k * 3 + 1] = y; p[k * 3 + 2] = z - me.z0; N[i] = nx; N[i + 1] = ny; N[i + 2] = nz; N[i + 3] = mat;
      U[i] = round(u * 250); U[i + 1] = round(v * 250); U[i + 2] = round(borne(w, -120, 120) * 250); U[i + 3] = round(borne(t, -120, 120) * 250);
      O[i] = ol ? round((a - oa) * 500) : 0; O[i + 1] = ol ? round((b - oy) * 500) : 0; O[i + 2] = ol; O[i + 3] = oh;
      C[i] = cr; C[i + 1] = cv; C[i + 2] = cb; C[i + 3] = ci; G[i] = g0; G[i + 1] = g1; G[i + 2] = g2; G[i + 3] = g3; F[i] = e0; F[i + 1] = e1; F[i + 2] = e2; F[i + 3] = me.rang;
    };
    return me;
  }

  var MURS = { crepi: M_CREPI, vieux: M_VIEUX, pierre: M_PIERRE, planches: M_PLANCHES, tole: M_TOLE, bac: M_TOLE };
  var C_BANDEAU = [0.61, 0.565, 0.475], C_TAILLE = [0.555, 0.483, 0.376], C_LINTEAU = [0.150, 0.108, 0.072], C_SOUS = [0.22, 0.15, 0.10], C_FER = [0.05, 0.05, 0.05], C_ZINC = [0.27, 0.262, 0.245], C_FOND = [0.20, 0.18, 0.15];
  /* profils, le long puis vers le dehors : gouttière (GB : les deux faces de son bout de gauche, GO : l’ordre qui les retourne pour l’autre), descente, tuile faîtière ; coins d’une cheminée et leurs normales */
  var GX = [0.005, 0.02, 0.075, 0.12, 0.125], GY = [0, -0.065, -0.085, -0.05, 0.02], GB = [1, 2, 3, 4, 4, 0, 1, 1], GO = [3, 2, 1, 0, 6, 5, 4, 4], DX = [-0.04, -0.04, -0.02, 0.02, 0.04, 0.04], DY = [0, 0.05, 0.075, 0.075, 0.05, 0], FX = [-0.13, -0.07, 0.07, 0.13], FY = [-0.045, 0.055, 0.055, -0.045], QU = [1, 1, -1, -1], QV = [1, -1, -1, 1], QX = [0, 1, 0, -1], QZ = [1, 0, -1, 0];
  /* ce que rend le maçon : cinq groupes de six nombres (première face, nombre, normale x et z, un point du plan x et z ; les murs, puis le toit), et les faces qui portent ombre */
  function Sortie() { return { debut: 0, faces: 0, groupes: new Float64Array(30), volume: new Int32Array(10), nv: 0 }; }

  /*
   * Le maçon : une maison dans la plume E. pres : 0, de loin ; 1, de près ; 2, le seul bord des tuiles. Il travaille aussi en pleine sortie : rien n’y est créé, ses notes sont ici.
   */
  var mailler = (function () {
    var P, E, X, pres, T, C, m, W, q0, ng, mur0, cosT, sinT, bec, matT, styleV, vitre, HORS = 100;      // HORS : au-dessus du sol et sous l’arase, pour ce qui n’est pas un mur (cheminées, bois) : ni terre au pied, ni coulures, et la lumière de sa place
    function angle() { return round(Math.atan2(m.nz, m.nx) / Math.PI * 128) & 255; }
    function sur(k) { m = P.murs[k]; W = m.W; }
    function ferme(plan) { var g = X.groupes, i = ng++ * 6; g[i] = q0; g[i + 1] = E.k / 4 - q0; g[i + 2] = plan ? m.nx : 0; g[i + 3] = plan ? m.nz : 0; g[i + 4] = plan ? m.ox : P.x; g[i + 5] = plan ? m.oz : P.z; }
    function porte(a, n) { X.volume[X.nv++] = a; X.volume[X.nv++] = n; }
    /* le ciel qu’on voit d’un point du mur : droit du pied à l’arase, pour que deux morceaux voisins, découpés autrement, disent la même chose */
    function ciel(a, y) {
      var c = m.ciel, u = borne(a / W, 0, 1) * 2, i = min(1, floor(u)), b = solDe(m, borne(a, 0, W)), v = (y - b - 0.8) / max(1, P.y1 - b - 1.1); u -= i;
      return (c[i] * (1 - u) + c[i + 1] * u) * (1 - v) + (c[i + 3] * (1 - u) + c[i + 4] * u) * v;
    }
    /* un sommet du mur ; d : vers le dehors */
    function s(a, y, d) { E.ciel(ciel(a, y)); E.s(m.ox + m.rx * a + m.nx * d, y, m.oz + m.rz * a + m.nz * d, m.u0 + a, y - P.yb, y - solDe(m, borne(a, 0, W)), arase(P, m.k, borne(a, 0, W)) - y, a, y); }
    /* le même, pour ce qui est posé sur le mur ou dans une ouverture : sous l’arase et le retrait, à la place du sol et de l’arase ; sa hauteur au-dessus du sol passe par aE */
    function t(a, y, d) { E.ciel(ciel(a, y)); E.haut(y - solDe(m, borne(a, 0, W))); E.s(m.ox + m.rx * a + m.nx * d, y, m.oz + m.rz * a + m.nz * d, m.u0 + a, y - P.yb, arase(P, m.k, borne(a, 0, W)) - y, -d, a, y); }
    /* un morceau de mur, du sol (y0 nul) à l’arase (y1 nul) ; coupé sous le faîte, et tous les quatre mètres s’il touche le sol */
    function bande(a0, a1, y0, y1) {
      var c = W / 2, n, i, x, y; if (a1 - a0 < 0.004) return; if (a0 === 0) a0 = -0.002; if (a1 === W) a1 = W + 0.002;
      if (y1 === null && T.forme === 'deux' && m.k & 1 && a0 < c - 0.02 && a1 > c + 0.02) { bande(a0, c + 0.015, y0, y1); bande(c - 0.015, a1, y0, y1); return; }
      n = y0 === null && pres ? ceil((a1 - a0) / 4.2) : 1;
      for (i = 0; i < n; i++) { x = a0 + (a1 - a0) * i / n; y = a0 + (a1 - a0) * (i + 1) / n; s(x, y0 === null ? m.bas : y0, 0); s(y, y0 === null ? m.bas : y0, 0); s(y, y1 === null ? arase(P, m.k, y) : y1, 0); s(x, y1 === null ? arase(P, m.k, x) : y1, 0); }
    }
    /* un pavé contre le mur : devant, dessus, dessous, bouts */
    function pave(a0, a1, y0, y1, d0, d1, mat, bord) {
      E.face(m.nx, 0, m.nz, mat); t(a0, y0, d1); t(a1, y0, d1); t(a1, y1, d1); t(a0, y1, d1);
      E.face(0, 1, 0, bord); t(a0, y1, d1); t(a1, y1, d1); t(a1, y1, d0); t(a0, y1, d0);
      E.face(0, -1, 0, bord); t(a0, y0, d0); t(a1, y0, d0); t(a1, y0, d1); t(a0, y0, d1);
      E.face(-m.rx, 0, -m.rz, bord); t(a0, y0, d0); t(a0, y0, d1); t(a0, y1, d1); t(a0, y1, d0);
      E.face(m.rx, 0, m.rz, bord); t(a1, y0, d1); t(a1, y0, d0); t(a1, y1, d0); t(a1, y1, d1);
    }
    function etat(o) {
      var e = o.genre === 'fenetre' ? E_APPUI : 0; if (o.genre !== 'jour') e |= P.encadre; if (o.volet === 1 || o.volet === 3) e |= E_GAUCHE; if (o.volet === 1 || o.volet === 4) e |= E_DROITE; if (o.lampe) e |= E_LAMPE; if (o.auvent) e |= E_AUVENT; return e;
    }
    /* le fond d’une ouverture : vitrage, volets fermés, porte */
    function fond(o, d, e) {
      var a0 = o.a - o.l / 2 - e, a1 = o.a + o.l / 2 + e, y0 = o.y - e, y1 = o.y + o.h + e, w = o.genre === 'porte' || o.genre === 'garage' ? M_PORTE : o.volet === 2 ? M_VOLET : M_FENETRE;
      E.couleur(w === M_PORTE ? (o.genre === 'garage' && P.genre === 'villa' ? C.cadre : C.porte) : w === M_VOLET ? C.volet : C.cadre); E.element(o.graine, w === M_PORTE ? o.style : w === M_VOLET ? styleV + 4 : o.genre === 'baie' ? 2 + vitre : o.genre === 'jour' ? 4 : vitre);
      E.face(m.nx, 0, m.nz, w); t(a0, y0, d); t(a1, y0, d); t(a1, y1, d); t(a0, y1, d);
    }
    function volets(o) {
      var g = o.volet === 1 || o.volet === 3, d = o.volet === 1 || o.volet === 4, l = o.l / 2, y = o.y + o.h / 2; E.couleur(C.volet); E.element(o.graine, styleV);
      if (g) { E.ouverture(o.a - l * 1.5 - 0.015, y, l, o.h); pave(o.a - 2 * l - 0.015, o.a - l - 0.015, o.y + 0.01, o.y + o.h - 0.005, 0.012, 0.052, M_VOLET, M_ENDUIT); }
      if (d) { E.ouverture(o.a + l * 1.5 + 0.015, y, l, o.h); pave(o.a + l + 0.015, o.a + 2 * l + 0.015, o.y + 0.01, o.y + o.h - 0.005, 0.012, 0.052, M_VOLET, M_ENDUIT); }
      /* un seul battant ouvert : l’autre est tiré dans la baie */
      if (g !== d) { E.ouverture(o.a + (g ? l / 2 : -l / 2), y, l, o.h); E.element(o.graine, styleV + 8); E.face(m.nx, 0, m.nz, M_VOLET); y = g ? o.a : o.a - l; t(y, o.y, -0.035); t(y + l, o.y, -0.035); t(y + l, o.y + o.h, -0.035); t(y, o.y + o.h, -0.035); }
    }
    function percer(o) {
      var a0 = o.a - o.l / 2, a1 = o.a + o.l / 2, y0 = o.y, y1 = o.y + o.h, p = o.volet === 2 ? 0.045 : o.fond, q = 0.003, seuil = o.genre === 'porte' || o.genre === 'garage' || o.genre === 'baie', j;
      j = o.genre !== 'jour' && P.encadre === E_PIERRE;                                    // les jambages de pierre de taille font tout le tour du tableau
      E.couleur(j ? C_TAILLE : P.mur === 'pierre' ? C.pierre : C.mur); E.element(o.graine, (P.mur === 'pierre' && !j ? 1 : 0) + ((o.genre === 'fenetre' || o.genre === 'baie') && o.volet !== 2 ? 2 : 0));
      /* les tableaux passent trois millimètres devant le mur : à fleur, le jour perçait dans l’arête */
      E.face(m.rx, 0, m.rz, M_TABLEAU); t(a0, y0, q); t(a0, y0, -p); t(a0, y1, -p); t(a0, y1, q);
      E.face(-m.rx, 0, -m.rz, M_TABLEAU); t(a1, y0, -p); t(a1, y0, q); t(a1, y1, q); t(a1, y1, -p);
      E.face(0, -1, 0, M_TABLEAU); t(a0, y1, -p); t(a1, y1, -p); t(a1, y1, q); t(a0, y1, q);
      if (!seuil) { E.face(0, 1, 0, M_TABLEAU); t(a0, y0, q); t(a1, y0, q); t(a1, y0, -p); t(a0, y0, -p); }
      fond(o, -p, 0.003);
      if (o.genre === 'fenetre') { E.couleur(P.mur === 'pierre' || P.encadre === E_PIERRE ? C.pierre : C.mur); E.element(o.graine, 0); pave(a0 - 0.07, a1 + 0.07, y0 - 0.06, y0 + 0.006, -0.03, 0.055, M_ENDUIT, M_ENDUIT); }
      else if (seuil) { E.couleur(C.pierre); E.element(o.graine, 0); p = o.l > 2 ? 0 : 0.08; pave(a0 - p, a1 + p, y0 - 0.45, y0, -0.03 - o.fond, 0.065, M_ENDUIT, M_ENDUIT); }
      if (o.lampe && y1 + 0.5 < arase(P, m.k, o.a)) {                                      // une lanterne : son corps vitré, sa patte, son chapeau
        E.couleur(C_FER); E.element(o.graine, 0); E.ouverture(o.a, y1 + 0.25, 0.11, 0.17); pave(o.a - 0.055, o.a + 0.055, y1 + 0.165, y1 + 0.335, 0.035, 0.135, M_LAMPE, M_LAMPE);
        pave(o.a - 0.022, o.a + 0.022, y1 + 0.18, y1 + 0.40, 0, 0.036, M_ENDUIT, M_ENDUIT); pave(o.a - 0.075, o.a + 0.075, y1 + 0.333, y1 + 0.355, 0.012, 0.155, M_ENDUIT, M_ENDUIT);
      }
    }
    /* de loin : l’ouverture et ses volets, peints dans une seule face ; dessous, son encadrement */
    function rectangle(a0, a1, y0, y1, d) { t(a0, y0, d); t(a1, y0, d); t(a1, y1, d); t(a0, y1, d); }
    function peindreLoin(o) {
      var a, l = o.l / 2, a0 = o.a - l - (o.volet === 1 || o.volet === 3 ? l + 0.02 : 0), a1 = o.a + l + (o.volet === 1 || o.volet === 4 ? l + 0.02 : 0), y1 = o.y + o.h, w = o.genre === 'porte' || o.genre === 'garage', e = o.genre === 'jour' ? 0 : P.encadre;
      E.face(m.nx, 0, m.nz, M_LOIN);
      if (e) { E.couleur(e === E_BANDEAU ? C_BANDEAU : e === E_PIERRE ? C_TAILLE : C_LINTEAU); E.element(o.graine, 128); a = e === E_BANDEAU ? 0.13 : 0.20; if (e === E_BOIS) rectangle(o.a - l - 0.19, o.a + l + 0.19, y1, y1 + 0.15, 0.01); else rectangle(o.a - l - a, o.a + l + a, o.y, y1 + (e === E_BANDEAU ? 0.13 : 0.22), 0.01); }
      E.couleur(w ? (o.genre === 'garage' && P.genre === 'villa' ? C.cadre : C.porte) : C.volet); E.element(o.graine, w ? 8 + o.style : (o.volet === 2 ? 4 : 0) + styleV + vitre * 2 + (C.cadre[0] > 0.4 ? 16 : 0) + (o.genre === 'baie' ? 32 : o.genre === 'jour' ? 64 : 0));
      rectangle(a0, a1, w ? o.y : o.y - 0.06, y1, 0.02);
    }
    /* la peau du mur : ses couleurs et ce qu’il sait de lui */
    function peau(o) { E.maison(P.graine, angle(), m.debord, P.soubassement); E.element(o ? o.graine : 0, (P.mur === 'bac' ? 1 : 0) + (goulotte(m.k) ? 2 : 0)); E.etat(o ? etat(o) : 0); E.couleur(C.mur); if (o) E.ouverture(o.a, o.y + o.h / 2, o.l, o.h); else E.ouverture(0, 0, 0, 0); E.face(m.nx, 0, m.nz, mur0); }
    /* où couper le mur entre deux ouvertures, b dessous, h dessus : à ras de la première, pour que les coulures de l’appui de la seconde aient la place de s’éteindre */
    function coupe(b, h) { var y = b.y + b.h; return min((y + h.y) / 2, y + (b.auvent || b.lampe ? 0.80 : 0.36)); }
    function unMur(k) {
      var o, i, j, c, n, b0, b1, y0, y1, h0, h1, h, g, d; sur(k); q0 = E.k / 4; peau(null);
      if (!pres) {
        bande(0, W, null, null); porte(q0, E.k / 4 - q0);
        for (i = 0; i < m.ouv.length; i++) { o = m.ouv[i]; E.etat(etat(o)); E.ouverture(o.a, o.y + o.h / 2, o.l, o.h); peindreLoin(o); }
        ferme(true); return;
      }
      n = m.travees.length; if (!n) bande(0, W, null, null);
      for (i = 0; i < n; i++) {
        c = m.travees[i]; b0 = i ? borne((m.travees[i - 1].b + c.a) / 2, m.travees[i - 1].h1 + 0.01, c.h0 - 0.01) : 0; b1 = i + 1 < n ? borne((c.b + m.travees[i + 1].a) / 2, c.h1 + 0.01, m.travees[i + 1].h0 - 0.01) : W;
        for (j = 0; j < c.l.length; j++) {
          o = c.l[j]; h0 = o.a - o.l / 2; h1 = o.a + o.l / 2; y0 = j ? coupe(c.l[j - 1], o) : null; y1 = j + 1 < c.l.length ? coupe(o, c.l[j + 1]) : null; peau(o);
          /* les morceaux se chevauchent de trois centimètres, dans le même plan et de la même couleur : bord à bord, ou presque, des points clairs perçaient dans un mur vu d’enfilade */
          if (y1 !== null) y1 += 0.03; h = i + 1 < n ? min(b1 + 0.03, m.travees[i + 1].h0) : b1; g = h0 - min(0.03, h0 - b0); d = h1 + min(0.03, b1 - h1);
          bande(b0, h0, y0, y1); bande(h1, h, y0, y1); bande(g, d, y0, o.genre === 'fenetre' || o.genre === 'jour' ? o.y : o.y - 0.03); bande(g, d, o.y + o.h, y1);
          percer(o); if (o.volet !== 2 && o.volet) volets(o);
        }
      }
      ferme(true);
    }

    /* ---- le toit, dans le repère du mur m : a, y, d ; u et v : le long du bord, et depuis le bord dans la pente ---- */
    function r(a, y, d, u, v, w, z) { E.s(m.ox + m.rx * a + m.nx * d, y, m.oz + m.rz * a + m.nz * d, u, v, w, z, 0, 0); }
    function yPan(d) { return P.y1 + EP - T.pente * d; }
    /* de combien le toit dépasse du mur k ; k − 1 : son voisin de gauche, k + 1 : celui de droite */
    function bord(k) { return P.murs[k & 3].debord; }
    /* ce mur porte-t-il une gouttière ? */
    function goulotte(k) { return P.gouttiere && !P.murs[k].mitoyen && (T.forme === 'quatre' || (!(k & 1) && (T.forme !== 'un' || k !== T.haut))); }
    function nu(k, g, st, c) { sur(k); E.maison(P.graine, angle(), 0, 0); E.ouverture(0, 0, 0, 0); E.etat(0); E.element(g, st); E.ciel(c); }
    /* une bande droite, de bout en bout du mur : a0 à a1, y0 à y1, au plan d */
    function ruban(a0, a1, y0, y1, d) { r(a0, y0, d, 20 + a0, 0, 0, 0); r(a1, y0, d, 20 + a1, 0, 0, 0); r(a1, y1, d, 20 + a1, y1 - y0, 0, 0); r(a0, y1, d, 20 + a0, y1 - y0, 0, 0); }
    /* une bande couchée vue de dessous, entre d0 (contre le mur) et d1 ; de combien elle s’allonge aux deux bouts : e0 à d0 ; à d1, eg à gauche et ed à droite */
    function dessous(y, d0, d1, e0, eg, ed) { r(-e0, y, d0, -e0, 0, 0, 0); r(W + e0, y, d0, W + e0, 0, 0, 0); r(W + ed, y, d1, W + ed, d1 - d0, 0, 0); r(-eg, y, d1, -eg, d1 - d0, 0, 0); }
    /* un pan : son bord sur le mur k, entre a0 et a1 ; il monte de D mètres, où il va de f0 à f1 */
    function pan(k, a0, a1, D, f0, f1) {
      var d = bord(k), h = (D + d) / cosT; nu(k, k, 0, 1); E.face(m.nx * sinT, cosT, m.nz * sinT, matT); E.couleur(C.toit);
      r(a0, yPan(d), d, a0 + 20, 0, h, T.pente); r(a1, yPan(d), d, a1 + 20, 0, h, T.pente); r(f1, yPan(-D), -D, f1 + 20, h, 0, T.pente); r(f0, yPan(-D), -D, f0 + 20, h, 0, T.pente);
    }
    /* sous l’avant-toit du mur k ; coin : il tourne (quatre pentes) */
    function sousface(k, coin) {
      var d = bord(k), y = yPan(d), n = P.murs[k].mitoyen ? 0 : T.genoise, eg = bord(k - 1), ed = bord(k + 1), i, z, a, b, dn, h = 0.10, x; nu(k, k, 3, 0.8);
      E.face(m.nx, 0, m.nz, T.matiere === 'tuiles' ? M_GENOISE : M_ZINC); E.couleur(C.toit); ruban(-eg, W + ed, y - bec, y, d);
      if (!pres || !n) {
        E.face(-m.nx * sinT, -cosT, -m.nz * sinT, T.genoise ? M_ENDUIT : M_PLANCHES); E.couleur(T.genoise ? C.crepi : C_SOUS); E.ciel(0.35); E.element(k, 9); a = yPan(0) - bec - (n && !pres ? 0.12 : 0); b = coin ? 0 : 1;
        r(-b * eg, a, 0, -b * eg, 0, 0, 0); r(W + b * ed, a, 0, W + b * ed, 0, 0, 0); r(W + ed, y - bec, d, W + ed, d, 0, 0); r(-eg, y - bec, d, -eg, d, 0, 0); return;
      }
      /* la génoise : un ou deux rangs de tuiles pris dans le mortier, chacun plus avancé que celui qui le porte */
      dn = (d - 0.09) / n; z = y - bec; x = coin ? 1 : 0;
      for (i = n; i > 0; i--) {
        b = i * dn; a = (i - 1) * dn; E.ciel(0.25); E.element(k, 9);
        if (i === n) { E.face(0, -1, 0, M_ENDUIT); E.couleur(C.toit); dessous(z, b, d, x * b, eg, ed); }
        E.face(m.nx, 0, m.nz, M_GENOISE); E.couleur(C.toit); E.ciel(0.45); E.element(k, i); ruban(-x * b, W + x * b, z - h, z, b);
        E.face(0, -1, 0, M_ENDUIT); E.couleur(C.crepi); E.ciel(0.25); E.element(k, 9); dessous(z - h, a, b, x * a, x * b, x * b);
        if (!coin) {                                                                     // ses bouts, au ras du pignon ; le rang du haut est bouché jusque sous les tuiles
          a = i === n ? yPan(b) - 0.012 : z; y = i === n ? yPan(0) - 0.012 : z;
          E.ciel(0.6); E.face(-m.rx, 0, -m.rz, M_ENDUIT); r(0, z - h, 0, 0, 0, 0, 0); r(0, z - h, b, b, 0, 0, 0); r(0, a, b, b, a - z + h, 0, 0); r(0, y, 0, 0, y - z + h, 0, 0);
          E.face(m.rx, 0, m.rz, M_ENDUIT); r(W, z - h, b, b, 0, 0, 0); r(W, z - h, 0, 0, 0, 0, 0); r(W, y, 0, 0, y - z + h, 0, 0); r(W, a, b, b, a - z + h, 0, 0);
        }
        z -= h;
      }
    }
    /* la rive : le bout des tuiles le long du pignon k ; en montant puis en descendant */
    function rive(k) {
      var e = bord(k), eg = bord(k - 1), ed = bord(k + 1), i, a0, a1, y0, y1, z, h = 0.13, un = T.forme === 'un', sens = (T.haut === 2) === (k === 1); nu(k, k, 5, 1);
      for (i = 0; i < (un ? 1 : 2); i++) {
        a0 = i ? W / 2 : -eg; a1 = i || un ? W + ed : W / 2; y0 = P.y1 + EP + T.pente * (un ? (sens ? a0 : W - a0) : i ? W / 2 : -eg); y1 = P.y1 + EP + T.pente * (un ? (sens ? a1 : W - a1) : i ? -ed : W / 2);
        E.face(m.nx, 0, m.nz, T.matiere === 'tuiles' ? M_GENOISE : M_ZINC); E.element(k, 5); E.couleur(C.toit); E.ciel(1); r(a0, y0 - h, e, a0 + 20, 0, 0, 0); r(a1, y1 - h, e, a1 + 20, 0, 0, 0); r(a1, y1, e, a1 + 20, h, 0, 0); r(a0, y0, e, a0 + 20, h, 0, 0);
        /* son bout, sous l’égout : sans lui, un carré de ciel au coin du toit */
        z = h - bec + 0.002;
        if (pres && !i) { E.face(-m.rx, 0, -m.rz, M_GENOISE); E.ciel(0.7); r(a0, y0 - h, 0, 20, 0, 0, 0); r(a0, y0 - h, e, 20 + e, 0, 0, 0); r(a0, y0 - h + z, e, 20 + e, z, 0, 0); r(a0, y0 - h + z, 0, 20, z, 0, 0); }
        if (pres && (i || un)) { E.face(m.rx, 0, m.rz, M_GENOISE); E.ciel(0.7); r(a1, y1 - h, e, 20 + e, 0, 0, 0); r(a1, y1 - h, 0, 20, 0, 0, 0); r(a1, y1 - h + z, 0, 20, z, 0, 0); r(a1, y1 - h + z, e, 20 + e, z, 0, 0); }
        E.face(0, -1, 0, M_ENDUIT); E.element(k, 9); E.couleur(C.crepi); E.ciel(0.35); r(a0, y0 - h, 0, a0, 0, 0, 0); r(a1, y1 - h, 0, a1, 0, 0, 0); r(a1, y1 - h, e, a1, e, 0, 0); r(a0, y0 - h, e, a0, e, 0, 0);
      }
    }
    /* tuiles posées à cheval sur une arête : de (a0, d0) à (a1, d1), dans le repère du mur 0 */
    function faitage(a0, d0, y0, a1, d1, y1, bouts) {
      var ax = a1 - a0, az = d1 - d0, l = sqrt(ax * ax + az * az) || 1, px = -az / l, pz = ax / l, i, n0, n1, q, hx, hz; nu(0, 7, 1, 1); E.couleur(C.toit);
      /* ses bouts, pris dans le mortier : 1, le premier ; 2, l’autre aussi */
      for (i = 0; i < bouts; i++) {
        q = i ? 1 : -1; hx = ax / l * q; hz = az / l * q; E.element(7, 9); E.face(m.rx * hx + m.nx * hz, 0, m.rz * hx + m.nz * hz, M_ENDUIT); n0 = i ? a1 : a0; n1 = i ? d1 : d0; hz = i ? y1 : y0;
        r(n0 - px * FX[0] * q, hz + FY[0], n1 - pz * FX[0] * q, 0, 0, 0, 0); r(n0 - px * FX[3] * q, hz + FY[3], n1 - pz * FX[3] * q, 0.26, 0, 0, 0); r(n0 - px * FX[2] * q, hz + FY[2], n1 - pz * FX[2] * q, 0.2, 0.1, 0, 0); r(n0 - px * FX[1] * q, hz + FY[1], n1 - pz * FX[1] * q, 0.06, 0.1, 0, 0);
      }
      E.element(7, 1);
      for (i = 2; i >= 0; i--) {
        n0 = FY[i] - FY[i + 1]; n1 = FX[i + 1] - FX[i]; q = sqrt(n0 * n0 + n1 * n1); hx = px * n0 / q; hz = pz * n0 / q; E.face(m.rx * hx + m.nx * hz, n1 / q, m.rz * hx + m.nz * hz, matT);
        r(a0 + px * FX[i + 1], y0 + FY[i + 1], d0 + pz * FX[i + 1], 0, FX[i + 1], 0, 0); r(a1 + px * FX[i + 1], y1 + FY[i + 1], d1 + pz * FX[i + 1], l, FX[i + 1], 0, 0); r(a1 + px * FX[i], y1 + FY[i], d1 + pz * FX[i], l, FX[i], 0, 0); r(a0 + px * FX[i], y0 + FY[i], d0 + pz * FX[i], 0, FX[i], 0, 0);
      }
    }
    /* quatre faces debout autour de (a, d), demi-côtés u et v, de y0 à y1, et leur dessus */
    function pilier(a, d, u, v, y0, y1, mat, dessus) {
      var i, p; for (i = 0; i < 4; i++) {
        p = (i + 3) % 4; E.face(m.rx * QX[i] + m.nx * QZ[i], 0, m.rz * QX[i] + m.nz * QZ[i], mat);
        r(a + QU[p] * u, y0, d + QV[p] * v, i * 1.7 + (i & 1 ? QV[p] * v : QU[p] * u), y0 - P.yb, HORS, HORS); r(a + QU[i] * u, y0, d + QV[i] * v, i * 1.7 + (i & 1 ? QV[i] * v : QU[i] * u), y0 - P.yb, HORS, HORS);
        r(a + QU[i] * u, y1, d + QV[i] * v, i * 1.7 + (i & 1 ? QV[i] * v : QU[i] * u), y1 - P.yb, HORS, HORS); r(a + QU[p] * u, y1, d + QV[p] * v, i * 1.7 + (i & 1 ? QV[p] * v : QU[p] * u), y1 - P.yb, HORS, HORS);
      }
      if (dessus) { E.face(0, 1, 0, M_ENDUIT); r(a - u, y1, d + v, 0, 0, 0, 0); r(a + u, y1, d + v, 2 * u, 0, 0, 0); r(a + u, y1, d - v, 2 * u, 2 * v, 0, 0); r(a - u, y1, d - v, 0, 2 * v, 0, 0); }
    }
    /* une pièce de bois sous l’auvent, ou le coude d’une descente : huit centimètres de large, e de haut ; son arête du haut va de (d0, y0) à (d1, y1). Ses côtés et son dessous ; puis son bout, ou son dessus */
    function barre(a, d0, y0, d1, y1, e, mat, bout) {
      var l = sqrt((d1 - d0) * (d1 - d0) + (y1 - y0) * (y1 - y0)), nd = (y1 - y0) / l, ny = (d1 - d0) / l, b = a - 0.04, c = a + 0.04;
      E.face(-m.rx, 0, -m.rz, mat); r(b, y0 - e, d0, 0, 0, HORS, HORS); r(b, y1 - e, d1, 0, l, HORS, HORS); r(b, y1, d1, e, l, HORS, HORS); r(b, y0, d0, e, 0, HORS, HORS);
      E.face(m.rx, 0, m.rz, mat); r(c, y1 - e, d1, 0, l, HORS, HORS); r(c, y0 - e, d0, 0, 0, HORS, HORS); r(c, y0, d0, e, 0, HORS, HORS); r(c, y1, d1, e, l, HORS, HORS);
      E.face(m.nx * nd, -ny, m.nz * nd, mat); r(b, y0 - e, d0, 0, 0, HORS, HORS); r(c, y0 - e, d0, 0.08, 0, HORS, HORS); r(c, y1 - e, d1, 0.08, l, HORS, HORS); r(b, y1 - e, d1, 0, l, HORS, HORS);
      if (bout) { E.face(m.nx, 0, m.nz, mat); r(b, y1 - e, d1, 0, 0, HORS, HORS); r(c, y1 - e, d1, 0.08, 0, HORS, HORS); r(c, y1, d1, 0.08, e, HORS, HORS); r(b, y1, d1, 0, e, HORS, HORS); }
      else { E.face(-m.nx * nd, ny, -m.nz * nd, mat); r(b, y1, d1, 0, l, HORS, HORS); r(c, y1, d1, 0.08, l, HORS, HORS); r(c, y0, d0, 0.08, 0, HORS, HORS); r(b, y0, d0, 0, 0, HORS, HORS); }
    }
    /* l’auvent d’une porte : son pan de tuiles, leur bord, ses joues ; de près, son plancher, et deux équerres de bois, chevron et jambe de force. Quatre-vingts centimètres de saillie, trente pour cent de pente */
    function auvent(k, o) {
      var w = demiAuvent(o), a0 = o.a - w, a1 = o.a + w, y = o.y + o.h, h = y + 0.56, b = y + 0.32, u = 95 * TUILE, v = u + 2 * w, i, a, x = pres ? M_PLANCHES : M_ENDUIT; nu(k, 40, 0, 0.9);
      E.face(m.nx * 0.287, 0.958, m.nz * 0.287, matT); E.couleur(C.toit); r(a0, b, 0.8, u, 0, 0.835, 0.3); r(a1, b, 0.8, v, 0, 0.835, 0.3); r(a1, h, 0, v, 0.835, 0, 0.3); r(a0, h, 0, u, 0.835, 0, 0.3);
      i = pres ? 0.07 : 0.13; E.face(m.nx, 0, m.nz, M_GENOISE); E.element(40, 3); r(a0, b - i, 0.8, u, 0, 0, 0); r(a1, b - i, 0.8, v, 0, 0, 0); r(a1, b, 0.8, v, i, 0, 0); r(a0, b, 0.8, u, i, 0, 0);
      E.couleur(C_SOUS); E.element(40, 9);
      E.face(-m.rx, 0, -m.rz, x); r(a0, h - 0.13, 0, 0, 0, HORS, HORS); r(a0, b - 0.13, 0.8, 0, 0.8, HORS, HORS); r(a0, b, 0.8, 0.13, 0.8, HORS, HORS); r(a0, h, 0, 0.13, 0, HORS, HORS);
      E.face(m.rx, 0, m.rz, x); r(a1, b - 0.13, 0.8, 0, 0.8, HORS, HORS); r(a1, h - 0.13, 0, 0, 0, HORS, HORS); r(a1, h, 0, 0.13, 0, HORS, HORS); r(a1, b, 0.8, 0.13, 0.8, HORS, HORS);
      if (!pres) return;
      E.face(m.nx, 0, m.nz, M_PLANCHES); r(a0, b - 0.13, 0.785, 0, a0, HORS, HORS); r(a1, b - 0.13, 0.785, 0, a1, HORS, HORS); r(a1, b, 0.785, 0.13, a1, HORS, HORS); r(a0, b, 0.785, 0.13, a0, HORS, HORS);
      E.ciel(0.40); E.face(-m.nx * 0.287, -0.958, -m.nz * 0.287, M_PLANCHES); r(a0, h - 0.13, 0, a0, 0, HORS, HORS); r(a1, h - 0.13, 0, a1, 0, HORS, HORS); r(a1, b - 0.13, 0.8, a1, 0.8, HORS, HORS); r(a0, b - 0.13, 0.8, a0, 0.8, HORS, HORS);
      E.ciel(0.6);
      for (i = -1; i < 2; i += 2) { a = o.a + i * (w - 0.14); barre(a, 0, y + 0.433, 0.70, y + 0.223, 0.09, M_PLANCHES, true); barre(a, 0, y + 0.015, 0.56, y + 0.179, 0.075, M_PLANCHES, false); }
    }
    /* le corps, sa ceinture, quatre pieds et une dalle : le vent passe, la pluie non */
    function cheminee(c) {
      var u = c.u, v = c.v, y0 = min(yToit(P, c.a - u, c.d), yToit(P, c.a + u, c.d), yToit(P, c.a, c.d - v), yToit(P, c.a, c.d + v)) - 0.15, k, e = 0.07; nu(0, 0, 9, 1); E.couleur(P.mur === 'pierre' ? C.pierre : C.crepi);
      pilier(c.a, c.d, u, v, y0, c.y, P.mur === 'pierre' ? M_PIERRE : M_ENDUIT, true); if (!pres) return;
      E.couleur(C.pierre); pilier(c.a, c.d, u + 0.03, v + 0.03, c.y - 0.12, c.y - 0.05, M_ENDUIT, true);
      E.couleur(C.crepi); for (k = 0; k < 4; k++) pilier(c.a + QU[k] * (u - 0.05), c.d + QV[k] * (v - 0.05), 0.05, 0.05, c.y, c.y + 0.16, M_ENDUIT, false);
      E.couleur(C.pierre); pilier(c.a, c.d, u + e, v + e, c.y + 0.16, c.y + 0.22, M_ENDUIT, true);
      E.face(0, -1, 0, M_ENDUIT); E.ciel(0.3); u += e; v += e; k = c.y + 0.16; r(c.a - u, k, c.d - v, 0, 0, 0, 0); r(c.a + u, k, c.d - v, 2 * u, 0, 0, 0); r(c.a + u, k, c.d + v, 2 * u, 2 * v, 0, 0); r(c.a - u, k, c.d + v, 0, 2 * v, 0, 0); E.ciel(1);
    }
    /* gouttière demi-ronde au bord du mur k : fermée à ses deux bouts ; sur un toit à quatre pentes, coupée d’onglet pour rejoindre la suivante */
    function gouttiere(k) {
      var d = bord(k), y = yPan(d) - bec + 0.02, x = T.forme === 'quatre' ? 1 : 0, eg = bord(k - 1), ed = bord(k + 1), i, q, n0, n1; nu(k, k, 0, 0.35); E.couleur(C_FOND);
      function g(i, v) { r(-eg - x * GX[i], y + GY[i], d + GX[i], -eg, v, 0, 0); } function h(i, v) { r(W + ed + x * GX[i], y + GY[i], d + GX[i], W + ed, v, 0, 0); }
      E.face(-m.nx * 0.63, 0.777, -m.nz * 0.63, M_ENDUIT); g(4, 0); h(4, 0); h(1, 0.13); g(1, 0.13); E.ciel(0.8); E.couleur(C_ZINC);      // vue d’en haut, elle a un fond ; penché vers le mur, il tourne le dos à qui la voit d’en bas et ne perce pas en pointillé
      for (i = 0; i < 4; i++) { n0 = GY[i] - GY[i + 1]; n1 = GX[i + 1] - GX[i]; q = -sqrt(n0 * n0 + n1 * n1); E.face(m.nx * n0 / q, n1 / q, m.nz * n0 / q, M_ZINC); g(i, i * 0.04); h(i, i * 0.04); h(i + 1, i * 0.04 + 0.04); g(i + 1, i * 0.04 + 0.04); }
      if (!x) { E.face(-m.rx, 0, -m.rz, M_ZINC); for (i = 0; i < 8; i++) g(GB[i], 0); E.face(m.rx, 0, m.rz, M_ZINC); for (i = 0; i < 8; i++) h(GB[GO[i]], 0); }
    }
    /* sa descente, là où le plan l’a mise, et le coude qui l’y amène sous la génoise */
    function descente(k) {
      var a = P.murs[k].tuyau, z = yPan(bord(k)) - bec, y0, y1, i, n0, n1, q; if (a < 0) return; nu(k, k, 0, 0.7); E.couleur(P.peint ? C.mur : C_ZINC); y0 = solDe(m, a) - 0.1; y1 = z - 0.16 - 0.1 * T.genoise;
      barre(a, 0, y1 + 0.06, bord(k) + 0.08, z - 0.03, 0.07, M_ZINC, false);
      for (i = 0; i < 5; i++) { n0 = DY[i + 1] - DY[i]; n1 = DX[i + 1] - DX[i]; q = sqrt(n0 * n0 + n1 * n1); E.face(-m.rx * n0 / q + m.nx * n1 / q, 0, -m.rz * n0 / q + m.nz * n1 / q, M_ZINC); r(a + DX[i], y0, DY[i], i * 0.04, 0, 0, 0); r(a + DX[i + 1], y0, DY[i + 1], i * 0.04 + 0.04, 0, 0, 0); r(a + DX[i + 1], y1, DY[i + 1], i * 0.04 + 0.04, y1 - y0, 0, 0); r(a + DX[i], y1, DY[i], i * 0.04, y1 - y0, 0, 0); }
    }
    function dalle() {
      var i, d = T.debord, y = P.y1 + 0.03; nu(0, 0, 9, 1); E.face(0, 1, 0, M_ENDUIT); E.couleur(C.toit); r(-d, y, d, 0, 0, 0, 0); r(P.L + d, y, d, P.L, 0, 0, 0); r(P.L + d, y, -P.l - d, P.L, P.l, 0, 0); r(-d, y, -P.l - d, 0, P.l, 0, 0);
      for (i = 0; i < 4; i++) { sur(i); E.ciel(0.8); E.face(m.nx, 0, m.nz, M_ENDUIT); ruban(-d, W + d, y - 0.09, y, d); E.face(0, -1, 0, M_ENDUIT); E.ciel(0.4); dessous(y - 0.09, 0, d, 0, d, d); }
    }
    function appentis() {
      var d = bord(T.haut), y = P.y1 + EP + T.pente * (P.l + d), k = 2 - T.haut, eg = bord(k - 1), ed = bord(k + 1); pan(k, -eg, P.L + ed, P.l + d, -eg, P.L + ed); sousface(k, false); rive(1); rive(3);
      nu(T.haut, 0, 9, 1); E.face(m.nx, 0, m.nz, M_ENDUIT); E.couleur(C.toit); ruban(-ed, W + eg, y - 0.1, y, d);
      E.face(0, -1, 0, M_ENDUIT); E.ciel(0.4); r(-ed, y - 0.1 - T.pente * d, 0, 0, 0, 0, 0); r(W + eg, y - 0.1 - T.pente * d, 0, W, 0, 0, 0); r(W + eg, y - 0.1, d, W, d, 0, 0); r(-ed, y - 0.1, d, 0, d, 0, 0);
    }
    function leToit() {
      var l = P.l, L = P.L, d = T.debord, i, y; q0 = E.k / 4;
      if (T.forme === 'plat') { dalle(); if (!pres) porte(q0, E.k / 4 - q0); ferme(false); return; }
      if (T.forme === 'deux') { for (i = 0; i < 4; i += 2) { pan(i, -bord(i - 1), L + bord(i + 1), l / 2, -bord(i - 1), L + bord(i + 1)); sousface(i, false); } rive(1); rive(3); }
      else if (T.forme === 'quatre') { pan(0, -d, L + d, l / 2, l / 2, L - l / 2); pan(2, -d, L + d, l / 2, l / 2, L - l / 2); pan(1, -d, l + d, l / 2, l / 2, l / 2); pan(3, -d, l + d, l / 2, l / 2, l / 2); for (i = 0; i < 4; i++) sousface(i, true); }
      else appentis();
      for (i = 0; i < 4; i++) for (y = 0; y < P.murs[i].ouv.length; y++) if (P.murs[i].ouv[y].auvent) auvent(i, P.murs[i].ouv[y]);
      for (i = 0; i < P.cheminees.length; i++) cheminee(P.cheminees[i]);
      if (!pres) { porte(q0, E.k / 4 - q0); ferme(false); return; }
      if (T.matiere === 'tuiles') {
        y = P.y1 + EP + T.pente * l / 2;
        if (T.forme === 'deux') faitage(-bord(3), -l / 2, y, L + bord(1), -l / 2, y, 2);
        if (T.forme === 'quatre') { faitage(l / 2, -l / 2, y, L - l / 2, -l / 2, y, 0); i = P.y1 + EP - T.pente * d; faitage(-d, d, i, l / 2, -l / 2, y, 1); faitage(-d, -l - d, i, l / 2, -l / 2, y, 1); faitage(L + d, d, i, L - l / 2, -l / 2, y, 1); faitage(L + d, -l - d, i, L - l / 2, -l / 2, y, 1); }
        for (i = 0; i < 4; i++) if (goulotte(i)) { gouttiere(i); descente(i); }
      }
      ferme(false);
    }
    /* le bord des tuiles, en vrai relief : au bout de chaque file, une demi-lune et son dos, qui se fond dans le pan à quarante centimètres. aU.w : ce que le nuanceur ôte aux sommets du haut pour les coucher sous le pan */
    function ourlet(k) {
      var d = bord(k), eg = bord(k - 1), ed = bord(k + 1), n, i, x, y0 = yPan(d), y1 = yPan(d - 0.4), a, h = 0.055, H = 0.068, B = 0.016; nu(k, k, 6, 1); E.couleur(C.toit); n = floor((W + eg + ed) / TUILE); a = ceil((20 - eg) / TUILE - 0.2) * TUILE - 20;
      for (i = 0; i < n; i++) {
        x = a + (i + 0.5) * TUILE; if (x + 0.09 > W + ed) break;
        E.element(k, 6); E.face(m.nx, 0, m.nz, M_GENOISE); r(x - 0.088, y0 - 0.012, d + 0.012, -0.088, -0.012, 0, 0); r(x + 0.088, y0 - 0.012, d + 0.012, 0.088, -0.012, 0, 0); r(x + 0.048, y0 + h, d + 0.012, 0.048, h, 0, H); r(x - 0.048, y0 + h, d + 0.012, -0.048, h, 0, H);
        E.element(k, 2);
        E.face(m.rx * -0.82 + m.nx * 0.18, 0.55, m.rz * -0.82 + m.nz * 0.18, matT); r(x - 0.088, y0 - 0.012, d + 0.012, x + 20 - 0.088, 0, 1, 0); r(x - 0.048, y0 + h, d + 0.012, x + 20 - 0.048, 0, 1, H); r(x - 0.048, y1 + 0.002, d - 0.4, x + 20 - 0.048, 0.42, 1, B); r(x - 0.088, y1 - 0.012, d - 0.4, x + 20 - 0.088, 0.42, 1, 0);
        E.face(m.nx * 0.42, 0.90, m.nz * 0.42, matT); r(x - 0.048, y0 + h, d + 0.012, x + 20 - 0.048, 0, 1, H); r(x + 0.048, y0 + h, d + 0.012, x + 20 + 0.048, 0, 1, H); r(x + 0.048, y1 + 0.002, d - 0.4, x + 20 + 0.048, 0.42, 1, B); r(x - 0.048, y1 + 0.002, d - 0.4, x + 20 - 0.048, 0.42, 1, B);
        E.face(m.rx * 0.82 + m.nx * 0.18, 0.55, m.rz * 0.82 + m.nz * 0.18, matT); r(x + 0.048, y0 + h, d + 0.012, x + 20 + 0.048, 0, 1, H); r(x + 0.088, y0 - 0.012, d + 0.012, x + 20 + 0.088, 0, 1, 0); r(x + 0.088, y1 - 0.012, d - 0.4, x + 20 + 0.088, 0.42, 1, 0); r(x + 0.048, y1 + 0.002, d - 0.4, x + 20 + 0.048, 0.42, 1, B);
      }
    }
    return function (p, plume, niveau, sortie) {
      var i; P = p; E = plume; E.rang = P.rang || 0; pres = niveau; X = sortie || Sortie(); T = P.toit; C = P.couleurs; ng = 0; X.nv = 0; X.debut = E.k / 4; mur0 = MURS[P.mur];
      cosT = 1 / sqrt(1 + T.pente * T.pente); sinT = T.pente * cosT; bec = T.matiere === 'tuiles' ? 0.07 : 0.03; matT = T.matiere === 'tuiles' ? M_TUILES : T.matiere === 'tole' ? M_BAC : M_ENDUIT; styleV = P.volets === 'barres' ? 1 : 0; vitre = P.genre === 'villa' ? 1 : 0;
      if (niveau === 2) for (i = 0; i < 4; i++) { q0 = E.k / 4; sur(i); if (T.matiere === 'tuiles' && T.forme !== 'plat' && !m.mitoyen && (T.forme === 'quatre' || (T.forme === 'deux' ? !(i & 1) : i !== T.haut && !(i & 1)))) ourlet(i); ferme(true); }
      else { for (i = 0; i < 4; i++) unMur(i); leToit(); }
      X.faces = E.k / 4 - X.debut; i = X; P = E = X = T = C = m = null; return i;
    };
  })();

  /* ================================================================== 4. les nuanceurs : une seule matière, que le décor habille */
  var SOMMET_T = ['attribute vec4 aN;', 'attribute vec4 aU;', 'attribute vec4 aO;', 'attribute vec4 aC;', 'attribute vec4 aG;', 'attribute vec4 aE;', 'varying vec4 vMn;', 'varying vec4 vMu;', 'varying vec4 vMo;', 'varying vec4 vMc;', 'varying vec4 vMg;', 'varying vec4 vMe;', 'varying vec4 vMl;', 'uniform vec3 uLumDir;', 'uniform float uMaiR;',
    /* part de soleil et ciel le long d’un mur, entre son pied p et son arase, H mètres plus haut ; r : où l’on est entre les deux ; w : part des ombres proches. Le calcul de qJour (quad-decor.js), droit du pied à l’arase : deux morceaux voisins, découpés autrement, disent la même chose */
    'vec2 mMur( const in vec3 p, const in float H, const in float r, const in float w ) {',
    '  vec2 g = clamp( p.xz, 0.0, uCarre.z ); vec3 q = vec3( p.x + uCarre.x, p.y + 2.0, p.z + uCarre.y ); vec4 b = textureLod( uBal, g * uRelU.w + uBalD.xy, 0.0 ), t = textureLod( uTeinte, g * uRelU.w, 0.0 );',
    '  float y = p.y - qNoeud( ivec2( g + 0.5 ) ), c = t.a * 31.875; vec2 h = vec2( y, y + H ), a = b.ab * 64.0 - 8.0, s = mix( smoothstep( a.x - 1.2, a.x + 1.6, h ), smoothstep( a.y - 1.2, a.y + 1.6, h ), w ), o = mix( vec2( 1.0 ), 0.42 + 0.58 * clamp( h / max( c, 0.1 ), 0.0, 1.0 ), smoothstep( 1.5, 5.0, c ) );',
    '  return vec2( mOmbreNuages( q ) * mOmbreRelief( q ) * mix( s.x, s.y, r ), t.b * mix( o.x, o.y, r ) );',
    '}'].join('\n');
  /* le bord des tuiles en relief se couche sous le pan, normales comprises, à mesure que ses files se resserrent dans l’image : de loin, ou vues d’enfilade, elles feraient une dentelle qui grouille. e : la largeur d’une file, en part de la hauteur de l’image */
  var SOMMET_B = ['#include <begin_vertex>', '  vMn = vec4( aN.xyz, aN.w * 127.0 ); vMu = aU * 0.004; vMo = aO * 0.002; vMc = vec4( aC.rgb * aC.rgb, aC.a ); vMg = aG; vMe = aE;',
    '  if ( abs( vMn.w - 8.5 ) < 0.6 && abs( aE.y - ( vMn.w < 8.5 ? 2.0 : 6.0 ) ) < 0.5 ) {',
    '    vec3 ve = position - uOeil; float di = length( ve ), an = aG.y * 0.02454369; ve /= di; vec2 wn = vec2( cos( an ), sin( an ) ); vec3 pn = vec3( wn.x * 0.305, 0.952, wn.y * 0.305 ), ps = vec3( wn.x * 0.952, - 0.305, wn.y * 0.952 ); vec2 q = vec2( dot( ve, ps ), dot( ve.xz, wn ) );',
    '    float e = 0.105 * projectionMatrix[ 1 ][ 1 ] / di * max( abs( dot( ve, pn ) ) / sqrt( max( 1.0 - q.x * q.x, 1e-3 ) ), abs( q.y ) / sqrt( max( 1.0 - ve.y * ve.y, 1e-3 ) ) ), k = smoothstep( 0.0030, 0.0080, e ) * ( 1.0 - smoothstep( 0.75, 1.0, di / uMaiR ) );',
    '    transformed.y -= vMu.w * ( 1.0 - k ); vMn.xyz = mix( pn, aN.xyz, k );',
    '  }'].join('\n');
  /*
   * Après la lumière commune : le soleil se lit un peu plus loin vers lui (la maison est elle-même inscrite dans la carte des ombres lointaines), et le ciel devant le mur. vMl : la direction du soleil dans le repère du mur
   * (le long, vers le haut, vers le dehors), puis la part de soleil du sol d’en face.
   */
  var SOMMET_F = [
    '{ vec3 pm = vBrumeRel + uOeil; float an = aG.y * 0.02454369, lh = max( length( uLumDir.xz ), 0.05 ); vec2 wn = vec2( cos( an ), sin( an ) );',
    '  vMl.xyz = vec3( dot( uLumDir.xz, vec2( wn.y, - wn.x ) ), uLumDir.y, dot( uLumDir.xz, wn ) );',
    '  float ma = vMn.w, hb = 0.0, ht = 0.0; bool mu = ma < 4.5 ? aU.z < 24750.0 : ma < 7.5 || ( ma > 9.5 && ma < 10.5 && aE.y < 8.5 ) || ( ma > 11.5 && ma < 13.5 ); if ( mu ) { hb = ma < 4.5 ? vMu.z : aE.z * 0.1; ht = ma < 4.5 ? vMu.w : vMu.z; }',
    '  vec3 so = pm + uLumDir * min( 6.0 / lh, 14.0 ), dp = pm; so.xz += ( mu ? wn : aN.xz ) * 1.5; dp.xz += wn * 6.0; so.y -= hb; dp.y -= hb; float H = hb + ht, r = hb / max( H, 0.1 ); vec2 dv = mMur( dp, H, r, vJour.z );',
    '  vJour.x = mMur( so, H, r, vJour.z ).x; vJour.y = mu ? dv.y : max( vJour.y, dv.y ); vMl.w = dv.x;',
    /* les maisons projettent leurs faces éclairées, sans épaisseur perdue au pied des murs : on lit donc leur ombre dix centimètres devant le mur, même au fond d’une fenêtre */
    '#ifdef Q_FIXE',
    '  vec3 dh = ( mu && ma > 4.5 ) || ma > 14.5 ? vec3( wn.x, 0.0, wn.y ) * ( 0.10 + vMu.w ) : aN.xyz * 0.10; vFixe = ( uFixeM * vec4( vBrumeRel + dh, 1.0 ) ).xyz;',
    '#endif',
    /* de loin, les ouvertures peintes passent devant leur mur, quelle que soit la distance */
    '  if ( vMn.w > 12.5 && vMn.w < 13.5 ) { vec4 pc = projectionMatrix * vec4( mvPosition.xyz * ( aE.y > 127.5 ? 0.9982 : 0.9965 ), 1.0 ); gl_Position.z = pc.z / pc.w * gl_Position.w; } }'
  ].join('\n');
  var POINT_T = [
    'varying vec4 vMn;', 'varying vec4 vMu;', 'varying vec4 vMo;', 'varying vec4 vMc;', 'varying vec4 vMg;', 'varying vec4 vMe;', 'varying vec4 vMl;', 'uniform vec3 uLumDir;', 'uniform vec3 uLumCoul;', 'uniform vec3 uCielE;', 'uniform vec4 uNuitM;', 'uniform vec4 uMaiC;', 'GMATIERE', 'uniform sampler2D uBruit;',
    '#ifdef M_FIN', 'uniform mediump sampler2DArray uMaiA;', '#ifndef M_ECO', 'uniform mediump sampler2DArray uMaiB;', '#endif', 'uniform vec4 uMaiT[ 5 ];', 'uniform vec4 uMaiM[ 5 ];', '#endif',
    'float mOmb; float mCie; vec3 mLum;', 'uniform highp sampler2D uMaiV;',
    /*
     * L’ombre des voisines : le rayon qui part vers le soleil traverse-t-il l’une des trois boîtes que la table donne à cette maison (voir Voisines) ? Le toit moins le rayon : c’est aux deux bords de la traversée, sous le faîte ou sous
     * l’arêtier qu’il en reste le plus. p : le point, depuis le coin de la carte ; px : la largeur d’un point de l’image, à quoi s’ajoute la pénombre
     */
    'float mVoisines( const in vec3 p, const in vec3 s, const in int rang, const in float px ) {',
    '  float r = 1.0;',
    '  for ( int i = 0; i < 9; i += 3 ) {',
    '    vec4 b = texelFetch( uMaiV, ivec2( i + 1, rang ), 0 ); if ( b.x <= 0.0 ) break; vec4 a = texelFetch( uMaiV, ivec2( i, rang ), 0 ), h = texelFetch( uMaiV, ivec2( i + 2, rang ), 0 );',
    '    vec2 d = p.xz - a.xy, q = vec2( d.x * a.z - d.y * a.w, d.x * a.w + d.y * a.z ), k = vec2( s.x * a.z - s.z * a.w, s.x * a.w + s.z * a.z ); k += vec2( abs( k.x ) < 1e-4 ? 2e-4 : 0.0, abs( k.y ) < 1e-4 ? 2e-4 : 0.0 );',
    '    vec2 m = - q / k, e = b.xy / abs( k ); float t0 = max( max( m.x - e.x, m.y - e.y ), 0.0 ), t1 = min( m.x + e.x, m.y + e.y ); if ( t1 <= t0 ) continue;',
    '    float f = e.y + h.w / abs( k.y ), n = max( max( m.x - e.x, m.y - f ), 0.0 ), x = min( m.x + e.x, m.y + f ); vec4 t = vec4( n, x, clamp( m.y, n, x ), clamp( m.x, n, x ) ), v = q.y + k.y * t, u = abs( q.x + k.x * t ), g = min( b.z + min( h.x * v, h.y * v ), b.w - h.z * u ) - p.y - s.y * t;',
    '    float w = px + 0.0047 * t0; r *= 1.0 - smoothstep( - w, w, max( max( g.x, g.y ), max( g.z, g.w ) ) ) * smoothstep( 0.0, 3.0 * w, t1 - t0 );',
    '  }',
    '  return r;',
    '}',
    /* la pente d’un bac acier, une nervure tous les vingt-cinq centimètres, en moyenne sur les f mètres d’un point de l’image */
    'float mNervure( const in float x, const in float f ) { float g = max( f / 0.25, 0.02 ); vec2 q = fract( x / 0.25 + vec2( 0.5, - 0.5 ) * g ), h = smoothstep( vec2( 0.32 ), vec2( 0.48 ), q ) - smoothstep( vec2( 0.02 ), vec2( 0.18 ), q ); return 0.085 * ( h.x - h.y ) / g; }',
    /* part d’un point de l’image, large de f, que couvre l’intervalle a..b ; puis un créneau de période 1, plein sur w */
    'float mBande( const in float x, const in float a, const in float b, const in float f ) { return clamp( ( x - a ) / f + 0.5, 0.0, 1.0 ) - clamp( ( x - b ) / f + 0.5, 0.0, 1.0 ); }',
    'float mCre( const in float x, const in float w, const in float f ) { float g = max( f, 1e-3 ); vec2 q = vec2( x + g * 0.5, x - g * 0.5 ), i = floor( q ), r = i * w + min( q - i, vec2( w ) ); return ( r.x - r.y ) / g; }',
    'float mHas( const in vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }',
    /* l’ombre d’un pavé posé contre le mur : le rayon vers le soleil le traverse-t-il, entre s.x et s.y mètres du mur ? p : depuis son milieu ; b : ses demi-côtés ; k : ce dont le rayon se décale par mètre */
    'float mBoite( const in vec2 p, const in vec2 b, const in vec2 s, const in vec2 k, const in float w ) {',
    '  vec2 q = vec2( abs( k.x ) < 0.02 ? 0.02 : k.x, max( k.y, 0.02 ) ), a = ( - b - p ) / q, c = ( b - p ) / q, n = min( a, c ), f = max( a, c );',
    '  return clamp( ( min( min( f.x, f.y ), s.y ) - max( max( n.x, n.y ), s.x ) ) * max( abs( q.x ), q.y ) / w + 0.5, 0.0, 1.0 );',
    '}',
    /* une matière des images : a, la couleur se multiplie par elle ; p, la pente ; c, le creux. u en mètres, vers la droite et vers le haut */
    '#ifdef M_FIN',
    'void mLire( const in int c, const in vec2 u, const in vec2 x, const in vec2 y, inout vec3 a, inout vec2 p, inout float k ) {',
    '  vec2 t = uMaiT[ c ].xy; vec3 q = vec3( u * t, float( c ) ); vec4 A = textureGrad( uMaiA, q, x * t, y * t ); a = A.rgb * uMaiM[ c ].rgb;',
    /* en économie, sans relief : la hauteur, rangée avec la couleur, suffit à creuser les joints des pierres et les rangs de tuiles, tant qu’un point de l’image les sépare ; sur un enduit, elle ferait des taches */
    '#ifdef M_ECO',
    '  float e = ( c == 2 ? 0.70 : c == 3 ? 0.55 : c == 4 ? 0.30 : 0.06 ) * ( 1.0 - smoothstep( 0.02, 0.09, max( length( x ), length( y ) ) ) ); p = vec2( 0.0 ); k = 1.0 - e * ( 1.0 - smoothstep( 0.10, 0.70, A.a ) ); a *= 1.0 + e * ( 0.57 * A.a - 0.37 );',
    '#else',
    '  vec4 Z = textureGrad( uMaiB, q, x * t, y * t ); p = Z.xy * 2.0 - 1.0; k = Z.w;',
    '#endif',
    '}',
    '#endif',
    /* ce qu’une vitre renvoie : le ciel, la crête des arbres (plus haute là où le ciel est plus caché), le pays au soleil ; e : la lumière du ciel au sol, celle de qCiel (quad-decor.js), aux six dixièmes */
    'vec3 mReflet( const in vec3 R, const in vec2 g ) {',
    /* le sol tout proche est à l’ombre de la maison ou au soleil (vMl.w) ; au loin, au soleil ; de l’herbe sèche, et des buissons qui se dressent (b, lu dans la direction du regard) : sans ce désordre, une vitre vue d’en haut serait un carton brun */
    '  vec2 h = R.xz / max( length( R.xz ), 1e-3 ), q = R.xz / max( - R.y, 0.24 ) * 0.17 + g; float c = 0.02 + ( 0.17 + 0.9 * clamp( 1.0 - vJour.y, 0.0, 0.7 ) ) * textureLod( uBruit, h * 0.23 + g, 1.0 ).x + 0.05 * textureLod( uBruit, h * 0.9 + g, 1.0 ).z, t = textureLod( uBruit, q, 4.5 ).x, w = textureLod( uBruit, q * 3.1, 5.0 ).y, b = smoothstep( 0.50, 0.64, textureLod( uBruit, h * ( 0.42 + 0.42 * R.y ) + g.yx, 3.5 ).z + 0.13 * smoothstep( - 0.55, - 0.05, R.y ) ); vec3 s = uLumCoul * max( uLumDir.y, 0.1 ), e = mix( vec3( dot( uCielE, vec3( 0.2126, 0.7152, 0.0722 ) ) ), uCielE, 0.4 ) * vec3( 0.76, 0.72, 0.68 );',
    '  vec3 so = mix( mix( vec3( 0.046, 0.045, 0.029 ), vec3( 0.100, 0.090, 0.068 ), mix( 0.6, smoothstep( 0.30, 0.62, t * 0.75 + w * 0.25 ), smoothstep( 0.08, 0.45, - R.y ) ) ) * ( 0.75 + 0.50 * w ), vec3( 0.021, 0.028, 0.014 ) * ( 0.6 + 0.8 * w ), 0.85 * b ) * ( e + s * max( vMl.w, smoothstep( - 0.40, - 0.10, R.y ) ) );',
    '  return mix( mix( so, ( s + e ) * vec3( 0.021, 0.025, 0.017 ), smoothstep( - 0.14, - 0.02, R.y ) ), mCielDe( normalize( vec3( R.x, max( R.y, 0.02 ), R.z ) ) ), smoothstep( c - 0.02, c + 0.03, R.y ) );',
    '}',
    /* cette fenêtre-ci est-elle allumée, et de quelle couleur ? */
    'float mAllume( const in float e, const in float m, const in float p ) { return step( 1.0 - uNuitM.y * p, fract( e * 5.13 + m * 1.7 ) ); }',
    'vec3 mLampe( const in float h ) { return mix( vec3( 1.06, 0.62, 0.30 ), vec3( 1.10, 0.48, 0.18 ), h ); }',
    /* ---- la fenêtre : cadre de bois, petits bois, et derrière la vitre un rideau, puis l’ombre de la pièce ; la même de près et de loin. g : ses graines ---- */
    'void mFenetre( const in vec2 o, const in vec2 d, const in vec2 fo, const in int st, const in vec2 g, const in vec2 gr, const in vec4 bg, const in vec3 V, const in vec3 np, const in vec3 T, const in vec3 B, inout vec3 alb, inout float cre ) {',
    '  float jo = st == 4 ? 1.0 : 0.0, vx = st == 0 || st == 2 ? 1.0 : 0.0, ax = abs( o.x ), deux = ( 1.0 - jo ) * step( 0.30, d.x ), bo = jo > 0.5 ? 0.03 : 0.075, bas = st == 2 ? 0.55 : st == 3 ? 0.12 : bo + 0.015, n = max( 2.0, floor( ( 2.0 * d.y - bas ) / 0.40 + 0.5 ) ), hv = 2.0 * d.y - bas - bo, yv = ( o.y + d.y - bas ) / hv;',
    '  float v = mBande( ax, deux * 0.042, d.x - bo, fo.x ) * mBande( o.y, - d.y + bas, d.y - bo, fo.y ); if ( vx > 0.5 ) v *= 1.0 - mCre( yv * n + 0.5 * n * 0.030 / hv, n * 0.030 / hv, fo.y * n / hv ); if ( jo > 0.5 ) v *= 1.0 - mCre( o.x / 0.5 + 0.03, 0.06, fo.x / 0.5 );',
    /* le cadre : ses arêtes prennent la lumière, la vitre est au fond */
    '  vec2 q = vec2( ax - mix( d.x - bo, deux * 0.042, step( ax, 0.5 * d.x ) ), o.y ); alb *= ( 0.86 + 0.24 * bg.x ) * ( 1.0 - 0.35 * mBande( abs( ax - ( d.x - 0.040 ) ), -1.0, 0.0025, fo.x ) ) * ( 1.0 - 0.5 * deux * mBande( ax, -1.0, 0.002, fo.x ) ); alb *= mix( 0.80, 1.0, smoothstep( 0.0, 0.05, d.x - ax ) );',
    '  if ( st == 2 ) { vec2 w = vec2( abs( ax - 0.5 * d.x ) - 0.5 * d.x + 0.13, abs( o.y + d.y - 0.29 ) - 0.17 ); float e = max( w.x, w.y ); alb *= 1.0 - 0.40 * mBande( abs( e ), -1.0, 0.006, max( fo.x, fo.y ) ); }',
    '  if ( v > 0.002 ) {',
    '    vec3 ve = vec3( dot( V, T ), V.y, dot( V, np ) ); vec2 pa = ve.xy / max( - ve.z, 0.22 ), r1 = o + pa * 0.11; float h1 = fract( g.x * 7.31 + g.y ), h2 = fract( g.x * 13.7 + g.y * 3.0 ), net = 1.0 - smoothstep( 0.012, 0.05, fo.x );',
    '    float ou = d.x * ( 0.30 + 0.55 * h2 ) + 0.02 * sin( r1.y * 4.0 + h1 * 40.0 ) * net, ri = step( 0.34, h1 ) * ( 1.0 - jo ), cu = ri * clamp( ( abs( r1.x ) - ou ) / max( fo.x, 0.012 ) + 0.5, 0.0, 1.0 ); if ( h1 > 0.80 ) cu = clamp( ( - 0.05 * d.y - r1.y ) / max( fo.y, 0.01 ) + 0.5, 0.0, 1.0 ) * ( 1.0 - jo );',
    '    float pl = 0.78 + 0.22 * sin( r1.x * 64.0 + 2.2 * sin( r1.x * 15.0 + h2 * 9.0 ) ) * net; vec3 ded = mix( vec3( 0.017, 0.015, 0.012 ) * ( 0.6 + 0.8 * ( 1.0 - smoothstep( - 0.6, 0.4, r1.y / d.y ) ) ), mix( vec3( 0.42, 0.40, 0.355 ), vec3( 0.36, 0.325, 0.265 ), step( 0.6, h2 ) ) * pl, cu );',
    /* chaque carreau penche un peu, et tire son reflet de côté */
    '    vec2 ca = vec2( sign( o.x ) * deux, floor( yv * n ) * vx ); vec3 ng = normalize( np + T * ( ( mHas( ca + g.x ) - 0.5 ) * 0.030 + ( bg.x - 0.5 ) * 0.012 * net ) + B * ( ( mHas( ca.yx + g.y ) - 0.5 ) * 0.022 + ( bg.y - 0.5 ) * 0.010 * net ) ), R = reflect( V, ng ); float F = 1.0 - max( - dot( V, ng ), 0.0 ); F = 0.06 + 0.94 * F * F * F * F * F; F = 2.0 * F / ( 1.0 + F ); vec3 re = mReflet( R, gr );',
    '    float om = 1.0 - 0.55 * smoothstep( 0.0, 1.0, 1.0 - clamp( ( min( d.x - ax, d.y - o.y ) ) / 0.14, 0.0, 1.0 ) ); mLum += re * F * v * mix( 0.55, 1.0, vMc.a ) * om; mLum += uLumCoul * F * v * mOmb * vJour.x * 9.0 * smoothstep( 0.9988, 0.9997, dot( R, uLumDir ) );',
    '    if ( uNuitM.x > 0.01 ) { float al = mAllume( g.x, g.y, st == 4 ? 0.3 : 1.0 ); vec2 lp = r1 / d - vec2( 1.3 * h1 - 0.65, 0.40 ); float lu = 1.0 / ( 1.0 + 2.2 * dot( lp, lp ) ); mLum += mLampe( h2 ) * al * v * uNuitM.x * uNuitM.z * mix( 0.12 + 1.10 * lu * ( 0.55 + 0.45 * smoothstep( - 0.7, - 0.1, r1.y / d.y ) ), pl * ( 0.38 + 0.72 * lu ), cu ); }',
    '    alb = mix( alb, ded, v ); cre = mix( cre, 0.75, v );',
    '  }',
    '}',
    '#ifdef Q_COUCHES',
    'void mSol( const in float c, const in vec2 u, const in vec2 x, const in vec2 y, const in float b, const in float l, inout vec3 a, inout vec2 p, inout float k ) {',
    '  QMatiere m; m.c = vec3( 1.0 ); m.h = 0.5; m.s = vec2( 0.0 ); m.r = 0.9; m.a = 1.0; qMatiere( int( c + 0.5 ), u, x, y, b, l, m ); a = m.c; p = m.s; k = m.a;',
    '}',
    '#endif'
  ].join('\n');
  var POINT_C = [
    'int ma = int( vMn.w + 0.5 ), et = int( vMg.z + 0.5 ), st = int( vMe.y + 0.5 ); float gm = floor( vMg.x + 0.5 ) / 255.0, ge = floor( vMe.x + 0.5 ) / 255.0, dist = length( vBrumeRel ), ret = 0.0, sous = vMu.z, hs = 9.0, D = vMg.w * 0.00498;',
    'vec4 g0 = dFdx( vMu ), g1 = dFdy( vMu ); vec2 o = vMo.xy, d = vMo.zw, o0 = dFdx( o ), o1 = dFdy( o ), u = vMu.xy, ux = g0.xy, uy = g1.xy, fo = max( sqrt( o0 * o0 + o1 * o1 ) * 1.25, 1e-4 );',
    'vec3 np = normalize( vMn.xyz ), T = abs( np.y ) > 0.98 ? vec3( 1.0, 0.0, 0.0 ) : normalize( vec3( np.z, 0.0, - np.x ) ), B = cross( np, T ), V = vBrumeRel / dist, l = vMl.xyz; vec2 k = l.xy / max( l.z, 0.04 );',
    'if ( ma < 5 ) { hs = vMu.z; sous = vMu.w; } else if ( ma < 8 || ma == 10 || ma == 12 || ma == 13 ) ret = vMu.w;',
    /* les retours d’un mur percé : le retrait y prend la place du long, ou de la hauteur */
    'if ( ma == 12 || ( ma == 10 && st < 9 ) ) { if ( abs( np.y ) > 0.7 ) { u.y = ret; ux.y = g0.w; uy.y = g1.w; } else { u.x = ret; ux.x = g0.w; uy.x = g1.w; } }',
    'vec2 f = max( sqrt( ux * ux + uy * uy ) * 1.25, 1e-4 ); float fm = max( f.x, f.y );',
    'vec2 gr = vec2( gm * 7.31, gm * 3.17 ); vec4 br = texture2D( uBruit, u * 0.093 + gr ), bg = texture2D( uBruit, u * 0.41 + gr.yx ), bf = texture2D( uBruit, vec2( u.x * 0.55, u.y * 0.021 ) + gr );',
    'vec3 alb = vMc.rgb, a = vec3( 1.0 ); vec2 pe = vec2( 0.0 ), p = vec2( 0.0 ); float cre = 1.0, c = 1.0, loin = smoothstep( 5.0, 30.0, dist ) + smoothstep( 45.0, 140.0, dist ) - ( 1.0 - smoothstep( 1.4, 4.5, dist ) ); mLum = vec3( 0.0 ); mCie = vMc.a; mOmb = 1.0;',
    /* le grain de l’enduit et de la pierre, au millimètre ; et ce qui est pris dans un mur à contre-jour n’a pas de soleil */
    '#ifdef M_ECO', 'vec4 bz = vec4( 0.5 );', '#else', 'vec4 bz = texture2D( uBruit, mat2( 0.8, 0.6, - 0.6, 0.8 ) * u * 2.9 + gr );', '#endif',      // de biais : droit, son quadrillage se lisait comme une toile
    'float gz = 1.0 - smoothstep( 0.002, 0.011, fm ); if ( ma < 8 || ma == 12 || ma == 13 || ma == 15 || ( ma == 10 && st < 9 ) ) mOmb = smoothstep( 0.0, 0.05, l.z );',

    /* ---- l’ombre de l’avant-toit, puis celle du tableau : calculées, donc nettes et stables ---- */
    'float ea = sous - 0.04 - ( D + ret ) * k.y, ef = fwidth( ea ) + 0.008 + 0.012 * D;',
    'if ( D > 0.02 && ( ma < 8 || ma == 10 || ma == 12 || ma == 13 ) ) { if ( l.z > 0.0 ) mOmb *= clamp( ea / ef + 0.5, 0.0, 1.0 ); float q = max( sous, 0.0 ); mCie *= mix( 0.42, 1.0, q / sqrt( q * q + D * D + 1e-4 ) ); }',
    'if ( ret > 0.004 && d.x > 0.0 && ma != 10 && l.z > 0.0 ) { vec2 x = o + ret * k, w = fo + 0.004 + 0.01 * ret; mOmb *= clamp( ( d.x - abs( x.x ) ) / w.x + 0.5, 0.0, 1.0 ) * clamp( ( d.y - x.y ) / w.y + 0.5, 0.0, 1.0 ); }',
    /* l’auvent d’une porte : son ombre et le ciel qu’il cache, sur le mur, les tableaux et la porte */
    'if ( et > 127 && d.x > 0.0 && ( ma < 8 || ma == 10 || ma == 12 || ma == 13 ) ) { float q = d.y + 0.43 - o.y; if ( l.z > 0.0 ) mOmb *= 1.0 - mBoite( o + ret * k - vec2( 0.0, d.y + 0.36 ), vec2( d.x + 0.42, 0.08 ), vec2( 0.0, 0.78 ), k, max( fo.x, fo.y ) + 0.012 ); if ( q > 0.0 ) mCie *= 1.0 - 0.55 * exp( - q / 0.8 ) * ( 1.0 - smoothstep( d.x + 0.30, d.x + 0.80, abs( o.x ) ) ); }',

    /* ---- les murs ---- */
    'if ( ma < 5 ) {',
    '  float ec = 1.0;',
    '  if ( ma < 4 ) {',
    '#ifdef M_FIN',
    '    mLire( ma == 3 ? 4 : ma, u + gr * 3.0, ux, uy, a, p, c ); pe = p; if ( ma == 1 ) { a = mix( vec3( 1.0 ), mix( vec3( dot( a, vec3( 0.30, 0.59, 0.11 ) ) ), a, 0.45 ), 0.72 ); pe *= 0.82; } else if ( ma == 3 ) a = mix( vec3( 1.0 ), vec3( dot( a, vec3( 0.333 ) ) ), 0.65 );',
    /* des moellons : plus de contraste d’une pierre à l’autre, et leur dessus voit plus de ciel que leur dessous */
    '    else if ( ma == 2 ) { a = pow( max( a, vec3( 0.02 ) ), vec3( 1.5 ) ) * ( 1.0 + 0.34 * gz * ( bz.y - 0.5 ) ); c *= mix( c, 1.0, 0.35 ); mCie *= clamp( 1.0 + 0.8 * p.y, 0.55, 1.4 ); }',
    '#elif defined( Q_COUCHES )',
    '    if ( ma == 2 ) { mSol( uMaiC.x, u, ux, uy, br.x, loin, a, p, c ); pe = p * 0.95; c = 0.25 + 0.75 * c; }',
    '    else if ( ma == 3 ) { mSol( uMaiC.y, u, ux, uy, br.x, loin, a, p, c ); pe = p * 0.8; float j = mCre( u.x / 0.14, 0.05, f.x / 0.14 ); a *= ( 0.85 + 0.3 * mHas( vec2( floor( u.x / 0.14 ), gm ) ) ) * ( 1.0 - 0.6 * j ); }',
    '    else { mSol( uMaiC.z, u * 1.7, ux * 1.7, uy * 1.7, br.x, loin, a, p, c ); a = mix( vec3( 1.0 ), a, 0.30 ); pe = p * 0.30; c = mix( 1.0, c, 0.4 ); if ( ma == 1 ) { float vi = smoothstep( 0.60, 0.72, br.w * 0.55 + br.x * 0.35 + bg.x * 0.12 ); if ( vi > 0.01 ) { vec3 a2; vec2 p2; float c2; mSol( uMaiC.x, u, ux, uy, br.x, loin, a2, p2, c2 ); a = mix( a, a2 * vec3( 0.80, 0.78, 0.74 ), vi ); pe = mix( pe, p2 * 0.95, vi ); c = mix( c, 0.3 + 0.7 * c2, vi ); } } }',
    '#endif',
    '    alb *= a; cre = c;',
    '  } else {',
    /* tôle ondulée : une onde de 76 millimètres, la rouille qui descend des recouvrements ; bardage : des nervures, et un ton par plaque d’un mètre */
    '    bool bac = ( st & 1 ) != 0; float x = u.x / 0.076, on = bac ? 0.0 : 1.0 - smoothstep( 0.15, 0.6, f.x / 0.076 ); pe.x = bac ? mNervure( u.x, f.x ) : - 0.75 * sin( 6.2832 * x ) * on; cre = 1.0 - 0.35 * on * ( 0.5 - 0.5 * cos( 6.2832 * x ) ); float ro = smoothstep( 0.55, 0.85, bf.z * 0.6 + bf.x * 0.35 + 0.25 * bg.x ) * ( 0.35 + 0.65 * ( 1.0 - smoothstep( 0.0, 1.2, abs( fract( u.y / 1.9 + gm ) - 0.5 ) * 3.8 ) ) );',
    '    alb = mix( alb, vec3( 0.215, 0.105, 0.055 ), ( bac ? 0.10 : 0.55 ) * ro ); if ( bac ) { cre = 1.0 - 0.45 * min( abs( pe.x ), 1.0 ); mCie *= 1.0 + 0.25 * pe.x; } alb *= bac ? ( 0.97 + 0.06 * br.y ) * ( 0.95 + 0.10 * mHas( vec2( floor( u.x ), gm ) ) ) : 0.88 + 0.24 * br.y;',
    '  }',
    /* le temps : larges nuances (une tôle n’en a guère), plus clair sous l’abri du toit, coulures là où aucune gouttière ne retient l’eau, éclaboussures au pied */
    '  float cou = smoothstep( 0.55, 0.88, bf.z * 0.62 + bf.x * 0.48 ) * smoothstep( 0.40, 0.62, br.x * 0.6 + br.w * 0.4 ), tr = ( st & 2 ) != 0 ? 0.0 : ma == 2 ? 0.6 : 1.0;',
    '  if ( ma < 3 ) { alb *= 1.0 + gz * 0.26 * ( bz.z - 0.5 ) + gz * 0.10 * ( bz.x - 0.5 ); pe += gz * ( ma == 0 ? 0.11 : 0.20 ) * ( bz.xy - 0.5 ); }',
    '  alb *= mix( vec3( 0.86, 0.87, 0.89 ), vec3( 1.12, 1.10, 1.06 ), mix( 0.5, br.w * 0.65 + br.y * 0.35, ma == 4 ? 0.22 : 1.0 ) ); if ( sous < 8.0 ) { alb *= mix( 1.05, 1.0, smoothstep( 0.2, 1.0, sous ) ); alb *= 1.0 - tr * 0.22 * cou * exp( - max( sous - 0.25, 0.0 ) / ( 0.3 + 1.6 * bf.y ) ); }',
    '  if ( hs < 3.0 ) {',
    '    float sb = vMe.z * 0.00498; if ( sb > 0.02 && ma < 2 ) { float q = clamp( ( sb - hs + 0.05 * ( bg.x - 0.5 ) ) / f.y + 0.5, 0.0, 1.0 ); alb = mix( alb, mix( alb, vec3( dot( alb, vec3( 0.34 ) ) ), 0.6 ) * vec3( 0.70, 0.68, 0.65 ), 0.85 * q ); }',
    '    float e = hs + 0.55 * ( br.y - 0.5 ) + 0.25 * ( bg.x - 0.5 ), sa = 1.0 - smoothstep( 0.02, 0.62, e ), mo = ( 1.0 - smoothstep( 0.1, 1.5, e ) ) * smoothstep( 0.45, 0.8, br.x * 0.6 + bf.y * 0.5 );',
    '    if ( ma == 4 ) { sa *= 0.5; mo *= 0.3; } alb = mix( alb, alb * vec3( 0.62, 0.57, 0.47 ), 0.85 * sa ); alb = mix( alb, alb * vec3( 0.70, 0.71, 0.62 ), 0.55 * mo ); mCie *= 1.0 - 0.38 * exp( - max( hs, 0.0 ) / 0.28 );',
    '  }',
    '  if ( d.x > 0.0 ) {',
    '    float x = abs( o.x ) - d.x, y = o.y - d.y, b = - d.y - o.y, m = 0.0;',
    /* coulures sous l’appui, plus fortes à ses deux bouts, éteintes à quatre-vingts centimètres ; certains appuis n’en ont presque pas */
    '    if ( ( et & 32 ) != 0 && b > 0.0 ) { float w = clamp( ( 0.09 - x ) / 0.05, 0.0, 1.0 ) * ( 1.0 - 0.7 * smoothstep( 30.0, 75.0, dist ) ) * ( 0.20 + 0.85 * fract( ge * 9.7 + gm ) ), q = exp( - max( b - 0.06, 0.0 ) / ( 0.28 + 0.9 * bf.y ) ) * ( 1.0 - smoothstep( 0.30, 0.82, b + 0.30 * ( bf.x - 0.5 ) ) ); alb *= 1.0 - w * q * ( 0.10 + 0.30 * smoothstep( 0.35, 0.8, bf.z ) + 0.16 * ( 1.0 - smoothstep( 0.0, 0.10, abs( x - 0.03 ) ) ) ); }',
    /* l’encadrement : bandeau clair, pierres de taille en harpe (jamais deux de la même longueur, et le mortier mange leur bord), ou linteau de bois */
    '    if ( ( et & 4 ) != 0 ) { m = mBande( max( x, y ), -9.0, 0.13, max( fo.x, fo.y ) ) * step( b, 0.0 ); alb = mix( alb, vec3( 0.66, 0.62, 0.53 ) * ( 0.88 + 0.2 * br.y ) * ( 0.95 + 0.1 * bg.x ), 0.82 * m ); pe *= 1.0 - 0.5 * m; }',
    '    else if ( ( et & 8 ) != 0 ) {',
    /* dans un mur de moellons, la pierre taillée se voit à ce qu’elle est lisse, et un peu plus claire */
    '      float nu = ma == 2 ? 0.30 : 1.0, as = floor( ( o.y + d.y ) / 0.29 ), la = 0.13 + 0.12 * mod( as, 2.0 ) + 0.07 * mHas( vec2( as, sign( o.x ) + ge + 0.37 ) ) + 0.05 * ( bg.x - 0.5 ) + 0.03 * ( bz.x - 0.5 ), li = step( 0.0, y ); m = mix( mBande( x, -9.0, la, fo.x + 0.014 ) * step( b, 0.0 ), mBande( x, -9.0, 0.20 + 0.05 * ( bg.y - 0.5 ), fo.x + 0.014 ) * mBande( y, -9.0, 0.22 + 0.04 * ( bg.x - 0.5 ), fo.y + 0.014 ), li );',
    '      float j = max( mBande( abs( fract( ( o.y + d.y ) / 0.29 + 0.5 ) - 0.5 ) * 0.29, -1.0, 0.006, fo.y ) * ( 1.0 - li ), li * mBande( abs( y ), -1.0, 0.005, fo.y ) ); float hp = mHas( mix( vec2( as, sign( o.x ) + ge ), vec2( 7.0, ge ), li ) ); vec3 pt = mix( vec3( 0.550, 0.466, 0.348 ), vec3( 0.560, 0.500, 0.405 ), fract( hp * 7.0 ) ) * ( 0.84 + 0.30 * hp ) * ( 0.80 + 0.40 * bg.x ) * ( 1.0 + gz * 0.30 * ( bz.z - 0.5 ) ) * mix( ma == 2 ? 1.12 : 1.0, dot( a, vec3( 0.333 ) ), 0.40 * nu ); vec2 pq = gz * 0.26 * ( bz.xy - 0.5 ) + 0.10 * ( bg.zx - 0.5 ) + 0.40 * nu * p; if ( ma == 2 ) mCie /= mix( 1.0, clamp( 1.0 + 0.8 * p.y, 0.55, 1.4 ), 0.75 * m );',
    '      alb = mix( alb, mix( pt, alb, 0.22 * nu ) * ( 1.0 - 0.30 * j ), 0.92 * m ); pe = mix( pe, pq, m ); cre = mix( cre, 1.0 - 0.4 * j, m );',
    '    } else if ( ( et & 16 ) != 0 ) { m = mBande( x, -9.0, 0.19, fo.x ) * mBande( y, 0.0, 0.15, fo.y ); vec3 a2 = vec3( 1.0 ); vec2 p2 = vec2( 0.0 ); float c2 = 1.0;',
    '#ifdef M_FIN',
    '      vec2 w = vec2( y / 1.5 + floor( ge * 16.0 ) * 0.1, u.x ); mLire( 4, w, vec2( o0.y / 1.5, ux.x ), vec2( o1.y / 1.5, uy.x ), a2, p2, c2 ); p2 = p2.yx;',
    '#else',
    '      a2 = vec3( 0.65 + 0.7 * textureGrad( uBruit, vec2( u.x * 0.09, u.y * 1.4 ), vec2( ux.x * 0.09, ux.y * 1.4 ), vec2( uy.x * 0.09, uy.y * 1.4 ) ).z );',
    '#endif',
    '      alb = mix( alb, vec3( 0.150, 0.108, 0.072 ) * a2, m ); pe = mix( pe, p2, m ); cre = mix( cre, c2, m ); }',
    /* l’ombre des volets et de l’appui, sur quelques centimètres */
    '    if ( l.z > 0.0 ) { float w = max( fo.x, fo.y ) + 0.004, s = 0.0; if ( ( et & 1 ) != 0 ) s = mBoite( o + vec2( d.x * 1.5 + 0.015, 0.0 ), vec2( d.x * 0.5, d.y ), vec2( 0.012, 0.052 ), k, w ); if ( ( et & 2 ) != 0 ) s = max( s, mBoite( o - vec2( d.x * 1.5 + 0.015, 0.0 ), vec2( d.x * 0.5, d.y ), vec2( 0.012, 0.052 ), k, w ) );',
    '      if ( ( et & 32 ) != 0 ) s = max( s, mBoite( o + vec2( 0.0, d.y + 0.027 ), vec2( d.x + 0.07, 0.033 ), vec2( 0.0, 0.055 ), k, w ) );',
    '      if ( ( et & 64 ) != 0 ) s = max( s, mBoite( o - vec2( 0.0, d.y + 0.25 ), vec2( 0.062, 0.095 ), vec2( 0.030, 0.140 ), k, w ) ); mOmb *= 1.0 - s; }',
    '    if ( ( et & 32 ) != 0 && b > 0.0 ) mCie *= 1.0 - 0.40 * exp( - max( b - 0.06, 0.0 ) / 0.05 ) * clamp( ( 0.07 - x ) / 0.03, 0.0, 1.0 );',
    '    if ( ( et & 3 ) != 0 && b < 0.0 && y < 0.0 ) { float q = abs( abs( x - d.x * 0.5 - 0.015 ) - d.x * 0.5 ), w = ( et & ( o.x < 0.0 ? 1 : 2 ) ) != 0 ? 1.0 : 0.0; mCie *= 1.0 - 0.45 * w * exp( - q / 0.03 ); }',
    /* la lampe au-dessus de la porte ; sa lumière tombe : son chapeau, ou l’auvent, l’arrête en haut */
    '    if ( ( et & 64 ) != 0 && uNuitM.x > 0.01 ) { vec2 q = vec2( o.x, o.y - d.y - 0.25 ); float r = dot( q, q ); mLum += alb * vec3( 1.0, 0.60, 0.29 ) * uNuitM.x * uNuitM.z * 0.10 / ( 0.03 + r ) * ( 1.0 - smoothstep( 0.4, 2.0, sqrt( r ) ) ) * ( 1.0 - ( et > 127 ? smoothstep( 0.10, 0.18, q.y ) : smoothstep( 0.12, 0.42, q.y ) ) ); }',
    '  }',
    '}',

    'else if ( ma == 5 ) mFenetre( o, d, fo, st, vec2( ge, gm ), gr, bg, V, np, T, B, alb, cre );',

    /* ---- les volets : persiennes à lames, ou planches à barres ---- */
    'else if ( ma == 6 ) {',
    '  float fe = st == 4 || st == 5 ? 1.0 : 0.0, tir = st > 7 ? 1.0 : 0.0, bar = mod( float( st ), 2.0 ); vec2 q = vec2( fe > 0.5 ? abs( o.x ) - d.x * 0.5 : o.x, o.y ), b = vec2( fe > 0.5 ? d.x * 0.5 : d.x, d.y ); float ax = abs( q.x );',
    '  alb *= ( 0.84 + 0.26 * br.y ) * ( 0.90 + 0.20 * bg.x ); alb = mix( alb, vec3( dot( alb, vec3( 0.36 ) ) ) * vec3( 1.10, 1.04, 0.95 ), 0.10 + 0.40 * smoothstep( 0.42, 0.72, br.x * 0.6 + bf.x * 0.4 ) );',
    '  if ( bar < 0.5 ) {',
    '    float ca = 1.0 - mBande( ax, -1.0, b.x - 0.055, fo.x ) * ( mBande( q.y, - b.y + 0.10, - 0.035, fo.y ) + mBande( q.y, 0.035, b.y - 0.07, fo.y ) ), y = q.y / 0.042, w = fo.y / 0.042, la = mCre( y, 0.34, w ), net = 1.0 - smoothstep( 0.12, 0.42, w ), t = fract( y );',
    '    alb *= mix( 1.0 - 0.72 * la, 1.0, ca ); cre = mix( 1.0 - 0.35 * la, 1.0, ca ); pe.y = ( 1.0 - ca ) * mix( 0.42, mix( - 0.35, 0.85, smoothstep( 0.30, 0.42, t ) ), net ); alb *= 1.0 - 0.45 * mBande( abs( ax - b.x + 0.055 ), -1.0, 0.003, fo.x ) * ( 1.0 - ca * 0.3 );',
    '  } else {',
    '    vec2 w = vec2( q.x + b.x, u.y );',
    '#ifdef M_FIN',
    '    mLire( 4, w + vec2( floor( ge * 16.0 ) * 0.1, ge * 1.6 ), vec2( o0.x, ux.y ), vec2( o1.x, uy.y ), a, p, c ); alb *= mix( vec3( 1.0 ), a, 0.75 ); pe = p * 0.9; cre = c;',
    '#else',
    '    float j = mCre( w.x / 0.10, 0.06, fo.x / 0.10 ); alb *= ( 0.86 + 0.28 * mHas( vec2( floor( w.x / 0.10 ), ge ) ) ) * ( 1.0 - 0.62 * j ) * ( 0.88 + 0.24 * textureGrad( uBruit, vec2( u.x * 1.7, u.y * 0.05 ), vec2( ux.x * 1.7, ux.y * 0.05 ), vec2( uy.x * 1.7, uy.y * 0.05 ) ).z ); cre = 1.0 - 0.4 * j;',
    '#endif',
    /* dehors, les pentures ; dedans, contre le mur, les deux barres */
    '    float y = abs( q.y ) - b.y * 0.62; if ( fe + tir > 0.5 ) { float m = mBande( abs( y ), -1.0, 0.018, fo.y ) * mBande( ax + ( fe > 0.5 ? - q.x - ax : 0.0 ), -9.0, b.x * 0.55, fo.x ); alb = mix( alb, vec3( 0.035, 0.033, 0.032 ), 0.85 * m ); pe *= 1.0 - m; }',
    '    else { float m = mBande( abs( y ), -1.0, 0.045, fo.y ), s = mBande( sign( q.y ) * y, -0.085, -0.045, fo.y ); alb *= ( 1.0 - 0.42 * s ) * ( 1.0 + 0.08 * m ); pe *= 1.0 - 0.7 * m; alb *= 1.0 - 0.35 * mBande( abs( abs( y ) - 0.045 ), -1.0, 0.004, fo.y ); }',
    '  }',
    '  if ( fe > 0.5 ) alb *= 1.0 - 0.75 * mBande( abs( o.x ), -1.0, 0.004, fo.x ); alb *= mix( 0.75, 1.0, smoothstep( 0.0, 0.016, min( b.x - ax, b.y - abs( q.y ) ) ) );',
    '}',

    /* ---- les portes ---- */
    'else if ( ma == 7 ) {',
    '  vec2 q = o, b = d; float ax = abs( o.x ), y = o.y + d.y, w = max( fo.x, fo.y ); alb *= 0.88 + 0.22 * br.y; alb = mix( alb, vec3( dot( alb, vec3( 0.36 ) ) ) * vec3( 1.10, 1.04, 0.95 ), 0.08 + 0.34 * smoothstep( 0.42, 0.72, br.x * 0.6 + bf.x * 0.4 ) );',
    '  if ( st == 0 || st == 3 ) {',
    '    float lg = st == 3 ? 1.5 : 1.0;',
    '#ifdef M_FIN',
    '    mLire( 4, vec2( q.x / lg, u.y ) + vec2( floor( ge * 16.0 ) * 0.1, ge * 1.6 ), vec2( o0.x / lg, ux.y ), vec2( o1.x / lg, uy.y ), a, p, c ); alb *= a; pe = p; cre = c;',
    '#else',
    '    float j = mCre( q.x / ( 0.10 * lg ), 0.05, fo.x / ( 0.10 * lg ) ); alb *= ( 0.82 + 0.36 * mHas( vec2( floor( q.x / ( 0.10 * lg ) ), ge ) ) ) * ( 1.0 - 0.62 * j ) * ( 0.84 + 0.32 * textureGrad( uBruit, vec2( u.x * 1.7, u.y * 0.05 ), vec2( ux.x * 1.7, ux.y * 0.05 ), vec2( uy.x * 1.7, uy.y * 0.05 ) ).z ); cre = 1.0 - 0.4 * j;',
    '#endif',
    '    float h = min( abs( y - 0.32 ), abs( y - 2.0 * d.y + 0.32 ) ), m = mBande( h, -1.0, 0.022, fo.y ) * ( st == 3 ? mBande( ax, d.x * 0.30, 9.0, fo.x ) : mBande( q.x, - 9.0, d.x * 0.45, fo.x ) ); alb = mix( alb, vec3( 0.040, 0.037, 0.035 ), 0.88 * m ); pe *= 1.0 - m;',
    '    if ( st == 3 ) { alb *= 1.0 - 0.8 * mBande( ax, -1.0, 0.006, fo.x ); }',
    '    m = mBande( length( q - vec2( d.x - 0.10, 1.02 - d.y ) ), -1.0, 0.028, w ); alb = mix( alb, vec3( 0.05, 0.045, 0.04 ), 0.9 * m );',
    '  } else if ( st == 1 ) {',
    /* à panneaux : trois rangs de deux, moulurés ; le premier souvent vitré */
    '    float n = 3.0, yy = y / ( 2.0 * d.y ) * n, i = floor( yy ); vec2 e = vec2( abs( ax - 0.5 * d.x ), abs( fract( yy ) - 0.5 ) * 2.0 * d.y / n ), r = vec2( 0.5 * d.x - 0.065, d.y / n - 0.065 ), s = e - r; float g = max( s.x, s.y ), pan = clamp( - g / w + 0.5, 0.0, 1.0 ), mo = mBande( g, - 0.030, 0.0, w );',
    '    vec2 dir = s.x > s.y ? vec2( sign( o.x ) * sign( ax - 0.5 * d.x ), 0.0 ) : vec2( 0.0, sign( fract( yy ) - 0.5 ) ); pe = - dir * mo * 0.75; alb *= 1.0 - 0.18 * mo - 0.35 * mBande( abs( g ), -1.0, 0.003, w );',
    '    if ( i > 1.5 && ge > 0.35 ) { float v = clamp( ( - g - 0.03 ) / w + 0.5, 0.0, 1.0 ); vec3 R = reflect( V, np ); float F = 1.0 - max( - dot( V, np ), 0.0 ); F = 0.06 + 0.94 * F * F * F * F * F; alb = mix( alb, vec3( 0.02 ), v ); mLum += mReflet( R, gr ) * F * v * 0.8 * mix( 0.5, 1.0, vMc.a ); mLum += vec3( 1.0, 0.60, 0.30 ) * v * uNuitM.x * uNuitM.z * 0.5 * step( 1.0 - uNuitM.y, fract( ge * 3.1 + gm ) ); }',
    '    float m = mBande( length( o - vec2( d.x - 0.09, 1.02 - d.y ) ), -1.0, 0.025, w ); alb = mix( alb, vec3( 0.28, 0.22, 0.12 ), 0.8 * m );',
    '  } else {',
    /* garage : panneaux couchés, nervurés */
    '    float s = y / 0.50, m = mCre( s + 0.014, 0.028, fo.y / 0.50 ), n = mCre( y / 0.10, 0.10, fo.y / 0.10 ); alb *= ( 1.0 - 0.55 * m ) * ( 1.0 - 0.14 * n ); pe.y = 0.0; cre = 1.0 - 0.3 * m;',
    '  }',
    '  alb *= mix( vec3( 0.60, 0.56, 0.48 ), vec3( 1.0 ), smoothstep( 0.0, 0.30, y + 0.2 * ( bg.x - 0.5 ) ) ); alb *= mix( 0.70, 1.0, smoothstep( 0.0, 0.03, min( d.x - ax, d.y - o.y ) ) );',
    '}',

    /* ---- les tuiles canal : des files de vingt et un centimètres ---- */
    'else if ( ma == 8 ) {',
    '#ifdef M_FIN',
    '  if ( st == 1 ) { float j = mCre( u.x / 0.36, 0.05, f.x / 0.36 ); alb *= ( 0.82 + 0.36 * mHas( vec2( floor( u.x / 0.36 ), gm ) ) ) * ( 1.0 - 0.45 * j ); } else { mLire( 3, u + vec2( 0.21, 0.345 ) * floor( gm * vec2( 40.0, 97.0 ) ), ux, uy, a, p, c ); alb *= a; pe = p; cre = c; }',      // chaque toit prend l’image ailleurs, à une file et un rang près
    '#else',
    '  float x = u.x / 0.21, i = floor( x ), t = x - i, y = u.y / 0.345 + 0.25 * mHas( vec2( i, gm ) ), j = floor( y ), net = 1.0 - smoothstep( 0.25, 0.9, f.x / 0.21 ), ny = 1.0 - smoothstep( 0.25, 0.9, f.y / 0.345 ), e = ( t - 0.5 ) / 0.36, co = 1.0 - smoothstep( 0.94, 1.06, abs( e ) );',
    '  if ( st == 1 ) { co = 1.0; e = 0.0; } pe.x = net * mix( - sign( e ) * 0.5, clamp( e / sqrt( max( 1.0 - e * e, 0.10 ) ), - 1.3, 1.3 ), co ); pe.y = - 0.05; cre = mix( 1.0, mix( 0.30, 1.0, co ), net ) * mix( 1.0, 0.72 + 0.28 * smoothstep( 0.0, 0.10, fract( y ) ), ny );',
    '  alb *= mix( 1.0, 0.76 + 0.48 * mHas( vec2( i + 0.37 * co, j + gm ) ), min( net, ny ) ); alb *= mix( mix( 1.0, 0.62, net * 0.4 ), mix( 1.0, mix( 0.55, 1.0, co ), net ), 1.0 );',
    '#endif',
    /* la patine : lichens gris, poussière claire */
    '  alb *= 0.86 + 0.28 * br.w; alb = mix( alb, vec3( 0.300, 0.285, 0.245 ) * ( 0.8 + 0.4 * bg.x ), 0.42 * smoothstep( 0.50, 0.80, br.x * 0.55 + bg.z * 0.30 + br.w * 0.25 ) );',
    '}',

    /* ---- le bout des tuiles : génoise (1, 2), égout (3), rive (5), demi-lune (6) ---- */
    'else if ( ma == 9 ) {',
    '  vec3 mor = vec3( 0.50, 0.45, 0.36 ) * ( 0.85 + 0.3 * bg.x ); float w = max( f.x, f.y );',
    '  if ( st < 3 ) { float x = u.x / 0.18, i = floor( x ), net = 1.0 - smoothstep( 0.05, 0.16, w ); vec2 q = vec2( ( x - i - 0.5 ) * 0.18, u.y - 0.012 ); float r = length( q ), an = mBande( r, 0.060, 0.078, w ), cr = clamp( ( 0.060 - r ) / w + 0.5, 0.0, 1.0 ); alb *= 0.8 + 0.4 * mHas( vec2( i, float( st ) + gm ) ); alb = mix( mor * 0.62, mix( mix( mor, vec3( 0.05, 0.042, 0.035 ), cr * 0.85 ), alb, an ), net ); cre = mix( 0.8, 1.0 - 0.5 * cr, net ); }',
    '  else if ( st == 3 ) { float x = u.x / 0.21, i = floor( x ), net = 1.0 - smoothstep( 0.05, 0.16, w ); vec2 q = vec2( ( x - i - 0.5 ) * 0.21, u.y ); float r = length( q ), an = mBande( r, 0.066, 0.086, w ), cr = clamp( ( 0.066 - r ) / w + 0.5, 0.0, 1.0 ); alb *= 0.8 + 0.4 * mHas( vec2( i, gm ) ); alb = mix( alb * 0.55, mix( mix( alb * 0.62, vec3( 0.045, 0.036, 0.030 ), cr * 0.9 ), alb, an ), net ); }',
    '  else if ( st == 6 ) { float r = length( vec2( u.x, u.y + 0.02 ) ), an = clamp( ( r - 0.058 ) / w + 0.5, 0.0, 1.0 ); alb *= 0.8 + 0.4 * mHas( vec2( floor( ge * 16.0 ), gm ) ); alb = mix( vec3( 0.045, 0.036, 0.030 ), alb, an ); }',
    '  else { float x = u.x / 0.36, i = floor( x ), ny = 1.0 - smoothstep( 0.02, 0.08, f.y ); alb *= ( 0.80 + 0.40 * mHas( vec2( i, gm ) ) ) * ( 1.0 - 0.5 * mCre( x, 0.045, f.x / 0.36 ) ); float m = clamp( ( 0.045 - u.y ) / f.y + 0.5, 0.0, 1.0 ); alb = mix( alb, mor * 0.85, m ); pe.y = ny * ( 1.0 - m ) * 1.1 * ( u.y / 0.13 - 0.45 ); cre = 1.0 - 0.45 * ny * mBande( abs( u.y - 0.045 ), -1.0, 0.006, f.y ); }',
    '}',

    /* ---- mortier, pierre d’appui, dalle, chant des volets ---- */
    'else if ( ma == 10 ) { alb *= ( 0.72 + 0.36 * bg.x ) * ( 0.88 + 0.20 * br.y ) * ( 1.0 + gz * 0.30 * ( bz.z - 0.5 ) ); pe = gz * 0.22 * ( bz.xy - 0.5 ); if ( np.y > 0.7 ) alb *= mix( vec3( 1.0 ), vec3( 0.80, 0.78, 0.72 ), smoothstep( 0.45, 0.8, bg.y * 0.5 + br.x * 0.5 ) ); }',
    'else if ( ma == 11 ) { alb *= ( 0.86 + 0.28 * bf.x ) * ( 0.95 + 0.1 * bg.x ); vec3 R = reflect( V, np ), rc = mCielDe( normalize( vec3( R.x, max( R.y, 0.05 ), R.z ) ) ); mLum += mix( rc, vec3( dot( rc, vec3( 0.3, 0.6, 0.1 ) ) ), 0.6 ) * 0.035 * vMc.a; mCie *= 0.72; }',      // du zinc qui a vécu : mat, et gris
    'else if ( ma == 12 ) { ',
    '#ifdef M_FIN',
    '  mLire( ( st & 1 ) != 0 ? 2 : 0, u, ux, uy, a, p, c ); alb *= a; pe = p * 0.8;',
    '#endif',
    /* les mêmes assises de pierre de taille que sur la façade */
    '  if ( ( et & 8 ) != 0 ) { float y = ( o.y + d.y ) / 0.29; alb *= ( 0.84 + 0.30 * mHas( abs( np.y ) > 0.7 ? vec2( 7.0, ge ) : vec2( floor( y ), sign( o.x ) + ge ) ) ) * ( 1.0 - 0.45 * ( 1.0 - abs( np.y ) ) * mBande( abs( fract( y + 0.5 ) - 0.5 ) * 0.29, -1.0, 0.006, fo.y ) ); }',
    '  alb = mix( alb, vec3( dot( alb, vec3( 0.34 ) ) ) * vec3( 1.06, 1.0, 0.90 ), 0.35 ) * ( 0.92 + 0.16 * bg.x ); mCie *= mix( 0.92, 0.48, smoothstep( 0.0, 0.18, ret ) ) * ( np.y < - 0.5 ? 0.7 : 1.0 );',
    /* la nuit, une fenêtre allumée éclaire ses tableaux */
    '  if ( ( st & 2 ) != 0 && uNuitM.x > 0.01 ) mLum += alb * mLampe( fract( ge * 13.7 + gm * 3.0 ) ) * mAllume( ge, gm, 1.0 ) * uNuitM.x * uNuitM.z * 0.8 * smoothstep( - 0.02, 0.19, ret ); }',

    /* ---- de loin, toute l’ouverture dans une face ---- */
    'else if ( ma == 13 ) {',
    '  float dx = mBande( o.x, - d.x, d.x, fo.x ), dy = mBande( o.y, - d.y, d.y, fo.y ), ap = mBande( o.y, -9.0, - d.y, fo.y );',
    '  if ( st > 127 ) alb *= ( 0.82 + 0.36 * bg.x );',
    '  else if ( ( st & 8 ) == 0 ) {',
    '    float clos = ( st & 4 ) != 0 ? 1.0 : 0.0, ou = dx * ( 1.0 - clos ), c2 = 1.0; vec3 fen = ( st & 16 ) != 0 ? vec3( 0.760, 0.716, 0.617 ) : vec3( 0.188, 0.098, 0.048 ), vo = alb * ( ( st & 1 ) == 0 ? 0.80 : 0.92 );',
    '    if ( ou * dy > 0.0 ) { mFenetre( o, d, fo, ( st & 64 ) != 0 ? 4 : ( ( st & 32 ) != 0 ? 2 : 0 ) + ( ( st & 2 ) != 0 ? 1 : 0 ), vec2( ge, gm ), gr, bg, V, np, T, B, fen, c2 ); mLum *= ou * dy; }',
    '    if ( ( st & 1 ) == 0 ) pe.y = 0.36 * ( 1.0 - ou ); alb = mix( mix( vo, fen, ou ), vec3( 0.40, 0.36, 0.29 ), ap );',
    /* l’ombre du linteau et du jambage sur le fond, à dix-sept centimètres */
    '    if ( l.z > 0.0 && clos < 0.5 ) { vec2 x = o + 0.17 * k; mOmb *= mix( 1.0, clamp( ( d.x - abs( x.x ) ) / fo.x + 0.5, 0.0, 1.0 ) * clamp( ( d.y - x.y ) / fo.y + 0.5, 0.0, 1.0 ), dx * dy ); } mCie *= mix( 1.0, 0.80, dx * dy * ( 1.0 - clos ) );',
    '  } else { if ( l.z > 0.0 ) { vec2 x = o + 0.17 * k; mOmb *= clamp( ( d.x - abs( x.x ) ) / fo.x + 0.5, 0.0, 1.0 ) * clamp( ( d.y - x.y ) / fo.y + 0.5, 0.0, 1.0 ); } mCie *= 0.75; }',
    '  alb *= 0.90 + 0.20 * br.y;',
    '}',
    /* ---- bac acier et tôle du toit ; lanterne ---- */
    'else if ( ma == 14 ) { pe.x = mNervure( u.x, f.x ); alb *= ( 0.84 + 0.3 * br.y ) * ( 0.94 + 0.12 * bg.x ); alb = mix( alb, vec3( 0.20, 0.11, 0.065 ), 0.34 * smoothstep( 0.62, 0.90, br.x * 0.5 + bg.y * 0.3 + br.w * 0.3 ) ); }',
    'else { float q = fo.x < 3e-4 ? 0.040 - abs( vMu.w + 0.085 ) : d.x - 0.010 - abs( o.x ), v = abs( np.y ) > 0.7 ? 0.0 : clamp( min( q, d.y - 0.016 - abs( o.y ) ) / 0.003 + 0.5, 0.0, 1.0 ); mLum += vec3( 1.0, 0.68, 0.36 ) * uNuitM.x * uNuitM.z * 1.6 * v; alb = mix( alb, vec3( 0.42, 0.41, 0.37 ), 0.8 * v ); }',

    'alb *= 1.0 - 0.34 * uReglage.y * smoothstep( 0.2, 0.8, vMc.a ) * smoothstep( 0.1, 0.9, sous );',
    'np = normalize( np + ( T * pe.x + B * pe.y ) * ( 1.0 - 0.5 * smoothstep( 40.0, 160.0, dist ) ) ); mCie *= 0.45 + 0.55 * cre; mOmb *= mix( 0.62, 1.0, smoothstep( 0.2, 0.75, cre ) ); diffuseColor.rgb = max( alb, vec3( 0.004 ) );',
    'if ( uLumDir.y > 0.0 && mOmb * vJour.x > 0.01 ) mOmb *= mVoisines( vBrumeRel + uOeil + np * 0.02, uLumDir, int( vMe.w + 0.5 ), 0.01 + 0.0009 * dist );'
  ].join('\n');
  var POINT_L = ['  irradiance *= mCie; reflectedLight.directDiffuse *= mOmb;', '#include <lights_fragment_end>', '  totalEmissiveRadiance += mLum;'].join('\n');

  /* ================================================================== 5. l’ombre au loin, et ce qu’il faut savoir du décor commun */
  /*
   * Toutes les maisons de la carte, bâties ici ou non, dans la carte des hauteurs d’où le terrain tire ses ombres lointaines (un point tous les « cote / n » mètres, « unite » mètres par pas). Rend une copie : l’originale dit où sont
   * les bois, et l’œil s’y fie pour s’ouvrir sous le couvert.
   */
  function inscrire(bois, n, cote, x0, z0, murs, sol, unite) {
    var r = new bois.constructor(bois), pas = cote / n, k, w, b, e, i, j, i1, j1, u, v, x, z, dx, dz, h, m;
    for (k = 0; k < murs.length; k++) {
      w = murs[k]; b = repere(w); e = (abs(b.s) * b.L + abs(b.c) * b.l) / 2; i = max(0, floor((b.x - e - x0) / pas)); i1 = min(n - 1, floor((b.x + e - x0) / pas)); e = (abs(b.c) * b.L + abs(b.s) * b.l) / 2; j1 = min(n - 1, floor((b.z + e - z0) / pas)); m = 0;
      for (; i <= i1; i++) for (j = max(0, floor((b.z - e - z0) / pas)); j <= j1; j++) { x = x0 + (i + 0.5) * pas; z = z0 + (j + 0.5) * pas; dx = x - b.x; dz = z - b.z; u = b.L / 2 - abs(dx * b.s - dz * b.c); v = b.l / 2 - abs(dx * b.c + dz * b.s); if (min(u, v) > 0.5) { poser(j * n + i, b.y1 - sol(x, z) + 0.2 + 0.3 * min(u, v, 3)); m++; } }
      if (!m) { i = floor((b.x - x0) / pas); j = floor((b.z - z0) / pas); if (i >= 0 && j >= 0 && i < n && j < n) poser(j * n + i, (b.y1 - sol(b.x, b.z)) * 0.8); }
    }
    function poser(c, h) { h = borne(round(h / unite), 0, 255); if (h > r[c]) r[c] = h; }
    return r;
  }
  /*
   * Au pied d’un mur, le sol ne voit plus que la moitié du ciel (on garde un peu mieux : le mur, lui, renvoie du jour). Rend la matière qui multiplie par cela une image de la carte entière (à dessiner avec sa maille, userData.maille : un rectangle par maison) ; d : mètres jusqu’au mur,
   * H : sa hauteur, w : demi-largeur du côté que l’on a devant soi.
   */
  function pied(THREE, cote, x0, z0, murs, sol) {
    var n = murs.length, p = new Float32Array(n * 12), q = new Float32Array(n * 8), t = new Float32Array(n * 12), ix = new Uint16Array(n * 6), g = new THREE.BufferGeometry(), k, i, b, h, r, u, v, m;
    for (k = 0; k < n; k++) {
      b = repere(murs[k]); h = max(1, b.y1 - sol(b.x, b.z)); r = min(2.5 * h, 16);
      for (i = 0; i < 4; i++) {
        u = (i & 1 ? 1 : -1) * (b.L / 2 + r); v = (i & 2 ? 1 : -1) * (b.l / 2 + r); m = k * 4 + i; q[m * 2] = u; q[m * 2 + 1] = v; t[m * 3] = b.L / 2; t[m * 3 + 1] = b.l / 2; t[m * 3 + 2] = h;
        p[m * 3] = (b.x + b.s * u + b.c * v - x0) / cote * 2 - 1; p[m * 3 + 1] = (b.z - b.c * u + b.s * v - z0) / cote * 2 - 1;
      }
      ix.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4 + 2, k * 4 + 1, k * 4 + 3], k * 6);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3)); g.setAttribute('aQ', new THREE.BufferAttribute(q, 2)); g.setAttribute('aT', new THREE.BufferAttribute(t, 3)); g.setIndex(new THREE.BufferAttribute(ix, 1));
    m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, depthTest: false, depthWrite: false, transparent: true, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
      vertexShader: 'attribute vec2 aQ; attribute vec3 aT; varying vec2 vQ; varying vec3 vT; void main() { vQ = aQ; vT = aT; gl_Position = vec4( position.xy, 0.0, 1.0 ); }',
      fragmentShader: 'varying vec2 vQ; varying vec3 vT; void main() { vec2 q = max( abs( vQ ) - vT.xy, 0.0 ); float d = length( q ), w = mix( vT.y, vT.x, q.y / ( q.x + q.y + 1e-3 ) ); gl_FragColor = vec4( vec3( 1.0 - 0.40 * ( 1.0 - d / sqrt( d * d + vT.z * vT.z ) ) * 0.6366 * atan( w, d + 0.02 ) ), 1.0 ); }' });
    m.userData.maille = g; return m;
  }
  /* la couleur du toit d’une boîte, telle que le décor commun la peint : B, ses bâtiments, rangés par carrés ; Z, la zone du monde. Rend une fonction (boîte) → [r, v, b] ou null */
  function toitsDe(B, Z) {
    var M = B && B.meta, D = null; if (!M || !B.nb || !B.x || !M.carre) return function () { return null; };
    return function (w) {
      var i = floor((w.x - Z.x0) / M.carre), j = floor((w.z - Z.z0) / M.carre), a = w.x - Z.x0 - i * M.carre, b = w.z - Z.z0 - j * M.carre, c = j * M.nx + i, k; if (!D) { D = [0]; for (k = 0; k < B.nb.length; k++) D.push(D[k] + B.nb[k]); }
      if (i >= 0 && i < M.nx && j >= 0) for (k = D[c]; k < D[c + 1]; k++) if (abs(B.x[k] / 8 - a) < 0.4 && abs(B.z[k] / 8 - b) < 0.4) return [(B.c[k] >> 11) / 31, (B.c[k] >> 5 & 63) / 63, (B.c[k] & 31) / 31];
      return null;
    };
  }

  /*
   * L’ombre des voisines. La carte des ombres proches s’arrête à trente mètres de la machine, et celle du pays est floue : la vraie ombre de la maison d’en face surgissait donc sur une façade à l’approche. Pour chaque maison, cette table
   * donne au nuanceur (mVoisines) les trois boîtes qui lui cachent le plus de soleil, trois points de quatre nombres chacune : centre x et z depuis le coin de la carte, orientation (s, c) | demi-longueur, demi-largeur, hauteur du faîte, puis des
   * arêtiers | pente vers chaque long côté, pente en long, avant-toit. un(i, s) : la maison i, le soleil vers s, sans rien créer. Le dernier rang reste vide.
   */
  function Voisines(L, lesMurs, x0, z0, avalees) {
    var n = lesMurs.length, B = new Float32Array(n * 12), moi = new Int16Array(n).fill(-1), T = new Float32Array(rangs(L.length) * 36), qui = new Int32Array(3), pts = new Float32Array(3), i, j, b, P, t, p, q;
    for (i = 0; i < L.length; i++) moi[L[i].numero] = i;
    for (i = 0; i < avalees.length; i++) moi[avalees[i].numero] = -2;
    for (i = 0, q = 0; i < n; i++, q += 12) {
      b = repere(lesMurs[i]); P = moi[i] < 0 ? null : L[moi[i]]; t = P ? P.toit : null; p = !t ? 0.34 : t.forme === 'plat' ? 0 : t.pente; B[q] = b.x - x0; B[q + 1] = b.z - z0; B[q + 2] = b.s; B[q + 3] = b.c; B[q + 4] = b.L / 2; B[q + 5] = b.l / 2;
      B[q + 6] = b.y1 + (p ? EP + p * b.l / 2 : 0.03); B[q + 7] = t && t.forme === 'quatre' ? b.y1 + EP + p * b.L / 2 : 1e6; B[q + 8] = t && t.forme === 'un' && t.haut === 2 ? -p : p; B[q + 9] = t && t.forme === 'un' && t.haut === 0 ? p : -p; B[q + 10] = t && t.forme === 'quatre' ? p : 0;
      B[q + 11] = P ? max(P.murs[0].debord, P.murs[2].debord) : 0.3;
    }
    /* la boîte q cache-t-elle le soleil au point (x, y, z) ? Le calcul du nuanceur, sans pénombre */
    function cache(q, x, y, z, s) {
      var dx = x - B[q], dz = z - B[q + 1], u = dx * B[q + 2] - dz * B[q + 3], v = dx * B[q + 3] + dz * B[q + 2], k = s.x * B[q + 2] - s.z * B[q + 3], l = s.x * B[q + 3] + s.z * B[q + 2], a, b, c, d, t0, t1, i, t, w; if (abs(k) < 1e-4) k = 2e-4; if (abs(l) < 1e-4) l = 2e-4;
      a = -u / k; b = B[q + 4] / abs(k); c = -v / l; d = B[q + 5] / abs(l); t0 = max(a - b, 0); t1 = a + b; if (min(t1, c + d) <= max(t0, c - d)) return false; d += B[q + 11] / abs(l); t0 = max(t0, c - d); t1 = min(t1, c + d);
      for (i = 0; i < 4; i++) { t = i === 0 ? t0 : i === 1 ? t1 : borne(i === 2 ? c : a, t0, t1); w = v + l * t; if (min(B[q + 6] + min(B[q + 8] * w, B[q + 9] * w), B[q + 7] - B[q + 10] * abs(u + k * t)) > y + s.y * t) return true; }
      return false;
    }
    /* ce que la boîte q cache de la maison P : tant de points de ses murs au soleil et de son toit */
    function poids(q, P, s) {
      var k, a, y, m, r = 0, x, z; for (k = 0; k < 4; k++) { m = P.murs[k]; if (m.nx * s.x + m.nz * s.z > 0) for (a = 0; a < 6; a++) { x = m.ox + m.rx * m.W * (a + 0.5) / 6 + m.nx * 0.05 - x0; z = m.oz + m.rz * m.W * (a + 0.5) / 6 + m.nz * 0.05 - z0; for (y = 0; y < 4; y++) if (cache(q, x, P.bas + (P.y1 - P.bas) * (y + 0.5) / 4, z, s)) r += m.W; } }
      for (a = -2; a < 3; a++) for (y = -1; y < 2; y++) { x = P.L * a / 5; z = P.l * y / 3; if (cache(q, P.x - x0 + P.s * x + P.c * z, P.y1 + EP + 0.1 + (y ? 0 : P.toit.pente * P.l / 2), P.z - z0 - P.c * x + P.s * z, s)) r += P.L; }
      return r;
    }
    return { table: T, rangs: rangs(L.length), boites: B, moi: moi, cache: cache, un: function (i, s) {
      var P = L[i], h = sqrt(s.x * s.x + s.z * s.z) || 1e-6, ri = sqrt(P.L * P.L + P.l * P.l) / 2, dx, dz, r, e, w, k; if (i > 254) return; pts[0] = pts[1] = pts[2] = 0;
      if (s.y > 0.02) for (j = 0, q = 0; j < n; j++, q += 12) {
        if (moi[j] === i || moi[j] === -2) continue; dx = B[q] + x0 - P.x; dz = B[q + 1] + z0 - P.z; if (abs(dx) > 120 || abs(dz) > 120) continue;
        r = ri + sqrt(B[q + 4] * B[q + 4] + B[q + 5] * B[q + 5]); e = (dx * s.x + dz * s.z) / h; if (e < -r || abs(dx * s.z - dz * s.x) / h > r || B[q + 6] < P.bas + (e - r) * s.y / h) continue;      // derrière, à côté, ou trop bas
        w = poids(q, P, s); if (w <= pts[2]) continue; for (k = 2; k > 0 && w > pts[k - 1]; k--) { pts[k] = pts[k - 1]; qui[k] = qui[k - 1]; } pts[k] = w; qui[k] = q;
      }
      for (k = 0; k < 3; k++) for (e = 0; e < 12; e++) T[i * 36 + k * 12 + e] = pts[k] ? B[qui[k] + e] : 0;
    } };
  }
  function rangs(n) { return min(n, 255) + 1; }

  /* ================================================================== 6. création */
  /* jusqu’où une maison a ses détails, puis le bord de ses tuiles (mètres, de l’œil au mur) : éco, normale, haute ; et la place, en faces, que se partagent celles qui les ont */
  var PORTEES = [40, 0, 72, 24, 90, 32], RESERVE = 12400, RESERVE_ECO = 5400, GEOMETRIE = 4180000;
  /* la réserve, quand « loin » faces de loin et « ombre » faces d’ombre sont déjà prises, et la table des voisines de n maisons : le tout tient dans quatre mégaoctets (deux cents octets par face, vingt-quatre pour une ombre, cent quarante-quatre par maison) */
  function reserve(loin, ombre, eco, n) { return (eco ? RESERVE_ECO : min(RESERVE, floor((GEOMETRIE - ombre * 24) / 200) - loin)) - ceil(rangs(n) * 0.72); }
  function creer(o) {
    var THREE = o.THREE, R = o.renderer, scene = o.scene, S = o.sol, carte = o.carte || S.carte || {}, monde = o.monde, MQ = (monde && monde.quad) || {}, D = MQ.matieres, nq = String(o.qualite || 'normale').replace('quad-', ''), eco = nq === 'eco', haute = nq === 'haute', mort = false, M = {}, I = GG.sim.quadImages;
    var G = M.portees = { pres: PORTEES[eco ? 0 : haute ? 4 : 2], bord: PORTEES[eco ? 1 : haute ? 5 : 3] }, RES = 0, X0 = S.x0, Z0 = S.z0, C = null, L = [], U = (monde && monde.uniformes) || {}, B = { maisons: 0, loin: 0, pres: 0, fins: 0, faces: 0, triangles: 0, ombre: 0, ecrites: 0, refus: 0, octets: 0, ms: 0, pire: 0, quoi: '', images: false, textures: 0, caches: 0 };
    var E, geo = null, mat, mes = null, ix, nLoin = 0, nVol = 0, dO = 0, nI = 0, nO = 0, attr = [], plages = [], pI = { start: 0, count: 0 }, pO = { start: 0, count: 0 }, texA = null, texB = null, texV = null, V = null, iV = 0, vS = { x: 9, y: 9, z: 9 }, tous = L, fiche = null, uNuit = { value: new THREE.Vector4(0, 0.3, 0.42, 0) }, uMaiC = { value: new THREE.Vector4() }, uMaiT = { value: [] }, uMaiM = { value: [] };
    /* la réserve des maisons proches : des blocs qui se suivent, début, longueur, à qui (numéro × 2, + 1 pour le bord des tuiles) */
    var bD = new Int32Array(256), bN = new Int32Array(256), bQ = new Int32Array(256), nB = 0;
    /* n petits pas f(i), en rendant la main toutes les trois millisecondes (un plan en prend parfois cinq) ; B.pire : la plus longue tranche, B.quoi : son travail */
    function etaler(quoi, n, f, part) {
      return new Promise(function (ok, non) {
        var i = 0; (function suite() {
          var d = maintenant(), t = 0; try { verifie(); while (i < n && t < 3) { f(i++); t = maintenant() - d; } B.ms += t; if (t > B.pire) { B.pire = t; B.quoi = quoi; } if (part && n) part(i / n); } catch (e) { non(e); return; }
          if (i < n) souffler(suite); else souffler(ok);
        })();
      });
    }
    function verifie() { if (mort) { var x = new Error('terrain fermé'); x.code = 'annule'; throw x; } }

    /* le paquet d’images des maisons, s’il est là : un paquet qui arrive en route ne sert qu’au départ suivant (il faudrait recompiler) */
    function images() {
      var f = 'matieres/maisons-hd.bin', q = o.paquets; if (o.sansImages || !I || !q || !q.a || !q.a(f) || !I.gere(THREE, R)) return null;
      return q.tampon(f).then(function (t) {
        verifie(); var P = I.lire(t), op = { depuis: 0, aniso: o.aniso || 4 }; texA = I.texture(THREE, R, P, 'couleur', op); if (!eco) texB = I.texture(THREE, R, P, 'relief', op); [texA, texB].forEach(function (x) { if (x) x.mipmaps.forEach(function (n) { n.data = null; }); });
        fiche = P.fiche.couches; fiche.forEach(function (c) { uMaiT.value.push(new THREE.Vector4(1 / c.taille[0], -1 / c.taille[1], 0, 0)); uMaiM.value.push(new THREE.Vector4(1 / c.moyenne[0], 1 / c.moyenne[1], 1 / c.moyenne[2], c.creux)); }); B.images = true; B.textures = texA.userData.octets + (texB ? texB.userData.octets : 0);
      })['catch'](function (e) { if (mort) throw e; if (texA) texA.dispose(); if (texB) texB.dispose(); texA = texB = fiche = null; uMaiT.value.length = uMaiM.value.length = 0; if (root.console) root.console.warn('quad-maisons : images indisponibles', e); });
    }
    function mesurer(i) {
      var P = L[i], h = P.y1 + EP + P.toit.pente * P.l / 2 + 1, q = E.k; P.rang = min(i, 255); P.loin = mailler(P, E, 0, Sortie()); nLoin += (E.k - q) / 4; for (q = 1; q < P.loin.nv; q += 2) nVol += P.loin.volume[q];
      P.pres = Sortie(); P.fin = Sortie(); P.vu = -1; P.projette = false; P.iP = P.iB = -1; P.cy = (P.bas + h) / 2; P.r = sqrt((P.L / 2 + 0.6) * (P.L / 2 + 0.6) + (P.l / 2 + 0.6) * (P.l / 2 + 0.6) + (h - P.bas) * (h - P.bas) / 4); P.nP = P.nB = 0;
    }
    function tampons() {
      RES = reserve(nLoin, nVol, eco, L.length); var n = nLoin + RES, T = [['position', E = Plume(n), 3, false], ['aN', 0, 4, true], ['aU', 0, 4, false], ['aO', 0, 4, false], ['aC', 0, 4, true], ['aG', 0, 4, false], ['aE', 0, 4, false]]; E.x0 = X0; E.z0 = Z0;
      geo = new THREE.BufferGeometry(); T.forEach(function (t) { var a = new THREE.BufferAttribute(E[t[0]], t[2], t[3]); a.setUsage(THREE.DynamicDrawUsage); geo.setAttribute(t[0], a); attr.push(a); plages.push({ start: 0, count: 0 }); }); B.octets = E.octets;
    }
    function index() {
      dO = (nLoin + RES) * 6; ix = new THREE.BufferAttribute(new Uint32Array(dO + nVol * 6), 1); ix.setUsage(THREE.DynamicDrawUsage); geo.setIndex(ix); B.octets += ix.array.length * 4;
    }
    function ecrireLoin(i) { mailler(L[i], E, 0, L[i].loin); }
    /* d’abord les boîtes, puis une maison à la fois */
    function ombrer(i) {
      var s = U.uLumDir && U.uLumDir.value; if (i) { iV = i; V.un(i - 1, vS); return; } if (s) { vS.x = s.x; vS.y = s.y; vS.z = s.z; } V = Voisines(L, carte.lesMurs || [], X0, Z0, C.avalees);
      texV = new THREE.DataTexture(V.table, 9, V.rangs, THREE.RGBAFormat, THREE.FloatType); texV.needsUpdate = true; B.octets += V.table.byteLength;
    }
    function matiere() {
      mat = new THREE.MeshLambertMaterial({ color: 0xffffff }); mat.name = 'maisons'; mat.defines = {}; if (texA) mat.defines.M_FIN = 1; if (eco) mat.defines.M_ECO = 1; if (D) uMaiC.value.set(D.couche(11), D.couche(12), D.couche(5), 0);
      mat.onBeforeCompile = function (s) {
        var k; if (D) for (k in D.uniformes) s.uniforms[k] = D.uniformes[k]; s.uniforms.uLumDir = U.uLumDir; s.uniforms.uLumCoul = U.uLumCoul; s.uniforms.uCielE = U.uCielE; s.uniforms.uNuitM = uNuit; s.uniforms.uMaiC = uMaiC; s.uniforms.uMaiV = { value: texV }; s.uniforms.uMaiR = { value: max(G.bord, 1) }; if (texA) { s.uniforms.uMaiA = { value: texA }; if (texB) s.uniforms.uMaiB = { value: texB }; s.uniforms.uMaiT = uMaiT; s.uniforms.uMaiM = uMaiM; }
        s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + SOMMET_T).replace('#include <beginnormal_vertex>', 'vec3 objectNormal = aN.xyz;').replace('#include <begin_vertex>', SOMMET_B).replace('#include <fog_vertex>', '#include <fog_vertex>\n' + SOMMET_F);
        s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + POINT_T.replace('GMATIERE', D ? D.glsl : '')).replace('#include <map_fragment>', POINT_C).replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( mat3( viewMatrix ) * np ); vec3 nonPerturbedNormal = normal;').replace('#include <lights_fragment_end>', POINT_L);
      };
      mat.customProgramCacheKey = function () { return 'maisons|' + (D ? D.couches + (D.fines ? 'f' : '') : 0) + (texA ? 'm' : '') + (eco ? 'e' : ''); };
      mat.shadowSide = THREE.FrontSide; if (o.habiller) o.habiller(mat);
      mes = new THREE.Mesh(geo, mat); mes.name = 'maisons'; mes.position.set(X0, 0, Z0); mes.updateMatrix(); mes.matrixAutoUpdate = false; mes.updateMatrixWorld(true); mes.frustumCulled = false; mes.userData.fixe = true; mes.castShadow = false; mes.receiveShadow = true; mes.renderOrder = 2; mes.visible = false;
      /* la passe d’ombre ne prend que les volumes simples, rangés au bout de la même liste */
      mes.onBeforeShadow = function () { geo.setDrawRange(dO, nO); }; mes.onAfterShadow = function () { geo.setDrawRange(0, nI); };
      scene.add(mes);
    }

    /* une place de n faces dans la réserve, ou −1 */
    function loger(n, qui) {
      var i, a = nLoin, k; for (i = 0; i <= nB; i++) { k = i < nB ? bD[i] : nLoin + RES; if (k - a >= n) break; if (i < nB) a = bD[i] + bN[i]; } if (i > nB || nB > 254) return -1;
      for (k = nB; k > i; k--) { bD[k] = bD[k - 1]; bN[k] = bN[k - 1]; bQ[k] = bQ[k - 1]; } bD[i] = a; bN[i] = n; bQ[i] = qui; nB++; return a;
    }
    function rendre(qui) { var i, k; for (i = 0; i < nB; i++) if (bQ[i] === qui) { for (k = i + 1; k < nB; k++) { bD[k - 1] = bD[k]; bN[k - 1] = bN[k]; bQ[k - 1] = bQ[k]; } nB--; return; } }
    function ceder(qui, pis, mieux) { if (qui < 0 || pis < mieux + 0.12) return false; rendre(qui); if (qui & 1) L[qui >> 1].iB = -1; else L[qui >> 1].iP = -1; return true; }
    /* mesurée une fois, avec une plume qui n’écrit rien */
    var regle = Plume(0);
    function ecrire(i, niveau) {
      var P = L[i], n = niveau === 1 ? P.nP : P.nB, a, k, s; if (!n) { regle.k = 0; mailler(P, regle, niveau, niveau === 1 ? P.pres : P.fin); n = regle.k / 4; if (niveau === 1) P.nP = n; else P.nB = n || -1; } if (n < 1) return false;
      a = loger(n, i * 2 + niveau - 1); if (a < 0) { B.refus++; return false; }
      E.k = a * 4; mailler(P, E, niveau, niveau === 1 ? P.pres : P.fin); if (niveau === 1) P.iP = a; else P.iB = a; P.vu = -1; B.ecrites++;
      for (k = 0; k < attr.length; k++) { s = attr[k].itemSize; if (!attr[k].updateRanges.length) { plages[k].start = a * 4 * s; plages[k].count = n * 4 * s; attr[k].updateRanges.push(plages[k]); } else { s = max(plages[k].start + plages[k].count, (a + n) * 4 * attr[k].itemSize); plages[k].start = min(plages[k].start, a * 4 * attr[k].itemSize); plages[k].count = s - plages[k].start; } attr[k].needsUpdate = true; }
      return true;
    }
    function ranger(liste, k, d, n) { for (var b = d * 4, e = (d + n) * 4; b < e; b += 4) { liste[k++] = b; liste[k++] = b + 1; liste[k++] = b + 2; liste[k++] = b; liste[k++] = b + 2; liste[k++] = b + 3; } return k; }
    function sortir(X, masque, k) { var g = X.groupes, i; for (i = 0; i < 5; i++) if (masque & 1 << i) k = ranger(ix.array, k, g[i * 6], g[i * 6 + 1]); return k; }

    /*
     * À chaque image : quelles maisons sont dans le champ, quels murs regardent l’œil, lesquelles méritent leurs détails. On n’écrit qu’une maison par image (trois dixièmes de milliseconde), sauf derrière le rideau ; la liste des
     * triangles ne se refait que si le choix a changé. x, z : le véhicule, autour de qui se fait la carte d’ombres proche.
     */
    M.maj = function (camera, x, y, z, tout) {
      if (mort || !mes) return;
      var e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, cx = e[12], cy = e[13], cz = e[14], tx = 1 / p[0], ty = 1 / p[5], co = 1 / sqrt(1 + tx * tx + ty * ty), si = sqrt(1 - co * co), i, j, k, P, g, dx, dy, dz, al, d, change = false, om = false, mieux, quoi, pire, pis, m, l, RP = G.pres, RB = G.bord, A = monde && monde.decor && monde.decor.atelier && monde.decor.atelier.u, s = U.uLumDir && U.uLumDir.value, hx, hz, h, q;
      if (A && A.dNuit) { uNuit.value.x = A.dNuit.value; uNuit.value.y = A.dFen ? A.dFen.value : 0.3; }
      /* si le soleil a tourné, la table des voisines se refait, une maison par image */
      if (s && abs(s.x - vS.x) + abs(s.y - vS.y) + abs(s.z - vS.z) > 0.02) { vS.x = s.x; vS.y = s.y; vS.z = s.z; iV = 0; }
      while (iV < L.length) { V.un(iV++, vS); if (iV === L.length) texV.needsUpdate = true; if (!tout) break; }
      /* la plus pressée d’abord ; s’il n’y a plus de place, la moins utile de celles qui sont là rend la sienne */
      do {
        mieux = 1e9; quoi = pire = -1; pis = 0;
        for (i = 0; i < L.length; i++) {
          P = L[i]; dx = cx - P.x; dz = cz - P.z; d = sqrt(dx * dx + dz * dz) - P.L; if (d < RP + 40) d = versBoite(P, cx, cz);
          if (P.iP >= 0 && d > RP + 18) { rendre(i * 2); P.iP = -1; } if (P.iB >= 0 && d > RB + 8) { rendre(i * 2 + 1); P.iB = -1; }
          q = d / RP; if (P.iP >= 0) { if (q > pis) { pis = q; pire = i * 2; } } else if (d < RP && q < mieux) { mieux = q; quoi = i * 2; }
          if (!RB) continue; q = 0.35 + 0.65 * d / RB; if (P.iB >= 0) { if (q > pis) { pis = q; pire = i * 2 + 1; } } else if (P.iP >= 0 && P.nB >= 0 && d < RB && q < mieux) { mieux = q; quoi = i * 2 + 1; }
        }
        if (quoi < 0 || (!ecrire(quoi >> 1, (quoi & 1) + 1) && !ceder(pire, pis, mieux))) break;
      } while (tout);
      B.pres = B.fins = 0;
      for (i = 0; i < L.length; i++) {
        P = L[i]; dx = P.x - cx; dy = P.cy - cy; dz = P.z - cz; al = -(dx * e[8] + dy * e[9] + dz * e[10]); d = sqrt(max(0, dx * dx + dy * dy + dz * dz - al * al)); m = 0;
        if (d * co - al * si < P.r + 1) for (g = P.loin.groupes, j = 0; j < 5; j++) { k = j * 6; if (j === 4 || (cx - g[k + 4]) * g[k + 2] + (cz - g[k + 5]) * g[k + 3] > -0.06) m |= 1 << j; }
        if (P.iP >= 0) { m |= 32; B.pres++; } if (P.iB >= 0) { m |= 64; B.fins++; } if (m !== P.vu) { P.vu = m; change = true; }
      }
      if (change) {
        for (i = 0, k = 0; i < L.length; i++) { P = L[i]; m = P.vu; if (!(m & 31)) continue; k = sortir(m & 32 ? P.pres : P.loin, m & 31, k); if (m & 64) k = sortir(P.fin, m & 15, k); }
        nI = k; pI.start = 0; pI.count = k; B.triangles = k / 3;
      }
      /* celles qui portent ombre dans le carré de la carte proche, vu du soleil */
      if (s && s.y > 0 && o.demi) {
        l = sqrt(s.x * s.x + s.z * s.z) || 1e-6; hx = s.z / l; hz = -s.x / l;
        for (i = 0; i < L.length; i++) {
          P = L[i]; dx = P.x - x; dy = P.cy - y; dz = P.z - z; d = abs(dx * hx + dz * hz); h = abs((dx * s.x + dz * s.z) / l * -s.y + dy * l); q = d < o.demi + P.r + 2 && h < o.demi + P.r + 6 && abs(dx * s.x + dy * s.y + dz * s.z) < 100 + P.r;
          if (q !== P.projette) { P.projette = q; om = true; }
        }
        if (om) { for (i = 0, k = dO; i < L.length; i++) if (L[i].projette) for (g = L[i].loin, j = 0; j < g.nv; j += 2) k = ranger(ix.array, k, g.volume[j], g.volume[j + 1]); nO = k - dO; pO.start = dO; pO.count = nO; B.ombre = nO / 3; }
      }
      if (change || om) { q = ix.updateRanges; q.length = 0; if (pI.count) q.push(pI); if (pO.count) q.push(pO); ix.needsUpdate = true; geo.setDrawRange(0, nI); mes.visible = nI > 0 || nO > 0; }
    };

    /* le décor commun ne montre plus les boîtes que l’on a bâties : son maillage « bati » garde leur place, la taille seule tombe à zéro (iC.w) */
    M.cacher = function (m) {
      var g = m.geometry, a = g && g.attributes.iA, b = g && g.attributes.iB, c = g && g.attributes.iC, i, j, x, z, P, dx, dz, n = 0; if (m.userData.maisons || !a || !b || !c) return 0; m.userData.maisons = true;
      for (i = 0; i < a.count; i++) {
        x = m.position.x + a.getX(i) / 8; z = m.position.z + a.getY(i) / 8;
        for (j = 0; j < tous.length; j++) { P = tous[j]; dx = x - P.x; dz = z - P.z; if (abs(dx) + abs(dz) > 60) continue; if ((abs(dx) < 0.4 && abs(dz) < 0.4) || (c.getX(i) === 80 && versBoite(P, x, z) === 0)) { c.setW(i, 0); n++; break; } }
      }
      if (n) c.needsUpdate = true; B.caches += n; return n;
    };
    M.liste = L; M.objet = function () { return mes; }; M.voisines = function () { return V; };
    M.stats = function () { return B; };
    M.detruire = function () { if (mort) return; mort = true; if (mes) { scene.remove(mes); mes.onBeforeShadow = mes.onAfterShadow = function () {}; } if (geo) geo.dispose(); if (mat) mat.dispose(); if (texA) texA.dispose(); if (texB) texB.dispose(); if (texV) texV.dispose(); mes = geo = mat = texA = texB = texV = V = E = ix = null; attr.length = plages.length = 0; tous = []; L.length = 0; };
    return Promise.resolve(images()).then(function () { E = Plume(0); C = Plans(S, carte, { toits: o.toits, liste: L }); })
      .then(function () { return etaler('plans', C.n, C.un, o.part); })
      .then(function () { B.maisons = L.length; tous = L.concat(C.avalees); return etaler('mesures', L.length, mesurer); })
      .then(function () { B.loin = nLoin; return etaler('tampons', L.length ? 2 : 0, function (i) { if (i) index(); else tampons(); }); })
      .then(function () { return etaler('de loin', L.length, ecrireLoin); })
      .then(function () { return etaler('voisines', L.length ? L.length + 1 : 0, ombrer); })
      .then(function () { return etaler('matière', L.length ? 1 : 0, matiere); })
      .then(function () { verifie(); B.faces = L.length ? nLoin + RES : 0; return M; })['catch'](function (e) { M.detruire(); throw e; });
  }

  GG.sim.quadMaisons = { creer: creer, plan: plan, plans: plans, Plans: Plans, Choix: Choix, mailler: mailler, Plume: Plume, Sortie: Sortie, inscrire: inscrire, pied: pied, toitsDe: toitsDe, repere: repere, versBoite: versBoite, dessus: dessus, solDe: solDe, arase: arase, yToit: yToit, LOIN: LOIN, PORTEES: PORTEES, reserve: reserve, Voisines: Voisines };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadMaisons;
})(typeof self !== 'undefined' ? self : globalThis);
