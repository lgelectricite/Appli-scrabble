/*
 * GGgames — Ciel d’Azur : les avions et leurs cockpits, fabriqués par programme (Three.js r159).
 *
 *   var v = GG.sim.modeles.creer(id, { THREE, monde, qualite, livree }) → {
 *     groupe      extérieur + cockpit, repère avion (nez −z, aile droite +x, haut +y)
 *     cockpit     habitacle complet : il suffit de le rendre visible (v.vue('pilote') s’occupe de tout)
 *     maj(etat, dt)   pose l’avion d’après l’état du modèle de vol (§4.7), anime les pièces, redessine les instruments
 *     camera      { pilote, poursuite, aile, tour… } en repère avion
 *     vue(nom)               'pilote' montre le poste et cache l’extérieur ; tout autre nom fait l’inverse
 *     rendre(renderer, scene, camera, proche, loin)   vue du poste en deux passes : paysage, puis habitacle (facultatif)
 *     lumieres(bool), phares(bool|null = automatique), livree(n), unites('metrique'|'aviation'), fumeeVoltige(bool), detruire(),
 *     moteurs                nombre de moteurs. Partout ci-dessous, moteur = 0 tout à gauche, puis de gauche à droite (comme GG.sim.vol)
 *     feu(moteur, force)     moteur en feu, force 0..1 (0 : éteint, la fumée grise retombe en 5 s ; sans argument moteur : tous ;
 *                            feu(null) éteint tout). Flammes, fumée noire, lueur sur la tôle. S’appelle une fois, l’état est gardé.
 *     fumeeMoteur(moteur, force)   fumée grise sans flamme (panne, oiseaux) ; sans argument : plus de fumée
 *     etincelles(x, y, z, force)   point du repère avion qui racle ; à rappeler À CHAQUE IMAGE tant que ça frotte
 *     trainees({hautes, saumons})  0..1, force les traînées ; null = automatique (altitude ; air humide et facteur de charge)
 *     givre(k)               0..1 sur les bords d’attaque et le pare-brise ; null = automatique (etat.givre ou etat.systemes.etat.givre.ailes)
 *     deplacer(dx, dz)       l’origine du monde a glissé (docs/EUROPE.md, § 1) : l’avion, sa fumée et ses traînées reculent d’autant
 *     effetsAuto(bool) }     vrai par défaut : tout ce qui suit part tout seul de l’état passé à maj()
 *                            pneus qui fument au toucher, gomme sur la piste (décor.traces), eau levée par les roues et les inverseurs
 *                            s’il pleut, étincelles train rentré, moustaches d’écume (etat.flotte), traînées, ailes qui plient (etat.g),
 *                            pluie et givre sur le pare-brise en vue du poste (decor.pluieVitre), feu et fumée des pannes (etat.systemes)
 *   maj lit aussi : etat.nord (degrés ajoutés au cap montré par les instruments, 0 par défaut), etat.regimes[i] (un régime par moteur, quatre au plus ; sinon etat.regime pour tous), etat.effets.moteurs[i].marche,
 *   etat.feux[i] (0..1, facultatif), etat.systemes = s de GG.sim.systemes ou son miroir du ralenti ({etat, effets} : moteurs en feu, givre), etat.v {x, y, z} (vitesse, m/s), etat.g, etat.roues[i].contact.
 *   Particules : celles de monde.decor. Sans décor chargé, flammes, fumées, étincelles et embruns ne se voient pas.
 *   GG.sim.modeles.vignette(id, livree, l, h, {THREE, renderer}) → Promise<dataURL>
 *   GG.sim.modeles.CATALOGUE[id] = { nom, immat, livrees:[noms] }
 *
 * Caméras (repère avion) : pilote {x, y, z, fov, tangage°} ; poursuite {recul, haut} ; aile {x, y, z, vers:{x, y, z}} ; tour {x, y, z,
 * fov}, point fixe du sol devant l’avion, à côté de sa route, d’où on le suit des yeux.
 * Aux instruments : etat.ils = {actif, loc −1..1 (axe à droite : positif), pente −1..1 (plan au-dessus : positif), distance en m}.
 *
 * Principe : tout l’extérieur opaque tient dans UN maillage et UNE matière. Les pièces mobiles sont des « os »
 * rigides (une matrice par pièce, un seul os par sommet) : ailerons, volets, train, hélices bougent sans appel de
 * dessin en plus. La livrée, les lignes de tôle, les rivets et les vitrages sont peints dans un atlas à la création.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180;
  var sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mel(a, b, t) { return a + (b - a) * t; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v === v ? v : d; }
  function hasard(graine) {
    var a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ============================================================ courbes */

  /* interpolation cubique monotone : pas de bosse entre deux valeurs données */
  function courbe(xs, ys) {
    var n = xs.length, d = [], m = [], i;
    for (i = 0; i < n - 1; i++) d[i] = (ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]);
    m[0] = d[0]; m[n - 1] = d[n - 2];
    for (i = 1; i < n - 1; i++) {
      if (d[i - 1] * d[i] <= 0) { m[i] = 0; continue; }
      var h0 = xs[i] - xs[i - 1], h1 = xs[i + 1] - xs[i], w1 = 2 * h1 + h0, w2 = h1 + 2 * h0;
      m[i] = (w1 + w2) / (w1 / d[i - 1] + w2 / d[i]);
    }
    return function (x) {
      if (x <= xs[0]) return ys[0];
      if (x >= xs[n - 1]) return ys[n - 1];
      var a = 0, b = n - 1, k;
      while (b - a > 1) { k = (a + b) >> 1; if (xs[k] <= x) a = k; else b = k; }
      var h = xs[b] - xs[a], t = (x - xs[a]) / h, t2 = t * t, t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * ys[a] + (t3 - 2 * t2 + t) * h * m[a] + (3 * t2 - 2 * t3) * ys[b] + (t3 - t2) * h * m[b];
    };
  }
  /* ligne douce (Catmull-Rom) passant par des points [a, b] ; n segments par intervalle */
  function doux(pts, n, ferme) {
    var out = [], L = pts.length, i, k, t;
    function P(i) { return ferme ? pts[(i + L) % L] : pts[borne(i, 0, L - 1)]; }
    n = n || 10;
    for (i = 0; i < (ferme ? L : L - 1); i++) {
      var a = P(i - 1), b = P(i), c = P(i + 1), d = P(i + 2);
      for (k = 0; k < n; k++) {
        t = k / n;
        out.push([cr(a[0], b[0], c[0], d[0], t), cr(a[1], b[1], c[1], d[1], t)]);
      }
    }
    if (!ferme) out.push(pts[L - 1]);
    return out;
  }
  function cr(a, b, c, d, t) {
    return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t);
  }

  /* ============================================================ maillage */

  /* deux listes de triangles : [0] ce que le pilote voit de son siège (ailes, capot…), [1] le reste */
  function Maille() {
    this.p = []; this.n = []; this.u = []; this.o = []; this.c = []; this.t = [[], []];
    this.os = 0; this.liste = 1; this.teinte = 1;
  }
  Maille.prototype.som = function (x, y, z, nx, ny, nz, u, v, k) {
    var i = this.p.length / 3, l = sqrt(nx * nx + ny * ny + nz * nz) || 1;
    this.p.push(x, y, z); this.n.push(nx / l, ny / l, nz / l); this.u.push(u, v);
    this.o.push(this.os); this.c.push(k === undefined ? this.teinte : k);
    return i;
  };
  Maille.prototype.tri = function (a, b, c) {
    var p = this.p, ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    var ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    var vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    var x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    if (x * x + y * y + z * z < 1e-16) return;
    this.t[this.liste].push(a, b, c);
  };
  Maille.prototype.nbTri = function () { return (this.t[0].length + this.t[1].length) / 3; };

  /*
   * Grille lissée de R rangs × C colonnes. pt(r, c, s) remplit s = [x, y, z] ; uv(r, c, part, s, P) remplit s = [u, v].
   * La face visible est du côté de (d/dc) × (d/dr). o : { boucle (la dernière colonne rejoint la première), dur (colonnes à
   * arête vive), couture (colonnes où la texture change, normales gardées), inverse, sauf(r, c), pole:[n0, n1], teinte(r, c, P) }
   */
  var _s = [0, 0, 0], _u = [0, 0];
  function grille(M, R, C, pt, uv, o) {
    o = o || {};
    var P = new Float64Array(R * C * 3), r, c, i, dur = o.dur || [], cout = o.couture || [], sg = o.inverse ? -1 : 1;
    for (r = 0; r < R; r++) for (c = 0; c < C; c++) {
      pt(r, c, _s); i = (r * C + c) * 3; P[i] = _s[0]; P[i + 1] = _s[1]; P[i + 2] = _s[2];
    }
    function normale(r, c, c0, c1, out) {
      var a, b, r0 = max(r - 1, 0), r1 = min(r + 1, R - 1), k, essai;
      for (essai = 0; essai < 3; essai++) {
        var i0 = (r * C + c0) * 3, i1 = (r * C + c1) * 3, j0 = (r0 * C + c) * 3, j1 = (r1 * C + c) * 3;
        if (essai) {           /* pointe : on prend la direction des colonnes sur le rang voisin */
          k = (r === 0 ? min(essai, R - 1) : max(R - 1 - essai, 0)); i0 = (k * C + c0) * 3; i1 = (k * C + c1) * 3;
        }
        var ux = P[i1] - P[i0], uy = P[i1 + 1] - P[i0 + 1], uz = P[i1 + 2] - P[i0 + 2];
        var vx = P[j1] - P[j0], vy = P[j1 + 1] - P[j0 + 1], vz = P[j1 + 2] - P[j0 + 2];
        out[0] = sg * (uy * vz - uz * vy); out[1] = sg * (uz * vx - ux * vz); out[2] = sg * (ux * vy - uy * vx);
        a = ux * ux + uy * uy + uz * uz; b = out[0] * out[0] + out[1] * out[1] + out[2] * out[2];
        if (a > 1e-12 && b > 1e-18) return;
        if (r !== 0 && r !== R - 1) break;
      }
      if (o.pole && (r === 0 || r === R - 1)) { k = o.pole[r === 0 ? 0 : 1]; out[0] = k[0]; out[1] = k[1]; out[2] = k[2]; }
      else if (b <= 1e-18) { out[0] = 0; out[1] = 1; out[2] = 0; }
    }
    /* chaque colonne donne un sommet, ou deux si l'arête est vive ou la texture coupée */
    var col = [], part = 0;
    for (c = 0; c < C; c++) {
      var vif = dur.indexOf(c) >= 0, cp = cout.indexOf(c) >= 0, g, d;
      if ((vif || cp) && c > 0 && c < C - 1) {
        g = { c: c, a: c - 1, b: vif ? c : c + 1, part: part };
        if (cp) part++;
        d = { c: c, a: vif ? c : c - 1, b: c + 1, part: part };
        col.push([g, d]);
      } else {
        var a0 = c - 1, b0 = c + 1;
        if (c === 0) a0 = o.boucle ? C - 2 : 0;
        if (c === C - 1) b0 = o.boucle ? 1 : C - 1;
        g = { c: c, a: a0, b: b0, part: part };
        col.push([g, g]);
      }
    }
    var N = [0, 0, 0], ids = [];
    for (r = 0; r < R; r++) for (c = 0; c < C; c++) {
      i = (r * C + c) * 3;
      for (var s = 0; s < 2; s++) {
        var q = col[c][s];
        if (s && q === col[c][0]) { q.ids[r] = q.ids[r]; continue; }
        normale(r, c, q.a, q.b, N);
        _s[0] = P[i]; _s[1] = P[i + 1]; _s[2] = P[i + 2];
        uv(r, c, q.part, _u, _s);
        if (!q.ids) q.ids = [];
        q.ids[r] = M.som(P[i], P[i + 1], P[i + 2], N[0], N[1], N[2], _u[0], _u[1], o.teinte ? o.teinte(r, c, _s) : undefined);
      }
    }
    for (r = 0; r < R - 1; r++) for (c = 0; c < C - 1; c++) {
      if (o.sauf && o.sauf(r, c)) continue;
      var A = col[c][1].ids, B = col[c + 1][0].ids;
      var p00 = A[r], p01 = B[r], p10 = A[r + 1], p11 = B[r + 1];
      if (o.inverse) { M.tri(p00, p10, p01); M.tri(p10, p11, p01); }
      else { M.tri(p00, p01, p10); M.tri(p10, p01, p11); }
    }
    return ids;
  }

  /* éventail plat : pts = [[x, y, z]…] dans le sens direct vu de l'extérieur ; pas = uv constante ou fonction */
  function plaque(M, pts, n, uv, teinte) {
    var i, ids = [], cx = 0, cy = 0, cz = 0;
    for (i = 0; i < pts.length; i++) { cx += pts[i][0]; cy += pts[i][1]; cz += pts[i][2]; }
    cx /= pts.length; cy /= pts.length; cz /= pts.length;
    uv([cx, cy, cz], _u);
    var k = M.som(cx, cy, cz, n[0], n[1], n[2], _u[0], _u[1], teinte);
    for (i = 0; i < pts.length; i++) { uv(pts[i], _u); ids.push(M.som(pts[i][0], pts[i][1], pts[i][2], n[0], n[1], n[2], _u[0], _u[1], teinte)); }
    for (i = 0; i < pts.length; i++) M.tri(k, ids[i], ids[(i + 1) % pts.length]);
  }
  /* quadrilatère a b c d (sens direct vu de l'extérieur), uv donnée par coin */
  function quad(M, a, b, c, d, ua, ub, uc, ud) {
    var x = (b[1] - a[1]) * (d[2] - a[2]) - (b[2] - a[2]) * (d[1] - a[1]);
    var y = (b[2] - a[2]) * (d[0] - a[0]) - (b[0] - a[0]) * (d[2] - a[2]);
    var z = (b[0] - a[0]) * (d[1] - a[1]) - (b[1] - a[1]) * (d[0] - a[0]);
    if (x * x + y * y + z * z < 1e-18) {
      x = (c[1] - b[1]) * (d[2] - b[2]) - (c[2] - b[2]) * (d[1] - b[1]);
      y = (c[2] - b[2]) * (d[0] - b[0]) - (c[0] - b[0]) * (d[2] - b[2]);
      z = (c[0] - b[0]) * (d[1] - b[1]) - (c[1] - b[1]) * (d[0] - b[0]);
    }
    var i = M.som(a[0], a[1], a[2], x, y, z, ua[0], ua[1]), j = M.som(b[0], b[1], b[2], x, y, z, ub[0], ub[1]);
    var k = M.som(c[0], c[1], c[2], x, y, z, uc[0], uc[1]), l = M.som(d[0], d[1], d[2], x, y, z, ud[0], ud[1]);
    M.tri(i, j, k); M.tri(i, k, l);
  }

  function norme(v) { var l = sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function croix(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
  /* base (N, B) perpendiculaire à T, B tournée vers ref autant que possible */
  function base(T, ref) {
    T = norme(T);
    var k = T[0] * ref[0] + T[1] * ref[1] + T[2] * ref[2], B = [ref[0] - T[0] * k, ref[1] - T[1] * k, ref[2] - T[2] * k];
    if (B[0] * B[0] + B[1] * B[1] + B[2] * B[2] < 1e-6) return base(T, abs(T[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0]);
    B = norme(B);
    return { T: T, B: B, N: croix(B, T) };
  }

  /* pièce de révolution : profil [[position sur l'axe, rayon]…], centre, axe, n secteurs ; o : { dur:[rangs], uv, ref, ea, eb (ovale), bouts } */
  function tour(M, profil, centre, axe, n, uv, o) {
    o = o || {};
    var b = base(axe, o.ref || [0, 1, 0]), ea = o.ea || 1, eb = o.eb || 1, morceaux = [], i, d = 0, dur = o.dur || [];
    for (i = 1; i < profil.length; i++) if (i === profil.length - 1 || dur.indexOf(i) >= 0) { morceaux.push([d, i]); d = i; }
    morceaux.forEach(function (m) {
      grille(M, m[1] - m[0] + 1, n + 1, function (r, c, s) {
        var p = profil[m[0] + r], a = c / n * 2 * PI, x = cos(a) * p[1] * ea, y = sin(a) * p[1] * eb;
        if (c === n) { x = p[1] * ea; y = 0; }
        s[0] = centre[0] + b.T[0] * p[0] + b.N[0] * x + b.B[0] * y;
        s[1] = centre[1] + b.T[1] * p[0] + b.N[1] * x + b.B[1] * y;
        s[2] = centre[2] + b.T[2] * p[0] + b.N[2] * x + b.B[2] * y;
      }, function (r, c, part, u, P) { uv(P, u, m[0] + r, c / n); }, {
        boucle: true, inverse: o.dedans, teinte: o.teinte ? function (r, c, P) { return o.teinte(m[0] + r, c / n, P); } : null,
        pole: o.dedans ? [b.T, [-b.T[0], -b.T[1], -b.T[2]]] : [[-b.T[0], -b.T[1], -b.T[2]], b.T]
      });
    });
  }

  /* tube le long de points, section ovale (a en travers, b dans la direction ref) */
  function tube(M, pts, a, b, n, uv, o) {
    o = o || {};
    var L = pts.length, ref = o.ref || [0, 0, 1], bases = [], i;
    for (i = 0; i < L; i++) {
      var q = pts[min(i + 1, L - 1)], p = pts[max(i - 1, 0)];
      bases.push(base([q[0] - p[0], q[1] - p[1], q[2] - p[2]], ref));
    }
    grille(M, L, n + 1, function (r, c, s) {
      var k = bases[r], t = (c === n ? 0 : c / n) * 2 * PI, ra = typeof a === 'number' ? a : a[r], rb = typeof b === 'number' ? b : b[r];
      var x = cos(t) * ra, y = sin(t) * rb, p = pts[r];
      s[0] = p[0] + k.N[0] * x + k.B[0] * y; s[1] = p[1] + k.N[1] * x + k.B[1] * y; s[2] = p[2] + k.N[2] * x + k.B[2] * y;
    }, function (r, c, part, u, P) { uv(P, u, r, c / n); }, { boucle: true, teinte: o.teinte });
    if (o.bouts) {
      [0, L - 1].forEach(function (r) {
        var k = bases[r], pp = [], t, j, sg = r ? 1 : -1, ra = typeof a === 'number' ? a : a[r], rb = typeof b === 'number' ? b : b[r];
        for (j = 0; j < n; j++) {
          t = sg * j / n * 2 * PI;
          pp.push([pts[r][0] + k.N[0] * cos(t) * ra + k.B[0] * sin(t) * rb, pts[r][1] + k.N[1] * cos(t) * ra + k.B[1] * sin(t) * rb, pts[r][2] + k.N[2] * cos(t) * ra + k.B[2] * sin(t) * rb]);
        }
        plaque(M, pp, [k.T[0] * sg, k.T[1] * sg, k.T[2] * sg], uv);
      });
    }
  }

  /* boîte (repère facultatif X, Y, Z) aux arêtes vives ; e = dépouille du dessus (0..1) */
  function boite(M, c, l, uv, o) {
    o = o || {};
    var X = o.X || [1, 0, 0], Y = o.Y || [0, 1, 0], Z = croix(X, Y), e = o.e === undefined ? 1 : o.e, ez = o.ez === undefined ? e : o.ez;
    function p(a, b, d) {
      var x = a * l[0] / 2 * (b > 0 ? e : 1), y = b * l[1] / 2, z = d * l[2] / 2 * (b > 0 ? ez : 1);
      return [c[0] + X[0] * x + Y[0] * y + Z[0] * z, c[1] + X[1] * x + Y[1] * y + Z[1] * z, c[2] + X[2] * x + Y[2] * y + Z[2] * z];
    }
    function f(a, b, cc, d, nom) {
      var ua = [0, 0], ub = [0, 0], uc = [0, 0], ud = [0, 0];
      if (uv.face) { uv.face(nom, ua, ub, uc, ud); } else { uv(a, ua); uv(b, ub); uv(cc, uc); uv(d, ud); }
      quad(M, a, b, cc, d, ua, ub, uc, ud);
    }
    f(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), 'arriere');
    f(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), 'avant');
    f(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), 'droite');
    f(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), 'gauche');
    f(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), 'dessus');
    if (!o.sansDessous) f(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), 'dessous');
  }

  /* ellipsoïde */
  function boule(M, c, r, uv, na, nb_) {
    na = na || 10; nb_ = nb_ || 6;
    grille(M, nb_ + 1, na + 1, function (i, j, s) {
      var a = i / nb_ * PI, b = (j === na ? 0 : j / na) * 2 * PI;
      s[0] = c[0] + r[0] * sin(a) * cos(b); s[1] = c[1] + r[1] * cos(a); s[2] = c[2] + r[2] * sin(a) * sin(b);
    }, function (i, j, part, u, P) { uv(P, u); }, { boucle: true, inverse: true, pole: [[0, 1, 0], [0, -1, 0]] });
  }

  /* ============================================================ fuseaux (fuselage, nacelles, flotteurs, carénages) */

  /*
   * cles : [{ z, b (bas), h (haut), l (demi-largeur), m (hauteur du plus large), eb, eh (rondeur : 2 = ellipse, 4 = presque carré), x (décalage) }]
   * Un champ absent reprend la valeur de la clé précédente. n = nombre de segments par demi-tour, à longueur égale.
   */
  function Fuseau(cles, n, o) {
    var champs = ['b', 'h', 'l', 'm', 'eb', 'eh', 'x'], self = this, xs = cles.map(function (k) { return k.z; });
    this.n = n; this.o = o || {}; this.z0 = xs[0]; this.z1 = xs[xs.length - 1]; this.f = {}; this.cache = {};
    champs.forEach(function (ch) {
      var d = ch === 'eb' || ch === 'eh' ? 2 : 0;
      var ys = cles.map(function (k) { if (k[ch] !== undefined) d = k[ch]; return d; });
      self.f[ch] = courbe(xs, ys);
    });
  }
  /* demi-anneau du bas (t = 0) au haut (t = 1), côté droit : [x0, y0, x1, y1…] */
  Fuseau.prototype.anneau = function (z) {
    var cle = Math.round(z * 500), a = this.cache[cle];
    if (a) return a;
    var f = this.f, b = f.b(z), h = f.h(z), l = max(f.l(z), 1e-4), m = borne(f.m(z), min(b, h), max(b, h)), eb = 2 / f.eb(z), eh = 2 / f.eh(z);
    var D = 72, px = [], py = [], L = [0], i, t, n = this.n;
    if (this.o.section) return (this.cache[cle] = this.o.section(z, { b: b, h: h, l: l, m: m }, n));
    for (i = 0; i <= D; i++) {
      t = i / D * PI;
      if (i <= D / 2) { px.push(l * Math.pow(max(sin(t), 0), eb)); py.push(m - (m - b) * Math.pow(max(cos(t), 0), eb)); }
      else { px.push(l * Math.pow(max(sin(t), 0), eh)); py.push(m + (h - m) * Math.pow(max(-cos(t), 0), eh)); }
      if (i) L.push(L[i - 1] + sqrt((px[i] - px[i - 1]) * (px[i] - px[i - 1]) + (py[i] - py[i - 1]) * (py[i] - py[i - 1])));
    }
    a = []; var k = 0, T = L[D] || 1e-9;
    for (i = 0; i <= n; i++) {
      var s = T * i / n;
      while (k < D - 1 && L[k + 1] < s) k++;
      t = L[k + 1] > L[k] ? (s - L[k]) / (L[k + 1] - L[k]) : 0;
      a.push(mel(px[k], px[k + 1], t), mel(py[k], py[k + 1], t));
    }
    a[0] = 0; a[2 * n] = 0;
    a.long = T;
    return (this.cache[cle] = a);
  };
  Fuseau.prototype.pt = function (z, t, cote) {
    var a = this.anneau(z), k = borne(t, 0, 1) * this.n, i = min(Math.floor(k), this.n - 1); k -= i;
    return [this.f.x(z) + (cote || 1) * mel(a[2 * i], a[2 * i + 2], k), mel(a[2 * i + 1], a[2 * i + 3], k), z];
  };
  /* position t (0..1) sur le flanc à la hauteur y */
  Fuseau.prototype.tDe = function (z, y) {
    var a = this.anneau(z), n = this.n, i;
    if (y <= a[1]) return 0;
    for (i = 0; i < n; i++) if (y <= a[2 * i + 3]) return (i + (y - a[2 * i + 1]) / ((a[2 * i + 3] - a[2 * i + 1]) || 1)) / n;
    return 1;
  };
  Fuseau.prototype.demiLargeur = function (z, y) { return this.pt(z, this.tDe(z, y), 1)[0]; };
  /*
   * Peau : zs = rangs ; uv(z, t, cote, u) ; o : { creux (décalage vers l'intérieur), dur, sauf(z0, z1, t, cote), inverse, x, y, dz, bouts, liste(z) }
   * Colonnes : bas → flanc droit → haut → flanc gauche → bas.
   */
  Fuseau.prototype.peau = function (M, zs, uv, o) {
    o = o || {};
    var self = this, n = this.n, C = 2 * n + 1, creux = o.creux || 0, X = o.x || 0, Y = o.y || 0, dz = o.dz || 0, m = o.miroir ? -1 : 1;
    var dur = [];
    (o.dur || this.o.dur || []).forEach(function (j) { dur.push(j); if (2 * n - j !== j) dur.push(2 * n - j); });
    grille(M, zs.length, C, function (r, c, s) {
      var z = zs[r], a = self.anneau(z), j = c <= n ? c : 2 * n - c, sg = c <= n ? 1 : -1;
      var x = a[2 * j], y = a[2 * j + 1];
      if (creux) {
        var p = max(j - 1, 0), q = min(j + 1, n), ex = a[2 * q] - a[2 * p], ey = a[2 * q + 1] - a[2 * p + 1], l = sqrt(ex * ex + ey * ey) || 1;
        x -= ey / l * creux; y += ex / l * creux; if (x < 0) x = 0;
      }
      s[0] = X + m * (self.f.x(z) + sg * x); s[1] = Y + y; s[2] = dz + z;
    }, function (r, c, part, u, P) {
      var j = c <= n ? c : 2 * n - c;
      uv(zs[r], j / n, c <= n ? 1 : -1, u, P);
    }, {
      boucle: !o.demi, dur: dur, inverse: !!o.inverse !== !!o.miroir, pole: o.pole || [[0, 0, -1], [0, 0, 1]],
      sauf: o.sauf ? function (r, c) { var j = c < n ? c + 0.5 : 2 * n - c - 0.5; return o.sauf(zs[r], zs[r + 1], j / n, c < n ? 1 : -1); } : null,
      teinte: o.teinte ? function (r, c) { return o.teinte(zs[r], (c <= n ? c : 2 * n - c) / n); } : null
    });
  };
  /* morceau de peau mobile (porte, trappe) entre z0–z1 et t0–t1, légèrement décollé ; renvoie les deux bords longs [t0, t1] */
  Fuseau.prototype.porte = function (M, z0, z1, t0, t1, cote, uv, o) {
    o = o || {}; var self = this, R = o.r || 5, C = o.c || 4, dec = o.dec === undefined ? 0.012 : o.dec;
    function P(z, t, d) {
      var a = self.pt(z, t, cote), e = 0.004, p = self.pt(z, max(t - e, 0), cote), q = self.pt(z, min(t + e, 1), cote), x = q[0] - p[0], y = q[1] - p[1], l = sqrt(x * x + y * y) || 1;
      return [a[0] + cote * y / l * d * cote, a[1] - x / l * d * cote, z];
    }
    grille(M, R, C, function (r, c, s) { var p = P(mel(z0, z1, r / (R - 1)), mel(t0, t1, c / (C - 1)), dec); s[0] = p[0]; s[1] = p[1]; s[2] = p[2]; },
      function (r, c, part, u, Q) { uv(mel(z0, z1, r / (R - 1)), mel(t0, t1, c / (C - 1)), cote, u, Q); }, { inverse: cote < 0 });
    return [[P(z0, t0, 0), P(z1, t0, 0)], [P(z0, t1, 0), P(z1, t1, 0)]];
  };
  /* suite de rangs : [[z, pas]…] → pas donné entre deux repères */
  function rangs(l) {
    var out = [l[0][0]], i, k;
    for (i = 1; i < l.length; i++) for (k = 1; k <= l[i][1]; k++) out.push(mel(l[i - 1][0], l[i][0], k / l[i][1]));
    return out;
  }
  /* pointe arrondie : n rangs serrés entre z0 (pointe) et z1 */
  function pointe(z0, z1, n) { var o = [], k; for (k = 0; k <= n; k++) o.push(z0 + (z1 - z0) * (1 - cos(k / n * PI / 2))); return o; }

  /* ============================================================ ailes */

  function epais(s, ep) {
    s = borne(s, 0, 1);
    return 5 * ep * (0.2969 * sqrt(s) - 0.1260 * s - 0.3516 * s * s + 0.2843 * s * s * s - 0.1036 * s * s * s * s);
  }
  /*
   * st : sections de l'emplanture au saumon { x, y, z (bord d'attaque), c (corde), v (vrillage °), ep, cb (cambrure), r (dièdre local ° ; 90 = dérive) }
   * o : { cote (1 droite, −1 gauche), nc (points par face), gouvernes:[{ de, a (m depuis l'emplanture), s (charnière), os, os2 }],
   *       becs:[{ de, a, s, os }], uv(face, x, y, z, u), bout (arrondi en m) }
   */
  function Aile(st, o) {
    var i, e = 0, self = this;
    this.st = st; this.o = o; this.e = [0]; this.cote = o.cote || 1;
    this.champs = ['x', 'y', 'z', 'c', 'v', 'ep', 'cb', 'r'];
    st.forEach(function (k, j) { self.champs.forEach(function (ch) { if (k[ch] === undefined) k[ch] = j ? st[j - 1][ch] : (ch === 'ep' ? 0.12 : 0); }); });
    for (i = 1; i < st.length; i++) { e += sqrt(Math.pow(st[i].x - st[i - 1].x, 2) + Math.pow(st[i].y - st[i - 1].y, 2)); this.e.push(e); }
    this.env = e;
    this.cour = {};
  }
  Aile.prototype.section = function (e) {
    var E = this.e, k = 0, a, b, t, r = this.cour, i, ch;
    while (k < E.length - 2 && E[k + 1] < e) k++;
    a = this.st[k]; b = this.st[k + 1]; t = borne((e - E[k]) / (E[k + 1] - E[k]), 0, 1);
    for (i = 0; i < this.champs.length; i++) { ch = this.champs[i]; r[ch] = a[ch] + (b[ch] - a[ch]) * t; }
    return r;
  };
  /* point de la section e : s = 0 bord d'attaque … 1 bord de fuite, h = hauteur (en cordes) */
  Aile.prototype.point = function (e, s, h, out, bout) {
    var k = this.section(e), v = k.v * RAD, c = k.c, r = k.r * RAD, a = 0;
    if (bout) { a = this.o.bout * sin(bout); h *= cos(bout); s = 0.5 + (s - 0.5) * (1 - 0.35 * (1 - cos(bout))) + 0.1 * (1 - cos(bout)); }
    var dz = (s - 0.25) * c * cos(v) + h * c * sin(v), dh = h * c * cos(v) - (s - 0.25) * c * sin(v);
    out[0] = this.cote * (k.x - sin(r) * dh + cos(r) * a);
    out[1] = k.y + cos(r) * dh + sin(r) * a;
    out[2] = k.z + 0.25 * c + dz;
    return out;
  };
  Aile.prototype.peauPt = function (e, s, face, out, bout) {
    var k = this.section(e), t = epais(s, k.ep), m = 4 * k.cb * s * (1 - s);
    return this.point(e, s, m + face * t, out, bout);
  };
  Aile.prototype.construire = function (M) {
    var o = this.o, self = this, nc = o.nc || 12, coupes = [], g = o.gouvernes || [], bec = o.becs || [], k, i;
    this.e.forEach(function (e) { coupes.push(e); });
    g.concat(bec).forEach(function (q) { coupes.push(q.de, q.a); });
    if (o.sup) coupes = coupes.concat(o.sup);
    coupes.sort(function (a, b) { return a - b; });
    coupes = coupes.filter(function (e, j) { return !j || e - coupes[j - 1] > 1e-3; });
    /* tronçons consécutifs de même découpe */
    function quoi(e0, e1, l) { var m = (e0 + e1) / 2, r = null; l.forEach(function (q) { if (m > q.de && m < q.a) r = q; }); return r; }
    var tr = [], cour = null;
    for (i = 0; i < coupes.length - 1; i++) {
      var G = quoi(coupes[i], coupes[i + 1], g), B = quoi(coupes[i], coupes[i + 1], bec);
      if (!cour || cour.G !== G || cour.B !== B) { cour = { G: G, B: B, es: [coupes[i]] }; tr.push(cour); }
      cour.es.push(coupes[i + 1]);
    }
    var os0 = M.os, inv = this.cote < 0;
    function ligneS(a, b) {      /* répartition serrée au bord d'attaque */
      var l = [], q, t; for (q = 0; q <= nc; q++) { t = q / nc; l.push(a + (b - a) * (a < 0.03 ? 1 - cos(t * PI / 2 * 0.98 + 0.0) : t)); }
      l[nc] = b; return l;
    }
    function bande(es, sBas, sHaut, bouts) {
      /* colonnes : dessous (fuite → attaque) puis dessus (attaque → fuite) */
      var cols = [], q, R = es.length + (bouts ? 3 : 0);
      for (q = sBas.length - 1; q >= 0; q--) cols.push([sBas[q], -1]);
      for (q = (sBas[0] === sHaut[0] ? 1 : 0); q < sHaut.length; q++) cols.push([sHaut[q], 1]);
      grille(M, R, cols.length, function (r, c, s) {
        var b = r >= es.length ? (r - es.length + 1) * 30 * RAD : 0;
        self.peauPt(es[min(r, es.length - 1)], cols[c][0], cols[c][1], s, b);
      }, function (r, c, part, u, P) { o.uv(part ? 1 : -1, P[0], P[1], P[2], u); }, { couture: [sBas.length - 1], inverse: inv });
    }
    function nervure(e, s0, s1, sens, uv, teinte) {
      /* flanc plat entre dessous et dessus, à la section e */
      var q, n = 5, a = [], b = [], p = [0, 0, 0];
      for (q = 0; q <= n; q++) { var s = mel(s0, s1, q / n); a.push(self.peauPt(e, s, -1, p).slice()); b.push(self.peauPt(e, s, 1, p).slice()); }
      var poly = a.concat(b.reverse()), kk = self.section(e), r = kk.r * RAD, nn = [self.cote * sens * cos(r), sens * sin(r), 0];
      if ((sens > 0) === !inv) poly.reverse();
      plaque(M, poly, nn, uv, teinte);
    }
    /* Fond des fentes : la peinture de l'aile, assombrie. Noire, une fente de quelques millimètres se cassait de loin en tirets, comme une couture. */
    var fente = function (P, u) { o.uv(1, P[0], P[1], P[2], u); }, OMBRE = 0.65;
    tr.forEach(function (t, idx) {
      var fin = idx === tr.length - 1 && o.bout, G = t.G, B = t.B, s0 = 0, jeu = 0.004;
      var hB = 1, hH = 1, eM = t.es[t.es.length >> 1], ep = G ? epais(G.s, self.section(eM).ep) : 0;
      if (G) { hH = G.s - jeu * 0.5; hB = G.sym ? hH : G.s - ep - jeu; }          // empennages : la même ligne fine des deux côtés
      if (B) s0 = B.s;
      if (!B) bande(t.es, ligneS(0, hB), ligneS(0, hH), fin);
      else {
        /* bec : le corps de l'aile garde un nez rentré, le bec est une coque qui avance et descend */
        bande(t.es, ligneS(0.02, hB), ligneS(0.02, hH), fin);
        M.os = B.os;
        var lb = [0, 0.004, 0.015, 0.035, 0.065, B.s * 0.72], lh = [0, 0.004, 0.015, 0.035, 0.065, B.s];
        grille(M, t.es.length, 11, function (r, c, s) {
          var q = c <= 5 ? lb[5 - c] : lh[c - 5];
          var kk = self.section(t.es[r]), tt = epais(q, kk.ep) + 0.0035, m = 4 * kk.cb * q * (1 - q);
          self.point(t.es[r], q - 0.004, m + (c <= 5 ? -1 : 1) * tt, s, 0);
        }, function (r, c, part, u, P) { o.uv(part ? 1 : -1, P[0], P[1], P[2], u); }, { couture: [5], inverse: inv });
        M.os = os0;
      }
      if (G) {
        /* fond de la fente, puis la gouverne et ses flancs. Un bec qui s'arrête en son milieu ne la coupe pas : elle continue dans le tronçon voisin (d'abord, enfin : là, elle finit vraiment) */
        var dabord = !idx || tr[idx - 1].G !== G, enfin = idx === tr.length - 1 || tr[idx + 1].G !== G;
        grille(M, t.es.length, 2, function (r, c, s) { self.peauPt(t.es[r], c ? hB : hH, c ? -1 : 1, s, 0); }, function (r, c, part, u, P) { fente(P, u); }, { inverse: inv, teinte: function () { return OMBRE; } });
        if (dabord) nervure(t.es[0], hB, 1, 1, fente, OMBRE); if (enfin) nervure(t.es[t.es.length - 1], hB, 1, -1, fente, OMBRE);
        M.os = G.os;
        var es = t.es.slice(), dem = G.fente === undefined ? 0.012 : G.fente, p, ns = max(3, nc >> 1), cols = [], q;
        if (dabord) es[0] += dem; if (enfin) es[es.length - 1] -= dem;
        for (q = 0; q <= ns; q++) cols.push([mel(1, G.s, q / ns), -1, null]);
        for (q = 1; q < 6; q++) cols.push([0, 0, -PI / 2 + q * PI / 6]);
        for (q = ns; q >= 0; q--) cols.push([mel(1, G.s, q / ns), 1, null]);
        grille(M, es.length, cols.length, function (r, c, s) {
          var kk = self.section(es[r]), co = cols[c], ray = epais(G.s, kk.ep) * 0.97, m;
          if (co[2] === null) { m = 4 * kk.cb * co[0] * (1 - co[0]); self.point(es[r], co[0], m + co[1] * (epais(co[0], kk.ep) * (co[0] < 0.999 ? 0.97 : 1) + (co[0] > 0.99 ? 0.0012 : 0)), s, 0); }
          else { m = 4 * kk.cb * G.s * (1 - G.s); self.point(es[r], G.s - cos(co[2]) * ray, m + sin(co[2]) * ray, s, 0); }
        }, function (r, c, part, u, P) { o.uv(part ? 1 : -1, P[0], P[1], P[2], u); }, { couture: [ns + 3], inverse: inv });
        p = function (P, u) { o.uv(-1, P[0], P[1], P[2], u); };
        if (dabord) nervure(es[0], G.s, 1, -1, p); if (enfin) nervure(es[es.length - 1], G.s, 1, 1, p);
        M.os = os0;
      }
    });
  };
  /* charnière d'une gouverne : deux points de l'axe (repère avion) */
  Aile.prototype.charniere = function (G, dh) {
    var a = [0, 0, 0], b = [0, 0, 0], self = this;
    function m(e) { var k = self.section(e); return 4 * k.cb * G.s * (1 - G.s) + (dh || 0); }
    this.point(G.de, G.s, m(G.de), a, 0); this.point(G.a, G.s, m(G.a), b, 0);
    return [a, b];
  };
  /* plaque mobile posée sur la peau (aérofrein) */
  Aile.prototype.plaque = function (M, e0, e1, s0, s1, face, dec, uv, n) {
    var self = this; n = n || 3;
    grille(M, 2, n, function (r, c, s) {
      var e = r ? e1 : e0, q = mel(s0, s1, c / (n - 1)), k = self.section(e);
      self.point(e, q, 4 * k.cb * q * (1 - q) + face * (epais(q, k.ep) + dec / k.c), s, 0);
    }, function (r, c, part, u, P) { uv(face, P[0], P[1], P[2], u); }, { inverse: (this.cote < 0) !== (face < 0) });
    var a = [0, 0, 0], b = [0, 0, 0], k0 = this.section(e0), h0 = 4 * k0.cb * s0 * (1 - s0) + face * epais(s0, k0.ep), k1;
    this.point(e0, s0, h0, a, 0); k1 = this.section(e1); this.point(e1, s0, 4 * k1.cb * s0 * (1 - s0) + face * epais(s0, k1.ep), b, 0);
    return [a, b];
  };
  /* aile droite et aile gauche d'un même tracé */
  function paire(M, st, o, fait) {
    [1, -1].forEach(function (c) {
      var p = {}, k; for (k in o) p[k] = o[k];
      p.cote = c;
      ['gouvernes', 'becs'].forEach(function (n) {
        p[n] = (o[n] || []).map(function (g) { var q = {}, i; for (i in g) q[i] = g[i]; q.os = g.os[c > 0 ? 0 : 1]; return q; });
      });
      var a = new Aile(st.map(function (s) { var q = {}, i; for (i in s) q[i] = s[i]; return q; }), p);
      a.construire(M);
      if (fait) fait(a, c, p);
    });
  }

  /* ============================================================ pièces mobiles (« os » rigides) */

  /* M = parent × T(pivot + déplacement) × R(axe, angle) × échelle × T(−pivot) : les sommets sont donnés dans la pose de repos */
  function Squelette(THREE) {
    this.T = THREE; this.os = []; this.noms = {}; this.ajoute('corps', -1, [0, 0, 0], [1, 0, 0]);
  }
  /* où en est la jambe n° j du train : comme les autres (t), sauf si elle est en panne (r : ce que chacune sait faire, js/sim/avion-systemes.js) */
  function jambe(r, j, t) { return r ? min(t, nb(r[j], 1)) : t; }
  Squelette.prototype.ajoute = function (nom, parent, pivot, axe) {
    pivot = pivot || [0, 0, 0]; var a = norme(axe || [1, 0, 0]), p = typeof parent === 'string' ? this.noms[parent] : parent === undefined ? 0 : parent;
    var o = { nom: nom, parent: p, px: pivot[0], py: pivot[1], pz: pivot[2], ax: a[0], ay: a[1], az: a[2], angle: 0, tx: 0, ty: 0, tz: 0, e: 1, m: new Float64Array(12) };
    this.os.push(o); this.noms[nom] = this.os.length - 1;
    return this.os.length - 1;
  };
  /* charnière [a, b] : l'angle positif suit la règle de la main droite de a vers b */
  Squelette.prototype.charniere = function (i, ab) {
    var o = this.os[i], a = norme([ab[1][0] - ab[0][0], ab[1][1] - ab[0][1], ab[1][2] - ab[0][2]]);
    o.px = ab[0][0]; o.py = ab[0][1]; o.pz = ab[0][2]; o.ax = a[0]; o.ay = a[1]; o.az = a[2];
  };
  Squelette.prototype.par = function (nom) { return this.os[this.noms[nom]] || null; };
  Squelette.prototype.finir = function () {
    var T = this.T, b = [], inv = [], i, self = this;
    for (i = 0; i < this.os.length; i++) { b.push({ matrixWorld: new T.Matrix4() }); inv.push(new T.Matrix4()); }
    this.sk = new T.Skeleton(b, inv);
    this.sk.update = function () { if (self.sk.boneTexture && self.change) { self.sk.boneTexture.needsUpdate = true; self.change = false; } };
    this.poser();
    return this.sk;
  };
  Squelette.prototype.poser = function () {
    var os = this.os, i, o, m, d = this.sk.boneMatrices, k;
    for (i = 0; i < os.length; i++) {
      o = os[i]; m = o.m;
      var c = cos(o.angle), s = sin(o.angle), t = 1 - c, x = o.ax, y = o.ay, z = o.az, e = o.e;
      var a00 = (t * x * x + c) * e, a01 = (t * x * y - s * z) * e, a02 = (t * x * z + s * y) * e;
      var a10 = (t * x * y + s * z) * e, a11 = (t * y * y + c) * e, a12 = (t * y * z - s * x) * e;
      var a20 = (t * x * z - s * y) * e, a21 = (t * y * z + s * x) * e, a22 = (t * z * z + c) * e;
      var a03 = o.px + o.tx - a00 * o.px - a01 * o.py - a02 * o.pz;
      var a13 = o.py + o.ty - a10 * o.px - a11 * o.py - a12 * o.pz;
      var a23 = o.pz + o.tz - a20 * o.px - a21 * o.py - a22 * o.pz;
      if (o.parent > 0) {
        var p = os[o.parent].m;
        m[0] = p[0] * a00 + p[1] * a10 + p[2] * a20; m[1] = p[0] * a01 + p[1] * a11 + p[2] * a21; m[2] = p[0] * a02 + p[1] * a12 + p[2] * a22; m[3] = p[0] * a03 + p[1] * a13 + p[2] * a23 + p[3];
        m[4] = p[4] * a00 + p[5] * a10 + p[6] * a20; m[5] = p[4] * a01 + p[5] * a11 + p[6] * a21; m[6] = p[4] * a02 + p[5] * a12 + p[6] * a22; m[7] = p[4] * a03 + p[5] * a13 + p[6] * a23 + p[7];
        m[8] = p[8] * a00 + p[9] * a10 + p[10] * a20; m[9] = p[8] * a01 + p[9] * a11 + p[10] * a21; m[10] = p[8] * a02 + p[9] * a12 + p[10] * a22; m[11] = p[8] * a03 + p[9] * a13 + p[10] * a23 + p[11];
      } else { m[0] = a00; m[1] = a01; m[2] = a02; m[3] = a03; m[4] = a10; m[5] = a11; m[6] = a12; m[7] = a13; m[8] = a20; m[9] = a21; m[10] = a22; m[11] = a23; }
      k = i * 16;
      d[k] = m[0]; d[k + 1] = m[4]; d[k + 2] = m[8]; d[k + 3] = 0; d[k + 4] = m[1]; d[k + 5] = m[5]; d[k + 6] = m[9]; d[k + 7] = 0;
      d[k + 8] = m[2]; d[k + 9] = m[6]; d[k + 10] = m[10]; d[k + 11] = 0; d[k + 12] = m[3]; d[k + 13] = m[7]; d[k + 14] = m[11]; d[k + 15] = 1;
    }
    this.change = true;
  };

  /*
   * Contrefiche télescopique d'une jambe qui se couche vers le fuselage : de a, pris dans l'aile, à b, pris sur la jambe (os bras). suivre() la garde accrochée des deux côtés : elle tourne et raccourcit
   * avec la jambe. Fixée à la jambe, son haut remonterait d'un mètre au travers de l'aile.
   */
  function contrefiche(M, S, nom, bras, a, b, r, n, uv) {
    var i = S.ajoute(nom, 0, a, [0, 0, 1]), l = sqrt((b[0] - a[0]) * (b[0] - a[0]) + (b[1] - a[1]) * (b[1] - a[1])), a0 = Math.atan2(b[1] - a[1], b[0] - a[0]);
    M.os = i; tube(M, [b, a], r, r, n, uv);
    return function (os) {
      var o = os[bras], k = cos(o.angle), s = sin(o.angle), x = b[0] - o.px, y = b[1] - o.py, dx = o.px + o.tx + x * k - y * s - a[0], dy = o.py + o.ty + x * s + y * k - a[1];
      os[i].angle = Math.atan2(dy, dx) - a0; os[i].e = max(0.02, sqrt(dx * dx + dy * dy) / l); os[i].tz = o.tz;
    };
  }

  /* géométrie Three à partir d'une Maille ; os = attributs d'articulation */
  function geometrie(THREE, M, avecOs) {
    var g = new THREE.BufferGeometry(), n = M.p.length / 3, i, k = new Uint8Array(n * 4), si, sw;
    g.setAttribute('position', new THREE.Float32BufferAttribute(M.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(M.n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(M.u, 2));
    for (i = 0; i < n; i++) {
      var c = M.c[i];
      if (typeof c === 'number') { k[i * 4] = k[i * 4 + 1] = k[i * 4 + 2] = borne(c, 0, 1) * 255; }
      else { k[i * 4] = c[0] * 255; k[i * 4 + 1] = c[1] * 255; k[i * 4 + 2] = c[2] * 255; }
      k[i * 4 + 3] = 255;
    }
    g.setAttribute('color', new THREE.BufferAttribute(k, 4, true));
    if (avecOs) {
      si = new Uint8Array(n * 4); sw = new Uint8Array(n * 4);
      for (i = 0; i < n; i++) { si[i * 4] = M.o[i]; sw[i * 4] = 255; }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(si, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(sw, 4, true));
    }
    var idx = M.t[0].concat(M.t[1]);
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    g.userData.vuPilote = M.t[0].length;
    return g;
  }

  /* ============================================================ atlas : couleur, relief, matière */

  /*
   * Trois toiles pour un même plan : c (couleur + transparence des vitrages), h (hauteurs → normal map), m (R : lumière propre, V : rugosité,
   * B : métal). Les zones sont données dans un repère de 2048 × 2048, quelle que soit la définition réelle.
   */
  function toile(l, h, lire) {
    var c = document.createElement('canvas'); c.width = l; c.height = h;
    c.ctx = c.getContext('2d', lire ? { willReadFrequently: true } : undefined);
    return c;
  }
  function Atlas(T) {
    this.T = T; this.zones = []; this.past = {}; this.np = 0; this.px = 1600; this.py = 1444; this.pn = 13;
    this.c = toile(1, 1); this.h = toile(1, 1, true); this.m = toile(1, 1);
    this.vider();
  }
  /*
   * Les toiles ne servent qu'à peindre : la carte graphique garde sa copie. rendre('h') remet une toile à un point ; vider() leur rend leur taille.
   * Avec la carte des normales, c'est 28 Mo de moins pendant tout le vol pour l'avion.
   */
  Atlas.prototype.rendre = function (k) { this[k].width = this[k].height = 1; };
  function apresEnvoi(tex, f) { tex.onUpdate = function () { tex.onUpdate = null; f(); }; tex.needsUpdate = true; }
  Atlas.prototype.vider = function () {
    var self = this, T = this.T; [['c', T], ['h', T / 2], ['m', T / 2]].forEach(function (k) { var t = self[k[0]]; if (t.width !== k[1]) t.width = t.height = k[1]; });
    [['c', '#8a8f96'], ['h', '#808080'], ['m', 'rgb(0,90,0)']].forEach(function (k) {
      var t = self[k[0]]; t.ctx.setTransform(1, 0, 0, 1, 0, 0); t.ctx.globalCompositeOperation = 'source-over'; t.ctx.fillStyle = k[1]; t.ctx.fillRect(0, 0, t.width, t.height);
    });
  };
  /* zone rectangulaire : a (vers la droite de la toile) de a0 à a1, b (vers le bas) de b0 à b1, en unités du modèle */
  Atlas.prototype.zone = function (x, y, w, h, a0, a1, b0, b1) {
    var z = new Zone(this, x, y, w, h, a0, a1, b0, b1); this.zones.push(z); return z;
  };
  /* pastille : une petite case unie, pour les pièces sans dessin (coin réservé 1600–2016 × 1444–1540). Renvoie une fonction uv constante */
  Atlas.prototype.pastille = function (nom, coul, rug, met, lum) {
    if (this.past[nom]) return this.past[nom].uv;
    var i = this.np++, x = this.px + (i % this.pn) * 32, y = this.py + Math.floor(i / this.pn) * 32;
    var u = (x + 16) / 2048, v = 1 - (y + 16) / 2048;
    var f = function (P, s) { s[0] = u; s[1] = v; };
    this.past[nom] = { x: x, y: y, coul: coul, rug: rug === undefined ? 0.6 : rug, met: met || 0, lum: lum || 0, uv: f };
    return f;
  };
  Atlas.prototype.peindrePastilles = function () {
    var k, p, e = this.T / 2048;
    for (k in this.past) {
      p = this.past[k];
      this.c.ctx.setTransform(e, 0, 0, e, 0, 0); this.c.ctx.fillStyle = p.coul; this.c.ctx.fillRect(p.x, p.y, 32, 32);
      this.m.ctx.setTransform(e / 2, 0, 0, e / 2, 0, 0); this.m.ctx.fillStyle = mat(p.rug, p.met, p.lum); this.m.ctx.fillRect(p.x, p.y, 32, 32);
    }
  };
  function mat(r, m, l) { return 'rgb(' + Math.round((l || 0) * 255) + ',' + Math.round(r * 255) + ',' + Math.round((m || 0) * 255) + ')'; }

  /* normales calculées sur la toile des hauteurs ; serrees : deux octets par point au lieu de quatre (x et y, la ligne du bas d’abord), le nuanceur retrouve z */
  Atlas.prototype.normales = function (force, serrees) {
    var n = this.h.width, src = this.h.ctx.getImageData(0, 0, n, n).data, l, out = serrees ? null : toile(n, n), im = serrees ? null : out.ctx.createImageData(n, n), d = serrees ? new Uint8Array(n * n * 2).fill(128) : im.data, x, y, i, f = force / 255;
    for (y = 0; y < n; y++) {
      var y0 = (y ? y - 1 : y) * n, y1 = (y < n - 1 ? y + 1 : y) * n, yy = y * n;
      for (x = 0; x < n; x++) {
        var gx = (src[(yy + (x < n - 1 ? x + 1 : x)) * 4] - src[(yy + (x ? x - 1 : x)) * 4]) * f, gy = (src[(y1 + x) * 4] - src[(y0 + x) * 4]) * f;
        i = (yy + x) * 4; l = 1 / sqrt(gx * gx + gy * gy + 1);
        if (serrees) { if (gx !== 0 || gy !== 0) { i = ((n - 1 - y) * n + x) * 2; d[i] = Math.round(128 - gx * l * 127); d[i + 1] = Math.round(128 + gy * l * 127); } continue; }
        if (gx === 0 && gy === 0) { d[i] = 128; d[i + 1] = 128; d[i + 2] = 255; d[i + 3] = 255; continue; }
        d[i] = 128 - gx * l * 127; d[i + 1] = 128 + gy * l * 127; d[i + 2] = 128 + l * 127; d[i + 3] = 255;
      }
    }
    if (serrees) return d;
    out.ctx.putImageData(im, 0, 0);
    return out;
  };

  function Zone(A, x, y, w, h, a0, a1, b0, b1) {
    this.A = A; this.x = x; this.y = y; this.w = w; this.h = h; this.a0 = a0; this.a1 = a1; this.b0 = b0; this.b1 = b1;
    this.ka = w / (a1 - a0); this.kb = h / (b1 - b0);
  }
  Zone.prototype.uv = function (a, b, s) { s[0] = (this.x + (a - this.a0) * this.ka) / 2048; s[1] = 1 - (this.y + (b - this.b0) * this.kb) / 2048; };
  /* exécute f(ctx, échelle) sur la toile k, découpée à la zone (marge de 3 px contre les bavures) ; repère = unités du modèle */
  Zone.prototype.sur = function (k, f) {
    var t = this.A[k], e = t.width / 2048, c = t.ctx;
    c.save(); c.setTransform(e, 0, 0, e, 0, 0);
    c.beginPath(); c.rect(this.x - 3, this.y - 3, this.w + 6, this.h + 6); c.clip();
    c.transform(this.ka, 0, 0, this.kb, this.x - this.a0 * this.ka, this.y - this.b0 * this.kb);
    c.beginPath(); f(c, e); c.restore();
  };
  Zone.prototype.fond = function (coul, rug, met) {
    var z = this;
    function r(c) { c.fillRect(min(z.a0, z.a1) - 1e3, min(z.b0, z.b1) - 1e3, 1e4, 1e4); }
    if (coul) this.sur('c', function (c) { c.fillStyle = coul; r(c); });
    if (rug !== undefined) this.sur('m', function (c) { c.fillStyle = mat(rug, met); r(c); });
  };
  /* style : { c couleur, r rugosité, m métal, l lumière, h hauteur 0..255, trou, flou } ; chemin(ctx) trace en unités du modèle */
  Zone.prototype.forme = function (chemin, s) {
    if (s.c) this.sur('c', function (c) { chemin(c); c.fillStyle = s.c; c.globalAlpha = s.op === undefined ? 1 : s.op; c.fill(s.regle || 'nonzero'); });
    if (s.r !== undefined) this.sur('m', function (c) { chemin(c); c.fillStyle = mat(s.r, s.m, s.l); c.fill(s.regle || 'nonzero'); });
    if (s.h !== undefined) this.sur('h', function (c) { chemin(c); c.fillStyle = 'rgb(' + s.h + ',' + s.h + ',' + s.h + ')'; c.fill(s.regle || 'nonzero'); });
    if (s.trou) this.sur('c', function (c) { chemin(c); c.globalCompositeOperation = 'destination-out'; c.fill(s.regle || 'nonzero'); });
  };
  /* trait d'épaisseur constante en pixels (repère 2048) : { c, l, h, points:[pas en px] , r, m } */
  Zone.prototype.trait = function (chemin, s) {
    function fini(c, e, coul, l) {
      c.setTransform(e, 0, 0, e, 0, 0); c.strokeStyle = coul; c.lineWidth = l; c.lineCap = s.points ? 'round' : (s.bout || 'butt'); c.lineJoin = 'round';
      if (s.points) c.setLineDash([0.01, s.points]);
      c.globalAlpha = s.op === undefined ? 1 : s.op; c.stroke(); c.setLineDash([]);
    }
    if (s.c) this.sur('c', function (c, e) { chemin(c); fini(c, e, s.c, s.l || 1.5); });
    if (s.h !== undefined) this.sur('h', function (c, e) { chemin(c); fini(c, e, 'rgb(' + s.h + ',' + s.h + ',' + s.h + ')', max(s.lh || s.l || 1.5, 1.6)); });
    if (s.r !== undefined) this.sur('m', function (c, e) { chemin(c); fini(c, e, mat(s.r, s.m, s.l_), max(s.l || 1.5, 3)); });
  };
  function ligne(pts, ferme) {
    return function (c) { pts.forEach(function (p, i) { if (i) c.lineTo(p[0], p[1]); else c.moveTo(p[0], p[1]); }); if (ferme) c.closePath(); };
  }
  function rect(a0, b0, a1, b1) { return function (c) { c.rect(min(a0, a1), min(b0, b1), abs(a1 - a0), abs(b1 - b0)); }; }

  /* texte posé à plat dans une zone : (a, b) = centre, t = hauteur en unités b, sens = [direction de lecture a, b], haut = [a, b] */
  Zone.prototype.texte = function (txt, a, b, t, o) {
    o = o || {}; var d = o.sens || [1, 0], u = o.haut || [0, -1];
    this.sur('c', function (c) {
      c.transform(d[0], d[1], -u[0], -u[1], a, b); c.scale(t / 72, t / 72);
      c.font = (o.police || '700 100px Arial, Helvetica, sans-serif'); c.textAlign = o.aligne || 'center'; c.textBaseline = 'middle';
      if (o.large) c.scale(o.large, 1);
      if (o.contour) { c.lineWidth = o.contourL || 16; c.strokeStyle = o.contour; c.lineJoin = 'round'; c.strokeText(txt, 0, 4); }
      c.fillStyle = o.c || '#fff'; c.fillText(txt, 0, 4);
    });
  };

  /*
   * Peau d'un fuseau : une ou plusieurs zones (a = z, b = tour : 0 bas, 1 haut en passant par la droite, 2 bas par la gauche).
   * Les dessins se donnent de profil, en [z, y] ; { z, t } désigne un point par sa position sur le tour.
   */
  function Peau(F, zones) { this.F = F; this.zones = zones; }
  Peau.prototype.uv = function () {
    var zs = this.zones;
    return function (z, t, cote, s) { var i = 0; while (i < zs.length - 1 && z > zs[i].a1 + 1e-6) i++; zs[i].uv(z, cote > 0 ? t : 2 - t, s); };
  };
  Peau.prototype.pts = function (pts, cote, ferme) {
    var out = [], F = this.F, i, k, n, L = pts.length;
    function T(p) { return p.length ? F.tDe(p[0], p[1]) : p.t; }
    function Z(p) { return p.length ? p[0] : p.z; }
    for (i = 0; i < (ferme ? L : L - 1); i++) {
      var p = pts[i], q = pts[(i + 1) % L], dz = Z(q) - Z(p), lib = p.length && q.length;
      n = max(1, Math.ceil(abs(dz) / 0.12));
      if (lib) n = max(n, Math.ceil(abs(q[1] - p[1]) / 0.12));
      for (k = 0; k < n; k++) {
        var t, z = Z(p) + dz * k / n;
        if (lib) t = F.tDe(z, mel(p[1], q[1], k / n)); else t = mel(T(p), T(q), k / n);
        out.push([z, cote > 0 ? t : 2 - t]);
      }
    }
    if (!ferme) out.push([Z(pts[L - 1]), cote > 0 ? T(pts[L - 1]) : 2 - T(pts[L - 1])]);
    return out;
  };
  Peau.prototype.chaque = function (pts, cotes, ferme, f) {
    var self = this;
    (cotes === undefined || cotes === 0 ? [1, -1] : [cotes]).forEach(function (c) {
      var l = ligne(self.pts(pts, c, ferme), ferme);
      self.zones.forEach(function (z) { f(z, l); });
    });
  };
  Peau.prototype.forme = function (pts, s, cote) { this.chaque(pts, cote, true, function (z, l) { z.forme(l, s); }); };
  Peau.prototype.trait = function (pts, s, cote, ferme) { this.chaque(pts, cote, !!ferme, function (z, l) { z.trait(l, s); }); };
  Peau.prototype.fond = function (c, r, m) { this.zones.forEach(function (z) { z.fond(c, r, m); }); };
  /* anneau complet à la station z */
  Peau.prototype.cercle = function (z, s) { this.zones.forEach(function (q) { q.trait(ligne([[z, 0], [z, 2]]), s); }); };
  Peau.prototype.bande = function (z0, z1, s, t0, t1) {
    this.zones.forEach(function (q) { q.forme(rect(z0, t0 || 0, z1, t1 === undefined ? 1 : t1), s); q.forme(rect(z0, 2 - (t1 === undefined ? 1 : t1), z1, 2 - (t0 || 0)), s); });
  };
  /* texte sur le flanc, lettre par lettre pour suivre la courbure ; (z, y) = début du côté du nez si aligné à gauche côté gauche */
  Peau.prototype.texte = function (txt, z, y, h, o, cote) {
    var F = this.F, self = this; o = o || {};
    var pol = o.police || '700 100px Arial, Helvetica, sans-serif', c0 = this.zones[0].A.c.ctx;
    (cote ? [cote] : [1, -1]).forEach(function (c) {
      c0.save(); c0.font = pol;
      var k = h / 72 * (o.large || 1), tot = 0, l = [], i, esp = (o.espace || 0) * 72;
      for (i = 0; i < txt.length; i++) { l.push(c0.measureText(txt[i]).width + esp); tot += l[i]; }
      c0.restore();
      var pos = z - (c < 0 ? 1 : -1) * tot * k / 2, dir = c < 0 ? 1 : -1;
      for (i = 0; i < txt.length; i++) {
        var zc = pos + dir * l[i] * k / 2, yy = y + (o.pente || 0) * (zc - z), t = F.tDe(zc, yy), e = 0.05;
        var b = c > 0 ? t : 2 - t, ty = (F.tDe(zc, yy + e) - F.tDe(zc, yy - e)) / (2 * e) * (c > 0 ? 1 : -1), tz = (F.tDe(zc + e, yy + (o.pente || 0) * e) - F.tDe(zc - e, yy - (o.pente || 0) * e)) / (2 * e) * (c > 0 ? 1 : -1);
        self.zones.forEach(function (q) { q.texte(txt[i], zc, b, h, { sens: [dir, dir * tz], haut: [0, ty], c: o.c, police: pol, large: o.large, contour: o.contour, contourL: o.contourL }); });
        pos += dir * l[i] * k;
      }
    });
  };
  /* ligne de tôle : trait fin gravé, avec une rangée de rivets si riv > 0 (décalage en m le long du tour ou de z) */
  var TOLE = { c: 'rgba(20,26,36,.34)', l: 1.5, h: 70, lh: 2 }, RIVET = { c: 'rgba(20,26,36,.10)', l: 1.6, points: 8, h: 168, lh: 2 };
  Peau.prototype.tole = function (pts, cote, riv) { this.trait(pts, TOLE, cote); if (riv) this.trait(pts.map(function (p) { return p.length ? [p[0] + riv, p[1]] : { z: p.z + riv, t: p.t }; }), RIVET, cote); };
  Zone.prototype.tole = function (pts, da, db) { this.trait(ligne(pts), TOLE); if (da || db) this.trait(ligne(pts.map(function (p) { return [p[0] + (da || 0), p[1] + (db || 0)]; })), RIVET); };
  Zone.prototype.trappe = function (a0, b0, a1, b1) { this.trait(rect(a0, b0, a1, b1), TOLE); };

  /* salissures douces : dégradé radial ou traînée, en unités du modèle */
  Zone.prototype.degrade = function (a0, b0, a1, b1, arrets, chemin) {
    this.sur('c', function (c) {
      var g = c.createLinearGradient(a0, b0, a1, b1); arrets.forEach(function (k) { g.addColorStop(k[0], k[1]); });
      if (chemin) chemin(c); else c.rect(-1e3, -1e3, 2e3, 2e3);
      c.fillStyle = g; c.fill();
    });
  };
  /* grain très léger sur toute la toile : évite l'aspect plastique */
  Atlas.prototype.grain = function (force) {
    var n = 256, g = toile(n, n), im = g.ctx.createImageData(n, n), r = hasard(7), i, v, c = this.c.ctx;
    var gros = []; for (i = 0; i < 17 * 17; i++) gros.push(r());
    for (i = 0; i < n * n; i++) {
      var x = (i % n) / 16, y = Math.floor(i / n) / 16, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
      fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
      var a = gros[(yi % 16) * 16 + xi % 16], b = gros[(yi % 16) * 16 + (xi + 1) % 16], d = gros[((yi + 1) % 16) * 16 + xi % 16], e = gros[((yi + 1) % 16) * 16 + (xi + 1) % 16];
      v = mel(mel(a, b, fx), mel(d, e, fx), fy) * 0.75 + r() * 0.25;
      im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v < 0.5 ? 0 : 255; im.data[i * 4 + 3] = abs(v - 0.5) * 2 * 255 * force;
    }
    g.ctx.putImageData(im, 0, 0);
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalCompositeOperation = 'source-atop'; c.fillStyle = c.createPattern(g, 'repeat'); c.scale(2, 2); c.fillRect(0, 0, this.T, this.T); c.restore();
  };

  /* ============================================================ pièces communes */

  var POLICE = '700 100px Arial, Helvetica, sans-serif', POLICE_I = 'italic 800 100px Arial, Helvetica, sans-serif';

  /* pastilles partagées par tous les avions */
  function palette(A) {
    return {
      noir: A.pastille('noir', '#15161a', 0.85), gomme: A.pastille('gomme', '#1d1d1f', 0.92), alu: A.pastille('alu', '#c3c7cc', 0.34, 1),
      acier: A.pastille('acier', '#8b9096', 0.42, 1), chrome: A.pastille('chrome', '#e4e7ea', 0.12, 1), brule: A.pastille('brule', '#5b4a40', 0.55, 0.9),
      sombre: A.pastille('sombre', '#0c0d10', 0.95), gris: A.pastille('gris', '#5a5f66', 0.7), blanc: A.pastille('blanc', '#eef0f1', 0.35),
      cuir: A.pastille('cuir', '#7a4a2c', 0.7), tissu: A.pastille('tissu', '#3a4250', 0.95), peau: A.pastille('peau', '#c08a68', 0.75),
      cheveux: A.pastille('cheveux', '#2c2018', 0.9), habit: A.pastille('habit', '#e9eaec', 0.9), marine: A.pastille('marine', '#22304a', 0.9),
      rouge: A.pastille('rouge', '#b3221c', 0.35), orange: A.pastille('orange', '#e8641b', 0.45), jaune: A.pastille('jaune', '#f2b705', 0.4),
      verre: A.pastille('verre', '#0b1016', 0.06, 0.2), feuRouge: A.pastille('feuRouge', '#d01212', 0.15), feuVert: A.pastille('feuVert', '#0fae52', 0.15),
      optique: A.pastille('optique', '#dfe8f0', 0.08, 0.6), lame: A.pastille('lame', '#6d747c', 0.32, 0.9)
    };
  }

  /* roue : pneu arrondi, jante ; axe x ; centre c, rayon r, demi-largeur l */
  function roue(M, P, c, r, l, n) {
    n = n || 16;
    var j = r * 0.56;
    tour(M, [[-l * 0.8, j], [-l, r * 0.74], [-l * 0.78, r * 0.94], [-l * 0.3, r], [l * 0.3, r], [l * 0.78, r * 0.94], [l, r * 0.74], [l * 0.8, j]], c, [1, 0, 0], n, P.gomme);
    [1, -1].forEach(function (s) {
      tour(M, [[l * 0.8, j], [l * 0.45, j * 0.86], [l * 0.45, j * 0.4], [l * 0.75, j * 0.28], [l * 0.75, 0.001]], c, [s, 0, 0], n > 12 ? 12 : 8, P.alu, { dur: [1, 2, 3], ref: [0, 1, 0], teinte: function (i) { return i === 1 || i === 2 ? 0.55 : 1; } });
    });
  }

  /* pale d'hélice : grille vrillée le long de y, puis tournée de a autour de z ; centre c */
  function pale(M, c, a, R, r0, corde, uv, o) {
    o = o || {}; var n = o.n || 8, ca = cos(a), sa = sin(a), sens = o.sens || 1;
    grille(M, n + 1, 9, function (i, j, s) {
      var t = i / n, r = mel(r0, R, t), k = o.forme ? o.forme(t) : sqrt(max(0, 1 - Math.pow(max(0, t - 0.62) / 0.385, 2))) * mel(0.55, 1, lisse(0, 0.35, t));
      var w = corde * max(k, 0.04), ep = mel(0.2, 0.05, lisse(0, 0.5, t)) * w, vr = Math.atan2(o.pas || 0.9, r * 2 * PI / (R * 2) * 2.2 + 0.25) * sens;
      var q = j / 8 * 2 * PI, x = -cos(q) * w / 2, z = sin(q) * ep / 2 * (1 + 0.5 * cos(q));
      if (j === 8) { x = -w / 2; z = 0; }
      var X = x * cos(vr) + z * sin(vr), Z = -x * sin(vr) + z * cos(vr) - (o.fleche || 0) * t * t;
      s[0] = c[0] + X * ca - r * sa; s[1] = c[1] + X * sa + r * ca; s[2] = c[2] + Z;
    }, function (i, j, p, u, P) { uv(P, u, i / n, j <= 4 ? j / 4 : (8 - j) / 4); }, { boucle: true, inverse: true });
  }

  /* pilote : buste, bras, tête, casque audio. (x, y, z) = hauteur des yeux */
  function pilote(M, P, x, y, z, o) {
    o = o || {}; var h = o.habit || P.habit, k = o.e || 1;
    function p(a, b, c) { return [x + a * k, y + b * k, z + c * k]; }
    /* tête et cou */
    boule(M, p(0, 0.015, 0.012), [0.078 * k, 0.112 * k, 0.095 * k], P.peau, 12, 8);
    boule(M, p(0, 0.052, 0.03), [0.084 * k, 0.086 * k, 0.096 * k], P.cheveux, 12, 6);
    boule(M, p(0, -0.02, -0.088), [0.014 * k, 0.02 * k, 0.018 * k], P.peau, 6, 4);
    tube(M, [p(0, -0.09, 0.02), p(0, -0.17, 0.035)], 0.05 * k, 0.05 * k, 8, P.peau);
    /* lunettes : bandeau sombre */
    tube(M, [p(-0.074, 0.012, -0.035), p(-0.05, 0.014, -0.078), p(0, 0.016, -0.092), p(0.05, 0.014, -0.078), p(0.074, 0.012, -0.035)], 0.008 * k, 0.02 * k, 6, P.verre, { ref: [0, 1, 0] });
    /* casque : arceau, coquilles, micro */
    var arc = [], i; for (i = 0; i <= 8; i++) { var a = PI * i / 8; arc.push(p(cos(a) * 0.092, 0.01 + sin(a) * 0.135, 0.018)); }
    tube(M, arc, 0.008 * k, 0.018 * k, 6, P.noir);
    [1, -1].forEach(function (s) { tour(M, [[0, 0.001], [0, 0.036 * k], [0.02 * k, 0.04 * k], [0.034 * k, 0.03 * k], [0.036 * k, 0.001]], p(0.068 * s, 0.0, 0.018), [s, 0, 0], 10, P.gris, { eb: 1.25, dur: [1] }); });
    tube(M, [p(-0.095, -0.02, 0.0), p(-0.075, -0.055, -0.07), p(-0.025, -0.06, -0.1)], 0.004 * k, 0.004 * k, 5, P.noir);
    /* buste (fuseau vertical) */
    var bu = [[-0.14, 0.05, 0.05], [-0.17, 0.12, 0.075], [-0.2, 0.185, 0.095], [-0.27, 0.205, 0.115], [-0.4, 0.185, 0.12], [-0.55, 0.165, 0.115], [-0.66, 0.175, 0.13]];
    grille(M, bu.length, 13, function (r, c, s) {
      var q = c === 12 ? 0 : c / 12 * 2 * PI, b = bu[r]; s[0] = x + cos(q) * b[1] * k; s[1] = y + b[0] * k; s[2] = z + (0.04 + sin(q) * b[2]) * k;
    }, function (r, c, q, u, Q) { h(Q, u); }, { boucle: true });
    /* bras vers les commandes, cuisses */
    var m = o.mains || [[-0.12, -0.42, -0.42], [0.12, -0.42, -0.42]];
    [-1, 1].forEach(function (s, j) {
      tube(M, [p(0.185 * s, -0.21, 0.04), p(0.23 * s, -0.34, -0.02), p(0.215 * s, -0.44, -0.12)], [0.055 * k, 0.05 * k, 0.045 * k], [0.055 * k, 0.05 * k, 0.045 * k], 8, h);
      tube(M, [p(0.215 * s, -0.44, -0.11), p(mel(0.2 * s, m[j][0], 0.5), mel(-0.44, m[j][1], 0.5), mel(-0.12, m[j][2], 0.5)), p(m[j][0], m[j][1], m[j][2])], [0.044 * k, 0.038 * k, 0.03 * k], [0.044 * k, 0.038 * k, 0.03 * k], 8, o.manche || P.peau);
      boule(M, p(m[j][0], m[j][1], m[j][2] - 0.02), [0.035 * k, 0.04 * k, 0.045 * k], P.peau, 7, 5);
      if (!o.sansJambes) tube(M, [p(0.09 * s, -0.68, 0.0), p(0.12 * s, -0.63, -0.42)], [0.085 * k, 0.07 * k], [0.085 * k, 0.07 * k], 8, o.pantalon || P.marine);
    });
  }

  /* siège : assise et dossier capitonnés */
  function siege(M, P, x, y, z, l, h, uv) {
    boite(M, [x, y, z], [l, 0.12, 0.46], uv, { e: 0.92 });
    var X = [1, 0, 0], Y = norme([0, 1, 0.16]);
    boite(M, [x, y + h / 2 + 0.03, z + 0.24 + h * 0.08], [l * 0.96, h, 0.1], uv, { X: X, Y: Y, e: 0.9, ez: 0.8 });
    boite(M, [x, y + h + 0.13, z + 0.24 + h * 0.17], [l * 0.5, 0.17, 0.08], uv, { X: X, Y: Y, e: 0.85 });
  }

  /* prise d'air ovale : lèvre arrondie peinte (zone Z), fond noir ; c = centre de la lèvre, ouverte vers l'avant */
  function prise(M, P, Z, c, r, ea, eb, n) {
    var k = r / 0.1;
    tour(M, [[0.02 * k, r * 0.86], [0.008 * k, r * 0.92], [0, r], [0.006 * k, r * 1.1], [0.03 * k, r * 1.2], [0.12 * k, r * 1.26]], c, [0, 0, 1], n,
      function (Q, u, i) { if (i > 0.5) Z.uv(0.7, 0.5, u); else P.noir(Q, u); }, { ea: ea, eb: eb });
    tour(M, [[0.02 * k, 0.001], [0.018 * k, r * 0.88]], c, [0, 0, 1], n, P.sombre, { ea: ea, eb: eb });
  }

  /* carénage de roue en goutte d'eau, posé en (x, y, z) ; L longueur, l demi-largeur, h demi-hauteur ; peint dans la zone Z (a = z local, b = tour) */
  function goutte(L, l, h, n) {
    var a = -L * 0.4;
    return new Fuseau([
      { z: a, b: -h * 0.06, h: h * 0.1, l: l * 0.05, m: 0.02 * h, eb: 2.3, eh: 2.2 }, { z: a + L * 0.03, b: -h * 0.4, h: h * 0.42, l: l * 0.42 }, { z: a + L * 0.09, b: -h * 0.62, h: h * 0.68, l: l * 0.7 },
      { z: a + L * 0.2, b: -h * 0.82, h: h * 0.93, l: l * 0.95 }, { z: a + L * 0.36, b: -h * 0.86, h: h, l: l }, { z: a + L * 0.55, b: -h * 0.72, h: h * 0.86, l: l * 0.86 },
      { z: a + L * 0.78, b: -h * 0.36, h: h * 0.5, l: l * 0.46 }, { z: a + L, b: -h * 0.02, h: h * 0.08, l: l * 0.04 }], n || 6);
  }

  /* petites antennes, sondes : lame profilée */
  function lame(M, x, y, z, h, c, uv, o) {
    o = o || {}; var st = [{ x: x, y: y, z: z, c: c, ep: 0.12, r: 90 }, { x: x, y: y + h, z: z + (o.fleche || 0.3) * abs(h), c: c * (o.bout || 0.55), ep: 0.1, r: 90 }];
    var a = new Aile(st, { nc: 4, uv: function (f, X, Y, Z, u) { uv(null, u); }, bout: 0.01 }); a.construire(M);
  }

  /* emblème de la Cigale (dessin original) : corps trapu, yeux écartés, deux grandes ailes nervurées en toit ; carré de côté 1 centré en 0 */
  function cigaleDessin(c, corps, ailes, nerf) {
    c.lineJoin = 'round'; c.lineCap = 'round';
    [1, -1].forEach(function (s) {
      c.beginPath(); c.moveTo(s * 0.02, -0.2); c.bezierCurveTo(s * 0.3, -0.24, s * 0.5, 0.1, s * 0.4, 0.5); c.bezierCurveTo(s * 0.24, 0.46, s * 0.06, 0.26, s * 0.02, 0.02); c.closePath();
      c.fillStyle = ailes; c.fill(); c.strokeStyle = nerf; c.lineWidth = 0.022; c.stroke();
      c.beginPath(); c.moveTo(s * 0.06, -0.14); c.quadraticCurveTo(s * 0.3, 0.0, s * 0.37, 0.44); c.moveTo(s * 0.06, -0.06); c.quadraticCurveTo(s * 0.2, 0.12, s * 0.28, 0.4); c.moveTo(s * 0.19, 0.02); c.lineTo(s * 0.4, 0.12); c.lineWidth = 0.016; c.stroke();
    });
    c.fillStyle = corps;
    c.beginPath(); c.ellipse(0, -0.33, 0.13, 0.08, 0, 0, 2 * PI); c.fill();
    c.beginPath(); c.ellipse(0, -0.18, 0.12, 0.13, 0, 0, 2 * PI); c.fill();
    c.beginPath(); c.moveTo(-0.1, -0.12); c.bezierCurveTo(-0.11, 0.12, -0.05, 0.3, 0, 0.36); c.bezierCurveTo(0.05, 0.3, 0.11, 0.12, 0.1, -0.12); c.closePath(); c.fill();
    [1, -1].forEach(function (s) { c.beginPath(); c.arc(s * 0.135, -0.36, 0.045, 0, 2 * PI); c.fill(); });
  }
  /* emblème du Pélican : l'oiseau en vol, bec chargé, tourné vers le nez (a croissant = vers la queue) */
  function pelicanDessin(c, corps, bec) {
    c.beginPath(); c.moveTo(-0.5, -0.1); c.bezierCurveTo(-0.42, 0.04, -0.3, 0.14, -0.19, 0.03); c.lineTo(-0.2, -0.13); c.closePath(); c.fillStyle = bec; c.fill();
    c.beginPath(); c.moveTo(-0.24, -0.15); c.bezierCurveTo(-0.22, -0.27, -0.06, -0.26, -0.05, -0.12); c.bezierCurveTo(-0.04, 0.0, 0.02, 0.04, 0.12, 0.05); c.lineTo(0.48, 0.1); c.lineTo(0.4, 0.17); c.lineTo(0.5, 0.24);
    c.bezierCurveTo(0.3, 0.32, 0.0, 0.36, -0.1, 0.18); c.bezierCurveTo(-0.15, 0.08, -0.12, -0.02, -0.17, -0.06); c.closePath(); c.fillStyle = corps; c.fill();
    c.beginPath(); c.moveTo(-0.05, 0.1); c.bezierCurveTo(0.0, -0.2, 0.14, -0.42, 0.46, -0.5); c.bezierCurveTo(0.42, -0.4, 0.4, -0.36, 0.4, -0.34); c.bezierCurveTo(0.42, -0.32, 0.36, -0.22, 0.34, -0.2); c.bezierCurveTo(0.36, -0.16, 0.28, -0.08, 0.26, -0.06); c.bezierCurveTo(0.26, 0.02, 0.2, 0.08, 0.16, 0.12); c.closePath(); c.fill();
  }
  /* emblème de la Comète : noyau et traînes, tête vers le nez */
  function cometeDessin(c, tete, traine) {
    for (var i = 0; i < 5; i++) { var y = (i - 2) * 0.115, l = [0.55, 0.85, 1.15, 0.8, 0.5][i]; c.beginPath(); c.moveTo(-0.28, y * 0.5); c.quadraticCurveTo(0.2, y * 1.05 - 0.02, -0.28 + l, y * 1.9 - 0.12 * l); c.quadraticCurveTo(0.2, y * 1.05 + 0.05, -0.28, y * 0.5 + 0.06); c.closePath(); c.fillStyle = traine; c.fill(); }
    c.beginPath(); c.arc(-0.3, 0.02, 0.17, 0, 7); c.fillStyle = tete; c.fill();
  }
  /* secteurs alternés rayonnant d'un point */
  function rayons(cx, cy, n, a0, a1, R, r0) {
    return function (c) { for (var i = 0; i < n; i++) { var a = mel(a0, a1, i / n), b = mel(a0, a1, (i + 0.5) / n); c.moveTo(cx + cos(a) * (r0 || 0), cy + sin(a) * (r0 || 0)); c.lineTo(cx + cos(a) * R, cy + sin(a) * R); c.lineTo(cx + cos(b) * R, cy + sin(b) * R); c.lineTo(cx + cos(b) * (r0 || 0), cy + sin(b) * (r0 || 0)); c.closePath(); } };
  }

  /* ============================================================ CIGALE — monomoteur léger à aile haute */

  var FICHES = {};

  FICHES.cigale = {
    nom: 'Cigale', immat: 'GG-CIG',
    livrees: [
      { nom: 'Lavande', fond: '#f3f1ea', a: '#5b4a9e', b: '#8f7fd0', c: '#e8a33a', immat: '#40347a' },
      { nom: 'Garrigue', fond: '#f6efe0', a: '#2f6b4f', b: '#6fa36a', c: '#e2622b', immat: '#1f4a37' },
      { nom: 'Grand large', fond: '#f2f5f7', a: '#0f3f6e', b: '#2f8fc4', c: '#e0382f', immat: '#0f3f6e' }
    ],
    racle: [[0, -0.62, -0.6]],
    roues: [{ x: 0, y: -1.28, z: -1.28, rayon: 0.18 }, { x: -1.27, y: -1.28, z: 0.36, rayon: 0.21 }, { x: 1.27, y: -1.28, z: 0.36, rayon: 0.21 }],
    ombre: [1.0, -2.1, 3.4],
    camera: { pilote: { x: -0.28, y: 0.47, z: 0.10, fov: 62, tangage: -1.2 }, poursuite: { recul: 15, haut: 3.6 }, aile: { x: -4.3, y: 1.35, z: 3.6, vers: { x: 0.6, y: 0.1, z: -3 } }, tour: { x: 20, y: 3, z: -42, fov: 28 } },
    cache: function (x, y, z) { return y > 0.45 && abs(x) < 0.56; },
    construire: function (K) {
      var M = K.M, A = K.A, P = K.P, S = K.S, eco = K.eco, R = K.roues, L;
      var F = new Fuseau([
        { z: -2.135, b: -0.235, h: 0.115, l: 0.175, m: -0.06, eb: 2.1, eh: 2.1 }, { z: -2.125, b: -0.365, h: 0.14, l: 0.33, eb: 2.4, eh: 2.5 }, { z: -2.095, b: -0.42, h: 0.168, l: 0.385, eb: 2.6, eh: 2.6 },
        { z: -2.0, b: -0.465, h: 0.2, l: 0.425, eb: 2.6, eh: 2.6 }, { z: -1.7, b: -0.505, h: 0.238, l: 0.462, m: -0.06 }, { z: -1.2, b: -0.55, h: 0.29, l: 0.50, m: -0.05, eb: 2.7, eh: 2.5 },
        { z: -0.86, b: -0.585, h: 0.345, l: 0.53, m: -0.04, eb: 2.9, eh: 2.7 }, { z: -0.6, b: -0.6, h: 0.505, l: 0.55, m: -0.02, eh: 2.75 }, { z: -0.32, b: -0.612, h: 0.655, l: 0.565, m: 0, eb: 3, eh: 2.9 },
        { z: 0.1, b: -0.615, h: 0.69, l: 0.575, m: 0, eh: 3 }, { z: 0.8, b: -0.6, h: 0.685, l: 0.565, eh: 2.9 }, { z: 1.2, b: -0.575, h: 0.635, l: 0.53, m: 0.01, eb: 2.8, eh: 2.7 },
        { z: 1.8, b: -0.51, h: 0.475, l: 0.44, m: 0.02, eb: 2.5, eh: 2.4 }, { z: 2.6, b: -0.395, h: 0.365, l: 0.325, m: 0.04, eb: 2.3, eh: 2.2 }, { z: 3.6, b: -0.23, h: 0.30, l: 0.215, m: 0.07 },
        { z: 4.6, b: -0.06, h: 0.245, l: 0.125, m: 0.1 }, { z: 5.35, b: 0.06, h: 0.2, l: 0.06, m: 0.13 }, { z: 5.62, b: 0.115, h: 0.165, l: 0.018, m: 0.14 }
      ], eco ? 18 : 26);      // capot sous les yeux du pilote ; multiples de 9 et 13 : la découpe des vitres (t < 0,46) ne bouge pas
      var zF = A.zone(8, 8, 2032, 800, -2.14, 5.86, 0, 2), peau = new Peau(F, [zF]);
      var zD = A.zone(8, 824, 2032, 296, -5.72, 5.72, -0.62, 1.05), zB = A.zone(8, 1132, 2032, 296, -5.72, 5.72, -0.62, 1.05);
      var zH = A.zone(8, 1440, 660, 300, -1.85, 1.85, 4.45, 6.0), zV = A.zone(680, 1440, 560, 330, 2.85, 6.0, 1.68, 0.0);
      var zG = A.zone(1250, 1440, 330, 190, -0.42, 0.62, 0, 2), zP = A.zone(1250, 1640, 330, 60, 0, 1, 0, 1), zC = A.zone(1250, 1710, 200, 60, 0, 1, 0, 1);

      /* --- fuselage : capot visible du poste de pilotage, puis le reste --- */
      var zsA = [-2.135, -2.133, -2.125, -2.112, -2.095, -2.06, -2.0, -1.88, -1.7, -1.45, -1.2, -1.02, -0.86];
      var zsB = eco ? rangs([[-0.86, 3], [-0.32, 3], [0.8, 2], [1.2, 3], [2.6, 3], [4.6, 2], [5.62, 1]].map(function (k, i, t) { return i ? [k[0], t[i - 1][1]] : k; })) :
        [-0.86, -0.73, -0.6, -0.46, -0.32, -0.12, 0.1, 0.45, 0.8, 1, 1.2, 1.5, 1.8, 2.2, 2.6, 3.1, 3.6, 4.1, 4.6, 5.0, 5.35, 5.55, 5.62];
      M.liste = 0; F.peau(M, zsA, peau.uv());
      M.liste = 1; F.peau(M, zsB, peau.uv());
      F.peau(K.V, [-0.86, -0.73, -0.6, -0.46, -0.32, -0.1, 0.1, 0.45, 0.8, 1, 1.2, 1.5, 1.85], function (z, t, c, u) { u[0] = t; u[1] = z; }, { creux: 0.01, sauf: function (a, b, t) { return t < 0.46; } });

      /* entrées d'air, cône, hélice, échappement */
      M.liste = 0;
      [[0.27, -0.035, 1.05, 0.74, 0.1], [-0.27, -0.035, 1.05, 0.74, 0.1], [0, -0.325, 1.9, 0.52, 0.082]].forEach(function (e) {
        prise(M, P, zC, [e[0], e[1], -2.148], e[4], e[2], e[3], eco ? 12 : 16);
      });
      var cz = -2.14, cy = -0.06;
      M.os = K.helice = S.ajoute('helice', 0, [0, cy, cz], [0, 0, 1]);
      tour(M, [[-0.33, 0.001], [-0.325, 0.022], [-0.3, 0.054], [-0.25, 0.092], [-0.18, 0.13], [-0.09, 0.158], [0, 0.168], [0.012, 0.16], [0.014, 0.05]], [0, cy, cz], [0, 0, 1], 18, function (Q, u, i) { zC.uv(i / 8, 0.5, u); }, { dur: [6] });
      M.os = K.pales = S.ajoute('pales', 'helice', [0, cy, cz], [0, 0, 1]);
      for (var k = 0; k < 3; k++) pale(M, [0, cy, cz - 0.075], k * 2 * PI / 3, 0.965, 0.13, 0.17, function (Q, u, t, w) { zP.uv(t, w, u); }, { n: eco ? 6 : 9 });
      M.os = 0;
      tube(M, [[0.2, -0.46, -1.35], [0.2, -0.58, -1.28], [0.2, -0.64, -1.12]], 0.032, 0.032, 9, P.brule);
      tube(M, [[0.2, -0.63, -1.14], [0.2, -0.6, -1.22]], 0.026, 0.026, 8, P.sombre);

      /* --- voilure --- */
      var uvA = function (f, x, y, z, u) { (f > 0 ? zD : zB).uv(x, z, u); };
      var OS = function (n, par) { return [S.ajoute(n + 'D', par), S.ajoute(n + 'G', par)]; };
      var ail = { de: 3.02, a: 5.0, s: 0.75, os: OS('aileron') }, vol = { de: 0.62, a: 2.98, s: 0.71, os: OS('volet') };
      paire(M, [{ x: 0, y: 0.668, z: -0.43, c: 1.5, v: 1.6, ep: 0.135, cb: 0.024 }, { x: 0.56, y: 0.67 }, { x: 0.62, y: 0.672 }, { x: 0.92, y: 0.681 }, { x: 2.98, y: 0.742, z: -0.42, c: 1.47 }, { x: 5.02, y: 0.802, z: -0.24, c: 1.13, v: 0.2, ep: 0.12, r: 1.5 },
        { x: 5.2, y: 0.82, z: -0.19, c: 1.05, r: 12, ep: 0.115 }, { x: 5.36, y: 0.878, z: -0.1, c: 0.9, r: 30, ep: 0.105 }, { x: 5.47, y: 0.975, z: 0.04, c: 0.7, r: 52, ep: 0.1 }],
      { nc: eco ? 7 : 12, gouvernes: [vol, ail], uv: uvA, bout: 0.05 }, function (a, c) {
        S.charniere(ail.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(ail) : a.charniere(ail).reverse());
        S.charniere(vol.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(vol, -0.03) : a.charniere(vol, -0.03).reverse());
        /* mât de voilure, compas d'attache */
        tube(M, [[0.5 * c, -0.5, 0.06], [1.7 * c, 0.09, 0.05], [2.86 * c, 0.665, 0.04]], [0.026, 0.026, 0.024], [0.068, 0.065, 0.06], 8, P.blanc);
        tube(M, [[0.46 * c, -0.52, 0.06], [0.58 * c, -0.46, 0.06]], [0.05, 0.03], [0.1, 0.08], 8, P.blanc);
        tube(M, [[2.74 * c, 0.61, 0.04], [2.9 * c, 0.7, 0.04]], [0.03, 0.045], [0.075, 0.11], 8, P.blanc);
      });
      /* phares dans le bord d'attaque gauche */
      boule(M, [-3.3, 0.768, -0.405], [0.1, 0.05, 0.03], P.optique, 10, 6); boule(M, [-3.55, 0.774, -0.385], [0.1, 0.05, 0.03], P.optique, 10, 6);
      M.liste = 1;

      /* --- empennage --- */
      var pro = { sym: 1, de: 0.12, a: 1.62, s: 0.56, os: OS('profondeur') }, dir = { sym: 1, de: 0.02, a: 1.34, s: 0.62, os: S.ajoute('direction') };
      paire(M, [{ x: 0, y: 0.15, z: 4.62, c: 1.02, ep: 0.1, cb: -0.005 }, { x: 0.12 }, { x: 1.62, z: 4.92, c: 0.66 }, { x: 1.74, z: 5.0, c: 0.54 }], { nc: eco ? 5 : 8, gouvernes: [pro], uv: function (f, x, y, z, u) { zH.uv(x, z, u); }, bout: 0.05 },
        function (a, c) { S.charniere(pro.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(pro) : a.charniere(pro).reverse()); });
      var uvV = function (f, x, y, z, u) { zV.uv(z, y, u); };
      L = new Aile([{ y: 0.12, z: 4.12, c: 1.5, ep: 0.1, r: 90 }, { y: 0.14 }, { y: 1.46, z: 4.96, c: 0.8 }, { y: 1.55, z: 5.05, c: 0.68 }], { nc: eco ? 5 : 8, gouvernes: [dir], uv: uvV, bout: 0.06 });
      L.construire(M); S.charniere(dir.os, L.charniere(dir));
      new Aile([{ y: 0.2, z: 2.95, c: 1.9, ep: 0.05, r: 90 }, { y: 0.33, z: 3.5, c: 1.35, ep: 0.055 }, { y: 0.45, z: 3.92, c: 0.95, ep: 0.06 }, { y: 0.6, z: 4.28, c: 0.6, ep: 0.08 }, { y: 0.78, z: 4.52, c: 0.35, ep: 0.1 }], { nc: 6, uv: uvV }).construire(M);
      /* antennes, sonde, plots de feux */
      lame(M, 0, 0.62, 1.32, 0.3, 0.16, P.blanc); lame(M, 0, -0.5, 1.9, -0.18, 0.14, P.noir); boule(M, [0, 1.6, 5.42], [0.035, 0.05, 0.07], P.rouge, 8, 5);
      tube(M, [[-3.9, 0.7, 0.12], [-3.9, 0.62, 0.1], [-3.9, 0.62, -0.18]], 0.009, 0.009, 5, P.alu);

      /* --- train tricycle caréné --- */
      M.liste = 0;
      var gt = goutte(1.0, 0.118, 0.205, eco ? 5 : 7), zsG = pointe(-0.4, -0.16, 4).concat([0, 0.18, 0.36, 0.52, 0.6]);
      K.train = [];
      R.forEach(function (w, i) {
        var av = i === 0, c = w.x < 0 ? -1 : 1, y = w.y + w.rayon, j = S.ajoute('jambe' + i, 0, [w.x, y, w.z], [0, 1, 0]), rx;
        if (av) {
          tube(M, [[0, -0.42, w.z + 0.16], [0, -0.72, w.z + 0.05]], 0.034, 0.034, 9, P.blanc);
          M.os = j;
          tube(M, [[0, -0.6, w.z + 0.1], [0, y + 0.1, w.z + 0.01]], 0.024, 0.024, 8, P.chrome);
          tube(M, [[0, y + 0.22, w.z + 0.03], [0.075, y + 0.1, w.z], [0.085, y, w.z]], 0.014, 0.03, 6, P.blanc); tube(M, [[0, y + 0.22, w.z + 0.03], [-0.075, y + 0.1, w.z], [-0.085, y, w.z]], 0.014, 0.03, 6, P.blanc);
        } else {
          M.os = j;
          tube(M, [[0.3 * c, -0.555, w.z - 0.06], [0.52 * c, -0.63, w.z - 0.05], [0.8 * c, -0.77, w.z - 0.02], [abs(w.x) * c * 0.94, y + 0.12, w.z]], [0.026, 0.024, 0.02, 0.018], [0.1, 0.085, 0.07, 0.055], 8, P.blanc);
        }
        gt.peau(M, zsG, function (z, t, s, u) { zG.uv(z, s > 0 ? t : 2 - t, u); }, { x: w.x, y: y + 0.055, dz: w.z });
        M.os = rx = S.ajoute('roue' + i, j, [w.x, y, w.z], [1, 0, 0]);
        roue(M, P, [w.x, y, w.z], w.rayon, 0.066, eco ? 12 : 16);
        M.os = 0;
        K.train.push({ jambe: j, roue: rx, rayon: w.rayon, orientable: av });
      });
      /* marchepieds */
      M.liste = 1;
      [1, -1].forEach(function (c) { tube(M, [[0.5 * c, -0.45, -0.3], [0.62 * c, -0.72, -0.28], [0.72 * c, -0.74, -0.28]], 0.012, 0.025, 5, P.noir); });

      /* --- cabine --- */
      boite(M, [0, -0.05, -0.68], [0.94, 0.52, 0.2], P.noir, { e: 0.8 });
      siege(M, P, -0.27, -0.26, 0.2, 0.44, 0.52, P.cuir); siege(M, P, 0.27, -0.26, 0.2, 0.44, 0.52, P.cuir);
      boite(M, [0, -0.22, 1.05], [0.95, 0.14, 0.44], P.cuir); boite(M, [0, 0.06, 1.3], [0.92, 0.52, 0.1], P.cuir, { Y: norme([0, 1, 0.2]) });
      boite(M, [0, -0.42, 0.4], [0.86, 0.04, 2.0], P.gris);
      if (!eco) pilote(M, P, -0.27, 0.40, 0.12, { habit: P.habit });

      K.gouvernes = [
        { os: ail.os[0], de: 'aileron', k: -20 * RAD }, { os: ail.os[1], de: 'aileron', k: 20 * RAD }, { os: vol.os[0], de: 'volets', k: 38 * RAD, tz: 0.06, ty: -0.02 }, { os: vol.os[1], de: 'volets', k: 38 * RAD, tz: 0.06, ty: -0.02 },
        { os: pro.os[0], de: 'profondeur', k: -26 * RAD }, { os: pro.os[1], de: 'profondeur', k: -26 * RAD }, { os: dir.os, de: 'direction', k: 26 * RAD }];
      K.helices = [{ os: K.helice, pales: K.pales, x: 0, y: cy, z: cz - 0.085, R: 0.965, r0: 0.155, n: 3, sens: -1 }];
      K.feux = [{ x: -5.5, y: 1.0, z: 0.1, t: 'rouge' }, { x: 5.5, y: 1.0, z: 0.1, t: 'vert' }, { x: 0, y: 0.17, z: 5.72, t: 'blanc' }, { x: 0, y: 1.68, z: 5.42, t: 'balise' },
        { x: -5.5, y: 1.0, z: 0.34, t: 'eclat' }, { x: 5.5, y: 1.0, z: 0.34, t: 'eclat' }, { x: -3.42, y: 0.77, z: -0.46, t: 'phare' }];
      K.phare = { x: -3.42, y: 0.77, z: -0.46, pente: -7 };
      K.traine = [{ x: 0, y: -0.1, z: 5.6 }];

      /* --- peinture --- */
      return function (L) {
        peau.fond(L.fond, 0.3, 0); [zD, zB, zH, zV, zG].forEach(function (z) { z.fond(L.fond, 0.3, 0); });
        /* flancs : grande vague qui part du capot et monte vers la dérive */
        var v1 = doux([[-2.2, -0.12], [-1.2, -0.2], [0, -0.2], [1.4, -0.1], [2.8, 0.06], [4.2, 0.3], [5.9, 0.7]], 8), v2 = doux([[5.9, -0.02], [4.4, -0.06], [3, -0.16], [1.4, -0.34], [0, -0.42], [-1.2, -0.42], [-2.2, -0.35]], 8);
        peau.forme(v1.concat(v2), { c: L.a });
        peau.forme(doux([[-2.2, -0.35], [-1.2, -0.42], [0, -0.42], [1.4, -0.34], [3, -0.16], [4.4, -0.06], [5.9, -0.02]], 8).concat(doux([[5.9, -0.14], [4.4, -0.13], [3, -0.24], [1.4, -0.42], [0, -0.5], [-1.2, -0.49], [-2.2, -0.42]], 8)), { c: L.b });
        peau.trait(doux([[-2.2, -0.075], [-1.2, -0.155], [0, -0.155], [1.4, -0.055], [2.8, 0.105], [4.2, 0.35], [5.0, 0.5]], 8), { c: L.c, l: 5 });
        /* voilure : bouts colorés, liseré */
        [zD, zB].forEach(function (z) {
          [1, -1].forEach(function (c) {
            z.forme(ligne([[4.55 * c, -1], [6 * c, -1], [6 * c, 2], [3.95 * c, 2]], true), { c: L.a }); z.forme(ligne([[4.35 * c, -1], [4.47 * c, -1], [3.87 * c, 2], [3.75 * c, 2]], true), { c: L.b });
            z.trait(ligne([[4.28 * c, -1], [3.68 * c, 2]]), { c: L.c, l: 4 });
          });
        });
        zB.texte('GG-CIG', -2.3, 0.33, 0.62, { sens: [-1, 0], haut: [0, -1], c: L.immat });
        [1, -1].forEach(function (c) { zH.forme(ligne([[1.45 * c, 4], [2 * c, 4], [2 * c, 7], [1.2 * c, 7]], true), { c: L.a }); zH.trait(ligne([[1.38 * c, 4], [1.13 * c, 7]]), { c: L.c, l: 4 }); });
        /* dérive */
        zV.forme(ligne(doux([[2.6, 0.18], [4.0, 0.5], [5.0, 1.05], [6.2, 1.55]], 8).concat([[6.2, 3], [2, 3]]), true), { c: L.fond });
        zV.forme(ligne(doux([[2.7, 0.1], [3.9, 0.36], [4.9, 0.52], [6.2, 0.62]], 8).concat([[6.2, 1.9], [2.7, 1.9]]), true), { c: L.a });
        zV.forme(ligne(doux([[4.2, 0.4], [4.95, 0.62], [6.2, 0.74]], 8).concat(doux([[6.2, 0.62], [4.9, 0.52], [3.9, 0.36]], 8)), true), { c: L.b });
        zV.sur('c', function (c) { c.translate(5.18, 1.05); c.scale(0.62, -0.62); c.rotate(-0.25); cigaleDessin(c, L.fond, L.c, L.a); });
        zG.forme(rect(-1, 0.72, 1, 1.28), { c: L.a }); zG.trait(ligne([[-1, 0.72], [1, 0.72]]), { c: L.c, l: 4 }); zG.trait(ligne([[-1, 1.28], [1, 1.28]]), { c: L.c, l: 4 });
        /* cône et pales */
        zC.fond(L.fond, 0.16, 0.0); zC.forme(rect(0, 0, 0.42, 1), { c: L.a }); zC.forme(rect(0.42, 0, 0.5, 1), { c: L.c });
        zP.fond('#22252a', 0.5, 0); zP.forme(rect(0.9, 0, 1, 1), { c: '#f0f0f0' }); zP.forme(rect(0.93, 0, 0.965, 1), { c: '#d23a2e' }); zP.forme(rect(0, 0, 1, 0.1), { c: '#8a8f96', r: 0.35, m: 0.9 });

        /* structure : lignes de tôle, rivets, portes */
        [-1.13, 1.95, 2.75, 3.55, 4.3].forEach(function (z) { peau.cercle(z, TOLE); peau.cercle(z + 0.028, RIVET); peau.cercle(z - 0.028, RIVET); });
        [0.13, 0.34, 0.62, 0.8].forEach(function (t) { peau.trait([{ z: 1.95, t: t }, { z: 5.3, t: t }], RIVET); });
        peau.trait([[-2.0, -0.05], [-1.13, -0.05]], TOLE); peau.trait([{ z: -1.75, t: 0.8 }, { z: -1.4, t: 0.8 }, { z: -1.4, t: 0.93 }, { z: -1.75, t: 0.93 }], TOLE, 1, true);
        [-1.95, -1.7, -1.45, -1.2].forEach(function (z) { peau.trait([[z, -0.03], [z + 0.03, -0.03]], { c: 'rgba(60,66,76,.8)', l: 5, h: 150 }); });
        peau.cercle(-0.9, RIVET);
        [-3.02, -2.98, -1.9, -0.62, 0.62, 1.9, 2.98, 3.02, 5.0, -5.0].forEach(function (x) { [zD, zB].forEach(function (z) { z.tole([[x, -1], [x, 2]]); }); });
        [zD, zB].forEach(function (z) {
          for (var x = 0.95; x < 5; x += 0.31) [1, -1].forEach(function (c) { z.trait(ligne([[x * c, -0.4], [x * c, 0.62]]), RIVET); });
          [1, -1].forEach(function (c) { z.tole([[0.6 * c, -0.15], [5.05 * c, -0.02]], 0, 0.02); z.trait(ligne([[0.6 * c, 0.42], [5.05 * c, 0.44]]), RIVET); });
        });
        zD.trappe(1.5, 0.05, 1.68, 0.2); zD.trappe(-1.5, 0.05, -1.68, 0.2);
        [[1.6, 0.13], [-1.6, 0.13]].forEach(function (p) { zD.forme(function (c) { c.arc(p[0], p[1], 0.05, 0, 7); }, { c: '#c9ccd0', r: 0.3, m: 1, h: 160 }); });
        [zH].forEach(function (z) { for (var x = 0.3; x < 1.6; x += 0.26) [1, -1].forEach(function (c) { z.trait(ligne([[x * c, 4.6], [x * c, 5.9]]), RIVET); }); });
        zV.trait(ligne([[4.4, 0.55], [5.5, 0.55]]), RIVET); zV.trait(ligne([[4.6, 0.95], [5.7, 0.95]]), RIVET); zV.trait(ligne([[4.9, 1.3], [5.8, 1.3]]), RIVET);
        /* salissures : gaz d'échappement sous le ventre, ombre sous l'aile */
        zF.degrade(-1.3, 0, 2.6, 0, [[0, 'rgba(40,32,28,.42)'], [0.4, 'rgba(50,42,36,.18)'], [1, 'rgba(50,42,36,0)']], rect(-1.2, 0.02, 2.6, 0.24));
        zF.degrade(0, 1, 0, 0.84, [[0, 'rgba(10,14,24,.45)'], [1, 'rgba(10,14,24,0)']], rect(-0.42, 0.84, 1.08, 1)); zF.degrade(0, 1, 0, 1.16, [[0, 'rgba(10,14,24,.45)'], [1, 'rgba(10,14,24,0)']], rect(-0.42, 1, 1.08, 1.16));
        peau.texte('GG-CIG', 3.1, 0.13, 0.27, { c: L.immat, police: POLICE_I });
        peau.texte('CIGALE', -1.62, 0.09, 0.115, { c: L.immat, police: POLICE_I, espace: 0.12 });

        /* vitrages : joint sombre puis découpe */
        var pare = [{ z: -0.835, t: 1 }, { z: -0.825, t: 0.9 }, { z: -0.79, t: 0.8 }, { z: -0.72, t: 0.735 }, { z: -0.66, t: 0.715 }, { z: -0.56, t: 0.755 }, { z: -0.43, t: 0.81 }, { z: -0.35, t: 0.86 }, { z: -0.34, t: 1 }];
        var av = doux([[-0.52, 0.12], [-0.05, 0.095], [0.5, 0.1], [0.62, 0.16], [0.63, 0.42], [0.55, 0.5], [0.1, 0.515], [-0.22, 0.5], [-0.4, 0.33]], 5, true);
        var ar = doux([[0.74, 0.13], [1.1, 0.14], [1.5, 0.2], [1.74, 0.29], [1.55, 0.38], [1.25, 0.45], [0.85, 0.49], [0.745, 0.42]], 5, true);
        var lun = [{ z: 1.16, t: 1 }, { z: 1.17, t: 0.88 }, { z: 1.27, t: 0.845 }, { z: 1.52, t: 0.875 }, { z: 1.72, t: 0.92 }, { z: 1.78, t: 1 }];
        peau.trait([[-0.6, 0.06], [-0.48, -0.42], [0.55, -0.44], [0.69, -0.36], [0.69, 0.5]], TOLE); peau.trait([[0.42, -0.02], [0.58, -0.02]], { c: '#9aa0a6', l: 6, h: 170, r: 0.3, m: 1 });
        [pare, av, ar, lun].forEach(function (p) { peau.trait(p, { c: '#1a1c20', l: 9, h: 100, r: 0.6 }, 0, p === av || p === ar); });
        [pare, av, ar, lun].forEach(function (p) { peau.forme(p, { trou: true }); });
      };
    }
  };

  /* ============================================================ MISTRAL — voltige, aile basse, verrière bulle, train classique */

  FICHES.mistral = {
    nom: 'Mistral', immat: 'GG-MIS', fumee: '#f5f7fb',
    livrees: [
      { nom: 'Soleil levant', fond: '#f6f3ec', a: '#c41f2b', b: '#f07c1e', c: '#ffc52e', d: '#171b26' },
      { nom: 'Nuit d’été', fond: '#eef3f8', a: '#132a63', b: '#1f7fd1', c: '#ffd34d', d: '#0d1530' },
      { nom: 'Carnaval', fond: '#fbf6ee', a: '#7a1fa0', b: '#ff4f7b', c: '#2fd0b5', d: '#241034' }
    ],
    racle: [[0, -0.72, -0.8]],
    roues: [{ x: -0.95, y: -1.2, z: -0.52, rayon: 0.19 }, { x: 0.95, y: -1.2, z: -0.52, rayon: 0.19 }, { x: 0, y: -0.42, z: 3.95, rayon: 0.08 }],
    ombre: [0.8, -2.0, 3.0],
    camera: { pilote: { x: 0, y: 0.65, z: 0.12, fov: 62, tangage: -2 }, poursuite: { recul: 13, haut: 2.9 }, aile: { x: -3.1, y: 0.75, z: 3.0, vers: { x: 0.5, y: 0.2, z: -3 } }, tour: { x: 19, y: 3, z: -44, fov: 28 } },
    cache: function (x, y, z) { return z > -0.62 && abs(x) < 0.62; },
    construire: function (K) {
      var M = K.M, V = K.V, A = K.A, P = K.P, S = K.S, eco = K.eco, R = K.roues, L;
      var F = new Fuseau([
        { z: -2.13, b: -0.18, h: 0.18, l: 0.19, m: 0, eb: 2.1, eh: 2.1 }, { z: -2.12, b: -0.35, h: 0.245, l: 0.32, eb: 2.4, eh: 2.4 }, { z: -2.08, b: -0.42, h: 0.285, l: 0.365, eb: 2.5, eh: 2.5 },
        { z: -1.96, b: -0.465, h: 0.32, l: 0.395 }, { z: -1.6, b: -0.515, h: 0.362, l: 0.42, m: -0.02 }, { z: -1.1, b: -0.555, h: 0.40, l: 0.43, m: -0.04, eb: 2.7, eh: 2.4 }, { z: -0.6, b: -0.585, h: 0.42, l: 0.432, m: -0.04 },
        { z: 0.1, b: -0.60, h: 0.42, l: 0.425, m: -0.03 }, { z: 0.8, b: -0.575, h: 0.42, l: 0.395, m: -0.01 }, { z: 1.5, b: -0.49, h: 0.44, l: 0.34, m: 0.02, eb: 2.5, eh: 2.2 }, { z: 2.3, b: -0.36, h: 0.4, l: 0.25, m: 0.05 },
        { z: 3.2, b: -0.215, h: 0.33, l: 0.155, m: 0.08 }, { z: 4.0, b: -0.09, h: 0.27, l: 0.075, m: 0.1 }, { z: 4.32, b: -0.02, h: 0.23, l: 0.03, m: 0.11 }
      ], eco ? 18 : 24);      // le pilote a le capot sous les yeux, douze pans se voyaient
      var zF = A.zone(8, 8, 2032, 560, -2.15, 4.42, 0, 2), peau = new Peau(F, [zF]);
      var zD = A.zone(8, 576, 2032, 424, -4.02, 4.02, -0.72, 1.12), zB = A.zone(8, 1008, 2032, 424, -4.02, 4.02, -0.72, 1.12);
      var zH = A.zone(8, 1440, 620, 280, -1.62, 1.62, 3.42, 4.75), zV = A.zone(640, 1440, 560, 440, 2.9, 4.95, 1.55, -0.15);
      var zG = A.zone(1210, 1440, 380, 190, -0.4, 0.6, 0, 2), zP = A.zone(1210, 1640, 330, 60, 0, 1, 0, 1), zC = A.zone(1210, 1710, 200, 60, 0, 1, 0, 1);
      var hab = { z0: -0.42, z1: 1.36, t: 0.845 };

      M.liste = 0; F.peau(M, [-2.13, -2.128, -2.12, -2.105, -2.08, -2.03, -1.96, -1.8, -1.6, -1.35, -1.1, -0.85, -0.6], peau.uv());
      M.liste = 1; F.peau(M, eco ? [-0.6, -0.42, 0, 0.5, 1, 1.5, 2.3, 3.2, 4, 4.32] : [-0.6, -0.42, -0.2, 0.1, 0.45, 0.8, 1.15, 1.5, 1.9, 2.3, 2.75, 3.2, 3.6, 4.0, 4.2, 4.32], peau.uv());
      plaque(M, F.anneau(4.32) && [[0, 0.23, 4.32], [-0.03, 0.1, 4.32], [0, -0.02, 4.32], [0.03, 0.1, 4.32]], [0, 0, 1], P.noir);

      /* capot : prises d'air, cône, hélice, échappements */
      M.liste = 0;
      [[0.262, 0.03, 0.92, 0.92, 0.098], [-0.262, 0.03, 0.92, 0.92, 0.098], [0, -0.3, 1.9, 0.6, 0.085]].forEach(function (e) { prise(M, P, zC, [e[0], e[1], -2.142], e[4], e[2], e[3], eco ? 12 : 16); });
      var cz = -2.135, k;
      M.os = K.helice = S.ajoute('helice', 0, [0, 0, cz], [0, 0, 1]);
      tour(M, [[-0.44, 0.001], [-0.435, 0.022], [-0.405, 0.056], [-0.34, 0.1], [-0.25, 0.142], [-0.13, 0.174], [0, 0.186], [0.012, 0.176], [0.014, 0.05]], [0, 0, cz], [0, 0, 1], 18, function (Q, u, i) { zC.uv(i / 8, 0.5, u); }, { dur: [6] });
      M.os = K.pales = S.ajoute('pales', 'helice', [0, 0, cz], [0, 0, 1]);
      for (k = 0; k < 3; k++) pale(M, [0, 0, cz - 0.09], k * 2 * PI / 3, 1.0, 0.14, 0.22, function (Q, u, t, w) { zP.uv(t, w, u); }, { n: eco ? 6 : 9, pas: 1.15 });
      M.os = 0;
      [1, -1].forEach(function (c) {
        tube(M, [[0.18 * c, -0.45, -1.35], [0.2 * c, -0.57, -1.24], [0.2 * c, -0.63, -1.02], [0.2 * c, -0.65, -0.86]], 0.038, 0.038, 9, P.brule);
        tube(M, [[0.2 * c, -0.648, -0.87], [0.2 * c, -0.64, -0.95]], 0.031, 0.031, 8, P.sombre);
      });

      /* voilure */
      var OS = function (n, par) { return [S.ajoute(n + 'D', par), S.ajoute(n + 'G', par)]; };
      var ail = { de: 0.92, a: 3.62, s: 0.72, os: OS('aileron') };
      paire(M, [{ x: 0, y: -0.285, z: -0.66, c: 1.78, ep: 0.17, v: 0 }, { x: 0.4, y: -0.275, z: -0.65, c: 1.74, ep: 0.175 }, { x: 0.52, y: -0.272, z: -0.57, c: 1.58, ep: 0.155 }, { x: 0.92, y: -0.26, z: -0.55, c: 1.52, ep: 0.15 }, { x: 3.62, y: -0.165, z: -0.36, c: 1.0, ep: 0.135 }, { x: 3.82, y: -0.158, z: -0.33, c: 0.93, ep: 0.125 }],
        { nc: eco ? 7 : 12, gouvernes: [ail], uv: function (f, x, y, z, u) { (f > 0 ? zD : zB).uv(x, z, u); }, bout: 0.055 }, function (a, c) {
          S.charniere(ail.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(ail) : a.charniere(ail).reverse());
          /* compensateur en pelle sous l'aileron */
          M.os = ail.os[c > 0 ? 0 : 1];
          tube(M, [[2.35 * c, -0.25, 0.42], [2.35 * c, -0.4, 0.32]], 0.008, 0.02, 5, P.alu); boite(M, [2.35 * c, -0.41, 0.24], [0.34, 0.012, 0.16], P.blanc, { Y: norme([0, 1, 0.25]) });
          M.os = 0;
        });
      /* mire de voltige au saumon gauche : les triangles qui donnent 45° et 90° */
      [[[-3.93, -0.16, -0.55], [-3.93, -0.16, 0.55]], [[-3.93, -0.16, 0.55], [-3.93, 0.39, 0.0]], [[-3.93, 0.39, 0.0], [-3.93, -0.16, -0.55]], [[-3.93, 0.39, 0.0], [-3.93, -0.71, 0.0]], [[-3.93, -0.16, -0.55], [-3.93, -0.71, 0.0]], [[-3.93, -0.71, 0], [-3.93, -0.16, 0.55]]].forEach(function (s) { tube(M, s, 0.008, 0.008, 4, P.jaune); });
      M.liste = 1;

      /* empennage */
      var pro = { sym: 1, de: 0.08, a: 1.42, s: 0.5, os: OS('profondeur') }, dir = { sym: 1, de: 0.02, a: 1.33, s: 0.42, os: S.ajoute('direction') };
      paire(M, [{ x: 0, y: 0.17, z: 3.5, c: 0.98, ep: 0.1 }, { x: 0.08 }, { x: 1.42, z: 3.72, c: 0.68 }, { x: 1.5, z: 3.75, c: 0.63 }], { nc: eco ? 5 : 8, gouvernes: [pro], uv: function (f, x, y, z, u) { zH.uv(x, z, u); }, bout: 0.05 },
        function (a, c) { S.charniere(pro.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(pro) : a.charniere(pro).reverse()); });
      var uvV = function (f, x, y, z, u) { zV.uv(z, y, u); };
      L = new Aile([{ y: -0.02, z: 3.62, c: 1.28, ep: 0.09, r: 90 }, { y: 0.0 }, { y: 0.35, z: 3.68, c: 1.2 }, { y: 1.31, z: 4.06, c: 0.72 }, { y: 1.38, z: 4.1, c: 0.66 }], { nc: eco ? 5 : 8, gouvernes: [dir], uv: uvV, bout: 0.05 });
      L.construire(M); S.charniere(dir.os, L.charniere(dir));
      new Aile([{ y: 0.3, z: 3.05, c: 1.0, ep: 0.05, r: 90 }, { y: 0.4, z: 3.38, c: 0.7, ep: 0.06 }, { y: 0.58, z: 3.62, c: 0.45, ep: 0.08 }, { y: 0.75, z: 3.76, c: 0.3, ep: 0.1 }], { nc: 6, uv: uvV }).construire(M);
      [1, -1].forEach(function (c) { tube(M, [[0.85 * c, 0.17, 3.95], [0.05 * c, 0.78, 4.02]], 0.006, 0.02, 4, P.alu); tube(M, [[0.85 * c, 0.17, 3.95], [0.06 * c, -0.06, 3.95]], 0.006, 0.02, 4, P.alu); });
      lame(M, 0, 0.42, 1.75, 0.2, 0.12, P.noir);

      /* train classique */
      M.liste = 0; K.train = [];
      var gt = goutte(0.92, 0.105, 0.19, eco ? 5 : 7), zsG = pointe(-0.368, -0.14, 4).concat([0, 0.18, 0.34, 0.48, 0.552]);
      R.forEach(function (w, i) {
        var q = i === 2, c = w.x < 0 ? -1 : 1, y = w.y + w.rayon, j = S.ajoute('jambe' + i, 0, [w.x, y, w.z], [0, 1, 0]), rx;
        M.os = j;
        if (q) {
          M.liste = 1;
          tube(M, [[0, -0.16, w.z - 0.55], [0, -0.26, w.z - 0.25], [0, y + 0.05, w.z - 0.03]], [0.022, 0.018, 0.014], [0.022, 0.018, 0.014], 7, P.acier);
          tube(M, [[0.03, y + 0.07, w.z - 0.04], [0.03, y, w.z]], 0.008, 0.018, 5, P.alu); tube(M, [[-0.03, y + 0.07, w.z - 0.04], [-0.03, y, w.z]], 0.008, 0.018, 5, P.alu);
        } else {
          tube(M, [[0.24 * c, -0.56, w.z + 0.02], [0.46 * c, -0.66, w.z + 0.01], [0.72 * c, -0.83, w.z], [0.93 * c * abs(w.x) / 0.95, y + 0.1, w.z]], [0.024, 0.022, 0.018, 0.016], [0.095, 0.08, 0.062, 0.05], 8, P.blanc);
          gt.peau(M, zsG, function (z, t, s, u) { zG.uv(z, s > 0 ? t : 2 - t, u); }, { x: w.x, y: y + 0.05, dz: w.z });
        }
        M.os = rx = S.ajoute('roue' + i, j, [w.x, y, w.z], [1, 0, 0]);
        roue(M, P, [w.x, y, w.z], w.rayon, q ? 0.022 : 0.058, eco || q ? 10 : 16);
        M.os = 0; K.train.push({ jambe: j, roue: rx, rayon: w.rayon, orientable: q, braque: -0.5 });
      });

      /* verrière bulle : coque de verre, rail, arceaux */
      M.liste = 1;
      var B = new Fuseau([
        { z: -0.74, b: 0.26, h: 0.41, l: 0.24, m: 0.32, eb: 2, eh: 2.1 }, { z: -0.6, h: 0.545, l: 0.325, m: 0.34 }, { z: -0.38, h: 0.72, l: 0.372, m: 0.37, eh: 2.2 }, { z: -0.05, h: 0.89, l: 0.392, m: 0.4 },
        { z: 0.3, h: 0.96, l: 0.39, m: 0.41 }, { z: 0.7, h: 0.93, l: 0.375 }, { z: 1.1, h: 0.8, l: 0.34, m: 0.4 }, { z: 1.45, h: 0.625, l: 0.27, m: 0.38 }, { z: 1.75, h: 0.46, l: 0.14, m: 0.36 }], eco ? 9 : 12);
      function bord(z) { var i, p; for (i = 0; i <= 40; i++) { p = B.pt(z, i / 40, 1); if (p[1] > F.f.h(z) - 0.001 || p[0] > F.demiLargeur(z, p[1]) + 0.002) return i / 40; } return 1; }
      B.peau(V, eco ? [-0.74, -0.6, -0.38, -0.05, 0.3, 0.7, 1.1, 1.45, 1.75] : [-0.74, -0.68, -0.6, -0.5, -0.38, -0.22, -0.05, 0.12, 0.3, 0.5, 0.7, 0.9, 1.1, 1.28, 1.45, 1.6, 1.75], function (z, t, c, u) { u[0] = t; u[1] = z; }, { sauf: function (a, b, t) { return t < 0.2; } });
      [1, -1].forEach(function (c) {
        var l = [], z; for (z = -0.74; z <= 1.7501; z += 0.1383) { var p = B.pt(z, bord(z), c); l.push([p[0] + 0.004 * c, p[1] + 0.008, z]); }
        tube(M, l, 0.014, 0.018, 6, P.noir, { ref: [0, 1, 0] });
      });
      [[-0.3, 0.014], [0.98, 0.01]].forEach(function (a) {
        var l = [], i, b = bord(a[0]), n = 16; for (i = 0; i <= n; i++) { var u = i / n * 2 - 1, t = mel(1, b, abs(u)); var p = B.pt(a[0], t, u < 0 ? -1 : 1); l.push([p[0], p[1] - 0.004, a[0]]); }
        tube(M, l, a[1], a[1] * 1.5, 6, P.noir);
      });

      /* poste : cuve sombre, sièges, planche, pilote devant */
      boite(M, [0, -0.2, 0.45], [0.66, 0.04, 1.8], P.gris);
      boite(M, [0, 0.3, -0.52], [0.62, 0.2, 0.2], P.noir, { e: 0.8 }); boite(M, [0, 0.3, 0.52], [0.6, 0.22, 0.05], P.noir, { e: 0.85 });
      siege(M, P, 0, -0.12, 0.22, 0.42, 0.5, P.tissu); siege(M, P, 0, -0.1, 1.05, 0.4, 0.48, P.tissu);
      if (!eco) pilote(M, P, 0, 0.72, 0.16, { habit: P.marine, manche: P.marine, pantalon: P.marine, mains: [[-0.2, -0.5, -0.3], [0.03, -0.5, -0.32]] });

      K.gouvernes = [{ os: ail.os[0], de: 'aileron', k: -25 * RAD }, { os: ail.os[1], de: 'aileron', k: 25 * RAD }, { os: pro.os[0], de: 'profondeur', k: -28 * RAD }, { os: pro.os[1], de: 'profondeur', k: -28 * RAD }, { os: dir.os, de: 'direction', k: 30 * RAD }];
      K.helices = [{ os: K.helice, pales: K.pales, x: 0, y: 0, z: cz - 0.1, R: 1.0, r0: 0.17, n: 3, sens: -1, corde: 0.24 }];
      K.feux = [{ x: -3.88, y: -0.15, z: -0.12, t: 'rouge' }, { x: 3.88, y: -0.15, z: -0.12, t: 'vert' }, { x: 0, y: 0.62, z: 4.95, t: 'blanc' }, { x: -3.88, y: -0.15, z: 0.2, t: 'eclat' }, { x: 3.88, y: -0.15, z: 0.2, t: 'eclat' }, { x: 0.55, y: -0.29, z: -0.62, t: 'phare' }];
      K.phare = { x: 0.62, y: -0.28, z: -0.6, pente: -8 }; K.traine = [{ x: 0.2, y: -0.65, z: 1.2 }]; K.jamais = true; K.verre = 0x1c2c38; K.verreOp = 0.24;
      boule(M, [0.62, -0.262, -0.55], [0.07, 0.045, 0.03], P.optique, 8, 5);

      return function (L) {
        peau.fond(L.fond, 0.24, 0); [zD, zB, zH, zV, zG].forEach(function (z) { z.fond(L.fond, 0.24, 0); });
        /* le soleil naît à l'emplanture et rayonne sur les ailes, du rouge vers l'or */
        [1, -1].forEach(function (c) {
          zD.forme(rayons(0.15 * c, 0.35, 19, 0, 2 * PI, 6), { c: L.a });
          zD.sur('c', function (x) { var g = x.createRadialGradient(0.15 * c, 0.35, 0.5, 0.15 * c, 0.35, 4); g.addColorStop(0, L.c); g.addColorStop(0.42, L.b); g.addColorStop(1, L.a); x.rect(c > 0 ? 0 : -5, -2, 5, 4); x.clip(); x.beginPath(); rayons(0.15 * c, 0.35, 19, 0, 2 * PI, 6)(x); x.fillStyle = g; x.fill(); });
          zD.sur('c', function (x) { x.rect(c > 0 ? 0 : -5, -2, 5, 4); x.clip(); x.beginPath(); x.arc(0.15 * c, 0.35, 0.98, 0, 7); x.fillStyle = L.fond; x.fill(); x.beginPath(); x.arc(0.15 * c, 0.35, 0.9, 0, 7); x.fillStyle = L.c; x.fill(); });
          zD.forme(rect(3.66 * c, -2, 5 * c, 3), { c: L.d });
        });
        /* dessous : grandes bandes sombres, pour lire l'avion à l'envers depuis le sol */
        for (var i = 0; i < 5; i++) [1, -1].forEach(function (c) { zB.forme(ligne([[(0.62 + i * 0.72) * c, -1], [(0.98 + i * 0.72) * c, -1], [(0.72 + i * 0.72) * c, 1.5], [(0.36 + i * 0.72) * c, 1.5]], true), { c: i % 2 ? L.a : L.d }); });
        zB.texte('GG-MIS', -2.2, 0.28, 0.5, { sens: [-1, 0], haut: [0, -1], c: L.d, contour: L.fond, contourL: 34 });
        [1, -1].forEach(function (c) { zH.forme(rayons(0, 3.3, 15, 0.02, PI, 5), { c: L.a }); zH.forme(rect(1.32 * c, 3, 2 * c, 6), { c: L.d }); });
        /* fuselage : le capot est le soleil, les rayons filent vers la queue */
        peau.forme([{ z: -2.4, t: 0 }, { z: -2.4, t: 1 }, { z: -1.0, t: 1 }, [-1.15, 0.2], [-1.3, 0], [-1.15, -0.25], { z: -1.0, t: 0 }], { c: L.a });
        var ray = [[0.36, 0.30, 0.30, 0.215], [0.23, 0.12, 0.17, 0.075], [0.07, -0.05, 0.045, -0.02], [-0.12, -0.24, -0.05, -0.1], [-0.33, -0.46, -0.13, -0.19]];
        ray.forEach(function (r, j) { peau.forme([[-1.25, r[0]], [4.5, r[2]], [4.5, r[3]], [-1.25, r[1]]], { c: j % 2 ? L.b : L.a }); });
        peau.forme(doux([[-1.32, 0.42], [-1.08, 0.2], [-1.2, 0], [-1.08, -0.25], [-1.32, -0.62]], 6).concat(doux([[-1.44, -0.62], [-1.2, -0.25], [-1.32, 0], [-1.2, 0.2], [-1.44, 0.42]], 6)), { c: L.c });
        peau.forme([{ z: -1.02, t: 1 }, { z: -1.02, t: 0.86 }, { z: -0.6, t: 0.84 }, { z: -0.5, t: 1 }], { c: '#3a3d42', r: 1, m: 0 });
        zV.forme(rayons(3.2, -0.1, 17, -0.1, PI / 2 + 0.2, 5), { c: L.a }); zV.forme(ligne([[2, 1.12], [6, 1.12], [6, 2], [2, 2]], true), { c: L.d }); zV.trait(ligne([[2, 1.1], [6, 1.1]]), { c: L.c, l: 7 });
        zG.forme(rect(-1, 0.6, 1, 1.4), { c: L.a }); zG.forme(rect(-1, 0.6, 1, 0.66), { c: L.c }); zG.forme(rect(-1, 1.34, 1, 1.4), { c: L.c });
        zC.fond(L.a, 0.14, 0); zC.forme(rect(0, 0, 0.36, 1), { c: L.c }); zC.forme(rect(0.36, 0, 0.45, 1), { c: L.fond });
        zP.fond('#1c1e22', 0.45, 0); zP.forme(rect(0.86, 0, 0.9, 1), { c: L.c }); zP.forme(rect(0.93, 0, 1, 1), { c: L.c });
        /* tôlerie et inscriptions */
        [-1.02, 1.55, 2.4, 3.25].forEach(function (z) { peau.cercle(z, TOLE); peau.cercle(z + 0.03, RIVET); });
        peau.trait([[-2.05, 0.02], [-1.02, 0.02]], TOLE); [-1.9, -1.62, -1.34, -1.1].forEach(function (z) { peau.trait([[z, 0.035], [z + 0.03, 0.035]], { c: 'rgba(40,44,52,.8)', l: 6, h: 150 }); });
        [zD, zB].forEach(function (z) { [1, -1].forEach(function (c) { [0.92, 1.55, 2.2, 2.9, 3.62].forEach(function (x) { z.tole([[x * c, -1], [x * c, 2]]); }); for (var x = 1.1; x < 3.6; x += 0.34) z.trait(ligne([[x * c, -0.5], [x * c, 0.5]]), RIVET); z.tole([[0.6 * c, -0.2], [3.7 * c, -0.1]], 0, 0.02); }); });
        for (var x = 0.25; x < 1.4; x += 0.28) [1, -1].forEach(function (c) { zH.trait(ligne([[x * c, 3.4], [x * c, 4.8]]), RIVET); });
        peau.texte('MISTRAL', 0.72, 0.18, 0.2, { c: L.d, police: POLICE_I, contour: L.fond, contourL: 26, espace: 0.08 });
        peau.texte('GG-MIS', 2.85, 0.06, 0.17, { c: L.d, police: POLICE_I, contour: L.fond, contourL: 26 });
        zF.degrade(-0.9, 0, 2.4, 0, [[0, 'rgba(30,26,24,.5)'], [0.5, 'rgba(40,34,30,.2)'], [1, 'rgba(50,42,36,0)']], rect(-0.9, 0.06, 2.4, 0.26)); zF.degrade(-0.9, 0, 2.4, 0, [[0, 'rgba(30,26,24,.5)'], [0.5, 'rgba(40,34,30,.2)'], [1, 'rgba(50,42,36,0)']], rect(-0.9, 1.74, 2.4, 1.94));
        /* ouverture du poste */
        zF.forme(function (c) { var r = 0.05; c.moveTo(hab.z0 + 0.1, hab.t); c.lineTo(hab.z1 - 0.2, hab.t + 0.02); c.quadraticCurveTo(hab.z1, 1 - r, hab.z1, 1); c.quadraticCurveTo(hab.z1, 1 + r, hab.z1 - 0.2, 2 - hab.t - 0.02); c.lineTo(hab.z0 + 0.1, 2 - hab.t); c.quadraticCurveTo(hab.z0, 1.05, hab.z0, 1); c.quadraticCurveTo(hab.z0, 0.95, hab.z0 + 0.1, hab.t); c.closePath(); }, { trou: true });
      };
    }
  };

  /* ============================================================ PÉLICAN — bombardier d'eau amphibie, deux turbopropulseurs */

  /* section de coque : fond en V jusqu'au bouchain (3 segments), puis flanc et pavillon arrondis */
  function sectionCoque(z, k, n) {
    var a = [], nb3 = 3, i, D = 48, px = [], py = [], L = [0], t, e = 2 / 3.3;
    for (i = 0; i <= nb3; i++) { t = i / nb3; a.push(k.l * t * (1 + 0.025 * t), k.b + (k.m - k.b) * Math.pow(t, 0.92)); }
    for (i = 0; i <= D; i++) {
      t = i / D * PI / 2; px.push(k.l * Math.pow(max(cos(t), 0), e)); py.push(k.m + (k.h - k.m) * Math.pow(max(sin(t), 0), e));
      if (i) L.push(L[i - 1] + sqrt(Math.pow(px[i] - px[i - 1], 2) + Math.pow(py[i] - py[i - 1], 2)));
    }
    var j = 0, m = n - nb3;
    for (i = 1; i <= m; i++) {
      var s = L[D] * i / m; while (j < D - 1 && L[j + 1] < s) j++;
      t = (s - L[j]) / ((L[j + 1] - L[j]) || 1); a.push(mel(px[j], px[j + 1], t), mel(py[j], py[j + 1], t));
    }
    a[2 * n] = 0; return a;
  }

  FICHES.pelican = {
    nom: 'Pélican', immat: 'GG-PEL',
    livrees: [
      { nom: 'Feu et soleil', fond: '#f5b50a', a: '#c9201d', b: '#f3efe4', c: '#1b1d22', ventre: '#c9201d', encre: '#1b1d22' },
      { nom: 'Sauveteur', fond: '#f4f2ec', a: '#f05a1a', b: '#ffc233', c: '#14325c', ventre: '#14325c', encre: '#14325c' },
      { nom: 'Pinède', fond: '#f0ead8', a: '#1f5c46', b: '#e6a21c', c: '#122d25', ventre: '#1f5c46', encre: '#122d25' }
    ],
    racle: [[0, -1.62, 0]], moustache: [1.25, -1.3, -2.6],
    roues: [{ x: 0, y: -2.95, z: -6.3, rayon: 0.37 }, { x: -2.65, y: -2.95, z: 0.95, rayon: 0.5 }, { x: 2.65, y: -2.95, z: 0.95, rayon: 0.5 }],
    ombre: [2.0, -8, 6.5],
    camera: { pilote: { x: -0.5, y: 0.62, z: -5.55, fov: 62, tangage: -2 }, poursuite: { recul: 34, haut: 8.5 }, aile: { x: -11.5, y: 3.4, z: 9, vers: { x: 1.5, y: 0.2, z: -6 } }, tour: { x: 46, y: 5, z: -90, fov: 28 } },
    construire: function (K) {
      var M = K.M, V = K.V, A = K.A, P = K.P, S = K.S, eco = K.eco, R = K.roues, L, n = eco ? 11 : 14;
      var F = new Fuseau([
        { z: -8.45, b: -0.72, h: -0.5, l: 0.06, m: -0.62 }, { z: -8.4, b: -0.88, h: -0.32, l: 0.24, m: -0.66 }, { z: -8.2, b: -1.1, h: -0.1, l: 0.47, m: -0.72 }, { z: -7.7, b: -1.36, h: 0.12, l: 0.76, m: -0.85 },
        { z: -7.0, b: -1.58, h: 0.29, l: 0.98, m: -1.05 }, { z: -6.55, b: -1.68, h: 0.38, l: 1.08, m: -1.16 }, { z: -6.1, b: -1.75, h: 0.74, l: 1.15, m: -1.26 }, { z: -5.7, b: -1.8, h: 1.02, l: 1.19, m: -1.33 }, { z: -5.1, b: -1.87, h: 1.16, l: 1.22, m: -1.4 },
        { z: -3.5, b: -1.99, h: 1.2, l: 1.25, m: -1.5 }, { z: 0, b: -2.1, h: 1.2, l: 1.25, m: -1.56 }, { z: 0.9, b: -2.1, h: 1.19, l: 1.25, m: -1.55 }, { z: 0.94, b: -1.84, h: 1.19, l: 1.24, m: -1.42 },
        { z: 3.6, b: -1.68, h: 1.12, l: 1.19, m: -1.28 }, { z: 5.6, b: -1.36, h: 1.05, l: 1.02, m: -1.0 }, { z: 7.6, b: -0.88, h: 0.98, l: 0.74, m: -0.55 }, { z: 9.4, b: -0.32, h: 0.92, l: 0.42, m: -0.05 }, { z: 10.7, b: 0.16, h: 0.86, l: 0.16, m: 0.35 }, { z: 11.0, b: 0.32, h: 0.8, l: 0.04, m: 0.45 }
      ], n, { section: sectionCoque, dur: [3] });
      var zF = A.zone(8, 8, 2032, 620, -8.5, 11.1, 0, 2), peau = new Peau(F, [zF]);
      var zD = A.zone(8, 640, 2032, 300, -14.35, 14.35, -1.95, 2.4), zB = A.zone(8, 948, 2032, 300, -14.35, 14.35, -1.95, 2.4);
      var zV = A.zone(8, 1258, 480, 470, 4.2, 11.7, 5.75, 0.6), zH = A.zone(498, 1258, 700, 178, -5.35, 5.35, 8.85, 11.6), zN = A.zone(1208, 1258, 832, 178, -4.65, 1.45, 0, 2);
      var zG = A.zone(498, 1446, 420, 170, -1.75, 1.75, 0, 2), zS = A.zone(928, 1446, 420, 170, -1.7, 1.9, 0, 2), zP = A.zone(1358, 1446, 230, 50, 0, 1, 0, 1), zC = A.zone(1358, 1506, 200, 50, 0, 1, 0, 1), zT = A.zone(1358, 1566, 200, 100, 0, 1, 0, 1);
      var soutes = [[-2.35, -1.0], [-0.8, 0.55]], tE = 2.9 / n, tI = 0.12 / n;

      /* coque */
      M.liste = 0; F.peau(M, [-8.45, -8.44, -8.4, -8.32, -8.2, -7.98, -7.7, -7.35, -7.0, -6.75, -6.55], peau.uv());
      M.liste = 1; F.peau(M, eco ? [-6.55, -6.1, -5.7, -5.1, -3.5, 0, 0.9, 0.94, 3.6, 5.6, 7.6, 9.4, 10.7, 11.0] : [-6.55, -6.35, -6.1, -5.9, -5.7, -5.4, -5.1, -4.4, -3.5, -1.8, 0, 0.9, 0.94, 2.2, 3.6, 4.6, 5.6, 6.6, 7.6, 8.5, 9.6, 10.7, 10.92, 11.0], peau.uv());
      F.peau(V, [-6.6, -6.35, -6.1, -5.9, -5.7, -5.4, -5.1, -4.4, -3.5, -1.8, 0, 2.2, 3.6], function (z, t, c, u) { u[0] = t; u[1] = z; }, { creux: 0.02, sauf: function (a, b, t) { return t < 0.4 || (a > -5.0 && t > 0.8); } });
      /* soutes à eau : bac sombre, portes articulées au bouchain */
      boite(M, [0, -1.45, -0.9], [2.0, 0.8, 3.1], P.sombre, { sansDessous: true });
      K.trappesEau = [];
      soutes.forEach(function (q, i) { [1, -1].forEach(function (c) {
        M.os = S.ajoute('soute' + i + (c > 0 ? 'D' : 'G'), 0);
        var b = F.porte(M, q[0], q[1], tI, tE, c, function (z, t, cc, u) { zT.uv((z - q[0]) / (q[1] - q[0]), t * n / 6, u); }, { r: 2, c: 4 });
        S.charniere(M.os, b[1]); K.gouvernes.push({ os: M.os, de: 'trappes', k: c * 78 * RAD }); M.os = 0;
      }); });

      /* voilure haute */
      M.liste = 0;
      var OS = function (nn, par) { return [S.ajoute(nn + 'D', par), S.ajoute(nn + 'G', par)]; };
      var vol = { de: 1.45, a: 8.5, s: 0.71, os: OS('volet') }, ail = { de: 8.62, a: 13.5, s: 0.74, os: OS('aileron') };
      paire(M, [{ x: 0, y: 1.2, z: -1.75, c: 4.0, ep: 0.17, cb: 0.03, v: 2 }, { x: 1.45, y: 1.21 }, { x: 5.0, y: 1.24 }, { x: 8.55, y: 1.27, c: 3.9, z: -1.72 }, { x: 13.5, y: 1.33, z: -1.35, c: 2.75, ep: 0.14, v: 0.6 }, { x: 13.9, y: 1.34, z: -1.28, c: 2.5, ep: 0.135 }],
        { nc: eco ? 7 : 11, gouvernes: [vol, ail], uv: function (f, x, y, z, u) { (f > 0 ? zD : zB).uv(x, z, u); }, bout: 0.3 }, function (a, c) {
          S.charniere(ail.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(ail) : a.charniere(ail).reverse());
          S.charniere(vol.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(vol, -0.05) : a.charniere(vol, -0.05).reverse());
          /* ferrures de volets */
          [2.4, 5.2, 7.6].forEach(function (x) { new Fuseau([{ z: 0, b: -0.04, h: 0.1, l: 0.03, m: 0 }, { z: 0.35, b: -0.2, h: 0.1, l: 0.08, m: -0.04 }, { z: 0.9, b: -0.22, h: 0.1, l: 0.08 }, { z: 1.5, b: -0.05, h: 0.05, l: 0.02, m: 0 }], 4).peau(M, [0, 0.35, 0.9, 1.5], function (z, t, s, u) { P.blanc(null, u); }, { x: x * c, y: 0.98, dz: 0.35 }); });
          /* ballonnet : coque fine, deux jambes, haubans */
          new Fuseau([{ z: -1.7, b: 0.12, h: 0.2, l: 0.02, m: 0.16, eb: 1.7, eh: 2.3 }, { z: -1.55, b: -0.04, h: 0.28, l: 0.14, m: 0.13 }, { z: -1.0, b: -0.24, h: 0.34, l: 0.26, m: 0.08 }, { z: 0, b: -0.32, h: 0.33, l: 0.3, m: 0.04 }, { z: 0.35, b: -0.31, h: 0.31, l: 0.29, m: 0.04 }, { z: 1.1, b: -0.12, h: 0.24, l: 0.18, m: 0.08 }, { z: 1.7, b: 0.1, h: 0.16, l: 0.02, m: 0.13 }], eco ? 5 : 7)
            .peau(M, [-1.7, -1.66, -1.55, -1.3, -1.0, -0.5, 0, 0.35, 0.75, 1.1, 1.45, 1.7], function (z, t, s, u) { zG.uv(z, s > 0 ? t : 2 - t, u); }, { x: 12.4 * c, y: -1.0, dz: 0.6 });
          tube(M, [[12.4 * c, 1.2, -0.45], [12.4 * c, -0.72, -0.05]], 0.05, 0.13, 8, P.blanc); tube(M, [[12.4 * c, 1.2, 0.75], [12.4 * c, -0.74, 1.05]], 0.05, 0.13, 8, P.blanc);
          tube(M, [[11.3 * c, 1.12, 0.1], [12.3 * c, -0.7, 0.4]], 0.018, 0.045, 5, P.acier); tube(M, [[13.4 * c, 1.18, 0.1], [12.5 * c, -0.7, 0.4]], 0.018, 0.045, 5, P.acier);
        });

      /* moteurs au-dessus de l'aile */
      var N = new Fuseau([{ z: -4.62, b: -0.3, h: 0.27, l: 0.28, m: 0, eb: 2.2, eh: 2.2 }, { z: -4.56, b: -0.46, h: 0.34, l: 0.38, eb: 2.5 }, { z: -4.3, b: -0.6, h: 0.42, l: 0.46, eb: 2.7, eh: 2.4 }, { z: -3.4, b: -0.7, h: 0.5, l: 0.53, m: -0.03 }, { z: -1.8, b: -0.72, h: 0.52, l: 0.55 }, { z: -0.4, b: -0.62, h: 0.47, l: 0.47 }, { z: 0.8, b: -0.48, h: 0.26, l: 0.26, m: -0.1 }, { z: 1.4, b: -0.34, h: -0.12, l: 0.03, m: -0.22 }], eco ? 7 : 10);
      var ny = 2.03, pz = -4.63; K.helices = [];
      [-3.9, 3.9].forEach(function (x, i) {
        N.peau(M, eco ? [-4.62, -4.56, -4.3, -3.4, -1.8, -0.4, 0.8, 1.4] : [-4.62, -4.6, -4.56, -4.46, -4.3, -3.9, -3.4, -2.6, -1.8, -1.1, -0.4, 0.2, 0.8, 1.15, 1.4], function (z, t, s, u) { zN.uv(z, s > 0 ? t : 2 - t, u); }, { x: x, y: ny });
        prise(M, P, zC, [x, ny - 0.47, -4.7], 0.15, 1.7, 0.72, 14);
        [1, -1].forEach(function (c) { tube(M, [[x + 0.42 * c, ny + 0.12, -3.1], [x + 0.58 * c, ny + 0.16, -2.85], [x + 0.66 * c, ny + 0.17, -2.45]], [0.1, 0.12, 0.125], [0.15, 0.17, 0.17], 9, P.brule); tube(M, [[x + 0.655 * c, ny + 0.17, -2.46], [x + 0.62 * c, ny + 0.165, -2.62]], 0.1, 0.145, 9, P.sombre); });
        var h = S.ajoute('helice' + i, 0, [x, ny, pz], [0, 0, 1]), p = S.ajoute('pales' + i, 'helice' + i, [x, ny, pz], [0, 0, 1]), k;
        M.os = h; tour(M, [[-0.62, 0.001], [-0.61, 0.04], [-0.55, 0.11], [-0.43, 0.19], [-0.27, 0.255], [-0.1, 0.285], [0.02, 0.29], [0.03, 0.05]], [x, ny, pz], [0, 0, 1], eco ? 12 : 16, function (Q, u, j) { zC.uv(j / 8, 0.5, u); }, { dur: [6] });
        M.os = p; for (k = 0; k < 6; k++) pale(M, [x, ny, pz - 0.17], k * PI / 3, 1.985, 0.22, 0.34, function (Q, u, t, w) { zP.uv(t, w, u); }, { n: eco ? 4 : 6, pas: 1.3 });
        M.os = 0; K.helices.push({ os: h, pales: p, x: x, y: ny, z: pz - 0.18, R: 1.985, r0: 0.28, n: 6, sens: -1, corde: 0.17 });
      });
      M.liste = 1;

      /* empennage en T */
      var dir = { sym: 1, de: 0.35, a: 4.15, s: 0.66, os: S.ajoute('direction') }, pro = { sym: 1, de: 0.18, a: 4.9, s: 0.64, os: OS('profondeur') };
      var uvV = function (f, x, y, z, u) { zV.uv(z, y, u); };
      L = new Aile([{ y: 0.75, z: 6.7, c: 4.25, ep: 0.11, r: 90 }, { y: 1.1, z: 6.9, c: 4.05 }, { y: 4.9, z: 8.9, c: 2.45, ep: 0.11 }, { y: 5.3, z: 9.1, c: 2.3 }], { nc: eco ? 6 : 9, gouvernes: [dir], uv: uvV, bout: 0.02 });
      L.construire(M); S.charniere(dir.os, L.charniere(dir));
      new Aile([{ y: 0.95, z: 4.3, c: 3.6, ep: 0.05, r: 90 }, { y: 1.3, z: 5.5, c: 2.4, ep: 0.055 }, { y: 1.75, z: 6.6, c: 1.4, ep: 0.07 }, { y: 2.4, z: 7.45, c: 0.7, ep: 0.09 }], { nc: 6, uv: uvV }).construire(M);
      paire(M, [{ x: 0, y: 5.38, z: 9.0, c: 2.3, ep: 0.11 }, { x: 0.18 }, { x: 4.9, y: 5.38, z: 9.65, c: 1.45 }, { x: 5.1, z: 9.7, c: 1.35 }], { nc: eco ? 6 : 9, gouvernes: [pro], uv: function (f, x, y, z, u) { zH.uv(x, z, u); }, bout: 0.12 },
        function (a, c) { S.charniere(pro.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(pro) : a.charniere(pro).reverse()); });
      new Fuseau([{ z: 0, b: -0.03, h: 0.03, l: 0.03, m: 0 }, { z: 0.3, b: -0.17, h: 0.17, l: 0.15 }, { z: 1.4, b: -0.2, h: 0.2, l: 0.17 }, { z: 2.9, b: -0.02, h: 0.02, l: 0.02 }], 6).peau(M, [0, 0.08, 0.3, 0.8, 1.4, 2.2, 2.9], function (z, t, s, u) { P.blanc(null, u); }, { y: 5.36, dz: 8.6 });
      lame(M, 0, 1.18, -4.4, 0.45, 0.3, P.blanc); lame(M, 0, 1.12, 3.2, 0.5, 0.34, P.blanc); tube(M, [[0, 1.6, 3.4], [0, 5.35, 8.7]], 0.008, 0.008, 4, P.noir);
      boule(M, [0, 5.6, 10.2], [0.07, 0.09, 0.12], P.rouge, 8, 5);

      /* poste d'équipage vu de l'extérieur */
      boite(M, [0, 0.05, -6.25], [1.9, 0.5, 0.35], P.noir, { e: 0.8 }); boite(M, [0, -0.5, -5.2], [2.0, 0.05, 2.4], P.gris);
      siege(M, P, -0.5, -0.05, -5.3, 0.5, 0.58, P.tissu); siege(M, P, 0.5, -0.05, -5.3, 0.5, 0.58, P.tissu);
      if (!eco) { pilote(M, P, -0.5, 0.64, -5.45, { habit: P.orange, manche: P.orange, sansJambes: true }); pilote(M, P, 0.5, 0.64, -5.45, { habit: P.orange, manche: P.orange, sansJambes: true }); }

      /* train : roulette avant escamotable vers l'arrière, jambes principales télescopiques rangées contre les flancs */
      K.train = []; M.liste = 1;
      var w0 = R[0], y0 = w0.y + w0.rayon, piv = [0, -0.95, w0.z + 0.05], r0 = S.ajoute('retrait0', 0, piv, [1, 0, 0]), j0 = S.ajoute('jambe0', 'retrait0', [0, y0, w0.z], [0, 1, 0]);
      M.os = r0; tube(M, [[0, -0.95, w0.z + 0.05], [0, y0 + 0.62, w0.z + 0.02]], 0.085, 0.085, 9, P.blanc); tube(M, [[0, y0 + 0.75, w0.z + 0.05], [0, -1.1, w0.z + 0.75]], 0.035, 0.035, 6, P.blanc);
      M.os = j0; tube(M, [[0, y0 + 0.85, w0.z + 0.02], [0, y0, w0.z]], 0.055, 0.055, 9, P.chrome); tube(M, [[-0.2, y0, w0.z], [0.2, y0, w0.z]], 0.045, 0.045, 7, P.acier); boite(M, [0, y0 + 0.5, w0.z - 0.12], [0.2, 0.14, 0.08], P.optique);
      M.os = S.ajoute('roue0', 'jambe0', [0, y0, w0.z], [1, 0, 0]); roue(M, P, [0.17, y0, w0.z], w0.rayon, 0.09, eco ? 10 : 14); roue(M, P, [-0.17, y0, w0.z], w0.rayon, 0.09, eco ? 10 : 14);
      K.train.push({ jambe: j0, roue: M.os, rayon: w0.rayon, orientable: true, braque: 0.6 }); M.os = 0;
      boite(M, [0, -1.25, -5.55], [0.76, 0.75, 2.35], P.sombre, { sansDessous: true });
      var pn = [-6.7, -4.42], tN = 1.05 / n;
      [1, -1].forEach(function (c) { M.os = S.ajoute('porteN' + c, 0); S.charniere(M.os, F.porte(M, pn[0], pn[1], 0.03 / n, tN, c, function (z, t, cc, u) { zT.uv((z - pn[0]) / (pn[1] - pn[0]), t * n / 6 + 0.5, u); }, { r: 6, c: 3 })[1]); K.portes.push({ os: M.os, k: c * 95 * RAD }); M.os = 0; });
      var jambes = [];
      [1, 2].forEach(function (i) {
        var w = R[i], c = w.x < 0 ? -1 : 1, y = w.y + w.rayon, p = [0.35 * c, -0.55, w.z], hx = abs(w.x), D = norme([w.x - p[0], y - p[1], 0]), Lg = sqrt(Math.pow(w.x - p[0], 2) + Math.pow(y - p[1], 2));
        function q(t, dz) { return [p[0] + D[0] * Lg * t, p[1] + D[1] * Lg * t, w.z + (dz || 0)]; }
        var b = S.ajoute('bras' + i, 0, p, [0, 0, 1]), t = S.ajoute('tige' + i, 'bras' + i, p, [0, 0, 1]), pd = S.ajoute('jambe' + i, 0, [w.x, y, w.z], [0, 1, 0]);
        M.os = b; tube(M, [q(0.12), q(0.62)], 0.12, 0.12, 9, P.blanc); tube(M, [q(0.55, 0.02), [p[0] + 0.62 * c, p[1] - 0.1, w.z + 0.95]], 0.05, 0.05, 7, P.blanc); tube(M, [q(0.55, -0.02), [p[0] + 0.62 * c, p[1] - 0.1, w.z - 0.95]], 0.05, 0.05, 7, P.blanc);
        M.os = t; tube(M, [q(0.45), q(0.97)], 0.078, 0.078, 9, P.chrome);
        M.os = pd; tube(M, [[w.x - 0.3 * c, y + 0.1, w.z], [w.x - 0.12 * c, y, w.z], [w.x + 0.12 * c, y, w.z]], 0.09, 0.09, 8, P.acier);
        M.os = S.ajoute('roue' + i, 'jambe' + i, [w.x, y, w.z], [1, 0, 0]); roue(M, P, [w.x, y, w.z], w.rayon, 0.17, eco ? 12 : 18);
        K.train.push({ jambe: pd, roue: M.os, rayon: w.rayon }); M.os = 0;
        jambes.push({ b: b, t: t, pd: pd, c: c, D: D, L: Lg, p: p, x: w.x, y: y, a0: Math.atan2(y - p[1], hx - 0.35), a1: Math.atan2(0.12, 1.2), L1: 1.206 });
        /* nacelle latérale qui reçoit la roue */
        new Fuseau([{ z: -1.65, b: -0.05, h: 0.05, l: 0.02, m: 0, eb: 2.4, eh: 2.4 }, { z: -1.3, b: -0.3, h: 0.28, l: 0.2 }, { z: -0.6, b: -0.52, h: 0.46, l: 0.32 }, { z: 0.6, b: -0.52, h: 0.46, l: 0.32 }, { z: 1.2, b: -0.3, h: 0.3, l: 0.2 }, { z: 1.8, b: -0.03, h: 0.05, l: 0.02 }], eco ? 5 : 7)
          .peau(M, [-1.65, -1.58, -1.3, -0.95, -0.6, 0, 0.6, 0.9, 1.2, 1.55, 1.8], function (z, tt, s, u) { zS.uv(z, s > 0 ? tt : 2 - tt, u); }, { x: 1.2 * c, y: -0.42, dz: w.z });
        tour(M, [[0, 0.001], [0, 0.56]], [1.525 * c, -0.43, w.z], [-c, 0, 0], 16, P.sombre);
      });
      K.rentrer = function (t, os, r) {
        var pt = lisse(0, 0.3, t), jt = lisse(0.2, 1, t), i, j, a, l;
        for (i = 0; i < K.portes.length; i++) os[K.portes[i].os].angle = K.portes[i].k * pt;
        os[r0].angle = -(1 - jambe(r, 0, jt)) * 93 * RAD;
        for (i = 0; i < 2; i++) {
          j = jambes[i]; a = jambe(r, i + 1, jt); l = mel(j.L1, j.L, a); a = mel(j.a1, j.a0, a);
          os[j.b].angle = j.c * (a - j.a0); os[j.t].tx = j.D[0] * (l - j.L); os[j.t].ty = j.D[1] * (l - j.L) + os[j.pd].ty * 0.8;
          os[j.pd].tx = j.p[0] + j.c * cos(a) * l - j.x; os[j.pd].ty += j.p[1] + sin(a) * l - j.y;
        }
      };

      K.gouvernes.push({ os: ail.os[0], de: 'aileron', k: -22 * RAD }, { os: ail.os[1], de: 'aileron', k: 22 * RAD }, { os: vol.os[0], de: 'volets', k: 32 * RAD, tz: 0.22, ty: -0.07 }, { os: vol.os[1], de: 'volets', k: 32 * RAD, tz: 0.22, ty: -0.07 },
        { os: pro.os[0], de: 'profondeur', k: -24 * RAD }, { os: pro.os[1], de: 'profondeur', k: -24 * RAD }, { os: dir.os, de: 'direction', k: 24 * RAD });
      K.feux = [{ x: -14.2, y: 1.36, z: -0.6, t: 'rouge' }, { x: 14.2, y: 1.36, z: -0.6, t: 'vert' }, { x: 0, y: 5.36, z: 11.55, t: 'blanc' }, { x: 0, y: 5.7, z: 10.2, t: 'balise' }, { x: -14.2, y: 1.36, z: 0.4, t: 'eclat' }, { x: 14.2, y: 1.36, z: 0.4, t: 'eclat' }, { x: -10.6, y: 1.3, z: -1.68, t: 'phare' }, { x: 10.6, y: 1.3, z: -1.68, t: 'phare' }];
      [1, -1].forEach(function (c) { M.liste = 0; boule(M, [10.6 * c, 1.3, -1.5], [0.2, 0.1, 0.09], P.optique, 8, 5); }); M.liste = 1;
      K.phare = { x: -10.6, y: 1.3, z: -1.6, pente: -6, long: 60 }; K.echFeux = 2.2; K.traine = [{ x: 0, y: -1.2, z: 6 }]; K.verre = 0x1c2a30;

      return function (L) {
        var vaA = doux([[-9, -0.55], [-6.8, -0.62], [-4, -0.72], [0, -0.66], [4, -0.42], [7.4, 0.12], [11.3, 0.9]], 8), vaB = doux([[-9, -0.36], [-6.8, -0.42], [-4, -0.5], [0, -0.42], [4, -0.16], [7.4, 0.42], [11.3, 1.3]], 8);
        peau.fond(L.fond, 0.33, 0); [zD, zB, zV, zH, zN, zG, zS].forEach(function (z) { z.fond(L.fond, 0.33, 0); });
        peau.forme(vaB.concat([[11.3, -3], [-9, -3]]), { c: L.b }); peau.forme(vaA.concat([[11.3, -3], [-9, -3]]), { c: L.ventre });
        /* bande diagonale derrière l'aile */
        peau.forme([[3.1, 1.6], [4.3, 1.6], [2.9, -0.6], [1.7, -0.6]], { c: L.a }); peau.forme([[4.5, 1.6], [4.75, 1.6], [3.35, -0.6], [3.1, -0.6]], { c: L.a });
        peau.forme(vaA.concat([[11.3, -3], [-9, -3]]), { c: L.ventre });
        /* antireflet du nez */
        peau.forme([{ z: -8.6, t: 1 }, { z: -8.6, t: 0.88 }, { z: -7.6, t: 0.86 }, { z: -6.2, t: 0.83 }, { z: -6.2, t: 1 }], { c: L.c, r: 0.85 });
        [zD, zB].forEach(function (z) { [1, -1].forEach(function (c) {
          z.forme(ligne([[11.2 * c, -3], [15 * c, -3], [15 * c, 4], [10.4 * c, 4]], true), { c: L.a }); z.forme(ligne([[10.5 * c, -3], [10.9 * c, -3], [10.1 * c, 4], [9.7 * c, 4]], true), { c: L.a });
          z.forme(ligne([[10.95 * c, -3], [11.15 * c, -3], [10.35 * c, 4], [10.15 * c, 4]], true), { c: L.b });
        }); });
        zB.texte('GG-PEL', -6.6, 0.25, 1.9, { sens: [-1, 0], haut: [0, -1], c: L.encre });
        zV.forme(ligne([[4, 2.1], [12, 4.4], [12, 7], [4, 7]], true), { c: L.a }); zV.forme(ligne([[4, 1.8], [12, 4.1], [12, 4.3], [4, 2.0]], true), { c: L.b });
        zV.sur('c', function (c) { c.translate(9.0, 2.75); c.scale(1.7, -1.7); pelicanDessin(c, L.encre, L.a); });
        [1, -1].forEach(function (c) { zH.forme(ligne([[3.7 * c, 8], [6 * c, 8], [6 * c, 12], [3.3 * c, 12]], true), { c: L.a }); zH.forme(ligne([[3.35 * c, 8], [3.55 * c, 8], [3.15 * c, 12], [2.95 * c, 12]], true), { c: L.a }); });
        zN.forme(rect(-5, 0.0, 2, 0.42), { c: L.a }); zN.forme(rect(-5, 1.58, 2, 2), { c: L.a }); zN.forme(rect(-5, 0.86, -2.5, 1.14), { c: L.c, r: 0.85 });
        zG.forme(rect(-3, 0, 3, 0.5), { c: L.ventre }); zG.forme(rect(-3, 1.5, 3, 2), { c: L.ventre }); zS.forme(rect(-3, 0, 3, 0.45), { c: L.ventre }); zS.forme(rect(-3, 1.55, 3, 2), { c: L.ventre });
        zC.fond(L.fond, 0.2, 0); zC.forme(rect(0, 0, 0.5, 1), { c: L.a }); zC.forme(rect(0.5, 0, 0.6, 1), { c: L.b });
        zP.fond('#26292e', 0.5, 0); zP.forme(rect(0.86, 0, 0.92, 1), { c: '#d8342a' }); zP.forme(rect(0.92, 0, 1, 1), { c: '#f3f3f0' }); zT.fond(L.ventre, 0.4, 0); zT.trait(rect(0.04, 0.05, 0.96, 0.46), TOLE); zT.trait(rect(0.04, 0.55, 0.96, 0.96), TOLE);
        /* suie des échappements sur les fuseaux moteurs et l'aile */
        [[0.55, 0.78], [1.22, 1.45]].forEach(function (b) { zN.degrade(-2.6, 0, 1.4, 0, [[0, 'rgba(24,20,18,.6)'], [0.4, 'rgba(34,28,26,.3)'], [1, 'rgba(34,28,26,0)']], rect(-2.6, b[0], 1.4, b[1])); });
        [1, -1].forEach(function (c) { [3.2, 4.6].forEach(function (x) { zD.degrade(-1.7, 0, 2.3, 0, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0)']]); zD.sur('c', function (k) { var g = k.createLinearGradient(0, -1.6, 0, 2.4); g.addColorStop(0, 'rgba(34,28,24,.38)'); g.addColorStop(1, 'rgba(34,28,24,.05)'); k.fillStyle = g; k.rect(x * c - 0.2, -1.6, 0.42, 4); k.fill(); }); }); });
        /* tôlerie */
        [-6.95, -4.9, -3.4, -1.9, -0.4, 1.1, 2.6, 4.1, 5.6, 7.1, 8.6].forEach(function (z) { peau.cercle(z, TOLE); peau.cercle(z + 0.07, RIVET); peau.cercle(z - 0.07, RIVET); });
        [0.36, 0.5, 0.66, 0.85].forEach(function (t) { peau.trait([{ z: -6.9, t: t }, { z: 9.6, t: t }], RIVET); }); peau.trait([{ z: -8, t: 3 / n }, { z: 10.6, t: 3 / n }], { c: 'rgba(10,10,14,.4)', l: 2 });
        [zD, zB].forEach(function (z) { [1, -1].forEach(function (c) { for (var x = 1.45; x < 13.6; x += 1.01) { z.tole([[x * c, -3], [x * c, 4]]); z.trait(ligne([[x * c + 0.1, -1.5], [x * c + 0.1, 1.1]]), RIVET); } z.tole([[1.4 * c, -1.1], [13.6 * c, -0.9]], 0, 0.08); z.tole([[1.4 * c, 0.35], [13.6 * c, 0.2]], 0, 0.08); }); });
        for (var x = 0.7; x < 4.9; x += 0.7) [1, -1].forEach(function (c) { zH.tole([[x * c, 8], [x * c, 12]], 0.07); }); for (x = 1.4; x < 5.2; x += 0.62) zV.tole([[5 + (x - 1) * 0.55, x], [11.6, x]], 0, 0.07);
        [-3.9, -2.4, -0.9].forEach(function (z) { zN.trait(ligne([[z, 0], [z, 2]]), TOLE); }); zN.trait(ligne([[-4.6, 0.62], [0.6, 0.62]]), TOLE); zN.trait(ligne([[-4.6, 1.38], [0.6, 1.38]]), TOLE);
        peau.trait(doux([[3.75, 0.6], [4.75, 0.6], [4.8, 0.5], [4.8, -0.85], [3.7, -0.85], [3.7, 0.5]], 4, true), TOLE, 0, true);
        /* lettrages */
        peau.texte('PÉLICAN', -1.85, 0.34, 0.58, { c: L.encre, police: POLICE_I, espace: 0.06 }); peau.texte('GG-PEL', 6.1, 0.56, 0.42, { c: L.encre, police: POLICE_I }); peau.texte('GGgames', -7.35, -0.24, 0.22, { c: L.encre, police: POLICE_I });
        /* ombres douces : sous l'aile, sous les moteurs */
        zF.degrade(0, 1, 0, 0.8, [[0, 'rgba(10,10,14,.5)'], [1, 'rgba(10,10,14,0)']], rect(-1.8, 0.8, 2.3, 1)); zF.degrade(0, 1, 0, 1.2, [[0, 'rgba(10,10,14,.5)'], [1, 'rgba(10,10,14,0)']], rect(-1.8, 1, 2.3, 1.2));
        /* vitrages */
        var glaces = [
          [[{ z: -6.5, t: 0.985 }, { z: -6.47, t: 0.9 }, { z: -6.3, t: 0.82 }, { z: -5.98, t: 0.825 }, { z: -5.78, t: 0.88 }, { z: -5.76, t: 0.985 }], 0],
          [doux([[-6.12, 0.2], [-5.6, 0.18], [-5.52, 0.25], [-5.52, 0.72], [-5.66, 0.78], [-5.98, 0.5]], 4, true), 0], [doux([[-5.4, 0.18], [-4.9, 0.18], [-4.84, 0.25], [-4.84, 0.72], [-4.92, 0.8], [-5.34, 0.8], [-5.42, 0.72]], 4, true), 0]];
        [-4.05, 2.55].forEach(function (z) { glaces.push([doux([[z - 0.17, 0.08], [z, 0.02], [z + 0.17, 0.08], [z + 0.2, 0.28], [z + 0.17, 0.48], [z, 0.54], [z - 0.17, 0.48], [z - 0.2, 0.28]], 4, true), 0]); });
        glaces.forEach(function (g) { peau.trait(g[0], { c: '#17191d', l: 8, h: 104 }, g[1], true); }); glaces.forEach(function (g) { peau.forme(g[0], { trou: true }, g[1]); });
        /* découpes : soutes, logement avant */
        soutes.forEach(function (q) { zF.forme(rect(q[0], tI, q[1], tE), { trou: true }); zF.forme(rect(q[0], 2 - tE, q[1], 2 - tI), { trou: true }); });
        zF.forme(rect(pn[0], 0, pn[1], tN), { trou: true }); zF.forme(rect(pn[0], 2 - tN, pn[1], 2), { trou: true });
      };
    }
  };

  /* ============================================================ COMÈTE — biréacteur moyen-courrier */

  FICHES.comete = {
    nom: 'Comète', immat: 'GG-CMT',
    livrees: [
      { nom: 'Nuit étoilée', fond: '#f5f6f8', a: '#14235c', b: '#2f6fd6', c: '#f6c445', encre: '#14235c', aile: '#c3c9d0' },
      { nom: 'Riviera', fond: '#fbf8f1', a: '#0f7f8c', b: '#4cc7c2', c: '#ff7d5c', encre: '#0b5661', aile: '#c6cccf' },
      { nom: 'Corail', fond: '#fdfaf6', a: '#c22a45', b: '#f07a55', c: '#ffd9a0', encre: '#8f1c32', aile: '#cbcccf' }
    ],
    roues: [{ x: 0, y: -3.72, z: -11.4, rayon: 0.38 }, { x: -3.8, y: -3.8, z: 1.25, rayon: 0.58 }, { x: 3.8, y: -3.8, z: 1.25, rayon: 0.58 }],
    ombre: [2.6, -16.5, 13],
    derive: [1.9, 7.6, 12, 19.6], plie: [0.62, 2.35, 13.4, 13.5], racle: [[-5.75, -2.58, -3.2], [5.75, -2.58, -3.2], [0, -2.38, 1]],
    camera: { pilote: { x: -0.53, y: 0.9, z: -14.9, fov: 62, tangage: -2 }, poursuite: { recul: 52, haut: 11.5 }, aile: { x: -3.3, y: 1.7, z: 11.5, vers: { x: -9.5, y: -0.9, z: -1.5 } }, tour: { x: 66, y: 7, z: -130, fov: 28 } },
    construire: function (K) {
      var M = K.M, A = K.A, P = K.P, S = K.S, eco = K.eco, R = K.roues, L, n = eco ? 9 : 13;
      var F = new Fuseau([
        { z: -17.55, b: -0.72, h: -0.54, l: 0.09, m: -0.63, eb: 2, eh: 2 }, { z: -17.42, b: -1.0, h: -0.26, l: 0.37, m: -0.62 }, { z: -17.05, b: -1.3, h: 0.07, l: 0.74, m: -0.58 }, { z: -16.4, b: -1.56, h: 0.46, l: 1.14, m: -0.48 }, { z: -15.9, b: -1.69, h: 0.73, l: 1.36, m: -0.38, eh: 2.15 },
        { z: -15.2, b: -1.82, h: 1.24, l: 1.58, m: -0.26, eh: 2.2 }, { z: -14.4, b: -1.92, h: 1.66, l: 1.76, m: -0.14, eh: 2.1 }, { z: -13.3, b: -2.0, h: 1.93, l: 1.9, m: -0.04, eh: 2 }, { z: -11.8, b: -2.05, h: 2.05, l: 1.97, m: 0 }, { z: 7.5, b: -2.05, h: 2.05, l: 1.97, m: 0 },
        { z: 10, b: -1.9, h: 2.05, l: 1.94, m: 0.05 }, { z: 12.5, b: -1.42, h: 2.02, l: 1.8, m: 0.25 }, { z: 15, b: -0.62, h: 1.92, l: 1.42, m: 0.6 }, { z: 17.2, b: 0.12, h: 1.72, l: 0.92, m: 0.9 }, { z: 18.9, b: 0.62, h: 1.46, l: 0.47, m: 1.04 }, { z: 19.75, b: 0.82, h: 1.28, l: 0.24, m: 1.05 }
      ], n);
      var zF1 = A.zone(8, 8, 2032, 560, -17.6, 1.2, 0, 2), zF2 = A.zone(8, 576, 2032, 560, 1.2, 19.9, 0, 2), peau = new Peau(F, [zF1, zF2]);
      var zD = A.zone(8, 1144, 1000, 420, 0, 16, -5.8, 4.7), zB = A.zone(1016, 1144, 1016, 292, 0, 16, -5.8, 4.7);
      var zV = A.zone(8, 1572, 560, 466, 9.2, 20.1, 7.9, 1.3), zH = A.zone(576, 1572, 440, 300, 0, 6.5, 14.3, 19.7), zW = A.zone(576, 1880, 300, 160, 2.4, 5.4, 2.3, -0.25);
      var zN = A.zone(1024, 1444, 560, 200, -6.4, -2.3, 0, 2), zS = A.zone(1024, 1652, 120, 60, 0, 1, 0, 1), zT = A.zone(1150, 1652, 120, 60, 0, 1, 0, 1), zK = A.zone(1024, 1720, 560, 200, -6.6, 5.6, 0, 2);
      var OS = function (nn, par) { return [S.ajoute(nn + 'D', par), S.ajoute(nn + 'G', par)]; };

      /* fuselage */
      M.liste = 1;
      F.peau(M, eco ? [-17.55, -17.42, -17.05, -16.4, -15.9, -15.2, -14.4, -13.3, -11.8, -5, 1.2] : [-17.55, -17.53, -17.48, -17.42, -17.28, -17.05, -16.75, -16.4, -16.15, -15.9, -15.55, -15.2, -14.8, -14.4, -13.9, -13.3, -12.5, -11.8, -9, -4, 1.2], peau.uv());
      F.peau(M, eco ? [1.2, 7.5, 10, 12.5, 15, 17.2, 18.9, 19.75] : [1.2, 5, 7.5, 8.8, 10, 11.3, 12.5, 13.7, 15, 16.1, 17.2, 18.1, 18.9, 19.4, 19.75], function (z, t, c, s) { zF2.uv(z, c > 0 ? t : 2 - t, s); });
      tour(M, [[0, 0.24], [-0.25, 0.19], [-0.25, 0.001]], [0, 1.05, 19.76], [0, 0, 1], 12, P.sombre);
      /* carénage ventral */
      var Kv = new Fuseau([{ z: -6.5, b: -2.0, h: -1.2, l: 0.6, m: -1.6, eb: 2.4, eh: 2.4 }, { z: -5.6, b: -2.16, h: -0.9, l: 1.55, m: -1.5, eb: 2.8 }, { z: -4, b: -2.32, h: -0.6, l: 2.12, m: -1.35, eb: 3 }, { z: 0, b: -2.36, h: -0.55, l: 2.2, m: -1.35 }, { z: 2.6, b: -2.3, h: -0.6, l: 2.1, m: -1.35 }, { z: 4.4, b: -2.14, h: -0.9, l: 1.6, m: -1.5 }, { z: 5.5, b: -2.0, h: -1.3, l: 0.5, m: -1.7 }], eco ? 7 : 10);
      Kv.peau(M, eco ? [-6.5, -5.6, -4, 0, 2.6, 4.4, 5.5] : [-6.5, -6.2, -5.6, -4.8, -4, -2, 0, 1.4, 2.6, 3.6, 4.4, 5.1, 5.5], function (z, t, c, u) { zK.uv(z, c > 0 ? t : 2 - t, u); });

      /* voilure en flèche */
      M.liste = 0;
      var v1 = { de: 2.35, a: 5.75, s: 0.74, os: OS('voletI') }, v2 = { de: 6.0, a: 11.9, s: 0.75, os: OS('voletE') }, ail = { de: 12.1, a: 15.35, s: 0.74, os: OS('aileron') };
      var b1 = { de: 2.6, a: 4.95, s: 0.12, os: OS('becI') }, b2 = { de: 6.75, a: 15.5, s: 0.14, os: OS('becE') };
      var ae1 = OS('aeroI'), ae2 = OS('aeroE');
      paire(M, [{ x: 0, y: -1.2, z: -5.7, c: 7.7, ep: 0.15, cb: 0.012, v: 3 }, { x: 1.9, y: -1.12, z: -4.65, c: 6.65, ep: 0.145, v: 3 }, { x: 2.35, y: -1.09, z: -4.36, c: 6.33, ep: 0.14, v: 2.6 }, { x: 5.9, y: -0.86, z: -2.5, c: 4.25, ep: 0.118, v: 1.2 }, { x: 15.7, y: -0.1, z: 2.55, c: 1.66, ep: 0.105, v: -1.2 }],
        { nc: eco ? 6 : 10, gouvernes: [v1, v2, ail], becs: [b1, b2], sup: eco ? [] : [9, 12.1], uv: function (f, x, y, z, u) { (f > 0 ? zD : zB).uv(abs(x), z, u); } }, function (a, c) {
          var s = c > 0 ? 0 : 1;
          function ch(g, dh) { var h = a.charniere(g, dh); S.charniere(g.os[s], c > 0 ? h : h.reverse()); }
          ch(v1, -0.04); ch(v2, -0.04); ch(ail); ch(b1, -0.03); ch(b2, -0.03);
          var uvD = function (f, x, y, z, u) { zD.uv(abs(x), z, u); }, h;
          M.os = ae1[s]; h = a.plaque(M, 3.3, 5.7, 0.61, 0.735, 1, 0.014, uvD); S.charniere(M.os, c > 0 ? h : h.reverse());
          M.os = ae2[s]; h = a.plaque(M, 6.2, 11.7, 0.58, 0.745, 1, 0.012, uvD); S.charniere(M.os, c > 0 ? h : h.reverse()); M.os = 0;
          /* sabots de volets */
          [[4.6, 0.6, 1.95], [7.7, 0.95, 1.7], [10.7, 2.05, 1.4]].forEach(function (q) { var y = a.peauPt(q[0], 0.72, -1, [0, 0, 0], 0)[1]; new Fuseau([{ z: -1.1, b: 0.02, h: 0.1, l: 0.02, m: 0.05 }, { z: -0.7, b: -0.14, h: 0.12, l: 0.11, m: 0 }, { z: 0.3, b: -0.24, h: 0.12, l: 0.15 }, { z: 1.0, b: -0.16, h: 0.08, l: 0.11 }, { z: 1.75, b: 0.0, h: 0.05, l: 0.01, m: 0.02 }], 4).peau(M, eco ? [-1.1, -0.7, 0.3, 1, 1.75] : [-1.1, -1.0, -0.7, -0.2, 0.3, 0.7, 1.0, 1.4, 1.75], function (z, t, k, u) { zK.uv(4.5, 1, u); }, { x: q[0] * 0.995 * c, y: y + 0.02, dz: q[1] + 0.35 }); });
          /* ailette de saumon */
          new Aile([{ x: 15.68, y: -0.102, z: 2.54, c: 1.67, ep: 0.105, v: -1.2, r: 4 }, { x: 16.05, y: -0.03, z: 2.8, c: 1.52, r: 24 }, { x: 16.34, y: 0.2, z: 3.08, c: 1.36, r: 52 }, { x: 16.55, y: 0.6, z: 3.42, c: 1.18, r: 68, ep: 0.09 }, { x: 16.98, y: 2.1, z: 4.52, c: 0.55, r: 74, ep: 0.08 }], { cote: c, nc: eco ? 5 : 8, uv: function (f, x, y, z, u) { zW.uv(z, y, u); }, bout: 0.05 }).construire(M);
        });

      /* nacelles : lèvre polie, capot, inverseur coulissant, soufflante, tuyère */
      var ny = -1.42, lz = -6.35, sg = eco ? 16 : 24; K.helices = []; K.jet = true;
      [5.75, -5.75].forEach(function (x, i) {
        function uvN(Q, u, j, c) { zN.uv(Q[2], c * 2, u); }
        tour(M, [[0.35, 0.80], [0.12, 0.815], [0.03, 0.86], [0, 0.92], [0.035, 0.985], [0.14, 1.045]], [x, ny, lz], [0, 0, 1], sg, P.alu);
        tour(M, [[1.1, 0.80], [0.35, 0.80]], [x, ny, lz], [0, 0, 1], sg, P.gris);
        tour(M, [[0.14, 1.045], [0.45, 1.105], [1.0, 1.135], [1.7, 1.13], [2.25, 1.085]], [x, ny, lz], [0, 0, 1], sg, uvN);
        tour(M, [[2.2, 1.0], [3.3, 0.86]], [x, ny, lz], [0, 0, 1], eco ? 12 : 18, P.noir);
        M.os = S.ajoute('inv' + i, 0); K.gouvernes.push({ os: M.os, de: 'inverseurs', k: 0, tz: 0.62 });
        tour(M, [[2.25, 1.02], [2.255, 1.085], [2.9, 1.01], [3.5, 0.9], [3.86, 0.815], [3.86, 0.785], [3.3, 0.8]], [x, ny, lz], [0, 0, 1], sg, function (Q, u, j, c) { if (j > 4.5) P.noir(Q, u); else uvN(Q, u, j, c); }, { dur: [1, 4, 5] }); M.os = 0;
        tour(M, [[2.8, 0.62], [3.6, 0.6], [4.35, 0.44], [4.36, 0.41], [4.1, 0.4]], [x, ny, lz], [0, 0, 1], eco ? 12 : 16, P.acier, { dur: [2, 3] });
        tour(M, [[4.0, 0.3], [4.5, 0.22], [5.0, 0.02]], [x, ny, lz], [0, 0, 1], 12, P.brule);
        tour(M, [[3.2, 0.001], [3.2, 0.84]], [x, ny, lz], [0, 0, -1].map(function (q) { return -q; }), 16, P.sombre);
        tour(M, [[1.12, 0.001], [1.12, 0.805]], [x, ny, lz], [0, 0, 1], 18, P.sombre);
        var h = S.ajoute('soufflante' + i, 0, [x, ny, lz + 0.9], [0, 0, 1]), nb1 = eco ? 14 : 20, k; M.os = h;
        tour(M, [[-0.46, 0.001], [-0.42, 0.075], [-0.28, 0.175], [-0.1, 0.24], [0.04, 0.26]], [x, ny, lz + 0.9], [0, 0, 1], 14, function (Q, u, j, c) { zS.uv(c, 1 - j / 4, u); });
        for (k = 0; k < nb1; k++) (function (a0) { grille(M, 4, 2, function (r, c, s) { var t = r / 3, q = mel(0.24, 0.79, t), w = mel(0.075, 0.15, t), v_ = mel(0.5, 1.05, t), a = a0 + t * 0.16, d = (c - 0.5) * 2 * w; s[0] = x + cos(a) * q - sin(a) * d * sin(v_); s[1] = ny + sin(a) * q + cos(a) * d * sin(v_); s[2] = lz + 0.9 + d * cos(v_); }, function (r, c, p, u, Q) { P.lame(Q, u); }, { teinte: function (r, c) { return 0.75 + 0.25 * c; } }); })(k / nb1 * 2 * PI);
        M.os = 0; K.helices.push({ os: h, x: x, y: ny, z: lz + 0.72, R: 0.79, r0: 0.26, n: nb1, sens: 1, corde: 0.12, fixe: true });
        /* mât réacteur */
        new Fuseau([{ z: -5.35, b: -0.5, h: -0.28, l: 0.03, m: -0.35, eb: 3, eh: 2.2 }, { z: -4.8, b: -0.6, h: -0.2, l: 0.13 }, { z: -3.4, b: -0.9, h: -0.22, l: 0.19, m: -0.45 }, { z: -2.4, b: -1.25, h: -0.5, l: 0.2, m: -0.8 }, { z: -1.0, b: -1.3, h: -0.95, l: 0.17, m: -1.1 }, { z: 0.6, b: -1.02, h: -0.95, l: 0.03, m: -0.98 }], 5).peau(M, eco ? [-5.35, -4.8, -3.4, -2.4, -1, 0.6] : [-5.35, -5.2, -4.8, -4.1, -3.4, -2.9, -2.4, -1.7, -1.0, -0.2, 0.6], function (z, t, k, u) { zK.uv(4.5, 1, u); }, { x: x });
        /* ailette de nacelle, côté fuselage */
        lame(M, x - (x > 0 ? 0.78 : -0.78), ny + 0.72, lz + 1.1, 0.24, 0.8, function (Q, u) { zK.uv(4.5, 1, u); }, { fleche: 1.6, bout: 0.3 });
      });

      /* empennage */
      M.liste = 1;
      var dir = { sym: 1, de: 0.75, a: 5.6, s: 0.68, os: S.ajoute('direction') }, pro = { sym: 1, de: 0.95, a: 6.05, s: 0.7, os: OS('profondeur') };
      L = new Aile([{ y: 1.55, z: 11.3, c: 6.9, ep: 0.07, r: 90 }, { y: 2.3, z: 12.45, c: 5.75, ep: 0.1 }, { y: 7.2, z: 16.75, c: 2.45, ep: 0.1 }, { y: 7.55, z: 17.1, c: 2.15 }], { nc: eco ? 6 : 9, gouvernes: [dir], uv: function (f, x, y, z, u) { zV.uv(z, y, u); }, bout: 0.16 });
      L.construire(M); S.charniere(dir.os, L.charniere(dir));
      paire(M, [{ x: 0, y: 0.98, z: 14.5, c: 4.0, ep: 0.1 }, { x: 0.95, y: 1.04, z: 15.0, c: 3.45 }, { x: 6.05, y: 1.45, z: 18.0, c: 1.4, ep: 0.095 }, { x: 6.2, y: 1.462, z: 18.1, c: 1.3 }], { nc: eco ? 6 : 9, gouvernes: [pro], uv: function (f, x, y, z, u) { zH.uv(abs(x), z, u); }, bout: 0.09 },
        function (a, c) { S.charniere(pro.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(pro) : a.charniere(pro).reverse()); });
      /* antennes, sondes, dôme de liaison */
      lame(M, 0, 2.0, -8.5, 0.34, 0.34, P.blanc); lame(M, 0, 2.0, 3.5, 0.34, 0.34, P.blanc); lame(M, 0, -2.0, -8.8, -0.3, 0.32, P.blanc);
      new Fuseau([{ z: -1.1, b: -0.1, h: 0.0, l: 0.1, m: -0.02 }, { z: -0.6, b: -0.1, h: 0.2, l: 0.42, m: 0 }, { z: 0.5, b: -0.1, h: 0.22, l: 0.45 }, { z: 1.5, b: -0.1, h: 0.0, l: 0.08 }], 5).peau(M, [-1.1, -0.95, -0.6, 0, 0.5, 1.0, 1.5], function (z, t, k, u) { P.blanc(null, u); }, { y: 2.02, dz: 6.8 });
      [1, -1].forEach(function (c) { tube(M, [[1.12 * c, -0.75, -16.35], [1.24 * c, -0.76, -16.42], [1.25 * c, -0.76, -16.7]], 0.015, 0.03, 5, P.alu); });
      boule(M, [0, 2.09, 0], [0.09, 0.09, 0.14], P.rouge, 8, 5); boule(M, [0, -2.4, 0], [0.09, 0.08, 0.14], P.rouge, 8, 5);

      /* train */
      K.train = [];
      var w0 = R[0], y0 = w0.y + w0.rayon, piv = [0, -1.5, w0.z + 0.05], r0 = S.ajoute('retrait0', 0, piv, [1, 0, 0]), j0 = S.ajoute('jambe0', 'retrait0', [0, y0, w0.z], [0, 1, 0]);
      M.os = r0; tube(M, [[0, -1.5, w0.z + 0.05], [0, y0 + 0.75, w0.z + 0.02]], 0.1, 0.1, 9, P.blanc); tube(M, [[0, y0 + 0.95, w0.z], [0, -1.65, w0.z - 0.85]], 0.045, 0.045, 6, P.blanc); [1, -1].forEach(function (c) { boule(M, [0.17 * c, y0 + 1.0, w0.z - 0.12], [0.1, 0.1, 0.06], P.optique, 10, 6); });
      M.os = j0; tube(M, [[0, y0 + 1.0, w0.z + 0.02], [0, y0, w0.z]], 0.065, 0.065, 9, P.chrome); tube(M, [[-0.24, y0, w0.z], [0.24, y0, w0.z]], 0.05, 0.05, 7, P.acier);
      M.os = S.ajoute('roue0', 'jambe0', [0, y0, w0.z], [1, 0, 0]); [1, -1].forEach(function (c) { roue(M, P, [0.22 * c, y0, w0.z], w0.rayon, 0.11, eco ? 10 : 14); });
      K.train.push({ jambe: j0, roue: M.os, rayon: w0.rayon, orientable: true, braque: 0.9 }); M.os = 0;
      boite(M, [0, -1.5, -12.55], [0.72, 0.8, 2.6], P.sombre, { sansDessous: true });
      var pn = [-13.75, -11.2], tN = 0.062;
      [1, -1].forEach(function (c) { M.os = S.ajoute('porteN' + c, 0); S.charniere(M.os, F.porte(M, pn[0], pn[1], 0.002, tN, c, function (z, t, cc, u) { zT.uv((z - pn[0]) / (pn[1] - pn[0]), t / tN, u); }, { r: 5, c: 3 })[1]); K.portes.push({ os: M.os, k: c * 96 * RAD }); M.os = 0; });
      /*
       * Jambes principales. L'aile n'a là que trente centimètres d'épaisseur : en se couchant, la jambe avance un peu (AV) vers le plus épais, remonte (MO), et s'allonge (AL) pour poser ses roues
       * sous le plancher de la cabine. Rentrée, rien n'en dépasse : ni dessus, ni dessous, où sa trappe ferme le logement.
       */
      var jb = [], pb = [0.2, 1.8], tB0 = 0.002, tB1 = 0.215, YP = -1.17, AV = 0.3, MO = 0.06, AL = 0.8, COU = 80, trappe = function (Q, u) { zB.uv(4.8, -0.6, u); };
      boite(M, [0, -1.72, 1.0], [3.1, 0.9, 1.5], P.sombre, { sansDessous: true });
      [1, 2].forEach(function (i) {
        var w = R[i], c = w.x < 0 ? -1 : 1, y = w.y + w.rayon, p = [w.x, YP, w.z], b = S.ajoute('bras' + i, 0, p, [0, 0, 1]), j = S.ajoute('jambe' + i, 'bras' + i, [w.x, y, w.z], [0, 1, 0]);
        M.os = b; tube(M, [p, [w.x, y + 0.72, w.z]], 0.12, 0.12, 10, P.blanc, { bouts: true }); tube(M, [[w.x, y + 0.95, w.z - 0.05], [w.x, YP - 0.04, w.z - 0.6]], 0.05, 0.05, 7, P.blanc);
        boite(M, [w.x + 0.145 * c, (YP + y + 0.28) / 2, w.z], [0.03, YP - y - 0.28, 0.95], trappe);
        jb.push({ b: b, j: j, c: c, suivre: contrefiche(M, S, 'bielle' + i, b, [w.x - 1.15 * c, -1.2, w.z + 0.02], [w.x, y + 1.0, w.z + 0.02], 0.06, 7, P.blanc) });
        M.os = j; tube(M, [[w.x, y + 0.9 + AL, w.z], [w.x, y, w.z]], 0.092, 0.092, 10, P.chrome); tube(M, [[w.x - 0.42, y, w.z], [w.x + 0.42, y, w.z]], 0.075, 0.075, 8, P.acier); tube(M, [[w.x, y + 0.75, w.z + 0.12], [w.x, y + 0.4, w.z + 0.34], [w.x, y + 0.08, w.z + 0.1]], 0.05, 0.03, 5, P.acier);
        M.os = S.ajoute('roue' + i, 'jambe' + i, [w.x, y, w.z], [1, 0, 0]); [1, -1].forEach(function (k) { roue(M, P, [w.x + 0.43 * k, y, w.z], w.rayon, 0.2, eco ? 12 : 18); });
        K.train.push({ jambe: j, roue: M.os, rayon: w.rayon }); M.os = 0;
        M.os = S.ajoute('porteV' + i, 0); S.charniere(M.os, Kv.porte(M, pb[0], pb[1], tB0, tB1, c, function (z, t, cc, u) { zT.uv((z - pb[0]) / (pb[1] - pb[0]), t / tB1, u); }, { r: 3, c: 5, dec: 0.015 })[0]); K.portes.push({ os: M.os, k: -c * 82 * RAD, ventre: true }); M.os = 0;
      });
      K.rentrer = function (t, os, r) {
        var i, pt = lisse(0, 0.22, t), jt = lisse(0.2, 0.86, t), pv = pt * (1 - lisse(0.88, 1, t) * 0.97);
        for (i = 0; i < K.portes.length; i++) os[K.portes[i].os].angle = K.portes[i].k * (K.portes[i].ventre ? pv : pt);
        os[r0].angle = (1 - jambe(r, 0, jt)) * 97 * RAD;
        for (i = 0; i < 2; i++) { var J = jb[i], o = os[J.b], q = 1 - jambe(r, i + 1, jt); o.angle = -J.c * q * COU * RAD; o.tx = J.c * q * 0.1; o.ty = q * MO; o.tz = -q * AV; os[J.j].ty -= q * AL; J.suivre(os); }
      };

      K.gouvernes.push({ os: ail.os[0], de: 'aileron', k: -20 * RAD }, { os: ail.os[1], de: 'aileron', k: 20 * RAD },
        { os: v1.os[0], de: 'volets', k: 34 * RAD, tz: 0.62, ty: -0.16 }, { os: v1.os[1], de: 'volets', k: 34 * RAD, tz: 0.62, ty: -0.16 }, { os: v2.os[0], de: 'volets', k: 34 * RAD, tz: 0.42, ty: -0.1 }, { os: v2.os[1], de: 'volets', k: 34 * RAD, tz: 0.42, ty: -0.1 },
        { os: b1.os[0], de: 'volets', k: -22 * RAD, tz: -0.2, ty: -0.1, vite: true }, { os: b1.os[1], de: 'volets', k: -22 * RAD, tz: -0.2, ty: -0.1, vite: true }, { os: b2.os[0], de: 'volets', k: -22 * RAD, tz: -0.12, ty: -0.055, vite: true }, { os: b2.os[1], de: 'volets', k: -22 * RAD, tz: -0.12, ty: -0.055, vite: true },
        { os: ae1[0], de: 'aerofreins', k: -45 * RAD }, { os: ae1[1], de: 'aerofreins', k: -45 * RAD }, { os: ae2[0], de: 'aerofreins', k: -48 * RAD, roulis: 1 }, { os: ae2[1], de: 'aerofreins', k: -48 * RAD, roulis: -1 },
        { os: pro.os[0], de: 'profondeur', k: -24 * RAD }, { os: pro.os[1], de: 'profondeur', k: -24 * RAD }, { os: dir.os, de: 'direction', k: 24 * RAD });
      K.coulDisque = '#5d6670'; K.echFeux = 2.6; K.hublots = 1.6; K.traine = [{ x: 0, y: 1, z: 19.8 }];
      K.feux = [{ x: -16.3, y: 0.08, z: 3.0, t: 'rouge' }, { x: 16.3, y: 0.08, z: 3.0, t: 'vert' }, { x: 0, y: 1.05, z: 19.95, t: 'blanc' }, { x: 0, y: 2.24, z: 0, t: 'balise' }, { x: 0, y: -2.52, z: 0, t: 'balise' }, { x: -16.4, y: 0.12, z: 4.4, t: 'eclat' }, { x: 16.4, y: 0.12, z: 4.4, t: 'eclat' }, { x: -2.35, y: -1.05, z: -4.55, t: 'phare' }, { x: 2.35, y: -1.05, z: -4.55, t: 'phare' }];
      K.phare = { x: 0, y: -1.8, z: -11.6, pente: -4, long: 90 };

      return function (L) {
        peau.fond(L.fond, 0.26, 0); zD.fond(L.aile, 0.36, 0.15); zB.fond(L.aile, 0.4, 0.1); zH.fond(L.aile, 0.36, 0.1); zW.fond(L.a, 0.28, 0); zV.fond(L.a, 0.26, 0); zN.fond(L.fond, 0.24, 0); zK.fond('#dfe3e8', 0.35, 0); zT.fond('#dfe3e8', 0.35, 0);
        /* ventre gris perle, arrière couleur, traînes de comète qui filent vers l'avant */
        peau.forme([[-18, -1.35], [20, -1.35], [20, -4], [-18, -4]], { c: '#dfe3e8' });
        peau.forme(doux([[7.2, 2.4], [8.2, 1.2], [10.2, 0.0], [13.0, -1.0], [16.4, -1.8]], 8).concat([[21, -2], [21, 2.6]]), { c: L.a });
        [[0.95, 1.5, 7.9, -1.5, 0.05], [0.6, 1.15, 8.9, -5.5, 0.075], [0.18, 0.7, 10.2, -9.5, 0.05], [-0.28, 0.1, 11.6, -4.5, 0.085], [-0.72, -0.45, 13.2, 0.6, 0.055]].forEach(function (t, i) {
          var pl = doux([[t[3], t[0]], [mel(t[3], t[2], 0.5), t[0] + 0.02], [t[2] + 1.8, t[1]]], 10), h = pl.map(function (p, j) { return [p[0], p[1] + t[4] * j / pl.length * 2.6]; }).reverse();
          peau.forme(pl.concat(h), { c: i % 2 ? L.b : L.a });
        });
        var alea = hasard(11), i; for (i = 0; i < 46; i++) { var zz = 9.5 + alea() * 9.5, yy = mel(F.f.b(zz) + 0.5, F.f.h(zz) - 0.25, alea()), r = 0.02 + alea() * 0.035; if (F.tDe(zz, yy) < 0.92) peau.forme([[zz - r * 2, yy], [zz, yy - r * 2], [zz + r * 2, yy], [zz, yy + r * 2]], { c: i % 4 ? '#ffffff' : L.c }); }
        zV.sur('c', function (c) { var g = c.createLinearGradient(12, 1.5, 19, 7.8); g.addColorStop(0, L.a); g.addColorStop(0.65, L.a); g.addColorStop(1, L.b); c.fillStyle = g; c.rect(8, 0, 14, 9); c.fill(); });
        zV.sur('c', function (c) { c.translate(16.45, 4.7); c.scale(2.5, -2.5); c.rotate(-0.42); cometeDessin(c, L.c, '#ffffff'); });
        for (i = 0; i < 16; i++) { var a_ = 13 + alea() * 6, b_ = 2 + alea() * 1.7, rr = 0.03 + alea() * 0.04; zV.forme(ligne([[a_ - rr, b_], [a_, b_ - rr], [a_ + rr, b_], [a_, b_ + rr]], true), { c: '#ffffff' }); }
        zW.forme(ligne([[2, 1.45], [6, 1.45], [6, 3], [2, 3]], true), { c: L.c });
        zN.forme(rect(-7, 0, -2, 0.55), { c: L.a }); zN.forme(rect(-7, 1.45, -2, 2), { c: L.a }); zN.forme(rect(-7, 0.55, -2, 0.6), { c: L.c }); zN.forme(rect(-7, 1.4, -2, 1.45), { c: L.c });
        zN.texte('GGgames', -4.75, 0.35, 0.16, { sens: [-1, 0], haut: [0, 1], c: '#fff', police: POLICE_I, large: 2.4 }); zN.texte('GGgames', -4.75, 1.65, 0.16, { sens: [1, 0], haut: [0, -1], c: '#fff', police: POLICE_I, large: 2.4 });
        zS.fond('#17191d', 0.4, 0); zS.forme(ligne([[0.2, 0], [0.3, 0], [0.75, 1], [0.55, 1]], true), { c: '#f4f4f4' });

        /* bords d'attaque polis, tôles d'aile, repères */
        zD.forme(ligne([[1.9, -4.7], [2.35, -4.42], [5.9, -2.56], [15.8, 2.5], [15.8, 2.75], [5.9, -2.04], [2.35, -3.7], [1.9, -3.95]], true), { c: '#dfe3e7', r: 0.2, m: 0.85 });
        zB.forme(ligne([[1.9, -4.7], [2.35, -4.42], [5.9, -2.56], [15.8, 2.5], [15.8, 2.65], [5.9, -2.2], [2.35, -3.95], [1.9, -4.15]], true), { c: '#dfe3e7', r: 0.2, m: 0.85 });
        [zD, zB].forEach(function (z) {
          for (var x = 2.9; x < 15.6; x += 1.27) { var a = x < 5.9 ? mel(-4.65, -2.5, (x - 1.9) / 4) : mel(-2.5, 2.55, (x - 5.9) / 9.8), b = x < 5.9 ? mel(2.0, 1.75, (x - 1.9) / 4) : mel(1.75, 4.2, (x - 5.9) / 9.8); z.tole([[x, a + 0.1], [x, b]], 0.08); }
          z.tole([[2, -3.2], [5.9, -1.45], [15.7, 2.8]]); z.tole([[2, 0.1], [5.9, 0.55], [15.7, 3.75]], 0, 0.1);
        });
        zD.trait(ligne([[2.2, -2.9], [5.9, -1.2], [11.8, 1.75], [11.8, 3.0], [5.9, 0.9], [2.2, 0.75]], true), { c: 'rgba(196,44,40,.75)', l: 2 });
        [zB].forEach(function (z) { z.forme(ligne([[1.6, 0.44], [3.95, 0.44], [3.95, 1.46], [1.6, 1.46]], true), { c: '#17191c', r: 0.9, m: 0 }); });
        for (i = 1; i < 6; i += 0.8) zH.tole([[i, 14], [i, 20]], 0.07); [2.9, 3.9, 4.9, 5.9, 6.7].forEach(function (y) { zV.tole([[9.5 + (y - 1.5) * 0.9, y], [19.8, y]], 0, 0.08); });
        [-5.35, -4.12].forEach(function (z) { zN.trait(ligne([[z, 0], [z, 2]]), TOLE); }); zN.trait(ligne([[-6.2, 0], [-2.4, 0]]), TOLE);
        for (i = -5.5; i < 5; i += 1.5) zK.trait(ligne([[i, 0], [i, 2]]), TOLE);

        /* fuselage : cadres, portes, hublots */
        for (i = -13.6; i < 18; i += 2.12) { peau.cercle(i, { c: 'rgba(20,26,36,.2)', l: 1.4, h: 84 }); peau.cercle(i + 0.1, { c: 'rgba(20,26,36,.08)', l: 1.4, points: 6, h: 156 }); }
        [0.22, 0.4, 0.83].forEach(function (t) { peau.trait([{ z: -15, t: t }, { z: 16, t: t }], { c: 'rgba(20,26,36,.16)', l: 1.2, h: 92 }); });
        var porte = function (z, l, y0, y1, k) { var r = 0.16; peau.trait(doux([[z - l, y0 + r], [z - l + r, y0], [z + l - r, y0], [z + l, y0 + r], [z + l, y1 - r], [z + l - r, y1], [z - l + r, y1], [z - l, y1 - r]], 2, true), { c: k || 'rgba(30,38,52,.62)', l: 2.4, h: 90 }, 0, true); peau.forme(doux([[z - 0.09, 0.45], [z, 0.4], [z + 0.09, 0.45], [z + 0.1, 0.58], [z + 0.09, 0.7], [z, 0.75], [z - 0.09, 0.7], [z - 0.1, 0.58]], 2, true), { c: '#0d1217', r: 0.06, l: 1 }); };
        porte(-13.35, 0.43, -0.92, 0.95); porte(11.9, 0.43, -0.72, 1.1, 'rgba(235,240,250,.7)');
        for (i = 0; i < 45; i++) {
          var z = -12.35 + i * 0.533, h0 = 0.4; if (z > -1.75 && z < -1.2) porte(z, 0.27, -0.1, 0.92); if (z > 11.2) continue;
          peau.forme(doux([[z - 0.115, h0 + 0.05], [z, h0], [z + 0.115, h0 + 0.05], [z + 0.125, h0 + 0.19], [z + 0.115, h0 + 0.33], [z, h0 + 0.38], [z - 0.115, h0 + 0.33], [z - 0.125, h0 + 0.19]], 2, true), { c: '#10161d', r: 0.06, l: alea() < 0.86 ? 1 : 0.12, h: 112 });
        }
        /* poste : masque sombre et glaces */
        var mq = [{ z: -16.12, t: 1 }, { z: -16.05, t: 0.92 }, [-15.62, 0.42], [-14.75, 0.4], [-13.95, 0.48], [-13.8, 0.62], [-14.25, 0.98], { z: -14.9, t: 0.8 }, { z: -15.32, t: 0.9 }, { z: -15.38, t: 1 }];
        peau.forme(mq, { c: '#1a1e25', r: 0.4 });
        [[{ z: -16.0, t: 0.99 }, { z: -15.95, t: 0.925 }, { z: -15.68, t: 0.8 }, { z: -15.22, t: 0.84 }, { z: -15.42, t: 0.92 }, { z: -15.45, t: 0.99 }], [{ z: -15.6, t: 0.775 }, [-15.5, 0.52], [-14.98, 0.49], [-14.98, 0.98], { z: -15.14, t: 0.81 }], [[-14.88, 0.49], [-14.2, 0.52], [-14.06, 0.62], [-14.32, 0.9], [-14.88, 0.98]]].forEach(function (g) { peau.forme(g, { c: '#0a1118', r: 0.04, l: 0.25 }); peau.trait(g, { c: '#3a414b', l: 2, h: 100 }, 0, true); });
        /* lettrages */
        peau.texte('COMÈTE', -9.1, 1.18, 0.62, { c: L.encre, police: POLICE_I, espace: 0.1 }); peau.texte('GG-CMT', 13.6, 0.78, 0.36, { c: '#ffffff', police: POLICE }); peau.texte('GGgames', -13.9, -0.52, 0.2, { c: L.encre, police: POLICE_I });
        /* découpes du train */
        zF1.forme(rect(pn[0], 0, pn[1], tN), { trou: true }); zF1.forme(rect(pn[0], 2 - tN, pn[1], 2), { trou: true });
        zF1.forme(rect(0.15, 0, 1.3, 0.28), { trou: true }); zF1.forme(rect(0.15, 1.72, 1.3, 2), { trou: true }); zF2.forme(rect(1.1, 0, 1.85, 0.28), { trou: true }); zF2.forme(rect(1.1, 1.72, 1.85, 2), { trou: true });
        zK.forme(rect(pb[0], 0, pb[1], tB1), { trou: true }); zK.forme(rect(pb[0], 2 - tB1, pb[1], 2), { trou: true });
      };
    }
  };

  /* ============================================================ ZÉNITH — quadriréacteur long-courrier */

  /*
   * Silhouette à nous : fuselage ovale à deux ponts, « galerie » vitrée continue au milieu du pont supérieur, longue arête dorsale
   * qui devient la dérive, voilure à saumons effilés sans ailette, seize roues principales sur quatre bogies.
   */
  FICHES.zenith = {
    nom: 'Zénith', immat: 'GG-ZEN',
    livrees: [
      { nom: 'Aurore', fond: '#f7f7f5', a: '#1b1f4e', b: '#e2574c', c: '#ffb648', encre: '#1b1f4e', aile: '#c4c9cf' },
      { nom: 'Grand Large', fond: '#f4f8f8', a: '#0b4f6c', b: '#1fa6a0', c: '#f2e6c4', encre: '#0b4158', aile: '#c3cbd0' },
      { nom: 'Garrigue', fond: '#faf6ec', a: '#3b2a5c', b: '#8a6bb8', c: '#e8c547', encre: '#34244f', aile: '#c9c9cc' }
    ],
    roues: [{ x: 0, y: -5.7, z: -22, rayon: 0.6 }, { x: -5.5, y: -5.8, z: 2.2, rayon: 0.62 }, { x: 5.5, y: -5.8, z: 2.2, rayon: 0.62 }],
    ombre: [4.4, -30, 24],
    derive: [3.7, 12.0, 21, 33.4], plie: [2.1, 3.3, 28.7, 24.5], racle: [[-11.7, -4.42, -5.2], [11.7, -4.42, -5.2], [0, -3.98, 2]],
    camera: { pilote: { x: -0.53, y: 2.0, z: -28.55, fov: 62, tangage: -2 }, poursuite: { recul: 92, haut: 20 }, aile: { x: -4.4, y: 2.7, z: 15.5, vers: { x: -17.5, y: 0.1, z: -1.5 } }, tour: { x: 112, y: 10, z: -215, fov: 28 } },
    construire: function (K) {
      var M = K.M, A = K.A, P = K.P, S = K.S, eco = K.eco, R = K.roues, L, n = eco ? 9 : 14;
      var F = new Fuseau([
        { z: -32, b: -1.62, h: -1.32, l: 0.14, m: -1.46, eb: 2, eh: 2 }, { z: -31.8, b: -2.0, h: -0.86, l: 0.62, m: -1.42 }, { z: -31.3, b: -2.38, h: -0.36, l: 1.16, m: -1.32 }, { z: -30.4, b: -2.76, h: 0.3, l: 1.78, m: -1.1 }, { z: -29.7, b: -2.94, h: 0.86, l: 2.12, m: -0.95, eh: 2.12 },
        { z: -28.7, b: -3.1, h: 1.98, l: 2.5, m: -0.74, eh: 2.2 }, { z: -27.5, b: -3.22, h: 2.86, l: 2.78, m: -0.5, eh: 2.14 }, { z: -25.8, b: -3.33, h: 3.5, l: 3.02, m: -0.24, eh: 2.06 }, { z: -23.4, b: -3.4, h: 3.8, l: 3.17, m: -0.06, eh: 2.04 }, { z: -20, b: -3.4, h: 3.86, l: 3.2, m: 0 }, { z: 12.5, b: -3.4, h: 3.86, l: 3.2, m: 0 },
        { z: 16.5, b: -2.98, h: 3.86, l: 3.13, m: 0.12 }, { z: 21, b: -1.82, h: 3.82, l: 2.78, m: 0.62 }, { z: 25.5, b: -0.22, h: 3.66, l: 2.06, m: 1.36 }, { z: 29.5, b: 1.06, h: 3.4, l: 1.24, m: 1.96 }, { z: 32.6, b: 1.92, h: 3.1, l: 0.56, m: 2.34 }, { z: 34, b: 2.26, h: 2.86, l: 0.28, m: 2.5 }
      ], n);
      var zF1 = A.zone(8, 8, 2032, 660, -32.1, 1.1, 0, 2), zF2 = A.zone(8, 676, 2032, 660, 1.1, 34.3, 0, 2), peau = new Peau(F, [zF1, zF2]);
      var zD = A.zone(8, 1344, 900, 330, 0, 32.4, -10.8, 14.2), zB = A.zone(916, 1344, 668, 330, 0, 32.4, -10.8, 14.2);
      var zV = A.zone(8, 1682, 520, 358, 18.6, 34.0, 12.4, 2.9), zH = A.zone(536, 1682, 440, 300, 0, 11.7, 25.0, 35.0);
      var zN = A.zone(984, 1682, 560, 180, -0.1, 5.4, 0, 2), zS = A.zone(984, 1870, 120, 60, 0, 1, 0, 1), zT = A.zone(1112, 1870, 120, 60, 0, 1, 0, 1), zK = A.zone(984, 1936, 560, 106, -10, 10.4, 0, 2);
      var OS = function (nn, par) { return [S.ajoute(nn + 'D', par), S.ajoute(nn + 'G', par)]; };

      /* fuselage */
      M.liste = 1;
      F.peau(M, eco ? [-32, -31.8, -31.3, -30.4, -29.7, -28.7, -27.5, -25.8, -23.4, -20, -8, 1.1] : [-32, -31.97, -31.9, -31.8, -31.6, -31.3, -30.9, -30.4, -30.05, -29.7, -29.2, -28.7, -28.1, -27.5, -26.7, -25.8, -24.6, -23.4, -20, -12, -4, 1.1], peau.uv());
      F.peau(M, eco ? [1.1, 12.5, 16.5, 21, 25.5, 29.5, 32.6, 34] : [1.1, 7, 12.5, 14.5, 16.5, 18.8, 21, 23.3, 25.5, 27.5, 29.5, 31.2, 32.6, 33.5, 34], function (z, t, c, s) { zF2.uv(z, c > 0 ? t : 2 - t, s); });
      tour(M, [[0, 0.29], [-0.3, 0.22], [-0.3, 0.001]], [0, 2.56, 34.01], [0, 0, 1], 12, P.sombre);
      /* carénage ventral : loge les quatre jambes principales */
      var Kv = new Fuseau([{ z: -9.8, b: -3.36, h: -2.2, l: 0.9, m: -2.8, eb: 2.4, eh: 2.4 }, { z: -8.3, b: -3.62, h: -1.6, l: 2.4, m: -2.4, eb: 2.8 }, { z: -5.5, b: -3.9, h: -1.0, l: 3.36, m: -2.1, eb: 3.1 }, { z: 1, b: -3.96, h: -0.9, l: 3.5, m: -2.05 }, { z: 6.4, b: -3.9, h: -1.0, l: 3.4, m: -2.05 }, { z: 8.7, b: -3.62, h: -1.7, l: 2.5, m: -2.4 }, { z: 10.2, b: -3.36, h: -2.4, l: 0.8, m: -2.9 }], eco ? 7 : 11);
      Kv.peau(M, eco ? [-9.8, -8.3, -5.5, 1, 6.4, 8.7, 10.2] : [-9.8, -9.3, -8.3, -7, -5.5, -2.5, 1, 4, 6.4, 7.7, 8.7, 9.6, 10.2], function (z, t, c, u) { zK.uv(z, c > 0 ? t : 2 - t, u); });

      /* voilure */
      M.liste = 0;
      var v1 = { de: 3.75, a: 10.4, s: 0.745, os: OS('voletI') }, v2 = { de: 11.9, a: 20.3, s: 0.75, os: OS('voletE') }, ail = { de: 20.9, a: 28.7, s: 0.745, os: OS('aileron') };
      var b1 = { de: 4.2, a: 10.4, s: 0.11, os: OS('becI') }, b2 = { de: 13.0, a: 19.5, s: 0.125, os: OS('becM') }, b3 = { de: 22.1, a: 29.2, s: 0.14, os: OS('becE') };
      var ae1 = OS('aeroI'), ae2 = OS('aeroE');
      paire(M, [{ x: 0, y: -2.05, z: -10.6, c: 15.9, ep: 0.14, cb: 0.012, v: 3 }, { x: 3.15, y: -1.86, z: -8.5, c: 13.6, ep: 0.138, v: 3 }, { x: 3.75, y: -1.8, z: -8.08, c: 13.2, ep: 0.136, v: 2.7 }, { x: 11.5, y: -1.02, z: -2.72, c: 8.2, ep: 0.116, v: 1.2 }, { x: 29.4, y: 0.95, z: 9.62, c: 3.15, ep: 0.102, v: -1.4 }, { x: 31.0, y: 1.16, z: 11.0, c: 2.2, ep: 0.095, v: -1.6 }, { x: 31.75, y: 1.28, z: 12.2, c: 1.25 }, { x: 32.0, y: 1.33, z: 12.95, c: 0.6 }],
        { nc: eco ? 6 : 10, gouvernes: [v1, v2, ail], becs: [b1, b2, b3], sup: eco ? [] : [8, 16, 25], uv: function (f, x, y, z, u) { (f > 0 ? zD : zB).uv(abs(x), z, u); }, bout: 0.06 }, function (a, c) {
          var s = c > 0 ? 0 : 1;
          function ch(g, dh) { var h = a.charniere(g, dh); S.charniere(g.os[s], c > 0 ? h : h.reverse()); }
          ch(v1, -0.06); ch(v2, -0.05); ch(ail); ch(b1, -0.05); ch(b2, -0.04); ch(b3, -0.03);
          var uvD = function (f, x, y, z, u) { zD.uv(abs(x), z, u); }, h;
          M.os = ae1[s]; h = a.plaque(M, 4.6, 10.2, 0.6, 0.735, 1, 0.022, uvD); S.charniere(M.os, c > 0 ? h : h.reverse());
          M.os = ae2[s]; h = a.plaque(M, 12.3, 20.1, 0.58, 0.742, 1, 0.018, uvD); S.charniere(M.os, c > 0 ? h : h.reverse()); M.os = 0;
          /* sabots de volets */
          [[6.6, 2.35, 1.7], [9.9, 3.1, 1.55], [14.4, 4.3, 1.35], [18.6, 6.0, 1.15], [22.6, 8.0, 0.95]].forEach(function (q) { var y = a.peauPt(q[0], 0.72, -1, [0, 0, 0], 0)[1], g = q[2]; new Fuseau([{ z: -1.1 * g, b: 0.02, h: 0.12, l: 0.02, m: 0.05 }, { z: -0.7 * g, b: -0.16 * g, h: 0.14, l: 0.12 * g, m: 0 }, { z: 0.3 * g, b: -0.28 * g, h: 0.14, l: 0.17 * g }, { z: 1.0 * g, b: -0.19 * g, h: 0.1, l: 0.12 * g }, { z: 1.8 * g, b: 0.0, h: 0.06, l: 0.01, m: 0.02 }], 4).peau(M, eco ? [-1.1 * g, -0.7 * g, 0.3 * g, g, 1.8 * g] : [-1.1 * g, -1.0 * g, -0.7 * g, -0.2 * g, 0.3 * g, 0.7 * g, 1.0 * g, 1.4 * g, 1.8 * g], function (z, t, k, u) { zK.uv(7.5, 1, u); }, { x: q[0] * 0.995 * c, y: y + 0.03, dz: q[1] + 0.3 }); });
        });

      /* quatre nacelles : lèvre polie, capot, inverseur coulissant, soufflante, tuyère à chevrons */
      var sg = eco ? 14 : 22, G = 1.37; K.helices = []; K.jet = true;
      [[-20.8, -2.02, -2.55, 3.72, 0.02], [-11.7, -2.86, -8.55, -2.58, -1.0], [11.7, -2.86, -8.55, -2.58, -1.0], [20.8, -2.02, -2.55, 3.72, 0.02]].forEach(function (E, i) {
        var x = E[0], ny = E[1], lz = E[2], zl = E[3], yl = E[4], C = [x, ny, lz], ZZ = [0, 0, 1];
        function pf(t) { return t.map(function (q) { return [q[0] * G, q[1] * G]; }); }
        function uvN(Q, u, j, c) { zN.uv(Q[2] - lz, c * 2, u); }
        M.liste = abs(x) > 15 ? 0 : 0;
        tour(M, pf([[0.35, 0.80], [0.12, 0.815], [0.03, 0.86], [0, 0.92], [0.035, 0.985], [0.14, 1.045]]), C, ZZ, sg, P.alu);
        tour(M, pf([[1.1, 0.80], [0.35, 0.80]]), C, ZZ, sg, P.gris);
        tour(M, pf([[0.14, 1.045], [0.45, 1.105], [1.0, 1.135], [1.7, 1.13], [2.25, 1.085]]), C, ZZ, sg, uvN);
        tour(M, pf([[2.2, 1.0], [3.3, 0.86]]), C, ZZ, eco ? 12 : 16, P.noir);
        M.os = S.ajoute('inv' + i, 0); K.gouvernes.push({ os: M.os, de: 'inverseurs', k: 0, tz: 0.92, m: i });
        tour(M, pf([[2.25, 1.02], [2.255, 1.085], [2.9, 1.01], [3.5, 0.9], [3.86, 0.815], [3.86, 0.785], [3.3, 0.8]]), C, ZZ, sg, function (Q, u, j, c) { if (j > 4.5) P.noir(Q, u); else uvN(Q, u, j, c); }, { dur: [1, 4, 5] }); M.os = 0;
        tour(M, pf([[2.8, 0.62], [3.6, 0.6], [4.35, 0.44], [4.36, 0.41], [4.1, 0.4]]), C, ZZ, eco ? 12 : 16, P.acier, { dur: [2, 3] });
        tour(M, pf([[4.0, 0.3], [4.5, 0.22], [5.0, 0.02]]), C, ZZ, 10, P.brule);
        tour(M, pf([[3.2, 0.001], [3.2, 0.84]]).map(function (q) { return [-q[0], q[1]]; }), C, [0, 0, -1], 14, P.sombre);
        tour(M, pf([[1.12, 0.001], [1.12, 0.805]]), C, ZZ, 16, P.sombre);
        var zf = lz + 0.9 * G, h = S.ajoute('soufflante' + i, 0, [x, ny, zf], ZZ), nb1 = eco ? 14 : 20, k; M.os = h;
        tour(M, pf([[-0.46, 0.001], [-0.42, 0.075], [-0.28, 0.175], [-0.1, 0.24], [0.04, 0.26]]), [x, ny, zf], ZZ, 12, function (Q, u, j, c) { zS.uv(c, 1 - j / 4, u); });
        for (k = 0; k < nb1; k++) (function (a0) { grille(M, 4, 2, function (r, c, s) { var t = r / 3, q = mel(0.24, 0.79, t) * G, w = mel(0.075, 0.15, t) * G, v_ = mel(0.5, 1.05, t), a = a0 + t * 0.16, d = (c - 0.5) * 2 * w; s[0] = x + cos(a) * q - sin(a) * d * sin(v_); s[1] = ny + sin(a) * q + cos(a) * d * sin(v_); s[2] = zf + d * cos(v_); }, function (r, c, p, u, Q) { P.lame(Q, u); }, { teinte: function (r, c) { return 0.75 + 0.25 * c; } }); })(k / nb1 * 2 * PI);
        M.os = 0; K.helices.push({ os: h, x: x, y: ny, z: lz + 0.72 * G, R: 0.79 * G, r0: 0.26 * G, n: nb1, sens: 1, corde: 0.12, fixe: true });
        /* mât réacteur */
        var ht = ny + 1.09 * G, pz = [lz + 1.2, lz + 1.9, zl - 0.9, zl + 0.5, zl + 2.3, zl + 4.6];
        new Fuseau([{ z: pz[0], b: ht - 0.3, h: ht + 0.02, l: 0.04, m: ht - 0.1, eb: 3, eh: 2.2 }, { z: pz[1], b: ht - 0.42, h: ht + 0.16, l: 0.18 }, { z: pz[2], b: ht - 0.7, h: yl + 0.02, l: 0.28, m: ht - 0.2 }, { z: pz[3], b: ny + 0.62, h: yl - 0.1, l: 0.29, m: yl - 0.5 }, { z: pz[4], b: yl - 1.05, h: yl - 0.42, l: 0.24, m: yl - 0.75 }, { z: pz[5], b: yl - 0.5, h: yl - 0.36, l: 0.04, m: yl - 0.42 }], 5).peau(M, eco ? pz : [pz[0], pz[0] + 0.2, pz[1], (pz[1] + pz[2]) / 2, pz[2], (pz[2] + pz[3]) / 2, pz[3], (pz[3] + pz[4]) / 2, pz[4], (pz[4] + pz[5]) / 2, pz[5]], function (z, t, k, u) { zK.uv(7.5, 1, u); }, { x: x });
        lame(M, x - (x > 0 ? 1.06 : -1.06), ny + 0.98, lz + 1.5, 0.33, 1.1, function (Q, u) { zK.uv(7.5, 1, u); }, { fleche: 1.6, bout: 0.3 });
      });

      /* empennage */
      M.liste = 1;
      var dirB = { sym: 1, de: 1.7, a: 5.0, s: 0.7, os: S.ajoute('directionB') }, dir = { sym: 1, de: 5.05, a: 8.35, s: 0.7, os: S.ajoute('direction') }, pro = { sym: 1, de: 1.75, a: 11.0, s: 0.7, os: OS('profondeur') };
      L = new Aile([{ y: 3.05, z: 18.9, c: 13.9, ep: 0.055, r: 90 }, { y: 4.35, z: 22.2, c: 10.7, ep: 0.09 }, { y: 11.5, z: 28.85, c: 4.45, ep: 0.095 }, { y: 11.95, z: 29.4, c: 3.85 }], { nc: eco ? 6 : 9, gouvernes: [dirB, dir], uv: function (f, x, y, z, u) { zV.uv(z, y, u); }, bout: 0.22 });
      L.construire(M); S.charniere(dirB.os, L.charniere(dirB)); S.charniere(dir.os, L.charniere(dir));
      paire(M, [{ x: 0, y: 1.95, z: 25.4, c: 7.3, ep: 0.1 }, { x: 1.7, y: 2.06, z: 26.45, c: 6.35 }, { x: 11.0, y: 3.05, z: 32.15, c: 2.35, ep: 0.095 }, { x: 11.4, y: 3.1, z: 32.5, c: 1.95 }], { nc: eco ? 6 : 9, gouvernes: [pro], uv: function (f, x, y, z, u) { zH.uv(abs(x), z, u); }, bout: 0.13 },
        function (a, c) { S.charniere(pro.os[c > 0 ? 0 : 1], c > 0 ? a.charniere(pro) : a.charniere(pro).reverse()); });
      /* antennes, sondes, dôme de liaison */
      lame(M, 0, 3.8, -16, 0.4, 0.42, P.blanc); lame(M, 0, 3.8, 9, 0.4, 0.42, P.blanc); lame(M, 0, -3.36, -15, -0.36, 0.4, P.blanc);
      new Fuseau([{ z: -1.5, b: -0.1, h: 0.0, l: 0.1, m: -0.02 }, { z: -0.8, b: -0.1, h: 0.28, l: 0.55, m: 0 }, { z: 0.7, b: -0.1, h: 0.3, l: 0.6 }, { z: 2.1, b: -0.1, h: 0.0, l: 0.08 }], 5).peau(M, [-1.5, -1.3, -0.8, 0, 0.7, 1.4, 2.1], function (z, t, k, u) { P.blanc(null, u); }, { y: 3.83, dz: 3.2 });
      [1, -1].forEach(function (c) { tube(M, [[1.72 * c, -1.7, -30.5], [1.86 * c, -1.72, -30.6], [1.87 * c, -1.72, -30.95]], 0.018, 0.035, 5, P.alu); });
      boule(M, [0, 3.9, -4], [0.11, 0.11, 0.17], P.rouge, 8, 5); boule(M, [0, -4.0, -4], [0.11, 0.1, 0.17], P.rouge, 8, 5);

      /* train avant */
      K.train = [];
      var w0 = R[0], y0 = w0.y + w0.rayon, piv = [0, -2.5, w0.z + 0.05], r0 = S.ajoute('retrait0', 0, piv, [1, 0, 0]), j0 = S.ajoute('jambe0', 'retrait0', [0, y0, w0.z], [0, 1, 0]), JB = 0.62;
      M.os = r0; tube(M, [[0, -2.5, w0.z + 0.05], [0, y0 + 1.0, w0.z + 0.02]], 0.15, 0.15, 10, P.blanc); tube(M, [[0, y0 + 1.25, w0.z], [0, -2.7, w0.z - 1.25]], 0.06, 0.06, 6, P.blanc); [1, -1].forEach(function (c) { boule(M, [0.26 * c, y0 + 1.35, w0.z - 0.17], [0.15, 0.15, 0.08], P.optique, 10, 6); boule(M, [0.24 * c, y0 + 1.0, w0.z - 0.17], [0.11, 0.11, 0.07], P.optique, 10, 6); });
      M.os = j0; tube(M, [[0, y0 + 1.3, w0.z + 0.02], [0, y0, w0.z]], 0.1, 0.1, 9, P.chrome); tube(M, [[-0.36, y0, w0.z], [0.36, y0, w0.z]], 0.07, 0.07, 7, P.acier); tube(M, [[0, y0 + 1.0, w0.z + 0.14], [0, y0 + 0.6, w0.z + 0.42], [0, y0 + 0.1, w0.z + 0.12]], 0.07, 0.04, 5, P.acier);
      M.os = S.ajoute('roue0', 'jambe0', [0, y0, w0.z], [1, 0, 0]); [1, -1].forEach(function (c) { roue(M, P, [0.34 * c, y0, w0.z], w0.rayon, 0.2, eco ? 10 : 14); });
      K.train.push({ jambe: j0, roue: M.os, rayon: w0.rayon, orientable: true, braque: 1.0, course: 0.5, de: 0 }); M.os = 0;
      boite(M, [0, -2.6, -23.7], [1.1, 1.1, 4.0], P.sombre, { sansDessous: true });
      var pn = [-25.6, -21.5], tN = 0.058;
      [1, -1].forEach(function (c) { M.os = S.ajoute('porteN' + c, 0); S.charniere(M.os, F.porte(M, pn[0], pn[1], 0.002, tN, c, function (z, t, cc, u) { zT.uv((z - pn[0]) / (pn[1] - pn[0]), t / tN, u); }, { r: 5, c: 3 })[1]); K.portes.push({ os: M.os, k: c * 96 * RAD }); M.os = 0; });

      /* quatre bogies : deux sous l'aile (rentrent vers le fuselage), deux sous le ventre (rentrent vers l'avant) */
      boite(M, [0, -2.65, 3.7], [5.6, 1.5, 6.4], P.sombre, { sansDessous: true });
      var bras = [], pV = [[0.9, 3.5], [4.0, 7.4]], tV = [[0.002, 0.25], [0.002, 0.17]], trappe = function (Q, u) { zB.uv(5.5, -2.6, u); };      /* la trappe d’une jambe d’aile a la couleur de l’aile : rentrée, elle ferme son logement */
      [[1, 0], [2, 0], [1, 1], [2, 1]].forEach(function (Q, k) {
        var w = R[Q[0]], c = w.x < 0 ? -1 : 1, corps_ = Q[1], X = corps_ ? 1.95 * c : w.x, Z = corps_ ? w.z + 3.35 : w.z, y = w.y + w.rayon, ph = corps_ ? -2.35 : -1.75, p = [X, ph, Z], nn = 'P' + k, e = 0.74, dx = 0.5;
        var b = S.ajoute('bras' + nn, 0, p, corps_ ? [1, 0, 0] : [0, 0, 1]), j = S.ajoute('jambe' + nn, 'bras' + nn, [X, y, Z], [0, 1, 0]), bg = S.ajoute('bogie' + nn, 'jambe' + nn, [X, y, Z], [1, 0, 0]);
        M.os = b; tube(M, [p, [X, y + 1.0, Z]], 0.21, 0.21, 10, P.blanc); if (corps_) tube(M, [[X, y + 1.35, Z], [X, ph + 0.1, Z - 1.6]], 0.09, 0.09, 7, P.blanc); tube(M, corps_ ? [[X, y + 1.3, Z], [X - 0.75 * c, ph + 0.1, Z + 0.1]] : [[X, y + 1.3, Z + 0.06], [X, ph - 0.12, Z + 0.6]], 0.075, 0.075, 7, P.blanc);
        boite(M, corps_ ? [X, y + 2.05, Z + 0.34] : [X + 0.44 * c, (ph + y + 0.95) / 2, Z], corps_ ? [0.95, 1.7, 0.05] : [0.05, ph - y - 0.95, 1.3], corps_ ? P.blanc : trappe);
        M.os = j; tube(M, [[X, y + 1.35, Z], [X, y, Z]], 0.145, 0.145, 10, P.chrome); tube(M, [[X, y + 1.1, Z + 0.18], [X, y + 0.6, Z + 0.5], [X, y + 0.12, Z + 0.15]], 0.08, 0.045, 5, P.acier);
        M.os = bg; tube(M, [[X, y, Z - e - 0.1], [X, y, Z + e + 0.1]], 0.12, 0.13, 8, P.acier, { ref: [0, 1, 0], bouts: true });
        [-1, 1].forEach(function (av) {
          M.os = bg; tube(M, [[X - dx, y, Z + av * e], [X + dx, y, Z + av * e]], 0.09, 0.09, 7, P.acier);
          M.os = S.ajoute('roue' + nn + av, 'bogie' + nn, [X, y, Z + av * e], [1, 0, 0]); [1, -1].forEach(function (s) { roue(M, P, [X + dx * s, y, Z + av * e], w.rayon, 0.24, eco ? 8 : 12); });
          K.train.push({ jambe: j, roue: M.os, rayon: w.rayon, course: JB, de: Q[0], bogie: av < 0 ? bg : 0, x: X, z: Z + av * e, demi: dx + 0.14 });
        });
        bras.push({ b: b, k: corps_ ? 98 * RAD : -c * 78 * RAD, suivre: corps_ ? 0 : contrefiche(M, S, 'bielle' + nn, b, [X - 1.7 * c, ph - 0.15, Z + 0.02], [X, y + 1.35, Z + 0.02], 0.09, 7, P.blanc) }); M.os = 0;
        M.os = S.ajoute('porteV' + k, 0); S.charniere(M.os, Kv.porte(M, pV[corps_][0], pV[corps_][1], tV[corps_][0], tV[corps_][1], c, function (z, t, cc, u) { zT.uv((z - pV[corps_][0]) / (pV[corps_][1] - pV[corps_][0]), t / tV[corps_][1], u); }, { r: 3, c: 5, dec: 0.02 })[corps_ ? 1 : 0]); K.portes.push({ os: M.os, k: (corps_ ? 1 : -1) * c * 80 * RAD, ventre: true }); M.os = 0;
      });
      K.rentrer = function (t, os, r) {
        var i, w, pt = lisse(0, 0.2, t), jt = lisse(0.18, 0.86, t), pv = pt * (1 - lisse(0.88, 1, t) * 0.97);
        for (i = 0; i < K.portes.length; i++) os[K.portes[i].os].angle = K.portes[i].k * (K.portes[i].ventre ? pv : pt);
        os[r0].angle = (1 - jambe(r, 0, jt)) * 97 * RAD;
        for (i = 0; i < 4; i++) { os[bras[i].b].angle = (1 - jambe(r, 1 + i % 2, jt)) * bras[i].k; if (bras[i].suivre) bras[i].suivre(os); }
        for (i = 1; i < K.train.length; i++) { w = K.train[i]; if (w.bogie) os[w.bogie].angle = 0.21 * (1 - lisse(0.004, 0.09, w.tasse || 0)) * jambe(r, w.de, jt); }
      };

      K.gouvernes.push({ os: ail.os[0], de: 'aileron', k: -20 * RAD, tombe: 5 * RAD }, { os: ail.os[1], de: 'aileron', k: 20 * RAD, tombe: 5 * RAD });
      [[v1, 33, 1.05, -0.3], [v2, 33, 0.72, -0.2]].forEach(function (g) { [0, 1].forEach(function (s) { K.gouvernes.push({ os: g[0].os[s], de: 'volets', k: g[1] * RAD, tz: g[2], ty: g[3] }); }); });
      [[b1, -0.32, -0.17], [b2, -0.24, -0.12], [b3, -0.17, -0.08]].forEach(function (g) { [0, 1].forEach(function (s) { K.gouvernes.push({ os: g[0].os[s], de: 'volets', k: -22 * RAD, tz: g[1], ty: g[2], vite: true }); }); });
      K.gouvernes.push({ os: ae1[0], de: 'aerofreins', k: -46 * RAD }, { os: ae1[1], de: 'aerofreins', k: -46 * RAD }, { os: ae2[0], de: 'aerofreins', k: -48 * RAD, roulis: 1 }, { os: ae2[1], de: 'aerofreins', k: -48 * RAD, roulis: -1 },
        { os: pro.os[0], de: 'profondeur', k: -23 * RAD }, { os: pro.os[1], de: 'profondeur', k: -23 * RAD }, { os: dir.os, de: 'direction', k: 23 * RAD }, { os: dirB.os, de: 'direction', k: 23 * RAD });
      K.coulDisque = '#5d6670'; K.echFeux = 3.6; K.hublots = 1.9; K.traine = [{ x: 0, y: 2.4, z: 34 }];
      K.feux = [{ x: -30.6, y: 1.12, z: 10.9, t: 'rouge' }, { x: 30.6, y: 1.12, z: 10.9, t: 'vert' }, { x: 0, y: 2.56, z: 34.3, t: 'blanc' }, { x: 0, y: 4.1, z: -4, t: 'balise' }, { x: 0, y: -4.15, z: -4, t: 'balise' }, { x: -31.6, y: 1.28, z: 12.6, t: 'eclat' }, { x: 31.6, y: 1.28, z: 12.6, t: 'eclat' }, { x: -3.7, y: -1.75, z: -8.4, t: 'phare' }, { x: 3.7, y: -1.75, z: -8.4, t: 'phare' }, { x: 0, y: -3.75, z: -22.3, t: 'phare' }];
      K.phare = { x: 0, y: -2.9, z: -22.4, pente: -4, long: 120 };

      return function (L) {
        peau.fond(L.fond, 0.24, 0); zD.fond(L.aile, 0.36, 0.15); zB.fond(L.aile, 0.4, 0.1); zH.fond(L.aile, 0.36, 0.1); zV.fond(L.a, 0.24, 0); zN.fond(L.fond, 0.22, 0); zK.fond('#d9dee3', 0.35, 0); zT.fond('#d9dee3', 0.35, 0);
        var i, z, x, alea = hasard(23);
        /* ventre gris perle ; trois rubans partent sous le nez, longent les flancs et s'épanouissent sur la dérive */
        peau.forme([[-33, -2.35], [35, -2.35], [35, -6], [-33, -6]], { c: '#d9dee3' });
        function ruban(h0, h1, c0) {
          var bas = doux([[-30.5, -2.3], [-18, -2.25 + h0 * 0.2], [-2, -1.75 + h0 * 0.5], [10, -0.7 + h0 * 0.8], [18, 1.0 + h0], [24, 2.7 + h0], [29, 4.4 + h0]], 8), haut = doux([[-30.5, -2.28], [-18, -2.15 + h1 * 0.2], [-2, -1.55 + h1 * 0.5], [10, -0.3 + h1 * 0.8], [18, 1.6 + h1], [24, 3.6 + h1], [29, 5.6 + h1]], 8);
          peau.forme(bas.concat(haut.reverse()), { c: c0 });
        }
        peau.forme(doux([[6, -3.6], [11, -1.5], [16, 0.1], [21, 2.2], [24.5, 4.2]], 8).concat([[36, 4.4], [36, -4], [6, -4]]), { c: L.a });
        ruban(-0.7, -0.25, L.a); ruban(-0.1, 0.2, L.b); ruban(0.35, 0.42, L.c);
        /* dérive : aplat sombre, ondes, soleil au zénith */
        zV.sur('c', function (c) { var g = c.createLinearGradient(22, 3, 31, 12); g.addColorStop(0, L.a); g.addColorStop(0.55, L.a); g.addColorStop(1, L.b); c.fillStyle = g; c.rect(18, 2, 17, 11); c.fill(); });
        zV.forme(ligne(doux([[18.5, 3.2], [23, 5.0], [27.5, 6.1], [34.2, 6.6]], 8).concat([[34.2, 7.25], [27.5, 6.95], [23, 5.9], [18.5, 3.9]]), true), { c: L.b }); zV.forme(ligne(doux([[18.5, 3.0], [23, 4.4], [27.5, 5.35], [34.2, 5.7]], 8).concat([[34.2, 5.95], [27.5, 5.75], [23, 4.85], [18.5, 3.3]]), true), { c: L.c });
        zV.sur('c', function (c) { var k; c.translate(29.7, 9.0); c.fillStyle = L.c; c.beginPath(); c.arc(0, 0, 0.8, 0, 7); c.fill(); for (k = 0; k < 24; k++) { c.save(); c.rotate(k / 24 * 2 * PI); c.beginPath(); c.moveTo(-0.055, 0.98); c.lineTo(0.055, 0.98); c.lineTo(0, k & 1 ? 1.3 : 1.62); c.closePath(); c.fill(); c.restore(); } });
        /* bout d'aile et nacelles */
        zN.forme(rect(-1, 0, 6, 0.5), { c: L.a }); zN.forme(rect(-1, 1.5, 6, 2), { c: L.a }); zN.forme(rect(-1, 0.5, 6, 0.56), { c: L.c }); zN.forme(rect(-1, 1.44, 6, 1.5), { c: L.c });
        zN.texte('GGgames', 1.6, 0.35, 0.16, { sens: [-1, 0], haut: [0, 1], c: '#fff', police: POLICE_I, large: 2.6 }); zN.texte('GGgames', 1.6, 1.65, 0.16, { sens: [1, 0], haut: [0, -1], c: '#fff', police: POLICE_I, large: 2.6 });
        zS.fond('#17191d', 0.4, 0); zS.forme(ligne([[0.2, 0], [0.3, 0], [0.75, 1], [0.55, 1]], true), { c: '#f4f4f4' });
        [2.98, 1.3].forEach(function (q) { zN.trait(ligne([[q, 0], [q, 2]]), TOLE); }); zN.trait(ligne([[0.2, 0], [5.2, 0]]), TOLE);

        /* bords d'attaque polis, tôles, peinture de saumon, repères */
        var ba = [[3.15, -8.7], [3.75, -8.25], [11.5, -2.88], [29.4, 9.5], [31.0, 10.9], [32.2, 13.0]];
        zD.forme(ligne(ba.concat([[32.2, 13.2], [31.0, 11.25], [29.4, 9.95], [11.5, -1.85], [3.75, -6.75], [3.15, -7.2]]), true), { c: '#dfe3e7', r: 0.2, m: 0.85 });
        zB.forme(ligne(ba.concat([[32.2, 13.1], [31.0, 11.15], [29.4, 9.8], [11.5, -2.1], [3.75, -7.2], [3.15, -7.6]]), true), { c: '#dfe3e7', r: 0.2, m: 0.85 });
        [zD, zB].forEach(function (q) {
          for (x = 4.6; x < 31; x += 1.9) { var a = x < 11.5 ? mel(-8.6, -2.8, (x - 3.15) / 8.35) : mel(-2.8, 9.6, (x - 11.5) / 17.9), b = x < 11.5 ? mel(5.1, 5.45, (x - 3.15) / 8.35) : mel(5.45, 12.75, (x - 11.5) / 17.9); q.tole([[x, a + 0.2], [x, b]], 0.1); }
          q.tole([[3, -5.6], [11.5, -0.9], [31, 11.6]]); q.tole([[3, 1.3], [11.5, 3.2], [31, 12.5]], 0, 0.14);
          q.forme(rect(30.4, -11, 33, 15), { c: L.a });
        });
        zD.trait(ligne([[3.4, -5.0], [11.5, -0.4], [20.5, 5.7], [20.5, 7.4], [11.5, 3.0], [3.4, 1.7]], true), { c: 'rgba(196,44,40,.75)', l: 2 });
        zB.forme(ligne([[2.6, 1.1], [5.74, 1.1], [5.74, 2.5], [2.6, 2.5]], true), { c: '#17191c', r: 0.9, m: 0 });
        for (i = 2; i < 11; i += 1.25) zH.tole([[i, 25], [i, 35]], 0.08); [4.6, 6.1, 7.6, 9.1, 10.6].forEach(function (y) { zV.tole([[19 + (y - 3) * 1.1, y], [33.6, y]], 0, 0.1); });
        for (i = -8.5; i < 9.5; i += 2.1) zK.trait(ligne([[i, 0], [i, 2]]), TOLE);

        /* fuselage : cadres, lisses, portes des deux ponts, hublots, galerie vitrée */
        for (i = -25.5; i < 32; i += 3.2) { peau.cercle(i, { c: 'rgba(20,26,36,.2)', l: 1.4, h: 84 }); peau.cercle(i + 0.12, { c: 'rgba(20,26,36,.08)', l: 1.4, points: 6, h: 156 }); }
        [0.2, 0.38, 0.66, 0.86].forEach(function (t) { peau.trait([{ z: -28, t: t }, { z: 28, t: t }], { c: 'rgba(20,26,36,.15)', l: 1.2, h: 92 }); });
        var porte = function (zz, l, a0, a1, k) { var r = 0.2; peau.trait(doux([[zz - l, a0 + r], [zz - l + r, a0], [zz + l - r, a0], [zz + l, a0 + r], [zz + l, a1 - r], [zz + l - r, a1], [zz - l + r, a1], [zz - l, a1 - r]], 2, true), { c: k || 'rgba(30,38,52,.62)', l: 2.4, h: 90 }, 0, true); };
        var portes = [-26.6, -14.2, 0.6, 12.4, 21.6], hautes = [-22.6, -10.4, 7.6]; portes.forEach(function (q) { porte(q, 0.54, q > 20 ? -0.5 : -1.12, q > 20 ? 1.35 : 0.98, q > 14 ? 'rgba(235,240,250,.7)' : 0); }); hautes.forEach(function (q) { porte(q, 0.46, 1.3, 3.05); });
        function hublot(zz, h0, e) { peau.forme(doux([[zz - 0.13 * e, h0 + 0.06], [zz, h0], [zz + 0.13 * e, h0 + 0.06], [zz + 0.145 * e, h0 + 0.22], [zz + 0.13 * e, h0 + 0.38], [zz, h0 + 0.44], [zz - 0.13 * e, h0 + 0.38], [zz - 0.145 * e, h0 + 0.22]], 2, true), { c: '#10161d', r: 0.06, l: alea() < 0.85 ? 1 : 0.1, h: 112 }); }
        function libre(l, zz, d) { return l.every(function (q) { return abs(q - zz) > d; }); }
        for (i = 0; i < 94; i++) { z = -25.4 + i * 0.533; if (libre(portes, z, 0.75) && z < 23.6) hublot(z, z > 17 ? mel(-0.12, 0.42, (z - 17) / 7) : -0.12, 1); if (z > -24.4 && z < 15.5 && libre(hautes, z, 0.7) && (z < -7.6 || z > 5.2)) hublot(z, 1.98, 1); }
        /* la galerie : une seule bande de glace sombre, montants fins, plafonnier chaud la nuit */
        peau.forme(doux([[-7.0, 2.02], [-6.6, 1.86], [4.2, 1.86], [4.6, 2.02], [4.6, 2.62], [4.2, 2.8], [-6.6, 2.8], [-7.0, 2.62]], 3, true), { c: '#0c1219', r: 0.05, l: 0.55 });
        for (i = -6; i < 4.4; i += 0.96) peau.trait([[i, 1.86], [i, 2.8]], { c: '#39414c', l: 2.2, h: 100 });
        /* poste : masque sombre et six glaces */
        peau.forme([{ z: -29.86, t: 1 }, { z: -29.8, t: 0.93 }, [-29.35, 0.62], [-28.3, 0.62], [-27.45, 0.74], [-27.25, 1.0], [-27.75, 1.62], { z: -28.35, t: 0.86 }, { z: -28.75, t: 0.94 }, { z: -28.82, t: 1 }], { c: '#1a1e25', r: 0.4 });
        [[{ z: -29.76, t: 0.99 }, { z: -29.7, t: 0.935 }, { z: -29.42, t: 0.83 }, { z: -28.72, t: 0.86 }, { z: -28.88, t: 0.94 }, { z: -28.92, t: 0.99 }], [{ z: -29.3, t: 0.805 }, [-29.2, 0.76], [-28.55, 0.74], [-28.45, 1.42], { z: -28.62, t: 0.835 }], [[-28.42, 0.74], [-27.6, 0.82], [-27.45, 1.0], [-27.8, 1.46], [-28.34, 1.44]]].forEach(function (g) { peau.forme(g, { c: '#0a1118', r: 0.04, l: 0.25 }); peau.trait(g, { c: '#3a414b', l: 2, h: 100 }, 0, true); });
        /* lettrages */
        peau.texte('ZÉNITH', -17.4, 0.86, 1.02, { c: L.encre, police: POLICE_I, espace: 0.12 }); peau.texte('GG-ZEN', 26.4, 1.86, 0.62, { c: '#ffffff', police: POLICE }); peau.texte('GGgames', -23.7, -1.0, 0.34, { c: L.encre, police: POLICE_I });
        /* découpes du train */
        zF1.forme(rect(pn[0], 0, pn[1], tN), { trou: true }); zF1.forme(rect(pn[0], 2 - tN, pn[1], 2), { trou: true });
        zF1.forme(rect(0.9, 0, 1.2, 0.3), { trou: true }); zF1.forme(rect(0.9, 1.7, 1.2, 2), { trou: true }); zF2.forme(rect(1.0, 0, 7.4, 0.24), { trou: true }); zF2.forme(rect(1.0, 1.76, 7.4, 2), { trou: true });
        [0, 1].forEach(function (k) { zK.forme(rect(pV[k][0], 0, pV[k][1], tV[k][1]), { trou: true }); zK.forme(rect(pV[k][0], 2 - tV[k][1], pV[k][1], 2), { trou: true }); });
      };
    }
  };

  /* ============================================================ instruments dessinés */

  var BLANC = '#f4f4ef', NOIR = '#0c0d10', ORANGE = '#ff9d2e', VERT = '#3fdc6b', ROUGE = '#ff3b30', JAUNE = '#ffd23f', CYAN = '#49d6ff', MAGENTA = '#ff5ce0';
  var CIEL_H = '#1c6fd0', CIEL_B = '#4aa3f2', TERRE_H = '#9a6230', TERRE_B = '#5b3716';
  function police(t, gras) { return (gras || 700) + ' ' + t + 'px Arial, Helvetica, sans-serif'; }
  function txt(c, s, x, y, t, coul, al, gras) { c.font = police(t, gras); c.textAlign = al || 'center'; c.textBaseline = 'middle'; c.fillStyle = coul; c.fillText(s, x, y); }
  function tiret(c, x0, y0, x1, y1, l, coul) { c.beginPath(); c.moveTo(x0, y0); c.lineTo(x1, y1); c.lineWidth = l; c.strokeStyle = coul; c.stroke(); }
  function deux(n) { return n < 10 ? '0' + n : '' + n; }
  function trois(n) { n = Math.round(n) % 360; if (n < 0) n += 360; return n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n; }

  /* fond d'un cadran rond de rayon 120, centré en 0 */
  function fondRond(c) {
    var g = c.createRadialGradient(0, -20, 10, 0, 0, 126); g.addColorStop(0, '#1d1f24'); g.addColorStop(0.75, '#111317'); g.addColorStop(1, '#050607');
    c.fillStyle = '#050607'; c.fillRect(-128, -128, 256, 256); c.beginPath(); c.arc(0, 0, 124, 0, 7); c.fillStyle = g; c.fill();
  }
  /* graduation circulaire : v0→a0 … v1→a1 (radians, 0 = haut, sens horaire) */
  function graduer(c, v0, v1, a0, a1, pas, grand, r, texteDe, t, rt) {
    for (var v = v0; v <= v1 + 1e-6; v += pas) {
      var a = mel(a0, a1, (v - v0) / (v1 - v0)), s = sin(a), k = -cos(a), gros = abs(v / grand - Math.round(v / grand)) < 1e-6;
      tiret(c, s * r, k * r, s * (r - (gros ? 17 : 10)), k * (r - (gros ? 17 : 10)), gros ? 4.5 : 2.5, BLANC);
      if (gros && texteDe) { var x = texteDe(v); if (x !== '') txt(c, x, s * (r - (rt || 36)), k * (r - (rt || 36)), t || 24, BLANC); }
    }
  }
  function arc(c, r, l, a0, a1, coul) { c.beginPath(); c.arc(0, 0, r, a0 - PI / 2, a1 - PI / 2); c.lineWidth = l; c.strokeStyle = coul; c.stroke(); }
  function aiguille(c, a, long, larg, coul, queue) {
    var q = queue === undefined ? 22 : queue, i;
    for (i = 0; i < 2; i++) {          /* ombre portée, puis l'aiguille */
      c.save(); if (!i) c.translate(3, 5); c.rotate(a);
      c.beginPath(); c.moveTo(-larg, q); c.lineTo(-larg, -long * 0.72); c.lineTo(0, -long); c.lineTo(larg, -long * 0.72); c.lineTo(larg, q); c.closePath(); c.fillStyle = i ? (coul || BLANC) : 'rgba(0,0,0,.45)'; c.fill(); c.restore();
    }
  }
  function moyeu(c, r) { c.beginPath(); c.arc(0, 0, r || 11, 0, 7); c.fillStyle = '#26292f'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#3b3f47'; c.stroke(); }
  function reflet(c) { var g = c.createLinearGradient(-90, -120, 40, 60); g.addColorStop(0, 'rgba(255,255,255,.10)'); g.addColorStop(0.45, 'rgba(255,255,255,.025)'); g.addColorStop(0.46, 'rgba(255,255,255,0)'); c.beginPath(); c.arc(0, 0, 124, 0, 7); c.fillStyle = g; c.fill(); }
  function bille(c, x, y, l, d) {
    c.save(); c.translate(x, y); c.beginPath(); c.arc(0, -l * 2.2, l * 2.2 + 11, PI / 2 - 0.235, PI / 2 + 0.235); c.arc(0, -l * 2.2, l * 2.2 - 11, PI / 2 + 0.235, PI / 2 - 0.235, true); c.closePath(); c.fillStyle = '#e8ecd9'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#000'; c.stroke();
    var a = borne(d, -1, 1) * 0.185; c.beginPath(); c.arc(sin(a) * l * 2.2, -l * 2.2 + cos(a) * l * 2.2, 9.5, 0, 7); c.fillStyle = '#111'; c.fill();
    tiret(c, -12, -12, -12, 13, 2.5, '#000'); tiret(c, 12, -12, 12, 13, 2.5, '#000'); c.restore();
  }
  /* horizon : ciel et terre, r = demi-hauteur visible, px = pixels par degré */
  function ciel(c, tang, roul, r, px, ech) {
    c.save(); c.rotate(-roul * RAD); var y = borne(tang, -90, 90) * px, R = r * 1.9, g;
    g = c.createLinearGradient(0, y - r * 1.6, 0, y); g.addColorStop(0, CIEL_H); g.addColorStop(1, CIEL_B); c.fillStyle = g; c.fillRect(-R, min(y, 0) - 2 * R, 2 * R, 2 * R + max(y, 0) - min(y, 0) + 0.5 + (y < 0 ? 0 : 0)); c.fillRect(-R, y - 2 * R, 2 * R, 2 * R);
    g = c.createLinearGradient(0, y, 0, y + r * 1.6); g.addColorStop(0, TERRE_H); g.addColorStop(1, TERRE_B); c.fillStyle = g; c.fillRect(-R, y, 2 * R, 3 * R);
    tiret(c, -R, y, R, y, 3.5, '#fff');
    var p0 = Math.round(tang / 5) * 5, i, l;
    for (i = p0 - 25; i <= p0 + 25; i += 5) { if (!i || i > 90 || i < -90) continue; l = (i % 10 ? 18 : 36) * (ech || 1); var yy = y - i * px; if (abs(yy) > r * 0.78) continue; tiret(c, -l, yy, l, yy, 2.6, '#fff'); if (i % 10 === 0) { txt(c, '' + abs(i), -l - 17 * (ech || 1), yy, 17 * (ech || 1), '#fff'); txt(c, '' + abs(i), l + 17 * (ech || 1), yy, 17 * (ech || 1), '#fff'); } }
    c.restore();
  }

  /*
   * Un cadran : { fond(c, X) dessiné une fois, cle(X) valeur arrondie qui décide du redessin, dessin(c, X) }
   * X rassemble les valeurs du moment dans les unités affichées (voir releve()).
   */
  var CADRANS = {
    vitesse: {
      fond: function (c, X) {
        var V = X.vit, a = function (v) { return mel(-2.5, 2.6, v / V.max); }; fondRond(c);
        arc(c, 118, 9, a(V.vs1), a(V.vno), '#1fae4a'); arc(c, 118, 9, a(V.vno), a(V.vne), JAUNE); if (V.vfe > V.vs0 + 1) arc(c, 107, 8, a(V.vs0), a(V.vfe), '#f4f4ef');
        graduer(c, 0, V.max, -2.5, 2.6, V.pas / 2, V.pas, 113, function (v) { return v > 0 || V.pas < 60 ? '' + v : '0'; }, 25, 38);
        c.save(); c.rotate(a(V.vne)); tiret(c, 0, -122, 0, -94, 7, ROUGE); c.restore(); txt(c, 'VITESSE', 0, 42, 16, '#c8ccd0'); txt(c, X.uv, 0, 62, 18, '#c8ccd0');
      },
      cle: function (X) { return Math.round(X.vi * 2); },
      dessin: function (c, X) { aiguille(c, mel(-2.5, 2.6, borne(X.vi, 0, X.vit.max * 1.02) / X.vit.max), 102, 6.5); moyeu(c); }
    },
    alti: {
      fond: function (c, X) { fondRond(c); graduer(c, 0, 9.8, 0, 9.8 / 10 * 2 * PI, 0.2, 1, 117, function (v) { return '' + Math.round(v); }, 31, 38); txt(c, 'ALT', -44, -14, 16, '#c8ccd0'); txt(c, X.ua, -44, 6, 17, '#c8ccd0'); },
      cle: function (X) { return Math.round(X.alt * (X.metrique ? 1 : 0.33)); },
      dessin: function (c, X) {
        var A = X.alt, U = 1000; c.fillStyle = '#000'; c.fillRect(-46, 34, 92, 33); c.lineWidth = 2; c.strokeStyle = '#6b7078'; c.strokeRect(-46, 34, 92, 33); txt(c, '' + Math.round(A / (X.metrique ? 1 : 10)) * (X.metrique ? 1 : 10), 0, 52, 27, BLANC);
        aiguille(c, A / (U * 10) * 2 * PI, 62, 9, '#dfe2e4'); aiguille(c, (A % U) / U * 2 * PI, 104, 5.5); moyeu(c);
      }
    },
    vario: {
      fond: function (c, X) {
        fondRond(c); var m = X.vzMax, i, p = X.vzPas; for (i = -m; i <= m + 1e-6; i += p / 2) { var a = angV(i, m), s = sin(a), k = -cos(a), gros = abs(i / p - Math.round(i / p)) < 1e-6; tiret(c, s * 116, k * 116, s * (gros ? 98 : 105), k * (gros ? 98 : 105), gros ? 4.5 : 2.5, BLANC); if (gros && abs(i) < m + 1e-6 && (i !== -m)) txt(c, '' + abs(Math.round(i)), s * 79, k * 79, 26, BLANC); }
        txt(c, 'VARIO', 14, -26, 16, '#c8ccd0'); txt(c, X.uz, 14, 28, 17, '#c8ccd0'); txt(c, '▲', -52, -30, 17, '#c8ccd0'); txt(c, '▼', -52, 32, 17, '#c8ccd0');
      },
      cle: function (X) { return Math.round(angV(X.vz, X.vzMax) * 90); },
      dessin: function (c, X) { aiguille(c, angV(X.vz, X.vzMax), 104, 6); moyeu(c); }
    },
    tours: {
      fond: function (c, X) {
        fondRond(c); var a = function (v) { return mel(-2.3, 2.3, v / 32); }; arc(c, 117, 10, a(20), a(26), '#1fae4a');
        graduer(c, 0, 32, -2.3, 2.3, 1, 5, 114, function (v) { return '' + v; }, 26, 39); c.save(); c.rotate(a(27)); tiret(c, 0, -122, 0, -94, 7, ROUGE); c.restore(); txt(c, 'TOURS', 0, 40, 16, '#c8ccd0'); txt(c, '× 100', 0, 60, 16, '#c8ccd0');
      },
      cle: function (X) { return Math.round(X.tours / 12); },
      dessin: function (c, X) { aiguille(c, mel(-2.3, 2.3, borne(X.tours / 3200, 0, 1.02)), 102, 6.5); moyeu(c); }
    },
    horizon: {
      fond: function (c) { c.fillStyle = '#050607'; c.fillRect(-128, -128, 256, 256); },
      cle: function (X) { return Math.round(X.tang * 4) + '/' + Math.round(X.roul * 2) + '/' + Math.round(X.bille * 20) + X.cleIls; },
      dessin: function (c, X) {
        var i; c.save(); c.beginPath(); c.arc(0, 0, 122, 0, 7); c.clip(); ciel(c, X.tang, X.roul, 122, 3.1, 1.05);
        /* échelle d'inclinaison, liée au ciel */
        c.save(); c.rotate(-X.roul * RAD); [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60].forEach(function (a) { c.save(); c.rotate(a * RAD); tiret(c, 0, -122, 0, a % 30 ? -109 : -101, 3.2, '#fff'); c.restore(); }); c.beginPath(); c.moveTo(0, -100); c.lineTo(-9, -120); c.lineTo(9, -120); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.restore();
        c.beginPath(); c.moveTo(0, -97); c.lineTo(-9, -80); c.lineTo(9, -80); c.closePath(); c.fillStyle = ORANGE; c.fill();
        /* maquette */
        c.lineCap = 'round'; c.lineJoin = 'round'; [['#000', 11], [ORANGE, 6.5]].forEach(function (k) { c.beginPath(); c.moveTo(-74, 0); c.lineTo(-32, 0); c.lineTo(-20, 13); c.moveTo(74, 0); c.lineTo(32, 0); c.lineTo(20, 13); c.lineWidth = k[1]; c.strokeStyle = k[0]; c.stroke(); c.beginPath(); c.arc(0, 0, k[1] * 0.62, 0, 7); c.fillStyle = k[0]; c.fill(); }); c.lineCap = 'butt';
        if (X.ils) { tiret(c, X.ilsLoc * 52, -64, X.ilsLoc * 52, 64, 4, MAGENTA); tiret(c, -64, -X.ilsPente * 52, 64, -X.ilsPente * 52, 4, MAGENTA); }
        c.restore(); c.save(); c.beginPath(); c.arc(0, 0, 122, 0.52, PI - 0.52); c.closePath(); c.fillStyle = '#101216'; c.fill(); c.restore(); bille(c, 0, 91, 44, X.bille); arc(c, 123, 4, 0, 2 * PI, '#1b1d22');
      }
    },
    cap: {
      fond: function (c) { fondRond(c); },
      cle: function (X) { return Math.round(X.cap * 2) + X.cleIls; },
      dessin: function (c, X) {
        var i, L = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'O', '30', '33']; c.save(); c.rotate(-X.cap * RAD);
        for (i = 0; i < 72; i++) { c.save(); c.rotate(i * 5 * RAD); tiret(c, 0, -112, 0, i % 2 ? -104 : -97, i % 6 ? 2.5 : 4.5, BLANC); if (i % 6 === 0) txt(c, L[i / 6], 0, -78, i % 18 ? 24 : 32, i % 18 ? BLANC : ORANGE); c.restore(); } c.restore();
        c.beginPath(); c.moveTo(0, -101); c.lineTo(-10, -123); c.lineTo(10, -123); c.closePath(); c.fillStyle = ORANGE; c.fill();
        /* silhouette fixe */
        c.lineCap = 'round'; c.lineJoin = 'round'; c.beginPath(); c.moveTo(0, -46); c.lineTo(0, 44); c.moveTo(-42, -6); c.lineTo(42, -6); c.moveTo(-17, 38); c.lineTo(17, 38); c.lineWidth = 8; c.strokeStyle = ORANGE; c.stroke(); c.lineCap = 'butt';
        if (X.ils) { for (i = -2; i <= 2; i++) if (i) { c.beginPath(); c.arc(i * 21, 18, 3.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.beginPath(); c.arc(60, i * 17, 3, 0, 7); c.fill(); } tiret(c, X.ilsLoc * 42, -40, X.ilsLoc * 42, 52, 5, MAGENTA); c.beginPath(); c.moveTo(60, -X.ilsPente * 34 - 8); c.lineTo(68, -X.ilsPente * 34); c.lineTo(60, -X.ilsPente * 34 + 8); c.lineTo(52, -X.ilsPente * 34); c.closePath(); c.fillStyle = MAGENTA; c.fill(); }
      }
    },
    virage: {
      fond: function (c) { fondRond(c); [-1, 1].forEach(function (s) { [0, 22].forEach(function (a) { c.save(); c.rotate(s * (90 + (a ? a : 0)) * RAD); tiret(c, 0, -118, 0, -100, 5, BLANC); c.restore(); }); }); txt(c, 'G', -92, 62, 24, BLANC); txt(c, 'D', 92, 62, 24, BLANC); txt(c, 'VIRAGE', 0, -58, 16, '#c8ccd0'); txt(c, '2 MIN', 0, 100, 16, '#c8ccd0'); },
      cle: function (X) { return Math.round(X.taux * 12) + '/' + Math.round(X.bille * 20); },
      dessin: function (c, X) {
        c.save(); c.rotate(borne(X.taux / 3 * 22, -42, 42) * RAD); c.lineCap = 'round'; c.beginPath(); c.moveTo(-88, 0); c.lineTo(88, 0); c.lineWidth = 9; c.strokeStyle = BLANC; c.stroke(); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -27); c.lineWidth = 7; c.stroke(); c.beginPath(); c.arc(0, 0, 14, 0, 7); c.fillStyle = BLANC; c.fill(); c.restore(); bille(c, 0, 62, 50, X.bille);
      }
    },
    gmetre: {
      fond: function (c) { fondRond(c); var a = function (v) { return mel(-PI + 0.5, PI - 0.35, (v + 6) / 16); }; arc(c, 117, 9, a(-6), a(8), '#1fae4a'); arc(c, 117, 9, a(8), a(10), ROUGE); graduer(c, -6, 10, a(-6), a(10), 1, 2, 114, function (v) { return '' + v; }, 26, 38); txt(c, 'G', 0, 48, 28, '#c8ccd0'); },
      cle: function (X) { return Math.round(X.g * 12) + '/' + Math.round(X.gMax * 5) + '/' + Math.round(X.gMin * 5); },
      dessin: function (c, X) { var a = function (v) { return mel(-PI + 0.5, PI - 0.35, (borne(v, -6, 10) + 6) / 16); }; aiguille(c, a(X.gMax), 88, 3, ORANGE, 0); aiguille(c, a(X.gMin), 88, 3, ORANGE, 0); aiguille(c, a(X.g), 102, 6.5); moyeu(c); }
    },
    volets: {
      fond: function (c, X) { fondRond(c); graduer(c, 0, 3, 0.62, 2.52, 0.5, 1, 114, function (v) { return ['0', '10', '20', '30'][v]; }, 27, 38); txt(c, 'VOLETS', -22, -52, 19, '#c8ccd0'); txt(c, '°', 48, 0, 26, '#c8ccd0'); },
      cle: function (X) { return Math.round(X.volets * 60); },
      dessin: function (c, X) { c.save(); c.translate(-46, 6); c.beginPath(); c.moveTo(-46, 0); c.quadraticCurveTo(-40, -17, 0, -13); c.lineTo(20, -8); c.lineTo(20, 5); c.lineTo(-40, 7); c.closePath(); c.fillStyle = '#c8ccd0'; c.fill(); c.translate(20, -2); c.rotate(X.volets * 34 * RAD); c.beginPath(); c.moveTo(3, -6); c.lineTo(42, 0); c.lineTo(3, 7); c.closePath(); c.fillStyle = ORANGE; c.fill(); c.restore(); aiguille(c, mel(0.62, 2.52, X.volets), 100, 6, BLANC, 0); moyeu(c); }
    },
    essence: {
      fond: function (c) { fondRond(c); var a = function (v) { return mel(-2.1, -0.5, v); }, b = function (v) { return mel(2.1, 0.5, v); }, i; arc(c, 115, 9, a(0), a(0.12), ROUGE); arc(c, 115, 9, b(0.4), b(0), '#1fae4a'); for (i = 0; i <= 4; i++) [a(i / 4), b(i / 4)].forEach(function (q) { c.save(); c.rotate(q); tiret(c, 0, -116, 0, -98, i % 2 ? 3 : 5, BLANC); c.restore(); }); txt(c, 'P', -44, -76, 25, BLANC); txt(c, 'V', -58, 76, 25, BLANC); txt(c, 'ESSENCE', 0, 96, 15, '#c8ccd0'); txt(c, '°C', 46, -76, 22, BLANC); tiret(c, 0, -80, 0, 74, 2, '#3b3f47'); },
      cle: function (X) { return Math.round(X.essence * 60) + '/' + Math.round(X.chaleur * 40); },
      dessin: function (c, X) { c.save(); c.translate(-12, 0); aiguille(c, mel(-2.1, -0.5, X.essence), 84, 5, BLANC, 0); moyeu(c, 8); c.restore(); c.save(); c.translate(12, 0); aiguille(c, mel(2.1, 0.5, X.chaleur), 84, 5, BLANC, 0); moyeu(c, 8); c.restore(); }
    }
  };
  function angV(v, m) { var s = v < 0 ? -1 : 1, t = min(1, abs(v) / m); return -PI / 2 + s * Math.pow(t, 0.72) * 2.75; }

  /* poste radio : fréquences et distance ILS, chiffres ambrés */
  var RADIO = {
    fond: function (c) { c.fillStyle = '#0a0b0d'; c.fillRect(0, 0, 512, 256); [[14, 12], [14, 134]].forEach(function (p) { c.fillStyle = '#1a0f04'; c.fillRect(p[0], p[1], 484, 108); c.lineWidth = 3; c.strokeStyle = '#2b2e35'; c.strokeRect(p[0], p[1], 484, 108); }); txt(c, 'RADIO', 26, 32, 19, '#c98a3a', 'left'); },
    cle: function (X) { return X.ils ? 'i' + Math.round(X.ilsDist * 10) : 'n' + Math.round(X.cap); },
    dessin: function (c, X) { txt(c, '118.70', 252, 74, 66, '#ffae3d'); if (X.ils) { txt(c, 'ILS', 28, 160, 21, '#ff8ae8', 'left'); txt(c, X.ilsDist.toFixed(1).replace('.', ',') + ' ' + X.ud, 262, 196, 62, '#ff8ae8'); } else { txt(c, 'CAP', 28, 156, 19, '#c98a3a', 'left'); txt(c, trois(X.cap) + '°', 262, 196, 66, '#ffae3d'); } }
  };

  /* compas magnétique : une rose vue par la tranche */
  var COMPAS = {
    fond: function (c) { c.fillStyle = '#e9e2cf'; c.fillRect(0, 0, 192, 64); },
    cle: function (X) { return Math.round(X.cap); },
    dessin: function (c, X) { for (var i = Math.ceil((X.cap - 40) / 10) * 10; i <= X.cap + 40; i += 10) { var x = 96 + (i - X.cap) * 2.5, n = ((i % 360) + 360) % 360; tiret(c, x, 46, x, 64, n % 30 ? 2.5 : 4.5, '#111'); if (n % 30 === 0) txt(c, n % 90 ? '' + n / 10 : 'NESO'[n / 90], x, 24, 34, '#111'); } tiret(c, 96, 0, 96, 64, 3, ROUGE); }
  };
  /* rangée de voyants */
  var VOYANTS = {
    fond: function (c) { c.fillStyle = '#08090b'; c.fillRect(0, 0, 512, 64); },
    cle: function (X) { return (X.decro ? 1 : 0) + '/' + (X.essence < 0.12 ? 1 : 0) + '/' + (X.moteurOk ? 1 : 0); },
    dessin: function (c, X) { [['DÉCROCHAGE', X.decro, ROUGE, 190], ['ESSENCE', X.essence < 0.12, ORANGE, 150], ['HUILE', !X.moteurOk, ROUGE, 128]].reduce(function (x, k) { c.fillStyle = k[1] ? k[2] : '#1a1c21'; c.fillRect(x + 4, 7, k[3], 50); txt(c, k[0], x + 4 + k[3] / 2, 34, 23, k[1] ? '#fff' : '#4a4e56'); return x + k[3] + 14; }, 0); }
  };
  /* bandeau du pilote automatique (Comète) : rappels vitesse, cap, altitude */
  var BANDEAU = {
    fond: function (c) { c.fillStyle = '#0a0b0d'; c.fillRect(0, 0, 640, 64); },
    cle: function (X) { return Math.round(X.vi) + '/' + Math.round(X.cap) + '/' + Math.round(X.alt / 10); },
    dessin: function (c, X) { [['VIT', Math.round(X.vi), 0], ['CAP', trois(X.cap), 214], ['ALT', Math.round(X.alt / 10) * 10, 428]].forEach(function (k) { c.fillStyle = '#160c03'; c.fillRect(k[2] + 6, 6, 200, 52); txt(c, k[0], k[2] + 14, 32, 19, '#c98a3a', 'left'); txt(c, '' + k[1], k[2] + 198, 34, 42, '#ffb74a', 'right'); }); }
  };

  /* ---------- écrans de vol modernes ---------- */
  /* ruban vertical défilant : x, y centre, l × h, valeur, pas, px par unité */
  function ruban(c, x, y, l, h, v, pas, px, cote, dizaines, coul) {
    c.save(); c.beginPath(); c.rect(x, y - h / 2, l, h); c.clip(); c.fillStyle = 'rgba(28,34,44,.72)'; c.fillRect(x, y - h / 2, l, h);
    var i, i0 = Math.ceil((v - h / 2 / px) / pas) * pas; for (i = i0; i < v + h / 2 / px; i += pas) { if (i < 0 && dizaines) continue; var yy = y + (v - i) * px, gros = Math.round(i / pas) % 2 === 0; if (cote > 0) tiret(c, x + l - (gros ? 15 : 9), yy, x + l, yy, 3, '#fff'); else tiret(c, x, yy, x + (gros ? 15 : 9), yy, 3, '#fff'); if (gros) txt(c, '' + i, cote > 0 ? x + l - 21 : x + 21, yy, 25, coul || '#fff', cote > 0 ? 'right' : 'left'); }
    c.restore();
  }
  function casier(c, x, y, l, h, s, t, coul, pt) { c.beginPath(); if (pt > 0) { c.moveTo(x, y - h / 2); c.lineTo(x + l, y - h / 2); c.lineTo(x + l, y - 9); c.lineTo(x + l + 13, y); c.lineTo(x + l, y + 9); c.lineTo(x + l, y + h / 2); c.lineTo(x, y + h / 2); } else if (pt < 0) { c.moveTo(x + l, y - h / 2); c.lineTo(x, y - h / 2); c.lineTo(x, y - 9); c.lineTo(x - 13, y); c.lineTo(x, y + 9); c.lineTo(x, y + h / 2); c.lineTo(x + l, y + h / 2); } else c.rect(x, y - h / 2, l, h); c.closePath(); c.fillStyle = '#000'; c.fill(); c.lineWidth = 3; c.strokeStyle = '#fff'; c.stroke(); txt(c, s, x + l / 2, y + 2, t, coul || '#fff'); }

  var ECRANS = {
    pfd: {      /* 640 × 512 */
      fond: function (c) { c.fillStyle = '#05070a'; c.fillRect(0, 0, 640, 512); },
      cle: function (X) { return Math.round(X.tang * 5) + '/' + Math.round(X.roul * 3) + '/' + Math.round(X.vi) + '/' + Math.round(X.alt) + '/' + Math.round(X.cap * 2) + '/' + Math.round(X.vz * 4) + X.cleIls; },
      dessin: function (c, X) {
        var V = X.vit, cx = 312, cy = 206, i;
        c.save(); c.beginPath(); c.rect(0, 0, 640, 420); c.clip(); c.translate(cx, cy); ciel(c, X.tang, X.roul, 280, 7.2, 1.55);
        c.save(); c.rotate(-X.roul * RAD); [-60, -45, -30, -20, -10, 10, 20, 30, 45, 60].forEach(function (a) { c.save(); c.rotate(a * RAD); tiret(c, 0, -178, 0, a % 30 ? -165 : -157, 4, '#fff'); c.restore(); }); arc(c, 178, 3, -PI / 3, PI / 3, '#fff'); c.beginPath(); c.moveTo(0, -176); c.lineTo(-11, -196); c.lineTo(11, -196); c.closePath(); c.fillStyle = '#fff'; c.fill(); c.restore();
        c.beginPath(); c.moveTo(0, -174); c.lineTo(-12, -154); c.lineTo(12, -154); c.closePath(); c.fillStyle = JAUNE; c.fill(); c.fillStyle = JAUNE; c.fillRect(-14 + borne(X.bille, -1, 1) * 26, -150, 28, 7);
        [['#000', 13], [JAUNE, 7.5]].forEach(function (k) { c.lineWidth = k[1]; c.strokeStyle = k[0]; c.lineJoin = 'round'; c.beginPath(); c.moveTo(-132, 0); c.lineTo(-64, 0); c.lineTo(-64, 16); c.moveTo(132, 0); c.lineTo(64, 0); c.lineTo(64, 16); c.stroke(); c.fillStyle = k[0]; c.fillRect(-k[1] * 0.75, -k[1] * 0.75, k[1] * 1.5, k[1] * 1.5); });
        c.restore();
        /* vitesse */
        var vy = function (v) { return cy + (X.vi - v) * X.pxV; }; ruban(c, 0, cy, 104, 412, X.vi, X.metrique ? 20 : 10, X.pxV, 1, true);
        c.save(); c.beginPath(); c.rect(96, 0, 12, 412); c.clip(); c.fillStyle = '#1fae4a'; c.fillRect(97, vy(V.vno), 10, vy(V.vs1) - vy(V.vno)); c.fillStyle = JAUNE; c.fillRect(97, vy(V.vne), 10, vy(V.vno) - vy(V.vne)); c.fillStyle = ROUGE; c.fillRect(97, -600, 10, vy(V.vne) + 600); c.fillRect(97, vy(X.vdec), 10, 900); c.fillStyle = '#fff'; for (i = vy(X.vdec); i < 420; i += 18) c.fillRect(97, i, 10, 7); c.restore();
        [['VR', V.vr, CYAN], ['AP', V.vref, VERT]].forEach(function (k) { var q = vy(k[1]); if (q > 14 && q < 396 && X.train > 0.5) { tiret(c, 97, q, 120, q, 5, k[2]); txt(c, k[0], 123, q, 19, k[2], 'left'); } });
        casier(c, 3, cy, 84, 50, '' + Math.round(X.vi), 36, X.vi < X.vdec * 1.06 && !X.sol ? ROUGE : '#fff', 1);
        /* altitude et vario */
        ruban(c, 506, cy, 104, 412, X.alt, X.metrique ? 50 : 100, X.metrique ? 0.62 : 0.31, -1, false); casier(c, 522, cy, 112, 50, '' + Math.round(X.alt / (X.metrique ? 1 : 10)) * (X.metrique ? 1 : 10), 34, '#fff', -1);
        if (X.haut < (X.metrique ? 760 : 2500)) { txt(c, '' + (X.haut < 100 ? Math.round(X.haut) : Math.round(X.haut / 10) * 10), cx, 372, 36, X.haut < (X.metrique ? 60 : 200) ? ORANGE : VERT); }
        c.fillStyle = 'rgba(10,14,20,.8)'; c.fillRect(612, 40, 28, 332); var z = borne(X.vz / X.vzMax, -1, 1), zz = (z < 0 ? -1 : 1) * Math.pow(abs(z), 0.65) * 150; [-1, -0.5, 0, 0.5, 1].forEach(function (k) { var u = (k < 0 ? -1 : 1) * Math.pow(abs(k), 0.65) * 150; tiret(c, 612, cy - u, 622, cy - u, 3, '#fff'); }); c.fillStyle = VERT; c.fillRect(624, min(cy, cy - zz), 12, abs(zz)); tiret(c, 612, cy - zz, 640, cy - zz, 5, VERT);
        if (abs(X.vz) > X.vzMax * 0.04) txt(c, (X.vz > 0 ? '+' : '−') + (X.metrique ? abs(X.vz).toFixed(0) : Math.round(abs(X.vz) / 100) * 100), 636, X.vz > 0 ? 24 : 392, 23, VERT, 'right');
        /* bandeau de cap */
        c.fillStyle = '#0a0d12'; c.fillRect(0, 412, 640, 100); c.save(); c.beginPath(); c.rect(112, 414, 400, 98); c.clip(); c.fillStyle = 'rgba(40,48,60,.8)'; c.fillRect(112, 424, 400, 56); for (i = Math.ceil((X.cap - 34) / 5) * 5; i <= X.cap + 34; i += 5) { var xx = cx + (i - X.cap) * 6.2, n = ((i % 360) + 360) % 360; tiret(c, xx, 424, xx, i % 10 ? 434 : 442, 3, '#fff'); if (n % 10 === 0) txt(c, n % 90 ? '' + n / 10 : 'NESO'[n / 90], xx, 460, n % 90 ? 23 : 28, n % 90 ? '#fff' : JAUNE); } c.restore(); casier(c, cx - 38, 494, 76, 34, trois(X.cap) + '°', 27, '#fff', 0); c.beginPath(); c.moveTo(cx, 436); c.lineTo(cx - 9, 420); c.lineTo(cx + 9, 420); c.closePath(); c.fillStyle = JAUNE; c.fill();
        txt(c, X.uv, 48, 432, 21, CYAN); txt(c, X.ua, 560, 432, 21, CYAN);
        /* ILS : losanges magenta */
        if (X.ils) { c.fillStyle = 'rgba(8,10,14,.62)'; c.fillRect(cx - 104, 386, 208, 24); c.fillRect(478, cy - 104, 24, 208); for (i = -2; i <= 2; i++) { if (i) { c.beginPath(); c.arc(cx + i * 44, 398, 5, 0, 7); c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke(); c.beginPath(); c.arc(490, cy + i * 44, 5, 0, 7); c.stroke(); } } tiret(c, cx, 387, cx, 409, 3, JAUNE); tiret(c, 479, cy, 501, cy, 3, JAUNE); losange(c, cx + X.ilsLoc * 88, 398, 12); losange(c, 490, cy - X.ilsPente * 88, 12); c.fillStyle = 'rgba(8,10,14,.72)'; c.fillRect(114, 6, 146, 32); txt(c, 'ILS  ' + X.ilsDist.toFixed(1).replace('.', ',') + ' ' + X.ud, 120, 23, 22, '#ff9cec', 'left'); }
        if (X.decro) { c.fillStyle = ROUGE; c.fillRect(cx - 98, 60, 196, 40); txt(c, 'DÉCROCHAGE', cx, 81, 26, '#fff'); }
      }
    },
    nd: {      /* 448 × 512 */
      fond: function (c) { c.fillStyle = '#05070a'; c.fillRect(0, 0, 448, 512); },
      cle: function (X) { return Math.round(X.cap) + '/' + Math.round(X.vsol) + X.cleIls + Math.round(X.gaz * 20); },
      dessin: function (c, X) {
        var i; c.save(); c.translate(224, 268); arc(c, 176, 3, 0, 2 * PI, '#fff'); [59, 118].forEach(function (r) { c.setLineDash([7, 9]); arc(c, r, 2, 0, 2 * PI, '#4f5a68'); c.setLineDash([]); });
        c.save(); c.rotate(-X.cap * RAD); for (i = 0; i < 72; i++) { c.save(); c.rotate(i * 5 * RAD); tiret(c, 0, -176, 0, i % 2 ? -166 : -159, i % 6 ? 2.5 : 4, '#fff'); if (i % 6 === 0) txt(c, i % 18 ? '' + i / 2 : 'NESO'[i / 18], 0, -138, i % 18 ? 25 : 32, i % 18 ? '#fff' : JAUNE); c.restore(); } c.restore();
        c.beginPath(); c.moveTo(0, -178); c.lineTo(-11, -200); c.lineTo(11, -200); c.closePath(); c.fillStyle = JAUNE; c.fill(); c.lineCap = 'round'; c.lineWidth = 9; c.strokeStyle = JAUNE; c.beginPath(); c.moveTo(0, -26); c.lineTo(0, 30); c.moveTo(-30, 0); c.lineTo(30, 0); c.moveTo(-12, 28); c.lineTo(12, 28); c.stroke(); c.lineCap = 'butt';
        if (X.ils) { for (i = -2; i <= 2; i++) if (i) { c.beginPath(); c.arc(i * 40, 0, 5, 0, 7); c.fillStyle = '#fff'; c.fill(); } tiret(c, 0, -118, 0, -66, 6, MAGENTA); tiret(c, 0, 66, 0, 118, 6, MAGENTA); tiret(c, X.ilsLoc * 80, -62, X.ilsLoc * 80, 62, 6, MAGENTA); } c.restore();
        casier(c, 180, 34, 88, 46, trois(X.cap), 34, '#fff', 0); txt(c, 'VS', 12, 28, 22, '#9fb0c4', 'left'); txt(c, '' + Math.round(X.vsol), 46, 28, 28, VERT, 'left'); if (X.ils) { txt(c, 'ILS', 436, 26, 22, MAGENTA, 'right'); txt(c, X.ilsDist.toFixed(1).replace('.', ',') + ' ' + X.ud, 436, 54, 26, MAGENTA, 'right'); }
      }
    },
    moteurs: {      /* 448 × 512 */
      fond: function (c, X) { c.fillStyle = '#05070a'; c.fillRect(0, 0, 448, 512); txt(c, X.jet ? 'POUSSÉE' : 'COUPLE', 224, 22, 21, '#9fb0c4'); txt(c, '%', 224, 48, 21, '#9fb0c4'); tiret(c, 16, 226, 432, 226, 2, '#35404e'); txt(c, 'VOLETS', 118, 250, 21, '#9fb0c4'); txt(c, 'TRAIN', 336, 250, 21, '#9fb0c4'); tiret(c, 16, 392, 432, 392, 2, '#35404e'); },
      cle: function (X) { return Math.round(X.n1 * 100) + '/' + Math.round(X.volets * 50) + '/' + Math.round(X.train * 20) + '/' + Math.round(X.essence * 100) + '/' + Math.round(X.eau / 40) + '/' + Math.round(X.aero * 10) + '/' + Math.round(X.inv * 5) + Math.round(X.trappe * 5); },
      dessin: function (c, X) {
        [98, 350].forEach(function (x) { c.save(); c.translate(x, 112); arc(c, 76, 7, -2.1, 1.25, '#d8dde2'); arc(c, 76, 9, 1.25, 1.6, ROUGE); var a = mel(-2.1, 1.35, borne(X.n1, 0, 1.05)); c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, 71, -2.1 - PI / 2, a - PI / 2); c.closePath(); c.fillStyle = 'rgba(63,220,107,.24)'; c.fill(); c.save(); c.rotate(a); tiret(c, 0, 0, 0, -84, 7, VERT); c.restore(); c.fillStyle = '#05070a'; c.fillRect(-2, 14, 80, 42); c.lineWidth = 2.5; c.strokeStyle = '#d8dde2'; c.strokeRect(-2, 14, 80, 42); txt(c, '' + Math.round(X.n1 * 100), 70, 36, 34, VERT, 'right'); if (X.inv > 0.05) txt(c, 'INV', 0, 88, 26, X.inv > 0.9 ? VERT : ORANGE); c.restore(); });
        /* volets et becs */
        c.save(); c.translate(104, 312); c.beginPath(); c.moveTo(-62, 0); c.quadraticCurveTo(-54, -22, 0, -16); c.lineTo(30, -9); c.lineTo(30, 6); c.lineTo(-54, 9); c.closePath(); c.fillStyle = '#d8dde2'; c.fill(); c.translate(34 + 12 * X.volets, 0); c.rotate(X.volets * 40 * RAD); c.beginPath(); c.moveTo(0, -8); c.lineTo(58, 0); c.lineTo(0, 7); c.closePath(); c.fillStyle = X.volets > 0.01 ? CYAN : '#d8dde2'; c.fill(); c.restore(); txt(c, X.volets < 0.01 ? 'RENTRÉS' : Math.round(X.volets * X.voletsMax) + '°', 118, 366, 28, X.volets < 0.01 ? '#d8dde2' : CYAN);
        /* train : trois témoins */
        [[336, 288], [288, 340], [384, 340]].forEach(function (p) { c.lineWidth = 3; var s = X.train > 0.98 ? 2 : X.train < 0.02 ? 0 : 1; c.fillStyle = s === 2 ? '#0f7a37' : s ? '#6b1712' : '#10151c'; c.fillRect(p[0] - 34, p[1] - 20, 68, 40); c.strokeStyle = s === 2 ? VERT : s ? ROUGE : '#4f5a68'; c.strokeRect(p[0] - 34, p[1] - 20, 68, 40); txt(c, s === 2 ? '▼' : s ? '//' : '—', p[0], p[1] + 1, 25, s === 2 ? '#d7ffe2' : s ? '#ffd1cc' : '#7f8b9a'); });
        /* carburant, eau ou aérofreins */
        txt(c, 'CARBURANT', 16, 420, 21, '#9fb0c4', 'left'); txt(c, Math.round(X.carb / 10) * 10 + ' kg', 16, 456, 31, X.essence < 0.12 ? ORANGE : VERT, 'left'); c.fillStyle = '#1b222c'; c.fillRect(16, 484, 188, 12); c.fillStyle = X.essence < 0.12 ? ORANGE : VERT; c.fillRect(16, 484, 188 * X.essence, 12);
        if (X.eauMax) { txt(c, X.trappe > 0.1 ? 'LARGAGE' : 'EAU', 244, 420, 21, X.trappe > 0.1 ? ORANGE : '#9fb0c4', 'left'); txt(c, Math.round(X.eau / 50) * 50 + ' l', 244, 456, 31, CYAN, 'left'); c.fillStyle = '#1b222c'; c.fillRect(244, 484, 188, 12); c.fillStyle = CYAN; c.fillRect(244, 484, 188 * X.eau / X.eauMax, 12); }
        else { txt(c, 'AÉROFREINS', 244, 420, 21, '#9fb0c4', 'left'); txt(c, X.aero > 0.03 ? 'SORTIS' : 'RENTRÉS', 244, 456, 29, X.aero > 0.03 ? ORANGE : '#d8dde2', 'left'); c.fillStyle = '#1b222c'; c.fillRect(244, 484, 188, 12); c.fillStyle = ORANGE; c.fillRect(244, 484, 188 * X.aero, 12); }
      }
    }
  };
  function losange(c, x, y, r) { c.beginPath(); c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); c.fillStyle = MAGENTA; c.fill(); c.lineWidth = 2; c.strokeStyle = '#2a0024'; c.stroke(); }

  /* ============================================================ habitacles */

  /*
   * Tout est donné dans un repère dont l'origine est l'œil du pilote (x droite, y haut, z arrière). Les cotes sont un peu
   * exagérées par rapport à un vrai poste : sur un écran de téléphone, un cadran doit rester lisible sans loupe.
   */
  var COCKPITS = {};

  function Poste(THREE, id, q) {
    var self = this; this.THREE = THREE; this.id = id; this.eco = q === 'eco';
    this.H = new Maille(); this.I = new Maille(); this.S = new Squelette(THREE); this.A = new Atlas(q === 'haute' ? 2048 : 1024); this.tuiles = []; this.anim = [];
    var A = this.A; this.zK = A.zone(8, 1230, 1000, 190, 0, 1, 0, 1);
    this.P = {
      noir: A.pastille('noir', '#17181b', 0.8), gris: A.pastille('gris', '#3a3e44', 0.7), clair: A.pastille('clair', '#8b8f93', 0.6), metal: A.pastille('metal', '#a9aeb4', 0.3, 1),
      cadre: A.pastille('cadre', '#0f1012', 0.45, 0.2), rouge: A.pastille('rouge', '#b5201c', 0.35), bleu: A.pastille('bleu', '#1c55b5', 0.4), jaune: A.pastille('jaune', '#e2ab13', 0.45), blanc: A.pastille('blanc', '#e6e7e6', 0.4), cuir: A.pastille('cuir', '#6a4027', 0.65), tissu: A.pastille('tissu', '#2b323d', 0.95), sol: A.pastille('sol', '#1d1f22', 0.98), sombre: A.pastille('sombre', '#060708', 1), ambre: A.pastille('ambre', '#ffb04a', 0.5, 0, 1), vert: A.pastille('vert', '#36d46a', 0.5, 0, 1)
    };
    this.pl = { z: -0.6, y: -0.2, t: 0.12 };
    /* point de la planche : x, y, saillie */
    this.surPlanche = function (x, y, d) { var p = self.pl; return [x, y + (d || 0) * p.t, p.z - (y - p.y) * p.t + (d || 0)]; };
  }
  /* face avant de la planche : contour donné par haut(x), bas y1 */
  Poste.prototype.planche = function (x0, x1, haut, y1, Z, n) {
    var self = this; n = n || 16;
    grille(this.H, 7, n + 1, function (r, c, s) { var x = mel(x0, x1, c / n), p = self.surPlanche(x, mel(y1, haut(x), r / 6), 0); s[0] = p[0]; s[1] = p[1]; s[2] = p[2]; }, function (r, c, k, u, P) { Z.uv(P[0], P[1], u); },
      { teinte: function (r) { return [0.62, 0.8, 0.95, 1, 0.92, 0.7, 0.42][r]; } });
  };
  /* casquette : lèvre rembourrée puis dessus qui fuit vers le pare-brise */
  Poste.prototype.casquette = function (x0, x1, haut, zl, yf, zf, uv, o) {
    o = o || {}; var self = this, n = o.n || 24, prof = [[-0.004, null], [-0.013, 0.014], [-0.015, 0.006], [-0.012, 0.0005], [-0.004, -0.001], [0.003, 0.004], [0.005, 0.014], [0.006, 0.03]], R = prof.length + 5;
    grille(this.H, R, n + 1, function (r, c, s) {
      var x = mel(x0, x1, c / n), h = haut(x) + 0.004, zL = typeof zl === 'function' ? zl(x) : zl; s[0] = x;
      if (r < prof.length) { var p = prof[r]; s[1] = h + p[0]; s[2] = p[1] === null ? self.surPlanche(x, h, 0)[2] : zL - p[1]; }
      else { var t = (r - prof.length + 1) / 5, yF = typeof yf === 'function' ? yf(x) : yf, zF = typeof zf === 'function' ? zf(x) : zf; s[1] = mel(h + 0.006, yF, t); s[2] = mel(zL - 0.03, zF, t); }
    }, function (r, c, k, u) { self.zK.uv(c / n, r / (R - 1), u); }, { teinte: function (r) { return r === 0 ? 0.25 : r < 3 ? 0.55 : r < 6 ? 1.35 : 1; } });
  };
  /* cuir grainé et couture de la casquette */
  Poste.prototype.peindreCasquette = function (coul, fil) {
    var z = this.zK, r = hasard(9), i; z.fond(coul, 0.86, 0);
    z.sur('c', function (c) { for (i = 0; i < 3800; i++) { c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.05)' : 'rgba(0,0,0,.14)'; c.fillRect(r(), r(), 0.0016, 0.012); } });
    z.sur('h', function (c) { for (i = 0; i < 3800; i++) { var g = 128 + Math.round((r() - 0.5) * 34); c.fillStyle = 'rgb(' + g + ',' + g + ',' + g + ')'; c.fillRect(r(), r(), 0.0022, 0.016); } });
    for (i = 0; i < 150; i++) z.trait(ligne([[(i + 0.2) / 150, 0.575], [(i + 0.75) / 150, 0.575]]), { c: fil, l: 2.2, h: 160 });
  };
  Poste.prototype.tuile = function (nom, genre, x, y, l, h, rl, rh) { var t = { nom: nom, d: genre, x: x, y: y, l: l, h: h, rl: rl || l, rh: rh || h, cle: null, fond: null }; this.tuiles.push(t); this[nom] = t; return t; };
  function uvTuile(B, t, a, b, s) { s[0] = (t.x + a * t.l) / B.tl; s[1] = 1 - (t.y + b * t.h) / B.th; }
  /* cadran rond encastré : disque + lunette ; vis aux quatre coins de la platine */
  Poste.prototype.rond = function (t, x, y, d, o) {
    o = o || {}; var I = this.I, H = this.H, self = this, r = d / 2, n = this.eco ? 20 : 28, i, u = [0, 0], ids = [], p = this.surPlanche(x, y, 0.001);
    uvTuile(this, t, 0.5, 0.5, u); var k = I.som(p[0], p[1], p[2], 0, 0, 1, u[0], u[1]);
    for (i = 0; i < n; i++) { var a = i / n * 2 * PI; p = this.surPlanche(x + cos(a) * r, y + sin(a) * r, 0.001); uvTuile(this, t, 0.5 + cos(a) * 0.484, 0.5 - sin(a) * 0.484, u); ids.push(I.som(p[0], p[1], p[2], 0, 0, 1, u[0], u[1])); }
    for (i = 0; i < n; i++) I.tri(k, ids[i], ids[(i + 1) % n]);
    var z = p = this.surPlanche(x, y, 0), T = [0, this.pl.t, 1];
    tour(H, [[-0.001, r * 1.0], [0.010, r * 1.005], [0.0125, r * 1.035], [0.011, r * 1.07], [0.0, r * 1.085]].reverse(), z, T, n, o.uv || this.P.cadre, { teinte: function (j) { return j === 4 ? 0.35 : 1; } });
    if (o.bouton !== false) { var q = this.surPlanche(x - r * 0.86, y - r * 0.86, 0.0); tour(H, [[0.016, 0.001], [0.016, 0.0075], [0, 0.009]].reverse(), q, T, 9, this.P.noir, { dur: [1] }); }
  };
  /* écran rectangulaire dans son cadre épais à touches */
  Poste.prototype.ecran = function (t, x, y, l, h, o) {
    o = o || {}; var self = this, ua = [0, 0], ub = [0, 0], uc = [0, 0], ud = [0, 0], P = function (a, b, d) { return self.surPlanche(x + a, y + b, d); }, b = o.bord || 0.012;
    uvTuile(this, t, 0, 1, ua); uvTuile(this, t, 1, 1, ub); uvTuile(this, t, 1, 0, uc); uvTuile(this, t, 0, 0, ud);
    quad(this.I, P(-l / 2, -h / 2, 0.004), P(l / 2, -h / 2, 0.004), P(l / 2, h / 2, 0.004), P(-l / 2, h / 2, 0.004), ua, ub, uc, ud);
    var coins = [], i, k, rr = 0.012, pf = [[0, 0.004], [0.001, 0.010], [0.004, 0.0125], [b, 0.0125], [b + 0.004, 0.009], [b + 0.004, 0]];
    [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]].forEach(function (c) { for (i = 0; i <= 2; i++) coins.push([c[0], c[1], (c[2] + i * 45) * RAD]); });
    coins.push(coins[0]);
    grille(this.H, pf.length, coins.length, function (r, c, s) { var q = coins[c], d = pf[pf.length - 1 - r], e = max(rr * min(1, d[0] / 0.008), 0.0005), p = P(q[0] * (l / 2 + d[0] - e) + cos(q[2]) * e, q[1] * (h / 2 + d[0] - e) + sin(q[2]) * e, d[1]); s[0] = p[0]; s[1] = p[1]; s[2] = p[2]; }, function (r, c, q, u, Q) { (o.uv || self.P.cadre)(Q, u); }, { boucle: true });
    if (o.touches) for (i = 0; i < o.touches; i++) boite(this.H, P(mel(-l / 2, l / 2, (i + 0.5) / o.touches), -h / 2 - b * 0.55, 0.0135), [0.014, 0.007, 0.004], this.P.gris, { sansDessous: true });
  };
  /* petites manettes, boutons, interrupteurs */
  Poste.prototype.bascule = function (x, y, haut) { var a = this.surPlanche(x, y, 0), b = this.surPlanche(x, y + (haut ? 0.012 : -0.012), 0.02); tube(this.H, [a, b], [0.0032, 0.0048], [0.0032, 0.0048], 6, this.P.metal, { ref: [1, 0, 0], bouts: false }); tour(this.H, [[0.003, 0.0045], [0, 0.0075]].reverse(), a, [0, 0, 1], 7, this.P.metal); };
  Poste.prototype.mollette = function (x, y, r, uv) { tour(this.H, [[0, r * 1.1], [0.004, r * 1.1], [0.005, r], [0.017, r * 0.92], [0.017, 0.001]], this.surPlanche(x, y, 0), [0, 0, 1], 12, uv || this.P.noir, { dur: [1, 3] }); };
  /* montant profilé, section presque rectangulaire */
  Poste.prototype.montant = function (pts, a, b, uv, n) { var H = this.H, t = H.teinte; tube(H, pts, a, b, n || 8, uv, { ref: [0, 0, 1] }); H.teinte = t; };

  /* volant à deux cornes ; bones : colonne (avance/recule), volant (tourne) */
  Poste.prototype.volant = function (x, y, z, o) {
    o = o || {}; var S = this.S, H = this.H, P = this.P, e = o.e || 1, col = S.ajoute('colonne' + (o.nom || ''), 0, [x, y, z], [0, 0, 1]), vol = S.ajoute('volant' + (o.nom || ''), 'colonne' + (o.nom || ''), [x, y, z], [0, 0, 1]), g = o.gaine || P.noir;
    H.os = col; tube(H, [[x, y, z - 0.02], [x, y, z - 0.34]], 0.014, 0.014, 9, P.metal);
    H.os = vol;
    boite(H, [x, y, z], [0.085 * e, 0.05 * e, 0.034], P.noir, { e: 0.85 }); boite(H, [x, y, z + 0.018], [0.05 * e, 0.024 * e, 0.004], P.gris);
    [1, -1].forEach(function (s) {
      tube(H, [[x + 0.03 * e * s, y - 0.006, z], [x + 0.085 * e * s, y - 0.016 * e, z + 0.004], [x + 0.122 * e * s, y - 0.004 * e, z + 0.008], [x + 0.137 * e * s, y + 0.03 * e, z + 0.01]], [0.0125 * e, 0.012 * e, 0.0135 * e, 0.0155 * e], [0.0125 * e, 0.012 * e, 0.0135 * e, 0.0155 * e], 9, P.gris);
      tube(H, [[x + 0.137 * e * s, y + 0.028 * e, z + 0.01], [x + 0.14 * e * s, y + 0.06 * e, z + 0.006], [x + 0.136 * e * s, y + 0.1 * e, z - 0.004], [x + 0.129 * e * s, y + 0.125 * e, z - 0.012]], [0.0165 * e, 0.0175 * e, 0.017 * e, 0.0135 * e], [0.0185 * e, 0.0195 * e, 0.019 * e, 0.015 * e], 10, g, { bouts: true, ref: [0, 0, 1] });
      boite(H, [x + 0.127 * e * s, y + 0.112 * e, z + 0.012], [0.012, 0.012, 0.008], s > 0 ? P.gris : P.rouge);
    });
    H.os = 0; this.anim.push({ col: col, vol: vol });
  };
  /* levier pivotant (gaz, volets, train) : bone tourne autour de x */
  Poste.prototype.levier = function (nom, x, y, z, h, tete, uv, incl) {
    var H = this.H, os = this.S.ajoute(nom, 0, [x, y, z], [1, 0, 0]), a = incl || 0; H.os = os;
    tube(H, [[x, y, z], [x, y + h * cos(a), z + h * sin(a)]], 0.0045, 0.008, 6, this.P.metal);
    var c = [x, y + h * cos(a), z + h * sin(a)];
    if (tete === 'boule') boule(H, c, [0.015, 0.015, 0.015], uv, 10, 6); else boite(H, c, tete, uv, { e: 0.86 });
    H.os = 0; return os;
  };
  function palonnier(B, x, y, z, e) { [1, -1].forEach(function (s) { var os = B.S.ajoute('pedale' + s + x, 0, [x + 0.09 * s, y, z], [1, 0, 0]); B.H.os = os; boite(B.H, [x + 0.09 * s, y, z], [0.09, 0.11, 0.02], B.P.gris, { Y: norme([0, 1, -0.35]) }); tube(B.H, [[x + 0.09 * s, y - 0.05, z], [x + 0.06 * s, y - 0.12, z - 0.18]], 0.01, 0.01, 6, B.P.metal); B.H.os = 0; B.anim.push({ pedale: os, s: s }); }); }
  /* vis cruciforme dessinée sur la planche */
  function vis(z, x, y) { z.forme(function (c) { c.arc(x, y, 0.0048, 0, 7); }, { c: '#7d8288', r: 0.35, m: 0.9, h: 170 }); z.trait(ligne([[x - 0.003, y - 0.002], [x + 0.003, y + 0.002]]), { c: '#24272b', l: 2 }); }
  function etiquette(z, s, x, y, t, coul) { z.texte(s, x, y, t || 0.011, { c: coul || '#d9dcdd', haut: [0, 1], police: '700 100px Arial, Helvetica, sans-serif' }); }

  function uvPast(p) { var u = [0, 0]; p(null, u); return u; }

  /* ------------------------------------------------------------ Cigale : planche classique */
  COCKPITS.cigale = function (B) {
    var sb = uvPast(B.P.sol), H = B.H, P = B.P, A = B.A, zP = A.zone(8, 8, 2032, 700, -0.6, 1.16, -0.08, -0.62), zF = A.zone(8, 716, 1000, 500, -0.9, 0.9, 0.4, -0.75), zC = A.zone(1016, 716, 500, 500, 0, 1, 0, 1), coque = A.pastille('coque', '#b3ab9d', 0.8), haut = function (x) { var d = abs(x - 0.28) / 0.86; return -0.125 - 0.05 * Math.pow(d, 4); };
    B.tl = 1024; B.th = 832; var i;
    ['tours', 'vitesse', 'horizon', 'alti', 'vario', 'cap', 'virage', 'volets'].forEach(function (n, j) { B.tuile(n, CADRANS[n], (j % 4) * 256, Math.floor(j / 4) * 256, 256, 256); });
    B.tuile('essence', CADRANS.essence, 0, 512, 256, 256); B.tuile('radio', RADIO, 256, 512, 512, 256); B.tuile('voyants', VOYANTS, 0, 768, 512, 64); B.tuile('compas', COMPAS, 512, 768, 192, 64);
    B.pl = { z: -0.6, y: -0.2, t: 0.1 };
    B.planche(-0.58, 1.14, haut, -0.6, zP, 20);
    B.casquette(-0.6, 1.16, haut, function (x) { return -0.53 - 0.04 * Math.pow(abs(x - 0.28) / 0.88, 3); },
      function (x) { var d = abs(x - 0.28) / 0.53; return max(-0.23, d < 1 ? -0.51 + 0.385 * Math.pow(1 - Math.pow(d, 2.7), 1 / 2.7) - 0.003 : -0.6); }, function (x) { return -0.965 + 0.1 * lisse(0.5, 0.88, abs(x - 0.28)); }, null, { n: 34 });
    var pas = 0.157, y1 = -0.243;
    ['tours', 'vitesse', 'horizon', 'alti', 'cap', 'vario'].forEach(function (n, j) { B.rond(B[n], (j - 2.35) * pas, y1, 0.147); });
    B.rond(B.virage, -0.35 * pas, -0.405, 0.126); B.rond(B.volets, 0.6 * pas, -0.405, 0.126); B.rond(B.essence, -1.3 * pas, -0.405, 0.126);
    B.ecran(B.radio, 0.7, -0.205, 0.22, 0.11, { touches: 5 }); B.ecran(B.voyants, 0.7, -0.306, 0.2, 0.025, { bord: 0.005 });
    [0.62, 0.66, 0.74, 0.78].forEach(function (x, j) { B.mollette(x, -0.36, j % 2 ? 0.009 : 0.013); }); for (i = 0; i < 7; i++) B.bascule(-0.5 + i * 0.044, -0.5, i !== 3); 
    /* boîte à gants, manettes */
    boite(H, [0.36, -0.44, -0.555], [0.2, 0.12, 0.1], P.noir, { e: 0.95 });
    B.os = { gaz: B.levier('gaz', 0.325, -0.45, -0.52, 0.12, 'boule', P.noir, 0.5), melange: B.levier('melange', 0.395, -0.45, -0.52, 0.11, 'boule', P.rouge, 0.5) };
    B.volant(0, -0.365, -0.415, { gaine: P.noir }); B.volant(0.56, -0.365, -0.415, { nom: '2' });
    palonnier(B, 0, -0.78, -0.75); palonnier(B, 0.56, -0.78, -0.75);
    /* structure : montants, traverse, portes, plafond */
    var m = 0.28; H.teinte = 0.8;
    [1, -1].forEach(function (s) {
      var X = function (d) { return m + s * d; };
      B.montant([[X(0.96), -0.2, -0.86], [X(0.93), 0.0, -0.71], [X(0.88), 0.2, -0.54], [X(0.8), 0.345, -0.4]], [0.028, 0.023, 0.021, 0.027], [0.036, 0.03, 0.028, 0.034], coque, 10);
      B.montant([[X(0.8), 0.345, -0.4], [X(0.6), 0.392, -0.46], [X(0.3), 0.412, -0.5], [X(0), 0.418, -0.51]], 0.035, 0.03, coque, 8);
      B.montant([[X(0.95), -0.2, 0.42], [X(0.92), 0.1, 0.45], [X(0.82), 0.35, 0.44]], 0.04, 0.05, coque, 8);
      B.montant([[X(0.955), -0.17, -0.9], [X(0.96), -0.165, -0.3], [X(0.95), -0.165, 0.5], [X(0.9), -0.12, 1.3]], [0.035, 0.035, 0.035, 0.03], [0.022, 0.024, 0.024, 0.02], P.noir, 8);
      grille(H, 6, 4, function (r, c, v) { var z = mel(-0.95, 1.4, r / 5), y = [-0.17, -0.34, -0.6, -0.95][c]; v[0] = X([0.955, 0.94, 0.94, 0.9][c]); v[1] = y; v[2] = z; }, function (r, c, k, u, Q) { zF.uv(-Q[2], Q[1], u); }, { inverse: s > 0, teinte: function (r, c) { return [1, 0.8, 0.55, 0.35][c]; } });
      boite(H, [X(0.9), -0.36, 0.02], [0.07, 0.045, 0.34], P.cuir, { e: 0.9 });
      /* linteau de porte, sous l'emplanture de l'aile */
      grille(H, 2, 5, function (r, c, v) { v[0] = X(r ? 0.80 : 0.893); v[1] = r ? 0.37 : 0.182; v[2] = mel(r ? -0.4 : -0.545, 0.62, c / 4); }, function (r, c, k, u) { coque(null, u); }, { inverse: s < 0, teinte: function (r) { return r ? 0.8 : 0.95; } });
      tube(H, [[X(0.893), 0.182, -0.545], [X(0.893), 0.182, 0.62]], 0.014, 0.012, 6, P.noir);
      B.montant([[X(0.82), 0.35, -0.42], [X(0.86), 0.33, 0], [X(0.82), 0.35, 0.5]], 0.03, 0.025, coque, 8);
    });
    grille(H, 4, 7, function (r, c, v) { var t = c / 6 * 2 - 1; v[0] = m + t * 0.84; v[1] = 0.43 - 0.08 * t * t; v[2] = mel(-0.5, 1.5, r / 3); }, function (r, c, k, u) { coque(null, u); }, { inverse: true, teinte: function (r) { return r ? 0.7 : 0.85; } });
    grille(H, 3, 5, function (r, c, v) { v[0] = m + (c / 4 * 2 - 1) * 0.92; v[1] = -0.93; v[2] = mel(-1.0, 1.5, r / 2); }, function (r, c, k, u) { P.sol(null, u); }, { inverse: false, teinte: function () { return 0.6; } });
    /* tablier sous la planche, sièges, cloison */
    quad(H, [-0.62, -0.95, -0.95], [1.18, -0.95, -0.95], [1.18, -0.3, -0.95], [-0.62, -0.3, -0.95], sb, sb, sb, sb);
    H.teinte = 0.75; siege(H, P, 0.56, -0.62, 0.02, 0.48, 0.62, P.cuir); boite(H, [0, -0.62, 0.05], [0.48, 0.12, 0.5], P.cuir); boite(H, [m, -0.3, 1.35], [1.7, 1.3, 0.1], coque); H.teinte = 1;
    /* compas magnétique au-dessus de la casquette */
    boule(H, [0.44, -0.107, -0.78], [0.034, 0.03, 0.03], P.noir, 12, 8); var pl0 = B.pl; B.pl = { z: -0.752, y: -0.107, t: 0 }; B.ecran(B.compas, 0.44, -0.105, 0.054, 0.018, { bord: 0.003 }); B.pl = pl0; boite(H, [0.44, -0.145, -0.78], [0.03, 0.04, 0.03], P.noir);
    return {
      yeux: 1, gaz: function (os, X) { os[B.os.gaz].angle = mel(0.35, -0.35, X.gaz); os[B.os.melange].angle = -0.25; },
      peindre: function () {
        zP.fond('#474a50', 0.78, 0); B.peindreCasquette('#232428', '#b9a98a'); zP.forme(rect(-0.62, 0.1, 1.2, -0.7), { c: 'rgba(255,255,255,.015)' });
        zP.sur('c', function (c) { var r = hasard(3), i; for (i = 0; i < 2600; i++) { c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.045)' : 'rgba(0,0,0,.09)'; c.fillRect(-0.6 + r() * 1.76, -0.62 + r() * 0.56, 0.0022, 0.0022); } });
        zP.trait(rect(-0.57, -0.118, 0.565, -0.292), { c: '#15171a', l: 3, h: 80 }); zP.trait(rect(0.575, -0.118, 1.1, -0.4), { c: '#15171a', l: 3, h: 80 }); zP.trait(rect(0.85, -0.17, 1.08, -0.36), { c: '#15171a', l: 3, h: 80 }); zP.forme(rect(0.852, -0.172, 1.078, -0.358), { c: '#4a3426', r: 0.7 }); zP.forme(function (c) { c.arc(0.965, -0.2, 0.012, 0, 7); }, { c: '#a9aeb4', r: 0.3, m: 1 });
        [[-0.56, -0.125], [0.557, -0.125], [-0.56, -0.285], [0.557, -0.285], [0.585, -0.125], [1.09, -0.17], [0.585, -0.39], [1.09, -0.39]].forEach(function (p) { vis(zP, p[0], p[1]); });
        etiquette(zP, 'GG-CIG', 0.965, -0.265, 0.03, '#e8d9b8'); etiquette(zP, 'CIGALE', 0.965, -0.305, 0.016, '#c9b890');
        ['PHARE', 'NAV', 'FLASH', 'POMPE', 'PITOT', 'RADIO', 'BATT'].forEach(function (t, i) { etiquette(zP, t, -0.5 + i * 0.044, -0.53, 0.0068); }); etiquette(zP, 'GAZ', 0.325, -0.36, 0.012); etiquette(zP, 'MÉLANGE', 0.395, -0.36, 0.009);
        zF.fond('#a39b8c', 0.85, 0); zF.forme(rect(-1, -0.45, 1, -1), { c: '#5a5650' }); zF.trait(rect(-0.5, -0.23, 0.6, -0.62), { c: '#3d3b37', l: 4, h: 90 }); zF.trait(rect(-0.45, -0.46, 0.2, -0.6), { c: '#24231f', l: 4, h: 90 });
      }
    };
  };

  /* ------------------------------------------------------------ Mistral : poste étroit, manche central */
  COCKPITS.mistral = function (B) {
    var sb = uvPast(B.P.sol), H = B.H, P = B.P, A = B.A, L = null, zP = A.zone(8, 8, 2032, 700, -0.56, 0.56, -0.08, -0.62), zF = A.zone(8, 716, 1000, 500, -0.9, 0.9, 0.1, -0.95), tole = A.pastille('tole', '#565b62', 0.55, 0.1), haut = function (x) { return -0.104 - 0.115 * Math.pow(abs(x) / 0.52, 2.4); };
    B.tl = 1024; B.th = 832; var i;
    ['tours', 'vitesse', 'horizon', 'alti', 'vario', 'gmetre', 'cap', 'virage'].forEach(function (n, j) { B.tuile(n, CADRANS[n], (j % 4) * 256, Math.floor(j / 4) * 256, 256, 256); });
    B.tuile('essence', CADRANS.essence, 0, 512, 256, 256); B.tuile('radio', RADIO, 256, 512, 512, 256); B.tuile('voyants', VOYANTS, 0, 768, 512, 64);
    B.pl = { z: -0.58, y: -0.2, t: 0.1 };
    B.planche(-0.5, 0.5, haut, -0.6, zP, 20);
    B.casquette(-0.52, 0.52, haut, function (x) { return -0.5 - 0.04 * Math.pow(abs(x) / 0.52, 2); }, function (x) { return haut(x) - 0.07; }, function (x) { return -0.92 + 0.12 * Math.pow(abs(x) / 0.52, 2); }, null);
    [['gmetre', -0.371, -0.279, 0.128], ['vitesse', -0.226, -0.239, 0.143], ['horizon', -0.075, -0.222, 0.143], ['alti', 0.075, -0.222, 0.143], ['tours', 0.226, -0.239, 0.143], ['vario', 0.371, -0.279, 0.128], ['cap', -0.075, -0.374, 0.118], ['virage', 0.075, -0.374, 0.118], ['essence', 0.215, -0.384, 0.11]].forEach(function (k) { B.rond(B[k[0]], k[1], k[2], k[3]); });
    B.ecran(B.radio, -0.23, -0.362, 0.13, 0.065); B.ecran(B.voyants, 0, -0.446, 0.24, 0.03, { bord: 0.005 });
    for (i = 0; i < 5; i++) B.bascule(-0.41 + i * 0.044, -0.45, i !== 2); for (i = 0; i < 4; i++) B.mollette(0.27 + i * 0.034, -0.46, 0.009, i === 1 ? P.rouge : P.noir);
    /* manche : deux rotations (tangage puis roulis) autour d'un pied au plancher */
    var S = B.S, b1 = S.ajoute('mancheT', 0, [0, -0.86, -0.3], [1, 0, 0]), b2 = S.ajoute('mancheR', 'mancheT', [0, -0.86, -0.3], [0, 0, 1]);
    H.os = b2; tube(H, [[0, -0.86, -0.3], [0, -0.6, -0.33], [0, -0.42, -0.385]], [0.016, 0.014, 0.013], [0.016, 0.014, 0.013], 9, P.metal);
    tube(H, [[0, -0.43, -0.382], [0, -0.38, -0.385], [0, -0.33, -0.39], [0, -0.29, -0.402], [0, -0.272, -0.412]], [0.017, 0.0185, 0.0175, 0.0205, 0.015], [0.021, 0.0235, 0.022, 0.026, 0.018], 12, P.noir, { bouts: true });
    boite(H, [0, -0.286, -0.38], [0.012, 0.01, 0.01], P.rouge); boite(H, [0.013, -0.3, -0.383], [0.008, 0.008, 0.008], P.gris); H.os = 0; B.manche = { t: b1, r: b2 };
    palonnier(B, 0, -0.8, -0.72);
    /* manette des gaz sur le flanc gauche */
    boite(H, [-0.43, -0.42, -0.3], [0.05, 0.07, 0.3], P.gris, { e: 0.9 }); B.os = { gaz: B.levier('gaz', -0.4, -0.43, -0.3, 0.12, 'boule', P.noir), pas: B.levier('pas', -0.425, -0.43, -0.3, 0.1, 'boule', P.bleu) };
    H.teinte = 0.85;
    [1, -1].forEach(function (s) {
      /* rail de verrière, flanc peint, tube de structure */
      B.montant([[s * 0.42, -0.245, -0.82], [s * 0.47, -0.2, -0.5], [s * 0.485, -0.185, -0.1], [s * 0.475, -0.18, 0.5], [s * 0.42, -0.18, 1.1]], 0.024, 0.02, P.noir, 8);
      grille(H, 6, 4, function (r, c, v) { var z = mel(-0.9, 1.1, r / 5); v[0] = s * [0.475, 0.455, 0.44, 0.38][c] * (z < -0.5 ? 1 + (z + 0.5) * 0.25 : 1); v[1] = [-0.2, -0.38, -0.62, -0.95][c]; v[2] = z; }, function (r, c, k, u, Q) { zF.uv(-Q[2], Q[1], u); }, { inverse: s > 0, teinte: function (r, c) { return [0.95, 0.75, 0.5, 0.3][c]; } });
      tube(H, [[s * 0.445, -0.24, -0.5], [s * 0.43, -0.72, 0.1], [s * 0.445, -0.24, 0.62]], 0.013, 0.013, 7, tole);
    });
    /* arceau de pare-brise, arceau dorsal */
    var arc1 = [], arc2 = [], n = B.eco ? 18 : 30; for (i = 0; i <= n; i++) { var a = PI * i / n; arc1.push([-cos(a) * 0.455, -0.205 + Math.pow(sin(a), 0.85) * 0.66, -0.5 + sin(a) * 0.14]); arc2.push([-cos(a) * 0.46, -0.18 + Math.pow(sin(a), 0.85) * 0.6, 0.62]); }
    tube(H, arc1, 0.0125, 0.02, 8, P.noir); tube(H, arc2, 0.018, 0.024, 8, tole);
    quad(H, [-0.5, -0.95, -0.95], [0.5, -0.95, -0.95], [0.5, -0.25, -0.9], [-0.5, -0.25, -0.9], sb, sb, sb, sb); quad(H, [-0.45, -0.95, 1.1], [0.45, -0.95, 1.1], [0.45, -0.95, -1], [-0.45, -0.95, -1], sb, sb, sb, sb);
    H.teinte = 0.7; boite(H, [0, -0.7, 0.05], [0.42, 0.12, 0.5], P.tissu); boite(H, [0, -0.25, 0.62], [0.42, 0.9, 0.08], P.tissu, { Y: norme([0, 1, 0.2]) }); H.teinte = 1;
    return {
      yeux: 1, gaz: function (os, X) { os[B.os.gaz].angle = mel(0.5, -0.5, X.gaz); os[B.os.pas].angle = -0.2; },
      peindre: function () {
        /* planche en carbone tressé */ B.peindreCasquette('#202125', '#c4313a');
        zP.fond('#2a2c30', 0.45, 0.1);
        zP.sur('c', function (c) { var i, j, d = 0.008; for (i = 0; i < 142; i++) for (j = 0; j < 70; j++) { c.fillStyle = (i + j) % 4 < 2 ? 'rgba(255,255,255,.055)' : 'rgba(0,0,0,.16)'; c.fillRect(-0.56 + i * d, -0.62 + j * d, d, d); } });
        [[-0.455, -0.215], [0.455, -0.215], [-0.3, -0.15], [0.3, -0.15], [-0.46, -0.42], [0.46, -0.42]].forEach(function (p) { vis(zP, p[0], p[1]); });
        etiquette(zP, 'FUMÉE', -0.322, -0.478, 0.0068); ['BATT', 'POMPE', '', 'RADIO', 'FLASH'].forEach(function (t, i) { if (t) etiquette(zP, t, -0.41 + i * 0.044, -0.478, 0.0068); }); etiquette(zP, 'GG-MIS', 0.37, -0.36, 0.026, '#ffc52e'); etiquette(zP, '+8 / −6 g', 0.37, -0.392, 0.013, '#ff8a5c');
        zF.fond('#9a1f2a', 0.45, 0); zF.forme(rect(-1, -0.42, 1, -1), { c: '#2a2c30', r: 0.8 }); zF.trait(ligne([[-1, -0.42], [1, -0.42]]), { c: '#ffc52e', l: 6 }); for (var x = -0.85; x < 0.9; x += 0.03) zF.forme(function (c) { c.arc(x, -0.24, 0.0035, 0, 7); }, { c: '#4a0d12', h: 165 });
      }
    };
  };

  /* ------------------------------------------------------------ postes à écrans : socle commun au Pélican et à la Comète */
  function posteEcrans(B, o) {
    var sb = uvPast(B.P.sol), H = B.H, P = B.P, A = B.A, m = o.milieu, w = o.demi, zP = A.zone(8, 8, 2032, 700, m - w - 0.02, m + w + 0.02, -0.06, -0.66), zF = A.zone(8, 716, 1000, 500, -0.9, 0.9, 0.4, -0.95), zC = A.zone(1016, 716, 500, 700, -0.16, 0.16, 0.42, -0.42), zO = A.zone(1524, 716, 500, 700, -0.32, 0.32, 0.5, -0.5), mur = A.pastille('mur', o.mur, 0.8), i;
    var haut = function (x) { return o.haut - 0.04 * Math.pow(abs(x - m) / w, 4); };
    B.tl = 1536; B.th = o.bandeau ? 576 : 512; B.tuile('pfd', ECRANS.pfd, 0, 0, 640, 512); B.tuile('nd', ECRANS.nd, 640, 0, 448, 512); B.tuile('moteurs', ECRANS.moteurs, 1088, 0, 448, 512); if (o.bandeau) B.tuile('bandeau', BANDEAU, 0, 512, 640, 64);
    B.pl = { z: -0.6, y: -0.22, t: 0.12 };
    B.planche(m - w, m + w, haut, -0.62, zP, 22);
    B.casquette(m - w - 0.02, m + w + 0.02, haut, function (x) { return -0.525 - 0.035 * Math.pow(abs(x - m) / w, 3); }, o.haut - 0.085, function (x) { return -1.05 + 0.22 * Math.pow(abs(x - m) / w, 2); }, null, { n: 26 });
    var y = o.haut - 0.143, h = 0.2;
    B.ecran(B.pfd, 0, y, h * 1.25, h, { touches: 6, uv: B.P.cadre }); B.ecran(B.nd, 0.247, y, h * 0.875, h, { touches: 4 }); B.ecran(B.moteurs, 0.458, y, h * 0.875, h, { touches: 4 });
    B.ecran(B.nd, 2 * m - 0.247 + 0.0, y, h * 0.875, h, { touches: 4 }); B.ecran(B.pfd, 2 * m, y, h * 1.25, h, { touches: 6 });
    /* pupitre central : manettes, volets, compensateurs */
    var cx = m, pz = function (z) { return -0.4 - 0.10 * (z + 0.5) / 0.6; };
    grille(H, 5, 5, function (r, c, s) { var z = mel(-0.56, 0.42, r / 4), k = c / 4 * 2 - 1; s[0] = cx + k * 0.16; s[1] = pz(z); s[2] = z; }, function (r, c, k, u, Q) { zC.uv(Q[0] - cx, -Q[2] - 0.07, u); }, { inverse: false });
    [1, -1].forEach(function (s) { grille(H, 5, 3, function (r, c, v) { var z = mel(-0.56, 0.42, r / 4); v[0] = cx + s * 0.16; v[1] = mel(pz(z), -0.95, c / 2); v[2] = z; }, function (r, c, k, u) { mur(null, u); }, { inverse: s < 0, teinte: function (r, c) { return [0.85, 0.6, 0.35][c]; } }); });
    B.os = { gaz: B.levier('gaz', cx - 0.028, pz(-0.3) - 0.02, -0.3, 0.135, [0.034, 0.026, 0.026], o.manette || P.blanc), gaz2: B.levier('gaz2', cx + 0.028, pz(-0.3) - 0.02, -0.3, 0.135, [0.034, 0.026, 0.026], o.manette || P.blanc), volets: B.levier('volets', cx + 0.105, pz(-0.2) - 0.02, -0.2, 0.09, [0.032, 0.014, 0.018], P.blanc), aero: B.levier('aero', cx - 0.105, pz(-0.2) - 0.02, -0.2, 0.09, [0.02, 0.018, 0.022], P.gris) };
    /* manette de train, à droite de l'écran moteurs */
    var tx = m + 0.0 + (o.tx || 0), pt = B.surPlanche(tx, y - 0.165, 0.0); B.os.train = B.S.ajoute('train', 0, pt, [1, 0, 0]); H.os = B.os.train; tube(H, [pt, [pt[0], pt[1], pt[2] + 0.055]], 0.004, 0.004, 6, P.metal); tour(H, [[-0.007, 0.001], [-0.007, 0.017], [0.007, 0.017], [0.007, 0.001]], [pt[0], pt[1], pt[2] + 0.06], [1, 0, 0], 12, P.blanc, { dur: [1, 2] }); H.os = 0;
    B.volant(0, -0.405, -0.415, { e: 1.08, gaine: P.noir }); B.volant(2 * m, -0.405, -0.415, { nom: '2', e: 1.08 });
    palonnier(B, 0, -0.82, -0.78); palonnier(B, 2 * m, -0.82, -0.78);
    for (i = 0; i < 8; i++) B.bascule(m - 0.19 + i * 0.054, y - 0.205, i % 3 !== 1);
    /* flancs, plafonnier, cloison, sièges */
    H.teinte = 0.9;
    [1, -1].forEach(function (s) {
      grille(H, 7, 5, function (r, c, v) { var z = mel(-0.95, 1.2, r / 6), e = z < -0.4 ? (z + 0.4) * 0.22 : 0; v[0] = m + s * (w + e + [0, 0.03, 0.03, 0.0, -0.08][c]); v[1] = [o.appui, o.appui - 0.1, -0.4, -0.7, -1.0][c]; v[2] = z; }, function (r, c, k, u, Q) { zF.uv(-Q[2], Q[1], u); }, { inverse: s > 0, teinte: function (r, c) { return [1, 0.85, 0.65, 0.45, 0.3][c]; } });
      boite(H, [m + s * (w - 0.06), -0.44, 0.02], [0.14, 0.05, 0.6], mur, { e: 0.95 });
    });
    grille(H, 5, 9, function (r, c, v) { var t = c / 8 * 2 - 1; v[0] = m + t * (w + 0.02); v[1] = 0.5 - 0.1 * t * t - (r === 0 ? 0.02 : 0); var a = abs(t); v[2] = r ? mel(-0.15, 1.3, (r - 1) / 3) : a < 0.8 ? -0.7 + 0.12 * a * a : mel(-0.62, -0.2, (a - 0.8) / 0.2); }, function (r, c, k, u) { mur(null, u); }, { inverse: true, teinte: function (r) { return 0.75; } });
    boite(H, [m, 0.445, -0.1], [0.56, 0.05, 0.72], P.gris); quad(H, [m - 0.27, 0.419, -0.44], [m + 0.27, 0.419, -0.44], [m + 0.27, 0.419, 0.24], [m - 0.27, 0.419, 0.24], uvz(zO, -0.32, -0.5), uvz(zO, 0.32, -0.5), uvz(zO, 0.32, 0.5), uvz(zO, -0.32, 0.5));
    quad(H, [m - w - 0.1, -1.0, -0.98], [m + w + 0.1, -1.0, -0.98], [m + w + 0.1, -0.3, -0.98], [m - w - 0.1, -0.3, -0.98], sb, sb, sb, sb); quad(H, [m - w, -1.0, 1.3], [m + w, -1.0, 1.3], [m + w, -1.0, -1], [m - w, -1.0, -1], sb, sb, sb, sb);
    H.teinte = 0.7; siege(H, P, 2 * m, -0.66, 0.06, 0.5, 0.66, o.siege || P.tissu); boite(H, [0, -0.66, 0.08], [0.5, 0.12, 0.5], o.siege || P.tissu); boite(H, [m, -0.25, 1.28], [2 * w, 1.5, 0.06], mur); H.teinte = 1;
    return {
      gaz: function (os, X) {
        var a = mel(0.42, -0.5, X.gaz) + X.inv * 0.35; os[B.os.gaz].angle = os[B.os.gaz2].angle = a; os[B.os.volets].angle = mel(-0.55, 0.55, X.volets); os[B.os.aero].angle = mel(-0.5, 0.5, X.eauMax ? X.trappe : X.aero); os[B.os.train].angle = X.trainCmd ? 0.35 : -0.35;
      },
      zones: { P: zP, F: zF, C: zC, O: zO },
      peindre: function () {
        zP.fond(o.planche, 0.78, 0); B.peindreCasquette('#24262a', o.fil || '#77808a'); zP.sur('c', function (c) { var r = hasard(5), i; for (i = 0; i < 2600; i++) { c.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.04)' : 'rgba(0,0,0,.08)'; c.fillRect(m - w + r() * 2 * w, -0.64 + r() * 0.58, 0.003, 0.003); } });
        [[-0.155, 0.345], [0.355, 0.57], [2 * m - 0.355, 2 * m + 0.155]].forEach(function (k) { zP.trait(rect(k[0], y + 0.12, k[1], y - 0.135), { c: 'rgba(8,10,12,.7)', l: 3, h: 84 }); });
        [m - w + 0.03, -0.165, 0.352, 0.565, 2 * m + 0.17, m + w - 0.03].forEach(function (x) { vis(zP, x, y + 0.1); vis(zP, x, y - 0.12); });
        ['PHARES', 'NAV', 'FLASH', 'DÉGIVR.', 'POMPES', 'ESSUIE-G.', 'AVIONIQ.', 'BATT.'].forEach(function (t, i) { etiquette(zP, t, m - 0.19 + i * 0.054, y - 0.231, 0.0068); }); etiquette(zP, 'TRAIN', tx, y - 0.132, 0.013); etiquette(zP, o.immat, -0.29, y - 0.04, 0.026, o.accent); etiquette(zP, o.nomP, -0.29, y - 0.08, 0.017, '#c6ccd2');
        zF.fond(o.mur, 0.85, 0); zF.forme(rect(-1, -0.5, 1, -1.2), { c: 'rgba(0,0,0,.35)' }); zF.trait(rect(-0.7, -0.2, 0.7, -0.48), { c: 'rgba(0,0,0,.45)', l: 4, h: 86 });
        zC.fond('#2c3036', 0.75, 0); [[-0.045, -0.011], [0.011, 0.045]].forEach(function (k) { zC.forme(rect(k[0], 0.36, k[1], 0.1), { c: '#08090a', h: 60 }); }); zC.forme(rect(0.098, 0.24, 0.112, 0.02), { c: '#08090a', h: 60 }); zC.forme(rect(-0.112, 0.24, -0.098, 0.02), { c: '#08090a', h: 60 });
        etiquette(zC, 'GAZ', 0, 0.385, 0.016); etiquette(zC, 'VOLETS', 0.115, 0.26, 0.012); etiquette(zC, o.levier, -0.11, 0.26, 0.012); ['0', '1', '2', '3', 'PLEINS'].forEach(function (t, i) { etiquette(zC, t, 0.138, 0.225 - i * 0.046, 0.01); });
        [0, 1].forEach(function (k) { zC.forme(rect(-0.14 + k * 0.145, -0.05, -0.005 + k * 0.145, -0.17), { c: '#14161a', h: 150 }); zC.forme(rect(-0.125 + k * 0.145, -0.06, -0.02 + k * 0.145, -0.085), { c: '#ffb04a', l: 1, r: 0.5 }); for (var i = 0; i < 12; i++) zC.forme(rect(-0.125 + k * 0.145 + (i % 4) * 0.027, -0.1 - Math.floor(i / 4) * 0.022, -0.105 + k * 0.145 + (i % 4) * 0.027, -0.114 - Math.floor(i / 4) * 0.022), { c: '#4a5058', h: 170 }); });
        zO.fond('#2a2e34', 0.8, 0); var r = hasard(21), i, j; for (j = 0; j < 9; j++) { zO.trait(rect(-0.3, 0.47 - j * 0.105, 0.3, 0.385 - j * 0.105), { c: '#101216', l: 3, h: 90 }); for (i = 0; i < 9; i++) { var x = -0.27 + i * 0.066, yy = 0.43 - j * 0.105, t = r(); if (t < 0.45) { zO.forme(rect(x - 0.016, yy - 0.014, x + 0.016, yy + 0.014), { c: '#0c0d10', h: 165 }); if (t < 0.12) zO.forme(rect(x - 0.012, yy - 0.004, x + 0.012, yy + 0.01), { c: t < 0.05 ? '#37d070' : '#ffb04a', l: 1, r: 0.5 }); } else if (t < 0.85) { zO.forme(function (c) { c.arc(x, yy, 0.012, 0, 7); }, { c: '#8b9096', r: 0.35, m: 0.9, h: 180 }); zO.trait(ligne([[x, yy], [x, yy + 0.02]]), { c: '#e6e7e6', l: 5 }); } } }
        if (o.peindre) o.peindre(zP, zF, y);
      }
    };
  }
  function uvz(z, a, b) { var u = [0, 0]; z.uv(a, b, u); return u; }

  COCKPITS.pelican = function (B) {
    var m = 0.5, w = 1.12, H = B.H, P = B.P, mt = B.A.pastille('montant', '#8d9a92', 0.7);
    var r = posteEcrans(B, { milieu: m, demi: w, haut: -0.122, appui: -0.195, mur: '#7b8a82', planche: '#4e585a', immat: 'GG-PEL', nomP: 'PÉLICAN', accent: '#ffc233', levier: 'LARGAGE', manette: P.jaune, siege: P.tissu, tx: 0.19 });
    H.teinte = 0.8;
    B.montant([[m, -0.25, -1.08], [m, 0.1, -0.9], [m, 0.44, -0.68]], 0.022, 0.03, mt, 8);
    [1, -1].forEach(function (s) {
      var X = function (d) { return m + s * d; };
      B.montant([[X(1.1), -0.2, -0.86], [X(1.06), 0.1, -0.74], [X(0.97), 0.43, -0.6]], [0.027, 0.023, 0.027], [0.032, 0.028, 0.032], mt, 8); B.montant([[X(1.14), -0.16, -0.16], [X(1.13), 0.15, -0.17], [X(1.04), 0.44, -0.18]], 0.03, 0.045, mt, 8); B.montant([[X(1.13), -0.16, 0.5], [X(1.12), 0.15, 0.5], [X(1.04), 0.44, 0.5]], 0.04, 0.3, mt, 8);
      B.montant([[X(1.1), -0.205, -0.95], [X(1.14), -0.195, -0.5], [X(1.14), -0.19, 0.6]], 0.03, 0.022, P.noir, 8); B.montant([[X(0), 0.45, -0.7], [X(0.55), 0.445, -0.68], [X(0.97), 0.43, -0.6], [X(1.04), 0.43, -0.2], [X(1.04), 0.43, 0.6]], 0.03, 0.026, mt, 8);
    });
    H.teinte = 1; return r;
  };
  function posteLigne(B, immat, nomP) {
    var m = 0.53, w = 1.16, H = B.H, P = B.P, mt = B.A.pastille('montant', '#98a4b0', 0.6);
    var r = posteEcrans(B, { milieu: m, demi: w, haut: -0.124, appui: -0.185, mur: '#8290a0', planche: '#586676', immat: immat, nomP: nomP, accent: '#f6c445', levier: 'AÉROFR.', bandeau: true, siege: B.A.pastille('siegeC', '#24344f', 0.9), tx: 0.2 });
    /* bandeau de commande sur la casquette */
    boite(H, [m, -0.13, -0.575], [0.46, 0.036, 0.12], P.noir, { e: 0.96 }); var z0 = B.pl.z, t0 = B.pl.t, y0 = B.pl.y; B.pl = { z: -0.514, y: -0.13, t: 0 }; B.ecran(B.bandeau, m, -0.13, 0.31, 0.031, { bord: 0.004 }); [-0.2, 0.2].forEach(function (x) { B.mollette(m + x, -0.13, 0.011, P.gris); }); B.pl = { z: z0, y: y0, t: t0 };
    H.teinte = 0.85;
    B.montant([[m, -0.25, -1.09], [m, 0.12, -0.92], [m, 0.46, -0.72]], 0.02, 0.03, mt, 8);
    [1, -1].forEach(function (s) {
      var X = function (d) { return m + s * d; };
      B.montant([[X(1.0), -0.2, -0.92], [X(0.97), 0.1, -0.78], [X(0.9), 0.45, -0.62]], [0.03, 0.026, 0.03], [0.036, 0.031, 0.036], mt, 8); B.montant([[X(1.17), -0.14, -0.3], [X(1.16), 0.15, -0.3], [X(1.05), 0.46, -0.3]], 0.034, 0.05, mt, 8); B.montant([[X(1.17), -0.14, 0.42], [X(1.16), 0.15, 0.42], [X(1.05), 0.46, 0.42]], 0.045, 0.34, mt, 8);
      B.montant([[X(1.03), -0.205, -0.98], [X(1.17), -0.19, -0.5], [X(1.17), -0.18, 0.6]], 0.034, 0.024, P.noir, 8); B.montant([[X(0), 0.47, -0.74], [X(0.5), 0.465, -0.71], [X(0.9), 0.45, -0.62], [X(1.05), 0.45, -0.3], [X(1.05), 0.45, 0.6]], 0.034, 0.03, mt, 8);
    });
    H.teinte = 1; return r;
  }
  COCKPITS.comete = function (B) { return posteLigne(B, 'GG-CMT', 'COMÈTE'); };
  /* poste de secours : le vrai poste du Zénith est celui de js/sim/cockpit.js (quatre manettes) */
  COCKPITS.zenith = function (B) { return posteLigne(B, 'GG-ZEN', 'ZÉNITH'); };

  /* ------------------------------------------------------------ mise en service */

  function matiereHabitacle(THREE, monde, tex, uni) {
    var m = new THREE.MeshStandardMaterial({ map: tex.c, normalMap: tex.n, roughnessMap: tex.m, metalnessMap: tex.m, roughness: 1, metalness: 1, vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.3 });
    m.normalScale.set(0.6, 0.6);
    return completer(m, monde, function (s) {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLampe;').replace('#include <begin_vertex>', '#include <begin_vertex>\n vLampe = position.yz + vec2(0.17, 0.54);');
      s.uniforms.uJour = uni.uJour; s.uniforms.uVeilleuse = uni.uVeilleuse;
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vLampe; uniform vec2 uJour; uniform float uVeilleuse;')
        .replace('#include <lights_pars_begin>', '#include <lights_pars_begin>\n#if NUM_HEMI_LIGHTS > 0\n /* clarté de cabine : ciel et sol mélangés, réchauffés par les rebonds */\n vec3 cabine() { vec3 a = 0.6 * hemisphereLights[0].skyColor + 0.7 * hemisphereLights[0].groundColor; return mix(a, dot(a, vec3(0.3, 0.55, 0.15)) * vec3(1.10, 1.0, 0.88), 0.75) * 3.0; }\n#endif')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n float lamp = texture2D(roughnessMap, vRoughnessMapUv).r; totalEmissiveRadiance += diffuseColor.rgb * (lamp * 0.9 + uVeilleuse * exp(-3.4 * length(vLampe)) * vec3(1.0, 0.62, 0.38));')
        .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n#if NUM_HEMI_LIGHTS > 0\n reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, cabine() * BRDF_Lambert(material.diffuseColor), 0.7);\n#endif\n reflectedLight.directDiffuse *= uJour.x; reflectedLight.directSpecular *= uJour.x; reflectedLight.indirectDiffuse *= uJour.y; reflectedLight.indirectSpecular *= uJour.y;');
    }, 'habitacle');
  }

  /*
   * L'habitacle dessiné par le code ne sert que si le poste réaliste (cockpit.js) manque ou tarde. Il n'est donc fabriqué que la première fois qu'on
   * s'assied, et tout ce qu'il occupe est rendu dès que son groupe quitte la scène (le jeu met alors le poste réaliste à sa place).
   */
  function creerHabitacle(id, o) {
    var oeil = FICHES[id].camera.pilote, grp = new o.THREE.Group(), vrai = null, unites = o.unites, jeter = [], h;
    grp.name = 'habitacle'; grp.position.set(oeil.x, oeil.y, oeil.z); o.groupe.add(grp);
    function rendre() { vrai = null; h.X = h.toile = null; while (grp.children.length) grp.remove(grp.children[0]); jeter.splice(0).forEach(function (j) { j.dispose(); }); }
    grp.addEventListener('removed', rendre); o.jeter.push({ dispose: rendre });
    return h = {
      groupe: grp, triangles: 0, X: null, toile: null,
      unites: function (n) { unites = n; if (vrai) vrai.unites(n); },
      maj: function (e, dt, nuit, tm, t) {
        if (!vrai) { if (!grp.parent) return; vrai = monterHabitacle(id, { THREE: o.THREE, monde: o.monde, qualite: o.qualite, groupe: o.groupe, grp: grp, jeter: jeter, unites: unites, soleil: o.soleil }); h.triangles = vrai.triangles; h.X = vrai.X; h.toile = vrai.toile; }
        vrai.maj(e, dt, nuit, tm, t);
      }
    };
  }

  function monterHabitacle(id, o) {
    var THREE = o.THREE, monde = o.monde, q = o.qualite, f = FICHES[id], grp = o.grp, B = new Poste(THREE, id, q), D = COCKPITS[id](B), v, i;
    B.S.finir(); D.peindre(); B.A.peindrePastilles(); B.A.grain(0.03);
    var nm = B.A.normales(1.6), tex = { c: new THREE.CanvasTexture(B.A.c), m: new THREE.CanvasTexture(B.A.m), n: new THREE.CanvasTexture(nm) }, uni = { uJour: { value: new THREE.Vector2(0.6, 0.6) }, uVeilleuse: { value: 0 } };
    tex.c.colorSpace = THREE.SRGBColorSpace; tex.c.anisotropy = 4;
    function rendreToiles() { ['c', 'h', 'm'].forEach(function (k) { B.A.rendre(k); }); nm.width = nm.height = 1; }
    B.A.rendre('h'); apresEnvoi(tex.c, function () { B.A.rendre('c'); }); apresEnvoi(tex.m, function () { B.A.rendre('m'); }); apresEnvoi(tex.n, function () { nm.width = nm.height = 1; });
    var g = geometrie(THREE, B.H, true), mat = matiereHabitacle(THREE, monde, tex, uni), hab = articuler(THREE, g, mat, B.S.sk);
    hab.receiveShadow = false; hab.castShadow = false; grp.add(hab);
    /* toile des instruments : gardée en mémoire centrale (lecture rapide), une seule texture, sans mipmaps */
    var ech = q === 'eco' ? 0.625 : 1, T = toile(Math.round(B.tl * ech), Math.round(B.th * ech), true), ctx = T.ctx, ti = new THREE.CanvasTexture(T);
    ti.colorSpace = THREE.SRGBColorSpace; ti.generateMipmaps = false; ti.minFilter = THREE.LinearFilter;
    var gi = geometrie(THREE, B.I, false), mi = new THREE.MeshBasicMaterial({ map: ti, toneMapped: false, fog: false }), ins = new THREE.Mesh(gi, mi); ins.frustumCulled = false; grp.add(ins); gi.deleteAttribute('color');
    [g, mat, tex.c, tex.m, tex.n, gi, mi, ti].forEach(function (j) { o.jeter.push(j); }); o.jeter.push({ dispose: function () { B.S.sk.dispose(); rendreToiles(); T.width = T.height = 1; B.tuiles.forEach(function (t) { if (t.fond) t.fond.width = t.fond.height = 1; t.fond = null; }); } });

    /* valeurs affichées, dans les unités choisies */
    var X = { vit: {}, gMax: 1, gMin: 1, taux: 0, capAvant: null }, fiche = GG.sim.vol && GG.sim.vol.AVIONS && GG.sim.vol.AVIONS[id] || { vitesses: f.vitesses || {} }, ve = fiche.vitesses, metrique = null, cumul = 1, reste = 0, premier = true;
    function unites(met) {
      if (metrique === met) return; metrique = met; var kv = met ? 3.6 : 1.943844, ex = X.vit;
      ex.vs0 = nb(ve.vs0, 25) * kv; ex.vs1 = nb(ve.vs1, 28) * kv; ex.vfe = nb(ve.vfe, 45) * kv; ex.vne = nb(ve.vne, 80) * kv; ex.vno = ex.vne * 0.8; ex.vr = nb(ve.vr, 30) * kv; ex.vref = nb(ve.vref, 33) * kv;
      ex.pas = ex.vne * 1.1 > 330 ? 100 : ex.vne * 1.1 > 210 ? 50 : 20; ex.max = Math.ceil(ex.vne * 1.08 / ex.pas) * ex.pas; X.metrique = met; X.uv = met ? 'km/h' : 'kt'; X.ua = met ? 'm' : 'ft'; X.uz = met ? 'm/s' : '× 100'; X.ud = met ? 'km' : 'NM'; X.pxV = met ? 1.7 : 3.1;
      X.vzMax = met ? (id === 'mistral' ? 30 : id === 'cigale' ? 10 : 20) : (id === 'mistral' ? 60 : id === 'cigale' ? 20 : 40); X.vzPas = met ? (X.vzMax > 25 ? 10 : X.vzMax > 15 ? 5 : 2) : (X.vzMax > 50 ? 20 : X.vzMax > 30 ? 10 : 5);
      B.tuiles.forEach(function (t) { t.fond = null; t.cle = null; t.sale = false; });
    }
    function releve(e, dt, tm) {
      var kv = metrique ? 3.6 : 1.943844, ka = metrique ? 1 : 3.28084, il = e.ils, c0;
      X.vi = nb(e.vi, 0) * kv; X.vsol = nb(e.vsol, nb(e.vv, nb(e.vi, 0))) * kv; X.alt = nb(e.altitude, nb(e.y, 0)) * ka; X.haut = max(0, nb(e.hauteur, 9999)) * ka; X.vz = nb(e.vz, 0) * (metrique ? 1 : 1.9685);
      if (!metrique && id !== 'cigale' && id !== 'mistral') { X.vz *= 1; }
      c0 = nb(e.cap, 0); X.cap = e.nord ? (c0 + e.nord + 360) % 360 : c0; X.tang = nb(e.tangage, 0); X.roul = nb(e.roulis, 0); X.bille = nb(e.bille, borne(nb(e.beta, 0) / 9, -1, 1)); X.g = nb(e.g, 1); X.sol = !!e.auSol;
      if (dt > 0) { if (X.capAvant === null) X.capAvant = c0; var d = c0 - X.capAvant; if (d > 180) d -= 360; if (d < -180) d += 360; X.taux += (borne(d / dt, -30, 30) - X.taux) * min(1, dt * 4); X.capAvant = c0; X.gMax = max(X.g, X.gMax); X.gMin = min(X.g, X.gMin); }
      X.volets = nb(e.volets, 0); X.voletsMax = nb(fiche.degresVolets, 40); X.train = nb(e.train, 1); X.trainCmd = e.commandes ? e.commandes.train !== false : X.train > 0.5; X.gaz = borne(nb(e.gaz, nb(e.regime, 0)), 0, 1); X.jet = id === 'comete' || id === 'zenith';
      X.n1 = nb(e.regime, 0); X.tours = nb(e.tours, X.n1 * 2700); var cm = fiche.carburant && fiche.carburant.max || 150; X.carb = nb(e.carburant, cm * 0.5); X.essence = borne(X.carb / cm, 0, 1); X.chaleur = X.tours > 200 ? 0.62 : 0.1; X.moteurOk = X.tours > 200 || X.jet;
      X.eauMax = fiche.eauMax || 0; X.eau = nb(e.eau, 0); X.aero = tm.aero; X.inv = tm.inv; X.trappe = tm.trappe; X.decro = !!e.avertisseur || nb(e.decrochage, 0) > 0.3;
      X.vdec = (e.vs ? nb(e.vs, 0) * kv : mel(X.vit.vs1, X.vit.vs0, X.volets));
      X.ils = !!(il && il.actif); if (X.ils) { X.ilsLoc = borne(nb(il.loc, 0), -1.1, 1.1); X.ilsPente = borne(nb(il.pente, 0), -1.1, 1.1); X.ilsDist = nb(il.distance, 0) / (metrique ? 1000 : 1852); X.cleIls = '/' + Math.round(X.ilsLoc * 30) + '/' + Math.round(X.ilsPente * 30) + '/' + Math.round(X.ilsDist * 10); } else X.cleIls = '';
    }
    function peindreTuile(t) {
      var rond = t.l === 256 && t.h === 256;
      if (!t.fond) { t.fond = toile(Math.ceil(t.l * ech), Math.ceil(t.h * ech), true); t.fond.ctx.setTransform(ech, 0, 0, ech, rond ? 128 * ech : 0, rond ? 128 * ech : 0); t.d.fond(t.fond.ctx, X); if (rond) reflet(t.fond.ctx); }
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.save(); ctx.beginPath(); ctx.rect(Math.round(t.x * ech), Math.round(t.y * ech), Math.round(t.l * ech), Math.round(t.h * ech)); ctx.clip(); ctx.drawImage(t.fond, Math.round(t.x * ech), Math.round(t.y * ech));
      ctx.setTransform(ech, 0, 0, ech, (t.x + (rond ? 128 : 0)) * ech, (t.y + (rond ? 128 : 0)) * ech); t.d.dessin(ctx, X); if (rond && t.nom !== 'horizon') reflet(ctx); ctx.restore();
    }
    var L1 = new THREE.Vector3(), Q1 = new THREE.Quaternion(), rate = q === 'eco' ? 1 / 14 : 1 / 19, bulle = id === 'mistral';
    unites(o.unites !== 'aviation');
    v = {
      triangles: B.H.nbTri() + B.I.nbTri(), groupe: grp, toile: T, X: X, unites: function (n) { unites(n !== 'aviation'); premier = true; },
      maj: function (e, dt, nuit, tm) {
        var os = B.S.os, gv = e.gouvernes || {}, ail = borne(nb(gv.aileron, 0), -1, 1), pro = borne(nb(gv.profondeur, 0), -1, 1), dir = borne(nb(gv.direction, 0), -1, 1), j, a, n;
        releve(e, dt, tm);
        for (j = 0; j < B.anim.length; j++) { a = B.anim[j]; if (a.vol !== undefined) { os[a.col].tz = pro * 0.055 + 0.0; os[a.vol].angle = -ail * 48 * RAD; } else os[a.pedale].tz = -a.s * dir * 0.05; }
        if (B.manche) { os[B.manche.t].angle = pro * 0.2; os[B.manche.r].angle = -ail * 0.24; }
        D.gaz(os, X); B.S.poser();
        /* lumière : le soleil n'entre que par les vitres */
        var s = monde && monde.soleil || o.soleil, ent = 0.6;
        if (s) { L1.set(nb(s.x, 0), nb(s.y, 1), nb(s.z, 0)).normalize(); Q1.copy(o.groupe.quaternion); if (o.groupe.parent) o.groupe.getWorldQuaternion(Q1); L1.applyQuaternion(Q1.invert()); ent = bulle ? 1.0 * lisse(-0.2, 0.15, L1.y) : (0.95 - 0.85 * lisse(0.35, 0.85, L1.y)) * lisse(-0.35, 0.0, L1.y) * (1 - 0.35 * lisse(0.2, 0.9, L1.z)); }
        uni.uJour.value.set(ent, bulle ? 1.0 : 0.85); uni.uVeilleuse.value = 0.26 * lisse(0.3, 0.9, nuit);
        var lum = B.pfd ? mel(1, 0.72, nuit) : mel(0.92, 0.72, nuit); mi.color.setRGB(lum, lum * mel(1, B.pfd ? 0.97 : 0.80, nuit), lum * mel(1, B.pfd ? 0.92 : 0.58, nuit));
        /*
         * Instruments : une tournée toutes les 50 ms environ. On note ceux dont l'aiguille a bougé, on les redessine à raison d'un écran (ou
         * deux cadrans) par image, et la texture n'est envoyée qu'une fois, en fin de tournée : pas de pointe de calcul.
         */
        cumul += dt;
        if (premier) { for (j = 0; j < B.tuiles.length; j++) { B.tuiles[j].cle = B.tuiles[j].d.cle(X); peindreTuile(B.tuiles[j]); } premier = false; reste = 0; ti.needsUpdate = true; return; }
        if (!reste) { if (cumul < rate) return; cumul = 0; for (j = 0; j < B.tuiles.length; j++) { a = B.tuiles[j]; n = a.d.cle(X); if (n !== a.cle) { a.cle = n; a.sale = true; reste++; } } if (!reste) return; }
        for (n = B.pfd ? 1 : 2, j = 0; j < B.tuiles.length && n > 0; j++) { a = B.tuiles[j]; if (!a.sale) continue; a.sale = false; peindreTuile(a); n--; reste--; }
        if (!reste) ti.needsUpdate = true;
      }
    };
    return v;
  }

  /* ============================================================ matières et effets */

  /* branche un complément de programme sur une matière standard sans perdre celui que le monde a pu poser */
  function completer(m, monde, fait, cle) {
    if (monde && typeof monde.habiller === 'function') { try { monde.habiller(m); } catch (e) { /* le décor fera sans */ } }
    var avant = m.onBeforeCompile, k0 = m.customProgramCacheKey;
    var ck = k0 ? k0.call(m) : '';
    m.onBeforeCompile = function (s, r) { if (avant) avant.call(m, s, r); fait(s); };
    m.customProgramCacheKey = function () { return ck + '|ga-' + cle; };
    return m;
  }

  /*
   * Flexion de la voilure : uPlie = (flèche en bout d'aile en mètres, abscisse de l'emplanture, longueur qui plie, z de l'empennage).
   * La même loi sert au corps, à son ombre, aux feux et aux soufflantes : tout ce qui tient à l'aile la suit.
   */
  var PLIE = 'uniform vec4 uPlie;\nvec2 plie(vec3 p) { float a = p.z < uPlie.w ? max(abs(p.x) - uPlie.y, 0.0) / uPlie.z : 0.0; return vec2(uPlie.x * a * a, uPlie.x * 2.0 * a / uPlie.z * sign(p.x)); }\n';

  /*
   * Bord de l'ombre portée sur la tôle : les 5 × 5 points voisins de la carte, dosés selon la distance. Les 17 lectures de three ne sont pas dosées : le bord avançait point par point, en dents de scie, le long
   * de l'ombre du fuselage sur l'aile.
   */
  var TENTE = '#if defined( SHADOWMAP_TYPE_PCF )\n vec2 tp = shadowCoord.xy * shadowMapSize - 0.5, tb = floor( tp ), tf = tp - tb; float so = 0.0;\n' +
    ' for ( int j = - 2; j <= 2; j ++ ) { float wj = j == - 2 ? 1.0 - tf.y : j == 2 ? tf.y : 1.0, li = 0.0;\n' +
    '  for ( int i = - 2; i <= 2; i ++ ) li += ( i == - 2 ? 1.0 - tf.x : i == 2 ? tf.x : 1.0 ) * texture2DCompare( shadowMap, ( tb + vec2( float( i ), float( j ) ) + 0.5 ) / shadowMapSize, shadowCoord.z );\n' +
    '  so += wj * li; }\n shadow = so / 16.0;\n#elif defined( SHADOWMAP_TYPE_PCF_SOFT )';

  function matiereCorps(THREE, monde, q, tex, uni) {
    var o = { map: tex.c, normalMap: tex.n, roughnessMap: tex.m, metalnessMap: tex.m, roughness: 1, metalness: 1, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, envMapIntensity: 1.15 };
    var m = q === 'haute' ? new THREE.MeshPhysicalMaterial(o) : new THREE.MeshStandardMaterial(o);
    if (q === 'haute') { m.clearcoat = 0.6; m.clearcoatRoughness = 0.08; }
    m.normalScale.set(0.7, 0.7);
    return completer(m, monde, function (s) {
      var C = THREE.ShaderChunk, k;
      for (k in uni.corps) s.uniforms[k] = uni.corps[k];
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_maps>', C.normal_fragment_maps.replace('vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;', 'vec3 mapN = vec3( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0, 0.0 ); mapN.z = sqrt( max( 1.0 - dot( mapN.xy, mapN.xy ), 0.0 ) );'));
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PLIE + 'varying vec3 vCorps; varying vec3 vNob;')
        .replace('#include <skinnormal_vertex>', '#include <skinnormal_vertex>\n { vec2 pn = plie(position); objectNormal = normalize(vec3(objectNormal.x - pn.y * objectNormal.y, objectNormal.y + pn.y * objectNormal.x, objectNormal.z)); } vNob = objectNormal;')
        .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n transformed.y += plie(transformed).x; vCorps = transformed;')
        /* décalage le long de la normale : ce qu'il faut au grain de la carte d'ombres pour un gros avion */
        .replace('#include <shadowmap_vertex>', C.shadowmap_vertex.replace(/directionalLightShadows\[ i \]\.shadowNormalBias/g, 'uBiais'))
        .replace('varying vec3 vCorps;', 'uniform float uBiais; varying vec3 vCorps;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uHublots, uGivre, uEclaire; uniform vec2 uVeille; uniform vec4 uDerive; uniform vec4 uFoyer[4]; varying vec3 vCorps; varying vec3 vNob;\nfloat grainG(vec3 p) { return fract(sin(dot(floor(p), vec3(12.7, 78.2, 37.7))) * 43758.5); }')
        .replace('#include <color_fragment>', '#include <color_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.035, 0.037, 0.04);\n' +
          /* givre : il prend sur tout ce qui fend l'air (bords d'attaque, nez, lèvres), en croûte irrégulière */
          ' float givre = 0.0; if (uGivre > 0.0) { float gr = 0.5 * grainG(vCorps * 9.0) + 0.5 * grainG(vCorps * 23.0); givre = clamp(smoothstep(1.05 - 0.75 * uGivre, 1.25 - 0.55 * uGivre, -vNob.z + 0.25 * abs(vNob.y) + 0.35 * gr) * 1.2, 0.0, 0.94); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.80, 0.86, 0.92) * (0.85 + 0.25 * gr), givre); }')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor, 0.55, givre);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor *= 1.0 - givre;')
        .replace('#include <lights_physical_fragment>', C.lights_physical_fragment.replace('mix( vec3( 0.04 ), diffuseColor.rgb, metalnessFactor )', 'mix( vec3( 0.062 ), diffuseColor.rgb, metalnessFactor )') + '\n#ifdef USE_CLEARCOAT\n material.clearcoat *= 1.0 - smoothstep(0.5, 0.8, roughnessFactor);\n#endif')
        .replace('#include <shadowmap_pars_fragment>', C.shadowmap_pars_fragment.replace(/#if defined\( SHADOWMAP_TYPE_PCF \)[\s\S]*?#elif defined\( SHADOWMAP_TYPE_PCF_SOFT \)/, TENTE))
        /* ombre portée effacée quand la lumière rase la tôle : c'est là que la carte d'ombres faisait des dents */
        .replace('#include <lights_fragment_begin>', C.lights_fragment_begin)
        .replace(/directLight\.color \*= \( directLight\.visible && receiveShadow \) \? (getShadow\( directionalShadowMap\[ i \][^;]*?) : 1\.0;/g, '{ float rase = smoothstep(0.03, 0.34, dot(normalize(vNormal), directLight.direction)); if (rase > 0.0 && directLight.visible && receiveShadow) directLight.color *= mix(1.0, $1, rase); }')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += uHublots * texture2D(roughnessMap, vRoughnessMapUv).r * vec3(1.0, 0.78, 0.48);\n' +
          /* de nuit, la tôle n'est jamais noire : ciel étoilé et lune par-dessus ; près du sol, balisage et projecteurs renvoyés par le bitume, plus forts aux flancs bas */
          ' if (uVeille.x > 0.0) { float hv = vNob.y * 0.5 + 0.5; totalEmissiveRadiance += diffuseColor.rgb * (vec3(0.036, 0.047, 0.070) * uVeille.x * (0.35 + 0.65 * hv * hv) + vec3(0.074, 0.061, 0.043) * uVeille.y * (0.30 + 0.70 * (1.0 - hv)) * (0.55 + 0.45 * abs(vNob.x))); }\n' +
          /* projecteurs de dérive : ils partent du plan fixe et lèchent la livrée */
          ' if (uEclaire > 0.0) { float hy = (vCorps.y - uDerive.x) / (uDerive.y - uDerive.x), hz = (vCorps.z - uDerive.z) / (uDerive.w - uDerive.z); if (abs(vCorps.x) < 0.7 && hy > -0.1) totalEmissiveRadiance += diffuseColor.rgb * vec3(1.0, 0.93, 0.80) * uEclaire * smoothstep(-0.1, 0.10, hy) * exp(-1.5 * max(hy, 0.0)) * smoothstep(-0.35, 0.25, hz) * abs(vNob.x); }\n' +
          /* lueur d'un moteur en feu sur la tôle */
          ' for (int i = 0; i < 4; i ++) if (uFoyer[i].w > 0.0) { vec3 df = uFoyer[i].xyz - vCorps; float d2 = dot(df, df); totalEmissiveRadiance += (diffuseColor.rgb * 0.9 + 0.03) * vec3(1.0, 0.36, 0.08) * uFoyer[i].w * (0.25 + 0.75 * max(dot(vNob, df / sqrt(d2 + 0.01)), 0.0)) * 9.0 / (4.0 + d2); }');
    }, 'corps2');
  }
  /* ombre portée : la même flexion, sinon l'aile se ferait de l'ombre à elle-même */
  function matiereOmbre(THREE, uni) {
    var m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
    m.onBeforeCompile = function (s) { s.uniforms.uPlie = uni.corps.uPlie; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n' + PLIE).replace('#include <skinning_vertex>', '#include <skinning_vertex>\n transformed.y += plie(transformed).x;'); };
    m.customProgramCacheKey = function () { return 'ga-ombre'; }; return m;
  }
  /* verre teinté : la transparence diminue là où il y a un reflet (sans passe de réfraction, trop chère sur un téléphone) */
  function matiereVerre(THREE, monde, teinte, op) {
    var m = new THREE.MeshStandardMaterial({ color: teinte || 0x20303a, roughness: 0.04, metalness: 0, transparent: true, opacity: op || 0.32, depthWrite: false, side: THREE.FrontSide, envMapIntensity: 1.3 });
    m.premultipliedAlpha = true;
    return completer(m, monde, function (s) {
      s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>',
        'float nvv = saturate(dot(normalize(vNormal), normalize(vViewPosition))); float fr = pow(1.0 - nvv, 4.0);\n' +
        'diffuseColor.a = min(0.96, diffuseColor.a + 0.5 * fr);\n outgoingLight = totalDiffuse * diffuseColor.a + totalSpecular * 1.6;\n gl_FragColor = vec4(outgoingLight, diffuseColor.a);')
        .replace('#include <premultiplied_alpha_fragment>', '');
    }, 'verre');
  }

  /* disques d'hélice : flou de rotation calculé (pas de texture), un seul maillage pour toutes les hélices */
  function disques(THREE, helices, uni, coul) {
    var p = [], l = [], d = [], mo = [], idx = [];
    helices.forEach(function (h) {
      var i = p.length / 3;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) { p.push(h.x + c[0] * h.R * 1.03, h.y + c[1] * h.R * 1.03, h.z); l.push(c[0] * 1.03, c[1] * 1.03); d.push(h.r0 / h.R, h.n, h.sens, h.corde || 0.18); mo.push(h.m || 0); });
      idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('loc', new THREE.Float32BufferAttribute(l, 2)); g.setAttribute('det', new THREE.Float32BufferAttribute(d, 4)); g.setAttribute('mot', new THREE.Float32BufferAttribute(mo, 1)); g.setIndex(idx);
    /* poste : vu du siège, le disque n'a ni bord franc ni éclat en bout de pale (il ferait une bulle posée sur le paysage) */
    function matiere(poste) { return new THREE.ShaderMaterial({
      uniforms: { uPoste: { value: poste }, uPlie: uni.corps.uPlie, uAngle: uni.uAngle, uFlou: uni.uFlou, uLum: uni.uLum, uCoul: { value: new THREE.Color(coul || '#2a2d31') }, uBout: { value: new THREE.Color('#e9e4d8') } },
      vertexShader: PLIE + 'uniform float uAngle[4]; uniform float uFlou[4]; attribute vec2 loc; attribute vec4 det; attribute float mot; varying vec2 vL; varying vec4 vD; varying vec2 vM; void main(){ vL = loc; vD = det; int k = int(mot + 0.5); vM = vec2(uAngle[k], uFlou[k]); vec3 q = position; q.y += plie(q).x; gl_Position = vM.y > 0.1 ? projectionMatrix * modelViewMatrix * vec4(q, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }',
      fragmentShader: [
        'uniform float uLum, uPoste; uniform vec3 uCoul, uBout; varying vec2 vL; varying vec4 vD; varying vec2 vM;',
        'void main(){ float uAngle = vM.x, uFlou = vM.y; float r = length(vL); if (r > 1.0 || r < vD.x) discard;',
        ' float sec = 6.2831853 / vD.y, a = atan(vL.y, vL.x) - uAngle * vD.z - 1.5707963;',
        ' float w = 0.5 * vD.w / max(r, 0.2) * mix(0.7, 1.0, smoothstep(vD.x, 0.45, r)) * sqrt(clamp(1.0 - pow(max(0.0, r - 0.72) / 0.29, 2.0), 0.0, 1.0));',
        ' float B = clamp(uFlou, 0.02, sec), d = abs(mod(a + sec * 0.5, sec) - sec * 0.5);',
        ' float c = clamp(min(d + B * 0.5, w) - max(d - B * 0.5, -w), 0.0, 2.0 * w) / B;',
        ' c = mix(c, 2.0 * w / sec, smoothstep(0.8, 1.0, B / sec) * 0.85);',
        ' float bord = 1.0 - smoothstep(mix(0.985, 0.80, uPoste), 1.0, r), bt = (1.0 - uPoste) * smoothstep(0.925, 0.945, r) * (1.0 - smoothstep(0.985, 0.995, r));',
        ' float refl = pow(abs(cos(atan(vL.y, vL.x) - 0.9)), 14.0) * 0.10 * smoothstep(0.15, 0.5, r);',
        ' vec3 k = mix(uCoul, uBout, bt * 0.55) + refl * 2.0; float al = clamp(c * 0.8 + refl * 0.35 + bt * 0.012, 0.0, 1.0) * bord;',
        ' gl_FragColor = vec4(k * uLum, al);',
        ' #include <tonemapping_fragment>\n #include <colorspace_fragment>\n}'].join('\n'),
      transparent: true, depthWrite: false, side: THREE.DoubleSide
    }); }
    var o = new THREE.Mesh(g, matiere(0)); o.poste = matiere(1); o.renderOrder = 5; o.frustumCulled = false; return o;
  }

  /* feux : petits halos tournés vers l'œil ; une intensité par feu */
  var FEUX = { rouge: [[1, 0.06, 0.04], 0.55], vert: [[0.05, 1, 0.35], 0.55], blanc: [[1, 0.95, 0.85], 0.45], balise: [[1, 0.05, 0.03], 1.0], eclat: [[1, 1, 1], 0.5], phare: [[1, 0.96, 0.86], 1.0], incendie: [[1, 0.30, 0.06], 5.0] };
  function halos(THREE, feux, ech, uni) {
    var p = [], c = [], k = [], pr = [], idx = [], val = new Float32Array(16);
    feux.forEach(function (f, n) {
      var i = p.length / 3, d = FEUX[f.t];
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (q) { p.push(f.x, f.y, f.z); c.push(q[0], q[1]); k.push(d[0][0], d[0][1], d[0][2]); pr.push(n, f.t === 'incendie' ? d[1] : d[1] * (ech || 1), f.t === 'phare' ? 1 : 0, f.t === 'eclat' || f.t === 'balise' ? 0.012 : 0.006); });
      idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
    });
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('coin', new THREE.Float32BufferAttribute(c, 2)); g.setAttribute('teinte', new THREE.Float32BufferAttribute(k, 3)); g.setAttribute('par', new THREE.Float32BufferAttribute(pr, 4)); g.setIndex(idx);
    var m = new THREE.ShaderMaterial({
      uniforms: { uI: { value: val }, uPlie: uni.corps.uPlie },
      vertexShader: [PLIE, 'uniform float uI[16]; attribute vec2 coin; attribute vec3 teinte; attribute vec4 par; varying vec2 vC; varying vec3 vT; varying float vI;',
        'void main(){ vC = coin; vT = teinte; vI = uI[int(par.x + 0.5)]; vec3 pp = position; pp.y += plie(pp).x; vec4 mv = modelViewMatrix * vec4(pp, 1.0); float d = max(-mv.z, 0.1);',
        ' vec3 av = normalize((modelViewMatrix * vec4(0.0, -0.1, -1.0, 0.0)).xyz); float face = dot(av, normalize(-mv.xyz));',
        ' if (par.z > 0.5) vI *= 0.04 + 1.4 * pow(clamp(face, 0.0, 1.0), 6.0);',
        ' float t = max(par.y * (0.35 + 0.65 * min(vI, 1.5)), d * par.w * (0.4 + 0.6 * min(vI, 1.5))); mv.xyz *= 1.0 - min(0.35, 0.02 * d) / d; mv.xy += coin * t;',
        ' gl_Position = vI < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv; }'].join('\n'),
      fragmentShader: ['varying vec2 vC; varying vec3 vT; varying float vI;',
        'void main(){ float r = length(vC); if (r > 1.0) discard; float n = exp(-r * r * 90.0), h = pow(1.0 - r, 3.0) * 0.28;',
        ' gl_FragColor = vec4((mix(vT, vec3(1.0), n * 0.75) * n * 1.6 + vT * h) * vI, 1.0);\n #include <colorspace_fragment>\n}'].join('\n'),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    });
    var o = new THREE.Mesh(g, m); o.renderOrder = 8; o.frustumCulled = false; o.valeurs = val; return o;
  }

  /* faisceau de phare : cône additif très discret */
  function faisceau(THREE, ph, long, uni) {
    var p = [], q = [], idx = [], n = 36, i, pen = (ph.pente || -4) * RAD, R = long * 0.13;
    var X = [1, 0, 0], T = [0, sin(pen), -cos(pen)], Y = croix(X, T);
    for (i = 0; i <= n; i++) {
      var a = i / n * 2 * PI, cx = cos(a), sy = sin(a);
      p.push(ph.x + cx * 0.06, ph.y + sy * 0.06, ph.z); q.push(0, i / n);
      p.push(ph.x + T[0] * long + cx * R, ph.y + T[1] * long + Y[1] * sy * R, ph.z + T[2] * long + Y[2] * sy * R); q.push(1, i / n);
      if (i < n) idx.push(2 * i, 2 * i + 1, 2 * i + 2, 2 * i + 1, 2 * i + 3, 2 * i + 2);
    }
    var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q, 2)); g.setIndex(idx); g.computeVertexNormals();
    var m = new THREE.ShaderMaterial({
      uniforms: { uF: uni.uFaisceau },
      vertexShader: 'varying float vT; varying vec3 vN, vV; void main(){ vT = uv.x; vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -mv.xyz; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'uniform float uF; varying float vT; varying vec3 vN, vV; void main(){ float n = abs(dot(normalize(vN), normalize(vV))), a = pow(1.0 - vT, 1.7) * n * n * smoothstep(0.1, 1.2, length(vV)) * uF; gl_FragColor = vec4(vec3(1.0, 0.95, 0.84) * a, 1.0); }',
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide
    });
    var o = new THREE.Mesh(g, m); o.renderOrder = 7; o.frustumCulled = false; o.visible = false; return o;
  }

  /*
   * Ombre de contact : la carte d'ombres du monde est trop grossière pour asseoir les pneus sur le sol. Une tache douce par roue et
   * une sous le ventre, posées à la hauteur du sol, qui s'effacent dès que l'avion monte.
   */
  function contact(THREE, roues, ventre) {          /* roues : { x, z, rayon, demi (demi-voie du jumelage) } */
    var p = [], q = [], f = [], idx = [], t = roues.map(function (w) { var r = w.rayon || 0.25; return [w.x, w.z, w.demi ? w.demi * 1.25 : r * 1.5, r * (w.demi ? 1.5 : 2.1), 0.85, 0]; }); t.push([0, (ventre[1] + ventre[2]) / 2, ventre[0], (ventre[2] - ventre[1]) / 2, 0.5, 1]);
    t.forEach(function (k) { var i = p.length / 3; [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function (c) { p.push(k[0] + c[0] * k[2], 0, k[1] + c[1] * k[3]); q.push(c[0], c[1]); f.push(k[4], k[5]); }); idx.push(i, i + 2, i + 1, i, i + 3, i + 2); });
    var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('loc', new THREE.Float32BufferAttribute(q, 2)); g.setAttribute('force', new THREE.Float32BufferAttribute(f, 2)); g.setIndex(idx);
    var m = new THREE.ShaderMaterial({ uniforms: { uK: { value: new THREE.Vector2(1, 1) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: 'attribute vec2 loc, force; uniform vec2 uK; varying vec2 vL; varying float vF; void main(){ vL = loc; vec4 mv = modelViewMatrix * vec4(position, 1.0); vF = force.x * mix(uK.x, uK.y, force.y) * (1.0 - smoothstep(300.0, 900.0, -mv.z)); gl_Position = projectionMatrix * mv; vec4 d = projectionMatrix * vec4(mv.xyz * 0.988, 1.0); gl_Position.z = d.z / d.w * gl_Position.w; }',
      fragmentShader: 'varying vec2 vL; varying float vF; void main(){ float r = 1.0 - min(1.0, dot(vL, vL)); gl_FragColor = vec4(0.0, 0.0, 0.0, r * r * vF); }' });
    var o = new THREE.Mesh(g, m); o.renderOrder = 1; o.frustumCulled = false; o.visible = false; return o;
  }

  /* fumée de voltige : bouffées posées dans le monde, en anneau, un seul appel de dessin */
  function Fumee(THREE, n, coul) {
    this.n = n; this.i = 0; this.reste = 0; this.vie = 9; this.t = 0; this.actif = false; this.plein = false;
    var g = new THREE.InstancedBufferGeometry(), q = [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0];
    g.setAttribute('position', new THREE.Float32BufferAttribute(q, 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(n * 4); this.b = new Float32Array(n);
    for (var i = 0; i < n; i++) this.a[i * 4 + 3] = -1e3;
    this.at = new THREE.InstancedBufferAttribute(this.a, 4); this.at.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('ici', this.at); g.instanceCount = n;
    this.uni = { uT: { value: 0 }, uVie: { value: this.vie }, uCoul: { value: new THREE.Color(coul || '#f4f6fa') }, uLum: { value: 1 } };
    var m = new THREE.ShaderMaterial({
      uniforms: this.uni,
      vertexShader: ['uniform float uT, uVie; attribute vec4 ici; varying vec2 vC; varying float vA; varying float vH;',
        'void main(){ float age = (uT - ici.w) / uVie; vC = position.xy; float h = fract(sin(ici.w * 91.7) * 4375.5); vH = h; vA = age < 0.0 || age > 1.0 ? 0.0 : min(1.0, age * 30.0) * pow(1.0 - age, 1.5);',
        ' vec4 mv = modelViewMatrix * vec4(ici.xyz + vec3(0.0, age * 1.2, 0.0), 1.0); mv.xy += position.xy * (0.35 + 4.2 * sqrt(max(age, 0.0)) * (0.8 + 0.4 * h));',
        ' gl_Position = vA <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv; }'].join('\n'),
      fragmentShader: ['uniform vec3 uCoul; uniform float uLum; varying vec2 vC; varying float vA; varying float vH;',
        'void main(){ float r = length(vC); if (r > 1.0) discard; float f = 1.0 - r * r; f *= f; vec3 c = uCoul * uLum * (0.78 + 0.22 * vC.y);',
        ' gl_FragColor = vec4(c, f * vA * 0.42);\n #include <tonemapping_fragment>\n #include <colorspace_fragment>\n}'].join('\n'),
      transparent: true, depthWrite: false
    });
    this.o = new THREE.Mesh(g, m); this.o.frustumCulled = false; this.o.renderOrder = 6; this.o.visible = false;
  }
  Fumee.prototype.maj = function (dt, x, y, z, vit, lum) {
    this.t += dt; this.uni.uT.value = this.t; this.uni.uLum.value = lum;
    var o = this.o, px = this.px, py = this.py, pz = this.pz, vivant = this.t - (this.dernier === undefined ? -99 : this.dernier) < this.vie;
    if (!this.actif && !vivant) { o.visible = false; this.px = undefined; return; }
    o.visible = true;
    if (!this.base || abs(x - o.position.x) > 1500 || abs(z - o.position.z) > 1500 || abs(y - o.position.y) > 1500) {      /* origine proche : pas de tremblement loin du centre */
      var ox = this.base ? o.position.x - x : 0, oy = this.base ? o.position.y - y : 0, oz = this.base ? o.position.z - z : 0, k;
      for (k = 0; k < this.n; k++) { this.a[k * 4] += ox; this.a[k * 4 + 1] += oy; this.a[k * 4 + 2] += oz; }
      o.position.set(x, y, z); this.base = true; this.at.needsUpdate = true;
    }
    if (this.actif) {
      if (px === undefined) { px = x; py = y; pz = z; }
      var dx = x - px, dy = y - py, dz = z - pz, d = sqrt(dx * dx + dy * dy + dz * dz), pas = 1.6, s = pas - this.reste;
      if (d < 200) for (; s <= d; s += pas) {
        var i = this.i * 4, f = s / d; this.i = (this.i + 1) % this.n;
        this.a[i] = px + dx * f - o.position.x; this.a[i + 1] = py + dy * f - o.position.y; this.a[i + 2] = pz + dz * f - o.position.z; this.a[i + 3] = this.t - dt * (1 - f); this.at.needsUpdate = true;
      }
      this.reste = d < 200 ? pas - (s - d) : 0; this.dernier = this.t;
      this.px = x; this.py = y; this.pz = z;
    } else this.px = undefined;
  };

  /*
   * Traînées : rubans tournés vers l'œil, posés dans le monde (condensation des réacteurs, tourbillons de saumon). Un seul maillage :
   * chaque ligne écrit ses tronçons dans son morceau d'anneau, un tronçon = deux points datés. genre 0 : condensation (large, tient
   * longtemps) ; 1 : tourbillon (fin, bref).
   */
  function Trainees(THREE, lignes, n) {
    this.n = n; this.t = 0; this.L = lignes; this.dernier = -99;
    var N = n * lignes.length, g = new THREE.InstancedBufferGeometry(), i;
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new Float32Array(N * 4); this.b = new Float32Array(N * 4); this.f = new Float32Array(N * 4);
    for (i = 0; i < N; i++) { this.a[i * 4 + 3] = this.b[i * 4 + 3] = -1e3; }
    this.at = [this.a, this.b, this.f].map(function (d, k) { var q = new THREE.InstancedBufferAttribute(d, 4); q.setUsage(THREE.DynamicDrawUsage); g.setAttribute(['ta', 'tb', 'tf'][k], q); return q; });
    g.instanceCount = N; this.uni = { uT: { value: 0 }, uLum: { value: new THREE.Color(1, 1, 1) } };
    this.o = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: this.uni, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: ['uniform float uT; attribute vec4 ta, tb, tf; varying vec2 vC; varying float vA; varying float vG; varying vec3 vP;',
        'void main(){ float s = position.x, age = uT - mix(ta.w, tb.w, s), vie = tf.z > 0.5 ? 1.5 : 16.0, k = clamp(age / vie, 0.0, 1.0), fo = mix(tf.x, tf.y, s);',
        ' vec3 p = mix(ta.xyz, tb.xyz, s); float l = tf.z > 0.5 ? 0.10 + 0.42 * sqrt(k) : (0.55 + 6.2 * sqrt(k)) * tf.w;',
        ' if (tf.z < 0.5) p.y -= 7.0 * k; vec4 A = modelViewMatrix * vec4(ta.xyz, 1.0), B = modelViewMatrix * vec4(tb.xyz, 1.0), P = modelViewMatrix * vec4(p, 1.0);',
        ' vec3 d = B.xyz - A.xyz, w = cross(d, P.xyz); float lw = length(w); l = max(l, -P.z * 0.0011); P.xyz += lw > 1e-5 ? w / lw * position.y * l : vec3(0.0); vC = vec2(age, position.y); vG = tf.z; vP = p;',
        ' vA = age < 0.0 || age > vie || ta.w < -99.0 ? 0.0 : fo * (tf.z > 0.5 ? pow(1.0 - k, 1.6) * 0.55 : smoothstep(0.10, 0.45, age) * pow(1.0 - k, 0.8) * 0.85); gl_Position = max(tf.x, tf.y) <= 0.001 || uT - ta.w > vie + 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * P; }'].join('\n'),
      fragmentShader: ['uniform vec3 uLum; varying vec2 vC; varying float vA; varying float vG; varying vec3 vP;',
        'float h1(float x) { return fract(sin(x * 127.1) * 43758.5); } float br(float x) { float i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }',
        'void main(){ float y = vC.y, d = 1.0 - y * y, n = vG > 0.5 ? 1.0 : 0.55 + 0.9 * br(dot(vP, vec3(0.11, 0.13, 0.12)) + y * 1.4) * br(dot(vP, vec3(0.031, 0.02, 0.027)) - y); gl_FragColor = vec4(uLum * (0.86 + 0.14 * y), d * d * vA * n);\n #include <tonemapping_fragment>\n #include <colorspace_fragment>\n}'].join('\n') }));
    this.o.frustumCulled = false; this.o.renderOrder = 6; this.o.visible = false; this.p = lignes.map(function () { return { on: false, i: 0, x: 0, y: 0, z: 0 }; });
  }
  /* force : 0..1 par ligne ; q, pos : attitude et place de l'avion */
  Trainees.prototype.maj = function (dt, forces, pos, quat, V, vit) {
    var k, l, p, o, f, base = this.o.position, N = this.n, a = this.a, b = this.b, F = this.f, d, pas, neuf = false, q;
    this.t += dt; this.uni.uT.value = this.t;
    if (abs(pos.x - base.x) > 4000 || abs(pos.y - base.y) > 4000 || abs(pos.z - base.z) > 4000) {
      var ox = base.x - pos.x, oy = base.y - pos.y, oz = base.z - pos.z; for (k = 0; k < a.length; k += 4) { a[k] += ox; b[k] += ox; a[k + 1] += oy; b[k + 1] += oy; a[k + 2] += oz; b[k + 2] += oz; } base.copy(pos); neuf = true;
      for (k = 0; k < this.p.length; k++) this.p[k].on = false;
    }
    for (k = 0; k < this.L.length; k++) {
      l = this.L[k]; p = this.p[k]; f = forces[k]; V.set(l.x, l.y, l.z).applyQuaternion(quat).add(pos).sub(base);
      if (f > 0.01) this.dernier = this.t;
      if (f <= 0.01 && !p.on) continue;
      o = (k * N + p.i) * 4;
      if (!p.on) { p.on = true; a[o] = V.x; a[o + 1] = V.y; a[o + 2] = V.z; a[o + 3] = this.t; F[o] = 0; F[o + 2] = l.genre; F[o + 3] = l.large || 1; }
      b[o] = V.x; b[o + 1] = V.y; b[o + 2] = V.z; b[o + 3] = this.t; F[o + 1] = f; neuf = true;
      d = sqrt((b[o] - a[o]) * (b[o] - a[o]) + (b[o + 1] - a[o + 1]) * (b[o + 1] - a[o + 1]) + (b[o + 2] - a[o + 2]) * (b[o + 2] - a[o + 2])); pas = l.genre ? 1.7 * vit / N : 17 * vit / N;
      if (d > 900) { p.on = false; F[o + 1] = 0; continue; }
      if (d >= max(pas, 0.5) || f <= 0.01) {
        p.i = (p.i + 1) % N; q = (k * N + p.i) * 4;
        a[q] = b[o]; a[q + 1] = b[o + 1]; a[q + 2] = b[o + 2]; a[q + 3] = b[o + 3]; b[q] = a[q]; b[q + 1] = a[q + 1]; b[q + 2] = a[q + 2]; b[q + 3] = a[q + 3]; F[q] = F[q + 1] = f; F[q + 2] = l.genre; F[q + 3] = l.large || 1;
        if (f <= 0.01) { p.on = false; F[q] = F[q + 1] = 0; }
      }
    }
    if (neuf) for (k = 0; k < 3; k++) this.at[k].needsUpdate = true;
    this.o.visible = this.t - this.dernier < 17;
  };

  /*
   * Souffle des réacteurs : l'air brûlant derrière la tuyère. Sans copie de l'image (trop chère sur téléphone), donc pas de vraie
   * réfraction : des filets d'air clairs et sombres qui filent et tremblent, juste assez pour qu'on « voie » la chaleur.
   */
  function souffles(THREE, mot, uni) {
    var p = [], u = [], m = [], idx = [];
    mot.forEach(function (h, k) {
      var z0 = h.z + h.R * 3.4, L = h.R * 17, i, j;
      for (j = 0; j < 2; j++) { i = p.length / 3; [[0, -1], [1, -1], [1, 1], [0, 1]].forEach(function (c) { var r = h.R * (c[0] ? 2.1 : 0.55) * c[1]; p.push(h.x + (j ? 0 : r), h.y + (j ? r : 0) + c[0] * h.R * 0.3, z0 + c[0] * L); u.push(c[0], c[1]); m.push(k); }); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); }
    });
    var g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('loc', new THREE.Float32BufferAttribute(u, 2)); g.setAttribute('mot', new THREE.Float32BufferAttribute(m, 1)); g.setIndex(idx);
    var o = new THREE.Mesh(g, new THREE.ShaderMaterial({ uniforms: { uS: uni.uSouffle, uT: uni.uT, uPlie: uni.corps.uPlie, uLum: uni.uLum }, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      vertexShader: PLIE + 'uniform float uS[4]; attribute vec2 loc; attribute float mot; varying vec2 vL; varying float vS; varying float vK; varying float vF; void main(){ vL = loc; vK = mot; vS = uS[int(mot + 0.5)]; vec3 q = position; q.y += plie(q).x; vec4 mv = modelViewMatrix * vec4(q, 1.0); vec3 n = normalize(cross(dFdxFaux(mv), vec3(0.0, 0.0, 1.0))); vF = smoothstep(4.0, 14.0, length(mv.xyz)); gl_Position = vS > 0.02 ? projectionMatrix * mv : vec4(2.0, 2.0, 2.0, 1.0); }'.replace(' vec3 n = normalize(cross(dFdxFaux(mv), vec3(0.0, 0.0, 1.0)));', ''),
      fragmentShader: ['uniform float uT, uLum; varying vec2 vL; varying float vS; varying float vK; varying float vF;',
        'float h2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5); } float bb(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x), mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y); }',
        'void main(){ float a = 1.0 - vL.y * vL.y; a *= a * smoothstep(0.0, 0.06, vL.x) * pow(1.0 - vL.x, 1.3); vec2 q = vec2(vL.x * 9.0 - uT * 7.0, vL.y * 4.0 + vK * 7.0); q.y += 0.6 * bb(q * 0.7 + uT); float n = bb(q) * 0.6 + bb(q * 2.7) * 0.4;',
        ' float c = smoothstep(0.35, 0.75, n); gl_FragColor = vec4(mix(vec3(0.10, 0.085, 0.07), vec3(0.95, 0.92, 0.86), c) * uLum, a * vS * vF * (0.05 + 0.13 * abs(n - 0.5) * 2.0));\n #include <tonemapping_fragment>\n #include <colorspace_fragment>\n}'].join('\n') }));
    o.frustumCulled = false; o.renderOrder = 6; o.visible = false; return o;
  }

  /*
   * Effets projetés par l'avion (flammes, fumées, étincelles, embruns) : ils naissent dans les particules du décor, qui les éclaire
   * comme ses nuages et ne fait qu'un seul appel de dessin pour tout. Sans décor, il ne se passe rien.
   */
  function Pyro(THREE, monde, K) {
    var n = K.moteurs.length, i, moi = this, W = new THREE.Vector3(), Q = null, G = null, vx = 0, vy = 0, vz = 0, reste = {};
    this.feux = []; this.fumees = []; this.fin = []; this.lueur = []; for (i = 0; i < 4; i++) { this.feux.push(0); this.fumees.push(0); this.fin.push(0); this.lueur.push(0); }
    function part() { var d = monde && monde.decor; return d && d.particules && d.particules.naitre ? d.particules : null; }
    function debit(cle, parS, dt) { var r = (reste[cle] || 0) + parS * dt, k = Math.floor(r); reste[cle] = r - k; return k > 12 ? 12 : k; }
    /* repère de l'avion et vitesse, une fois par image */
    this.caler = function (g, x, y, z) { G = g; Q = g.quaternion; vx = x; vy = y; vz = z; };
    /* point du monde pour un point de l'avion, la flexion comprise */
    function ici(x, y, z) { var u = K.uni.corps.uPlie.value, a = max(abs(x) - u.y, 0) / u.z; return W.set(x, y + u.x * a * a, z).applyQuaternion(Q).add(G.position); }
    this.ici = ici;
    this.moteurs = function (dt, nuit, vit) {
      var P = part(), k, m, f, fu, j, h, r, a, R, s; if (!P) return; h = P.hasard;
      for (k = 0; k < n; k++) {
        m = K.moteurs[k]; f = moi.feux[k]; fu = moi.fumees[k]; R = m.R;
        moi.lueur[k] += ((f > 0 ? f * (0.72 + 0.28 * Math.sin(moi.t * 23 + k * 2.1) * Math.sin(moi.t * 9.1 + k)) : 0) - moi.lueur[k]) * min(1, dt * 14);
        if (f > 0) moi.fin[k] = 5; else if (moi.fin[k] > 0) moi.fin[k] -= dt;
        if (f <= 0 && fu <= 0 && moi.fin[k] <= 0) continue;
        s = K.jet ? 1 : 0.62; var za = m.z + (K.jet ? R * 2.0 : R * 0.5), zb = m.z + (K.jet ? R * 5.2 : R * 1.6);
        if (f > 0) {
          for (j = debit('f' + k, 46 * (0.45 + 0.55 * f), dt); j > 0; j--) {          /* langues de feu : naissent sous le capot, filent derrière */
            a = h() * 6.2832; r = mel(za, zb, h()); ici(m.x + cos(a) * R * 0.75, m.y + sin(a) * R * 0.75 + (h() < 0.5 ? 0.15 : 0), r); a = h() * dt;
            P.naitre(W.x - vx * a, W.y - vy * a, W.z - vz * a, vx * 0.80 + (h() - 0.5) * 3, vy * 0.8 + (h() - 0.3) * 3, vz * 0.80 + (h() - 0.5) * 3, 0.26 + 0.30 * h() * (0.6 + f), R * (0.55 + 0.35 * f) * s, R * (1.0 + 0.9 * f) * s, 0.08, 0.06, 0.05, 0.95, 2.3 + 1.3 * h(), 0, 0.9, 5, 0.6);
          }
          for (j = debit('e' + k, 9 * f, dt); j > 0; j--) { ici(m.x, m.y, zb); P.naitre(W.x, W.y, W.z, vx * 0.7 + (h() - 0.5) * 9, vy * 0.7 + (h() - 0.4) * 7, vz * 0.7 + (h() - 0.5) * 9, 0.5 + 0.7 * h(), 0.10, 0.03, 1, 0.45, 0.10, 1, 6, 1, 0.8, -6, 0.6); }
        }
        a = f > 0 ? 0.35 + 0.65 * f : fu > 0 ? fu * 0.7 : 0.35 * moi.fin[k] / 5; R *= K.jet ? 1 : 0.8;
        for (j = debit('s' + k, (18 + min(vit, 130) * 0.36) * (0.5 + 0.5 * a), dt); j > 0; j--) {      /* fumée : noire tant que ça brûle, grise ensuite */
          ici(m.x + (h() - 0.5) * R, m.y + (h() - 0.2) * R * 0.8, zb + R * 1.2 * h()); r = h() * dt; s = f > 0 ? 0.035 + 0.03 * h() : 0.24 + 0.12 * h();
          P.naitre(W.x - vx * r, W.y - vy * r, W.z - vz * r, vx * 0.42 + (h() - 0.5) * 2, vy * 0.42 + h(), vz * 0.42 + (h() - 0.5) * 2, (2.8 + 3.0 * h()) * (0.6 + 0.4 * a), R * 1.0, R * (3.6 + 4.6 * h()) * (0.65 + 0.35 * a), s, s * 0.95, s * 0.9, (f > 0 ? 0.74 : 0.42) * (0.5 + 0.5 * a), 0, 0, 0.85, 1.1, 1);
        }
      }
    };
    /* étincelles : gerbe arrière d'un point qui racle. force 0..1, à appeler à chaque image */
    this.etincelles = function (dt, x, y, z, force, vit) {
      var P = part(), j, h, a, f = borne(force, 0, 1) * lisse(2, 25, vit); if (!P || f <= 0) return; h = P.hasard; ici(x, y, z); var X = W.x, Y = W.y, Z = W.z;
      for (j = debit('x' + Math.round(x) + '|' + Math.round(z), 340 * f, dt); j > 0; j--) { a = h() * dt; P.naitre(X - vx * a + (h() - 0.5) * 0.5, Y + 0.08, Z - vz * a + (h() - 0.5) * 0.5, vx * (0.45 + 0.45 * h()) + (h() - 0.5) * 7, 1.5 + 6 * h() * h(), vz * (0.45 + 0.45 * h()) + (h() - 0.5) * 7, 0.35 + 0.85 * h(), 0.13 + 0.26 * h() * h(), 0.04, 1, 0.34, 0.05, 1, 5.5, 1, 0.7, -9.8, 0.1); }
      for (j = debit('y' + Math.round(x) + '|' + Math.round(z), 14 * f, dt); j > 0; j--) P.naitre(X, Y + 0.3, Z, vx * 0.3 + (h() - 0.5) * 2, 0.6 + h(), vz * 0.3 + (h() - 0.5) * 2, 1.4 + 1.4 * h(), 0.5, 2.6 + 2.6 * h(), 0.20, 0.195, 0.19, 0.5, 0, 0, 1.1, 0.5, 0.9);
    };
    /* un pneu qui prend sa vitesse d'un coup */
    this.pneu = function (x, y, z, force, R) {
      var P = part(), j, h, f = borne(force, 0.15, 1.6), n = Math.round(6 + 7 * f), a; if (!P) return; h = P.hasard; ici(x, y, z); var X = W.x, Y = W.y, Z = W.z;
      for (j = 0; j < n; j++) { a = h(); P.naitre(X - vx * 0.02 * j + (h() - 0.5) * R, Y + 0.12, Z - vz * 0.02 * j + (h() - 0.5) * R, vx * (0.10 + 0.32 * a) + (h() - 0.5) * 2.4, 0.5 + 1.5 * h(), vz * (0.10 + 0.32 * a) + (h() - 0.5) * 2.4, 0.9 + 1.3 * h(), R * 0.55, R * (3.2 + 3.4 * h()) * (0.6 + 0.4 * f), 0.72, 0.73, 0.76, 0.5 * min(1, 0.55 + 0.45 * f), 0, 0, 1.5, 0.35, 0.8); }
    };
    /* embruns levés par une roue ou un inverseur sur piste mouillée, ou par une coque sur l'eau */
    this.embruns = function (dt, cle, x, y, z, force, lat, haut, taille, avance, op) {
      var P = part(), j, h, a; if (!P || force <= 0.02) return; h = P.hasard; ici(x, y, z); var X = W.x, Y = W.y, Z = W.z, v = sqrt(vx * vx + vz * vz) || 1, tx = -vz / v, tz = vx / v;
      for (j = debit(cle, 34 * force, dt); j > 0; j--) { a = h() * dt; var l = lat * (0.5 + 0.8 * h()); P.naitre(X - vx * a, max(Y, 0.1) + 0.1, Z - vz * a, vx * avance + tx * l, haut * (0.4 + 0.8 * h()), vz * avance + tz * l, 0.7 + 0.8 * h(), taille * 0.35, taille * (1.1 + 1.2 * h()), 0.82, 0.87, 0.92, (op || 0.32) * min(1, 0.4 + force), 0, 0, 1.3, -5.5, 0.4); }
    };
    this.t = 0;
  }

  /* ============================================================ création */

  function definition(q) { return q === 'eco' ? 1024 : 2048; }

  function rouesDe(id, f) {
    var v = GG.sim.vol && GG.sim.vol.AVIONS && GG.sim.vol.AVIONS[id], r = v && v.roues;
    if (!r || r.length < 3) return f.roues;
    return f.roues.map(function (w, i) { return { x: nb(r[i].x, w.x), y: nb(r[i].y, w.y), z: nb(r[i].z, w.z), rayon: nb(r[i].rayon, w.rayon) }; });
  }

  /* fabrique maillages et textures d'un avion */
  function assembler(id, THREE, monde, q, livree) {
    var f = FICHES[id], K = { THREE: THREE, M: new Maille(), V: new Maille(), S: new Squelette(THREE), A: new Atlas(definition(q)), eco: q === 'eco', q: q, roues: rouesDe(id, f), gouvernes: [], helices: [], feux: [], train: [], portes: [] };
    K.P = palette(K.A);
    var V4 = THREE.Vector4, dv = f.derive || [1, 0, 0, 1], pl = f.plie || [0, 0, 1, 1];
    K.uni = { uAngle: { value: [0, 0, 0, 0] }, uFlou: { value: [1, 1, 1, 1] }, uSouffle: { value: [0, 0, 0, 0] }, uT: { value: 0 }, uLum: { value: 1 }, uFaisceau: { value: 0 },
      corps: { uHublots: { value: 0 }, uGivre: { value: 0 }, uEclaire: { value: 0 }, uVeille: { value: new THREE.Vector2() }, uBiais: { value: 0.09 }, uDerive: { value: new V4(dv[0], dv[1], dv[2], dv[3]) }, uPlie: { value: new V4(0, pl[1], pl[2], pl[3]) }, uFoyer: { value: [new V4(0, 0, 0, 0), new V4(0, 0, 0, 0), new V4(0, 0, 0, 0), new V4(0, 0, 0, 0)] } } };
    K.peindre = f.construire(K);
    /* moteurs numérotés de gauche à droite (0 = tout à gauche), comme dans GG.sim.vol et GG.sim.systemes */
    K.moteurs = K.helices.slice().sort(function (a, b) { return a.x - b.x; }); K.moteurs.forEach(function (h, i) { h.m = i; K.feux.push({ x: h.x, y: h.y, z: h.z + h.R * (K.jet ? 5.5 : 1.4), t: 'incendie', m: i }); });
    K.moteurs.forEach(function (h, i) { K.uni.corps.uFoyer.value[i].set(h.x, h.y, h.z + h.R * (K.jet ? 4 : 1.2), 0); });
    K.S.finir();
    K.tex = {
      c: new THREE.CanvasTexture(K.A.c), m: new THREE.CanvasTexture(K.A.m), n: new THREE.DataTexture(null, K.A.T / 2, K.A.T / 2, THREE.RGFormat)
    };
    K.tex.c.colorSpace = THREE.SRGBColorSpace; K.tex.c.anisotropy = q === 'eco' ? 2 : 8;
    K.tex.n.minFilter = THREE.LinearMipmapLinearFilter; K.tex.n.magFilter = THREE.LinearFilter; K.tex.n.generateMipmaps = true;
    K.livrer = function (n) {
      var L = f.livrees[((n | 0) % f.livrees.length + f.livrees.length) % f.livrees.length];
      K.A.vider(); K.A.peindrePastilles(); K.peindre(L); K.A.grain(0.035);
      K.tex.n.image = { data: K.A.normales(q === 'eco' ? 1.6 : 1.3, true), width: K.A.T / 2, height: K.A.T / 2 }; K.A.rendre('h');
      apresEnvoi(K.tex.c, function () { K.A.rendre('c'); }); apresEnvoi(K.tex.m, function () { K.A.rendre('m'); }); apresEnvoi(K.tex.n, function () { K.tex.n.image = { data: null, width: K.A.T / 2, height: K.A.T / 2 }; });
    };
    K.livrer(livree || 0);
    return K;
  }

  function articuler(THREE, geo, mat, sk) {
    var o = new THREE.SkinnedMesh(geo, mat);
    o.bindMode = 'detached'; o.bind(sk, new THREE.Matrix4());
    o.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 30); o.frustumCulled = false;
    return o;
  }

  /* retire de la première liste (vue du siège) les triangles que l'habitacle remplace : cache(x, y, z) sur leur centre */
  function trier(geo, cache) {
    if (!cache) return;
    var ix = geo.index.array, p = geo.attributes.position.array, n = geo.userData.vuPilote, garde = [], reste = [], i, a, b, c;
    for (i = 0; i < n; i += 3) { a = ix[i] * 3; b = ix[i + 1] * 3; c = ix[i + 2] * 3; (cache((p[a] + p[b] + p[c]) / 3, (p[a + 1] + p[b + 1] + p[c + 1]) / 3, (p[a + 2] + p[b + 2] + p[c + 2]) / 3) ? reste : garde).push(ix[i], ix[i + 1], ix[i + 2]); }
    ix.set(garde, 0); ix.set(reste, garde.length); geo.userData.vuPilote = garde.length;
  }

  function creer(id, o) {
    o = o || {};
    var f = FICHES[id]; if (!f) throw new Error('avion inconnu : ' + id);
    var THREE = o.THREE || root.THREE, monde = o.monde || null, q = o.qualite || 'normale';
    var K = assembler(id, THREE, monde, q, o.livree), S = K.S, uni = K.uni;
    var groupe = new THREE.Group(), ext = new THREE.Group(); groupe.name = 'avion-' + id; groupe.add(ext);

    var geo = geometrie(THREE, K.M, true), mat = matiereCorps(THREE, monde, q, K.tex, uni), mombre = matiereOmbre(THREE, uni);
    var corps = articuler(THREE, geo, mat, S.sk); corps.castShadow = true; corps.receiveShadow = true; corps.customDepthMaterial = mombre; ext.add(corps);
    var jeter = [geo, mat, mombre, K.tex.c, K.tex.m, K.tex.n];
    if (K.V.nbTri()) {
      var gv = geometrie(THREE, K.V, false), mv = matiereVerre(THREE, monde, K.verre, K.verreOp), verre = new THREE.Mesh(gv, mv);
      verre.renderOrder = 3; ext.add(verre); jeter.push(gv, mv);
    }
    var disq = null, disqP = null;
    if (K.helices.length) { disq = disques(THREE, K.helices, uni, K.coulDisque); ext.add(disq); jeter.push(disq.geometry, disq.material, disq.poste); }
    var halo = halos(THREE, K.feux, K.echFeux, uni); ext.add(halo); jeter.push(halo.geometry, halo.material);
    var cone = K.phare ? faisceau(THREE, K.phare, K.phare.long || 28, uni) : null; if (cone) { ext.add(cone); jeter.push(cone.geometry, cone.material); }

    var pied = contact(THREE, K.train.some(function (w) { return w.demi; }) ? K.roues.slice(0, 1).concat(K.train.filter(function (w) { return w.demi; })) : K.roues, f.ombre), fv = GG.sim.vol && GG.sim.vol.AVIONS && GG.sim.vol.AVIONS[id], garde = 0; ext.add(pied); jeter.push(pied.geometry, pied.material);
    K.roues.forEach(function (w) { garde = max(garde, -w.y); }); if (fv && fv._ && fv._.hRepos) garde = fv._.hRepos;
    var chaud = null; if (K.jet) { chaud = souffles(THREE, K.moteurs, uni); ext.add(chaud); jeter.push(chaud.geometry, chaud.material); }
    var pyro = new Pyro(THREE, monde, K), lignes = [], forces = [], sillages = null, sail = K.feux.filter(function (h) { return h.t === 'rouge' || h.t === 'vert'; });
    if (K.jet) K.moteurs.forEach(function (h) { lignes.push({ x: h.x, y: h.y, z: h.z + h.R * 9, genre: 0, large: h.R / 0.9 }); });
    sail.forEach(function (h) { lignes.push({ x: h.x, y: h.y, z: h.z + (K.jet ? 1.6 : 0.6), genre: 1 }); }); lignes.forEach(function () { forces.push(0); });
    trier(geo, f.cache);
    /* cockpit : habitacle + ce que le pilote voit de son avion (ailes, capot), même géométrie, moins de triangles */
    var cock = new THREE.Group(); cock.name = 'cockpit-' + id; cock.visible = false; groupe.add(cock);
    var gp = new THREE.BufferGeometry(), nom; for (nom in geo.attributes) gp.setAttribute(nom, geo.attributes[nom]);
    gp.setIndex(geo.index); gp.setDrawRange(0, geo.userData.vuPilote);
    var dehors = articuler(THREE, gp, mat, S.sk); dehors.castShadow = true; dehors.receiveShadow = true; dehors.customDepthMaterial = mombre; cock.add(dehors);
    if (disq) { disqP = new THREE.Mesh(disq.geometry, disq.poste); disqP.renderOrder = 5; disqP.frustumCulled = false; cock.add(disqP); }
    var hab = o.sansCockpit ? null : creerHabitacle(id, { THREE: THREE, monde: monde, qualite: q, groupe: cock, jeter: jeter, unites: o.unites, soleil: o.soleil });

    /* Ses pièces transparentes ne gardent pas la profondeur : un nuage dessiné après elles (39 à 40) les efface, même à vingt kilomètres derrière. Tant qu'aucun ne peut passer
       entre l'œil et l'avion (monde.decor.degage), elles viennent donc après les nuages, dans le même ordre entre elles */
    var claires = [], rang = 0;
    function claire(o) { if (o) { claires.push({ o: o, r: o.renderOrder }); o.renderOrder += rang; } }
    function ranger() { var r = !o.fixe && monde && monde.decor && monde.decor.degage ? 40 : 0; if (r !== rang) { rang = r; claires.forEach(function (c) { c.o.renderOrder = c.r + r; }); } }
    [verre, disq, disqP, halo, cone, chaud].forEach(claire);
    var allume = null, phares = null, fumee = null, veutFumee = false, givre = null, traineesVoulues = null, etin = [], reglEffets = true, flexe = 0, flexV = 0, avantX = null, Vx = 0, Vy = 0, Vz = 0, t = 0, v = null, eau0 = 0, ecoule = 0, dernierEau = 0;
    var tm = { train: null, volets: 0, aero: 0, inv: 0, trappe: 0, regime: 0 };
    function suit(c, cible, taux, dt) { return c < cible ? min(cible, c + taux * dt) : max(cible, c - taux * dt); }

    /* pose toutes les pièces d'après l'état */
    function maj(e, dt) {
      e = e || {}; dt = borne(nb(dt, 0), 0, 0.1); t += dt; ranger();
      var q4 = e.q, gv_ = e.gouvernes || e.commandes || {}, cmd = e.commandes || {}, i, g, os = S.os, vit = nb(e.vv, nb(e.vi, 0)), nuit = nb(e.nuit, monde ? nb(monde.nuit, 0) : 0);
      if (typeof e.x === 'number' && !o.fixe) groupe.position.set(e.x, e.y, e.z);
      if (q4 && !o.fixe) groupe.quaternion.set(q4.x, q4.y, q4.z, q4.w);
      if (cock.parent !== groupe) { cock.position.copy(groupe.position); cock.quaternion.copy(groupe.quaternion); }
      if (cock.parent === groupe) ext.visible = !cock.visible;

      var volets = nb(e.volets, 0), aero = nb(e.aerofreins, nb(cmd.aerofreins, 0)), inv = e.inverseurs === true ? 1 : nb(e.inverseurs, cmd.inverseurs ? 1 : 0), train = nb(e.train === true ? 1 : e.train === false ? 0 : e.train, 1);
      tm.aero = suit(tm.aero, aero, 1.6, dt); tm.inv = suit(tm.inv, inv, 1.2, dt); if (!dt) { tm.aero = aero; tm.inv = inv; }
      var regime = borne(nb(e.regime, 0), 0, 1.1), ail = borne(nb(gv_.aileron, nb(gv_.roulis, 0)), -1, 1), pro = borne(nb(gv_.profondeur, nb(gv_.tangage, 0)), -1, 1), dir = borne(nb(gv_.direction, nb(gv_.lacet, 0)), -1, 1);
      /* trappes d'eau : ouvertes quand l'eau part */
      var eau = nb(e.eau, 0), larg = e.largage || cmd.largage || (dt > 0 && dernierEau - eau > dt * 40); dernierEau = eau;
      if (typeof e.trappes === 'number') tm.trappe = e.trappes; else tm.trappe = suit(tm.trappe, larg ? 1 : 0, 2.2, dt || 0);

      var nm = K.moteurs.length, reg = e.regimes && e.regimes.length >= nm ? e.regimes : null, ef = e.effets && e.effets.moteurs || null;
      for (i = 0; i < K.gouvernes.length; i++) {
        g = K.gouvernes[i]; var a = 0, b = os[g.os];
        switch (g.de) {
          case 'aileron': a = ail; break; case 'profondeur': a = pro; break; case 'direction': a = dir; break;
          case 'volets': a = volets; break; case 'aerofreins': a = max(tm.aero, g.roulis ? borne(g.roulis * ail, 0, 1) * 0.35 : 0); break;
          case 'inverseurs': a = tm.inv * (nb(reg && reg[g.m], 1) < 0.02 && inv ? 0 : 1); break; case 'trappes': a = tm.trappe; break;
        }
        b.angle = a * g.k + (g.de === 'aileron' && g.tombe ? g.tombe * volets : 0);
        if (g.tx) b.tx = g.tx * a; if (g.ty) b.ty = g.ty * a; if (g.tz) b.tz = g.tz * a;
      }
      /* train : jambes, trappes, amortisseurs, roues */
      for (i = 0; i < K.train.length; i++) {
        var w = K.train[i], r = e.roues && e.roues[w.de === undefined ? i : w.de], ta = r ? borne(nb(r.tasse, 0), 0, w.course || 0.5) : 0;
        if (r && r.contact === false) ta = 0;
        w.tasse = (w.tasse || 0) + (ta - (w.tasse || 0)) * (dt ? min(1, dt * 25) : 1);
        os[w.jambe].ty = w.tasse;
        if (w.orientable) os[w.jambe].angle = -nb(gv_.roulette, dir * (e.auSol ? 1 : 0)) * (w.braque || 0.45);
        if (e.auSol !== false && r && r.contact) w.tourne = nb(e.vitesseRoue, nb(e.vsol, vit)) / w.rayon; else w.tourne = (w.tourne || 0) * (1 - min(1, dt * 0.5));
        os[w.roue].angle = (os[w.roue].angle - w.tourne * dt) % (2 * PI);
      }
      if (K.rentrer) K.rentrer(train, os, e.effets && e.effets.train && e.effets.train.jambes);
      /* hélices et soufflantes */
      var tours = nb(e.tours, regime * 2400), om, fl, tourne = false, ang = uni.uAngle.value;
      for (i = 0; i < K.helices.length; i++) {
        g = K.helices[i]; b = os[g.os]; var rg = borne(nb(reg ? reg[g.m] : regime, regime), 0, 1.1); if (ef && ef[g.m] && ef[g.m].marche === false) rg = 0;
        if (K.jet) om = e.moteur === false || rg < 0.03 ? mel(0.4, 9, lisse(20, 120, vit)) : mel(8, 42, rg);
        else om = tours * PI / 30 * (reg ? borne(rg / max(regime, 0.05), 0, 1.15) : 1);
        ang[g.m] = (ang[g.m] + om * dt) % (2 * PI * 60); fl = om * 0.009; uni.uFlou.value[g.m] = fl; b.angle = g.sens * ang[g.m]; if (g.pales !== undefined) os[g.pales].e = fl > 0.22 ? 0.0001 : 1; if (fl > 0.1) tourne = true;
        uni.uSouffle.value[g.m] = K.jet ? lisse(0.25, 0.95, rg) * (1 - lisse(90, 160, vit) * 0.75) * (1 - tm.inv) : 0;
      }
      if (disq) { disq.visible = tourne; if (disqP) disqP.visible = tourne; }
      if (chaud) { chaud.visible = uni.uSouffle.value[0] + uni.uSouffle.value[nm - 1] > 0.05; uni.uT.value = t; }
      /* l'aile plie : portance sur le ressort de la voilure, avec un rien de rebond dans les remous */
      if (f.plie) {
        var auSol = e.auSol === true || (e.auSol === undefined && nb(e.hauteur, 99) < 0.5), por = auSol ? borne(vit * vit / 6400, 0, 0.8) * (1 - tm.aero) : borne(nb(e.g, 1), -0.8, 3.2) * (1 - 0.18 * tm.aero), vise = f.plie[0] * (por - 0.32);
        if (!dt) { flexe = vise; flexV = 0; } else { flexV += ((vise - flexe) * 46 - flexV * 4.2) * dt; flexe = borne(flexe + flexV * dt, -1.2 * f.plie[0], 3.4 * f.plie[0]); }
        uni.corps.uPlie.value.x = flexe;
      }
      S.poser();

      /* feux et lumières */
      var on = allume === null ? true : allume, ph = phares === null ? (on && (nuit > 0.25 || (train > 0.9 && nb(e.hauteur, 999) < 150 && !K.jamais))) : phares, jour = 0.55 + 0.45 * nuit;
      for (i = 0; i < K.feux.length; i++) {
        var fe = K.feux[i], I = 0, tt = t % 1.35;
        if (on) switch (fe.t) {
          case 'rouge': case 'vert': case 'blanc': I = 0.75 * jour; break;
          case 'balise': I = pow2(sin(t * 5.2)) * 1.1 * jour; break;
          case 'eclat': I = (tt < 0.05 || (tt > 0.14 && tt < 0.19)) ? 0.55 + 1.0 * nuit : 0; break;
          case 'phare': I = ph ? 0.8 + 0.7 * nuit : 0; break;
        }
        if (fe.t === 'incendie') I = pyro.lueur[fe.m] * (0.30 + 0.75 * nuit);
        halo.valeurs[i] = I;
      }
      /* ombre de contact : à plat sur le sol, sous l'avion, quelle que soit son assiette */
      var hs = nb(e.hauteur, 99); pied.visible = !o.fixe && hs < 9 && !e.flotte && ext.visible;
      if (pied.visible) {
        pied.material.uniforms.uK.value.set((1 - lisse(0, 1.6, hs)) * lisse(0.6, 1, train), (1 - lisse(0, 9, hs)) * (1 - 0.6 * nuit));
        Q2.copy(groupe.quaternion).invert(); V1.set(0, -(hs + garde) + 0.05, 0).applyQuaternion(Q2); pied.position.copy(V1);
        V2.set(0, 0, -1).applyQuaternion(groupe.quaternion); Q3.setFromAxisAngle(HAUT, Math.atan2(-V2.x, -V2.z)); pied.quaternion.copy(Q2).multiply(Q3);
      }
      if (cone) { cone.visible = !!(ph && on && nuit > 0.15); uni.uFaisceau.value = 0.13 * nuit; }
      if (monde && typeof monde.phare === 'function' && K.phare) {
        var fp = ph && on ? lisse(0.05, 0.4, nuit) : 0;
        if (fp) { V1.set(K.phare.x, K.phare.y, K.phare.z).applyQuaternion(groupe.quaternion).add(groupe.position); V2.set(0, sin((K.phare.pente || -4) * RAD), -1).applyQuaternion(groupe.quaternion); monde.phare(V1.x, V1.y, V1.z, V2.x, V2.y, V2.z, fp); }
        else if (phareMis) monde.phare(0, 0, 0, 0, -1, 0, 0);
        phareMis = fp > 0;
      }
      var co = uni.corps; co.uHublots.value = on ? nuit * (K.hublots || 0) * 0.16 : 0; co.uEclaire.value = on && f.derive ? nuit * 0.75 : 0; co.uVeille.value.set(nuit, nuit * (1 - lisse(12, 90, nb(e.hauteur, 999))));
      co.uGivre.value = givre !== null ? givre : borne(nb(e.givre, e.systemes && e.systemes.etat && e.systemes.etat.givre ? nb(e.systemes.etat.givre.ailes, 0) : 0), 0, 1); co.uBiais.value = 0.03 + 1.25 * nb(monde && monde.grainOmbre, 0.07);
      for (i = 0; i < nm; i++) co.uFoyer.value[i].w = pyro.lueur[i] * (0.5 + 1.1 * nuit);
      if (dt > 0 && !o.fixe) effets(e, dt, vit, nuit, regime, reg, volets, train, tm.inv);
      if (!o.fixe && reglEffets) vitre(e, vit, regime);
      uni.uLum.value = mel(1, 0.05, nuit);
      if (fumee || veutFumee) {
        if (!fumee) { fumee = new Fumee(THREE, q === 'eco' ? 220 : 420, f.fumee); jeter.push(fumee.o.geometry, fumee.o.material); claire(fumee.o); }
        if (!fumee.o.parent && groupe.parent) groupe.parent.add(fumee.o);
        fumee.actif = veutFumee;
        var c = K.traine[0]; V1.set(c.x, c.y, c.z).applyQuaternion(groupe.quaternion).add(groupe.position);
        fumee.maj(dt, V1.x, V1.y, V1.z, vit, mel(1, 0.08, nuit));
      }
      if (hab && cock.visible) hab.maj(e, dt, nuit, tm, t);
    }
    /* vue du poste : gouttes, ruissellement et givre sur le pare-brise (dessinés par le décor, derrière la cabine) */
    var surVitre = { force: 0, vitesse: 0, givre: 0, q: null, essuie: false }, vitreMise = false;
    function vitre(e, vit, regime) {
      var D = monde && monde.decor, met = monde && monde.meteoActuelle, sy = e.systemes && e.systemes.etat; if (!D || !D.pluieVitre) return;
      if (!cock.visible) { if (vitreMise) { vitreMise = false; D.pluieVitre(null); } return; }
      var alt = groupe.position.y, plafond = met ? nb(met.base, 1300) : 1300, sous = 1 - lisse(plafond + 900, plafond + 2600, alt);
      vitreMise = true; surVitre.force = max(met ? nb(met.pluie, 0) * sous : 0, 0.35 * nb(D.dansNuage, 0)); surVitre.vitesse = vit + (K.jet ? 0 : 14 * regime); surVitre.q = groupe.quaternion;
      surVitre.givre = max(givre !== null ? givre : 0, 0.75 * nb(e.givre, 0), sy && sy.givre ? 0.75 * nb(sy.givre.ailes, 0) : 0); surVitre.essuie = K.jet && surVitre.force > 0.3; D.pluieVitre(surVitre);
    }
    /* ce que l'avion laisse derrière lui : feu, fumées, traînées, embruns, gomme */
    function effets(e, dt, vit, nuit, regime, reg, volets, train, inv) {
      var p = groupe.position, vs = e.v, k, w, r, f_, met = monde && monde.meteoActuelle || null, D = monde && monde.decor;
      if (vs && typeof vs.x === 'number') { Vx = vs.x; Vy = nb(vs.y, 0); Vz = vs.z; }
      else if (avantX) { Vx = borne((p.x - avantX.x) / dt, -400, 400); Vy = borne((p.y - avantX.y) / dt, -400, 400); Vz = borne((p.z - avantX.z) / dt, -400, 400); }
      if (!avantX) avantX = new THREE.Vector3(); avantX.copy(p);
      pyro.t = t; pyro.caler(groupe, Vx, Vy, Vz); if (e.feux) for (k = 0; k < K.moteurs.length; k++) pyro.feux[k] = nb(+e.feux[k], 0);
      /* pannes de GG.sim.systemes : un moteur en feu flambe, un moteur détruit fume, sans que le jeu ait à le dire */
      if (reglEffets && e.systemes && e.systemes.etat && e.systemes.etat.moteurs) for (k = 0; k < K.moteurs.length; k++) { w = e.systemes.etat.moteurs[k]; if (w) { pyro.feux[k] = w.feu ? max(0.2, borne(nb(w.force, 1), 0, 1)) : 0; if (w.hs && !w.feu) pyro.fumees[k] = 0.35 * (w.isole ? 0.4 : 1) * lisse(20, 60, vit); else if (!w.hs) pyro.fumees[k] = 0; } }
      pyro.moteurs(dt, nuit, vit);
      for (k = 0; k < etin.length; k++) pyro.etincelles(dt, etin[k].x, etin[k].y, etin[k].z, etin[k].f, vit); etin.length = 0;
      if (!reglEffets) return;
      var pluie = met ? nb(met.pluie, 0) : 0, vsol = nb(e.vsol, vit), freins = e.commandes ? nb(+e.commandes.freins, 0) : 0, mouille = lisse(0.05, 0.3, pluie);
      /* roues : fumée au toucher, gomme sur la piste, eau levée */
      if (train > 0.5) for (k = 0; k < K.train.length; k++) {
        w = K.train[k]; r = e.roues && e.roues[w.de === undefined ? k : w.de]; var c = !!(r && r.contact && e.auSol !== false), wx = w.x === undefined ? K.roues[k].x : w.x, wz = w.z === undefined ? K.roues[k].z : w.z, wy = (w.x === undefined ? K.roues[k] : K.roues[w.de]).y + nb(w.tasse, 0);
        if (c && !w.avant && w.vu && vsol > 14) { pyro.pneu(wx, wy, wz, (0.45 + borne(-Vy, 0, 3) * 0.35) * (1 - 0.7 * mouille), max(0.35, w.rayon)); w.gomme = 0.45; }
        w.gomme = max(0, (w.gomme || 0) - dt); w.avant = c; w.vu = true;
        f_ = c && vsol > 3 ? max(lisse(0, 0.15, w.gomme) * lisse(14, 30, vsol), k && freins > 0.75 ? 0.30 * lisse(4, 20, vsol) : 0) * (1 - 0.75 * mouille) : 0;
        if (D && D.traces) { pyro.ici(wx, wy, wz); if (f_ > 0.02 || w.trace) { var W_ = pyro.ici(wx, wy, wz); D.traces(k, W_.x, W_.z, w.demi || w.rayon * 0.45, f_); w.trace = f_ > 0.02; } }
        if (c && mouille > 0 && vsol > 9 && (k < 3 || k % 2)) { f_ = mouille * lisse(9, 45, vsol); pyro.embruns(dt, 'r' + k, wx, wy, wz + 0.4, f_ * 0.8, (k & 1 ? 1 : -1) * 3.2, 2.6 + 2.4 * f_, 1.1 + 1.5 * w.rayon, 0.52); }
      }
      if (inv > 0.4 && e.auSol && vsol > 8 && K.jet) for (k = 0; k < K.moteurs.length; k++) { w = K.moteurs[k]; if (nb(reg ? reg[k] : regime, 0) < 0.03) continue; f_ = max(mouille, 0.10) * lisse(8, 40, vsol); pyro.embruns(dt, 'i' + k, w.x, -K.garde + 0.6, w.z - 1, f_, (k * 2 < K.moteurs.length ? -1 : 1) * 7, 3.2, w.R * 2.6, 0.96); }
      /* ventre ou nacelles sur le dur, train rentré */
      if (e.auSol && train < 0.4 && !e.flotte && vsol > 3 && f.racle) for (k = 0; k < f.racle.length; k++) pyro.etincelles(dt, f.racle[k][0], f.racle[k][1], f.racle[k][2], 0.7, vsol);
      if (e.flotte && vsol > 5) { f_ = lisse(5, 32, vsol); var mv = f.moustache || [1.2, -K.garde, -1.5]; pyro.embruns(dt, 'mD', mv[0], mv[1], mv[2], f_ * 1.5, 7 + 6 * f_, 2 + 3.4 * f_, 1.5 + 1.4 * f_, 0.45); pyro.embruns(dt, 'mG', -mv[0], mv[1], mv[2], f_ * 1.5, -7 - 6 * f_, 2 + 3.4 * f_, 1.5 + 1.4 * f_, 0.45); pyro.embruns(dt, 'mQ', 0, mv[1], mv[2] + 6, f_, 0.8, 1.6 + 1.5 * f_, 2.4, 0.25);
        /* sans coque marine, les nacelles labourent l'eau : deux murs d'écume de chaque côté, et le ventre qui racle */
        if (K.jet && !f.moustache) for (k = 0; k < K.moteurs.length; k++) { w = K.moteurs[k]; pyro.embruns(dt, 'n' + k, w.x, -K.garde, w.z - 1, f_ * 1.6, 3, 3.5 + 5 * f_, w.R * (1.6 + f_), 0.55, 0.55); pyro.embruns(dt, 'o' + k, w.x, -K.garde, w.z - 1, f_ * 1.6, -3, 3 + 4 * f_, w.R * (1.6 + f_), 0.45, 0.5); }
      }
      /* condensation : réacteurs dans l'air très froid, saumons quand l'air est humide et l'aile chargée */
      var alt = nb(e.altitude, p.y), tv = traineesVoulues, froid = tv && tv.hautes !== undefined ? tv.hautes : lisse(7600, 8800, alt), humide = tv && tv.saumons !== undefined ? tv.saumons : borne(max(pluie * 1.6, met ? lisse(0.55, 0.95, nb(met.nuages, 0)) * lisse(nb(met.base, 1300) * 0.25, nb(met.base, 1300) * 0.9, p.y) : 0) + (D ? nb(D.dansNuage, 0) : 0), 0, 1) * lisse(1.15, 1.9, nb(e.g, 1) + 0.75 * volets), oui = false;
      if (tv && tv.saumons === undefined && nb(e.g, 1) > 3.2) humide = 1; if (!tv && nb(e.g, 1) > 3.2) humide = max(humide, lisse(3.2, 5, e.g) * 0.8);
      for (k = 0; k < lignes.length; k++) { forces[k] = lignes[k].genre ? (e.auSol || vit < 28 ? 0 : humide) : froid * lisse(0.12, 0.35, nb(reg ? reg[k] : regime, 0)); if (forces[k] > 0.02) oui = true; }
      if (oui && !sillages) { sillages = new Trainees(THREE, lignes, q === 'eco' ? 40 : 72); jeter.push(sillages.o.geometry, sillages.o.material); claire(sillages.o); }
      if (sillages) { if (!sillages.o.parent && groupe.parent) { groupe.parent.add(sillages.o); sillages.o.position.copy(p); } if (oui || sillages.o.visible) { var ls = monde && monde.uniformes, lu = sillages.uni.uLum.value; if (ls && ls.uLumCoul && ls.uCielE) { var so_ = ls.uLumCoul.value, ci_ = ls.uCielE.value; lu.setRGB((so_.x * 0.85 + ci_.x) / PI, (so_.y * 0.85 + ci_.y) / PI, (so_.z * 0.85 + ci_.z) / PI); } else lu.setScalar(mel(1.05, 0.05, nuit)); sillages.maj(dt, forces, p, groupe.quaternion, V1, max(vit, 30)); } }
    }
    var V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), phareMis = false, vus = [], vusP = [], Q2 = new THREE.Quaternion(), Q3 = new THREE.Quaternion(), HAUT = new THREE.Vector3(0, 1, 0);

    v = {
      id: id, nom: f.nom, immat: f.immat, groupe: groupe, exterieur: ext, cockpit: cock, camera: f.camera, maj: maj,
      vue: function (n) { cock.visible = n === 'pilote' || n === 'cockpit'; ext.visible = !cock.visible || cock.parent !== groupe; if (cock.parent !== groupe) groupe.visible = !cock.visible; },
      /*
       * Vue du poste en deux passes : le paysage avec un plan proche confortable (profondeur précise jusqu'à l'horizon), puis
       * l'habitacle seul, à quelques centimètres de l'œil, par-dessus. cam : la caméra du poste ; proche, loin : plans du paysage.
       */
      rendre: function (renderer, scene, cam, proche, loin) {
        if (!hab || !cock.visible) { renderer.render(scene, cam); return; }
        var h = hab.groupe, n0 = cam.near, f0 = cam.far, c = scene.children, i, k, nv, fond = scene.background, auto = renderer.autoClear, omb = renderer.shadowMap.autoUpdate, mw = scene.matrixWorldAutoUpdate;
        h.visible = false; cam.near = proche || 0.25; cam.far = loin || f0; cam.updateProjectionMatrix(); renderer.render(scene, cam);
        for (nv = 0; nv < c.length; nv++) { vus[nv] = c[nv].visible; if (!c[nv].isLight && !contient(c[nv], h)) c[nv].visible = false; }
        k = cock.children; for (i = 0; i < k.length; i++) { vusP[i] = k[i].visible; k[i].visible = k[i] === h; } var ex = ext.visible; ext.visible = false;
        h.visible = true; scene.background = null; renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; scene.matrixWorldAutoUpdate = false; cam.near = 0.05; cam.far = 12; cam.updateProjectionMatrix();
        h.updateMatrixWorld(true); renderer.clearDepth(); renderer.render(scene, cam);
        for (i = 0; i < nv; i++) c[i].visible = vus[i]; for (i = 0; i < k.length; i++) k[i].visible = vusP[i]; h.visible = true; ext.visible = ex;
        scene.background = fond; renderer.autoClear = auto; renderer.shadowMap.autoUpdate = omb; scene.matrixWorldAutoUpdate = mw; cam.near = n0; cam.far = f0; cam.updateProjectionMatrix();
      },
      lumieres: function (b) { allume = b === undefined ? null : !!b; }, phares: function (b) { phares = b === undefined || b === null ? null : !!b; },
      unites: function (n) { if (hab) hab.unites(n); },
      livree: function (n) { K.livrer(n); return f.livrees[(n | 0) % f.livrees.length].nom; },
      fumeeVoltige: function (b) { veutFumee = !!b; },
      feu: function (m, force) { var k, tous = m === undefined || m === null || m === false || m === 'tous'; for (k = 0; k < K.moteurs.length; k++) if (tous || k === m) pyro.feux[k] = m === false || m === null ? 0 : force === undefined || force === true ? 1 : borne(nb(+force, 0), 0, 1); return pyro.feux; },
      fumeeMoteur: function (m, force) { if (m === false || m === null || m === undefined) { for (var k = 0; k < 4; k++) pyro.fumees[k] = 0; } else pyro.fumees[m] = force === undefined ? 1 : borne(nb(+force, 0), 0, 1); },
      etincelles: function (x, y, z, force) { if (etin.length < 8) etin.push({ x: x, y: y, z: z, f: force === undefined ? 1 : force }); },
      trainees: function (b) { traineesVoulues = b === undefined || b === null ? null : b === false ? { hautes: 0, saumons: 0 } : b === true ? { hautes: 1, saumons: 1 } : b; },
      givre: function (k) { givre = k === undefined || k === null ? null : borne(+k, 0, 1); },
      effetsAuto: function (b) { reglEffets = !!b; },
      deplacer: function (dx, dz) {
        function recule(p) { p.x -= dx; p.z -= dz; }
        recule(groupe.position);
        if (cock.parent !== groupe) recule(cock.position);
        if (fumee) recule(fumee.o.position);
        if (fumee && fumee.px !== undefined) { fumee.px -= dx; fumee.pz -= dz; }
        if (sillages) recule(sillages.o.position);
        if (avantX) recule(avantX);
      },
      moteurs: K.moteurs.length,
      stats: function () { var a = geo.index.count / 3 + K.V.nbTri(); return { triangles: a, pilote: geo.userData.vuPilote / 3, sommets: geo.attributes.position.count, os: S.os.length, habitacle: hab ? hab.triangles : 0, appels: ext.children.length }; },
      detruire: function () {
        if (groupe.parent) groupe.parent.remove(groupe); if (cock.parent) cock.parent.remove(cock); if (fumee && fumee.o.parent) fumee.o.parent.remove(fumee.o); if (sillages && sillages.o.parent) sillages.o.parent.remove(sillages.o); if (monde && monde.gabarit) monde.gabarit(0);
        jeter.forEach(function (j) { if (j && j.dispose) j.dispose(); }); S.sk.dispose(); gp.dispose();
        ['c', 'h', 'm'].forEach(function (k) { K.A.rendre(k); });
      }
    };
    if (monde && monde.charge) monde.charge('avion', K.A.T * K.A.T * 7.34);      // couleur, puis relief (deux octets par point) et matière deux fois plus petits, avec leurs réductions
    v.habitacle = hab; v.K = K; K.garde = garde; if (monde && monde.gabarit) monde.gabarit(max(abs(f.ombre[1]), abs(f.ombre[2]), sail.length ? abs(sail[0].x) : 0) * 1.12);
    maj({ regime: 0, train: 1, hauteur: 0 }, 0);
    return v;
  }
  function contient(a, o) { while (o) { if (o === a) return true; o = o.parent; } return false; }
  function pow2(x) { return x > 0 ? x * x : 0; }

  GG.sim.modeles = { creer: creer, FICHES: FICHES };
  Object.defineProperty(GG.sim.modeles, 'CATALOGUE', { get: function () { var c = {}, k; for (k in FICHES) c[k] = { nom: FICHES[k].nom, immat: FICHES[k].immat, livrees: FICHES[k].livrees.map(function (l) { return l.nom; }) }; return c; } });

  /* ============================================================ vignettes du menu */

  /*
   * vignette(id, livree, l, h, {THREE, renderer}) → Promise<dataURL> : l'avion en vol, de trois quarts, sur fond transparent.
   * Rendu dans une cible à part : le moteur prêté (facultatif) retrouve son état. Les demandes passent une par une ; sans moteur
   * prêté, un petit moteur commun est créé puis rendu à la machine quand il n'y a plus rien à dessiner.
   */
  var ATELIER = { file: Promise.resolve(), r: null, minuterie: 0 };
  function photo(THREE, r, id, livree, l, h, pose) {
    var sc = new THREE.Scene(), ciel = new THREE.Scene(), gs = new THREE.SphereGeometry(50, 24, 16), ms = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, vertexShader: 'varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying vec3 d; void main(){ vec3 n = normalize(d); float y = n.y; vec3 c = y > 0.0 ? mix(vec3(1.25, 1.3, 1.35), vec3(0.18, 0.42, 0.95), pow(y, 0.55)) : mix(vec3(0.75, 0.85, 0.95), vec3(0.10, 0.20, 0.27), pow(-y, 0.4)); c += vec3(9.0, 8.2, 7.0) * smoothstep(0.965, 0.99, dot(n, normalize(vec3(-0.55, 0.72, -0.42)))); gl_FragColor = vec4(c, 1.0); }' });
    ciel.add(new THREE.Mesh(gs, ms));
    var avant = { cible: r.getRenderTarget(), auto: r.autoClear, ton: r.toneMapping, omb: r.shadowMap.enabled, ct: r.getContextAttributes ? 0 : 0, alpha: r.getClearAlpha(), coul: r.getClearColor(new THREE.Color()) };
    var pm = new THREE.PMREMGenerator(r), env = pm.fromScene(ciel, 0, 0.1, 100), v = creer(id, { THREE: THREE, livree: livree, qualite: 'normale', sansCockpit: true });
    sc.environment = env.texture; sc.add(v.groupe, new THREE.HemisphereLight(0xcfe2ff, 0x6d7a78, 0.35)); var s = new THREE.DirectionalLight(0xfff0d8, 3.4); s.position.set(-5.5, 7.2, -4.2); sc.add(s);
    var e = { regime: 0.75, tours: 2300, train: v.id === 'pelican' || v.id === 'comete' || v.id === 'zenith' ? 0 : 1, hauteur: 900, vi: 70, vsol: 70, gouvernes: { aileron: 0.18, profondeur: 0.1, direction: 0 } }, i, k;
    v.lumieres(false); for (i = 0; i < 40; i++) v.maj(e, 0.3); v.lumieres(true);
    v.groupe.rotation.set(4 * RAD, 0, 15 * RAD, 'YXZ'); v.groupe.updateMatrixWorld(true);
    /* cadrage : on projette tous les sommets et on resserre */
    pose = pose || {}; var c = new THREE.PerspectiveCamera(20, l / h, 0.5, 900), az = nb(pose.azimut, -38) * RAD, el = nb(pose.elevation, 12) * RAD, dir = new THREE.Vector3(sin(az) * cos(el), sin(el), -cos(az) * cos(el)), but = new THREE.Vector3(), D = 60, P = new THREE.Vector3(), X = new THREE.Vector3(), Y = new THREE.Vector3(), p = v.exterieur.children[0].geometry.attributes.position, ty = Math.tan(10 * RAD), tx = ty * l / h, marge = 0.94;
    for (k = 0; k < 7; k++) {
      c.position.copy(but).addScaledVector(dir, D); c.lookAt(but); c.updateMatrixWorld(true); c.matrixWorldInverse.copy(c.matrixWorld).invert();
      var a0 = 9, a1 = -9, b0 = 9, b1 = -9; for (i = 0; i < p.count; i += 3) { P.fromBufferAttribute(p, i).applyMatrix4(v.groupe.matrixWorld).applyMatrix4(c.matrixWorldInverse); if (P.z > -0.1) continue; var u = P.x / -P.z / tx, w = P.y / -P.z / ty; a0 = min(a0, u); a1 = max(a1, u); b0 = min(b0, w); b1 = max(b1, w); }
      X.setFromMatrixColumn(c.matrixWorld, 0); Y.setFromMatrixColumn(c.matrixWorld, 1); but.addScaledVector(X, (a0 + a1) / 2 * tx * D).addScaledVector(Y, (b0 + b1) / 2 * ty * D); D *= max((a1 - a0) / 2, (b1 - b0) / 2) / marge;
    }
    c.position.copy(but).addScaledVector(dir, D); c.lookAt(but); c.near = D * 0.2; c.far = D * 4; c.updateProjectionMatrix();
    /* rendu en grande dynamique et anticrénelé, puis développement (courbe, sRGB, transparence) dans une cible 8 bits */
    var A = new THREE.WebGLRenderTarget(l, h, { type: THREE.HalfFloatType, samples: 4 }), B = new THREE.WebGLRenderTarget(l, h), gq = new THREE.PlaneGeometry(2, 2);
    var mq = new THREE.ShaderMaterial({ uniforms: { t: { value: A.texture }, toneMappingExposure: { value: 0.8 } }, depthTest: false, depthWrite: false, blending: THREE.NoBlending, vertexShader: 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: 'uniform sampler2D t; varying vec2 v;\n' + THREE.ShaderChunk.tonemapping_pars_fragment.replace('uniform float toneMappingExposure;', 'uniform float toneMappingExposure;') + '\nvoid main(){ vec4 c = texture2D(t, v); float a = clamp(c.a, 0.0, 1.0); vec3 k = ACESFilmicToneMapping(c.rgb / max(a, 0.004)); k = mix(pow(k, vec3(0.41666)) * 1.055 - 0.055, k * 12.92, vec3(lessThanEqual(k, vec3(0.0031308)))); gl_FragColor = vec4(k, a); }' });
    var ec = new THREE.Scene(), oc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), px = new Uint8Array(l * h * 4), T, im; ec.add(new THREE.Mesh(gq, mq)); ec.children[0].frustumCulled = false;
    try {
      r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = false; r.autoClear = true; r.setClearColor(0x000000, 0);
      r.setRenderTarget(A); r.clear(); r.render(sc, c); r.setRenderTarget(B); r.clear(); r.render(ec, oc); r.readRenderTargetPixels(B, 0, 0, l, h, px);
    } finally {
      r.setRenderTarget(avant.cible); r.toneMapping = avant.ton; r.shadowMap.enabled = avant.omb; r.autoClear = avant.auto; r.setClearColor(avant.coul, avant.alpha);
      v.detruire(); [A, B, gq, mq, gs, ms, env, pm].forEach(function (j) { j.dispose(); });
    }
    T = toile(l, h); im = T.ctx.createImageData(l, h); for (k = 0; k < h; k++) im.data.set(px.subarray((h - 1 - k) * l * 4, (h - k) * l * 4), k * l * 4); T.ctx.putImageData(im, 0, 0);
    var url = T.toDataURL('image/png'); T.width = T.height = 1; return url;
  }
  function vignette(id, livree, l, h, o) {
    o = o || {}; var THREE = o.THREE || root.THREE; l = max(16, Math.round(l || 480)); h = max(16, Math.round(h || 270));
    var p = ATELIER.file.then(function () {
      return new Promise(function (ok, non) {
        setTimeout(function () {
          try {
            var r = o.renderer; clearTimeout(ATELIER.minuterie);
            if (!r) { r = ATELIER.r = ATELIER.r || new THREE.WebGLRenderer({ alpha: true, antialias: false }); ATELIER.minuterie = setTimeout(function () { var q = ATELIER.r; ATELIER.r = null; if (q) { q.dispose(); if (q.forceContextLoss) q.forceContextLoss(); } }, 2500); }
            ok(photo(THREE, r, id, livree | 0, l, h, o.pose));
          } catch (err) { non(err); }
        }, 0);
      });
    });
    ATELIER.file = p.catch(function () {}); return p;
  }
  GG.sim.modeles.vignette = vignette;

  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.modeles;
})(typeof self !== 'undefined' ? self : globalThis);
