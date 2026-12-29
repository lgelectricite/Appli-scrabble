/*
 * GGgames — Crampons (quads et buggys) : le sol (pur calcul, sans DOM ni WebGL, testé dans Node). Cahier : docs/JEU-QUAD.md, § 3 et 4.
 *
 *   GG.sim.quadSol.NATURES[n], .N {calcaire:0, …}, .ESSENCES[n]
 *   GG.sim.quadSol.decoder({relief, sol, fin, id}, {surPart, graine}) → Promise<carte>  les paquets d’une carte, par tranches courtes ; fin, facultatif : relief à 50 cm, natures au mètre
 *   GG.sim.quadSol.creer(carte, {humidite, gras, objets, formes, degage, bourbiers, detail}) → S      gras 0..1 : l’eau y noie les crampons (une leçon) ; sans lui, elle ne leur retire presque rien
 *                                                    le vrai sol : le laser tous les 50 cm (au mètre sans « fin »), et le détail inventé au pas de 12,5 cm (parties 6 à 9) ; S.carte : la carte, à partager
 *   GG.sim.quadSol.essai({hauteur(x, z), nature:n|function(x, z), humidite, gras, objets, troncs, murs, ponts, eau, courant, creusable}) → S
 *                                                    un sol fabriqué, pour les essais de conduite ; même visage que le vrai
 *
 *   S.sonde(x, z, o, y) → o {h, t, m, tasse, objet}  dessus du sol et des objets ; y, facultatif : l’altitude de qui demande. Le tablier d’un pont ne compte que pour qui est dessus
 *   S.creuser(x, z, rayon, profondeur) → m           une ornière : ce qui a vraiment été creusé
 *   S.vase(x, z) → m   S.bourbiers                   épaisseur de la vase, du dessus d’origine au fond ferme (0 ailleurs) ; les mares voulues par la partie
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
    /*  0 */ { id: 'calcaire', nom: 'Roche claire', dur: true, mu: 0.98, muG: 0.80, pousse: 1.18, mouille: 0.68, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.022, creuse: 0, poussiere: 0.10, eclat: 0, couleur: [186, 180, 168], son: 'roche' },
    /*  1 */ { id: 'rhyolite', nom: 'Roche rouge', dur: true, mu: 1.02, muG: 0.86, pousse: 1.14, mouille: 0.82, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.022, creuse: 0, poussiere: 0.12, eclat: 0, couleur: [150, 92, 74], son: 'roche' },
    /*  2 */ { id: 'pierrier', nom: 'Pierrier', dur: true, mu: 0.62, muG: 0.54, pousse: 2.15, mouille: 0.90, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.055, creuse: 0.10, poussiere: 0.22, eclat: 0.05, couleur: [168, 160, 148], son: 'cailloux' },
    /*  3 */ { id: 'gravier', nom: 'Piste empierrée', dur: true, mu: 0.68, muG: 0.58, pousse: 2.06, mouille: 0.92, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.034, creuse: 0.08, poussiere: 0.60, eclat: 0.10, couleur: [176, 162, 138], son: 'gravier' },
    /*  4 */ { id: 'galets', nom: 'Galets', dur: true, mu: 0.58, muG: 0.48, pousse: 2.20, mouille: 0.72, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.060, creuse: 0.12, poussiere: 0.06, eclat: 0.10, couleur: [158, 156, 148], son: 'cailloux' },
    /*  5 */ { id: 'sable', nom: 'Sable', dur: false, mu: 0.55, muG: 0.90, pousse: 2.26, mouille: 1.10, c: 1.0, phi: 29, K: 0.018, kz: 1500, n: 1.10, fond: 0.38, roule: 0.040, creuse: 0.85, poussiere: 0.55, eclat: 0.20, couleur: [196, 180, 148], son: 'sable' },
    /*  6 */ { id: 'terre', nom: 'Terre tassée', dur: false, mu: 0.70, muG: 0.86, pousse: 2.20, mouille: 0.68, c: 3.5, phi: 27, K: 0.012, kz: 7000, n: 0.90, fond: 0.15, roule: 0.028, creuse: 0.20, poussiere: 1.00, eclat: 0.45, couleur: [150, 118, 88], son: 'terre' },
    /*  7 */ { id: 'herbe', nom: 'Herbe', dur: false, mu: 0.62, muG: 0.80, pousse: 2.43, mouille: 0.62, c: 4.0, phi: 24, K: 0.015, kz: 3200, n: 0.80, fond: 0.15, roule: 0.040, creuse: 0.30, poussiere: 0.18, eclat: 0.35, couleur: [112, 112, 66], son: 'herbe' },
    /*  8 */ { id: 'litiere', nom: 'Sous-bois', dur: false, mu: 0.66, muG: 0.85, pousse: 2.20, mouille: 0.74, c: 3.0, phi: 30, K: 0.015, kz: 2600, n: 0.90, fond: 0.12, roule: 0.044, creuse: 0.35, poussiere: 0.20, eclat: 0.25, couleur: [104, 80, 58], son: 'feuilles' },
    /*  9 */ { id: 'boue', nom: 'Boue', dur: false, mu: 0.26, muG: 0.85, pousse: 1.00, mouille: 0.90, c: 3.0, phi: 8, K: 0.025, kz: 70, n: 0.60, fond: 0.24, roule: 0.060, creuse: 1.00, poussiere: 0, eclat: 1.00, couleur: [92, 70, 52], son: 'boue' },
    /* 10 */ { id: 'goudron', nom: 'Goudron', dur: true, mu: 0.86, muG: 0.70, pousse: 1.08, mouille: 0.75, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.024, creuse: 0, poussiere: 0.04, eclat: 0, couleur: [92, 92, 94], son: 'goudron' },
    /* 11 */ { id: 'pierre', nom: 'Pierre taillée', dur: true, mu: 0.80, muG: 0.68, pousse: 1.23, mouille: 0.70, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.022, creuse: 0, poussiere: 0.08, eclat: 0, couleur: [172, 164, 148], son: 'roche' },
    /* 12 */ { id: 'bois', nom: 'Bois', dur: true, mu: 0.62, muG: 0.50, pousse: 1.46, mouille: 0.52, c: 0, phi: 0, K: 0, kz: 0, n: 1, fond: 0, roule: 0.024, creuse: 0, poussiere: 0.02, eclat: 0, couleur: [122, 92, 62], son: 'bois' },
    /* 13 */ { id: 'labour', nom: 'Terre meuble', dur: false, mu: 0.60, muG: 0.88, pousse: 2.33, mouille: 0.60, c: 2.5, phi: 26, K: 0.022, kz: 1300, n: 0.80, fond: 0.25, roule: 0.045, creuse: 0.70, poussiere: 0.70, eclat: 0.70, couleur: [138, 84, 58], son: 'terre' }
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
    var ponts = (o.ponts || []).map(batirPont), troncs = o.troncs || [], murs = ponts.reduce(function (l, p) { return l.concat(p.murs); }, o.murs || []), suite = 1, creusable = o.creusable !== false, tmp = { h: 0, t: 0, m: 0, tasse: 0, objet: -1 };

    var S = {
      x0: -1000, z0: -1000, cote: 2000, objets: objets, pistes: [], lieux: [], departs: [], ponts: ponts, fenetre: null, humidite: humide, gras: o.gras || 0,
      dedans: function () { return true; },
      base: function (x, z) { return fh(x, z); },
      sonde: function (x, z, r, y) {
        r.h = fh(x, z); r.t = fn ? fn(x, z) : n0; r.m = humide; r.tasse = 0; r.objet = -1;
        if (orn) { r.h += orn.interpole(x, z, false); r.tasse = orn.interpole(x, z, true); }
        var l = cas.en(x, z), i, h;
        if (l) for (i = 0; i < l.length; i++) {
          h = y < objets[l[i]].y - 0.6 ? -1e9 : dessus(objets[l[i]], x, z, S.formes);
          if (h > r.h) { r.h = h; r.t = objets[l[i]].nature; r.objet = objets[l[i]].id; r.tasse = 0; }
        }
        if (ponts.length && y > -1e8 && (h = surPont(ponts, x, z, y)) > r.h) { r.h = h; r.t = N.goudron; r.objet = -1; r.tasse = 0; }
        return r;
      },
      hauteur: function (x, z, y) { return S.sonde(x, z, tmp, y).h; },
      normale: function (x, z, pas, n, y) {
        var e = pas || 0.5, gx = (S.hauteur(x + e, z, y) - S.hauteur(x - e, z, y)) / (2 * e), gz = (S.hauteur(x, z + e, y) - S.hauteur(x, z - e, y)) / (2 * e),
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
        return orn.creuser(x, z, rayon, prof, S.vase(x, z) || f.fond);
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
      vase: function (x, z) { return (fn ? fn(x, z) : n0) === N.boue ? o.vase || NATURES[N.boue].fond : 0; }, bourbiers: [],
      profondeur: function (x, z) { return orn ? -orn.interpole(x, z, false) : 0; }         /* profondeur de l'ornière */
    };
    (o.objets || []).forEach(S.poser);
    return S;
  }

  /* ================================================================== 5 bis. les ponts */
  /*
   * Un pont : sa chaussée, une droite de (x1, y1, z1) à (x2, y2, z2) que S.sonde ne connaît que si on lui dit d'où l'on regarde (y), et des boîtes de S.murs (pont : true) : piles et
   * becs, culées, parapets. OUVRAGES : les deux vrais ponts de l'Estéron, relevés au laser et sur la photo à 20 cm ; quad-ponts.js, qui les dessine, a les mêmes nombres (un
   * essai compare). Piles : milieu, en mètres depuis le premier bout ; culées : leur face côté rivière ; biais : avance le long du pont par mètre vers la droite. Un pont
   * inconnu reçoit des poutres, et une pile tous les trente-cinq mètres. Plus large que douze mètres, il a deux trottoirs et un séparateur : les bandes _m, de d à d, plus hautes de BORDURE.
   */
  var BORDURE = 0.12;
  var OUVRAGES = [
    { nom: /charles/i, arcs: true, piles: [37.6, 56.4, 73.6], culees: [20.2, 89.6], biais: 0, epais: 2.8, sous: 3.75, becs: [3.2, 7.5, 3.4, 6.0], parapet: 0.55 },
    { nom: /nuc/i, arcs: false, piles: [39.65, 89.9], culees: [1.8, 126.4], biais: -0.135, epais: 1.8, sous: 2.5, becs: [1.3, 0, 1.7, 0], parapet: 1.08 }
  ];
  function batirPont(p) {
    var dx = p.x2 - p.x1, dz = p.z2 - p.z1, l = sqrt(dx * dx + dz * dz) || 1, ux = dx / l, uz = dz / l, w = (p.largeur || 6) / 2, o = null, i, c, n, B = [], bas = min(p.y1, p.y2) - 14, b,
      P = { nom: p.nom || '', x1: p.x1, z1: p.z1, y1: p.y1, x2: p.x2, z2: p.z2, y2: p.y2, largeur: 2 * w, murs: B, _l: l, _w: w, _ux: ux, _uz: uz, _x: (p.x1 + p.x2) / 2, _z: (p.z1 + p.z2) / 2, _r: (l / 2 + w) * (l / 2 + w), _a: null, _b: null, _m: null };
    for (i = 0; i < OUVRAGES.length; i++) if (OUVRAGES[i].nom.test(P.nom)) o = OUVRAGES[i];
    if (!o) { o = { arcs: false, piles: [], culees: [1.5, l - 1.5], biais: 0, epais: 1.8, sous: 2.5, becs: [1.3, 0, 1.7, 0], parapet: 1.08 }; n = ceil(l / 35); for (i = 1; i < n; i++) o.piles.push(l * i / n); }
    if (!o.arcs && w > 6) P._m = new Float64Array([-w, -7.45, -0.10, 1.25, w - 4.75, w]);
    function haut(t) { return p.y1 + (p.y2 - p.y1) * borne(t / l, 0, 1); }
    /* milieu (t le long, d à droite), large en travers, long, altitudes ; air : pas de pied au sol */
    function boite(t, d, large, long, y0, y1, biais, air) { B.push({ x: p.x1 + ux * t - uz * d, z: p.z1 + uz * t + ux * d, cap: (Math.atan2(ux, -uz) - Math.atan(biais)) / RAD, l: large, L: long, y0: y0, y1: y1, pont: true, air: !!air }); }
    b = o.becs;
    for (i = 0; i < o.piles.length; i++) {
      c = o.piles[i];
      if (o.arcs) {
        boite(c, 0, 2 * w, o.epais, bas, haut(c) - o.sous, 0); boite(c, -w - b[0] * 0.4, b[0] * 0.8, o.epais * 0.72, bas, haut(c) - b[1], 0); boite(c, w + b[2] * 0.4, b[2] * 0.8, o.epais * 0.72, bas, haut(c) - b[3], 0);
      } else boite(c + o.biais * (b[2] - b[0]) / 2, (b[2] - b[0]) / 2, 2 * w + b[0] + b[2], o.epais, bas, haut(c) - o.sous, o.biais);
    }
    if (o.arcs) { boite(o.culees[0] / 2, 0, 2 * w, o.culees[0], bas, haut(0) - 0.7, 0); boite((o.culees[1] + l) / 2, 0, 2 * w, l - o.culees[1], bas, haut(l) - 0.7, 0); }
    else { boite(o.culees[0] - 1.1, 0, 2 * w, 2.2, bas, haut(0) - 0.5, 0); boite(o.culees[1] + 1.1, 0, 2 * w, 2.2, bas, haut(l) - 0.5, 0); }
    /* parapets ; sur un pont large, la glissière et la rambarde du trottoir de droite. Par travées de vingt mètres au plus : elles suivent la pente */
    n = ceil(l / 20); b = o.arcs ? [-w + 0.17, w - 0.17] : w > 6 ? [-w + 0.12, w - 4.85, w - 1.55] : [-w + 0.12, w - 0.12];
    b.forEach(function (d) { for (var i = 0; i < n; i++) { var a = haut(l * i / n), e = haut(l * (i + 1) / n); boite(l * (i + 0.5) / n, d, o.arcs ? 0.36 : 0.14, l / n, min(a, e) - 0.3, max(a, e) + o.parapet, 0, true); } });
    return P;
  }
  /* le dessus de la chaussée sous (x, z), en mètres du monde, pour qui est à l'altitude y ; −1e9 s'il n'y a pas de pont ici, ou s'il passe plus de 60 cm au-dessus de lui */
  function surPont(ponts, x, z, y) {
    var k, p, dx, dz, t, d, h, i, e;
    for (k = 0; k < ponts.length; k++) {
      p = ponts[k]; dx = x - p._x; dz = z - p._z; if (dx * dx + dz * dz > p._r) continue;
      dx = x - p.x1; dz = z - p.z1; t = dx * p._ux + dz * p._uz; d = dz * p._ux - dx * p._uz;
      if (t < 0 || t > p._l || d > p._w || d < -p._w) continue;
      h = p.y1 + (p.y2 - p.y1) * t / p._l; if (y < h - 0.6) continue;
      /* trottoirs et séparateur : un bord franc, quatre centimètres de chanfrein ; aux deux bouts du pont, une rampe d'un mètre vingt */
      if (p._m) for (i = 0; i < 6; i += 2) { e = min(d - p._m[i], p._m[i + 1] - d); if (e > 0) { h += BORDURE * min(1, e * 25) * min(1, min(t, p._l - t) / 1.2); break; } }
      /* aux deux bouts, la chaussée rejoint en quatre mètres le vrai sol de la culée, relevé en neuf points d'un bord à l'autre : aucune marche */
      if (p._a && (t < 4 || t > p._l - 4)) {
        d = (d / p._w + 1) * 4; i = d > 7 ? 7 : floor(d); d -= i;
        if (t < 4) { t = 1 - t / 4; t *= t * (3 - 2 * t); h += (p._a[i] * (1 - d) + p._a[i + 1] * d) * t; } else { t = 1 - (p._l - t) / 4; t *= t * (3 - 2 * t); h += (p._b[i] * (1 - d) + p._b[i + 1] * d) * t; }
      }
      return h;
    }
    return -1e9;
  }
  /* à moins de r mètres de l'emprise d'un pont ? */
  function presPont(ponts, x, z, r) {
    var k, p, dx, dz, t, d;
    for (k = 0; k < ponts.length; k++) { p = ponts[k]; dx = x - p.x1; dz = z - p.z1; t = dx * p._ux + dz * p._uz; d = dz * p._ux - dx * p._uz; if (t > -r && t < p._l + r && d < p._w + r && d > -p._w - r) return true; }
    return false;
  }

  /* ================================================================== 6. hasard figé : une table de tirages, des carreaux de matière */
  /*
   * Le laser donne un point par mètre ; tout ce qui est plus fin est inventé ici, au pas de 12,5 cm. Les motifs (réseaux de fractures, semis de
   * pierres, bruits) sont dessinés une fois pour toutes au chargement, sur des carreaux de 64 × 64 m qui se referment sur eux-mêmes ; chaque région
   * du terrain (46 m) les lit à un autre endroit, l'œil ne les voit donc jamais se répéter. Le terrain les module ensuite (amplitude, comblement, calibre, pente).
   * Un point = quelques lectures aux mêmes indices : la fenêtre et le point isolé donnent forcément la même hauteur, au bit près.
   */
  var imul = Math.imul, ceil = Math.ceil, LC = 512, MC = 511, NC2 = LC * LC;
  var K1 = 0x9E3779B1 | 0, K2 = 0x85EBCA77 | 0, K3 = 0xC2B2AE3D | 0;
  var QU = 1 / 32767, HU = 1 / 8192, DU = 1 / 1024, EU = 1 / 2048;           /* unités des tables : bruit, hauteur (m), distance (m), hauteur des petites pierres (m) */

  /* rang 0..65535 dans la table des tirages, d'après deux entiers et un sel */
  function rang(a, b, sel) {
    var h = (imul(a, K1) + imul(b, K2) + sel) | 0;
    h = imul(h ^ (h >>> 15), K3);
    return h >>> 16;
  }
  function suiteHasard(graine) {
    var a = graine | 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      var t = imul(a ^ (a >>> 15), 1 | a);
      t = (t + imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function lisse(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function serrer(F, k) {
    var q = new Int16Array(F.length), i, v;
    for (i = 0; i < q.length; i++) { v = Math.round(F[i] * k); q[i] = v > 32767 ? 32767 : v < -32768 ? -32768 : v; }
    return q;
  }

  /* bruit de gradient sans couture : « onde » points d'une bosse à l'autre (4 = 50 cm), entre −1 et 1 */
  function carreauBruit(onde, hasard) {
    var n = LC / onde, q = new Float32Array(NC2), gx = new Float32Array(n * n), gz = new Float32Array(n * n), f = new Float64Array(onde), g = new Float64Array(onde), i, j, k, a, b, c, d, e, u, v, s, t, m = 0;
    for (k = 0; k < n * n; k++) { a = hasard() * 2 * Math.PI; gx[k] = cos(a); gz[k] = sin(a); }
    for (k = 0; k < onde; k++) { t = (k + 0.5) / onde; f[k] = t; g[k] = t * t * t * (t * (t * 6 - 15) + 10); }
    for (j = 0; j < LC; j++) {
      b = floor(j / onde); v = f[j % onde]; t = g[j % onde]; c = b * n; d = ((b + 1) % n) * n;
      for (i = 0; i < LC; i++) {
        a = floor(i / onde); e = (a + 1) % n; u = f[i % onde]; s = g[i % onde];
        k = (gx[c + a] * u + gz[c + a] * v) * (1 - s) + (gx[c + e] * (u - 1) + gz[c + e] * v) * s;
        k = k * (1 - t) + ((gx[d + a] * u + gz[d + a] * (v - 1)) * (1 - s) + (gx[d + e] * (u - 1) + gz[d + e] * (v - 1)) * s) * t;
        q[j * LC + i] = k;
        if (k > m) m = k; else if (-k > m) m = -k;
      }
    }
    for (k = 0; k < NC2; k++) q[k] /= m;
    return q;
  }

  /*
   * Réseau de fractures sur le tore : chaque famille pousse ses diaclases dans sa direction, qui s'arrêtent sur celles d'avant (comme dans la vraie
   * roche) ; les morceaux entre elles deviennent des dalles, chacune avec sa hauteur et son inclinaison.
   *   familles [{cap (degrés), ecart (m), long:[m, m], ouvre:[m, m], sinue (rad), tremble (rad)}] ; saut, penche : hauteur (m) et pente des dalles ; rond : coins usés
   * → une fonction qui trace le tiers « part » de la famille q (pour rendre la main entre deux), et .finir() → D, la distance au bord de la fissure
   */
  function fractures(hasard, bruit, fin, o) {
    var D = new Float32Array(NC2).fill(1), occ = new Int16Array(NC2), fam = [0], nf = 0, tx = new Float32Array(4096), tz = new Float32Array(4096), bouts = [false, false];
    function tracerFamille(q, part) {
      var f = o.familles[q], A = f.cap * RAD, n = floor(64 * 64 / (f.ecart * (f.long[0] + f.long[1]) / 2) * 1.9), fin1 = floor(n * (part + 1) / 3), essais, x, z, L, l, sens, a, i, k, t, m, u, v, px, pz, bx, bz, ox, oz, libre, ouv, tt, moitie, w, i0, i1;
      for (essais = floor(n * part / 3); essais < fin1; essais++) {
        x = hasard() * LC; z = hasard() * LC; L = (f.long[0] + (f.long[1] - f.long[0]) * hasard()) * 8; ouv = hasard(); ouv = f.ouvre[0] + (f.ouvre[1] - f.ouvre[0]) * ouv * ouv;
        /* pas trop près d'une sœur : on regarde en travers */
        libre = true; m = floor(f.ecart * 8 * (0.45 + 0.35 * hasard())); u = cos(A); v = sin(A);
        for (t = -m; t <= m && libre; t++) { k = occ[((floor(z + v * t) & MC) << 9) | (floor(x + u * t) & MC)]; if (k && fam[k] === q) libre = false; }
        if (!libre || occ[((floor(z) & MC) << 9) | (floor(x) & MC)]) continue;
        nf++; fam[nf] = q; tt = 0; moitie = 0; w = hasard() * 512; bouts[0] = bouts[1] = false;
        /* elle pousse des deux côtés, en ondulant, jusqu'à une autre ou jusqu'à sa longueur */
        for (sens = 0; sens < 2; sens++) {
          px = x; pz = z; l = 0;
          if (sens) moitie = tt;
          while (l < L / 2 && tt < 4000) {
            k = ((floor(pz + w) & MC) << 9) | (floor(px + w * 2) & MC); a = A + f.sinue * bruit[k] + f.tremble * fin[k] * QU;
            px += (sens ? -1 : 1) * sin(a); pz -= (sens ? -1 : 1) * cos(a); l++;
            k = occ[((floor(pz) & MC) << 9) | (floor(px) & MC)]; tx[tt] = px; tz[tt] = pz; tt++;
            if (k && k !== nf) { bouts[sens] = true; break; }
          }
        }
        for (i = 0; i < tt; i++) { k = ((floor(tz[i]) & MC) << 9) | (floor(tx[i]) & MC); if (!occ[k]) occ[k] = nf; }
        /* empreinte : distance au trait moins la demi-ouverture ; pointe effilée aux bouts libres */
        for (sens = 0; sens < 2; sens++) {
          i0 = sens ? moitie : 0; i1 = sens ? tt : moitie; ox = x; oz = z;
          for (i = i0; i < i1; i += 2) {
            bx = tx[min(i + 1, i1 - 1)]; bz = tz[min(i + 1, i1 - 1)];
            m = ouv * (0.72 + 0.5 * bruit[((floor(bz * 0.5 + w) & MC) << 9) | (floor(bx * 0.5) & MC)]) * 0.5 - (bouts[sens] ? 0 : max(0, 1 - (i1 - i) / 14) * 0.11);
            tracer(D, ox, oz, bx, bz, m, 9); ox = bx; oz = bz;
          }
        }
      }
    }
    /* une fissure plus fine que la maille ne doit pas se lire en pointillé : on l'étale sur deux points, puis on rend aux dalles la largeur perdue */
    tracerFamille.finir = function () {
      if (o.rond) D = arrondir(D, o.rond);
      flou(flou(D)); for (var k = 0; k < NC2; k++) D[k] -= 0.085;
      return D;
    };
    return tracerFamille;
  }
  /* flou léger (1 2 1) dans les deux sens, sur le tore */
  function flou(F) {
    var G = new Float32Array(NC2), i, j, a, b;
    for (j = 0; j < LC; j++) { a = j << 9; for (i = 0; i < LC; i++) G[a | i] = (F[a | ((i - 1) & MC)] + 2 * F[a | i] + F[a | ((i + 1) & MC)]) / 4; }
    for (j = 0; j < LC; j++) { a = ((j - 1) & MC) << 9; b = ((j + 1) & MC) << 9; for (i = 0; i < LC; i++) F[(j << 9) | i] = (G[a | i] + 2 * G[(j << 9) | i] + G[b | i]) / 4; }
    return F;
  }
  /* rogne les coins des dalles : la distance au bord ne dépasse pas sa moyenne sur un carré de 2 r + 1 points */
  function arrondir(D, r) {
    var L = new Float32Array(NC2), M = new Float32Array(NC2), i, j, s, q = 1 / (2 * r + 1);
    for (j = 0; j < LC; j++) { s = 0; for (i = -r; i <= r; i++) s += D[(j << 9) | (i & MC)]; for (i = 0; i < LC; i++) { L[(j << 9) | i] = s * q; s += D[(j << 9) | ((i + r + 1) & MC)] - D[(j << 9) | ((i - r) & MC)]; } }
    for (i = 0; i < LC; i++) { s = 0; for (j = -r; j <= r; j++) s += L[((j & MC) << 9) | i]; for (j = 0; j < LC; j++) { M[(j << 9) | i] = s * q; s += L[(((j + r + 1) & MC) << 9) | i] - L[(((j - r) & MC) << 9) | i]; } }
    for (i = 0; i < NC2; i++) if (D[i] < M[i]) M[i] = D[i];
    return M;
  }
  /* abaisse D autour d'un segment (coordonnées en points, repliées sur le tore) : distance (m) moins « demi » */
  function tracer(D, ax, az, bx, bz, demi, portee) {
    var i0 = floor(min(ax, bx) - portee), i1 = ceil(max(ax, bx) + portee), j0 = floor(min(az, bz) - portee), j1 = ceil(max(az, bz) + portee), i, j, k, t, dx, dz,
      ux = bx - ax, uz = bz - az, l2 = ux * ux + uz * uz + 1e-9;
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
      dx = i - ax; dz = j - az; t = (dx * ux + dz * uz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; dx -= t * ux; dz -= t * uz;
      t = sqrt(dx * dx + dz * dz) * PAS - demi; k = ((j & MC) << 9) | (i & MC);
      if (t < D[k]) D[k] = t;
    }
  }
  /* vieilles traces de roues dans un bourbier : des passages qui serpentent et se croisent ; → distance à l'axe de la trace la plus proche (m) */
  function passages(hasard) {
    var D = new Float32Array(NC2).fill(1), q, k, x, z, a, w, n, c, s, ox, oz, d;
    for (q = 0; q < 17; q++) {
      x = hasard() * LC; z = hasard() * LC; a = hasard() * 6.283; w = 0; n = 60 + 90 * hasard();
      for (k = 0; k < n; k++) {
        w = 0.94 * w + 0.022 * (hasard() - 0.5); a += w; c = cos(a); s = sin(a); ox = x; oz = z; x += 3 * c; z += 3 * s; d = 0.05 + 0.05 * hasard();
        tracer(D, ox - s * 5.8, oz + c * 5.8, x - s * 5.8, z + c * 5.8, d, 9); tracer(D, ox + s * 5.8, oz - c * 5.8, x + s * 5.8, z - c * 5.8, d, 9);
      }
    }
    return D;
  }
  /* bois mort et racines qui affleurent, à demi enfouis dans la litière : des brins un peu tors, de 5 à 11 cm ; → hauteur (m) */
  function branchages(hasard) {
    var H = new Float32Array(NC2), q, k, n, a, x, z, ox, oz, r, e, i, j, m, t, dx, dz, ux, uz, l2;
    for (q = 0; q < 190; q++) {
      x = hasard() * LC; z = hasard() * LC; a = hasard() * 6.283; r = 0.035 + 0.055 * hasard() * hasard(); n = 2 + floor(9 * hasard() * hasard());
      for (k = 0; k < n; k++) {
        a += (hasard() - 0.5) * 0.45; ox = x; oz = z; x += 4 * cos(a); z += 4 * sin(a); ux = x - ox; uz = z - oz; l2 = ux * ux + uz * uz; e = (r + 0.055) * 8; m = ceil(e);
        for (j = floor(min(oz, z)) - m; j <= ceil(max(oz, z)) + m; j++) for (i = floor(min(ox, x)) - m; i <= ceil(max(ox, x)) + m; i++) {
          dx = i - ox; dz = j - oz; t = (dx * ux + dz * uz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t; dx -= t * ux; dz -= t * uz; t = 1 - (dx * dx + dz * dz) / (e * e);
          if (t > 0) { t *= r * 1.35; dx = ((j & MC) << 9) | (i & MC); if (t > H[dx]) H[dx] = t; }
        }
        r *= 0.93;
      }
    }
    return H;
  }
  /*
   * Les dalles : ce qui reste entre les fissures. → {D : distance au bord de la dalle (négative dans la fissure), P : plan de la dalle, X, Z : écart à son
   * centre, R : son tirage}, serrés en Int16 (unités HU, HU, DU, DU, QU)
   */
  function dalles(hasard, D, o) {
    var P = new Float32Array(NC2), X = new Float32Array(NC2), Z = new Float32Array(NC2), R = new Float32Array(NC2), id = new Int32Array(NC2).fill(-1), pile = new Int32Array(NC2 + 8), file = new Int32Array(NC2),
      cx = [], cz = [], po = [], pu = [], pv = [], pr = [], BORD = 0.066, np, nq = 0, nr = 0, ns, c, e, i, j, k, i2, j2, sx, sz, gx, gz, m, r, q;
    for (c = 0; c < NC2; c++) {
      if (id[c] >= 0 || D[c] < BORD) continue;
      np = 0; pile[np++] = c; id[c] = nr; i2 = c & MC; j2 = c >> 9; sx = sz = ns = 0;
      while (np) {
        k = pile[--np]; i = k & MC; j = k >> 9; sx += ((i - i2 + 256) & MC) - 256; sz += ((j - j2 + 256) & MC) - 256; ns++; file[nq++] = k;
        for (q = 0; q < 4; q++) {
          e = q === 0 ? (j << 9) | ((i + 1) & MC) : q === 1 ? (j << 9) | ((i - 1) & MC) : q === 2 ? (((j + 1) & MC) << 9) | i : (((j - 1) & MC) << 9) | i;
          if (id[e] < 0 && D[e] >= BORD) { id[e] = nr; pile[np++] = e; }
        }
      }
      cx[nr] = i2 + sx / ns; cz[nr] = j2 + sz / ns; m = o.penche * min(1, 14 / sqrt(ns)); r = hasard();
      po[nr] = (hasard() - o.creux) * o.saut * min(1, 0.55 + 6 / sqrt(ns)); pu[nr] = (hasard() + hasard() - 1) * m; pv[nr] = (hasard() + hasard() - 1) * m; pr[nr] = r; nr++;
    }
    for (c = 0; c < nq; c++) {                                                /* les lèvres des fissures vont à la dalle voisine */
      k = file[c]; i = k & MC; j = k >> 9;
      for (q = 0; q < 4; q++) {
        e = q === 0 ? (j << 9) | ((i + 1) & MC) : q === 1 ? (j << 9) | ((i - 1) & MC) : q === 2 ? (((j + 1) & MC) << 9) | i : (((j - 1) & MC) << 9) | i;
        if (id[e] < 0) { id[e] = id[k]; file[nq++] = e; }
      }
    }
    for (k = 0; k < NC2; k++) {
      r = id[k]; gx = (k & MC) - cx[r]; gz = (k >> 9) - cz[r]; gx = (gx - LC * Math.round(gx / LC)) * PAS; gz = (gz - LC * Math.round(gz / LC)) * PAS;
      X[k] = gx; Z[k] = gz; P[k] = po[r] + pu[r] * gx + pv[r] * gz; R[k] = pr[r];
    }
    if (o.rond) { flou(P); flou(X); flou(Z); }                                /* calcaire : d'une dalle à l'autre, la marche s'use sur deux points */
    return { D: serrer(D, 8192), P: serrer(P, 8192), X: serrer(X, 1024), Z: serrer(Z, 1024), R: serrer(R, 32767), nombre: nr };
  }

  /*
   * Semis de pierres sur le tore, des grosses aux petites, sans trop se chevaucher : beaucoup de petites, peu de grosses (loi de puissance).
   *   o {de, a (rayons, m), loi, combien, serre (part de rayon exigée entre deux centres), marque(x, z, r, cap, allonge, tirage)}
   * → une fonction qui pose les n suivantes (pour rendre la main entre deux)
   */
  function semis(hasard, o) {
    var cases = [], X = [], Z = [], Q = [], fait = 0, k;
    for (k = 0; k < 4096; k++) cases.push([]);
    return function (combien) {
      var fin = min(o.combien, fait + combien), a, b, c, d, j, r, t, u, v, x, z, bon, essai;
      for (; fait < fin; fait++) {
        r = 1 / Math.pow(Math.pow(o.a, -o.loi) + fait / o.combien * (Math.pow(o.de, -o.loi) - Math.pow(o.a, -o.loi)), 1 / o.loi);      /* inverse de la loi de puissance */
        for (essai = 0; essai < o.essais; essai++) {
          x = hasard() * 64; z = hasard() * 64; bon = true; a = floor(x); b = floor(z);
          for (v = -1; v <= 1 && bon; v++) for (u = -1; u <= 1 && bon; u++) {
            c = cases[((b + v) & 63) * 64 + ((a + u) & 63)];
            for (j = 0; j < c.length; j++) {
              k = c[j]; d = X[k] - x; d -= 64 * Math.round(d / 64); t = Z[k] - z; t -= 64 * Math.round(t / 64);
              if (d * d + t * t < (Q[k] + r) * (Q[k] + r) * o.serre * o.serre) { bon = false; break; }
            }
          }
          if (!bon) continue;
          cases[b * 64 + a].push(X.length); X.push(x); Z.push(z); Q.push(r);
          o.marque(x, z, r, hasard() * Math.PI, hasard(), hasard());
          break;
        }
      }
    };
  }
  /* pose une forme sur le tore : f(u, v) → hauteur (m) dans le repère tourné de la pierre (rayons 1 × 1), gardée si elle dépasse ; tire : son tirage, à part */
  function empreinte(H, x, z, a, b, cap, f, tire, TI) {
    var c = cos(cap), s = sin(cap), m = max(a, b), i0 = ceil((x - m) * 8), i1 = floor((x + m) * 8), j0 = ceil((z - m) * 8), j1 = floor((z + m) * 8), i, j, k, dx, dz, h;
    for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
      dx = i * PAS - x; dz = j * PAS - z; h = f((dx * c + dz * s) / a, (-dx * s + dz * c) / b); k = ((j & MC) << 9) | (i & MC);
      if (h > H[k]) { H[k] = h; if (TI) TI[k] = tire; }
    }
  }

  /*
   * Les tables d'une graine, par tâches courtes : AL (tirages), CO (cosinus), Q4 à Q32 (bruits), lapiaz et rhyolite (dalles), galets, gros, cailloux, blocs
   * (hauteurs, unité HU), touffes et pierres (Uint16 : tirage 0..63 × 1024 + hauteur, unité EU). 10 Mo, communes aux trois cartes ; et 1 Mo pour celles au relevé
   * fin : caillouxF, blocsF, les mêmes sans leur part lente (voir sansLent).
   */
  var TABLES = {};
  function tachesTables(graine) {
    var T = TABLES[graine], h, L = [];
    function tache(f) { var rangDe = L.length; L.push(function () { if (T.faites === rangDe) { f(); T.faites++; } }); }
    if (T) return T.taches;
    T = TABLES[graine] = { faites: 0, taches: L }; h = suiteHasard(imul(graine, 7919) + 11);
    tache(function () {
      var i;
      T.AL = new Float32Array(65536 + 16); for (i = 0; i < 65536; i++) T.AL[i] = h(); for (i = 0; i < 16; i++) T.AL[65536 + i] = T.AL[i];
      T.CO = new Float32Array(1024); for (i = 0; i < 1024; i++) T.CO[i] = cos(i * Math.PI / 512);
      T.Q4 = serrer(carreauBruit(4, h), 32767); T.Q8 = serrer(carreauBruit(8, h), 32767);
    });
    tache(function () { T.Q16 = serrer(carreauBruit(16, h), 32767); T.f32 = carreauBruit(32, h); T.Q32 = serrer(T.f32, 32767); T.f64 = carreauBruit(64, h); });
    /* lapiaz : longues fissures nord-nord-est, fentes courtes en travers, fentes obliques ; bords rongés */
    var LAPIAZ = { saut: 0.24, creux: 0.42, penche: 0.12, rond: 3, familles: [
      { cap: 31, ecart: 1.12, long: [3, 15], ouvre: [-0.03, 0.26], sinue: 0.42, tremble: 0.30 }, { cap: 118, ecart: 1.45, long: [0.9, 4.5], ouvre: [-0.06, 0.20], sinue: 0.60, tremble: 0.65 },
      { cap: 75, ecart: 2.6, long: [0.8, 3], ouvre: [-0.06, 0.10], sinue: 0.80, tremble: 0.70 }] };
    /* rhyolite : trois plans de diaclases bien droits, blocs anguleux */
    var RHYOLITE = { saut: 0.24, creux: 0.5, penche: 0.30, familles: [
      { cap: 342, ecart: 2.2, long: [5, 26], ouvre: [-0.06, 0.09], sinue: 0.14, tremble: 0.05 }, { cap: 68, ecart: 1.7, long: [1.5, 8], ouvre: [-0.08, 0.02], sinue: 0.22, tremble: 0.10 },
      { cap: 25, ecart: 2.4, long: [1, 5], ouvre: [-0.08, 0.00], sinue: 0.25, tremble: 0.10 }] };
    tache(function () { T.traces = serrer(passages(h), 8192); T.bois = serrer(branchages(h), 8192); });
    function rompre(nom, bruit, o) {
      var g = null, k;
      function part(q, p) { tache(function () { if (!g) g = fractures(h, T[bruit], T.Q16, o); g(q, p); }); }
      for (k = 0; k < 9; k++) part(floor(k / 3), k % 3);
      tache(function () { T.D = g.finir(); g = null; });
      tache(function () { T[nom] = dalles(h, T.D, o); T.D = T[bruit] = null; });
    }
    rompre('lapiaz', 'f32', LAPIAZ);
    rompre('rhyolite', 'f64', RHYOLITE);
    function semer(nom, fond, o, fin) {
      var g = null, H = null, TI = null, n;
      for (n = 0; n < o.combien; n += 9000) tache(function () { if (!g) { H = new Float32Array(NC2).fill(fond); TI = fin ? new Uint8Array(NC2) : null; o.H = H; o.TI = TI; g = semis(h, o); } g(9000); });
      tache(function () { var k; if (!fin) T[nom] = serrer(H, 8192); else { T[nom] = new Uint16Array(NC2); for (k = 0; k < NC2; k++) if (H[k] > 0) T[nom][k] = TI[k] << 10 | min(1023, H[k] * 2048); } });
    }
    /* galets : dômes serrés, deux calibres */
    function dome(ht) { return function (u, v) { var q = u * u + v * v; return q >= 1 ? -1 : ht * sqrt(1 - q); }; }
    function galet(x, z, r, cap, e, t) { e = 0.62 + 0.33 * e; empreinte(this.H, x, z, r * 1.08, r * e, cap * 0.35 + 0.5, dome(r * (0.42 + 0.22 * t))); }
    semer('galets', -0.02, { de: 0.07, a: 0.26, loi: 2.3, combien: 54000, serre: 0.80, essais: 5, marque: galet });
    semer('gros', -0.02, { de: 0.13, a: 0.48, loi: 2.3, combien: 17000, serre: 0.80, essais: 5, marque: galet });
    /* pierrier : plaquettes anguleuses basculées en tous sens */
    function caillou(x, z, r, cap, e, t) {
      var gu = (h() - 0.5) * this.bascule * r, gv = (h() - 0.5) * this.bascule * r, ht = r * (0.30 + 0.35 * t), c1 = 1 + 0.6 * (0.62 + 0.5 * h());
      empreinte(this.H, x, z, r * 1.1, r * (0.60 + 0.35 * e), cap, function (u, v) { return abs(u) > 1 || abs(v) > 1 || abs(u) + abs(v) > c1 ? -1 : ht + gu * u + gv * v; });
    }
    semer('cailloux', -0.05, { de: 0.09, a: 0.34, loi: 2.1, combien: 36000, serre: 0.62, essais: 4, bascule: 0.9, marque: caillou });
    semer('blocs', -0.05, { de: 0.18, a: 0.75, loi: 2.1, combien: 9000, serre: 0.62, essais: 4, bascule: 0.7, marque: caillou });
    /* touffes d'herbe, inégales, un peu ébouriffées ; pierres prises dans le sol, plus ou moins sorties */
    semer('touffes', 0, { de: 0.13, a: 0.42, loi: 1.7, combien: 9000, serre: 0.70, essais: 2, marque: function (x, z, r, cap, e, t) {
      var ht = r * (0.16 + 0.20 * e), w = 6.283 * h(), n = 2 + floor(3 * h());
      empreinte(this.H, x, z, r * 1.2, r * (0.65 + 0.35 * e), cap, function (u, v) { var q = u * u + v * v; q *= 1 + 0.45 * sin(Math.atan2(v, u) * n + w); return q >= 1 ? -1 : ht * (1 - q) * (1 - q) * (1 + 0.8 * q); }, floor(t * 63.9), this.TI);
    } }, true);
    semer('pierres', 0, { de: 0.07, a: 0.42, loi: 2.2, combien: 16000, serre: 0.95, essais: 2, marque: function (x, z, r, cap, e, t) {
      var ht = min(0.17, r * (0.30 + 0.30 * h())), gu = (h() - 0.5) * 0.7 * ht;
      empreinte(this.H, x, z, r * 1.05, r * (0.60 + 0.35 * e), cap, function (u, v) { var q = max(abs(u), abs(v)) * 0.45 + sqrt(u * u + v * v) * 0.55; return q >= 1 ? -1 : (ht + gu * u) * min(1, (1 - q) * 3.2); }, floor(t * 63.9), this.TI);
    } }, true);
    tache(function () { T.niveauC = niveaux(T, dessusCalcaire, CALCAIRE_GROS); T.niveauCF = niveaux(T, dessusCalcaire, CALCAIRE_FIN); T.niveauCM = niveaux(T, dessusCalcaire, CALCAIRE_MENU); });
    tache(function () { T.niveauR = niveaux(T, dessusRhyolite, RHYOLITE_GROS); T.niveauRF = niveaux(T, dessusRhyolite, RHYOLITE_FIN); });
    tache(function () { T.taches = []; T.finies = true; });                    /* les brouillons s'en vont avec les tâches */
    return L;
  }
  /*
   * Les pierres d'un éboulis ou d'un lit de galets, sans leur part lente (au-delà d'un mètre et demi) : le laser l'a déjà dans son relief. Chaque pierre garde la hauteur de ses bords ; c'est le sol,
   * entre elles, qui ne monte ni ne descend plus au hasard. Trois moyennes glissantes sur 87 cm, dans les deux sens, sur le tore.
   */
  function sansLent(A) {
    var F = new Float32Array(NC2), L = new Float32Array(LC), B = new Int16Array(NC2), q, t, k, p, i, s;
    for (i = 0; i < NC2; i++) F[i] = A[i];
    for (t = 0; t < 2; t++) for (q = 0; q < LC; q++) for (k = 0; k < 3; k++) {
      p = t ? LC : 1; s = 0; for (i = 0; i < LC; i++) L[i] = F[t ? q + i * p : q * LC + i];
      for (i = -3; i <= 3; i++) s += L[i & MC];
      for (i = 0; i < LC; i++) { F[t ? q + i * p : q * LC + i] = s / 7; s += L[(i + 4) & MC] - L[(i - 3) & MC]; }
    }
    for (s = 0, i = 0; i < NC2; i++) s += A[i];
    for (s /= NC2, i = 0; i < NC2; i++) B[i] = A[i] - F[i] + s;                /* leur hauteur moyenne reste la même */
    return B;
  }
  /* indice d'un point dans un carreau de matière */
  function en(i, j) { return ((j & MC) << 9) | (i & MC); }
  /*
   * Dessus de la roche (m, par rapport au laser) au point (i, j) d'un carreau : casse 0..1 (dalles lisses … chaos), (gx, gz) pente du terrain. Le détail (partie 8) refait
   * le même calcul à sa façon ; ici, il ne sert qu'à mesurer la répartition des hauteurs.
   */
  /*
   * Parts des reliefs de la roche : [plan des dalles, dalle remise à plat dans la pente, usure en grand, lèvres, fissures, blocs ou dalles deux fois plus petits]. Sans la haute finesse, tout est inventé (GROS) ;
   * avec elle, le laser montre déjà les marches et les croupes : il ne reste à ajouter que ce qui mesure moins d'un mètre (FIN). MENU : le même calcaire, en blocs deux ou trois fois plus petits (dernière part : 1).
   */
  var CALCAIRE_GROS = [1, 1, 1, 1, 1, 0], CALCAIRE_FIN = [0.34, 0.20, 0.4, 0.36, 0.58, 0.5], CALCAIRE_MENU = [0.34, 0.20, 0.4, 0.44, 0.62, 0, 1], RHYOLITE_GROS = [1, 1, 1, 1, 1, 1], RHYOLITE_FIN = [0.80, 0.20, 0.6, 0.9, 1, 0.8];
  function dessusCalcaire(T, i, j, casse, gx, gz, K) {
    var L = T.lapiaz, m = en(2 * i + 211, 2 * j + 53), k = K[6] ? m : en(i, j), q4 = T.Q4[en(i, j)] * QU, q8 = T.Q8[en(i + 97, j + 211)] * QU, d = L.D[k] * HU * (K[6] ? 0.72 : 1) + (0.45 - casse) * 0.10 + 0.045 * q8 + 0.03 * q4, w = borne((gx * L.X[k] + gz * L.Z[k]) * DU, -0.22, 0.22), t, r = 0.29 - 0.12 * casse,
      y = L.P[k] * HU * (0.35 + 1.05 * casse) * K[0] - (0.25 + 0.55 * casse) * K[1] * w + 0.016 * q8 + 0.010 * q4 + 0.03 * K[2] * T.Q16[en(i + 307, j + 31)] * QU;
    if (K[5]) y += K[5] * ((0.35 + 1.05 * casse) * 0.5 * L.P[m] * HU - max(0, 0.09 - L.D[m] * HU * 0.5) * (0.35 + 0.5 * casse));
    t = -0.46 - T.Q8[en(i + 300, j + 90)] * QU; if (t > 0) y -= min(0.042, t * 0.26);
    if (d < r) { t = min(1, (r - d) / (r - 0.06)); y -= (0.045 + 0.060 * casse) * K[3] * t * t; if (d < 0.03) y -= min((0.03 - d) * 3, 0.05 + 0.32 * casse) * K[4]; }
    return y;
  }
  function dessusRhyolite(T, i, j, casse, gx, gz, K) {
    var L = T.rhyolite, k = en(i, j), m = en(2 * i + 101, 2 * j + 37), q8 = T.Q8[en(i + 197, j + 61)] * QU, d = L.D[k] * HU + (0.4 - casse) * 0.05 + 0.02 * q8, t = 0.15 + 0.85 * casse,
      y = L.P[k] * HU * (0.15 + 1.05 * casse) * K[0] - (0.10 + 0.50 * casse) * K[1] * borne((gx * L.X[k] + gz * L.Z[k]) * DU, -0.34, 0.34) + 0.05 * K[2] * T.Q16[en(i + 7, j + 131)] * QU * (1 - casse) + 0.012 * q8 + 0.010 * T.Q4[k] * QU + (0.10 + 0.16 * casse) * K[5] * T.blocs[en(i + 311, j + 97)] * HU;
    y += t * (0.62 * K[5] * L.P[m] * HU - 0.55 * K[1] * borne((gx * L.X[m] + gz * L.Z[m]) * DU * 0.5, -0.17, 0.17)) - borne((0.15 - L.D[m] * HU * 0.5) * 10, 0, 1) * 0.045 * t * K[3];
    if (d < 0.17) { y -= min(1, (0.17 - d) * 9) * (0.015 + 0.045 * casse) * K[3]; if (d < 0.05) y -= min((0.05 - d) * 3, 0.03 + 0.20 * casse) * K[4]; }
    return y;
  }
  /*
   * À quelle hauteur doit monter la terre pour ne laisser dépasser que la part p de la roche ? Table : pente (0 ; 0,4 et plus) × casse (0, ¼ … 1) × p (0, 1/16 … 1), tirée de
   * 3 000 points au hasard ; lue par niveau(). Une onzième ligne range de même le bruit qui sème le cailloutis entre les dalles.
   */
  function niveaux(T, dessusDe, K) {
    var F = new Float64Array(11 * 17), L = new Float64Array(3000), l, q, r, g;
    for (l = 0; l < 11; l++) {
      for (q = 0; q < 3000; q++) {
        r = floor(T.AL[(q * 7 + 1) & 65535] * NC2); g = l > 4 ? 0.4 : 0;
        L[q] = l < 10 ? dessusDe(T, r & MC, r >> 9, (l % 5) / 4, g * T.CO[q & 1023], g * T.CO[(q + 256) & 1023], K) : semisCailloutis(T.Q8, T.Q32, r & MC, r >> 9);
      }
      L.sort();
      for (q = 0; q < 17; q++) F[l * 17 + q] = L[min(2999, floor((1 - q / 16) * 3000))];
    }
    return F;
  }
  function semisCailloutis(Q8, Q32, i, j) { return (Q8[en(i + 171, j + 23)] + 0.6 * Q32[en(i + 5, j + 77)]) * QU; }
  function niveau(F, X) {                                                     /* X : 0 casse, 4 pente, 5 part ; réponse en 6 */
    var c = X[0] * 4, q = X[5] * 16, i = c >= 4 ? 3 : floor(c), j = q >= 16 ? 15 : q <= 0 ? 0 : floor(q), k = i * 17 + j, u, v;
    c -= i; q -= j; u = (F[k] * (1 - q) + F[k + 1] * q) * (1 - c) + (F[k + 17] * (1 - q) + F[k + 18] * q) * c;
    if (X[4] > 0) { k += 85; v = (F[k] * (1 - q) + F[k + 1] * q) * (1 - c) + (F[k + 17] * (1 - q) + F[k + 18] * q) * c; u += (v - u) * X[4]; }
    X[6] = u;
  }
  function tables(graine) { var L = tachesTables(graine), k; for (k = 0; k < L.length; k++) L[k](); return TABLES[graine]; }

  /* ================================================================== 7. la carte : lecture des paquets, préparation */
  /*
   * Les trois carrés (cahier, § 3) ; quad.json fait foi s'il est passé. tapis, avec la haute finesse : le relief de la terre, de l'herbe et de la litière, chaque fois au-dessus puis au-dessous de deux
   * mètres, corrigé d'après le spectre du laser de cette carte (sous le maquis, le sol reste rugueux jusqu'à cinquante centimètres ; sur le plateau, l'herbe est rase).
   */
  var CARTES = {
    barnabe: { nom: 'Plateau de Saint-Barnabé', x0: -15360, z0: -12288, cote: 2560, tapis: [1, 1, 1.25, 0.75, 1.2, 0.85] },
    esterel: { nom: 'Massif de l’Estérel', x0: -23040, z0: 16896, cote: 2560, tapis: [1, 1, 1, 1, 1.5, 1.65] },
    esteron: { nom: 'Vallée de l’Estéron', x0: -4608, z0: -19968, cote: 2560, tapis: [3.4, 1, 1.85, 2.3, 1.7, 1.3] }
  };
  function maintenant() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
  function ceder(f) {
    if (typeof setImmediate === 'function') { setImmediate(f); return; }
    if (typeof MessageChannel === 'function') { var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0); return; }
    setTimeout(f, 0);
  }
  function premier() { for (var i = 0; i < arguments.length; i++) if (typeof arguments[i] === 'number') return arguments[i]; return 0; }

  /* sections d'un paquet GGP1, une par tranche : le même format que outils.lirePaquet, mais la page garde la main entre deux */
  function ouvrirPaquet(tampon) {
    var u8 = new Uint8Array(tampon), lg, t;
    if (u8[0] !== 71 || u8[1] !== 71 || u8[2] !== 80 || u8[3] !== 49) throw new Error('sol illisible');
    lg = new DataView(tampon).getUint32(4, true);
    t = JSON.parse(new TextDecoder('utf-8').decode(u8.subarray(8, 8 + lg)));
    return { meta: t.meta, sections: t.sections, octets: u8, base: 8 + lg };
  }
  function lireSection(p, s) {
    var large = s.type === 'u8' ? 1 : 2, n = s.n, pas = s.pas || n, i, x, v, a, brut;
    brut = GG.sim.outils.degonfle(p.octets.subarray(p.base + s.debut, p.base + s.debut + s.taille), n * large);
    a = large === 1 ? brut : s.type === 'i16' ? new Int16Array(n) : new Uint16Array(n);
    for (i = 0; i < n; i += pas) {
      v = i ? a[i - pas] : 0;
      if (large === 1) for (x = i; x < i + pas && x < n; x++) { v = (v + a[x]) & 255; a[x] = v; }
      else for (x = i; x < i + pas && x < n; x++) { v = (v + brut[x] + (brut[n + x] << 8)) & 65535; a[x] = v; }
    }
    return a;
  }

  /*
   * decoder({relief, sol, fin, id, x0, z0, nom}, {surPart(0..1), graine}) → Promise<carte>
   * Relief, sections du sol, tables, puis préparation : la page garde la main, jamais plus de quelques dizaines de millisecondes d'affilée.
   */
  function decoder(paquets, options) {
    var o = options || {}, part = o.surPart || function () {};
    return GG.sim.quadRelief.decoder(paquets.relief, { fin: paquets.fin, surPart: function (p) { part(0.55 * p); } }).then(function (relief) {
      var p = ouvrirPaquet(paquets.sol), m = p.meta || {}, id = paquets.id || m.id, c = CARTES[id] || {}, carte, taches = [];
      carte = { id: id, nom: paquets.nom || m.nom || c.nom || '', relief: relief, meta: m, plans: {},
        x0: premier(paquets.x0, m.x0, c.x0, 0), z0: premier(paquets.z0, m.z0, c.z0, 0), cote: premier(m.cote, c.cote, (relief.n - 1) * relief.pas) };
      p.sections.forEach(function (s) { taches.push(function () { carte[s.nom] = lireSection(p, s); carte.plans[s.nom] = s.pas || s.n; }); });
      return enchainer(taches.concat(preparation(carte, o.graine)), function (q) { part(0.55 + 0.45 * q); }).then(function () { return carte; });
    });
  }
  function enchainer(taches, part) {
    return new Promise(function (ok, non) {
      var k = 0;
      function suite() {
        var t = maintenant();
        try { while (k < taches.length) { taches[k++](); if (maintenant() - t > 9) break; } } catch (e) { non(e); return; }
        part(k / taches.length);
        if (k < taches.length) ceder(suite); else ok();
      }
      suite();
    });
  }

  /* bruit de gradient libre (sans période), pour les grandes variations ; x, z en unités de maille */
  function bruitLibre(T, x, z, sel) {
    var i = floor(x), j = floor(z), u = x - i, v = z - j, s = u * u * u * (u * (u * 6 - 15) + 10), t = v * v * v * (v * (v * 6 - 15) + 10), AL = T.AL, CO = T.CO, a, b, c, d;
    a = floor(AL[rang(i, j, sel)] * 1024); b = floor(AL[rang(i + 1, j, sel)] * 1024); c = floor(AL[rang(i, j + 1, sel)] * 1024); d = floor(AL[rang(i + 1, j + 1, sel)] * 1024);
    a = CO[a & 1023] * u + CO[(a + 256) & 1023] * v; b = CO[b & 1023] * (u - 1) + CO[(b + 256) & 1023] * v;
    c = CO[c & 1023] * u + CO[(c + 256) & 1023] * (v - 1); d = CO[d & 1023] * (u - 1) + CO[(d + 256) & 1023] * (v - 1);
    a += (b - a) * s; c += (d - c) * s;
    return (a + (c - a) * t) * 1.5;
  }

  /*
   * Ce qui varie en grand, sur une grille de 8 m (un nœud par coin de bloc), quatorze valeurs par nœud :
   *   0 casse  1 comblement  2 calibre  3 semis        bruits lents, 0..1
   *   4 rugosité mesurée par le laser, 0..1            là où le vrai terrain est haché à 1 ou 2 m, il l'est aussi en dessous
   *   5, 6 pente du relief lissé (vers x, vers z)      7 part de rocher autour, 0..1 (la roche perce aussi dans les pistes)
   *   8 part de roche nue dans le rocher, 0..1  9 part de verdure, 0..1, jusqu'à 2 sous les arbres : ce que montrent les photos (section « affleure »), sinon ce que
   *     laissent deviner les voisins
   *   10, 11 place dans le damier des régions, en cases (voir Detail)
   *   12 rugosité mesurée par le laser, en mètres : l'écart ordinaire d'un nœud à ses quatre voisins, à un mètre, multiplié par quatre
   *   13 netteté du laser à 50 cm, 0..1 (voir rangeeG)
   */
  var NG = 14, REGION = 46, COSR = cos(0.42), SINR = sin(0.42);               /* une région : 46 m, un damier de biais, aux bords tordus */
  /* tâches qui complètent une carte (décodée ou fabriquée) ; aucune si elle est déjà prête pour cette graine */
  function preparation(carte, graine) {
    var T, n = carte.cote / 8 + 1, n2 = carte.cote / 2 + 1, G, taches, rel = carte.relief, j;
    function lignes(b, fin, f) { return function () { for (var q = b; q < fin; q++) f(q); }; }
    graine = graine === undefined ? 1 : graine;
    if (carte.G && carte.graine === graine) return [];
    taches = tachesTables(graine).slice();
    taches.push(function () { T = TABLES[graine]; completer(carte); G = new Float32Array(n * n * NG); preparerLieux(carte); });
    if (rel.fin) { taches.push(function () { T.caillouxF = T.caillouxF || sansLent(T.cailloux); }); taches.push(function () { T.blocsF = T.blocsF || sansLent(T.blocs); }); }
    function canaux(k) { return function () { canauxPistes(carte, T, k / 32, (k + 1) / 32); }; }
    function raides(fine, m, pas, b, fin) { return function () { rangsRaides(carte, rel, fine ? rel.fin.nature : carte.nature, m, pas, b, fin); }; }
    if (!carte.raide) {
      for (j = 0; j < n2; j += 160) taches.push(raides(false, n2, 2, j, min(n2, j + 160)));
      if (rel.fin && rel.fin.nature) for (j = 0; j < rel.n; j += 80) taches.push(raides(true, rel.n, 1, j, min(rel.n, j + 80)));
    }
    for (j = 0; j < n; j += 14) taches.push(lignes(j, min(n, j + 14), function (q) { rangeeG(carte, T, G, n, rel, q); }));
    taches.push(function () { preparerChamps(carte); });
    taches.push(function () { preparerPistes(carte); });
    taches.push(function () { carte.natureSol = sansDebords(carte, carte.nature, carte.nature, n2, 2, N.goudron); carte.natureSol = sansDebords(carte, carte.nature, carte.natureSol, n2, 2, N.gravier); });
    if (rel.fin && rel.fin.nature) {
      taches.push(function () { carte.natureFine = sansDebords(carte, rel.fin.nature, rel.fin.nature, rel.n, 1, N.goudron); });
      taches.push(function () { carte.natureFine = rel.fin.nature = sansDebords(carte, rel.fin.nature, carte.natureFine, rel.n, 1, N.gravier); });
    }
    for (j = 0; j < 32; j++) taches.push(canaux(j));
    if (rel.fin) taches.push(function () { raccorder(carte); });
    taches.push(function () { carte.G = G; carte.nG = n; carte.graine = graine; carte.raide = true; });
    return taches;
  }
  /* une carte fabriquée peut ne donner que le relief et les natures */
  function completer(carte) {
    var n2 = carte.cote / 2 + 1, n4 = carte.cote / 4 + 1;
    carte.meta = carte.meta || {}; carte.x0 = carte.x0 || 0; carte.z0 = carte.z0 || 0;
    if (!carte.nature) carte.nature = new Uint8Array(n2 * n2).fill(N.herbe);
    if (!carte.humide) carte.humide = new Uint8Array(n4 * n4);
    if (!carte.arbres) carte.arbres = new Uint8Array(n4 * n4);
    if (!carte.famille) carte.famille = new Uint8Array(n4 * n4);
    if (!carte.eau) carte.eau = new Int16Array(n4 * n4).fill(-32768);
    if (!carte.courant) carte.courant = new Uint8Array(n4 * n4 * 2).fill(128);
  }
  /*
   * Au-delà de 42° sur quatre mètres, la terre ne tient plus : la roche est nue, si trois nœuds voisins au moins sont aussi raides (un seul n'est qu'un muret, une erreur). La carte au mètre voit aussi
   * les talus étroits d'une piste taillée dans la roche : au-delà de 48° sur deux mètres, ni terre, ni litière, ni éboulis ; de la roche encore, pourvu que la photo en ait vu à deux mètres de là (la
   * berge raide d'une rivière, elle, est de terre et de galets). Rangs b à fin de la grille nat, un nœud tous les « pas » mètres.
   */
  function rangsRaides(carte, rel, nat, n, pas, b, fin) {
    var R = new Uint8Array((fin - b + 2) * n), h = rel.h, N1 = rel.n, u = rel.unite / 4, q, i, k, l, m, gx, gz, bord = 2 / pas, v, c, d, e;
    for (q = max(bord, b - 1); q <= min(n - 1 - bord, fin); q++) for (i = bord, k = (q - b + 1) * n + i, l = q * pas * N1 + i * pas; i < n - bord; i++, k++, l += pas) {
      gx = (h[l + 2] - h[l - 2]) * u; gz = (h[l + 2 * N1] - h[l - 2 * N1]) * u; if (gx * gx + gz * gz > 0.81) R[k] = 1;
      else if (pas === 1) { gx = (h[l + 1] - h[l - 1]) * u; gz = (h[l + N1] - h[l - N1]) * u; if (gx * gx + gz * gz > 0.31) R[k] = 2; }
    }
    for (q = max(1, b); q < min(n - 1, fin); q++) for (i = 1; i < n - 1; i++) {
      m = (q - b + 1) * n + i; if (!R[m]) continue;
      k = q * n + i; v = nat[k]; e = R[m] === 2; if (v < 5 && !(e && v === 2) || v === N.goudron || v === N.pierre || v === N.bois) continue;
      c = 0; for (d = -1; d < 2; d++) { if (R[m + d - n]) c++; if (R[m + d + n]) c++; if (d && R[m + d]) c++; }
      if (c < 3) continue;
      if (e) {                                                                 /* la roche vue par la photo à deux mètres, sans compter celle que l'on vient de poser (R à 3) */
        c = 0; if (q < 2 || q > n - 3 || i < 2 || i > n - 3) continue;
        for (d = -2; d < 3; d++) for (l = -2; l < 3; l++) if (nat[k + d * n + l] < 2 && !(d < 1 && q + d >= b && R[m + d * n + l] === 3)) c++;
        if (c < 3) continue;
        R[m] = 3;
      }
      nat[k] = carte.roche;
    }
  }
  function rangeeG(carte, T, G, n, rel, b) {
    var a, k, x, z, h = rel.h, N1 = rel.n, u = rel.unite, fin = rel.fin, FE = fin ? fin.e : null, NF = fin ? 2 * fin.n : 0, uf = fin ? fin.unite : 0, FN = fin && fin.nature || null, i, j, i0, j0, l, s, c, v, t, o = fin ? 2 : 1, nat = carte.nature, n2 = carte.cote / 2 + 1, n4 = carte.cote / 4 + 1, p, q, e;
    for (a = 0; a < n; a++) {
      k = (b * n + a) * NG; x = a * 8; z = b * 8;
      v = 0.62 * bruitLibre(T, x / 92, z / 92, 101) + 0.42 * bruitLibre(T, x / 37, z / 37, 102) + 0.25 * bruitLibre(T, x / 17, z / 17, 103); G[k] = lisse(-0.62, 0.62, v);
      v = 0.60 * bruitLibre(T, x / 61, z / 61, 111) + 0.45 * bruitLibre(T, x / 25, z / 25, 112); G[k + 1] = lisse(-0.6, 0.6, v);
      v = 0.65 * bruitLibre(T, x / 118, z / 118, 121) + 0.40 * bruitLibre(T, x / 43, z / 43, 122); G[k + 2] = lisse(-0.6, 0.6, v);
      v = 0.60 * bruitLibre(T, x / 49, z / 49, 131) + 0.45 * bruitLibre(T, x / 21, z / 21, 132); G[k + 3] = lisse(-0.6, 0.6, v);
      s = 0; c = 0; e = 0; q = 0;
      for (j = z - 5; j <= z + 5; j += 1) for (i = x - 5 + ((j - z) & 1); i <= x + 5; i += 2) {
        if (i < o || j < o || i >= N1 - o || j >= N1 - o) continue;
        l = j * N1 + i; v = (h[l - 1] + h[l + 1] + h[l - N1] + h[l + N1] - 4 * h[l]) * u;
        if (FE) {
          p = j * NF + 2 * i; t = (10 * (h[l - 1] + h[l + 1] + h[l - N1] + h[l + N1]) - h[l - 2] - h[l + 2] - h[l - 2 * N1] - h[l + 2 * N1] - 36 * h[l]) * u / 16 + (FE[p - 1] + FE[p + 1] + FE[p - NF / 2] + FE[p + NF / 2] - 4 * FE[p]) * uf;
          q += t < 0 ? -t : t; v += (FE[p - 2] + FE[p + 2] + FE[p - NF] + FE[p + NF] - 4 * FE[p]) * uf;
        }
        s += v * v; e += v < 0 ? -v : v; c++;
      }
      /*
       * Le même terrain donne un laser net ou moyenné. Un relevé net garde, d'un nœud de 50 cm à l'autre, plus de la moitié de ce qui le secoue d'un mètre à l'autre ; moyenné, un tiers. Net (G 13 : 1), il porte
       * lui-même tout ce qui dépasse un mètre et demi de long, et il est deux fois plus rugueux à un mètre : la rugosité est ramenée à la même échelle.
       */
      G[k + 13] = t = FE && e > 0 ? lisse(0.38, 0.52, q / e) : 0; t = 1 - 0.47 * t;
      G[k + 4] = lisse(0.03, 0.30, c ? sqrt(s / c) * t : 0); G[k + 12] = c ? 1.25 * e / c * t : 0;
      i0 = max(0, x - 6); i = min(N1 - 1, x + 6); j0 = max(0, z - 6); j = min(N1 - 1, z + 6);
      G[k + 5] = (h[z * N1 + i] - h[z * N1 + i0] + h[j0 * N1 + i] - h[j0 * N1 + i0] + h[j * N1 + i] - h[j * N1 + i0]) * u / (3 * (i - i0));
      G[k + 6] = (h[j * N1 + x] - h[j0 * N1 + x] + h[j * N1 + i0] - h[j0 * N1 + i0] + h[j * N1 + i] - h[j0 * N1 + i]) * u / (3 * (j - j0));
      s = 0; c = 0; e = 0; p = x >> 1; q = z >> 1;
      for (j = max(0, q - 4); j <= min(n2 - 1, q + 4); j++) for (i = max(0, p - 4); i <= min(n2 - 1, p + 4); i++) { v = nat[j * n2 + i]; c++; if (v < 2) s++; else if (v === 2) e++; }
      G[k + 7] = s = s / c;
      for (v = 0, l = 0, j = max(0, 2 * b - 1); j <= min(n4 - 1, 2 * b + 1); j++) for (i = max(0, 2 * a - 1); i <= min(n4 - 1, 2 * a + 1); i++) { l++; if (carte.arbres[j * n4 + i] > 16) v++; }
      v /= l;                                                                 /* sans mesure : le cœur du rocher et des pierriers est nu, leurs abords sont enherbés, plus encore sous les arbres */
      G[k + 8] = borne(0.14 + 0.36 * s + 0.32 * (1 - G[k + 1]) - 0.12 * v, 0, 1); G[k + 9] = borne(0.80 - 0.85 * (s + e / c) + 0.30 * G[k + 1], 0, 1);
      if (carte.affleure) affleure(carte.affleure, a, b, n, G, k + 8);
      if (FN) {                                                               /* la carte au mètre dit déjà où est la roche : ce qu'on en voit à huit mètres à la ronde se rapporte à ces seuls nœuds */
        for (c = 0, l = 0, j = max(0, z - 5); j <= min(N1 - 1, z + 5); j++) for (i = max(0, x - 5); i <= min(N1 - 1, x + 5); i++) { c++; if (FN[j * N1 + i] < 2) l++; }
        l /= c; if (l > 0) G[k + 8] = min(0.94, G[k + 8] / max(l, 0.12));
      }
      e = lisse(0.65, 1.05, sqrt(G[k + 5] * G[k + 5] + G[k + 6] * G[k + 6]));  /* là où la terre ne tient plus (42°), le rocher est nu, quoi que montre la photo */
      G[k + 8] += (0.96 - G[k + 8]) * e * (G[k + 8] < 0.96 ? 1 : 0);
      G[k + 9] = min(2, G[k + 9] + 1.3 * v) * (1 - 0.6 * e);
      G[k + 10] = (x * COSR + z * SINR) / REGION + 0.10 * bruitLibre(T, x / 53, z / 53, 141); G[k + 11] = (z * COSR - x * SINR) / REGION + 0.10 * bruitLibre(T, x / 53, z / 53, 142);
    }
  }
  /*
   * La section « affleure » : deux plans (roche nue, verdure) de n × n nœuds, tous les 8 ou 4 m. Au nœud (a, b) de la grille de m × m, leur moyenne sur 8 m → G[k], G[k + 1] ;
   * rien n'est écrit là où les deux plans sont nuls : c'est qu'il n'y a pas de mesure.
   */
  function affleure(A, a, b, m, G, k) {
    var n = Math.round(sqrt(A.length / 2)), e = (n - 1) / (m - 1), r = e / 2, x = a * e, z = b * e, i, j, w, c, p = 0, s = 0, t = 0;
    for (j = max(0, ceil(z - r)); j <= min(n - 1, floor(z + r)); j++) for (i = max(0, ceil(x - r)); i <= min(n - 1, floor(x + r)); i++) {
      c = j * n + i; if (!A[c] && !A[n * n + c]) continue;
      w = (1.25 * r + 0.1 - abs(i - x)) * (1.25 * r + 0.1 - abs(j - z)); p += w; s += w * A[c]; t += w * A[n * n + c];
    }
    if (p > 0) { G[k] = s / p / 255; G[k + 1] = t / p / 255; }
  }

  /*
   * Axes repris à la main sur la photo à 20 cm et sur le laser, x et z en mètres depuis le coin de la carte. Le relevé prend la place de ce que la piste fait
   * entre ses deux bouts, si elle passe à moins d'un mètre de l'un et de l'autre et s'en écarte de plus de 60 cm entre les deux : une carte dont l'axe est déjà juste n'y perd rien.
   */
  var AXES = {
    barnabe: [[324.3, 1931.1, 323.7, 1933.0, 322.9, 1934.8, 322.2, 1936.7, 321.7, 1938.6, 321.2, 1940.5, 320.8, 1942.5, 320.3, 1944.5, 319.7, 1946.4, 319.1, 1948.3, 318.4, 1950.2,
      317.6, 1952.0, 317.0, 1953.8, 316.4, 1955.6, 315.9, 1957.5, 315.4, 1959.4, 315.0, 1961.4, 314.6, 1963.3, 314.0, 1965.3, 313.5, 1967.2]]                /* chemin des Baous : il montait sur le mur de pierres sèches qui le borde à l'ouest */
  };
  /* le point de la polyligne L (x, z à la suite) le plus proche de (x, z), entre les tronçons i0 et i1 : tronçon + avancée → r[0], distance → r[1] */
  function auPlusPres(L, x, z, i0, i1, r) {
    var i, a, b, t, d; r[0] = i0; r[1] = 1e9;
    for (i = i0; i < i1; i++) {
      a = L[2 * i + 2] - L[2 * i]; b = L[2 * i + 3] - L[2 * i + 1]; t = borne(((x - L[2 * i]) * a + (z - L[2 * i + 1]) * b) / (a * a + b * b + 1e-9), 0, 1);
      a = L[2 * i] + a * t - x; b = L[2 * i + 1] + b * t - z; d = sqrt(a * a + b * b); if (d < r[1]) { r[0] = i + t; r[1] = d; }
    }
    return r;
  }
  function recentrer(T, L, w) {
    var k, g, n, i, a, b, e, r = [0, 0], X, W;
    for (k = 0; k < T.length; k++) {
      g = T[k]; n = g.length;
      a = auPlusPres(L, g[0], g[1], 0, w.length - 1, r)[0]; if (r[1] > 1) continue;
      b = auPlusPres(L, g[n - 2], g[n - 1], 0, w.length - 1, r)[0]; if (r[1] > 1) continue;
      if (a > b) { for (X = [], i = n - 2; i >= 0; i -= 2) X.push(g[i], g[i + 1]); g = X; e = a; a = b; b = e; }
      for (e = 0, i = 2; i < n - 2; i += 2) e = max(e, auPlusPres(L, g[i], g[i + 1], floor(a), min(w.length - 1, floor(b) + 1), r)[1]);
      if (e < 0.6 || e > 4) continue;
      a = ceil(a); b = floor(b);                                               /* les points d'avant et d'après restent : ceux qui touchent le relevé à moins d'un mètre s'effacent */
      while (a > 1 && abs(L[2 * a - 2] - g[0]) + abs(L[2 * a - 1] - g[1]) < 1) a--;
      while (b < w.length - 2 && abs(L[2 * b + 2] - g[n - 2]) + abs(L[2 * b + 3] - g[n - 1]) < 1) b++;
      X = L.slice(0, 2 * a); W = w.slice(0, a);
      for (i = 0; i < n; i += 2) { X.push(g[i], g[i + 1]); W.push(w[max(0, a - 1)] + (w[min(w.length - 1, b + 1)] - w[max(0, a - 1)]) * i / (n - 2)); }
      X = X.concat(L.slice(2 * b + 2)); W = W.concat(w.slice(b + 1));
      L.length = w.length = 0; for (i = 0; i < W.length; i++) { L.push(X[2 * i], X[2 * i + 1]); w.push(W[i]); }
    }
  }

  /* pistes : la polyligne devient une courbe souple, découpée tous les deux mètres, puis rangée par cases de 8 m */
  var INFLUENCE = 2.6;                                                        /* au-delà du bord de la piste, son profil ne compte plus (m) */
  function preparerPistes(carte) {
    var meta = carte.meta.pistes || [], brut = carte.pistes, np = brut ? floor(brut.length / 3) : 0, tresse = carte.plans && carte.plans.pistes === 3 && np !== 3, i, k, p, q, n, r;
    var X = [], Z = [], W = [], A = [], Q = [], liste = [], P, lg, pts, w, s, m, t, a, b, c, d, x, z, nc = carte.cote / 8, tete = new Int32Array(nc * nc + 1), corps, tour, i0, i1, j0, j1;
    function lu(champ, r) { return brut[tresse ? r * 3 + champ : champ * np + r] / 20; }
    for (p = 0; p < meta.length; p++) {
      m = meta[p]; pts = []; w = [];
      if (m.pts) for (i = 0; i < m.pts.length; i++) { pts.push(m.pts[i][0] - carte.x0, m.pts[i][1] - carte.z0); w.push(m.pts[i][2] || m.largeur || 3); }      /* cartes fabriquées */
      else for (i = m.debut; i < m.debut + m.n; i++) {
        x = lu(0, i); z = lu(1, i); k = pts.length;
        if (k && abs(pts[k - 2] - x) + abs(pts[k - 1] - z) < 0.06) continue;
        pts.push(x, z); w.push(lu(2, i));
      }
      if (w.length < 2) continue;
      if (carte.relief.fin && AXES[carte.id]) recentrer(AXES[carte.id], pts, w);
      q = liste.length; s = 0; lg = 0; n = X.length;
      for (i = 0; i < w.length; i++) lg += w[i];
      for (i = 0; i < w.length - 1; i++) {
        a = max(0, i - 1); b = i; c = i + 1; d = min(w.length - 1, i + 2);
        t = max(1, ceil(sqrt((pts[2 * c] - pts[2 * b]) * (pts[2 * c] - pts[2 * b]) + (pts[2 * c + 1] - pts[2 * b + 1]) * (pts[2 * c + 1] - pts[2 * b + 1])) / 2));
        for (k = i ? 1 : 0; k <= t; k++) {
          x = courbe(pts[2 * a], pts[2 * b], pts[2 * c], pts[2 * d], k / t); z = courbe(pts[2 * a + 1], pts[2 * b + 1], pts[2 * c + 1], pts[2 * d + 1], k / t);
          if (X.length > n) s += sqrt((x - X[X.length - 1]) * (x - X[X.length - 1]) + (z - Z[Z.length - 1]) * (z - Z[Z.length - 1]));
          X.push(x); Z.push(z); W.push((w[b] + (w[c] - w[b]) * k / t) / 2); A.push(s); Q.push(q);
        }
      }
      liste.push({ nom: m.nom || '', nature: m.nature === undefined ? N.gravier : m.nature, largeur: lg / w.length, longueur: s, debut: n, fin: X.length - 1, sentier: lg / w.length < 1.8 || !!carte.relief.fin && m.classe === 'sentier', importance: 0, bout0: 0, bout1: 0 });
      m = liste[q]; m.importance = m.nature === N.goudron ? 3 : m.nature === N.gravier ? 2 : m.sentier ? 0 : 1;
    }
    P = carte.P = { x: new Float64Array(X), z: new Float64Array(Z), w: new Float64Array(W), s: new Float64Array(A), q: new Int16Array(Q), g: new Int32Array(Q.length), liste: liste, nc: nc };
    n = X.length; coudes(P, n); tangentes(P, n);
    for (tour = 0; tour < 2; tour++) {
      for (k = 0; k < n - 1; k++) {
        if (P.q[k] !== P.q[k + 1]) continue;
        r = max(P.w[k], P.w[k + 1]) + INFLUENCE;
        i0 = max(0, floor((min(P.x[k], P.x[k + 1]) - r) / 8)); i1 = min(nc - 1, floor((max(P.x[k], P.x[k + 1]) + r) / 8));
        j0 = max(0, floor((min(P.z[k], P.z[k + 1]) - r) / 8)); j1 = min(nc - 1, floor((max(P.z[k], P.z[k + 1]) + r) / 8));
        for (b = j0; b <= j1; b++) for (a = i0; a <= i1; a++) { if (tour) corps[--tete[b * nc + a + 1]] = k; else tete[b * nc + a + 1]++; }
      }
      if (!tour) { for (k = 0; k < nc * nc; k++) tete[k + 1] += tete[k]; corps = new Int32Array(tete[nc * nc]); }
    }
    P.tete = new Int32Array(nc * nc + 1); for (k = 0; k < nc * nc; k++) P.tete[k] = tete[k + 1]; P.tete[nc * nc] = corps.length;      /* la case c commence en tete[c + 1] */
    P.corps = corps;
    for (q = 0; q < liste.length; q++) { liste[q].bout0 = fondu(P, q, liste[q].debut, carte); liste[q].bout1 = fondu(P, q, liste[q].fin, carte); }
  }
  /*
   * Sur quelle longueur (m) la piste q s'efface-t-elle à son bout, le point k ? Un bout libre se perd dans le terrain en cinq mètres ; celui qui débouche sur
   * une autre piste se fond dans la demi-largeur de celle-ci ; ceux qui se suivent bout à bout, ou s'arrêtent à la culée d'un pont, restent entiers (0) ; −1 : bout
   * à bout, mais c'est une piste moins importante qui prend la suite, il faut passer de l'une à l'autre peu à peu.
   */
  function fondu(P, q, k, carte) {
    var x = P.x[k], z = P.z[k], cote = carte.cote, ponts = carte.meta.ponts || [], pres = 1e9, large = 0, suite = -1, abouts = false, l, c, i, n, t, u, d, dx, dz, ux, uz;
    if (x < 5 || z < 5 || x > cote - 5 || z > cote - 5) return 0;
    for (i = 0; i < ponts.length; i++) {
      t = ponts[i]; u = (t.largeur || 5) / 2 + 6; dx = x + carte.x0; dz = z + carte.z0;
      if ((dx - t.x1) * (dx - t.x1) + (dz - t.z1) * (dz - t.z1) < u * u || (dx - t.x2) * (dx - t.x2) + (dz - t.z2) * (dz - t.z2) < u * u) return 0;
    }
    c = floor(z / 8) * P.nc + floor(x / 8); n = P.tete[c + 1];
    for (i = P.tete[c]; i < n; i++) {
      t = P.corps[i]; if (P.q[t] === q && abs(P.s[t] - P.s[k]) < 12) continue;
      dx = x - P.x[t]; dz = z - P.z[t]; ux = P.x[t + 1] - P.x[t]; uz = P.z[t + 1] - P.z[t]; u = (dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-9); u = u < 0 ? 0 : u > 1 ? 1 : u;
      dx -= u * ux; dz -= u * uz; d = sqrt(dx * dx + dz * dz); if (d > P.w[t] + 1.5) continue;
      l = P.liste[P.q[t]]; u = P.s[t] + (P.s[t + 1] - P.s[t]) * u;
      suite = max(suite, l.importance); if (u < 3 || u > l.longueur - 3) abouts = true;
      if (d < pres) { pres = d; large = P.w[t]; }
    }
    return abouts ? (suite < P.liste[q].importance ? -1 : 0) : pres > 1e8 ? 5 : pres < large - 0.8 ? large - pres : 0;
  }
  /*
   * Un coude trop serré pour la largeur de la piste la coupe en deux branches (P.g : numéro de branche), que le détail fond l'une dans l'autre : sans cela, le sol
   * sauterait d'un coup de part et d'autre de la bissectrice du virage.
   */
  function coudes(P, n) {
    var vire = new Float32Array(n), k, g = 0, a, b, c;
    for (k = 1; k < n - 1; k++) {
      if (P.q[k - 1] !== P.q[k] || P.q[k + 1] !== P.q[k]) continue;
      a = k > 1 && P.q[k - 2] === P.q[k] ? k - 2 : k - 1; b = k < n - 2 && P.q[k + 2] === P.q[k] ? k + 2 : k + 1;
      c = abs(Math.atan2(P.x[a + 1] - P.x[a], P.z[a + 1] - P.z[a]) - Math.atan2(P.x[b] - P.x[b - 1], P.z[b] - P.z[b - 1])); vire[k] = c > Math.PI ? 2 * Math.PI - c : c;
    }
    for (k = 0; k < n; k++) {
      if (k && P.q[k] !== P.q[k - 1]) g++;
      else if (vire[k] > 0.85 && vire[k] * (P.w[k] + 0.95) > 4.5 && vire[k] >= vire[k - 1] && vire[k] > vire[k + 1] && (k < 2 || vire[k] >= vire[k - 2]) && (k > n - 3 || vire[k] > vire[k + 2])) g++;
      P.g[k] = g;
    }
  }
  /*
   * Direction de l'axe aux deux bouts de chaque tronçon (P.t : quatre valeurs, vecteurs unitaires) : deux tronçons qui se suivent partagent celle de leur sommet, si bien
   * que le travers de la piste tourne peu à peu dans un virage, au lieu de sauter à chaque sommet. P.v : 1 s'il y a un tronçon avant dans la branche, plus 2 s'il y en a un après.
   */
  function tangentes(P, n) {
    var t = P.t = new Float64Array(4 * n), v = P.v = new Uint8Array(n), L = new Float64Array(n), k, a, b, c;
    for (k = 0; k < n - 1; k++) {
      if (P.q[k] !== P.q[k + 1]) continue;
      a = P.x[k + 1] - P.x[k]; b = P.z[k + 1] - P.z[k]; L[k] = c = sqrt(a * a + b * b) + 1e-9; t[4 * k] = t[4 * k + 2] = a / c; t[4 * k + 1] = t[4 * k + 3] = b / c;
    }
    for (k = 1; k < n - 1; k++) {
      if (P.q[k - 1] !== P.q[k] || P.q[k + 1] !== P.q[k] || P.g[k - 1] !== P.g[k]) continue;
      a = (P.x[k] - P.x[k - 1]) / L[k - 1] * L[k] + (P.x[k + 1] - P.x[k]) / L[k] * L[k - 1]; b = (P.z[k] - P.z[k - 1]) / L[k - 1] * L[k] + (P.z[k + 1] - P.z[k]) / L[k] * L[k - 1]; c = sqrt(a * a + b * b);
      if (c < 1e-6) continue;
      t[4 * k - 2] = t[4 * k] = a / c; t[4 * k - 1] = t[4 * k + 1] = b / c; v[k - 1] |= 2; v[k] |= 1;
    }
  }
  /*
   * La grille nat (n × n nœuds, un tous les « pas » mètres) sans les débords des chaussées → carte.natureSol, à 2 m, et carte.natureFine, au mètre. Au pas de 2 m, le goudron ou l'empierré d'une piste dépasse en dents ses vrais bords, que le
   * profil dessine au centimètre : à moins de trois mètres du bord, la grille prend la nature d'à côté. Un vrai parking, une cour, une route qui n'est pas dans la liste
   * gardent la leur, et restent soudés à la chaussée. Une nature à la fois (quoi), le goudron d'abord ; nat est la grille d'origine, S où l'on en est (jamais retouchée : une copie est rendue).
   */
  function sansDebords(carte, nat, S, n2, pas, quoi) {
    var P = carte.P, pres = null, k, i, j, q, l, r, t, dx, dz, ux, uz, liste = [], neuf, tour, m, b, v;
    for (k = 0; k < P.x.length - 1; k++) {
      if (P.q[k] !== P.q[k + 1] || P.liste[P.q[k]].nature !== quoi) continue;
      if (!pres) { pres = new Uint8Array(n2 * n2); S = S.slice(); }
      r = max(P.w[k], P.w[k + 1]) + 3; ux = P.x[k + 1] - P.x[k]; uz = P.z[k + 1] - P.z[k]; l = ux * ux + uz * uz + 1e-9;
      for (j = max(0, ceil((min(P.z[k], P.z[k + 1]) - r) / pas)); j <= min(n2 - 1, floor((max(P.z[k], P.z[k + 1]) + r) / pas)); j++)
        for (i = max(0, ceil((min(P.x[k], P.x[k + 1]) - r) / pas)); i <= min(n2 - 1, floor((max(P.x[k], P.x[k + 1]) + r) / pas)); i++) {
          q = j * n2 + i; if (pres[q] === quoi || nat[q] !== quoi) continue;
          dx = pas * i - P.x[k]; dz = pas * j - P.z[k]; t = borne((dx * ux + dz * uz) / l, 0, 1); dx -= t * ux; dz -= t * uz;
          if (dx * dx + dz * dz < r * r) { pres[q] = quoi; liste.push(q); }
        }
    }
    /* quatre mètres de proche en proche depuis ce qui est vraiment revêtu loin de la chaussée */
    for (tour = 0; tour < 4 / pas; tour++) {
      neuf = [];
      for (m = 0; m < liste.length; m++) { q = liste[m]; if (pres[q] === quoi && voisine(q, revetue) >= 0) neuf.push(q); }
      for (m = 0; m < neuf.length; m++) pres[neuf[m]] = 0;
    }
    liste = liste.filter(encore);
    /* de la rive vers l'axe, chaque nœud prend la nature d'un voisin déjà rendu au terrain */
    for (tour = 0; tour < 18 / pas && liste.length; tour++) {
      neuf = []; b = [];
      for (m = 0; m < liste.length; m++) { q = liste[m]; v = voisine(q, rendue); if (v >= 0) { neuf.push(q); b.push(S[v]); } }
      if (!neuf.length) break;
      for (m = 0; m < neuf.length; m++) { S[neuf[m]] = b[m]; pres[neuf[m]] = 0; }
      liste = liste.filter(encore);
    }
    return S;
    function encore(q) { return pres[q] === quoi; }
    function revetue(v) { return nat[v] === quoi && pres[v] !== quoi; }
    function rendue(v) { return pres[v] !== quoi && S[v] !== N.pierre && S[v] !== N.bois && S[v] !== N.goudron && (S[v] !== quoi || nat[v] === quoi); }
    function voisine(q, bon) {
      var i = q % n2, j = (q - i) / n2;
      if (i > 0 && bon(q - 1)) return q - 1; if (j > 0 && bon(q - n2)) return q - n2; if (i < n2 - 1 && bon(q + 1)) return q + 1; if (j < n2 - 1 && bon(q + n2)) return q + n2;
      return -1;
    }
  }
  /* relief lissé (spline) au point (x, z) compté depuis le coin */
  var WD = new Float64Array(8);
  function assise(rel, x, z) {
    var h = rel.h, n = rel.n, ci = floor(x), cj = floor(z), q, r, y = 0;
    ci = ci < 1 ? 1 : ci > n - 3 ? n - 3 : ci; cj = cj < 1 ? 1 : cj > n - 3 ? n - 3 : cj; poidsLisses(x - ci, WD, 0); poidsLisses(z - cj, WD, 4);
    for (r = 0; r < 4; r++) { q = (cj - 1 + r) * n + ci - 1; y += (h[q] * WD[0] + h[q + 1] * WD[1] + h[q + 2] * WD[2] + h[q + 3] * WD[3]) * WD[4 + r]; }
    return rel.zero + rel.unite * y;
  }
  function courbe(a, b, c, d, t) { return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a))); }
  /*
   * L'humeur d'une piste change le long du chemin. Vingt-deux canaux, un relevé tous les 50 cm, 0..255 (sel et longueur d'onde de chaque bruit) :
   *   0, 1 bords gauche et droit (en grand : jamais de festons)  2 état  3 sinuosité des traces  4 tôle ondulée  5, 6 ornières gauche et droite  7 herbe au milieu  8, 9, 10 rigole : force,
   *   place, largeur  11 roche affleurante  12, 13 bourrelets  14 seconde voie des pistes larges
   * et deux que donne la carte, lissés sur trois mètres : les deux ornières sont donc dans le même état, et il ne change que peu à peu
   *   15 humidité du sol sur l'axe  16 bourbier : la grille des natures met de la boue sur l'axe même (jamais par hasard : une piste humide reste portante)
   * puis   17 écart des deux ornières  18, 19 ornière gauche, ornière droite : creusée ou interrompue ; et, tirés du tracé :
   *   20 virage (128 : droit ; plus : à droite)  21 point bas, où l'eau s'arrête
   */
  var NK = 22, HUMIDE = 15, VASE = 16, ECART = 17, CREUSE = 18, VIRAGE = 20, BAS = 21, ONDES = [17, 19, 41, 23, 36, 7, 7, 27, 31, 8.5, 5, 19, 5.5, 5.5, 47], ONDES2 = [11, 12, 9];
  function canauxPistes(carte, T, debut, fin) {
    var P = carte.P, n2 = carte.cote / 2 + 1, n4 = carte.cote / 4 + 1, q, l, n = 0, k, c, t, a, f, u, v, AL = T.AL, K, x, z, i, j, h = carte.humide, HB, MB, LA, LX, LZ, LW, LD, fin50 = !!carte.relief.fin;
    if (debut === 0) {
      P.c0 = new Int32Array(P.liste.length); P.axes = [];
      for (q = 0; q < P.liste.length; q++) { P.c0[q] = n; n += ceil(P.liste[q].longueur * 2) + 2; }
      P.canaux = new Uint8Array(n * NK);
    }
    K = P.canaux;
    for (q = ceil(P.liste.length * debut); q < P.liste.length * fin; q++) {
      l = ceil(P.liste[q].longueur * 2) + 2;
      for (c = 0; c < HUMIDE; c++) for (k = 0; k < l; k++) {
        t = k / 2 / ONDES[c]; a = floor(t); f = t - a; u = AL[rang(a, q, 401 + c)]; v = AL[rang(a + 1, q, 401 + c)]; u += (v - u) * f * f * (3 - 2 * f);
        if (c === 2) { t = k / 28; a = floor(t); f = t - a; v = AL[rang(a, q, 431)]; v += (AL[rang(a + 1, q, 431)] - v) * f * f * (3 - 2 * f); u = 0.62 * u + 0.38 * v; }
        K[(P.c0[q] + k) * NK + c] = u * 255 + 0.5;
      }
      for (c = 0; c < 3; c++) for (k = 0; k < l; k++) { t = k / 2 / ONDES2[c]; a = floor(t); f = t - a; u = AL[rang(a, q, 421 + c)]; v = AL[rang(a + 1, q, 421 + c)]; K[(P.c0[q] + k) * NK + ECART + c] = (u + (v - u) * f * f * (3 - 2 * f)) * 255 + 0.5; }
      HB = new Float32Array(l); MB = new Float32Array(l); LA = new Float64Array(l); LX = new Float32Array(l); LZ = new Float32Array(l); LW = new Float32Array(l); LD = null;
      for (c = P.liste[q].debut, k = 0; k < l; k++) {
        while (c < P.liste[q].fin - 1 && P.s[c + 1] < k / 2) c++;
        t = borne((k / 2 - P.s[c]) / (P.s[c + 1] - P.s[c] + 1e-9), 0, 1); x = P.x[c] + (P.x[c + 1] - P.x[c]) * t; z = P.z[c] + (P.z[c + 1] - P.z[c]) * t;
        i = borne(Math.round(x / 2), 0, n2 - 1); j = borne(Math.round(z / 2), 0, n2 - 1); MB[k] = carte.nature[j * n2 + i] === N.boue ? 255 : 0; LA[k] = assise(carte.relief, x, z) - carte.relief.zero; LX[k] = x; LZ[k] = z; LW[k] = P.w[c] + (P.w[c + 1] - P.w[c]) * t;
        i = borne(floor(x / 4), 0, n4 - 2); j = borne(floor(z / 4), 0, n4 - 2); u = borne(x / 4 - i, 0, 1); v = borne(z / 4 - j, 0, 1); i += j * n4;
        HB[k] = (h[i] * (1 - u) + h[i + 1] * u) * (1 - v) + (h[i + n4] * (1 - u) + h[i + n4 + 1] * u) * v;
      }
      for (k = 0; k < l; k++) {
        for (u = v = 0, a = -3; a <= 3; a++) { f = (4 - (a < 0 ? -a : a)) / 16; i = borne(k + a, 0, l - 1); u += f * HB[i]; v += f * MB[i]; }
        K[(P.c0[q] + k) * NK + HUMIDE] = u + 0.5; K[(P.c0[q] + k) * NK + VASE] = v + 0.5;
        /* le virage : de combien le cap tourne en six mètres (rayon de 12 m : tout) ; le point bas : l'axe y passe sous ses abords à 6 m, ou bien il est à plat */
        i = max(0, k - 6); j = min(l - 1, k + 6); u = LX[k] - LX[i]; v = LZ[k] - LZ[i]; x = LX[j] - LX[k]; z = LZ[j] - LZ[k]; t = Math.atan2(u * z - v * x, u * x + v * z + 1e-9) / 3;
        K[(P.c0[q] + k) * NK + VIRAGE] = 128 + 127 * borne(t * 12, -1, 1);
        i = max(0, k - 12); j = min(l - 1, k + 12); t = abs(LA[j] - LA[i]) / (0.5 * (j - i) + 1e-9); u = (LA[i] * (j - k) + LA[j] * (k - i)) / (j - i + 1e-9) - LA[k];
        K[(P.c0[q] + k) * NK + BAS] = 255 * max(lisse(0.02, 0.14, u) * (1 - lisse(0.05, 0.12, t)), 0.55 * (1 - lisse(0.008, 0.028, t)));
      }
      c = P.liste[q]; c.assiette = c.devers = c.bosses = c.raccord = null;
      if (c.nature === N.goudron) {
        if (fin50) LD = devers(carte.relief, LX, LZ, LW, l - 2);
        versLesPonts(carte, LX, LZ, LA, LD, l - 2); c.assiette = adoucie(LA, l - 2); if (LD) c.devers = avance(LD);
      } else if (fin50) { c.bosses = bosses(carte.relief, LX, LZ, LW); P.axes[q] = [LX, LZ]; }
    }
  }
  /* un relevé tous les 50 cm, rendu avec un relevé d'avance (indice 0 : 50 cm avant le début), comme adoucie */
  function avance(A) { var R = new Float32Array(A.length + 2); R.set(A, 1); R[0] = A[0]; R[A.length + 1] = A[A.length - 1]; return R; }
  /* la droite d'équerre au relevé k d'un axe, vers la droite (vecteur unitaire) → DROITE */
  var DROITE = new Float64Array(2);
  function equerre(LX, LZ, k) {
    var a = k > 0 ? k - 1 : 0, b = k < LX.length - 1 ? k + 1 : k, u = LX[b] - LX[a], v = LZ[b] - LZ[a], l = sqrt(u * u + v * v);
    if (l > 0.05) { DROITE[0] = -v / l; DROITE[1] = u / l; }                 /* au bout, deux relevés se confondent : la direction d'avant vaut encore */
  }
  /*
   * Le dévers d'une route : sa pente en travers, positive si elle monte à droite. Une épingle en a jusqu'à quinze pour cent ; remise à plat, elle passait un demi-mètre au-dessus ou au-dessous de ses vrais
   * bords, et le chemin qui la rejoint y trouvait une marche. Une droite par relevé, tirée de neuf points du laser à 50 cm ; la médiane de seize mètres écarte les voitures, les murets, les herbes du
   * bord ; une moyenne de dix mètres l'adoucit. Aux deux bouts, la mesure du lieu même : la route qui suit part de là aussi.
   */
  function devers(rel, LX, LZ, LW, fin) {
    var l = LX.length, D = new Float32Array(l), M = new Float32Array(l), R = new Float32Array(l), tri = new Float32Array(33), n = rel.n - 5, k, i, e, w, s, p, q, x, z;
    for (k = 0; k < l; k++) {
      equerre(LX, LZ, k); s = p = 0;
      for (i = -4; i < 5; i++) {
        if (!i) continue;
        e = i * 0.21 * LW[k]; x = LX[k] + DROITE[0] * e; z = LZ[k] + DROITE[1] * e; if (x < 2 || z < 2 || x > n || z > n) continue;
        s += e * vive(rel, x, z); s -= e * rel.zero; p += e * e;
      }
      D[k] = p > 0 ? borne(s / p, -0.18, 0.18) : 0;
    }
    for (k = 0; k < l; k++) { w = max(0, min(16, k, fin - k)); for (i = -w; i <= w; i++) tri[i + w] = D[k + i]; M[k] = w ? tri.subarray(0, 2 * w + 1).sort()[w] : D[k]; }
    for (k = 0; k < l; k++) { w = max(0, min(10, k, fin - k)); for (s = p = 0, i = -w; i <= w; i++) { q = 1 - i * i / ((w + 1) * (w + 1)); q *= q; p += q; s += q * M[k + i]; } R[k] = s / p; }
    return R;
  }
  /*
   * Ce que la spline au mètre efface d'une piste et que le laser à 50 cm a vu : les revers d'eau, les dos d'âne, les saignées (d'une bosse de trois mètres de long, elle ne garde que la moitié). Trois lignes,
   * l'axe et 0,55 fois la demi-largeur de chaque côté, si bien qu'une bosse en biais reste en biais ; un relevé tous les 50 cm, moyenné sur 50 cm de large : laser moins spline. Sa part lente (huit
   * mètres) est la vraie place de la plate-forme dans le versant ; le reste ne passe que là où il dépasse trois centimètres à la ronde : plus petit, c'est le grain du laser. Rendu avec un relevé
   * d'avance, prêt pour la spline quadratique de surPiste, qui en gardait neuf dixièmes : ce qu'elle rabote est rajouté ici.
   */
  function bosses(rel, LX, LZ, LW) {
    var l = LX.length, D = new Float32Array(3 * l), V = new Float32Array(3 * l), g = new Float32Array(l), R = new Float32Array(3 * l + 6), n = rel.n - 5, k, i, r, a, b, e, s, p, w, x, z;
    for (k = 0; k < l; k++) {
      equerre(LX, LZ, k);
      for (r = 0; r < 3; r++) {
        for (s = 0, i = -1; i < 2; i++) {
          e = (r - 1) * 0.55 * LW[k] + i * 0.25; x = LX[k] + DROITE[0] * e; z = LZ[k] + DROITE[1] * e;
          if (x > 2 && z > 2 && x < n && z < n) s += vive(rel, x, z) - assise(rel, x, z);
        }
        D[3 * k + r] = s / 3;
      }
    }
    for (k = 0; k < l; k++) {                                                  /* la part lente, puis la plus forte bosse des trois lignes */
      a = max(-8, -k); b = min(8, l - 1 - k);
      for (r = 0; r < 3; r++) { for (s = p = 0, i = a; i <= b; i++) { w = 1 - i * i / 81; p += w; s += w * D[3 * (k + i) + r]; } V[3 * k + r] = s / p; e = abs(D[3 * k + r] - s / p); if (e > g[k]) g[k] = e; }
    }
    for (k = 0; k < l; k++) {
      for (s = p = 0, i = max(-5, -k); i <= min(5, l - 1 - k); i++) {          /* ouvert à un mètre et demi autour d'elle, refermé en un mètre */
        for (e = 0, a = max(0, k + i - 3); a <= min(l - 1, k + i + 3); a++) if (g[a] > e) e = g[a];
        w = 6 - (i < 0 ? -i : i); p += w; s += w * lisse(0.022, 0.040, e);
      }
      s /= p; for (r = 0; r < 3; r++) R[3 * k + 3 + r] = V[3 * k + r] + s * (D[3 * k + r] - V[3 * k + r]);
    }
    for (r = 0; r < 3; r++) {
      for (k = 0; k < l; k++) D[3 * k + r] = R[3 * k + 3 + r];
      for (k = 1; k < l - 1; k++) R[3 * k + 3 + r] -= 0.125 * (D[3 * k - 3 + r] - 2 * D[3 * k + r] + D[3 * k + 3 + r]);
      R[r] = R[3 + r]; R[3 * l + 3 + r] = R[3 * l + r];
    }
    return R;
  }
  /*
   * Un chemin qui rejoint une route, ou la traverse, y arrive de niveau : sur la chaussée, il en prend l'altitude ; au-delà, l'écart s'efface en trois mètres, un de plus tous les douze centimètres à rattraper.
   * Sans cela, là où l'assiette de la route s'écarte du terrain, il restait une marche à son bord.
   */
  function raccorder(carte) {
    var P = carte.P, rel = carte.relief, q, m, X, Z, l, k, c, i, t, d, e, x, z, ux, uz, R, D, dedans, y, a, b, fa, fb, u;
    for (q = 0; q < P.liste.length; q++) {
      m = P.liste[q]; if (!P.axes[q]) continue;
      X = P.axes[q][0]; Z = P.axes[q][1]; l = X.length; D = R = null;
      for (k = 0; k < l; k++) {
        x = X[k]; z = Z[k]; c = floor(z / 8) * P.nc + floor(x / 8); if (x < 2 || z < 2 || x > rel.n - 5 || z > rel.n - 5) continue;
        for (e = 0.35, b = -1, i = P.tete[c]; i < P.tete[c + 1]; i++) {
          t = P.corps[i]; if (!P.liste[P.q[t]].devers) continue;
          ux = P.x[t + 1] - P.x[t]; uz = P.z[t + 1] - P.z[t]; u = ((x - P.x[t]) * ux + (z - P.z[t]) * uz) / (ux * ux + uz * uz + 1e-9); u = u < 0 ? 0 : u > 1 ? 1 : u;
          d = sqrt((x - P.x[t] - u * ux) * (x - P.x[t] - u * ux) + (z - P.z[t] - u * uz) * (z - P.z[t] - u * uz)) - P.w[t] - (P.w[t + 1] - P.w[t]) * u; if (d < e) { e = d; b = t; a = u; }
        }
        if (b < 0) continue;
        if (!D) { D = new Float32Array(l); dedans = new Uint8Array(l); }
        ux = P.x[b + 1] - P.x[b]; uz = P.z[b + 1] - P.z[b]; d = sqrt(ux * ux + uz * uz) + 1e-9; e = ((z - P.z[b]) * ux - (x - P.x[b]) * uz) / d; y = assise(rel, x, z) - rel.zero;
        D[k] = (planDeRoute(P.liste[P.q[b]], (P.s[b] + (P.s[b + 1] - P.s[b]) * a) * 2, e) - y) * PLAN - m.bosses[3 * k + 4]; dedans[k] = 1;
      }
      if (!D) continue;
      R = new Float32Array(l);
      for (k = 0; k < l; k++) {
        if (dedans[k]) { R[k] = D[k]; continue; }
        for (a = k - 1; a >= 0 && k - a < 24 && !dedans[a]; a--); for (b = k + 1; b < l && b - k < 24 && !dedans[b]; b++);
        fa = a >= 0 && dedans[a] ? 1 - lisse(0, 6 + 17 * abs(D[a]), k - a) : 0; fb = b < l && dedans[b] ? 1 - lisse(0, 6 + 17 * abs(D[b]), b - k) : 0;
        if (fa + fb > 0) R[k] = ((fa ? fa * D[a] : 0) + (fb ? fb * D[b] : 0)) / max(1, fa + fb);
      }
      m.raccord = avance(R);
    }
    P.axes = null;
  }
  /* altitude (m, au-dessus du zéro du relief) du plan d'une route, t demi-mètres après son début et e mètres à droite de son axe ; PLAN : la part qu'elle en prend, le reste suit le terrain */
  var PLAN = 0.90;
  function planDeRoute(r, t, e) {
    var p, a = r.assiette, d = r.devers, u, v, w;
    t += 0.5; p = floor(t); t -= p; u = 0.5 * (1 - t) * (1 - t); v = 0.5 + t - t * t; w = 0.5 * t * t; if (p > a.length - 3) p = a.length - 3;
    return u * a[p] + v * a[p + 1] + w * a[p + 2] + e * (u * d[p] + v * d[p + 1] + w * d[p + 2]);
  }
  /* une route qui finit à la culée d'un pont y arrive, en sept mètres, à la hauteur de sa chaussée : le laser, qui voit déjà le vide, la ferait plonger de vingt centimètres */
  function versLesPonts(carte, X, Z, A, D, fin) {
    var L = carte.meta.ponts || [], i, b, q, k, p, u, v, x, z, y, l, t;
    for (i = 0; i < L.length; i++) for (b = 0; b < 4; b++) {
      p = L[i]; u = p.x2 - p.x1; v = p.z2 - p.z1; l = sqrt(u * u + v * v) + 1e-9; u /= l; v /= l; y = (b > 1 ? p.y2 : p.y1) - carte.relief.zero; k = b & 1 ? fin : 0;
      x = X[k] + carte.x0 - (b > 1 ? p.x2 : p.x1); z = Z[k] + carte.z0 - (b > 1 ? p.z2 : p.z1);
      if (abs(x * u + z * v) > 1.5 || abs(z * u - x * v) > (p.largeur || 6) / 2) continue;
      for (q = 0; q < 14 && q <= fin; q++) { k = b & 1 ? fin - q : q; t = 1 - q / 14; t *= t * (3 - 2 * t); A[k] += (y - A[k]) * t; if (D) D[k] *= 1 - t; }
    }
  }
  /*
   * L'assiette d'une route : l'altitude A de son axe, relevée tous les 50 cm, moyennée sur seize mètres, sans les creux et les bosses que le laser lui prête (il voit les
   * voitures, les murets et les herbes du bord). Inchangée aux deux bouts, où une autre piste prend la suite. Rendue avec un relevé d'avance (indice 0 : 50 cm avant le début).
   */
  function adoucie(A, fin) {
    var R = new Float32Array(A.length + 2), k, i, w, p, q, y;
    for (k = 0; k < A.length; k++) {
      w = min(16, k, fin - k); y = p = 0;
      for (i = -w; i <= w; i++) { q = 1 - i * i / ((w + 1) * (w + 1)); q *= q; p += q; y += q * (A[k + i] - A[k]); }
      R[k + 1] = A[k] + (w > 0 ? borne(y / p, -0.4, 0.4) : 0);
    }
    R[0] = R[1]; R[A.length + 1] = R[A.length];
    return R;
  }

  /* murs en mètres du monde ; la roche du pays : celle qui domine */
  function preparerLieux(carte) {
    var m = carte.meta, b = carte.murs, n = m.nMurs === undefined ? (b ? floor(b.length / 7) : 0) : m.nMurs, tresse = carte.plans && carte.plans.murs === 7 && n !== 1, L = [], i, c = [0, 0], k;
    function lu(champ, r) { return b[tresse ? r * 7 + champ : champ * n + r]; }
    if (m.murs) L = m.murs.slice();
    else for (i = 0; i < n; i++) L.push({ x: carte.x0 + lu(0, i) / 20, z: carte.z0 + lu(1, i) / 20, cap: lu(2, i) / 100, l: lu(3, i) / 20, L: lu(4, i) / 20, y0: lu(5, i) / 20, y1: lu(6, i) / 20 });
    carte.lesMurs = L;
    for (k = 0; k < carte.nature.length; k += 3) if (carte.nature[k] < 2) c[carte.nature[k]]++;
    if (carte.roche === undefined) carte.roche = c[1] > c[0] ? N.rhyolite : N.calcaire;
  }
  /* chaque champ labouré a ses sillons le long de ses bords, dans le sens de sa longueur (milliradians, par case de 8 m) */
  function preparerChamps(carte) {
    var nat = carte.nature, n2 = carte.cote / 2 + 1, nc = carte.cote / 8, vu = null, pile = [], k, q, i, j, n, sx, sz, xx, zz, xz, liste, a, H = new Float64Array(36), b, c, d, gx, gz;
    function voir(r) { if (!vu[r] && nat[r] === N.labour) { vu[r] = 1; pile.push(r); } }
    carte.champ = null;
    for (k = 0; k < n2 * n2; k++) {
      if (nat[k] !== N.labour) continue;
      if (!vu) { vu = new Uint8Array(n2 * n2); carte.champ = new Int16Array(nc * nc); }
      if (vu[k]) continue;
      vu[k] = 1; pile.push(k); liste = []; sx = sz = xx = zz = xz = 0;
      while (pile.length) {
        q = pile.pop(); i = q % n2; j = (q - i) / n2; liste.push(q); sx += i; sz += j; xx += i * i; zz += j * j; xz += i * j;
        if (i > 0) voir(q - 1); if (i < n2 - 1) voir(q + 1); if (j > 0) voir(q - n2); if (j < n2 - 1) voir(q + n2);
      }
      n = liste.length; xx = xx / n - sx * sx / n / n; zz = zz / n - sz * sz / n / n; xz = xz / n - sx * sz / n / n;
      a = 0.5 * Math.atan2(2 * xz, xx - zz);                                  /* sa longueur */
      /* ses bords : de quel côté penche le champ, vu de chaque point ; relevé par tranches de 5°, un bord et celui d'équerre comptant ensemble */
      H.fill(0);
      for (q = 0; q < n; q++) {
        i = liste[q] % n2; j = (liste[q] - i) / n2; gx = gz = 0;
        for (c = max(-2, -j); c <= 2 && j + c < n2; c++) for (b = max(-2, -i); b <= 2 && i + b < n2; b++) if (nat[liste[q] + c * n2 + b] === N.labour) { gx += b; gz += c; }
        d = sqrt(gx * gx + gz * gz); if (d > 7) H[floor(Math.atan2(gz, gx) / Math.PI * 36 + 72.5) % 36] += d;
      }
      for (q = 0, d = 0; q < 36; q++) { c = 0; for (b = -2; b <= 2; b++) c += (3 - abs(b)) * (H[(q + b + 36) % 36] + 0.7 * H[(q + b + 54) % 36]); if (c > d) { d = c; i = q; } }
      if (d > 0) {
        for (gx = gz = 0, b = -2; b <= 2; b++) { c = H[(i + b + 36) % 36] + 0.7 * H[(i + b + 54) % 36]; gx += c; gz += c * b; }
        d = (i + gz / (gx + 1e-9)) * Math.PI / 36; c = (a - d) / (Math.PI / 2); a = d + Math.round(c) * Math.PI / 2;      /* des deux sens d'équerre, celui de la longueur */
      }
      a = Math.round((a + Math.PI / 2) * 1000);                               /* en travers des sillons */
      for (q = 0; q < n; q++) { i = min(nc - 1, (liste[q] % n2) >> 2); j = min(nc - 1, floor(liste[q] / n2) >> 2); carte.champ[j * nc + i] = a; }
    }
  }

  /* ================================================================== 8. le détail du sol, point par point */
  /* poids d'interpolation (Mitchell et Netravali : passe tout près des mesures, sans rebond) et leur version lissée (spline), pour l'assiette des pistes */
  function poids(t, w, o) {
    var t2 = t * t, t3 = t2 * t;
    w[o] = (1 - 9 * t + 15 * t2 - 7 * t3) / 18; w[o + 1] = (16 - 36 * t2 + 21 * t3) / 18; w[o + 2] = (1 + 9 * t + 27 * t2 - 21 * t3) / 18; w[o + 3] = (7 * t3 - 6 * t2) / 18;
  }
  function poidsLisses(t, w, o) {
    var t2 = t * t, t3 = t2 * t;
    w[o] = (1 - 3 * t + 3 * t2 - t3) / 6; w[o + 1] = (4 - 6 * t2 + 3 * t3) / 6; w[o + 2] = (1 + 3 * t + 3 * t2 - 3 * t3) / 6; w[o + 3] = t3 / 6;
  }
  /* poids pour les nœuds à 50 cm (Catmull et Rom) : la surface passe par chaque mesure, sa pente est continue */
  function poidsVifs(t, w, o) {
    var t2 = t * t, t3 = t2 * t;
    w[o] = (2 * t2 - t - t3) / 2; w[o + 1] = (2 - 5 * t2 + 3 * t3) / 2; w[o + 2] = (t + 4 * t2 - 3 * t3) / 2; w[o + 3] = (t3 - t2) / 2;
  }
  /*
   * vive : le relief du laser à 50 cm au point (x, z) compté depuis le coin, à plus de deux mètres du bord de la carte ; la même surface que point(). Poids des nœuds à 50 cm (WX, 0..3 et 4..7), reportés
   * sur les cinq nœuds au mètre qui les prévoient (8..12 et 13..17)
   */
  var WX = new Float64Array(18);
  function reporte(t, o, p) {
    var c = t < 0.5 ? 0 : 1, a, b, d, e;
    poidsVifs(2 * t - c, WX, o); a = WX[o]; b = WX[o + 1]; d = WX[o + 2]; e = WX[o + 3];
    if (c) { WX[p] = -b * 0.0625; WX[p + 1] = a + (9 * b - e) * 0.0625; WX[p + 2] = d + 9 * (b + e) * 0.0625; WX[p + 3] = (9 * e - b) * 0.0625; WX[p + 4] = -e * 0.0625; }
    else { WX[p] = -a * 0.0625; WX[p + 1] = (9 * a - d) * 0.0625; WX[p + 2] = b + 9 * (a + d) * 0.0625; WX[p + 3] = e + (9 * d - a) * 0.0625; WX[p + 4] = -d * 0.0625; }
    return c;
  }
  function vive(rel, x, z) {
    var ci = floor(x), cj = floor(z), h = rel.h, n = rel.n, F = rel.fin.e, m = rel.fin.n, a = reporte(x - ci, 0, 8), b = reporte(z - cj, 4, 13), j, q, y = 0, e = 0;
    for (j = 0, q = (cj - 2 + b) * n + ci - 2 + a; j < 5; j++, q += n) y += (h[q] * WX[8] + h[q + 1] * WX[9] + h[q + 2] * WX[10] + h[q + 3] * WX[11] + h[q + 4] * WX[12]) * WX[13 + j];
    for (j = 0, q = (2 * cj - 1 + b) * m + 2 * ci - 1 + a; j < 4; j++, q += m) e += (F[q] * WX[0] + F[q + 1] * WX[1] + F[q + 2] * WX[2] + F[q + 3] * WX[3]) * WX[4 + j];
    return rel.zero + rel.unite * y + rel.fin.unite * e;
  }
  /*
   * Detail(carte, T, options) → {point(i, j, R), base(x, z), …} : hauteur, nature, creux et humidité du point entier (i, j) compté depuis le coin.
   * R : 0 hauteur (m, arrondie au 1/4096 pour que les ornières s'y ajoutent sans reste), 1 nature, 2 creux 0..1 (fond de fissure, pied de pierre), 3 humidité.
   */
  var ARRONDI = 4096;
  function Detail(carte, T, options) {
    var rel = carte.relief, h = rel.h, N1 = rel.n, U = rel.unite, H0 = rel.zero, nat = carte.natureSol, n2 = carte.cote / 2 + 1, G = carte.G, nG = carte.nG, P = carte.P, humide = carte.humide,
      n4 = carte.cote / 4 + 1, nCases = P.nc, ROCHE = carte.roche, avec = options.detail !== false, pluie = options.humidite || 0, troncs = options.troncs, DEP = carte.meta.departs || [], TROUS = options.bourbiers || [],
      CHAMP = carte.champ, KA = P.canaux;
    /* la haute finesse : écarts à 50 cm (FE), natures au mètre (GN, de côté NN, PN nœuds par mètre). Sans elle, tout se passe comme avant, au mètre et à deux mètres */
    var FINE = rel.fin || null, FE = FINE ? FINE.e : null, NF = FINE ? FINE.n : 0, UF = FINE ? FINE.unite : 0, GN = FINE && carte.natureFine || nat, NN = GN === nat ? n2 : N1, PN = GN === nat ? 0.5 : 1,
      DEVIE = GN === nat ? [0.62, 0.75, 0.26, 0] : [0, 0.42, 0.28, 0.12], D32 = DEVIE[0], D16 = DEVIE[1], D8 = DEVIE[2], D4 = DEVIE[3], PORTE = GN === nat ? 2 : 1,
      LEVRE = CALCAIRE_MENU[3], FENTE = CALCAIRE_MENU[4], KC = FINE ? CALCAIRE_FIN : CALCAIRE_GROS, CP = KC[0], CW = KC[1], CN = KC[2], CL = KC[3], CF = KC[4], CD = KC[5], KR = FINE ? RHYOLITE_FIN : RHYOLITE_GROS, HP = KR[0], HW = KR[1], HN = KR[2], HL2 = KR[3], HF = KR[4], HB = KR[5];
    var AL = T.AL, CO = T.CO, Q4 = T.Q4, Q8 = T.Q8, Q16 = T.Q16, Q32 = T.Q32, LD = T.lapiaz.D, LP = T.lapiaz.P, LX = T.lapiaz.X, LZ = T.lapiaz.Z, LR = T.lapiaz.R,
      RD = T.rhyolite.D, RP = T.rhyolite.P, RX = T.rhyolite.X, RZ = T.rhyolite.Z, GALETS = T.galets, GROS = T.gros, CAILLOUX = T.cailloux, BLOCS = T.blocs, TOUFFES = T.touffes, PIERRES = T.pierres, TRACES = T.traces, BOIS = T.bois, NIVC = carte.relief.fin ? T.niveauCF : T.niveauC, NIVM = T.niveauCM, NIVR = carte.relief.fin ? T.niveauRF : T.niveauR;
    var CAILLOUXF = FINE ? T.caillouxF : CAILLOUX, BLOCSF = FINE ? T.blocsF : BLOCS;
    var WP = new Float64Array(32), WL = new Float64Array(32), WV = new Float64Array(16), wx = new Float64Array(8), k;
    for (k = 0; k < 8; k++) { poids(k / 8, WP, k * 4); poidsLisses(k / 8, WL, k * 4); }
    for (k = 0; k < 4; k++) poidsVifs(k / 4, WV, k * 4);

    /*
     * Une maille = un carré de 1 m du laser (8 × 8 points) ; les 1 024 dernières restent en mémoire.
     *   A : 0 seize hauteurs du laser  LENT quatorze grandeurs lentes × 4 coefficients  MOUIL humidité × 4  TRONC trois troncs × {x, z, rayon, phase}  SAIL saillie × 4
     *       DEMI quarante-neuf hauteurs à 50 cm  ARETE neuf nœuds × {bas, haut, force, pentes, paroi} (voir aretes)
     *   B : 0, 1 maille  2 nature (−1 : à départager)  3 nombre de tronçons de piste  4 sens du labour  5 nombre de troncs  6 départ proche
     *       7, 8, 9 région : décalages et sens (0 : plusieurs à mêler)  10 bourbier voulu proche  11 une arête de roche passe ici  12… numéros des tronçons
     */
    var NM = 1024, LENT = 16, PLACE = LENT + 40, MOUIL = LENT + 4 * NG, TRONC = MOUIL + 4, SAIL = TRONC + 12, DEMI = SAIL + 4, ARETE = DEMI + 49, MD = FINE ? ARETE + 54 : DEMI, MT = 12, MI = 46, A = new Float64Array(NM * MD), B = new Int32Array(NM * MI).fill(0x7FFFFFFF);
    /* au point courant : (pi, pj) sa place ; V grandeurs lentes, puis 10 saillie, 11 hauteur du laser, 13 force de l'arête, 14 paroi (roche au-delà de 42°), 15 force de ses bancs, 16 ce que la terre y perd, 17 netteté du laser, 18 et 19 ce qu'elle laisse au hasard des ondes longues et de celles de deux mètres ; D sortie d'une nature (hauteur, nature, creux, humidité…) ; E celle d'une piste ; sens : 1, ou −1 si le
     * motif est retourné. Les nombres à virgule que l'on range à chaque point restent dans ces tableaux : une variable partagée, un argument ou une réponse à virgule coûteraient un
     * objet chacun dès que le moteur n'incorpore pas l'appel. X sert à ces échanges : 0 à 6 comblement et niveau, 7 et 8 les régions, 9 réponse des petites fonctions, 10 leur argument */
    var V = new Float64Array(NG + 6), D = new Float64Array(9), E = new Float64Array(10), X = new Float64Array(16), VA = new Float64Array(NG), VB = new Float64Array(NG), mc = 0, sens = 1, pi = 0, pj = 0;
    /* rangée de points préparée d'avance (même maille, même j) : les mêmes opérations dans le même ordre, donc la même hauteur au bit près. VA, VB : grandeurs lentes, puis
     * 10 saillie, 11 humidité, 13 netteté ; HL : le laser au mètre, puis le laser lissé des pistes, puis le laser à 50 cm */
    var lm = -1, lj = -1, HL = new Float64Array(13), kc = 0, kd = 0;

    function maille(ci, cj) {
      var m = ((cj & 31) << 5) | (ci & 31), b = m * MI, a = m * MD, i, j, q, r, x, z, k, c, d, e, f, s, t, n;
      if (B[b] === ci && B[b + 1] === cj) return m;
      B[b] = ci; B[b + 1] = cj; if (lm === m) lm = -1;
      for (j = 0; j < 4; j++) {
        q = cj - 1 + j; q = (q < 0 ? 0 : q >= N1 ? N1 - 1 : q) * N1;
        for (i = 0; i < 4; i++) { r = ci - 1 + i; A[a++] = H0 + U * h[q + (r < 0 ? 0 : r >= N1 ? N1 - 1 : r)]; }
      }
      if (FE) demis(ci, cj, m * MD + DEMI);
      /* grandeurs lentes : quatre coefficients chacune, exacts dans la maille */
      i = ci >> 3; j = cj >> 3; i = i < 0 ? 0 : i > nG - 2 ? nG - 2 : i; j = j < 0 ? 0 : j > nG - 2 ? nG - 2 : j; k = (j * nG + i) * NG;
      x = (ci - i * 8) / 8; z = (cj - j * 8) / 8; x = x < 0 ? 0 : x > 1 ? 1 : x; z = z < 0 ? 0 : z > 1 ? 1 : z;
      for (q = 0; q < NG; q++) {
        c = G[k + q]; d = G[k + NG + q] - c; e = G[k + nG * NG + q] - c; f = G[k + nG * NG + NG + q] - c - d - e;
        A[a++] = c + d * x + e * z + f * x * z; A[a++] = (d + f * z) / 64; A[a++] = (e + f * x) / 64; A[a++] = f / 4096;
      }
      /* natures à portée du gauchissement (1,6 m) : toutes pareilles, ou à départager */
      if (PORTE === 2) { i = (ci - 2) >> 1; r = ((ci + 2) >> 1) + 1; j = (cj - 2) >> 1; s = ((cj + 2) >> 1) + 1; } else { i = ci - 1; r = ci + 2; j = cj - 1; s = cj + 2; }
      i = min(max(0, i), NN - 1); j = min(max(0, j), NN - 1); r = min(NN - 1, r); s = min(NN - 1, s); n = GN[j * NN + i]; f = n < 2 ? 1 : 0;
      for (q = j; q <= s; q++) for (k = i; k <= r; k++) { t = GN[q * NN + k]; if (t !== n) n = -1; if (t < 2) f = 1; }
      B[b + 2] = n; B[b + 11] = FE && f ? aretes(ci, cj, m * MD) : 0; c = m * MD + SAIL;
      if (n < 2 || FE && n < 0) { saillant(ci, cj); e = X[9]; saillant(ci + 1, cj); d = X[9] - e; saillant(ci, cj + 1); f = X[9] - e; saillant(ci + 1, cj + 1); t = X[9] - e - d - f; A[c] = e; A[c + 1] = d / 8; A[c + 2] = f / 8; A[c + 3] = t / 64; }
      else A[c] = A[c + 1] = A[c + 2] = A[c + 3] = 0;
      B[b + 4] = CHAMP ? CHAMP[max(0, min(nCases - 1, cj >> 3)) * nCases + max(0, min(nCases - 1, ci >> 3))] : 0;
      moiteur(ci, cj); e = X[9]; moiteur(ci + 1, cj); d = X[9] - e; moiteur(ci, cj + 1); f = X[9] - e; moiteur(ci + 1, cj + 1); t = X[9] - e - d - f; A[a++] = e; A[a++] = d / 8; A[a++] = f / 8; A[a++] = t / 64;
      regionDe(m * MD + PLACE, b);
      /* pistes : branche par branche, les tronçons qui peuvent être les plus proches d'un point de la maille */
      n = 0; i = ci >> 3; j = cj >> 3;
      if (i >= 0 && j >= 0 && i < nCases && j < nCases) {
        x = ci + 0.4375; z = cj + 0.4375; r = P.tete[j * nCases + i]; s = P.tete[j * nCases + i + 1];
        for (q = r; q < s; q++) {
          k = P.corps[q]; d = distance(k, x, z); if (d > max(P.w[k], P.w[k + 1]) + INFLUENCE + 0.7) continue;
          t = P.g[k]; for (c = r; c < s; c++) if (P.g[P.corps[c]] === t && distance(P.corps[c], x, z) < d - 1.3) break;
          if (c === s && n < MI - MT) B[b + MT + n++] = k;
        }
      }
      B[b + 3] = n;
      B[b + 5] = troncs ? troncs(ci, cj, A, a) : 0;
      B[b + 6] = 0;
      for (k = 0; k < DEP.length; k++) { x = DEP[k].x - carte.x0 - ci - 0.5; z = DEP[k].z - carte.z0 - cj - 0.5; if (x * x + z * z < 64) B[b + 6] = k + 1; }
      B[b + 10] = 0;
      for (k = 0; k < TROUS.length; k++) { x = TROUS[k].x - carte.x0 - ci - 0.5; z = TROUS[k].z - carte.z0 - cj - 0.5; r = max(TROUS[k].r, (TROUS[k].L || 0) / 2) + 3; if (x * x + z * z < r * r) B[b + 10] = k + 1; }
      return m;
    }
    /*
     * Hauteurs à 50 cm de la maille : les nœuds 2ci − 2 … 2ci + 4, autant vers le sud. Le relief au mètre les prévoit (−1, 9, 9, −1 seizièmes, axe par axe ; un nœud pair est
     * le nœud au mètre lui-même), la finesse les corrige (cahier, § 3.4).
     */
    var LI = new Float64Array(6), PR = new Float64Array(42), TA = new Float64Array(FINE && CARTES[carte.id] && CARTES[carte.id].tapis || [1, 1, 1, 1, 1, 1]), BANC = ROCHE ? 0.80 : 1.10, PA = new Float64Array(2);
    function demis(ci, cj, a) {
      var i, j, q, r, b = N1 - 1, u;
      for (j = 0; j < 6; j++) {
        q = cj - 2 + j; q = (q < 0 ? 0 : q > b ? b : q) * N1;
        if (ci > 1 && ci < b - 2) { q += ci - 2; LI[0] = h[q]; LI[1] = h[q + 1]; LI[2] = h[q + 2]; LI[3] = h[q + 3]; LI[4] = h[q + 4]; LI[5] = h[q + 5]; }
        else for (i = 0; i < 6; i++) { r = ci - 2 + i; LI[i] = h[q + (r < 0 ? 0 : r > b ? b : r)]; }
        r = j * 7; PR[r] = LI[1]; PR[r + 1] = (9 * (LI[1] + LI[2]) - LI[0] - LI[3]) * 0.0625; PR[r + 2] = LI[2]; PR[r + 3] = (9 * (LI[2] + LI[3]) - LI[1] - LI[4]) * 0.0625; PR[r + 4] = LI[3];
        PR[r + 5] = (9 * (LI[3] + LI[4]) - LI[2] - LI[5]) * 0.0625; PR[r + 6] = LI[4];
      }
      for (j = 0; j < 7; j++, a += 7) {
        q = 2 * cj - 2 + j; q = (q < 0 ? 0 : q >= NF ? NF - 1 : q) * NF; r = (j >> 1) * 7 + 7;
        for (i = 0; i < 7; i++, r++) { u = 2 * ci - 2 + i; A[a + i] = H0 + U * (j & 1 ? (9 * (PR[r] + PR[r + 7]) - PR[r - 7] - PR[r + 14]) * 0.0625 : PR[r]) + UF * FE[q + (u < 0 ? 0 : u >= NF ? NF - 1 : u)]; }
      }
    }
    /*
     * Une marche que le laser a vue. Moyennée sur chaque nœud, puis lissée entre eux, elle tournerait à la dune. À chaque nœud de 50 cm, on retire la pente des abords, celle
     * qui continue de part et d'autre ; il reste, parmi les neuf nœuds d'alentour, un bas et un haut. S'ils s'écartent de plus de 15 cm et que le sol est de roche, point()
     * rejoint le bas ou le haut, selon le côté de la mi-hauteur où l'on se trouve : l'arête suit la courbe de niveau de la marche. Sur une pente régulière, rien ne bouge.
     * Une paroi (roche au-delà de 40° sur un mètre, toute à 51°), vue d'en haut, n'a qu'un nœud du laser par mètre de haut, ou presque : un détail tiré en plan s'y étire en plis de
     * tissu. La roche, elle, y casse en bancs, décalés d'un bloc à l'autre : bancs() les taille le long de la hauteur, par gradins de 80 cm au plus. Au-delà de 57° ils s'effacent (de 1 à 2) :
     * tous les 12,5 cm, il n'y a plus assez de points pour les dessiner.
     * Rend 1 s'il y a marche ou paroi.
     */
    function douce(a, b, c) { return a > 0 && b > 0 && c > 0 ? (a < b ? a < c ? a : c : b < c ? b : c) : a < 0 && b < 0 && c < 0 ? (a > b ? a > c ? a : c : b > c ? b : c) : 0; }
    function aretes(ci, cj, a) {
      var i, j, p, q, r, lo, hi, v, n, x, z, sx, sz, f = 0, d = a + ARETE;
      for (j = 0; j < 3; j++) for (i = 0; i < 3; i++, d += 6) {
        p = a + DEMI + (j + 2) * 7 + i + 2;
        x = ci + ((i + 1) >> 1); z = cj + ((j + 1) >> 1); n = GN === nat ? nat[min(n2 - 1, (z + 1) >> 1) * n2 + min(n2 - 1, (x + 1) >> 1)] : GN[(z < 0 ? 0 : z >= NN ? NN - 1 : z) * NN + (x < 0 ? 0 : x >= NN ? NN - 1 : x)];
        sx = douce(A[p - 1] - A[p - 2], A[p + 2] - A[p + 1], (A[p + 1] - A[p - 1]) * 0.5); sz = douce(A[p - 7] - A[p - 14], A[p + 14] - A[p + 7], (A[p + 7] - A[p - 7]) * 0.5);
        lo = hi = A[p];
        for (r = -1; r < 2; r++) for (q = -1; q < 2; q++) { v = A[p + r * 7 + q] - r * sz - q * sx; if (v < lo) lo = v; else if (v > hi) hi = v; }
        v = n < 2 ? lisse(0.15, 0.42, hi - lo) : 0; A[d] = lo; A[d + 1] = hi; A[d + 2] = v; A[d + 3] = sx; A[d + 4] = sz; if (v > 0) f = 1;
        sx = A[p + 1] - A[p - 1]; sz = A[p + 7] - A[p - 7]; sx = sx * sx + sz * sz; sx = sqrt(sx); A[d + 5] = v = n < 2 && sx > 0.85 ? lisse(0.85, 1.25, sx) + lisse(1.55, 2.4, sx) : 0; if (v > 0) f = 1;
      }
      return f;
    }
    /* la hauteur V[11] du point (fi, fj) de la maille rangée en a, son arête refaite ; V[13] : sa force ; V[14] : est-on dans une paroi ? */
    function arete(a, fi, fj, i, j) {
      var p = a + ARETE + ((fj >> 2) * 3 + (fi >> 2)) * 6, u = (fi & 3) * 0.25, v = (fj & 3) * 0.25, wa = (1 - u) * (1 - v), wb = u * (1 - v), wc = (1 - u) * v, wd = u * v, f = A[p + 2] * wa + A[p + 8] * wb + A[p + 20] * wc + A[p + 26] * wd, lo, hi, t;
      t = A[p + 5] * wa + A[p + 11] * wb + A[p + 23] * wc + A[p + 29] * wd; if (t > 1) { V[15] = 1 - 0.9 * (t - 1); V[14] = 1; } else V[14] = V[15] = t;
      V[13] = f; if (f <= 0) return;
      f *= (1 - 0.42 * lisse(0.18, 0.45, V[12])) * (ROCHE ? 1 : 1 - V[14]) * (1 - 0.5 * V[17]);   /* une falaise n'est faite que de marches : les aiguiser toutes grossirait son relief d'un tiers ; dans le calcaire, les bancs prennent le relais */
      t = wa * (u * A[p + 3] + v * A[p + 4]) + wb * ((u - 1) * A[p + 9] + v * A[p + 10]) + wc * (u * A[p + 21] + (v - 1) * A[p + 22]) + wd * ((u - 1) * A[p + 27] + (v - 1) * A[p + 28]);
      lo = A[p] * wa + A[p + 6] * wb + A[p + 18] * wc + A[p + 24] * wd + t; hi = A[p + 1] * wa + A[p + 7] * wb + A[p + 19] * wc + A[p + 25] * wd + t - lo;
      t = (V[11] - lo) / hi + (0.08 * Q8[en(i + 23, j + 351)] + 0.06 * Q4[en(i + 381, j + 71)]) * QU; t = (t - 0.34) * 3.125; t = t < 0 ? 0 : t > 1 ? 1 : t;
      V[11] += f * (lo + hi * t * t * (3 - 2 * t) - V[11]);
    }
    /*
     * Dans une paroi, change V[11], la hauteur ; V[16] : ce que la terre y perd, moins sur les vires, où l'herbe tient. ressauts : la rhyolite, roche massive, cassée en blocs. bancs : le
     * calcaire, en lits d'un mètre environ, brisés dalle par dalle ; leur contremarche couvre trois mailles de 12,5 cm et s'arrondit : plus étroite, un mur de biais la rendrait en dents de
     * scie, longs plis verticaux et réguliers
     */
    function ressauts(i, j) {                                                /* k : le bloc, une dalle de la même roche deux fois plus petite */
      var k = en(2 * i + 57, 2 * j + 391), t = (V[11] + (0.26 * Q16[en(i + 211, j + 97)] + 0.12 * Q8[en(i + 77, j + 143)]) * QU + 2.2 * RP[k] * HU) / BANC;
      t -= floor(t); V[16] = t > 0.34 && t < 0.82 ? V[14] * (1 - V[15] * (t < 0.44 ? (t - 0.34) * 10 : t < 0.76 ? 1 : (0.82 - t) * 16.67)) : V[14];
      t = t < 0.74 ? 0.21 - 0.56 * t : (t - 0.74) * 1.5938 - 0.2044; V[11] += BANC * t * V[15];
    }
    function bancs(i, j) {
      var w = sqrt(V[5] * V[5] + V[6] * V[6]) * 0.375 / BANC, q, t = (V[11] + (0.30 * Q32[en(i + 211, j + 97)] + 0.10 * Q16[en(i + 77, j + 143)]) * QU + 1.8 * LP[en(i + 57, j + 391)] * HU) / BANC;
      w = w < 0.30 ? 0.30 : w > 0.75 ? 0.75 : w; q = 1 - w; t -= floor(t);
      V[16] = t > 0.34 && t < q + 0.08 ? V[14] * (1 - V[15] * (t < 0.44 ? (t - 0.34) * 10 : t < q + 0.02 ? 1 : (q + 0.08 - t) * 16.67)) : V[14];
      w = t < q ? 0 : (t - q) / w; V[11] += BANC * (0.28 * q - 0.56 * t + 0.56 * w * w * (3 - 2 * w)) * V[15];
    }
    /*
     * Vue d'en haut, une dalle s'étire dans la pente. Dans une paroi de calcaire, les blocs se dessinent donc dans le plan du mur : le long de lui, où ils sont deux fois plus longs que hauts,
     * et en hauteur. L'avancée de chacun vers le vide, quelques centimètres, multipliée par la pente, donne ce qu'il ajoute à la hauteur → PA : 0 cet ajout (m), 1 la part de ces blocs-là
     */
    function paroi() {
      var x = V[5], z = V[6], c = x * x > z * z, u = (c ? pj : pi) * 0.5, a = floor(u), b = a + (c ? 37 : 259), h = floor(V[11] * 6) + 143, k = en(b, h), m = en(b + 1, h), d, t;
      u -= a; d = (LD[k] * (1 - u) + LD[m] * u) * HU; t = (LP[k] * (1 - u) + LP[m] * u) * HU * 0.6;
      t = t > 0.075 ? 0.075 : t < -0.075 ? -0.075 : t; if (d < 0.12) t -= (0.12 - (d < 0 ? 0 : d)) * 0.35;
      PA[0] = (0.81 + 0.45 * V[14] + 1.08 * (V[14] - V[15])) * t; PA[1] = V[14];
    }
    /* humidité de la carte au coin (ci, cj) d'une maille, 0..1 → X[9] ; ses paliers de 4 m prennent des contours tordus */
    function moiteur(ci, cj) {
      var k = en(ci * 8 + 57, cj * 8 + 311), x = ci / 4 + 0.42 * Q32[k] * QU, z = cj / 4 + 0.42 * Q32[en(ci * 8 + 291, cj * 8 + 33)] * QU, i = floor(x), j = floor(z);
      i = i < 0 ? 0 : i > n4 - 2 ? n4 - 2 : i; j = j < 0 ? 0 : j > n4 - 2 ? n4 - 2 : j; x = borne(x - i, 0, 1); z = borne(z - j, 0, 1); k = j * n4 + i;
      X[9] = ((humide[k] * (1 - x) + humide[k + 1] * x) * (1 - z) + (humide[k + n4] * (1 - x) + humide[k + n4 + 1] * x) * z) / 255;
    }
    /*
     * Les carreaux de matière se referment tous les 64 m. Pour que l'œil n'y retrouve jamais deux fois le même motif, la carte est découpée en régions de 46 m, un damier
     * de biais aux bords tordus et aux rangs décalés ; chacune lit les carreaux à un autre endroit, une sur deux à l'envers (les fissures gardent leurs directions).
     * De l'une à l'autre, sur un mètre et demi, elles se mêlent comme deux natures. a : place dans A des coefficients de la grandeur lente 10 (11 la suit)
     */
    var LISIERE = 0.8 / REGION, TREMBLE = 0.95 / REGION, RI = new Int32Array(4), RJ = new Int32Array(4), RS = new Int32Array(4), RW = new Float64Array(4), nr = 0;
    function regionDe(a, b) {
      var u = A[a], u1 = u + 8 * A[a + 1], u2 = u + 8 * A[a + 2], u3 = u1 + u2 - u + 64 * A[a + 3], v = A[a + 4], v1 = v + 8 * A[a + 5], v2 = v + 8 * A[a + 6], v3 = v1 + v2 - v + 64 * A[a + 7], e = LISIERE + TREMBLE, p, q, d;
      B[b + 9] = 0; p = floor(min(min(v, v1), min(v2, v3)) - e); if (p !== floor(max(max(v, v1), max(v2, v3)) + e)) return;
      d = AL[rang(p, 7, 612)]; q = floor(min(min(u, u1), min(u2, u3)) + d - e); if (q !== floor(max(max(u, u1), max(u2, u3)) + d + e)) return;
      nr = 0; X[8] = 1; region(q, p); B[b + 7] = RI[0]; B[b + 8] = RJ[0]; B[b + 9] = RS[0];
    }
    function region(p, q) { var r = rang(p, q, 611); RI[nr] = AL[r] * LC; RJ[nr] = AL[r + 1] * LC; RS[nr] = AL[r + 2] < 0.5 ? -1 : 1; RW[nr++] = X[8]; }
    /* les régions au point (i, j) et leurs parts → RI, RJ, RS, RW, nr */
    function regions(i, j, fi, fj) {
      var a = mc * MD + PLACE, e = (0.62 * Q16[en(i + 219, j + 147)] + 0.33 * Q8[en(i + 77, j + 301)]) * QU / REGION,
        v = A[a + 4] + fj * A[a + 6] + fi * (A[a + 5] + fj * A[a + 7]) + e, u = A[a] + fj * A[a + 2] + fi * (A[a + 1] + fj * A[a + 3]) - e, q = floor(v), f = v - q;
      nr = 0; X[7] = u;
      if (f < LISIERE) { f = 0.5 - 0.5 * f / LISIERE; f = 2 * f * f; X[8] = 1 - f; rangDe(q); X[8] = f; rangDe(q - 1); }
      else if (1 - f < LISIERE) { f = 0.5 - 0.5 * (1 - f) / LISIERE; f = 2 * f * f; X[8] = 1 - f; rangDe(q); X[8] = f; rangDe(q + 1); }
      else { X[8] = 1; rangDe(q); }
    }
    function rangDe(q) {                                                    /* X : 7 place dans le rang, 8 part du rang */
      var u = X[7] + AL[rang(q, 7, 612)], w = X[8], p = floor(u), f = u - p;
      if (f < LISIERE) { f = 0.5 - 0.5 * f / LISIERE; f = 2 * f * f; X[8] = w * (1 - f); region(p, q); X[8] = w * f; region(p - 1, q); }
      else if (1 - f < LISIERE) { f = 0.5 - 0.5 * (1 - f) / LISIERE; f = 2 * f * f; X[8] = w * (1 - f); region(p, q); X[8] = w * f; region(p + 1, q); }
      else region(p, q);
    }
    /* de combien (m) le laser dépasse ici sa moyenne à 4 m à la ronde → X[9] : la roche fait saillie, la terre et l'herbe remplissent les creux (vérifié sur les photos aériennes) */
    function saillant(ci, cj) {
      var i, j, q, r, s = 0, b = N1 - 1;
      if (FE && ci > 4 && cj > 4 && ci < b - 4 && cj < b - 4) {
        for (j = -4; j <= 4; j += 2) { q = (cj + j) * N1 + ci; r = 2 * (cj + j) * NF + 2 * ci; s += (h[q - 4] + h[q - 2] + h[q] + h[q + 2] + h[q + 4]) * U + (FE[r - 8] + FE[r - 4] + FE[r] + FE[r + 4] + FE[r + 8]) * UF; }
        X[9] = h[cj * N1 + ci] * U + FE[2 * cj * NF + 2 * ci] * UF - s / 25; return;
      }
      for (j = -4; j <= 4; j += 2) { q = cj + j; q = (q < 0 ? 0 : q > b ? b : q) * N1; for (i = -4; i <= 4; i += 2) { r = ci + i; s += h[q + (r < 0 ? 0 : r > b ? b : r)]; } }
      X[9] = (h[(cj < 0 ? 0 : cj > b ? b : cj) * N1 + (ci < 0 ? 0 : ci > b ? b : ci)] - s / 25) * U;
    }
    function distance(k, x, z) {
      var ax = P.x[k], az = P.z[k], ux = P.x[k + 1] - ax, uz = P.z[k + 1] - az, dx = x - ax, dz = z - az, t = (dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-9);
      t = t < 0 ? 0 : t > 1 ? 1 : t; dx -= t * ux; dz -= t * uz;
      return sqrt(dx * dx + dz * dz);
    }
    function rangee(m, fj) {
      var a = m * MD, p = fj * 4, u0 = WP[p], u1 = WP[p + 1], u2 = WP[p + 2], u3 = WP[p + 3], q, c;
      HL[0] = A[a] * u0 + A[a + 4] * u1 + A[a + 8] * u2 + A[a + 12] * u3; HL[1] = A[a + 1] * u0 + A[a + 5] * u1 + A[a + 9] * u2 + A[a + 13] * u3;
      HL[2] = A[a + 2] * u0 + A[a + 6] * u1 + A[a + 10] * u2 + A[a + 14] * u3; HL[3] = A[a + 3] * u0 + A[a + 7] * u1 + A[a + 11] * u2 + A[a + 15] * u3;
      if (B[m * MI + 3]) {
        u0 = WL[p]; u1 = WL[p + 1]; u2 = WL[p + 2]; u3 = WL[p + 3];
        HL[4] = A[a] * u0 + A[a + 4] * u1 + A[a + 8] * u2 + A[a + 12] * u3; HL[5] = A[a + 1] * u0 + A[a + 5] * u1 + A[a + 9] * u2 + A[a + 13] * u3;
        HL[6] = A[a + 2] * u0 + A[a + 6] * u1 + A[a + 10] * u2 + A[a + 14] * u3; HL[7] = A[a + 3] * u0 + A[a + 7] * u1 + A[a + 11] * u2 + A[a + 15] * u3;
      }
      if (FE) { p = (fj & 3) * 4; u0 = WV[p]; u1 = WV[p + 1]; u2 = WV[p + 2]; u3 = WV[p + 3]; for (q = 0, c = a + DEMI + (fj >> 2) * 7 + 8; q < 5; q++, c++) HL[8 + q] = A[c] * u0 + A[c + 7] * u1 + A[c + 14] * u2 + A[c + 21] * u3; }
      for (q = 0, c = a + LENT; q < 10; q++, c += 4) { VA[q] = A[c] + fj * A[c + 2]; VB[q] = A[c + 1] + fj * A[c + 3]; }
      c = a + LENT + 48; VA[12] = A[c] + fj * A[c + 2]; VB[12] = A[c + 1] + fj * A[c + 3]; VA[13] = A[c + 4] + fj * A[c + 6]; VB[13] = A[c + 5] + fj * A[c + 7]; c = a + SAIL; VA[10] = A[c] + fj * A[c + 2]; VB[10] = A[c + 1] + fj * A[c + 3]; c = a + MOUIL; VA[11] = A[c] + fj * A[c + 2]; VB[11] = A[c + 1] + fj * A[c + 3];
      lm = m; lj = fj;
    }

    /* ------------------------------------------------------------------ natures : chacune écrit D (hauteur en plus du laser, nature, creux, humidité) */
    /* bancs de calcaire : le relief découpé en gradins de « pas » mètres ; contremarche raide, marche presque plate */
    function gradins(y, pas, plat) {
      var f = y / pas; f -= floor(f);
      return pas * ((f < 0.88 ? plat * f : plat * 0.88 + (1 - plat * 0.88) * (f - 0.88) / 0.12) - f + 0.5 * (1 - plat) * 0.95);
    }

    /*
     * Ce qui comble les creux du rocher, → D[4] (hauteur) et D[5] (nature) ; X[9] : de combien la roche s'enfonce. X : 0 casse, 1 q8, 2 q16, 3 dessus de la roche. La part de roche nue p vient des photos (V[8]) : le relief la
     * déplace un peu (elle perce où il fait saillie, la terre s'amasse dans ses creux), un bruit de quatre mètres la groupe ; les dalles en donnent la plus grande part, le
     * cailloutis le reste. L'herbe ne pousse que là où l'infrarouge en montre (V[9]), les feuilles mortes sous les arbres ; ailleurs, la terre reste nue.
     */
    var seule = false;
    function comblement(i, j, k, F, fond) {
      var q8 = X[1], q16 = X[2], p = V[8], t = V[10] * 10, c = Q32[en(i + 5, j + 77)] * QU, y, q, bas = 0, pente;
      t = t < -1 ? -1 : t > 1 ? 1 : t; p += p * (1 - p) * (0.22 + 1.2 * t + 1.1 * c + 0.3 * q8); p = p < 0 ? 0 : p > 1 ? 1 : p; if (V[16] > 0) p += (0.98 - p) * V[16];      /* la terre ne tient pas dans une paroi */
      pente = (V[5] * V[5] + V[6] * V[6]) * 6.25; pente = pente > 1 ? 1 : sqrt(pente);
      X[4] = pente; X[5] = 0.85 * p; niveau(F, X); y = X[6] * D[8] + 0.012 * q8 - 0.3 * V[16];
      if (y > 0.03) { bas = y - 0.03 - 0.02 * c; y -= bas; }                   /* peu de roche : c'est elle qui descend, la terre ne gonfle pas */
      X[9] = bas; if (seule && X[3] - bas > y + 0.13) { D[4] = y; return; }            /* le dessus d'une dalle : ce qu'il y a dessous ne se voit pas */
      t = V[9] + 0.42 * q16 + 0.25 * q8;
      if (fond) D[5] = t > 1.35 ? 8 : t > 0.6 ? 7 : 6;
      else if (t > 1.35) { D[5] = 8; y += 0.01 * q8; }
      else if (t > 0.5) { D[5] = 7; y += (TOUFFES[k] & 1023) * EU * 0.6; }
      else {
        t = CAILLOUX[en(i + 57, j + 331)] * HU; t = t > 0 ? t : 0; c = p * 2.4 / (1.0001 - 0.85 * p);                  /* cailloutis : le reste de la part p */
        q = c >= 16 ? 15 : floor(c); c -= q; q += 170;
        if (semisCailloutis(Q8, Q32, i, j) > F[q] + (F[q + 1] - F[q]) * c) { D[5] = 2; y += 0.38 * t; } else { D[5] = 6; y += 0.12 * t; }
      }
      D[4] = y;
    }

    /* 0. lapiaz : dalles arrondies, fissures ouvertes, cuvettes */
    function calcaire(i, j, k) {
      var menu = false, casse = V[0] * 0.75 + V[4] * 0.55 - 0.10, w, d, top, t, rr, q4 = Q4[k] * QU, q8 = Q8[en(i + 97, j + 211)] * QU, q16 = Q16[en(i + 307, j + 31)] * QU;
      casse = casse < 0 ? 0 : casse > 1 ? 1 : casse;
      if (FINE) { t = V[2] + 0.22 * q16; if (t < 0.92) { menu = true; k = t < 0.28 ? en(3 * i + 97, 3 * j + 319) : en(2 * i + 211, 2 * j + 53); } }      /* sur la photo à 20 cm, des blocs de 40 cm à 1 m ; de grandes dalles, une fois sur dix */
      d = LD[k] * HU * (menu ? 0.72 : 1) + (0.45 - casse) * 0.10 + 0.045 * q8 + 0.03 * q4;
      /* dessus de la dalle : son plan, à moitié remis à plat dans la pente, plus un peu d'usure */
      w = (V[5] * LX[k] + V[6] * LZ[k]) * DU * sens; w = w > 0.22 ? 0.22 : w < -0.22 ? -0.22 : w;
      top = LP[k] * HU * (0.35 + 1.05 * casse) * CP - (0.25 + 0.55 * casse) * CW * w + 0.016 * q8 + 0.010 * q4 + 0.03 * CN * q16;
      if (CD && !menu) { t = en(2 * i + 211, 2 * j + 53); w = 0.09 - LD[t] * HU * 0.5; top += CD * ((0.35 + 1.05 * casse) * 0.5 * LP[t] * HU - (w > 0 ? w : 0) * (0.35 + 0.5 * casse)); }
      t = -0.46 - Q8[en(i + 300, j + 90)] * QU; if (t > 0) top -= t > 0.16 ? 0.042 : t * 0.26;
      if (!FINE && V[4] > 0.12) top += gradins(V[11] + 0.40 * LR[k] * QU + 0.06 * q16, 0.30 + 0.26 * LR[k] * QU, 0.35) * (V[4] - 0.12) * 0.45;
      /* lèvres usées, puis la fissure : un sillon régulier si elle est fine, un vrai vide si elle est ouverte */
      rr = 0.29 - 0.12 * casse;
      if (d < rr) {
        t = (rr - d) / (rr - 0.06); t = t > 1 ? 1 : t; top -= (0.045 + 0.060 * casse) * (menu ? LEVRE : CL) * t * t;
        if (d < 0.03) { t = (0.03 - d) * 3; w = 0.05 + 0.32 * casse; top -= (t < w ? t : w) * (menu ? FENTE : CF); }
      }
      if (FINE) { t = V[12] * 8; t = (t < 0.45 ? 0.45 : t > 2 ? 2 : t) * (menu ? 0.70 : 1) * (1 - 0.5 * V[14]) * (1 - 0.5 * V[17]); top *= t; D[8] = t; if (V[14] > 0) { paroi(); top = top * (1 - 0.95 * PA[1]) + PA[0] * PA[1]; } } else D[8] = 1;
      X[0] = casse; X[1] = q8; X[2] = q16; X[3] = top; comblement(i, j, k, menu ? NIVM : NIVC, d < 0.02); top -= X[9];
      D[6] = top; D[3] = 0;
      if (top >= D[4]) { D[0] = top; D[1] = 0; if (menu) D[2] = d < 0.20 ? (0.20 - d) * 3.6 : 0; else D[2] = d < 0.10 ? (0.10 - d) * 2.0 : 0; return; }
      D[0] = D[4]; D[1] = D[5]; D[2] = d < 0.13 ? (0.13 - d) * 1.7 : 0; if (D[5] !== 2) D[3] = 0.08;
    }

    /* 1. rhyolite : croupes lisses ici, ressauts anguleux et diaclases là ; chaque bloc se recoupe en blocs deux fois plus petits */
    function rhyolite(i, j, k) {
      var casse = V[0] * 0.70 + V[4] * 0.45 + 0.08, m = en(2 * i + 101, 2 * j + 37), d, top, w, t, q8 = Q8[en(i + 197, j + 61)] * QU, q4 = Q4[k] * QU, q16 = Q16[en(i + 7, j + 131)] * QU;
      casse = casse < 0 ? 0 : casse > 1 ? 1 : casse;
      d = RD[k] * HU + (0.4 - casse) * 0.05 + 0.02 * q8;
      w = (V[5] * RX[k] + V[6] * RZ[k]) * DU * sens; w = w > 0.34 ? 0.34 : w < -0.34 ? -0.34 : w;
      top = RP[k] * HU * (0.15 + 1.05 * casse) * HP - (0.10 + 0.50 * casse) * HW * w + 0.05 * HN * q16 * (1 - casse) + 0.012 * q8 + 0.010 * q4 + (0.10 + 0.16 * casse) * HB * BLOCS[en(i + 311, j + 97)] * HU;
      t = 0.15 + 0.85 * casse;
      w = (V[5] * RX[m] + V[6] * RZ[m]) * DU * 0.5 * sens; w = w > 0.17 ? 0.17 : w < -0.17 ? -0.17 : w;
      top += t * (0.62 * HB * RP[m] * HU - 0.55 * HW * w); w = (0.15 - RD[m] * HU * 0.5) * 10; if (w > 0) top -= (w > 1 ? 1 : w) * 0.045 * t * HL2;
      if (d < 0.17) { t = (0.17 - d) * 9; top -= (t > 1 ? 1 : t) * (0.015 + 0.045 * casse) * HL2; if (d < 0.05) { t = (0.05 - d) * 3; w = 0.03 + 0.20 * casse; top -= (t < w ? t : w) * HF; } }
      if (FINE) { t = V[12] * 1.5; t = (t < 0.35 ? 0.35 : t > 0.90 ? 0.90 : t) * (1 - 0.55 * V[13]) * (1 - 0.5 * V[14]) * (1 - 0.5 * V[17]); top *= t; D[8] = t; } else D[8] = 1;
      X[0] = casse; X[1] = q8; X[2] = q16; X[3] = top; comblement(i, j, k, NIVR, d < 0.03); top -= X[9];
      D[6] = top; D[3] = 0;
      if (top >= D[4]) { D[0] = top; D[1] = 1; D[2] = d < 0.08 ? (0.08 - d) * 2.4 : 0; return; }
      D[0] = D[4]; D[1] = D[5]; D[2] = d < 0.10 ? (0.10 - d) * 2 + 0.08 : 0.08; if (D[5] !== 2) D[3] = 0.05;
    }

    /* 2. pierrier : cailloux basculés, traînées plus grosses, bourrelets ; de la terre entre les pierres, par endroits, ou de l'herbe si le talus a reverdi */
    function pierrier(i, j, k) {
      var q16 = Q16[en(i + 11, j + 311)] * QU, q32 = Q32[en(i + 141, j + 3)] * QU, g = lisse(0.40, 0.72, V[2] + 0.28 * Q32[en(i + 41, j + 9)] * QU), a = CAILLOUXF[k] * HU, b = BLOCSF[en(i + 71, j + 23)] * HU, e = a * (1 - g) + b * g * 0.85,
        t = V[1] * 0.10 - 0.04, y = -0.055 - 0.03 * g + 0.05 * q16 + 0.05 * q32, v = V[9] + 0.30 * q16 + 0.35 * q32;
      if (FINE) { y = V[12]; y = y < 0.04 ? 0.04 : y > 0.22 ? 0.22 : y; y = -0.035 - 0.02 * g + y * (V[18] * (0.22 * q32 + 0.38 * q16) + V[19] * 0.34 * Q8[en(i + 31, j + 257)] * QU); e *= 0.68; t *= 0.7; }
      if (v > 0.35) t += (v > 1 ? 0.65 : v - 0.35) * (0.20 + 0.10 * g);
      D[6] = y + e; D[4] = y + t - (t - e > 0 ? 0 : 0.02); D[5] = v > 1.35 ? 8 : v > 0.55 ? 7 : 6; D[3] = 0;
      if (e >= t) { D[0] = D[6]; D[1] = 2; D[2] = e < 0.03 ? (0.03 - e) * 5 : 0; return; }
      if (D[5] === 7) D[4] += (TOUFFES[en(i + 5, j + 9)] & 1023) * EU * 0.5;
      D[0] = D[4]; D[1] = D[5]; D[2] = t - e < 0.04 ? 0.12 : 0;
    }

    /* pierres prises dans le sol, en troupeaux : leur hauteur (m) → X[9], 0 si celle-ci n'est pas du semis ; X[10] : combien, 0..64 */
    function pierre(i, j) {
      var p = PIERRES[en(i, j)];
      X[9] = p & 1023 && (p >> 10) < X[10] * (0.15 + 1.7 * lisse(-0.25, 0.65, Q32[en(i + 97, j + 181)] * QU)) ? (p & 1023) * EU : 0;
    }

    /* 3. empierré, hors du profil d'une piste : plate-forme tassée, pierres prises */
    function empierre(i, j, k) {
      var e; X[10] = 10 + 27 * V[3]; pierre(i, j); e = X[9];
      if (FINE) { D[0] = V[12]; D[0] = D[4] = (D[0] < 0.02 ? 0.02 : D[0] > 0.10 ? 0.10 : D[0]) * (V[18] * (0.38 * Q32[en(i + 171, j + 87)] + 0.36 * Q16[en(i + 71, j + 187)]) + V[19] * 0.24 * Q8[en(i + 19, j + 5)]) * QU + 0.004 * Q4[k] * QU; }
      else D[0] = D[4] = 0.022 * Q32[en(i + 171, j + 87)] * QU + 0.010 * Q8[en(i + 19, j + 5)] * QU + 0.006 * Q4[k] * QU;
      D[1] = D[5] = 3; D[2] = 0; D[3] = 0; D[6] = -9;
      if (e > 0) { D[0] += min(0.05, e * 0.5); if (e > 0.05) { D[1] = ROCHE; D[6] = D[0]; } else D[4] = D[0]; }
    }

    /* rides de courant ou de vent sur le sable, par nappes, au point courant du carré : −0,5..0,5 fois leur hauteur ; pente douce d'un côté, raide de l'autre. → hauteur (m) dans X[9], et leur creux dans D[7] */
    function rides(i, j) {
      var a = lisse(-0.55, 0.05, Q32[en(i + 191, j + 401)] * QU + 0.35 * Q16[en(i + 91, j + 311)] * QU + 0.5 * V[3] - 0.25), t, f;
      if (a <= 0) { D[7] = 0; X[9] = 0; return; }
      t = (pi * PAS * 0.94 + pj * PAS * 0.34) / 0.66 + (1.05 * Q32[en(i + 31, j + 301)] + 0.35 * Q16[en(i + 9, j + 11)]) * QU; f = t - floor(t); f = f < 0.68 ? f / 0.68 : (1 - f) / 0.32;
      D[7] = (1 - f) * a; X[9] = a * (FINE ? 0.010 + 0.018 * V[3] : 0.014 + 0.026 * V[3]) * (f * f * (3 - 2 * f) - 0.5);
    }

    /* 4. galets : dômes serrés, bancs de gros et de petits ; du sable entre eux, puis par-dessus, ridé dès qu'il est assez épais */
    function galets(i, j, k) {
      var q32 = Q32[en(i + 11, j + 57)] * QU, q16 = Q16[en(i + 133, j + 201)] * QU, g = lisse(0.38, 0.75, V[2] + 0.25 * q32), e = GALETS[k] * HU * (1 - g) + GROS[en(i + 211, j + 40)] * HU * g, s, y = -0.05 - 0.05 * g + 0.07 * q32 + 0.035 * q16, p = 0;
      s = -0.03 + 0.13 * lisse(0.58, 0.85, V[1] - 0.20 * g + 0.10 * q16);
      if (FINE) {                                                             /* le lit est tassé : les galets n'affleurent que d'un tiers, sauf un sur douze, vraiment posé dessus */
        y = V[12]; y = y < 0.025 ? 0.025 : y > 0.14 ? 0.14 : y; y = -0.018 - 0.016 * g + y * (V[18] * (0.30 * q32 + 0.42 * q16) + V[19] * 0.30 * Q8[en(i + 201, j + 37)] * QU);
        e *= 0.36; s = -0.012 + (s + 0.03) * 0.6; p = V[12]; X[10] = 5 + 9 * V[3] + 150 * (p > 0.1 ? 0.1 : p); pierre(i + 210, j + 77); p = X[9] * (0.9 + 0.5 * g); if (p > e) e = p;
      }
      D[6] = y + e; D[5] = 5; D[3] = 0;
      if (e >= s) { D[4] = y + s; D[0] = D[6]; D[1] = 4; D[2] = e < 0.03 ? (0.03 - e) * 5 : 0; return; }
      D[2] = e < 0.03 ? (0.03 - e) * 2 : 0;
      if (s > 0.03) { e = (s - 0.03) * 14; e = e > 1 ? 1 : e; rides(i, j); s += e * X[9]; D[2] = D[2] * (1 - e) + D[7] * 0.10 * e; }
      D[0] = D[4] = y + s; D[1] = 5; D[3] = 0.08;
    }

    /* 5. sable : bosses molles, rides */
    function sable(i, j, k) {
      rides(i, j);
      if (FINE) { D[0] = V[12]; D[0] = (D[0] < 0.012 ? 0.012 : D[0] > 0.10 ? 0.10 : D[0]) * (V[18] * (0.24 * Q32[en(i + 81, j + 7)] + 0.40 * Q16[k]) + V[19] * 0.30 * Q8[en(i + 63, j + 97)]) * QU + X[9]; }
      else D[0] = 0.085 * Q32[en(i + 81, j + 7)] * QU + 0.035 * Q16[k] * QU + 0.006 * Q8[en(i + 63, j + 97)] * QU + X[9];
      D[1] = 5; D[2] = D[7] * 0.10; D[3] = 0;
    }

    /* ravines de pluie : des rigoles qui suivent la pente ; somme d'ondes locales, orientées par le terrain. → X[9], −1..1 (1 = fond) */
    function ravine(pas, onde, sel) {
      var x = pi * PAS, z = pj * PAS, gx = V[5], gz = V[6], s = sqrt(gx * gx + gz * gz) + 1e-6, tx = -gz / s / onde * 1024, tz = gx / s / onde * 1024, u = x / pas, v = z / pas, cu = floor(u), cv = floor(v), a, b, r, dx, dz, w, sc = 0, sw = 1e-6;
      for (b = -1; b <= 1; b++) for (a = -1; a <= 1; a++) {
        r = rang(cu + a, cv + b, sel); dx = u - cu - a - AL[r]; dz = v - cv - b - AL[r + 1]; w = 1.6 - dx * dx - dz * dz;
        if (w <= 0) continue;
        w *= w; sw += w; sc += w * CO[((dx * tx + dz * tz) * pas + AL[r + 2] * 1024) & 1023];
      }
      X[9] = sc / sw;
    }
    /* au pied d'un arbre : une butte, et quelques racines qui s'effilent en serpentant → X[9] */
    function racines(k) {
      var x = pi * PAS, z = pj * PAS, b = mc * MI, a = mc * MD + TRONC, n = B[b + 5], q, dx, dz, d, r, s = 0, t;
      for (q = 0; q < n; q++, a += 4) {
        dx = x - A[a]; dz = z - A[a + 1]; r = A[a + 2]; d = sqrt(dx * dx + dz * dz) - r;
        if (d >= 1.3) continue;
        t = 1 - (d > 0 ? d : 0) / 1.3; s += (0.03 + 0.22 * r) * t * t;
        if (d > 0) {
          b = Math.atan2(dz, dx) * 162.97; b = CO[(b * 2 + A[a + 3] * 163 + d * 180) & 1023] * 0.45 + CO[(b * 5 + A[a + 3] * 489 + d * 360 + 360 * Q16[k] * QU) & 1023] * 0.55 - 0.42;
          if (b > 0) s += (0.035 + 0.13 * r) * min(1, b * 3.2) * t * t;
        }
      }
      X[9] = s;
    }

    /* 6. terre nue : ravines dans la pente, vieilles traces de roues sur le plat, mottes, quelques pierres */
    function terre(i, j, k) {
      var q8 = Q8[en(i + 121, j + 15)] * QU, q32 = Q32[en(i + 61, j + 171)] * QU, e, r, f;
      X[10] = 3 + 22 * V[3]; pierre(i, j); e = X[9];
      f = CAILLOUX[en(i + 401, j + 211)] * HU;
      if (FINE) { r = V[12]; r = r < 0.02 ? 0.02 : r > 0.13 ? 0.13 : r; D[0] = r * (V[18] * TA[0] * (0.22 * q32 + 0.38 * Q16[en(i + 23, j + 41)] * QU) + TA[1] * (V[19] * 0.42 * q8 + 0.36 * Q4[k] * QU)) + (f > 0 ? f * 0.24 * lisse(0.45, 0.85, V[2]) : 0); }
      else D[0] = 0.045 * q32 + 0.022 * Q16[en(i + 23, j + 41)] * QU + 0.012 * q8 + 0.007 * Q4[k] * QU + (f > 0 ? f * 0.30 * lisse(0.45, 0.85, V[2]) : 0);
      D[1] = 6; D[2] = 0; D[3] = 0;
      f = lisse(0.0025, 0.05, V[5] * V[5] + V[6] * V[6]); r = (1 - f) * lisse(0.30, 0.65, V[1] + 0.2 * q32);
      if (r > 0.02) { f = TRACES[en(i + 77, j + 203)] * HU + 0.05 * q8; if (f < 0.20) { D[0] -= r * (FINE ? 0.022 : 0.055) * (1 - lisse(0.02, 0.20, f)); D[2] = f < 0.1 ? 0.2 * r : 0; } else if (f < 0.42) D[0] += r * (FINE ? 0.007 : 0.016) * (1 - abs(f - 0.31) / 0.11); }
      f = lisse(0.0025, 0.05, V[5] * V[5] + V[6] * V[6]) * lisse(0.10, 0.60, V[0] + 0.25 * q32);
      if (f > 0.02) { ravine(4.4, 2.9, 311); r = (X[9] + 0.35 * q8 - 0.12) * 1.15; r = r > 0 ? r > 1 ? 1 : r * r * (3 - 2 * r) : 0; D[0] += f * (FINE ? 0.010 - 0.065 * r : 0.03 - 0.20 * r); D[2] = r * f * 0.5; D[3] = r * f * 0.12; }
      if (B[mc * MI + 5]) { racines(k); D[0] += X[9]; }
      if (e > 0) { D[0] += e * 0.85; if (e > 0.04) { D[1] = ROCHE; D[2] = 0; } }
    }

    /* 7. herbe rase : le sol moutonne, l'herbe fait des mottes inégales, des pierres percent près de la roche */
    function herbe(i, j, k) {
      var q32 = Q32[en(i + 251, j + 19)] * QU, q8 = Q8[en(i + 21, j + 105)] * QU, b = (0.62 - 0.30 * V[17]) * q8 + (0.40 + 0.25 * V[17]) * Q4[en(i + 43, j + 9)] * QU + 0.30 * V[18] * Q16[en(i + 200, j + 330)] * QU + 0.60 * V[3] - 0.28, p = TOUFFES[k], e = p & 1023, c;
      if (FINE) { c = V[12]; c = c < 0.02 ? 0.02 : c > 0.12 ? 0.12 : c; D[0] = c * (V[18] * TA[2] * (0.21 * q32 + 0.37 * Q16[en(i + 401, j + 71)] * QU) + TA[3] * (V[19] * 0.30 * Q8[en(i + 321, j + 191)] + 0.16 * Q4[k]) * QU); c = 0.018 + 0.34 * c + 0.020 * V[2]; }
      else { D[0] = 0.055 * q32 + 0.035 * Q16[en(i + 401, j + 71)] * QU + 0.005 * Q4[k] * QU; c = 0.055 + 0.07 * V[2]; }
      D[1] = 7; D[2] = 0; D[3] = 0;
      if (b > 0) D[0] += (b > 0.7 ? 0.7 : b) * c; else { D[2] = b < -0.4 ? 0.10 : -0.25 * b; if (b < -0.62 && q32 > 0.05) D[1] = 6; }
      if (e && (p >> 10) < 4 + 40 * V[3]) D[0] += e * EU * (FINE ? 0.35 + 0.45 * V[2] : 0.55 + 0.65 * V[2]);
      if (B[mc * MI + 5]) { racines(k); D[0] += X[9] * 0.7; }
      X[10] = 2 + 46 * V[7]; pierre(i + 130, j + 260); e = X[9];
      if (e > 0) { e = e * 1.15 - 0.02; if (e > 0) { D[0] = max(D[0], 0.04 * q32 + e); if (e > 0.025) { D[1] = ROCHE; D[2] = 0; } } }
    }

    /* 8. sous-bois : sol souple, creux et bosses, racines, bois mort, quelques pierres */
    function litiere(i, j, k) {
      var q16 = Q16[en(i + 91, j + 171)] * QU, q32 = Q32[en(i + 351, j + 219)] * QU, e, c;
      X[10] = 2 + 24 * V[7] + 7 * V[3]; pierre(i + 330, j + 60); e = X[9];
      if (FINE) { c = V[12]; c = c < 0.03 ? 0.03 : c > 0.15 ? 0.15 : c; D[0] = c * (V[18] * TA[4] * (0.27 * q32 + 0.42 * q16) + TA[5] * (V[19] * 0.42 * Q8[en(i + 221, j + 35)] + 0.29 * Q4[k]) * QU); }
      else D[0] = 0.075 * q32 + 0.050 * q16 + 0.024 * Q8[en(i + 221, j + 35)] * QU + 0.007 * Q4[k] * QU;
      D[1] = 8; D[3] = 0;
      c = q16 + q32 * 0.6; D[2] = c < -0.4 ? (-0.4 - c) * 0.4 : 0; D[0] += BOIS[en(i + 61, j + 411)] * HU;
      if (B[mc * MI + 5]) { racines(k); D[0] += X[9]; }
      if (e > 0.02) { D[0] += e - 0.02; if (e > 0.05) D[1] = ROCHE; }
    }

    /* 9. boue : bosses molles, vieilles ornières qui se croisent, trous de pas, flaques à niveau */
    function boue(i, j, k) {
      var q8 = Q8[en(i + 141, j + 85)] * QU, q32 = Q32[en(i + 271, j + 131)] * QU, d = TRACES[k] * HU + 0.05 * q8, y, f = lisse(0.15, 0.55, V[3] + 0.15 * q32);
      y = (FINE ? 0.015 : 0.060) * q32 + (FINE ? 0.024 : 0.050) * Q16[en(i + 121, j + 301)] * QU + 0.024 * q8 + 0.008 * Q4[k] * QU - (PIERRES[en(i + 30, j + 160)] & 1023) * EU * 0.4;
      if (d < 0.20) y -= f * 0.15 * (1 - lisse(0.03, 0.20, d)); else if (d < 0.46) y += f * 0.045 * (1 - abs(d - 0.32) / 0.14);
      f = -0.075 + 0.085 * V[1];                                                                          /* niveau des flaques */
      D[1] = 9; D[2] = d < 0.12 ? 0.25 : 0; D[3] = 0.75;
      if (y < f) { D[0] = f - 0.004; D[3] = 1; D[2] = 0; } else D[0] = y;
    }

    /* 13. labour : sillons dans le sens du champ, mottes */
    function labour() {
      var i = pi, j = pj, x = i * PAS, z = j * PAS, k = en(i, j), a = B[mc * MI + 4] / 1000, q32 = Q32[en(i + 311, j + 27)] * QU, t = (x * cos(a) + z * sin(a)) / 0.62 + 0.20 * q32 + 0.10 * Q8[k] * QU, f = t - floor(t), e = CAILLOUX[en(i + 311, j + 27)] * HU;
      f = f < 0.5 ? f * 2 : 2 - f * 2; f = f * f * (3 - 2 * f);
      D[0] = 0.115 * (f - 0.5) + (e > 0 ? e : 0) * (0.10 + 0.22 * V[0]) + (FINE ? 0.008 : 0.03) * Q32[k] * QU; D[1] = 13; D[2] = (1 - f) * 0.3; D[3] = (1 - f) * 0.1;
    }

    /*
     * La nature n au point (i, j) → D : 0 hauteur, 1 nature, 2 creux, 3 humidité ; et, pour le mélange aux frontières : 4 niveau du sol meuble, 5 sa nature,
     * 6 dessus de la pierre (−9 : il n'y en a pas). Dans la roche, le sol meuble est ce qui comble les creux.
     */
    function nature(n, i, j, k) {
      switch (n) {
      case 0: calcaire(i, j, k); return;
      case 1: rhyolite(i, j, k); return;
      case 5: sable(i, j, k); break;
      case 6: terre(i, j, k); break;
      case 7: herbe(i, j, k); break;
      case 8: litiere(i, j, k); break;
      case 9: boue(i, j, k); break;
      case 13: labour(); break;
      case 2: pierrier(i, j, k); return;
      case 3: empierre(i, j, k); return;
      case 4: galets(i, j, k); return;
      default:                                                                                            /* goudron : lisse, à peine ondulé ; toujours le carreau d'origine */
        k = en(pi, pj); D[0] = D[6] = n === 10 ? (FINE ? 0.003 : 0.008) * Q32[k] * QU + 0.002 * Q8[k] * QU : 0.003 * Q8[k] * QU; D[1] = n; D[2] = D[3] = 0; D[4] = -9; return;
      }
      D[4] = D[0]; D[5] = D[1]; D[6] = -9;
    }

    /* ------------------------------------------------------------------ pistes */
    /* HM : les humeurs de la piste à l'abscisse retenue par profil, 0..1 ; PF, ce que profil confie aux suivantes : 0 bord, 1 part de sol mou, 2 de vase, 3 écart aux traces, 4 pente en long, 5 la même sans signe */
    var HM = new Float64Array(NK), PF = new Float64Array(6);
    /*
     * Profil en travers à l'abscisse s, e mètres à droite de l'axe, a mètres du tracé, demi-largeur l ; c : pente en long. Écrit E : 0 hauteur, 1 part de la piste
     * 0..1, 2 nature, 3 creux, 4 humidité. Tout suit l'axe : bombé, traces de roues, bourrelets, saignées ; l'état change en chemin (bon, creusé, raviné, ondulé). Là où le
     * terrain est humide, l'eau dort dans les ornières, mais la terre y reste portante : jamais plus de 17 cm de creux. La vraie boue, où l'on s'enlise, est réservée aux
     * bourbiers que la carte met sur l'axe. Quatre fonctions courtes plutôt qu'une longue : trop longue, un navigateur n'y fond plus les petits calculs, et chaque nombre
     * passé de l'un à l'autre lui coûte un objet.
     */
    function profil(q, i, j, k) {
      var e = Y[1], a = Y[2], s = Y[8], l = Y[9], c = V[5] * Y[5] + V[6] * Y[6], n = P.liste[q].nature, cote = e < 0 ? 0 : 1, q8 = Q8[en(i + 51, j + 151)] * QU, q4 = Q4[k] * QU, q16 = Q16[en(i + 251, j + 71)] * QU, bout, bord, m, t, r, vase;
      t = s * 2; kd = floor(t); E[9] = t - kd; kc = (P.c0[q] + kd) * NK;
      m = P.liste[q]; bout = m.bout0 > 0 && s < m.bout0 ? lisse(0, m.bout0, s) : 1; t = m.longueur - s; if (m.bout1 > 0 && t < m.bout1) bout *= lisse(0, m.bout1, t);      /* les bouts s'effacent (voir fondu) */
      E[8] = bout * (1 - lisse(l - 0.1, l + 0.95, a));
      if (n === 10) {                                                                                     /* goudron : bombé, lisse, bord franc et accotement */
        E[1] = bout * (1 - lisse(l + 0.35, l + 0.95, a)); m = 1 - lisse(l - 0.02, l + 0.14, a);
        E[0] = m * (0.020 * (1 - e * e / (l * l + 0.01)) + 0.004 * Q32[k] * QU) + (1 - m) * (-0.035 + 0.012 * q8 + 0.006 * q4); E[2] = a < l + 0.03 * q8 ? 10 : 3; E[3] = 0; E[4] = 0;
        return;
      }
      t = 0;
      if (FE && l < 1.25) {      /* le relief à 50 cm montre le vrai rebord d'un sentier taillé dans la pente : côté aval, son assise s'élargit de dix centimètres, pour que les roues y gardent leur place */
        t = V[6] * Y[5] - V[5] * Y[6]; t = 0.10 * lisse(0.06, 0.30, e < 0 ? t : -t); if (l > 1.1) t *= (1.25 - l) / 0.15;
      }
      bord = l + t + 0.34 * ((KA[kc + cote] + (KA[kc + NK + cote] - KA[kc + cote]) * E[9]) * 0.00392156862745098 - 0.5) + 0.04 * q8 + 0.03 * q4; m = bout * (1 - lisse(bord - 0.14, bord + 0.46, a)); E[1] = m;
      if (m <= 0) return;
      for (r = 0, t = E[9]; r < NK; r++) HM[r] = (KA[kc + r] + (KA[kc + NK + r] - KA[kc + r]) * t) * 0.00392156862745098;
      PF[0] = bord; PF[1] = lisse(0.50, 0.80, HM[HUMIDE]); vase = n === 3 ? 0 : HM[VASE]; if (vase > 0) vase = lisse(0.12, 0.80, vase); PF[2] = vase; PF[4] = c; PF[5] = c < 0 ? -c : c;
      PF[3] = e - 0.34 * (HM[3] - 0.5) * (l < 1.6 ? l - 0.6 : 1) + 0.05 * q8 + 0.012 * q4 + 0.06 * q16;      /* les traces serpentent un peu */
      E[2] = n; E[3] = 0; E[4] = PF[1] * 0.4;
      if (P.liste[q].sentier) {
        t = PF[3] / (l * 0.95); t = t * t; r = t < 1 ? -(0.02 + 0.08 * HM[2]) * (1 - t) * (1 - t) : 0; r += 0.012 * q8 + 0.006 * q4; E[0] = r; E[3] = t < 1 ? 0.10 : 0;
      } else if (n === 3) cheminEmpierre(q, i, j, k);
      else cheminDeTerre(i, j, k);
      parure(q, i, j, k);
    }
    /* chemin empierré : bombé, deux bandes de roulement à peine creusées, la tôle ondulée, les nids-de-poule en chapelets */
    function cheminEmpierre(q, i, j, k) {
      var e = Y[1], s = Y[8], l = Y[9], ec = PF[3], d = ec < 0 ? -ec : ec, etat = HM[2], q8 = Q8[en(i + 51, j + 151)] * QU, q4 = Q4[k] * QU, y, t, r, w, p;
      y = 0.022 * (1 - e * e / (l * l)) + 0.004 * q8; t = (d - 0.76) / 0.30; t = t * t;
      if (t < 1) { t = 1 - t; y -= (0.012 + 0.050 * etat) * t * t * (3 - 2 * t); } else if (d < 0.46) y += 0.014 * etat;
      if (l > 2.1) { t = e - (HM[14] - 0.5) * 2 * (l - 1.1); t = t < 0 ? -t : t; t = (t - 0.74) / 0.28; t = t * t; if (t < 1) { t = 1 - t; y -= 0.022 * (l - 2.1 < 0.8 ? (l - 2.1) / 0.8 : 1) * t * t * (3 - 2 * t); } }
      t = lisse(0.64, 0.84, HM[4]) * (1 - lisse(0.05, 0.10, PF[5])); if (t > 0) y += t * 0.017 * CO[floor(s * 1422) & 1023] * lisse(0.15, 0.7, l - d);      /* tôle ondulée : 72 cm */
      r = floor(s / 2.3); p = floor((ec + 40) / 1.25); w = rang(r, p + q * 64, 446);
      if (AL[w] < 0.04 + 0.75 * lisse(0.50, 0.90, etat)) {
        t = (s / 2.3 - r - 0.30 - 0.40 * AL[w + 1]) * 2.3; d = ((ec + 40) / 1.25 - p - 0.36 - 0.28 * AL[w + 2]) * 1.25; p = 0.20 + 0.28 * AL[w + 3];
        t = sqrt(t * t * 0.7 + d * d * 1.2) / p + 0.22 * q8 + 0.12 * q4; if (t < 1) { t = min(1, (1 - t) * 1.9); y -= (0.025 + 0.055 * AL[w + 4]) * t * t * (3 - 2 * t); E[3] += t * 0.35; E[4] += 0.12 * t; }
      }
      E[0] = y;
    }
    /*
     * Chemin de terre : deux ornières, de profondeur inégale, à l'écart changeant ; un tiers s'efface sur sol dur, d'autres s'y ajoutent dans les virages, où chacun coupe à sa
     * façon. Leurs bords sont ronds ; ils ne sont francs que dans la vase. Le bourrelet refoulé, la bande d'herbe au milieu
     */
    function cheminDeTerre(i, j, k) {
      var ec = PF[3], d = ec < 0 ? -ec : ec, mou = PF[1], vase = PF[2], q8 = Q8[en(i + 51, j + 151)] * QU, q4 = Q4[k] * QU, q16 = Q16[en(i + 251, j + 71)] * QU, y, t, r, w, p, g;
      p = ec < 0 ? 0 : 1; g = mou > vase ? mou : vase; r = lisse(0.33, 0.47, HM[CREUSE + p]); r = 0.15 + 0.85 * r; r += (1 - r) * g;
      w = (0.032 + 0.112 * HM[2]) * (0.5 + HM[5 + p]) * (1 + 0.35 * q16) * r + 0.04 * mou; w = w > 0.17 ? 0.17 : w; w += (0.15 - w) * vase;
      p = 0.76 + 0.12 * (HM[ECART] - 0.5); t = (d - p) / (0.34 - 0.05 * vase); t = t < 0 ? -t : t; y = 0.010;
      if (t < 1) { g = 1 - t * t; g *= g; if (vase > 0) g += (1 - lisse(0.42, 1, t) - g) * vase; y -= w * g; E[3] = 0.26 * (1 - t) * r; E[4] += mou * HM[BAS] * 0.9 * (1 - t * t); }
      else if (t < 1.9) { t = (t - 1) / 0.9; y += (0.006 + (0.13 + 0.09 * vase) * w) * t * (1 - t) * 4 * (t < 0.5 ? 1 : 0.8); }
      g = HM[VIRAGE] * 2 - 1; r = g < 0 ? -g : g;
      if (r > 0.22) { t = ec + (g < 0 ? -0.38 : 0.38); t = ((t < 0 ? -t : t) - p) / 0.30; t *= t; if (t < 1) { t = 1 - t; y -= 0.5 * w * lisse(0.22, 0.60, r) * t * t; E[3] += 0.08 * t; } }
      t = (TOUFFES[k] & 1023) * EU; if (d < 0.32 + 0.12 * q8 + 0.12 * q4 && (HM[7] - 0.62) * 1.7 + 0.45 * q8 + 0.40 * q4 + 4 * t > 0.10) { y += 0.010 + 0.6 * t + 0.012 * q4; E[2] = 7; }      /* par touffes, jamais en ruban */
      E[0] = y + (0.010 * q8 + 0.005 * q4);
    }
    /* ce que le temps ajoute à toute piste qui n'est pas goudronnée : la vase, la rigole et les revers d'eau, les pierres, la roche du dessous, le bourrelet du bord */
    function parure(q, i, j, k) {
      var e = Y[1], a = Y[2], s = Y[8], l = Y[9], c = PF[4], raide = PF[5], n = P.liste[q].nature, sentier = P.liste[q].sentier, q8 = Q8[en(i + 51, j + 151)] * QU, q4 = Q4[k] * QU, vase = PF[2], y = E[0], nn = E[2], creux = E[3], hum = E[4], t, r, d, w, p;
      if (vase > 0) { y -= 0.05 * vase * (1 - lisse(l * 0.7, l + 0.2, a)) + 0.025 * vase * q8; if (vase > 0.5 + 0.22 * q8 + 0.16 * q4) { nn = 9; hum = 1; creux *= 0.5; } }
      /* l'eau de pluie : une rigole qui divague dans la pente, plus fort là où c'est raide */
      t = lisse(0.045, 0.17, raide) * lisse(0.36, 0.72, HM[8]);
      if (t > 0.02) {
        r = e - l * 0.70 * (2 * HM[9] - 1) - 0.12 * Q16[k] * QU; d = r / (0.17 + 0.13 * HM[10]); d = d * d;
        if (d < 1) { d = 1 - d; y -= t * (0.040 + 0.085 * V[0]) * d * d * (3 - 2 * d); creux += 0.4 * t * d; } else if (d < 3.2) y += t * 0.010;
      }
      /* revers d'eau : une bosse en biais tous les 45 m dans les fortes pentes, sa saignée côté amont ; avec la haute finesse, on ne les invente plus : les vrais sont dans le laser (voir bosses) */
      if (!FE && raide > 0.075 && !sentier) {
        t = s + 0.42 * e; r = floor(t / 45); d = t - (r + 0.25 + 0.5 * AL[rang(r, q, 447)]) * 45; if (c > 0) d = -d;             /* d > 0 : vers l'aval */
        w = lisse(0.075, 0.13, raide); t = d / 1.35; t = t * t; if (t < 1) { t = 1 - t; y += w * 0.135 * t * t; } t = (d + 1.75) / 0.85; t = t * t; if (t < 1) { t = 1 - t; y -= w * 0.060 * t * t; }
      }
      /* pierres prises dans le sol : petites sur la bande de roulement, plus grosses au bord */
      p = PIERRES[en(i + 200, j + 300)]; r = (p & 1023) * EU;
      if (r > 0 && vase < 0.3 && (p >> 10) < (n === 3 ? 5 : 3) + 22 * V[3] * HM[2] + 10 * V[7] + 9 * lisse(l - 0.35, l + 0.15, a)) { d = lisse(l * 0.6, l, a); w = r * (0.34 + 0.4 * d); t = 0.036 + 0.05 * d; y += w > t ? t : w; if (w > 0.022) { nn = ROCHE; hum = PF[1] * 0.2; } }
      /* la roche du dessous affleure, par éclats au contour cassé : usée par les roues, jamais une marche ; la terre de la piste la voile tant qu'elle ne dépasse pas de trois centimètres */
      if (V[7] > 0.10 && (n !== 3 || l < 2.6)) {
        p = en(2 * i + 29, 2 * j + 151); w = (ROCHE ? RP[p] : LP[p]) * HU + 0.050 * q8 + 0.045 * q4; d = (ROCHE ? RD[p] : LD[p]) * HU * 0.5;
        w = w * 0.62 + 0.035 - (1 - lisse(0.10, 0.55, V[7])) * 0.10 - 0.10 * HM[11]; if (d < 0.10) w -= (0.10 - d) * 0.8; if (n === 3) w -= 0.25 * lisse(1.9, 2.6, l);
        p = en(4 * i + 171, 4 * j + 61); w += (ROCHE ? RP[p] : LP[p]) * HU * 0.38; d = (ROCHE ? RD[p] : LD[p]) * HU * 0.25; if (d < 0.045) w -= (0.045 - d) * 1.3;      /* des éclats de 40 cm, plus ou moins enfoncés */
        if (w > y) { t = w - y; p = w - (y < 0 ? 0.3 * y : y); y += t < 0.045 ? t : 0.045 + (t - 0.045) * 0.22; if (p > 0.030 + 0.014 * q4) { nn = ROCHE; hum = 0; } creux *= 0.3; }
      }
      /* bourrelet du bord, rejeté par les roues et la lame */
      t = (a - PF[0] - 0.12) / 0.42; t = t * t; if (t < 1 && !sentier) { t = 1 - t; y += (0.015 + 0.075 * HM[e < 0 ? 12 : 13]) * t * t; }
      E[0] = y; E[2] = nn; E[3] = creux; E[4] = hum;
    }
    /*
     * Pied du point courant sur la piste, à partir du tronçon k, le plus proche : là où le travers, qui tourne peu à peu d'un sommet au suivant, passe par le point ; l'axe
     * s'arrondit entre deux sommets (courbe d'Hermite). → YK tronçon ; Y : 0 fraction, 1 écart (m, à droite), 2 distance, 3 et 4 le pied, 5 et 6 la direction (et, pour profil :
     * 7 altitude lissée du laser, 8 abscisse, 9 demi-largeur)
     */
    var YK = 0, Y = new Float64Array(10), PT = P.t, PV = P.v;
    function pied(k) {
      var x = pi * PAS, z = pj * PAS, n, q, t = 0, sens = 0, ux, uz, px, pz, a, b, c, o = 0, e;
      for (n = 0; ; n++) {
        q = 4 * k; px = x - P.x[k]; pz = z - P.z[k]; ux = P.x[k + 1] - P.x[k]; uz = P.z[k + 1] - P.z[k]; c = px * PT[q] + pz * PT[q + 1];
        if (c < 0) { if (n < 4 && sens <= 0 && PV[k] & 1) { k--; sens = -1; continue; } t = 0; break; }
        if ((px - ux) * PT[q + 2] + (pz - uz) * PT[q + 3] > 0) { if (n < 4 && sens >= 0 && PV[k] & 2) { k++; sens = 1; continue; } t = 1; break; }
        a = PT[q + 2] - PT[q]; b = PT[q + 3] - PT[q + 1]; e = px * a + pz * b - ux * PT[q] - uz * PT[q + 1]; o = e * e + 4 * (ux * a + uz * b) * c; o = -e + sqrt(o > 0 ? o : 0);
        t = o > 1e-9 ? 2 * c / o : 0; t = t > 1 ? 1 : t; o = 1;
        break;
      }
      a = PT[q] + (PT[q + 2] - PT[q]) * t; b = PT[q + 1] + (PT[q + 3] - PT[q + 1]) * t; e = 1 / sqrt(a * a + b * b); Y[5] = a *= e; Y[6] = b *= e;
      px -= t * ux; pz -= t * uz; YK = k; Y[0] = t; e = pz * a - px * b;
      if (o) {
        c = sqrt(ux * ux + uz * uz); o = t * (1 - t) * ((1 - t) * ((PT[q + 1] * c - uz) * a - (PT[q] * c - ux) * b) - t * ((PT[q + 3] * c - uz) * a - (PT[q + 2] * c - ux) * b));
        e -= o; Y[2] = e < 0 ? -e : e;
      } else Y[2] = sqrt(px * px + pz * pz);
      Y[1] = e; Y[3] = P.x[k] + t * ux - o * b; Y[4] = P.z[k] + t * uz + o * a;
    }
    /*
     * La piste q vue du point dont pied() vient de trouver la place. Son assiette est lissée (pas de grain du laser sous les roues)
     * et en partie remise à plat en travers, comme un chemin taillé dans le versant ; une route l'est presque tout à fait, en travers et en long. E : 5 assiette (m), 6 poids aux carrefours (1 sur l'axe, presque rien au bord),
     * 7 priorité sur les pistes moins importantes : 1, sauf au bout que l'une d'elles prolonge ; 8 part de l'assiette, un peu plus large que celle de la piste (elle est
     * rendue) : un chemin rejoint en pente douce la plate-forme de la route.
     */
    function surPiste(q, i, j, k) {
      var l = P.w[YK] + (P.w[YK + 1] - P.w[YK]) * Y[0], s = P.s[YK] + (P.s[YK + 1] - P.s[YK]) * Y[0], r, t, p, y = Y[7], ua, ub, uc, D, c, m, n;
      if (Y[2] > l + 0.95) return false;
      Y[8] = s; Y[9] = l; profil(q, i, j, k);
      if (E[8] <= 0) return false;
      r = P.liste[q];
      t = E[9] + 0.5; p = floor(t); t -= p; p += kd; ua = 0.5 * (1 - t) * (1 - t); ub = 0.5 + t - t * t; uc = 0.5 * t * t;
      if (r.assiette) {
        D = r.assiette; t = H0 + ua * D[p] + ub * D[p + 1] + uc * D[p + 2]; D = r.devers;
        E[5] = D ? y + (t + Y[1] * (ua * D[p] + ub * D[p + 1] + uc * D[p + 2]) - y) * PLAN : y + (t - y) * 0.85;
      } else {
        c = r.sentier ? 0.80 : r.nature === 3 ? 0.35 : 0.45; t = assise(rel, Y[3], Y[4]);
        if (D = r.raccord) t += ua * D[p] + ub * D[p + 1] + uc * D[p + 2], y += ua * D[p] + ub * D[p + 1] + uc * D[p + 2];
        if (D = r.bosses) {                                                   /* les vraies bosses, d'après trois lignes : au point (y) et sur l'axe (t) */
          p *= 3; t += ua * D[p + 1] + ub * D[p + 4] + uc * D[p + 7]; m = Y[1] / (0.55 * l); n = m < 0 ? 0 : 2; m = m < 0 ? -m : m; m = m > 1 ? 1 : m * m * (3 - 2 * m);
          y += (1 - m) * (ua * D[p + 1] + ub * D[p + 4] + uc * D[p + 7]) + m * (ua * D[p + n] + ub * D[p + n + 3] + uc * D[p + n + 6]);
        }
        E[5] = y + (t - y) * c;
      }
      r = 1 - Y[2] / (l + 0.55); E[6] = r > 0 ? 0.03 + r * r : 0.03;
      r = P.liste[q]; l = s; E[7] = (r.bout0 < 0 ? lisse(0, 3, l) : 1) * (r.bout1 < 0 ? lisse(0, 3, r.longueur - l) : 1);
      return true;
    }

    /* ------------------------------------------------------------------ un point */
    /*
     * La nature n, ou, si n < 0, toutes celles d'alentour, chacune selon sa part ; la frontière est gauchie. Une nature s'enfonce à mesure qu'elle cède la place. La pierre
     * garde son relief, la plus haute l'emporte : elle perce au bord du pré. Les sols meubles, eux, passent de l'un à l'autre en pente douce, sans marche. → D
     */
    var NM4 = new Int32Array(4), PM = new Float64Array(4);
    function melange(n, i, j) {
      var b = mc * MI, p, q, t, u, v, wa, wb, wc, wd, wm, wr = 1, s, d, w, e, i2, j2, dur = -9, nd = 0, cd = 0, ud = 0, mou = -9, ns = 0, cs = 0, us = 0, gp = 0, gh = 0, gw = 0;
      sens = B[b + 9];
      if (sens) {
        i2 = sens * i + B[b + 7]; j2 = sens * j + B[b + 8];
        if (n >= 0) { seule = true; nature(n, i2, j2, en(i2, j2)); return; }
        RI[0] = B[b + 7]; RJ[0] = B[b + 8]; RS[0] = sens; RW[0] = 1; nr = 1;
      } else { regions(i, j, i & 7, j & 7); wr = RW[0]; for (p = 1; p < nr; p++) if (RW[p] > wr) wr = RW[p]; }
      if (n >= 0) {
        if (nr === 1) { seule = true; sens = RS[0]; i2 = sens * i + RI[0]; j2 = sens * j + RJ[0]; nature(n, i2, j2, en(i2, j2)); return; }
        NM4[0] = n; PM[0] = 1; PM[1] = PM[2] = PM[3] = 0; wm = 1;
      } else {
      u = (i * PAS + (D32 * Q32[en(i + 401, j + 301)] + D16 * Q16[en(i + 163, j + 13)] + D8 * Q8[en(i + 33, j + 77)] + D4 * Q4[en(i + 7, j + 419)]) * QU) * PN;
      v = (j * PAS + (D32 * Q32[en(i + 201, j + 101)] + D16 * Q16[en(i + 63, j + 263)] + D8 * Q8[en(i + 133, j + 177)] + D4 * Q4[en(i + 319, j + 55)]) * QU) * PN;
      q = floor(u); t = floor(v); u -= q; v -= t; q = q < 0 ? 0 : q > NN - 2 ? NN - 2 : q; t = t < 0 ? 0 : t > NN - 2 ? NN - 2 : t; t = t * NN + q;
      u = u * u * (3 - 2 * u); v = v * v * (3 - 2 * v);
      NM4[0] = GN[t]; NM4[1] = GN[t + 1]; NM4[2] = GN[t + NN]; NM4[3] = GN[t + NN + 1]; wa = (1 - u) * (1 - v); wb = u * (1 - v); wc = (1 - u) * v; wd = u * v;
      if (NM4[1] === NM4[0]) { wa += wb; wb = 0; } if (NM4[2] === NM4[0]) { wa += wc; wc = 0; } else if (NM4[2] === NM4[1]) { wb += wc; wc = 0; }
      if (NM4[3] === NM4[0]) { wa += wd; wd = 0; } else if (NM4[3] === NM4[1]) { wb += wd; wd = 0; } else if (NM4[3] === NM4[2]) { wc += wd; wd = 0; }
      if (nr === 1 && wb === 0 && wc === 0 && wd === 0) { seule = true; sens = RS[0]; i2 = sens * i + RI[0]; j2 = sens * j + RJ[0]; nature(NM4[0], i2, j2, en(i2, j2)); return; }
      wm = wa > wb ? wa : wb; if (wc > wm) wm = wc; if (wd > wm) wm = wd; PM[0] = wa; PM[1] = wb; PM[2] = wc; PM[3] = wd;
      }
      if (FE && n < 0) {                                                      /* la roche gagne là où le laser la voit en saillie, l'herbe et les feuilles dans les creux */
        t = V[10] * 5; t = t < -0.6 ? -0.6 : t > 0.6 ? 0.6 : t; wm = 0;
        for (q = 0; q < 4; q++) if (PM[q] > 0) { p = NM4[q]; PM[q] *= p < 3 ? 1 + t : p === 7 || p === 8 ? 1 - t : 1; if (PM[q] > wm) wm = PM[q]; }
      }
      seule = false; wm *= wr; s = 0.42 / wm; d = 0.3 * wm;                                  /* moins que cela : trop enfoncée pour dépasser */
      for (p = 0; p < nr; p++) for (q = 0; q < 4; q++) {
        w = PM[q] * RW[p]; if (w <= d) continue;
        sens = RS[p]; i2 = sens * i + RI[p]; j2 = sens * j + RJ[p]; nature(NM4[q], i2, j2, en(i2, j2)); e = s * (wm - w);
        if (D[6] - e > dur) { dur = D[6] - e; nd = D[6] >= D[4] ? D[1] : NM4[q]; cd = D[2]; ud = D[3]; }
        if (D[4] < -8) continue;
        gp += w - d; gh += (w - d) * D[4]; if (w > gw) gw = w;
        e -= 0.05 * Q4[en(i + 61 * NM4[q], j + 23 * NM4[q])] * QU;                                        /* leur frontière s'effrange */
        if (D[4] - e > mou) { mou = D[4] - e; ns = D[5]; cs = D[2]; us = D[3]; }
      }
      if (gp > 0) mou = gh / gp - s * (wm - gw);
      if (dur >= mou) { D[0] = dur; D[1] = nd; D[2] = cd; D[3] = ud; } else { D[0] = mou; D[1] = ns; D[2] = cs; D[3] = us; }
    }
    /*
     * Les pistes à portée, s'il y en a : chaque branche par son point le plus proche. Aux carrefours, elles se fondent selon leur part, la plus importante
     * d'abord : un sentier s'arrête au bord de la route, il ne passe pas dessus ; et son relief pèse d'autant plus qu'on est au milieu de sa voie : le bourrelet
     * de l'une s'ouvre devant l'autre. Les assiettes, elles, se raccordent en pente douce. F : hauteur, part, nature, creux, humidité ; BR : le même relevé, par branche.
     */
    var F = new Float64Array(5), BR = new Float64Array(10 * 48);
    function pistes(n, b, o, i, j, k) {
      var x = i * PAS, z = j * PAS, c = 0, nb = 0, q, t, d, g, d1, k1, ax, az, ux, uz, dx, dz, wa, w, e, u = 0, v = 0, ua = 0, va = 0;
      F[1] = 0; Y[7] = HL[4] * WL[o] + HL[5] * WL[o + 1] + HL[6] * WL[o + 2] + HL[7] * WL[o + 3];
      while (c < n) {
        q = P.g[B[b + MT + c]]; d1 = 1e9; k1 = 0;
        for (; c < n && P.g[t = B[b + MT + c]] === q; c++) {
          ax = P.x[t]; az = P.z[t]; ux = P.x[t + 1] - ax; uz = P.z[t + 1] - az; dx = x - ax; dz = z - az; g = (dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-9);
          g = g < 0 ? 0 : g > 1 ? 1 : g; dx -= g * ux; dz -= g * uz; d = dx * dx + dz * dz;
          if (d < d1) { d1 = d; k1 = t; }
        }
        t = (P.w[k1] > P.w[k1 + 1] ? P.w[k1] : P.w[k1 + 1]) + 1.65; if (d1 > t * t) continue;        /* la courbe s'écarte de la corde de 65 cm au plus */
        pied(k1); if (!surPiste(P.q[k1], i, j, k)) continue;
        t = 10 * nb++; BR[t] = E[0]; BR[t + 1] = E[1]; BR[t + 2] = E[2]; BR[t + 3] = E[3]; BR[t + 4] = E[4];
        BR[t + 5] = P.liste[P.q[k1]].importance; BR[t + 6] = E[6]; BR[t + 7] = E[7]; BR[t + 8] = E[5]; BR[t + 9] = E[8];
      }
      if (nb === 1) { F[0] = BR[0] + BR[8]; F[1] = BR[1]; F[2] = BR[2]; F[3] = BR[3]; F[4] = BR[4]; return; }
      for (d = 0, t = 0; t < 10 * nb; t += 10) {
        wa = BR[t + 1]; if (wa > F[1]) F[1] = wa;
        for (g = 0, w = 0, e = BR[t + 9], q = 0; q < 10 * nb; q += 10) {
          if (BR[q + 5] > BR[t + 5]) { g = max(g, BR[q + 1] * BR[q + 7]); w = max(w, BR[q + 9] * BR[q + 7]); }
          else if (q !== t && BR[q + 5] === BR[t + 5]) e *= BR[t + 6] / (BR[t + 6] + BR[q + 9] * BR[q + 6]);
        }
        w = e * (1 - w); ua += w * BR[t + 8]; va += w; wa *= (1 - g) * BR[t + 6]; u += wa * BR[t]; v += wa;
        wa *= 1 + 0.8 * Q8[en(i + 29 * t + 11, j + 57)] * QU; if (wa > d) { d = wa; F[2] = BR[t + 2]; F[3] = BR[t + 3]; F[4] = BR[t + 4]; }
      }
      if (v > 0) F[0] = u / v + ua / va;
    }
    function point(i, j, R) {
      var m = maille(i >> 3, j >> 3), a = m * MD, b = m * MI, fi = i & 7, fj = j & 7, o = fi * 4, y, k = en(i, j), x = i * PAS, z = j * PAS, u, v, c, w = 0, hm, nm, cm, um;
      if (m !== lm || fj !== lj) rangee(m, fj);
      if (FE) { c = 8 + (fi >> 2); w = (fi & 3) * 4; y = HL[c] * WV[w] + HL[c + 1] * WV[w + 1] + HL[c + 2] * WV[w + 2] + HL[c + 3] * WV[w + 3]; w = 0; }
      else y = HL[0] * WP[o] + HL[1] * WP[o + 1] + HL[2] * WP[o + 2] + HL[3] * WP[o + 3];
      um = VA[11] + fi * VB[11]; um = (um < 0 ? 0 : um > 1 ? 1 : um) * 0.8;
      if (!avec) { R[0] = floor(y * ARRONDI + 0.5) / ARRONDI; R[1] = carte.nature[borne((j + 8) >> 4, 0, n2 - 1) * n2 + borne((i + 8) >> 4, 0, n2 - 1)]; R[2] = 0; R[3] = min(1, um + pluie * 0.7); return; }
      V[0] = VA[0] + fi * VB[0]; V[1] = VA[1] + fi * VB[1]; V[2] = VA[2] + fi * VB[2]; V[3] = VA[3] + fi * VB[3];
      V[4] = VA[4] + fi * VB[4]; V[5] = VA[5] + fi * VB[5]; V[6] = VA[6] + fi * VB[6]; V[7] = VA[7] + fi * VB[7]; V[8] = VA[8] + fi * VB[8]; V[9] = VA[9] + fi * VB[9]; V[10] = VA[10] + fi * VB[10]; V[12] = VA[12] + fi * VB[12]; V[17] = VA[13] + fi * VB[13]; V[18] = (1 - V[17]) * (1 - V[17]); V[19] = 1 - 0.75 * V[17];
      mc = m; pi = i; pj = j; V[11] = y;
      if (B[b + 11]) { arete(a, fi, fj, i, j); if (V[14] > 0) { if (ROCHE) ressauts(i, j); else bancs(i, j); } else V[16] = 0; y = V[11]; } else V[13] = V[14] = V[16] = 0;
      if (B[b + 3]) { pistes(B[b + 3], b, o, i, j, k); w = F[1]; }
      if (w < 1) { melange(B[b + 2], i, j); hm = y + D[0]; nm = D[1]; cm = D[2]; um += D[3]; } else { hm = F[0]; nm = F[2]; cm = 0; }
      if (w > 0) {
        hm += (F[0] - hm) * w;
        c = (0.07 * Q8[en(i + 109, j + 9)] + 0.17 * Q4[en(i + 39, j + 409)]) * QU; if (nm === 7 || nm === 8) c += (TOUFFES[en(i + 87, j + 219)] & 1023) * EU * 3.2;      /* l'herbe mord, touffe par touffe */
        if (w > 0.5 + (c > 0.42 ? 0.42 : c)) { nm = F[2]; cm = F[3]; um = um * 0.5 + F[4]; } else cm *= 1 - w;
      }
      if (B[b + 10]) {                                                                                    /* un bourbier voulu par la partie */
        c = TROUS[B[b + 10] - 1]; w = (c.cap || 0) * RAD; u = x + carte.x0 - c.x; v = z + carte.z0 - c.z; w = sqrt(u * u + v * v) > 0 ? trou(c, u * cos(w) + v * sin(w), v * cos(w) - u * sin(w), i, j) : 1;
        if (w > 0) { boue(i, j, k); hm += (y - 0.14 + 0.8 * D[0] - hm) * w; if (w > 0.5 + 0.2 * Q4[k] * QU) { nm = 9; cm = D[2]; um = max(um, D[3]); } else um = max(um, w * 1.4); }
      }
      c = B[b + 6];                                                                                       /* là où l'on pose un véhicule, le sol s'apaise */
      if (c) { u = x + carte.x0 - DEP[c - 1].x; v = z + carte.z0 - DEP[c - 1].z; hm = y + (hm - y) * (0.22 + 0.78 * lisse(3, 6.8, sqrt(u * u + v * v))); }
      um += pluie * (nm > 8 || nm < 5 ? 0.5 : 0.8) * (1 + cm);
      R[0] = floor(hm * ARRONDI + 0.5) / ARRONDI; R[1] = nm; R[2] = cm > 1 ? 1 : cm < 0 ? 0 : cm; R[3] = um > 1 ? 1 : um < 0 ? 0 : um;
    }
    /* part (0..1) du bourbier t au point (u, v) de son repère : un ovale de 2 r sur L mètres, aux bords irréguliers, fondus sur un mètre */
    function trou(t, u, v, i, j) {
      var L = max(t.L || 0, 2 * t.r) / 2, d = sqrt(u * u / (t.r * t.r) + v * v / (L * L));
      return 1 - lisse(-0.7, 0.5, (d - 1) * t.r + (0.45 * Q16[en(i + 99, j + 77)] + 0.20 * Q8[en(i + 7, j + 177)]) * QU);
    }
    function natureBrute(i, j) {
      var a = PORTE === 2 ? (i + 8) >> 4 : (i + 4) >> 3, b = PORTE === 2 ? (j + 8) >> 4 : (j + 4) >> 3;
      return GN[(b < 0 ? 0 : b >= NN ? NN - 1 : b) * NN + (a < 0 ? 0 : a >= NN ? NN - 1 : a)];
    }
    /* relief laser, en mètres depuis le coin */
    function base(x, z) {
      var ci = floor(x), cj = floor(z), j, q, r, y = 0, i0 = ci - 1, i1 = ci, i2 = ci + 1, i3 = ci + 2;
      if (FE && ci > 1 && cj > 1 && ci < N1 - 4 && cj < N1 - 4) return vive(rel, x, z);
      poids(x - ci, wx, 0); poids(z - cj, wx, 4);
      if (i0 < 0 || i3 >= N1) { i0 = i0 < 0 ? 0 : i0 >= N1 ? N1 - 1 : i0; i1 = i1 < 0 ? 0 : i1 >= N1 ? N1 - 1 : i1; i2 = i2 < 0 ? 0 : i2 >= N1 ? N1 - 1 : i2; i3 = i3 < 0 ? 0 : i3 >= N1 ? N1 - 1 : i3; }
      for (j = 0; j < 4; j++) {
        q = cj - 1 + j; q = (q < 0 ? 0 : q >= N1 ? N1 - 1 : q) * N1; r = h[q + i0] * wx[0] + h[q + i1] * wx[1] + h[q + i2] * wx[2] + h[q + i3] * wx[3];
        y += r * wx[4 + j];
      }
      return H0 + U * y;
    }
    return { point: point, base: base, natureBrute: natureBrute };
  }

  /* ================================================================== 9. le sol complet */
  /*
   * creer(carte, {graine, humidite, gras, objets, formes, degage, bourbiers, detail, ornieres (blocs gardés)}) → S, au visage du § 4 du cahier.
   *   graine : celle de la carte si l'on n'en donne pas ; une autre refait toute la préparation de la carte, d'un bloc (près d'une seconde)
   *   bourbiers [{x, z, r (demi-largeur), L (longueur le long du cap), cap, fond (m de vase, celui de la nature sinon)}] : la seule vraie boue sur les pistes ; ni roche ni plante n'y pousse
   *   blocs : 64 × 64 points, 8 m ; carreaux : 32 m (roches et plantes) ; clé d'un bloc : (bj + 512) × 2048 + bi + 512
   */
  var BLOC = 64, BB = 4096, CARREAU = 32, RESERVE = 256, FRAIS = 0.62;
  function arrondi(v) { return Math.round(v * ARRONDI) / ARRONDI; }

  function creer(carte, options) {
    var o = options || {}, graine = o.graine !== undefined ? o.graine : carte.graine !== undefined ? carte.graine : 1, taches = preparation(carte, graine), T, S = {}, X0 = carte.x0, Z0 = carte.z0, COTE = carte.cote, i, k;
    for (i = 0; i < taches.length; i++) taches[i]();
    T = tables(graine);
    var formes = o.formes && o.formes.length ? o.formes : null, humidite = o.humidite || 0, detail = o.detail !== false, arbresEn = null;
    var DET = Detail(carte, T, { detail: detail, humidite: humidite, bourbiers: o.bourbiers, troncs: function (ci, cj, A, a) { return arbresEn ? arbresEn(ci, cj, A, a) : 0; } }), point = DET.point, R = new Float64Array(4), P = carte.P, AL = T.AL;
    var nBlocs = COTE / 8, nCar = COTE / CARREAU, fenetres = [], tour = 1, GRAND = carte.G, nGrand = carte.nG;

    /* ------------------------------------------------------------------ ornières : gardées bloc par bloc, les plus anciennes s'effacent */
    var NO = o.ornieres || 256, oD = null, oC = null, oCle = new Int32Array(NO).fill(-1), oQuand = new Float64Array(NO), oOu = new Int16Array(nBlocs * nBlocs).fill(-1), oN = 0;
    function delta(i, j) {
      var a = i >> 6, b = j >> 6, s;
      if (a < 0 || b < 0 || a >= nBlocs || b >= nBlocs || (s = oOu[b * nBlocs + a]) < 0) return 0;
      return arrondi(oD[s * BB + ((j & 63) << 6) + (i & 63)]);
    }
    function tassement(i, j) {
      var a = i >> 6, b = j >> 6, s;
      if (a < 0 || b < 0 || a >= nBlocs || b >= nBlocs || (s = oOu[b * nBlocs + a]) < 0) return 0;
      return oC[s * BB + ((j & 63) << 6) + (i & 63)];
    }
    function casierOrniere(a, b) {
      var c = b * nBlocs + a, s = oOu[c], k, m, q;
      if (s >= 0) { oQuand[s] = tour++; return s; }
      if (!oD) { oD = new Float32Array(NO * BB); oC = new Uint8Array(NO * BB); }
      if (oN < NO) s = oN++;
      else {                                                                 /* plein : on oublie le plus vieux qui n'est sous aucune fenêtre */
        m = 1e300; s = 0;
        for (k = 0; k < NO; k++) if (oQuand[k] < m && aucuneFenetre(oCle[k])) { m = oQuand[k]; s = k; }
        if (m === 1e300) for (k = 0; k < NO; k++) if (oQuand[k] < m) { m = oQuand[k]; s = k; }
        q = oCle[s]; oOu[q] = -1; oubliee(q % nBlocs, floor(q / nBlocs));
        oD.fill(0, s * BB, s * BB + BB); oC.fill(0, s * BB, s * BB + BB);
      }
      oCle[s] = c; oOu[c] = s; oQuand[s] = tour++;
      return s;
    }
    function aucuneFenetre(c) { var a = c % nBlocs, b = floor(c / nBlocs), f; for (f = 0; f < fenetres.length; f++) if (fenetres[f].tient(a, b)) return false; return true; }
    function oubliee(a, b) { for (var f = 0; f < fenetres.length; f++) fenetres[f].refaire(a, b); }

    /* ------------------------------------------------------------------ points isolés : une petite mémoire, pour les roues hors de toute fenêtre */
    var NP = 4096, pI = new Int32Array(NP).fill(0x7FFFFFFF), pJ = new Int32Array(NP), pH = new Float64Array(NP), pT = new Uint8Array(NP), pM = new Uint8Array(NP);
    function isole(i, j) {
      var c = ((j & 63) << 6) | (i & 63);
      if (pI[c] === i && pJ[c] === j) return c;
      point(i, j, R); pI[c] = i; pJ[c] = j; pH[c] = R[0]; pT[c] = R[1]; pM[c] = R[3] * 255 + 0.5;
      return c;
    }

    /* ------------------------------------------------------------------ la fenêtre fine */
    function Fenetre(n) {
      this.n = n; this.masque = n - 1; this.nb = n / BLOC; this.m8 = this.nb - 1; this.pas = PAS;
      this.dec = Math.round(Math.log(n) / Math.LN2);
      this.H = new Float32Array(n * n); this.N = new Uint8Array(n * n * 4); this.T = new Uint8Array(n * n); this.M = new Uint8Array(n * n); this.C = new Uint8Array(n * n);
      this.i0 = 0x40000000; this.j0 = 0; this.prete = false;                  /* coin voulu, en points comptés depuis (x0, z0) */
      this.qui = new Int32Array(this.nb * this.nb).fill(-1); this.redo = new Uint8Array(this.nb * this.nb);
      this.sales = new Int32Array(this.nb * this.nb); this.nSales = 0; this.sale = new Uint8Array(this.nb * this.nb);
      this.reste = this.nb * this.nb;
      this.cle = -1; this.bi = 0; this.bj = 0; this.ligne = 0;                /* bloc en cours */
    }
    var LB = BLOC + 2, bH = new Float64Array(LB * LB), bT = new Uint8Array(LB * LB), bO = new Float32Array(LB * LB), bM = new Uint8Array(LB * LB), bC = new Uint8Array(LB * LB), occupe = null;
    function cle(a, b) { return (b + 512) * 2048 + a + 512; }

    Fenetre.prototype.tient = function (a, b) { var m = this.nb - 1; return this.qui[(b & m) * this.nb + (a & m)] === cle(a, b); };
    Fenetre.prototype.refaire = function (a, b) { var m = this.nb - 1, s = (b & m) * this.nb + (a & m); if (this.qui[s] === cle(a, b)) this.redo[s] = 1; };
    Fenetre.prototype.pret = function (x, z) { return this.tient(floor((x - X0) / 8), floor((z - Z0) / 8)); };
    Fenetre.prototype.ombre = function (x, z) {
      var i = Math.round((x - X0) / PAS), j = Math.round((z - Z0) / PAS);
      return this.tient(i >> 6, j >> 6) ? this.N[((((j & this.masque) << this.dec) | (i & this.masque)) << 2) + 3] / 255 : 0;
    };
    Fenetre.prototype.vide = function () { for (var k = 0; k < this.nSales; k++) this.sale[this.sales[k]] = 0; this.nSales = 0; };
    Fenetre.prototype.salit = function (s) { if (!this.sale[s]) { this.sale[s] = 1; this.sales[this.nSales++] = s; } };
    Fenetre.prototype.detruire = function () { var k = fenetres.indexOf(this); if (k >= 0) fenetres.splice(k, 1); this.qui.fill(-1); if (occupe === this) occupe = null; };

    /*
     * suivre(x, z, ms, vx, vz) → blocs terminés pendant cet appel. Le plus proche d'abord (de là où l'on sera dans une demi-seconde si la vitesse est donnée).
     * Le calcul s'arrête net entre deux rangées quand le temps est écoulé, et reprend à l'appel suivant. F.reste : blocs qui manquent encore.
     */
    Fenetre.prototype.suivre = function (x, z, ms, vx, vz) {
      var gx = (x - X0) / 8, gz = (z - Z0) / 8, n2 = this.nb / 2, a = this.i0 >> 6, b = this.j0 >> 6, t0 = maintenant(), fait = 0, r;
      if (!(gx - gx === 0) || !(gz - gz === 0)) return 0;                     /* position insensée : on ne bouge pas */
      if (!(abs(gx - a - n2) < 0.75)) a = Math.round(gx) - n2;
      if (!(abs(gz - b - n2) < 0.75)) b = Math.round(gz) - n2;
      this.i0 = a * BLOC; this.j0 = b * BLOC;
      garder(a >> 2, b >> 2, (a + this.nb - 1) >> 2, (b + this.nb - 1) >> 2);
      gx += (vx || 0) * 0.0625; gz += (vz || 0) * 0.0625;
      for (;;) {
        if (this.cle < 0 || this.bi < a || this.bj < b || this.bi >= a + this.nb || this.bj >= b + this.nb) { if (!this.choisir(a, b, gx, gz)) break; }
        if (occupe !== this) { this.ligne = 0; occupe = this; }               /* le brouillon est commun à toutes les fenêtres */
        if (this.ligne === 0 && !semer(0, this.bi >> 2, this.bj >> 2, t0, ms)) break;
        for (r = 0; r < 6 && this.ligne < LB; r++) this.rangee();
        if (this.ligne === LB) { this.poserBloc(); fait++; this.reste--; }
        if (maintenant() - t0 >= ms) break;
      }
      this.compter(a, b);
      if (this.prete && (vx || vz)) this.devancer((x - X0) / 8 + vx * 0.19, (z - Z0) / 8 + vz * 0.19, t0, ms);
      return fait;
    };
    /* la fenêtre est pleine et il reste du temps : roches et plantes des carreaux qu'elle touchera dans une seconde et demie */
    Fenetre.prototype.devancer = function (gx, gz, t0, ms) {
      var i, j, m = this.nb / 2;
      for (j = floor(gz - m) >> 2; j <= floor(gz + m) >> 2; j++) for (i = floor(gx - m) >> 2; i <= floor(gx + m) >> 2; i++) if (maintenant() - t0 >= ms || !semer(0, i, j, t0, ms)) return;
    };
    Fenetre.prototype.compter = function (a, b) {
      var i, j, m = this.nb - 1, s, r = 0;
      for (j = b; j <= b + m; j++) for (i = a; i <= a + m; i++) { s = (j & m) * this.nb + (i & m); if (this.qui[s] !== cle(i, j) || this.redo[s]) r++; }
      this.reste = r; this.prete = r === 0;
    };
    Fenetre.prototype.choisir = function (a, b, gx, gz) {
      var i, j, m = this.nb - 1, s, d, md = 1e18, k;
      this.cle = -1;
      for (j = b; j <= b + m; j++) for (i = a; i <= a + m; i++) {
        s = (j & m) * this.nb + (i & m); k = cle(i, j);
        if (this.qui[s] === k && !this.redo[s]) continue;
        d = (i + 0.5 - gx) * (i + 0.5 - gx) + (j + 0.5 - gz) * (j + 0.5 - gz);
        if (d < md) { md = d; this.cle = k; this.bi = i; this.bj = j; }
      }
      this.ligne = 0;
      return this.cle >= 0;
    };
    Fenetre.prototype.rangee = function () {
      var j = this.bj * BLOC + this.ligne - 1, i = this.bi * BLOC - 1, k = this.ligne * LB, f = k + LB;
      for (; k < f; k++, i++) { point(i, j, R); bH[k] = R[0]; bT[k] = R[1]; bO[k] = R[2]; bM[k] = R[3] * 255 + 0.5; }
      this.ligne++;
    };
    /* le brouillon est complet : ornières, ombres de contact, normales, puis copie dans le tore */
    Fenetre.prototype.poserBloc = function () {
      var a = this.bi, b = this.bj, i, j, k, q, m = this.nb - 1, s = (b & m) * this.nb + (a & m), gx, gz, l, H = this.H, NN = this.N, o0, orn = false, c;
      for (j = -1; j <= 1 && !orn; j++) for (i = -1; i <= 1; i++) if (a + i >= 0 && b + j >= 0 && a + i < nBlocs && b + j < nBlocs && oOu[(b + j) * nBlocs + a + i] >= 0) orn = true;
      if (orn) for (j = 0; j < LB; j++) for (i = 0; i < LB; i++) { k = j * LB + i; bH[k] += delta(a * BLOC + i - 1, b * BLOC + j - 1); bC[k] = tassement(a * BLOC + i - 1, b * BLOC + j - 1); }
      ombres(a, b);
      for (j = 0; j < BLOC; j++) {
        k = (j + 1) * LB + 1; q = (((b & m) * BLOC + j) << this.dec) + (a & m) * BLOC;
        for (i = 0; i < BLOC; i++, k++, q++) {
          H[q] = bH[k]; this.T[q] = bT[k]; this.M[q] = bM[k]; c = orn ? bC[k] : 0; this.C[q] = c;
          gx = (bH[k + 1] - bH[k - 1]) * 4; gz = (bH[k + LB] - bH[k - LB]) * 4; l = 127 / sqrt(1 + gx * gx + gz * gz); o0 = q << 2;
          NN[o0] = 128.5 - gx * l; NN[o0 + 1] = 128.5 - gz * l; c *= FRAIS; NN[o0 + 2] = c > bM[k] ? c : bM[k]; NN[o0 + 3] = bO[k] * 255;
        }
      }
      this.qui[s] = this.cle; this.redo[s] = 0; this.cle = -1; this.ligne = 0; this.salit(s);
    };
    /* hauteur d'un point entier, ornières comprises, vue de cette fenêtre */
    Fenetre.prototype.lire = function (i, j) {
      return this.tient(i >> 6, j >> 6) ? this.H[((j & this.masque) << this.dec) | (i & this.masque)] : pH[isole(i, j)] + delta(i, j);
    };
    /* après un coup de roue : hauteurs, puis normales d'un point de plus autour */
    Fenetre.prototype.retoucher = function (i0, i1, j0, j1) {
      var i, j, a, b, q, s, m = this.nb - 1, gx, gz, l, c, touche = false;
      for (b = (j0 - 1) >> 6; b <= (j1 + 1) >> 6; b++) for (a = (i0 - 1) >> 6; a <= (i1 + 1) >> 6; a++) {
        if (!this.tient(a, b)) continue;
        for (j = max(j0 - 1, b * BLOC); j <= min(j1 + 1, b * BLOC + 63); j++) for (i = max(i0 - 1, a * BLOC); i <= min(i1 + 1, a * BLOC + 63); i++) {
          q = ((j & this.masque) << this.dec) | (i & this.masque);
          gx = (this.lire(i + 1, j) - this.lire(i - 1, j)) * 4; gz = (this.lire(i, j + 1) - this.lire(i, j - 1)) * 4; l = 127 / sqrt(1 + gx * gx + gz * gz); s = q << 2;
          this.N[s] = 128.5 - gx * l; this.N[s + 1] = 128.5 - gz * l; c = this.C[q] * FRAIS; this.N[s + 2] = c > this.M[q] ? c : this.M[q];
        }
        this.salit((b & m) * this.nb + (a & m)); touche = true;
      }
      return touche;
    };

    /*
     * creuser : abaisse sous la bande de roulement (fond plat, bords raides), tasse, et pousse un bourrelet autour ; jamais plus bas que la couche molle de
     * chaque point, jamais dans la roche. Mêmes proportions que le sol d'essai. Rend ce qui a vraiment été gagné au centre (m).
     */
    function creuser(x, z, rayon, prof) {
      var gx = (x - X0) / PAS, gz = (z - Z0) / PAS, r = rayon / PAS, p = r * 1.85, i0 = ceil(gx - p), i1 = floor(gx + p), j0 = ceil(gz - p), j1 = floor(gz + p), i, j, k, d, w, f, fond, s, a, b, c, q, avant, neuf, vieux, la = -1, lb = -1, F, bouge = false;
      if (!(prof > 0) || !(r > 0) || i0 < 0 || j0 < 0 || i1 >= nBlocs * 64 || j1 >= nBlocs * 64) return 0;
      avant = deltaEn(gx, gz);
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        d = sqrt((i - gx) * (i - gx) + (j - gz) * (j - gz)) / r;
        if (d > 1.85) continue;
        q = natureDe(i, j); fond = NATURES[q].fond;
        if (fond <= 0) continue;
        if (q === N.boue) fond = vase(i, j);
        a = i >> 6; b = j >> 6;
        if (a !== la || b !== lb) { s = casierOrniere(a, b); la = a; lb = b; }
        k = s * BB + ((j & 63) << 6) + (i & 63); c = oC[k]; vieux = neuf = oD[k];
        if (d < 1.25) {
          w = d < 0.75 ? 1 : (1.25 - d) * 2; neuf = vieux - prof * w; if (neuf < -fond) neuf = vieux < -fond ? vieux : -fond;
          /* le tassement avance par fractions de 1/255 : le reste se tire au sort, toujours pareil */
          q = c + w * prof * 8 * 255; f = floor(q); if (q - f > AL[(k * 31 + c * 257) & 65535]) f++; oC[k] = f > 255 ? 255 : f;
        } else if (c < 13) neuf = min(0.10, vieux + prof * 0.16 * sin((d - 1.25) / 0.6 * Math.PI));
        if (neuf !== vieux || oC[k] !== c) {
          oD[k] = neuf; bouge = true; w = arrondi(neuf) - arrondi(vieux);
          for (f = 0; f < fenetres.length; f++) {
            F = fenetres[f]; if (!F.tient(a, b)) continue;
            q = ((j & F.masque) << F.dec) | (i & F.masque); F.H[q] += w; F.C[q] = oC[k];
          }
        }
      }
      if (bouge) for (f = 0; f < fenetres.length; f++) fenetres[f].retoucher(i0, i1, j0, j1);
      return max(0, avant - deltaEn(gx, gz));
    }
    function deltaBrut(i, j) { var a = i >> 6, b = j >> 6, s; return a < 0 || b < 0 || a >= nBlocs || b >= nBlocs || (s = oOu[b * nBlocs + a]) < 0 ? 0 : oD[s * BB + ((j & 63) << 6) + (i & 63)]; }
    function deltaEn(gx, gz) {
      var i = floor(gx), j = floor(gz); gx -= i; gz -= j;
      return (deltaBrut(i, j) * (1 - gx) + deltaBrut(i + 1, j) * gx) * (1 - gz) + (deltaBrut(i, j + 1) * (1 - gx) + deltaBrut(i + 1, j + 1) * gx) * gz;
    }
    /* la vase finit en mince : toute son épaisseur au large, un gros tiers au bord, comme la terre d’à côté ; d’après ce qu’il y a de vase sur deux ronds de huit points, à cinquante centimètres et à un mètre */
    var AUTOUR = [4, 0, 3, 3, 0, 4, -3, 3, -4, 0, -3, -3, 0, -4, 3, -3, 8, 0, 6, 6, 0, 8, -6, 6, -8, 0, -6, -6, 0, -8, 6, -6];
    function large(i, j) {
      for (var k = 0, n = -7; k < 32; k += 2) if (natureDe(i + AUTOUR[k], j + AUTOUR[k + 1]) === N.boue) n++;
      return 0.25 + 0.75 * max(0, n) / 9;
    }
    /* l'épaisseur de la vase en ce point : celle de sa mare (fond), sinon celle de la nature */
    var MARES = (o.bourbiers || []).map(function (t) { var c = (t.cap || 0) * RAD; return { x: (t.x - X0) * 8, z: (t.z - Z0) * 8, c: cos(c), s: sin(c), r: (t.r + 1) * 8, L: (max(t.L || 0, 2 * t.r) / 2 + 1) * 8, fond: t.fond || NATURES[N.boue].fond }; });
    function vase(i, j) {
      for (var k = 0, t, x, z, f = NATURES[N.boue].fond; k < MARES.length; k++) { t = MARES[k]; x = i - t.x; z = j - t.z; if (abs(x * t.c + z * t.s) < t.r && abs(z * t.c - x * t.s) < t.L) { f = t.fond; break; } }
      return f * large(i, j);
    }
    function natureDe(i, j) {
      for (var f = 0, F; f < fenetres.length; f++) { F = fenetres[f]; if (F.tient(i >> 6, j >> 6)) return F.T[((j & F.masque) << F.dec) | (i & F.masque)]; }
      return pT[isole(i, j)];
    }

    /* ------------------------------------------------------------------ ce qui gêne : pistes, murs, départs, zones dégagées */
    /* distance au bord de la piste la plus proche (m, négative dessus), ou 9 si elle est à plus de INFLUENCE ; x, z comptés depuis le coin. route : de même, goudron seul */
    var route = 9;
    function horsPiste(x, z) {
      var a = floor(x / 8), b = floor(z / 8), c = b * P.nc + a, q, k, d = 9, dx, dz, ux, uz, t;
      route = 9;
      if (a < 0 || b < 0 || a >= P.nc || b >= P.nc) return 9;
      for (q = P.tete[c]; q < P.tete[c + 1]; q++) {
        k = P.corps[q]; ux = P.x[k + 1] - P.x[k]; uz = P.z[k + 1] - P.z[k]; dx = x - P.x[k]; dz = z - P.z[k];
        t = (dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; dx -= t * ux; dz -= t * uz;
        t = sqrt(dx * dx + dz * dz) - (P.w[k] + (P.w[k + 1] - P.w[k]) * t); if (t < d) d = t; if (t < route && P.liste[P.q[k]].nature === N.goudron) route = t;
      }
      return d;
    }
    var PONTS = (carte.meta.ponts || []).map(batirPont), MURS = PONTS.reduce(function (l, p) { return l.concat(p.murs); }, carte.lesMurs), nM = COTE / 16, mTete = new Int32Array(nM * nM + 1), mCorps, mVu = new Int32Array(MURS.length), mTour = 0;
    (function () {
      var t, k, m, r, a, b, d = new Int32Array(nM * nM);
      for (t = 0; t < 2; t++) {
        for (k = 0; k < MURS.length; k++) {
          m = MURS[k]; r = sqrt(m.l * m.l + m.L * m.L) / 2; m._s = sin(m.cap * RAD); m._c = cos(m.cap * RAD); m._r = r;
          for (b = max(0, floor((m.z - Z0 - r) / 16)); b <= min(nM - 1, floor((m.z - Z0 + r) / 16)); b++)
            for (a = max(0, floor((m.x - X0 - r) / 16)); a <= min(nM - 1, floor((m.x - X0 + r) / 16)); a++) { if (t) mCorps[mTete[b * nM + a] + d[b * nM + a]++] = k; else mTete[b * nM + a + 1]++; }
        }
        if (!t) { for (k = 0; k < nM * nM; k++) mTete[k + 1] += mTete[k]; mCorps = new Int32Array(mTete[nM * nM]); }
      }
    })();
    /* distance d'un point du monde à une boîte orientée (0 dedans) : L le long du cap, l en travers */
    function versMur(m, x, z) {
      var dx = x - m.x, dz = z - m.z, u = abs(dx * m._c + dz * m._s) - m.l / 2, v = abs(dx * m._s - dz * m._c) - m.L / 2;
      u = u > 0 ? u : 0; v = v > 0 ? v : 0;
      return sqrt(u * u + v * v);
    }
    function lesMurs(x, z, r, liste) {
      var a, b, a1 = min(nM - 1, floor((x - X0 + r) / 16)), b1 = min(nM - 1, floor((z - Z0 + r) / 16)), k, q, n = 0, m, d;
      if (!MURS.length) return 0;
      mTour++;
      for (b = max(0, floor((z - Z0 - r) / 16)); b <= b1; b++) for (a = max(0, floor((x - X0 - r) / 16)); a <= a1; a++) {
        k = b * nM + a;
        for (q = mTete[k]; q < mTete[k + 1]; q++) {
          if (mVu[mCorps[q]] === mTour) continue;
          mVu[mCorps[q]] = mTour; m = MURS[mCorps[q]]; d = r + m._r;
          if ((m.x - x) * (m.x - x) + (m.z - z) * (m.z - z) < d * d) { if (liste) liste[n] = m; n++; }
        }
      }
      return n;
    }
    var voisins = [];
    function presMur(x, z, r) { var n = lesMurs(x + X0, z + Z0, r, voisins), k; for (k = 0; k < n; k++) if (!voisins[k].air && versMur(voisins[k], x + X0, z + Z0) < r) return true; return false; }
    var DEPARTS = carte.meta.departs || [], DEGAGE = (o.degage || []).concat((o.bourbiers || []).map(function (t) { return { x: t.x, z: t.z, r: max(t.r, (t.L || 0) / 2) + 0.5 }; }));
    function degage(x, z, r, roche) {      /* un rond marqué « roches » ne chasse qu’elles : les pins et les buissons y restent */
      var k, dx, dz, q;
      for (k = 0; k < DEPARTS.length; k++) { dx = DEPARTS[k].x - X0 - x; dz = DEPARTS[k].z - Z0 - z; q = 8 + r; if (dx * dx + dz * dz < q * q) return true; }
      for (k = 0; k < DEGAGE.length; k++) { if (DEGAGE[k].roches && !roche) continue; dx = DEGAGE[k].x - X0 - x; dz = DEGAGE[k].z - Z0 - z; q = DEGAGE[k].r + r; if (dx * dx + dz * dz < q * q) return true; }
      return false;
    }

    /* ------------------------------------------------------------------ eau */
    var n4 = COTE / 4 + 1, EAU = carte.eau, SEC = -32768;
    /* altitude de l'eau : moyenne pondérée des nœuds mouillés parmi les quatre voisins ; x, z depuis le coin */
    function eau(x, z) {
      var i = floor(x / 4), j = floor(z / 4), u, v, k, p = 0, s = 0, w;
      i = i < 0 ? 0 : i > n4 - 2 ? n4 - 2 : i; j = j < 0 ? 0 : j > n4 - 2 ? n4 - 2 : j; k = j * n4 + i;
      if (EAU[k] === SEC && EAU[k + 1] === SEC && EAU[k + n4] === SEC && EAU[k + n4 + 1] === SEC) return -1e9;
      u = borne(x / 4 - i, 0, 1); v = borne(z / 4 - j, 0, 1);
      if (EAU[k] !== SEC) { w = (1 - u) * (1 - v); p += w; s += w * EAU[k]; } if (EAU[k + 1] !== SEC) { w = u * (1 - v); p += w; s += w * EAU[k + 1]; }
      if (EAU[k + n4] !== SEC) { w = (1 - u) * v; p += w; s += w * EAU[k + n4]; } if (EAU[k + n4 + 1] !== SEC) { w = u * v; p += w; s += w * EAU[k + n4 + 1]; }
      return p > 1e-4 ? s / p * 0.05 : -1e9;
    }

    /* ------------------------------------------------------------------ arbres : un candidat par case de 4 m ; de deux trop proches, le plus fort reste */
    /* rayon de la couronne, en part de la hauteur */
    var COURONNE = [0, 0.20, 0.19, 0.26, 0.28, 0.38, 0.09, 0.16, 0.42, 0.62, 0.50, 0.44, 0.75, 0.24];
    var aCle = new Int32Array(4096).fill(-1), aD = new Float64Array(4096 * 6), aE = new Uint8Array(4096), aV = new Uint8Array(4096), FAM = carte.famille, HAUT = carte.arbres;
    function candidat(gi, gj) {
      var k = ((gj & 63) << 6) | (gi & 63), c = (gj + 8) * 1024 + gi + 8, r, x, z, l, e, h, q = k * 6;
      if (aCle[k] === c) return k;
      aCle[k] = c; aV[k] = 0; aE[k] = 0;
      if (gi < 0 || gj < 0 || gi >= n4 - 1 || gj >= n4 - 1) return k;
      r = rang(gi, gj, 501); x = (gi + 0.05 + 0.90 * AL[r]) * 4; z = (gj + 0.05 + 0.90 * AL[r + 1]) * 4;
      l = Math.round(z / 4) * n4 + Math.round(x / 4); e = FAM[l]; h = HAUT[l] * 0.125 * (0.78 + 0.32 * AL[r + 2]);
      if (e < 1 || e > 7 || h < 2.2) return k;
      if (horsPiste(x, z) < 0.95 || route < 1.6 || degage(x, z, 2) || natureDure(x, z, 1.6) || presMur(x, z, 1.5) || eau(x, z) > DET.base(x, z) - 0.15 || presPont(PONTS, x + X0, z + Z0, 2.5)) return k;
      aD[q] = x; aD[q + 1] = z; aD[q + 2] = h; l = massif(x, z); aD[q + 3] = min(4.6 + 1.2 * l, (COURONNE[e] * h + 0.35) * (1 + 0.28 * l)); aD[q + 4] = h * (0.6 + 0.8 * AL[r + 3]) + 1e-4 * AL[r + 4]; aD[q + 5] = max(0.06, ESSENCES[e].tronc * h, e === 3 || e === 4 ? 0.045 * h * (1 - lisse(4.6, 6.2, h)) : 0); aE[k] = e;      /* un jeune chêne a deux à quatre tiges : on heurte la touffe */
      return k;
    }
    /* goudron, dallage, plancher à moins de r mètres : rien n'y pousse, et leur bord divague de plus d'un mètre */
    function natureDure(x, z, r) { return dur(x, z) || r > 0 && (dur(x - r, z - r) || dur(x + r, z - r) || dur(x - r, z + r) || dur(x + r, z + r) || dur(x - 1.2 * r, z) || dur(x + 1.2 * r, z) || dur(x, z - 1.2 * r) || dur(x, z + 1.2 * r)); }
    function dur(x, z) { var n = DET.natureBrute(floor(x * 8), floor(z * 8)); return n === N.goudron || n === N.pierre || n === N.bois; }
    /* 1 au cœur d'un bois fermé, 0 pour un arbre isolé, d'après la hauteur mesurée au laser tout autour : les couronnes y sont plus larges et se touchent */
    function massif(x, z) {
      var i, j, a = Math.round(x / 4), b = Math.round(z / 4), n = 0;
      for (j = max(0, b - 1); j <= min(n4 - 1, b + 1); j++) for (i = max(0, a - 1); i <= min(n4 - 1, a + 1); i++) if (HAUT[j * n4 + i] > 16) n++;
      return n < 6 ? 0 : n > 7 ? 1 : (n - 5) / 3;
    }
    /* sous une couronne ? (r : part du rayon) ; x, z depuis le coin */
    function couvert(x, z, r) {
      var i, j, k, a = floor(x / 4), b = floor(z / 4), dx, dz, d;
      for (j = b - 1; j <= b + 1; j++) for (i = a - 1; i <= a + 1; i++) { k = arbre(i, j); if (k < 0) continue; dx = aD[k * 6] - x; dz = aD[k * 6 + 1] - z; d = r * aD[k * 6 + 3]; if (dx * dx + dz * dz < d * d) return true; }
      return false;
    }
    /* rang dans la table si un arbre pousse vraiment dans cette case, sinon −1 */
    function arbre(gi, gj) {
      var k = candidat(gi, gj), a, b, q, dx, dz, d, m;
      if (aV[k]) return aV[k] === 1 ? k : -1;
      aV[k] = 2;
      if (!aE[k]) return -1;
      m = 0.64 - 0.14 * massif(aD[k * 6], aD[k * 6 + 1]);
      for (b = -2; b <= 2; b++) for (a = -2; a <= 2; a++) {
        q = candidat(gi + a, gj + b);
        if (!aE[q] || aD[q * 6 + 4] <= aD[k * 6 + 4]) continue;
        dx = aD[q * 6] - aD[k * 6]; dz = aD[q * 6 + 1] - aD[k * 6 + 1]; d = m * (aD[k * 6 + 3] + aD[q * 6 + 3]);
        if (dx * dx + dz * dz < d * d) return -1;
      }
      aV[k] = 1;
      return k;
    }
    /* pour le détail du sol : les troncs dont la butte touche la maille (ci, cj) → nombre, au plus trois {x, z, rayon, phase} */
    arbresEn = function (ci, cj, A, a) {
      var i, j, k, n = 0, x, z;
      for (j = (cj - 2) >> 2; j <= (cj + 3) >> 2; j++) for (i = (ci - 2) >> 2; i <= (ci + 3) >> 2; i++) {
        k = arbre(i, j); if (k < 0) continue;
        x = aD[k * 6]; z = aD[k * 6 + 1];
        if (x < ci - 1.7 || x > ci + 2.7 || z < cj - 1.7 || z > cj + 2.7 || n > 2) continue;
        A[a++] = x; A[a++] = z; A[a++] = aD[k * 6 + 5]; A[a++] = aD[k * 6 + 4] * 7; n++;
      }
      return n;
    };

    /* ------------------------------------------------------------------ carreaux de 32 m : roches et plantes, gardés en réserve */
    var MR = 160, MP = 320, MC2 = 1024, kOu = new Int16Array(nCar * nCar).fill(-1), kCle = new Int32Array(RESERVE).fill(-1), kQuand = new Float64Array(RESERVE), kN = 0, kTout = [], kListe = [], kPlantes = [],
      kTete = new Uint16Array(RESERVE * 257), kCorps = new Uint8Array(RESERVE * MC2), W = new Float64Array(NG), poses = {}, nPoses = new Uint16Array(nCar * nCar), VIDE = [];
    /*
     * Un carreau se sème par étapes d'un quart de milliseconde au plus : arbres, densités, roches, index, buissons. Trois semoirs : un pour la fenêtre fine et un pour qui
     * demande d'avance (S.preparer), qui s'arrêtent quand leur temps est écoulé ; un pour qui ne peut pas attendre. Le résultat ne dépend pas du découpage.
     */
    var ETAPES = 8 + 1 + 32 + 1 + 32, SEMOIRS = [0, 1, 2].map(function () { return { c: -1, s: 0, e: 0, f: new Float64Array(64), u: new Float64Array(64), n: 0 }; });
    function carreauPret(ci, cj) { return ci < 0 || cj < 0 || ci >= nCar || cj >= nCar || kOu[cj * nCar + ci] >= 0; }
    function carreau(ci, cj) {
      var c = cj * nCar + ci, s = kOu[c];
      if (s >= 0) { kQuand[s] = tour++; return s; }
      semer(2, ci, cj, 0, Infinity);
      return kOu[c];
    }
    /* sème le carreau (ci, cj) jusqu'à l'heure t0 + ms → vrai s'il est prêt */
    function semer(qui, ci, cj, t0, ms) {
      var c = cj * nCar + ci, t = SEMOIRS[qui], k, m = 1e300, s = 0;
      if (carreauPret(ci, cj)) return true;
      for (k = 0; k < 3; k++) if (SEMOIRS[k].c === c) t = SEMOIRS[k];          /* un autre l'a commencé : on le finit */
      if (t.c !== c) {
        if (t.c >= 0) s = t.s;                                                /* celui qui traînait est abandonné, on reprend sa place */
        else if (kN < RESERVE) {
          s = kN++; kTout.push([]); kListe.push([]);
          kPlantes.push({ n: 0, x: new Float32Array(MP), y: new Float32Array(MP), z: new Float32Array(MP), h: new Float32Array(MP), r: new Float32Array(MP), cap: new Float32Array(MP), teinte: new Float32Array(MP), essence: new Uint8Array(MP) });
        } else {
          for (k = 0; k < RESERVE; k++) if (kQuand[k] < m) { m = kQuand[k]; s = k; }
          kOu[kCle[s]] = -1; for (k = 0; k < 3; k++) if (SEMOIRS[k].c >= 0 && SEMOIRS[k].s === s) SEMOIRS[k].c = -1;
        }
        t.c = c; t.s = s; t.e = 0; t.n = 0; kCle[s] = c;
      }
      kQuand[t.s] = tour++;
      while (t.e < ETAPES) {
        k = t.e++;
        if (k < 8) semerArbres(t, ci, cj, k); else if (k === 8) densites(t, ci, cj); else if (k < 41) semerRoches(t, ci, cj, k - 9); else if (k === 41) ranger(t.s, ci, cj, t.n); else semerBuissons(t.s, ci, cj, k - 42);
        if (t.e < ETAPES && maintenant() - t0 >= ms) return false;
      }
      kOu[c] = t.s; t.c = -1;
      return true;
    }
    /* les carreaux sous une fenêtre ne s'en vont pas de la réserve */
    function garder(a, b, c, d) { var i, j; for (j = max(0, b); j <= min(nCar - 1, d); j++) for (i = max(0, a); i <= min(nCar - 1, c); i++) if (kOu[j * nCar + i] >= 0) kQuand[kOu[j * nCar + i]] = tour++; }
    /* les grandes variations en un point (mètres depuis le coin) → W */
    function grand(x, z) {
      var G = GRAND, n = nGrand, i = floor(x / 8), j = floor(z / 8), k, q, u, v;
      i = i < 0 ? 0 : i > n - 2 ? n - 2 : i; j = j < 0 ? 0 : j > n - 2 ? n - 2 : j; u = borne(x / 8 - i, 0, 1); v = borne(z / 8 - j, 0, 1); k = (j * n + i) * NG;
      for (q = 0; q < NG; q++) W[q] = (G[k + q] * (1 - u) + G[k + NG + q] * u) * (1 - v) + (G[k + n * NG + q] * (1 - u) + G[k + n * NG + NG + q] * u) * v;
      return W;
    }
    /* hauteur du sol nu, au point entier le plus proche */
    function solNu(x, z) { return pH[isole(Math.round(x * 8), Math.round(z * 8))]; }

    /*
     * Roches : au plus quatre par case de 4 m. Leur nombre suit la nature, se resserre en traînées dans la pente (on regarde ce qu'il y a plus haut) et au
     * pied des ressauts ; leur taille suit une loi de puissance : beaucoup de petites, peu de grosses.
     *   par nature : nombre moyen par case, exposant de la loi, plus grande (m)
     * Avec le laser à 50 cm, les vraies grosses pierres sont déjà dans le relief : les plus grandes semées sont moins grosses, et aucune ne se pose en travers d'une dalle. Sur les
     * galets, leur nombre suit la rugosité du laser, comme sur la photo à 20 cm : de 3 à 15 pierres de plus de 35 cm pour 100 m².
     */
    var fine = !!carte.relief.fin, SEMIS = fine ? [[1.30, 1.7, 2.8], [0.36, 1.9, 2.8], [1.60, 2.1, 2.2], [0.02, 3.0, 0.5], [0.55, 1.9, 1.6], [0.07, 2.0, 1.4], [0.11, 2.2, 1.6], [0.12, 2.1, 2.4], [0.14, 2.2, 2.6], [0.05, 2.4, 1.0], [0, 2, 1], [0, 2, 1], [0, 2, 1], [0.012, 2.6, 0.6]] : [[1.60, 1.7, 3.2], [0.42, 1.8, 4.0], [1.70, 2.1, 2.6], [0.02, 3.0, 0.5], [0.55, 1.75, 3.0], [0.07, 2.0, 1.6], [0.13, 2.4, 1.4], [0.13, 2.3, 2.6], [0.14, 2.2, 3.0], [0.05, 2.4, 1.0], [0, 2, 1], [0, 2, 1], [0, 2, 1], [0.012, 2.6, 0.6]];
    /* combien par case de 4 m → t.f ; t.u : tout près du pied d'une barre, 0..1 */
    function densites(t, ci, cj) {
      var gi, gj, x, z, nat, f, u, p, pente, haut, e, m, k, a, b, c = 0;
      kListe[t.s].length = 0;
      for (gj = 0; gj < 8; gj++) for (gi = 0; gi < 8; gi++, c++) {
        x = ci * CARREAU + gi * 4 + 2; z = cj * CARREAU + gj * 4 + 2; nat = DET.natureBrute(x * 8, z * 8); f = SEMIS[nat][0]; t.f[c] = t.u[c] = 0;
        if (f <= 0) continue;
        grand(x, z); pente = sqrt(W[5] * W[5] + W[6] * W[6]); u = W[5] / (pente + 1e-6); p = W[6] / (pente + 1e-6); b = W[3]; e = W[7]; m = W[4]; haut = pente; k = min(1, pente * 4);
        grand(x + u * 9 * k, z + p * 9 * k); b = max(b, 0.94 * W[3]); haut = max(haut, sqrt(W[5] * W[5] + W[6] * W[6])); a = W[4]; e = max(e, W[7]);
        grand(x + u * 18 * k, z + p * 18 * k); b = max(b, 0.86 * W[3]); a = max(a, W[4]);
        if (nat > 5 && nat !== 9) f += 0.55 * e * e;                         /* la roche est tout près : elle perce ou elle a roulé */
        f *= 0.10 + 2.7 * lisse(0.46, 0.86, b); if (fine && nat === N.galets) { grand(x, z); f = 0.29 + 20 * min(W[12], 0.115); }
        t.u[c] = u = lisse(0.45, 1.1, haut) * lisse(0.10, 0.7, haut - pente + 0.25) * lisse(0.25, 0.8, max(a, m)); f += 1.5 * u;      /* pied d'une barre */
        /* le plus serré des pierriers se tasse à deux roches par case : un carreau entier n'atteint jamais le plafond, donc aucun n'est coupé en route */
        f = min(f, 3.6); t.f[c] = 1.12 * f / (1 + f / 4);
      }
    }
    /* la moitié d'une rangée de cases */
    function semerRoches(t, ci, cj, part) {
      var tout = kTout[t.s], n = t.n, gj = part >> 2, gi, q, r, x, z, x0 = ci * CARREAU, z0 = cj * CARREAU, l, nat, u, p, e, d, m, k, a, b, dep, o;
      for (gi = (part & 3) * 2; gi < (part & 3) * 2 + 2; gi++) {
        if (t.f[gj * 8 + gi] <= 0) continue;
        nat = DET.natureBrute((x0 + gi * 4 + 2) * 8, (z0 + gj * 4 + 2) * 8); l = SEMIS[nat]; dep = t.u[gj * 8 + gi];
        for (q = 0; q < 4 && n < MR; q++) {
          r = rang(ci * 8 + gi, cj * 8 + gj, 520 + q);
          if (AL[r] * 4 >= t.f[gj * 8 + gi]) continue;
          a = l[1] - 0.25 * dep; b = l[2] * (1 + 0.3 * dep); o = Math.pow(0.30 / b, a); d = 0.30 / Math.pow(1 - AL[r + 1] * (1 - o), 1 / a);
          m = d * 0.70 + 0.12; e = (CARREAU - 2 * m) / CARREAU; x = x0 + m + (gi + AL[r + 2]) * 4 * e; z = z0 + m + (gj + AL[r + 3]) * 4 * e;      /* jamais à cheval sur deux carreaux */
          e = horsPiste(x, z); if (route < 0.3 + d * 0.5) continue;          /* une route est balayée */
          if (e < 0.40 + d * 0.55) {                                         /* sur la piste ou à son ras : rarement, et petite */
            if (AL[r + 4] > 0.30) continue;
            d = 0.17 + 0.11 * AL[r + 5];
          }
          if (natureDure(x, z, 0.5) || degage(x, z, d, true) || presMur(x, z, 0.4 + d * 0.6) || presTronc(x, z, d * 0.55 + 0.1)) continue;
          if (fine && d > 0.45 && enTravers(x, z, d * 0.5 + 0.25) > 0.04 + 0.06 * d) continue;      /* une vraie dalle, ou un vrai bloc, est déjà là */
          for (k = 0; k < n; k++) { o = tout[k]; u = o.x - X0 - x; p = o.z - Z0 - z; a = 0.42 * (d + max(o.a, o.c)); if (d > 0.45 && u * u + p * p < a * a) break; }
          if (k < n) continue;
          tout[n] = tout[n] || { id: 0, genre: 'dome', x: 0, y: 0, z: 0, cap: 0, a: 1, b: 1, c: 1, forme: -1, nature: 0, fixe: true, _s: 0, _c: 1, _r: 1, _haut: 0 };
          if (poserRoche(tout[n], x, z, d, r, nat, e < 0.40 + d * 0.55 ? 0.13 : 9)) { tout[n].id = 1000000 + (cj * nCar + ci) * 256 + n; n++; }
        }
      }
      t.n = n;
    }
    /* recherche : cases de 2 m ; après la seconde passe, la case c commence en kTete[c + 1] : on décale */
    function ranger(s, ci, cj, n) {
      var tout = kTout[s], liste = kListe[s], x0 = X0 + ci * CARREAU, z0 = Z0 + cj * CARREAU, B = s * 257, total = 0, k, q, t, i, j, i0, i1, j0, j1;
      for (k = 0; k < n; k++) liste.push(tout[k]);
      for (k = 0; k <= 256; k++) kTete[B + k] = 0;
      for (q = 0; q < 2; q++) {
        for (k = 0; k < liste.length; k++) {
          t = tout[k]; i0 = max(0, floor((t.x - x0 - t._r) / 2)); i1 = min(15, floor((t.x - x0 + t._r) / 2)); j0 = max(0, floor((t.z - z0 - t._r) / 2)); j1 = min(15, floor((t.z - z0 + t._r) / 2));
          if (!q) { if (total + (i1 - i0 + 1) * (j1 - j0 + 1) > MC2) { liste.length = k; break; } total += (i1 - i0 + 1) * (j1 - j0 + 1); }
          for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) { if (q) kCorps[s * MC2 + --kTete[B + j * 16 + i + 1]] = k; else kTete[B + j * 16 + i + 1]++; }
        }
        if (!q) for (k = 0; k < 256; k++) kTete[B + k + 1] += kTete[B + k];
      }
      for (k = 0; k < 256; k++) kTete[B + k] = kTete[B + k + 1];
      kTete[B + 256] = total;
    }
    function presTronc(x, z, r) {
      var i, j, k, dx, dz, d;
      for (j = floor((z - r - 0.5) / 4); j <= floor((z + r + 0.5) / 4); j++) for (i = floor((x - r - 0.5) / 4); i <= floor((x + r + 0.5) / 4); i++) {
        k = arbre(i, j); if (k < 0) continue;
        dx = aD[k * 6] - x; dz = aD[k * 6 + 1] - z; d = r + aD[k * 6 + 5]; if (dx * dx + dz * dz < d * d) return true;
      }
      return false;
    }
    /* le relief du laser, sans détail, fait-il une marche ou une dalle sous un disque de rayon r ? L'écart au plan moyen de neuf points le dit */
    function enTravers(x, z, r) {
      var c = DET.base(x, z), a = DET.base(x - r, z), b = DET.base(x + r, z), d = DET.base(x, z - r), e = DET.base(x, z + r), q = r * 0.7071, f = DET.base(x - q, z - q), g = DET.base(x + q, z + q), h = DET.base(x + q, z - q), i = DET.base(x - q, z + q),
        m = (a + b + d + e + f + g + h + i + c) / 9, u = ((b - a) + 0.7071 * (g + h - f - i)) / 4, v = ((e - d) + 0.7071 * (g + i - f - h)) / 4, w = 0.7071;
      return max(abs(c - m), max(max(max(abs(a - m + u), abs(b - m - u)), max(abs(d - m + v), abs(e - m - v))), max(max(abs(f - m + w * (u + v)), abs(g - m - w * (u + v))), max(abs(h - m - w * (u - v)), abs(i - m + w * (u - v))))));
    }
    /* une roche de taille d : forme réelle s'il y en a une pour ce sol, sinon un dôme ; enfoncée d'un quart, davantage dans la pente. Rend faux, et ne pose rien, là où le sol
     * se dérobe sous elle de presque toute sa hauteur : au bord d'un à-pic, elle pendrait dans le vide */
    function poserRoche(t, x, z, d, r, nat, plafond) {
      var q, k, f = null, h, bas, e, but = nat === N.galets || nat === N.sable ? N.galets : carte.roche;
      t.x = x + X0; t.z = z + Z0; t.cap = 360 * AL[r + 6]; t.nature = carte.roche; t.forme = -1; t.genre = 'dome';
      t.a = d; t.c = d * (0.62 + 0.33 * AL[r + 7]); t.b = d * (0.42 + 0.30 * AL[r + 8]);
      if (formes) {
        k = floor(AL[r + 9] * formes.length);
        for (q = 0; q < formes.length; q++) { f = formes[(k + q) % formes.length]; if (f.nature === but) break; }
        if (q === formes.length) { f = formes[k]; for (q = 0; q < formes.length; q++) if (formes[(k + q) % formes.length].nature === carte.roche) { f = formes[(k + q) % formes.length]; break; } }
        t.genre = 'forme'; t.forme = formes.indexOf(f); e = d / max(f.a, f.c);
        t.a = f.a * e * (0.88 + 0.24 * AL[r + 7]); t.c = f.c * e * (0.88 + 0.24 * AL[r + 10]); t.b = f.b * e * (0.85 + 0.30 * AL[r + 8]);
        if (f.nature === N.calcaire) t.cap = (301 + (AL[r + 6] < 0.5 ? 180 : 0) + 28 * (AL[r + 11] - 0.5)) % 360;      /* les lames du lapiaz suivent les diaclases (31°), comme les dalles */
      }
      if (t.b > plafond) t.b = plafond;                                       /* sous les roues d'une piste : dix centimètres dehors, pas plus */
      h = solNu(x, z); q = d * 0.38; bas = min(min(solNu(x - q, z), solNu(x + q, z)), min(solNu(x, z - q), solNu(x, z + q))); q *= 0.7071;
      bas = h - min(bas, min(min(solNu(x - q, z - q), solNu(x + q, z - q)), min(solNu(x - q, z + q), solNu(x + q, z + q))));
      e = 0.25 * t.b; bas *= 1.05; if (bas > t.b * 0.9 + 0.03) return false;
      if (bas > e) { t.b += (bas - e) * 0.75; e = bas; }
      t.y = h - e; prepareObjet(t); return true;
    }

    /*
     * Plantes : les arbres d'abord, puis un buisson au plus par case de 2 m, plus serrés en lisière et dans les landes, plus rares sous les arbres. Dans un bois fermé, un
     * sous-étage de deux à quatre mètres remplit les trous entre les couronnes : que des buissons, sans tronc qui arrête. Le long d'une piste, là où le laser voit de la
     * végétation, une lisière basse : jusqu'à quatre buissons par case. Densités réglées sur la part du sol que le laser trouve couverte, nature par nature.
     *   cortège de chaque pays (essences, tirées au sort) : sous le couvert, puis à découvert, puis dans les trous d'un bois ; RIVE : au bord des rivières
     *     Estérel : bruyère, arbousier, lentisque, ciste. Barnabé : buis, genévrier, aubépine (un rejet de chêne blanc en a le port). Estéron : buis et genévrier, quelques arbousiers ;
     *     sur ses galets, jeunes peupliers, saules bas (le buis en a le gris-vert), roseaux les pieds au frais
     *   une essence à tronc de moins de 2,2 m est un rejet : il plie comme un buisson, et S.troncs l'ignore
     */
    var CORTEGE = carte.roche === N.rhyolite ? [[8, 8, 9, 8, 9], [9, 9, 8, 9, 12, 8], [8]] : carte.id === 'esteron' ? [[11, 8, 11, 12, 11], [11, 11, 9, 12, 9], [11, 8, 11, 11]] : [[11, 11, 12, 11, 4], [11, 11, 9, 12, 11, 9], [11, 11, 8, 11]], RIVE = [7, 12, 7, 7, 13, 7, 12, 7, 7, 11, 7, 12, 7, 7, 12, 13, 7, 7, 12, 11];
    var TAILLE = [0, 1.5, 1.5, 1.4, 1.75, 1.5, 1.5, 1.7, 2.3, 0.75, 1.15, 1.25, 0.55, 3.5], REJET = 2.1;
    /* là où la carte ne donne pas de famille : part des cases plantées, selon la nature */
    var LIBRE = [0.015, 0.03, 0.03, 0.05, 0.015, 0.012, 0.06, 0.012, 0.22, 0, 0, 0, 0, 0];
    /* le plateau de Saint-Barnabé : une lande à buis, genévriers et cistes, là où la carte n’a vu qu’une pelouse (un quart du sol couvert, contre la moitié sur la photo) */
    if (carte.id === 'barnabe') { LIBRE[0] = 0.04; LIBRE[2] = 0.05; LIBRE[6] = 0.10; LIBRE[7] = 0.15; }
    /* une plante ne pousse pas au hasard : des taches de quatre à dix mètres, serrées, et presque rien entre elles */
    var PIED = [12, 12, 9, 12, 11];                                            /* au pied d’un mur : des herbes hautes, un ciste, un buis */
    function tache(x, z) { return 0.15 + 1.65 * lisse(-0.10, 0.34, bruitLibre(T, x / 9, z / 9, 611) + 0.5 * bruitLibre(T, x / 4, z / 4, 612)); }
    function semerArbres(t, ci, cj, rangee) {
      var Q = kPlantes[t.s], gi, gj = cj * 8 + rangee, k;
      if (!rangee) Q.n = 0;
      for (gi = ci * 8; gi < ci * 8 + 8; gi++) { k = arbre(gi, gj); if (k >= 0 && Q.n < MP) ajouter(Q, Q.n++, aD[k * 6], aD[k * 6 + 1], aD[k * 6 + 2], aD[k * 6 + 3], rang(gi, gj, 502), aE[k]); }
    }
    function semerBuissons(s, ci, cj, part) {
      var Q = kPlantes[s], gi, gj = part >> 1, k, q, r, x, z, x0 = ci * CARREAU, z0 = cj * CARREAU, l, e, h, p, f, i, j, plein, vert, nat, t, d, L = kListe[s], trou, haie, u, w, nu;
      for (gi = (part & 1) * 8; gi < (part & 1) * 8 + 8; gi++) {
        i = (ci * 16 + gi) >> 1; j = (cj * 16 + gj) >> 1; l = j * n4 + i;
        plein = (HAUT[l] > 16 ? 1 : 0) + (HAUT[l + 1] > 16 ? 1 : 0) + (HAUT[l + n4] > 16 ? 1 : 0) + (HAUT[l + n4 + 1] > 16 ? 1 : 0);
        vert = (HAUT[l] > 2 ? 1 : 0) + (HAUT[l + 1] > 2 ? 1 : 0) + (HAUT[l + n4] > 2 ? 1 : 0) + (HAUT[l + n4 + 1] > 2 ? 1 : 0);
        d = vert ? horsPiste(x0 + gi * 2 + 1, z0 + gj * 2 + 1) : 9; haie = d > -1.3 && d < 3;
        for (q = 0; q < (haie ? 4 : 1); q++) {
          r = rang(ci * 16 + gi, cj * 16 + gj, 540 + q); x = x0 + (gi + AL[r]) * 2; z = z0 + (gj + AL[r + 1]) * 2; d = horsPiste(x, z);
          if (q && !(d > 0.3 && d < 2.1)) continue;
          l = min(n4 - 1, Math.round(z / 4)) * n4 + min(n4 - 1, Math.round(x / 4)); e = FAM[l]; h = HAUT[l] * 0.125; nat = DET.natureBrute(floor(x * 8), floor(z * 8)); trou = false;
          t = grand(x, z)[3];
          nu = !e && nat !== N.galets && nat !== N.sable;
          if (e > 7) { p = e === 12 ? 0.55 : 0.58 + 0.22 * lisse(0.5, 1.6, h); }      /* lande, herbes hautes, roseaux : la carte le dit */
          else if (e) {
            trou = plein === 4 && !couvert(x, z, 0.90); p = trou ? 0.50 : plein === 4 ? 0.12 + 0.15 * t : e === 2 ? 0.55 : 0.42;
            f = CORTEGE[trou ? 2 : 0]; if (e === 7) f = RIVE; e = f[floor(AL[r + 2] * f.length)]; h = trou && e > 7 ? min(h * 0.6, (e === 8 ? 3.6 : e === 11 ? 2.8 : 2.2) * (0.7 + 0.3 * AL[r + 4])) : 0;
          } else { p = LIBRE[nat]; if (p > 0 && nat !== N.galets && nat !== N.sable) p = (p + 0.10 * t * t * t) * tache(x, z) * (d > 0.5 && d < 1.5 ? 2 : 1) + (plein ? 0.20 : 0); else p *= tache(x, z); f = CORTEGE[1]; if (p > 0 && AL[r + 10] < 0.45 && presMur(x, z, 1.1)) { p = 1; f = PIED; } e = f[floor(AL[r + 2] * f.length)]; h = 0; }
          if (nat === N.galets || nat === N.sable) { e = RIVE[floor(AL[r + 2] * RIVE.length)]; h = 0; trou = false; }
          if (e === 10 ? AL[r + 7] > 0.12 : false) { f = CORTEGE[1]; e = f[floor(AL[r + 2] * f.length)]; } else if (e > 8 && e < 12 && AL[r + 7] > 0.975) e = 10;      /* de rares genêts */
          if (d > 0.3 && d < 2.1 && vert) { p = max(p, 0.22 * vert * (1 - lisse(1.5, 2.1, d))); if (q) p *= 0.75; } else if (q) continue;
          if (AL[r + 3] >= p || Q.n >= MP) continue;
          if (e === 13 && eau(x, z) < DET.base(x, z) - 0.9) e = 11;            /* un roseau veut de l'eau à moins d'un mètre sous lui */
          f = TAILLE[e] * (0.55 + 0.75 * AL[r + 4] * AL[r + 5] + 0.25 * AL[r + 6]);
          if (trou) h = max(h, f); else h = h > 0.3 ? min(h * (0.62 + 0.5 * AL[r + 4]), TAILLE[e] * 1.7) : f;
          if (d < 2.1 && !trou) h = min(h, (0.42 + 0.30 * max(d, 0)) * (0.8 + 0.8 * AL[r + 4]) * (e === 13 ? 2.2 : 1));      /* la lisière d'une piste : basse au bord, puis elle monte */
          if (e < 8) h = min(h, REJET);
          t = trou ? min(2.3, COURONNE[e] * h * 1.4 + 0.2) : min(1.9, COURONNE[e] * h * (e > 7 && e < 12 ? 1.25 : 1) + 0.10);
          if (d < 0.20 + 0.55 * t || route < 0.9 + 0.55 * t || nat === N.labour || natureDure(x, z, 1.4) || degage(x, z, t) || presMur(x, z, 0.3 + 0.5 * t) || presPont(PONTS, x + X0, z + Z0, 0.3 + t) || eau(x, z) > DET.base(x, z) + (e === 13 ? 0.05 : -0.10)) continue;
          for (k = 0; k < L.length; k++) if (L[k].a > 0.5 && (L[k].x - X0 - x) * (L[k].x - X0 - x) + (L[k].z - Z0 - z) * (L[k].z - Z0 - z) < L[k].a * L[k].a * 0.2) break;
          if (k < L.length) continue;
          ajouter(Q, Q.n++, x, z, h, t, r, e);
          /* une sur cinq, à découvert, a sa suite : trois à cinq petites plantes à son pied (jamais hors du carreau, ni sur une piste) */
          if (!nu || e < 8 || e === 13 || AL[r + 8] > 0.2 || Q.n > 0.7 * MP) continue;
          for (k = 3 + floor(AL[r + 9] * 2.99); k > 0 && Q.n < MP; k--) {
            i = rang(ci * 16 + gi, cj * 16 + gj, 570 + k); f = 6.2832 * AL[i]; p = t + 0.12 + 0.75 * AL[i + 1]; e = AL[i + 2] < 0.65 ? 12 : 9; h = TAILLE[e] * (0.45 + 0.55 * AL[i + 3]); p = Math.max(p, 0.3);
            u = borne(x + p * Math.cos(f), x0 + 0.2, x0 + CARREAU - 0.2); w = borne(z + p * Math.sin(f), z0 + 0.2, z0 + CARREAU - 0.2);
            if (horsPiste(u, w) < 0.45 || route < 1.2 || natureDure(u, w, 0.6) || degage(u, w, 0.3) || presMur(u, w, 0.3) || presPont(PONTS, u + X0, w + Z0, 0.4) || eau(u, w) > DET.base(u, w) - 0.10) continue;
            ajouter(Q, Q.n++, u, w, h, min(0.6, COURONNE[e] * h * 1.1 + 0.08), i, e);
          }
        }
      }
    }
    function ajouter(Q, n, x, z, h, r, t, e) {
      Q.x[n] = x + X0; Q.z[n] = z + Z0; Q.y[n] = solNu(x, z) - 0.03; Q.h[n] = h; Q.r[n] = r; Q.cap[n] = 360 * AL[t + 11]; Q.teinte[n] = AL[t + 12]; Q.essence[n] = e;
    }

    /* ------------------------------------------------------------------ ombres de contact : le pied des roches, des objets, des troncs, des murs assombrit le sol */
    var ombreA = 0, ombreB = 0;
    function ombrer(x, z, ra, rc, co, si, carree, portee, force) {
      var gx = x * 8 - ombreA, gz = z * 8 - ombreB, m = (sqrt(ra * ra + rc * rc) + portee) * 8, i0 = max(0, ceil(gx - m)), i1 = min(LB - 1, floor(gx + m)), j0 = max(0, ceil(gz - m)), j1 = min(LB - 1, floor(gz + m)), i, j, k, u, v, d, dx, dz;
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        dx = (i - gx) / 8; dz = (j - gz) / 8; u = dx * co + dz * si; v = -dx * si + dz * co;
        if (carree) { u = abs(u) - ra; v = abs(v) - rc; u = u > 0 ? u : 0; v = v > 0 ? v : 0; d = sqrt(u * u + v * v); }
        else { d = sqrt(u * u / (ra * ra) + v * v / (rc * rc)); d = (d - 1) * min(ra, rc); }
        if (d >= portee) continue;
        d = d > 0 ? 1 - d / portee : 1; k = j * LB + i; bO[k] = 1 - (1 - bO[k]) * (1 - force * d * d);
      }
    }
    function ombrerObjet(t) {
      if (t.noye) return;                                                     /* sous la vase : on ne le voit pas */
      var r = max(t.a, t.genre === 'rondin' ? 0 : t.c), p = 0.06 + 0.22 * min(1.2, r);
      if (t.genre === 'rondin') ombrer(t.x - X0, t.z - Z0, t.a / 2, t.b * 0.8, t._c, t._s, true, 0.10 + t.b, 0.62);
      else ombrer(t.x - X0, t.z - Z0, t.a * 0.47, t.c * 0.47, t._c, t._s, t.genre === 'bloc' || t.genre === 'rampe', p, 0.60);
    }
    function ombres(a, b) {
      var s, l, k, i, j, x0 = a * 8, z0 = b * 8, x1 = x0 + 8, z1 = z0 + 8, m, t;
      ombreA = a * BLOC - 1; ombreB = b * BLOC - 1;
      if (a >= 0 && b >= 0 && a < nBlocs && b < nBlocs) {
        l = kListe[carreau(a >> 2, b >> 2)];
        for (k = 0; k < l.length; k++) { t = l[k]; m = t._r + 0.4; if (t.x - X0 + m > x0 && t.x - X0 - m < x1 && t.z - Z0 + m > z0 && t.z - Z0 - m < z1) ombrerObjet(t); }
      }
      for (k = 0; k < S.objets.length; k++) { t = S.objets[k]; m = t._r + 0.6; if (t.x - X0 + m > x0 && t.x - X0 - m < x1 && t.z - Z0 + m > z0 && t.z - Z0 - m < z1) ombrerObjet(t); }
      for (j = (b * 8 - 1) >> 2; j <= (b * 8 + 8) >> 2; j++) for (i = (a * 8 - 1) >> 2; i <= (a * 8 + 8) >> 2; i++) {
        k = arbre(i, j); if (k >= 0) ombrer(aD[k * 6], aD[k * 6 + 1], aD[k * 6 + 5], aD[k * 6 + 5], 1, 0, false, 0.22 + aD[k * 6 + 5], 0.55);
      }
      m = lesMurs(x0 + X0 + 4, z0 + Z0 + 4, 7, voisins);
      for (k = 0; k < m; k++) { t = voisins[k]; if (!t.air) ombrer(t.x - X0, t.z - Z0, t.l / 2, t.L / 2, t._c, t._s, true, 0.9, 0.55); }
    }

    /* ------------------------------------------------------------------ S : ce que tout le monde lit */
    var tmp = { h: 0, t: 0, m: 0, tasse: 0, objet: -1 }, nPoints = nBlocs * BLOC, nPonts = PONTS.length, RONDS = new Float64Array(3 * nPonts);      /* RONDS : le cercle de chaque pont, centre et rayon au carré */
    PONTS.forEach(function (p, k) { RONDS[3 * k] = p._x; RONDS[3 * k + 1] = p._z; RONDS[3 * k + 2] = p._r; });
    function sonde(x, z, r, y) {
      var gx = (x - X0) * 8, gz = (z - Z0) * 8, i = floor(gx), j = floor(gz), a = i >> 6, b = j >> 6, f, F, k, k2, m, d, c, s, t, h, i1 = i + 1, j1 = j + 1, l;
      gx -= i; gz -= j;
      m = (gz < 0.5 ? j : j1); c = (gx < 0.5 ? i : i1); F = null;
      for (f = 0; f < fenetres.length; f++) {
        F = fenetres[f];
        if (F.qui[(b & F.m8) * F.nb + (a & F.m8)] === (b + 512) * 2048 + a + 512 && ((i & 63) !== 63 && (j & 63) !== 63 || F.tient(i1 >> 6, b) && F.tient(a, j1 >> 6) && F.tient(i1 >> 6, j1 >> 6))) break;
        F = null;
      }
      if (F) {
        s = F.masque; d = F.dec; k = (j & s) << d; k2 = (j1 & s) << d; i &= s; i1 &= s; l = F.H;
        r.h = (l[k | i] * (1 - gx) + l[k | i1] * gx) * (1 - gz) + (l[k2 | i] * (1 - gx) + l[k2 | i1] * gx) * gz;
        k = ((m & s) << d) | (c & s); r.t = F.T[k]; r.m = F.M[k] / 255; r.tasse = F.C[k] / 255;
        i = floor((x - X0) * 8);
      } else {
        r.h = (brut(i, j) * (1 - gx) + brut(i1, j) * gx) * (1 - gz) + (brut(i, j1) * (1 - gx) + brut(i1, j1) * gx) * gz;
        k = isole(c, m); r.t = pT[k]; r.m = pM[k] / 255; r.tasse = tassement(c, m) / 255;
      }
      r.objet = -1;
      if (i >= 0 && j >= 0 && i < nPoints && j < nPoints) {
        c = (j >> 8) * nCar + (i >> 8); s = kOu[c]; if (s < 0) s = carreau(i >> 8, j >> 8);
        k = s * 257 + (((j >> 4) & 15) << 4) + ((i >> 4) & 15); f = kTete[k]; m = kTete[k + 1];
        for (; f < m; f++) { t = kTout[s][kCorps[s * MC2 + f]]; h = dessus(t, x, z, formes); if (h > r.h) { r.h = h; r.t = t.nature; r.objet = t.id; r.tasse = 0; } }
        if (nPoses[c] && (l = poses[(j >> 4) * 1280 + (i >> 4)])) for (f = 0; f < l.length; f++) { t = l[f]; if (y < t.y - 0.6) continue; h = dessus(t, x, z, formes); if (h > r.h) { r.h = h; r.t = t.nature; r.objet = t.id; r.tasse = 0; } }
      }
      if (nPonts > 0 && y > -1e8) for (f = 0; f < nPonts; f++) {                 /* surPont ne s'appelle que tout près : ailleurs, deux distances */
        gx = x - RONDS[3 * f]; gz = z - RONDS[3 * f + 1]; if (gx * gx + gz * gz > RONDS[3 * f + 2]) continue;
        h = surPont(PONTS, x, z, y); if (h > r.h) { r.h = h; r.t = N.goudron; r.m = humidite; r.objet = -1; r.tasse = 0; } break;
      }
      return r;
    }
    function hauteur(x, z, y) { return sonde(x, z, tmp, y).h; }
    /* le sol sans ses objets, ornières comprises */
    function brut(i, j) { return pH[isole(i, j)] + delta(i, j); }
    function nu(x, z) {
      var gx = (x - X0) * 8, gz = (z - Z0) * 8, i = floor(gx), j = floor(gz); gx -= i; gz -= j;
      return (brut(i, j) * (1 - gx) + brut(i + 1, j) * gx) * (1 - gz) + (brut(i, j + 1) * (1 - gx) + brut(i + 1, j + 1) * gx) * gz;
    }

    /* limite roulable : distance signée au contour (m, positive à l'intérieur) */
    var LIM = carte.meta.limite && carte.meta.limite.length > 2 ? carte.meta.limite : [[X0 + 45, Z0 + 45], [X0 + COTE - 45, Z0 + 45], [X0 + COTE - 45, Z0 + COTE - 45], [X0 + 45, Z0 + COTE - 45]], lx = new Float64Array(LIM.length), lz = new Float64Array(LIM.length);
    for (i = 0; i < LIM.length; i++) { lx[i] = LIM[i][0]; lz[i] = LIM[i][1]; }
    function bord(x, z) {
      var n = lx.length, k, q = n - 1, dedans = false, d = 1e18, ux, uz, dx, dz, t;
      for (k = 0; k < n; q = k++) {
        if ((lz[k] > z) !== (lz[q] > z) && x < (lx[q] - lx[k]) * (z - lz[k]) / (lz[q] - lz[k]) + lx[k]) dedans = !dedans;
        ux = lx[q] - lx[k]; uz = lz[q] - lz[k]; dx = x - lx[k]; dz = z - lz[k]; t = (dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; dx -= t * ux; dz -= t * uz;
        t = dx * dx + dz * dz; if (t < d) d = t;
      }
      return dedans ? sqrt(d) : -sqrt(d);
    }

    /* pistes : le point de l'axe le plus proche ; s : abscisse depuis le début (m), ecart : à droite de l'axe (+), cap : sens des s croissants */
    function pistePres(x, z, r, sortie) {
      var gx = x - X0, gz = z - Z0, a, b, a0 = max(0, floor((gx - r) / 8)), a1 = min(P.nc - 1, floor((gx + r) / 8)), b1 = min(P.nc - 1, floor((gz + r) / 8)), q, k, d = r * r, t, dx, dz, ux, uz, mk = -1, mt = 0, c;
      sortie = sortie || {};
      for (b = max(0, floor((gz - r) / 8)); b <= b1; b++) for (a = a0; a <= a1; a++) {
        c = b * P.nc + a;
        for (q = P.tete[c]; q < P.tete[c + 1]; q++) {
          k = P.corps[q]; ux = P.x[k + 1] - P.x[k]; uz = P.z[k + 1] - P.z[k]; dx = gx - P.x[k]; dz = gz - P.z[k];
          t = (dx * ux + dz * uz) / (ux * ux + uz * uz + 1e-9); t = t < 0 ? 0 : t > 1 ? 1 : t; dx -= t * ux; dz -= t * uz; ux = dx * dx + dz * dz;
          if (ux < d) { d = ux; mk = k; mt = t; }
        }
      }
      if (mk < 0) { sortie.piste = -1; return null; }
      surSegment(mk, mt, sortie); ux = sin(sortie.cap * RAD); uz = -cos(sortie.cap * RAD);
      sortie.ecart = sqrt(d) * ((x - sortie.x) * -uz + (z - sortie.z) * ux < 0 ? -1 : 1);
      return sortie;
    }
    function surSegment(k, t, o) {
      var ux = P.x[k + 1] - P.x[k], uz = P.z[k + 1] - P.z[k];
      o.piste = P.q[k]; o.s = P.s[k] + (P.s[k + 1] - P.s[k]) * t; o.x = X0 + P.x[k] + ux * t; o.z = Z0 + P.z[k] + uz * t;
      o.cap = (Math.atan2(ux, -uz) / RAD + 360) % 360; o.largeur = 2 * (P.w[k] + (P.w[k + 1] - P.w[k]) * t); o.nature = P.liste[P.q[k]].nature;
      return o;
    }
    function surPiste(q, s, o) {
      var l = P.liste[q], a = l.debut, b = l.fin, m;
      s = borne(s, 0, l.longueur);
      while (b - a > 1) { m = (a + b) >> 1; if (P.s[m] <= s) a = m; else b = m; }
      o = surSegment(a, (s - P.s[a]) / (P.s[a + 1] - P.s[a] + 1e-9), o || {}); o.ecart = 0;
      return o;
    }
    /* au bord de la piste, un mètre au-delà, le sol tombe-t-il ? q : ce que rend surPiste ; cote : −1 à gauche, 1 à droite ; h : le sol au milieu. De 0, non, à 1 : de plus d'un demi-mètre */
    var VU = {};
    function vide(q, cote, h) {
      var d = cote * (q.largeur / 2 + 0.9), c = q.cap * RAD, x = lisse(0.25, 0.6, h - sonde(q.x + Math.cos(c) * d, q.z + Math.sin(c) * d, VU, h + 1).h); d += 2.2 * cote;
      return x > 0 ? min(x, lisse(0.25, 0.6, h - sonde(q.x + Math.cos(c) * d, q.z + Math.sin(c) * d, VU, h + 1).h)) : 0;      /* un fossé remonte aussitôt */
    }
    /* une piste à flanc, le vide d'un côté : de 0 à 1,9, peu à plat, d'autant plus qu'elle penche vers lui et qu'elle descend (pente : 0,1 pour dix pour cent) */
    function abrupt(q, h, pente) {
      var i, b = 0, c = Math.cos(q.cap * RAD) * 1.2, s = Math.sin(q.cap * RAD) * 1.2, x;
      for (i = -1; i < 2; i += 2) { x = vide(q, i, h); if (x > 0) b = max(b, x * (0.15 + 3 * borne((h - sonde(q.x + c * i, q.z + s * i, VU, h + 1).h) / 1.2, 0, 0.2) + 4.5 * borne(pente, 0, 0.25))); }
      return b;
    }

    /* obstacles posés par la partie : cases de 2 m */
    function chaqueCase(t, f) {
      var r = t._r, a, b, i0 = max(0, floor((t.x - X0 - r) / 2)), i1 = min(1279, floor((t.x - X0 + r) / 2)), j0 = max(0, floor((t.z - Z0 - r) / 2)), j1 = min(1279, floor((t.z - Z0 + r) / 2));
      for (b = j0; b <= j1; b++) for (a = i0; a <= i1; a++) f(b * 1280 + a, (b >> 4) * nCar + (a >> 4));
    }
    function autour(t) { for (var b = floor((t.z - Z0 - t._r - 0.6) / 8); b <= floor((t.z - Z0 + t._r + 0.6) / 8); b++) for (var a = floor((t.x - X0 - t._r - 0.6) / 8); a <= floor((t.x - X0 + t._r + 0.6) / 8); a++) oubliee(a, b); }
    var suite = 1;

    S.id = carte.id; S.nom = carte.nom; S.x0 = X0; S.z0 = Z0; S.cote = COTE; S.humidite = humidite; S.gras = o.gras || 0; S.formes = formes; S.graine = graine; S.carte = carte;
    S.objets = [];
    S.pistes = P.liste.map(function (l) {
      var pts = new Float32Array((l.fin - l.debut + 1) * 2), k;
      for (k = l.debut; k <= l.fin; k++) { pts[2 * (k - l.debut)] = X0 + P.x[k]; pts[2 * (k - l.debut) + 1] = Z0 + P.z[k]; }
      return { nom: l.nom, nature: l.nature, largeur: l.largeur, longueur: l.longueur, pts: pts };
    });
    S.lieux = carte.meta.lieux || []; S.departs = DEPARTS;
    S.dedans = function (x, z, marge) { return bord(x, z) >= (marge || 0); };
    S.bord = bord;
    S.base = function (x, z) { return DET.base(x - X0, z - Z0); };
    S.sonde = sonde; S.hauteur = hauteur;
    S.normale = function (x, z, pas, n, y) {
      var e = pas || 0.5, gx = (hauteur(x + e, z, y) - hauteur(x - e, z, y)) / (2 * e), gz = (hauteur(x, z + e, y) - hauteur(x, z - e, y)) / (2 * e), l = 1 / sqrt(1 + gx * gx + gz * gz);
      n.x = -gx * l; n.y = l; n.z = -gz * l;
      return n;
    };
    S.eau = function (x, z) { return eau(x - X0, z - Z0); };
    S.courant = function (x, z, v) {
      var C = carte.courant, gx = (x - X0) / 4, gz = (z - Z0) / 4, i = floor(gx), j = floor(gz), k, q = n4 * n4;
      v.x = v.z = 0;
      if (i < 0 || j < 0 || i > n4 - 2 || j > n4 - 2) return v;
      gx -= i; gz -= j; k = j * n4 + i;
      v.x = ((C[k] * (1 - gx) + C[k + 1] * gx) * (1 - gz) + (C[k + n4] * (1 - gx) + C[k + n4 + 1] * gx) * gz - 128) * 0.1; k += q;
      v.z = ((C[k] * (1 - gx) + C[k + 1] * gx) * (1 - gz) + (C[k + n4] * (1 - gx) + C[k + n4 + 1] * gx) * gz - 128) * 0.1;
      return v;
    };
    S.creuser = creuser; S.bourbiers = o.bourbiers || [];
    S.vase = function (x, z) { var i = Math.round((x - X0) * 8), j = Math.round((z - Z0) * 8); return i < 0 || j < 0 || i >= nBlocs * 64 || j >= nBlocs * 64 || natureDe(i, j) !== N.boue ? 0 : vase(i, j); };
    /* un nouvel essai part d’un terrain sans ornières : à appeler avant S.fenetre.suivre, d’un coup, derrière le rideau */
    S.neuf = function () { var s, q; for (s = 0; s < oN; s++) { q = oCle[s]; oOu[q] = -1; oCle[s] = -1; oubliee(q % nBlocs, floor(q / nBlocs)); } if (oD) { oD.fill(0, 0, oN * BB); oC.fill(0, 0, oN * BB); } oN = 0; };
    S.profondeur = function (x, z) { return -deltaEn((x - X0) * 8, (z - Z0) * 8); };
    /* sème d'avance un carreau, sans dépasser « ms » (0,3 ms près) → vrai quand il est prêt : S.plantesDe et S.rochesDe répondent alors aussitôt */
    S.preparer = function (ci, cj, ms) { return semer(1, ci, cj, maintenant(), ms || 0); };
    S.plantesDe = function (ci, cj) { return ci < 0 || cj < 0 || ci >= nCar || cj >= nCar ? null : kPlantes[carreau(ci, cj)]; };
    S.rochesDe = function (ci, cj) { return ci < 0 || cj < 0 || ci >= nCar || cj >= nCar ? VIDE : kListe[carreau(ci, cj)]; };
    S.troncs = function (x, z, r, liste) {
      var gx = x - X0, gz = z - Z0, i, j, k, n = 0, t, dx, dz, i1 = floor((gx + r + 0.8) / 4), j1 = floor((gz + r + 0.8) / 4), d;
      for (j = floor((gz - r - 0.8) / 4); j <= j1; j++) for (i = floor((gx - r - 0.8) / 4); i <= i1; i++) {
        k = arbre(i, j); if (k < 0) continue;
        dx = aD[k * 6] - gx; dz = aD[k * 6 + 1] - gz; d = r + aD[k * 6 + 5];
        if (dx * dx + dz * dz >= d * d) continue;
        t = liste[n] || (liste[n] = { x: 0, z: 0, r: 0, h: 0, essence: 0 }); n++;
        t.x = aD[k * 6] + X0; t.z = aD[k * 6 + 1] + Z0; t.r = aD[k * 6 + 5]; t.h = aD[k * 6 + 2]; t.essence = aE[k];
      }
      return n;
    };
    S.murs = lesMurs; S.ponts = PONTS;
    /* sur un tablier, ou à huit mètres de ses bouts : l'allure (m/s) qui laisse tourner à la culée d'en face (cap en degrés), 22 km/h, 34 au bout d'un pont large ; 0 : pas de pont ici.
       y à 1e9 : une piste finit là. Elle doit arriver dans l'axe (une piste qui longe le pont n'y monte pas), et le coude de l'entrée compte aussi */
    S.pont = function (x, z, y, cap) {
      var i, p, t, a, v;
      for (i = 0; i < PONTS.length; i++) {
        p = PONTS[i]; a = Math.sin(cap * RAD) * p._ux - Math.cos(cap * RAD) * p._uz; t = ((x - p.x1) * p._ux + (z - p.z1) * p._uz) / p._l;
        if (!presPont([p], x, z, 8) || y <= p.y1 + (p.y2 - p.y1) * borne(t, 0, 1) - 0.6 || y === 1e9 && abs(a) < 0.7) continue;
        v = sqrt((p.largeur > 9 ? 90 : 36) + 4 * max(0, p._l * (a > 0 ? 1 - t : t) - 6));
        return y === 1e9 ? min(v, sqrt(4 * p.largeur / max(0.05, Math.acos(min(1, abs(a)))))) : v;
      }
      return 0;
    };
    /* le sol des culées, relevé un quart de mètre avant chaque bout : la chaussée du pont le rejoint (surPont) */
    PONTS.forEach(function (p) {
      p._a = new Float64Array(9); p._b = new Float64Array(9);
      for (var i = 0; i < 9; i++) { var d = p._w * (i / 4 - 1) * 0.98; p._a[i] = borne(nu(p.x1 - p._ux * 0.05 - p._uz * d, p.z1 - p._uz * 0.05 + p._ux * d) - p.y1, -0.5, 0.5); p._b[i] = borne(nu(p.x2 + p._ux * 0.05 - p._uz * d, p.z2 + p._uz * 0.05 + p._ux * d) - p.y2, -0.5, 0.5); }
    });
    S.poser = function (t) {
      if (t.y === undefined) t.y = nu(t.x, t.z);
      prepareObjet(t); t.id = suite++; S.objets.push(t);
      chaqueCase(t, function (c, k) { (poses[c] || (poses[c] = [])).push(t); nPoses[k]++; });
      autour(t);
      return t.id;
    };
    S.oter = function (id) {
      var k, t;
      for (k = 0; k < S.objets.length; k++) if (S.objets[k].id === id) {
        t = S.objets[k]; S.objets.splice(k, 1);
        chaqueCase(t, function (c, m) { var l = poses[c], q = l ? l.indexOf(t) : -1; if (q >= 0) { l.splice(q, 1); nPoses[m]--; } });
        autour(t); return;
      }
    };
    /* l'objet de ce numéro : posé par la partie, ou roche du terrain (tant que son carreau est en réserve) */
    S.objet = function (id) {
      var k, c;
      if (id >= 1000000) { k = (id - 1000000) & 255; c = (id - 1000000 - k) / 256; return kOu[c] >= 0 ? kListe[kOu[c]][k] || null : null; }
      for (k = 0; k < S.objets.length; k++) if (S.objets[k].id === id) return S.objets[k];
      return null;
    };
    S.pistePres = pistePres; S.surPiste = surPiste; S.vide = vide; S.abrupt = abrupt;
    S.autreFenetre = function (n) { var F = new Fenetre(n || 128); fenetres.push(F); return F; };
    S.fenetre = S.autreFenetre(512);
    (o.objets || []).forEach(S.poser);
    return S;
  }

  var MOD = GG.sim.quadSol = GG.sim.quadSol || {};
  MOD.NATURES = NATURES; MOD.N = N; MOD.ESSENCES = ESSENCES;
  MOD.essai = essai;
  MOD.decoder = decoder; MOD.creer = creer; MOD.CARTES = CARTES;
  MOD._dessus = dessus; MOD._prepareObjet = prepareObjet; MOD._Casier = Casier; MOD._Ornieres = Ornieres; MOD._borne = borne;

  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof window !== 'undefined' ? window : globalThis);
