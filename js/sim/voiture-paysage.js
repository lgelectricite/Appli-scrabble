/*
 * Corniche — ce que l’on voit du volant, de deux mètres du pare-chocs à 1,5 km : sol fin, chaussée, bords, tunnels, ponts.
 *
 *   GG.sim.paysage.creer({ THREE, renderer, scene, monde, route: r, matieres, image(chemin) → Promise, qualite }) → Promise<p>
 *     matieres : le « mx » de GG.sim.matieres.creer (partagé avec les autres pièces) ; absent, le paysage crée le sien (p.matieres)
 *
 *   p.poser('c_r', paquetS, paquetB) ; p.retirer('c_r')        APRÈS r.poser : p lit le relief et les bâtiments dans r ; paquetB sert aux lampadaires et aux portails
 *   p.maj(dt, camera, sujet, vitesse)                              après m.maj ; sujet = {x, y, z}
 *   p.preparer(x, z, y) → Promise                                  tout est net autour du point (rideau de chargement)
 *   p.meteo({ pluie, mouille, flaques }) ; p.phares([…])          voir GG.sim.matieres
 *   p.tunnel(x, y, z) → 0..1 ; p.exposition(dt) → facteur d’œil ; p.trace(x, y, z, dx, dz, largeur, force) ; p.effacerTraces()
 *   p.brouillard({ visibilite, dessus, epaisseur } | null)          nappe de la Grande Corniche : visibilité en m au-dessus de l’altitude « dessus »
 *   p.aire({ x, z, y, cap, long, large, sol: 'enrobe'|'beton', places: [{ x, z, cap, long, large }], hauteur(x, z)? })   place ou quai revêtu, avec ses places peintes ;
 *                                                                   à appeler AVANT p.preparer : rien n’y pousse
 *   p.fermeture([{ t, u }] | null) ; p.hauteur(x, z) → altitude (à donner à m.hauteur) ; p.stats() ; p.detruire()
 *
 *   GG.sim.paysage.retailler(donnees, { relief32, index, route, secteurs }) → copie des données du décor, prête pour GG.sim.monde (cahier §3.1)
 *   GG.sim.paysage.mailleur(r, options), .relever(…), .Tas, .Brouillon     le calcul pur, testable dans Node
 *
 * Comment c’est fait
 *   La géométrie (rubans, murs, talus, voûtes) est calculée ici, par morceaux de 32 m près de la voiture et de 128 m au loin, dans UNE réserve
 *   de sommets et d’indices ; chaque matière dessine tous ses morceaux visibles en un seul appel (dessin multiple). Les niveaux de détail d’un morceau
 *   partagent ses sommets : seule la liste d’indices change. Aucun morceau n’est bâti dans plus de quelques millisecondes.
 *   Le sol fin (maille de 2 m) reste dans des textures : la carte graphique le lit elle-même, sans jamais recevoir de triangles.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var TUNNEL = 1, PONT = 2, VILLE = 4, ECLAIRAGE = 8, PARKING = 128, BORDURE = 0.12, CEL = 16;
  /* matières des murs et du reste (nuanceurs) */
  var Z_CHAUSSEE = 0, Z_CARREFOUR = 1, Z_ACCOTEMENT = 2, Z_BORDURE = 3, Z_TROTTOIR = 4, Z_PEINTURE = 6;
  var Z_SECHE = 10, Z_MOELLON = 11, Z_TAILLEE = 12, Z_CREPI = 13, Z_ROCHE = 14, Z_GALVA = 15, Z_PEINT = 16, Z_BETON = 17, Z_HAIE = 18, Z_GRILLE = 19, Z_VOUTE = 20, Z_BOIS = 21, Z_TUILE = 22, Z_BALUSTRE = 23;
  var Z_TALUS = 30;
  var ROUTE = 0, MURS = 1, SOL = 2;                             // trois matières, donc trois appels de dessin

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  /* entre deux tranches de calcul : js/sim/charge.js, à défaut (essais) une minuterie */
  function ceder(f) { var c = GG.sim.charge; if (c && c.ceder) c.ceder(f); else setTimeout(f, 0); }
  function lisse(a, b, v) { v = (v - a) / (b - a); v = v < 0 ? 0 : v > 1 ? 1 : v; return v * v * (3 - 2 * v); }
  function hache(a, b, c) {                                     // 0..1, toujours le même pour les mêmes entiers
    var h = (Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1274126177)) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1103515245) >>> 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }
  function bruit2(x, y, g) {
    var i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j;
    a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
    return (hache(i, j, g) * (1 - a) + hache(i + 1, j, g) * a) * (1 - b) + (hache(i, j + 1, g) * (1 - a) + hache(i + 1, j + 1, g) * a) * b;
  }

  /* ================================================================== 1. la réserve de sommets et d’indices */
  function Tas(taille) {                                        // premier trou assez grand ; les trous voisins se recollent
    var trous = [[0, taille]], pris = 0;
    return {
      prendre: function (n) {
        for (var i = 0; i < trous.length; i++) {
          var t = trous[i];
          if (t[1] < n) continue;
          var a = t[0]; t[0] += n; t[1] -= n; pris += n;
          if (!t[1]) trous.splice(i, 1);
          return a;
        }
        return -1;
      },
      rendre: function (a, n) {
        var i = 0;
        if (!n) return;
        pris -= n;
        while (i < trous.length && trous[i][0] < a) i++;
        if (i > 0 && trous[i - 1][0] + trous[i - 1][1] === a) {
          trous[i - 1][1] += n;
          if (i < trous.length && a + n === trous[i][0]) { trous[i - 1][1] += trous[i][1]; trous.splice(i, 1); }
        } else if (i < trous.length && a + n === trous[i][0]) { trous[i][0] = a; trous[i][1] += n; }
        else trous.splice(i, 0, [a, n]);
      },
      pris: function () { return pris; }, trous: function () { return trous.length; }
    };
  }

  /* brouillon où l’on écrit un morceau avant de le ranger dans la réserve */
  function Brouillon(cap) {
    var g, l, E = { cap: cap, n: 0, P: new Float32Array(cap * 4), Q: new Int16Array(cap * 4), N: new Int8Array(cap * 4), A: new Uint8Array(cap * 4), B: new Uint8Array(cap * 4), I: [], nI: new Int32Array(9), x0: 0, z0: 0,
      a0: 0, a1: 0, a2: 0, a3: 0, b0: 255, b1: 0, b2: 0, b3: 0, deborde: false };
    for (g = 0; g < 3; g++) for (l = 0; l < 3; l++) E.I.push(new Uint16Array(cap * 3));
    return E;
  }
  function vider(E) { E.n = 0; E.nI.fill(0); E.deborde = false; E.a0 = E.a1 = E.a2 = E.a3 = 0; E.b0 = 255; E.b1 = E.b2 = E.b3 = 0; E.nL = 0; }
  function som(E, x, y, z, nx, ny, nz, zone, u, v, w) {
    var i = E.n, o = i * 4, a, c, k, lx = x - E.x0, lz = z - E.z0;
    if (i >= E.cap) { E.deborde = true; return 0; }
    E.n++;
    a = Math.floor(lx / CEL); c = Math.floor(lz / CEL);
    E.P[o] = lx - a * CEL; E.P[o + 1] = y; E.P[o + 2] = lz - c * CEL; E.P[o + 3] = u;
    E.Q[o] = a; E.Q[o + 1] = c; E.Q[o + 2] = borne(Math.round(v * 512), -32767, 32767); E.Q[o + 3] = borne(Math.round(w * 512), -32767, 32767);
    k = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1; k = 127 / k;
    E.N[o] = Math.round(nx * k); E.N[o + 1] = Math.round(ny * k); E.N[o + 2] = Math.round(nz * k); E.N[o + 3] = zone;
    E.A[o] = E.a0; E.A[o + 1] = E.a1; E.A[o + 2] = E.a2; E.A[o + 3] = E.a3;
    E.B[o] = E.b0; E.B[o + 1] = E.nL ? eclat(E, x, y, z, nx / 127 * k, ny / 127 * k, nz / 127 * k) : E.b1; E.B[o + 2] = E.b2; E.B[o + 3] = E.b3;
    return i;
  }
  /* lumière des lampadaires voisins, notée dans le sommet : 0..255 = 0..2 fois l’éclairement au pied d’un mât */
  function eclat(E, x, y, z, nx, ny, nz) {
    var i, s = 0, dx, dy, dz, d2, L = E.L;
    for (i = 0; i < E.nL; i++) {
      dx = L[i * 4] - x; dy = L[i * 4 + 1] - y; dz = L[i * 4 + 2] - z; d2 = dx * dx + dy * dy + dz * dz;
      if (dy < 0.3 || d2 > 1600) continue;
      s += L[i * 4 + 3] * Math.max(0.12, (nx * dx + ny * dy + nz * dz) / Math.sqrt(d2)) * 49 / (d2 + 4) * dy / Math.sqrt(d2);
    }
    return Math.min(255, Math.round(s * 127));
  }
  function tri(E, g, l, a, b, c) {
    var k = g * 3 + l, I = E.I[k], n = E.nI[k];
    if (n + 3 > I.length) { E.deborde = true; return; }
    I[n] = a; I[n + 1] = b; I[n + 2] = c; E.nI[k] = n + 3;
  }

  /* ================================================================== 2. ce que l’on calcule une fois sur tout le réseau */
  var SALLE = 5.7;                                               // m : hauteur d’une salle souterraine, au moins
  /*
   * Les couverts, retouchés une fois pour toutes avant tout dessin : le relevé les donne tronçon par tronçon, sans regarder les embranchements.
   *   - deux galeries se rejoignent : l’embranchement est couvert lui aussi, et le départ des autres rues avec lui. Une seule bouche s’ouvre à l’air libre, au lieu de deux têtes de tunnel l’une dans l’autre ;
   *   - une bouche dont le mur se dresserait sur une autre chaussée recule de quelques mètres.
   * La route, les chocs, le son et les annonces lisent les mêmes points (R.dr, R.bg, R.bd, R.tu).
   * Rend { sous: les carrefours souterrains, haut: leur hauteur, salle: hauteur sous dalle de chaque intervalle, 0 sous une voûte ordinaire,
   *        autour: les intervalles à moins de 45 m de chaque carrefour souterrain (point, tronçon, …), pres: ceux que sa coque enferme,
   *        tete: par intervalle, 1 une bouche à son début, 2 à sa fin, 4 la route à ciel ouvert devant une bouche }.
   */
  function couvrir(r) {
    if (r.couverts) return r.couverts;
    var R = r.reseau, B = r.brut, NN = R.nxm.length, C, D, n, k, i, j, m, t, c, nb, tu, l, s = r.nouveau(), ks = { t: -1, i: 0 }, o = { sous: null, haut: new Float32Array(NN), salle: new Float32Array(B.x.length) };
    r.couverts = o;
    /* bout c = tronçon × 2 + (0 début, 1 fin) ; k-ième intervalle en partant de ce bout */
    function inter(c, k) { return (c & 1) ? B.debut[(c >> 1) + 1] - 2 - k : B.debut[c >> 1] + k; }
    function couvert(p) { return (R.dr[p] & TUNNEL) !== 0; }
    function poser(p, oui, tun) {
      var g, T, t2 = tun ? tun.t : 0;
      R.dr[p] = oui ? R.dr[p] | TUNNEL : R.dr[p] & ~TUNNEL;
      if (oui && !R.tu[t2]) R.tu[t2] = tun.tu;
      for (g = 0; g < 2; g++) { T = g ? R.bd : R.bg; if (oui ? T[p] : T[p] === 11) { T[p] = oui ? 11 : 7; if (T[p + 1] !== undefined && p === fin(p) - 1) T[p + 1] = T[p]; } }
    }
    function fin(p) { var a = 0, b = B.debut.length - 1, c2; while (b - a > 1) { c2 = (a + b) >> 1; if (B.debut[c2] <= p) a = c2; else b = c2; } return B.debut[a + 1] - 1; }
    /* un mur d’un mètre de chaque côté d’une bouche posée au point p : sur une autre chaussée ? s2 : vers l’extérieur, le long du tronçon */
    function libre(t2, p, s2) {
      var g, e, a, d, q = s2 > 0 && p > B.debut[t2] ? p - 1 : Math.min(p, B.debut[t2 + 1] - 2);
      for (g = -1; g <= 1; g += 2) for (e = 0.3; e < 1.1; e += 0.35) for (a = -0.5; a < 0.9; a += 0.6) {
        d = g * ((g < 0 ? R.lg[q] + R.ag[q] : R.ld[q] + R.ad[q]) * 0.05 + e); ks.t = -1;
        r.sol(B.x[p] - B.tz[p] * d + B.tx[p] * a * s2, B.z[p] + B.tx[p] * d + B.tz[p] * a * s2, B.y[p] + 0.8, s, ks);
        if ((s.type === 'chaussee' || s.type === 'marquage') && (s.t !== t2 || s.noeud >= 0) && Math.abs(s.y - B.y[p]) < 1.5) return false;
      }
      return true;
    }
    /* 1. les embranchements où aboutissent deux longues galeries */
    for (n = 0; n < NN; n++) {
      if (!R.np[n]) continue;
      C = r.noeud(n).codes; D = []; nb = tu = 0;
      for (k = 0; k < C.length; k++) {
        c = C[k]; t = c >> 1; m = R.nb[t] - 1; for (i = 0; i < m && i * B.pas[t] < 6 && !couvert(inter(c, i)); i++) ;
        for (j = i; j < m && couvert(inter(c, j)); j++) ;
        D.push(j > i ? i : -1); if (j > i && (j === m || (j - i) * B.pas[t] > 12)) { nb++; tu = tu || R.tu[t]; }
      }
      if (nb < 2) continue;
      for (k = 0; k < C.length; k++) {
        c = C[k]; t = c >> 1; m = R.nb[t] - 1; l = D[k];
        if (l < 0) for (l = Math.ceil(6 / B.pas[t]); l < m && l * B.pas[t] < 16 && !libre(t, (c & 1) ? B.debut[t + 1] - 1 - l : B.debut[t] + l, (c & 1) ? -1 : 1); l++) ;
        for (i = 0; i < l && i < m; i++) poser(inter(c, i), true, { t: t, tu: tu });
      }
    }
    o.sous = new Uint8Array(NN);
    for (n = 0; n < NN; n++) if (R.np[n]) { C = r.noeud(n).codes; for (k = 0; k < C.length && couvert(inter(C[k], 0)); k++) ; o.sous[n] = C.length && k === C.length ? 1 : 0; }
    /* 2. les bouches qui se dressent dans un carrefour */
    tetes(r).forEach(function (b) {
      var t2 = b.t, i2 = b.i, s2 = b.s, L = [], long = 0, p, j2;
      while (long < 12) {
        if (libre(t2, i2, s2)) { L.forEach(function (p2) { poser(p2, false); }); return; }
        if (i2 === (s2 > 0 ? B.debut[t2] : B.debut[t2 + 1] - 1)) {       // le couvert continue sur le tronçon voisin
          j2 = B.suite[t2 * 2 + (s2 > 0 ? 0 : 1)]; if (j2 < 0) return;
          t2 = j2 >> 1; s2 = (j2 & 1) ? 1 : -1; i2 = (j2 & 1) ? B.debut[t2 + 1] - 1 : B.debut[t2];
        }
        p = s2 > 0 ? i2 - 1 : i2; if (!couvert(p)) return;
        L.push(p); long += B.pas[t2]; i2 -= s2;
      }
    });
    /* 3. les salles : autour d’un carrefour souterrain, tant que la paroi est ouverte sur la galerie voisine, et tout l’anneau d’un giratoire */
    for (n = 0; n < NN; n++) if (o.sous[n]) {
      C = r.noeud(n).codes; o.haut[n] = SALLE;
      for (k = 0; k < C.length; k++) {
        c = C[k]; t = c >> 1; i = (c & 1) ? B.debut[t + 1] - 1 : B.debut[t]; l = (R.lg[i] + R.ag[i] + R.ld[i] + R.ad[i]) * 0.05; tu = R.tu[t] ? r.index.tunnels[R.tu[t] - 1] : null;
        if (l <= 13 && !(tu && tu.nom === 'Passage couvert')) o.haut[n] = Math.max(o.haut[n], 2.95 + l * 0.33);
      }
      for (k = 0; k < C.length; k++) {
        c = C[k]; t = c >> 1; m = R.nb[t] - 1; j = R.ng[R.na[t]] === 2 && R.ng[R.nz[t]] === 2 && o.sous[R.na[t]] && o.sous[R.nz[t]] && m * B.pas[t] < 40;
        for (i = 0; i < m && couvert(inter(c, i)) && (j || !R.bg[inter(c, i)] || !R.bd[inter(c, i)]); i++) ;
        if (i && i < m && couvert(inter(c, i))) i++;
        while (i--) o.salle[inter(c, i)] = Math.max(o.salle[inter(c, i)], o.haut[n]);
      }
    }
    o.autour = {}; o.pres = new Uint8Array(B.x.length);
    for (n = 0; n < NN; n++) if (o.sous[n]) {
      C = r.noeud(n); D = o.autour[n] = [];
      for (t = 0; t < R.nb.length; t++) for (i = B.debut[t]; i < B.debut[t + 1] - 1; i++) {
        l = Math.pow(B.x[i] - C.x, 2) + Math.pow(B.z[i] - C.z, 2); if (l > 2025 || Math.abs(B.y[i] - C.y) > 7) continue;
        D.push(i, t); if (l < 676 && couvert(i)) o.pres[i] = 1;
      }
    }
    o.tete = new Uint8Array(B.x.length);
    tetes(r).forEach(function (b) {
      o.tete[b.s < 0 ? b.i : b.i - 1] |= b.s < 0 ? 1 : 2;
      for (var j2 = 0, p = b.s < 0 ? b.i - 1 : b.i; j2 * B.pas[b.t] < 10 && p >= B.debut[b.t] && p < B.debut[b.t + 1] - 1; j2++, p += b.s) o.tete[p] |= 4;
    });
    return o;
  }
  function preparerReseau(r) {
    couvrir(r);
    var R = r.reseau, B = r.brut, NP = B.x.length, NT = R.nb.length, t, i, a, z, h, c, j, k, dx, dz;
    var UG = new Float32Array(NP), UD = new Float32Array(NP);   // longueur développée au pied de chaque bord : les pierres d’un mur ne s’étirent pas dans un virage
    var JO = new Uint8Array(NP);                                 // jour : 255 dehors, décroît dans un tunnel
    function ex(p, s, q) { var o = s < 0 ? (R.lg[p] + R.ag[p]) * 0.05 : (R.ld[p] + R.ad[p]) * 0.05; return q ? B.z[p] + s * B.tx[p] * o : B.x[p] - s * B.tz[p] * o; }
    for (t = 0; t < NT; t++) for (i = B.debut[t] + 1; i < B.debut[t + 1]; i++) {
      h = B.pas[t] * 0.15;
      dx = ex(i, -1, 0) - ex(i - 1, -1, 0); dz = ex(i, -1, 1) - ex(i - 1, -1, 1); UG[i] = UG[i - 1] + Math.max(h, Math.sqrt(dx * dx + dz * dz));
      dx = ex(i, 1, 0) - ex(i - 1, 1, 0); dz = ex(i, 1, 1) - ex(i - 1, 1, 1); UD[i] = UD[i - 1] + Math.max(h, Math.sqrt(dx * dx + dz * dz));
    }
    /* distance à l’air libre, le long de la route et de ses prolongements */
    var D = new Float32Array(NP).fill(1e6), bouge = true, tour = 0;
    for (t = 0; t < NT; t++) { a = B.debut[t]; z = B.debut[t + 1] - 1; for (i = a; i <= z; i++) if (!(R.dr[Math.min(i, z - 1)] & TUNNEL) || (i > a && !(R.dr[i - 1] & TUNNEL))) D[i] = 0; }
    while (bouge && tour++ < 12) {
      bouge = false;
      for (t = 0; t < NT; t++) {
        a = B.debut[t]; z = B.debut[t + 1] - 1; h = B.pas[t];
        for (k = 0; k < 2; k++) {
          j = B.suite[t * 2 + k]; i = k ? z : a;
          if (j >= 0) { c = (j & 1) ? B.debut[(j >> 1) + 1] - 1 : B.debut[j >> 1]; if (D[c] < D[i]) { D[i] = D[c]; bouge = true; } }
        }
        for (i = a + 1; i <= z; i++) if (D[i - 1] + h < D[i]) { D[i] = D[i - 1] + h; bouge = true; }
        for (i = z - 1; i >= a; i--) if (D[i + 1] + h < D[i]) { D[i] = D[i + 1] + h; bouge = true; }
      }
    }
    for (i = 0; i < NP; i++) JO[i] = D[i] <= 0 ? 255 : Math.round(255 * Math.min(1, 0.92 * Math.exp(-Math.max(0, D[i] - 2) / 9) + 0.0));
    r.profTunnel = D;
    return { UG: UG, UD: UD, JO: JO, prof: D };
  }

  /* carrefours souterrains : toutes les routes qui y arrivent sont couvertes, et la terre passe au-dessus */
  function souterrains(r) { return couvrir(r).sous; }
  /* bouches de tunnel à l’air libre : point où commence ou finit une suite de points couverts, s = vers l’extérieur le long du tronçon */
  function bouches(r) { couvrir(r); return tetes(r); }
  function tetes(r) {
    var R = r.reseau, B = r.brut, NT = R.nb.length, l = [], t, i, a, z, j, v, sou = r.couverts.sous;
    function couvert(p) { return (R.dr[p] & TUNNEL) !== 0; }
    for (t = 0; t < NT; t++) {
      a = B.debut[t]; z = B.debut[t + 1] - 1;
      for (i = a; i < z; i++) {
        if (!couvert(i)) continue;
        if (i > a ? !couvert(i - 1) : (j = B.suite[t * 2], v = j < 0 ? -1 : (j & 1) ? B.debut[(j >> 1) + 1] - 2 : B.debut[j >> 1], v < 0 ? !(sou && sou[R.na[t]]) : !couvert(v))) l.push({ t: t, i: i, s: -1 });
        if (i < z - 1 ? !couvert(i + 1) : (j = B.suite[t * 2 + 1], v = j < 0 ? -1 : (j & 1) ? B.debut[(j >> 1) + 1] - 2 : B.debut[j >> 1], v < 0 ? !(sou && sou[R.nz[t]]) : !couvert(v))) l.push({ t: t, i: i + 1, s: 1 });
      }
    }
    return l;
  }

  /* ouvrages : suites de points portant le bit « pont », prolongées d’un tronçon à l’autre */
  function ouvrages(r) {
    var R = r.reseau, B = r.brut, NT = R.nb.length, l = [], t, i, a, z, d;
    for (t = 0; t < NT; t++) {
      a = B.debut[t]; z = B.debut[t + 1] - 1; d = -1;
      for (i = a; i <= z; i++) {
        var p = i < z && (R.dr[i] & PONT) && !(R.dr[i] & TUNNEL);
        if (p && d < 0) d = i;
        if (!p && d >= 0) { l.push({ t: t, i0: d - a, i1: i - a, long: (i - d) * B.pas[t] }); d = -1; }
      }
    }
    return l;
  }

  /* passages pour piétons : le levé n’en donne aucun ; on en pose aux abords des carrefours de village, toujours aux mêmes endroits.
     Partagé avec la circulation : { t, u } = milieu du passage */
  function passages(r) {
    var R = r.reseau, B = r.brut, NT = R.nb.length, l = [], t, i, a, n, u, L, dern;
    if (r.passages) return r.passages;
    for (t = 0; t < NT; t++) {
      a = B.debut[t]; n = R.nb[t]; L = (n - 1) * B.pas[t]; dern = -200;
      if (R.cl[t] === 2 || !R.mq[t] || L < 34) continue;
      for (i = 0; i < n - 1; i++) {
        u = i * B.pas[t];
        var bout = (u > 9 && u < 9 + B.pas[t] * 1.01 && R.ng[R.na[t]] !== 0 && R.ng[R.na[t]] !== 5) || (L - u > 9 && L - u < 9 + B.pas[t] * 1.01 && R.ng[R.nz[t]] !== 0 && R.ng[R.nz[t]] !== 5);
        if (!bout && !(R.dr[a + i] & 32)) continue;
        if (u - dern < 90 || (R.dr[a + i] & (TUNNEL | PONT)) || !(R.dr[a + i] & VILLE)) continue;
        if (R.ag[a + i] < 24 || R.ad[a + i] < 24 || Math.abs(B.courbure[a + i]) > 0.02 || hache(t, i, 77) > 0.6) continue;
        l.push({ t: t, u: u }); dern = u;
      }
    }
    r.passages = l;
    return l;
  }

  /* ================================================================== 3. le mailleur : d’un bout de route à des triangles */
  var NQ = 72, PM = 16;
  var FENCE = 27;                                               // m : longueur moyenne d’une propriété, pour changer de clôture

  /*
   * opt : { lampes(x, z, rayon, tableau) → n (x, y, z, force), portails(t, cote, u) → largeur ou 0 }
   * m.proche(E, t, i0, i1)    morceau fin : points i0 à i1 du tronçon (16 intervalles au plus), trois niveaux de détail
   * m.loin(E, t, i0, i1)      morceau lointain : 64 intervalles au plus, un point sur quatre
   * m.carrefour(E, n) ; m.bouche(E, b) ; m.ouvrage(E, o)      pièces à part
   */
  function mailleur(r, opt) {
    opt = opt || {};
    var R = r.reseau, B = r.brut, zone = r.index.zone, X0 = zone.x0, Z0 = zone.z0, res = preparerReseau(r), UG = res.UG, UD = res.UD, JO = res.JO;
    function F() { return new Float64Array(NQ); }
    /* sections du morceau, de −1 à n + 1 : rang q = k + 1 */
    var SX = F(), SY = F(), SZ = F(), TX = F(), TZ = F(), PT = F(), RX = F(), RZ = F(), DV = F(), LG = F(), LD = F(), AG = F(), AD = F(), UA = F(), ULG = F(), ULD = F(), HG = F(), HD = F(), SJ = F(), HOG = F(), HOD = F();
    var IP = new Int32Array(NQ);                                 // point de départ de l’intervalle q → q + 1
    var LH = LD, LA = AD, UL = ULD, HN = HD, cote = 1;            // côté en cours
    var YA = F(), T1 = F(), HM = F(), FT = F(), LI = F(), LV = F(), LY = F(), LW = new Uint8Array(NQ), LC = F(), CB = F(), TG = F(), TD = F(), LT = TG, enCoin = false, sm = r.nouveau();
    var PE = new Float64Array(NQ * PM), PY = new Float64Array(NQ * PM), PV = new Float64Array(NQ * PM), PW = new Float64Array(NQ * PM);
    var VI = new Int32Array(NQ), CLE = new Int32Array(NQ), STY = new Int32Array(NQ);
    var PASL = [1, 2, 4], nSec = 0, E = null, tro = 0, fin = true, s = r.nouveau(), sl = { y: 0, type: '', t: 0, u: 0, d: 0, noeud: -1 }, kl = { t: -1, i: 0 }, contacts = [];

    function lireSection(q, t, i, frac) {
      var a = B.debut[t], m, p, f;
      r.lire(t, (i + frac) * B.pas[t], s);
      m = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1;
      SX[q] = s.x; SY[q] = s.y; SZ[q] = s.z; TX[q] = s.tx / m; TZ[q] = s.tz / m; RX[q] = -TZ[q]; RZ[q] = TX[q]; PT[q] = s.pente; DV[q] = s.devers; CB[q] = s.courbure;
      LG[q] = s.lg; LD[q] = s.ld; AG[q] = s.ag; AD[q] = s.ad; HG[q] = s.hg; HD[q] = s.hd; UA[q] = (i + frac) * B.pas[t];
      p = Math.min(a + i, B.debut[t + 1] - 2); f = a + i + frac - p; IP[q] = p;
      ULG[q] = UG[p] + (UG[p + 1] - UG[p]) * f; ULD[q] = UD[p] + (UD[p + 1] - UD[p]) * f;
      SJ[q] = JO[p] + (JO[p + 1] - JO[p]) * f;
      if (r.murs) { AG[q] = pied(q, p, f, r.murs.gx, r.murs.gz, -1, LG[q], TG, AG[q]); AD[q] = pied(q, p, f, r.murs.dx, r.murs.dz, 1, LD[q], TD, AD[q]); } else TG[q] = TD[q] = 0;
      HOG[q] = horizon(p, R.bg[p], s.hg, s.lg + s.ag); HOD[q] = horizon(p, R.bd[p], s.hd, s.ld + s.ad);
    }
    /* distance du bitume au pied du mur, tel que la physique le connaît (bouts évasés, murs raccordés) ; le décalage en long va dans T */
    function pied(q, p, f, mx2, mz2, g, l, T, sinon) {
      var x = mx2[p] + (f > 0 ? (mx2[p + 1] - mx2[p]) * f : 0) + r.murs.ox - SX[q], z = mz2[p] + (f > 0 ? (mz2[p + 1] - mz2[p]) * f : 0) + r.murs.oz - SZ[q];
      var a = (x * RX[q] + z * RZ[q]) * g - l, b = x * TX[q] + z * TZ[q];
      if (!(Math.abs(b) < 4) || a < -1 || a > 12) { T[q] = 0; return sinon; }
      T[q] = Math.abs(b) < 0.02 ? 0 : b;
      return a > 0 ? a : 0;
    }
    /* sinus de la hauteur sous laquelle un bord cache le ciel, vu du milieu de la chaussée */
    function horizon(p, b, h, d) {
      if (R.dr[p] & TUNNEL) return 1;
      if (b === 9) h = Math.max(h, (R.dr[p] & VILLE) ? 6 : 2.2); else if (b === 7 || b === 8) { h = Math.max(h, 1.5); d += 1.5; } else if (b === 3 || b === 4) h = Math.max(h * 0.5, 0.8); else { h *= 0.6; d += 4; }
      return h <= 0 ? 0 : h / Math.sqrt(h * h + d * d);
    }
    function sections(t, i0, i1, pas) {
      var n = Math.round((i1 - i0) / pas), k, i, f, max = R.nb[t] - 1;
      for (k = -1; k <= n + 1; k++) {
        f = Math.min(i0 + k * pas, k <= n ? i1 : max); f = borne(f, 0, max);
        i = Math.min(Math.floor(f), max - 1);
        lireSection(k + 1, t, i, f - i);
      }
      return n;
    }
    function cible(E2, x, z) { E = E2; vider(E); E.x0 = X0; E.z0 = Z0; E.L = E.L || new Float64Array(112); E.nL = opt.lampes ? opt.lampes(x, z, fin ? 48 : 90, E.L) : 0; }
    function choisir(c) { cote = c; if (c < 0) { LH = LG; LA = AG; LT = TG; UL = ULG; HN = HG; } else { LH = LD; LA = AD; LT = TD; UL = ULD; HN = HD; } }
    /* le pied du mur est aussi décalé le long de la route là où il rejoint celui d’à côté : on y arrive en biais depuis le bitume */
    function biais(q, e) { return e <= 0 || !LT[q] ? 0 : e >= LA[q] ? LT[q] : LT[q] * e / LA[q]; }
    function px(q, e) { return SX[q] + cote * RX[q] * (LH[q] + e) + TX[q] * biais(q, e); }
    function pz(q, e) { return SZ[q] + cote * RZ[q] * (LH[q] + e) + TZ[q] * biais(q, e); }
    function yr(q, e) { return SY[q] + cote * (LH[q] + e) * DV[q] + PT[q] * biais(q, e); }
    /* sol naturel à e mètres du bitume ; sans relief posé : d’après les hauteurs notées dans le réseau */
    function ter(q, e) {
      var y = r.terrain(px(q, e), pz(q, e));
      if (y === y) return y;
      return YA[q] - 0.35 + (HN[q] + 0.35) * lisse(3, 7, e - LA[q]);
    }
    /*
     * La chaussée d’à côté, derrière ce bord : jumelle, lacet voisin, la même route après une épingle, embouchure. LI = où commence son bitume, LV = son bas-côté,
     * LY = sa hauteur, le tout compté depuis le bitume d’ici ; 1e9 : personne à moins de quelques mètres. Rien de ce bord ne déborde chez elle.
     * Un accotement ou un trottoir sans mur s’arrête lui aussi à ce bitume. LW = 1 : elle passe en contrebas, et c’est son mur de soutènement qui tient la terre jusqu’ici.
     */
    function voisine(q) {
      var a = LA[q], e = a + 3.4, x = px(q, e), z = pz(q, e), h = ter(q, e), y = YA[q], k, k2, n, b, v, long = B.debut[tro + 1] - 1;
      LI[q] = LV[q] = enCoin ? LC[q] : 1e9; LY[q] = y; LW[q] = 0; if (enCoin) return;
      k = IP[q]; var pied0 = (cote < 0 ? R.bg : R.bd)[k] < 3 && (cote < 0 ? R.bg : R.bd)[Math.max(B.debut[tro], k - 1)] < 3 && !(R.dr[k] & TUNNEL) ? 0.03 : a + 0.03;
      if (CB[q] * cote > 0.1) { b = 1 / Math.abs(CB[q]) - LH[q] - 0.15; if (b < 5) LI[q] = LV[q] = Math.max(pied0, b); }      // le dedans d’une épingle : pas plus loin que son centre
      b = (cote < 0 ? R.bg : R.bd)[k]; v = (b === 7 || b === 8) && !(R.dr[k] & TUNNEL) && h > y + 2.5;      // au pied d’une terrasse, on cherche aussi plus loin : la route du dessus règle la hauteur du mur
      for (k = h < y - 1.5 ? 0 : 1; k < (v ? 3 : 2); k++) {
        if (k === 2) { if (LI[q] < 1e9) break; e = a + 6.4; x = px(q, e); z = pz(q, e); h = ter(q, e); }
        kl.t = -1;
        if (!r.proche(x, z, (k ? Math.max(h, y) : h) + 1, sm, kl) || (sm.t === tro && Math.abs(sm.u - UA[q]) < 14) || sm.dist * sm.dist - sm.d * sm.d > 1) continue;
        k2 = (sm.dr & TUNNEL) !== 0; if (k2 && sm.y < y - 5.6) continue;      // une galerie : tout en dessous, « epargner » s’en charge ; à côté, on s’arrête à son mur
        n = cote * (RZ[q] * sm.tx - RX[q] * sm.tz) / (Math.sqrt(sm.tx * sm.tx + sm.tz * sm.tz) || 1); if (Math.abs(n) < 0.25) continue;
        b = e + (n > 0 ? -sm.lg - sm.d : sm.ld - sm.d) / n; v = b - ((n > 0 ? sm.ag : sm.ad) + (k2 ? 0.6 : 0)) / Math.abs(n); if (k2) b = v;
        if (b > a - 1 && b < LI[q]) { LI[q] = Math.max(pied0, b - 0.03); LV[q] = Math.min(LI[q], Math.max(pied0, v)); LY[q] = sm.y + (n > 0 ? -sm.lg : sm.ld) * sm.devers; n = n > 0 ? sm.bg : sm.bd; LW[q] = (k2 || n === 7 || n === 8) && LY[q] < y - 0.6 ? 1 : 0; }
      }
      if (UA[q] < 14 || UA[q] > (long - B.debut[tro]) * B.pas[tro] - 14) for (e = pied0 + 0.12; e < 5 && e < LI[q]; e += e < 1.5 ? 0.3 : 0.9) {
        kl.t = -1; r.sol(px(q, e), pz(q, e), y + 0.8, sl, kl);
        if (sl.noeud >= 0 && Math.abs(sl.y - y) < 2.5) { LI[q] = LV[q] = Math.max(pied0, e - (e < 1.8 ? 0.2 : 0.5)); LY[q] = sl.y; LW[q] = 0; break; }
      }
      /* l’embouchure s’arrête entre deux sections : le talus de celle-ci ne la recouvre pas en rejoignant la précédente */
      if (LI[q] > 1.5 && pied0 < 0.1 && (UA[q] < 14 || UA[q] > (long - B.debut[tro]) * B.pas[tro] - 14)) {
        k2 = q + (UA[q] < 14 ? -1 : 1); if (k2 < 1 || k2 > nSec) return;
        x = (px(q, 0.25) + px(k2, 0.1)) / 2; z = (pz(q, 0.25) + pz(k2, 0.1)) / 2; kl.t = -1; r.sol(x, z, y + 0.8, sl, kl); if (sl.noeud >= 0 && Math.abs(sl.y - y) < 2.5) { LI[q] = LV[q] = pied0; LY[q] = sl.y; LW[q] = 0; }
      }
    }
    function pt(q, j, e, y, v, w) { var o = q * PM + j; PE[o] = e < LI[q] ? e : LI[q]; PY[o] = y; PV[o] = v; PW[o] = w; }

    function couleurs(q, zoneMurs) {
      E.b0 = SJ[q];
      if (zoneMurs) { E.a2 = borne(HM[q] * 10, 0, 255); E.a3 = 255 * (cote < 0 ? HOD[q] : HOG[q]); }
      else { E.a2 = 255 * HOG[q]; E.a3 = 255 * HOD[q]; }
    }
    var NX = 0, NY = 0, NZ = 0;
    function normaleSeg(q, o, o2) {
      var de = PE[o2] - PE[o], dy = PY[o2] - PY[o], ox = cote * RX[q] * de, oz = cote * RZ[q] * de, k;
      NX = dy * TZ[q] - oz * PT[q]; NY = oz * TX[q] - ox * TZ[q]; NZ = ox * PT[q] - dy * TX[q];
      k = cote / (Math.sqrt(NX * NX + NY * NY + NZ * NZ) || 1);
      NX *= k; NY *= k; NZ *= k;
    }
    /* normale d’une surface bosselée, d’après ses quatre voisins */
    function normaleGrille(q, j, j0, j1) {
      var qa = q - 1, qb = q + 1, ja = Math.max(j0, j - 1), jb = Math.min(j1, j + 1), a = qa * PM + j, b = qb * PM + j;
      var ax = px(qb, PE[b]) - px(qa, PE[a]), ay = PY[b] - PY[a], az = pz(qb, PE[b]) - pz(qa, PE[a]);
      a = q * PM + ja; b = q * PM + jb;
      var bx = px(q, PE[b]) - px(q, PE[a]), by = PY[b] - PY[a], bz = pz(q, PE[b]) - pz(q, PE[a]);
      if (ax * ax + az * az < 1e-4) { ax = TX[q]; ay = PT[q]; az = TZ[q]; }
      NX = by * az - bz * ay; NY = bz * ax - bx * az; NZ = bx * ay - by * ax;
      var k = cote / (Math.sqrt(NX * NX + NY * NY + NZ * NZ) || 1);
      NX *= k; NY *= k; NZ *= k;
    }
    /* suite des sections employées par un niveau de détail */
    function suivant(q, q1, pas) { var k = q - 1, n = k + pas - k % pas; return Math.min(n + 1, q1); }

    /*
     * tend une nappe entre les points j0..j1 du profil, des sections q0 à q1.
     * mode 0 : arêtes vives ; 1 : arrondi ; 2 : surface bosselée. l0..l1 : niveaux de détail où elle existe
     * La dernière rangée d’une nappe de terre est une jupe, qui descend sous le sol fin : elle ne compte pas dans l’éclairage de la lisière.
     */
    function tisser(q0, q1, j0, j1, g, z, mode, l0, l1) {
      var q, j, o, l, c, a, b, nb = mode ? j1 - j0 + 1 : (j1 - j0) * 2, pas0 = PASL[l0], base, qb, jl = g === SOL ? j1 - 1 : j1;
      if (!fin && l1 > 2) l1 = 2;
      for (q = q0; q <= q1; q = q === q1 ? q1 + 1 : suivant(q, q1, pas0)) {
        VI[q] = E.n; couleurs(q, g === MURS);
        if (mode) for (j = j0; j <= j1; j++) {
          o = q * PM + j;
          if (mode === 2) normaleGrille(q, Math.min(j, jl), j0, jl);
          else {
            var nx = 0, ny = 0, nz = 0;
            if (j > j0) { normaleSeg(q, o - 1, o); nx += NX; ny += NY; nz += NZ; }
            if (j < j1) { normaleSeg(q, o, o + 1); nx += NX; ny += NY; nz += NZ; }
            NX = nx; NY = ny; NZ = nz;
          }
          som(E, px(q, PE[o]), PY[o], pz(q, PE[o]), NX, NY, NZ, z, UL[q], PV[o], PW[o]);
        } else for (j = j0; j < j1; j++) {
          o = q * PM + j; normaleSeg(q, o, o + 1);
          som(E, px(q, PE[o]), PY[o], pz(q, PE[o]), NX, NY, NZ, z, UL[q], PV[o], PW[o]); o++;
          som(E, px(q, PE[o]), PY[o], pz(q, PE[o]), NX, NY, NZ, z, UL[q], PV[o], PW[o]);
        }
      }
      for (l = l0; l <= l1; l++) for (q = q0; q < q1; q = qb) {
        qb = suivant(q, q1, PASL[l]);
        for (j = 0; j < j1 - j0; j++) {
          a = VI[q] + (mode ? j : j * 2); b = VI[qb] + (mode ? j : j * 2);
          if (cote > 0) { tri(E, g, l, a, a + 1, b + 1); tri(E, g, l, a, b + 1, b); }
          else { tri(E, g, l, a, b + 1, a + 1); tri(E, g, l, a, b, b + 1); }
        }
      }
    }
    /* bouche le bout d’un mur : polygone des points j0..j1 du profil ; sens −1 : bout du début */
    function boucher(q, j0, j1, z, sens, l1) {
      var j, l, o, a = E.n, n = j1 - j0 + 1, d = sens * cote;
      couleurs(q, true);
      for (j = j0; j <= j1; j++) { o = q * PM + j; som(E, px(q, PE[o]), PY[o], pz(q, PE[o]), TX[q] * sens, 0, TZ[q] * sens, z, UL[q] + (PE[o] - PE[q * PM + j0]), PY[o] - YA[q], PW[o]); }
      for (l = 0; l <= l1; l++) for (j = 1; j < n - 1; j++) { if (d > 0) tri(E, MURS, l, a, a + j, a + j + 1); else tri(E, MURS, l, a, a + j + 1, a + j); }
    }
    /* petite boîte plantée au bord : e0..e1 en travers depuis le pied du mur, y0..y1, demi-longueur le long de la route, à l’abscisse entre q et q + 1 */
    function boite(q, f, e0, e1, y0, y1, demi, z, l1) {
      e1 = Math.min(e1, LI[q] - LA[q], LI[q + 1] - LA[q + 1]); e0 = Math.min(e0, e1 - 0.02);
      var g = q + 1, ex = cote * RX[q], ez = cote * RZ[q], tx = TX[q], tz = TZ[q], l, i, a, c;
      var cx = px(q, LA[q]) * (1 - f) + px(g, LA[g]) * f, cz = pz(q, LA[q]) * (1 - f) + pz(g, LA[g]) * f, cy = YA[q] + (YA[g] - YA[q]) * f, u = UL[q] + (UL[g] - UL[q]) * f;
      couleurs(q, true);
      for (i = 0; i < 4; i++) {                                 // devant, vers l’avant, derrière, vers l’arrière
        var ax = i === 0 || i === 3 ? e0 : e1, bx = i < 2 ? e0 : e1, at = i < 2 ? 1 : -1, bt = i === 0 || i === 3 ? -1 : 1;
        var nx = i === 0 ? -ex : i === 2 ? ex : i === 1 ? tx : -tx, nz = i === 0 ? -ez : i === 2 ? ez : i === 1 ? tz : -tz;
        a = E.n;
        for (c = 0; c < 4; c++) {
          var ec = c === 0 || c === 3 ? ax : bx, tc = c === 0 || c === 3 ? at : bt, yc = c < 2 ? y0 : y1;
          som(E, cx + ex * ec + tx * demi * tc, cy + yc, cz + ez * ec + tz * demi * tc, nx, 0, nz, z, u + (i & 1 ? ec - e0 : demi * tc), yc, yc);
        }
        for (l = 0; l <= l1; l++) { if (cote > 0) { tri(E, MURS, l, a, a + 1, a + 2); tri(E, MURS, l, a, a + 2, a + 3); } else { tri(E, MURS, l, a, a + 2, a + 1); tri(E, MURS, l, a, a + 3, a + 2); } }
      }
      a = E.n;
      for (i = 0; i < 4; i++) { var ee = i === 0 || i === 3 ? e0 : e1, tt = i < 2 ? -1 : 1; som(E, cx + ex * ee + tx * demi * tt, cy + y1, cz + ez * ee + tz * demi * tt, 0, 1, 0, z, u + demi * tt, y1 + ee - e0, y1); }
      for (l = 0; l <= l1; l++) { if (cote > 0) { tri(E, MURS, l, a, a + 1, a + 2); tri(E, MURS, l, a, a + 2, a + 3); } else { tri(E, MURS, l, a, a + 2, a + 1); tri(E, MURS, l, a, a + 3, a + 2); } }
    }

    /* ---------------------------------------------------------------- la chaussée */
    function drapeaux(p) {
      var dr = R.dr[p], tu = R.tu[tro], v = 0;
      if (dr & TUNNEL) v |= 1;
      if (dr & VILLE) v |= 2;
      if (dr & PARKING) v |= 4;
      if (tu && r.index.tunnels && r.index.tunnels[tu - 1] && r.index.tunnels[tu - 1].lampes === 'led') v |= 8;
      return v;
    }
    function trottoir(b, dr) { return b === 2 || b === 11 || (b >= 3 && b !== 5 && (dr & VILLE) !== 0); }
    function drapeauxChaussee(p) {
      var v = drapeaux(p);
      if (trottoir(R.bg[p], R.dr[p])) v |= 16;
      if (trottoir(R.bd[p], R.dr[p])) v |= 32;
      if (!(R.dr[p] & VILLE) && R.mq[tro] && !(R.dr[p] & TUNNEL) && R.lg[p] + R.ld[p] >= 104) v |= 128;
      if (!(v & 1)) v |= (R.bg[p] ? 0 : 8) | (R.bd[p] ? 0 : 64);      // là où débouche une autre rue, ce côté n’a pas de bord (8, sous terre, dit les lampes)
      return v;
    }
    /*
     * Au nœud, les rubans se recouvrent, pour qu’aucune fente ne s’ouvre entre deux tronçons ; et ils vont jusqu’à l’embouchure quand elle commence plus loin.
     * CT : de combien prolonger le bord gauche, l’axe et le bord droit, d’après cinq coups de sonde en travers ; CY : de combien monter pour affleurer l’embouchure.
     */
    var CT = [0, 0, 0], CY = [0, 0, 0];
    function couture(q, sens, n) {
      var j, e = R.np[n] ? 0.14 : 0.36, d, m; CT[0] = CT[1] = CT[2] = e; CY[0] = CY[1] = CY[2] = e * sens * PT[q] - 0.012; if (!R.np[n]) return;
      for (j = 0; j < 5; j++) {
        d = (j < 2 ? -LG[q] : LD[q]) * (j === 2 ? 0 : j % 4 ? 0.5 : 0.98); m = 0;
        for (e = 0.02; e < 1.9 && !m; e += 0.14) { kl.t = -1; r.sol(SX[q] + RX[q] * d + TX[q] * e * sens, SZ[q] + RZ[q] * d + TZ[q] * e * sens, SY[q] + d * DV[q] + 0.8, sl, kl); if (sl.noeud >= 0) m = e + 0.1; }
        if (j < 4) CT[j >> 1] = Math.max(CT[j >> 1], m); if (j) CT[(j + 1) >> 1] = Math.max(CT[(j + 1) >> 1], m);
      }
      for (j = 0; j < 3; j++) if (CT[j] > 0.15) {
        d = j === 0 ? -LG[q] : j === 1 ? 0 : LD[q]; e = CT[j] * sens; CY[j] = e * PT[q] - 0.012; m = SY[q] + d * DV[q];
        kl.t = -1; r.sol(SX[q] + RX[q] * d + TX[q] * e, SZ[q] + RZ[q] * d + TZ[q] * e, m + 0.8, sl, kl); if (sl.noeud >= 0 && Math.abs(sl.y - m) < 0.8) CY[j] = sl.y - m - 0.012;
      }
    }
    function chaussee(n) {
      var LT = (R.nb[tro] - 1) * B.pas[tro], q0 = 1, q1, q, l, a, b, k, pq = (R.mq[tro] & 3) | (R.rv[tro] ? 4 : 0) | (Math.min(3, R.vd[tro]) << 3) | (Math.min(3, R.vi[tro]) << 5);
      while (q0 <= n) {
        var c = drapeauxChaussee(IP[q0]);
        for (q1 = q0 + 1; q1 <= n && drapeauxChaussee(IP[q1]) === c; q1++) ;
        E.b2 = c; E.b3 = pq;
        for (q = q0; q <= q1; q++) {
          VI[q] = E.n;
          E.a0 = borne(LG[q] * 20, 0, 255); E.a1 = borne(LD[q] * 20, 0, 255); E.a2 = 255 * HOG[q]; E.a3 = 255 * HOD[q]; E.b0 = SJ[q];
          var nx = DV[q] * -RX[q] - PT[q] * TX[q], nz = DV[q] * -RZ[q] - PT[q] * TZ[q];
          for (k = 0; k < 3; k++) { var d = k === 0 ? -LG[q] : k === 1 ? 0 : LD[q]; som(E, SX[q] + RX[q] * d, SY[q] + d * DV[q], SZ[q] + RZ[q] * d, nx, 1, nz, Z_CHAUSSEE, UA[q], d, 1 + (tro * 37) % 61); }
          var bout = UA[q] < 0.01 ? -1 : UA[q] > LT - 0.01 ? 1 : 0;
          if (bout && (R.np[bout < 0 ? R.na[tro] : R.nz[tro]] || B.suite[tro * 2 + (bout > 0 ? 1 : 0)] >= 0)) {
            couture(q, bout, bout < 0 ? R.na[tro] : R.nz[tro]); a = VI[q]; b = E.n;
            for (k = 0; k < 3; k++) { d = k === 0 ? -LG[q] : k === 1 ? 0 : LD[q]; som(E, SX[q] + RX[q] * d + TX[q] * bout * CT[k], SY[q] + d * DV[q] + CY[k], SZ[q] + RZ[q] * d + TZ[q] * bout * CT[k], nx, 1, nz, Z_CHAUSSEE, UA[q], d, 1 + (tro * 37) % 61); }
            if (bout < 0) { k = a; a = b; b = k; }
            for (l = 0; l < 3; l++) { tri(E, ROUTE, l, a, a + 1, b + 1); tri(E, ROUTE, l, a, b + 1, b); tri(E, ROUTE, l, a + 1, a + 2, b + 2); tri(E, ROUTE, l, a + 1, b + 2, b + 1); }
          }
        }
        for (l = 0; l < 3; l++) for (q = q0; q < q1; q = k) {
          k = suivant(q, q1, PASL[l]); a = VI[q]; b = VI[k];
          tri(E, ROUTE, l, a, a + 1, b + 1); tri(E, ROUTE, l, a, b + 1, b); tri(E, ROUTE, l, a + 1, a + 2, b + 2); tri(E, ROUTE, l, a + 1, b + 2, b + 1);
        }
        q0 = q1;
      }
      E.b2 = E.b3 = 0;
    }

    /* ---------------------------------------------------------------- les bords */
    /* quel bord, quel style, sur l’intervalle q → q + 1 ? */
    function cle(q) {
      var p = IP[q], b = cote < 0 ? R.bg[p] : R.bd[p], dr = R.dr[p], c = b, st = 0, e = LA[q], g;
      if (b < 3 && opt.ilot && !(dr & TUNNEL) && opt.ilot(SX[q], SZ[q], cote < 0 ? LG[q] : LD[q])) { STY[q] = 0; return -1; }      // le petit îlot a son propre maillage
      if (dr & TUNNEL) c = 11;
      if (trottoir(b, dr) || c === 11) c |= 16;
      if ((dr & PONT) && !(dr & TUNNEL)) c |= 32;
      if (dr & VILLE) c |= 64;
      if (c === 11 || (c & 15) === 11) { STY[q] = 0; return c; }
      var xm = (px(q, e) + px(q + 1, LA[q + 1])) / 2, zm = (pz(q, e) + pz(q + 1, LA[q + 1])) / 2;
      if (b === 9) {
        var i, m = r.contacts(xm, zm, SY[q], 1.5, contacts);
        for (i = 0; i < m; i++) if (contacts[i].type === 'batiment' && contacts[i].haut > SY[q] + 1) { c |= 128; break; }      // une façade en tient lieu ; pas le toit d’une maison en contrebas
        if (!(c & 128)) {
          g = Math.floor(UL[q] / FENCE + 0.01); st = 1 + Math.floor(hache(tro, g, cote + 5) * 8);
          if (opt.portails && opt.portails(tro, cote, UA[q], UA[q + 1])) c |= 256;
        }
      } else if (b === 0) {                                       // carrefour : l’autre chaussée suffit ; entrée : on rejoint le sol
        kl.t = -1; r.sol(px(q, 0.7) * 0.5 + px(q + 1, 0.7) * 0.5, pz(q, 0.7) * 0.5 + pz(q + 1, 0.7) * 0.5, SY[q] + 0.6, sl, kl);
        if (sl.noeud >= 0 || ((sl.type === 'chaussee' || sl.type === 'marquage') && sl.t !== tro)) c |= 512;
      } else st = Math.floor(hache(Math.floor(SX[q] / 700), Math.floor(SZ[q] / 700), b * 7) * 8);
      STY[q] = st;
      return c | (st << 10);
    }
    function typeEn(p, c) { return (R.dr[p] & TUNNEL) ? 11 : c < 0 ? R.bg[p] : R.bd[p]; }
    /* le bord que porte le coin de carrefour au bout d’un ruban, de ce côté ; 0 s’il n’en a pas */
    var PRO = new Int8Array(R.nb.length * 4).fill(-1);
    function prolonge(t, dir, c) {
      var k = t * 4 + (dir > 0 ? 2 : 0) + (c > 0 ? 1 : 0), n = dir > 0 ? R.nz[t] : R.na[t], C, p, e, x, z;
      if (PRO[k] < 0) {
        PRO[k] = 0;
        if (R.np[n]) {
          C = r.carrefour(n); p = dir > 0 ? B.debut[t + 1] - 1 : B.debut[t]; e = c * (c < 0 ? R.lg[p] : R.ld[p]) * 0.05; x = B.x[p] - B.tz[p] * e; z = B.z[p] + B.tx[p] * e;
          C.contours.forEach(function (K) { K.forEach(function (a, i) { if (Math.abs(C.sommets[a * 3] - x) + Math.abs(C.sommets[a * 3 + 2] - z) < 0.5) PRO[k] = Math.max(PRO[k], C.bords[a], C.bords[K[(i + K.length - 1) % K.length]]); }); });
        }
      }
      return PRO[k];
    }
    /* l’inverse : le ruban dont le bord finit à ce point du carrefour n ; null si personne */
    var RU = { t: 0, c: 0, p: 0, b: 0 };
    function rubanEn(n, x, z) {
      for (var C = r.noeud(n).codes, i = 0, t, p, c, e; i < C.length; i++) for (t = C[i] >> 1, p = (C[i] & 1) ? B.debut[t + 1] - 1 : B.debut[t], c = -1; c < 2; c += 2) {
        e = c * (c < 0 ? R.lg[p] : R.ld[p]) * 0.05; if (Math.abs(B.x[p] - B.tz[p] * e - x) + Math.abs(B.z[p] + B.tx[p] * e - z) > 0.5) continue;
        RU.t = t; RU.c = c; RU.p = (C[i] & 1) ? p - 1 : p; RU.b = typeEn(RU.p, c); return RU;
      }
      return null;
    }
    function enVille(n) { for (var C = r.noeud(n).codes, i = 0, t; i < C.length; i++) { t = C[i] >> 1; if (R.dr[(C[i] & 1) ? B.debut[t + 1] - 1 : B.debut[t]] & VILLE) return true; } return false; }
    /* distance (m) jusqu’au bout de la suite de même bord ; dir = −1 vers l’arrière. Au plus lim */
    function reste(p, c, dir, lim) {
      var b = typeEn(p, c), t = tro, d = 0, i = p, j, tours = 0, a, z;
      for (;;) {
        a = B.debut[t]; z = B.debut[t + 1] - 2;
        i += dir;
        if (i < a || i > z) {
          j = B.suite[t * 2 + (dir > 0 ? 1 : 0)];
          if (j < 0 && prolonge(t, dir, c) === b) return lim;
          if (j < 0 || ++tours > 2) return d;
          t = j >> 1; if ((j & 1) === (dir > 0 ? 1 : 0)) c = -c;            // tronçon voisin à contresens : les côtés s’échangent
          dir = (j & 1) ? -1 : 1; i = dir > 0 ? B.debut[t] : B.debut[t + 1] - 2;
        }
        if (typeEn(i, c) !== b) return d;
        d += B.pas[t];
        if (d >= lim) return lim;
      }
    }

    function bord(n, c) {
      var q0 = 1, q1, q;
      choisir(c);
      for (q = 0; q <= n + 2; q++) {
        var a = LA[q], p = IP[q];
        YA[q] = yr(q, a) + (trottoir(cote < 0 ? R.bg[p] : R.bd[p], R.dr[p]) || (R.dr[p] & TUNNEL) ? BORDURE * Math.min(1, a / 0.08) * Math.min(1, a * 2) : -0.04 * a);
        HM[q] = 0; voisine(q);
      }
      for (q = 1; q <= n; q++) CLE[q] = cle(q);
      while (q0 <= n) {
        for (q1 = q0 + 1; q1 <= n && CLE[q1] === CLE[q0]; q1++) ;
        suiteBord(q0, q1, CLE[q0], STY[q0]);
        q0 = q1;
      }
    }

    /* le hasard d’une propriété ; un coin de carrefour garde celui du ruban qu’il prolonge (PRT, PRG, PRC), et une haie seule à un coin reste basse */
    var PRT = -1, PRG = 0, PRC = 0, JA = 0, JB = 0, basse = false, longMur = 0;
    function propre(q0, k) { return enCoin ? hache(PRT, PRG, k) : hache(tro, Math.floor(UL[q0] / FENCE + 0.01), k); }
    /* cette suite s’arrête-t-elle vraiment ici (autre clôture, portail, façade, bout de route), ou seulement la pièce ? */
    function finit(q, sens) { return enCoin || FT[q] < 0.1 || (sens < 0 ? q > 1 || UA[q] < 0.01 : q <= nSec || UA[q] > (R.nb[tro] - 1) * B.pas[tro] - 0.01); }
    function suiteBord(q0, q1, c, st) {
      if (c < 0) return;
      var b = c & 15, q, p = IP[q0], dr = R.dr[p], ville = (c & 64) !== 0, pont = (c & 32) !== 0, seche = false;
      if (b === 5 && ville) b = 6;                                // en ville, un garde-corps : la glissière est une affaire de route
      var d0 = 99, d1 = 99;                                       // ce qui continue au-delà de chaque bout
      if (enCoin) { d0 = q0 === QD ? JA : 0; d1 = q1 > nSec ? JB : 0; } else if (b >= 3 && b <= 9) { d0 = reste(IP[q0], cote, -1, b === 5 ? 17 : 12); d1 = reste(IP[Math.max(q0, q1 - 1)], cote, 1, b === 5 ? 17 : 12); }
      if (b === 5 && (!enCoin || d0 + d1 === 0)) {                // isolée, une glissière plonge en terre des deux bouts : trop courte ce n’est plus qu’une bosse, et sans point entre eux rien ne la relève ; un petit muret tient sa place
        var leve = enCoin ? 0 : 9; for (q = q0 + 1; q < q1 && enCoin; q++) leve = Math.max(leve, Math.min(UL[q] - UL[q0], UL[q1] - UL[q]));
        if (UL[q1] - UL[q0] + d0 + d1 < 7 || leve < 2.3) b = 3;
      }
      E.b2 = drapeaux(p) | ((c & 16) ? 16 : 0) | (b >= 3 && b !== 5 && b !== 6 && b !== 10 ? 64 : 0); E.b3 = 0; E.a0 = 255; E.a1 = Math.floor(255 * propre(q0, 3));
      /* hauteur du pied, refaite pour CETTE suite : à la jonction de deux bords, chacun garde la sienne */
      for (q = q0 - 1; q <= q1 + 1; q++) { YA[q] = yr(q, LA[q]) + ((c & 16) ? BORDURE * Math.min(1, LA[q] / 0.08) * Math.min(1, LA[q] * 2) : -0.04 * LA[q]); if (enCoin) voisine(q); }
      if (c & 512) { if (LA[q0] < 0.06 && LA[q1] < 0.06) return; }
      /* 1. ce qui est à plat entre le bitume et l’obstacle */
      if (c & 16) {
        for (q = q0; q <= q1; q++) {
          var a = LA[q], fa = Math.min(1, a * 2);
          pt(q, 0, 0, yr(q, 0), 0, a); pt(q, 1, Math.min(0.08, a), yr(q, Math.min(0.08, a)) + BORDURE * fa * Math.min(1, a / 0.08), 0.12, a);
          pt(q, 2, Math.min(0.2, a), yr(q, Math.min(0.2, a)) + BORDURE * fa * Math.min(1, a / 0.08), 0.24, a); pt(q, 3, a, YA[q], a, a);
        }
        tisser(q0, q1, 0, 2, ROUTE, Z_BORDURE, 0, 0, 1);
        for (q = q0; q <= q1; q++) PV[q * PM + 2] = Math.min(0.2, LA[q]);
        tisser(q0, q1, 2, 3, ROUTE, Z_TROTTOIR, 0, 0, 1);
        for (q = q0; q <= q1; q++) { pt(q, 4, 0, yr(q, 0), 0, LA[q]); pt(q, 5, LA[q], YA[q], LA[q], LA[q]); }
        tisser(q0, q1, 4, 5, ROUTE, Z_TROTTOIR, 0, 2, 2);
      } else if (LA[q0] > 0.02 || LA[q1] > 0.02) {
        for (q = q0; q <= q1; q++) { pt(q, 0, 0, yr(q, 0), 0, LA[q]); pt(q, 1, LA[q], YA[q], LA[q], LA[q]); }
        tisser(q0, q1, 0, 1, ROUTE, Z_ACCOTEMENT, 0, 0, 2);
      }
      if (b === 11 || (c & 512)) return;                          // la voûte a son propre maillage
      /* 2. l’obstacle ; rend l’épaisseur qu’il occupe derrière son pied */
      var ep = 0, amont = b === 7 || b === 8, bas = 0;
      var u0 = UL[q0], u1 = UL[q1];
      for (q = q0 - 1; q <= q1 + 1; q++) FT[q] = Math.min(UL[q] - u0 + d0, u1 - UL[q] + d1);   // distance au bout le plus proche
      longMur = u1 - u0 + d0 + d1;
      if (b === 3) ep = muret(q0, q1, st, ville);
      else if (b === 4) ep = parapet(q0, q1, st, ville);
      else if (b === 5) ep = glissiere(q0, q1, st, d0, d1);
      else if (b === 6) ep = gardeCorps(q0, q1, st, ville);
      else if (b === 7) ep = murAmont(q0, q1, st, ville);
      else if (b === 8) ep = rocher(q0, q1);
      else if (b === 9 && !(c & 128) && !(c & 256)) ep = cloture(q0, q1, st, ville);
      else if (b === 10) ep = quai(q0, q1);
      if (b >= 3 && b <= 7 && b !== 5 && !pont) bas = 0.06;
      /* 3. ce qui rejoint le sol, ou le flanc d’un pont */
      if (pont) flanc(q0, q1, ep);
      else if (!amont) talus(q0, q1, ep, bas);
    }

    function muret(q0, q1, st, ville) {
      var q, H, z = ville || st < 2 ? Z_MOELLON : Z_SECHE, g = z === Z_SECHE ? 0.06 : 0.015;
      for (q = q0 - 1; q <= q1 + 1; q++) {
        H = 0.60 + g * (hache(Math.round(UL[q] * 2), tro, 1) - 0.5); HM[q] = 0.6;
        var a = LA[q], y = YA[q], i = g * (hache(Math.round(UL[q] * 2), tro, 2) - 0.5);
        pt(q, 4, a, y - 0.12, -0.12, 0); pt(q, 5, a + 0.03, y + H, H, H); pt(q, 6, a + 0.40, y + H + i, H + 0.37, H); pt(q, 7, a + 0.45, y - 0.7, H + 1.2, 0);
      }
      tisser(q0, q1, 4, 7, MURS, z, 0, 0, 2);
      if (finit(q0, -1)) boucher(q0, 4, 7, z, -1, 2);
      if (finit(q1, 1)) boucher(q1, 4, 7, z, 1, 2);
      return 0.42;
    }
    function parapet(q0, q1, st, ville) {
      var q, a, y, H = 0.9, z = st < 4 ? Z_MOELLON : st < 6 ? Z_CREPI : Z_BETON;
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q]; y = YA[q]; HM[q] = H;
        pt(q, 4, a, y - 0.12, -0.12, 0); pt(q, 5, a, y + H - 0.1, H - 0.1, H - 0.1);
        pt(q, 6, a - 0.045, y + H - 0.1, 0, H); pt(q, 7, a - 0.045, y + H - 0.02, 0.08, H); pt(q, 8, a - 0.02, y + H, 0.11, H); pt(q, 9, a + 0.40, y + H - 0.012, 0.53, H); pt(q, 10, a + 0.40, y + H - 0.1, 0.62, H);
        pt(q, 11, a + 0.355, y + H - 0.1, H - 0.1, H - 0.1); pt(q, 12, a + 0.355, y - 0.7, -0.7, 0);
        pt(q, 13, a - 0.045, y + H - 0.02, 0.08, H); pt(q, 14, a + 0.40, y + H, 0.53, H); pt(q, 15, a + 0.40, y - 0.7, -0.7, 0);
      }
      tisser(q0, q1, 4, 5, MURS, z, 0, 0, 2);
      tisser(q0, q1, 5, 10, MURS, Z_TAILLEE, 0, 0, 0);
      tisser(q0, q1, 11, 12, MURS, z, 0, 0, 0);
      tisser(q0, q1, 13, 14, MURS, Z_TAILLEE, 0, 1, 2);
      tisser(q0, q1, 14, 15, MURS, z, 0, 1, 2);
      if (finit(q0, -1)) { boucher(q0, 6, 10, Z_TAILLEE, -1, 1); pt(q0, 6, LA[q0] + 0.355, YA[q0] + H - 0.1, 0, H); pt(q0, 7, LA[q0] + 0.355, YA[q0] - 0.5, 0, 0); boucher(q0, 4, 7, z, -1, 2); }
      if (finit(q1, 1)) { boucher(q1, 6, 10, Z_TAILLEE, 1, 1); pt(q1, 6, LA[q1] + 0.355, YA[q1] + H - 0.1, 0, H); pt(q1, 7, LA[q1] + 0.355, YA[q1] - 0.5, 0, 0); boucher(q1, 4, 7, z, 1, 2); }
      return 0.36;
    }
    /* lisse ondulée : profil vu en coupe, en mètres (profondeur, hauteur) */
    var ONDE = [0.062, 0.76, 0.012, 0.735, 0, 0.70, 0.012, 0.665, 0.062, 0.625, 0.062, 0.585, 0.012, 0.545, 0, 0.51, 0.012, 0.475, 0.062, 0.45];
    function glissiere(q0, q1, st, d0, d1) {
      var q, j, a, y, z = st > 5 ? Z_BOIS : Z_GALVA, h, k, u, pas = 4, plonge = 5.5;
      k = UL[q1] - UL[q0]; plonge = Math.min(plonge, enCoin && d0 + d1 > 0 ? Math.max(1, k) : (k + d0 + d1) / 3);      // courte, elle plonge sur la longueur qui lui reste
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q]; HM[q] = 0.75; h = -0.62 * (1 - lisse(0.0, plonge, FT[q])); if (d0 >= 12 && d1 >= 12) h = 0;
        y = YA[q] + h;
        if (z === Z_BOIS) for (j = 0; j < 8; j++) { k = j / 7 * 5.2 - 0.9; pt(q, j, a + 0.09 - 0.09 * Math.cos(k - 1.7), y + 0.60 + 0.115 * Math.sin(k - 1.7 + 0.0), j * 0.075, 0.6); }
        else for (j = 0; j < 10; j++) pt(q, j, a + ONDE[j * 2], y + ONDE[j * 2 + 1], j * 0.045, ONDE[j * 2 + 1]);
        pt(q, 10, a, y + 0.76, 0, 0.7); pt(q, 11, a, y + 0.45, 0.45, 0.5);
        pt(q, 12, a + 0.07, y + 0.45, 0, 0.5); pt(q, 13, a + 0.07, y + 0.76, 0.3, 0.75);
      }
      if (z === Z_GALVA) for (q = q0 - 1; q <= q1 + 1; q++) for (j = 0; j < 5; j++) {   // de haut en bas : à retourner pour que la face regarde la route
        var o1 = q * PM + j, o2 = q * PM + 9 - j, e2 = PE[o1], y2 = PY[o1], v2 = PV[o1], w2 = PW[o1];
        PE[o1] = PE[o2]; PY[o1] = PY[o2]; PV[o1] = PV[o2]; PW[o1] = PW[o2]; PE[o2] = e2; PY[o2] = y2; PV[o2] = v2; PW[o2] = w2;
      }
      if (fin) tisser(q0, q1, 0, z === Z_BOIS ? 7 : 9, MURS, z, 1, 0, 0);
      for (q = q0; q <= q1; q++) { pt(q, 14, LA[q], PY[q * PM + 11], 0.45, 0.5); pt(q, 15, LA[q] + 0.01, PY[q * PM + 10], 0, 0.7); }
      tisser(q0, q1, 14, 15, MURS, z, 0, fin ? 1 : 0, 2);
      for (q = q0; q <= q1; q++) { pt(q, 14, LA[q] + 0.07, PY[q * PM + 13], 0.3, 0.75); pt(q, 15, LA[q] + 0.075, PY[q * PM + 12], 0, 0.5); }
      tisser(q0, q1, 14, 15, MURS, z, 0, 0, 1);
      if (fin) for (q = q0; q < q1; q++) {
        for (u = Math.ceil(UL[q] / pas - 1e-6) * pas; u < UL[q + 1] - 1e-6; u += pas) {
          k = (u - UL[q]) / (UL[q + 1] - UL[q]); h = PY[q * PM + 13] * (1 - k) + PY[(q + 1) * PM + 13] * k - (YA[q] * (1 - k) + YA[q + 1] * k);
          if (h > 0.25) boite(q, k, 0.075, 0.195, -0.3, h - 0.04, z === Z_BOIS ? 0.06 : 0.045, z, 1);
        }
      }
      return 0.03;
    }
    function tube(q0, q1, j, e, h, ry, re, z, l1) {
      for (var q = q0 - 1; q <= q1 + 1; q++) { var a = LA[q] + e, y = YA[q] + h; pt(q, j, a - re, y - ry, 0, h); pt(q, j + 1, a - re, y + ry, 0.05, h); pt(q, j + 2, a + re, y + ry, 0.1, h); pt(q, j + 3, a + re, y - ry, 0.15, h); }
      tisser(q0, q1, j, j + 3, MURS, z, 0, 0, l1);
    }
    function gardeCorps(q0, q1, st, ville) {
      var q, a, y, u, k, pas = 2, z = Z_PEINT;
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q]; y = YA[q]; HM[q] = 1.05;
        pt(q, 4, a, y - 0.1, 0, 0); pt(q, 5, a, y + 0.14, 0.24, 0.1); pt(q, 6, a + 0.24, y + 0.14, 0.48, 0.1); pt(q, 7, a + 0.24, y - 0.7, 1.3, 0);
      }
      tisser(q0, q1, 4, 7, MURS, Z_BETON, 0, 0, 2);
      if (finit(q0, -1)) boucher(q0, 4, 7, Z_BETON, -1, 1);
      if (finit(q1, 1)) boucher(q1, 4, 7, Z_BETON, 1, 1);
      if (ville && st < 3) {                                      // balustrade de promenade, en ciment moulé
        for (q = q0 - 1; q <= q1 + 1; q++) {
          a = LA[q]; y = YA[q];
          pt(q, 8, a + 0.10, y + 0.14, 0, 0.14); pt(q, 9, a + 0.10, y + 0.92, 0.78, 0.92); pt(q, 10, a + 0.16, y + 0.92, 0.78, 0.92); pt(q, 11, a + 0.16, y + 0.14, 0, 0.14);
          pt(q, 12, a - 0.02, y + 0.90, 0, 1); pt(q, 13, a - 0.02, y + 1.04, 0.14, 1); pt(q, 14, a + 0.27, y + 1.04, 0.43, 1); pt(q, 15, a + 0.27, y + 0.90, 0.57, 1);
        }
        tisser(q0, q1, 8, 9, MURS, Z_BALUSTRE, 0, 0, 2); tisser(q0, q1, 10, 11, MURS, Z_BALUSTRE, 0, 0, 1);
        tisser(q0, q1, 12, 15, MURS, Z_BETON, 0, 0, 2);
        if (finit(q0, -1)) boucher(q0, 12, 15, Z_BETON, -1, 1);
        if (finit(q1, 1)) boucher(q1, 12, 15, Z_BETON, 1, 1);
        return 0.26;
      }
      if (ville && st < 6) {                                      // barreaudage
        tube(q0, q1, 8, 0.12, 1.02, 0.022, 0.032, z, 2); tube(q0, q1, 8, 0.12, 0.24, 0.015, 0.015, z, 1);
        for (q = q0 - 1; q <= q1 + 1; q++) { a = LA[q]; y = YA[q]; pt(q, 12, a + 0.115, y + 0.25, 0.25, 0.25); pt(q, 13, a + 0.115, y + 1.0, 1, 1); pt(q, 14, a + 0.125, y + 1.0, 1, 1); pt(q, 15, a + 0.125, y + 0.25, 0.25, 0.25); }
        tisser(q0, q1, 12, 13, MURS, Z_GRILLE, 0, 0, 2); tisser(q0, q1, 14, 15, MURS, Z_GRILLE, 0, 0, 2);
      } else {                                                    // trois lisses de tube
        tube(q0, q1, 8, 0.12, 1.02, 0.028, 0.028, z, 2); tube(q0, q1, 8, 0.12, 0.72, 0.022, 0.022, z, 1); tube(q0, q1, 8, 0.12, 0.43, 0.022, 0.022, z, 1);
      }
      if (fin) {
        for (q = q0; q < q1; q++) for (u = Math.ceil(UL[q] / pas - 1e-6) * pas; u < UL[q + 1] - 1e-6; u += pas) { k = (u - UL[q]) / (UL[q + 1] - UL[q]); boite(q, k, 0.09, 0.15, 0.13, 1.0, 0.03, z, 1); }
        /* et un poteau au bout, si le dernier en est loin : les lisses ne finissent pas dans le vide */
        k = 0.03 / (UL[q0 + 1] - UL[q0]); if (finit(q0, -1) && Math.ceil(UL[q0] / pas - 1e-6) * pas - UL[q0] > 0.4) boite(q0, k, 0.09, 0.15, 0.13, 1.03, 0.03, z, 1);
        k = 0.03 / (UL[q1] - UL[q1 - 1]); if (finit(q1, 1) && UL[q1] - (Math.ceil(UL[q1] / pas - 1e-6) - 1) * pas > 0.4) boite(q1 - 1, 1 - k, 0.09, 0.15, 0.13, 1.03, 0.03, z, 1);
      }
      return 0.24;
    }
    var surTunnel = new Uint8Array(R.nb.length);
    (function () {
      for (var t = 0, i, a, k2 = { t: -1, i: 0 }, z = r.nouveau(); t < R.nb.length; t++) for (a = B.debut[t], i = 0; i < R.nb[t]; i += 2) {
        if (!(R.dr[a + i] & TUNNEL)) continue;
        for (var d = -10; d <= 10; d += 5) { k2.t = -1; if (r.proche(B.x[a + i] - B.tz[a + i] * d, B.z[a + i] + B.tx[a + i] * d, B.y[a + i] + 9, z, k2) && z.t !== t && z.y > B.y[a + i] + 2.5) surTunnel[z.t] = 1; }
      }
    })();
    /* hauteur de la terre derrière, une fois pour toutes les pièces du bord amont */
    function derriere(q0, q1) {
      for (var q = q0 - 1; q <= q1 + 1; q++) T1[q] = fondation(q, LA[q] + 4.75) - YA[q];
    }
    /* une galerie passe dessous : rien de ce bord (points j0 à j1) ne perce sa voûte */
    function epargner(q, j0, j1) {
      if (surTunnel[tro]) for (var j = j0, o, y; j <= j1; j++) {
        o = q * PM + j; y = PY[o]; kl.t = -1;
        if (r.proche(px(q, PE[o]), pz(q, PE[o]), y - 5, sl, kl) && (sl.dr & TUNNEL) && sl.t !== tro && YA[q] > sl.y + 5.6 && sl.dist < Math.max(sl.lg, sl.ld) + 3 && y < sl.y + 6.2 && y > sl.y + 2) PY[o] = sl.y + 6.2;
      }
    }
    /* hauteur du sol à e mètres du bitume : le terrain, ou le bas-côté de la route voisine si l’on est déjà chez elle */
    function fondation(q, e) { return e <= LV[q] ? ter(q, e) : LY[q] > YA[q] - 2.5 ? LY[q] - 0.04 : ter(q, LV[q]); }
    function murAmont(q0, q1, st, ville) {
      var q, a, y, h, H, z = st < 4 ? Z_MOELLON : st < 6 ? Z_SECHE : Z_BETON, max = Math.min(2.6 + (st % 4) * 0.7, 0.7 + 0.4 * longMur), f;      // un bout de mur de quelques mètres reste bas : sinon, un pilier isolé
      derriere(q0, q1);
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q]; y = YA[q]; h = Math.max(0.35, T1[q]);
        H = h < max ? h + 0.12 : max + Math.min(1.6, (h - max) * 0.16);
        if (LV[q] < a + 4.75 && h > H) H += (h + 0.12 - H) * Math.min(1, (a + 4.75 - LV[q]) / 4.35);      // une route au-dessus, tout près : le mur monte jusqu’à elle
        H = Math.max(0.55, H) * (0.45 + 0.55 * lisse(0, 4, FT[q])); HM[q] = H; f = H * 0.055;
        pt(q, 4, a, y - 0.15, -0.15, 0); pt(q, 5, a + f, y + H, H, H);
        pt(q, 6, a + f - 0.05, y + H, 0, H); pt(q, 7, a + f - 0.05, y + H + 0.10, 0.10, H); pt(q, 8, a + f + 0.38, y + H + 0.12, 0.53, H);
        pt(q, 9, a + f + 0.38, y + H - 0.25, 0.9, H);
        couronne(q, a + f + 0.37, H + 0.02, 10);
      }
      tisser(q0, q1, 4, 5, MURS, z, 0, 0, 2);
      tisser(q0, q1, 5, 9, MURS, Z_TAILLEE, 0, 0, 1);
      tisser(q0, q1, 10, 14, SOL, Z_TALUS, 2, 0, fin ? 1 : 2);
      if (fin) { for (q = q0 - 1; q <= q1 + 1; q++) { copier(q, 13, 11); copier(q, 14, 12); } tisser(q0, q1, 10, 12, SOL, Z_TALUS, 2, 2, 2); }
      if (finit(q0, -1)) { pt(q0, 6, LA[q0] + 0.42, YA[q0] + HM[q0] + 0.1, 0, 1); pt(q0, 7, LA[q0] + 0.42, YA[q0] - 0.5, 0, 0); boucher(q0, 4, 7, z, -1, 2); }
      if (finit(q1, 1)) { pt(q1, 6, LA[q1] + 0.42, YA[q1] + HM[q1] + 0.1, 0, 1); pt(q1, 7, LA[q1] + 0.42, YA[q1] - 0.5, 0, 0); boucher(q1, 4, 7, z, 1, 2); }
      return 0.4;
    }
    function copier(q, de, vers) { var a = q * PM + de, b = q * PM + vers; PE[b] = PE[a]; PY[b] = PY[a]; PV[b] = PV[a]; PW[b] = PW[a]; }
    /* du haut d’un mur ou d’un rocher jusqu’au sol fin, qui ne reprend qu’à 4,4 m du bord : points j..j + 4 */
    function couronne(q, e, h, j) {
      var a = LA[q], y = YA[q], e1 = Math.max(e + 0.05, Math.min(a + 4.75, LV[q])), T = T1[q], b = 0.35 * (bruit2(px(q, 2) / 3.1, pz(q, 2) / 3.1, 5) - 0.35), k;
      pt(q, j, e, y + h, 0, 4); k = 0.33; pt(q, j + 1, e + (e1 - e) * k, y + h + (T - h) * k + b, 1, 4); k = 0.68; pt(q, j + 2, e + (e1 - e) * k, y + h + (T - h) * k + b, 2.5, 4);
      pt(q, j + 3, e1, y + T + 0.04, 4, 4); pt(q, j + 4, e1 + 0.35, y + T - 1.4, 5, 4); epargner(q, j + 1, j + 4);
    }
    function rocher(q0, q1) {
      var q, j, a, y, h, k, n = 0, x, z, e, d, hh, l, L = fin ? 7 : 3;
      derriere(q0, q1);
      for (q = q0; q <= q1; q++) n = Math.max(n, T1[q]);
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q]; y = YA[q]; h = Math.max(0.6, T1[q]); HM[q] = h; l = Math.max(0.2, Math.min(4.3, LV[q] - a - 0.2));
        var bout = lisse(0, 5, FT[q]);
        for (j = 0; j <= L; j++) {
          k = j / L;
          /* un pied presque droit, puis des gradins de plus en plus couchés */
          e = a + 0.10 + l * Math.pow(k, h > 5 ? 2.0 : 1.35); hh = h * (j === L ? 1 : Math.pow(k, 0.86)) - (j ? 0 : 0.2);
          x = px(q, e); z = pz(q, e);
          d = (bruit2(x / 4.3 + y * 0.09 + hh * 0.31, z / 4.3 - hh * 0.23, 11) - 0.5) * 1.5 + (bruit2(x / 1.7 + hh * 0.8, z / 1.7 + hh * 0.6, 12) - 0.5) * 0.7;
          d *= Math.min(1, h / 4) * Math.min(1, k * 5) * (1 - lisse(0.75, 1, k)) * bout;
          if (j && j < L) { e = Math.max(a + 0.08, e + d); hh += (bruit2(x / 2.2, z / 2.2, 13) - 0.5) * 0.5 * Math.min(1, h / 4) * bout; }
          pt(q, j, e, y + Math.max(-0.2, hh), hh, Math.max(0, hh));
        }
        pt(q, 10, a + l + 0.1, y + h, 3.5, 4); pt(q, 11, a + l + 0.8, fondation(q, a + l + 0.8) + 0.03, 4.4, 4); pt(q, 12, a + l + 1.1, y + h - 1.5, 5, 4); epargner(q, 10, 12);
      }
      if (fin) {
        tisser(q0, q1, 0, L, MURS, Z_ROCHE, 2, 0, 1);
        for (q = q0 - 1; q <= q1 + 1; q++) { copier(q, 0, 8); copier(q, 4, 9); copier(q, L, 13); }
        for (q = q0 - 1; q <= q1 + 1; q++) { copier(q, 9, 14); copier(q, 13, 15); copier(q, 8, 13); }
        tisser(q0, q1, 13, 15, MURS, Z_ROCHE, 2, 2, 2);
      } else tisser(q0, q1, 0, L, MURS, Z_ROCHE, 2, 0, 2);
      tisser(q0, q1, 10, 12, SOL, Z_TALUS, 2, 0, 2);
      return 0;
    }
    /* clôtures de propriété : quatre familles, qui changent tous les 27 m environ */
    function cloture(q0, q1, st, ville) {
      var q, a, y, H, z, i, fam = st <= 2 ? 0 : st <= 4 ? 1 : st <= 6 ? 2 : 3, al = propre(q0, 21 + (enCoin ? PRC : cote));
      if (fam === 0) {                                            // mur d’enduit, chaperon de tuiles ou de ciment
        H = 1.55 + 0.5 * al; z = Z_CREPI; var tu = propre(q0, 9) < 0.55 ? Z_TUILE : Z_TAILLEE;
        for (q = q0 - 1; q <= q1 + 1; q++) {
          a = LA[q]; y = YA[q]; HM[q] = H;
          pt(q, 4, a, y - 0.15, -0.15, 0); pt(q, 5, a, y + H, H, H); pt(q, 6, a - 0.06, y + H, 0, H); pt(q, 7, a + 0.11, y + H + 0.12, 0.2, H); pt(q, 8, a + 0.28, y + H, 0.4, H); pt(q, 9, a + 0.22, y + H, H, H); pt(q, 10, a + 0.22, y - 0.7, -0.7, 0);
        }
        tisser(q0, q1, 4, 5, MURS, z, 0, 0, 2); tisser(q0, q1, 6, 8, MURS, tu, 0, 0, 2); tisser(q0, q1, 9, 10, MURS, z, 0, 0, 1);
        pilier(q0, q1, H + 0.25, z); return 0.23;
      }
      if (fam === 1) {                                            // muret et grille
        for (q = q0 - 1; q <= q1 + 1; q++) {
          a = LA[q]; y = YA[q]; HM[q] = 1.65; pt(q, 4, a, y - 0.15, -0.15, 0); pt(q, 5, a, y + 0.6, 0.6, 0.6); pt(q, 6, a + 0.24, y + 0.6, 0.84, 0.6); pt(q, 7, a + 0.24, y - 0.7, 1.9, 0);
          pt(q, 8, a + 0.11, y + 0.62, 0.62, 0.62); pt(q, 9, a + 0.11, y + 1.62, 1.62, 1.62); pt(q, 10, a + 0.13, y + 1.62, 1.62, 1.62); pt(q, 11, a + 0.13, y + 0.62, 0.62, 0.62);
        }
        tisser(q0, q1, 4, 7, MURS, al < 0.5 ? Z_MOELLON : Z_CREPI, 0, 0, 2);
        tisser(q0, q1, 8, 9, MURS, Z_GRILLE, 0, 0, 2); tisser(q0, q1, 10, 11, MURS, Z_GRILLE, 0, 0, 1);
        if (fin) { tube(q0, q1, 12, 0.12, 1.60, 0.02, 0.02, Z_PEINT, 1); tube(q0, q1, 12, 0.12, 0.72, 0.015, 0.015, Z_PEINT, 0); }
        pilier(q0, q1, 1.85, Z_CREPI); return 0.25;
      }
      if (fam === 2) {                                            // haie taillée, un peu bossue
        H = basse ? 0.7 + 0.35 * al : 1.5 + 0.6 * al;
        for (q = q0 - 1; q <= q1 + 1; q++) {
          a = LA[q]; y = YA[q]; HM[q] = H;
          for (i = 0; i < 7; i++) {
            var hh = [-0.1, 0.45, 0.8, 1, 1, 0.7, -0.3][i] * H, ee = [0.10, 0.02, 0.03, 0.14, 0.52, 0.66, 0.62][i];
            pt(q, 4 + i, a + Math.max(0, ee + 0.16 * (bruit2(UL[q] * 0.9 + i * 7, i * 3.3, 31) - 0.4) * (i > 3 ? 1 : 0.6)), y + hh + (i > 1 && i < 5 ? 0.14 * (bruit2(UL[q] * 0.7, i, 32) - 0.5) : 0), hh, Math.max(0, hh));
          }
        }
        tisser(q0, q1, 4, 10, MURS, Z_HAIE, 2, 0, 1);
        if (finit(q0, -1)) boucher(q0, 4, 10, Z_HAIE, -1, 2);
        if (finit(q1, 1)) boucher(q1, 4, 10, Z_HAIE, 1, 2);
        for (q = q0; q <= q1; q++) { copier(q, 7, 5); copier(q, 8, 6); copier(q, 10, 7); }
        tisser(q0, q1, 4, 7, MURS, Z_HAIE, 1, 2, 2);
        return 0.5;
      }
      H = 1.0 + 0.7 * al;                                         // mur de pierre
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q]; y = YA[q]; HM[q] = H; i = 0.05 * (hache(Math.round(UL[q] * 2), tro, 4) - 0.5);
        pt(q, 4, a, y - 0.15, -0.15, 0); pt(q, 5, a + 0.03, y + H + i, H, H); pt(q, 6, a + 0.40, y + H, H + 0.37, H); pt(q, 7, a + 0.44, y - 0.7, 3, 0);
      }
      tisser(q0, q1, 4, 7, MURS, al < 0.5 ? Z_SECHE : Z_MOELLON, 0, 0, 2);
      if (finit(q0, -1)) boucher(q0, 4, 7, Z_MOELLON, -1, 1);
      if (finit(q1, 1)) boucher(q1, 4, 7, Z_MOELLON, 1, 1);
      return 0.42;
    }
    /* un pilier à chaque changement de propriété */
    function pilier(q0, q1, H, z) {
      if (!fin) return;
      var g = Math.floor(UL[q0] / FENCE + 0.01), g0 = Math.floor(UL[Math.max(1, q0 - 1)] / FENCE + 0.01);
      if (q0 > 1 || g !== g0 || UA[q0] < 0.1) boite(q0, 0.09, -0.05, 0.33, -0.2, H, 0.19, z, 1);
      if (finit(q1, 1)) boite(q1 - 1, 0.91, -0.05, 0.33, -0.2, H, 0.19, z, 1);
    }
    function quai(q0, q1) {
      var q, u, k, pas = 2.5, i;
      for (q = q0 - 1; q <= q1 + 1; q++) { HM[q] = 0.8; pt(q, 4, LA[q], YA[q], 0, 0); pt(q, 5, LA[q] + 0.45, YA[q], 0.45, 0); }
      tisser(q0, q1, 4, 5, ROUTE, Z_BORDURE, 0, 0, 2);
      for (q = q0 - 1; q <= q1 + 1; q++) { pt(q, 4, LA[q] + 0.45, YA[q], 0, 0); pt(q, 5, LA[q] + 0.45, YA[q] - 2.6, -2.6, 0); }
      tisser(q0, q1, 4, 5, MURS, Z_BETON, 0, 0, 2);
      if (fin) for (q = q0; q < q1; q++) for (u = Math.ceil(UL[q] / pas - 1e-6) * pas; u < UL[q + 1] - 1e-6; u += pas) {
        k = (u - UL[q]) / (UL[q + 1] - UL[q]); boite(q, k, 0.10, 0.22, 0, 0.82, 0.06, Z_PEINT, 1);
        for (i = 1; i < 8; i++) { var f = k + i / 8 * pas / (UL[q + 1] - UL[q]); if (f < 1) boite(q, f, 0.15, 0.17, 0.74 - 0.30 * Math.sin(Math.PI * i / 8) - 0.02, 0.74 - 0.30 * Math.sin(Math.PI * i / 8) + 0.02, 0.13, Z_PEINT, 0); }
      }
      return 0.46;
    }
    /* du bord de la plate-forme au sol fin : mêmes hauteurs que sous les roues (r.sol) sur 1,2 m, puis une jupe */
    function talus(q0, q1, ep, bas) {
      var q, a, y, y1, f, e, j, x, l;
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q]; y = YA[q]; l = LV[q] - a - ep; f = l < 1.9 ? Math.max(0.04, l / 1.9) : 1; y1 = fondation(q, a + ep + 2);      // une autre chaussée juste derrière : on s’arrête à son bord
        pt(q, 9, a + ep * 0.8, y - bas, 0, 1);
        for (j = 1; j <= 3; j++) {
          e = ep + j * 0.4 * f; x = Math.min(1, f < 1 ? (e - ep) / (1.9 * f) : e / 1.2); x = x * x * (3 - 2 * x);
          if (LW[q]) { pt(q, 9 + j, a + ep * 0.8 + j * 0.01, y - bas - 0.05, e, 1); continue; }
          pt(q, 9 + j, a + e, y + ((f < 1 ? y1 : ter(q, a + e)) - y) * x + (j === 3 ? 0.03 : 0) + (j < 3 ? 0.05 * (bruit2(px(q, a + e) / 1.1, pz(q, a + e) / 1.1, 41) - 0.5) : 0), e, 1);
        }
        e = ep + 1.9 * f; if (f === 1) y1 = ter(q, a + e); if (LW[q]) { e = ep * 0.8 + 0.04; y1 = y - bas - 0.07; }
        pt(q, 13, a + e, y1 + 0.02, 2, 1); pt(q, 14, a + e + 0.1, y1 - (LW[q] ? 0.4 : 1.2), 3, 1);
        epargner(q, 9, 14);
      }
      if (fin) {
        tisser(q0, q1, 9, 14, SOL, Z_TALUS, 2, 0, 1);
        for (q = q0 - 1; q <= q1 + 1; q++) { copier(q, 13, 10); copier(q, 14, 11); }
        tisser(q0, q1, 9, 11, SOL, Z_TALUS, 2, 2, 2);
      } else { for (q = q0 - 1; q <= q1 + 1; q++) { copier(q, 13, 10); copier(q, 14, 11); } tisser(q0, q1, 9, 11, SOL, Z_TALUS, 2, 0, 2); }
    }
    /* pont : corniche, joue et dessous du tablier */
    function flanc(q0, q1, ep) {
      var q, a, y, H = 1.0;
      for (q = q0 - 1; q <= q1 + 1; q++) {
        a = LA[q] + Math.max(ep, 0.05); y = YA[q];
        pt(q, 4, LA[q] + ep * 0.8, y - 0.02, 0, 3); pt(q, 5, a + 0.16, y - 0.02, 0.16, 3); pt(q, 6, a + 0.16, y - 0.26, 0.42, 3); pt(q, 7, a + 0.03, y - 0.40, 0.6, 3); pt(q, 8, a, y - H, 1.2, 3); pt(q, 9, -LH[q], SY[q] - H - 0.1, 1.2 + LH[q] + a, 3);
      }
      tisser(q0, q1, 4, 7, MURS, Z_TAILLEE, 0, 0, 1);
      tisser(q0, q1, 7, 9, MURS, Z_BETON, 0, 0, 2);
      for (q = q0 - 1; q <= q1 + 1; q++) { copier(q, 5, 10); copier(q, 8, 11); }
      tisser(q0, q1, 10, 11, MURS, Z_BETON, 0, 2, 2);
    }

    /* ---------------------------------------------------------------- voûte d’un tunnel ou d’un passage couvert */
    var CU = new Float64Array(26), COU = couvrir(r);
    /* profil intérieur : 13 points (d, hauteur au-dessus de l’axe) de la gauche vers la droite. Dans une salle : deux parois droites et une dalle, qui passe au-dessus de la galerie voisine du côté ouvert */
    function profilVoute(q, salle, og, od) {
      var g = -(LG[q] + AG[q]), d = LD[q] + AD[q], l = d - g, m = (g + d) / 2, i, tu = R.tu[tro] ? r.index.tunnels[R.tu[tro] - 1] : null, cadre = l > 13 || (tu && tu.nom === 'Passage couvert'), a, hp, hc;
      if (salle) {
        hp = [-0.1, 1.2, 2.6, 4.3]; hc = g - (og ? 1.5 : 0); a = d + (od ? 1.5 : 0);
        for (i = 0; i < 13; i++) { CU[i * 2] = i < 4 ? g : i > 8 ? d : hc + (a - hc) * (i - 4) / 4; CU[i * 2 + 1] = i < 4 ? hp[i] : i > 8 ? hp[12 - i] : salle; }
      } else if (cadre) {
        hc = 5.0; hp = [-0.1, 1.2, 2.6, 4.3, hc, hc, hc, hc, hc, 4.3, 2.6, 1.2, -0.1];
        for (i = 0; i < 13; i++) { CU[i * 2] = i < 4 ? g : i > 8 ? d : g + 0.7 + (l - 1.4) * (i - 4) / 4; CU[i * 2 + 1] = hp[i]; }
      } else {
        hp = 2.7; hc = Math.max(5.1, 2.7 + l * 0.33);
        for (i = 0; i < 13; i++) {
          if (i < 2) { CU[i * 2] = g; CU[i * 2 + 1] = i ? hp : -0.1; } else if (i > 10) { CU[i * 2] = d; CU[i * 2 + 1] = i === 11 ? hp : -0.1; }
          else { a = Math.PI * (1 - (i - 1) / 10); CU[i * 2] = m + Math.cos(a) * l / 2; CU[i * 2 + 1] = hp + Math.sin(a) * (hc - hp); }
        }
      }
      for (i = 0; i < 13; i++) CU[i * 2 + 1] += CU[i * 2] * DV[q] * (1 - Math.min(1, Math.max(0, CU[i * 2 + 1]) / 5));
    }
    /* hauteur intérieure au point p du tronçon t */
    function clef(p, t) {
      var l = (R.lg[p] + R.ag[p] + R.ld[p] + R.ad[p]) * 0.05, tu = R.tu[t] ? r.index.tunnels[R.tu[t] - 1] : null;
      return COU.salle[p] ? COU.salle[p] + 0.15 : l > 13 || (tu && tu.nom === 'Passage couvert') ? 5 : Math.max(5.1, 2.7 + l * 0.33);
    }
    /* là où le pied d’un mur est décalé le long de la route, toute la section part en biais */
    function travers(q, x) { var g = LG[q] + AG[q], d = LD[q] + AD[q]; return TG[q] || TD[q] ? TG[q] + (TD[q] - TG[q]) * borne((x + g) / (g + d), 0, 1) : 0; }
    function voute(n) {
      var q0 = 1, q1, q, i, l, v, nx, ny, a, b, k, LT2 = (R.nb[tro] - 1) * B.pas[tro], db, salle, og, od, x;
      function salleDe(q) { return COU.salle[IP[q]]; }
      while (q0 <= n) {
        while (q0 <= n && !(R.dr[IP[q0]] & TUNNEL)) q0++;
        if (q0 > n) return;
        salle = salleDe(q0);
        for (q1 = q0 + 1; q1 <= n && (R.dr[IP[q1]] & TUNNEL) && salleDe(q1) === salle; q1++) ;
        E.b2 = drapeaux(IP[q0]); E.b3 = 0;
        for (q = q0; q <= q1; q++) {
          /* d’une salle à l’autre, les dalles se recouvrent un peu : sinon une fente reste entre deux galeries */
          db = !salle ? 0 : UA[q] < 0.01 && R.np[R.na[tro]] ? -0.35 : UA[q] > LT2 - 0.01 && R.np[R.nz[tro]] ? 0.35 : 0;
          og = salle && (q > q0 && !R.bg[IP[q - 1]] || q < q1 && !R.bg[IP[q]]); od = salle && (q > q0 && !R.bd[IP[q - 1]] || q < q1 && !R.bd[IP[q]]);
          profilVoute(q, salle, og, od); VI[q] = E.n; v = 0; E.b0 = SJ[q]; E.a2 = 60; E.a3 = 255;
          for (i = 0; i < 13; i++) {
            if (i) v += Math.sqrt(Math.pow(CU[i * 2] - CU[i * 2 - 2], 2) + Math.pow(CU[i * 2 + 1] - CU[i * 2 - 1], 2));
            a = Math.max(0, i - 1) * 2; b = Math.min(12, i + 1) * 2; nx = CU[b + 1] - CU[a + 1]; ny = -(CU[b] - CU[a]);
            k = Math.sqrt(nx * nx + ny * ny) || 1; nx /= k; ny /= k; x = db + travers(q, CU[i * 2]);
            E.a0 = borne(128 + CU[i * 2] * 10, 0, 255); E.a1 = borne(CU[i * 2 + 1] * 25, 0, 255);
            som(E, SX[q] + RX[q] * CU[i * 2] + TX[q] * x, SY[q] + CU[i * 2 + 1] + PT[q] * x, SZ[q] + RZ[q] * CU[i * 2] + TZ[q] * x, RX[q] * nx, ny, RZ[q] * nx, Z_VOUTE, UA[q], v, Math.max(0, CU[i * 2 + 1]));
          }
        }
        for (l = 0; l < 3; l++) for (q = q0; q < q1; q = k) {
          k = suivant(q, q1, PASL[l]); a = VI[q]; b = VI[k];
          /* bord 0 : une autre galerie s’embranche ici, la paroi s’ouvre */
          og = od = false; for (i = q; i < k; i++) { if (!R.bg[IP[i]]) og = true; if (!R.bd[IP[i]]) od = true; }
          for (i = og ? 4 : 0; i < (od ? 8 : 12); i++) { tri(E, MURS, l, a + i, b + i + 1, a + i + 1); tri(E, MURS, l, a + i, b + i, b + i + 1); }
        }
        coque(q0, q1);
        if (!salle) {
          /* la galerie débouche dans une salle, plus haute qu’elle : au carrefour souterrain, ou au bout de la partie ouverte */
          if (UA[q0] < 0.01) { if (COU.sous[R.na[tro]]) fronton(q0, COU.haut[R.na[tro]], -1); } else if (R.dr[IP[q0 - 1]] & TUNNEL && salleDe(q0 - 1) && IP[q0 - 1] !== IP[q0]) fronton(q0, salleDe(q0 - 1), -1);
          if (UA[q1] > LT2 - 0.01) { if (COU.sous[R.nz[tro]]) fronton(q1, COU.haut[R.nz[tro]], 1); } else if (R.dr[IP[q1]] & TUNNEL && salleDe(q1)) fronton(q1, salleDe(q1), 1);
        }
        q0 = q1;
      }
    }
    /* le point que rend r.sol est-il sur une route (chaussée, trottoir, accotement, embouchure), ou sur le sol naturel ? */
    function plate(s) { return s.noeud >= 0 || s.type === 'chaussee' || s.type === 'marquage' || s.type === 'trottoir' || s.type === 'accotement'; }
    /* dessus d’une galerie au point (x, z), sa chaussée étant à y : le mur de tête, le terrain s’il est plus haut, ou juste sous la route qui passe par-dessus */
    function toit(x, z, y, hc) {
      var h = Math.max(6.6, hc + 0.4), n = r.terrain(x, z) - y, i;
      if (n === n) h = Math.max(h, Math.min(9, n - 0.05));
      for (i = 0; i < 5; i++) {
        kl.t = -1; r.sol(x + (i === 1 ? 3 : i === 2 ? -3 : 0), z + (i === 3 ? 3 : i === 4 ? -3 : 0), y + 14, sl, kl);
        if (plate(sl) && !sl.tunnel && sl.y > y + 3.8) h = Math.min(h, sl.y - y - 0.25);
      }
      return Math.max(h, hc + 0.1);
    }
    /* dehors d’une galerie que la terre ne recouvre pas : deux murs, un toit, et la terre qui revient au pied des murs. Autour d’un carrefour souterrain, la coquille commune s’en charge */
    var CO = new Float64Array(NQ * 12), NUE = new Uint8Array(NQ), VC = new Int32Array(NQ);
    function coque(q0, q1) {
      var q, k, l, i, j, o, c, e, x, X, Z, y, hc, n, tu = R.tu[tro] ? r.index.tunnels[R.tu[tro] - 1] : null, z = tu && (tu.nom === 'Passage couvert' || tu.lampes === 'led') ? Z_BETON : Z_MOELLON, une = false;
      /* CO : par section, de gauche à droite : écart du mur gauche, du mur droit ; terrain au pied gauche, au milieu, au pied droit ; toit aux trois mêmes endroits ; terrain à 1,8 m et 3,6 m de chaque mur */
      for (q = q0; q <= q1; q++) {
        NUE[q] = 0; if (COU.pres[IP[q]] && (q === q0 || COU.pres[IP[q - 1]])) continue;
        o = q * 12; y = SY[q]; hc = clef(IP[q], tro);
        for (c = 0; c < 2; c++) {
          x = c ? LD[q] + AD[q] : LG[q] + AG[q];
          for (e = 0.15; e < 0.8; e += 0.2) { X = SX[q] + RX[q] * (c ? 1 : -1) * (x + e); Z = SZ[q] + RZ[q] * (c ? 1 : -1) * (x + e); kl.t = -1; r.sol(X, Z, y + 0.8, sl, kl); if (plate(sl) && (sl.noeud >= 0 || sl.t !== tro) && Math.abs(sl.y - y) < 2.5) break; }
          CO[o + c] = Math.min(0.5, e - 0.2);
        }
        for (i = 0; i < 3; i++) {
          x = lieu3(q, i); X = SX[q] + RX[q] * x; Z = SZ[q] + RZ[q] * x; n = r.terrain(X, Z) - y; if (n !== n) n = 0;
          CO[o + 2 + i] = n; if (n < 7.2) NUE[q] = 1; CO[o + 5 + i] = toit(X, Z, y, hc);
        }
        for (i = 0; i < 4; i++) { x = i < 2 ? lieu3(q, 0) - 1.8 * (i + 1) : lieu3(q, 2) + 1.8 * (i - 1); X = SX[q] + RX[q] * x; Z = SZ[q] + RZ[q] * x; n = r.terrain(X, Z) - y; kl.t = -1; r.sol(X, Z, y + 0.8, sl, kl); CO[o + 8 + i] = n !== n || plate(sl) && Math.abs(sl.y - y) < 4 ? 99 : n + 0.03; }
        une = une || NUE[q];
      }
      if (!une) return;
      function lieu3(q, i) { return i === 0 ? -(LG[q] + AG[q]) - Math.max(0.05, CO[q * 12]) : i === 2 ? LD[q] + AD[q] + Math.max(0.05, CO[q * 12 + 1]) : (LD[q] + AD[q] - LG[q] - AG[q]) / 2; }
      function P(q, x, h, nx, nh, zo, v) { var t = travers(q, x); return som(E, SX[q] + RX[q] * x + TX[q] * t, SY[q] + h, SZ[q] + RZ[q] * x + TZ[q] * t, RX[q] * nx, nh, RZ[q] * nx, zo, UA[q], v, Math.max(0, h)); }
      var b0 = E.b0, b2 = E.b2; E.b0 = 255; E.b2 = 0; E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0;
      for (q = q0; q <= q1; q++) {
        VC[q] = E.n; o = q * 12; if (!NUE[q] && !(q > q0 && NUE[q - 1]) && !(q < q1 && NUE[q + 1])) continue;
        P(q, lieu3(q, 0), -0.8, -1, 0, z, -0.8); P(q, lieu3(q, 0), CO[o + 5], -1, 0, z, CO[o + 5]);
        P(q, lieu3(q, 2), -0.8, 1, 0, z, -0.8); P(q, lieu3(q, 2), CO[o + 7], 1, 0, z, CO[o + 7]);
        for (i = 0; i < 3; i++) P(q, lieu3(q, i), CO[o + 5 + i], 0, 1, Z_BETON, lieu3(q, i));
        for (c = 0; c < 2; c++) for (i = 0; i < 3; i++) { x = lieu3(q, c * 2) + (c ? 1.8 : -1.8) * i; n = i ? CO[o + 7 + c * 2 + i] : CO[o + 2 + c * 2] + 0.05; P(q, x, n > 90 ? 0 : i ? n : Math.min(n, CO[o + 5 + c * 2] + 0.05), 0, 1, Z_TALUS, x); }
      }
      function pave(gr, l, a, b, c2, d) { tri(E, gr, l, a, b, c2); tri(E, gr, l, a, c2, d); }
      for (l = 0; l < 3; l++) for (q = q0; q < q1; q = k) {
        k = suivant(q, q1, PASL[l]); if (!NUE[q] && !NUE[k]) continue; if (COU.pres[IP[q]]) continue;
        i = VC[q]; j = VC[k]; if (E.n <= j || j === i) continue;
        var og = false, od = false, m; for (m = q; m < k; m++) { if (!R.bg[IP[m]]) og = true; if (!R.bd[IP[m]]) od = true; }
        if (!og && CO[q * 12] > 0.04 && CO[k * 12] > 0.04) pave(MURS, l, i, i + 1, j + 1, j);
        if (!od && CO[q * 12 + 1] > 0.04 && CO[k * 12 + 1] > 0.04) pave(MURS, l, i + 2, j + 2, j + 3, i + 3);
        for (m = 4; m < 6; m++) pave(MURS, l, i + m, i + m + 1, j + m + 1, j + m);
        if (l < 2) for (c = 0; c < 2; c++) for (m = 0; m < 2; m++) {
          if (c ? od : og) continue; if (CO[q * 12 + 8 + c * 2 + m] > 90 || CO[k * 12 + 8 + c * 2 + m] > 90) break;
          e = 7 + c * 3 + m; if (c) pave(SOL, l, i + e, i + e + 1, j + e + 1, j + e); else pave(SOL, l, i + e, j + e, j + e + 1, i + e + 1);
        }
      }
      E.b0 = b0; E.b2 = b2;
    }
    /*
     * La coque d’un carrefour souterrain et du départ de ses galeries : leur contour commun, un mètre derrière les parois, tracé sur une grille ; un mur vu des deux côtés et un toit.
     * Rien ne reste ouvert entre une galerie et sa voisine, et de dehors on voit un ouvrage plein.
     */
    function coquille(n, led) {
      var c = r.noeud(n), L = COU.autour[n], H = 2.5, K = 13, m = 2 * K + 1, CX = Math.round(c.x / H) * H, CZ = Math.round(c.z / H) * H, VS = [], V = new Float64Array(m * m), Y = new Float64Array(m * m), T = new Float64Array(m * m), i, j, k, l, x, z, yc, hc, cou, lat, ouv, a, b, g, h;
      /* distance signée à l’extérieur de la coque : positive dedans. cou : distance aux parois, comptée depuis le plan d’une bouche s’il est plus près ; lat : aux parois seules ; ouv : à une route à ciel ouvert */
      function champ(x, z) {
        var i, k, p, t, ax, az, dx, dz, l2, f, e, de, u, v, tu, yk, dans = false;
        cou = ouv = lat = 99; yc = c.y; hc = COU.haut[n] + 0.15;
        for (i = 0; i < L.length; i += 2) {
          p = L[i]; t = L[i + 1]; ax = x - B.x[p]; az = z - B.z[p]; dx = B.x[p + 1] - B.x[p]; dz = B.z[p + 1] - B.z[p]; l2 = dx * dx + dz * dz; if (!l2) continue;
          f = (ax * dx + az * dz) / l2; tu = R.dr[p] & TUNNEL; u = COU.tete[p]; l2 = Math.sqrt(l2);
          if (!tu && u & 4 || f < (u & 1 ? -2 : -0.35) || f > (u & 2 ? 3 : 1.35)) continue;
          e = (az * dx - ax * dz) / l2; de = Math.abs(e) - (e < 0 ? R.lg[p] + R.ag[p] : R.ld[p] + R.ad[p]) * 0.05;
          if (!tu) { if (de < ouv) ouv = de; continue; }
          v = de; if (u & 1) v = Math.max(v, 1 - f * l2); if (u & 2) v = Math.max(v, 1 - (1 - f) * l2);
          if (v < cou) { cou = v; lat = de; yc = B.y[p] + (B.y[p + 1] - B.y[p]) * borne(f, 0, 1); hc = clef(p, t); }
        }
        for (t = 0; t < VS.length; t++) {
          var c2 = VS[t].c, C = c2.contours, F = VS[t].F, S = c2.sommets;
          for (k = 0, de = 99, dans = false; k < C.length; k++) for (i = 0; i < C[k].length; i++) {
            u = C[k][i]; v = C[k][(i + 1) % C[k].length]; dx = F[v * 2] - F[u * 2]; dz = F[v * 2 + 1] - F[u * 2 + 1]; ax = x - F[u * 2]; az = z - F[u * 2 + 1];
            if ((F[u * 2 + 1] > z) !== (F[v * 2 + 1] > z) && ax < dx * az / dz) dans = !dans;
            l2 = dx * dx + dz * dz; f = l2 ? borne((ax * dx + az * dz) / l2, 0, 1) : 0; ax -= dx * f; az -= dz * f; e = Math.sqrt(ax * ax + az * az); if (e < de) { de = e; yk = S[u * 3 + 1] + (S[v * 3 + 1] - S[u * 3 + 1]) * f; }
          }
          if (dans) de = -de; if (de < cou) { cou = lat = de; yc = yk; hc = COU.haut[VS[t].n] + 0.15; }
        }
        return Math.min(1 - cou, ouv - 0.05);
      }
      /* ce carrefour, et les autres salles à moins de 60 m */
      for (k = 0; k < COU.sous.length; k++) if (COU.sous[k]) { a = r.noeud(k); if (Math.abs(a.y - c.y) < 7 && Math.pow(a.x - c.x, 2) + Math.pow(a.z - c.z, 2) < 3600) { b = r.carrefour(k); a = { n: k, x: a.x, z: a.z, c: b, F: pieds(k, b) }; if (k === n) VS.unshift(a); else VS.push(a); } }
      for (j = 0; j < m; j++) for (i = 0; i < m; i++) {
        x = CX + (i - K) * H; z = CZ + (j - K) * H; k = j * m + i; V[k] = champ(x, z) || 1e-4; Y[k] = yc; T[k] = V[k] > -3 ? yc + toit(x, z, yc, hc) : yc + 6.6;
      }
      function fondDe(x, z, y) { kl.t = -1; r.sol(x, z, y + 0.8, sl, kl); return (Math.abs(sl.y - y) < 1.5 ? Math.min(y, sl.y) : y) - 0.12; }
      function entre(p, q, f) { return p.map(function (v, i) { return v + (q[i] - v) * f; }); }
      function mur(p, q, s2, dehors) {
        var dx = q[0] - p[0], dz = q[1] - p[1], ln = Math.sqrt(dx * dx + dz * dz); if (ln < 0.02) return;
        var nx = dz / ln * s2, nz = -dx / ln * s2, u = Math.abs(nz) > Math.abs(nx) ? p[0] - X0 : p[1] - Z0;
        E.b2 = dehors ? 0 : 1 | led; E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0;
        function bas(f, v) { E.b0 = dehors ? 255 : clarte(f[0], f[2], f[1]); return som(E, f[0], f[2] - 0.8, f[1], nx, 0, nz, Z_BETON, v, -0.8, 0); }
        function cime(f, v) { return som(E, f[0], f[3], f[1], nx, 0, nz, Z_BETON, v, f[3] - f[2], f[3] - f[2]); }
        var pb = bas(p, u), pc = cime(p, u); quad(MURS, pb, bas(q, u + ln), cime(q, u + ln), pc, dehors ? 2 : 1);
        if (!dehors) return;
        /* la terre, au pied du mur : le sol y est percé jusqu’à trois mètres */
        var tx = dx / ln, tz = dz / ln, V2 = [], i2, f2, w2, x2, z2, h2;
        for (i2 = 0; i2 < 4; i2++) {
          f2 = i2 === 0 || i2 === 3 ? p : q; w2 = i2 < 2 ? 0 : 2.7; x2 = f2[0] + nx * w2 + tx * (i2 === 2 ? 0.6 : i2 === 3 ? -0.6 : 0); z2 = f2[1] + nz * w2 + tz * (i2 === 2 ? 0.6 : i2 === 3 ? -0.6 : 0); h2 = r.terrain(x2, z2);
          kl.t = -1; r.sol(x2, z2, f2[2] + 0.8, sl, kl); if (h2 !== h2 || h2 > f2[3] + 0.5 || w2 && plate(sl) && Math.abs(sl.y - f2[2]) < 4) return;
          V2.push(som(E, x2, h2 + 0.04, z2, 0, 1, 0, Z_TALUS, x2 - X0, z2 - Z0, 1));
        }
        quad(SOL, V2[0], V2[1], V2[2], V2[3], 1);
      }
      for (j = 0; j < m - 1; j++) for (i = 0; i < m - 1; i++) {
        x = CX + (i - K + 0.5) * H; z = CZ + (j - K + 0.5) * H; l = Math.pow(x - c.x, 2) + Math.pow(z - c.z, 2); if (l > 900) continue;
        for (k = 1; k < VS.length && Math.pow(x - VS[k].x, 2) + Math.pow(z - VS[k].z, 2) >= l; k++) ; if (k < VS.length) continue;       // une case, un seul carrefour : le plus proche
        var I = [j * m + i, j * m + i + 1, (j + 1) * m + i + 1, (j + 1) * m + i], Q = [], M2 = [], d0 = -1, sort = null, nu;
        for (k = 0; k < 4; k++) if (V[I[k]] > 0) { d0 = k; break; }
        if (d0 < 0) continue;
        for (k = 0; k < 4; k++) {
          a = I[(d0 + k) % 4]; b = I[(d0 + k + 1) % 4]; x = CX + (a % m - K) * H; z = CZ + ((a - a % m) / m - K) * H;
          if (V[a] > 0) Q.push([x, z, Y[a], T[a]]);
          if (V[a] > 0 === V[b] > 0) continue;
          g = V[a] / (V[a] - V[b]); h = [x + ((b % m) - (a % m)) * H * g, z + ((b - b % m) / m - (a - a % m) / m) * H * g, Y[a] + (Y[b] - Y[a]) * g, T[a] + (T[b] - T[a]) * g]; Q.push(h);
          if (V[a] > 0) sort = h; else if (sort) { M2.push([sort, h]); sort = null; }
        }
        if (Q.length < 3) continue;
        nu = 0; for (k = 0; k < 4; k++) { a = I[k]; g = r.terrain(CX + (a % m - K) * H, CZ + ((a - a % m) / m - K) * H) - Y[a]; if (!(g > 7.2)) nu = 1; }
        for (k = 0; k < M2.length; k++) {
          /* devant une bouche, le contour traverse le passage : on l’arrête aux parois */
          a = M2[k][0]; b = M2[k][1]; champ(a[0], a[1]); x = lat; champ(b[0], b[1]); z = lat; if (x < 0.1 && z < 0.1) continue;
          if (x < 0.1) a = entre(b, a, (z - 0.1) / (z - x)); else if (z < 0.1) b = entre(a, b, (x - 0.1) / (x - z));
          x = (a[0] + b[0]) / 2; z = (a[1] + b[1]) / 2;
          kl.t = -1; r.sol(x, z, a[2] + 0.8, sl, kl); if ((sl.type === 'chaussee' || sl.type === 'marquage') && !(sl.noeud >= 0 ? COU.sous[sl.noeud] : sl.tunnel) && Math.abs(sl.y - a[2]) < 2.5) continue;
          g = (b[1] - a[1]) * (Q[0][0] - x) - (b[0] - a[0]) * (Q[0][1] - z) > 0 ? 1 : -1;                                                  // vers l’intérieur : du côté du premier coin
          mur(a, b, g, false); if (nu) mur(a, b, -g, true);
        }
        for (g = 0; g <= nu; g++) {
          E.b2 = g ? 0 : 1 | led; E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0; h = E.n;
          for (k = 0; k < Q.length; k++) { E.b0 = g ? 255 : Q[k][4] = clarte(Q[k][0], Q[k][2], Q[k][1]); som(E, Q[k][0], Q[k][3] - (g ? 0 : 0.03), Q[k][1], 0, g ? 1 : -1, 0, Z_BETON, Q[k][0] - X0, Q[k][1] - Z0, 3.5); }
          for (k = 1; k < Q.length - 1; k++) for (l = 0; l < (g ? 3 : 2); l++) if (g) tri(E, MURS, l, h, h + k + 1, h + k); else tri(E, MURS, l, h, h + k, h + k + 1);
        }
        /* un sol de béton, dix centimètres sous la chaussée : entre deux trottoirs qui ne se touchent pas */
        E.b2 = 1 | led; E.a0 = 0; E.a1 = 60; E.a2 = E.a3 = 0; h = E.n;
        for (k = 0; k < Q.length; k++) Q[k][3] = fondDe(Q[k][0], Q[k][1], Q[k][2]);
        for (k = 0; k < Q.length; k++) { E.b0 = Q[k][4]; som(E, Q[k][0], Q[k][3], Q[k][1], 0, 1, 0, Z_TROTTOIR, Q[k][0] - X0, Q[k][1] - Z0, 3); }
        for (k = 1; k < Q.length - 1; k++) for (l = 0; l < 2; l++) tri(E, ROUTE, l, h, h + k + 1, h + k);
      }
    }
    /* le mur plein entre le cintre d’une galerie et la dalle de la salle où elle débouche ; sens : le côté d’où on le voit, le long du tronçon */
    function fronton(q, haut, sens) {
      var g = -(LG[q] + AG[q]) - 0.05, d = LD[q] + AD[q] + 0.05, i, V = [], O = [], k = haut + 0.6;
      profilVoute(q);
      for (i = 0; i < 13; i++) {
        V.push([CU[i * 2], CU[i * 2 + 1]]);
        O.push(i === 0 ? [g, -0.6] : i === 1 ? [g, CU[3]] : i === 11 ? [d, CU[23]] : i === 12 ? [d, -0.6] : [g + (d - g) * (i - 2) / 8, k]);
      }
      E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0; E.b0 = SJ[q];
      function P(p) { var t = travers(q, p[0]); return som(E, SX[q] + RX[q] * p[0] + TX[q] * t, SY[q] + p[1] + PT[q] * t, SZ[q] + RZ[q] * p[0] + TZ[q] * t, TX[q] * sens, 0, TZ[q] * sens, Z_BETON, p[0], p[1], Math.max(0, p[1])); }
      for (i = 0; i < 12; i++) quad(MURS, P(V[i]), P(O[i]), P(O[i + 1]), P(V[i + 1]), 2);
    }

    /* peinture en travers de la route : une bande de chaussée redessinée par-dessus, avec son dessin. u0..u1, d0..d1 */
    function peinture(t, u0, u1, d0, d1, genre, inverse) {
      var i, a = E.n, u, d, n, k, dp = drapeaux(B.debut[t] + borne(Math.round((u0 + u1) * 0.5 / B.pas[t]), 0, R.nb[t] - 1));      // 8 : lampes blanches, 16 : sous un tunnel
      for (i = 0; i < 4; i++) {
        u = i < 2 ? u0 : u1; d = i === 0 || i === 3 ? d0 : d1;
        r.lire(t, u, s); n = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1; var tx = s.tx / n, tz = s.tz / n;
        E.a0 = borne(s.lg * 20, 0, 255); E.a1 = borne(s.ld * 20, 0, 255); E.a2 = 255 * HOG[1]; E.a3 = 255 * HOD[1]; E.b0 = SJ[1]; E.b2 = genre | (dp & 8) | (dp & 1) << 4; E.b3 = (R.rv[t] ? 4 : 0) | (R.mq[t] & 3);
        som(E, s.x - tz * d, s.y + d * s.devers + 0.004, s.z + tx * d, s.devers * tz - s.pente * tx, 1, -s.devers * tx - s.pente * tz, Z_PEINTURE, u, d, inverse ? u1 - u : u - u0);
      }
      for (k = 0; k < 2; k++) { tri(E, ROUTE, k, a, a + 1, a + 2); tri(E, ROUTE, k, a, a + 2, a + 3); }
    }
    var passagesDe = {};
    passages(r).forEach(function (p) { (passagesDe[p.t] = passagesDe[p.t] || []).push(p.u); });
    function marques(t, i0, i1) {
      var L = (R.nb[t] - 1) * B.pas[t], u0 = i0 * B.pas[t], u1 = i1 * B.pas[t], l = passagesDe[t], i, n, g;
      if (l) for (i = 0; i < l.length; i++) if (l[i] >= u0 && l[i] < u1) { r.lire(t, l[i], s); peinture(t, l[i] - 1.5, l[i] + 1.5, -s.lg + 0.25, s.ld - 0.25, 1); }
      if (R.cl[t] === 2 || !R.mq[t]) return;
      /* fin d’une route qui n’est pas celle qui passe : stop, ou cédez-le-passage */
      if (i1 === R.nb[t] - 1 && B.suite[t * 2 + 1] < 0 && R.vd[t]) { n = R.nz[t]; g = R.ng[n]; if (g >= 1 && g <= 4) { r.lire(t, L - 0.9, s); peinture(t, L - 1.15, L - 0.65, R.vi[t] ? 0.08 : -s.lg + 0.2, s.ld - 0.2, g === 2 || g === 1 ? 3 : 2); } }
      if (i0 === 0 && B.suite[t * 2] < 0 && R.vi[t]) { n = R.na[t]; g = R.ng[n]; if (g >= 1 && g <= 4) { r.lire(t, 0.9, s); peinture(t, 0.65, 1.15, -s.lg + 0.2, R.vd[t] ? -0.08 : s.ld - 0.2, g === 2 || g === 1 ? 3 : 2); } }
    }

    /* ================================================================== morceaux */
    function proche(E2, t, i0, i1) {
      var i, serre = 0, sub, n, a = B.debut[t], m = a + ((i0 + i1) >> 1);
      tro = t; fin = true; cible(E2, B.x[m], B.z[m]);
      for (i = i0; i <= i1; i++) serre = Math.max(serre, Math.abs(B.courbure[a + i]));
      sub = serre > 0.035 ? 2 : 1;
      PASL[1] = 2 * sub; PASL[2] = 4 * sub;
      n = nSec = sections(t, i0, i1, 1 / sub);
      chaussee(n); bord(n, -1); bord(n, 1); voute(n); marques(t, i0, i1);
      return E;
    }
    function loin(E2, t, i0, i1) {
      var n, a = B.debut[t], m = a + ((i0 + i1) >> 1), d = i1 - i0;
      tro = t; fin = false; cible(E2, B.x[m], B.z[m]);
      PASL[1] = 2; PASL[2] = 4;
      n = nSec = Math.max(1, Math.round(d / 4));
      sections(t, i0, i1, d / n);
      chaussee(n); bord(n, -1); bord(n, 1); voute(n);
      return E;
    }

    /* ---------------------------------------------------------------- embouchure d’un carrefour : son maillage, puis ses coins bordés */
    var debNoeud = new Int32Array(R.nxm.length + 1);
    for (var nd = 0; nd < R.nxm.length; nd++) debNoeud[nd + 1] = debNoeud[nd] + R.np[nd];
    /* sous terre : le jour qui parvient en un point (celui de la galerie la plus proche, à cette hauteur), et la couleur des lampes d’un carrefour */
    var sJ = r.nouveau(), kJ = { t: -1, i: 0 };
    function clarte(x, y, z) { kJ.t = -1; return r.proche(x, z, y + 0.5, sJ, kJ) ? JO[B.debut[sJ.t] + Math.min(R.nb[sJ.t] - 1, Math.round(sJ.u / B.pas[sJ.t]))] : 0; }
    /* un anneau et la galerie qui s’y branche n’ont pas toujours les mêmes lampes : la salle prend celles du plus grand nombre */
    function ledDe(n) { for (var C = r.noeud(n).codes, i = 0, q, s = 0; i < C.length; i++) { q = R.tu[C[i] >> 1]; if (q) s += r.index.tunnels[q - 1].lampes === 'led' ? 1 : -1; } return s > 0 ? 8 : 0; }
    function carrefour(E2, n) {
      var c = r.carrefour(n), i, k, l, a, S = c.sommets, T = c.triangles, sb = COU.sous[n];
      if (!S.length) return null;
      fin = true; tro = 0; cible(E2, c.x, c.z); PASL[1] = 2; PASL[2] = 4;
      a = E.n; E.b2 = sb ? 1 | ledDe(n) : 0;
      for (i = 0; i < S.length / 3; i++) { E.b0 = sb ? clarte(S[i * 3], S[i * 3 + 1], S[i * 3 + 2]) : 255; E.a0 = 70; E.a1 = 70; E.a2 = 40; E.a3 = 40; som(E, S[i * 3], S[i * 3 + 1], S[i * 3 + 2], 0, 1, 0, Z_CARREFOUR, S[i * 3] - X0, S[i * 3 + 2] - Z0, 0); }
      for (l = 0; l < 3; l++) for (i = 0; i < T.length; i += 3) {
        var p = T[i], q = T[i + 1], v = T[i + 2], cr = (S[q * 3] - S[p * 3]) * (S[v * 3 + 2] - S[p * 3 + 2]) - (S[q * 3 + 2] - S[p * 3 + 2]) * (S[v * 3] - S[p * 3]);
        if (cr < 0) tri(E, ROUTE, l, a + p, a + q, a + v); else tri(E, ROUTE, l, a + p, a + v, a + q);
      }
      for (k = 0; k < c.contours.length; k++) jupe(c, c.contours[k], a);
      if (sb) cave(c, n); else for (k = 0; k < c.contours.length; k++) coins(c, c.contours[k]);
      return E;
    }
    /* une lèvre de deux mains sous les rubans, le long des bords ouverts : deux lignes brisées ne se touchent jamais tout à fait */
    function jupe(c, C, a) {
      var S = c.sommets, m = C.length, i, p, q, l, x, z, k;
      for (i = 0; i < m; i++) {
        p = C[i]; q = C[(i + 1) % m]; if (c.bords[p]) continue;
        x = S[q * 3] - S[p * 3]; z = S[q * 3 + 2] - S[p * 3 + 2]; l = Math.sqrt(x * x + z * z); if (l < 0.05) continue; x *= 0.18 / l; z *= 0.18 / l; k = E.n;
        kl.t = -1; r.sol((S[p * 3] + S[q * 3]) / 2 + z, (S[p * 3 + 2] + S[q * 3 + 2]) / 2 - x, (S[p * 3 + 1] + S[q * 3 + 1]) / 2 + 0.8, sl, kl); if (sl.noeud >= 0) continue;
        if (E.b2 & 1) E.b0 = clarte(S[p * 3], S[p * 3 + 1], S[p * 3 + 2]);
        som(E, S[p * 3] + z, S[p * 3 + 1] - 0.012, S[p * 3 + 2] - x, 0, 1, 0, Z_CARREFOUR, S[p * 3] + z - X0, S[p * 3 + 2] - x - Z0, 0); som(E, S[q * 3] + z, S[q * 3 + 1] - 0.012, S[q * 3 + 2] - x, 0, 1, 0, Z_CARREFOUR, S[q * 3] + z - X0, S[q * 3 + 2] - x - Z0, 0);
        for (l = 0; l < 2; l++) { tri(E, ROUTE, l, k, k + 1, a + q); tri(E, ROUTE, l, k, a + q, a + p); }
      }
    }
    /* un coin arrondi est traité comme un bord de route sans chaussée ; l’extérieur est à gauche du contour */
    function chez(q, e) { kl.t = -1; r.sol(px(q, e), pz(q, e), SY[q] + 0.8, sl, kl); return (sl.type === 'chaussee' || sl.type === 'marquage') && Math.abs(sl.y - SY[q]) < 1.2; }
    /* le mur d’un coin s’arrête avant la chaussée où son bout tomberait, pilier compris ; ce qui en reste va de la section QD à la section rendue + 1 */
    var QD = 1;
    function duCoin(q, k) { return k ? SZ[q] - RZ[q] * AG[q] + TZ[q] * TG[q] : SX[q] - RX[q] * AG[q] + TX[q] * TG[q]; }
    function rogner(n) {
      for (var bout = 0; bout < 2; bout++) while (n >= QD) {
        var a = bout ? QD + 1 : n, b = bout ? QD : n + 1, xa = duCoin(a, 0), za = duCoin(a, 1), x = duCoin(b, 0) - xa, z = duCoin(b, 1) - za, l = Math.sqrt(x * x + z * z), e, d, y;
        if (l > 0.02) {
          x /= l; z /= l; for (e = 0; e < l + 0.28; e += 0.12) { kl.t = -1; d = Math.min(1, e / l); y = SY[a] + (SY[b] - SY[a]) * d; r.sol(xa + x * e - (RX[a] + (RX[b] - RX[a]) * d) * 0.08, za + z * e - (RZ[a] + (RZ[b] - RZ[a]) * d) * 0.08, y + 0.8, sl, kl); if (sl.type === 'chaussee' && Math.abs(sl.y - y) < 1.2) break; }
          if (e >= l + 0.28) break;
          e -= 0.4;
          if (e > 0.3) { x = xa + x * e - SX[b]; z = za + z * e - SZ[b]; AG[b] = -(x * RX[b] + z * RZ[b]); TG[b] = x * TX[b] + z * TZ[b]; break; }
        }
        if (bout) QD++; else n--;
      }
      return n;
    }
    function facade(q) {
      for (var i = 0, m = r.contacts((duCoin(q, 0) + duCoin(q + 1, 0)) / 2, (duCoin(q, 1) + duCoin(q + 1, 1)) / 2, SY[q], 1.5, contacts); i < m; i++) if (contacts[i].type === 'batiment' && contacts[i].haut > SY[q] + 1) return true;
      return false;
    }
    /* en ville, le trottoir d’un coin a, à ses bouts, la largeur de ceux qu’il relie ; entre les deux il va jusqu’à la façade toute proche, sans passer le centre de l’arrondi, ni quitter le sol de plus d’une marche */
    function trottoirDuCoin(n0, n) {
      var q, k, i, m, o, v, d, mur, dx, dz, ax, az, bx, bz, e, w = [1.5, 1.5];
      for (k = 0; k < 2; k++) if ((v = rubanEn(n0, SX[q = k ? n + 1 : 1], SZ[q])) && trottoir(v.b, R.dr[v.p])) w[k] = borne((v.c < 0 ? R.ag : R.ad)[v.p] * 0.05, 1.5, 5);
      for (q = 1; q <= n + 1; q++) {
        dx = TZ[q]; dz = -TX[q]; mur = 1e9; d = w[0] + (w[1] - w[0]) * ULG[q] / Math.max(0.1, ULG[n + 1]);
        for (i = 0, m = r.contacts(SX[q], SZ[q], SY[q], 5, contacts); i < m; i++) {
          o = contacts[i]; if (o.type !== 'batiment' || o.haut < SY[q] + 1) continue;
          ax = o.ax - SX[q]; az = o.az - SZ[q]; bx = o.bx - o.ax; bz = o.bz - o.az; e = dx * bz - dz * bx; if (Math.abs(e) < 1e-6) continue;
          v = (ax * dz - az * dx) / e; e = (ax * bz - az * bx) / e; if (v >= 0 && v <= 1 && e > 0) mur = Math.min(mur, e);
        }
        if (mur < 5) d = mur + 0.05;
        k = Math.max(1, q - 1); m = Math.min(n + 1, q + 1); v = ((TX[m] - TX[k]) * dx + (TZ[m] - TZ[k]) * dz) / Math.max(0.05, ULG[m] - ULG[k]);
        if (v > 0) d = Math.min(d, Math.max(1.5, 0.95 / v));
        AG[q] = d > 1.5 && Math.abs(r.terrain(SX[q] + dx * d, SZ[q] + dz * d) - SY[q] - BORDURE) > 0.6 ? 1.5 : d;
      }
    }
    function coins(c, C) {
      var m = C.length, i, j, d = 0, b, n, k, S = c.sommets, u, v, st, f, ville = enVille(c.n) ? 64 : 0;
      for (i = 0; i < m; i++) if (c.bords[C[i]] !== c.bords[C[(i + m - 1) % m]]) { d = i; break; }
      for (i = 0; i < m; i = j) {
        b = c.bords[C[(d + i) % m]];
        for (j = i + 1; j < m && c.bords[C[(d + j) % m]] === b; j++) ;
        if (b < 1 || b === 11) continue;
        n = Math.min(j - i, NQ - 4); u = 0;
        for (k = 0; k <= n; k++) {
          var a = C[(d + i + k) % m] * 3, av = C[(d + i + Math.max(0, k - 1)) % m] * 3, ap = C[(d + i + Math.min(n, k + 1)) % m] * 3, q = k + 1, l;
          SX[q] = S[a]; SY[q] = S[a + 1]; SZ[q] = S[a + 2]; TX[q] = S[ap] - S[av]; TZ[q] = S[ap + 2] - S[av + 2]; l = Math.sqrt(TX[q] * TX[q] + TZ[q] * TZ[q]) || 1; TX[q] /= l; TZ[q] /= l;
          PT[q] = (S[ap + 1] - S[av + 1]) / l; RX[q] = -TZ[q]; RZ[q] = TX[q];
          if (k) u += Math.sqrt(Math.pow(S[a] - SX[q - 1], 2) + Math.pow(S[a + 2] - SZ[q - 1], 2));
          ULG[q] = UA[q] = u; LG[q] = 0; AG[q] = b === 1 ? 0.9 : b === 2 ? 1.5 : 0; TG[q] = 0;
          if (b > 2 && r.murs) {                                  // le mur du coin, au pied même que l’on heurte
            var im = debNoeud[c.n] + a / 3, mx3 = r.murs.nx[im] - SX[q], mz3 = r.murs.nz[im] - SZ[q], ea = -(mx3 * RX[q] + mz3 * RZ[q]), eb = mx3 * TX[q] + mz3 * TZ[q];
            if (ea > 0.02 && ea < 6 && Math.abs(eb) < 4) { AG[q] = ea; TG[q] = eb; }
          }
          DV[q] = 0; HG[q] = b === 7 || b === 8 ? 3 : -0.5; SJ[q] = 255; HOG[q] = HOD[q] = 0.2; IP[q] = 0;
        }
        if (b === 2 && ville) trottoirDuCoin(c.n, n);
        /* un mur prolonge le ruban d’à côté : même matière, même hauteur ; une clôture seule à son coin n’est qu’une haie basse */
        QD = 1; PRT = c.n; PRG = i; PRC = JA = JB = 0; basse = b === 9; f = ville | (b === 2 || (ville && b > 2 && b !== 5) ? 16 : 0);
        st = b === 9 ? 5 : Math.floor(hache(Math.floor(SX[1] / 700), Math.floor(SZ[1] / 700), b * 7) * 8);
        if (b > 2) {
          k = n; n = rogner(n); if (n < QD) continue;
          for (l = 0; l < 2; l++) if ((v = rubanEn(c.n, SX[l ? k + 1 : 1], SZ[l ? k + 1 : 1])) && v.b === b) {
            if (l) JB = n === k ? 12 : 0; else JA = QD === 1 ? 12 : 0;
            if (basse) { basse = false; PRT = v.t; PRC = v.c; PRG = Math.floor((v.c < 0 ? UG : UD)[v.p] / FENCE + 0.01); st = 1 + Math.floor(hache(PRT, PRG, PRC + 5) * 8); }
          }
        } else for (l = 0; l < 2; l++) if ((v = rubanEn(c.n, SX[q = l ? n + 1 : 1], SZ[q])) && (R.dr[v.p] & TUNNEL)) {      // au ras d’une bouche, bas-côté et talus partent le long de son fronton, pas dans la galerie
          u = -v.c / Math.sqrt(B.tx[v.p] * B.tx[v.p] + B.tz[v.p] * B.tz[v.p]); TX[q] = u * B.tx[v.p]; TZ[q] = u * B.tz[v.p]; RX[q] = -TZ[q]; RZ[q] = TX[q]; AG[q] = Math.max(AG[q], (v.c < 0 ? R.ag : R.ad)[v.p] * 0.05);
        }
        [SX, SY, SZ, TX, TZ, PT, RX, RZ, ULG, UA, LG, AG, TG, DV, HG, SJ, HOG, HOD].forEach(function (T) { T[QD - 1] = T[QD]; T[n + 2] = T[n + 1]; });
        nSec = n; choisir(-1); enCoin = true;
        for (k = QD - 1; k <= n + 2; k++) {                       // un coin ne déborde pas sur la rue voisine : trottoir, mur et talus s’arrêtent à son bitume
          LC[k] = 1e9; q = b > 2 ? AG[k] + 0.04 : 0.05;
          for (l = b > 2 ? q : 0.3; l < AG[k] + 2.2; l += 0.35) if (chez(k, l)) {
            for (a = Math.max(q, l - 0.35), u = 0; u < 4; u++) { av = (a + l) / 2; if (chez(k, av)) l = av; else a = av; }
            LC[k] = Math.max(q, a - 0.02); if (b < 3) AG[k] = Math.min(AG[k], LC[k]);
            break;
          }
        }
        for (k = 0; k <= n + 2; k++) { HM[k] = 0; IP[k] = -1; }
        for (k = QD; k <= n; k = q) {                             // la façade d’une maison toute proche tient lieu de clôture
          u = b === 9 && facade(k); for (q = k + 1; q <= n && (b === 9 && facade(q)) === u; q++) ;
          if (!u && ULG[q] - ULG[k] < 2.5 && (k > QD || q <= n)) u = true;      // ni le bout qui en dépasserait
          suiteBord(k, q, b | f | (u ? 128 : 0), st);
        }
        enCoin = false;
      }
    }

    /* îlot bombé d’un petit giratoire (rayon de 2,6 m au plus) : la route le tient pour franchissable, on le dessine à la hauteur même où l’on roule */
    var sIl = r.nouveau ? r.nouveau() : {}, kIl = { t: -1 };
    function ilot(E2, x, z, y, ray) {
      var D2 = [ray + 1.2, ray + 0.12, ray, ray - 0.22, ray * 0.55, 0], Y = [], a, k, l, j, t, m, n = 20, c, h, pas2;
      fin = true; tro = 0; cible(E2, x, z);
      function haut(px2, pz2) { kIl.t = -1; r.sol(px2, pz2, y + 0.8, sIl, kIl); return Math.abs(sIl.y - y) < 1.2 ? sIl.y : y; }
      E.b0 = 255; E.b1 = E.b2 = E.b3 = 0;
      for (k = 0; k < 6; k++) {
        m = k === 0 ? Z_CARREFOUR : k < 4 ? Z_BORDURE : Z_TROTTOIR;
        for (l = 0; l < (k === 3 ? 2 : 1); l++) {                 // la bordure et les pavés ne partagent pas leurs sommets
          if (l) m = Z_TROTTOIR;
          a = E.n; Y.push(a);
          for (j = 0; j <= n; j++) {
            t = j * 2 * Math.PI / n; c = Math.cos(t); h = Math.sin(t);
            E.a0 = m === Z_TROTTOIR ? 0 : 70; E.a1 = m === Z_TROTTOIR ? 255 : 70; E.a2 = E.a3 = m === Z_CARREFOUR ? 40 : 0;
            pas2 = haut(x + c * D2[k], z + h * D2[k]) + (k === 0 ? -0.02 : k === 1 ? 0 : k === 2 ? 0.02 : 0.012);
            if (m === Z_CARREFOUR) som(E, x + c * D2[k], pas2, z + h * D2[k], 0, 1, 0, m, x + c * D2[k] - X0, z + h * D2[k] - Z0, 0);
            else if (m === Z_BORDURE) som(E, x + c * D2[k], pas2, z + h * D2[k], c * (k === 1 ? 0.7 : 0.15), 1, h * (k === 1 ? 0.7 : 0.15), m, t * ray, 0.12 + ray - D2[k], 9);
            else som(E, x + c * D2[k], pas2, z + h * D2[k], c * 0.08, 1, h * 0.08, m, c * D2[k] + 8, h * D2[k] + 4, 12);
          }
        }
      }
      /* anneaux : bitume (0-1), bordure (1-2-3), pavés (3 bis-4-5) */
      function anneau(e, i2) { for (var o = 0; o < n; o++) for (var g = 0; g < 3; g++) { tri(E, ROUTE, g, e + o, i2 + o, e + o + 1); tri(E, ROUTE, g, i2 + o, i2 + o + 1, e + o + 1); } }
      a = E.n;                                                    // bord intérieur du bitume : même place que le pied de la bordure
      for (j = 0; j <= n; j++) { var q = (Y[1] + j) * 4; som(E, E.P[q] + E.Q[q] * CEL + E.x0, E.P[q + 1], E.P[q + 2] + E.Q[q + 1] * CEL + E.z0, 0, 1, 0, Z_CARREFOUR, 0, 0, 0); }
      anneau(Y[0], a); anneau(Y[1], Y[2]); anneau(Y[2], Y[3]); anneau(Y[4], Y[5]); anneau(Y[5], Y[6]);
      return E;
    }

    function quad(gr, a1, b1, c1, d1, l1) {                   // orienté d’après la normale du premier sommet
      var pa = a1 * 4, pb = b1 * 4, pc = c1 * 4, X = function (o) { return E.P[o] + E.Q[o] * CEL; }, W = function (o) { return E.P[o + 2] + E.Q[o + 1] * CEL; };
      var x1 = X(pb) - X(pa), y1 = E.P[pb + 1] - E.P[pa + 1], z1 = W(pb) - W(pa), x2 = X(pc) - X(pa), y2 = E.P[pc + 1] - E.P[pa + 1], z2 = W(pc) - W(pa);
      var s1 = (y1 * z2 - z1 * y2) * E.N[pa] + (z1 * x2 - x1 * z2) * E.N[pa + 1] + (x1 * y2 - y1 * x2) * E.N[pa + 2];
      for (var l2 = 0; l2 <= l1; l2++) { if (s1 > 0) { tri(E, gr, l2, a1, b1, c1); tri(E, gr, l2, a1, c1, d1); } else { tri(E, gr, l2, a1, c1, b1); tri(E, gr, l2, a1, d1, c1); } }
    }
    /* point où commence, vu du carrefour, la paroi du côté b (0 gauche, 1 droite) de la galerie de bout c ; −1 : aucune à moins de vingt mètres */
    function boutDeParoi(c, b) {
      for (var t = c >> 1, m = R.nb[t] - 1, T = b ? R.bd : R.bg, k = 0; k < m && k * B.pas[t] < 20; k++) if (T[(c & 1) ? B.debut[t] + m - 1 - k : B.debut[t] + k] > 2) return (c & 1) ? B.debut[t] + m - k : B.debut[t] + k;
      return -1;
    }
    /* pied des parois autour de l’embouchure du nœud n : là où l’on heurte le mur, ou le bord du bitume là où il n’y en a pas */
    function pieds(n, c) {
      for (var S = c.sommets, m = S.length / 3, W = r.murs, j0 = debNoeud[n], F = [], i = 0, x, z; i < m; i++) {
        x = W ? W.nx[j0 + i] : S[i * 3]; z = W ? W.nz[j0 + i] : S[i * 3 + 2];
        if (c.bords[i] < 1 && !(c.bords[(i + m - 1) % m] > 0) || Math.abs(x - S[i * 3]) > 5 || Math.abs(z - S[i * 3 + 2]) > 5) { x = S[i * 3]; z = S[i * 3 + 2]; }
        F.push(x, z);
      }
      return F;
    }
    /* carrefour souterrain : des parois au pied des murs que l’on heurte et une dalle à sa mesure ; les galeries y débouchent par leur fronton, ou par leur propre salle */
    function cave(c, n) {
      var S = c.sommets, T = c.triangles, W = r.murs, haut = COU.haut[n], i, k, l, K, a, b, F = pieds(n, c), N = [], G = [], mx3 = 0, mz3 = 0, m = S.length / 3, u = 0, led = ledDe(n), C = r.noeud(n).codes, CL = [], lx, lz, ln, q;
      for (i = 0; i < m; i++) { mx3 += S[i * 3] / m; mz3 += S[i * 3 + 2] / m; N.push(0, 0); CL.push(clarte(S[i * 3], S[i * 3 + 1], S[i * 3 + 2])); }
      E.b1 = 0; E.b2 = 1 | led; E.b3 = 0;
      function pose(i, x, y, z, nx, ny, nz, mat, u, v, w) { E.b0 = CL[i]; return som(E, x, y, z, nx, ny, nz, mat, u, v, w); }      // éclairé comme le sommet i du carrefour
      for (k = 0; k < c.contours.length; k++) for (K = c.contours[k], i = 0; i < K.length; i++) {
        a = K[i]; b = K[(i + 1) % K.length];
        lx = S[b * 3 + 2] - S[a * 3 + 2]; lz = S[a * 3] - S[b * 3]; ln = Math.sqrt(lx * lx + lz * lz); if (ln > 0.01) { lx /= ln; lz /= ln; N[a * 2] += lx; N[a * 2 + 1] += lz; N[b * 2] += lx; N[b * 2 + 1] += lz; }      // vers l’extérieur : à gauche du contour
        if (c.bords[a] < 1) continue;
        var ax = F[a * 2], az = F[a * 2 + 1], bx = F[b * 2], bz = F[b * 2 + 1], ya = S[a * 3 + 1], yb = S[b * 3 + 1]; lx = bz - az; lz = ax - bx; ln = Math.sqrt(lx * lx + lz * lz); if (ln < 0.01) continue;
        lx /= ln; lz /= ln; if (lx * (S[a * 3] + S[b * 3] - ax - bx) + lz * (S[a * 3 + 2] + S[b * 3 + 2] - az - bz) + 0.02 * (lx * (mx3 - ax) + lz * (mz3 - az)) < 0) { lx = -lx; lz = -lz; }
        E.a0 = 0; E.a1 = 60; E.a2 = E.a3 = 0;
        quad(ROUTE, pose(a, S[a * 3], ya, S[a * 3 + 2], 0, 1, 0, Z_TROTTOIR, u, 0, 3), pose(b, S[b * 3], yb, S[b * 3 + 2], 0, 1, 0, Z_TROTTOIR, u + ln, 0, 3), pose(b, bx, yb + 0.05, bz, 0, 1, 0, Z_TROTTOIR, u + ln, 0.9, 3), pose(a, ax, ya + 0.05, az, 0, 1, 0, Z_TROTTOIR, u, 0.9, 3), 2);
        E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0; q = haut + 0.6;
        quad(MURS, pose(a, ax - lx * 0.02, ya - 0.2, az - lz * 0.02, lx, 0, lz, Z_BETON, u, -0.2, 0), pose(b, bx - lx * 0.02, yb - 0.2, bz - lz * 0.02, lx, 0, lz, Z_BETON, u + ln, -0.2, 0), pose(b, bx - lx * 0.02, yb + q, bz - lz * 0.02, lx, 0, lz, Z_BETON, u + ln, q, q), pose(a, ax - lx * 0.02, ya + q, az - lz * 0.02, lx, 0, lz, Z_BETON, u, q, q), 2);
        u += ln;
      }
      /* la paroi d’une galerie ne commence pas toujours au pied de celle du carrefour : un pan de mur, vu des deux côtés, les relie */
      function bouts(n, c) {                                       // les bouts de parois du carrefour n
        for (var L = [], F = pieds(n, c), k = 0, i, K; k < c.contours.length; k++) for (K = c.contours[k], i = 0; i < K.length; i++) if (c.bords[K[i]] > 0 !== c.bords[K[(i + K.length - 1) % K.length]] > 0) L.push([F[K[i] * 2], F[K[i] * 2 + 1], c.sommets[K[i] * 3 + 1], n]);
        return L;
      }
      if (W) {
        var ici = bouts(n, c), galeries = [], ailleurs = [], p;
        for (l = 0; l < C.length; l++) {
          for (b = 0; b < 2; b++) { p = boutDeParoi(C[l], b); if (p >= 0) galeries.push([(b ? W.dx : W.gx)[p] + W.ox, (b ? W.dz : W.gz)[p] + W.oz, B.y[p], -1 - l * 2 - b]); }
          a = C[l] >> 1; a = (C[l] & 1) ? R.na[a] : R.nz[a]; if (a !== n && COU.sous[a]) ailleurs = ailleurs.concat(bouts(a, r.carrefour(a)));
        }
        ici.forEach(function (P) { relier(P, galeries.concat(ailleurs)); });
        galeries.forEach(function (P) { relier(P, ici.concat(galeries)); });
      }
      function surRuban(x, z, y) { kl.t = -1; return r.proche(x, z, y + 0.5, sm, kl) && sm.dist * sm.dist - sm.d * sm.d < 0.01 && Math.abs(sm.d) < (sm.d > 0 ? sm.ld : sm.lg) - 0.01; }
      function relier(P, L) {
        var ln = 6.5, Q = null, i, d, s2, ya, x, z;
        for (i = 0; i < L.length; i++) { d = Math.pow(L[i][0] - P[0], 2) + Math.pow(L[i][1] - P[1], 2); if (L[i] !== P && Math.abs(L[i][2] - P[2]) < 2 && d < ln) { ln = d; Q = L[i]; } }
        ln = Math.sqrt(ln); if (!Q || ln < 0.03) return;
        ya = P[2]; d = haut + 0.6; E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0; E.b0 = clarte(P[0], ya, P[1]);
        var ex = (Q[0] - P[0]) / ln, ez = (Q[1] - P[1]) / ln, x0 = P[0], z0 = P[1], x1 = Q[0], z1 = Q[1]; if (!surRuban(x0 - ex * 0.05, z0 - ez * 0.05, ya)) { x0 -= ex * 0.05; z0 -= ez * 0.05; } if (!surRuban(x1 + ex * 0.05, z1 + ez * 0.05, ya)) { x1 += ex * 0.05; z1 += ez * 0.05; }        // il mord un peu sur les deux parois, jamais sur la chaussée
        for (s2 = -1; s2 <= 1; s2 += 2) { x = -ez * s2; z = ex * s2; quad(MURS, som(E, x0, ya - 0.6, z0, x, 0, z, Z_BETON, 0, -0.6, 0), som(E, x1, ya - 0.6, z1, x, 0, z, Z_BETON, ln, -0.6, 0), som(E, x1, ya + d, z1, x, 0, z, Z_BETON, ln, d, d), som(E, x0, ya + d, z0, x, 0, z, Z_BETON, 0, d, d), 2); }
      }
      /* la dalle : le dessin du carrefour, élargi jusqu’à quarante centimètres derrière ses parois ; un peu plus haute que celles des galeries, qui la recouvrent */
      E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0; a = E.n; haut += 0.15;
      for (i = 0; i < m; i++) pose(i, S[i * 3], S[i * 3 + 1] + haut, S[i * 3 + 2], 0, -1, 0, Z_BETON, S[i * 3] - mx3, S[i * 3 + 2] - mz3, 3.5);
      for (i = 0; i < m; i++) { ln = Math.sqrt(N[i * 2] * N[i * 2] + N[i * 2 + 1] * N[i * 2 + 1]) || 1; G.push(pose(i, F[i * 2] + N[i * 2] / ln * 0.4, S[i * 3 + 1] + haut, F[i * 2 + 1] + N[i * 2 + 1] / ln * 0.4, 0, -1, 0, Z_BETON, F[i * 2] - mx3, F[i * 2 + 1] - mz3, 3.5)); }
      function dessous(i, j, k) {
        var P = E.P, x = function (o) { return P[o * 4] + E.Q[o * 4] * CEL; }, z = function (o) { return P[o * 4 + 2] + E.Q[o * 4 + 1] * CEL; }, d = (x(j) - x(i)) * (z(k) - z(i)) - (z(j) - z(i)) * (x(k) - x(i));
        if (Math.abs(d) > 1e-4) for (var l2 = 0; l2 < 3; l2++) tri(E, MURS, l2, i, d > 0 ? j : k, d > 0 ? k : j);
      }
      for (i = 0; i < T.length; i += 3) dessous(a + T[i], a + T[i + 1], a + T[i + 2]);
      for (k = 0; k < c.contours.length; k++) for (K = c.contours[k], i = 0; i < K.length; i++) { l = K[i]; b = K[(i + 1) % K.length]; dessous(a + l, a + b, G[b]); dessous(a + l, G[b], G[l]); }
      coquille(n, led);
    }

    /* ---------------------------------------------------------------- tête de tunnel : tympan, arc de tête, couronnement, retour de talus */
    function bouche(E2, m) {
      var i, k, l, a, q = 1, f, M = 2.7, top, g, d, z, cadre, V = [], O = [], ox, oz, tu, pg, pd, dalle = 1e9;
      tro = m.t; fin = true; f = Math.min(m.i, B.debut[m.t + 1] - 2) - B.debut[m.t]; cible(E2, B.x[m.i], B.z[m.i]);
      lireSection(q, m.t, f, m.i - B.debut[m.t] - f); profilVoute(q);
      tu = R.tu[m.t] ? r.index.tunnels[R.tu[m.t] - 1] : null; cadre = tu && (tu.nom === 'Passage couvert' || tu.lampes === 'led'); z = cadre ? Z_BETON : Z_MOELLON;
      for (i = 0, top = 0; i < 13; i++) { V.push([CU[i * 2], CU[i * 2 + 1]]); top = Math.max(top, CU[i * 2 + 1]); }
      ox = TX[q] * m.s; oz = TZ[q] * m.s;
      pg = place(-1); pd = place(1); a = Math.max(top + (cadre ? 0.9 : 1.5), 6.6); top = Math.min(a, Math.max(top + 0.35, dalle - 0.4)); g = V[0][0] - pg; d = V[12][0] + pd;
      for (i = 0; i < 13; i++) O.push(i === 0 ? [g, -0.8] : i === 1 ? [g, 2.7] : i === 11 ? [d, 2.7] : i === 12 ? [d, -0.8] : [g + (d - g) * (i - 2) / 8, top]);
      E.b0 = 255; E.a0 = 255; E.a1 = 128; E.a2 = 60; E.a3 = 0; E.b2 = 64;
      /* un autre passage au point e mètres à côté de la bouche (c : le côté), p mètres devant ? Au passage, dessous d’une route qui enjambe la bouche */
      function pris(c, e, p) {
        var bord = c < 0 ? -V[0][0] : V[12][0], x = SX[q] + RX[q] * c * (bord + e) + ox * p, y = SZ[q] + RZ[q] * c * (bord + e) + oz * p; kl.t = -1;
        r.sol(x, y, SY[q] + 12, sl, kl); if ((sl.type === 'chaussee' || sl.type === 'marquage') && sl.t !== tro) { if (sl.y > SY[q] + 3.4) dalle = Math.min(dalle, sl.y - SY[q] - 1.1); else if (sl.y > SY[q] - 3) return true; }
        kl.t = -1; r.sol(x, y, SY[q] + 0.8, sl, kl);
        return Math.abs(sl.y - SY[q]) < 3 && (sl.noeud >= 0 || sl.t >= 0 && sl.t !== tro && (sl.type === 'chaussee' || sl.type === 'marquage' || sl.tunnel));
      }
      /* largeur du mur de ce côté : 2,7 m, ou ce que laisse une autre chaussée */
      function place(c) { for (var e = 0.5; e <= M + 0.2; e += 0.2) if (pris(c, e, 0.6) || pris(c, e, -0.1)) return Math.max(0, e - 0.6); return M; }
      /* longueur du flanc, vers l’arrière : une autre galerie peut passer derrière le mur */
      function fond(c, l) { for (var p = 0.8; p < 4.6; p += 0.7) if (pris(c, Math.max(0, l - 0.3), -p) || pris(c, l + 0.3, -p)) return Math.max(0, p - 0.8); return 4.5; }
      function P(x, h, p, nx, nh, np, zo, u, v) { p += travers(q, x) * m.s; return som(E, SX[q] + RX[q] * x + ox * p, SY[q] + h, SZ[q] + RZ[q] * x + oz * p, RX[q] * nx + ox * np, nh, RZ[q] * nx + oz * np, zo, u, v, Math.max(0, h)); }
      for (i = 0; i < 12; i++) {
        quad(MURS, P(V[i][0], V[i][1], 0.02, 0, 0, 1, z, V[i][0], V[i][1]), P(O[i][0], O[i][1], 0.02, 0, 0, 1, z, O[i][0], O[i][1]), P(O[i + 1][0], O[i + 1][1], 0.02, 0, 0, 1, z, O[i + 1][0], O[i + 1][1]), P(V[i + 1][0], V[i + 1][1], 0.02, 0, 0, 1, z, V[i + 1][0], V[i + 1][1]), 2);
      }
      /* arc de tête en pierre taillée, en saillie ; il ne dépasse pas du mur */
      var cx = (V[0][0] + V[12][0]) / 2, W = V.map(function (p, j) { var ax = V[Math.min(12, j + 1)][0] - V[Math.max(0, j - 1)][0], ay = V[Math.min(12, j + 1)][1] - V[Math.max(0, j - 1)][1], n = Math.sqrt(ax * ax + ay * ay) || 1; return [borne(p[0] - ay / n * 0.6, g, d), Math.min(top, p[1] + ax / n * 0.6)]; });
      for (i = 0, k = 0; i < 12; i++) {
        var lg = Math.sqrt(Math.pow(V[i + 1][0] - V[i][0], 2) + Math.pow(V[i + 1][1] - V[i][1], 2));
        quad(MURS, P(V[i][0], V[i][1], 0.14, 0, 0, 1, Z_TAILLEE, k, 0), P(W[i][0], W[i][1], 0.14, 0, 0, 1, Z_TAILLEE, k, 0.6), P(W[i + 1][0], W[i + 1][1], 0.14, 0, 0, 1, Z_TAILLEE, k + lg, 0.6), P(V[i + 1][0], V[i + 1][1], 0.14, 0, 0, 1, Z_TAILLEE, k + lg, 0), 2);
        var nx = cx - (V[i][0] + V[i + 1][0]) / 2, ny = 2 - (V[i][1] + V[i + 1][1]) / 2;
        quad(MURS, P(V[i][0], V[i][1], 0.14, nx, ny, 0, Z_TAILLEE, k, 0), P(V[i + 1][0], V[i + 1][1], 0.14, nx, ny, 0, Z_TAILLEE, k + lg, 0), P(V[i + 1][0], V[i + 1][1], -0.3, nx, ny, 0, Z_TAILLEE, k + lg, 0.44), P(V[i][0], V[i][1], -0.3, nx, ny, 0, Z_TAILLEE, k, 0.44), 1);
        quad(MURS, P(W[i][0], W[i][1], 0.14, -nx, -ny, 0, Z_TAILLEE, k, 0), P(W[i + 1][0], W[i + 1][1], 0.14, -nx, -ny, 0, Z_TAILLEE, k + lg, 0), P(W[i + 1][0], W[i + 1][1], 0, -nx, -ny, 0, Z_TAILLEE, k + lg, 0.14), P(W[i][0], W[i][1], 0, -nx, -ny, 0, Z_TAILLEE, k, 0.14), 0);
        k += lg;
      }
      /* couronnement */
      var bg = g - Math.min(0.1, pg), bd = d + Math.min(0.1, pd);
      quad(MURS, P(bg, top, 0.16, 0, 0, 1, Z_TAILLEE, g, 0), P(bd, top, 0.16, 0, 0, 1, Z_TAILLEE, d, 0), P(bd, top + 0.24, 0.16, 0, 0, 1, Z_TAILLEE, d, 0.24), P(bg, top + 0.24, 0.16, 0, 0, 1, Z_TAILLEE, g, 0.24), 2);
      quad(MURS, P(bg, top + 0.24, 0.16, 0, 1, 0, Z_TAILLEE, g, 0.24), P(bd, top + 0.24, 0.16, 0, 1, 0, Z_TAILLEE, d, 0.24), P(bd, top + 0.24, -0.5, 0, 1, 0, Z_TAILLEE, d, 0.9), P(bg, top + 0.24, -0.5, 0, 1, 0, Z_TAILLEE, g, 0.9), 2);
      quad(MURS, P(bg, top, 0.16, 0, -1, 0, Z_TAILLEE, g, 0), P(bd, top, 0.16, 0, -1, 0, Z_TAILLEE, d, 0), P(bd, top, 0, 0, -1, 0, Z_TAILLEE, d, 0.16), P(bg, top, 0, 0, -1, 0, Z_TAILLEE, g, 0.16), 0);
      /* flancs : jusqu’au terrain qui reprend derrière ; là où le mur se dresse seul, son épaisseur et son dos */
      for (l = -1; l <= 1; l += 2) if ((l < 0 ? pg : pd) > 0.3) {
        var xb = l < 0 ? g : d, xv = l < 0 ? V[0][0] : V[12][0], lf = fond(l, l < 0 ? pg : pd), seul = sol2(xb, 1) < top - 1; if (seul) lf = Math.min(lf, 0.5);
        if (lf > 0.05) quad(MURS, P(xb, -0.8, 0.02, l, 0, 0, z, 0, -0.8), P(xb, top, 0.02, l, 0, 0, z, 0, top), P(xb, top, -lf, l, 0, 0, z, lf, top), P(xb, -0.8, -lf, l, 0, 0, z, lf, -0.8), 2);
        if (seul) quad(MURS, P(xb, -0.8, -lf, 0, 0, -1, z, xb, -0.8), P(xb, top + 0.24, -lf, 0, 0, -1, z, xb, top), P(xv, top + 0.24, -lf, 0, 0, -1, z, xv, top), P(xv, -0.8, -lf, 0, 0, -1, z, xv, -0.8), 2);
      }
      function sol2(x, p) { var y = r.terrain(SX[q] + RX[q] * x - ox * p, SZ[q] + RZ[q] * x - oz * p); return y === y ? y - SY[q] : 0; }
      E.a0 = 255; E.b2 = 0; if (top < a || sol2((g + d) / 2, 8) < top - 0.4) return E;
      for (i = 0; i < 4; i++) {
        var xa = g + (d - g) * i / 4, xc = g + (d - g) * (i + 1) / 4, h1 = sol(xa), h2 = sol(xc);
        quad(SOL, P(xa, top + 0.1, -0.4, 0, 1, -0.2, Z_TALUS, 0, 0), P(xc, top + 0.1, -0.4, 0, 1, -0.2, Z_TALUS, 0, 0), P(xc, h2, -8, 0, 1, -0.2, Z_TALUS, 0, 0), P(xa, h1, -8, 0, 1, -0.2, Z_TALUS, 0, 0), 2);
      }
      function sol(x) { var y = r.terrain(SX[q] + RX[q] * x - ox * 8, SZ[q] + RZ[q] * x - oz * 8); return y === y ? Math.max(top - 0.6, y - SY[q] + 0.05) : top; }
      return E;
    }

    /* ---------------------------------------------------------------- piles, ou arches d’un grand viaduc */
    function ouvrage(E2, o) {
      var h = B.pas[o.t], u0 = o.i0 * h, L = (o.i1 - o.i0) * h, n, i, k, c, m = r.lire(o.t, u0 + L / 2, s), y = r.terrain(m.x, m.z), creux = y === y ? m.y - y : 0, larg, a, l;
      if (L < 12 || creux < 2.2) return null;
      fin = true; tro = o.t; cible(E2, m.x, m.z); E.b0 = 255; E.a0 = 255; E.a1 = 90; E.a2 = 255; E.a3 = 0; E.b2 = 0;
      function face(x1, y1, z1, x2, y2, z2, x3, y3, z3, x4, y4, z4, nx, ny, nz, zo, ua, ub, l1) {
        a = E.n; var ax = x2 - x1, ay = y2 - y1, az = z2 - z1, bx = x3 - x1, by = y3 - y1, bz = z3 - z1, sg = (ay * bz - az * by) * nx + (az * bx - ax * bz) * ny + (ax * by - ay * bx) * nz;
        som(E, x1, y1, z1, nx, ny, nz, zo, ua, y1, 6); som(E, x2, y2, z2, nx, ny, nz, zo, ub, y2, 6); som(E, x3, y3, z3, nx, ny, nz, zo, ub, y3, 6); som(E, x4, y4, z4, nx, ny, nz, zo, ua, y4, 6);
        for (l = 0; l <= l1; l++) { if (sg > 0) { tri(E, MURS, l, a, a + 1, a + 2); tri(E, MURS, l, a, a + 2, a + 3); } else { tri(E, MURS, l, a, a + 2, a + 1); tri(E, MURS, l, a, a + 3, a + 2); } }
      }
      function lieu(u) { var q = r.lire(o.t, u, s), v = Math.sqrt(q.tx * q.tx + q.tz * q.tz) || 1; return { x: q.x, y: q.y, z: q.z, tx: q.tx / v, tz: q.tz / v, g: -(q.lg + q.ag + 0.2), d: q.ld + q.ad + 0.2, dv: q.devers }; }
      if (L > 45 && creux > 9) {
        /* arches : portée de 13 m environ, piles amincies vers le haut */
        n = Math.max(2, Math.round(L / 13)); var po = L / n, pi = Math.min(2.4, po * 0.18), pas = 26, prev = null;
        for (i = 0; i <= n * pas; i++) {
          var u = u0 + L * i / (n * pas), f = (i % pas) / pas * po, q = lieu(u), dans = f > pi / 2 && f < po - pi / 2, R0 = (po - pi) / 2, x = f - po / 2, haut = q.y - 1.0, arc = haut - 0.7 - R0 + Math.sqrt(Math.max(0, R0 * R0 - x * x));
          q.b = dans ? arc : -1e3; q.h = haut; q.u = u;
          q.sg = r.terrain(q.x + -q.tz * q.g, q.z + q.tx * q.g) - 1; q.sd = r.terrain(q.x + -q.tz * q.d, q.z + q.tx * q.d) - 1;
          if (prev) for (c = -1; c <= 1; c += 2) {
            var e1 = c < 0 ? prev.g : prev.d, e2 = c < 0 ? q.g : q.d, b1 = Math.max(prev.b, c < 0 ? prev.sg : prev.sd), b2 = Math.max(q.b, c < 0 ? q.sg : q.sd);
            if (prev.b < -900 !== q.b < -900) { if (prev.b < -900) b2 = Math.max(c < 0 ? q.sg : q.sd, q.b); else b1 = b1; }
            var X1 = prev.x - prev.tz * e1, Z1 = prev.z + prev.tx * e1, X2 = q.x - q.tz * e2, Z2 = q.z + q.tx * e2;
            face(X1, b1, Z1, X2, b2, Z2, X2, q.h, Z2, X1, prev.h, Z1, -q.tz * c, 0, q.tx * c, Z_MOELLON, prev.u, q.u, 2);
          }
          if (prev) {                                               // intrados et flancs des piles
            var pb = Math.max(prev.b, Math.min(prev.sg, prev.sd)), qb = Math.max(q.b, Math.min(q.sg, q.sd)), sens = q.b < -900 ? -1 : prev.b < -900 ? 1 : 0;
            var nn = lieu(u), dd = (qb - pb), ds = Math.max(0.05, q.u - prev.u);
            face(prev.x - prev.tz * prev.g, pb, prev.z + prev.tx * prev.g, prev.x - prev.tz * prev.d, pb, prev.z + prev.tx * prev.d, q.x - q.tz * q.d, qb, q.z + q.tx * q.d, q.x - q.tz * q.g, qb, q.z + q.tx * q.g, nn.tx * dd, -ds, nn.tz * dd, Z_MOELLON, prev.u, q.u, 2);
          }
          prev = q;
        }
        return E;
      }
      /* une pile ne se plante pas dans la rue qui passe dessous : on la décale le long du pont, sinon il s’en passe */
      function debout(u) {
        for (var q = lieu(u), j = -3; j <= 3; j++) {
          var v = (q.g + q.d) / 2 + j / 3 * ((q.d - q.g) / 2 - 0.5), x = q.x - q.tz * v, z = q.z + q.tx * v;
          for (var w = -0.9; w <= 0.9; w += 0.9) { kl.t = -1; r.sol(x + q.tx * w, z + q.tz * w, q.y - 3, sl, kl); if (sl.noeud >= 0 || ((sl.type === 'chaussee' || sl.type === 'marquage') && sl.t !== o.t)) return false; }
        }
        return true;
      }
      n = Math.max(1, Math.round(L / 15) - 1);
      for (i = 1; i <= n; i++) {
        var up = u0 + L * i / (n + 1); for (k = 0; k < 9 && !debout(up + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 1.5); k++) ; if (k === 9) continue;
        var p = lieu(up + (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 1.5), dl = (p.d - p.g) / 2 - 0.9, mi = (p.g + p.d) / 2, cx = p.x - p.tz * mi, cz = p.z + p.tx * mi, yb = r.terrain(cx, cz) - 1, yh = p.y - 1.02, e = 0.45;
        for (k = 0; k < 4; k++) {
          var nx = k === 0 ? p.tx : k === 1 ? -p.tz : k === 2 ? -p.tx : p.tz, nz = k === 0 ? p.tz : k === 1 ? p.tx : k === 2 ? -p.tz : -p.tx, D = k & 1 ? dl : e, W2 = k & 1 ? e : dl, sx = -nz, sz = nx;
          face(cx + nx * D - sx * W2, yb, cz + nz * D - sz * W2, cx + nx * D + sx * W2, yb, cz + nz * D + sz * W2, cx + nx * D + sx * W2, yh, cz + nz * D + sz * W2, cx + nx * D - sx * W2, yh, cz + nz * D - sz * W2, nx, 0, nz, Z_BETON, 0, 2 * W2, 2);
        }
      }
      return E;
    }

    /* barrière en travers de la route fermée : panneaux rouges et blancs, sur toute la largeur */
    function barrage(E2, t, u) {
      var i, n;
      tro = t; fin = true; r.lire(t, u, s); cible(E2, s.x, s.z);
      i = Math.min(Math.floor(u / B.pas[t]), R.nb[t] - 2); PASL[1] = 1; PASL[2] = 1;
      n = Math.max(1, Math.round((s.lg + s.ld) / 1.6));
      var g = -s.lg, w = (s.lg + s.ld) / n, k, tx, tz, m = Math.sqrt(s.tx * s.tx + s.tz * s.tz) || 1, x = s.x, y = s.y, z = s.z, dv = s.devers;
      tx = s.tx / m; tz = s.tz / m; lireSection(1, t, i, 0); lireSection(2, t, i, 0.5); choisir(1); HM[1] = 1; E.b2 = 0; E.a1 = 0;
      for (k = 0; k < n; k++) {
        var d = g + w * (k + 0.5), X = x - tz * d, Z = z + tx * d, Y = y + d * dv;
        bloc(X, Y + 0.62, Z, tx, tz, w * 0.46, 0.13, 0.02, 9); bloc(X, Y + 0.98, Z, tx, tz, w * 0.46, 0.13, 0.02, 9);
        bloc(X + tz * w * 0.4, Y + 0.55, Z - tx * w * 0.4, tx, tz, 0.03, 0.56, 0.025, 8); bloc(X - tz * w * 0.4, Y + 0.55, Z + tx * w * 0.4, tx, tz, 0.03, 0.56, 0.025, 8);
      }
      return E;
    }
    /* boîte droite centrée : demi-largeur en travers, demi-hauteur, demi-épaisseur ; variante = E.a1 */
    function bloc(x, y, z, tx, tz, dw, dh, de, var_) {
      var k, l, a, rx = -tz, rz = tx;
      E.a1 = var_; E.a2 = 10; E.a3 = 0; E.a0 = 255;
      for (k = 0; k < 4; k++) {
        var nx = k === 0 ? tx : k === 1 ? rx : k === 2 ? -tx : -rx, nz = k === 0 ? tz : k === 1 ? rz : k === 2 ? -tz : -rz, D = k & 1 ? dw : de, W = k & 1 ? de : dw, sx = -nz, sz = nx;
        a = E.n;
        som(E, x + nx * D - sx * W, y - dh, z + nz * D - sz * W, nx, 0, nz, Z_PEINT, 0, 0, 0.5); som(E, x + nx * D + sx * W, y - dh, z + nz * D + sz * W, nx, 0, nz, Z_PEINT, 2 * W, 0, 0.5);
        som(E, x + nx * D + sx * W, y + dh, z + nz * D + sz * W, nx, 0, nz, Z_PEINT, 2 * W, 2 * dh, 0.5); som(E, x + nx * D - sx * W, y + dh, z + nz * D - sz * W, nx, 0, nz, Z_PEINT, 0, 2 * dh, 0.5);
        for (l = 0; l < 3; l++) { tri(E, MURS, l, a, a + 2, a + 1); tri(E, MURS, l, a, a + 3, a + 2); }
      }
      a = E.n;
      for (k = 0; k < 4; k++) { var w2 = k === 0 || k === 3 ? -dw : dw, e2 = k < 2 ? -de : de; som(E, x + rx * w2 + tx * e2, y + dh, z + rz * w2 + tz * e2, 0, 1, 0, Z_PEINT, w2, 0, 0.5); }
      for (l = 0; l < 3; l++) { tri(E, MURS, l, a, a + 1, a + 2); tri(E, MURS, l, a, a + 2, a + 3); }
    }

    return { reseau: res, proche: proche, loin: loin, carrefour: carrefour, bouche: bouche, ouvrage: ouvrage, barrage: barrage, ilot: ilot, ressaut: res };
  }

  /* ================================================================== 4. le sol fin : une tuile de 512 m, maille de 2 m */
  var NT1 = 257, HTEX = 386, UNITE = 0.02, BASE = -20;
  var NIVX = [0, 0, 129, 194, 227], NIVY = [0, 257, 257, 257, 257];     // place des cinq niveaux dans la couche 257 × 386

  /*
   * Nature du sol telle que la carte graphique la reçoit (4 bits de classe, 4 bits de densité des touffes). En ville, à une quinzaine de mètres d’une façade et à 36 m d’une rue, la terre et
   * l’herbe du relevé deviennent du sol urbain (classe 7 : béton et vieil enrobé, herbe seulement là où la photo est verte) : les immeubles ne sortent plus d’un terrain vague.
   * L’adhérence, elle, se lit toujours dans le relevé (r.terrain).
   */
  var N_SORTIE = null, N_BATI = null, N_VILLE = null;
  function natures(r, parTuile, i, j, m) {
    if (!r.bati) return m;
    if (!N_SORTIE) { N_SORTIE = new Uint8Array(4096); N_BATI = new Uint8Array(4096); N_VILLE = new Uint8Array(4096); }
    var zone = r.index.zone, T = r.index.tuile || 512, x0 = zone.x0 + i * T, z0 = zone.z0 + j * T, B = r.brut, R = r.reseau, a, c, k, l, q, u, w, n = 0;
    N_BATI.fill(0); N_VILLE.fill(0); r.bati(i, j, N_BATI);
    for (c = Math.max(0, j - 1); c <= Math.min(parTuile.nz - 1, j + 1); c++) for (a = Math.max(0, i - 1); a <= Math.min(parTuile.nx - 1, i + 1); a++) {
      l = parTuile.l[c * parTuile.nx + a]; if (!l) continue;
      for (k = 0; k < l.length; k++) {
        q = l[k]; if (!(R.dr[q] & VILLE)) continue; u = Math.floor((B.x[q] - x0) / 8); w = Math.floor((B.z[q] - z0) / 8);
        for (var g = Math.max(0, w - 4); g <= Math.min(63, w + 4); g++) for (var h = Math.max(0, u - 4); h <= Math.min(63, u + 4); h++) N_VILLE[g * 64 + h] = 1;
      }
    }
    for (k = 0; k < 4096; k++) { c = m[k] & 15; if (c > 0 && c < 4 && N_VILLE[k] && (N_BATI[k] || ((k & 63) > 0 && N_BATI[k - 1]) || ((k & 63) < 63 && N_BATI[k + 1]) || (k > 63 && N_BATI[k - 64]) || (k < 4032 && N_BATI[k + 64]))) { N_SORTIE[k] = 7; n++; } else N_SORTIE[k] = m[k]; }
    natures.ville = n;
    return N_SORTIE;
  }

  /* intervalles de route qui touchent chaque tuile (à 14 m près) */
  function routesParTuile(r) {
    var B = r.brut, R = r.reseau, zone = r.index.zone, T = r.index.tuile || 512, nx = Math.round(zone.l / T), nz = Math.round(zone.h / T), l = [], i, t, a, c, M = 14;
    for (i = 0; i < nx * nz; i++) l.push(null);
    for (t = 0; t < R.nb.length; t++) for (i = B.debut[t]; i < B.debut[t + 1] - 1; i++) {
      var x = B.x[i] - zone.x0, z = B.z[i] - zone.z0;
      for (c = Math.max(0, Math.floor((z - M) / T)); c <= Math.min(nz - 1, Math.floor((z + M) / T)); c++) for (a = Math.max(0, Math.floor((x - M) / T)); a <= Math.min(nx - 1, Math.floor((x + M) / T)); a++) (l[c * nx + a] = l[c * nx + a] || []).push(i);
    }
    /* … et les carrefours : l’embouchure et ses coins ne tiennent dans aucun tronçon */
    var N = [], dn = 0, P; for (i = 0; i < nx * nz; i++) N.push(null);
    for (t = 0; t < R.nxm.length; t++) {
      if (R.np[t]) { P = r.noeud(t); x = P.x - zone.x0; z = P.z - zone.z0; M = 30;
        for (c = Math.max(0, Math.floor((z - M) / T)); c <= Math.min(nz - 1, Math.floor((z + M) / T)); c++) for (a = Math.max(0, Math.floor((x - M) / T)); a <= Math.min(nx - 1, Math.floor((x + M) / T)); a++) (N[c * nx + a] = N[c * nx + a] || []).push(t, dn); }
      dn += R.np[t];
    }
    return { nx: nx, nz: nz, l: l, n: N, sous: souterrains(r) };
  }

  /*
   * relever(r, parTuile, i, j, S, k, voisines, socle) → { etapes: [fonctions], h, carte, mi, ma, trous }
   *   h : hauteurs en 2 cm, cinq niveaux (2, 4, 8, 16, 32 m) dans une couche 257 × 386 ; aux niveaux grossiers le sol est abaissé partout où il passerait devant la route
   *   carte : 256² × 4 (+ réductions) : normale x, normale z, distance à la plate-forme, trou de tunnel
   *   etabli (facultatif) : objet gardé d’une tuile à l’autre pour y reprendre les tableaux de travail (2,5 Mo par tuile, sinon laissés au ramasseur) ;
   *            h, carte, reductions et niv ne valent alors que jusqu’au relevé suivant ; mi et ma restent à la tuile
   *   voisines : bits 1 ouest, 2 est, 4 nord, 8 sud : la tuile voisine existe ; sinon le bord rejoint le sol du décor, socle(x, z)
   */
  function relever(r, parTuile, i, j, S, k, voisines, socle, etabli) {
    var zone = r.index.zone, T = r.index.tuile || 512, x0 = zone.x0 + i * T, z0 = zone.z0 + j * T, R = r.reseau, B = r.brut, liste = parTuile.l[j * parTuile.nx + i] || [];
    function tab(nom, C, taille) { var x = etabli && etabli[nom]; if (!x) { x = new C(taille); if (etabli) etabli[nom] = x; } return x; }
    var src = S.h, o0 = k * NT1 * NT1, n = NT1, H = tab('H', Float32Array, n * n), D = tab('D', Float32Array, n * n), Y = tab('Y', Float32Array, n * n), G = tab('G', Uint8Array, n * n), N2 = tab('N2', Float32Array, n * n), YB = tab('YB', Float32Array, n * n), DB = tab('DB', Uint8Array, n * n);      // YB, DB : la route la plus basse dont un mur amont ou un rocher passe à moins de quatre mètres, et cette distance (+1 m, en 2 cm)
    var o = { h: tab('h', Uint16Array, n * HTEX), carte: null, reductions: [], mi: [], ma: [], trous: false, etapes: [], sous: null };
    D.fill(99); Y.fill(1e4); YB.fill(1e4); G.fill(0);
    var Q = tab('Q', Uint8Array, n * n), rang = 0; Q.fill(0);

    function lireHauteurs(c0, c1) {
      var a, c, p, q, ou;
      for (p = c0 * n; p < c1 * n; p++) H[p] = src[o0 + p] * 0.05 - 20;
      /* finesse de l’arrondi autour de chaque nœud : 1, 2, 4 ou 8 pas de 5 cm */
      for (c = Math.max(1, c0); c < Math.min(n - 1, c1); c++) for (a = 1, p = c * n + 1; a < n - 1; a++, p++) {
        q = o0 + p; ou = src[q] | src[q - 1] | src[q + 1] | src[q - n] | src[q + n] | src[q - n - 1] | src[q + n + 1];
        Q[p] = ou & 1 ? 0 : ou & 2 ? 1 : ou & 4 ? 2 : 3;
      }
    }
    function auMur(m, de, y, bord) { if ((bord === 7 || bord === 8) && y < YB[m]) { YB[m] = y; DB[m] = borne(de + 1, 0, 5) * 50; G[m] = bord === 8 ? G[m] | 32 : G[m] & 223; } }
    /* distance à la plate-forme (chaussée + accotement) et altitude de la route la plus proche */
    function etaler(fin) {
      var B0 = 7.5, m, p, t, f, g, x, z, dx, dz, l2, w, a, c, a0, a1, c0, c1, e, de, po, y, tu, q;
      while (rang < liste.length && rang < fin) {
        p = liste[rang++];
        x = B.x[p] - x0; z = B.z[p] - z0; dx = B.x[p + 1] - B.x[p]; dz = B.z[p + 1] - B.z[p]; l2 = dx * dx + dz * dz; if (!l2) continue;
        w = Math.max(R.lg[p] + R.ag[p], R.ld[p] + R.ad[p]) * 0.05 + B0; tu = R.dr[p] & TUNNEL; po = R.dr[p] & PONT; t = Math.abs(B.courbure[p]) > 0.03 ? 1.6 : 0.35;
        a0 = Math.max(0, Math.ceil((Math.min(x, x + dx) - w) / 2)); a1 = Math.min(n - 1, Math.floor((Math.max(x, x + dx) + w) / 2));
        c0 = Math.max(0, Math.ceil((Math.min(z, z + dz) - w) / 2)); c1 = Math.min(n - 1, Math.floor((Math.max(z, z + dz) + w) / 2));
        for (c = c0; c <= c1; c++) for (a = a0; a <= a1; a++) {
          var ex = a * 2 - x, ez = c * 2 - z;
          f = (ex * dx + ez * dz) / l2; if (f < -t || f > 1 + t) continue; g = f; f = f < 0 ? 0 : f > 1 ? 1 : f; g -= f;
          e = (ez * dx - ex * dz) / Math.sqrt(l2);
          if (g < -0.35 || g > 0.35) {                            // l’éventail que deux intervalles laissent ouvert au-dehors d’une épingle
            q = g < 0 ? p - 1 : p + 1; if (R.dr[q] !== R.dr[p] || Math.abs(B.x[q] - B.x[q + 1]) + Math.abs(B.z[q] - B.z[q + 1]) > 5) continue;      // au bout du tronçon, rien ne suit
            e = (e < 0 ? -1 : 1) * Math.sqrt(e * e + g * g * l2);
          }
          de = Math.abs(e) - (e < 0 ? R.lg[p] + R.ag[p] : R.ld[p] + R.ad[p]) * 0.05; m = c * n + a;
          y = B.y[p] + (B.y[p + 1] - B.y[p]) * f + e * (R.dv[p] - 128) / 1000;
          if (tu) { if (f >= -0.02 && f <= 1.02) galerie(m, de, y); continue; }
          if (po && H[m] < y - 0.8) { if (de < D[m] && H[m] > y - 9) { D[m] = de; N2[m] = y; } continue; }   // sous un tablier : ni herbe, ni buisson qui le traverse
          if (de < D[m]) { D[m] = de; N2[m] = y; }
          if (de < 2.4 && y < Y[m]) { Y[m] = y; G[m] |= 1; }
          if (de < 4) auMur(m, de, y, e < 0 ? R.bg[p] : R.bd[p]);
        }
      }
      return rang >= liste.length;
    }
    /* les embouchures comptent aussi : le sol passe dessous, et rien n’y pousse, pas même sur leurs trottoirs */
    var noeuds = parTuile.n && parTuile.n[j * parTuile.nx + i] || [], rn = 0;
    function embranchements() {
      for (var g = 0; g < 2 && rn < noeuds.length; g++, rn += 2) {
        var c = r.carrefour(noeuds[rn]), j0 = noeuds[rn + 1], K = c.sommets, W = r.murs, tu = parTuile.sous[noeuds[rn]], nk = K.length / 3, a0 = 1e9, a1 = -1e9, c0 = 1e9, c1 = -1e9, a, b, k, q, u, A, F, x, z, d2, m, y, dx, dz, f, v, w, h, de, am;
        for (k = 0; k < nk; k++) { a0 = Math.min(a0, K[k * 3]); a1 = Math.max(a1, K[k * 3]); c0 = Math.min(c0, K[k * 3 + 2]); c1 = Math.max(c1, K[k * 3 + 2]); }
        a0 = Math.max(0, Math.ceil((a0 - x0 - 6) / 2)); a1 = Math.min(n - 1, Math.floor((a1 - x0 + 6) / 2)); c0 = Math.max(0, Math.ceil((c0 - z0 - 6) / 2)); c1 = Math.min(n - 1, Math.floor((c1 - z0 + 6) / 2));
        for (b = c0; b <= c1; b++) for (a = a0; a <= a1; a++) {
          x = x0 + a * 2; z = z0 + b * 2; de = 99; y = c.y; am = 0;
          for (q = 0; q < c.contours.length; q++) for (A = c.contours[q], k = 0; k < A.length; k++) {
            u = A[k]; v = A[(k + 1) % A.length]; dx = K[v * 3] - K[u * 3]; dz = K[v * 3 + 2] - K[u * 3 + 2]; f = dx * dx + dz * dz; f = f ? borne(((x - K[u * 3]) * dx + (z - K[u * 3 + 2]) * dz) / f, 0, 1) : 0;
            w = c.bords[u]; w = w < 1 ? 0 : w === 2 ? 1.5 : w === 1 || !W ? 0.9 : Math.min(3, Math.sqrt(Math.pow(W.nx[j0 + u] - K[u * 3], 2) + Math.pow(W.nz[j0 + u] - K[u * 3 + 2], 2)));
            dx = K[u * 3] + dx * f - x; dz = K[u * 3 + 2] + dz * f - z; d2 = Math.sqrt(dx * dx + dz * dz) - w;
            if (d2 < de) { de = d2; y = K[u * 3 + 1] + (K[v * 3 + 1] - K[u * 3 + 1]) * f; am = c.bords[u]; }
          }
          for (F = c.triangles, q = 0; q < F.length; q += 3) {
            u = F[q] * 3; v = F[q + 1] * 3; w = F[q + 2] * 3; h = (K[v + 2] - K[w + 2]) * (K[u] - K[w]) + (K[w] - K[v]) * (K[u + 2] - K[w + 2]); if (Math.abs(h) < 1e-6) continue;
            f = ((K[v + 2] - K[w + 2]) * (x - K[w]) + (K[w] - K[v]) * (z - K[w + 2])) / h; h = ((K[w + 2] - K[u + 2]) * (x - K[w]) + (K[u] - K[w]) * (z - K[w + 2])) / h;
            if (f >= 0 && h >= 0 && f + h <= 1) { de = -1; y = K[u + 1] * f + K[v + 1] * h + K[w + 1] * (1 - f - h); break; }
          }
          if (de > 5) continue; m = b * n + a;
          if (tu) { galerie(m, de - 0.4, y); continue; }
          if (G[m] & 12) continue;                                // l’entrée d’un tunnel débouche ici : c’est lui qui commande
          if (H[m] > y + 2.5 && de > 0 && D[m] < 5 && N2[m] > y + 2.5) continue;      // au-dessus : le talus d’une autre route
          if (de < D[m]) { D[m] = de; N2[m] = y; }
          if (de < 0.8 && y < Y[m]) { Y[m] = y; G[m] |= 1; }
          if (de < 4) auMur(m, de, y, am);
        }
      }
      return rn >= noeuds.length;
    }
    /* là où la terre recouvre déjà presque la galerie, on la relève par-dessus ; ailleurs on perce le sol sans le toucher : c’est la coque de l’ouvrage que l’on voit */
    var TERRE = 4.6;
    /* G : 1 route à ciel ouvert, 2 au-dessus d’une galerie, 4 au-dessus ou au bord, 8 la terre passe par-dessus, 16 haute falaise au-dessus d’une galerie : intacte, sauf la maille qui tomberait devant une bouche, 32 c’est un rocher que mesure DB */
    function galerie(m, de, y) {
      if (de > 2.6 || de > 0.6 && H[m] >= y + 9) return;
      if (!o.sous) o.sous = {};
      if (H[m] >= y + 9) { G[m] |= 16; if (o.sous[m] === undefined) o.sous[m] = y; return; }
      if (de < 0.6) G[m] |= 2; if (H[m] > y + TERRE) G[m] |= 8; if (!(G[m] & 4)) { G[m] |= 4; o.sous[m] = y; }
    }
    /* un tunnel affleure sous un relief : la terre le recouvre, sauf devant ses bouches */
    function couvrir() {
      /* un nœud oublié au bord d’une chaussée ferait percer une pointe de terre dans la falaise : on le rabat sous la route */
      function pente(d) { return 0.4 * Math.max(0, d) / (2.83 - d) - 0.06; }
      for (var g = 0, h0, l3, d3; g < n * n; g++) if (!(G[g] & 12)) {
        h0 = H[g]; l3 = D[g] < 2.8 ? N2[g] + pente(D[g]) : 1e4;
        if (h0 > l3 && h0 < N2[g] + 60) { H[g] = l3; Q[g] = 0; o.rabattus = (o.rabattus || 0) + 1; }
        /* derrière un mur amont, un demi-mètre plus bas ; sous la peau bosselée d’un rocher, jusqu’à l’endroit où elle rejoint le sol : même au ras d’une autre route, en terrasse au-dessus */
        if (YB[g] > 1e3 || h0 < YB[g] || h0 > YB[g] + 60) continue;
        d3 = DB[g] / 50 - 1.5; l3 = d3 < 2.8 ? YB[g] + pente(d3) : 1e4;
        if (G[g] & 32) l3 = Math.min(l3, YB[g] - 0.06 + (h0 - YB[g]) * Math.pow(Math.max(0, d3 - 0.5) / 3, 1.2));
        if (H[g] > l3) { H[g] = l3; Q[g] = 0; }
      }
      if (!o.sous) return;
      var k2, m, d, j, p, y, C2 = {}, Y3 = {};
      function dessus(m) { return (G[m] & 9) === 8; }
      function lever(m, y) { if (H[m] < y + 7.4) { H[m] = y + 7.4; Q[m] = 0; } }
      /* le cœur d’un giratoire souterrain, entouré de toutes parts, monte avec son anneau */
      for (k2 in o.sous) for (m = +k2, d = 1; dessus(m) && d <= n; d += n - 1) for (j = 1; j < 9; j++) {
        p = m + d * j; if (p >= n * n || d === 1 && p % n < m % n || !dessus(p)) continue;
        while (--j) { C2[m + d * j] |= d === 1 ? 1 : 2; Y3[m + d * j] = o.sous[k2]; }
        break;
      }
      for (k2 in o.sous) if (dessus(+k2)) lever(+k2, o.sous[k2]);
      for (k2 in C2) if (C2[k2] === 3 && !(G[k2] & 3)) lever(+k2, Y3[k2]);
    }
    /* les pas de 10 à 40 cm du fichier, loin de la route, font des marches d’escalier : on les adoucit sans sortir de l’arrondi */
    var W = null;
    function adoucir(c0, c1, tour) {
      var a, c, p, v, q, ou0;
      if (!c0) { W = W || tab('W', Float32Array, n * n); W.set(H); }
      for (c = Math.max(1, c0); c < Math.min(n - 1, c1); c++) for (a = 1, p = c * n + 1; a < n - 1; a++, p++) {
        if (!Q[p] || D[p] < 4) continue;
        q = 0.025 * (1 << Q[p]) * 1.05;
        v = (W[p] * 2 + W[p - 1] + W[p + 1] + W[p - n] + W[p + n]) / 6; ou0 = src[o0 + p] * 0.05 - 20; v = v < ou0 - q ? ou0 - q : v > ou0 + q ? ou0 + q : v;
        H[p] = v;
      }
    }
    function rejoindre() {
      var a, c, p, v, q;
      /* bord sans voisine : on rejoint le sol du décor en 40 m */
      if (socle && voisines !== 15) for (c = 0; c < n; c++) for (a = 0, p = c * n; a < n; a++, p++) {
        v = 99; if (!(voisines & 1)) v = Math.min(v, a); if (!(voisines & 2)) v = Math.min(v, n - 1 - a); if (!(voisines & 4)) v = Math.min(v, c); if (!(voisines & 8)) v = Math.min(v, n - 1 - c);
        if (v < 20 && D[p] > 6) { q = lisse(0, 20, v); H[p] = H[p] * q + (socle(x0 + a * 2, z0 + c * 2)) * (1 - q); }
      }
    }
    var niv = [];
    function niveau(l) {
      var m = (256 >> l) + 1, P = tab('niv' + l, Float32Array, m * m), c = 1 << l, a, b, p, tour, W0, W1, W2, i0, i1, i2, fx, fz, ci, cj, e, s2;
      for (b = 0; b < m; b++) for (a = 0; a < m; a++) P[b * m + a] = H[b * c * n + a * c];
      if (l && nR) for (tour = 0; tour < 5; tour++) {
        var touche = 0;
        for (p = 0; p < nR; p++) {
          a = LR[p] % n; b = (LR[p] - a) / n; ci = Math.min(m - 2, a >> l); cj = Math.min(m - 2, b >> l); fx = (a - ci * c) / c; fz = (b - cj * c) / c;
          i0 = cj * m + ci; i2 = i0 + m + 1;
          if (fx >= fz) { i1 = i0 + 1; W0 = 1 - fx; W1 = fx - fz; W2 = fz; } else { i1 = i0 + m; W0 = 1 - fz; W1 = fz - fx; W2 = fx; }
          e = P[i0] * W0 + P[i1] * W1 + P[i2] * W2 - (Y[LR[p]] - 0.13 - 0.04 * c);
          if (e <= 0) continue;
          s2 = W0 * W0 + W1 * W1 + W2 * W2; P[i0] -= e * W0 / s2; P[i1] -= e * W1 / s2; P[i2] -= e * W2 / s2; touche++;
        }
        if (!touche) break;
      }
      niv[l] = P;
      for (b = 0; b < m; b++) for (a = 0; a < m; a++) o.h[(NIVY[l] + b) * n + NIVX[l] + a] = borne(Math.round((P[b * m + a] - BASE) / UNITE), 0, 65535);
    }
    var LR = null, nR = 0;
    function noeudsDeRoute() { var p; LR = tab('LR', Int32Array, n * n); for (p = 0; p < n * n; p++) if ((G[p] & 1) && H[p] < Y[p] + 2.5) LR[nR++] = p; }
    /* hauteurs extrêmes des carreaux : 16 mailles de côté à chaque niveau, tous niveaux confondus */
    function bornes(l) {
      var a, b, c, m = 16 >> l, p, q, v, P, e, y0, y1, y; var mi = new Float32Array(m * m).fill(1e9), ma = new Float32Array(m * m).fill(-1e9), f;
      P = niv[l]; c = 256 >> l; v = c / m;
      for (b = 0; b < m; b++) for (a = 0; a < m; a++) {
        y0 = 1e9; y1 = -1e9;
        for (e = b * v; e <= (b + 1) * v; e++) for (p = e * (c + 1) + a * v, q = p + v; p <= q; p++) { y = P[p]; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        if (l) for (e = 0; e < 4; e++) { f = (b * 2 + (e >> 1)) * m * 2 + a * 2 + (e & 1); y0 = Math.min(y0, o.mi[l - 1][f]); y1 = Math.max(y1, o.ma[l - 1][f]); }   // le grossier contient le fin
        mi[b * m + a] = y0; ma[b * m + a] = y1;
      }
      o.mi.push(mi); o.ma.push(ma);
    }
    function dessinerCarte(b0, b1) {
      var C = o.carte || (o.carte = tab('carte', Uint8Array, 256 * 256 * 4)), a, b, p, q, gx, gz, d, h, m, trous = o.sous;
      for (b = b0; b < b1; b++) for (a = 0; a < 256; a++) {
        p = b * n + a; q = (b * 256 + a) * 4;
        gx = (H[p + 1] - H[p] + H[p + n + 1] - H[p + n]) / 4; gz = (H[p + n] - H[p] + H[p + n + 1] - H[p + 1]) / 4; h = 1 / Math.sqrt(1 + gx * gx + gz * gz);
        gx = -gx * h; gz = -gz * h;
        /* racine carrée signée : plus de finesse près de la verticale, là où un sol plat se joue */
        C[q] = Math.round(127.5 + 127.5 * (gx < 0 ? -Math.sqrt(-gx) : Math.sqrt(gx))); C[q + 1] = Math.round(127.5 + 127.5 * (gz < 0 ? -Math.sqrt(-gz) : Math.sqrt(gz)));
        d = (D[p] + D[p + 1] + D[p + n] + D[p + n + 1]) / 4; C[q + 2] = borne(Math.round((d + 4) * 21), 0, 255);
        C[q + 3] = 0;
        if (trous && ((G[p] | G[p + 1] | G[p + n] | G[p + n + 1]) & 18)) {
          m = true;
          var yt = trous[p]; if (yt === undefined) yt = trous[p + 1]; if (yt === undefined) yt = trous[p + n]; if (yt === undefined) yt = trous[p + n + 1];
          if (m && Math.min(H[p], H[p + 1], H[p + n], H[p + n + 1]) < yt + 6.2) { C[q + 3] = 255; o.trous = true; }
        }
      }
    }
    function reduireCarte() {
      var l, P, m, a, b, q;
      for (l = 1, P = o.carte, m = 256; l < 6; l++) {
        var N2 = tab('r' + l, Uint8Array, (m >> 1) * (m >> 1) * 4), M = m >> 1, e;
        for (b = 0; b < M; b++) for (a = 0; a < M; a++) for (e = 0; e < 4; e++) { q = (b * 2 * m + a * 2) * 4 + e; N2[(b * M + a) * 4 + e] = (P[q] + P[q + 4] + P[q + m * 4] + P[q + m * 4 + 4] + 2) >> 2; }
        o.reductions.push(N2); P = N2; m = M;
      }
    }
    function tranches(f, fin2, pas, x) { for (var a = 0; a < fin2; a += pas) o.etapes.push(f.bind(null, a, Math.min(fin2, a + pas), x)); }
    tranches(lireHauteurs, n, 65);
    for (var e = 0; e < liste.length; e += 160) o.etapes.push(etaler.bind(null, e + 160));
    for (e = 0; e < noeuds.length; e += 4) o.etapes.push(embranchements);
    o.etapes.push(couvrir); tranches(adoucir, n, 65, 0); tranches(adoucir, n, 65, 1);
    o.etapes.push(rejoindre, noeudsDeRoute, niveau.bind(null, 0), niveau.bind(null, 1), niveau.bind(null, 2), function () { niveau(3); niveau(4); });
    for (e = 0; e < 5; e++) o.etapes.push(bornes.bind(null, e));
    tranches(dessinerCarte, 256, 32); o.etapes.push(reduireCarte, function () { o.H = H; o.D = D; o.niv = niv; o.G = G; o.Y = Y; });
    return o;
  }

  /* ================================================================== 5. les données du décor, retaillées pour la route (cahier §3.1) */
  /*
   * Les réglages du socle, vu d’une voiture : on ne voit jamais la côte d’en haut, et la rue dessine tout ce qui est près.
   * L’avion garde les siens : deux réglages de plus, à côté des autres. Rend { monde, decor } : le nom à passer comme « qualite » à chacun.
   * Mesuré : 75 000 à 140 000 triangles de moins par image, sans différence visible depuis la route. Et 25 Mo d’images : maisons et nuages du lointain
   * en cases de 128 points, montagnes à 1 024, photos des tuiles où l’on ne va jamais (voir « pays » dans retailler) à 256. dpres = 0 : ces photos restent
   * à 512, comme avant ; la place gagnée ne doit pas servir au socle à en reprendre deux de 1 024 (10,7 Mo) pour des collines à trois kilomètres.
   */
  function qualitesSocle(nom) {
    var D = GG.sim.decor && GG.sim.decor.QUALITES, M = GG.sim.monde && GG.sim.monde.qualites, rend = { monde: nom, decor: nom },
      L = { eco: [0, 100, 800, 80], normale: [1300, 130, 1100, 120], haute: [2600, 240, 3000, 250] }[nom], c = 'corniche-' + nom, k;
    if (!L) return rend;
    if (D && D[nom]) { if (!D[c]) { D[c] = {}; for (k in D[nom]) D[c][k] = D[nom][k]; D[c].bati = L[1]; D[c].batiMax = L[2]; D[c].bateaux = L[3]; D[c].ombres = 0; if (nom !== 'haute') { D[c].atlas = Math.min(D[c].atlas, 128); D[c].nuage = Math.min(D[c].nuage, 128); } } rend.decor = c; }
    if (M && M[nom] && L[0]) { if (!M[c]) { M[c] = {}; for (k in M[nom]) M[c][k] = M[nom][k]; M[c].portee = L[0]; if (nom !== 'haute') { M[c].loin = Math.min(M[c].loin, 1024); M[c].dpres = 0; } } rend.monde = c; }      // « eco » garde son nom : le socle y tient pour ses nuanceurs
    return rend;
  }
  /*
   * o : { relief32: paquet, index: corniche.json, route: r, secteurs: { 'c_r': paquetB } (facultatif) }
   * Rend une copie superficielle de donnees : relief.y, batiments, routes, vegetation sont neufs, le reste est partagé.
   * Seul le rivage est aussi remplacé dans donnees même : un point tous les 32 m au lieu de 16 (l’avion, qui écope au ras de l’eau, garde les siens). 8,8 Mo deviennent 2,2, et autant sur la carte graphique.
   */
  function rivageMoitie(R) {
    var l = R.meta.l, h = R.meta.h, D = R.d, m = copie(R.meta), L = l >> 1, H = h >> 1, T = new Uint8Array(L * H), O = R.meta.zero, i, j, q, p = 0, v, u, SENS = [1, l, l + 1, l - 1];
    /* de la terre mince : de l’eau des deux côtés à moins de 32 m */
    function mince(k) { for (var s = 0, e; s < 4; s++) { e = SENS[s]; if ((D[k - e] < O || D[k - 2 * e] < O) && (D[k + e] < O || D[k + 2 * e] < O)) return true; } return false; }
    for (j = 0; j < H; j++) for (i = 0, q = 2 * j * l; i < L; i++, q += 2, p++) {
      v = (D[q] + D[q + 1] + D[q + l] + D[q + l + 1] + 2) >> 2;
      if (v < O + 4 && i > 1 && j > 1 && i < L - 2 && j < H - 2) {      // une digue de vingt mètres se perdrait dans la moyenne : elle reste de la terre
        u = Math.max(D[q], D[q + 1], D[q + l], D[q + l + 1]);
        if (u > O && (D[q] > O && mince(q) || D[q + 1] > O && mince(q + 1) || D[q + l] > O && mince(q + l) || D[q + l + 1] > O && mince(q + l + 1))) v = Math.max(u, O + 4);
      }
      T[p] = v;
    }
    m.l = L; m.h = H; m.pas = R.meta.pas * 2; return { meta: m, d: T };
  }
  /* Le décor commun sème ses arbres sans connaître nos rues : on les lui montre. Pour un carré de terrain (coin x0, z0, côté c), boucher(x, z, demi-longueur, demi-largeur, angle)
     ferme des rectangles de son masque ; les mailles en font quatre mètres, d’où la marge. Au-dessus d’un tunnel, la colline garde ses pins */
  function chaussees(r) {
    var R = r.reseau, B = r.brut, n = R.nb.length, C = new Float32Array(n * 4), t, p, sous = null;
    /* le milieu des grands carrefours n’est à aucun tronçon : on y ferme un carré tous les deux mètres, triangle par triangle */
    function milieux(x0, z0, c, boucher) {
      var k, i, j, q, o, T, V, a, b, d, u, v, m, w, f, g;
      sous = sous || souterrains(r);
      for (k = 0; k < sous.length; k++) {
        o = r.noeud(k); if (sous[k] || !R.np[k] || o.x < x0 - 32 || o.z < z0 - 32 || o.x > x0 + c + 32 || o.z > z0 + c + 32) continue;
        o = r.carrefour(k); T = o.triangles; V = o.sommets;
        for (q = 0; q < T.length; q += 3) {
          a = T[q] * 3; b = T[q + 1] * 3; d = T[q + 2] * 3;
          m = Math.ceil(Math.sqrt(Math.pow(V[b] - V[a], 2) + Math.pow(V[b + 2] - V[a + 2], 2)) / 2) || 1; w = Math.ceil(Math.sqrt(Math.pow(V[d] - V[a], 2) + Math.pow(V[d + 2] - V[a + 2], 2)) / 2) || 1;
          for (i = 0; i <= m; i++) for (j = 0, f = i / m; j <= w; j++) { g = j / w * (1 - f); u = V[a] + (V[b] - V[a]) * f + (V[d] - V[a]) * g; v = V[a + 2] + (V[b + 2] - V[a + 2]) * f + (V[d + 2] - V[a + 2]) * g; boucher(u, v, 3.5, 3.5, 0); }
        }
      }
    }
    for (t = 0; t < n; t++) {
      C[t * 4] = C[t * 4 + 1] = 1e9; C[t * 4 + 2] = C[t * 4 + 3] = -1e9;
      for (p = B.debut[t]; p < B.debut[t + 1]; p++) { C[t * 4] = Math.min(C[t * 4], B.x[p] - 12); C[t * 4 + 1] = Math.min(C[t * 4 + 1], B.z[p] - 12); C[t * 4 + 2] = Math.max(C[t * 4 + 2], B.x[p] + 12); C[t * 4 + 3] = Math.max(C[t * 4 + 3], B.z[p] + 12); }
    }
    return function (x0, z0, c, boucher) {
      var t, p, q, i, g, d, fin, dx, dz, l, e;
      for (t = 0; t < n; t++) {
        if (C[t * 4] > x0 + c || C[t * 4 + 1] > z0 + c || C[t * 4 + 2] < x0 || C[t * 4 + 3] < z0) continue;
        for (p = B.debut[t], fin = B.debut[t + 1] - 1; p < fin; p = q) {
          q = Math.min(p + 4, fin); if (R.dr[p] & R.dr[q] & TUNNEL) continue;
          for (i = p, g = d = 0; i <= q; i++) { g = Math.max(g, R.lg[i]); d = Math.max(d, R.ld[i]); }
          dx = B.x[q] - B.x[p]; dz = B.z[q] - B.z[p]; l = Math.sqrt(dx * dx + dz * dz) || 1; e = (d - g) * 0.025 / l;
          boucher((B.x[p] + B.x[q]) / 2 - dz * e, (B.z[p] + B.z[q]) / 2 + dx * e, l / 2 + 3.5, (g + d) * 0.025 + 3.5, -Math.atan2(dz, dx));
        }
      }
      milieux(x0, z0, c, boucher);
    };
  }
  function retailler(donnees, o) {
    var d = {}, k, M = donnees.monde || {}, Z = M.zone || { x0: donnees.x0 || 0, z0: donnees.z0 || 0 }, r = o.route, B = r && r.brut, i, j, a, c;
    if (donnees.rivage && donnees.rivage.meta.pas < 32) donnees.rivage = rivageMoitie(donnees.rivage);
    for (k in donnees) d[k] = donnees[k];
    /* 1. le terrain du décor passe sous le nôtre */
    if (donnees.relief && o.relief32) {
      var S = o.relief32.meta, Y = new Uint16Array(donnees.relief.y), L = donnees.relief.meta.l;
      for (j = 0; j < S.h; j++) for (i = 0; i < S.l; i++) Y[(S.rangee + j) * L + S.colonne + i] = o.relief32.y[j * S.l + i];
      remonter();
      /* … et sous nos tunnels : là où il traverserait la voûte, on l’enfonce du strict nécessaire */
      if (B) {
        var RS = r.reseau, PR = donnees.relief.meta.pas, UR = donnees.relief.meta.unite || 0.25, y0r = donnees.relief.meta.y0 || 0, tr, m2, e2, gx, gz, fx, fz, q0, q1, q2, w0, w1, w2, s2, hs, yt;
        for (tr = 0; tr < 8; tr++) {
          var touche = 0;
          for (i = 0; i < B.x.length - 1; i++) {
            if (!(RS.dr[i] & TUNNEL)) continue;
            for (m2 = -1; m2 <= 1; m2++) {
              gx = (B.x[i] - B.tz[i] * m2 * 5.5 - Z.x0) / PR; gz = (B.z[i] + B.tx[i] * m2 * 5.5 - Z.z0) / PR; a = Math.floor(gx); c = Math.floor(gz); fx = gx - a; fz = gz - c; q0 = c * L + a; q2 = q0 + L + 1;
              if (fx >= fz) { q1 = q0 + 1; w0 = 1 - fx; w1 = fx - fz; w2 = fz; } else { q1 = q0 + L; w0 = 1 - fz; w1 = fz - fx; w2 = fx; }
              hs = (Y[q0] * w0 + Y[q1] * w1 + Y[q2] * w2) * UR + y0r; yt = B.y[i];
              if (hs < yt - 1.4 || hs > yt + 9.5) continue;
              e2 = (hs - yt + 2.2) / UR / (w0 * w0 + w1 * w1 + w2 * w2); touche++;
              Y[q0] = Math.max(0, Math.floor(Y[q0] - e2 * w0)); Y[q1] = Math.max(0, Math.floor(Y[q1] - e2 * w1)); Y[q2] = Math.max(0, Math.floor(Y[q2] - e2 * w2));
            }
          }
          if (!touche) break;
        }
      }
      d.relief = copie(donnees.relief); d.relief.y = Y; d.relief.jetable = true;      // le socle en tire ses propres hauteurs, puis rend ces 4 Mo
    }
    /* relief32 passe sous le relief fin partout, donc jusqu’à quarante mètres trop bas sur les pentes raides : vues de loin, les maisons y flotteraient.
       À plus de 80 m des routes, on le remonte près de sa vraie hauteur (les deux sols portent la même photo : qu’ils se touchent là-bas ne se voit pas). */
    function remonter() {
      var T = donnees.relief.y, pr = donnees.relief.meta.pas, un = 1 / (donnees.relief.meta.unite || 0.25), touche = new Uint8Array(S.l * S.h), a1, c1, i1, j1, k1, q1, v1, bosse;
      if (B) for (k1 = 0; k1 < B.x.length; k1 += 3) {
        i1 = Math.round((B.x[k1] - Z.x0) / pr) - S.colonne; j1 = Math.round((B.z[k1] - Z.z0) / pr) - S.rangee;
        for (c1 = -3; c1 <= 3; c1++) for (a1 = -3; a1 <= 3; a1++) if (a1 * a1 + c1 * c1 < 8 && i1 + a1 >= 0 && j1 + c1 >= 0 && i1 + a1 < S.l && j1 + c1 < S.h) touche[(j1 + c1) * S.l + i1 + a1] = 1;
      }
      for (j1 = 0; j1 < S.h; j1++) for (i1 = 0; i1 < S.l; i1++) {
        if (touche[j1 * S.l + i1]) continue; q1 = (S.rangee + j1) * L + S.colonne + i1; if (T[q1] <= Y[q1]) continue;
        bosse = Math.max(Math.abs(T[q1 - 1] + T[q1 + 1] - 2 * T[q1]), Math.abs(T[q1 - L] + T[q1 + L] - 2 * T[q1])) * 0.25;
        v1 = Math.floor(T[q1] - 1.5 * un - bosse); if (v1 > Y[q1]) Y[q1] = v1;
      }
    }
    /* carte des mailles de 8 m proches d’une route : 30 m et 40 m */
    d.pays = { x0: o.index.zone.x0, z0: o.index.zone.z0, x1: o.index.zone.x0 + o.index.zone.l, z1: o.index.zone.z0 + o.index.zone.h };
    var P = 8, zc = o.index.zone, nl = Math.ceil(zc.l / P), nh = Math.ceil(zc.h / P), pres = new Uint8Array(nl * nh);
    if (B) for (i = 0; i < B.x.length; i += 3) {
      var x = Math.floor((B.x[i] - zc.x0) / P), z = Math.floor((B.z[i] - zc.z0) / P);
      for (c = -5; c <= 5; c++) for (a = -5; a <= 5; a++) { var e = a * a + c * c; if (e > 25 || x + a < 0 || z + c < 0 || x + a >= nl || z + c >= nh) continue; k = (z + c) * nl + x + a; pres[k] |= e <= 14 ? 3 : 1; }
    }
    function marque(x2, z2) { var g = Math.floor((x2 - zc.x0) / P), h = Math.floor((z2 - zc.z0) / P); return g < 0 || h < 0 || g >= nl || h >= nh ? 0 : pres[h * nl + g]; }
    /* 2. bâtiments : sans les boîtes que l’habillage remplace */
    if (donnees.batiments && o.secteurs) {
      var W = donnees.batiments, mb = W.meta, garde = [], grille = {}, CG = 32;
      for (k in o.secteurs) contours(k, o.secteurs[k]);
      var nb = new Uint16Array(W.nb.length), p = 0, q, n;
      for (q = 0; q < W.nb.length; q++) {
        var ox = Z.x0 + (q % mb.nx) * mb.carre, oz = Z.z0 + Math.floor(q / mb.nx) * mb.carre;
        for (n = 0; n < W.nb[q]; n++, p++) if (!dedans(ox + W.x[p] / 8, oz + W.z[p] / 8) && !flotte(ox + W.x[p] / 8, oz + W.z[p] / 8)) { garde.push(p); nb[q]++; }
      }
      d.batiments = copie(W); d.batiments.nb = nb; d.batiments.meta = copie(mb); d.batiments.meta.n = garde.length;
      ['x', 'z', 'L', 'l', 'a', 'h', 'c', 'u'].forEach(function (s) { if (!W[s]) return; var T = new W[s].constructor(garde.length), g; for (g = 0; g < garde.length; g++) T[g] = W[s][garde[g]]; d.batiments[s] = T; });
    }
    /* de loin, le socle dessine le relief par mailles de 256 m : une maison de crête ou de cap y flotterait au-dessus de l’eau. On l’enlève. */
    function flotte(x2, z2) {
      var R2 = d.relief; if (!R2 || !R2.meta || x2 < zc.x0 - 6000 || z2 < zc.z0 - 6000 || x2 > zc.x0 + zc.l + 6000 || z2 > zc.z0 + zc.h + 6000) return false;
      var e = hauteurA(R2, x2, z2, 1) - hauteurA(R2, x2, z2, 8); if (e > (x2 > zc.x0 && z2 > zc.z0 && x2 < zc.x0 + zc.l && z2 < zc.z0 + zc.h ? 14 : 12)) return true;
      return e > 3 && Math.max(Math.abs(hauteurA(R2, x2 + 12, z2, 1) - hauteurA(R2, x2 - 12, z2, 1)), Math.abs(hauteurA(R2, x2, z2 + 12, 1) - hauteurA(R2, x2, z2 - 12, 1))) > 15;      // au bord d’une falaise, sa façade s’allongerait jusqu’en bas
    }
    function hauteurA(R2, x2, z2, pas) {
      var L2 = R2.meta.l, q2 = R2.meta.pas * pas, u = (x2 - Z.x0) / q2, v = (z2 - Z.z0) / q2, i2 = Math.floor(u), j2 = Math.floor(v), f = u - i2, g = v - j2, i3 = Math.min(L2 - 1, (i2 + 1) * pas), j3 = Math.min(R2.meta.h - 1, (j2 + 1) * pas), y = R2.y;
      i2 = Math.max(0, i2 * pas); j2 = Math.max(0, j2 * pas); return ((y[j2 * L2 + i2] * (1 - f) + y[j2 * L2 + i3] * f) * (1 - g) + (y[j3 * L2 + i2] * (1 - f) + y[j3 * L2 + i3] * f) * g) * (R2.meta.unite || 0.25);
    }
    function contours(cle, b) {
      if (!b || !b.ns) return;
      var q2 = cle.split('_'), x2 = zc.x0 + q2[0] * (o.index.secteur || 2048), z2 = zc.z0 + q2[1] * (o.index.secteur || 2048), t, v, f = 0, X, Zz, pts, u, w, x1, z1;
      for (t = 0; t < b.ns.length; t++) {
        X = b.bx[t]; Zz = b.bz[t]; pts = [x2 + X / 32, z2 + Zz / 32]; x1 = X; z1 = Zz; var xM = X, zM = Zz;
        for (v = 1; v < b.ns[t]; v++, f++) { X += b.dx[f]; Zz += b.dz[f]; pts.push(x2 + X / 32, z2 + Zz / 32); x1 = Math.min(x1, X); z1 = Math.min(z1, Zz); xM = Math.max(xM, X); zM = Math.max(zM, Zz); }
        for (w = Math.floor((z2 + z1 / 32) / CG); w <= Math.floor((z2 + zM / 32) / CG); w++) for (u = Math.floor((x2 + x1 / 32) / CG); u <= Math.floor((x2 + xM / 32) / CG); u++) (grille[u + '_' + w] = grille[u + '_' + w] || []).push(pts);
      }
    }
    function dedans(x2, z2) {
      var l = grille[Math.floor(x2 / CG) + '_' + Math.floor(z2 / CG)], t, v, w, pts, dn;
      if (marque(x2, z2)) return true;                          // à moins de quarante mètres d’une route, tout bâtiment vient de l’habillage : ce qu’il a écarté l’est pour de bon
      if (!l) return false;
      for (t = 0; t < l.length; t++) {
        pts = l[t]; dn = false;
        for (v = 0, w = pts.length - 2; v < pts.length; w = v, v += 2) if ((pts[v + 1] > z2) !== (pts[w + 1] > z2) && x2 < (pts[w] - pts[v]) * (z2 - pts[v + 1]) / (pts[w + 1] - pts[v + 1]) + pts[v]) dn = !dn;
        if (dn) return true;
        for (v = 0; v < pts.length; v += 2) if (Math.abs(pts[v] - x2) + Math.abs(pts[v + 1] - z2) < 2.5) return true;     // centre au ras d’un contour
      }
      return false;
    }
    /* 3. routes du décor : sans celles que le jeu dessine ; un tronçon est coupé là où il s’approche */
    if (donnees.routes && B) {
      var N = donnees.routes, n2 = [], im = [], la = [], xs = [], zs = [], f2 = 0, v2, suite2;
      for (i = 0; i < N.nb.length; i++) {
        suite2 = [];
        for (v2 = 0; v2 < N.nb[i]; v2++, f2++) {
          var loin2 = !(marque(Z.x0 + N.x[f2], Z.z0 + N.z[f2]) & 2) && !(v2 && (marque(Z.x0 + (N.x[f2] + N.x[f2 - 1]) / 2, Z.z0 + (N.z[f2] + N.z[f2 - 1]) / 2) & 2));
          if (loin2) suite2.push(f2); else fermer();
        }
        fermer();
      }
      d.routes = copie(N); d.routes.nb = new Uint16Array(n2); d.routes.imp = new Uint8Array(im); d.routes.larg = new Uint8Array(la); d.routes.x = new Uint16Array(xs); d.routes.z = new Uint16Array(zs);
      d.routes.meta = copie(N.meta); d.routes.meta.n = n2.length;
    }
    function fermer() { if (suite2.length > 1) { n2.push(suite2.length); im.push(N.imp[i]); la.push(N.larg[i]); suite2.forEach(function (g) { xs.push(N.x[g]); zs.push(N.z[g]); }); } suite2 = []; }
    /* 4. végétation du décor : aucune sur nos routes, ni juste au bord */
    if (donnees.vegetation && B) {
      var V = donnees.vegetation, mv = V.meta, T2 = new Uint8Array(V.v);
      for (i = 0; i < B.x.length; i += 4) for (c = -1; c <= 1; c++) for (a = -1; a <= 1; a++) {
        var vx = Math.floor((B.x[i] - Z.x0) / mv.pas) + a, vz = Math.floor((B.z[i] - Z.z0) / mv.pas) + c;
        if (vx < 0 || vz < 0 || vx >= mv.l || vz >= mv.h) continue;
        var dx = Math.max(Z.x0 + vx * mv.pas - B.x[i], 0, B.x[i] - Z.x0 - (vx + 1) * mv.pas), dz = Math.max(Z.z0 + vz * mv.pas - B.z[i], 0, B.z[i] - Z.z0 - (vz + 1) * mv.pas);
        if (dx * dx + dz * dz < 40 * 40 * 0.5) T2[vz * mv.l + vx] = 0;
      }
      d.vegetation = copie(V); d.vegetation.v = T2;
      donnees.vegetation = d.vegetation;                       // le même résultat à chaque partie : inutile de garder les deux (2 Mo)
    }
    if (B) d.chaussees = chaussees(r);
    return d;
  }
  function copie(o) { var c = {}, k; for (k in o) c[k] = o[k]; return c; }

  /* ================================================================== 6. nuanceurs */
  /*
   * Ces dessins partent par centaines de morceaux dans une seule grande réserve : jamais de « flat » ici. Safari réserve alors, à chaque morceau,
   * la place de tout ce qui le précède (voir premierSommet dans js/sim/ecran.js). Les nombres entiers passent donc en valeurs ordinaires, arrondies à l’arrivée.
   */
  /* sommets de la réserve : position par rapport à la caméra, exacte au millimètre à 18 km de l’origine */
  var RESERVE_V = [
    'attribute vec4 aP, aQ, aN, aA, aB;',
    'uniform vec4 uOrigine;',                       // cellule de 16 m de la caméra ; reste
    'uniform float uCamY;',
    'varying vec3 vRel;', 'varying vec3 vNor;', 'varying vec3 vUV;', 'varying vec4 vA;', 'varying vec2 vB;', 'varying vec3 vFl;',
    'vec3 relatif() { return vec3( ( aQ.x - uOrigine.x ) * 16.0 + aP.x - uOrigine.z, aP.y - uCamY, ( aQ.y - uOrigine.y ) * 16.0 + aP.z - uOrigine.w ); }',
    'void main() {',
    '  vRel = relatif(); vNor = aN.xyz; vUV = vec3( aP.w, aQ.zw / 512.0 ); vA = aA; vB = vec2( aB.x, aB.y * 2.0 );',
    '  float z = floor( aN.w * 127.0 + 0.5 ); vFl = vec3( z, floor( aB.z * 255.0 + 0.5 ), floor( aB.w * 255.0 + 0.5 ) );',
    '  vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 ); vec3 transformedNormal = mat3( viewMatrix ) * aN.xyz;',
    '  #include <shadowmap_vertex>',
    '  vec3 r = mat3( viewMatrix ) * vRel; gl_Position = projectionMatrix * vec4( r, 1.0 );',
    /* la peinture passe devant la chaussée, le carrefour derrière les rubans, à toute distance */
    '  float av = z == 6.0 ? 0.0009 : z == 1.0 ? - 0.0006 : 0.0;',
    '  if ( av != 0.0 ) { vec4 q = projectionMatrix * vec4( r * ( 1.0 - av ), 1.0 ); gl_Position.z = q.z / q.w * gl_Position.w; }',
    '}'
  ].join('\n');

  var RESERVE_F = [
    'varying vec3 vRel;', 'varying vec3 vNor;', 'varying vec3 vUV;', 'varying vec4 vA;', 'varying vec2 vB;', 'varying vec3 vFl;', '#define vF floor( vFl + 0.5 )',
    'bool bit( const in float v, const in float b ) { return mod( floor( v / b ), 2.0 ) > 0.5; }',
    /* direction (monde) dans laquelle croissent u et v */
    'void repere( const in vec3 N, const in vec2 uv, out vec3 T, out vec3 B ) {',
    '  vec3 a = dFdx( vRel ), b = dFdy( vRel ), p = cross( b, N ), q = cross( N, a ); vec2 du = dFdx( uv ), dv = dFdy( uv );',
    '  float s = sign( dot( a, p ) ); T = ( p * du.x + q * dv.x ) * s; B = ( p * du.y + q * dv.y ) * s;',
    '  float m = inversesqrt( max( max( dot( T, T ), dot( B, B ) ), 1e-20 ) ); T *= m; B *= m;',
    '}',
    /* lampes de tunnel : deux files, une lampe tous les 10 m ; (d, h) dans la section, n2 = normale dans la section */
    'vec3 vLampes( const in float u, const in float d, const in float h, const in vec2 n2, const in float led ) {',
    '  float f = mod( u, 10.0 ) - 5.0, s = 0.0;',
    '  for ( int k = - 1; k <= 1; k ++ ) { float a = f - 10.0 * float( k ); for ( int c = 0; c < 2; c ++ ) {',
    '    vec2 q = vec2( ( c == 0 ? - 1.7 : 1.7 ) - d, 4.85 - h ); float r2 = a * a + dot( q, q ); s += max( dot( q, n2 ), 0.0 ) / sqrt( r2 ) * 7.0 / ( r2 + 1.2 ); } }',
    '  return mix( vec3( 1.0, 0.60, 0.24 ) * 0.95, vec3( 0.90, 0.96, 1.0 ) * 1.05, led ) * ( s * 0.62 + 0.13 );',
    '}'
  ].join('\n');

  /* asphalte et marquages : aussi employés par l’accotement (bord déchiqueté) et par les embouchures */
  var ENROBE = [
    'struct Sol { vec3 alb; vec3 n; float rug; float f0; float retro; float ao; float creux; };',
    'void enrobe( const in vec2 xz, const in float u, const in float d, const in vec4 larg, const in float vieux, const in float bandes, const in float ville, const in float rue, const in float px, out Sol s ) {',
    '  vec3 c, r; vMatiereP( 0, xz, 1.0, c, r );',
    '  vec3 g = vGrain( 0, c );',
    '  vec4 m1 = texture2D( mGrain, xz / 83.0 ), m2 = texture2D( mGrain, mat2( 0.83, 0.56, -0.56, 0.83 ) * xz / 17.3 ), ml = texture2D( mGrain, vec2( u / 67.0, d / 11.0 + 0.3 ) );',
    /* tronçons refaits : tous les 60 à 200 m, l’âge change d’un coup, avec un raccord en travers */
    '  float so = u / 131.0 + 0.35 * sin( u / 212.0 ), k = floor( so ), ne = vH( vec2( k, rue ) );',
    '  float age = clamp( vieux * 0.62 + ( ne - 0.5 ) * 0.62 + ( m1.a - 0.45 ) * 0.75 + ( ml.a - 0.45 ) * 0.35 + 0.18, 0.0, 1.0 );',
    '  s.alb = mix( vec3( 0.074, 0.073, 0.073 ), vec3( 0.182, 0.176, 0.166 ), age );',
    '  s.alb *= mix( vec3( 1.0 ), g, 0.85 ) * ( 1.0 + ( m2.g - 0.5 ) * 0.30 + ( ml.g - 0.5 ) * 0.22 );',
    '  s.n = vec3( r.xy, 1.0 ) * vec3( 0.9 ); s.rug = mix( 0.80, 0.92, r.z ); s.f0 = 0.035; s.retro = 0.0; s.ao = 1.0;',
    '  float eb = min( larg.y - d, larg.x + d );',
    /* bandes de roulement polies, traînée d’huile au milieu de la voie */
    '  float w = d >= 0.0 ? larg.y : larg.x, tb = 0.0, hu = 0.0;',
    '  if ( bandes > 0.0 ) {',
    '    float dl = d >= 0.0 ? mod( d, larg.y / larg.z ) - 0.5 * larg.y / larg.z : larg.w > 0.0 ? mod( - d, larg.x / larg.w ) - 0.5 * larg.x / larg.w : mod( d + larg.x, ( larg.x + larg.y ) / larg.z ) - 0.5 * ( larg.x + larg.y ) / larg.z;',
    '    if ( larg.w < 0.5 ) dl = mod( d + larg.x, ( larg.x + larg.y ) / larg.z ) - 0.5 * ( larg.x + larg.y ) / larg.z;',
    '    dl += ( ml.r - 0.45 ) * 0.5;',
    '    float ab = ( abs( dl ) - 0.76 ) / 0.30; tb = exp( - ab * ab ) * bandes; hu = exp( - dl * dl * 5.0 ) * bandes;',
    '    s.alb *= 1.0 - 0.17 * tb * ( 0.6 + 0.8 * m2.a ) - 0.13 * hu * ml.a * 2.0; s.rug -= 0.16 * tb; s.n.xy *= 1.0 - 0.45 * tb;',
    '  }',
    '  float near = 1.0 - smoothstep( 0.03, 0.14, px );',
    /* fissures : la matière usée, par plaques, là où la route est vieille */
    '  float fi = smoothstep( 0.50, 0.72, age * 0.62 + m2.a * 0.35 + m1.g * 0.18 + tb * 0.08 );',
    '  if ( fi > 0.01 && near > 0.0 ) {',
    '    vec3 c2, r2; vMatiereP( 1, xz + 3.7, 1.0, c2, r2 ); float cr = 1.0 - smoothstep( 0.30, 0.95, dot( vGrain( 1, c2 ), vec3( 0.333 ) ) );',
    '    s.alb *= 1.0 - 0.55 * cr * fi * near; s.n.xy = mix( s.n.xy, r2.xy, 0.55 * fi * near ); s.creux = 0.0;',
    '  }',
    /* fissures pontées : quelques filets de bitume, en long ou en travers, jamais partout */
    '  float pv = smoothstep( 0.44, 0.66, age ); if ( pv > 0.0 && px < 0.12 ) {',
    '    float k1 = floor( u / 23.0 ), h1 = vH( vec2( k1, rue + 80.0 ) ), h2 = fract( h1 * 57.3 ), f1 = ( h1 - 0.5 ) * 1.5 * larg.y + 0.55 * ( vBruit( vec2( u * 0.7, k1 ) ) - 0.5 ) + 0.13 * ( vBruit( vec2( u * 4.3, k1 + 9.0 ) ) - 0.5 );',
    '    float a1 = step( 0.52, h2 ) * smoothstep( 0.0, 0.02, ( fract( u / 23.0 ) - 0.1 * h2 ) * ( 0.95 * h2 - fract( u / 23.0 ) ) );',
    '    float k2 = floor( u / 11.7 ), h3 = vH( vec2( k2, rue + 160.0 ) ), f2 = ( k2 + 0.25 + 0.5 * h3 ) * 11.7 + 0.7 * ( vBruit( vec2( d * 0.9, k2 ) ) - 0.5 ) + 0.12 * ( vBruit( vec2( d * 5.0, k2 + 3.0 ) ) - 0.5 );',
    '    float a2 = step( 0.60, h3 ) * step( ( h3 - 0.8 ) * 9.0 * d, 1.2 );',
    '    float po = pv * min( 1.0, 0.04 / max( px, 0.04 ) ) * max( a1 * ( 1.0 - smoothstep( 0.016, 0.024 + px, abs( d - f1 ) ) ), a2 * ( 1.0 - smoothstep( 0.016, 0.024 + px, abs( u - f2 ) ) ) );',
    '    s.alb = mix( s.alb, vec3( 0.042 ), po * 0.75 ); s.rug = mix( s.rug, 0.74, po ); s.n.xy *= 1.0 - 0.7 * po;',
    '  }',
    /* rustines : rectangles d’un autre noir, au bord cousu de bitume */
    '  vec2 q = vec2( u / 13.7, d / 2.9 + 0.5 ), id = floor( q ); vec2 h = vH2( id + rue * 7.0 );',
    '  if ( h.x > mix( 0.90, 0.66, max( vieux, ville * 0.7 ) ) ) {',
    '    vec2 p = ( fract( q ) - 0.5 ) * vec2( 13.7, 2.9 ), dem = vec2( mix( 0.6, 4.6, h.y ), mix( 0.45, 1.25, fract( h.y * 7.3 ) ) ); p.x += ( fract( h.x * 31.0 ) - 0.5 ) * 4.0;',
    '    vec2 b = abs( p ) - dem; float e = max( b.x, b.y ), ru = 1.0 - smoothstep( - px, px, e ), jo = ( 1.0 - smoothstep( 0.009, 0.015 + px, abs( e + 0.012 * ( g.r - 1.0 ) ) ) ) * min( 1.0, 0.03 / max( px, 0.03 ) );',
    '    vec3 cr = mix( vec3( 0.062 ), vec3( 0.135, 0.131, 0.124 ), fract( h.y * 13.0 ) ) * mix( vec3( 1.0 ), g, 0.7 ) * ( 0.9 + 0.3 * m2.g );',
    '    s.alb = mix( s.alb, cr, ru ); s.alb = mix( s.alb, vec3( 0.042 ), jo * 0.6 ); s.rug = mix( s.rug, 0.78, jo );',
    '  }',
    /* tranchée des réseaux, en ville */
    '  if ( ville > 0.5 ) { float tr = vH( vec2( floor( u / 97.0 ), 240.0 + rue ) ); if ( tr > 0.45 ) {',
    '    float dc = mix( - 0.55, 0.65, fract( tr * 17.0 ) ) * larg.y, bo = vBande( d, dc - 0.33, dc + 0.33, px ), jt = ( vBande( d, dc - 0.36, dc - 0.32, px ) + vBande( d, dc + 0.32, dc + 0.36, px ) );',
    '    s.alb = mix( s.alb, vec3( 0.070, 0.069, 0.069 ) * g * ( 0.85 + 0.4 * ml.a ), bo * 0.8 ); s.alb = mix( s.alb, vec3( 0.03 ), jt * 0.7 ); } }',
    /* raccord en travers, joint au milieu */
    '  float ra = ( 1.0 - smoothstep( 0.02, 0.03 + px, abs( fract( so ) - 0.0 ) * 131.0 ) ) * min( 1.0, 0.05 / max( px, 0.05 ) ); s.alb = mix( s.alb, vec3( 0.035 ), ra * 0.7 );',
    '  if ( larg.w > 0.5 ) { float jm = ( 1.0 - smoothstep( 0.012, 0.02 + px, abs( d - 0.10 + 0.05 * ( ml.g - 0.5 ) ) ) ) * min( 1.0, 0.03 / max( px, 0.03 ) ); s.alb *= 1.0 - 0.34 * jm * smoothstep( 0.35, 0.6, age ) * smoothstep( 0.35, 0.55, ml.r ); }',
    '  s.creux = m2.g * 0.42 + texture2D( mGrain, xz / 6.1 + 0.2 ).a * 0.48 + tb * 0.10 - hu * 0.03 + smoothstep( 0.7, 0.0, eb ) * 0.16;',
    '}',

    /* peinture : part couverte à cet endroit ; mq 0 aucun, 1 discontinu, 2 continu */
    'float marquage( const in float u, const in float d, const in vec4 larg, const in float mq, const in float dr, const in float fu, const in float fd ) {',
    '  float p = 0.0, t1 = vCreneau( u / 13.0, 3.0 / 13.0, fu / 13.0 );',
    '  if ( larg.w > 0.5 ) { if ( mq > 1.5 ) p = vBande( d, - 0.06, 0.06, fd ); else if ( mq > 0.5 ) p = t1 * vBande( d, - 0.06, 0.06, fd ); }',
    '  if ( larg.z > 1.5 ) { float b = larg.w > 0.5 ? 0.0 : - larg.x, w = ( larg.y - b ) / larg.z; float k = clamp( floor( ( d - b ) / w + 0.5 ), 1.0, larg.z - 1.0 ); p = max( p, t1 * vBande( d - b - k * w, - 0.06, 0.06, fd ) ); }',
    '  if ( larg.w > 1.5 && d < 0.0 ) { float w = larg.x / larg.w, k = clamp( floor( - d / w + 0.5 ), 1.0, larg.w - 1.0 ); p = max( p, t1 * vBande( - d - k * w, - 0.06, 0.06, fd ) ); }',
    '  if ( dr >= 128.0 ) { float ri = vCreneau( u / 6.5, 3.0 / 6.5, fu / 6.5 ); p = max( p, ri * max( vBande( d, larg.y - 0.34, larg.y - 0.16, fd ), vBande( d, - larg.x + 0.16, - larg.x + 0.34, fd ) ) ); }',
    '  if ( bit( dr, 4.0 ) ) { p = max( p, vBande( d, larg.y - 2.05, larg.y - 1.95, fd ) * vCreneau( u / 5.0, 0.9, fu / 5.0 ) ); if ( d > larg.y - 2.05 ) p = max( p, vCreneau( u / 5.0, 0.02, fu / 5.0 ) ); }',
    '  return p;',
    '}',
    'void peindre( inout Sol s, const in float p, const in vec2 xz, const in float vieux ) {',
    '  float us = vFin( xz, 2.7 ).a * 0.6 + vFin( xz, 0.9 ).g * 0.5, k = p * ( 1.0 - smoothstep( 0.62 - 0.14 * vieux, 0.98, us ) * 0.85 );',
    '  s.alb = mix( s.alb, vec3( 0.62, 0.61, 0.57 ) * ( 0.80 + 0.35 * texture2D( mGrain, xz / 5.3 ).a ), k ); s.rug = mix( s.rug, 0.62, k ); s.n.xy *= 1.0 - 0.5 * k; s.retro = k;',
    '}'
  ].join('\n');

  var EAU = [
    /* eau sur le sol : film luisant, flaques dans les creux ; part = ce qui reçoit la pluie */
    'void mouiller( inout Sol s, inout vec3 N, const in vec2 xz, const in float part, const in float plat ) {',
    '  float mo = vEau.y * part; if ( mo <= 0.0 ) return;',
    '  s.alb *= mix( 1.0, 0.50 + 0.15 * s.retro, mo ); s.rug = mix( s.rug, 0.42, mo * 0.9 ); s.f0 = mix( s.f0, 0.025, mo ); N = normalize( mix( N, vec3( 0.0, 1.0, 0.0 ), mo * plat * 0.72 ) );',
    '  float se = 0.92 - vEau.z * 0.46, fl = smoothstep( se, se + 0.035, s.creux ) * plat * part;',
    '  if ( fl > 0.0 ) {',
    '    vec2 go = vEau.x > 0.0 ? vGouttes( xz, vEau.w ) * 0.16 * vEau.x : vec2( 0.0 );',
    '    N = normalize( mix( N, vec3( go.x, 1.0, go.y ), fl ) ); s.rug = mix( s.rug, 0.04, fl ); s.alb *= 1.0 - 0.45 * fl; s.retro *= 1.0 - fl;',
    '  }',
    '}'
  ].join('\n');

  /* place ou quai revêtu d’une mission */
  var AIRE_V = [
    'attribute vec3 aNorm; attribute vec2 aUW; uniform vec3 uDepuis; varying vec3 vRel; varying vec3 vNor; varying vec2 vUW;',
    'void main() {',
    '  vRel = position - uDepuis; vNor = aNorm; vUW = aUW; vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 ); vec3 transformedNormal = mat3( viewMatrix ) * aNorm;',
    '  #include <shadowmap_vertex>',
    '  vec3 r = mat3( viewMatrix ) * vRel; gl_Position = projectionMatrix * vec4( r, 1.0 ); vec4 q = projectionMatrix * vec4( r * 0.996, 1.0 ); gl_Position.z = q.z / q.w * gl_Position.w;',
    '}'
  ].join('\n');
  var AIRE_F = [
    'varying vec3 vRel; varying vec3 vNor; varying vec2 vUW; uniform vec4 uAire; uniform vec4 uPlaces[ 8 ]; uniform vec4 uTailles[ 8 ];',
    'bool bit( const in float v, const in float b ) { return mod( floor( v / b ), 2.0 ) > 0.5; }',
    ENROBE, EAU,
    'void main() {',
    '  mxDx = dFdx( vRel ); mxDy = dFdy( vRel ); float dist = length( vRel ), px = dist * uPixel; vec3 P = cameraPosition + vRel, N = normalize( vNor ); vec2 fw = fwidth( vUW ) + 1e-4;',
    '  vec4 gm = texture2D( mGrain, P.xz / 7.7 ), gg = texture2D( mGrain, P.xz / 29.0 ); vec2 bo = uAire.xy - abs( vUW ); float bord = min( bo.x, bo.y ), ro = bord - 0.5 * gm.a - 0.25 * gg.g; if ( ro < 0.0 ) discard;',
    '  Sol s; float so = vSoleil( P ) * getShadowMask();',
    '  if ( uAire.z < 0.5 ) enrobe( P.xz, vUW.x + 40.0, vUW.y * 0.31, vec4( 50.0, 50.0, 1.0, 1.0 ), 0.55, 0.0, 0.0, 9.0, px, s );',
    '  else {',
    /* béton de quai : grandes dalles coulées, joints au goudron, taches, coulures de rouille */
    '    vec3 c, r; vMatiereP( 9, P.xz, 1.0, c, r ); vec2 da = vUW / 5.0, id = floor( da ), f = fract( da ); float t = vH( id + 3.0 ), jx = min( f.x, 1.0 - f.x ) * 5.0, jy = min( f.y, 1.0 - f.y ) * 5.0;',
    '    s.alb = mix( vec3( 0.30, 0.285, 0.255 ), vec3( 0.40, 0.385, 0.35 ), t ) * mix( vec3( 1.0 ), vGrain( 9, c ), 1.1 ) * ( 0.68 + 0.40 * gm.a + 0.30 * gg.g ); s.n = vec3( r.xy, 1.0 ); s.rug = 0.86; s.f0 = 0.04; s.retro = 0.0; s.ao = 1.0;',
    '    float jo = max( ( 1.0 - smoothstep( 0.010, 0.022 + fw.x, jx ) ) * min( 1.0, 0.03 / fw.x ), ( 1.0 - smoothstep( 0.010, 0.022 + fw.y, jy ) ) * min( 1.0, 0.03 / fw.y ) ); s.alb *= 1.0 - 0.72 * jo; s.alb *= 1.0 - 0.20 * ( 1.0 - smoothstep( 0.0, 0.35, min( jx, jy ) ) ) * gm.g;',
    '    float ta = smoothstep( 0.62, 0.80, texture2D( mGrain, P.xz / 3.9 + 0.3 ).a * 0.6 + gg.a * 0.5 ); s.alb *= 1.0 - 0.45 * ta; s.alb = mix( s.alb, s.alb * vec3( 1.12, 0.92, 0.74 ), smoothstep( 0.5, 0.8, gg.r ) * 0.6 ); s.creux = gg.g * 0.5 + gm.a * 0.45;',
    '  }',
    /* sable et poussière ramenés au bord */
    '  { vec3 c, r; vMatiereP( 7, P.xz, 1.0, c, r ); float sa = ( 1.0 - smoothstep( 0.0, 2.6, ro ) ) * smoothstep( 0.25, 0.65, gm.g + 0.3 * gg.a ); s.alb = mix( s.alb, c * vec3( 1.15, 1.02, 0.82 ), sa * 0.75 ); s.rug = mix( s.rug, 0.95, sa ); }',
    /* places : un cadre peint, plus usé là où passent les roues */
    '  float pe = 0.0; for ( int i = 0; i < 8; i ++ ) { if ( float( i ) >= uAire.w ) break; vec4 a = uPlaces[ i ]; vec2 q = vUW - a.xy, h = uTailles[ i ].xy; q = abs( vec2( q.x * a.z + q.y * a.w, q.y * a.z - q.x * a.w ) ) - h; float e = max( q.x, q.y ), w = fw.x + fw.y; pe = max( pe, ( 1.0 - smoothstep( 0.05, 0.05 + w, abs( e ) ) ) * min( 1.0, 0.1 / w ) ); }',
    '  peindre( s, pe, P.xz, 0.6 );',
    '  N = normalize( N + vec3( s.n.x, 0.0, - s.n.y ) * 0.6 ); mouiller( s, N, P.xz, 1.0, 1.0 );',
    '  vec3 col = vEclaire( s.alb, N, s.rug, s.f0, s.ao, s.retro, vRel, so, 1.0, vec3( 0.0 ), 0.1, vec3( 0.26, 0.24, 0.19 ) );',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), 1.0 );'
  ].join('\n') + '\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}';

  var ROUTE_F = [
    RESERVE_F, ENROBE, EAU,
    'void main() {',
    '  mxDx = dFdx( vRel ); mxDy = dFdy( vRel ); float dist = length( vRel ), px = dist * uPixel; vec3 V = vRel / dist, P = cameraPosition + vRel, N = normalize( vNor );',
    '  float so = vSoleil( P ) * getShadowMask(), zone = vF.x, dr = vF.y, u = vUV.x, d = vUV.y, jour = vB.x;',
    '  float fu = length( vec2( dFdx( u ), dFdy( u ) ) ), fd = length( vec2( dFdx( d ), dFdy( d ) ) );',
    '  vec3 T, B; repere( N, vUV.xy, T, B );',
    '  float tun = bit( dr, zone == 6.0 ? 16.0 : 1.0 ) ? 1.0 : 0.0, ville = bit( dr, 2.0 ) ? 1.0 : 0.0;',
    '  Sol s; s.n = vec3( 0.0, 0.0, 1.0 ); s.rug = 0.9; s.f0 = 0.04; s.retro = 0.0; s.ao = 1.0; s.creux = 0.0; s.alb = vec3( 0.2 );',
    '  float horizon = 0.0, plat = 1.0; vec3 lam = vec3( 0.0 ); vec2 cote = vec2( d, 0.0 );',
    '  float gr = min( fu, fd ) ;',
    '  if ( zone < 1.5 || zone == 6.0 ) {',
    /* ---- chaussée, embouchures, peinture en travers ---- */
    '    float pq = vF.z, mq = mod( pq, 4.0 ), vieux = bit( pq, 4.0 ) ? 1.0 : 0.0, rue = zone == 6.0 ? 5.0 : floor( vUV.z + 0.5 );',
    '    vec4 larg = vec4( floor( vA.xy * 255.0 + 0.5 ) * 0.05, max( 1.0, mod( floor( pq / 8.0 ), 4.0 ) ), mod( floor( pq / 32.0 ), 4.0 ) );',
    '    if ( zone == 1.0 ) { cote.x = 1.6; larg = vec4( 50.0, 50.0, 1.0, 1.0 ); enrobe( P.xz, P.x * 0.7 + P.z * 0.7, 3.0, larg, 0.6, 0.0, 0.0, 5.0, max( px, gr ), s ); }',
    '    else {',
    '      enrobe( P.xz, u, d, larg, vieux, tun > 0.5 ? 0.7 : 1.0, ville, rue, max( px, gr ), s );',
    '      float eg = larg.x + d, ed = larg.y - d, eb = min( eg, ed ); bool tr = bit( dr, eg < ed ? 16.0 : 32.0 ), libre = zone == 0.0 && tun < 0.5 && bit( dr, eg < ed ? 8.0 : 64.0 );',
    '      vec4 b = vFin( P.xz, 3.1 );',
    '      if ( zone == 6.0 ) tr = true;',
    /* caniveau de ciment le long d’un trottoir ; poussière et gravillons ailleurs */
    '      if ( tr ) {',
    '        float ca = 1.0 - smoothstep( 0.26 - gr, 0.26 + gr, eb );',
    '        if ( zone == 0.0 ) { vec3 c, r; vMatiere1( 9, vec2( u, d ) * 0.8, c, r ); s.alb = mix( s.alb, vec3( 0.20, 0.195, 0.18 ) * vGrain( 9, c ) * ( 0.72 + 0.5 * b.a ), ca * 0.85 ); s.alb *= 1.0 - 0.35 * ca * vCreneau( u, 0.018, fu ); s.creux += ca * 0.12;',
    /* avaloir de fonte tous les 38 m */
    '          float ua = mod( u, 38.0 ) - 19.0; if ( abs( ua ) < 0.6 && eb < 0.5 ) { float gg = vBande( ua, - 0.36, 0.36, fu ) * vBande( eb, 0.03, 0.36, fd ); s.alb = mix( s.alb, vec3( 0.055, 0.05, 0.047 ), gg * 0.9 ); s.alb *= 1.0 - gg * 0.85 * vCreneau( ua / 0.065, 0.45, fu / 0.065 ) * vBande( eb, 0.07, 0.32, fd ); }',
    '        }',
    '        s.alb = mix( s.alb, vec3( 0.16, 0.135, 0.10 ), ( 1.0 - smoothstep( 0.0, 0.5, eb ) ) * b.g * 0.4 );',
    '      } else if ( ! libre ) {',
    '        float po = 1.0 - smoothstep( 0.0, 0.75, eb + ( b.a - 0.45 ) * 0.9 ); vec3 c, r; vMatiereP( 2, P.xz, 1.0, c, r );',
    '        float ro = smoothstep( 0.55, 0.85, po + ( b.g - 0.5 ) * 0.5 );',
    '        s.alb = mix( s.alb, vec3( 0.23, 0.195, 0.15 ) * vGrain( 2, c ), ro * 0.85 + po * 0.12 ); s.n.xy = mix( s.n.xy, r.xy, ro ); s.creux += po * 0.06;',
    '      }',
    /* tampons de regard */
    '      if ( ville > 0.5 && zone == 0.0 && px < 0.1 ) {',
    '        float cu = floor( u / 41.0 ), h = vH( vec2( cu, 320.0 + rue ) ); vec2 q = vec2( u - ( cu + 0.2 + 0.6 * h ) * 41.0, d - ( fract( h * 9.7 ) - 0.5 ) * ( larg.x + larg.y - 1.8 ) ); float ra = length( q );',
    '        if ( ra < 0.5 && h > 0.25 ) { float f = 1.0 - smoothstep( 0.325, 0.325 + 1.5 * px, ra ), an = ( smoothstep( 0.29 - px, 0.29, ra ) - smoothstep( 0.30, 0.30 + px, ra ) ); vec2 da = abs( fract( q / 0.075 ) - 0.5 );',
    '          float mo = 1.0 - smoothstep( 0.2, 0.32, max( da.x, da.y ) ); s.alb = mix( s.alb, vec3( 0.075, 0.068, 0.060 ) * ( 0.75 + 0.6 * mo ), f ); s.alb *= 1.0 - 0.8 * an; s.rug = mix( s.rug, 0.72, f ); s.f0 = mix( s.f0, 0.05, f ); s.n.xy *= 1.0 - f; }',
    '      }',
    '      if ( zone == 0.0 ) peindre( s, marquage( u, d, larg, mq, dr, fu, fd ), P.xz, vieux );',
    '      else { float g = mod( dr, 8.0 ), p = g < 1.5 ? 1.0 - vCreneau( ( d + 0.25 ) / 1.0, 0.5, fd ) : g < 2.5 ? 1.0 : vCreneau( d / 1.0, 0.5, fd ); peindre( s, p, P.xz, vieux ); }',
    '      s.ao *= tr ? mix( 0.62, 1.0, smoothstep( 0.0, 0.16, eb ) ) : 1.0;',
    '      float la = dot( reflect( V, N ), B ); horizon = ( la > 0.0 ? vA.w : vA.z ) * min( 1.0, 0.15 * abs( la ) + 1.7 * la * la );',
    '      s.ao *= 1.0 - 0.42 * max( vA.z, vA.w ) * ( 1.0 - tun ) - 0.18 * min( vA.z, vA.w ) * ( 1.0 - tun );',
    '    }',
    '    N = normalize( N + ( T * s.n.x - B * s.n.y ) * 0.75 );',
    '  } else if ( zone == 2.0 ) {',
    /* ---- accotement : le bitume s’effrite, puis gravier, terre et herbes sèches ---- */
    '    vec4 b = vFin( P.xz, 3.1 ), b2 = texture2D( mGrain, P.xz / 21.0 ); vec3 c, r, c2, r2; vMatiereP( 2, P.xz, 1.0, c, r );',
    '    float he = smoothstep( 0.42, 0.66, b2.a * 0.7 + b.a * 0.4 + 0.30 * smoothstep( 0.2, 1.1, d ) - 0.22 );',
    '    vMatiereP( b2.g > 0.5 ? 8 : 7, P.xz, 1.1, c2, r2 ); if ( b2.g > 0.5 ) c2 = c2 * vec3( 1.25, 1.08, 0.85 );',
    '    s.alb = mix( vec3( 0.265, 0.232, 0.185 ) * vGrain( 2, c ) * ( 0.75 + 0.5 * b2.r ), c2, he ); s.n = vec3( mix( r.xy, r2.xy, he ), 1.0 ); s.rug = 0.95;',
    '    float bo = 1.0 - smoothstep( 0.0, 0.05, d - 0.05 - 0.42 * smoothstep( 0.45, 0.75, b.a * 0.7 + b.g * 0.35 ) );',
    '    if ( bo > 0.0 ) { vec3 ca, ra; vMatiereP( 0, P.xz, 1.0, ca, ra ); s.alb = mix( s.alb, vec3( 0.135, 0.13, 0.12 ) * vGrain( 0, ca ), bo ); s.n.xy = mix( s.n.xy, ra.xy, bo ); }',
    '    s.creux = b.a * 0.5 + b2.a * 0.45; N = normalize( N + vec3( s.n.x, 0.0, s.n.y ) * 0.9 );',
    '    s.ao = bit( dr, 64.0 ) ? mix( 0.5, 1.0, smoothstep( 0.0, 0.7, vUV.z - d ) ) : 1.0; horizon = 0.3 * max( vA.z, vA.w ); s.ao *= 1.0 - 0.35 * max( vA.z, vA.w );',
    '  } else if ( zone == 3.0 ) {',
    /* ---- bordure de granit ---- */
    '    vec3 c, r; vMatiere1( 9, vec2( u, d ) * 1.7, c, r ); float jt = vCreneau( u + 0.013, 0.014, fu ), mi = vH( vec2( floor( u ), 7.0 ) );',
    '    s.alb = vec3( 0.30, 0.292, 0.278 ) * mix( vec3( 1.0 ), vGrain( 9, c ), 1.3 ) * ( 0.78 + 0.34 * mi ) * ( 1.0 - 0.6 * jt ); s.alb *= mix( 0.62, 1.0, smoothstep( 0.0, 0.13, d ) ); s.rug = 0.75; s.n = vec3( r.xy * 0.5, 1.0 );',
    '    N = normalize( N + ( T * s.n.x - B * s.n.y ) * 0.5 ); plat = 0.0; s.ao = 1.0 - 0.3 * max( vA.z, vA.w ) * ( 1.0 - tun );',
    '  } else {',
    /* ---- trottoir : enrobé, dalles de ciment ou pavés, selon la rue ---- */
    '    float st = floor( vA.y * 255.0 + 0.5 ) / 255.0; vec4 b = texture2D( mGrain, P.xz / 7.3 ); vec3 c, r;',
    '    if ( st < 0.55 || tun > 0.5 ) { vMatiereP( 0, P.xz, 1.35, c, r ); s.alb = mix( vec3( 0.135, 0.128, 0.122 ), vec3( 0.205, 0.128, 0.105 ), step( 0.36, st ) ) * vGrain( 0, c ) * ( 0.78 + 0.45 * b.a ); }',
    '    else if ( st < 0.84 ) { vMatiere( 9, vec2( u, d ), vec2( 1.0 ), c, r ); float jt = max( vCreneau( u / 1.6, 0.012, fu / 1.6 ), vBande( d - 0.5 * vUV.z, - 0.01, 0.01, fd ) * step( 1.7, vUV.z ) ); s.alb = vec3( 0.315, 0.30, 0.27 ) * vGrain( 9, c ) * ( 0.75 + 0.45 * b.a ) * ( 0.9 + 0.2 * vH( floor( vec2( u / 1.6, d / 0.9 ) ) ) ) * ( 1.0 - 0.55 * jt ); }',
    '    else { vMatiere( 11, vec2( u, d ), vec2( 0.0 ), c, r ); s.alb = c * vec3( 0.95, 0.9, 0.86 ) * ( 0.75 + 0.45 * b.a ); }',
    '    s.n = vec3( r.xy, 1.0 ); s.rug = 0.86; s.creux = b.a * 0.55 + b.g * 0.35;',
    '    float mu = vUV.z - d; s.alb = mix( s.alb, vec3( 0.13, 0.115, 0.085 ), ( 1.0 - smoothstep( 0.0, 0.35, mu ) ) * smoothstep( 0.35, 0.6, b.g ) * 0.6 );',
    '    N = normalize( N + ( T * s.n.x - B * s.n.y ) * 0.6 ); s.ao = bit( dr, 64.0 ) ? mix( 0.45, 1.0, smoothstep( 0.0, 0.8, mu ) ) : 1.0; horizon = 0.5 * max( vA.z, vA.w ); s.ao *= 1.0 - 0.35 * max( vA.z, vA.w ) * ( 1.0 - tun );',
    '    cote = vec2( 4.2 + d, 0.1 );',
    '  }',
    '  if ( zone == 1.0 ) horizon = 0.2;',
    '  mouiller( s, N, P.xz, smoothstep( 0.45, 0.95, jour ), plat );',
    '  if ( tun > 0.5 ) { so *= smoothstep( 0.6, 1.0, jour ); lam = vLampes( u, cote.x, cote.y, vec2( 0.0, 1.0 ), bit( dr, 8.0 ) ? 1.0 : 0.0 ); s.alb *= 0.82; }',
    '  lam += vec3( 1.0, 0.72, 0.42 ) * ( vB.y * uNuit * 5.5 );',
    '  vec3 col = vEclaire( s.alb, N, s.rug, s.f0, s.ao, s.retro, vRel, so, jour, lam, horizon, vec3( 0.26, 0.24, 0.19 ) );',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), 1.0 );'
  ].join('\n') + '\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}';

  /* roche des falaises, commune au rocher du bord et aux pentes raides du sol fin */
  var ROCHE = [
    'void roche( const in vec3 P, const in vec3 Ng, const in float dist, const in float px, out vec3 alb, out vec3 N, out float rug, out float ao ) {',
    '  vec3 c, n; vTriple( 5, P, 0.62, Ng, c, n, rug ); vec4 g1 = texture2D( mGrain, vec2( P.x + P.z, P.y * 2.3 ) / 31.0 ), g2 = texture2D( mGrain, vec2( P.x - P.z, P.y * 1.3 ) / 9.7 ), g3 = texture2D( mGrain, P.xz / 210.0 );',
    /* de loin, les motifs courts se répéteraient en damier : les longs prennent leur place */
    '  float lo = smoothstep( 60.0, 220.0, dist ); g2 = mix( g2, g1, 0.85 * lo ); vec3 gr = vGrain( 5, c );',
    '  if ( dist < 160.0 ) { vec3 c2, n2; float r2; vTriple( 5, P + 60.0, 0.17, Ng, c2, n2, r2 ); gr *= mix( vec3( 1.0 ), vGrain( 5, c2 ), 0.8 ); n = normalize( n + ( n2 - Ng ) * 1.1 ); }',
    '  if ( dist < 16.0 ) { vec3 c3, n3; float r3; vTriple( 5, P + 23.0, 2.7, Ng, c3, n3, r3 ); float pr = 1.0 - smoothstep( 7.0, 16.0, dist ); gr *= mix( vec3( 1.0 ), vGrain( 5, c3 ), 0.75 * pr ); n = normalize( n + ( n3 - Ng ) * 0.8 * pr ); }',
    /* calcaire gris clair, coulures d’oxyde et de pluie, joints sombres */
    '  vec3 t = mix( vec3( 0.345, 0.335, 0.31 ), vec3( 0.445, 0.385, 0.30 ), smoothstep( 0.35, 0.75, g2.a * 0.6 + g3.a * 0.5 ) ); t = mix( t, vec3( 0.47, 0.30, 0.18 ), smoothstep( 0.60, 0.85, g1.a * 0.7 + g2.g * 0.4 ) * 0.6 );',
    '  t *= 1.0 - ( 0.45 - 0.33 * lo ) * smoothstep( 0.55, 0.85, texture2D( mGrain, vec2( ( P.x + P.z ) / 3.7, P.y / 41.0 ) ).a ) * ( 1.0 - abs( Ng.y ) );',
    '  float cav = smoothstep( 0.15, 0.75, dot( gr, vec3( 0.333 ) ) ); ao = mix( 0.55, 1.0, cav ); alb = t * mix( vec3( 1.0 ), gr, 0.9 - 0.5 * lo ) * ( 0.80 + 0.40 * g2.g ) * ( 1.0 + lo * ( g3.g - 0.5 ) * 0.5 ); N = n;',
    '}'
  ].join('\n');

  var MURS_F = [
    RESERVE_F, ROCHE,
    /* feuilles : une par case, tournée au hasard ; rend l’inclinaison, la hauteur (0 : trou sombre) et le tirage */
    'vec4 feuilles( const in vec2 p ) {',
    '  vec2 i = floor( p ), f = p - i; vec4 r = vec4( 0.0 );',
    '  for ( int b = - 1; b <= 1; b ++ ) for ( int a = - 1; a <= 1; a ++ ) {',
    '    vec2 c = vec2( float( a ), float( b ) ), h = vH2( i + c ), q = f - c - 0.15 - 0.7 * h; float an = ( h.x * 13.0 + h.y * 7.0 ), co = cos( an ), si = sin( an ); q = vec2( co * q.x + si * q.y, co * q.y - si * q.x ); q /= vec2( 0.78, 0.36 + 0.12 * h.y );',
    '    float e = 1.0 - q.x * q.x - q.y * q.y * ( 1.0 + 0.5 * q.x ), z = 0.30 + 0.70 * fract( h.x * 9.0 + h.y * 5.0 ); if ( e > 0.0 && z > r.z ) r = vec4( vec2( co, si ) * ( h.y - 0.5 ) * 1.6 + vec2( - si, co ) * q.y * 0.6, z * ( 0.85 + 0.15 * e ), fract( h.y * 31.0 ) );',
    '  }',
    '  return r;',
    '}',
    /* mur de pierres ou de ciment, coordonnées en mètres le long du mur et vers le haut */
    'void main() {',
    '  mxDx = dFdx( vRel ); mxDy = dFdy( vRel ); float dist = length( vRel ), px = dist * uPixel; vec3 P = cameraPosition + vRel, Ng = normalize( vNor ), N = Ng;',
    '  float zone = vF.x, dr = vF.y, u = vUV.x, v = vUV.y, w = vUV.z, jour = vB.x, var = floor( vA.y * 255.0 + 0.5 ) / 255.0, H = vA.z * 25.5;',
    '  float so = vSoleil( P ) * getShadowMask(), fu = length( vec2( dFdx( u ), dFdy( u ) ) ), fv = length( vec2( dFdx( v ), dFdy( v ) ) ); vec3 T, B; repere( Ng, vUV.xy, T, B );',
    '  vec3 alb = vec3( 0.3 ), c, r = vec3( 0.0, 0.0, 0.9 ), lam = vec3( 0.0 ), emi = vec3( 0.0 ); float rug = 0.9, f0 = 0.035, ao = 1.0, couv = 1.0, retro = 0.0, fn = 0.9; bool tun = bit( dr, 1.0 );',
    '  vec4 b = texture2D( mGrain, vec2( u, v * 1.3 ) / 5.3 ), b2 = texture2D( mGrain, P.xz / 33.0 ); float cou = texture2D( mGrain, vec2( u / 2.3, v / 37.0 + 0.1 ) ).a;',
    '  float pied = 1.0 - smoothstep( 0.0, 0.55, w );',
    '  if ( zone == 10.0 || zone == 11.0 ) {',
    '    int q = zone == 10.0 ? 3 : 4; vMatiere( q, vec2( u, - v ), vec2( 1.0, 0.0 ), c, r );',
    '    alb = c * mix( vec3( 0.92, 0.95, 1.0 ), vec3( 1.12, 1.0, 0.80 ), smoothstep( 0.3, 0.7, var * 0.6 + b2.a * 0.5 ) ) * ( 0.80 + 0.42 * b.a );',
    '    alb = mix( alb, alb * vec3( 0.50, 0.50, 0.46 ), smoothstep( 0.45, 0.80, cou ) * smoothstep( 0.0, 1.2, H ) * 0.75 );',
    '    float mo = smoothstep( 0.50, 0.75, b.g * 0.7 + pied * 0.35 + b2.g * 0.15 ); alb = mix( alb, vec3( 0.13, 0.14, 0.065 ), mo * 0.38 ); fn = 1.25; ao = mix( 0.55, 1.0, smoothstep( 0.05, 0.5, dot( vGrain( q, c ), vec3( 0.333 ) ) ) );',
    /* barbacanes des murs de soutènement */
    '    if ( H > 1.7 && w > 0.2 && w < H - 0.4 ) { vec2 g = vec2( u / 2.6 + 0.5 * floor( v / 1.45 ), v / 1.45 ), f = ( fract( g ) - 0.5 ) * vec2( 2.6, 1.45 ); float t = 1.0 - smoothstep( 0.045 - px, 0.055 + px, length( f ) ); alb *= 1.0 - 0.92 * t; alb *= 1.0 - 0.45 * vBande( f.x, - 0.07, 0.07, fu + 0.05 ) * step( f.y, 0.0 ) * smoothstep( - 0.75, 0.0, f.y ); }',
    '  } else if ( zone == 12.0 ) {',
    '    vMatiere1( 9, vec2( u, v ) * 1.5, c, r ); float lo = vCreneau( u / 0.95 + 0.004, 0.014, fu / 0.95 ); alb = vec3( 0.40, 0.375, 0.325 ) * mix( vec3( 1.0 ), vGrain( 9, c ), 1.2 ) * ( 0.72 + 0.35 * vH( vec2( floor( u / 0.95 ), 3.0 ) ) + 0.2 * b.a ) * ( 1.0 - 0.6 * lo );',
    '    alb = mix( alb, vec3( 0.20, 0.19, 0.15 ), smoothstep( 0.5, 0.8, b.g ) * 0.45 ); fn = 0.6;',
    '  } else if ( zone == 13.0 ) {',
    /* enduit teinté : ocres, roses et crèmes du pays */
    '    vMatiere( 6, vec2( u, - v ), vec2( 1.0 ), c, r ); float k = fract( var * 5.0 ); vec3 t = var < 0.2 ? vec3( 0.62, 0.40, 0.20 ) : var < 0.4 ? vec3( 0.66, 0.42, 0.32 ) : var < 0.65 ? vec3( 0.70, 0.60, 0.43 ) : var < 0.85 ? vec3( 0.72, 0.68, 0.60 ) : vec3( 0.62, 0.52, 0.42 );',
    '    alb = t * mix( 0.88, 1.08, k ) * mix( vec3( 1.0 ), vGrain( 6, c ), 0.8 ) * ( 0.84 + 0.28 * b.a ); alb *= 1.0 - 0.42 * smoothstep( 0.48, 0.85, cou ) * smoothstep( 0.0, 1.0, H - w + 0.4 ); alb = mix( alb, vec3( 0.22, 0.20, 0.15 ), pied * smoothstep( 0.25, 0.6, b.g ) * 0.7 ); fn = 0.5;',
    '  } else if ( zone == 14.0 ) {',
    '    roche( P, Ng, dist, px, alb, N, rug, ao ); fn = 0.0;',
    /* herbes et buissons sur les replats */
    '    float re = smoothstep( 0.42, 0.66, Ng.y + ( b2.a - 0.5 ) * 0.6 + ( b.a - 0.5 ) * 0.5 ); if ( re > 0.0 ) { vec3 c2, r2; vMatiereP( 8, P.xz, 1.0, c2, r2 ); alb = mix( alb, c2 * vec3( 1.25, 1.12, 0.9 ), re ); N = normalize( mix( N, Ng, re ) ); }',
    '    ao *= mix( 0.62, 1.0, smoothstep( 0.0, 1.0, w ) );',
    '  } else if ( zone == 15.0 ) {',
    /* acier galvanisé */
    '    alb = vec3( 0.40, 0.41, 0.415 ) * ( 0.72 + 0.4 * b.a ) * ( 1.0 - 0.45 * smoothstep( 0.55, 0.85, cou ) ); alb = mix( alb, vec3( 0.24, 0.13, 0.07 ), smoothstep( 0.70, 0.86, b.g ) * 0.6 ); f0 = 0.26; rug = 0.46 + 0.25 * b.a; ao = 0.85; alb *= 1.0 - 0.5 * vCreneau( u / 4.0, 0.004, fu / 4.0 );',
    '  } else if ( zone == 16.0 ) {',
    '    vec3 t = var < 0.05 ? mix( vec3( 0.70 ), vec3( 0.55, 0.03, 0.03 ), step( 0.5, fract( u * 2.2 ) ) ) : var < 0.4 ? vec3( 0.60, 0.60, 0.57 ) : var < 0.7 ? vec3( 0.075, 0.12, 0.095 ) : vec3( 0.16, 0.165, 0.17 ); alb = t * ( 0.8 + 0.3 * b.a ); retro = var < 0.05 ? 0.6 : 0.0; alb = mix( alb, vec3( 0.24, 0.12, 0.06 ), smoothstep( 0.74, 0.88, b.g ) * 0.5 ); rug = 0.5; f0 = 0.05;',
    '  } else if ( zone == 17.0 ) {',
    '    vMatiere( 9, vec2( u, - v ), vec2( 1.0 ), c, r ); alb = c * vec3( 1.0, 1.02, 1.12 ) * ( 0.80 + 0.36 * b.a ); alb *= 1.0 - 0.45 * smoothstep( 0.48, 0.82, cou ); fn = 0.6; float jo = max( vCreneau( u / 3.0, 0.006, fu / 3.0 ), vCreneau( v / 1.25, 0.012, fv / 1.25 ) * step( 1.6, H ) ); alb *= 1.0 - 0.45 * jo;',
    '    if ( H > 1.7 && w > 0.2 && w < H - 0.4 && w < 5.0 && ! tun ) { vec2 f = ( fract( vec2( u / 3.0 + 0.5, v / 1.6 ) ) - 0.5 ) * vec2( 3.0, 1.6 ); float t = 1.0 - smoothstep( 0.04 - px, 0.05 + px, length( f ) ); alb *= 1.0 - 0.92 * t; alb *= 1.0 - 0.5 * vBande( f.x, - 0.06, 0.06, fu + 0.05 ) * step( f.y, 0.0 ) * smoothstep( - 0.8, 0.0, f.y ); }',
    '  } else if ( zone == 18.0 ) {',
    /* haie : feuillage en petites touches, creux sombres */
    '    vec2 q = vec2( u, v ); float f1 = vBruit( q * 3.1 ), f3 = vBruit( q * 11.0 + 5.0 ), lo = 1.0 - smoothstep( 0.012, 0.045, px ); vec3 fe = vec3( 0.0, 0.0, 0.45 ); float te = 0.5;',
    '    if ( lo > 0.0 ) { vec4 z = feuilles( q * 25.0 ), y = feuilles( q * 18.0 + 31.7 ); if ( y.z > z.z + 0.12 ) z = y; fe = mix( fe, z.xyz, lo ); te = mix( 0.5, z.w, lo ); }',
    '    vec3 t = var < 0.33 ? vec3( 0.058, 0.098, 0.024 ) : var < 0.66 ? vec3( 0.088, 0.122, 0.034 ) : vec3( 0.044, 0.082, 0.036 ); t = mix( t, t.grb * vec3( 1.1, 1.0, 0.8 ) + vec3( 0.03, 0.01, 0.0 ), smoothstep( 0.90, 1.0, te ) );',
    '    alb = t * ( 0.30 + 1.55 * fe.z ) * ( 0.72 + 0.56 * te ) * ( 0.70 + 0.60 * f1 ); ao = mix( 0.28, 1.0, smoothstep( 0.05, 0.75, fe.z ) ) * mix( 0.5, 1.0, smoothstep( 0.0, 0.6, w ) ) * ( 0.70 + 0.45 * f3 );',
    '    N = normalize( Ng + T * ( fe.x * 0.9 + ( f3 - 0.5 ) * 0.9 ) + B * ( fe.y * 0.7 + ( f1 - 0.5 ) * 0.8 ) + vec3( 0.0, 0.30, 0.0 ) ); rug = 0.68;',
    '  } else if ( zone == 19.0 ) {',
    '    float ba = vCreneau( u / 0.115 + 0.07, 0.14, fu / 0.115 ); couv = max( ba, max( vBande( v, 1.50, 1.53, fv ), vBande( v, 0.70, 0.73, fv ) ) ); alb = var < 0.4 ? vec3( 0.55 ) : var < 0.7 ? vec3( 0.05, 0.085, 0.065 ) : vec3( 0.035 ); rug = 0.5; N = normalize( Ng + T * ( fract( u / 0.115 + 0.07 ) / 0.14 - 0.5 ) * 1.2 * step( px, 0.02 ) );',
    '  } else if ( zone == 23.0 ) {',
    /* balustre tourné : on découpe sa silhouette, la normale fait le tour */
    '    float t = v / 0.78, x = ( fract( u / 0.24 ) - 0.5 ) * 0.24, ra = 0.040 + 0.046 * exp( - pow( ( t - 0.36 ) / 0.17, 2.0 ) ) + 0.040 * ( smoothstep( 0.86, 0.90, t ) + 1.0 - smoothstep( 0.06, 0.10, t ) ) + 0.018 * exp( - pow( ( t - 0.80 ) / 0.03, 2.0 ) );',
    '    couv = vBande( x, - ra, ra, fu ); alb = vec3( 0.56, 0.54, 0.49 ) * ( 0.78 + 0.34 * b.a ) * ( 1.0 - 0.35 * smoothstep( 0.5, 0.8, cou ) ); N = normalize( Ng + T * clamp( x / ra, - 0.95, 0.95 ) * 1.6 ); ao = 0.75;',
    '  } else if ( zone == 21.0 ) {',
    '    float fi = texture2D( mGrain, vec2( u / 6.0, v * 1.7 ) ).a, f2 = texture2D( mGrain, vec2( u / 1.7, v * 6.1 ) ).g; alb = mix( vec3( 0.36, 0.245, 0.145 ), vec3( 0.38, 0.345, 0.285 ), smoothstep( 0.3, 0.65, b2.a ) ) * ( 0.50 + 0.9 * fi ) * ( 0.70 + 0.6 * f2 ); alb *= 1.0 - 0.55 * smoothstep( 0.60, 0.66, texture2D( mGrain, vec2( u / 3.3, v * 4.3 ) ).g ); rug = 0.92; alb *= 1.0 - 0.7 * vCreneau( u / 4.0, 0.004, fu / 4.0 );',
    '  } else if ( zone == 22.0 ) {',
    '    vMatiere( 10, vec2( u, v ) * 1.0, vec2( 0.0 ), c, r ); alb = c * ( 0.7 + 0.5 * b.a ); fn = 1.3;',
    '  } else {',
    /* ---- voûte ---- */
    '    float d = ( vA.x * 255.0 - 128.0 ) / 10.0, h = vA.y * 10.2, led = bit( dr, 8.0 ) ? 1.0 : 0.0; vMatiere( 9, vec2( u, - v ), vec2( 1.0 ), c, r ); fn = 0.8;',
    '    float jo = max( vCreneau( u / 5.0, 0.008, fu / 5.0 ), 0.6 * vCreneau( v / 2.4, 0.008, fv / 2.4 ) ); alb = vec3( 0.33, 0.315, 0.28 ) * vGrain( 9, c ) * ( 0.68 + 0.5 * b.a ) * ( 1.0 - 0.5 * jo );',
    /* suie en haut, bande claire à hauteur d’yeux, projections en bas, infiltrations */
    '    alb *= mix( 1.0, 0.55, smoothstep( 2.6, 4.6, h ) ); alb = mix( alb, vec3( 0.50, 0.49, 0.45 ) * ( 0.75 + 0.35 * b.a ), 0.65 * vBande( h, 0.35, 1.75, fv ) * ( 1.0 - 0.6 * jo ) ); alb *= mix( 0.55, 1.0, smoothstep( 0.0, 0.7, h ) ); alb *= 1.0 - 0.5 * smoothstep( 0.55, 0.85, cou );',
    '    if ( h < 4.0 && h > 2.55 ) { float ca = vBande( h, 2.75, 2.95, fv ); alb = mix( alb, vec3( 0.07 ) * ( 0.5 + vCreneau( h / 0.05, 0.6, fv / 0.05 ) ), ca * 0.85 ); }',
    '    vec2 n2 = normalize( vec2( - d, 2.4 - h ) ); lam = vLampes( u, d, h, n2, led ); float la = abs( mod( u, 10.0 ) - 5.0 ), bl = vBande( la, - 1.0, 0.62, fu ) * vBande( abs( d ), 1.58, 1.82, length( vec2( dFdx( d ), dFdy( d ) ) ) ) * step( 4.0, h );',
    '    emi = mix( vec3( 1.0, 0.55, 0.18 ) * 3.6, vec3( 0.90, 0.96, 1.0 ) * 4.2, led ) * bl; ao = 0.8;',
    '  }',
    '  if ( couv < 0.02 ) discard;',
    '#ifdef ECO',
    '  if ( couv < 0.99 && couv < vH( gl_FragCoord.xy ) ) discard; couv = 1.0;',
    '#endif',
    '  if ( fn > 0.0 && dist < 140.0 ) N = vNormale( N, T, B, r.xy, fn * ( 1.0 - smoothstep( 60.0, 140.0, dist ) ) );',
    '  ao *= mix( 0.55, 1.0, smoothstep( 0.0, 0.5, w ) ) * ( 1.0 - 0.30 * vA.w );',
    '  float mo = vEau.y * smoothstep( 0.45, 0.95, jour ); alb *= mix( 1.0, 0.66, mo ); rug = mix( rug, rug * 0.55, mo );',
    '  if ( tun ) { so *= smoothstep( 0.6, 1.0, jour ); if ( zone != 20.0 ) lam = vLampes( u, 4.2, w, vec2( - 0.9, 0.4 ), bit( dr, 8.0 ) ? 1.0 : 0.0 ); }',
    '  lam += vec3( 1.0, 0.72, 0.42 ) * ( vB.y * uNuit * 5.5 );',
    '  vec3 col = vEclaire( alb, N, rug, f0, ao, retro, vRel, so, jour, lam, - 0.2, vec3( 0.18, 0.16, 0.12 ) ) + emi;',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), couv );'
  ].join('\n') + '\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}';

  /* ---------------------------------------------------------------- sol fin */
  var SOL_V = [
    'attribute vec4 aBloc, aCase;',                 // coin par rapport à la caméra, pas, couche ; case, niveau
    'uniform highp usampler2DArray uSolH;',
    'uniform vec3 uPortee;',                        // portée du niveau 0, hauteur de la caméra au-dessus du sol, altitude de la caméra
    'varying vec3 vRel;', 'varying vec2 vCl;', 'varying vec2 vLoc;',
    'float lireH( const in int l, const in ivec2 p, const in int c ) {',
    '  ivec2 o = l == 0 ? ivec2( 0 ) : l == 1 ? ivec2( 0, 257 ) : l == 2 ? ivec2( 129, 257 ) : l == 3 ? ivec2( 194, 257 ) : ivec2( 227, 257 );',
    '  return float( texelFetch( uSolH, ivec3( o + p, c ), 0 ).r ) * 0.02 - 20.0;',
    '}',
    'void main() {',
    '  int l = int( aCase.z ), c = int( aBloc.w ); ivec2 p = ivec2( aCase.xy + position.xy + 0.5 );',
    '  vec2 xz = aBloc.xy + position.xy * aBloc.z; float h = lireH( l, p, c ), R = uPortee.x * exp2( float( l ) ), d = length( vec3( xz, uPortee.y ) );',
    '  float t = clamp( ( d - 0.66 * R ) / ( 0.30 * R ), 0.0, 1.0 );',
    '  if ( l < 4 && t > 0.0 ) { ivec2 a = p / 2, b = ( p + 1 ) / 2; h = mix( h, 0.5 * ( lireH( l + 1, a, c ) + lireH( l + 1, b, c ) ), t ); }',
    '  vLoc = ( aCase.xy + position.xy ) * aBloc.z / 512.0; h -= position.z * ( 1.2 + aBloc.z * 0.45 );',
    '  vRel = vec3( xz.x, h - uPortee.z, xz.y ); vCl = vec2( aBloc.w, aCase.w );',
    '  vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 ); vec3 transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );',
    '  #include <shadowmap_vertex>',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '}'
  ].join('\n');

  var SOL_LIB = [
    'uniform highp sampler2DArray uCarteF;', 'uniform highp usampler2DArray uNature;', 'uniform highp usampler2D uIndex;', 'uniform sampler2DArray uPhoto;', 'uniform sampler2DArray uPhotoD;', 'uniform vec4 uZoneC;', 'uniform float uModele;',
    ROCHE,
    /* couche de relief et couche de photo fine de la tuile qui contient xz (−1 : aucune) */
    'ivec2 couches( const in vec2 xz, out vec2 f ) { vec2 g = ( xz - uZoneC.xy ) / 512.0; f = fract( g ); uvec4 t = texelFetch( uIndex, ivec2( clamp( floor( g ), vec2( 0.0 ), uZoneC.zw - 1.0 ) ), 0 ); return ivec2( int( t.r ) - 1, int( t.g ) - 1 ); }',
    'vec3 photo( const in vec2 f, const in ivec2 k ) { vec2 uv = f * ( 512.0 / 520.0 ) + 4.0 / 520.0; vec3 a = texture( uPhotoD, vec3( uv, float( k.x ) ) ).rgb; if ( k.y >= 0 ) { vec2 e = min( f, 1.0 - f ); a = mix( a, texture( uPhoto, vec3( uv, float( k.y ) ) ).rgb, smoothstep( 0.0, 0.004, min( e.x, e.y ) ) ); } return a; }',
    /*
     * matière du sol : photo au loin, quatre matières de près. Ng : normale de la maille ; plate : distance au bord de la route (m)
     */
    'void solFin( const in vec3 P, const in vec3 Ng, const in float dist, const in float px, const in vec2 f, const in ivec2 k, const in float plate, out vec3 al, out vec3 N, out float rug, out float ao, out float creux ) {',
    '  vec2 xz = P.xz; vec3 ph = photo( f, k ); N = Ng; rug = 0.92; ao = 1.0;',
    '  vec4 g1 = texture2D( mGrain, xz / 57.3 ), g2 = texture2D( mGrain, mat2( 0.829, 0.559, -0.559, 0.829 ) * xz / 241.0 ), g3 = texture2D( mGrain, mat2( 0.545, -0.838, 0.838, 0.545 ) * xz / 1730.0 ), g0 = texture2D( mGrain, mat2( 0.616, -0.788, 0.788, 0.616 ) * xz / 8.3 );',
    '  float so = ph.r + ph.g + ph.b + 1e-4, vert = smoothstep( 0.00, 0.12, ( 2.0 * ph.g - ph.r - ph.b ) / so ), veg = clamp( vert * 0.9 * ( 1.0 - 0.75 * smoothstep( 0.33, 0.75, so ) ), 0.0, 1.0 );',
    '  float pente = smoothstep( 0.10, 0.34, 1.0 - Ng.y ), loin = 1.0 - smoothstep( 160.0, 1000.0, dist ), mil = 1.0 - smoothstep( 60.0, 320.0, dist );',
    /* de loin : comme le sol du décor, pour que l’un se fonde dans l’autre */
    '  float mo = ( g3.a - 0.5 ) * 0.30 + ( g3.g - 0.5 ) * 0.18 + veg * ( g2.r - 0.46 ) * 0.7 + pente * ( 1.0 - 0.65 * veg ) * ( g2.g - 0.5 ) * 0.9 + ( g2.a - 0.5 ) * 0.2 + loin * ( veg * ( g1.r - 0.46 ) * 0.75 + ( 1.0 - veg ) * ( g1.g - 0.5 ) * 0.40 ) + mil * ( veg * ( g0.r - 0.46 ) * 0.7 + ( 1.0 - veg ) * ( g0.g - 0.5 ) * 0.5 );',
    '  vec3 a = ph * mix( vec3( 1.0 ), vec3( 0.70, 0.66, 0.60 ), smoothstep( 0.55, 1.45, so ) * ( 0.70 + 0.6 * g2.a ) ) * mix( vec3( 1.0 ), vec3( 1.10, 1.08, 0.66 ), veg ) * max( 0.2, 1.0 + mo );',
    '  al = a / ( 1.0 + 1.15 * a ); al = max( vec3( 0.0 ), mix( vec3( dot( al, vec3( 0.30, 0.59, 0.11 ) ) ), al, 1.16 ) ) * 1.10;',
    '  creux = g0.a * 0.5 + g1.a * 0.4;',
    '  float kp = 1.0 - smoothstep( 22.0, 95.0, dist * ( 0.75 + 0.5 * g1.a ) ); float ra = smoothstep( 0.62, 0.80, 1.0 - Ng.y + ( g0.g - 0.5 ) * 0.25 + 0.32 );',
    '  uint na = 3u;',
    '  if ( k.x >= 0 ) { vec2 q = f * 64.0 + ( vec2( g0.a + g1.r, g0.g + g1.a ) - 0.95 ) * 1.6; na = texelFetch( uNature, ivec3( ivec2( clamp( q, 0.0, 63.0 ) ), k.x ), 0 ).r & 15u; }',
    '  if ( na == 0u ) ra = max( ra, smoothstep( 0.35, 0.6, g0.g * 0.6 + g1.g * 0.5 ) );',
    '  if ( kp > 0.0 || ra * loin > 0.0 ) {',
    '    vec3 c1 = vec3( 0.2 ), r1 = vec3( 0.0, 0.0, 0.9 ), c2, r2, teinte = clamp( al / max( dot( al, vec3( 0.333 ) ), 0.02 ), 0.5, 1.7 ); float cl = dot( al, vec3( 0.333 ) );',
    '    if ( kp > 0.0 ) {',
    /* deux matières mêlées par taches ; l’herbe sèche gagne en s’éloignant de la route */
    '      int m1 = na == 2u || na == 1u ? 8 : na == 4u || na == 7u ? 9 : na == 5u ? 2 : na == 6u ? 9 : 7, m2 = na == 4u ? 2 : na == 5u || na == 2u || na == 1u ? 7 : 8;',
    '      float me = smoothstep( 0.44, 0.60, g0.a * 0.62 + g1.a * 0.42 + veg * 0.16 - 0.06 ); if ( na == 4u || na == 6u ) me *= 0.35; if ( na == 7u ) { me = smoothstep( 0.42, 0.62, veg * 1.1 + ( g0.a - 0.5 ) * 0.5 ); teinte = mix( vec3( 1.0 ), teinte, max( 0.35, me ) ); }',
    '      float gv = ( 1.0 - smoothstep( 0.1, 2.6, plate + ( g0.a - 0.5 ) * 2.4 ) ) * 0.85; if ( m1 == 7 && vH( floor( xz * 0.0 ) ) < 2.0 && gv > 0.5 ) m1 = 2;',
    '      vMatiereP( m1, xz, 1.0, c1, r1 ); vMatiereP( m2, xz, 0.93, c2, r2 ); if ( m2 == 8 ) c2 = c2 * mix( vec3( 1.42, 1.16, 0.72 ), vec3( 1.02, 1.05, 0.80 ), smoothstep( 0.35, 0.65, veg + ( g1.r - 0.4 ) * 0.6 ) );',
    '      me *= 1.0 - gv; me = smoothstep( 0.25, 0.75, me + ( dot( vGrain( m2, c2 ), vec3( 0.333 ) ) - 1.0 ) * 0.22 );',
    '      c1 = mix( c1, c2, me ); r1 = mix( r1, r2, me ); c1 *= mix( vec3( 1.0 ), teinte, 0.45 ) * mix( 1.0, clamp( cl / 0.16, 0.6, 1.35 ), 0.55 );',
    /* cour de ville : dalles grises de 80 cm, un joint creux, un peu de terre dans les taches */
    '      if ( na == 7u ) { vec2 dl = abs( fract( xz / 0.8 ) - 0.5 ); float lj = 0.012 + 0.8 * px, jo = smoothstep( 0.5 - lj, 0.5 - lj * 0.3, max( dl.x, dl.y ) ) * clamp( 0.03 / ( px + 0.03 ), 0.0, 1.0 ), du = 1.0 - me; c1 = mix( c1, dot( c1, vec3( 0.333 ) ) * vec3( 0.90, 0.885, 0.855 ) * ( 0.94 + 0.12 * vH( floor( xz / 0.8 ) ) ), 0.8 * du ); c1 *= 1.0 - 0.45 * jo * du; }',
    '      vec3 g5 = vFin( xz, 1.93 ).rga; c1 *= 0.86 + 0.30 * g5.y;',
    '      al = mix( al, c1, kp ); N = normalize( N + vec3( r1.x, 0.0, r1.y ) * 1.0 * kp ); rug = mix( rug, r1.z, kp * 0.5 );',
    '    }',
    '    if ( ra > 0.0 ) { vec3 cr, nr; float rr, ar; roche( P, Ng, dist, px, cr, nr, rr, ar ); cr *= mix( 1.0, clamp( cl / 0.19, 0.6, 1.25 ), 0.5 ); float kr = ra * mix( 0.45, 1.0, kp ) * loin; al = mix( al, cr, kr ); N = normalize( mix( N, nr, kr ) ); rug = mix( rug, rr, kr ); ao = mix( ao, ar, kr ); }',
    '  }',
    '}',
    'void rendreSol( const in vec3 rel, const in vec3 P, const in vec3 al0, const in vec3 N0, const in float rug0, const in float ao, const in float creux, const in float so, const in float jour, const in vec3 lam, const in float dist, const in vec3 Ng ) {',
    '  vec3 al = al0, N = N0; float rug = rug0, mo = vEau.y; al *= mix( 1.0, 0.60, mo ); rug = mix( rug, 0.55, mo );',
    /* le décor lointain adoucit ses ombres propres (uModele) : on le rejoint en 900 m */
    '  float lo = smoothstep( 250.0, 900.0, dist ); vec3 Nl = normalize( mix( N, vec3( 0.0, 1.0, 0.0 ), lo * ( 1.0 - uModele ) * 0.6 ) );',
    '  vec3 col = vEclaire( al, Nl, rug, 0.03, ao, 0.0, rel, so, jour, lam, 0.1, vec3( 0.18, 0.16, 0.11 ) );',
    '  gl_FragColor = vec4( mBrume( col, rel, cameraPosition.y ), 1.0 );',
    '}'
  ].join('\n');

  var SOL_F = [
    'varying vec3 vRel;', 'varying vec2 vCl;', '#define vCouche floor( vCl + 0.5 )', 'varying vec2 vLoc;', SOL_LIB,
    'void main() {',
    '  mxDx = dFdx( vRel ); mxDy = dFdy( vRel ); vec3 P = cameraPosition + vRel; float dist = length( vRel ), px = dist * uPixel; vec2 f = vLoc; int L = int( vCouche.x + 0.5 ); ivec2 k = ivec2( L, int( floor( vCouche.y + 0.5 ) ) );',
    '#ifdef TROUS',
    '  if ( texelFetch( uCarteF, ivec3( ivec2( clamp( f * 256.0, 0.0, 255.0 ) ), L ), 0 ).a > 0.5 ) discard;',
    '#endif',
    '  vec4 ct = texture( uCarteF, vec3( clamp( f, 0.002, 0.998 ), float( L ) ) ); vec2 n = ct.xy * 2.0 - 1.0; n *= abs( n ); vec3 Ng = vec3( n.x, sqrt( max( 0.02, 1.0 - dot( n, n ) ) ), n.y ), N, al; float rug, ao, cr;',
    '  float so = vSoleil( P ) * getShadowMask();',
    '  solFin( P, Ng, dist, px, f, k, ct.z * 12.14 - 4.0, al, N, rug, ao, cr );',
    '  rendreSol( vRel, P, al, N, rug, ao, cr, so, 1.0, vec3( 0.0 ), dist, Ng );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  /* talus et couronnements : même matière que le sol fin, sur la géométrie de la réserve */
  var TALUS_F = [
    RESERVE_F, SOL_LIB,
    'void main() {',
    '  mxDx = dFdx( vRel ); mxDy = dFdy( vRel ); vec3 P = cameraPosition + vRel; float dist = length( vRel ), px = dist * uPixel; vec2 f; ivec2 k = couches( P.xz, f );',
    '  vec3 Ng = normalize( vNor ), N, al; float rug, ao, cr, so = vSoleil( P ) * getShadowMask();',
    '  if ( k.x < 0 ) { al = vec3( 0.19, 0.17, 0.12 ) * ( 0.7 + 0.6 * texture2D( mGrain, P.xz / 9.0 ).a ); N = Ng; rug = 0.95; ao = 1.0; cr = 0.0; } else solFin( P, Ng, dist, px, f, k, vUV.z > 3.5 ? 6.0 : vUV.y, al, N, rug, ao, cr );',
    '  if ( vUV.z < 1.5 ) ao *= mix( bit( vF.y, 64.0 ) ? 0.5 : 0.9, 1.0, smoothstep( 0.0, 0.8, vUV.y ) );',
    '  vec3 lam = vec3( 1.0, 0.72, 0.42 ) * ( vB.y * uNuit * 5.5 );',
    '  rendreSol( vRel, P, al, N, rug, ao, cr, so, 1.0, lam, dist, Ng );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  /* profondeur seule, pour les ombres portées */
  var OMBRE_V = [
    'attribute vec4 aP, aQ, aN;', 'uniform vec4 uOrigine;', 'uniform float uCamY;', 'uniform vec3 uCam;', 'varying vec3 vO;',
    'void main() { vec3 rel = vec3( ( aQ.x - uOrigine.x ) * 16.0 + aP.x - uOrigine.z, aP.y - uCamY, ( aQ.y - uOrigine.y ) * 16.0 + aP.z - uOrigine.w ); vO = vec3( aP.w, aQ.z / 512.0, aN.w * 127.0 );',
    '  gl_Position = projectionMatrix * viewMatrix * vec4( rel + uCam, 1.0 ); }'
  ].join('\n');
  var OMBRE_F = [
    '#include <packing>', 'varying vec3 vO;',
    'void main() {',
    '  if ( vO.z > 18.5 && vO.z < 19.5 && fract( vO.x / 0.115 ) > 0.3 ) discard;',
    '  if ( vO.z > 22.5 && abs( fract( vO.x / 0.24 ) - 0.5 ) * 0.24 > 0.075 ) discard;',
    '  gl_FragColor = packDepthToRGBA( gl_FragCoord.z );',
    '}'
  ].join('\n');

  /* ---------------------------------------------------------------- traces de pneus */
  var TRACE_V = [
    'attribute vec3 aTrace;', 'attribute float aBord;', 'uniform vec3 uFin;', 'varying vec3 vRel;', 'varying vec4 vT;',
    'void main() {',
    '  vRel = position.xyz - uFin; vT = vec4( aBord, aTrace );',
    '  vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 ); vec3 transformedNormal = vec3( 0.0, 1.0, 0.0 );',
    '  #include <shadowmap_vertex>',
    '  vec3 r = mat3( viewMatrix ) * vRel; gl_Position = projectionMatrix * vec4( r, 1.0 ); vec4 q = projectionMatrix * vec4( r * 0.9985, 1.0 ); gl_Position.z = q.z / q.w * gl_Position.w;',
    '}'
  ].join('\n');
  var TRACE_F = [
    'varying vec3 vRel;', 'varying vec4 vT;',
    'void main() {',
    '  mxDx = dFdx( vRel ); mxDy = dFdy( vRel ); float dist = length( vRel ); vec3 P = cameraPosition + vRel; float so = vSoleil( P ) * getShadowMask(), g = vFin( P.xz, 0.7 ).g;',
    '  float x = vT.x * 0.5 * vT.w / max( fwidth( vT.x * 0.5 * vT.w ), 1e-4 ), l = clamp( 0.5 * vT.w / max( fwidth( vT.x * 0.5 * vT.w ), 1e-4 ) - abs( x ), 0.0, 1.0 );',
    '  float a = vT.y * l * ( 0.55 + 0.45 * smoothstep( 0.2, 0.7, g ) ) * ( 0.75 + 0.25 * smoothstep( 0.3, 0.9, abs( vT.x ) ) ) * ( 1.0 - 0.6 * vEau.y );',
    '  vec3 col = vEclaire( vec3( 0.022 ), vec3( 0.0, 1.0, 0.0 ), 0.75, 0.035, 1.0, 0.0, vRel, so, 1.0 - vSousTerreT.w, vSousTerreT.rgb * 0.6 * vSousTerreT.w, 0.2, vec3( 0.2 ) );',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), a );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');

  /* ---------------------------------------------------------------- touffes */
  var TOUFFE_V = [
    'attribute vec4 aCarre;', 'uniform highp usampler2DArray uSolH;', 'uniform highp usampler2DArray uNature;', 'uniform highp usampler2D uIndex;', 'uniform highp sampler2DArray uCarteF;', 'uniform highp sampler2DArray uPhotoD;', 'uniform vec4 uZoneC;', 'uniform vec4 uSuivi;', 'uniform vec4 uRond;',
    'attribute float aRang;', 'varying vec3 vRel;', 'varying vec2 vUv;', 'varying vec3 vTeinte;', 'varying float vHaut;', 'varying vec3 vN;',
    'float lireH( const in ivec2 p, const in int c ) { return float( texelFetch( uSolH, ivec3( clamp( p, ivec2( 0 ), ivec2( 256 ) ), c ), 0 ).r ) * 0.02 - 20.0; }',
    'void main() {',
    '  gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 ); vRel = vec3( 0.0 ); vUv = vec2( 0.0 ); vTeinte = vec3( 0.0 ); vHaut = 0.0; vN = vec3( 0.0, 1.0, 0.0 );',
    '  vec4 worldPosition = vec4( 0.0, 0.0, 0.0, 1.0 ); vec3 transformedNormal = vec3( 0.0, 1.0, 0.0 );',
    /* place de la touffe : huit par huit dans le carré, décalée au hasard */
    '  float k = aRang, pas = aCarre.z / 8.0; vec2 c = vec2( mod( k, 8.0 ), floor( k / 8.0 ) ), id = floor( aCarre.xy / pas + c + 0.5 ); vec2 h = vH2( mod( id, 4096.0 ) + aCarre.z * 7.0 ), h2 = vH2( mod( id, 4096.0 ) + 51.3 + aCarre.z );',
    '  vec2 xz = ( id + 0.1 + 0.8 * h ) * pas, g = xz / 512.0, f = fract( g );',                      // par rapport au coin de la zone
    '  int L = int( texelFetch( uIndex, ivec2( clamp( floor( g ), vec2( 0.0 ), uZoneC.zw - 1.0 ) ), 0 ).r ) - 1; if ( L < 0 ) return;',
    '  vec4 ct = texture( uCarteF, vec3( f, float( L ) ) ); if ( ct.a > 0.02 ) return; float dr = ct.z * 12.14 - 4.0;',
    '  uint na = texelFetch( uNature, ivec3( ivec2( f * 64.0 ), L ), 0 ).r; float den = float( na >> 4u ) / 15.0; na = na & 15u;',
    '  float t = na == 1u ? 1.0 : na == 2u ? 0.9 : na == 3u ? 0.6 : na == 0u ? 0.42 : na == 5u ? 0.05 : 0.0; t *= 0.55 + 0.6 * den;',
    '  vec2 n = ct.xy * 2.0 - 1.0; n *= abs( n ); float ny = sqrt( max( 0.02, 1.0 - dot( n, n ) ) );',
    '  float amas = texture2D( mGrain, xz / 23.0 ).a; t *= smoothstep( 0.30, 0.62, amas + 0.22 * h2.x ) * smoothstep( 0.45, 0.75, ny );',
    '  float bord = smoothstep( 0.02, 0.35, dr ) * ( 1.0 - smoothstep( 0.9, 2.6, dr ) ); if ( na < 4u || na == 5u ) t = max( t, bord * 0.95 ); t *= smoothstep( 0.02, 0.40, dr + ( h.x - 0.5 ) * 0.2 );',
    '  if ( h2.y > t ) return;',
    '  vec2 q = f * 256.0, i = floor( q ), r = q - i; ivec2 p = ivec2( i ); float a = lireH( p, L ), b = lireH( p + ivec2( 1, 0 ), L ), d = lireH( p + ivec2( 0, 1 ), L ), e = lireH( p + ivec2( 1, 1 ), L );',
    '  float y = r.x > r.y ? a + ( b - a ) * r.x + ( e - b ) * r.y : a + ( e - d ) * r.x + ( d - a ) * r.y; if ( y < 0.4 ) return;',
    '  vec3 o = vec3( xz.x + uRond.z, y, xz.y + uRond.w ) - cameraPosition; float dist = length( o );',
    /* six espèces ; l’herbe sèche d’abord, le vert à l’ombre et dans les creux, les buissons loin du bord */
    '  float es = floor( fract( h.y * 7.31 + amas * 2.0 ) * 6.0 ), se = texture2D( mGrain, xz / 61.0 + 0.4 ).g; if ( es > 4.5 && h2.x < 0.45 ) es = 0.0; if ( ( es == 1.0 || es == 3.0 ) && se < 0.52 ) es = es == 1.0 ? 0.0 : 2.0; if ( es > 3.5 && dr < 1.4 ) es -= 3.0; if ( na == 0u && es < 1.5 ) es = 4.0;',
    '  float ta = ( es < 0.5 ? 0.46 : es < 1.5 ? 0.38 : es < 2.5 ? 0.62 : es < 3.5 ? 0.30 : es < 4.5 ? 0.62 : 0.78 ) * ( 0.65 + 0.75 * h2.x ); if ( aCarre.z > 6.0 ) ta *= 1.25;',
    '  ta *= aCarre.z < 6.0 ? 1.0 - smoothstep( uRond.x * 0.75, uRond.x, dist ) : 1.0 - smoothstep( uRond.y * 0.80, uRond.y, dist ); if ( ta < 0.02 ) return;',
    '  ta *= mix( 0.45, 1.0, smoothstep( 0.1, 1.2, dr ) );',
    '  float an = h.x * 6.283 + position.z * 1.75, bu = es > 3.5 ? 1.0 : 0.0; vec2 ax = vec2( cos( an ), sin( an ) ), ve = - o.xz / max( length( o.xz ), 0.1 );',
    /* un buisson est rond : ses deux feuilles regardent l’œil, la seconde décalée et plus petite, et sa lumière tourne comme sur une boule */
    '  if ( bu > 0.5 ) { o.xz += ax * ta * 0.42 * position.z; ta *= 1.0 - 0.28 * position.z; ax = vec2( ve.y, - ve.x ); }',
    '  vec3 w = vec3( ax.x * position.x * ta * 0.92, 0.0, ax.y * position.x * ta * 0.92 ); w *= mix( 1.0, 0.74, bu );',
    '  vec3 up = normalize( vec3( n.x, ny * ( 2.2 + 5.0 * bu ), n.y ) ); vec3 v = o + w + up * position.y * ta * ( 0.98 + 0.16 * bu ); v.y -= clamp( dot( w.xz, n ) / ny, - 0.30 * ta, 0.30 * ta ) * step( position.y, 0.5 ) * ( 1.0 - bu ) + ( 0.04 + 0.22 * ( 1.0 - ny ) ) * ta;',
    /* vent, et souffle de la voiture */
    '  float so = position.y * position.y; v.xz += so * ta * ( 0.05 + 0.10 * vEau.x ) * vec2( sin( uTemps * 1.9 + xz.x * 0.7 + xz.y * 0.3 ), cos( uTemps * 1.6 + xz.y * 0.6 ) );',
    '  vec2 ec = xz + uRond.zw - uSuivi.xz; float pr = ( 1.0 - smoothstep( 1.2, 4.6, length( ec ) ) ) * uSuivi.w; v.xz += so * ta * pr * ( normalize( ec + 0.01 ) * 0.7 + 0.22 * sin( uTemps * 23.0 + xz.x * 5.0 ) ); v.y -= so * ta * pr * 0.25;',
    '  vec3 ph = textureLod( uPhotoD, vec3( f * ( 512.0 / 520.0 ) + 4.0 / 520.0, float( L ) ), 3.0 ).rgb; float l = dot( ph, vec3( 0.333 ) );',
    '  vTeinte = mix( vec3( 1.0 ), clamp( ph / max( l, 0.02 ), 0.6, 1.5 ), 0.35 ) * mix( 0.72, 1.12, h2.x ) * mix( vec3( 1.10, 0.98, 0.82 ), vec3( 0.90, 1.0, 0.94 ), fract( h.x * 17.0 ) ) * clamp( 0.75 + l * 1.6, 0.8, 1.15 );',
    '  vRel = v; vHaut = position.y; vUv = vec2( ( es + 0.5 + position.x * 0.485 * ( h.y > 0.5 ? 1.0 : - 1.0 ) ) / 6.0, 1.0 - position.y ); vN = bu > 0.5 ? normalize( vec3( ve.x, 0.0, ve.y ) * 0.55 + vec3( ax.x, 0.0, ax.y ) * position.x * 0.9 + vec3( 0.0, position.y * 1.3 - 0.15, 0.0 ) ) : normalize( vec3( n.x, ny, n.y ) + vec3( ax.y, 0.0, - ax.x ) * 0.25 );',
    '  worldPosition = vec4( v + cameraPosition, 1.0 ); transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );',
    '  #include <shadowmap_vertex>',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * v, 1.0 );',
    '}'
  ].join('\n');
  var TOUFFE_F = [
    'uniform sampler2D uTouffes;', 'varying vec3 vRel;', 'varying vec2 vUv;', 'varying vec3 vTeinte;', 'varying float vHaut;', 'varying vec3 vN;',
    'void main() {',
    '  vec4 t = texture2D( uTouffes, vUv ); float a = clamp( ( t.a - 0.42 ) / max( fwidth( t.a ), 1e-3 ) + 0.5, 0.0, 1.0 ); if ( a < 0.05 ) discard;',
    '  vec3 P = cameraPosition + vRel; float dist = length( vRel ), so = vSoleil( P ) * getShadowMask(); vec3 V = vRel / dist, N = normalize( vN ), al = t.rgb * vTeinte * 0.82;',
    '  al *= mix( 0.50, 1.14, smoothstep( 0.0, 0.7, vHaut ) ) * ( 1.0 - 0.3 * vEau.y );',
    '  vec3 col = vEclaire( al, N, 1.0, 0.0, mix( 0.45, 1.0, vHaut ), 0.0, vRel, so * mix( 0.45, 1.0, vHaut ), 1.0, vec3( 0.0 ), - 0.2, vec3( 0.1 ) );',
    /* à contre-jour, les brins s’allument */
    '  col += al * uLumCoul * so * pow( max( dot( V, uLumDir ), 0.0 ), 4.0 ) * 0.28 * vHaut;',
    '  gl_FragColor = vec4( mBrume( col, vRel, cameraPosition.y ), a );',
    '  #include <tonemapping_fragment>', '  #include <colorspace_fragment>', '}'
  ].join('\n');

  /* six touffes peintes brin à brin : graminée sèche, herbe verte, folle avoine, rosette, thym, ciste */
  function atlasTouffes(THREE, e) {                             // e : 2 en « haute » (2048 × 512), 1 ailleurs, quatre fois moins lourd : 2 mm par point sur une touffe de 60 cm
    var C = document.createElement('canvas'), c, k, i, g = 1; C.width = 1024 * e; C.height = 256 * e; c = C.getContext('2d');
    function h() { g = (g * 16807) % 2147483647; return g / 2147483647; }
    function rvb(r, v, b, k2) { return 'rgb(' + Math.round(borne(r * k2, 0, 255)) + ',' + Math.round(borne(v * k2, 0, 255)) + ',' + Math.round(borne(b * k2, 0, 255)) + ')'; }
    var L = 1024 / 6;
    function brin(x, y, l, an, co, ep, coul, coul2) {
      var x1 = x + Math.sin(an) * l * 0.55, y1 = y - Math.cos(an) * l * 0.6, x2 = x + Math.sin(an + co) * l, y2 = y - Math.cos(an + co) * l, d = c.createLinearGradient(x, y, x2, y2);
      d.addColorStop(0, coul); d.addColorStop(1, coul2); c.strokeStyle = d; c.lineWidth = ep; c.lineCap = 'round'; c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo(x1, y1, x2, y2); c.stroke();
      return [x2, y2];
    }
    for (k = 0; k < 6; k++) {
      var ox = L * (k + 0.5), n = [190, 200, 120, 90, 0, 0][k];
      c.save(); c.scale(e, e); c.beginPath(); c.rect(L * k + 2, 0, L - 4, 256); c.clip();
      for (i = 0; i < n; i++) {
        var p = i / n, an = (h() - 0.5) * (k === 3 ? 2.6 : 1.5), l = (k === 3 ? 90 : 150) * (0.45 + 0.65 * h()) * (1 - 0.25 * Math.abs(an)), cl = 0.55 + 0.75 * p * (0.6 + 0.6 * h()), x = ox + (h() - 0.5) * (k === 3 ? 26 : 50), b;
        if (k === 0) brin(x, 254, l, an, an * 0.5 + (h() - 0.5) * 0.5, 1.6 + 1.7 * h(), rvb(140, 116, 70, cl), rvb(212, 186, 128, cl));
        else if (k === 1) brin(x, 254, l * 0.9, an, an * 0.6 + (h() - 0.5) * 0.4, 2 + 2 * h(), rvb(62, 78, 34, cl), rvb(142, 156, 78, cl));
        else if (k === 2) { b = brin(x, 254, l * 1.45, an * 0.6, an * 0.5, 1.5, rvb(128, 112, 66, cl), rvb(206, 184, 130, cl)); if (i % 3 === 0) for (var e = 0; e < 9; e++) { c.fillStyle = rvb(214, 190, 140, 0.8 + 0.35 * h()); c.beginPath(); c.ellipse(b[0] - Math.sin(an) * e * 4 + (h() - 0.5) * 9, b[1] + e * 5, 1.6, 4.2, an, 0, 7); c.fill(); } }
        else brin(x, 252, l, an, an * 0.35, 3 + 5 * h(), rvb(74, 88, 46, cl), rvb(140, 146, 88, cl));
      }
      if (k >= 4) {                                              // buissons : une boule de bouquets, ceux du fond d’abord ; chaque bouquet s’éclaire par le haut
        var amas = [], m, r, a, rr, q, z, fx, fy, larg = L * 0.5 / 0.62 - 4;
        c.translate(ox, 0); c.scale(0.62, 1);                    // la touffe s’affiche plus large que haute : le dessin est resserré d’autant
        for (i = 0; i < 16; i++) { a = (h() - 0.5) * 1.5; brin((h() - 0.5) * 24, 256, 120 * (0.6 + 0.6 * h()), a, (h() - 0.5) * 0.5, 3, rvb(84, 70, 54, 0.6), rvb(104, 92, 70, 0.7)); }
        for (i = 0; i < 92; i++) { a = h() * 6.283; r = Math.sqrt(h()); amas.push([Math.cos(a) * r, Math.sin(a) * r, Math.sqrt(1 - r * r * 0.98)]); }
        amas.sort(function (u, v) { return u[2] - v[2]; });
        for (i = 0; i < 92; i++) {
          m = amas[i]; z = m[2]; rr = (k === 4 ? 21 : 27) * (0.75 + 0.5 * h()); q = 0.56 + 0.30 * z - 0.30 * m[1];
          for (var f = 0; f < 54; f++) {
            a = h() * 6.283; r = Math.sqrt(h()) * rr; fx = m[0] * larg * 0.80 + Math.cos(a) * r * 1.15; fy = 150 + m[1] * 104 + Math.sin(a) * r;
            if (Math.abs(fx) > larg - 4 || fy < 6) continue;
            z = q * (0.74 - 0.50 * (fy - 150 - m[1] * 104) / rr) * (0.78 + 0.44 * h());
            c.fillStyle = k === 4 ? (h() > 0.965 ? rvb(196, 184, 150, z) : rvb(128, 134, 92, z)) : h() > 0.95 ? rvb(150, 130, 74, z) : rvb(98, 112, 58, z);
            c.beginPath(); c.ellipse(fx, fy, k === 4 ? 1.5 : 2.5, k === 4 ? 5.2 : 5.6, a + (h() - 0.5) * 2, 0, 7); c.fill();
          }
        }
      }
      c.restore();
    }
    var t = new THREE.CanvasTexture(C); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.premultiplyAlpha = false; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 2; t.needsUpdate = true;
    t.onUpdate = function () { t.onUpdate = null; C.width = C.height = 0; };      // la carte graphique a sa copie : la toile (4 Mo) est rendue
    return t;
  }

  /* ================================================================== 7. la pièce */
  var QUALITES = {
    eco: { proche: 200, loin: 1100, sommets: 232000, indices: 1100000, couches: 16, fines: 4, demis: 16, portee: 92, touffes: 0, budget: 2 },
    normale: { proche: 330, loin: 1500, sommets: 450000, indices: 2200000, couches: 24, fines: 6, demis: 24, portee: 96, touffes: 1, budget: 2.5 },
    haute: { proche: 430, loin: 1500, sommets: 500000, indices: 2500000, couches: 32, fines: 12, demis: 32, portee: 150, touffes: 1.6, budget: 3 }
  };

  function creer(o) {
    var THREE = o.THREE || root.THREE;
    if (o.matieres && o.matieres.nuanceur) return Promise.resolve(construire(o, THREE, o.matieres, false));
    return GG.sim.matieres.creer({ THREE: THREE, renderer: o.renderer, monde: o.monde, image: o.image, images: o.matieres || null, qualite: o.qualite }).then(function (mx) { return construire(o, THREE, mx, true); });
  }

  function construire(o, THREE, mx, aMoi) {
    var r = o.route, monde = o.monde, renderer = o.renderer, scene = o.scene, gl = renderer.getContext(), Q = copie(QUALITES[o.qualite] || QUALITES.normale), nomQ = QUALITES[o.qualite] ? o.qualite : 'normale';
    var R = r.reseau, B = r.brut, index = r.index, zone = index.zone, X0 = zone.x0, Z0 = zone.z0, T = index.tuile || 512, SEC = index.secteur || 2048;
    var mort = false, jetables = [], groupe = new THREE.Group(), socle = monde.hauteur ? monde.hauteur.bind(monde) : null, p = { matieres: mx, qualite: nomQ };
    groupe.name = 'paysage'; scene.add(groupe);
    function garder(x) { jetables.push(x); return x; }
    function heure() { return (root.performance || Date).now(); }
    var MU = monde.uniformes;

    /* ---------------------------------------------------------------- habillage lu pour nous : lampadaires et portails */
    var habits = {};                                             // 'c_r' → { lampes: Float32Array(x, y, z, force), portails: [...] }
    function lampesPres(x, z, rayon, L) {
      var n = 0, c, a, k, h, i, j, d, pire, dx, dz, m = Math.floor(L.length / 4);
      for (c = Math.floor((z - rayon - Z0) / SEC); c <= Math.floor((z + rayon - Z0) / SEC); c++) for (a = Math.floor((x - rayon - X0) / SEC); a <= Math.floor((x + rayon - X0) / SEC); a++) {
        h = habits[a + '_' + c]; if (!h) continue;
        for (i = 0; i < h.lampes.length; i += 4) {
          dx = h.lampes[i] - x; dz = h.lampes[i + 2] - z; d = dx * dx + dz * dz; if (d >= rayon * rayon) continue;
          if (n < m) j = n++;                                   // tableau plein : la plus lointaine cède sa place
          else { for (k = 0, j = -1, pire = d; k < m; k++) { dx = L[k * 4] - x; dz = L[k * 4 + 2] - z; if (dx * dx + dz * dz > pire) { pire = dx * dx + dz * dz; j = k; } } if (j < 0) continue; }
          for (k = 0; k < 4; k++) L[j * 4 + k] = h.lampes[i + k];
        }
      }
      return n;
    }
    var portails = {};                                           // tronçon × 2 + côté → [u0, u1, …]
    function portailIci(t, cote, u0, u1) {
      var l = portails[t * 2 + (cote > 0 ? 1 : 0)], i;
      if (!l) return false;
      for (i = 0; i < l.length; i += 3) if (u1 > l[i] + 0.3 && u0 < l[i + 1] - 0.3) return true;
      return false;
    }
    function lireHabits(cle, b) {
      var q = cle.split('_'), ox = X0 + q[0] * SEC, oz = Z0 + q[1] * SEC, L = [], i, k, cap, s = r.nouveau(), h, w;
      if (!b || !b.ox) return;
      for (i = 0; i < b.ox.length; i++) {
        var x = ox + b.ox[i] / 32, z = oz + b.oz[i] / 32, y = b.oy[i] * 0.05 - 20;
        if (b.ot[i] === 0) { cap = b.oc[i] * Math.PI / 128; h = b.op[i] ? 4.2 : 7.6; L.push(x + Math.sin(cap) * (b.op[i] ? 0.5 : 1.6), y + h, z - Math.cos(cap) * (b.op[i] ? 0.5 : 1.6), b.op[i] ? 0.55 : 1); }
        else if (b.ot[i] === 9 && r.proche(x, z, y, s) && s.dist < 16) {
          k = s.t * 2 + (s.d > 0 ? 1 : 0); w = Math.max(1.6, b.op[i] * 0.1) / 2 + 0.2; (portails[k] = portails[k] || []).push(s.u - w, s.u + w, cle);
        }
      }
      /* petits giratoires : leur îlot est à nous (les plus grands reviennent à la rue) ; le bord de route doit être posé pour en lire la hauteur */
      for (i = 0, k = I0; i < b.ox.length; i++) if (b.ot[i] === 18 && b.op[i] <= 26) {
        while (k < F0 && mX[k] < 1e8) k++;
        if (k < F0) { mX[k] = ox + b.ox[i] / 32; mZz[k] = oz + b.oz[i] / 32; mY[k] = b.oy[i] * 0.05 - 20; mZ[k] = b.op[i]; mA[k] = +q[0] * 100 + +q[1]; mE[k] = 0; }
      }
      habits[cle] = { lampes: new Float32Array(L) };
    }
    /* le bord de route situé à « l » de l’axe touche-t-il un petit îlot de giratoire ? */
    function ilotIci(x, z, l) {
      for (var i = I0, a, b; i < F0; i++) if (mX[i] < 1e8) { a = mX[i] - x; b = mZz[i] - z; if (a * a + b * b < (l + mZ[i] * 0.1 + 1.2) * (l + mZ[i] * 0.1 + 1.2)) return true; }
      return false;
    }
    function oublierHabits(cle) {
      var q2 = cle.split('_'), i2;
      for (i2 = I0; i2 < F0; i2++) if (mX[i2] < 1e8 && mA[i2] === +q2[0] * 100 + +q2[1]) { if (mV[i2] >= 0) liberer(i2); mX[i2] = 1e9; mE[i2] = 3; }
      delete habits[cle];
      for (var k in portails) { var l = portails[k], g = [], i; for (i = 0; i < l.length; i += 3) if (l[i + 2] !== cle) g.push(l[i], l[i + 1], l[i + 2]); if (g.length) portails[k] = g; else delete portails[k]; }
    }

    /* ---------------------------------------------------------------- la réserve */
    var maille = mailleur(r, { lampes: lampesPres, portails: portailIci, ilot: ilotIci }), E = Brouillon(16000), CV = Q.sommets, CI = Q.indices, tasV = Tas(CV), tasI = Tas(CI);
    var res0 = mx.reserve({ sommets: CV, indices: CI, attributs: { aP: 'f32', aQ: 'i16', aN: 'i8', aA: 'u8', aB: 'u8' } }), geo = garder(new THREE.BufferGeometry());
    geo.setAttribute('position', res0.attributs.aP); ['aP', 'aQ', 'aN', 'aA', 'aB'].forEach(function (n) { geo.setAttribute(n, res0.attributs[n]); }); geo.setIndex(res0.indices);
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);

    /* ---------- morceaux : tout le réseau est découpé d’avance ; ne sont bâtis que ceux qui servent */
    /* genre 0 fin (16 intervalles), 1 lointain (64), 2 embouchure, 3 bouche de tunnel, 4 ouvrage, 5 barrière */
    var NT = R.nb.length, t, i, k, nP = 0, nL = 0, m2, lB = bouches(r), lO = ouvrages(r), nC = 0;
    for (t = 0; t < NT; t++) { m2 = R.nb[t] - 1; nP += Math.ceil(m2 / 16); nL += Math.ceil(m2 / 64); }
    for (i = 0; i < R.nxm.length; i++) if (R.np[i]) nC++;
    var ILOTS = 16, LIBRES = 24, N = nP + nL + nC + lB.length + lO.length + ILOTS + LIBRES;
    var mG = new Uint8Array(N), mT = new Int32Array(N), mA = new Int32Array(N), mZ = new Int32Array(N), mX = new Float64Array(N), mY = new Float32Array(N), mZz = new Float64Array(N), mR = new Float32Array(N);
    var mE = new Uint8Array(N), mD = new Float32Array(N), mV = new Int32Array(N).fill(-1), mNv = new Int32Array(N), mI = new Int32Array(N).fill(-1), mNi = new Int32Array(N), mDeb = new Int32Array(N * 9), mNb = new Int32Array(N * 9), mF0 = new Int32Array(N), mF1 = new Int32Array(N);
    /* mE : 0 à bâtir, 1 bâti, 2 bâti mais à refaire (un secteur vient d’arriver), 3 rien à dessiner */
    var P0 = 0, L0 = nP, C0 = nP + nL, S0 = C0 + nC, F0 = N - LIBRES, I0 = F0 - ILOTS;
    (function () {
      var a, b, c = 0, l = L0, q, j, x0, x1, z0, z1, y0, y1, d;
      function morceau(id, g, t2, i0, i1) {
        mG[id] = g; mT[id] = t2; mA[id] = i0; mZ[id] = i1; x0 = z0 = y0 = 1e9; x1 = z1 = y1 = -1e9; d = 0;
        for (j = B.debut[t2] + i0; j <= B.debut[t2] + i1; j++) { x0 = Math.min(x0, B.x[j]); x1 = Math.max(x1, B.x[j]); z0 = Math.min(z0, B.z[j]); z1 = Math.max(z1, B.z[j]); y0 = Math.min(y0, B.y[j]); y1 = Math.max(y1, B.y[j]); if (R.bg[j] === 7 || R.bg[j] === 8) d = Math.max(d, (R.hg[j] - 128) * 0.25); if (R.bd[j] === 7 || R.bd[j] === 8) d = Math.max(d, (R.hd[j] - 128) * 0.25); }
        mX[id] = (x0 + x1) / 2; mY[id] = (y0 + y1 + d) / 2; mZz[id] = (z0 + z1) / 2; mR[id] = Math.sqrt((x1 - x0) * (x1 - x0) + (y1 - y0 + d) * (y1 - y0 + d) + (z1 - z0) * (z1 - z0)) / 2 + 13;
      }
      for (t = 0; t < NT; t++) {
        q = R.nb[t] - 1;
        for (a = 0; a < q; a += 64) { b = Math.min(q, a + 64); morceau(l, 1, t, a, b); mF0[l] = c + (a >> 4); mF1[l] = c + Math.ceil(b / 16); l++; }
        for (a = 0; a < q; a += 16) morceau(c++, 0, t, a, Math.min(q, a + 16));
      }
      for (i = 0, c = C0; i < R.nxm.length; i++) if (R.np[i]) { var n2 = r.noeud(i); mG[c] = 2; mT[c] = i; mX[c] = n2.x; mY[c] = n2.y + 1; mZz[c] = n2.z; mR[c] = 16; c++; }
      for (i = 0; i < lB.length; i++, c++) { mG[c] = 3; mT[c] = i; mX[c] = B.x[lB[i].i]; mY[c] = B.y[lB[i].i] + 3; mZz[c] = B.z[lB[i].i]; mR[c] = 18; }
      for (i = 0; i < lO.length; i++, c++) { a = B.debut[lO[i].t] + ((lO[i].i0 + lO[i].i1) >> 1); mG[c] = 4; mT[c] = i; mX[c] = B.x[a]; mY[c] = B.y[a] - 12; mZz[c] = B.z[a]; mR[c] = lO[i].long / 2 + 26; }
      for (; c < N; c++) { mG[c] = c < F0 ? 6 : 5; mE[c] = 3; mR[c] = 10; mX[c] = 1e9; }
    })();
    var barrages = [];                                           // { t, u }

    function liberer(id) {
      if (mV[id] >= 0) { tasV.rendre(mV[id], mNv[id]); tasI.rendre(mI[id], mNi[id]); }
      mV[id] = mI[id] = -1; mNv[id] = mNi[id] = 0; mE[id] = 0;
      for (var q = id * 9, e = q + 9; q < e; q++) mNb[q] = 0;
    }
    var nbBatis = 0, pleine = false;
    function batir(id) {
      var g = mG[id], res, l, q, n, a, b, tot = 0;
      if (g === 0) res = maille.proche(E, mT[id], mA[id], mZ[id]); else if (g === 1) res = maille.loin(E, mT[id], mA[id], mZ[id]); else if (g === 2) res = maille.carrefour(E, mT[id]);
      else if (g === 3) res = maille.bouche(E, lB[mT[id]]); else if (g === 4) res = maille.ouvrage(E, lO[mT[id]]); else if (g === 6) res = mX[id] < 1e8 ? maille.ilot(E, mX[id], mZz[id], mY[id], mZ[id] * 0.1) : null; else res = barrages[mT[id]] ? maille.barrage(E, barrages[mT[id]].t, barrages[mT[id]].u) : null;
      liberer(id);
      if (!res || !E.n) { mE[id] = 3; return true; }
      for (q = 0; q < 9; q++) tot += E.nI[q];
      a = tasV.prendre(E.n); b = a < 0 ? -1 : tasI.prendre(tot);
      if (b < 0) { if (a >= 0) tasV.rendre(a, E.n); pleine = true; return false; }
      n = E.n; mV[id] = a; mNv[id] = n; mI[id] = b; mNi[id] = tot; mE[id] = 1; nbBatis++;
      res0.ecrire('aP', a, E.P, n); res0.ecrire('aQ', a, E.Q, n); res0.ecrire('aN', a, E.N, n); res0.ecrire('aA', a, E.A, n); res0.ecrire('aB', a, E.B, n);
      for (q = 0, l = b; q < 9; q++) { mDeb[id * 9 + q] = l * 4; mNb[id * 9 + q] = E.nI[q]; res0.indicer(l, E.I[q], E.nI[q], a); l += E.nI[q]; }
      return true;
    }

    /* ---------------------------------------------------------------- matériaux */
    var U = { uOrigine: { value: new THREE.Vector4() }, uCamY: { value: 0 }, uCam: { value: new THREE.Vector3() }, uPortee: { value: new THREE.Vector3(Q.portee, 1, 0) }, uZoneC: { value: new THREE.Vector4(X0, Z0, Math.round(zone.l / T), Math.round(zone.h / T)) }, uModele: MU.uModele };
    var NC = Q.couches, tabH = mx.tableau({ l: 257, h: HTEX, n: NC, interne: gl.R16UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_SHORT, octets: 2 }), tabC = mx.tableau({ l: 256, h: 256, n: NC, niveaux: 6, interne: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true }), tabN = mx.tableau({ l: 64, h: 64, n: NC, interne: gl.R8UI, format: gl.RED_INTEGER, type: gl.UNSIGNED_BYTE, octets: 1 });
    var NF = Q.fines, tabF = mx.tableau({ l: 520, h: 520, n: NF, niveaux: 6, interne: gl.SRGB8_ALPHA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, aniso: 4 }), tabD = mx.tableau({ l: 260, h: 260, n: NC, niveaux: 5, interne: gl.SRGB8_ALPHA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, octets: 4, lisse: true, aniso: 4 });
    var nTx = U.uZoneC.value.z, nTz = U.uZoneC.value.w, dIndex = new Uint8Array(nTx * nTz * 2), texIndex = garder(new THREE.DataTexture(dIndex, nTx, nTz, THREE.RGIntegerFormat, THREE.UnsignedByteType));
    texIndex.internalFormat = 'RG8UI'; texIndex.unpackAlignment = 1; texIndex.minFilter = texIndex.magFilter = THREE.NearestFilter; texIndex.needsUpdate = true;
    U.uSolH = { value: tabH.tex }; U.uCarteF = { value: tabC.tex }; U.uNature = { value: tabN.tex }; U.uPhoto = { value: tabF.tex }; U.uPhotoD = { value: tabD.tex }; U.uIndex = { value: texIndex };
    var DEF = nomQ === 'eco' ? { ECO: 1 } : {};
    function pris(noms) { var u = {}; noms.forEach(function (n) { u[n] = U[n]; }); return u; }
    var U_RES = ['uOrigine', 'uCamY'], U_SOL = ['uCarteF', 'uNature', 'uIndex', 'uPhoto', 'uPhotoD', 'uZoneC', 'uModele'];
    var matRoute = mx.nuanceur({ sommets: RESERVE_V, fragments: ROUTE_F, uniformes: pris(U_RES), defines: DEF });
    var matMurs = mx.nuanceur({ sommets: RESERVE_V, fragments: MURS_F, uniformes: pris(U_RES), defines: DEF, couverture: nomQ !== 'eco' });
    var matTalus = mx.nuanceur({ sommets: RESERVE_V, fragments: TALUS_F, uniformes: pris(U_RES.concat(U_SOL)), defines: DEF });
    var matSol = mx.nuanceur({ sommets: SOL_V, fragments: SOL_F, uniformes: pris(['uSolH', 'uPortee'].concat(U_SOL)), defines: DEF });
    var matSolT = mx.nuanceur({ sommets: SOL_V, fragments: SOL_F, uniformes: pris(['uSolH', 'uPortee'].concat(U_SOL)), defines: Object.assign({ TROUS: 1 }, DEF) });
    var matOmbre = garder(new THREE.ShaderMaterial({ uniforms: pris(['uOrigine', 'uCamY', 'uCam']), vertexShader: OMBRE_V, fragmentShader: OMBRE_F }));

    /* ---------------------------------------------------------------- dessin multiple */
    var LMAX = 900;
    function nappe(mat, ordre) {
      var m = new THREE.Mesh(geo, mat);
      m.isBatchedMesh = true; m._matricesTexture = null; m._multiDrawStarts = new Int32Array(LMAX); m._multiDrawCounts = new Int32Array(LMAX); m._multiDrawCount = 0;
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = nomQ !== 'eco'; m.renderOrder = ordre; groupe.add(m);
      return m;
    }
    var nappes = [nappe(matRoute, 1), nappe(matMurs, 0), nappe(matTalus, 2)], murs = nappes[MURS], oDeb = new Int32Array(LMAX), oNb = new Int32Array(LMAX), oN = 0, vDeb, vNb, vN;
    murs.customDepthMaterial = matOmbre; murs.castShadow = nomQ !== 'eco';
    murs.onBeforeShadow = function () { vDeb = murs._multiDrawStarts; vNb = murs._multiDrawCounts; vN = murs._multiDrawCount; murs._multiDrawStarts = oDeb; murs._multiDrawCounts = oNb; murs._multiDrawCount = oN; };
    murs.onAfterShadow = function () { murs._multiDrawStarts = vDeb; murs._multiDrawCounts = vNb; murs._multiDrawCount = vN; };

    /* ---------------------------------------------------------------- sol fin : tuiles et carreaux */
    var tuiles = [], parTuile = routesParTuile(r), tuileDe = {}, secteurs = {}, couche = new Array(NC).fill(null), fine = new Array(NF).fill(null);
    (function () {
      for (var c in index.secteurs) index.secteurs[c].forEach(function (n) {
        var q = n.split('_'), i2 = +q[0], j2 = +q[1], tu = { i: i2, j: j2, nom: n, cle: c, x0: X0 + i2 * T, z0: Z0 + j2 * T, S: null, k: 0, couche: -1, fine: -1, pret: false, photo: 0, travail: null, etape: 0, d: 1e9, mi: null, ma: null, trous: false, essais: 0, attente: false };
        tuiles.push(tu); tuileDe[n] = tu;
      });
      tuiles.forEach(function (tu) { tu.voisines = (tuileDe[(tu.i - 1) + '_' + tu.j] ? 1 : 0) | (tuileDe[(tu.i + 1) + '_' + tu.j] ? 2 : 0) | (tuileDe[tu.i + '_' + (tu.j - 1)] ? 4 : 0) | (tuileDe[tu.i + '_' + (tu.j + 1)] ? 8 : 0); });
    })();
    /* le sol fin est-il dessiné en ce point ? La rue le demande : ailleurs, c’est le relief du lointain, jusqu’à quarante mètres plus bas, qui porte maisons, arbres et lampes */
    var NTX = Math.round(zone.l / T), enPlace = []; tuiles.forEach(function (tu) { enPlace[tu.j * NTX + tu.i] = tu; });
    function solFin(x, z) { var tu = enPlace[Math.floor((z - Z0) / T) * NTX + Math.floor((x - X0) / T)]; return !!tu && tu.couche >= 0 && tu.pret && !!tu.mi; }
    r.solFin = solFin;
    var grille = (function () {                                   // 16 × 16 mailles et leur jupe
      var P = [], I = [], a, b, q = function (x, y) { return y * 17 + x; };
      for (b = 0; b <= 16; b++) for (a = 0; a <= 16; a++) P.push(a, b, 0);
      for (b = 0; b < 16; b++) for (a = 0; a < 16; a++) { I.push(q(a, b), q(a, b + 1), q(a + 1, b + 1), q(a, b), q(a + 1, b + 1), q(a + 1, b)); }
      function jupe(l) { var n = P.length / 3; l.forEach(function (v) { P.push(P[v * 3], P[v * 3 + 1], 1); }); for (a = 0; a < l.length - 1; a++) I.push(l[a], n + a + 1, n + a, l[a], l[a + 1], n + a + 1); }
      var h = [], bb = [], g = [], d = []; for (a = 0; a <= 16; a++) { h.push(q(16 - a, 0)); bb.push(q(a, 16)); g.push(q(0, a)); d.push(q(16, 16 - a)); }
      jupe(h); jupe(bb); jupe(g); jupe(d);
      return { p: new THREE.BufferAttribute(new Float32Array(P), 3), i: new THREE.BufferAttribute(new Uint16Array(I), 1), n: I.length / 3 };
    })();
    var BMAX = 700;
    function nappeSol(mat, ordre) {
      var g = garder(new THREE.InstancedBufferGeometry()), a = new THREE.InstancedBufferAttribute(new Float32Array(BMAX * 4), 4), b = new THREE.InstancedBufferAttribute(new Float32Array(BMAX * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage); b.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', grille.p); g.setIndex(grille.i); g.setAttribute('aBloc', a); g.setAttribute('aCase', b); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
      var m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = nomQ !== 'eco'; m.renderOrder = ordre; groupe.add(m);
      return { mesh: m, geo: g, a: a, b: b, n: 0 };
    }
    var sols = [nappeSol(matSol, 3), nappeSol(matSolT, 3)];

    function majIndex() { texIndex.needsUpdate = true; }
    function noter(tu) { var q = (tu.j * nTx + tu.i) * 2; dIndex[q] = tu.pret ? tu.couche + 1 : 0; dIndex[q + 1] = tu.fine >= 0 && tu.photoFine ? tu.fine + 1 : 0; majIndex(); }
    function rendreTuile(tu) { if (tu.couche >= 0) couche[tu.couche] = null; if (tu.fine >= 0) fine[tu.fine] = null; tu.couche = tu.fine = -1; tu.pret = false; tu.photo = 0; tu.photoFine = false; tu.travail = null; tu.generation = (tu.generation || 0) + 1; noter(tu); }
    function socleSous(x, z) { return socle ? socle(x, z) : 0; }

    /* photos : une décodée à la fois, une envoyée par image. Quatre refus : la route se montre sans attendre, et la photo se redemande toutes les vingt secondes (le réseau reviendra) */
    var toile = null, ctx = null, envois = [], decodages = 0;
    function demanderPhoto(tu) {
      if (tu.attente || !o.image || tu.essais > 3 && heure() < tu.quand) return;
      tu.attente = true; decodages++; var gen = tu.generation || 0;
      Promise.resolve().then(function () { return o.image('sol/' + tu.nom + '.webp'); }).then(function (img) { decodages--; tu.attente = false; if (mort || (tu.generation || 0) !== gen || tu.couche < 0) { if (img.close) img.close(); return; } envois.push({ tu: tu, img: img, gen: gen }); }, function (e) { decodages--; tu.attente = false; tu.essais++; tu.quand = heure() + (e && /^(change|abime|absent)$/.test(e.code) ? 1e9 : 20000); }); // arrivée, mais mauvaise : une autre fois ne ferait pas mieux
    }
    function envoyerPhoto() {                                      // un étage par image : jamais plus de deux ou trois millisecondes d’un coup
      var e = envois[0], tu = e.tu, l = e.etage || 0, c = 520, m, d, src = e.img, bon = tu.couche >= 0 && (tu.generation || 0) === e.gen;
      if (bon && !l && tu.fine < 0) l = 1;
      if (bon) {
        if (!toile) { toile = document.createElement('canvas'); toile.width = toile.height = 260; ctx = toile.getContext('2d', { willReadFrequently: true }); }
        if (!l) { tabF.envoyer(tu.fine, src, 0); e.pleine = true; e.fine = tu.fine; }
        else {
          if (l === 1) { if (!e.pleine) e.fine = -1; ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium'; }
          m = 520 >> l; ctx.clearRect(0, 0, m, m); ctx.globalCompositeOperation = 'copy';
          ctx.drawImage(l === 1 ? src : toile, 0, 0, l === 1 ? c : 520 >> (l - 1), l === 1 ? c : 520 >> (l - 1), 0, 0, m, m); ctx.globalCompositeOperation = 'source-over';
          d = ctx.getImageData(0, 0, m, m).data;
          tabD.envoyer(tu.couche, d, l - 1, m, m); if (e.fine >= 0 && e.fine === tu.fine) tabF.envoyer(tu.fine, d, l, m, m);
        }
        e.etage = l + 1;
        if (l < 5) return;
        tu.photo = 1;
        if (tu.fine >= 0) { if (e.fine === tu.fine && e.pleine) tu.photoFine = true; else tu.photo = 0.5; }       // la place « fine » a changé en route : on refera l’envoi
        if (tu.travail === null) tu.pret = true; noter(tu);
      }
      envois.shift();
      if (src.close) src.close();
    }
    /* rien ne pousse entre les rails : la voie ferrée de la rue marque la carte du sol, que lisent les touffes */
    var rails = null;
    function degagerVoie(tu, C) {
      if (!rails) rails = GG.sim.rue && GG.sim.rue.calcul ? GG.sim.rue.calcul.voieFerree(0, 0) : { n: 0 };
      var i2, x, z, x1 = tu.i * 512, z1 = tu.j * 512, l, t, n2, a, c, a2, c2, dx, dz;
      for (i2 = 1; i2 < rails.n; i2++) {
        if (rails.F[i2] < 0) continue; x = rails.X[i2 - 1] - x1; z = rails.Z[i2 - 1] - z1; dx = rails.X[i2] - x1 - x; dz = rails.Z[i2] - z1 - z;
        if (Math.max(x, x + dx) < -6 || Math.max(z, z + dz) < -6 || Math.min(x, x + dx) > 518 || Math.min(z, z + dz) > 518) continue;
        l = Math.sqrt(dx * dx + dz * dz); n2 = Math.max(1, Math.ceil(l / 2));
        for (t = 0; t <= n2; t++) { a = Math.floor((x + dx * t / n2) / 2); c = Math.floor((z + dz * t / n2) / 2); for (c2 = Math.max(0, c - 2); c2 <= Math.min(255, c + 2); c2++) for (a2 = Math.max(0, a - 2); a2 <= Math.min(255, a + 2); a2++) if (C[(c2 * 256 + a2) * 4 + 3] < 40) C[(c2 * 256 + a2) * 4 + 3] = 40; }
      }
    }
    var aire = null;
    function degagerAire(tu, C, h2) {
      var a, c, dx, dz, x1 = tu.i * 512 + X0 + 1, z1 = tu.j * 512 + Z0 + 1, q;
      if (Math.abs(aire.x - x1 - 255) > 256 + aire.long || Math.abs(aire.z - z1 - 255) > 256 + aire.long) return;
      for (c = 0; c < 256; c++) for (a = 0; a < 256; a++) {
        dx = x1 + a * 2 - aire.x; dz = z1 + c * 2 - aire.z;
        if (Math.abs(dx * aire.sx + dz * aire.sz) > aire.long / 2 + 1.2 || Math.abs(dz * aire.sx - dx * aire.sz) > aire.large / 2 + 1.2) continue;
        q = (c * 256 + a) * 4 + 3; if (C[q] < 40) C[q] = 40;
      }
      /* sous la nappe, la terre s’enfonce de trente centimètres, à tous les niveaux de détail : jamais une motte ne la perce */
      var l, m, pas2;
      for (l = 0; l < 5; l++) for (pas2 = 2 << l, m = (256 >> l) + 1, c = 0; c < m; c++) for (a = 0; a < m; a++) {
        dx = x1 - 1 + a * pas2 - aire.x; dz = z1 - 1 + c * pas2 - aire.z;
        if (Math.abs(dx * aire.sx + dz * aire.sz) > aire.long / 2 - 1.5 || Math.abs(dz * aire.sx - dx * aire.sz) > aire.large / 2 - 1.5) continue;
        q = (NIVY[l] + c) * NT1 + NIVX[l] + a; h2[q] = Math.max(0, h2[q] - 15);
      }
    }
    var etabli = { tuile: null };                                 // les tableaux de travail du relevé, à la tuile qui y travaille
    function etabliPour(tu) { if (etabli.tuile && etabli.tuile !== tu && etabli.tuile.travail) return null; etabli.tuile = tu; return etabli; }
    function avancerTuile(tu) {                                   // une étape de calcul ; vrai quand la tuile est posée
      var w = tu.travail;
      if (!w) { w = tu.travail = relever(r, parTuile, tu.i, tu.j, tu.S, tu.k, tu.voisines, socle ? socleSous : null, etabliPour(tu)); tu.etape = 0; return false; }
      if (tu.etape < w.etapes.length) { w.etapes[tu.etape++](); return false; }
      degagerVoie(tu, w.carte); if (aire) degagerAire(tu, w.carte, w.h); tabH.envoyer(tu.couche, w.h, 0); tabC.envoyer(tu.couche, w.carte, 0);
      for (var l = 0; l < w.reductions.length && l < 5; l++) tabC.envoyer(tu.couche, w.reductions[l], l + 1, 128 >> l, 128 >> l);
      tabN.envoyer(tu.couche, natures(r, parTuile, tu.i, tu.j, tu.S.m.subarray(tu.k * 4096, tu.k * 4096 + 4096)), 0);
      tu.mi = w.mi; tu.ma = w.ma; tu.trous = w.trous; tu.travail = null; tu.releve = true; if (tu.photo || !o.image || tu.essais > 3) { tu.pret = true; noter(tu); }
      return true;
    }

    /* ---------------------------------------------------------------- ce qui est vu, sans rien allouer */
    var plans = new Float64Array(12), cx = 0, cy = 0, cz = 0, hSol = 1, mv = new THREE.Matrix4(), id2 = new Int32Array(1600), seaux = new Int32Array(66), rang = new Int32Array(1600), niv = new Uint8Array(1600);
    function lirePlans(camera) {
      var e = camera.projectionMatrix.elements, w = camera.matrixWorldInverse.elements, q, c, i2, s, a, b, d, n;
      for (q = 0; q < 4; q++) {                                   // gauche, droite, bas, haut : ils passent tous par l’œil
        i2 = q >> 1; s = q & 1 ? -1 : 1; a = e[3] + s * e[i2]; b = e[7] + s * e[4 + i2]; d = e[11] + s * e[8 + i2];
        for (c = 0; c < 3; c++) plans[q * 3 + c] = a * w[c * 4] + b * w[c * 4 + 1] + d * w[c * 4 + 2];
        n = Math.sqrt(plans[q * 3] * plans[q * 3] + plans[q * 3 + 1] * plans[q * 3 + 1] + plans[q * 3 + 2] * plans[q * 3 + 2]) || 1;
        for (c = 0; c < 3; c++) plans[q * 3 + c] /= n;
      }
    }
    function boule(x, y, z, ray) { for (var q = 0; q < 12; q += 3) if (plans[q] * x + plans[q + 1] * y + plans[q + 2] * z < -ray) return false; return true; }
    function boiteVue(x0, y0, z0, x1, y1, z1) { for (var q = 0; q < 12; q += 3) if (plans[q] * (plans[q] > 0 ? x1 : x0) + plans[q + 1] * (plans[q + 1] > 0 ? y1 : y0) + plans[q + 2] * (plans[q + 2] > 0 ? z1 : z0) < 0) return false; return true; }

    function carreau(tu, l, a, b) {
      var s = 32 << l, x0 = tu.x0 + a * s - cx, z0 = tu.z0 + b * s - cz, dx = x0 > 0 ? x0 : x0 + s < 0 ? -x0 - s : 0, dz = z0 > 0 ? z0 : z0 + s < 0 ? -z0 - s : 0, m = 16 >> l, y0 = tu.mi[l][b * m + a], y1 = tu.ma[l][b * m + a];
      if (y1 < -0.5 || !boiteVue(x0, y0 - 5 - cy, z0, x0 + s, y1 + 1 - cy, z0 + s)) return;
      if (l > 0 && Math.sqrt(dx * dx + dz * dz + hSol * hSol) < Q.portee * (1 << (l - 1))) { carreau(tu, l - 1, a * 2, b * 2); carreau(tu, l - 1, a * 2 + 1, b * 2); carreau(tu, l - 1, a * 2, b * 2 + 1); carreau(tu, l - 1, a * 2 + 1, b * 2 + 1); return; }
      var S = sols[tu.trous ? 1 : 0], q = S.n * 4;
      if (S.n >= BMAX) return;
      S.a.array[q] = x0; S.a.array[q + 1] = z0; S.a.array[q + 2] = 2 << l; S.a.array[q + 3] = tu.couche; S.b.array[q] = a * 16; S.b.array[q + 1] = b * 16; S.b.array[q + 2] = l; S.b.array[q + 3] = tu.photoFine ? tu.fine : -1; S.n++;
    }
    var nVus = 0, aise = 1, RMAX = nomQ === 'eco' ? 26000 : nomQ === 'haute' ? 52000 : 38000;       // aise : au cœur de Monaco, les détails se simplifient un peu plus tôt
    function voirMorceau(id, l, d) { if (nVus >= 1600) return; if (!boule(mX[id] - cx, mY[id] - cy, mZz[id] - cz, mR[id])) return; id2[nVus] = id; niv[nVus] = l; mD[id] = d; nVus++; }
    function dist(id) { var dx = mX[id] - cx, dz = mZz[id] - cz, dy = (mY[id] - cy) * 0.5, d = Math.sqrt(dx * dx + dy * dy + dz * dz) - mR[id] * 0.8; return d > 0 ? d : 0; }
    function ombrer(id, l) { var q = id * 9 + MURS * 3 + l; if (mNb[q] && oN < LMAX) { oDeb[oN] = mDeb[q]; oNb[oN++] = mNb[q]; } }

    p.voir = function (camera, sujet) {
      var e = camera.matrixWorld.elements, i2, j, d, ok, f, l, q, g, n, c, s, sx, sz, dx, dz;
      cx = e[12]; cy = e[13]; cz = e[14]; lirePlans(camera);
      sx = sujet ? sujet.x : cx; sz = sujet ? sujet.z : cz;
      var ax = Math.floor((cx - X0) / CEL), az = Math.floor((cz - Z0) / CEL);
      U.uOrigine.value.set(ax, az, cx - X0 - ax * CEL, cz - Z0 - az * CEL); U.uCamY.value = cy; U.uCam.value.set(cx, cy, cz);
      n = p.hauteur(cx, cz); hSol = Math.max(1, cy - n); U.uPortee.value.set(Q.portee, hSol, cy);
      /* 1. route et bords ; au loin, là où le sol fin s’arrête, ils flotteraient à trente mètres du relief : sa photo montre déjà la route */
      nVus = 0; oN = 0;
      for (i2 = L0; i2 < C0; i2++) {
        d = dist(i2); if (d > Q.loin || (d > Q.proche && !solFin(mX[i2], mZz[i2]))) continue;
        ok = d < Q.proche;
        if (ok) for (j = mF0[i2]; j < mF1[i2]; j++) if (mV[j] < 0 && mE[j] !== 3) { ok = false; break; }
        if (ok) for (j = mF0[i2]; j < mF1[i2]; j++) {
          f = dist(j); l = f < 58 * aise ? 0 : f < 170 * aise ? 1 : 2; voirMorceau(j, l, f);
          if (murs.castShadow) { dx = mX[j] - sx; dz = mZz[j] - sz; f = Math.sqrt(dx * dx + dz * dz) - mR[j]; if (f < 62) ombrer(j, f < 8 ? 0 : 1); }
        } else if (mV[i2] >= 0) voirMorceau(i2, d < 520 * aise ? 0 : d < 950 * aise ? 1 : 2, d);
      }
      for (i2 = C0; i2 < N; i2++) { if (mV[i2] < 0) continue; d = dist(i2); l = d < 90 * aise ? 0 : d < 260 * aise ? 1 : 2; if (d < Q.proche || (d < (mG[i2] === 4 ? Q.loin : 620) && solFin(mX[i2], mZz[i2]))) voirMorceau(i2, l, d); if (murs.castShadow && d < 60) ombrer(i2, 1); }
      /* du plus proche au plus lointain, par tranches : le nuanceur ne travaille que sur ce qui se voit */
      seaux.fill(0);
      for (i2 = 0; i2 < nVus; i2++) seaux[Math.min(63, Math.floor(Math.sqrt(mD[id2[i2]]) * 1.6)) + 1]++;
      for (i2 = 0; i2 < 64; i2++) seaux[i2 + 1] += seaux[i2];
      for (i2 = 0; i2 < nVus; i2++) rang[seaux[Math.min(63, Math.floor(Math.sqrt(mD[id2[i2]]) * 1.6))]++] = i2;
      for (g = 0, f = 0; g < 3; g++) {
        var N3 = nappes[g]; c = 0;
        for (i2 = 0; i2 < nVus && c < LMAX; i2++) { j = rang[i2]; q = id2[j] * 9 + g * 3 + niv[j]; if (mNb[q]) { N3._multiDrawStarts[c] = mDeb[q]; N3._multiDrawCounts[c++] = mNb[q]; f += mNb[q]; } }
        N3._multiDrawCount = c; N3.visible = c > 0;
      }
      if (f > RMAX * 3) aise = Math.max(0.45, aise - 0.02); else if (f < RMAX * 2.4 && aise < 1) aise = Math.min(1, aise + 0.004);
      if (murs.castShadow && !murs.visible && oN) murs.visible = true;
      /* 2. sol fin */
      sols[0].n = sols[1].n = 0;
      for (i2 = 0; i2 < NC; i2++) { s = couche[i2]; if (s && s.pret && s.mi) carreau(s, 4, 0, 0); }
      for (g = 0; g < 2; g++) { s = sols[g]; s.geo.instanceCount = s.n; s.mesh.visible = s.n > 0; if (s.n) { s.a._updateRange.count = s.b._updateRange.count = s.n * 4; s.a.needsUpdate = s.b.needsUpdate = true; } }
      if (touffes) touffes.voir();
      if (traces) traces.voir();
      U.uOrigine.needsUpdate = true;
    };

    /* ---------------------------------------------------------------- choisir ce qu’il faut bâtir (quelques fois par seconde) */
    var file = new Int32Array(512), nFile = 0, dFile = new Float32Array(512), pTuiles = [], choixX = 1e9, choixZ = 1e9, choixT = 0;
    function demander(id, d) {
      var a;
      if (nFile === 512) { if (d >= dFile[511]) return; nFile--; }
      for (a = nFile; a > 0 && dFile[a - 1] > d; a--) { dFile[a] = dFile[a - 1]; file[a] = file[a - 1]; }
      dFile[a] = d; file[a] = id; nFile++;
    }
    function auBord(id, x, z) { var dx = mX[id] - x, dz = mZz[id] - z, d = Math.sqrt(dx * dx + dz * dz) - mR[id]; return d > 0 ? d : 0; }
    function choisirTout(x, z) {
      var i2, j, d, tu, n, dx, dz, besoin;
      choixX = x; choixZ = z; choixT = 0; nFile = 0;
      for (i2 = L0; i2 < C0; i2++) {
        d = auBord(i2, x, z);
        if (d > Q.loin + 260) { if (mV[i2] >= 0) liberer(i2); }
        else if (d < Q.loin + 60 && (mE[i2] === 0 || mE[i2] === 2)) demander(i2, d < Q.proche ? 200 + d * 0.5 : 300 + d);
        if (d > Q.proche + 150) { if (mV[mF0[i2]] >= 0 || mV[mF1[i2] - 1] >= 0) for (j = mF0[i2]; j < mF1[i2]; j++) if (mV[j] >= 0) liberer(j); }
        else if (d < Q.proche + 40) for (j = mF0[i2]; j < mF1[i2]; j++) if (mE[j] === 0 || mE[j] === 2) demander(j, auBord(j, x, z));
      }
      for (i2 = C0; i2 < N; i2++) { d = auBord(i2, x, z); n = mG[i2] === 4 ? Q.loin : 640; if (d > n + 200) { if (mV[i2] >= 0) liberer(i2); else if (mE[i2] === 3 && mG[i2] < 5) mE[i2] = 0; } else if (d < n && (mE[i2] === 0 || mE[i2] === 2)) demander(i2, mG[i2] === 4 ? d * 0.5 : d + 10); }
      if (pleine) { pleine = false; for (i2 = L0; i2 < C0; i2++) if (mV[i2] >= 0 && auBord(i2, x, z) > Q.loin * 0.8) liberer(i2); }
      /* tuiles : les plus proches d’abord, dans la limite des couches */
      for (i2 = 0; i2 < tuiles.length; i2++) { tu = tuiles[i2]; dx = Math.max(tu.x0 - x, 0, x - tu.x0 - T); dz = Math.max(tu.z0 - z, 0, z - tu.z0 - T); tu.d = Math.sqrt(dx * dx + dz * dz); }
      tuiles.sort(parDistance);
      n = 0; pTuiles.length = 0;
      for (i2 = 0; i2 < tuiles.length; i2++) {
        tu = tuiles[i2]; besoin = tu.S && tu.d < 1300 && n < NC;
        if (besoin) { n++; if (tu.couche < 0) pTuiles.push(tu); } else if (tu.couche >= 0 && (tu.d > 1600 || n >= NC)) rendreTuile(tu);
      }
      for (i2 = 0; i2 < pTuiles.length; i2++) { for (j = 0; j < NC && couche[j]; j++) ; if (j === NC) break; pTuiles[i2].couche = j; couche[j] = pTuiles[i2]; pTuiles[i2].essais = 0; pTuiles[i2].releve = false; }
      /* les plus proches ont droit à la photo pleine */
      for (i2 = 0, n = 0; i2 < tuiles.length; i2++) {
        tu = tuiles[i2]; if (tu.couche < 0) continue;
        if (n < NF && tu.d < 600) n++; else if (tu.fine >= 0) { fine[tu.fine] = null; tu.fine = -1; tu.photoFine = false; noter(tu); }
      }
      for (i2 = 0, n = 0; i2 < tuiles.length && n < NF; i2++) {
        tu = tuiles[i2]; if (tu.couche < 0 || tu.d >= 600) continue; n++;
        if (tu.fine < 0) { for (j = 0; j < NF && fine[j]; j++) ; if (j === NF) break; fine[j] = tu; tu.fine = j; tu.photoFine = false; if (tu.photo) tu.photo = 0.5; }
      }
    }
    function parDistance(a, b) { return a.d - b.d; }

    /* un peu de travail : rend vrai s’il en reste */
    function travailler(ms, tout) {
      var fin = heure() + ms, i2, tu, reste2 = false, fait, enCours;
      if (envois.length) do envoyerPhoto(); while (tout && envois.length && heure() < fin);
      while (heure() < fin) {
        fait = false; enCours = null;
        /* le sol sous la voiture d’abord, puis les morceaux proches, puis le reste */
        for (i2 = 0; i2 < tuiles.length; i2++) { tu = tuiles[i2]; if (tu.couche >= 0 && !tu.releve && tu.S) { enCours = tu; break; } }
        if (enCours && (enCours.travail || enCours.d < 60 || !nFile || dFile[0] > enCours.d * 0.6)) { avancerTuile(enCours); fait = true; }
        else if (nFile) { var id = file[0]; for (i2 = 1; i2 < nFile; i2++) { file[i2 - 1] = file[i2]; dFile[i2 - 1] = dFile[i2]; } nFile--; if ((mE[id] === 0 || mE[id] === 2) && !batir(id)) { nFile = 0; choixX = 1e9; } fait = true; }
        if (!fait) break;
      }
      for (i2 = 0; i2 < tuiles.length && decodages < 2 && envois.length < 3; i2++) { tu = tuiles[i2]; if (tu.couche >= 0 && tu.photo < 1 && !tu.attente && !dansEnvois(tu)) demanderPhoto(tu); }
      for (i2 = 0; i2 < tuiles.length; i2++) { tu = tuiles[i2]; if (tu.couche >= 0 && (!tu.releve || (tu.photo < 1 && tu.essais <= 3))) reste2 = true; }
      return reste2 || nFile > 0 || envois.length > 0;
    }
    function dansEnvois(tu) { for (var i2 = 0; i2 < envois.length; i2++) if (envois[i2].tu === tu) return true; return false; }

    p.maj = function (dt, camera, sujet, vitesse) {
      if (mort) return;
      camera.updateMatrixWorld();
      var e = camera.matrixWorld.elements, x = sujet ? sujet.x : e[12], y = sujet ? sujet.y : e[13], z = sujet ? sujet.z : e[14];
      choixT += dt || 0;
      if (Math.abs(x - choixX) + Math.abs(z - choixZ) > 14 || choixT > 0.7) choisirTout(x, z);
      travailler(Q.budget);
      situer(x, y, z, dt || 0); embrumer(e[13]);
      mx.maj(dt, camera);
      if (touffes) touffes.suivi(x, y, z, vitesse);
      p.voir(camera, sujet);
    };
    p.preparer = function (x, z, y) {
      return new Promise(function (ok) {
        choisirTout(x, z);
        (function suite() {
          if (mort) { ok(); return; }
          if (!nFile) choisirTout(x, z);
          var t0 = heure();
          if (!travailler(24, true)) ok(); else if (heure() - t0 > 4) ceder(suite); else setTimeout(suite, 0);      // plus rien à calculer, on attend des photos : une vraie pause, pas une course
        })();
      });
    };

    /* ---------------------------------------------------------------- secteurs */
    p.poser = function (cle, S, H) {
      var q = cle.split('_'), a = X0 + q[0] * SEC, b = Z0 + q[1] * SEC, i2;
      oublierHabits(cle); if (H) lireHabits(cle, H);
      secteurs[cle] = true;
      if (!S) S = r.paquet ? r.paquet(cle) : null;
      if (S) S.meta.tuiles.forEach(function (n, k2) { var tu = tuileDe[n]; if (tu) { if (tu.couche >= 0) rendreTuile(tu); tu.S = S; tu.k = k2; } });
      for (i2 = 0; i2 < N; i2++) if (mX[i2] > a - 60 && mX[i2] < a + SEC + 60 && mZz[i2] > b - 60 && mZz[i2] < b + SEC + 60 && (mE[i2] === 1 || (mE[i2] === 3 && mG[i2] < 5))) mE[i2] = mE[i2] === 3 ? 0 : 2;
      choixX = 1e9;
    };
    p.retirer = function (cle) {
      tuiles.forEach(function (tu) { if (tu.cle === cle) { if (tu.couche >= 0) rendreTuile(tu); tu.S = null; } });
      oublierHabits(cle); delete secteurs[cle]; choixX = 1e9;
    };
    p.hauteur = function (x, z) { var y = r.terrain(x, z); return y === y ? y : socle ? socle(x, z) : 0; };

    /* ---------------------------------------------------------------- sous terre, œil, météo, phares */
    var ss = r.nouveau(), ks = { t: -1, i: 0 }, sousPart = 0, prof = maille.reseau.prof, oeil = 1, sousObj = { part: 0, x: 0, y: 0, z: 0, eclat: 1, r: 1, v: 0.6, b: 0.24 };
    function couvertAt(x, y, z) {                                 // 0 dehors … 1 au fond
      var q, d, h;
      if (!r.proche(x, z, y, ss, ks)) return 0;
      if (!(ss.dr & TUNNEL) || y < ss.y - 1 || y > ss.y + 7 || Math.abs(ss.d) > Math.max(ss.lg + ss.ag, ss.ld + ss.ad) + 0.6) return 0;
      h = B.pas[ss.t]; q = Math.min(Math.floor(ss.u / h), R.nb[ss.t] - 2); d = ss.u / h - q; q += B.debut[ss.t];
      return lisse(0, 14, prof[q] + (prof[q + 1] - prof[q]) * d);
    }
    p.tunnel = function (x, y, z) { return couvertAt(x, y, z); };
    function situer(x, y, z, dt) {
      var c = couvertAt(x, y, z), u, led;
      sousPart = c; sousObj.part = c;
      if (c > 0) {
        u = (Math.floor(ss.u / 10) + 0.5) * 10; led = R.tu[ss.t] && index.tunnels[R.tu[ss.t] - 1].lampes === 'led';
        var yr = ss.y; r.lire(ss.t, borne(u, 0, (R.nb[ss.t] - 1) * B.pas[ss.t]), ss); sousObj.x = ss.x; sousObj.y = yr + 4.8; sousObj.z = ss.z;
        sousObj.r = led ? 0.90 : 1; sousObj.v = led ? 0.96 : 0.60; sousObj.b = led ? 1 : 0.24;
      }
      mx.tunnel(sousObj);
    }
    /* l’œil s’habitue en 0,8 s ; dehors après un tunnel, l’image est un instant trop claire */
    p.exposition = function (dt) {
      var nuit = monde.nuit || 0, cible2 = 1 + sousPart * (1.30 * (1 - nuit) - 0.12 * nuit);
      oeil += (cible2 - oeil) * (1 - Math.exp(-(dt || 0) / (cible2 > oeil ? 0.34 : 0.26)));
      return oeil = borne(oeil, 0.8, 2.4);
    };
    p.meteo = function (e) { return mx.meteo(e); };
    /*
     * nappe de brouillard : { visibilite (m, 40 au moins), dessus (altitude où elle commence, m), epaisseur (m de transition) } ou null.
     * Le socle ne descend pas sous 500 m de visibilité et sa brume colle à la mer ; on épaissit ici sa brume à l’altitude de l’œil. Tout ce qui l’emploie suit (route, arbres, voitures).
     */
    var nappe2 = null, brumeSocle = -1, brumeMise = -1;
    p.brouillard = function (e) { nappe2 = e ? { v: Math.max(40, +e.visibilite || 90), bas: e.dessus === undefined ? -1e4 : +e.dessus, ep: Math.max(10, +e.epaisseur || 60) } : null; return nappe2; };
    function embrumer(y) {
      var A = MU.mBrumeA.value, k2;
      if (A.x !== brumeMise) brumeSocle = A.x;
      if (!nappe2) { if (brumeMise >= 0) { A.x = brumeSocle; brumeMise = -1; } return; }
      k2 = lisse(nappe2.bas - nappe2.ep / 2, nappe2.bas + nappe2.ep / 2, y);
      A.x = brumeMise = brumeSocle + k2 * k2 * 3.912 / nappe2.v * Math.exp(Math.min(60, Math.max(y, 0) * A.y));
    }
    p.phares = function (l) { mx.phares(l); };

    /* ---------------------------------------------------------------- route fermée */
    p.fermeture = function (l) {
      var i2, j2, id, veut = l ? l.slice(0, LIBRES) : [];
      for (i2 = 0; i2 < LIBRES; i2++) {                            // celles qui y sont déjà ne bougent pas
        if (!barrages[i2]) continue;
        for (j2 = 0; j2 < veut.length && !(veut[j2].t === barrages[i2].t && Math.abs(veut[j2].u - barrages[i2].u) < 0.01); j2++);
        if (j2 < veut.length) veut.splice(j2, 1); else { barrages[i2] = null; id = F0 + i2; if (mV[id] >= 0) liberer(id); mX[id] = 1e9; mE[id] = 3; }
      }
      for (i2 = 0; i2 < LIBRES; i2++) {
        if (barrages[i2]) continue;
        id = F0 + i2; if (mV[id] >= 0) liberer(id);
        barrages[i2] = veut.shift() || null;
        if (barrages[i2]) { r.lire(barrages[i2].t, barrages[i2].u, ss); mT[id] = i2; mX[id] = ss.x; mY[id] = ss.y; mZz[id] = ss.z; mE[id] = 0; } else { mX[id] = 1e9; mE[id] = 3; }
      }
      choixX = 1e9;
    };

    /* ---- aire revêtue d’une mission : une nappe posée sur le sol, à bord franc rongé par le sable ; ses places sont peintes dans la même matière */
    p.aire = function (o2) {
      var c2 = o2.cap * Math.PI / 180, L = o2.long, l2 = o2.large, pas = L > 60 ? 2 : 1, na = Math.ceil(L / pas), nb = Math.ceil(l2 / pas), pl = (o2.places || []).slice(0, 8), n = (na + 1) * (nb + 1), P = new Float32Array(n * 3), N = new Float32Array(n * 3), D2 = new Float32Array(n * 2), I = new Uint16Array(na * nb * 6), a, b, k2, x, z, u, w, y, ha = o2.hauteur || p.hauteur;
      aire = { x: o2.x, z: o2.z, sx: Math.sin(c2), sz: -Math.cos(c2), long: L, large: l2 };
      for (b = 0, k2 = 0; b <= nb; b++) for (a = 0; a <= na; a++, k2++) {
        u = (a / na - 0.5) * L; w = (b / nb - 0.5) * l2; x = o2.x + aire.sx * u - aire.sz * w; z = o2.z + aire.sz * u + aire.sx * w; y = ha(x, z);
        P[k2 * 3] = x - X0; P[k2 * 3 + 1] = y; P[k2 * 3 + 2] = z - Z0; D2[k2 * 2] = u; D2[k2 * 2 + 1] = w;
        x = ha(x - 1, z) - ha(x + 1, z); z = ha(P[k2 * 3] + X0, z - 1) - ha(P[k2 * 3] + X0, z + 1); y = Math.sqrt(x * x + z * z + 4); N[k2 * 3] = x / y; N[k2 * 3 + 1] = 2 / y; N[k2 * 3 + 2] = z / y;
      }
      for (b = 0, k2 = 0; b < nb; b++) for (a = 0; a < na; a++) { x = b * (na + 1) + a; I[k2++] = x; I[k2++] = x + na + 1; I[k2++] = x + 1; I[k2++] = x + 1; I[k2++] = x + na + 1; I[k2++] = x + na + 2; }
      var g = garder(new THREE.BufferGeometry()), uA = { value: new THREE.Vector4(L / 2, l2 / 2, o2.sol === 'beton' ? 1 : 0, pl.length) }, uP = { value: [] }, uT = { value: [] }, uC = { value: new THREE.Vector3() }, mat, m;
      g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aNorm', new THREE.BufferAttribute(N, 3)); g.setAttribute('aUW', new THREE.BufferAttribute(D2, 2)); g.setIndex(new THREE.BufferAttribute(I, 1));
      for (k2 = 0; k2 < 8; k2++) {
        a = pl[k2]; if (!a) { uP.value.push(new THREE.Vector4()); uT.value.push(new THREE.Vector4()); continue; }
        x = a.x - o2.x; z = a.z - o2.z; b = (a.cap - o2.cap) * Math.PI / 180;
        uP.value.push(new THREE.Vector4(x * aire.sx + z * aire.sz, z * aire.sx - x * aire.sz, Math.cos(b), Math.sin(b))); uT.value.push(new THREE.Vector4(a.long / 2, a.large / 2, 0, 0));
      }
      mat = garder(mx.nuanceur({ sommets: AIRE_V, fragments: AIRE_F, uniformes: { uAire: uA, uPlaces: uP, uTailles: uT, uDepuis: uC }, defines: DEF }));
      m = new THREE.Mesh(g, mat); m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = nomQ !== 'eco'; m.onBeforeRender = function (r2, s2, cam) { var e = cam.matrixWorld.elements; uC.value.set(e[12] - X0, e[13], e[14] - Z0); }; groupe.add(m);
    };

    var traces = null, touffes = null;
    /* ---- traces de pneus : un anneau de quadrilatères, envoyés un à un */
    (function () {
      var n = nomQ === 'eco' ? 256 : 768, g = garder(new THREE.BufferGeometry()), P = new THREE.BufferAttribute(new Float32Array(n * 12), 3), D2 = new THREE.BufferAttribute(new Float32Array(n * 12), 3), S2 = new Float32Array(n * 4), I = new Uint16Array(n * 6), k2, tete = 0, plein = 0;
      for (k2 = 0; k2 < n * 4; k2++) S2[k2] = k2 & 1 ? 1 : -1;
      for (k2 = 0; k2 < n; k2++) { I[k2 * 6] = k2 * 4; I[k2 * 6 + 1] = k2 * 4 + 1; I[k2 * 6 + 2] = k2 * 4 + 2; I[k2 * 6 + 3] = k2 * 4 + 2; I[k2 * 6 + 4] = k2 * 4 + 1; I[k2 * 6 + 5] = k2 * 4 + 3; }
      P.setUsage(THREE.DynamicDrawUsage); D2.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', P); g.setAttribute('aTrace', D2); g.setAttribute('aBord', new THREE.BufferAttribute(S2, 1)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
      var uFin = { value: new THREE.Vector3() }, mat = mx.nuanceur({ sommets: TRACE_V, fragments: TRACE_F, uniformes: { uFin: uFin }, transparent: true, profondeur: false, cote: THREE.DoubleSide }), m = new THREE.Mesh(g, mat);
      m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = nomQ !== 'eco'; m.renderOrder = 6; m.visible = false; groupe.add(m);
      var bouts = new Float64Array(64), suivant = 0;              // huit derniers bouts de trace : place, bord gauche, bord droit, altitude, force
      /* un pas de roue : de (x − dx, z − dz) à (x, z), dx et dz en mètres */
      p.trace = function (x, y, z, dx, dz, largeur, force) {
        var l = Math.sqrt(dx * dx + dz * dz); if (!(l > 0.02) || l > 6 || !(force > 0.02)) return;
        var nx = -dz / l * largeur / 2, nz = dx / l * largeur / 2, b = tete * 12, q, s2, t2, f, k3 = -1, j3;
        /* la même roue qu’à l’appel d’avant ? on repart de son dernier bord : ni marche, ni jour entre deux morceaux, même en pente ou en virage */
        for (q = 0; q < 8; q++) if (bouts[q * 8 + 7] > 0 && Math.abs(bouts[q * 8] - x + dx + X0) + Math.abs(bouts[q * 8 + 1] - z + dz + Z0) < 0.12) { k3 = q; break; }
        f = Math.min(1, force);
        for (q = 0; q < 4; q++) {
          s2 = q & 1 ? 1 : -1; t2 = q & 2 ? 0 : 1;
          if (t2 && k3 >= 0) { j3 = k3 * 8 + (s2 > 0 ? 4 : 2); P.array[b + q * 3] = bouts[j3]; P.array[b + q * 3 + 1] = bouts[k3 * 8 + 6]; P.array[b + q * 3 + 2] = bouts[j3 + 1]; D2.array[b + q * 3] = bouts[k3 * 8 + 7]; }
          else { P.array[b + q * 3] = x - X0 - dx * t2 + nx * s2; P.array[b + q * 3 + 1] = y + 0.004; P.array[b + q * 3 + 2] = z - Z0 - dz * t2 + nz * s2; D2.array[b + q * 3] = t2 ? 0 : f; }   // une trace naît en fondu
          D2.array[b + q * 3 + 1] = 0; D2.array[b + q * 3 + 2] = largeur;
        }
        if (k3 < 0) { k3 = suivant; suivant = (suivant + 1) % 8; }
        j3 = k3 * 8; bouts[j3] = x - X0; bouts[j3 + 1] = z - Z0; bouts[j3 + 2] = P.array[b + 6]; bouts[j3 + 3] = P.array[b + 8]; bouts[j3 + 4] = P.array[b + 9]; bouts[j3 + 5] = P.array[b + 11]; bouts[j3 + 6] = y + 0.004; bouts[j3 + 7] = f;
        P.addUpdateRange(b, 12); D2.addUpdateRange(b, 12); P.needsUpdate = D2.needsUpdate = true;
        tete = (tete + 1) % n; if (plein < n) plein++; g.setDrawRange(0, plein * 6); m.visible = true;
      };
      p.effacerTraces = function () { tete = plein = 0; bouts.fill(0); m.visible = false; };
      traces = { voir: function () { uFin.value.set(cx - X0, cy, cz - Z0); }, visible: function () { return m.visible; }, triangles: function () { return plein * 2; }, detruire: function () {} };
    })();
    /* ---- touffes : le nuanceur les pose lui-même sur le relief ; on ne choisit que les carrés de 4 et 8 m qui se voient */
    if (Q.touffes) (function () {
      var NB = 64, CMAX = 220, ROND = nomQ === 'haute' ? 46 : 38, PRES = 13, g = garder(new THREE.InstancedBufferGeometry()), P = [], W = [], I = [], k2, q, a, tex = garder(atlasTouffes(THREE, nomQ === 'haute' ? 2 : 1)), car = new THREE.Vector4(0, 0, 0, 0);
      for (k2 = 0; k2 < NB; k2++) for (q = 0; q < 2; q++) { a = P.length / 3; P.push(-1, 0, q, 1, 0, q, 1, 1, q, -1, 1, q); W.push(k2, k2, k2, k2); I.push(a, a + 1, a + 2, a, a + 2, a + 3); }
      var A = new THREE.InstancedBufferAttribute(new Float32Array(CMAX * 4), 4); A.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(P), 3)); g.setAttribute('aRang', new THREE.BufferAttribute(new Float32Array(W), 1)); g.setAttribute('aCarre', A); g.setIndex(new THREE.BufferAttribute(new Uint16Array(I), 1)); g.instanceCount = 0; g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e9);
      var uCar = { value: car }, mat = mx.nuanceur({ sommets: TOUFFE_V, fragments: TOUFFE_F, uniformes: Object.assign({ uTouffes: { value: tex }, uSuivi: uCar, uRond: { value: new THREE.Vector4(PRES, ROND, X0, Z0) } }, pris(['uSolH', 'uCarteF', 'uNature', 'uIndex', 'uPhotoD', 'uZoneC'])), cote: THREE.DoubleSide, couverture: true });
      var m = new THREE.Mesh(g, mat), n = 0, coupees = false; m.frustumCulled = false; m.matrixAutoUpdate = false; m.receiveShadow = true; m.renderOrder = 4; groupe.add(m);
      function carre(x, z, c, y0, y1) {
        var dx = Math.max(x, 0, -x - c), dz = Math.max(z, 0, -z - c), d = Math.sqrt(dx * dx + dz * dz);
        if (n >= CMAX || !boiteVue(x - 0.6, y0, z - 0.6, x + c + 0.6, y1, z + c + 0.6)) return;
        if (c === 4 ? d > PRES : d > ROND) return;
        A.array[n * 4] = x + cx - X0; A.array[n * 4 + 1] = z + cz - Z0; A.array[n * 4 + 2] = c; A.array[n * 4 + 3] = 0; n++;
      }
      /* « mesh.visible = false » les coupe pour de bon (téléphone trop lent), jusqu’à « = true » ; le reste du temps, elles se montrent s’il y en a */
      Object.defineProperty(m, 'visible', { configurable: true, enumerable: true, get: function () { return n > 0 && !coupees; }, set: function (v) { coupees = !v; } });
      touffes = {
        mesh: m, voir: function () {
          var i2, j2, c, x, z; n = 0;
          if (coupees) return;
          if (hSol < 16) for (c = 4; c <= 8; c += 4) { var ray = c === 4 ? PRES : ROND, i0 = Math.floor((cx - ray) / c), i1 = Math.floor((cx + ray) / c), j0 = Math.floor((cz - ray) / c), j1 = Math.floor((cz + ray) / c); for (j2 = j0; j2 <= j1; j2++) for (i2 = i0; i2 <= i1; i2++) carre(i2 * c - cx, j2 * c - cz, c, -hSol - 14, 16); }
          g.instanceCount = n; if (n) { A._updateRange.count = n * 4; A.needsUpdate = true; }
        },
        suivi: function (x, y, z, v) { car.set(x, y, z, Math.min(1, (v || 0) / 14)); },
        stats: function () { return { triangles: n * NB * 4, appels: n ? 1 : 0, octets: 1024 * 256 * 4 * 1.333 * (nomQ === 'haute' ? 4 : 1) }; }, detruire: function () {}
      };
    })();

    /* ---------------------------------------------------------------- téléphone à la peine : on dessine moins loin. Rend faux quand il n’y a plus rien à ôter. */
    var allege = 0;
    p.alleger = function () {
      if (allege >= 2) return false;
      allege++; if (touffes) touffes.mesh.visible = false;
      Q.proche *= 0.72; Q.loin *= 0.78; Q.portee *= 0.85; RMAX *= 0.72; aise = Math.min(aise, 0.8); choixX = 1e9;
      return true;
    };

    /* ---------------------------------------------------------------- bilan */
    p.stats = function () {
      var tri3 = 0, sTri = 0, g, i2, ap = 0;
      for (g = 0; g < 3; g++) { if (nappes[g].visible && nappes[g]._multiDrawCount) ap++; for (i2 = 0; i2 < nappes[g]._multiDrawCount; i2++) tri3 += nappes[g]._multiDrawCounts[i2] / 3; }
      for (i2 = 0; i2 < oN; i2++) sTri += oNb[i2] / 3;
      var s2 = (sols[0].n + sols[1].n) * grille.n; ap += (sols[0].n ? 1 : 0) + (sols[1].n ? 1 : 0);
      var tf = touffes ? touffes.stats() : { triangles: 0, appels: 0, octets: 0 };
      if (traces && traces.visible()) ap++;
      return { appels: ap + tf.appels, triangles: tri3 + s2 + tf.triangles, route: tri3, sol: s2, touffes: tf.triangles, ombre: sTri, morceaux: nVus, sommets: tasV.pris(), indices: tasI.pris(), reserve: [CV, CI], aFaire: nFile, tuiles: couche.filter(function (x) { return x && x.pret; }).length, batis: nbBatis,
        octets: tabH.octets + tabC.octets + tabN.octets + tabF.octets + tabD.octets + CV * 36 + CI * 4 + tf.octets, octetsPhotos: tabF.octets + tabD.octets, octetsRelief: tabH.octets + tabC.octets + tabN.octets, octetsGeometrie: CV * 36 + CI * 4, octetsMatieres: mx.octets() };
    };
    p.detruire = function () {
      if (mort) return;
      nappe2 = null; embrumer(0); mort = true; if (r.solFin === solFin) r.solFin = null; scene.remove(groupe); envois.forEach(function (e) { if (e.img.close) e.img.close(); }); envois.length = 0;
      [tabH, tabC, tabN, tabF, tabD].forEach(function (x) { x.detruire(); }); jetables.forEach(function (x) { x.dispose(); }); jetables.length = 0;
      [matRoute, matMurs, matTalus, matSol, matSolT].forEach(function (x) { x.dispose(); });
      if (touffes) touffes.detruire(); if (traces) traces.detruire();
      if (aMoi) mx.detruire();
    };
    p.passages = passages(r); p.maille = maille; p.groupe = groupe;
    p.trace = p.trace || function () {}; p.effacerTraces = p.effacerTraces || function () {};
    p.interne = { tuiles: tuiles, sols: sols, nappes: nappes, touffes: touffes && touffes.mesh, manque: function (x, z, dMax, liste) {
      /* trous visibles : un tronçon de route dont ni la version lointaine ni la version proche n’est bâtie ; une tuile de sol absente compte 100 */
      var n = 0, q, j, k2, tu;
      for (q = L0; q < C0; q++) {
        if ((mE[q] !== 0 || mV[q] >= 0) || Math.sqrt((mX[q] - x) * (mX[q] - x) + (mZz[q] - z) * (mZz[q] - z)) - mR[q] >= dMax) continue;
        for (j = mF0[q], k2 = 0; j < mF1[q]; j++) if (mE[j] === 0 && mV[j] < 0) k2++;
        if (k2) { n++; if (liste) liste.push([q, mE[q], k2, mF1[q] - mF0[q]]); }
      }
      for (q = 0; q < tuiles.length; q++) { tu = tuiles[q]; if (tu.S && !tu.pret && Math.sqrt(Math.pow(Math.max(tu.x0 - x, 0, x - tu.x0 - T), 2) + Math.pow(Math.max(tu.z0 - z, 0, z - tu.z0 - T), 2)) < dMax) { n += 100; if (liste) liste.push(['tuile', tu.cle, tu.i, tu.j, tu.couche, tu.releve]); } }
      return n;
    } };
    return p;
  }

  GG.sim.paysage = { creer: creer, mailleur: mailleur, relever: relever, routesParTuile: routesParTuile, natures: natures, retailler: retailler, chaussees: chaussees, qualitesSocle: qualitesSocle, passages: passages, bouches: bouches, souterrains: souterrains, ouvrages: ouvrages, Tas: Tas, Brouillon: Brouillon, NIVEAUX: { x: NIVX, y: NIVY, l: NT1, h: HTEX, unite: UNITE, base: BASE } };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.paysage;
})(typeof self !== 'undefined' ? self : globalThis);
