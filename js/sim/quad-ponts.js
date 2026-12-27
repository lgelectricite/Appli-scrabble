/*
 * GG Sim — Crampons : les ponts de la rivière. On passe dessous bien plus souvent que dessus : c’est d’en bas qu’ils sont faits pour être vus.
 *   GG.sim.quadPonts.creer({THREE, scene, sol, carte, habiller, qualite, monde, renderer}) → {plans, objets, stats(), detruire()}
 *       après le terrain et ses effets. carte.meta.ponts [{nom, x1, z1, y1, x2, z2, y2, largeur}] (à défaut sol.ponts) ; monde (D.monde) et renderer sont facultatifs :
 *       quad-effets.js les laisse dans scene.userData.quad, avec le réseau de lumière et l’heure de l’eau
 *   GG.sim.quadPonts.plan(pont) → {genre, L, w, cap, piles, culees, baies, marches, haut(t), murs:[{x, z, cap, l, L, y0, y1}]}
 *       ce que les autres doivent savoir. Pour le sol : piles, culées et parapets en boîtes de S.murs, trottoirs en bandes [d0, d1, hauteur] (marches) ; pour l’eau, qui reflète
 *       le pont : ses baies {c, l, f} (milieu, demi-largeur, flèche). Ni THREE, ni carte, ni navigateur
 *
 * Repère d’un pont : t mètres depuis le premier bout, d mètres à droite de l’axe quand on va du premier bout au second, y l’altitude. La chaussée est au ras de la droite y1 → y2,
 * sauf aux deux bouts, où elle rejoint en quatre mètres le vrai sol (même loi que S.sonde, js/sim/quad-sol.js).
 * Les mesures (CONNUS) viennent du relief laser à 50 cm et de la photo à 20 cm : place et largeur des piles, becs qui dépassent, biais, bandes de la chaussée. Le vieux pont est à
 * arcs : son ombre laisse passer un fuseau de soleil au milieu de chaque travée, et là seulement. Un pont inconnu reçoit des poutres et une pile tous les trente-cinq mètres.
 *
 * Idées directrices
 *  · Un maillage et un appel par pont, une seule matière pour tout : pierre, béton, goudron et métal se choisissent par sommet, dans les textures du terrain (monde.quad.matieres).
 *  · La part de ciel de chaque sommet est comptée au chargement, quarante rayons contre les volumes du pont : le dessous est sombre au milieu, clair aux bords, et reçoit d’en bas
 *    ce que la grève renvoie. Le terrain fait de même : sous le tablier, sa carte d’ouverture du ciel (uTeinte, canal bleu) est assombrie, une fois.
 *  · L’ombre au soleil est celle des autres objets (userData.fixe) à moins de trente mètres ; plus loin, le pont inscrit la sienne dans la carte d’ombres du terrain (uBal), comme les bois.
 *  · Le soleil que la rivière renvoie danse sous le tablier. Chaque sommet sait s’il en reçoit : on remonte le rayon jusqu’à l’eau, puis de l’eau au soleil, quand le soleil a tourné.
 *  · Le temps passe d’en haut : coulures sous les cordons et les joints, calcaire sous les voûtes, pied des piles mouillé et limoneux.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {}; GG.sim = GG.sim || {};
  var sqrt = Math.sqrt, abs = Math.abs, sin = Math.sin, cos = Math.cos, max = Math.max, min = Math.min, floor = Math.floor, RAD = Math.PI / 180;

  /* ================================================================== 1. les plans */
  /* piles : milieu, en mètres depuis le premier bout ; culees : leur face, côté rivière ; biais : avance le long du pont par mètre vers la droite */
  var CONNUS = [
    { nom: /charles/i, genre: 'arcs', piles: [37.6, 56.4, 73.6], culees: [20.2, 89.6], biais: 0 },
    { nom: /nuc/i, genre: 'poutres', piles: [39.65, 89.9], culees: [1.8, 126.4], biais: -0.135 }
  ];
  /* arcs : épaisseur des piles, flèche, épaisseur à la clé, claveaux ; becs : [longueur, bas du chaperon, haut du chaperon] sous la chaussée, à gauche puis à droite */
  var ARC = { pile: 2.8, fleche: 2.9, cle: 0.85, claveau: 0.62, parapet: 0.55, becs: [[3.2, 7.5, 3.9], [3.4, 6.0, 4.4]] };
  /* poutres : hauteur sous dalle, dalle, écart des poutres ; pile : épaisseur, dépassement à gauche et à droite */
  var POUTRE = { dalle: 0.30, haut: 2.0, n: 5, ecart: 3.7, pile: 1.8, becs: [1.3, 1.7], garde: 1.08, bordure: 0.12 };

  function plan(p) {
    var dx = p.x2 - p.x1, dz = p.z2 - p.z1, L = sqrt(dx * dx + dz * dz) || 1, ux = dx / L, uz = dz / L, k = null, i, n, P, m, b, w = (p.largeur || 6) / 2, H, y, c;
    for (i = 0; i < CONNUS.length; i++) if (CONNUS[i].nom.test(p.nom || '')) k = CONNUS[i];
    P = { nom: p.nom || '', genre: k ? k.genre : 'poutres', L: L, w: w, ux: ux, uz: uz, nx: -uz, nz: ux, x1: p.x1, z1: p.z1, y1: p.y1, y2: p.y2, cap: Math.atan2(ux, -uz) / RAD, biais: k ? k.biais : 0, piles: k ? k.piles : [], culees: k ? k.culees : [1.5, L - 1.5], murs: [] };
    if (!k) { n = Math.ceil(L / 35); P.piles = []; for (i = 1; i < n; i++) P.piles.push(L * i / n); }
    H = P.haut = function (t) { return p.y1 + (p.y2 - p.y1) * min(1, max(0, t / L)); };
    /* une boîte : milieu (t, d), l en travers, l2 en long, altitudes, biais */
    function mur(t, d, l, l2, y0, y1, bi) { P.murs.push({ x: p.x1 + ux * t - uz * d, z: p.z1 + uz * t + ux * d, cap: P.cap - Math.atan(bi || 0) / RAD, l: l, L: l2, y0: y0, y1: y1, pont: true }); }
    /* les baies, d’une pile à l’autre : milieu, demi-largeur, flèche ; cle : du dessous au ras de la chaussée, au milieu d’une baie ; haut2 : ce qui dépasse au-dessus */
    b = [P.culees[0]]; m = (P.genre === 'arcs' ? ARC.pile : POUTRE.pile) / 2; P.piles.forEach(function (x) { b.push(x - m, x + m); }); b.push(P.culees[1]); P.baies = [];
    for (i = 0; i < b.length; i += 2) { c = (b[i + 1] - b[i]) / 2; P.baies.push({ c: (b[i] + b[i + 1]) / 2, l: c, f: P.genre === 'arcs' ? ARC.fleche * min(1, c / 7.6) : 0 }); }
    P.cle = P.genre === 'arcs' ? ARC.cle : POUTRE.dalle + POUTRE.haut; P.haut2 = P.genre === 'arcs' ? ARC.parapet : 0.24;
    y = min(p.y1, p.y2) - 14;
    if (P.genre === 'arcs') {
      b = ARC.becs;
      for (i = 0; i < P.piles.length; i++) {
        c = P.piles[i]; mur(c, 0, 2 * w, ARC.pile, y, H(c) - ARC.cle - ARC.fleche);
        mur(c, -w - b[0][0] * 0.4, b[0][0] * 0.8, ARC.pile * 0.72, y, H(c) - b[0][1]); mur(c, w + b[1][0] * 0.4, b[1][0] * 0.8, ARC.pile * 0.72, y, H(c) - b[1][1]);
      }
      mur(P.culees[0] / 2, 0, 2 * w, P.culees[0], y, H(0) - 0.7); mur((P.culees[1] + L) / 2, 0, 2 * w, L - P.culees[1], y, H(L) - 0.7);
      m = ARC.parapet; mur(L / 2, -w + 0.17, 0.36, L, min(p.y1, p.y2) - 0.3, max(p.y1, p.y2) + m); mur(L / 2, w - 0.17, 0.36, L, min(p.y1, p.y2) - 0.3, max(p.y1, p.y2) + m);
    } else {
      b = POUTRE.becs;
      for (i = 0; i < P.piles.length; i++) { c = P.piles[i]; mur(c + P.biais * (b[1] - b[0]) / 2, (b[1] - b[0]) / 2, 2 * w + b[0] + b[1], POUTRE.pile, y, H(c) - POUTRE.dalle - POUTRE.haut - 0.2, P.biais); }
      mur(P.culees[0] - 1.1, 0, 2 * w, 2.2, y, H(0) - 0.5); mur(P.culees[1] + 1.1, 0, 2 * w, 2.2, y, H(L) - 0.5);
      /* trottoirs et séparateur : bandes [d0, d1, hauteur], à ajouter à la chaussée */
      if (w > 6) P.marches = [[-w, -7.45, POUTRE.bordure], [-0.10, 1.25, POUTRE.bordure], [w - 4.75, w, POUTRE.bordure]];
      m = POUTRE.garde; [-w + 0.12, w - 4.85, w - 1.55].forEach(function (d) { mur(L / 2, d, 0.14, L, min(p.y1, p.y2) - 0.3, max(p.y1, p.y2) + m); });
    }
    return P;
  }

  /* ================================================================== 2. la maille */
  var PIERRE = 0, TAILLE = 1, BETON = 2, GOUDRON = 3, POUDRE = 4, METAL = 5, CLAIR = 6;

  function Maille(P) {
    var me = { pos: [], nor: [], uv: [], ma: [], so: [], ix: [], n: 0, boites: [] }, H = P.haut;
    /* sommet : t, y, d ; normale (a, b, c) dans le même repère ; u, v en mètres ; matière ; so : mètres depuis l’arête d’où l’eau coule (12 : jamais mouillé) */
    function s(t, y, d, a, b, c, u, v, m, so) { me.pos.push(t, y, d); me.nor.push(a, b, c); me.uv.push(u, v); me.ma.push(m); me.so.push(so); return me.n++; }
    me.s = s;
    /* quatre coins [t, y, d], dans le sens direct vu de dehors ; so : un nombre, ou quatre ; uv : faux, ou huit nombres */
    me.face = function (A, B, C, D, m, so, uv) {
      var ax = B[0] - A[0], ay = B[1] - A[1], az = B[2] - A[2], bx = D[0] - A[0], by = D[1] - A[1], bz = D[2] - A[2], a, b, c, l, q = [A, B, C, D], i, k = me.n, e, u, v;
      if (abs(ax) + abs(ay) + abs(az) < 1e-6) { ax = C[0] - D[0]; ay = C[1] - D[1]; az = C[2] - D[2]; }
      if (abs(bx) + abs(by) + abs(bz) < 1e-6) { bx = C[0] - B[0]; by = C[1] - B[1]; bz = C[2] - B[2]; }
      a = ay * bz - az * by; b = az * bx - ax * bz; c = ax * by - ay * bx; l = sqrt(a * a + b * b + c * c) || 1; a /= l; b /= l; c /= l;
      for (i = 0; i < 4; i++) {
        e = q[i];
        if (uv) { u = uv[i * 2]; v = uv[i * 2 + 1]; } else if (abs(b) > 0.75) { u = e[0]; v = e[2]; } else if (abs(c) >= abs(a)) { u = e[0]; v = P.y1 - e[1]; } else { u = e[2]; v = P.y1 - e[1]; }
        s(e[0], e[1], e[2], a, b, c, u, v, m, typeof so === 'number' ? so : so[i]);
      }
      me.ix.push(k, k + 1, k + 2, k, k + 2, k + 3);
    };
    me.tri = function (A, B, C, m, so) { me.face(A, B, C, C, m, so); me.ix.length -= 3; };
    /* un profil [[d, y sous la chaussée, so]…] tiré le long du pont ; on voit la face qu’il a à sa gauche quand il va vers la droite (le dessous), etc. ; ts : les abscisses */
    me.bande = function (prof, ts, m, plie) {
      var i, k, a, b, h0, h1; plie = plie || function () { return 0; };
      for (i = 0; i + 1 < prof.length; i++) for (k = 0, a = prof[i], b = prof[i + 1]; k + 1 < ts.length; k++) {
        h0 = H(ts[k]); h1 = H(ts[k + 1]);
        me.face([ts[k], h0 + a[1] + plie(ts[k], a[0]), a[0]], [ts[k + 1], h1 + a[1] + plie(ts[k + 1], a[0]), a[0]], [ts[k + 1], h1 + b[1] + plie(ts[k + 1], b[0]), b[0]], [ts[k], h0 + b[1] + plie(ts[k], b[0]), b[0]], b[3] === undefined ? m : b[3], [a[2] === undefined ? 12 : a[2], a[2] === undefined ? 12 : a[2], b[2] === undefined ? 12 : b[2], b[2] === undefined ? 12 : b[2]]);
      }
    };
    /* le bout d’un tablier : la tranche sous le profil du dessus (de droite à gauche), sur « bas » mètres */
    me.bout = function (t, prof, bas, m, plie) {
      var i, a, b, h = H(t), g = t > P.L / 2; for (i = 0; i + 1 < prof.length; i++) {
        a = prof[i]; b = prof[i + 1]; if (abs(a[0] - b[0]) < 1e-3) continue; var A = [t, h + a[1] + plie(t, a[0]) - 0.005, a[0]], B = [t, h + b[1] + plie(t, b[0]) - 0.005, b[0]], C = [t, h - bas, b[0]], D = [t, h - bas, a[0]];
        if (g) me.face(D, C, B, A, m, 1); else me.face(C, D, A, B, m, 1);
      }
    };
    /* boîte droite, altitudes vraies ; faces : lettres parmi g d (gauche, droite), a b (vers le premier bout, vers le second), h s (dessus, dessous) ; bi : biais */
    me.boite = function (t0, t1, y0, y1, d0, d1, m, faces, so, bi) {
      bi = bi || 0; so = so === undefined ? 12 : so; var e = so >= 12 ? 12 : so + y1 - y0;
      function q(t, y, d) { return [t + bi * d, y, d]; }
      if (faces.indexOf('d') >= 0) me.face(q(t0, y0, d1), q(t1, y0, d1), q(t1, y1, d1), q(t0, y1, d1), m, [e, e, so, so]);
      if (faces.indexOf('g') >= 0) me.face(q(t1, y0, d0), q(t0, y0, d0), q(t0, y1, d0), q(t1, y1, d0), m, [e, e, so, so]);
      if (faces.indexOf('b') >= 0) me.face(q(t1, y0, d1), q(t1, y0, d0), q(t1, y1, d0), q(t1, y1, d1), m, [e, e, so, so]);
      if (faces.indexOf('a') >= 0) me.face(q(t0, y0, d0), q(t0, y0, d1), q(t0, y1, d1), q(t0, y1, d0), m, [e, e, so, so]);
      if (faces.indexOf('h') >= 0) me.face(q(t0, y1, d1), q(t1, y1, d1), q(t1, y1, d0), q(t0, y1, d0), m, 12);
      if (faces.indexOf('s') >= 0) me.face(q(t0, y0, d0), q(t1, y0, d0), q(t1, y0, d1), q(t0, y0, d1), m, 12);
    };
    /* volume qui arrête la lumière du ciel : t0, t1, y0, y1 (sous la chaussée), d0, d1 */
    me.cache = function (t0, t1, y0, y1, d0, d1) { me.boites.push([t0, t1, y0, y1, d0, d1]); };
    return me;
  }
  function suite(a, b, pas) { var n = max(1, Math.round((b - a) / pas)), i, r = []; for (i = 0; i <= n; i++) r.push(a + (b - a) * i / n); return r; }

  /* aux deux bouts, la chaussée rejoint en quatre mètres le vrai sol, relevé en neuf points d’un bord à l’autre (la même loi que S.sonde, quad-sol.js) */
  function bouts(P, base, S) {
    var a = [], b = [], i, d, q = null, l = (S && S.ponts) || []; for (i = 0; i < l.length; i++) if (l[i]._a && abs(l[i].x1 - P.x1) + abs(l[i].z1 - P.z1) < 0.1) q = l[i];
    for (i = 0; i < 9; i++) { d = P.w * (i / 4 - 1) * 0.98; a.push(q ? q._a[i] : min(0.5, max(-0.5, base(-0.05, d) - P.y1))); b.push(q ? q._b[i] : min(0.5, max(-0.5, base(P.L + 0.05, d) - P.y2))); }
    return function (t, d) { var g = t < 4 ? 1 - t / 4 : t > P.L - 4 ? 1 - (P.L - t) / 4 : 0, T = t < 4 ? a : b, i; if (g <= 0) return 0; g = min(1, g); g *= g * (3 - 2 * g); d = min(8, max(0, (d / P.w + 1) * 4)); i = min(7, floor(d)); d -= i; return (T[i] * (1 - d) + T[i + 1] * d) * g; };
  }
  /* abscisses d’une chaussée : serrées aux deux bouts, là où elle plie */
  function pas(L, p) { return [0, 1, 2, 3].concat(suite(4, L - 4, p), [L - 3, L - 2, L - 1, L]); }

  /* ---- le vieux pont : quatre arcs surbaissés, piles à becs, cordon et parapets bas ---- */
  function arcs(P, M, base, plie) {
    var w = P.w, H = P.haut, A = ARC, F = [], i, k, n = 14, t, bas = [], long = suite(0, P.L, 6.5), e = A.claveau, sp = 0.05, B = A.becs, q, c, y, h, r;
    /* les arcs, d’une face à l’autre des piles */
    var bords = [P.culees[0]]; P.piles.forEach(function (x) { bords.push(x - A.pile / 2, x + A.pile / 2); }); bords.push(P.culees[1]);
    for (i = 0; i < bords.length; i += 2) {
      c = { a: bords[i], b: bords[i + 1] }; c.m = (c.a + c.b) / 2; c.l = (c.b - c.a) / 2; c.f = A.fleche * min(1, c.l / 7.6); c.yc = H(c.m) - A.cle; c.R = (c.l * c.l + c.f * c.f) / (2 * c.f); c.o = Math.asin(c.l / c.R); F.push(c);
    }
    F.forEach(function (c) {
      var i, a, b, s0, s1, j, D = [-w - sp, -w * 0.4, w * 0.4, w + sp], p0, p1, q0, q1, k0;
      function pt(o, R) { return [c.m + R * sin(o), c.yc - c.R + R * cos(o)]; }
      for (i = 0; i < n; i++) {
        a = c.o * (2 * i / n - 1); b = c.o * (2 * (i + 1) / n - 1); s0 = (a + c.o) * c.R; s1 = (b + c.o) * c.R; p0 = pt(a, c.R); p1 = pt(b, c.R); q0 = pt(a, c.R + e); q1 = pt(b, c.R + e);
        /* la voûte, vue d’en dessous */
        for (j = 0; j < 3; j++) {
          k0 = M.n;
          M.s(p0[0], p0[1], D[j], -sin(a), -cos(a), 0, D[j], s0, TAILLE, 12); M.s(p1[0], p1[1], D[j], -sin(b), -cos(b), 0, D[j], s1, TAILLE, 12); M.s(p1[0], p1[1], D[j + 1], -sin(b), -cos(b), 0, D[j + 1], s1, TAILLE, 12); M.s(p0[0], p0[1], D[j + 1], -sin(a), -cos(a), 0, D[j + 1], s0, TAILLE, 12);
          M.ix.push(k0, k0 + 1, k0 + 2, k0, k0 + 2, k0 + 3);
        }
        /* les claveaux, sur chaque face ; puis le tympan, du dos des claveaux au cordon */
        r = H(q0[0]) - 0.30; h = H(q1[0]) - 0.30;
        M.face([p0[0], p0[1], w + sp], [p1[0], p1[1], w + sp], [q1[0], q1[1], w + sp], [q0[0], q0[1], w + sp], TAILLE, [r - p0[1], h - p1[1], h - q1[1], r - q0[1]], [0, s0, 0, s1, e, s1, e, s0]);
        M.face([p1[0], p1[1], -w - sp], [p0[0], p0[1], -w - sp], [q0[0], q0[1], -w - sp], [q1[0], q1[1], -w - sp], TAILLE, [h - p1[1], r - p0[1], r - q0[1], h - q1[1]], [0, s1, 0, s0, e, s0, e, s1]);
        if (r - q0[1] > 0.01 || h - q1[1] > 0.01) {
          /* quatorze centimètres de recouvrement, cachés par les claveaux */
          q0[1] -= 0.14; q1[1] -= 0.14;
          M.face([q0[0], q0[1], w], [q1[0], q1[1], w], [q1[0], max(h, q1[1]), w], [q0[0], max(r, q0[1]), w], PIERRE, [r - q0[1], h - q1[1], 0, 0]);
          M.face([q1[0], q1[1], -w], [q0[0], q0[1], -w], [q0[0], max(r, q0[1]), -w], [q1[0], max(h, q1[1]), -w], PIERRE, [h - q1[1], r - q0[1], 0, 0]);
        }
        M.cache(p0[0], p1[0], (p0[1] + p1[1]) / 2 - H(p0[0]), 0, -w, w);
      }
      c.ga = pt(-c.o, c.R + e); c.gb = pt(c.o, c.R + e); c.ys = pt(c.o, c.R)[1];
      /* le mur, un doigt derrière les claveaux qui dépassent : on ne voit pas de jour entre eux */
      c.wa = pt(-c.o * 0.98, c.R + e - 0.14); c.wb = pt(c.o * 0.98, c.R + e - 0.14); c.ia = pt(-c.o * 0.98, c.R + 0.04); c.ib = pt(c.o * 0.98, c.R + 0.04);
      [1, -1].forEach(function (g) {
        var d = g * w; function q(A, B, C, D) { var f = [A, B, C, D].map(function (p) { return [p[0], p[1], d]; }), so = [A, B, C, D].map(function (p) { return max(0, H(p[0]) - 0.3 - p[1]); }); if (g < 0) { f.reverse(); so.reverse(); } M.face(f[0], f[1], f[2], f[3], PIERRE, so); }
        q([c.a, c.ys], c.ia, c.wa, c.ga); q(c.ib, [c.b, c.ys], c.gb, c.wb);
      });
    });
    /* de part et d’autre : murs des rampes, jusque sous le sol ; bas(t) : un mètre sous le terrain */
    function sousSol(t, d) { return min(H(t) - 1.2, base(t, d) - 1.0); }
    function flanc(t0, t1, y0a, y0b, y1a, y1b) {
      [1, -1].forEach(function (g) {
        var d = g * w, a = y0a === null ? sousSol(t0, d) : y0a, b = y0b === null ? sousSol(t1, d) : y0b, A0 = [t0, a, d], B0 = [t1, b, d], C0 = [t1, y1b, d], D0 = [t0, y1a, d], u = H(t0) - 0.3, v = H(t1) - 0.3;
        if (g > 0) M.face(A0, B0, C0, D0, PIERRE, [min(11, u - a), min(11, v - b), v - y1b, u - y1a]); else M.face(B0, A0, D0, C0, PIERRE, [min(11, v - b), min(11, u - a), u - y1a, v - y1b]);
      });
    }
    q = suite(0, F[0].ga[0], 3.4); for (i = 0; i + 1 < q.length; i++) flanc(q[i], q[i + 1], null, null, H(q[i]) - 0.3, H(q[i + 1]) - 0.3);
    flanc(F[0].ga[0], F[0].a, null, null, F[0].ga[1], F[0].ys);
    k = F[F.length - 1]; flanc(k.b, k.gb[0], null, null, k.ys, k.gb[1]); if (P.L - k.gb[0] > 0.3) flanc(k.gb[0], P.L, null, null, H(k.gb[0]) - 0.3, H(P.L) - 0.3);
    /* face des culées, sous les arcs, et bouts du remblai */
    y = min(sousSol(F[0].a, w), sousSol(F[0].a, -w)); M.boite(F[0].a - 1, F[0].a, y, F[0].ys, -w, w, PIERRE, 'b', 3); M.cache(0, F[0].a, -14, 0, -w, w);
    y = min(sousSol(k.b, w), sousSol(k.b, -w)); M.boite(k.b, k.b + 1, y, k.ys, -w, w, PIERRE, 'a', 3); M.cache(k.b, P.L, -14, 0, -w, w);
    M.bout(0, [[w, 0], [w / 2, 0], [0, 0.01], [-w / 2, 0], [-w, 0]], 2.5, PIERRE, plie); M.bout(P.L, [[w, 0], [w / 2, 0], [0, 0.01], [-w / 2, 0], [-w, 0]], 2.5, PIERRE, plie);
    /* piles : fût, sommier, socle, becs couverts d’un chaperon */
    P.piles.forEach(function (x, i) {
      var g = F[i], f = F[i + 1], a = x - A.pile / 2, b = x + A.pile / 2, y0 = min(base(x, 0), base(x, w + 2), base(x, -w - 2)) - 1.2, r = H(x) - 0.3;
      M.boite(a, b, y0, g.ys, -w, w, PIERRE, 'a', r - g.ys); M.boite(a, b, y0, f.ys, -w, w, PIERRE, 'b', r - f.ys);
      M.face([a, y0, w], [b, y0, w], [b, f.ys, w], [a, g.ys, w], PIERRE, [r - y0, r - y0, r - f.ys, r - g.ys]); M.face([b, y0, -w], [a, y0, -w], [a, g.ys, -w], [b, f.ys, -w], PIERRE, [r - y0, r - y0, r - g.ys, r - f.ys]);
      M.face([a, g.ys, w], [b, f.ys, w], [f.ga[0], f.ga[1], w], [g.gb[0], g.gb[1], w], PIERRE, [r - g.ys, r - f.ys, r - f.ga[1], r - g.gb[1]]); M.face([b, f.ys, -w], [a, g.ys, -w], [g.gb[0], g.gb[1], -w], [f.ga[0], f.ga[1], -w], PIERRE, [r - f.ys, r - g.ys, r - g.gb[1], r - f.ga[1]]);
      M.face([g.gb[0], g.gb[1], w], [f.ga[0], f.ga[1], w], [f.ga[0], r, w], [g.gb[0], r, w], PIERRE, [r - g.gb[1], r - f.ga[1], 0, 0]); M.face([f.ga[0], f.ga[1], -w], [g.gb[0], g.gb[1], -w], [g.gb[0], r, -w], [f.ga[0], r, -w], PIERRE, [r - f.ga[1], r - g.gb[1], 0, 0]);
      M.cache(a, b, -14, 0, -w, w);
      [0, 1].forEach(function (c) {
        var S = c ? 1 : -1, l = B[c][0], hb = H(x) - B[c][1], hh = H(x) - B[c][2], z = [[-1, 0], [-0.93, 0.34], [-0.62, 0.72], [0, 1], [0.62, 0.72], [0.93, 0.34], [1, 0]], j, p, q, so = 0.4, tour = [0];
        for (j = 1; j < z.length; j++) { p = (z[j][0] - z[j - 1][0]) * A.pile / 2; q = (z[j][1] - z[j - 1][1]) * l; tour.push(tour[j - 1] + sqrt(p * p + q * q)); }
        var pe = sqrt((hh - hb) * (hh - hb) + l * l * 0.6);
        for (j = 0; j + 1 < z.length; j++) {
          p = z[j]; q = z[j + 1]; k = tour[j]; t = tour[j + 1]; if (c === 0) { r = p; p = q; q = r; r = k; k = t; t = r; }
          M.face([x + p[0] * A.pile / 2, y0, S * (w + p[1] * l)], [x + q[0] * A.pile / 2, y0, S * (w + q[1] * l)], [x + q[0] * A.pile / 2, hb, S * (w + q[1] * l)], [x + p[0] * A.pile / 2, hb, S * (w + p[1] * l)], PIERRE, [hb - y0, hb - y0, 0.1, 0.1], [k, P.y1 - y0, t, P.y1 - y0, t, P.y1 - hb, k, P.y1 - hb]);
          M.face([x + p[0] * A.pile / 2 * 1.06, hb, S * (w + p[1] * l * 1.03)], [x + q[0] * A.pile / 2 * 1.06, hb, S * (w + q[1] * l * 1.03)], [x + q[0] * 0.12, hh, S * w], [x + p[0] * 0.12, hh, S * w], TAILLE, so, [k, 0.06, t, 0.06, (k + t) / 2 + (t - k) * 0.06, -pe, (k + t) / 2 - (t - k) * 0.06, -pe]);
        }
        M.cache(x - 1.2, x + 1.2, -14, -B[c][1], c ? w : -w - l * 0.8, c ? w + l * 0.8 : -w);
      });
    });
    /* cordon, parapets et leur couronnement, chaussée */
    r = A.parapet;
    M.bande([[w - 0.02, -0.32, 0], [w + 0.13, -0.27, 0], [w + 0.13, -0.09, 0], [w + 0.02, -0.05, 0]], long, TAILLE); M.bande([[-w - 0.02, -0.05, 0], [-w - 0.13, -0.09, 0], [-w - 0.13, -0.27, 0], [-w + 0.02, -0.32, 0]], long, TAILLE);
    [1, -1].forEach(function (g) {
      var a = g * w, b = g * (w - 0.34), f = [[a + g * 0.0, -0.06, 0.5], [a, r - 0.11, 0], [a + g * 0.05, r - 0.10, 12, TAILLE], [a + g * 0.05, r, 0, TAILLE], [b - g * 0.05, r, 12, TAILLE], [b - g * 0.05, r - 0.10, 0, TAILLE], [b, r - 0.11, 12, TAILLE], [b, -0.55, 0.6]];
      if (g < 0) f.reverse(); if (g < 0) f = f.map(function (x, i) { return [x[0], x[1], x[2], i ? f[i - 1][3] : undefined]; });
      M.bande(f, long, PIERRE); M.cache(0, P.L, -0.3, r, min(a, b), max(a, b));
    });
    /* un léger bombé, mais jamais au-dessus de la droite que suit la physique : les traces de pneus s’y enfonceraient */
    M.bande([[w - 0.30, -0.015], [w * 0.4, 0], [-w * 0.4, 0], [-w + 0.30, -0.015]], pas(P.L, 8), POUDRE, plie);
  }

  /* ---- le pont routier : cinq poutres sous une dalle, piles-voiles en biais, corniches, trottoir de droite, garde-corps ---- */
  function poutres(P, M, base, plie) {
    var w = P.w, H = P.haut, Q = POUTRE, L = P.L, long = suite(0, L, 11.7), lp = suite(P.culees[0] - 0.9, P.culees[1] + 0.9, 11.5), i, k, d, D = Q.dalle, b = D + Q.haut, x, y, h, bi = P.biais, n = Q.n, large = w > 6, dp = [], e;
    for (i = 0; i < n; i++) dp.push((i - (n - 1) / 2) * min(Q.ecart, (2 * w - 2.6) / max(1, n - 1)));
    /* dalle : dessous entre les poutres, encorbellements */
    var bordsD = [-w + 0.1].concat(dp, [w - 0.1]); for (i = 0; i + 1 < bordsD.length; i++) M.bande([[bordsD[i], -D + (i ? 0 : 0.08), i ? 3 : 0.2], [bordsD[i + 1], -D + (i + 2 < bordsD.length ? 0 : 0.08), i + 2 < bordsD.length ? 3 : 0.2]], lp, BETON);
    M.cache(0, L, -D, 0, -w, w);
    /* poutres en I : âme, talon à pans coupés */
    dp.forEach(function (d) {
      var bord = abs(d) > w - 3 ? 0.4 : 3; e = [[d - 0.62, -D + 0.01], [d - 0.62, -D - 0.10], [d - 0.12, -D - 0.26], [d - 0.12, -b + 0.52], [d - 0.36, -b + 0.30], [d - 0.36, -b], [d + 0.36, -b], [d + 0.36, -b + 0.30], [d + 0.12, -b + 0.52], [d + 0.12, -D - 0.26], [d + 0.62, -D - 0.10], [d + 0.62, -D + 0.01]];
      M.bande(e.map(function (p) { return [p[0], p[1], bord - D - p[1]]; }), lp, BETON); M.cache(lp[0], lp[lp.length - 1], -b, -D, d - 0.16, d + 0.16); M.cache(lp[0], lp[lp.length - 1], -b, -b + 0.35, d - 0.36, d + 0.36);
    });
    /* entretoises : au droit des appuis et tous les douze mètres */
    x = [P.culees[0] - 0.3].concat(P.piles, [P.culees[1] + 0.3]);
    for (i = 0; i + 1 < x.length; i++) suite(x[i], x[i + 1], 12.4).forEach(function (t, j, S) {
      if (j === S.length - 1 && i + 2 < x.length) return; var appui = j === 0 || j === S.length - 1, a, ep = appui ? 0.28 : 0.13, bas = appui ? 0.32 : 0.62;
      for (a = 0; a + 1 < dp.length; a++) { M.boite(t - ep, t + ep, H(t) - b + bas, H(t) - D, dp[a] + 0.12, dp[a + 1] - 0.12, BETON, 'abs', appui ? 0 : 3, bi); M.cache(t - ep, t + ep, -b + bas, -D, dp[a], dp[a + 1]); }
    });
    /* piles : un voile en biais aux bouts arrondis, un peu évasé vers le haut ; dessus, les bossages d’appui */
    P.piles.forEach(function (t0) {
      var g = -w - Q.becs[0], r = w + Q.becs[1], q = Q.pile / 2, ha = H(t0) - b - 0.22, y0 = min(base(t0, 0), base(t0, g), base(t0, r)) - 1.4, T = [], j, a, f, z, lv = [[y0, 1.16], [y0 + 1.75, 1.16], [y0 + 1.95, 1.0], [ha - 1.3, 1.0], [ha - 0.45, 1.14], [ha, 1.14]], per = 0;
      function c(p, s, y) { var dd = p[1] < 0 ? g + q + (p[1] + 1) * q * s : r - q + (p[1] - 1) * q * s; return [t0 + p[0] * q * s + bi * dd, y, dd]; }
      /* contour, dans le sens direct vu de dessus avec t à droite et d vers le bas : bout droit, bout gauche ; p[1] : ∓1 au départ du bout, ∓2 à la pointe */
      [[1, 1], [0.87, 1.5], [0.5, 1.87], [0, 2], [-0.5, 1.87], [-0.87, 1.5], [-1, 1], [-1, -1], [-0.87, -1.5], [-0.5, -1.87], [0, -2], [0.5, -1.87], [0.87, -1.5], [1, -1], [1, 1]].forEach(function (p) { T.push(p); });
      for (j = 0; j + 1 < T.length; j++) {
        a = c(T[j], 1, 0); f = c(T[j + 1], 1, 0); z = sqrt((a[0] - f[0]) * (a[0] - f[0]) + (a[2] - f[2]) * (a[2] - f[2]));
        for (k = 0; k + 1 < lv.length; k++) M.face(c(T[j + 1], lv[k][1], lv[k][0]), c(T[j], lv[k][1], lv[k][0]), c(T[j], lv[k + 1][1], lv[k + 1][0]), c(T[j + 1], lv[k + 1][1], lv[k + 1][0]), BETON, [ha - lv[k][0], ha - lv[k][0], ha - lv[k + 1][0], ha - lv[k + 1][0]], [per + z, P.y1 - lv[k][0], per, P.y1 - lv[k][0], per, P.y1 - lv[k + 1][0], per + z, P.y1 - lv[k + 1][0]]);
        if (j > 0 && j + 2 < T.length) M.tri(c(T[0], 1.14, ha), c(T[j + 1], 1.14, ha), c(T[j], 1.14, ha), BETON, 0.3);
        per += z;
      }
      dp.forEach(function (d) { M.boite(t0 - 0.38, t0 + 0.38, ha - 0.01, ha + 0.24, d - 0.34, d + 0.34, BETON, 'abgd', 2, bi); });
      M.cache(t0 + min(bi * g, bi * r) * 0.3 - q, t0 + max(bi * g, bi * r) * 0.3 + q, -14, -b - 0.22, g, r);
    });
    /* culées : sommier, mur garde-grève, murs en retour */
    [[P.culees[0], -1, 0], [P.culees[1], 1, L]].forEach(function (c) {
      var t = c[0], S = c[1], f = S < 0 ? 'b' : 'a', hs = H(t) - b - 0.22, y0 = min(base(t, 0), base(t, w), base(t, -w), base(t - S * 2, 0)) - 1.6;
      M.boite(min(t, t + S * 1.3), max(t, t + S * 1.3), y0, hs, -w, w, BETON, f + 'h', 0, 0); M.boite(min(t + S * 1.3, t + S * 1.8), max(t + S * 1.3, t + S * 1.8), hs, H(t) - D, -w, w, BETON, f, 0.2, 0); M.cache(min(t + S * 1.3, c[2]), max(t + S * 1.3, c[2]), -14, 0, -w, w); M.cache(min(t, t + S * 1.3), max(t, t + S * 1.3), -14, -b - 0.22, -w, w);
      dp.forEach(function (d) { M.boite(t + S * 0.55 - 0.3, t + S * 0.55 + 0.3, hs - 0.01, hs + 0.24, d - 0.3, d + 0.3, BETON, 'gd' + f, 2, 0); });
      [-1, 1].forEach(function (g) { var a = g * w, z = min(base(t + S * 1.8, a), base(t, a)) - 1.6; M.boite(min(t, t + S * 4.2), max(t, t + S * 4.2), z, H(t) - 0.75, min(a, a - g * 0.3), max(a, a - g * 0.3), BETON, g > 0 ? 'd' + f : 'g' + f, 0.3, 0); });
    });
    /* corniches : un panneau clair, sa goutte d’eau dessous */
    [1, -1].forEach(function (g) {
      var a = g * w, f = [[a - g * 0.16, -0.72, 1], [a + g * 0.02, -0.74, 0.9], [a + g * 0.09, 0.20, 0], [a - g * 0.10, 0.24, 12], [a - g * 0.10, 0.16, 12]];
      if (g < 0) f.reverse(); M.bande(f, long, CLAIR); f = [[a - g * 0.16, -0.72, 1], [a - g * 0.12, -D + 0.1, 0.2]]; if (g > 0) f.reverse(); M.bande(f, long, CLAIR);
      M.cache(0, L, -0.72, 0.2, min(a, a - g * 0.16), max(a, a - g * 0.16));
    });
    /* dessus, de droite à gauche : bande de rive, trottoir, voie de droite, séparateur, chaussée à deux voies, trottoir de service (mesuré sur la photo) */
    var j1 = large ? w - 1.55 : w - 0.3, j2 = large ? w - 4.75 : j1, j3 = large ? 1.25 : j1, j4 = large ? -0.10 : j1, j5 = large ? -7.45 : -w + 0.3, mo = POUTRE.bordure, v = [[w - 0.10, mo, 12, CLAIR], [j2, mo, 12, CLAIR], [j2, 0, 12, CLAIR], [j3, 0, 12, GOUDRON], [j3, mo, 12, CLAIR], [j4, mo, 12, CLAIR], [j4, 0, 12, CLAIR], [j5, 0, 12, GOUDRON], [j5, mo, 12, CLAIR], [-w + 0.10, mo, 12, CLAIR]];
    if (!large) v = [[w - 0.1, mo, 12, CLAIR], [j1, mo, 12, CLAIR], [j1, 0, 12, CLAIR], [j5, 0, 12, GOUDRON], [j5, mo, 12, CLAIR], [-w + 0.1, mo, 12, CLAIR]];
    M.bande(v, pas(L, 12), GOUDRON, plie); M.bout(0, v, 0.8, CLAIR, plie); M.bout(L, v, 0.8, CLAIR, plie);
    /* garde-corps : montants et lisses ; glissière entre la route et le trottoir */
    function rampe(d, h, pas, lisses, y) {
      var t, k, m = 0.028, l = suite(0, L, 32); y = y === undefined ? -0.1 : y;
      for (t = pas / 2; t < L; t += pas) M.boite(t - m, t + m, H(t) + y, H(t) + h, d - 0.02, d + 0.02, METAL, 'abgd', 12, 0);
      for (k = 0; k < lisses.length; k++) M.bande([[d - 0.035, lisses[k][0], 12], [d + 0.035, lisses[k][0], 12], [d + 0.035, lisses[k][1], 12], [d - 0.035, lisses[k][1], 12], [d - 0.035, lisses[k][0], 12]], l, METAL);
    }
    rampe(-w + 0.12, 1.26, 3.2, [[1.20, 1.27], [0.92, 0.95], [0.64, 0.67], [0.36, 0.39]]); if (large) { rampe(j1, 1.26, 3.2, [[1.20, 1.27], [0.92, 0.95], [0.64, 0.67], [0.36, 0.39]]); rampe(j2 - 0.12, 0.95, 5.35, [[0.62, 0.92]], 0); }
    /* gargouilles : au pied des caniveaux, de courts tuyaux sous la dalle */
    for (i = 10; i < L - 8; i += 18) [j5 + 0.25, large ? j2 - 0.45 : w - 0.6].forEach(function (d) { M.boite(i - 0.06, i + 0.06, H(i) - 0.62, H(i) - D + 0.02, d - 0.06, d + 0.06, METAL, 'abgds', 12, 0); });
  }

  /* ================================================================== 3. la lumière du ciel, sommet par sommet */
  var RAYONS = (function () { var r = [], i, n = 40, z, a, q; for (i = 0; i < n; i++) { z = sqrt(1 - (i + 0.5) / n); a = i * 2.39996; q = sqrt(1 - z * z); r.push(q * cos(a), q * sin(a), z); } return r; })();
  /* rend, par sommet, la part de lumière diffuse (0..1) et la part de grève ensoleillée en vue (0..1) */
  function eclairer(P, M, lit) {
    var n = M.n, C = new Float32Array(n * 2), i, k, j, a, b, c, ta, tb, tc, ba, bb, bc, l, rx, ry, rz, x, y, z, B = M.boites, nb = B.length, F = new Float32Array(nb * 6), V = new Int32Array(nb), nv, t0, t1, u, v, q, s, g, bouche, vu = {}, cle, sol = -lit, vx = 1e9;
    /* les grands volumes d’abord : un rayon arrêté s’arrête vite */
    B.sort(function (p, q) { return (q[1] - q[0]) * (q[5] - q[4]) - (p[1] - p[0]) * (p[5] - p[4]); });
    for (i = 0; i < nb; i++) for (k = 0; k < 6; k++) F[i * 6 + k] = B[i][k];
    for (i = 0; i < n; i++) {
      a = M.nor[i * 3]; b = M.nor[i * 3 + 1]; c = M.nor[i * 3 + 2]; x = M.pos[i * 3] + a * 0.05; y = M.pos[i * 3 + 1] - P.haut(M.pos[i * 3]) + b * 0.05; z = M.pos[i * 3 + 2] + c * 0.05;
      cle = Math.round(x * 5) + ' ' + Math.round(y * 15) + ' ' + Math.round(z * 15) + ' ' + Math.round(a * 4) + ' ' + Math.round(b * 4) + ' ' + Math.round(c * 4); if ((j = vu[cle]) !== undefined) { C[i * 2] = C[j * 2]; C[i * 2 + 1] = C[j * 2 + 1]; continue; }
      vu[cle] = i;
      if (abs(x - vx) > 0.6) { vx = x; for (j = nv = 0; j < nb; j++) if (F[j * 6] < x + 17 && F[j * 6 + 1] > x - 17) V[nv++] = j * 6; }
      if (abs(b) < 0.9) { l = sqrt(a * a + c * c); ta = -c / l; tb = 0; tc = a / l; } else { l = sqrt(b * b + c * c); ta = 0; tb = c / l; tc = -b / l; }
      ba = b * tc - c * tb; bb = c * ta - a * tc; bc = a * tb - b * ta; s = g = 0;
      for (k = 0; k < RAYONS.length; k += 3) {
        rx = ta * RAYONS[k] + ba * RAYONS[k + 1] + a * RAYONS[k + 2]; ry = tb * RAYONS[k] + bb * RAYONS[k + 1] + b * RAYONS[k + 2]; rz = tc * RAYONS[k] + bc * RAYONS[k + 1] + c * RAYONS[k + 2]; bouche = false;
        if (abs(rx) < 1e-6) rx = 1e-6; if (abs(ry) < 1e-6) ry = 1e-6; if (abs(rz) < 1e-6) rz = 1e-6;
        for (l = 0; l < nv; l++) {
          j = V[l]; t0 = 0; t1 = 90;
          u = (F[j + 4] - z) / rz; v = (F[j + 5] - z) / rz; if (u > v) { q = u; u = v; v = q; } if (u > t0) t0 = u; if (v < t1) t1 = v; if (t0 >= t1) continue;
          u = (F[j + 2] - y) / ry; v = (F[j + 3] - y) / ry; if (u > v) { q = u; u = v; v = q; } if (u > t0) t0 = u; if (v < t1) t1 = v; if (t0 >= t1) continue;
          u = (F[j] - x) / rx; v = (F[j + 1] - x) / rx; if (u > v) { q = u; u = v; v = q; } if (u > t0) t0 = u; if (v < t1) t1 = v; if (t0 < t1) { bouche = true; break; }
        }
        if (bouche) s += 0.13;
        else if (ry > 0) s += 1;
        /* un rayon qui descend touche la grève : sombre sous le pont, claire dehors */
        else { u = (sol - y) / ry; q = abs(z + rz * u) - P.w; v = x + rx * u; q = v < 0 || v > P.L ? 0.6 : min(1, max(0, (q + 2) / 7)); g += q; s += 0.32 + 0.60 * q; }
      }
      C[i * 2] = 0.10 + 0.90 * s * 3 / RAYONS.length; C[i * 2 + 1] = g * 3 / RAYONS.length;
    }
    return C;
  }

  /* ================================================================== 4. les nuanceurs : la matière, dans un matériau du moteur que le décor habille */
  var SOMMET_T = ['attribute vec2 aU;', 'attribute vec4 aM;', 'varying vec2 vPu;', 'varying vec4 vPm;', 'varying vec3 vPn;', 'uniform vec4 uPontA;', 'uniform vec4 uPontD;', 'uniform vec3 uLumDir;', 'uniform float uPontC2;', '#ifdef MIROIR', 'attribute float aR;', 'varying vec3 vPr;', '#endif', '#ifdef Q_FINE', 'uniform mat4 uFineM;', 'varying vec3 vFine;', '#endif'].join('\n');
  /* loin de la carte d’ombres proche, le tablier s’ombre lui-même : le rayon vers le soleil traverse-t-il la dalle ? */
  var SOMMET_F = [
    '{ vJour.y = vPm.y; float lo = dot( position.xz, uPontA.xy ), la = dot( position.xz, uPontA.zw ), dh = uPontD.z + lo * uPontD.w - 0.22 - position.y; vec2 k = vec2( dot( uLumDir.xz, uPontA.xy ), dot( uLumDir.xz, uPontA.zw ) ) / max( uLumDir.y, 0.03 );',
    '  vec3 pg = vBrumeRel + uOeil; float nu = mOmbreNuages( vec3( pg.x + uCarre.x, pg.y, pg.z + uCarre.y ) ); vPm.w *= max( uLumDir.y, 0.0 ) * nu * textureLod( uBal, ( pg.xz + normal.xz * 9.0 ) * uRelU.w, 0.0 ).r;',
    '#ifdef MIROIR',
    '  vPr = vec3( vec2( lo, la ) + k * ( position.y - uPontC2 ), aR * 0.25 * nu );',
    '#endif',
    '#ifdef Q_FINE',
    '  vFine = ( uFineM * vec4( vBrumeRel, 1.0 ) ).xyz;',
    '#endif',
    '  if ( dh > 0.04 ) { vec2 q = vec2( lo, la ) + k * dh; vJour.x *= 1.0 - smoothstep( - 0.35, 0.35, min( min( q.x, uPontD.x - q.x ), uPontD.y - abs( q.y ) ) ); } }'
  ].join('\n');
  var POINT_T = [
    'varying vec2 vPu;', 'varying vec4 vPm;', 'varying vec3 vPn;', 'uniform vec4 uPontD;', 'uniform vec4 uPontC;', 'uniform vec4 uPontE;', 'uniform vec3 uLumCoul;', '#ifdef MIROIR', 'varying vec3 vPr;', 'uniform sampler2D uReseau;', 'uniform float uEauT;', '#endif', 'GMATIERE',
    '#ifdef Q_COUCHES', 'uniform sampler2D uBruit;', '#endif',
    'float pCreux;',
    'float pTrait( const in float x, const in float l, const in float f ) { return ( 1.0 - smoothstep( l, l + f, abs( x ) ) ) * min( 1.0, 2.0 * l / f + 0.25 ); }',
    'float pHas( const in vec2 p ) { return fract( sin( dot( p, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ); }',
    'vec4 pBruit( const in vec2 u ) {', '#ifdef Q_COUCHES', '  return texture2D( uBruit, u );', '#else', '  return vec4( 0.5 );', '#endif', '}',
    /* le ciel qui manque sous les machines, comme sur le sol (qMachine, dans quad-decor.js) */
    'uniform vec4 uCorps[ 6 ];', 'uniform vec4 uCorpsD[ 6 ];', 'uniform vec4 uCorpsP[ 6 ];', '#ifdef Q_FINE', 'varying vec3 vFine;', '#endif',
    'float pContact( const in vec3 p ) {',
    '  float o = 1.0; for ( int k = 0; k < 6; k ++ ) { vec4 C = uCorps[ k ], D = uCorpsD[ k ]; vec2 d = p.xz - C.xz; float hc = C.y - p.y; if ( C.w < 0.5 || hc < - 0.6 || dot( d, d ) > 9.0 ) continue;',
    '    float hw = max( 0.0, hc + dot( uCorpsP[ k ].xy, d ) ), e; d = abs( vec2( d.x * D.x + d.y * D.y, d.y * D.x - d.x * D.y ) );',
    '    e = length( max( abs( d - mix( vec2( 0.79, 0.64 ), vec2( 0.83, 0.74 ), step( 0.72, D.z ) ) * D.zw ) - vec2( 0.09, 0.10 ), 0.0 ) ); o *= 1.0 - 0.85 * uCorpsP[ k ].z * exp( - e * 4.0 ) / ( 1.0 + 30.0 * hw * hw );',
    '    d -= D.zw * 0.72; o *= 1.0 - 0.72 * ( 1.0 - smoothstep( - 0.30, 0.62, length( max( d, 0.0 ) ) + min( max( d.x, d.y ), 0.0 ) ) ) / ( 1.0 + 1.6 * hc * max( hc, 0.0 ) ); }',
    '  return o;', '}'
  ].join('\n');
  /* l’ombre fine des machines, lue comme sur le sol : la carte garde une profondeur que la lecture du moteur ne connaît pas (voir creerOmbres, dans quad-decor.js) ; sans cela, rien n’avait d’ombre sur un pont */
  var FINE_F = '#ifdef Q_FINE\n  if ( all( greaterThan( vFine.xy, uFineR.xy ) ) && all( lessThan( vFine.xy, uFineR.zw ) ) ) reflectedLight.directDiffuse *= qCarte( uFine, vFine, uFineP.xy, true );\n#endif\n';
  /* le soleil que la rivière renvoie sous le pont : un filet de lumière qui ondule ; les rides le serrent et le desserrent, il s’étale avec la distance */
  var MOIRE = [
    '  if ( vPr.z > 0.002 ) {',
    '    vec2 q = vPr.xy; float t = uEauT, a = texture2D( uReseau, q / 3.7 + vec2( 0.031, 0.017 ) * t, 0.6 ).r, b = texture2D( uReseau, vec2( - q.y, q.x ) / 2.9 - vec2( 0.027, - 0.036 ) * t, 0.6 ).r;',
    '    irradiance += uLumCoul * vPr.z * ( 0.25 + 10.0 * a * b + 0.6 * ( a + b ) );',
    '  }'
  ].join('\n');
  var POINT_C = [
    'int ma = int( vPm.x + 0.5 ); vec2 u = vPu, u0 = dFdx( vPu ), u1 = dFdy( vPu ); float dist = length( vBrumeRel ), ciel = vPm.y, sous = vPm.z, fu = length( vec2( u0.x, u1.x ) ) + 1e-4, fv = length( vec2( u0.y, u1.y ) ) + 1e-4;',
    'vec3 P0 = dFdx( vBrumeRel ), P1 = dFdy( vBrumeRel ); float dt = u0.x * u1.y - u0.y * u1.x; dt = abs( dt ) < 1e-12 ? 1e-12 : dt; vec3 T = ( P0 * u1.y - P1 * u0.y ) / dt, B = ( P1 * u0.x - P0 * u1.x ) / dt, np = normalize( vPn );',
    'float loin = ma > 1 && ma < 5 ? smoothstep( 5.0, 30.0, dist ) + smoothstep( 45.0, 140.0, dist ) - ( 1.0 - smoothstep( 1.4, 4.5, dist ) ) : - ( 1.0 - smoothstep( 1.4, 4.5, dist ) ); vec4 br = pBruit( u * 0.093 ), bf = pBruit( u * vec2( 0.61, 0.021 ) + 0.31 ), bg = pBruit( u * 0.41 + 0.17 );',
    'vec3 alb; pCreux = 1.0; vec2 pente = vec2( 0.0 ); float dehors = smoothstep( 0.30, 0.85, ciel );',
    '#ifdef Q_COUCHES',
    'int ch = int( ( ma == 0 ? uPontC.x : ma == 1 ? uPontC.y : ma == 4 ? uPontC.w : uPontC.z ) + 0.5 ); QMatiere m; m.c = vec3( 1.0 ); m.h = 0.5; m.s = vec2( 0.0 ); m.r = 0.9; m.a = 1.0; if ( ma != 5 ) { float ec = ma == 2 || ma == 6 ? 0.8 : 1.0; qMatiere( ch, u * ec, u0 * ec, u1 * ec, br.x, loin, m ); }',
    '#else',
    'struct PM { vec3 c; float h; vec2 s; float a; } m; m.c = vec3( 1.0 ); m.h = 0.5; m.s = vec2( 0.0 ); m.a = 1.0;',
    '#endif',
    /* moellons, liés au mortier */
    'if ( ma == 0 ) { alb = vec3( 0.355, 0.325, 0.268 ) * mix( vec3( 1.0 ), m.c, 0.85 ) * ( 0.90 + 0.20 * br.y ) * ( 0.88 + 0.24 * bg.z ); pente = m.s * 0.95; pCreux = 0.25 + 0.75 * m.a; }',
    /* pierre de taille : assises de quarante-deux centimètres, joints croisés ; u.x suit l’assise */
    'else if ( ma == 1 ) {',
    '  float as = floor( u.y / 0.42 ), x = u.x / 0.95 + 0.5 * mod( as, 2.0 ) + 0.13 * pHas( vec2( as, 3.0 ) ), bl = floor( x ); vec2 q = vec2( ( x - bl - 0.5 ) * 0.95, u.y - ( as + 0.5 ) * 0.42 ), e = vec2( 0.475, 0.21 ) - abs( q );',
    '  float pres = ( 1.0 - smoothstep( 0.05, 0.16, fv ) ), jo = max( pTrait( e.y, 0.004 + 0.006 * bg.z, fv ), pTrait( e.x, 0.003 + 0.006 * bg.y, fu ) ) * pres, id = pHas( vec2( bl, as ) );',
    '  alb = vec3( 0.405, 0.378, 0.318 ) * mix( vec3( 1.0 ), m.c, 0.75 ) * ( 0.80 + 0.36 * mix( 0.5, id, pres ) ) * ( 0.90 + 0.20 * br.y ); alb = mix( alb, alb * vec3( 1.06, 0.98, 0.86 ), fract( id * 7.3 ) * 0.7 ); alb = mix( alb, vec3( 0.250, 0.232, 0.195 ), 0.62 * jo ); pCreux = mix( 0.45 + 0.55 * m.a, 0.62, jo );',
    '  vec2 ar = ( 1.0 - smoothstep( vec2( 0.0 ), vec2( 0.045 ), e ) ) * sign( q ) * pres; pente = m.s * 0.55 - ar * 0.40 * ( 1.0 - smoothstep( 0.004, 0.03, fv ) );',
    '}',
    /* béton de structure : planches du coffrage, reprises de coulage, trous des tiges, bullage */
    'else if ( ma == 2 ) {',
    '  float pl = floor( u.y / 0.115 ), pr = 1.0 - smoothstep( 0.012, 0.05, fv ), re = pTrait( ( fract( u.x / 2.45 ) - 0.5 ) * 2.45, 0.004, fu ) * ( 1.0 - smoothstep( 0.03, 0.10, fu ) );',
    '  alb = vec3( 0.345, 0.332, 0.300 ) * mix( vec3( 1.0 ), m.c, 0.42 ) * ( 0.82 + 0.36 * br.w ) * ( 0.95 + 0.10 * bg.x ) * ( 1.0 + 0.10 * ( pHas( vec2( pl, floor( u.x / 2.45 + 0.5 ) ) ) - 0.5 ) * pr );',
    '  vec2 ti = ( fract( u / vec2( 1.225, 0.92 ) ) - 0.5 ) * vec2( 1.225, 0.92 ); float tr = ( 1.0 - smoothstep( 0.018, 0.018 + max( 0.006, fu ), length( ti ) ) ) * ( 1.0 - smoothstep( 0.010, 0.03, fu ) ), pj = pTrait( ( fract( u.y / 0.115 ) - 0.5 ) * 0.115 - 0.0575, 0.0012, fv ) * pr;',
    '  alb *= ( 1.0 - 0.42 * re ) * ( 1.0 - 0.60 * tr ) * ( 1.0 - 0.16 * pj ); pente = m.s * 0.5; pCreux = 1.0 - 0.5 * tr;',
    '}',
    /* chaussée : u.x le long, u.y en travers ; lignes, joints de dilatation, traces de roues */
    'else if ( ma == 3 ) {',
    '  float us = smoothstep( 0.30, 0.75, bg.z ) * 0.35, l = max( pTrait( u.y - uPontE.x, 0.075, fv ), max( pTrait( u.y - uPontE.y, 0.09, fv ), pTrait( u.y - uPontE.z, 0.09, fv ) ) ) * ( 0.80 - us ), jl = u.x - uPontE.w * u.y, j = max( pTrait( jl - 4.1, 0.22, fu ), pTrait( jl - uPontD.x + 4.1, 0.22, fu ) );',
    '  alb = vec3( 0.178, 0.178, 0.172 ) * m.c * ( 0.90 + 0.20 * br.w ) * ( 1.0 - 0.10 * ( 0.5 + 0.5 * cos( ( u.y - uPontE.x ) * 3.40 ) ) ); alb = mix( alb, vec3( 0.56, 0.56, 0.53 ), l ); alb = mix( alb, vec3( 0.30, 0.30, 0.29 ), j * 0.8 ); alb *= 1.0 - 0.7 * pTrait( abs( jl - uPontD.x * 0.5 ) - uPontD.x * 0.5 + 4.1, 0.02, fu ); pente = m.s * 0.8 * ( 1.0 - l );',
    '}',
    /* vieille chaussée : le goudron sous la poussière et les graviers, deux traces plus nettes */
    'else if ( ma == 4 ) { float tr = ( 1.0 - smoothstep( 0.15, 0.55, abs( abs( u.y ) - 0.75 ) ) ), gr = smoothstep( 0.18, 0.80, br.w * 0.5 + bg.x * 0.40 + bg.z * 0.2 + 0.40 * smoothstep( 1.0, 2.2, abs( u.y ) ) - 0.28 * tr ); alb = mix( vec3( 0.232, 0.224, 0.204 ) * ( 0.88 + 0.24 * bg.x ) * mix( vec3( 1.0 ), m.c, 0.35 ), vec3( 0.315, 0.292, 0.240 ) * m.c, gr ); pente = m.s * gr; pCreux = mix( 1.0, 0.4 + 0.6 * m.a, gr ); }',
    'else if ( ma == 5 ) { alb = vec3( 0.265, 0.280, 0.275 ) * ( 0.85 + 0.30 * bg.x ); }',
    /* béton clair des corniches et des trottoirs : panneaux de deux mètres */
    'else { float jp = pTrait( ( fract( u.x / 2.0 ) - 0.5 ) * 2.0, 0.007, fu ) * ( 1.0 - smoothstep( 0.05, 0.16, fu ) ); alb = vec3( 0.440, 0.410, 0.345 ) * mix( vec3( 1.0 ), m.c, 0.38 ) * ( 0.86 + 0.28 * br.w ) * ( 1.0 - 0.55 * jp ); pente = m.s * 0.45; }',
    /* ce qui coule : noir de mousse sous les arêtes, blanc de calcaire sous les voûtes et la dalle */
    'if ( ma < 3 || ma == 6 ) {',
    '  float fi = ma < 2 ? smoothstep( 0.64, 0.94, bf.z * 0.55 + bf.x * 0.55 ) : smoothstep( 0.52, 0.86, bf.z * 0.55 + bf.x * 0.55 ), lg = 0.5 + 3.6 * bf.y * bf.y, co = fi * exp( - sous / lg ) * ( 1.0 - smoothstep( 9.0, 13.0, sous ) ) * ( ma == 6 ? 0.45 : ma < 2 ? 0.55 : 0.80 ); alb = mix( alb, vec3( 0.070, 0.068, 0.058 ) + alb * 0.18, co );',
    '  float ne = smoothstep( 0.60, 0.80, br.z * 0.45 + br.w * 0.60 ) * smoothstep( 0.0, 1.0, np.y * 0.5 + 0.55 ); alb *= 1.0 - ( ma < 2 ? 0.22 : 0.30 ) * ne;',
    '  if ( np.y < - 0.55 ) { float su = smoothstep( 0.66, 0.90, bg.y * 0.45 + br.x * 0.62 ); alb = mix( alb, vec3( 0.52, 0.50, 0.44 ) * ( 0.8 + 0.4 * bg.x ), su * 0.42 ); alb *= 1.0 - 0.38 * smoothstep( 0.55, 0.85, br.w * 0.6 + bg.z * 0.4 ); }',
    '}',
    /* le pied, dans l’eau ou près d’elle : mouillé, puis couvert de limon sec jusqu’à la dernière crue */
    'if ( ( ma == 0 || ma == 2 ) && abs( np.y ) < 0.6 ) { float he = uPontD.z - u.y - uPontC2 + ( bg.x - 0.5 ) * 0.25; alb = mix( alb, vec3( 0.40, 0.375, 0.315 ) * ( 0.85 + 0.3 * bg.y ), 0.55 * ( 1.0 - smoothstep( 0.5, 2.1, he + br.y - 0.5 ) ) ); alb *= mix( vec3( 0.42, 0.45, 0.38 ), vec3( 1.0 ), smoothstep( 0.02, 0.34, he ) ); }',
    'alb *= 1.0 - 0.36 * uReglage.y * dehors;',
    'np = normalize( np - ( T * pente.x + B * pente.y ) * ( 1.0 - 0.6 * clamp( loin, 0.0, 1.0 ) ) ); diffuseColor.rgb = max( alb, vec3( 0.004 ) );'
  ].join('\n');

  /* ================================================================== 5. l’ombre et le ciel du terrain */
  /* volumes d’ombre : [t0, t1, y0, y1, d0, d1], altitudes vraies ; seize au plus */
  function volumes(P, lit) {
    var w = P.w, H = P.haut, V = [], b, i, arc = P.genre === 'arcs', e = arc ? ARC.cle + 0.35 : POUTRE.dalle + POUTRE.haut, h = H(P.L / 2) - e;
    V.push([0, P.L, h, H(P.L / 2) + 0.5, -w, w]);
    P.piles.forEach(function (x) { b = arc ? [ARC.pile / 2 + 0.5, 0, 0] : [POUTRE.pile / 2, POUTRE.becs[0], POUTRE.becs[1]]; V.push([x - b[0], x + b[0], lit - 3, H(x) - e, -w - b[1], w + b[2]]); });
    if (arc) {
      V.push([0, P.culees[0], lit - 3, H(0) + 0.4, -w, w], [P.culees[1], P.L, lit - 3, H(P.L) + 0.4, -w, w]);
      /* les reins des arcs */
      b = [P.culees[0]].concat(P.piles, [P.culees[1]]); for (i = 0; i + 1 < b.length; i++) { V.push([b[i], b[i] + 3.4, h - ARC.fleche * 0.5, h, -w, w], [b[i + 1] - 3.4, b[i + 1], h - ARC.fleche * 0.5, h, -w, w]); }
    }
    return V.slice(0, 16);
  }
  /* la part de soleil que le pont retire au sol, écrite dans la carte d’ombres du terrain (rouge, bleu : relief seul ; vert, alpha : relief et bois ; on n’écrit que ces derniers) */
  function Ombre(P, base, V, lit) {
    var w = P.w, H = P.haut, me = { temoins: [], lignes: [0, 0] }, i0 = 0, j0 = 0, l = 0, h = 0, or = new Uint8Array(0), mi = new Uint8Array(0), orB = new Uint8Array(0), miB = new Uint8Array(0), fait = false, lx = 9, ly = 9, lz = 9, T = new Int32Array(400), nT = 0;
    me.intacte = function (d, L) { var k; if (!fait || abs(L.x - lx) + abs(L.y - ly) + abs(L.z - lz) > 0.05) return false; for (k = 0; k < nT; k += 2) if (d[T[k]] !== T[k + 1]) return false; return true; };
    /* z : la carte, n points de côté sur « cote » mètres ; L : vers le soleil */
    me.ecrire = function (z, n, cote, x0, z0, L) {
      var pas = cote / n, hz = sqrt(L.x * L.x + L.z * L.z) || 1e-6, Ly = max(L.y, 0.02), kt = L.x * P.ux + L.z * P.uz, kd = L.x * P.nx + L.z * P.nz, loin = min(170, (H(P.L / 2) + 0.6 - lit) / Ly * hz), a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9, c, i, j, k, q, x, y, t, d, g, r, som, top, ii, jj, vo, va, xo = i0, zo = j0, lo = l, ho = h, e, s0, s1, u, v, b, N = 0, dt0, dt1, dd0, dd1, w0;
      if (abs(kt) < 1e-5) kt = 1e-5; if (abs(kd) < 1e-5) kd = 1e-5;
      for (c = 0; c < 8; c++) { t = c & 1 ? P.L : 0; d = c & 2 ? w + 2 : -w - 2; q = c & 4 ? loin : 0; x = P.x1 - x0 + P.ux * t + P.nx * d - L.x / hz * q; y = P.z1 - z0 + P.uz * t + P.nz * d - L.z / hz * q; a0 = min(a0, x); a1 = max(a1, x); b0 = min(b0, y); b1 = max(b1, y); }
      i0 = max(0, floor(a0 / pas) - 1); j0 = max(0, floor(b0 / pas) - 1); l = max(0, min(n - 1, Math.ceil(a1 / pas) + 1) - i0 + 1); h = max(0, min(n - 1, Math.ceil(b1 / pas) + 1) - j0 + 1);
      q = or; or = orB; orB = q; q = mi; mi = miB; miB = q; if (or.length < l * h * 2) { or = new Uint8Array(l * h * 2 + 4096); mi = new Uint8Array(l * h * 2 + 4096); }
      /* hors du parallélogramme balayé par le tablier, rien à compter */
      dt0 = min(0, -kt / hz * loin) - 3; dt1 = P.L + max(0, -kt / hz * loin) + 3; dd0 = -w - 5 + min(0, -kd / hz * loin); dd1 = w + 5 + max(0, -kd / hz * loin); nT = 0; w0 = 0;
      for (j = 0; j < h; j++) for (i = 0; i < l; i++) {
        k = ((j + j0) * n + i + i0) * 4; q = (j * l + i) * 2; vo = z[k + 1]; va = z[k + 3];
        ii = i + i0 - xo; jj = j + j0 - zo; if (fait && ii >= 0 && jj >= 0 && ii < lo && jj < ho) { e = (jj * lo + ii) * 2; if (miB[e] === vo && miB[e + 1] === va) { vo = orB[e]; va = orB[e + 1]; } }
        or[q] = vo; or[q + 1] = va; x = (i + i0 + 0.5) * pas + x0 - P.x1; y = (j + j0 + 0.5) * pas + z0 - P.z1; t = x * P.ux + y * P.uz; d = x * P.nx + y * P.nz;
        if (t > dt0 && t < dt1 && d > dd0 && d < dd1) {
          g = base(t, d); som = 0; top = -1e9;
          for (e = 0; e < V.length; e++) {
            b = V[e]; s0 = 0; s1 = 400;
            u = (b[4] - d) / kd; v = (b[5] - d) / kd; if (u > v) { r = u; u = v; v = r; } if (u > s0) s0 = u; if (v < s1) s1 = v; if (s1 - s0 < -1.4) continue;
            u = (b[0] - t) / kt; v = (b[1] - t) / kt; if (u > v) { r = u; u = v; v = r; } if (u > s0) s0 = u; if (v < s1) s1 = v; if (s1 - s0 < -1.4) continue;
            u = (b[2] - g) / Ly; v = (b[3] - g) / Ly; r = b[3] - Ly * s0; if (u > s0) s0 = u; if (v < s1) s1 = v; u = (s1 - s0 + 1.4) / 2.8; if (u <= 0) continue; if (u > 1) u = 1; if (u > som) som = u; if (r > top) top = r;
          }
          if (som > 0) { vo = Math.round(vo * (1 - som * 0.96)); r = top - g; e = r <= 0 ? 0 : r > 55 ? 251 : Math.round((r + 8) * 3.984); if (som > 0.4 && e > va) va = e; }
        }
        if (vo !== or[q]) { if (N % 7 === 0 && nT < T.length - 2) { T[nT++] = k + 1; T[nT++] = vo; } N++; w0 = k + 1; }
        z[k + 1] = mi[q] = vo; z[k + 3] = mi[q + 1] = va;
      }
      if (w0) { T[nT++] = w0; T[nT++] = z[w0]; }
      fait = true; lx = L.x; ly = L.y; lz = L.z; me.lignes[0] = j0; me.lignes[1] = h;
    };
    return me;
  }

  /* Deux retouches par la carte graphique, dans les textures du décor, sur le seul rectangle du pont :
     le ciel que le tablier cache au sol (uTeinte, bleu : on multiplie, une fois) ; l’éclairement du lointain (uPhoto, vert : on refait, à chaque nouvelle ombre) */
  var TOUCHE_V = 'attribute vec2 aP; varying vec2 vG; uniform float uCoteT; void main() { vG = aP; gl_Position = vec4( aP / uCoteT * 2.0 - 1.0, 0.0, 1.0 ); }';
  var TOUCHE_F = [
    'precision highp int; varying vec2 vG; uniform highp isampler2D uRel; uniform vec4 uRelU; uniform float uCoteT; uniform vec4 uPa; uniform vec4 uPb;',
    'float noeud( const in ivec2 n ) { return float( texelFetch( uRel, clamp( n, ivec2( 0 ), ivec2( int( uRelU.z ) ) ), 0 ).r ) * uRelU.x + uRelU.y; }',
    'vec3 local() { vec2 r = vG - uPa.xy; return vec3( dot( r, uPa.zw ), noeud( ivec2( vG * uRelU.z / uCoteT + 0.5 ) ), dot( r, vec2( - uPa.w, uPa.z ) ) ); }',
    '#ifdef CIEL',
    /* part de la demi-sphère, pondérée par le cosinus, que couvre un rectangle horizontal */
    'void main() { vec3 q = local(); float h = max( uPb.z - q.y, 0.8 ); vec2 a = vec2( uPb.y - q.z, - uPb.y - q.z ), b = vec2( uPb.x - q.x, - q.x ); a /= sqrt( a * a + h * h ); b /= sqrt( b * b + h * h ); gl_FragColor = vec4( 1.0, 1.0, 1.0 - uPb.w * clamp( 0.25 * ( a.x - a.y ) * ( b.x - b.y ), 0.0, 1.0 ), 1.0 ); }',
    '#else',
    'uniform highp sampler2D uBal; uniform vec4 uBa[ 16 ]; uniform vec2 uBb[ 16 ]; uniform int uBn; uniform vec3 uL; uniform vec3 uV; uniform float uModele;',
    'float ombre( const in vec3 p, vec3 l ) {',
    '  l = vec3( dot( l.xz, uPa.zw ), max( l.y, 0.02 ), dot( l.xz, vec2( - uPa.w, uPa.z ) ) ); l.x = abs( l.x ) < 1e-4 ? 1e-4 : l.x; l.z = abs( l.z ) < 1e-4 ? 1e-4 : l.z; float s = 0.0;',
    '  for ( int i = 0; i < 16; i ++ ) { if ( i >= uBn ) break;',
    '    vec3 a = ( vec3( uBa[ i ].x, uBa[ i ].z, uBb[ i ].x ) - p ) / l, b = ( vec3( uBa[ i ].y, uBa[ i ].w, uBb[ i ].y ) - p ) / l, n = min( a, b ), f = max( a, b );',
    '    float N = max( max( n.x, n.y ), max( n.z, 0.0 ) ); s = max( s, smoothstep( - 0.8, 0.8, min( min( f.x, f.y ), f.z ) - N ) ); }',
    '  return s;',
    '}',
    'void main() {',
    '  vec3 q = local(); float s = ombre( q, uL ); if ( max( s, ombre( q, uV ) ) < 0.01 ) discard;',
    '  ivec2 n = ivec2( vG * uRelU.z / uCoteT ); float e = uRelU.z / uCoteT, h = noeud( n ); vec3 N = normalize( vec3( ( h - noeud( n + ivec2( 1, 0 ) ) ) * e, 1.0, ( h - noeud( n + ivec2( 0, 1 ) ) ) * e ) );',
    '  float v = textureLod( uBal, vG / uCoteT, 0.0 ).r * ( 1.0 - 0.96 * s ); gl_FragColor = vec4( 0.0, sqrt( clamp( v * mix( max( uL.y, 0.0 ), max( dot( N, uL ), 0.0 ), uModele ), 0.0, 1.0 ) ), 0.0, 1.0 );',
    '}',
    '#endif'
  ].join('\n');
  function Retouche(THREE, r, P, V, lit, U, monde, X0, Z0, cote) {
    var me = {}, gl = r.getContext(), sc = new THREE.Scene(), cam = new THREE.Camera(), g = new THREE.BufferGeometry(), xy = new Float32Array(8), A = [], B = [], i, sous = P.haut(P.L / 2) - (P.genre === 'arcs' ? ARC.cle + 0.8 : POUTRE.dalle + POUTRE.haut), cibles = [], m, ciel, jour, u;
    g.setAttribute('aP', new THREE.BufferAttribute(xy, 2)); g.setIndex([0, 1, 2, 2, 1, 3]);
    for (i = 0; i < 16; i++) { A.push(new THREE.Vector4()); B.push(new THREE.Vector2()); if (V[i]) { A[i].set(V[i][0], V[i][1], V[i][2], V[i][3]); B[i].set(V[i][4], V[i][5]); } }
    function mat(d, plus) {
      u = { uRel: U.uRel, uRelU: U.uRelU, uCoteT: { value: cote }, uPa: { value: new THREE.Vector4(P.x1 - X0, P.z1 - Z0, P.ux, P.uz) }, uPb: { value: new THREE.Vector4(P.L, P.w, sous, P.genre === 'arcs' ? 0.9 : 0.8) }, uBal: U.uBal, uBa: { value: A }, uBb: { value: B }, uBn: { value: min(16, V.length) }, uL: { value: new THREE.Vector3() }, uV: { value: new THREE.Vector3(0, 1, 0) }, uModele: U.uModeleQ || { value: 0.7 } };
      m = { vertexShader: TOUCHE_V, fragmentShader: TOUCHE_F, uniforms: u, defines: d, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide }; for (i in plus) m[i] = plus[i]; return new THREE.ShaderMaterial(m);
    }
    ciel = mat({ CIEL: 1 }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); jour = mat({}, { blending: THREE.NoBlending });
    m = new THREE.Mesh(g, ciel); m.frustumCulled = false; sc.add(m);
    /* rectangle autour du pont, à r mètres, allongé de (dx, dz) */
    function rectangle(l, dx, dz) {
      var a0 = 1e9, a1 = -1e9, b0 = 1e9, b1 = -1e9, c, x, z; for (c = 0; c < 8; c++) { x = P.x1 - X0 + P.ux * (c & 1 ? P.L : 0) + P.nx * (c & 2 ? P.w : -P.w) + (c & 4 ? dx : 0); z = P.z1 - Z0 + P.uz * (c & 1 ? P.L : 0) + P.nz * (c & 2 ? P.w : -P.w) + (c & 4 ? dz : 0); a0 = min(a0, x); a1 = max(a1, x); b0 = min(b0, z); b1 = max(b1, z); }
      xy[0] = xy[4] = a0 - l; xy[2] = xy[6] = a1 + l; xy[1] = xy[3] = b0 - l; xy[5] = xy[7] = b1 + l; g.attributes.aP.needsUpdate = true;
    }
    function dans(T, mt, vert) {
      var w = T && r.properties.get(T).__webglTexture, k, c, av, ac, om; if (!w) return false;
      for (k = 0; k < cibles.length; k++) if (cibles[k].t === w) c = cibles[k];
      if (!c) { c = { t: w, fb: gl.createFramebuffer(), rt: new THREE.WebGLRenderTarget(T.image.width, T.image.height, { depthBuffer: false, stencilBuffer: false, generateMipmaps: false }) }; r.state.bindFramebuffer(gl.FRAMEBUFFER, c.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, w, 0); r.setRenderTargetFramebuffer(c.rt, c.fb); cibles.push(c); }
      av = r.getRenderTarget(); ac = r.autoClear; om = r.shadowMap.autoUpdate; r.autoClear = false; r.shadowMap.autoUpdate = false; m.material = mt;
      m.onBeforeRender = vert ? function () { gl.colorMask(false, true, false, false); } : function () {}; m.onAfterRender = vert ? function () { gl.colorMask(true, true, true, true); } : function () {};
      r.setRenderTarget(c.rt); r.render(sc, cam); r.setRenderTarget(av); r.autoClear = ac; r.shadowMap.autoUpdate = om;
      if (T.generateMipmaps) { r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_2D, w); gl.generateMipmap(gl.TEXTURE_2D); r.state.unbindTexture(); }
      return true;
    }
    me.ciel = function () { rectangle(45, 0, 0); return dans(U.uTeinte && U.uTeinte.value, ciel, false); };
    me.jour = function (L) {
      var u = jour.uniforms, h = min(170, (P.haut(P.L / 2) + 1 - lit) / max(L.y, 0.02)); if (L.y < 0.02) return true; if (u.uL.value.y > 0) u.uV.value.copy(u.uL.value); u.uL.value.copy(L);
      rectangle(6, -L.x * h, -L.z * h); return dans(U.uPhoto && U.uPhoto.value, jour, true);
    };
    me.detruire = function () { cibles.forEach(function (c) { r.setRenderTargetFramebuffer(c.rt, undefined); c.rt.dispose(); gl.deleteFramebuffer(c.fb); }); cibles.length = 0; g.dispose(); ciel.dispose(); jour.dispose(); };
    return me;
  }

  /* ================================================================== 6. création */
  function maintenant() { return root.performance ? root.performance.now() : 0; }
  function creer(o) {
    var THREE = o.THREE, scene = o.scene, S = o.sol, carte = o.carte || (S && S.carte) || {}, liste = (carte.meta && carte.meta.ponts) || (S && S.ponts) || [], lien = scene.userData.quad || {}, monde = o.monde || lien.monde, MQ = (monde && monde.quad) || {}, D = MQ.matieres, objets = [], mats = [], plans = [], suites = [], R = o.renderer || lien.renderer, B = { appels: 0, triangles: 0, sommets: 0, octets: 0, ms: 0 }, t0 = maintenant(), mort = false, X0 = S && S.x0 !== undefined ? S.x0 : carte.x0 || 0, Z0 = S && S.z0 !== undefined ? S.z0 : carte.z0 || 0, U = MQ.uniformes || {}, fine = !!(o.habiller && U.uFine && U.uFine.value), ombres = 0;
    function couche(n) { return D ? D.couche(n) : 0; }
    liste.forEach(function (p) {
      var P = plan(p), M = Maille(P), niveau = -1e9, lit = 1e9, t, e, C, n, k, x, z, pos, nor, aU, aM, g, mat, m, ch, om;
      function base(t, d) { return S && S.base ? S.base(P.x1 + P.ux * t + P.nx * d, P.z1 + P.uz * t + P.nz * d) : P.haut(t) - 9; }
      for (t = P.culees[0]; t < P.culees[1]; t += 3) { lit = min(lit, base(t, 0)); e = S && S.eau ? S.eau(P.x1 + P.ux * t, P.z1 + P.uz * t) : -1e9; if (e > niveau) niveau = e; }
      if (niveau < -1e8) niveau = lit;
      (P.genre === 'arcs' ? arcs : poutres)(P, M, base, bouts(P, base, S));
      C = eclairer(P, M, P.haut(P.L / 2) - lit);
      n = M.n; pos = new Float32Array(n * 3); nor = new Int8Array(n * 4); aU = new Float32Array(n * 2); aM = new Uint8Array(n * 4);
      for (k = 0; k < n; k++) {
        x = M.pos[k * 3]; z = M.pos[k * 3 + 2]; pos[k * 3] = P.ux * x + P.nx * z; pos[k * 3 + 1] = M.pos[k * 3 + 1] - P.y1; pos[k * 3 + 2] = P.uz * x + P.nz * z;
        x = M.nor[k * 3]; z = M.nor[k * 3 + 2]; nor[k * 4] = Math.round(127 * (P.ux * x + P.nx * z)); nor[k * 4 + 1] = Math.round(127 * M.nor[k * 3 + 1]); nor[k * 4 + 2] = Math.round(127 * (P.uz * x + P.nz * z));
        aU[k * 2] = M.uv[k * 2]; aU[k * 2 + 1] = M.uv[k * 2 + 1]; aM[k * 4] = M.ma[k]; aM[k * 4 + 1] = Math.round(255 * min(1, C[k * 2])); aM[k * 4 + 2] = Math.round(20 * min(12.7, max(0, M.so[k]))); aM[k * 4 + 3] = Math.round(255 * min(1, C[k * 2 + 1]));
      }
      g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('aU', new THREE.BufferAttribute(aU, 2)); g.setAttribute('aM', new THREE.BufferAttribute(aM, 4));
      if (lien.reseau) { g.setAttribute('aR', new THREE.BufferAttribute(new Uint8Array(n), 1, true)); g.attributes.aR.setUsage(THREE.DynamicDrawUsage); }
      g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(M.ix) : new Uint16Array(M.ix), 1)); g.computeBoundingSphere();
      mat = new THREE.MeshLambertMaterial({ color: 0xffffff }); mat.name = 'pont'; ch = [couche(11), couche(0), couche(10), couche(3)];
      if (o.habiller) mat.onBeforeCompile = function (s) {
        var k; if (D) for (k in D.uniformes) s.uniforms[k] = D.uniformes[k];
        s.uniforms.uPontA = { value: new THREE.Vector4(P.ux, P.uz, P.nx, P.nz) }; s.uniforms.uPontD = { value: new THREE.Vector4(P.L, P.w, 0, (P.y2 - P.y1) / P.L) }; s.uniforms.uPontC = { value: new THREE.Vector4(ch[0], ch[1], ch[2], ch[3]) }; s.uniforms.uPontC2 = { value: niveau - P.y1 }; if (MQ.uniformes) { s.uniforms.uCorps = MQ.uniformes.uCorps; s.uniforms.uCorpsD = MQ.uniformes.uCorpsD; s.uniforms.uCorpsP = MQ.uniformes.uCorpsP; }
        if (lien.reseau) { s.uniforms.uReseau = lien.reseau; s.uniforms.uEauT = lien.temps; } s.uniforms.uPontE = { value: P.w > 6 ? new THREE.Vector4(-3.85, -7.15, -0.38, P.biais) : new THREE.Vector4(0, -P.w + 0.6, P.w - 0.6, P.biais) }; s.uniforms.uLumDir = (monde && monde.uniformes && monde.uniformes.uLumDir) || { value: new THREE.Vector3(0.4, 0.8, 0.4) }; s.uniforms.uLumCoul = (monde && monde.uniformes && monde.uniformes.uLumCoul) || { value: new THREE.Vector3() };
        if (fine) { s.uniforms.uFine = U.uFine; s.uniforms.uFineP = U.uFineP; s.uniforms.uFineR = U.uFineR; s.uniforms.uFineM = U.uFineM; }
        /* celle du moteur ne sert pas ici : l’oublier rend un lecteur d’images, et dix-sept lectures par point */
        s.vertexShader = '#undef USE_SHADOWMAP\n' + s.vertexShader.replace('#include <common>', '#include <common>\n' + SOMMET_T).replace('#include <begin_vertex>', '#include <begin_vertex>\n  vPu = aU; vPm = vec4( aM.x, aM.y / 255.0, aM.z / 20.0, aM.w / 255.0 ); vPn = normal;').replace('#include <fog_vertex>', '#include <fog_vertex>\n' + SOMMET_F);
        s.fragmentShader = '#undef USE_SHADOWMAP\n' + s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uPontC2;\n' + POINT_T.replace('GMATIERE', D ? D.glsl : '')).replace('#include <map_fragment>', POINT_C).replace('#include <normal_fragment_begin>', 'vec3 normal = normalize( mat3( viewMatrix ) * np ); vec3 nonPerturbedNormal = normal;')
          .replace('#include <lights_fragment_end>', '  irradiance += uLumCoul * vec3( 0.36, 0.335, 0.285 ) * vPm.w; irradiance *= 0.35 + 0.65 * pCreux; if ( np.y > 0.7 ) irradiance *= pContact( vBrumeRel + uOeil );\n#ifdef MIROIR\n' + MOIRE + '\n#endif\n reflectedLight.directDiffuse *= mix( 0.6, 1.0, smoothstep( 0.2, 0.7, pCreux ) );\n' + FINE_F + '#include <lights_fragment_end>');
      };
      mat.defines = {}; if (lien.reseau) mat.defines.MIROIR = 1; if (fine) mat.defines.Q_FINE = 1; if (o.habiller) mat.customProgramCacheKey = function () { return 'pont|' + (D ? D.couches + (D.fines ? 'f' : '') : 0); };
      m = new THREE.Mesh(g, o.habiller ? o.habiller(mat) : mat); m.name = 'pont'; m.position.set(P.x1, P.y1, P.z1); m.updateMatrix(); m.matrixAutoUpdate = false; m.updateMatrixWorld(true); m.userData.fixe = true; m.castShadow = false; m.receiveShadow = true; m.renderOrder = 2;
      om = { P: P, V: volumes(P, lit), base: base, lit: lit, compte: 0, vu: -1e9, quand: 0, ombre: null, touche: null, M: M, moire: g.attributes.aR || null }; om.ombre = Ombre(P, base, om.V, lit); suites.push(om); m.onBeforeRender = function (r) { if (!mort) suivre(r, om); };
      /* l’ombre portée au loin peut se voir quand le pont, lui, est juste hors champ */
      g.boundingSphere.radius += 40;
      scene.add(m); objets.push(m); mats.push(mat); plans.push(P); P.niveau = niveau; P.lit = lit;
      B.triangles += M.ix.length / 3; B.sommets += n; B.octets += n * 28 + M.ix.length * 2; B.appels++;
    });

    /* le balayage du soleil réécrit de temps en temps la carte d’ombres du terrain : à la première image où on le voit, puis toutes les douze, le pont regarde si la sienne y est
       encore, et la remet */
    function suivre(r, q) {
      var T = U.uBal && U.uBal.value, d = T && T.image && T.image.data, L = monde && monde.uniformes && monde.uniformes.uLumDir && monde.uniformes.uLumDir.value, n, gl, w, t, cote = S.cote || carte.cote || 2560; if (!d || !d.length || !L) return;
      if (!q.touche) { q.touche = Retouche(THREE, r, q.P, q.V, q.lit, U, monde, X0, Z0, cote); q.touche.ciel(); }
      t = maintenant(); if (q.compte-- > 0 && t - q.vu < 400) return; q.compte = 12; q.vu = t;
      /* le lointain se refait une seconde plus tard : le balayage, entre-temps, a pu finir et l’avoir refait sans nous */
      if (q.quand > 0 && --q.quand === 0) q.touche.jour(L);
      if (q.ombre.intacte(d, L)) return;
      n = T.image.width; q.ombre.ecrire(d, n, cote, X0, Z0, L); ombres++; if (q.moire) moirer(q, d, n, cote, L); w = r.properties.get(T).__webglTexture; if (!w || !q.ombre.lignes[1]) return;
      gl = r.getContext(); r.state.activeTexture(gl.TEXTURE0); r.state.bindTexture(gl.TEXTURE_2D, w); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, q.ombre.lignes[0], n, q.ombre.lignes[1], gl.RGBA, gl.UNSIGNED_BYTE, d, q.ombre.lignes[0] * n * 4); r.state.unbindTexture();
      q.touche.jour(L); q.quand = 6;
    }
    /* pour chaque sommet : le rayon qui vient de la rivière y arrive-t-il ? On remonte jusqu’à l’eau, puis de l’eau au soleil. Refait quand le soleil a tourné */
    function moirer(q, d, n, cote, L) {
      var P = q.P, M = q.M, a = q.moire.array, i, x, y, z, h, t, e, kt, kd, u, F, v; if (L.y < 0.03) { a.fill(0); q.moire.needsUpdate = true; return; }
      kt = (L.x * P.ux + L.z * P.uz) / L.y; kd = (L.x * P.nx + L.z * P.nz) / L.y; F = 0.02 + 0.98 * Math.pow(1 - L.y, 5);
      for (i = 0; i < M.n; i++) {
        v = 0; e = (M.nor[i * 3] * kt - M.nor[i * 3 + 1] + M.nor[i * 3 + 2] * kd) * L.y;                 /* la face regarde-t-elle l’eau d’où vient l’éclat ? */
        if (e > 0.02) {
          y = M.pos[i * 3 + 1]; h = y - P.niveau; t = M.pos[i * 3] + kt * h; z = M.pos[i * 3 + 2] + kd * h; u = P.haut(t) - P.niveau;
          if (h > 0.1 && h * L.y < 60) {
            /* sous le tablier ? alors ce bout de rivière est à l’ombre ; un mètre et demi de pénombre */
            x = max(abs(z + kd * u) - P.w, max(-(t + kt * u), t + kt * u - P.L)); v = min(1, max(0, (x + 0.6) / 1.6)); if (v > 0) v *= mouille(P, t, z) * e * F * 4;
            if (v > 0) { x = P.x1 + P.ux * t + P.nx * z - X0; z = P.z1 + P.uz * t + P.nz * z - Z0; v = x > 0 && z > 0 && x < cote && z < cote ? v * d[(floor(z / cote * n) * n + floor(x / cote * n)) * 4] / 255 : 0; }
          }
        }
        a[i] = v > 1 ? 255 : v * 255;
      }
      q.moire.needsUpdate = true;
    }
    /* part d’eau autour d’un point : cinq sondages */
    function mouille(P, t, d) { var s = 0, k, a, b; for (k = 0; k < 5; k++) { a = t + (k === 1 ? 2.5 : k === 2 ? -2.5 : 0); b = d + (k === 3 ? 2.5 : k === 4 ? -2.5 : 0); if (S.eau && S.eau(P.x1 + P.ux * a + P.nx * b, P.z1 + P.uz * a + P.nz * b) > -1e8) s += 0.2; } return s; }
    B.ms = Math.round(maintenant() - t0); if (R) suites.forEach(function (q) { suivre(R, q); });
    return {
      plans: plans, objets: objets,
      stats: function () { B.ombres = ombres; return B; },
      detruire: function () { if (mort) return; mort = true; objets.forEach(function (m) { m.onBeforeRender = function () {}; scene.remove(m); m.geometry.dispose(); }); mats.forEach(function (m) { m.dispose(); }); suites.forEach(function (q) { if (q.touche) q.touche.detruire(); }); objets.length = mats.length = suites.length = 0; }
    };
  }

  GG.sim.quadPonts = { creer: creer, plan: plan };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadPonts;
})(typeof self !== 'undefined' ? self : globalThis);
