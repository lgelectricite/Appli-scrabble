/*
 * Corniche — les routes : lecture de data/corniche/reseau.bin, pur calcul (ni DOM, ni THREE, ni réseau ; testable dans Node).
 *
 *   var r = GG.sim.route.creer(reseau, index)      reseau = lirePaquet(reseau.bin), index = corniche.json
 *   r.poser('c_r', paquetS, paquetB) ; r.retirer('c_r') ; r.pose('c_r') ; r.repli = function (x, z) → altitude
 *   r.place = { x, z, long } ou null, avant r.poser : la place d’une mission, autour de laquelle les murs sont gardés même loin des rues
 *   r.renverser(id) ; r.relever([id]) ; r.renverse(id)      objets légers couchés ; id = « c_r:i », i = rang dans les objets (ox, oz, ot…) du secteur
 *   r.murs = { ox, oz, gx, gz, dx, dz, nx, nz }      pied des murs, bouts évasés et raccordés : par point (gauche g, droite d, relatifs à ox, oz) et par sommet de carrefour (nx, nz)
 *   r.lire(t, u, s) ; r.proche(x, z, y, s, k) ; r.sol(x, z, y, s, k) ; r.contacts(x, z, y, rayon, liste) → n
 *   r.troncon(t) ; r.noeud(n) ; r.carrefour(n) ; r.voie(t, sens, rang, u) ; r.sorties(noeud, code)
 *   r.vivant(code) → la route continue toujours par là, sans demi-tour sur place ; r.fermees() → les rues fermées [{ t, u, x, y, z }]
 *   r.itineraire(id, uDebut, uFin, sens) | r.chemin(de, vers, {classes, eviter, par:[lieux à traverser]}) → P
 *   P = { long, codes, lire(q, s), proche(x, z, y, s, k), voie(q, rang) → { d, largeur, biais, courbure }, limite(q), conseil(q, adherence, confort, frein, volant), annonce(q), doux? (part de l’adhérence, posée par une mission délicate) }
 *       k = mémoire de l’appelant ; après une remise sur la route, k = { vers: q } : un parcours peut passer deux fois au même endroit
 *   r.lieu(id) ; r.secteurs(x, z, rayon, liste) ; r.stats() ; r.brut (tableaux décodés, pour dessiner)
 *
 * Interface complète : docs/JEU-VOITURE.md §2.4 et §2.9. Repère du jeu : x est, y haut, z sud, en mètres.
 *   d > 0 à droite du sens du tronçon ; courbure > 0 = tourne à droite ; cap 0 = nord, 90 = est.
 *   code = tronçon × 2, + 1 s’il est parcouru à l’envers.
 *
 * Par construction des données, deux tronçons au plus touchent un nœud (la route qui passe) : ils s’y prolongent sans cassure.
 * Les autres s’arrêtent au bord de la chaussée qu’ils rejoignent ; l’embouchure est un petit maillage (px, pz, py, pi).
 * Rien n’est alloué par lire, proche, sol, contacts et par les fonctions de P : les objets « s » et « k » sont à l’appelant.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var DEG = 180 / Math.PI, G = 9.81;
  /* bords (§2.4) : 0 rien … 11 paroi de tunnel */
  var BORDS = ['rien', 'accotement', 'trottoir', 'muret', 'parapet', 'glissiere', 'garde-corps', 'mur', 'rocher', 'facade', 'quai', 'tunnel'];
  var MOU = [0, 0, 0, 0, 0, 0.4, 0.2, 0, 0, 0.1, 0.3, 0];
  var HAUT = [0, 0, 0, 0.6, 0.9, 0.75, 1.05, 3, 3, 3, 0.8, 4.5];
  var TUNNEL = 1, PONT = 2, VILLE = 4, PARKING = 128;
  var DEPORTS = [0, -0.9, -1.8, 0.7];                          // m : de combien on peut s’écarter de sa voie pour ouvrir un virage serré
  var ILOT = 2.6;                                              // m : jusqu’à ce rayon, l’îlot d’un giratoire se franchit
  var BIAIS = 0.05;                                            // m par mètre : de combien une voie se déporte, au plus, pour contourner un rétrécissement
  var MARGE = 1.15;                                            // m : du milieu d’une voiture au bord du bitume, au moins
  var BORDURE = 0.12, BISEAU = 0.08;                          // trottoir : hauteur, largeur du biseau franchissable
  /* sols : adhérence sur sec, résistance au roulement, grain (m) */
  var SOLS = {
    chaussee: [1, 0.012, 0.004], marquage: [0.95, 0.012, 0.002], paves: [0.85, 0.02, 0.012], trottoir: [0.9, 0.015, 0.005],
    accotement: [0.62, 0.045, 0.02], terre: [0.65, 0.05, 0.025], herbe: [0.45, 0.08, 0.02], gravier: [0.55, 0.1, 0.02],
    sable: [0.4, 0.2, 0.015], roche: [0.8, 0.03, 0.05], beton: [0.95, 0.013, 0.004], eau: [0.2, 0.6, 0]
  };
  var NATURES = ['roche', 'terre', 'herbe', 'terre', 'beton', 'sable', 'eau'];

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  /* le bord de la chaussée porte-t-il un trottoir surélevé (sinon : accotement de terre) ? */
  function trottoir(bord, dr) {
    return bord === 2 || bord === 11 || (bord >= 3 && bord !== 5 && (dr & VILLE) !== 0);
  }

  function creer(R, index) {
    var zone = index.zone, x0 = zone.x0, z0 = zone.z0, SEC = index.secteur || 2048, TUI = index.tuile || 512;
    var NP = R.xm.length, NT = R.nb.length, NN = R.nxm.length;
    var deb = new Int32Array(NT + 1), pas = new Float64Array(NT), lon = new Float64Array(NT);
    var X = new Float64Array(NP), Z = new Float64Array(NP), Y = new Float64Array(NP);
    var TX = new Float32Array(NP), TZ = new Float32Array(NP), PE = new Float32Array(NP), CO = new Float32Array(NP);
    var NX = new Float64Array(NN), NZ = new Float64Array(NN), NY = new Float64Array(NN);
    var pdeb = new Int32Array(NN + 1), tdeb = new Int32Array(NN + 1);
    var AUTRE = new Int32Array(NT * 2);                        // bout prolongé : bout voisin (tronçon × 2 + 0 début, 1 fin), ou −1
    var i, t, n, b;

    for (i = 0; i < NP; i++) {
      X[i] = x0 + R.xm[i] + R.xf[i] / 256;
      Z[i] = z0 + R.zm[i] + R.zf[i] / 256;
      Y[i] = R.y[i] / 100 - 10;
    }
    for (t = 0; t < NT; t++) { deb[t + 1] = deb[t] + R.nb[t]; lon[t] = R.lo[t] * 0.05; pas[t] = lon[t] / (R.nb[t] - 1); }
    for (n = 0; n < NN; n++) {
      NX[n] = x0 + R.nxm[n] + R.nxf[n] / 256; NZ[n] = z0 + R.nzm[n] + R.nzf[n] / 256; NY[n] = R.ny[n] / 100 - 10;
      pdeb[n + 1] = pdeb[n] + R.np[n]; tdeb[n + 1] = tdeb[n] + (R.nt ? R.nt[n] : 0);
    }

    /* ---------- voisinage : bouts par nœud, et la route qui passe ---------- */
    var bdeb = new Int32Array(NN + 1), bouts = new Int32Array(NT * 2), bn = new Int32Array(NT * 2);
    for (t = 0; t < NT; t++) { bn[t * 2] = R.na[t]; bn[t * 2 + 1] = R.nz[t]; bdeb[R.na[t] + 1]++; bdeb[R.nz[t] + 1]++; }
    for (n = 0; n < NN; n++) bdeb[n + 1] += bdeb[n];
    var pris = new Int32Array(NN);
    for (b = 0; b < NT * 2; b++) bouts[bdeb[bn[b]] + pris[bn[b]]++] = b;
    function pointBout(b2) { return (b2 & 1) ? deb[(b2 >> 1) + 1] - 1 : deb[b2 >> 1]; }
    function touche(b2) { var p = pointBout(b2), m = bn[b2]; return Math.abs(X[p] - NX[m]) < 0.08 && Math.abs(Z[p] - NZ[m]) < 0.08; }
    for (b = 0; b < NT * 2; b++) AUTRE[b] = -1;
    for (n = 0; n < NN; n++) {
      var b1 = -1, b2 = -1;
      for (i = bdeb[n]; i < bdeb[n + 1]; i++) if (touche(bouts[i])) { if (b1 < 0) b1 = bouts[i]; else if (b2 < 0) b2 = bouts[i]; }
      if (b2 < 0) continue;
      AUTRE[b1] = b2; AUTRE[b2] = b1;
    }
    /* valeur d’un tableau à « e » mètres au-delà d’un bout, sur la route qui le prolonge */
    function audela(A, b2, e) {
      var o = AUTRE[b2];
      if (o < 0) return NaN;
      var t2 = o >> 1, m = e / pas[t2], k = Math.min(Math.floor(m), R.nb[t2] - 2), f = m - k, d2 = deb[t2], f2 = deb[t2 + 1] - 1;
      return (o & 1) ? A[f2 - k] + (A[f2 - k - 1] - A[f2 - k]) * f : A[d2 + k] + (A[d2 + k + 1] - A[d2 + k]) * f;
    }

    /* ---------- altitudes : on retire la marche de 1 cm du fichier, sans jamais s’écarter de plus de 5 mm ---------- */
    (function () {
      var q = new Float64Array(Y), w = new Float64Array(NP), tour, a, z, h, g1, g2, d1, d2;
      for (tour = 0; tour < 14; tour++) {
        for (t = 0; t < NT; t++) {
          a = deb[t]; z = deb[t + 1] - 1; h = pas[t];
          if (z - a < 3) { for (i = a; i <= z; i++) w[i] = Y[i]; continue; }
          for (i = a; i <= z; i++) {
            if (i === a || i === z) {
              g1 = audela(Y, t * 2 + (i === z ? 1 : 0), h);
              if (g1 !== g1) { w[i] = Y[i]; continue; }
              g2 = audela(Y, t * 2 + (i === z ? 1 : 0), 2 * h);
              d1 = i === a ? Y[i + 1] : Y[i - 1]; d2 = i === a ? Y[i + 2] : Y[i - 2];
              w[i] = (10 * Y[i] + 4 * (g1 + d1) - g2 - d2) / 16;
            } else if (i === a + 1 || i === z - 1) {
              w[i] = (Y[i - 1] + 2 * Y[i] + Y[i + 1]) / 4;
              g1 = audela(Y, t * 2 + (i === a + 1 ? 0 : 1), h);
              if (g1 === g1) w[i] = (10 * Y[i] + 4 * (Y[i - 1] + Y[i + 1]) - g1 - (i === a + 1 ? Y[i + 2] : Y[i - 2])) / 16;
            } else w[i] = (10 * Y[i] + 4 * (Y[i - 1] + Y[i + 1]) - Y[i - 2] - Y[i + 2]) / 16;
          }
        }
        for (i = 0; i < NP; i++) Y[i] = borne(w[i], q[i] - 0.005, q[i] + 0.005);
        for (b = 0; b < NT * 2; b++) if (AUTRE[b] > b) { a = pointBout(b); z = pointBout(AUTRE[b]); Y[a] = Y[z] = (Y[a] + Y[z]) / 2; }
      }
    })();

    /* ---------- tangentes, pentes, courbures aux points ---------- */
    (function () {
      var a, z, h, dx, dz, l, x1, z1, y1, x2, z2, y2, v, tour, w = new Float32Array(NP);
      for (t = 0; t < NT; t++) {
        a = deb[t]; z = deb[t + 1] - 1; h = pas[t];
        for (i = a; i <= z; i++) {
          if (i > a) { x1 = X[i - 1]; z1 = Z[i - 1]; y1 = Y[i - 1]; }
          else { x1 = audela(X, t * 2, h); z1 = audela(Z, t * 2, h); y1 = audela(Y, t * 2, h); }
          if (i < z) { x2 = X[i + 1]; z2 = Z[i + 1]; y2 = Y[i + 1]; }
          else { x2 = audela(X, t * 2 + 1, h); z2 = audela(Z, t * 2 + 1, h); y2 = audela(Y, t * 2 + 1, h); }
          if (x1 !== x1) { x1 = X[i]; z1 = Z[i]; y1 = 2 * Y[i] - y2; }
          if (x2 !== x2) { x2 = X[i]; z2 = Z[i]; y2 = 2 * Y[i] - y1; }
          dx = x2 - x1; dz = z2 - z1; l = Math.sqrt(dx * dx + dz * dz) || 1;
          TX[i] = dx / l; TZ[i] = dz / l; PE[i] = (y2 - y1) / (2 * h);
        }
        /* bout libre : la tangente prolonge la courbe au lieu de suivre la corde */
        if (AUTRE[t * 2] < 0 && z > a + 1) reflet(a, a + 1, 1);
        if (AUTRE[t * 2 + 1] < 0 && z > a + 1) reflet(z, z - 1, -1);
      }
      function reflet(p, v2, s2) {
        var cx = (X[v2] - X[p]) * s2, cz = (Z[v2] - Z[p]) * s2, m = Math.sqrt(cx * cx + cz * cz) || 1;
        cx /= m; cz /= m;
        var k = 2 * (cx * TX[v2] + cz * TZ[v2]);
        TX[p] = k * cx - TX[v2]; TZ[p] = k * cz - TZ[v2];
      }
      function angle(ax, az, bx, bz) { return Math.atan2(ax * bz - az * bx, ax * bx + az * bz); }   // > 0 : vers la droite
      for (t = 0; t < NT; t++) {
        a = deb[t]; z = deb[t + 1] - 1; h = pas[t];
        for (i = a; i <= z; i++) {
          x1 = i > a ? TX[i - 1] : audela(TX, t * 2, h) * ((AUTRE[t * 2] & 1) ? 1 : -1);
          z1 = i > a ? TZ[i - 1] : audela(TZ, t * 2, h) * ((AUTRE[t * 2] & 1) ? 1 : -1);
          x2 = i < z ? TX[i + 1] : audela(TX, t * 2 + 1, h) * ((AUTRE[t * 2 + 1] & 1) ? -1 : 1);
          z2 = i < z ? TZ[i + 1] : audela(TZ, t * 2 + 1, h) * ((AUTRE[t * 2 + 1] & 1) ? -1 : 1);
          v = 2;
          if (x1 !== x1) { x1 = TX[i]; z1 = TZ[i]; v--; }
          if (x2 !== x2) { x2 = TX[i]; z2 = TZ[i]; v--; }
          CO[i] = v ? angle(x1, z1, x2, z2) / (v * h) : 0;
        }
      }
      for (tour = 0; tour < 2; tour++) {
        for (t = 0; t < NT; t++) for (a = deb[t], z = deb[t + 1] - 1, h = pas[t], i = a; i <= z; i++) {
          x1 = i > a ? CO[i - 1] : audela(CO, t * 2, h) * ((AUTRE[t * 2] & 1) ? 1 : -1);
          x2 = i < z ? CO[i + 1] : audela(CO, t * 2 + 1, h) * ((AUTRE[t * 2 + 1] & 1) ? -1 : 1);
          if (x1 !== x1) x1 = CO[i];
          if (x2 !== x2) x2 = CO[i];
          w[i] = (x1 + 2 * CO[i] + x2) / 4;
        }
        CO.set(w);
      }
    })();

    /* ---------- lignes des bords (pied de l’obstacle) ---------- */
    var EGX = new Float32Array(NP), EGZ = new Float32Array(NP), EDX = new Float32Array(NP), EDZ = new Float32Array(NP);
    function border(i) {
      var og = (R.lg[i] + R.ag[i]) * 0.05, od = (R.ld[i] + R.ad[i]) * 0.05;
      EGX[i] = X[i] + TZ[i] * og - x0; EGZ[i] = Z[i] - TX[i] * og - z0;
      EDX[i] = X[i] - TZ[i] * od - x0; EDZ[i] = Z[i] + TX[i] * od - z0;
    }
    for (i = 0; i < NP; i++) border(i);

    /* ---------- grille de recherche : mailles de 16 m, un repère tous les 4 points ---------- */
    var MA = 16, GL = Math.ceil(zone.l / MA), GH = Math.ceil(zone.h / MA), PASB = 4;
    var gdeb = new (NP / PASB + NT < 65535 ? Uint16Array : Int32Array)(GL * GH + 1), gpt, gtr, nbl = 0;      // 16 bits suffisent aux 16 000 repères : 1 Mo de moins
    function maille(x, z) {
      var a = Math.floor((x - x0) / MA), c = Math.floor((z - z0) / MA);
      return a < 0 || c < 0 || a >= GL || c >= GH ? -1 : c * GL + a;
    }
    (function () {
      var m, passe, suite;
      for (passe = 0; passe < 2; passe++) {
        for (t = 0; t < NT; t++) for (i = 0; i < R.nb[t]; i += PASB) {
          m = maille(X[deb[t] + i], Z[deb[t] + i]);
          if (m < 0) continue;
          if (!passe) { gdeb[m + 1]++; nbl++; } else { gpt[suite[m]] = i; gtr[suite[m]++] = t; }
        }
        if (!passe) {
          for (m = 0; m < GL * GH; m++) gdeb[m + 1] += gdeb[m];
          gpt = new Uint16Array(nbl); gtr = new Uint16Array(nbl); suite = new Int32Array(gdeb);
        }
      }
    })();
    /* carrefours : mailles de 32 m touchées par leur maillage */
    var MC = 32, CL = Math.ceil(zone.l / MC), carres = {};
    for (n = 0; n < NN; n++) {
      if (!R.np[n] && R.ng[n] !== 5) continue;
      var ax = 1e9, az = 1e9, bx = -1e9, bz = -1e9;
      for (i = pdeb[n]; i < pdeb[n + 1]; i++) {
        ax = Math.min(ax, R.px[i]); bx = Math.max(bx, R.px[i]); az = Math.min(az, R.pz[i]); bz = Math.max(bz, R.pz[i]);
      }
      if (!R.np[n]) { ax = az = -160; bx = bz = 160; }
      for (var cz = Math.floor((NZ[n] - z0 + az * 0.05) / MC); cz <= Math.floor((NZ[n] - z0 + bz * 0.05) / MC); cz++) {
        for (var cx = Math.floor((NX[n] - x0 + ax * 0.05) / MC); cx <= Math.floor((NX[n] - x0 + bx * 0.05) / MC); cx++) {
          (carres[cz * CL + cx] = carres[cz * CL + cx] || []).push(n);
        }
      }
    }
    /* boîte de chaque triangle de carrefour (x bas, x haut, z bas, z haut, en 5 cm, un rien élargie) : presque tous s’écartent en une comparaison */
    var boites = new Int16Array(R.pi ? R.pi.length / 3 * 4 : 0);
    function boiter(n2, i2) {
      var b0 = pdeb[n2] + R.pi[i2 * 3], b1 = pdeb[n2] + R.pi[i2 * 3 + 1], b3 = pdeb[n2] + R.pi[i2 * 3 + 2], ax2 = Math.min(R.px[b0], R.px[b1], R.px[b3]), bx2 = Math.max(R.px[b0], R.px[b1], R.px[b3]), az2 = Math.min(R.pz[b0], R.pz[b1], R.pz[b3]), bz2 = Math.max(R.pz[b0], R.pz[b1], R.pz[b3]);
      var gras = 2 + Math.ceil((bx2 - ax2 + bz2 - az2) * 0.005);
      boites[i2 * 4] = ax2 - gras; boites[i2 * 4 + 1] = bx2 + gras; boites[i2 * 4 + 2] = az2 - gras; boites[i2 * 4 + 3] = bz2 + gras;
    }
    if (R.pi) for (n = 0; n < NN; n++) for (i = tdeb[n]; i < tdeb[n + 1]; i++) boiter(n, i);
    function carrefoursEn(x, z) { return carres[Math.floor((z - z0) / MC) * CL + Math.floor((x - x0) / MC)]; }

    /* ================================================================== un point de l’axe */
    function nouveau() {
      return { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0, cap: 0, courbure: 0, pente: 0, devers: 0, lg: 0, ld: 0, ag: 0, ad: 0,
        bg: 0, bd: 0, hg: 0, hd: 0, dr: 0, t: 0, u: 0, d: 0, dist: 0, q: 0, sens: 1, noeud: -1 };
    }
    /* position et tangente horizontale (non normée, par mètre) sur l’intervalle i, à la fraction f */
    var hx = 0, hz = 0, hdx = 0, hdz = 0;
    function courbe(a, f, h) {
      var c = a + 1, f2 = f * f, f3 = f2 * f, h01 = 3 * f2 - 2 * f3, h00 = 1 - h01, h10 = f3 - 2 * f2 + f, h11 = f3 - f2;
      hx = h00 * X[a] + h01 * X[c] + h * (h10 * TX[a] + h11 * TX[c]);
      hz = h00 * Z[a] + h01 * Z[c] + h * (h10 * TZ[a] + h11 * TZ[c]);
      var g = 6 * (f - f2) / h, g10 = 3 * f2 - 4 * f + 1, g11 = 3 * f2 - 2 * f;
      hdx = g * (X[c] - X[a]) + g10 * TX[a] + g11 * TX[c];
      hdz = g * (Z[c] - Z[a]) + g10 * TZ[a] + g11 * TZ[c];
    }
    var vy = 0, vp = 0;
    function profil(a, f, h) {
      var c = a + 1, f2 = f * f, f3 = f2 * f, h01 = 3 * f2 - 2 * f3;
      vy = Y[a] + h01 * (Y[c] - Y[a]) + h * ((f3 - 2 * f2 + f) * PE[a] + (f3 - f2) * PE[c]);
      vp = 6 * (f - f2) / h * (Y[c] - Y[a]) + (3 * f2 - 4 * f + 1) * PE[a] + (3 * f2 - 2 * f) * PE[c];
    }
    function remplir(t, i, f, s) {
      var a = deb[t] + i, c = a + 1, h = pas[t], e = 1 - f, l, m;
      courbe(a, f, h); profil(a, f, h);
      l = 1 / (Math.sqrt(hdx * hdx + hdz * hdz) || 1); m = 1 / Math.sqrt(1 + vp * vp);
      s.x = hx; s.y = vy; s.z = hz;
      s.tx = hdx * l * m; s.tz = hdz * l * m; s.ty = vp * m;
      s.cap = Math.atan2(hdx, -hdz) * DEG;
      if (s.cap < 0) s.cap += 360;
      s.pente = vp; s.courbure = CO[a] * e + CO[c] * f;
      s.devers = (R.dv[a] * e + R.dv[c] * f - 128) / 1000;
      s.lg = (R.lg[a] * e + R.lg[c] * f) * 0.05; s.ld = (R.ld[a] * e + R.ld[c] * f) * 0.05;
      s.ag = (R.ag[a] * e + R.ag[c] * f) * 0.05; s.ad = (R.ad[a] * e + R.ad[c] * f) * 0.05;
      s.hg = (R.hg[a] * e + R.hg[c] * f - 128) * 0.25; s.hd = (R.hd[a] * e + R.hd[c] * f - 128) * 0.25;
      s.bg = R.bg[a]; s.bd = R.bd[a]; s.dr = R.dr[a];
      s.t = t; s.u = (i + f) * h; s.sens = 1; s.noeud = -1;
      return s;
    }
    var S0 = nouveau(), S1 = nouveau();
    function lire(t, u, s) {
      var m = u / pas[t], i = Math.floor(m), max = R.nb[t] - 2;
      if (i < 0) i = 0; else if (i > max) i = max;
      return remplir(t, i, borne(m - i, 0, 1), s || S0);
    }

    /* ================================================================== projection sur la route
       Résultat dans p* : tronçon, intervalle, fraction, écart signé, dépassement au-delà d’un bout libre. */
    var pT = 0, pI = 0, pF = 0, pD = 0, pO = 0;
    function caler(t, i, x, z, max) {
      var a, da, db, sens = 0, tour, f, g, gp, h, rx, rz, l, o;
      if (i > R.nb[t] - 2) i = R.nb[t] - 2;
      for (tour = 0; tour < max; tour++) {
        a = deb[t] + i;
        da = (x - X[a]) * TX[a] + (z - Z[a]) * TZ[a];
        if (da < 0 && sens <= 0) {
          if (i > 0) { i--; sens = -1; continue; }
          o = AUTRE[t * 2];
          if (o < 0) { pT = t; pI = 0; pF = 0; pO = -da; pD = -(x - X[a]) * TZ[a] + (z - Z[a]) * TX[a]; return true; }
          t = o >> 1;
          if (o & 1) { i = R.nb[t] - 2; sens = -1; } else { i = 0; sens = 1; }
          continue;
        }
        a++;
        db = (X[a] - x) * TX[a] + (Z[a] - z) * TZ[a];
        if (db < 0 && sens >= 0) {
          if (i < R.nb[t] - 2) { i++; sens = 1; continue; }
          o = AUTRE[t * 2 + 1];
          if (o < 0) { pT = t; pI = i; pF = 1; pO = -db; pD = -(x - X[a]) * TZ[a] + (z - Z[a]) * TX[a]; return true; }
          t = o >> 1;
          if (o & 1) { i = R.nb[t] - 2; sens = -1; } else { i = 0; sens = 1; }
          continue;
        }
        a--; h = pas[t];
        if (da < 0) da = 0;
        if (db < 0) db = 0;
        f = da + db > 1e-9 ? da / (da + db) : 0;
        for (o = 0; o < 2; o++) {
          courbe(a, f, h);
          rx = x - hx; rz = z - hz;
          g = rx * hdx + rz * hdz;
          gp = h * (hdx * hdx + hdz * hdz);
          l = 1 - CO[a] * (hdx * rz - hdz * rx);                 // rapprochement ou éloignement du centre du virage
          f += g / (gp * (l > 0.3 ? l : 0.3));
          f = f < 0 ? 0 : f > 1 ? 1 : f;
        }
        courbe(a, f, h);
        l = 1 / (Math.sqrt(hdx * hdx + hdz * hdz) || 1);
        pT = t; pI = i; pF = f; pO = 0; pD = ((z - hz) * hdx - (x - hx) * hdz) * l;
        return true;
      }
      return false;
    }
    /* tronçons proches : meilleurs repères de la grille dans un rayon. Une épingle repasse près d’elle-même, parfois 12 m plus bas :
       chaque branche compte pour un tronçon (deux repères bien plus loin par la route qu’à vol d’oiseau) */
    var CMAX = 32, cT = new Int32Array(CMAX), cI = new Int32Array(CMAX), cE = new Float64Array(CMAX), cN = 0;
    function candidats(x, z, rayon) {
      var a0 = Math.floor((x - rayon - x0) / MA), a1 = Math.floor((x + rayon - x0) / MA);
      var c0 = Math.floor((z - rayon - z0) / MA), c1 = Math.floor((z + rayon - z0) / MA), a, c, m, j, t, p, p2, dx, dz, e, k;
      if (a0 < 0) a0 = 0; if (c0 < 0) c0 = 0; if (a1 >= GL) a1 = GL - 1; if (c1 >= GH) c1 = GH - 1;
      cN = 0;
      for (c = c0; c <= c1; c++) for (a = a0; a <= a1; a++) {
        m = c * GL + a;
        for (j = gdeb[m]; j < gdeb[m + 1]; j++) {
          t = gtr[j]; p = deb[t] + gpt[j]; dx = X[p] - x; dz = Z[p] - z; e = dx * dx + dz * dz;
          for (k = 0; k < cN; k++) {
            if (cT[k] !== t) continue;
            p2 = deb[t] + cI[k]; dx = X[p] - X[p2]; dz = Z[p] - Z[p2]; p2 = (p > p2 ? p - p2 : p2 - p) * pas[t] - 8;
            if (p2 <= 0 || dx * dx + dz * dz > p2 * p2 * 0.4) break;
          }
          if (k === cN) { if (cN === CMAX) continue; cN++; cT[k] = t; cI[k] = gpt[j]; cE[k] = e; }
          else if (e < cE[k]) { cE[k] = e; cI[k] = gpt[j]; }
        }
      }
      return cN;
    }
    function demi(p, f, cote) { var A = cote < 0 ? R.lg : R.ld; return (A[p] * (1 - f) + A[p + 1] * f) * 0.05; }
    function apres(p, f, cote) { var A = cote < 0 ? R.ag : R.ad; return (A[p] * (1 - f) + A[p + 1] * f) * 0.05; }

    function proche(x, z, y, s, k) {
      var p, e, note, mieux = 1e9, mT = -1, mI = 0, mF = 0, mD = 0, mO = 0, j, passe;
      s = s || S0;
      if (k && k.t >= 0 && k.t < NT && caler(k.t, k.i | 0, x, z, 16) && pO === 0) {
        p = deb[pT] + pI;
        if (Math.abs(pD) <= demi(p, pF, pD) + 0.3) {
          profil(p, pF, pas[pT]);
          if (y === undefined || y === null || Math.abs(vy + pD * (R.dv[p] - 128) / 1000 - y) < 2.5) { mT = pT; mI = pI; mF = pF; mD = pD; }
        }
      }
      for (passe = 0; mT < 0 && passe < 2; passe++) {
        candidats(x, z, passe ? 48 : 20);
        for (j = 0; j < cN; j++) {
          if (!caler(cT[j], cI[j], x, z, 24)) continue;
          p = deb[pT] + pI; e = Math.max(0, Math.abs(pD) - demi(p, pF, pD));
          note = Math.sqrt(e * e + pO * pO);
          if (Math.sqrt(pD * pD + pO * pO) > 40) continue;
          note += Math.abs(pD) * 0.001;
          profil(p, pF, pas[pT]);
          if (y === undefined || y === null) note -= vy * 0.01;
          else if (vy + pD * (R.dv[p] - 128) / 1000 > y + 1.5) note += 60 + vy - y;
          else note += Math.max(0, y - vy - 1.5) * 0.5;
          if (note < mieux) { mieux = note; mT = pT; mI = pI; mF = pF; mD = pD; mO = pO; }
        }
        if (mieux > 8 && !passe) mT = -1, mieux = 1e9;
      }
      if (mT < 0) { if (k) k.t = -1; return null; }
      if (k) { k.t = mT; k.i = mI; }
      remplir(mT, mI, mF, s);
      s.d = mD; s.dist = Math.sqrt(mD * mD + mO * mO);
      return s;
    }

    /* ================================================================== relief fin et obstacles des secteurs */
    var poses = {}, tuiles = {}, r = { repli: null };
    var NC = Math.round(SEC / TUI), NCX = Math.round(zone.l / TUI);
    function poser(cle, S, B) {
      var o = { S: S, B: B || null, seg: null }, k;
      retirer(cle);
      poses[cle] = o;
      if (S) for (k = 0; k < S.meta.tuiles.length; k++) {
        var ij = S.meta.tuiles[k].split('_');
        tuiles[+ij[1] * NCX + +ij[0]] = { S: S, o: k * 257 * 257, m: k * 4096 };
      }
      if (B) o.seg = obstacles(cle, B);
    }
    function retirer(cle) {
      var o = poses[cle], k;
      if (!o) return;
      if (o.S) for (k = 0; k < o.S.meta.tuiles.length; k++) { var ij = o.S.meta.tuiles[k].split('_'); delete tuiles[+ij[1] * NCX + +ij[0]]; }
      delete poses[cle];
      for (var il = ILO.length - 1; il >= 0; il--) if (ILO[il].cle === cle) ILO.splice(il, 1);
    }
    /* cases de 8 m de la tuile (i, j) à moins de 9 m d’un bâtiment : m (64 × 64) y reçoit 1. Pour le paysage : au pied des façades de ville, le sol est fait de main d’homme */
    function bati(i, j, m) {
      var c, l, B, b, o, k, qx, qz, ax, bx, az, bz, ox, oz, a, e, M = 9;
      for (l = Math.floor((j - 1) / NC); l <= Math.floor((j + 1) / NC); l++) for (c = Math.floor((i - 1) / NC); c <= Math.floor((i + 1) / NC); c++) {
        B = poses[c + '_' + l]; B = B && B.B; if (!B || !B.ns) continue;
        ox = c * SEC - i * TUI; oz = l * SEC - j * TUI;
        for (b = 0, o = 0; b < B.ns.length; b++) {
          qx = ax = bx = B.bx[b]; qz = az = bz = B.bz[b];
          for (k = 1; k < B.ns[b]; k++, o++) { qx += B.dx[o]; qz += B.dz[o]; if (qx < ax) ax = qx; else if (qx > bx) bx = qx; if (qz < az) az = qz; else if (qz > bz) bz = qz; }
          ax = Math.max(0, Math.floor((ox + ax / 32 - M) / 8)); bx = Math.min(63, Math.floor((ox + bx / 32 + M) / 8)); az = Math.max(0, Math.floor((oz + az / 32 - M) / 8)); bz = Math.min(63, Math.floor((oz + bz / 32 + M) / 8));
          for (e = az; e <= bz; e++) for (a = ax; a <= bx; a++) m[e * 64 + a] = 1;
        }
      }
      return m;
    }
    /* altitude du sol naturel ; terrain.nature reçoit le type de sol */
    var nature = 'terre', tnx = 0, tnz = 0;
    function terrain(x, z) {
      var gx = (x - x0) / TUI, gz = (z - z0) / TUI, i = Math.floor(gx), j = Math.floor(gz), T = tuiles[j * NCX + i];
      tnx = tnz = 0; nature = 'terre';
      if (!T || i < 0 || i >= NCX) return r.repli ? r.repli(x, z) : NaN;
      gx = (gx - i) * 256; gz = (gz - j) * 256;
      var a = Math.min(255, Math.floor(gx)), c = Math.min(255, Math.floor(gz)), H = T.S.h, o = T.o + c * 257 + a;
      gx -= a; gz -= c;
      var h00 = H[o], h10 = H[o + 1], h01 = H[o + 257], h11 = H[o + 258], v;
      tnx = ((h10 - h00) * (1 - gz) + (h11 - h01) * gz) * 0.05 * 256 / TUI;
      tnz = ((h01 - h00) * (1 - gx) + (h11 - h10) * gx) * 0.05 * 256 / TUI;
      v = T.S.m ? T.S.m[T.m + (c >> 2) * 64 + (a >> 2)] & 15 : 3;
      nature = NATURES[v] || 'terre';
      return ((h00 * (1 - gx) + h10 * gx) * (1 - gz) + (h01 * (1 - gx) + h11 * gx) * gz) * 0.05 - 20;
    }

    /* objets que l’on peut heurter : rayon de l’obstacle selon le type */
    var PLEINS = { 0: 0.12, 1: 0.05, 2: 0.12, 3: 0.4, 4: 0.3, 5: 0.35, 6: 0.15, 7: 0.15, 8: 0.9, 9: 1.2, 10: 0.2, 11: 0.2, 12: 0.4, 13: 0.5, 14: 1.2, 15: 0.4, 16: 1, 17: 0.4, 18: 3, 20: 0.4, 21: 0.2 };
    /* ceux qui cèdent, et leur masse (kg) : un panneau casse à sa base, une poubelle vole. La voiture passe en perdant un peu d’élan ; r.renverser(id) les ôte des obstacles */
    var LEGERS = { 1: 22, 3: 55, 4: 25, 6: 14, 7: 3, 10: 40, 11: 35, 12: 18, 17: 110, 20: 6 }, tombes = {};
    /* Les côtés sont rangés dans des tableaux serrés (jusqu’à 15 000 par secteur : en objets, ils pesaient 2 Mo et le ramasse-miettes les relisait tous). g : ax, az, bx, bz depuis le coin
       du secteur, bas, haut ; t : sorte de mur ; num : rang de l’objet, −1 pour une maison ; dans la case c de 32 m, les côtés idx[deb[c]] à idx[deb[c + 1] − 1] */
    var MURS_T = ['batiment', 'ilot', 'voiture', 'objet'], MURS_M = [0.05, 0.35, 0.2, 0.3], feuille = null;
    function obstacles(cle, B) {
      var p = cle.split('_'), ox = x0 + p[0] * SEC, oz = z0 + p[1] * SEC, M = 32, C = Math.ceil(SEC / M);
      var n = 0, nc = 0, cap = 0, i, j, o = 0, qx, qz, x, z, px, pz, bas, haut, num = -1, F, ouest = 0, est = SEC, nord = 0, sud = SEC;      // une maison à cheval déborde de son secteur : on la heurte aussi de l’autre côté
      if (B.ns) for (i = 0; i < B.ns.length; i++) cap += B.ns[i];
      if (B.ox) for (i = 0; i < B.ox.length; i++) cap += B.ot[i] === 18 ? 16 : 4;
      if (!feuille || feuille.t.length < cap) feuille = { g: new Float32Array(cap * 6), t: new Uint8Array(cap), num: new Int32Array(cap), k: new Uint8Array(cap * 4) };
      F = feuille;
      function rang(v) { return borne(Math.floor(v / M), 0, C - 1); }                    // ce qui déborde du secteur va dans la case du bord
      function ajoute(ax, az, bx, bz, b2, h2, type) {
        if (!voisin((ax + bx) / 2, (az + bz) / 2)) return;
        var e = n * 6, k = n * 4;
        ax -= ox; bx -= ox; az -= oz; bz -= oz;
        F.g[e] = ax; F.g[e + 1] = az; F.g[e + 2] = bx; F.g[e + 3] = bz; F.g[e + 4] = b2; F.g[e + 5] = h2; F.t[n] = type; F.num[n++] = num;
        ouest = Math.min(ouest, ax, bx); est = Math.max(est, ax, bx); nord = Math.min(nord, az, bz); sud = Math.max(sud, az, bz);
        F.k[k] = rang(Math.min(ax, bx)); F.k[k + 1] = rang(Math.max(ax, bx)); F.k[k + 2] = rang(Math.min(az, bz)); F.k[k + 3] = rang(Math.max(az, bz));
        nc += (F.k[k + 1] - F.k[k] + 1) * (F.k[k + 3] - F.k[k + 2] + 1);
      }
      /* inutile de garder un mur que personne ne peut toucher : pas de rue à moins de 24 m, ni la place d’une mission (r.place) */
      function voisin(x2, z2) {
        var a, c, m, L = r.place; if (L && Math.abs(x2 - L.x) + Math.abs(z2 - L.z) < L.long) return true;
        for (c = -1; c <= 1; c++) for (a = -1; a <= 1; a++) { m = maille(x2 + a * MA, z2 + c * MA); if (m >= 0 && gdeb[m + 1] > gdeb[m]) return true; }
        return false;
      }
      if (B.ns) for (i = 0; i < B.ns.length; i++) {
        qx = B.bx[i]; qz = B.bz[i]; x = px = ox + qx / 32; z = pz = oz + qz / 32;
        bas = B.bp[i] * 0.05 - 20; haut = bas + B.bh[i] * 0.1;
        for (j = 1; j < B.ns[i]; j++, o++) {
          qx += B.dx[o]; qz += B.dz[o];
          ajoute(px, pz, ox + qx / 32, oz + qz / 32, bas - 2, haut, 0);
          px = ox + qx / 32; pz = oz + qz / 32;
        }
        ajoute(px, pz, x, z, bas - 2, haut, 0);
      }
      if (B.ox) for (i = 0; i < B.ox.length; i++) {
        var ry = PLEINS[B.ot[i]];
        if (!ry) continue;
        num = i;
        x = ox + B.ox[i] / 32; z = oz + B.oz[i] / 32; bas = B.oy[i] * 0.05 - 20;
        /* rectangle orienté (demi-longueur dans l’axe du cap, demi-largeur) : voiture garée, portail et barrière sur toute leur largeur ; polygone pour un îlot ; carré sinon */
        var ty = B.ot[i], cp = B.oc[i] * Math.PI / 128, fx = Math.sin(cp), fz = -Math.cos(cp), op = B.op[i], dl, dg;
        if (ty === 18) {
          var ri = Math.max(0.4, op * 0.1), n8 = ri > 6 ? 16 : 8;
          if (ri <= ILOT) { ILO.push({ cle: cle, x: x, z: z, y: bas, r: ri, n: 0, a: 0, c: 0 }); continue; }                              // petit giratoire : son îlot bombé se franchit, comme sur la route ; il secoue, il n’arrête pas
          for (j = 0; j < n8; j++) ajoute(x + ri * Math.cos(j * 2 * Math.PI / n8), z + ri * Math.sin(j * 2 * Math.PI / n8), x + ri * Math.cos((j + 1) * 2 * Math.PI / n8), z + ri * Math.sin((j + 1) * 2 * Math.PI / n8), bas - 0.5, bas + 1.2, 1);
          continue;
        }
        if (ty === 16) { dl = 2.05; dg = 0.86; } else if (ty === 8 || ty === 9) { dl = 0.12; dg = Math.max(0.8, op * 0.05); } else dl = dg = ry * 0.707;
        var X4 = [x + fx * dl - fz * dg, x + fx * dl + fz * dg, x - fx * dl + fz * dg, x - fx * dl - fz * dg], Z4 = [z + fz * dl + fx * dg, z + fz * dl - fx * dg, z - fz * dl - fx * dg, z - fz * dl + fx * dg];
        for (j = 0; j < 4; j++) ajoute(X4[j], Z4[j], X4[(j + 1) & 3], Z4[(j + 1) & 3], bas - 0.5, bas + (ty === 16 ? 1.5 : 3), ty === 16 ? 2 : 3);
      }
      /* rangement par case : on compte, puis on remplit */
      var deb2 = new Uint32Array(C * C + 1), idx = new (n < 65536 ? Uint16Array : Uint32Array)(nc), suite2, u, w, k;
      for (i = 0; i < n; i++) for (k = i * 4, w = F.k[k + 2]; w <= F.k[k + 3]; w++) for (u = F.k[k]; u <= F.k[k + 1]; u++) deb2[w * C + u + 1]++;
      for (i = 0; i < C * C; i++) deb2[i + 1] += deb2[i];
      suite2 = new Uint32Array(deb2);
      for (i = 0; i < n; i++) for (k = i * 4, w = F.k[k + 2]; w <= F.k[k + 3]; w++) for (u = F.k[k]; u <= F.k[k + 1]; u++) idx[suite2[w * C + u]++] = i;
      return { g: F.g.slice(0, n * 6), t: F.t.slice(0, n), num: F.num.slice(0, n), deb: deb2, idx: idx, ot: B.ot, noms: {}, cle: cle, C: C, M: M, ox: ox, oz: oz, ouest: ouest, est: est, nord: nord, sud: sud };
    }
    /* « c_r:i » : écrit une seule fois par objet approché, jamais à chaque pas */
    function nomObjet(P, i) { return P.noms[i] || (P.noms[i] = P.cle + ':' + i); }

    /* ================================================================== le sol sous une roue */
    var CLS = 0;                                               // 0 chaussée, 1 carrefour, 2 trottoir ou accotement, 3 terrain
    function type(s, nom) { var v = SOLS[nom]; s.type = nom; s.adherence = v[0]; s.roulement = v[1]; s.grain = v[2]; }
    function peint(t, i, u, d) {
      var m = R.mq[t], a = deb[t] + i;
      if (!m || (R.dr[a] & 32)) return (R.dr[a] & 32) ? ((d + 50) % 1) < 0.5 : false;
      if (Math.abs(d) < 0.06) return m === 1 ? u % 13 < 3 : true;
      return false;
    }
    function surRoute(t, i, f, d, s, dehors) {
      var a = deb[t] + i, h = pas[t], u = (i + f) * h, dv = (R.dv[a] * (1 - f) + R.dv[a + 1] * f - 128) / 1000, l, p, y, bord, ac, ty;
      courbe(a, f, h); profil(a, f, h);
      l = 1 / (Math.sqrt(hdx * hdx + hdz * hdz) || 1);
      var tx = hdx * l, tz = hdz * l, k = 1 - (CO[a] * (1 - f) + CO[a + 1] * f) * d;
      y = vy + d * dv;
      p = (vp + d * (R.dv[a + 1] - R.dv[a]) / 1000 / h) / (k < 0.25 ? 0.25 : k);
      var gx = p * tx - dv * tz, gz = p * tz + dv * tx;
      if (dehors > 0) {
        bord = d < 0 ? R.bg[a] : R.bd[a]; ac = apres(a, f, d);
        if (trottoir(bord, R.dr[a])) { y += BORDURE * Math.min(1, dehors / BISEAU) * Math.min(1, ac * 2); type(s, 'trottoir'); }
        else { y -= 0.04 * dehors; type(s, bord === 10 ? 'beton' : 'accotement'); }
      } else {
        ty = R.rv[t] === 3 ? 'paves' : R.rv[t] === 2 ? 'beton' : 'chaussee';
        type(s, peint(t, i, u, d) ? 'marquage' : ty);
        if (R.rv[t] === 1 && ty === 'chaussee') s.grain = 0.007;
      }
      l = 1 / Math.sqrt(1 + gx * gx + gz * gz);
      s.y = y; s.nx = -gx * l; s.ny = l; s.nz = -gz * l;
      s.t = t; s.u = u; s.d = d; s.noeud = -1;
      s.tunnel = (R.dr[a] & TUNNEL) !== 0; s.pont = (R.dr[a] & PONT) !== 0;
      return s;
    }
    var qN = -1, qY = 0, qX = 0, qZ = 0;                       // carrefour sous le point : nœud, altitude, pentes
    function dansCarrefour(x, z, y) {
      var l = carrefoursEn(x, z), j, n, e, q, a, b2, c, ax, az, bx, bz, cx, cz, dt, v, w, h;
      qN = -1;
      if (!l || !R.pi) return false;
      for (j = 0; j < l.length; j++) {
        n = l[j];
        var lx = (x - NX[n]) * 20, lz = (z - NZ[n]) * 20;
        for (q = tdeb[n]; q < tdeb[n + 1]; q++) {
          if (lx < boites[q * 4] || lx > boites[q * 4 + 1] || lz < boites[q * 4 + 2] || lz > boites[q * 4 + 3]) continue;
          a = pdeb[n] + R.pi[q * 3]; b2 = pdeb[n] + R.pi[q * 3 + 1]; c = pdeb[n] + R.pi[q * 3 + 2];
          ax = R.px[a]; az = R.pz[a]; bx = R.px[b2] - ax; bz = R.pz[b2] - az; cx = R.px[c] - ax; cz = R.pz[c] - az;
          dt = bx * cz - bz * cx;
          if (!dt) continue;
          v = ((lx - ax) * cz - (lz - az) * cx) / dt; w = (bx * (lz - az) - bz * (lx - ax)) / dt;
          if (v < -0.002 || w < -0.002 || v + w > 1.002) continue;
          var ya = R.py[a], yb = R.py[b2] - ya, yc = R.py[c] - ya;
          h = NY[n] + (ya + v * yb + w * yc) * 0.01;
          if (h > y + 1.5 || (qN >= 0 && h < qY)) continue;
          qN = n; qY = h;
          qX = (yb * cz - yc * bz) / dt * 0.2; qZ = (yc * bx - yb * cx) / dt * 0.2;     // (0,01 m) / (0,05 m)
          e = 1;
        }
      }
      return !!e;
    }
    /*
     * Îlots des petits giratoires : on les franchit. Le terrain y ferait un creux ou une bosse de 30 cm ; on tend donc une surface d’un bord
     * à l’autre, à peine bombée. Son plan se mesure une fois, sur le bitume tout autour.
     */
    var ILO = [], iY = 0, iX = 0, iZ = 0;                          // {cle, x, z, y, r, n (points mesurés), a, c (pentes)}
    function planIlot(o) {
      var S = nouveau(), j, t, x, z, a = 0, c = 0, h = 0, n = 0, d = o.r + 1.3;
      o.n = -1;                                                   // pendant la mesure, l’îlot n’existe pas
      for (j = 0; j < 16; j++) {
        t = j * Math.PI / 8; x = Math.cos(t) * d; z = Math.sin(t) * d;
        sol(o.x + x, o.z + z, o.y + 1, S, null);
        if (CLS < 2) { h += S.y; n++; a += S.y * Math.cos(t); c += S.y * Math.sin(t); }
      }
      o.n = n;
      if (n) o.y = h / n;
      if (n === 16) { o.a = a / 8 / d; o.c = c / 8 / d; }
    }
    function dansIlot(x, z, y) {
      var j, o, dx, dz, d2, h, l;
      for (j = 0; j < ILO.length; j++) {
        o = ILO[j]; dx = x - o.x; dz = z - o.z; d2 = dx * dx + dz * dz; l = (o.r + 1.3) * (o.r + 1.3);
        if (d2 > l || o.n < 0 || Math.abs(o.y - y) > 2) continue;
        if (!o.n) planIlot(o);
        if (o.n < 8) continue;
        h = 0.08; iX = o.a - 2 * h * dx / l; iZ = o.c - 2 * h * dz / l; iY = o.y + o.a * dx + o.c * dz + h * (1 - d2 / l);
        return true;
      }
      return false;
    }
    /* bord du bitume d’un carrefour le plus proche, à moins de 2,1 m : bE2 sa distance, bH2 sa hauteur. Le sol reste plat jusqu’au pied du mur
       (RETRAIT), puis rejoint le terrain : sans quoi une roue grimpait au talus entre le bitume et le mur, et la voiture se retournait */
    var bE2 = 9, bH2 = 0, RETRAIT = 0.9;
    function bordCarrefour(x, z, y) {
      var l = carrefoursEn(x, z), j, n, q, c, a, b2, ax, az, dx, dz, f, d, h;
      bE2 = 9;
      if (!l || !R.pi) return;
      for (j = 0; j < l.length; j++) {
        n = l[j];
        var lx = (x - NX[n]) * 20, lz = (z - NZ[n]) * 20;
        for (q = tdeb[n]; q < tdeb[n + 1]; q++) if (lx > boites[q * 4] - 42 && lx < boites[q * 4 + 1] + 42 && lz > boites[q * 4 + 2] - 42 && lz < boites[q * 4 + 3] + 42) for (c = 0; c < 3; c++) {
          a = pdeb[n] + R.pi[q * 3 + c]; b2 = pdeb[n] + R.pi[q * 3 + (c + 1) % 3];
          ax = R.px[a]; az = R.pz[a]; dx = R.px[b2] - ax; dz = R.pz[b2] - az;
          f = dx * dx + dz * dz; f = f ? borne(((lx - ax) * dx + (lz - az) * dz) / f, 0, 1) : 0;
          dx = ax + dx * f - lx; dz = az + dz * f - lz; d = dx * dx + dz * dz;
          if (d > 1764 || d >= bE2 * bE2 * 400) continue;
          h = NY[n] + (R.py[a] + (R.py[b2] - R.py[a]) * f) * 0.01;
          if (h > y + 1.5) continue;
          bE2 = Math.sqrt(d) / 20; bH2 = h;
        }
      }
    }
    function sol(x, z, y, s, k) {
      var p;
      s = s || S1;
      if (y === undefined || y === null) y = 1e6;
      if (k && k.t >= 0 && k.t < NT && caler(k.t, k.i | 0, x, z, 16) && pO === 0) {
        p = deb[pT] + pI;
        if (Math.abs(pD) <= demi(p, pF, pD)) {
          surRoute(pT, pI, pF, pD, s, 0);
          if (s.y <= y + 1.5 && (s.y > y - 3 || y === 1e6)) { k.t = pT; k.i = pI; CLS = 0; return s; }
        }
      }
      return solLent(x, z, y, s, k);
    }
    function solLent(x, z, y, s, k) {
      var j, p, w, ac, e, cls, yy, bT = -1, bI = 0, bF = 0, bD = 0, bE = 0, bY = -1e9, bC = 9;
      var nT = -1, nI = 0, nF = 0, nD = 0, nE = 1e9, nA = 0;          // plate-forme la plus proche, pour raccorder le terrain
      var gT = -1, gI = 0, gF = 0, gD = 0, gE = 4;                    // galerie la plus proche : une roue contre la paroi d’un tunnel ne remonte pas à la surface
      candidats(x, z, 24);
      for (j = 0; j < cN; j++) {
        if (!caler(cT[j], cI[j], x, z, 24)) continue;
        p = deb[pT] + pI; w = demi(p, pF, pD); ac = apres(p, pF, pD); e = Math.abs(pD) - w;
        profil(p, pF, pas[pT]);
        yy = vy + pD * ((R.dv[p] * (1 - pF) + R.dv[p + 1] * pF - 128) / 1000);
        if (yy > y + 1.5) continue;
        if (pO > 0.02 || e > ac) {
          e = Math.sqrt(Math.pow(Math.max(0, e - ac), 2) + pO * pO);
          if (e < nE && !(R.dr[p] & (TUNNEL | PONT))) { nE = e; nT = pT; nI = pI; nF = pF; nD = pD; nA = yy; }
          if (e < gE && (R.dr[p] & TUNNEL)) { gE = e; gT = pT; gI = pI; gF = pF; gD = pD; }
          continue;
        }
        cls = e <= 0 ? 0 : 2;
        if (yy > bY + 1 || (yy > bY - 1 && (cls < bC || (cls === bC && Math.abs(pD) < Math.abs(bD))))) {
          bT = pT; bI = pI; bF = pF; bD = pD; bE = e; bY = yy; bC = cls;
        }
      }
      if (bC > 0 && dansCarrefour(x, z, y) && (bT < 0 || qY > bY - 1)) {
        e = 1 / Math.sqrt(1 + qX * qX + qZ * qZ);
        s.y = qY; s.nx = -qX * e; s.ny = e; s.nz = -qZ * e; s.noeud = qN; s.pont = s.tunnel = false;
        type(s, 'chaussee');
        if (nT < 0 && bT >= 0) { nT = bT; nI = bI; nF = bF; nD = bD; }
        s.t = nT; s.u = nT < 0 ? 0 : (nI + nF) * pas[nT]; s.d = nD;
        if (k) { k.t = nT; k.i = nI; }
        CLS = 1;
        return s;
      }
      if (bC > 0 && dansIlot(x, z, y) && (bT < 0 || iY > bY - 1)) {
        e = 1 / Math.sqrt(1 + iX * iX + iZ * iZ);
        s.y = iY; s.nx = -iX * e; s.ny = e; s.nz = -iZ * e; s.noeud = -1; s.pont = s.tunnel = false;
        type(s, 'paves');
        s.t = nT; s.u = nT < 0 ? 0 : (nI + nF) * pas[nT]; s.d = nD;
        if (k) { k.t = nT; k.i = nI; }
        CLS = 2;                                                 // on peut y passer, mais ce n’est pas une voie
        return s;
      }
      if (bT >= 0) {
        if (R.dr[deb[bT] + bI] & TUNNEL) { yy = terrain(x, z); if (yy <= y + 1.5 && yy > bY + 2.5) bT = -1; }
      }
      if (bT >= 0) {
        if (k) { k.t = bT; k.i = bI; }
        CLS = bC;
        return surRoute(bT, bI, bF, bD, s, bE);
      }
      yy = terrain(x, z); bordCarrefour(x, z, y);
      if (gT >= 0 && (yy > y + 1.5 || (gE < 1.2 && gE < nE))) {
        if (k) { k.t = gT; k.i = gI; } CLS = 2; surRoute(gT, gI, gF, gD, s, Math.max(0, apres(deb[gT] + gI, gF, gD) - 0.001));
        if (bE2 < RETRAIT && Math.abs(bH2 - s.y) < 1.5) { s.y = bH2; s.nx = s.nz = 0; s.ny = 1; }      // au bord d’un carrefour souterrain, sa hauteur, à plat jusqu’à la paroi
        return s;
      }
      if (bE2 < RETRAIT + 1.2 && bE2 - RETRAIT < nE) {              // même raccord au bord d’un carrefour
        e = Math.max(0, bE2 - RETRAIT) / 1.2; e = e * e * (3 - 2 * e);
        if (yy !== yy) yy = bH2 - 0.35;
        yy = bH2 + (yy - bH2) * e; tnx *= e; tnz *= e;
      } else if (nT >= 0 && nE < 1.2) {                                  // du bord de la plate-forme au sol naturel, sans marche
        surRoute(nT, nI, nF, nD, s, Math.max(0, apres(deb[nT] + nI, nF, nD) - 0.001));
        nA = s.y; e = nE / 1.2; e = e * e * (3 - 2 * e);
        if (yy !== yy) yy = nA - 0.35;
        yy = nA + (yy - nA) * e; tnx = -s.nx / s.ny * (1 - e) + tnx * e; tnz = -s.nz / s.ny * (1 - e) + tnz * e;
      } else if (yy !== yy) yy = nT >= 0 ? nA - 0.35 : 0;
      e = 1 / Math.sqrt(1 + tnx * tnx + tnz * tnz);
      s.y = yy; s.nx = -tnx * e; s.ny = e; s.nz = -tnz * e; s.noeud = -1; s.pont = s.tunnel = false;
      type(s, yy < 0.05 && nature === 'eau' ? 'eau' : nature === 'eau' ? 'beton' : nature);
      s.t = nT; s.u = nT < 0 ? 0 : (nI + nF) * pas[nT]; s.d = nD;
      if (k) { k.t = nT; k.i = nI; }
      CLS = 3;
      return s;
    }

    /* ================================================================== obstacles autour d’un point */
    function distSeg(x, z, ax, az, bx, bz) {
      var dx = bx - ax, dz = bz - az, l = dx * dx + dz * dz, f = l ? borne(((x - ax) * dx + (z - az) * dz) / l, 0, 1) : 0;
      dx = ax + dx * f - x; dz = az + dz * f - z;
      return dx * dx + dz * dz;
    }
    /* écrit un segment dans la liste ; (vx, vz) = un point du côté de la route, pour orienter la normale */
    function met(s, ax, az, bx, bz, bas, haut, vx, vz, typ, mou) {
      var dx = bx - ax, dz = bz - az, l = Math.sqrt(dx * dx + dz * dz) || 1, nx = -dz / l, nz = dx / l;
      if (nx * (vx - ax) + nz * (vz - az) < 0) { nx = -nx; nz = -nz; }
      s.ax = ax; s.az = az; s.bx = bx; s.bz = bz; s.bas = bas; s.haut = haut; s.nx = nx; s.nz = nz; s.type = typ; s.mou = mou;
      s.objet = ''; s.leger = 0; s.sorte = -1;
    }
    function place(liste, m) {
      return liste[m] || (liste[m] = { ax: 0, az: 0, bx: 0, bz: 0, bas: 0, haut: 0, nx: 0, nz: 0, type: '', mou: 0, noeud: -1, objet: '', leger: 0, sorte: -1 });
    }
    var routeSeule = false;                                      // vrai : seulement les murs de la route, que l’on ait posé les secteurs ou non
    function contacts(x, z, y, rayon, liste) {
      var m = 0, r2 = rayon * rayon, e = rayon + 22, a, c, g, j, t, p, i, fin, o, nx, nz, q;
      var lx = x - x0, lz = z - z0;
      if (y === undefined || y === null) y = 0;
      var a0 = Math.max(0, Math.floor((lx - e) / MA)), a1 = Math.min(GL - 1, Math.floor((lx + e) / MA));
      var c0 = Math.max(0, Math.floor((lz - e) / MA)), c1 = Math.min(GH - 1, Math.floor((lz + e) / MA));
      for (c = c0; c <= c1; c++) for (a = a0; a <= a1; a++) {
        g = c * GL + a;
        for (j = gdeb[g]; j < gdeb[g + 1]; j++) {
          t = gtr[j]; p = deb[t] + gpt[j]; fin = Math.min(p + PASB, deb[t + 1] - 1);
          if (Math.abs(Y[p] - y) > 6) continue;
          nx = X[p] - x; nz = Z[p] - z;
          if (nx * nx + nz * nz > e * e) continue;
          for (i = p; i < fin; i++) {
            if (Math.abs(Y[i] - y) > 4) continue;
            q = R.bg[i];
            if (q > 2 && distSeg(lx, lz, EGX[i], EGZ[i], EGX[i + 1], EGZ[i + 1]) < r2) {
              met(place(liste, m++), EGX[i] + x0, EGZ[i] + z0, EGX[i + 1] + x0, EGZ[i + 1] + z0, Y[i] - 1.5, Y[i] + Math.max(3, HAUT[q]), X[i], Z[i], BORDS[q], MOU[q]);
            }
            q = R.bd[i];
            if (q > 2 && distSeg(lx, lz, EDX[i], EDZ[i], EDX[i + 1], EDZ[i + 1]) < r2) {
              met(place(liste, m++), EDX[i] + x0, EDZ[i] + z0, EDX[i + 1] + x0, EDZ[i + 1] + z0, Y[i] - 1.5, Y[i] + Math.max(3, HAUT[q]), X[i], Z[i], BORDS[q], MOU[q]);
            }
          }
        }
      }
      /* carrefours : coins bordés, et barrières des rues fermées */
      var vus = -1, k, l2;
      for (c = -1; c <= 1; c++) for (a = -1; a <= 1; a++) {
        if ((a && Math.floor((lx + a * rayon) / MC) === Math.floor(lx / MC)) || (c && Math.floor((lz + c * rayon) / MC) === Math.floor(lz / MC))) continue;
        l2 = carrefoursEn(x + a * rayon, z + c * rayon);
        if (!l2) continue;
        for (k = 0; k < l2.length; k++) {
          j = l2[k];
          if (Math.abs(NY[j] - y) > 5 || j === vus) continue;
          for (i = m; i--;) if (liste[i].noeud === j) break;
          if (i >= 0) continue;
          vus = j;
          if (R.ng[j] === 5) {
            t = bouts[bdeb[j]]; p = pointBout(t);
            if (distSeg(lx, lz, EGX[p], EGZ[p], EDX[p], EDZ[p]) < r2) {
              q = (t & 1) ? p - 1 : p + 1;
              met(place(liste, m++), EGX[p] + x0, EGZ[p] + z0, EDX[p] + x0, EDZ[p] + z0, Y[p] - 1.5, Y[p] + 3, X[q], Z[q], 'barriere', 0.25);
              liste[m - 1].noeud = j;
            }
          }
          if (!R.pb) continue;
          var tete = pdeb[j];
          for (i = pdeb[j]; i < pdeb[j + 1]; i++) {
            q = R.pb[i] & 127; o = i + 1;
            if (R.pb[i] & 128) { o = tete; tete = i + 1; }
            if (q < 3) continue;
            var ax2 = MX[i], az2 = MZ[i], bx2 = MX[o], bz2 = MZ[o];
            if (distSeg(x, z, ax2, az2, bx2, bz2) < r2) {
              var hy = NY[j] + R.py[i] * 0.01;
              /* contour dans le sens horaire vu du ciel : l’intérieur est à droite de l’arête */
              met(place(liste, m++), ax2, az2, bx2, bz2, hy - 1.5, hy + 3, ax2 - (bz2 - az2), az2 + (bx2 - ax2), BORDS[q], MOU[q]);
              liste[m - 1].noeud = j;
            }
          }
        }
      }
      /* bâtiments et objets des secteurs posés */
      for (var cle in poses) {
        if (routeSeule) break;
        var P = poses[cle].seg;
        if (!P || x < P.ox + P.ouest - rayon || z < P.oz + P.nord - rayon || x > P.ox + P.est + rayon || z > P.oz + P.sud + rayon) continue;
        var qx = x - P.ox, qz = z - P.oz, G = P.g, depart = m;
        var u0 = borne(Math.floor((qx - rayon) / P.M), 0, P.C - 1), u1 = borne(Math.floor((qx + rayon) / P.M), 0, P.C - 1), w0 = borne(Math.floor((qz - rayon) / P.M), 0, P.C - 1), w1 = borne(Math.floor((qz + rayon) / P.M), 0, P.C - 1);
        for (c = w0; c <= w1; c++) for (a = u0; a <= u1; a++) for (k = P.deb[c * P.C + a], fin = P.deb[c * P.C + a + 1]; k < fin; k++) {
          q = P.idx[k]; p = q * 6;
          if (y > G[p + 5] || y + 2 < G[p + 4] || distSeg(qx, qz, G[p], G[p + 1], G[p + 2], G[p + 3]) >= r2) continue;
          t = P.num[q]; j = t < 0 ? 0 : LEGERS[P.ot[t]] || 0;
          if (j && tombes[nomObjet(P, t)]) continue;
          ax2 = P.ox + G[p]; az2 = P.oz + G[p + 1]; bx2 = P.ox + G[p + 2]; bz2 = P.oz + G[p + 3];
          for (i = depart; i < m; i++) if (liste[i].ax === ax2 && liste[i].az === az2 && liste[i].bx === bx2 && liste[i].bz === bz2) break;
          if (i < m) continue;
          met(o = place(liste, m++), ax2, az2, bx2, bz2, G[p + 4], G[p + 5], x, z, MURS_T[P.t[q]], MURS_M[P.t[q]]);
          if (t >= 0) { o.objet = nomObjet(P, t); o.leger = j; o.sorte = P.ot[t]; }
        }
      }
      for (i = 0; i < m; i++) liste[i].noeud = -1;
      return m;
    }

    /* ================================================================== description */
    var fiches = [];
    function troncon(t) {
      return fiches[t] || (fiches[t] = {
        t: t, long: lon[t], nb: R.nb[t], pas: pas[t], debut: deb[t], na: R.na[t], nz: R.nz[t], classe: 'ABC'.charAt(R.cl[t]) || 'C', vd: R.vd[t], vi: R.vi[t],
        limite: R.vm[t], importance: R.im[t], rue: index.rues[R.ru[t]] || '', numero: index.numeros[R.nu[t]] || '',
        tunnel: R.tu[t] ? index.tunnels[R.tu[t] - 1] : null, revetement: R.rv[t], marquage: R.mq[t]
      });
    }
    function noeud(n) {
      var codes = [], j;
      for (j = bdeb[n]; j < bdeb[n + 1]; j++) codes.push(bouts[j]);            // codes au départ de ce nœud
      return { n: n, x: NX[n], y: NY[n], z: NZ[n], genre: R.ng[n], codes: codes };
    }
    /* maillage d’un carrefour, prêt à dessiner (alloue : à n’appeler qu’à la construction) */
    function carrefour(n) {
      var o = { n: n, x: NX[n], y: NY[n], z: NZ[n], genre: R.ng[n], sommets: [], bords: [], triangles: [], contours: [] }, j, c = [];
      for (j = pdeb[n]; j < pdeb[n + 1]; j++) {
        o.sommets.push(NX[n] + R.px[j] * 0.05, NY[n] + R.py[j] * 0.01, NZ[n] + R.pz[j] * 0.05);
        o.bords.push(R.pb ? R.pb[j] & 127 : 0); c.push(j - pdeb[n]);
        if (!R.pb || (R.pb[j] & 128) || j === pdeb[n + 1] - 1) { if (R.pb) { o.contours.push(c); c = []; } }
      }
      if (!R.pb && c.length) o.contours.push(c);
      if (R.pi) for (j = tdeb[n] * 3; j < tdeb[n + 1] * 3; j++) o.triangles.push(R.pi[j]);
      return o;
    }
    var V0 = { d: 0, largeur: 0 };
    /* centre d’une voie : rang 0 = la plus à droite ; sens 1 ou −1 ; u facultatif (largeur à cet endroit).
       calculVoie rend d dans le sens de la marche ; voie, dans celui du tronçon. */
    function voie(t, sens, rang, u, o) {
      var a = deb[t] + (u === undefined ? R.nb[t] >> 1 : borne(Math.round(u / pas[t]), 0, R.nb[t] - 1));
      o = calculVoie(R.vd[t], R.vi[t], R.lg[a] * 0.05, R.ld[a] * 0.05, R.dr[a], sens, rang || 0, o || V0);
      if (sens < 0) o.d = -o.d;                                 // d se compte toujours dans le sens du tronçon
      return o;
    }
    function calculVoie(vd, vi, lg, ld, dr, sens, rang, o) {
      var n = sens < 0 ? vi : vd, m = sens < 0 ? vd : vi, large, w, bord;
      if (!n) { n = 1; }                                        // à contresens d’une rue à sens unique : on se range à droite
      if (sens < 0) { w = lg; lg = ld; ld = w; }
      if (dr & PARKING) { if (sens < 0) lg = Math.max(1.5, lg - 2); else ld = Math.max(1.5, ld - 2); }
      if (m) {                                                   // double sens
        if (lg + ld < 4.5) { o.largeur = lg + ld; o.d = (ld - lg) / 2 + Math.max(0, (lg + ld - 2.6) / 4); return o; }
        large = ld / n; bord = ld;
      } else { large = (lg + ld) / n; bord = ld; }
      rang = borne(rang, 0, n - 1);
      o.largeur = large; o.d = bord - large * (rang + 0.5);
      if (sens < 0 && !vi && vd) { o.d = Math.max(0, ld - 1.4); }
      /* axe mal centré, ou plus de voies annoncées que de bitume : une voiture garde 1,15 m entre son milieu et le bord */
      if (!rang && bord - o.d < MARGE) { o.d = Math.max((bord - lg) / 2, bord - MARGE); o.largeur = Math.max(large, 2 * (bord - o.d)); }
      return o;
    }
    function permis(code) { return (code & 1) ? R.vi[code >> 1] > 0 : R.vd[code >> 1] > 0; }
    function capCode(code, bout) {                               // cap au départ (bout 0) ou à l’arrivée (1) d’un code
      var b2 = (code & 1) ^ bout, p = pointBout((code >> 1) * 2 + b2), s = (code & 1) ? -1 : 1;
      return Math.atan2(TX[p] * s, -TZ[p] * s) * DEG;
    }
    function angle180(d) { d = d % 360; return d > 180 ? d - 360 : d <= -180 ? d + 360 : d; }
    var listeS = [], reserveS = [];
    function finCode(code) { return (code & 1) ? R.na[code >> 1] : R.nz[code >> 1]; }
    function sorties(nd, code) {
      var j, c, o, cap = code >= 0 ? capCode(code, 1) : 0;
      listeS.length = 0;
      for (j = bdeb[nd]; j < bdeb[nd + 1]; j++) {
        c = bouts[j];                                            // bout 0 : on part dans le sens ; bout 1 : à l’envers
        if (!permis(c) || (code >= 0 && (c >> 1) === (code >> 1))) continue;
        o = reserveS[listeS.length] || (reserveS[listeS.length] = { code: 0, angle: 0, rue: '', classe: 'A' });
        o.code = c; o.angle = angle180(capCode(c, 0) - cap); o.rue = index.rues[R.ru[c >> 1]] || ''; o.classe = 'ABC'.charAt(R.cl[c >> 1]);
        listeS.push(o);
      }
      return listeS.sort(function (p, q) { return p.angle - q.angle; });
    }

    /*
     * Un code « vivant » mène au grand réseau, celui d’où l’on va partout sans demi-tour sur place ; les autres finissent sur une rue fermée ou dans un sens unique sans suite.
     * Calculé une fois, à la première question.
     */
    var VIFS = null, FERMEES = null;
    function vivant(code) {
      if (!VIFS) {
        var n = NT * 2, av = [], ar = [], c, j, k, nd, a, b;
        for (c = 0; c < n; c++) { av.push([]); ar.push([]); }
        for (c = 0; c < n; c++) {
          if (!permis(c)) continue;
          for (nd = finCode(c), j = bdeb[nd]; j < bdeb[nd + 1]; j++) {
            k = bouts[j]; if (!permis(k) || k >> 1 === c >> 1 || (R.ng[nd] !== 2 && Math.abs(angle180(capCode(k, 0) - capCode(c, 1))) > 165)) continue;
            av[c].push(k); ar[k].push(c);
          }
        }
        var gagne = function (depart, G) { var v = new Uint8Array(n), l = [depart], q, i; v[depart] = 1; while (l.length) { q = G[l.pop()]; for (i = 0; i < q.length; i++) if (!v[q[i]]) { v[q[i]] = 1; l.push(q[i]); } } return v; };
        for (c = 0; c < n && !VIFS; c++) {
          if (!av[c].length) continue;
          a = gagne(c, av); b = gagne(c, ar);
          for (k = 0, j = 0; j < n; j++) if (a[j] && b[j]) k++;
          if (k > NT / 4) VIFS = b;
        }
        if (!VIFS) { VIFS = new Uint8Array(n); for (c = 0; c < n; c++) VIFS[c] = permis(c) ? 1 : 0; }
      }
      return VIFS[code] === 1;
    }
    /* là où la chaussée est barrée : un mètre et demi avant le bout */
    function fermees() {
      var j, b2, t, u, s;
      if (!FERMEES) for (FERMEES = [], s = nouveau(), j = 0; j < NN; j++) {
        if (R.ng[j] !== 5 || bdeb[j] === bdeb[j + 1]) continue;
        b2 = bouts[bdeb[j]]; t = b2 >> 1; u = b2 & 1 ? lon[t] - Math.min(1.5, lon[t] / 3) : Math.min(1.5, lon[t] / 3);
        lire(t, u, s); FERMEES.push({ t: t, u: u, x: s.x, y: s.y, z: s.z });
      }
      return FERMEES;
    }

    /*
     * Bouts libres des glissières, murets et parapets : comme sur une vraie route, le bout s’écarte de la chaussée (0,9 m sur une dizaine de mètres),
     * sinon une voiture qui serre un peu trop le bord s’y arrête net. À la pointe entre deux routes, on le recule d’abord jusqu’à ce qu’il y ait la place.
     * Les données sont retouchées une fois pour toutes (R.evase) : le dessin de la route et les chocs lisent les mêmes bords.
     */
    function evaser() {
      var t, c, a, z, i, k, e, m, p, T, A, q, S = nouveau(), EC = [18, 14, 11, 7, 4], nb = 0, plus2 = 0, raccords = 0;
      function mur(v) { return v > 2 && v < 11; }
      /* un mur continue-t-il après ce bout de tronçon, sur la route suivante ou dans le carrefour ? */
      function suite(b2, x, z2) {
        var o = AUTRE[b2], p, n, m, h;
        if (o >= 0) { m = o & 1 ? pointBout(o) - 1 : pointBout(o); return (((b2 ^ o) & 1 ? c : 1 - c) ? R.bd[m] : R.bg[m]) > 2; }
        if (!R.pb) return false;
        n = (b2 & 1) ? R.nz[b2 >> 1] : R.na[b2 >> 1];
        for (m = pdeb[n], h = m; m < pdeb[n + 1]; m++) {
          p = m + 1; if (R.pb[m] & 128) { p = h; h = m + 1; }
          if ((R.pb[m] & 127) > 2 && (loin(NX[n] + R.px[m] * 0.05 - x0, NZ[n] + R.pz[m] * 0.05 - z0, x, z2) < 0.5 || loin(NX[n] + R.px[p] * 0.05 - x0, NZ[n] + R.pz[p] * 0.05 - z0, x, z2) < 0.5)) return true;
        }
        return false;
      }
      function loin(x1, z1, x2, z2) { return (x1 - x2) * (x1 - x2) + (z1 - z2) * (z1 - z2); }
      /* le mur du côté c peut-il s’écarter de « plus » à ce point sans mordre une autre route ? */
      function libre(j, plus, place) {
        var d = (c ? R.ld[j] + R.ad[j] : R.lg[j] + R.ag[j]) * 0.05 + plus * 0.05 + (place || 0.9), g = c ? 1 : -1;
        sol(X[j] - TZ[j] * d * g, Z[j] + TX[j] * d * g, Y[j] + 0.8, S, null);
        return CLS > 1;
      }
      /* bout libre : premier segment i du mur, sens « pasB » vers l’intérieur du mur */
      function bout(i0, f0, pasB) {
        var j, m, p, ok, base, pont = 0, l = Math.abs(f0 - i0) + 1, prem, rec;
        if (R.dr[i0] & (TUNNEL | PONT)) {                        // le parapet d’un pont ne bouge pas : une glissière évasée l’annonce
          for (m = 0; m < 5; m++) { j = i0 - pasB * (m + 1); if (j < a || j >= z || T[j] > 2 || (R.dr[j] & (TUNNEL | PONT))) break; }
          if (m < 3) return;
          pont = m; i0 -= pasB * m; l = m;
        }
        for (rec = 0; rec <= 24 && rec < l - 2; rec++) {
          prem = i0 + pasB * rec; ok = true;
          for (m = 0, base = 0; m < EC.length && m < l - rec; m++) base = Math.max(base, A[pasB > 0 ? prem + m : prem - m + 1]);
          for (m = 0; m < EC.length && m < l - rec && ok; m++) { p = pasB > 0 ? prem + m : prem - m + 1; ok = libre(p, Math.max(0, base - A[p]) + EC[m]); }
          if (ok) break;
        }
        if (!ok) return;
        for (k = 0; k < pont; k++) T[i0 + pasB * k] = 5;
        plus2 = pont;
        for (k = 0; k < rec; k++) T[i0 + pasB * k] = 1;
        for (m = 0; m < EC.length && m < l - rec; m++) { p = pasB > 0 ? prem + m : prem - m + 1; A[p] = Math.min(255, Math.max(A[p], base) + EC[m]); }
        nb++;
      }
      for (t = 0; t < NT; t++) {
        a = deb[t]; z = deb[t + 1] - 1;                           // segments a … z − 1
        for (c = 0; c < 2; c++) {
          T = c ? R.bd : R.bg; A = c ? R.ad : R.ag;
          for (i = a; i < z; i = e + 1) {
            e = i; if (!mur(T[i])) continue;
            while (e + 1 < z && mur(T[e + 1])) e++;
            q = e;
            var debut = i > a ? T[i - 1] !== 11 : !suite(t * 2, coinX(a, c), coinZ(a, c)), fin2 = e < z - 1 ? T[e + 1] !== 11 : !suite(t * 2 + 1, coinX(z, c), coinZ(z, c));
            if (debut) bout(i, q, 1);
            plus2 = 0;
            if (fin2) bout(q, i, -1);
            e += plus2;                                          // la glissière ajoutée après un pont est déjà évasée
          }
          T[z] = T[z - 1];
        }
        for (i = a; i <= z; i++) border(i);
        /* au bord d’un carrefour l’accotement s’annule, mais le mur garde l’écart qu’il avait une dizaine de mètres plus tôt */
        for (c = 0; c < 2; c++) for (e = 0; e < 2; e++) {
          T = c ? R.bd : R.bg; A = c ? R.ad : R.ag; k = 0;
          for (i = 0; i < 5 && a + i < z; i++) { q = e ? z - i : a + i; if (T[e ? q - 1 : q] < 3) break; k = Math.max(k, A[q]); }
          for (i--; i >= 0; i--) {
            q = e ? z - i : a + i; if (A[q] >= k) continue;
            /* à la pointe entre deux rues, la place manque : tout l’écart, ou ce qu’on peut, pourvu que le mur ait 45 cm d’épaisseur */
            p = k - A[q]; if (!libre(q, p)) { for (m = 0.75; m > 0.2 && !libre(q, p * m, 0.45); m -= 0.25) { /* plus près */ } if (m < 0.2) continue; p *= m; }
            m = ((c ? R.ld[q] : R.lg[q]) + A[q] + p) * 0.05 * (c ? -1 : 1);
            (c ? EDX : EGX)[q] = X[q] + TZ[q] * m - x0; (c ? EDZ : EGZ)[q] = Z[q] - TX[q] * m - z0;
          }
        }
      }
      /* d’une route à la suivante, un mur plus proche de la chaussée que celui qui le précède montrerait sa tranche : il rejoint l’autre en cinq points */
      var n, u, w, v, p2, q2, nx2, nz2, dx, dz, la, D = [], g;
      for (n = 0; n < NX.length; n++) {
        D.length = 0;
        for (u = bdeb[n]; u < bdeb[n + 1]; u++) for (c = 0; c < 2; c++) {
          t = bouts[u] >> 1; p2 = pointBout(bouts[u]); q = (bouts[u] & 1) ? p2 - 1 : p2;
          if (deb[t + 1] - deb[t] < 3 || (c ? R.bd : R.bg)[q] < 3) continue;
          D.push({ t: t, p: p2, c: c, s: (bouts[u] & 1) ? -1 : 1, x: (c ? EDX : EGX)[p2], z: (c ? EDZ : EGZ)[p2], plus: 0 });
        }
        for (u = 0; u < D.length; u++) {
          v = D[u]; g = v.c ? -1 : 1; nx2 = TZ[v.p] * g; nz2 = -TX[v.p] * g;
          for (w = 0; w < D.length; w++) if (D[w].t !== v.t) {
            dx = D[w].x - v.x; dz = D[w].z - v.z; la = dx * nx2 + dz * nz2;
            if (la > 0.2 && la < 2.2 && Math.abs(dx * TX[v.p] + dz * TZ[v.p]) < 2.5) v.plus = Math.max(v.plus, la);
          }
        }
        for (u = 0; u < D.length; u++) if (D[u].plus) {
          v = D[u]; c = v.c; g = c ? -1 : 1; m = Math.min(5, deb[v.t + 1] - deb[v.t] - 1);
          for (k = 0; k < m; k++) { q2 = v.p + v.s * k; if (!libre(q2, v.plus * (1 - k / m) * 20)) break; }
          if (k < m) continue;
          for (k = 0; k < m; k++) {
            q2 = v.p + v.s * k; la = v.plus * (1 - k / m) * g;
            (c ? EDX : EGX)[q2] += TZ[q2] * la; (c ? EDZ : EGZ)[q2] -= TX[q2] * la;
          }
          raccords++;
        }
      }
      r.raccords = raccords;
      return nb;
    }
    /* coin du bitume, côté c (0 gauche, 1 droite), repère des bords */
    function coinX(i, c) { return X[i] + (c ? -R.ld[i] : R.lg[i]) * 0.05 * TZ[i] - x0; }
    function coinZ(i, c) { return Z[i] - (c ? -R.ld[i] : R.lg[i]) * 0.05 * TX[i] - z0; }
    /*
     * Les hauteurs se rejoignent. Le relevé donne à chaque rue sa pente et son dévers, à chaque carrefour son maillage ; là où deux rues se mordent, où un
     * maillage mord sur une rue, ces surfaces peuvent se croiser, et laisser sous les roues une marche de 10 à 70 cm. Le bout d’une rue prend donc le plan de
     * celle où il débouche ; un sommet de carrefour, la hauteur de la chaussée qu’il touche ; deux sommets au même endroit, la même ; les autres suivent.
     * Rien ne bouge à plus de dix mètres d’un carrefour. Les données sont retouchées une fois pour toutes (R.accorde) : le dessin et la physique lisent les
     * mêmes hauteurs.
     */
    function accorder() {
      var NS = R.px.length, V = new Float32Array(NS), H = new Float32Array(NS), G = new Int32Array(NS), C = new Int32Array(NS), T = new Uint8Array(NS);   // par sommet : hauteur relevée, hauteur voulue, premier au même endroit, contour, tenu
      var S = new Float64Array(NS), P = new Float64Array(NS), DY = new Float32Array(NP), DD = new Float32Array(NP), TB = new Uint8Array(NP), vif = new Uint8Array(NN), cases = {}, dans = [], ici = [];
      var a, b2, c, d, e, g, h, i, j, k, l, m, n, p, q, t2, s2, w, x, z, dy, dd;
      /* hauteur, en ce point, de la chaussée la plus centrée (autre que le tronçon « sauf ») qui passe là à moins de 1,2 m de y ; NaN s’il n’y en a pas */
      function dessous(x2, z2, y2, sauf, marge) {
        var j2, p2, y3, h2 = NaN, mieux = 1e9; candidats(x2, z2, 16);
        for (j2 = 0; j2 < cN; j2++) {
          if (!caler(cT[j2], cI[j2], x2, z2, 24) || pT === sauf || pO > Math.max(0, marge) || Math.abs(pD) >= mieux) continue;
          p2 = deb[pT] + pI; if (Math.abs(pD) > demi(p2, pF, pD) + marge) continue;
          profil(p2, pF, pas[pT]); y3 = vy + pD * ((R.dv[p2] * (1 - pF) + R.dv[p2 + 1] * pF - 128) / 1000);
          if (Math.abs(y3 - y2) < 1.2) { mieux = Math.abs(pD); h2 = y3; }
        }
        return h2;
      }
      /* bouts libres : l’axe et les deux bords prennent la hauteur que donne « ailleurs », sur nk points au plus ; puis dix mètres pour revenir */
      function poserBouts(nk, ailleurs) {
        DY.fill(0); DD.fill(0); TB.fill(0);
        for (b2 = 0; b2 < NT * 2; b2++) {
          if (AUTRE[b2] >= 0 || R.ng[bn[b2]] === 5) continue;
          t2 = b2 >> 1; s2 = b2 & 1 ? -1 : 1;
          for (k = 0; k < Math.min(R.nb[t2], nk); k++) {
            p = pointBout(b2) + s2 * k; d = (R.dv[p] - 128) / 1000; l = []; e = [-R.lg[p] * 0.05, 0, R.ld[p] * 0.05];
            for (j = 0; j < 3; j++) { h = ailleurs(X[p] - TZ[p] * e[j], Z[p] + TX[p] * e[j], Y[p] + e[j] * d); if (h === h) l.push(e[j], h); }
            m = l.length; if (!m) break;
            if (m > 2) { w = (l[m - 1] - l[1]) / (l[m - 2] - l[0]); g = l[1] - w * l[0]; } else { h = l[1] - Y[p] - l[0] * d; g = Y[p] + (l[0] ? h / 2 : h); w = d + (l[0] ? h / 2 / l[0] : 0); }
            dy = borne(g - Y[p], -0.6, 0.6); dd = borne(w, -0.127, 0.127) - d;
            DY[p] = TB[p] ? (DY[p] + dy) / 2 : dy; DD[p] = TB[p] ? (DD[p] + dd) / 2 : dd; TB[p] = 1;
          }
          for (j = 1; k && j < 6 && k < R.nb[t2]; j++, k++) { p = pointBout(b2) + s2 * k; if (TB[p]) break; w = 1 - j / 6; w = w * w * (3 - 2 * w); DY[p] += dy * w; DD[p] += dd * w; }
        }
        for (i = 0; i < NP; i++) if (DY[i] || DD[i]) { Y[i] += DY[i]; R.y[i] = Math.round((Y[i] + 10) * 100); R.dv[i] = borne(Math.round(R.dv[i] + DD[i] * 1000), 0, 255); }
        pentes();
      }
      /* 1. là où une rue en rejoint une autre, tant que leurs chaussées se recouvrent */
      poserBouts(8, function (x2, z2, y2) { return dessous(x2, z2, y2, t2, k ? -0.1 : 0.12); });
      /* 2. le maillage du relevé a des éclats, où la hauteur changerait d’un coup : on échange leurs diagonales */
      var aretes = new Int32Array(65536), passe = 0;
      for (n = 0; n < NN; n++) for (k = 0, m = 1; m && k < 12; k++) m = echanger(n, aretes, passe += 100000);
      /* 3. les sommets qui touchent une chaussée sont tenus ; ceux du même endroit n’en font qu’un */
      for (n = 0, m = 0; n < NN; n++) for (i = pdeb[n]; i < pdeb[n + 1]; i++) {
        C[i] = m; if (!R.pb || (R.pb[i] & 128) || i === pdeb[n + 1] - 1) m++;
        x = NX[n] + R.px[i] * 0.05; z = NZ[n] + R.pz[i] * 0.05; H[i] = V[i] = NY[n] + R.py[i] * 0.01; G[i] = i;
        h = dessous(x, z, H[i], -1, 0.25); if (h === h) { H[i] = h; T[i] = 1; }
        k = Math.round(x * 4) * 131071 + Math.round(z * 4); l = cases[k] || (cases[k] = []);
        for (j = 0; j < l.length; j++) if (Math.abs(V[l[j]] - V[i]) < 1.2) { g = G[i] = l[j]; if (T[i] && !T[g]) { H[g] = H[i]; T[g] = 1; } break; }
        if (G[i] === i) l.push(i);
      }
      /* un sommet tombé dans un autre contour reste sur lui : le sommet, les trois du triangle, deux de leurs poids */
      for (n = 0; n < NN; n++) for (i = pdeb[n]; i < pdeb[n + 1]; i++) {
        if (T[i] || G[i] !== i) continue;
        x = NX[n] + R.px[i] * 0.05; z = NZ[n] + R.pz[i] * 0.05; l = carrefoursEn(x, z) || ici;
        for (j = 0; j < l.length && !T[i]; j++) for (m = l[j], x = R.px[i] + (NX[n] - NX[m]) * 20, z = R.pz[i] + (NZ[n] - NZ[m]) * 20, q = tdeb[m]; q < tdeb[m + 1]; q++) {
          if (x < boites[q * 4] || x > boites[q * 4 + 1] || z < boites[q * 4 + 2] || z > boites[q * 4 + 3]) continue;
          a = pdeb[m] + R.pi[q * 3]; b2 = pdeb[m] + R.pi[q * 3 + 1]; c = pdeb[m] + R.pi[q * 3 + 2]; if (C[a] === C[i]) continue;
          d = R.px[b2] - R.px[a]; e = R.pz[b2] - R.pz[a]; g = R.px[c] - R.px[a]; h = R.pz[c] - R.pz[a]; w = d * h - e * g; if (!w) continue;
          k = ((x - R.px[a]) * h - (z - R.pz[a]) * g) / w; w = (d * (z - R.pz[a]) - e * (x - R.px[a])) / w;
          if (k < 0 || w < 0 || k + w > 1 || Math.abs(V[a] * (1 - k - w) + V[b2] * k + V[c] * w - V[i]) > 1.2) continue;
          dans.push(i, a, b2, c, k, w); T[i] = 2; vif[n] = vif[m] = 1; break;
        }
      }
      /* 4. les autres gardent leur relief par rapport à leurs voisins ; seulement là où quelque chose a bougé */
      for (k = 0; k < 4; k++) for (n = 0; n < NN; n++) {
        for (i = pdeb[n]; i < pdeb[n + 1] && !vif[n]; i++) if (P[G[i]] || Math.abs(H[G[i]] - V[i]) > 0.025) vif[n] = 1;
        if (vif[n]) for (i = pdeb[n]; i < pdeb[n + 1]; i++) if (!T[G[i]]) P[G[i]] = 1;
      }
      for (n = 0; n < NN; n++) if (vif[n]) ici.push(n);
      for (m = 0; m < 40; m++) {
        S.fill(0); P.fill(0);
        for (l = 0; l < ici.length; l++) for (n = ici[l], q = tdeb[n] * 3; q < tdeb[n + 1] * 3; q++) {
          i = pdeb[n] + R.pi[q]; j = pdeb[n] + R.pi[q % 3 === 2 ? q - 2 : q + 1]; d = R.px[i] - R.px[j]; e = R.pz[i] - R.pz[j]; w = 1 / Math.max(4, Math.sqrt(d * d + e * e));
          a = G[i]; c = G[j]; S[a] += w * (H[c] + V[i] - V[j]); P[a] += w; S[c] += w * (H[a] + V[j] - V[i]); P[c] += w;
        }
        for (l = 0; l < ici.length; l++) for (n = ici[l], i = pdeb[n]; i < pdeb[n + 1]; i++) { a = G[i]; if (!T[a] && P[a]) H[a] = S[a] / P[a]; }
        for (i = 0; i < dans.length; i += 6) H[dans[i]] = H[G[dans[i + 1]]] * (1 - dans[i + 4] - dans[i + 5]) + H[G[dans[i + 2]]] * dans[i + 4] + H[G[dans[i + 3]]] * dans[i + 5];
      }
      for (l = 0; l < ici.length; l++) for (n = ici[l], i = pdeb[n]; i < pdeb[n + 1]; i++) { j = Math.round((H[G[i]] - NY[n]) * 100); if (Math.abs(j - R.py[i]) > 1) R.py[i] = j; }
      /* 5. un bout de rue posé au milieu d’un maillage, sans sommet qui le touche */
      poserBouts(1, function (x2, z2, y2) { return dansCarrefour(x2 - s2 * TX[p] * 0.06, z2 - s2 * TZ[p] * 0.06, y2) && Math.abs(qY - y2) < 1.2 ? qY : NaN; });
    }
    /* une passe sur les triangles du carrefour n : deux triangles qui forment un quadrilatère convexe prennent la meilleure de ses deux diagonales */
    function echanger(n, E, tour) {
      var sale = {}, o = pdeb[n], t0 = tdeb[n], q, k, a, b2, c, d, v, q2, ch = 0;
      function aire(a2, b3, c2) { return (R.px[o + b3] - R.px[o + a2]) * (R.pz[o + c2] - R.pz[o + a2]) - (R.pz[o + b3] - R.pz[o + a2]) * (R.px[o + c2] - R.px[o + a2]); }
      /* cotangente de l’angle en c2, sous l’arête a2 b3 */
      function cot(a2, b3, c2) { var ux = R.px[o + a2] - R.px[o + c2], uz = R.pz[o + a2] - R.pz[o + c2], vx = R.px[o + b3] - R.px[o + c2], vz = R.pz[o + b3] - R.pz[o + c2]; return (ux * vx + uz * vz) / Math.max(1e-6, Math.abs(ux * vz - uz * vx)); }
      for (q = 0; q < tdeb[n + 1] - t0; q++) for (k = 0; k < 3; k++) {
        c = (t0 + q) * 3; a = R.pi[c + k]; b2 = R.pi[c + (k + 1) % 3]; v = E[b2 * 256 + a] - tour;
        if (v < 0) { E[a * 256 + b2] = tour + q * 3 + k; continue; }
        q2 = Math.floor(v / 3); if (sale[q] || sale[q2] || q2 === q) continue;
        c = R.pi[c + (k + 2) % 3]; d = R.pi[(t0 + q2) * 3 + (v + 2) % 3];
        if (cot(a, b2, c) + cot(a, b2, d) > -1e-6 || aire(c, d, b2) * aire(a, b2, c) <= 0 || aire(d, c, a) * aire(a, b2, c) <= 0) continue;
        v = (t0 + q) * 3; R.pi[v] = c; R.pi[v + 1] = d; R.pi[v + 2] = b2; boiter(n, t0 + q);
        v = (t0 + q2) * 3; R.pi[v] = d; R.pi[v + 1] = c; R.pi[v + 2] = a; boiter(n, t0 + q2);
        sale[q] = sale[q2] = true; ch++;
      }
      return ch;
    }
    function pentes() {
      var t2, a2, z2, h2, i2, y1, y2;
      for (t2 = 0; t2 < NT; t2++) for (a2 = deb[t2], z2 = deb[t2 + 1] - 1, h2 = pas[t2], i2 = a2; i2 <= z2; i2++) {
        y1 = i2 > a2 ? Y[i2 - 1] : audela(Y, t2 * 2, h2); y2 = i2 < z2 ? Y[i2 + 1] : audela(Y, t2 * 2 + 1, h2);
        if (y1 !== y1) y1 = 2 * Y[i2] - y2; if (y2 !== y2) y2 = 2 * Y[i2] - y1;
        PE[i2] = (y2 - y1) / (2 * h2);
      }
    }
    if (!R.accorde && R.pi) { R.accorde = true; accorder(); }
    if (!R.evase && R.bg) { R.evase = true; r.evases = evaser(); }
    /*
     * Pied des murs de carrefour. Le contour d’un carrefour est celui de son bitume ; les murs, eux, prolongent ceux des routes qui y arrivent, au bout
     * de leur accotement : posés au ras du bitume, ils feraient à chaque entrée une marche où l’on s’arrête net. Un point par sommet du contour.
     */
    var MX = new Float32Array(R.pb ? R.px.length : 0), MZ = new Float32Array(MX.length);
    function murs() {
      /* à la pointe entre deux rues, un mur qui recule viendrait vite au ras de l’autre : il garde ses distances avec tout le contour */
      function large(o) {
        var u, w;
        if (o.e < 0.2) return true;
        for (u = 0; u < L; u++) { w = (u + 1) % L; if (N[u] !== o && N[w] !== o && distSeg(o.mx, o.mz, N[u].x1, N[u].z1, N[w].x1, N[w].z1) < o.e * o.e * 0.6) return false; }
        return true;
      }
      var n, i, j, k, t, b2, p, c, tete, fin, L, l, d, e, x1, z1, S = nouveau(), N, o, C, tenus;
      for (n = 0; n < NX.length; n++) {
        C = []; tenus = [];
        for (j = bdeb[n]; j < bdeb[n + 1]; j++) {
          b2 = bouts[j]; t = b2 >> 1; p = pointBout(b2); k = deb[t + 1] - deb[t] < 2 ? p : (b2 & 1) ? p - 1 : p;
          for (c = 0; c < 2; c++) C.push({ x: coinX(p, c) + x0, z: coinZ(p, c) + z0, mx: (c ? EDX[p] : EGX[p]) + x0, mz: (c ? EDZ[p] : EGZ[p]) + z0, mur: (c ? R.bd[k] : R.bg[k]) > 2, c: c, t: t, p: p, q: (b2 & 1) ? p - 1 : p + 1 });
        }
        for (tete = pdeb[n]; tete < pdeb[n + 1]; tete = fin + 1) {
          fin = tete; while (fin < pdeb[n + 1] - 1 && !(R.pb[fin] & 128)) fin++;
          L = fin - tete + 1; N = [];
          /* un bout de mur de moins de 1,6 m, seul au coin d’une rue, n’est qu’un piège */
          for (i = 0; i < L; i++) {
            if ((R.pb[tete + i] & 127) < 3 || (R.pb[tete + (i + L - 1) % L] & 127) > 2) continue;
            for (k = 0, l = 0; k < L && (R.pb[tete + (i + k) % L] & 127) > 2; k++) { j = tete + (i + k) % L; p = tete + (i + k + 1) % L; l += Math.sqrt((R.px[p] - R.px[j]) * (R.px[p] - R.px[j]) + (R.pz[p] - R.pz[j]) * (R.pz[p] - R.pz[j])) * 0.05; }
            if (k < L && l < 1.6) while (k--) { j = tete + (i + k) % L; R.pb[j] = (R.pb[j] & 128) | 1; }
          }
          for (i = 0; i < L; i++) {
            j = tete + i; x1 = NX[n] + R.px[j] * 0.05; z1 = NZ[n] + R.pz[j] * 0.05;
            /* vers l’extérieur : à gauche de l’arête, moyenne des deux arêtes du sommet */
            p = tete + (i + L - 1) % L; k = tete + (i + 1) % L;
            d = (R.pz[j] - R.pz[p]); e = -(R.px[j] - R.px[p]); l = Math.sqrt(d * d + e * e) || 1; o = { x: d / l, z: e / l, x1: x1, z1: z1, e: 0.85, mx: 0, mz: 0, fixe: false, a: false, b: false };
            c = (R.pb[p] & 127) > 2; o.b = (R.pb[j] & 127) > 2;     // arête avant, arête après : des murs ? au bout d’un mur, seule la sienne compte
            if (!c && o.b) o.x = o.z = 0;
            d = (R.pz[k] - R.pz[j]); e = -(R.px[k] - R.px[j]); l = Math.sqrt(d * d + e * e) || 1; if (!c || o.b) { o.x += d / l; o.z += e / l; }
            l = Math.sqrt(o.x * o.x + o.z * o.z); if (l < 0.3) { o.x = o.z = 0; } else { o.x /= l; o.z /= l; }
            e = o.b; o.a = c; d = 1.7;
            if (c !== e) o.e = 0.9;
            for (t = 0; t < C.length && c !== e; t++) { l = (C[t].x - x1) * (C[t].x - x1) + (C[t].z - z1) * (C[t].z - z1); if (l < d && C[t].mur) { d = l; o.fixe = true; o.mx = C[t].mx; o.mz = C[t].mz; o.w = C[t]; } }
            N.push(o);
          }
          for (i = 0; i < L; i++) {
            o = N[i]; j = tete + i;
            if (!o.fixe) {
              for (k = 0; k < 4; k++) {                             // il y a la place, sans mordre une autre chaussée ni se retourner sur le voisin
                o.mx = o.x1 + o.x * o.e; o.mz = o.z1 + o.z * o.e;
                sol(o.mx + o.x * 0.3, o.mz + o.z * 0.3, NY[n] + R.py[j] * 0.01 + 0.6, S, null);
                p = N[(i + L - 1) % L]; t = N[(i + 1) % L];
                if (CLS > 1 && large(o) && (!o.a || p.fixe || (o.mx - p.x1 - p.x * p.e) * (o.x1 - p.x1) + (o.mz - p.z1 - p.z * p.e) * (o.z1 - p.z1) >= 0) && (!o.b || t.fixe || (t.x1 + t.x * t.e - o.mx) * (t.x1 - o.x1) + (t.z1 + t.z * t.e - o.mz) * (t.z1 - o.z1) >= 0)) break;
                o.e = k > 1 ? 0 : o.e / 2;
              }
              o.mx = o.x1 + o.x * o.e; o.mz = o.z1 + o.z * o.e;
            }
            MX[j] = o.mx; MZ[j] = o.mz;
          }
          /* la pointe d’un coin entre deux rues : un éperon dans la trajectoire de qui coupe un peu. On l’émousse, les deux murs reculent ensemble */
          for (i = 0; i < L; i++) {
            o = N[i]; if (!o.w) continue;
            j = tete + i; k = tete + (o.b ? i + 1 : i + L - 1) % L; c = o.w.c;
            moussePointe(o.w, MX[k], MZ[k]);
            MX[j] = (c ? EDX : EGX)[o.w.p] + x0; MZ[j] = (c ? EDZ : EGZ)[o.w.p] + z0;
            tenus.push(j, o.w);
          }
        }
        for (j = 0; j < C.length; j++) for (k = 0; k < C.length; k++) if (j !== k && C[j].mur && C[k].mur && (C[j].p !== C[k].p) && (C[j].mx - C[k].mx) * (C[j].mx - C[k].mx) + (C[j].mz - C[k].mz) * (C[j].mz - C[k].mz) < 0.36) {
          moussePointe(C[j], (C[k].c ? EDX : EGX)[C[k].q] + x0, (C[k].c ? EDZ : EGZ)[C[k].q] + z0);
        }
        /* entre deux rues très serrées, les deux murs se croiseraient : chacun s’arrête où il rencontre l’autre */
        for (j = 0; j < C.length; j++) for (k = j + 1; k < C.length; k++) if (C[j].mur && C[k].mur && C[j].p !== C[k].p) tailler(C[j], C[k]);
        for (j = 0; j < tenus.length; j += 2) { o = tenus[j + 1]; MX[tenus[j]] = (o.c ? EDX : EGX)[o.p] + x0; MZ[tenus[j]] = (o.c ? EDZ : EGZ)[o.p] + z0; }
      }
      /* le mur d’un coin peut tomber en plein sur la chaussée d’à côté : derrière lui on roule, il ne retient rien, on l’enlève */
      for (n = 0; n < NX.length; n++) for (tete = pdeb[n]; tete < pdeb[n + 1]; tete = fin + 1) {
        fin = tete; while (fin < pdeb[n + 1] - 1 && !(R.pb[fin] & 128)) fin++;
        for (j = tete; j <= fin; j++) {
          if ((R.pb[j] & 127) < 3) continue;
          k = j < fin ? j + 1 : tete; x1 = (MX[j] + MX[k]) / 2; z1 = (MZ[j] + MZ[k]) / 2; d = MZ[k] - MZ[j]; e = MX[j] - MX[k]; l = Math.sqrt(d * d + e * e);
          if (l < 0.1) continue;
          for (c = 0; c < 3; c++) {                               // au pied du mur, et derrière lui
            sol(x1 + d / l * (0.1 + 0.4 * c), z1 + e / l * (0.1 + 0.4 * c), NY[n] + R.py[j] * 0.01 + 0.6, S, null);
            if ((S.type !== 'chaussee' && S.type !== 'marquage') || Math.abs(S.y - NY[n] - R.py[j] * 0.01) > 0.4) break;
          }
          if (c > 2) { R.pb[j] = (R.pb[j] & 128) | 1; otes++; }
        }
      }
      function tailler(a, b) {
        var AX = a.c ? EDX : EGX, AZ = a.c ? EDZ : EGZ, BX = b.c ? EDX : EGX, BZ = b.c ? EDZ : EGZ, i2, j2, ia, ib, ja, jb, ux, uz, vx, vz, wx, wz, det, f, g;
        for (i2 = 0; i2 < 3; i2++) for (j2 = 0; j2 < 3; j2++) {
          ia = a.p + (a.q - a.p) * i2; ib = ia + a.q - a.p; ja = b.p + (b.q - b.p) * j2; jb = ja + b.q - b.p;
          if (hors(a, ib) || hors(b, jb)) continue;
          ux = AX[ib] - AX[ia]; uz = AZ[ib] - AZ[ia]; vx = BX[jb] - BX[ja]; vz = BZ[jb] - BZ[ja]; wx = BX[ja] - AX[ia]; wz = BZ[ja] - AZ[ia];
          det = ux * vz - uz * vx; if (Math.abs(det) < 1e-6) continue;
          f = (wx * vz - wz * vx) / det; g = (wx * uz - wz * ux) / det;
          if (f < 0 || f > 1 || g < 0 || g > 1) continue;
          ux = AX[ia] + ux * f; uz = AZ[ia] + uz * f;
          for (; ; ia -= a.q - a.p) { AX[ia] = ux; AZ[ia] = uz; if (ia === a.p) break; }
          for (; ; ja -= b.q - b.p) { BX[ja] = ux; BZ[ja] = uz; if (ja === b.p) break; }
          croises++;
          return;
        }
      }
      function hors(w, p) { var t2 = w.t; return p < deb[t2] || p >= deb[t2 + 1]; }
      function moussePointe(w, x2, z2) {
        var GX = w.c ? EDX : EGX, GZ = w.c ? EDZ : EGZ, x = GX[w.p] + x0, z = GZ[w.p] + z0, ax, az, bx, bz, la, lb, co;
        if (w.mousse) return;
        ax = GX[w.q] + x0 - x; az = GZ[w.q] + z0 - z; bx = x2 - x; bz = z2 - z; la = Math.sqrt(ax * ax + az * az); lb = Math.sqrt(bx * bx + bz * bz);
        if (la < 0.8 || lb < 0.4) return;
        ax /= la; az /= la; bx /= lb; bz /= lb; co = ax * bx + az * bz;
        if (co < 0.2 || co > 0.995) return;                       // angle de plus de 78° : ce n’est pas une pointe
        w.mousse = true; pointes++;
        ax += bx; az += bz; lb = Math.sqrt(ax * ax + az * az); la = Math.min(1.3, la * 0.8);
        GX[w.p] += ax / lb * la; GZ[w.p] += az / lb * la;
      }
    }
    var pointes = 0, croises = 0, otes = 0;
    if (R.pb) murs();
    r.pointes = pointes; r.croises = croises; r.otes = otes;
    /* pour le dessin et les chocs : pied des murs le long des tronçons (repère : x + ox, z + oz), et au bord des carrefours */
    r.murs = { ox: x0, oz: z0, gx: EGX, gz: EGZ, dx: EDX, dz: EDZ, nx: MX, nz: MZ };

    /* ================================================================== parcours */
    var MURS = [];
    var memoR = {};                                            // raccords déjà cherchés : recalculer un itinéraire en route ne coûte presque rien
    function parcours(codes, uA, uB) {
      var QX = [], QZ = [], QY = [], QT = [], QU = [], QS = [], Q = [], DX = [], DZ = [], K = [], long = 0, k, evs = [];
      var bornes = [], milieu = [];                              // abscisse où commence chaque code ; milieu des raccords
      var QV = [], KV = [];                                      // la voie de droite : écart à l’axe, courbure de sa trajectoire
      function pousse(x, y, z, t2, u, s2, dx, dz, co, dq, dv2, kv) {
        long += dq; QX.push(x); QY.push(y); QZ.push(z); QT.push(t2); QU.push(u); QS.push(s2); DX.push(dx); DZ.push(dz); K.push(co); Q.push(long); QV.push(dv2); KV.push(kv);
      }
      function boutDe(code, fin) { return (code >> 1) * 2 + ((code & 1) ^ fin); }
      var a, z, c, t2, rev, L, coupe = [], ou = [];
      if (!(uA >= 0)) uA = (codes[0] & 1) ? lon[codes[0] >> 1] : 0;               // sans abscisses : d’un bout à l’autre
      if (!(uB >= 0)) uB = (codes[codes.length - 1] & 1) ? 0 : lon[codes[codes.length - 1] >> 1];
      for (k = 0; k < codes.length; k++) { L = lon[codes[k] >> 1]; coupe.push(k ? 0 : (codes[0] & 1) ? L - uA : uA); ou.push(k < codes.length - 1 ? L : (codes[k] & 1) ? L - uB : uB); }
      var racc = [];
      for (k = 0; k + 1 < codes.length; k++) racc.push(AUTRE[boutDe(codes[k], 1)] === boutDe(codes[k + 1], 0) ? 0 : 1);

      /* ---- la voie de droite, sans à-coup. Son milieu saute quand la rue change (deux sens, sens unique, stationnement, rétrécissement) :
         on glisse de l’un à l’autre sur une trentaine de mètres, sans jamais mordre le bord. Une suite continue de tronçons se lisse d’un bloc. */
      var VO = [], P1 = nouveau(), SN = {}, LA = {}, LB = {};                      // VO[k] : écarts tous les pas du tronçon, dans le sens de la marche
      (function () {
        var i2, j, m, n2, p, d0, E, W, G, D2, DS, vo = { d: 0, largeur: 0 }, r2, tour, LO, HI;
        for (i2 = 0; i2 < codes.length; i2 = j) {
          E = []; G = []; D2 = []; W = []; DS = []; m = 0;
          for (j = i2; j < codes.length && (j === i2 || !racc[j - 1]); j++) {
            rev = codes[j] & 1; t2 = codes[j] >> 1; n2 = R.nb[t2]; W.push(E.length);
            for (p = 0; p < n2; p++) {
              r2 = rev ? deb[t2 + 1] - 1 - p : deb[t2] + p;
              var g2 = (rev ? R.ld[r2] : R.lg[r2]) * 0.05, d2 = (rev ? R.lg[r2] : R.ld[r2]) * 0.05;
              calculVoie(rev ? R.vi[t2] : R.vd[t2], rev ? R.vd[t2] : R.vi[t2], g2, d2, rev ? 0 : R.dr[r2], 1, 0, vo);
              E.push(m + p * pas[t2]); D2.push(vo.d); DS.push((rev ? R.vd[t2] : R.vi[t2]) && g2 + d2 >= 4.5);
              /* bitume à gauche, à droite, et ce qu’il en reste utile : ni la file garée, ni les 25 cm le long d’un mur posé au ras de la chaussée */
              G.push(mord(rev ? R.bd[r2] : R.bg[r2], rev ? R.ad[r2] : R.ag[r2], g2), d2, !rev && (R.dr[r2] & PARKING) ? Math.max(1.5, d2 - 2.25) : mord(rev ? R.bg[r2] : R.bd[r2], rev ? R.ag[r2] : R.ad[r2], d2));
            }
            m += lon[t2];
          }
          /* ce que la voie peut occuper, au bitume près ; un rétrécissement ou une file de voitures garées se prépare de loin, en pente douce. Là où l’on se croise, elle ne passe pas le milieu : c’est dans le sens unique ou le rétrécissement voisin que l’on glisse, pas devant ceux d’en face */
          LO = []; HI = [];
          for (p = 0; p < D2.length; p++) { d0 = G[3 * p] + G[3 * p + 2]; LO.push(d0 < 2 * MARGE ? (G[3 * p + 2] - G[3 * p]) / 2 : MARGE - G[3 * p]); HI.push(d0 < 2 * MARGE ? LO[p] : G[3 * p + 2] - MARGE); if (DS[p]) LO[p] = Math.max(LO[p], Math.min(HI[p], 1)); }
          for (p = 1; p < D2.length; p++) { d0 = BIAIS * (E[p] - E[p - 1]); LO[p] = Math.max(LO[p], LO[p - 1] - d0); HI[p] = Math.min(HI[p], HI[p - 1] + d0); }
          for (p = D2.length - 1; p--;) { d0 = BIAIS * (E[p + 1] - E[p]); LO[p] = Math.max(LO[p], LO[p + 1] - d0); HI[p] = Math.min(HI[p], HI[p + 1] + d0); }
          for (tour = 0; tour < 3; tour++) {
            D2 = glisse(E, D2, tour ? 7 : 24);
            for (p = 0; p < D2.length; p++) D2[p] = LO[p] < HI[p] ? borne(D2[p], LO[p], HI[p]) : (LO[p] + HI[p]) / 2;
          }
          for (p = 0; p < W.length; p++) VO[i2 + p] = D2.slice(W[p], p + 1 < W.length ? W[p + 1] : D2.length);
        }
        function mord(bord, ac, l) { return bord > 2 && ac < 5 && l > 2 ? l - 0.25 + ac * 0.05 : l; }
        /* moyenne glissante sur ± l mètres */
        function glisse(E2, A2, l) {
          var o = [], g = 0, h = 0, somme = 0, i3;
          for (i3 = 0; i3 < A2.length; i3++) {
            while (h < A2.length && E2[h] <= E2[i3] + l) somme += A2[h++];
            while (E2[g] < E2[i3] - l) somme -= A2[g++];
            o.push(somme / (h - g));
          }
          return o;
        }
      })();
      function ecartVoie(i2, e) {
        var A = VO[i2], m = borne(e / pas[codes[i2] >> 1], 0, A.length - 1), j = Math.min(A.length - 2, Math.floor(m));
        return A[j] + (A[j + 1] - A[j]) * (m - j);
      }
      function norme2(x, y) { return Math.sqrt(x * x + y * y); }
      /* une « suite » : des tronçons qui se prolongent ; un raccord relie deux suites */
      var suites = [], r0 = 0, E2 = 0;
      for (k = 0; k < codes.length; k++) {
        if (!k || racc[k - 1]) suites.push({ i: k, j: k, L: 0, off: {}, a: coupe[k], z: 0, vers: -1, saute: false, la: 0, lb: 0 });
        var S9 = suites[suites.length - 1];
        S9.j = k; S9.off[k] = S9.L; S9.z = S9.L + ou[k]; S9.L += lon[codes[k] >> 1];
      }
      /* tronçon qui porte l’abscisse « e » d’une suite ; E2 : abscisse le long de ce tronçon */
      function ici(q, e) { var o = suites[q], i2 = o.i; while (i2 < o.j && e > o.off[i2 + 1]) i2++; E2 = borne(e - o.off[i2], 0, lon[codes[i2] >> 1]); return i2; }
      function voieEn(q, e) { var i2 = ici(q, e); return ecartVoie(i2, E2); }
      /* le milieu de la voie à « e » mètres du début d’une suite : position, direction, écart à l’axe et sa variation */
      function surVoie(q, e, o, dl) {
        var v0 = voieEn(q, e), dp = (voieEn(q, e + 1) - voieEn(q, e - 1)) / 2, i2 = ici(q, e), s = point(codes[i2], E2), l = norme2(s.tx, s.tz), tx = s.tx / l, tz = s.tz / l, d = v0 + (dl ? deport(s, v0, dl) : 0), f = Math.max(0.2, 1 - s.courbure * d);
        o.x = s.x - tz * d; o.z = s.z + tx * d; o.y = s.y + d * s.devers; o.d = d; o.dp = dp; o.phi = Math.atan2(dp, f); o.devers = s.devers;
        o.tx = tx * f - tz * dp; o.tz = tz * f + tx * dp; l = norme2(o.tx, o.tz); o.tx /= l; o.tz /= l;
        return o;
      }
      /* se déporter de « dl » mètres pour ouvrir le virage, sans quitter le bitume */
      function deport(s, d, dl) { return dl < 0 ? Math.min(0, Math.max(dl, MARGE - s.lg - d)) : Math.max(0, Math.min(dl, s.ld - MARGE - d)); }

      /*
       * Raccords : là où deux tronçons ne se prolongent pas, on quitte sa voie un peu avant le nœud pour rejoindre l’autre, sans mordre les coins.
       * On cherche où quitter chaque voie pour tourner le plus rond possible, les quatre roues sur le bitume.
       */
      function chercher(q, w) {
        var A = suites[q], B = suites[w], but, m, cle, ea, eb, v2, ia, ib, o = { ea: 0, eb: 0, la: 0, lb: 0, note: -1, hors: 9, arc: null };
        /* les bouts du parcours se laissent manger presque en entier, un tronçon entre deux carrefours se partage */
        var ma = Math.min(24, (A.z - A.a) * (q ? 0.48 : 1) - (q ? 0 : 0.6)), mb = Math.min(24, (B.z - B.a) * (w < suites.length - 1 ? 0.48 : 1) - (w < suites.length - 1 ? 0 : 0.6));
        cle = codes[A.j] + ' ' + codes[B.i] + ' ' + Math.round(Math.max(0, ma) * 2) + ' ' + Math.round(Math.max(0, mb) * 2) + ' ' + Math.round((A.L - A.z) * 4) + ' ' + Math.round(B.a * 4);
        if (memoR[cle]) return memoR[cle];
        surVoie(q, A.z, LA); surVoie(w, B.a, LB);
        var tour = Math.abs(Math.atan2(LA.tx * LB.tz - LA.tz * LB.tx, LA.tx * LB.tx + LA.tz * LB.tz));
        but = tour > 0.5 ? 7.5 : 24;
        function essai(xa, xb, d1, d2) {
          if (xa < 0 || xb < 0 || xa > ma || xb > mb) return;
          v2 = note(q, w, xa, xb, but, o.note, d1, d2);
          if (v2 > o.note) { o.note = v2; o.ea = xa; o.eb = xb; o.la = d1; o.lb = d2; o.hors = horsN; }
        }
        function affine(h) { var xa = o.ea, xb = o.eb, i, j; for (i = -1; i < 2; i++) for (j = -1; j < 2; j++) if (i || j) essai(xa + i * h, xb + j * h, o.la, o.lb); }
        essai(borne(5, 0, Math.max(0, ma)), borne(5, 0, Math.max(0, mb)), 0, 0);
        if (o.note < but - 1.1 || o.hors) { for (ea = 0; ea <= 24; ea += 1.5) for (eb = 0; eb <= 24; eb += 1.5) essai(ea, eb, 0, 0); }
        /* rue étroite, angle vif : on ouvre le virage en se déportant avant, après, ou les deux, comme le ferait n’importe quel conducteur */
        if (o.note < 6.6 || o.hors) {
          for (ia = 0; ia < 4; ia++) for (ib = 0; ib < 4; ib++) if (ia + ib) for (ea = 0; ea <= 24; ea += 3) for (eb = 0; eb <= 24; eb += 3) essai(ea, eb, DEPORTS[ia], DEPORTS[ib]);
          affine(1.5); affine(0.75);
        }
        /* fourche trop aiguë pour une seule courbe : on s’écarte d’abord, puis on braque (arcs de cercle et droites) */
        if (o.note < 4.6) for (ia = 0; ia < 3; ia++) for (ib = 0; ib < 3; ib++) for (ea = 0; ea <= 16; ea += 4) for (eb = 0; eb <= 16; eb += 4) {
          if (ea > ma || eb > mb) continue;
          m = manoeuvre(q, w, ea, eb, o.note + 0.3, DEPORTS[ia], DEPORTS[ib]);
          if (m) { o.arc = m; o.note = m.note; o.ea = ea; o.eb = eb; o.la = DEPORTS[ia]; o.lb = DEPORTS[ib]; o.hors = m.hors; }
        }
        o.cote = Math.min(o.note, 7.5) - o.hors;
        return (memoR[cle] = o);
      }
      for (k = 0; k + 1 < suites.length; k++) {
        if (suites[k].saute) continue;
        var w1 = k + 1, o1 = chercher(k, w1), o2, o3;
        /* bout de rue de quelques mètres entre deux carrefours : une seule courbe vaut souvent mieux que deux */
        if (k + 2 < suites.length && suites[k + 1].L < 40) {
          suites[k + 1].a += o1.eb; o2 = chercher(k + 1, k + 2); suites[k + 1].a -= o1.eb; o3 = chercher(k, k + 2);
          if (o3.cote > Math.min(o1.cote, o2.cote) + 0.2 && !(o3.hors && enAnneau(codes[suites[k + 1].i]))) {      // jamais à travers l’îlot d’un giratoire
            o1 = o3; w1 = k + 2; suites[k + 1].saute = true;
          }
        }
        var SA = suites[k], SB = suites[w1];
        SA.vers = w1; SA.arc = o1.arc; SA.z -= o1.ea; SB.a += o1.eb;
        if (o1.la) deporter(k, SA.z, o1.la, -1);
        if (o1.lb) deporter(w1, SB.a, o1.lb, 1);
      }
      /* la voie s’écarte en douceur avant le virage (sens -1) et revient après (sens 1) */
      function deporter(q, e, dl, sens) {
        var o = suites[q], i2 = ici(q, e), j, f, l = Math.min(20, sens < 0 ? e - o.a : o.z - e), s = point(codes[i2], E2), n2 = deport(s, ecartVoie(i2, E2), dl), A, h;
        if (l < 1) return;
        for (i2 = o.i; i2 <= o.j; i2++) for (j = 0, A = VO[i2], h = pas[codes[i2] >> 1]; j < A.length; j++) {
          f = borne(1 - (sens < 0 ? e - j * h - o.off[i2] : j * h + o.off[i2] - e) / l, 0, 1); if (!f) continue;
          s = point(codes[i2], j * h); f = f * f * (3 - 2 * f);
          A[j] = s.lg + s.ld < 2 * MARGE ? A[j] : borne(A[j] + n2 * f, Math.min(A[j], MARGE - s.lg), Math.max(A[j], s.ld - MARGE));
        }
      }
      function roulable(x, y, z) { sol(x, z, y + 0.5, SN, null); return CLS < 2; }
      /* ce qui manque de bitume sous la voiture : 1 si son milieu en sort, 0,45 par côté */
      function manque(x, y, z, tx, tz) {
        routeSeule = true; var mur = contacts(x, z, y + 0.5, 1.45, MURS) ? contacts(x, z, y + 0.5, 1.2, MURS) ? 1.5 : 0.25 : 0; routeSeule = false;
        mur += (roulable(x, y, z) ? 0 : 1) + (roulable(x - tz * 0.95, y, z + tx * 0.95) ? 0 : 0.45) + (roulable(x + tz * 0.95, y, z - tx * 0.95) ? 0 : 0.45);
        return mur || (roulable(x - tz * 1.4, y, z + tx * 1.4) ? 0 : 0.12) + (roulable(x + tz * 1.4, y, z - tx * 1.4) ? 0 : 0.12);              // et de quoi ne rien frôler
      }
      function mod2(v) { v = v % (2 * Math.PI); return v < 0 ? v + 2 * Math.PI : v; }
      /* plus court chemin à rayon imposé entre deux points orientés (trois morceaux : arc, droite ou arc, arc) ; rend le meilleur au-dessus de « seuil » */
      function manoeuvre(q, w9, ea, eb, seuil, la2, lb2) {
        var s = surVoie(q, suites[q].z - ea, LA, la2), x0 = s.x, y0 = s.y, z0 = s.z, t0 = Math.atan2(s.tz, s.tx);
        s = surVoie(w9, suites[w9].a + eb, LB, lb2);
        var x1 = s.x, y1 = s.y, z1 = s.z, t1 = Math.atan2(s.tz, s.tx), D0 = norme2(x1 - x0, z1 - z0), ph = Math.atan2(z1 - z0, x1 - x0);
        var al = mod2(t0 - ph), be = mod2(t1 - ph), sa = Math.sin(al), sb = Math.sin(be), ca = Math.cos(al), cb = Math.cos(be), cab = Math.cos(al - be), best = null, r, w;
        for (r = 6; r >= 4.4; r -= 0.75) for (w = 0; w < 6; w++) {
          var d = D0 / r, t = 0, p = -1, v, g, ho = 0; q = 0;
          if (w === 0) { v = 2 + d * d - 2 * cab + 2 * d * (sa - sb); if (v < 0) continue; g = Math.atan2(cb - ca, d + sa - sb); t = mod2(g - al); p = Math.sqrt(v); q = mod2(be - g); }
          if (w === 1) { v = 2 + d * d - 2 * cab + 2 * d * (sb - sa); if (v < 0) continue; g = Math.atan2(ca - cb, d - sa + sb); t = mod2(al - g); p = Math.sqrt(v); q = mod2(g - be); }
          if (w === 2) { v = -2 + d * d + 2 * cab + 2 * d * (sa + sb); if (v < 0) continue; p = Math.sqrt(v); g = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p); t = mod2(g - al); q = mod2(g - be); }
          if (w === 3) { v = d * d - 2 + 2 * cab - 2 * d * (sa + sb); if (v < 0) continue; p = Math.sqrt(v); g = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p); t = mod2(al - g); q = mod2(be - g); }
          if (w === 4) { v = (6 - d * d + 2 * cab + 2 * d * (sa - sb)) / 8; if (Math.abs(v) > 1) continue; p = mod2(2 * Math.PI - Math.acos(v)); t = mod2(al - Math.atan2(ca - cb, d - sa + sb) + p / 2); q = mod2(al - be - t + p); }
          if (w === 5) { v = (6 - d * d + 2 * cab + 2 * d * (sb - sa)) / 8; if (Math.abs(v) > 1) continue; p = mod2(2 * Math.PI - Math.acos(v)); t = mod2(-al - Math.atan2(ca - cb, d + sa - sb) + p / 2); q = mod2(be - al - t + p); }
          var lg2 = (t + p + q) * r, no = r - 0.04 * (lg2 + ea + eb) + 0.25 * (la2 + lb2), j, pt;
          if (lg2 > 42 || no <= seuil) continue;
          var A = { x: x0, z: z0, t: t0, r: r, long: lg2, m: [[t * r, 'LRLRRL'.charAt(w) === 'L' ? 1 : -1], [p * r, w < 4 ? 0 : w === 4 ? 1 : -1], [q * r, 'LRRLRL'.charAt(w) === 'L' ? 1 : -1]] };
          pt = arcEn(A, lg2);
          if (norme2(pt.x - x1, pt.z - z1) > 0.05) continue;
          for (j = 1; j < 14 && no > seuil; j++) { pt = arcEn(A, lg2 * j / 14); g = manque(pt.x, y0 + (y1 - y0) * j / 14, pt.z, pt.tx, pt.tz); ho += g; no -= 1.2 * g; }
          if (no > seuil) { seuil = no; A.note = no; A.hors = ho; best = A; }
        }
        return best;
      }
      function arcEn(A, s) {
        var x2 = A.x, z2 = A.z, t = A.t, j, l, k2, co = 0;
        for (j = 0; j < 3; j++) {
          l = Math.min(s, A.m[j][0]); k2 = A.m[j][1] / A.r; if (l <= 0 && s > 0) continue;
          co = k2;
          if (k2) { x2 += (Math.sin(t + k2 * l) - Math.sin(t)) / k2; z2 += (Math.cos(t) - Math.cos(t + k2 * l)) / k2; t += k2 * l; }
          else { x2 += Math.cos(t) * l; z2 += Math.sin(t) * l; }
          s -= l; if (s <= 1e-9) break;
        }
        return { x: x2, z: z2, tx: Math.cos(t), tz: Math.sin(t), co: co };
      }
      /* note d’une courbe de liaison : son plus petit rayon (« but » suffit), moins un peu pour chaque mètre rogné, beaucoup si une roue quitte le bitume */
      var horsN = 0;
      function note(q, w9, ea, eb, but, seuil, la2, lb2) {
        var s = surVoie(q, suites[q].z - ea, LA, la2), y = s.y, C = courbeDe(s, null), m = 1e9, j, f, k2, d1, no;
        s = surVoie(w9, suites[w9].a + eb, LB, lb2); C = courbeDe(s, C); horsN = 0;
        if (C.ch < 0.3) return 0;
        for (j = 0; j <= 32; j++) {
          f = j / 32; courbeEn(C, f);
          d1 = Math.sqrt(C.dx * C.dx + C.dz * C.dz) || 1e-3;
          k2 = Math.abs(C.dx * C.ez - C.dz * C.ex) / (d1 * d1 * d1);
          m = Math.min(m, 1 / Math.max(k2, 1e-4));
        }
        no = Math.min(m, but) - (but > 10 ? 0.15 : 0.02) * (ea + eb) - (but > 10 ? 1.5 : 0.25) * (Math.abs(la2) + Math.abs(lb2));      // un angle doux ne vaut pas d’aller mordre sur la voie d’en face
        k2 = Math.max(10, Math.min(24, Math.round(C.ch / 1.5)));
        if (m > 2.5) for (j = 1; j < k2 && no > seuil; j++) {
          courbeEn(C, j / k2); d1 = norme2(C.dx, C.dz) || 1e-3;
          d1 = manque(C.x, y + (s.y - y) * j / k2, C.z, C.dx / d1, C.dz / d1);
          horsN += d1; no -= (but > 10 ? 3 : 1) * d1;
        }
        return no;
      }
      /* courbe de Bézier entre deux points orientés : proche d’un arc de cercle */
      function courbeDe(s, C) {
        if (!C) return { ax: s.x, az: s.z, ux: s.tx, uz: s.tz };
        C.bx = s.x; C.bz = s.z; C.vx = s.tx; C.vz = s.tz; C.ch = norme2(C.bx - C.ax, C.bz - C.az);
        var th = Math.abs(Math.atan2(C.ux * C.vz - C.uz * C.vx, C.ux * C.vx + C.uz * C.vz));
        C.m = Math.min(C.ch * (th < 0.05 ? 1 / 3 : 2 / 3 * Math.tan(th / 4) / Math.sin(th / 2)), C.ch * 0.7);
        return C;
      }
      function courbeEn(C, f) {
        var g = 1 - f, m = C.m, px = C.ax + C.ux * m, pz = C.az + C.uz * m, qx = C.bx - C.vx * m, qz = C.bz - C.vz * m;
        C.x = g * g * g * C.ax + 3 * g * g * f * px + 3 * g * f * f * qx + f * f * f * C.bx;
        C.z = g * g * g * C.az + 3 * g * g * f * pz + 3 * g * f * f * qz + f * f * f * C.bz;
        C.dx = 3 * (g * g * (px - C.ax) + 2 * g * f * (qx - px) + f * f * (C.bx - qx));
        C.dz = 3 * (g * g * (pz - C.az) + 2 * g * f * (qz - pz) + f * f * (C.bz - qz));
        C.ex = 6 * (g * (qx - 2 * px + C.ax) + f * (C.bx - 2 * qx + px));
        C.ez = 6 * (g * (qz - 2 * pz + C.az) + f * (C.bz - 2 * qz + pz));
      }
      function point(code, e) { t2 = code >> 1; lire(t2, (code & 1) ? lon[t2] - e : e, P1); if (code & 1) retourner(P1); return P1; }
      function metPoint(i2, e, dq) {
        var s = point(codes[i2], e), l = norme2(s.tx, s.tz), d = ecartVoie(i2, e);
        pousse(s.x, s.y, s.z, s.t, s.u, s.sens, s.tx / l, s.tz / l, s.courbure, dq, d, s.courbure / Math.max(0.3, 1 - s.courbure * d));
      }
      for (r0 = 0; r0 < suites.length; r0++) {
        var S1 = suites[r0], neuve = true;
        for (k = S1.i; k <= S1.j; k++) {
          c = codes[k]; t2 = c >> 1; a = Math.max(0, S1.a - S1.off[k]); z = Math.min(lon[t2], S1.z - S1.off[k]);
          bornes.push(long);
          if (!S1.saute && z - a > 0.01) {
            var h = pas[t2], e = a, prochain;
            if (neuve) { metPoint(k, a, 0); neuve = false; }
            prochain = (Math.floor(a / h + 1e-6) + 1) * h;
            while (prochain < z - 0.05) { metPoint(k, prochain, prochain - e); e = prochain; prochain += h; }
            if (z - e > 0.01) metPoint(k, z, z - e);
          }
          milieu.push(long);
        }
        if (!S1.saute && S1.vers >= 0) {
          var m0 = long; liaison(r0, S1.vers, bn[boutDe(codes[S1.j], 1)]);
          for (k = S1.i; k < suites[S1.vers].i; k++) if (milieu[k] === m0) milieu[k] = (m0 + long) / 2;
          for (k = r0 + 1; k < S1.vers; k++) suites[k].milieu = (m0 + long) / 2;
        }
        if (S1.saute) for (k = S1.i; k <= S1.j; k++) { milieu[k] = S1.milieu; bornes[k] = S1.milieu; }
      }
      /*
       * Dans un carrefour, c’est la voie qui est tracée (une courbe qui garde les quatre roues sur le bitume) ; l’axe rendu par « lire » en est
       * déduit, à l’écart que donne « voie » : les deux restent d’accord comme sur la route.
       */
      function liaison(q, w9, nd) {
        var A9 = suites[q], B9 = suites[w9], arc = A9.arc, i2 = ici(q, A9.z), s = point(codes[i2], E2), ay = s.y, pa2 = s.pente, ax = s.x, az2 = s.z, dva = s.devers, by, pb2, bx, bz, dvb;
        s = point(codes[ici(w9, B9.a)], E2); by = s.y; pb2 = s.pente; bx = s.x; bz = s.z; dvb = s.devers;
        surVoie(q, A9.z, LA); surVoie(w9, B9.a, LB);
        var C = courbeDe(LB, courbeDe(LA, null)), n2, j, f, f2, f3, h01, lx, lz, l, pts = [], tot = 0, longV, d, th, ys = [], co, cap, cap0;
        if (C.ch < 0.05) return;
        longV = arc ? arc.long : C.ch * 1.1;
        n2 = Math.max(6, Math.round(longV * 1.3));
        for (j = 0; j <= n2; j++) {
          f = j / n2; f2 = f * f; f3 = f2 * f; h01 = 3 * f2 - 2 * f3;
          if (arc) { var pt = arcEn(arc, longV * f); lx = pt.x; lz = pt.z; th = Math.atan2(pt.tz, pt.tx); }
          else { courbeEn(C, f); lx = C.x; lz = C.z; th = Math.atan2(C.dz, C.dx); }
          d = LA.d * (1 - h01) + LB.d * h01 + longV * ((f3 - 2 * f2 + f) * LA.dp + (f3 - f2) * LB.dp);
          l = th - LA.phi * (1 - h01) - LB.phi * h01;
          pts.push({ lx: lx, lz: lz, th: th, d: d, x: j === 0 ? ax : j === n2 ? bx : lx + Math.sin(l) * d, z: j === 0 ? az2 : j === n2 ? bz : lz - Math.cos(l) * d, dq: 0, q: 0 });
          if (j) { pts[j].dq = norme2(pts[j].x - pts[j - 1].x, pts[j].z - pts[j - 1].z); tot += pts[j].dq; pts[j].q = tot; }
        }
        /* altitude : le sol sous la voie, adouci ; à défaut, d’un bout à l’autre selon les deux pentes */
        for (j = 0; j <= n2; j++) {
          f = tot > 0 ? pts[j].q / tot : 0; f2 = f * f; f3 = f2 * f;
          l = ay + (by - ay) * (3 * f2 - 2 * f3) + tot * ((f3 - 2 * f2 + f) * pa2 + (f3 - f2) * pb2);
          if (j && j < n2) { d = pts[j].d * (dva + (dvb - dva) * f); if (roulable(pts[j].lx, l + d, pts[j].lz) && Math.abs(SN.y - d - l) < 0.7) l = SN.y - d; }
          ys.push(l);
        }
        for (f = 0; f < 4; f++) for (j = 1, l = ys[0]; j < n2; j++) { d = (l + 2 * ys[j] + ys[j + 1]) / 4; l = ys[j]; ys[j] = d; }
        cap0 = Math.atan2(DZ[DZ.length - 1], DX[DX.length - 1]);
        for (j = 1; j < n2; j++) {
          cap = Math.atan2(pts[j + 1].z - pts[j - 1].z, pts[j + 1].x - pts[j - 1].x);
          co = angle180((cap - cap0) * DEG) / DEG / Math.max(0.05, pts[j].dq); cap0 = cap;
          l = norme2(pts[j + 1].lx - pts[j - 1].lx, pts[j + 1].lz - pts[j - 1].lz) || 1;
          pousse(pts[j].x, ys[j], pts[j].z, -1 - nd, pts[j].q / (tot || 1), i2, Math.cos(cap), Math.sin(cap), co, pts[j].dq, pts[j].d, angle180((pts[j + 1].th - pts[j - 1].th) * DEG) / DEG / l);
        }
        /* le premier point du tronçon suivant viendra avec dq = 0 : on avance d’abord de la dernière longueur */
        long += pts[n2].dq;
      }
      var np = QX.length;
      Q = new Float64Array(Q);
      evenements();

      function retourner(s) {
        var v;
        s.tx = -s.tx; s.ty = -s.ty; s.tz = -s.tz; s.cap = s.cap >= 180 ? s.cap - 180 : s.cap + 180;
        s.courbure = -s.courbure; s.pente = -s.pente; s.devers = -s.devers; s.d = -s.d;
        v = s.lg; s.lg = s.ld; s.ld = v; v = s.ag; s.ag = s.ad; s.ad = v;
        v = s.bg; s.bg = s.bd; s.bd = v; v = s.hg; s.hg = s.hd; s.hd = v;
        s.sens = -s.sens;
        return s;
      }
      var der = 0;
      function rang(q, j) {
        var lo, hi, m;
        if (j >= 0 && j < np - 1 && Q[j] <= q) { for (m = 0; m < 6 && j < np - 2 && Q[j + 1] < q; m++) j++; if (j === np - 2 || Q[j + 1] >= q) return j; }
        lo = 0; hi = np - 1;
        while (hi - lo > 1) { m = (lo + hi) >> 1; if (Q[m] <= q) lo = m; else hi = m; }
        return lo;
      }
      var A1 = nouveau(), A2 = nouveau();
      function lireQ(q, s) {
        s = s || S0;
        q = borne(q, 0, long);
        var j = der = rang(q, der), g = j + 1, f, u;
        while (g < np - 1 && Q[g] - Q[j] < 1e-9) { j = g; g++; }
        f = Q[g] > Q[j] ? (q - Q[j]) / (Q[g] - Q[j]) : 0;
        if (QT[j] >= 0 && QT[j] === QT[g] && QS[j] === QS[g]) {
          u = QU[j] + (QU[g] - QU[j]) * f;
          lire(QT[j], u, s);
          s.d = 0;
          if (QS[j] < 0) retourner(s);
          s.q = q; s.dist = 0;
          return s;
        }
        /* dans un carrefour : courbe de liaison, largeurs mêlées des deux routes */
        var h = Q[g] - Q[j], f2 = f * f, f3 = f2 * f, h01 = 3 * f2 - 2 * f3, h10 = f3 - 2 * f2 + f, h11 = f3 - f2, a0 = j, b0 = g, l;
        while (a0 > 0 && QT[a0] < 0) a0--;
        while (b0 < np - 1 && QT[b0] < 0) b0++;
        lire(Math.max(0, QT[a0]), QU[a0], A1); if (QS[a0] < 0) retourner(A1);
        lire(Math.max(0, QT[b0]), QU[b0], A2); if (QS[b0] < 0) retourner(A2);
        u = Q[b0] > Q[a0] ? (q - Q[a0]) / (Q[b0] - Q[a0]) : 0;
        s.x = QX[j] + (QX[g] - QX[j]) * h01 + h * (h10 * DX[j] + h11 * DX[g]);
        s.z = QZ[j] + (QZ[g] - QZ[j]) * h01 + h * (h10 * DZ[j] + h11 * DZ[g]);
        s.y = QY[j] + (QY[g] - QY[j]) * f; s.pente = h ? (QY[g] - QY[j]) / h : 0;
        var tx = DX[j] + (DX[g] - DX[j]) * f, tz = DZ[j] + (DZ[g] - DZ[j]) * f;
        l = Math.sqrt(tx * tx + tz * tz) || 1; tx /= l; tz /= l;
        s.cap = Math.atan2(tx, -tz) * DEG; if (s.cap < 0) s.cap += 360;
        l = 1 / Math.sqrt(1 + s.pente * s.pente); s.tx = tx * l; s.tz = tz * l; s.ty = s.pente * l;
        s.courbure = K[j] + (K[g] - K[j]) * f;
        s.devers = A1.devers + (A2.devers - A1.devers) * u; s.lg = A1.lg + (A2.lg - A1.lg) * u; s.ld = A1.ld + (A2.ld - A1.ld) * u;
        s.ag = s.ad = 0; s.bg = s.bd = 0; s.hg = s.hd = 0; s.dr = A2.dr & VILLE;
        s.t = QT[b0]; s.u = QU[b0]; s.sens = QS[b0]; s.noeud = -1 - (QT[j] < 0 ? QT[j] : QT[g]); s.d = 0; s.dist = 0; s.q = q;
        return s;
      }
      /* projection : on avance dans la suite de points comme sur la route */
      var fq = 0, fj = 0, fd = 0;
      function calerQ(j, x, z, max) {
        var tour, da, db, sens = 0, f, dx, dz, g, l, h;
        for (tour = 0; tour < max; tour++) {
          da = (x - QX[j]) * DX[j] + (z - QZ[j]) * DZ[j];
          if (da < 0 && sens <= 0) { if (j > 0) { j--; sens = -1; continue; } da = 0; fq = 0; fj = 0; fd = -(x - QX[0]) * DZ[0] + (z - QZ[0]) * DX[0]; return true; }
          g = j + 1;
          db = (QX[g] - x) * DX[g] + (QZ[g] - z) * DZ[g];
          if (db < 0 && sens >= 0) { if (j < np - 2) { j++; sens = 1; continue; } fq = long; fj = j; fd = -(x - QX[g]) * DZ[g] + (z - QZ[g]) * DX[g]; return true; }
          if (da < 0) da = 0; if (db < 0) db = 0;
          f = da + db > 1e-9 ? da / (da + db) : 0; h = Q[g] - Q[j];
          var f2 = f * f, f3 = f2 * f, h01 = 3 * f2 - 2 * f3, h10 = f3 - 2 * f2 + f, h11 = f3 - f2;
          dx = DX[j] + (DX[g] - DX[j]) * f; dz = DZ[j] + (DZ[g] - DZ[j]) * f; l = Math.sqrt(dx * dx + dz * dz) || 1;
          fd = ((z - QZ[j] - (QZ[g] - QZ[j]) * h01 - h * (h10 * DZ[j] + h11 * DZ[g])) * dx - (x - QX[j] - (QX[g] - QX[j]) * h01 - h * (h10 * DX[j] + h11 * DX[g])) * dz) / l;
          fj = j; fq = Q[j] + h * f;
          return true;
        }
        return false;
      }
      function procheQ(x, z, y, s, k2) {
        var j = k2 && k2.j >= 0 ? k2.j : -1, i2, e, m = 1e18, m0 = 1e18, b2 = 0, b0 = 0, dx, dz, dy, vers = j >= 0 && j < np ? Q[j] : k2 && k2.vers >= 0 ? k2.vers : -1;
        s = s || S0;
        if (j < 0 || j >= np - 1 || !calerQ(j, x, z, 40) || Math.abs(fd) > 25) {
          for (i2 = 0; i2 < np - 1; i2 += 3) {
            dx = QX[i2] - x; dz = QZ[i2] - z; dy = y === undefined || y === null ? 0 : (QY[i2] - y) * 2; e = dx * dx + dz * dz + dy * dy;
            if (vers >= 0) { dy = (Q[i2] - vers) * 0.02; e += dy * dy; }      // une boucle passe deux fois au même endroit
            if (e < m) { m = e; b2 = i2; }
            if (Q[i2] < 60 && e < m0) { m0 = e; b0 = i2; }
          }
          if (vers < 0 && Q[b2] > long - 60 && m0 < m + 64) b2 = b0;             // là où la boucle se referme, sans mémoire, on est au départ
          calerQ(b2, x, z, 40);
        }
        if (k2) k2.j = fj;
        var d = fd, q = fq;
        lireQ(q, s);
        s.d = d; s.q = q; s.dist = Math.sqrt((x - s.x) * (x - s.x) + (z - s.z) * (z - s.z));
        return s;
      }
      /* hors des carrefours, la voie qui se déporte tourne un peu plus, ou un peu moins, que la route */
      (function () {
        var j, a, b2, h;
        for (j = 1; j < np - 1; j++) {
          if (QT[j] < 0 || Q[j] < 6 || Q[j] > long - 6) continue;
          a = rang(Q[j] - 6, j); b2 = rang(Q[j] + 6, j); h = QV[j];
          if (QT[a] < 0 || QT[Math.min(np - 1, b2 + 1)] < 0) continue;
          KV[j] += (ecartEn(b2, Q[j] + 6) - 2 * h + ecartEn(a, Q[j] - 6)) / 36;
        }
        function ecartEn(g, q) { var l = Q[g + 1] - Q[g]; return l > 0 ? QV[g] + (QV[g + 1] - QV[g]) * borne((q - Q[g]) / l, 0, 1) : QV[g]; }
      })();
      /* la courbe qui décide de la vitesse : elle compte davantage là où la rue est juste, et quand on tourne court d’un côté aussitôt après l’autre — la main n’a pas le temps de suivre */
      var KL = (function () {
        var l = new Float32Array(np), s = nouveau(), j, i2, k, f;
        for (j = 0; j < np; j++) {
          k = l[j] = Math.abs(KV[j]); if (k < 0.04) continue;
          lireQ(Q[j], s); l[j] = k * (1 + 0.9 * borne((4.6 - s.lg - s.ld) / 1.2, 0, 1));
          for (i2 = j - 1; i2 >= 0 && Q[j] - Q[i2] < 12; i2--) if (KV[i2] * KV[j] < -0.0025) { f = borne((Math.sqrt(-KV[i2] * KV[j]) - 0.05) / 0.06, 0, 1); l[j] = Math.max(l[j], k * (1 + 1.6 * f * f * (3 - 2 * f))); break; }
        }
        return l;
      })();
      /* deux virages qui s’opposent à moins de quatre mètres l’un de l’autre (un carrefour en baïonnette) : le temps de retourner le volant, la voiture est déjà sur le trottoir d’en face.
         Vitesse au carré à ne pas dépasser là ; 0 : rien */
      var VB = new Float32Array(np);
      (function () {
        var j, g, m, s2;
        for (j = 0; j < np - 1; j++) for (g = j + 1; g < np && Q[g] - Q[j] <= 4; g++) {
          s2 = Math.abs(KV[j]) + Math.abs(KV[g]); if (KV[j] * KV[g] >= 0 || s2 < 0.15) continue;
          for (m = j; m <= g; m++) if (!VB[m] || VB[m] > 4 / s2) VB[m] = 4 / s2;
        }
      })();
      function limite(q) { var j = der = rang(borne(q, 0, long), der); while (j < np - 1 && QT[j] < 0) j++; return (QT[j] < 0 ? 30 : R.vm[QT[j]]) / 3.6; }
      function conseil(q, adherence, confort, frein, volant) {        // volant : on compte aussi le temps de le retourner d’un virage à l’autre
        var j = rang(borne(q, 0, long), der), fin = q + 200, f2 = 2 * (frein || 3.5), a2 = G * (adherence === undefined ? 1 : adherence) * (confort === undefined ? 0.4 : confort), m = 1e9, v, c2, e;
        der = j;
        for (; j < np && Q[j] <= fin; j++) {
          c2 = KL[j];
          if (volant && VB[j] && a2 > VB[j] * c2) c2 = a2 / VB[j];
          if (c2 < 0.0008) continue;
          e = Q[j] - q; if (e < 0) e = 0;
          v = a2 / c2 + f2 * e;
          if (v < m) m = v;
        }
        return Math.min(Math.sqrt(m), 90);
      }
      function evenements() {
        var i2, j, e, ang, deb2, min, g, n2, nb3, cap, ds;
        /* virages serrés */
        i2 = 0;
        while (i2 < np - 1) {
          if (Math.abs(K[i2]) < 0.015) { i2++; continue; }
          deb2 = i2; ang = 0; min = 0; g = K[i2] < 0 ? -1 : 1;
          while (i2 < np - 1 && K[i2] * g > 0.012) { ang += K[i2] * (Q[i2 + 1] - Q[i2]); min = Math.max(min, K[i2] * g); i2++; }
          if (i2 === deb2) i2++;
          if (Math.abs(ang) > 2 && min > 0.035) evs.push({ q: Q[deb2], genre: g > 0 ? 'epingle-d' : 'epingle-g', sortie: 0, rue: '' });
        }
        /* carrefours et giratoires */
        for (j = 0; j + 1 < codes.length; j++) {
          n2 = finCode(codes[j]);
          var anneau = R.ng[n2] === 2 && enAnneau(codes[j + 1]) && !enAnneau(codes[j]);
          if (anneau) {
            nb3 = 0; i2 = j + 1;
            while (i2 < codes.length && enAnneau(codes[i2])) { nb3 += sortiesUtiles(finCode(codes[i2]), codes[i2], true); i2++; }
            evs.push({ q: milieu[j], genre: 'giratoire', sortie: Math.max(1, nb3), rue: i2 < codes.length ? index.rues[R.ru[codes[i2] >> 1]] || '' : '' });
            continue;
          }
          if (enAnneau(codes[j]) || enAnneau(codes[j + 1])) continue;
          ds = sortiesUtiles(n2, codes[j], false);
          if (ds < 2 && !racc[j]) continue;
          cap = angle180(capCode(codes[j + 1], 0) - capCode(codes[j], 1));
          if (Math.abs(cap) > 35) evs.push({ q: milieu[j], genre: cap > 0 ? 'droite' : 'gauche', sortie: 0, rue: index.rues[R.ru[codes[j + 1] >> 1]] || '' });
          else if (ds > 1 && R.ru[codes[j + 1] >> 1] !== R.ru[codes[j] >> 1]) evs.push({ q: milieu[j], genre: 'tout-droit', sortie: 0, rue: index.rues[R.ru[codes[j + 1] >> 1]] || '' });
        }
        /* tunnels */
        for (i2 = 1; i2 < np; i2++) {
          e = QT[i2] >= 0 && R.dr[deb[QT[i2]] + Math.min(R.nb[QT[i2]] - 1, Math.round(QU[i2] / pas[QT[i2]]))] & TUNNEL;
          j = QT[i2 - 1] >= 0 && R.dr[deb[QT[i2 - 1]] + Math.min(R.nb[QT[i2 - 1]] - 1, Math.round(QU[i2 - 1] / pas[QT[i2 - 1]]))] & TUNNEL;
          if (e && !j && index.tunnels[R.tu[QT[i2]] - 1] && index.tunnels[R.tu[QT[i2]] - 1].long > 45) evs.push({ q: Q[i2], genre: 'tunnel', sortie: 0, rue: '' });
        }
        evs.push({ q: long, genre: 'arrivee', sortie: 0, rue: '' });
        evs.sort(function (p, q) { return p.q - q.q; });
      }
      function enAnneau(code) { return R.ng[R.na[code >> 1]] === 2 && R.ng[R.nz[code >> 1]] === 2 && lon[code >> 1] < 120 && permis(code) && !permis(code ^ 1); }
      function sortiesUtiles(nd, code, anneau) {
        var j, c2, m = 0;
        for (j = bdeb[nd]; j < bdeb[nd + 1]; j++) {
          c2 = bouts[j];
          if ((c2 >> 1) === (code >> 1) || !permis(c2)) continue;
          if (anneau ? !enAnneau(c2) : R.cl[c2 >> 1] < 2) m++;
        }
        return m;
      }
      var A0 = { distance: 0, genre: 'arrivee', sortie: 0, rue: '' };
      function annonce(q) {
        var j = 0;
        while (j < evs.length - 1 && evs[j].q < q - 2) j++;
        A0.distance = Math.max(0, evs[j].q - q); A0.genre = evs[j].genre; A0.sortie = evs[j].sortie; A0.rue = evs[j].rue;
        return A0;
      }
      var V1 = { d: 0, largeur: 0, biais: 0, courbure: 0 };
      /* voie(q, rang) → d (écart à l’axe), largeur ; pour la voie de droite, aussi biais (dont d change par mètre) et courbure de sa propre trajectoire */
      function voieQ(q, rg) {
        var s = lireQ(q, A3), t3 = Math.max(0, s.t), j = der, g = j + 1, f;
        calculVoie(s.sens < 0 ? R.vi[t3] : R.vd[t3], s.sens < 0 ? R.vd[t3] : R.vi[t3], s.lg, s.ld, s.sens < 0 ? 0 : s.dr, 1, rg || 0, V1);
        V1.biais = 0; V1.courbure = s.courbure;
        if (!rg) {
          while (g < np - 1 && Q[g] - Q[j] < 1e-9) { j = g; g++; }
          f = Q[g] > Q[j] ? borne((q - Q[j]) / (Q[g] - Q[j]), 0, 1) : 0;
          V1.d = QV[j] + (QV[g] - QV[j]) * f; V1.courbure = KV[j] + (KV[g] - KV[j]) * f;
          V1.biais = Q[g] - Q[j] > 0.2 ? (QV[g] - QV[j]) / (Q[g] - Q[j]) : 0;
        }
        return V1;
      }
      var A3 = nouveau();
      return { long: long, codes: codes, bornes: bornes, lire: lireQ, proche: procheQ, voie: voieQ, limite: limite, conseil: conseil, annonce: annonce, evenements: evs, points: np };
    }

    /* ---------- itinéraire nommé : abscisses mesurées sur l’aller, même au retour ---------- */
    var itin = {};
    (index.itineraires || []).forEach(function (o) { itin[o.id] = o; });
    function longDe(codes) { var L = 0, k; for (k = 0; k < codes.length; k++) L += lon[codes[k] >> 1]; return L; }
    function coupe(codes, a, z) {
      var e = 0, k, L, out = [], uA = 0, uB = 0;
      for (k = 0; k < codes.length; k++) {
        L = lon[codes[k] >> 1];
        if (e + L > a + 0.5 && e < z - 0.5) {
          if (!out.length) uA = Math.max(0, a - e);
          out.push(codes[k]); uB = Math.min(L, z - e);
        }
        e += L;
      }
      if (!out.length) return null;
      if (out[0] & 1) uA = lon[out[0] >> 1] - uA;
      k = out[out.length - 1];
      if (k & 1) uB = lon[k >> 1] - uB;
      return parcours(out, uA, uB);
    }
    function itineraire(id, uDebut, uFin, sens) {
      var o = itin[id], codes, L, a, z, aller;
      if (!o) return null;
      codes = o.troncons; L = longDe(codes);
      a = uDebut === undefined || uDebut === null ? 0 : uDebut; z = uFin === undefined || uFin === null ? L : uFin;
      if (a > z) { L = a; a = z; z = L; if (sens === undefined) sens = -1; }
      if (!(sens < 0)) return coupe(codes, a, z);
      var ret = o.retour || (o.sens === 1 ? null : codes.map(function (c) { return c ^ 1; }).reverse());
      if (!ret) return null;
      /* les deux bouts de l’aller, projetés sur le chemin du retour */
      aller = coupe(codes, a, z);
      var tout = coupe(ret, 0, longDe(ret)), s = nouveau(), q1, q2;
      if (!aller || !tout) return null;
      L = longDe(codes);
      aller.lire(aller.long, s); q1 = tout.proche(s.x, s.z, s.y, s, { vers: (1 - z / L) * tout.long }).q;
      aller.lire(0, s); q2 = tout.proche(s.x, s.z, s.y, s, { vers: (1 - a / L) * tout.long }).q;
      return q2 > q1 ? coupe(ret, q1, q2) : null;
    }

    /* ---------- plus court chemin, sens uniques respectés ---------- */
    function repere(o) {
      if (typeof o === 'string') o = lieu(o);
      if (!o) return null;
      if (o.t === undefined || o.t === null || o.t < 0) { var s = proche(o.x, o.z, o.y, nouveau(), null); if (!s) return null; return { t: s.t, u: s.u }; }
      return o;
    }
    /* opt.par : lieux à traverser dans l’ordre, sans demi-tour sur place (une boucle part et revient au même endroit) */
    function chemin(de, vers, opt) {
      var L = [repere(de)].concat(((opt && opt.par) || []).map(repere), [repere(vers)]), e = [], k, m, o, codes;
      for (k = 0; k < L.length; k++) if (!L[k]) return null;
      for (k = 0; k + 1 < L.length; k++) {
        o = trajet(L[k], L[k + 1], opt);
        if (!o && k) {                                             // arrivé là dans le sens qui ne mène nulle part : on y revient par l’autre
          L[k].sens = -L[k].sens; m = trajet(L[k - 1], L[k], opt); o = m && trajet(L[k], L[k + 1], opt);
          if (o) e[k - 1] = m;
        }
        if (!o) return null;
        e.push(o);
        if (k + 2 < L.length) { m = o.codes[o.codes.length - 1]; L[k + 1] = { t: m >> 1, u: o.u, sens: (m & 1) ? -1 : 1 }; }
      }
      codes = e[0].codes;
      for (k = 1; k < e.length; k++) codes = codes.concat(e[k].codes.slice(1));
      return parcours(codes, e[0].a, e[e.length - 1].u);
    }
    function trajet(a, z, opt) {
      opt = opt || {};
      var classes = opt.classes || 'AB', evite = {}, k;
      (opt.eviter || []).forEach(function (v) { evite[v] = 1; });
      var D = new Float64Array(NT * 2), prec = new Int32Array(NT * 2), fait = new Uint8Array(NT * 2), tas = [], mieux = 1e18;
      var finC = -1, finP = -1, finU = z.u;                      // dernier code du chemin, celui qui le précède, où l’on s’arrête
      /* un lieu posé sur un carrefour : on y arrive, et l’on en part, par n’importe quelle rue */
      var la = coin(z), ici = coin(a);
      function coin(o) { return o.sens ? -1 : o.u < 8 ? finCode(o.t * 2 + 1) : o.u > lon[o.t] - 8 ? finCode(o.t * 2) : -1; }
      for (k = 0; k < NT * 2; k++) { D[k] = 1e18; prec[k] = -1; }
      function ok(code) {
        var t2 = code >> 1;
        if (!permis(code)) return false;
        if (t2 === z.t) return true;
        return (t2 === a.t || classes.indexOf('ABC'.charAt(R.cl[t2])) >= 0) && !evite[t2] && !(R.nu[t2] < index.numeros.length && evite[index.numeros[R.nu[t2]]]);
      }
      function met2(code, v) {
        tas.push([v, code]);
        var i2 = tas.length - 1, p;
        while (i2 > 0) { p = (i2 - 1) >> 1; if (tas[p][0] <= tas[i2][0]) break; var w = tas[p]; tas[p] = tas[i2]; tas[i2] = w; i2 = p; }
      }
      function tire() {
        var h = tas[0], f = tas.pop(), i2 = 0, g, w;
        if (tas.length) {
          tas[0] = f;
          for (;;) { g = 2 * i2 + 1; if (g >= tas.length) break; if (g + 1 < tas.length && tas[g + 1][0] < tas[g][0]) g++; if (tas[i2][0] <= tas[g][0]) break; w = tas[g]; tas[g] = tas[i2]; tas[i2] = w; i2 = g; }
        }
        return h;
      }
      function sensOk(o, code) { return !o.sens || (o.sens < 0) === ((code & 1) === 1); }
      /* D = coût pour arriver au BOUT du code ; le départ est au milieu d’un tronçon */
      for (k = 0; k < 2; k++) {
        var c = a.t * 2 + k, reste = k ? a.u : lon[a.t] - a.u, v;
        if (!permis(c) || !sensOk(a, c)) continue;
        if (a.t === z.t && sensOk(z, c) && (k ? z.u <= a.u : z.u >= a.u)) { v = Math.abs(z.u - a.u); if (v < mieux) { mieux = v; finC = c; finP = -1; } }
        D[c] = reste; met2(c, reste);
      }
      if (ici >= 0) for (k = bdeb[ici]; k < bdeb[ici + 1]; k++) {
        c = bouts[k];
        if (c >> 1 === a.t || !ok(c)) continue;
        if (c >> 1 === z.t && sensOk(z, c)) { v = (c & 1) ? lon[z.t] - z.u : z.u; if (v < mieux) { mieux = v; finC = c; finP = -1; finU = z.u; } }
        D[c] = lon[c >> 1]; met2(c, D[c]);
      }
      while (tas.length) {
        var h = tire(), code = h[1], nd, j, s, t2;
        if (h[0] >= mieux) break;
        if (fait[code]) continue;
        fait[code] = 1;
        nd = finCode(code);
        if (nd === la && code >> 1 !== z.t && h[0] < mieux) { mieux = h[0]; finC = code; finP = prec[code]; finU = (code & 1) ? 0 : lon[code >> 1]; break; }
        for (j = bdeb[nd]; j < bdeb[nd + 1]; j++) {
          s = bouts[j]; t2 = s >> 1;
          if (t2 === code >> 1 || !ok(s)) continue;
          /* demi-tour sur place interdit */
          if (R.ng[nd] !== 2 && Math.abs(angle180(capCode(s, 0) - capCode(code, 1))) > 165) continue;
          if (t2 === z.t && sensOk(z, s)) { v = h[0] + ((s & 1) ? lon[t2] - z.u : z.u); if (v < mieux) { mieux = v; finC = s; finP = code; } }
          v = h[0] + lon[t2] * (R.cl[t2] === 2 ? 3 : 1);
          if (v < D[s]) { prec[s] = code; D[s] = v; met2(s, v); }
        }
      }
      if (finC < 0) return null;
      var suite = [finC];
      for (k = finP; k >= 0; k = prec[k]) suite.push(k);
      suite.reverse(); k = suite[0];
      return { codes: suite, a: k >> 1 === a.t ? a.u : (k & 1) ? lon[k >> 1] : 0, u: finU };
    }

    /* ================================================================== lieux, secteurs, bilan */
    var lieux = {};
    (index.lieux || []).forEach(function (o) { lieux[o.id] = o; });
    function lieu(id) { return lieux[id] || null; }
    function secteurs(x, z, rayon, liste) {
      var m = 0, a, c, cle, ox, oz, dx, dz;
      for (c = Math.floor((z - rayon - z0) / SEC); c <= Math.floor((z + rayon - z0) / SEC); c++) for (a = Math.floor((x - rayon - x0) / SEC); a <= Math.floor((x + rayon - x0) / SEC); a++) {
        cle = a + '_' + c;
        if (!index.secteurs || !index.secteurs[cle]) continue;
        ox = x0 + a * SEC; oz = z0 + c * SEC; dx = x - borne(x, ox, ox + SEC); dz = z - borne(z, oz, oz + SEC);
        if (dx * dx + dz * dz <= rayon * rayon) liste[m++] = cle;
      }
      liste.length = m;
      return m;
    }
    function stats() {
      var o = 0, k, c, n2 = 0;
      for (k in R) if (R[k] && R[k].byteLength) o += R[k].byteLength;
      o += NP * (3 * 8 + 8 * 4) + nbl * 4 + gdeb.byteLength;
      for (c in poses) { n2++; ['S', 'B', 'seg'].forEach(function (q) { var P = poses[c][q]; for (k in P) if (P[k] && P[k].byteLength && !(q === 'seg' && k === 'ot')) o += P[k].byteLength; }); }
      return { points: NP, troncons: NT, noeuds: NN, secteurs: n2, octets: o };
    }

    r.poser = poser; r.bati = bati; r.retirer = retirer; r.pose = function (cle) { return !!poses[cle]; };
    r.lire = lire; r.proche = proche; r.sol = sol; r.contacts = contacts; r.terrain = terrain;
    r.renverser = function (id) { tombes[id] = true; }; r.relever = function (id) { if (id) delete tombes[id]; else tombes = {}; }; r.renverse = function (id) { return !!tombes[id]; };
    r.troncon = troncon; r.noeud = noeud; r.carrefour = carrefour; r.voie = voie; r.sorties = sorties; r.permis = permis; r.fin = finCode; r.vivant = vivant; r.fermees = fermees;
    r.itineraire = itineraire; r.chemin = chemin; r.parcours = parcours; r.lieu = lieu; r.secteurs = secteurs; r.stats = stats;
    r.nouveau = nouveau; r.index = index; r.reseau = R;
    r.brut = { debut: deb, pas: pas, x: X, y: Y, z: Z, tx: TX, tz: TZ, pente: PE, courbure: CO, suite: AUTRE };
    return r;
  }

  GG.sim.route = { creer: creer, trottoir: trottoir, BORDS: BORDS, HAUTEURS: HAUT, SOLS: SOLS, BORDURE: BORDURE };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.route;
})(typeof self !== 'undefined' ? self : globalThis);
