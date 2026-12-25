/*
 * GGgames — Crampons (quads et buggys) : le son, entièrement fabriqué sur le téléphone. Aucun fichier audio. Cahier : docs/JEU-QUAD.md, § 7.1.
 *
 *   GG.sim.quadSons.preparer('sanglier' | [ids]) → Promise   fabrique les sons par tranches de quelques millisecondes (à lancer pendant le chargement ; en roulant, un petit pas toutes les 40 ms)
 *   Q = GG.sim.quadSons.creer({sons, vehicule, passager, sol, heure, meteo, volume})
 *       sons       l'objet de GG.sim.sons.creer() : il a demandé le haut-parleur à l'appli ; ou directement un contexte audio (essais)
 *       vehicule   'sanglier' | 'grillon' | 'sauterelle' | 'tarasque'      passager   true : un peu de jeu dans le harnais et les sacoches
 *       sol        S (quad-sol.js), pour l'ambiance du lieu ; absent, il est lu dans v      heure 0..24, meteo {vent, pluie, nuages}      volume 0..1 (1)
 *   Q.maj(v, dt, camera)       une fois par image ; v : l'état de la physique (§ 5) ; camera : celle de THREE, ou {x, y, z, cap} (degrés), ou rien
 *                              plus d'appel pendant une demi-seconde (image perdue, avarie, page figée) : le son se tait de lui-même ; l'appel suivant le rend
 *   Q.autre(k, w, camera)      le véhicule d'un autre joueur, k de 0 à 7, après maj ; w a la forme de v ; Q.autre(k, null) : il est parti
 *   Q.cable(w)                 le treuil d'un autre tient ma machine : w a la forme de v.treuil ; null : il l'a lâchée. Avant maj
 *   Q.evenement(e)             un fait de la physique, si on veut le dire soi-même (maj lit déjà v.evenements : ne pas faire les deux)
 *   Q.jouer(nom, {volume, hauteur, pan, delai})      un bruit précis : voir GG.sim.quadSons.noms ('crabot', 'relais', 'porte', 'pierre', 'cloche'…)
 *   Q.reglages({heure, meteo, volume, ambiance})     en cours de partie ; volume et ambiance de 0 à 1
 *   Q.pause(oui) ; Q.detruire() ; Q.stats()
 *   GG.sim.quadSons.rendre(scene, secondes) → Promise<AudioBuffer>      le même graphe, hors ligne : essais et contrôle
 *   GG.sim.quadSons.duree(), .pire()      millisecondes passées à fabriquer les sons, et le plus long bloc (essais)
 *
 * Comment c'est fait
 * ------------------
 * Le moteur est une source et un pot. La source, ce sont de vraies suites d'explosions, calculées une à une (deux tours par explosion, aucune pareille :
 * le battement d'un gros monocylindre), rangées en boucles à quelques régimes ; elles tournent toutes en même temps, calées au cycle près, et l'on glisse de
 * l'une à l'autre. Le pot, lui, ne change pas de taille quand le moteur monte : ses résonances sont dans un filtre fixe (ConvolverNode). C'est ce qui évite
 * l'effet de bande accélérée. Une autre famille de boucles porte la retenue, une autre l'admission, une autre les bruits de mécanique.
 *
 * Le terrain est une pluie de petits chocs : chaque nature a ses grains (combien par seconde, de quelle taille, sur quoi ils tapent). Rien de tout cela ne
 * crée d'objet en roulant : ce sont des boucles dont on règle le niveau. Seuls lancent un bruit ponctuel les faits (un crabot, une jante, un plongeon) et le
 * pneu qui prend une arête (la vitesse des suspensions le dit). Ces coups passent à côté du limiteur : ils ressortent, si petit que soit le haut-parleur.
 * Un coup franc est plus fort quand le moteur force, et creuse un court instant tout le reste (Graphe.creuser) : plein gaz, on l'entend encore.
 *
 * Un téléphone ne rend presque rien sous 300 Hz. Le grave du moteur est donc aussi donné par ses harmoniques (saturation douce et « renfort ») : on
 * entend le battement même là où il n'y a plus de basses.
 *
 * Et l'oreille se repose : à allure constante le moteur s'efface un peu ; à l'arrêt, le pays revient (cigales, oiseaux, rivière, sonnailles).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, DPI = 2 * PI, sin = Math.sin, cos = Math.cos, exp = Math.exp, sqrt = Math.sqrt, pow = Math.pow, log = Math.log, abs = Math.abs, floor = Math.floor, ceil = Math.ceil,
    round = Math.round, max = Math.max, min = Math.min;
  var FM = 24000;                                                             /* échantillons par seconde : rien d'utile au-dessus de 12 kHz, et tout pèse moitié moins */
  var INFIME = 1e-24;                                                         /* ajouté dans les filtres : un son qui s'éteint à l'infini ralentit le processeur cent fois (nombres dénormalisés) */

  function rien() {}
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }
  function lisse(a, b, v) { var t = (v - a) / (b - a); t = t < 0 ? 0 : t > 1 ? 1 : t; return t * t * (3 - 2 * t); }
  function aCle(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }

  /* ================================================================== 1. la boîte à outils (calcul pur) */

  function hasard(g) {
    var a = g | 0;
    return function () { a = (a + 0x6D2B79F5) | 0; var t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  var NB = 262144, BLANC = null;                                              /* un seul bruit blanc, lu à des endroits différents ; oublié dès que tout est prêt */
  function blanc() {
    if (BLANC) return BLANC;
    var x = 22222, k, b = BLANC = new Float32Array(NB);
    for (k = 0; k < NB; k++) { x = (Math.imul(x, 1664525) + 1013904223) | 0; b[k] = x * 4.656612873e-10; }
    return b;
  }
  function silence(n) { return new Float32Array(n); }
  /* un sinus déjà calculé : SI[(phase × 8192) & 8191], phase en tours (positive) */
  var SI = new Float32Array(8192); (function () { for (var k = 0; k < 8192; k++) SI[k] = sin(DPI * k / 8192); })();

  /*
   * filtre à deux pôles, sur place. « pb » passe-bas, « ph » passe-haut, « bande » (0 dB au centre), « cloche » (± db). Une boucle n'a pas de début : on lui
   * fait d'abord entendre sa propre fin. (chauffe = 0 : un bruit ponctuel, qui commence dans le silence.)
   */
  function filtrer(x, type, f, q, fe, chauffe, db) {
    var w = DPI * min(f, fe * 0.48) / fe, c = cos(w), s = sin(w), a = s / (2 * q), A, b0, b1, b2, a0, a1, a2, n = x.length, k, u, y, z1 = 0, z2 = 0;
    if (type === 'pb') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; }
    else if (type === 'ph') { b0 = (1 + c) / 2; b1 = -1 - c; b2 = b0; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; }
    else if (type === 'bande') { b0 = a; b1 = 0; b2 = -a; a0 = 1 + a; a1 = -2 * c; a2 = 1 - a; }
    else { A = pow(10, (db || 0) / 40); b0 = 1 + a * A; b1 = -2 * c; b2 = 1 - a * A; a0 = 1 + a / A; a1 = b1; a2 = 1 - a / A; }
    b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
    if (chauffe !== 0) for (k = max(0, n - ceil(fe * (chauffe || 0.12))); k < n; k++) { u = x[k] + INFIME; y = b0 * u + z1; z1 = b1 * u - a1 * y + z2; z2 = b2 * u - a2 * y; }
    for (k = 0; k < n; k++) { u = x[k] + INFIME; y = b0 * u + z1; z1 = b1 * u - a1 * y + z2; z2 = b2 * u - a2 * y; x[k] = y; }
    return x;
  }
  /* une chose qui sonne : ajoute à y la réponse amortie (fréquence f, qualité q) aux coups rangés dans e ; un coup de force 1 donne une sonnerie d'amplitude g */
  function sonner(y, e, f, q, g, fe, chauffe) {
    var w = DPI * min(f, fe * 0.47) / fe, r = exp(-PI * f / q / fe), a = 2 * r * cos(w), b = r * r, s = g * sin(w), n = y.length, p = n & ~1, k, u = 0, v = 0, z;
    if (chauffe !== 0) for (k = max(0, n - ceil(fe * min(0.35, 2 * q / f))); k < n; k++) { z = e[k] + a * u - b * v + INFIME; v = u; u = z; }
    for (k = 0; k < p; k += 2) { v = e[k] + a * u - b * v + INFIME; y[k] += s * v; u = e[k + 1] + a * v - b * u; y[k + 1] += s * u; }
    if (p < n) y[p] += s * (e[p] + a * u - b * v);
    return y;
  }
  /* une ondulation lente qui se referme sur elle-même : 1 en moyenne, ± prof, entre f0 et f1 hertz ; jamais négative */
  function vie(n, fe, f0, f1, prof, R) {
    var m = max(8, ceil(n / 48)), E = new Float64Array(m + 1), y = silence(n), k0 = max(1, round(f0 * n / fe)), k1 = max(k0, round(f1 * n / fe)), j, k, h, p, u, i, d = m / n;
    for (j = 0; j < 7; j++) { h = DPI * (k0 + floor(R() * (k1 - k0 + 1))) / m; p = R() * DPI; for (k = 0; k <= m; k++) E[k] += cos(h * k + p); }
    for (k = 0; k <= m; k++) E[k] = max(0, 1 + prof * E[k] / 2.65);
    for (k = 0; k < n; k++) { u = k * d; i = u | 0; u -= i; y[k] = E[i] + (E[i + 1] - E[i]) * u; }
    return y;
  }
  /* du souffle : bruit blanc passé dans une suite de filtres [type, f, q], au niveau (efficace) voulu, modelé par une enveloppe ; ajouté à y */
  function souffler(y, fe, filtres, niveau, R, env) {
    var n = y.length, b = blanc(), o = floor(R() * NB), x = silence(n), k, s = 0;
    for (k = 0; k < n; k++) x[k] = b[(k + o) & (NB - 1)];
    /* le raccord : les derniers centièmes glissent vers ce qui précède le début */
    var m = min(n >> 2, round(fe * 0.03)), t; for (k = 0; k < m; k++) { t = k / m; x[n - m + k] = x[n - m + k] * sqrt(1 - t) + b[(o - m + k + NB) & (NB - 1)] * sqrt(t); }
    for (k = 0; k < filtres.length; k++) filtrer(x, filtres[k][0], filtres[k][1], filtres[k][2] || 0.7, fe, undefined, filtres[k][3]);
    for (k = 0; k < n; k += 3) s += x[k] * x[k];
    s = niveau / sqrt(s * 3 / n + 1e-12);
    if (env) for (k = 0; k < n; k++) y[k] += x[k] * s * env[k]; else for (k = 0; k < n; k++) y[k] += x[k] * s;
    return y;
  }
  /*
   * une pluie de petits chocs. modes : [fréquence, qualité, force, combien par seconde] ; loi : 1, tous pareils ; 3, beaucoup de faibles et quelques forts ;
   * rythme(t en 0..1 de la boucle) → 0..1 : les chocs viennent plutôt quand il vaut 1
   */
  function grains(y, fe, modes, loi, R, rythme) {
    var n = y.length, e = silence(n), j, k, m, c, a, p;
    for (j = 0; j < modes.length; j++) {
      m = modes[j]; c = max(1, round(m[3] * n / fe)); e.fill(0); a = m[2] / sqrt(1 + m[3] / 60);
      for (k = 0; k < c; k++) { p = R(); if (rythme && R() > rythme(p)) { p = R(); if (R() > rythme(p)) continue; } e[(p * n) | 0] += a * pow(R(), loi) * (R() < 0.5 ? -1 : 1); }
      sonner(y, e, m[0] * (0.97 + 0.06 * R()), m[1], 1, fe);
    }
    return y;
  }
  /* des bulles (et des clapots) : de petits sifflements amortis qui montent ou descendent ; « loin » : la boucle se referme */
  function bulles(y, fe, combien, f0, f1, d0, d1, monte, force, R) {
    var n = y.length, c = round(combien * n / fe), k, j, m, p, f, a, h, w, u, d;
    for (k = 0; k < c; k++) {
      p = floor(R() * n); u = R(); f = f0 * pow(f1 / f0, u); m = ceil((d0 + (d1 - d0) * (1 - u) * (0.5 + R())) * fe); a = force * pow(R(), 1.6); h = 0; w = f / fe * 8192; d = 1 / m;
      for (j = 0; j < m; j++) { u = j * d; h += w * (1 + monte * u); if (p >= n) p -= n; y[p++] += a * SI[h & 8191] * (1 - u) * (1 - u) * (u < 0.083 ? u * 12 : 1); }
    }
    return y;
  }
  function efficace(x) { var s = 0, k, n = x.length; for (k = 0; k < n; k++) s += x[k] * x[k]; return sqrt(s / n); }
  function crete(x) { var s = 0, k, n = x.length, a; for (k = 0; k < n; k++) { a = x[k] < 0 ? -x[k] : x[k]; if (a > s) s = a; } return s; }
  function tasser(x, d) { var a = d / (crete(x) + 1e-9), k, n = x.length, u; for (k = 0; k < n; k++) { u = a * x[k]; x[k] = u / sqrt(1 + u * u); } return x; }      /* écrase en douceur ce qui dépasse ; d : combien de fois trop fort on parle */
  function multiplier(x, g) { for (var k = 0, n = x.length; k < n; k++) x[k] *= g; return x; }

  /* ---- pour les bruits ponctuels */
  function coupSourd(y, fe, t, f0, f1, duree, a) {                            /* un corps lourd : un grave qui tombe */
    var i = round(t * fe), m = min(y.length - i, ceil(duree * 3.2 * fe)), k, h = 0;
    var p = 1, q = 1, dp = exp(-3 / fe / duree), dq = exp(-1.9 / fe / duree), e = 1 / (0.0012 * fe);
    for (k = 0; k < m; k++) { h += (f1 + (f0 - f1) * p) / fe * 8192; y[i + k] += a * SI[h & 8191] * q * min(1, k * e); p *= dp; q *= dq; }
  }
  function choquer(y, fe, t, modes, a, R) {                                   /* un choc sec sur un objet : modes [f, q, force] ; un tout petit bruit d'attaque */
    var e = silence(y.length), i = round(t * fe), k, m = round(0.0016 * fe), b = blanc(), o = floor(R() * NB);
    for (k = 0; k < m && i + k < e.length; k++) e[i + k] = a * (k ? 0.5 * b[(o + k) & (NB - 1)] * (1 - k / m) : 1);
    for (k = 0; k < modes.length; k++) sonner(y, e, modes[k][0] * (0.985 + 0.03 * R()), modes[k][1], modes[k][2], fe, 0);
  }
  function bouffee(y, fe, t, monte, tombe, type, f, q, a, R) {                /* une bouffée de bruit : monte et tombe en secondes */
    var i = round(t * fe), n = y.length - i, m = min(n, ceil((monte + tombe * 6) * fe)), x = silence(max(1, m)), k, b = blanc(), o = floor(R() * NB), s, c = 0;
    for (k = 0; k < m; k++) x[k] = b[(o + k) & (NB - 1)];
    filtrer(x, type, f, q, fe, 0);
    for (k = 0; k < m; k++) c += x[k] * x[k];
    c = a / sqrt(c / m + 1e-12) * 0.6; s = exp(-1 / tombe / fe); o = monte * fe;
    for (k = 0; k < m; k++) { if (k < o) y[i + k] += x[k] * c * k / o; else { y[i + k] += x[k] * c; c *= s; } }
  }
  /* une note sifflée (oiseaux) : [début, durée, f au début, f à la fin, force, tremblement (part), vitesse du tremblement] */
  function siffler(y, fe, notes, t0) {
    var j, k, n, i, m, u, h, f, a, g;
    for (j = 0; j < notes.length; j++) {
      n = notes[j]; i = round((n[0] + (t0 || 0)) * fe); m = ceil(n[1] * fe); h = 0;
      f = n[2]; g = pow(n[3] / n[2], 1 / m);
      for (k = 0; k < m && i + k < y.length; k++) {
        u = k / m; f *= g; h += (n[5] ? f * (1 + n[5] * SI[(n[6] * k / fe * 8192) & 8191]) : f) / fe * 8192; a = SI[h & 8191]; y[i + k] += n[4] * (u < 0.2 ? u * 5 * (2 - 5 * u) : (1 - u) * (1.5 - 0.3125 * u) * 0.87) * (a + 0.12 * (2 * a * a - 1));
      }
    }
    return y;
  }
  /* au loin : l'air mange les aigus, et les versants renvoient un peu de tout */
  function eloigner(y, fe, coupe, part) {
    var n = y.length, d = [round(0.0531 * fe), round(0.0797 * fe), round(0.1133 * fe)], x = y.slice(0), j, k, m, z;
    for (j = 0; j < 3; j++) { z = 0; m = d[j]; for (k = m; k < n; k++) { z += 0.45 * (x[k - m] - z); x[k] += 0.62 * z; } }
    for (k = 0; k < n; k++) y[k] += part * (x[k] - y[k]);
    return filtrer(y, 'pb', coupe, 0.6, fe, 0);
  }

  /* ================================================================== 2. les moteurs */
  /*
   * angles     degrés (sur 720) des explosions ; un monocylindre n'en a qu'une, le bicylindre calé à 270° boite : 270 puis 450
   * noeuds     régimes auxquels la source est calculée
   * pot        résonances de l'échappement [fréquence, qualité, hauteur du pic en décibels] ; sec : ce qui en sort sans résonner (le claquement)
   * tuyau      l'onde qui fait l'aller et retour dans l'échappement : durée en secondes, part renvoyée ; c'est elle qui fait sonner chaque coup
   * boite      résonances de la boîte à air ; meca : celles du bloc (soupapes, piston, chaîne)
   * brut       0..1 : dureté des explosions ; irr : irrégularité d'un cycle à l'autre ; sature : de combien l'ensemble écrase ses crêtes
   * niveau     force d'ensemble ; admission, mecanique : leur part ; petarde : pétarades à la retenue ; grave, renfort : assise, et harmoniques du grave
   * courroie   variateur (0 : boîte à rapports) ; pignons : chant des engrenages ; embraye : régimes où l'embrayage prend
   */
  var MOTEURS = {
    sanglier: { angles: [0], ralenti: 1450, maxi: 7050, noeuds: [1450, 2450, 3900, 6100], brut: 0.55, irr: 0.13, sature: 1.5, niveau: 1, admission: 0.42, mecanique: 0.30, petarde: 0.09, renfort: 0.55,
      pot: [[98, 2.4, 0], [205, 2.4, -2], [312, 2.2, 1], [480, 2.6, 0], [765, 3, 0], [1180, 3.2, -4], [1900, 3.4, -9], [3000, 3, -15]], sec: 0.02, tuyau: [0.0047, 0.80],
      boite: [[150, 2.5, 0.7], [360, 3, 0.8], [720, 3.5, 0.55], [1300, 3, 0.28]], meca: [[930, 5, 0.35], [1750, 9, 0.6], [2900, 11, 0.55], [4400, 9, 0.35], [6400, 7, 0.16]],
      courroie: 1, pignons: 1, pont: 10.95, embraye: [1750, 3300], rayon: 0.33 },
    grillon: { angles: [0], ralenti: 1600, maxi: 7300, noeuds: [1600, 2650, 4150, 6400], brut: 0.45, irr: 0.12, sature: 1.2, niveau: 0.80, admission: 0.40, mecanique: 0.40, petarde: 0.06, renfort: 0.50,
      pot: [[136, 2.4, 0], [292, 2.4, 0], [455, 2.4, 1], [690, 2.8, 0], [1040, 3.2, -2], [1600, 3.6, -7], [2600, 3.2, -13]], sec: 0.02, tuyau: [0.0034, 0.75],
      boite: [[210, 2.5, 0.7], [480, 3, 0.8], [960, 3.5, 0.5], [1700, 3, 0.25]], meca: [[1150, 5, 0.35], [2100, 9, 0.6], [3350, 11, 0.55], [4900, 9, 0.32], [6900, 7, 0.14]],
      courroie: 1.1, pignons: 0.8, pont: 14.1, embraye: [2000, 3500], rayon: 0.278 },
    sauterelle: { angles: [0], ralenti: 1750, maxi: 9200, noeuds: [1750, 2900, 4800, 7700], brut: 0.95, irr: 0.15, sature: 2.3, niveau: 1.08, admission: 0.50, mecanique: 0.42, petarde: 0.30, renfort: 0.50,
      pot: [[118, 2.2, 0], [262, 2.4, 0], [425, 2.4, 1], [650, 2.8, 2], [990, 3.2, 1], [1500, 3.4, -3], [2300, 3.4, -8], [3500, 3, -12]], sec: 0.05, tuyau: [0.0040, 0.66],
      boite: [[230, 2.5, 0.6], [540, 3, 0.8], [1050, 3.5, 0.6], [1900, 3, 0.3]], meca: [[1050, 5, 0.35], [2000, 9, 0.6], [3200, 11, 0.6], [4800, 9, 0.4], [7000, 7, 0.18]],
      courroie: 0, pignons: 0.75, pont: 7.95, embraye: [2200, 4000], rayon: 0.254 },
    tarasque: { angles: [0, 270], ralenti: 1250, maxi: 8400, noeuds: [1250, 2200, 3900, 6900], brut: 0.75, irr: 0.12, sature: 2.0, niveau: 1.12, admission: 0.46, mecanique: 0.28, petarde: 0.16, renfort: 0.60,
      pot: [[82, 2.4, -1], [162, 2.4, -1], [265, 2.4, 1], [410, 2.6, 1], [640, 3, 1], [990, 3.2, -2], [1620, 3.4, -7], [2700, 3, -13]], sec: 0.02, tuyau: [0.0056, 0.78],
      boite: [[120, 2.5, 0.8], [300, 3, 0.9], [610, 3.5, 0.6], [1150, 3, 0.3]], meca: [[850, 5, 0.35], [1600, 9, 0.6], [2650, 11, 0.55], [4100, 9, 0.35], [6100, 7, 0.15]],
      courroie: 0.9, pignons: 1.1, pont: 13.05, embraye: [1650, 3300], rayon: 0.381 }
  };
  function moteur(id) { return MOTEURS[id] || MOTEURS.sanglier; }
  /* une résonance se dit par la hauteur de son pic ; sa force dans le calcul s'en déduit */
  Object.keys(MOTEURS).forEach(function (id) { MOTEURS[id].pot.forEach(function (m) { m[2] = 0.0228 * pow(10, m[2] / 20) * m[0] / m[1]; }); });

  function nombreCycles(tr) { return max(18, round(1.3 * tr / 120)); }
  function longueurBoucle(tr) { return round(nombreCycles(tr) * 120 * FM / tr); }
  /* ce que le pot laisse passer, à l'intérieur de l'oreille du petit haut-parleur comme du casque : sert à mettre toutes les sources au même niveau */
  function dansLePot(f, x) { var y = silence(x.length), k; for (k = 0; k < f.pot.length; k++) sonner(y, x, f.pot[k][0], f.pot[k][1], f.pot[k][2], FM, 0); for (k = 0; k < x.length; k++) y[k] += f.sec * x[k]; return renvoyer(y, f, FM); }
  /* l'onde renvoyée par le bout du tuyau, à l'envers et un peu plus sourde à chaque passage */
  function renvoyer(y, f, fe) { var d = round(f.tuyau[0] * fe), r = f.tuyau[1], a = 1 - exp(-DPI * 460 / fe), z = 0, k; for (k = d; k < y.length; k++) { z += a * (y[k - d] - z) + INFIME; y[k] -= r * z; } return y; }

  /* un moteur ne tient jamais tout à fait son régime : place du cycle c dans la boucle (en cycles), avec une flânerie lente, la même pour les quatre canaux */
  function flanerie(f, tr) {
    var nc = nombreCycles(tr), T = 120 / tr, R = hasard(round(tr) * 7 + 3), A = [], j, h, d = 0.0085 * (1.25 - 0.5 * lisse(f.ralenti, f.maxi, tr));
    for (j = 0; j < 4; j++) { h = max(1, round((0.7 + 1.5 * j + R()) * nc * T)); A.push([h, d * nc / (DPI * h) * (0.5 + 0.7 * R()) / (1 + 0.35 * j), R() * DPI]); }
    return function (c) { var s = c, k; for (k = 0; k < 4; k++) s += A[k][1] * sin(DPI * A[k][0] * c / nc + A[k][2]); return s; };
  }

  /*
   * La source : à chaque explosion la soupape s'ouvre, le gaz se vide d'un coup (quelques millisecondes), puis le piston chasse le reste. Le son est la
   * variation de ce débit, plus le souffle qu'il porte. En charge : franc et fort ; à la retenue : mou, inégal, avec des ratés.
   */
  function explosions(f, tr, plein, R) {
    var nc = nombreCycles(tr), n = longueurBoucle(tr), T = n / nc, x = silence(n), b = blanc(), o = floor(R() * NB), nx = lisse(f.ralenti, f.maxi, tr), c, j, k, i, m, a, p, avant, d, s, u,
      tm = (plein ? 0.00050 - 0.00026 * f.brut : 0.0019 - 0.0012 * min(1, 2.5 * nx)) * FM, td = (0.0006 + (plein ? 20 : 27) / (6 * tr)) * FM, q1 = exp(-1 / tm), q2 = exp(-1 / td), e1, e2, h0, h1, irr = f.irr * (plein ? 1 : 2.1) * (1 - 0.45 * nx),
      jeu = (plein ? 0.010 : 0.024) * (1 - 0.6 * nx) * T, vent = (plein ? 0.26 + 0.30 * f.brut : 0.13) * (0.75 + 0.5 * nx), rate = 0, dur = plein ? 0.25 + 0.75 * f.brut : 0, place = flanerie(f, tr), lent = vie(nc, 1 / (120 / tr), 0.6, 3.5, plein ? 0.13 : 0.2, R);
    for (c = 0; c < nc; c++) for (j = 0; j < f.angles.length; j++) {
      a = lent[c] * (1 + irr * 1.6 * (R() + R() - 1)); if (rate) { a *= 1.22; rate = 0; } else if (!plein && R() < 0.10 - 0.05 * nx) { a *= 0.34; rate = 1; } else if (!plein && nx > 0.12) a *= 0.45 + 0.8 * R();
      if (j) a *= 0.90;                                                       /* le second cylindre a son propre tuyau */
      p = place(c + f.angles[j] / 720 + 0.02) * T + jeu * (R() + R() - 1); i = floor(p); m = min(n - 1, ceil(0.72 * T)); h0 = 0.16 * T; h1 = 0.50 * T; e1 = e2 = 1; avant = 0;
      for (k = 0; k < m; k++) {
        d = (1 - e1) * e2; d *= dur + (1 - dur) * (1 - e1); e1 *= q1; e2 *= q2;
        if (k > h0 && k < h0 + h1) { s = sin(PI * (k - h0) / h1); d += (plein ? 0.20 : 0.26) * s * s; }
        d *= a; u = i + k; u = u >= n ? u - n : u < 0 ? u + n : u;
        x[u] += (d - avant) * 9 + vent * d * b[(o + i + k) & (NB - 1)]; avant = d;
      }
    }
    if (plein) { filtrer(x, 'cloche', f.pot[0][0], 0.8, FM, 0.05, -7); filtrer(x, 'cloche', f.pot[2][0] * 1.12, 0.7, FM, 0.03, 5); }      /* gaz ouverts, le grave s'efface devant le grognement */
    d = 0.2 / efficace(dansLePot(f, x.subarray(0, min(n, 14000))));            /* une demi-seconde suffit à le peser */
    return multiplier(x, d);
  }
  /* l'admission : un temps d'aspiration par cycle ; un « brouf » soufflé, qui se referme net */
  function aspirations(f, tr, R) {
    var nc = nombreCycles(tr), n = longueurBoucle(tr), T = n / nc, e = silence(n), y = silence(n), b = blanc(), o = floor(R() * NB), c, j, k, i, m = floor(0.29 * T), a, s, u, avant, d, place = flanerie(f, tr);
    for (c = 0; c < nc; c++) for (j = 0; j < f.angles.length; j++) {
      a = 1 + 0.25 * (R() + R() - 1); i = floor((place(c + f.angles[j] / 720 + 0.49) + 0.01 * R()) * T) + n; avant = 0;
      for (k = 0; k < m; k++) { u = k / m; s = sin(PI * pow(u, 0.75)); d = a * s * (u > 0.86 ? (1 - u) / 0.14 : 1); e[(i + k) % n] += (d - avant) * 7 + 0.55 * d * d * b[(o + i + k) & (NB - 1)]; avant = d; }
    }
    for (k = 0; k < f.boite.length; k++) sonner(y, e, f.boite[k][0], f.boite[k][1], f.boite[k][2], FM);
    return y;
  }
  /* la mécanique : quatre portées de came par cycle, le piston qui bascule, la chaîne qui frotte ; des tics jamais tout à fait pareils */
  function mecanique(f, tr, R) {
    var nc = nombreCycles(tr), n = longueurBoucle(tr), T = n / nc, e = silence(n), g = silence(n), y = silence(n), c, j, k, i, A = [0.015, 0.215, 0.515, 0.80], F = [0.75, 0.55, 0.8, 1], x, place = flanerie(f, tr);
    for (c = 0; c < nc; c++) for (j = 0; j < f.angles.length; j++) for (k = 0; k < 4; k++) {
      i = (floor((place(c + f.angles[j] / 720 + A[k]) + 0.004 * (R() + R() - 1)) * T) + n) % n; x = F[k] * (0.45 + 0.75 * R()); e[i] += x; e[(i + 1 + floor(9 * R())) % n] -= 0.6 * x; if (!k) g[i] += 1;
    }
    for (k = 0; k < f.meca.length; k++) sonner(y, k ? e : g, f.meca[k][0], f.meca[k][1], f.meca[k][2], FM);
    souffler(y, FM, [['bande', 1900, 0.8]], efficace(y) * 0.55, R, vie(n, FM, tr / 60 * 0.98, tr / 60 * 1.02, 0.6, R));
    return y;
  }
  /* le même pot, à la cadence du contexte : la réponse que l'on donne au filtre fixe */
  function reponsePot(f, fe) {
    var n = min(8192, ceil(fe * 0.13)), h = new Float32Array(n), k, j, w, r, a, e = FM / fe;
    for (j = 0; j < f.pot.length; j++) { w = DPI * f.pot[j][0] / fe; r = exp(-PI * f.pot[j][0] / f.pot[j][1] / fe); a = f.pot[j][2] * e; for (k = 0; k < n; k++) { h[k] += a * sin(w * (k + 1)); a *= r; } }
    h[0] += f.sec; renvoyer(h, f, fe); for (k = n - 256; k < n; k++) h[k] *= (n - k) / 256;
    return h;
  }
  /* pétarades de retenue : des bouffées éparses dans le pot chaud, sur sept secondes, qui ne retombent jamais au même endroit que les explosions */
  function petarades(y, fe, R) {
    var n = y.length, t = 0.1, k, m, i, a, d, e1, e2, avant, b = blanc(), o = floor(R() * NB), T = n / fe;
    while (t < T - 0.15) {
      m = R() < 0.35 ? 2 + floor(3 * R()) : 1;                                /* souvent par paquets */
      while (m-- > 0 && t < T - 0.12) {
        i = floor(t * fe); a = 0.18 + 0.82 * pow(R(), 1.7); e1 = e2 = 1; avant = 0;
        for (k = 0; k < 0.05 * fe; k++) { d = (1 - e1) * e2 * a; e1 *= 0.72; e2 *= 0.979; y[i + k] += (d - avant) * 9 + 0.5 * d * b[(o + i + k) & (NB - 1)]; avant = d; }
        t += 0.028 + 0.06 * R();
      }
      t += 0.12 + 0.80 * R() * R() + 0.16 * R();
    }
  }

  /* ================================================================== 3. les tables : boucles et bruits ponctuels */
  /* s : durée ; c : 2 pour les deux oreilles ; eff : niveau efficace (boucles) ou crete (ponctuels) ; f(y, fe, R) remplit la table */
  var TABLES = {}, NOMS = { pneus: [], machine: [], lieu: [], faits: [] };
  function boucle(rayon, nom, s, c, f) { TABLES[nom] = { s: s, c: c, eff: 0.2, f: f, fe: FM, boucle: true }; NOMS[rayon].push(nom); }
  /* un choc enregistré au téléphone est tassé : la crête s'écrase et le corps ressort. Sans cela, un coup reste loin sous le moteur dans un petit haut-parleur */
  var TASSE = { jante: 2.4, pneu: 4, caisse: 4.5, butee: 6, detente: 2, pose: 5, plastique: 2.6, rapport: 2, petard: 3, branche: 2.4, ventouse: 1.8 };
  function fait(nom, s, crt, f) { TABLES[nom] = { s: s, c: 1, crete: crt, f: f, fe: FM, boucle: false }; NOMS.faits.push(nom); }
  /* suite de crampons : la bande de roulement cogne n fois par boucle, jamais d'un pas égal */
  function crampons(n, serre, R) { var P = [], k; for (k = 0; k < 64; k++) P.push(R()); return function (p) { var u = p * n, i = u | 0; u = u - i - 0.5 + (P[i & 63] - 0.5) * 0.4; return exp(-u * u * serre); }; }

  /* ---- les pneus, par nature de sol */
  boucle('pneus', 'roche', 1.9, 1, function (y, fe, R) {
    grains(y, fe, [[88, 1.5, 1, 10], [165, 2, 0.85, 13], [300, 2.6, 0.55, 15], [620, 3, 0.26, 16], [1600, 7, 0.20, 24], [2500, 8, 0.20, 28], [3800, 8, 0.13, 26]], 2.1, R);
    souffler(y, fe, [['bande', 640, 0.6]], efficace(y) * 0.38, R, vie(y.length, fe, 5, 22, 0.8, R));
  });
  boucle('pneus', 'cailloux', 2.1, 1, function (y, fe, R) {                   /* pierre contre pierre : claquements mats et creux */
    grains(y, fe, [[120, 1.5, 0.8, 9], [255, 2.6, 0.8, 15], [430, 4, 0.75, 24], [880, 7, 0.62, 36], [1450, 9, 0.60, 46], [2200, 10, 0.50, 46], [3300, 10, 0.30, 40], [4900, 8, 0.12, 30]], 2.5, R, crampons(17, 7, R));
    souffler(y, fe, [['bande', 1300, 0.6]], efficace(y) * 0.22, R, vie(y.length, fe, 6, 26, 0.9, R));
  });
  boucle('pneus', 'gravier', 1.7, 2, function (y, fe, R) {
    grains(y, fe, [[115, 1.2, 0.55, 26], [340, 2, 0.35, 70], [820, 3, 0.38, 190], [1500, 4.5, 0.46, 300], [2500, 5.5, 0.44, 380], [3900, 5.5, 0.30, 380], [6000, 4.5, 0.13, 300]], 2, R, crampons(38, 5, R));
    souffler(y, fe, [['bande', 1700, 0.45]], efficace(y) * 0.45, R, vie(y.length, fe, 8, 34, 0.7, R));
  });
  boucle('pneus', 'sable', 1.7, 1, function (y, fe, R) {                      /* feutré : ni choc ni grain, une étoffe que l'on tire */
    souffler(y, fe, [['bande', 850, 0.5], ['pb', 2400, 0.6]], 0.2, R, vie(y.length, fe, 3, 13, 0.45, R));
    souffler(y, fe, [['pb', 170, 0.7]], 0.13, R, vie(y.length, fe, 4, 12, 0.7, R));
  });
  boucle('pneus', 'terre', 1.8, 1, function (y, fe, R) {
    grains(y, fe, [[78, 1.2, 1, 13], [140, 1.4, 0.95, 18], [260, 1.8, 0.6, 26], [520, 2.2, 0.34, 70], [1050, 3, 0.20, 120], [2100, 4, 0.10, 130]], 1.9, R);
    souffler(y, fe, [['bande', 420, 0.5], ['pb', 1900, 0.6]], efficace(y) * 0.55, R, vie(y.length, fe, 4, 20, 0.7, R));
  });
  boucle('pneus', 'herbe', 2.1, 1, function (y, fe, R) {
    souffler(y, fe, [['bande', 3100, 0.7], ['pb', 6800, 0.6]], 0.15, R, vie(y.length, fe, 5, 19, 0.75, R));
    souffler(y, fe, [['bande', 1200, 0.7]], 0.08, R, vie(y.length, fe, 4, 15, 0.8, R));
    grains(y, fe, [[95, 1.3, 0.22, 11], [190, 1.6, 0.15, 14]], 1.8, R);
  });
  boucle('pneus', 'feuilles', 2.1, 1, function (y, fe, R) {                   /* litière sèche : ça craque, ça froisse, et parfois un bout de bois */
    grains(y, fe, [[110, 1.3, 0.35, 10], [720, 5, 0.30, 7], [1500, 6, 0.35, 12], [2300, 3.5, 0.34, 150], [3600, 3.5, 0.46, 240], [5300, 3.5, 0.38, 260], [7600, 3, 0.16, 220]], 2.8, R, crampons(23, 6, R));
    souffler(y, fe, [['bande', 3400, 0.6]], efficace(y) * 0.45, R, vie(y.length, fe, 6, 24, 0.9, R));
  });
  boucle('pneus', 'boue', 2.0, 1, function (y, fe, R) {                       /* ça aspire et ça lâche : clapots qui montent, claques molles */
    bulles(y, fe, 34, 170, 620, 0.022, 0.075, 1.1, 0.75, R); bulles(y, fe, 16, 420, 1100, 0.010, 0.030, 1.6, 0.35, R);
    grains(y, fe, [[130, 1.4, 0.8, 9], [240, 1.8, 0.7, 13], [470, 2.2, 0.45, 15]], 1.8, R);
    souffler(y, fe, [['bande', 560, 0.8], ['pb', 2300, 0.6]], efficace(y) * 0.75, R, vie(y.length, fe, 6, 21, 1.3, R));
  });
  boucle('pneus', 'gomme', 1.6, 1, function (y, fe, R) {                      /* les crampons sur le dur : un bourdon qui suit la roue (cent coups par seconde à la vitesse 1) */
    var n = y.length, e = silence(n), c = 160, k; for (k = 0; k < c; k++) e[floor((k + 0.16 * (R() + R() - 1)) / c * n + n) % n] += 0.6 + 0.8 * R();
    sonner(y, e, 102, 2, 0.6, fe); sonner(y, e, 205, 2.4, 0.75, fe); sonner(y, e, 410, 3, 0.55, fe); sonner(y, e, 830, 3, 0.26, fe); sonner(y, e, 1650, 3, 0.10, fe);
    souffler(y, fe, [['bande', 950, 0.5]], efficace(y) * 0.40, R);
  });
  boucle('pneus', 'bois', 1.9, 1, function (y, fe, R) {                       /* des planches : creux, sonore, un peu de jeu dans les clous */
    grains(y, fe, [[118, 5, 1, 7], [182, 6, 0.9, 8], [298, 7, 0.7, 8], [505, 7, 0.45, 8], [940, 7, 0.20, 10], [2100, 7, 0.07, 14]], 1.6, R, crampons(9, 9, R));
    souffler(y, fe, [['bande', 380, 0.7]], efficace(y) * 0.25, R);
  });
  boucle('pneus', 'croque', 5.3, 1, function (y, fe, R) {                     /* au pas sur le dur : des petits cailloux que l'on écrase, une pierre qui bascule, la gomme qui prend ; entre deux, rien */
    var n = y.length, e = silence(n), g = silence(n), h = silence(n), t = 0, m, k, d, a, i, f;
    while (t < 1) {                                                           /* trois ou quatre écrasements par seconde, de durée et de force très inégales */
      m = 5 + floor(26 * R() * R()); d = (0.035 + 0.17 * R()) * fe; a = 0.22 + 0.78 * pow(R(), 1.6); i = t * n;
      for (k = 0; k < m; k++) e[floor(i + d * pow(R(), 1.3)) % n] += a * (0.3 + 0.7 * R()) * (R() < 0.5 ? -1 : 1);
      if (R() < 0.42) g[floor(i + d * R()) % n] += a * (0.5 + 0.6 * R());
      if (R() < 0.30) { f = 0; d = (0.05 + 0.11 * R()) * fe; a *= 0.55; m = 150 + 160 * R(); for (k = 0; k < d; k++) { f += m * (1 - 0.35 * k / d) / fe; if (f >= 1) { f -= 1; h[floor(i + k) % n] += a * sin(PI * k / d); } } }
      t += (0.10 + 0.44 * R()) * fe / n;
    }
    sonner(y, e, 1180, 4, 0.40, fe); sonner(y, e, 2150, 5, 0.55, fe); sonner(y, e, 3500, 5, 0.42, fe); sonner(y, e, 5600, 4, 0.16, fe);
    sonner(y, g, 172, 2.5, 0.9, fe); sonner(y, g, 415, 6, 0.75, fe); sonner(y, g, 905, 9, 0.60, fe); sonner(y, g, 1630, 11, 0.32, fe);
    sonner(y, h, 510, 4, 0.55, fe); sonner(y, h, 1090, 6, 0.40, fe); sonner(y, h, 1880, 6, 0.20, fe);
  });
  boucle('pneus', 'crisse', 2.2, 1, function (y, fe, R) {                     /* la gomme qui accroche et lâche sur la roche : couinements brefs, jamais tenus */
    var n = y.length, e = silence(n), h = 0, k, V = vie(n, fe, 1, 5, 0.42, R), G = vie(n, fe, 2.5, 9, 1.9, R), a, f = 0;
    for (k = 0; k < n; k++) { f = 470 * V[k]; h += f / fe; if (h >= 1) { h -= 1; a = G[k] - 0.75; if (a > 0) e[k] = a * (0.7 + 0.6 * R()); } }
    sonner(y, e, 760, 6, 0.6, fe); sonner(y, e, 1240, 8, 0.85, fe); sonner(y, e, 1980, 8, 0.6, fe); sonner(y, e, 3100, 7, 0.28, fe); sonner(y, e, 390, 3, 0.4, fe);
    souffler(y, fe, [['bande', 1250, 0.8]], efficace(y) * 0.55, R, vie(n, fe, 6, 28, 1.1, R));
  });
  boucle('pneus', 'arrache', 1.9, 1, function (y, fe, R) {                    /* roue qui patine sur du meuble : gerbe de terre et de cailloux contre les garde-boue */
    grains(y, fe, [[105, 1.2, 0.8, 24], [290, 4, 0.62, 48], [540, 5, 0.62, 64], [980, 5.5, 0.52, 110], [1850, 5, 0.42, 260], [3100, 4.5, 0.34, 330], [5000, 4, 0.14, 300]], 2.2, R, crampons(44, 6, R));
    souffler(y, fe, [['bande', 480, 0.5]], efficace(y) * 0.60, R, vie(y.length, fe, 14, 40, 0.8, R));
  });
  boucle('pneus', 'jette', 2.0, 1, function (y, fe, R) {                      /* la même chose dans la boue : des paquets qui claquent sous les ailes */
    var A = crampons(24, 10, R);
    grains(y, fe, [[135, 1.5, 1, 15], [250, 1.9, 0.95, 21], [450, 2.2, 0.7, 26], [800, 2.6, 0.42, 30], [1500, 3, 0.18, 40]], 1.9, R, A);
    bulles(y, fe, 26, 210, 760, 0.012, 0.040, -0.45, 0.5, R);
    souffler(y, fe, [['bande', 650, 0.5], ['pb', 3200, 0.6]], efficace(y) * 0.85, R, vie(y.length, fe, 11, 30, 1.2, R));
  });
  boucle('pneus', 'eau', 2.2, 2, function (y, fe, R) {                        /* on marche dans l'eau : glouglous et clapotis */
    bulles(y, fe, 95, 380, 1900, 0.006, 0.030, 0.75, 0.55, R); bulles(y, fe, 18, 170, 420, 0.030, 0.080, 0.5, 0.65, R);
    souffler(y, fe, [['bande', 900, 0.45], ['pb', 4200, 0.6]], efficace(y) * 0.85, R, vie(y.length, fe, 2.5, 11, 0.9, R));
    souffler(y, fe, [['ph', 2600, 0.7], ['pb', 7000, 0.6]], efficace(y) * 0.28, R, vie(y.length, fe, 4, 17, 1.2, R));
  });
  boucle('pneus', 'gerbe', 1.8, 1, function (y, fe, R) {                      /* la nappe qui s'ouvre devant les roues */
    souffler(y, fe, [['bande', 1900, 0.35], ['pb', 7000, 0.6]], 0.17, R, vie(y.length, fe, 5, 19, 0.45, R));
    souffler(y, fe, [['pb', 330, 0.7]], 0.09, R, vie(y.length, fe, 5, 15, 0.6, R));
    bulles(y, fe, 70, 700, 2600, 0.004, 0.014, 0.6, 0.35, R);
  });

  /* ---- la machine */
  boucle('machine', 'sabot', 6.7, 1, function (y, fe, R) {                    /* pierres et graviers contre la plaque de protection, un par un */
    grains(y, fe, [[330, 4, 0.55, 2.2], [980, 12, 0.60, 2.4], [1640, 16, 0.75, 3], [2450, 18, 0.65, 3.4], [3650, 18, 0.40, 3.2], [5200, 14, 0.18, 3]], 3.2, R);
    filtrer(y, 'ph', 180, 0.7, fe);
  });
  boucle('machine', 'cliquetis', 2.6, 1, function (y, fe, R) {                /* plastiques, porte-bagages, câbles : tout ce qui a du jeu */
    grains(y, fe, [[420, 5, 0.55, 8], [760, 8, 0.55, 10], [1280, 11, 0.6, 13], [2150, 13, 0.5, 14], [3400, 14, 0.28, 13], [5200, 12, 0.10, 10]], 2.4, R, crampons(13, 14, R));
  });
  boucle('machine', 'racle', 2.4, 1, function (y, fe, R) {                    /* la plaque traînée sur la roche : elle broute, elle grince */
    var n = y.length, e = silence(n), A = vie(n, fe, 14, 65, 1.5, R), B = vie(n, fe, 1, 5, 0.6, R), k, b = blanc(), o = floor(R() * NB);
    for (k = 0; k < n; k++) e[k] = b[(o + k) & (NB - 1)] * A[k] * B[k] * 0.1;
    sonner(y, e, 235, 4, 0.8, fe); sonner(y, e, 430, 6, 0.9, fe); sonner(y, e, 735, 7, 0.9, fe); sonner(y, e, 1180, 8, 0.75, fe); sonner(y, e, 1870, 8, 0.55, fe); sonner(y, e, 2900, 7, 0.36, fe); sonner(y, e, 4400, 5, 0.16, fe);
    grains(y, fe, [[1500, 9, 0.5, 40], [2600, 10, 0.4, 50]], 2.2, R);
  });
  boucle('machine', 'branches', 2.5, 1, function (y, fe, R) {                 /* rameaux qui fouettent et rayent les plastiques */
    grains(y, fe, [[480, 4, 0.45, 9], [1250, 6, 0.45, 22], [2050, 6, 0.55, 46], [3200, 5, 0.5, 80], [5000, 4, 0.26, 90]], 2.4, R, crampons(12, 6, R));
    souffler(y, fe, [['bande', 2600, 0.6]], efficace(y) * 0.95, R, vie(y.length, fe, 4, 16, 1.4, R));
  });
  boucle('machine', 'treuil', 1.5, 1, function (y, fe, R) {                   /* petit moteur électrique et trains d'engrenages : un geignement râpeux */
    var n = y.length, e = silence(n), c = 324, k, i; for (k = 0; k < c; k++) { i = floor((k + 0.05 * R()) * n / c) % n; e[i] += 1 + 0.35 * sin(DPI * k / 12) + 0.25 * (R() - 0.5); e[(i + 40 + floor(20 * R())) % n] -= 0.35; }
    sonner(y, e, 432, 5, 0.75, fe); sonner(y, e, 870, 6, 0.8, fe); sonner(y, e, 1310, 7, 0.55, fe); sonner(y, e, 2160, 6, 0.32, fe); sonner(y, e, 3500, 5, 0.12, fe);
    souffler(y, fe, [['bande', 1700, 0.6]], efficace(y) * 0.30, R, vie(n, fe, 20, 36, 0.7, R));
  });
  boucle('machine', 'cable', 3.4, 1, function (y, fe, R) {                    /* le câble sous la charge : deux notes voisines qui battent, et un crissement de brins */
    var n = y.length, P = [[262, 0.55], [265.6, 0.45], [524, 0.35], [787, 0.24], [1052, 0.12]], j, k, h, A;
    for (j = 0; j < P.length; j++) { A = vie(n, fe, 0.4, 2.4, 0.7, R); h = 8192 * round(P[j][0] * n / fe) / n; for (k = 0; k < n; k++) y[k] += P[j][1] * 0.3 * A[k] * SI[(h * k) & 8191]; }
    grains(y, fe, [[620, 14, 0.5, 2.4], [1180, 16, 0.4, 3], [2300, 14, 0.25, 4]], 2.6, R);
    souffler(y, fe, [['bande', 1900, 1.2]], efficace(y) * 0.28, R, vie(n, fe, 3, 11, 1.6, R));
  });
  boucle('machine', 'courroie', 1.6, 1, function (y, fe, R) {                 /* le variateur : les crans de la courroie qui passent (1 000 par seconde à la vitesse 1), et l'air qu'ils brassent */
    var n = y.length, c = 1600, k, h = 0, T = 40, C = [], a = 0, i = -1, V = vie(n, fe, 3, 14, 0.5, R); for (k = 0; k < T; k++) C.push(0.75 + 0.5 * R());
    for (k = 0; k < n; k++) { h = k * c / n; if ((h | 0) !== i) { i = h | 0; a = C[i % T]; } h = (h + 1.6 * SI[(k * 9 / n * 8192) & 8191] + 0.7 * SI[(k * 23 / n * 8192) & 8191] + 3) * 8192; y[k] = 0.16 * V[k] * a * (SI[h & 8191] + 0.34 * SI[(2 * h) & 8191] + 0.10 * SI[(3 * h) & 8191]); }
    souffler(y, fe, [['bande', 1000, 2.2]], 0.16, R, vie(n, fe, 9, 27, 0.9, R));
    souffler(y, fe, [['bande', 2300, 0.8]], 0.04, R, vie(n, fe, 22, 28, 0.9, R));
  });
  boucle('machine', 'claque', 2.0, 1, function (y, fe, R) {                   /* la même courroie quand elle n'est plus tendue : elle fouette ses joues */
    grains(y, fe, [[310, 3, 0.8, 24], [560, 4, 0.75, 24], [1150, 5, 0.42, 26], [2300, 5, 0.18, 26]], 1.3, R, crampons(46, 34, R));
  });
  boucle('machine', 'pignons', 1.5, 1, function (y, fe, R) {                  /* les ponts et la boîte : des dents qui s'engrènent (600 par seconde à la vitesse 1) */
    var n = y.length, c = 900, k, h, a, A = vie(n, fe, 2, 9, 0.35, R), B = vie(n, fe, 3, 12, 0.6, R);
    for (k = 0; k < n; k++) { h = 8192 * k * c / n; a = SI[(h / 15) & 8191]; y[k] = 0.2 * (1 + 0.22 * a) * (A[k] * SI[(h + 456 * a + 8192) & 8191] + 0.5 * B[k] * SI[(2 * h) & 8191] + 0.24 * A[k] * SI[(3 * h) & 8191] + 0.12 * B[k] * SI[(5 * h) & 8191]); }
    souffler(y, fe, [['bande', 900, 0.8]], efficace(y) * 0.45, R, vie(n, fe, 30, 45, 0.6, R));
  });

  /* ---- le lieu */
  boucle('lieu', 'vent', 4.1, 2, function (y, fe, R) {
    souffler(y, fe, [['pb', 330, 0.6]], 0.13, R, vie(y.length, fe, 0.3, 1.6, 0.55, R));
    souffler(y, fe, [['bande', 620, 1.1]], 0.105, R, vie(y.length, fe, 0.3, 2.2, 1.0, R));
    souffler(y, fe, [['bande', 1500, 0.6]], 0.042, R, vie(y.length, fe, 0.5, 3, 1.0, R));
  });
  boucle('lieu', 'feuillage', 4.3, 1, function (y, fe, R) {                   /* le vent dans les pins et les chênes */
    souffler(y, fe, [['bande', 2500, 0.45], ['pb', 6000, 0.6]], 0.2, R, vie(y.length, fe, 0.3, 1.4, 0.7, R));
  });
  boucle('lieu', 'ruisseau', 2.9, 2, function (y, fe, R) {                    /* tout près : des bulles, partout */
    bulles(y, fe, 150, 420, 2500, 0.005, 0.034, 0.5, 0.5, R); bulles(y, fe, 26, 230, 480, 0.020, 0.070, 0.35, 0.5, R);
    souffler(y, fe, [['bande', 1500, 0.4], ['pb', 5500, 0.6]], efficace(y) * 1.05, R, vie(y.length, fe, 0.8, 5, 0.4, R));
  });
  boucle('lieu', 'torrent', 3.7, 1, function (y, fe, R) {                     /* au loin ou en rapide : un grondement large */
    souffler(y, fe, [['bande', 520, 0.32], ['pb', 2600, 0.6]], 0.2, R, vie(y.length, fe, 0.4, 3, 0.28, R));
    souffler(y, fe, [['pb', 210, 0.7]], 0.08, R, vie(y.length, fe, 0.5, 3, 0.5, R));
  });
  boucle('lieu', 'cigales', 3.46, 2, function (y, fe, R) {
    /* la cigale grise du Midi : des rafales de neuf centièmes, toutes les dix-sept, chacune faite d'une dizaine de coups de cymbale (relevé sur des enregistrements) */
    var n = y.length, j, k, i, m, t, a, f, c, h, d, e = silence(n);
    for (j = 0; j < 5; j++) {
      m = round(n / fe / (0.166 + 0.022 * R())); h = R(); a = 0.22 + 0.78 * pow(R(), 1.3); f = 4600 + 520 * R(); c = 104 + 26 * R(); d = floor(0.088 * c); e.fill(0);
      for (k = 0; k < m; k++) { t = (k + h + 0.04 * (R() - 0.5)) / m * n; for (i = 0; i < d; i++) e[floor(t + i * fe / c + 9 * R()) % n] += a * (0.55 + 0.45 * sin(PI * (i + 1) / (d + 1))) * (0.8 + 0.4 * R()); }
      sonner(y, e, f, 13, 0.8, fe); if (j < 2) { sonner(y, e, 2560, 5, 0.40, fe); sonner(y, e, 9550, 12, 0.12, fe); }
    }
    souffler(y, fe, [['bande', 4900, 5]], efficace(y) * 0.40, R);             /* toutes celles que l'on ne distingue plus */
  });
  boucle('lieu', 'grillons', 3.1, 2, function (y, fe, R) {                    /* la nuit : grillons d'Italie, notes tenues et douces, et quelques stridulations */
    var n = y.length, j, k, i, m, a, f, t, h;
    for (j = 0; j < 5; j++) {
      f = 2350 + 520 * R(); a = 0.25 + 0.75 * R(); m = j < 3 ? 2 + (j & 1) : 9 + 2 * j; h = R();
      for (k = 0; k < m; k++) { t = floor((k + h + 0.05 * (R() - 0.5)) / m * n); i = j < 3 ? floor(0.62 * n / m) : floor(0.045 * fe); bourdon(y, t, i, f * (j < 3 ? 1 : 1.75), a * (j < 3 ? 0.35 : 0.22), j < 3 ? 47 : 0, fe); }
    }
  });
  function bourdon(y, t, m, f, a, trem, fe) { var k, u, w = f / fe * 8192, z = trem / fe * 8192, n = y.length; for (k = 0; k < m; k++) { u = 9 * k / m; if (u > 4.5) u = 9 - u; if (t >= n) t -= n; y[t++] += a * SI[(w * k) & 8191] * (u < 1 ? u : 1) * (trem ? 0.62 + 0.38 * SI[(z * k) & 8191] : 1); } }
  boucle('lieu', 'sonnailles', 6.7, 1, function (y, fe, R) {                  /* un troupeau qui broute, à deux cents mètres : sonnailles de tôle, une par bête */
    var n = y.length, j, k, e = silence(n), t, m, f, a;
    for (j = 0; j < 5; j++) {
      f = 560 * pow(2.1, (j + R()) / 5); a = 0.35 + 0.65 * R(); e.fill(0);
      for (t = R() * 1.2 * fe; t < n; t += (0.7 + 2.4 * R()) * fe) { m = 1 + floor(R() * 4); for (k = 0; k < m; k++) e[floor(t + k * (0.13 + 0.10 * R()) * fe) % n] += a * (0.35 + 0.65 * R()); }
      sonner(y, e, f, 34, 0.6, fe); sonner(y, e, f * 1.57, 40, 0.5, fe); sonner(y, e, f * 2.31, 42, 0.30, fe);
    }
    filtrer(y, 'pb', 2600, 0.6, fe);
  });

  /* ---- les faits */
  fait('crabot', 0.42, 0.8, function (y, fe, R) {                             /* le petit moteur du pont avant, puis les dents qui tombent en place */
    var k, m = round(0.13 * fe); for (k = 0; k < m; k++) y[k] += 0.05 * sin(DPI * (520 + 900 * k / m) * k / fe) * sin(PI * k / m) * (1 + 0.6 * sin(DPI * 61 * k / fe));
    choquer(y, fe, 0.13, [[430, 9, 0.7], [810, 12, 0.7], [1390, 14, 0.5], [2360, 13, 0.32], [3700, 10, 0.14]], 0.55, R); choquer(y, fe, 0.162, [[390, 9, 0.9], [760, 12, 0.7], [1290, 13, 0.42], [2140, 12, 0.22]], 0.8, R); coupSourd(y, fe, 0.16, 160, 88, 0.03, 0.55);
  });
  fait('verrou', 0.55, 0.9, function (y, fe, R) {                             /* le blocage de différentiel : plus lourd */
    choquer(y, fe, 0.01, [[620, 12, 0.5], [1100, 14, 0.5], [1900, 13, 0.3]], 0.4, R); choquer(y, fe, 0.115, [[290, 9, 1], [540, 11, 0.9], [930, 13, 0.6], [1620, 13, 0.34], [2700, 10, 0.15]], 1, R); coupSourd(y, fe, 0.112, 130, 66, 0.05, 0.8); choquer(y, fe, 0.150, [[310, 9, 0.6], [980, 12, 0.4]], 0.45, R);
  });
  fait('levier', 0.3, 0.6, function (y, fe, R) { choquer(y, fe, 0.004, [[520, 6, 0.7], [1150, 8, 0.6], [2050, 9, 0.35]], 0.5, R); choquer(y, fe, 0.062, [[330, 6, 1], [690, 8, 0.8], [1420, 9, 0.45], [2700, 8, 0.2]], 0.9, R); coupSourd(y, fe, 0.06, 150, 90, 0.025, 0.4); });
  fait('rapport', 0.22, 0.75, function (y, fe, R) { choquer(y, fe, 0.004, [[610, 7, 0.9], [1080, 9, 0.8], [1850, 10, 0.55], [3050, 9, 0.3]], 0.9, R); coupSourd(y, fe, 0.004, 170, 95, 0.022, 0.6); choquer(y, fe, 0.048, [[720, 8, 0.4], [1500, 9, 0.3]], 0.4, R); });
  fait('butee', 0.36, 0.9, function (y, fe, R) { coupSourd(y, fe, 0.002, 150, 62, 0.050, 0.55); choquer(y, fe, 0.002, [[245, 3, 0.7], [470, 4, 0.9], [900, 5, 0.8], [1900, 7, 0.32]], 1, R); bouffee(y, fe, 0.01, 0.004, 0.03, 'bande', 1400, 1, 0.12, R); });
  fait('detente', 0.24, 0.6, function (y, fe, R) { choquer(y, fe, 0.002, [[380, 5, 0.7], [820, 8, 0.6], [1500, 10, 0.4], [2600, 10, 0.2]], 0.7, R); choquer(y, fe, 0.036, [[640, 7, 0.3], [2100, 9, 0.2]], 0.4, R); });
  fait('jante', 0.42, 0.9, function (y, fe, R) { coupSourd(y, fe, 0, 190, 78, 0.03, 0.8); choquer(y, fe, 0, [[345, 10, 0.8], [815, 20, 0.7], [1430, 26, 0.5], [2280, 28, 0.32], [3420, 26, 0.16]], 0.9, R); bouffee(y, fe, 0, 0.001, 0.012, 'bande', 1700, 0.7, 0.22, R); });
  fait('pneu', 0.34, 0.85, function (y, fe, R) {                              /* un gros pneu peu gonflé prend une arête : la gomme claque, l'air dedans sonne, le garde-boue suit */
    coupSourd(y, fe, 0, 178, 92, 0.030, 0.55); choquer(y, fe, 0, [[226, 7, 0.55], [452, 7, 0.85], [705, 6, 0.95], [1120, 5, 0.75], [1720, 4, 0.36]], 0.9, R); bouffee(y, fe, 0, 0.0012, 0.013, 'bande', 1250, 0.6, 0.42, R);
    choquer(y, fe, 0.044, [[610, 7, 0.30], [1240, 8, 0.26], [2150, 8, 0.12]], 0.6, R);
  });
  fait('pose', 0.62, 0.95, function (y, fe, R) {                              /* retour au sol : les quatre pneus, les amortisseurs, puis tout ce qui a du jeu */
    coupSourd(y, fe, 0, 120, 48, 0.085, 0.75); coupSourd(y, fe, 0.024, 140, 58, 0.06, 0.42); bouffee(y, fe, 0, 0.004, 0.045, 'pb', 620, 0.7, 0.5, R); bouffee(y, fe, 0.03, 0.03, 0.06, 'bande', 1500, 0.8, 0.14, R);
    choquer(y, fe, 0.012, [[210, 3, 0.6], [430, 5, 0.8], [980, 8, 0.6]], 1, R); choquer(y, fe, 0.075, [[760, 9, 0.36], [1520, 11, 0.3], [2600, 11, 0.14]], 0.8, R); choquer(y, fe, 0.128, [[880, 9, 0.13], [1900, 11, 0.09]], 0.6, R);
  });
  fait('caisse', 0.6, 0.95, function (y, fe, R) {                             /* le ventre tape la roche */
    coupSourd(y, fe, 0, 135, 60, 0.055, 0.6); choquer(y, fe, 0, [[228, 8, 0.8], [405, 10, 0.9], [690, 12, 0.6], [1160, 13, 0.4], [1930, 12, 0.22], [3100, 10, 0.1]], 1, R); bouffee(y, fe, 0.004, 0.004, 0.07, 'bande', 1300, 0.6, 0.20, R); choquer(y, fe, 0.07, [[520, 9, 0.25], [1450, 11, 0.16]], 0.7, R);
  });
  fait('plastique', 0.7, 0.9, function (y, fe, R) {                           /* tonneau : la coque, les garde-boue, ce qui plie et ce qui casse */
    var k; for (k = 0; k < 9; k++) choquer(y, fe, 0.002 + 0.22 * R() * R(), [[290 + 200 * R(), 4, 0.7], [620 + 300 * R(), 6, 0.6], [1300 + 700 * R(), 7, 0.42], [2800 + 900 * R(), 6, 0.2]], 0.25 + 0.75 * R(), R); coupSourd(y, fe, 0, 150, 55, 0.07, 0.6); bouffee(y, fe, 0, 0.003, 0.05, 'bande', 1900, 0.5, 0.3, R);
  });
  fait('pierre', 0.2, 0.7, function (y, fe, R) { choquer(y, fe, 0.001, [[360, 5, 0.6], [1020, 14, 0.6], [1710, 18, 0.7], [2600, 20, 0.5], [3900, 18, 0.25]], 0.8, R); });
  fait('branche', 0.26, 0.75, function (y, fe, R) { bouffee(y, fe, 0, 0.0005, 0.006, 'bande', 2400, 0.6, 0.8, R); choquer(y, fe, 0, [[720, 4, 0.6], [1500, 5, 0.6], [2700, 5, 0.35]], 0.7, R); bouffee(y, fe, 0.02, 0.01, 0.03, 'bande', 3600, 0.6, 0.12, R); });
  fait('plouf', 1.1, 0.9, function (y, fe, R) { bouffee(y, fe, 0, 0.012, 0.10, 'bande', 700, 0.5, 0.7, R); bouffee(y, fe, 0.02, 0.05, 0.16, 'bande', 2600, 0.5, 0.42, R); coupSourd(y, fe, 0, 160, 70, 0.06, 0.5); var z = silence(y.length), k; bulles(z, fe, 46, 300, 1500, 0.01, 0.05, 0.8, 0.6, R); for (k = 0; k < y.length; k++) y[k] += z[k] * exp(-3.6 * k / fe) * min(1, k / (0.05 * fe)); });
  fait('ventouse', 0.34, 0.75, function (y, fe, R) { var k, m = round(0.085 * fe), h = 0; for (k = 0; k < m; k++) { h += DPI * (130 + 420 * pow(k / m, 2)) / fe; y[k] += 0.8 * sin(h) * pow(sin(PI * k / m), 0.8); } bouffee(y, fe, 0.03, 0.03, 0.03, 'bande', 900, 0.9, 0.4, R); bouffee(y, fe, 0.082, 0.001, 0.012, 'bande', 1500, 0.8, 0.5, R); });
  fait('relais', 0.09, 0.5, function (y, fe, R) { choquer(y, fe, 0.001, [[1450, 7, 0.7], [2700, 9, 0.6], [4300, 8, 0.3]], 0.8, R); choquer(y, fe, 0.013, [[1200, 7, 0.4], [2400, 8, 0.3]], 0.5, R); });
  fait('grince', 0.6, 0.6, function (y, fe, R) { var e = silence(y.length), t = 0.01, i, u; while (t < 0.42) { u = t / 0.42; i = floor(t * fe); e[i] = sin(PI * u) * (0.6 + 0.8 * R()); t += 1 / (46 + 70 * u * (1 - u) * 4 + 22 * R()); } sonner(y, e, 540, 9, 0.6, fe, 0); sonner(y, e, 1130, 12, 0.7, fe, 0); sonner(y, e, 1880, 12, 0.4, fe, 0); sonner(y, e, 3000, 9, 0.15, fe, 0); });
  fait('petard', 0.24, 0.9, function (y, fe, R) { var b = blanc(), k, d, a = 0, e1 = 1, e2 = 1; for (k = 0; k < 0.08 * fe; k++) { d = (1 - e1) * e2; e1 *= 0.66; e2 *= 0.985; y[k] += (d - a) * 6 + 0.6 * d * b[k + 777]; a = d; } filtrer(y, 'bande', 420, 0.5, fe, 0); choquer(y, fe, 0, [[190, 3, 0.7], [430, 4, 0.8], [980, 5, 0.4]], 0.7, R); });
  fait('demarreur', 1.02, 0.55, function (y, fe, R) {                         /* le lanceur, qui peine à chaque compression, et ses dents */
    var k, h = 0, n = round(0.78 * fe), u, c, b = blanc(); for (k = 0; k < n; k++) { u = k / fe; c = 0.5 + 0.5 * cos(DPI * 5.6 * u); h += 8192 * (318 + 62 * c + 40 * u) / fe; y[k] += min(1, u * 30, (n - k) / fe * 22) * (0.30 * SI[h & 8191] + 0.24 * SI[(2 * h) & 8191] + 0.15 * SI[(3 * h) & 8191] + 0.10 * SI[(5 * h) & 8191] + 0.05 * b[k & (NB - 1)]) * (0.62 + 0.38 * c); }
    for (k = 0; k < 4; k++) coupSourd(y, fe, 0.08 + k / 5.6, 110, 80, 0.035, 0.35); choquer(y, fe, 0, [[900, 7, 0.5], [2100, 9, 0.4]], 0.7, R); choquer(y, fe, 0.80, [[1100, 8, 0.35], [2500, 9, 0.25]], 0.6, R);
  });
  fait('cale', 0.5, 0.8, function (y, fe, R) { var k; for (k = 0; k < 4; k++) coupSourd(y, fe, 0.02 + 0.075 * k + 0.018 * k * k, 125 - 12 * k, 62, 0.035, 1 - 0.2 * k); bouffee(y, fe, 0.27, 0.02, 0.05, 'bande', 700, 0.6, 0.16, R); choquer(y, fe, 0.30, [[260, 4, 0.4], [620, 6, 0.3]], 0.6, R); });
  fait('porte', 0.8, 0.35, function (y, fe, R) {                              /* passer une porte : deux notes de bois, courtes */
    choquer(y, fe, 0.002, [[784, 26, 0.8], [784 * 3.93, 16, 0.18]], 0.8, R); choquer(y, fe, 0.092, [[1175, 30, 0.8], [1175 * 3.93, 16, 0.14]], 0.8, R); eloigner(y, fe, 6000, 0.25);
  });
  fait('touche', 0.5, 0.35, function (y, fe, R) { choquer(y, fe, 0.002, [[392, 16, 0.8], [392 * 2.7, 12, 0.25]], 0.8, R); choquer(y, fe, 0.10, [[330, 16, 0.8], [330 * 2.7, 12, 0.2]], 0.8, R); });

  /* l'avertisseur, à plusieurs : une seule note, râpeuse et nasale ; la membrane met un centième de seconde à se lancer et bat contre son noyau. Chacun a la sienne, par la hauteur */
  fait('klaxon', 0.42, 0.6, function (y, fe) {
    var n = round(0.38 * fe), A = [0], h = 0, i, k, t, s; for (k = 1; k < 15; k++) { s = (k * 415 - 2450) / 750; A[k] = pow(k, -0.6) * (0.55 + 1.5 * exp(-s * s)); }
    for (i = 0; i < n; i++) {
      t = i / fe; h += 8192 * 415 * (1 - 0.06 * exp(-t / 0.014)) / fe; for (k = 1, s = 0; k < 15; k++) s += A[k] * SI[(k * h + k * k * 911) & 8191];
      y[i] += s * min(1, t / 0.010) * min(1, (0.38 - t) / 0.03) * (1 + 0.10 * SI[(h / 2) & 8191]);
    }
  });

  /* oiseaux et bêtes, déjà loin de l'oreille */
  function bete(nom, s, notes, coupe, part, plus) { fait(nom, s, 0.5, function (y, fe, R) { siffler(y, fe, notes, 0.01); if (plus) plus(y, fe, R); eloigner(y, fe, coupe, part); }); }
  bete('mesange', 1.7, [[0, 0.13, 4350, 4250, 1], [0.16, 0.16, 3250, 3200, 0.9], [0.40, 0.13, 4350, 4250, 1], [0.56, 0.16, 3250, 3200, 0.9], [0.80, 0.13, 4350, 4250, 0.95], [0.96, 0.16, 3250, 3200, 0.8]], 6200, 0.4);
  bete('pinson', 2.1, [[0, 0.08, 4700, 3500, 0.6], [0.12, 0.08, 4600, 3400, 0.7], [0.24, 0.08, 4500, 3300, 0.8], [0.35, 0.07, 4100, 3000, 0.9], [0.45, 0.07, 3900, 2900, 0.9], [0.55, 0.06, 3500, 2600, 1], [0.64, 0.06, 3400, 2500, 1], [0.73, 0.05, 3000, 2300, 1], [0.81, 0.05, 2900, 2200, 1], [0.90, 0.10, 2500, 4900, 1], [1.02, 0.16, 5000, 2700, 0.9]], 6500, 0.45);
  bete('merle', 2.2, [[0, 0.22, 1750, 2050, 1], [0.26, 0.16, 2250, 1900, 1], [0.45, 0.30, 1650, 1700, 0.9, 0.02, 11], [0.82, 0.12, 2400, 2700, 0.8], [0.98, 0.20, 2100, 1800, 0.9], [1.24, 0.06, 5200, 6400, 0.3], [1.33, 0.06, 6100, 4900, 0.28], [1.42, 0.05, 5600, 6900, 0.22]], 6500, 0.5);
  bete('alouette', 2.9, (function () { var L = [], R = hasard(5), t = 0, f = 3000; while (t < 2.35) { var d = 0.035 + 0.05 * R(), g = 2500 * pow(1.9, R()), r = R() < 0.55 ? 1 : 3; while (r--) { L.push([t, d, f, g, 0.4 + 0.5 * R(), 0.03, 60]); t += d * 1.12; } f = g; } return L; })(), 5600, 0.55);
  bete('buse', 1.7, [[0, 0.85, 2850, 1900, 1, 0.006, 24], [0.02, 0.70, 5600, 3800, 0.12]], 4200, 0.65);
  bete('coucou', 1.5, [[0, 0.17, 705, 690, 1], [0.32, 0.26, 560, 545, 0.95]], 1800, 0.7);
  bete('petitduc', 1.0, [[0, 0.24, 1290, 1240, 1, 0.004, 30]], 2600, 0.65);
  bete('hulotte', 2.6, [[0, 0.55, 820, 780, 0.9], [1.05, 0.10, 760, 800, 0.4], [1.28, 1.0, 830, 730, 1, 0.022, 13]], 1900, 0.75);
  bete('corneille', 1.6, [], 3000, 0.6, function (y, fe, R) { var j, k, m, h, u, e; for (j = 0; j < 3; j++) { e = silence(y.length); m = round(0.24 * fe); h = 0; for (k = 0; k < m; k++) { u = k / m; h += (330 + 70 * sin(PI * u)) / fe; if (h >= 1) { h -= 1; e[round(j * 0.42 * fe) + k] = sin(PI * pow(u, 0.6)) * (0.5 + R()); } } sonner(y, e, 1150, 5, 0.7, fe, 0); sonner(y, e, 1650, 6, 0.8, fe, 0); sonner(y, e, 2600, 5, 0.3, fe, 0); } });
  fait('cloche', 1.6, 0.4, function (y, fe, R) { choquer(y, fe, 0.002, [[640, 60, 0.7], [1010, 70, 0.6], [1490, 70, 0.4], [2230, 60, 0.2]], 0.7, R); choquer(y, fe, 0.19, [[640, 60, 0.5], [1010, 70, 0.45], [1490, 70, 0.3]], 0.5, R); eloigner(y, fe, 3400, 0.35); });

  /* ================================================================== 4. fabrication : à la demande, ou d'avance par tranches */
  var GENRES = ['plein', 'retenue', 'admission', 'mecanique'], IDS = ['sanglier', 'grillon', 'sauterelle', 'tarasque'], brutes = {}, tampons = {}, entames = {}, aFaire = [], attentes = [], prevu = false, duree = 0, pire = 0, tImage = -1e9;
  IDS.forEach(function (id) { MOTEURS[id].noeuds.forEach(function (tr, j) { TABLES[id + '/' + j] = { moteur: MOTEURS[id], tr: tr, fe: FM, eff: 0.2, boucle: true }; }); });
  TABLES.petarades = { s: 7.3, c: 1, eff: 0.2, fe: FM, boucle: true, f: function (y, fe, R) { petarades(y, fe, R); } };
  function maintenant() { return typeof performance !== 'undefined' && performance.now ? performance.now() : Date.now(); }
  function graineDe(nom) { var h = 7, k; for (k = 0; k < nom.length; k++) h = (Math.imul(h, 31) + nom.charCodeAt(k)) | 0; return h; }

  /* des chocs isolés, mais aucun qui fasse sursauter : au-dessus du seuil, les crêtes s'écrasent en douceur */
  function adoucir(x, m) { for (var k = 0, n = x.length, a; k < n; k++) { a = x[k]; if (a > m) x[k] = m + (a - m) / (1 + (a - m)); else if (a < -m) x[k] = -m + (a + m) / (1 - (a + m)); } }

  /* la table d'un nom → {fe, canaux} ; un moteur a quatre canaux, qui ne sont pas de la stéréo : plein, retenue, admission, mécanique, calés ensemble */
  function table(nom) {
    if (aCle(brutes, nom)) return brutes[nom];
    var d = TABLES[nom], L = [], c, y, e, n, k; if (!d) return null;
    if (d.moteur) { while (!pas(nom)); return brutes[nom]; }
    n = round(d.s * d.fe); e = 0;
    y = silence(n); d.f(y, d.fe, hasard(graineDe(nom))); L.push(y);
    if (d.c > 1) { k = round(0.43 * n); y = silence(n); y.set(L[0].subarray(k)); y.set(L[0].subarray(0, k), n - k); L.push(y); }      /* l'autre oreille : la même boucle, prise presque à l'opposé ; large, et sans un calcul de plus */
    if (TASSE[nom]) { tasser(y, TASSE[nom]); for (k = 0; k < 14; k++) y[k] *= sin(PI / 2 * (k + 0.5) / 14); }      /* une demi-milliseconde d'attaque : franche, sans le « tic » */
    if (!d.boucle) { for (c = 0; c < d.c; c++) for (k = 1; k <= 200; k++) L[c][n - k] *= k / 200; }
    for (c = 0; c < d.c; c++) e = max(e, d.boucle ? efficace(L[c]) : crete(L[c]));
    for (c = 0; c < d.c; c++) { multiplier(L[c], (d.boucle ? d.eff : d.crete) / (e + 1e-9)); if (d.boucle) adoucir(L[c], 1.4); }
    brutes[nom] = { fe: d.fe, canaux: L };
    return brutes[nom];
  }
  /* un pas de la fabrication d'un nom ; vrai quand sa table est faite. Un moteur se fait en quatre pas, un par canal : aucune image n'attend une table entière */
  function pas(nom) {
    var d = TABLES[nom], L, g, c, x; if (!d || aCle(brutes, nom)) return true;
    if (!d.moteur) { table(nom); return true; }
    L = entames[nom] || (entames[nom] = []); c = L.length; g = hasard(graineDe(nom) + 1 + c);
    x = c < 2 ? explosions(d.moteur, d.tr, c === 0, g) : c === 2 ? aspirations(d.moteur, d.tr, g) : mecanique(d.moteur, d.tr, g); if (c > 1) multiplier(x, d.eff / efficace(x));
    if (L.push(x) < 4) return false;
    delete entames[nom]; brutes[nom] = { fe: d.fe, canaux: L }; return true;
  }
  function tampon(ctx, nom, calculer) {
    if (aCle(tampons, nom)) return tampons[nom];
    if (!calculer && !aCle(brutes, nom)) return null;                          /* pas encore prêt : muet, plutôt que d'arrêter l'image */
    var t = table(nom), b, c; if (!t) return null;
    b = ctx.createBuffer(t.canaux.length, t.canaux[0].length, t.fe);
    for (c = 0; c < t.canaux.length; c++) b.getChannelData(c).set(t.canaux[c]);
    tampons[nom] = b; delete brutes[nom];
    return b;
  }
  function nomsDe(ids) {
    var L = [], k, j; ids = typeof ids === 'string' ? [ids] : ids || ['sanglier'];
    for (k = 0; k < ids.length; k++) if (MOTEURS[ids[k]]) for (j = 0; j < MOTEURS[ids[k]].noeuds.length; j++) L.push(ids[k] + '/' + j);
    return L.concat(NOMS.pneus, NOMS.machine, ['petarades'], NOMS.faits, NOMS.lieu);
  }
  var contexteTampons = null;
  /* la suite, dès que l'écran a eu son tour. Safari arrondit une minuterie à 4 ms, et à 30 ms en économie d'énergie : un message, non */
  function ceder(f) {
    if (typeof MessageChannel !== 'function' || !navigateur()) { setTimeout(f, 0); return; }
    var c = new MessageChannel(); c.port1.onmessage = function () { c.port1.close(); f(); }; c.port2.postMessage(0);
  }
  /* derrière un écran de chargement : sept millisecondes d'affilée. En roulant (la machine d'un autre arrive) : un seul pas, une ou deux millisecondes, une image sur deux ou trois */
  function avancer() {
    prevu = false;
    var t0 = maintenant(), route = t0 - tImage < 400, n, fini, u = t0, w;
    while (aFaire.length && u - t0 < 7) {
      n = aFaire[0]; try { fini = pas(n); if (fini && contexteTampons) tampon(contexteTampons, n, true); } catch (e) { fini = true; /* un son de moins */ }
      if (fini) aFaire.shift(); w = maintenant(); if (w - u > pire) pire = w - u; u = w; if (route) break;
    }
    duree += u - t0;
    if (aFaire.length) { prevu = true; if (route) setTimeout(avancer, 40); else ceder(avancer); return; }
    BLANC = null;                                                             /* un mégaoctet rendu ; il se refait au besoin */
    var l = attentes, k; attentes = []; for (k = 0; k < l.length; k++) l[k]();
    oublierPlusTard(300);
  }
  /* plus personne ne joue : les sons restent un moment (une autre partie tout de suite s'en resservira), puis on rend la mémoire */
  function oublierPlusTard(s) {
    clearTimeout(oubli); if (vivants || !navigateur()) return;
    oubli = setTimeout(function () { if (!vivants && !aFaire.length) { tampons = {}; brutes = {}; entames = {}; contexteTampons = null; } }, s * 1000);
  }
  function preparer(ids) {
    if (!classeAudio() && !root.OfflineAudioContext && !root.webkitOfflineAudioContext) return Promise.resolve();      /* ni ici ni ailleurs on ne pourra les faire entendre */
    clearTimeout(oubli);
    nomsDe(ids).forEach(function (n) { if (!aCle(brutes, n) && !aCle(tampons, n) && aFaire.indexOf(n) < 0) aFaire.push(n); });
    return new Promise(function (ok) { if (!aFaire.length) { oublierPlusTard(300); ok(); return; } attentes.push(ok); if (!prevu) { prevu = true; ceder(avancer); } });
  }

  /* ================================================================== 5. le graphe (le même en direct et hors ligne) */

  /* un réglage du graphe : ne programme une rampe que si la cible a vraiment changé */
  function Reglage(param, v) { this.p = param; this.v = v; param.value = v; }
  Reglage.prototype.vers = function (v, t, tau, seuil) {
    var e = v - this.v; if (e < 0) e = -e;
    if (e === 0 || (v !== 0 && e < (this.v < 0 ? -this.v : this.v) * seuil)) return;
    this.v = v; this.p.setTargetAtTime(v, t, tau); compteur++;
  };
  var compteur = 0;                                                           /* rampes programmées, pour les essais */

  function panoramique(ctx, dest) { if (!ctx.createStereoPanner) return null; var p = ctx.createStereoPanner(); p.connect(dest); return p; }

  /* une couche : une boucle, son niveau, sa place à gauche ou à droite ; elle ne tourne que si on l'entend */
  function Couche(g, nom, dest) {
    var p = panoramique(g.ctx, dest);
    this.g = g; this.nom = nom; this.src = null; this.vide = -1; this.taux = null; this.cote = p ? new Reglage(p.pan, 0) : null;
    this.gain = g.ctx.createGain(); this.gain.connect(p || dest); this.niv = new Reglage(this.gain.gain, 0);
  }
  Couche.prototype.regler = function (niveau, taux, cote, t, tau) {
    if (niveau < 0.0015) niveau = 0;
    if (!this.src && (!niveau || !this.lancer(taux, t))) return;
    this.niv.vers(niveau, t, tau, 0.06);
    if (niveau) { this.taux.vers(taux, t, 0.07, 0.012); if (this.cote && (cote - this.cote.v > 0.04 || this.cote.v - cote > 0.04 || cote === 0)) this.cote.vers(cote, t, 0.10, 0); this.vide = -1; }
    else if (this.vide < 0) this.vide = t;
    else if (t - this.vide > 1.5 + tau * 7) this.arreter(t);
  };
  Couche.prototype.lancer = function (taux, t) {
    var b = tampon(this.g.ctx, this.nom, this.g.differe), s; if (!b) return false;
    s = this.g.ctx.createBufferSource(); s.buffer = b; s.loop = true; this.taux = new Reglage(s.playbackRate, taux); s.connect(this.gain);
    s.start(t, (0.37 * (this.g.crees * 0.618 % 1) + 0.1) * b.duration); this.src = s; this.vide = -1; this.g.crees++;
    return true;
  };
  Couche.prototype.arreter = function (t) { if (!this.src) return; try { this.src.stop(t); } catch (e) { rien(); } this.src = null; this.vide = -1; };

  function th(x) { var a = exp(x), b = exp(-x); return (a - b) / (a + b); }
  function courbe(n, f) { var c = new Float32Array(n), k; for (k = 0; k < n; k++) c[k] = f(2 * k / (n - 1) - 1); return c; }

  /*
   * Une machine : quatre boucles (une par régime), calées au cycle ; de chacune sortent quatre canaux (GENRES) avec leur niveau propre.
   * plein et retenue passent par le pot, puis par la saturation ; admission et mécanique vont droit dehors.
   */
  function Machine(g, id, dest, simple) {
    var ctx = g.ctx, f = moteur(id), m = this, j, k, c; m.g = g; m.id = id; m.f = f; m.src = null; m.taux = []; m.niv = []; m.sep = []; m.n = f.noeuds.length; m.gains = []; m.charge = 0; m.simple = !!simple; m.tr = 0; m.pop = 0; m.calme = 0; m.lent = 0; m.trLent = 0; m.niveau = 0;
    function gain(v, d) { var n = ctx.createGain(); n.gain.value = v; if (d) n.connect(d); return n; }
    function filtre(type, fr, q, d) { var n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = fr; n.Q.value = q; n.connect(d); return n; }
    m.sortie = gain(1, dest); m.fSortie = new Reglage(m.sortie.gain, 1);
    m.air = filtre('lowpass', 9000, 0.5, m.sortie); m.fAir = new Reglage(m.air.frequency, 9000);
    m.direct = gain(1, m.air);
    /* pot → saturation → air, et le renfort : le grave redressé, dont on ne garde que les harmoniques */
    m.satur = ctx.createWaveShaper(); m.satur.curve = g.courbes.moteur; m.satur.connect(gain(1 / pow(f.sature, 0.6), m.air));
    m.pousse = gain(f.sature, m.satur);
    m.pot = ctx.createConvolver(); m.pot.normalize = false; m.pot.connect(m.pousse);
    k = reponsePot(f, ctx.sampleRate); c = ctx.createBuffer(1, k.length, ctx.sampleRate); c.getChannelData(0).set(k); m.pot.buffer = c;
    if (!simple) {
      m.renfort = gain(f.renfort, m.air); m.fRenfort = new Reglage(m.renfort.gain, f.renfort); c = filtre('bandpass', 360, 0.55, m.renfort); k = ctx.createWaveShaper(); k.curve = g.courbes.renfort; k.connect(c); m.pot.connect(filtre('lowpass', 175, 0.7, k));
      m.petarades = new Couche(g, 'petarades', m.pot);
    }
    for (j = 0; j < m.n; j++) for (k = 0; k < 4; k++) { c = gain(0, k < 2 ? m.pot : m.direct); m.gains.push(c); m.niv.push(new Reglage(c.gain, 0)); }
  }
  Machine.prototype.lancer = function (x, t) {
    var m = this, ctx = m.g.ctx, j, k, b, s, B = []; if (m.src) return true;
    for (j = 0; j < m.n; j++) { b = tampon(ctx, m.id + '/' + j, m.g.differe); if (!b) return false; B.push(b); }
    m.src = []; m.taux = []; m.sep = [];
    for (j = 0; j < m.n; j++) {
      s = ctx.createBufferSource(); s.buffer = B[j]; s.loop = true; m.taux.push(new Reglage(s.playbackRate, x / m.f.noeuds[j])); k = ctx.createChannelSplitter(4); s.connect(k); m.sep.push(k);
      for (b = 0; b < 4; b++) k.connect(m.gains[4 * j + b], b);
      s.start(t); m.src.push(s); m.g.crees++;                                 /* toutes au même instant, au début d'un cycle : elles resteront ensemble */
    }
    m.tr = x; return true;
  };
  Machine.prototype.arreter = function (t) {
    var j; if (!this.src) return;
    for (j = 0; j < this.src.length; j++) { try { this.src[j].stop(t); } catch (e) { rien(); } }
    this.src = null; this.vieux = this.sep; this.sep = [];
  };
  /*
   * tr : tours par minute ; charge 0..1 ; vie 0..1 (0 : arrêté) ; dt : temps écoulé ; r : reculé et doublé par la distance (Doppler)
   * rend le niveau du moteur, 0..1, dont les autres sons se servent pour lui laisser la place
   */
  Machine.prototype.maj = function (tr, charge, vit, t, dt, doppler) {
    var m = this, f = m.f, N = f.noeuds, n, x, a, b, i, j, w, L, p, r, ad, me, tau = 0.045, C;
    n = borne((tr - f.ralenti) / (f.maxi - f.ralenti), 0, 1);
    m.charge += (charge - m.charge) * (1 - exp(-dt / (charge > m.charge ? 0.035 : 0.06))); C = m.charge < 0.02 ? 0 : m.charge;
    if (!m.src && (vit < 0.01 || !m.lancer(max(tr, f.ralenti * 0.4) * doppler, t))) return 0;
    x = max(tr, f.ralenti * 0.3) * doppler;
    a = x / m.tr; if (a > 1.004 || a < 0.996) { m.tr = x; for (j = 0; j < m.n; j++) m.taux[j].vers(x / N[j], t, 0.030, 0); }
    /* deux voisines à la fois, à puissance constante */
    x /= doppler; i = 0; while (i < m.n - 2 && x > N[i + 1]) i++;
    a = borne(log(x / N[i]) / log(N[i + 1] / N[i]), 0, 1); a = a * a * (3 - 2 * a); b = sqrt(1 - a); a = sqrt(a);
    L = f.niveau * vit * (0.30 + 0.70 * pow(n, 0.62));
    p = pow(C, 0.55); r = 0.60 * sqrt(1 - 0.94 * min(1, 1.25 * C)); ad = f.admission * p * (0.55 + 0.45 * n); me = f.mecanique * vit * (0.22 + 0.78 * n) * (1 - 0.25 * C);
    for (j = 0; j < m.n; j++) {
      w = j === i ? b : j === i + 1 ? a : 0;
      m.niv[4 * j].vers(w * L * p, t, tau, 0.04); m.niv[4 * j + 1].vers(w * L * r, t, tau, 0.05); m.niv[4 * j + 2].vers(w * L * ad, t, tau, 0.06); m.niv[4 * j + 3].vers(w * me, t, tau, 0.06);
    }
    if (m.fRenfort) m.fRenfort.vers(f.renfort * (2.2 - 1.5 * n) * (1 - 0.35 * C), t, 0.2, 0.06);
    if (m.petarades) {                                                        /* gaz coupés à bon régime : le pot chaud pétarade un moment, puis se calme */
      if (C > 0.25) m.pop = min(1, m.pop + dt * 2.5 * n); else m.pop *= exp(-dt / 1.5);
      m.petarades.regler(vit * f.petarde * m.pop * (C < 0.06 ? 1 : 0) * lisse(0.16, 0.45, n) * 0.75, 1, 0, t, 0.05);
    }
    m.niveau = L * (0.35 + 0.65 * p);
    return m.niveau;
  };
  Machine.prototype.fermer = function () { this.arreter(this.g.ctx.currentTime); if (this.petarades) this.petarades.arreter(this.g.ctx.currentTime); try { this.sortie.disconnect(); } catch (e) { rien(); } };

  /* ================================================================== 6. du véhicule aux sons */

  /* par famille de sol (NATURES[n].son) : boucle de roulement, son niveau, la vitesse (m/s) où elle est bien établie ; crampons qui bourdonnent ; pierres au sabot ; boucle quand ça glisse, son niveau ; ce que l'on écrase au pas */
  var SOLS = {
    roche: ['roche', 0.62, 2.4, 0.34, 0.10, 'crisse', 0.40, 0.62], cailloux: ['cailloux', 0.66, 2.2, 0, 0.85, 'arrache', 0.42, 0.75], gravier: ['gravier', 0.50, 5, 0.06, 0.55, 'arrache', 0.50, 0.60],
    sable: ['sable', 0.42, 4.5, 0, 0.04, 'arrache', 0.22, 0], terre: ['terre', 0.60, 4.5, 0, 0.16, 'arrache', 0.48, 0.24], herbe: ['herbe', 0.40, 4.5, 0, 0.03, 'arrache', 0.30, 0.08],
    feuilles: ['feuilles', 0.40, 4, 0, 0.12, 'arrache', 0.38, 0.30], boue: ['boue', 0.75, 1.6, 0, 0, 'jette', 0.80, 0], goudron: ['gomme', 0.46, 6, 0, 0.02, 'crisse', 0.34, 0.14], bois: ['bois', 0.75, 2, 0.22, 0, 'crisse', 0.22, 0.12]
  };
  var FAMILLES = ['roche', 'roche', 'cailloux', 'gravier', 'cailloux', 'sable', 'terre', 'herbe', 'feuilles', 'boue', 'goudron', 'roche', 'bois', 'terre'];      /* si quad-sol.js n'est pas là */
  var COUCHES = NOMS.pneus.concat(NOMS.machine), RANG = {}, NC = COUCHES.length; COUCHES.forEach(function (n, k) { RANG[n] = k; });
  var LIEUX = NOMS.lieu, NL = LIEUX.length, RL = {}; LIEUX.forEach(function (n, k) { RL[n] = k; });
  /* bruits ponctuels : le plus court délai entre deux ; un coup plus fort arrivé trop tôt attend son tour */
  var ECART = { jante: 0.28, pneu: 0.085, butee: 0.24, detente: 0.35, pose: 0.4, caisse: 0.22, plastique: 0.30, pierre: 0.12, branche: 0.5, plouf: 1.4, ventouse: 0.42, crabot: 0.4, verrou: 0.4, levier: 0.3, rapport: 0.12, relais: 0.12, grince: 1.3, petard: 0.12 };
  var FRAPPE = { pneu: 0.3, jante: 0.12, butee: 0.12, pose: 0.12, caisse: 0.12, plastique: 0.12 };              /* les chocs : ils montent avec la charge du moteur, qui les noierait ; au-dessus de ce volume, ils le creusent un instant */
  var PREMIER = { jante: 1, butee: 1, pose: 1, caisse: 1, plastique: 1, plouf: 1, crabot: 1, verrou: 1, rapport: 1, demarreur: 1, cale: 1, porte: 1, touche: 1, klaxon: 1 };      /* ceux qui prennent la place des autres s'il n'y en a plus */

  function Graphe(ctx, volume, differe, o) {
    var g = this, k, p; o = o || {};
    g.ctx = ctx; g.differe = !!differe; g.crees = 0; g.R = hasard(o.graine || 12345); g.id = MOTEURS[o.vehicule] ? o.vehicule : 'sanglier'; g.passager = !!o.passager;
    function gain(v, d) { var n = ctx.createGain(); n.gain.value = v; n.connect(d); return n; }
    function filtre(type, f, q, d) { var n = ctx.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; n.connect(d); return n; }
    g.courbes = {
      moteur: courbe(1025, function (x) { return (th(1.7 * x + 0.2) - th(0.2)) / 1.634; }),                               /* pente 1 au repos ; un peu dissymétrique : harmoniques paires */
      renfort: courbe(1025, function (x) { return x > 0 ? th(2.2 * x) : 0.35 * th(2.2 * x); }),
      sortie: courbe(2049, function (x) { var a = abs(x); if (a > 0.55) a = 0.55 + 0.24 * (1 - exp(-(a - 0.55) / 0.24)); return x < 0 ? -a : a; })
    };
    /* sortie : mélange → coupe l'inaudible → limiteur doux → place faite aux chocs → arrondi des crêtes → volume */
    g.volume = gain(volume, ctx.destination); g.arrondi = ctx.createWaveShaper(); g.arrondi.curve = g.courbes.sortie; g.arrondi.connect(g.volume);
    p = g.comp = ctx.createDynamicsCompressor(); p.threshold.value = -16; p.knee.value = 14; p.ratio.value = 4; p.attack.value = 0.004; p.release.value = 0.18; g.place = gain(1, g.arrondi); g.tPlace = -1; p.connect(g.place);
    g.net = filtre('highpass', 46, 0.7, p); g.mix = gain(0.74, g.net);
    g.lpSol = filtre('lowpass', 9500, 0.5, g.mix); g.fSol = new Reglage(g.lpSol.frequency, 9500); g.bSol = gain(1, g.lpSol); g.nSol = new Reglage(g.bSol.gain, 1);
    g.bLieu = gain(1, g.mix); g.nLieu = new Reglage(g.bLieu.gain, 1);
    g.lpCoups = filtre('lowpass', 7000, 0.6, g.arrondi); g.bCoups = gain(1.1, g.lpCoups);                                        /* les coups passent à côté du limiteur : il les noierait dans le moteur */
    g.machine = new Machine(g, g.id, g.mix, false);
    g.couches = COUCHES.map(function (n) { return new Couche(g, n, g.bSol); });
    g.lieux = LIEUX.map(function (n) { return new Couche(g, n, g.bLieu); });
    /* huit voix pour les bruits ponctuels, câblées une fois */
    g.voix = []; for (k = 0; k < 8; k++) { p = panoramique(ctx, g.bCoups); g.voix.push({ gain: gain(0, p || g.bCoups), pan: p, fin: -1, src: null, nom: '' }); }
    g.autres = [];
    /* mémoire d'une image à l'autre */
    g.E = new Float32Array(NC); g.P = new Float32Array(NC); g.L = new Float32Array(NL); g.PL = new Float32Array(NL); g.taux = new Float32Array(NC).fill(1);
    g.course = new Float32Array(4); g.bute = new Uint8Array(4); g.oeil = { x: 0, y: 0, z: 0, dx: 1, dz: 0, d: 5, arriere: 1, droite: 1, proche: 0, connu: false };
    g.t = -1; g.tImage = -1; g.dtCumul = 0; g.allume = -1; g.vit = 0; g.marche = null; g.mode = ''; g.engage = 0; g.avant = false; g.arriere = false; g.levier = ''; g.rapport = 0; g.eau = 0; g.secousse = 0; g.racle = 0; g.brousse = 0; g.tBrousse = -9; g.tLieu = -9; g.tOiseau = 4; g.tDuc = 6;
    g.cableAmi = null; g.sens = 0; g.tl = 0; g.vTreuil = 0; g.force = 0; g.dernier = {}; g.attente = {}; g.attH = {}; g.attP = {}; g.parFaits = false; g.dit = { t: -9, nom: '', force: -1, roue: -9 }; g.volumeLieu = 1; g.eteint = false;
    g.heure = nb(o.heure, 11); g.meteo = o.meteo || null; g.sol = o.sol || null; g.fleuve = null; g.troupeaux = []; g.solVu = null;
    g.familles = null; g.fiche = null;
  }

  Graphe.prototype.reglerMondes = function (v) {                              /* une fois : ce que l'on sait du sol et du véhicule */
    var g = this, N = GG.sim.quadSol && GG.sim.quadSol.NATURES, L = N ? N.map(function (n) { return n.son; }) : FAMILLES, F = GG.sim.quadPhysique && GG.sim.quadPhysique.VEHICULES[g.id], M = MOTEURS[g.id];
    g.familles = L.map(function (n) { return SOLS[n] || SOLS.terre; }); g.rRoule = g.familles.map(function (f) { return RANG[f[0]]; }); g.rGlisse = g.familles.map(function (f) { return RANG[f[5]]; });
    g.rayon = F ? F.rayon[1] : M.rayon; g.poids = F ? (F.masse + F.pilote) * 9.81 / 4 : 1050; g.buteeAv = F ? F.debattement.av : [0.14, 0.10]; g.buteeAr = F ? F.debattement.ar : [0.15, 0.10]; g.forceTreuil = F && F.treuil ? F.treuil.force : 11000;
    if (!g.sol) g.sol = v.sol || (v._s && v._s.sol) || null;
  };

  /* un bruit ponctuel, tout de suite. Une BufferSource ne sert qu'une fois (c'est la règle de Web Audio) ; tout le reste est déjà en place */
  Graphe.prototype.lancer = function (nom, t, volume, hauteur, pan) {
    var g = this, b = tampon(g.ctx, nom, g.differe), k, w = null, s; if (!b || volume < 0.004) return false;
    for (k = 0; k < g.voix.length; k++) if (g.voix[k].fin <= t) { w = g.voix[k]; break; }
    if (!w) { if (!PREMIER[nom]) return false; w = g.voix[0]; for (k = 1; k < g.voix.length; k++) if (!PREMIER[g.voix[k].nom] || g.voix[k].fin < w.fin) w = g.voix[k]; try { w.src.stop(t); } catch (e) { rien(); } }
    s = g.ctx.createBufferSource(); s.buffer = b; s.playbackRate.value = hauteur; s.connect(w.gain); w.gain.gain.setValueAtTime(volume, t); if (w.pan) w.pan.pan.setValueAtTime(borne(pan || 0, -1, 1), t);
    s.start(t); w.src = s; w.nom = nom; w.fin = t + b.duration / hauteur; g.crees++;
    return true;
  };
  /*
   * un vrai choc creuse le moteur d'un ou deux décibels (trois et demi pour les plus durs), un dixième de seconde : on l'entend sans l'avoir rendu plus fort.
   * C'est ce que fait l'oreille, et toute caméra fixée sur une machine. Au plus six fois par seconde : sur un pierrier, le moteur ne se met pas à trembler
   */
  Graphe.prototype.creuser = function (t, volume) {
    var p = this.place.gain; if (t < this.tPlace) return; this.tPlace = t + 0.16;
    p.cancelScheduledValues(t); p.setTargetAtTime(1 - 0.34 * min(1, volume / 0.7), t, 0.006); p.setTargetAtTime(1, t + 0.07, 0.06);
  };
  /* le même, sans rafale : au plus un par ECART ; entre-temps on garde le plus fort */
  Graphe.prototype.coup = function (nom, t, volume, hauteur, pan) {
    var g = this, d = g.dernier[nom], e = ECART[nom] || 0.1; volume = min(1.4, FRAPPE[nom] ? volume * (1 + 0.5 * g.machine.charge) : volume); hauteur = (hauteur || 1) * (0.94 + 0.12 * g.R());
    if (d !== undefined && t - d < e) { if (volume > 0.6 * (g.volumeDit || 0) && volume > (g.attente[nom] || 0)) { g.attente[nom] = volume; g.attH[nom] = hauteur; g.attP[nom] = pan || 0; } return false; }
    g.dernier[nom] = t; g.volumeDit = volume; g.attente[nom] = 0; if (volume > FRAPPE[nom]) g.creuser(t, volume);
    return g.lancer(nom, t + 0.002, volume, hauteur, pan);
  };
  Graphe.prototype.retards = function (t) { var g = this, n; for (n in g.attente) if (g.attente[n] > 0 && t - g.dernier[n] >= ECART[n]) { g.dernier[n] = t; g.lancer(n, t + 0.002, g.attente[n], g.attH[n], g.attP[n]); g.attente[n] = 0; } };

  /* où est l'oreille : la caméra de THREE, un simple {x, y, z, cap}, ou rien (derrière le véhicule) */
  Graphe.prototype.ecouter = function (cam, v) {
    var o = this.oeil, e, a = v.cap * PI / 180, fx = sin(a), fz = -cos(a), x, y, z, d;
    if (cam && cam.matrixWorld) { e = cam.matrixWorld.elements; o.x = e[12]; o.y = e[13]; o.z = e[14]; o.dx = e[0]; o.dz = e[2]; }
    else if (cam && typeof cam.x === 'number') { o.x = cam.x; o.y = nb(cam.y, v.y + 1.6); o.z = cam.z; e = nb(cam.cap, v.cap) * PI / 180; o.dx = cos(e); o.dz = sin(e); }
    else { o.x = v.x - 4.6 * fx; o.y = v.y + 1.8; o.z = v.z - 4.6 * fz; o.dx = -fz; o.dz = fx; }
    x = o.x - v.x; y = o.y - v.y - 0.7; z = o.z - v.z; d = sqrt(x * x + y * y + z * z); if (!(d < 400)) d = 5;
    o.d = d; o.proche = 1 - lisse(0.9, 3, d); o.arriere = d > 0.3 ? -(x * fx + z * fz) / d : 0; o.droite = borne(-fz * o.dx + fx * o.dz, -1, 1);
    return o;
  };

  /* ---- une image ; t : l'heure du contexte audio */
  Graphe.prototype.maj = function (v, dt, cam, t) {
    var g = this, o, m = v.moteur, w, i, k, E = g.E, P = g.P, T = g.taux, F, c, q, a, b, s, vr, gl, cote, vit = abs(v.vitesse), da, x, som, nat, moy = 0, ro = v.roues, R = g.R, d, att, tr = m.tours, prof = 0, vc = 0, sonne;
    if (!g.familles) g.reglerMondes(v);
    if (g.t < 0) { g.t = t - 0.03; a = !!m.marche && !g.deja && m.charge < 0.1 && vit < 0.5; g.allume = a ? t + 0.70 : t; g.marche = !!m.marche; g.mode = v.transmission.mode; g.avant = v.transmission.avant; g.arriere = v.transmission.arriere; g.levier = levierDe(v); g.rapport = v.boite.rapport; g.sens = 0; for (i = 0; i < 4; i++) g.course[i] = ro[i].course; if (a) g.lancer('demarreur', t, 0.5, 1, 0); g.deja = true; }      /* à l'arrêt, on entend démarrer ; en roulant, il tourne déjà */
    g.dtCumul += dt;
    if (!g.parFaits) for (k = 0; k < v.evenements.length; k++) g.fait(v.evenements[k], t, v);
    da = t - g.t; if (da < 0.029) return;                                     /* une trentaine de fois par seconde : l'oreille n'en demande pas plus */
    da = min(da, 0.2); g.t = t; dt = max(0.001, g.dtCumul); g.dtCumul = 0;
    g.retards(t);
    o = g.ecouter(cam, v); d = o.d; att = 1 / (1 + max(0, d - 4.6) / 9);

    /* ---- le moteur */
    if (m.marche !== g.marche) { g.marche = !!m.marche; if (g.marche) { g.lancer('demarreur', t, 0.5 * att, 1, 0); g.allume = t + 0.70; } else g.lancer('cale', t, 0.55 * att, 1, 0); }
    if (g.marche && m.charge > 0.1) g.allume = min(g.allume, t);
    a = g.marche && t >= g.allume && !g.eteint ? 1 : 0; g.vit += (a - g.vit) * (1 - exp(-da / (a ? 0.10 : 0.05))); if (!a && g.vit < 0.01) g.vit = 0;
    F = g.machine; if (g.marche) tr = max(tr, F.f.ralenti * 0.6);
    a = F.maj(tr, m.marche ? m.charge : 0, g.vit, t, da, 1);
    /* l'oreille se lasse d'un bruit constant : le moteur s'efface peu à peu quand rien ne change, et revient au premier geste */
    x = (tr - F.f.ralenti) / (F.f.maxi - F.f.ralenti); F.lent += (F.charge - F.lent) * (1 - exp(-da / 2.5)); F.trLent += (x - F.trLent) * (1 - exp(-da / 2.5));
    if (abs(F.charge - F.lent) < 0.16 && abs(x - F.trLent) < 0.09) F.calme = min(1, F.calme + da / 9); else F.calme = max(0, F.calme - da / 0.8);
    F.fSortie.vers(att * (0.90 + 0.10 * o.arriere) * (1 - (0.40 - 0.14 * min(1, x * 3)) * F.calme) * (1 - 0.12 * o.proche), t, 0.15, 0.03);
    F.fAir.vers(o.proche > 0.5 ? 6200 : 9500 / (1 + max(0, d - 5) / 22), t, 0.2, 0.05);

    /* ---- les roues et le sol */
    E.fill(0); P.fill(0); som = 0;
    for (i = 0; i < 4; i++) {
      w = ro[i]; cote = (i & 1 ? 1 : -1) * o.droite; vr = abs(w.omega) * g.rayon; moy += vr / 4;
      a = (w.course - g.course[i]) / dt; b = i < 2 ? g.buteeAv : g.buteeAr;
      if (w.course > 0.90 * b[0] && g.course[i] <= 0.90 * b[0] && a > 0.5) g.coup('butee', t, borne(0.15 + a / 3.4, 0.3, 1.1) * att, 1, cote * 0.4);
      else if (w.course < -0.86 * b[1] && g.course[i] >= -0.86 * b[1] && a < -1) g.coup('detente', t, borne(-a / 4.4, 0.16, 0.6) * att, 1, cote * 0.4);
      g.course[i] = w.course; vc += a * a;
      if (w.eau > 0.02) { c = pow(min(1, w.eau), 0.6); q = c * (0.13 + 0.62 * (1 - exp(-vr / 1.9))); E[RANG.eau] += q * q; P[RANG.eau] += cote * q * q; q = c * 0.95 * lisse(1.8, 7, max(vit, vr * 0.6)); E[RANG.gerbe] += q * q; P[RANG.gerbe] += cote * q * q; if (w.eau > prof) prof = w.eau; }
      if (a < 0.35) g.bute[i] = 0;
      if (!w.contact) continue;
      nat = w.nature | 0; F = g.familles[nat] || SOLS.terre; c = sqrt(borne(w.charge / g.poids, 0, 2.2)); som += c;
      /* la roue prend une arête : le « toum » du pneu, sec sur la roche, sourd sur la terre. La physique, elle, n'annonce que les vrais coups */
      if (a > 0.85 && !g.bute[i]) { g.bute[i] = 1; g.coup('pneu', t, borne((a - 0.45) / 2, 0.2, 1.1) * (0.5 + 0.7 * F[7]) * att, 1.14 - 0.07 * min(4, a), cote * 0.45); }
      s = 1 - 0.75 * min(1, w.eau * 1.4);                                     /* sous l'eau, le fond ne s'entend presque plus */
      q = F[1] * c * s * (1 - exp(-vr / F[2])) * (0.78 + 0.22 * min(1, vr / 18)); q *= q; k = g.rRoule[nat]; E[k] += q; P[k] += q * cote;
      if (F[7]) { q = F[7] * c * s * (1 - exp(-vr / 0.45)) * (1 - lisse(1.6, 6, vr)); q *= q; k = RANG.croque; E[k] += q; P[k] += q * cote; }
      if (F[3]) { q = F[3] * c * s * (1 - exp(-vr / 5)); q *= q; k = RANG.gomme; E[k] += q; P[k] += q * cote; }
      a = w.omega * g.rayon - v.vitesse; b = vit * sin(min(1.5, abs(w.derive))); gl = max(0, sqrt(a * a + 0.5 * b * b) - 0.25 - 0.07 * vit);
      if (gl > 0) { q = F[6] * min(1.3, c) * s * (1 - exp(-gl / 2.6)); q *= q; k = g.rGlisse[nat]; E[k] += q; P[k] += q * cote; }
      if (F[4]) { q = F[4] * (lisse(1.2, 9, vr) + 0.6 * (1 - exp(-gl / 3))) * 0.5; E[RANG.sabot] += q * q; }
      if (F[5] === 'jette' && vr > 0.4 && R() < da * (0.7 + 0.5 * min(3, vr))) g.coup('ventouse', t, (0.16 + 0.42 * R()) * att, 0.75 + 0.6 * R(), cote * 0.5);
    }
    if (prof > 0.14 && g.eau < 0.08 && vit > 1) g.coup('plouf', t, borne(vit / 7, 0.18, 0.95) * att, 1.1 - 0.25 * min(1, vit / 8), 0);
    g.eau = prof;
    /* tout ce qui a du jeu : la vitesse des suspensions le secoue */
    vc = sqrt(vc) / 2; g.secousse += (vc - g.secousse) * (1 - exp(-da / (vc > g.secousse ? 0.04 : 0.16)));
    q = 0.40 * lisse(0.22, 2.1, g.secousse) * (g.passager ? 1.2 : 1); E[RANG.cliquetis] = 4 * q * q;
    T[RANG.cliquetis] = 0.92 + 0.16 * lisse(0.5, 3, g.secousse);
    /* le ventre sur la roche, les branches */
    a = sqrt(v.v.x * v.v.x + v.v.y * v.v.y + v.v.z * v.v.z); g.racle += (v.racle - g.racle) * (1 - exp(-da / (v.racle > g.racle ? 0.03 : 0.09)));
    q = 0.95 * sqrt(borne(g.racle, 0, 1)) * (1 - exp(-a / 1.3)); E[RANG.racle] = 4 * q * q; T[RANG.racle] = 0.82 + 0.32 * min(1, a / 6);
    if (t - g.tBrousse > 0.09) { b = g.sol && a > 0.4 ? broussailles(g.sol, v, 0.5 * (g.id === 'tarasque' ? 1.66 : 1.2)) : 0; g.brousse += (b - g.brousse) * (b > g.brousse ? 0.7 : 0.35); g.tBrousse = t; if (b > 0.5 && a > 2.5 && R() < 0.10) g.coup('branche', t, (0.24 + 0.5 * R()) * att, 0.8 + 0.5 * R(), R() - 0.5); }
    q = 0.62 * sqrt(g.brousse) * (1 - exp(-a / 2.6)); E[RANG.branches] = 4 * q * q; T[RANG.branches] = 0.8 + 0.35 * min(1, a / 12);
    /* la transmission : courroie, pignons */
    F = g.machine; c = F.charge; b = F.f;
    if (b.courroie) {
      a = sqrt(lisse(b.embraye[0] * 0.98, b.embraye[1], tr)) * g.vit; x = b.courroie * a * (0.13 + 0.19 * c) * (1 - 0.42 * lisse(b.embraye[1], b.maxi, tr));      /* à fond, elle siffle déjà bien assez */
      q = c > 0.05 && v.boite.ratio > 0 ? borne(1 - moy / g.rayon * v.boite.ratio / (tr * 0.10472 + 1), 0, 1) : 0;      /* l'embrayage patine encore : ça siffle */
      x += b.courroie * 0.15 * q * c * lisse(b.embraye[0], b.embraye[1], tr); k = RANG.courroie; E[k] = 4 * x * x; T[k] = borne(tr * 17 / 60000, 0.3, 2.4);
      x = b.courroie * 0.17 * a * (1 - lisse(0.02, 0.25, c)) * lisse(1.5, 6, moy); k = RANG.claque; E[k] = 4 * x * x; T[k] = borne(tr / 5200, 0.55, 1.5);
    }
    q = v.boite.rapport === 'R' ? 2.3 : v.boite.gamme === 'L' ? 1.7 : 1; x = b.pignons * q * (0.035 + 0.095 * c) * lisse(0.3, 5, moy) * (0.6 + 0.4 * lisse(4, 18, moy)); k = RANG.pignons; E[k] = 4 * x * x;
    T[k] = borne(moy / g.rayon * b.pont * (v.boite.gamme === 'L' ? 1.9 : 1) * (v.boite.rapport === 'R' ? 1.5 : 1) * 13 / DPI / 600, 0.18, 3.2);
    g.commandes(v, t, att);
    g.treuiller(v, t, da, E, T);

    /* ---- réglage des couches : ne bouge que ce qui a changé */
    a = lisse(0, 14, moy); T[RANG.gomme] = borne(moy / g.rayon * 0.0318, 0.28, 3); x = 0.80 + 0.36 * a;
    for (k = 0; k < NC; k++) {
      q = sqrt(E[k]) / 2; if (k < NOMS.pneus.length && k !== RANG.gomme) T[k] = k === RANG.croque ? 0.80 + 0.30 * min(1, moy / 4) : x;
      if (q < 0.0015 && !g.couches[k].src) continue;
      g.couches[k].regler(min(1.1, q), T[k], E[k] > 0 ? borne(0.55 * P[k] / E[k], -0.6, 0.6) : 0, t, 0.05);
    }
    g.nSol.vers(att * (1 - 0.22 * o.proche), t, 0.15, 0.03); g.fSol.vers(o.proche > 0.5 ? 5600 : 9800 / (1 + max(0, d - 5) / 26), t, 0.2, 0.05);

    /* ---- le lieu, qui revient quand le moteur se tait */
    if (t - g.tLieu > 0.45) { a = min(1, t - g.tLieu); g.tLieu = t; g.lieu(v, t, a, o, vit); }
  };

  function levierDe(v) { var r = v.boite.rapport; return r === 'P' ? '' : typeof r === 'number' ? 'H' : r; }
  /* ce que l'on enclenche */
  Graphe.prototype.commandes = function (v, t, att) {
    var g = this, T = v.transmission, l = levierDe(v), r = v.boite.rapport;
    if (T.mode !== g.mode) {
      if (g.mode === '2rm') g.coup('crabot', t, 0.95 * att, 1, 0.1); else if (T.mode === '2rm') g.coup('levier', t, 0.55 * att, 1.12, 0.1);
      g.mode = T.mode;
    }
    if (T.avant !== g.avant || T.arriere !== g.arriere) { if ((T.avant && !g.avant) || (T.arriere && !g.arriere)) g.coup('verrou', t, 1.05 * att, 1, 0); else g.coup('levier', t, 0.55 * att, 0.94, 0); g.avant = T.avant; g.arriere = T.arriere; }
    if (l && l !== g.levier) { if (g.levier) g.coup('levier', t, 0.75 * att, 1, -0.1); g.levier = l; }
    if (typeof r === 'number' && typeof g.rapport === 'number' && r !== g.rapport) {
      g.coup('rapport', t, 0.75 * att, r > g.rapport ? 1.05 : 0.95, 0);
      if (r > g.rapport && g.machine.pop > 0.35 && g.R() < 0.4) g.coup('petard', t + 0.05, (0.32 + 0.4 * g.R()) * att, 0.95 + 0.3 * g.R(), 0);
    }
    g.rapport = r;
  };
  Graphe.prototype.treuiller = function (v, t, da, E, T) {
    var g = this, loin = !v.treuil && !!g.cableAmi, w = v.treuil || g.cableAmi, s = w ? w.sens || 0 : 0, f, q, a;      /* loin : le câble d'un ami est accroché ici, son treuil geint là-bas */
    if (s !== g.sens) { g.coup('relais', t, loin ? 0.2 : 0.5, 1, 0); g.sens = s; }
    if (!w) { g.vTreuil = 0; g.force = 0; g.tl = 0; return; }
    f = borne(w.force / g.forceTreuil, 0, 1.2); a = g.tl > 0 ? abs(w.longueur - g.tl) / da : 0.08; g.tl = w.longueur; g.vTreuil += (borne(a, 0, 0.14) - g.vTreuil) * (1 - exp(-da / 0.12));
    if (s) { q = 0.30 + 0.16 * f; E[RANG.treuil] = 4 * q * q * (loin ? 0.16 : 1); T[RANG.treuil] = borne(0.52 + 0.50 * g.vTreuil / 0.08 - 0.10 * f, 0.42, 1.35); }
    if (w.tendu) { q = 0.42 * pow(f, 0.8) * (s ? 1 : 0.4); E[RANG.cable] = 4 * q * q; T[RANG.cable] = borne((0.5 + 0.75 * sqrt(f)) * sqrt(sqrt(8 / max(1.5, w.longueur))), 0.5, 1.9); }
    if (f > 0.18 && s && (f - g.force > 0.05 || g.R() < da * 0.45 * f)) g.coup('grince', t, borne(0.12 + 0.4 * f, 0, 0.45) * (loin ? 0.5 : 1), 0.72 + 0.6 * f + 0.2 * g.R(), 0.2 * (g.R() - 0.5));
    g.force += (f - g.force) * (1 - exp(-da / 0.25));
  };
  /* un fait de la physique ; dit deux fois (par maj et par la partie), il n'est entendu qu'une */
  Graphe.prototype.fait = function (e, t, v) {
    var g = this, d = g.dit, f = nb(e.force, 1), o = g.oeil, att = 1 / (1 + max(0, o.d - 4.6) / 9), p = e.roue >= 0 ? (e.roue & 1 ? 0.35 : -0.35) * o.droite : 0, couche;
    if (t - d.t < 0.05 && d.nom === e.t && d.force === f && d.roue === e.roue) return;
    d.t = t; d.nom = e.t; d.force = f; d.roue = e.roue; couche = v && (v.retourne > 0 || abs(v.roulis) > 60);
    switch (e.t) {
      case 'choc': if (e.roue >= 0) g.coup('jante', t, borne(0.14 + f / 5, 0.22, 1.1) * att, 1.05 - 0.02 * min(8, f), p); else g.coup(couche ? 'plastique' : 'caisse', t, borne(0.16 + f / 4, 0.26, 1.25) * att, couche ? 1.05 - 0.03 * min(8, f) : 1, 0); break;
      case 'touche': g.coup('caisse', t, borne(0.12 + f / 4, 0.24, 1.1) * att, 1.08, 0); break;
      case 'reception': g.coup('pose', t, borne(0.18 + f / 4.2, 0.3, 1.25) * att, 1.06 - 0.03 * min(5, f), 0); break;
      case 'retourne': g.coup('plastique', t, 0.8 * att, 0.92, 0); break;
      case 'ejecte': g.coup('plastique', t, 0.7 * att, 1.2, 0); break;
      default: break;                                                         /* saut, plante, cale, noye : le moteur le dit déjà */
    }
  };

  /* part de la carrosserie qui frotte dans des buissons (0..1) : ceux que l'on traverse vraiment, à hauteur de caisse */
  function broussailles(S, v, demi) {
    if (!S.plantesDe) return 0;
    var i = floor((v.x - S.x0) / 32), j = floor((v.z - S.z0) / 32), p, k, n = 0, dx, dz, r, x = v.x, z = v.z, L;
    try { p = S.plantesDe(i, j); } catch (e) { return 0; }
    if (!p || !p.n) return 0; L = p.n;
    for (k = 0; k < L; k++) {
      dx = p.x[k] - x; if (dx > 3 || dx < -3) continue; dz = p.z[k] - z; if (dz > 3 || dz < -3) continue;
      r = demi + 0.35 + (p.r ? p.r[k] : 0.3); if (dx * dx + dz * dz > r * r || p.h[k] < 0.45) continue;
      n += p.essence && p.essence[k] < 8 ? 0.25 : min(1, p.h[k] / 1.2);
    }
    return min(1, n / 2.2);
  }

  /* ================================================================== 7. le lieu */

  /* une fois, quand le sol est connu : où coule l'eau (cases de 32 m, avec la force du courant), où paissent les bêtes */
  Graphe.prototype.preparerLieu = function () {
    var g = this, S = g.sol, c = S && S.carte, X = [], Z = [], Q = [], n, i, j, k, q, u, w, C, M, R, x, z, nat, t; g.solVu = S; g.fleuve = null; g.troupeaux = [];
    if (!c || !c.eau || !c.courant) return;
    n = Math.round(sqrt(c.eau.length)); M = floor((n - 1) / 8); C = new Float32Array(M * M * 3);
    for (j = 0; j < n - 1; j++) for (i = 0; i < n - 1; i++) {
      k = j * n + i; if (c.eau[k] < -32000) continue;
      u = (c.courant[k] - 128) * 0.1; w = (c.courant[k + n * n] - 128) * 0.1; u = sqrt(u * u + w * w); q = 0.02 + 0.5 * pow(min(2, u), 1.6); k = 3 * ((j >> 3) * M + (i >> 3)); if (k >= C.length) continue; C[k] += q; C[k + 1] += q * i * 4; C[k + 2] += q * j * 4;
    }
    for (k = 0; k < C.length; k += 3) if (C[k] > 0.3) { X.push(S.x0 + C[k + 1] / C[k]); Z.push(S.z0 + C[k + 2] / C[k]); Q.push(C[k]); }
    if (X.length) g.fleuve = { x: new Float64Array(X), z: new Float64Array(Z), q: new Float32Array(Q), n: X.length };
    /* les prés du haut : une bête va où il y a de l'herbe, peu de pente et peu d'arbres */
    R = hasard(graineDe(S.id || 'x') + 9); nat = c.natureSol || c.nature; if (!nat || !c.arbres) return; w = Math.round(sqrt(nat.length));
    for (k = 0; k < 900 && g.troupeaux.length < 5; k++) {
      i = 40 + floor(R() * (w - 80)); j = 40 + floor(R() * (w - 80)); x = S.x0 + 2 * i; z = S.z0 + 2 * j;
      if (nat[j * w + i] !== 7 || nat[(j + 8) * w + i + 8] !== 7 || nat[(j - 8) * w + i - 8] !== 7 || c.arbres[(j >> 1) * n + (i >> 1)] > 20) continue;
      t = S.base(x, z); if (t < 700 || abs(S.base(x + 12, z) - S.base(x - 12, z)) > 5 || abs(S.base(x, z + 12) - S.base(x, z - 12)) > 5) continue;
      for (q = 0; q < g.troupeaux.length; q++) if ((g.troupeaux[q].x - x) * (g.troupeaux[q].x - x) + (g.troupeaux[q].z - z) * (g.troupeaux[q].z - z) < 360000) break;
      if (q === g.troupeaux.length) g.troupeaux.push({ x: x, z: z });
    }
  };
  /* part d'arbres autour (0..1) : vingt-cinq points sur 48 m */
  function boisement(c, S, x, z) {
    var n = Math.round(sqrt(c.arbres.length)), i, j, a, b, s = 0; if (!n) return 0;
    for (j = -2; j <= 2; j++) for (i = -2; i <= 2; i++) { a = floor((x - S.x0) / 4) + 3 * i; b = floor((z - S.z0) / 4) + 3 * j; if (a >= 0 && b >= 0 && a < n && b < n && c.arbres[b * n + a] > 16) s++; }
    return s / 25;
  }
  Graphe.prototype.lieu = function (v, t, da, o, vit) {
    var g = this, S = g.sol, c = S && S.carte, L = g.L, P = g.PL, h = g.heure, M = g.meteo, pluie = M ? borne(nb(M.pluie, 0), 0, 1) : 0, vent = M && M.vent ? borne(nb(M.vent.force, 3) / 14, 0, 1.3) : 0.2, alt = v.y, bois = 0.35, k, d, s, u, x, z, q, a, jour, chaud, F, calme;
    if (S !== g.solVu) g.preparerLieu();
    if (c && c.arbres) bois = boisement(c, S, v.x, v.z); else if (!c) alt = 300;
    L.fill(0); P.fill(0); jour = lisse(5.4, 6.8, h) * (1 - lisse(20.2, 21.6, h)); chaud = lisse(9, 11.4, h) * (1 - lisse(18.6, 20.4, h)); calme = 1 - 0.85 * lisse(0, 0.25, pluie);
    a = vit / 28;
    L[RL.vent] = 0.045 + 0.05 * lisse(450, 1100, alt) + 0.16 * vent + (0.36 + 0.10 * o.proche) * min(1.2, a * sqrt(a)); L[RL.feuillage] = bois * (0.018 + 0.15 * vent) + 0.30 * pluie;
    L[RL.cigales] = 0.125 * (0.62 + 0.38 * sin(t * 0.21 + 1.7 * sin(t * 0.083))) * chaud * (1 - lisse(480, 840, alt)) * (0.18 + 0.82 * lisse(0.02, 0.5, bois)) * calme * (1 - 0.5 * vent);
    L[RL.grillons] = (0.105 * (1 - jour) * (1 - lisse(800, 1150, alt)) + 0.020 * chaud * lisse(600, 850, alt) * (1 - bois)) * calme;
    if ((F = g.fleuve)) {                                                     /* chaque case d'eau vive compte selon sa force et sa distance */
      s = u = 0; q = 1e9; for (k = 0; k < F.n; k++) { x = F.x[k] - o.x; z = F.z[k] - o.z; d = x * x + z * z; if (d < q) q = d; d = F.q[k] / (d + 200); s += d; u += d * (x * o.dx + z * o.dz) / sqrt(x * x + z * z + 9); }
      d = sqrt(q); a = min(0.5, 1.05 * sqrt(s)); a = max(0, a - 0.02); u = s > 0 ? 0.75 * u / s : 0; x = lisse(75, 14, d);
      L[RL.torrent] = a * (1 - 0.35 * x); L[RL.ruisseau] = a * 0.85 * x; P[RL.torrent] = u; P[RL.ruisseau] = u;
    }
    for (k = 0; k < g.troupeaux.length; k++) {
      x = g.troupeaux[k].x - o.x; z = g.troupeaux[k].z - o.z; d = sqrt(x * x + z * z) + 1; a = 0.30 * jour / (1 + pow(d / 95, 1.4)); if (a > L[RL.sonnailles]) { L[RL.sonnailles] = a; P[RL.sonnailles] = 0.7 * (x * o.dx + z * o.dz) / d; }
    }
    for (k = 0; k < NL; k++) g.lieux[k].regler(L[k] < 0.004 ? 0 : L[k], k === RL.vent ? 0.86 + 0.32 * min(1, vit / 26) : 1, P[k], t, k === RL.vent ? 0.35 : 0.9);
    a = g.volumeLieu * (1 - 0.62 * lisse(0.12, 0.8, g.machine.niveau) * (g.vit > 0 ? 1 : 0)); g.nLieu.vers(a, t, a > g.nLieu.v ? 1.1 : 0.25, 0.03);
    /* une bête de temps en temps, jamais deux fois la même chose au même rythme */
    g.tOiseau -= da; g.tDuc -= da; if (vit > 9 || g.volumeLieu < 0.05) return;
    x = (0.11 + 0.17 * g.R()) * a * calme;
    if (jour > 0.5 && g.tOiseau <= 0) {
      g.tOiseau = 5 + 13 * g.R(); q = g.R(); s = alt > 780 && bois < 0.3 ? (q < 0.5 ? 'alouette' : q < 0.72 ? 'buse' : q < 0.88 ? 'corneille' : 'pinson') : h > 19 || h < 8 ? (q < 0.6 ? 'merle' : q < 0.8 ? 'mesange' : 'pinson') : bois > 0.25 ? (q < 0.34 ? 'mesange' : q < 0.62 ? 'pinson' : q < 0.78 ? 'merle' : q < 0.88 && h < 13 && alt > 300 ? 'coucou' : 'corneille') : (q < 0.3 ? 'buse' : q < 0.6 ? 'mesange' : 'corneille');
      g.lancer(s, t + 0.01, s === 'coucou' || s === 'buse' ? x * 0.8 : x, 0.94 + 0.12 * g.R(), 1.6 * g.R() - 0.8);
    } else if (jour < 0.3 && g.tDuc <= 0 && alt < 1000) {                     /* le petit-duc : la même note, toutes les trois secondes, un bon moment */
      if (!(g.nDuc > 0)) { g.nDuc = 6 + floor(9 * g.R()); g.pDuc = 1.5 * g.R() - 0.75; g.vDuc = (0.07 + 0.08 * g.R()); g.hDuc = 0.96 + 0.08 * g.R(); }
      g.lancer(g.nDuc === 1 && g.R() < 0.5 ? 'hulotte' : 'petitduc', t + 0.01, g.vDuc * a * calme, g.hDuc, g.pDuc); g.nDuc--; g.tDuc = g.nDuc ? 2.75 + 0.35 * g.R() : 14 + 16 * g.R();
    }
  };

  /* le véhicule d'un autre : son moteur seul, placé, éloigné ; les trois plus proches */
  Graphe.prototype.autre = function (k, w, t) {
    var g = this, A = g.autres[k], o = g.oeil, x, z, d, j, n = 0, vr, da; if (!(k >= 0 && k < 8)) return;
    if (w) { x = w.x - o.x; z = w.z - o.z; d = sqrt(x * x + z * z + (w.y - o.y) * (w.y - o.y)) + 0.1; } else d = 1e9;
    if (!A) { if (d > 240) return; A = g.autres[k] = { m: null, id: '', d: d, t: t, vit: 0, pan: null }; }
    A.d = d; for (j = 0; j < 8; j++) if (g.autres[j] && g.autres[j].d < d) n++;
    if (n > 2 || d > 240 || (w && w.present !== undefined && w.present < 0.05)) { if (A.m) { A.m.fSortie.vers(0, t, 0.12, 0); A.muet = (A.muet || 0) + max(0, t - A.t); A.t = t; if (A.muet > 1.2) { A.m.fermer(); A.m = null; if (A.pan) A.pan.disconnect(); A.pan = null; } } return; }
    if (!A.m || A.id !== (w.id || 'sanglier')) { if (A.m) A.m.fermer(); A.id = MOTEURS[w.id] ? w.id : 'sanglier'; A.pan = panoramique(g.ctx, g.mix); A.m = new Machine(g, A.id, A.pan || g.mix, true); A.m.fSortie.v = 0; A.m.sortie.gain.value = 0; if (!g.differe) preparer(A.id); A.t = t - 0.03; }
    da = min(0.2, t - A.t); if (da < 0.024) return; A.t = t; A.muet = 0;
    vr = w.v ? (x * w.v.x + z * w.v.z) / d : 0; A.vit += ((w.moteur.marche ? 1 : 0) - A.vit) * (1 - exp(-da / 0.1));
    A.m.maj(max(w.moteur.tours, A.m.f.ralenti * 0.6), w.moteur.charge, A.vit, t, da, borne(340 / (340 + vr), 0.88, 1.14));
    A.m.fSortie.vers(1 / (1 + max(0, d - 4) / 11), t, 0.10, 0.03); A.m.fAir.vers(borne(9500 / (1 + d / 28), 700, 9500), t, 0.2, 0.05);
    if (A.pan) A.pan.pan.setTargetAtTime(borne(0.85 * (x * o.dx + z * o.dz) / d, -0.85, 0.85), t, 0.08);
  };

  Graphe.prototype.sources = function () { var n = 0, k; for (k = 0; k < NC; k++) if (this.couches[k].src) n++; for (k = 0; k < NL; k++) if (this.lieux[k].src) n++; if (this.machine.src) n += this.machine.n; if (this.machine.petarades.src) n++; for (k = 0; k < this.autres.length; k++) if (this.autres[k] && this.autres[k].m && this.autres[k].m.src) n += this.autres[k].m.n; return n; };
  Graphe.prototype.fermer = function () {
    var g = this, t = g.ctx.currentTime, k; g.couches.concat(g.lieux).forEach(function (c) { c.arreter(t); }); g.machine.fermer();
    for (k = 0; k < g.autres.length; k++) if (g.autres[k] && g.autres[k].m) g.autres[k].m.fermer();
    g.voix.forEach(function (w) { if (w.src) { try { w.src.stop(); } catch (e) { rien(); } } w.src = null; });
    [g.volume, g.arrondi, g.place, g.comp, g.net, g.mix, g.lpSol, g.bSol, g.bLieu, g.lpCoups, g.bCoups].forEach(function (n) { try { n.disconnect(); } catch (e) { rien(); } });
  };

  /* ================================================================== 8. en direct : branchement sur l'appli */

  function navigateur() { return typeof window !== 'undefined' && typeof document !== 'undefined'; }
  function classeAudio() { return navigateur() ? root.AudioContext || root.webkitAudioContext || null : null; }
  function reglage(cle, d) { try { var v = GG.reglages ? GG.reglages.get(cle) : undefined; return v === undefined ? d : v; } catch (e) { return d; } }
  function sonActif() { return !!reglage('son', true); }
  function gainVolume() { var v = nb(+reglage('volume', 0.8), 0.8); return v * v; }                       /* la même courbe que le reste de l'appli */
  function geste() { try { var u = navigator.userActivation; return !u || u.hasBeenActive; } catch (e) { return true; } }
  var propre = null, vivants = 0, oubli = 0;
  function contexte(eveille) {
    try {
      if (GG.sfx && GG.sfx.partager) return GG.sfx.partager(true, eveille);
      if (!propre) { var C = classeAudio(); if (!C || !geste()) return null; propre = new C({ latencyHint: 'interactive' }); }
      if (eveille && propre.state !== 'running' && geste()) { var p = propre.resume(); if (p && p.catch) p.catch(rien); }
      return propre;
    } catch (e) { return null; }
  }

  function creer(o) {
    o = o || {};
    var g = null, donne = o.sons && o.sons.createGain ? o.sons : null, sons = donne ? null : o.sons || null, enPause = false, mort = false, branche = true, coupure = 0, force = borne(nb(o.volume, 1), 0, 1), muet = !donne && !classeAudio(), avant = 0, garde = 0, vu = false, rates = 0, absent = false;
    function fort() { return (donne ? 1 : gainVolume()) * force; }
    /* le graphe naît dès que l'audio est permis : son activé, et un premier geste */
    function assurer() {
      if (g || mort || muet) return !!g;
      if (!donne && !sonActif()) return false;
      var c = donne || contexte(!enPause); if (!c) return false;
      try { contexteTampons = c; g = new Graphe(c, fort(), false, o); if (enPause) couper(true); } catch (e) { g = null; muet = true; if (typeof console !== 'undefined') console.warn('quad-sons', e); }
      return !!g;
    }
    function couper(vite) {                                                   /* silence en fondu, puis le graphe ne calcule plus rien */
      if (!g) return; clearTimeout(coupure); g.volume.gain.setTargetAtTime(0, g.ctx.currentTime, 0.025);
      coupure = setTimeout(function () { if (g && branche) { branche = false; try { g.volume.disconnect(); } catch (e) { rien(); } } }, vite ? 0 : 180);
    }
    function rendreLeSon() {
      if (!g || enPause || (!donne && !sonActif())) return; clearTimeout(coupure);
      if (!branche) { g.volume.connect(g.ctx.destination); branche = true; }
      g.volume.gain.setTargetAtTime(fort(), g.ctx.currentTime, 0.08);
    }
    /*
     * la partie ne donne plus d'images et n'a pas dit « pause » (l'image s'est coupée, une avarie a mis son panneau) : le moteur ne tient pas sa note derrière. Deux coups
     * d'œil de suite sans rien : silence, en moins d'une seconde. Un long hoquet n'y suffit pas (il retient aussi les coups d'œil). La première image d'après rend le son
     */
    function surveiller() { if (garde || mort || enPause || !navigateur()) return; vu = true; rates = 0; garde = setInterval(function () { if (vu) { vu = false; rates = 0; } else if (++rates === 2) { absent = true; relacher(); couper(false); } }, 250); }
    function relacher() { clearInterval(garde); garde = 0; }
    function revenir() { absent = false; g.t = max(0, g.ctx.currentTime - 0.03); g.dtCumul = 0; rendreLeSon(); }
    function surReglages(ev) {
      var cle = ev && ev.detail ? ev.detail.cle : ''; if (mort || (cle && cle !== 'son' && cle !== 'volume')) return;
      if (!sonActif()) { couper(false); return; }
      if (g || assurer()) { if (!enPause) { contexte(true); if (!absent) rendreLeSon(); } }
    }
    function surGeste() { if (!mort && !enPause && !muet && sonActif()) { if (!g) assurer(); else if (!donne && !sons && g.ctx.state !== 'running') contexte(true); } }
    var ECOUTES = ['pointerup', 'touchend', 'keydown'], Q = {
      maj: function (v, dt, camera) {
        if (mort || muet || enPause || !v || (!g && !assurer())) return;
        vu = true; tImage = maintenant(); if (absent) revenir(); if (!garde) surveiller();
        if (!branche || g.ctx.state !== 'running') return;
        try { g.maj(v, nb(dt, 1 / 60), camera, g.ctx.currentTime); } catch (e) { if (!avant++ && typeof console !== 'undefined') console.warn('quad-sons', e); }
      },
      autre: function (k, w, camera) { if (!g || mort || enPause || !branche || g.t < 0) return; try { g.autre(k, w, g.ctx.currentTime); } catch (e) { if (!avant++ && typeof console !== 'undefined') console.warn('quad-sons', e); } },
      cable: function (w) { if (g) g.cableAmi = w || null; },
      evenement: function (e, v) { if (!g || mort || enPause || !e) return; g.parFaits = true; if (typeof e === 'string') { Q.jouer(e, v); return; } g.fait(e, g.ctx.currentTime, null); },
      jouer: function (nom, p) {
        if (!aCle(TABLES, nom) || TABLES[nom].boucle || mort || enPause || (!g && !assurer()) || g.ctx.state !== 'running') return false; p = p || {};
        return g.lancer(nom, g.ctx.currentTime + 0.003 + borne(nb(p.delai, 0), 0, 5), borne(nb(p.volume, 0.6), 0, 1.4), borne(nb(p.hauteur, 1), 0.25, 4), borne(nb(p.pan, 0), -1, 1));
      },
      reglages: function (r) { r = r || {}; if (r.volume !== undefined) { force = borne(nb(+r.volume, 1), 0, 1); if (!absent) rendreLeSon(); } if (r.heure !== undefined) o.heure = r.heure; if (r.meteo) o.meteo = r.meteo; if (r.ambiance !== undefined) o.ambiance = r.ambiance; if (r.sol) o.sol = r.sol; if (g) { g.heure = nb(o.heure, g.heure); g.meteo = o.meteo || g.meteo; g.volumeLieu = borne(nb(+o.ambiance, 1), 0, 1); if (r.sol) g.sol = r.sol; } return Q; },
      volume: function (x) { return Q.reglages({ volume: x }); },
      pause: function (oui) {
        oui = !!oui; if (mort || oui === enPause) return; enPause = oui; relacher(); absent = false;
        try { if (oui) { couper(false); if (g && !donne && !sons) contexte(false); } else if (g || assurer()) { if (!donne && !sons) contexte(true); g.t = max(0, g.ctx.currentTime - 0.03); g.dtCumul = 0; rendreLeSon(); } } catch (e) { rien(); }
      },
      detruire: function () {
        if (mort) return; mort = true; clearTimeout(coupure); relacher(); vivants--;
        if (navigateur()) { document.removeEventListener('gg-reglages', surReglages); ECOUTES.forEach(function (n) { document.removeEventListener(n, surGeste, true); }); }
        if (g) { var gg = g; g = null; try { gg.volume.gain.setTargetAtTime(0, gg.ctx.currentTime, 0.03); } catch (e) { rien(); } setTimeout(function () { gg.fermer(); }, 200); }
        if (!vivants) {
          if (!donne && !sons) try { if (GG.sfx && GG.sfx.partager) GG.sfx.partager(false); else if (propre && propre.state === 'running') propre.suspend().catch(rien); } catch (e) { rien(); }
          oublierPlusTard(90);
        }
      },
      stats: function () { return { actif: !!g && branche && !enPause && !absent, contexte: g ? g.ctx.state : 'absent', sources: g ? g.sources() : 0, crees: g ? g.crees : 0, rampes: compteur, preparation: aFaire.length, moteur: g ? g.machine.niveau : 0, id: g ? g.id : '' }; }
    };
    clearTimeout(oubli); vivants++; preparer(o.vehicule || 'sanglier');
    if (navigateur()) { document.addEventListener('gg-reglages', surReglages); ECOUTES.forEach(function (n) { document.addEventListener(n, surGeste, true); }); }
    assurer(); if (o.ambiance !== undefined) Q.reglages({ ambiance: o.ambiance });
    return Q;
  }

  /* ================================================================== 9. hors ligne : essais et contrôle
   * scene = {vehicule, passager, sol, heure, meteo, volume, fe, etat: function (t) → v, camera: function (t) → camera, autres: function (t) → [w], cable: function (t) → w (le treuil d'un ami), coups: [{t, nom, volume, hauteur, pan}], seul: 'moteur'|'sol'|'lieu'} */
  function rendre(scene, secondes) {
    var C = root.OfflineAudioContext || root.webkitOfflineAudioContext, s = scene || {}, fe = s.fe || 48000, pas = 1 / 60, ctx, g, t, k, L, n = floor(secondes / pas);
    if (!C) return Promise.resolve(null);
    try {
      ctx = new C(2, ceil(fe * secondes), fe); g = new Graphe(ctx, nb(s.volume, 1), true, s); g.deja = !!s.lance;
      if (s.seul) { if (s.seul !== 'moteur') g.machine.sortie.disconnect(); if (s.seul !== 'sol') g.lpSol.disconnect(); if (s.seul !== 'lieu') g.bLieu.disconnect(); if (s.seul !== 'coups' && s.seul !== 'sol') g.bCoups.disconnect(); }
      L = (s.coups || []).slice().sort(function (a, b) { return a.t - b.t; });
      for (k = 0; k < n; k++) {
        t = k * pas; if (s.cable) g.cableAmi = s.cable(t); if (s.etat) g.maj(s.etat(t), pas, s.camera ? s.camera(t) : null, t);
        if (s.autres) s.autres(t).forEach(function (w, j) { g.autre(j, w, t); });
        while (L.length && L[0].t <= t) { g.lancer(L[0].nom, L[0].t, nb(L[0].volume, 0.6), nb(L[0].hauteur, 1), nb(L[0].pan, 0)); L.shift(); }
      }
      return new Promise(function (ok, non) { ctx.oncomplete = function (e) { ok(e.renderedBuffer); }; var p = ctx.startRendering(); if (p && p.then) p.then(ok, non); });
    } catch (e) { return Promise.reject(e); }
  }

  var MOD = GG.sim.quadSons = {
    creer: creer, preparer: preparer, rendre: rendre, table: table, noms: NOMS.faits.slice(), boucles: Object.keys(TABLES).filter(function (n) { return TABLES[n].boucle; }), MOTEURS: MOTEURS,
    duree: function () { return duree; }, pire: function () { return pire; }, _Graphe: Graphe, _reponse: reponsePot, _dansLePot: dansLePot
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
