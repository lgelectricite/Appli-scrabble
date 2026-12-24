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
 *       vue.autres          [{x, z, cap, nom, couleur}]                  vue.repere     {x, z} | null : celui du joueur
 *       vue.marges          {g, d, h, b} : bords à laisser libres (points)
 *     Les feuilles nettes arrivent en quelques images, du centre vers les bords : la dernière vue (le même objet) est redessinée d'elle-même jusque-là.
 *   C.toucher(px, py, canevas, vue) → {x, z}          l'endroit du monde sous ce point de l'écran (compté depuis le coin du canevas) ; les deux derniers : facultatifs
 *   C.mener(canevas, vue, {point, surPose, surVue}) → {redessiner(), aller(x, z, echelle), fermer()}      les doigts : glisser avec élan, pincer, toucher
 *       point(evt) → {x, y} dans le canevas (écran tourné : voir ecran.point)      surPose({x, z}, px, py) : un toucher bref      surVue(vue) : elle vient de changer
 *   C.cadrer(vue, points, canevas)                    règle x, z et echelle pour montrer tous ces points {x, z}
 *   C.reposer()                                       la carte se ferme : rend les feuilles (elles se refont en un clin d'œil) ; se fait seul si le canevas a quitté la page
 *   C.detruire()                                      C.stats() : pour les essais
 *
 * Comment c'est fait
 * ------------------
 * Une carte, c'est de la peinture, du trait et des écritures. La peinture (relief ombré, bois, roche, eau) est calculée point par point d'après le relief laser :
 * une fois pour toutes à 2 m par point pour le carré entier, puis à 1 m là où l'on regarde de près. Le trait (courbes, rives, chemins, maisons) est gardé en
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
  var TS = null, TB = null, RS = new Float32Array(3 * 264), RB = new Float32Array(4 * 136), LX = new Int32Array(COTE), LF = new Float32Array(COTE), BX = new Int32Array(COTE), BF = new Float32Array(COTE), XI = new Int32Array(COTE);

  /*
   * un carreau de COTE × COTE dans U (0xAABBGGRR) : pas mètres par point (1 ou 2), (i0, j0) son coin, en points depuis le coin du carré.
   * La couleur du sol vient des nœuds de 2 m, celle des bois des nœuds de 4 m, toutes deux fondues d'un nœud à l'autre : les lisières sont rondes, pas en escalier.
   * Lumière du nord-ouest à 45°, relief exagéré de d.fort ; l'eau est là où sa surface dépasse le sol ; au-delà de 42° tout est rocher.
   */
  function peindre(d, pas, i0, j0, U) {
    var H = d.h, n = d.n, un = d.unite, N = d.nature, nN = d.nN, A = d.arbres, nA = d.nA, V = d.affleure, nF = d.nF, m = COTE * pas / 2 + 2, mb = COTE * pas / 4 + 2, a0 = floor((i0 + 0.5) * pas / 2), b0 = floor((j0 + 0.5) * pas / 2), c0 = floor((i0 + 0.5) * pas / 4), e0 = floor((j0 + 0.5) * pas / 4),
      g = pas, gn = g * n, c = un / (8 * g), bord = n - 1 - g, e = d.fort * 1, F0 = d.falaise[0], F1 = d.falaise[1], F2 = d.falaise[2], i, j, k, o, p, q, t, u, x, z, f, r, v, b, h, w, l, s, gx, gz, nat, boise = 0, mouille;
    if (!TS) { TS = new Float32Array(3 * 260 * 260); TB = new Float32Array(4 * 132 * 132); }
    for (j = k = 0; j < m; j++) for (z = min(nN - 1, b0 + j) * nN, i = 0; i < m; i++, k += 3) {
      x = min(nN - 1, a0 + i); q = N[z + x]; p = PAPIER[q] || PAPIER[7]; r = p[0]; v = p[1]; b = p[2];
      if (V && VERDIT[q]) { w = VERDURE[V[nF * nF + ((min(nN - 1, b0 + j) * (nF - 1) / (nN - 1) + 0.5) | 0) * nF + ((x * (nF - 1) / (nN - 1) + 0.5) | 0)]]; r += (HERBE[0] - r) * w; v += (HERBE[1] - v) * w; b += (HERBE[2] - b) * w; }      /* ce que la photo voit de vert dans le rocher */
      TS[k] = r; TS[k + 1] = v; TS[k + 2] = b;
    }
    if (A) for (j = k = 0; j < mb; j++) for (z = min(nA - 1, e0 + j) * nA, i = 0; i < mb; i++, k += 4) { o = z + min(nA - 1, c0 + i); h = A[o]; boise |= h; p = BOIS[d.famille ? d.famille[o] : 0] || BOIS[0]; TB[k] = p[0]; TB[k + 1] = p[1]; TB[k + 2] = p[2]; TB[k + 3] = h; }
    for (i = 0; i < COTE; i++) { x = (i0 + i + 0.5) * pas; t = x / 2 - a0; LX[i] = 3 * (t | 0); LF[i] = t - (t | 0); t = x / 4 - c0; BX[i] = 4 * (t | 0); BF[i] = t - (t | 0); x |= 0; XI[i] = x < g ? g : x > bord ? bord : x; }
    mouille = d.eau && trempe(d, i0 * pas, j0 * pas, COTE * pas); m *= 3; mb *= 4;
    for (j = q = 0; j < COTE; j++) {
      z = (j0 + j + 0.5) * pas; t = z / 2 - b0; f = t - (t | 0); o = (t | 0) * m; for (k = 0; k < m; k++) { r = TS[o + k]; RS[k] = r + (TS[o + m + k] - r) * f; }
      if (boise) { t = z / 4 - e0; f = t - (t | 0); o = (t | 0) * mb; for (k = 0; k < mb; k++) { r = TB[o + k]; RB[k] = r + (TB[o + mb + k] - r) * f; } }
      z = z | 0; u = (min(nN - 1, z >> 1)) * nN; z = (z < g ? g : z > bord ? bord : z); o = z * n;
      for (i = 0; i < COTE; i++, q++) {
        x = XI[i]; p = o + x; k = LX[i]; f = LF[i]; r = RS[k]; r += (RS[k + 3] - r) * f; v = RS[k + 1]; v += (RS[k + 4] - v) * f; b = RS[k + 2]; b += (RS[k + 5] - b) * f; nat = N[u + (x >> 1)];
        if (boise && !DEGAGE[nat]) {
          k = BX[i]; f = BF[i]; h = RB[k + 3]; h += (RB[k + 7] - h) * f;
          if (h > 4) { h |= 0; w = RESTE[h]; s = HAUT[h]; l = BAS[h]; r = r * w + MAQUIS[0] * l + (RB[k] + (RB[k + 4] - RB[k]) * f) * s; v = v * w + MAQUIS[1] * l + (RB[k + 1] + (RB[k + 5] - RB[k + 1]) * f) * s; b = b * w + MAQUIS[2] * l + (RB[k + 2] + (RB[k + 6] - RB[k + 2]) * f) * s; }
        }
        /* la pente, prise sur huit voisins */
        w = H[p - gn - g]; l = H[p - gn + g]; h = H[p + gn - g]; t = H[p + gn + g]; gx = (l + 2 * H[p + g] + t - w - 2 * H[p - g] - h) * c; gz = (h + 2 * H[p + gn] + t - w - 2 * H[p - gn] - l) * c; s = gx * gx + gz * gz;
        if (s > 0.55) { l = lisse(0.74, 1.35, sqrt(s)) * 0.8; r += (F0 - r) * l; v += (F1 - v) * l; b += (F2 - b) * l; }
        if (PIQUE[nat]) { t = Math.imul((i0 + i) * 73856093 ^ (j0 + j) * 19349663, 1274126177); t ^= t >>> 15; if ((t & 1023) < 1023 * PIQUE[nat]) { r *= 0.80; v *= 0.78; b *= 0.77; } }
        if (mouille && (l = niveau(d, x, z)) > -30000) { l = l * 0.05 - d.zero - H[p] * un; if (l > 0.02) { t = 1 - exp(-l * 0.75); r = 170 - 74 * t; v = 215 - 48 * t; b = 235 - 26 * t; gx *= 0.12; gz *= 0.12; } }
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
  function sommets(d) {
    var m = d.nG, G = d.g, L = [], i, j, a, b, h, k, x, z, t, s, bas;
    for (j = 4; j < m - 8; j += 8) for (i = 4; i < m - 8; i += 8) {
      h = -1e9; for (b = 0; b < 8; b += 2) for (a = 0; a < 8; a += 2) if (G[(j + b) * m + i + a] > h) { h = G[(j + b) * m + i + a]; x = i + a; z = j + b; }
      if (x < 12 || z < 12 || x > m - 13 || z > m - 13) continue; s = -1e9; bas = 1e9;
      for (t = 6; t <= 45 && s <= h; t += 6) for (k = 0; k < 40; k++) { a = round(x + t * cos(k * PI / 20)); b = round(z + t * sin(k * PI / 20)); if (a < 0 || b < 0 || a >= m || b >= m) continue; b = G[b * m + a]; if (b > h + 0.05) { s = 1e9; break; } if (t > 34) { if (b > s) s = b; if (b < bas) bas = b; } }
      if (s < h - 5 && bas < h - 16) L.push({ x: x * 4, z: z * 4, alt: round(h), p: h - s });
    }
    L.sort(function (p, q) { return q.p - p.p; }); return L.slice(0, 26);
  }

  /* ================================================================== 4. une carte : les données, le fond, le trait */

  var CLASSES = ['sentier', 'chemin', 'piste', 'route'];
  var TITRE = '"Fredoka Variable", Fredoka, "Nunito Variable", system-ui, sans-serif', TEXTE = '"Nunito Variable", Nunito, system-ui, sans-serif';
  /* les écritures : [police, couleur, décalage de la ligne, épaisseur du liseré] */
  var STYLES = { lieu: ['600 17px ' + TITRE, C.texte], eau: ['italic 700 17px ' + TEXTE, C.eau], pic: ['700 14px ' + TEXTE, C.cote], cote: ['700 14px ' + TEXTE, C.cote], voie: ['italic 700 14px ' + TEXTE, C.chemin] };

  function creer(o) {
    o = o || {};
    var S = o.sol, c = S && S.carte || {}, meta = c.meta || {}, X0 = S ? S.x0 : 0, Z0 = S ? S.z0 : 0, cote = S && S.cote || 2560, ici = typeof document !== 'undefined', mort = false, d = null;
    var taches = [], fait = 0, total = 1, minuteur = 0, tenu = null, demande = 0, dernier = null, pris = 0, plusLong = 0, repos = 0;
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
      d.affleure = c.affleure || null; d.nF = c.affleure ? round(sqrt(c.affleure.length / 2)) : 0;
      d.nG = floor((d.n - 1) / 4) + 1; d.g0 = new Float32Array(d.nG * d.nG); d.g = new Float32Array(d.nG * d.nG); d.fort = 1.3;
      for (k = 0; k < d.nature.length; k += 37) if (d.nature[k] < 2) R[d.nature[k]]++; d.falaise = R[1] > R[0] ? [190, 146, 128] : [176, 167, 164];      /* le rocher a la couleur du pays */
    }

    /* ---- la fabrication, par petites tâches */
    function tache(f, poids) { taches.push({ f: f, p: poids || 1 }); total += poids || 1; }
    function travailler() {
      minuteur = 0; if (mort) return; var t0 = maintenant(), t, u;
      while (taches.length && maintenant() - t0 < TRANCHE) { t = taches.shift(); t.f(); fait += t.p; }
      u = maintenant() - t0; pris += u; if (u > plusLong) plusLong = u; K.avancement = taches.length ? min(0.99, fait / total) : 1;
      if (taches.length) minuteur = setTimeout(travailler, 1); else { d.g0 = null; if (tenu) { t = tenu; tenu = null; t(); } redire(); }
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
      tache(function () { pics = sommets(d); }, 2);
      minuteur = setTimeout(travailler, 0);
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
    function planche(e, q) { var N = round(COTE * q), G = { e: e, q: q, N: N, m: COTE * e, k: N / (COTE * e), t: {}, noms: null }; G.fin = G.k > 1.2; return G; }
    function rendreFins() { for (var k in fins) fins[k].t.width = 0; fins = {}; nFins = 0; }
    function rendreFeuilles(G) { for (var k in G.t) reserve.push(G.t[k].t); G.t = {}; }
    function neuve(N) {                                                       /* un canevas : de la réserve, tout neuf, ou le moins utile */
      var t = reserve.pop(), k, v = null, u = heure; if (!t && nFeuilles >= FEUILLES) { if (V) { rendreFeuilles(V); V = null; t = reserve.pop(); } else { for (k in P.t) if (P.t[k].u < u) { u = P.t[k].u; v = k; } if (v !== null) { t = P.t[v].t; delete P.t[v]; } } }
      if (!t) { t = toile(N, N); nFeuilles++; } else if (t.width !== N) t.width = t.height = N; return t;
    }
    function carreauFin(i, j, faire) {
      var k = j * 100 + i, f = fins[k], q, v = null, u = 1e9; if (f) { f.u = heure; return f.t; } if (!faire) return null;
      if (nFins >= FINS) { for (q in fins) if (fins[q].u < u) { u = fins[q].u; v = q; } f = fins[v].t; delete fins[v]; } else nFins++;
      fins[k] = { t: carreau(1, i, j, f || null), u: heure }; return fins[k].t;
    }

    /* le trait d'une feuille : (i, j) son rang ; net : avec la peinture fine */
    function tirer(G, i, j, t, net) {
      var p = t.getContext('2d'), N = G.N, k = G.k, e = G.e, dx = -i * N, dy = -j * N, x0 = i * G.m, z0 = j * G.m, x1 = x0 + G.m, z1 = z0 + G.m, a, b, n, v, r, g, w, u, s, h, f, L = 256, m = 12 * e, a0 = max(0, floor((x0 - m) / L)), b0 = max(0, floor((z0 - m) / L)), a1 = min(nK - 1, floor((x1 + m) / L)), b1 = min(nK - 1, floor((z1 + m) / L));
      p.setTransform(1, 0, 0, 1, 0, 0); p.globalAlpha = 1; p.fillStyle = C.papier; p.fillRect(0, 0, N, N); p.imageSmoothingEnabled = true; if (k < 0.45) p.imageSmoothingQuality = 'high';
      function poser(t, a, b, c) { var x = round(a * c * k), y = round(b * c * k); if (t) p.drawImage(t, x + dx, y + dy, round((a + 1) * c * k) - x, round((b + 1) * c * k) - y); }
      for (b = floor(max(0, z0) / 512); b < nB && b * 512 < z1; b++) for (a = floor(max(0, x0) / 512); a < nB && a * 512 < x1; a++) poser(base[b * nB + a], a, b, 512);
      if (net) for (b = floor(max(0, z0) / COTE); b * COTE < min(z1, cote); b++) for (a = floor(max(0, x0) / COTE); a * COTE < min(x1, cote); a++) poser(carreauFin(a, b, false), a, b, COTE);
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
      var t0 = maintenant(), n = 0, q, f, a, b, x0, z0, reste = 0;
      ordres.sort(function (p, q) { return p.r - q.r; });
      for (q = 0; q < ordres.length; q++) {
        f = ordres[q]; if (n > 2 || n && maintenant() - t0 > 5) { reste++; continue; }
        if (!f.t) { f.t = neuve(G.N); G.t[f.c] = f; tirer(G, f.i, f.j, f.t, false); f.net = !G.fin; n++; if (G.fin) reste++; continue; }
        x0 = f.i * G.m; z0 = f.j * G.m; f.net = true;                         /* ses carreaux fins, un par un, puis la feuille d'un coup */
        for (b = floor(max(0, z0) / COTE); f.net && b * COTE < min(z0 + G.m, cote); b++) for (a = floor(max(0, x0) / COTE); f.net && a * COTE < min(x0 + G.m, cote); a++) if (!carreauFin(a, b, false)) { if (n && maintenant() - t0 > 5) f.net = false; else { carreauFin(a, b, true); n++; } }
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
    function dimension(n) { n.l = mesurer(n.s, n.t) + 9 + (n.s === 'pic' ? 15 : 0); n.h = n.s === 'lieu' || n.s === 'eau' ? 25 : 21; if (n.t2) { n.h += 15; n.l = max(n.l, mesurer('pic', n.t2) + 8); } }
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
      for (i = 0; i < noms.length; i++) if (noms[i].pt) { x = noms[i].x * k; y = noms[i].z * k; O.push(x - 4, y - 4, x + 4, y + 4); }
      for (i = 0; i < noms.length; i++) {                                     /* au-dessus du point, dessous, à droite, à gauche */
        n = noms[i]; dimension(n); w = n.l / 2 - 3; h = n.h / 2 - 3; x = n.x * k; y = n.z * k; t = n.pt ? h + 6 : 0;
        if (n.pont) { t = w * abs(n.pont.x) + h * abs(n.pont.z) + 11; if (libre(x + n.pont.x * t, y + n.pont.z * t, w, h, 0)) { poser(n, n.pont.x * t, n.pont.z * t, 0); continue; } }      /* à côté de son pont, jamais dessus */
        if (y - t > h && libre(x, y - t, w, h, 0)) poser(n, 0, -t, 0); else if (y + t < cote * k - h && libre(x, y + t, w, h, 0)) poser(n, 0, t, 0); else if (libre(x + w + 9, y, w, h, 0)) poser(n, w + 9, 0, 0); else if (libre(x - w - 9, y, w, h, 0)) poser(n, -w - 9, 0, 0);
      }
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
    function droit(a) { return a > PI / 2 ? a - PI : a < -PI / 2 ? a + PI : a; }      /* jamais la tête en bas */
    function ecrire(p, G, ox, oy, k, q, l, h) {
      var R = G.noms || (G.noms = placer(G.e)), i, r, n, x, y, v, w, t;
      for (i = 0; i < R.length; i++) {
        r = R[i]; n = r.n; x = ox + r.x * k; y = oy + r.z * k; if (x < -130 || y < -60 || x > l + 130 || y > h + 60) continue;
        if (n.pt) { p.beginPath(); p.arc(x, y, 3.6, 0, 6.3); p.fillStyle = C.halo; p.fill(); p.beginPath(); p.arc(x, y, 2.6, 0, 6.3); p.fillStyle = C.texte; p.fill(); }
        v = vignette(n, q); w = v.w / q; t = v.h / q; x += r.dx; y += r.dy;
        if (r.a) { p.translate(x, y); p.rotate(r.a); p.drawImage(atlas, v.x, v.y, v.w, v.h, -w / 2, -t / 2, w, t); p.rotate(-r.a); p.translate(-x, -y); } else p.drawImage(atlas, v.x, v.y, v.w, v.h, round((x - w / 2) * q) / q, round((y - t / 2) * q) / q, w, t);
      }
    }

    /* ================================================================== 7. le dessin d'une vue */
    function densite(canevas, vue) { return nb(vue.densite, canevas.clientWidth ? canevas.width / canevas.clientWidth : 1) || 1; }
    function dessiner(canevas, vue) {
      if (mort || !canevas || !vue || !canevas.width) return false;
      var p = canevas.getContext('2d'), q = densite(canevas, vue), W = canevas.width, H = canevas.height, l = W / q, h = H / q, e = borne(nb(vue.echelle, 2), 0.1, 40), k = 1 / e, s = q / e, ox = l / 2 - (nb(vue.x, X0 + cote / 2) - X0) * k, oy = h / 2 - (nb(vue.z, Z0 + cote / 2) - Z0) * k, dx = ox * q, dy = oy * q, i, j, x, y, manque = 0, reste = 0, m = vue.marges || VIDE;
      if (!dernier) dernier = { c: null, v: null }; dernier.c = canevas; dernier.v = vue; heure++; veiller();
      p.setTransform(1, 0, 0, 1, 0, 0); p.globalAlpha = 1; p.fillStyle = C.papier; p.fillRect(0, 0, W, H); p.lineJoin = 'round'; p.imageSmoothingEnabled = true;
      function fond() { for (j = 0; j < nB; j++) for (i = 0; i < nB; i++) if (base[j * nB + i]) { x = round(dx + i * 512 * s); y = round(dy + j * 512 * s); if (x < W && y < H && x + 512 * s > 0 && y + 512 * s > 0) p.drawImage(base[j * nB + i], x, y, round(dx + (i + 1) * 512 * s) - x, round(dy + (j + 1) * 512 * s) - y); } }
      if (taches.length) {                                                    /* le fond se prépare : ce qui est prêt, et les chemins */
        fond(); p.setTransform(s, 0, 0, s, dx, dy); p.lineCap = 'round'; for (i = 0; i < voies.length; i++) if (voies[i].p) { p.strokeStyle = [C.chemin, C.chemin, C.piste, C.bord][voies[i].cl]; p.lineWidth = (1.5 + voies[i].cl) * e; p.stroke(voies[i].p); }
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
      parcours(p, vue, ox, oy, k, s, dx, dy, q, e); if (P && !taches.length) ecrire(p, P, ox, oy, k, q, l, h);
      reperes(p, vue, ox, oy, k, l, h, m); echelle(p, h, m, e);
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
    /* hors de la vue : une pointe au bord, dans la bonne direction, et la distance */
    function auBord(p, x, y, l, h, m, coul, dist) {
      var g = 28 + nb(m.g, 0), dr = l - 28 - nb(m.d, 0), ha = 28 + nb(m.h, 0), ba = h - 28 - nb(m.b, 0), cx = (g + dr) / 2, cy = (ha + ba) / 2, a, s, cote; if (x >= g - 16 && x <= dr + 16 && y >= ha - 4 && y <= ba + 16) return false;
      a = atan2(y - cy, x - cx); s = min(abs(x - cx) > 1 ? (dr - g) / 2 / abs(x - cx) : 1e9, abs(y - cy) > 1 ? (ba - ha) / 2 / abs(y - cy) : 1e9); x = cx + (x - cx) * s; y = cy + (y - cy) * s; cote = x > dr - 40 ? -1 : x < g + 40 ? 1 : 0;
      rond(p, x, y, 16, '#fff'); rond(p, x, y, 13.5, coul); p.translate(x, y); p.rotate(a); p.beginPath(); p.moveTo(9.5, 0); p.lineTo(-6, 6.2); p.lineTo(-2.6, 0); p.lineTo(-6, -6.2); p.closePath(); p.fillStyle = '#fff'; p.fill(); p.rotate(-a); p.translate(-x, -y);
      p.font = '700 15px ' + TEXTE; p.textAlign = cote < 0 ? 'right' : cote ? 'left' : 'center'; p.textBaseline = 'middle'; liserer(p, distance(dist), x + cote * 22, y + (cote ? 0 : y > cy ? -26 : 26), C.texte);
      return true;
    }
    function epingle(p, x, y, coul, r) {                                      /* une épingle plantée : la pointe est l'endroit */
      p.beginPath(); p.ellipse(x, y, r * 0.55, r * 0.22, 0, 0, 6.3); p.fillStyle = 'rgba(30, 20, 40, .28)'; p.fill();
      p.beginPath(); p.moveTo(x, y); p.bezierCurveTo(x - r * 0.25, y - r * 0.9, x - r, y - r * 1.15, x - r, y - r * 1.95); p.arc(x, y - r * 1.95, r, PI, 0); p.bezierCurveTo(x + r, y - r * 1.15, x + r * 0.25, y - r * 0.9, x, y); p.closePath();
      p.strokeStyle = '#fff'; p.lineWidth = 4.4; p.stroke(); p.fillStyle = coul; p.fill(); rond(p, x, y - r * 1.95, r * 0.42, '#fff');
    }
    function reperes(p, vue, ox, oy, k, l, h, m) {
      var L = vue.portes, i, g, x, y, v = vue.vehicule || (typeof vue.cap === 'number' ? vue : null), A = vue.autres, c = vue.cible, der = -1, vx = 0, vz = 0;
      p.textAlign = 'center'; p.textBaseline = 'middle'; if (v) { vx = nb(v.x, 0) - X0; vz = nb(v.z, 0) - Z0; }
      for (i = L ? L.length - 1 : -1; i >= -1; i--) {                         /* la dernière d'abord ; la prochaine par-dessus toutes */
        if (i < 0) { if (der < 0) break; g = L[der]; } else { g = L[i]; if (!g) continue; if (g.etat === 'prochaine' && der < 0) { der = i; continue; } }
        x = ox + (g.x - X0) * k; y = oy + (g.z - Z0) * k; if (x > -30 && y > -30 && x < l + 30 && y < h + 30) passage(p, g, x, y, k, i < 0 ? der : i);
      }
      if (vue.repere) epingle(p, ox + (vue.repere.x - X0) * k, oy + (vue.repere.z - Z0) * k, C.trace, 9);
      if (c) { x = ox + (c.x - X0) * k; y = oy + (c.z - Z0) * k; g = v ? sqrt((c.x - X0 - vx) * (c.x - X0 - vx) + (c.z - Z0 - vz) * (c.z - Z0 - vz)) : 0; if (!auBord(p, x, y, l, h, m, C.cible, g) && !(der >= 0 && abs(L[der].x - c.x) + abs(L[der].z - c.z) < 3)) epingle(p, x, y, C.cible, 10); }      /* la prochaine porte se voit déjà : pas d'épingle dessus */
      for (i = 0; A && i < A.length; i++) {
        g = A[i]; if (!g) continue; x = ox + (g.x - X0) * k; y = oy + (g.z - Z0) * k; if (x < -20 || y < -20 || x > l + 20 || y > h + 20) continue; fleche(p, x, y, nb(g.cap, 0), 10, g.couleur || C.attente);
        if (g.nom) { p.font = '700 14px ' + TEXTE; p.textAlign = 'center'; liserer(p, String(g.nom).slice(0, 14), x, y + 24, C.texte); }
      }
      if (v) { x = ox + vx * k; y = oy + vz * k; if (!auBord(p, x, y, l, h, m, C.moi, sqrt((x - l / 2) * (x - l / 2) + (y - h / 2) * (y - h / 2)) / k)) { rond(p, x, y, 21, 'rgba(255, 90, 28, .20)'); fleche(p, x, y, nb(v.cap, nb(vue.cap, 0)), 13, C.moi); } }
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
    function echelle(p, h, m, e) {
      var x = 16 + nb(m.g, 0), y = h - 16 - nb(m.b, 0), i = 0, w; while (i < PAS.length - 1 && PAS[i + 1] / e < 132) i++; w = PAS[i] / e;
      p.fillStyle = 'rgba(250, 247, 236, .84)'; p.beginPath(); if (p.roundRect) p.roundRect(x - 8, y - 27, w + 66, 38, 10); else p.rect(x - 8, y - 27, w + 66, 38); p.fill();
      p.fillStyle = '#fff'; p.fillRect(x, y - 4, w, 6); p.fillStyle = C.texte; p.fillRect(x, y - 4, w / 4, 6); p.fillRect(x + w / 2, y - 4, w / 4, 6); p.strokeStyle = C.texte; p.lineWidth = 1.2; p.strokeRect(x, y - 4, w, 6);
      p.font = '700 14px ' + TEXTE; p.textBaseline = 'alphabetic'; p.textAlign = 'left'; p.fillText('0', x, y - 9); p.textAlign = 'right'; p.fillText(PAS[i] < 1000 ? PAS[i] + '\u00a0m' : PAS[i] / 1000 + '\u00a0km', x + w, y - 9);
      x += w + 32; y -= 8; p.beginPath(); p.moveTo(x, y - 14); p.lineTo(x + 6, y + 13); p.lineTo(x, y + 8); p.closePath(); p.fillStyle = C.texte; p.fill(); p.beginPath(); p.moveTo(x, y - 14); p.lineTo(x - 6, y + 13); p.lineTo(x, y + 8); p.closePath(); p.fillStyle = '#fff'; p.fill();
      p.beginPath(); p.moveTo(x, y - 14); p.lineTo(x + 6, y + 13); p.lineTo(x, y + 8); p.lineTo(x - 6, y + 13); p.closePath(); p.strokeStyle = C.texte; p.lineWidth = 1.3; p.stroke(); p.font = '700 14px ' + TITRE; p.textAlign = 'left'; p.fillStyle = C.texte; p.fillText('N', x + 9, y - 3);
    }

    /* ================================================================== 8. les doigts */
    function toucher(px, py, canevas, vue) {
      canevas = canevas || dernier && dernier.c; vue = vue || dernier && dernier.v; if (!canevas || !vue) return null; var q = densite(canevas, vue);
      return { x: nb(vue.x, X0 + cote / 2) + (px - canevas.width / q / 2) * vue.echelle, z: nb(vue.z, Z0 + cote / 2) + (py - canevas.height / q / 2) * vue.echelle };
    }
    function tenir(vue, canevas) {                                            /* jamais plus loin que la carte entière, jamais hors d'elle */
      var q = densite(canevas, vue), l = canevas.width / q, h = canevas.height / q, e = vue.echelle = borne(nb(vue.echelle, 1.6), 0.3, max(1, cote * 1.04 / min(l, h))), a = max(0, cote / 2 - l / 2 * e + 60 * e), b = max(0, cote / 2 - h / 2 * e + 60 * e);
      vue.x = borne(vue.x, X0 + cote / 2 - a, X0 + cote / 2 + a); vue.z = borne(vue.z, Z0 + cote / 2 - b, Z0 + cote / 2 + b); return vue;
    }
    function cadrer(vue, points, canevas) {
      var q = densite(canevas, vue), i, x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (i = 0; i < points.length; i++) if (points[i]) { x0 = min(x0, points[i].x); x1 = max(x1, points[i].x); z0 = min(z0, points[i].z); z1 = max(z1, points[i].z); }
      if (x1 < x0) return vue; vue.x = (x0 + x1) / 2; vue.z = (z0 + z1) / 2; vue.echelle = max(0.8, (x1 - x0) / max(60, canevas.width / q - 120), (z1 - z0) / max(60, canevas.height / q - 110)); return tenir(vue, canevas);
    }
    function mener(canevas, vue, r) {
      r = r || {}; var D = [], bouge = false, vx = 0, vz = 0, tv = 0, img = 0, x0 = 0, y0 = 0, t0 = 0, sale = true, but = null, fini = false, E;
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
      function bas(ev) {
        if (D.length > 1) return; var q = ou(ev); if (!D.length) { bouge = false; x0 = q.x; y0 = q.y; t0 = maintenant(); } else bouge = true;
        D.push({ id: ev.pointerId, x: q.x, y: q.y, t: maintenant() }); vx = vz = 0; but = null; tv = maintenant(); if (canevas.setPointerCapture) try { canevas.setPointerCapture(ev.pointerId); } catch (x) { bouge = bouge || false; }
      }
      function va(ev) {
        var a = doigt(ev.pointerId), b, q, e, d0, d1, u, t, g; if (!a) return; q = ou(ev); e = vue.echelle; t = maintenant();
        if (D.length === 1) {
          if (!bouge) { if (abs(q.x - x0) + abs(q.y - y0) < 9) return; bouge = true; a.x = q.x; a.y = q.y; a.t = t; return; }
          g = max(4, t - a.t) / 1000; vue.x -= (q.x - a.x) * e; vue.z -= (q.y - a.y) * e; u = min(1, g / 0.05); vx += (-(q.x - a.x) * e / g - vx) * u; vz += (-(q.y - a.y) * e / g - vz) * u;
        } else { b = D[0] === a ? D[1] : D[0]; d0 = sqrt((a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y)); d1 = sqrt((q.x - b.x) * (q.x - b.x) + (q.y - b.y) * (q.y - b.y)); grossir(d0 > 8 && d1 > 8 ? d0 / d1 : 1, (a.x + b.x) / 2, (a.y + b.y) / 2, (q.x + b.x) / 2, (q.y + b.y) / 2); }
        a.x = q.x; a.y = q.y; a.t = t; redessiner();
      }
      function haut(ev) {
        var a = doigt(ev.pointerId), t = maintenant(); if (!a) return; D.splice(D.indexOf(a), 1); if (D.length) { D[0].t = t; vx = vz = 0; return; }
        if (t - a.t > 90) vx = vz = 0;                                        /* le doigt s'est arrêté avant de se lever : pas d'élan */
        if (!bouge && ev.type === 'pointerup' && t - t0 < 700) { if (r.surPose) r.surPose(toucher(x0, y0, canevas, vue), x0, y0); } else if (vx || vz) { tv = t; demander(); }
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
      if (mort) return; mort = true; clearTimeout(minuteur); reposer(); base.forEach(function (t) { if (t) t.width = 0; });
      base = []; blocs = []; voies = []; maisons = []; taches = []; d = null; dehors = contour = filLigne = IMG = PIX = plume = null; if (tenu) { tenu(); tenu = null; }
    }

    K.pret = new Promise(function (ok) { tenu = ok; }); K.dessiner = dessiner; K.toucher = toucher; K.mener = mener; K.cadrer = cadrer; K.reposer = reposer; K.detruire = detruire;
    K.stats = function () {
      var n = 0; blocs.forEach(function (b) { n += b && b.n || 0; });
      return { avancement: K.avancement, pris: pris, plusLong: plusLong, courbes: n, sommets: pics.length, noms: noms.length, chemins: compte, raides: raides.length, maisons: (c.lesMurs || []).length, feuilles: nFeuilles, fins: nFins, ecritures: P && P.noms ? P.noms.length : 0 };
    };
    preparer();
    return K;
  }

  var MOD = GG.sim.quadCarte = { creer: creer, _peindre: peindre, _isolignes: isolignes };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
