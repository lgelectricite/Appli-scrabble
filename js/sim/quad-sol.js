/*
 * GGgames — Crampons (quads et buggys) : le sol (pur calcul, sans DOM ni WebGL, testé dans Node). Cahier : docs/JEU-QUAD.md, § 3 et 4.
 *
 *   GG.sim.quadSol.NATURES[n], .N {calcaire:0, …}, .ESSENCES[n]
 *   GG.sim.quadSol.essai({hauteur(x, z), nature:n|function(x, z), humidite, objets, troncs, murs, eau, courant, creusable}) → S
 *                                                    un sol fabriqué, pour les essais de conduite ; même visage que le vrai
 *
 *   S.sonde(x, z, o) → o {h, t, m, tasse, objet}     dessus du sol et des objets
 *   S.creuser(x, z, rayon, profondeur) → m           une ornière : ce qui a vraiment été creusé
 *
 * Unités : mètres, secondes, newtons ; angles des objets en degrés (cap : 0 = nord = −z, 90 = est = +x).
 *
 * Les constantes de terre suivent Bekker et Wong (enfoncement p = kz·z^n) et Janosi et Hanamoto (traction F = (A·c + N·tan φ)·(1 − e^(−j/K))) ;
 * celles des sols durs sont des frottements de pneu à crampons, basse pression.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var RAD = Math.PI / 180;
  var floor = Math.floor, abs = Math.abs, sqrt = Math.sqrt, sin = Math.sin, cos = Math.cos, max = Math.max, min = Math.min;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* ================================================================== 1. natures du sol (réglées par la physique) */
  /*
   * dur      : le pneu s'y déforme seul ; sinon la terre cède aussi
   * mu, muG  : frottement du pneu, au mieux puis en glissant (sol dur) ; sur sol meuble, muG n'est que le rapport entre glisser et tenir
   * mouille  : ce qu'il en reste sous la pluie
   * c, phi   : cohésion (kPa) et angle de frottement (degrés) ; K : déplacement (m) qui mobilise la terre
   * kz, n    : enfoncement, p (kPa) = kz·z^n ; fond : épaisseur de la couche molle (m)
   * roule    : résistance propre au roulement, en plus de l'enfoncement
   * creuse   : 0..1, facilité à s'ornièrer ; poussiere, eclat : 0..1, ce qui vole (sec, mouillé)
   */
  var NATURES = [
    /*  0 */ { id: 'calcaire', nom: 'Roche claire', dur: true, mu: 0.92, muG: 0.74, mouille: 0.68, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.022, creuse: 0, poussiere: 0.10, eclat: 0, couleur: [186, 180, 168], son: 'roche' },
    /*  1 */ { id: 'rhyolite', nom: 'Roche rouge', dur: true, mu: 0.98, muG: 0.82, mouille: 0.82, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.022, creuse: 0, poussiere: 0.12, eclat: 0, couleur: [150, 92, 74], son: 'roche' },
    /*  2 */ { id: 'pierrier', nom: 'Pierrier', dur: true, mu: 0.62, muG: 0.54, mouille: 0.90, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.055, creuse: 0.10, poussiere: 0.22, eclat: 0.05, couleur: [168, 160, 148], son: 'cailloux' },
    /*  3 */ { id: 'gravier', nom: 'Piste empierrée', dur: true, mu: 0.68, muG: 0.58, mouille: 0.92, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.034, creuse: 0.08, poussiere: 0.60, eclat: 0.10, couleur: [176, 162, 138], son: 'gravier' },
    /*  4 */ { id: 'galets', nom: 'Galets', dur: true, mu: 0.58, muG: 0.48, mouille: 0.72, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.060, creuse: 0.12, poussiere: 0.06, eclat: 0.10, couleur: [158, 156, 148], son: 'cailloux' },
    /*  5 */ { id: 'sable', nom: 'Sable', dur: false, mu: 0.55, muG: 0.90, mouille: 1.10, c: 1.0, phi: 30, K: 0.018, kz: 1500, n: 1.10, fond: 0.30, roule: 0.040, creuse: 0.85, poussiere: 0.55, eclat: 0.20, couleur: [196, 180, 148], son: 'sable' },
    /*  6 */ { id: 'terre', nom: 'Terre tassée', dur: false, mu: 0.70, muG: 0.86, mouille: 0.68, c: 5.0, phi: 31, K: 0.012, kz: 7000, n: 0.90, fond: 0.15, roule: 0.028, creuse: 0.20, poussiere: 1.00, eclat: 0.45, couleur: [150, 118, 88], son: 'terre' },
    /*  7 */ { id: 'herbe', nom: 'Herbe', dur: false, mu: 0.62, muG: 0.80, mouille: 0.62, c: 6.0, phi: 27, K: 0.015, kz: 3200, n: 0.80, fond: 0.15, roule: 0.040, creuse: 0.30, poussiere: 0.18, eclat: 0.35, couleur: [112, 112, 66], son: 'herbe' },
    /*  8 */ { id: 'litiere', nom: 'Sous-bois', dur: false, mu: 0.58, muG: 0.82, mouille: 0.74, c: 2.5, phi: 28, K: 0.020, kz: 2600, n: 0.90, fond: 0.12, roule: 0.044, creuse: 0.35, poussiere: 0.20, eclat: 0.25, couleur: [104, 80, 58], son: 'feuilles' },
    /*  9 */ { id: 'boue', nom: 'Boue', dur: false, mu: 0.26, muG: 0.85, mouille: 0.90, c: 3.0, phi: 8, K: 0.025, kz: 260, n: 0.60, fond: 0.35, roule: 0.060, creuse: 1.00, poussiere: 0, eclat: 1.00, couleur: [92, 70, 52], son: 'boue' },
    /* 10 */ { id: 'goudron', nom: 'Goudron', dur: true, mu: 0.86, muG: 0.70, mouille: 0.75, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.024, creuse: 0, poussiere: 0.04, eclat: 0, couleur: [92, 92, 94], son: 'goudron' },
    /* 11 */ { id: 'pierre', nom: 'Pierre taillée', dur: true, mu: 0.80, muG: 0.68, mouille: 0.70, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.022, creuse: 0, poussiere: 0.08, eclat: 0, couleur: [172, 164, 148], son: 'roche' },
    /* 12 */ { id: 'bois', nom: 'Bois', dur: true, mu: 0.62, muG: 0.50, mouille: 0.52, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.024, creuse: 0, poussiere: 0.02, eclat: 0, couleur: [122, 92, 62], son: 'bois' },
    /* 13 */ { id: 'labour', nom: 'Terre meuble', dur: false, mu: 0.60, muG: 0.88, mouille: 0.60, c: 3.0, phi: 29, K: 0.022, kz: 1300, n: 0.80, fond: 0.25, roule: 0.045, creuse: 0.70, poussiere: 0.70, eclat: 0.70, couleur: [138, 84, 58], son: 'terre' }
  ];
  var N = {};
  NATURES.forEach(function (n, i) { N[n.id] = i; });

  /* ================================================================== 2. essences */
  /* tronc : rayon du tronc en part de la hauteur (0 : un buisson, que l'on traverse) */
  var ESSENCES = [
    { id: 'rien', tronc: 0 }, { id: 'pin', tronc: 0.016 }, { id: 'pinMaritime', tronc: 0.018 }, { id: 'cheneVert', tronc: 0.024 },
    { id: 'cheneBlanc', tronc: 0.020 }, { id: 'olivier', tronc: 0.045 }, { id: 'cypres', tronc: 0.016 }, { id: 'peuplier', tronc: 0.015 },
    { id: 'arbousier', tronc: 0 }, { id: 'ciste', tronc: 0 }, { id: 'genet', tronc: 0 }, { id: 'buis', tronc: 0 }, { id: 'herbes', tronc: 0 }, { id: 'roseau', tronc: 0 }
  ];

  /* ================================================================== 3. objets : roches, rondins, marches, planches */
  /*
   * {id, genre, x, y (pied), z, cap (degrés), a, b, c, forme, nature}
   *   bloc    boîte : a largeur, b hauteur, c longueur          rondin  cylindre couché : a longueur, b rayon
   *   dome    demi-ellipsoïde : a × b × c                       rampe   monte vers son avant (−z local) : a largeur, b hauteur, c longueur
   *   forme   roche réelle : formes[forme] = {n, h: Uint8Array n × n (0 : hors de la roche, 255 : sommet)}, étirée à a × b × c
   */
  function prepareObjet(o) {
    var t = (o.cap || 0) * RAD;
    o._s = sin(t); o._c = cos(t);
    o.a = o.a || 1; o.b = o.b || 0.3; o.c = o.c || o.a;
    if (o.genre === 'rondin') o._r = sqrt(o.a * o.a / 4 + o.b * o.b);
    else o._r = sqrt(o.a * o.a + o.c * o.c) / 2;
    o._haut = o.y + (o.genre === 'rondin' ? 2 * o.b : o.b);
    if (o.nature === undefined) o.nature = o.genre === 'rondin' ? N.bois : N.calcaire;
    return o;
  }
  /* hauteur du dessus de l'objet à la verticale de (x, z), ou −1e9 */
  function dessus(o, x, z, formes) {
    var dx = x - o.x, dz = z - o.z;
    if (dx * dx + dz * dz > o._r * o._r) return -1e9;
    var u = dx * o._c + dz * o._s, v = -dx * o._s + dz * o._c, p, q, r;      /* u : vers sa droite, v : vers son arrière */
    if (o.genre === 'rondin') {
      if (abs(u) > o.a / 2 || abs(v) > o.b) return -1e9;
      return o.y + o.b + sqrt(o.b * o.b - v * v);
    }
    p = u / o.a; q = v / o.c;
    if (o.genre === 'dome') { r = 4 * (p * p + q * q); return r >= 1 ? -1e9 : o.y + o.b * sqrt(1 - r); }
    if (abs(p) > 0.5 || abs(q) > 0.5) return -1e9;
    if (o.genre === 'rampe') return o.y + o.b * (0.5 - q);
    if (o.genre === 'forme') {
      var f = formes && formes[o.forme];
      if (!f) { r = 4 * (p * p + q * q); return r >= 1 ? -1e9 : o.y + o.b * sqrt(1 - r); }
      var gx = (p + 0.5) * (f.n - 1), gz = (q + 0.5) * (f.n - 1), i = min(f.n - 2, floor(gx)), j = min(f.n - 2, floor(gz)), k = j * f.n + i;
      gx -= i; gz -= j;
      var e = (f.h[k] * (1 - gx) + f.h[k + 1] * gx) * (1 - gz) + (f.h[k + f.n] * (1 - gx) + f.h[k + f.n + 1] * gx) * gz;
      return e < 4 ? -1e9 : o.y + o.b * e / 255;
    }
    return o.y + o.b;                                                        /* bloc */
  }

  /* un casier dense, centré sur (cx, cz) : quels objets couvrent cette case ? Rien n'est créé à la lecture */
  function Casier(pas, n, cx, cz) {
    this.pas = pas; this.n = n; this.i0 = floor((cx || 0) / pas) - (n >> 1); this.j0 = floor((cz || 0) / pas) - (n >> 1);
    this.cases = new Array(n * n); this.objets = [];
  }
  Casier.prototype.chaque = function (o, f) {
    var p = this.pas, n = this.n, a0 = max(0, floor((o.x - o._r) / p) - this.i0), a1 = min(n - 1, floor((o.x + o._r) / p) - this.i0),
      b0 = max(0, floor((o.z - o._r) / p) - this.j0), b1 = min(n - 1, floor((o.z + o._r) / p) - this.j0), a, b;
    for (b = b0; b <= b1; b++) for (a = a0; a <= a1; a++) f.call(this, b * n + a);
  };
  Casier.prototype.poser = function (o, i) { this.chaque(o, function (k) { (this.cases[k] || (this.cases[k] = [])).push(i); }); };
  Casier.prototype.oter = function (o, i) {
    this.chaque(o, function (k) { var l = this.cases[k], q = l ? l.indexOf(i) : -1; if (q >= 0) l.splice(q, 1); });
  };
  Casier.prototype.en = function (x, z) {
    var a = floor(x / this.pas) - this.i0, b = floor(z / this.pas) - this.j0;
    return a < 0 || b < 0 || a >= this.n || b >= this.n ? undefined : this.cases[b * this.n + a];
  };

  /* ================================================================== 4. ornières : une épaisseur ajoutée au sol, au pas de 12,5 cm */
  var PAS = 0.125;
  /* n × n points autour de (cx, cz) ; au-delà, le sol reste intact */
  function Ornieres(n, cx, cz) {
    this.n = n; this.i0 = floor((cx || 0) / PAS) - (n >> 1); this.j0 = floor((cz || 0) / PAS) - (n >> 1);
    this.d = new Float32Array(n * n); this.t = new Float32Array(n * n);
  }
  Ornieres.prototype.interpole = function (x, z, tasse) {
    var gx = x / PAS - this.i0, gz = z / PAS - this.j0, i = floor(gx), j = floor(gz), n = this.n, q = tasse ? this.t : this.d, k = j * n + i;
    if (i < 0 || j < 0 || i >= n - 1 || j >= n - 1) return 0;
    gx -= i; gz -= j;
    return (q[k] * (1 - gx) + q[k + 1] * gx) * (1 - gz) + (q[k + n] * (1 - gx) + q[k + n + 1] * gx) * gz;
  };
  /*
   * Creuse sous (x, z), au plus jusqu'à « fond » mètres sous le sol d'origine, et pousse un bourrelet autour. Rend la profondeur gagnée au centre.
   * Le noyau est plat sous la bande de roulement, puis remonte sur un point : le fond d'une ornière est plat, ses bords sont raides.
   */
  Ornieres.prototype.creuser = function (x, z, rayon, prof, fond) {
    var avant = this.interpole(x, z, false), n = this.n, gx = x / PAS - this.i0, gz = z / PAS - this.j0, r = rayon / PAS, p = r * 1.85,
      i0 = max(0, Math.ceil(gx - p)), i1 = min(n - 1, floor(gx + p)), j0 = max(0, Math.ceil(gz - p)), j1 = min(n - 1, floor(gz + p)), i, j, k, d, w;
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
      d = sqrt((i - gx) * (i - gx) + (j - gz) * (j - gz)) / r;
      if (d > 1.85) continue;
      k = j * n + i;
      if (d < 1.25) {
        w = d < 0.75 ? 1 : (1.25 - d) * 2;
        this.d[k] = max(-fond, this.d[k] - prof * w);
        this.t[k] = min(1, this.t[k] + w * prof * 8);
      } else if (this.t[k] < 0.05) this.d[k] = min(0.10, this.d[k] + prof * 0.16 * sin((d - 1.25) / 0.6 * Math.PI));
    }
    return max(0, avant - this.interpole(x, z, false));
  };

  /* ================================================================== 5. le sol d'essai */
  function essai(o) {
    o = o || {};
    var fh = o.hauteur || function () { return 0; };
    var fn = typeof o.nature === 'function' ? o.nature : null, n0 = fn ? 0 : o.nature === undefined ? N.terre : o.nature;
    var orn = null, cas = new Casier(2, 512, 0, 0), objets = cas.objets, humide = o.humidite || 0;
    var troncs = o.troncs || [], murs = o.murs || [], suite = 1, creusable = o.creusable !== false, tmp = { h: 0, t: 0, m: 0, tasse: 0, objet: -1 };

    var S = {
      x0: -1000, z0: -1000, cote: 2000, objets: objets, pistes: [], lieux: [], departs: [], fenetre: null, humidite: humide,
      dedans: function () { return true; },
      base: function (x, z) { return fh(x, z); },
      sonde: function (x, z, r) {
        r.h = fh(x, z); r.t = fn ? fn(x, z) : n0; r.m = humide; r.tasse = 0; r.objet = -1;
        if (orn) { r.h += orn.interpole(x, z, false); r.tasse = orn.interpole(x, z, true); }
        var l = cas.en(x, z), i, h;
        if (l) for (i = 0; i < l.length; i++) {
          h = dessus(objets[l[i]], x, z, S.formes);
          if (h > r.h) { r.h = h; r.t = objets[l[i]].nature; r.objet = objets[l[i]].id; r.tasse = 0; }
        }
        return r;
      },
      hauteur: function (x, z) { return S.sonde(x, z, tmp).h; },
      normale: function (x, z, pas, n) {
        var e = pas || 0.5, gx = (S.hauteur(x + e, z) - S.hauteur(x - e, z)) / (2 * e), gz = (S.hauteur(x, z + e) - S.hauteur(x, z - e)) / (2 * e),
          l = 1 / sqrt(1 + gx * gx + gz * gz);
        n.x = -gx * l; n.y = l; n.z = -gz * l;
        return n;
      },
      eau: function (x, z) { return typeof o.eau === 'function' ? o.eau(x, z) : typeof o.eau === 'number' ? o.eau : -1e9; },
      courant: function (x, z, v) { v.x = o.courant ? o.courant.x : 0; v.z = o.courant ? o.courant.z : 0; return v; },
      creuser: function (x, z, rayon, prof) {
        var t = fn ? fn(x, z) : n0, f = NATURES[t];
        if (!creusable || !(prof > 0) || f.fond <= 0) return 0;
        if (!orn) orn = new Ornieres(1024, x, z);                                 /* 128 m autour du premier coup de roue */
        return orn.creuser(x, z, rayon, prof, f.fond);
      },
      troncs: function (x, z, r, liste) {
        var i, k = 0, t;
        for (i = 0; i < troncs.length; i++) {
          t = troncs[i];
          if ((t.x - x) * (t.x - x) + (t.z - z) * (t.z - z) < (r + t.r) * (r + t.r)) liste[k++] = t;
        }
        return k;
      },
      murs: function (x, z, r, liste) {
        var i, k = 0, m, d;
        for (i = 0; i < murs.length; i++) {
          m = murs[i]; d = r + sqrt(m.l * m.l + m.L * m.L) / 2;
          if ((m.x - x) * (m.x - x) + (m.z - z) * (m.z - z) < d * d) liste[k++] = m;
        }
        return k;
      },
      poser: function (b) {
        if (b.y === undefined) b.y = fh(b.x, b.z);
        prepareObjet(b);
        b.id = suite++;
        objets.push(b); cas.poser(b, objets.length - 1);
        return b.id;
      },
      oter: function (id) {
        for (var i = 0; i < objets.length; i++) if (objets[i].id === id) { cas.oter(objets[i], i); objets[i]._r = 0; }
      },
      formes: o.formes || null,
      profondeur: function (x, z) { return orn ? -orn.interpole(x, z, false) : 0; }         /* profondeur de l'ornière : pour les essais */
    };
    (o.objets || []).forEach(S.poser);
    return S;
  }

  var MOD = GG.sim.quadSol = GG.sim.quadSol || {};
  MOD.NATURES = NATURES; MOD.N = N; MOD.ESSENCES = ESSENCES;
  MOD.essai = essai;
  MOD._dessus = dessus; MOD._prepareObjet = prepareObjet; MOD._Casier = Casier; MOD._Ornieres = Ornieres; MOD._borne = borne;

  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof window !== 'undefined' ? window : globalThis);
