/*
 * Ciel d’Azur — instruments à aiguilles des avions légers (Cigale, Mistral), pour les postes réalistes de cockpit.js.
 *
 *   GG.sim.cadrans[nom] = { l, h, centre, passif, fond(c, X), cle(X), dessin(c, X) }
 *
 * Même contrat que les écrans de cockpit.js : « fond » est la face imprimée (dessinée une fois puis recopiée), « cle » décide du redessin,
 * « dessin » pose ce qui bouge. X rassemble les valeurs du moment dans les unités affichées (voir relever dans cockpit.js).
 * centre : origine au milieu, rayon utile 126. passif : cadran imprimé, éclairé par la cabine et le soleil, qui n’émet rien.
 * Les échelles viennent des cadrans dessinés d’avion-modeles.js ; faces, aiguilles et ombres sont refaites pour être vues de près.
 * Un ILS choisi (X.ilsNom : voir relever dans cockpit.js) : son cadran, à défaut le conservateur de cap, devient un petit écran rond qui en
 * écrit le nom, la distance et la fréquence autour des aiguilles ; sans lui, les cadrans d’origine.
 */
(function (racine) {
  'use strict';
  var GG = racine.GG = racine.GG || {}; GG.sim = GG.sim || {};
  var PI = Math.PI, RAD = PI / 180, sin = Math.sin, cos = Math.cos, min = Math.min, max = Math.max, abs = Math.abs, rond = Math.round;
  var BLANC = '#efece0', DOUX = '#b9b7ad', NOIR = '#0b0c0d', ORANGE = '#f08a24', JAUNE = '#e8b420', VERT = '#2f9e4c', ROUGE = '#d8281e', AMBRE = '#ff9a2e', ROSE = '#ff86f0';

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mel(a, b, t) { return a + (b - a) * t; }
  function police(t, g) { return (g || 600) + ' ' + t + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; }
  function txt(c, s, x, y, t, k, g, al) { c.font = police(t, g); c.textAlign = al || 'center'; c.textBaseline = 'middle'; c.fillStyle = k || BLANC; c.fillText(s, x, y); }
  function trait(c, a, b, x, y, l, k) { c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.lineWidth = l; c.strokeStyle = k; c.stroke(); }
  function arc(c, r, l, a, b, k) { c.beginPath(); c.arc(0, 0, r, a - PI / 2, b - PI / 2); c.lineWidth = l; c.strokeStyle = k; c.stroke(); }
  function poly(c, p, k) { c.beginPath(); c.moveTo(p[0], p[1]); for (var i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); c.fillStyle = k; c.fill(); }
  function trois(n) { n = rond(n) % 360; if (n < 0) n += 360; return n < 10 ? '00' + n : n < 100 ? '0' + n : '' + n; }

  /* la face imprimée est dessinée une fois sur une toile à part, puis recopiée : vingt textes de moins par image */
  var FACES = {};
  function face(nom, cle, dessiner) {
    return function (c, X) {
      if (typeof document === 'undefined') { dessiner(c, X); return; }
      var k = nom + '/' + cle(X), t = FACES[nom], o;
      if (!t || t.cle !== k) { o = t ? t.t : document.createElement('canvas'); o.width = o.height = 384; var d = o.getContext('2d'); d.setTransform(1.5, 0, 0, 1.5, 192, 192); dessiner(d, X); FACES[nom] = t = { cle: k, t: o }; }
      c.drawImage(t.t, -128, -128, 256, 256);
    };
  }
  function une() { return ''; }

  /* cadran noir mat, un peu gris au centre, ombre de la lunette au bord haut */
  function noir(c) {
    c.fillStyle = '#050505'; c.fillRect(-128, -128, 256, 256);
    var g = c.createRadialGradient(0, 10, 10, 0, 6, 128); g.addColorStop(0, '#1f2022'); g.addColorStop(0.72, '#18191b'); g.addColorStop(0.93, '#101112'); g.addColorStop(1, '#050505'); c.beginPath(); c.arc(0, 0, 127, 0, 7); c.fillStyle = g; c.fill();
  }
  function vis(c, x, y, a) { c.save(); c.translate(x, y); c.rotate(a); c.beginPath(); c.arc(0, 0, 5, 0, 7); c.fillStyle = '#3a3b3d'; c.fill(); trait(c, -4, 0, 4, 0, 1.6, '#0c0c0d'); c.restore(); }
  function rayon(c, a, r0, r1, l, k) { var s = sin(a), q = -cos(a); trait(c, s * r0, q * r0, s * r1, q * r1, l, k); }
  /* v0→a0 … v1→a1, 0 = haut, sens horaire */
  function graduer(c, v0, v1, a0, a1, pas, grand, r, texteDe, t, dt) {
    var n = rond((v1 - v0) / pas), i, v, a, gros, s;
    for (i = 0; i <= n; i++) {
      v = v0 + i * pas; a = mel(a0, a1, i / n); gros = abs(v / grand - rond(v / grand)) < 1e-6; rayon(c, a, r, r - (gros ? 17 : 10), gros ? 4 : 2.2, BLANC);
      if (gros && texteDe) { s = texteDe(v); if (s !== '') txt(c, s, sin(a) * (r - (dt || 33)), -cos(a) * (r - (dt || 33)), t || 23, BLANC, 600); }
    }
  }
  /* aiguille : ombre portée, corps, arête claire ; queue noire */
  function aiguille(c, a, long, larg, k, queue) {
    var q = queue === undefined ? 30 : queue;
    c.save(); c.translate(3, 6); c.rotate(a); poly(c, [-larg, q, -larg * 0.8, -long * 0.80, 0, -long, larg * 0.8, -long * 0.80, larg, q], 'rgba(0,0,0,0.42)'); c.restore();
    c.save(); c.rotate(a); if (q > 6) poly(c, [-larg * 0.9, q, -larg * 0.6, 0, larg * 0.6, 0, larg * 0.9, q], '#26272a');
    poly(c, [-larg, 0, -larg * 0.8, -long * 0.80, 0, -long, larg * 0.8, -long * 0.80, larg, 0], k || BLANC); poly(c, [0, 0, 0, -long, larg * 0.8, -long * 0.80, larg, 0], 'rgba(0,0,0,0.13)'); c.restore();
  }
  function moyeu(c, r) {
    r = r || 13; c.beginPath(); c.arc(2, 4, r, 0, 7); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill();
    var g = c.createRadialGradient(-r * 0.3, -r * 0.4, 1, 0, 0, r); g.addColorStop(0, '#56585c'); g.addColorStop(0.55, '#2a2b2e'); g.addColorStop(1, '#141516'); c.beginPath(); c.arc(0, 0, r, 0, 7); c.fillStyle = g; c.fill(); c.beginPath(); c.arc(0, 0, r * 0.32, 0, 7); c.fillStyle = '#0e0f10'; c.fill();
  }
  /* bord : la lunette fait de l’ombre au cadran, davantage en haut */
  function bord(c) {
    var g = c.createRadialGradient(0, 7, 104, 0, 4, 131); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0.66)'); c.beginPath(); c.arc(0, 0, 128, 0, 7); c.fillStyle = g; c.fill();
  }
  /* niveau à bille : tube courbe, liquide, repères */
  function niveau(c, x, y, l, d) {
    var R = l * 2.4, e = 12, k = 0.232, g; c.save(); c.translate(x, y); c.beginPath(); c.arc(0, -R, R + e, PI / 2 - k, PI / 2 + k); c.arc(0, -R, R - e, PI / 2 + k, PI / 2 - k, true); c.closePath();
    g = c.createLinearGradient(0, -e - 4, 0, e + 2); g.addColorStop(0, '#6d7358'); g.addColorStop(0.35, '#d9dcc0'); g.addColorStop(0.6, '#c8ccab'); g.addColorStop(1, '#7c8264'); c.fillStyle = g; c.fill(); c.lineWidth = 2.5; c.strokeStyle = '#060606'; c.stroke();
    var a = borne(d, -1, 1) * 0.185, bx = sin(a) * R, by = -R + cos(a) * R; g = c.createRadialGradient(bx - 3, by - 4, 1, bx, by, 10.5); g.addColorStop(0, '#6a6c70'); g.addColorStop(0.4, '#1d1e20'); g.addColorStop(1, '#050505'); c.beginPath(); c.arc(bx, by, 10.5, 0, 7); c.fillStyle = g; c.fill();
    trait(c, -13.5, -13, -13.5, 13, 2.2, '#101010'); trait(c, 13.5, -13, 13.5, 13, 2.2, '#101010'); c.restore();
  }
  /* rouleaux chiffrés : fenêtre noire, chiffre du bas qui tourne */
  function rouleaux(c, x, y, l, h, v, n, t, claire) {
    var i, w = l / n, q; c.save(); c.beginPath(); c.rect(x, y, l, h); c.clip(); c.fillStyle = claire ? '#e9e5d6' : '#090909'; c.fillRect(x, y, l, h);
    for (i = 0; i < n; i++) {
      var p = Math.pow(10, n - 1 - i), u = v / p, f = i === n - 1 ? u - Math.floor(u) : max(0, (u - Math.floor(u) - 1 + 0.1 * (1 / Math.pow(10, n - 2 - i))) * Math.pow(10, n - 1 - i)); f = borne(f, 0, 1); q = Math.floor(u) % 10;
      txt(c, '' + q, x + w * (i + 0.5), y + h / 2 + f * h * 0.95, t, claire ? '#141414' : BLANC, 700); if (f > 0) txt(c, '' + (q + 1) % 10, x + w * (i + 0.5), y + h / 2 - h * 0.95 + f * h * 0.95, t, claire ? '#141414' : BLANC, 700); if (i) trait(c, x + w * i, y, x + w * i, y + h, 1.4, claire ? '#9a978b' : '#2c2c2e');
    }
    q = c.createLinearGradient(0, y, 0, y + h); q.addColorStop(0, 'rgba(0,0,0,0.62)'); q.addColorStop(0.3, 'rgba(0,0,0,0)'); q.addColorStop(0.72, 'rgba(0,0,0,0)'); q.addColorStop(1, 'rgba(0,0,0,0.55)'); c.fillStyle = q; c.fillRect(x, y, l, h); c.restore();
  }
  function angV(v, m) { var s = v < 0 ? -1 : 1; return -PI / 2 + s * Math.pow(min(1, abs(v) / m), 0.72) * 2.75; }
  /* petit instrument double : deux secteurs face à face */
  function secteur(c, cote, de, a, n, r, l) { for (var i = 0; i <= n; i++) rayon(c, cote * mel(de, a, i / n), r, r - (i % 2 ? l * 0.6 : l), i % 2 ? 2.6 : 5, BLANC); }

  /*
   * Guidage écrit gros, pour un cadran de quarante pixels : le bout de piste, les deux aiguilles, la distance, la fréquence.
   * cy : milieu des aiguilles ; l, h : leur course ; t : corps du texte ; f : celui de la fréquence.
   */
  function guidage(c, X, cy, l, h, t, f) {
    var i, d = X.ilsDist, s = d < 99.95 ? d.toFixed(1).replace('.', ',') : '' + rond(d), u = t * 0.62, w, x;
    txt(c, X.ilsNom, 0, cy - h - t * 0.62, t, X.ils ? ROSE : BLANC, 700);
    if (X.ils) {
      for (i = -2; i <= 2; i++) if (i) { c.fillStyle = BLANC; c.beginPath(); c.arc(l * i / 2, cy, 4, 0, 7); c.fill(); if (X.ilsPlan) { c.beginPath(); c.arc(0, cy + h * i / 2, 4, 0, 7); c.fill(); } }
      c.beginPath(); c.arc(0, cy, 8, 0, 7); c.lineWidth = 3; c.strokeStyle = BLANC; c.stroke(); x = borne(X.ilsLoc, -1, 1) * l; w = cy - borne(X.ilsPente, -1, 1) * h;
      trait(c, x, cy - h - 4, x, cy + h + 4, 8, ROSE); if (X.ilsPlan) trait(c, -l - 8, w, l + 8, w, 8, ROSE);
    } else { c.fillStyle = ROUGE; c.fillRect(-l - 8, cy - t * 0.36, l * 2 + 16, t * 0.76); txt(c, 'PAS REÇU', 0, cy + 1, l * 0.38, '#fff', 700); }
    c.font = police(t, 700); w = c.measureText(s).width; c.font = police(u, 700); x = c.measureText(X.ud).width; d = (w + t * 0.16 + x) / 2; i = cy + h + t * 0.62;
    txt(c, s, -d, i, t, BLANC, 700, 'left'); txt(c, X.ud, d, i + t * 0.11, u, BLANC, 700, 'right'); txt(c, X.ilsFreq, 0, i + t * 0.62 + f * 0.42, f, AMBRE, 700);
  }

  var E = {};
  function rondDe(nom, cleFond, fond, cle, dessin) { E['cadran_' + nom] = { l: 256, h: 256, centre: true, passif: true, fond: face(nom, cleFond, fond), cle: cle, dessin: function (c, X) { dessin(c, X); bord(c); } }; }

  rondDe('vitesse', function (X) { return X.uv + X.vit.max + X.vit.vne; }, function (c, X) {
    var V = X.vit, a = function (v) { return mel(-2.55, 2.6, v / V.max); }; noir(c); arc(c, 119, 9, a(V.vs1), a(V.vno), VERT); arc(c, 119, 9, a(V.vno), a(V.vne), JAUNE); if (V.vfe > V.vs0 + 1) arc(c, 110, 6, a(V.vs0), a(V.vfe), BLANC);
    graduer(c, 0, V.max, -2.55, 2.6, V.pas / 2, V.pas, 113, function (v) { return v > 0 || V.pas < 60 ? '' + v : ''; }, 25, 37); rayon(c, a(V.vne), 125, 92, 6, ROUGE); txt(c, 'VITESSE', 0, 40, 14, DOUX, 700); txt(c, 'AIR', 0, -44, 14, DOUX, 700); txt(c, X.uv.toUpperCase(), 0, 58, 17, BLANC, 700); vis(c, -34, 0, 0.5); vis(c, 34, 0, 2);
  }, function (X) { return rond(X.vi * 2); }, function (c, X) { aiguille(c, mel(-2.55, 2.6, borne(X.vi, 0, X.vit.max * 1.02) / X.vit.max), 104, 6); moyeu(c); });

  rondDe('alti', function (X) { return X.ua; }, function (c, X) {
    noir(c); graduer(c, 0, 9.8, 0, 9.8 / 10 * 2 * PI, 0.2, 1, 120, function (v) { return '' + rond(v); }, 30, 36); txt(c, 'ALTITUDE', 0, -52, 13, DOUX, 700); txt(c, X.metrique ? '100 MÈTRES' : '100 PIEDS', 0, 72, 12, DOUX, 700);
    c.fillStyle = '#e9e5d6'; c.fillRect(56, -11, 36, 22); txt(c, '1013', 74, 1, 14, '#141414', 700); c.lineWidth = 2; c.strokeStyle = '#000'; c.strokeRect(56, -11, 36, 22);
  }, function (X) { return rond(X.alt * (X.metrique ? 1 : 0.33)); }, function (c, X) {
    var A = max(0, X.alt); c.fillStyle = '#000'; c.fillRect(-78, 25, 74, 28); rouleaux(c, -76, 27, 70, 24, A, X.metrique ? 4 : 5, 21); aiguille(c, A / 10000 * 2 * PI, 62, 8.5, '#dedbcf', 22); aiguille(c, (A % 1000) / 1000 * 2 * PI, 108, 5.2, BLANC, 34); moyeu(c);
  });

  rondDe('vario', function (X) { return X.vzMax + X.uz; }, function (c, X) {
    noir(c); var m = X.vzMax, p = X.vzPas, n = rond(2 * m / (p / 2)), i, a, g; for (i = 0; i <= n; i++) { var v = -m + i * p / 2; a = angV(v, m); g = abs(v / p - rond(v / p)) < 1e-6; rayon(c, a, 119, g ? 101 : 109, g ? 4.2 : 2.3, BLANC); if (g && i) txt(c, '' + abs(rond(v)), sin(a) * 82, -cos(a) * 82, 25, BLANC, 600); }
    txt(c, 'VITESSE', 16, -36, 12, DOUX, 700); txt(c, 'VERTICALE', 16, -22, 12, DOUX, 700); txt(c, X.uz, 18, 32, 15, DOUX, 700); txt(c, 'MONTÉE', -46, -22, 11, DOUX, 700); txt(c, 'DESC.', -48, 24, 11, DOUX, 700); vis(c, 62, 0, 1);
  }, function (X) { return rond(angV(X.vz, X.vzMax) * 90); }, function (c, X) { aiguille(c, angV(X.vz, X.vzMax), 104, 6); moyeu(c); });

  rondDe('tours', une, function (c) {
    noir(c); var a = function (v) { return mel(-2.35, 2.35, v / 35); }; arc(c, 119, 9, a(21), a(27), VERT); graduer(c, 0, 35, -2.35, 2.35, 1, 5, 115, function (v) { return '' + v; }, 26, 37); rayon(c, a(27), 125, 92, 6, ROUGE); txt(c, 'TOURS / MIN', 0, 36, 13, DOUX, 700); txt(c, '× 100', 0, 53, 15, BLANC, 700); vis(c, -34, 0, 0.9); vis(c, 34, 0, 0.2);
  }, function (X) { return rond(X.tours / 10); }, function (c, X) { rouleaux(c, -42, 72, 84, 22, 1847.3 + X.temps / 3600, 4, 18, true); aiguille(c, mel(-2.35, 2.35, borne(X.tours / 3500, 0, 1.02)), 104, 6); moyeu(c); });

  /* horizon : sphère peinte vue par la fenêtre, maquette orange, bille absente (elle est sur l’indicateur de virage) */
  function sphere(c, tang, roul, px, r) {
    var y = borne(tang, -90, 90) * px, R = r * 3, g, i, l, yy, p0; c.save(); c.rotate(-roul * RAD);
    g = c.createLinearGradient(0, y - r * 1.5, 0, y); g.addColorStop(0, '#1d62a8'); g.addColorStop(0.7, '#3f8fd0'); g.addColorStop(1, '#8cc3e4'); c.fillStyle = g; c.fillRect(-R, y - 2 * R, 2 * R, 2 * R);
    g = c.createLinearGradient(0, y, 0, y + r * 1.5); g.addColorStop(0, '#8d6238'); g.addColorStop(0.35, '#6b4423'); g.addColorStop(1, '#3a2411'); c.fillStyle = g; c.fillRect(-R, y, 2 * R, 2 * R); trait(c, -R, y, R, y, 3.4, '#f7f5ea');
    for (i = -5; i <= 5; i++) if (i) trait(c, 0, y, i * r * 0.55, y + r, 1.4, 'rgba(240,232,210,0.35)');
    p0 = rond(tang / 5) * 5; for (i = p0 - 25; i <= p0 + 25; i += 5) { if (!i || i > 85 || i < -85) continue; yy = y - i * px; if (abs(yy) > r * 0.74) continue; l = i % 10 ? 13 : 30; trait(c, -l, yy, l, yy, 2.4, '#f4f2e8'); if (i % 10 === 0) { txt(c, '' + abs(i), -l - 13, yy, 14, '#f4f2e8', 700); txt(c, '' + abs(i), l + 13, yy, 14, '#f4f2e8', 700); } }
    c.restore();
  }
  E.cadran_horizon = {
    l: 256, h: 256, centre: true, passif: true, fond: function (c) { c.fillStyle = '#0a0a0b'; c.fillRect(-128, -128, 256, 256); }, cle: function (X) { return rond(X.tang * 4) + '/' + rond(X.roul * 2); },
    dessin: function (c, X) {
      var i, a, B = [-90, -60, -45, -30, -20, -10, 0, 10, 20, 30, 45, 60, 90], g; c.save(); c.beginPath(); c.arc(0, 0, 97, 0, 7); c.clip(); sphere(c, X.tang, X.roul, 2.7, 98);
      g = c.createRadialGradient(-14, -18, 24, 0, 0, 100); g.addColorStop(0, 'rgba(255,255,255,0.10)'); g.addColorStop(0.55, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.50)'); c.fillStyle = g; c.fillRect(-100, -100, 200, 200); c.restore();
      /* couronne des inclinaisons, solidaire de la sphère */
      c.save(); c.rotate(-X.roul * RAD); c.beginPath(); c.arc(0, 0, 111, PI, 2 * PI); c.lineWidth = 27; c.strokeStyle = '#2f75b4'; c.stroke(); c.beginPath(); c.arc(0, 0, 111, 0, PI); c.strokeStyle = '#4c3018'; c.stroke();
      for (i = 0; i < B.length; i++) { a = B[i] * RAD; rayon(c, a, 123, B[i] % 30 && B[i] !== 45 && B[i] !== -45 ? 111 : 103, B[i] % 30 ? 2.6 : 4, '#f4f2e8'); } poly(c, [0, -101, -9, -120, 9, -120], '#f7f5ea'); c.restore(); arc(c, 97.5, 2.4, 0, 2 * PI, 'rgba(0,0,0,0.6)');
      poly(c, [0, -99, -9, -82, 9, -82], ORANGE);
      /* maquette, et son ombre sur la sphère */
      c.lineCap = 'round'; c.lineJoin = 'round'; for (i = 0; i < 2; i++) { c.save(); if (!i) c.translate(3, 6); c.strokeStyle = i ? ORANGE : 'rgba(0,0,0,0.38)'; c.fillStyle = c.strokeStyle; c.lineWidth = 6.5; c.beginPath(); c.moveTo(-72, 0); c.lineTo(-30, 0); c.lineTo(-19, 12); c.moveTo(72, 0); c.lineTo(30, 0); c.lineTo(19, 12); c.stroke(); c.beginPath(); c.arc(0, 0, 4.4, 0, 7); c.fill(); c.restore(); } c.lineCap = 'butt';
      c.beginPath(); c.arc(0, 0, 97, 0.62, PI - 0.62); c.closePath(); c.fillStyle = '#121314'; c.fill(); txt(c, 'CONSERVATEUR D’ASSIETTE', 0, 76, 9.5, DOUX, 700); bord(c);
    }
  };

  rondDe('cap', function (X) { return X.ilsNom && X.sansIls ? 'ils' : ''; }, function (c, X) { noir(c); if (X.ilsNom && X.sansIls) { c.beginPath(); c.arc(0, 0, 91, 0, 7); c.fillStyle = '#060708'; c.fill(); c.lineWidth = 2; c.strokeStyle = '#3b3d41'; c.stroke(); } }, function (X) { return rond(X.cap * 2) + (X.ilsNom && X.sansIls ? X.cleIls : ''); }, function (c, X) {
    var i, L = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'O', '30', '33'];
    if (X.ilsNom && X.sansIls) {
      c.save(); c.rotate(-X.cap * RAD); for (i = 0; i < 36; i++) { c.save(); c.rotate(i * 10 * RAD); if (i % 3) trait(c, 0, -125, 0, -118, 3.4, BLANC); else txt(c, L[i / 3], 0, -106, i % 9 ? 25 : 31, BLANC, 700); c.restore(); } c.restore();
      poly(c, [0, -94, -9, -127, 9, -127], ORANGE); guidage(c, X, -12, 54, 24, 40, 28); return;
    } c.save(); c.rotate(-X.cap * RAD); for (i = 0; i < 72; i++) { c.save(); c.rotate(i * 5 * RAD); trait(c, 0, -112, 0, i % 2 ? -104 : -98, i % 2 ? 2.2 : 3.6, BLANC); if (i % 6 === 0) txt(c, L[i / 6], 0, -80, i % 18 ? 23 : 29, BLANC, 700); c.restore(); } c.restore();
    poly(c, [0, -99, -8, -124, 8, -124], ORANGE); for (i = 1; i < 8; i++) { c.save(); c.rotate(i * PI / 4); trait(c, 0, -125, 0, -115, i % 2 ? 3 : 5, ORANGE); c.restore(); }
    for (i = 0; i < 2; i++) { c.save(); if (!i) c.translate(3, 5); c.lineCap = c.lineJoin = 'round'; c.strokeStyle = i ? ORANGE : 'rgba(0,0,0,0.4)'; c.beginPath(); c.moveTo(0, -46); c.lineTo(0, 42); c.moveTo(-40, -4); c.lineTo(40, -4); c.moveTo(-15, 36); c.lineTo(15, 36); c.lineWidth = 6; c.stroke(); c.restore(); } txt(c, 'GYRO', 40, 26, 11, DOUX, 700);
  });

  rondDe('virage', une, function (c) {
    noir(c); [-1, 1].forEach(function (s) { rayon(c, s * 90 * RAD, 121, 102, 5, BLANC); rayon(c, s * 112 * RAD, 121, 102, 5, BLANC); }); txt(c, 'G', -84, 60, 21, BLANC, 700); txt(c, 'D', 84, 60, 21, BLANC, 700); txt(c, 'VIRAGE ET BILLE', 0, -58, 12, DOUX, 700); txt(c, '2 MIN', 0, 100, 13, DOUX, 700); txt(c, 'PAS D’INDICATION DE TANGAGE', 0, 114, 7.5, DOUX, 700);
  }, function (X) { return rond(X.taux * 12) + '/' + rond(X.bille * 20); }, function (c, X) {
    for (var i = 0; i < 2; i++) { c.save(); if (!i) c.translate(3, 6); c.rotate(borne(X.taux / 3 * 22, -42, 42) * RAD); c.strokeStyle = c.fillStyle = i ? BLANC : 'rgba(0,0,0,0.45)'; c.lineCap = 'round'; c.beginPath(); c.moveTo(-94, 0); c.lineTo(94, 0); c.lineWidth = 7; c.stroke(); c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -26); c.moveTo(-15, -22); c.lineTo(15, -22); c.lineWidth = 5; c.stroke(); c.beginPath(); c.arc(0, 0, 13, 0, 7); c.fill(); c.restore(); } niveau(c, 0, 66, 46, X.bille);
  });

  /* radioalignement : deux barres croisées, drapeaux rouges quand rien n’est reçu */
  rondDe('ils', function (X) { return X.ilsNom ? 'ils' : ''; }, function (c, X) {
    noir(c); var i; if (X.ilsNom) { c.beginPath(); c.arc(0, 0, 112, 0, 7); c.fillStyle = '#060708'; c.fill(); for (i = 0; i < 24; i++) rayon(c, i * 15 * RAD, 124, 115, i % 6 ? 2.4 : 5, DOUX); return; } for (i = 0; i < 36; i++) { rayon(c, i * 10 * RAD, 122, i % 3 ? 114 : 108, i % 3 ? 2 : 3.4, BLANC); if (i % 3 === 0) { c.save(); c.rotate(i * 10 * RAD); txt(c, i ? '' + i : 'N', 0, -95, 17, BLANC, 700); c.restore(); } } poly(c, [0, -106, -8, -126, 8, -126], ORANGE);
    for (i = -4; i <= 4; i++) if (i) { c.beginPath(); c.arc(i * 14, 0, 3, 0, 7); c.fillStyle = BLANC; c.fill(); c.beginPath(); c.arc(0, i * 14, 3, 0, 7); c.fill(); } c.beginPath(); c.arc(0, 0, 9, 0, 7); c.lineWidth = 2.5; c.strokeStyle = BLANC; c.stroke();
  }, function (X) { return X.cleIls || 'non'; }, function (c, X) {
    if (X.ilsNom) { guidage(c, X, -20, 78, 34, 48, 36); return; }
    var l = X.ils ? borne(X.ilsLoc, -1, 1) * 56 : 0, p = X.ils ? -borne(X.ilsPente, -1, 1) * 56 : -40; c.save(); c.beginPath(); c.arc(0, 0, 76, 0, 7); c.clip(); trait(c, l * 0.72 + 3, -78, l + 3, 82, 5, 'rgba(0,0,0,0.4)'); trait(c, -78, p + 4, 82, p + 4, 5, 'rgba(0,0,0,0.4)'); trait(c, l * 0.72, -78, l, 78, 4.6, BLANC); trait(c, -78, p, 78, p, 4.6, BLANC);
    if (!X.ils) { c.fillStyle = ROUGE; c.fillRect(-58, 26, 34, 18); c.fillRect(26, 26, 34, 18); txt(c, 'NAV', -41, 35.5, 13, '#fff', 700); txt(c, 'GS', 43, 35.5, 13, '#fff', 700); } c.restore();
  });

  /* ---------- petits cadrans doubles ---------- */
  rondDe('essence', une, function (c) {
    noir(c); arc(c, 112, 10, -2.45, -2.18, ROUGE); arc(c, 112, 10, 2.18, 2.45, ROUGE); secteur(c, -1, 2.45, 0.7, 4, 118, 22); secteur(c, 1, 2.45, 0.7, 4, 118, 22); txt(c, 'G', -30, 76, 28, BLANC, 700); txt(c, 'D', 30, 76, 28, BLANC, 700); txt(c, 'ESSENCE', 0, -78, 23, DOUX, 700); txt(c, 'P', -54, -58, 24, BLANC, 700); txt(c, 'P', 54, -58, 24, BLANC, 700); txt(c, 'V', -56, 50, 24, BLANC, 700); txt(c, 'V', 56, 50, 24, BLANC, 700);
  }, function (X) { return rond(X.rg * 2) + '/' + rond(X.rd * 2); }, function (c, X) { var m = max(1, X.capRes || 50); c.save(); c.translate(-14, 0); aiguille(c, -mel(2.45, 0.7, borne(X.rg / m, 0, 1)), 88, 6, BLANC, 0); moyeu(c, 11); c.restore(); c.save(); c.translate(14, 0); aiguille(c, mel(2.45, 0.7, borne(X.rd / m, 0, 1)), 88, 6, BLANC, 0); moyeu(c, 11); c.restore(); });

  function double(nom, tg, td, bas, zg, zd, vg, vd) {
    rondDe(nom, une, function (c) {
      noir(c); arc(c, 112, 10, -mel(2.45, 0.7, zg[0]), -mel(2.45, 0.7, zg[1]), VERT); arc(c, 112, 10, mel(2.45, 0.7, zd[0]), mel(2.45, 0.7, zd[1]), VERT); rayon(c, -mel(2.45, 0.7, zg[2]), 124, 94, 7, ROUGE); rayon(c, mel(2.45, 0.7, zd[2]), 124, 94, 7, ROUGE); secteur(c, -1, 2.45, 0.7, 6, 118, 20); secteur(c, 1, 2.45, 0.7, 6, 118, 20);
      txt(c, tg, -36, 78, 20, BLANC, 700); txt(c, td, 36, 78, 20, BLANC, 700); txt(c, bas, 0, -78, 23, DOUX, 700);
    }, function (X) { return rond(vg(X) * 60) + '/' + rond(vd(X) * 60); }, function (c, X) { c.save(); c.translate(-14, 0); aiguille(c, -mel(2.45, 0.7, borne(vg(X), 0, 1)), 88, 6, BLANC, 0); moyeu(c, 11); c.restore(); c.save(); c.translate(14, 0); aiguille(c, mel(2.45, 0.7, borne(vd(X), 0, 1)), 88, 6, BLANC, 0); moyeu(c, 11); c.restore(); });
  }
  function moteur(X) { return X.m[0] || { huile: 4, marche: true, egt: 600 }; }
  function tourne(X) { return borne(X.tours / 1100, 0, 1); }
  double('huile', '°C', 'BAR', 'HUILE', [0.42, 0.84, 0.94], [0.38, 0.78, 0.92], function (X) { return X.huileT === undefined ? 0.6 : X.huileT / 160; }, function (X) { return (moteur(X).huile || 0) / 7; });
  double('depression', 'VIDE', 'EGT', 'SERVITUDES', [0.55, 0.78, 0.95], [0.5, 0.86, 0.95], function (X) { return 0.66 * tourne(X); }, function (X) { return (moteur(X).egt || 15) / 900; });
  double('admission', 'ADM', 'L/H', 'PUISSANCE', [0.35, 0.80, 0.93], [0.25, 0.75, 0.97], function (X) { return 0.16 + 0.70 * X.gaz * tourne(X); }, function (X) { return min(1, (moteur(X).debitH || X.gaz * 60) / 90); });
  double('culasse', 'CYL.', 'HUILE', 'TEMPÉRATURES', [0.40, 0.82, 0.93], [0.42, 0.84, 0.94], function (X) { return 0.12 + 0.62 * tourne(X) * (0.55 + 0.45 * X.gaz); }, function (X) { return X.huileT === undefined ? 0.6 : X.huileT / 160; });

  rondDe('ampere', une, function (c) { noir(c); arc(c, 112, 10, -0.05, 0.75, VERT); var i, a; for (i = -6; i <= 6; i++) { a = i / 6 * 1.75; rayon(c, a, 118, i % 3 ? 104 : 96, i % 3 ? 3 : 5, BLANC); if (i % 3 === 0) txt(c, i ? (i > 0 ? '+' : '−') + abs(i * 10) : '0', sin(a) * 72, -cos(a) * 72, 25, BLANC, 700); } txt(c, 'AMPÈRES', 0, 58, 21, DOUX, 700); },
    function (X) { return rond((X.bat - 24) * 8) + '/' + X.gen[0]; }, function (c, X) { aiguille(c, (X.gen[0] === false ? -0.34 : 0.22 * tourne(X)) * 1.75, 100, 7, BLANC, 26); moyeu(c, 14); });
  rondDe('montre', une, function (c) { noir(c); var i; for (i = 0; i < 60; i++) rayon(c, i * 6 * RAD, 118, i % 5 ? 110 : 98, i % 5 ? 2.4 : 5.5, BLANC); for (i = 1; i <= 12; i++) txt(c, '' + i, sin(i * PI / 6) * 78, -cos(i * PI / 6) * 78, 25, BLANC, 700); txt(c, 'QUARTZ', 0, 40, 13, DOUX, 700); },
    function (X) { return Math.floor(X.temps); }, function (c, X) { var h = X.heure === undefined ? 10.2 + X.temps / 3600 : X.heure, s = Math.floor(X.temps) % 60; aiguille(c, h / 12 * 2 * PI, 58, 7, BLANC, 14); aiguille(c, (h % 1) * 2 * PI, 92, 5.5, BLANC, 16); c.save(); c.rotate(s * 6 * RAD); trait(c, 0, 24, 0, -102, 2.4, ORANGE); c.restore(); moyeu(c, 8); });

  rondDe('gmetre', une, function (c) {
    noir(c); var a = function (v) { return mel(-PI + 0.42, PI - 0.42, (v + 6) / 16); }; arc(c, 119, 9, a(-6), a(8), VERT); arc(c, 119, 9, a(8), a(10), ROUGE); graduer(c, -6, 10, a(-6), a(10), 0.5, 2, 115, function (v) { return v > 0 ? '+' + v : v < 0 ? '−' + abs(v) : '0'; }, 25, 37); rayon(c, a(8), 125, 90, 6, ROUGE); rayon(c, a(-6), 125, 90, 6, ROUGE); txt(c, 'ACCÉLÉRATION', 0, 40, 12, DOUX, 700); txt(c, 'G', 0, 60, 24, BLANC, 700);
  }, function (X) { return rond(X.g * 14) + '/' + rond(X.gMax * 6) + '/' + rond(X.gMin * 6); }, function (c, X) { var a = function (v) { return mel(-PI + 0.42, PI - 0.42, (borne(v, -6.4, 10.4) + 6) / 16); }; aiguille(c, a(X.gMax), 90, 3.4, ORANGE, 0); aiguille(c, a(X.gMin), 90, 3.4, ORANGE, 0); aiguille(c, a(X.g), 104, 6); moyeu(c); });

  /* ---------- afficheurs de radio : chiffres à sept segments orangés ---------- */
  var SEG = { 0: 63, 1: 6, 2: 91, 3: 79, 4: 102, 5: 109, 6: 125, 7: 7, 8: 127, 9: 111, '-': 64, ' ': 0 };
  function chiffre(c, n, x, y, l, h, k, eteint) {
    var e = l * 0.19, m = h / 2, q = SEG[n] || 0, S = [[0.14, 0, 1], [1, 0, 0], [1, 1, 0], [0.14, 2, 1], [0, 1, 0], [0, 0, 0], [0.14, 1, 1]], i, s, a, b; c.save(); c.transform(1, 0, -0.10, 1, x, y);
    for (i = 0; i < 7; i++) { s = S[i]; c.fillStyle = q >> i & 1 ? k : eteint; if (s[2]) { a = l * 0.10; b = s[1] * m - (s[1] ? s[1] === 2 ? e : e / 2 : 0); poly(c, [a, b + e / 2, a + e / 2, b, l - a - e / 2, b, l - a, b + e / 2, l - a - e / 2, b + e, a + e / 2, b + e], c.fillStyle); } else { a = s[0] * (l - e); b = s[1] * m + h * 0.045; poly(c, [a + e / 2, b, a + e, b + e / 2, a + e, b + m - h * 0.09 - e / 2, a + e / 2, b + m - h * 0.09, a, b + m - h * 0.09 - e / 2, a, b + e / 2], c.fillStyle); } }
    c.restore();
  }
  function nombre(c, s, x, y, l, h, k) { var i, p = x, e = 'rgba(255,120,30,0.05)'; for (i = 0; i < s.length; i++) { var q = s.charAt(i); if (q === ',' || q === '.') { c.beginPath(); c.arc(p - l * 0.13, y + h - 1.5, l * 0.11, 0, 7); c.fillStyle = k; c.fill(); p += l * 0.14; } else { chiffre(c, q, p, y, l, h, k, e); p += l * 1.26; } } return p; }
  function noirEcran(l, h) { return function (c) { var g = c.createLinearGradient(0, 0, 0, h); g.addColorStop(0, '#0a0503'); g.addColorStop(1, '#050302'); c.fillStyle = g; c.fillRect(0, 0, l, h); }; }
  function navcom(i, com, nav) {
    return { l: 500, h: 100, fond: noirEcran(500, 100), cle: function (X) { return X.ilsFreq && i === 1 ? 'f' + X.ilsFreq : X.ils && i === 1 ? 'i' + rond(X.ilsDist * 10) : 'n'; }, dessin: function (c, X) {
      if (X.ilsFreq && i === 1) { nombre(c, com[0], 16, 19, 34, 62, 'rgba(255,140,40,0.62)'); nombre(c, X.ilsFreq, 268, 19, 34, 62, AMBRE); trait(c, 250, 10, 250, 90, 2, 'rgba(255,140,40,0.18)'); return; }
      nombre(c, com[0], 14, 32, 18, 44, AMBRE); nombre(c, com[1], 148, 40, 14, 36, 'rgba(255,140,40,0.62)'); nombre(c, nav[0], 274, 32, 18, 44, AMBRE); if (X.ils && i === 1) { nombre(c, X.ilsDist.toFixed(1), 404, 40, 14, 36, AMBRE); txt(c, X.ud.toUpperCase(), 482, 68, 14, AMBRE, 700); } else nombre(c, nav[1], 404, 40, 14, 36, 'rgba(255,140,40,0.62)');
      txt(c, 'COM', 30, 14, 14, 'rgba(255,150,50,0.8)', 700); txt(c, 'ATTENTE', 180, 14, 12, 'rgba(255,150,50,0.6)', 700); txt(c, 'NAV', 290, 14, 14, 'rgba(255,150,50,0.8)', 700); txt(c, X.ils && i === 1 ? 'DISTANCE ILS' : 'ATTENTE', 436, 14, 12, 'rgba(255,150,50,0.6)', 700); trait(c, 258, 10, 258, 90, 2, 'rgba(255,140,40,0.18)');
    } };
  }
  E.navcom1 = navcom(1, ['118.70', '121.70'], ['110.70', '113.40']); E.navcom2 = navcom(2, ['120.85', '129.35'], ['115.20', '109.55']);
  E.radio_simple = { l: 380, h: 90, fond: noirEcran(380, 90), cle: function (X) { return X.ilsFreq ? 'f' + X.ilsFreq : X.ils ? 'i' + rond(X.ilsDist * 10) : 'n'; }, dessin: function (c, X) {
    if (X.ilsFreq) { nombre(c, '123.50', 14, 16, 25, 56, 'rgba(255,140,40,0.62)'); nombre(c, X.ilsFreq, 200, 16, 25, 56, AMBRE); return; } nombre(c, '123.50', 16, 26, 24, 50, AMBRE); txt(c, 'COM', 34, 12, 13, 'rgba(255,150,50,0.8)', 700); if (X.ils) { nombre(c, X.ilsDist.toFixed(1), 222, 32, 18, 42, AMBRE); txt(c, 'DISTANCE ILS', 280, 12, 12, 'rgba(255,150,50,0.7)', 700); txt(c, X.ud.toUpperCase(), 352, 64, 16, AMBRE, 700); } else { nombre(c, '121.50', 222, 32, 18, 42, 'rgba(255,140,40,0.62)'); txt(c, 'ATTENTE', 276, 12, 12, 'rgba(255,150,50,0.6)', 700); } } };
  E.transpondeur = { l: 320, h: 80, fond: noirEcran(320, 80), cle: function (X) { return rond(X.alt / 100); }, dessin: function (c, X) { nombre(c, '7000', 14, 16, 25, 50, AMBRE); txt(c, 'ALT', 172, 24, 17, AMBRE, 700); txt(c, 'R', 172, 56, 17, 'rgba(255,150,50,0.8)', 700); var n = '00' + max(0, rond(X.alt * (X.metrique ? 3.28084 : 1) / 100)); nombre(c, n.slice(-3), 206, 20, 22, 42, AMBRE); } };
  E.horametre = { l: 220, h: 60, passif: true, fond: noirEcran(220, 60), cle: function (X) { return rond(X.temps / 36); }, dessin: function (c, X) { rouleaux(c, 0, 0, 220, 60, 18473 + X.temps / 360, 5, 46); } };
  E.compas = {
    l: 200, h: 96, passif: true, fond: function (c) { var g = c.createLinearGradient(0, 0, 200, 0); g.addColorStop(0, '#3c3a32'); g.addColorStop(0.25, '#d8d1b8'); g.addColorStop(0.5, '#ece6d0'); g.addColorStop(0.75, '#d8d1b8'); g.addColorStop(1, '#3c3a32'); c.fillStyle = g; c.fillRect(0, 0, 200, 96); }, cle: function (X) { return rond(X.cap) + '/' + rond(X.roul / 3); },
    dessin: function (c, X) { var i, x, n; c.save(); c.translate(100, 48); c.rotate(borne(X.roul, -18, 18) * -0.5 * RAD); c.translate(-100, -48); for (i = Math.ceil((X.cap - 50) / 10) * 10; i <= X.cap + 50; i += 10) { x = 100 + sin((i - X.cap) * RAD * 1.15) * 118; n = ((i % 360) + 360) % 360; trait(c, x, 66, x, 90, n % 30 ? 2.4 : 4.4, '#151515'); if (n % 30 === 0) txt(c, n % 90 ? '' + n / 10 : 'NESO'.charAt(n / 90), x, 40, 38, '#151515', 700); } c.restore(); trait(c, 100, 0, 100, 96, 3.4, ROUGE); }
  };

  GG.sim.cadrans = E;
  if (typeof module !== 'undefined' && module.exports) module.exports = E;
})(typeof self !== 'undefined' ? self : globalThis);
