/*
 * Ciel d’Azur : un pilote automatique d’essai. Il ne voit de la partie que ce que voit un joueur (l’étape, le guidage, la piste, le
 * viseur) et n’agit que par les commandes du joueur : manche, manette des gaz, boutons. Il sert à prouver que chaque mission se
 * finit, étoiles comprises (tests/test_avion_missions.js), et à voler tout seul dans le navigateur (tests/browser/test_avion.js).
 *
 *   var pilote = PiloteAvion(P) ; k = pilote(dt) ; P.pas(dt, k)
 */
(function (root) {
  'use strict';
  var RAD = Math.PI / 180, DEG = 180 / Math.PI;
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function ecart(d) { return ((d % 360) + 540) % 360 - 180; }
  function capVers(dx, dz) { return Math.atan2(dx, -dz) * DEG; }
  function hyp(x, z) { return Math.sqrt(x * x + z * z); }

  function creer(P, M, o) {
    o = o || {};
    var fiche = P.fiche, A = fiche.assiste, VT = fiche.vitesses, lourd = fiche.masse > 50000 ? 2.2 : fiche.masse > 10000 ? 1.6 : 1, id = P.a.id;
    var S = { ig: P.a.gaz, tAppui: 0, loin: false, cle: '', t: 0, capEau: null, ph: 0, clic: 0 };
    var k = { tangage: 0, roulis: 0, lacet: 0, gaz: P.a.gaz, freins: 0, actions: [], maintenus: {} };
    var CROIS = { cigale: 50, mistral: 82, pelican: 66, comete: 116, zenith: 122 }[id];

    function manche(g) { /* quel manche pour obtenir cette pente (degrés) */
      var m = g > 0 ? A.monte : A.descend, x = Math.min(1, Math.abs(g) / m), s = (-0.6 + Math.sqrt(0.36 + 1.6 * x)) / 0.8;
      return g > 0 ? s : -s;
    }
    function vitesse(V, dt) { var e = V - P.a.vi; S.ig = borne(S.ig + borne(e, -6, 6) * 0.02 * dt, 0.08, 0.95); k.gaz = borne(S.ig + e * 0.07 / lourd, 0, 1); }
    function pente(g) { if (P.assiste) k.tangage = borne(manche(borne(g + (g - P.a.pente) * 0.6, -A.descend, A.monte)), -0.85, 0.85); else { R.g = borne(g || 0, -A.descend, A.monte); R.th = null; } }
    function incline(phi) { if (P.assiste) k.roulis = borne(phi / A.inclinaison, -1, 1); else R.phi = borne(phi, -A.inclinaison, A.inclinaison); }
    /* lever le nez et monter : en « Assisté » le copilote choisit la pente ; en « Réaliste » on tient une assiette, et on la rend si la vitesse baisse */
    function leve(x) { if (P.assiste) k.tangage = x; else { R.g = null; R.th = P.a.flotte ? 12 : H.monte + (P.a.auSol ? 0 : borne((P.a.vi - 1.3 * P.a.vs) * 0.6, -9, 3)); } }          /* sur l’eau, le nez haut : trop bas, la coque laboure et l’avion ne déjauge qu’au bout de quarante secondes */
    /* une piste en pente monte vers lui */
    function sommet() { var q = P.piste; return q && P.a.hauteur < 60 && q.d < 200 ? P.a.vsol * q.s.monte : 0; }
    /* tout près du sol : en « Assisté » on lâche, l’arrondi se fait seul ; en « Réaliste » il se fait à la main */
    function arrondi() {
      k.tangage = k.roulis = 0; if (P.assiste) return;
      var vz = P.a.vz - sommet(), quille = id === 'pelican' && !P.c.train ? 1.1 : 0;          /* la coque touche l’eau avant les roues rentrées */
      R.vz = sommet() - Math.sqrt(0.2 + 19.62 * R.doux * Math.max(0, P.a.hauteur - quille + vz * H.avance)); R.g = R.th = null;
      if (id === 'pelican') { R.g = Math.atan2(R.vz, Math.max(25, P.a.vsol)) * DEG; R.vz = null; R.vif = true; }          /* lui se pose à la pente : il répond trop lentement aux g */
      R.phi = P.piste ? borne((borne(-P.piste.cote * 0.06, -4, 4) - ecart(P.a.route - P.piste.s.cap)) * 1.2, -4, 4) : 0;
    }
    /* il commence d’autant plus haut que l’on descend vite : assez pour s’arrêter de descendre sans tirer plus de quelques centièmes de g */
    function bas(h) {
      var a = P.a, vz = a.vz - sommet(); if (P.assiste) return a.hauteur < h;
      if (!R.bas || a.hauteur > 200) { R.doux = H.doux * (1 + Math.max(0, -vz - 5) * 0.15); R.bas = vz < 0 && a.hauteur < vz * vz / (19.62 * R.doux) - vz * (H.avance + 0.1); }
      return R.bas;
    }

    /*
     * « Réaliste » : le manche demande des g en l’air et une vitesse de rotation roues au sol, le volant une vitesse de roulis ; rien ne tient la pente
     * ni l’inclinaison à la place du pilote. Il pense toujours en pentes et en inclinaisons : « voler », à la fin de chaque image, les tient. L’assiette
     * voulue est la pente voulue plus l’incidence, qu’il lit peu à peu ; l’écart donne la vitesse du nez ; la fiche dit le manche qui la donne.
     */
    /* monte : l’assiette de montée ; fond : la vitesse de roulis à fond de volant ; nez : la plus grande vitesse de nez qu’il demande ; k : avec quelle vigueur il
       tient la pente, al : en combien de secondes il relit l’incidence ; doux et avance : g de l’arrondi, et de combien l’avion les donne en retard */
    var H = { cigale: { monte: 8, fond: 40, nez: 8, k: 1.7, al: 0.8, doux: 0.08, avance: 0.35 }, mistral: { monte: 12, fond: 190, nez: 14, k: 2.8, al: 0.5, doux: 0.1, avance: 0.3 }, pelican: { monte: 8, fond: 26, nez: 5, k: 1.2, al: 1.2, doux: 0.06, avance: 0.6 },
      comete: { monte: 12.5, fond: 18, nez: 3, k: 1, al: 1.6, doux: 0.05, avance: 0.8 }, zenith: { monte: 11.5, fond: 13, nez: 2.5, k: 0.9, al: 1.6, doux: 0.05, avance: 0.9 } }[id];
    var R = { g: null, th: null, phi: null, vz: null, bas: false, doux: H.doux, ax: 0, pied: 0, al: null, th0: 0, i: 0, ir: 0, n: null, dn: 0, vif: false };
    function mancheInverse(y, c) { var u = Math.min(1, Math.abs(y)), lo = 0, hi = 1, i, m; for (i = 0; i < 18; i++) { m = (lo + hi) / 2; if (m * (c + (1 - c) * m * m) < u) lo = m; else hi = m; } return y < 0 ? -lo : lo; }
    function voler(dt) {
      var a = P.a, Q = fiche.reel.main, nez = R.al === null ? 0 : (a.tangage - R.th0) / dt, p = -a.w.z * DEG, V = Math.max(25, hyp(a.vsol, a.vz)), e, q, n;
      R.th0 = a.tangage; if (R.al === null) R.al = a.tangage - a.pente;
      if (!a.auSol) R.al += (a.tangage - a.pente - R.al) * Math.min(1, dt / H.al);
      /* un moteur coupé tire le nez de son côté : le pied le ramène dans le vent */
      if (lourd > 1 && !R.mou && !a.auSol && !a.flotte && a.hauteur > 3) { R.pied = borne(R.pied + a.beta * 0.06 * dt, -0.8, 0.8); k.lacet = borne(R.pied + a.beta * 0.1, -1, 1); }
      if (R.phi !== null && !a.auSol) {
        n = 4 + Math.max(0, a.hauteur) * (lourd > 2 ? 0.5 : id === 'mistral' ? 5 : 0.9); R.phi = borne(R.phi, -n, n);          /* au ras du sol ou de l’eau, les ailes à plat */
        e = ecart(R.phi - a.roulis); R.ir = Math.abs(e) > 8 ? 0 : borne(R.ir + e * 0.25 * dt, -6, 6); n = id === 'mistral' ? 3 : 1;
        k.roulis = borne((R.mou ? borne(e * 0.5, -5, 5) - p * 0.9 : borne((e * 1.3 + R.ir) * n, -30 * n * 1.4, 30 * n * 1.4) - p * 0.35) / H.fond, -1, 1); k.roulis = (k.roulis < 0 ? -1 : 1) * Math.pow(Math.abs(k.roulis), 0.6);
      } else R.ir = 0;
      if (R.vz !== null && !a.auSol) {
        e = R.vz - a.vz - (a.g - 1) * 9.81 * H.avance * 0.8; R.i = borne(R.i + e * 0.03 * dt, -0.03, 0.08); n = borne(e * (lourd > 2 ? 0.1 : 0.2) + R.i + (a.vz < -0.7 ? R.doux * 2 : 0), -0.12, 0.5);
        n /= Math.min(1, V / Q.vite); k.tangage = mancheInverse(n / (n > 0 ? Q.haut : Q.bas), Q.centre); return;
      }
      if (R.n !== null && !a.auSol) {          /* voltige : tant de g, corrigés sur ce qu’il sent */
        R.dn = borne(R.dn + (R.n - a.g) * 1.2 * dt, -3, 3);
        n = (R.n - 1 + R.dn) / Math.min(1, V / Q.vite); k.tangage = mancheInverse(n / (n > 0 ? Q.haut : Q.bas), Q.centre); return;
      }
      R.dn = 0; if (R.g === null && R.th === null) { R.i = 0; return; }
      q = R.th !== null ? (R.th - a.tangage) * 0.8 : (borne(R.g, a.pente - 15, a.pente + 15) + (R.vif ? (R.al + a.tangage - a.pente) / 2 : R.al) - a.tangage) * (R.vif ? 2.4 : R.mou ? H.k * 0.9 : H.k);
      if (a.avertisseur) q = Math.min(q, -1);
      q = borne(q, -H.nez, H.nez);
      if (a.auSol) { k.tangage = q > 0 ? borne(q / Q.sol, 0, 0.8) : 0; R.i = 0; return; }
      R.i = borne(R.i + (q - nez) * (lourd > 2 ? 0.25 : 0.5) * dt, -H.nez * 0.4, H.nez * 0.4);
      e = Math.min(Math.abs(a.roulis), 78); q = (q + (q - nez) * (lourd > 2 ? 0.35 : 0.8) + R.i) / Math.max(0.35, Math.cos(e * RAD));
      n = (q * RAD * V / 9.81 + (1 / Math.cos(e * RAD) - 1 / Math.cos(Math.min(e, Q.kQ ? 40 : 0) * RAD))) / Math.min(1, V / Q.vite);
      k.tangage = mancheInverse(n / (n > 0 ? Q.haut : Q.bas), Q.centre);
    }
    /* relief devant : la pente minimale qui le franchit */
    function penteSure(marge) {
      var a = P.a, g = -90, s, h, d;
      for (s = 1; s <= 14; s++) { d = a.vsol * s; h = M.hauteur(a.x + a.v.x * s, a.z + a.v.z * s) + marge; g = Math.max(g, Math.atan2(h - a.y, d) * DEG); }
      return g;
    }
    /* vers un point, en y arrivant si possible au cap voulu */
    function vers(x, y, z, cap, marge, lead) {
      var a = P.a, dx = x - a.x, dz = z - a.z, d = hyp(dx, dz), l;
      if (cap !== undefined && cap !== null) { l = Math.min(d * 0.45, lead || 600); dx -= Math.sin(cap * RAD) * l; dz += Math.cos(cap * RAD) * l; }
      var e = ecart(capVers(dx, dz) - a.route);
      incline(borne(e * (lourd > 2 ? 1.7 : !P.assiste && id === 'mistral' ? 3 : 2.4), -A.inclinaison, A.inclinaison));
      var g = Math.atan2(y - a.y, Math.max(60, d)) * DEG;
      if (marge) g = Math.max(g, penteSure(marge));
      pente(g);
      return { d: d, e: e };
    }
    /* passer par un point avec un cap donné, en un seul virage régulier (guidage à énergie minimale) */
    function parCap(x, y, z, cap) {
      var a = P.a, dx = x - a.x, dz = z - a.z, d = hyp(dx, dz), V = Math.max(20, a.vsol), t = Math.max(2.2, d / V * 1.04);
      var fx = Math.sin(cap * RAD) * V, fz = -Math.cos(cap * RAD) * V, ax = (6 * dx - 4 * a.v.x * t - 2 * fx * t) / (t * t), az = (6 * dz - 4 * a.v.z * t - 2 * fz * t) / (t * t);
      var lat = (-ax * a.v.z + az * a.v.x) / V; /* accélération vers la droite */
      incline(borne(Math.atan(lat * 1.15 / 9.81) * DEG, -A.inclinaison, A.inclinaison));
      pente(Math.atan2(y - a.y, Math.max(60, d)) * DEG);
    }
    /* roues au sol, les pieds gardent l’axe : en « Assisté » le copilote le fait */
    function axe() {
      var a = P.a, s; if (P.assiste || !a.auSol) return;
      if (!S.sol) {          /* l’axe de la piste où il est, ou celui de son nez */
        S.sol = { x: a.x, z: a.z, cap: Math.round(a.cap) };
        M.pistes.forEach(function (q) {
          s = capVers(q.b.x - q.a.x, q.b.z - q.a.z); if (Math.abs(ecart(s - a.cap)) > 90) s = (s + 180) % 360;
          if (Math.abs(ecart(s - a.cap)) < 6 && Math.abs((a.x - q.a.x) * Math.cos(s * RAD) + (a.z - q.a.z) * Math.sin(s * RAD)) < q.largeur) S.sol = { x: q.a.x, z: q.a.z, cap: s };
        });
      }
      s = S.sol; k.lacet = borne(-(((a.x - s.x) * Math.cos(s.cap * RAD) + (a.z - s.z) * Math.sin(s.cap * RAD)) * 0.03 + ecart(a.cap - s.cap) * 0.12 - a.w.y * DEG * 0.06), -1, 1);
    }
    function clic(idb) { if (S.clic > 0) return; k.actions.push(idb); S.clic = 0.7; }

    /* passer au-dessus d’un point pour y larguer : on s’éloigne, on s’aligne, on lâche quand le viseur y est */
    function bombarder(g, h, V, dt, rayon, marge) {
      var a = P.a, v = P.visee, w = P.mission.meteo.vent, tx = g.x, tz = g.z, t = v.on && v.type === 'colis' ? v.t : 0;
      if (t) { var f = w.force * 1.12 * Math.max(0, t - 2); tx += Math.sin(w.de * RAD) * f; tz -= Math.cos(w.de * RAD) * f; }
      var d = hyp(tx - a.x, tz - a.z), e = Math.abs(ecart(capVers(tx - a.x, tz - a.z) - a.route));
      vitesse(d > 1300 && lourd > 1 && lourd < 2 ? V * 1.3 : V, dt);
      if (!S.loin && d < 900 * (lourd > 1 ? 1.7 : 1) && e > 50) S.loin = true;
      if (S.loin) {
        if (d > 1500 * (lourd > 1 ? 1.6 : 1)) S.loin = false;
        incline(0); pente(Math.max(Math.atan2(g.y + h - a.y, 500) * DEG, penteSure(marge)));
        return;
      }
      vers(tx, g.y + h, tz, null, marge);
      if (d < 260) { k.roulis = borne(k.roulis, -0.5, 0.5); if (R.phi !== null) R.phi = borne(R.phi, -0.5 * A.inclinaison, 0.5 * A.inclinaison); }
      if (v.on) {
        var m = hyp(v.x - g.x, v.z - g.z);
        if (m < rayon && (m > S.m || m < rayon * 0.18)) clic('action');
        S.m = m;
      }
    }
    function capMer() { /* le cap qui laisse le plus de mer libre devant */
      var a = P.a, b = a.route, bl = -1e9, j, l, n, f = null;
      P.feux.forEach(function (q) { if (q.intensite > 0 && !f) f = q; });
      for (j = 0; j < 24; j++) { var c = a.route + (j % 2 ? 1 : -1) * Math.ceil(j / 2) * 15; for (l = 0; l < 6000; l += 200) if (M.distRivage(a.x + Math.sin(c * RAD) * l, a.z - Math.cos(c * RAD) * l) > -170) break; n = Math.min(l, 2600) - Math.abs(ecart(c - a.route)) * 4 - (f ? Math.abs(ecart(c - capVers(f.x - a.x, f.z - a.z))) * 7 : 0); if (l < 1400) n -= 5000; if (n > bl) { bl = n; b = c; } }
      return b;
    }
    function ecoper(dt) {
      var a = P.a;
      if (a.flotte) {
        S.ph = 1; k.roulis = 0; k.tangage = 0; k.gaz = 0.6; S.ig = 0.6; if (!P.assiste) { if (a.eau > 100) { R.th = 3.5; k.gaz = 1; } else k.gaz = a.vi > VT.ecope[1] * 0.97 ? 0.05 : 0.6; }          /* en « Réaliste », c’est lui qui garde la vitesse qui remplit les soutes */
        return;
      }
      if (S.capEau === null) S.capEau = capMer();
      var e = ecart(S.capEau - a.route);
      incline(borne(e * 2, -30, 30));
      if (a.hauteur > 60) { vitesse(56, dt); pente(P.assiste ? -8 : borne((a.vi - 58) * 0.6 - 8, -8, -3)); } else { k.gaz = a.vi > 47 ? 0.12 : 0.42; S.ig = 0.4; pente(a.hauteur > 12 ? -4 : -1.6); }
    }
    /* plus de gouvernes : petits ordres, en avance ; le nez suit la pente voulue, les gaz suivent la vitesse */
    function mains(dt) {
      var a = P.a, q = P.piste, s = q && q.s;
      if (a.auSol) { k.gaz = 0; k.freins = 1; if (s) k.lacet = borne(-(q.cote * 0.03 + ecart(a.cap - s.cap) * 0.12), -1, 1); return; }
      var gC = 0, phi = 0, e;
      if (s) {
        var d = q.d + s.vise; e = ecart(a.route - s.cap);
        phi = borne((borne(-q.cote * 0.06, -10, 10) - e) * 1.6, -12, 12); if (a.hauteur < 30) phi = borne(-e * 1.2, -5, 5);
        gC = d < 60 ? -2.6 : borne(-Math.atan2(q.haut, Math.max(30, d)) * DEG * 1.0 - 0.05 * (q.haut - d * Math.tan(3 / DEG)), -6, 1);
        if (q.haut < d * Math.tan(3 / DEG) * 0.93) gC = Math.max(gC, -1);
        if (a.hauteur < 11) gC = -1.5;
      }
      e = P.a.vsol; var x = 90 - a.vi; S.ig = borne((S.ig || 0.4) + borne(x, -5, 5) * 0.006 * dt, 0.12, 0.8); k.gaz = borne(S.ig + x * 0.012, 0.1, 0.85);
      if (a.hauteur < 8) k.gaz = 0.1;
      if (!P.assiste) {
        /* des gouvernes lentes, presque sans force (la moitié du manche passe, et la moitié des g) : il pense en pente, demande peu de g, longtemps, et rend la main avant d’y être */
        var Q = fiche.reel.main, V = Math.max(25, a.vsol), n; R.mou = true; incline(phi * 0.6);
        if (s) gC = q.d < 200 ? -3 : borne(-3 - 0.02 * (q.haut - q.d * Math.tan(3 / DEG)), -4.6, -1.2);          /* il vise le seuil : l’arrondi l’emmène six cents mètres plus loin, et les freins sont faibles */
        if (a.hauteur < 45) gC = Math.max(gC, Math.atan2(-0.9 - (V * Math.tan(3 / DEG) - 0.9) * Math.max(0, a.hauteur - 4) / 45, V) * DEG);
        S.gs = (S.gs || 0) + (a.g - 1 - (S.gs || 0)) * Math.min(1, dt / 0.4); S.gn = borne((S.gn || 0) + (gC - a.pente) * 0.0006 * dt, -0.02, 0.02);
        n = V * (gC - a.pente) / DEG / 49; n = borne(n + 1.2 * (n - S.gs) + S.gn, -0.09, 0.09);
        R.g = R.th = null; k.tangage = borne(mancheInverse(n * 2 / Math.min(1, V / Q.vite) / (n > 0 ? Q.haut : Q.bas), Q.centre) / 0.48, -1, 1); return;
      }
      k.roulis = borne(phi / (0.5 * A.inclinaison) - a.roulis * 0.01, -1, 1); k.tangage = borne((gC - a.pente) * 0.5 + gC * 0.18, -1, 1);
    }
    /* plané : le chemin qui reste, la hauteur qui reste ; trop haut, aérofreins, train et volets ; trop bas, tout rentré */
    /* encadrement d’un plané : 'long' = tout rentré, par le plus court ; 'raide' = tout sorti. Le résultat est la hauteur au seuil */
    function encadre(dt) {
      var a = P.a, q = P.piste, s = q && q.s, R1 = a.vsol * a.vsol / 9.81 / Math.tan(25 * RAD) * 1.15, sg = q.cote > 0 ? 1 : -1, c = Math.abs(q.cote), off, phi, v, g, raide = o.encadre === 'raide';
      k.gaz = 0;
      off = c > R1 ? 90 : Math.acos(1 - c / R1) * DEG;
      if (q.d < 1.25 * R1 && Math.abs(ecart(a.route - s.cap)) > 100 && !S.base) off = c < 1.9 * R1 ? 192 : 180; else S.base = true;
      if (q.d > R1 && c > R1 * 0.3) off = Math.min(off, Math.max(12, Math.atan2(c, q.d - 0.6 * R1) * DEG));
      phi = c < 0.06 * R1 && S.base ? (borne(-q.cote * (lourd > 2 ? 0.05 : 0.11), -40, 40) - ecart(a.route - s.cap)) * 1.7 : ecart(s.cap - sg * off - a.route) * 1.6;
      incline(borne(phi, -30, 30));
      v = raide ? Math.min(VT.vref * 1.3, VT.vfe * 0.95) : Math.max(VT.vplane * 0.97, 1.3 * a.vs); g = raide ? -9 : -Math.atan(1 / (lourd > 2 ? 16 : id === 'pelican' ? 9 : 8)) * DEG;
      S.gi = (S.gi || 0) + borne(v - a.vi, -4, 4) * -0.02 * dt; pente(borne(g + S.gi - (v - a.vi) * 0.35, -14, 3));
      if (raide) { if (!P.c.train) clic('train'); if (P.cran < P.fiche.crans.length - 1 && a.vi < VT.vfe * 0.95) clic('volets+'); if (lourd > 2 && !P.aeroMain) clic('aerofreins'); }
      if (o.mesure) { o.mesure.d = q.d; o.mesure.haut = q.haut; o.mesure.cote = q.cote; o.mesure.finale = q.d < 60 && q.d > -400 && c < 400; }
    }
    function planer(dt) {
      var a = P.a, q = P.piste, s = q && q.s; k.gaz = 0;
      if (!s) return false;
      var L1 = Math.max(12 * a.vsol, 1300), D, e, dx, dz, h = a.y - s.y, f, phi, pg = lourd > 2 ? 0.095 : 0.14, R_ = a.vsol * a.vsol / 9.81 / Math.tan(26 * RAD), av = Math.abs(ecart(a.route - s.cap));
      var sg = q.cote > 0 ? 1 : -1, c = Math.abs(q.cote);
      var R1 = R_ * 1.12, off = Math.acos(borne(1 - c / R1, -1, 1)) * DEG, reste;
      if (c > R1) off = 90;
      /* longueur du chemin : tout droit jusqu’au virage, le virage, puis la finale */
      reste = c > R1 ? (c - R1) + 1.57 * R1 + Math.max(0, q.d - R1) : R1 * off * RAD + Math.max(0, q.d - R1 * Math.sin(off * RAD));
      D = reste + s.vise * 0.6;
      if (!S.axe && av > 110 && c > R_ * 0.4 && (q.d < R1 * 0.6 || h > pg * (D + R_)) && q.d < 5000 && !S.base) {
        phi = ecart(s.cap + 180 + (c < 2 * R1 ? sg * 14 : 0) - a.route) * 1.4;                /* vent arrière : on s’éloigne encore */
      } else {
        S.base = true;
        if (q.d > R1 && c > R1 * 0.3) off = Math.min(off, Math.max(12, Math.atan2(c, q.d - 0.6 * R1) * DEG));
        phi = ecart(s.cap - sg * off - a.route) * 1.6; D = Math.max(D * 0.98, hyp(q.d, c));
        if (c < 0.05 * R1 && av < 12) S.axe = true;
        if (S.axe) phi = (borne(-q.cote * (lourd > 2 ? 0.05 : 0.11), -40, 40) - ecart(a.route - s.cap)) * 1.7;
      }
      incline(borne(phi, -30, 30)); f = Math.atan2(h, D) * DEG; S.f = f;
      if (bas(lourd > 2 ? 13 : 5)) { arrondi(); if (P.aeroMain) clic('aerofreins'); return true; }
      var vb = a.effets && a.effets.volets.fige, ok = S.base && av < 100 || f > 9, bas = false;
      if (lourd > 2) {
        var tr = a.train > 0.6, af = ok && f > (tr ? 5.7 : 4.5) + (P.aeroMain ? -0.35 : 0.25);
        if (af !== !!P.aeroMain) clic('aerofreins');
        if (ok && !P.c.train && (f > 5.6 && D < 5500 || f > 7.6)) clic('train');
        bas = ok && tr && f > 6.9 && D < 4000; if (bas && !vb && P.cran < 3 && a.vi < VT.vfe * 0.96) clic('volets+'); if (f < 4.6 && P.cran > 0 && !vb) clic('volets-');
      } else if (!vb && ok && f > (P.fiche.trainRentrant && a.train < 0.5 ? 7.2 : 8.2) && P.cran < P.fiche.crans.length - 1 && a.vi < VT.vfe * 0.95) clic('volets+'); else if (!vb && f < 6.4 && P.cran > 0 && q.d > 300) clic('volets-');
      var vp = bas ? Math.max(VT.vfe * 0.9, 1.28 * a.vs) : Math.max(VT.vplane * 0.96, 1.3 * a.vs); pente(a.vi < vp ? -f - (vp - a.vi) * 0.8 : -f); if (a.vi > VT.vne * 0.9) pente(-2);
      return true;
    }
    function atterrir(dt) {
      if (!P.assiste && P.pilote && P.pilote.etat.engage && !P.a.auSol) { k.gaz = S.ig = P.c.gaz; k.gazTenus = true; return; }          /* le pilote automatique se pose : les mains sur les genoux */
      if (o.encadre && P.a.panne && !P.a.auSol && P.piste) return encadre(dt);
      if (P.a.panne && !P.a.auSol && o.plane && planer(dt)) return;
      if (P.mission.pannes && P.mission.pannes.some(function (z) { return z.id === 'maison-mains'; })) return mains(dt);
      if (o.but && !S.vise) {
        /* économiser : palier tant qu’il reste du carburant, puis plané ; jusqu’à un point de la finale */
        var b = o.but, dd = hyp(b.x - P.a.x, b.z - P.a.z);
        if (dd < 900 || (b.d && dd < b.d)) S.vise = true;
        else {
          incline(borne(ecart(capVers(b.x - P.a.x, b.z - P.a.z) - P.a.route) * 1.6, -28, 28));
          if (P.a.panne || P.a.carburant < 1) { k.gaz = 0; pente(P.a.vi < VT.vplane ? -4.6 : -3); } else if (b.plane) { k.gaz = 0; pente(P.a.vi < VT.vplane ? -5 : borne(Math.atan2(b.y - P.a.y, dd) * DEG, -8, 0)); } else { vitesse(VT.vplane * 1.02, dt); pente(0); }
          return;
        }
      }
      var lisse_ = P.a.effets && P.a.effets.volets.fige && P.a.volets < 0.2, vplus = Math.max(1, (lisse_ ? 1.36 : 1.28) * P.a.vs / VT.vref); var a = P.a, q = P.piste, s = q && q.s, g = P.cible, e = P.etape, haut = false;
      if (a.auSol) { k.gaz = 0; S.ig = 0; k.tangage = !P.assiste && id !== 'mistral' && a.tangage > 1.2 && a.vi < 1.25 * a.vs ? 0.25 : 0; k.roulis = o.jambe ? o.jambe : 0; k.freins = o.freins === undefined ? 1 : o.freins; if (q && s) k.lacet = borne(-(q.cote * 0.03 + ecart(a.cap - s.cap) * 0.12), -1, 1); else axe(); if (lourd > 2 && a.vsol > 26 && !P.c.inverseurs && !P.assiste) clic('inverseurs'); return; }
      if (!s) return;
      if (g.on && g.type === 'entree') {
        if (a.panne) { /* on plane : la vitesse au manche */
          var v = vers(g.x, g.y, g.z, null);
          if (P.assiste) k.tangage = borne((VT.vplane * 1.04 - a.vi) * -0.09 - 0.05, -0.6, 0.15); else pente(borne(-4.5 - (VT.vplane * 1.04 - a.vi) * 0.6, -12, -1)); void v;
          return;
        }
        vitesse(Math.max(VT.vref * 1.35, 45, 1.42 * P.a.vs), dt); vers(g.x, g.y, g.z, s.cap, 40, 900);
        return;
      }
      var hRep = a.y - s.y - q.haut, d = q.d + s.vise, h = a.hauteur;
      var hf = (id === 'zenith' ? 22 : id === 'comete' ? 14 : id === 'pelican' ? 8 : id === 'mistral' ? 5.5 : 4.5) * (s.monte > 0.02 ? 1.6 : 1) * 0.85;
      if (!P.assiste && lourd > 2 && h > 60 && d > 0 && q.haut > d * 0.095) {          /* trop haut : personne ne sort le train ni les volets à sa place */
        if (!P.aeroMain) clic('aerofreins'); else if (!P.c.train) clic('train'); else if (P.cran < P.fiche.crans.length - 1 && a.vi < VT.vfe * 0.99) clic('volets+');
        haut = P.cran < 2 && d > 3000 && a.vi > VT.vfe * 0.98;          /* il casse d’abord sa vitesse, pour avoir le droit de sortir les volets ; il plongera après */
      }
      if (a.panne) {
        var gv = -Math.atan2(q.haut, Math.max(20, q.d + s.vise * 0.7)) * DEG;
        if (bas(hf)) { arrondi(); if (P.aeroMain) clic('aerofreins'); return; }
        incline(borne((borne(-q.cote * 0.12, -22, 22) - ecart(a.route - s.cap)) * 1.7, -28, 28));
        pente(a.vi < VT.vplane * 0.86 ? -7 : borne(gv, -11, -3.5));
        return;
      }
      vitesse(q.d < 2500 * lourd ? VT.vref * vplus * (lourd > 2 ? 1.03 : 1) : Math.max(VT.vref * 1.25, 1.42 * a.vs), dt);
      if (!P.assiste && lourd > 2 && h > 40 && (P.aeroMain ? q.haut < d * 0.09 && (a.vi < VT.vref * vplus * 1.06 || k.gaz > 0.3) : a.vi > VT.vref * vplus * 1.25 && k.gaz < 0.05)) clic('aerofreins');          /* trop vite : personne ne sort les aérofreins à sa place */
      if (s.longueur < 800 && h < 14 && q.d < 120) k.gaz = 0;
      if (bas(hf)) { k.gaz = 0; S.ig = 0; arrondi(); return; }
      var pl = Math.tan(s.plan * RAD), hv = q.haut, gC = d < 60 ? -2.5 : borne(-Math.atan2(hv, Math.max(30, d)) * DEG, -7, 1);
      if (q.d > 900 && hv < d * pl * 0.92) gC = Math.max(gC, -0.5);
      if (haut) gC = Math.max(gC, -5); else if (!P.assiste && lourd > 2 && q.haut > d * 0.1 && P.cran > 1) gC = -Math.atan2(hv, Math.max(30, d)) * DEG;
      if (!P.assiste) R.ax = Math.abs(q.cote) > 80 ? 0 : borne(R.ax - q.cote * 0.012 * dt, -3, 3);          /* vent de travers, moteur coupé : il faut rester un peu penché */
      incline(borne((borne(-q.cote * (lourd > 2 ? P.assiste ? 0.055 : 0.09 : 0.12), -20, 20) - ecart(a.route - s.cap)) * 1.7 + R.ax, -25, 25));
      pente(gC);
      void hRep; void e;
    }
    function figure(nom, dt) {
      var a = P.a, F = P.figures;
      k.gaz = P.assiste || a.pente > -25 || a.vi < 70 ? 1 : 0; S.t += dt;
      if (a.y < 480 && P.progres < 0.05) { incline(0); pente(18); return; }
      if (S.ph === 0) { /* vitesse, ailes à plat */
        incline(0); pente(nom === 'boucle' || nom === 'renversement' ? (a.vi < 76 ? -14 : 0) : 0);
        if (Math.abs(a.roulis) < 4 && S.t > 1.2 && (nom === 'boucle' || nom === 'renversement' ? a.vi > 74 : Math.abs(a.pente) < 5)) { S.ph = 1; S.t = 0; }
        return;
      }
      if (S.t > 24) { S.ph = 0; S.t = 0; return; }
      if (!P.assiste) {          /* tirer « jusqu’au frisson », jamais plus : quand la vitesse tombe, la main se détend ; sur le dos, il faut pousser */
        var gmax = 0.72 * a.vi * a.vi / (a.vs * a.vs), cph = Math.cos(a.roulis * RAD);
        if (nom === 'boucle') R.n = Math.min(4.6, gmax);
        else if (nom === 'renversement') {          /* à la verticale, le nez se tient en l’air jusqu’à ce que la vitesse soit presque tombée ; puis tout le pied, et le manche le suit */
          var haut = Math.asin(borne(F.fw.y, -1, 1)) * DEG;
          if (S.vert === undefined || S.vert < S.t - dt * 1.5 && haut < 60) S.vert = haut > 82 ? S.t : undefined; else S.vert = S.t;
          R.n = S.vert === undefined ? Math.min(4.6, gmax) : Math.cos(a.pente * RAD) + borne((89 - haut) * 0.06, -1, 1);
          if (S.vert !== undefined && a.vi < 46) { k.lacet = 1; k.roulis = 1; R.n = 0; }
        }
        else if (nom === 'tonneau') { k.roulis = P.progres > 0.9 ? 0.7 : 1; R.n = cph; }
        else if (nom === 'dos') { if (F.up.y > -0.8 && S.t < 2) { k.roulis = 1; R.n = cph; } else { R.phi = 180; R.n = -1 - (0 - a.pente) * 0.12; } }
        else if (nom === 'vol-tranche') { R.phi = 85; R.n = 0.3; }
        return;
      }
      if (nom === 'tonneau') { k.roulis = 1; k.tangage = 0; if (P.progres > 0.9) k.roulis = 0.7; } else if (nom === 'boucle') { k.tangage = 1; k.roulis = 0; }
      else if (nom === 'dos') { k.roulis = F.up.y > -0.8 && S.t < 2 ? 1 : 0; k.tangage = 0; } else if (nom === 'vol-tranche') { k.roulis = 1; k.tangage = 0; }
      else if (nom === 'renversement') { k.tangage = F.fw.y < 0.95 && S.t < 6 ? 1 : 0; if (F.fw.y > 0.93 && a.vi < 36) k.roulis = 1; }
    }

    function decide(dt) {
      var a = P.a, e = P.etape, g = P.cible, q;
      k.actions.length = 0; k.gazTenus = false; k.freins = 0; k.lacet = 0; k.tangage = 0; k.roulis = 0; S.clic -= dt; R.g = R.th = R.phi = R.vz = R.n = null; R.vif = false;
      if (!e) { incline(0); pente(a.auSol ? 0 : 0); if (a.auSol) { k.gaz = 0; k.freins = 1; } return k; }
      var cle = P.i + '/' + e.i + '/' + P.stat.reprises;
      if (cle !== S.cle) { S.cle = cle; S.ph = 0; S.t = 0; S.m = 1e9; S.capEau = null; }
      /* le train et les volets, comme un joueur qui suit les conseils */
      if (P.conseil && P.conseil.id === 'rentre-train') clic('train');
      if (P.conseil && P.conseil.id === 'sors-train') clic('train');
      if (P.conseil && P.conseil.id === 'rentre-volets') clic('volets-');
      if (P.conseil && P.conseil.id === 'sors-volets') clic('volets+');
      switch (e.type) {
        case 'decoller': k.gaz = 1; S.ig = 0.8; axe(); if (a.vi > VT.vr) leve(0.35); if (!a.auSol) incline(0); break;
        case 'altitude': k.gaz = 1; S.ig = 0.8; leve(0.45); incline(0); break;
        case 'cap': vitesse(CROIS, dt); incline(borne(ecart(e.d.cap - a.route) * 1.6, -30, 30)); pente(0); break;
        case 'panne': k.gaz = 0; break;
        case 'anneaux':
          q = e.d.liste[e.i]; if (!q) break;
          vitesse(o.vitesse || CROIS, dt);
          if (P.mission.etapes[P.i + 1] && P.mission.etapes[P.i + 1].type === 'atterrir') {
            var rest = e.d.liste.length - e.i;
            if (lourd > 2 && rest < 7) vitesse(rest < 3 ? VT.vref * 1.1 : 90, dt);
            else if (lourd <= 2 && rest < 3) vitesse(VT.vref * (P.piste && P.piste.s && P.piste.s.longueur < 800 ? 1.08 : 1.25), dt);
          }
          parCap(q.x, q.y, q.z, q.cap);
          break;
        case 'pylones': vitesse(o.vitesse || 76, dt);
          q = e.d.liste[e.i + 1]; /* la sortie prépare le pylône suivant */
          var cs = q ? g.cap + borne(ecart(capVers(q.x - g.x, q.z - g.z) - g.cap), -30, 30) * 0.5 : g.cap; vers(g.x, 20, g.z, cs, 0, 330); pente(borne((19 - a.hauteur) * 0.5, -6, 8)); break;
        case 'larguer': bombarder(g, 130, 45, dt, g.rayon * 0.6, 70); break;
        case 'radeaux': bombarder(g, 95, 58, dt, 45, 70); break;
        case 'ecoper': if (!g.on || S.ph || (g.dist < 1300 && M.distRivage(a.x, a.z) < -200)) { S.ph = 1; ecoper(dt); } else { vitesse(62, dt); vers(g.x, 90, g.z, null, 60); } break;
        case 'feux':
          if (a.eau < 1500 && P.c.largage === false) {
            if (!S.plein) S.plein = true;
            if (g.on && g.dist > 700) { S.capEau = null; vitesse(g.dist > 1800 ? 82 : 64, dt); var sur = penteSure(70); vers(g.x, 60, g.z, null, 0); if (sur > -40 && M.distRivage(a.x + a.v.x * 8, a.z + a.v.z * 8) > -100) pente(Math.max(sur, -7)); } else ecoper(dt);
          } else if ((a.flotte || a.hauteur < 40 && M.distRivage(a.x, a.z) < 0) && a.eau < 5500 && S.plein) { ecoper(dt); if (a.eau > 5900) S.plein = false; }
          else {
            if (a.flotte || a.hauteur < 20) { k.gaz = 1; S.ig = 0.9; leve(0.5); if (!a.flotte) { incline(0); } } else bombarder(g, 75, 60, dt, g.rayon * 0.45, 45);
          }
          break;
        case 'figure': figure(e.d.nom, dt); break;
        case 'atterrir': case 'arreter': atterrir(dt); break;
        /* ---- étapes neuves ---- */
        case 'attendre': if (a.auSol) { k.gaz = 1; S.ig = 0.8; axe(); if (a.vi > VT.vr) leve(0.35); } else { k.gaz = 1; S.ig = 0.8; incline(0); pente(7); } break;
        case 'procedure':
          if (a.auSol) { k.gaz = 0; k.freins = 1; axe(); } else { incline(0); if (a.panne) { pente(a.vi < VT.vplane ? -5 : -3); } else { vitesse(Math.max(CROIS * 0.86, 1.4 * a.vs), dt); pente(a.hauteur < 200 ? 4 : 0); } }
          S.geste = (S.geste || 0) + dt;
          if (S.geste > (o.reaction || 1.8)) { q = P.U.suivant(); if (q) { S.geste = 0; if (!P.systemes || P.systemes.commande(q.cle, q.valeur)) P.U.geste(q.cle, q.valeur); else if (o.detail) console.log('      refus', q.cle, P.systemes.refus); } }
          break;
        case 'tenir':
          q = e.d; incline(q.cap !== undefined ? borne(ecart(q.cap - a.route) * 1.4, -12, 12) : 0);
          if (a.panne) { k.gaz = 0; pente(a.vi < 1.05 * VT.vplane ? -6 : -3.5); break; }
          vitesse(q.vitesse ? (q.vitesse[0] + q.vitesse[1]) / 2 : Math.max(CROIS * 0.9, 1.35 * a.vs), dt);
          if (q.assiette) { k.gaz = (q.gaz[0] + q.gaz[1]) / 2; pente(borne((P.U._alt0 === undefined ? 0 : 0) + (S.y0 - a.y) * 0.03, -2, 2)); if (S.y0 === undefined || S.ph !== 7) { S.y0 = a.y; S.ph = 7; } } else pente(q.hauteurMin && a.hauteur < q.hauteurMin + 40 ? 4 : 0);
          break;
        case 'descendre': k.gaz = 0; S.ig = 0.1; incline(0); if (!P.aeroMain) clic('aerofreins'); if (a.vi > 0.93 * VT.vne) pente(-5); else if (P.assiste) k.tangage = -1; else pente(-A.descend); break;
        case 'dos': if (!P.assiste) { k.gaz = 0.95; S.ig = 0.9; if (P.figures.up.y > -0.5 && S.t < 3) { S.t += dt; k.roulis = 1; R.n = Math.cos(a.roulis * RAD); } else { R.phi = 180; R.n = -1 - (borne((470 - a.y) * 0.08, -8, 10) - a.pente) * 0.12; } break; }
          k.roulis = 0; k.gaz = 0.95; S.ig = 0.9; k.tangage = a.y < 420 ? -0.5 : a.y > 520 ? 0 : -0.25; if (P.figures.up.y > -0.5 && S.t < 3) { S.t += dt; k.roulis = 1; } break;
        case 'automate': incline(borne(ecart(e.d.sens === '04R' ? 42 - a.route : 0), -10, 10)); vitesse(VT.vref * 1.25, dt); pente(0); if (!P.assiste && P.pilote && P.temps > 3) { P.pilote.mode({ approche: e.d.piste + '/' + e.d.sens, vitesse: 'auto' }); if (!P.pilote.etat.engage) P.pilote.engager(true, a); } if (P.pil) { P.pil.mode({ approche: e.d.piste + '/' + e.d.sens, vitesse: 'auto' }); if (!P.pil.etat.engage) P.pil.engager(true, a); } break;
        case 'ellipse': k.gaz = 0.4; incline(0); pente(0); if (P.aeroMain) clic('aerofreins'); break;
        case 'amerrir':
          if (a.flotte) { k.gaz = 0; k.tangage = 0; k.roulis = 0; break; }
          if (P.c.train) clic('train');
          var hfl = (lourd > 2 ? 14 : 8) * 0.85;
          if (a.vi < VT.vfe * 0.88 && a.hauteur < 330 && P.c.volets < 0.6) clic('volets+');
          q = Math.atan2(-a.hauteur, Math.max(60, g.dist - 120)) * DEG;
          if (bas(hfl)) { k.gaz = 0; arrondi(); break; }
          if (a.hauteur > 45) incline(borne(ecart(capVers(g.x - a.x, g.z - a.z) - a.route) * 1.4, -28, 28)); else incline(0);
          if (a.panne) { pente(a.hauteur < 20 ? -1.2 : a.vi < (a.volets > 0.4 ? 1.08 * VT.vref : VT.vplane * 0.95) ? -7.5 : -4.2); k.gaz = 0; }
          else { vitesse(a.hauteur > 150 ? VT.vref * 1.3 : VT.vref * 1.03, dt); pente(borne(q, -6, -1.5)); if (a.hauteur < 2) k.gaz = 0.05; }
          break;
      }
      return k;
    }
    return function (dt) { decide(dt); if (!P.assiste && !k.gazTenus) voler(dt); return k; };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = creer; else root.PiloteAvion = creer;
})(typeof self !== 'undefined' ? self : globalThis);
