/*
 * Ciel d’Azur — la vie du poste « amphibie » (Pélican, bombardier d’eau) pour cockpit.js : écrans, vieux cadrans, écope, largage, voyants.
 *
 *   GG.sim.postes.amphibie = { ecrans, relever(X, e, s, dt, fiche, loc), source(p, X, lire), feu(p, X, lire) }
 *
 * cockpit.js le lit à la création d’un poste dont meta.nom est la clé :
 *   ecrans   même contrat que ses propres écrans : { l, h, centre, fond(c, X), cle(X), dessin(c, X) } ; passe devant GG.sim.cadrans ;
 *   relever  range dans X, après les valeurs communes, ce que cet avion a de particulier (eau, hélices…) ; rien n’est alloué en vol ;
 *   source   rend la fonction qui donne la position 0..1 d’une pièce mobile, ou null pour laisser faire cockpit.js ;
 *   feu      rend la fonction qui donne l’éclat 0..1 d’un voyant, ou null.
 * À charger avec cockpit-cadrans.js (instruments à aiguilles), avant de créer le poste. Sans ces fichiers le poste se monte quand même, écrans noirs.
 *
 * État lu (tout est facultatif) : e.eau, e.ecope (l’eau entre), e.debitEau (> 0 : l’eau part), e.flotte, e.tours, e.regimes, e.compensateur, e.volets ;
 * e.commandes.ecope (true, false ou null = automatique), e.commandes.largage, e.commandes.volets.
 */
(function (racine) {
  'use strict';
  var GG = racine.GG = racine.GG || {}; GG.sim = GG.sim || {};
  var PI = Math.PI, RAD = PI / 180, sin = Math.sin, cos = Math.cos, min = Math.min, max = Math.max, abs = Math.abs, rond = Math.round;
  var BLANC = '#eef2f4', GRIS = '#8794a3', TRAIT = '#46525f', VERT = '#35e07a', CYAN = '#4fd6ff', AMBRE = '#ffae35', ROUGE = '#ff4436', EAU = '#2f8fe6', IVOIRE = '#efece0', DOUX = '#b9b7ad';
  function nb(v, d) { return typeof v === 'number' && isFinite(v) ? v : d; }
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function mel(a, b, t) { return a + (b - a) * t; }
  function virgule(v, d) { return v.toFixed(d).replace('.', ','); }
  function milliers(n) { n = '' + rond(n); return n.length > 3 ? n.slice(0, -3) + '\u202f' + n.slice(-3) : n; }
  function txt(c, s, x, y, t, k, al, g) { c.font = (g || 600) + ' ' + t + 'px "Helvetica Neue", Helvetica, Arial, sans-serif'; c.textAlign = al || 'center'; c.textBaseline = 'middle'; c.fillStyle = k || BLANC; c.fillText(s, x, y); }
  function trait(c, a, b, x, y, l, k) { c.beginPath(); c.moveTo(a, b); c.lineTo(x, y); c.lineWidth = l; c.strokeStyle = k; c.stroke(); }
  function poly(c, p, k, l, b) { c.beginPath(); c.moveTo(p[0], p[1]); for (var i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]); c.closePath(); if (k) { c.fillStyle = k; c.fill(); } if (l) { c.lineWidth = l; c.strokeStyle = b; c.stroke(); } }
  function arc(c, x, y, r, a, b, l, k) { c.beginPath(); c.arc(x, y, r, a - PI / 2, b - PI / 2); c.lineWidth = l; c.strokeStyle = k; c.stroke(); }
  function cadre(c, x, y, l, h, r, k, e, b) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + l, y, x + l, y + h, r); c.arcTo(x + l, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + l, y, r); c.closePath(); if (k) { c.fillStyle = k; c.fill(); } if (e) { c.lineWidth = e; c.strokeStyle = b; c.stroke(); } }
  function noirEcran(l, h) { return function (c) { c.fillStyle = '#04060a'; c.fillRect(0, 0, l, h); }; }

  /* ============================================================ écran central : moteurs, hélices, soute à eau */

  /* couple ou température : arc gradué, secteur plein, valeur en chiffres */
  function jauge(c, x, y, r, f, s, k, limite) {
    var i, a, q = borne(f, 0, 1.06), b = mel(-2.35, 1.35, q); arc(c, x, y, r, -2.35, mel(-2.35, 1.35, limite), 4, '#c9d2da'); arc(c, x, y, r, mel(-2.35, 1.35, limite), 1.55, 7, ROUGE);
    for (i = 0; i <= 5; i++) { a = mel(-2.35, 1.35, i / 5 * limite); trait(c, x + sin(a) * r, y - cos(a) * r, x + sin(a) * (r - 9), y - cos(a) * (r - 9), 3, '#c9d2da'); }
    c.beginPath(); c.moveTo(x, y); c.arc(x, y, r - 5, -2.35 - PI / 2, b - PI / 2); c.closePath(); c.fillStyle = 'rgba(90,110,130,.36)'; c.fill(); trait(c, x, y, x + sin(b) * (r + 6), y - cos(b) * (r + 6), 5, k);
    cadre(c, x + 2, y - r * 0.60, r * 1.12, r * 0.52, 2, '#04060a', 1.8, '#c9d2da'); txt(c, s, x + r * 1.06, y - r * 0.33, r * 0.44, k, 'right', 700);
  }
  var LIGNES = [['HÉLICE', function (X, k) { return '' + rond(X.helice[k] / 5) * 5; }], ['TURBINE %', function (X, k) { return virgule(X.m[k].n2, 1); }], ['DÉBIT kg/h', function (X, k) { return '' + rond(X.m[k].debit / 5) * 5; }], ['HUILE °C', function (X, k) { return '' + rond(X.huileTemp[k]); }]];

  var E = {};
  E.am_moteurs = {
    l: 563, h: 512, fond: noirEcran(563, 512),
    cle: function (X) { var s = X.cleEau + '/' + rond(X.volets * 60) + '/' + rond(X.train * 20) + '/' + rond(X.carb / 10) + X.cleAl, i; for (i = 0; i < 2; i++) s += '/' + rond(X.m[i].n1 * 4) + ',' + rond(X.m[i].egt / 3) + ',' + rond(X.helice[i] / 5) + (X.m[i].feu ? 'F' : ''); return s; },
    dessin: function (c, X) {
      var i, j, k, m, x, y, a, f = borne(X.eau / max(1, X.eauMax), 0, 1);
      txt(c, 'COUPLE %', 182, 14, 15, CYAN); txt(c, 'TEMP. °C', 182, 150, 15, CYAN);
      for (i = 0; i < 2; i++) {
        m = X.m[i]; x = 88 + i * 168; k = m.feu ? ROUGE : m.marche ? VERT : AMBRE; jauge(c, x, 82, 54, m.n1 / 100 * 0.90, '' + rond(m.n1), k, 0.90); jauge(c, x, 214, 50, m.egt / 840 * 0.90, '' + rond(m.egt), m.egt > 838 ? ROUGE : m.egt > 800 ? AMBRE : VERT, 0.90);
        txt(c, '' + (i + 1), x - 66, 34, 20, BLANC, 'center', 700); if (m.feu) { cadre(c, x - 30, 98, 60, 26, 3, ROUGE); txt(c, 'FEU', x, 112, 19, '#fff', 'center', 700); } else if (X.drapeau[i] > 0.5) txt(c, 'DRAPEAU', x, 112, 15, CYAN, 'center', 700); else if (X.inv > 0.05) txt(c, 'INVERSE', x, 112, 15, AMBRE, 'center', 700);
      }
      for (j = 0; j < 4; j++) { y = 288 + j * 25; txt(c, LIGNES[j][0], 182, y, 13, CYAN); txt(c, LIGNES[j][1](X, 0), 106, y, 19, VERT, 'right', 700); txt(c, LIGNES[j][1](X, 1), 302, y, 19, VERT, 'right', 700); }
      /* soute : la caisse se remplit à vue d’œil */
      trait(c, 344, 8, 344, 378, 1.5, TRAIT); txt(c, 'SOUTE À EAU', 455, 18, 18, BLANC, 'center', 700); var X0 = 372, L = 116, Y0 = 40, H = 210;
      c.save(); c.beginPath(); c.moveTo(X0, Y0); c.lineTo(X0 + L, Y0); c.lineTo(X0 + L, Y0 + H - 34); c.lineTo(X0 + L / 2 + 10, Y0 + H); c.lineTo(X0 + L / 2 - 10, Y0 + H); c.lineTo(X0, Y0 + H - 34); c.closePath(); c.save(); c.clip(); y = Y0 + H * (1 - f); c.fillStyle = '#0d2036'; c.fillRect(X0, Y0, L, H); if (f > 0.004) { c.fillStyle = EAU; c.fillRect(X0, y, L, H); c.fillStyle = 'rgba(255,255,255,.20)'; for (i = 0; i < 6; i++) { c.beginPath(); c.arc(X0 + 10 + i * 20, y + 1, 9, PI, 2 * PI); c.fill(); } } c.restore(); c.lineWidth = 3; c.strokeStyle = '#c9d2da'; c.stroke(); c.restore();
      for (i = 0; i <= 6; i++) { y = Y0 + H - H * i / 6; trait(c, X0 + L + 5, y, X0 + L + (i % 2 ? 11 : 17), y, 2.2, '#c9d2da'); if (i % 2 === 0) txt(c, i + ' t', X0 + L + 23, y + (i ? 2 : -4), 16, BLANC, 'left'); }
      if (X.ecopage) for (i = 0; i < 2; i++) { x = X0 + L / 2 - 26 + i * 52; poly(c, [x, Y0 + H - 6, x - 10, Y0 + H + 10, x + 10, Y0 + H + 10], CYAN); }
      if (X.largue) poly(c, [X0 + L / 2 - 26, Y0 + H + 2, X0 + L / 2 + 26, Y0 + H + 2, X0 + L / 2, Y0 + H + 18], AMBRE);
      k = X.largue ? AMBRE : X.ecopage ? CYAN : f > 0.985 ? VERT : f < 0.005 ? GRIS : BLANC; a = X.largue ? 'LARGAGE' : X.ecopage ? 'ÉCOPAGE' : f > 0.985 ? 'PLEIN' : f < 0.005 ? 'VIDE' : 'À BORD';
      cadre(c, 366, 276, 178, 28, 4, X.largue || X.ecopage || f > 0.985 ? k : null, 2, k); txt(c, a, 455, 291, 19, X.largue || X.ecopage || f > 0.985 ? '#04060a' : k, 'center', 700); txt(c, milliers(rond(X.eau / 10) * 10), 484, 327, 32, f > 0 ? BLANC : GRIS, 'right', 700); txt(c, 'litres', 492, 331, 16, GRIS, 'left');
      /* fenêtre de vitesse d’écopage, utile au ras de l’eau */
      var v0 = X.ecopeMin, v1 = X.ecopeMax, b = function (v) { return 366 + 178 * borne((v - v0 * 0.7) / (v1 * 1.25 - v0 * 0.7), 0, 1); }; c.fillStyle = '#1b232d'; c.fillRect(366, 350, 178, 8); c.fillStyle = '#1f9d57'; c.fillRect(b(v0), 350, b(v1) - b(v0), 8); x = b(X.vi); poly(c, [x, 349, x - 7, 340, x + 7, 340], X.vi >= v0 && X.vi <= v1 ? VERT : BLANC); txt(c, '' + rond(v0 / 5) * 5, b(v0), 370, 14, GRIS); txt(c, '' + rond(v1 / 5) * 5, b(v1), 370, 14, GRIS); txt(c, X.uv, 544, 370, 13, GRIS, 'right');
      trait(c, 10, 388, 553, 388, 1.5, TRAIT); trait(c, 318, 394, 318, 506, 1.5, TRAIT);
      /* messages */
      var A = X.alertes, u = 408; if (A.length) for (i = 0; i < min(4, A.length); i++, u += 26) txt(c, A[i].texte, 12, u, 18, A[i].niveau === 'alarme' ? ROUGE : A[i].niveau === 'alerte' ? AMBRE : VERT, 'left', 600);
      else { txt(c, X.flotte ? 'SUR L’EAU' : X.sol ? 'AU SOL' : 'SYSTÈMES NORMAUX', 12, u, 18, VERT, 'left'); if (X.haut < X.hautEau && !X.sol && X.eau < X.eauMax * 0.98) txt(c, X.train < 0.02 ? 'TRAIN RENTRÉ : PRÊT POUR L’EAU' : 'TRAIN SORTI : PAS SUR L’EAU', 12, u + 26, 17, X.train < 0.02 ? CYAN : AMBRE, 'left'); }
      /* volets, train, carburant */
      txt(c, 'VOLETS', 332, 408, 14, GRIS, 'left'); poly(c, [332, 434, 368, 426, 404, 431, 404, 438, 336, 439], '#c9d2da'); c.save(); c.translate(408 + 8 * X.volets, 434); c.rotate(X.volets * 38 * RAD); poly(c, [0, -4, 34, 0, 0, 4], X.volets > 0.01 ? CYAN : '#c9d2da'); c.restore(); txt(c, X.volets < 0.01 ? '0' : rond(X.volets * X.voletsMax) + '°', 500, 430, 22, X.volets < 0.01 ? BLANC : CYAN, 'center', 700);
      for (i = 0; i < 3; i++) poly(c, [332 + i * 30, 455, 356 + i * 30, 455, 344 + i * 30, 473], X.train > 0.98 ? VERT : X.train < 0.02 ? EAU : null, 2, X.train > 0.98 ? VERT : X.train < 0.02 ? CYAN : ROUGE); txt(c, X.train > 0.98 ? 'TERRE' : X.train < 0.02 ? 'MER' : 'EN MOUVEMENT', 432, 465, X.train > 0.02 && X.train < 0.98 ? 13 : 17, X.train > 0.98 ? VERT : X.train < 0.02 ? CYAN : AMBRE, 'left', 700);
      txt(c, 'CARBURANT', 332, 494, 14, GRIS, 'left'); txt(c, milliers(rond(X.carb / 10) * 10) + ' kg', 553, 494, 20, X.essence < 0.12 ? AMBRE : VERT, 'right', 700);
    }
  };

  /* ============================================================ écran du pylône : l’avion vu de dessus et ses circuits */
  var FUS = [300, 26, 320, 14, 340, 26, 352, 70, 352, 190, 340, 262, 328, 292, 312, 292, 300, 262, 288, 190, 288, 70];
  E.am_systemes = {
    l: 640, h: 512,
    fond: function (c) {
      noirEcran(640, 512)(c); var k = '#5b6977'; poly(c, [18, 92, 288, 82, 288, 138, 18, 126], '#0d131a', 2.4, k); poly(c, [622, 92, 352, 82, 352, 138, 622, 126], '#0d131a', 2.4, k); poly(c, [250, 268, 390, 268, 384, 290, 256, 290], '#0d131a', 2, k); poly(c, FUS, '#101820', 2.6, k);
      txt(c, 'CARBURANT', 16, 20, 18, BLANC, 'left', 700); txt(c, 'EAU', 624, 20, 18, BLANC, 'right', 700); trait(c, 10, 306, 630, 306, 1.5, TRAIT); txt(c, 'HYDRAULIQUE', 16, 326, 18, BLANC, 'left', 700); txt(c, 'ÉLECTRICITÉ', 330, 326, 18, BLANC, 'left', 700); trait(c, 312, 316, 312, 502, 1.5, TRAIT);
    },
    cle: function (X) { return X.cleEau + '/' + rond(X.rg / 10) + '/' + rond(X.rd / 10) + '/' + X.cleSys + X.drapeau[0].toFixed(1) + X.drapeau[1].toFixed(1) + X.m[0].marche + X.m[1].marche + X.m[0].robinet + X.m[1].robinet + X.train.toFixed(1) + rond(X.debit / 10); },
    dessin: function (c, X) {
      var i, x, y, k, f, m, q, on, p;
      for (i = 0; i < 2; i++) {
        /* réservoir d’aile */
        q = i ? X.rd : X.rg; f = borne(q / max(1, X.capG), 0, 1); x = i ? 456 : 34; cadre(c, x, 95, 150, 32, 4, '#0a1510', 2, '#c9d2da'); c.fillStyle = 'rgba(53,224,122,.34)'; c.fillRect(i ? x + 2 : x + 148 - 146 * f, 97, 146 * f, 28); txt(c, milliers(rond(q / 10) * 10) + ' kg', x + 75, 112, 20, f < 0.12 ? AMBRE : VERT, 'center', 700);
        /* moteur, hélice, robinet */
        m = X.m[i]; x = i ? 420 : 220; k = m.feu ? ROUGE : m.marche ? VERT : AMBRE; cadre(c, x - 17, 58, 34, 78, 9, '#101820', 2.6, k); txt(c, '' + (i + 1), x, 92, 24, k, 'center', 700); if (X.drapeau[i] > 0.5) trait(c, x, 32, x, 56, 5, CYAN); else { trait(c, x - 38, 53, x + 38, 53, 5, k); } on = m.robinet; c.beginPath(); c.arc(x, 150, 10, 0, 7); c.lineWidth = 2.4; c.strokeStyle = on ? VERT : AMBRE; c.stroke(); if (on) trait(c, x - 9, 150, x + 9, 150, 2.4, VERT); else trait(c, x, 141, x, 159, 2.4, AMBRE);
        on = X.pompes[i ? 2 : 0]; x = i ? 531 : 109; cadre(c, x - 13, 140, 26, 24, 3, on ? 'rgba(53,224,122,.25)' : null, 2.2, on ? VERT : AMBRE); if (on) trait(c, x, 158, x, 146, 2.4, VERT); else trait(c, x - 8, 152, x + 8, 152, 2.4, AMBRE); trait(c, i ? 430 : 122, 150, i ? 518 : 210, 150, 2.4, on ? VERT : TRAIT);
      }
      txt(c, 'DÉBIT', 16, 196, 15, GRIS, 'left'); txt(c, rond(X.debit / 10) * 10 + ' kg/h', 76, 196, 19, VERT, 'left', 700); txt(c, 'TOTAL', 16, 224, 15, GRIS, 'left'); txt(c, milliers(rond(X.carb / 10) * 10) + ' kg', 76, 224, 22, X.essence < 0.12 ? AMBRE : VERT, 'left', 700);
      /* soutes avant et arrière, portes, écope */
      f = borne(X.eau / max(1, X.eauMax), 0, 1); for (i = 0; i < 2; i++) { y = 78 + i * 76; cadre(c, 298, y, 44, 66, 4, '#0d2036', 2.2, '#c9d2da'); c.fillStyle = EAU; c.fillRect(300, y + 2 + 62 * (1 - f), 40, 62 * f); k = X.largue ? AMBRE : TRAIT; if (X.largue) { trait(c, 290, y + 8, 278, y + 58, 4, k); trait(c, 350, y + 8, 362, y + 58, 4, k); } else { trait(c, 292, y + 6, 292, y + 60, 4, VERT); trait(c, 348, y + 6, 348, y + 60, 4, VERT); } txt(c, i ? 'ARR' : 'AV', 320, y + 34, 15, BLANC, 'center', 700); }
      txt(c, milliers(rond(X.eau / 10) * 10) + ' L', 624, 196, 22, f > 0 ? '#7cc4ff' : GRIS, 'right', 700); txt(c, 'PORTES', 546, 224, 15, GRIS, 'right'); txt(c, X.largue ? 'OUVERTES' : 'FERMÉES', 624, 224, 13, X.largue ? AMBRE : VERT, 'right', 700); txt(c, 'ÉCOPE', 546, 248, 15, GRIS, 'right'); txt(c, X.ecopeSortie > 0.5 ? 'SORTIE' : 'RENTRÉE', 624, 248, 13, X.ecopeSortie > 0.5 ? CYAN : VERT, 'right', 700); poly(c, [312, 236, 328, 236, 324, 252, 316, 252], X.ecopeSortie > 0.5 ? CYAN : '#26313c', 2, X.ecopeSortie > 0.5 ? CYAN : '#5b6977');
      /* hydraulique : deux circuits */
      for (i = 0; i < 2; i++) { x = 62 + i * 112; p = X.hyd[i]; k = p < 130 ? AMBRE : VERT; cadre(c, x - 38, 342, 76, 32, 4, null, 2.2, k); txt(c, 'POMPE ' + 'AB'.charAt(i), x, 359, 14, k, 'center', 700); trait(c, x, 374, x, 410, 3, k); poly(c, [x, 374, x - 7, 388, x + 7, 388], k); txt(c, '' + rond(p), x - 6, 428, 25, k, 'center', 700); txt(c, 'bar', x + 28, 431, 13, GRIS, 'left'); c.fillStyle = '#1b232d'; c.fillRect(x - 38, 450, 76, 11); c.fillStyle = k; c.fillRect(x - 38, 450, 76 * X.hydQ[i], 11); }
      txt(c, 'VOLETS · TRAIN · FREINS · PORTES', 118, 486, 13, GRIS); trait(c, 256, 342, 256, 462, 1.2, '#26313c');
      /* électricité */
      for (i = 0; i < 2; i++) { x = 380 + i * 96; on = X.gen[i]; k = on ? VERT : AMBRE; cadre(c, x - 38, 342, 76, 32, 4, null, 2.2, k); txt(c, 'ALT. ' + (i + 1), x, 359, 14, k, 'center', 700); trait(c, x, 374, x, 398, 2.6, on ? VERT : TRAIT); } trait(c, 340, 398, 624, 398, 4, X.volts > 90 || X.bat > 23 ? VERT : AMBRE); cadre(c, 548, 342, 76, 32, 4, null, 2.2, CYAN); txt(c, 'BATT.', 586, 359, 14, CYAN, 'center', 700); trait(c, 586, 374, 586, 398, 2.6, CYAN);
      txt(c, 'RÉSEAU', 340, 426, 15, GRIS, 'left'); txt(c, rond(X.volts) + ' V', 624, 426, 20, X.volts > 90 ? VERT : AMBRE, 'right', 700); txt(c, 'BATTERIE', 340, 456, 15, GRIS, 'left'); txt(c, virgule(X.bat, 1) + ' V', 624, 456, 20, X.bat > 23 ? VERT : AMBRE, 'right', 700); txt(c, 'TRAIN', 340, 486, 15, GRIS, 'left'); txt(c, X.train > 0.98 ? 'SORTI — TERRE' : X.train < 0.02 ? 'RENTRÉ — MER' : 'EN MOUVEMENT', 624, 486, 17, X.train > 0.98 ? VERT : X.train < 0.02 ? CYAN : AMBRE, 'right', 700);
    }
  };

  /* ============================================================ petits cadrans d’origine, faces un peu jaunies */
  function rayon(c, a, r0, r1, l, k) { var s = sin(a), q = -cos(a); trait(c, s * r0, q * r0, s * r1, q * r1, l, k); }
  function face(c) { c.fillStyle = '#050505'; c.fillRect(-128, -128, 256, 256); var g = c.createRadialGradient(0, 10, 10, 0, 6, 128); g.addColorStop(0, '#212120'); g.addColorStop(0.75, '#191918'); g.addColorStop(1, '#050505'); c.beginPath(); c.arc(0, 0, 127, 0, 7); c.fillStyle = g; c.fill(); }
  function secteurV(c, a, b, k) { c.beginPath(); c.arc(0, 0, 113, a - PI / 2, b - PI / 2); c.lineWidth = 11; c.strokeStyle = k; c.stroke(); }
  function bord(c) { var g = c.createRadialGradient(0, 7, 104, 0, 4, 131); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.55, 'rgba(0,0,0,0.12)'); g.addColorStop(1, 'rgba(0,0,0,0.66)'); c.beginPath(); c.arc(0, 0, 128, 0, 7); c.fillStyle = g; c.fill(); }
  function aiguille(c, x, a, r, l, k) {
    c.save(); c.translate(x + 3, 6); c.rotate(a); poly(c, [-l, 26, -l * 0.8, -r * 0.8, 0, -r, l * 0.8, -r * 0.8, l, 26], 'rgba(0,0,0,0.42)'); c.restore();
    c.save(); c.translate(x, 0); c.rotate(a); poly(c, [-l * 0.9, 26, -l * 0.6, 0, l * 0.6, 0, l * 0.9, 26], '#26272a'); poly(c, [-l, 0, -l * 0.8, -r * 0.8, 0, -r, l * 0.8, -r * 0.8, l, 0], k || IVOIRE); c.beginPath(); c.arc(0, 0, 13, 0, 7); c.fillStyle = '#2c2d30'; c.fill(); c.beginPath(); c.arc(0, 0, 5, 0, 7); c.fillStyle = '#0c0c0d'; c.fill(); c.restore();
  }
  /* un secteur : v0 → −130°, v1 → +130° */
  function simple(titre, unite, v0, v1, pas, texte, zones, valeur, fin) {
    var A = function (v) { return mel(-2.27, 2.27, borne((v - v0) / (v1 - v0), -0.02, 1.02)); }; fin = fin || 40;
    return { l: 256, h: 256, centre: true, cle: function (X) { return '' + rond(valeur(X) / (v1 - v0) * 200); },
      fond: function (c, X) { face(c); zones.forEach(function (z) { secteurV(c, A(z[0]), A(z[1]), z[2]); }); var n = rond((v1 - v0) / pas), i, v, a; for (i = 0; i <= n * 2; i++) { v = v0 + i * pas / 2; a = A(v); rayon(c, a, 119, i % 2 ? 104 : 96, i % 2 ? 3 : 5.5, IVOIRE); if (i % 2 === 0) txt(c, texte(v), sin(a) * 73, -cos(a) * 73, 29, IVOIRE, 'center', 700); } txt(c, titre, 0, 48, 21, DOUX, 'center', 700); txt(c, unite, 0, 82, 20, DOUX, 'center', 700); },
      dessin: function (c, X) { aiguille(c, 0, A(valeur(X)), 100, 7.5); bord(c); } };
  }
  /* deux aiguilles face à face */
  function double(titre, g, d, zg, zd, vg, vd) {
    var A = function (v) { return mel(2.45, 0.62, borne(v, -0.02, 1.02)); };
    return { l: 256, h: 256, centre: true, cle: function (X) { return rond(vg(X) * 90) + '/' + rond(vd(X) * 90); },
      fond: function (c) { face(c); secteurV(c, -A(zg[0]), -A(zg[1]), '#2f9e4c'); secteurV(c, A(zd[1]), A(zd[0]), '#2f9e4c'); rayon(c, -A(zg[2]), 124, 92, 8, '#d8281e'); rayon(c, A(zd[2]), 124, 92, 8, '#d8281e'); for (var i = 0; i <= 6; i++) { rayon(c, -A(i / 6), 119, i % 3 ? 104 : 94, i % 3 ? 3 : 6, IVOIRE); rayon(c, A(i / 6), 119, i % 3 ? 104 : 94, i % 3 ? 3 : 6, IVOIRE); } txt(c, g, -38, 78, 25, IVOIRE, 'center', 700); txt(c, d, 38, 78, 25, IVOIRE, 'center', 700); txt(c, titre, 0, -78, 24, DOUX, 'center', 700); },
      dessin: function (c, X) { aiguille(c, -15, -A(vg(X)), 88, 7); aiguille(c, 15, A(vd(X)), 88, 7); bord(c); } };
  }
  E.am_huile1 = double('MOTEUR 1', 'BAR', '°C', [0.42, 0.82, 0.94], [0.36, 0.78, 0.92], function (X) { return X.m[0].huile / 6; }, function (X) { return X.huileTemp[0] / 130; });
  E.am_huile2 = double('MOTEUR 2', 'BAR', '°C', [0.42, 0.82, 0.94], [0.36, 0.78, 0.92], function (X) { return X.m[1].huile / 6; }, function (X) { return X.huileTemp[1] / 130; });
  E.am_hydro = double('PRESSION', 'A', 'B', [0.60, 0.88, 0.96], [0.60, 0.88, 0.96], function (X) { return X.hyd[0] / 260; }, function (X) { return X.hyd[1] / 260; });
  E.am_volts = simple('BATTERIE', 'VOLTS', 18, 32, 2, function (v) { return v % 4 ? '' : '' + v; }, [[24, 29, '#2f9e4c'], [30, 32, '#d8281e']], function (X) { return X.bat; });
  E.am_eau = simple('SOUTE', '× 1000 L', 0, 6, 1, function (v) { return '' + v; }, [[0, 0.4, '#e8b420'], [5.8, 6, '#2f9e4c']], function (X) { return X.eau / 1000; });
  E.am_volets = {
    l: 256, h: 256, centre: true, cle: function (X) { return '' + rond(X.volets * 120); },
    fond: function (c) { face(c); var N = ['0', 'ÉCOP.', 'DÉC.', 'PLEINS'], i, a; for (i = 0; i < 4; i++) { a = mel(-0.95, 2.5, i / 3); rayon(c, a, 119, 92, 6, IVOIRE); txt(c, N[i], sin(a) * (i ? 62 : 70), -cos(a) * (i ? 68 : 70), i ? 22 : 30, IVOIRE, 'center', 700); } secteurV(c, mel(-0.95, 2.5, 0.27), mel(-0.95, 2.5, 0.40), '#3a86d8'); txt(c, 'VOLETS', -46, 62, 22, DOUX, 'center', 700); },
    dessin: function (c, X) { aiguille(c, 0, mel(-0.95, 2.5, borne(X.volets, 0, 1)), 102, 8); bord(c); }
  };

  /* ============================================================ valeurs propres à l’avion */
  function relever(X, e, s, dt, fiche, loc) {
    var kv = X.metrique ? 3.6 : 1.943844, com = e.commandes, v = fiche.vitesses && fiche.vitesses.ecope || [33.4, 56.6], se = s && s.etat && s.etat.moteurs, i, t, f, larg;
    if (!X.helice) { X.helice = [0, 0]; X.drapeau = [0, 0]; X.huileTemp = [15, 15]; X.tLargue = 0; X.ecopeSortie = 0; X.eauAvant = null; X.vitesseEau = 0; }
    X.capG = X.capRes; X.capC = 0; X.ecopeMin = v[0] * kv; X.ecopeMax = v[1] * kv; X.hautEau = X.metrique ? 150 : 500; X.flotte = !!e.flotte;
    for (i = 0; i < 2; i++) {
      t = se && se[i]; f = X.drapeau[i] = t ? borne(nb(t.drapeau, 0), 0, 1) : lireLocal(loc, 'moteur' + (i + 1) + '.drapeau') ? 1 : 0; X.huileTemp[i] = t ? nb(t.huileTemp, 15) : 78;
      /* l’hélice tourne à vitesse constante ; moteur coupé, elle moulinette, puis s’arrête en drapeau */
      X.helice[i] = (X.m[i].marche ? nb(e.tours, mel(720, 1200, borne(X.n1 * 1.6, 0, 1))) : min(520, X.vi / kv * 6)) * (1 - f);
    }
    X.ecopage = e.ecope === true; f = com ? com.ecope : loc.ecope; f = f === true || f === 1 || (f === null || f === undefined) && (X.ecopage || X.flotte && X.eau < X.eauMax && X.gaz > 0.3) || X.ecopage ? 1 : 0; X.ecopeSortie = f;
    if (X.eauAvant === null) X.eauAvant = X.eau; larg = com && com.largage && X.eau > 0 || nb(e.debitEau, 0) > 1 || e.largage === true || dt > 0 && X.eauAvant - X.eau > dt * 40; X.eauAvant = X.eau; X.tLargue = larg ? 0.8 : max(0, X.tLargue - dt); X.largue = X.tLargue > 0;
    /* embruns : l’étrave soulève l’eau quand la coque déjauge, davantage pendant l’écopage */
    f = X.flotte ? borne((X.vsol / kv - 6) / 20, 0, 1) * (X.ecopage ? 0.62 : 0.42) : 0; X.embrun = nb(X.embrun, 0) + (f - nb(X.embrun, 0)) * min(1, dt * (f > nb(X.embrun, 0) ? 3 : 0.5));
    X.compens = borne(0.5 + 0.5 * nb(e.compensateur, 0), 0, 1); X.cleEau = rond(X.eau / 25) + (X.ecopage ? 'e' : '') + (X.largue ? 'l' : '') + (X.ecopeSortie ? 's' : '') + (X.flotte ? 'f' : '') + rond(X.vi / 2);
  }
  function lireLocal(l, k) { return l && l[k] === true; }

  function source(p, X) {
    var n = p.nom, m = /^helice\d\.(\d)$/.exec(n), k;
    if (m) { k = +m[1] - 1; return function () { return X.drapeau ? 1 - X.drapeau[k] : 1; }; }
    if (n === 'ecope') return function () { return X.ecopeSortie || 0; };
    if (n === 'largage' || n.indexOf('largage.volant') === 0) return function () { return X.largue ? 1 : 0; };
    if (n.indexOf('compens') === 0) return function () { return X.compens === undefined ? 0.5 : X.compens; };
    return null;
  }
  function feu(p, X) {
    switch (p.nom) {
      case 'ecope.feu': return function () { return X.ecopage ? 1 : 0; };
      case 'eau.plein.feu': return function () { return X.eauMax > 0 && X.eau > X.eauMax * 0.985 ? 1 : 0; };
      case 'eau.portes.feu': return function () { return X.largue ? 1 : 0; };
      case 'eau.vide.feu': return function () { return X.eau < 30 ? 1 : 0; };
    }
    if (/^train\.eau\d$/.test(p.nom)) return function () { return X.train < 0.02 ? 1 : 0; };
    return null;
  }

  GG.sim.postes = GG.sim.postes || {};
  GG.sim.postes.amphibie = { ecrans: E, relever: relever, source: source, feu: feu };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.postes.amphibie;
})(typeof self !== 'undefined' ? self : globalThis);
