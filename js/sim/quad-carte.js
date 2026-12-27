/*
 * GGgames — Crampons (quads et buggys) : la carte du terrain, à la manière des belles cartes de randonnée, dessinée d'après les vraies données. Cahier : docs/JEU-QUAD.md, § 7.2.
 *
 *   C = GG.sim.quadCarte.creer({sol:S, table})        le fond se calcule tout seul, par tranches de quelques millisecondes ; on peut dessiner tout de suite
 *   C.pret → Promise ; C.avancement 0..1
 *   C.dessiner(canevas, vue) → true si rien ne manque      à appeler dès que la vue change. Le canevas a sa taille en vrais points (width = largeur × densite)
 *       vue.x, vue.z        le centre de la vue (m, repère du monde)      vue.echelle    mètres par point d'écran (0,3 à 7)      vue.densite   vrais points par point (2)
 *       vue.cap             cap de notre véhicule ; il est en vue.vehicule {x, z, cap} s'il y est dit, au centre sinon ; ni l'un ni l'autre : pas de flèche
 *       vue.cible           {x, z} | null                                vue.portes     [{x, z, cap, largeur, rayon, etat, n}] (quad-missions.js, M.passages)
 *       vue.ligne           le tracé de la mission {n, x[], z[]}         vue.avance     mètres déjà faits dessus
 *       vue.trace           le chemin parcouru : {n, x[], z[]}, [x, z, x, z…] (vue.nTrace : combien de nombres) ou [{x, z}]
 *       vue.autres          [{x, z, cap, nom, couleur}]                  vue.repere     {x, z} | null : celui du joueur (rien de plus si c'est aussi la cible)
 *                           (les autres joueurs : serrés, leurs noms se rangent en colonne à côté du groupe ; hors de la vue, une pastille au bord, avec le nom et la distance :
 *                           le dessin pose alors sur l'élément bord (vrai), bx et bz, l'endroit du monde qui est sous cette pastille, pour qui veut savoir si on la touche)
 *       vue.franchir        [{nom, x, z, r, fait}] | null : les franchissements d'une sortie libre. Un losange par endroit, creux s'il reste à faire, plein et coché
 *                           si « fait » (lu à chaque dessin) ; r : son rayon en mètres, un cercle quand on est assez près. Celui où est vue.cible est entouré, avec sa bulle :
 *                           son nom, ce qu'il en est, la distance. (Une liste d'endroits sans cap dans vue.portes, aussi longue que celle du terrain, est montrée de même.) Le compte (« 2 franchis sur 9 ») est au-dessus de l'échelle. À moins de 1,35 m par point, tous disent leur nom.
 *       vue.marges          {g, d, h, b} : bords à laisser libres (points) ; coin : jusqu'à quelle hauteur la marge de droite est prise (les boutons, en haut). Plus bas, on voit jusqu'au bord
 *     Les feuilles nettes arrivent en quelques images, du centre vers les bords : la dernière vue (le même objet) est redessinée d'elle-même jusque-là.
 *   C.toucher(px, py, canevas, vue) → {x, z}          l'endroit du monde sous ce point de l'écran (compté depuis le coin du canevas) ; les deux derniers : facultatifs
 *   C.viser(px, py, canevas, vue) → {x, z, nom?, franchir?, deja?}      ce que veut dire un toucher là : à moins de 40 points d'un franchissement, son centre exact, son nom
 *                                                     et l'élément de vue.franchir ; deja : c'est là que mène déjà vue.cible (la toucher de nouveau la retire). C.toucher ne donne que l'endroit
 *   C.mener(canevas, vue, {point, surPose, surVue}) → {redessiner(), aller(x, z, echelle), fermer()}      les doigts : glisser avec élan, pincer, toucher
 *       point(evt) → {x, y} dans le canevas (écran tourné : voir ecran.point)      surPose(viser(…), px, py) : un toucher bref      surVue(vue) : elle vient de changer
 *       un doigt qui se pose près d'un franchissement fait paraître son nom, au-dessus du doigt ; le lever là le choisit, glisser y renonce
 *   C.cadrer(vue, points, canevas)                    règle x, z et echelle pour montrer tous ces points {x, z}
 *   C.montrer(vue, canevas)                           l'ouverture en sortie libre : vue.vehicule, vue.cible et les franchissements à faire les plus proches, sans dépasser 3,2 m par point ; et vue.autres, tous, si loin qu'ils soient
 *   C.reposer()                                       la carte se ferme : rend les feuilles (elles se refont en un clin d'œil) ; se fait seul si le canevas a quitté la page
 *   C.detruire()                                      C.stats() : pour les essais
 *
 * Comment c'est fait
 * ------------------
 * Une carte, c'est de la peinture, du trait et des écritures. La peinture (relief ombré, bois, roche, eau) est calculée point par point d'après le relief laser :
 * une fois pour toutes à 2 m par point pour le carré entier, puis à 1 m là où l'on regarde de près, et à 50 cm de tout près si la carte a sa haute finesse
 * (S.carte.relief.fin ; sans elle, on en reste à 1 m). Le trait (courbes, rives, chemins, maisons) est gardé en
 * mètres et tracé à l'échelle exacte où l'on s'arrête, sur des feuilles de 256 points : glisser la carte ne fait plus que déplacer des feuilles. Pendant que
 * l'on pince, les feuilles s'étirent ; dès que les doigts se posent, elles sont refaites, nettes. Les noms sont posés par-dessus, toujours droits.
 *
 * Le soleil est au nord-ouest, comme sur toutes les cartes : c'est ainsi que l'œil voit les bosses en bosses. L'ombre est violette et la lumière jaune.
 * Les courbes sont tous les 10 m, une sur cinq est grasse et porte son altitude. Les chevrons marquent les raidillons, la pointe dans le sens de la montée.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, sin = Math.sin, cos = Math.cos, atan2 = Math.atan2, sqrt = Math.sqrt, abs = Math.abs, min = Math.min, max = Math.max, floor = Math.floor, ceil = Math.ceil, round = Math.round, exp = Math.exp;
  var COTE = 256, TRANCHE = 7;                                                /* côté d'un carreau de peinture et d'une feuille (points) ; ms de calcul d'affilée */
  var FINS = 30, FEUILLES = 30;                                               /* carreaux fins et feuilles gardés, au plus : 8 et 30 Mo */
  var VIDE = {};
  /* les franchissements remarquables des sorties libres, dans l'ordre où la progression les garde */
  var NOMS = {
    barnabe: ['Le lapiaz de la Lune', 'Les bancs de Colle Martine', 'La petite carrière', 'Le ressaut du chemin', 'Le dévers de Paoulo', 'La mare de boue', 'La descente d’Areno', 'Le talus de l’Adrech', 'La montée calcaire'],
    esterel: ['Le Rocher des Monges', 'Le rocher de la Cadière', 'Le pierrier rouge', 'Le raccourci des lacets', 'La butte du col', 'Les ressauts du pont', 'Le bourbier de Saint-Martin', 'La descente du Roc Rouge', 'La crête de la Californie'],
    esteron: ['Le gué des Gravières', 'Le grand gué', 'Le gué rapide', 'Le gué du pont', 'Le bourbier du lac', 'La butte des Iscles', 'La vieille terrasse', 'La digue de pierres', 'Le ressaut de galets']
  };

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function lisse(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function maintenant() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
  function chemin() { return typeof Path2D === 'undefined' ? null : new Path2D(); }

  /* ================================================================== 1. les couleurs */
  /* le papier de chaque nature (n° de NATURES), et la part de petits points : éboulis, galets, sable, boue */
  var PAPIER = [[229, 223, 213], [232, 200, 180], [225, 214, 203], [238, 230, 213], [241, 234, 216], [246, 238, 210], [241, 228, 199], [237, 239, 203], [228, 231, 191], [208, 194, 168], [240, 236, 228], [222, 215, 206], [226, 214, 196], [244, 225, 187]];
  var PIQUE = [0, 0, 0.15, 0.03, 0.10, 0.05, 0, 0, 0, 0.07, 0, 0, 0, 0], VERDIT = [1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0], DEGAGE = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0];
  /* les bois, par essence dominante (§ 3.3 du cahier) */
  var BOIS = [[190, 212, 156], [170, 203, 162], [181, 209, 150], [163, 193, 134], [194, 217, 146], [208, 216, 174], [158, 191, 144], [178, 220, 166], [199, 213, 155], [222, 224, 176], [228, 230, 164], [206, 216, 164], [220, 228, 180], [196, 222, 176]];
  var MAQUIS = [218, 223, 172], HERBE = [231, 237, 196];
  var C = {
    papier: '#f3eedf', dehors: 'rgba(243, 238, 226, .58)', cadre: '#b7a78a', limite: '#8a5aa8', courbe: '#a4693a', maitresse: '#8f5227', cote: '#7a4421', halo: 'rgba(250, 247, 236, .90)', texte: '#2b2a33', eau: '#1f6a9a', rive: '#3f86b4',
    maison: '#5d4650', maisonBord: '#3e2d36', bord: '#5e3a26', route: '#ffe37e', piste: '#ff9f45', chemin: '#93441c', clair: 'rgba(255, 252, 240, .92)',
    ligne: 'rgba(214, 41, 118, .55)', trace: '#5b3fd0', moi: '#ff5a1c', cible: '#d6246e', passee: '#2c9a55', ratee: '#d8322a', attente: '#2f6fd6'
  };
  /* selon la hauteur des arbres (pas de 12,5 cm) : ce qu'il reste du sol, la part de maquis, celle du bois */
  var RESTE = new Float32Array(256), BAS = new Float32Array(256), HAUT = new Float32Array(256), VERDURE = new Float32Array(256);
  (function () {
    for (var k = 0, h, a, b; k < 256; k++) {
      h = k * 0.125; a = 0.62 * lisse(0.5, 1.6, h); b = 0.96 * lisse(1.7, 3.6, h); RESTE[k] = (1 - a) * (1 - b); BAS[k] = a * (1 - b); HAUT[k] = b * (1 - 0.09 * lisse(6, 16, h)); VERDURE[k] = 0.72 * lisse(0.12, 0.75, k / 255);
    }
  })();

  /* ================================================================== 2. la peinture d'un carreau */
  var TS = null, TB = null, RS = new Float32Array(3 * 264), RB = new Float32Array(4 * 136), LX = new Int32Array(COTE), LF = new Float32Array(COTE), BX = new Int32Array(COTE), BF = new Float32Array(COTE), XI = new Int32Array(COTE), XM = new Int32Array(COTE), XV = new Int32Array(264), TEINTES = new Float32Array(42); PAPIER.forEach(function (p, i) { TEINTES.set(p, 3 * i); });

  /*
   * le relief à 50 cm d'un carreau et de son tour (258 × 258 nœuds) → HF : un nœud sur deux est celui du laser au mètre, les autres en sont déduits par
   * (−1, 9, 9, −1)/16, un axe après l'autre, et « fin » dit l'écart (§ 3.4 du cahier). Gardé en entiers, comme la base : au demi-centimètre, depuis l'altitude
   * du milieu (d.r50, dans l'unité de la base) ; ± 160 m autour, bien plus qu'il n'y en a dans 128 m de large
   */
  var NF = COTE + 2, HF = null, RANGS = null, RZ = [0, 0, 0, 0];
  function rangee(d, z) {                                                     /* le rang z (mètres), au pas de 50 cm : gardé tant qu'il sert */
    var q = z & 3, R = RANGS[q], n = d.n, H = d.h, o = borne(z, 0, n - 1) * n, i, x; if (RZ[q] === z) return R; RZ[q] = z;
    function h(i) { return H[o + borne(i, 0, n - 1)]; }
    for (i = 0, x = d.x50; i < NF; i++, x++) R[i] = !(x & 1) ? h(x >> 1) : x > 2 && x < 2 * n - 5 ? (9 * (H[o + (x >> 1)] + H[o + (x >> 1) + 1]) - H[o + (x >> 1) - 1] - H[o + (x >> 1) + 2]) / 16 : (9 * (h(x >> 1) + h((x >> 1) + 1)) - h((x >> 1) - 1) - h((x >> 1) + 2)) / 16;
    return R;
  }
  function relever50(d, i0, j0) {
    var E = d.fin.e, nF = d.fin.n, u = d.fin.unite / d.unite, m = d.unite / 0.005, i, j, k = 0, z, a, b, c, e, q, x, L; if (!HF) { HF = new Int16Array(NF * NF); RANGS = [0, 1, 2, 3, 4].map(function () { return new Float32Array(NF); }); }
    d.r50 = d.h[borne(j0 + 128 >> 1, 0, d.n - 1) * d.n + borne(i0 + 128 >> 1, 0, d.n - 1)]; d.x50 = i0 - 1; L = RANGS[4]; RZ[0] = RZ[1] = RZ[2] = RZ[3] = -9;
    for (j = 0; j < NF; j++) {
      z = j0 - 1 + j; q = borne(z, 0, nF - 1) * nF; x = i0 - 1;
      if (z & 1) { z >>= 1; a = rangee(d, z - 1); b = rangee(d, z); c = rangee(d, z + 1); e = rangee(d, z + 2); for (i = 0; i < NF; i++) L[i] = (9 * (b[i] + c[i]) - a[i] - e[i]) / 16; } else { b = rangee(d, z >> 1); for (i = 0; i < NF; i++) L[i] = b[i]; }
      for (i = 0; i < NF; i++, k++, x++) { a = (L[i] - d.r50 + E[q + (x < 0 ? 0 : x >= nF ? nF - 1 : x)] * u) * m; HF[k] = a > 32767 ? 32767 : a < -32768 ? -32768 : (a + 40000.5 | 0) - 40000; }
    }
    return HF;
  }

  /*
   * Vue de près, la case de 4 m où le laser a vu des arbres ne doit pas avoir un bord de case : on la lit à travers une ondulation qui se répète tous les 64 m
   * (128 × 128 nœuds de 50 cm, deux tailles de bosses), et la lisière prend un bord de feuillage.
   */
  var ONDE = null;
  function onduler() {
    var R = new Float32Array(1024), i, j, k, o, g, a, b, u, v, t; ONDE = new Float32Array(16384);
    for (k = 0; k < 1024; k++) { t = Math.imul(k + 7, 1274126177); t ^= t >>> 13; t = Math.imul(t, 1911520717); t ^= t >>> 16; R[k] = (t & 1023) / 511.5 - 1; }
    for (o = 0; o < 2; o++) for (g = o ? 32 : 16, k = 128 / g, j = 0; j < 128; j++) for (i = 0; i < 128; i++) {
      a = floor(i / k); b = floor(j / k) * g; u = lisse(0, 1, i / k - a); v = lisse(0, 1, j / k - b / g); t = (a + 1) % g; var c = (b + g) % (g * g);
      ONDE[j * 128 + i] += (o ? 0.36 : 0.64) * ((R[b + a] * (1 - u) + R[b + t] * u) * (1 - v) + (R[c + a] * (1 - u) + R[c + t] * u) * v);
    }
  }

  /*
   * un carreau de COTE × COTE dans U (0xAABBGGRR) : pas mètres par point (2, 1, ou 0,5 quand la carte a sa haute finesse), (i0, j0) son coin, en points depuis le coin du carré.
   * La couleur du sol vient des nœuds de 2 m (de 1 m pour les deux pas les plus fins), celle des bois des nœuds de 4 m, toutes deux fondues d'un nœud à l'autre : les lisières sont rondes, pas en escalier.
   * Lumière du nord-ouest à 45°, relief exagéré de d.fort ; l'eau est là où sa surface dépasse le sol ; au-delà de 42° tout est rocher.
   */
  function peindre(d, pas, i0, j0, U) {
    var demi = pas < 1, fin = pas < 2 && d.nature1, H = d.h, n = d.n, un = demi ? 0.005 : d.unite, zero = d.zero, N = fin ? d.nature1 : d.nature, nN = fin ? d.nN1 : d.nN, pN = fin ? 1 : 2, A = d.arbres, nA = d.nA, V = d.affleure, nF = d.nF, m = COTE * pas / pN + 2, tm = fin ? 1 : 0, mb = COTE * pas / 4 + 2 + 2 * tm, a0 = floor((i0 + 0.5) * pas / pN), b0 = floor((j0 + 0.5) * pas / pN), c0 = floor((i0 + 0.5) * pas / 4) - tm, e0 = floor((j0 + 0.5) * pas / 4) - tm,
      g = pas, gn = g * n, c = un / (8 * g), bord = n - 1 - g, e = d.fort * 1, F0 = d.falaise[0], F1 = d.falaise[1], F2 = d.falaise[2], i, j, k, o, p, q, t, u, x, z, f, r, v, b, h, w, l, s, gx, gz, nat, boise = 0, mouille, mb1 = mb, zb, zo, zp, o1;
    if (demi) { H = relever50(d, i0, j0); zero += d.r50 * d.unite; g = 1; gn = NF; }
    if (fin && !ONDE) onduler(); if (!TS) { TS = new Float32Array(3 * 260 * 260); TB = new Float32Array(4 * 132 * 132); }
    t = (nF - 1) / (nN - 1); for (i = 0; i < m; i++) XV[i] = min(nN - 1, a0 + i) * t + 0.5;
    for (j = k = 0; j < m; j++) for (z = min(nN - 1, b0 + j), o = nF * nF + ((z * t + 0.5) | 0) * nF, z *= nN, i = 0; i < m; i++, k += 3) {
      q = N[z + (a0 + i < nN ? a0 + i : nN - 1)]; if (q > 13) q = 7; p = 3 * q; r = TEINTES[p]; v = TEINTES[p + 1]; b = TEINTES[p + 2];
      if (V && VERDIT[q]) { w = VERDURE[V[o + XV[i]]]; r += (HERBE[0] - r) * w; v += (HERBE[1] - v) * w; b += (HERBE[2] - b) * w; }      /* ce que la photo voit de vert dans le rocher */
      TS[k] = r; TS[k + 1] = v; TS[k + 2] = b;
    }
    if (A) for (j = k = 0; j < mb; j++) for (z = borne(e0 + j, 0, nA - 1) * nA, i = 0; i < mb; i++, k += 4) { o = z + borne(c0 + i, 0, nA - 1); h = A[o]; boise |= h; p = BOIS[d.famille ? d.famille[o] : 0] || BOIS[0]; TB[k] = p[0]; TB[k + 1] = p[1]; TB[k + 2] = p[2]; TB[k + 3] = h; }
    for (i = 0; i < COTE; i++) { x = (i0 + i + 0.5) * pas; t = x / pN - a0; LX[i] = 3 * (t | 0); LF[i] = t - (t | 0); t = x / 4 - c0; BX[i] = 4 * (t | 0); BF[i] = t - (t | 0); x |= 0; XM[i] = min(n - 1, x); XI[i] = demi ? i + 1 : x < g ? g : x > bord ? bord : x; }
    mouille = d.eau && trempe(d, i0 * pas, j0 * pas, COTE * pas); m *= 3; mb *= 4;
    for (j = q = 0; j < COTE; j++) {
      z = (j0 + j + 0.5) * pas; t = z / pN - b0; f = t - (t | 0); o = (t | 0) * m; for (k = 0; k < m; k++) { r = TS[o + k]; RS[k] = r + (TS[o + m + k] - r) * f; }
      zb = z / 4 - e0; zo = (floor(z * 2) & 127) << 7; zp = (floor(z * 2) + 37 & 127) << 7;
      if (boise) { t = zb; f = t - (t | 0); o = (t | 0) * mb; for (k = 0; k < mb; k++) { r = TB[o + k]; RB[k] = r + (TB[o + mb + k] - r) * f; } }
      z = min(n - 1, z | 0); u = (z / pN | 0) * nN; if (demi) o = (j + 1) * NF; else { z = z < g ? g : z > bord ? bord : z; o = z * n; }
      for (i = 0; i < COTE; i++, q++) {
        x = XM[i]; p = o + XI[i]; k = LX[i]; f = LF[i]; r = RS[k]; r += (RS[k + 3] - r) * f; v = RS[k + 1]; v += (RS[k + 4] - v) * f; b = RS[k + 2]; b += (RS[k + 5] - b) * f; nat = N[u + (fin ? x : x >> 1)];
        if (boise && !DEGAGE[nat]) {
          k = BX[i]; f = BF[i]; h = RB[k + 3]; h += (RB[k + 7] - h) * f;
          if (fin && h > 0 && h < 70) {                                       /* une lisière : la hauteur se lit un peu à côté, au plus une demi-case */
            o1 = (i0 + i) * pas * 2; w = k * 0.25 + f + 0.85 * ONDE[zo + (o1 & 127)]; l = zb + 0.85 * ONDE[zp + (o1 + 71 & 127)]; if (w < 0) w = 0; if (l < 0) l = 0; s = w | 0; if (s > mb1 - 2) s = mb1 - 2; w -= s; h = l | 0; if (h > mb1 - 2) h = mb1 - 2; l -= h;
            s = 4 * (h * mb1 + s) + 3; h = TB[s]; h += (TB[s + 4] - h) * w; t = TB[s + mb]; t += (TB[s + mb + 4] - t) * w; h += (t - h) * l;
          }
          if (h > 4) { h |= 0; w = RESTE[h]; s = HAUT[h]; l = BAS[h]; r = r * w + MAQUIS[0] * l + (RB[k] + (RB[k + 4] - RB[k]) * f) * s; v = v * w + MAQUIS[1] * l + (RB[k + 1] + (RB[k + 5] - RB[k + 1]) * f) * s; b = b * w + MAQUIS[2] * l + (RB[k + 2] + (RB[k + 6] - RB[k + 2]) * f) * s; }
        }
        /* la pente, prise sur huit voisins */
        w = H[p - gn - g]; l = H[p - gn + g]; h = H[p + gn - g]; t = H[p + gn + g]; gx = (l + 2 * H[p + g] + t - w - 2 * H[p - g] - h) * c; gz = (h + 2 * H[p + gn] + t - w - 2 * H[p - gn] - l) * c; s = gx * gx + gz * gz;
        if (s > 0.55) { l = lisse(0.74, 1.35, sqrt(s)) * 0.8; r += (F0 - r) * l; v += (F1 - v) * l; b += (F2 - b) * l; }
        if (PIQUE[nat]) { t = Math.imul((i0 + i) * 73856093 ^ (j0 + j) * 19349663, 1274126177); t ^= t >>> 15; if ((t & 1023) < 1023 * PIQUE[nat]) { r *= 0.80; v *= 0.78; b *= 0.77; } }
        if (mouille && (l = niveau(d, x, z)) > -30000) { l = l * 0.05 - zero - H[p] * un; if (l > 0.02) { t = 1 - exp(-l * 0.75); r = 170 - 74 * t; v = 215 - 48 * t; b = 235 - 26 * t; gx *= 0.12; gz *= 0.12; } }
        gx *= e; gz *= e; l = ((gx + gz) * 0.70711 + 1) / sqrt(1 + gx * gx + gz * gz);      /* 1 : à plat */
        if (l < 1) { l = (1 - l) * 0.66; if (l > 0.72) l = 0.72; r += (76 - r) * l; v += (66 - v) * l; b += (104 - b) * l; }
        else { l = (l - 1) * 1.15; if (l > 0.6) l = 0.6; r += (255 - r) * l; v += (252 - v) * l; b += (232 - b) * l; }
        U[q] = 0xff000000 | (b & 255) << 16 | (v & 255) << 8 | r & 255;
      }
    }
  }
  /* y a-t-il de l'eau dans ce rectangle (mètres depuis le coin) ? */
  function trempe(d, x, z, l) {
    var n = d.nE, a, b, a0 = max(0, floor(x / 4) - 1), b0 = max(0, floor(z / 4) - 1), a1 = min(n - 1, ceil((x + l) / 4) + 1), b1 = min(n - 1, ceil((z + l) / 4) + 1);
    for (b = b0; b <= b1; b++) for (a = a0; a <= a1; a++) if (d.eau[b * n + a] > -32768) return true;
    return false;
  }
  /* la surface de l'eau (pas de 5 cm) : la plus haute des quatre cases voisines */
  function niveau(d, x, z) { var n = d.nE, k = min(n - 2, z >> 2) * n + min(n - 2, x >> 2), E = d.eau, a = E[k], b = E[k + 1], c = E[k + n], e = E[k + n + 1]; if (b > a) a = b; if (c > a) a = c; return e > a ? e : a; }

  /* ================================================================== 3. le trait */

  /* le relief au pas de 4 m, arrondi : les courbes d'une carte ne suivent pas chaque caillou */
  function arrondir(d, j0, j1) {
    var n = d.n, m = d.nG, G = d.g0, i, j, x, z, a, b, s, w, H = d.h, o;
    for (j = j0; j < j1; j++) for (i = 0; i < m; i++) {
      x = i * 4; z = j * 4;
      if (x > 1 && z > 1 && x < n - 2 && z < n - 2) { o = z * n + x; a = 2 * n; s = (H[o] + H[o - 2] + H[o + 2] + H[o - a] + H[o + a] + H[o - a - 2] + H[o - a + 2] + H[o + a - 2] + H[o + a + 2]) / 9; }
      else { for (s = w = 0, b = -2; b <= 2; b += 2) for (a = -2; a <= 2; a += 2) if (x + a >= 0 && z + b >= 0 && x + a < n && z + b < n) { s += H[(z + b) * n + x + a]; w++; } s /= w; }
      G[j * m + i] = d.zero + d.unite * s;
    }
  }
  function adoucir(d, j0, j1) {
    var m = d.nG, G = d.g0, R = d.g, i, j, a, b, c, e, k;
    for (j = j0; j < j1; j++) for (i = 0; i < m; i++) {
      k = j * m + i; a = i ? -1 : 0; b = i < m - 1 ? 1 : 0; c = j ? -m : 0; e = j < m - 1 ? m : 0;
      R[k] = (4 * G[k] + 2 * (G[k + a] + G[k + b] + G[k + c] + G[k + e]) + G[k + a + c] + G[k + b + c] + G[k + a + e] + G[k + b + e]) / 16;
    }
  }

  /*
   * les lignes d'égale hauteur d'un bloc de NC × NC cases au plus, tous les « ecart » mètres : on range d'abord les cases par altitude traversée, puis, pour
   * chacune, on relie les points où elle coupe les bords des cases et l'on suit le fil.  garder([x, z, x, z…], altitude), en mètres (ox, oz : le nœud 0 ; pas).
   */
  var NC = 64, EV = NC * (NC + 1), LIEN = new Int16Array(4 * EV).fill(-1), USES = new Int32Array(2 * EV), nU = 0, PREM = new Int16Array(400), SUIV = new Int16Array(20000), QUI = new Int16Array(20000);
  function relier(p, q) {
    if (LIEN[2 * p] < 0) { USES[nU++] = p; LIEN[2 * p] = q; } else LIEN[2 * p + 1] = q;
    if (LIEN[2 * q] < 0) { USES[nU++] = q; LIEN[2 * q] = p; } else LIEN[2 * q + 1] = p;
  }
  function delier(p, q) { if (LIEN[2 * p] === q) { LIEN[2 * p] = LIEN[2 * p + 1]; LIEN[2 * p + 1] = -1; } else if (LIEN[2 * p + 1] === q) LIEN[2 * p + 1] = -1; }
  function isolignes(G, m, i0, j0, larg, haut, ox, oz, pas, ecart, garder) {
    var i, j, k, o, a, b, c, e, q, q0, q1, z0 = 1e9, z1 = -1e9, n = 0, alt, cas, hN, hS, vO, vE, nQ, P;
    if (larg < 1 || haut < 1) return;
    for (j = 0; j <= haut; j++) for (i = 0, k = (j0 + j) * m + i0; i <= larg; i++, k++) { a = G[k]; if (a < z0) z0 = a; if (a > z1) z1 = a; }
    q0 = ceil((z0 - 0.0037) / ecart); q1 = ceil((z1 - 0.0037) / ecart) - 1; nQ = min(400, q1 - q0 + 1); if (nQ < 1) return;
    for (q = 0; q < nQ; q++) PREM[q] = -1;
    for (j = 0; j < haut; j++) for (i = 0, k = (j0 + j) * m + i0, b = G[k], e = G[k + m]; i < larg; i++, k++) {
      a = b; c = e; b = G[k + 1]; e = G[k + m + 1]; z0 = a < b ? a : b; if (c < z0) z0 = c; if (e < z0) z0 = e; z1 = a > b ? a : b; if (c > z1) z1 = c; if (e > z1) z1 = e;
      for (q = ceil((z0 - 0.0037) / ecart) - q0, a = ceil((z1 - 0.0037) / ecart) - q0; q < a && q < nQ && n < 20000; q++) { QUI[n] = j * NC + i; SUIV[n] = PREM[q]; PREM[q] = n++; } a = b;
    }
    function point(L, p) {
      var x, z, h0, h1, o, s = p < EV; if (s) { x = p % NC; z = (p - x) / NC; } else { p -= EV; x = p % (NC + 1); z = (p - x) / (NC + 1); }
      o = (j0 + z) * m + i0 + x; h0 = G[o]; h1 = G[s ? o + 1 : o + m]; h0 = (alt - h0) / (h1 - h0); L.push(ox + (i0 + (s ? x + h0 : x)) * pas, oz + (j0 + (s ? z : z + h0)) * pas);
    }
    function suivre(p) { var L = [], q, p0 = p; point(L, p); for (;;) { q = LIEN[2 * p]; if (q < 0) break; delier(p, q); delier(q, p); point(L, q); p = q; if (p === p0) break; } return L; }      /* chaque maillon est défait en passant */
    for (q = 0; q < nQ; q++) {
      alt = (q0 + q) * ecart + 0.0037; nU = 0;                                 /* jamais pile sur un nœud */
      for (o = PREM[q]; o >= 0; o = SUIV[o]) {
        c = QUI[o]; i = c % NC; j = (c - i) / NC; k = (j0 + j) * m + i0 + i; cas = (G[k] > alt ? 1 : 0) | (G[k + 1] > alt ? 2 : 0) | (G[k + m + 1] > alt ? 4 : 0) | (G[k + m] > alt ? 8 : 0);
        hN = c; hS = c + NC; vO = EV + j * (NC + 1) + i; vE = vO + 1; if (cas > 7) cas = 15 - cas;
        if (cas === 1) relier(hN, vO); else if (cas === 2) relier(hN, vE); else if (cas === 3) relier(vO, vE); else if (cas === 4) relier(vE, hS); else if (cas === 6) relier(hN, hS); else if (cas === 7) relier(vO, hS); else if (cas === 5) { relier(hN, vE); relier(vO, hS); }
      }
      for (i = 0; i < nU; i++) { P = USES[i]; if (LIEN[2 * P] >= 0 && LIEN[2 * P + 1] < 0) garder(suivre(P), alt - 0.0037); }      /* celles qui entrent et sortent */
      for (i = 0; i < nU; i++) { P = USES[i]; if (LIEN[2 * P] >= 0) garder(suivre(P), alt - 0.0037); }                              /* les boucles */
      for (i = 0; i < nU; i++) LIEN[2 * USES[i]] = LIEN[2 * USES[i] + 1] = -1;
    }
  }
  function longueur(L) { var l = 0, q, a, b; for (q = 2; q < L.length; q += 2) { a = L[q] - L[q - 2]; b = L[q + 1] - L[q - 1]; l += sqrt(a * a + b * b); } return l; }

  /* les courbes d'un bloc de 256 m : {fines, grasses, cotes [{x, z, a, alt}]} */
  function courbes(d, ci, cj) {
    var B = { fines: [], grasses: [], cotes: [] }, i0 = ci * NC, j0 = cj * NC;
    isolignes(d.g, d.nG, i0, j0, min(NC, d.nG - 1 - i0), min(NC, d.nG - 1 - j0), 0, 0, 4, 10, function (L, alt) {
      var l, q, pas, x, dx, dz, s, m = 0, t = null; l = longueur(L); if (l < 26 && L[0] === L[L.length - 2] && L[1] === L[L.length - 1]) return; alt = round(alt);      /* une bosse d'un quad de large : pas de courbe */
      if (alt % 50) { B.fines.push(L); return; } B.grasses.push(L); if (l < 95) return;
      /* la place de l'altitude : la portion de 40 m la plus droite, plutôt au milieu */
      pas = max(1, round(40 / (l / (L.length / 2 - 1))));
      for (q = 0; q + 2 * pas < L.length; q += 2 * max(1, pas >> 2)) { dx = L[q + 2 * pas] - L[q]; dz = L[q + 2 * pas + 1] - L[q + 1]; s = sqrt(dx * dx + dz * dz) / 40 * (1 - 0.25 * abs(2 * (q + pas) / L.length - 1)); if (s > m) { m = s; x = 2 * round((q + pas) / 2); t = { x: L[x], z: L[x + 1], a: atan2(dz, dx), alt: alt }; } }
      if (t && m > 0.7) B.cotes.push(t);
    });
    return B;
  }
  /* les rives d'un bloc de 128 m, au pas de 2 m : la ligne où la surface de l'eau rencontre le sol */
  var RIVE = new Float32Array((NC + 1) * (NC + 1));
  function rives(d, ci, cj, garder) {
    var x0 = ci * 128, z0 = cj * 128, i, j, x, z, l, m = NC + 1; if (!d.eau || !trempe(d, x0, z0, 128)) return;
    for (j = 0; j < m; j++) for (i = 0; i < m; i++) { x = min(d.n - 1, x0 + 2 * i); z = min(d.n - 1, z0 + 2 * j); l = niveau(d, x, z); RIVE[j * m + i] = l < -30000 ? -1 : borne(l * 0.05 - d.zero - d.unite * d.h[z * d.n + x], -1, 1); }
    isolignes(RIVE, m, 0, 0, NC, NC, x0, z0, 2, 1000, function (L) { if (L.length > 8) garder(L); });
  }

  /* on ôte les points qui n'apportent rien : à moins de « tol » mètres du fil tendu */
  function alleger(L, tol) {
    var n = L.length, k, a = L[0], b = L[1], x, z, u, v, l, R = [a, b]; if (n < 8) return L;
    for (k = 2; k < n - 2; k += 2) { x = L[k]; z = L[k + 1]; u = L[k + 2] - a; v = L[k + 3] - b; l = sqrt(u * u + v * v); if (l < 22 && abs((x - a) * v - (z - b) * u) < tol * l) continue; R.push(x, z); a = x; b = z; }
    R.push(L[n - 2], L[n - 1]); return R;
  }
  /* un fil arrondi : de milieu en milieu */
  function filer(P, L) {
    var k, n = L.length, x, z;
    if (n > 8 && L[0] === L[n - 2] && L[1] === L[n - 1]) { x = (L[0] + L[2]) / 2; z = (L[1] + L[3]) / 2; P.moveTo(x, z); for (k = 2; k < n - 2; k += 2) P.quadraticCurveTo(L[k], L[k + 1], (L[k] + L[k + 2]) / 2, (L[k + 1] + L[k + 3]) / 2); P.quadraticCurveTo(L[0], L[1], x, z); return; }
    P.moveTo(L[0], L[1]); for (k = 2; k < n - 2; k += 2) P.quadraticCurveTo(L[k], L[k + 1], (L[k] + L[k + 2]) / 2, (L[k + 1] + L[k + 3]) / 2); P.lineTo(L[n - 2], L[n - 1]);
  }

  /* les sommets : plus hauts que tout à 180 m à la ronde, et d'au moins seize mètres quelque part sur le tour */
  function sommets(d, j0, j1, L) {                                            /* par bandes : les nœuds j0 à j1 */
    var m = d.nG, G = d.g, i, j, a, b, h, k, x, z, t, s, bas;
    for (j = j0 + 4; j < min(j1 + 4, m - 8); j += 8) for (i = 4; i < m - 8; i += 8) {
      h = -1e9; for (b = 0; b < 8; b += 2) for (a = 0; a < 8; a += 2) if (G[(j + b) * m + i + a] > h) { h = G[(j + b) * m + i + a]; x = i + a; z = j + b; }
      if (x < 12 || z < 12 || x > m - 13 || z > m - 13) continue; s = -1e9; bas = 1e9;
      for (t = 6; t <= 45 && s <= h; t += 6) for (k = 0; k < 40; k++) { a = round(x + t * cos(k * PI / 20)); b = round(z + t * sin(k * PI / 20)); if (a < 0 || b < 0 || a >= m || b >= m) continue; b = G[b * m + a]; if (b > h + 0.05) { s = 1e9; break; } if (t > 34) { if (b > s) s = b; if (b < bas) bas = b; } }
      if (s < h - 5 && bas < h - 16) L.push({ x: x * 4, z: z * 4, alt: round(h), p: h - s });
    }
  }

  /* ================================================================== 4. une carte : les données, le fond, le trait */

  var CLASSES = ['sentier', 'chemin', 'piste', 'route'];
  var TITRE = '"Fredoka Variable", Fredoka, "Nunito Variable", system-ui, sans-serif', TEXTE = '"Nunito Variable", Nunito, system-ui, sans-serif';
  /* les écritures : [police, couleur, décalage de la ligne, épaisseur du liseré] */
  var STYLES = { lieu: ['600 17px ' + TITRE, C.texte], eau: ['italic 700 17px ' + TEXTE, C.eau], pic: ['700 14px ' + TEXTE, C.cote], cote: ['700 14px ' + TEXTE, C.cote], voie: ['italic 700 14px ' + TEXTE, C.chemin], defi: ['600 17px ' + TITRE, '#8f1748'] };

  /* la suite, dès que l'écran a eu son tour. Safari arrondit une minuterie à 4 ms, et à 30 ms en économie d'énergie : un message, non */
  function ceder(f) {
    if (typeof MessageChannel !== 'function' || typeof document === 'undefined') { setTimeout(f, 0); return; }
    var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0);
  }

  function creer(o) {
    o = o || {};
    var S = o.sol, c = S && S.carte || {}, meta = c.meta || {}, X0 = S ? S.x0 : 0, Z0 = S ? S.z0 : 0, cote = S && S.cote || 2560, ici = typeof document !== 'undefined', mort = false, d = null;
    var taches = [], fait = 0, total = 1, tenu = null, demande = 0, dernier = null, pris = 0, plusLong = 0, repos = 0;
    var base = [], fins = {}, nFins = 0, blocs = [], voies = [], raides = [], noms = [], pics = [], voix = [], ponts = [], maisons = [], dehors = null, contour = null, nB = ceil(cote / 512), nK = ceil(cote / 256), compte = { sentier: 0, chemin: 0, piste: 0, route: 0 };
    var K = { avancement: 0 };

    function lire() {                                                         /* les données, sous la forme que veut le peintre */
      var r = c.relief, n, i, j, h, x, R = [0, 0], k;
      d = {}; if (r && r.h) { d.h = r.h; d.n = r.n; d.unite = r.unite; d.zero = r.zero; }
      else {                                                                  /* sol fabriqué (essais) : on le sonde */
        n = d.n = round(cote) + 1; h = d.h = new Int16Array(n * n); d.unite = 0.02; d.zero = S ? S.base(X0 + cote / 2, Z0 + cote / 2) : 0; for (j = 0; j < n; j++) for (i = 0; i < n; i++) h[j * n + i] = S ? borne((S.base(X0 + i, Z0 + j) - d.zero) / d.unite, -32000, 32000) : 0;
      }
      d.nature = c.natureSol || c.nature || null; d.nN = d.nature ? round(sqrt(d.nature.length)) : round(cote / 2) + 1;
      if (!d.nature) { d.nature = new Uint8Array(d.nN * d.nN).fill(7); if (S && S.sonde) { x = {}; for (j = 0; j < d.nN; j++) for (i = 0; i < d.nN; i++) { S.sonde(X0 + 2 * i, Z0 + 2 * j, x); d.nature[j * d.nN + i] = nb(x.t, 7); } } }
      d.arbres = c.arbres || null; d.nA = c.arbres ? round(sqrt(c.arbres.length)) : 0; d.famille = c.famille || null; d.eau = c.eau || null; d.nE = c.eau ? round(sqrt(c.eau.length)) : 0;
      d.nature1 = c.natureFine || null; d.nN1 = d.nature1 ? round(sqrt(d.nature1.length)) : 0; d.fin = r && r.fin && r.fin.e && r.fin.n === 2 * d.n - 1 ? r.fin : null;      /* la haute finesse : natures au mètre, relief à 50 cm */
      d.affleure = c.affleure || null; d.nF = c.affleure ? round(sqrt(c.affleure.length / 2)) : 0;
      d.nG = floor((d.n - 1) / 4) + 1; d.g0 = new Float32Array(d.nG * d.nG); d.g = new Float32Array(d.nG * d.nG); d.fort = 1.3;
      for (k = 0; k < d.nature.length; k += 37) if (d.nature[k] < 2) R[d.nature[k]]++; d.falaise = R[1] > R[0] ? [190, 146, 128] : [176, 167, 164];      /* le rocher a la couleur du pays */
    }

    /* ---- la fabrication, par petites tâches */
    function tache(f, poids) { taches.push({ f: f, p: poids || 1 }); total += poids || 1; }
    function travailler() {
      if (mort) return; var t0 = maintenant(), t, u;
      while (taches.length && maintenant() - t0 < TRANCHE) { t = taches.shift(); t.f(); fait += t.p; }
      u = maintenant() - t0; pris += u; if (u > plusLong) plusLong = u; K.avancement = taches.length ? min(0.99, fait / total) : 1;
      if (taches.length) ceder(travailler); else { d.g0 = null; if (tenu) { t = tenu; tenu = null; t(); } redire(); }
      if (taches.length % 9 === 0) redire();
    }
    function redire() {                                                       /* la même vue, à l'image suivante */
      if (demande || !dernier || mort) return; demande = requestAnimationFrame(function () { demande = 0; if (!mort && dernier && dernier.c.isConnected !== false) dessiner(dernier.c, dernier.v); });
    }

    function toile(l, h) { var t = document.createElement('canvas'); t.width = l; t.height = h; return t; }
    var IMG = null, PIX = null;
    function carreau(pas, i, j, t) { if (!IMG) { IMG = new ImageData(COTE, COTE); PIX = new Uint32Array(IMG.data.buffer); } peindre(d, pas, i * COTE, j * COTE, PIX); t = t || toile(COTE, COTE); t.getContext('2d').putImageData(IMG, 0, 0); return t; }

    function preparer() {
      var i, j, ordre = [], e = nB / 2 - 0.5;
      tache(lire); for (j = 0; j < 641; j += 40) (function (a) { tache(function () { arrondir(d, min(a, d.nG), min(a + 40, d.nG)); }); })(j);
      for (j = 0; j < 641; j += 80) (function (a) { tache(function () { adoucir(d, min(a, d.nG), min(a + 80, d.nG)); }); })(j);
      tache(function () {                                                     /* pays doux : relief un peu forcé ; pays raide : tel quel */
        var k, m = d.nG, s = 0, n = 0, a, b; for (k = m + 1; k < m * (m - 1) - 1; k += 23) { a = d.g[k + 1] - d.g[k - 1]; b = d.g[k + m] - d.g[k - m]; s += sqrt(a * a + b * b) / 8; n++; } d.fort = borne(0.40 / (s / n + 0.02), 0.95, 1.9);
      });
      tache(voirie, 3);
      if (ici) {
        for (j = 0; j < nB; j++) for (i = 0; i < nB; i++) ordre.push([i, j]); ordre.sort(function (p, q) { return abs(p[0] - e) + abs(p[1] - e) - abs(q[0] - e) - abs(q[1] - e); });
        ordre.forEach(function (p) { tache(function () { base[p[1] * nB + p[0]] = carreau(2, p[0], p[1]); }, 3); });
        if (document.fonts && document.fonts.load) for (i in STYLES) document.fonts.load(STYLES[i][0], 'é').then(function (f) { if (f.length) { VIG = {}; larges = {}; ax = ay = ah = 0; if (P) P.noms = null; redire(); } }, function () { return null; });
      }
      for (j = 0; j < nK; j++) for (i = 0; i < nK; i++) (function (a, b) { tache(function () { blocs[b * nK + a] = tracer(a, b); }); })(i, j);
      for (j = 0; j < 640; j += 160) (function (a) { tache(function () { sommets(d, a, a + 160, pics); }); })(j);
      tache(function () { pics.sort(function (p, q) { return q.p - p.p; }); pics.length = min(26, pics.length); });
      ceder(travailler);
    }
    function tracer(a, b) {                                                   /* un bloc de 256 m : ses courbes, ses rives */
      var B = courbes(d, a, b), f = chemin(), g = chemin(), w = chemin(), k, n = B.fines.length + B.grasses.length, e = 0; if (!f) return B;
      for (k = 0; k < B.fines.length; k++) filer(f, alleger(B.fines[k], 0.45)); for (k = 0; k < B.grasses.length; k++) filer(g, alleger(B.grasses[k], 0.45));
      for (k = 0; k < 4; k++) rives(d, 2 * a + (k & 1), 2 * b + (k >> 1), function (L) { filer(w, alleger(L, 0.3)); e++; });
      return { f: B.fines.length ? f : null, g: B.grasses.length ? g : null, w: e ? w : null, cotes: B.cotes, n: n };
    }

    /* les chemins, les maisons, les ponts, les lieux, la limite */
    function voirie() {
      var P = meta.pistes, R = c.pistes, np, k, i, L, x, z, w, p, cl, M, a, b, u, v, B;
      function voie(L, cl, nom) {
        var p = chemin(), i, j, l, h, h0, s = 0, q, der = 60, sens = 0, dx, dz, a = 0, V = { p: p, cl: cl, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9 }; if (L.length < 4) return; compte[CLASSES[cl]]++; if (p) filer(p, L);
        for (i = 0; i < L.length; i += 2) { if (L[i] < V.x0) V.x0 = L[i]; if (L[i] > V.x1) V.x1 = L[i]; if (L[i + 1] < V.z0) V.z0 = L[i + 1]; if (L[i + 1] > V.z1) V.z1 = L[i + 1]; } voies.push(V);
        /* les raidillons : un chevron tous les 80 m au plus là où l'on monte à plus de 24 % sur une douzaine de mètres, deux au-delà de 38 % ; jamais deux qui se font face dans un creux */
        h0 = S.base(X0 + L[0], Z0 + L[1]);
        for (i = 2; i < L.length; i += 2) {
          dx = L[i] - L[i - 2]; dz = L[i + 1] - L[i - 1]; q = sqrt(dx * dx + dz * dz); s += q; der += q; if (s < 12) continue; h = S.base(X0 + L[i], Z0 + L[i + 1]); q = (h - h0) / s;
          if (abs(q) > 0.24 && der > (q * sens < 0 ? 170 : 80)) {
            for (j = raides.length - 1; j >= 0; j--) if (abs(raides[j].x - L[i]) < 42 && abs(raides[j].z - L[i + 1]) < 42) break;      /* celui d'un autre chemin est tout près : un seul suffit */
            if (j < 0) { sens = q; dx = L[i] - L[a]; dz = L[i + 1] - L[a + 1]; raides.push({ x: (L[i] + L[a]) / 2, z: (L[i + 1] + L[a + 1]) / 2, a: atan2(q > 0 ? dz : -dz, q > 0 ? dx : -dx), n: abs(q) > 0.38 ? 2 : 1 }); der = 0; }
          }
          h0 = h; a = i; s = 0;
        }
        if (nom && !/^(Sentier|Chemin|Piste|Route)$/.test(nom)) nommer(L, nom, cl);
      }
      if (P && R && R.length) for (np = R.length / 3, k = 0; k < P.length; k++) { p = P[k]; L = []; for (i = 0; i < p.n; i++) L.push(R[p.debut + i] * 0.05, R[np + p.debut + i] * 0.05); cl = CLASSES.indexOf(p.classe); voie(L, cl < 0 ? 1 : cl, p.nom); }
      else if (S && S.pistes) S.pistes.forEach(function (p) { var L = [], i; for (i = 0; i < p.pts.length; i += 2) L.push(p.pts[i] - X0, p.pts[i + 1] - Z0); voie(L, p.nature === 10 ? 3 : p.largeur < 1.8 ? 0 : 1, p.nom); });
      voies.sort(function (a, b) { return a.cl - b.cl; });
      /* maisons : leurs vrais rectangles, rangés par blocs de 256 m */
      M = c.lesMurs || [];
      for (k = 0; ici && k < M.length; k++) {
        p = M[k]; w = p.cap * PI / 180; a = max(p.L, 5) / 2; b = max(p.l, 5) / 2; u = sin(w); v = -cos(w); x = p.x - X0; z = p.z - Z0; i = borne(floor(z / 256), 0, nK - 1) * nK + borne(floor(x / 256), 0, nK - 1); B = maisons[i] || (maisons[i] = chemin());      /* (u, v) : le long du grand côté */
        B.moveTo(x + u * a - v * b, z + v * a + u * b); B.lineTo(x + u * a + v * b, z + v * a - u * b); B.lineTo(x - u * a + v * b, z - v * a - u * b); B.lineTo(x - u * a - v * b, z - v * a + u * b); B.closePath();
      }
      ponts = (S && S.ponts || meta.ponts || []).map(function (p) { return { x1: p.x1 - X0, z1: p.z1 - Z0, x2: p.x2 - X0, z2: p.z2 - Z0, l: nb(p.largeur, 4) }; });
      (S && S.lieux || []).forEach(function (p) {                             /* les hauteurs et les cols disent aussi leur altitude */
        var t = /^(Col|Collet|Mont|Serre|Colle|Cime|Point|Pointe|Pic|Baisse|La Baisse|Sommet|Rocher)\b/.test(p.nom), e = /^(Lac|Mare|Rivi|Les iscles)/.test(p.nom), x = p.x - X0, z = p.z - Z0, q = null; if (x < 0 || z < 0 || x > cote || z > cote) return;
        ponts.forEach(function (b) { var u = b.x2 - b.x1, v = b.z2 - b.z1, l = sqrt(u * u + v * v) || 1; if (abs((b.x1 + b.x2) / 2 - x) + abs((b.z1 + b.z2) / 2 - z) < l) q = u > 0 ? { x: v / l, z: -u / l } : { x: -v / l, z: u / l }; });
        noms.push({ x: x, z: z, s: e ? 'eau' : 'lieu', t: p.nom, t2: t ? round(S.base(p.x, p.z)) + '\u00a0m' : '', pont: q, pt: !e && !q });
      });
      L = meta.limite; if (L && L.length > 2 && ici) {
        contour = chemin(); dehors = chemin(); dehors.rect(-10, -10, cote + 20, cote + 20);
        for (k = 0; k < L.length; k++) { x = L[k][0] - X0; z = L[k][1] - Z0; contour[k ? 'lineTo' : 'moveTo'](x, z); dehors[k ? 'lineTo' : 'moveTo'](x, z); } contour.closePath(); dehors.closePath();
      }
    }
    function nommer(L, nom, cl) {                                             /* où écrire le nom d'un chemin : ses portions droites, la meilleure d'abord */
      var n = L.length / 2, i, j, l, dx, dz, s, V = []; if (longueur(L) < 170) return;
      for (i = 0; i < n - 2; i += 3) {
        l = 0; for (j = i + 1; j < n && l < 120; j++) { dx = L[2 * j] - L[2 * j - 2]; dz = L[2 * j + 1] - L[2 * j - 1]; l += sqrt(dx * dx + dz * dz); } if (l < 115) break; j--;
        dx = L[2 * j] - L[2 * i]; dz = L[2 * j + 1] - L[2 * i + 1]; s = sqrt(dx * dx + dz * dz) / l; if (s > 0.965) V.push({ x: (L[2 * i] + L[2 * j]) / 2, z: (L[2 * i + 1] + L[2 * j + 1]) / 2, a: atan2(dz, dx), s: 'voie', t: nom, cl: cl, d: s });
      }
      V.sort(function (a, b) { return b.d - a.d; }); if (V.length) voix.push(V.slice(0, 12));
    }

    /* ================================================================== 5. les feuilles : une échelle, des carrés de 256 points, faits une fois */
    var P = null, V = null, reserve = [], nFeuilles = 0, ordres = [], eVu = 0, calme = false, tCalme = 0, heure = 0;      /* P : l'échelle présente ; V : la précédente, dessous, le temps que P soit prête */
    function planche(e, q) { var N = round(COTE * q), G = { e: e, q: q, N: N, m: COTE * e, k: N / (COTE * e), t: {}, noms: null, fin: 0, mx: 0, mz: 0 }; G.fin = G.k > 2.6 && d.fin ? 0.5 : G.k > 1.2 ? 1 : 0; return G; }      /* fin : mètres par point de la peinture fine, 0 : le fond large suffit */
    function rendreFins() { for (var k in fins) fins[k].t.width = 0; fins = {}; nFins = 0; }
    function rendreFeuilles(G) { for (var k in G.t) reserve.push(G.t[k].t); G.t = {}; }
    function neuve(N) {                                                       /* un canevas : de la réserve, tout neuf, ou le moins utile */
      var t = reserve.pop(), k, v = null, u = heure; if (!t && nFeuilles >= FEUILLES) { if (V) { rendreFeuilles(V); V = null; t = reserve.pop(); } else { for (k in P.t) if (P.t[k].u < u) { u = P.t[k].u; v = k; } if (v !== null) { t = P.t[v].t; delete P.t[v]; } } }
      if (!t) { t = toile(N, N); nFeuilles++; } else if (t.width !== N) t.width = t.height = N; return t;
    }
    function carreauFin(pas, i, j, faire) {
      var k = (pas < 1 ? 1e4 : 0) + j * 100 + i, f = fins[k], q, v = null, u = 1e9; if (f) { f.u = heure; return f.t; } if (!faire) return null;
      if (nFins >= FINS) { for (q in fins) if (fins[q].u < u) { u = fins[q].u; v = q; } f = fins[v].t; delete fins[v]; } else nFins++;
      fins[k] = { t: carreau(pas, i, j, f || null), u: heure }; return fins[k].t;
    }

    /* le trait d'une feuille : (i, j) son rang ; net : avec la peinture fine */
    function tirer(G, i, j, t, net) {
      var p = t.getContext('2d'), N = G.N, k = G.k, e = G.e, F = COTE * G.fin, dx = -i * N, dy = -j * N, x0 = i * G.m, z0 = j * G.m, x1 = x0 + G.m, z1 = z0 + G.m, a, b, n, v, r, g, w, u, s, h, f, L = 256, m = 12 * e, a0 = max(0, floor((x0 - m) / L)), b0 = max(0, floor((z0 - m) / L)), a1 = min(nK - 1, floor((x1 + m) / L)), b1 = min(nK - 1, floor((z1 + m) / L));
      p.setTransform(1, 0, 0, 1, 0, 0); p.globalAlpha = 1; p.fillStyle = C.papier; p.fillRect(0, 0, N, N); p.imageSmoothingEnabled = true; if (k < 0.45) p.imageSmoothingQuality = 'high';
      function poser(t, a, b, c) { var x = round(a * c * k), y = round(b * c * k); if (t) p.drawImage(t, x + dx, y + dy, round((a + 1) * c * k) - x, round((b + 1) * c * k) - y); }
      for (b = floor(max(0, z0) / 512); b < nB && b * 512 < z1; b++) for (a = floor(max(0, x0) / 512); a < nB && a * 512 < x1; a++) poser(base[b * nB + a], a, b, 512);
      if (net && F) for (b = floor(max(0, z0) / F); b * F < min(z1, cote); b++) for (a = floor(max(0, x0) / F); a * F < min(x1, cote); a++) poser(carreauFin(G.fin, a, b, false), a, b, F);
      p.setTransform(k, 0, 0, k, dx, dy); p.lineJoin = 'round'; p.lineCap = 'butt';
      function chaque(quoi, champ) { for (b = b0; b <= b1; b++) for (a = a0; a <= a1; a++) { n = quoi[b * nK + a]; if (n && champ) n = n[champ]; if (n) p.stroke(n); } }
      p.strokeStyle = C.rive; p.lineWidth = (e > 3 ? 0.9 : 1.3) * e; chaque(blocs, 'w');
      p.strokeStyle = C.courbe; p.globalAlpha = 0.60 * (1 - 0.6 * lisse(2.4, 6, e)); p.lineWidth = (e < 1 ? 0.95 : 0.8) * e; chaque(blocs, 'f');
      p.strokeStyle = C.maitresse; p.globalAlpha = 0.78; p.lineWidth = (e > 3.4 ? 1.1 : 1.6) * e; chaque(blocs, 'g'); p.globalAlpha = 1;
      if (dehors) { p.fillStyle = C.dehors; p.fill(dehors, 'evenodd'); }
      /* les chemins : d'abord tous les liserés, puis tous les cœurs, du sentier à la route : les carrefours restent ouverts */
      f = e > 3.2 ? 0.78 : e < 0.8 ? 1.25 : 1; w = f * e; r = [];
      for (n = 0; n < voies.length; n++) { v = voies[n]; if (v.p && v.x1 > x0 - m && v.x0 < x1 + m && v.z1 > z0 - m && v.z0 < z1 + m) r.push(v); }
      function passe(cl, coul, l) { p.strokeStyle = coul; p.lineWidth = l; for (n = 0; n < r.length; n++) if (r[n].cl === cl) p.stroke(r[n].p); }
      p.lineCap = 'round'; passe(0, C.clair, 3.4 * w); passe(1, C.clair, 4 * w); passe(2, C.bord, max(4.4 * w, 5)); passe(3, C.bord, max(5.8 * w, 6.2));
      p.lineCap = 'butt'; p.setLineDash([5.5 * w, 3.2 * w]); passe(0, C.chemin, 1.5 * w); p.setLineDash([]); p.lineCap = 'round'; passe(1, C.chemin, 2 * w); passe(2, C.piste, max(2.6 * w, 5 - 1.8 * w)); passe(3, C.route, max(3.8 * w, 6.2 - 2 * w));
      p.fillStyle = C.maison; p.strokeStyle = C.maisonBord; p.lineWidth = 0.9 * e; for (b = max(0, b0 - 1); b <= b1; b++) for (a = max(0, a0 - 1); a <= a1; a++) if ((n = maisons[b * nK + a])) { p.fill(n); if (e < 1.6) p.stroke(n); }
      p.lineCap = 'butt'; for (n = 0; n < ponts.length; n++) { v = ponts[n]; p.beginPath(); p.moveTo(v.x1, v.z1); p.lineTo(v.x2, v.z2); p.strokeStyle = C.texte; p.lineWidth = max(v.l + 3.4 * e, 9 * e); p.stroke(); p.strokeStyle = C.route; p.lineWidth = max(v.l, 5.6 * e); p.stroke(); }      /* un pont : la chaussée entre deux traits */
      if (contour) { p.strokeStyle = C.limite; p.lineWidth = 1.7 * e; p.setLineDash([9 * e, 5 * e]); p.globalAlpha = 0.75; p.stroke(contour); p.setLineDash([]); p.globalAlpha = 1; }
      p.strokeStyle = C.cadre; p.lineWidth = 2.4 * e; p.strokeRect(0, 0, cote, cote);
      if (e < 2.7) {                                                          /* les chevrons, la pointe vers le haut de la côte */
        g = (e < 1 ? 5.4 : 4.4) * e; p.lineCap = 'round'; p.strokeStyle = C.texte; p.lineWidth = 1.7 * e; p.beginPath();
        for (n = 0; n < raides.length; n++) { v = raides[n]; if (v.x < x0 - m || v.x > x1 + m || v.z < z0 - m || v.z > z1 + m) continue; u = cos(v.a); s = sin(v.a); for (h = 0; h < v.n; h++) { a = g * 0.55 - h * 3.6 * e; b = a - g * 0.8; p.moveTo(v.x + u * b - s * g, v.z + s * b + u * g); p.lineTo(v.x + u * a, v.z + s * a); p.lineTo(v.x + u * b + s * g, v.z + s * b - u * g); } }
        p.stroke();
      }
      return t;
    }

    /* fait avancer les feuilles commandées, la plus proche du centre d'abord : le trait partout, puis la peinture fine ; rend le nombre de celles qui restent */
    function avancer(G) {
      var t0 = maintenant(), n = 0, q, f, a, b, x0, z0, reste = 0, F = COTE * G.fin;
      ordres.sort(function (p, q) { return p.r - q.r; });
      for (q = 0; q < ordres.length; q++) {
        f = ordres[q]; if (n > 2 || n && maintenant() - t0 > 5) { reste++; continue; }
        if (!f.t) { f.t = neuve(G.N); G.t[f.c] = f; tirer(G, f.i, f.j, f.t, false); f.net = !G.fin; n++; if (G.fin) reste++; continue; }
        x0 = f.i * G.m; z0 = f.j * G.m; f.net = true;                         /* ses carreaux fins, un par un, puis la feuille d'un coup */
        for (b = floor(max(0, z0) / F); f.net && b * F < min(z0 + G.m, cote); b++) for (a = floor(max(0, x0) / F); f.net && a * F < min(x0 + G.m, cote); a++) if (!carreauFin(G.fin, a, b, false)) { if (n && maintenant() - t0 > 5) f.net = false; else { carreauFin(G.fin, a, b, true); n++; } }
        if (f.net) { tirer(G, f.i, f.j, f.t, true); n++; } else reste++;
      }
      return reste;
    }
    /* pose les feuilles d'une planche sous (dx, dy) : le coin de la carte, en vrais points ; s : vrais points par mètre */
    function etaler(p, G, dx, dy, s, l, h, commander) {
      var r = s / G.k, c = G.N * r, u = abs(r - 1) < 1e-6, m = commander ? 70 : 0, i, j, f, k, a0 = max(0, floor((-dx - m) / c)), b0 = max(0, floor((-dy - m) / c)), a1 = min(ceil(cote / G.m) - 1, floor((l + m - dx) / c)), b1 = min(ceil(cote / G.m) - 1, floor((h + m - dy) / c)), manque = 0;
      if (u) { dx = round(dx); dy = round(dy); c = G.N; } p.imageSmoothingEnabled = !u;
      for (j = b0; j <= b1; j++) for (i = a0; i <= a1; i++) {
        k = j * 1000 + i; f = G.t[k]; if (f) { f.u = heure; p.drawImage(f.t, dx + i * c, dy + j * c, c, c); } else manque++;
        if (commander && (!f || !f.net)) { f = f || { c: k, i: i, j: j, t: null, net: false, u: heure }; f.r = abs((i + 0.5) * c + dx - l / 2) + abs((j + 0.5) * c + dy - h / 2) + (f.t ? 1e5 : 0); ordres.push(f); }
      }
      return manque;
    }

    /* ================================================================== 6. les écritures : posées une fois par échelle, gardées en petites images */
    var ATLAS = 1024, atlas = null, ax = 0, ay = 0, ah = 0, VIG = {}, larges = {}, plume = null;
    function mesurer(s, t) { var k = s + t; if (larges[k]) return larges[k]; if (!plume) plume = toile(1, 1).getContext('2d'); plume.font = STYLES[s][0]; return (larges[k] = plume.measureText(t).width); }
    function dimension(n) { n.l = mesurer(n.s, n.t) + 9 + (n.s === 'pic' ? 15 : 0); n.h = n.s === 'lieu' || n.s === 'eau' || n.s === 'defi' ? 25 : 21; if (n.t2) { n.h += 15; n.l = max(n.l, mesurer('pic', n.t2) + 8); } }
    function vignette(n, q) {                                                 /* l'écriture n, avec son liseré clair, dans la grande image */
      var c = n.s + n.t, v = VIG[c], p, w = ceil(n.l * q), h = ceil(n.h * q), y; if (v && v.q === q) return v;
      if (!atlas) atlas = toile(ATLAS, ATLAS); p = atlas.getContext('2d'); if (ax + w > ATLAS) { ax = 0; ay += ah; ah = 0; } if (ay + h > ATLAS) { VIG = {}; ax = ay = ah = 0; } if (!ax && !ay) p.clearRect(0, 0, ATLAS, ATLAS);
      v = VIG[c] = { x: ax, y: ay, w: w, h: h, q: q }; ax += w; ah = max(ah, h); p.setTransform(q, 0, 0, q, v.x, v.y); p.lineJoin = 'round'; p.textBaseline = 'middle'; p.textAlign = 'center';
      function ecrire(t, s, x, y) { p.font = STYLES[s][0]; p.strokeStyle = C.halo; p.lineWidth = s === 'cote' ? 4.4 : 3.8; p.strokeText(t, x, y); p.fillStyle = STYLES[s][1]; p.fillText(t, x, y); }
      y = n.t2 ? 12.5 : n.h / 2;
      if (n.s === 'pic') { p.beginPath(); p.moveTo(8.5, y - 6); p.lineTo(13.9, y + 3.6); p.lineTo(3.1, y + 3.6); p.closePath(); p.strokeStyle = C.halo; p.lineWidth = 3; p.stroke(); p.fillStyle = C.cote; p.fill(); ecrire(n.t, 'pic', n.l / 2 + 7.5, y + 0.8); }
      else { ecrire(n.t, n.s, n.l / 2, y + 0.8); if (n.t2) ecrire(n.t2, 'pic', n.l / 2, y + 16); }
      return v;
    }
    /* qui passe avant qui : les lieux, les sommets, les chemins, puis les altitudes des courbes ; une écriture ne se pose jamais sur une autre */
    function placer(e) {
      var R = [], n, i, j, x, y, w, h, t, u, k = 1 / e, B, O = [];
      function libre(x, y, l, h, m) { for (var q = 0; q < O.length; q += 4) if (x - l - m < O[q + 2] && x + l + m > O[q] && y - h - m < O[q + 3] && y + h + m > O[q + 1]) return false; O.push(x - l, y - h, x + l, y + h); return true; }
      function poser(n, dx, dy, a) { R.push({ n: n, x: n.x, z: n.z, dx: dx, dy: dy, a: a }); }
      function autour(n, d) {                                                 /* au-dessus du point, dessous, à droite, à gauche ; d : ce que le point prend de place */
        var w = n.l / 2 - 3, h = n.h / 2 - 3, x = n.x * k, y = n.z * k, t = d ? h + d + 2 : 0, u = w + d + 5;
        if (y - t > h && libre(x, y - t, w, h, 0)) poser(n, 0, -t, 0); else if (y + t < cote * k - h && libre(x, y + t, w, h, 0)) poser(n, 0, t, 0); else if (libre(x + u, y, w, h, 0)) poser(n, u, 0, 0); else if (libre(x - u, y, w, h, 0)) poser(n, -u, 0, 0);
      }
      for (i = 0; i < defis.length; i++) { x = defis[i].x * k; y = defis[i].z * k; O.push(x - 11, y - 11, x + 11, y + 11); }
      if (moi) { x = moi.x * k; y = moi.z * k; O.push(x - 15, y - 15, x + 15, y + 15); }
      for (i = 0; i < noms.length; i++) if (noms[i].pt) { x = noms[i].x * k; y = noms[i].z * k; O.push(x - 4, y - 4, x + 4, y + 4); }
      for (i = 0; i < noms.length; i++) {
        n = noms[i]; dimension(n); w = n.l / 2 - 3; h = n.h / 2 - 3; x = n.x * k; y = n.z * k; t = n.pt ? 4 : 0;
        if (n.pont) { t = w * abs(n.pont.x) + h * abs(n.pont.z) + 11; if (libre(x + n.pont.x * t, y + n.pont.z * t, w, h, 0)) { poser(n, n.pont.x * t, n.pont.z * t, 0); continue; } t = 0; }      /* à côté de son pont, jamais dessus */
        for (j = 0; j < defis.length; j++) if (abs(defis[j].x * k - x) < 14 && abs(defis[j].z * k - y) < 14) t = tour(defis[j], k);      /* un franchissement est au même endroit : on s'écarte de son losange */
        autour(n, t);
      }
      if (e < 1.35) for (i = 0; i < defis.length; i++) { n = defis[i]; dimension(n); autour(n, tour(n, k)); }      /* de près, chaque franchissement dit son nom */
      for (i = 0; i < pics.length; i++) { n = pics[i]; n.s = 'pic'; n.t = String(n.alt); dimension(n); if (libre(n.x * k + n.l / 2 - 8, n.z * k, n.l / 2 - 2, 9, 2)) poser(n, n.l / 2 - 8.5, 1, 0); }
      if (e < 1.75) for (i = 0; i < voix.length; i++) for (j = 0; j < voix[i].length; j++) {
        n = voix[i][j]; if (e > 1.15 && n.cl < 2) break; dimension(n); if (n.l * e > 175) break; t = droit(n.a); u = 12 + max(0, 3 * k - 4); x = n.x * k + sin(t) * u; y = n.z * k - cos(t) * u; if (!libre(x, y, abs(cos(t)) * n.l / 2 + 6, abs(sin(t)) * n.l / 2 + 6, 0)) continue; poser(n, sin(t) * u, -cos(t) * u, t); break;
      }
      if (e < 4.2) for (j = 0; j < nK; j++) for (i = 0; i < nK; i++) {
        B = blocs[j * nK + i]; if (!B || e > 1.5 && (i + 2 * j) % (e > 2.6 ? 5 : 3)) continue;
        for (x = 0; x < B.cotes.length; x++) { n = B.cotes[x]; if (e > 0.9 && n.alt % 100 && x) continue; n.s = 'cote'; n.t = String(n.alt); dimension(n); if (!libre(n.x * k, n.z * k, 18, 18, 42)) continue; poser(n, 0, 0, droit(n.a)); }
      }
      return R;
    }
    function tour(n, k) { var d = nb(n.defi.r, 0) * k; return d > 16 && d < 90 ? d + 3 : 13; }      /* la place que prend un franchissement : son losange, ou le cercle de ce qu'il faut traverser */
    function droit(a) { return a > PI / 2 ? a - PI : a < -PI / 2 ? a + PI : a; }      /* jamais la tête en bas */
    function ecrire(p, G, ox, oy, k, q, l, h) {
      if (G.noms && moi && abs(moi.x - G.mx) + abs(moi.z - G.mz) > 24 * G.e) G.noms = null; if (!G.noms && moi) { G.mx = moi.x; G.mz = moi.z; }
      var R = G.noms || (G.noms = placer(G.e)), i, r, n, x, y, v, w, t, a;
      for (i = 0; i < R.length; i++) {
        r = R[i]; n = r.n; if (n.defi && n.defi === muet) continue; x = ox + r.x * k; y = oy + r.z * k; if (x < -130 || y < -60 || x > l + 130 || y > h + 60) continue;
        v = vignette(n, q); w = v.w / q; t = v.h / q; a = r.a ? jour(x + r.dx, y + r.dy, w / 2, w / 2) : jour(x + r.dx, y + r.dy, w / 2 - 3, t / 2 - 3); if (a <= 0) continue; if (a < 1) p.globalAlpha = a;
        if (n.pt) { p.beginPath(); p.arc(x, y, 3.6, 0, 6.3); p.fillStyle = C.halo; p.fill(); p.beginPath(); p.arc(x, y, 2.6, 0, 6.3); p.fillStyle = C.texte; p.fill(); } x += r.dx; y += r.dy;
        if (r.a) { p.translate(x, y); p.rotate(r.a); p.drawImage(atlas, v.x, v.y, v.w, v.h, -w / 2, -t / 2, w, t); p.rotate(-r.a); p.translate(-x, -y); } else p.drawImage(atlas, v.x, v.y, v.w, v.h, round((x - w / 2) * q) / q, round((y - t / 2) * q) / q, w, t);
        if (a < 1) p.globalAlpha = 1;
      }
    }
    /* l'échelle, et le compte au-dessus d'elle, sont posés sur la carte : un nom qui glisse vers eux s'efface avant d'être coupé (1 : au large ; 0 : il les touche) */
    var coin = { g: 0, d: 0, h: 0, b: 0, d2: 0, h2: 0 }, lCompte = 130;
    function situer(h, m, e) { var i = 0; while (i < PAS.length - 1 && PAS[i + 1] / e < 132) i++; coin.g = 8 + nb(m.g, 0); coin.d = coin.g + PAS[i] / e + 66; coin.b = h - 5 - nb(m.b, 0); coin.h = coin.b - 38; coin.d2 = defis.length ? coin.g + lCompte : 0; coin.h2 = coin.h - 44; return i; }
    function jour(x, y, u, v) {
      var a = max(coin.g - x - u, x - u - coin.d, coin.h - y - v, y - v - coin.b), b = coin.d2 ? max(coin.g - x - u, x - u - coin.d2, coin.h2 - y - v, y - v - coin.h) : 1e9; return borne(min(a, b) / 9, 0, 1);
    }

    /* ================================================================== 7. le dessin d'une vue */
    function densite(canevas, vue) { return nb(vue.densite, canevas.clientWidth ? canevas.width / canevas.clientWidth : 1) || 1; }
    function dessiner(canevas, vue) {
      if (mort || !canevas || !vue || !canevas.width) return false;
      var p = canevas.getContext('2d'), q = densite(canevas, vue), W = canevas.width, H = canevas.height, l = W / q, h = H / q, e = borne(nb(vue.echelle, 2), 0.1, 40), k = 1 / e, s = q / e, ox = l / 2 - (nb(vue.x, X0 + cote / 2) - X0) * k, oy = h / 2 - (nb(vue.z, Z0 + cote / 2) - Z0) * k, dx = ox * q, dy = oy * q, i, j, x, y, manque = 0, reste = 0, m = vue.marges || VIDE;
      if (!dernier) dernier = { c: null, v: null }; dernier.c = canevas; dernier.v = vue; heure++; veiller(); recenser(vue);
      p.setTransform(1, 0, 0, 1, 0, 0); p.globalAlpha = 1; p.fillStyle = C.papier; p.fillRect(0, 0, W, H); p.lineJoin = 'round'; p.imageSmoothingEnabled = true;
      function fond() { for (j = 0; j < nB; j++) for (i = 0; i < nB; i++) if (base[j * nB + i]) { x = round(dx + i * 512 * s); y = round(dy + j * 512 * s); if (x < W && y < H && x + 512 * s > 0 && y + 512 * s > 0) p.drawImage(base[j * nB + i], x, y, round(dx + (i + 1) * 512 * s) - x, round(dy + (j + 1) * 512 * s) - y); } }
      if (taches.length) {                                                    /* le fond se prépare : ce qui est prêt, et les chemins */
        fond(); p.setTransform(s, 0, 0, s, dx, dy); p.lineCap = 'round'; for (j = 0; j < 2; j++) for (i = 0; i < voies.length; i++) { x = voies[i].cl; if (voies[i].p && (j || x > 1)) { p.strokeStyle = j ? [C.chemin, C.chemin, C.piste, C.route][x] : C.bord; p.lineWidth = ([1.5, 2, 2.6, 3.8][x] + (j ? 0 : 1.9)) * e; p.stroke(voies[i].p); } }
      } else {
        /* à une nouvelle échelle, les feuilles s'étirent le temps du geste ; on en refait quand il se pose, ou quand elles sont trop loin du compte */
        if (e !== eVu) { eVu = e; clearTimeout(tCalme); calme = false; if (P && abs(e / P.e - 1) > 1e-6) tCalme = setTimeout(function () { calme = true; redire(); }, 110); }
        if (!P || P.q !== q || calme && abs(e / P.e - 1) > 1e-6 || e > P.e * 1.4 || e < P.e * 0.6) {
          if (P) { for (i in P.t) manque++; if (P.q === q && manque > 3) { if (V) rendreFeuilles(V); V = P; } else rendreFeuilles(P); } P = planche(e, q); calme = false;
        }
        ordres.length = 0; i = W; j = H; manque = 0;
        etalerSous(p, dx, dy, s, W, H, fond);
        manque = etaler(p, P, dx, dy, s, W, H, true);
        if (ordres.length) { reste = avancer(P); etaler(p, P, dx, dy, s, W, H, false); }
        if (!manque && V) { rendreFeuilles(V); V = null; }
        reste += abs(e / P.e - 1) > 1e-6 ? 1 : 0; if (reste && ordres.length) redire();
      }
      p.setTransform(q, 0, 0, q, 0, 0); p.lineCap = 'round'; p.lineJoin = 'round'; p.imageSmoothingEnabled = true;
      parcours(p, vue, ox, oy, k, s, dx, dy, q, e); situer(h, m, e); if (P && !taches.length) ecrire(p, P, ox, oy, k, q, l, h);
      echelle(p, l, h, m, e); reperes(p, vue, ox, oy, k, l, h, m);
      return !reste && !taches.length;
    }
    /* sous les feuilles qui manquent : celles d'avant, étirées ; et dessous encore, le fond large */
    function etalerSous(p, dx, dy, s, W, H, fond) {
      var c = P.N * s / P.k, i, j, a0 = max(0, floor(-dx / c)), b0 = max(0, floor(-dy / c)), a1 = min(ceil(cote / P.m) - 1, floor((W - dx) / c)), b1 = min(ceil(cote / P.m) - 1, floor((H - dy) / c));
      for (j = b0; j <= b1; j++) for (i = a0; i <= a1; i++) if (!P.t[j * 1000 + i]) { fond(); if (V) etaler(p, V, dx, dy, s, W, H, false); return; }
    }
    function veiller() { if (repos) return; repos = setTimeout(function () { repos = 0; if (mort) return; if (dernier && dernier.c && dernier.c.isConnected === false) reposer(); else { rendreFins(); veiller(); } }, 12000); }

    /* le tracé de la mission et le chemin parcouru */
    var filLigne = null;
    function relever(L, n0, n1, pas) {                                        /* une suite de points, de quelque façon qu'elle soit rangée → un chemin, en mètres */
      var f = chemin(), x = L.x, z = L.z, i, o = !x && typeof L[0] === 'object', j; for (i = n0; i < n1; i += pas) { if (i + pas >= n1) i = n1 - 1; j = i > n0 ? 'lineTo' : 'moveTo'; if (x) f[j](x[i] - X0, z[i] - Z0); else if (o) f[j](L[i].x - X0, L[i].z - Z0); else f[j](L[2 * i] - X0, L[2 * i + 1] - Z0); if (i === n1 - 1) break; } return f;
    }
    function combien(L, n) { return !L ? 0 : L.x ? nb(L.n, L.x.length) : typeof L[0] === 'object' ? L.length : floor(nb(n, L.length) / 2); }
    function parcours(p, vue, ox, oy, k, s, dx, dy, q, e) {
      var L = vue.ligne, n = combien(L), a = borne(floor(nb(vue.avance, 0)), 0, max(0, n - 2)), pas = 3;
      p.setTransform(s, 0, 0, s, dx, dy);
      if (n > 1) {
        if (!filLigne || filLigne.L !== L || filLigne.n !== n || abs(filLigne.a - a) > 4) filLigne = { L: L, n: n, a: a, avant: a > 3 ? relever(L, 0, a + 1, pas) : null, f: relever(L, a, n, pas) };
        p.lineWidth = 7 * e; if (filLigne.avant) { p.strokeStyle = 'rgba(120, 110, 130, .35)'; p.stroke(filLigne.avant); } p.strokeStyle = C.ligne; p.stroke(filLigne.f);
      }
      L = vue.trace; n = combien(L, vue.nTrace); if (n > 1) { a = relever(L, 0, n, 1); p.strokeStyle = 'rgba(255, 255, 255, .85)'; p.lineWidth = 5 * e; p.stroke(a); p.strokeStyle = C.trace; p.lineWidth = 2.6 * e; p.stroke(a); }
      p.setTransform(q, 0, 0, q, 0, 0);
    }

    function rond(p, x, y, r, coul) { p.beginPath(); p.arc(x, y, r, 0, 6.3); p.fillStyle = coul; p.fill(); }
    function liserer(p, t, x, y, coul) { p.lineJoin = 'round'; p.strokeStyle = C.halo; p.lineWidth = 4; p.strokeText(t, x, y); p.fillStyle = coul; p.fillText(t, x, y); }
    function fleche(p, x, y, cap, r, coul) {                                  /* un véhicule : une pointe dans son cap */
      p.translate(x, y); p.rotate(cap * PI / 180); p.beginPath(); p.moveTo(0, -r * 1.15); p.lineTo(r * 0.82, r * 0.85); p.lineTo(0, r * 0.45); p.lineTo(-r * 0.82, r * 0.85); p.closePath();
      p.strokeStyle = 'rgba(30, 20, 25, .45)'; p.lineWidth = 7; p.stroke(); p.strokeStyle = '#fff'; p.lineWidth = 4.6; p.stroke(); p.fillStyle = coul; p.fill(); p.rotate(-cap * PI / 180); p.translate(-x, -y);
    }
    function distance(m) { return m < 995 ? round(m / 5) * 5 + '\u00a0m' : (m / 1000).toFixed(1).replace('.', ',') + '\u00a0km'; }
    /* où finit la vue, à droite, pour ce dont le dessus est à cette hauteur : les boutons ne cachent que leur coin */
    function aDroite(m, l, haut) { var d = nb(m.d, 0); return l - (m.coin > 0 && haut > m.coin ? min(d, nb(m.g, 0)) : d); }
    /* hors de la vue : une pointe au bord, dans la bonne direction, et la distance */
    var BORDS = [], bordX = 0, bordY = 0;                                     /* les pastilles des autres joueurs, dans ce dessin-ci : deux qui tomberaient au même endroit se rangent côte à côte */
    function auBord(p, x, y, l, h, m, coul, dist, nom) {
      var g = 28 + nb(m.g, 0), dr = aDroite(m, l, h) - 28, ha = 28 + nb(m.h, 0), ba = h - 28 - nb(m.b, 0), cx = (g + dr) / 2, cy = (ha + ba) / 2, a, s, i, j, u, v, a_, cote; if (x >= g - 16 && x <= aDroite(m, l, y - 18) - 12 && y >= ha - 4 && y <= ba + 16) return false;
      a = atan2(y - cy, x - cx); s = min(abs(x - cx) > 1 ? (dr - g) / 2 / abs(x - cx) : 1e9, abs(y - cy) > 1 ? (ba - ha) / 2 / abs(y - cy) : 1e9); x = cx + (x - cx) * s; y = cy + (y - cy) * s; dr = aDroite(m, l, y - 18) - 28; x = min(x, dr); cote = x > dr - 40 ? -1 : x < g + 40 ? 1 : 0;
      if (nom) {                                                              /* à sa place ; sinon un cran d'un côté, un cran de l'autre, deux crans… le long du bord */
        for (i = 0; i < 11; i++) {
          s = (i + 1 >> 1) * (i % 2 ? 1 : -1); v = y + (cote ? 34 * s : 0); a_ = aDroite(m, l, v - 18) - 28; u = cote < 0 ? x + a_ - dr : x + (cote ? 0 : 120 * s); if (u < g - 1 || u > a_ + 1 || v < ha - 1 || v > ba + 1) continue;
          for (j = 0; j < BORDS.length && !(abs(BORDS[j] - u) < (cote ? 34 : 120) && abs(BORDS[j + 1] - v) < 34); j += 2); if (j >= BORDS.length) { x = u; y = v; break; }
        }
        BORDS.push(x, y);
      }
      bordX = x; bordY = y;
      rond(p, x, y, 16, '#fff'); rond(p, x, y, 13.5, coul); p.translate(x, y); p.rotate(a); p.beginPath(); p.moveTo(9.5, 0); p.lineTo(-6, 6.2); p.lineTo(-2.6, 0); p.lineTo(-6, -6.2); p.closePath(); p.fillStyle = '#fff'; p.fill(); p.rotate(-a); p.translate(-x, -y);
      if (dist >= 0) { p.font = '700 15px ' + TEXTE; p.textAlign = cote < 0 ? 'right' : cote ? 'left' : 'center'; p.textBaseline = 'middle'; liserer(p, (nom ? nom + '  ' : '') + distance(dist), x + cote * 22, y + (cote ? 0 : y > cy ? -26 : 26), C.texte); }
      return true;
    }
    /* les autres joueurs : une pointe à sa couleur, son nom dessous. Tout près l’un de l’autre, leurs noms se rangent en colonne à côté du groupe, au lieu de se couvrir ; hors de la vue, une pastille au bord, son nom et sa distance. moi : notre véhicule, s’il est dit */
    var AX_ = [], AY_ = [], GR = [];
    function prenom(p, t, x, y) {                                             /* sur un petit fond clair : au départ, tout le monde est devant le nom du hameau */
      var w = p.measureText(t).width + 10, g = x - (p.textAlign === 'center' ? w / 2 : p.textAlign === 'right' ? w - 5 : 5); if (!t) return;
      p.fillStyle = C.halo; p.beginPath(); if (p.roundRect) p.roundRect(g, y - 8.5, w, 17, 7); else p.rect(g, y - 8.5, w, 17); p.fill(); liserer(p, t, x, y, C.texte);
    }
    function lesAutres(p, A, ox, oy, k, l, h, m, moi) {
      var i, j, g, n, u, v, s; BORDS.length = 0;
      for (i = 0; i < A.length; i++) {
        g = A[i]; AX_[i] = 1e9; if (!g) continue; u = ox + (g.x - X0) * k; v = oy + (g.z - Z0) * k; s = moi ? sqrt((g.x - moi.x) * (g.x - moi.x) + (g.z - moi.z) * (g.z - moi.z)) : sqrt((u - l / 2) * (u - l / 2) + (v - h / 2) * (v - h / 2)) / k;
        if (g.bord = auBord(p, u, v, l, h, m, g.couleur || C.attente, s, String(g.nom || '').slice(0, 14))) { g.bx = (bordX - ox) / k + X0; g.bz = (bordY - oy) / k + Z0; continue; }
        AX_[i] = u; AY_[i] = v; fleche(p, u, v, nb(g.cap, 0), 10, g.couleur || C.attente);
      }
      p.font = '700 14px ' + TEXTE; p.textBaseline = 'middle';
      for (i = 0; i < A.length; i++) {
        if (AX_[i] > 1e8) continue; GR.length = 0; for (j = i, u = AX_[i], v = AY_[i], s = 0; j < A.length; j++) if (abs(AX_[j] - u) < 44 && abs(AY_[j] - v) < 28) { GR.push(j); s += AY_[j]; }
        n = GR.length; s /= n; for (j = 0; j < n; j++) AX_[GR[j]] = 1e9; if (n === 1) { p.textAlign = 'center'; prenom(p, String(A[i].nom || '').slice(0, 14), u, v + 24); continue; }
        GR.sort(function (a, b) { return AY_[a] - AY_[b]; }); s = max(26 + nb(m.h, 0), min(h - 20 - nb(m.b, 0) - (n - 1) * 17, s - (n - 1) * 8.5)); g = u > l - nb(m.d, 0) - 120 ? -1 : 1; p.textAlign = g < 0 ? 'right' : 'left';
        for (j = 0; j < n; j++) { rond(p, u + g * 27, s + j * 17, 5.6, '#fff'); rond(p, u + g * 27, s + j * 17, 4, A[GR[j]].couleur || C.attente); prenom(p, String(A[GR[j]].nom || '').slice(0, 14), u + g * 36, s + j * 17 + 0.5); }
      }
    }
    function epingle(p, x, y, coul, r) {                                      /* une épingle plantée : la pointe est l'endroit */
      p.beginPath(); p.ellipse(x, y, r * 0.55, r * 0.22, 0, 0, 6.3); p.fillStyle = 'rgba(30, 20, 40, .28)'; p.fill();
      p.beginPath(); p.moveTo(x, y); p.bezierCurveTo(x - r * 0.25, y - r * 0.9, x - r, y - r * 1.15, x - r, y - r * 1.95); p.arc(x, y - r * 1.95, r, PI, 0); p.bezierCurveTo(x + r, y - r * 1.15, x + r * 0.25, y - r * 0.9, x, y); p.closePath();
      p.strokeStyle = '#fff'; p.lineWidth = 4.4; p.stroke(); p.fillStyle = coul; p.fill(); rond(p, x, y - r * 1.95, r * 0.42, '#fff');
    }
    function reperes(p, vue, ox, oy, k, l, h, m) {
      var L = endroits && defisDe === endroits ? null : vue.portes, i, g, x, y, v = vue.vehicule || (typeof vue.cap === 'number' ? vue : null), A = vue.autres, c = vue.cible, r = vue.repere, der = -1, vx = 0, vz = 0, choisi = null, b;
      p.textAlign = 'center'; p.textBaseline = 'middle'; if (v) { vx = nb(v.x, 0) - X0; vz = nb(v.z, 0) - Z0; }
      for (i = 0; i < defis.length; i++) { g = defis[i]; if (c && abs(g.x + X0 - c.x) + abs(g.z + Z0 - c.z) < 3) choisi = g; }
      for (i = 0; i < defis.length; i++) { g = defis[i]; x = ox + g.x * k; y = oy + g.z * k; if (g !== choisi && x > -14 && y > -14 && x < l + 14 && y < h + 14) franchissement(p, g.defi, x, y, k, false); }
      for (i = L ? L.length - 1 : -1; i >= -1; i--) {                         /* la dernière d'abord ; la prochaine par-dessus toutes */
        if (i < 0) { if (der < 0) break; g = L[der]; } else { g = L[i]; if (!g) continue; if (g.etat === 'prochaine' && der < 0) { der = i; continue; } }
        x = ox + (g.x - X0) * k; y = oy + (g.z - Z0) * k; if (x > -30 && y > -30 && x < l + 30 && y < h + 30) passage(p, g, x, y, k, i < 0 ? der : i);
      }
      if (r && !(c && abs(r.x - c.x) + abs(r.z - c.z) < 1)) epingle(p, ox + (r.x - X0) * k, oy + (r.z - Z0) * k, C.trace, 9);
      if (c) {
        x = ox + (c.x - X0) * k; y = oy + (c.z - Z0) * k; g = v ? sqrt((c.x - X0 - vx) * (c.x - X0 - vx) + (c.z - Z0 - vz) * (c.z - Z0 - vz)) : 0; b = auBord(p, x, y, l, h, m, C.cible, g);
        if (choisi) { if (x > -14 && y > -14 && x < l + 14 && y < h + 14) franchissement(p, choisi.defi, x, y, k, true); } else if (!b && !(der >= 0 && abs(L[der].x - c.x) + abs(L[der].z - c.z) < 3)) epingle(p, x, y, C.cible, 10);      /* la prochaine porte se voit déjà : pas d'épingle dessus */
      }
      if (A) lesAutres(p, A, ox, oy, k, l, h, m, v && typeof v.x === 'number' ? v : null);
      if (v) { x = ox + vx * k; y = oy + vz * k; if (!auBord(p, x, y, l, h, m, C.moi, sqrt((x - l / 2) * (x - l / 2) + (y - h / 2) * (y - h / 2)) / k)) { rond(p, x, y, 21, 'rgba(255, 90, 28, .20)'); fleche(p, x, y, nb(v.cap, nb(vue.cap, 0)), 13, C.moi); } }
      /* les noms, par-dessus tout : celui que l'on vise, puis celui que le doigt approche */
      for (i = 0; i < 2; i++) {
        g = i ? approche && approche.g : choisi && !(approche && approche.g === choisi) ? choisi : null; if (!g) continue; x = ox + g.x * k; y = oy + g.z * k;
        ech = 1 / k; if (x > -10 && y > -10 && x < l + 10 && y < h + 10) bulle(p, g.defi, x, y, l, h, m, v ? sqrt((g.x - vx) * (g.x - vx) + (g.z - vz) * (g.z - vz)) : -1, i && approche.haut ? approche : null);
      }
    }

    /* ---- les franchissements d'une sortie libre : un losange, creux s'il reste à faire, plein et coché s'il est réussi ; son nom vient quand on approche le doigt, et de près il est écrit */
    var defis = [], defisDe = null, approche = null, muet = null, moi = null, ech = 1;      /* moi : notre véhicule, en mètres depuis le coin. approche {g, haut, x, y} : celui que le doigt approche, et où est ce doigt (haut : un vrai doigt, qui cache ce qu'il touche ; pas une souris) */
    /* une partie qui donne sa liste dans vue.portes, sans cap (des endroits, pas des portes) : les mêmes losanges, sous leurs noms, qui sont dans le même ordre */
    var endroits = null, endroitsDe = null;
    function franchir(vue) {
      var G = vue.portes, N = NOMS[S.id]; if (vue.franchir || !G || !N || G.length !== N.length || typeof G[0].cap === 'number') return vue.franchir || null;
      if (G !== endroitsDe) { endroitsDe = G; endroits = G.map(function (g, i) { return { nom: g.nom || N[i], x: g.x, z: g.z, r: nb(g.rayon, 0), fait: g.etat === 'passee' }; }); }
      return endroits;
    }
    function recenser(vue) {
      var L = franchir(vue), i, n = L ? L.length : 0, v = vue.vehicule; if (v) { moi = moi || { x: 0, z: 0 }; moi.x = nb(v.x, 0) - X0; moi.z = nb(v.z, 0) - Z0; } else moi = null; if (L !== defisDe || n !== defis.length) { defisDe = L; defis = []; approche = null; for (i = 0; i < n; i++) defis.push({ x: L[i].x - X0, z: L[i].z - Z0, s: 'defi', t: String(L[i].nom || ''), t2: '', defi: L[i] }); if (P) P.noms = null; if (V) V.noms = null; }
      muet = approche ? approche.g.defi : null; if (!muet && vue.cible) for (i = 0; i < n; i++) if (abs(L[i].x - vue.cible.x) + abs(L[i].z - vue.cible.z) < 3) muet = L[i];      /* celui-là a sa bulle : pas deux fois son nom */
    }
    /* le franchissement le plus proche de ce point de l'écran, à « portee » points au plus */
    function pres(px, py, canevas, vue, portee) {
      var q = densite(canevas, vue), i, u, v, d, m = portee * portee, r = null; recenser(vue);
      for (i = 0; i < defis.length; i++) { u = (defis[i].x + X0 - vue.x) / vue.echelle + canevas.width / q / 2 - px; v = (defis[i].z + Z0 - vue.z) / vue.echelle + canevas.height / q / 2 - py; d = u * u + v * v; if (d < m) { m = d; r = defis[i]; } }
      return r;
    }
    function losange(p, x, y, r) { p.beginPath(); p.moveTo(x, y - r); p.lineTo(x + r, y); p.lineTo(x, y + r); p.lineTo(x - r, y); p.closePath(); }
    function franchissement(p, g, x, y, k, vise) {
      var r = vise ? 13 : k < 0.28 ? 8.5 : 10, c = g.fait ? C.passee : C.cible, d = nb(g.r, 0) * k; p.lineJoin = 'round';
      if (d > r + 6) { p.beginPath(); p.arc(x, y, d, 0, 6.3); p.globalAlpha = 0.14; p.fillStyle = c; p.fill(); p.globalAlpha = 1; p.setLineDash([6, 5]); p.strokeStyle = '#fff'; p.lineWidth = 4; p.stroke(); p.strokeStyle = c; p.lineWidth = 2; p.stroke(); p.setLineDash([]); }      /* ce qu'il faut traverser */
      if (vise) { rond(p, x, y, 22, 'rgba(255, 255, 255, .55)'); p.beginPath(); p.arc(x, y, 22, 0, 6.3); p.strokeStyle = C.cible; p.lineWidth = 2.6; p.stroke(); }
      losange(p, x, y, r); p.strokeStyle = '#fff'; p.lineWidth = 6.6; p.stroke(); p.fillStyle = g.fait ? c : '#fff'; p.fill(); p.strokeStyle = c; p.lineWidth = g.fait ? 1.6 : 3; p.stroke();
      if (g.fait) { p.beginPath(); p.moveTo(x - 4, y + 0.2); p.lineTo(x - 1.1, y + 3.2); p.lineTo(x + 4.2, y - 3.1); p.strokeStyle = '#fff'; p.lineWidth = 2.4; p.stroke(); }
    }
    var PORTEE = 40, OU = [0, -1, 0, 1, 1, 0, -1, 0];                         /* à 40 points d'un losange (un bout de doigt), c'est lui que l'on touche : on lit son nom, et lever le doigt le choisit */
    function bulle(p, g, x, y, l, h, m, loin, pose) {                         /* le nom, et ce qu'il en est ; au-dessus, dessous, à droite ou à gauche : là où l'on cache le moins de monde. pose : le doigt qui approche ; au-dessus de lui si possible, jamais dessous */
      var t = String(g.nom || ''), s = (g.fait ? 'Franchi' : 'À franchir') + (loin >= 0 ? ' · ' + distance(loin) : ''), w, a, b, i, j, u, v, n, mieux = 1e9, A = 0, B = 0, H = 47, e = 19, g0 = 8 + nb(m.g, 0) / 2, d0, h0 = max(8 + nb(m.h, 0) / 2, nb(m.h, 0) - 6), b0 = h - 8;
      p.font = STYLES.defi[0]; w = p.measureText(t).width; p.font = '700 14px ' + TEXTE; w = max(w, p.measureText(s).width) + 26;
      for (i = 0; i < 4; i++) {
        if (pose && i === 1) continue; u = OU[2 * i]; v = OU[2 * i + 1]; a = x - w / 2 + u * (w / 2 + e + 6); b = y - H / 2 + v * (H / 2 + e); n = i * 0.1;
        if (pose) { if (!i) b = min(b, pose.y - 34 - H); else { a = u > 0 ? max(a, pose.x + 30) : min(a, pose.x - 30 - w); n += 1.2; } } if (u) b = borne(b, h0, b0 - H); d0 = aDroite(m, l, b - 4) - 8; if (!u) a = borne(a, g0, max(g0, d0 - w));
        n += 9 * (max(0, g0 - a) + max(0, a + w - d0) + max(0, h0 - b) + max(0, b + H - b0)) / 20; if (moi) n += couvre(a, b, w, H, x + (moi.x - g.x + X0) / ech, y + (moi.z - g.z + Z0) / ech, 16) * 2;
        for (j = 0; j < defis.length; j++) if (defis[j].defi !== g) n += couvre(a, b, w, H, x + (defis[j].defi.x - g.x) / ech, y + (defis[j].defi.z - g.z) / ech, 9);
        if (n < mieux) { mieux = n; A = a; B = b; }
      }
      p.beginPath(); if (p.roundRect) p.roundRect(A, B, w, H, 12); else p.rect(A, B, w, H); p.strokeStyle = 'rgba(40, 24, 34, .30)'; p.lineWidth = 5; p.stroke(); p.fillStyle = '#fffdf6'; p.fill(); p.strokeStyle = g.fait ? C.passee : C.cible; p.lineWidth = 2; p.stroke();
      p.textAlign = 'center'; p.textBaseline = 'middle'; p.font = STYLES.defi[0]; p.fillStyle = C.texte; p.fillText(t, A + w / 2, B + 16.5); p.font = '700 14px ' + TEXTE; p.fillStyle = g.fait ? '#1d6b3d' : '#8f1748'; p.fillText(s, A + w / 2, B + 34.5);
    }
    function couvre(a, b, w, h, x, y, r) { return x > a - r && x < a + w + r && y > b - r && y < b + h + r ? 1 : 0; }
    /* au-dessus de l'échelle : où l'on en est */
    function compteDefis(p, x, y, l) {
      var i, n = defis.length, f = 0, t, w; if (!n) return; for (i = 0; i < n; i++) if (defis[i].defi.fait) f++;
      t = f === n ? 'Tout est franchi' : f ? f + (f > 1 ? ' franchis' : ' franchi') + ' sur ' + n : n + ' à\u00a0franchir'; p.font = '700 14px ' + TEXTE; w = lCompte = p.measureText(t).width + 42; if (x + w > l - 8) return;
      p.fillStyle = 'rgba(250, 247, 236, .84)'; p.beginPath(); if (p.roundRect) p.roundRect(x, y - 27, w, 38, 10); else p.rect(x, y - 27, w, 38); p.fill();
      losange(p, x + 18, y - 8, 7.5); p.fillStyle = f ? C.passee : '#fff'; p.fill(); p.strokeStyle = f ? C.passee : C.cible; p.lineWidth = 2.6; p.stroke(); p.textAlign = 'left'; p.textBaseline = 'middle'; p.fillStyle = C.texte; p.fillText(t, x + 32, y - 7);
    }
    function passage(p, g, x, y, k, i) {
      var e = g.etat, coul = e === 'passee' ? C.passee : e === 'touchee' || e === 'manquee' ? C.ratee : e === 'prochaine' ? C.moi : C.attente, r = e === 'prochaine' ? 12.5 : 10, a, w, u, v;
      if (nb(g.rayon, 0) * k > r + 4) { p.beginPath(); p.arc(x, y, g.rayon * k, 0, 6.3); p.globalAlpha = 0.2; p.fillStyle = coul; p.fill(); p.globalAlpha = 1; p.strokeStyle = coul; p.lineWidth = 2; p.stroke(); }
      if (nb(g.largeur, 0) * k > 20) {                                        /* de tout près, ses deux fanions */
        a = nb(g.cap, 0) * PI / 180; w = g.largeur / 2 * k; u = cos(a) * w; v = sin(a) * w; p.beginPath(); p.moveTo(x - u, y - v); p.lineTo(x + u, y + v); p.strokeStyle = '#fff'; p.lineWidth = 5; p.stroke(); p.strokeStyle = coul; p.lineWidth = 2.6; p.stroke();
        rond(p, x - u, y - v, 5, '#fff'); rond(p, x - u, y - v, 3.4, coul); rond(p, x + u, y + v, 5, '#fff'); rond(p, x + u, y + v, 3.4, coul);
      }
      rond(p, x, y, r + 2, '#fff'); rond(p, x, y, r, coul); p.fillStyle = '#fff';
      if (e === 'passee') { p.beginPath(); p.moveTo(x - 4.4, y + 0.2); p.lineTo(x - 1.2, y + 3.6); p.lineTo(x + 4.8, y - 3.6); p.strokeStyle = '#fff'; p.lineWidth = 2.6; p.stroke(); } else { p.font = '700 14px ' + TEXTE; p.textAlign = 'center'; p.fillText(String(g.n > 0 ? g.n : i + 1), x, y + 0.8); }
    }

    /* l'échelle, en noir et blanc, et le nord */
    var PAS = [20, 50, 100, 200, 500, 1000, 2000];
    function echelle(p, l, h, m, e) {
      var x = 16 + nb(m.g, 0), y = h - 16 - nb(m.b, 0), i = situer(h, m, e), w = PAS[i] / e;
      p.fillStyle = 'rgba(250, 247, 236, .84)'; p.beginPath(); if (p.roundRect) p.roundRect(x - 8, y - 27, w + 66, 38, 10); else p.rect(x - 8, y - 27, w + 66, 38); p.fill();
      p.fillStyle = '#fff'; p.fillRect(x, y - 4, w, 6); p.fillStyle = C.texte; p.fillRect(x, y - 4, w / 4, 6); p.fillRect(x + w / 2, y - 4, w / 4, 6); p.strokeStyle = C.texte; p.lineWidth = 1.2; p.strokeRect(x, y - 4, w, 6);
      p.font = '700 14px ' + TEXTE; p.textBaseline = 'alphabetic'; p.textAlign = 'left'; p.fillText('0', x, y - 9); p.textAlign = 'right'; p.fillText(PAS[i] < 1000 ? PAS[i] + '\u00a0m' : PAS[i] / 1000 + '\u00a0km', x + w, y - 9);
      x += w + 32; y -= 8; p.beginPath(); p.moveTo(x, y - 14); p.lineTo(x + 6, y + 13); p.lineTo(x, y + 8); p.closePath(); p.fillStyle = C.texte; p.fill(); p.beginPath(); p.moveTo(x, y - 14); p.lineTo(x - 6, y + 13); p.lineTo(x, y + 8); p.closePath(); p.fillStyle = '#fff'; p.fill();
      p.beginPath(); p.moveTo(x, y - 14); p.lineTo(x + 6, y + 13); p.lineTo(x, y + 8); p.lineTo(x - 6, y + 13); p.closePath(); p.strokeStyle = C.texte; p.lineWidth = 1.3; p.stroke(); p.font = '700 14px ' + TITRE; p.textAlign = 'left'; p.fillStyle = C.texte; p.fillText('N', x + 9, y - 3);
      compteDefis(p, 8 + nb(m.g, 0), h - 60 - nb(m.b, 0), l - nb(m.d, 0));
    }

    /* ================================================================== 8. les doigts */
    function toucher(px, py, canevas, vue) {
      canevas = canevas || dernier && dernier.c; vue = vue || dernier && dernier.v; if (!canevas || !vue) return null; var q = densite(canevas, vue);
      return { x: nb(vue.x, X0 + cote / 2) + (px - canevas.width / q / 2) * vue.echelle, z: nb(vue.z, Z0 + cote / 2) + (py - canevas.height / q / 2) * vue.echelle };
    }
    /* ce que veut dire un toucher à cet endroit : {x, z} ; sur un franchissement, son centre exact, avec nom et franchir ; deja : c'est déjà là que mène la flèche */
    function viser(px, py, canevas, vue, g) {                                 /* g : celui dont on lit déjà le nom sous le doigt */
      canevas = canevas || dernier && dernier.c; vue = vue || dernier && dernier.v; if (!canevas || !vue) return null;
      g = g || pres(px, py, canevas, vue, PORTEE); var q = toucher(px, py, canevas, vue), c = vue.cible, u, v; if (g) { q.x = g.defi.x; q.z = g.defi.z; q.nom = g.t; q.franchir = g.defi; }
      if (c) { u = abs(q.x - c.x) / vue.echelle; v = (c.z - q.z) / vue.echelle; q.deja = g ? u + v < 1 && u + v > -1 : u < 20 && v > -12 && v < 34; }      /* une épingle se touche par la tête */
      return q;
    }
    function tenir(vue, canevas) {                                            /* jamais plus loin que la carte entière, jamais hors d'elle */
      var q = densite(canevas, vue), l = canevas.width / q, h = canevas.height / q, e = vue.echelle = borne(nb(vue.echelle, 1.6), 0.3, max(1, cote * 1.04 / min(l, h))), a = max(0, cote / 2 - l / 2 * e + 60 * e), b = max(0, cote / 2 - h / 2 * e + 60 * e);
      vue.x = borne(vue.x, X0 + cote / 2 - a, X0 + cote / 2 + a); vue.z = borne(vue.z, Z0 + cote / 2 - b, Z0 + cote / 2 + b); return vue;
    }
    function cadrer(vue, points, canevas) {
      var q = densite(canevas, vue), i, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (i = 0; i < points.length; i++) if (points[i]) { x0 = min(x0, points[i].x); x1 = max(x1, points[i].x); z0 = min(z0, points[i].z); z1 = max(z1, points[i].z); }
      if (x1 < x0) return vue; vue.x = (x0 + x1) / 2; vue.z = (z0 + z1) / 2; vue.echelle = max(0.8, (x1 - x0) / max(60, canevas.width / q - 250), (z1 - z0) / max(60, canevas.height / q - 110)); vue.x += 65 * vue.echelle; return tenir(vue, canevas);      /* à droite, 130 px de plus : les boutons y sont, et rien ne doit s’y cacher */
    }
    /* l'ouverture en sortie libre : le véhicule, là où il va, et les franchissements qui restent les plus proches (trois au plus) ; jamais plus large que ce qui se lit. À plusieurs, tout le monde d'abord */
    function montrer(vue, canevas) {
      var v = vue.vehicule || vue, G = [v].concat(vue.autres || []), large = 3.2, L, T, i, e; recenser(vue); if (!canevas.width) return vue;
      if (G.length > 1) { cadrer(vue, G, canevas); large = max(large, 1.15 * vue.echelle); }
      L = defis.filter(function (g) { return !g.defi.fait; }).map(function (g) { var a = g.x + X0 - v.x, b = g.z + Z0 - v.z; return { x: g.x + X0, z: g.z + Z0, d: sqrt(a * a + b * b) }; }).sort(function (a, b) { return a.d - b.d; }).slice(0, 3);
      if (vue.cible) L.unshift(vue.cible);
      for (i = L.length; i > 0; i--) { T = L.slice(0, i).concat(G); cadrer(vue, T, canevas); if (vue.echelle <= large) break; }
      if (!i && G.length > 1) { cadrer(vue, G, canevas); if (vue.echelle < 1.6) vue.echelle = 1.6; return tenir(vue, canevas); }
      e = vue.echelle; if (!i || e < 1.6) vue.echelle = 1.6; if (!i) { vue.x = v.x; vue.z = v.z; } return tenir(vue, canevas);
    }
    function mener(canevas, vue, r) {
      r = r || {}; var D = [], bouge = false, vx = 0, vz = 0, tv = 0, img = 0, x0 = 0, y0 = 0, arret = false, sale = true, but = null, fini = false, E;
      function ou(ev) { var b; if (r.point) return r.point(ev); b = canevas.getBoundingClientRect(); return { x: ev.clientX - b.left, y: ev.clientY - b.top }; }
      function doigt(id) { for (var i = 0; i < D.length; i++) if (D[i].id === id) return D[i]; return null; }
      function tour() {                                                       /* ne tourne que s'il y a du mouvement */
        img = 0; if (fini || mort) return; var t = maintenant(), dt = min(0.05, (t - tv) / 1000), a; tv = t;
        if (!D.length && (vx || vz)) { a = exp(-dt * 4.2); vue.x += vx * dt; vue.z += vz * dt; vx *= a; vz *= a; if (vx * vx + vz * vz < 36 * vue.echelle * vue.echelle) vx = vz = 0; sale = true; }
        if (but) { a = 1 - exp(-dt * 9); vue.x += (but.x - vue.x) * a; vue.z += (but.z - vue.z) * a; vue.echelle *= Math.pow(but.e / vue.echelle, a); if (abs(but.x - vue.x) + abs(but.z - vue.z) < vue.echelle && abs(but.e / vue.echelle - 1) < 0.01) { vue.echelle = but.e; but = null; } sale = true; }
        if (sale) { sale = false; tenir(vue, canevas); dessiner(canevas, vue); if (r.surVue) r.surVue(vue); } if (vx || vz || but) demander();
      }
      function demander() { if (!img && !fini) img = requestAnimationFrame(tour); }
      function redessiner() { sale = true; demander(); }
      function grossir(f, mx, my, nx, ny) {                                   /* le point du pays sous (mx, my) passe sous (nx, ny) */
        var q = densite(canevas, vue), l = canevas.width / q / 2, h = canevas.height / q / 2, x = vue.x + (mx - l) * vue.echelle, z = vue.z + (my - h) * vue.echelle, a = vue.x, b = vue.z; vue.echelle *= f; tenir(vue, canevas); vue.x = x - (nx - l) * vue.echelle; vue.z = z - (ny - h) * vue.echelle; if (vue.x !== vue.x) { vue.x = a; vue.z = b; }
      }
      function approcher(q, haut) {                                           /* q : où est le doigt ; null : il s'en va, ou il y en a deux */
        var g = q ? pres(q.x, q.y, canevas, vue, haut ? PORTEE : 26) : null; if ((approche && approche.g) === g) return; approche = g ? { g: g, haut: haut, x: q.x, y: q.y } : null; redessiner();
      }
      function bas(ev) {
        if (D.length > 1) return; var q = ou(ev); if (!D.length) { bouge = false; x0 = q.x; y0 = q.y; arret = !!(vx || vz || but); } else bouge = true;
        approcher(D.length ? null : q, ev.pointerType === 'mouse' ? 0 : 1); D.push({ id: ev.pointerId, x: q.x, y: q.y, t: maintenant() }); vx = vz = 0; but = null; tv = maintenant(); if (canevas.setPointerCapture) try { canevas.setPointerCapture(ev.pointerId); } catch (x) { bouge = bouge || false; }
      }
      function va(ev) {
        var a = doigt(ev.pointerId), b, q, e, d0, d1, u, t, g; if (!a) { if (ev.pointerType === 'mouse' && !D.length) approcher(ou(ev), 0); return; } q = ou(ev); e = vue.echelle; t = maintenant();
        if (D.length === 1) {
          if (!bouge) { if (abs(q.x - x0) + abs(q.y - y0) < 9) return; bouge = true; approcher(null); a.x = q.x; a.y = q.y; a.t = t; return; }
          g = max(4, t - a.t) / 1000; vue.x -= (q.x - a.x) * e; vue.z -= (q.y - a.y) * e; u = min(1, g / 0.05); vx += (-(q.x - a.x) * e / g - vx) * u; vz += (-(q.y - a.y) * e / g - vz) * u;
        } else { b = D[0] === a ? D[1] : D[0]; d0 = sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); d1 = sqrt((q.x - b.x) * (q.x - b.x) + (q.y - b.y) * (q.y - b.y)); grossir(d0 > 8 && d1 > 8 ? d0 / d1 : 1, (a.x + b.x) / 2, (a.y + b.y) / 2, (q.x + b.x) / 2, (q.y + b.y) / 2); }
        a.x = q.x; a.y = q.y; a.t = t; redessiner();
      }
      function haut(ev) {                                                     /* lever le doigt là où on l'a posé, c'est toucher, même après avoir lu un nom ; sauf s'il n'a fait qu'arrêter une carte qui filait */
        var a = doigt(ev.pointerId), t = maintenant(), g = approche && approche.g; if (!a) return; D.splice(D.indexOf(a), 1); if (D.length) { D[0].t = t; vx = vz = 0; return; } if (g) arret = false; approcher(null);
        if (t - a.t > 90) vx = vz = 0;                                        /* le doigt s'est arrêté avant de se lever : pas d'élan */
        if (!bouge && !arret && ev.type === 'pointerup') { if (r.surPose) { r.surPose(viser(x0, y0, canevas, vue, g), x0, y0); redessiner(); } } else if (vx || vz) { tv = t; demander(); }
      }
      function roue(ev) { var q = ou(ev); if (ev.preventDefault) ev.preventDefault(); grossir(ev.deltaY > 0 ? 1.16 : 1 / 1.16, q.x, q.y, q.x, q.y); redessiner(); }
      E = [['pointerdown', bas], ['pointermove', va], ['pointerup', haut], ['pointercancel', haut], ['wheel', roue]]; E.forEach(function (x) { canevas.addEventListener(x[0], x[1], x[0] === 'wheel' ? { passive: false } : undefined); }); redessiner();
      return {
        redessiner: redessiner, aller: function (x, z, e) { but = { x: nb(x, vue.x), z: nb(z, vue.z), e: nb(e, vue.echelle) }; vx = vz = 0; tv = maintenant(); demander(); },
        fermer: function () { if (fini) return; fini = true; if (img) cancelAnimationFrame(img); E.forEach(function (x) { canevas.removeEventListener(x[0], x[1]); }); D = []; }
      };
    }

    /* ================================================================== 9. la fin */
    function reposer() {
      var k; clearTimeout(repos); clearTimeout(tCalme); repos = 0; if (demande) { cancelAnimationFrame(demande); demande = 0; } if (P) rendreFeuilles(P); if (V) rendreFeuilles(V); P = V = null; ordres.length = 0; dernier = null;
      for (k = 0; k < reserve.length; k++) reserve[k].width = 0; reserve = []; nFeuilles = 0; rendreFins(); if (atlas) atlas.width = 0; atlas = null; VIG = {}; ax = ay = ah = 0; eVu = 0;
    }
    function detruire() {
      if (mort) return; mort = true; reposer(); base.forEach(function (t) { if (t) t.width = 0; });
      base = []; blocs = []; voies = []; maisons = []; taches = []; d = null; dehors = contour = filLigne = IMG = PIX = plume = null; if (tenu) { tenu(); tenu = null; }
    }

    K.pret = new Promise(function (ok) { tenu = ok; }); K.dessiner = dessiner; K.toucher = toucher; K.viser = viser; K.montrer = montrer; K.mener = mener; K.cadrer = cadrer; K.reposer = reposer; K.detruire = detruire;
    K.stats = function () {
      var n = 0; blocs.forEach(function (b) { n += b && b.n || 0; });
      return { avancement: K.avancement, pris: pris, plusLong: plusLong, courbes: n, sommets: pics.length, noms: noms.length, chemins: compte, raides: raides.length, maisons: (c.lesMurs || []).length, feuilles: nFeuilles, fins: nFins, ecritures: P && P.noms ? P.noms.length : 0, franchir: defis.length, approche: approche ? approche.g.t : null };
    };
    preparer();
    return K;
  }

  var MOD = GG.sim.quadCarte = { creer: creer, _peindre: peindre, _isolignes: isolignes, _relever50: relever50 };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
