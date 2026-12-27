/*
 * GG.sim.quadCiel : le ciel du jeu de quads. Air, soleil, lune, étoiles, nuages, pluie, et l’allure du lointain : villages, arbres, versants.
 *
 * Le monde commun (js/sim/monde.js, js/sim/decor.js) est fait pour être vu d’avion. Du sol, à hauteur de casque, son ciel est trop bleu, ses cumulus sont des choux-fleurs, sa pluie
 * s’arrête à six mètres et ses maisons sont des cubes. Ici, on remplace tout cela dans la scène du quad, et là seulement : ni monde.js ni decor.js ne changent.
 *
 *   GG.sim.quadCiel.creer({ THREE, renderer, scene, monde, sol, paquets, qualite, graine }) → C       après le décor commun et ses effets, avant la première compilation des nuanceurs
 *     graine                        facultative (entier) : la disposition des nuages. Sans elle : la même pour une carte, une heure de départ et un jour donnés
 *     C.prete                       Promise : images chargées, planche de nuages composée. Sans les images (data/quad/ciel/), le ciel marche, sans nuages
 *     C.maj(dt, camera, sujet)      à chaque image, juste après monde.maj. sujet : l’état du véhicule (x, y, z, q, v, vitesse, roues), ou un simple point
 *     C.meteo(o)                    force un aspect, par-dessus la météo du monde : { cirrus, moutons, laiteux, plafond, seuil } ; null : retour à la météo
 *     C.stats() ; C.detruire()      detruire rend au monde commun son dôme, ses étoiles et sa table du ciel
 *
 * Idées directrices
 *   - L’air. Un vrai calcul : diffusion par l’air pur et par la brume, second ordre et suivants, absorption par l’ozone (c’est elle qui fait bleu le zénith du crépuscule). Il remplit une
 *     table de 64 × 64 à la même place et au même format que celle du monde commun : le dôme, la brume de tous les objets et les reflets de l’eau la lisent sans rien savoir. Son éclat total
 *     est ramené à celui du monde commun, pour que le ciel et le sol restent d’accord. La nuit, la même table, éclairée par la lune. Le dôme et les nuages lisent la leur ; celle de la brume en
 *     diffère au-dessus de l’horizon : un versant se voit à travers l’air du bas (plus pâle que le ciel derrière lui) et, au couchant, à travers l’ombre des crêtes.
 *   - Les cumulus. De vrais nuages calculés hors ligne (outils/quad/ciel.py : convection humide sur une grille, puis lumière suivie grain à grain), vus de côté et de dessous sous quatre azimuts et
 *     deux hauteurs de soleil. Au chargement, on en tire pour chaque point une lumière moyenne, une part avant-arrière et une part droite-gauche : un panneau s’éclaire donc juste sous tous les
 *     angles, avec une seule image. Un nuage est fait d’un à cinq panneaux de formes différentes posés sur la même base : ils glissent l’un devant l’autre quand on roule. Un panneau fait face à l’endroit où l’on est, jamais à la direction où l’on regarde : tourner la tête ne fait rien bouger.
 *   - Leur place. Le monde commun dessine déjà l’ombre des nuages au sol, d’après un bruit qui dérive avec le vent. On y cherche les taches, et on accroche un nuage au-dessus de chacune, décalé
 *     vers le soleil : l’ombre qui passe sur la piste est celle du nuage que l’on voit.
 *   - Un seul appel pour tous les nuages, un seul pour toute la pluie (traits, éclaboussures, embruns des roues, gouttes sur l’objectif) ; le ciel et les étoiles reprennent les appels d’avant.
 *   - Le lointain, et le sol sous la pluie. Maisons, arbres et versants du monde commun, terre et poussière du quad gardent leur place et leurs appels : seules quelques phrases de leurs nuanceurs
 *     changent, avant leur première compilation (§ 5). Si l’une
 *     d’elles a changé là-bas, un mot dans la console, et cette matière reste comme elle était.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {}, sim = GG.sim = GG.sim || {};

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function mel(a, b, t) { return a + (b - a) * t; }
  function part(x) { return x - Math.floor(x); }
  function lum(r, v, b) { return 0.2126 * r + 0.7152 * v + 0.0722 * b; }
  function rien() { /* rien */ }
  function maintenant() { return root.performance && root.performance.now ? root.performance.now() : Date.now(); }
  function hasard(g) { var s = g >>> 0; return function () { s = (s + 0x6D2B79F5) >>> 0; var t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  /* tirage attaché à une maille du plan : le même nuage revient toujours à la même place */
  function tirage(i, j, n) { var h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(n, 1274126177) | 0; h = Math.imul(h ^ (h >>> 13), 1103515245); h ^= h >>> 16; h = Math.imul(h, 0x2c1b3c6d); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; }

  var QUALITES = {
    eco: { cumulus: 14, loin: 16, panneaux: 56, traits: 1200, eclats: 36, embruns: 24, gouttes: 4, moitie: true },
    normale: { cumulus: 26, loin: 40, panneaux: 132, traits: 3200, eclats: 64, embruns: 48, gouttes: 5, moitie: false },
    haute: { cumulus: 34, loin: 56, panneaux: 176, traits: 3900, eclats: 96, embruns: 72, gouttes: 6, moitie: false }
  };

  /*
   * La planche des nuages, 1024 × 608 : x, y, largeur, hauteur de chaque case ; part de la case qu’occupe le nuage en largeur. Base du nuage à 6 % du bas.
   * Écrite par outils/quad/ciel.py ; les deux doivent rester d’accord. Douze silhouettes de cumulus ; chaque nuage du ciel en assemble de une à cinq sur une même base (assembler).
   */
  var PL = 1024, PH = 608;
  var CASES = {
    grands: [[0, 0, 512, 256, 0.88], [512, 0, 512, 256, 0.88]],
    moyens: [[0, 256, 256, 128, 0.93], [256, 256, 256, 128, 0.93], [512, 256, 256, 128, 0.93], [768, 256, 256, 128, 0.93], [0, 384, 256, 128, 0.93], [256, 384, 256, 128, 0.93], [512, 384, 256, 128, 0.93]],
    petits: [[384, 512, 192, 96, 0.93], [576, 512, 192, 96, 0.93], [768, 512, 192, 96, 0.93]],
    lambeaux: [[0, 512, 192, 96, 0.93], [192, 512, 192, 96, 0.93]],
    dessous: [[768, 384, 256, 128, 0.573]],
    rideau: [[960, 512, 64, 96, 1]]
  };

  /* un téléphone ne finit de préparer une matière qu’à son premier dessin : pendant cette première demi-seconde, sous le rideau, nuages et pluie sont dessinés même s’il n’y en a pas (aucun pixel) */
  var CHAUFFE = 0.5;

  /* villes dont la lueur se voit la nuit : x, z (km, repère du jeu), milliers d’habitants */
  var VILLES = [4.8, -5.1, 345, -2.8, -0.5, 85, -6.0, 8.8, 75, -14.7, 11.8, 150, -20.7, 13.8, 25, -22.1, 1.6, 50, -7.4, -6.6, 20, -1.5, -13.9, 15, 17.3, -9.9, 60, 23.5, -14.5, 30, 45.3, -20.2, 55,
    -35.4, 27.1, 90, -58.6, 16.3, 40, -44.1, 41.1, 20, -100.1, 64.0, 430, 29.4, -158.6, 1500, 23.6, -82.6, 56];

  /* ================================================================== 1. l’air */

  var RT = 6360000, HR = 8000, BR = [7.6e-6, 14.2e-6, 32.5e-6], BO = [2.35e-6 * 15000, 1.70e-6 * 15000, 0.10e-6 * 15000], E0 = [3.72, 3.95, 4.32], TEINTE = [0.82, 1, 1.24];
  var NL = 64, NHAUT = 48, NBAS = 15, NH = 32, NM = 48, NP = 8, NQ = 7, PQ = 0.04;

  /* A.preparer(o) puis A.ligne(0..63) remplit A.lut. Colonne : sin(écart d’azimut au soleil / 2). Ligne 15 : l’horizon ; au-dessus, 15 + 48 √y ; au-dessous, 15 − 15 √−y. */
  function Air() {
    var A = {}, bA = 5e-5, hA = 1250, bF = 0, hF = 500, alb = 0.93, sel = 0.5, ce = 0.86, y0 = 100, g = 0.76, T = [0, 0, 0], L = [0, 0, 0], K = [0, 0, 0], P = [0, 0, 0], F = [0, 0, 0], N = [0, 0, 0];
    var psi = new Float32Array(NP * NQ * 3), lut = A.lut = new Float32Array(NL * NL * 3), omb = A.omb = new Float32Array(NL * NL * 3), tab = new Float32Array(NH * NM * 3), HT = 60000;
    /*
     * Lumière du soleil parvenue à l’altitude h sous l’angle mu : table calculée pas à pas (air, brume, brouillard, et l’ozone, qui fait bleu le zénith du crépuscule). Les colonnes se
     * comptent depuis l’horizon de ce point : sous lui, plus rien.
     */
    function altitude(i) { var t = i / (NH - 1); return HT * t * t * t; }
    function horizon(h) { return -Math.sqrt(2 * h / RT) * (1 - 0.75 * h / RT); }
    function soleil(h, mu, o) {
      var r0 = RT + h, q = r0 * mu, fin = -q + Math.sqrt(Math.max(0, q * q + (RT + HT) * (RT + HT) - r0 * r0)), n, t, t1, r, z, ds, prec = 0, a = 0, b = 0, c = 0, k, milieu = mu < 0 ? -q : 0, N = 36;
      for (n = 0; n < N; n++) {                                 // pas serrés autour du point le plus bas du trajet
        t = (n + 1) / N; t1 = milieu > 0 ? (t < 0.5 ? milieu * (1 - Math.pow(1 - 2 * t, 2)) : milieu + (fin - milieu) * Math.pow(2 * t - 1, 2)) : fin * t * t; ds = t1 - prec; t = (t1 + prec) / 2; prec = t1;
        r = Math.sqrt(r0 * r0 + t * t + 2 * t * q); z = Math.max(0, r - RT); a += Math.exp(-z / HR) * ds; b += (Math.exp(-z / hA) * bA + (bF > 0 ? Math.exp(-z / hF) * bF : 0)) * ds; c += Math.max(0, 1 - Math.abs(z - 25000) / 15000) * ds;
      }
      for (k = 0; k < 3; k++) o[k] = Math.exp(-Math.min(60, BR[k] * a + TEINTE[k] * b + BO[k] / 15000 * c)); return o;
    }
    A.soleil = function (h, mu, o) { var v = lisse(-0.006, 0.006, mu - horizon(h)); soleil(h, Math.max(mu, horizon(h) + 0.0005), o); o[0] *= v; o[1] *= v; o[2] *= v; return o; };
    function lireT(h, mu) {
      var m0 = horizon(h), x = Math.pow(borne(h, 0, HT - 1) / HT, 1 / 3) * (NH - 1), y = Math.sqrt(borne((mu - m0) / (1 - m0), 0, 1)) * (NM - 1), v = lisse(-0.006, 0.006, mu - m0), a = Math.min(NH - 2, x | 0), b = Math.min(NM - 2, y | 0), fx = x - a, fy = y - b, o = (b * NH + a) * 3, k;
      if (v <= 0) { T[0] = T[1] = T[2] = 0; return; }
      for (k = 0; k < 3; k++) T[k] = v * ((tab[o + k] * (1 - fx) + tab[o + 3 + k] * fx) * (1 - fy) + (tab[o + NH * 3 + k] * (1 - fx) + tab[o + NH * 3 + 3 + k] * fx) * fy);
    }
    /* lumière diffusée plusieurs fois, par unité de diffusion */
    function lirePsi(h, mu) {
      var x = Math.pow(borne(h, 0, 49999) / 50000, 0.5) * (NP - 1), y = borne((mu - sel) / PQ + (NQ - 1) / 2, 0, NQ - 1.001), a = Math.min(NP - 2, x | 0), b = y | 0, fx = x - a, fy = y - b, o = (b * NP + a) * 3, k;
      for (k = 0; k < 3; k++) P[k] = (psi[o + k] * (1 - fx) + psi[o + 3 + k] * fx) * (1 - fy) + (psi[o + NP * 3 + k] * (1 - fx) + psi[o + NP * 3 + 3 + k] * fx) * fy;
    }
    /* un rayon parti de l’altitude h0 : lumière reçue dans L, dont N qui ne vient pas droit du soleil ; part transmise dans K. iso : diffusion égale partout, sans second ordre (pour calculer psi) ; F reçoit la part rediffusée */
    function rayon(h0, y, cg, mu, nb, iso, sol) {
      var r0 = RT + h0, rh = RT + 60000, fin, k, n, q = r0 * y, d = q * q - r0 * r0 + RT * RT, touche = y < 0 && d > 0, pr = 0.0596831 * (1 + cg * cg), pa = 0.0795775 * (1 - g * g) / Math.pow(1 + g * g - 2 * g * cg, 1.5) * 0.88 + 0.0795775 * 0.12, tr = 0, ta = 0, prec = 0;
      fin = touche ? -q - Math.sqrt(d) : -q + Math.sqrt(q * q + rh * rh - r0 * r0); L[0] = L[1] = L[2] = F[0] = F[1] = F[2] = N[0] = N[1] = N[2] = 0;
      for (n = 0; n < nb; n++) {
        var x = (n + 1) / nb, t1 = fin * x * x, t = (prec + t1) / 2, ds = t1 - prec, r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * y), h = Math.max(0, r - RT), mus = (mu * r0 + t * cg) / r, dr = Math.exp(-h / HR) * ds, da = (Math.exp(-h / hA) * bA + (bF > 0 ? Math.exp(-h / hF) * bF : 0)) * ds; prec = t1;
        lireT(h, mus); if (!iso) lirePsi(h, mus);
        for (k = 0; k < 3; k++) {
          var ea = TEINTE[k] * da, ext = BR[k] * dr + ea + BO[k] / 15000 * Math.max(0, 1 - Math.abs(h - 25000) / 15000) * ds, att = Math.exp(-(BR[k] * tr + TEINTE[k] * ta)) * (ext > 1e-6 ? (1 - Math.exp(-ext)) / ext : 1), di = BR[k] * dr + ea * alb;
          if (iso) { L[k] += att * di * T[k] * E0[k] * 0.0795775; F[k] += att * di; } else { L[k] += att * (T[k] * E0[k] * (BR[k] * dr * pr + ea * alb * pa) + P[k] * di); N[k] += att * P[k] * di; }
        }
        tr += dr; ta += da;
      }
      for (k = 0; k < 3; k++) K[k] = Math.exp(-(BR[k] * tr + TEINTE[k] * ta));
      if (sol && touche) { lireT(0, mu); for (k = 0; k < 3; k++) L[k] += K[k] * T[k] * E0[k] * Math.max(0, mu) * 0.16 / Math.PI; }
      return touche;
    }
    /* o : y0 altitude de l’œil, sel sinus de la hauteur du soleil, bA et hA brume (extinction au sol, hauteur d’échelle), bF et hF brouillard ; tout: false : seule l’altitude a changé */
    A.preparer = function (o) {
      var a, b, n, q, h, m, w, mu, cm, y, ro, az; y0 = Math.max(4, o.y0); if (o.tout === false) return;
      sel = o.sel; ce = Math.sqrt(Math.max(0, 1 - sel * sel)); bA = o.bA; hA = o.hA; bF = o.bF || 0; hF = o.hF || 500;
      for (b = 0; b < NM; b++) for (a = 0; a < NH; a++) { h = altitude(a); q = b / (NM - 1); m = horizon(h); soleil(h, m + (1 - m) * q * q + (b ? 0 : 0.0005), T); w = (b * NH + a) * 3; tab[w] = T[0]; tab[w + 1] = T[1]; tab[w + 2] = T[2]; }
      for (b = 0; b < NQ; b++) for (a = 0; a < NP; a++) {
        h = 50000 * Math.pow(a / (NP - 1), 2); mu = borne(sel + (b - (NQ - 1) / 2) * PQ, -1, 1); cm = Math.sqrt(Math.max(0, 1 - mu * mu)); var s0 = 0, s1 = 0, s2 = 0, g0 = 0, g1 = 0, g2 = 0;
        for (n = 0; n < 8; n++) for (m = 0; m < 6; m++) { y = (n + 0.5) / 4 - 1; ro = Math.sqrt(1 - y * y); az = (m + 0.5) / 6 * Math.PI; rayon(h, y, y * mu + ro * cm * Math.cos(az), mu, 14, true, true); s0 += L[0]; s1 += L[1]; s2 += L[2]; g0 += F[0]; g1 += F[1]; g2 += F[2]; }
        w = (b * NP + a) * 3; psi[w] = s0 / 48 / (1 - Math.min(0.9, g0 / 48)); psi[w + 1] = s1 / 48 / (1 - Math.min(0.9, g1 / 48)); psi[w + 2] = s2 / 48 / (1 - Math.min(0.9, g2 / 48));
      }
    };
    /* une ligne de la table, ou un morceau de ligne (colonnes c0 à c1 − 1) */
    A.ligne = function (j, c0, c1) {
      var haut = j >= NBAS, s = haut ? (j - NBAS) / NHAUT : (NBAS - j) / NBAS, y = haut ? s * s : -s * s, ro = Math.sqrt(Math.max(0, 1 - y * y)), i, k, q, o, t, cg, n = s < 0.3 ? 28 : 18;
      for (i = c0 || 0; i < (c1 || NL); i++) {
        q = i / (NL - 1); cg = borne(y * sel + ro * ce * (1 - 2 * q * q), -1, 1); o = (j * NL + i) * 3; t = rayon(y0, haut ? Math.max(y, 0.0003) : y, cg, sel, n, false, false);
        for (k = 0; k < 3; k++) { cg = t ? Math.max(1 - K[k], 1e-6) : 1; lut[o + k] = L[k] / cg; omb[o + k] = N[k] / cg; }       // sous l’horizon : la couleur de la brume, sans le sol
      }
    };
    return A;
  }

  /* ================================================================== 2. nuanceurs du ciel */

  var PLEIN_V = 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
  var G_TRAME = 'float qTrame( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }';
  /* feuilles grises (outils/quad/ciel.py) → textures de travail */
  /*
   * La boîte où ces nuages ont été simulés finit en bas à angle vif : les cumulus qui la touchent (la case 0, 384 surtout) y gagnent une base tirée à la règle et un coin d’équerre, que l’on voit
   * de près. Quand la planche se prépare, une fois pour toutes, chaque base ondule un peu et ses deux bouts se relèvent en rond. Lambeaux, rideau et nuage vu de dessous restent tels quels.
   */
  var G_PLI = ['vec2 cPli( vec2 p ) {',
    '  if ( p.y >= 512.0 && ( p.x < 384.0 || p.x >= 960.0 ) || p.y >= 384.0 && p.y < 512.0 && p.x >= 768.0 ) return p;',
    '  vec2 t = p.y < 256.0 ? vec2( 512.0, 256.0 ) : p.y < 512.0 ? vec2( 256.0, 128.0 ) : vec2( 192.0, 96.0 ), c = floor( ( p - vec2( 0.0, p.y < 512.0 ? 0.0 : 512.0 ) ) / t ) * t + vec2( 0.0, p.y < 512.0 ? 0.0 : 512.0 ), u = ( p - c ) / t;',
    '  float e = smoothstep( 0.50, 1.0, abs( u.x * 2.0 - 1.0 ) ), n = c.x * 0.013 + c.y * 0.029;',
    '  u.y = min( u.y + smoothstep( 0.35, 0.90, u.y ) * ( 0.30 * e * e + 0.018 * sin( u.x * 17.0 + n ) + 0.011 * sin( u.x * 41.0 + n * 2.7 ) ), 0.99 ); return c + u * t; }'].join('\n');
  var PLANCHE_F = ['uniform sampler2D uGris; uniform float uHaut; uniform float uPas; vec2 ou;', G_TRAME, G_PLI,
    'float g( float n ) { return textureLod( uGris, ( ou + vec2( mod( n, 2.0 ) * 1024.0, floor( n * 0.5 ) * 608.0 ) ) / vec2( 2048.0, 3040.0 ), 0.0 ).r; }',
    'float s( float n ) { float a = g( n ), b = g( n + 4.0 ); return mix( a * a, b * b, uHaut ) * 0.42; }',
    'void main() { ou = cPli( gl_FragCoord.xy * uPas ); float a = s( 0.0 ), d = s( 1.0 ), r = s( 2.0 ), l = s( 3.0 ), t = ( qTrame( gl_FragCoord.xy ) - 0.5 ) / 255.0;',
    '  gl_FragColor = vec4( ( a + d + r + l ) * 0.55 + t, ( a - r ) * 1.1 + 0.5 + t, ( d - l ) * 1.1 + 0.5 - t, smoothstep( 0.0, 1.0, g( 8.0 ) ) * 0.35 + g( 8.0 ) * 0.65 ); }'].join('\n');
  var LUEURS_F = ['uniform sampler2D uGris; uniform float uPas;', G_PLI, 'void main() { vec2 p = cPli( gl_FragCoord.xy * uPas * 2.0 ) * 0.5; float a = textureLod( uGris, ( p + vec2( 1024.0, 2432.0 ) ) / vec2( 2048.0, 3040.0 ), 0.0 ).r, b = textureLod( uGris, ( p + vec2( 1024.0, 2736.0 ) ) / vec2( 2048.0, 3040.0 ), 0.0 ).r;',
    '  gl_FragColor = vec4( a * a, b * b, 0.0, 1.0 ); }'].join('\n');
  var HAUTS_F = ['uniform sampler2D uGris; uniform float uPas;', 'float g( float x, float y ) { return textureLod( uGris, ( gl_FragCoord.xy * uPas + vec2( x, y ) ) / 1024.0, 0.0 ).r; }',
    'void main() { gl_FragColor = vec4( g( 0.0, 0.0 ), g( 512.0, 0.0 ), g( 0.0, 512.0 ), g( 512.0, 512.0 ) ); }'].join('\n');

  /* nappe d’altitude vue de la Terre ronde, en hauteurs de nappe, tournée dans le lit du vent ; cHR : cosinus et sinus du vent, rayon de la Terre / hauteur */
  var G_NAPPE = 'uniform vec4 cHR;\nvec2 cNappe( const in vec3 d ) { float k = cHR.z * ( max( d.y, 0.0 ) + 0.003 ), p = sqrt( k * k + 2.0 * cHR.z + 1.0 ) - k; vec2 q = d.xz * p; return vec2( dot( q, cHR.xy ), dot( q, vec2( - cHR.y, cHR.x ) ) ); }';
  var G_HAUTS = [G_NAPPE, 'uniform sampler2D cHauts; uniform vec4 cHV; uniform vec4 cHS; uniform vec4 cHE; uniform vec4 cHD;',     // quantités ; seuils ; échelles ; décalages
    /* x : cirrus ; y : moutons ; z : plafond, −1..1 */
    'vec3 cCouches( const in vec4 a, const in vec4 b ) {',
    '  float ci = max( a.r * ( 0.42 + 1.16 * b.b ) - cHS.x, 0.0 ) / cHS.y, mo = clamp( ( b.g - cHS.z ) / cHS.w, 0.0, 1.0 ) * smoothstep( 0.40, 0.74, a.b ) * cHV.y;',
    '  ci *= ci; return vec3( ci / ( ci + 0.30 ) * cHV.x, mo, ( a.b - 0.5 ) * 1.3 + ( b.b - 0.5 ) * 0.7 ); }'].join('\n');

  /*
   * Soleil bas : la courbe de l’écran traite chaque couleur à part, et l’orange y vire au citron. Au couchant seulement, l’éclat est arrondi avant elle, les trois couleurs ensemble : l’or reste de l’or,
   * et ne pâlit, vers un blanc chaud, que tout près du soleil. Le ciel et les nuages le font eux-mêmes (cOr, QOR) ; pour la terre, c’est écrit dans la courbe (eteindre) : une crête dans la brume est
   * ainsi toujours de la couleur du ciel qu’elle cache, un peu moins claire.
   */
  function rond(nom) {
    return 'vec3 ' + nom + '( const in vec3 c, const in float sat ) { float m = max( c.r, max( c.g, c.b ) ) * toneMappingExposure; if ( m < 0.21 ) return c;' +
      ' float n = m > 0.42 ? 0.42 + 0.26 * log( 1.0 + ( m - 0.42 ) / 0.26 ) : m, f = smoothstep( 0.21, 0.63, m ), b = 0.62 * smoothstep( 2.2, 13.0, m ); vec3 o = c * ( n / m ); float l = dot( o, vec3( 0.2126, 0.7152, 0.0722 ) );' +
      ' o = mix( max( vec3( 0.0 ), l + ( o - l ) * ( 1.0 + sat * f * ( 1.0 - b ) ) ), vec3( 1.0, 0.90, 0.68 ) * ( n / toneMappingExposure ), b ); o.g *= 1.0 - 0.15 * f * smoothstep( 0.35, 0.90, 1.0 - o.b / max( o.r, 1e-4 ) ); return o; }';
  }
  var G_OR = ['#ifdef TONE_MAPPING', rond('qRond'), '#endif', 'vec3 qOr( const in vec3 c, const in float sat ) {', '#ifdef TONE_MAPPING', '  if ( cOr > 0.0 ) return mix( c, qRond( c, sat ), cOr );', '#endif', '  return c;', '}'].join('\n');

  /* un seul triangle au fond de l’image : autant de points à calculer qu’il en reste entre les crêtes */
  var DOME_V = ['varying vec3 vDir;',
    'void main() {',
    '  vec3 v = vec3( ( position.x + projectionMatrix[ 2 ][ 0 ] ) / projectionMatrix[ 0 ][ 0 ], ( position.y + projectionMatrix[ 2 ][ 1 ] ) / projectionMatrix[ 1 ][ 1 ], - 1.0 );',
    '  vDir = v * mat3( viewMatrix ); gl_Position = vec4( position.xy, 1.0, 1.0 );',
    '}'].join('\n');
  function domeF(gl) {
    return ['#include <common>', gl.uniformes, gl.brume, G_HAUTS, G_TRAME,
      'varying vec3 vDir;', 'uniform vec3 uSoleil; uniform vec3 uLune; uniform vec4 uDisque; uniform vec3 uHaloS; uniform vec3 uCielE; uniform vec3 cHautE; uniform vec3 cExt; uniform vec4 cNuit; uniform vec3 cLueur; uniform mat3 cVoie; uniform sampler2D cAzimut; uniform sampler2D mGrain; uniform float cOr; uniform float cEcl;', G_OR,
      'void main() {',
      '  vec3 d = normalize( vDir ), col = mCielDe( d ); float haut = max( d.y, 0.0 ), cs = dot( d, uSoleil ), sm = max( cs, 0.0 );',
      '  vec2 p = cNappe( d ); vec4 a = texture2D( cHauts, p * cHE.xy + cHD.xy );',
      '  #ifdef ECO',
      '  vec4 b = a; if ( cHV.y > 0.0 ) b = texture2D( cHauts, p * cHE.zw + cHD.zw );',
      '  #else',
      '  vec4 b = texture2D( cHauts, p * cHE.zw + cHD.zw );',
      '  #endif',
      '  vec3 n = cCouches( a, b ), tr = exp( - cExt / ( haut + 0.035 ) );',      // de l’œil au nuage, l’air rougit et efface
      '  float an = acos( clamp( cs, - 1.0, 1.0 ) ); n.xy *= 1.0 - 0.9 * exp( - an * 20.0 ) * cEcl;',      // tout près du soleil, l’éblouissement mange les cirrus
      '  float al = 1.0 - ( 1.0 - n.x ) * ( 1.0 - n.y ), s2 = sm * sm, s8 = s2 * s2 * s2 * s2, s32 = s8 * s8 * s8 * s8;',
      '  if ( al > 0.002 && d.y > 0.0 ) {',
      /* glace mince : claire partout, éblouissante près du soleil ; moutons : blancs, un peu gris au cœur */
      '    vec3 cn = cHautE * ( 0.112 + 0.065 * a.r + 0.05 * s2 + 0.16 * s8 + 0.55 * s32 * s32 ) * ( 1.0 - 0.22 * n.y * n.y ) + dot( uCielE, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 0.20, 0.21, 0.23 );',
      '    col = mix( col, cn * tr + col * ( 1.0 - tr ), al ); col.g += 0.25 * smoothstep( 0.10, 0.45, uSoleil.y ) * al * max( 0.0, col.b - col.g );',      // blancs, pas lilas (voir le ventre des cumulus)
      '  } else al = 0.0;',
      '  col *= 1.0 + cHV.z * n.z * inversesqrt( 1.0 + 2.6 * n.z * n.z ) * smoothstep( 0.015, 0.30, d.y );',                                             // plafond de pluie : des ventres et des trouées
      /* soleil : disque, puis éblouissement de l’objectif ; dans un voile de glace, l’anneau à vingt-deux degrés, à peine */
      '  float hor = smoothstep( - 0.004, 0.003, d.y ), cache = max( al, cHV.w * 0.7 );',
      '  col += uDisque.rgb * ( 1.0 - smoothstep( 0.0048, 0.0060, an ) ) * hor * ( 1.0 - 0.85 * cache );',
      '  col += uHaloS * ( 9.0 * exp( - an * 150.0 ) + 9.0 * cEcl * exp( - an * 45.0 ) + 1.30 * exp( - an * 34.0 ) + 0.17 * exp( - an * 8.5 ) + cHV.w * 0.035 * smoothstep( 0.366, 0.384, an ) * ( 1.0 - smoothstep( 0.384, 0.47, an ) ) ) * mix( 1.0, 0.6, smoothstep( 0.60, 0.95, cache ) ) * smoothstep( - 0.05, 0.02, d.y );',
      '  if ( cNuit.x > 0.0 ) {',
      /* lueur des villes, posée sur l’horizon */
      '    vec4 v = textureLod( cAzimut, vec2( atan( d.z, d.x ) * 0.15915494 + 0.5, 0.5 ), 0.0 );',
      '    col += cLueur * v.r * exp( - haut * mix( 5.0, 26.0, v.g ) ) * smoothstep( - 0.03, 0.01, d.y ) * ( 1.0 + 1.5 * cHV.z );',
      /* Voie lactée : à peine */
      '    vec3 g = cVoie * d; vec2 q = vec2( atan( g.y, g.x ) * 0.15915494, asin( clamp( g.z, - 1.0, 1.0 ) ) * 0.63661977 + 0.5 );',
      '    col += vec3( 0.86, 0.94, 1.0 ) * ( cNuit.y * textureLod( cHauts, q, 0.8 ).a * step( abs( g.z ), 0.70 ) * smoothstep( 0.04, 0.50, d.y ) * ( 1.0 - al ) );',
      /* lune : disque un peu grisé par ses mers, et son halo */
      '    float cl = dot( d, uLune ); if ( cl > 0.8 ) {',
      '      float am = acos( min( cl, 1.0 ) ), r = am / 0.0060; vec3 ex = normalize( cross( vec3( 0.0, 1.0, 0.0 ), uLune ) ), ey = cross( uLune, ex ); vec2 l = vec2( dot( d, ex ), dot( d, ey ) ) / 0.0060;',
      '      float mers = 0.80 + 0.9 * ( textureLod( mGrain, l * 0.075 + vec2( 0.63, 0.29 ), 0.0 ).a - 0.5 ), vu = exp( - 0.16 / ( haut + 0.06 ) ) * hor * uDisque.w * ( 1.0 - 0.7 * cache );',
      '      col *= 1.0 + 0.98 * max( exp( - am * 7.0 ) - 0.011, 0.0 ) * uDisque.w * ( 1.0 - 0.7 * cache );',      // la part ronde de l’auréole, que la table ne sait pas porter
      '      col += cNuit.z * vu * ( mix( vec3( 1.0, 0.72, 0.45 ), vec3( 1.0, 0.97, 0.90 ), smoothstep( 0.03, 0.30, haut ) ) * mers * ( 1.0 - smoothstep( 0.86, 1.0, r ) ) + vec3( 0.80, 0.90, 1.0 ) * ( 0.030 * exp( - am * 60.0 ) + 0.010 * exp( - am * 13.0 ) ) * ( 1.0 + 3.0 * cHV.w ) );',
      '    }',
      '  }',
      '  col *= mix( vec3( 1.0 ), vec3( 1.08, 0.94, 0.80 ), cOr * smoothstep( - 0.10, 0.0, uSoleil.y ) * exp( - an * 1.9 ) ); col.g = mix( col.g, max( col.g, 0.485 * ( col.r + col.b ) ), cOr * 0.9 * smoothstep( 0.60, 0.95, col.r / max( col.b, 1e-5 ) ) ); col = qOr( col, 0.10 );',      // entre l’or et le bleu : un ciel pâle, pas mauve
      '  gl_FragColor = vec4( col, 1.0 );',
      '  #include <tonemapping_fragment>',
      '  #include <colorspace_fragment>',
      '  gl_FragColor.rgb += ( qTrame( gl_FragCoord.xy ) + qTrame( gl_FragCoord.yx + 31.7 ) - 1.0 ) / 255.0;',        // casse les bandes des dégradés
      '}'].join('\n');
  }
  /* étoiles : des points fins, inégaux ; elles tremblent un peu au ras de l’horizon, s’y éteignent, et les nuages hauts les couvrent */
  var ETOILES_V = [G_HAUTS, 'attribute vec4 aEtoile; uniform float uTailleP; uniform mat3 uTourne; uniform float uTemps; varying vec4 vC;',
    'void main() {',
    '  vec3 d = uTourne * position; gl_Position = ( projectionMatrix * vec4( mat3( viewMatrix ) * d * 1000.0, 1.0 ) ).xyww;',
    '  float e = aEtoile.x, w = aEtoile.w, sc = 1.0 + 0.10 * sin( uTemps * ( 2.0 + w * 3.0 ) + w * 90.0 ) * ( 1.0 - smoothstep( 0.05, 0.55, d.y ) );',
    '  vec2 p = cNappe( d ); vec3 n = cCouches( textureLod( cHauts, p * cHE.xy + cHD.xy, 1.0 ), textureLod( cHauts, p * cHE.zw + cHD.zw, 1.0 ) );',
    '  gl_PointSize = max( 1.6, uTailleP * mix( 1.15, 2.1, smoothstep( 0.05, 1.3, e ) ) );',
    '  vC = vec4( mix( vec3( 1.0, 0.86, 0.70 ), vec3( 0.80, 0.89, 1.0 ), aEtoile.y ) * pow( e, 0.72 ) * sc, smoothstep( 0.015, 0.42, d.y ) * ( 1.0 - n.x ) * ( 1.0 - n.y ) * ( 1.0 - cHV.z ) );',
    '}'].join('\n');
  var ETOILES_F = ['varying vec4 vC; uniform vec4 cNuit;',
    'void main() { vec2 q = gl_PointCoord - 0.5; gl_FragColor = vec4( vC.rgb * ( vC.a * exp( - dot( q, q ) * 14.0 ) * cNuit.w ), 1.0 );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'].join('\n');

  /* ================================================================== 3. nuanceurs des nuages */

  function nuageV(gl) {
    return [gl.uniformes, gl.brume,
      'attribute vec4 iP; attribute vec4 iT; attribute vec4 iR;',      // x, altitude, z, largeur ; case de la planche ; sorte, opacité, hasard, sens (signe : miroir ; grandeur : écrasement)
      'uniform vec3 cOrig; uniform vec4 cBoucle; uniform vec2 cPortee; uniform vec2 cAz; uniform vec3 cAstre; uniform float cGris;',
      'varying vec4 vUv; varying vec4 vPh; varying vec4 vT; varying vec3 vRel; varying vec4 vCa;',
      'void main() {',
      '  float s = iR.x, W = iP.w, al = iR.y, x = position.x, y = position.y, dh, mi = iR.w < 0.0 ? - 1.0 : 1.0, ec = abs( iR.w ); vec3 P = vec3( iP.xyz ) - cOrig, R, C; vec2 di;',
      '  if ( s > 1.5 ) { P.xz = ( fract( iP.xz - cBoucle.xy + 0.5 ) - 0.5 ) * cBoucle.z; }',                         // lambeaux et rideaux : un damier qui se referme autour de nous
      '  dh = max( length( P.xz ), 1.0 ); di = P.xz / dh;',
      '  if ( s < 0.5 || s > 1.5 && s < 2.5 ) {',                                                                      // de côté : le panneau regarde l’endroit où l’on est
      '    float ye = P.y + W * 0.2, D = length( vec2( dh, ye ) ), se = ye / D, ce = dh / D; R = vec3( - di.y, 0.0, di.x );',
      '    C = P + R * ( x * W ) + vec3( - di.x * se, ce, - di.y * se ) * ( ( y - 0.06 ) * W * 0.5 * ec );',
      '    al *= s < 0.5 ? ( 1.0 - smoothstep( 0.64, 0.74, se ) ) * ( 1.0 - smoothstep( cPortee.x, cPortee.y, dh ) ) : ( 1.0 - smoothstep( 0.32, 0.46, dh / cBoucle.z ) ) * smoothstep( 500.0, 1300.0, dh );',
      '  } else if ( s < 1.5 ) {',                                                                                      // au-dessus de nous : à plat, tourné une fois pour toutes
      '    al *= smoothstep( 0.64, 0.74, P.y / length( P ) ); di = vec2( cos( iR.z * 6.283 ), sin( iR.z * 6.283 ) ); R = vec3( - di.y, 0.0, di.x );',
      '    C = P + R * ( x * W ) - vec3( di.x, 0.0, di.y ) * ( ( y - 0.5 ) * W * 0.5 );',
      '  } else {',                                                                                                      // rideau de pluie : du plafond au sol
      '    R = vec3( - di.y, 0.0, di.x ); C = vec3( P.x, y * iP.y - cOrig.y, P.z ) + R * ( ( x + ( y - 1.0 ) * cBoucle.w * iR.w ) * W );',
      '    al *= ( 1.0 - smoothstep( 0.34, 0.47, dh / cBoucle.z ) ) * smoothstep( 600.0, 1500.0, dh );',
      '  }',
      '  vPh = vec4( - dot( cAz, di ), dot( cAz, R.xz ) * mi, al, s ); vUv = vec4( 0.5 + x * mi, 1.0 - y, iR.z * 7.3, iR.z * 3.1 ); vCa = iT;',
      '  vT.rgb = mTraverse( C, cOrig.y ); vT.rgb = mix( vT.rgb, vec3( dot( vT.rgb, vec3( 0.3, 0.5, 0.2 ) ) ), cGris ); vRel = C;',
      '  R = normalize( P + vec3( 0.0, 0.2 * W, 0.0 ) ); x = dot( R, cAstre ); vT.w = ( dot( C, cAstre ) - x * dot( C, R ) ) / ( W * 0.36 * max( sqrt( max( 1.0 - x * x, 0.0 ) ), 0.30 ) );',      // de quel côté du nuage est l’astre : −1..1
      '  gl_Position = al < 0.004 ? vec4( 2.0, 2.0, 2.0, 1.0 ) : projectionMatrix * vec4( mat3( viewMatrix ) * C, 1.0 );',
      '}'].join('\n');
  }
  function nuageF(gl) {
    return ['#include <common>', gl.uniformes, gl.brume, 'uniform sampler2D cPlanche; uniform sampler2D cLueurs; uniform sampler2D mGrain; uniform vec3 cSoleilE; uniform vec3 cCielE; uniform vec3 cSolE; uniform vec3 cAstre; uniform float cTemps; uniform float cCreux; uniform float cGris; uniform vec3 cOeil;',
      'uniform highp sampler2D uHaut; uniform vec4 uGrille; uniform vec4 mZone; uniform float cOr; uniform float cSoir;', G_OR, 'varying vec4 vUv; varying vec4 vPh; varying vec4 vT; varying vec3 vRel; varying vec4 vCa;',
      'void main() {',
      '  vec2 k = vUv.xy, uv; vec3 d = normalize( vRel ), ciel = mCielDe( d ), c; float a;',
      '  if ( vPh.w < 2.5 ) {',
      /* les bourgeons gonflent et se défont : l’image se déforme de quelques points, lentement */
      '    #ifndef ECO',
      '    k += ( textureLod( mGrain, k * vec2( 0.9, 0.45 ) + vUv.zw + cTemps * vec2( 0.0011, - 0.0016 ), 1.5 ).ra - vec2( 0.42, 0.5 ) ) * vec2( 0.026, 0.052 );',
      '    #endif',
      /* jamais hors de sa case : la planche en serre seize côte à côte */
      '    uv = vCa.xy + clamp( k, vec2( 0.012, 0.024 ), vec2( 0.988, 0.976 ) ) * vCa.zw; vec4 q = texture2D( cPlanche, uv ); a = q.a; float flou = a, haut = 1.0 - k.y;',
      '    #ifndef ECO',
      /* le bord d’un cumulus se défait : un grain fin le ronge sur une dizaine de points, et le laisse à demi transparent par endroits */
      '    if ( vPh.w < 1.5 ) { flou = textureLod( cPlanche, uv, 3.2 ).a; vec4 g = texture2D( mGrain, k * vec2( 1.7, 0.85 ) + vUv.wz + cTemps * vec2( - 0.0009, 0.0012 ) ); float e = clamp( ( g.a - 0.5 ) * 1.3 + ( g.r - 0.45 ) * 0.7 + 0.5, 0.0, 1.0 ); a *= mix( 1.0, smoothstep( e * 0.74 - 0.08, e * 0.74 + 0.36, flou ), 0.86 ); }',
      '    #endif',
      /* un nuage qui naît, s’efface ou passe au-dessus de nous se troue et s’effiloche ; il ne devient jamais transparent d’un bloc */
      '    if ( vPh.w > 1.5 ) a *= vPh.z; else if ( vPh.z < 0.995 ) { float n = textureLod( mGrain, d.xz * ( 1.9 / ( abs( d.y ) + 0.30 ) ) + vUv.z, 1.5 ).a; n = clamp( ( n - 0.5 ) * 1.5 + 0.5, 0.0, 1.0 ); if ( vPh.w > 0.5 ) n = 1.0 - n; a *= smoothstep( n - 0.25, n + 0.25, vPh.z * 1.50 - 0.25 ); }',
      '    if ( a < 0.004 ) discard; vec2 l = texture2D( cLueurs, uv ).rg;',
      '    float mo = q.r / 2.2 * ( 0.93 + 0.14 * fract( vUv.z ) ), s = mo + ( ( q.g - 0.5 ) * vPh.x + ( q.b - 0.5 ) * vPh.y ) / 2.2, f = max( 0.0, dot( d, cAstre ) ); f *= f; f *= f; f *= f; f *= f;',
      '    s = 0.5 * ( s + sqrt( s * s + mo * mo * cCreux ) );',
      /* sous la lune : un large bord d’argent de son côté, le ventre gris sombre */
      '    if ( cGris > 0.0 ) { float co = smoothstep( - 0.7, 0.9, vT.w ), la = texture2D( cPlanche, uv, 2.8 ).r / 2.2; s = mix( s, s * ( 0.03 + 0.45 * co ) + la * ( 0.10 + 0.55 * l.r * co ), cGris ); l.g *= 1.0 - 0.6 * cGris; }',
      '    c = cSoleilE * ( s + 1.5 * f * f * a * ( 1.0 - flou ) * smoothstep( 0.10, 0.35, haut ) * smoothstep( - 0.35, 0.6, vT.w ) ) + cCielE * l.r + cSolE * l.g;',      // à contre-jour, le bord s’allume : en haut et du côté de l’astre, jamais sous la base
      '    if ( vPh.w > 1.5 ) c = ciel * mix( 1.0, 0.30 + 0.62 * l.r, pow( vT.g, 0.33 ) ); else { c *= 1.0 + cSoir * 0.5 * ( haut - 0.5 ); c = mix( c * vT.rgb + ciel * ( 1.0 - vT.rgb ), ciel * ( 0.86 + 0.28 * haut ), 0.30 * cSoir ); }',      // au crépuscule, le nuage se fond dans le ciel, le haut un peu plus clair que le ventre
      '  } else {',
      /* rideau de pluie : il n’a pas d’autre couleur que l’air qu’il épaissit ; il se fond dans les versants qu’il touche */
      '    vec3 p = vRel + cOeil; vec2 g = clamp( ( p.xz - mZone.xy ) / uGrille.z, vec2( 0.0 ), uGrille.xy ); a = texture2D( cPlanche, uv ).a * vPh.z * smoothstep( - 10.0, 90.0, p.y - texelFetch( uHaut, ivec2( g ), 0 ).r );',
      '    if ( a < 0.004 ) discard; c = ciel * mix( 1.0, 0.68, pow( vT.g, 0.4 ) );',
      '  }',
      '  c.g = max( c.g, 0.493 * ( c.r + c.b ) * ( 1.0 - 0.5 * cOr ) ); c = qOr( c, 0.12 ); gl_FragColor = vec4( c, a );',
      '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '  gl_FragColor.rgb *= gl_FragColor.a;', '}'].join('\n');
  }

  /* ================================================================== 4. nuanceur de la pluie */

  /*
   * Un seul appel pour tout ce qui est eau dans l’air. iA : trois hasards, puis la sorte (0 trait, 1 éclaboussure au sol, 2 sur la carrosserie, 3 embrun de roue, 4 goutte sur l’objectif) et un
   * hasard ; iB : place et instant de naissance ; iC : vitesse et taille. Position dans le carreau : x −1..1, y 0..1.
   */
  var PLUIE_V = [
    'attribute vec4 iA; attribute vec4 iB; attribute vec4 iC;',
    'uniform vec3 pOeil; uniform vec3 pAvant; uniform vec3 pDep; uniform vec3 pVit; uniform vec4 pEcran; uniform mat4 pCorps; uniform vec3 pLum; uniform vec3 pVent; uniform vec4 uPhares; uniform vec3 uPharesD; uniform vec3 uOeil; uniform float pForce;',
    'varying vec4 vK; varying vec3 vC;',
    'void main() {',
    '  float s = floor( iA.w ), h = fract( iA.w ), al = 0.0, x = position.x, y = position.y, a; vec3 C = vec3( 0.0, 0.0, - 1.0 ), lu = pLum; vec4 e = vec4( 2.0, 2.0, 2.0, 1.0 ); bool plat = false;',
    '  if ( s < 0.5 ) {',
    /* traits : trois volumes emboîtés, de 13, 26 et 52 m, portés en avant de l’œil : ce que l’on ne voit pas ne coûte rien */
    '    float ec = h < 0.40 ? 1.0 : h < 0.72 ? 2.0 : 4.0, c = 13.0 * ec; vec3 q = ( fract( iA.xyz + pDep / ec - pAvant * 0.36 ) - 0.5 ) * c; float R = length( q ), v = length( pVit ), D; q += pAvant * ( 0.36 * c ); D = length( q );',
    '    vec3 d = pVit / max( v, 0.01 ); q += d * ( min( v * 0.033, 1.9 ) * ( y - 0.5 ) ) + normalize( cross( q + 1e-4, d ) + 1e-5 ) * ( x * max( 0.0024, 1.0 * D / pEcran.y ) );',
    '    al = step( fract( h * 61.7 ), pForce ) * ( 1.0 - smoothstep( 0.36 * c, 0.5 * c, R ) ) * ( ec > 1.5 ? smoothstep( 1.6 * ec, 3.2 * ec, D ) : smoothstep( 0.8, 2.4, D ) ) * mix( 0.25, 0.12, smoothstep( 2.0, 26.0, D ) ); C = q;',
    '  } else if ( s < 2.5 ) {',
    /* couronne d’une goutte qui frappe la pierre ou la tôle : cinq à huit centimètres, un huitième de seconde */
    '    a = ( pEcran.z - iB.w ) / ( 0.12 + 0.05 * h );',
    '    if ( a > 0.0 && a < 1.0 ) {',
    '      vec3 P = ( s < 1.5 ? iB.xyz : ( pCorps * vec4( iB.xyz, 1.0 ) ).xyz ) - pOeil; float D = length( P ), r = iC.w * mix( 0.35, 1.0, sqrt( a ) ), R = max( r, 1.1 * D / pEcran.y ); vec3 di = normalize( vec3( - P.z, 0.0, P.x ) + 1e-5 );',
    '      C = P + di * ( x * R ) + vec3( 0.0, y * R * ( 0.40 + 3.2 * a * ( 1.0 - a ) ), 0.0 ); al = 0.46 * ( 1.0 - a * a ) * ( 1.0 - smoothstep( 4.5, 7.0, D ) ) * min( 1.0, r / R ) * iC.x; lu *= 1.30;',
    '    }',
    '  } else if ( s < 3.5 ) {',
    /* embrun arraché par une roue au sol mouillé : il freine, gonfle et s’efface */
    '    float t = pEcran.z - iB.w; a = t / ( 0.7 + 0.8 * h );',
    '    if ( a > 0.0 && a < 1.0 ) {',
    '      vec3 P = iB.xyz + iC.xyz * ( 0.40 * ( 1.0 - exp( - t / 0.40 ) ) ) + pVent * ( t * 0.5 ) - pOeil; float R = iC.w * mix( 0.5, 2.3, sqrt( a ) ), D = length( P );',
    '      C = P + vec3( viewMatrix[ 0 ][ 0 ], viewMatrix[ 1 ][ 0 ], viewMatrix[ 2 ][ 0 ] ) * ( x * R ) + vec3( viewMatrix[ 0 ][ 1 ], viewMatrix[ 1 ][ 1 ], viewMatrix[ 2 ][ 1 ] ) * ( ( y * 2.0 - 1.0 ) * R );',
    '      al = iA.x * ( 1.0 - a ) * ( 1.0 - a ) * smoothstep( 0.0, 0.10, a ) * smoothstep( 0.8, 2.0, D ); lu = mix( lu, vec3( dot( lu, vec3( 0.3, 0.5, 0.2 ) ) ), 0.6 ) * 1.12;',
    '    }',
    '  } else {',
    /* goutte sur l’objectif : elle se pose près d’un bord, attend, glisse par à-coups ; jamais au centre */
    '    float T = 9.0 + 8.0 * h, k = pEcran.z / T + iA.x * 7.0, n = floor( k ); a = k - n; vec2 g = fract( sin( vec2( n * 12.9898 + iA.y * 78.233, n * 39.346 + iA.z * 11.135 ) ) * 43758.5453 );',
    '    float r = 0.018 + 0.020 * fract( g.y * 9.0 ), f = smoothstep( 0.45, 0.62, a ) * 0.4 + smoothstep( 0.72, 0.98, a ) * 0.6; vec2 o = vec2( mix( 0.70, 0.97, fract( g.x * 2.0 ) ) * ( g.x < 0.5 ? - 1.0 : 1.0 ), mix( 0.92, - 0.25, g.y ) - f * 0.55 );',
    '    e = vec4( o + vec2( x * r / pEcran.x, ( y * 2.0 - 1.0 ) * r * ( 1.1 + 0.8 * f ) ), - 1.0, 1.0 ); plat = true; al = pEcran.w * 0.30 * smoothstep( 0.0, 0.02, a ) * ( 1.0 - smoothstep( 0.94, 1.0, a ) );',
    '  }',
    /* dans les phares, l’eau brille */
    '  if ( ! plat ) { if ( uPhares.w > 0.0 && s < 3.5 ) { vec3 q = C + uOeil - uPhares.xyz; float l = length( q ); lu += vec3( 1.0, 0.95, 0.86 ) * ( uPhares.w * 0.55 * smoothstep( 0.80, 0.97, dot( q / l, uPharesD ) ) / ( 1.0 + l * l * 0.02 ) ); }',
    '    if ( al > 0.002 ) e = projectionMatrix * vec4( mat3( viewMatrix ) * C, 1.0 ); }',
    '  gl_Position = al > 0.002 ? e : vec4( 2.0, 2.0, 2.0, 1.0 ); vK = vec4( x, y, iA.w, al ); vC = lu;',
    '}'].join('\n');
  var PLUIE_F = ['uniform sampler2D mGrain; varying vec4 vK; varying vec3 vC;',
    'void main() {',
    '  float s = floor( vK.z ), x = vK.x, y = vK.y, a, h = fract( vK.z ); vec3 c = vC; vec2 q = vec2( x, y * 2.0 - 1.0 );',
    '  if ( s < 0.5 ) a = ( 1.0 - x * x ) * smoothstep( 0.0, 0.3, y ) * ( 1.0 - smoothstep( 0.6, 1.0, y ) );',
    '  else if ( s < 2.5 ) { float w = abs( x ) - ( 0.40 + 0.46 * y ); a = ( 1.0 - smoothstep( 0.05, 0.24, abs( w ) ) ) * ( 1.0 - 0.7 * y ) * ( 0.55 + 0.45 * sin( y * 21.0 + h * 40.0 ) ) + ( 1.0 - smoothstep( 0.0, 0.30, y ) ) * ( 1.0 - x * x ) * 0.8; }',
    '  else if ( s < 3.5 ) { float r = dot( q, q ); a = exp( - 2.6 * r ) * ( 1.0 - smoothstep( 0.5, 1.0, r ) ) * ( 0.25 + 1.5 * textureLod( mGrain, q * 0.10 + h * vec2( 7.3, 3.1 ), 1.0 ).a ); }',
    '  else { float r = length( q ); a = ( 1.0 - smoothstep( 0.45, 1.0, r ) ) * ( 0.55 + 0.45 * smoothstep( 0.0, 0.6, r ) ); c *= mix( 1.35, 0.25, smoothstep( - 0.5, 0.6, q.y + 0.2 * q.x ) ); }',
    '  gl_FragColor = vec4( c, clamp( a * vK.w, 0.0, 1.0 ) );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '  gl_FragColor.rgb *= gl_FragColor.a;', '}'].join('\n');

  /* ================================================================== 5. le lointain : villages, arbres, versants */

  /*
   * Phrases du nuanceur commun des bâtiments, et ce qu’elles deviennent. Les murs ne bougent pas d’un centimètre (on s’y cogne). Un toit que la photo a pris pour une terrasse, sur une
   * petite maison, devient un toit de tuiles à deux ou quatre pentes ; les teintes varient d’une maison à l’autre ; l’avant-toit porte une ombre plus franche : c’est elle, avec les tuiles, qui
   * fait lire un village perché à deux kilomètres.
   */
  var BATI_V = [
    'vec3 base = vec3(iA.x, iA.z, iA.y) * .125;', 'if (toit < .5 && (style < 1.5 && l < 17. && H < 17. || style < 2.5 && H < 10.) && L * l < 420. && fract(gr * 53.3) < .95) toit = L > l * 1.25 && fract(gr * 17.9) < .66 ? 1. : 2.; vec3 base = vec3(iA.x, iA.z, iA.y) * .125;',
    /* le pignon reste dans le plan du mur ; c’est le toit qui déborde */
    'float estToit = step(3.5, aF), deb = estToit * step(.5, toit) * step(position.y, 1.5) * .45;', 'float estToit = step(3.5, aF), dbx = estToit * step(.5, toit) * (aF > 5.5 && toit < 1.5 ? 0. : .45), deb = dbx * step(position.y, 1.5); if (toit > 1.5) dbx = deb;',
    'vec3 q = vec3(position.x * L + sx * deb, haut, position.z * l + sz * deb);', 'vec3 q = vec3(position.x * L + sx * dbx, haut, position.z * l + sz * deb);',
    'vec3 mur = dLin(ENDUIT[int(pal)] * (.86 + .14 * h2));', 'vec3 mur = dLin((style < 1.5 ? CREPI[int(fract(gr * 71.3) * 15.99)] : ENDUIT[int(pal)] * vec3(.96, .93, .87)) * (.88 + .12 * h2));',
    'vC1.rgb = mix(tu, vec3(.52, .235, .125) * (.75 + .5 * h2) * mix(1., lu * 4., .45), .45); }',
    'vec3 ro = mix(mix(vec3(.330, .180, .112), vec3(.430, .275, .180), h3), vec3(.300, .235, .175), step(.76, fract(gr * 29.1)) * .8); vC1.rgb = mix(clamp(tu, vec3(.07), vec3(.36)), ro * (.78 + .44 * h2), style < 1.5 ? .84 : .66); }'
  ];
  /* ocre clair, blanc cassé, rose pâle, pierre : les crépis de l’arrière-pays niçois */
  var BATI_VC = 'const vec3 CREPI[16] = vec3[16](vec3(.86,.74,.54),vec3(.90,.86,.78),vec3(.87,.74,.65),vec3(.80,.75,.66),vec3(.89,.81,.65),vec3(.86,.73,.59),vec3(.89,.80,.73),vec3(.77,.72,.64),' +
    'vec3(.93,.90,.84),vec3(.85,.78,.63),vec3(.88,.74,.64),vec3(.82,.77,.69),vec3(.91,.85,.72),vec3(.81,.70,.55),vec3(.88,.83,.74),vec3(.86,.78,.68));';
  /*
   * Une façade de plus de quinze mètres se lit comme deux, trois maisons accolées : tranches de huit à quatorze mètres, chacune son crépi, ses étages décalés, sa tuile, un trait d’ombre entre elles. De loin
   * (un point de l’image vaut plus de dix centimètres), le pied des murs disparaît dans les lauriers et les oliviers : une maison ne sort plus d’une pelouse.
   */
  var BATI_F = [
    'vec2 cel = vec2(floor(x), floor(y));', ['float tl = lon, tr = 0., th = .5; if (st < 1.5 && lon > 15.) {',
      '    tl = lon / max(2., floor(lon / 10.5)); tr = floor(p.x / tl); th = dH(vec2(tr * 3.7 + 1.3, gr)); nb = max(1., floor(tl / pas)); bx = tl / nb; fx = f.x / bx; x = (p.x - tr * tl) / bx + tr * 31.; y += (fract(th * 7.3) - .5) * .5;',
      '  }', '  vec2 cel = vec2(floor(x), floor(y));'].join('\n'),
    'c *= .94 + .12 * dBruit(p * .23 + gr);', ['c *= .94 + .12 * dBruit(p * .23 + gr);',
      '  if (tl < lon) { float lx = min(p.x - tr * tl, tl - (p.x - tr * tl)), bo = step(tl * .5, p.x) * step(p.x, lon - tl * .5); c *= mix(vec3(.70, .62, .54), vec3(1.05, 1.02, .98), th); c *= 1. - .50 * bo * (1. - smoothstep(.08, .22 + f.x, lx)) * min(1., .32 / max(f.x, .16)); }'].join('\n'),
    'uniform vec3 dSolC; uniform vec3 dCiel; uniform float dFen;', 'uniform vec3 dSolC; uniform vec3 dSolDir; uniform vec3 dCiel; uniform float dFen;',
    'float wl = st < .5 ? .30 : .33, hl = st < .5 ? .44 : .60, yb', 'float wl = st < .5 ? .28 : .27, hl = st < .5 ? .42 : .52, yb',
    'c = mix(c, vC2, clamp(vol, 0., 1.));', 'c = mix(c, mix(vC2, c, .30), clamp(vol, 0., 1.));',
    'float part = dFen * (', 'float part = dFen * .55 * (',      // quelques fenêtres allumées, pas toutes ; et chaudes, pas blanches
    'totalEmissiveRadiance += bLum * 1.5;', 'totalEmissiveRadiance += bLum * vec3(.62, .43, .23) + diffuseColor.rgb * dSolC * (max(dSolDir.y, 0.) * .11);',      // une façade à l’ombre reçoit le sol ensoleillé
    'c *= .60 + .40 * smoothstep(-.5, 5.5, p.y);', ['c *= .78 + .22 * smoothstep(-.5, 3.5, p.y);',
      '  float loi = smoothstep(.09, .28, min(f.x, f.y)); if (loi > 0. && st < 2.6) {',
      '    float b2 = dBruit(p * vec2(.75, .9) + gr), hb = (dBruit(vec2(p.x * .19 + gr * 3.1, gr * 1.7)) * 1.75 - .50) * min(H * .62, 4.4) + b2 * 1.5 - .45, ha = loi * (1. - smoothstep(-.45, .45, p.y - hb));',
      '    fen *= 1. - ha; c = mix(c, vec3(.052, .066, .032) * (.55 + 1.1 * b2), ha);',
      '  }'].join('\n'),
    'if (vC1.a > .1 && st < 1.6) c *= 1. - .38 * smoothstep(1.1, .15, H - p.y) * step(p.y, H);', 'if (vC1.a > .1 && st < 2.6) c *= 1. - .58 * (1. - smoothstep(.20, 1.35, H - p.y)) * step(p.y, H);',
    'float aveugle = lon < 7. ? step(.4, fract(gr * 5.3)) : 0.;', 'float aveugle = lon < 7. && H < 8. ? step(.4, fract(gr * 5.3)) : 0.;',
    'vec3 verre = mix(vec3(.030, .042, .055), dCiel * .22, .5) * mix(1., .5 + h1, net);', 'vec3 verre = mix(vec3(.026, .032, .038), dCiel * .20, st < 1.5 ? .15 : .4) * mix(1., .5 + h1, net);',
    'c *= .90 + .12 * rang + .08 * col; c *= .84 + .32 * mix(', ['if (L > 15.) { float tl = L / max(2., floor(L / 10.5)), tr = floor(p.x / tl), lx = min(p.x - tr * tl, tl - (p.x - tr * tl)); c *= mix(vec3(.70, .70, .72), vec3(1.18, 1.10, 1.02), dH(vec2(tr * 5.3 + .7, gr))) * (1. - .40 * step(tl * .5, p.x) * step(p.x, L - tl * .5) * (1. - smoothstep(.10, .25 + f.x, lx)) * min(1., .35 / max(f.x, .16))); }',
      '    c *= .88 + .14 * rang + .10 * col; c *= .74 + .52 * mix('].join('\n'),
    'totalEmissiveRadiance += dCiel * bVerre * (.13 + .55 * pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.))', 'totalEmissiveRadiance += mix(vec3(dot(dCiel, vec3(.3, .6, .1))), dCiel, .45) * bVerre * (.022 + .40 * pow(1. - abs(dot(normalize(vViewPosition), normal)), 3.))'
  ];

  /*
   * Les arbres lointains du monde commun : à l’ombre et la nuit, ils ne recevaient presque rien du ciel (des points noirs sur un versant plus clair qu’eux) ; au soleil, d’un vert de jouet. À contre-jour, d’un
   * bleu nuit : la lumière du ciel s’y adoucit comme sur le sol, et le soleil, là où il donne (vJour.x), traverse un peu le feuillage du côté de l’ombre.
   */
  var ARBRES_F = [
    'diffuseColor.rgb = dLin(c.rgb / c.a) * vT; }', 'diffuseColor.rgb = dLin(c.rgb / c.a) * vT; diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .6, .1))), diffuseColor.rgb, .58) * vec3(1.02, .94, .80); }',
    '(dCiel * .42 + dTerre * .25 + dSolC * (.10', '((vec3(dot(dCiel, vec3(.3, .6, .1))) + dCiel) * vec3(.66, .63, .60) + dTerre * .60 + dSolC * vJour.x * (.25 - .15 * dot(vA, mat3(viewMatrix) * dSolDir)', '* (1. - .6 * dNuit); }', '* (1. + 1.5 * dNuit); }'
  ];
  /*
   * Les versants au-delà d’un kilomètre et demi. Le sol commun, fait pour l’avion, y perd son grain : vu de la piste, un tapis vert. Ici les cimes gardent leur relief et leur côté au soleil jusque
   * vers dix kilomètres, à une échelle qui tient dans un point de l’image ; les ravins, lus sur le relief, sont plus sombres et plus verts, les crêtes plus claires et plus sèches ; et le modelé du
   * soleil est entier (de l’avion, la photo portait déjà ses ombres). Deux lectures de plus au loin, aucune de près.
   */
  var SOL_V = ['varying float vHaut;', 'varying float vHaut; varying float vCreux;',
    /* sous le terrain fin, le relief commun est descendu de quelques dizaines de mètres (quad-decor.js, creerOurlet) : on les lui rend, sinon son bord passerait pour une crête */
    'void main() {', 'float entier( const in ivec2 p ) { float h = lire( p ); vec2 w = abs( vec2( p ) * uGrille.z + mZone.xy - QCENTRE ); return max( w.x, w.y ) < QDEMI && abs( h + 0.05 ) > 0.01 ? h + QBAS : h; }\nvoid main() {',
    '  vHaut = h;', '  vHaut = h; vCreux = 0.0; if ( distance( monde, cameraPosition ) > 1200.0 ) { int e = max( s, 4 ); vCreux = ( 0.25 * ( entier( p + ivec2( e, 0 ) ) + entier( p - ivec2( e, 0 ) ) + entier( p + ivec2( 0, e ) ) + entier( p - ivec2( 0, e ) ) ) - h ) / ( float( e ) * uGrille.z ); }'];
  var SOL_F = ['varying float vHaut;', 'varying float vHaut;\n#ifndef LOIN\nvarying float vCreux;\n#endif',
    '  return a2 * mix( vec3( 1.0 ), vec3( 1.10, 1.08, 0.66 ), veg ) * max( 0.18, 1.0 + mo );',
    ['#ifndef LOIN',
      '  float lo = smoothstep( 900.0, 2300.0, dist ) * ( 1.0 - smoothstep( 7000.0, 13000.0, dist ) ), sec = ( 1.0 - veg ) * ( 1.0 - 0.8 * urb ), mi = pres * smoothstep( 200.0, 800.0, dist ) * sec, t;',
      /* garrigue : des touffes sombres semées par plaques (dans les creux du même grain que les cimes : l’un n’efface pas l’autre), des pierres claires entre elles */
      '  if ( mi > 0.0 ) { t = ( 1.0 - smoothstep( 0.36, 0.60, g2.r ) ) * smoothstep( 0.34, 0.56, g2.a * 0.6 + g3.a * 0.4 ); mo += mi * ( 0.12 + ( g2.g - 0.52 ) * 1.1 - 0.62 * t ); a2 *= mix( vec3( 1.0 ), vec3( 0.84, 1.0, 0.76 ), mi * t ); }',
      '  if ( lo > 0.0 ) {',
      '    vec2 q = mat2( 0.829, 0.559, -0.559, 0.829 ) * xz / 640.0; vec4 f = texture2D( mGrain, q ); float cote = 0.0;',
      '#ifndef ECO',
      '    cote = f.r - texture2D( mGrain, q + mat2( 0.829, 0.559, -0.559, 0.829 ) * uLumDir.xz * ( 6.0 / 640.0 ) ).r;',
      '#endif',
      '    t = ( 1.0 - smoothstep( 0.36, 0.60, f.r ) ) * smoothstep( 0.34, 0.56, f.a * 0.6 + g3.a * 0.4 );',
      '    mo += lo * ( veg * ( ( f.r - 0.50 ) * 0.85 + cote * 1.5 ) + roche * ( f.g - 0.5 ) * 1.1 + sec * ( 0.10 + ( f.g - 0.52 ) * 0.9 - 0.52 * t + cote * 0.7 ) ); a2 *= mix( vec3( 1.0 ), vec3( 0.84, 1.0, 0.76 ), lo * sec * t );',
      '  }',
      /* autour des villages : des planches qui suivent les courbes de niveau, leur mur de pierre et leur ombre, des oliviers semés dessus ; le sol fonce au pied des maisons */
      '  float vil = smoothstep( 0.01, 0.16, bati ) * smoothstep( 150.0, 450.0, dist ) * ( 1.0 - smoothstep( 3500.0, 6500.0, dist ) ), pl = vHaut / 5.0 + ( g3.a - 0.5 ) * 1.5, lp = fwidth( pl );',
      '  if ( vil > 0.0 ) {',
      '    float k = fract( pl ), ol = texture2D( mGrain, mat2( 0.616, -0.788, 0.788, 0.616 ) * xz / 150.0 ).r; t = smoothstep( 0.50, 0.66, ol ) * ( 1.0 - 0.6 * veg );',
      '    mo += vil * smoothstep( 0.0, 0.05, 1.0 - ny ) * ( 1.0 - smoothstep( 0.14, 0.40, lp ) ) * smoothstep( 0.30, 0.60, g3.g ) * ( 0.24 * smoothstep( 0.35, 0.70, k ) * ( 1.0 - smoothstep( 0.72, 0.92, k ) ) - 0.17 * smoothstep( 0.70, 0.92, k ) * ( 1.0 - smoothstep( 0.92, 1.0, k ) ) );',
      '    a2 = mix( a2, a2 * vec3( 0.40, 0.47, 0.36 ), vil * t ); a2 *= 1.0 - 0.25 * smoothstep( 0.30, 0.85, bati );',
      '  }',
      '  float cr = clamp( vCreux * 5.0, - 1.0, 1.0 ) * smoothstep( 1200.0, 2400.0, dist );',
      '  a2 *= cr > 0.0 ? mix( vec3( 1.0 ), vec3( 0.52, 0.62, 0.50 ), cr ) : mix( vec3( 1.0 ), vec3( 1.42, 1.30, 1.16 ), - cr * ( 1.0 - 0.5 * veg ) );',
      '#endif',
      '  return a2 * mix( vec3( 1.0 ), mix( vec3( 1.10, 1.08, 0.66 ), vec3( 1.26, 1.07, 0.74 ), smoothstep( 700.0, 2200.0, dist ) ), veg ) * max( 0.18, 1.0 + mo );'].join('\n'),
    '    nl = mix( plat, nl, uModele );', '    nl = mix( plat, nl, mix( uModele, 1.0, 0.8 * smoothstep( 900.0, 2600.0, dist ) ) );',
    /* à l’ombre, un versant ne reçoit pas que le bleu du ciel : les pentes d’en face, au soleil, lui renvoient un peu de leur chaleur */
    '    vec3 E = uLumCoul * nl * lum * 1.12 + mix( uSolE, uCielE, 0.5 + 0.5 * N.y );',
    '    vec3 E = mix( uSolE, uCielE, 0.5 + 0.5 * N.y ); E = mix( E, dot( E, vec3( 0.3, 0.6, 0.1 ) ) * vec3( 1.06, 1.0, 0.90 ), 0.55 * smoothstep( 0.0, 400.0, dist ) ) + uLumCoul * nl * lum * 1.12;'];
  /* remplace des phrases d’un nuanceur ; rend null si l’une manque (il a changé : on n’y touche pas) */
  function phrases(src, l, quoi) {
    for (var k = 0; k < l.length; k += 2) { if (src.indexOf(l[k]) < 0) { if (root.console) root.console.warn('quad-ciel : ' + quoi + ', repère absent', l[k].slice(0, 60)); return null; } src = src.replace(l[k], function () { return l[k + 1]; }); }
    return src;
  }

  /* ================================================================== 6. fabrication */

  /* repère équatorial (x vers le point vernal, z vers le pôle) → galactique */
  var GALAXIE = [-0.0548755604, -0.8734370902, -0.4838350155, 0.4941094279, -0.4448296300, 0.7469822445, -0.8676661490, -0.1980763734, 0.4559837762];

  function creer(o) {
    var THREE = o.THREE || root.THREE, renderer = o.renderer, scene = o.scene, m = o.monde, S = o.sol || null, paquets = o.paquets, U = m.uniformes, GL = m.glsl;
    var Q = QUALITES[String(o.qualite || 'normale').replace('quad-', '')] || QUALITES.normale, V2 = THREE.Vector2, V3 = THREE.Vector3, V4 = THREE.Vector4;
    var C = {}, mort = false, jetables = [], temps = 0, impose = null, poids = 0, msMaj = 0, oeil = new V3(), tmp = [0, 0, 0], ici = { x: 0, z: 0 };
    function garder(x) { jetables.push(x); return x; }
    function uniformes(noms, plus, lut) { var u = {}, k; noms.forEach(function (n) { u[n] = U[n]; }); for (k in plus) u[k] = plus[k]; if (lut) u.mCielLut = { value: lut }; return u; }
    var U_AIR = ['mCielLut', 'mAzSoleil', 'mBrumeR', 'mBrumeA'];

    /* ---------------------------------------------------------------- passes sur la carte graphique, au chargement */
    var geoP = garder(new THREE.BufferGeometry()); geoP.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
    function passe(f, u, cible) {
      var sc = new THREE.Scene(), ca = new THREE.Camera(), a = new THREE.ShaderMaterial({ uniforms: u, vertexShader: PLEIN_V, fragmentShader: f, depthTest: false, depthWrite: false, blending: THREE.NoBlending, toneMapped: false }), t = new THREE.Mesh(geoP, a), rt = renderer.getRenderTarget(), ac = renderer.autoClear, om = renderer.shadowMap.autoUpdate;
      t.frustumCulled = false; sc.add(t); renderer.autoClear = false; renderer.shadowMap.autoUpdate = false; renderer.setRenderTarget(cible); renderer.render(sc, ca); renderer.setRenderTarget(rt); renderer.autoClear = ac; renderer.shadowMap.autoUpdate = om; a.dispose();
    }
    function feuille(img) { var t = new THREE.Texture(img); t.flipY = false; t.premultiplyAlpha = false; t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; }
    function cible(l, h, format, repete) {
      var r = garder(new THREE.WebGLRenderTarget(l, h, { format: format, type: THREE.UnsignedByteType, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: false, stencilBuffer: false }));
      if (repete) { r.texture.wrapS = r.texture.wrapT = THREE.RepeatWrapping; r.texture.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy()); }
      poids += l * h * (format === THREE.RGFormat ? 2 : 4) * 1.3333; return r;
    }

    /* ---------------------------------------------------------------- la table du ciel */
    var commun = U.mCielLut.value, air = Air(), lutD = new Uint16Array(NL * NL * 4), lutB = new Uint16Array(NL * NL * 4), tableDome = nappe(lutD), table = nappe(lutB);        // la même deux fois : celle du dôme et des nuages, et celle de la brume, qui connaît l’ombre des crêtes
    function nappe(d) { var t = garder(new THREE.DataTexture(d, NL, NL, THREE.RGBAFormat, THREE.HalfFloatType)); t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; poids += NL * NL * 8; return t; }
    function envoyer() { table.needsUpdate = tableDome.needsUpdate = true; }
    var demi = THREE.DataUtils.toHalfFloat, entier = THREE.DataUtils.fromHalfFloat, jour = new Float32Array(NL * NL * 3), ombre = new Float32Array(NL * NL * 3), lunaire = new Float32Array(NL * NL * 3);
    /*
     * Un autre ciel chaque jour, le même pour tous ceux qui jouent ensemble : la graine vient de la carte, de l’heure de la partie et de la date (jour universel), ou de l’option « graine ». Elle ne
     * change plus de toute la partie. ALEA : lit des cirrus, leur place, leur quantité, place des cumulus.
     */
    var graine = o.graine !== undefined ? o.graine >>> 0 : (function () { var j = Math.floor(Date.now() / 864e5), h = Math.round((m.heureActuelle || 12) * 4); return (Math.imul(j, 2654435) ^ Math.imul(h, 40503) ^ Math.imul(Math.round(S ? S.x0 : 0), 7919) ^ Math.imul(Math.round(S ? S.z0 : 0), 104729)) >>> 0; })();
    var ALEA = (function () { var t = hasard(graine), l = [], i; for (i = 0; i < 10; i++) l.push(t()); return l; })(), GI = ALEA[8] * 40000 | 0, GJ = ALEA[9] * 40000 | 0;
    function tir(i, j, n) { return tirage(i + GI, j + GJ, n); }
    var W = {}, E = { version: -1, sel: 9, y0: -1e9, signe: NaN, b: 5e-5, h: 1250, etape: 0, j: 0, c: 0, gain: 1, kj: 0, kn: 0 };
    var cHV = new V4(0, 0, 0, 0), cHS = new V4(0.3, 0.5, 0.3, 0.5), cHE = new V4(0.14, 0.22, 0.5, 0.5), cHD = new V4(), cHR = new V4(1, 0, 749, 0), cHautE = new V3(), cExt = new V3(), cNuit = new V4(), cLueur = new V3(), cVoie = new THREE.Matrix3();
    var brume0 = U.mBrumeR.value.clone(), vraiPlafond = 0, hauts = null, planche = null, lueurs = null, uHauts = { value: null }, uPlanche = { value: null }, uLueurs = { value: null };

    /* le temps qu’il fait, lu sur le monde commun */
    function lireMeteo() {
      var w = m.meteoActuelle, n = w.nuages, v = borne(w.visibilite, 500, 90000), i = impose || {}, p, j;
      W.nuages = n; W.base = w.base; W.pluie = w.pluie; W.visibilite = v; W.force = w.vent.force;
      W.lave = lisse(0.30, 0.55, w.humidite || 0) * (1 - lisse(0, 0.1, w.pluie)) * (1 - lisse(0.7, 0.9, n));                              // après la pluie : l’air est propre, la vallée fume un peu
      W.bA = Math.max(3.912 / (Math.max(v, 12000) * mel(1, 1.38, lisse(12000, 40000, v))) - 1.35e-5, 1.6e-5);
      W.brouillard = v < 11500 ? 1 - lisse(2500, 11000, v) : 0; W.voile = lisse(0.62, 1, n);
      p = 1 - lisse(0.66, 0.9, n); W.heure = mel(0.30, 1, lisse(9, 11, m.heureActuelle)) * (1 - 0.6 * lisse(18.7, 20.5, m.heureActuelle));      // les cumulus naissent quand le sol a chauffé
      j = mel(ALEA[6] < 0.33 ? 0 : mel(0.45, 1.75, (ALEA[6] - 0.33) / 0.67), mel(0.75, 1.15, ALEA[6]), lisse(0.25, 0.5, n));                         // un beau jour sur trois, pas un cirrus
      W.cirrus = i.cirrus !== undefined ? i.cirrus : (n > 0.01 ? Math.min(0.95, j * mel(0.42, 0.80, lisse(0.10, 0.55, n))) : 0) * p * (1 - 0.6 * W.lave) * (1 - W.brouillard);
      W.moutons = i.moutons !== undefined ? i.moutons : lisse(0.35, 0.56, n) * p * mel(0.78, 0.62, W.lave) * (1 - W.brouillard);
      W.laiteux = i.laiteux !== undefined ? i.laiteux : lisse(0.32, 0.56, n) * p * (1 - W.lave) * (1 - W.brouillard);
      W.plafond = i.plafond !== undefined ? i.plafond : lisse(0.62, 0.85, n) * (1 - 0.7 * W.brouillard);
      /* seuil des cumulus dans le bruit du monde commun : 5 % du ciel par beau temps, 12 % sous un voile, un tiers après la pluie */
      W.seuil = i.seuil !== undefined ? i.seuil : n < 0.03 ? 0.98 : n < 0.18 ? mel(0.86, 0.728, (n - 0.03) / 0.15) : n < 0.50 ? mel(0.728, 0.69, (n - 0.18) / 0.32) : mel(mel(0.69, 0.60, W.lave), 0.50, lisse(0.56, 0.85, n)); if (i.seuil === undefined && n < 0.55) W.seuil += 0.085 * (1 - W.heure);
    }
    function signature() { var w = m.meteoActuelle; return w.nuages * 3.1 + w.base * 0.00137 + w.visibilite * 0.0000713 + w.pluie * 7.7 + (w.humidite || 0) * 11.3 + w.vent.force * 0.0917 + w.vent.de * 0.00171 + (impose ? 1000 : 0); }

    /* le monde commun vient de refaire son ciel : on relit ce qu’il a posé, et on pose le nôtre par-dessus */
    function air0() {
      E.b = U.mBrumeA.value.x; E.h = 1 / U.mBrumeA.value.y;
    }
    /*
     * La brume des lointains. Plus bleue que la sienne : la poussière fine de l’air disperse le bleu un tiers de plus que le rouge. Un versant vert sombre passe au bleu, puis au bleu pâle, crête après
     * crête, sans que tout se noie dans le blanc.
     */
    function poserBrume() {
      var k = (1 - W.brouillard) * (1 - lisse(0, 0.25, W.pluie)), a = mel(0.80, 1.18, lisse(9, 13.5, m.heureActuelle)), b = E.b * (1 + 0.45 * W.pluie) * mel(1, mel(0.96 * a, 0.46, W.lave), k);      // le matin est clair, l’après-midi blanchit ; après la pluie, l’air est lavé
      U.mBrumeA.value.x = b; U.mBrumeA.value.y = 1 / mel(E.h * mel(1, 2, lisse(0.35, 0.65, W.brouillard)), mel(E.h, 900, W.lave), k);
      U.mBrumeR.value.set(BR[0] * 0.60, BR[1] * 0.95 + b * 0.06 * k, BR[2] * 0.85 + b * 0.30 * k);
    }
    function reglagesAir(lune) { return { y0: E.y0, sel: lune ? U.uLune.value.y : E.sel, bA: W.bA * mel(mel(0.85, 1.25, W.laiteux), 0.45, W.lave), hA: mel(mel(1250, 1700, W.laiteux), 800, W.lave), bF: W.lave * 5e-5, hF: 260 }; }
    var reglage1 = { y0: 0, tout: false };
    function copierVers(d, j) {
      var a = j * NL * 3, b = a + NL * 3, s = air.lut, t = air.omb, l; for (; a < b; a += 3) {
        d[a] = s[a]; d[a + 1] = s[a + 1]; d[a + 2] = s[a + 2]; if (d !== jour) continue; l = lum(t[a], t[a + 1], t[a + 2]);      // un voile d’air à l’ombre : gris-bleu
        ombre[a] = l + (t[a] - l) * 0.65; ombre[a + 1] = l + (t[a + 1] - l) * 0.65; ombre[a + 2] = l + (t[a + 2] - l) * 0.65;
      }
    }
    function hemisphere(d) {
      var j, i, s, y, w, u, k, e = 0; for (j = NBAS; j < NL - 1; j++) { s = (j - NBAS + 0.5) / NHAUT; y = s * s; for (i = 0; i < NL - 1; i++) { u = (i + 0.5) / (NL - 1); w = y * 2 * s / NHAUT * 4 / Math.sqrt(1 - u * u) / (NL - 1); k = (j * NL + i) * 3; e += lum(d[k], d[k + 1], d[k + 2]) * w; } } return e;
    }
    /* ce que le sol reçoit du ciel, d’après le monde commun, sans la lueur qu’il ajoute la nuit sous les nuages */
    function cielCommun() { var c = U.uCielE.value, v = m.nuit * lisse(0.3, 0.9, W.nuages) * (1 - 0.4 * W.brouillard); return Math.max(1e-5, lum(c.x - 0.052 * v, c.y - 0.040 * v, c.z - 0.030 * v)); }
    function gains() {
      var nuit = m.nuit, h = hemisphere(jour), tard = lisse(-0.05, -0.14, E.sel), l = borne(U.uLune.value.y * 1.8, 0, 1);
      E.kj = h > 1e-7 ? Math.min(400, cielCommun() / h) * (1 + 1.0 * W.laiteux) * (1 - 0.62 * nuit) * lisse(-0.16, -0.10, E.sel) : 0;
      h = tard > 0 ? hemisphere(lunaire) : 0; E.kn = h > 1e-9 ? tard * (0.0022 + 0.0085 * l) / h : 0; E.tard = tard;
    }
    /* une ligne de la table : jour, nuit, couvert, et un peu de développement photographique */
    function melanger(j) {
      var haut = j >= NBAS, s = haut ? (j - NBAS) / NHAUT : (NBAS - j) / NBAS, y = haut ? s * s : -s * s, yh = Math.max(y, 0), sel = E.sel, ro = Math.sqrt(1 - y * y), ce = Math.sqrt(1 - sel * sel), cd = commun.image.data;
      var sat = (mel(1.12, 1.27, lisse(0.05, 0.35, sel)) + 0.12 * W.lave) * (1 - 0.34 * lisse(0.01, -0.05, sel) * (1 - lisse(0.02, 0.30, y))), ve = mel(0.975, 1.035, lisse(0.04, 0.30, sel)), wl = W.laiteux * (0.86 - 0.30 * yh) * mel(0.50, 1, lisse(0.03, 0.32, sel)), g = lisse(0.05, 0.70, Math.max(W.voile, W.brouillard)), kj = E.kj, kn = E.kn, ta = E.tard, ob = (1 - 0.62 * m.nuit) * (1 + 0.95 * W.brouillard * (1 - m.nuit)), sg = mel(0.70, 0.36, W.brouillard), fl = ta * (0.0010 + 0.0014 * Math.exp(-7 * Math.abs(y))) * (1 - 0.5 * W.voile), i, a, b, u, q, l, r, v, c, x, k, o, e, d, n = (NL - 1);
      /* l’air qui nous sépare d’un versant est celui du bas : plus pâle et bien moins bleu que le ciel à la hauteur où ce versant se voit. Sa brume se lit au tiers de cette hauteur */
      var ba = haut ? 0.9 * lisse(0.06, 0.25, sel) * (1 - lisse(0.16, 0.42, y)) : 0, fb = NBAS + 0.59 * (j - NBAS), jb = fb | 0; fb -= jb;
      var bas = lisse(0.24, 0.12, sel) * lisse(-0.10, -0.03, sel), dore = lisse(0.20, 0.10, sel) * (1 - W.brouillard);
      for (i = 0; i < NL; i++) {
        e = crCache > 0 ? 0.80 * crCache * crPart[i] * lisse(0, 0.070, crete[i] - y) : 0; b = (j * NL + i) * 4;
        for (o = 0, d = lutD; ; o = e, d = lutB) {                // le ciel, puis la brume des versants
          a = (j * NL + i) * 3; r = jour[a]; v = jour[a + 1]; c = jour[a + 2]; if (o > 0) { r += (ombre[a] - r) * o; v += (ombre[a + 1] - v) * o; c += (ombre[a + 2] - c) * o; }
          if (ba > 0 && d === lutB) {                           // l’air du bas, à l’ombre lui aussi s’il y a une crête
            a = (jb * NL + i) * 3; k = a + NL * 3; x = jour[a] * (1 - fb) + jour[k] * fb; x += (ombre[a] * (1 - fb) + ombre[k] * fb - x) * o; r += (x - r) * ba;
            x = jour[a + 1] * (1 - fb) + jour[k + 1] * fb; x += (ombre[a + 1] * (1 - fb) + ombre[k + 1] * fb - x) * o; v += (x - v) * ba; x = jour[a + 2] * (1 - fb) + jour[k + 2] * fb; x += (ombre[a + 2] * (1 - fb) + ombre[k + 2] * fb - x) * o; c += (x - c) * ba;
          }
          r *= kj; v *= kj; c *= kj; l = lum(r, v, c); r = Math.max(0, l + (r - l) * sat); v = Math.max(0, l + (v - l) * sat) * ve; c = Math.max(0, l + (c - l) * sat);
          if (wl > 0) { x = l * 1.12; r += (x * 0.99 - r) * wl; v += (x * 1.02 - v) * wl; c += (x * 0.99 - c) * wl; }
          if (bas > 0 && d === lutB) {                          // soleil bas : au ras de l’horizon, l’air devant un versant n’est pas plus clair que le ciel quatre degrés plus haut ; et il tire un peu moins sur le vert
            a = (28 * NL + i) * 3; x = lum(jour[a], jour[a + 1], jour[a + 2]) * kj; k = haut && j < 28 && l > x ? 1 + (x / l - 1) * bas : 1; r *= k; v *= k * (1 - 0.10 * bas); c *= k * (1 - 0.05 * bas);
          }
          if (kn > 0) {                                         // la lune est à l’opposé du soleil : ses colonnes se lisent à l’envers ; ciel de nuit à demi décoloré
            u = i / n; u = Math.sqrt(Math.max(0, 1 - u * u)) * n; k = Math.min(n - 1, u | 0); u -= k; k = (j * NL + k) * 3;
            var lr = (lunaire[k] * (1 - u) + lunaire[k + 3] * u) * kn, lv = (lunaire[k + 1] * (1 - u) + lunaire[k + 4] * u) * kn, lb = (lunaire[k + 2] * (1 - u) + lunaire[k + 5] * u) * kn; l = lum(lr, lv, lb);
            r += l + (lr - l) * 0.55; v += l + (lv - l) * 0.55; c += l + (lb - l) * 0.55;
          }
          r += fl * 0.86; v += fl * 0.98; c += fl * 1.28; q = 1;
          if (!haut) {                                          // face au soleil bas, la brume proche ne noie pas tout, et elle est dorée ; dans le brouillard, si
            q = i / n; x = lisse(0.2, 1, y * sel + ro * ce * (1 - 2 * q * q)); q = 1 - 0.55 * (1 - o) * lisse(0.005, 0.10, -y) * x; k = x * (1 - o) * (1 - lisse(0.10, 0.32, sel)); l = lum(r, v, c); r = (r + (l - r) * 0.20 * k) * q; v = (v + (l - v) * 0.20 * k) * q * (1 - 0.04 * k); c = (c + (l - c) * 0.20 * k) * q;
          }
          if (g > 0) {                                          // couvert, brouillard : le gris du monde commun, un peu moins bleu
            l = ob / q; x = entier(cd[b]) * l; k = entier(cd[b + 1]) * l; u = entier(cd[b + 2]) * l; l = lum(x, k, u); x = l + (x - l) * sg; k = l + (k - l) * sg; u = l + (u - l) * sg; k += 0.85 * Math.max(0, (x + u) * 0.5 - k); r += (x - r) * g; v += (k - v) * g; c += (u - c) * g;
          }
          if (dore > 0 && c < 0.85 * r) { x = r * (0.72 + 0.50 * lisse(0.30, 0.85, c / r)); if (v > x) v += (x - v) * dore; }      // l’or du soir ne vire jamais au citron, ni dans le ciel ni devant les versants
          d[b] = demi(r); d[b + 1] = demi(v); d[b + 2] = demi(c); d[b + 3] = 15360; if (d === lutB) break; if (!(e > 0 || ba > 0 || bas > 0)) { lutB[b] = d[b]; lutB[b + 1] = d[b + 1]; lutB[b + 2] = d[b + 2]; lutB[b + 3] = 15360; break; }
        }
      }
    }
    /*
     * L’ombre des crêtes dans l’air. Soleil bas derrière une montagne : l’air qui nous en sépare est dans son ombre, il ne s’allume pas ; sinon une lueur jaune flotterait devant le versant. La ligne de
     * crête est relevée de part et d’autre du soleil, un rayon par image (la table du ciel est la même des deux côtés : on garde le plus bas) ; sous elle, la brume ne garde que la lumière du reste du ciel.
     */
    var CR = [0, 0.10, 0.25, 0.46, 0.75, 1.15, 1.70], NC = CR.length * 2 - 1, crVu = new Float32Array(NC), crDe = new Float32Array(CR.length), crete = new Float32Array(NL).fill(-1), crPart = new Float32Array(NL), crCase = new Uint8Array(NL), crFrac = new Float32Array(NL), crCache = 0, crK = 0, crX = 1e9, crZ = 1e9;
    (function () { for (var i = 0, a, k; i < NL; i++) { a = 2 * Math.asin(i / (NL - 1)); for (k = 0; k < CR.length - 2 && a > CR[k + 1]; k++); crCase[i] = k; crFrac[i] = borne((a - CR[k]) / (CR[k + 1] - CR[k]), 0, 1); crPart[i] = 1 - lisse(1.0, 1.70, a); } })();
    function leverCrete(i) {
      var L = U.uSoleil.value, a = Math.atan2(L.z, L.x) + (i & 1 ? 1 : -1) * CR[(i + 1) >> 1], x = Math.cos(a), z = Math.sin(a), d = 70, s = -0.05, n, h;
      for (n = 0; n < 16; n++, d *= 1.42) { h = (relief(oeil.x + x * d, oeil.z + z * d) - oeil.y - d * d / 12.72e6) / d; if (h > s) s = h; } crVu[i] = s / Math.sqrt(1 + s * s);
    }
    /* net : d’un coup ; sinon on s’en approche, tour après tour. Rend vrai s’il faut remélanger la table */
    function poserCrete(net) {
      var i, k, c, v, p = net ? 1 : 0.4, change = false;
      for (k = 0; k < CR.length; k++) crDe[k] = k ? Math.min(crVu[2 * k - 1], crVu[2 * k]) : crVu[0];
      c = lisse(-0.004, 0.030, crDe[0] - E.sel) * (1 - lisse(0.28, 0.42, E.sel)) * lisse(-0.07, -0.02, E.sel); v = c - crCache; if (Math.abs(v) > 0.03 || net) { if (v) change = true; crCache = Math.abs(v) < 0.05 ? c : crCache + v * p; }
      if (crCache > 0) for (i = 0; i < NL; i++) { k = crCase[i]; v = mel(crDe[k], crDe[k + 1], crFrac[i]) - 0.006 - crete[i]; if (Math.abs(v) > 0.004 || net) { change = true; crete[i] += v * p; } }
      return change;
    }
    function suivreCrete() {
      var dx = oeil.x - crX, dz = oeil.z - crZ, j; crX = oeil.x; crZ = oeil.z; if (E.sel < -0.08 || E.sel > 0.44 || W.voile > 0.95) return;
      if (dx * dx + dz * dz > 1600) { for (j = 0; j < NC; j++) leverCrete(j); crK = 0; if (poserCrete(true) && !E.etape) { for (j = 0; j < NL; j++) melanger(j); envoyer(); } return; }
      leverCrete(crK); if (++crK >= NC) { crK = 0; if (!E.etape && poserCrete(false)) { E.etape = 2; E.j = 0; } }
    }
    /*
     * Côté lune, la table n’a presque plus de colonnes : vingt degrés entre les deux premières. L’auréole de la lune y ferait une bande claire à bord droit : on la rabote ici, et le dôme la redessine, ronde.
     */
    function adoucirLune(j) {
      var o = j * NL * 3, k, a, b, c, d, x;
      for (k = 0; k < 3; k++) {                                 // colonnes lues par melanger : 0 ; 11,18 ; 15,72 ; 19,21
        a = lunaire[o + k]; b = lunaire[o + 33 + k] * 0.82 + lunaire[o + 36 + k] * 0.18; c = lunaire[o + 45 + k] * 0.28 + lunaire[o + 48 + k] * 0.72; d = lunaire[o + 57 + k] * 0.79 + lunaire[o + 60 + k] * 0.21;
        x = Math.min(b, c + 1.35 * Math.max(0, c - d)); if (b > 1e-9) { lunaire[o + 33 + k] *= x / b; lunaire[o + 36 + k] *= x / b; } lunaire[o + k] = Math.min(a, x + 1.35 * Math.max(0, x - c));
      }
    }
    /* tout le ciel d’un coup : au chargement, et quand l’heure ou le temps changent */
    function refaire() {
      var j; E.etape = 0;                                       // la lune d’abord : l’air reste réglé sur le soleil, pour avancerCiel
      if (E.sel < -0.05 && U.uLune.value.y > -0.05) { air.preparer(reglagesAir(true)); for (j = 0; j < NL; j++) { air.ligne(j); copierVers(lunaire, j); adoucirLune(j); } } else lunaire.fill(0);
      if (E.sel > -0.17) { air.preparer(reglagesAir(false)); for (j = 0; j < NL; j++) { air.ligne(j); copierVers(jour, j); } } else jour.fill(0);
      eclairer(); crCache = 0; for (j = 0; j < NC; j++) leverCrete(j); poserCrete(true); crK = 0; crX = oeil.x; crZ = oeil.z;
      gains(); for (j = 0; j < NL; j++) melanger(j); envoyer();
    }
    /* on a monté ou descendu de trente mètres : le ciel suit, un quart de ligne par image (un dixième de milliseconde) */
    function avancerCiel() {
      if (E.etape === 1) { air.ligne(E.j, E.c, E.c + 16); E.c += 16; if (E.c >= NL) { E.c = 0; copierVers(jour, E.j); if (++E.j >= NL) { E.j = 0; E.etape = 2; gains(); } } }
      else if (E.etape === 2) { melanger(E.j++); melanger(E.j++); if (E.j >= NL) { E.etape = 0; envoyer(); } }
    }
    /* lumières qui touchent les nuages, cirrus à huit kilomètres et cumulus à deux ; et tout ce qui ne change qu’avec l’heure */
    var ROSE = [1, 0.55, 0.45], uOr = { value: 0 }, uEcl = { value: 0 }, uSoir = { value: 0 }, cSoleilE = new V3(), cCielE = new V3(), cSolE = new V3(), cAz = new V2(), nuitDe = { a: 0 };
    function eclairer() {
      var L = U.uLumDir.value, a = U.uLumCoul.value, c = U.uCielE.value, s = U.uSolE.value, t = U.uTourne.value.elements, A = GALAXIE, k, r, g, v, jourLa = E.sel > -0.055, e, i, x;
      if (E.sel > -0.17) {
        air.soleil(9000, E.sel, tmp); g = tmp[1] > 1e-4 ? borne(U.uCimeS.value.y / (tmp[1] * E0[1]), 0.2, 60) : 1; E.gain = g;
        /* à dix kilomètres, le soleil se couche un degré plus tard, et la glace garde encore un peu de rose */
        air.soleil(10000, E.sel + 0.019 * lisse(0.03, -0.02, E.sel), tmp); x = 0.20 * lisse(0.02, -0.03, E.sel) * lisse(-0.0785, -0.0558, E.sel); for (k = 0; k < 3; k++) tmp[k] = Math.max(tmp[k], x * ROSE[k]); x = lum(tmp[0] * E0[0], tmp[1] * E0[1], tmp[2] * E0[2]); k = 0.85 - 0.45 * lisse(0.12, 0.4, E.sel); cHautE.set(x * 1.01 + (tmp[0] * E0[0] - x) * k, x + (tmp[1] * E0[1] - x) * k, x * 0.985 + (tmp[2] * E0[2] - x) * k).multiplyScalar(g * (1 - 0.5 * m.nuit));
        air.soleil(W.base + 500, E.sel, tmp);
      } else cHautE.set(0, 0, 0);
      if (jourLa) cSoleilE.set(tmp[0] * E0[0] * g, tmp[1] * E0[1] * g, tmp[2] * E0[2] * g).multiplyScalar((1 + 0.25 * lisse(0.12, 0.4, E.sel)) * (1 - 0.94 * W.voile) * (1 - W.laiteux * mel(0.62, 0.20, lisse(0.05, 0.45, E.sel)))); else { x = lum(a.x, a.y, a.z); cSoleilE.set(x + (a.x - x) * 0.45, x + (a.y - x) * 0.45, x + (a.z - x) * 0.45); }
      x = lum(a.x, a.y, a.z) * (jourLa ? 0 : 1); cHautE.x += 0.47 * x; cHautE.y += 0.49 * x; cHautE.z += 0.53 * x;
      x = lum(c.x, c.y, c.z); k = mel(0.10, 0.12, lisse(0.02, 0.4, E.sel)); cCielE.set(x + (c.x - x) * k, x + (c.y - x) * k, x + (c.z - x) * k).multiplyScalar((1 - 0.55 * m.nuit) / Math.PI);      // gris d’ombre, jamais lilas
      x = lum(s.x, s.y, s.z); k = mel(0.55, 0.15, W.voile); cSolE.set(x + (s.x - x) * k, x + (s.y - x) * k, x + (s.z - x) * k).multiplyScalar(1.5 * (1 + 0.30 * lisse(0.2, 0.5, E.sel)) / Math.PI);
      uOr.value = lisse(0.22, 0.05, E.sel) * lisse(-0.14, -0.05, E.sel) * (1 - 0.8 * W.voile); uEcl.value = lisse(-0.02, 0.03, E.sel) * (1 - W.voile) * (1 - 0.5 * W.laiteux); uSoir.value = lisse(0.02, -0.02, E.sel) * lisse(-0.17, -0.10, E.sel);
      k = Math.sqrt(L.x * L.x + L.z * L.z) || 1; cAz.set(L.x / k, L.z / k);
      r = W.bA * 1000 * Math.exp(-E.y0 / 1250) * 0.55; k = 8000 * (Math.exp(-E.y0 / 8000) - 0.34); cExt.set(BR[0] * k + r * 0.92, BR[1] * k + r, BR[2] * k * 0.9 + r * 1.1);
      k = 0.9 * lisse(0.03, -0.08, E.sel); x = 0.3 * cExt.x + 0.5 * cExt.y + 0.2 * cExt.z; cExt.set(mel(cExt.x, x, k), mel(cExt.y, x, k), mel(cExt.z, x, k)); uGris.value = k;      // astre couché : l’air qui nous sépare d’un nuage est dans l’ombre, il efface sans teinter
      for (r = 0, e = cVoie.elements; r < 3; r++) for (i = 0; i < 3; i++) e[i * 3 + r] = A[r * 3] * t[i] + A[r * 3 + 1] * t[6 + i] + A[r * 3 + 2] * t[3 + i];
      k = lisse(-0.06, -0.15, E.sel); r = 1 - W.brouillard;
      cNuit.set(m.nuit > 0.02 ? m.nuit : 0, 0.0016 * k * r * (1 - W.voile), 1.15 * m.nuit * lisse(-0.02, 0.05, U.uLune.value.y), 0.85 * lisse(-0.075, -0.16, E.sel) * r);
      cLueur.set(1.05, 0.62, 0.26).multiplyScalar(0.0110 * k * (1 - 0.6 * W.brouillard));
      x = Math.max(0, Math.asin(borne(L.y, -1, 1)) * 57.3); x = borne((x - 7) / 33, 0, 1); if (Math.abs(x - nuitDe.a) > 0.12 && planche) charger(x)['catch'](rien);      // la planche se recompose (l’image se relit) quand l’astre a bougé de quatre degrés
    }
    /*
     * Du crépuscule à l’aube, la lumière que le ciel commun jette au sol est d’un bleu d’encre (quatre fois moins de rouge que de bleu, deux fois moins en vrai) : les versants tournent au turquoise. On
     * la décolore, à éclat égal ; celle de la lune, un peu. Le monde récrit ces couleurs quand il veut (éclair compris) : on ne retouche que ce qu’il vient d’écrire.
     */
    var lampes = [[U.uCielE.value, 0.60], [U.uSolE.value, 0.60], [U.uLumCoul.value, 0.30], [m.lumiereCiel && m.lumiereCiel.color, 0.60], [m.lumiereCiel && m.lumiereCiel.groundColor, 0.60], [m.lumiereSoleil && m.lumiereSoleil.color, 0.30]].filter(function (a) { return a[0]; }).map(function (a) { return { v: a[0], k: a[1], c: a[0].isColor, r: 0, g: 0, b: 0, x: NaN, y: 0, z: 0 }; });
    function decolorer() {
      var n = lisse(-0.01, -0.07, U.uSoleil.value.y), i, a, v, x, y, z, l;
      for (i = 0; i < lampes.length; i++) {
        a = lampes[i]; v = a.v; x = a.c ? v.r : v.x; y = a.c ? v.g : v.y; z = a.c ? v.b : v.z; if (x === a.x && y === a.y && z === a.z) continue;
        a.r = x; a.g = y; a.b = z; l = lum(x, y, z); x += (l - x) * a.k * n; y += (l - y) * a.k * n; z += (l - z) * a.k * n; a.x = x; a.y = y; a.z = z; if (a.c) { v.r = x; v.g = y; v.b = z; } else { v.x = x; v.y = y; v.z = z; }
      }
    }
    function rendreLampes() { var i, a, v; for (i = 0; i < lampes.length; i++) { a = lampes[i]; v = a.v; if (a.x !== a.x) continue; if (a.c) { v.r = a.r; v.g = a.g; v.b = a.b; } else { v.x = a.r; v.y = a.g; v.z = a.b; } } }
    /*
     * La nuit, l’œil ne voit presque plus les couleurs, sauf là où il y a de la lumière : phares, fenêtres, feux ; et la photo est posée plus sombre, sauf dans le faisceau. Une ligne de plus dans la courbe de rendu du décor (quad-decor.js, TON), la nuit seulement et
     * avant la compilation des nuanceurs ; de jour, pas un caractère ne change. À rendre avant que le décor ne reprenne la sienne.
     */
    var TON = 'vec3 CustomToneMapping( vec3 color ) {', TON_DECOR = 'vec3 cTonDecor( vec3 color ) {', tonMis = '', tonNuit = 0;
    function eteindre(k, or) {
      var T = THREE.ShaderChunk, n = 'tonemapping_pars_fragment', t = T && T[n]; if (!t) return; k = Math.round(borne(k, 0, 1) * 20) / 20; or = Math.round(borne(or, 0, 1) * 20) / 20;
      if (tonMis && t.indexOf(tonMis) >= 0) t = t.replace(tonMis, '').replace(TON_DECOR, TON); tonMis = ''; tonNuit = 0;
      if ((k > 0 || or > 0) && t.indexOf(TON) >= 0 && t.indexOf(TON_DECOR) < 0) {
        tonNuit = k; tonMis = '\n' + (or > 0 ? '#ifndef QOR\n' + rond('cRond') + '\n#endif\n' : '') + TON + (or > 0 ? '\n#ifndef QOR\n color = mix( color, cRond( color, 0.0 ), ' + or.toFixed(2) + ' );\n#endif\n' : '') +
          (k > 0 ? ' float l = dot( color, vec3( 0.2126, 0.7152, 0.0722 ) ), w = 0.060 / ( max( l, 0.5 * max( color.r, max( color.g, color.b ) ) ) + 0.060 ); color = mix( color, l * vec3( 0.88, 0.99, 1.24 ), ' + (0.70 * k).toFixed(3) + ' * w ) * ( 1.0 - ' + (0.35 * k).toFixed(3) + ' * w * w );' : '') + ' return cTonDecor( color ); }';
        t = t.replace(TON, TON_DECOR) + tonMis;
      }
      T[n] = t;
    }
    /* couches hautes : ce que l’on en voit, leur échelle, le lit du vent */
    function reglerNappes() {
      var p = W.plafond > 0.5, v = m.vent && m.meteoActuelle.vent, a = ((v ? v.de : 280) + (p ? 0 : 4 + 40 * ALEA[4])) * Math.PI / 180, h = p ? Math.max(500, W.base - E.y0) : 8500, q = uHauts.value ? 1 : 0;
      vraiPlafond = p ? 1 : 0; cHR.set(-Math.sin(a), Math.cos(a), RT / h, 0); cHV.set(W.cirrus * q * (p ? 0 : 1), W.moutons * q * (p ? 0 : 1), W.plafond * q * 0.85, W.laiteux);
      cHS.set(mel(0.40, 0.14, W.cirrus), 0.62, 0.04, 0.80); if (p) cHE.set(h / 6400, h / 5200, h / 2600, h / 2300); else if (W.moutons > 0.02) cHE.set(0.128, 0.215, 0.88, 0.76); else cHE.set(0.128, 0.215, 0.047, 0.083);
    }
    /* un nouveau temps, une nouvelle heure */
    function changer(complet) {
      lireMeteo(); air0(); E.sel = U.uSoleil.value.y; E.y0 = Math.max(4, oeil.y || (S && S.base ? 400 : 100)); E.signe = signature(); reglerNappes();
      eteindre(lisse(-0.03, -0.14, E.sel), lisse(0.14, 0.06, E.sel) * lisse(-0.14, -0.05, E.sel) * (1 - 0.8 * W.voile)); if (complet) refaire(); poserBrume(); U.mNuagesB.value.x = W.seuil; semis.sale = true;
    }

    /* ---------------------------------------------------------------- dôme et étoiles : ceux du monde commun, revêtus autrement */
    var gMonde = scene.getObjectByName('monde'), dome = null, etoiles = null, avant = {}, matDome, matEtoiles, azimut;
    (function () {
      var i, c, l, n = 128, d = new Uint8Array(n * 4), F = new Float32Array(n), K = new Float32Array(n), x0 = 0, z0 = 0, k, dx, dz, r, a, s, w, max = 0;
      for (i = 0, l = gMonde ? gMonde.children : []; i < l.length; i++) { c = l[i]; if (c.isPoints && c.geometry.attributes.aEtoile) etoiles = c; else if (c.isMesh && c.renderOrder === 90 && c.material.uniforms && c.material.uniforms.uDisque) dome = c; }
      if (S) { x0 = (S.x0 + S.cote / 2) / 1000; z0 = (S.z0 + S.cote / 2) / 1000; }
      for (k = 0; k < VILLES.length; k += 3) {
        dx = VILLES[k] - x0; dz = VILLES[k + 1] - z0; r = Math.sqrt(dx * dx + dz * dz); a = Math.atan2(dz, dx); s = Math.max(0.10, Math.atan2(4 + 2.5 * Math.sqrt(VILLES[k + 2] / 100), r + 2)); w = Math.pow(VILLES[k + 2] / 100, 0.75) / (1 + r * r / 200) * Math.exp(-r / 75);
        for (i = 0; i < n; i++) { c = ((i + 0.5) / n * 2 - 1) * Math.PI - a; c -= Math.round(c / 6.283185) * 6.283185; c = w * Math.exp(-0.5 * c * c / (s * s)); F[i] += c; K[i] += c * borne(((r + 5) / 1.9 - 5) / 21, 0, 1); }
      }
      for (i = 0; i < n; i++) max = Math.max(max, F[i]);
      for (i = 0; i < n; i++) { d[i * 4] = Math.round(255 * F[i] / max); d[i * 4 + 1] = Math.round(255 * K[i] / Math.max(F[i], 1e-9)); d[i * 4 + 3] = 255; }
      azimut = garder(new THREE.DataTexture(d, n, 1, THREE.RGBAFormat, THREE.UnsignedByteType)); azimut.wrapS = THREE.RepeatWrapping; azimut.minFilter = azimut.magFilter = THREE.LinearFilter; azimut.needsUpdate = true;
      var u = { cHauts: uHauts, cHV: { value: cHV }, cHS: { value: cHS }, cHE: { value: cHE }, cHD: { value: cHD }, cHR: { value: cHR }, cHautE: { value: cHautE }, cExt: { value: cExt }, cNuit: { value: cNuit }, cLueur: { value: cLueur }, cVoie: { value: cVoie }, cAzimut: { value: azimut }, cOr: uOr, cEcl: uEcl };
      matDome = garder(new THREE.ShaderMaterial({ uniforms: uniformes(U_AIR.concat(['uSoleil', 'uLune', 'uDisque', 'uHaloS', 'uCielE', 'mGrain']), u, tableDome), vertexShader: DOME_V, fragmentShader: domeF(GL), depthWrite: false, side: THREE.DoubleSide, defines: Q.moitie ? { ECO: 1, QOR: 1 } : { QOR: 1 } }));
      matEtoiles = garder(new THREE.ShaderMaterial({ uniforms: uniformes(['uTailleP', 'uTourne', 'uTemps'], u), vertexShader: ETOILES_V, fragmentShader: ETOILES_F, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      if (dome) { avant.g = dome.geometry; avant.m = dome.material; dome.geometry = geoP; dome.material = matDome; } else if (root.console) root.console.warn('quad-ciel : dôme commun introuvable');
      if (etoiles) { avant.e = etoiles.material; etoiles.material = matEtoiles; }
    })();
    var glisse = { x: ALEA[5] * 90000, y: 0, z: 0, w: 0 }; U.mNuages.value.x += ALEA[5]; U.mNuages.value.y += ALEA[7];      // les taches d’ombre du sol partent d’ailleurs, elles aussi
    function deriver(dt) {
      var v = m.meteoActuelle.vent, f, h;
      if (vraiPlafond) {                                        // plafond : le vent d’en bas, et notre propre déplacement ; il file
        h = RT / cHR.z; f = (v.force * 1.4 + 3) * dt; glisse.x -= f; f = oeil.x * cHR.x + oeil.z * cHR.y; h = oeil.z * cHR.x - oeil.x * cHR.y;
        cHD.set(part((f + glisse.x) / 6400), part(h / 5200), part((f + glisse.x * 1.55) / 2600), part((h + glisse.x * 0.12) / 2300));
      } else { glisse.y -= dt * 0.00052; glisse.z -= dt * 0.0014; cHD.set(part(glisse.y + ALEA[0]), ALEA[1], part(glisse.z + ALEA[2]), part(ALEA[3] + glisse.z * 0.2)); }
    }

    /* ---------------------------------------------------------------- les cumulus : où ils sont */
    var PM = 160, NG = 2 * Math.ceil(22500 / PM), NK = 900, champ = new Float32Array(NG * NG), cand = new Float32Array(NK * 4), rang = new Int32Array(NK), pris = new Uint8Array(NK), nc = 0;
    var MAXN = Q.panneaux, LAMB = Q.moitie ? 7 : 12, RID = Q.moitie ? 5 : 9, NT = MAXN + LAMB + RID, aP = new Float32Array(NT * 4), aT = new Float32Array(NT * 4), aR = new Float32Array(NT * 4), vise = new Float32Array(NT), cle = new Float64Array(NT), lar = new Float32Array(NT);
    var semis = { sale: true, etape: 0, j: 0, i0: 0, j0: 0, x: 1e9, z: 1e9, n: 0, vagues: false }, derive = { x: 0, z: 0, ax: null, az: 0 }, gr = null, gr2 = null, gn = 0;
    function lireGrain() {
      var g = U.mGrain.value, im = g && g.image, d = im && im.data, i, j, n; if (!d || !im.width) return false;
      gn = im.width; n = gn >> 1; gr = new Uint8Array(gn * gn); gr2 = new Uint8Array(n * n); for (i = 0; i < gn * gn; i++) gr[i] = d[i * 4 + 3];
      for (j = 0; j < n; j++) for (i = 0; i < n; i++) gr2[j * n + i] = (gr[(j * 2) * gn + i * 2] + gr[(j * 2) * gn + i * 2 + 1] + gr[(j * 2 + 1) * gn + i * 2] + gr[(j * 2 + 1) * gn + i * 2 + 1] + 2) >> 2;
      return true;
    }
    function lireG(t, n, x, y) {
      x = part(x) * n - 0.5; y = part(y) * n - 0.5; var a = Math.floor(x), b = Math.floor(y), k = n - 1, c = (a + 1) & k, e = ((b + 1) & k) * n; x -= a; y -= b; a &= k; b = (b & k) * n;
      return ((t[b + a] * (1 - x) + t[b + c] * x) * (1 - y) + (t[e + a] * (1 - x) + t[e + c] * x) * y) / 255;
    }
    /* même formule que l’ombre au sol (mOmbreNuages) */
    function densite(x, z) { var k = U.mNuages.value.z; x *= k; z *= k; return lireG(gr, gn, x, z) * 0.72 + lireG(gr2, gn >> 1, x * 3.7 + 0.31, z * 3.7 + 0.31) * 0.28; }
    var solMoyen = S && S.base ? S.base(S.x0 + S.cote / 2, S.z0 + S.cote / 2) : 300;
    /* une étape de plus ; rend faux quand tout est posé */
    function semer() {
      var j = semis.j, i, k, a, b, d, s;
      if (semis.etape === 1) {                                  // taches d’ombre : dedans ou dehors
        s = W.seuil + 0.030; k = j * NG; for (i = 0; i < NG; i++) champ[k + i] = densite((semis.i0 + i + 0.5) * PM, (semis.j0 + j + 0.5) * PM) > s ? 1e3 : 0;
        if (++semis.j >= NG) { semis.j = 1; semis.etape = 2; } return true;
      }
      if (semis.etape === 2 || semis.etape === 3) {              // distance au bord de la tache, en deux balayages
        k = j * NG; if (semis.etape === 2) for (i = 1; i < NG - 1; i++) { d = champ[k + i]; if (d) champ[k + i] = Math.min(d, champ[k + i - 1] + 1, champ[k + i - NG] + 1, champ[k + i - NG - 1] + 1.414, champ[k + i - NG + 1] + 1.414); }
        else for (i = NG - 2; i > 0; i--) { d = champ[k + i]; if (d) champ[k + i] = Math.min(d, champ[k + i + 1] + 1, champ[k + i + NG] + 1, champ[k + i + NG + 1] + 1.414, champ[k + i + NG - 1] + 1.414); }
        if (semis.etape === 2) { if (++semis.j >= NG - 1) semis.etape = 3, semis.j = NG - 2; } else if (--semis.j < 1) { semis.etape = 4; semis.j = 2; nc = 0; } return true;
      }
      if (semis.etape === 4) {                                  // le cœur de chaque tache
        k = j * NG; for (i = 2; i < NG - 2; i++) {
          d = champ[k + i]; if (d < 1 || nc >= NK) continue; b = false;
          for (a = 0; a < 8 && !b; a++) { s = champ[k + i + VX[a] + VY[a] * NG]; if (s > d || s === d && a > 3) b = true; }
          if (!b) { cand[nc * 4] = semis.i0 + i; cand[nc * 4 + 1] = semis.j0 + j; cand[nc * 4 + 2] = (d - 0.5) * PM; nc++; }
        }
        if (++semis.j >= NG - 2) semis.etape = 5; return true;
      }
      return poser();
    }
    var VX = [1, -1, 0, 1, -1, 0, 1, -1], VY = [0, -1, -1, -1, 0, 1, 1, 1], tri = new Float64Array(NK);
    /* rang : les n premiers, du plus grand au plus petit dans une colonne ; tri de la machine, sur des nombres qui portent leur numéro */
    function trier(n, colonne) {
      var i, k; for (i = 0; i < n; i++) tri[i] = rang[i] - Math.round(cand[rang[i] * 4 + colonne] * 1e5) * 1024; (n < NK ? tri.subarray(0, n) : tri).sort();
      for (i = 0; i < n; i++) { k = tri[i]; rang[i] = k - Math.floor(k / 1024) * 1024; }
    }
    /* au-delà de vingt kilomètres, plus d’ombre à accorder : un damier de petits nuages, plus serrés sur les reliefs. Une ligne à chaque appel */
    var PLO = 4600, NLO = 10, loin = new Float32Array(Q.loin * 4);
    function chercherLoin() {
      var i, j = semis.j++ + Math.round((oeil.z + derive.z) / PLO), i0 = Math.round((oeil.x + derive.x) / PLO), x, z, d, p = U.mNuages.value.w > 0.02 ? 0.13 * W.heure * mel(1, 1.7, lisse(0.2, 0.55, W.nuages)) : 0, h, a, b;
      for (i = i0 - NLO; i <= i0 + NLO && pose.l < Q.loin; i++) {
        h = tir(i, j, 20); if (h > p * 1.6) continue; x = (i + 0.15 + 0.7 * tir(i, j, 21)) * PLO - derive.x; z = (j + 0.15 + 0.7 * tir(i, j, 22)) * PLO - derive.z; d = Math.sqrt((x - oeil.x) * (x - oeil.x) + (z - oeil.z) * (z - oeil.z));
        if (d < 19500 || d > 41000 || h > p * mel(0.55, 1.6, lisse(50, 900, m.hauteur ? m.hauteur(x, z) : 300))) continue;
        for (a = pose.l++; a > 0 && loin[(a - 1) * 4 + 2] < d; a--) for (b = 0; b < 4; b++) loin[a * 4 + b] = loin[(a - 1) * 4 + b];
        h = tir(i, j, 23); loin[a * 4] = i; loin[a * 4 + 1] = j; loin[a * 4 + 2] = d; loin[a * 4 + 3] = 850 + 2000 * h * h;
      }
      if (semis.j > NLO) { semis.etape = 9; semis.j = 0; }
    }
    /* cette case sert-elle déjà à moins de six kilomètres d’ici ? */
    function prise(c, x, z, n) { for (var i = 0; i < n; i++) if (bT[i * 4] === Math.fround(c[0] / PL) && bT[i * 4 + 1] === Math.fround(c[1] / PH) && (bP[i * 4] - x) * (bP[i * 4] - x) + (bP[i * 4 + 2] - z) * (bP[i * 4 + 2] - z) < 3.6e7) return true; return false; }
    function choisir(l, h, x, z) { var n = l.length, a = h * n | 0, k; for (k = 0; k < n; k++) if (!prise(l[(a + k) % n], x, z, pose.n)) return l[(a + k) % n]; return l[a]; }
    /*
     * Un nuage : deux à cinq bourgeons (un à trois au loin), de tailles et de formes différentes, rangés à peu près dans le lit du vent sur une même base plate, et parfois un débris à l’écart. Chacun est à
     * sa vraie place : quand on roule, ils glissent les uns devant les autres. Déjà là, le nuage garde sa taille et ses formes. gx, gz : sa maille ; w : sa largeur ; d : sa distance.
     */
    var MORC = new Float32Array(7 * 8), ordre = [0, 1, 2, 3, 4, 5, 6];
    function assembler(cl, gx, gz, x, z, w, d, eloigne) {
      var t = tir(gx, gz, 2), j = deja(cl), cx = (x - derive.x - oeil.x) / d, cz = (z - derive.z - oeil.z) / d, r, n, k, a, b, u, v, l, h, cote, plat, c, q, pr; if (j >= 0) w = lar[j];
      r = W.base + 70 * (tir(gx, gz, 4) - 0.5); r = Math.max(r, Math.min(relief(x - derive.x, z - derive.z) + 260, W.base + 900));
      n = eloigne ? 1 + (t * 2.6 | 0) : w < 1000 ? 1 + (t * 2.4 | 0) : 2 + (t * 3.99 | 0); plat = mel(0.58, 1, tir(gx, gz, 10)) * mel(0.92, 1.12, lisse(0.3, 0.6, W.nuages)); cote = tir(gx, gz, 11) < 0.5 ? -1 : 1;
      a = m.meteoActuelle.vent.de * Math.PI / 180 + (tir(gx, gz, 9) - 0.5) * 1.9; b = Math.cos(a); a = Math.sin(a); pr = mel(0.6, 0.94, lisse(0.22, 0.42, (r - oeil.y) / d));
      for (k = 0; k <= n && k < 7; k++) {                       // place le long du vent, en travers, largeur, tassement
        h = tir(gx, gz, 30 + k); t = tir(gx, gz, 40 + k); v = tir(gx, gz, 50 + k); q = k * 8;
        if (k === n) { if (n < 2 || h > 0.35) break; u = cote * (0.58 + 0.22 * t); l = 0.16 + 0.12 * v; v = 0.5; MORC[q + 4] = 0.72; }
        else if (k) { u = (k & 1 ? cote : -cote) * (0.17 + 0.13 * t + 0.07 * (k >> 1)); l = 0.42 + 0.32 * h; MORC[q + 4] = 1; } else { u = 0; l = n > 1 ? 0.56 + 0.24 * h : 1; MORC[q + 4] = 1; }
        v = k ? (v - 0.5) * 0.22 : 0; t = a * u - b * v; h = -b * u - a * v; u = pr * (t * cx + h * cz); MORC[q] = x + (t - u * cx) * w; MORC[q + 1] = z + (h - u * cz) * w;      // plutôt en largeur qu’en profondeur : vus d’en bas, ils se sépareraient et la base pencherait
         MORC[q + 2] = l * w; MORC[q + 3] = plat * (k ? 0.80 + 0.35 * t : 1); MORC[q + 5] = k;
        u = MORC[q] - derive.x - oeil.x; v = MORC[q + 1] - derive.z - oeil.z; MORC[q + 6] = u * u + v * v;
      }
      n = k; for (k = 0; k < n; k++) { c = k; for (b = k; b > 0 && MORC[ordre[b - 1] * 8 + 6] < MORC[c * 8 + 6]; b--) ordre[b] = ordre[b - 1]; ordre[b] = c; }      // du plus loin au plus près
      for (b = 0; b < n && pose.n < MAXN; b++) {
        k = ordre[b]; q = k * 8; l = MORC[q + 2]; h = tir(gx, gz, 60 + k); u = tir(gx, gz, 70 + k); a = pose.n; j = deja(cl + k);
        c = !k && l > 1000 && l / d > 0.09 ? CASES.grands : MORC[q + 4] < 1 || (k > 1 || l < 500) && h < 0.6 ? CASES.petits : CASES.moyens; c = choisir(c, u, MORC[q], MORC[q + 1]);
        vient[a] = j; cleB[a] = cl + k; larB[a] = w; ecrire(a, MORC[q], r + (h - 0.5) * 24, MORC[q + 1], l, c, 0, MORC[q + 4], u, (h * 7 % 1 < 0.5 ? -1 : 1) * Math.min(1.25, MORC[q + 3])); if (j >= 0) for (h = 0; h < 4; h++) { bT[a * 4 + h] = aT[j * 4 + h]; bP[a * 4 + h] = aP[j * 4 + h]; } pose.n++;
      }
      if (W.nuages > 0.35 && d < (r - oeil.y) * 1.75 && pose.n < MAXN) { a = pose.n++; vient[a] = deja(cl + 7); cleB[a] = cl + 7; larB[a] = w; ecrire(a, x, r + w * 0.05, z, w, CASES.dessous[0], 1, 1, tir(gx, gz, 2), cote); }
    }
    var pose = { dx: 0, dz: 0, n: 0, c: 0, l: 0 }, bP = new Float32Array(NT * 4), bT = new Float32Array(NT * 4), bR = new Float32Array(NT * 4), viseB = new Float32Array(NT), cleB = new Float64Array(NT), larB = new Float32Array(NT), vient = new Int16Array(NT);
    function ecrire(n, x, y, z, l, c, sorte, op, h, sens) {
      bP[n * 4] = x; bP[n * 4 + 1] = y; bP[n * 4 + 2] = z; bP[n * 4 + 3] = l / c[4]; bT[n * 4] = c[0] / PL; bT[n * 4 + 1] = c[1] / PH; bT[n * 4 + 2] = c[2] / PL; bT[n * 4 + 3] = c[3] / PH; bR[n * 4] = sorte; bR[n * 4 + 2] = h; bR[n * 4 + 3] = sens; viseB[n] = op;
    }
    /* le relief à un mètre dans la carte : le sol fin, si loin des roues, fabriquerait un bloc à chaque question */
    function relief(x, z) { return S && S.base && S.dedans && S.dedans(x, z, 1) ? S.base(x, z) : m.hauteur ? m.hauteur(x, z) : 0; }
    function deja(c) { for (var j = 0; j < semis.n; j++) if (cle[j] === c) return j; return -1; }
    /*
     * Un nuage au-dessus de chaque tache, décalé vers le soleil ; au loin, moins nombreux et plus larges : la perspective d’un vrai ciel les serre au-dessus des crêtes. Un peu à chaque image : ce travail
     * revient tous les deux kilomètres et demi, trop rarement pour que le navigateur le compile. Rend faux quand les nouveaux nuages sont montrés.
     */
    function poser() {
      var i, j, a, b, r, x, z, d, w, c, t, s, q, L;
      if (semis.etape === 5) {                                  // du plus grand au plus petit
        L = U.uLumDir.value; a = Math.max(400, W.base - solMoyen); b = Math.max(L.y, 0.30); pose.dx = L.x / b * a; pose.dz = L.z / b * a; pose.n = pose.c = 0;
        for (i = 0; i < nc; i++) { rang[i] = i; pris[i] = 1; } trier(nc, 2); semis.etape = 6; semis.j = 0; return true;
      }
      if (semis.etape === 6) {                                  // deux nuages ne se touchent pas : le plus grand reste
        for (q = 0; semis.j < nc && q < 400; semis.j++) {
          a = rang[semis.j]; q++; if (!pris[a]) continue; q += nc - semis.j;
          for (j = semis.j + 1; j < nc; j++) { b = rang[j]; if (!pris[b]) continue; x = (cand[a * 4] - cand[b * 4]) * PM; z = (cand[a * 4 + 1] - cand[b * 4 + 1]) * PM; r = 0.95 * (cand[a * 4 + 2] + cand[b * 4 + 2]) + 180; if (x * x + z * z < r * r) pris[b] = 0; }
        }
        if (semis.j >= nc) { semis.etape = 7; semis.j = 0; } return true;
      }
      if (semis.etape === 7) {                                  // ce que chacun pèse à l’image ; sur les reliefs, davantage
        t = mel(820, 520, lisse(0.2, 0.55, W.nuages));
        for (q = 0; semis.j < nc && q < 5; semis.j++) {
          a = rang[semis.j]; if (!pris[a]) continue; q++; x = cand[a * 4] * PM + pose.dx - derive.x - oeil.x; z = cand[a * 4 + 1] * PM + pose.dz - derive.z - oeil.z; d = Math.sqrt(x * x + z * z);
          w = 3.3 * cand[a * 4 + 2] * (0.75 + 0.60 * tir(cand[a * 4], cand[a * 4 + 1], 1)) * (1 + 0.35 * lisse(5500, 13000, d));
          cand[a * 4 + 3] = U.mNuages.value.w > 0.02 && d < 21000 && w > t && (W.nuages > 0.35 || d > (W.base - oeil.y) * (deja((cand[a * 4] * 65536 + cand[a * 4 + 1]) * 8) < 0 ? 1.65 : 1.15)) ? w / Math.max(d, 2600) * mel(0.5, 1.2, lisse(solMoyen - 250, solMoyen + 550, relief(x + oeil.x, z + oeil.z))) : 0; cand[a * 4 + 2] = w; rang[pose.c++] = a;
        }
        if (semis.j < nc) return true;
        /* les plus marquants, puis du plus loin au plus près : ils se recouvrent dans l’ordre */
        c = pose.c; trier(c, 3); a = Math.min(c, Math.round(Q.cumulus * mel(0.60, 1, lisse(0.20, 0.55, W.nuages) * mel(0.35, 1, W.lave)))); s = c > a ? cand[rang[a] * 4 + 3] : 0; c = 0;
        for (i = 0; i < a; i++) { b = rang[i]; if (cand[b * 4 + 3] <= s) continue; x = cand[b * 4] * PM + pose.dx - derive.x - oeil.x; z = cand[b * 4 + 1] * PM + pose.dz - derive.z - oeil.z; cand[b * 4 + 3] = Math.sqrt(x * x + z * z); rang[c++] = b; }
        trier(c, 3); pose.c = c; pose.l = 0; semis.etape = 8; semis.j = -NLO; return true;
      }
      if (semis.etape === 8) { chercherLoin(); return true; }
      if (semis.j < pose.l) {                                   // les petits cumulus de l’horizon, du plus loin au plus près
        q = semis.j++ * 4; assembler(-(1e6 + (loin[q] + 512) * 1024 + loin[q + 1] + 512) * 8, loin[q], loin[q + 1], (loin[q] + 0.15 + 0.7 * tir(loin[q], loin[q + 1], 21)) * PLO, (loin[q + 1] + 0.15 + 0.7 * tir(loin[q], loin[q + 1], 22)) * PLO, loin[q + 3], loin[q + 2], true); return true;
      }
      if (semis.j < pose.l + pose.c) {
        a = rang[semis.j++ - pose.l]; x = cand[a * 4]; z = cand[a * 4 + 1]; assembler((x * 65536 + z) * 8, x, z, x * PM + pose.dx, z * PM + pose.dz, cand[a * 4 + 2], cand[a * 4 + 3], false); return true;
      }
      montrer(); semis.etape = 0; return false;
    }
    function montrer() {
      var n = pose.n, i, a, b, c, t, s; for (i = 0; i < n; i++) bR[i * 4 + 1] = vient[i] >= 0 ? aR[vient[i] * 4 + 1] : temps < 1 || semis.vagues ? viseB[i] : 0;
      /* ceux qui sortent de la liste s’effacent d’abord, derrière les autres */
      if (temps > 1 && !semis.vagues) for (i = semis.n - 1; i >= 0 && n < MAXN; i--) {
        if (aR[i * 4 + 1] < 0.02) continue; for (a = 0; a < n && cleB[a] !== cle[i]; a++) { /* suivant */ } if (a < n) continue;
        bP.copyWithin(4, 0, n * 4); bT.copyWithin(4, 0, n * 4); bR.copyWithin(4, 0, n * 4); viseB.copyWithin(1, 0, n); cleB.copyWithin(1, 0, n); larB.copyWithin(1, 0, n); n++;
        for (a = 0; a < 4; a++) { bP[a] = aP[i * 4 + a]; bT[a] = aT[i * 4 + a]; bR[a] = aR[i * 4 + a]; } viseB[0] = 0; cleB[0] = cle[i]; larB[0] = lar[i];
      }
      semis.n = n; semis.vagues = false;
      /* lambeaux sous le plafond, rideaux de pluie : des places fixes dans un damier de douze kilomètres qui se referme autour de nous */
      a = W.plafond * (0.35 + 0.65 * lisse(0, 0.3, W.pluie)); b = lisse(0.05, 0.5, W.pluie);
      if (a > 0.02) for (i = 0; i < RID + LAMB; i++) {
        t = tirage(i, 7, 5); s = t < 0.5 ? -1 : 1;
        if (i < RID) ecrire(n, tirage(i, 7, 6), W.base + 60, (i + 0.5) / RID, 1500 + 1700 * tirage(i, 7, 8), CASES.rideau[0], 3, (0.45 + 0.35 * t) * b, t, s); else { c = 800 + 1500 * tirage(i, 7, 8); ecrire(n, tirage(i, 7, 6), W.base - 120 - (W.base - solMoyen) * 0.40 * tirage(i, 7, 9), part((i + 0.5) * 0.618), c, CASES.lambeaux[i & 1], 2, 0.80 * a, t, s); }
        bR[n * 4 + 1] = viseB[n]; cleB[n] = -1 - i; n++;
      }
      aP.set(bP); aT.set(bT); aR.set(bR); vise.set(viseB); cle.set(cleB); lar.set(larB);
      semis.total = n; gN.instanceCount = n; mN.visible = n > 0 && !!uPlanche.value && W.brouillard < 0.95; gN.attributes.iP.needsUpdate = gN.attributes.iT.needsUpdate = gN.attributes.iR.needsUpdate = true; semis.fondu = true;
    }
    function centrer() { semis.x = oeil.x + derive.x; semis.z = oeil.z + derive.z; semis.i0 = Math.round(semis.x / PM) - NG / 2; semis.j0 = Math.round(semis.z / PM) - NG / 2; semis.etape = 1; semis.j = 0; semis.sale = false; }

    /* ---------------------------------------------------------------- les cumulus : ce qu’ils montrent */
    var cOrig = new V3(), cBoucle = new V4(0, 0, 12000, 0.10), cPortee = new V2(32000, 42000), uTempsN = { value: 0 }, uCreux = { value: 0.07 }, uGris = { value: 0 }, gN = garder(new THREE.InstancedBufferGeometry()), mN, matN;
    (function () {
      var p = [], ix = [], j; for (j = 0; j < 3; j++) p.push(-0.5, j / 2, 0, 0.5, j / 2, 0); for (j = 0; j < 2; j++) ix.push(j * 2, j * 2 + 1, j * 2 + 3, j * 2, j * 2 + 3, j * 2 + 2);
      gN.setAttribute('position', new THREE.BufferAttribute(new Float32Array(p), 3)); gN.setIndex(ix); [['iP', aP], ['iT', aT], ['iR', aR]].forEach(function (a) { var b = new THREE.InstancedBufferAttribute(a[1], 4); b.setUsage(THREE.DynamicDrawUsage); gN.setAttribute(a[0], b); }); gN.instanceCount = 0;
      matN = garder(new THREE.ShaderMaterial({ uniforms: uniformes(U_AIR.concat(['mGrain', 'uHaut', 'uGrille', 'mZone']), { cPlanche: uPlanche, cLueurs: uLueurs, cOrig: { value: cOrig }, cOeil: { value: oeil }, cBoucle: { value: cBoucle }, cPortee: { value: cPortee }, cAz: { value: cAz }, cAstre: U.uLumDir, cSoleilE: { value: cSoleilE }, cCielE: { value: cCielE }, cSolE: { value: cSolE }, cTemps: uTempsN, cCreux: uCreux, cGris: uGris, cOr: uOr, cSoir: uSoir }, tableDome),
        vertexShader: nuageV(GL), fragmentShader: nuageF(GL), transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide, defines: Q.moitie ? { ECO: 1, QOR: 1 } : { QOR: 1 } }));
      mN = new THREE.Mesh(gN, matN); mN.name = 'nuages du quad'; mN.frustumCulled = false; mN.matrixAutoUpdate = false; mN.renderOrder = 40; mN.visible = false; mN.userData.bientot = true; scene.add(mN);
    })();
    function suivreNuages(dt, tout) {
      var nu = U.mNuages.value, a, b, i, n = 0, d, k;
      /* le monde commun replie son décalage à chaque tour ; sa seconde octave, elle, sauterait : on le déplie */
      if (derive.ax === null) { derive.ax = nu.x; derive.az = nu.y; }
      a = nu.x - derive.ax; b = nu.y - derive.az; derive.ax += a - Math.round(a); derive.az += b - Math.round(b); nu.x = derive.ax; nu.y = derive.az; derive.x = nu.x / nu.z; derive.z = nu.y / nu.z;
      cOrig.set(oeil.x + derive.x, oeil.y, oeil.z + derive.z); cBoucle.x = part(cOrig.x / cBoucle.z); cBoucle.y = part(cOrig.z / cBoucle.z); uTempsN.value = temps % 100000;
      if (!gr && !lireGrain()) return;
      a = oeil.x + derive.x - semis.x; b = oeil.z + derive.z - semis.z;
      if (semis.sale || a * a + b * b > 2500 * 2500 && !semis.etape) { semis.vagues = semis.sale; centrer(); }
      if (tout) { while (semer()) { /* tout de suite */ } } else for (i = 0; i < 3 && semis.etape; i++) semer();
      if (semis.fondu) { k = tout ? 1 : dt / 9; for (i = 0; i < semis.n; i++) { d = vise[i] - aR[i * 4 + 1]; if (d) { aR[i * 4 + 1] = Math.abs(d) <= k ? vise[i] : aR[i * 4 + 1] + (d > 0 ? k : -k); n++; } } if (n) gN.attributes.iR.needsUpdate = true; else semis.fondu = false; }
    }

    /* ---------------------------------------------------------------- la pluie, et l’eau que soulèvent les roues */
    var NE = Q.eclats, NB = Q.embruns, NO = Q.gouttes, NP2 = NE + NB + NO + Q.traits, al = hasard(1723), iA = new Float32Array(NP2 * 4), iB = new Float32Array(NP2 * 4), iC = new Float32Array(NP2 * 4), gP = garder(new THREE.InstancedBufferGeometry()), mP, matP;
    var pDep = new V3(), pVit = new V3(0, -8, 0), pAvant = new V3(0, 0, -1), pEcran = new V4(1, 700, 0, 0), pCorps = new THREE.Matrix4(), pLum = new V3(), pVent = new V3(), uForce = { value: 0 }, avantP = new V3(1e9, 0, 0), qC = new THREE.Quaternion(), un = new V3(1, 1, 1), pC = new V3(), taille = new V2();
    var plageA = { start: 0, count: (NE + NB) * 4 }, plageB = { start: 0, count: (NE + NB) * 4 }, plageC = { start: 0, count: (NE + NB) * 4 }, aA, aB, aC, suivE = 0, suivB = 0, resteE = 0, resteB = 0, finB = -9, sonde = { h: 0, t: 0, m: 0 }, corps = null, corpsDe = '';
    (function () {
      var i, s; for (i = 0; i < NP2; i++) { s = i < NE ? 1 : i < NE + NB ? 3 : i < NE + NB + NO ? 4 : 0; iA[i * 4] = al(); iA[i * 4 + 1] = al(); iA[i * 4 + 2] = al(); iA[i * 4 + 3] = s + al() * 0.998; iB[i * 4 + 3] = -100; }
      gP.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3)); gP.setIndex([0, 1, 2, 0, 2, 3]);
      aA = new THREE.InstancedBufferAttribute(iA, 4); aA.setUsage(THREE.DynamicDrawUsage); gP.setAttribute('iA', aA); aB = new THREE.InstancedBufferAttribute(iB, 4); aC = new THREE.InstancedBufferAttribute(iC, 4); aB.setUsage(THREE.DynamicDrawUsage); aC.setUsage(THREE.DynamicDrawUsage); gP.setAttribute('iB', aB); gP.setAttribute('iC', aC); gP.instanceCount = NE + NB;
      var q = m.quad && m.quad.uniformes, nul = { value: new V4() };
      matP = garder(new THREE.ShaderMaterial({ uniforms: { mGrain: U.mGrain, pOeil: { value: oeil }, pAvant: { value: pAvant }, pDep: { value: pDep }, pVit: { value: pVit }, pEcran: { value: pEcran }, pCorps: { value: pCorps }, pLum: { value: pLum }, pVent: { value: pVent }, pForce: uForce, uPhares: q && q.uPhares || nul, uPharesD: q && q.uPharesD || { value: new V3(0, 0, -1) }, uOeil: q && q.uOeil || { value: new V3() } },
        vertexShader: PLUIE_V, fragmentShader: PLUIE_F, transparent: true, depthWrite: false, premultipliedAlpha: true, side: THREE.DoubleSide }));
      mP = new THREE.Mesh(gP, matP); mP.name = 'pluie du quad'; mP.frustumCulled = false; mP.matrixAutoUpdate = false; mP.renderOrder = 910; mP.visible = false; mP.userData.bientot = true; scene.add(mP);
    })();
    /* points du dessus de la carrosserie, à peu près : garde-boue, capot, porte-bagages, casque ; repère du véhicule */
    function carrosserie(v) {
      var F = sim.quadPhysique && sim.quadPhysique.VEHICULES && sim.quadPhysique.VEHICULES[v.id], g = F && F.gabarit || { l: 2, L: 1.1, h: 1.15 }, b = F && F.genre === 'buggy', h = g.h, i, n = 24, x, z; corps = []; corpsDe = v.id;
      for (i = 0; i < n; i++) {
        z = (al() * 2 - 1) * g.l * 0.44; x = (al() * 2 - 1) * g.L * 0.40; if (Math.abs(z) < g.l * 0.16) x *= 0.45;
        corps.push(x, b ? (z < -g.l * 0.2 ? h * 0.56 : z > g.l * 0.25 ? h * 0.62 : h * 1.0) : h * (Math.abs(z) < g.l * 0.16 ? 0.80 : 0.72), z);
      }
      return corps;
    }
    function naitre(k, sorte, x, y, z, t, vx, vy, vz, r) { iA[k * 4 + 3] = sorte + part(iA[k * 4 + 3] * 7.31) * 0.998; k *= 4; iB[k] = x; iB[k + 1] = y; iB[k + 2] = z; iB[k + 3] = t; iC[k] = vx; iC[k + 1] = vy; iC[k + 2] = vz; iC[k + 3] = r; }
    /* sols où une goutte rebondit : part de couronnes visibles, par nature (roche, roche, pierrier, gravier, galets, sable, terre, herbe, litière, boue, goudron, pierre, bois, labour) */
    var REBOND = [1, 1, 0.8, 0.6, 0.9, 0.15, 0.35, 0.1, 0.1, 0.55, 1, 1, 0.9, 0.12], EMBRUN = [1, 1, 0.75, 0.8, 0.8, 0.35, 0.5, 0.45, 0.35, 0.4, 1.15, 1, 0.8, 0.3];
    function pleuvoir(dt, camera, sujet) {
      var p = W.pluie * (1 - 0.9 * W.brouillard * lisse(1500, 1000, W.visibilite)), e = camera.matrixWorld.elements, w = m.meteoActuelle.vent, a = w.de * Math.PI / 180, f = w.force, k, i, n, x, z, r, s, v = sujet, mouille, vit, t = temps, envoi = false, c;
      pVent.set(-Math.sin(a) * f * 0.6, 0, Math.cos(a) * f * 0.6); renderer.getDrawingBufferSize(taille); pEcran.set(taille.x / Math.max(1, taille.y), 0.5 * taille.y * camera.projectionMatrix.elements[5], t, lisse(0.05, 0.4, p));
      c = U.uCielE.value; s = U.uLumCoul.value; r = 0.10 * Math.max(0, U.uLumDir.value.y); pLum.set(c.x + s.x * r, c.y + s.y * r, c.z + s.z * r).multiplyScalar(0.40 * (1 - 0.45 * m.nuit)); uForce.value = p > 0.01 ? 0.25 + 0.75 * lisse(0, 0.7, p) : 0;
      pAvant.set(-e[8], -e[9], -e[10]);
      /* vitesse de l’eau vue de l’œil */
      if (dt > 1e-4) { x = pVent.x; z = pVent.z; r = -7.8; if (avantP.distanceToSquared(oeil) < 400) { x -= (oeil.x - avantP.x) / dt; r -= (oeil.y - avantP.y) / dt; z -= (oeil.z - avantP.z) / dt; } k = Math.min(1, dt * 7 + 0.02); pVit.x += (x - pVit.x) * k; pVit.y += (r - pVit.y) * k; pVit.z += (z - pVit.z) * k; pDep.x = (pDep.x + x * dt / 13) % 4; pDep.y = (pDep.y + r * dt / 13) % 4; pDep.z = (pDep.z + z * dt / 13) % 4; }
      avantP.copy(oeil);
      vit = v && v.v ? Math.sqrt(v.v.x * v.v.x + v.v.z * v.v.z) : 0; mouille = Math.max(S && S.humidite || 0, p * 0.95);
      if (v && v.q) { qC.set(v.q.x, v.q.y, v.q.z, v.q.w); pC.set(v.x, v.y, v.z); pCorps.compose(pC, qC, un); }
      /* couronnes : au sol, devant l’œil surtout ; une sur quatre sur la machine */
      if (p > 0.02 && S && S.sonde) {
        resteE = Math.min(resteE + dt * NE * 5.4 * lisse(0, 0.4, p), 24); if (v && v.roues && (!corps || corpsDe !== v.id)) carrosserie(v);
        while (resteE >= 1) {
          resteE--; k = suivE; suivE = (suivE + 1) % NE; envoi = true;
          if (corps && v.q && al() < 0.22) { i = (al() * corps.length / 3 | 0) * 3; naitre(k, 2, corps[i] + (al() - 0.5) * 0.10, corps[i + 1], corps[i + 2] + (al() - 0.5) * 0.10, t - al() * dt, 0.8, 0, 0, 0.012 + 0.010 * al()); continue; }
          r = Math.sqrt(al()) * 4.4; a = al() * 6.283; x = oeil.x - e[8] * 4.2 + Math.cos(a) * r; z = oeil.z - e[10] * 4.2 + Math.sin(a) * r; if (!S.dedans(x, z, 1)) continue;
          S.sonde(x, z, sonde, oeil.y); s = REBOND[sonde.t]; if (s === undefined) s = 0.5; if (S.eau && S.eau(x, z) > sonde.h) s = 0; naitre(k, 1, x, sonde.h, z, t - al() * dt, s, 0, 0, 0.025 + 0.016 * al());
        }
      }
      /* derrière chaque roue qui tourne sur un sol mouillé, au-dessus de vingt kilomètres à l’heure : une bruine fine, gris-blanc, presque transparente */
      if (v && v.roues && v.roues.length && mouille > 0.30 && vit > 5) {
        resteB = Math.min(resteB + dt * NB * 0.85 * lisse(5, 13, vit) * lisse(0.30, 0.60, mouille), 12);
        while (resteB >= 1) {
          resteB--; r = v.roues[al() * v.roues.length | 0]; if (!r.contact) continue; s = EMBRUN[r.nature]; if (s === undefined) s = 0.5; k = NE + suivB; suivB = (suivB + 1) % NB; envoi = true; finB = t + 1.6; x = 0.30 + 0.45 * al();
          iA[k * 4] = (0.075 + 0.05 * al()) * s * lisse(5, 10, vit); naitre(k, 3, r.px - v.v.x * 0.02, r.py + 0.06, r.pz - v.v.z * 0.02, t - al() * dt, v.v.x * x + (al() - 0.5) * 1.4, 0.6 + 1.6 * al(), v.v.z * x + (al() - 0.5) * 1.4, 0.18 + 0.20 * al());
        }
      }
      n = p > 0.01 ? NP2 : t < Math.max(finB, CHAUFFE) ? NE + NB : 0; mP.visible = n > 0; if (n) gP.instanceCount = n; if (!envoi) return;
      aA.updateRanges[0] = plageA; aB.updateRanges[0] = plageB; aC.updateRanges[0] = plageC; aA.needsUpdate = aB.needsUpdate = aC.needsUpdate = true;
    }

    /* ---------------------------------------------------------------- villages */
    var batis = 0, boises = 0, eauVue = 0, guet = 900, gDecor = null;
    /* maisons, arbres et eau arrivent un à un pendant le chargement : on les habille avant que leur nuanceur ne se compile */
    function villages() {
      var i, c, a; if (!gDecor) gDecor = scene.getObjectByName('decor');
      for (i = 0, c = gDecor ? gDecor.children : jetables; i < c.length; i++) {
        a = c[i].material; if (!a || a.userData.ciel || c[i].name !== 'bati' && c[i].name !== 'arbres') continue; a.userData.ciel = true;
        if (c[i].name === 'bati') { batis++; habiller(a, BATI_V, BATI_F, 'villages', '|provence', BATI_VC); } else { boises++; habiller(a, [], ARBRES_F, 'arbres', '|garrigue', ''); }
      }
      if (trempes !== 3) tremper(); if (eauVue !== tonNuit) eauDeNuit();
    }
    /*
     * La pluie sur ce que d’autres ont dessiné : la poussière ne vole plus dès qu’il pleut, et le sol se trempe tout de suite (il fonce, les creux tiennent l’eau et renvoient le ciel). Quelques phrases de
     * leurs nuanceurs (quad-effets.js, quad-decor.js), avant leur première compilation ; si l’une a changé là-bas, un mot dans la console, et la matière reste comme elle était.
     */
    var trempes = 0, TREMPE = [
      ['poussière, boue et gouttes', 'vertexShader', ['  vCol.rgb = abs( iC.rgb );', '  vCol.rgb = abs( iC.rgb ); float sec = iC.r < 0.0 && ( iE.z < 0.5 || iE.z > 4.5 ) ? 1.0 - smoothstep( 0.03, 0.20, uPluie ) : 1.0; vCol.a *= sec;', 'vCol.a = iC.a; vY = vec2(', 'vCol.a = iC.a * sec; vY = vec2(']],
      ['sol', 'fragmentShader', ['tr = max( eau.x, uReglage.y );', 'tr = max( eau.x, max( uReglage.y, 0.86 * smoothstep( 0.02, 0.30, uPluie ) ) );', '    al *= 1.0 - 0.40 * mouille * bu;', '    al *= 1.0 - mix( 0.40, mix( 0.47, 0.30, smoothstep( 0.20, 0.42, dot( al, vec3( 0.3, 0.6, 0.1 ) ) ) ), smoothstep( 0.02, 0.20, uPluie ) ) * mouille * bu;',
        'al *= mix( 1.0, 0.70, uPluie * ( 1.0 - pres ) );', 'al *= mix( 1.0, 0.64, smoothstep( 0.02, 0.45, uPluie ) * ( 1.0 - pres ) );']]];
    function tremper() {
      for (var i = 0, t, o, a, x; i < TREMPE.length; i++) {
        t = TREMPE[i]; if (trempes & 1 << i) continue; o = scene.getObjectByName(t[0]); a = o && o.material; if (!a || !a[t[1]] || !a.uniforms) continue; trempes |= 1 << i; x = a.userData.sec = a.userData.sec || a[t[1]]; x = phrases(x, t[2], t[0]); if (!x) continue;
        if (!a.uniforms.uPluie) a.uniforms.uPluie = U.uPluie; if (x.indexOf('uniform float uPluie') < 0) x = 'uniform float uPluie;\n' + x; a[t[1]] = x; a.needsUpdate = true;
      }
    }
    /* l’eau du quad fonce et teinte une image déjà codée pour l’écran : la courbe de nuit n’y peut rien, une rivière resterait turquoise sous la lune */
    function eauDeNuit() {
      var o = scene.getObjectByName('eau (absorption)'), a = o && o.material, t = 'gl_FragColor = vec4( k * 0.5, 1.0 );', x; if (!a || !a.fragmentShader) return;
      x = a.userData.jour = a.userData.jour || a.fragmentShader; eauVue = tonNuit; if (x.indexOf(t) < 0) { if (root.console) root.console.warn('quad-ciel : eau, repère absent'); return; }
      a.fragmentShader = tonNuit ? x.replace(t, 'k = mix( k, vec3( dot( k, vec3( 0.25, 0.60, 0.15 ) ) ), ' + (0.86 * tonNuit).toFixed(3) + ' ); ' + t) : x; a.needsUpdate = true;
    }
    function habiller(a, pv, pf, quoi, nom, tete) {
      var avant = a.onBeforeCompile, cle = a.customProgramCacheKey;
      a.onBeforeCompile = function (s, r) {
        avant.call(a, s, r); var v = phrases(s.vertexShader, pv, quoi), f = v && phrases(s.fragmentShader, pf, quoi); if (!f) return;
        s.vertexShader = v.replace('#include <common>', '#include <common>\n' + tete); s.fragmentShader = f;
      };
      a.customProgramCacheKey = function () { return cle.call(a) + nom; }; a.needsUpdate = true;
    }
    /*
     * Le nord de la zone détaillée finit à quelques kilomètres de l’Estéron ; au-delà, le monde commun n’a qu’une photo à trente mètres le point, et la montagne d’en face était un tapis vert. La photo de la lisière s’y replie donc,
     * comme dans l’ourlet : pleine sur trois kilomètres, éteinte à cinq. Celle des deux tuiles les plus proches, déjà là, en deux morceaux ou d’un bloc, comme le monde les range (LIRE) : quatre lecteurs de plus au pire, dans cette matière seule.
     */
    (function () {
      var g = scene.getObjectByName('monde'), T = [], L = null, i, a, u, c = S ? S.x0 + S.cote / 2 : 0, f; if (!g) return;
      for (i = 0; i < g.children.length; i++) { a = g.children[i].material; u = a && a.uniforms; if (!u || !a.defines) continue; if (a.defines.LOIN) L = a; else if (u.uTuile && u.uPhotoA && Math.abs(u.uTuile.value.y - U.mZone.value.y) < 1) T.push(u); }
      T.sort(function (p, q) { return Math.abs(p.uTuile.value.x + 4096 - c) - Math.abs(q.uTuile.value.x + 4096 - c); }); if (!L || T.length < 2) return;
      f = L.userData.lisiere = L.userData.lisiere || L.fragmentShader; for (i = 0; i < 2; i++) { L.uniforms['uBord' + i] = T[i].uPhotoA; L.uniforms['uBordR' + i] = T[i].uTuile; if (T[i].uTeinteA) L.uniforms['uBordT' + i] = T[i].uTeinteA; }
      var NORD = ['uniform sampler2D uLoinN;', ['uniform sampler2D uLoinN; uniform sampler2D uBord0; uniform sampler2D uBord1; uniform vec3 uBordR0; uniform vec3 uBordR1;',
          '#ifdef DEUX', 'uniform sampler2D uBordT0; uniform sampler2D uBordT1;', '#endif',
          'vec3 bordEn( const in vec3 r, const in vec2 q ) { vec2 u = ( q - r.xy ) / 8192.0, m = min( u, 1.0 - u ); return vec3( r.z + u * ( 1.0 - 2.0 * r.z ), step( 0.0, min( m.x, m.y ) ) ); }'].join('\n'),
        '  alb = PAYS( uvL );', ['  alb = PAYS( uvL ); float nord = mZone.y - xz.y;',
          '  if ( nord > 0.0 && nord < 5000.0 ) {',
          '    vec2 q = vec2( xz.x, mZone.y + nord ); vec3 b = bordEn( uBordR0, q ), c = bordEn( uBordR1, q ), p = LIRE( uBord0, uBordT0, b.xy ), s = LIRE( uBord1, uBordT1, c.xy ); if ( b.z < 0.5 ) { b = c; p = s; }',
          '    alb = mix( alb, p, b.z * ( 1.0 - smoothstep( 3000.0, 5000.0, nord ) ) );',
          '  }'].join('\n'),
        '  alb = taches( alb, dist, gl.g, g2, g3 );', '  if ( nord < 0.0 || nord > 4000.0 ) alb = taches( alb, dist, gl.g, g2, g3 );'];
      f = phrases(f, NORD, 'lisière nord');
      if (f) { L.fragmentShader = f; L.needsUpdate = true; }
    })();
    /* les versants : la matière du sol commun, une par tuile, toutes nées avec le monde et pas encore compilées */
    (function () {
      var g = scene.getObjectByName('monde'), q = m.quad || {}, d = S ? S.cote / 2 : 0, v = {}, f = {}, i, a, x;
      var SV = SOL_V.map(function (t) { return t.replace('QCENTRE', 'vec2( ' + (S ? S.x0 + d : 0).toFixed(1) + ', ' + (S ? S.z0 + d : 0).toFixed(1) + ' )').replace('QDEMI', (d + (q.ourlet || 0) - 1).toFixed(1)).replace('QBAS', (q.bas || 0).toFixed(1)); });
      for (i = 0; g && i < g.children.length; i++) {
        a = g.children[i].material; if (!a || !a.isShaderMaterial || !a.defines || a.defines.LOIN || a.fragmentShader.indexOf('vec3 graine(') < 0) continue;
        x = a.userData.versants = a.userData.versants || { v: a.vertexShader, f: a.fragmentShader }; if (v[x.v] === undefined) { v[x.v] = phrases(x.v, SV, 'versants'); f[x.f] = phrases(x.f, SOL_F, 'versants'); }
        if (v[x.v] && f[x.f]) { a.vertexShader = v[x.v]; a.fragmentShader = f[x.f]; a.needsUpdate = true; }
      }
    })();

    /* ---------------------------------------------------------------- images */
    function image(nom) { return paquets && paquets.image && (!paquets.a || paquets.a(nom)) ? paquets.image(nom) : Promise.reject(new Error(nom + ' absent')); }
    /* la planche, pour une hauteur d’astre donnée (0 : sept degrés, 1 : quarante) ; refaite si l’heure change beaucoup */
    var enRoute = false, froid = true;
    function fermer(img) { if (img && img.close) img.close(); }      // vingt mégaoctets une fois ouverte : on les rend tout de suite, même si l’on a quitté entre-temps
    function charger(x) {
      if (enRoute) return enRoute; nuitDe.a = x; uCreux.value = mel(0.07, 0.42, x);
      enRoute = image('ciel/nuages.webp').then(function (img) {
        var t, k = Q.moitie ? 2 : 1; enRoute = false; if (mort) { fermer(img); return; } t = feuille(img);
        planche = planche || cible(PL / k, PH / k, THREE.RGBAFormat); lueurs = lueurs || cible(PL / 2 / k, PH / 2 / k, THREE.RGFormat);
        passe(PLANCHE_F, { uGris: { value: t }, uHaut: { value: x }, uPas: { value: k } }, planche); passe(LUEURS_F, { uGris: { value: t }, uPas: { value: k } }, lueurs); t.dispose(); fermer(img);
        uPlanche.value = planche.texture; uLueurs.value = lueurs.texture; if (semis.total) mN.visible = W.brouillard < 0.95;
      }, function (e) { enRoute = false; throw e; });
      return enRoute;
    }
    function chargerHauts() {
      return image('ciel/hauts.webp').then(function (img) {
        var t, k = Q.moitie ? 2 : 1; if (mort) { fermer(img); return; } t = feuille(img); hauts = cible(512 / k, 512 / k, THREE.RGBAFormat, true); passe(HAUTS_F, { uGris: { value: t }, uPas: { value: k } }, hauts); t.dispose(); fermer(img); uHauts.value = hauts.texture; reglerNappes();
      });
    }

    /* ---------------------------------------------------------------- à chaque image */
    C.maj = function (dt, camera, sujet) {
      var t0 = maintenant(), e, tout = temps === 0, y; if (mort) return; dt = borne(dt || 0, 0, 0.25); temps += Math.max(dt, 1e-3); e = camera.matrixWorld.elements; oeil.set(e[12], e[13], e[14]); ici.x = oeil.x; ici.z = oeil.z;
      decolorer();
      if (commun.version !== E.version || E.signe !== signature()) {
        y = E.version < 0 || Math.abs(U.uSoleil.value.y - E.sel) > 1e-4 || E.signe !== signature(); E.version = commun.version;
        if (y) { changer(true); tout = true; } else { air0(); poserBrume(); if (W.brouillard > 0 || W.voile > 0) { if (!E.etape) { E.etape = 2; E.j = 0; } } }
      }
      if (E.sel > -0.12 && !E.etape && Math.abs(oeil.y - E.y0) > 30) { E.y0 = Math.max(4, oeil.y); reglage1.y0 = E.y0; air.preparer(reglage1); E.etape = 1; E.j = E.c = 0; }
      suivreCrete(); if (E.etape) avancerCiel();
      deriver(dt); suivreNuages(dt, tout); if (froid && !semis.total) { froid = temps < CHAUFFE; mN.visible = froid && !!uPlanche.value; gN.instanceCount = mN.visible ? 1 : 0; } pleuvoir(dt, camera, sujet); if (guet > 0 && (batis < 2 || !boises || trempes !== 3 || eauVue !== tonNuit) && (--guet > 880 || !(guet & 15))) villages();
      msMaj += (maintenant() - t0 - msMaj) * (temps < 3 ? 0.3 : 0.03);
    };
    C.meteo = function (r) { impose = r || null; E.signe = NaN; };
    C.stats = function () { return { cumulus: semis.n, nuages: gN.instanceCount, pluie: mP.visible ? gP.instanceCount : 0, triangles: (mN.visible ? gN.instanceCount * 4 : 0) + (mP.visible ? gP.instanceCount * 2 : 0) + 1, megaoctets: Math.round(poids / 10485.76) / 100, ms: Math.round(msMaj * 100) / 100, seuil: W.seuil, nuit: tonNuit, crete: Math.round(crCache * 100) / 100 }; };
    C.uniformes = { cHV: cHV, cHS: cHS, cHE: cHE, cHD: cHD, cNuit: cNuit, cLueur: cLueur, cHautE: cHautE, cSoleilE: cSoleilE, cCielE: cCielE, cSolE: cSolE }; C.temps = W;
    C.detruire = function () {
      if (mort) return; mort = true; U.mNuages.value.x -= ALEA[5]; U.mNuages.value.y -= ALEA[7]; U.mCielLut.value = commun; eteindre(0, 0); rendreLampes(); U.mBrumeR.value.copy(brume0); U.mBrumeA.value.x = E.b; U.mBrumeA.value.y = 1 / E.h;
      if (dome && avant.m) { dome.geometry = avant.g; dome.material = avant.m; } if (etoiles && avant.e) etoiles.material = avant.e;
      scene.remove(mN); scene.remove(mP); jetables.forEach(function (x) { x.dispose(); }); jetables.length = 0; planche = lueurs = hauts = null; uPlanche.value = uLueurs.value = uHauts.value = null; dome = etoiles = null;
    };

    /* ---------------------------------------------------------------- mise en place */
    U.mCielLut.value = table; oeil.set(S ? S.x0 + S.cote / 2 : 0, S && S.base ? S.base(S.x0 + S.cote / 2, S.z0 + S.cote / 2) : 100, S ? S.z0 + S.cote / 2 : 0); decolorer(); changer(true); E.version = commun.version;
    nuitDe.a = borne((Math.max(0, Math.asin(borne(U.uLumDir.value.y, -1, 1)) * 57.3) - 7) / 33, 0, 1);
    C.prete = Promise.all([charger(nuitDe.a), chargerHauts()]).then(function () { return C; }, function (e) { if (root.console && !mort) root.console.warn('quad-ciel : sans images de nuages', e && e.message); return C; });
    return C;
  }

  GG.sim.quadCiel = { creer: creer, Air: Air, CASES: CASES, QUALITES: QUALITES };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.quadCiel;
})(typeof self !== 'undefined' ? self : globalThis);
