/*
 * GGgames — jeux 3D : le son (moteurs, vent, roulement, alarmes, radio).
 *
 * Tout est calculé, sauf les voitures de « Corniche » : leurs moteurs et leurs clignotants sont de VRAIS
 * enregistrements (voir vrais() et le § 3 bis), et le calcul n'y sert que de secours. Deux étages :
 *  1. des TABLES (boucles et bruitages) fabriquées en JavaScript pur, une fois,
 *     à partir de la physique du bruit — explosions des cylindres dans les
 *     résonances de l'échappement, passages de pales, raies de soufflante,
 *     bruits d'écoulement. Les boucles se referment exactement (calcul
 *     circulaire) : aucun raccord audible ;
 *  2. un GRAPHE Web Audio qui mélange ces boucles comme dans un studio : trois
 *     boucles par moteur à explosion (ralenti, mi-régime, plein régime), en
 *     phase et en fondu, lues à la vitesse du vrai régime ; filtre de cabine ;
 *     limiteur doux. maj() ne crée ni nœud ni objet en régime établi.
 *
 *   var s = GG.sim.sons.creer()              branché sur les réglages Sons / volume ;
 *                                            muet (et sans erreur) si coupé, absent, ou dans Node
 *   s.moteur(type, options)                  'piston' | 'turboprop' | 'jet' | 'auto4' | 'auto6' | 'electrique'
 *                                            ou un avion : 'cigale' | 'mistral' | 'pelican' | 'comete' | 'zenith' ; null = aucun
 *                                            options.vrais = id d'une voiture : son moteur enregistré s'il est là, sinon le calculé
 *   s.demarrer({volume, delai, interieur, court}) → secondes   le démarreur, puis le moteur qui prend (rien pour une électrique, sauf un vrai bruit de mise
 *                                            en route) ; court : le démarreur ne tourne que ce temps-là (elle repart après avoir calé)
 *   s.maj(etat)                              à chaque image, voir ETAT ci-dessous
 *   s.jouer(nom, {volume, hauteur, pan, delai})   → true si le son part ; noms : GG.sim.sons.noms
 *                                            ('train' et 'volets' : sans effet si maj() reçoit leur position, le
 *                                            mouvement s'entend déjà ; 'touche' : volume selon la dureté du contact)
 *   s.dire(texte)                            voix de la tour (si une voix française locale existe)
 *   s.pause(bool) ; s.detruire()
 *   s.stats()                                {actif, sources, noeuds, contexte}
 *
 *   GG.sim.sons.vrais(id, paquet) → bool     range les enregistrements d'une voiture (ou 'circulation'), dépliés par GG.sim.outils.lirePaquet ;
 *                                            vrais(id) : sont-ils là ? vrais.refus : pourquoi un paquet a été refusé
 *   GG.sim.sons.preparer(type[, sec[, options]]) → Promise     calcule les boucles à l'avance, par petites tranches ; sec (voitures) : sans la pluie ni le tonnerre ;
 *                                            options comme pour s.moteur : ce que les vrais sons remplacent n'est pas calculé ; options.attendu : ni ce qu'ils
 *                                            remplaceront peut-être (rappeler preparer sans « attendu » quand on sait s'ils sont là)
 *   GG.sim.sons.rendre(scenario, secondes) → Promise<AudioBuffer>   rendu hors ligne (analyse, tests)
 *   GG.sim.sons.table(nom) → {fe, canaux}    une boucle ou un bruitage brut (marche dans Node)
 *   GG.sim.sons.dire(texte), GG.sim.sons.voix(bool)
 *
 * ETAT (tout est facultatif ; booléens et 0..1 acceptés partout) :
 *   vol : l'état d'avion-vol.js ; tout ce qui n'est pas donné ci-dessous y est lu. En vol, il suffit donc de
 *         s.maj({vol: a, interieur: 1, surface: …, pluie: …}) avec le même objet à chaque image,
 *   regime 0..1 (fraction du régime maximal, 0 = arrêté, comme a.regime), tours (tr/min, ou N1 en % pour un
 *   réacteur ; prioritaire), charge 0..1 (puissance demandée ; défaut : déduite du régime),
 *   marche (false = moteur coupé ; l'hélice brasse encore l'air), vitesse (air, m/s), vitesseSol (m/s ; défaut : vitesse),
 *   interieur 0..1 (1 = cockpit), distance (m, caméra extérieure), doppler (1 = aucun),
 *   volets 0..1, train 0..1, aerofreins 0..1, inverseurs 0..1 (positions : le vérin, les moteurs de
 *   volets et les verrous s'entendent tout seuls quand elles bougent),
 *   sol 0..1 (roues au sol), surface ('piste' | 'herbe' | 'terre'…), freins 0..1, glisse 0..1 (pneus),
 *   flotte (sur l'eau), ecope 0..1, pluie 0..1, decrochage 0..1, avertisseur (force l'alarme),
 *   survitesse (bool), terrain (bool), ou alarme : null | 'terrain' | 'survitesse',
 *   rapport (voiture : un changement coupe les gaz un instant, et fait claquer la boîte calculée),
 *   auto (voiture : le sol, le toit, le tunnel, la voiture d'à côté ; voir Graphe.voiture).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var TOUR = Math.PI * 2;

  function rien() {}
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) {
    if (typeof v === 'number') return v === v && v !== Infinity && v !== -Infinity ? v : d;
    return v === true ? 1 : v === false ? 0 : d;
  }
  function part(v, d) { return borne(nb(v, d), 0, 1); }
  function hasard(graine) { // même suite que GG.sim.outils.hasard (fichier utilisable seul)
    var a = graine >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /* ================================================================
   * 1. Boîte à outils de synthèse (tableaux de nombres, sans Web Audio)
   *    « boucle » = calcul circulaire : ce qui dépasse la fin revient au début
   * ================================================================ */

  var FE = 32000;        // bruits et bruitages
  var FE_MOTEUR = 24000; // boucles de moteur (rien d'utile au-dessus de 10 kHz)

  /* filtre du second ordre (formules de R. Bristow-Johnson) */
  function coef(type, f, q, fe, db) {
    var w = TOUR * Math.min(f, fe * 0.47) / fe, c = Math.cos(w), s = Math.sin(w) / (2 * q), a0, b0, b1, b2, a1, a2;
    if (type === 'pic') {
      var g = Math.pow(10, db / 40);
      a0 = 1 + s / g; b0 = 1 + s * g; b1 = -2 * c; b2 = 1 - s * g; a1 = -2 * c; a2 = 1 - s / g;
    } else {
      a0 = 1 + s; a1 = -2 * c; a2 = 1 - s;
      if (type === 'bas') { b1 = 1 - c; b0 = b2 = b1 / 2; }
      else if (type === 'haut') { b1 = -(1 + c); b0 = b2 = -b1 / 2; }
      else { b0 = s; b1 = 0; b2 = -s; } // bande
    }
    return [b0 / a0, b1 / a0, b2 / a0, a1 / a0, a2 / a0];
  }
  function filtrer(d, type, f, q, fe, db, boucle) {
    var k = coef(type, f, q, fe, db), b0 = k[0], b1 = k[1], b2 = k[2], a1 = k[3], a2 = k[4];
    var z1 = 0, z2 = 0, n = d.length, i, x, y;
    // boucle : on lance le filtre sur la fin du tableau pour qu'il arrive au début déjà « en route »
    if (boucle) for (i = Math.max(0, n - Math.ceil(fe * 0.35)); i < n; i++) { x = d[i]; y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; }
    for (i = 0; i < n; i++) { x = d[i]; y = b0 * x + z1; z1 = b1 * x - a1 * y + z2; z2 = b2 * x - a2 * y; d[i] = y; }
    return d;
  }

  function efficace(d) { var s = 0, i; for (i = 0; i < d.length; i++) s += d[i] * d[i]; return Math.sqrt(s / d.length); }
  function niveler(d, cible) { var e = efficace(d), k = e > 0 ? cible / e : 0; for (var i = 0; i < d.length; i++) d[i] *= k; return d; }
  function creter(d, cible) {
    var m = 0, i; for (i = 0; i < d.length; i++) { var a = d[i] < 0 ? -d[i] : d[i]; if (a > m) m = a; }
    var k = m > 0 ? cible / m : 0; for (i = 0; i < d.length; i++) d[i] *= k; return d;
  }
  function ajouter(d, s, k) { for (var i = 0; i < d.length; i++) d[i] += s[i % s.length] * k; return d; }

  /* bruits de base, circulaires, 4 s : tout le reste se taille dedans */
  var bruits = {};
  function bruit(type) {
    if (bruits[type]) return bruits[type];
    var n = FE * 4, d = new Float32Array(n), i, r;
    if (type === 'blanc') {
      r = hasard(1789);
      for (i = 0; i < n; i++) d[i] = r() * 2 - 1;
    } else { // rose (−3 dB par octave), méthode de Paul Kellet, lancée avant le début
      var b = bruit('blanc'), b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
      for (i = -FE; i < n; i++) {
        var w = b[i < 0 ? i + n : i];
        b0 = 0.99886 * b0 + w * 0.0555179; b1 = 0.99332 * b1 + w * 0.0750759; b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856; b4 = 0.55 * b4 + w * 0.5329522; b5 = -0.7616 * b5 - w * 0.016898;
        if (i >= 0) d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      }
    }
    bruits[type] = d;
    return d;
  }
  /* copie d'un bruit, décalée (deux copies décalées = deux oreilles indépendantes) */
  function prendre(type, n, depart) {
    var s = bruit(type), d = new Float32Array(n), m = s.length, j = Math.floor(depart * m) % m;
    if (n % m) { // plus court que la source : on referme par un fondu croisé
      var f = Math.min(n >> 2, 4096), i, k;
      for (i = 0; i < n; i++) d[i] = s[(j + i) % m];
      for (i = 0; i < f; i++) { k = i / f; d[i] = d[i] * Math.sqrt(k) + s[(j + n + i) % m] * Math.sqrt(1 - k); }
    } else for (i = 0; i < n; i++) d[i] = s[(j + i) % m];
    return d;
  }

  /* résonance amortie frappée à l'instant t0 (s) */
  function mode(d, fe, t0, f, tau, a, boucle) {
    var n = d.length, x0 = t0 * fe, i0 = Math.ceil(x0), fr = i0 - x0, w = TOUR * f / fe;
    var r = Math.exp(-1 / (tau * fe)), m = Math.ceil(tau * fe * 6.5), c = 2 * r * Math.cos(w), r2 = r * r;
    var e = a * Math.pow(r, fr), y0 = e * Math.sin(w * fr), y1 = e * r * Math.sin(w * (fr + 1)), y, j, k;
    if (f > fe * 0.45) return;
    j = i0;
    if (boucle) { j %= n; if (j < 0) j += n; } else if (j < 0 || j >= n) return;
    for (k = 0; k < m; k++) {
      d[j] += y0;
      if (++j >= n) { if (!boucle) return; j = 0; }
      y = c * y1 - r2 * y0; y0 = y1; y1 = y;
    }
  }
  /* bouffée de bruit : montée « att », extinction « tau » (s) */
  function bouffee(d, fe, t0, a, att, tau, src, dep, boucle) {
    var n = d.length, j = Math.ceil(t0 * fe), m = Math.ceil((att + tau * 6) * fe), ms = src.length, q = Math.floor(dep * ms) % ms, k;
    var ka = 1 / Math.max(1, att * fe), r = Math.exp(-1 / (tau * fe)), e = a, g;
    if (boucle) { j %= n; if (j < 0) j += n; } else if (j < 0) return;
    for (k = 0; k < m; k++) {
      if (j >= n) { if (!boucle) return; j = 0; }
      g = k * ka; if (g > 1) g = 1; else g = g * g * (3 - 2 * g);
      if (g === 1) e *= r;
      d[j++] += src[q] * e * g;
      if (++q >= ms) q = 0;
    }
  }
  /* raie vivante : « cycles » périodes par boucle, dont la phase et le niveau flottent lentement */
  function raie(d, cycles, a, flou, vie, graine) {
    var n = d.length, r = hasard(graine), P = 32, m = n / P, i, k, j, ph = [], am = [], N = 5, f = [], g = [], x0, x1, y0, y1, c, s, dc, ds, q, u, q1;
    for (j = 0; j < N; j++) { f[j] = 1 + Math.floor(r() * 5) + j * 3; g[j] = f[j] + 1 + j; ph[j] = r() * TOUR; am[j] = r() * TOUR; }
    function phase(u) { var s = 0; for (j = 0; j < N; j++) s += Math.sin(TOUR * f[j] * u + ph[j]) / (1 + j * 0.6); return s * flou; }
    function vieA(u) { var s = 0; for (j = 0; j < N; j++) s += Math.sin(TOUR * g[j] * u + am[j]); return Math.max(0, 1 + s * vie / 2); }
    var dep = r() * TOUR, w = TOUR * cycles / n;
    x0 = phase(0); y0 = vieA(0);
    for (i = 0; i < m; i++) {
      x1 = phase((i + 1) / m); y1 = vieA((i + 1) / m);
      q = w * i * P + dep + x0; s = Math.sin(q); c = Math.cos(q);
      q = w + (x1 - x0) / P; ds = Math.sin(q); dc = Math.cos(q); // rotation : quatre sinus par bloc au lieu d'un par point
      u = a * y0; q = a * (y1 - y0) / P;
      for (k = i * P, j = k + P; k < j; k++) { d[k] += u * s; u += q; q1 = s * dc + c * ds; c = c * dc - s * ds; s = q1; }
      x0 = x1; y0 = y1;
    }
  }
  /* souffle balayé : bruit dans un filtre passe-bande dont la fréquence glisse (portes, gerbes, frôlements) */
  function balayage(d, fe, t0, dur, a, forme, f0, f1, q, dep) {
    var s = bruit('blanc'), m = s.length, j = Math.floor(dep * m), i0 = Math.floor(t0 * fe), n = Math.min(Math.floor(dur * fe), d.length - i0);
    var b = 0, l = 0, g = 0, k = 1 / q, i, u, h, x;
    for (i = 0; i < n; i++) {
      u = i / n;
      if (!(i & 15)) g = Math.tan(Math.PI * Math.min(0.45, f0 * Math.pow(f1 / f0, u) / fe));
      x = s[(j + i) % m];
      h = (x - (k + g) * b - l) / (1 + g * (g + k));
      var bp = g * h + b; b = g * h + bp;
      var bl = g * bp + l; l = g * bp + bl;
      d[i0 + i] += bp * k * a * forme(u);
    }
  }
  function cloche(d, fe, t0, f, tau, a, clair) { // tintement : porteuse et modulante dont l'effet s'éteint
    var i0 = Math.floor(t0 * fe), n = Math.min(d.length - i0, Math.ceil(tau * 6 * fe)), w = TOUR * f / fe, i, e, m;
    for (i = 0; i < n; i++) {
      e = Math.exp(-i / (tau * fe)); m = Math.exp(-i / (tau * 0.35 * fe)) * clair;
      d[i0 + i] += a * e * Math.min(1, i / (fe * 0.003)) * (Math.sin(w * i + m * Math.sin(w * 2 * i)) + 0.25 * Math.sin(w * 2 * i) * e);
    }
  }
  function adoucir(d, fe, debut, fin) { // rien ne commence ni ne finit d'un coup
    var a = Math.floor(debut * fe), b = Math.floor(fin * fe), n = d.length, i;
    for (i = 0; i < a; i++) d[i] *= i / a;
    for (i = 0; i < b; i++) d[n - 1 - i] *= i / b;
    return d;
  }
  function vide(s, fe) { return new Float32Array(Math.round(s * (fe || FE))); }

  /* ================================================================
   * 2. Les tables
   * ================================================================ */

  /* Boucle d'un moteur à explosion à 4 temps. Un cycle = 2 tours ; chaque explosion
     frappe les résonances de l'échappement, jamais deux fois exactement pareil.
     Les cylindres inégaux (poids) donnent les demi-ordres : le grondement. */
  function thermique(o) {
    var fe = FE_MOTEUR, pas = 120 / o.tours, n = Math.round(o.cycles * pas * fe), d = new Float32Array(n), r = hasard(o.graine);
    var rose = bruit('rose'), c, k, m, t0, a, M = o.modes;
    pas = n / fe / o.cycles; // le cycle exact de la boucle
    for (c = 0; c < o.cycles; c++) {
      for (k = 0; k < o.cyl; k++) {
        t0 = (c + (k + (r() - 0.5) * o.gigue) / o.cyl) * pas;
        a = o.poids[k] * (1 + (r() - 0.5) * 2 * o.vari);
        if (o.rate && r() < o.rate) a *= 0.35; // une explosion paresseuse de temps en temps (ralenti)
        for (m = 0; m < M.length; m++) mode(d, fe, t0, M[m][0] * (1 + (r() - 0.5) * 0.03), M[m][1] / 1000, M[m][2] * a, true);
        bouffee(d, fe, t0, o.souffle * a, 0.0012, o.queue / 1000, rose, r(), true);
        if (o.claque) { // soupapes et culbuteurs : petits tocs métalliques entre les explosions
          t0 += pas / o.cyl * (0.42 + r() * 0.06);
          mode(d, fe, t0, 2350 + 420 * (k % 3), 0.0016, o.claque * (0.6 + 0.8 * r()), true);
          mode(d, fe, t0 + 0.004, 1180 + 130 * k, 0.003, o.claque * 0.6 * r(), true);
        }
      }
    }
    filtrer(d, 'haut', 30, 0.7, fe, 0, true);
    return { fe: fe, canaux: [niveler(d, 0.18)] };
  }

  /* Boucle d'hélice : chaque pale pousse une onde de pression brève (d'autant plus sèche que
     le bout de pale va vite) et traîne son souffle. Deux hélices = deux comptes de
     passages dans la même boucle : le battement lent des bimoteurs. */
  function helice(o) {
    var fe = FE_MOTEUR, n = Math.round(o.duree * fe), d = new Float32Array(n), s = new Float32Array(n), r = hasard(o.graine), rose = bruit('rose');
    var h, i, k, j, x, P, l, a, m;
    for (h = 0; h < o.passages.length; h++) {
      P = n / o.passages[h]; l = P * o.largeur; m = Math.ceil(l * 4.5);
      for (i = 0; i < o.passages[h]; i++) {
        var c = (i + h * 0.37) * P, i0 = Math.floor(c);
        a = (h ? 0.6 : 1) * (1 + o.inegal * Math.sin(TOUR * (i % o.pales) / o.pales + h)) * (1 + (r() - 0.5) * 0.08);
        for (k = -m; k <= m; k++) { // dérivée d'une cloche : pression puis dépression
          x = (i0 + k - c) / l; j = i0 + k; if (j < 0) j += n; else if (j >= n) j -= n;
          d[j] -= a * x * Math.exp(-0.5 * x * x);
        }
        bouffee(s, fe, (c - P * 0.12) / fe, a, P * 0.2 / fe, P * 0.13 / fe, rose, r(), true);
      }
    }
    filtrer(s, 'bande', o.fSouffle, 0.55, fe, 0, true);
    niveler(d, 0.18); niveler(s, 0.18 * o.souffle); ajouter(d, s, 1);
    return { fe: fe, canaux: [niveler(d, 0.18)] };
  }

  /* bruit façonné, en stéréo : filtres = [[type, f, q, dB]…], vie = agitation lente */
  function ecoulement(type, filtres, vie, niveau, graine, mono) {
    var n = FE * 4, canaux = [], c, i, j, k;
    for (c = 0; c < (mono ? 1 : 2); c++) {
      var d = prendre(type, n, 0.11 + c * 0.47 + graine * 0.013), r = hasard(graine + c);
      for (k = 0; k < filtres.length; k++) filtrer(d, filtres[k][0], filtres[k][1], filtres[k][2], FE, filtres[k][3] || 0, true);
      if (vie) {
        var f = [], ph = [], N = 9, P = 64, m = n / P, g0 = 0, g1;
        for (j = 0; j < N; j++) { f[j] = Math.round(vie[0] * 4 * (0.4 + 1.5 * r())) || 1; ph[j] = r() * TOUR; }
        for (i = 0; i <= m; i++) {
          for (g1 = 0, j = 0; j < N; j++) g1 += Math.sin(TOUR * f[j] * i / m + ph[j]);
          g1 = Math.exp(vie[1] * g1 / 2.1); // jamais négatif, irrégulier comme des tourbillons
          if (i) for (j = 0; j < P; j++) d[(i - 1) * P + j] *= g0 + (g1 - g0) * j / P;
          g0 = g1;
        }
      }
      canaux.push(niveler(d, niveau));
    }
    return { fe: FE, canaux: canaux };
  }

  /* résonances d'échappement : [fréquence Hz, durée ms, force] */
  var M_P4 = [[82, 14, 0.95], [158, 11, 0.85], [262, 8, 0.72], [405, 6, 0.62], [640, 4.6, 0.55], [990, 3.2, 0.4], [1520, 2.1, 0.22], [2350, 1.3, 0.09]];
  var M_P6 = [[92, 12, 0.9], [185, 10, 0.95], [320, 8, 0.85], [505, 6.2, 0.75], [770, 4.6, 0.6], [1150, 3.2, 0.4], [1750, 2.1, 0.22], [2650, 1.3, 0.1]];
  var M_A4 = [[62, 18, 0.9], [126, 13, 0.8], [215, 9, 0.7], [345, 7, 0.65], [530, 5.2, 0.55], [820, 3.8, 0.38], [1280, 2.4, 0.21], [2150, 1.4, 0.08]];
  var M_A6 = [[96, 14, 0.8], [192, 10, 0.8], [318, 8, 0.75], [485, 8, 0.85], [760, 5.4, 0.55], [965, 5.2, 0.5], [1500, 3, 0.24], [2400, 1.8, 0.1]];
  var P4 = [1, 0.72, 0.76, 0.62], P6 = [1, 0.8, 0.94, 0.72, 0.9, 0.78];

  function th(tours, cycles, cyl, modes, poids, gigue, vari, souffle, queue, claque, graine, rate) {
    return function () {
      return thermique({ tours: tours, cycles: cycles, cyl: cyl, modes: modes, poids: poids, gigue: gigue, vari: vari,
        souffle: souffle, queue: queue, claque: claque, graine: graine, rate: rate || 0 });
    };
  }
  function hel(duree, passages, pales, largeur, inegal, souffle, fSouffle, graine) {
    return function () {
      return helice({ duree: duree, passages: passages, pales: pales, largeur: largeur, inegal: inegal, souffle: souffle, fSouffle: fSouffle, graine: graine });
    };
  }

  var BOUCLES = {
    /* 4 cylindres à plat, hélice tripale en prise directe : 90 explosions et 135 passages de pale par seconde à 2 700 tr/min */
    'p4-bas': th(720, 20, 4, M_P4, P4, 0.1, 0.3, 0.55, 9, 0.16, 11, 0.05),
    'p4-mi': th(1450, 40, 4, M_P4, P4, 0.04, 0.16, 0.6, 7, 0.1, 12),
    'p4-haut': th(2500, 70, 4, M_P4, P4, 0.02, 0.1, 0.75, 5, 0.06, 13),
    'p4-helice': hel(3.36, [420], 3, 0.08, 0.05, 0.55, 900, 14),
    /* 6 cylindres de voltige, échappement court, tripale */
    'p6-bas': th(720, 20, 6, M_P6, P6, 0.1, 0.28, 0.7, 8, 0.16, 21, 0.04),
    'p6-mi': th(1450, 40, 6, M_P6, P6, 0.04, 0.16, 0.8, 6, 0.1, 22),
    'p6-haut': th(2500, 70, 6, M_P6, P6, 0.02, 0.1, 1, 4.5, 0.06, 23),
    'p6-helice': hel(3.36, [420], 3, 0.085, 0.05, 0.6, 1100, 24),
    /* deux turbopropulseurs, hélices à six pales à 1 200 tr/min : 120 passages par seconde, battement 0,5 Hz */
    'tp-helice': hel(4, [480, 482], 6, 0.085, 0.07, 0.6, 800, 31),
    'tp-turbine': function () {
      var d = vide(4), i;
      raie(d, 2480 * 4, 0.5, 1.6, 0.35, 32); raie(d, 2491 * 4, 0.4, 1.6, 0.35, 33);
      raie(d, 3725 * 4, 0.3, 2.2, 0.4, 34); raie(d, 1240 * 4, 0.16, 1.2, 0.4, 35); raie(d, 5210 * 4, 0.12, 2.6, 0.4, 36);
      var s = prendre('blanc', d.length, 0.3);
      filtrer(s, 'bande', 2500, 3, FE, 0, true); niveler(s, 0.16); ajouter(d, s, 1);
      i = niveler(d, 0.16);
      return { fe: FE, canaux: [i] };
    },
    'tp-souffle': function () { return ecoulement('rose', [['haut', 140, 0.7], ['pic', 420, 0.9, 6], ['pic', 1500, 0.8, 5], ['bas', 4200, 0.7]], [6, 0.12], 0.16, 37); },
    /* biréacteur double flux : grondement de jet, souffle large bande, raies de soufflante (20 aubes à 4 200 tr/min), « scie » au décollage */
    'jet-grondement': function () { return ecoulement('rose', [['haut', 45, 0.8], ['pic', 130, 0.7, 7], ['pic', 330, 0.9, 4], ['bas', 720, 0.6], ['bas', 2600, 0.7]], [7, 0.22], 0.18, 41); },
    'jet-souffle': function () { return ecoulement('rose', [['haut', 260, 0.6], ['pic', 850, 0.7, 6], ['pic', 2100, 0.9, 3], ['bas', 5200, 0.6]], [11, 0.12], 0.16, 42); },
    'jet-soufflante': function () {
      var d = vide(4), n1 = 70 * 4, k; // 70 tours par seconde
      for (k = 0; k < 2; k++) { // deux moteurs, à 0,8 Hz près
        raie(d, n1 * 20 + k * 3, 0.5, 2.4, 0.4, 51 + k); raie(d, n1 * 40 + k * 6, 0.16, 3.2, 0.5, 53 + k);
        raie(d, n1 * 19 + k * 3, 0.1, 2, 0.6, 55 + k); raie(d, n1 * 21 + k * 3, 0.1, 2, 0.6, 57 + k);
      }
      var s = prendre('blanc', d.length, 0.6);
      filtrer(s, 'bande', 1400, 2.2, FE, 0, true); niveler(s, 0.22); ajouter(d, s, 1);
      return { fe: FE, canaux: [niveler(d, 0.16)] };
    },
    'jet-scie': function () { // bouts d'aubes supersoniques : toutes les harmoniques de l'arbre, inégales
      var d = vide(4), r = hasard(61), k, f;
      for (k = 2; k < 26; k++) {
        f = k * 70;
        raie(d, f * 4, (0.25 + r()) * Math.exp(-Math.pow((f - 560) / 620, 2)), 0.5, 0.35, 62 + k);
      }
      return { fe: FE, canaux: [niveler(d, 0.16)] };
    },
    'jet-coeur': function () {
      var d = vide(4);
      raie(d, 3300 * 4, 0.5, 2, 0.4, 91); raie(d, 3308 * 4 + 1, 0.4, 2, 0.4, 92); raie(d, 4720 * 4, 0.22, 2.6, 0.4, 93);
      var s = prendre('blanc', d.length, 0.8);
      filtrer(s, 'bande', 3400, 2.5, FE, 0, true); niveler(s, 0.2); ajouter(d, s, 1);
      return { fe: FE, canaux: [niveler(d, 0.14)] };
    },
    /* voitures */
    'a4-bas': th(900, 24, 4, M_A4, [1, 0.93, 0.97, 0.9], 0.05, 0.18, 0.4, 8, 0.05, 101, 0.02),
    'a4-mi': th(2300, 60, 4, M_A4, [1, 0.92, 0.96, 0.9], 0.02, 0.1, 0.45, 5, 0.04, 102),
    'a4-haut': th(5000, 130, 4, M_A4, [1, 0.9, 0.96, 0.88], 0.01, 0.07, 0.6, 3, 0.02, 103),
    'a6-bas': th(900, 24, 6, M_A6, [1, 0.94, 0.97, 0.92, 0.96, 0.93], 0.05, 0.16, 0.4, 7, 0.05, 111, 0.02),
    'a6-mi': th(2600, 66, 6, M_A6, [1, 0.93, 0.97, 0.9, 0.96, 0.92], 0.015, 0.09, 0.5, 4, 0.03, 112),
    'a6-haut': th(6000, 150, 6, M_A6, [1, 0.92, 0.97, 0.88, 0.96, 0.9], 0.008, 0.06, 0.6, 2.6, 0.02, 113),
    'elec': function () { // moteur synchrone à 9 000 tr/min (150 Hz) : ordres électriques et denture du réducteur
      var d = vide(4);
      raie(d, 150 * 6 * 4, 0.5, 0.5, 0.15, 121); raie(d, 150 * 12 * 4, 0.2, 0.8, 0.2, 122); raie(d, 150 * 24 * 4, 0.06, 1.2, 0.3, 123);
      raie(d, Math.round(150 * 8.7 * 4), 0.26, 0.8, 0.25, 124); raie(d, Math.round(150 * 3.1 * 4), 0.34, 0.6, 0.2, 125); raie(d, 150 * 2 * 4, 0.3, 0.4, 0.2, 126);
      return { fe: FE, canaux: [niveler(d, 0.16)] };
    },
    'elec-souffle': function () { return ecoulement('rose', [['haut', 180, 0.7], ['pic', 620, 1.4, 6], ['bas', 2400, 0.7]], [5, 0.1], 0.14, 127, true); },
    /* retours d'échappement en décélération : petites détonations irrégulières */
    'petarade': function () {
      var fe = FE_MOTEUR, d = vide(3, fe), r = hasard(131), rose = bruit('rose'), i, t0, a;
      for (i = 0; i < 26; i++) {
        t0 = r() * 3; a = 0.25 + r() * r();
        mode(d, fe, t0, 120 + r() * 60, 0.014, a, true); mode(d, fe, t0, 380 + r() * 160, 0.007, a * 0.8, true); mode(d, fe, t0, 900 + r() * 400, 0.003, a * 0.4, true);
        bouffee(d, fe, t0, a * 1.3, 0.0008, 0.006, rose, r(), true);
      }
      return { fe: fe, canaux: [niveler(d, 0.07)] };
    },

    /* l'air sur la cellule : bosse large vers 300–800 Hz, un rien de sifflement aux joints */
    'vent': function () {
      var t = ecoulement('rose', [['haut', 110, 0.6], ['pic', 420, 0.6, 5], ['pic', 1180, 9, 7], ['pic', 1730, 11, 5], ['bas', 2300, 0.55], ['bas', 6500, 0.7]], [1.2, 0.16], 0.16, 201);
      return t;
    },
    /* volets, train, aérofreins sortis : écoulement décollé, grave et haché */
    'trainee': function () { return ecoulement('rose', [['haut', 55, 0.8], ['pic', 170, 0.9, 7], ['bas', 620, 0.6], ['pic', 520, 1.2, 4]], [13, 0.42], 0.17, 211); },
    'buffet': function () { // décrochage : la cellule tremble (10–14 coups par seconde, irréguliers)
      var fe = FE_MOTEUR, n = 3, d = vide(n, fe), r = hasard(221), rose = bruit('rose'), i, N = 36, t0, a;
      for (i = 0; i < N; i++) {
        t0 = (i + (r() - 0.5) * 0.55) * n / N; a = 0.4 + 0.8 * r();
        mode(d, fe, t0, 58 + r() * 22, 0.032, a, true); mode(d, fe, t0, 135 + r() * 40, 0.02, a * 0.75, true);
        mode(d, fe, t0, 290 + r() * 90, 0.011, a * 0.5, true); mode(d, fe, t0 + 0.006 * r(), 620 + r() * 260, 0.005, a * 0.28, true);
        bouffee(d, fe, t0, a * 0.55, 0.004, 0.02, rose, r(), true);
      }
      return { fe: fe, canaux: [niveler(d, 0.17)] };
    },
    'roule': function () { // pneus et jambes de train sur l'enrobé, joints de dalles
      var t = ecoulement('rose', [['haut', 38, 0.8], ['pic', 88, 1, 8], ['pic', 240, 1.1, 5], ['bas', 900, 0.55]], [9, 0.25], 0.17, 231), r = hasard(232), c, i, t0;
      for (i = 0; i < 10; i++) {
        t0 = (i + 0.3 * r()) * 0.4;
        for (c = 0; c < 2; c++) {
          mode(t.canaux[c], FE, t0, 74, 0.03, 0.42, true); mode(t.canaux[c], FE, t0, 210, 0.014, 0.3, true); mode(t.canaux[c], FE, t0, 560, 0.006, 0.14, true);
          mode(t.canaux[c], FE, t0 + 0.055, 82, 0.03, 0.3, true); mode(t.canaux[c], FE, t0 + 0.055, 230, 0.013, 0.2, true);
        }
      }
      return t;
    },
    'herbe': function () { // sol inégal : cahots, frottement de l'herbe
      var t = ecoulement('rose', [['haut', 40, 0.8], ['pic', 70, 1.1, 8], ['bas', 420, 0.5], ['pic', 2600, 0.7, 9]], [8, 0.4], 0.17, 241), r = hasard(242), c, i, t0, a;
      for (i = 0; i < 34; i++) {
        t0 = r() * 4; a = 0.3 + 0.5 * r();
        for (c = 0; c < 2; c++) { mode(t.canaux[c], FE, t0, 52 + r() * 18, 0.04, a, true); mode(t.canaux[c], FE, t0, 160 + r() * 60, 0.016, a * 0.6, true); mode(t.canaux[c], FE, t0 + 0.01, 420 + r() * 300, 0.006, a * 0.3, true); }
      }
      return t;
    },
    'pluie': function () { // gouttes sur la verrière + ruissellement
      var t = ecoulement('blanc', [['haut', 900, 0.6], ['bas', 5200, 0.6]], [5, 0.1], 0.05, 251), r = hasard(252), c, i;
      for (c = 0; c < 2; c++) {
        for (i = 0; i < 520; i++) mode(t.canaux[c], FE, r() * 4, 900 + 3200 * r() * r(), 0.0012 + 0.0022 * r(), 0.12 + 0.5 * r() * r() * r(), true);
        niveler(t.canaux[c], 0.11);
      }
      return t;
    },
    'ecume': function () { // coque ou écopes dans l'eau à grande vitesse
      var t = ecoulement('rose', [['haut', 70, 0.7], ['pic', 210, 0.8, 5], ['pic', 1300, 0.6, 7], ['bas', 5600, 0.6]], [7, 0.34], 0.17, 261), r = hasard(262), c, i, t0;
      for (i = 0; i < 14; i++) { t0 = r() * 4; for (c = 0; c < 2; c++) { mode(t.canaux[c], FE, t0, 60 + 30 * r(), 0.05, 0.4, true); mode(t.canaux[c], FE, t0, 170 + 60 * r(), 0.02, 0.25, true); } }
      return t;
    },
    'crisse': function () { // pneu qui glisse : note instable et ses harmoniques, plus le râpement
      var d = vide(2), i, n = d.length, r = hasard(271), ph = 0, f, x = [], j;
      for (j = 0; j < 7; j++) x[j] = r() * TOUR;
      for (i = 0; i < n; i++) {
        f = 0; for (j = 0; j < 7; j++) f += Math.sin(TOUR * (j * 5 + 3) * i / n + x[j]) / (1 + j * 0.4);
        ph += TOUR * 940 * 2 / n * (1 + f * 0.028);
        d[i] = f; // la vitesse lente sert aussi au niveau
      }
      var tour = Math.round(ph / TOUR), k = tour * TOUR / ph; ph = 0; // nombre entier de périodes
      for (i = 0; i < n; i++) {
        f = d[i]; ph += TOUR * 940 * 2 / n * (1 + f * 0.028) * k;
        d[i] = (Math.sin(ph) + 0.55 * Math.sin(2 * ph + 0.6) + 0.34 * Math.sin(3 * ph + 1.1) + 0.14 * Math.sin(4 * ph)) * (0.75 + 0.12 * f);
      }
      niveler(d, 0.13);
      var s = prendre('blanc', n, 0.21); filtrer(s, 'bande', 1700, 0.9, FE, 0, true); niveler(s, 0.07); ajouter(d, s, 1);
      return { fe: FE, canaux: [d] };
    },
    /* ---- la route sous une voiture (o.auto, voir « 4 bis ») */
    'route': function () { return ecoulement('rose', [['haut', 60, 0.7], ['pic', 120, 0.9, 5], ['pic', 780, 1.0, 7], ['bas', 2100, 0.6]], [7, 0.1], 0.15, 611); },      // gomme sur l'enrobé : un chuintement plein, sans joint
    'paves': function () { // chaque pavé frappe : soixante coups inégaux par boucle
      var t = ecoulement('rose', [['haut', 45, 0.8], ['pic', 95, 1.1, 7], ['bas', 700, 0.6]], [8, 0.2], 0.10, 621), r = hasard(622), c, i, t0, a;
      for (i = 0; i < 72; i++) {
        t0 = (i + 0.35 * r()) * 4 / 72; a = 0.35 + 0.45 * r();
        for (c = 0; c < 2; c++) { mode(t.canaux[c], FE, t0, 64 + r() * 20, 0.022, a, true); mode(t.canaux[c], FE, t0, 190 + r() * 60, 0.011, a * 0.7, true); mode(t.canaux[c], FE, t0, 620 + r() * 300, 0.004, a * 0.35, true); }
      }
      return t;
    },
    'gravier': function () { // grains qui roulent sous le pneu, quelques-uns frappent la tôle
      var t = ecoulement('blanc', [['haut', 420, 0.7], ['pic', 1900, 0.8, 5], ['bas', 6200, 0.6]], [13, 0.35], 0.07, 631), r = hasard(632), c, i;
      for (c = 0; c < 2; c++) { for (i = 0; i < 420; i++) mode(t.canaux[c], FE, r() * 4, 1100 + 3600 * r(), 0.0012 + 0.002 * r(), 0.25 + 0.7 * r() * r(), true); for (i = 0; i < 16; i++) mode(t.canaux[c], FE, r() * 4, 340 + 260 * r(), 0.012, 0.5 * r(), true); niveler(t.canaux[c], 0.13); }
      return t;
    },
    'toit': function () { // la pluie sur la tôle : des gouttes rondes, graves, serrées
      var t = ecoulement('rose', [['haut', 260, 0.6], ['pic', 900, 0.8, 4], ['bas', 3200, 0.6]], [5, 0.12], 0.05, 641), r = hasard(642), c, i, a;
      for (c = 0; c < 2; c++) { for (i = 0; i < 700; i++) { a = 0.2 + 0.8 * r() * r() * r(); mode(t.canaux[c], FE, r() * 4, 380 + 900 * r(), 0.004 + 0.006 * r(), a, true); } niveler(t.canaux[c], 0.12); }
      return t;
    },
    'gerbe': function () { return ecoulement('blanc', [['haut', 700, 0.6], ['pic', 2600, 0.6, 4], ['bas', 7000, 0.6]], [9, 0.2], 0.11, 651); },       // l'eau que les pneus soulèvent
    'verin': function () { // pompe hydraulique du train
      var d = vide(2), k;
      for (k = 1; k < 9; k++) raie(d, 196 * k * 2, [0, 0.5, 0.42, 0.5, 0.26, 0.2, 0.16, 0.08, 0.05][k], 0.25 * k, 0.18, 280 + k);
      var s = prendre('rose', d.length, 0.4); filtrer(s, 'bande', 1500, 0.8, FE, 0, true); niveler(s, 0.14); niveler(d, 0.17); ajouter(d, s, 1);
      return { fe: FE, canaux: [niveler(d, 0.15)] };
    },
    'electro': function () { // moteur électrique des volets
      var d = vide(2), k;
      for (k = 1; k < 7; k++) raie(d, 118 * k * 2, 0.5 / k, 0.2 * k, 0.15, 290 + k);
      raie(d, 944 * 2, 0.4, 0.8, 0.3, 298); raie(d, 1652 * 2, 0.14, 1, 0.3, 299);
      var s = prendre('rose', d.length, 0.7); filtrer(s, 'bande', 1100, 1.2, FE, 0, true); niveler(s, 0.1); niveler(d, 0.17); ajouter(d, s, 1);
      return { fe: FE, canaux: [niveler(d, 0.15)] };
    },
    'avertisseur': function () { // anche qui se met à chanter juste avant le décrochage
      var d = vide(2), n = d.length, i, u, ph, g;
      for (i = 0; i < n; i++) {
        u = i / n; ph = TOUR * 1080 * u + 0.8 * Math.sin(TOUR * 11 * u) + 0.5 * Math.sin(TOUR * 27 * u);
        g = 1 + 0.12 * Math.sin(TOUR * 27 * u + 1) + 0.08 * Math.sin(TOUR * 7 * u);
        d[i] = g * (0.8 * Math.sin(ph) + 0.6 * Math.sin(2 * ph + 0.4) + 0.42 * Math.sin(3 * ph + 1.7) + 0.2 * Math.sin(4 * ph + 0.9) + 0.12 * Math.sin(5 * ph));
      }
      var s = prendre('blanc', n, 0.5); filtrer(s, 'bande', 1600, 1, FE, 0, true); niveler(s, 0.012); niveler(d, 0.12); ajouter(d, s, 1);
      return { fe: FE, canaux: [d] };
    },
    'vibreur': function () { // vibreur de manche des gros avions : crépitement à 20 Hz
      var fe = FE_MOTEUR, d = vide(1.5, fe), r = hasard(311), rose = bruit('rose'), i, t0, a;
      for (i = 0; i < 30; i++) {
        t0 = (i + (r() - 0.5) * 0.12) * 0.05; a = (i % 2 ? 0.75 : 1) * (0.85 + 0.3 * r());
        mode(d, fe, t0, 140, 0.011, a * 0.7, true); mode(d, fe, t0, 390, 0.008, a * 0.9, true); mode(d, fe, t0, 860, 0.0065, a, true); mode(d, fe, t0, 1480, 0.0045, a * 0.7, true); mode(d, fe, t0, 2300, 0.003, a * 0.35, true);
        bouffee(d, fe, t0, a * 0.7, 0.0005, 0.005, rose, r(), true);
      }
      return { fe: fe, canaux: [niveler(d, 0.15)] };
    },
    'survitesse': function () { // claquoir de survitesse : tic-tac sec, 7 coups par seconde
      var fe = FE_MOTEUR, d = vide(8 / 7, fe), i, k;
      for (i = 0; i < 8; i++) { k = i % 2 ? 1 : 0.8; mode(d, fe, i / 7, 980 * k, 0.014, 0.8, true); mode(d, fe, i / 7, 1560 * k, 0.008, 0.5, true); mode(d, fe, i / 7, 420 * k, 0.012, 0.4, true); mode(d, fe, i / 7 + 0.018, 1240 * k, 0.007, 0.3, true); }
      return { fe: fe, canaux: [creter(d, 0.8)] };
    },
    'terrain': function () { // alarme de proximité du sol : deux montées pressantes
      var d = vide(1.25), k, i, m = Math.floor(0.42 * FE), i0, u, ph, f, e;
      for (k = 0; k < 2; k++) {
        i0 = Math.floor((0.02 + k * 0.5) * FE); ph = 0;
        for (i = 0; i < m; i++) {
          u = i / m; f = 420 * Math.pow(2.9, u * u * 0.35 + u * 0.65); ph += TOUR * f / FE;
          e = Math.min(1, u * 18) * Math.min(1, (1 - u) * 14); e = e * e * (3 - 2 * e);
          d[i0 + i] += e * (Math.sin(ph) + 0.4 * Math.sin(2 * ph) + 0.22 * Math.sin(3 * ph));
        }
      }
      return { fe: FE, canaux: [creter(d, 0.5)] };
    }
  };

  function chute(u) { return Math.min(1, u * 30) * Math.exp(-4.5 * u); }
  function bosse(u) { return Math.pow(Math.sin(Math.PI * Math.pow(u, 0.6)), 1.5); }
  function toc(d, t0, a, f) { // choc mécanique mat : levier, verrou, pêne
    var rose = bruit('rose');
    mode(d, FE, t0, f, 0.022, a, false); mode(d, FE, t0, f * 2.3, 0.012, a * 0.7, false); mode(d, FE, t0, f * 4.7, 0.006, a * 0.5, false); mode(d, FE, t0, f * 9.1, 0.003, a * 0.25, false);
    bouffee(d, FE, t0, a * 0.8, 0.0006, 0.007, rose, 0.17 + t0 * 0.31, false);
  }
  function couinement(d, t0, dur, f0, f1, a, graine) { // gomme qui accroche
    var i0 = Math.floor(t0 * FE), n = Math.floor(dur * FE), i, u, ph = 0, j = 0, r = hasard(graine), e;
    for (i = 0; i < n && i0 + i < d.length; i++) {
      u = i / n; j += (r() - 0.5) * 0.02 - j * 0.004; ph += TOUR * f0 * Math.pow(f1 / f0, u) * (1 + j) / FE;
      e = Math.min(1, u * 14) * Math.pow(1 - u, 1.6);
      d[i0 + i] += a * e * (Math.sin(ph) + 0.5 * Math.sin(2 * ph + 0.5) + 0.3 * Math.sin(3 * ph + 1));
    }
    balayage(d, FE, t0, dur, a * 1.6, function (v) { return Math.min(1, v * 14) * Math.pow(1 - v, 1.4); }, f0 * 1.6, f1 * 1.2, 0.9, 0.37 + t0);
  }

  /* bruitages : un tableau par son */
  var BRUITAGES = {
    'touche': [0.9, function (d) { // les roues prennent leur vitesse d'un coup : deux petits cris, puis la jambe encaisse
      couinement(d, 0, 0.17, 1250, 760, 0.2, 401); couinement(d, 0.075, 0.2, 1120, 700, 0.17, 402);
      mode(d, FE, 0.012, 62, 0.07, 0.75, false); mode(d, FE, 0.012, 128, 0.04, 0.55, false); mode(d, FE, 0.014, 265, 0.022, 0.4, false);
      mode(d, FE, 0.085, 70, 0.07, 0.6, false); mode(d, FE, 0.085, 150, 0.035, 0.4, false); mode(d, FE, 0.09, 420, 0.014, 0.25, false);
      toc(d, 0.16, 0.12, 190); toc(d, 0.24, 0.07, 230);
    }],
    'crissement': [0.95, function (d) { couinement(d, 0, 0.9, 1080, 820, 0.4, 411); couinement(d, 0.05, 0.7, 1340, 1010, 0.16, 412); }],
    'verrou': [0.45, function (d) { toc(d, 0.004, 0.75, 118); toc(d, 0.075, 0.5, 172); }],
    'cran': [0.16, function (d) { toc(d, 0.003, 0.5, 260); toc(d, 0.034, 0.3, 390); }],
    'declic': [0.07, function (d) { toc(d, 0.002, 0.45, 520); }],
    'train': [2.6, function (d) {
      toc(d, 0.003, 0.5, 240); toc(d, 0.16, 0.55, 105);
      var v = BOUCLES.verin().canaux[0], i, n = Math.floor(1.9 * FE), i0 = Math.floor(0.2 * FE), u;
      for (i = 0; i < n; i++) { u = i / n; d[i0 + i] += v[i % v.length] * 1.1 * Math.min(1, u * 9) * Math.min(1, (1 - u) * 16); }
      balayage(d, FE, 0.25, 1.8, 0.5, bosse, 240, 420, 0.8, 0.2);
      toc(d, 2.1, 0.8, 112); toc(d, 2.17, 0.5, 165);
    }],
    'volets': [1.2, function (d) {
      toc(d, 0.003, 0.4, 270);
      var v = BOUCLES.electro().canaux[0], i, n = Math.floor(0.95 * FE), i0 = Math.floor(0.08 * FE), u;
      for (i = 0; i < n; i++) { u = i / n; d[i0 + i] += v[i % v.length] * 1.3 * Math.min(1, u * 12) * Math.min(1, (1 - u) * 14); }
      toc(d, 1.02, 0.3, 200);
    }],
    'aerofreins': [0.9, function (d) { toc(d, 0.003, 0.4, 210); balayage(d, FE, 0.04, 0.8, 1.1, bosse, 160, 520, 0.7, 0.5); }],
    'choc': [1.9, function (d) { // froissement sourd, débris qui retombent
      var r = hasard(431), i, t;
      mode(d, FE, 0.002, 48, 0.16, 1, false); mode(d, FE, 0.002, 96, 0.09, 0.8, false); mode(d, FE, 0.004, 205, 0.05, 0.6, false);
      balayage(d, FE, 0, 0.7, 2.4, chute, 1500, 240, 0.6, 0.1); balayage(d, FE, 0.05, 1.3, 0.8, chute, 3200, 900, 0.8, 0.6);
      for (i = 0; i < 16; i++) { t = 0.03 + 1.2 * r() * r(); mode(d, FE, t, 320 + 1500 * r(), 0.012 + 0.03 * r(), 0.22 * (1.3 - t) * r(), false); }
    }],
    'largage': [1.5, function (d) { // trappe, puis la charge qui s'échappe dans le vent
      toc(d, 0.004, 0.75, 96); toc(d, 0.07, 0.4, 180);
      balayage(d, FE, 0.06, 1.3, 1.3, bosse, 900, 260, 0.9, 0.33);
    }],
    'parachute': [0.8, function (d) { balayage(d, FE, 0, 0.35, 0.8, bosse, 700, 1500, 0.8, 0.12); mode(d, FE, 0.3, 105, 0.045, 0.8, false); mode(d, FE, 0.3, 240, 0.02, 0.5, false); balayage(d, FE, 0.29, 0.4, 1.2, chute, 900, 300, 0.7, 0.4); }],
    'eau': [2.6, function (d) { // six tonnes d'eau qui partent
      toc(d, 0.004, 0.7, 88);
      balayage(d, FE, 0.03, 2.4, 1.5, bosse, 340, 200, 0.6, 0.05); balayage(d, FE, 0.1, 2.3, 1.1, bosse, 1500, 700, 0.6, 0.55);
      balayage(d, FE, 0.2, 2.2, 0.35, bosse, 3600, 2400, 0.7, 0.8);
    }],
    'eclabousse': [1.5, function (d) {
      var r = hasard(451), i;
      mode(d, FE, 0.004, 74, 0.06, 0.7, false); mode(d, FE, 0.006, 150, 0.035, 0.5, false);
      balayage(d, FE, 0, 1.2, 1.7, chute, 1100, 420, 0.6, 0.22); balayage(d, FE, 0.06, 1.2, 0.6, bosse, 2900, 1700, 0.8, 0.72);
      for (i = 0; i < 40; i++) mode(d, FE, 0.25 + 1.1 * r(), 700 + 1500 * r(), 0.004 + 0.006 * r(), 0.09 * r(), false);
    }],
    'vapeur': [2.4, function (d) { balayage(d, FE, 0, 2.3, 1, function (u) { return Math.min(1, u * 10) * Math.pow(1 - u, 1.5); }, 3000, 1500, 0.6, 0.44); balayage(d, FE, 0, 1.2, 0.7, chute, 420, 180, 0.7, 0.9); }],
    'fusee': [1.6, function (d) { mode(d, FE, 0.003, 130, 0.03, 0.8, false); balayage(d, FE, 0, 1.3, 1.1, function (u) { return Math.min(1, u * 25) * Math.pow(1 - u, 1.8); }, 700, 2600, 1.4, 0.3); }],
    'explosion': [2.2, function (d) { mode(d, FE, 0.002, 44, 0.22, 1, false); mode(d, FE, 0.002, 88, 0.12, 0.8, false); balayage(d, FE, 0, 2, 2.6, chute, 700, 110, 0.5, 0.65); balayage(d, FE, 0.02, 0.9, 0.7, chute, 2200, 500, 0.6, 0.15); }],
    'anneau': [1.3, function (d) { cloche(d, FE, 0, 659.26, 0.2, 0.42, 0.9); cloche(d, FE, 0.07, 987.77, 0.24, 0.4, 0.8); balayage(d, FE, 0, 0.4, 0.22, bosse, 600, 1800, 1, 0.4); }],
    'etape': [0.7, function (d) { cloche(d, FE, 0, 783.99, 0.13, 0.42, 0.6); cloche(d, FE, 0.11, 1046.5, 0.13, 0.36, 0.5); }],
    'bip': [0.16, function (d) { var i; for (i = 0; i < d.length; i++) d[i] += 0.4 * Math.sin(TOUR * 880 * i / FE) * Math.min(1, i / 160) * Math.min(1, (d.length - i) / 900); }],
    'alarme': [1.35, function (d) { // attention générale : trois notes, deux fois
      var f = [987.77, 783.99, 659.26], k, i, i0, m = Math.floor(0.19 * FE), e, w;
      for (k = 0; k < 6; k++) { i0 = Math.floor((k * 0.2 + (k > 2 ? 0.08 : 0)) * FE); w = TOUR * f[k % 3] / FE; for (i = 0; i < m; i++) { e = Math.min(1, i / 200) * Math.min(1, (m - i) / 700); if (i0 + i < d.length) d[i0 + i] += 0.3 * e * (Math.sin(w * i) + 0.35 * Math.sin(2 * w * i) + 0.2 * Math.sin(3 * w * i)); } }
    }],
    'radio': [0.24, function (d) { toc(d, 0.002, 0.28, 610); balayage(d, FE, 0.012, 0.2, 0.75, function (u) { return Math.min(1, u * 20) * (u < 0.55 ? 1 : 0.25) * Math.min(1, (1 - u) * 6); }, 1500, 1700, 0.7, 0.62); }],
    'radio-fin': [0.34, function (d) { balayage(d, FE, 0, 0.24, 0.8, function (u) { return Math.min(1, u * 25) * Math.min(1, (1 - u) * 5); }, 1700, 1400, 0.7, 0.27); toc(d, 0.25, 0.26, 540); }],
    'reussite': [2.6, function (d) { // accord qui s'ouvre, lumineux
      var n = [[0, 392], [0.12, 523.25], [0.24, 659.26], [0.36, 783.99], [0.56, 1046.5], [0.56, 659.26], [0.56, 392]], i;
      for (i = 0; i < n.length; i++) cloche(d, FE, n[i][0], n[i][1], i < 4 ? 0.3 : 0.42, i < 4 ? 0.3 : 0.26, 0.7);
      balayage(d, FE, 0.5, 1.2, 0.2, bosse, 2400, 4200, 1, 0.8);
    }],
    'echec': [1.7, function (d) { cloche(d, FE, 0, 392, 0.24, 0.4, 0.5); cloche(d, FE, 0.22, 349.23, 0.24, 0.4, 0.5); cloche(d, FE, 0.46, 261.63, 0.42, 0.46, 0.45); cloche(d, FE, 0.46, 311.13, 0.4, 0.26, 0.4); }],
    'demarrage': [2.3, function (d) { // démarreur qui peine contre les compressions, puis les premières explosions
      var i, k, t = 0.05, a, rose = bruit('rose'), n = Math.floor(1.35 * FE), ph = 0, c;
      for (i = 0; i < n; i++) { c = Math.sin(TOUR * 8.5 * i / FE); ph += TOUR * (330 + 34 * c) / FE; d[i] += 0.2 * Math.min(1, i / 900) * Math.min(1, (n - i) / 3000) * (0.75 + 0.25 * c) * (Math.sin(ph) + 0.6 * Math.sin(2 * ph) + 0.35 * Math.sin(5 * ph) + 0.12 * Math.sin(9 * ph)); }
      for (k = 0; k < 11; k++) { bouffee(d, FE, 0.06 + k * 0.118, 0.45, 0.02, 0.03, rose, k * 0.07, false); }
      t = 0.95;
      for (k = 0; k < 19 && t < 2.1; k++) { a = Math.min(0.8, 0.3 + k * 0.05); mode(d, FE, t, 84, 0.018, a, false); mode(d, FE, t, 162, 0.012, a * 0.8, false); mode(d, FE, t, 410, 0.007, a * 0.6, false); mode(d, FE, t, 980, 0.003, a * 0.3, false); bouffee(d, FE, t, a * 0.7, 0.001, 0.009, rose, k * 0.13, false); t += 0.16 / (1 + k * 0.32) + 0.02; }
    }],
    'clignotant': [0.09, function (d) { toc(d, 0.002, 0.34, 900); toc(d, 0.006, 0.2, 2100); }],
    'clignotant-fin': [0.09, function (d) { toc(d, 0.002, 0.28, 660); toc(d, 0.005, 0.12, 1500); }],
    'klaxon': [0.62, function (d) { // deux trompes, une tierce mineure
      var i, t, g, p = [392, 466.2], k, j;
      for (i = 0; i < d.length; i++) { t = i / FE; g = Math.min(1, t * 70) * Math.min(1, (0.6 - t) * 26); if (g < 0) g = 0; for (k = 0; k < 2; k++) for (j = 1; j < 9; j++) d[i] += g * 0.16 / Math.pow(j, 0.62) * Math.sin(TOUR * p[k] * j * t + j * j * 0.7 + k); }
    }],
    'balai': [0.62, function (d) { balayage(d, FE, 0, 0.5, 0.5, bosse, 520, 1350, 1.1, 0.2); toc(d, 0.5, 0.12, 190); }],
    'bordure': [0.42, function (d) { toc(d, 0.003, 0.9, 74); toc(d, 0.01, 0.5, 148); mode(d, FE, 0.075, 82, 0.04, 0.6, false); mode(d, FE, 0.004, 430, 0.008, 0.35, false); }],
    'plastique': [0.5, function (d) { mode(d, FE, 0.002, 310, 0.02, 0.7, false); mode(d, FE, 0.002, 740, 0.01, 0.4, false); mode(d, FE, 0.16, 280, 0.018, 0.35, false); mode(d, FE, 0.29, 330, 0.014, 0.2, false); balayage(d, FE, 0, 0.12, 0.4, chute, 1500, 500, 0.8, 0.2); }],
    'declencheur': [0.3, function (d) { toc(d, 0.002, 0.5, 1250); balayage(d, FE, 0.01, 0.07, 0.35, bosse, 2600, 1900, 1, 0.2); toc(d, 0.085, 0.42, 980); }],
    'portiere': [0.5, function (d) { toc(d, 0.003, 0.9, 92); mode(d, FE, 0.003, 210, 0.02, 0.6, false); toc(d, 0.035, 0.35, 520); }],
    'rapport': [0.3, function (d) { toc(d, 0.003, 0.4, 150); toc(d, 0.045, 0.28, 300); }],
    'tonnerre': [5.2, function (d) { // le claquement, puis l'éclair tout entier qui arrive, morceau par morceau, de plus en plus loin
      var r = hasard(467), i, t;
      balayage(d, FE, 0, 0.22, 0.8, chute, 2600, 700, 0.7, 0.3);
      for (i = 0; i < 13; i++) { t = 0.05 + 3.4 * r() * r(); mode(d, FE, t, 34 + 38 * r(), 0.16 + 0.16 * r(), 0.75 * (1 - t / 4.4), false); balayage(d, FE, t, 0.9, 1.3 * (1 - t / 4.6), chute, 420 - 60 * t, 90, 0.6, 0.6 * r()); }
      balayage(d, FE, 0.2, 4.8, 1.2, chute, 190, 60, 0.5, 0.5);
    }],
    'sonnerie': [1.5, function (d) { // le feu : une vraie cloche, battue douze fois par seconde
      for (var i = 0; i < 16; i++) { cloche(d, FE, 0.004 + i * 0.084, 1318, 0.055, 0.36, 0.9); cloche(d, FE, 0.004 + i * 0.084, 2093, 0.03, 0.26, 0.8); }
    }],
    'gong': [1.4, function (d) { cloche(d, FE, 0, 587.33, 0.34, 0.5, 0.45); cloche(d, FE, 0, 880, 0.2, 0.22, 0.4); }]
  };
  var SYNONYMES = { 'decrochage': 'alarme-decrochage', 'splash': 'eclabousse', 'verrouillage': 'verrou', 'gagne': 'reussite', 'perdu': 'echec', 'crash': 'choc', 'decompte': 'bip', 'touché': 'touche' };
  /* alarmes jouées une fois : on prend quelques tours de la boucle */
  function extrait(nom, duree) {
    return function () {
      var t = BOUCLES[nom](), s = t.canaux[0], d = new Float32Array(Math.round(duree * t.fe)), i;
      for (i = 0; i < d.length; i++) d[i] = s[i % s.length];
      return { fe: t.fe, canaux: [adoucir(d, t.fe, 0.004, 0.05)] };
    };
  }
  var EXTRAITS = { 'alarme-decrochage': extrait('avertisseur', 0.9), 'alarme-terrain': extrait('terrain', 1.25), 'alarme-survitesse': extrait('survitesse', 8 / 7) };

  function aCle(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function nomBruitage(nom) {
    nom = String(nom);
    if (aCle(SYNONYMES, nom)) nom = SYNONYMES[nom];
    if (nom === 'terrain' || nom === 'survitesse') nom = 'alarme-' + nom;
    return aCle(BRUITAGES, nom) || aCle(EXTRAITS, nom) ? nom : null;
  }

  var tables = {}; // tables calculées, gardées d'une partie à l'autre
  function table(nom) {
    if (aCle(tables, nom)) return tables[nom];
    var t = null, b;
    if (aCle(BOUCLES, nom)) t = BOUCLES[nom]();
    else if (aCle(EXTRAITS, nom)) t = EXTRAITS[nom]();
    else if (aCle(BRUITAGES, nom)) {
      b = vide(BRUITAGES[nom][0]);
      BRUITAGES[nom][1](b);
      filtrer(b, 'haut', 35, 0.7, FE, 0, false);
      t = { fe: FE, canaux: [adoucir(b, FE, 0.0005, 0.02)] };
    }
    if (t) tables[nom] = t;
    return t;
  }

  /* ================================================================
   * 3. Les moteurs : quelles boucles, à quelle vitesse, à quel niveau
   * ================================================================ */
  var MOTEURS = {
    piston: { vent: 62, genre: 'explosion', ralenti: 680, maxi: 2700, boucles: ['p4-bas', 'p4-mi', 'p4-haut'], noms: [720, 1450, 2500], helice: 'p4-helice', toursHelice: 2500, moulinet: 21, petarade: 0.35, niveau: 0.9 },
    voltige: { vent: 80, genre: 'explosion', ralenti: 700, maxi: 2700, boucles: ['p6-bas', 'p6-mi', 'p6-haut'], noms: [720, 1450, 2500], helice: 'p6-helice', toursHelice: 2500, moulinet: 19, petarade: 0.7, niveau: 0.62 },
    auto4: { vent: 55, genre: 'explosion', ralenti: 850, maxi: 6800, boucles: ['a4-bas', 'a4-mi', 'a4-haut'], noms: [900, 2300, 5000], petarade: 0.6, niveau: 0.8 },
    auto6: { vent: 60, genre: 'explosion', ralenti: 800, maxi: 7800, boucles: ['a6-bas', 'a6-mi', 'a6-haut'], noms: [900, 2600, 6000], petarade: 0.9, niveau: 0.85 },
    turboprop: { genre: 'turboprop', ralenti: 720, maxi: 1200, boucles: ['tp-turbine', 'tp-souffle'], helice: 'tp-helice', toursHelice: 1200, moulinet: 9, niveau: 1 },
    jet: { genre: 'jet', ralenti: 0.22, maxi: 1, boucles: ['jet-grondement', 'jet-souffle', 'jet-soufflante', 'jet-scie', 'jet-coeur'], niveau: 1 },
    electrique: { vent: 50, genre: 'electrique', ralenti: 0, maxi: 15000, boucles: ['elec', 'elec-souffle'], niveau: 0.8 }
  };
  var AVIONS = { cigale: 'piston', mistral: 'voltige', pelican: 'turboprop', comete: 'jet', zenith: 'jet', piston6: 'voltige', helice: 'piston', reacteur: 'jet', turbopropulseur: 'turboprop' };
  function fiche(type, options) {
    if (type === null || type === undefined || type === false) return null;
    type = String(type);
    if (aCle(AVIONS, type)) type = AVIONS[type];
    if (type === 'piston' && options && options.cylindres >= 6) type = 'voltige';
    var f = aCle(MOTEURS, type) ? MOTEURS[type] : MOTEURS.piston, P = options && options.vrais && aCle(PAQUETS, options.vrais) ? PAQUETS[options.vrais] : null, k, r;
    if (!P) return f; // pas de vrai son : le moteur calculé
    if (!P.fiches[type]) {
      r = P.fiches[type] = {}; for (k in f) r[k] = f[k];
      r.sons = P;     // ses bruits enregistrés
      r.secours = f;  // si le téléphone refuse ses boucles
      if (P.moteur && f.genre === (P.moteur.electrique ? 'electrique' : 'explosion')) { r.genre = 'enregistre'; r.vrai = P; r.ralenti = P.moteur.ralenti; r.maxi = P.moteur.maxi; r.boucles = []; r.petarade = 0; }
    }
    return P.fiches[type];
  }

  /* ================================================================
   * 3 bis. Les vrais sons : des enregistrements, un paquet par voiture
   *    (fabriqués par outils/sons/ ; la forme de « meta » est dans docs/JEU-VOITURE.md)
   *    Chaque boucle compte un nombre entier de cycles du moteur et commence à la même phase
   *    de l'allumage. Parties au même instant, menées à une vitesse proportionnelle au régime,
   *    elles restent en phase : on passe de l'une à l'autre sans battement.
   * ================================================================ */
  var PAQUETS = {}, BOUCLES_MAX = 8; // huit boucles de moteur au plus en même temps
  var SANS_GAZ = 0.42;               // ce qu'il reste d'une boucle en charge, pied levé, là où le paquet n'a pas mieux
  /* dans un paquet, « échantillon × gain » est ce que l'on entend au bout du compte, volume à fond, vu de dehors. Ces deux facteurs rendent ce que
     la suite du graphe en retire : le mélange et le limiteur ; pour un petit bruit, le volume de 0,42 que lui donne le jeu */
  var RENDU = 1.3, RENDU_BRUIT = 2.76;

  function entree(p, e, fe) { // une ligne de « meta » : { s, fe, gain, dedans } → { s, fe, n, gain, dedans }, ou null si elle ne tient pas debout
    var d = e && typeof e.s === 'string' && e.s !== 'meta' && aCle(p, e.s) ? p[e.s] : null, f = nb(e && e.fe, fe), k = nb(e && e.gain, 1), i, pas;
    if (Object.prototype.toString.call(d) !== '[object Int16Array]' || d.length < 32 || !(f >= 8000 && f <= 96000) || !(k > 0 && k <= 32)) return null;
    pas = Math.max(1, Math.floor(d.length / 997));
    for (i = 0; i < d.length; i += pas) if (d[i]) return { s: e.s, fe: f, n: d.length, gain: k, dedans: borne(nb(e.dedans, 1), 0.2, 5) }; // dedans : ce que la cabine lui rend de niveau
    return null; // rien que du silence
  }
  /* une suite de boucles ; « brins » : les sections employées, chacune une fois */
  function piste(p, l, fe, electrique, brins, quoi) {
    var r = [], i, k, e, tr;
    if (!Array.isArray(l) || !l.length) throw quoi + '\u00a0: aucune boucle';
    for (i = 0; i < l.length; i++) {
      e = entree(p, l[i], fe);
      if (!e) throw quoi + '\u00a0: la boucle ' + (i + 1) + ' manque, est vide ou mal réglée';
      tr = nb(l[i].tr, 0);
      if (!electrique) { // le régime se recalcule : 0,05 % d'erreur, et deux boucles se décaleraient d'un cycle en quarante secondes
        k = nb(l[i].cycles, 0);
        if (!(k >= 1) || k !== Math.floor(k)) throw quoi + '\u00a0: ' + e.s + ' n’a pas un nombre entier de cycles';
        k = k * 120 * e.fe / e.n;
        if (l[i].tr !== undefined && !(Math.abs(tr / k - 1) < 0.002)) throw quoi + '\u00a0: ' + e.s + ' annonce ' + tr + ' tr/min, sa longueur en dit ' + k.toFixed(1);
        tr = k;
      }
      if (!(tr > 0)) throw quoi + '\u00a0: ' + e.s + ' n’a pas de régime';
      for (k = 0; k < brins.length; k++) if (brins[k].s === e.s) break;
      if (k === brins.length) { e.tr = tr; brins.push(e); }
      r.push({ i: k, tr: tr, p: e.gain * e.gain, d: e.dedans * e.dedans, ec: 0, ac: 2 * borne(nb(l[i].accord, 0), -0.5, 1) }); // p : puissance dehors ; d : dedans par rapport à dehors
    }
    return ranger(r);
  }
  function ranger(T) { // du plus bas au plus haut régime, et l'écart (logarithme) d'une boucle à la suivante. « accord » (-0,5 à 1) dit si elles se ressemblent, en phase
    T.sort(function (a, b) { return a.tr - b.tr; });
    for (var i = 0; i + 1 < T.length; i++) T[i].ec = Math.max(1e-6, Math.log(T[i + 1].tr / T[i].tr));
    return T;
  }
  function moteurVrai(p, m, fe) {
    var elec = m.genre === 'electrique', brins = [], C, L, r, e, h;
    if (!elec && m.genre !== 'explosion') throw 'moteur\u00a0: genre inconnu';
    C = piste(p, m.charge, fe, elec, brins, 'charge');
    L = m.leve && m.leve.length ? piste(p, m.leve, fe, elec, brins, 'pied levé') : [];
    if (brins.length > BOUCLES_MAX) throw 'moteur\u00a0: ' + brins.length + ' boucles, ' + BOUCLES_MAX + ' au plus';
    function sourd(c) { return { i: c.i, tr: c.tr, p: c.p * SANS_GAZ * SANS_GAZ, d: c.d, ec: 0, ac: 0 }; } // pied levé, là où rien n'est prévu : le moteur en charge, moins fort
    if (!L.length) L = C.map(sourd);
    else if (!elec) {
      if (C[0].tr < L[0].tr * 0.95) L.unshift(sourd(C[0]));
      h = C[C.length - 1]; if (h.tr > L[L.length - 1].tr * 1.4) L.push(sourd(h));
    }
    r = { electrique: elec, ralenti: nb(m.ralenti, elec ? 0 : 850), maxi: nb(m.maxi, elec ? 16000 : 6500), brins: brins, charge: C, leve: ranger(L), souffle: null, repos: null };
    if (!(r.maxi > r.ralenti)) throw 'moteur\u00a0: ralenti et régime maximal';
    e = m.souffle && m.souffle.length ? entree(p, m.souffle[0], fe) : null;
    if (e) { e.v = Math.max(1, nb(m.souffle[0].v, 14)); r.souffle = e; }
    if (elec && m.repos && m.repos.length) r.repos = entree(p, m.repos[0], fe); // pompes et ventilateurs : tant que le contact est mis
    return r;
  }
  /* vrais(id) : ce paquet est-il là ? vrais(id, paquet) : le ranger ; vrais(id, null) : l'oublier.
     Rien n'est calculé ici : un son devient un AudioBuffer quand on s'en sert. */
  function vrais(id, paquet) {
    var P, m, fe, k, l, i, e;
    id = String(id);
    if (paquet === undefined) { if (!aCle(PAQUETS, id)) return false; PAQUETS[id].vu = Date.now(); return true; }
    if (paquet === null) { delete PAQUETS[id]; return false; }
    vrais.refus = '';
    try {
      m = paquet.meta;
      if (!m || m.v !== 1) throw 'version inconnue';
      fe = nb(m.fe, 24000); P = { id: id, moteur: null, autre: null, bruits: {}, sons: {}, tampons: {}, fiches: {}, vu: Date.now() };
      if (m.moteur) P.moteur = moteurVrai(paquet, m.moteur, fe);
      if (m.autre) {
        P.autre = { brins: [], piste: null, roulement: null };
        P.autre.piste = piste(paquet, m.autre.moteur, fe, false, P.autre.brins, 'autre');
        if (P.autre.brins.length > 3) throw 'autre\u00a0: trois boucles au plus';
        e = m.autre.roulement && m.autre.roulement.length ? entree(paquet, m.autre.roulement[0], fe) : null;
        if (e) { e.v = Math.max(1, nb(m.autre.roulement[0].v, 14)); P.autre.roulement = e; }
      }
      for (k in m.bruits || {}) if (aCle(m.bruits, k) && Array.isArray(m.bruits[k])) { // un bruit abîmé laisse sa place au bruit calculé ; le reste sert
        l = [];
        for (i = 0; i < m.bruits[k].length; i++) {
          e = entree(paquet, m.bruits[k][i], fe);
          if (!e) { vrais.refus = k + '\u00a0: variante ' + (i + 1) + ' écartée'; continue; }
          e.prise = nb(m.bruits[k][i].prise, -1); e.lance = nb(m.bruits[k][i].lance, -1); e.fondu = borne(nb(m.bruits[k][i].fondu, 0.3), 0.05, 2); l.push(e);
        }
        if (l.length) P.bruits[k] = { l: l, dernier: -1 };
      }
      if (!P.moteur && !P.autre && !Object.keys(P.bruits).length) throw 'rien d’utilisable';
    } catch (x) { vrais.refus = typeof x === 'string' ? x : 'paquet illisible'; return false; }
    l = Object.keys(paquet); for (i = 0; i < l.length; i++) if (l[i] !== 'meta') P.sons[l[i]] = paquet[l[i]];
    PAQUETS[id] = P;
    if (id !== 'circulation') alleger(id);
    return true;
  }
  vrais.refus = '';
  /* place prise en mémoire (octets) : les 16 bits du paquet, puis les tampons du téléphone */
  vrais.memoire = function () {
    var o = 0, i, k;
    for (i in PAQUETS) { for (k in PAQUETS[i].sons) o += PAQUETS[i].sons[k] ? PAQUETS[i].sons[k].length * 2 : 0; for (k in PAQUETS[i].tampons) o += PAQUETS[i].tampons[k].length * 4; }
    return o;
  };
  /* on ne garde que la voiture que l'on conduit et la circulation : les autres rendent leur mémoire. Sans « garde » (une minute et demie
     après une partie), tout ce qui ne sert plus s'en va, sauf ce qu'une partie en préparation vient de demander */
  var OUBLI = 90000, minuteurOubli = 0;
  function alleger(garde) {
    var l = Object.keys(PAQUETS), i, k, x, pris, encore = !!garde, neuf = false;
    for (k = 0; k < vivants.length; k++) if (vivants[k].vrais()) encore = true;
    for (i = 0; i < l.length; i++) {
      x = l[i]; pris = x === garde || x === 'circulation' && encore;
      for (k = 0; k < vivants.length; k++) if (vivants[k].vrais() === x) pris = true;
      if (!pris && !garde && Date.now() - PAQUETS[x].vu < OUBLI - 5000) pris = neuf = true;
      if (!pris) delete PAQUETS[x];
    }
    if (neuf) oublierPlusTard();
  }
  function oublierPlusTard() { clearTimeout(minuteurOubli); minuteurOubli = setTimeout(alleger, OUBLI, null); }
  /* l'AudioBuffer d'un son enregistré, converti une seule fois ; les 16 bits d'origine ne servent plus */
  function tamponVrai(ctx, P, e) {
    if (aCle(P.tampons, e.s)) return P.tampons[e.s];
    var d = P.sons[e.s], b = ctx.createBuffer(1, d.length, e.fe), v = b.getChannelData(0), i;
    for (i = 0; i < d.length; i++) v[i] = d[i] / 32768;
    P.sons[e.s] = null;
    return (P.tampons[e.s] = b);
  }
  /* qui a ce bruit ? la voiture, sinon la circulation (bruits communs), sinon personne : ce sera le bruit calculé */
  function porteur(P, nom) {
    if (!P) return null;
    if (aCle(P.bruits, nom)) return P;
    return aCle(PAQUETS, 'circulation') && aCle(PAQUETS.circulation.bruits, nom) ? PAQUETS.circulation : null;
  }
  function variante(b, alea) { // au hasard, jamais deux fois de suite la même
    var n = b.l.length, i = 0;
    if (n > 1) { i = Math.floor(alea() * (b.dernier < 0 ? n : n - 1)); if (b.dernier >= 0 && i >= b.dernier) i++; }
    b.dernier = i;
    return b.l[i];
  }

  /* ================================================================
   * 4. Le graphe Web Audio (identique en direct et hors ligne)
   * ================================================================ */

  var tamponsAudio = {}; // AudioBuffer par table
  function tamponAudio(ctx, nom, calculer) {
    if (aCle(tamponsAudio, nom)) return tamponsAudio[nom];
    if (!calculer && !aCle(tables, nom)) return null; // pas encore prêt : on reste muet plutôt que de bloquer l'image
    var t = table(nom), b, c;
    if (!t) return null;
    b = ctx.createBuffer(t.canaux.length, t.canaux[0].length, t.fe);
    for (c = 0; c < t.canaux.length; c++) b.getChannelData(c).set(t.canaux[c]);
    tamponsAudio[nom] = b;
    // l'AudioBuffer a sa propre copie : la table brute ne sert plus
    t.canaux = null;
    delete tables[nom];
    return b;
  }

  /* un réglage du graphe : ne programme une rampe que si la cible a vraiment changé */
  function Reglage(param, v) { this.p = param; this.v = v; param.value = v; }
  Reglage.prototype.vers = function (v, t, tau, seuil) {
    var e = v - this.v; if (e < 0) e = -e;
    if (e === 0 || (v !== 0 && e < (this.v < 0 ? -this.v : this.v) * seuil)) return;
    this.v = v;
    this.p.setTargetAtTime(v, t, tau);
  };

  /* une couche = une boucle qui tourne, avec son niveau ; elle ne tourne que si on l'entend */
  function Couche(g, nom, dest) {
    this.g = g; this.nom = nom; this.src = null; this.vide = -1; this.taux = null;
    this.gain = g.ctx.createGain(); this.niv = new Reglage(this.gain.gain, 0); this.gain.connect(dest);
  }
  Couche.prototype.regler = function (niveau, taux, t, tau) {
    if (niveau < 0.0012) niveau = 0;
    if (!this.src) {
      if (!niveau || !this.lancer(taux, t)) return;
    }
    this.niv.vers(niveau, t, tau, 0.012);
    this.taux.vers(taux, t, 0.06, 0.004);
    if (niveau) this.vide = -1;
    else if (this.vide < 0) this.vide = t;
    else if (t - this.vide > 1 + tau * 8) this.arreter(t);
  };
  Couche.prototype.lancer = function (taux, t) {
    var b = tamponAudio(this.g.ctx, this.nom, this.g.differe);
    if (!b) return false;
    var s = this.g.ctx.createBufferSource();
    s.buffer = b; s.loop = true;
    this.taux = new Reglage(s.playbackRate, taux);
    s.connect(this.gain); s.start(t);
    this.src = s; this.vide = -1; this.g.crees += 1;
    return true;
  };
  Couche.prototype.arreter = function (t) {
    if (!this.src) return;
    try { this.src.stop(t); } catch (e) {}
    this.src = null; this.vide = -1;
  };

  /* un brin = une boucle enregistrée et son niveau ; un attelage = des brins menés ensemble, donc toujours en phase */
  function Brin(g, P, e, dest) {
    this.g = g; this.P = P; this.e = e; this.src = null; this.vide = -1; this.taux = null;
    this.gain = g.ctx.createGain(); this.niv = new Reglage(this.gain.gain, 0); this.gain.connect(dest);
    tamponVrai(g.ctx, P, e); // converti maintenant, pas au premier tour de roue
  }
  Brin.prototype.lancer = function (taux, t) {
    var s = this.g.ctx.createBufferSource();
    s.buffer = tamponVrai(this.g.ctx, this.P, this.e); s.loop = true;
    this.taux = new Reglage(s.playbackRate, taux);
    s.connect(this.gain); s.start(t);
    this.src = s; this.vide = -1; this.g.crees += 1;
  };
  Brin.prototype.arreter = Couche.prototype.arreter;
  /* un brin qui suit autre chose que le régime (l'air, le roulement) : comme une couche, il ne tourne que si on l'entend */
  Brin.prototype.regler = function (niveau, taux, t, tau) {
    if (niveau < 0.0012) niveau = 0;
    if (!this.src) { if (!niveau) return; this.lancer(taux, t); }
    this.niv.vers(niveau, t, tau, 0.012); this.taux.vers(taux, t, 0.1, 0.004);
    if (niveau) this.vide = -1; else if (this.vide < 0) this.vide = t; else if (t - this.vide > 1 + tau * 8) this.arreter(t);
  };
  var AVANCE = 0.02; // départ et vitesses se programment un rien à l'avance : ainsi toutes les boucles changent au même échantillon, même si le téléphone calcule du son pendant qu'on écrit
  function Attelage(g, P, brins, dest) {
    this.g = g; this.l = []; this.k = 0; this.vide = -1; this.p = new Float64Array(brins.length); // p : puissance voulue pour chaque brin
    for (var i = 0; i < brins.length; i++) this.l.push(new Brin(g, P, brins[i], dest));
  }
  /* la part w (en puissance) d'une piste au régime x : les deux boucles qui l'encadrent, en fondu régulier ; e : 1 dans la cabine, 0 dehors.
     Le niveau, lui, va tout droit (en décibels) de celui d'une boucle à celui de la suivante, et monte encore un peu après la dernière */
  Attelage.prototype.peser = function (T, x, w, e) {
    var p = this.p, n = T.length, i = 0, a, u, q0, q1;
    if (!(w > 0)) return;
    if (x <= T[0].tr || n < 2) { p[T[0].i] += w * T[0].p * (1 + e * (T[0].d - 1)); return; }
    while (i < n - 2 && x > T[i + 1].tr) i++;
    q0 = T[i].p * (1 + e * (T[i].d - 1)); q1 = T[i + 1].p * (1 + e * (T[i + 1].d - 1));
    u = Math.log(x / T[i].tr) / T[i].ec;
    if (u >= 1) { p[T[i + 1].i] += w * q1 * (q1 > q0 ? Math.min(2, Math.pow(q1 / q0, (u - 1) / 2)) : 1); return; } // la moitié de la pente (plus aiguë, elle porte déjà mieux), et 3 dB au plus
    a = u * u * (3 - 2 * u);
    w *= q0 * Math.pow(q1 / q0, u);
    if (T[i].ac) w /= 1 + T[i].ac * Math.sqrt(a * (1 - a)); // deux boucles qui se ressemblent s'ajoutent, au lieu de se mélanger : sans cela, une bosse au milieu du fondu
    p[T[i].i] += w * (1 - a); p[T[i + 1].i] += w * a;
  };
  /* k : le régime que l'on entend ; niv : le niveau d'ensemble ; tau : la durée du fondu. Toutes les vitesses changent au même instant */
  Attelage.prototype.mener = function (k, niv, t, tau) {
    var i, L = this.l, n = L.length, p = this.p, e;
    if (niv < 0.0004) niv = 0;
    if (!L[0].src && niv) { this.k = k; for (i = 0; i < n; i++) L[i].lancer(k / L[i].e.tr, t + AVANCE); } // départ groupé
    if (L[0].src) {
      e = k - this.k; if (e < 0) e = -e;
      if (e > this.k * 0.0015) { this.k = k; for (i = 0; i < n; i++) L[i].taux.p.setTargetAtTime(k / L[i].e.tr, t + AVANCE, 0.035); }
      for (i = 0; i < n; i++) L[i].niv.vers(niv * Math.sqrt(p[i]), t, tau, 0.012);
      if (niv) this.vide = -1; else if (this.vide < 0) this.vide = t;
    }
    for (i = 0; i < n; i++) p[i] = 0;
  };
  Attelage.prototype.reposer = function (t, delai) { // plus rien à entendre depuis un moment : elles s'arrêtent toutes ensemble
    if (this.vide < 0 || t - this.vide < delai) return;
    for (var i = 0; i < this.l.length; i++) this.l[i].arreter(t);
    this.vide = -1;
  };

  function th2(x) { var a = Math.exp(x), b = Math.exp(-x); return (a - b) / (a + b); } // tangente hyperbolique
  function courbeMoteur() { // saturation douce et un peu dissymétrique : harmoniques paires, le grave s'entend sur un petit haut-parleur
    var n = 1025, c = new Float32Array(n), i, x, z = th2(0.22), k = 1 / (th2(1.9 + 0.22) - z);
    for (i = 0; i < n; i++) { x = i / 512 - 1; c[i] = (th2(1.9 * x + 0.22) - z) * k; }
    return c;
  }
  function courbeSortie() { // transparente jusqu'à 0,6 puis s'arrondit : rien ne dépasse 0,8
    var n = 2049, c = new Float32Array(n), i, x, a;
    for (i = 0; i < n; i++) { x = i / 1024 - 1; a = x < 0 ? -x : x; if (a > 0.6) a = 0.6 + 0.24 * (1 - Math.exp(-(a - 0.6) / 0.24)); c[i] = x < 0 ? -a : a; }
    return c;
  }

  var MELANGE = 0.5; // place gardée sous le limiteur pour que les chocs et les alarmes ressortent
  function Graphe(ctx, volume, differe) {
    var g = this;
    g.ctx = ctx; g.differe = !!differe; g.crees = 0; g.ponctuels = [];
    function gain(v, dest) { var n = ctx.createGain(); n.gain.value = v; n.connect(dest); return n; }
    function filtre(type, f, q, dest) { var n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(dest); return n; }

    // sortie : mélange → coupe l'inaudible → limiteur doux → arrondi des crêtes → volume
    g.volume = ctx.createGain(); g.volume.gain.value = volume; g.volume.connect(ctx.destination);
    g.arrondi = ctx.createWaveShaper(); g.arrondi.curve = courbeSortie(); g.arrondi.connect(g.volume);
    g.comp = ctx.createDynamicsCompressor();
    g.comp.threshold.value = -15; g.comp.knee.value = 12; g.comp.ratio.value = 5; g.comp.attack.value = 0.004; g.comp.release.value = 0.2;
    g.comp.connect(g.arrondi);
    g.net = filtre('highpass', 50, 0.7, g.comp);
    g.mix = gain(MELANGE, g.net);   // baissé pendant que la tour parle
    g.fMix = new Reglage(g.mix.gain, MELANGE);
    g.dedans = gain(0.7, g.net);        // alarmes, radio, bruitages : jamais étouffés par la cabine
    // l'air et le sol, filtrés par la cabine
    g.lpAir = filtre('lowpass', 9000, 0.6, g.mix); g.fAir = new Reglage(g.lpAir.frequency, 9000);
    // le moteur
    g.lpMot = filtre('lowpass', 6000, 0.7, g.mix); g.fMot = new Reglage(g.lpMot.frequency, 6000);
    g.satur = ctx.createWaveShaper(); g.satur.curve = courbeMoteur(); g.satur.connect(g.lpMot);
    g.moteurs = gain(1, g.satur);
    g.fixes = 9;

    g.air = {}; // couches communes, créées une fois
    ['vent', 'trainee', 'roule', 'herbe', 'ecume', 'pluie'].forEach(function (n) { g.air[n] = new Couche(g, n, g.lpAir); });
    ['buffet', 'crisse', 'verin', 'electro'].forEach(function (n) { g.air[n] = new Couche(g, n, g.mix); });
    ['avertisseur', 'vibreur', 'survitesse', 'terrain'].forEach(function (n) { g.air[n] = new Couche(g, n, g.dedans); });
    g.liste = Object.keys(g.air).map(function (n) { return g.air[n]; });

    g.fiche = null; g.m = null;      // moteur en cours
    g.dernier = -1;
    // mémoire d'une image à l'autre (positions, détection de mouvement)
    g.train = -1; g.tTrain = -9; g.volets = -1; g.tVolets = -9; g.bougeTrain = 0; g.bougeVolets = 0; g.rapport = -99; g.coupe = -9; g.parle = false;
    g.cab = null; g.prend = -9; g.alea = Math.random; // vrais sons : la cabine, le démarrage en cours, le hasard des variantes
  }

  Graphe.prototype.moteur = function (f, t) {
    var g = this, i;
    if (f === g.fiche) return;
    if (g.m) { // l'ancien moteur s'éteint en fondu
      if (g.m.a) g.m.sortie.gain.cancelScheduledValues(t); // vrai moteur : son démarrage était peut-être en route
      g.m.sortie.gain.setTargetAtTime(0, t, 0.08);
      for (i = 0; i < g.m.couches.length; i++) g.m.couches[i].arreter(t + 0.6);
      g.m = null;
    }
    g.fiche = f;
    if (!f) return;
    if (f.vrai) {
      try { g.m = moteurEnregistre(g, f.vrai); return; } catch (x) { // le téléphone refuse ces boucles : le moteur calculé, plutôt que rien
        vrais.refus = 'moteur\u00a0: refusé par le téléphone'; f.vrai.moteur = null; f.vrai.fiches = {}; f = g.fiche = f.secours; if (!g.differe) demander(bouclesDe(f));
      }
    }
    var sortie = g.ctx.createGain(); sortie.gain.value = 1; sortie.connect(g.moteurs);
    var noms = f.boucles.concat(f.helice ? [f.helice] : []), m = { sortie: sortie, couches: [], petarade: null };
    for (i = 0; i < noms.length; i++) m.couches.push(new Couche(g, noms[i], sortie));
    if (f.petarade) m.petarade = new Couche(g, 'petarade', sortie);
    if (m.petarade) m.couches.push(m.petarade);
    g.m = m;
  };

  /* la cabine d'un vrai son : on ne l'étouffe pas, on l'adoucit. L'aigu baisse d'une dizaine de décibels au-dessus de 1 300 Hz (il reste
     de quoi l'entendre sur le haut-parleur d'un téléphone, qui ne rend presque rien sous 400 Hz), la caisse résonne un peu ; le niveau
     perdu est rendu par « dedans », boucle par boucle. Le son calculé garde, lui, son filtre et sa saturation. */
  function cabine(g) {
    var V = g.cab, c = g.ctx;
    if (V) return V;
    V = g.cab = {}; g.fixes += 3;
    V.passe = c.createBiquadFilter(); V.passe.type = 'lowpass'; V.passe.Q.value = -3; V.fPasse = new Reglage(V.passe.frequency, 9000); V.passe.connect(g.mix);
    V.aigu = c.createBiquadFilter(); V.aigu.type = 'highshelf'; V.aigu.frequency.value = 1300; V.fAigu = new Reglage(V.aigu.gain, 0); V.aigu.connect(V.passe);
    V.corps = c.createBiquadFilter(); V.corps.type = 'peaking'; V.corps.frequency.value = 220; V.corps.Q.value = 0.8; V.fCorps = new Reglage(V.corps.gain, 0); V.corps.connect(V.aigu);
    if (g.auto && g.auto.branche) V.passe.connect(g.auto.echo);
    return V;
  }
  function moteurEnregistre(g, P) {
    var M = P.moteur, V = cabine(g), s = g.ctx.createGain(), m;
    s.gain.value = 1; s.connect(V.corps);
    m = { sortie: s, couches: null, petarade: null, a: new Attelage(g, P, M.brins, s), souffle: null, repos: null, tourne: false, tRouge: -9, tZero: -9, tPlein: -9, coupe: false, prise: -9, dem: null };
    m.couches = m.a.l.slice();
    if (M.souffle) { m.souffle = new Brin(g, P, M.souffle, s); m.couches.push(m.souffle); }
    if (M.repos) { m.repos = new Brin(g, P, M.repos, s); m.couches.push(m.repos); }
    return m;
  }
  /* couper le démarreur ; « abréger » : il accélère avant la fin, on ne le fait pas attendre, le moteur tourne tout de suite */
  function taireDemarreur(m, t) {
    var d = m.dem; m.dem = null;
    d.gain.gain.cancelScheduledValues(t); d.gain.gain.setTargetAtTime(0, t, 0.05); try { d.src.stop(t + 0.4); } catch (e) {}
  }
  function abreger(m, t) {
    taireDemarreur(m, t); m.prise = -9;
    m.sortie.gain.cancelScheduledValues(t); m.sortie.gain.setTargetAtTime(1, t, 0.05);
  }
  /* zone rouge : le limiteur coupe les gaz quelques images, puis les rend sans que le régime soit retombé. C'est à ce retour qu'on le reconnaît, à chaque image : la boîte
     automatique, elle, monte aussi jusque-là avant de passer son rapport, mais les gaz ne reviennent qu'une fois le régime tombé */
  function guetter(g, o, t) {
    var m = g.m, c = nb(o.charge, -1);
    if (nb(o.tours, 0) < g.fiche.maxi * 0.97) m.tZero = -9;
    else if (c > 0.5) { if (t - m.tZero < 0.15) m.tRouge = t; m.tPlein = t; }
    else if (c < 0.1 && t - m.tPlein < 0.1) m.tZero = t;
  }

  /* un moteur enregistré : la boucle du régime, en charge ou pied levé */
  function majEnregistre(g, f, e, tr, c, marche, dop, t, dist, v) {
    var m = g.m, M = f.vrai.moteur, A = m.a, V = g.cab, n = part((tr - M.ralenti) / (M.maxi - M.ralenti), 0), tau = 0.03, x, w, niv;
    if (m.dem) { if (t >= m.prise) m.dem = null; else if (marche < 0.5 || (!m.dem.court || t >= m.dem.lance) && (c > 0.2 || tr > M.ralenti * 1.3 + 200)) abreger(m, t); }
    if (marche >= 0.5) m.tourne = true;
    else if (m.tourne) { m.tourne = false; if (!M.electrique && t >= m.prise && tr < M.ralenti * 1.6 && t > g.prend) duMoteur(g, 'arret', t, e.interieur, tr < M.ralenti * 0.75 ? 0.25 : 0); }
    if (M.electrique) niv = marche * Math.min(1, tr / 500); // elle s'entend dès six kilomètres à l'heure ; plus vite, elle siffle plus aigu, et c'est ce qui la fait paraître plus forte
    else {
      niv = marche * lisse(M.ralenti * 0.3, M.ralenti * 0.8, tr);
      if (t - m.tRouge < 0.4 && tr > M.maxi * 0.97) { c = 1; m.coupe = !m.coupe; if (m.coupe) niv *= 0.52; tau = 0.009; } // l'allumage se coupe et revient, sec, une quinzaine de fois par seconde (maj passe une trentaine de fois)
    }
    if (marche < 0.5) tau = 0.02;
    // un moteur n'est jamais parfaitement rond, surtout au ralenti
    x = 1 + (Math.sin(t * 5.3) + Math.sin(t * 8.9 + 1) * 0.7 + Math.sin(t * 2.17 + 2)) * (M.electrique ? 0.0003 : 0.0005 + 0.0036 * (1 - n) * (1 - n));
    w = c * c * (3 - 2 * c); // la pédale : du moteur retenu au moteur qui pousse, à puissance constante
    A.peser(M.charge, tr, w, e.interieur); A.peser(M.leve, tr, 1 - w, e.interieur);
    A.mener(Math.max(tr, M.electrique ? 40 : M.ralenti * 0.25) * x * e.doppler, niv * dop * RENDU, t, tau);
    A.reposer(t, 4); // moteur coupé, électrique arrêtée : les boucles ne tournent pas pour rien
    if (m.souffle) { x = v / M.souffle.v; m.souffle.regler(M.souffle.gain * RENDU * Math.pow(Math.min(1.4, x), 1.4) * (0.5 + 0.5 * e.interieur) * dop, 0.85 + 0.15 * Math.min(1.6, x), t, 0.1); }
    if (m.repos) m.repos.regler(marche * M.repos.gain * (1 + e.interieur * (M.repos.dedans - 1)) * RENDU * dop, 1, t, 0.25);
    x = e.interieur;
    // à 140 km/h, la boucle d'une électrique tourne deux fois plus vite : son souffle monterait avec elle, et l'on entendrait un avion
    V.fPasse.vers(borne(Math.min(M.electrique ? 3500 : 11000, x * (4500 + 3000 * c) + (1 - x) * 11000) / (1 + dist / 160), 300, 11000), t, 0.07, 0.02);
    V.fAigu.vers(x * (3 * c - 10) + (1 - x) * (1.5 * c - 1.5) + (M.electrique ? 2.5 * c - 2.5 : 0), t, 0.07, 0.03); // une électrique n'a qu'une boucle : pied levé, elle s'adoucit ici
    V.fCorps.vers(3 * x, t, 0.07, 0.03);
  }

  /* moteurs à explosion : les trois boucles tournent en phase, le fondu suit le régime */
  function majExplosion(g, f, e, tr, c, marche, dop, t) {
    var L = g.m.couches, N = f.noms, x = Math.max(tr, f.ralenti * 0.25), a, b, i, w0 = 0, w1 = 0, w2 = 0;
    if (x <= N[0]) w0 = 1;
    else if (x >= N[2]) w2 = 1;
    else {
      i = x < N[1] ? 0 : 1; a = Math.log(x / N[i]) / Math.log(N[i + 1] / N[i]); a = a * a * (3 - 2 * a); b = Math.sqrt(1 - a); a = Math.sqrt(a);
      if (i) { w1 = b; w2 = a; } else { w0 = b; w1 = a; }
    }
    var n = part((x - f.ralenti) / (f.maxi - f.ralenti), 0);
    var vie = marche * lisse(f.ralenti * 0.3, f.ralenti * 0.8, tr);
    var niv = f.niveau * vie * (0.36 + 0.64 * Math.pow(n, 0.75)) * (0.42 + 0.58 * c) * dop;
    // toutes les boucles reçoivent leur vitesse au même instant : elles restent en phase
    var libre = !L[0].src, k = x * e.doppler;
    if (libre) { // départ groupé, seulement quand les trois sont prêtes
      if (niv < 0.0012) { if (f.helice) L[3].regler(0, 1, t, 0.1); return; }
      for (i = 0; i < 3; i++) if (!tamponAudio(g.ctx, L[i].nom, g.differe)) return;
      for (i = 0; i < 3; i++) L[i].lancer(k / N[i], t);
      g.vitMot = k;
    }
    L[0].niv.vers(niv * w0, t, 0.05, 0.012); L[1].niv.vers(niv * w1, t, 0.05, 0.012); L[2].niv.vers(niv * w2, t, 0.05, 0.012);
    a = k - g.vitMot; if (a < 0) a = -a;
    if (a > g.vitMot * 0.0015) {
      g.vitMot = k;
      for (i = 0; i < 3; i++) L[i].taux.p.setTargetAtTime(k / N[i], t, 0.035);
    }
    if (f.helice) {
      a = tr / f.toursHelice; b = a * a; // le bruit d'hélice grimpe très vite avec la vitesse de bout de pale
      L[3].regler((0.1 + 0.5 * b) * Math.min(1, a * 3) * (0.55 + 0.45 * c * marche) * (1 - 0.35 * e.interieur), Math.max(0.05, a * e.doppler), t, 0.06);
    }
    if (g.m.petarade) g.m.petarade.regler(f.petarade * vie * lisse(0.35, 0.6, n) * lisse(0.18, 0.02, c) * (1 - 0.5 * e.interieur), 0.9 + 0.3 * n, t, 0.08);
  }

  function majTurboprop(g, f, e, r, tr, c, marche, dop, t) {
    var L = g.m.couches, a = tr / f.toursHelice, ng = marche * (0.58 + 0.42 * r);
    L[2].regler(f.niveau * (0.1 + 0.26 * a * a + 0.5 * c * a) * Math.min(1, a * 3) * dop, Math.max(0.05, a * e.doppler), t, 0.07);
    L[0].regler(marche * (0.15 - 0.06 * r) * (1 - 0.65 * e.interieur) * dop, Math.max(0.1, ng * e.doppler), t, 0.1); // au sol, au ralenti, on n'entend qu'elle
    L[1].regler(marche * (0.09 + 0.3 * r * r) * (1 + 0.35 * (1 - e.interieur)) * dop, 0.75 + 0.45 * r, t, 0.1);
  }

  function majJet(g, f, e, n1, marche, dop, t) {
    var L = g.m.couches, n2 = 0.6 + 0.4 * part((n1 - 0.22) / 0.78, 0), p = Math.pow(n1, 2.4), inv = e.inverseurs * lisse(0.3, 0.6, n1), k = f.niveau * dop * marche;
    L[0].regler(k * (0.1 + 0.95 * p + 0.35 * inv), 0.72 + 0.5 * n1, t, 0.12);
    L[1].regler(k * (0.05 + 0.5 * p + 0.45 * inv) * (1 - 0.35 * e.interieur), 0.7 + 0.5 * n1, t, 0.12);
    L[2].regler(k * (0.1 + 0.16 * n1) * lisse(0.05, 0.2, n1) * (1 - 0.45 * e.interieur), Math.max(0.05, n1 * e.doppler), t, 0.12);
    L[3].regler(k * 0.34 * lisse(0.76, 0.95, n1) * (1 - 0.25 * e.interieur), Math.max(0.05, n1 * e.doppler), t, 0.12);
    L[4].regler(k * (0.12 - 0.07 * n1) * (1 - 0.7 * e.interieur), Math.max(0.05, n2 * e.doppler), t, 0.12);
  }

  function majElectrique(g, f, e, tr, c, marche, dop, t) {
    var L = g.m.couches, a = tr / 9000, n = part(tr / f.maxi, 0);
    L[0].regler(marche * f.niveau * Math.min(1, a * 9) * (0.1 + 0.3 * c + 0.12 * n) * dop, Math.max(0.02, a * e.doppler), t, 0.05);
    L[1].regler(marche * f.niveau * (0.02 + 0.28 * n) * dop, 0.6 + 0.8 * n, t, 0.08);
  }

  /* état lu, recopié ici pour ne rien allouer */
  var E = { interieur: 1, doppler: 1, inverseurs: 0 };
  function lu(o, vol, cle, d) { // dans l'état donné, sinon dans le modèle de vol
    var x = o[cle];
    if ((x === undefined || x === null) && vol) x = vol[cle];
    return nb(x, d);
  }
  function lu01(o, vol, cle) { return borne(lu(o, vol, cle, 0), 0, 1); }

  Graphe.prototype.maj = function (o, t) {
    var g = this, A = g.air, f = g.fiche, x;
    if (f && f.vrai) guetter(g, o, t);
    if (t - g.dernier < 0.026 && g.dernier >= 0) return; // une image sur deux suffit à 60 images par seconde
    g.dernier = t;

    var V = o.vol || null, v = Math.max(0, lu(o, V, 'vitesse', V ? nb(V.vi, 0) : 0)), vs = Math.max(0, lu(o, V, 'vitesseSol', V ? nb(V.vsol, v) : v));
    var marche = part(o.marche, 1), c = lu(o, V, 'charge', -1);
    E.interieur = part(o.interieur, 1); E.doppler = borne(nb(o.doppler, 1), 0.5, 2); E.inverseurs = borne(lu(o, V, 'inverseurs', 0), 0, 1);
    var dist = Math.max(0, nb(o.distance, 0)) * (1 - E.interieur), dop = 1 / (1 + dist / 55), ouvert = 1 - E.interieur;

    /* moteur */
    if (f) {
      var tr = lu(o, V, 'tours', -1), n;
      if (f.genre === 'jet') { if (tr > 1.2) tr /= 100; }
      if (tr < 0) tr = lu(o, V, 'regime', -1) * f.maxi;
      if (tr < 0) tr = marche ? f.ralenti : f.moulinet ? Math.min(f.maxi * 0.45, Math.max(0, v - 14) * f.moulinet) : 0; // moteur coupé : l'hélice tourne encore dans le vent
      n = part((tr - f.ralenti) / (f.maxi - f.ralenti), 0); // 0 au ralenti, 1 à fond
      if (f.genre === 'jet') marche *= lisse(0.1, 0.2, tr);
      else if (V && o.marche === undefined) marche = lisse(0.004, 0.014, nb(V.charge, 1)) * (V.panne ? 0.7 : 1); // panne : plus rien n'arrive aux cylindres
      c = c < 0 ? n : Math.min(1, c);
      if (o.rapport !== undefined && o.rapport !== null && o.rapport !== g.rapport) {
        if (g.rapport !== -99) { g.coupe = t; if (!f.vrai) g.jouer('rapport', t, 0.35 + 0.25 * n, 1, 0); }
        g.rapport = o.rapport;
      }
      if (t - g.coupe < 0.12) c *= 0.15; // coupure d'allumage au passage du rapport
      if (t < g.prend) marche = 0;       // le démarreur tourne encore
    }
    if (f && f.vrai) majEnregistre(g, f, E, tr, c, marche, dop, t, dist, v);
    else if (f) {
      // un moteur n'est jamais parfaitement rond, surtout au ralenti
      x = 1 + (Math.sin(t * 5.3) + Math.sin(t * 8.9 + 1) * 0.7 + Math.sin(t * 2.17 + 2)) * (0.0012 + 0.0045 * (1 - n) * (f.genre === 'explosion' ? 1 : 0.15));
      tr *= x;
      if (f.genre === 'explosion') majExplosion(g, f, E, tr, c, marche, dop, t);
      else if (f.genre === 'turboprop') majTurboprop(g, f, E, Math.pow(c, 0.6), tr, c, marche, dop, t);
      else if (f.genre === 'jet') majJet(g, f, E, tr, marche, dop, t);
      else majElectrique(g, f, E, tr, c, marche, dop, t);
      // dehors : timbre ouvert ; dans la cabine : étouffé, un peu plus clair plein gaz
      x = f.genre === 'jet' ? 700 + 500 * c : 950 + 950 * c;
      x = x * Math.pow((3200 + 6500 * c) / (x * (1 + dist / 260)) + 0.02, ouvert);
      g.fMot.vers(borne(x, 200, 11000), t, 0.07, 0.02);
    }

    /* l'air : son niveau suit la vitesse, avec de lentes bouffées */
    var q = 1 - Math.exp(-Math.pow(v / (f && f.vent || 95), 1.7)), souffle = 1 + 0.12 * Math.sin(t * 0.83 + Math.sin(t * 0.31) * 2) + 0.08 * Math.sin(t * 2.1 + 1);
    A.vent.regler(0.68 * q * souffle * (0.8 + 0.2 * ouvert) * (dist > 0 ? dop : 1), 0.62 + 0.75 * Math.min(1, v / 210), t, 0.15);
    var volets = lu01(o, V, 'volets'), train = lu01(o, V, 'train'), dec = lu01(o, V, 'decrochage'), trainee = 0.34 * volets + 0.3 * train + 0.8 * lu01(o, V, 'aerofreins') + 0.5 * E.inverseurs + 0.35 * dec;
    A.trainee.regler(0.8 * Math.min(1, trainee) * Math.min(1, v * v / 5500) * dop, 0.7 + 0.5 * Math.min(1, v / 110), t, 0.12);
    g.fAir.vers(E.interieur > 0.5 ? 1500 + 1100 * q : 8500, t, 0.1, 0.02);

    /* le sol, l'eau, la pluie */
    var sol = part(o.sol, V && V.auSol ? 1 : 0), surface = o.surface || (V && V._ ? V._.typeSol : ''), mou = surface === 'herbe' || surface === 'terre' || surface === 'foret' ? 1 : 0, rl = sol * Math.pow(Math.min(1, vs / 42), 0.75) * dop;
    if (vs < 0.4) rl = 0;
    A.roule.regler((1 - mou) * rl * (1.4 + 0.5 * part(o.freins, 0)), 0.42 + 0.85 * Math.min(1.2, vs / 50), t, 0.06);
    A.herbe.regler(mou * rl * 1.2, 0.5 + 0.7 * Math.min(1.2, vs / 45), t, 0.06);
    var eau = Math.max(lu01(o, V, 'ecope') * 1.5, lu01(o, V, 'flotte') * Math.min(1, vs / 24) * 1.1);
    A.ecume.regler(eau * dop, 0.75 + 0.4 * Math.min(1, vs / 45), t, 0.09);
    A.pluie.regler(part(o.pluie, 0) * (0.3 + 0.45 * Math.min(1, v / 70)) * (0.55 + 0.45 * E.interieur), 0.95 + 0.12 * Math.min(1, v / 100), t, 0.3);
    A.crisse.regler(part(o.glisse, 0) * 0.55 * dop, 0.86 + 0.2 * Math.min(1, vs / 40), t, 0.035);

    if (o.auto) g.voiture(o, o.auto, t, dop, v, vs);

    /* décrochage : la cellule tremble, puis l'avertisseur chante (anche, ou vibreur de manche sur les gros) */
    var avert = lu(o, V, 'avertisseur', -1), gros = f && (f.genre === 'jet' || f.genre === 'turboprop');
    if (avert < 0) avert = sol > 0.5 ? 0 : lisse(0.2, 0.42, dec);
    A.buffet.regler(1.15 * Math.pow(dec, 1.4) * Math.min(1, v / 22) * (0.5 + 0.5 * E.interieur), 0.85 + 0.35 * dec, t, 0.06);
    x = avert * (0.45 + 0.55 * E.interieur);
    A.avertisseur.regler(gros ? 0 : x * 0.42, 0.9 + 0.2 * dec, t, 0.03);
    A.vibreur.regler(gros ? x * 0.95 : 0, 1, t, 0.03);
    var terrain = o.terrain || o.alarme === 'terrain', surv = lu(o, V, 'survitesse', 0) > 0 || o.alarme === 'survitesse';
    A.terrain.regler(terrain ? 0.5 : 0, 1, t, 0.015);
    A.survitesse.regler(surv && !terrain ? 1.25 : 0, 1, t, 0.015);

    // le reste s'efface un peu sous une alarme, beaucoup sous la voix de la tour
    g.fMix.vers(MELANGE * (g.parle ? g.voix() : terrain || surv || avert > 0.5 ? 0.72 : 1), t, 0.12, 0);

    /* train et volets : on entend les vérins tant que la position bouge, puis le verrou */
    if (lu(o, V, 'train', -1) >= 0) {
      if (g.train >= 0 && Math.abs(train - g.train) > 0.0008) {
        if (!g.bougeTrain) { g.bougeTrain = 1; g.jouer('cran', t, 0.6, 0.9, 0); }
        g.tTrain = t;
      }
      if (g.bougeTrain && (train <= 0.001 || train >= 0.999 || t - g.tTrain > 0.6)) {
        if (train <= 0.001 || train >= 0.999) g.jouer('verrou', t, 0.85, train > 0.5 ? 1 : 0.88, 0);
        g.bougeTrain = 0;
      }
      g.train = train;
    }
    A.verin.regler(g.bougeTrain ? 0.4 * (0.45 + 0.55 * E.interieur) * dop : 0, 0.94 + 0.1 * train, t, 0.05);
    if (lu(o, V, 'volets', -1) >= 0) {
      if (g.volets >= 0 && Math.abs(volets - g.volets) > 0.0005) {
        if (!g.bougeVolets) { g.bougeVolets = 1; g.jouer('cran', t, 0.5, 1.15, 0); }
        g.tVolets = t;
      }
      if (g.bougeVolets && t - g.tVolets > 0.12) g.bougeVolets = 0;
      g.volets = volets;
    }
    A.electro.regler(g.bougeVolets ? 0.34 * (0.4 + 0.6 * E.interieur) * dop : 0, gros ? 0.82 : 1, t, 0.045);
  };

  /*
   * 4 bis. Une voiture (o.auto, absent en avion : rien de ceci n'existe alors)
   *   auto : { route, paves, gravier, bosse (trottoir, terre), eau (0..1 : part de chaque sol sous les roues, chaussée mouillée),
   *            toit (pluie sur la tôle), tunnel 0..1, autre : { tours, charge, distance, pan, vitesse, doppler, part (0..1, 1 : son fondu) } (la voiture la plus proche) | null }
   */
  Graphe.prototype.voiture = function (o, a, t, dop, v, vs) {
    var g = this, C = g.auto, n, i, x, y, e = E.interieur;
    if (!C) {
      C = g.auto = {};
      ['route', 'paves', 'gravier', 'gerbe'].forEach(function (k) { C[k] = new Couche(g, k, g.lpAir); g.liste.push(C[k]); });
      C.toit = new Couche(g, 'toit', g.mix); g.liste.push(C.toit);
      /* l'autre voiture : un moteur de plus, filtré par la distance, placé à gauche ou à droite */
      C.pan = g.ctx.createStereoPanner ? g.ctx.createStereoPanner() : null;
      C.filtre = g.ctx.createBiquadFilter(); C.filtre.type = 'lowpass'; C.filtre.frequency.value = 2400;
      if (C.pan) { C.filtre.connect(C.pan); C.pan.connect(g.mix); } else C.filtre.connect(g.mix);
      C.autre = new Couche(g, 'a4-mi', C.filtre); C.souffle = new Couche(g, 'route', C.filtre); g.liste.push(C.autre, C.souffle); C.vrai = null;
      /* le tunnel : un écho court et clair, fabriqué une fois */
      try {
        n = Math.round(g.ctx.sampleRate * 1.5); x = g.ctx.createBuffer(2, n, g.ctx.sampleRate);
        for (i = 0; i < 2; i++) { var d = x.getChannelData(i), r = hasard(700 + i), k, bas = 0; for (k = 0; k < n; k++) { y = k / n; bas += ((r() * 2 - 1) - bas) * (0.5 - 0.38 * y); d[k] = bas * Math.pow(1 - y, 3.2) * (k < 260 ? k / 260 : 1); } }
        C.echo = g.ctx.createConvolver(); C.echo.buffer = x; C.retour = g.ctx.createGain(); C.retour.gain.value = 0; C.echo.connect(C.retour); C.retour.connect(g.net);
        C.fEcho = new Reglage(C.retour.gain, 0);
      } catch (z) { C.echo = null; }
    }
    var u = Math.min(1.3, vs / 25), sol = vs < 0.3 ? 0 : dop, f = 0.5 + 0.62 * Math.min(1.3, vs / 28);
    g.air.roule.regler(0, 1, t, 0.06); g.air.herbe.regler(sol * nb(a.bosse, 0) * Math.min(1, vs / 9) * 0.9, 0.5 + 0.6 * u, t, 0.05);
    C.route.regler(sol * nb(a.route, 0) * (0.10 + 0.50 * Math.pow(u, 1.25)) * (1 - 0.22 * e), f, t, 0.07);
    C.paves.regler(sol * nb(a.paves, 0) * Math.min(1, 0.25 + vs / 11) * 0.85, 0.35 + vs / 12, t, 0.05);
    C.gravier.regler(sol * nb(a.gravier, 0) * Math.min(1, 0.2 + vs / 10) * 0.8, 0.55 + 0.5 * u, t, 0.05);
    C.gerbe.regler(sol * nb(a.eau, 0) * Math.pow(u, 1.3) * (0.62 - 0.25 * e), 0.7 + 0.4 * u, t, 0.1);
    g.air.pluie.regler(nb(a.toit, 0) * (e > 0.5 ? 0.16 : 0.3), 1, t, 0.3); C.toit.regler(nb(a.toit, 0) * e * 0.62, 0.95 + 0.06 * Math.sin(t * 0.7), t, 0.3);
    x = a.autre;
    if (!C.vrai && x && x.distance < 70 && aCle(PAQUETS, 'circulation') && PAQUETS.circulation.autre) try { voisine(g, C, PAQUETS.circulation); } catch (z3) { PAQUETS.circulation.autre = null; demander(['a4-mi']); } // refusée par le téléphone : la voiture calculée
    if (C.vrai) { if (C.autre.src) C.autre.regler(0, 1, t, 0.2); if (C.souffle.src) C.souffle.regler(0, 1, t, 0.2); majVoisine(C, x && x.distance < 70 ? x : null, e, t); }
    else if (x && x.distance < 70) {
      y = part(x.part, 1) / (1 + x.distance * x.distance / 90); C.autre.regler(0.55 * y * (0.45 + 0.55 * nb(x.charge, 0.4)) * (1 - 0.5 * e), borne(nb(x.tours, 1800) / 2300, 0.3, 2.4), t, 0.07);
      C.souffle.regler(0.5 * y * Math.min(1, nb(x.vitesse, 0) / 16) * (1 - 0.45 * e), 0.9, t, 0.07);
      if (C.pan) C.pan.pan.setTargetAtTime(borne(nb(x.pan, 0), -1, 1), t, 0.08);
    } else { C.autre.regler(0, 1, t, 0.2); C.souffle.regler(0, 1, t, 0.2); }
    if (C.echo) {
      y = nb(a.tunnel, 0);
      if (y > 0.02 && !C.branche) { C.branche = true; g.lpMot.connect(C.echo); g.lpAir.connect(C.echo); if (g.cab) g.cab.passe.connect(C.echo); } else if (y <= 0.02 && C.branche && C.fEcho.v < 0.003 && !g.differe) { C.branche = false; try { g.lpMot.disconnect(C.echo); g.lpAir.disconnect(C.echo); if (g.cab) g.cab.passe.disconnect(C.echo); } catch (z2) { /* déjà fait */ } }
      C.fEcho.vers(y * (0.85 - 0.25 * e), t, 0.18, 0.01);
    }
  };

  /* la voiture d'à côté, enregistrée du bord de la route : son moteur, et l'air qu'elle déplace */
  function voisine(g, C, P) {
    var A = P.autre, q = C.vrai = { A: A, a: new Attelage(g, P, A.brins, C.filtre), passe: A.roulement ? new Brin(g, P, A.roulement, C.filtre) : null, f: new Reglage(C.filtre.frequency, 5000) };
    g.liste = g.liste.concat(q.a.l, q.passe ? [q.passe] : []);
  }
  function majVoisine(C, x, e, t) {
    var q = C.vrai, A = q.A, y = 0, d, v;
    if (!x) { q.a.mener(1500, 0, t, 0.2); q.a.reposer(t, 2.5); if (q.passe) q.passe.regler(0, 1, t, 0.2); return; }
    d = x.distance; v = nb(x.vitesse, 0); y = RENDU * part(x.part, 1) * (1 - 0.5 * e) / (1 + d * d / 90);
    q.a.peser(A.piste, nb(x.tours, 1800), 1, 0);
    q.a.mener(Math.max(500, nb(x.tours, 1800)) * borne(nb(x.doppler, 1), 0.8, 1.25), y * (0.45 + 0.55 * nb(x.charge, 0.4)), t, 0.07);
    if (q.passe) q.passe.regler(A.roulement.gain * y * Math.min(1.5, Math.pow(v / A.roulement.v, 1.3)), 0.8 + 0.2 * Math.min(1.8, v / A.roulement.v), t, 0.07);
    q.f.vers(borne(9000 / (1 + d / 9) * (1 - 0.45 * e), 700, 9000), t, 0.08, 0.03); // l'aigu se perd avec la distance, et derrière la vitre
    if (C.pan) C.pan.pan.setTargetAtTime(borne(nb(x.pan, 0), -1, 1), t, 0.08);
  }

  /* un enregistrement du moteur lui-même (démarrage, arrêt) suit le chemin des boucles : même cabine, même échelle de niveau.
     « lance » : quand les cylindres prennent ; « prise » : quand la boucle du ralenti peut entrer. « court » : le démarreur ne tourne que ce
     temps-là avant que le moteur prenne ; pour un arrêt, elle a calé : le moteur s'éteignait déjà, on prend le bruit un peu plus loin, et plus bas */
  function duMoteur(g, nom, t, dedans, court) {
    var P = porteur(g.fiche.sons, nom), e, b, v, prise = 0, lance = 0, saut = 0, k = RENDU;
    if (!P) return null;
    e = variante(P.bruits[nom], g.alea);
    try { b = tamponVrai(g.ctx, P, e); } catch (x) { delete P.bruits[nom]; return null; }
    if (nom === 'demarrage') {
      prise = e.prise >= 0 && e.prise < b.duration ? e.prise : Math.max(0, b.duration - 0.35);
      lance = e.lance >= 0 && e.lance < prise ? e.lance : prise;
      if (court > 0 && lance > court) { saut = lance - court; lance = court; prise -= saut; }
    } else if (court > 0) { saut = Math.min(court, b.duration / 3); k *= 0.5; }
    v = g.emettre(b, t, e.gain * k * (1 + dedans * (e.dedans - 1)), 1, 0, g.cab.corps, saut);
    v.prise = t + prise; v.lance = t + lance; v.fondu = e.fondu; v.court = court > 0;
    return v;
  }
  /* le démarreur, puis le moteur qui prend : la boucle du ralenti entre pendant que l'enregistrement s'éteint.
     t : maintenant, le moteur se tait ; le démarreur part « delai » plus tard. Rend le temps, en secondes, avant que le moteur tourne (0 : rien à attendre) */
  Graphe.prototype.demarrer = function (t, delai, volume, dedans, court) {
    var g = this, f = g.fiche, m = g.m, v = null, s;
    if (!f || !m) return 0;
    if (f.genre === 'electrique' || f.vrai && f.vrai.moteur.electrique) { // une électrique n'a pas de démarreur : le contacteur de sa batterie s'il est enregistré, ou rien
      if (porteur(f.sons, 'demarrage')) g.jouer('demarrage', t + delai, volume, 1, 0);
      return 0;
    }
    if (f.vrai) v = duMoteur(g, 'demarrage', t + delai, dedans, court);
    if (!v) { g.jouer('demarrage', t + delai, volume, 1, 0); g.prend = t + delai + 0.25; return delai + 0.25; } // le bruit calculé : le moteur s'y devine dès les premiers coups de démarreur
    if (m.dem) taireDemarreur(m, t);
    s = m.sortie.gain; s.cancelScheduledValues(t);
    if (m.tourne) s.setTargetAtTime(0, t, 0.02); else s.setValueAtTime(0, t);
    s.setTargetAtTime(1, v.prise, v.fondu / 3);
    m.dem = v; m.prise = v.prise;
    return v.prise - t;
  };

  /* sous la voix, le moteur s'efface, mais pas son démarreur : il se lance d'abord, et baisse quand le ralenti prend le relais */
  Graphe.prototype.voix = function () { return this.m && this.m.dem ? 1 : 0.45; };

  /* un bruitage : l'enregistrement de la voiture s'il existe, sinon le calcul */
  Graphe.prototype.jouer = function (nom, t, volume, hauteur, pan) {
    var g = this, P = porteur(g.fiche && g.fiche.sons, nom), e, b = null;
    if (P) { e = variante(P.bruits[nom], g.alea); try { b = tamponVrai(g.ctx, P, e); volume *= e.gain * RENDU_BRUIT; } catch (x) { delete P.bruits[nom]; } }
    if (!b) b = tamponAudio(g.ctx, nom, true);
    return b ? g.emettre(b, t, volume, hauteur, pan, g.dedans, 0) : false;
  };
  /* une source et son niveau, qui se débranchent tout seuls */
  Graphe.prototype.emettre = function (b, t, volume, hauteur, pan, dest, saut) {
    var g = this, ctx = g.ctx, P = g.ponctuels, v, i;
    if (!g.differe) {
      for (i = P.length - 1; i >= 0; i--) if (P[i].fin < t) { P[i].gain.disconnect(); P.splice(i, 1); }
      if (P.length >= 8) { v = P.shift(); v.gain.gain.setTargetAtTime(0, t, 0.02); try { v.src.stop(t + 0.15); } catch (e) {} }
    }
    v = { src: ctx.createBufferSource(), gain: ctx.createGain(), fin: t + b.duration / hauteur + 0.1 };
    v.src.buffer = b; v.src.playbackRate.value = hauteur; v.gain.gain.value = saut ? 0 : volume;
    v.src.connect(v.gain);
    if (pan && ctx.createStereoPanner) { var p = ctx.createStereoPanner(); p.pan.value = borne(pan, -1, 1); v.gain.connect(p); p.connect(dest); } else v.gain.connect(dest);
    if (saut) { v.src.start(t, saut); v.gain.gain.setTargetAtTime(volume, t, 0.012); } else v.src.start(t);
    P.push(v); g.crees += 2;
    return v;
  };

  Graphe.prototype.sources = function () {
    var n = 0, i, L = this.liste;
    for (i = 0; i < L.length; i++) if (L[i].src) n++;
    if (this.m) for (i = 0; i < this.m.couches.length; i++) if (this.m.couches[i].src) n++;
    return n;
  };

  Graphe.prototype.fermer = function () {
    var g = this, i, t = g.ctx.currentTime;
    for (i = 0; i < g.liste.length; i++) g.liste[i].arreter(t);
    if (g.m) for (i = 0; i < g.m.couches.length; i++) g.m.couches[i].arreter(t);
    for (i = 0; i < g.ponctuels.length; i++) { try { g.ponctuels[i].src.stop(t); } catch (e) {} }
    try { g.volume.disconnect(); } catch (e2) {}
  };

  /* ================================================================
   * 5. Préparation des boucles, par petites tranches
   * ================================================================ */

  function bouclesDe(f) { return f ? f.boucles.concat(f.helice ? [f.helice] : [], f.petarade ? ['petarade'] : []) : []; }
  var VOITURE = ['route', 'paves', 'gravier', 'toit', 'gerbe', 'a4-mi', 'clignotant', 'clignotant-fin', 'klaxon', 'balai', 'bordure', 'plastique', 'declencheur', 'portiere'];         // propre aux voitures : l'avion ne les prépare pas
  var COMMUNES = ['vent', 'trainee', 'roule'], RARES = ['electro', 'verin', 'touche', 'cran', 'verrou', 'buffet', 'avertisseur', 'vibreur', 'anneau', 'radio', 'radio-fin', 'terrain', 'survitesse', 'herbe', 'pluie', 'ecume', 'crisse'].concat(Object.keys(BRUITAGES).filter(function (n) { return VOITURE.indexOf(n) < 0; }));
  var file = [], minuteurFile = 0, attentes = [], contexteTampons = null;

  function pret(nom) { return aCle(tamponsAudio, nom) || aCle(tables, nom); }
  function demander(noms) {
    for (var i = 0; i < noms.length; i++) if (!pret(noms[i]) && file.indexOf(noms[i]) < 0) file.push(noms[i]);
    if (file.length && !minuteurFile) minuteurFile = setTimeout(avancer, 4);
  }
  function avancer() {
    minuteurFile = 0;
    // les bruits de base d'abord, chacun dans sa tranche
    if (!bruits.blanc) bruit('blanc');
    else if (!bruits.rose) bruit('rose');
    else if (file.length) {
      var n = file.shift();
      try { if (contexteTampons) tamponAudio(contexteTampons, n, true); else table(n); } catch (e) {}
    }
    if (file.length) minuteurFile = setTimeout(avancer, 6);
    else {
      bruits = {}; // 1 Mo de rendu ; ils se refont au besoin
      var l = attentes; attentes = [];
      for (var i = 0; i < l.length; i++) l[i]();
    }
  }
  var auSec = false;      // voiture : une mission sans pluie ne prépare ni l'averse ni le tonnerre (3 Mo de boucles)
  /* ce que les vrais sons remplacent ne se calcule plus : ni le temps, ni la mémoire du téléphone */
  function remplace(f, n) {
    if (n === 'a4-mi') return aCle(PAQUETS, 'circulation') && !!PAQUETS.circulation.autre && f.boucles.indexOf(n) < 0; // la voiture d'à côté
    if (n === 'demarrage' && (f.genre === 'electrique' || f.vrai && f.vrai.moteur.electrique)) return true; // une électrique n'a pas de démarreur
    return !!porteur(f.sons, n);
  }
  var ATTENDUS = /^(a4-mi|petarade|demarrage|clignotant|clignotant-fin)$/;       // options.attendu : les vrais sons sont en route, on ne calcule pas encore ce qu'ils remplacent
  function preparer(type, sec, options) {
    if (sec !== undefined) auSec = !!sec;
    var f = fiche(type || null, options), plusTard = options && options.attendu;
    if (/^auto|^electrique$/.test(String(type))) { demander((plusTard ? [] : bouclesDe(f)).concat(COMMUNES, VOITURE, ['rapport', 'herbe', 'pluie', 'crisse', 'crissement', 'choc', 'declic', 'bip', 'etape', 'anneau', 'reussite', 'echec', 'radio', 'radio-fin', 'tonnerre', 'demarrage']).filter(function (n) { return (!auSec || !/^(pluie|toit|gerbe|balai|tonnerre)$/.test(n)) && !remplace(f, n) && !(plusTard && ATTENDUS.test(n)); })); return new Promise(function (ok) { if (!file.length) ok(); else attentes.push(ok); }); }
    demander(bouclesDe(f).concat(COMMUNES, RARES));
    return new Promise(function (ok) { if (!file.length) ok(); else attentes.push(ok); });
  }

  /* ================================================================
   * 6. En direct : branchement sur l'appli
   * ================================================================ */

  function navigateur() { return typeof window !== 'undefined' && typeof document !== 'undefined'; }
  function classeAudio() { return navigateur() ? root.AudioContext || root.webkitAudioContext || null : null; }
  function reglage(cle, d) {
    try { var v = GG.reglages ? GG.reglages.get(cle) : undefined; return v === undefined ? d : v; } catch (e) { return d; }
  }
  function sonActif() { return !!reglage('son', true); }
  function gainVolume() { var v = nb(+reglage('volume', 0.8), 0.8); return v * v; } // même courbe que GG.sfx
  function geste() { try { var ua = navigator.userActivation; return !ua || ua.hasBeenActive; } catch (e) { return true; } }

  var propre = null; // contexte à nous, seulement si js/sfx.js n'est pas là (bancs d'essai)
  function contexte(eveille) {
    try {
      if (GG.sfx && GG.sfx.partager) return GG.sfx.partager(true, eveille);
      if (!propre) {
        if (!geste()) return null;
        var C = classeAudio(); if (!C) return null;
        propre = new C({ latencyHint: 'interactive' });
      }
      if (eveille && propre.state !== 'running' && geste()) { var p = propre.resume(); if (p && p.catch) p.catch(rien); }
      return propre;
    } catch (e) { return null; }
  }

  var vivants = [];
  /* iPhone en silencieux : ces sons-là ne s'entendent que si l'appli se dit lecteur. D'ordinaire un lecteur qui a déjà joué suffit (js/sfx.js),
     mais un appel reçu l'efface : on le redit le temps d'un jeu 3D, si nos sons sont mis (là où Safari sait l'entendre ; ailleurs, rien) */
  function lecteur(oui) { try { if (root.navigator.audioSession) root.navigator.audioSession.type = oui ? 'playback' : 'auto'; } catch (e) {} }

  function creer() {
    var g = null, choisi = null, pause = false, mort = false, coupure = 0, branche = true, silence = !classeAudio();

    /* le graphe naît dès que l'audio est permis : son activé et un premier geste */
    function assurer() {
      if (g || mort || silence) return !!g;
      if (!sonActif()) return false;
      var ctx = contexte(!pause);
      if (!ctx) return false;
      try {
        g = new Graphe(ctx, gainVolume(), false); lecteur(true);
        contexteTampons = ctx;
        if (choisi) g.moteur(choisi, ctx.currentTime);
        if (pause) couper(true);
      } catch (e) { g = null; silence = true; }
      return !!g;
    }
    function couper(vite) { // silence en fondu, puis le graphe ne calcule plus rien
      if (!g) return;
      clearTimeout(coupure);
      g.volume.gain.setTargetAtTime(0, g.ctx.currentTime, 0.025);
      coupure = setTimeout(function () { if (g && branche) { branche = false; try { g.volume.disconnect(); } catch (e) {} } }, vite ? 0 : 180);
    }
    function rendreLeSon() {
      if (!g || pause || !sonActif()) return;
      clearTimeout(coupure);
      if (!branche) { g.volume.connect(g.ctx.destination); branche = true; }
      g.volume.gain.setTargetAtTime(gainVolume(), g.ctx.currentTime, 0.06);
    }
    function surReglages(ev) {
      var cle = ev && ev.detail ? ev.detail.cle : '';
      if (mort || (cle && cle !== 'son' && cle !== 'volume')) return;
      if (!sonActif()) { couper(false); taire(); lecteur(false); return; }
      if (!g) { if (assurer() && !pause) contexte(true); return; }
      lecteur(true);
      if (!pause) { contexte(true); rendreLeSon(); }
    }
    function surVisibilite() {
      if (mort) return;
      if (document.hidden) taire();
      else if (g && !pause && sonActif()) contexte(true);
    }
    function surGeste() { if (!mort && !pause && sonActif()) { if (!g) assurer(); else if (g.ctx.state !== 'running') contexte(true); } }

    var ECOUTES = ['pointerup', 'touchend', 'keydown'];
    var s = {
      moteur: function (type, options) {
        try {
          choisi = fiche(type, options);
          if (mort || silence) return s;
          if (/^auto|^electrique$/.test(String(type))) preparer(type, undefined, options); else demander(bouclesDe(choisi).concat(COMMUNES, RARES));
          if (assurer()) g.moteur(choisi, g.ctx.currentTime);
        } catch (e) {}
        return s;
      },
      maj: function (etat) {
        if (!g || pause || mort || !branche || !etat) return;
        if (g.ctx.state !== 'running') return;
        try { g.maj(etat, g.ctx.currentTime); } catch (e) {}
      },
      jouer: function (nom, o) {
        try {
          if (mort || silence || !sonActif() || pause || !assurer() || g.ctx.state !== 'running') return false;
          var vrai = porteur(choisi && choisi.sons, String(nom)) ? String(nom) : null;
          nom = vrai || nomBruitage(nom);
          if (!nom) return false;
          // la position du train et des volets passe par maj() : le mouvement s'entend déjà, il ne manque que le levier
          if ((nom === 'train' && g.train >= 0) || (nom === 'volets' && g.volets >= 0)) return true;
          var v = 1, h = 1, pan = 0, delai = 0;
          if (o) { v = borne(nb(o.volume, 1), 0, 2); h = borne(nb(o.hauteur, nb(o.pitch, 1)), 0.25, 4); pan = nb(o.pan, 0); delai = borne(nb(o.delai, 0), 0, 5); }
          return !!g.jouer(nom, g.ctx.currentTime + 0.003 + delai, v * 0.8, h * (1 + (Math.random() - 0.5) * 0.03), pan);
        } catch (e) { return false; }
      },
      /* le contact, le démarreur, le moteur qui prend ; rend le temps (s) avant qu'il tourne, 0 si l'on n'entend rien */
      demarrer: function (o) {
        try {
          if (mort || silence || !sonActif() || pause || !assurer() || g.ctx.state !== 'running') return 0;
          return g.demarrer(g.ctx.currentTime + 0.003, borne(nb(o && o.delai, 0), 0, 5), borne(nb(o && o.volume, 1), 0, 2) * 0.8, part(o && o.interieur, 1), nb(o && o.court, 0));
        } catch (e) { return 0; }
      },
      dire: function (texte, o) { return !mort && !pause && dire(texte, o); },
      pause: function (oui) {
        oui = !!oui;
        if (mort || oui === pause) return;
        pause = oui;
        try {
          if (oui) { taire(); couper(false); if (g) contexte(false); } else if (g || assurer()) { contexte(true); rendreLeSon(); }
        } catch (e) {}
      },
      detruire: function () {
        if (mort) return;
        mort = true; taire(); clearTimeout(coupure);
        var i = vivants.indexOf(s), gg = g;
        if (i >= 0) vivants.splice(i, 1);
        if (navigateur()) {
          document.removeEventListener('gg-reglages', surReglages);
          document.removeEventListener('visibilitychange', surVisibilite);
          ECOUTES.forEach(function (n) { document.removeEventListener(n, surGeste, true); });
        }
        if (gg) {
          try { gg.volume.gain.setTargetAtTime(0, gg.ctx.currentTime, 0.03); } catch (e) {}
          setTimeout(function () { try { gg.fermer(); } catch (e) {} gg = null; }, 200); // le minuteur du dessous partage ces variables : sans cela, il tiendrait tout ce son une minute et demie
        }
        g = null;
        if (!vivants.length && navigateur()) {
          lecteur(false);
          try { if (GG.sfx && GG.sfx.partager) GG.sfx.partager(false); else if (propre && propre.state === 'running') propre.suspend().catch(rien); } catch (e) {}
          // les boucles servent à la partie suivante ; sans nouvelle partie, on rend la mémoire
          setTimeout(function () { if (!vivants.length) { tamponsAudio = {}; tables = {}; bruits = {}; } }, 90000);
        }
        if (navigateur() && Object.keys(PAQUETS).length) oublierPlusTard(); // les vrais sons aussi, même si un avion a pris l'air entre-temps
      },
      vrais: function () { return !mort && choisi && choisi.sons ? choisi.sons.id : ''; }, // la voiture dont on joue les enregistrements
      /* petits plus, pour les tests et l'intégration */
      stats: function () {
        return { actif: !!g && branche && !pause, contexte: g ? g.ctx.state : 'absent', sources: g ? g.sources() : 0, vrai: !!(g && g.fiche && g.fiche.vrai),
          noeuds: g ? g.fixes + g.sources() * 2 + (g.m ? 1 : 0) + g.ponctuels.length * 2 : 0, crees: g ? g.crees : 0, preparation: file.length };
      },
      ecarter: function (oui) { if (g) { g.parle = !!oui; g.fMix.vers(MELANGE * (oui ? g.voix() : 1), g.ctx.currentTime, 0.12, 0); } } // le moteur s'efface pendant qu'on parle
    };
    if (!silence) {
      vivants.push(s);
      document.addEventListener('gg-reglages', surReglages);
      document.addEventListener('visibilitychange', surVisibilite);
      ECOUTES.forEach(function (n) { document.addEventListener(n, surGeste, true); });
      assurer();
      demander(COMMUNES);
    }
    return s;
  }

  /* ================================================================
   * 7. La voix de la tour (synthèse vocale du téléphone)
   * ================================================================ */

  var parole = null, minuteurParole = 0;
  function voixFrancaise() {
    var l = root.speechSynthesis.getVoices() || [], i, v = null;
    for (i = 0; i < l.length; i++) {
      if (!/^fr/i.test(l[i].lang || '') || l[i].localService === false) continue; // voix locale seulement : marche hors ligne
      if (!v || /^fr[-_]fr/i.test(l[i].lang) && !/^fr[-_]fr/i.test(v.lang)) v = l[i];
    }
    return v;
  }
  function voixPossible() {
    return navigateur() && !!root.speechSynthesis && typeof root.SpeechSynthesisUtterance === 'function';
  }
  function finParole() {
    clearTimeout(minuteurParole);
    if (!parole) return;
    parole = null;
    var s = vivants[vivants.length - 1];
    if (s) { s.ecarter(false); s.jouer('radio-fin', { volume: 0.6 }); }
  }
  /* dire(texte, {vitesse, hauteur}) → true si la phrase va être prononcée ; n'attend jamais, n'échoue jamais.
     Les phrases s'affichent toujours à l'écran : la voix est un plus. */
  function dire(texte, o) {
    try {
      if (!texte || !voixPossible() || !sonActif() || reglage('voixTour', true) === false || document.hidden) return false;
      var v = voixFrancaise();
      if (!v) return false;
      var S = root.speechSynthesis, s = vivants[vivants.length - 1], u = new root.SpeechSynthesisUtterance(String(texte));
      if (parole) { parole.onend = parole.onerror = null; parole = null; }
      S.cancel();
      u.voice = v; u.lang = v.lang; u.volume = borne(gainVolume() * 1.2, 0, 1);
      u.rate = borne(nb(o && o.vitesse, 1.1), 0.5, 2); u.pitch = borne(nb(o && o.hauteur, 0.92), 0, 2);
      u.onend = u.onerror = finParole;
      parole = u; // gardée : sinon certains navigateurs l'oublient avant la fin
      if (s) { s.jouer('radio', { volume: 0.6 }); s.ecarter(true); }
      setTimeout(function () { if (parole === u) { try { S.speak(u); } catch (e) { finParole(); } } }, 200);
      clearTimeout(minuteurParole);
      minuteurParole = setTimeout(finParole, 3000 + String(texte).length * 130); // filet si « fin » n'arrive jamais
      return true;
    } catch (e) { return false; }
  }
  function taire() {
    if (!parole) return;
    parole.onend = parole.onerror = null; parole = null; clearTimeout(minuteurParole);
    try { root.speechSynthesis.cancel(); } catch (e) {}
    for (var i = 0; i < vivants.length; i++) vivants[i].ecarter(false);
  }
  if (voixPossible()) { try { root.speechSynthesis.getVoices(); } catch (e) {} } // la liste se charge en arrière-plan

  /* ================================================================
   * 8. Rendu hors ligne (analyse et tests) : le même graphe
   *    scenario = { moteur, options, etat: objet ou function (t) → etat,
   *                 sons: [{t, nom, volume, hauteur, pan}], volume, pas,
   *                 demarrer: seconde du coup de démarreur (rien avant), interieur: 0 ou 1 pour lui,
   *                 repart: seconde où il redémarre après s'être arrêté, graine: hasard des variantes }
   * ================================================================ */
  function rendre(scenario, secondes) {
    var C = root.OfflineAudioContext || root.webkitOfflineAudioContext, sc = scenario || {};
    if (typeof sc === 'function') sc = { etat: sc };
    if (!C) return Promise.resolve(null);
    try {
      var fe = sc.fe || 44100, ctx = new C(2, Math.ceil(fe * secondes), fe), g = new Graphe(ctx, nb(sc.volume, 1), true), t, pas = sc.pas || 1 / 60, i, l = sc.sons || [], n;
      g.alea = hasard(nb(sc.graine, 1));
      if (sc.moteur) g.moteur(fiche(sc.moteur, sc.options), 0);
      if (sc.demarrer !== undefined) g.demarrer(0, nb(sc.demarrer, 0), 0.56, part(sc.interieur, 1), 0);
      for (i = 0; i < l.length; i++) { n = porteur(g.fiche && g.fiche.sons, l[i].nom) ? l[i].nom : nomBruitage(l[i].nom); if (n) g.jouer(n, l[i].t || 0, nb(l[i].volume, 1) * 0.8, nb(l[i].hauteur, 1), nb(l[i].pan, 0)); }
      if (sc.etat) for (t = 0; t < secondes; t += pas) { if (sc.repart !== undefined && t >= sc.repart && t < sc.repart + pas) g.demarrer(t, 0, 0.48, part(sc.interieur, 1), 0.45); g.maj(typeof sc.etat === 'function' ? sc.etat(t) : sc.etat, t); }
      return new Promise(function (ok, ko) {
        ctx.oncomplete = function (e) { ok(e.renderedBuffer); };
        var p = ctx.startRendering();
        if (p && p.then) p.then(ok, ko);
      });
    } catch (e) { return Promise.reject(e); }
  }

  GG.sim.sons = {
    creer: creer, rendre: rendre, preparer: preparer, vrais: vrais, table: table, dire: dire, taire: taire,
    voix: function (oui) { // sans argument : la voix peut-elle parler ?
      if (oui !== undefined) { if (GG.reglages) GG.reglages.set('voixTour', !!oui); if (!oui) taire(); return !!oui; }
      try { return voixPossible() && reglage('voixTour', true) !== false && !!voixFrancaise(); } catch (e) { return false; }
    },
    noms: Object.keys(BRUITAGES).concat(Object.keys(EXTRAITS)), boucles: Object.keys(BOUCLES), moteurs: Object.keys(MOTEURS)
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.sons;
})(typeof self !== 'undefined' ? self : globalThis);
