/*
 * GGgames — jeux 3D : le monde (terrain, mer, ciel, lumière, brume, météo, sol physique).
 *
 *   GG.sim.monde.creer({ donnees, renderer, scene, qualite, progres, depart }) → Promise<m>   (docs/JEUX-3D.md, 4.2)
 *   GG.sim.monde.physique(donnees) → sol et vent seuls, sans THREE ni DOM (tests Node)
 *
 * Organisation du fichier :
 *   1. sol physique et vent (pur calcul) ; 2. atmosphère (pur calcul) ;
 *   3. textures fabriquées ; 4. nuanceurs ; 5. relief lointain ; 6. le monde.
 *
 * Idées directrices
 *   - Le relief est une texture de hauteurs lue par le nuanceur de sommets ; les carreaux (16 × 16 mailles
 *     de 32, 64, 128 ou 256 m) partagent la même géométrie, un appel de dessin par tuile photo. Les
 *     sommets glissent d'un niveau au suivant, puis se confondent avec ceux du niveau grossier : pas de
 *     trou, pas de saut. Près de l'avion la surface dessinée est exactement celle de hauteur(x, z).
 *   - Ciel et brume lisent la même petite table (calculée ici, diffusion simple + multiple) : un point
 *     très lointain prend exactement la couleur du ciel derrière lui.
 *   - Unités de lumière : éclairement du soleil hors atmosphère ≈ 4 ; toutes les couleurs sont linéaires. Au
 *     crépuscule l'éclairage est relevé (gain) plutôt que l'exposition : une lampe d'émission 1 garde le même éclat.
 *   - Reflets (scene.environment) : ciel, nuages, mer, terre, villes et pistes tels qu'on les voit d'ici, à travers la brume. Refaits
 *     par petits morceaux quand la lumière ou l'altitude change, et tous les kilomètres environ, au plus une fois toutes les huit secondes.
 *
 * En plus de docs/JEUX-3D.md, 4.2 :
 *   m.gabarit(d)      demi-taille (m) de l'avion suivi, pour que la carte d'ombres le contienne (les modèles l'appellent) ; m.grainOmbre : m par point
 *   m.lueur(k)        0..1 : un éclair illumine tout le paysage ; à redonner à chaque image (decor.eclair s'en charge)
 *   m.meteoActuelle, m.uniformes   lecture seule : météo du moment, lumière et brume partagées avec le décor et les modèles
 *
 * L'Europe : creer({ …, europe: { base, origine: {x, z} } })   (docs/EUROPE.md, 5.3)
 *   Le sol est alors celui de europe.js (E), le paysage celui de europe-sol.js (S) ; ce fichier garde le ciel, la lumière, la mer, la zone
 *   détaillée de la Côte d'Azur et ce qui les relie. Sans « europe », pas un nombre ni une ligne de nuanceur ne change.
 *   m.origine            coin absolu des coordonnées locales, objet vivant ; m.deplacer(dx, dz) le déplace, dans la même image que tout le reste
 *   m.lieu, m.nord()     soleil, lune, étoiles et nord vrai d'ici ; suivent l'avion d'eux-mêmes
 *   m.meteo({ sol })     altitude du terrain où l'on a mesuré la visibilité ; en vol, un petit changement passe en tâche de fond
 *   m.phase(periode)     accroche un motif du sol à l'absolu sans perdre de précision loin de l'origine ; m.uniformesSol(plus), m.glsl : de quoi peindre un sol
 *   m.croisiere(oui)     temps accéléré : on ne demande plus rien de neuf ; m.etat() : la zone (0 elle dort … 3 elle est entière), le sol voisin, la mémoire
 *   La zone dort à plus de 34 km (textures rendues à la carte graphique), se réveille à 30, sans à-coup ; jamais si ses photos manquent.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mel(a, b, t) { return a + (b - a) * t; }
  function hasard(graine) {
    var a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  var RAD = Math.PI / 180;

  /* ================================================================== 1. sol physique et vent */

  /* bruit cohérent à trois composantes (−1..1), lissé, sans table ni allocation : résultat dans B3 */
  var B3 = [0, 0, 0];
  function bruit3(x, y, z) {
    var ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
    var fx = x - ix, fy = y - iy, fz = z - iz;
    fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
    var a = 0, b = 0, c = 0, i, h, p;
    for (i = 0; i < 8; i++) {
      h = Math.imul(ix + (i & 1), 0x27d4eb2d) ^ Math.imul(iy + ((i >> 1) & 1), 0x165667b1) ^ Math.imul(iz + (i >> 2), 0x5bd1e995);
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); h ^= h >>> 15;
      p = (i & 1 ? fx : 1 - fx) * (i & 2 ? fy : 1 - fy) * (i & 4 ? fz : 1 - fz);
      a += p * ((h & 1023) / 511.5 - 1); b += p * (((h >>> 10) & 1023) / 511.5 - 1); c += p * (((h >>> 20) & 1023) / 511.5 - 1);
    }
    B3[0] = a; B3[1] = b; B3[2] = c;
  }

  /* seuils décalés des pistes de la zone, que monde.json ne dit pas : mètres de chaussée avant chaque seuil. decor.js les dessine, physique les aplanit et les donne aux roues */
  var AVANT = { 'cannes-17': [123, 350] };

  /*
   * physique(donnees) : tout est calculé avant de rendre la main.
   * physique(donnees, true) : les gros calculs sont rendus dans .travaux [{n, f(i)}], à dérouler dans l'ordre.
   */
  function physique(donnees, differe) {
    var travaux = [];
    var M = donnees.monde, Z = M.zone, R = donnees.relief, D = donnees.rivage, L = donnees.loin, V = donnees.vegetation;
    var pas = R.meta.pas, nx = R.meta.l, nz = R.meta.h, n = nx * nz, i, j;
    var H = new Float32Array(n), u = R.meta.unite, brut = R.y, dv = new Float32Array(n);
    travaux.push({ n: nz, f: function (j) { for (var i = j * nx, f = i + nx; i < f; i++) H[i] = brut[i] * u; } });

    /* --- rivage : distance signée en mètres, négative en mer --- */
    var rl = D.meta.l, rh = D.meta.h, rp = D.meta.pas, rd = D.d, cran = D.meta.cran, zero = D.meta.zero;
    function distRivage(x, z) {
      var gx = (x - Z.x0) / rp - 0.5, gz = (z - Z.z0) / rp - 0.5;
      if (gx < -0.5 || gz < -0.5 || gx > rl - 0.5 || gz > rh - 0.5) return hauteurBande(x, z) > 0.5 ? 254 : -254;
      gx = borne(gx, 0, rl - 1.001); gz = borne(gz, 0, rh - 1.001);
      var a = gx | 0, b = gz | 0, fx = gx - a, fz = gz - b, q = b * rl + a;
      return ((rd[q] * (1 - fx) + rd[q + 1] * fx) * (1 - fz) + (rd[q + rl] * (1 - fx) + rd[q + rl + 1] * fx) * fz - zero) * cran;
    }

    /* --- pistes : le relief est arrondi au quart de mètre, on remet un plan exact sous chacune --- */
    var pistes = M.pistes.map(function (q) {
      var dx = q.b.x - q.a.x, dz = q.b.z - q.a.z, lg = Math.sqrt(dx * dx + dz * dz), av = q.avant || AVANT[q.id] || [0, 0];
      return { id: q.id, aero: q.aero, ax: q.a.x, az: q.a.z, ay: q.a.y, by: q.b.y, ux: dx / lg, uz: dz / lg, lg: lg, demi: q.largeur / 2, av0: av[0] || 0, av1: av[1] || 0, surface: q.surface };
    });
    travaux.push({ n: pistes.length, f: function (p) {
      var i, j, k, q = pistes[p], e0 = Math.max(60, q.av0 + 34), e1 = Math.max(60, q.av1 + 34), marge = q.demi + 40 + 90, suit = q.av0 || q.av1 ? 0 : 40 / q.lg;      // suit : la pente se prolonge, sauf sous les seuils décalés, dessinés à plat
      var bx0 = Math.min(q.ax - q.ux * e0, q.ax + q.ux * (q.lg + e1)) - marge, bx1 = Math.max(q.ax - q.ux * e0, q.ax + q.ux * (q.lg + e1)) + marge;
      var bz0 = Math.min(q.az - q.uz * e0, q.az + q.uz * (q.lg + e1)) - marge, bz1 = Math.max(q.az - q.uz * e0, q.az + q.uz * (q.lg + e1)) + marge;
      var i0 = Math.max(0, Math.floor((bx0 - Z.x0) / pas)), i1 = Math.min(nx - 1, Math.ceil((bx1 - Z.x0) / pas));
      var j0 = Math.max(0, Math.floor((bz0 - Z.z0) / pas)), j1 = Math.min(nz - 1, Math.ceil((bz1 - Z.z0) / pas));
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        k = j * nx + i;
        if (H[k] <= 0) continue;
        var X = Z.x0 + i * pas - q.ax, Y = Z.z0 + j * pas - q.az, t = X * q.ux + Y * q.uz, s = Math.abs(-X * q.uz + Y * q.ux);
        var hors = Math.sqrt(Math.pow(Math.max(s - (q.demi + 40), 0), 2) + Math.pow(Math.max(-t - e0, t - q.lg - e1, 0), 2));
        var w = borne(1 - hors / 90, 0, 1); w = w * w * (3 - 2 * w);
        if (w > 0) H[k] = H[k] * (1 - w) + (q.ay + (q.by - q.ay) * borne(t / q.lg, -suit, 1 + suit)) * w;
      }
    } });

    /* --- trait de côte : les sommets en mer voisins de la terre passent sous l'eau, de sorte que la surface
       coupe le niveau zéro à l'endroit du rivage (sinon la mer remonterait sur les falaises) --- */
    travaux.push({ n: nz, f: function (j) {
      for (var i = 0, k = j * nx; i < nx; i++, k++) {
        dv[k] = distRivage(Z.x0 + i * pas, Z.z0 + j * pas);
        if (dv[k] < -1 && H[k] < 1.5) H[k] = 0;
      }
    } });
    travaux.push({ n: nz - 2, f: function (j) {
      for (var i = 1; i < nx - 1; i++) {
        var k = (j + 1) * nx + i, creux = 0;
        if (H[k] !== 0 || dv[k] >= 0 || dv[k] < -48) continue;
        for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) {
          var kv = k + b * nx + a, hv = H[kv];
          if (hv > 0.2) creux = Math.max(creux, hv * -dv[k] / Math.max(dv[kv], 3));
        }
        if (creux > 0) H[k] = -borne(creux, 0.3, 45);
      }
    } });
    travaux.push({ n: 1, f: function () { dv = brut = null; if (R.jetable) R.y = null; } });      // 8,8 Mo qui ne servaient qu'à ces deux passes ; et les hauteurs d'origine, si celui qui les donne n'en a plus besoin (la voiture)

    /* --- relief lointain, retouché plus bas pour se raccorder au bord de la zone --- */
    var ll = L.meta.l, lp = L.meta.pas, lx0 = M.loin.x0, lz0 = M.loin.z0, HL = new Float32Array(ll * ll);
    for (i = 0; i < HL.length; i++) HL[i] = L.y[i] * L.meta.unite;
    function hauteurLoin(x, z) {
      var gx = (x - lx0) / lp, gz = (z - lz0) / lp;
      if (gx < 0 || gz < 0 || gx > ll - 1 || gz > ll - 1) return 0;      // plus loin, l'image ne montre que la mer
      gx = Math.min(gx, ll - 1.001); gz = Math.min(gz, ll - 1.001);
      var a = gx | 0, b = gz | 0, fx = gx - a, fz = gz - b, q = b * ll + a;
      return (HL[q] * (1 - fx) + HL[q + 1] * fx) * (1 - fz) + (HL[q + ll] * (1 - fx) + HL[q + ll + 1] * fx) * fz;
    }
    /*
     * L'image ne garde de cette grille que les triangles utiles à l'œil. relieurLoin note dans « coupes » ceux qu'il a partagés : le sol que l'on touche redescend le même arbre,
     * jusqu'au triangle que l'on voit. Sans cette image (les essais, ou l'Europe, qui a ses tuiles), la grille répond telle quelle.
     */
    var pays = { H: HL, n: ll, pas: lp, x0: lx0, z0: lz0, coupes: null };
    function hauteurPays(x, z) {
      var F = pays.coupes, m = ll - 1, gx = (x - lx0) / lp, gz = (z - lz0) / lp, ax = 0, ay = 0, bx = m, by = m, cx = m, cy = 0, mx, my, k, u, v;
      if (!F || gx < 0 || gz < 0 || gx > m || gz > m) return hauteurLoin(x, z);
      if (gz > gx) { ax = ay = cy = m; bx = by = cx = 0; }
      while (Math.abs(ax - cx) + Math.abs(ay - cy) > 1) {      // a et b : les bouts du grand côté ; c : l'angle droit
        mx = (ax + bx) >> 1; my = (ay + by) >> 1; k = my * ll + mx;
        if (!(F[k >> 3] >> (k & 7) & 1)) break;
        u = (gx - mx) * (ax - bx) + (gz - my) * (ay - by);     // du côté de a, ou de celui de b
        if (u >= 0) { bx = ax; by = ay; ax = cx; ay = cy; } else { ax = bx; ay = by; bx = cx; by = cy; }
        cx = mx; cy = my;
      }
      k = (ax - cx) * (ax - cx) + (ay - cy) * (ay - cy); u = ((gx - cx) * (ax - cx) + (gz - cy) * (ay - cy)) / k; v = ((gx - cx) * (bx - cx) + (gz - cy) * (by - cy)) / k;
      return HL[cy * ll + cx] * (1 - u - v) + HL[ay * ll + ax] * u + HL[by * ll + bx] * v;
    }
    var x1 = Z.x0 + Z.l, z1 = Z.z0 + Z.h;
    (function () {
      /* écart entre les deux reliefs sur le bord, adouci le long du bord, puis reporté vers l'extérieur en s'effaçant */
      function bord(x, z) {                          // moyenne sur ± 600 m du relief fin le long du bord le plus proche
        var s = 0, c = 0, o, ouest = Math.min(Math.abs(x - Z.x0), Math.abs(x - x1)) < Math.min(Math.abs(z - Z.z0), Math.abs(z - z1));
        for (o = -500; o <= 500; o += 125) {
          var bx = borne(ouest ? x : x + o, Z.x0, x1), bz = borne(ouest ? z + o : z, Z.z0, z1);
          s += Math.max(0, hauteurZone(bx, bz)) - hauteurLoin(bx, bz); c++;
        }
        return s / c;
      }
      var corr = new Float32Array(HL.length);
      travaux.push({ n: ll, f: function (jj) { for (var ii = 0; ii < ll; ii++) {
        var x = lx0 + ii * lp, z = lz0 + jj * lp, px = borne(x, Z.x0, x1), pz = borne(z, Z.z0, z1);
        var ex = x - px, ez = z - pz, d = Math.sqrt(ex * ex + ez * ez);
        if (d > 7000) continue;
        if (d === 0) { corr[jj * ll + ii] = Math.max(0, hauteurZone(x, z)) - HL[jj * ll + ii]; continue; }
        var mer = HL[jj * ll + ii] <= 0;
        corr[jj * ll + ii] = mer && d > 500 ? 0 : bord(px, pz) * (1 - lisse(0, 7000, d));
      } } });
      travaux.push({ n: 1, f: function () { for (var i = 0; i < HL.length; i++) if (corr[i]) HL[i] = Math.max(0, HL[i] + corr[i]); } });
    })();

    /* même découpage en triangles que le dessin : diagonale nord-ouest → sud-est */
    function hauteurZone(x, z) {
      var gx = borne((x - Z.x0) / pas, 0, nx - 1.0001), gz = borne((z - Z.z0) / pas, 0, nz - 1.0001);
      var a = gx | 0, b = gz | 0, fx = gx - a, fz = gz - b, q = b * nx + a, h0 = H[q], h2 = H[q + nx + 1], h;
      if (fz >= fx) { h = H[q + nx]; return h0 + (h - h0) * fz + (h2 - h) * fx; }
      h = H[q + 1]; return h0 + (h - h0) * fx + (h2 - h) * fz;
    }
    function dedans(x, z) { return x >= Z.x0 && x <= x1 && z >= Z.z0 && z <= z1; }
    /*
     * Entre le bord de la zone (un sommet tous les 32 m) et le premier rang de la grille lointaine (tous les 400 m), l'image montre une bande cousue :
     * voir « bande », dans relieurLoin. Le sol que l'on touche y est celui que l'on voit, triangle par triangle ; lue telle quelle, la grille lointaine
     * faisait au bord une marche de 11 à 21 m en médiane selon le côté, de 114 m au pire.
     */
    var ti0 = Math.floor((Z.x0 - lx0) / lp), ti1 = Math.ceil((x1 - lx0) / lp), tj0 = Math.floor((Z.z0 - lz0) / lp), tj1 = Math.ceil((z1 - lz0) / lp);
    var X0 = lx0 + ti0 * lp, X1 = lx0 + ti1 * lp, Z0 = lz0 + tj0 * lp, Z1 = lz0 + tj1 * lp;
    function hauteurBande(x, z) {
      var nord = (Z.z0 - z) / (Z.z0 - Z0), est = (x - x1) / (X1 - x1), sud = (z - z1) / (Z1 - z1), ouest = (Z.x0 - x) / (Z.x0 - X0);
      var u = Math.max(nord, est, sud, ouest), v = 1 - u, ns, ne, nf, w, k, dk, l, dl, a, i, f;                     // u : 0 au bord de la zone, 1 au premier rang lointain
      if (u >= 1) return hauteurPays(x, z);
      /* w : le chemin fait le long de ce côté depuis son coin de départ ; k, l : ses sommets dans les deux grilles, dans l'ordre où l'image les coud */
      if (u === nord) { w = x - v * Z.x0 - u * X0; k = 0; dk = 1; l = tj0 * ll + ti0; dl = 1; }
      else if (u === est) { w = z - v * Z.z0 - u * Z0; k = nx - 1; dk = nx; l = tj0 * ll + ti1; dl = ll; }
      else if (u === sud) { w = v * x1 + u * X1 - x; k = n - 1; dk = -1; l = tj1 * ll + ti1; dl = -1; }
      else { w = v * z1 + u * Z1 - z; k = n - nx; dk = -nx; l = tj1 * ll + ti0; dl = -ll; }
      ns = dk === 1 || dk === -1; ne = ns ? ti1 - ti0 : tj1 - tj0; nf = ns ? nx - 1 : nz - 1;                       // carreaux lointains et mailles fines de ce côté
      a = borne(Math.floor(w * ne / (v * nf * pas + u * ne * lp)), 0, ne - 1);
      i = Math.ceil((a + 1) * nf / ne) - 1;                                                                          // la pointe du triangle posé sur ce carreau ; en mer l'image ne garde qu'un sommet sur quatre
      while (i & 3 && !(H[k + (i - 1) * dk] > 0 || H[k + i * dk] > 0 || H[k + (i + 1) * dk] > 0)) i--;
      if (w - u * a * lp > v * i * pas) {
        f = (w - v * i * pas) / (u * lp) - a;
        if (f < 1) return v * Math.max(0, H[k + i * dk]) + u * (HL[l + a * dl] * (1 - f) + HL[l + (a + 1) * dl] * f);
        a++;
      }
      f = borne((w - u * a * lp) / (v * pas), 0, nf - 0.0001); i = f | 0; f -= i;
      return v * (Math.max(0, H[k + i * dk]) * (1 - f) + Math.max(0, H[k + (i + 1) * dk]) * f) + u * HL[l + a * dl];
    }
    function hauteur(x, z) {
      var h = dedans(x, z) ? hauteurZone(x, z) : hauteurBande(x, z);
      return h > 0 ? h : 0;
    }
    /* sans la bande : les ondes de la météo (avion-meteo.js) lisent tout le pays par points espacés d'un kilomètre ; l'air des missions doit rester le même */
    hauteur.large = function (x, z) { var h = dedans(x, z) ? hauteurZone(x, z) : hauteurLoin(x, z); return h > 0 ? h : 0; };
    function normale(x, z, s) {
      s = s || { x: 0, y: 1, z: 0 };
      var gx, gz, a, b, q, dx, dz, e = lp;
      if (dedans(x, z)) {
        gx = borne((x - Z.x0) / pas, 0, nx - 1.0001); gz = borne((z - Z.z0) / pas, 0, nz - 1.0001);
        a = gx | 0; b = gz | 0; q = b * nx + a;
        var h0 = H[q], h2 = H[q + nx + 1], h;
        if (gz - b >= gx - a) { h = H[q + nx]; dx = h2 - h; dz = h - h0; } else { h = H[q + 1]; dx = h - h0; dz = h2 - h; }
        if (h0 + dx * (gx - a) + dz * (gz - b) <= 0) dx = dz = 0;       // le plan d'eau
        dx /= pas; dz /= pas;
      } else if (pays.coupes || x > X0 && x < X1 && z > Z0 && z < Z1) {
        dx = (hauteur(x + 1, z) - hauteur(x - 1, z)) / 2; dz = (hauteur(x, z + 1) - hauteur(x, z - 1)) / 2;
      } else {
        dx = (hauteurLoin(x + e, z) - hauteurLoin(x - e, z)) / (2 * e); dz = (hauteurLoin(x, z + e) - hauteurLoin(x, z - e)) / (2 * e);
      }
      var l = 1 / Math.sqrt(1 + dx * dx + dz * dz);
      s.x = -dx * l; s.y = l; s.z = -dz * l;
      return s;
    }
    function piste(x, z, m) {                          // m : marge en mètres (facultatif)
      m = m || 0;
      for (var p = 0; p < pistes.length; p++) {
        var q = pistes[p], X = x - q.ax, Y = z - q.az, t = X * q.ux + Y * q.uz;
        if (t < -q.av0 - m || t > q.lg + q.av1 + m) continue;
        if (Math.abs(-X * q.uz + Y * q.ux) <= q.demi + m) return q;
      }
      return null;
    }
    var vl = V.meta.l, vh = V.meta.h, vp = V.meta.pas, vv = V.v;
    function vegetation(x, z) {
      var a = Math.floor((x - Z.x0) / vp), b = Math.floor((z - Z.z0) / vp);
      return a < 0 || b < 0 || a >= vl || b >= vh ? 0 : vv[b * vl + a];
    }

    /* --- densité bâtie, tous les 64 m : routes et bâtiments (type de sol, grain « ville », lueur de nuit) --- */
    var ul = Math.round(Z.l / 64), uh = Math.round(Z.h / 64), ville = new Uint8Array(ul * uh);
    (function () {
      var g = new Float32Array(ul * uh), rt = donnees.routes, bt = donnees.batiments, kb = 0;
      function plus(x, z, v) {
        var a = Math.floor(x / 64), b = Math.floor(z / 64);
        if (a >= 0 && b >= 0 && a < ul && b < uh) g[b * ul + a] += v;
      }
      if (rt) travaux.push({ n: 1, f: function () {
        for (var i = 0, k = 0, c; i < rt.nb.length; i++) {
          for (c = 0; c < rt.nb[i]; c++, k++) {
            if (!c) continue;
            var ex = rt.x[k] - rt.x[k - 1], ez = rt.z[k] - rt.z[k - 1], lg = Math.sqrt(ex * ex + ez * ez), m = Math.max(1, Math.round(lg / 48));
            for (var s = 0; s < m; s++) plus(rt.x[k - 1] + ex * (s + 0.5) / m, rt.z[k - 1] + ez * (s + 0.5) / m, 0.05 * (6 - rt.imp[i]) * Math.min(1, lg / 48));
          }
        }
      } });
      if (bt) travaux.push({ n: bt.nb.length, f: function (c) {
        var nxb = bt.meta.nx, x = (c % nxb) * 2048, z = Math.floor(c / nxb) * 2048;
        for (var i = 0, k = kb; i < bt.nb[c]; i++, k++) plus(x + bt.x[k] / 8, z + bt.z[k] / 8, 0.05 + bt.L[k] * bt.l[k] * Math.min(bt.h[k], 40) / 60000);
        kb = k;
      } });
      travaux.push({ n: uh, f: function (z) { for (var x = 0; x < ul; x++) {
        var t = 0, w = 0;
        for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) {
          if (z + b < 0 || z + b >= uh || x + a < 0 || x + a >= ul) continue;
          var y = (a ? 1 : 2) * (b ? 1 : 2); w += y; t += y * g[(z + b) * ul + x + a];
        }
        ville[z * ul + x] = Math.round(255 * (1 - Math.exp(-2.2 * t / w)));
      } } });
    })();
    function densiteVille(x, z) {
      var a = Math.floor((x - Z.x0) / 64), b = Math.floor((z - Z.z0) / 64);
      return a < 0 || b < 0 || a >= ul || b >= uh ? 0 : ville[b * ul + a] / 255;
    }

    /* sol() rend un objet d'une petite réserve : aucun déchet, valable le temps d'une image */
    var reserve = [], tour = 0;
    for (i = 0; i < 24; i++) reserve.push({ y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null });
    var nn = { x: 0, y: 1, z: 0 };
    function sol(x, z, s) {
      s = s || reserve[tour = (tour + 1) % 24];
      s.y = hauteur(x, z);
      normale(x, z, nn); s.nx = nn.x; s.ny = nn.y; s.nz = nn.z;
      var q = piste(x, z, 0);
      s.piste = q ? q.id : null;
      if (q) { s.type = 'piste'; return s; }
      if (distRivage(x, z) < 0) { s.type = 'mer'; return s; }
      if (piste(x, z, 170)) { s.type = 'herbe'; return s; }
      var v = vegetation(x, z), cv = (v & 63) / 63, ty = v >> 6;
      s.type = cv > 0.45 && ty < 2 ? 'foret' : densiteVille(x, z) > 0.42 ? 'ville' : cv > 0.12 ? 'herbe' : 'terre';
      return s;
    }

    /* --- vent --- */
    var W = { de: 270, force: 2, rafales: 0, dx: 1, dz: 0, thermique: 0 };
    function reglerVent(o) {
      if (!o) return;
      if (o.de !== undefined) W.de = +o.de || 0;
      if (o.force !== undefined) W.force = Math.max(0, +o.force || 0);
      if (o.rafales !== undefined) W.rafales = Math.max(0, +o.rafales || 0);
      W.dx = -Math.sin(W.de * RAD); W.dz = Math.cos(W.de * RAD);
    }
    /*
     * force : vent moyen à 10 m du sol (m/s) ; rafales : ce que les rafales ajoutent au plus fort (m/s).
     * La turbulence est un bruit continu emporté par le vent moyen : deux points proches, deux instants
     * proches donnent des valeurs proches, quel que soit le rythme d'appel.
     */
    /* ventSur({hauteur, distRivage, origine}) → vent(x, y, z, t, sortie) au-dessus d'un autre sol ; x, z sont comptés depuis « origine », les tourbillons restent accrochés au sol absolu */
    function ventSur(q) {
      var hauteur = q.hauteur, distRivage = q.distRivage, O = q.origine || { x: 0, z: 0 }, horloges = [];
      /*
       * En Europe le vent change en route : les tourbillons, emportés depuis des heures, repartent d'où ils en étaient (px, pz) au lieu de sauter de
       * plusieurs kilomètres. Le vol, le décor et la manche à air ne comptent pas depuis le même instant : chacun son horloge, la dernière servie en tête.
       */
      function horloge(t, vx, vz) {
        var i = 0, h; while (i < horloges.length && Math.abs(t - horloges[i].t) > 5) i++;
        h = i < horloges.length ? horloges[i] : { t: t, ux: vx, uz: vz, px: 0, pz: 0 };
        if (i) { horloges.splice(i, 1); horloges.unshift(h); if (horloges.length > 4) horloges.pop(); } else if (!horloges.length) horloges.push(h);
        if (vx !== h.ux || vz !== h.uz) { h.px += (h.ux - vx) * 0.9 * h.t; h.pz += (h.uz - vz) * 0.9 * h.t; h.ux = vx; h.uz = vz; }
        h.t = t;
        return h;
      }
      return function (x, y, z, t, s) {
        s = s || { x: 0, y: 0, z: 0 };
        var sol = hauteur(x, z), h = Math.max(y - sol, 0.3), mer = distRivage(x, z) < 0, z0 = mer ? 0.002 : 0.06, U = W.force;
        var g = borne(Math.log((h + z0) / z0) / Math.log((10 + z0) / z0), 0, 1.5);
        var ax = W.dx, az = W.dz;
        /* pente vue par le vent, abri derrière une crête */
        var pente = (hauteur(x + ax * 260, z + az * 260) - hauteur(x - ax * 260, z - az * 260)) / 520;
        var crete = Math.max(hauteur(x - ax * 700, z - az * 700), hauteur(x - ax * 1500, z - az * 1500));
        var abri = lisse(-60, 260, crete - y), bas = Math.exp(-h / 380);
        var monte = U * g * borne(pente, -0.45, 0.45) * bas * 0.75;
        var sous = Math.min(1, lisse(0.04, 0.32, -pente) * bas + abri);
        var sig = U * ((mer ? 0.035 : 0.06) + (mer ? 0.05 : 0.10) * Math.exp(-h / 260) + 0.22 * sous) + W.thermique * (mer ? 0.2 : 1) * lisse(5, 200, h);
        sig *= lisse(-2, 14, h);
        var tx = x + O.x - ax * U * 0.9 * t, tz = z + O.z - az * U * 0.9 * t, bx = 0, by = 0, bz = 0, h1 = q.origine ? horloge(t, ax * U, az * U) : null;
        if (h1) { tx -= h1.px; tz -= h1.pz; }
        bruit3(tx / 410, y / 260 + t * 0.021, tz / 410); bx += B3[0] * 1.5; by += B3[1] * 1.2; bz += B3[2] * 1.5;
        bruit3(tx / 128 + 31, y / 90 + t * 0.06, tz / 128); bx += B3[0]; by += B3[1] * 1.1; bz += B3[2];
        bruit3(tx / 41, y / 34 + t * 0.17, tz / 41 + 77); bx += B3[0] * 0.5; by += B3[1] * 0.6; bz += B3[2] * 0.5;
        bruit3(tx / 900 + 7, t / 23, tz / 900);
        var raf = Math.max(0, B3[0] * 1.35 + 0.1) * W.rafales * Math.min(1, g) + U * g * (1 - 0.45 * abri), dev = B3[1] * 0.16 * Math.min(1, W.rafales / 6 + 0.25);
        s.x = (ax - az * dev) * raf + bx * sig;
        s.z = (az + ax * dev) * raf + bz * sig;
        s.y = monte + by * sig * Math.min(1, h / 40);
        return s;
      };
    }
    var vent = ventSur({ hauteur: hauteur, distRivage: distRivage });
    reglerVent({});
    if (!differe) for (i = 0; i < travaux.length; i++) for (j = 0; j < travaux[i].n; j++) travaux[i].f(j);

    return {
      travaux: travaux,
      hauteur: hauteur, normale: normale, sol: sol, distRivage: distRivage, vent: vent, ventSur: ventSur, reglerVent: reglerVent, meteoVent: W,
      vegetation: vegetation, densiteVille: densiteVille, piste: piste, dedans: dedans, pistes: M.pistes, zone: Z,
      grille: { H: H, nx: nx, nz: nz, pas: pas }, loin: pays, ville: { d: ville, l: ul, h: uh, pas: 64 }
    };
  }

  /* ================================================================== 2. atmosphère */
  /*
   * Table du ciel : 64 × 64 demi-flottants, lue par tous les nuanceurs (fonction mCielDe).
   *   colonne : sin(écart d'azimut avec le soleil / 2)      (fine près du soleil)
   *   ligne   : 15 = horizon ; au-dessus, 15 + 48 √(y) ; au-dessous, 15 − 15 √(−y)   (fine à l'horizon)
   * Au-dessus de l'horizon : luminance du ciel. Au-dessous : couleur de la brume saturée dans cette
   * direction (lumière diffusée ÷ (1 − transmission)), celle que prend un objet infiniment loin.
   */
  var NL = 64, NHAUT = 48, NBAS = 15, RT = 6360000, HR = 8000;
  var BR = [5.8e-6, 13.5e-6, 33.1e-6], BO = [0.65e-6 * 15000, 1.88e-6 * 15000, 0.085e-6 * 15000], E0 = [3.72, 3.95, 4.32];

  /* épaisseur d'air traversée vers l'espace (approximation de Chapman, valable sous l'horizon) */
  function masseAir(X, h, c) {
    var a = Math.sqrt(1.5708 * (X + h));
    if (c >= 0) return a / ((a - 1) * c + 1) * Math.exp(-h);
    var x0 = Math.sqrt(1 - c * c) * (X + h), a0 = Math.sqrt(1.5708 * x0);
    return Math.max(0, 2 * a0 * Math.exp(Math.min(X - x0, 30)) - a / (1 - (a - 1) * c) * Math.exp(-h));
  }
  /* juste : l'éclairement du ciel sans le coup de vivacité donné à son image (l'Europe : des rochers à l'ombre, gris et non bleus) */
  function atmosphere(juste) {
    var P = { y0: 100, sel: 0.6, visibilite: 40000, nuages: 0.2, nuit: 0, lune: 0 };
    var lut = new Float32Array(NL * NL * 4), vraie = juste ? new Float32Array(NL * NL * 4) : null, res = {
      soleil: [1, 1, 1], soleilHaut: [1, 1, 1], soleilCime: [1, 1, 1], ciel: [0.3, 0.4, 0.6], sol: [0.1, 0.1, 0.1], moyenne: [0, 0, 0],
      bA: 1e-4, hA: 1200, voile: 0, brouillard: 0
    };
    var T = [0, 0, 0], L1 = [0, 0, 0], K = [0, 0, 0], Am = [0, 0, 0], bA, hA, bF, hF, gain = 1, gris = [0, 0, 0], Lf = [0, 0, 0];

    /* doux : pour la lumière qui sera diffusée, une part de ce que l'air retire au rayon direct arrive quand même */
    function versSoleil(h, mu, avecBrouillard, doux) {
      h = Math.max(h, 0);
      var mr = masseAir(RT / HR, h / HR, mu) * HR * (doux ? 0.72 : 1), ma = masseAir(RT / hA, h / hA, mu) * hA * bA, i;
      if (avecBrouillard && bF > 0) ma += masseAir(RT / hF, h / hF, mu) * hF * bF;
      var sz = (RT + h) / (RT + 25000), oz = h > 40000 ? 0 : 1 / Math.sqrt(Math.max(0.004, 1 - sz * sz * (1 - mu * mu)));
      for (i = 0; i < 3; i++) T[i] = Math.exp(-Math.min(60, BR[i] * mr + ma + BO[i] * oz));
      return T;
    }
    /* un rayon : luminance diffusée dans L1, transmission de l'air dans K ; sans second ordre si Am est nul */
    function rayon(y, cg, bas, nb) {
      var r0 = RT + P.y0, fin, i, k, mu = P.sel;
      if (!bas) { var rh = RT + 70000; fin = -r0 * y + Math.sqrt(r0 * r0 * y * y + rh * rh - r0 * r0); } else fin = Math.min(P.y0 / Math.max(-y, 1e-4), 350000);
      var pr = 0.0596831 * (1 + cg * cg), g = 0.77, pa = 0.0795775 * (1 - g * g) / Math.pow(1 + g * g - 2 * g * cg, 1.5) * 0.86 + 0.0795775 * 0.14;
      var tr = 0, ta = 0, prec = 0;
      L1[0] = L1[1] = L1[2] = 0;
      for (i = 0; i < nb; i++) {
        var x = (i + 1) / nb, t1 = fin * x * x, t = (prec + t1) / 2, ds = t1 - prec, r, h, mus;
        prec = t1;
        if (bas) { h = P.y0 + t * y; mus = mu + t * cg / RT; } else { r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * y); h = r - RT; mus = (mu * r0 + t * cg) / r; }
        var dr = Math.exp(-h / HR) * ds, da = Math.exp(-h / hA) * bA * ds;
        versSoleil(h, mus, false, true);
        for (k = 0; k < 3; k++) {
          var ext = BR[k] * dr + da, att = Math.exp(-(BR[k] * tr + ta + ext * 0.5));
          L1[k] += att * (T[k] * E0[k] * gain * (BR[k] * dr * pr + da * 0.93 * pa) + Am[k] * (BR[k] * dr + da * 0.72));
        }
        tr += dr; ta += da;
      }
      for (k = 0; k < 3; k++) K[k] = Math.exp(-(BR[k] * tr + ta));
    }
    function hg(c, g) { return (1 - g * g) / Math.pow(1 + g * g - 2 * g * c, 1.5); }
    /* l'Europe : ce qu'un regard de pente y traverse de brouillard autour d'une Terre ronde. Vue de haut, la couche s'éteint en fondu au-dessus de l'horizon
       vrai ; sur une Terre plate, elle finirait net à l'horizontale. G : de la caméra à l'infini, en montant de v ; le regard qui rase le sol (r = 0)
       en a la moitié devant lui, celui qui passe plus haut les deux, en fondu : l'horizon ne saute pas quand on monte. Et de haut (dessus), elle prend le ton de la
       brume qui la couvre dès que celle-ci est plus claire (part) : quand le soleil baisse, elle ne fait pas une bande sombre sous le ciel */
    function couche(y) {
      var q = Math.sqrt(RT / hF), u = Math.abs(y) * q, x = P.y0 / hF, r = u * u / 2 - x, e = Math.exp(-x);
      function G(v) { return 2 * hF * q / (v + Math.sqrt(v * v + 2.546)); }
      return y >= 0 ? bF * e * G(u) : bF * ((r > 0 ? G(Math.sqrt(2 * r)) : G(0) * Math.exp(r) * (2 - Math.exp(4 * r))) - e * G(u));
    }

    /* prépare un calcul : lumières, second ordre, brouillard, voile */
    function preparer(o) {
      var k, i, j;
      P.y0 = Math.max(o.y0, 4); P.sel = o.sel; P.visibilite = borne(o.visibilite, 500, 90000); P.nuages = o.nuages; P.nuit = o.nuit; P.lune = o.lune;
      var v = P.visibilite, total = 3.912 / v;
      /* par temps clair, on compte la visibilité large : au sens strict (2 % de contraste), 40 km feraient déjà laiteux à 15 km */
      bA = Math.max(3.912 / (Math.max(v, 12000) * mel(1, 1.38, lisse(12000, 40000, v))) - 1.35e-5, 1.6e-5); hA = 1250;
      bF = Math.max(0, total - bA - 1.35e-5); if (v > 11500) bF = 0;
      hF = mel(330, 900, lisse(1500, 11000, v));
      res.brouillard = bF > 0 ? 1 - lisse(2500, 11000, v) : 0;
      res.bA = bA + bF; res.hA = mel(hA, hF, bF / (bA + bF));
      /* couche continue par temps couvert (320 m d'épaisseur dans decor.js) : au-dessus, plein soleil et ciel bleu */
      P.base = o.base === undefined ? 1500 : o.base;
      res.voile = lisse(0.62, 1, P.nuages) * (1 - lisse(P.base + 120, P.base + 400, P.y0));
      var cs = Math.max(P.sel, 0), sv = 1 - 0.94 * res.voile;
      /* luminance moyenne du ciel (peu de rayons suffisent) → diffusions suivantes */
      Am[0] = Am[1] = Am[2] = 0; gain = 1;
      var m = [0, 0, 0], w = 0, ce = Math.sqrt(Math.max(0, 1 - P.sel * P.sel)), sol = [0, 0, 0];
      for (j = 0; j < 5; j++) for (i = 0; i < 6; i++) {
        var y = (j + 0.5) / 5, ro = Math.sqrt(1 - y * y), az = (i + 0.5) / 6 * Math.PI;
        rayon(y, y * P.sel + ro * ce * Math.cos(az), false, 9);
        for (k = 0; k < 3; k++) { m[k] += L1[k]; sol[k] += L1[k] * y; }
        w++;
      }
      versSoleil(0, P.sel, false);
      /* éclairement brut → éclairement affiché : inchangé de jour, relevé quand le soleil descend */
      var brut = 0;
      for (k = 0; k < 3; k++) brut += [0.2126, 0.7152, 0.0722][k] * (T[k] * E0[k] * cs + 2 * Math.PI * sol[k] / w);
      gain = brut < 1.2 ? Math.min(600, Math.pow(1.2 / Math.max(brut, 1e-7), 0.42)) : 1;
      for (k = 0; k < 3; k++) { m[k] *= gain; sol[k] *= gain; T[k] *= gain; }
      for (k = 0; k < 3; k++) {
        var Ed = 2 * Math.PI * sol[k] / w, Eg = (T[k] * E0[k] * cs + Ed) * 0.13 / Math.PI;     // éclairement du ciel, sol renvoyé
        Am[k] = (0.5 * m[k] / w + 0.5 * Eg) * 1.55;
        gris[k] = (T[k] * E0[k] * cs * 0.21 + Ed * 0.62) / Math.PI * [0.97, 1, 1.05][k] * 1.25;
        Lf[k] = (T[k] * E0[k] * cs * 0.80 + Ed * 1.05) / Math.PI * 0.92 * (1 - 0.72 * res.voile) + 0.004 * P.nuit;
      }
      versSoleil(bF > 0 ? Math.min(P.y0, 2000) : 0, P.sel, true); for (k = 0; k < 3; k++) res.soleil[k] = T[k] * E0[k] * sv * gain;
      versSoleil(9000, P.sel, false); for (k = 0; k < 3; k++) res.soleilHaut[k] = T[k] * E0[k] * gain;
      versSoleil(1500, P.sel, false); for (k = 0; k < 3; k++) res.soleilCime[k] = T[k] * E0[k] * sv * gain;
      P.ce = ce;
    }
    var LNUIT = [0.0055, 0.0110, 0.0270], LVILLE = [0.0150, 0.0110, 0.0080], LBLEU = [0.014, 0.030, 0.080], LTROUEE = [0.018, 0.021, 0.029];
    function ligne(j) {
      var haut = j >= NBAS, s = haut ? (j - NBAS) / NHAUT : (NBAS - j) / NBAS, y = haut ? s * s : -s * s, ro = Math.sqrt(Math.max(0, 1 - y * y)), i, k;
      var bleue = lisse(0.04, -0.06, P.sel) * (1 - lisse(-0.10, -0.24, P.sel));                  // l'heure bleue
      /* temps bouché, soleil couché : une trouée claire reste sous le plafond, au ras de l'horizon, et les villes de la côte éclairent les nuages par-dessous.
         Sans elles, mer, relief et ciel se confondent. Sous l'horizon presque rien : c'est l'écart entre les deux qui dessine la ligne. */
      var trouee = res.voile * lisse(0.10, -0.04, P.sel);
      /* entre l'horizontale et l'horizon vrai (la Terre est ronde), le regard ne touche pas le sol : c'est encore du ciel */
      var libre = !haut && y > -Math.sqrt(2 * P.y0 / RT);
      var dF = bF * Math.exp(-P.y0 / hF), tF = 0, dessus = juste ? lisse(0.5, 2.5, P.y0 / hF) : 0;
      if (bF > 0) {
        if (juste) tF = couche(y);
        else if (haut) tF = dF * hF / Math.max(y, 2e-4);
        else { var lg = P.y0 / Math.max(-y, 1e-4), a = -P.y0 / hF; tF = dF * lg * (1 - Math.exp(-a)) / a; }
      }
      for (i = 0; i < NL; i++) {
        var q = i / (NL - 1), ca = 1 - 2 * q * q, cg = borne(y * P.sel + ro * P.ce * ca, -1, 1), o = (j * NL + i) * 4;
        rayon(haut ? Math.max(y, 0.0004) : y, cg, !haut && !libre, haut || libre ? (s < 0.25 ? 26 : 18) : 14);
        /* brouillard : lumière diffusée plusieurs fois, un peu plus vive vers le soleil */
        var lobe = 0.86 + 0.10 * hg(cg, 0.55) * lisse(-0.02, 0.1, P.sel) * (1 - 0.8 * res.voile), part = 0;
        if (dessus && bF > 0) part = dessus * lisse(0.7, 1.5, (0.2126 * L1[0] / Math.max(1 - K[0], 1e-6) + 0.7152 * L1[1] / Math.max(1 - K[1], 1e-6) + 0.0722 * L1[2] / Math.max(1 - K[2], 1e-6)) / Math.max(1e-6, lobe * (0.2126 * Lf[0] + 0.7152 * Lf[1] + 0.0722 * Lf[2])));
        for (k = 0; k < 3; k++) {
          var L = L1[k], F = Lf[k] * lobe;
          if (part) F = mel(F, L / Math.max(1 - K[k], 1e-6), part);
          if (haut) {
            if (bF > 0) { var t = Math.exp(-tF); L = L * t + F * (1 - t); }
            L = mel(L, gris[k] * (0.62 + 0.75 * y), res.voile * mel(0.75, 1, lisse(0, 0.2, y)));
          } else {
            var tc = -Math.log(Math.max(K[k], 1e-20)); if (!libre) L = L / Math.max(1 - K[k], 1e-6);
            if (bF > 0) L = mel((L * tc + F * tF) / (tc + tF), F, 1 - Math.exp(-tF * 0.7));
            L = mel(L, gris[k] * 0.62, res.voile * 0.75);
            L *= 1 - 0.55 * lisse(0.005, 0.10, -y) * lisse(0.2, 1, cg);                               // face au soleil bas, la brume proche ne doit pas tout noyer
          }
          /* nuit : lueur de l'atmosphère, clair de lune diffusé, halo discret des villes à l'horizon */
          var hz = Math.exp(-Math.abs(y) * 7);
          L += P.nuit * (LNUIT[k] * (0.75 + 0.9 * hz) * (0.45 + 0.9 * P.lune) + LVILLE[k] * hz * hz) * (1 - 0.6 * res.voile);
          L += bleue * LBLEU[k] * (0.55 + 0.6 * Math.max(y, 0)) * (1 - 0.6 * res.voile);
          if (trouee) L += trouee * (LTROUEE[k] * (0.35 + 0.65 * bleue) * (haut || libre ? 0.30 + 0.90 * Math.exp(-y * 9) : 0.22 * Math.exp(y * 6)) + (haut ? 0.6 * P.nuit * LVILLE[k] * hz : 0));
          lut[o + k] = L;
        }
        /* un peu de vivacité : le rendu filmique ternit les bleus */
        var lu = 0.25 * lut[o] + 0.60 * lut[o + 1] + 0.15 * lut[o + 2], viv = 1.42 - 0.35 * res.voile - 0.35 * res.brouillard, cl = 1 + 0.18 * (1 - res.voile) * (1 - res.brouillard) * lisse(0.05, 0.3, P.sel);
        if (vraie) for (k = 0; k < 3; k++) vraie[o + k] = lut[o + k] * cl;
        for (k = 0; k < 3; k++) lut[o + k] = Math.max(0, lu + (lut[o + k] - lu) * viv) * cl;
        lut[o + 3] = 1;
      }
    }
    /* éclairements : ciel (vers le haut), sol renvoyé */
    function finir() {
      var j, i, k, E = [0, 0, 0], moy = [0, 0, 0], wm = 0, cs = Math.max(P.sel, 0);
      for (j = NBAS; j < NL - 1; j++) {
        var s = (j - NBAS + 0.5) / NHAUT, y = s * s, dy = 2 * s / NHAUT;
        for (i = 0; i < NL - 1; i++) {
          var u = (i + 0.5) / (NL - 1), daz = 4 / Math.sqrt(1 - u * u) / (NL - 1), o = (j * NL + i) * 4, w = dy * daz;
          for (k = 0; k < 3; k++) { var L = (lut[o + k] + lut[o + 4 + k] + lut[o + NL * 4 + k] + lut[o + NL * 4 + 4 + k]) / 4; E[k] += (vraie ? (vraie[o + k] + vraie[o + 4 + k] + vraie[o + NL * 4 + k] + vraie[o + NL * 4 + 4 + k]) / 4 : L) * y * w; moy[k] += L * w; }
          wm += w;
        }
      }
      for (k = 0; k < 3; k++) {
        res.ciel[k] = E[k]; res.moyenne[k] = moy[k] / wm;
        res.sol[k] = (res.soleil[k] * cs + E[k]) * [0.115, 0.115, 0.105][k];
      }
      return res;
    }
    /* lecture de la table (même formule que le nuanceur) */
    function lire(dx, dy, dz, sx, sz, out) {
      var l = Math.sqrt(dx * dx + dz * dz), c = l > 1e-4 ? (dx * sx + dz * sz) / l : 1;
      var u = Math.sqrt(borne(0.5 - 0.5 * c, 0, 1)) * (NL - 1), v = NBAS + (dy >= 0 ? Math.sqrt(dy) * NHAUT : -Math.sqrt(-dy) * NBAS);
      var a = Math.min(NL - 2, u | 0), b = Math.min(NL - 2, v | 0), fx = u - a, fy = v - b, o = (b * NL + a) * 4;
      for (var k = 0; k < 3; k++) out[k] = (lut[o + k] * (1 - fx) + lut[o + 4 + k] * fx) * (1 - fy) + (lut[o + NL * 4 + k] * (1 - fx) + lut[o + NL * 4 + 4 + k] * fx) * fy;
      return out;
    }
    return { preparer: preparer, ligne: ligne, finir: finir, lire: lire, lut: lut, lignes: NL, res: res, P: P };
  }

  /* soleil à l'équinoxe, vu de Nice (43,7° N) : midi au soleil à 12 h 30 */
  var LAT = 43.7 * RAD;
  function astre(h, midi, dec, s, lat) {               // lat (radians) : absente, celle de Nice
    var H = (h - midi) * 15 * RAD, cd = Math.cos(dec), sd = Math.sin(dec), cl = Math.cos(lat === undefined ? LAT : lat), sl = Math.sin(lat === undefined ? LAT : lat);
    s.x = -cd * Math.sin(H);
    s.z = cd * Math.cos(H) * sl - sd * cl;
    s.y = cd * Math.cos(H) * cl + sd * sl;
    return s;
  }

  /* ================================================================== 3. textures fabriquées */

  /* bruit de gradient périodique (période per), −1..1 environ */
  function gradient(x, y, per, g) {
    var ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, s = 0;
    var wx = fx * fx * fx * (fx * (fx * 6 - 15) + 10), wy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
    for (var i = 0; i < 4; i++) {
      var a = i & 1, b = i >> 1, cx = (ix + a) % per, cy = (iy + b) % per;
      var h = Math.imul(cx + 1 + g * 131, 0x27d4eb2d) ^ Math.imul(cy + 1, 0x165667b1);
      h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h ^= h >>> 13;
      var an = (h & 1023) * 0.00613592;
      s += (a ? wx : 1 - wx) * (b ? wy : 1 - wy) * (Math.cos(an) * (fx - a) + Math.sin(an) * (fy - b));
    }
    return s * 1.5;
  }
  /*
   * Grain du sol, n × n, sans couture. R : couronnes de végétation ; V : roche ; B : tissu urbain ; A : nuage de bruit
   * à grande échelle (ombres des nuages, nuages hauts, risées, variations). Moyenne ≈ 0,5 partout.
   */
  function grain(n) {
    var px = new Uint8Array(n * n * 4), al = hasard(77), C1 = 40, C2 = 88, C3 = 46, k;
    function points(c) { var t = new Float32Array(c * c * 3); for (k = 0; k < t.length; k++) t[k] = al(); return t; }
    var p1 = points(C1), p2 = points(C2), p3 = points(C3);
    function couronnes(x, y, c, t, dens) {
      x *= c; y *= c;
      var ix = Math.floor(x), iy = Math.floor(y), m = 0;
      for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) {
        var o = (((iy + b + c) % c) * c + (ix + a + c) % c) * 3;
        if (t[o + 2] > dens) continue;
        var r = 0.45 + 0.38 * t[o + 2] / dens, dx = ix + a + t[o] - x, dy = iy + b + t[o + 1] - y, d = 1 - (dx * dx + dy * dy) / (r * r);
        if (d > 0) { d = Math.sqrt(d) * (0.7 + 0.3 * t[o]); if (d > m) m = d; }
      }
      return m;
    }
    function toits(x, y, c, t) {                       // petits rectangles de teintes différentes
      x *= c; y *= c;
      var ix = Math.floor(x), iy = Math.floor(y), m = 9, v = 0;
      for (var b = -1; b <= 1; b++) for (var a = -1; a <= 1; a++) {
        var o = (((iy + b + c) % c) * c + (ix + a + c) % c) * 3, d = Math.max(Math.abs(ix + a + t[o] - x), Math.abs(iy + b + t[o + 1] - y) * 1.3);
        if (d < m) { m = d; v = t[o + 2]; }
      }
      return m > 0.55 ? 0.35 : v;
    }
    return {
      px: px, n: n,
      ligne: function (j) {
        var y = (j + 0.5) / n;
        for (var i = 0; i < n; i++) {
          var x = (i + 0.5) / n, o = (j * n + i) * 4;
          var fin = gradient(x * 128, y * 128, 128, 1), moy = gradient(x * 48, y * 48, 48, 2);
          var A = 0.5 + 0.5 * (gradient(x * 4, y * 4, 4, 3) + 0.52 * gradient(x * 8, y * 8, 8, 4) + 0.3 * gradient(x * 16, y * 16, 16, 5) + 0.18 * gradient(x * 32, y * 32, 32, 6) + 0.1 * moy);
          var r = Math.max(couronnes(x, y, C1, p1, 0.8), 0.72 * couronnes(x, y, C2, p2, 0.8));
          var G = 1 - Math.abs(gradient(x * 6, y * 6, 6, 7) * 0.9 + gradient(x * 13, y * 13, 13, 8) * 0.5) * 1.5;
          G = 0.36 * G + 0.30 * (1 - 1.7 * Math.abs(gradient(x * 27, y * 27, 27, 9))) + 0.22 * (1 - 1.7 * Math.abs(gradient(x * 61, y * 61, 61, 10))) + 0.16 * fin;
          px[o] = borne(255 * (0.10 + 0.78 * r + 0.10 * fin), 0, 255);
          px[o + 1] = borne(255 * (0.06 + 0.92 * G), 0, 255);
          px[o + 2] = borne(255 * (0.5 + 0.55 * (toits(x, y, C3, p3) - 0.45) + 0.20 * fin + 0.12 * moy), 0, 255);
          px[o + 3] = borne(255 * A, 0, 255);
        }
      }
    };
  }
  /*
   * Vagues, 256 × 256 sans couture, somme de trains d'ondes de 2 à 42 périodes. R, V : pente en x et z (écart
   * type total 1) ; B : carré de la pente ; A : hauteur (écart type 1). Le B filtré par les mipmaps donne la rugosité
   * des vaguelettes trop petites pour être vues : reflet du soleil juste à toute distance, sans moiré.
   */
  function vagues(n) {
    var al = hasard(4242), ondes = [], i, k, sx = new Float32Array(n * n), sz = new Float32Array(n * n), h = new Float32Array(n * n);
    while (ondes.length < 64) {
      var m = 2.2 * Math.pow(19, al()), an = (al() + al() + al() - 1.5) * 1.75, a = Math.round(m * Math.cos(an)), b = Math.round(m * Math.sin(an));
      if (!a && !b) continue;
      ondes.push([a, b, al() * 6.2832, 0.6 + 0.8 * al(), Math.sqrt(a * a + b * b)]);
    }
    return {
      n: n,
      ligne: function (j) {
        for (var w = 0; w < ondes.length; w++) {
          var o = ondes[w], ph = o[2] + 6.2831853 * o[1] * j / n, pas = 6.2831853 * o[0] / n, c = Math.cos(ph), s = Math.sin(ph), cp = Math.cos(pas), sp = Math.sin(pas), ax = o[3] * o[0] / o[4], az = o[3] * o[1] / o[4], ah = o[3] / o[4];
          for (var i = 0, q = j * n; i < n; i++, q++) {
            sx[q] += ax * c; sz[q] += az * c; h[q] += ah * s;
            var t = c * cp - s * sp; s = s * cp + c * sp; c = t;
          }
        }
      },
      niveaux: function (demi) {                       // mipmaps, en demi-flottants
        var vs = 0, vh = 0, f = new Float32Array(n * n * 4), out = [], t = n;
        for (i = 0; i < n * n; i++) { vs += sx[i] * sx[i] + sz[i] * sz[i]; vh += h[i] * h[i]; }
        vs = 1 / Math.sqrt(vs / (n * n)); vh = 1 / Math.sqrt(vh / (n * n));
        for (i = 0; i < n * n; i++) { var a = sx[i] * vs, b = sz[i] * vs; f[i * 4] = a; f[i * 4 + 1] = b; f[i * 4 + 2] = a * a + b * b; f[i * 4 + 3] = h[i] * vh; }
        for (;;) {
          var d = new Uint16Array(t * t * 4);
          for (i = 0; i < d.length; i++) d[i] = demi(f[i]);
          out.push({ data: d, width: t, height: t });
          if (t === 1) return out;
          var g = new Float32Array(t * t), u = t >> 1;
          for (var y = 0; y < u; y++) for (var x = 0; x < u; x++) for (k = 0; k < 4; k++) {
            var p = (y * 2 * t + x * 2) * 4 + k; g[(y * u + x) * 4 + k] = (f[p] + f[p + 4] + f[p + t * 4] + f[p + t * 4 + 4]) / 4;
          }
          f = g; t = u;
        }
      }
    };
  }

  /* ================================================================== 4. nuanceurs */

  /* Morceaux communs, aussi offerts à decor.js et aux modèles (m.glsl) pour leurs propres nuanceurs. */
  var GLSL_UNIFORMES = [
    'uniform highp sampler2D mCielLut;',            // table du ciel
    'uniform vec2 mAzSoleil;',                      // direction horizontale du soleil
    'uniform vec3 mBrumeR;',                        // air pur : extinction par mètre (rouge, vert, bleu)
    'uniform vec3 mBrumeA;'                         // brume : extinction au niveau de la mer, 1/hauteur d'échelle, 1/hauteur d'échelle de l'air
  ].join('\n');
  var GLSL_BRUME = [
    'vec3 mCielDe( const in vec3 d ) {',
    '  float hz = length( d.xz );',
    '  float c = hz > 1e-4 ? dot( d.xz, mAzSoleil ) / hz : 1.0;',
    '  float u = sqrt( clamp( 0.5 - 0.5 * c, 0.0, 1.0 ) );',
    '  float v = d.y >= 0.0 ? sqrt( d.y ) * 48.0 : - sqrt( - d.y ) * 15.0;',
    '  return textureLod( mCielLut, vec2( ( u * 63.0 + 0.5 ) / 64.0, ( v + 15.5 ) / 64.0 ), 0.0 ).rgb;',
    '}',
    /* part de lumière qui traverse l'air entre la caméra (altitude camY) et le point camera + rel */
    'vec3 mTraverse( const in vec3 rel, const in float camY ) {',
    '  float dist = length( rel );',
    '  float a = clamp( rel.y * mBrumeA.y, -70.0, 70.0 );',
    '  float f = abs( a ) < 0.001 ? 1.0 - 0.5 * a : ( 1.0 - exp( - a ) ) / a;',
    '  float t = mBrumeA.x * exp( - max( camY, 0.0 ) * mBrumeA.y ) * f * dist;',
    /* vu de haut, le voile de l'air s'amincit plus vite que le calcul ne le dit : les reliefs gardent leurs couleurs */
    '  float net = smoothstep( 700.0, 5200.0, camY );',
    '  return exp( - mBrumeR * dist * ( 1.0 - 0.42 * net ) * exp( - max( camY + 0.5 * rel.y, 0.0 ) * mBrumeA.z ) - t * ( 1.0 - 0.55 * net ) );',
    '}',
    'vec3 mBrume( const in vec3 c, const in vec3 rel, const in float camY ) {',
    '  vec3 t = mTraverse( rel, camY );',
    '  return c * t + mCielDe( normalize( rel ) ) * ( 1.0 - t );',
    '}'
  ].join('\n');
  var GLSL_OMBRE_U = [
    'uniform highp sampler2D mOmbreTex;',        // altitude sous laquelle le relief cache le soleil (pas 64 m)
    'uniform vec4 mZone;',                          // x0, z0, largeur, hauteur
    'uniform vec4 mNuages;',                        // décalage x, z ; 1/taille ; force de l'ombre
    'uniform vec3 mNuagesB;',                       // seuil, altitude de la base, douceur
    'uniform sampler2D mGrain;'
  ].join('\n');
  var GLSL_OMBRE = [
    'float mOmbreRelief( const in vec3 p ) {',
    '  vec2 g = ( p.xz - mZone.xy ) / 64.0;',
    '  vec2 n = mZone.zw / 64.0 + 1.0;',
    '  if ( g.x < 0.0 || g.y < 0.0 || g.x > n.x - 1.0 || g.y > n.y - 1.0 ) return 1.0;',
    '  return 1.0 - smoothstep( -3.0, 26.0, textureLod( mOmbreTex, ( g + 0.5 ) / n, 0.0 ).r - p.y );',
    '}',
    'float mOmbreNuages( const in vec3 p ) {',
    '  if ( mNuages.w <= 0.0 ) return 1.0;',
    '  vec2 q = p.xz * mNuages.z + mNuages.xy;',
    '  float n = textureLod( mGrain, q, 0.0 ).a * 0.72 + textureLod( mGrain, q * 3.7 + 0.31, 1.0 ).a * 0.28;',
    '  return 1.0 - mNuages.w * smoothstep( mNuagesB.x, mNuagesB.x + mNuagesB.z, n ) * ( 1.0 - smoothstep( mNuagesB.y - 60.0, mNuagesB.y + 120.0, p.y ) );',
    '}'
  ].join('\n');

  /* ---- l'Europe (docs/EUROPE.md, § 5.3) : ces morceaux ne servent que si le monde est ouvert avec elle ---- */
  /* courbure de la Terre : ce qu'un point vu à h mètres de la caméra perd d'altitude ; rien jusqu'à mCourbe.x */
  var GLSL_COURBE = [
    'uniform vec2 mCourbe;',
    'float mBaisse( const in vec2 h ) { float d = max( length( h ) - mCourbe.x, 0.0 ); return d * d * mCourbe.y; }'
  ].join('\n');
  /* place de la zone détaillée dans le sol de l'Europe : mCreuse(xz, large) dit qu'elle dessine ce point ; tramée le temps d'un fondu. Les deux sols se
     recouvrent de 40 m, et de « large » s'il est plus grand : en mer, ce qu'un point d'écran couvre d'eau ; sans quoi le ciel perce au bord, vu de loin */
  var GLSL_CREUX = [
    'uniform vec4 mCreux;',                         // x0, z0, x1, z1
    'uniform float mCreuxK;',                       // 0 : elle dort ; 1 : elle est entière
    'float mTrame() { return fract( 52.9829189 * fract( dot( floor( gl_FragCoord.xy ), vec2( 0.06711056, 0.00583715 ) ) ) ); }',
    'bool mCreuse( const in vec2 xz, const in float large ) {',
    '  vec2 b = min( xz - mCreux.xy, mCreux.zw - xz );',
    '  return min( b.x, b.y ) > max( large, 40.0 ) && mTrame() < mCreuxK;',
    '}'
  ].join('\n');
  /* ombre du relief : la grille de 64 m autour de l'avion (mOmbreTex, mZone), puis celle de 512 m, jusqu'à 120 km */
  var GLSL_OMBRE_UE = GLSL_OMBRE_U + '\n' + [
    'uniform highp sampler2D mOmbreLoin;',
    'uniform vec4 mOmbreLoinR;',                    // x0, z0, 1/pas, points par côté
    'uniform vec3 mNuagesP;'                        // vus d'en haut (z : 0 à 1), les nuages finissent de x à y mètres : leurs ombres aussi
  ].join('\n');
  var GLSL_OMBRE_E = [
    'float mOmbreRelief( const in vec3 p ) {',
    '  vec2 g = ( p.xz - mZone.xy ) / 64.0, n = mZone.zw / 64.0 + 1.0, b = min( g, n - 1.0 - g );',
    '  float k = clamp( min( b.x, b.y ) / 16.0, 0.0, 1.0 ), s = 1.0;',
    '  if ( k > 0.0 ) s = 1.0 - smoothstep( -3.0, 26.0, textureLod( mOmbreTex, ( g + 0.5 ) / n, 0.0 ).r - p.y );',
    '  if ( k < 1.0 ) {',
    '    vec2 l = ( p.xz - mOmbreLoinR.xy ) * mOmbreLoinR.z, c = min( l, mOmbreLoinR.w - 1.0 - l );',
    '    float o = smoothstep( -20.0, 110.0, textureLod( mOmbreLoin, ( l + 0.5 ) / mOmbreLoinR.w, 0.0 ).r - p.y ) * clamp( min( c.x, c.y ) / 24.0, 0.0, 1.0 );',
    '    s = mix( 1.0 - o, s, k );',
    '  }',
    '  return s;',
    '}'
  ].join('\n') + '\n' + GLSL_OMBRE.slice(GLSL_OMBRE.indexOf('float mOmbreNuages('))
    .replace('if ( mNuages.w <= 0.0 )', 'float force = mNuages.w * ( 1.0 - mNuagesP.z * smoothstep( mNuagesP.x, mNuagesP.y, distance( p.xz, cameraPosition.xz ) ) );\n  if ( force <= 0.0 )').replace('1.0 - mNuages.w *', '1.0 - force *');

  /* sommets du terrain proche : hauteur lue dans la texture, glissement d'un niveau à l'autre */
  var SOL_V = [
    'uniform highp sampler2D uHaut;',
    'uniform vec4 mZone;',
    'uniform vec4 uGrille;',                        // nx − 1, nz − 1, pas, portée du niveau 0
    '#ifdef EUROPE',
    'uniform vec2 mOrigine;',                       // la zone garde ses coordonnées absolues ; la caméra compte depuis mOrigine
    GLSL_COURBE,
    '#endif',
    'attribute vec3 aCase;',                        // coin (en mailles de 32 m) et maille (1, 2, 4, 8)
    'varying vec3 vRel;',
    'varying float vHaut;',
    '#include <common>',
    '#include <shadowmap_pars_vertex>',
    'float lire( const in ivec2 p ) { return texelFetch( uHaut, clamp( p, ivec2( 0 ), ivec2( uGrille.xy ) ), 0 ).r; }',
    'void main() {',
    '  int s = int( aCase.z + 0.5 );',
    '  ivec2 q = ivec2( position.xy + 0.5 );',
    '  ivec2 p = ivec2( aCase.xy + 0.5 ) + q * s;',
    '  float h = lire( p );',
    '#ifdef EUROPE',
    '  vec2 coin = mZone.xy - mOrigine;',
    '#else',
    '  vec2 coin = mZone.xy;',
    '#endif',
    /* k = 0 : sommet de son niveau ; k = 1 : le sommet impair rejoint son voisin pair, la maille est celle du niveau suivant */
    '  for ( int n = 0; n < 3; n ++ ) {',
    '    if ( s >= 8 ) break;',
    '    vec3 w = vec3( float( p.x ) * uGrille.z + coin.x, h, float( p.y ) * uGrille.z + coin.y );',
    '    float k = clamp( ( distance( w, cameraPosition ) / ( uGrille.w * float( s ) ) - 0.72 ) / 0.26, 0.0, 1.0 );',
    '    ivec2 o = ( p / s ) & 1;',
    '    if ( k < 1.0 ) {',
    '      if ( k > 0.0 && o.x + o.y > 0 ) h = mix( h, 0.5 * ( lire( p - o * s ) + lire( p + o * s ) ), k );',
    '      break;',
    '    }',
    '    p -= o * s; h = lire( p ); s *= 2;',
    '  }',
    '  vec3 monde = vec3( float( p.x ) * uGrille.z + coin.x, h, float( p.y ) * uGrille.z + coin.y );',
    '  vHaut = h;',
    '  vRel = monde - cameraPosition;',
    '#ifdef EUROPE',
    '  vRel.y -= mBaisse( vRel.xz );',
    '#endif',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '  vec4 worldPosition = vec4( monde, 1.0 );',
    '  vec3 transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );',
    '  #include <shadowmap_vertex>',
    '}'
  ].join('\n');
  /* sommets du relief lointain : position en mètres dans le monde */
  var LOIN_V = [
    'varying vec3 vRel;',
    'varying float vHaut;',
    '#include <common>',
    '#ifdef EUROPE',
    'uniform vec2 mOrigine;',
    GLSL_COURBE,
    '#endif',
    'void main() {',
    '  vHaut = position.y;',
    '#ifdef EUROPE',
    '  vRel = position - vec3( mOrigine.x, 0.0, mOrigine.y ) - cameraPosition;',
    '  vRel.y -= mBaisse( vRel.xz );',
    '#else',
    '  vRel = position - cameraPosition;',
    '#endif',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '}'
  ].join('\n');

  /* uniformes communs de la terre et de la mer */
  var GLSL_SOL_U = [
    'uniform float uTemps;',
    'uniform float uPixel;',                        // angle d'un pixel (radians)
    'uniform vec3 uLumDir;',                        // astre qui éclaire (soleil, ou lune la nuit)
    'uniform vec3 uLumCoul;',
    'uniform vec3 uCielE;',                         // éclairement du ciel, vers le haut
    'uniform vec3 uSolE;',                          // lumière renvoyée par le sol
    'uniform float uNuit;',
    'uniform float uPluie;',
    'uniform float uModele;',                       // force du modelé par le soleil (la photo a déjà ses ombres)
    'uniform vec3 uSolMer;',
    'uniform sampler2D uVagues;',
    'uniform vec4 uVagD1;',                         // défilement des quatre trains de vagues
    'uniform vec4 uVagD2;',
    'uniform vec4 uMer;',                           // pente quadratique moyenne, houle, moutons (seuil), moutons (couverture)
    'uniform mat2 uVent;',                          // repère du vent
    'uniform vec4 uPhare;',                         // phare d'atterrissage : position (caméra), force
    'uniform vec3 uPhareDir;',
    '#ifdef EUROPE',
    'uniform vec4 uMerP[ 5 ];',                     // phases des autres motifs de la mer, vues de la caméra
    'uniform sampler2D uVilles;',                   // densité bâtie autour de l'avion, et sa place : x0, z0, 1 / côté
    'uniform vec4 uVillesR;',
    '#endif'
  ].join('\n');

  /* ---- la mer ---- */
  /* xz : mètres dans le monde ; en Europe, mètres depuis la caméra : les motifs restent fins et ancrés au sol si loin que l'on aille (monde : ancrer)
     dxz : ce que xz avance d'un point de l'image à son voisin (dFdx, dFdy), mesuré AVANT le « if ( eau > 0.0 ) » qui appelle mer(). Au ras des côtes, la carte graphique n'exécute
     pas mer() pour les voisins qui sont à terre : texture2D y mesurerait la netteté sur ce qu'ils contenaient avant, et des points clignoteraient. Ici, donc, jamais texture2D : vagues() et
     grains(), à qui l'on donne le même calcul pour la place et pour son avancée */
  var GLSL_MER = [
    '#ifdef EUROPE',
    'float mCalme = 1.0;',                          // part des vagues de la mer que porte cette eau : qui dessine un lac ou un fleuve la baisse avant d'appeler mer()
    '#endif',
    'vec4 vagues( const in mat2 m, const in vec2 w, const in vec2 wx, const in vec2 wy, const in float cote, const in vec2 phase ) {',
    '  return textureGrad( uVagues, m * w / cote + phase, m * wx / cote, m * wy / cote );',
    '}',
    'vec4 grains( const in vec2 p, const in vec4 dp, const in vec2 k, const in vec2 phase ) { return textureGrad( mGrain, p * k + phase, dp.xy * k, dp.zw * k ); }',
    'vec3 mer( const in vec2 xz, const in vec4 dxz, const in vec3 V, const in float dist, const in vec3 fond, const in float d, const in float lum ) {',
    '  vec2 w = uVent * xz; vec4 dw = vec4( uVent * dxz.xy, uVent * dxz.zw );',
    /*
     * De près, quatre trains de vagues, chacun dans son carreau : 7, 30, 127 et 641 m. Vu de haut, un carreau ne tient plus que quelques points et l'œil ne voit plus que
     * lui, répété comme un tissu matelassé. Chaque train s'efface donc avec la distance, et sa part passe dans la rugosité : la largeur du reflet ne change pas. Les deux
     * petits, qu'on ne distingue plus bien avant, sont alors relus en plus grand (223 m, puis 2 903 m, tournés autrement ; 397 m, dans le même sens) : pas une lecture de plus.
     */
    '  float ka = step( 700.0, dist ), kb = step( 1900.0, dist ), kh = step( 4000.0, dist );',
    '  float km = smoothstep( 700.0, 1700.0, dist ), kl = smoothstep( 4000.0, 10000.0, dist ), fb = 1.0 - smoothstep( 700.0, 1900.0, dist );',
    '#ifdef EUROPE',
    '  float r1 = grains( xz, dxz, vec2( 1.0 / 5300.0 ), uMerP[ 0 ].xy + uTemps * 0.0009 ).a, r2 = grains( w, dw, vec2( 0.4, 1.0 ) / 1270.0, uMerP[ 0 ].zw - uTemps * 0.0021 ).a;',
    '  vec2 pa = mix( uMerP[ 3 ].xy, uMerP[ 3 ].zw, kh ), pb = uMerP[ 4 ].xy, pg = mix( uMerP[ 1 ].xy, uMerP[ 4 ].zw, kh );',
    '#else',
    '  float r1 = grains( xz, dxz, vec2( 1.0 / 5300.0 ), vec2( uTemps * 0.0009 ) ).a, r2 = grains( w, dw, vec2( 0.4, 1.0 ) / 1270.0, vec2( - uTemps * 0.0021 ) ).a;',
    '  vec2 pa = vec2( 0.0 ), pb = pa, pg = pa;',
    '#endif',
    '  vec4 gr = grains( mix( xz, w, kh ), mix( dxz, dw, kh ), mix( vec2( 1.0 / 23.0 ), vec2( 0.35, 1.0 ) / 29300.0, kh ), pg );',
    '  float g1 = mix( gr.g, 0.52, kh );',
    '  float risee = clamp( 0.35 + 1.5 * r1 * r2 * 2.0 - 0.1, 0.35, 1.9 );',                // risées : plaques plus ou moins ridées ; vues de haut, de grandes traînées sous le vent
    '  risee = mix( risee, clamp( 0.40 + 1.10 * gr.a + 0.35 * ( r1 * r2 * 2.0 - 0.5 ), 0.45, 1.7 ), kl );',
    '  float abri = 1.0 - 0.55 * smoothstep( -160.0, 0.0, d );',                              // l'eau se calme au bord
    '#ifdef EUROPE',
    '  abri *= mCalme;',
    '#endif',
    '  float mss = uMer.x * risee * abri;',
    '  vec4 ra = mix( vec4( 0.921, 0.390, -0.390, 0.921 ), vec4( 0.788, 0.616, -0.616, 0.788 ), ka ); mat2 ma = mat2( ra.xy, ra.zw );',
    '  vec4 a = vagues( ma, w, dw.xy, dw.zw, mix( 7.3, mix( 223.0, 2903.0, kh ), ka ), mix( uVagD1.xy, pa - vec2( uTemps / mix( 30.0, 240.0, kh ), 0.0 ), ka ) );',
    '  vec4 b = vagues( mat2( 0.857, -0.515, 0.515, 0.857 ), w, dw.xy, dw.zw, mix( 29.7, 397.0, kb ), mix( uVagD1.zw, pb - vec2( uTemps / 40.0, 0.0 ), kb ) );',
    '  vec4 c = vagues( mat2( 0.978, 0.208, -0.208, 0.978 ), w, dw.xy, dw.zw, 127.0, uVagD2.xy );',
    '  vec4 e = vagues( mat2( 0.995, -0.105, 0.105, 0.995 ), w, dw.xy, dw.zw, 641.0, uVagD2.zw );',
    '  vec4 mt = vec4( 0.28, 0.32, 0.20, 0.06 ) * mss + vec4( 0.0, 0.0, 0.0009, 0.0030 ) * uMer.y * abri;',
    /* ce que l'on voit de chaque train */
    '  vec4 m = vec4( mt.x * ( 1.0 - smoothstep( 350.0, 700.0, dist ) ) + 0.50 * mt.z * km * ( 1.0 - smoothstep( 2600.0, 4000.0, dist ) ) + 0.32 * mt.w * kl * ( 1.0 - 0.8 * smoothstep( 14000.0, 45000.0, dist ) ),',
    '    mt.y * fb + mix( 0.30 * mt.z * smoothstep( 1900.0, 3500.0, dist ), 0.18 * mt.w, kl ), mt.z * ( 1.0 - 0.6 * km ) * ( 1.0 - smoothstep( 1900.0, 6000.0, dist ) ), mt.w * ( 1.0 - 0.95 * kl ) );',
    '  vec4 am = sqrt( m );',
    '  vec2 s = ( a.xy * ma ) * am.x + ( b.xy * mat2( 0.857, -0.515, 0.515, 0.857 ) ) * am.y',
    '         + ( c.xy * mat2( 0.978, 0.208, -0.208, 0.978 ) ) * am.z + ( e.xy * mat2( 0.995, -0.105, 0.105, 0.995 ) ) * am.w;',
    '  s = s * uVent;',                                                                       // retour au repère du monde (transposée)
    '  float reste = 0.14 * mss + max( dot( mt - m, vec4( 1.0 ) ), 0.0 ) + dot( m, max( vec4( a.z - dot( a.xy, a.xy ), b.z - dot( b.xy, b.xy ), c.z - dot( c.xy, c.xy ), e.z - dot( e.xy, e.xy ) ), 0.0 ) );',
    /* une facette qui tourne le dos est cachée par la vague de devant : on la redresse en douceur, sinon le reflet s'aplatit */
    '  float vh = max( length( V.xz ), 1e-3 ), t0 = - V.y / vh, q0 = dot( s, V.xz ) / vh + t0, kq = 0.25 * t0 + 0.012, xq = q0 - 0.55 * t0;',
    '  float q1 = 0.55 * t0 + 0.5 * ( xq + sqrt( xq * xq + kq * kq ) );',
    '  if ( t0 < 1.6 ) s += V.xz / vh * ( q1 - q0 ) * ( 1.0 - smoothstep( 0.7, 1.6, t0 ) );',
    '  vec3 N = normalize( vec3( - s.x, 1.0, - s.y ) );',
    '  float cv = max( dot( N, - V ), 0.012 ), sg = sqrt( reste );',
    '  float F = 0.02 + 0.98 * pow( 1.0 - cv, 5.0 * exp( -2.69 * sg ) ) / ( 1.0 + 22.7 * pow( sg, 1.5 ) );',
    '  vec3 R = reflect( V, N ); R.y = abs( R.y ) + 0.55 * sg * ( 1.0 - cv ); R = normalize( R );',
    '  vec3 refl = mCielDe( R ) * mix( 0.62, 1.0, smoothstep( -0.6 * t0, 1.1 * t0, q0 ) );',             // creux : on y voit la vague d'en face, pas le ciel
    /* traînée du soleil : répartition des pentes de Cox et Munk */
    '  vec3 H = normalize( uLumDir - V );',
    '  vec2 dl = - H.xz / H.y - s;',
    '  float va = reste + 0.0011, p = exp( - dot( dl, dl ) / va ) / ( PI * va );',
    '  float FH = 0.02 + 0.98 * pow( 1.0 - max( dot( H, uLumDir ), 0.0 ), 5.0 );',
    '  float ec = FH * p / ( 4.0 * H.y * H.y * H.y * H.y * max( - V.y + 0.35 * sg, 0.05 ) );',
    '  vec3 eclat = uLumCoul * lum * min( ec, 60.0 );',
    /* lumière qui ressort de l\'eau : fond clair près du bord, bleu du large ; crêtes un peu plus vertes */
    '  vec3 E = uLumCoul * lum * max( uLumDir.y, 0.0 ) + uCielE;',
    '  float cr = ( b.a * am.y + c.a * am.z ) * smoothstep( 900.0, 60.0, dist );',
    '  vec3 eau = fond / ( 1.0 + 2.6 * fond ) * E * RECIPROCAL_PI * ( 0.92 + 0.35 * ( r1 - 0.5 ) ) + vec3( 0.0, 0.010, 0.009 ) * E * max( cr, 0.0 ) * 2.0;',
    '  vec3 col = mix( eau, refl, F ) + eclat;',
    /* la nuit, les lumières du rivage s'étirent sur l'eau */
    '#ifndef LOIN',
    '  if ( uNuit > 0.0 ) {',
    '#ifdef EUROPE',
    '    vec2 dh = V.xz / vh, u0 = ( xz + cameraPosition.xz - uVillesR.xy ) * uVillesR.z, du = dh * uVillesR.z;',
    '#else',
    '    vec2 dh = V.xz / vh, u0 = ( ( xz - mZone.xy ) / 32.0 + 0.5 ) / vec2( 1793.0, 1281.0 ), du = dh / 32.0 / vec2( 1793.0, 1281.0 );',
    '#endif',
    '    float sc = clamp( ( q0 - t0 ) / sqrt( mss ) * 1.6, -1.0, 1.0 ), br = 1.0 - 0.25 * sc, lu = 0.0;',
    '#ifdef EUROPE',
    '    lu += textureLod( uVilles, u0 + du * 260.0 * br, 1.6 ).r + 0.8 * textureLod( uVilles, u0 + du * 700.0 * br, 2.3 ).r + 0.5 * textureLod( uVilles, u0 + du * 1500.0 * br, 3.0 ).r + 0.35 * textureLod( uVilles, u0 + du * 3000.0 * br, 3.6 ).r;',
    '    lu *= ( 1.0 - smoothstep( 20000.0, 26000.0, length( xz ) ) ) * ( 1.0 - smoothstep( 0.45, 0.5, max( abs( u0.x - 0.5 ), abs( u0.y - 0.5 ) ) ) );',      // plus loin on ne connaît pas les villes
    '#else',
    '    lu += textureLod( uCarte, u0 + du * 260.0 * br, 3.6 ).a + 0.8 * textureLod( uCarte, u0 + du * 700.0 * br, 4.3 ).a + 0.5 * textureLod( uCarte, u0 + du * 1500.0 * br, 5.0 ).a + 0.35 * textureLod( uCarte, u0 + du * 3000.0 * br, 5.6 ).a;',
    '#endif',
    '    col += vec3( 1.0, 0.60, 0.28 ) * uNuit * lu * F * exp( - t0 * t0 / ( 0.004 + 5.0 * mss ) ) * ( 0.17 - 0.13 * sc );',
    '  }',
    '#endif',
    /* moutons par vent fort, écume au rivage */
    '  float ec1 = 0.0;',
    '  if ( uMer.w > 0.0 ) {',
    '    float cre = ( b.a * 0.62 * fb + c.a * 0.66 + e.a * 0.25 + ( r2 - 0.5 ) * 1.5 ) * sqrt( 0.75 / ( 0.57 + 0.18 * fb * fb ) );',      // le second train s'efface : les autres montent d'autant, il y a toujours autant de crêtes
    '#ifdef EUROPE',
    '    vec4 f1 = grains( w, dw, vec2( 0.071, 0.043 ), uMerP[ 2 ].xy + vec2( - uTemps * 0.011, 0.0 ) ), f2 = grains( w, dw, vec2( 0.31, 0.21 ), uMerP[ 2 ].zw );',
    '#else',
    '    vec4 f1 = grains( w, dw, vec2( 0.071, 0.043 ), vec2( - uTemps * 0.011, 0.0 ) ), f2 = grains( w, dw, vec2( 0.31, 0.21 ), vec2( 0.0 ) );',
    '#endif',
    '    float br = f1.g * 0.55 + f2.g * 0.45;',
    '    ec1 = smoothstep( uMer.z, uMer.z + 1.3, cre ) * smoothstep( 0.36, 0.78, br ) * 0.95;',         // la crête qui déferle
    '    ec1 += 0.22 * smoothstep( uMer.z - 0.8, uMer.z + 0.9, cre ) * smoothstep( 0.50, 0.75, f2.r * 0.4 + f1.g * 0.6 );',   // mousse laissée derrière
    '    ec1 = mix( ec1, uMer.w * ( 0.5 + r2 ), smoothstep( 700.0, 3500.0, dist ) );',
    '#ifdef EUROPE',
    '    ec1 *= mCalme;',
    '#endif',
    '  }',
    '#ifdef EUROPE',
    '  float v = - d + ( grains( xz, dxz, vec2( 1.0 / 71.0 ), uMerP[ 1 ].zw ).a - 0.5 ) * 9.0;',
    '#else',
    '  float v = - d + ( grains( xz, dxz, vec2( 1.0 / 71.0 ), vec2( 0.0 ) ).a - 0.5 ) * 9.0;',
    '#endif',
    '  if ( v < 40.0 ) {',
    '    float pas = dist * uPixel / max( - V.y, 0.05 );',
    '    float vague = smoothstep( 0.70, 1.0, sin( v * 0.42 + uTemps * 0.55 + r1 * 20.0 ) ) * ( 1.0 - smoothstep( 5.0, 26.0 + 10.0 * uMer.y, v ) );',
    '    float bord = 1.0 - smoothstep( 0.4, 3.4, v );',
    '    float ecu = ( bord * 0.75 + vague * ( 0.22 + 0.5 * uMer.y ) ) * smoothstep( 0.22, 0.70, g1 ) * ( 0.35 + 0.65 * uMer.y + 6.0 * uMer.x );',
    '    ec1 = max( ec1, clamp( ecu, 0.0, 0.85 ) * min( 1.0, 3.0 / pas ) );',
    '  }',
    '  return mix( col, vec3( 0.62, 0.66, 0.68 ) * E * RECIPROCAL_PI, clamp( ec1, 0.0, 1.0 ) );',
    '}'
  ].join('\n');

  /* éclairage de la terre, pour les sols des autres (js/sim/europe-sol.js) : les mêmes tons que la zone détaillée ; rel : point vu depuis la caméra */
  var GLSL_TERRE = [
    'vec3 mTerre( const in vec3 alb, const in vec3 N, const in float lum, const in float bati, const in vec3 rel ) {',
    '  vec3 al = alb / ( 1.0 + 1.15 * alb );',
    '  al = max( vec3( 0.0 ), mix( vec3( dot( al, vec3( 0.30, 0.59, 0.11 ) ) ), al, 1.16 ) ) * 1.10;',
    '  al *= mix( vec3( 1.0 ), vec3( 0.66, 0.68, 0.72 ), uPluie );',
    '  float nl = mix( max( uLumDir.y, 0.0 ), max( dot( N, uLumDir ), 0.0 ), uModele );',
    '  vec3 E = uLumCoul * nl * lum * 1.12 + mix( uSolE, uCielE, 0.5 + 0.5 * N.y );',
    '  E += uNuit * bati * bati * vec3( 0.62, 0.36, 0.15 ) * ( 0.35 + 1.3 * alb.r / ( alb.r + 0.12 ) );',
    '  if ( uPhare.w > 0.0 ) { vec3 q = rel - uPhare.xyz; float l = length( q ); float c = dot( q / l, uPhareDir );',
    '    E += vec3( 1.0, 0.95, 0.85 ) * uPhare.w * smoothstep( 0.955, 0.995, c ) * max( dot( N, - q / l ), 0.0 ) / ( 1.0 + l * l * 0.0011 ); }',
    '  return al * E * RECIPROCAL_PI;',
    '}'
  ].join('\n');
  /* terre et mer. Variantes : PHOTO (tuile avec photo), AERO, LOIN, ECO ; sans PHOTO ni LOIN : pleine mer ; EUROPE : la zone détaillée au milieu de l'Europe */
  /* une photo en deux morceaux (« photosEnDeux ») : sa clarté y et sa teinte t rendent la couleur ; vive : la teinte y est rangée deux fois moins fin, pour tenir les couleurs franches */
  function litDeux(vive) { return 'vec3 photo( const in float y, const in vec2 t ) { vec2 d = ' + (vive ? 't - 0.50196' : '0.5 * t - 0.25098') + '; vec3 r = max( vec3( y + d.x - d.y, y + d.y, y - d.x - d.y ), 0.0 ); return r * r; }'; }
  var SOL_F = [
    '#include <common>',
    '#include <packing>',
    '#ifndef LOIN',
    '#include <lights_pars_begin>',
    '#include <shadowmap_pars_fragment>',
    '#include <shadowmask_pars_fragment>',
    '#endif',
    GLSL_UNIFORMES, GLSL_OMBRE_U,
    'varying vec3 vRel;',
    'varying float vHaut;',
    GLSL_SOL_U,
    'uniform highp sampler2D uRivage;',
    '#ifndef LOIN',
    'uniform sampler2D uCarte;',                    // pente du relief (x, z), végétation, densité bâtie
    '#endif',
    /* DEUX : une photo est en deux morceaux, clarté et teinte (« photosEnDeux ») ; DEUXL : celle du pays aussi, sauf en Europe, où le nuanceur lit déjà quinze textures (seize au plus sur un iPhone) */
    '#ifdef DEUX', litDeux(),
    '#define LIRE( p, t, uv ) photo( texture2D( p, uv ).r, texture2D( t, uv ).rg )',
    '#define LIREN( p, t, uv, n ) photo( textureLod( p, uv, n ).r, textureLod( t, uv, max( n - 1.0, 0.0 ) ).rg )',
    '#else',
    '#define LIRE( p, t, uv ) texture2D( p, uv ).rgb',
    '#define LIREN( p, t, uv, n ) textureLod( p, uv, n ).rgb',
    '#endif',
    '#ifdef PHOTO',
    'uniform sampler2D uPhotoA;', 'uniform sampler2D uPhotoB;', 'uniform float uPhotoK;', 'uniform vec3 uTuile;',
    '#ifdef DEUX',
    'uniform sampler2D uTeinteA;', 'uniform sampler2D uTeinteB;',
    '#endif',
    '#endif',
    '#ifdef AERO',
    'uniform sampler2D uAero;', 'uniform vec4 uAeroR;',
    '#ifdef DEUX',
    'uniform sampler2D uTeinteR;',
    '#endif',
    '#endif',
    'uniform sampler2D uLoin;', 'uniform vec4 uLoinR;',
    '#ifdef DEUXL',
    'uniform sampler2D uTeinteL;',
    '#define PAYS( uv ) LIRE( uLoin, uTeinteL, uv )',
    '#define PAYSG( uv, gx, gy ) photo( textureGrad( uLoin, uv, gx, gy ).r, textureGrad( uTeinteL, uv, gx, gy ).rg )',
    '#else',
    '#define PAYS( uv ) texture2D( uLoin, uv ).rgb',
    '#define PAYSG( uv, gx, gy ) textureGrad( uLoin, uv, gx, gy ).rgb',
    '#endif',
    '#ifdef LOIN',
    'uniform sampler2D uLoinN;',
    '#endif',
    '#ifdef EUROPE',
    'uniform vec2 mOrigine;',
    GLSL_COURBE,
    '#endif',
    '#ifdef FONDU',
    GLSL_CREUX,
    '#endif',
    GLSL_BRUME, GLSL_OMBRE,

    GLSL_MER,

    /* ---- grain du sol : la photo reste nette de près ; choisi d'après sa couleur, la pente et la carte ---- */
    '#ifdef EUROPE',
    'float gBord = 0.0;',                           // 1 au bord de la zone détaillée, 0 à 2,5 km en dedans
    '#endif',
    /* dxz : de combien xz change d'un point de l'image au suivant, mesuré avant tout embranchement (voir mer()) : au bord de l'eau, le point voisin n'est pas passé par ici */
    'vec4 brins( const in mat2 m, const in vec2 p, const in vec4 dxz ) { return textureGrad( mGrain, m * p, m * dxz.xy, m * dxz.zw ); }',
    'vec3 graine( const in vec3 a, const in vec2 xz, const in vec4 dxz, const in float dist, const in float ny, const in float boise, const in float bati, const in vec4 g1, const in vec4 g2, const in vec4 g3, const in float pres ) {',
    '  vec3 a2 = a; float so = a.r + a.g + a.b + 1e-4;',
    '  float vert = smoothstep( 0.00, 0.12, ( 2.0 * a.g - a.r - a.b ) / so );',
    '  float veg = clamp( max( vert * 0.9, boise ) * ( 1.0 - 0.75 * smoothstep( 0.33, 0.75, so ) ), 0.0, 1.0 );',
    '  float gris = ( 1.0 - smoothstep( 0.04, 0.16, ( max( a.r, max( a.g, a.b ) ) - min( a.r, min( a.g, a.b ) ) ) / so ) ) * smoothstep( 0.995, 0.9995, ny );',
    '  float roche = smoothstep( 0.10, 0.34, 1.0 - ny ) * ( 1.0 - 0.65 * veg );',
    '  float urb = bati * ( 1.0 - veg ) * ( 1.0 - roche );',
    '  float mo = ( g3.a - 0.5 ) * 0.30 + ( g3.g - 0.5 ) * 0.22 * ( 1.0 - urb );',
    '  if ( pres > 0.0 ) {',
    '    float f1 = 1.0 - smoothstep( 160.0, 1000.0, dist ), re = 0.0;',
    '#ifndef ECO',
    /* couronnes et rochers prennent la lumière d'un côté */
    '    float g2b = brins( mat2( 0.829, 0.559, -0.559, 0.829 ) / 241.0, xz + uLumDir.xz * 2.2, dxz ).r;',
    '    re = ( g2.r - g2b ) * veg * 1.5;',
    '#endif',
    '    mo += pres * ( veg * ( ( g2.r - 0.46 ) * 0.95 + re ) + roche * ( g2.g - 0.5 ) * 1.1 + urb * ( g2.b - 0.5 ) * 0.45 + ( g2.a - 0.5 ) * 0.22 );',
    '    mo += f1 * ( veg * ( g1.r - 0.46 ) * 0.75 + roche * ( g1.g - 0.5 ) * 1.0 + urb * ( g1.b - 0.5 ) * 0.50 + ( 1.0 - veg ) * ( g1.g - 0.5 ) * 0.28 * ( 1.0 - 0.6 * gris ) );',
    '    if ( dist < 320.0 ) {',
    '      vec4 g0 = brins( mat2( 0.616, -0.788, 0.788, 0.616 ) / 8.3, xz, dxz );',
    '      mo += ( 1.0 - smoothstep( 60.0, 320.0, dist ) ) * ( veg * ( g0.r - 0.46 ) * 0.70 + ( 1.0 - veg ) * ( ( g0.g - 0.5 ) * 0.62 + ( g0.a - 0.5 ) * 0.36 ) * ( 1.0 - 0.45 * gris ) );',
    '    }',
    /* à hauteur d'homme : cailloux, touffes, taches */
    '    if ( dist < 110.0 ) {',
    '      vec4 gp = brins( mat2( 0.31, 0.95, -0.95, 0.31 ) / 1.93, xz, dxz );',
    '      mo += ( 1.0 - smoothstep( 18.0, 110.0, dist ) ) * ( ( gp.g - 0.5 ) * 0.55 + ( gp.a - 0.5 ) * 0.40 ) * ( 1.0 - 0.35 * gris );',
    '    }',
    '  }',
    /* les sols blanchis par la photo d'été reprennent du corps ; de loin, ils gardent leur éclat. Peu à peu : arrêté net à 2 600 m, cela faisait un cercle plus sombre qui suivait l'avion */
    '  float pale = smoothstep( 0.55, 1.45, so ) * ( 1.0 + 0.6 * pres * ( g2.a - 0.5 ) ) * ( 1.0 - smoothstep( 1500.0, 6000.0, dist ) );',
    '#ifdef EUROPE',
    '  pale *= 1.0 - gBord;',
    '#endif',
    '  a2 *= mix( vec3( 1.0 ), vec3( 0.62, 0.585, 0.52 ), pale );',
    /* verts méditerranéens : plus chauds que sur la photo d'avion, voilée de bleu */
    '#ifdef EUROPE',
    '  return a2 * mix( vec3( 1.0 ), vec3( 1.10, 1.08, 0.66 ), veg * ( 1.0 - gBord ) ) * max( 0.18, 1.0 + mo );',      // au bord de la zone, les verts du sol voisin
    '#else',
    '  return a2 * mix( vec3( 1.0 ), vec3( 1.10, 1.08, 0.66 ), veg ) * max( 0.18, 1.0 + mo );',
    '#endif',
    '}',

    /* un pixel de la photo lointaine (100 m) mêle bois, cultures et maisons : on le redécoupe en taches de même moyenne */
    'vec3 taches( const in vec3 a, const in float dist, const in float gros, const in vec4 g2, const in vec4 g3 ) {',
    '  float me = clamp( ( dot( a, vec3( 0.33 ) ) - 0.035 ) / 0.26, 0.0, 1.0 ), ta = g2.b * 0.36 + g3.b * 0.44 + g3.g * 0.24;',
    '  float so = 1.0 - smoothstep( 4000.0, 16000.0, dist );',
    '  vec3 v = a * mix( vec3( 1.0 ), mix( vec3( 0.50, 0.58, 0.42 ), vec3( 1.12, 1.06, 0.97 ), smoothstep( ta - 0.09, ta + 0.09, me * 0.50 + 0.24 ) ), so );',
    '  return v * ( 1.0 + ( gros - 0.5 ) * 0.40 + ( g3.r - 0.42 ) * 0.40 + ( g2.b - 0.5 ) * 0.40 );',
    '}',

    '#ifdef EUROPE',
    'float bordure( const in vec2 xz ) { vec2 b = min( xz - mZone.xy, mZone.xy + mZone.zw - xz ); return 1.0 - smoothstep( 0.0, 2500.0, min( b.x, b.y ) ); }',
    '#endif',
    'void main() {',
    '  vec3 rel = vRel;',
    '  float haut = vHaut;',
    '#ifdef FONDU',
    '  if ( mTrame() >= mCreuxK ) discard;',
    '#endif',
    /* sous le niveau de la mer : le point vu est sur le plan d'eau, plus haut le long du regard */
    '#ifdef EUROPE',
    '  if ( haut < 0.0 && rel.y < -0.001 ) { rel *= min( 1.0, ( cameraPosition.y + mBaisse( rel.xz ) ) / - rel.y ); haut = 0.0; }',
    '#else',
    '  if ( haut < 0.0 && rel.y < -0.001 ) { rel *= min( 1.0, cameraPosition.y / - rel.y ); haut = 0.0; }',
    '#endif',
    '  vec3 P = vec3( cameraPosition.x + rel.x, max( haut, 0.0 ), cameraPosition.z + rel.z );',
    '  vec2 xz = P.xz;',
    '#ifdef EUROPE',
    '  xz += mOrigine;',                               // photos, rivage et motifs de la zone : en absolu
    '#endif',
    '  float dist = length( rel );',
    '  vec3 V = rel / dist;',
    '  float px = dist * uPixel;',
    '  vec4 dxz = vec4( dFdx( rel.xz ), dFdy( rel.xz ) );',
    '  float lum = mOmbreNuages( P );',
    '  vec3 col = vec3( 0.0 );',
    '  vec3 alb = uSolMer; vec3 N = vec3( 0.0, 1.0, 0.0 ); float eau = 1.0; float d = -254.0; float bati = 0.0;',

    '#if defined( LOIN )',
    /* ---- relief lointain ---- */
    '  vec4 g3 = texture2D( mGrain, mat2( 0.545, -0.838, 0.838, 0.545 ) * xz / 1730.0 ), gl = texture2D( mGrain, xz / 5100.0 );',
    '  vec2 uvL = ( xz + ( vec2( g3.g + g3.a, gl.a + g3.r ) - 1.0 ) * 130.0 - uLoinR.xy ) * uLoinR.z;',
    '  alb = PAYS( uvL );',
    '  vec2 hors = step( abs( uvL - 0.5 ), vec2( 0.5 ) );',
    '  float dm = distance( alb, uSolMer ) + ( g3.r - 0.4 ) * 0.008;',
    '  eau = max( 1.0 - hors.x * hors.y, ( 1.0 - smoothstep( 0.014, 0.022, dm ) ) * ( 1.0 - smoothstep( 20.0, 70.0, haut ) ) );',
    '  if ( eau > 0.0 ) d = -254.0;',
    '  vec4 cn = texture2D( uLoinN, uvL * 512.0 / 513.0 + 0.5 / 513.0 );',
    '  vec2 pn = cn.xy * 2.0 - 1.0; pn *= abs( pn );',
    '  pn += ( vec2( gl.g, g3.g ) - 0.5 ) * 0.42 * smoothstep( 0.02, 0.30, length( pn ) );',       // ravins que la grille de 400 m ne connaît pas
    '  N = vec3( pn.x, sqrt( max( 0.05, 1.0 - dot( pn, pn ) ) ), pn.y );',
    '  float pres = 1.0 - smoothstep( 900.0, 2600.0, dist );',
    '  vec4 g1 = vec4( 0.5 ), g2 = texture2D( mGrain, mat2( 0.829, 0.559, -0.559, 0.829 ) * xz / 397.0 );',
    '  vec3 brutL = alb;',
    '  alb = taches( alb, dist, gl.g, g2, g3 );',
    '  alb = graine( alb, xz, dxz, dist, N.y, 0.0, 0.0, g1, g2, g3, pres );',
    '  alb = mix( alb, brutL, eau );',
    '  lum *= 1.0 - cn.z;',
    '#else',

    /* ---- zone détaillée ---- */
    '#ifdef PHOTO',
    '  d = ( texture2D( uRivage, ( xz - mZone.xy ) / mZone.zw ).r * 255.0 - 128.0 ) * 2.0;',
    '  float fl = max( 0.8, px * 0.9 );',
    '  eau = 1.0 - smoothstep( - fl, fl, d );',
    '  vec2 uv = ( xz - uTuile.xy ) / 8192.0;',
    '  uv = uTuile.z + uv * ( 1.0 - 2.0 * uTuile.z );',
    '  vec4 g1 = vec4( 0.5 ), g2 = vec4( 0.5 );',
    '  float pres = 1.0 - smoothstep( 900.0, 2600.0, dist );',
    '  if ( pres > 0.0 ) {',
    '    g1 = texture2D( mGrain, xz / 57.3 );',
    '    g2 = texture2D( mGrain, mat2( 0.829, 0.559, -0.559, 0.829 ) * xz / 241.0 );',
    /* bords de la photo un peu dentelés : évite le flou d'agrandissement quand on vole bas */
    '    uv += ( vec2( g1.g, g1.a ) - 0.5 ) * pres * ( 3.4 / 8192.0 );',
    '  }',
    '  alb = LIRE( uPhotoA, uTeinteA, uv );',
    '  if ( uPhotoK > 0.0 ) alb = mix( alb, LIRE( uPhotoB, uTeinteB, uv ), uPhotoK );',
    '#ifdef AERO',
    '  vec2 ua = ( xz - uAeroR.xy ) * uAeroR.z;',
    '  vec2 ub = min( ua, 1.0 - ua );',
    '  float ka = uAeroR.w * smoothstep( 0.0, 0.03, min( ub.x, ub.y ) );',
    '  if ( ka > 0.0 ) alb = mix( alb, LIRE( uAero, uTeinteR, ua ), ka );',
    '#endif',
    '  vec4 ct = texture2D( uCarte, ( ( xz - mZone.xy ) / 32.0 + 0.5 ) / vec2( 1793.0, 1281.0 ) );',
    '  vec2 pn = ct.xy * 2.0 - 1.0; pn *= abs( pn );',
    '  N = vec3( pn.x, sqrt( max( 0.02, 1.0 - dot( pn, pn ) ) ), pn.y );',
    '  bati = ct.a;',
    '  vec4 g3 = texture2D( mGrain, mat2( 0.545, -0.838, 0.838, 0.545 ) * xz / 1730.0 );',
    '#ifdef EUROPE',
    /* bord de la zone, 2,5 km : la photo garde ses détails et prend peu à peu les couleurs du sol voisin (azur.webp) */
    '  float kb = bordure( xz ) * uLoinR.w;',
    '  if ( kb > 0.0 ) {',
    '    vec3 lo = textureLod( uLoin, ( xz - uLoinR.xy ) * uLoinR.z, 0.0 ).rgb;',
    '    vec3 mo = LIREN( uPhotoA, uTeinteA, uv, max( log2( float( textureSize( uPhotoA, 0 ).x ) / 41.0 ), 0.0 ) );',      // moyenne de la photo sur 200 m
    '    alb = mix( alb, mix( alb * clamp( ( lo + 0.01 ) / ( mo + 0.01 ), 0.25, 4.0 ), lo, eau ), kb ); gBord = kb;',
    '  }',
    '#else',
    /* bord de la zone détaillée : la photo précise se défait par plaques dans la photo lointaine */
    '  vec2 be = min( xz - mZone.xy, mZone.xy + mZone.zw - xz );',
    '  float kb = 1.0 - smoothstep( 0.0, 1300.0, min( be.x, be.y ) );',
    '  kb = kb > 0.0 ? smoothstep( 0.40, 0.72, kb + ( g3.a - 0.5 ) * 0.9 * ( 1.0 - kb ) + 0.05 ) * ( 1.0 - eau ) : 0.0;',
    '  if ( kb > 0.0 ) {',
    '    mat2 mh = mat2( 0.829, 0.559, -0.559, 0.829 ) / 397.0;',                              // netteté donnée, comme dans mer() : les voisins sont hors de la branche
    '    vec4 gl = textureGrad( mGrain, xz / 5100.0, dxz.xy / 5100.0, dxz.zw / 5100.0 ), h2 = textureGrad( mGrain, mh * xz, mh * dxz.xy, mh * dxz.zw );',
    '    vec3 lo = PAYSG( ( xz + ( vec2( g3.g + g3.a, gl.a + g3.r ) - 1.0 ) * 130.0 - uLoinR.xy ) * uLoinR.z, dxz.xy * uLoinR.z, dxz.zw * uLoinR.z );',
    '    alb = mix( alb, taches( lo, dist, gl.g, h2, g3 ), kb ); bati *= 1.0 - kb; ct.b *= 1.0 - kb;',
    '  }',
    '#endif',
    '  if ( eau < 1.0 ) alb = mix( graine( alb, xz, dxz, dist, N.y, ct.b, bati, g1, g2, g3, pres ), alb, eau );',
    '  alb = mix( alb, alb * vec3( 0.74, 0.72, 0.70 ), ( 1.0 - smoothstep( 1.0, 7.0, d ) ) * ( 1.0 - eau ) );',   // sable et rochers mouillés
    '#elif defined( EUROPE )',
    '  float kb = bordure( xz ) * uLoinR.w;',
    '  if ( kb > 0.0 ) alb = mix( alb, textureLod( uLoin, ( xz - uLoinR.xy ) * uLoinR.z, 0.0 ).rgb, kb );',
    '#endif',
    '#ifdef EUROPE',
    '  lum *= mOmbreRelief( vec3( xz.x, P.y + 2.0, xz.y ) );',
    '#else',
    '  lum *= mOmbreRelief( P + vec3( 0.0, 2.0, 0.0 ) );',
    '#endif',
    '  lum *= getShadowMask();',
    '#endif',

    /* ---- éclairage de la terre ---- */
    '  if ( eau < 1.0 ) {',
    '    vec3 al = alb / ( 1.0 + 1.15 * alb );',
    '    al = max( vec3( 0.0 ), mix( vec3( dot( al, vec3( 0.30, 0.59, 0.11 ) ) ), al, 1.16 ) ) * 1.10;',
    '    al *= mix( vec3( 1.0 ), vec3( 0.66, 0.68, 0.72 ), uPluie );',
    '    float nl = max( dot( N, uLumDir ), 0.0 ), plat = max( uLumDir.y, 0.0 );',
    '    nl = mix( plat, nl, uModele );',
    '    vec3 E = uLumCoul * nl * lum * 1.12 + mix( uSolE, uCielE, 0.5 + 0.5 * N.y );',
    /* villes de nuit : rues et façades éclairées, vues d'en haut */
    '    E += uNuit * bati * bati * vec3( 0.62, 0.36, 0.15 ) * ( 0.35 + 1.3 * alb.r / ( alb.r + 0.12 ) );',
    '    if ( uPhare.w > 0.0 ) { vec3 q = rel - uPhare.xyz; float l = length( q ); float c = dot( q / l, uPhareDir );',
    '      E += vec3( 1.0, 0.95, 0.85 ) * uPhare.w * smoothstep( 0.955, 0.995, c ) * max( dot( N, - q / l ), 0.0 ) / ( 1.0 + l * l * 0.0011 ); }',
    '    col = al * E * RECIPROCAL_PI;',
    '  }',
    '#ifdef EUROPE',
    '  if ( eau > 0.0 ) col = mix( col, mer( rel.xz, dxz, V, dist, alb, d, lum ), eau );',
    '#else',
    '  if ( eau > 0.0 ) col = mix( col, mer( xz, dxz, V, dist, alb, d, lum ), eau );',
    '#endif',
    '  gl_FragColor = vec4( mBrume( col, rel, cameraPosition.y ), 1.0 );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  /* ciel : table + soleil + lune + nuages hauts ; toujours au fond de l'image */
  var CIEL_V = [
    'varying vec3 vDir;',
    'void main() {',
    '  vDir = position;',
    '  vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * position * 1000.0, 1.0 );',
    '  gl_Position = p.xyww;',
    '}'
  ].join('\n');
  var CIEL_F = [
    '#include <common>',
    GLSL_UNIFORMES, GLSL_BRUME,
    'varying vec3 vDir;',
    'uniform vec3 uSoleil;', 'uniform vec3 uLune;', 'uniform vec4 uDisque;', 'uniform vec3 uHaloS;', 'uniform vec3 uCimeS;', 'uniform vec3 uCielE;',
    'uniform float uNuit;', 'uniform vec4 uHauts;', 'uniform vec4 uHautsD;', 'uniform sampler2D mGrain;',
    'void main() {',
    '  vec3 d = normalize( vDir );',
    '  vec3 col = mCielDe( d );',
    '  float cs = dot( d, uSoleil ), cl = dot( d, uLune );',
    '  float cache = 0.0;',
    /* nuages hauts : voiles de cirrus étirés par le vent, petits moutons d'altitude */
    '  if ( d.y > 0.004 && uHauts.z > 0.0 ) {',
    '    vec2 p = d.xz / ( d.y + 0.075 );',
    '    vec2 q = vec2( p.x * 0.86 + p.y * 0.51, - p.x * 0.51 + p.y * 0.86 ) + uHautsD.xy;',
    '    float nappe = texture2D( mGrain, q * 0.021 ).a;',
    '    vec4 t = texture2D( mGrain, q * 0.062 + 0.31 );',
    '    vec2 r = vec2( q.x * 0.042, q.y * 0.19 ) + vec2( 0.03, 0.10 ) * ( t.a - 0.5 );',
    '    float fil = texture2D( mGrain, r ).a, fin = texture2D( mGrain, r * vec2( 2.3, 4.7 ) + 0.17 ).a, tres = texture2D( mGrain, r * vec2( 5.0, 15.0 ) ).a;',
    '    float ci = fil * 0.62 + fin * 0.26 + tres * 0.12;',
    '    ci = smoothstep( 0.0, 0.55, ci - 0.36 + ( nappe - 0.5 ) * 0.9 + ( uHauts.x - 0.5 ) * 0.55 );',
    '    ci *= ci * uHauts.x * 0.80;',
    '    float ac = 0.0;',
    '    if ( uHauts.y > 0.0 ) {',
    '      vec4 m = texture2D( mGrain, q * 0.13 + uHautsD.zw, 1.5 ), m2 = texture2D( mGrain, mat2( 0.8, 0.6, -0.6, 0.8 ) * q * 0.29 + uHautsD.zw, 1.0 );',
    '      float ma = smoothstep( 0.62 - 0.30 * uHauts.y, 0.92 - 0.30 * uHauts.y, texture2D( mGrain, q * 0.043 + 0.63 ).a * 0.75 + t.a * 0.35 );',
    '      ac = ma * smoothstep( 0.16, 0.95, m.r * 0.52 + m2.r * 0.30 + ( m.a - 0.30 ) * 0.75 ) * 0.80;',
    '    }',
    '    float loin = smoothstep( 0.004, 0.16, d.y ) * uHauts.z;',
    '    float al = clamp( 1.0 - ( 1.0 - ci ) * ( 1.0 - ac ), 0.0, 1.0 ) * loin;',
    '    float ph = 0.26 + 0.55 * pow( max( cs, 0.0 ), 6.0 ) + 1.6 * pow( max( cs, 0.0 ), 90.0 );',
    '    vec3 cn = uCimeS * ph * 0.62 + uCielE * 0.30 + col * 0.25;',
    '    cn *= 1.0 - 0.28 * ac * smoothstep( 0.3, 0.9, ac );',
    '    col = mix( col, cn, al ); cache = al;',
    '  }',
    /* soleil : disque, puis éblouissement de l'objectif */
    '  float an = acos( clamp( cs, -1.0, 1.0 ) );',
    '  float hor = smoothstep( -0.004, 0.003, d.y );',
    '  col += uDisque.rgb * smoothstep( 0.0062, 0.0050, an ) * hor * ( 1.0 - 0.8 * cache );',
    '  col += uHaloS * ( 0.55 * exp( - an * 34.0 ) + 0.10 * exp( - an * 9.0 ) ) * mix( 1.0, 0.6, cache ) * smoothstep( -0.05, 0.02, d.y );',
    /* lune, avec ses mers */
    '  if ( uNuit > 0.0 ) {',
    '    float al = acos( clamp( cl, -1.0, 1.0 ) );',
    '    vec3 ex = normalize( cross( vec3( 0.0, 1.0, 0.0 ), uLune ) ), ey = cross( uLune, ex );',
    '    vec2 ql = vec2( dot( d, ex ), dot( d, ey ) ) / 0.0062;',
    '    float ta = 0.72 + 0.7 * ( texture2D( mGrain, ql * 0.11 + 0.23 ).a - 0.42 );',
    '    float vu = mTraverse( vec3( d.x, max( d.y, 0.02 ), d.z ) * 60000.0, 100.0 ).g;',
    '    col += uNuit * vu * ( vec3( 1.25, 1.2, 1.08 ) * ta * smoothstep( 1.0, 0.93, length( ql ) ) * step( 0.0, cl ) + vec3( 0.050, 0.058, 0.075 ) * ( exp( - al * 26.0 ) + 0.25 * exp( - al * 6.0 ) ) ) * uDisque.w * hor;',
    '  }',
    '  gl_FragColor = vec4( col, 1.0 );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '  gl_FragColor.rgb += ( rand( gl_FragCoord.xy ) - 0.5 ) / 255.0;',                       // casse les bandes des dégradés
    '}'
  ].join('\n');
  var ETOILES_V = [
    'attribute vec4 aEtoile;', 'uniform float uTailleP;', 'uniform mat3 uTourne;', 'uniform float uTemps;', 'varying vec4 vC;',
    'void main() {',
    '  vec3 d = uTourne * position;',
    '  vec4 p = projectionMatrix * vec4( mat3( viewMatrix ) * d * 1000.0, 1.0 );',
    '  gl_Position = p.xyww;',
    '  float sc = 1.0 + 0.35 * sin( uTemps * ( 5.0 + aEtoile.w * 7.0 ) + aEtoile.w * 90.0 ) * ( 1.0 - smoothstep( 0.0, 0.6, d.y ) );',
    '  gl_PointSize = uTailleP * mix( 1.7, 3.6, smoothstep( 0.1, 1.3, aEtoile.x ) );',
    '  vec3 t = mix( vec3( 1.0, 0.82, 0.62 ), vec3( 0.72, 0.84, 1.0 ), aEtoile.y );',
    '  vC = vec4( t * aEtoile.x * sc, smoothstep( 0.01, 0.30, d.y ) );',
    '}'
  ].join('\n');
  var ETOILES_F = [
    'varying vec4 vC;', 'uniform float uNuit;',
    'void main() {',
    '  float r = length( gl_PointCoord - 0.5 ) * 2.0;',
    '  gl_FragColor = vec4( vC.rgb * vC.a * exp( - r * r * 3.0 ) * uNuit * uNuit * 1.9, 1.0 );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');
  /* étoiles les plus connues : ascension droite (h), déclinaison (°), magnitude, teinte (0 rouge, 1 bleu) */
  var ASTRES = [6.75, -16.7, -1.4, 0.8, 18.62, 38.8, 0, 0.8, 14.26, 19.2, 0, 0.2, 5.28, 46, 0.1, 0.4, 5.24, -8.2, 0.1, 1, 5.92, 7.4, 0.5, 0, 7.65, 5.2, 0.4, 0.6, 19.85, 8.9, 0.8, 0.7,
    4.6, 16.5, 0.9, 0.1, 16.49, -26.4, 1, 0, 13.42, -11.2, 1, 1, 7.76, 28, 1.1, 0.3, 7.58, 31.9, 1.6, 0.8, 20.69, 45.3, 1.3, 0.8, 10.14, 12, 1.4, 0.9, 2.53, 89.3, 2, 0.5,
    11.06, 61.75, 1.8, 0.3, 11.03, 56.4, 2.4, 0.7, 11.9, 53.7, 2.4, 0.7, 12.26, 57, 3.3, 0.7, 12.9, 55.96, 1.8, 0.7, 13.4, 54.9, 2.2, 0.7, 13.79, 49.3, 1.9, 0.9,
    0.675, 56.5, 2.2, 0.2, 0.153, 59.15, 2.3, 0.5, 0.945, 60.7, 2.2, 1, 1.43, 60.2, 2.7, 0.6, 1.9, 63.7, 3.4, 0.9, 5.42, 6.35, 1.6, 1, 5.53, -0.3, 2.2, 1, 5.6, -1.2, 1.7, 1,
    5.68, -1.94, 1.8, 1, 5.8, -9.67, 2.1, 1, 11.82, 14.57, 2.1, 0.6, 10.33, 19.84, 2.1, 0.3, 12.69, -1.45, 2.8, 0.6, 15.58, 26.7, 2.2, 0.7, 14.85, 74.16, 2.1, 0.2, 5.44, 28.6, 1.7, 0.9, 3.79, 24.1, 2.9, 1];

  /* ================================================================== 5. relief lointain */

  /*
   * Maillage de 204,8 km en triangles rectangles emboîtés (grille 513²) : gros sur la mer et les plaines, fins sur les
   * crêtes et près de la zone détaillée, laissée en creux ; une bande la coud au bord exact de la zone (avec un
   * mur vers le bas qui cache les écarts du terrain vu en gros), un cadre de mer prolonge l'horizon à 320 km.
   */
  function relieurLoin(ph) {
    var L = ph.loin, n = L.n, m = n - 1, H = L.H, Z = ph.zone, err = new Float32Array(n * n), x1 = Z.x0 + Z.l, z1 = Z.z0 + Z.h;
    var ti0 = Math.floor((Z.x0 - L.x0) / L.pas), ti1 = Math.ceil((x1 - L.x0) / L.pas), tj0 = Math.floor((Z.z0 - L.z0) / L.pas), tj1 = Math.ceil((z1 - L.z0) / L.pas);
    var nbT = m * m * 2 - 2, nbP = nbT - m * m, pos = [], idx = [], rang = new Int32Array(n * n), coupes = new Uint8Array((n * n >> 3) + 1);      // un bit par sommet où un triangle s'est partagé
    function coins(i, c) {                             // sommets du i-ième triangle de l'arbre
      var id = i + 2, ax = 0, ay = 0, bx = 0, by = 0, cx = 0, cy = 0;
      if (id & 1) bx = by = cx = m; else ax = ay = cy = m;
      while ((id >>= 1) > 1) {
        var mx = (ax + bx) >> 1, my = (ay + by) >> 1;
        if (id & 1) { bx = ax; by = ay; ax = cx; ay = cy; } else { ax = bx; ay = by; bx = cx; by = cy; }
        cx = mx; cy = my;
      }
      c[0] = ax; c[1] = ay; c[2] = bx; c[3] = by; c[4] = cx; c[5] = cy;
    }
    var c6 = new Int32Array(6);
    function sommet(k) {
      if (!rang[k]) { pos.push(L.x0 + (k % n) * L.pas, H[k], L.z0 + Math.floor(k / n) * L.pas); rang[k] = pos.length / 3; }
      return rang[k] - 1;
    }
    function decoupe(ax, ay, bx, by, cx, cy) {
      var mx = (ax + bx) >> 1, my = (ay + by) >> 1, k = my * n + mx;
      if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && err[k] > 1) { coupes[k >> 3] |= 1 << (k & 7); decoupe(cx, cy, ax, ay, mx, my); decoupe(bx, by, cx, cy, mx, my); return; }
      var gx = (ax + bx + cx) / 3, gy = (ay + by + cy) / 3;
      if (gx > ti0 && gx < ti1 && gy > tj0 && gy < tj1) return;                                   // le creux
      idx.push(sommet(ay * n + ax), sommet(by * n + bx), sommet(cy * n + cx));
    }
    function bande() {
      function cote(ex0, ez0, ex1, ez1, ix0, iz0, ix1, iz1) {      // du bord du creux (grille lointaine) au bord de la zone
        var ne = Math.round((Math.abs(ex1 - ex0) + Math.abs(ez1 - ez0)) / L.pas), nf = Math.round((Math.abs(ix1 - ix0) + Math.abs(iz1 - iz0)) / 32), fr = [], ht = [], ni, i;
        /* au pas du relief proche sur la terre (aucun jour sous les crêtes), quatre fois plus large en mer */
        for (i = 0; i <= nf; i++) ht.push(Math.max(0, ph.hauteur(ix0 + (ix1 - ix0) * i / nf, iz0 + (iz1 - iz0) * i / nf)));
        for (i = 0; i <= nf; i++) if (i % 4 === 0 || ht[i - 1] + ht[i] + ht[i + 1] > 0) fr.push(i);
        ni = fr.length - 1;
        var e = pos.length / 3;
        for (i = 0; i <= ne; i++) { var x = ex0 + (ex1 - ex0) * i / ne, z = ez0 + (ez1 - ez0) * i / ne; pos.push(x, H[Math.round((z - L.z0) / L.pas) * n + Math.round((x - L.x0) / L.pas)], z); }
        var d = pos.length / 3;
        for (i = 0; i <= ni; i++) pos.push(ix0 + (ix1 - ix0) * fr[i] / nf, ht[fr[i]], iz0 + (iz1 - iz0) * fr[i] / nf);
        var f = pos.length / 3;
        for (i = 0; i <= ni; i++) pos.push(pos[(d + i) * 3], pos[(d + i) * 3 + 1] - (pos[(d + i) * 3 + 1] > 0 ? 160 : 40), pos[(d + i) * 3 + 2]);
        for (i = 0; i < ni; i++) idx.push(d + i, d + i + 1, f + i, f + i, d + i + 1, f + i + 1);
        var a = 0, b = 0;
        while (a < ne || b < ni) {
          if (b >= ni || (a < ne && (a + 1) / ne <= fr[b + 1] / nf)) { idx.push(e + a, d + b, e + a + 1); a++; } else { idx.push(e + a, d + b, d + b + 1); b++; }
        }
      }
      var X0 = L.x0 + ti0 * L.pas, X1 = L.x0 + ti1 * L.pas, Z0 = L.z0 + tj0 * L.pas, Z1 = L.z0 + tj1 * L.pas;
      cote(X0, Z0, X1, Z0, Z.x0, Z.z0, x1, Z.z0); cote(X1, Z0, X1, Z1, x1, Z.z0, x1, z1);
      cote(X1, Z1, X0, Z1, x1, z1, Z.x0, z1); cote(X0, Z1, X0, Z0, Z.x0, z1, Z.x0, Z.z0);
      /* cadre de mer jusqu'à 320 km */
      var A = L.x0, B = L.x0 + m * L.pas, C = L.z0, D = L.z0 + m * L.pas, G = 320000, o = pos.length / 3;
      pos.push(A, 0, C, B, 0, C, B, 0, D, A, 0, D, -G, 0, -G, G, 0, -G, G, 0, G, -G, 0, G);
      for (var i = 0; i < 4; i++) { var j = (i + 1) % 4; idx.push(o + i, o + 4 + i, o + 4 + j, o + i, o + 4 + j, o + j); }
    }
    return {
      travaux: [
        { n: Math.ceil(nbT / 4096), f: function (l) {   // erreurs, des petits triangles aux grands
          for (var i = nbT - 1 - l * 4096, fin = Math.max(-1, i - 4096); i > fin; i--) {
            coins(i, c6);
            var a = c6[1] * n + c6[0], b = c6[3] * n + c6[2], mx = (c6[0] + c6[2]) >> 1, my = (c6[1] + c6[3]) >> 1, k = my * n + mx;
            var ex = Math.max(ti0 - mx, mx - ti1, 0), ey = Math.max(tj0 - my, my - tj1, 0), dz = Math.sqrt(ex * ex + ey * ey);
            var bordure = (mx === ti0 || mx === ti1) && my >= tj0 && my <= tj1 || (my === tj0 || my === tj1) && mx >= ti0 && mx <= ti1;
            var dedans = mx > ti0 && mx < ti1 && my > tj0 && my < tj1;
            var e = dedans ? 0 : bordure ? 1e6 : Math.abs((H[a] + H[b]) / 2 - H[k]) / Math.min(150, 16 + dz * 0.9);
            if (!dedans && !bordure && (H[k] <= 0) !== (H[a] + H[b] <= 0)) e = Math.max(e, 1.6 - dz / 60);      // garde les côtes
            if (e > err[k]) err[k] = e;
            if (i < nbP) {
              var g = ((c6[1] + c6[5]) >> 1) * n + ((c6[0] + c6[4]) >> 1), d = ((c6[3] + c6[5]) >> 1) * n + ((c6[2] + c6[4]) >> 1);
              err[k] = Math.max(err[k], err[g], err[d]);
            }
          }
        } },
        { n: 1, f: function () { decoupe(0, 0, m, m, m, 0); decoupe(m, m, 0, 0, 0, m); bande(); L.coupes = coupes; } }
      ],
      pos: pos, idx: idx
    };
  }

  /* mur sous le bord de la zone (Europe) : il ferme les jours entre elle et le sol voisin, dessinés chacun à sa finesse */
  function murDeZone(ph) {
    var Z = ph.zone, pos = [], idx = [];
    function cote(x, z, dx, dz, n) {
      var ht = [], i, k = pos.length / 3, r = 0;
      for (i = 0; i <= n; i++) ht.push(Math.max(0, ph.hauteur(x + dx * i * 32, z + dz * i * 32)));
      for (i = 0; i <= n; i++) if (i % 4 === 0 || ht[i - 1] + ht[i] + ht[i + 1] > 0) { pos.push(x + dx * i * 32, ht[i], z + dz * i * 32, x + dx * i * 32, ht[i] - (ht[i] > 0 ? 160 : 40), z + dz * i * 32); r++; }
      for (i = 1; i < r; i++, k += 2) idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
    cote(Z.x0, Z.z0, 1, 0, Z.l / 32); cote(Z.x0 + Z.l, Z.z0, 0, 1, Z.h / 32); cote(Z.x0, Z.z0 + Z.h, 1, 0, Z.l / 32); cote(Z.x0, Z.z0, 0, 1, Z.h / 32);
    return { pos: pos, idx: idx };
  }

  /* ================================================================== 6. ce qui suit l'avion (Europe) */

  /*
   * Carré de n × n valeurs au pas « pas », coin sur un multiple absolu de « cale ». Quand l'avion s'écarte du centre, on garde ce qui reste
   * dedans et on lit le reste ligne par ligne, par lire(X, Z) en absolu. H est un brouillon : on n'affiche jamais que des copies finies.
   *   partir(X, Z)   nouveau centre ; suite() lit une ligne et rend vrai quand tout est lu ; ecart(X, Z) distance au centre (infinie : rien de lu)
   *   abimer(X0, Z0, X1, Z1, mer)   le sol a changé là (mer : c'est de l'eau, rien à relire où il n'y avait déjà rien) : relu au prochain départ ; abime() dit s'il y a de quoi
   *   change         ce passage a trouvé du neuf
   */
  function carreFlottant(n, pas, cale, Type, lire) {
    var H = new Type(n * n), demi = (n - 1) * pas / 2, C = { n: n, pas: pas, H: H, x0: 0, z0: 0, plein: false, change: false }, abimes = [], relus = [], ligne = n, a0 = 0, a1 = 0, b0 = 0, b1 = 0;
    C.ecart = function (X, Z) { return C.plein ? Math.max(Math.abs(X - C.x0 - demi), Math.abs(Z - C.z0 - demi)) : Infinity; };
    C.abime = function () { return abimes.length > 0; };
    C.abimer = function (X0, Z0, X1, Z1, mer) {
      if (X1 < C.x0 || Z1 < C.z0 || X0 > C.x0 + 2 * demi || Z0 > C.z0 + 2 * demi) return;
      abimes.push([X0, Z0, X1, Z1, !!mer]);
      if (abimes.length > 12) abimes = [abimes.reduce(function (a, b) { return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3]), a[4] && b[4]]; })];
    };
    C.partir = function (X, Z) {
      var x = Math.round((X - demi) / cale) * cale, z = Math.round((Z - demi) / cale) * cale, di = (x - C.x0) / pas, dj = (z - C.z0) / pas, q, j;
      a0 = a1 = b0 = b1 = 0; C.change = !C.plein || !!di || !!dj;
      if (C.plein && Math.abs(di) < n && Math.abs(dj) < n) {
        a0 = Math.max(0, -di); a1 = Math.min(n, n - di); b0 = Math.max(0, -dj); b1 = Math.min(n, n - dj);
        if (di || dj) for (q = 0; q < b1 - b0; q++) { j = dj >= 0 ? b0 + q : b1 - 1 - q; H.copyWithin(j * n + a0, (j + dj) * n + a0 + di, (j + dj) * n + a1 + di); }
      }
      C.x0 = x; C.z0 = z; C.plein = false; relus = abimes; abimes = []; ligne = 0;
    };
    function de(j, i, fin) { for (var Z = C.z0 + j * pas, o = j * n + i, v; i < fin; i++, o++) { v = H[o]; H[o] = lire(C.x0 + i * pas, Z); if (H[o] !== v) C.change = true; } }
    C.suite = function () {
      if (ligne >= n) return true;
      var j = ligne++, Z = C.z0 + j * pas, k, r, i, fin;
      if (j < b0 || j >= b1) de(j, 0, n);
      else {
        de(j, 0, a0); de(j, a1, n);
        for (k = 0; k < relus.length; k++) {
          r = relus[k]; if (Z < r[1] || Z > r[3]) continue;
          i = borne(Math.ceil((r[0] - C.x0) / pas), a0, a1); fin = borne(Math.floor((r[2] - C.x0) / pas) + 1, a0, a1);
          if (r[4]) while (i < fin && H[j * n + i] <= 0) i++;
          de(j, i, fin);
        }
      }
      if (ligne < n) return false;
      C.plein = true;
      return true;
    };
    return C;
  }

  /* ================================================================== 7. le monde */

  function maintenant() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  /* entre deux tranches de calcul : js/sim/charge.js, à défaut (essais) une minuterie */
  function ceder(f) { var c = GG.sim.charge; if (c && c.ceder) c.ceder(f); else setTimeout(f, 0); }
  /* déroule une liste de travaux [{n, f}] par tranches de quelques millisecondes : l'écran reste vivant */
  function derouler(liste, tranche, surPart) {
    return new Promise(function (ok, non) {
      var t = 0, i = 0, total = 0, fait = 0;
      liste.forEach(function (x) { total += x.n; });
      (function suite() {
        try {
          var d = maintenant();
          while (t < liste.length) {
            if (i >= liste[t].n) { t++; i = 0; continue; }
            liste[t].f(i++); fait++;
            if (maintenant() - d > tranche) break;
          }
          if (surPart) surPart(fait / total);
        } catch (e) { non(e); return; }
        if (t >= liste.length) ok(); else ceder(suite);
      })();
    });
  }

  /* avance une file de travaux [{n, f, i}] pendant ms millisecondes, un pas au moins */
  function avancer(l, ms) { var d = maintenant(), t; while (l.length) { t = l[0]; t.f(t.i++); if (t.i >= t.n) l.shift(); if (maintenant() - d >= ms) return; } }

  /*
   * Les photos du sol, sur la carte graphique, en deux morceaux, comme celles de l’Europe (« magasin », europe-sol.js) : la clarté en pleine taille (un octet par point), la teinte en
   * demi-taille (deux octets). Un fichier WebP ne garde lui-même qu’une teinte pour quatre points : dépliée en rouge, vert, bleu et un octet vide, la photo pèse deux fois et demie plus sans
   * rien montrer de plus. Seule une photo réduite en arrivant (celle d’attente, 512 points) y perd un peu de finesse, dans sa teinte, jamais dans sa clarté. L’image passe, d’un coup
   * (512 points de côté au plus) ou 256 lignes à la fois, par une texture de travail qui la réduit en lumière vraie (la moyenne des racines assombrirait les villes de loin) ; chaque
   * étage s’écrit ensuite à sa place.
   * Rend { creer(côté, vive) → texture (clarté ; sa teinte est dans .teinte, et part avec elle), bande(texture, image, y), repos() à chaque image sans envoi, octets(), detruire(),
   * essai() → vrai si la carte graphique sait faire : une petite image unie fait tout le trajet, et l’on relit ce qui en reste }.
   * vive : l’anisotropie d’une image qui n’est pas une photo du sol ; ses couleurs peuvent être franches (litDeux(true)).
   */
  var DEUX_V = '#version 300 es\nin vec2 p; void main() { gl_Position = vec4( p, 0.0, 1.0 ); }';
  var DEUX_F = '#version 300 es\nprecision highp float; uniform sampler2D s; uniform ivec3 n; out vec4 c;\n' +
    'void main() { vec3 r = sqrt( texelFetch( s, ivec2( gl_FragCoord.xy ) - ivec2( 0, n.y ), n.x ).rgb ); vec2 t = vec2( r.r - r.b, r.g - 0.5 * ( r.r + r.b ) ); ' +
    'c = n.z < 1 ? vec4( dot( r, vec3( 0.25, 0.5, 0.25 ) ), 0.0, 0.0, 1.0 ) : vec4( 0.50196 + ( n.z < 2 ? t : 0.5 * t ), 0.0, 1.0 ); }';
  function photosEnDeux(THREE, renderer, aniso) {
    var gl = renderer.getContext(), etat = renderer.state, zero = new THREE.Vector2(), vue = new THREE.Vector4(), source = new THREE.Texture(), travail = null, calme = 0, prog = null, uS, uN, vao, tampon, cadre;
    function nuanceur(genre, texte) { var s = gl.createShader(genre); gl.shaderSource(s, texte); gl.compileShader(s); gl.attachShader(prog, s); gl.deleteShader(s); }
    function ouvrir() {                                // à la première photo ; la suite s’en ressert
      var avant = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
      prog = gl.createProgram(); nuanceur(gl.VERTEX_SHADER, DEUX_V); nuanceur(gl.FRAGMENT_SHADER, DEUX_F); gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog);
      uS = gl.getUniformLocation(prog, 's'); uN = gl.getUniformLocation(prog, 'n');
      vao = gl.createVertexArray(); tampon = gl.createBuffer(); cadre = gl.createFramebuffer();
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, tampon); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(avant); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    }
    function ranger() { if (travail) travail.dispose(); travail = null; }
    function plan(l, format, a) {
      var t = new THREE.FramebufferTexture(l, l);
      t.format = format; t.flipY = false; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = a; t.generateMipmaps = false; renderer.initTexture(t);
      return t;
    }
    function creer(l, vive) {
      var a = vive || aniso, t = plan(l, THREE.RedFormat, a); t.teinte = plan(l >> 1, THREE.RGFormat, a); t.userData = { l: l, teinte: vive ? 2 : 1 };
      t.addEventListener('dispose', function () { t.teinte.dispose(); });
      return t;
    }
    function bande(t, image, y) {
      var l = t.userData.l, h = image.height, L = l > 1024 ? 2048 : l > 512 ? 1024 : 512, garde, q, n, j, id;
      if (gl.isContextLost()) return;                  // la carte graphique a tout perdu : ecran.js referme, et l’on recommencera
      if (!prog) ouvrir();
      if (!travail || travail.image.width !== L) {
        ranger(); travail = new THREE.FramebufferTexture(L, L > 512 ? 256 : 512);
        travail.colorSpace = THREE.SRGBColorSpace; travail.flipY = false; travail.minFilter = THREE.LinearMipmapLinearFilter; travail.generateMipmaps = true;
      }
      calme = 0; source.image = image; renderer.copyTextureToTexture(zero, source, travail); source.image = null;
      garde = gl.getParameter(gl.VERTEX_ARRAY_BINDING);
      etat.setBlending(THREE.NoBlending); etat.disable(gl.CULL_FACE); etat.disable(gl.SCISSOR_TEST); etat.disable(gl.STENCIL_TEST); etat.buffers.depth.setTest(false); etat.buffers.color.setMask(true);
      etat.bindFramebuffer(gl.FRAMEBUFFER, cadre); etat.useProgram(prog); gl.bindVertexArray(vao);
      etat.activeTexture(gl.TEXTURE0); etat.bindTexture(gl.TEXTURE_2D, renderer.properties.get(travail).__webglTexture); gl.uniform1i(uS, 0);
      for (q = 0; q < 2; q++) {
        id = renderer.properties.get(q ? t.teinte : t).__webglTexture;
        for (n = q; l >> n; n++) {                     // sous une ligne par bande (huit points de côté et moins), la dernière bande l’emporte : rien n’est jamais vu d’aussi loin
          j = Math.min(y >> n, (l >> n) - 1); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, id, n - q);
          etat.viewport(vue.set(0, j, l >> n, Math.max(1, h >> n))); gl.uniform3i(uN, n, j, q && t.userData.teinte); gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      }
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      gl.bindVertexArray(garde); etat.unbindTexture(); renderer.setRenderTarget(renderer.getRenderTarget());
    }
    function essai() {
      var juste = true, c, x, t;
      function relit(q, n, a, b) {
        var v = new Uint8Array(4);
        etat.bindFramebuffer(gl.FRAMEBUFFER, cadre); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, renderer.properties.get(q).__webglTexture, n);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, v); if (Math.abs(v[0] - a) > 9 || Math.abs(v[1] - b) > 9) juste = false;
      }
      try {
        c = document.createElement('canvas'); c.width = c.height = 16; x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = 'rgb(160,120,80)'; x.fillRect(0, 0, 16, 16);
        t = creer(16); bande(t, c, 0); relit(t, 0, 111, 0); relit(t, 2, 111, 0); relit(t.teinte, 0, 207, 127); relit(t.teinte, 2, 207, 127);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, null, 0);
      } catch (e) { juste = false; }
      renderer.setRenderTarget(renderer.getRenderTarget()); if (t) t.dispose();
      return juste;
    }
    return {
      creer: creer, bande: bande, essai: essai, repos: function () { if (travail && ++calme > 30) ranger(); },
      octets: function () { return travail ? travail.image.width * travail.image.height * 5.34 : 0; },
      detruire: function () { ranger(); if (!prog) return; gl.deleteProgram(prog); gl.deleteVertexArray(vao); gl.deleteBuffer(tampon); gl.deleteFramebuffer(cadre); prog = null; }
    };
  }

  var QUALITES = {
    /* portee : distance (m) du premier niveau de détail du relief ; hd : tuiles 2048² au plus ; pres : tuiles 1024² ;
       dhd, dpres : distances d'emploi ; ombre : côté de la carte d'ombre ; env : largeur de l'environnement ;
       mo : mémoire de textures à ne pas dépasser, même pendant les fondus (Mo) : de quoi tenir tout ce que « hd » et « pres » permettent, et un fondu ;
       bloc : la même, quand les photos restent d'un bloc */
    eco: { portee: 1500, hd: 0, pres: 4, dhd: 0, dpres: 6500, aniso: 4, ombre: 0, grain: 256, env: 64, loin: 1024, mo: 65, bloc: 110 },
    normale: { portee: 2600, hd: 2, pres: 4, dhd: 3200, dpres: 9000, aniso: 8, ombre: 1024, grain: 512, env: 192, loin: 1536, mo: 92, bloc: 166 },
    haute: { portee: 3800, hd: 3, pres: 6, dhd: 4600, dpres: 13000, aniso: 16, ombre: 2048, grain: 512, env: 256, loin: 2048, mo: 137, bloc: 245 }
  };

  function creer(o) {
    var THREE = root.THREE, donnees = o.donnees, renderer = o.renderer, scene = o.scene, M = donnees.monde, Z = M.zone;
    var nomQ = QUALITES[o.qualite] ? o.qualite : 'normale', Q = QUALITES[nomQ], progres = o.progres || function () {};
    function avec(l) { var q = {}, k; for (k in Q) q[k] = Q[k]; for (k in l) q[k] = l[k]; Q = q; }
    if (o.limites) avec(o.limites);      /* un jeu au ras du sol borne les photos lointaines : { hd, pres, dpres, mo } */
    var ph = physique(donnees, true), G = ph.grille, mort = false;
    /* l'Europe autour de la zone (docs/EUROPE.md, § 5.3) : E son sol, S son paysage, O l'origine des coordonnées locales. Sans elle, O reste (0, 0). */
    var E = o.europe && o.europe.base && GG.sim.europe && GG.sim.europe.creer ? GG.sim.europe.creer({ base: o.europe.base, physique: ph, origine: { x: (o.europe.origine || {}).x || 0, z: (o.europe.origine || {}).z || 0 } }) : null, S = null;
    var O = E ? E.origine : { x: 0, z: 0 }, sols = E || ph, atm = atmosphere(!!E);
    var demi = THREE.DataUtils.toHalfFloat, aniso = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy());
    var m = { qualite: nomQ, pistes: E ? E.pistes : M.pistes, zone: Z, decor: null, nuit: 0, exposition: 1.3, soleil: { x: 0, y: 1, z: 0 }, heureActuelle: 12 };
    ['hauteur', 'normale', 'sol', 'distRivage', 'vent', 'vegetation', 'densiteVille'].forEach(function (k) { m[k] = sols[k]; });
    m.pisteA = sols.piste; m.donnees = donnees;
    if (E) { m.europe = true; m.origine = O; m.base = E.base; m.solPret = E.solPret; m.couleurSol = E.couleurSol; m.climat = E.climat; m.niveau = E.niveau; m.zonePleine = false; }

    /* ---------------------------------------------------------------- textures */
    var jetables = [];                                 // tout ce qu'il faut rendre à la fin
    function garder(x) { jetables.push(x); return x; }
    function texDonnees(d, l, h, format, type, lineaire) {
      var t = garder(new THREE.DataTexture(d, l, h, format, type));
      t.minFilter = t.magFilter = lineaire ? THREE.LinearFilter : THREE.NearestFilter; t.needsUpdate = true;
      return t;
    }
    function repete(t) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso; return t; }
    var unGris = new Uint8Array([70, 78, 58, 255]);
    var texVide = texDonnees(unGris, 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType, true); texVide.colorSpace = THREE.SRGBColorSpace;
    /* deux : les photos en deux morceaux. La voiture, qui en borne le nombre (o.limites), les garde d’un bloc : son image ne change pas au point près */
    var deux = !o.limites && typeof createImageBitmap === 'function' && THREE.FramebufferTexture ? photosEnDeux(THREE, renderer, aniso) : null, photoVide = texVide;
    if (deux && !deux.essai()) { deux.detruire(); deux = null; }                  // une carte graphique qui n’écrit pas là rendrait un sol tout bleu : les photos y restent d’un bloc
    if (!deux && !o.limites) avec({ mo: Q.bloc });
    if (deux) { photoVide = texDonnees(new Uint8Array([64]), 1, 1, THREE.RedFormat, THREE.UnsignedByteType, true); photoVide.teinte = texDonnees(new Uint8Array([139, 141]), 1, 1, THREE.RGFormat, THREE.UnsignedByteType, true); }
    function teinteDe(u) { return { get value() { return u.value.teinte; } }; }      // suit la photo de l’uniforme u, où qu’on la change
    var lutDemi = new Uint16Array(NL * NL * 4), texLut = texDonnees(lutDemi, NL, NL, THREE.RGBAFormat, THREE.HalfFloatType, true);
    var OL = Math.round(Z.l / 64) + 1, OH = Math.round(Z.h / 64) + 1, ombreDemi = new Uint16Array(OL * OH).fill(demi(-500));
    var texOmbre = texDonnees(ombreDemi, OL, OH, THREE.RedFormat, THREE.HalfFloatType, true);
    var loinN = new Uint8Array(513 * 513 * 4), texLoinN = texDonnees(loinN, 513, 513, THREE.RGBAFormat, THREE.UnsignedByteType, true);

    /* ---------------------------------------------------------------- uniformes partagés */
    var V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4;
    var U = m.uniformes = {
      uTemps: { value: 0 }, uPixel: { value: 0.0015 }, uNuit: { value: 0 }, uPluie: { value: 0 }, uModele: { value: 0.6 },
      mCielLut: { value: texLut }, mAzSoleil: { value: new V2(0, 1) }, mBrumeR: { value: new V3(BR[0] * 0.70, BR[1] * 0.70, BR[2] * 0.62) }, mBrumeA: { value: new V3(1e-4, 1 / 1200, 1 / HR) },
      uSoleil: { value: new V3(0, 1, 0) }, uLune: { value: new V3(0, -1, 0) }, uLumDir: { value: new V3(0, 1, 0) }, uLumCoul: { value: new V3(3, 3, 3) },
      uCielE: { value: new V3(0.3, 0.4, 0.6) }, uSolE: { value: new V3(0.1, 0.1, 0.1) }, uDisque: { value: new V4(1, 1, 1, 1) }, uHaloS: { value: new V3(1, 1, 1) }, uCimeS: { value: new V3(1, 1, 1) },
      uHauts: { value: new V4(0.3, 0, 1, 0) }, uHautsD: { value: new V4(0, 0, 0, 0) },
      mZone: { value: new V4(Z.x0, Z.z0, Z.l, Z.h) }, mNuages: { value: new V4(0, 0, 1 / 9300, 0) }, mNuagesB: { value: new V3(0.6, 1200, 0.12) }, mGrain: { value: null }, mOmbreTex: { value: texOmbre },
      uMer: { value: new V4(0.02, 0.1, 9, 0) }, uVent: { value: null }, uVagD1: { value: new V4() }, uVagD2: { value: new V4() }, uVagues: { value: null },
      uSolMer: { value: new V3() }, uRivage: { value: null }, uCarte: { value: null }, uHaut: { value: null }, uGrille: { value: new V4(G.nx - 1, G.nz - 1, G.pas, Q.portee) },
      uLoin: { value: texVide }, uLoinR: { value: new V4(M.loin.x0, M.loin.z0, 1 / M.loin.cote, 0) }, uLoinN: { value: texLoinN },
      uPhare: { value: new V4(0, 0, 0, 0) }, uPhareDir: { value: new V3(0, 0, -1) },
      uTailleP: { value: 1 }, uTourne: { value: new THREE.Matrix3() }
    };
    U.uVent.value = [1, 0, 0, 1];                      // mat2, par colonnes
    /* le relief que lit le sol de la zone. En Europe, les uniformes communs du même nom décrivent celui qui entoure l'avion, où qu'il soit (suivreRelief) */
    var UZ = { mZone: U.mZone, uHaut: U.uHaut, uGrille: U.uGrille, mOmbreTex: U.mOmbreTex };
    if (E) {
      for (var kz in UZ) UZ[kz] = { value: UZ[kz].value && UZ[kz].value.isVector4 ? UZ[kz].value.clone() : UZ[kz].value };
      U.mOrigine = { value: new V2(O.x, O.z) }; U.mCourbe = { value: new V2(40000, 1 / (2 * RT)) };
      U.mCreux = { value: new V4() }; U.mCreuxK = { value: 0 };
      U.mOmbreLoin = { value: null }; U.mOmbreLoinR = { value: new V4(0, 0, 1 / 512, 513) }; U.mNuagesP = { value: new V3(1e6, 2e6, 0) };
      U.uMerP = { value: [new V4(), new V4(), new V4(), new V4(), new V4()] }; U.uVilles = { value: null }; U.uVillesR = { value: new V4(0, 0, 1 / 65536, 0) };
    }
    (function () { var c = new THREE.Color().setRGB(M.solMer[0], M.solMer[1], M.solMer[2], THREE.SRGBColorSpace); U.uSolMer.value.set(c.r, c.g, c.b); })();
    m.glsl = { uniformes: GLSL_UNIFORMES, brume: GLSL_BRUME, ombreUniformes: GLSL_OMBRE_U, ombre: GLSL_OMBRE };
    /* pour les nuanceurs du sol d'Europe, dans cet ordre : uniformes, ombreUniformes, solUniformes, brume, ombre, courbe, creux, mer, terre (après #include <common>) */
    if (E) m.glsl = { uniformes: GLSL_UNIFORMES, brume: GLSL_BRUME, ombreUniformes: GLSL_OMBRE_UE, ombre: GLSL_OMBRE_E, solUniformes: '#define EUROPE 1\n' + GLSL_SOL_U, courbe: GLSL_COURBE, creux: GLSL_CREUX, mer: GLSL_MER, terre: GLSL_TERRE };
    var lumU = THREE.UniformsUtils.clone(THREE.UniformsLib.lights);   // rempli par le moteur (ombre portée)

    function uniformesDe(noms, plus) {
      var u = {}, k; noms.forEach(function (n) { u[n] = U[n]; });
      for (k in plus) u[k] = plus[k];
      return u;
    }
    var U_CIEL = ['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA'], U_OMBRE = ['mOmbreTex', 'mZone', 'mNuages', 'mNuagesB', 'mGrain'];
    var U_SOL = U_CIEL.concat(U_OMBRE, ['uTemps', 'uPixel', 'uLumDir', 'uLumCoul', 'uCielE', 'uSolE', 'uNuit', 'uPluie', 'uModele', 'uSolMer', 'uVagues', 'uVagD1', 'uVagD2', 'uMer', 'uVent',
      'uRivage', 'uPhare', 'uPhareDir', 'uCarte', 'uHaut', 'uGrille', 'uLoin', 'uLoinR', 'uLoinN']);
    if (deux && !E) { U.uLoin.value = photoVide; U.uTeinteL = teinteDe(U.uLoin); U_SOL.push('uTeinteL'); }
    if (E) { U_OMBRE = U_OMBRE.concat(['mOmbreLoin', 'mOmbreLoinR', 'mNuagesP']); U_SOL = U_SOL.concat(['mOmbreLoin', 'mOmbreLoinR', 'mNuagesP', 'mOrigine', 'mCourbe', 'mCreux', 'mCreuxK', 'uMerP', 'uVilles', 'uVillesR']); }
    /*
     * m.phase(periode, [a, b, c, d]) → uniforme (vec2) : un motif répété tous les « periode » mètres, accroché au sol absolu mais lu depuis la caméra,
     * texture(motif, mat2(a, b, c, d) * rel.xz / periode + phase) : aussi fin à Moscou qu'à Nice, et rien ne bouge quand l'origine glisse.
     */
    var phases = [];
    m.phase = function (periode, r) { var u = { value: new V2() }; r = r || [1, 0, 0, 1]; phases.push({ u: u.value, a: r[0] / periode, b: r[1] / periode, c: r[2] / periode, d: r[3] / periode }); return u; };
    /* tout ce que lisent les morceaux de m.glsl, par référence, dans un objet neuf ; plus.ombre : avec les lampes du moteur (lights: true, ombre portée de l'avion) */
    m.uniformesSol = function (plus) {
      var u = uniformesDe(U_SOL, plus), k;
      if (u.ombre) { delete u.ombre; for (k in lumU) u[k] = lumU[k]; }
      return u;
    };

    /* ---------------------------------------------------------------- matériaux des autres : brume et ombres communes */
    /*
     * m.habiller(materiau, options) : à appeler une fois, avant le premier rendu ; rend le matériau.
     *   options.colle : fraction de distance (ex. 0.002) dont l'objet est tiré vers la caméra dans le tampon de
     *     profondeur seulement : pour tout ce qui est posé à plat sur le sol (marquages, taches, ombres).
     *     Vaut mieux que polygonOffset : l'avance grandit avec la distance comme l'imprécision du tampon.
     *   options.sommet : brume calculée aux sommets (petits objets nombreux : arbres, bâtiments) ; moins cher.
     *   options.additif : lumière ajoutée (halos, feux) : la brume l'éteint sans la remplacer (automatique si AdditiveBlending).
     *   options.sansOmbre : ignore les ombres du relief et des nuages.
     *   options.pied : variable du nuanceur de sommets, en mètres : l'ombre du relief se lit d'autant plus bas (un arbre à l'ombre dès que son pied y est).
     */
    var numHab = 0;
    m.habiller = function (mat, opt) {
      if (!mat || (mat.userData && mat.userData.habille)) return mat;
      opt = opt || {};
      var avant = mat.onBeforeCompile, additif = opt.additif || mat.blending === THREE.AdditiveBlending;
      var eclaire = !opt.sansOmbre && (mat.isMeshStandardMaterial || mat.isMeshLambertMaterial || mat.isMeshPhongMaterial || mat.isMeshToonMaterial);
      var cle = (E ? 'europe|' : 'monde|') + (opt.colle || 0) + '|' + (opt.sommet ? 1 : 0) + (additif ? 1 : 0) + (eclaire ? 1 : 0) + (opt.pied ? '|' + opt.pied : '') + '|' + (avant && avant.toString().length > 40 ? 'p' + (numHab++) : '');
      var cleAvant = mat.customProgramCacheKey;
      mat.onBeforeCompile = function (sh, r) {
        if (avant) avant.call(mat, sh, r);
        U_CIEL.concat(U_OMBRE).forEach(function (n) { sh.uniforms[n] = U[n]; });
        var v = 'varying vec3 vBrumeRel;\n' + (opt.sommet ? 'varying vec3 vBrumeT;\nvarying vec3 vBrumeC;\n' + GLSL_UNIFORMES + '\n' + GLSL_BRUME + '\n' : '') + (eclaire ? 'varying float vOmbreMonde;\n' + m.glsl.ombreUniformes + '\n' + m.glsl.ombre + '\n' : '');
        var c = '\n  vBrumeRel = ( vec4( mvPosition.xyz, 0.0 ) * viewMatrix ).xyz;\n';
        if (opt.sommet) c += '  vBrumeT = mTraverse( vBrumeRel, cameraPosition.y ); vBrumeC = mCielDe( normalize( vBrumeRel ) ) * ( 1.0 - vBrumeT );\n';
        if (eclaire) c += '  { vec3 pm = vBrumeRel + cameraPosition;' + (opt.pied ? ' pm.y -= ' + opt.pied + ';' : '') + ' vOmbreMonde = mOmbreRelief( pm ) * mOmbreNuages( pm ); }\n';
        if (opt.colle) c += '  { vec4 pc = projectionMatrix * vec4( mvPosition.xyz * ' + (1 - opt.colle).toFixed(5) + ', 1.0 ); gl_Position.z = pc.z / pc.w * gl_Position.w; }\n';
        sh.vertexShader = v + sh.vertexShader.replace('#include <fog_vertex>', '#include <fog_vertex>' + c);
        var f = 'varying vec3 vBrumeRel;\n' + (opt.sommet ? 'varying vec3 vBrumeT;\nvarying vec3 vBrumeC;\n' : GLSL_UNIFORMES + '\n' + GLSL_BRUME + '\n') + (eclaire ? 'varying float vOmbreMonde;\n' : '');
        var fin = opt.sommet ? (additif ? 'gl_FragColor.rgb *= vBrumeT;' : 'gl_FragColor.rgb = gl_FragColor.rgb * vBrumeT + vBrumeC;') :
          (additif ? 'gl_FragColor.rgb *= mTraverse( vBrumeRel, cameraPosition.y );' : 'gl_FragColor.rgb = mBrume( gl_FragColor.rgb, vBrumeRel, cameraPosition.y );');
        var fs = sh.fragmentShader.replace('#include <tonemapping_fragment>', fin + '\n#include <tonemapping_fragment>');
        if (eclaire) fs = fs.replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', 'getDirectionalLightInfo( directionalLight, directLight );\n    directLight.color *= vOmbreMonde;'));
        /* le ciel diffus vient de la lumière hémisphérique ; l'environnement ne sert qu'aux reflets (sinon il compterait deux fois) */
        if (mat.isMeshStandardMaterial) fs = fs.replace('#include <lights_fragment_maps>', THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', ''));
        sh.fragmentShader = f + fs;
      };
      mat.customProgramCacheKey = function () { return cle + (cleAvant && cleAvant !== THREE.Material.prototype.customProgramCacheKey ? cleAvant.call(mat) : ''); };
      mat.fog = false; mat.userData.habille = true; mat.needsUpdate = true;
      return mat;
    };

    /* ---------------------------------------------------------------- lumières */
    var soleil = m.lumiereSoleil = new THREE.DirectionalLight(0xffffff, 1), hemi = m.lumiereCiel = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
    scene.add(soleil, soleil.target, hemi);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    if (Q.ombre) {
      renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
      soleil.castShadow = true; soleil.shadow.mapSize.set(Q.ombre, Q.ombre); soleil.shadow.radius = 1.6;
      soleil.shadow.bias = -0.0004; soleil.shadow.normalBias = 0.05; soleil.shadow.camera.near = 1; soleil.shadow.camera.far = 3000;
    }

    /* ---------------------------------------------------------------- terrain proche */
    var N = 16, NIV = 4, grilleG = (function () {
      var p = new Float32Array((N + 1) * (N + 1) * 3), ix = new Uint16Array(N * N * 6), i, j, k = 0;
      for (j = 0; j <= N; j++) for (i = 0; i <= N; i++) { p[k++] = i; p[k++] = j; p[k++] = 0; }
      for (j = 0, k = 0; j < N; j++) for (i = 0; i < N; i++) {
        var a = j * (N + 1) + i, b = a + N + 1;
        ix[k++] = a; ix[k++] = b; ix[k++] = b + 1; ix[k++] = a; ix[k++] = b + 1; ix[k++] = a + 1;
      }
      return { pos: new THREE.BufferAttribute(p, 3), idx: new THREE.BufferAttribute(ix, 1) };
    })();
    var tuiles = [], existe = {}, groupe = new THREE.Group(); groupe.name = 'monde'; scene.add(groupe);
    var groupeZ = groupe;                              // le sol de la zone ; en Europe, dans son propre groupe : elle peut dormir
    if (E) { groupeZ = new THREE.Group(); groupeZ.name = 'zone'; groupe.add(groupeZ); }
    function baisse(d) { d = Math.max(d - 40000, 0); return d * d * U.mCourbe.value.y; }
    M.tuiles.forEach(function (t) { existe[t] = 1; });
    var AEROS = Object.keys(M.aero || {}).map(function (k) {
      var a = M.aero[k];
      return { nom: k, x0: a.x0, z0: a.z0, cote: a.cote, cx: a.x0 + a.cote / 2, cz: a.z0 + a.cote / 2, u: { value: photoVide }, r: { value: new V4(a.x0, a.z0, 1 / a.cote, 0) }, tex: null, attente: false, rate: 0, k: 0 };
    });
    function materiauSol(def, plus) {
      var d = {}, k; for (k in def) d[k] = def[k];
      if (nomQ === 'eco') d.ECO = 1;
      if (E) d.EUROPE = 1;
      if (deux && (!E || def.PHOTO)) { d.DEUX = 1; if (!E) d.DEUXL = 1; }
      var u = uniformesDe(U_SOL, UZ);
      for (k in plus) u[k] = plus[k];
      if (!def.LOIN) for (k in lumU) u[k] = lumU[k];
      return garder(new THREE.ShaderMaterial({ uniforms: u, defines: d, vertexShader: def.LOIN ? LOIN_V : SOL_V, fragmentShader: SOL_F, lights: !def.LOIN }));
    }
    var matMer = materiauSol({}, {}), matMerF = E ? materiauSol({ FONDU: 1 }, {}) : null, chuteLoin = E ? baisse(330000) : 0;
    (function () {
      for (var r = 0; r < M.rangees; r++) for (var c = 0; c < M.colonnes; c++) {
        var t = { c: c, r: r, x0: Z.x0 + c * M.tuile, z0: Z.z0 + r * M.tuile, photo: !!existe[c + '_' + r], n: 0, avant: -1, d: 1e9 };
        t.cases = new Float32Array(3 * 340); t.vieux = new Float32Array(3 * 340);
        var g = garder(new THREE.InstancedBufferGeometry());
        g.setAttribute('position', grilleG.pos); g.setIndex(grilleG.idx);
        t.attr = new THREE.InstancedBufferAttribute(t.cases, 3); t.attr.setUsage(THREE.DynamicDrawUsage);
        g.setAttribute('aCase', t.attr); g.instanceCount = 0;
        if (t.photo) {
          var def = { PHOTO: 1 }, plus = { uPhotoA: { value: photoVide }, uPhotoB: { value: photoVide }, uPhotoK: { value: 0 }, uTuile: { value: new V3(t.x0, t.z0, M.margeTuile) } };
          if (deux) { plus.uTeinteA = teinteDe(plus.uPhotoA); plus.uTeinteB = teinteDe(plus.uPhotoB); }
          AEROS.forEach(function (a) {
            if (a.x0 < t.x0 + M.tuile && a.x0 + a.cote > t.x0 && a.z0 < t.z0 + M.tuile && a.z0 + a.cote > t.z0) { def.AERO = 1; plus.uAero = a.u; plus.uAeroR = a.r; if (deux) plus.uTeinteR = teinteDe(a.u); }
          });
          t.mat = materiauSol(def, plus); t.u = plus;
          if (E) { def.FONDU = 1; t.matF = materiauSol(def, plus); }
          t.niveau = 0; t.base = null; t.fine = null; t.vise = 0; t.attente = false; t.rate = 0;
        } else { t.mat = matMer; t.matF = matMerF; }
        t.mesh = new THREE.Mesh(g, t.mat); t.mesh.frustumCulled = false; t.mesh.receiveShadow = !!Q.ombre; t.mesh.matrixAutoUpdate = false; t.mesh.visible = false;
        groupeZ.add(t.mesh); tuiles.push(t);
      }
    })();
    /* hauteurs extrêmes de chaque carreau, pour chaque niveau */
    var bornes = [], nbx = (G.nx - 1) / N, nbz = (G.nz - 1) / N;
    function travailBornes() {
      var l = nbx, h = nbz, n;
      for (n = 0; n < NIV; n++) { bornes.push({ l: l, h: h, mi: new Float32Array(l * h), ma: new Float32Array(l * h) }); l = Math.ceil(l / 2); h = Math.ceil(h / 2); }
      return [{ n: nbz, f: function (j) {
        for (var i = 0; i < nbx; i++) {
          var a = 1e9, b = -1e9;
          for (var y = 0; y <= N; y++) for (var x = 0, k = (j * N + y) * G.nx + i * N; x <= N; x++, k++) { var v = G.H[k]; if (v < a) a = v; if (v > b) b = v; }
          bornes[0].mi[j * nbx + i] = a; bornes[0].ma[j * nbx + i] = b;
        }
      } }, { n: 1, f: function () {
        for (var n = 1; n < NIV; n++) {
          var P = bornes[n - 1], B = bornes[n];
          B.mi.fill(1e9); B.ma.fill(-1e9);
          for (var j = 0; j < P.h; j++) for (var i = 0; i < P.l; i++) {
            var q = (j >> 1) * B.l + (i >> 1), p = j * P.l + i;
            if (P.mi[p] < B.mi[q]) B.mi[q] = P.mi[p]; if (P.ma[p] > B.ma[q]) B.ma[q] = P.ma[p];
          }
        }
      } }];
    }
    /* parcours des carreaux : niveau selon la distance, tri par tuile, élagage par le champ de vision */
    var plans = new Float32Array(20), mvp = new THREE.Matrix4(), cam = { x: 0, y: 0, z: 0 }, courant = null, nbCases = 0, chute = 0;      // chute : ce que la courbure de la Terre ôte au coin le plus lointain de la zone
    function lirePlans(camera) {
      mvp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      var e = mvp.elements, k, i, s;
      for (k = 0; k < 4; k++) {                        // gauche, droite, bas, haut (le lointain est toujours assez loin)
        i = k >> 1; s = k & 1 ? -1 : 1;
        for (var c = 0; c < 4; c++) plans[k * 4 + c] = e[c * 4 + 3] + s * e[c * 4 + i];
      }
    }
    function visible(x0, y0, z0, x1, y1, z1) {
      for (var k = 0; k < 16; k += 4) {
        var a = plans[k], b = plans[k + 1], c = plans[k + 2];
        if (a * (a > 0 ? x1 : x0) + b * (b > 0 ? y1 : y0) + c * (c > 0 ? z1 : z0) + plans[k + 3] < 0) return false;
      }
      return true;
    }
    function carreau(n, i, j) {
      var B = bornes[n], q = j * B.l + i, t = N * G.pas * (1 << n), x0 = Z.x0 + i * t - O.x, z0 = Z.z0 + j * t - O.z, x1 = x0 + t, z1 = z0 + t, mi = B.mi[q], ma = B.ma[q];
      if (!visible(x0, mi - 1 - chute, z0, x1, ma + 1, z1)) return;
      if (n > 0) {
        var dx = Math.max(x0 - cam.x, cam.x - x1, 0), dy = Math.max(mi - cam.y, cam.y - ma, 0), dz = Math.max(z0 - cam.z, cam.z - z1, 0), p = Q.portee * (1 << (n - 1));
        if (dx * dx + dy * dy + dz * dz < p * p) {
          carreau(n - 1, i * 2, j * 2); carreau(n - 1, i * 2 + 1, j * 2); carreau(n - 1, i * 2, j * 2 + 1); carreau(n - 1, i * 2 + 1, j * 2 + 1);
          return;
        }
      }
      var o = courant.n * 3, m = 1 << n; courant.n++;
      courant.cases[o] = i * N * m; courant.cases[o + 1] = j * N * m; courant.cases[o + 2] = m;
    }
    function rangerTuiles(a, b) { return a.d - b.d; }
    var ordre = tuiles.slice(), casesLoin = [];
    function choisirCarreaux(camera) {
      var i, k, t, parTuile = M.tuile / (N * G.pas * (1 << (NIV - 1)));
      lirePlans(camera); cam.x = camera.matrixWorld.elements[12]; cam.y = camera.matrixWorld.elements[13]; cam.z = camera.matrixWorld.elements[14];
      nbCases = 0;
      if (E) { groupeZ.visible = zone.etat > 1; if (!groupeZ.visible) return; chute = baisse(Math.max(Math.abs(Z.x0 - O.x - cam.x), Math.abs(Z.x0 + Z.l - O.x - cam.x)) + Math.max(Math.abs(Z.z0 - O.z - cam.z), Math.abs(Z.z0 + Z.h - O.z - cam.z))); }
      for (i = 0; i < tuiles.length; i++) {
        t = tuiles[i];
        var dx = Math.max(t.x0 - O.x - cam.x, cam.x - t.x0 + O.x - M.tuile, 0), dz = Math.max(t.z0 - O.z - cam.z, cam.z - t.z0 + O.z - M.tuile, 0);
        t.d = Math.sqrt(dx * dx + dz * dz); t.n = 0; courant = t;
        for (var b = 0; b < parTuile; b++) for (var a = 0; a < parTuile; a++) carreau(NIV - 1, t.c * parTuile + a, t.r * parTuile + b);
        t.mesh.visible = t.n > 0; nbCases += t.n;
        if (!t.n) continue;
        var change = t.n !== t.avant;
        for (k = 0; k < t.n * 3 && !change; k++) if (t.cases[k] !== t.vieux[k]) change = true;
        if (change) { t.vieux.set(t.cases); t.avant = t.n; t.attr.needsUpdate = true; t.mesh.geometry.instanceCount = t.n; }
      }
      for (i = 0; i < casesLoin.length; i++) { var bl = casesLoin[i].b; casesLoin[i].mesh.visible = visible(bl[0] - O.x, bl[1] - chuteLoin, bl[2] - O.z, bl[3] - O.x, bl[4], bl[5] - O.z); }
      ordre.sort(rangerTuiles);                        // du plus proche au plus loin : le relief proche cache le reste
      for (i = 0; i < ordre.length; i++) ordre[i].mesh.renderOrder = 10 + i;
    }

    /* ---------------------------------------------------------------- photos : niveaux de netteté et mémoire */
    /* 512² partout (gardé en réserve), 1024² autour de l'avion, 2048² tout près quand il est bas. Une image se fond dans
       la suivante en une seconde ; l'ancienne est rendue. Les grandes sont envoyées par bandes, pour ne pas saccader. */
    function fermer(img) { if (img && img.close) { try { img.close(); } catch (e) { /* rien */ } } }
    function reduire(img, t) {
      if (img.width <= t) return Promise.resolve(img);
      function toile() { var c = document.createElement('canvas'); c.width = t; c.height = Math.round(img.height * t / img.width); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); fermer(img); return c; }
      if (typeof createImageBitmap !== 'function') return Promise.resolve(toile());
      return createImageBitmap(img, { resizeWidth: t, resizeHeight: Math.round(img.height * t / img.width), resizeQuality: 'medium', premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).then(function (b) { fermer(img); return b; }, toile);
    }
    function reglerPhoto(t) {
      t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.premultiplyAlpha = false; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.anisotropy = aniso;
      t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    }
    var envois = [], posBande = new V2(), octetsPhotos = 0;
    function poids(t, entiere) { return Math.round(t * t * (deux && !entiere ? 2.01 : 5.34)); }
    var octetsFixes = NL * NL * 8 + OL * OH * 2 + 513 * 513 * 4 + G.nx * G.nz * 9.4 + donnees.rivage.meta.l * donnees.rivage.meta.h + Q.grain * Q.grain * 5.4 + 256 * 256 * 10.7 + poids(Q.loin) + Q.ombre * Q.ombre * 8;
    function octets() { return octetsFixes + octetsPhotos + (deux ? deux.octets() : 0) + (relief ? relief.octets() : 0); }
    /* ce que les autres occupent sur la carte graphique, à déclarer par eux : m.charge('avion' | 'decor' | 'poste', octets) ; m.stats() compte tout */
    var charges = {}, auPoste = 0;
    m.charge = function (nom, o) { charges[nom] = +o || 0; };
    function octetsAutres() { var k, o = 0; for (k in charges) o += charges[k]; return o; }
    /* à redonner à chaque image vue du siège (cockpit.js) : une seule tuile de sol 2048², 8 Mo l’une ; la planche de bord cache presque toujours la seconde */
    m.vuDuPoste = function () { auPoste = 40; };
    /* image → texture prête à l'emploi (Promise) ; entiere : d'un seul tenant */
    function versTexture(img, entiere) {
      var l = img.width, h = img.height, t;
      if (deux && !entiere) {
        t = deux.creer(l); octetsPhotos += poids(l);
        return couper(img).then(function (bs) { return new Promise(function (ok) { enfiler(t, bs, true, ok); }); });
      }
      if (l <= 1024 || typeof createImageBitmap !== 'function' || !THREE.FramebufferTexture) {
        t = reglerPhoto(new THREE.Texture(img)); t.generateMipmaps = true; t.needsUpdate = true;
        renderer.initTexture(t); fermer(img); t.userData = { l: l }; octetsPhotos += poids(l, true);
        return Promise.resolve(t);
      }
      t = reglerPhoto(new THREE.FramebufferTexture(l, h)); t.generateMipmaps = false; t.needsUpdate = true; t.userData = { l: l }; octetsPhotos += poids(l, true);
      return new Promise(function (ok) {
        enBandes(img).then(function (bs) { fermer(img); enfiler(t, bs, false, ok); }, function () { var u = reglerPhoto(new THREE.Texture(img)); u.generateMipmaps = true; u.needsUpdate = true; u.userData = t.userData; ok(u); });
      });
    }
    /*
     * m.enDeux, pour qui a sa propre image à ranger ainsi (le poste) : { lire (nuanceur : photo(clarté, teinte)), image(img, anisotropie) → Promise de la texture, une bande puis un
     * souffle }. Absent quand le monde garde ses photos d’un bloc (la voiture).
     */
    if (deux) m.enDeux = { lire: litDeux(true), image: function (img, a) {
      var t = deux.creer(img.width, a);
      return couper(img).then(function (bs) { return new Promise(function (ok, non) {
        var i = 0;
        (function suite() {
          try { if (mort) throw new Error('monde fermé'); deux.bande(t, bs[i], i * 256); } catch (x) { bs.forEach(fermer); t.dispose(); non(x); return; }
          fermer(bs[i]); if (++i < bs.length) setTimeout(suite, 12); else ok(t);
        })();
      }); });
    } };
    function couper(img) { return img.width > 512 ? enBandes(img).then(function (bs) { fermer(img); return bs; }, function () { return enToiles(img); }) : Promise.resolve([img]); }
    function enBandes(img) {
      var bandes = [], y; for (y = 0; y < img.height; y += 256) bandes.push(y);
      return Promise.all(bandes.map(function (y) { return createImageBitmap(img, 0, y, img.width, Math.min(256, img.height - y), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); }));
    }
    function enToiles(img) {                           // un navigateur qui ne sait pas couper une image
      var l = [], y, c;
      for (y = 0; y < img.height; y += 256) { c = document.createElement('canvas'); c.width = img.width; c.height = Math.min(256, img.height - y); c.getContext('2d').drawImage(img, 0, -y); l.push(c); }
      fermer(img); return l;
    }
    function enfiler(t, bs, enDeux, ok) {
      if (mort) { bs.forEach(fermer); t.dispose(); return; }
      bs.forEach(function (b, i) { envois.push({ t: t, b: b, y: i * 256, deux: enDeux, fin: i === bs.length - 1 ? ok : null }); });
      if (!m.pret) (function vider() { if (envois.length) { envoyerBande(); setTimeout(vider, 0); } })();
    }
    /* morceau d'un tableau → texture déjà en place, à partir de la ligne y */
    function copierLignes(d, l, h, y, t) {
      var src = copierLignes.src || (copierLignes.src = new THREE.DataTexture(null, 1, 1));
      src.image = { data: d, width: l, height: h }; posBande.set(0, y); renderer.copyTextureToTexture(posBande, src, t); src.image = { data: null, width: 1, height: 1 };
    }
    function envoyerBande(seconde) {                   // une bande de 256 lignes par image affichée ; deux petites en valent une grande
      var e = envois.shift(), s = envois[0]; if (!e) { if (deux) deux.repos(); return; }
      if (mort) { fermer(e.b); return; }
      if (e.deux) {
        deux.bande(e.t, e.b, e.y); fermer(e.b); if (e.fin) e.fin(e.t);
        if (!seconde && s && s.deux && e.t.userData.l + s.t.userData.l <= 2048) envoyerBande(true);
        return;
      }
      if (e.d) { e.t.generateMipmaps = !!e.fin && e.t.mips; copierLignes(e.d, e.l, e.d.length / e.l / e.c, e.y, e.t); if (e.fin) e.fin(e.t); return; }
      var src = envoyerBande.src || (envoyerBande.src = new THREE.Texture()); src.image = e.b;
      posBande.set(0, e.y);
      if (e.fin) e.t.generateMipmaps = true;
      renderer.copyTextureToTexture(posBande, src, e.t); src.image = null; fermer(e.b);
      if (e.fin) e.fin(e.t);
    }
    function rendre(t) { if (t && t !== photoVide) { octetsPhotos -= poids(t.userData ? t.userData.l : 0); t.dispose(); } }
    var imgLoin = null;
    function secours(t) {                              // tuile manquante : le morceau de la photo lointaine
      var c = document.createElement('canvas'); c.width = c.height = 128;
      if (imgLoin) { var e = imgLoin.width / M.loin.cote, mg = 32; c.getContext('2d').drawImage(imgLoin, (t.x0 - mg - M.loin.x0) * e, (t.z0 - mg - M.loin.z0) * e, (M.tuile + 2 * mg) * e, (M.tuile + 2 * mg) * e, 0, 0, 128, 128); }
      else { var g = c.getContext('2d'); g.fillStyle = 'rgb(82,88,66)'; g.fillRect(0, 0, 128, 128); }
      return c;
    }
    function chargerTuile(t, taille) {                 // charge une taille, puis lance le fondu
      var chemin = 'sol/' + (taille > 1024 ? 'hd/' : '') + t.c + '_' + t.r + '.webp', gen = zone.gen;
      t.attente = true;
      return Promise.resolve().then(function () { return donnees.image(chemin); }).then(function (i) { return reduire(i, taille); }).then(versTexture).then(function (x) {
        if (gen === zone.gen) t.attente = false;
        if (mort) { x.dispose(); return; }
        if (gen !== zone.gen) { rendre(x); return; }
        if (taille <= 512) { t.base = x; if (!t.niveau) { t.u.uPhotoA.value = x; t.niveau = 512; } return; }
        if (t.vise !== taille) { rendre(x); return; }
        t.u.uPhotoB.value = x; t.fine2 = x; t.sens = 1; t.versNiveau = taille; t.u.uPhotoK.value = 0.001;
      }, function (e) {
        if (mort || gen !== zone.gen) return;
        t.attente = false; t.rate = maintenant() + 20000;
        if (taille <= 512) {
          var x = secours(t); t.niveau = 512;
          if (deux) { t.base = deux.creer(x.width); octetsPhotos += poids(x.width); deux.bande(t.base, x, 0); } else { t.base = reglerPhoto(new THREE.CanvasTexture(x)); t.base.generateMipmaps = true; }
          t.u.uPhotoA.value = t.base;
        }
        if (root.console) root.console.warn('monde : image absente', chemin, e && e.message);
      });
    }
    var vus = [], fois = 0;
    function classer(a, b) { return a.note - b.note; }
    function gererPhotos(dt, sujet) {
      var i, t, k;
      envoyerBande();
      if (E && zone.etat < 2) return;                  // elle dort, ou ses photos arrivent
      for (i = 0; i < tuiles.length; i++) {            // fondus en cours
        t = tuiles[i];
        if (!t.photo || !t.sens) continue;
        k = t.u.uPhotoK.value + dt * 1.2;
        if (k < 1) { t.u.uPhotoK.value = k; continue; }
        if (t.fine) rendre(t.fine);                    // la nouvelle prend la place de l'ancienne
        t.fine = t.fine2 === t.base ? null : t.fine2; t.fine2 = null; t.sens = 0; t.niveau = t.versNiveau;
        t.u.uPhotoA.value = t.fine || t.base; t.u.uPhotoB.value = photoVide; t.u.uPhotoK.value = 0;
      }
      for (i = 0; i < AEROS.length; i++) {             // images d'aéroport
        var a = AEROS[i], dx = a.cx - O.x - cam.x, dz = a.cz - O.z - cam.z, d = Math.sqrt(dx * dx + dz * dz + cam.y * cam.y);
        a.pres = d < 11000;
        if (!a.tex && !a.attente && a.pres && maintenant() > a.rate && octets() + poids(nomQ === 'eco' ? 1024 : 2048) < Q.mo * 1048576) chargerAero(a);
        if (a.tex) {
          a.k = borne(a.k + (d < 12500 ? dt * 1.2 : -dt * 1.2), 0, 1); a.r.value.w = a.k;
          if (a.k === 0 && d > 13500) { rendre(a.tex); a.tex = null; a.u.value = photoVide; }
        }
      }
      if (auPoste) auPoste--;
      if ((fois++) % 8) return;                        // choix des tailles : quelques fois par seconde
      var sx = sujet ? sujet.x : cam.x, sy = sujet ? sujet.y : cam.y, sz = sujet ? sujet.z : cam.z, sol = sols.hauteur(sx, sz);
      vus.length = 0;
      for (i = 0; i < tuiles.length; i++) {
        t = tuiles[i]; if (!t.photo) continue;
        var ex = Math.max(t.x0 - O.x - sx, sx - t.x0 + O.x - M.tuile, 0), ez = Math.max(t.z0 - O.z - sz, sz - t.z0 + O.z - M.tuile, 0), h = Math.max(0, sy - sol);
        t.note = Math.sqrt(ex * ex + ez * ez + h * h) - (t.niveau > 512 ? 500 : 0) + (t.mesh.visible ? 0 : 600);      // un peu d'inertie : pas d'aller-retour
        vus.push(t);
      }
      vus.sort(classer);
      /* une image d'aéroport chargée pèse autant qu'une tuile 2048² : elle en prend la place */
      var hdMax = Q.hd, nh = 0, np = 0, libres = 2, prevu = 0;
      if (hdMax > 1) for (i = 0; i < AEROS.length; i++) if (AEROS[i].tex || AEROS[i].pres) { hdMax--; break; }
      if (auPoste) hdMax = Math.min(hdMax, 1);
      for (i = 0; i < vus.length; i++) if (vus[i].attente) { libres--; prevu += poids(vus[i].vise); }
      for (i = 0; i < vus.length; i++) {
        t = vus[i];
        var v = t.note < Q.dhd && nh < hdMax ? 2048 : t.note < Q.dpres && np < Q.pres ? 1024 : 512;
        if (v === 2048) nh++; else if (v === 1024) np++;
        t.vise = v;
        if (v === t.niveau || t.sens || t.attente || !t.base) continue;
        if (v === 512) { t.u.uPhotoB.value = t.base; t.fine2 = t.base; t.sens = 1; t.versNiveau = 512; t.u.uPhotoK.value = 0.001; }
        else if (libres > 0 && maintenant() > t.rate && octets() + prevu + poids(v) < Q.mo * 1048576) { libres--; prevu += poids(v); chargerTuile(t, v); }
      }
    }
    function chargerAero(a) {
      var gen = zone.gen;
      a.attente = true;
      return Promise.resolve().then(function () { return donnees.image('aero/' + a.nom + '.webp'); }).then(function (i) { return nomQ === 'eco' ? reduire(i, 1024) : i; }).then(versTexture).then(function (x) {
        if (mort) { x.dispose(); return; }
        if (gen !== zone.gen) { rendre(x); return; }
        a.attente = false; a.tex = x; a.u.value = x;
      }, function () { if (gen === zone.gen) a.attente = false; a.rate = maintenant() + 30000; });
    }

    /* ---------------------------------------------------------------- ciel et étoiles */
    var geoCiel = garder(new THREE.SphereGeometry(1, 24, 12));
    var ciel = new THREE.Mesh(geoCiel, garder(new THREE.ShaderMaterial({
      uniforms: uniformesDe(['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA', 'mGrain', 'uSoleil', 'uLune', 'uDisque', 'uHaloS', 'uCimeS', 'uCielE', 'uNuit', 'uHauts', 'uHautsD'], {}),
      vertexShader: CIEL_V, fragmentShader: E ? CIEL_F.replace('60000.0, 100.0 )', '60000.0, max( cameraPosition.y, 100.0 ) )') : CIEL_F, side: THREE.BackSide, depthWrite: false })));
    ciel.frustumCulled = false; ciel.matrixAutoUpdate = false; ciel.renderOrder = 90; groupe.add(ciel);
    var etoiles = (function () {
      var al = hasard(1789), n = nomQ === 'eco' ? 700 : 1500, na = ASTRES.length / 4, p = new Float32Array((n + na) * 3), c = new Float32Array((n + na) * 4), i;
      for (i = 0; i < n + na; i++) {
        var ad, de, mag, te;
        if (i < na) { ad = ASTRES[i * 4] * 15 * RAD; de = ASTRES[i * 4 + 1] * RAD; mag = ASTRES[i * 4 + 2]; te = ASTRES[i * 4 + 3]; }
        else {
          ad = al() * 6.2832; de = Math.asin(al() * 2 - 1); mag = 2.6 + 3.2 * Math.pow(al(), 0.45); te = 0.35 + 0.6 * al();
          if (i % 3 === 0) { var g = al() * 6.2832, e = (al() + al() + al() - 1.5) * 0.22; ad = g; de = Math.atan(Math.sin(g - 4.9) * 1.95) + e; mag += 0.6; }      // Voie lactée
        }
        p[i * 3] = Math.cos(de) * Math.cos(ad); p[i * 3 + 1] = Math.sin(de); p[i * 3 + 2] = Math.cos(de) * Math.sin(ad);
        c[i * 4] = Math.pow(2.512, 1.2 - mag) * 0.42 + 0.03; c[i * 4 + 1] = te; c[i * 4 + 3] = al();
      }
      var ge = garder(new THREE.BufferGeometry());
      ge.setAttribute('position', new THREE.BufferAttribute(p, 3)); ge.setAttribute('aEtoile', new THREE.BufferAttribute(c, 4));
      var o = new THREE.Points(ge, garder(new THREE.ShaderMaterial({ uniforms: uniformesDe(['uTailleP', 'uTourne', 'uTemps', 'uNuit'], {}), vertexShader: ETOILES_V, fragmentShader: ETOILES_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending })));
      o.frustumCulled = false; o.matrixAutoUpdate = false; o.renderOrder = -50; o.visible = false; groupe.add(o);
      return o;
    })();

    /* ---------------------------------------------------------------- ombres du relief : balayage dans le sens du soleil */
    /* Pour chaque point, l'altitude sous laquelle la montagne d'à côté cache le soleil ; une passe suffit. */
    /* bord(i, j), facultatif : l'altitude d'ombre à un point du bord, quand une grille plus large la connaît */
    function balayage(H, l, h, saut, lg, pas, S, rendu, bord) {
      var L = U.uLumDir.value, hz = Math.sqrt(L.x * L.x + L.z * L.z) || 1e-6, dx = L.x / hz, dz = L.z / hz, tg = Math.max(L.y, 0.004) / hz, enX = Math.abs(dx) >= Math.abs(dz);
      var pr = enX ? dz / Math.abs(dx) : dx / Math.abs(dz), chute = pas * Math.sqrt(1 + pr * pr) * tg, sens = (enX ? dx : dz) > 0 ? 1 : -1, nl = enX ? l : h, nt = enX ? h : l;
      function alt(a, b) { var v = H[(enX ? b * saut * lg + a * saut : a * saut * lg + b * saut)]; return v > 0 ? v : 0; }
      return { n: nl, f: function (q) {
        var a = sens > 0 ? nl - 1 - q : q, av = a + sens;
        for (var b = 0; b < nt; b++) {
          var o = enX ? b * l + a : a * l + b, v = -500;
          if (av >= 0 && av < nl) {
            var g = b + pr, k = Math.floor(g), f = g - k, k0 = borne(k, 0, nt - 1), k1 = borne(k + 1, 0, nt - 1), o0 = enX ? k0 * l + av : av * l + k0, o1 = enX ? k1 * l + av : av * l + k1;
            v = Math.max(S[o0], alt(av, k0)) * (1 - f) + Math.max(S[o1], alt(av, k1)) * f - chute;
            if (bord && (g < 0 || g > nt - 1)) v = bord(enX ? a : b, enX ? b : a);
          } else if (bord) v = bord(enX ? a : b, enX ? b : a);
          S[o] = v; rendu(o, v, a, b, enX);
        }
      } };
    }
    function travauxOmbre() {                          // refait seulement quand l'astre a bougé : ses 3 Mo de brouillon ne restent pas en mémoire
      if (S) return [];                                // en Europe, c'est l'affaire de « relief »
      var SP = new Float32Array(OL * OH), SL = new Float32Array(513 * 513);
      return [
        balayage(G.H, OL, OH, 2, G.nx, 64, SP, function (o, v) { ombreDemi[o] = demi(v); }),
        balayage(ph.loin.H, 513, 513, 1, 513, 400, SL, function (o, v) { loinN[o * 4 + 2] = 255 * lisse(-15, 90, v - ph.loin.H[o]); }),
        { n: 1, f: function () { texOmbre.needsUpdate = true; texLoinN.needsUpdate = true; } }
      ];
    }

    /* ---------------------------------------------------------------- heure, météo, lumière */
    var sol3 = { x: 0, y: 1, z: 0 }, lune3 = { x: 0, y: 0, z: 0 }, heure = 12, ici = { lat: LAT, midi: 12.5, gamma: 0 };      // ici : latitude, heure de midi, nord vrai (radians à l'est du quadrillage)
    var met = { nuages: 0.2, base: 1300, visibilite: 40000, pluie: 0, houle: 0.2, vent: { de: 230, force: 3, rafales: 0 } };
    m.meteoActuelle = met;
    var brumeVue = met.visibilite;                     // la visibilité du ciel affiché ; en Europe, une averse la fait changer peu à peu
    /* calcul en cours : la table du ciel, puis les lumières, les ombres du relief, l'environnement */
    var file = [], calcule = { sel: 9, y0: -1e9, lx: 9, lz: 9, env: -1e9, envSel: 9, envY: 0, envVoile: 0 }, sale = true, saleEnv = true;
    /* du nord vrai au quadrillage du plan */
    function tourner(s) { var c = Math.cos(ici.gamma), g = Math.sin(ici.gamma), x = s.x; s.x = x * c + s.z * g; s.z = s.z * c - x * g; }
    function direction() {
      astre(heure, ici.midi, 0, sol3, ici.lat); astre(heure, ici.midi + 12 - (heure < 12 ? 24 : 0), 7 * RAD, lune3, ici.lat);
      if (ici.gamma) { tourner(sol3); tourner(lune3); }
      m.soleil.x = sol3.x; m.soleil.y = sol3.y; m.soleil.z = sol3.z;
      m.nuit = U.uNuit.value = 1 - lisse(-0.15, 0.01, sol3.y);
      U.uSoleil.value.set(sol3.x, sol3.y, sol3.z); U.uLune.value.set(lune3.x, lune3.y, lune3.z).normalize();
      var h = Math.sqrt(sol3.x * sol3.x + sol3.z * sol3.z) || 1; U.mAzSoleil.value.set(sol3.x / h, sol3.z / h);
      if (sol3.y > -0.055) U.uLumDir.value.copy(U.uSoleil.value); else U.uLumDir.value.copy(U.uLune.value);
      if (U.uLumDir.value.y < 0.012) { U.uLumDir.value.y = 0.012; U.uLumDir.value.normalize(); }
      m.astre = U.uLumDir.value;
      /* voûte étoilée : tourne autour de l'axe du pôle ; temps sidéral à l'équinoxe de printemps */
      var ts = (heure + (24 - ici.midi)) * 15 * RAD, ct = Math.cos(ts), st = Math.sin(ts), cl = Math.cos(ici.lat), sl = Math.sin(ici.lat);
      /* X' = vers le point sud de l'équateur, Y' = vers l'est, Z' = pôle ; monde : est = +x, sud = +z */
      U.uTourne.value.set(-st, 0, ct, ct * cl, sl, st * cl, ct * sl, -cl, st * sl);
      if (ici.gamma) { var cg = Math.cos(ici.gamma), sg = Math.sin(ici.gamma); U.uTourne.value.set(ct * sl * sg - st * cg, -cl * sg, ct * cg + st * sl * sg, ct * cl, sl, st * cl, ct * sl * cg + st * sg, -cl * cg, st * sl * cg - ct * sg); }
      etoiles.visible = m.nuit > 0.15 && !(met.nuages > 0.85);      /* ciel bouché : pas d’étoiles */
    }
    /* met.sol (Europe) : altitude du terrain où la visibilité a été mesurée ; un kilomètre de brouillard à Courchevel, c'est un kilomètre à 2 008 m */
    function solBrume() { return Math.max(met.sol || 0, 0); }
    function altitude() { return Math.max(cam.y - solBrume(), 4); }
    /* les nuanceurs comptent depuis la mer : on y remonte l'extinction, sans épaissir ce qui est plus bas que le terrain */
    function poserBrume() { var r = atm.res, b = solBrume(); U.mBrumeA.value.set(b ? r.bA * Math.exp(Math.min(Math.max(cam.y, 0), b) / r.hA) : r.bA, 1 / r.hA, 1 / HR); }
    function preparerCiel() {
      atm.preparer({ y0: altitude(), sel: sol3.y, visibilite: brumeVue, nuages: met.nuages, base: met.base - solBrume(), nuit: m.nuit, lune: borne(lune3.y * 1.6, 0, 1) });
      calcule.sel = sol3.y; calcule.y0 = altitude();
    }
    function lum3(c) { return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; }
    function poserLumieres() {
      var r = atm.res, i, v = 1 - r.voile, c = U.uLumCoul.value;
      for (i = 0; i < lutDemi.length; i += 4) { lutDemi[i] = demi(atm.lut[i]); lutDemi[i + 1] = demi(atm.lut[i + 1]); lutDemi[i + 2] = demi(atm.lut[i + 2]); lutDemi[i + 3] = 15360; }
      texLut.needsUpdate = true;
      poserBrume();
      if (sol3.y > -0.055) c.set(r.soleil[0], r.soleil[1], r.soleil[2]).multiplyScalar(lisse(-0.055, 0.0, sol3.y));
      else c.set(0.20, 0.25, 0.34).multiplyScalar(m.nuit * borne(lune3.y * 2, 0, 1) * (1 - 0.9 * r.voile) * (1 - 0.8 * r.brouillard));
      poserCiel(); U.uSolE.value.set(r.sol[0], r.sol[1], r.sol[2]);
      soleil.color.setRGB(c.x, c.y, c.z); soleil.intensity = 1;
      var so = r.soleil, vis = v * v;
      U.uDisque.value.set(so[0] * 34 * vis, so[1] * 34 * vis, so[2] * 34 * vis, (1 - r.brouillard) * vis);
      U.uHaloS.value.set(so[0] * 0.25 * vis, so[1] * 0.23 * vis, so[2] * 0.20 * vis);
      U.uCimeS.value.set(r.soleilHaut[0], r.soleilHaut[1], r.soleilHaut[2]);
      U.uModele.value = mel(0.80, 0.52, lisse(0.1, 0.6, sol3.y));
      var E = lum3([c.x, c.y, c.z]) * Math.max(U.uLumDir.value.y, 0) + lum3(r.ciel);
      m.exposition = borne(1.36 * Math.pow(2.6 / Math.max(E, 1e-3), 0.24), 1.05, 2.0);
    }
    function memeLumiere() { var L = U.uLumDir.value; return Math.abs(L.x - calcule.lx) + Math.abs(L.z - calcule.lz) + Math.abs(L.y - (calcule.ly || 0)) < 0.004; }
    /* tout de suite (changement d'heure ou de météo) */
    function toutRefaire(ombres) {
      file.length = 0; sale = false; brumeVue = met.visibilite; preparerCiel();
      for (var j = 0; j < atm.lignes; j++) atm.ligne(j);
      atm.finir(); poserLumieres(); saleEnv = true;
      if (ombres !== false && !memeLumiere()) lancerOmbres();
    }
    /* les astres ont bougé, avec l'heure ou avec le lieu : d'un coup s'ils ont sauté, en tâche de fond sinon */
    function astresBouges() {
      direction();
      if (Math.abs(sol3.y - calcule.sel) > 0.03 || !texLut.version) toutRefaire(); else if (Math.abs(sol3.y - calcule.sel) > 0.0025 || !memeLumiere()) sale = true;
    }
    function lancerOmbres() { var L = U.uLumDir.value; calcule.lx = L.x; calcule.ly = L.y; calcule.lz = L.z; travauxOmbre().forEach(function (t) { file.push({ n: t.n, f: t.f, i: 0 }); }); }
    m.heure = function (h) {
      if (h === undefined) return heure;
      heure = ((+h % 24) + 24) % 24; m.heureActuelle = heure;
      astresBouges();
      if (m.decor && m.decor.heure) m.decor.heure(heure);
      return heure;
    };
    function versVent(vx, vz) { var v = U.uVent.value; v[0] = vx; v[1] = -vz; v[2] = vz; v[3] = vx; }
    /* Europe : le vent tourne en route, les trains de vagues tournent avec lui, deux degrés par seconde au plus */
    function tournerVagues(dt) {
      var v = U.uVent.value, w = ph.meteoVent, a = Math.atan2(v[0] * w.dz - v[2] * w.dx, v[0] * w.dx + v[2] * w.dz), b, c, d;
      if (Math.abs(a) < 1e-6) return;
      b = borne(a, -0.035 * dt, 0.035 * dt); c = Math.cos(b); d = Math.sin(b); versVent(v[0] * c - v[2] * d, v[0] * d + v[2] * c);
    }
    m.meteo = function (p) {
      if (!p) return met;
      var k, a = E && m.pret ? { nuages: met.nuages, base: met.base, sol: met.sol || 0 } : null; for (k in p) if (k !== 'vent' && p[k] !== undefined) met[k] = +p[k];
      if (p.vent) { for (k in p.vent) if (p.vent[k] !== undefined) met.vent[k] = +p.vent[k]; }
      met.nuages = borne(met.nuages, 0, 1); met.visibilite = borne(met.visibilite, 500, 90000); met.pluie = borne(met.pluie, 0, 1); met.houle = borne(met.houle, 0, 1);
      ph.reglerVent(met.vent);
      ph.meteoVent.thermique = 0.45 * (1 - met.nuages) * lisse(0.25, 0.7, sol3.y);
      var F = met.vent.force;
      /* repère du vent : première coordonnée dans le sens où vont les vagues */
      if (!a) versVent(ph.meteoVent.dx, ph.meteoVent.dz);
      var W = F > 5 ? Math.min(0.09, 2.95e-6 * Math.pow(F, 3.52)) : 0;                        // couverture de moutons (Monahan)
      U.uMer.value.set(0.004 + 0.0042 * F, met.houle, mel(2.0, 0.95, lisse(6, 20, F)), W);
      U.uPluie.value = met.pluie;
      var n = met.nuages;
      U.mNuages.value.w = 0.62 * lisse(0.04, 0.2, n) * (1 - lisse(0.62, 0.95, n)); U.mNuagesB.value.set(mel(0.70, 0.36, n), met.base, 0.13);
      U.uHauts.value.set(borne(0.18 + 0.75 * n, 0, 0.8) * (n > 0.01 ? 1 : 0), lisse(0.25, 0.6, n) * 0.8, (1 - lisse(0.7, 0.95, n)) * lisse(3000, 14000, met.visibilite), 0);
      /* en Europe le temps change peu à peu pendant le vol : le ciel suit en tâche de fond */
      if (a && Math.abs(met.nuages - a.nuages) < 0.1 && Math.abs(met.base - a.base) < 200 && Math.abs(Math.log(met.visibilite / brumeVue)) < 0.5 && Math.abs((met.sol || 0) - a.sol) < 100) sale = true;
      else toutRefaire(false);
      if (m.decor && m.decor.meteo) m.decor.meteo(met);
      return met;
    };

    /* environnement des reflets (carrosseries, verrières) : une petite image du ciel, filtrée par le moteur */
    var pmrem = null, cibleEnv = null, EL = Q.env, EH = EL / 2, envD = new Uint16Array(EL * EH * 4), envT = texDonnees(envD, EL, EH, THREE.RGBAFormat, THREE.HalfFloatType, true);
    envT.mapping = THREE.EquirectangularReflectionMapping; envT.wrapS = THREE.RepeatWrapping;
    var c3 = [0, 0, 0];
    /*
     * Au-dessus de l'horizon : le ciel et ses nuages (les mêmes que leurs ombres au sol). Au-dessous : ce que le regard touche vraiment
     * — mer, terre, ville, bitume — à la distance où il le touche, à travers la brume. D'où, sur la tôle, une ligne de côte à sa place.
     */
    var SE = { y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null }, ENV = { mer: [0.012, 0.040, 0.062], terre: [0.17, 0.145, 0.10], herbe: [0.085, 0.095, 0.045], foret: [0.040, 0.055, 0.028], ville: [0.20, 0.175, 0.15], piste: [0.13, 0.13, 0.13] };
    ENV.voie = ENV.piste;
    /* en Europe, la photo elle-même (RVB 565) : neige, déserts, champs mûrs se reflètent tels qu'ils sont */
    var teinteE = [0, 0, 0];
    function teinteEnv(c) { teinteE[0] = Math.pow((c >> 11) / 31, 2.2); teinteE[1] = Math.pow((c >> 5 & 63) / 63, 2.2); teinteE[2] = Math.pow((c & 31) / 31, 2.2); return teinteE; }
    var grainEnv = null, trE = [0, 0, 0], VILLE_E = [1, 0.72, 0.42];
    function nuageEnv(x, z) {
      var nu = U.mNuages.value, g = grainEnv, n = g.width, a = x * nu.z + nu.x, b = z * nu.z + nu.y; a = Math.floor((a - Math.floor(a)) * n); b = Math.floor((b - Math.floor(b)) * n);
      return g.data[(b * n + a) * 4 + 3] / 255;
    }
    function ligneEnv(j) {
      var el = ((j + 0.5) / EH - 0.5) * Math.PI, y = Math.sin(el), ce = Math.cos(el), s = U.mAzSoleil.value, r = atm.res, k, L = U.uLumDir.value, LC = U.uLumCoul.value, H = Math.max(cam.y - Math.max(sols.hauteur(cam.x, cam.z), 0), 2.5), seuil = U.mNuagesB.value.x;
      if (!grainEnv && U.mGrain.value && U.mGrain.value.image && U.mGrain.value.image.data) grainEnv = U.mGrain.value.image;
      var fait = y < 0 ? Math.min(H / Math.max(-y, 1e-3), 90000) : 0, bas = E ? altitude() : cam.y, tr = trE, di = bas / r.hA, moy = y < 0 ? Math.exp(-di) * Math.min((Math.exp(Math.min(di, 60) * Math.min(1, fait * -y / Math.max(bas, 1))) - 1) / Math.max(di * Math.min(1, fait * -y / Math.max(bas, 1)), 1e-3), 60) : 0;
      if (y < 0) for (k = 0; k < 3; k++) tr[k] = Math.exp(-fait * (r.bA * Math.min(moy, 1) + BR[k] * 0.62));
      var dn = met.base - cam.y, voit = grainEnv && y > 0.03 && dn > 60 && met.nuages > 0.03 && met.nuages < 0.8, dnu = voit ? dn / y : 0;
      for (var i = 0; i < EL; i++) {
        var a = ((i + 0.5) / EL - 0.5) * 2 * Math.PI, o = (j * EL + i) * 4, cx = ce * Math.cos(a), cz = ce * Math.sin(a), v = 0, alb = null, lum = 0;
        atm.lire(cx, y, cz, s.x, s.y, c3);
        if (y < 0) {
          var px = cam.x + cx * fait, pz = cam.z + cz * fait; alb = ENV[sols.sol(px, pz, SE).type] || ENV.terre; lum = alb === ENV.ville ? m.nuit * 0.05 : alb === ENV.piste ? m.nuit * 0.03 : 0;
          if (E && alb !== ENV.mer && alb !== ENV.piste && (k = E.couleurSol(px, pz)) >= 0) alb = teinteEnv(k);
          for (k = 0; k < 3; k++) { v = alb[k] * (LC.getComponent(k) * Math.max(L.y, 0) * 0.9 + r.ciel[k]) / Math.PI + (alb === ENV.mer ? r.moyenne[k] * (0.04 + 0.35 * Math.pow(1 + y, 5)) : 0) + lum * VILLE_E[k]; envD[o + k] = demi(Math.min(40, v * tr[k] + c3[k] * (1 - tr[k]))); }
        } else {
          if (voit) v = lisse(seuil, seuil + 0.10, nuageEnv(cam.x + cx * dnu, cam.z + cz * dnu)) * lisse(0.03, 0.16, y) * 0.85;
          for (k = 0; k < 3; k++) envD[o + k] = demi(Math.min(40, v ? mel(c3[k], (LC.getComponent(k) * 0.42 + r.ciel[k] * 0.55) / Math.PI, v) : c3[k]));
        }
        envD[o + 3] = 15360;
      }
    }
    function finirEnv() {
      envT.needsUpdate = true;
      try {
        if (!pmrem) pmrem = new THREE.PMREMGenerator(renderer);
        cibleEnv = pmrem.fromEquirectangular(envT, cibleEnv); scene.environment = cibleEnv.texture;       // toujours la même cible : rien à recréer
      } catch (e) { if (root.console) root.console.warn('monde : environnement', e); }
    }
    function lancerEnv() {
      saleEnv = false; calcule.env = maintenant(); calcule.envY = cam.y; calcule.envX = cam.x; calcule.envZ = cam.z;
      file.push({ n: EH, f: ligneEnv, i: 0 }, { n: 1, f: finirEnv, i: 0 });
    }

    /* ---------------------------------------------------------------- Europe : relief, ombres et lueurs des villes autour de l'avion */
    /*
     * uHaut, uGrille, mZone, mOmbreTex décrivent un carré de 20 km autour de la caméra, au pas de 32 m, coin sur un multiple de 1 024 m absolu,
     * refait par tranches et publié d'un coup ; au cœur de la zone, la grille de la zone, entière. mOmbreLoin : l'ombre du relief à 130 km à la ronde.
     */
    var relief = null;
    if (E) relief = (function () {
      function hauteur(X, Z) { return E.hauteur(X - O.x, Z - O.z); }
      var R = {}, pres = carreFlottant(641, 32, 1024, Float32Array, hauteur), loin = carreFlottant(513, 512, 8192, Float32Array, hauteur), villes = carreFlottant(512, 128, 2048, Uint8Array, function (X, Z) { return 255 * E.densiteVille(X - O.x, Z - O.z); });
      var SP = new Float32Array(321 * 321), SL = new Float32Array(513 * 513).fill(-500), dP = new Uint16Array(321 * 321).fill(demi(-500)), dL = new Uint16Array(513 * 513).fill(demi(-500)), dV = new Uint8Array(512 * 512);
      var tP = texDonnees(dP, 321, 321, THREE.RedFormat, THREE.HalfFloatType, true), tL = texDonnees(dL, 513, 513, THREE.RedFormat, THREE.HalfFloatType, true), tV = texDonnees(dV, 512, 512, THREE.RedFormat, THREE.UnsignedByteType, true);
      var tH = [0, 1].map(function () { return texDonnees(pres.H, 641, 641, THREE.RedFormat, THREE.FloatType, false); }), cote = 0;
      var aFaire = [], chez = false, vu = { x: 0, z: 0 }, au = { x: 0, z: 0 }, la = { x: 0, z: 0 }, lum = new V3(), lumP = new V3(), faitLoin = -1e9, faitPres = -1e9;      // vu, au, la : coins de ce qui est publié (près, loin, villes) ; lum, lumP : lumière des ombres (loin, près)
      tV.minFilter = THREE.LinearMipmapLinearFilter; tV.generateMipmaps = true;
      var dR = new Uint16Array(513 * 513), tR = texDonnees(dR, 513, 513, THREE.RedFormat, THREE.HalfFloatType, true); U.mReliefLoin = { value: tR };
      U.mOmbreLoin.value = tL; U.uVilles.value = tV;

      /* tout ce qui précède, vu depuis l'origine du moment */
      R.placer = function () {
        U.mOrigine.value.set(O.x, O.z);
        if (chez) U.mZone.value.set(Z.x0 - O.x, Z.z0 - O.z, Z.l, Z.h); else U.mZone.value.set(vu.x - O.x, vu.z - O.z, 20480, 20480);
        U.mOmbreLoinR.value.set(au.x - O.x, au.z - O.z, 1 / 512, 513);
        U.uVillesR.value.set(la.x - 64 - O.x, la.z - 64 - O.z, 1 / 65536, 0);
        U.mCreux.value.set(Z.x0 - O.x, Z.z0 - O.z, Z.x0 + Z.l - O.x, Z.z0 + Z.h - O.z);
      };
      function publier(zoneEntiere) {
        chez = zoneEntiere;
        U.uHaut.value = chez ? UZ.uHaut.value : tH[cote]; U.mOmbreTex.value = chez ? texOmbre : tP;
        if (chez) U.uGrille.value.copy(UZ.uGrille.value); else U.uGrille.value.set(640, 640, 32, Q.portee);
        R.placer();
      }
      /* altitude sous laquelle le relief cache le soleil, d'après la grande grille */
      R.ombreEn = function (X, Z) {
        var gx = borne((X - au.x) / 512, 0, 511.999), gz = borne((Z - au.z) / 512, 0, 511.999), a = gx | 0, b = gz | 0, fx = gx - a, fz = gz - b, q = b * 513 + a;
        return (SL[q] * (1 - fx) + SL[q + 1] * fx) * (1 - fz) + (SL[q + 513] * (1 - fx) + SL[q + 514] * fx) * fz;
      };
      function ajoute(n, f) { aFaire.push({ n: n, f: f, i: 0 }); }
      function balayer(t) { ajoute(t.n, t.f); }
      function tourne(l) { var L = U.uLumDir.value; return Math.abs(L.x - l.x) + Math.abs(L.y - l.y) + Math.abs(L.z - l.z) > 0.004; }
      function auCoeur(X, Z1, m) { return zone.etat === 3 && Math.abs(X - Z.x0 - Z.l / 2) < Z.l / 2 - 11264 - m && Math.abs(Z1 - Z.z0 - Z.h / 2) < Z.h / 2 - 11264 - m; }
      /* ce qu'il faut refaire maintenant : la grande grille d'abord, elle donne aux autres l'ombre qui entre par leurs bords */
      function planifier() {
        var X = O.x + cam.x, Z1 = O.z + cam.z, seul = !auCoeur(X, Z1, chez ? 0 : 1024), autre = tourne(lum);
        var t = maintenant(), veutLoin = loin.ecart(X, Z1) > 8700 || loin.abime() && t - faitLoin > 5000, veutPres = seul && (pres.ecart(X, Z1) > 1100 || pres.abime() && t - faitPres > 1000), ombrePres = veutPres || seul && tourne(lumP), neuve = false;
        if (!seul && !chez) publier(true);
        if (veutLoin) {
          faitLoin = t;
          ajoute(1, function () { loin.partir(O.x + cam.x, O.z + cam.z); }); ajoute(513, loin.suite);
        }
        if (veutLoin || autre) {
          ajoute(1, function () { if (!autre && !loin.change) return; lum.copy(U.uLumDir.value); aFaire.splice(1, 0, t1(balayage(loin.H, 513, 513, 1, 513, 512, SL, function (o, v) { dL[o] = demi(v); dR[o] = demi(loin.H[o]); })), t1({ n: 1, f: function () { tR.needsUpdate = true; tL.needsUpdate = true; au.x = loin.x0; au.z = loin.z0; R.placer(); } })); });
        }
        if (autre && zone.etat) R.ombrerZone();
        if (veutPres) { faitPres = t; ajoute(1, function () { pres.partir(O.x + cam.x, O.z + cam.z); }); ajoute(641, pres.suite); }
        if (ombrePres) ajoute(1, function () {
          if (!pres.change && !tourne(lumP)) return;
          neuve = true; lumP.copy(U.uLumDir.value);
          aFaire.splice(1, 0, t1(balayage(pres.H, 321, 321, 2, 641, 64, SP, function (o, v) { dP[o] = demi(v); }, function (i, j) { return R.ombreEn(pres.x0 + i * 64, pres.z0 + j * 64); })));
        });
        if (veutPres) {
          ajoute(11, function (k) { if (!pres.change) return; var j = k * 60, h = Math.min(60, 641 - j); copierLignes(pres.H.subarray(j * 641, (j + h) * 641), 641, h, j, tH[1 - cote]); });
          ajoute(1, function () { if (neuve) tP.needsUpdate = true; if (!pres.change) return; cote = 1 - cote; vu.x = pres.x0; vu.z = pres.z0; publier(false); });
        } else if (ombrePres) ajoute(1, function () { tP.needsUpdate = true; });
        if (m.nuit > 0 && (villes.ecart(X, Z1) > 2300 || villes.abime())) {
          ajoute(1, function () { villes.partir(O.x + cam.x, O.z + cam.z); }); ajoute(512, villes.suite);
          ajoute(1, function () {
            if (!villes.change) return;
            var i, j, q = 0; for (j = 128; j < 384; j++) for (i = 128; i < 384; i++) q += villes.H[j * 512 + i];
            dV.set(villes.H); tV.needsUpdate = true; la.x = villes.x0; la.z = villes.z0; R.placer(); halo = borne(q / 65536 / 32, 0.15, 1.6); poserCiel();      // à 16 km à la ronde ; 32 sur 255 : la moyenne autour de Nice
          });
        }
      }
      function t1(t) { return { n: t.n, f: t.f, i: 0 }; }
      R.ombrerZone = function () {
        ajoute(1, function () {
          aFaire.splice(1, 0, t1(balayage(G.H, OL, OH, 2, G.nx, 64, new Float32Array(OL * OH), function (o, v) { ombreDemi[o] = demi(v); }, function (i, j) { return R.ombreEn(Z.x0 + i * 64, Z.z0 + j * 64); })), t1({ n: 1, f: function () { texOmbre.needsUpdate = true; } }));
        });
      };
      R.maj = function (ms) {
        if (!aFaire.length) planifier();
        avancer(aFaire, ms);
      };
      /* la zone se couche : on ne montre plus rien d'elle, même le temps d'un rideau */
      R.quitter = function () { if (chez) publier(false); };
      /* tout finir (rideau baissé) : Promise */
      R.finir = function () {
        return new Promise(function (ok) {
          var tours = 0;
          (function suite() {
            if (mort) { ok(); return; }
            if (!aFaire.length) { planifier(); if (!aFaire.length || ++tours > 3) { ok(); return; } }
            avancer(aFaire, 14); ceder(suite);
          })();
        });
      };
      /* une tuile plus fine arrive : ce qu'elle couvre est à relire */
      R.abimer = function (t) { if (t && t.C) [pres, loin, villes].forEach(function (c) { c.abimer(t.x0, t.z0, t.x0 + t.C, t.z0 + t.C, t.mer); }); };
      R.octets = function () { return 641 * 641 * 8 + 321 * 321 * 2 + 513 * 513 * 2 + 512 * 512 * 1.33; };
      R.placer();
      return R;
    })();

    /* ---------------------------------------------------------------- Europe : la zone détaillée dort loin de chez nous */
    /*
     * etat : 0 elle dort, 1 ses textures et ses photos arrivent, 2 elle apparaît, 3 elle est entière, 4 le sol voisin s'apprête à la remplacer, 5 elle s'efface.
     * Réveil à 30 km du bord, coucher à 34 km : les deux sols ont là-bas la même finesse. Fondus tramés de 2,5 s, l'un prenant les points que l'autre laisse.
     */
    var zone = { etat: E ? 0 : 3, gen: 0, t: 0, vu: 0 }, EVEIL = 30000, SOMMEIL = 34000, mur = null, eveil = [];      // eveil : ses calculs de fond ; t : secondes (etat 4) ou heure du prochain essai (etat 0) ; vu : dernière question posée au sol voisin
    function ecartZone() {
      var x = O.x + cam.x, z = O.z + cam.z, dx = Math.max(Z.x0 - x, x - Z.x0 - Z.l, 0), dz = Math.max(Z.z0 - z, z - Z.z0 - Z.h, 0);
      return Math.sqrt(dx * dx + dz * dz);
    }
    function tramer(oui) { tuiles.forEach(function (t) { t.mesh.material = oui ? t.matF : t.mat; }); if (mur) mur.visible = !oui; }
    function entiere() { zone.etat = 3; U.mCreuxK.value = 1; m.zonePleine = true; tramer(false); }
    function suivreZone(dt) {
      if (!S) return;                                  // rien ne la remplacerait
      var d = ecartZone(), k = U.mCreuxK;
      if (zone.etat === 0) { if (d < EVEIL && maintenant() > zone.t) reveiller(false).then(function (la) { if (la) { zone.etat = 2; tramer(true); } }); }
      else if (zone.etat === 1) { if (d > SOMMEIL) coucher(); else avancer(eveil, 1); }
      else if (zone.etat === 2) { k.value = Math.min(1, k.value + dt / 2.5); if (k.value === 1) entiere(); }
      else if (zone.etat === 3) { if (d > SOMMEIL) { zone.etat = 4; zone.t = zone.vu = 0; m.zonePleine = false; } }
      else if (zone.etat === 4) {
        zone.t += dt;
        if (d < EVEIL) entiere(); else if (zone.t > zone.vu + 0.5) { zone.vu = zone.t; if (zone.t > 10 || !S.stats().attente) { zone.etat = 5; tramer(true); } }
      }
      else { k.value = Math.max(0, k.value - dt / 2.5); if (k.value === 0) coucher(); }
    }
    /* ses textures, ses photos les plus grossières (les plus proches d'abord), son ombre, ses nuanceurs ; vite : rideau baissé. Promise : vrai si elle est prête, faux si l'on s'est éloigné entre-temps ou si ses photos manquent */
    function reveiller(vite) {
      var gen = ++zone.gen, cartes = carteDuSol(!vite);
      function la() { return !mort && gen === zone.gen; }
      zone.etat = 1;
      if (!vite) cartes.travaux.forEach(function (t) { eveil.push({ n: t.n, f: t.f, i: 0 }); });
      return (vite ? derouler(cartes.travaux, 14) : cartes.pret).then(function () { return la() ? photoLointaine() : null; }).then(function () { return la() ? photosDeBase(vite ? 4 : 2, la) : null; }).then(function () {
        if (!la()) return null;
        if (sansPhotos()) { coucher(); return null; }
        relief.ombrerZone();
        return vite ? null : prechauffer();
      }).then(la);
    }
    /* réseau coupé, photos jamais reçues : l'Europe (8 m par point) vaut mieux que la teinte de secours ; nouvel essai dans une demi-minute */
    function sansPhotos() { return !!S && tuiles.filter(function (t) { return t.photo && t.rate; }).length > 3; }
    function prechauffer() {                           // compile les nuanceurs de la zone hors de l'image où ils servent
      if (!renderer.compileAsync || !oeilDe) return null;
      var sc = new THREE.Scene();
      tuiles.forEach(function (t) { [t.mat, t.matF].forEach(function (mt) { var me = new THREE.Mesh(t.mesh.geometry, mt); me.receiveShadow = t.mesh.receiveShadow; me.matrixAutoUpdate = false; sc.add(me); }); });
      return renderer.compileAsync(sc, oeilDe, scene).then(null, function () { /* elles se compileront à leur première image */ });
    }
    function coucher() {                               // rend à la carte graphique tout ce qui ne sert qu'à elle
      zone.gen++; zone.etat = 0; zone.t = maintenant() + (sansPhotos() ? 30000 : 0); eveil.length = 0; U.mCreuxK.value = 0; m.zonePleine = false;
      relief.quitter();
      function rend(x) { if (!x || x === photoVide) return; if (x.userData && x.userData.l) rendre(x); else x.dispose(); }
      envois = envois.filter(function (e) { return !e.d; });      // bandes de ses cartes, encore en route
      tuiles.forEach(function (t) {
        if (!t.photo) return;
        rend(t.fine); if (t.fine2 !== t.base) rend(t.fine2); rend(t.base);
        t.base = t.fine = t.fine2 = null; t.niveau = t.sens = t.vise = t.rate = 0; t.attente = false; t.u.uPhotoA.value = t.u.uPhotoB.value = photoVide; t.u.uPhotoK.value = 0;
      });
      AEROS.forEach(function (a) { rend(a.tex); a.tex = null; a.attente = false; a.k = a.rate = 0; a.u.value = photoVide; a.r.value.w = 0; });
      [UZ.uHaut, U.uCarte, U.uRivage, U.uLoin].forEach(function (u) { var t = u.value; if (!t || t === texVide) return; t.dispose(); jetables.splice(jetables.indexOf(t), 1); u.value = u === U.uLoin ? texVide : null; });
      U.uLoinR.value.w = 0; imgLoin = null;
    }

    /* ---------------------------------------------------------------- Europe : la mer et les motifs du sol, vus de la caméra */
    /* les vagues se comptent depuis la caméra ; leurs phases avancent avec elle, en double précision : le vent peut tourner sans que la houle file au loin */
    var ancre = { x: 0, z: 0 };
    function ancrer() {
      var X = O.x + cam.x, Z1 = O.z + cam.z, dx = X - ancre.x, dz = Z1 - ancre.z, v = U.uVent.value, wx = v[0] * dx + v[2] * dz, wz = v[1] * dx + v[3] * dz, P = U.uMerP.value, d1 = U.uVagD1.value, d2 = U.uVagD2.value, i, p;
      ancre.x = X; ancre.z = Z1;
      d1.x = (d1.x + (0.921 * wx - 0.390 * wz) / 7.3) % 1; d1.y = (d1.y + (0.390 * wx + 0.921 * wz) / 7.3) % 1; d1.z = (d1.z + (0.857 * wx + 0.515 * wz) / 29.7) % 1; d1.w = (d1.w + (0.857 * wz - 0.515 * wx) / 29.7) % 1;
      d2.x = (d2.x + (0.978 * wx - 0.208 * wz) / 127) % 1; d2.y = (d2.y + (0.208 * wx + 0.978 * wz) / 127) % 1; d2.z = (d2.z + (0.995 * wx + 0.105 * wz) / 641) % 1; d2.w = (d2.w + (0.995 * wz - 0.105 * wx) / 641) % 1;
      P[0].set((X / 5300) % 1, (Z1 / 5300) % 1, (P[0].z + wx * 0.4 / 1270) % 1, (P[0].w + wz / 1270) % 1);
      P[1].set((X / 23) % 1, (Z1 / 23) % 1, (X / 71) % 1, (Z1 / 71) % 1);
      P[2].set((P[2].x + wx * 0.071) % 1, (P[2].y + wz * 0.043) % 1, (P[2].z + wx * 0.31) % 1, (P[2].w + wz * 0.21) % 1);
      P[3].set((P[3].x + (0.788 * wx - 0.616 * wz) / 223) % 1, (P[3].y + (0.616 * wx + 0.788 * wz) / 223) % 1, (P[3].z + (0.788 * wx - 0.616 * wz) / 2903) % 1, (P[3].w + (0.616 * wx + 0.788 * wz) / 2903) % 1);
      P[4].set((P[4].x + (0.857 * wx + 0.515 * wz) / 397) % 1, (P[4].y + (0.857 * wz - 0.515 * wx) / 397) % 1, (P[4].z + wx * 0.35 / 29300) % 1, (P[4].w + wz / 29300) % 1);
      for (i = 0; i < phases.length; i++) { p = phases[i]; p.u.set((p.a * X + p.c * Z1) % 1, (p.b * X + p.d * Z1) % 1); }
    }

    /* ---------------------------------------------------------------- Europe : le ciel d'ici */
    /*
     * Le soleil, la lune et les étoiles suivent l'avion : latitude, longitude (la montre reste à l'heure de Paris : midi à 13 h − longitude/15), nord vrai.
     * m.lieu({lat, lon, gamma}) les fixe sur un lieu, en degrés ; m.lieu(null) les rend à l'avion.
     */
    var lieu = null, situe = { x: 1e9, z: 0 }, nordA = 0, nordVise = 0;
    function situer() {                                // vrai quand on a changé de place
      var X = O.x + cam.x, Z1 = O.z + cam.z, T = GG.sim.europe, g = lieu;
      if (Math.abs(X - situe.x) + Math.abs(Z1 - situe.z) < 500) return false;
      situe.x = X; situe.z = Z1; nordVise = T.nord(X, Z1);
      if (!g) { g = T.versGeo(X, Z1); g.gamma = T.gamma(g.lon); }
      ici.lat = g.lat * RAD; ici.midi = 13 - g.lon / 15; ici.gamma = (g.gamma || 0) * RAD;
      return true;
    }
    m.lieu = function (l) { if (!E) return; lieu = l || null; situe.x = 1e9; situer(); astresBouges(); };
    /* degrés à ajouter à un cap du quadrillage pour l'afficher : 0 chez nous, puis glisse sans saut vers la valeur du lieu */
    m.nord = function () { return nordA; };
    var croise = false;
    /* temps accéléré, croisière passée d'un coup : le paysage garde ce qu'il a, rien de neuf n'est demandé */
    m.croisiere = function (oui) { croise = !!oui; if (S && S.croisiere) S.croisiere(croise); };
    /* l'origine glisse de (dx, dz) : tout le reste recule d'autant, dans la même image, et rien ne bouge à l'écran */
    m.deplacer = function (dx, dz) {
      if (!E || mort) return;
      E.deplacer(dx, dz);                              // l'origine et les pistes
      cam.x -= dx; cam.z -= dz; sj.x -= dx; sj.z -= dz; phare.x -= dx; phare.z -= dz; calcule.envX -= dx; calcule.envZ -= dz;
      [soleil, soleil.target].forEach(function (l) { l.position.x -= dx; l.position.z -= dz; l.updateMatrixWorld(); });
      var nu = U.mNuages.value; nu.x = (nu.x + dx * nu.z) % 10; nu.y = (nu.y + dz * nu.z) % 10;
      relief.placer();
      if (S) S.deplacer(dx, dz);
      if (m.decor && m.decor.deplacer) m.decor.deplacer(dx, dz);
    };

    /* ---------------------------------------------------------------- à chaque image */
    var oeilDe = null;                                 // la dernière caméra vue
    var temps = 0, vit = [0.36, 0.42, 0.55, 0.72], tailleR = new V2(), sj = { x: 0, y: 0, z: 0 }, rayonOmbre = 0, droite = new V3(), haut3 = new V3(), tmp3 = new V3();
    function defiler(v, x, y, dt, vx, vy) { v[x] = (v[x] + dt * vx) % 1; v[y] = (v[y] + dt * vy) % 1; }
    function ombrePortee(s) {
      if (!Q.ombre) {                                  // sans carte d'ombre, la lampe suit quand même le soleil (sinon elle éclaire toujours d'aplomb)
        soleil.target.position.set(s.x, s.y, s.z); soleil.position.copy(soleil.target.position).addScaledVector(U.uLumDir.value, 260); soleil.target.updateMatrixWorld(); soleil.updateMatrixWorld();
        return;
      }
      var L = U.uLumDir.value, sol = sols.hauteur(s.x, s.z), h = Math.max(0, s.y - sol), fort = U.uLumCoul.value.y > 0.02;
      var r = Math.max(h < 40 ? 68 : h < 150 ? 50 : 36, gabarit); if (h < 40 && gabarit > 30) r = 78;
      /* vue de l'aile ou du siège d'un petit avion : l'œil est à quelques mètres de la tôle, où un point de 13 cm dessinait des marches. L'avion y tient toujours entier ; les ombres du décor voisin (avions garés, engins) n'y sont plus. */
      var ex = cam.x - s.x, ey = cam.y - s.y, ez = cam.z - s.z, de = Math.sqrt(ex * ex + ey * ey + ez * ez) / Math.max(gabarit, 5);
      serre = de < (serre ? 1.75 : 1.5); if (serre) r = Math.max(12, gabarit * 1.05); soleil.shadow.radius = serre ? 2.2 : 1.6;
      if (r !== rayonOmbre) { rayonOmbre = r; m.grainOmbre = 2 * r / Q.ombre; var c = soleil.shadow.camera; c.left = c.bottom = -r; c.right = c.top = r; c.far = 3000; c.updateProjectionMatrix(); }
      /* le centre avance par pas d'un texel, comptés en absolu, dans le plan de la carte : les ombres ne grésillent pas, même quand l'origine glisse */
      haut3.set(0, 1, 0); droite.crossVectors(haut3, L).normalize(); haut3.crossVectors(L, droite);
      var px = 2 * r / Q.ombre, X = s.x + O.x, Z1 = s.z + O.z, a = X * droite.x + s.y * droite.y + Z1 * droite.z, b = X * haut3.x + s.y * haut3.y + Z1 * haut3.z;
      a = Math.round(a / px) * px - a; b = Math.round(b / px) * px - b;
      tmp3.set(s.x + droite.x * a + haut3.x * b, s.y + droite.y * a + haut3.y * b, s.z + droite.z * a + haut3.z * b);
      soleil.target.position.copy(tmp3); soleil.position.copy(tmp3).addScaledVector(L, 260); soleil.target.updateMatrixWorld(); soleil.updateMatrixWorld();
      renderer.shadowMap.autoUpdate = fort;
    }
    /* demi-taille (m) de l'avion suivi : la carte d'ombres le contient toujours ; m.grainOmbre : mètres par point de cette carte */
    var gabarit = 0, serre = false; m.grainOmbre = 0.1;
    m.gabarit = function (d) { gabarit = +d || 0; };
    /* éclair : le ciel entier éclaire le paysage, 0..1 ; à redonner à chaque image tant qu'il dure (js/sim/decor.js s'en charge) */
    var lueur = 0, lueurMise = 0, halo = 1;            // halo : lampadaires alentour (1 : la Côte d'Azur)
    m.lueur = function (k) { lueur = borne(+k || 0, 0, 1); };
    function poserLueur() { if (lueur || lueurMise) { lueurMise = lueur; poserCiel(); } }
    /* éclairement du ciel : l'atmosphère, plus les lampadaires des environs renvoyés par un plafond de nuages, plus l'éclair du moment */
    function poserCiel() {
      var r = atm.res, k = lueur * 1.5, v = halo * m.nuit * lisse(0.3, 0.9, met.nuages) * (1 - 0.4 * r.brouillard), a = r.ciel[0] + 0.62 * k + 0.052 * v, b = r.ciel[1] + 0.72 * k + 0.040 * v, c = r.ciel[2] + k + 0.030 * v;
      U.uCielE.value.set(a, b, c); hemi.color.setRGB(a, b, c); hemi.groundColor.setRGB(r.sol[0] + 0.2 * k + 0.020 * v, r.sol[1] + 0.2 * k + 0.014 * v, r.sol[2] + 0.2 * k + 0.009 * v); hemi.intensity = 1;
    }
    var precision_ = { proche: 1, loin: 330000 };
    /*
     * Plans de coupe conseillés. Avec 24 bits de profondeur, l'écart discernable à la distance d vaut
     * d² / (proche × 16,7 millions) : proche = 1 donne 6 cm à 1 km, 1,5 m à 5 km. D'où : proche le plus grand possible
     * (0,6 m près du sol, 4 m en altitude, vue extérieure), et le cockpit dessiné dans une passe à part
     * (renderer.clearDepth(), proche 0,03) ; marquages et taches au sol avec m.habiller(mat, { colle: 0.002 }).
     * En Europe on voit à 420 km du haut d'une croisière : loin du sol, le plan proche s'écarte encore.
     */
    m.precision = function (hauteurSol, interieur) {
      precision_.proche = interieur ? 0.25 : hauteurSol < 60 ? 0.6 : hauteurSol < 400 ? 1.5 : 4; precision_.loin = 330000;
      if (E) { precision_.loin = 420000; if (hauteurSol > 1000) precision_.proche = interieur ? 0.6 : 12; }
      return precision_;
    };
    m.phare = function (x, y, z, dx, dy, dz, force) {  // phare d'atterrissage sur le sol ; force 0 : éteint
      phare.x = x; phare.y = y; phare.z = z; phare.f = force || 0; if (force) U.uPhareDir.value.set(dx, dy, dz).normalize();
    };
    var phare = { x: 0, y: 0, z: 0, f: 0 };
    /* œil : s'adapte en une seconde, et se ferme un peu face au soleil */
    var oeil = 0;
    function adapter(dt, camera) {
      var e = camera.matrixWorld.elements, S = U.uSoleil.value, f = -(e[8] * S.x + e[9] * S.y + e[10] * S.z), eb = lisse(0.55, 1, f) * lisse(-0.05, 0.08, sol3.y) * (1 - atm.res.voile);
      var vise = m.exposition * (1 - 0.40 * eb);
      oeil = oeil && Math.abs(dt) < 0.2 ? oeil + (vise - oeil) * Math.min(1, dt * 2.2) : vise;
      renderer.toneMappingExposure = oeil * (1 + 0.35 * lueur);
    }
    m.tranche = 3;                                     // millisecondes par image pour les calculs de fond
    m.maj = function (dt, camera, sujet) {
      if (mort) return;
      oeilDe = camera;
      dt = borne(dt || 0, 0, 0.25); temps += dt; U.uTemps.value = temps % 3600;
      camera.updateMatrixWorld();
      choisirCarreaux(camera);
      var s = sujet || cam; sj.x = s.x; sj.y = s.y; sj.z = s.z;
      renderer.getDrawingBufferSize(tailleR);
      U.uPixel.value = 2 / (camera.projectionMatrix.elements[5] * Math.max(1, tailleR.y)); U.uTailleP.value = Math.max(1, tailleR.y / 480);
      /* vagues : chaque train avance à sa vitesse de propagation */
      var d1 = U.uVagD1.value, d2 = U.uVagD2.value, k = 0.6 + 0.05 * met.vent.force;
      d1.x = (d1.x - dt * 0.17 * k) % 1; d1.y = (d1.y + dt * 0.05 * k) % 1; d1.z = (d1.z - dt * 0.105 * k) % 1; d1.w = (d1.w - dt * 0.028 * k) % 1;
      d2.x = (d2.x - dt * 0.052 * k) % 1; d2.y = (d2.y + dt * 0.012 * k) % 1; d2.z = (d2.z - dt * 0.021 * k) % 1; d2.w = (d2.w + dt * 0.004 * k) % 1;
      var nu = U.mNuages.value, vf = ph.meteoVent.force * 1.4 + 1.5, tour = E ? 10 : 1;      // 10 : les deux motifs des nuages (1 et 3,7 fois) se referment ensemble
      nu.x = (nu.x - ph.meteoVent.dx * vf * dt * nu.z) % tour; nu.y = (nu.y - ph.meteoVent.dz * vf * dt * nu.z) % tour;
      if (E) {
        ancrer(); tournerVagues(dt); E.suivre(sj.x, sj.z);
        if (!croise) suivreZone(dt);
        if (situer()) astresBouges();
        nordA += borne(nordVise - nordA, -0.2 * dt, 0.2 * dt);
      }
      U.uHautsD.value.x -= dt * 0.00065; U.uHautsD.value.y -= dt * 0.0002;
      U.uPhare.value.set(phare.x - cam.x, phare.y - cam.y, phare.z - cam.z, phare.f);
      ombrePortee(sj); poserLueur(); adapter(dt, camera);
      gererPhotos(dt, sj);
      /* le ciel dépend un peu de l'altitude : on refait la table par petits morceaux quand elle change */
      if (!file.length) {
        if (brumeVue !== met.visibilite) { brumeVue = borne(met.visibilite, brumeVue / 1.1, brumeVue * 1.1); sale = true; }
        var y0 = altitude(), base = met.base - solBrume(), seuil = Math.max(25, (atm.res.brouillard > 0 ? 0.05 : 0.10) * calcule.y0);
        if (met.nuages > 0.62 && y0 > base - 150 && y0 < base + 650) seuil = 40;           // on traverse la couche : le ciel s'ouvre vite
        if (sale || Math.abs(y0 - calcule.y0) > seuil) {
          sale = false; preparerCiel(); file.push({ n: atm.lignes, f: atm.ligne, i: 0 }, { n: 1, f: function () { atm.finir(); poserLumieres(); }, i: 0 });
          if (!memeLumiere()) lancerOmbres();
          if (Math.abs(sol3.y - calcule.envSel) > 0.012 || Math.abs(y0 - calcule.envY) > 900 || Math.abs(atm.res.voile - calcule.envVoile) > 0.1) { saleEnv = true; calcule.envSel = sol3.y; calcule.envVoile = atm.res.voile; }
        } else if (saleEnv && maintenant() - calcule.env > 1500) lancerEnv();
        /* la côte, la ville ou la mer défilent sous l'avion : les reflets suivent, au plus une fois toutes les huit secondes */
        else if (maintenant() - calcule.env > 8000 && Math.abs(cam.x - calcule.envX) + Math.abs(cam.z - calcule.envZ) + 3 * Math.abs(cam.y - calcule.envY) > 500 + cam.y * 0.8) lancerEnv();
      }
      if (file.length) { var d = maintenant(); do { var w = file[0]; w.f(w.i++); if (w.i >= w.n) file.shift(); } while (file.length && maintenant() - d < m.tranche); }
      if (E) poserBrume();
      if (S) S.maj(dt, camera, sujet || cam);
      if (E && !croise) relief.maj(file.length ? 0.6 : 1.2);
      if (m.decor && m.decor.maj) m.decor.maj(dt, camera, sujet || cam);
    };
    /* attend que tout soit net autour d'un point (avant le fondu d'ouverture) : Promise */
    m.preparer = function (x, y, z, camera) {
      var s = { x: x, y: y, z: z }, fin = maintenant() + 12000, neuf = true, europe = E ? preparerEurope(s, camera) : null;
      return new Promise(function (ok) {
        (function suite() {
          if (mort) { ok(); return; }
          if (camera) { camera.updateMatrixWorld(); choisirCarreaux(camera); } else { cam.x = x; cam.y = y; cam.z = z; }
          /* on arrive d'une autre altitude : le ciel, la brume et les reflets d'ici, tout de suite */
          if (neuf) { neuf = false; if (Math.abs(altitude() - calcule.y0) > Math.max(25, 0.1 * calcule.y0)) toutRefaire(false); }
          var vide = !envois.length && !file.length; fois = 0; gererPhotos(1, s);
          while (file.length) { var w = file[0]; w.f(w.i++); if (w.i >= w.n) { file.shift(); if (file.length % 2 === 0) break; } }
          if (saleEnv && !file.length) { lancerEnv(); vide = false; }
          var enCours = (!E || zone.etat > 1) && tuiles.some(function (t) { return t.attente || t.sens || (t.photo && t.vise !== t.niveau && t.base && maintenant() > t.rate); }) || AEROS.some(function (a) { return a.attente || (a.tex && a.k < 1 && a.k > 0); });
          if ((vide && !enCours && !envois.length) || maintenant() > fin) ok(europe); else setTimeout(suite, 8);
        })();
      });
    };
    /* Europe : le paysage, la zone si l'on en est tout près (douze secondes au plus), le relief, ses ombres et le ciel d'ici, puis les pistes, les maisons et les arbres (dix secondes au plus) */
    var preparations = 0;
    function preparerEurope(s, camera) {
      var tard = false, complet = false, moi = ++preparations;
      if (camera) { camera.updateMatrixWorld(); lirePlans(camera); s = { x: camera.matrixWorld.elements[12], y: camera.matrixWorld.elements[13], z: camera.matrixWorld.elements[14] }; oeilDe = camera; }
      cam.x = s.x; cam.y = s.y; cam.z = s.z;
      E.suivre(s.x, s.z); if (situer()) astresBouges(); nordA = nordVise; versVent(ph.meteoVent.dx, ph.meteoVent.dz);
      var d = ecartZone(), l = [S ? S.preparer(s.x, s.y, s.z, camera).then(function (tout) { complet = tout; }) : null];
      if (S && (zone.etat === 1 || zone.etat && d > SOMMEIL)) coucher();
      if (S && zone.etat && d < EVEIL) entiere();
      if (S && !zone.etat && d < EVEIL) l.push(reveiller(true).then(function (la) { if (la && !tard) entiere(); else if (la) { zone.etat = 2; tramer(true); } }));
      return Promise.race([Promise.all(l), new Promise(function (ok) { setTimeout(function () { tard = true; ok(); }, 12000); })]).then(relief.finir, relief.finir).then(function () {
        /* les enceintes d'aéroport viennent d'arriver : le sol y repasse, tuiles en main, pour effacer les rues qu'il y avait peintes */
        function repasser() { return complet && !mort && moi === preparations ? S.preparer(cam.x, cam.y, cam.z, camera) : null; }
        return mort || !m.decor || !m.decor.attendre ? null : Promise.race([m.decor.attendre(cam.x, cam.y, cam.z), new Promise(function (ok) { setTimeout(ok, 10000); })]).then(repasser, repasser);
      }).then(null, function () { /* on part avec ce que l'on a */ });
    }

    m.obstacle = function (x, y, z, r) { return m.decor && m.decor.obstacle ? m.decor.obstacle(x, y, z, r) : null; };
    m.stats = function () {
      var i = renderer.info;
      return { appels: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, megaoctets: Math.round((octets() + octetsAutres() + (S ? S.stats().octets : 0)) / 1048576), carreaux: nbCases, calculs: file.length };
    };
    if (E) m.etat = function () { return { zone: zone.etat, sol: S ? S.stats() : null, octetsZone: zone.etat ? octets() - octetsFixes - relief.octets() + octetsZone : 0, octetsRelief: relief.octets() }; };
    m.detruire = function () {
      if (mort) return;
      mort = true;
      if (m.decor && m.decor.detruire) { try { m.decor.detruire(); } catch (e) { /* rien */ } }
      if (S) { try { S.detruire(); } catch (e) { /* rien */ } }
      tuiles.forEach(function (t) { if (!t.photo) return; [t.base, t.fine, t.fine2].forEach(function (x) { if (x && x !== photoVide) x.dispose(); }); });
      AEROS.forEach(function (a) { if (a.tex) a.tex.dispose(); });
      if (deux) deux.detruire();
      envois.forEach(function (e) { fermer(e.b); if (e.t) e.t.dispose(); }); envois.length = 0; file.length = 0;
      scene.remove(groupe, soleil, soleil.target, hemi); scene.environment = null;
      if (soleil.shadow && soleil.shadow.map) soleil.shadow.map.dispose();
      if (cibleEnv) cibleEnv.dispose(); if (pmrem) pmrem.dispose();
      jetables.forEach(function (x) { x.dispose(); }); jetables.length = 0;
      fermer(imgLoin); m.decor = null;
    };

    /* ---------------------------------------------------------------- fabrication, par petits morceaux */
    var gr = grain(Q.grain), va = vagues(256);
    progres(0.02, 'Le relief prend forme…');
    /* pentes (racine signée : plus fine près du plat), végétation, densité bâtie ; puis relief et rivage. bandes : envoyés à la carte graphique peu à peu (réveil de la zone). Rend { travaux, pret: Promise } */
    function carteDuSol(bandes) {
      var d = new Uint8Array(G.nx * G.nz * 4), fini, pret = new Promise(function (ok) { fini = ok; });
      return { pret: pret, travaux: [{ n: G.nz, f: function (j) {
        var H = G.H, nx = G.nx, a = j > 0 ? -nx : 0, b = j < G.nz - 1 ? nx : 0, vz = Math.min(ph.ville.h - 1, j >> 1) * ph.ville.l;
        for (var i = 0, k = j * nx, o = k * 4; i < nx; i++, k++, o += 4) {
          var g = i > 0 ? -1 : 0, e = i < nx - 1 ? 1 : 0;
          var sx = -(Math.max(H[k + e], 0) - Math.max(H[k + g], 0)) / ((e - g) * 32), sz = -(Math.max(H[k + b], 0) - Math.max(H[k + a], 0)) / ((b - a) / nx * 32), l = 1 / Math.sqrt(1 + sx * sx + sz * sz);
          sx *= l; sz *= l;
          d[o] = 127.5 + 127.5 * (sx < 0 ? -Math.sqrt(-sx) : Math.sqrt(sx)); d[o + 1] = 127.5 + 127.5 * (sz < 0 ? -Math.sqrt(-sz) : Math.sqrt(sz));
          var v = ph.vegetation(Z.x0 + i * 32 - 8, Z.z0 + j * 32 - 8), t = v >> 6;
          d[o + 2] = (v & 63) * 4.04 * (t < 2 ? 1 : t === 2 ? 0.75 : 0.6); d[o + 3] = ph.ville.d[vz + Math.min(ph.ville.l - 1, i >> 1)];
        }
      } }, { n: 1, f: function () {
        var D = donnees.rivage, t;
        if (bandes) {
          fini(Promise.all([
            parBandes(U.uCarte, d, G.nx, G.nz, 4, THREE.RGBAFormat, THREE.UnsignedByteType, true), parBandes(UZ.uHaut, G.H, G.nx, G.nz, 1, THREE.RedFormat, THREE.FloatType, false), parBandes(U.uRivage, D.d, D.meta.l, D.meta.h, 1, THREE.RedFormat, THREE.UnsignedByteType, true)]));
          d = null; return;
        }
        t = texDonnees(d, G.nx, G.nz, THREE.RGBAFormat, THREE.UnsignedByteType, true); t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 2; U.uCarte.value = t; renderer.initTexture(t); t.image = { data: null, width: G.nx, height: G.nz }; d = null;      // 8,8 Mo : la carte graphique a sa copie, personne ne les relit
        UZ.uHaut.value = texDonnees(G.H, G.nx, G.nz, THREE.RedFormat, THREE.FloatType, false); if (donnees.pays) UZ.uHaut.value.internalFormat = 'R16F'; /* la voiture ne voit ces hauteurs que de loin : un demi-mètre près au-dessus de 512 m suffit, 4,4 Mo de moins */ renderer.initTexture(UZ.uHaut.value);
        U.uRivage.value = texDonnees(D.d, D.meta.l, D.meta.h, THREE.RedFormat, THREE.UnsignedByteType, true); renderer.initTexture(U.uRivage.value);
        fini();
      } }] };
    }
    /* tableau de l × h points de c valeurs → texture de l'uniforme u, 64 lignes par image */
    function parBandes(u, d, l, h, c, format, type, lineaire) {
      var t = garder(new THREE.FramebufferTexture(l, h)), y;
      t.format = format; t.type = type; t.unpackAlignment = 1; t.flipY = false; t.minFilter = t.magFilter = lineaire ? THREE.LinearFilter : THREE.NearestFilter; t.mips = c === 4; if (t.mips) { t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 2; }
      renderer.initTexture(t); u.value = t;
      return new Promise(function (ok) { for (y = 0; y < h; y += 64) envois.push({ t: t, d: d.subarray(y * l * c, Math.min(h, y + 64) * l * c), l: l, c: c, y: y, fin: y + 64 >= h ? ok : null }); });
    }
    function normalesLoin() {
      var L = ph.loin, n = L.n;
      return { n: n, f: function (j) {
        for (var i = 0; i < n; i++) {
          var a = Math.max(0, i - 1), b = Math.min(n - 1, i + 1), c = Math.max(0, j - 1), d = Math.min(n - 1, j + 1), o = (j * n + i) * 4;
          var sx = -(L.H[j * n + b] - L.H[j * n + a]) / ((b - a) * L.pas) * 1.25, sz = -(L.H[d * n + i] - L.H[c * n + i]) / ((d - c) * L.pas) * 1.25, l = 1 / Math.sqrt(1 + sx * sx + sz * sz);      // relief lissé : pentes un peu forcées
          sx *= l; sz *= l;
          loinN[o] = 127.5 + 127.5 * (sx < 0 ? -Math.sqrt(-sx) : Math.sqrt(sx)); loinN[o + 1] = 127.5 + 127.5 * (sz < 0 ? -Math.sqrt(-sz) : Math.sqrt(sz)); loinN[o + 3] = 255;
        }
      } };
    }
    /* relief lointain : cinq cases sur cinq (41 km), élaguées par leur boîte ; le cadre de mer à part */
    function poserLointain() {
      var mat = materiauSol({ LOIN: 1 }, {}), pos = new THREE.BufferAttribute(new Float32Array(lointain.pos), 3), sect = [], i, k, P = lointain.pos, I = lointain.idx, D = M.loin;
      mat.side = THREE.DoubleSide;
      for (i = 0; i < 26; i++) sect.push([]);
      for (i = 0; i < I.length; i += 3) {
        var cx = ((P[I[i] * 3] + P[I[i + 1] * 3] + P[I[i + 2] * 3]) / 3 - D.x0) / D.cote, cz = ((P[I[i] * 3 + 2] + P[I[i + 1] * 3 + 2] + P[I[i + 2] * 3 + 2]) / 3 - D.z0) / D.cote;
        k = cx < 0 || cz < 0 || cx >= 1 || cz >= 1 ? 25 : Math.floor(cz * 5) * 5 + Math.floor(cx * 5); sect[k].push(I[i], I[i + 1], I[i + 2]);
      }
      m.trianglesLoin = I.length / 3;
      sect.forEach(function (s) {
        if (!s.length) return;
        var g = garder(new THREE.BufferGeometry()), b = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
        g.setAttribute('position', pos); g.setIndex(new THREE.BufferAttribute(new Uint32Array(s), 1));
        for (var i = 0; i < s.length; i++) for (var c = 0; c < 3; c++) { var v = P[s[i] * 3 + c]; if (v < b[c]) b[c] = v; if (v > b[c + 3]) b[c + 3] = v; }
        var me = new THREE.Mesh(g, mat); me.matrixAutoUpdate = false; me.frustumCulled = false; me.renderOrder = 60; groupe.add(me); casesLoin.push({ mesh: me, b: b });
      });
      lointain = null;
    }
    function poserMur() {                              // le sol d'Europe dessine tout le reste ; plat : une normale droite, la zone n'a pas de carte du lointain
      var w = murDeZone(ph), g = garder(new THREE.BufferGeometry()), plat = texDonnees(new Uint8Array([128, 128, 0, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType, true), mat = materiauSol({ LOIN: 1 }, { uLoinN: { value: plat } });
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(w.pos), 3)); g.setIndex(w.idx); mat.side = THREE.DoubleSide;
      mur = new THREE.Mesh(g, mat); mur.matrixAutoUpdate = false; mur.frustumCulled = false; mur.renderOrder = 60; mur.visible = false; groupeZ.add(mur);
    }
    /* photo de tout le pays autour (elle sert de secours aux tuiles), puis les photos de la zone au plus grossier, les plus proches en tête */
    function photoLointaine() {
      var lg = S ? 512 : Q.loin, gen = zone.gen;       // en Europe, elle ne donne que son ton au bord de la zone (et au mur caché dessous) : 400 m par point suffisent
      return Promise.resolve().then(function () { return E && GG.sim.europe.charge.azur ? GG.sim.europe.charge.azur().then(null, function () { return donnees.image('loin.webp'); }) : donnees.image('loin.webp'); }).then(function (i) { return reduire(i, lg); }).then(function (i) {
        var c = document.createElement('canvas'); c.width = c.height = 512; c.getContext('2d').drawImage(i, 0, 0, 512, 512); imgLoin = c;
        return versTexture(i, !!E).then(function (t) {
          if (mort || gen !== zone.gen) { octetsPhotos += poids(t.userData.l) - poids(t.userData.l, !!E); rendre(t); return; }
          jetables.push(t); octetsPhotos -= poids(t.userData.l, !!E); U.uLoin.value = t; U.uLoinR.value.w = E ? 1 : 0;
        });
      }, function () { /* sans image lointaine : teinte unie */ });
    }
    function photosDeBase(ouvriers, la, surUne) {
      var l = tuiles.filter(function (t) { return t.photo; }), fait = 0, total = l.length, dx = E ? O.x + cam.x : debut.x || 0, dz = E ? O.z + cam.z : debut.z || 0, u = [], i;
      l.sort(function (a, b) { return Math.pow(a.x0 + 4096 - dx, 2) + Math.pow(a.z0 + 4096 - dz, 2) - Math.pow(b.x0 + 4096 - dx, 2) - Math.pow(b.z0 + 4096 - dz, 2); });
      /* donnees.pays (facultatif, la voiture) : { x0, z0, x1, z1 }, d'où l'on ne sort jamais ; la photo d'une tuile qui en est à plus de 5 km n'a pas besoin d'être nette */
      function modeste(t) { var p = donnees.pays; return !!p && Math.max(p.x0 - t.x0 - M.tuile, t.x0 - p.x1, p.z0 - t.z0 - M.tuile, t.z0 - p.z1) > 5000; }
      function ouvrier() { var t = l.shift(); if (!t || !la()) return Promise.resolve(); return chargerTuile(t, modeste(t) ? 256 : 512).then(function () { if (surUne) surUne(++fait / total); return ouvrier(); }); }
      for (i = 0; i < ouvriers; i++) u.push(ouvrier());
      return Promise.all(u);
    }
    var debut = o.depart || {}, lointain = null, octetsZone = G.nx * G.nz * 9.4 + donnees.rivage.meta.l * donnees.rivage.meta.h + poids(512, true);
    cam.x = debut.x || 0; cam.y = debut.y || 300; cam.z = debut.z || 0;
    var travaux = ph.travaux.concat([{ n: 1, f: function () {
      function aussi(t) { suite1.push(t); }
      if (E && GG.sim.europeSol && GG.sim.europeSol.creer) {
        try { S = GG.sim.europeSol.creer({ THREE: THREE, renderer: renderer, scene: scene, monde: m, sol: E, charge: GG.sim.europe.charge, qualite: nomQ, uniformes: U, glsl: m.glsl }); } catch (e) { if (root.console) root.console.warn('monde : paysage indisponible', e); }
      }
      if (S) {
        var poser = E.poser; E.poser = function (t) { var r = poser.apply(E, arguments); relief.abimer(t); return r; };
        octetsFixes -= G.nx * G.nz * 9.4 + donnees.rivage.meta.l * donnees.rivage.meta.h + poids(Q.loin);
        S.preparer(cam.x, cam.y, cam.z).then(null, function () { /* on vole avec ce que l'on a */ });
      }
      if (!S || ecartZone() < EVEIL) zone.etat = 1;    // on part de chez nous, ou elle est seule : elle s'éveille
      travailBornes().forEach(aussi); if (zone.etat) carteDuSol().travaux.forEach(aussi);
      if (!S) { suite1.push(normalesLoin()); lointain = relieurLoin(ph); lointain.travaux.forEach(aussi); }
    } }]);
    var suite1 = [];
    return derouler(travaux, 14, function (p) { progres(0.02 + 0.18 * p, 'Le relief prend forme…'); }).then(function () {
      return derouler(suite1, 14, function (p) { progres(0.20 + 0.15 * p, 'Le relief prend forme…'); });
    }).then(function () {
      ph.travaux.length = travaux.length = suite1.length = 0;      // les fermetures de préparation retenaient leurs tableaux pendant tout le vol
      if (S) poserMur(); else poserLointain();
      var liste = [{ n: gr.n, f: gr.ligne }, { n: va.n, f: va.ligne }, { n: 1, f: function () {
        var t = repete(texDonnees(gr.px, gr.n, gr.n, THREE.RGBAFormat, THREE.UnsignedByteType, true)); t.generateMipmaps = true; U.mGrain.value = t; renderer.initTexture(t);
        var ni = va.niveaux(demi); t = repete(texDonnees(ni[0].data, va.n, va.n, THREE.RGBAFormat, THREE.HalfFloatType, true)); t.mipmaps = ni; U.uVagues.value = t; renderer.initTexture(t); va = null;
      } }];
      return derouler(liste, 14, function (p) { progres(0.35 + 0.2 * p, 'La mer se lève…'); });
    }).then(function () {
      /* photos : le lointain d'abord (il sert de secours), puis les tuiles, quatre à la fois */
      return zone.etat ? photoLointaine() : null;
    }).then(function () {
      return zone.etat ? photosDeBase(4, function () { return !mort; }, function (part) { progres(0.55 + 0.33 * part, 'Les photos aériennes arrivent…'); }) : null;
    }).then(function () {
      cam.x = debut.x || 0; cam.y = debut.y || 300; cam.z = debut.z || 0;
      if (E) {
        if (zone.etat) { if (sansPhotos()) coucher(); else entiere(); }
        U.mNuages.value.x = O.x * U.mNuages.value.z % 10; U.mNuages.value.y = O.z * U.mNuages.value.z % 10;      // les nuages aussi sont accrochés à l'absolu
        E.suivre(cam.x, cam.z); situer(); nordA = nordVise;
      }
      m.meteo({}); m.heure(o.heure === undefined ? 11 : o.heure);
      while (file.length) { var w = file[0]; w.f(w.i++); if (w.i >= w.n) file.shift(); }
      lancerEnv();
      while (file.length) { var w2 = file[0]; w2.f(w2.i++); if (w2.i >= w2.n) file.shift(); }
      progres(0.9, 'Derniers réglages…');
      if (!GG.sim.decor || !GG.sim.decor.creer || o.sansDecor) return null;
      return Promise.resolve().then(function () { return GG.sim.decor.creer({ monde: m, donnees: donnees, renderer: renderer, scene: scene, qualite: nomQ, progres: function (p) { progres(0.9 + 0.1 * p, 'On pose les villes et les arbres…'); } }); }).then(function (d) {
        m.decor = d;
        if (d && d.heure) d.heure(heure); if (d && d.meteo) d.meteo(met);
      }, function (e) { if (root.console) root.console.warn('monde : décor indisponible', e); });
    }).then(function () {
      if (mort) throw new Error('monde fermé');
      m.pret = true;
      progres(1, 'Prêt');
      return m;
    });
  }

  GG.sim.monde = {
    creer: creer, physique: physique, avant: AVANT, atmosphere: atmosphere, astre: astre, qualites: QUALITES, _carreFlottant: carreFlottant, _relieurLoin: relieurLoin,
    glsl: { uniformes: GLSL_UNIFORMES, brume: GLSL_BRUME, ombreUniformes: GLSL_OMBRE_U, ombre: GLSL_OMBRE }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.monde;
})(typeof self !== 'undefined' ? self : globalThis);
