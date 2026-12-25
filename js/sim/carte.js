/*
 * GGgames — jeux 3D : la carte de l’Europe, pour choisir son vol au menu et se situer en plein vol (contrat : docs/EUROPE.md, § 5.8).
 *
 *   var C = GG.sim.carte.creer({ toile, base: B, charge: GG.sim.europe.charge, choisir(A | null, info) [, point(evt) → {x, y} dans la toile, densite, marges, nuit] });
 *        info = { x, z, nom, piste: 'id/nom' | null, autres: [A…], etape: rang | null }     piste : le bout touché ; nom : la ville ou le sommet touché ; autres : ce que le doigt couvrait aussi
 *   C.maj({ plan, position: {x, z, cap, vsol}, suivant, trace: [x, z…], choisi, depart, arrivee, sens: 'id/nom', avion, nuit, marges: {h, d, b, g}, voiles: [{x, y, l, h}…] })
 *        une clé absente ne change rien, null efface ; plan : un vol de GG.sim.navigation, ou le plan enregistré du menu ;
 *        marges : les bords que la page couvre, en pixels ; qu’un bord avance, l’aéroport choisi reste en vue ; voiles : les boutons posés sur la carte, que les noms évitent
 *   C.cadrer([{x, z}…], marge)   C.cadree()   C.vue() → {x, z, mpp}   C.vue({x, z, mpp})   C.zoom(k)   C.suivre(oui)   C.suit()   C.taille()   C.geler(oui)   C.detruire()
 *        cadree : la carte montre encore ce que « cadrer » lui a demandé, personne ne l’a bougée ; elle s’y tient quand l’écran change de taille
 *
 * Tout est absolu (docs/EUROPE.md, § 1) : x vers l’est, z vers le sud, mètres ; mpp : mètres par pixel. Ni menu ni vol ici : une toile, la base, le chargeur.
 *
 * Trois idées portent le reste.
 *   Les photos : une pyramide. On demande l’étage qui convient à l’écran ; celui du dessus sert, étiré, en attendant. Jamais de blanc.
 *   Les noms : la place de chacun se décide par palier de zoom, sans regarder l’écran. Glisser ne fait donc rien clignoter, et un nom apparu en approchant
 *      reste où il est. Le calcul est paresseux : on ne place que ce que l’on regarde.
 *   Le dessin : une image seulement quand quelque chose a changé ; les textes sont des timbres, dessinés une fois puis posés.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var MPP0 = 16384, NP = 26, MPP = [], MPP_MIN = 2.5, MONDE = 4194304, MO = 1048576, MAX_PHOTOS = 32 * MO, MAX_TIMBRES = 8 * MO, DEMANDES = 5;
  (function () { for (var p = 0; p <= NP; p++) MPP.push(MPP0 / Math.pow(2, p / 2)); })();
  var TITRE = '"Fredoka Variable", Fredoka, system-ui, sans-serif', TEXTE = '"Nunito Variable", Nunito, system-ui, sans-serif';
  var MER = '#0e2b40', ENCRE = '6, 20, 46', ACCENT = '#4cc3ff', OR = '#ffd049', FEU = '#ff9140', VERT = '#2fc26a', ROUGE = '#ff5b45', MENTHE = '122, 255, 190';
  var NBSP = '\u00a0', FINE = '\u202f', RAD = Math.PI / 180, SQ = Math.SQRT2;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function hyp(x, y) { return Math.sqrt(x * x + y * y); }
  function log2(v) { return Math.log(v) / Math.LN2; }
  function nb(v) { return typeof v === 'number' && v - v === 0; }
  function doux(t) { return t < 0 ? 0 : t > 1 ? 1 : 1 - Math.pow(1 - t, 3); }
  function maintenant() { return root.performance && performance.now ? performance.now() : Date.now(); }
  function nombre(n) { return String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, FINE); }
  function km(m) { return m < 950 ? nombre(Math.round(m / 10) * 10) + NBSP + 'm' : m < 9950 ? String(Math.round(m / 100) / 10).replace('.', ',') + NBSP + 'km' : nombre(m / 1000) + NBSP + 'km'; }
  function duree(s) { var m = Math.max(1, Math.round(s / 60)); return m < 60 ? m + NBSP + 'min' : Math.floor(m / 60) + NBSP + 'h' + NBSP + (m % 60 < 10 ? '0' : '') + m % 60; }
  function simple(t) { return GG.sim.europe.simple(t); }

  /* ================================================================== 1. ce qu’il y a à montrer : une seule liste, du plus important au moins important */
  var PAYS = 0, EAU = 1, VILLE = 2, AERO = 3, NOM = 4, NOMPRES = 5, SOMMET = 6, ILE = 7, LAC = 8, MASSIF = 9, CAP = 10, LIEU = 11;       // LIEU : le nom court d’un aéroport, quand aucune ville ne le dit
  /*
   * Les paliers de zoom : au palier p, un pixel fait de 16 384 / 2^(p/2) mètres à 1,41 fois moins. 0 et 1 l’Europe, 4 la France, 7 une région, 10 un département,
   * 13 une agglomération, 16 une ville, 20 un aéroport. De quel palier à quel autre chacun se montre, selon son rang :
   */
  var DE_VILLE = [0, 3, 4, 7, 10, 14], DE_CAPITALE = [0, 0, 2, 4, 5, 6], DE_SOMMET = [5, 9, 11, 13, 15], DE_ILE = [0, 0, 6, 8, 11], DE_LAC = [5, 5, 7, 8, 11];
  var DE_EAU = [[0, 7], [2, 10], [5, 13], [7, 17], [11, 18]], DE_MASSIF = [[4, 9], [5, 9], [6, 11], [8, 13], [9, 14]], DE_BANLIEUE = [0, 8, 9, 10];
  /* les plus grandes mers se nomment en plusieurs endroits (longitude, latitude), le premier d’abord, puis au point de la base */
  var PARTOUT = { 'Mer Méditerranée': [[18.2, 34.3], [4.8, 38.1], [29.5, 33.4]], 'Océan Atlantique': [[-15, 46.5], [-18, 56.5]] };
  /* petit, moyen, grand aéroport : le palier où il montre l’orientation de sa piste, celui où toutes ses pistes sont à l’échelle, celui où il dit son nom */
  var ORIENTE = [14, 12, 10], ECHELLE = [20, 18, 16], NOMME = [14, 11, 7];
  var EUROPE = ' FR ES IT DE GB IE PT GR RO BG HU AT HR CZ RS SK CH BE NL LU SI ME MK AL XK BA NO DK PL SE FI EE LV LT IS CY MT UA BY MD TR AX FO IM JE GG GI MC AD SM VA LI ';
  var memoire = {}, LETTRES = {}, mesurees = false;                                 // LETTRES : la largeur de chaque lettre, pour un corps de 1 ; mesurees : avec les polices du jeu
  var LOIN = 262144;                                                                // le côté des carrés où sont rangés les aéroports de ligne et les capitales

  /*
   * L’importance de chacun pour qui prépare un voyage : un aéroport, selon sa taille, ses lignes et la ville qu’il sert ; une ville, selon son rang ou son aéroport.
   * ville : celle dont chaque aéroport porte le nom (−1 : elle n’est pas dans la liste) ; banlieue : une ville tout contre une plus grande, qui laisse d’abord la place aux autres.
   */
  function notes(B) {
    var V = B.villes, A = B.aeroports, P = 65536, tete = new Int32Array(32768).fill(-1), suite = new Int32Array(V.n), noms = [], i, k, a, s, v, m, lieu, sien, lieuS;
    var r = { aeros: new Float32Array(A.length), villes: new Float32Array(V.n), ville: new Int32Array(A.length), pareil: new Uint8Array(A.length), banlieue: new Uint8Array(V.n), aero: new Int32Array(V.n).fill(-1), pays: {} };
    /* les villes à moins d’un carré de là ; étage 0 : les grandes, 16 384 : les petites */
    function autour(x, z, etage, fait) { for (var u = Math.floor(x / P) + 63, w = u + 3, j, c, q; u < w; u++) for (j = Math.floor(z / P) + 63, c = j + 3; j < c; j++) for (q = tete[etage + ((u & 127) << 7 | j & 127)]; q >= 0; q = suite[q]) fait(q, hyp(V.x[q] - x, V.z[q] - z)); }
    for (k = V.n - 1; k >= 0; k--) { a = (V.rang[k] > 3 ? 16384 : 0) + ((Math.floor(V.x[k] / P) + 64 & 127) << 7 | Math.floor(V.z[k] / P) + 64 & 127); suite[k] = tete[a]; tete[a] = k; }
    for (k = 0; k < V.n; k++) {
      s = V.rang[k]; r.villes[k] = [255, 215, 170, 130, 90, 50][s] + (V.capitale[k] ? 30 : 0);
      if (s && s < 4 && !V.capitale[k]) autour(V.x[k], V.z[k], 0, function (q, d) { if (V.rang[q] < s && d < (V.rang[q] ? 15000 : 25000)) r.banlieue[k] = 1; });
    }
    function pese(q, d) {                                                            // les villes sont rangées par population : la millième pèse un tiers de la première
      if (d > 80000) return;
      var n = lieu && d < 40000 ? noms[q] || (noms[q] = simple(V.nom(q))) : '', mien = !!n && (lieuS.indexOf(n) === 0 || n.indexOf(lieuS) === 0) || !!lieu && V.nom(q) === lieu, s = 110 * (1 - Math.log(q + 1) / Math.log(V.n)) + (V.capitale[q] ? 40 : 0) - d / 2500;
      if (mien && !sien || mien === sien && s > v) { v = s; m = q; sien = mien; }
    }
    for (i = 0; i < A.length; i++) {
      a = A[i]; v = 0; m = -1; sien = false; lieu = a.ligne || a.genre > 1 ? B.lieu(a) : ''; lieuS = simple(lieu);
      if (a.genre || a.ligne) { autour(a.x, a.z, 0, pese); if (lieu) autour(a.x, a.z, 16384, pese); }
      r.aeros[i] = a.genre * 60 + (a.ligne ? 45 : 0) + (a.iata ? 10 : 0) + v + (EUROPE.indexOf(' ' + a.pays + ' ') >= 0 ? 18 : 0) + Math.min(a.n, 4) * 6 - Math.min(a.rang, 600) / 25 + (a.id === 'LFMN' ? 25 : 0);          // Nice, le cœur du jeu, passe devant ses voisines
      r.ville[i] = sien ? m : -1; r.pays[a.pays] = Math.max(r.pays[a.pays] || 0, r.aeros[i] - .6);
      if (sien) { if (r.aero[m] < 0 || r.aeros[r.aero[m]] < r.aeros[i]) r.aero[m] = i; r.pareil[i] = B.titre(a).length <= V.nom(m).length ? 1 : 0; }
    }
    for (k = 0; k < V.n; k++) if (r.aero[k] >= 0 && r.aeros[r.aero[k]] > 160) r.villes[k] = r.aeros[r.aero[k]] - .5;          // l’aéroport d’abord, sa ville juste après
    return r;
  }
  /* l’étendue de chaque pays, d’après ses aéroports : un petit pays attend que son nom y tienne */
  function etendues(B) {
    var r = {}, l = {}, k, a, c;
    function large(t) { t.sort(function (u, v) { return u - v; }); return t[Math.floor((t.length - 1) * .88)] - t[Math.floor((t.length - 1) * .12)]; }
    for (k = 0; k < B.aeroports.length; k++) { a = B.aeroports[k]; c = l[a.pays] || (l[a.pays] = { x: [], z: [] }); c.x.push(a.x); c.z.push(a.z); }
    for (k in l) r[k] = l[k].x.length > 2 ? large(l[k].x) * .8 + large(l[k].z) * .45 : 0;
    return r;
  }
  function indexe(B) {
    if (memoire.base === B) return memoire.objets;
    var V = B.villes, R = B.reperes, P = B.pays, A = B.aeroports, max = P.n + V.n + R.n + 4 * A.length + 8, cles = new Float64Array(max), brut = liste(max), n = 0, N = notes(B), T = etendues(B), capitales = {}, tot = {}, de = [], k, g, r, a, s, q;
    function liste(n) { return { type: new Uint8Array(n), ref: new Uint16Array(n), x: new Float64Array(n), z: new Float64Array(n), de: new Uint8Array(n), a: new Uint8Array(n) }; }
    /* de, a : premier et dernier palier ; note : 0 à 640, le plus important d’abord, quel que soit le palier où il apparaît */
    function ajoute(type, ref, x, z, de, a, note) { cles[n] = Math.round(borne(640 - note, 0, 640) * 100) * 131072 + n; brut.type[n] = type; brut.ref[n] = ref; brut.x[n] = x; brut.z[n] = z; brut.de[n] = de; brut.a[n] = a; n++; }
    for (k = 0; k < A.length; k++) {
      a = A[k]; g = a.genre; s = N.aeros[k]; r = N.ville[k]; de[k] = g === 2 ? (a.ligne ? (s > 222 ? 0 : 2) : 6) : g === 1 ? (a.ligne ? 5 : 8) : 11;
      if (a.ligne && r >= 0 && !(tot[r] <= de[k])) tot[r] = Math.max(V.rang[r] < 2 ? 1 : 3, de[k]);      // le nom de la ville vient avec le rond de son aéroport
      ajoute(AERO, k, a.x, a.z, de[k], NP, s);
      if (a.ligne && r < 0) ajoute(LIEU, k, a.x, a.z, Math.max(3, de[k]), NOMME[g] - 1, s - .5);
      q = N.pareil[k] ? borne(Math.ceil(2 * log2(MPP0 * 60 / hyp(V.x[r] - a.x, V.z[r] - a.z))), 0, 13) : 0;          // il porte le nom de sa ville : il le dit quand il est à plus de 60 pixels d’elle (Istanbul, Oslo, Munich)
      ajoute(NOM, k, a.x, a.z, Math.max(NOMME[g], q), ECHELLE[g] - 1, s - 20);
      ajoute(NOMPRES, k, a.x, a.z, ECHELLE[g], NP, 300 + s);
    }
    for (k = 0; k < V.n; k++) {
      r = V.rang[k]; if (V.capitale[k]) capitales[V.nom(k)] = 1;
      g = V.capitale[k] ? DE_CAPITALE[r] : N.banlieue[k] ? DE_BANLIEUE[r] : DE_VILLE[r];
      ajoute(VILLE, k, V.x[k], V.z[k], tot[k] < g ? tot[k] : g, NP, N.villes[k]);
    }
    for (k = 0; k < P.n; k++) {
      if (P.rang[k] > 5 || capitales[P.nom(k)]) continue;                            // Monaco, Luxembourg : la ville dit déjà le nom
      s = Math.max(T[P.code(k)] || 0, 40000); r = coupe(P.nom(k), 10); a = 2 * s / 11.5 / Math.max(5, r[0].length, (r[1] || '').length);        // le zoom où le nom tient à peu près dans le pays
      ajoute(PAYS, k, P.x[k], P.z[k], a > 10000 ? 0 : borne(Math.ceil(2 * log2(MPP0 / a)), 1, 12), borne(Math.ceil(2 * log2(MPP0 * 1000 / s)), 6, 13), Math.min(N.pays[P.code(k)] || 640, 640));         // un pays juste après le plus important de ses aéroports, et jamais avant les plus grandes villes
    }
    for (k = 0; k < R.n; k++) {
      g = R.genre[k]; r = Math.min(R.rang[k], 4);
      if (g === 0) ajoute(SOMMET, k, R.x[k], R.z[k], Math.min(15, DE_SOMMET[r] + (R.alt[k] < 500 ? 4 : R.alt[k] < 1000 ? 2 : 0)), NP, 180 - 30 * r + R.alt[k] / 200);      // les collines attendent que l’on approche
      else if (g === 1) { if (r > 1) ajoute(ILE, k, R.x[k], R.z[k], DE_ILE[r], NP, 260 - 45 * r); }
      else if (g === 2) ajoute(LAC, k, R.x[k], R.z[k], DE_LAC[r], NP, 240 - 40 * r);
      else if (g === 3) for (s = PARTOUT[R.nom(k)] || [], a = 0; a <= s.length; a++) { q = s[a] ? GG.sim.europe.versMonde(s[a][0], s[a][1]) : { x: R.x[k], z: R.z[k] }; ajoute(EAU, k, q.x, q.z, DE_EAU[r][0], DE_EAU[r][1], 262 - 32 * r - a / 10); }
      else if (g === 4) { if (!/^(Plaine|Péninsule|Scandinavie|Steppe|Plateau)/.test(R.nom(k))) ajoute(MASSIF, k, R.x[k], R.z[k], DE_MASSIF[r][0], DE_MASSIF[r][1], 200 - 30 * r); }
      else ajoute(CAP, k, R.x[k], R.z[k], 8, NP, 120);
    }
    cles = cles.subarray(0, n); cles.sort();
    /* poids : ce que coûte de cacher chacun ; icone : le rang de chaque aéroport dans la liste ; phares : les aéroports de ligne et les capitales, par carrés ; larges : les noms couchés ; mers : chaque mer, en ses points */
    var O = liste(n); O.n = n; O.poids = new Float32Array(n); O.icone = new Uint32Array(A.length); O.aero = N.aero; O.ville = N.ville; O.etendue = new Float32Array(P.n); O.grilles = []; O.phares = []; O.larges = []; O.mers = {};
    for (k = 0; k < P.n; k++) O.etendue[k] = T[P.code(k)] || 0;
    for (k = 0; k < n; k++) {
      s = cles[k] % 131072; a = O.type[k] = brut.type[s]; O.poids[k] = (a === AERO ? .6 : .1) + Math.pow(Math.max(0, 4.8 - Math.floor(cles[k] / 131072) / 10000), 2); r = O.ref[k] = brut.ref[s]; O.x[k] = brut.x[s]; O.z[k] = brut.z[s]; O.de[k] = brut.de[s]; O.a[k] = brut.a[s];
      if (a === AERO) O.icone[r] = k; else if (couche(a)) O.larges.push(k);
      if (a === EAU) (O.mers[r] = O.mers[r] || []).push(k);
      if (a === AERO ? A[r].ligne && A[r].genre : a === VILLE && (V.capitale[r] || !V.rang[r])) { s = (Math.floor(O.x[k] / LOIN) + 32) * 64 + Math.floor(O.z[k] / LOIN) + 32; (O.phares[s] = O.phares[s] || []).push(k); }
    }
    memoire = { base: B, objets: O, lignes: frontieres(B), voile: null, globe: null };          // les cartes suivantes s’ouvrent aussitôt
    return O;
  }
  /* un nom couché sur une région, qui peut s’écarter de son point : trop large pour les carrés, il a sa liste à lui */
  function couche(T) { return T === PAYS || T === EAU || T === MASSIF; }
  /* ceux d’un palier, rangés par carrés (90 à 180 pixels de côté, jamais moins de 32 km) ; dans un carré, l’ordre d’importance est gardé */
  function grille(O, p) {
    if (O.grilles[p]) return O.grilles[p];
    var c = Math.pow(2, borne(Math.ceil(log2(90 * MPP[p])), 15, 23)), i0 = Math.floor(-MONDE / c), l = Math.ceil(2 * MONDE / c), n = l * l, debut = new Uint32Array(n + 1), ou = new Int32Array(O.n), k, q, libre, liste;
    for (k = 0; k < O.n; k++) { if (O.de[k] > p || O.a[k] < p || couche(O.type[k])) { ou[k] = -1; continue; } q = borne(Math.floor(O.z[k] / c) - i0, 0, l - 1) * l + borne(Math.floor(O.x[k] / c) - i0, 0, l - 1); ou[k] = q; debut[q + 1]++; }
    for (k = 0; k < n; k++) debut[k + 1] += debut[k];
    for (liste = new Uint32Array(debut[n]), libre = debut.slice(0, n), k = 0; k < O.n; k++) if (ou[k] >= 0) liste[libre[ou[k]]++] = k;
    return (O.grilles[p] = { c: c, i0: i0, l: l, debut: debut, liste: liste, larges: O.larges.filter(function (k) { return O.de[k] <= p && O.a[k] >= p; }) });
  }
  /* les frontières : bouts recousus, et pour chaque point la taille du détail qu’il porte (on saute ce qui ferait moins d’un demi-pixel) */
  function frontieres(B) {
    var F = B.frontieres, bouts = {}, pris = new Uint8Array(F.n), r = [], k, t, ici, c, j, u, tour;
    function coin(p) { return Math.round(F.x[p] / 128) + '/' + Math.round(F.z[p] / 128); }
    function suite(c, k) { var l = bouts[c], j; if (!l || l.length !== 2) return -1; j = l[0] === k ? l[1] : l[0]; return pris[j] ? -1 : j; }
    function verse(t, k, envers) { for (var a = F.debut[k], b = F.debut[k + 1] - 1, p = envers ? b : a; envers ? p >= a : p <= b; p += envers ? -1 : 1) t.push(F.x[p], F.z[p]); }
    for (k = 0; k < F.n; k++) if (F.debut[k + 1] - F.debut[k] > 1) [F.debut[k], F.debut[k + 1] - 1].forEach(function (p) { var c = coin(p); (bouts[c] = bouts[c] || []).push(k); });
    for (k = 0; k < F.n; k++) {
      if (pris[k] || F.debut[k + 1] - F.debut[k] < 2) continue;
      t = []; ici = k; pris[k] = 1; verse(t, k, false);
      for (tour = 0; tour < 2; tour++) {                                             // on prolonge par la fin, puis, ligne retournée, par le début
        while ((j = suite(c = Math.round(t[t.length - 2] / 128) + '/' + Math.round(t[t.length - 1] / 128), ici)) >= 0) { pris[j] = 1; verse(t, j, coin(F.debut[j]) !== c); ici = j; }
        for (u = [], j = t.length - 2; j >= 0; j -= 2) u.push(t[j], t[j + 1]);
        t = u; ici = k;
      }
      r.push(ligne(t));
    }
    return r;
  }
  function ligne(t) {
    var n = t.length / 2, tol = new Float32Array(n), r = { p: new Float32Array(t), tol: tol, x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 }, pile = [[0, n - 1, 1e9]], k, q, a, b, dx, dz, l, d, m, im;
    for (k = 0; k < n; k++) { r.x0 = Math.min(r.x0, t[2 * k]); r.x1 = Math.max(r.x1, t[2 * k]); r.z0 = Math.min(r.z0, t[2 * k + 1]); r.z1 = Math.max(r.z1, t[2 * k + 1]); }
    tol[0] = tol[n - 1] = 1e9;
    while (pile.length) {
      q = pile.pop(); a = q[0]; b = q[1]; if (b - a < 2) continue;
      dx = t[2 * b] - t[2 * a]; dz = t[2 * b + 1] - t[2 * a + 1]; l = hyp(dx, dz); m = -1; im = a + 1;
      for (k = a + 1; k < b; k++) { d = l > 1 ? Math.abs((t[2 * k] - t[2 * a]) * dz - (t[2 * k + 1] - t[2 * a + 1]) * dx) / l : hyp(t[2 * k] - t[2 * a], t[2 * k + 1] - t[2 * a + 1]); if (d > m) { m = d; im = k; } }
      m = Math.min(m, q[2]); tol[im] = m; pile.push([a, im, m], [im, b, m]);
    }
    return r;
  }

  /* ================================================================== 2. petits dessins et petites géométries */
  /* silhouettes vues de dessus : 1 = demi-envergure, nez vers le haut, moitié droite */
  var FORMES = {
    helice: [[0, -.74], [.09, -.66], [.11, -.3], [.98, -.26], [.98, -.02], [.11, .06], [.06, .56], [.36, .6], [.36, .78], [0, .84]],
    jet: [[0, -1], [.09, -.84], [.12, -.6], [.12, -.22], [.96, .3], [.96, .48], [.12, .2], [.1, .6], [.4, .86], [.4, 1], [0, .9]],
    gros: [[0, -1], [.1, -.88], [.13, -.62], [.13, -.26], [.36, -.13], [.36, -.3], [.48, -.3], [.48, -.06], [.98, .28], [.98, .44], [.13, .22], [.11, .64], [.42, .88], [.42, 1.02], [0, .92]],
    hydravion: [[0, -.86], [.12, -.7], [.13, -.34], [.32, -.34], [.32, -.52], [.44, -.52], [.44, -.33], [.99, -.3], [.99, -.06], [.13, 0], [.07, .58], [.4, .62], [.4, .8], [0, .86]]
  };
  var SILHOUETTE = { cigale: 'helice', mistral: 'helice', pelican: 'hydravion', comete: 'jet', zenith: 'gros' };
  function silhouette(g, nom, e) {
    var f = FORMES[nom], k; g.beginPath(); g.moveTo(f[0][0] * e, f[0][1] * e);
    for (k = 1; k < f.length; k++) g.lineTo(f[k][0] * e, f[k][1] * e);
    for (k = f.length - 2; k > 0; k--) g.lineTo(-f[k][0] * e, f[k][1] * e);
    g.closePath();
  }
  function arrondi(g, x, y, l, h, r) {
    r = Math.min(r, l / 2, h / 2); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + l, y, x + l, y + h, r); g.arcTo(x + l, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + l, y, r); g.closePath();
  }
  function disque(g, x, y, r, c) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = c; g.fill(); }
  /* les noms trop longs se coupent en deux lignes, à l’espace ou au trait d’union le plus près du milieu */
  function coupe(t, max) {
    if (t.length <= max) return [t];
    var k, m, b = t.length * .82, r = 0;
    for (k = 3; k < t.length - 2; k++) if (t[k] === ' ' || t[k] === '-') { m = Math.max(k + (t[k] === '-' ? 1 : 0), t.length - k - 1); if (m < b) { b = m; r = k; } }
    return r ? [t.slice(0, t[r] === '-' ? r + 1 : r), t.slice(r + 1)] : [t];
  }
  function chevauche(a, b) { return a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]; }
  function dedans(b, x, y, e) { return x >= b[0] - e && x <= b[2] + e && y >= b[1] - e && y <= b[3] + e; }
  /* la longueur du segment qui passe dans la boîte, élargie de e ; 0 : il l’évite */
  function croise(b, x0, y0, x1, y1, e) {
    if (x0 < b[0] - e && x1 < b[0] - e || x0 > b[2] + e && x1 > b[2] + e || y0 < b[1] - e && y1 < b[1] - e || y0 > b[3] + e && y1 > b[3] + e) return 0;      // le plus souvent, tout se joue ici
    var t0 = 0, t1 = 1, k, p, q, r, P = [x0 - x1, x1 - x0, y0 - y1, y1 - y0], Q = [x0 - b[0] + e, b[2] + e - x0, y0 - b[1] + e, b[3] + e - y0];
    for (k = 0; k < 4; k++) { p = P[k]; q = Q[k]; if (Math.abs(p) < 1e-9) { if (q < 0) return 0; } else { r = q / p; if (p < 0) { if (r > t0) t0 = r; } else if (r < t1) t1 = r; if (t0 > t1) return 0; } }
    return (t1 - t0) * hyp(x1 - x0, y1 - y0);
  }
  function auSegment(x, y, x0, y0, x1, y1) { var dx = x1 - x0, dy = y1 - y0, l = dx * dx + dy * dy, u = l ? borne(((x - x0) * dx + (y - y0) * dy) / l, 0, 1) : 0; return hyp(x - x0 - u * dx, y - y0 - u * dy); }

  /* ================================================================== 3. la carte */
  function creer(o) {
    var toile = o.toile, B = o.base, charge = o.charge, g = toile.getContext('2d', { alpha: false }) || toile.getContext('2d'), doc = toile.ownerDocument || root.document;
    var O = indexe(B), F = memoire.lignes, LIM = B.limites, C = {}, vivant = true, gele = false, L = 0, H = 0, D = 1, E = 1;      // L, H : taille en pixels CSS ; D : densité ; E : textes un peu plus grands sur un grand écran
    var V = { x: 200000, z: -700000, mpp: 0 }, marges = o.marges || { h: 0, d: 0, b: 0, g: 0 };
    var etat = { plan: null, position: null, suivant: null, trace: null, choisi: null, depart: null, arrivee: null, sens: null, avion: null, nuit: !!o.nuit, voiles: null };
    var calme = !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var image = 0, raf = 0, sale = false, avant = 0, minuteurs = {};

    /* ---------- l’horloge : une image seulement s’il y a quelque chose à dessiner ---------- */
    function plusTard(f) { return root.requestAnimationFrame ? root.requestAnimationFrame(f) : setTimeout(f, 16); }
    function demande() { sale = true; if (!raf && vivant && L) raf = plusTard(tic); }
    function tic() {
      raf = 0; if (!vivant || !L) return;
      var t = maintenant(), dt = borne(t - avant, 0, 50), bouge = avance(t, dt); avant = t;
      if (sale || bouge) { sale = false; if (dessine(t, dt)) sale = true; }
      if ((bouge || sale) && !raf) raf = plusTard(tic);
    }
    function endort() { if (raf) { (root.cancelAnimationFrame || clearTimeout)(raf); raf = 0; } }
    function dans(c, ms, f) { clearTimeout(minuteurs[c]); minuteurs[c] = setTimeout(function () { delete minuteurs[c]; if (vivant) f(); }, ms); }
    function oublieDans(c) { clearTimeout(minuteurs[c]); delete minuteurs[c]; }

    /* ================================================================ 3.1 la vue */
    /* cadre : le dernier cadrage demandé, refait si la toile change de taille et que le joueur n’a encore touché à rien */
    var anim = null, elan = null, cadre = null, suit = false, suspendu = false;      // suspendu : la carte suivait l’avion, une fiche ouverte l’en empêche
    function mppMax() {
      var l = (LIM.x1 - LIM.x0) / L, h = (LIM.z1 - LIM.z0) / H;
      return Math.min(MPP0 * 2, Math.max(l, h), Math.max(Math.min(l, h), 4300000 / Math.min(L, H)));
    }
    function borneVue(v) {
      v.mpp = borne(v.mpp, MPP_MIN, mppMax());
      var dx = Math.min(L * v.mpp * .3, (LIM.x1 - LIM.x0) / 2), dz = Math.min(H * v.mpp * .3, (LIM.z1 - LIM.z0) / 2);
      v.x = borne(v.x, LIM.x0 + dx, LIM.x1 - dx); v.z = borne(v.z, LIM.z0 + dz, LIM.z1 - dz);
      return v;
    }
    function ex(x) { return (x - V.x) / V.mpp + L / 2; }
    function ey(z) { return (z - V.z) / V.mpp + H / 2; }
    function monde(x, y) { return { x: V.x + (x - L / 2) * V.mpp, z: V.z + (y - H / 2) * V.mpp }; }
    function centreX() { return (L + marges.g - marges.d) / 2; }
    function centreY() { return (H + marges.h - marges.b) / 2; }
    function pose(x, z, mpp) { V.x = x; V.z = z; V.mpp = mpp; borneVue(V); demande(); }
    /* zoom de k autour d’un point de l’écran : tout de suite, ou en douceur (les appuis répétés s’ajoutent) */
    function zoomeSur(k, x, y) { var m = borne(V.mpp / k, MPP_MIN, mppMax()), a = monde(x, y); pose(a.x - (x - L / 2) * m, a.z - (y - H / 2) * m, m); }
    function glisseZoom(k, x, y, ms) {
      var but = borne((anim && anim.but || V.mpp) / k, MPP_MIN, mppMax()), a = monde(x, y);
      elan = null; anim = { t0: maintenant(), ms: calme ? 1 : ms || 260, de: V.mpp, but: but, a: a, x: x, y: y }; demande();
    }
    /* d’une vue à l’autre en prenant de la hauteur au passage (van Wijk et Nuij) : on voit d’où l’on part et où l’on arrive */
    function vole(but) {
      var w = Math.max(L, H), r = 1.42, w0 = V.mpp * w, w1 = but.mpp * w, x0 = V.x, z0 = V.z, dx = but.x - x0, dz = but.z - z0, u1 = hyp(dx, dz), court = u1 < w0 * 1e-3, r0 = 0, S;
      function b(i) { var c = (w1 * w1 - w0 * w0 + (i ? -1 : 1) * r * r * r * r * u1 * u1) / (2 * (i ? w1 : w0) * r * r * u1); return Math.log(Math.sqrt(c * c + 1) - c); }
      function ch(v) { return (Math.exp(v) + Math.exp(-v)) / 2; }
      function th(v) { return 1 - 2 / (Math.exp(2 * v) + 1); }
      if (court) S = Math.abs(Math.log(w1 / w0)) / r; else { r0 = b(0); S = (b(1) - r0) / r; }
      if (!(S > 1e-3) || calme) { anim = elan = null; pose(but.x, but.z, but.mpp); return; }
      elan = null;
      anim = { t0: maintenant(), ms: borne(S * 430, 260, 1300), fin: but, vol: function (e) {
        var s = e * S, k;
        if (court) return { x: x0 + dx * e, z: z0 + dz * e, mpp: V0(e) };
        k = w0 / (r * r) * (ch(r0) * th(r * s + r0) - (Math.exp(r0) - Math.exp(-r0)) / 2) / u1;
        return { x: x0 + dx * k, z: z0 + dz * k, mpp: w0 * ch(r0) / ch(r * s + r0) / w };
      } };
      function V0(e) { return w0 * Math.pow(w1 / w0, e) / w; }
      demande();
    }
    function avance(t, dt) {
      var e, m;
      if (anim) {
        e = Math.min(1, (t - anim.t0) / anim.ms);
        if (!anim.vol) { m = anim.de * Math.pow(anim.but / anim.de, doux(e)); V.mpp = m; V.x = anim.a.x - (anim.x - L / 2) * m; V.z = anim.a.z - (anim.y - H / 2) * m; }
        else { m = e < 1 ? anim.vol(e < .5 ? 2 * e * e : 1 - 2 * (1 - e) * (1 - e)) : anim.fin; V.x = m.x; V.z = m.z; V.mpp = m.mpp; }
        if (e >= 1 || !anim.vol) borneVue(V);
        if (e >= 1) anim = null;
        return true;
      }
      if (elan) {
        V.x -= elan.x * dt * V.mpp; V.z -= elan.y * dt * V.mpp; e = Math.exp(-dt / 340); elan.x *= e; elan.y *= e;
        if (elan.z) { zoomeSur(Math.exp(elan.z * dt), elan.cx, elan.cy); elan.z *= Math.exp(-dt / 100); if (Math.abs(elan.z) < 1e-4) elan.z = 0; }
        borneVue(V); if (hyp(elan.x, elan.y) < .015 && !elan.z) elan = null;
        return true;
      }
      if (suit && etat.position && !doigts.length) { V.x = etat.position.x - (centreX() - L / 2) * V.mpp; V.z = etat.position.z - (centreY() - H / 2) * V.mpp; borneVue(V); }
      return false;
    }
    /* un panneau vient de couvrir un bord de la carte : l’aéroport choisi reste en vue à côté. La vue glisse juste assez pour cela ; s’il se voit déjà, elle ne bouge pas */
    function decouvre(a, m) {
      var v = anim && anim.fin || V, x = (a.x - v.x) / v.mpp + L / 2, y = (a.z - v.z) / v.mpp + H / 2, cx = centreX(), cy = centreY(), tout = !!cadre || suit;
      function bord(k) { return tout || marges[k] > m[k] ? marges[k] + 8 : 0; }        // sur une vue immobile, seul un bord qui avance peut le cacher
      if (x >= bord('g') && x <= L - bord('d') && y >= bord('h') && y <= H - bord('b')) return;
      x -= borne(x, Math.min(cx, marges.g + 46), Math.max(cx, L - marges.d - 46)); y -= borne(y, Math.min(cy, marges.h + 40), Math.max(cy, H - marges.b - 30));
      suspendu = suit; suit = false; vole(borneVue({ x: v.x + x * v.mpp, z: v.z + y * v.mpp, mpp: v.mpp }));
    }
    function vueDe(points, marge) {
      var x0 = 1e12, x1 = -1e12, z0 = 1e12, z1 = -1e12, k, mpp;
      for (k = 0; k < points.length; k++) { x0 = Math.min(x0, points[k].x); x1 = Math.max(x1, points[k].x); z0 = Math.min(z0, points[k].z); z1 = Math.max(z1, points[k].z); }
      if (!(x1 >= x0) || !(z1 >= z0)) return null;
      mpp = Math.max((x1 - x0) / Math.max(40, L - marges.g - marges.d - 2 * marge), (z1 - z0) / Math.max(40, H - marges.h - marges.b - 2 * marge));
      mpp = borne(mpp < 1 ? 90 : mpp, 8, mppMax());                                  // un seul point : 35 km autour, sur un téléphone
      return borneVue({ x: (x0 + x1) / 2 - (centreX() - L / 2) * mpp, z: (z0 + z1) / 2 - (centreY() - H / 2) * mpp, mpp: mpp });
    }

    /* ================================================================ 3.2 les photos */
    var tuiles = {}, octets = 0, enCours = {}, nCours = 0, vides = {}, rates = {}, voulues = {}, posees = 0, brume = memoire.voile && peintVoile(), brumeT = 0;
    function cle(n, i, j) { return n + '/' + i + '/' + j; }
    function ferme(im) { if (im && im.close) { try { im.close(); } catch (e) { /* déjà fermée */ } } }
    function oublie(t) { if (tuiles[t.cle] === t) { delete tuiles[t.cle]; octets -= t.octets; ferme(t.im); } }
    /* il faut de la place : la photo vue il y a le plus longtemps s’en va, jamais une de l’image en cours ; ce que les textes prennent en trop, elles le rendent */
    function place(besoin) {
      var k, t, v;
      while (octets + besoin > MAX_PHOTOS - Math.max(0, octetsT - MAX_TIMBRES)) {
        for (v = null, k = 0, t = Object.keys(tuiles); k < t.length; k++) if (tuiles[t[k]].vue < image && (!v || tuiles[t[k]].vue < v.vue || tuiles[t[k]].vue === v.vue && tuiles[t[k]].n < v.n)) v = tuiles[t[k]];
        if (!v) return false;
        oublie(v);
      }
      return true;
    }
    function recoit(n, i, j, l) {
      for (var k = 0, im, c, taille; k < 4; k++) {
        im = l && l[k]; if (!im || im === 'mer') continue;
        c = cle(n - 1, 2 * i + (k & 1), 2 * j + (k >> 1)); taille = (im.width || 512) * (im.height || 512) * 4;
        if (n === 10) { mappemonde(2 * i + (k & 1), 2 * j + (k >> 1), im); temoigne(2 * i + (k & 1), 2 * j + (k >> 1), im); }
        if (tuiles[c] || !place(taille)) { ferme(im); continue; }
        tuiles[c] = { cle: c, n: n - 1, i: 2 * i + (k & 1), j: 2 * j + (k >> 1), im: im, octets: taille, vue: image - 1, t0: maintenant() }; octets += taille;
      }
    }
    function demandeFamille(c, q) {
      var moi = enCours[c] = { ctl: root.AbortController ? new root.AbortController() : null }, p;
      nCours++;
      function finie() { if (enCours[c] !== moi) return false; delete enCours[c]; nCours--; return true; }
      try { p = charge.images(q.n, q.i, q.j, { signal: moi.ctl && moi.ctl.signal, priorite: q.p }); } catch (e) { p = Promise.reject(e); }
      p.then(function (l) {
        if (!finie()) { (l || []).forEach(function (im) { if (im !== 'mer') ferme(im); }); return; }
        delete rates[c]; recoit(q.n, q.i, q.j, l); demande();
      }, function (e) {
        if (!finie()) return;
        if (e && e.code === 'absent') vides[c] = true;
        else { rates[c] = { fois: (rates[c] ? rates[c].fois : 0) + 1, t: maintenant() }; dans('photos', 3100, demande); }          // on redemandera : après 3, 6, 12, 24 secondes
        demande();
      });
    }
    function abandonne(c) { var q = enCours[c]; delete enCours[c]; nCours--; if (q.ctl) { try { q.ctl.abort(); } catch (e) { /* sans importance */ } } }
    /* cette tuile est voulue : on demandera la famille qui la porte ; p, le plus petit passe d’abord */
    function veut(n, i, j, p) {
      var c = cle(n + 1, i >> 1, j >> 1), r = rates[c];
      if (vides[c]) { if (n < 9 && !tuiles[cle(n + 1, i >> 1, j >> 1)]) veut(n + 1, i >> 1, j >> 1, p); return; }      // un téléphone qui ne lit pas ces photos-là : l’étage du dessus
      if (r && maintenant() - r.t < 3000 * Math.pow(2, Math.min(r.fois, 4) - 1)) { if (!minuteurs.photos) dans('photos', 3100, demande); return; }
      if (!voulues[c]) voulues[c] = { n: n + 1, i: i >> 1, j: j >> 1, p: p }; else if (p < voulues[c].p) voulues[c].p = p;
    }
    function lance() {
      var c, l = [], k;
      for (c in enCours) if (!voulues[c]) abandonne(c);
      for (c in voulues) if (!enCours[c]) l.push(c);
      l.sort(function (a, b) { return voulues[a].p - voulues[b].p; });
      for (k = 0; k < l.length && nCours < DEMANDES; k++) demandeFamille(l[k], voulues[l[k]]);
    }
    function rang(X, c) { return Math.floor(X / c); }
    function niveau(mpp) {
      var n = borne(Math.round(log2(mpp / D / 8) + .1 + .42 * log2(D)), 0, 9), c;
      while (n < 9) { c = 4096 * Math.pow(2, n) / mpp; if ((Math.floor(L / c) + 2) * (Math.floor(H / c) + 2) <= 24) break; n++; }
      return n;
    }
    /* ce qu’il faut pour une vue : fait(n, i, j, état, distance au centre) pour chaque carré de l’étage qui convient, l’étage du dessus quand il n’y a rien de plus fin */
    function carreaux(v, fait) {
      var n = niveau(v.mpp), c = 4096 * Math.pow(2, n), i1 = rang(v.x + L / 2 * v.mpp, c), j1 = rang(v.z + H / 2 * v.mpp, c), i, j, m, e;
      for (j = rang(v.z - H / 2 * v.mpp, c); j <= j1; j++) for (i = rang(v.x - L / 2 * v.mpp, c); i <= i1; i++) {
        for (m = n, e = 0; m < 10; m++) { e = B.tuile(m, i >> (m - n), j >> (m - n)); if (e) break; }
        if (e) fait(m, i >> (m - n), j >> (m - n), e, hyp(i + .5 - v.x / c, j + .5 - v.z / c));
      }
    }
    function photos(t) {
      var x0 = V.x - L / 2 * V.mpp, z0 = V.z - H / 2 * V.mpp, s = D / V.mpp, etages = [], mers = [], encore = false, nu = false, loin = anim && anim.vol, k, e, q, a, b, c;
      for (k = 0; k < 10; k++) etages.push([]);
      voulues = {};
      function garde(q) { if (q.vue !== image) { q.vue = image; etages[q.n].push(q); } }
      function opaque(q) { return gele || t - q.t0 >= 240; }
      /* des socles plus grossiers, toujours là : ils servent pendant que l’on glisse ou que l’on s’éloigne */
      function socles(m, i, j) {
        for (var k = m + 2, c; k < 10; k = k < 7 ? 7 : k + 1) { c = tuiles[cle(k, i >> (k - m), j >> (k - m))]; if (c) c.vue = Math.max(c.vue, image - .5); else if (B.tuile(k, i >> (k - m), j >> (k - m)) === 2) veut(k, i >> (k - m), j >> (k - m), k < 7 ? 14 : 9 - k); }
      }
      carreaux(V, function (m, i, j, e, d) {
        var q = tuiles[cle(m, i, j)], k, f;
        if (e === 1) { mers.push([m, i, j]); return; }
        if (q) garde(q); else if (!loin) veut(m, i, j, 10 + d);
        if (!q || !opaque(q)) {
          if (q) encore = true;
          else for (k = 0; k < 4 && m > 0; k++) { f = tuiles[cle(m - 1, 2 * i + (k & 1), 2 * j + (k >> 1))]; if (f) garde(f); }           // on vient de s’éloigner : les filles sont encore là
          for (k = m + 1; k < 10; k++) { f = tuiles[cle(k, i >> (k - m), j >> (k - m))]; if (f) { garde(f); if (opaque(f)) break; encore = true; } }
          if (k > 9) nu = true;
        }
        socles(m, i, j);
      });
      if (loin) carreaux(anim.fin, function (m, i, j, e, d) { if (e === 2) { if (tuiles[cle(m, i, j)]) tuiles[cle(m, i, j)].vue = image - .5; else veut(m, i, j, 10 + d); } });     // en route vers ailleurs : on prépare l’arrivée
      if (brume === null) { temoins = temoins || cherche(); brumeT = t; brume = temoins ? fabriqueBrume() : memoire.voile = false; if (brume !== null && temoins) { temoins.c.width = temoins.c.height = 0; temoins = null; } }
      lance();
      g.setTransform(1, 0, 0, 1, 0, 0); g.globalAlpha = 1; g.fillStyle = MER; g.fillRect(0, 0, toile.width, toile.height);
      if (nu && memoire.globe) etire(memoire.globe, 1);
      function bord(v, o, c) { return Math.round((v * c - o) * s); }
      for (k = 9, posees = 0; k >= 0; k--) {
        c = 4096 * Math.pow(2, k);
        for (e = 0; e < etages[k].length; e++, posees++) { q = etages[k][e]; a = bord(q.i, x0, c); b = bord(q.j, z0, c); g.globalAlpha = opaque(q) ? 1 : (t - q.t0) / 240; g.drawImage(q.im, a, b, bord(q.i + 1, x0, c) - a, bord(q.j + 1, z0, c) - b); }
        g.globalAlpha = 1;
        for (e = 0; e < mers.length; e++) if (mers[e][0] === k) { a = bord(mers[e][1], x0, c); b = bord(mers[e][2], z0, c); g.fillRect(a, b, bord(mers[e][1] + 1, x0, c) - a, bord(mers[e][2] + 1, z0, c) - b); }
      }
      place(0);
      if (brume) { e = Math.min(1, (t - brumeT) / 300); if (e < 1) encore = true; etire(brume, gele ? 1 : e); }
      return encore;
    }
    /* une image du monde entier, 512 points de 16 km, posée sous ou sur les photos */
    function etire(im, alpha) {
      var c = V.mpp / 16384, a = (V.x - L / 2 * V.mpp + MONDE) / 16384, b = (V.z - H / 2 * V.mpp + MONDE) / 16384, x0 = Math.max(0, a), y0 = Math.max(0, b), x1 = Math.min(512, a + L * c), y1 = Math.min(512, b + H * c);
      if (x1 <= x0 || y1 <= y0) return;
      g.globalAlpha = alpha; g.drawImage(im, x0, y0, x1 - x0, y1 - y0, (x0 - a) / c * D, (y0 - b) / c * D, (x1 - x0) / c * D, (y1 - y0) / c * D); g.globalAlpha = 1;
    }
    /* la mappemonde : les photos du dernier étage, en tout petit, pour les premiers instants de chaque voyage */
    function mappemonde(i, j, im) {
      var q = memoire.globe ? { c: memoire.globe, x: memoire.globe.getContext('2d') } : feuille(512, 512); if (!q) return;
      memoire.globe = q.c; q.x.drawImage(im, 128 * i + 256, 128 * j + 256, 128, 128);
    }
    function feuille(l, h, lue) { var t = doc && doc.createElement && doc.createElement('canvas'), x; if (!t) return null; t.width = l; t.height = h; x = t.getContext('2d', lue ? { willReadFrequently: true } : undefined); return x && { c: t, x: x }; }
    /*
     * Là où les photos s’arrêtent en plein continent (l’est de la Russie, le sud du Sahara), la terre se fond dans la mer au lieu de finir en marches d’escalier.
     * Entre un carré de 131 km photographié et un voisin qui ne l’est pas, on regarde les huit derniers kilomètres : une coupure y montre de la terre sur toute sa longueur,
     * une vraie côte jamais. Ces témoins se prennent à mesure que passent les quelques photos du dernier étage, puis le voile se fait en une fois.
     */
    var temoins = null;
    function couvert(i, j) { for (var m = 5, e; m < 10; m++) { e = B.tuile(m, i >> (m - 5), j >> (m - 5)); if (e) return e === 2; } return false; }

    function cherche() {
      var i, j, k, q = feuille(1024, 512, true), l = [], reste = {};
      for (j = -32; j < 32; j++) for (i = -32; i < 32; i++) if (couvert(i, j)) for (k = 0; k < 4; k++) if (!couvert(i + [1, -1, 0, 0][k], j + [0, 0, 1, -1][k]) && l.length < 512) { l.push([i, j, k]); reste[cle(9, i >> 4, j >> 4)] = [i >> 4, j >> 4]; }
      return q && { c: q.c, x: q.x, l: l, reste: reste };
    }
    /* les bords d’une photo du dernier étage : 512 points pour 2 097 km, 32 par carré */
    function temoigne(i, j, im) {
      var k, q, u = im.width / 512; if (!temoins || !temoins.reste[cle(9, i, j)]) return;
      for (k = 0; k < temoins.l.length; k++) { q = temoins.l[k]; if (q[0] >> 4 === i && q[1] >> 4 === j) temoins.x.drawImage(im, ((q[0] & 15) * 32 + (q[2] ? 0 : 30)) * u, ((q[1] & 15) * 32 + (q[2] === 2 ? 30 : 0)) * u, (q[2] < 2 ? 2 : 32) * u, (q[2] < 2 ? 32 : 2) * u, k % 32 * 32, (k >> 5) * 32, q[2] < 2 ? 2 : 32, q[2] < 2 ? 32 : 2); }
      delete temoins.reste[cle(9, i, j)];
    }
    /* null : il manque encore des témoins ; false : rien à voiler, ou impossible ici */
    function fabriqueBrume() {
      var n = 512, k, u, v, a, b, q, d, r = 13, voile, touche = false;
      for (k in temoins.reste) { q = temoins.reste[k]; veut(9, q[0], q[1], 40); }
      if (q) return null;
      memoire.voile = false;
      try { d = temoins.x.getImageData(0, 0, 2 * n, n).data; } catch (e) { return false; }
      voile = new Float32Array(n * n);
      function pose(u, v) { for (var b = Math.max(0, v - r); b <= Math.min(n - 1, v + r); b++) for (var a = Math.max(0, u - r); a <= Math.min(n - 1, u + r); a++) { var e = 1 - hyp(a - u, b - v) / r; if (e > 0) voile[b * n + a] = Math.max(voile[b * n + a], e * e * (3 - 2 * e)); } }
      for (k = 0; k < temoins.l.length; k++) {
        q = temoins.l[k];
        for (v = 0, b = 0; b < (q[2] < 2 ? 32 : 2); b++) for (a = 0; a < (q[2] < 2 ? 2 : 32); a++) { u = 4 * (((k >> 5) * 32 + b) * 2 * n + k % 32 * 32 + a); if (Math.abs(d[u] - 14) + Math.abs(d[u + 1] - 43) + Math.abs(d[u + 2] - 64) > 40) v++; }
        if (v > 50) for (touche = true, u = 0; u < 8; u++) pose(8 * q[0] + 256 + [8, -1, u, u][q[2]], 8 * q[1] + 256 + [u, u, 8, -1][q[2]]);
      }
      if (!touche) return false;
      memoire.voile = new Uint8ClampedArray(n * n); for (v = 0; v < n * n; v++) memoire.voile[v] = voile[v] * 290;
      return peintVoile();
    }
    function peintVoile() {
      var n = 512, q = feuille(n, n), f, v, b; if (!q) return false;
      f = q.x.createImageData(n, n);
      for (v = 0; v < n * n; v++) { b = 4 * v; f.data[b] = 14; f.data[b + 1] = 43; f.data[b + 2] = 64; f.data[b + 3] = memoire.voile[v]; }
      q.x.putImageData(f, 0, 0);
      return q.c;
    }
    /*
     * Au retour d’une autre application, on redessine. Et s’il a manqué de mémoire, un téléphone a vidé les toiles et les photos : la nôtre est toute noire, ce qu’une carte n’est jamais ;
     * on reprend tout. Il s’en rend parfois compte un peu plus tard : on regarde deux fois.
     */
    function noire() {
      var q = image ? feuille(8, 1, true) : null, d, k; if (!q) return false;
      try { q.x.drawImage(toile, 0, toile.height >> 1, toile.width, 1, 0, 0, 8, 1); d = q.x.getImageData(0, 0, 8, 1).data; } catch (e) { return false; }
      for (k = 0; k < 32; k++) if (k % 4 < 3 && d[k]) return false;
      return true;
    }
    function reprend() {
      if (!L || !H) return;
      if (noire()) { for (var k in tuiles) oublie(tuiles[k]); videTimbres(1e9); memoire.globe = temoins = null; if (brume) brume = peintVoile(); }
      demande();
    }
    function retour() { if (doc.hidden) return; reprend(); dans('retour', 900, reprend); }

    /* ================================================================ 3.3 les noms : la place de chacun, palier par palier */
    /* places[p][i] : 0 pas encore cherchée, 1 pas de place, 2 + k montré dans la position k ; voisins[p][i] : 1 + l’aéroport tout contre cette ville */
    var places, voisins, boites, etales, large, haut, lignes, rangees, nRangees, alpha, cible, position, actifs, timbres = {}, octetsT = 0, courts = {}, emprises = {}, lettres = false;
    function videNoms() {
      replace(); etales = []; large = new Float32Array(O.n); haut = new Float32Array(O.n); lignes = [];
      alpha = new Float32Array(O.n); cible = new Uint32Array(O.n); position = new Uint8Array(O.n); actifs = [];
      videTimbres(1e9);
    }
    /* t corps, g graisse, f famille, c couleur, e espace entre les lettres, i penché */
    function style(i) {
      var k = O.ref[i], r;
      switch (O.type[i]) {
        case PAYS: r = O.de[i]; return { t: r < 1 ? 14 : r < 5 ? 13.5 : 12.5, g: 600, f: TITRE, c: '#ffffff', e: r < 5 ? 1.7 : 1.1 };
        case EAU: r = B.reperes.rang[k]; return { t: r < 1 ? 15 : r < 2 ? 14 : 13, g: 700, f: TEXTE, c: '#a9d8f8', e: r < 2 ? 1 : .3, i: true };
        case VILLE: r = B.villes.rang[k]; return { t: (B.villes.capitale[k] && r ? 1 : 0) + [14.5, 14, 13.5, 13, 12, 12][r], g: r < 2 || B.villes.capitale[k] ? 900 : r < 4 ? 800 : 700, f: TEXTE, c: r < 4 ? '#ffffff' : '#e3eaf2', e: 0 };
        case NOM: case NOMPRES: r = B.aeroports[k].genre; return { t: [12.5, 13, 13.5][r] + (O.type[i] === NOMPRES ? 1 : 0), g: 800, f: TEXTE, c: '#cde9ff', e: 0 };
        case LIEU: return { t: 13, g: 800, f: TEXTE, c: '#ffffff', e: 0 };
        case SOMMET: return { t: B.reperes.rang[k] < 2 ? 13 : 12.5, g: 800, f: TEXTE, c: '#ffeccb', e: 0 };
        case LAC: return { t: 12.5, g: 700, f: TEXTE, c: '#b9e0fa', e: 0, i: true };
        case MASSIF: return { t: 12.5, g: 800, f: TEXTE, c: '#f6e6c6', e: 2 };
        default: return { t: 12.5, g: 700, f: TEXTE, c: '#eef6e4', e: .2, i: true };
      }
    }
    function police(s, corps) { return (s.i ? 'italic ' : '') + s.g + ' ' + corps + 'px ' + s.f; }
    function nomDe(i) {
      var k = O.ref[i];
      switch (O.type[i]) { case PAYS: return B.pays.nom(k); case VILLE: return B.villes.nom(k); case LIEU: return B.lieu(B.aeroports[k]); case NOM: case NOMPRES: case AERO: return B.titre(B.aeroports[k]); default: return B.reperes.nom(k); }
    }
    /* largeur d’un texte : la somme de celles de ses lettres, assez juste pour réserver la place, mille fois moins cher que de mesurer 45 000 noms */
    function mesure(s, t) { for (var T = table(s), w = 0, k = 0; k < t.length; k++) w += lettre(T, s, t[k]); return (w * s.t + s.e * t.length) * E; }
    function table(s) { var c = (s.i ? 'i' : '') + s.g + s.f; return LETTRES[c] || (LETTRES[c] = {}); }
    function lettre(T, s, l) { if (T[l] === undefined) { g.font = police(s, 100); T[l] = g.measureText(l).width / 100; } return T[l]; }
    function prend(i) {
      if (large[i]) return;
      var s = style(i), T = O.type[i], t = nomDe(i), k = O.ref[i], l = T === PAYS || T === MASSIF ? coupe(t.toUpperCase(), T === PAYS ? 10 : 13) : coupe(t, T === EAU ? 14 : 17), w = 0, u;
      for (u = 0; u < l.length; u++) w = Math.max(w, mesure(s, l[u]));
      if (T === SOMMET && B.reperes.alt[k]) l = l.concat(nombre(B.reperes.alt[k]) + NBSP + 'm');
      if (T === NOMPRES) { u = B.aeroports[k]; l = l.concat(u.id + ' · ' + nombre(emprise(u).longueur) + NBSP + 'm'); }
      if (SOUS[T]) w = Math.max(w, mesure(SOUS[T], l[l.length - 1]));
      lignes[i] = l; large[i] = w + 2; haut[i] = l.length * s.t * E * 1.14 + 1;
    }
    var SOUS = {};                                                                     // la dernière ligne d’un sommet, son altitude, et celle d’un aéroport, son code et sa plus longue piste
    SOUS[SOMMET] = { t: 12, g: 700, f: TEXTE, c: '#ffdca3', e: 0 }; SOUS[NOMPRES] = { t: 12.5, g: 700, f: TEXTE, c: '#ffffff', e: 0 };
    function genre(i) { return B.aeroports[O.ref[i]].genre; }
    /* le nom d’un aéroport, sous l’une de ses trois formes : il ne se montre qu’avec son rond, et s’efface quand une étiquette le dit déjà */
    function nomme(T) { return T === NOM || T === NOMPRES || T === LIEU; }
    function rayon(gr, p) { return E * ([4.2, 5.2, 6.4][gr] + borne(log2(9000 / MPP[p]) / 3, 0, 1) * [1.4, 2.3, 3.4][gr]); }
    function ecart(p) { var m = MPP[p]; return E * (m > 7000 ? 36 : m > 3500 ? 33 : m > 1700 ? 30 : m > 300 ? 27 : 24); }
    /* les pistes d’un aéroport, prêtes à dessiner : emprise, plus grande longueur, orientation, en dur ou non */
    function emprise(a) {
      var e = emprises[a.id], l, k, q, m = null; if (e) return e;
      l = B.pistes(a); e = { l: l, x0: a.x, x1: a.x, z0: a.z, z1: a.z, cap: 0, longueur: 0, dur: false };
      for (k = 0; k < l.length; k++) {
        q = l[k]; if (!m || q.longueur > m.longueur) m = q; if (q.surface === 'dur') e.dur = true;
        e.x0 = Math.min(e.x0, q.a.x, q.b.x); e.x1 = Math.max(e.x1, q.a.x, q.b.x); e.z0 = Math.min(e.z0, q.a.z, q.b.z); e.z1 = Math.max(e.z1, q.a.z, q.b.z);
      }
      if (m) { e.cap = m.cap; e.longueur = m.longueur; }
      return (emprises[a.id] = e);
    }
    /* la place que prend l’objet i autour de son point, en pixels, dans sa position k : 0 à droite, 1 à gauche, 2 dessous, 3 dessus, 4 à 7 dessous puis dessus mais de biais, 8 à 11 à droite puis à gauche mais un cran plus bas ou plus haut ; les noms couchés sur une région se décalent un peu */
    var LATERAL = { 2: [0, 1, 2, 3, 4, 5, 6, 7], 4: [0, 1, 2, 3, 4, 5, 6, 7], 5: [3, 2, 0, 1], 6: [0, 1, 2, 3], 10: [0, 1, 2, 3], 11: [0, 1, 2, 3, 4, 5, 6, 7] }, VERS = [0, 1, 2, 3, 2, 2, 3, 3, 0, 0, 1, 1], DECALES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], DE_PRES = 7;      // à partir de ce palier (1 450 m par pixel), les ronds n’ont plus de coins et les noms ont quatre places de plus
    var JEU = { 1: [1700, 350, 60, 25, 10], 9: [250, 150, 80, 40, 20] }, SUR_TERRE = decalages([0, .3, .6, 1.2, 1.8], [0, 1, 1.8, 2.7]), EN_MER = decalages([0, .3, .6, 1, 1.4, 1.9, 2.5], [0, .5, 1, 1.5, 2.1, 2.8, 3.6, 4.5, 5.5]);
    function decalages(a, b) {
      var l = []; a.forEach(function (u) { b.forEach(function (v) { [[u, v], [-u, v], [u, -v], [-u, -v]].forEach(function (q, k) { if ((u || !(k & 1)) && (v || k < 2)) l.push(q); }); }); });
      return l.sort(function (u, v) { return hyp(5 * u[0], u[1]) - hyp(5 * v[0], v[1]); });
    }
    /* de combien un nom couché peut s’écarter de son point sans tromper : une ligne de texte, ou bien, en mètres, selon la taille du pays, de la mer ou du massif ; jamais plus de 260 pixels */
    function jeu(p, i) {
      var T = O.type[i], k = O.ref[i], h = haut[i];
      return Math.min(260 * E, Math.max(h * 1.01, T === PAYS ? Math.max(O.etendue[k] * .4 / MPP[p], Math.min(h * 1.85, 70000 / MPP[p])) : JEU[T] ? JEU[T][Math.min(B.reperes.rang[k], 4)] * 1000 / MPP[p] : 0));
    }
    function couches(p, i) { for (var h = haut[i], j = jeu(p, i), r = [], q = 0, l = O.type[i] === EAU ? EN_MER : SUR_TERRE; q < l.length; q++) if (hyp(l[q][0] * large[i], l[q][1] * h) <= j) r.push(q); return r; }
    /* les noms couchés d’un palier, et jusqu’où chacun peut s’étendre autour de son point (mètres) */
    function etale(p) {
      if (etales[p]) return etales[p];
      var l = grille(O, p).larges, r = { l: l, x: new Float64Array(l.length), z: new Float64Array(l.length) }, k, e;
      for (k = 0; k < l.length; k++) { prend(l[k]); e = jeu(p, l[k]); r.x[k] = (large[l[k]] / 2 + e + 18) * MPP[p]; r.z[k] = (haut[l[k]] / 2 + e + 18) * MPP[p]; }
      return (etales[p] = r);
    }
    /* le nom d’une grande mer ne se montre que là où elle peut le porter (une petite île, un bout de côte ne comptent pas), et où l’on irait de son point tout droit sans toucher terre ; les détroits et les fjords, eux, sont toujours plus étroits que leur nom */
    function surLEau(p, i, k) {
      var b = boite(p, i, k, [0, 0, 0, 0], MPP[p]), m = MPP[p], x = O.x[i], z = O.z[i], w = (b[2] - b[0]) * m / 6, terre = 0, u, y;
      if (B.sommet(x, z, x + (b[0] + b[2]) / 2 * m, z + (b[1] + b[3]) / 2 * m)) return false;
      for (x += b[0] * m, u = 0; u < 30 && terre < 3; u++) { y = z + (b[1] + (b[3] - b[1]) * (.1 + .2 * Math.floor(u / 6))) * m; if (B.sommet(x + u % 6 * w, y, x + (u % 6 + 1) * w, y) > 40) terre++; }
      return terre < 3;
    }
    /* le milieu du nom d’un pays reste chez lui : l’aéroport le plus proche en est (les tout petits pays n’en ont pas assez pour le dire) */
    function chezLui(p, i, k) {
      var q = O.ref[i], x = O.x[i] + SUR_TERRE[k][0] * large[i] * MPP[p], z = O.z[i] + SUR_TERRE[k][1] * haut[i] * MPP[p], l;
      if (!O.etendue[q]) return true;
      l = B.pres(x, z, 60000, 1); if (!l.length) l = B.pres(x, z, 300000, 1);
      return !!l.length && l[0].a.pays === B.pays.code(q);
    }
    function boite(p, i, k, r, m) {
      var T = O.type[i], c = VERS[k], w, h, d, e, v, a, b, s, u;
      if (T === AERO) { d = rayon(genre(i), p) + 1; r[0] = r[1] = -d; r[2] = r[3] = d; return r; }
      prend(i); w = large[i]; h = haut[i];
      if (!LATERAL[T]) { e = (T === EAU ? EN_MER : SUR_TERRE)[k]; a = e[0] * w; b = e[1] * h; r[0] = a - w / 2; r[2] = a + w / 2; r[1] = b - h / 2; r[3] = b + h / 2; return r; }
      d = T === NOM || T === LIEU ? rayon(genre(i), p) + 3 : T === SOMMET ? 8 : 6; s = k < 4 ? 0 : (k & 1 ? -1 : 1) * (k > 7 ? h * .38 : Math.max(0, w / 2 - 7));
      if (T === NOMPRES) {                                                           // au-delà des pistes dessinées à l’échelle (m : le zoom exact) et de leurs numéros
        e = emprise(a = B.aeroports[O.ref[i]]); d = 22 + (k === 0 ? e.x1 - a.x : k === 1 ? a.x - e.x0 : k === 2 ? e.z1 - a.z : a.z - e.z0) / m;
      } else if (T === VILLE && (v = voisins[p][i] - 1) >= 0) {                       // un aéroport tout contre : le nom se pose derrière lui
        a = (O.x[v] - O.x[i]) / MPP[p]; b = (O.z[v] - O.z[i]) / MPP[p]; e = rayon(genre(v), p) + 4.2;
        u = c === 0 ? a : c === 1 ? -a : c === 2 ? b : -b;                            // de combien il dépasse de ce côté ; un peu plus à l’autre bout du palier
        if (Math.abs((c < 2 ? b : a) - s) < e + (c < 2 ? h : w) / 2) d = Math.max(d, e + (u > 0 ? u * SQ : u));
      }
      if (c < 2) { r[0] = c ? -d - w : d; r[2] = r[0] + w; r[1] = s - h / 2; r[3] = s + h / 2; } else { r[0] = s - w / 2; r[2] = s + w / 2; r[1] = c === 2 ? d : -d - h; r[3] = r[1] + h; }
      return r;
    }
    /* le signe d’une ville, d’un sommet ou d’un cap : un point que nul nom ne doit couvrir (demi-côté) */
    function point(i) { var T = O.type[i]; return T === VILLE ? (B.villes.capitale[O.ref[i]] ? 5 : 3.5) : T === SOMMET ? 6 : T === CAP ? 3.5 : 0; }
    /* de quels côtés deux boîtes sont-elles séparées ? Elles se gênent si aucun côté ne vaut aux deux bouts du palier ; e : l’air que réclame la première */
    function cotes(a, b, x, z, e) { return (b[0] + x - a[2] >= 3 + e ? 1 : 0) | (a[0] - b[2] - x >= 3 + e ? 2 : 0) | (b[1] + z - a[3] >= 1 + e * .6 ? 4 : 0) | (a[1] - b[3] - z >= 1 + e * .6 ? 8 : 0); }
    function carre(d) { return [-d, -d, d, d]; }
    /* a et aL, b et bL : la même boîte aux deux bouts du palier ; (x, z) : de l’une à l’autre au premier bout */
    function gene(a, aL, b, bL, x, z, e) { return !(cotes(a, b, x, z, e) & cotes(aL, bL, x * SQ, z * SQ, e)); }
    /* de près, le rond d’un aéroport n’a pas de coins : un nom s’y glisse ; (x, z) : du nom au rond, de rayon d, au premier bout du palier, puis cinq fois de l’un à l’autre */
    function geneRond(b, bL, d, x, z, e) {
      for (var k = 0, q = b, t, u, v; k < 5; k++) { t = 1 + k * (SQ - 1) / 4; if (k > 3) q = bL; u = Math.max(q[0] - 2 - x * t, 0, x * t - q[2] - 2); v = Math.max(q[1] - z * t, 0, z * t - q[3]); if (u * u + v * v < (d + 1 + e) * (d + 1 + e)) return true; }
      return false;
    }
    /* et le point d’une ville peut toucher ce rond, pas se perdre dessous (Paris et Orly) ; d : de l’un à l’autre */
    function sous(q, d) { return d < q.b[2] + 1.5; }
    /* ce que l’objet i occupe au palier p dans sa position k : sa boîte aux deux bouts du palier, son point ; à l’échelle, un aéroport n’occupe que ses pistes */
    function tient(p, i, k) { var b = boite(p, i, k, [0, 0, 0, 0], MPP[p]), T = O.type[i]; return { b: b, bL: T === NOMPRES ? boite(p, i, k, [0, 0, 0, 0], MPP[p] / SQ) : b, s: point(i) ? carre(point(i)) : null, vol: T === AERO, pistes: T === AERO && p >= ECHELLE[genre(i)] }; }
    function surPistes(b, i, j, m) {
      for (var l = emprise(B.aeroports[O.ref[j]]).l, x = O.x[i], z = O.z[i], k = 0, s, q, e; k < l.length; k++) for (s = 0, q = l[k]; s < 2; s++) { e = s ? m / SQ : m; if (croise(b, (q.a.x - x) / e, (q.a.z - z) / e, (q.b.x - x) / e, (q.b.z - z) / e, 4)) return true; }
      return false;
    }

    /* la position de l’objet i au palier p, −1 s’il ne s’y montre pas */
    function ouEst(p, i) {
      if (p > O.a[i] || p < O.de[i]) return -1;
      var l = etage(p), k;
      if (!l[i]) { k = tente(p, i); if (tard) return -1; l[i] = 2 + k; }
      return l[i] - 2;
    }
    function etage(p) { if (!places[p]) { places[p] = new Uint8Array(O.n); voisins[p] = new (O.n < 65535 ? Uint16Array : Uint32Array)(O.n); boites[p] = {}; } return places[p]; }
    /* une place pour i au palier p parmi les plus importants que lui : de préférence celle qu’il avait un peu plus loin, pour que rien ne saute en approchant */
    function tente(p, i) {
      var T = O.type[i], m = MPP[p], G = grille(O, p), x = O.x[i], z = O.z[i], ordre = LATERAL[T], pris = [], px = [], pz = [], autour = [], proche = -1, dp = 1e9, echelle = T === AERO && p >= ECHELLE[genre(i)], pres = p >= DE_PRES;
      var air = T === VILLE ? [0, 0, 2, 4, 9, 12][B.villes.rang[O.ref[i]]] : 0, mer = T === EAU && B.reperes.rang[O.ref[i]] < 2, si = point(i) ? carre(point(i)) : null, w, h, rx, rz, c, c0, c1, l, l1, j, s, f, Tj, dx, dz, d, e, u, b, q, modeste;
      if (tard || (tard = maintenant() > delai) || nomme(T) && ouEst(p, O.icone[O.ref[i]]) < 0) return -1;
      if (T === EAU) for (l = O.mers[O.ref[i]], s = 0; l[s] < i; s++) if (hyp(O.x[l[s]] - x, O.z[l[s]] - z) < (E > 1 ? 480 : 300) * m && ouEst(p, l[s]) >= 0) return -1;      // elle se nomme déjà à moins d’un écran de là
      if (T === AERO) { ordre = [0]; w = h = ecart(p); } else {
        if (pres && ordre && ordre.length > 7) ordre = DECALES;                         // de près, un cran plus haut ou plus bas à côté de son point
        prend(i); w = large[i] + 24; h = haut[i] + 24; if (!ordre) { ordre = couches(p, i); e = jeu(p, i); w += e; h += e; }
        if (T === NOMPRES) { e = emprise(B.aeroports[O.ref[i]]); w += 26 + (e.x1 - e.x0) / m * SQ; h += 26 + (e.z1 - e.z0) / m * SQ; }
      }
      /* les plus importants des environs, montrés ou non */
      rx = (w + 170 * E) * m; rz = (h + 50 * E) * m;
      c0 = Math.max(0, Math.floor((x - rx) / G.c) - G.i0); c1 = Math.min(G.l - 1, Math.floor((x + rx) / G.c) - G.i0); l = Math.max(0, Math.floor((z - rz) / G.c) - G.i0); l1 = Math.min(G.l - 1, Math.floor((z + rz) / G.c) - G.i0);
      for (; l <= l1; l++) for (c = c0; c <= c1; c++) for (s = G.debut[l * G.l + c], f = G.debut[l * G.l + c + 1]; s < f; s++) {
        j = G.liste[s]; if (j >= i) break;
        dx = O.x[j] - x; dz = O.z[j] - z; if (dx <= rx && dx >= -rx && dz <= rz && dz >= -rz) autour.push(j);
      }
      for (q = etale(p), l = q.l, s = 0; s < l.length && (j = l[s]) < i && !echelle; s++) if (Math.abs(O.x[j] - x) < w * m + q.x[s] && Math.abs(O.z[j] - z) < h * m + q.z[s]) autour.push(j);
      /* ceux qui se montrent, et la place qu’ils tiennent */
      for (l = etage(p), f = boites[p], s = 0; s < autour.length; s++) {
        j = autour[s]; if (l[j] === 1) continue;
        dx = (O.x[j] - x) / m; dz = (O.z[j] - z) / m; Tj = O.type[j];
        if (Tj === AERO) { if (T === AERO && hyp(dx, dz) > (echelle ? 14 * E : ecart(p))) continue; } else if (echelle) continue;
        else if (!couche(Tj)) { prend(j); if (Math.abs(dz) > h + haut[j] + 30 || Math.abs(dx) > w + large[j] + 30) continue; }
        if (ouEst(p, j) < 0) { if (tard) return -1; continue; }
        if (T === AERO && Tj === AERO) return -1;
        q = f[j] || (f[j] = tient(p, j, l[j] - 2));
        if (si && !q.pistes && gene(si, si, q.b, q.bL, dx, dz, 0)) {                  // son point serait couvert : seul son propre aéroport en a le droit, ou un petit terrain sans ville ; une capitale passe toujours
          d = hyp(dx, dz); if ((!pres || Tj !== AERO || sous(q, d)) && (T !== VILLE || Tj !== AERO || O.ville[O.ref[j]] !== O.ref[i] && !B.villes.capitale[O.ref[i]] && (O.ville[O.ref[j]] >= 0 || B.aeroports[O.ref[j]].ligne))) return -1;
          if (T === VILLE && d < dp) { dp = d; proche = j; }
        }
        if (Tj !== AERO || !nomme(T) || O.ref[j] !== O.ref[i]) { pris.push(q); px.push(dx); pz.push(dz); autour[pris.length - 1] = j; }      // un nom d’aéroport touche son propre rond
      }
      if (proche >= 0) {                                                             // du côté opposé à l’aéroport, sinon juste derrière lui, si c’est bien le sien
        voisins[p][i] = 1 + proche; dx = O.x[proche] - x; dz = O.z[proche] - z; d = hyp(dx, dz);
        ordre = (O.ville[O.ref[proche]] === O.ref[i] || B.villes.capitale[O.ref[i]] ? [0, 1] : [0]).reduce(function (l, vers) { return l.concat(ordre.filter(function (k) { var c = VERS[k]; return ((c === 0 ? dx : c === 1 ? -dx : c === 2 ? dz : -dz) > .25 * d) === !!vers; })); }, []);
      }
      h = ouEst(p - 1, i); if (tard) return -1;
      if (h >= 0 && ordre[0] !== h && ordre.indexOf(h) > 0) ordre = [h].concat(ordre);
      modeste = T === VILLE ? B.villes.rang[O.ref[i]] > 2 && !B.villes.capitale[O.ref[i]] : T === NOM || T >= SOMMET && T !== LIEU && B.reperes.rang[O.ref[i]] > 1;
      for (e = -1, dp = 1e9, u = 0; u < ordre.length && dp > 0; u++) {
        b = tient(p, i, ordre[u]);
        for (s = 0; s < pris.length; s++) {
          q = pris[s]; j = autour[s];
          if (q.pistes ? surPistes(b.b, i, j, m) : pres && b.vol ? geneRond(q.b, q.bL, b.b[2], -px[s], -pz[s], 0) || q.s && sous(b, hyp(px[s], pz[s])) :
            pres && q.vol ? geneRond(b.b, b.bL, q.b[2], px[s], pz[s], j === proche ? 0 : air) : gene(b.b, b.bL, q.b, q.bL, px[s], pz[s], j === proche ? 0 : air) || q.s && gene(b.b, b.bL, q.s, q.s, px[s], pz[s], 0)) break;
        }
        if (s < pris.length || mer && !surLEau(p, i, ordre[u]) || T === PAYS && !chezLui(p, i, ordre[u])) continue;
        c = T === AERO || !route ? 0 : surLaRoute(b, x, z, m); if (c > 15 * E && modeste) continue;      // un petit nom peut toucher la route, pas se coucher dessus
        q = T === AERO ? 0 : caches(p, i, b.b, m, pris, px, pz); if (T === NOM && q > .5) continue;          // le nom d’un aéroport n’en cache pas un autre
        d = (c ? 1.5 + c / 10 : 0) + (LATERAL[T] && ordre[u] > 3 && ordre[u] !== h ? .2 : 0) + q;      // quand ils ont le choix, les noms s’écartent de la route, ne cachent pas d’aéroport et se posent droit
        if (d < dp) { dp = d; e = ordre[u]; }
      }
      return e;
    }
    /*
     * Ce que ce nom empêcherait de se montrer parmi de moins importants que lui, chacun selon son importance ; ceux qu’un autre cache déjà ne comptent pas.
     * Et le nom d’une ville posé tout contre l’aéroport d’une autre se lirait comme le sien.
     */
    function caches(p, i, b, m, pris, px, pz) {
      var x = O.x[i], z = O.z[i], u, v = Math.floor((z + (b[1] - 14) * m) / LOIN), u0 = Math.floor((x + (b[0] - 14) * m) / LOIN), u1 = Math.floor((x + (b[2] + 14) * m) / LOIN), v1 = Math.floor((z + (b[3] + 14) * m) / LOIN), l, k, j, q, dx, dz, e, n = 0, T = O.type[i], lieu = T === VILLE || nomme(T), autre;
      for (; v <= v1; v++) for (u = u0; u <= u1; u++) for (l = O.phares[(u + 32) * 64 + v + 32] || [], k = 0; k < l.length; k++) {
        j = l[k]; autre = lieu && O.type[j] === AERO && p < ECHELLE[genre(j)] && (T === VILLE ? O.ville[O.ref[j]] : O.ref[j]) !== O.ref[i];
        if (j < i && !(autre && places[p][j] > 1) || O.de[j] > p) continue;
        dx = (O.x[j] - x) / m; dz = (O.z[j] - z) / m;
        e = O.type[j] === VILLE ? 8 : rayon(genre(j), p) + 4; if (p >= DE_PRES && O.type[j] === AERO ? !geneRond(b, b, e - 3, dx, dz, 0) : !dedans(b, dx, dz, e) && !dedans(b, dx * SQ, dz * SQ, e)) { if (autre && dedans(b, dx, dz, e + 8)) n += .4; continue; }
        if (O.type[j] === VILLE) { n += O.poids[j]; continue; }
        if (p >= ECHELLE[genre(j)]) continue;
        for (q = 0; q < pris.length && !(pris[q].vol && hyp(px[q] - dx, pz[q] - dz) < ecart(p)); q++);
        if (q === pris.length) n += O.poids[j];
      }
      return n;
    }
    /* ce que la route recouvrirait de ce nom, en pixels, au pire bout du palier */
    function surLaRoute(b, x, z, m) {
      for (var l = route.l, s = 0, pire = 0, k, e, n; s < 2; s++) { for (e = s ? m / SQ : m, n = 0, k = 1; k < l.length; k++) n += croise(s ? b.bL : b.b, (l[k - 1].x - x) / e, (l[k - 1].z - z) / e, (l[k].x - x) / e, (l[k].z - z) / e, 3); pire = Math.max(pire, n); }
      return pire;
    }
    function replace() { places = []; voisins = []; boites = []; rangees = {}; nRangees = 0; }
    /*
     * Ceux qui se montrent dans un carré, à un palier : cherchés une fois, gardés. À l’heure dite, « tard » arrête tout, jusqu’au fond de la récursion :
     * ce qui est trouvé reste acquis, la suite viendra à l’image suivante.
     */
    function rangee(p, G, c) {
      var q = p * 65536 + c, r = rangees[q], j, k;
      if (!r) { if (nRangees++ > 6000) { rangees = {}; nRangees = 1; } r = rangees[q] = { l: [], s: G.debut[c], f: G.debut[c + 1] }; }
      while (r.s < r.f && !tard) { j = G.liste[r.s]; k = ouEst(p, j); if (tard) break; r.s++; if (k >= 0) r.l.push(j); }
      return r;
    }

    /* ================================================================ 3.4 les timbres : textes et signes, dessinés une fois puis posés */
    var delai = 1e15, tard = false;                                                     // l’heure à laquelle cette image cesse de placer et de fabriquer des noms : la suite viendra à la suivante
    function videTimbres(garde) { for (var k in timbres) if (timbres[k].vue < garde) { octetsT -= timbres[k].octets; timbres[k].c.width = timbres[k].c.height = 0; delete timbres[k]; } }
    /* l, h : sa taille ; ox, oy : son point d’attache ; fait(x) dessine, en pixels CSS */
    function timbre(c, l, h, ox, oy, fait) {
      var q = timbres[c], t, x; if (q) { q.vue = image; return q; }
      if (!doc || !doc.createElement) return null;
      t = doc.createElement('canvas'); t.width = Math.max(1, Math.ceil(l * D)); t.height = Math.max(1, Math.ceil(h * D));
      q = timbres[c] = { c: t, ox: Math.round(ox * D), oy: Math.round(oy * D), vue: image, octets: t.width * t.height * 4 }; octetsT += q.octets;
      x = t.getContext('2d'); x.scale(D, D); fait(x);
      if (octetsT > MAX_TIMBRES) { videTimbres(image - 120); if (octetsT > MAX_TIMBRES) videTimbres(image - 1); }
      return q;
    }
    function colle(q, x, y, a) { if (q) { g.globalAlpha = a; g.drawImage(q.c, Math.round(x * D) - q.ox, Math.round(y * D) - q.oy); } }
    /* une ligne de texte, sa part « al » à gauche de px ; halo sombre, sauf sur une étiquette ; lettres espacées à la main */
    function ecrit(x, t, s, px, py, al, nu) {
      var k, w = 0, l = [];
      x.font = police(s, s.t * E); x.textBaseline = 'middle'; x.textAlign = 'left'; x.lineJoin = 'round';
      if (s.e) { for (k = 0; k < t.length; k++) { l.push(w); w += (lettre(table(s), s, t[k]) * s.t + s.e) * E; } w -= s.e * E; } else w = x.measureText(t).width;
      px -= al * w;
      function passe(quoi) { if (s.e) for (k = 0; k < t.length; k++) x[quoi](t[k], px + l[k], py); else x[quoi](t, px, py); }
      if (!nu) { x.strokeStyle = 'rgba(' + ENCRE + ', .28)'; x.lineWidth = 6 * E; passe('strokeText'); x.strokeStyle = 'rgba(' + ENCRE + ', .8)'; x.lineWidth = 3.2 * E; passe('strokeText'); }
      x.fillStyle = s.c; passe('fillText');
    }
    function timbreNom(i, k) {
      var T = O.type[i], al = LATERAL[T] && VERS[k] < 2 ? VERS[k] : .5, c = 'n' + i + '/' + al, s, w, h, l, pas; if (timbres[c]) { timbres[c].vue = image; return timbres[c]; }
      if (maintenant() > delai) return null;
      prend(i); s = style(i); w = large[i]; h = haut[i]; l = lignes[i]; pas = s.t * E * 1.14;
      return timbre(c, w + 12, h + 8, 6, 4, function (x) {
        for (var u = 0; u < l.length; u++) ecrit(x, l[u], u && u === l.length - 1 && SOUS[T] || s, 6 + al * w, 4.5 + pas * (u + .5), al);
      });
    }
    /* une étiquette de verre sombre, une ou deux lignes, liseré de couleur ; petite : une distance */
    var GRAND = { t: 14, g: 800, f: TEXTE, c: '#ffffff', e: 0 }, PETIT = { t: 13, g: 800, f: TEXTE, c: '#ffffff', e: 0 };
    function plaque(t1, t2, coul, petite, loupe) {
      var s1 = petite ? PETIT : GRAND, s2 = { t: 12.5, g: 800, f: TEXTE, c: coul, e: 0 }, m = loupe ? 24 : 0, w = Math.ceil(Math.max(mesure(s1, t1), t2 ? mesure(s2, t2) : 0) + (petite ? 16 : 20) * E + m), h = Math.round((t2 ? 38 : loupe ? 32 : petite ? 23 : 27) * E);
      return { w: w, h: h, coul: coul, peint: function () { return timbre('e' + [t1, t2, coul, petite, loupe].join('|'), w + 12, h + 12, 6, 5, function (x) {
        arrondi(x, 6, 7, w, h, 9 * E); x.fillStyle = 'rgba(' + ENCRE + ', .28)'; x.fill();
        arrondi(x, 6, 5, w, h, 9 * E); x.fillStyle = 'rgba(9, 24, 54, .9)'; x.fill(); x.strokeStyle = coul; x.lineWidth = 1.6; x.stroke();
        if (loupe) { x.beginPath(); x.arc(6 + 16, 5 + h / 2 - 1.5, 5, 0, 7); x.moveTo(6 + 19.6, 5 + h / 2 + 2.1); x.lineTo(6 + 23.4, 5 + h / 2 + 5.9); x.strokeStyle = coul; x.lineWidth = 2.2; x.lineCap = 'round'; x.stroke(); }
        ecrit(x, t1, s1, 6 + m + (w - m) / 2, 5 + (t2 ? h * .31 : h * .5) + .5, .5, true); if (t2) ecrit(x, t2, s2, 6 + w / 2, 5 + h * .71 + .5, .5, true);
      }); } };
    }

    /* ================================================================ 3.5 le fond : frontières, noms, aéroports */
    var poses = [], fixes = [], devant = [], surplus = [], cibles = [], incomplet = true;      // incomplet : il reste des ronds et des noms à placer
    /* ce qui apparaît ou s’en va par-dessus la carte le fait en douceur */
    var fondus = {};
    function fondu(c, oui, dt) { var v = fondus[c] || 0; v = gele ? +!!oui : borne(v + (oui ? dt / 180 : -dt / 120), 0, 1); if (v) fondus[c] = v; else delete fondus[c]; return v; }
    function dessine(t, dt) {
      if (!L || !H) return false;
      image++;
      var encore = photos(t);
      g.setTransform(D, 0, 0, D, 0, 0);
      if (etat.nuit) { g.globalCompositeOperation = 'multiply'; g.fillStyle = '#6f7fb4'; g.fillRect(0, 0, L, H); g.globalCompositeOperation = 'source-over'; }
      dessineFrontieres();
      if (prepare(t, dt)) encore = true;
      dessineRoute();
      if (lettres && dessineNoms(dt)) encore = true;
      dessineDessus(t);
      g.globalAlpha = 1; if (octetsT > MAX_TIMBRES) { videTimbres(image); place(0); }
      return encore || !lettres;
    }
    function dessineFrontieres() {
      var m = V.mpp, x0 = V.x - L / 2 * m, x1 = V.x + L / 2 * m, z0 = V.z - H / 2 * m, z1 = V.z + H / 2 * m, tol = m * .45, k, f, p, n, q;
      g.beginPath();
      for (k = 0; k < F.length; k++) {
        f = F[k]; if (f.x1 < x0 || f.x0 > x1 || f.z1 < z0 || f.z0 > z1 || f.x1 - f.x0 + f.z1 - f.z0 < 2 * m) continue;
        p = f.p; n = f.tol.length; g.moveTo((p[0] - x0) / m, (p[1] - z0) / m);
        for (q = 1; q < n; q++) if (f.tol[q] > tol) g.lineTo((p[2 * q] - x0) / m, (p[2 * q + 1] - z0) / m);
      }
      g.lineJoin = g.lineCap = 'round';
      g.strokeStyle = 'rgba(' + ENCRE + ', .38)'; g.lineWidth = 3; g.stroke(); g.strokeStyle = 'rgba(255, 255, 255, .7)'; g.lineWidth = 1.1; g.stroke();
    }
    /* à l’écran, les mêmes règles : pas de coins aux ronds, et le point d’une ville (rang −1) ne se perd pas dessous */
    function estRond(q) { return q[4] >= 0 && O.type[q[4]] === AERO; }
    function heurte(a, b) {
      var r = estRond(a) ? a : b, q = r === a ? b : a, x = (r[0] + r[2]) / 2, y = (r[1] + r[3]) / 2, d = r[2] - x; if (!estRond(r) || estRond(q)) return true;
      return q[4] < 0 ? hyp((q[0] + q[2]) / 2 - x, (q[1] + q[3]) / 2 - y) < d + 1.5 : hyp(Math.max(q[0] - x, 0, x - q[2]), Math.max(q[1] - y, 0, y - q[3])) < d;
    }
    function libre(b) { for (var k = 0; k < poses.length; k++) if (chevauche(b, poses[k]) && heurte(b, poses[k])) return false; return true; }
    function palier() { return borne(Math.floor(2 * log2(MPP0 / V.mpp) + 1e-6), 0, NP - 1); }
    function dessineNoms(dt) {
      var p = palier(), G = grille(O, p), m = V.mpp, bx = 190 * E, by = 60 * E, ab = 340 * E, cases = [], icones = [], textes = [], reste = [], b = [0, 0, 0, 0], encore = false, manque = false, k, j, l, i, c, q, r, d, T, x, y, w;
      var c0 = Math.max(0, Math.floor((V.x - (L / 2 + bx) * m) / G.c) - G.i0), c1 = Math.min(G.l - 1, Math.floor((V.x + (L / 2 + bx) * m) / G.c) - G.i0), l0 = Math.max(0, Math.floor((V.z - (H / 2 + by) * m) / G.c) - G.i0), l1 = Math.min(G.l - 1, Math.floor((V.z + (H / 2 + by) * m) / G.c) - G.i0);
      function montre(i) { if (!cible[i]) actifs.push(i); cible[i] = image + 1; }
      for (l = l0; l <= l1; l++) for (c = c0; c <= c1; c++) cases.push([hyp(c - (c0 + c1) / 2, l - (l0 + l1) / 2), l * G.l + c]);
      cases.sort(function (u, v) { return u[0] - v[0]; });
      for (etage(p), delai = maintenant() + Math.max(4, dt / 4), tard = false, k = 0; k < cases.length; k++) {      // un quart du temps, à l’allure du téléphone
        q = rangee(p, G, cases[k][1]); if (q.s < q.f) manque = encore = true;
        for (j = 0; j < q.l.length; j++) montre(q.l[j]);
      }
      for (l = G.larges, k = 0; k < l.length; k++) if (Math.abs(ex(O.x[l[k]]) - L / 2) < L / 2 + ab && Math.abs(ey(O.z[l[k]]) - H / 2) < H / 2 + ab) { if (ouEst(p, l[k]) >= 0) montre(l[k]); else if (tard) manque = encore = true; }
      actifs.sort(function (u, v) { return u - v; });
      delai = Math.max(delai, maintenant() + Math.max(2, dt / 8));
      for (poses.length = 0, k = 0; k < fixes.length; k++) poses.push(fixes[k]);
      numeros(p);
      for (k = 0; k < actifs.length; k++) {
        i = actifs[k]; T = O.type[i]; x = ex(O.x[i]); y = ey(O.z[i]); c = places[p][i] - 2;
        if (c < -1 && alpha[i]) { d = manque; c = position[i]; } else d = c >= 0;     // pas encore cherché à ce palier : il reste où il était
        if (d && c !== position[i]) { position[i] = c; alpha[i] = 0; }                // il change de côté : il s’efface et renaît à sa nouvelle place
        w = couche(T); if (x < -(w ? ab : bx) || x > L + (w ? ab : bx) || y < -(w ? ab : by) || y > H + (w ? ab : by)) { alpha[i] = 0; if (d) reste.push(i); else cible[i] = 0; continue; }
        if (gele && T !== PAYS || (T === AERO || nomme(T)) && surplus.indexOf(B.aeroports[O.ref[i]].id) >= 0 && (T !== AERO || p < ECHELLE[genre(i)])) d = false;
        if (d && !(T === AERO && p >= ECHELLE[genre(i)])) {
          boite(p, i, c, b, m); r = [b[0] + x, b[1] + y, b[2] + x, b[3] + y, i]; w = point(i); q = w && [x - w, y - w, x + w, y + w, -1];
          if (libre(r) && (!q || T === VILLE && voisins[p][i] && alpha[voisins[p][i] - 1] || libre(q))) { poses.push(r); if (q) poses.push(q); } else d = false;
        }
        w = alpha[i]; q = d && T !== AERO ? timbreNom(i, c) : true;
        if (d && q) w = gele ? 1 : Math.min(1, w + dt / 200); else if (!d) w = gele ? 0 : Math.max(0, w - dt / 110);
        if (d && w < 1 || !d && w > 0) encore = true;
        alpha[i] = w; if (!w && cible[i] !== image + 1) { cible[i] = 0; continue; }
        reste.push(i); if (w) (T === AERO ? icones : textes).push(i, x, y);
      }
      actifs = reste; incomplet = manque;
      for (k = 0; k < icones.length; k += 3) dessineAero(icones[k], icones[k + 1], icones[k + 2], p);
      g.setTransform(1, 0, 0, 1, 0, 0);
      for (k = 0; k < textes.length; k += 3) {
        i = textes[k]; T = O.type[i]; x = textes[k + 1]; y = textes[k + 2]; q = timbreNom(i, position[i]); if (!q) continue;
        boite(p, i, position[i], b, m); r = voisins[p][i] - 1;
        if (T === VILLE && !(r >= 0 && alpha[r] && hyp(O.x[r] - O.x[i], O.z[r] - O.z[i]) / m < rayon(genre(r), p) + 3) || T === CAP) colle(signe(T === VILLE && B.villes.capitale[O.ref[i]] ? 'capitale' : 'ville'), x, y, alpha[i]);
        if (T === SOMMET) colle(signe('sommet'), x, y, alpha[i]);
        colle(q, x + b[0], y + b[1], alpha[i]);
      }
      g.globalAlpha = 1; g.setTransform(D, 0, 0, D, 0, 0);
      return encore;
    }
    function signe(quoi) {
      g.setTransform(1, 0, 0, 1, 0, 0);
      return timbre(quoi, 14, 14, 7, 7, function (x) {
        if (quoi === 'sommet') { x.beginPath(); x.moveTo(7, 2); x.lineTo(12, 10.6); x.lineTo(2, 10.6); x.closePath(); x.strokeStyle = 'rgba(' + ENCRE + ', .85)'; x.lineWidth = 2; x.lineJoin = 'round'; x.stroke(); x.fillStyle = '#ffeccb'; x.fill(); return; }
        disque(x, 7, 7, quoi === 'capitale' ? 4.6 : 3.1, 'rgba(' + ENCRE + ', .85)'); disque(x, 7, 7, quoi === 'capitale' ? 3.4 : 2, '#ffffff'); if (quoi === 'capitale') disque(x, 7, 7, 1.6, '#d6362b');
      });
    }
    /* trop court pour l’avion du jour ? La règle est celle du plan de vol */
    function court(a) {
      var N = GG.sim.navigation, c = etat.avion + a.id; if (!etat.avion || !N || !N.meilleurePiste) return false;
      if (courts[c] === undefined) { try { courts[c] = !N.meilleurePiste(etat.avion, a, null, B); } catch (e) { courts[c] = false; } }
      return courts[c];
    }
    /* le rond d’un aéroport : bleu, vert s’il est en herbe, gris s’il est trop court ; de plus près, une barre dit l’orientation de sa piste */
    function dessineAero(i, x, y, p) {
      var a = B.aeroports[O.ref[i]], gr = a.genre, r = rayon(gr, p), e = p >= ORIENTE[gr] ? emprise(a) : null, c = court(a) ? 2 : e && !e.dur ? 1 : 0, or = e ? Math.round(e.cap / 6) % 30 : -1;
      if (p >= ECHELLE[gr]) { g.setTransform(D, 0, 0, D, 0, 0); g.globalAlpha = alpha[i]; dessinePistes(a); return; }
      g.setTransform(1, 0, 0, 1, 0, 0);
      colle(timbre(['a', gr, r.toFixed(1), or, c].join('/'), 2 * r + 16, 2 * r + 16, r + 8, r + 8, function (q) {
        q.translate(r + 8, r + 8);
        disque(q, 0, 0, r + 1.2, 'rgba(' + ENCRE + ', .55)'); disque(q, 0, 0, r, '#ffffff'); disque(q, 0, 0, r - (gr ? 1.5 : 1.2), c === 2 ? '#75839a' : c ? '#2f9a52' : ['#4b8fd6', '#2f86e8', '#1868e0'][gr]);
        if (or >= 0) {
          q.rotate(or * 6 * RAD); q.lineCap = 'round'; q.beginPath(); q.moveTo(0, -r - 4); q.lineTo(0, r + 4);
          q.strokeStyle = 'rgba(' + ENCRE + ', .8)'; q.lineWidth = gr ? 5.4 : 4.4; q.stroke(); q.strokeStyle = '#ffffff'; q.lineWidth = gr ? 3 : 2.4; q.stroke();
        } else if (gr) { q.rotate(Math.PI / 4); silhouette(q, 'gros', r * .72); q.fillStyle = '#ffffff'; q.fill(); }
      }), x, y, alpha[i]);
    }
    var PEINTES = { dur: ['#3d4556', '#f4f7fb'], herbe: ['#58a747', '#eafbe2'], terre: ['#a9805a', '#fff0dc'], neige: ['#e4f0ff', '#5a86bd'] };
    function trait2(x0, y0, x1, y1, c, w) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.strokeStyle = c; g.lineWidth = w; g.stroke(); }
    function dessinePistes(a) {
      var l = emprise(a).l, m = V.mpp, elu = etat.sens ? etat.sens.slice(0, etat.sens.lastIndexOf('/')) : '', k, q, w, n;
      g.lineCap = 'butt';
      for (n = 0; n < 3; n++) for (k = 0; k < l.length; k++) {
        q = l[k]; w = Math.max(3, q.largeur / m); if (!n) w += 5; else if (n < 2) w += q.id === elu ? 4 : 2.4;
        trait2(ex(q.a.x), ey(q.a.z), ex(q.b.x), ey(q.b.z), n ? n < 2 ? q.id === elu ? OR : PEINTES[q.surface][1] : PEINTES[q.surface][0] : 'rgba(' + ENCRE + ', .6)', w);
      }
      if (m < 9) for (k = 0; k < l.length; k++) {                                    // de tout près : l’axe et les seuils
        q = l[k]; if (q.surface !== 'dur') continue;
        var dx = (q.b.x - q.a.x) / q.longueur / m, dz = (q.b.z - q.a.z) / q.longueur / m, x = ex(q.a.x), y = ey(q.a.z);
        g.setLineDash([30 / m, 20 / m]); trait2(x + dx * 110, y + dz * 110, x + dx * (q.longueur - 110), y + dz * (q.longueur - 110), 'rgba(255, 255, 255, .85)', Math.max(.8, .9 / m));
        g.setLineDash([]); [12, q.longueur - 42].forEach(function (d) { trait2(x + dx * d, y + dz * d, x + dx * (d + 30), y + dz * (d + 30), 'rgba(255, 255, 255, .8)', Math.max(1.5, q.largeur * .72 / m)); });
      }
    }
    /* les numéros des pistes, à leurs bouts, quand elles sont assez longues à l’écran */
    function numeros(p) {
      var k, i, a, l, j, q, u, s, x, y, b, w, h = 17 * E, e;
      for (k = 0; k < actifs.length; k++) {
        i = actifs[k]; if (O.type[i] !== AERO || cible[i] !== image + 1 || p < ECHELLE[genre(i)] || gele) continue;
        a = B.aeroports[O.ref[i]]; l = emprise(a).l;
        for (j = 0; j < l.length; j++) for (q = l[j], u = 0; u < 2 && q.longueur / V.mpp > 74; u++) {
          s = q.id + '/' + q.noms[u]; e = u ? 1 : -1; w = mesure(PETIT, q.noms[u]) * .9 + 9;
          x = ex((u ? q.b : q.a).x) + e * Math.sin(q.cap * RAD) * (w / 2 + 4); y = ey((u ? q.b : q.a).z) - e * Math.cos(q.cap * RAD) * (h / 2 + 5);
          b = [x - w / 2, y - h / 2, x + w / 2, y + h / 2];
          if (b[2] < 0 || b[0] > L || b[3] < 0 || b[1] > H || !libre(b)) continue;
          poses.push(b); cibles.push({ b: b, a: a, piste: s }); numerote.push(q.noms[u], x, y, s === etat.sens, alpha[i], w, h);
        }
      }
    }
    var numerote = [];
    function timbreNumero(t, elu, w, h) {
      return timbre('q' + t + elu, w + 4, h + 4, w / 2 + 2, h / 2 + 2, function (x) { arrondi(x, 2, 2, w, h, 5); x.fillStyle = elu ? OR : 'rgba(9, 24, 54, .88)'; x.fill(); x.strokeStyle = elu ? '#ffffff' : 'rgba(255, 255, 255, .55)'; x.lineWidth = 1; x.stroke(); ecrit(x, t, { t: 11.7, g: 900, f: TEXTE, c: elu ? '#1b2440' : '#ffffff', e: 0 }, w / 2 + 2, h / 2 + 2.5, .5, true); });
    }

    /* ================================================================ 3.6 la route et ce qui se pose par-dessus */
    var route = null, routeT = 0, trait = [], plumes = [], dessus = [], cote = {}, repere = null, bulle = null, onde = null, survol = null;          // repere : le début de la descente, tant qu’il est devant et se distingue de l’arrivée
    function bout(sens) {                                                            // 'id/nom' → la piste, le bout choisi et son seuil
      var k = sens ? sens.lastIndexOf('/') : -1, q = k > 0 ? B.piste(sens.slice(0, k)) : null, s = q ? q.noms.indexOf(sens.slice(k + 1)) : -1;
      return s < 0 ? null : { q: q, s: s, x: (s ? q.b : q.a).x, z: (s ? q.b : q.a).z };
    }
    /* un plan, vu par la carte : des points (d : distance au départ, t : secondes), les étapes choisies par le joueur, le début de la descente */
    function lisPlan(p) {
      var r = { l: [], etapes: [], total: 0, descente: -1, temps: false, cle: '' }, k, q, a, haut = 0;
      function ajoute(q, nom, etape, i, d, t) {
        var u = r.l[r.l.length - 1]; if (d === undefined) d = u ? u.d + hyp(q.x - u.x, q.z - u.z) : 0;
        if (etape) r.etapes.push(r.l.length);
        r.l.push({ x: q.x, z: q.z, nom: nom || '', i: i, d: d, t: t });
      }
      if (p && p.points && p.points.length) {
        r.temps = true;
        if (p.depart && nb(p.depart.x)) ajoute(p.depart, p.depart.nom, true, -1, 0, 0);
        for (k = 0; k < p.points.length; k++) { q = p.points[k]; ajoute(q, q.nom, q.genre === 'etape' || !r.l.length, k, q.dist, q.temps); if (q.genre === 'descente' && r.descente < 0) r.descente = r.l.length - 1; haut = Math.max(haut, q.alt || 0); }
        if (r.descente < 0 && haut > 200) for (k = p.points.length - 1; k > 0 && r.descente < 0; k--) if (p.points[k].alt > haut - 30) r.descente = r.l.length - p.points.length + k;
        if ((a = bout(p.approche))) ajoute(a, '', true, -1, p.longueur, p.duree); else if (r.etapes[r.etapes.length - 1] !== r.l.length - 1) r.etapes.push(r.l.length - 1);
        if (!a) r.descente = -1;
      } else if (p && (p.de || p.vers || p.par && p.par.length)) {
        if ((a = B.aeroport(p.de))) ajoute(a, B.titre(a), true, -1);
        (p.par || []).forEach(function (q, k) { a = q.aero ? B.aeroport(q.aero) : q; if (a && nb(a.x)) ajoute(a, q.aero ? B.lieu(a) : q.nom, true, k); });
        if ((a = B.aeroport(p.vers))) ajoute(a, B.titre(a), true, -1);
      }
      if (!r.l.length) return null;
      for (k = 0; k < r.l.length; k++) r.cle += Math.round(r.l[k].x / 50) + ',' + Math.round(r.l[k].z / 50) + r.l[k].nom + ';';
      r.total = r.l[r.l.length - 1].d;
      return r;
    }
    /* la route à l’écran, coins arrondis : [x, y, distance]… */
    function tendRoute() {
      var l = route.l, r = [], k, a, b, c, u, v, ra, i, w, q;
      for (k = 0; k < l.length; k++) {
        b = [ex(l[k].x), ey(l[k].z), l[k].d]; a = k ? [ex(l[k - 1].x), ey(l[k - 1].z)] : null; c = k < l.length - 1 ? [ex(l[k + 1].x), ey(l[k + 1].z)] : null;
        if (!a || !c) { r.push(b); continue; }
        u = hyp(a[0] - b[0], a[1] - b[1]); v = hyp(c[0] - b[0], c[1] - b[1]); ra = Math.min(18, u * .45, v * .45);
        if (ra < 1) { r.push(b); continue; }
        for (i = 0; i < 7; i++) {
          w = i / 6; q = (1 - w) * (1 - w); u = u || 1; v = v || 1;
          r.push([b[0] + (a[0] - b[0]) / u * ra * q + (c[0] - b[0]) / v * ra * w * w, b[1] + (a[1] - b[1]) / u * ra * q + (c[1] - b[1]) / v * ra * w * w, b[2] + (w - .5) * 2 * (w < .5 ? (l[k].d - l[k - 1].d) * ra / u : (l[k + 1].d - l[k].d) * ra / v)]);
        }
      }
      return r;
    }
    /* le tracé de la route entre deux distances */
    function portion(d0, d1) {
      var k, a, b, u, v, debut = true;
      g.beginPath();
      for (k = 1; k < trait.length; k++) {
        a = trait[k - 1]; b = trait[k]; if (b[2] < d0 || a[2] > d1 || b[2] <= a[2]) continue;
        u = Math.max(0, (d0 - a[2]) / (b[2] - a[2])); v = Math.min(1, (d1 - a[2]) / (b[2] - a[2]));
        if (debut) { g.moveTo(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u); debut = false; }
        g.lineTo(a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v);
      }
      return !debut;
    }
    /* où en est l’avion : la distance au départ du point de la route le plus proche (dans l’étape annoncée par le vol, s’il la dit) */
    function avancement() {
      var P = etat.position, l = route.l, k, u, d, m = 1e12, r = 0, i, a, b, n;
      if (nb(etat.suivant) && etat.suivant > l[l.length - 1].i && l[l.length - 1].i >= 0) return { d: route.total, k: l.length - 1 };          // tous les points sont passés
      for (k = 1; k < l.length; k++) {
        if (nb(etat.suivant) && etat.suivant >= 0 && l[k].i >= 0 && l[k].i !== etat.suivant) continue;
        a = l[k - 1]; b = l[k]; n = Math.pow(b.x - a.x, 2) + Math.pow(b.z - a.z, 2); u = n ? borne(((P.x - a.x) * (b.x - a.x) + (P.z - a.z) * (b.z - a.z)) / n, 0, 1) : 0;
        d = hyp(P.x - a.x - u * (b.x - a.x), P.z - a.z - u * (b.z - a.z)); if (d < m) { m = d; r = a.d + u * (b.d - a.d); i = k; }
      }
      return { d: r, k: i || 1 };
    }
    /*
     * La place d’une étiquette autour d’un point : à droite, à gauche, dessus ou dessous, dans l’écran, loin des autres et de la route, fidèle à son choix précédent.
     * l : ses textes possibles, le plus long d’abord ; un plus court ne sert que si le long ne tient pas tout contre son signe.
     * m : ce que le signe occupe autour du point {g, d, h, b}, et y, où se pose une étiquette de côté ; dur : elle se montre quoi qu’il arrive, au besoin une rangée plus loin, au bout d’un fil.
     */
    var AUTOUR = [[1, 0], [-1, 0], [0, -1], [0, 1], [0, 2], [0, -2], [1, 1], [1, -1], [-1, 1], [-1, -1]];
    function range(c, x, y, l, m, dur) {
      var x0 = marges.g + 6, x1 = L - marges.d - 6, y0 = marges.h + 6, y1 = H - marges.b - 6, w, h, j, k, b, s, n, u, v, bon = null, ms = 1e9;
      if (x < x0 - 30 || x > x1 + 30 || y < y0 - 10 || y > y1 + 40) return null;
      for (j = 0; j < l.length; j++) for (w = l[j].w, h = l[j].h, k = 0; k < (dur ? 10 : 4); k++) {
        u = AUTOUR[k][0]; v = AUTOUR[k][1]; n = y + m.y - h / 2; if (!v) n += borne(borne(n, y0, y1 - h) - n, -14, 14);          // de côté, elle glisse un peu plutôt que de sortir
        b = u ? [u > 0 ? x + m.d : x - m.g - w, n + v * (h + 5)] : [borne(x - w / 2, x0, Math.max(x0, x1 - w)), v > 0 ? y + m.b + (v - 1) * (h + 5) : y - m.h - h + (v + 1) * (h + 5)];
        b.push(b[0] + w, b[1] + h); b.k = 10 * j + k; s = (k > 3 ? 20 : 0) + k + 8 * j + (cote[c] === b.k ? -6 : 0); n = Math.max(x0 - b[0], b[2] - x1, y0 - b[1], b[3] - y1); if (n > 1) s += 100 + n;
        for (n = 0; n < fixes.length; n++) if (chevauche(b, fixes[n])) s += fixes[n] === boiteRose || fixes[n] === boiteEchelle ? 30 : 60;
        for (n = 1, v = 0; n < trait.length; n++) v += croise(b, trait[n - 1][0], trait[n - 1][1], trait[n][0], trait[n][1], 3);
        if (v) s += 4 + .4 * Math.min(v, 80);
        if (s < ms) { ms = s; bon = b; }
      }
      if (ms >= 55 && !dur) return null;
      cote[c] = bon.k; if (bon.k % 10 > 3) bon.fil = [x, y + Math.min(m.y, 0), m.g];
      return bon;
    }
    /* la bulle, quand tout est pris autour de son aéroport : la place la plus proche où elle ne couvre ni un nom ni une distance, au bout d’un fil ; la rose et l’échelle, elles, s’effacent */
    function ecarte(b, x, y) {
      var x0 = marges.g + 6, y0 = marges.h + 6, w, h, bon = b, m, j, k, c, d;
      function couvre(c) { return fixes.reduce(function (s, f) { return s + (!chevauche(c, f) ? 0 : f === boiteRose || f === boiteEchelle ? 100 : 1e4); }, 0); }
      if (!b || !(m = couvre(b))) return b;
      w = b[2] - b[0]; h = b[3] - b[1];
      for (j = 0; j < 5; j++) for (k = 0; k < 13; k++) {
        c = [x0 + (L - marges.d - 6 - w - x0) * j / 4, y0 + (H - marges.b - 6 - h - y0) * k / 12]; c.push(c[0] + w, c[1] + h); c.k = 9 + (j * 13 + k + 1) / 100;
        d = couvre(c) + hyp(c[0] - b[0], c[1] - b[1]) - (cote.bulle === c.k ? 40 : 0); if (d < m) { m = d; bon = c; }
      }
      if (bon !== b) { cote.bulle = bon.k; bon.fil = [x, y, 24]; }
      return bon;
    }
    /* b : sa boîte, et k, la place (et le texte) choisis ; si elle en change, elle renaît à la nouvelle */
    function etiquette(c, l, b, dt, a, piste) {
      var v = cote['b' + c], q; if (b && v && v.k !== b.k) fondus[c] = 0;
      v = fondu(c, !!b, dt); if (b) { fixes.push([b[0] - 2, b[1] - 2, b[2] + 2, b[3] + 2]); devant.push(b); if (a || piste) cibles.push({ b: b, a: a, piste: piste }); cote['b' + c] = b; } else b = cote['b' + c];
      q = b && l[b.k / 10 | 0];
      if (v && q) dessus.push(function () { colle(q.peint(), b[0], b[1], v); });
      if (v && q && b.fil) dessus.unshift(function () { fil(b, q.coul, v); });
      return v > 0 && v < 1;
    }
    /* une étiquette qui a dû s’écarter reste tenue à son signe ; tout contre lui, pas besoin de fil */
    function fil(b, coul, a) {
      var x = b.fil[0], y = b.fil[1], r = b.fil[2], u = borne(x, b[0] + 9, b[2] - 9) - x, v = borne(y, b[1], b[3]) - y, d = hyp(u, v); if (d < r + 16) return;
      g.setTransform(D, 0, 0, D, 0, 0); g.globalAlpha = a; g.lineCap = 'butt';
      trait2(x + u * r / d, y + v * r / d, x + u, y + v, 'rgba(' + ENCRE + ', .6)', 5); trait2(x + u * r / d, y + v * r / d, x + u, y + v, coul, 2);
      g.setTransform(1, 0, 0, 1, 0, 0);
    }
    /* la place k de la distance d’une étape, dont on voit la part m : de 0 à 10, sur la route ; de 11 à 16, tout contre elle, d’un côté ou de l’autre, si elle y tient */
    var LE_LONG = [.5, .38, .62, .26, .74, .44, .56, .32, .68, .2, .8];
    function placeTroncon(l, m, k) {
      var e = m[1] - m[0], d = m[0] + e * LE_LONG[k < 11 ? k : k - 11 >> 1], q = surRoute(d), a, b, x = q[0], y = q[1], n, c;
      if (k > 10) {
        a = surRoute(d - e * .02); b = surRoute(d + e * .02); n = hyp(b[0] - a[0], b[1] - a[1]) || 1; e = (b[0] - a[0]) / n; d = (b[1] - a[1]) / n;
        n = (k & 1 ? 1 : -1) * (Math.abs(d) * l.w / 2 + Math.abs(e) * l.h / 2 + 5); x -= d * n; y += e * n;
      }
      c = [x - l.w / 2, y - l.h / 2, x + l.w / 2, y + l.h / 2]; c.k = k / 2;                      // dix places et plus diraient un autre texte : voir etiquette()
      return k > 10 && (c[0] < marges.g + 6 || c[1] < marges.h + 6 || c[2] > L - marges.d - 6 || c[3] > H - marges.b - 6) ? null : c;
    }
    /* cette étiquette cacherait-elle un aéroport que la carte montre à ce palier ? */
    function couvreAero(c) {
      for (var p = palier(), R = etage(p), k = 0, i, d; k < actifs.length; k++) {
        i = actifs[k]; if (O.type[i] !== AERO || R[i] < 2 || surplus.indexOf(B.aeroports[O.ref[i]].id) >= 0) continue;
        d = rayon(genre(i), p) + 1; if (hyp(Math.max(c[0] - 2 - ex(O.x[i]), 0, ex(O.x[i]) - c[2] - 2), Math.max(c[1] - 2 - ey(O.z[i]), 0, ey(O.z[i]) - c[3] - 2)) < d) return true;
      }
      return false;
    }
    var EPINGLE = { g: 17, d: 17, h: 42, b: 7, y: -23 }, ROND = { g: 15, d: 15, h: 15, b: 15, y: 0 }, ANNEAU = { g: 19, d: 19, h: 19, b: 19, y: 0 }, AVION = { g: 18, d: 18, h: 18, b: 18 };
    /* tout ce qui se pose par-dessus les noms : on en retient la place d’abord, pour que les noms l’évitent ; le dessin vient après */
    function prepare(t, dt) {
      var encore = false, k, a, b, c, q, u, v, x, y, l, m, dep, arr, choisi, signes = [], P = etat.position, etapes, ou, n;
      fixes.length = cibles.length = devant.length = dessus.length = plumes.length = surplus.length = numerote.length = 0; trait = [];
      function boiteFixe(x, y, m) { var b = [x - m.g + 3, y - m.h + 3, x + m.d - 3, y + (m.b < 10 ? 4 : m.b - 3)]; fixes.push(b); devant.push(b); return b; }
      if (route) { trait = tendRoute(); ou = P && route.l.length > 1 ? avancement() : null; route.ou = ou; route.e = gele || calme ? 1 : doux((t - routeT) / 900); if (route.e < 1) encore = true; }
      if (!gele) {
        if (rose()) { fixes.push(boiteRose); boiteRose[0] = L - marges.d - 58; boiteRose[1] = marges.h + 8; boiteRose[2] = L - marges.d - 8; boiteRose[3] = marges.h + 58; }
        fixes.push(boiteEchelle); boiteEchelle[0] = marges.g + 6; boiteEchelle[1] = H - marges.b - 36; boiteEchelle[2] = marges.g + 20 + echelle().l; boiteEchelle[3] = H - marges.b - 6;
        (etat.voiles || []).forEach(function (q) { fixes.push([q.x, q.y, q.x + q.l, q.y + q.h]); });
      }
      if (P) boiteFixe(ex(P.x), ey(P.z), AVION);
      repere = null; if (route && route.descente > 0 && !gele && (!ou || ou.d < route.l[route.descente].d)) { q = route.l[route.descente]; m = visible(q.d, route.total); if (m && m[2] > 24) { repere = { x: ex(q.x), y: ey(q.z), l: m[2] }; fixes.push([repere.x - 6, repere.y - 6, repere.x + 6, repere.y + 6]); } }
      dep = B.aeroport(etat.depart); arr = B.aeroport(etat.arrivee); choisi = B.aeroport(etat.choisi); etapes = route ? route.etapes : [];
      /* les signes d’abord */
      if (choisi && choisi !== dep && choisi !== arr) signes.push({ c: 'choisi', x: choisi.x, z: choisi.z, a: choisi, m: ANNEAU, coul: ACCENT });
      if (arr) signes.push({ c: 'arrivee', x: arr.x, z: arr.z, a: arr, m: EPINGLE, coul: ROUGE });
      if (dep && dep !== arr) signes.push({ c: 'depart', x: dep.x, z: dep.z, a: dep, m: EPINGLE, coul: VERT });
      for (k = 0; k < etapes.length; k++) { a = route.l[etapes[k]]; if (k === 0 && dep || k === etapes.length - 1 && arr || k === 0 && a.i < 0 && route.temps) continue; signes.push({ c: 'etape' + k, x: a.x, z: a.z, nom: a.nom, rang: dep || a.i >= 0 ? k : k + 1, etape: k, m: ROND, coul: OR }); }
      for (k = 0; k < signes.length; k++) { q = signes[k]; q.px = ex(q.x); q.py = ey(q.z); b = boiteFixe(q.px, q.py, q.m); if (q.a) { surplus.push(q.a.id); cibles.push({ b: b, a: q.a }); } else cibles.push({ b: b, etape: q.etape - (route.l[0].i < 0 ? 1 : 0), nom: q.nom, x: q.x, z: q.z }); }
      /* puis leurs noms */
      for (k = 0; k < signes.length; k++) {
        q = signes[k]; if (gele && q.etape !== undefined) continue;
        b = bout(etat.sens); u = q.a ? b && b.q.terrain === q.a.id && !gele ? (b.q.pentes && !b.q.pentes[b.s] ? 'Piste ' : 'ILS ') + etat.sens.slice(etat.sens.lastIndexOf('/') + 1) : q.c === 'choisi' ? q.a.id + ' · ' + nombre(emprise(q.a).longueur) + NBSP + 'm' : '' : '';
        l = q.a ? titres(q.a, u, q.coul) : [plaque(q.nom, u, q.coul)]; m = q.a && q.c === 'choisi' && palier() >= ECHELLE[q.a.genre] ? { g: 24, d: 24, h: 24, b: 24, y: 0 } : q.m;
        if (!q.a && !q.nom) continue;
        if (etiquette('e' + q.c, l, range(q.c, q.px, q.py, l, m, !!q.a), dt, q.a)) encore = true;
      }
      /* la suite du vol : le prochain point, sa distance et son temps */
      if (ou && !gele) {
        a = route.l[ou.k]; u = a.d - ou.d; v = P.vsol > 15 ? u / P.vsol : route.temps ? (a.t - route.l[ou.k - 1].t) * u / Math.max(1, a.d - route.l[ou.k - 1].d) : 0; x = ex(a.x); y = ey(a.z);
        if (etapes.indexOf(ou.k) < 0 && a.nom) { l = [plaque(a.nom, km(u) + (v ? ' · ' + duree(v) : ''), ACCENT)]; fixes.push([x - 7, y - 7, x + 7, y + 7]); if (etiquette('suivant', l, range('suivant', x, y, l, { g: 12, d: 12, h: 12, b: 12, y: 0 }), dt)) encore = true; }
      }
      /* la distance et le temps de chaque étape, au milieu de ce qu’on en voit */
      for (k = 1; k < etapes.length && !gele; k++) {
        a = route.l[etapes[k - 1]]; b = route.l[etapes[k]]; if (ou && ou.d >= b.d || !(b.d - a.d > 100)) continue;
        u = ou ? Math.max(a.d, ou.d) : a.d; l = plaque(km(b.d - u) + (route.temps ? ' · ' + duree(ou && P.vsol > 15 ? (b.d - u) / P.vsol : (b.t - a.t) * (b.d - u) / (b.d - a.d)) : ''), '', OR, true); c = null;
        for (m = visible(u, b.d), y = cote['btroncon' + k], n = P || elan || anim || geste && (geste.glisse || geste.pince) ? 1 : 0; n < 2 && !c; n++) for (v = -1; m && m[2] > l.w * .8 && !c && v < (n ? 5 : 17); v++) {
          c = placeTroncon(l, m, v < 0 ? y && (n || y.k < 5.5) ? 2 * y.k : 0 : v);
          for (x = 0; x < fixes.length && c; x++) if (chevauche(c, fixes[x])) c = null;
          if (c && !n && couvreAero(c)) c = null;                                     // carte arrêtée : plutôt là où elle ne cache aucun aéroport, que le doigt ne trouverait plus
        }
        if (etiquette('troncon' + k, [l], c, dt)) encore = true;
      }
      if (repere || fondus.descente) { l = [plaque('Descente', '', FEU, true)]; if (etiquette('descente', l, repere && repere.l > 70 && !(ou && ou.k === route.descente) ? range('descente', repere.x, repere.y, l, { g: 10, d: 10, h: 10, b: 10, y: 0 }) : null, dt)) encore = true; }
      prepareIls(choisi, arr);
      /* ce que le doigt couvrait d’autre : une bulle propose d’approcher */
      if (bulle && t - bulle.t > 7000) bulle = null; else if (bulle) dans('bulle', 7100 - (t - bulle.t), demande);
      if (bulle) prepare.bulle = bulle.n + NBSP + (bulle.n > 1 ? 'autres' : 'autre') + ' ici';
      if (bulle || fondus.bulle) {
        l = [plaque(prepare.bulle, '', ACCENT, false, true)]; b = bulle && ecarte(range('bulle', ex(bulle.x), ey(bulle.z), l, { g: 24, d: 24, h: 46, b: 24, y: 24 }, true), ex(bulle.x), ey(bulle.z));
        if (b) cibles.unshift({ b: [b[0] - 6, b[1] - 6, b[2] + 6, b[3] + 6], agir: approche });
        if (etiquette('bulle', l, b, dt)) encore = true;
      }
      if (survol && surplus.indexOf(survol.id) < 0 && !gele) { l = [plaque(B.titre(survol), survol.id + ' · ' + nombre(emprise(survol).longueur) + NBSP + 'm', ACCENT)]; etiquette('survol', l, range('survol', ex(survol.x), ey(survol.z), l, ROND, true), 200); }
      prepare.signes = signes;
      if (seffacent('rose', rose(), boiteRose, dt) || seffacent('echelle', !gele, boiteEchelle, dt)) encore = true;
      return encore;
    }
    /* la rose et l’échelle s’effacent sous un signe, sous l’avion ou sous une étiquette qui n’a pas trouvé d’autre place (« devant ») ; vrai tant que cela bouge */
    var boiteRose = [0, 0, 0, 0], boiteEchelle = [0, 0, 0, 0];
    function seffacent(c, oui, b, dt) { var v = fondus[c] || 0; for (var k = 0; k < devant.length; k++) if (chevauche(b, devant[k])) oui = false; return v !== fondu(c, oui, dt); }

    /* les plaques possibles d’un aéroport : son nom en toutes lettres puis, vu de loin, le lieu seul (« Paris »), qui suffit sur une petite carte */
    function titres(a, t2, coul) {
      var t = B.titre(a), l = B.lieu(a), r = [plaque(t, t2, coul)];
      if (V.mpp > 200 && l && l.length < t.length) r.push(plaque(l, t2, coul));
      return r.length > 1 && V.mpp > 450 && mesure(GRAND, t) > .42 * (L - marges.g - marges.d) ? [r[1]] : r;
    }
    /* la part de la route que l’on voit entre deux distances : [début, fin, longueur à l’écran] */
    function visible(d0, d1) {
      var k, a, b, u, v, r = null, e = [marges.g, marges.h, L - marges.d, H - marges.b], w, p, q, j, P, Q, long = 0;
      for (k = 1; k < trait.length; k++) {
        a = trait[k - 1]; b = trait[k]; w = b[2] - a[2]; if (b[2] < d0 || a[2] > d1 || w <= 0) continue;
        u = Math.max(0, (d0 - a[2]) / w); v = Math.min(1, (d1 - a[2]) / w); P = [a[0] - b[0], b[0] - a[0], a[1] - b[1], b[1] - a[1]]; Q = [a[0] - e[0], e[2] - a[0], a[1] - e[1], e[3] - a[1]];
        for (j = 0; j < 4; j++) { p = P[j]; q = Q[j]; if (Math.abs(p) < 1e-9) { if (q < 0) v = -1; } else if (p < 0) u = Math.max(u, q / p); else v = Math.min(v, q / p); }
        if (u >= v) continue;
        if (!r) r = [a[2] + u * w, 0, 0]; r[1] = a[2] + v * w; long += (v - u) * hyp(b[0] - a[0], b[1] - a[1]);
      }
      if (r) r[2] = long;
      return r;
    }
    function surRoute(d) { for (var k = 1, a, b, u; k < trait.length - 1 && trait[k][2] < d; k++); a = trait[k - 1]; b = trait[k]; u = b[2] > a[2] ? borne((d - a[2]) / (b[2] - a[2]), 0, 1) : 0; return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; }
    /* les plumes d’ILS : de la piste choisie, à défaut de toutes celles de l’aéroport regardé ; de loin, seulement celle du sens choisi */
    function prepareIls(choisi, arr) {
      var b = bout(etat.sens), a = choisi || arr, l = b ? [b.q] : a ? emprise(a).l.slice().sort(function (u, v) { return v.longueur - u.longueur; }) : [], loin = V.mpp > 460, vues = [], k, s, q, x, y, r, n, seuil, dx, dy, p;
      if (gele || !b && loin) return;
      if (b) a = B.aeroport(b.q.terrain);
      /* deux pistes côte à côte : une seule plume tant que l’écran les confond, celle de la plus longue */
      function double(q) { return p !== q && p.dx * q.dx + p.dy * q.dy > .995 && Math.abs((p.x - q.x) * p.dy - (p.y - q.y) * p.dx) < 30; }
      for (k = 0; k < l.length; k++) for (q = l[k], s = 0; s < 2; s++) {
        if (loin && s !== b.s) continue;
        r = Math.max(18520 / V.mpp, 52); n = Math.max(18520 * .042 / V.mpp, 7); seuil = s ? q.b : q.a; x = ex(seuil.x); y = ey(seuil.z); dx = -Math.sin((q.cap + 180 * s) * RAD); dy = Math.cos((q.cap + 180 * s) * RAD);
        p = { a: a, sens: q.id + '/' + q.noms[s], nom: q.noms[s], x: x, y: y, dx: dx, dy: dy, r: r, n: n, barre: !!q.pentes && !q.pentes[s], elu: !!b && b.s === s, seul: !!b };
        if (vues.some(double)) continue;
        vues.push(p);
        if (x + dx * r < -60 && x < -60 || x + dx * r > L + 60 && x > L + 60 || y + dy * r < -60 && y < -60 || y + dy * r > H + 60 && y > H + 60) continue;
        plumes.push(p);
      }
    }
    function dessinePlume(p) {
      var x = p.x, y = p.y, c = p.barre ? '176, 186, 204' : MENTHE, f = p.barre ? .5 : p.elu ? 1 : p.seul ? .5 : .62, bx = x + p.dx * p.r, by = y + p.dy * p.r, nx = -p.dy * p.n, ny = p.dx * p.n, mx = x + p.dx * p.r * .93, my = y + p.dy * p.r * .93, u;
      g.lineJoin = 'round';
      for (u = 0; u < 2; u++) { g.beginPath(); g.moveTo(x, y); g.lineTo(bx + (u ? nx : -nx), by + (u ? ny : -ny)); g.lineTo(mx, my); g.closePath(); g.fillStyle = 'rgba(' + c + ', ' + (u ? .62 : .26) * f + ')'; g.fill(); }
      g.beginPath(); g.moveTo(x, y); g.lineTo(bx + nx, by + ny); g.lineTo(mx, my); g.lineTo(bx - nx, by - ny); g.closePath();
      g.strokeStyle = 'rgba(' + ENCRE + ', ' + .6 * f + ')'; g.lineWidth = 3; g.stroke(); g.strokeStyle = 'rgba(' + c + ', ' + .95 * f + ')'; g.lineWidth = p.elu ? 1.8 : 1.2; g.stroke();
      if (p.barre) { bx = x + p.dx * p.r * .6; by = y + p.dy * p.r * .6; u = 5; trait2(bx - u, by - u, bx + u, by + u, 'rgba(' + ENCRE + ', .85)', 5); trait2(bx + u, by - u, bx - u, by + u, 'rgba(' + ENCRE + ', .85)', 5); trait2(bx - u, by - u, bx + u, by + u, '#ff8a7a', 2.4); trait2(bx + u, by - u, bx - u, by + u, '#ff8a7a', 2.4); }
    }
    function dessineRoute() {
      var k, d, T = etat.trace, n, x, y, px, py, fin;
      for (k = 0; k < plumes.length; k++) if (!plumes[k].elu) dessinePlume(plumes[k]);
      for (k = 0; k < plumes.length; k++) if (plumes[k].elu) dessinePlume(plumes[k]);
      g.lineJoin = g.lineCap = 'round';
      if (route && trait.length > 1) {
        d = route.ou ? route.ou.d : 0; fin = route.total * route.e; k = route.descente > 0 ? route.l[route.descente].d : route.total;
        if (portion(0, fin)) { g.strokeStyle = 'rgba(' + ENCRE + ', .6)'; g.lineWidth = gele ? 6 : 8; g.stroke(); }
        if (d && portion(0, Math.min(d, fin))) { g.strokeStyle = 'rgba(255, 255, 255, .35)'; g.lineWidth = 3; g.stroke(); }
        if (portion(d, Math.min(k, fin))) { g.strokeStyle = OR; g.lineWidth = gele ? 3.4 : 4.4; g.stroke(); }
        if (fin > k && portion(Math.max(d, k), fin)) { g.strokeStyle = FEU; g.lineWidth = gele ? 3.4 : 4.4; g.stroke(); }
      }
      if (T && T.length > 3 && !gele) {
        g.beginPath(); px = py = 1e9;
        for (k = 0, n = T.length - 1; k < n; k += 2) { x = ex(T[k]); y = ey(T[k + 1]); if (Math.abs(x - px) + Math.abs(y - py) < 2 && k < n - 2) continue; if (px > 9e8) g.moveTo(x, y); else g.lineTo(x, y); px = x; py = y; }
        g.strokeStyle = 'rgba(' + ENCRE + ', .7)'; g.lineWidth = 5; g.stroke(); g.strokeStyle = '#ffffff'; g.lineWidth = 2.4; g.stroke();
      }
    }
    function epingle(quoi, coul) {
      return timbre('p' + quoi, 40, 50, 20, 44, function (x) {
        x.save(); x.translate(20, 44); x.scale(1, .36); disque(x, 0, 0, 8, 'rgba(' + ENCRE + ', .5)'); x.restore();
        x.beginPath(); x.arc(20, 19, 14.5, Math.PI * .86, Math.PI * .14); x.quadraticCurveTo(29, 34, 20, 44); x.quadraticCurveTo(11, 34, 20 - 14.5 * Math.cos(.14 * Math.PI), 19 + 14.5 * Math.sin(.14 * Math.PI)); x.closePath();
        x.fillStyle = coul; x.fill(); x.strokeStyle = 'rgba(' + ENCRE + ', .55)'; x.lineWidth = 4; x.stroke(); x.strokeStyle = '#ffffff'; x.lineWidth = 2.2; x.stroke(); x.fillStyle = coul; x.fill();
        x.translate(20, 19); x.rotate((quoi === 'depart' ? 45 : 135) * RAD); silhouette(x, 'gros', 9.4); x.fillStyle = '#ffffff'; x.fill();
      });
    }
    function dessineDessus(t) {
      var k, q, e, P = etat.position, x, y, l = prepare.signes;
      g.setTransform(1, 0, 0, 1, 0, 0);
      for (k = 0; k < numerote.length; k += 7) colle(timbreNumero(numerote[k], numerote[k + 3], numerote[k + 5], numerote[k + 6]), numerote[k + 1], numerote[k + 2], numerote[k + 4]);
      if (repere && route.e === 1) colle(timbre('pd', 16, 16, 8, 8, function (x) { disque(x, 8, 8, 6, 'rgba(' + ENCRE + ', .8)'); disque(x, 8, 8, 4.4, FEU); }), repere.x, repere.y, 1);
      for (k = l.length - 1; k >= 0; k--) {
        q = l[k]; if (q.px < -40 || q.px > L + 40 || q.py < -10 || q.py > H + 60) continue;
        if (q.m === EPINGLE) colle(epingle(q.c, q.coul), q.px, q.py, 1);
        else if (q.m === ROND) colle(rond(q.rang), q.px, q.py, 1);
        else { g.setTransform(D, 0, 0, D, 0, 0); g.globalAlpha = 1; e = palier() >= ECHELLE[q.a.genre] ? 22 : 15; [['rgba(' + ENCRE + ', .55)', 6.5], ['#ffffff', 4], [ACCENT, 1.8]].forEach(function (c) { g.beginPath(); g.arc(q.px, q.py, e, 0, 7); g.strokeStyle = c[0]; g.lineWidth = c[1]; g.stroke(); }); g.setTransform(1, 0, 0, 1, 0, 0); if (e < 20) colle(timbre('ac', 30, 30, 15, 15, function (x) { disque(x, 15, 15, 11, '#1868e0'); x.translate(15, 15); x.rotate(45 * RAD); silhouette(x, 'gros', 8); x.fillStyle = '#ffffff'; x.fill(); }), q.px, q.py, 1); }
      }
      for (k = 0; k < dessus.length; k++) dessus[k]();
      g.setTransform(D, 0, 0, D, 0, 0); g.globalAlpha = 1;
      if (P) {
        x = ex(P.x); y = ey(P.z);
        if (x > -30 && x < L + 30 && y > -30 && y < H + 30) {
          g.save(); g.translate(x, y); g.rotate((P.cap || 0) * RAD); silhouette(g, SILHOUETTE[etat.avion] || 'jet', 15); g.lineJoin = 'round';
          g.strokeStyle = 'rgba(' + ENCRE + ', .85)'; g.lineWidth = 5; g.stroke(); g.fillStyle = '#ffffff'; g.fill(); g.strokeStyle = ACCENT; g.lineWidth = 1.2; g.stroke(); g.restore();
        }
      }
      if (onde) { e = (t - onde.t) / 380; if (e < 1) { g.beginPath(); g.arc(ex(onde.x), ey(onde.z), 8 + 22 * doux(e), 0, 7); g.strokeStyle = 'rgba(255, 255, 255, ' + (1 - e) * .8 + ')'; g.lineWidth = 2.5; g.stroke(); demande(); } else onde = null; }
      if (fondus.rose) dessineRose(fondus.rose);
      if (fondus.echelle) dessineEchelle(fondus.echelle);
    }
    function rond(n) { return timbre('r' + n, 30, 30, 15, 15, function (x) { disque(x, 15, 15, 13.4, 'rgba(' + ENCRE + ', .5)'); disque(x, 15, 15, 12, '#ffffff'); disque(x, 15, 15, 10, OR); ecrit(x, String(n), { t: 13.5 / E, g: 900, f: TEXTE, c: '#1b2440', e: 0 }, 15, 15.7, .5, true); }); }
    /* le nord : dans ce plan, il penche à gauche à l’est de l’Europe et à droite à l’ouest ; la petite rose le montre. Sur une toute petite carte, seulement s’il penche assez pour tromper */
    function nord() { var w = monde(centreX(), centreY()); return -GG.sim.europe.gamma(GG.sim.europe.versGeo(w.x, w.z).lon); }
    function rose() { return !gele && H > 150 && L > 220 && (H > 320 && L > 300 || Math.abs(nord()) > 12); }
    function dessineRose(v) {
      var x = L - marges.d - 33, y = marges.h + 33, a = nord() * RAD, k;
      g.globalAlpha = v; disque(g, x, y, 22, 'rgba(9, 24, 54, .78)'); g.strokeStyle = 'rgba(255, 255, 255, .35)'; g.lineWidth = 1; g.stroke();
      g.save(); g.translate(x, y); g.rotate(a);
      for (k = 0; k < 8; k++) { g.rotate(Math.PI / 4); if (k % 2) disque(g, 0, -17.5, 1, 'rgba(255, 255, 255, .5)'); }
      g.beginPath(); g.moveTo(0, -9); g.lineTo(4.6, 3); g.lineTo(-4.6, 3); g.closePath(); g.fillStyle = ROUGE; g.fill(); g.beginPath(); g.moveTo(0, 15); g.lineTo(4.6, 3); g.lineTo(-4.6, 3); g.closePath(); g.fillStyle = '#e8eef8'; g.fill();
      g.fillStyle = '#ffffff'; g.font = '700 10.5px ' + TITRE; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('N', 0, -14.6); g.restore(); g.globalAlpha = 1;
    }
    /* d : la distance ronde que l’échelle montre ; l : sa longueur à l’écran */
    function echelle() { var max = Math.min(120, L * .28) * V.mpp, d = Math.pow(10, Math.floor(Math.log(max) / Math.LN10)); d *= max / d >= 5 ? 5 : max / d >= 2 ? 2 : 1; return { d: d, l: d / V.mpp }; }
    function dessineEchelle(v) {
      var x = marges.g + 12, y = H - marges.b - 12, d = echelle().d, w = d / V.mpp;
      g.globalAlpha = v; g.lineCap = g.lineJoin = 'round'; g.beginPath(); g.moveTo(x, y - 5); g.lineTo(x, y); g.lineTo(x + w, y); g.lineTo(x + w, y - 5); g.strokeStyle = 'rgba(' + ENCRE + ', .8)'; g.lineWidth = 4.4; g.stroke(); g.strokeStyle = '#ffffff'; g.lineWidth = 1.8; g.stroke();
      g.setTransform(1, 0, 0, 1, 0, 0); colle(timbre('k' + d, 90, 22, 45, 11, function (q) { ecrit(q, km(d), { t: 12, g: 800, f: TEXTE, c: '#ffffff', e: 0 }, 45, 11, .5); }), x + Math.max(w / 2, 20), y - 14, v); g.setTransform(D, 0, 0, D, 0, 0);
    }

    /* ================================================================ 3.7 les gestes */
    var doigts = [], geste = null, dernier = null;
    function ou(e) {
      var q = o.point ? o.point(e) : null, r;
      if (!q) { r = toile.getBoundingClientRect(); q = { x: (e.clientX - r.left) * L / (r.width || L), y: (e.clientY - r.top) * H / (r.height || H) }; }
      return { x: q.x, y: q.y };
    }
    function doigt(e) { for (var k = 0; k < doigts.length; k++) if (doigts[k].id === e.pointerId) return doigts[k]; return null; }
    function libreDe() { cadre = null; suspendu = false; anim = elan = null; }
    /* la vitesse d’un geste, sur ses derniers instants */
    function vitesse(l, k, t) { var b = l[l.length - 1], a; if (!b || t - b[0] > 70) return 0; for (var i = l.length - 1; i > 0 && b[0] - l[i - 1][0] < 100; i--); a = l[i]; return b[0] - a[0] > 8 ? (b[k] - a[k]) / (b[0] - a[0]) : 0; }
    function note(l, q) { l.push(q); if (l.length > 24) l.shift(); }
    function pose1(e) {
      var q, t = maintenant(), d, vif;
      if (gele || !L || !vivant || doigts.length > 1 || e.pointerType === 'mouse' && e.button) return;
      q = ou(e); d = { id: e.pointerId, x: q.x, y: q.y, x0: q.x, y0: q.y, souris: e.pointerType === 'mouse' };
      try { toile.setPointerCapture(e.pointerId); } catch (x) { /* le doigt est déjà reparti */ }
      vif = elan ? hyp(elan.x, elan.y) > .12 || elan.z : anim && (anim.vol ? t - anim.t0 < anim.ms * .8 : false);
      doigts.push(d); survol = null;
      if (doigts.length === 2) {
        oublieDans('appui'); dernier = null;
        geste = { deux: true, t0: t, ecart: ecartDoigts(), c: milieu(), h: [], arrete: geste && geste.glisse }; elan = null;
      } else {
        geste = { t0: t, h: [], arrete: vif, double: !!dernier && t - dernier.t < 320 && hyp(q.x - dernier.x, q.y - dernier.y) < 40 };
        if (geste.double) oublieDans('appui');
        if (elan || anim && anim.vol) { libreDe(); demande(); }
      }
    }
    function ecartDoigts() { return Math.max(10, hyp(doigts[0].x - doigts[1].x, doigts[0].y - doigts[1].y)); }
    function milieu() { return { x: (doigts[0].x + doigts[1].x) / 2, y: (doigts[0].y + doigts[1].y) / 2 }; }
    function bouge(e) {
      var d = doigt(e), q, t = maintenant(), a, c, k; if (gele || !vivant || !L) return;
      if (!d) { if (e.pointerType === 'mouse' && !doigts.length) survole(ou(e)); return; }
      q = ou(e);
      if (geste.deux && doigts.length === 2) {
        a = ecartDoigts(); c = milieu(); d.x = q.x; d.y = q.y;
        if (!geste.pince) { if (Math.abs(ecartDoigts() - geste.ecart) < 7 && hyp(milieu().x - geste.c.x, milieu().y - geste.c.y) < 9) return; geste.pince = true; libreDe(); bulle = null; }
        k = ecartDoigts() / a; geste.log = (geste.log || 0) + Math.log(k); note(geste.h, [t, geste.log]);
        if (suit) zoomeSur(k, centreX(), centreY());                                  // on suit l’avion : le pincement garde l’avion au centre
        else { q = milieu(); V.x -= (q.x - c.x) * V.mpp; V.z -= (q.y - c.y) * V.mpp; zoomeSur(k, q.x, q.y); }
        return;
      }
      if (!geste.glisse) {
        if (hyp(q.x - d.x0, q.y - d.y0) < (d.souris ? 4 : 8)) return;
        geste.glisse = true; libreDe(); if (!geste.double) { suit = false; bulle = null; }
        d.x = q.x; d.y = q.y; note(geste.h, [t, q.x, q.y]); return;
      }
      if (geste.double) zoomeSur(Math.exp((q.y - d.y) / 130), d.x0, d.y0);            // double appui tenu : monter ou descendre le doigt zoome
      else { V.x -= (q.x - d.x) * V.mpp; V.z -= (q.y - d.y) * V.mpp; borneVue(V); note(geste.h, [t, q.x, q.y]); }
      d.x = q.x; d.y = q.y; demande();
    }
    function leve(e) {
      var d = doigt(e), t = maintenant(), G = geste, c; if (!d) return;
      if (doigts.length === 2) {
        c = milieu(); doigts.splice(doigts.indexOf(d), 1);
        d = doigts[0]; d.x0 = d.x; d.y0 = d.y;
        /* un doigt reste : il glisse à son tour, sans saut */
        geste = { t0: G.t0, h: [], apres: true, glisse: !!G.pince, arrete: true, deux1: !G.pince && t - G.t0 < 320 ? c : null, vz: G.pince ? vitesse(G.h, 1, t) : 0, tz: t, c: c };
        return;
      }
      doigts.length = 0; geste = null;
      if (e.type !== 'pointerup') return;
      if (G.deux1 && t - G.t0 < 420) { glisseZoom(.5, G.deux1.x, G.deux1.y); return; }                 // deux doigts tapotent : on recule
      if (G.vz && t - G.tz < 90 && !calme && Math.abs(G.vz) > 5e-4) { elan = { x: 0, y: 0, z: borne(G.vz, -.006, .006), cx: G.c.x, cy: G.c.y }; demande(); return; }
      if (G.glisse) {
        c = { x: vitesse(G.h, 1, t), y: vitesse(G.h, 2, t) }; d = hyp(c.x, c.y);
        if (!G.double && !calme && d > .06) { e = Math.min(1, 4 / d); elan = { x: c.x * e, y: c.y * e, z: 0 }; }
        demande(); return;
      }
      if (G.double) { dernier = null; glisseZoom(2, suit ? centreX() : d.x0, suit ? centreY() : d.y0); return; }
      if (G.arrete || t - G.t0 > 700) return;                                        // toucher une carte qui file l’arrête, rien de plus
      dernier = { t: t, x: d.x0, y: d.y0 }; tape(d.x0, d.y0, d.souris);
    }
    function molette(e) {
      if (gele || !L) return;
      var q = ou(e), k = Math.exp(-borne(e.deltaY * (e.deltaMode === 1 ? 18 : 1), -240, 240) * (e.ctrlKey ? .01 : .0022)); if (e.preventDefault) e.preventDefault();
      cadre = null; bulle = null; if (suit) { q.x = centreX(); q.y = centreY(); }
      if (Math.abs(e.deltaY) >= 50 && !e.ctrlKey) glisseZoom(k, q.x, q.y, 170); else { anim = elan = null; zoomeSur(k, q.x, q.y); }
    }
    var echelleG = 1;
    function pinceSafari(e) {                                                          // le pavé tactile d’un Mac sous Safari ; sur un iPhone, les doigts ont déjà tout dit
      if (e.preventDefault) e.preventDefault(); if (gele || !L || doigts.length) return;
      if (e.type === 'gesturestart') echelleG = 1; else if (e.scale > 0) { var q = ou(e); libreDe(); zoomeSur(e.scale / echelleG, q.x, q.y); echelleG = e.scale; }
    }
    function survole(q) { var a = vise(q.x, q.y, 12).a || null; if (a !== survol) { survol = a; toile.style.cursor = a ? 'pointer' : 'grab'; demande(); } }
    function sort() { if (survol) { survol = null; demande(); } }

    /* l’aéroport que désigne le doigt : le plus près, les grands comptant pour plus près qu’ils ne sont */
    function vise(x, y, r) {
      var p = palier(), k, i, a, d, e, l, j, q, bon = null, m = r, u, v, vrai = 1e9;
      for (k = 0; k < cibles.length; k++) { q = cibles[k]; if (q.agir && dedans(q.b, x, y, 0)) return q; }
      for (k = 0; k < cibles.length; k++) { q = cibles[k]; if (q.piste && dedans(q.b, x, y, 5)) return q; }
      for (k = 0; k < cibles.length; k++) { q = cibles[k]; if (!q.piste && dedans(q.b, x, y, 2)) return q; }
      for (k = 0; k < plumes.length; k++) { q = plumes[k]; u = (x - q.x) * q.dx + (y - q.y) * q.dy; v = Math.abs((y - q.y) * q.dx - (x - q.x) * q.dy); if (u > 12 && u < q.r + 6 && v < Math.max(12, q.n * u / q.r + 5)) return { a: q.a, piste: q.sens }; }
      for (k = 0; k < actifs.length; k++) {
        i = actifs[k]; if (O.type[i] !== AERO || alpha[i] < .3) continue;
        a = B.aeroports[O.ref[i]]; d = hyp(ex(a.x) - x, ey(a.z) - y);
        if (d < 400 && p >= ECHELLE[a.genre]) for (l = emprise(a).l, j = 0; j < l.length; j++) d = Math.min(d, auSegment(x, y, ex(l[j].a.x), ey(l[j].a.z), ex(l[j].b.x), ey(l[j].b.z)));
        e = d; d -= [0, 4, 9][a.genre] - (court(a) ? 4 : 0); if (d < m) { m = d; bon = a; vrai = e; }
      }
      q = vrai > 18 ? lit(x, y, Math.min(12, vrai)) : null; if (q && q.a) return q;             // en plein sur un nom, c’est ce nom que l’on veut, pas un rond du voisinage
      if (incomplet) {                                                               // un doigt plus rapide que les ronds : le grand aéroport qui va paraître là, celui qui l’emportera sur ses voisins
        u = monde(x, y); l = []; v = ecart(p) * V.mpp;
        B.pres(u.x, u.z, (r + 45) * V.mpp, 500).filter(function (e) { return e.a.genre === 2 && e.a.ligne; }).sort(function (e, f) { return e.a.rang - f.a.rang; }).forEach(function (e) {
          if (l.some(function (f) { return hyp(f.x - e.a.x, f.z - e.a.z) < v; })) return;
          l.push(e.a); if (e.d / V.mpp - 9 < m) { m = e.d / V.mpp - 9; bon = e.a; }
        });
      }
      return bon ? { a: bon } : q || {};
    }
    /* le nom sous le doigt, ou le point d’une ville à moins de « pres » pixels : l’aéroport qu’il désigne ; à défaut, le lieu lui-même */
    function lit(x, y, pres) {
      var k, q, i, T, a, lieu = null;
      for (k = 0; k < poses.length; k++) {
        q = poses[k]; i = q[4]; if (!(i >= 0)) continue;
        T = O.type[i]; if (!dedans(q, x, y, 3) && !(T === VILLE && hyp(ex(O.x[i]) - x, ey(O.z[i]) - y) < pres)) continue;
        a = nomme(T) ? B.aeroports[O.ref[i]] : T === VILLE ? dessert(O.ref[i]) : null; if (a) return { a: a };
        lieu = lieu || { nom: nomDe(i), x: O.x[i], z: O.z[i], region: T === PAYS || T === EAU || T === MASSIF };
      }
      return lieu;
    }
    /* toucher le nom d’une ville, c’est choisir son aéroport, tant que l’écran ne les sépare pas */
    function dessert(k) {
      var x = B.villes.x[k], z = B.villes.z[k], a = O.aero[k] < 0 ? null : B.aeroports[O.aero[k]], l = B.pres(x, z, Math.min(50000, 60 * V.mpp), 60), bon = null, m = -1e9, i, s;
      if (a && hyp(a.x - x, a.z - z) < 60 * V.mpp) return a;
      for (i = 0; i < l.length; i++) { s = l[i].a.genre * 60 + (l[i].a.ligne ? 60 : 0) - l[i].d / 1000 - l[i].a.rang / 100; if ((l[i].a.genre || l[i].a.ligne) && s > m) { m = s; bon = l[i].a; } }
      return bon;
    }
    function tape(x, y, souris) {
      var q = vise(x, y, souris ? 16 : 27), w = monde(x, y), l, gros = V.mpp > 330, info;
      if (q.agir) { q.agir(); return; }
      bulle = null; onde = { x: w.x, z: w.z, t: maintenant() };
      info = { x: w.x, z: w.z, nom: '', piste: q.piste || null, autres: [], etape: nb(q.etape) ? q.etape : null };
      if (q.a) {
        l = B.pres(w.x, w.z, 24 * V.mpp, 500).filter(function (v) { return v.a !== q.a && (!gros || v.a.genre || v.a.ligne); });
        info.autres = l.map(function (v) { return v.a; });
        if (o.choisir) o.choisir(q.a, info);
        if (!q.piste && l.length && V.mpp > 12) bulle = { x: q.a.x, z: q.a.z, n: l.length, liste: [q.a].concat(info.autres), t: maintenant() };
        demande(); return;
      }
      if (q.nom && !q.region) { info.nom = q.nom; info.x = q.x; info.z = q.z; }
      demande();
      dans('appui', 300, function () { if (o.choisir) o.choisir(null, info); });      // le temps de voir si c’est un double appui
    }
    /* la bulle « 9 autres ici » : on approche jusqu’à les séparer */
    function approche() {
      var l = bulle.liste, v; bulle = null; suit = suspendu = false; cadre = null;
      v = vueDe(l, 70); if (v) { v.mpp = Math.min(v.mpp, V.mpp / 2); borneVue(v); vole(v); }
    }

    /* ================================================================ 3.8 l’interface */
    C.vue = function (v) {
      if (!v) return { x: V.x, z: V.z, mpp: V.mpp };
      if (!vivant) return;
      libreDe(); suit = false; V.x = v.x; V.z = v.z; V.mpp = v.mpp; if (L) { borneVue(V); demande(); }
    };
    C.cadrer = function (points, marge) {
      var neuve = !cadre && !image, v; if (!vivant || !points || !points.length) return;
      cadre = { points: points.slice(), marge: marge || 0 }; suit = suspendu = false; if (!L) return;
      v = vueDe(cadre.points, cadre.marge); if (!v) return;
      if (gele || neuve) { anim = elan = null; pose(v.x, v.z, v.mpp); } else vole(v);
    };
    C.cadree = function () { return !!cadre; };
    C.zoom = function (k, x, y) { if (vivant && L && k > 0) { cadre = null; glisseZoom(k, nb(x) ? x : centreX(), nb(y) ? y : centreY()); } };
    C.suivre = function (oui) {
      if (!vivant) return; suit = !!oui; suspendu = false; cadre = null;
      if (suit && etat.position && L) { suit = false; vole(borneVue({ x: etat.position.x - (centreX() - L / 2) * V.mpp, z: etat.position.z - (centreY() - H / 2) * V.mpp, mpp: V.mpp })); suit = true; }
    };
    C.suit = function () { return suit; };
    C.maj = function (n) {
      if (!vivant || !n) return;
      var k, r, d, change = false, P = n.position, A = etat.position, meme = n.plan === etat.plan && !!n.plan && !!n.plan.points, ferme = n.choisi === null && !!etat.choisi;      // meme : le vol que l’on suit déjà
      if (ferme) bulle = null;                                                        // la fiche se ferme : « 9 autres ici » n’a plus d’objet
      for (k in etat) if (n[k] !== undefined && k !== 'position' && etat[k] !== n[k]) { etat[k] = n[k]; change = true; }
      if (n.marges && JSON.stringify(n.marges) !== JSON.stringify(marges)) {
        d = marges; marges = { h: n.marges.h || 0, d: n.marges.d || 0, b: n.marges.b || 0, g: n.marges.g || 0 }; change = true;
        if (cadre && L) C.cadrer(cadre.points, cadre.marge); else if (suit) C.suivre(true);
        r = L && etat.choisi && B.aeroport(etat.choisi); if (r) decouvre(r, d);
      }
      if (ferme && suspendu) C.suivre(true);
      if (n.plan !== undefined && !meme) { r = lisPlan(n.plan); k = route ? route.cle : ''; route = r; if ((r ? r.cle : '') !== k) { change = true; routeT = maintenant(); replace(); } }
      if (P !== undefined) {                                                          // l’avion bouge soixante fois par seconde : on ne redessine que si cela se voit
        d = P && A ? hyp(P.x - A.xd, P.z - A.zd) / V.mpp : 9;
        if (!P || !A || d > .35 || Math.abs((P.cap || 0) - A.capd) > .8) { change = true; etat.position = P ? { x: P.x, z: P.z, cap: P.cap || 0, vsol: P.vsol || 0, xd: P.x, zd: P.z, capd: P.cap || 0 } : null; }
        else { A.x = P.x; A.z = P.z; A.cap = P.cap || 0; A.vsol = P.vsol || 0; }
      }
      if (change) demande();
    };
    C.taille = function () {
      var l, h, d, e, v; if (!vivant) return;
      l = toile.clientWidth | 0; h = toile.clientHeight | 0;
      if (l < 2 || h < 2) { L = H = 0; endort(); return; }
      d = o.densite || borne(root.devicePixelRatio || 1, 1, 3); d = Math.min(d, Math.sqrt(5e6 / (l * h)));
      if (l === L && h === H && Math.abs(d - D) < .01) return;
      e = l > 1100 ? 1.12 : l > 700 ? 1.06 : 1; if (e !== E || Math.abs(d - D) > .01) { E = e; D = d; videNoms(); }
      L = l; H = h; toile.width = Math.round(l * d); toile.height = Math.round(h * d);
      if (toile.clientWidth !== l || toile.clientHeight !== h) { toile.style.width = l + 'px'; toile.style.height = h + 'px'; }      // toile sans taille en CSS : elle grandirait avec sa densité
      if (!V.mpp && !cadre) cadre = { points: [{ x: -1250000, z: -2550000 }, { x: 1750000, z: 1000000 }], marge: 0 };              // l’Europe, de Lisbonne au cap Nord
      if (cadre) { v = vueDe(cadre.points, cadre.marge); if (v) { V.x = v.x; V.z = v.z; V.mpp = v.mpp; anim = elan = null; } }
      borneVue(V); avant = maintenant(); sale = false; if (dessine(avant, 16)) demande();
    };
    C.geler = function (oui) {
      if (!vivant) return; gele = !!oui; doigts.length = 0; geste = null; bulle = survol = null; if (gele) { anim = elan = null; suit = false; }
      toile.style.touchAction = gele ? 'auto' : 'none'; demande();
    };
    C.detruire = function () {
      if (!vivant) return; vivant = false; endort();
      for (var k in minuteurs) clearTimeout(minuteurs[k]);
      for (k in enCours) abandonne(k);
      for (k in tuiles) oublie(tuiles[k]);
      videTimbres(1e9); if (temoins) temoins.c.width = temoins.c.height = 0; if (brume) brume.width = brume.height = 0; brume = temoins = null;
      ecoutes.forEach(function (q) { q[0].removeEventListener(q[1], q[2], q[3]); }); if (veille) veille.disconnect();
      for (k in styles) toile.style[k] = styles[k];
      toile.width = toile.height = 1; doigts.length = actifs.length = 0; L = H = 0; route = null; etat = { plan: null, position: null };
    };

    var ecoutes = [], styles = {}, veille = null;
    (function () {
      var s = { touchAction: 'none', userSelect: 'none', webkitUserSelect: 'none', webkitTouchCallout: 'none', webkitTapHighlightColor: 'transparent', cursor: 'grab' }, k;
      function ecoute(quoi, f, p, ou) { ou = ou || toile; ou.addEventListener(quoi, f, p); ecoutes.push([ou, quoi, f, p]); }
      for (k in s) { styles[k] = toile.style[k] || ''; toile.style[k] = s[k]; }
      ecoute('pointerdown', pose1); ecoute('pointermove', bouge); ecoute('pointerup', leve); ecoute('pointercancel', leve); ecoute('lostpointercapture', leve); ecoute('pointerleave', sort);
      ecoute('wheel', molette, { passive: false }); ecoute('gesturestart', pinceSafari, { passive: false }); ecoute('gesturechange', pinceSafari, { passive: false }); ecoute('contextmenu', function (e) { e.preventDefault(); });
      ecoute('contextrestored', retour); if (doc && doc.addEventListener) ecoute('visibilitychange', retour, false, doc);
      if (root.ResizeObserver) { veille = new root.ResizeObserver(function () { if (vivant) C.taille(); }); veille.observe(toile); }
    })();
    /* les noms attendent un instant les polices du jeu, pour ne pas changer de dessin sous les yeux */
    (function () {
      var f = doc && doc.fonts;
      function pretes() { if (!mesurees) { mesurees = true; LETTRES = {}; } if (!vivant) return; lettres = true; videNoms(); demande(); }
      videNoms();
      if (!f || !f.load || mesurees) { lettres = true; return; }
      Promise.all(['600 16px ' + TITRE, '800 16px ' + TEXTE, 'italic 700 16px ' + TEXTE].map(function (q) { return f.load(q, 'AéŒłşğ'); })).then(pretes, pretes);
      dans('polices', 900, function () { if (!lettres) { lettres = true; demande(); } });
    })();
    /* pour les essais : l’état de la mémoire, et chaque texte dessiné avec la boîte qu’il occupe */
    C._etat = function () { return { image: image, repos: !raf, enCours: nCours, tuiles: Object.keys(tuiles).length, octets: octets, octetsTimbres: octetsT, posees: posees, niveau: L ? niveau(V.mpp) : -1, palier: palier(), actifs: actifs.length, bulle: bulle ? bulle.n : 0 }; };
    C._textes = function () { return poses.filter(function (q) { return q[4] >= 0 && O.type[q[4]] !== AERO; }).map(function (q) { return { nom: nomDe(q[4]), type: O.type[q[4]], b: q.slice(0, 4), alpha: alpha[q[4]] }; }); };
    C._aeros = function (tous) { var R = etage(palier()); return actifs.filter(function (i) { return O.type[i] === AERO && (alpha[i] > .3 || tous && R[i] > 1); }).map(function (i) { var a = B.aeroports[O.ref[i]]; return { a: a, x: ex(a.x), y: ey(a.z) }; }); };
    C.taille();
    return C;
  }

  GG.sim.carte = { creer: creer, _index: indexe, _coupe: coupe, _km: km, _duree: duree };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.carte;
})(typeof self !== 'undefined' ? self : globalThis);
