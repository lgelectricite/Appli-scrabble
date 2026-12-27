/*
 * GGgames — jeux 3D : le paysage de l’Europe (contrat : docs/EUROPE.md, § 5.2).
 *
 *   GG.sim.europeSol.creer({THREE, renderer, scene, monde, sol, charge, qualite, uniformes, glsl}) → S
 *   GG.sim.europeSol.arbre({base, sol, charge, places, poser, …})      le choix et la vie des tuiles, sans THREE ni DOM (essais dans Node)
 *
 *   Un arbre de tuiles carrées de 512 × 512 pixels : chaque niveau couvre deux fois plus large que le précédent. Loin, les grandes ;
 *   près de l’avion, les plus fines. Toutes sont rangées dans des tableaux de textures, une couche par tuile, et dessinées ensemble,
 *   par carreaux de 16 × 16 mailles dont les sommets lisent leur hauteur dans la carte graphique.
 *
 *   X, Z majuscules : mètres absolus ; x, z minuscules : locaux, absolus − origine.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function maintenant() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  /* ================================================================== 1. l’arbre des tuiles : lesquelles charger, garder, dessiner */
  var COTE = 4096, SOUCHE = 8, LOIN = 330000, PLAT = 40000, RT2 = 2 * 6371000;
  /*
   * Une tuile de niveau n laisse la place à ses quatre filles à moins de PORTEE[n] fois son côté : la photo de la fille a alors, au pire,
   * un pixel et demi d’écran par pixel. Au-delà de 40 km, l’air voile les détails : on affine un peu plus tard.
   */
  var PORTEE = [0, 1.25, 1.25, 1.12, 0.92, 0.78, 0.58, 0.64];
  function cote(n) { return COTE * Math.pow(2, n); }
  function portee(n) { return n >= SOUCHE ? 1e9 : PORTEE[n] * cote(n); }
  /* ce que la rondeur de la Terre ôte à un point vu à d mètres (la formule de mBaisse, dans monde.js) */
  function baisse(d) { d = d > PLAT ? d - PLAT : 0; return d * d / RT2; }
  /* une boîte est-elle au moins en partie du bon côté des plans (a, b, c, d par plan) ? tout est compté depuis la caméra */
  function dedans(P, x0, x1, y0, y1, z0, z1) {
    for (var k = 0; k < P.length; k += 4) if (P[k] * (P[k] > 0 ? x1 : x0) + P[k + 1] * (P[k + 1] > 0 ? y1 : y0) + P[k + 2] * (P[k + 2] > 0 ? z1 : z0) + P[k + 3] < 0) return false;
    return true;
  }
  /* plus bas et plus haut de chaque carreau d’une tuile, par taille de carreau : 8 × 8, 4 × 4, 2 × 2 puis 1 ; ceux de sa mère et de sa grand-mère comptent aussi (les sommets glissent de
     l’une à l’autre), mais pas plus haut dans la famille : le carreau d’une plage aurait la hauteur des montagnes à 60 km. N.siennes : ceux des 8 × 8 pour elle seule */
  var RANG_BORNES = { 1: 0, 2: 64, 4: 80, 8: 84 };
  function bornes(N, t) {
    var b = new Float32Array(170), s8 = N.siennes = new Float32Array(128), p = t.points, m = (p - 1) / 8, h = t.h, i, j, k, u, v, a, z, r, d, l, o, s, F, M;
    for (j = 0; j < 8; j++) for (i = 0; i < 8; i++) {
      a = 1e9; z = -1e9;
      for (v = j * m; v <= (j + 1) * m; v++) for (u = i * m, r = v * p; u <= (i + 1) * m; u++) { d = h[r + u]; if (d < a) a = d; if (d > z) z = d; }
      k = (j * 8 + i) * 2; s8[k] = a; s8[k + 1] = z;
      for (F = N, M = N.mere, u = i, v = j, s = 0; s < 2 && M && M.siennes; s++, F = M, M = M.mere) {
        u = (F.q & 1) * 4 + (u >> 1); v = (F.q >> 1) * 4 + (v >> 1); l = (v * 8 + u) * 2; a = Math.min(a, M.siennes[l]); z = Math.max(z, M.siennes[l + 1]);
      }
      b[k] = a; b[k + 1] = z;
    }
    for (s = 2, l = 0, o = 128, d = 8; s <= 8; s *= 2, l = o - d * d * 2) {       // d : carreaux par côté de l’étage déjà fait, qui commence en l
      for (j = 0; j < d / 2; j++) for (i = 0; i < d / 2; i++, o += 2) {
        k = l + (2 * j * d + 2 * i) * 2; r = k + d * 2;
        b[o] = Math.min(b[k], b[k + 2], b[r], b[r + 2]); b[o + 1] = Math.max(b[k + 1], b[k + 3], b[r + 1], b[r + 3]);
      }
      d /= 2;
    }
    return b;
  }

  var RIEN = 0, DEMANDEE = 1, REFUSEE = 2;
  /*
   * o.base (B), o.sol (E), o.charge ; o.places : tuiles gardées au plus ; o.portee : distance (m) où finissent les mailles de 32 m ;
   * o.poser(tuile, k, étape) : range la tuile à la couche k de la carte graphique, une étape par appel (0, 1, 2…) ; rend vrai quand tout y est ;
   * o.maintenant() (facultatif) : millisecondes.
   *
   * Un nœud N est un carré du sol : e vaut 1 en pleine mer, 2 pour une tuile ; k est sa couche (−1 : pas là). Ses quatre filles viennent dans un même
   * fichier, mais chacune se range, se montre et s’oublie pour soi : là où une fille manque, sa mère dessine le quart à sa place. Jamais de trou.
   */
  function arbre(o) {
    var B = o.base, E = o.sol, charge = o.charge, heure = o.maintenant || maintenant, souches = {}, libres = [], places = [], envois = [], demandes = [], tour = 0, image = 0, mort = false, chantier = null, cible = 1, manquantes = 0, voulues = 0, coupures = 0, reprise = 0;
    var A = { q: 1, nb: 0, affichees: 0, pN: [], pS: new Uint8Array(1024), pI: new Uint8Array(1024), pJ: new Uint8Array(1024), pD: new Float32Array(1024), rayons: new Float32Array(SOUCHE + 2) };
    for (var place = o.places - 1; place >= 0; place--) libres.push(place);

    function noeud(n, i, j, e, mere, q) {
      var C = cote(n);
      return {
        n: n, i: i, j: j, C: C, x0: i * C, z0: j * C, e: e, mere: mere, q: q, mini: mere ? mere.mini : 0, maxi: mere ? mere.maxi : 0, bas: 0, haut: 0, bornes: null, siennes: null,          // bas, haut : l’étendue de tout ce qui est là, filles comprises
        k: -1, t: null, recue: null, arr: 1, rang: 0, tour: -9, visite: tour, vu: -9,                // tour, visite, vu : quand on l’a voulue, regardée, montrée
        filles: undefined, etat: RIEN, arret: null, reprise: 0, essais: 0                            // le fichier de ses filles
      };
    }
    /* les filles d’un nœud sont connues par l’index, avant même d’être chargées ; null quand il n’y a rien de plus fin */
    function filles(N) {
      if (N.filles === undefined) {
        var F = N.n > 0 && N.e !== 1 ? B.famille(N.n, N.i, N.j) : null;
        N.filles = F ? F.etats.map(function (e, k) { return e ? noeud(N.n - 1, 2 * N.i + (k & 1), 2 * N.j + (k >> 1), e, N, k) : null; }) : null;
      }
      return N.filles;
    }
    /* la pleine mer n’a pas de tuile : on l’annonce à la physique en même temps que sa mère ; si celle-ci y montre un lac ou une terre, elle reste */
    function mers(N, la) {
      (filles(N) || []).forEach(function (c, k) {
        if (!c || c.e !== 1) return;
        if (!la) E.oter(c.n, c.i, c.j); else if ((c = GG.sim.europe.tuileMer(c.n, c.i, c.j, N.t))) E.poser(c); else N.filles[k] = null;
      });
    }
    function heriter(N) { (N.filles || []).forEach(function (c) { if (c && !c.t) { c.mini = c.e === 1 ? 0 : N.mini; c.maxi = c.e === 1 ? 0 : N.maxi; heriter(c); } }); }
    /* de la caméra à la boîte d’un nœud */
    function ecart(N, X, Y, Z) {
      var dx = X < N.x0 ? N.x0 - X : X > N.x0 + N.C ? X - N.x0 - N.C : 0, dz = Z < N.z0 ? N.z0 - Z : Z > N.z0 + N.C ? Z - N.z0 - N.C : 0, dy = Y > N.maxi ? Y - N.maxi : Y < N.mini ? N.mini - Y : 0;
      return Math.sqrt(dx * dx + dy * dy + dz * dz);
    }
    function visible(P, x0, z0, C, mini, maxi, v) {
      var x = x0 - v.X, z = z0 - v.Z, dx = x > 0 ? x : x + C < 0 ? -x - C : 0, dz = z > 0 ? z : z + C < 0 ? -z - C : 0, pres = Math.sqrt(dx * dx + dz * dz), loin;
      if (pres > LOIN) return false;
      dx = Math.max(Math.abs(x), Math.abs(x + C)); dz = Math.max(Math.abs(z), Math.abs(z + C)); loin = Math.sqrt(dx * dx + dz * dz);
      return dedans(P, x, x + C, mini - baisse(loin) - v.Y, maxi - baisse(pres) - v.Y, z, z + C);
    }
    /* la mer se voit aussi à travers le bord creusé de la tuile d’à côté : au ras de l’image, on la garde jusqu’à cette profondeur */
    function fond(N, bas) { return bas > 0 ? bas : bas - 0.022 * N.C; }
    function dansCreux(x0, z0, C, c) { return !!c && x0 >= c[0] && z0 >= c[1] && x0 + C <= c[2] && z0 + C <= c[3]; }
    function autour(v, f) {
      var c = cote(SOUCHE), i, j, s;
      for (i = Math.floor((v.X - LOIN) / c); i <= Math.floor((v.X + LOIN) / c); i++) for (j = Math.floor((v.Z - LOIN) / c); j <= Math.floor((v.Z + LOIN) / c); j++) {
        s = i + '/' + j;
        if (!souches[s]) mers(souches[s] = noeud(SOUCHE, i, j, 0, null, 0), true);
        f(souches[s]);
      }
    }

    /* ---- ce qu’il faudrait avoir : les tuiles les plus utiles, tant qu’il y a de la place ----
       v : { X, Y, Z : caméra (Y : altitude) ; vx, vz : sa vitesse ; large : plans d’une vue élargie ; creux : [X0, Z0, X1, Z1] dessiné par un autre, ou null ; plancher : niveau le plus fin à demander } */
    function choisir(v) {
      var l = [], limite = 1, t = heure(), ax = v.X + v.vx * 12, az = v.Z + v.vz * 12, i, k, c, N, masque;
      tour++;
      autour(v, function visiter(N) {
        var F = N.n > v.plancher ? filles(N) : null, k, c, r;
        N.visite = tour;
        if (F) for (k = 0; k < 4; k++) {
          c = F[k];
          if (!c || c.e === 1 || dansCreux(c.x0, c.z0, c.C, v.creux)) continue;
          r = ecart(c, v.X, v.Y, v.Z); if (r > LOIN) continue;
          r = Math.min(r, ecart(c, ax, v.Y, az) * 1.1 + 300) / portee(N.n);
          if (c.vu < image - 1 && !visible(v.large, c.x0, c.z0, c.C, c.mini - 50, c.maxi + 50, v)) r *= 2.5;         // derrière nous : seulement le tout proche
          r = Math.max(r, N.rang); if (r >= 1) continue;                                                             // jamais plus pressée que sa mère
          c.rang = r; l.push(c); visiter(c);
        }
      });
      l.sort(function (a, b) { return a.rang * (a.k >= 0 ? 0.93 : 1) - b.rang * (b.k >= 0 ? 0.93 : 1) || b.n - a.n; });
      if (l.length > o.places) { limite = l[o.places].rang * 0.999; l.length = o.places; }                           // un rien de moins : la première de trop ne se montre plus, et rend sa place
      cible = borne(limite, 0.25, 1); voulues = l.length; manquantes = 0;
      for (i = 0; i < l.length; i++) { l[i].tour = tour; if (l[i].k < 0) manquantes++; }
      demandes.forEach(function (N) { if (N.arret && !N.filles.some(function (c) { return c && c.tour > tour - 5; })) { N.arret.abort(); N.arret = null; } });
      for (i = 0; i < l.length && demandes.length < 6 && envois.length < 8 && t >= reprise; i++) {
        c = l[i]; N = c.mere;
        if (c.k >= 0 || c.recue || N.etat !== RIEN || N.reprise > t) continue;
        for (k = 0, masque = 0; k < 4; k++) if (N.filles[k] && N.filles[k].tour === tour && N.filles[k].k < 0 && !N.filles[k].recue) masque |= 1 << k;
        demander(N, masque, c.rang);
      }
      if (tour % 64 === 0) balayer();
    }
    /* les nœuds regardés puis laissés loin derrière s’oublient */
    function balayer() {
      function vide(N) {
        var r = true;
        (N.filles || []).forEach(function (c) { if (c && !vide(c)) r = false; });
        if (!r || N.k >= 0 || N.recue || N.etat === DEMANDEE || N.visite > tour - 64) return false;
        if (N.n < SOUCHE) N.filles = undefined;
        return true;
      }
      for (var s in souches) if (vide(souches[s])) { mers(souches[s], false); delete souches[s]; }
    }

    /* un fichier : on n’en garde que les filles voulues (masque : un bit par fille) */
    function demander(N, masque, rang) {
      var arret = typeof AbortController !== 'undefined' ? new AbortController() : null;
      function fin(etat) { N.arret = null; N.etat = etat; demandes.splice(demandes.indexOf(N), 1); }
      N.etat = DEMANDEE; N.arret = arret; demandes.push(N);
      charge.famille(N.n, N.i, N.j, { signal: arret ? arret.signal : undefined, priorite: rang * 1000, filles: masque }).then(function (r) {
        fin(RIEN); N.essais = coupures = 0;
        r.forEach(function (t, k) {
          var c = N.filles && N.filles[k], tuile = t && t.cle;
          if (mort || !c || !(masque >> k & 1) || c.k >= 0 || c.recue || c.tour < tour - 60) { if (tuile) fermer(t); }
          else if (tuile) { c.recue = t; envois.push(c); }
          else N.filles[k] = null;                                                      // promise par l’index, absente du fichier : sa mère reste à sa place
        });
      }, function (e) {
        var code = e && (e.code || e.name);
        if (code === 'AbortError' || code === 'annule' || code === 20) { fin(RIEN); return; }
        if (code === 'reseau' || code === 'hors-ligne') { fin(RIEN); if (heure() >= reprise) reprise = heure() + Math.min(8000, 1000 * Math.pow(2, coupures++)); return; }      // pas de réseau : personne n’insiste
        N.essais++; N.reprise = heure() + Math.min(60000, 2000 * Math.pow(2, N.essais));
        fin(code === 'absent' || !e.passe && (code === 'abime' || code === 'change') && N.essais > 2 ? REFUSEE : RIEN);      // e.passe : cela peut encore s’arranger
      });
    }
    function fermer(t) { if (t.photo && t.photo.close) t.photo.close(); t.photo = null; }

    /* ---- la place : s’en va la tuile oubliée depuis le plus longtemps, jamais une que l’on voit ni une dont une fille est là ---- */
    function rendre(N) {
      E.oter(N.n, N.i, N.j); mers(N, false);
      libres.push(N.k); N.k = -1; N.t = null; N.bornes = N.siennes = null;
      places.splice(places.indexOf(N), 1);
    }
    function sansFille(N) { return !N.filles || N.filles.every(function (c) { return !c || c.k < 0; }); }
    function liberer() {
      var i, N, pire = null;
      if (libres.length) return true;
      for (i = 0; i < places.length; i++) {
        N = places[i];
        if (N.tour < tour && N.vu < image - 1 && (!pire || N.tour < pire.tour || N.tour === pire.tour && N.rang > pire.rang) && sansFille(N)) pire = N;
      }
      if (pire) rendre(pire);
      return !!pire;
    }

    /* ---- les tuiles reçues partent à la carte graphique, l’une après l’autre (la plus utile d’abord, jamais avant sa mère) et par étapes, une par appel : aucune image
       ne porte tout le travail. Rend vrai s’il y avait à faire ---- */
    function envoyer() {
      var i, c, N = null, t;
      if (chantier) {
        N = chantier.N; t = N.recue;
        if (!o.poser(t, chantier.k, chantier.etape++)) return true;
        N.recue = null; N.k = chantier.k; N.t = t; chantier = null; N.arr = N.mere.k >= 0 && N.mere.vu >= image - 1 ? 0 : 1;
        places.push(N); mers(N, true); heriter(N); fermer(t); if (o.arrivee) o.arrivee(N);
        return true;
      }
      for (i = 0; i < envois.length; i++) {
        c = envois[i];
        if (c.tour < tour - 8) { envois.splice(i--, 1); fermer(c.recue); c.recue = null; continue; }             // on est déjà loin
        if ((c.mere.n === SOUCHE || c.mere.k >= 0) && (!N || c.rang < N.rang)) N = c;
      }
      if (!N || !liberer()) return false;
      envois.splice(envois.indexOf(N), 1); t = N.recue;
      E.poser(t);                                                                       // d’abord : la physique y retouche le relief au bord de la zone
      N.mini = t.mini; N.maxi = t.maxi; N.bornes = bornes(N, t); N.bas = Math.max(0, N.bornes[168]); N.haut = N.bornes[169];
      for (c = N.mere; c; c = c.mere) { c.bas = Math.min(c.bas, N.bas); c.haut = Math.max(c.haut, N.haut); }
      chantier = { N: N, k: libres.pop(), etape: 0 };
      return true;
    }

    /* ---- ce que l’on dessine : une liste de carreaux ----
       v, comme pour choisir, avec en plus : plans : ceux de la vue exacte. Remplit A.nb, pN (nœud ; k < 0 : pleine mer), pS (pas : 1, 2, 4 ou 8 mailles de la tuile), pI, pJ (coin, en mailles), pD (distance). */
    function montrer(v, dt) {
      var P = v.plans, X = v.X, Y = v.Y, Z = v.Z, i, n;
      image++; A.nb = 0; A.affichees = 0;
      A.q += borne(cible - A.q, -0.3 * dt, 0.15 * dt);
      for (n = 0; n <= SOUCHE + 1; n++) A.rayons[n] = Math.min(1e9, A.q * portee(n));
      for (i = 0; i < places.length; i++) if (places[i].arr < 1) places[i].arr = Math.min(1, places[i].arr + dt / 0.8);
      autour(v, function descendre(N) {
        var F = N.arr < 1 ? null : N.filles, fines = 0, k, c;                           // une tuile qui arrive finit d’abord de se fondre
        if (dansCreux(N.x0, N.z0, N.C, v.creux) || !visible(P, N.x0, N.z0, N.C, fond(N, N.bas), N.haut, v)) return;
        N.vu = image;
        if (F) for (k = 0; k < 4; k++) { c = F[k]; if (c && (c.e === 1 || c.k >= 0 && ecart(c, X, Y, Z) < A.rayons[N.n])) fines |= 1 << k; }
        if (!fines) { dessiner(N, 8, 0, 0); return; }
        for (k = 0; k < 4; k++) if (fines >> k & 1) descendre(F[k]); else dessiner(N, 4, (k & 1) * 64, (k >> 1) * 64);
      });
      function dessiner(N, s0, i0, j0) {
        var c = N.C / 128, mini = N.k < 0 ? 8 : N.t.points === 129 ? 1 : 2, b = N.bornes;
        A.affichees++;
        (function couper(s, i, j) {
          var l = 16 * s, k = (RANG_BORNES[s] + (j / l) * (8 / s) + i / l) * 2, x = N.x0 + i * c, z = N.z0 + j * c, L = l * c, a = b ? b[k] : 0, h = b ? b[k + 1] : 0, dx, dy, dz, d;
          if (dansCreux(x, z, L, v.creux) || !visible(P, x, z, L, fond(N, a), h, v)) return;
          dx = X < x ? x - X : X > x + L ? X - x - L : 0; dz = Z < z ? z - Z : Z > z + L ? Z - z - L : 0; dy = Y > h ? Y - h : Y < a ? a - Y : 0; d = Math.sqrt(dx * dx + dy * dy + dz * dz);
          if (s > mini && d < o.portee * (s / 2) * c / 32) { s /= 2; l /= 2; couper(s, i, j); couper(s, i + l, j); couper(s, i, j + l); couper(s, i + l, j + l); return; }
          n = A.nb; if (n < 1024) { A.pN[n] = N; A.pS[n] = s; A.pI[n] = i; A.pJ[n] = j; A.pD[n] = d; A.nb++; }
        })(s0, i0, j0);
      }
    }

    A.choisir = choisir; A.envoyer = envoyer; A.montrer = montrer;
    /* tout de suite en place, sans glisser : avant la première image, ou après un saut */
    A.caler = function () { A.q = cible; places.forEach(function (N) { N.arr = 1; }); };
    A.attente = function () { return manquantes; };
    /* attente : tuiles voulues et pas encore là ; coupures : échecs du réseau d’affilée, 0 dès qu’un fichier arrive */
    A.stats = function () { return { tuiles: places.length, affichees: A.affichees, attente: manquantes, enRoute: demandes.length, voulues: voulues, coupures: coupures, q: A.q }; };
    A.places = places;
    A.detruire = function () {
      var s;
      if (mort) return;
      mort = true;
      demandes.forEach(function (N) { if (N.arret) N.arret.abort(); });
      envois.forEach(function (N) { fermer(N.recue); N.recue = null; });
      if (chantier) { s = chantier.N; fermer(s.recue); s.recue = null; E.oter(s.n, s.i, s.j); chantier = null; }
      places.forEach(function (N) { E.oter(N.n, N.i, N.j); mers(N, false); N.t = null; });
      for (s in souches) mers(souches[s], false);
      places.length = envois.length = 0; souches = {}; A.nb = 0; A.pN.length = 0;
    };
    return A;
  }

  /* ================================================================== 2. la carte graphique : une couche par tuile dans cinq tableaux de textures
     relief (129 × 129 : altitude et niveau de l’eau), pentes (129 × 129), couches (eau, bâti, bois, champs), et la photo en deux morceaux : la clarté en
     512 × 512, la teinte en 256 × 256, qui pèsent ensemble trois fois moins que l’image d’origine. Rien ne s’alloue ni ne se rend en vol. */
  var PHOTO = 512, GRILLE = 129, CARTE = 128;
  var PASSE_V = '#version 300 es\nin vec2 p; out vec2 u; void main() { u = 0.5 + 0.5 * p; gl_Position = vec4(p, 0.0, 1.0); }';
  /* Un versant à l’ombre le jour de la photo n’y est éclairé que par le ciel : il est bleu et sombre. Le ciel du jeu le bleuirait une seconde fois, on le prendrait pour
     un lac : jour() lui rend sa clarté et ses tons de forêt, de roche ou de neige. À l’ombre, le bleu vaut 1,3 à 2 fois le rouge ; dans l’eau, plus de 6 fois ; la lavande
     est moins verte que rouge.
     Puis la racine carrée de la couleur (les ombres gardent leur finesse), en clarté et deux écarts de teinte */
  var PASSE_F = '#version 300 es\nprecision highp float; uniform sampler2D s; uniform float n; uniform float k; in vec2 u; out vec4 c;\n' +
    'vec3 jour(vec3 q) { float y = dot(q, vec3(0.3, 0.59, 0.11)), b = (q.b + 0.002) / (q.r + 0.002), o = smoothstep(1.08, 1.36, b) * (1.0 - smoothstep(3.0, 4.5, b)) * smoothstep(0.88, 1.04, q.b / (q.g + 0.001)) * smoothstep(0.98, 1.08, (q.g + 0.002) / (q.r + 0.002)); ' +
    'return mix(q, y * mix(2.1, 1.0, smoothstep(0.03, 0.5, y)) * mix(mix(vec3(0.90, 1.08, 0.64), vec3(1.08, 1.0, 0.86), smoothstep(0.03, 0.10, y)), vec3(0.99, 1.0, 1.03), smoothstep(0.14, 0.32, y)), 0.9 * o); }\n' +
    'void main() { vec3 r = sqrt(clamp(jour(textureLod(s, u, n).rgb), 0.0, 1.0)); float a = r.r - r.b, b = r.g - 0.5 * (r.r + r.b); c = k < 0.5 ? vec4(dot(r, vec3(0.25, 0.5, 0.25)), 0.0, 0.0, 1.0) : vec4(0.5 + a, 0.5 + b, 0.0, 1.0); }';

  function magasin(THREE, renderer, places, aniso) {
    var gl = renderer.getContext(), etat = renderer.state, T = gl.TEXTURE_2D_ARRAY, fini = false, octets = 0;
    var anisotropie = gl.getExtension('EXT_texture_filter_anisotropic');
    function pile(cote, interne, parPixel, niveaux, lisse) {
      var t = new THREE.DataArrayTexture(null, cote, cote, places), id = gl.createTexture(), p = renderer.properties.get(t), n, c;
      p.__webglTexture = id; p.__webglInit = true;
      etat.activeTexture(gl.TEXTURE0); etat.bindTexture(T, id);
      gl.texStorage3D(T, niveaux, interne, cote, cote, places);
      gl.texParameteri(T, gl.TEXTURE_MIN_FILTER, !lisse ? gl.NEAREST : niveaux > 1 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
      gl.texParameteri(T, gl.TEXTURE_MAG_FILTER, lisse ? gl.LINEAR : gl.NEAREST);
      gl.texParameteri(T, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(T, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (anisotropie && lisse && aniso > 1) gl.texParameterf(T, anisotropie.TEXTURE_MAX_ANISOTROPY_EXT, aniso);
      etat.unbindTexture();
      for (n = 0, c = cote; n < niveaux; n++, c >>= 1) octets += c * c * places * parPixel;
      return { t: t, id: id, niveaux: niveaux };
    }
    var relief = pile(GRILLE, gl.R32UI, 4, 1, false), pentes = pile(GRILLE, gl.RG8, 2, 7, true), couches = pile(CARTE, gl.RGBA8, 4, 8, true), clarte = pile(PHOTO, gl.R8, 1, 10, true), teinte = pile(PHOTO / 2, gl.RG8, 2, 9, true);

    /* passes de la photo */
    function nuanceur(genre, texte) { var s = gl.createShader(genre); gl.shaderSource(s, texte); gl.compileShader(s); return s; }
    var vs = nuanceur(gl.VERTEX_SHADER, PASSE_V), fs = nuanceur(gl.FRAGMENT_SHADER, PASSE_F), prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.bindAttribLocation(prog, 0, 'p'); gl.linkProgram(prog); gl.deleteShader(vs); gl.deleteShader(fs);
    var uS = gl.getUniformLocation(prog, 's'), uN = gl.getUniformLocation(prog, 'n'), uK = gl.getUniformLocation(prog, 'k');
    var avant = gl.getParameter(gl.VERTEX_ARRAY_BINDING), vao = gl.createVertexArray(), tampon = gl.createBuffer(), cadre = gl.createFramebuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, tampon); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.bindVertexArray(avant); gl.bindBuffer(gl.ARRAY_BUFFER, null);
    var image = null, coteImage = 0, vue = new THREE.Vector4();

    function lier(p) { etat.activeTexture(gl.TEXTURE0); etat.bindTexture(T, p.id); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); }
    /* un tableau de valeurs dans une couche ; niveau : réduction */
    function ecrire(p, couche, niveau, x, y, l, h, format, type, valeurs) { lier(p); gl.texSubImage3D(T, niveau, x, y, couche, l, h, 1, format, type, valeurs); etat.unbindTexture(); }

    /* la photo : envoyée telle quelle dans une texture de travail (avec ses réductions), puis convertie dans les deux piles, étage par étage */
    function photo(couche, im) {
      var c = im.width || PHOTO, n, k, p, l;
      if (!image || coteImage !== c) { if (image) image.dispose(); image = new THREE.Texture(); image.colorSpace = THREE.SRGBColorSpace; image.flipY = false; image.generateMipmaps = true; image.minFilter = THREE.LinearMipmapLinearFilter; coteImage = c; }
      image.image = im; image.needsUpdate = true; renderer.initTexture(image);
      var garde = gl.getParameter(gl.VERTEX_ARRAY_BINDING), decale = Math.round(Math.log(c / PHOTO) / Math.LN2);
      etat.disable(gl.BLEND); etat.disable(gl.CULL_FACE); etat.disable(gl.SCISSOR_TEST); etat.disable(gl.STENCIL_TEST); etat.buffers.depth.setTest(false); etat.buffers.color.setMask(true);
      etat.bindFramebuffer(gl.FRAMEBUFFER, cadre); etat.useProgram(prog); gl.bindVertexArray(vao);
      etat.activeTexture(gl.TEXTURE0); etat.bindTexture(gl.TEXTURE_2D, renderer.properties.get(image).__webglTexture); gl.uniform1i(uS, 0);
      for (k = 0; k < 2; k++) {
        p = k ? teinte : clarte; gl.uniform1f(uK, k);
        for (n = 0; n < p.niveaux; n++) {
          l = (k ? PHOTO / 2 : PHOTO) >> n; gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, p.id, n, couche);
          etat.viewport(vue.set(0, 0, l, l)); gl.uniform1f(uN, Math.max(0, n + k + decale)); gl.drawArrays(gl.TRIANGLES, 0, 3);
        }
      }
      gl.bindVertexArray(garde); etat.unbindTexture(); renderer.setRenderTarget(renderer.getRenderTarget());
      image.image = null;
    }
    return {
      relief: relief.t, pentes: pentes.t, couches: couches.t, clarte: clarte.t, teinte: teinte.t, photo: photo,
      ecrireRelief: function (k, v) { ecrire(relief, k, 0, 0, 0, GRILLE, GRILLE, gl.RED_INTEGER, gl.UNSIGNED_INT, v); },
      ecrirePentes: function (k, niveau, c, v) { ecrire(pentes, k, niveau, 0, 0, c, c, gl.RG, gl.UNSIGNED_BYTE, v); },
      ecrireCouches: function (k, niveau, c, v) { ecrire(couches, k, niveau, 0, 0, c, c, gl.RGBA, gl.UNSIGNED_BYTE, v); },
      /* three.js ne règle l’anisotropie que des textures à réductions : pour une pile qui n’en a pas, c’est ici, sinon le sol vu de biais scintille */
      etirer: function (t) { if (!anisotropie || aniso < 2) return; etat.activeTexture(gl.TEXTURE0); etat.bindTexture(T, renderer.properties.get(t).__webglTexture); gl.texParameterf(T, anisotropie.TEXTURE_MAX_ANISOTROPY_EXT, aniso); etat.unbindTexture(); },
      octets: function () { return octets + (image ? coteImage * coteImage * 5.34 : 0); },
      detruire: function () {
        if (fini) return; fini = true;
        [relief, pentes, couches, clarte, teinte].forEach(function (p) { gl.deleteTexture(p.id); renderer.properties.remove(p.t); });
        if (image) image.dispose(); image = null;
        gl.deleteProgram(prog); gl.deleteVertexArray(vao); gl.deleteBuffer(tampon); gl.deleteFramebuffer(cadre);
      }
    };
  }

  /* ---- ce qu’une tuile envoie, préparé en JavaScript ---- */
  var TRAVAIL = null;
  function atelier() {
    if (!TRAVAIL) TRAVAIL = { h: new Float32Array(GRILLE * GRILLE), e: new Float32Array(GRILLE * GRILLE), n: new Float32Array(GRILLE * GRILLE), d: new Uint8Array(GRILLE * GRILLE), r: new Uint32Array(GRILLE * GRILLE), g: new Float32Array(GRILLE * GRILLE * 2), p: new Uint8Array(GRILLE * GRILLE * 2), c: new Uint8Array(CARTE * CARTE * 4) };
    return TRAVAIL;
  }
  /* une pente dans un octet, précise près de zéro : le « pente » des nuanceurs */
  function coder(v) { return 128.5 + 127 * v / (Math.abs(v) + 0.25); }
  /* le relief en 129 × 129 : une tuile de 65 points est complétée le long de ses triangles (diagonale nord-ouest → sud-est), la surface reste la même */
  function etendre(h, p, s) {
    var i, j, k, a;
    if (p === GRILLE) return h;
    for (j = 0; j < p; j++) for (i = 0; i < p; i++) {
      k = 2 * j * GRILLE + 2 * i; a = h[j * p + i]; s[k] = a;
      if (i < p - 1) s[k + 1] = 0.5 * (a + h[j * p + i + 1]);
      if (j < p - 1) { s[k + GRILLE] = 0.5 * (a + h[(j + 1) * p + i]); if (i < p - 1) s[k + GRILLE + 1] = 0.5 * (a + h[(j + 1) * p + i + 1]); }
    }
    return s;
  }
  /*
   * Altitude (pas de 2,5 cm, de −500 à 6 053 m) et niveau de l’eau d’un lac ou d’un fleuve, compté depuis elle (pas de 25 cm ; 0 : la mer), dans un même entier :
   * l’eau se dessine à plat, à son niveau, là où le relief passe dessous, et pas là où il passe dessus. De loin, on ne dessine qu’un sommet sur deux, quatre ou huit : les deux bouts
   * d’une arête doivent parler de la même eau, sans quoi elle grimperait du rivage au sommet voisin. Son niveau vaut donc à huit sommets à la ronde. Plus loin d’elle, ou plus bas,
   * un sommet porte sa propre altitude : un ruisseau plus étroit que la maille suit le sol.
   */
  function serrer(h, lac, s) {
    var n = GRILLE, m = n * n, W = atelier(), N = W.n, D = W.d, eau = false, k, i, a, l;
    for (k = 0; k < m; k++) {
      l = lac ? lac[k] : NaN; D[k] = 9;
      if (l === l) { N[k] = l; D[k] = 0; eau = true; } else if (h[k] <= 0) { N[k] = 0; D[k] = 0; eau = true; }
    }
    function voisin(o) { if (D[o] + 1 < D[k]) { D[k] = D[o] + 1; N[k] = N[o]; } }
    if (eau) {
      for (k = 1; k < m; k++) if (D[k]) { i = k % n; if (i) voisin(k - 1); if (k >= n) { voisin(k - n); if (i) voisin(k - n - 1); if (i < n - 1) voisin(k - n + 1); } }
      for (k = m - 2; k >= 0; k--) if (D[k]) { i = k % n; if (i < n - 1) voisin(k + 1); if (k < m - n) { voisin(k + n); if (i) voisin(k + n - 1); if (i < n - 1) voisin(k + n + 1); } }
    }
    for (k = 0; k < m; k++) {
      a = Math.round((borne(h[k], -500, 6050) + 500) * 40); l = D[k] === 0 || D[k] < 9 && N[k] < h[k] ? N[k] : a / 40 - 500;
      s[k] = a * 16384 + (l ? borne(Math.round((l - a / 40 + 500 + 3600) * 4) + 1, 1, 16383) : 0);
    }
    return s;
  }

  /* ================================================================== 3. le tapis : le sol de près, dessiné d’avance
     Autour de l’avion, la photo (8 à 64 m par pixel) ne suffit plus. On fabrique alors le sol pour de bon — parcelles, sillons, haies, chemins, cimes, rues, toits,
     rochers, rues éclairées la nuit —, teinté par la photo et ancré au sol absolu, dans une pile de six carrés emboîtés, tous de même taille : 1, 2, 4, 8, 16
     et 32 m par point. Plus on est loin du sol, moins il en faut : les plus fins s’effacent et se reposent.
     Chaque étage est un damier qui se referme sur lui-même : quand l’avion avance, seules les cases qui entrent se dessinent, une ou deux par image ; l’affichage, lui,
     ne fait plus que lire une texture bien filtrée : net même en vue rasante, et sans fourmillement.
     Une case se fait en deux passes : « assembler » réunit les tuiles qui la touchent (et leurs bords, sans couture), « fabriquer » dessine le sol. */
  var MARGE = 384, PIECES = 9;

  var PLEIN_V = 'in vec3 position;\nvoid main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }';
  /* un nombre signé dans [0, 1], précis près de zéro, et qui s’interpole bien : m, là où la moitié de l’échelle est passée */
  var CODE = 'float code( const in float v, const in float m ) { return ( 128.0 + 127.0 * v / ( abs( v ) + m ) ) / 255.0; }\nfloat decode( const in float c, const in float m ) { float s = ( c * 255.0 - 128.0 ) / 127.0; return m * s / max( 1.0 - abs( s ), 0.01 ); }\nvec2 pente( const in vec2 c ) { return vec2( decode( c.x, 0.25 ), decode( c.y, 0.25 ) ); }\n';

  /* là où l’on a raccordé deux photos, la neige et la roche gardent des taches mauves, et le pied des parois des trous noirs : en montagne, rien n’est mauve, ni noir */
  var MAUVE = 'vec3 sansMauve( const in vec3 c, const in float k ) { float y = dot( c, vec3( 0.3, 0.59, 0.11 ) ); return mix( c, y * vec3( 1.02, 1.0, 0.97 ), k * smoothstep( 0.02, 0.14, ( 0.5 * ( c.r + c.b ) - c.g ) / ( y + 0.01 ) ) ) + k * max( 0.0, 0.045 - y ) * vec3( 0.95, 1.10, 0.70 ); }';

  /* l’altitude et le niveau de l’eau, dans la même texture que les sommets et par les mêmes triangles */
  var ALTITUDE = 'vec2 altitude( const in vec2 uv, const in float k ) { vec2 p = uv * 128.0; ivec3 i = ivec3( min( ivec2( p ), ivec2( 127 ) ), int( k + 0.5 ) ); p -= vec2( i.xy ); ' +
    'uvec3 v = uvec3( texelFetch( uRelief, i, 0 ).r, texelFetch( uRelief, i + ivec3( p.y < p.x ? 1 : 0, p.y < p.x ? 0 : 1, 0 ), 0 ).r, texelFetch( uRelief, i + ivec3( 1, 1, 0 ), 0 ).r ), l = v & 16383u; ' +
    'vec3 h = vec3( v >> 14 ) * 0.025 - 500.0, w = vec3( 1.0 - max( p.x, p.y ), abs( p.x - p.y ), min( p.x, p.y ) ); return vec2( dot( w, h ), dot( w, mix( vec3( 0.0 ), h + vec3( l ) * 0.25 - 3600.25, vec3( greaterThan( l, uvec3( 0u ) ) ) ) ) ); }';

  var ASSEMBLER = [
    'precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray; precision highp usampler2DArray;',
    'uniform sampler2DArray uClarte; uniform sampler2DArray uTeinte; uniform sampler2DArray uPentes; uniform sampler2DArray uCouches; uniform usampler2DArray uRelief;',
    'uniform vec4 uPieces[ ' + PIECES + ' ];',       // les plus fines d’abord : coin nord-ouest vu de celui de la région (m), côté, couche
    'uniform int uNb; uniform float uPas; uniform vec3 uMer; uniform vec2 uLocal;',      // uLocal : le coin de la région, en coordonnées locales
    'uniform sampler2D uAero; uniform vec4 uAeroR;',      // l’enceinte des aéroports (js/sim/decor-aeroports.js) : ni rues, ni champs
    'layout( location = 0 ) out vec4 o0; layout( location = 1 ) out vec4 o1; layout( location = 2 ) out vec4 o2;',
    CODE, MAUVE, ALTITUDE,
    /* la clarté agrandie sans flou ni marches (Catmull-Rom, cinq lectures) */
    'float clarte( const in vec2 uv, const in float k, const in float lod ) {',
    '  if ( lod > 0.0 ) return textureLod( uClarte, vec3( uv, k ), lod ).r;',
    '  vec2 p = uv * 512.0, c = floor( p - 0.5 ) + 0.5, f = p - c, w0 = f * ( - 0.5 + f * ( 1.0 - 0.5 * f ) ), w1 = 1.0 + f * f * ( - 2.5 + 1.5 * f ), w2 = f * ( 0.5 + f * ( 2.0 - 1.5 * f ) ), w3 = f * f * ( - 0.5 + 0.5 * f ), m = w1 + w2;',
    '  vec2 a = ( c - 1.0 ) / 512.0, b = ( c + w2 / m ) / 512.0, d = ( c + 2.0 ) / 512.0;',
    '  vec4 q = vec4( m.x * w0.y, w0.x * m.y, w3.x * m.y, m.x * w3.y ); float o = m.x * m.y;',
    '  float s = o * textureLod( uClarte, vec3( b, k ), 0.0 ).r + q.x * textureLod( uClarte, vec3( b.x, a.y, k ), 0.0 ).r + q.y * textureLod( uClarte, vec3( a.x, b.y, k ), 0.0 ).r + q.z * textureLod( uClarte, vec3( d.x, b.y, k ), 0.0 ).r + q.w * textureLod( uClarte, vec3( b.x, d.y, k ), 0.0 ).r;',
    '  return s / ( o + q.x + q.y + q.z + q.w );',
    '}',
    'float rampe( const in vec2 q, const in float l ) { vec2 r = clamp( q / l + 0.5, 0.0, 1.0 ); return r.x * r.y; }',
    'void main() {',
    '  vec2 q = gl_FragCoord.xy * uPas;',
    '  vec4 A = vec4( 0.0 ), B = vec4( 0.0 ), a = vec4( 0.0 ), b = vec4( 0.0 ); vec3 C = vec3( 0.0 ), c = vec3( 0.0 ); float r = 1.0, s = 0.0, cote = 0.0;',
    '  for ( int i = 0; i <= uNb; i ++ ) {',
    '    vec4 t = i < uNb ? uPieces[ i ] : vec4( 0.0 );',
    '    if ( t.z != cote ) {',                       // un étage est fini : il recouvre le suivant, plus grossier
    '      if ( s > 0.0 ) { float k = r / max( s, 1.0 ); A += a * k; B += b * k; C += c * k; r *= 1.0 - min( s, 1.0 ); }',
    '      a = b = vec4( 0.0 ); c = vec3( 0.0 ); s = 0.0; cote = t.z;',
    '    }',
    '    if ( i == uNb || r < 0.005 ) break;',
    /* d’une tuile à sa voisine, on passe en quatre pixels : le raccord ne se voit pas */
    '    float pas = t.z / 512.0, w = rampe( q - t.xy, pas * 4.0 ) * rampe( t.xy + t.z - q, pas * 4.0 ), lod = log2( uPas / pas ); if ( w <= 0.0 ) continue;',
    '    vec2 uv = ( q - t.xy ) / t.z, h = altitude( uv, t.w );',
    '    vec4 v = textureLod( uCouches, vec3( uv, t.w ), max( lod - 2.0, 0.0 ) ); v.r = ( v.r * 255.0 / 8.0 - 16.0 ) * pas; if ( v.r > 14.9 * pas ) v.r = 1000.0;',
    '    c += w * vec3( pente( textureLod( uPentes, vec3( uv * 128.0 / 129.0 + 0.5 / 129.0, t.w ), max( lod - 2.0, 0.0 ) ).rg ), h.x );',
    /* la carte de l’eau déborde sur la berge, que la maille adoucit : au-dessus du niveau de l’eau, c’est de la terre, de la couleur de la rive toute proche */
    '    float sec = min( 5.0 * ( h.x - h.y - 0.6 ) - 0.6 * pas, 12.0 );',
    '    if ( sec > max( v.r, 0.0 ) ) {',
    '      vec2 e = vec2( 1.0 / 128.0, 0.0 ), g = vec2( textureLod( uCouches, vec3( uv + e, t.w ), 0.0 ).r - textureLod( uCouches, vec3( uv - e, t.w ), 0.0 ).r, textureLod( uCouches, vec3( uv + e.yx, t.w ), 0.0 ).r - textureLod( uCouches, vec3( uv - e.yx, t.w ), 0.0 ).r );',
    '      uv += g / max( length( g ), 0.02 ) * ( 2.5 * pas - v.r ) / t.z; v.r = sec;',
    '    }',
    /* au bord d’un lac ou d’un fleuve, la photo mêle à l’eau les galets de la rive et le tablier des ponts : la couleur se prend dans l’eau la plus large des alentours. La mer garde ses hauts-fonds, mais n’est
       jamais plus rousse qu’au large : autour d’un îlot, la photo, trop grosse, étale un halo brun. Et là où, en pleine eau, elle montre un rocher trop petit pour la carte de l’eau, il y a un îlot,
       sauf si la carte connaît une terre tout près : c’en est la plage. Un trait clair entre deux eaux sombres, lui, n’est pas une plage mais une digue ou une jetée : elle reste, même près des quais */
    '    float bord = v.r < 0.0 ? smoothstep( - 14.0, - 10.0, v.r / pas ) : 0.0, rive = v.r < 0.0 && abs( h.y ) > 0.05 ? smoothstep( - 8.0, - 4.0, v.r / pas ) : 0.0;',
    '    h = textureLod( uTeinte, vec3( uv, t.w ), max( lod - 1.0, 0.0 ) ).rg; float y = clarte( uv, t.w, max( lod, 0.0 ) );',
    '    if ( bord > 0.0 ) {',
    '      vec4 m = vec4( 0.0 ); float large = 0.0, terre = 0.0;',
    '      for ( int j = 0; j < 12; j ++ ) {',
    '        float f = float( j ), n = f * 2.4; vec3 u = vec3( uv + 7.0 / 512.0 * sqrt( ( f + 0.5 ) / 12.0 ) * vec2( cos( n ), sin( n ) ), t.w );',
    '        n = 16.0 - textureLod( uCouches, u, 0.0 ).r * 255.0 / 8.0; terre = max( terre, - n ); n = max( n, 0.0 ); large = max( large, n ); m += ( n * n * n + 1e-4 ) * vec4( textureLod( uTeinte, u, max( lod - 1.0, 0.0 ) ).rg, textureLod( uClarte, u, max( lod, 0.0 ) ).r, 1.0 );',
    '      }',
    '      m /= m.w; float roc = bord * ( 1.0 - smoothstep( 0.0, 0.7, terre ) ) * smoothstep( 0.10, 0.22, y - m.z ) * smoothstep( 0.06, 0.14, h.x - m.x ) * smoothstep( 4.0, 6.5, large ), trait = 0.0;',
    '      if ( rive < 1.0 && y - m.z > 0.05 ) {',
    '        for ( int j = 0; j < 4; j ++ ) { float n = float( j ) * 0.7854; vec2 u = 3.0 / 512.0 * vec2( cos( n ), sin( n ) ); trait = max( trait, y - max( clarte( uv + u, t.w, max( lod, 0.0 ) ), clarte( uv - u, t.w, max( lod, 0.0 ) ) ) ); }',
    '        roc = max( roc, bord * ( 1.0 - rive ) * smoothstep( 0.05, 0.12, y - m.z ) * smoothstep( 0.03, 0.09, h.x - m.x ) * smoothstep( 0.03, 0.08, trait ) * smoothstep( 0.5, 2.0, large ) );',
    '      }',
    '      if ( roc > 0.3 ) { v.r = max( v.r, ( roc - 0.5 ) * 4.0 * pas ); rive *= 1.0 - roc; }',
    '      large = max( rive, bord * smoothstep( 0.0, 0.05, h.x - m.x ) * ( 1.0 - roc ) ); h = mix( h, m.xy, large ); y = mix( y, m.z, large );',
    '    }',
    '    h -= 128.0 / 255.0; y -= 0.5 * h.y;',
    '    a += w * vec4( max( vec3( y + 0.5 * h.x, y + h.y, y - 0.5 * h.x ), 0.0 ), log2( pas / 8.0 ) / 8.0 ); b += w * v; s += w;',
    '  }',
    '  float v = smoothstep( 0.7, 1.0, r ), k = ( 1.0 - v ) / max( 1.0 - r, 0.001 );',      // pas de tuile du tout : la pleine mer
    '  A = A * k + v * vec4( sqrt( uMer ), 0.625 ); B *= k; B.r -= v * 1000.0; C *= k;',
    '  if ( C.z > 1500.0 ) A.rgb = sqrt( sansMauve( A.rgb * A.rgb, smoothstep( 1500.0, 2100.0, C.z ) ) );',
    '  o0 = A; o1 = vec4( code( B.r, 48.0 ), B.gba ); o2 = vec4( code( C.x, 0.25 ), code( C.y, 0.25 ), uAeroR.w > 0.0 ? textureLod( uAero, ( uLocal + q - uAeroR.xy ) * uAeroR.z, 0.0 ).r : 0.0, C.z / 5100.0 );',
    '}'
  ].join('\n');

  /* ce que partagent « fabriquer » et « accompagner » : la région assemblée, un bruit ancré au sol, le trait de côte */
  var REGION = [
    'precision highp float; precision highp int; precision highp sampler2D;',
    'uniform sampler2D uPhoto; uniform sampler2D uCouches; uniform sampler2D uPentes;',      // la région assemblée
    'uniform sampler2D uHasard;',                   // 256 × 256 tirages indépendants
    'uniform vec4 uRegion;',                        // coin local, 1 / côté de la texture, dernière place remplie
    'uniform vec4 uCase;',                          // coin local de la case, mètres par point, 1 la nuit
    'uniform vec2 uCoin;',                          // coin de la case dans son étage, en points
    'out vec4 sortie;',
    CODE,
    '/*RUES*/',
    'vec2 dans( const in vec2 p ) { return clamp( ( p - uRegion.xy ) * uRegion.z, 0.002, uRegion.w ); }',
    /* quatre bruits d’un coup, ancrés au sol absolu, par mailles de 2^e mètres */
    'vec4 grain( const in vec2 p, const in int e ) {',
    '  vec2 g = p * exp2( - float( e ) ), k = floor( g ), f = g - k; f = f * f * ( 3.0 - 2.0 * f );',
    '  return textureLod( uHasard, ( vec2( ( ivec2( k ) + ( uRues << ( 9 - e ) ) + e * 37 ) & 255 ) + f + 0.5 ) / 256.0, 0.0 );',
    '}',
    'float rive( const in vec2 p ) { return decode( textureLod( uCouches, dans( p ), 0.0 ).r, 48.0 ); }',
    /* le trait de côte, connu à un point de photo près : un peu dentelé, il paraît vrai ; tau : côté d’un point de photo.
       Un fleuve plus étroit qu’une case de la carte de l’eau s’y perd : il n’y reste qu’un creux en V, sans toucher zéro. On le recoud : là où la distance remonte des deux
       côtés mais reste basse devant et derrière, l’axe est au milieu ; la photo, où le fleuve est une bande sombre, en donne la largeur */
    'float gris( const in vec2 p ) { return dot( textureLod( uPhoto, dans( p ), 0.0 ).rgb, vec3( 0.25, 0.5, 0.25 ) ); }',
    'float gF;',                                    // 1 : dans un fleuve
    'float cote( in float d, const in vec2 p, const in float tau, const in float raide ) {',
    '  gF = 0.0; float l = max( 60.0, 3.4 * tau );',
    '  if ( abs( d - 0.25 * l ) < 0.75 * l && raide < 0.2 && tau < 90.0 ) {',
    '    float m[ 8 ], e[ 8 ], a[ 8 ], v = - 1e4, x = 0.0, b = 0.0, w = max( 9.0, 1.1 * tau );',
    '    for ( int i = 0; i < 8; i ++ ) { float t = float( i ) * 0.3926991; vec2 o = vec2( cos( t ), sin( t ) ) * l; float f = rive( p + o ), g = rive( p - o ); m[ i ] = 0.5 * ( f + g ); e[ i ] = 0.5 * abs( f - g ); a[ i ] = max( f, g ); }',
    '    for ( int i = 0; i < 8; i ++ ) if ( m[ i ] > v ) { v = m[ i ]; x = e[ i ]; b = a[ ( i + 4 ) & 7 ]; }',
    '    float k = smoothstep( 0.12, 0.30, ( v - d ) / l ) * ( 1.0 - smoothstep( 0.5, 0.8, b / l ) );',
    '    if ( tau > 12.0 && k > 0.1 && x < 4.0 * w ) {',
    '      float y = 0.6 * gris( p ), c = - 1.0, h = 1.0;',
    '      for ( int i = 0; i < 4; i ++ ) { float t = float( i ) * 0.7853982 + 0.2; vec2 o = vec2( cos( t ), sin( t ) ) * tau; y += 0.05 * ( gris( p + 0.5 * o ) + gris( p - 0.5 * o ) ); float g = 0.5 * ( gris( p + 2.6 * o ) + gris( p - 2.6 * o ) ); c = max( c, g ); h = min( h, g ); }',
    '      gF = k * smoothstep( 0.05, 0.13, c - y - 1.4 * max( h - y, 0.0 ) ) * ( 1.0 - smoothstep( 0.36, 0.46, y ) );',
    '    }',
    '    k *= 1.0 - smoothstep( 2.0, 3.0, x / w ); float q = mix( d, min( d, x - w ), k ); if ( gF > 0.0 ) q = min( q, tau * ( 0.7 - 2.2 * gF ) );',
    '    gF = max( gF, k * smoothstep( - 0.1, 0.1, d / l ) ); d = q;',
    '  }',
    '  return abs( d ) > 200.0 ? d : d + ( grain( p, 4 ).x - 0.5 ) * min( 12.0, tau * 0.2 ) + ( grain( p, 5 ).x - 0.5 ) * min( 22.0, tau * 0.36 );',
    '}'
  ].join('\n');

  /* le repère des villes et des champs est celui du plan des rues (js/sim/decor-quartiers.js) : maisons, rues et parcelles s’accordent */
  var FABRIQUER = [
    REGION,
    'uniform vec3 uSoleil;',
    'uniform vec4 uPlaces[ 4 ];',                   // les monuments des villes : centre, rayon de l’esplanade (0 : aucun)
    'uniform vec3 uToits[ 6 ];',                    // trois teintes de maisons, trois de cœurs de ville
    'float pas;',                                   // côté d’un échantillon, m
    'float clair( const in vec3 c ) { return dot( c, vec3( 0.3, 0.59, 0.11 ) ); }',
    'vec3 photo( const in vec2 p ) { vec3 c = textureLod( uPhoto, dans( p ), 0.0 ).rgb; return c * c; }',
    /* part d’un point couverte par une bande de demi-largeur w dont l’axe passe à d */
    'float bande( const in float d, const in float w ) { return clamp( ( min( abs( d ) + 0.5 * pas, w ) - max( abs( d ) - 0.5 * pas, - w ) ) / pas, 0.0, 1.0 ); }',
    'float seuil( const in float a, const in float v, const in float l ) { return clamp( ( v - a ) / l + 0.5, 0.0, 1.0 ); }',
    'vec4 octets( const in uint h ) { return vec4( h & 255u, ( h >> 8 ) & 255u, ( h >> 16 ) & 255u, h >> 24 ) / 255.0; }',
    /* couronnes d’arbres, une par maille de 2^e mètres : hauteur (0 : entre les arbres), hasard de l’arbre, côté du soleil (− 1 à 1) */
    'vec3 cimes( const in vec2 p, const in int e, const in float gros ) {',
    '  vec2 g = p * exp2( - float( e ) ), k = floor( g ); vec3 r = vec3( 0.0 ); ivec2 c = ivec2( k ) + ( uRues << ( 9 - e ) ); g -= k;',
    '  for ( int j = - 1; j < 2; j ++ ) for ( int i = - 1; i < 2; i ++ ) {',
    '    vec4 a = texelFetch( uHasard, ( c + ivec2( i, j ) ) & 255, 0 ); vec2 o = vec2( i, j ) + a.xy - g; float t = gros * ( 0.52 + 0.48 * a.z ), v = 1.0 - dot( o, o ) / ( t * t );',
    '    if ( v > 0.0 ) { v = sqrt( v ) * ( 0.58 + 0.42 * a.z ); if ( v > r.x ) r = vec3( v, a.w, - dot( o, uSoleil.xz ) / t ); }',
    '  }',
    '  return r;',
    '}',
    /* place d’un point dans le plan : quartier, repère tourné du quartier, distance à la route qui le borde */
    'ivec2 gQ; vec2 gT, gE, gC;',
    'void repere( const in vec2 p ) {',
    '  vec2 g = p / 512.0, k = floor( g ), f = g - k; ivec2 c = ivec2( k ) + uRues;',
    '  g = ( p + 420.0 * qPli( ( c >> 3 ) + 5000, ( vec2( c & 7 ) + f ) * 0.125 ) + 38.0 * qPli( c, f ) ) / 512.0; k = floor( g ); f = g - k; c = ivec2( k ) + uRues;',
    '  gQ = c >> 2; gE = ( vec2( c & 3 ) + f - 2.0 ) * 512.0; float a = float( qMele( gQ + 9000 ) & 255u ) / 256.0; gC = vec2( 1.0 - a * a, 2.0 * a ) / ( 1.0 + a * a );',
    '  gT = vec2( gE.x * gC.x + gE.y * gC.y, gE.y * gC.x - gE.x * gC.y );',
    '}',
    'vec2 deTourne( const in vec2 v ) { return vec2( v.x * gC.x - v.y * gC.y, v.x * gC.y + v.y * gC.x ); }',
    /* une parcelle : le quartier se coupe en deux, puis chaque moitié, et ainsi de suite, jamais au même endroit */
    'vec4 gP; uint gH, gB; float gD, gL;',          // son rectangle dans le repère tourné, son hasard ; la limite la plus proche : son hasard, sa distance, la place le long d’elle
    'void parcelle( const in float but, const in float lanieres ) {',
    '  vec2 a = vec2( - 1500.0 ), b = vec2( 1500.0 ); gH = qMele( gQ + 40000 ); gD = 1e4; gB = 0u; gL = 0.0;',
    '  for ( int n = 0; n < 11; n ++ ) {',
    '    vec2 c = b - a; vec4 h = octets( gH );',
    '    bool x = c.x * ( 0.75 + 0.5 * h.x ) * lanieres > c.y; float l = x ? c.x : c.y; if ( l * ( x ? lanieres : 1.0 ) < but * ( 1.15 + 0.8 * h.w ) ) break;',
    '    float s = ( x ? a.x : a.y ) + l * ( 0.36 + 0.28 * h.y ), v = ( x ? gT.x : gT.y ) - s;',
    '    if ( abs( v ) < gD ) { gD = abs( v ); gB = gH; gL = x ? gT.y : gT.x; }',
    '    if ( x ) { if ( v > 0.0 ) a.x = s; else b.x = s; } else if ( v > 0.0 ) a.y = s; else b.y = s;',
    '    gH = qMele( ivec2( int( gH & 0xffffffu ), v > 0.0 ? 11 + n : 71 + n ) );',
    '  }',
    '  gP = vec4( a, b );',
    '}',
    /* la rue la plus proche, celle du plan de decor-quartiers.js : distance à l’axe, demi-largeur, rang (0 ruelle … 3 route), place le long de la rue */
    'float entre( const in float u, const in float n, const in float k, out float i ) { float w = u * ( 1.0 + k * ( 1.0 - u ) ) * n; i = min( n - 1.0, floor( w ) ); w -= i; return min( i > 0.0 ? w : 1e4, i < n - 1.0 ? 1.0 - w : 1e4 ) * 512.0 / n / ( 1.0 + k * ( 1.0 - 2.0 * u ) ); }',
    'uint gI;',                                     // le hasard de l’îlot, celui de ses maisons
    'vec4 rue( const in float fin ) {',             // fin : 1 toutes les rues, 0 les avenues et les routes seulement
    '  vec2 m = floor( gT / 512.0 ), t = gT - m * 512.0, v = min( t, 512.0 - t ); bool e = abs( gE.x ) > abs( gE.y );',
    '  vec4 r = vec4( 1024.0 - max( abs( gE.x ), abs( gE.y ) ), 6.5, 3.0, e ? gE.y : gE.x ); float s = min( v.x, v.y ), i;',
    '  if ( s - 6.0 < r.x - r.y ) r = vec4( s, 6.0, 2.0, v.x < v.y ? t.y : t.x );',
    '  gI = 0u; if ( fin < 0.5 ) return r;',
    '  uint b = qMele( gQ * 8 + ivec2( m ) + 20004 ); if ( ( b & 1u ) == 1u ) t = t.yx;',
    '  s = entre( t.y / 512.0, 5.0 + float( ( b >> 1 ) & 3u ), float( ( b >> 3 ) & 31u ) / 51.6667 - 0.3, i );',
    '  if ( s - 3.5 < r.x - r.y ) r = vec4( s, 3.5, 1.0, t.x );',
    '  b = qMele( ivec2( int( b & 65535u ), int( i ) + 7 ) );',
    '  s = entre( t.x / 512.0, 3.0 + float( b % 3u ), float( ( b >> 8 ) & 31u ) / 51.6667 - 0.3, i ); gI = qMele( ivec2( int( b & 65535u ), int( i ) + 3 ) );',
    '  if ( s - 3.0 < r.x - r.y ) r = vec4( s, 3.0, 0.0, t.y );',
    '  return r;',
    '}',
    /* ce qui pousse dans une parcelle : maïs et betteraves, herbe et blé vert, paille et chaumes, terre nue ; a : la part de vert */
    'vec3 culture( const in vec4 h, const in float a ) {',
    '  return h.x < a * 0.35 ? vec3( 0.045, 0.080, 0.026 ) : h.x < a ? mix( vec3( 0.080, 0.125, 0.040 ), vec3( 0.120, 0.150, 0.060 ), h.y ) : h.x < 0.5 + 0.5 * a ? mix( vec3( 0.36, 0.28, 0.155 ), vec3( 0.28, 0.235, 0.15 ), h.y ) : mix( vec3( 0.20, 0.145, 0.098 ), vec3( 0.26, 0.205, 0.15 ), h.y );',
    '}',

    /* le sol en un point : couleur, puis lumière (sous 0,5 : à l’ombre ; au-dessus : le quart d’une lampe) */
    'vec4 sol( const in vec2 p ) {',
    '  vec4 ph = textureLod( uPhoto, dans( p ), 0.0 ), co = textureLod( uCouches, dans( p ), 0.0 ), pn = textureLod( uPentes, dans( p ), 0.0 );',
    '  vec3 c0 = ph.rgb * ph.rgb; float d = decode( co.r, 48.0 ), tau = 8.0 * exp2( ph.a * 8.0 ), flou = smoothstep( 10.0, 44.0, tau ), aero = 1.0 - pn.z, place = 0.0;',
    '  for ( int i = 0; i < 4; i ++ ) if ( uPlaces[ i ].z > 0.0 ) place = max( place, 1.0 - length( p - uPlaces[ i ].xy ) / uPlaces[ i ].z );',      // 1 au pied du monument, 0 au bord
    '  float seul = smoothstep( 0.0, 0.06, place ), libre = seul * smoothstep( 0.10, 0.25, co.g ); aero *= 1.0 - libre;',      // seul : au pied d’un monument, ni maison ni rue ; libre : en ville, une esplanade
    '  vec4 n5 = grain( p, 5 ), n4 = grain( p, 4 ); float alt = pn.w * 5100.0;',
    /* 0. le rivage : la photo mêle la terre et l’eau ; chacune reprend sa couleur, loin du bord */
    '  vec2 pt = pente( pn.xy ); float raide = length( pt ), d0 = d; vec3 greve = c0; d = cote( d, p, tau, raide ); d0 = clamp( ( d0 - d ) / tau, 0.0, 1.0 );',
    '  if ( d < 100.0 && d > - 220.0 && d0 < 1.0 ) {',
    '    vec2 g = vec2( rive( p + vec2( 24.0, 0.0 ) ) - rive( p - vec2( 24.0, 0.0 ) ), rive( p + vec2( 0.0, 24.0 ) ) - rive( p - vec2( 0.0, 24.0 ) ) ); g /= length( g ) + 0.5;',
    '    greve = photo( p + g * ( 1.0 - d0 ) * ( d > 0.0 ? max( 0.0, 1.4 * tau - d ) : - max( 0.0, 1.4 * tau + d ) ) );',
    '  }',
    '  if ( d < - 2.0 - pas ) return vec4( mix( greve, vec3( 0.045, 0.062, 0.050 ), 0.8 * gF ), 0.5 );',
    '  c0 = mix( c0, greve, 1.0 - smoothstep( tau, 1.5 * tau, d ) );',

    '  float bati = co.g * aero, bois = co.b, champs = co.a * aero, sauvage = ( 1.0 - champs ) * ( 1.0 - bati ) * aero;',
    '  vec3 bas = c0, haut = c0, moy = c0; float y0 = clair( c0 ), yb = y0, yh = y0, ray = max( 13.0, 0.8 * tau ) * ( 1.0 + 0.9 * sauvage * ( 1.0 - bois ) ), garde = smoothstep( 0.0, 1.0, d / ( 2.0 * ray ) );',
    '  for ( int i = 0; i < 6; i ++ ) { float a = float( i ) * 1.0471976 + 0.4; vec3 q = mix( c0, photo( p + vec2( cos( a ), sin( a ) ) * ray ), garde ); float y = clair( q ); moy += q; if ( y < yb ) { yb = y; bas = q; } if ( y > yh ) { yh = y; haut = q; } }',
    '  moy /= 7.0;',
    '  float ym = clair( moy );',
    '  vec4 n3 = grain( p, 3 ), n6 = grain( p, 6 ), n2 = vec4( 0.5 ), n1 = vec4( 0.5 ); if ( pas < 6.0 ) n2 = grain( p, 2 ); if ( pas < 3.0 ) n1 = grain( p, 1 );',
    '  float ombre = 0.0, lampe = 0.0, vert = clamp( ( c0.g - 0.5 * ( c0.r + c0.b ) ) / ( y0 + 0.02 ) * 4.0, 0.0, 1.0 );',
    '  vec2 so = uSoleil.xz / max( uSoleil.y, 0.35 ); float neige = max( smoothstep( 0.30, 0.50, y0 ), smoothstep( 1.25, 1.7, c0.b / ( c0.r + 0.01 ) ) * smoothstep( 0.05, 0.12, y0 ) ) * ( 1.0 - vert );',

    /* 1. la photo agrandie a des bords flous : chaque point rejoint le clair ou le sombre d’à côté. Franc entre deux champs ; en pleine nature, le hasard décide,
       et les buissons se séparent de la terre, la neige de la roche */
    '  float t = smoothstep( 0.26, 0.74, n6.x * 0.18 * flou + n5.y * ( 0.44 - 0.18 * flou ) + n4.y * 0.24 + n3.x * 0.18 + n2.y * 0.14 ), f = clamp( ( y0 - yb ) / ( yh - yb + 1e-3 ), 0.0, 1.0 );',
    '  vec3 c = mix( c0, mix( bas, haut, seuil( mix( 0.5, t, 0.2 + 0.8 * sauvage ), f, 0.24 - 0.10 * sauvage ) ), 0.75 + 0.15 * sauvage );',
    '  c *= 1.0 + ( ( n3.y - 0.5 ) * 0.16 + ( n2.x - 0.5 ) * 0.18 + ( n1.x - 0.5 ) * 0.18 ) * ( 0.5 + 0.5 * sauvage );',
    '  float nature = sauvage * ( 1.0 - neige );',      // herbe rase, plus verte ou plus sèche par plaques, et mouchetée
    '  c *= mix( vec3( 1.0 ), mix( vec3( 0.89, 1.03, 0.98 ), vec3( 1.13, 0.99, 1.02 ), 0.5 * ( n5.z + n4.z ) ) * ( 1.0 + ( n4.x - 0.5 ) * 0.34 + ( n2.z - 0.5 ) * 0.26 + ( n1.z - 0.5 ) * 0.22 ), nature );',

    /* 2. les champs : la photo ne montre plus que leur mélange ; on redonne à chacun sa culture, à moyenne égale */
    '  repere( p );',
    '  float masque = seuil( 0.45, bois + ( n5.z - 0.5 ) * 0.22 + ( n4.z - 0.5 ) * 0.14 + clamp( ( ym - y0 ) / ( ym + 0.01 ), - 0.4, 0.4 ) * 1.1 * smoothstep( 0.02, 0.2, bois ), 0.05 + pas * 0.004 ) * aero;',
    '  float cult = smoothstep( 0.22, 0.62, champs ) * ( 1.0 - masque ) * ( 1.0 - smoothstep( 0.25, 0.5, raide ) );',
    '  if ( cult > 0.0 ) {',
    '    float region = qNoeud( ( gQ >> 3 ) + 60000 ).x * 0.5 + 0.5; vec4 hq = octets( qMele( gQ + 50000 ) );',
    '    parcelle( mix( 90.0, 300.0, region * region ) * ( 0.75 + 0.5 * hq.x ), hq.y < 0.14 ? 3.0 : 1.0 );',
    '    vec4 h = octets( gH ), b = octets( gB ); vec2 l = gP.zw - gP.xy, m = deTourne( 0.5 * ( gP.xy + gP.zw ) - gT ), g = gT - gP.xy; m *= min( 1.0, 220.0 / ( length( m ) + 1.0 ) );',
    '    bool x = l.x > l.y; vec2 a = deTourne( x ? vec2( l.x * 0.22, 0.0 ) : vec2( 0.0, l.y * 0.22 ) );',
    '    vec3 q = ( photo( p + m ) + photo( p + m + a ) + photo( p + m - a ) ) / 3.0; float y = clair( q ), rv = q.g / ( q.r + 0.004 ), pv = clamp( ( 0.275 * rv - 0.21625 ) / max( 0.1942 * rv - 0.09885, 0.02 ), 0.06, 0.94 );',
    '    vec3 e0 = mix( vec3( 0.275, 0.21625, 0.13825 ), vec3( 0.0808, 0.1174, 0.0416 ), pv );',
    '    vec3 qm = q; q = max( q + ( culture( h, pv ) - e0 ) * min( y / clair( e0 ), 1.7 ) * mix( 0.30, 0.72, smoothstep( 20.0, 60.0, tau ) ), q * 0.35 );',
    '    float e = x ? g.x : g.y, u = x ? g.y : g.x, le = x ? l.x : l.y; if ( min( e, le - e ) < 13.0 ) { float w = e; e = u; u = w; }',      // les tournières, au bout du champ
    '    float raies = bande( abs( fract( u / 24.0 ) - 0.5 ) * 24.0 - 1.0, 0.45 ) * 0.22 * step( 0.35, h.z );',
    '    float andains = sin( u * 6.2831853 / ( 9.0 + 6.0 * h.w ) ) * 0.045 * step( h.z, 0.6 ) * clamp( 6.0 / pas - 1.0, 0.0, 1.0 );',
    '    float grains = 1.0 - raies + andains + ( n6.y - 0.5 ) * 0.16 + ( n5.w - 0.5 ) * 0.12 + ( n2.y - 0.5 ) * 0.10 + ( n1.y - 0.5 ) * 0.10; q *= grains;',
    /* la limite : talus herbu, chemin de terre ou haie */
    '    q = mix( q, q * vec3( 0.80, 0.90, 0.72 ), bande( gD, 1.6 ) * 0.8 );',
    '    if ( b.x > 0.80 ) q = mix( q, vec3( 0.30, 0.25, 0.18 ) * ( 0.55 + 1.3 * y ), bande( gD, 1.8 ) * 0.8 );',
    /* une photo fine montre déjà les vrais champs : on n’y ajoute que les raies, les sillons, de menues limites, et un ton plus uni par parcelle */
    '    float net = smoothstep( 14.0, 40.0, tau ); c = mix( c, mix( mix( c, qm, 0.5 ) * grains * ( 1.0 + ( h.y - 0.5 ) * 0.26 ) * ( 1.0 - 0.20 * bande( gD, 1.6 ) ), q, net ), cult );',
    '    float haie = step( b.x, clamp( bois * 2.4 - 0.04, 0.0, 0.72 ) ) * cult * flou;',
    '    if ( haie > 0.0 ) {',
    '      vec4 a = grain( vec2( gL, float( gB & 4095u ) * 8.0 ), 3 ), e = grain( vec2( gL, float( gB & 4095u ) * 32.0 ), 5 ); float w = ( 1.2 + 1.5 * b.y + 2.6 * a.x * a.x ) * smoothstep( 0.20, 0.34, e.x + 0.35 * b.z );',
    '      float cov = bande( gD, w ) * haie; c = mix( c, mix( vec3( 0.030, 0.045, 0.018 ), bas * 0.5, 0.5 ) * ( 0.65 + 0.9 * a.y ), cov * 0.9 );',
    '      ombre = max( ombre, ( 1.0 - cov ) * bande( gD - w * 0.7, w * 1.3 * length( so ) ) * 0.32 * haie * step( 0.5, w ) );',
    '    }',
    '  }',

    /* 3. les arbres : en forêt fermée, une lisière franche et des cimes éclairées d’un côté ; sur un sol clair ou ailleurs, des arbres et des buissons épars */
    '  vec3 ar = vec3( 0.0 ), br = ar; float net = clamp( 1.6 - pas * 0.28, 0.0, 1.0 ), clos = masque * ( 1.0 - net * smoothstep( 0.08, 0.17, ym ) ), epars = net * max( sauvage * ( 1.0 - masque ), masque - clos );',
    '  if ( clos * net + epars > 0.05 ) { vec2 e = ( n2.zw - 0.5 ) * 2.4 + ( n1.zw - 0.5 ) * 1.2; ar = cimes( p + e, 3, 0.92 ); br = cimes( p + e + uSoleil.xz * 2.6, 3, 0.92 ); }',
    '  if ( epars > 0.05 ) {',
    '    float maquis = 1.0 - smoothstep( 1600.0, 2200.0, alt );',      // rien ne pousse en haute montagne
    '    float dens = clamp( max( bois - 0.08, 0.0 ) * 1.2 + 0.55 * vert * ( 1.0 - vert ) * n6.w, 0.55 * masque, 0.55 ) * maquis, a = step( ar.y + 0.004, dens ) * smoothstep( 0.35, 0.60, ar.x ), b = step( br.y + 0.004, dens ) * smoothstep( 0.35, 0.60, br.x );',
    '    c = mix( c, c * vec3( 0.52, 0.62, 0.42 ) * ( 1.0 + 0.30 * ar.z ), a * epars * 0.85 ); ombre = max( ombre, 0.55 * epars * b * ( 1.0 - a ) );',
    '    dens = 1.0 - 0.70 * ( 1.0 - maquis ) * nature * smoothstep( 0.46, 0.80, n5.w * 0.6 + n6.y * 0.4 ); a = step( dens, ar.y - 0.004 ) * smoothstep( 0.80, 0.90, ar.x ) * epars; b = step( dens, br.y - 0.004 ) * smoothstep( 0.80, 0.90, br.x ) * epars;',      // des blocs tombés des parois
    '    c = mix( c, vec3( 0.23, 0.225, 0.21 ) * ( 0.75 + 0.5 * ar.z + 0.9 * y0 ), 0.85 * a ); ombre = max( ombre, 0.6 * b * ( 1.0 - a ) );',
    '  }',
    /* de plus loin, on ne voit plus les arbres mais leurs bouquets : une tête au soleil, l’ombre à côté ; en forêt ils se touchent, dans la lande ils tachent la terre claire */
    '  vec3 dr = vec3( 0.0 ); float er = 0.0, gros = max( 1.0 - net, 0.6 * smoothstep( 0.9, 2.0, pas ) );',
    '  if ( gros * max( masque, sauvage ) > 0.02 ) {',
    '    int e = pas < 10.0 ? 5 : 6; vec2 z = ( n3.zw - 0.5 ) * 14.0; dr = cimes( p + z, e, 0.80 ); er = cimes( p + z + uSoleil.xz * ( pas < 10.0 ? 11.0 : 22.0 ), e, 0.80 ).x;',
    '    float dens = clamp( max( bois - 0.08, 0.0 ) * 1.3 + 0.60 * vert * ( 1.0 - vert ) * n6.w, 0.0, 0.6 ) * ( 1.0 - smoothstep( 1600.0, 2200.0, alt ) ) * sauvage * ( 1.0 - masque );',
    '    c = mix( c, c * vec3( 0.54, 0.64, 0.44 ) * ( 1.0 + 0.35 * dr.z ), step( dr.y + 0.004, dens ) * smoothstep( 0.30, 0.55, dr.x ) * gros * 0.8 );',
    '  }',
    '  if ( clos > 0.0 ) {',
    '    vec3 q = mix( c0, bas, 0.75 * flou * ( 1.0 - smoothstep( 0.5, 1.0, bois ) ) ); q = mix( q, moy * 0.9, 0.3 );',
    '    if ( net > 0.0 ) {',
    '      vec3 a = cimes( p + 91.0 + ( n2.wz - 0.5 ) * 3.0, 4, 0.66 ); a.x *= 0.96; if ( a.x < ar.x ) a = ar;',
    '      q *= ( 1.0 + net * ( ( a.x - 0.62 ) * 0.75 + 0.26 * a.z + ( a.y - 0.5 ) * 0.34 + ( n1.y - 0.5 ) * 0.5 ) ) * mix( vec3( 1.0 ), mix( vec3( 0.86, 1.0, 0.82 ), vec3( 1.20, 1.05, 0.92 ), a.y ), 0.5 * net );',
    '      ombre = max( ombre * ( 1.0 - clos ), clos * net * clamp( ( br.x - a.x ) * 0.8 + 0.45 * ( 0.55 - a.x ), 0.0, 0.62 ) );',
    '    }',
    '    q *= 1.0 + gros * ( ( dr.x - 0.5 ) * 0.50 + 0.24 * dr.z + ( dr.y - 0.5 ) * 0.40 ); ombre = max( ombre, clos * gros * clamp( ( er - dr.x ) * 0.7 + 0.5 * ( 0.45 - dr.x ), 0.0, 0.5 ) );',
    '    q *= 1.0 + ( n5.x - 0.5 ) * 0.24 + ( n6.z - 0.5 ) * 0.22 + ( n4.w - 0.5 ) * 0.16;',
    '    c = mix( c, q, clos );',
    '  }',

    /* 4. la ville : rues, puis toits au loin (les maisons en volume les remplacent de près), jardins et cours */
    '  float urb = smoothstep( 0.10, 0.32, bati ) * ( 1.0 - masque * ( 1.0 - smoothstep( 0.3, 0.6, bati ) ) ), dense = smoothstep( 0.45, 0.85, bati );',
    '  vec4 r = rue( step( 0.08, bati ) ); float route = r.z > 2.5 ? flou : r.z > 1.5 ? smoothstep( 0.05, 0.12, bati ) : smoothstep( 0.16, 0.30, bati );',
    '  if ( urb > 0.0 ) {',
    '    float x = r.x - r.y, loin = mix( smoothstep( 1.0, 3.0, pas ), 0.85 * smoothstep( 1.0, 2.0, pas ), step( 0.5, dense ) * step( pas, 2.5 ) ); vec2 g = gT / 17.0 + ( n3.xz - 0.5 ) * 0.4 * ( 1.0 - loin ), i = floor( g ), fr = g - i; vec4 a = octets( qMele( gQ * 191 + ivec2( i ) + 777 ) );',
    '    float plein = mix( step( a.x, 0.35 + 0.5 * bati ), 1.0, dense ), maison = step( 3.0, x ) * step( x, mix( 24.0, 17.0, dense ) ) * plein * mix( step( 0.12, min( fr.x, fr.y ) ) * step( max( fr.x, fr.y ), 0.80 ), 1.0, dense );',
    '    vec3 lot = mix( a.w < 0.60 ? vec3( 0.072, 0.104, 0.042 ) : a.w < 0.84 ? vec3( 0.205, 0.185, 0.155 ) : vec3( 0.036, 0.056, 0.024 ), a.w < 0.22 ? vec3( 0.060, 0.082, 0.040 ) : vec3( 0.150, 0.144, 0.132 ) * ( 0.8 + 0.5 * a.w ), dense );',      // pelouse, gravier, arbres ; en ville, des cours
    '    lot *= clamp( 0.45 + y0 / 0.16, 0.8, 2.0 ) * ( 0.70 + 0.60 * n2.z ) * ( 1.0 - 0.4 * ( 1.0 - dense ) * step( min( fr.x, fr.y ), 0.07 ) );',
    '    c = mix( c, mix( lot, c0, 0.35 ), urb * ( 1.0 - loin ) * 0.72 );',
    /* vue de haut, une ville est faite de toits, de cours et de jardins, îlot par îlot : leurs vraies teintes, à la moyenne de la photo */
    '    if ( loin > 0.0 ) {',
    '      vec4 il = octets( gI ); float serre = step( 0.5, dense ), part = mix( 0.13 + 0.19 * bati, 0.52, serre ); int k = int( 2.999 * mix( a.y, il.z, serre ) ) + ( serre > 0.5 ? 3 : 0 );',
    '      vec3 cour = mix( a.w < 0.30 + 0.50 * il.y ? vec3( 0.066, 0.092, 0.036 ) : a.w < 0.86 ? vec3( 0.026, 0.040, 0.017 ) : vec3( 0.235, 0.220, 0.190 ), mix( vec3( 0.105, 0.098, 0.088 ), vec3( 0.060, 0.085, 0.032 ), step( 0.72, il.y ) * 0.7 ), serre );',
    '      float aile = serre * step( a.w, 0.30 + 0.40 * il.w ) * step( 3.0, x );',      // en ville, des ailes et des ateliers au fond des cours
    '      vec3 q = mix( mix( cour * ( 0.75 + 0.5 * il.y ), mix( uToits[ k ], vec3( 0.29, 0.28, 0.26 ), 0.5 ) * ( 0.45 + 0.45 * a.y ), aile ), uToits[ k ] * ( 0.70 + 0.45 * a.z ) * ( 0.80 + 0.45 * il.x ), maison );',
    '      vec3 m = mix( mix( vec3( 0.082, 0.099, 0.054 ), vec3( 0.135, 0.135, 0.115 ), serre ), ( serre > 0.5 ? uToits[ 3 ] + uToits[ 4 ] + uToits[ 5 ] : uToits[ 0 ] + uToits[ 1 ] + uToits[ 2 ] ) / 3.0, part );',
    '      q *= clamp( mix( vec3( y0 / clair( m ) ), c0 / m, 0.6 ), 0.4, 3.0 );',
    '      c = mix( c, q, urb * loin * mix( 0.25, 0.95, smoothstep( 1.0, 3.5, tau / pas ) ) ); route *= mix( 1.0, 0.35 + 0.65 * flou, loin );',
    '    }',
    '  }',
    '  route *= ( 1.0 - smoothstep( 0.16, 0.32, raide ) ) * smoothstep( 4.0, 16.0, d ) * aero * ( 1.0 - seul ) * ( 1.0 - smoothstep( 0.50, 0.62, min( c0.r, min( c0.g, c0.b ) ) ) );',      // ni sur la neige éternelle, ni sur la glace ; les terres les plus claires, le gypse d’Aragon, restent sous 0,5
    '  if ( route > 0.0 ) {',
    '    float a = bande( r.x, r.z > 2.5 ? 3.4 : r.y - 0.6 ), bord = bande( r.x, r.y + ( r.z > 2.5 ? - 1.0 : 0.8 ) );',
    '    vec3 bitume = mix( vec3( 0.185, 0.175, 0.155 ), vec3( 0.135, 0.130, 0.125 ), urb ) * ( 0.75 + 1.5 * y0 );',
    '    c = mix( c, mix( c0 * vec3( 0.95, 1.0, 0.85 ), vec3( 0.24, 0.235, 0.22 ), urb ), bord * route * 0.55 ); c = mix( c, bitume, a * route * 0.85 ); ombre *= 1.0 - bord * route;',
    '  }',

    /* l’esplanade d’un monument : du gravier clair, puis une pelouse */
    '  c = mix( c, mix( vec3( 0.078, 0.112, 0.045 ), vec3( 0.265, 0.240, 0.195 ), max( smoothstep( 0.42, 0.46, place ), 1.0 - smoothstep( 0.10, 0.14, place ) ) ) * ( 0.8 + 0.4 * n3.y ), libre * 0.9 );',

    /* 5. la roche : la neige ne tient pas sur les parois ; ravins et éboulis dans le sens de la pente, plus ou moins creusés selon l’endroit ; la neige reste lisse, à peine
       ridée par le vent */
    '  float paroi = smoothstep( 1900.0, 2500.0, alt ) * smoothstep( 0.46, 0.80, raide + ( n5.y - 0.5 ) * 0.30 + ( n4.y - 0.5 ) * 0.20 + ( n3.w - 0.5 ) * 0.12 ) * smoothstep( 0.16, 0.30, y0 );',
    '  c = mix( c, vec3( 0.165, 0.156, 0.148 ) * ( 0.6 + 1.1 * y0 ), 0.85 * paroi ); neige *= 1.0 - paroi;',
    '  float roche = smoothstep( 0.24, 0.62, raide ) * ( 1.0 - masque ) * ( 1.0 - 0.6 * vert );',
    '  if ( roche > 0.0 ) {',
    '    vec2 s = pt / raide, z = uSoleil.xz * max( pas, 3.0 ) * 1.8; float a = 0.0, b = 0.0, l = pas < 6.0 ? 9.0 : 18.0; int e = pas < 6.0 ? 4 : 5;',
    '    for ( int i = - 2; i < 3; i ++ ) {',
    '      vec2 q = p + s * float( i ) * l; vec4 u = grain( q, e ), v = grain( q + z, e ); float k = 1.0 - abs( float( i ) ) * 0.28;',
    '      a += k * ( abs( u.x - 0.5 ) + 0.5 * abs( grain( q, e - 1 ).y - 0.5 ) + 0.7 * abs( grain( q, e + 1 ).z - 0.5 ) + 1.1 * abs( grain( p + s * float( i ) * l * 3.2, e + 2 ).w - 0.5 ) ); b += k * ( abs( v.x - 0.5 ) + 0.5 * abs( grain( q + z, e - 1 ).y - 0.5 ) + 0.7 * abs( grain( q + z, e + 1 ).z - 0.5 ) + 1.1 * abs( grain( p + s * float( i ) * l * 3.2 + z * 2.0, e + 2 ).w - 0.5 ) );',
    '    }',
    '    float k = roche * ( 0.35 + 1.1 * n6.x ) * ( 1.0 - 0.86 * neige ); a = a / 3.32 - 0.62; b = b / 3.32 - 0.62;',
    '    c *= 1.0 + k * ( a * 1.7 + ( n2.w - 0.5 ) * 0.30 + ( n1.w - 0.5 ) * 0.34 ); ombre = max( ombre, k * clamp( ( b - a ) * 3.0, 0.0, 0.7 ) );',
    '  }',
    '  c *= 1.0 + neige * ( 1.0 - roche * 0.5 ) * ( n4.x - 0.5 ) * 0.05;',

    /* 6. une grève entre la terre et l’eau, là où elle est basse */
    '  c = mix( c, mix( vec3( 0.42, 0.36, 0.26 ), c0, 0.5 ), ( 1.0 - smoothstep( 3.0, 14.0, d ) ) * ( 1.0 - smoothstep( 0.08, 0.3, raide ) ) * ( 1.0 - urb ) * 0.6 );',

    /* 7. la nuit : une flaque de lumière sous chaque réverbère, plus ou moins vive selon le rang de la rue et le quartier */
    '  if ( uCase.w > 0.0 && d > 0.0 ) {',
    '    float e = r.z > 1.5 ? 36.0 : 28.0, s = abs( fract( r.w / e ) - 0.5 ) * 2.0, q = qNoeud( gQ + 70000 ).y;',
    '    lampe = ( r.z > 2.5 ? smoothstep( 0.04, 0.12, bati ) * ( 1.0 - seul ) : route ) * bande( r.x, r.y + 2.0 ) * ( r.z > 1.5 ? 0.95 : r.z > 0.5 ? 0.62 : 0.40 ) * ( 0.85 + 0.35 * q ) * ( 0.5 + 1.0 * n5.w ) * mix( 0.72, 1.525 * exp( - 3.46 * s * s ), clamp( 4.0 / pas - 1.0, 0.0, 1.0 ) );',
    '    lampe = max( lampe, libre * smoothstep( 0.40, 0.60, place ) * 0.20 ); ombre *= 0.25;',
    '  }',
    '  return vec4( max( c, vec3( 0.0 ) ), lampe > 0.02 ? 0.5 + 0.25 * min( lampe, 2.0 ) : 0.5 - 0.5 * clamp( ombre, 0.0, 1.0 ) );',
    '}',
    'void main() {',
    '  vec2 p = uCase.xy + ( gl_FragCoord.xy - uCoin ) * uCase.z; vec4 s;',
    '  pas = uCase.z * 0.5;',
    '  s = sol( p + vec2( - 0.375, - 0.125 ) * uCase.z ); s += sol( p + vec2( 0.125, - 0.375 ) * uCase.z ); s += sol( p + vec2( 0.375, 0.125 ) * uCase.z ); s += sol( p + vec2( - 0.125, 0.375 ) * uCase.z );',
    '  sortie = vec4( sqrt( s.rgb * 0.25 ), s.a * 0.25 );',
    '}'
  ].join('\n');

  /* ce que l’affichage lit à côté de la couleur, quatre fois moins fin : pentes, distance au rivage, bâti */
  var ACCOMPAGNER = [
    REGION,
    'void main() {',
    '  vec2 p = uCase.xy + ( gl_FragCoord.xy - uCoin ) * uCase.z * 4.0, u = dans( p ); vec4 c = textureLod( uCouches, u, 0.0 ), s = textureLod( uPentes, u, 0.0 );',
    '  sortie = vec4( s.xy, code( cote( decode( c.x, 48.0 ), p, 8.0 * exp2( textureLod( uPhoto, u, 0.0 ).a * 8.0 ), length( pente( s.xy ) ) ), 48.0 ), c.y * ( 1.0 - s.z ) );',
    '}'
  ].join('\n');

  /* le plan des rues, les toits et les monuments : ceux de decor-quartiers.js. S’il est mal arrivé sur le téléphone, il manque des maisons, jamais le sol : mêmes rues, toits ordinaires */
  function quartiers() {
    if (GG.sim.decorQuartiers) return GG.sim.decorQuartiers;
    var u = { uRues: { value: { x: 0, y: 0 } } }, toits = [[0.23, 0.093, 0.056], [0.43, 0.18, 0.086], [0.085, 0.096, 0.11]];
    return {
      rues: {
        uniformes: u, caler: function (o) { u.uRues.value.x = Math.round(o.x / 512); u.uRues.value.y = Math.round(o.z / 512); },
        glsl: [
          'uniform ivec2 uRues;',
          'uint qMele(ivec2 c) { uint h = uint(c.x) * 374761393u + uint(c.y) * 668265263u; h = (h ^ (h >> 13)) * 1274126177u; return h ^ (h >> 16); }',
          'vec2 qNoeud(ivec2 c) { uint h = qMele(c); return vec2(float(h & 65535u), float(h >> 16)) / 32767.5 - 1.; }',
          'vec2 qPli(ivec2 c, vec2 f) { f = f * f * (3. - 2. * f); return mix(mix(qNoeud(c), qNoeud(c + ivec2(1, 0)), f.x), mix(qNoeud(c + ivec2(0, 1)), qNoeud(c + ivec2(1, 1)), f.x), f.y); }'
        ].join('\n')
      },
      toits: function () { return { maisons: toits, ville: toits }; }, outils: { monumentsPres: function () { return []; } }
    };
  }

  function tapis(o) {
    var THREE = o.THREE, renderer = o.renderer, magas = o.magas, Q = o.qualite, O = o.origine, E = o.sol, A = o.arbre, D = o.quartiers, R = D.rues;
    var masque = GG.sim.decorAeroports && GG.sim.decorAeroports.masque || { uAero: { value: null }, uAeroR: { value: new THREE.Vector4(0, 0, 0, 0) } }, vuAero = '';
    var N = Q.etages, S = Q.tapis, G = 8, CASE = S / G, DEMI = G / 2 - 0.75, etages = [], ecarts = [], l, devant = 0, premier = N, faites = 0, date = 0, mort = false, jetables = [];
    function pile(cote) {
      var r = new THREE.WebGLArrayRenderTarget(cote, cote, N, { depthBuffer: false, stencilBuffer: false }), t = r.texture;
      t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.generateMipmaps = false;
      jetables.push(r);
      return r;
    }
    function donnees(v, cote, n, format) {
      var t = n ? new THREE.DataArrayTexture(v, cote, cote, n) : new THREE.DataTexture(v, cote, cote);
      if (format) t.format = format; t.minFilter = t.magFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.unpackAlignment = 1; t.needsUpdate = true; jetables.push(t);
      return t;
    }
    var couleur = pile(S), fond = pile(S / 4), region = new THREE.WebGLMultipleRenderTargets(256, 256, 3, { depthBuffer: false, stencilBuffer: false });
    region.texture.forEach(function (t) { t.minFilter = t.magFilter = THREE.LinearFilter; t.generateMipmaps = false; }); jetables.push(region);
    l = renderer.getRenderTarget(); renderer.setRenderTarget(couleur, 0); magas.etirer(couleur.texture); renderer.setRenderTarget(l);
    var hasard = new Uint8Array(256 * 256 * 4), k, g = 7, pieces = [];
    for (k = 0; k < hasard.length; k++) { g = Math.imul(g, 1103515245) + 12345 | 0; hasard[k] = g >>> 21; }
    for (k = 0; k < PIECES; k++) pieces.push(new THREE.Vector4());
    var uA = { uClarte: { value: magas.clarte }, uTeinte: { value: magas.teinte }, uPentes: { value: magas.pentes }, uCouches: { value: magas.couches }, uRelief: { value: magas.relief }, uPieces: { value: pieces }, uNb: { value: 0 }, uPas: { value: 8 }, uMer: { value: o.mer }, uLocal: { value: new THREE.Vector2() }, uAero: masque.uAero, uAeroR: masque.uAeroR };
    var uF = { uPhoto: { value: region.texture[0] }, uCouches: { value: region.texture[1] }, uPentes: { value: region.texture[2] }, uHasard: { value: donnees(hasard, 256) }, uRegion: { value: new THREE.Vector4() }, uCase: { value: new THREE.Vector4() }, uCoin: { value: new THREE.Vector2() }, uSoleil: { value: new THREE.Vector3(0, 1, 0) }, uPlaces: { value: [0, 1, 2, 3].map(function () { return new THREE.Vector4(); }) }, uToits: { value: [0, 1, 2, 3, 4, 5].map(function () { return new THREE.Vector3(); }) }, uRues: R.uniformes.uRues };
    var geo = new THREE.BufferGeometry(), scene = new THREE.Scene(), cam = new THREE.Camera(), mesh;
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3)); jetables.push(geo);
    function passe(texte, uniformes) { var m = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: PLEIN_V, fragmentShader: texte.replace('/*RUES*/', R.glsl), uniforms: uniformes, depthTest: false, depthWrite: false }); jetables.push(m); return m; }
    var assembler = passe(ASSEMBLER, uA), fabriquer = passe(FABRIQUER, uF), accompagner = passe(ACCOMPAGNER, uF);
    mesh = new THREE.Mesh(geo, assembler); mesh.frustumCulled = false; scene.add(mesh); scene.matrixWorldAutoUpdate = false;

    /* un étage : le côté d’un point et d’une case (m), la case que tient chaque place (i, j absolus), et ce qu’on en sait. L’étage l est la couche l des
       textures. Au ras du sol ils servent tous, du plus fin au plus grossier (rang : 0, 1, 2…). Quand on vole haut, les plus fins n’ont rien à montrer : ils
       doublent alors les suivants, côte à côte, sur la largeur de l’image (voulu : on en a besoin ; eveil : il se voit encore) */
    for (l = 0; l < N; l++) { k = Q.maille * Math.pow(2, l); ecarts.push(0); etages.push({ rang: l, pas: k, cote: k * CASE, i: new Int32Array(G * G).fill(1 << 30), j: new Int32Array(G * G).fill(1 << 30), grossier: new Uint8Array(G * G), aero: new Int32Array(G * G), sale: new Uint8Array(G * G), date: new Int32Array(G * G), cx: 0, cz: 0, bi: NaN, bj: NaN, voulu: false, eveil: false }); }
    var etats = new Uint8Array(G * G * N), tEtats = donnees(etats, G, N, THREE.RedFormat);      // 0 : la place attend sa case ; 255 : la case se voit en entier

    /* les tuiles qu’il faut pour couvrir un carré, les plus fines d’abord ; une tuile entièrement recouverte par de plus fines ne sert pas */
    function couvrir(x0, z0, cote, pas) {
      var liste = A.places.filter(function (t) { var m = t.C / 256; return t.C / 256 > pas * 0.9 && t.x0 - m < x0 + cote && t.x0 + t.C + m > x0 && t.z0 - m < z0 + cote && t.z0 + t.C + m > z0; }).sort(function (a, b) { return a.n - b.n; });
      var bx = [x0], bz = [z0], i, j, k, t, vu = 0, n, garde = [];
      for (k = Math.ceil((x0 + 1) / COTE) * COTE; k < x0 + cote; k += COTE) bx.push(k); bx.push(x0 + cote);
      for (k = Math.ceil((z0 + 1) / COTE) * COTE; k < z0 + cote; k += COTE) bz.push(k); bz.push(z0 + cote);
      for (k = 0; k < liste.length && garde.length < PIECES; k++) {
        t = liste[k]; n = 0;
        for (j = 0; j < bz.length - 1; j++) for (i = 0; i < bx.length - 1; i++) if (t.x0 <= bx[i] && t.x0 + t.C >= bx[i + 1] && t.z0 <= bz[j] && t.z0 + t.C >= bz[j + 1]) n |= 1 << j * 4 + i;
        if (n & ~vu) { garde.push(t); vu |= n; }
      }
      return garde;
    }
    /* ce que l’enceinte des aéroports montre dans une case : un nombre, 0 s’il n’y a rien */
    function enceinte(e, i, j) {
      var r = masque.uAeroR.value, t = masque.uAero.value, d = t && t.image && t.image.data, n = d ? t.image.width : 0, m, x, z, x0, z0, h = 0, k = 0; if (!d || !(r.w > 0)) return 0;
      m = 1 / (r.z * n); x0 = Math.round((i * e.cote - O.x - r.x) / m); z0 = Math.round((j * e.cote - O.z - r.y) / m); k = Math.round(e.cote / m);
      for (z = Math.max(0, z0); z < Math.min(n, z0 + k); z += 2) for (x = Math.max(0, x0); x < Math.min(n, x0 + k); x += 2) if (d[z * n + x] > 127) h = h + Math.imul((z - z0) * 512 + x - x0 + 1, 40503) | 0;
      return h;
    }
    /* couleurs des toits du pays (maisons, puis cœurs de ville), et les monuments à moins de r mètres */
    function pays(X, Z, r) {
      var t = D.toits(o.monde, X, Z), l = D.outils.monumentsPres(X, Z, r);
      t.maisons.concat(t.ville).forEach(function (c, k) { uF.uToits.value[k].fromArray(c); });
      uF.uPlaces.value.forEach(function (p, k) { if (l[k]) p.set(l[k].X - O.x, l[k].Z - O.z, l[k].libre, 0); else p.set(0, 0, 0, 0); });
    }
    /* une case de l’étage e : les tuiles qui la touchent, puis le sol, puis son accompagnement */
    function rendre(cible, couche, matiere, x, y, l) {
      cible.viewport.set(x, y, l, l); renderer.setRenderTarget(cible, couche); mesh.material = matiere; renderer.render(scene, cam);
    }
    function dessiner(l, i, j) {
      var e = etages[l], x0 = i * e.cote - MARGE, z0 = j * e.cote - MARGE, cote = e.cote + 2 * MARGE, pas = Math.max(8, e.pas), a = i & G - 1, b = j & G - 1, c = b * G + a, liste = couvrir(x0, z0, cote, pas), k, t, pire = 0, avant = renderer.getRenderTarget(), auto = renderer.autoClear;
      var x = x0 + MARGE - O.x, z = z0 + MARGE - O.z;
      for (k = 0; k < liste.length; k++) { t = liste[k]; pieces[k].set(t.x0 - x0, t.z0 - z0, t.C, t.k); if (t.n > pire) pire = t.n; }
      uA.uNb.value = liste.length; uA.uPas.value = pas; uA.uLocal.value.set(x - MARGE, z - MARGE); pays(x0 + MARGE + e.cote / 2, z0 + MARGE + e.cote / 2, e.cote / 2);
      uF.uRegion.value.set(x - MARGE, z - MARGE, 1 / (256 * pas), (cote / pas - 0.5) / 256); uF.uCase.value.set(x, z, e.pas, o.nuit() > 0 ? 1 : 0); uF.uSoleil.value.copy(o.soleil());
      renderer.autoClear = false;
      rendre(region, 0, assembler, 0, 0, cote / pas);
      uF.uCoin.value.set(a * CASE, b * CASE); rendre(couleur, l, fabriquer, a * CASE, b * CASE, CASE);
      uF.uCoin.value.set(a * CASE / 4, b * CASE / 4); rendre(fond, l, accompagner, a * CASE / 4, b * CASE / 4, CASE / 4);
      renderer.setRenderTarget(avant); renderer.autoClear = auto;
      e.i[c] = i; e.j[c] = j; e.sale[c] = 0; e.date[c] = date; e.grossier[c] = pire; e.aero[c] = enceinte(e, i, j); faites++;
    }

    /* une tuile vient d’arriver : les cases dessinées sans elle sont à refaire, si elle y change quelque chose */
    function salir(t) {
      etages.forEach(function (e) {
        if (t.C / 256 <= Math.max(8, e.pas) * 0.9) return;
        for (var c = 0; c < G * G; c++) if (e.grossier[c] > t.n && e.i[c] * e.cote < t.x0 + t.C && (e.i[c] + 1) * e.cote > t.x0 && e.j[c] * e.cote < t.z0 + t.C && (e.j[c] + 1) * e.cote > t.z0) e.sale[c] = 1;
      });
    }

    /* qui sert à quoi : l’étage l tient son rang dès que l’image montre assez de détail ; les plus fins, sans emploi, doublent un à un les suivants. Un étage ne change
       de rang qu’une fois effacé */
    function donner(e, r) { e.rang = r; e.pas = Q.maille * Math.pow(2, r); e.cote = e.pas * CASE; e.i.fill(1 << 30); e.bi = e.bj = NaN; e.voulu = true; }
    function jumeau(r) { for (var l = 0; l < premier && l < r; l++) if (etages[l].rang === r && etages[l].voulu) return true; return false; }
    function attribuer() {
      var l, r, e, fin = Math.min(2 * premier, N);
      for (l = 0; l < N; l++) { e = etages[l]; e.voulu = l < premier ? e.rang >= premier && e.rang < fin : e.rang === l; if (l >= premier && !e.voulu && !e.eveil) donner(e, l); }
      for (r = premier; r < fin; r++) for (l = 0; l < premier && !jumeau(r); l++) if (!etages[l].voulu && !etages[l].eveil) donner(etages[l], r);
    }

    /* v : la vue (choisir ; bas : ce que l’image plonge sous l’horizon ; point : l’angle d’un point de l’écran, en radians) ; haut : distance de la caméra au sol le plus proche ; max : cases à dessiner au plus ; tout : celles à refaire comptent comme absentes.
       Rend le nombre de cases qui manquent encore sous nos yeux. */
    function maj(v, haut, dt, max, tout) {
      var a, manque, pire, l, r, e, c, i, j, k, p, bl, bi, bj, n = 0, monte = Math.min(255, Math.ceil(dt * 700)), change = false, plat = Math.sqrt(v.ax * v.ax + v.az * v.az) || 1;
      p = masque.uAeroR.value; p = p.w > 0 ? [p.x + O.x, p.y + O.z, masque.uAero.value && masque.uAero.value.version].join() : '';
      if (p !== vuAero) { vuAero = p; etages.forEach(function (e) { for (var c = 0; c < G * G; c++) if (e.i[c] !== 1 << 30 && enceinte(e, e.i[c], e.j[c]) !== e.aero[c]) e.sale[c] = 1; }); }
      /* chaque étage se place devant la caméra : autour d’elle en bas, à l’endroit où l’image commence à montrer le sol quand on vole haut. Il sert tant que deux points de l’écran tiennent dans un des siens.
         Deux jumeaux s’écartent de part et d’autre du regard ; en biais, leurs carrés ne se toucheraient que par la pointe : ils se rapprochent */
      a = Math.max(v.bas, 0.14); k = Math.min(1, dt * 2 || 1); devant += (haut / Math.tan(a) - devant) * k; p = haut / Math.sin(a) * v.point;
      for (r = 0; r < N && p >= Q.maille * Math.pow(2, r) * (r < premier ? 1.7 : 2); r++); premier = r;
      attribuer();
      for (r = 0; r < N; r++) if (r >= premier) ecarts[r] += ((jumeau(r) ? 1 : 0) - ecarts[r]) * k; else if (!etages[r].eveil) ecarts[r] = 0;
      for (l = 0; l < N; l++) {
        e = etages[l]; r = e.rang; a = 2.4 - 0.1 * r + Math.max(0, devant / e.cote - 0.6) / plat; c = 2.6 / plat * (1 - 0.7 * Math.abs(v.ax * v.az) / (plat * plat)) * ((l < r ? 2 : 0) - ecarts[r]);
        e.cx = v.X / e.cote + v.ax * a - v.az * c; e.cz = v.Z / e.cote + v.az * a + v.ax * c;
        if (!(Math.abs(e.cx - e.bi) < 0.7)) e.bi = Math.round(e.cx); if (!(Math.abs(e.cz - e.bj) < 0.7)) e.bj = Math.round(e.cz);      // un regard qui tremble ne fait rien redessiner
        if (e.voulu) e.eveil = true;
        else if (e.eveil) {                                  // plus d’emploi : il s’efface en un tiers de seconde
          for (c = l * G * G, bi = c + G * G, i = 0; c < bi; c++) i += etats[c] = Math.max(0, etats[c] - monte);
          change = true; e.eveil = i > 0;
        }
      }
      for (;;) {
        manque = 0; pire = 1e9;
        for (l = N - 1; l >= 0; l--) {
          e = etages[l]; if (!e.voulu) continue;
          for (j = e.bj - G / 2, bj = j + G; j < bj; j++) for (i = e.bi - G / 2, bi = i + G; i < bi; i++) {
            c = (j & G - 1) * G + (i & G - 1);
            p = e.i[c] !== i || e.j[c] !== j ? 0 : e.sale[c] ? tout ? 0 : 60 : e.date[c] !== date ? tout ? 0 : 120 : -1; if (p < 0) continue;
            if (!dedans(v.large, i * e.cote - v.X, (i + 1) * e.cote - v.X, -v.Y - 200, 4000 - v.Y, j * e.cote - v.Z, (j + 1) * e.cote - v.Z)) p += 40; else if (!p) manque++;
            p += Math.max(Math.abs(i + 0.5 - e.cx), Math.abs(j + 0.5 - e.cz)) + (N - e.rang) * 0.5;
            if (p < pire) { pire = p; bl = l; choix[0] = i; choix[1] = j; }
          }
        }
        if (pire === 1e9 || n === max) break;
        dessiner(bl, choix[0], choix[1]); n++;
      }
      for (k = r = 0; r < N; r++) for (l = 0; l < N; l++) {      // le nuanceur les lit du plus fin au plus grossier
        e = etages[l]; if (e.rang !== r) continue;
        c = uniformes.uCadres.value[k]; p = DEMI * e.cote;
        if (e.eveil) c.set(e.cx * e.cote - v.X - p, e.cz * e.cote - v.Z - p, e.cx * e.cote - v.X + p, e.cz * e.cote - v.Z + p); else c.set(0, 0, 0, 0);
        c = e.pas * S; uniformes.uPhases.value[k++].set(v.X / c - Math.floor(v.X / c), v.Z / c - Math.floor(v.Z / c), e.pas, l);
        if (!e.eveil) continue;
        for (j = e.bj - G / 2, bj = j + G; j < bj; j++) for (i = e.bi - G / 2, bi = i + G; i < bi; i++) {      // une case neuve paraît en un tiers de seconde
          c = (j & G - 1) * G + (i & G - 1); a = l * G * G + c; p = e.i[c] !== i || e.j[c] !== j ? 0 : e.voulu ? Math.min(255, etats[a] + monte) : etats[a];
          if (p !== etats[a]) { etats[a] = p; change = true; }
        }
      }
      if (change) tEtats.needsUpdate = true;
      return manque;
    }
    var choix = [0, 0], uniformes = { uTapis: { value: couleur.texture }, uFond: { value: fond.texture }, uEtats: { value: tEtats }, uCadres: { value: etages.map(function () { return new THREE.Vector4(); }) }, uPhases: { value: etages.map(function () { return new THREE.Vector4(); }) } };
    return {
      uniformes: uniformes, maj: maj, salir: salir, etages: etages,
      dater: function () { date++; },                        // la lumière a changé : tout se redessine, peu à peu
      octets: function () { return (S * S * 4 + S * S / 4) * N + 256 * 256 * 16; },
      faites: function () { return faites; },
      detruire: function () { if (mort) return; mort = true; jetables.forEach(function (x) { x.dispose(); }); }
    };
  }

  /* ================================================================== 3. nuanceurs */
  var SOMMETS = [
    'uniform highp usampler2DArray uRelief;',
    'uniform float uRayons[ 10 ];',                 // par niveau : distance où une tuile laisse la place à ses filles
    'uniform float uMailles;',                      // distance où finissent les mailles de 32 m
    'attribute vec4 aLieu;',                        // coin du carreau vu de la caméra (x, z), maille (m), mailles de la tuile par maille
    'attribute vec4 aTuile;',                       // coin du carreau dans la tuile, niveau, ce qui reste de sa mère pendant qu’elle arrive
    'attribute vec4 aCouches;',                     // couches : la sienne (−1 : pleine mer), celles de sa mère et de sa grand-mère ; leurs quarts
    'varying vec3 vRel;',
    'varying vec2 vHaut;',                          // altitude, niveau de l’eau ici (0 : la mer ; le sol lui-même, loin de toute eau connue)
    'varying vec2 vUV;',
    'flat varying vec4 vTuile;',                    // couche, couche de la mère, quart dans la mère, ce qui reste d’elle
    'flat varying float vCote;',
    '#include <common>',
    '#ifdef PRES',
    '#include <shadowmap_pars_vertex>',
    '#endif',
    '/*COURBE*/',
    'vec2 lire( const in ivec2 p, const in int c ) {',
    '  uint v = texelFetch( uRelief, ivec3( clamp( p, ivec2( 0 ), ivec2( 128 ) ), c ), 0 ).r, l = v & 16383u; float h = float( v >> 14 ) * 0.025 - 500.0;',
    '  return vec2( h, l == 0u ? 0.0 : h + float( l ) * 0.25 - 3600.25 );',
    '}',
    /* en demi-mailles : entre deux sommets, on suit les triangles (diagonale nord-ouest → sud-est) */
    'vec2 entre( const in ivec2 p, const in int c ) { ivec2 a = p >> 1, b = ( p + 1 ) >> 1; vec2 h = lire( a, c ); return a == b ? h : 0.5 * ( h + lire( b, c ) ); }',
    'ivec3 gC; ivec2 gQ, gQ2; float gM, gM2;',
    /* une tuile glisse vers sa mère, et celle-ci vers la sienne, avant de lui laisser la place : la surface ne saute jamais */
    'vec2 hauteur( const in ivec2 p ) {',
    '  vec2 h = vec2( 0.0 ), m = vec2( 0.0 );',
    '  if ( gM < 1.0 ) h = lire( p, gC.x );',
    '  if ( gM > 0.0 ) {',
    '    if ( gM2 < 1.0 ) m = entre( p + 128 * gQ, gC.y );',
    '    if ( gM2 > 0.0 ) m = mix( m, entre( ( p + 128 * gQ + 256 * gQ2 ) >> 1, gC.z ), gM2 );',
    '    h = mix( h, m, gM );',
    '  }',
    '  return h;',
    '}',
    /* un sommet que la maille double n’a pas rejoint peu à peu le milieu de ses voisins, avant qu’elle prenne la place de la maille de m mètres : la part du chemin déjà faite, à d mètres */
    'float part( const in float d, const in float m ) { return clamp( ( d * 32.0 / ( uMailles * m ) - 0.72 ) / 0.26, 0.0, 1.0 ); }',
    /* un sommet de deux en deux, tel que le dessine un carreau voisin de pas t, deux fois plus grossier : au bout d’un grand carreau, ce voisin est déjà en chemin vers la maille
       suivante, et leurs bords s’ouvriraient. gX : le coin de la tuile vu de la caméra, gP : sa maille */
    'vec2 gX; float gP;',
    'vec2 plier( const in ivec2 p, const in int t ) {',
    '  ivec2 o = ( ( p / t ) & 1 ) * t; vec2 h = hauteur( p ), x = gX + vec2( p ) * gP;',
    '  float k = o.x + o.y > 0 ? part( length( vec3( x.x, lire( p, gC.x ).x - cameraPosition.y, x.y ) ), float( t ) * gP ) : 0.0;',
    '  return k > 0.0 ? mix( h, 0.5 * ( hauteur( p - o ) + hauteur( p + o ) ), k ) : h;',
    '}',
    'void main() {',
    '  int s = int( aLieu.w + 0.5 ), n = int( aTuile.z + 0.5 ), q = int( aCouches.w + 0.5 );',
    '  ivec2 e = ivec2( position.xy + 0.5 ), p = ivec2( aTuile.xy + 0.5 ) + e * s, o = ( e & 1 ) * s;',
    '  vec2 xz = aLieu.xy + position.xy * aLieu.z, h = vec2( 0.0 );',
    '  gC = ivec3( floor( aCouches.xyz + 0.5 ) );',
    '  if ( gC.x >= 0 ) {',
    '    float d = length( vec3( xz.x, lire( p, gC.x ).x - cameraPosition.y, xz.y ) );',
    '    gQ = ivec2( q & 1, ( q >> 1 ) & 1 ); gQ2 = ivec2( ( q >> 2 ) & 1, ( q >> 3 ) & 1 );',
    '    gM = gC.y < 0 ? 0.0 : max( aTuile.w, clamp( ( d / uRayons[ n + 1 ] - 0.72 ) / 0.26, 0.0, 1.0 ) );',
    '    gM2 = gC.z < 0 ? 0.0 : clamp( ( d / uRayons[ n + 2 ] - 0.72 ) / 0.26, 0.0, 1.0 );',
    '    gP = aLieu.z / aLieu.w; gX = aLieu.xy - aTuile.xy * gP;',
    '    if ( o.x + o.y > 0 ) {',
    '      float k = part( d, aLieu.z );',
    '      if ( k < 1.0 ) h = hauteur( p );',
    '      if ( k > 0.0 ) h = mix( h, 0.5 * ( plier( p - o, 2 * s ) + plier( p + o, 2 * s ) ), k );',
    '    } else h = plier( p, 2 * s );',
    '  }',
    '  vHaut = h;',
    '  vRel = vec3( xz.x, h.x - cameraPosition.y, xz.y );',
    '  vRel.y -= mBaisse( vRel.xz );',
    /* jupe : longue au bord d’une tuile, dont la voisine peut avoir un autre relief ou creuser plus loin le fond de l’eau ; ailleurs un ourlet, car deux bords calculés chacun de son côté
       laissent passer un point de ciel */
    '  if ( position.z > 0.5 ) vRel.y -= ( ( position.z < 1.5 ? p.x : p.y ) & 63 ) == 0 ? 6.0 + 6.0 * aLieu.z : 0.03 * aLieu.z;',
    '  vUV = vec2( p ) / 128.0; vTuile = vec4( aCouches.xy, float( q & 3 ), aTuile.w ); vCote = aLieu.z * 128.0 / aLieu.w;',
    '  gl_Position = projectionMatrix * vec4( mat3( viewMatrix ) * vRel, 1.0 );',
    '#ifdef PRES',
    '  vec4 worldPosition = vec4( vRel + cameraPosition, 1.0 );',
    '  vec3 transformedNormal = mat3( viewMatrix ) * vec3( 0.0, 1.0, 0.0 );',
    '  #include <shadowmap_vertex>',
    '#endif',
    '}'
  ].join('\n');

  var FRAGMENTS = [
    '#include <common>',
    '#include <packing>',
    '#ifdef PRES',
    '#include <lights_pars_begin>',
    '#include <shadowmap_pars_fragment>',
    '#include <shadowmask_pars_fragment>',
    '#endif',
    '/*MONDE*/',
    'uniform highp sampler2DArray uClarte;',
    'uniform highp sampler2DArray uTeinte;',
    'uniform highp sampler2DArray uPentes;',
    'uniform highp sampler2DArray uCouches;',
    '#ifdef PRES',
    'uniform highp sampler2DArray uTapis;',         // le sol dessiné d’avance : racine de la couleur, lumière (ombre ou lampe)
    'uniform highp sampler2DArray uFond;',          // pentes, distance au rivage, bâti
    'uniform highp sampler2DArray uEtats;',         // les cases prêtes
    'uniform vec4 uCadres[ ETAGES ];',              // ce que chaque étage couvre, vu de la caméra, du plus fin au plus grossier
    'uniform vec4 uPhases[ ETAGES ];',              // place de la caméra dans son motif, côté d’un point (m), couche
    'uniform vec2 uGrain[ 3 ];',
    '#endif',
    'varying vec3 vRel;',
    'varying vec2 vHaut;',
    'varying vec2 vUV;',
    'flat varying vec4 vTuile;',
    'flat varying float vCote;',
    CODE,
    MAUVE,
    'vec3 racine( const in float y, const in vec2 t ) { vec2 c = t - 128.0 / 255.0; float s = y - 0.5 * c.y; return max( vec3( s + 0.5 * c.x, s + c.y, s - 0.5 * c.x ), vec3( 0.0 ) ); }',
    /* tout près, plus fin que le tapis : feuillages, mottes, cailloux, comme dans la zone détaillée */
    '#ifdef PRES',
    'vec3 egrener( const in vec3 a, const in vec2 xz, const in float dist ) {',
    '  float so = a.r + a.g + a.b + 1e-4, veg = smoothstep( 0.0, 0.12, ( 2.0 * a.g - a.r - a.b ) / so ) * ( 1.0 - 0.75 * smoothstep( 0.33, 0.75, so ) ), gris = 1.0 - smoothstep( 0.04, 0.16, ( max( a.r, max( a.g, a.b ) ) - min( a.r, min( a.g, a.b ) ) ) / so );',
    '  vec4 g = texture2D( mGrain, xz / 57.3 + uGrain[ 0 ] );',
    '  float mo = ( 1.0 - smoothstep( 160.0, 1200.0, dist ) ) * mix( g.g - 0.5, g.r - 0.46, veg ) * 0.55;',
    '  if ( dist < 320.0 ) { g = texture2D( mGrain, mat2( 0.616, -0.788, 0.788, 0.616 ) * xz / 8.3 + uGrain[ 1 ] ); mo += ( 1.0 - smoothstep( 60.0, 320.0, dist ) ) * mix( ( g.g - 0.5 ) * 0.62 + ( g.a - 0.5 ) * 0.36, ( g.r - 0.46 ) * 0.70, veg ); }',
    '  if ( dist < 110.0 ) { g = texture2D( mGrain, mat2( 0.31, 0.95, -0.95, 0.31 ) * xz / 1.93 + uGrain[ 2 ] ); mo += ( 1.0 - smoothstep( 18.0, 110.0, dist ) ) * ( ( g.g - 0.5 ) * 0.55 + ( g.a - 0.5 ) * 0.40 ); }',
    '  return a * max( 0.25, 1.0 + mo * ( 1.0 - 0.6 * gris ) );',
    '}',
    '#endif',
    'void main() {',
    '  vec3 rel = vRel; float haut = vHaut.x, camY = cameraPosition.y;',
    '#ifdef CREUX',
    '  if ( mCreuse( cameraPosition.xz + rel.xz, haut > 0.5 ? 0.0 : min( 2.0 * uPixel * dot( rel, rel ) / max( - rel.y, 1.0 ), 4000.0 ) ) ) discard;',
    '#endif',
    '  vec2 gx = dFdx( vUV ), gy = dFdy( vUV );',
    /* sous le niveau de l’eau, que ce soit le fond ou une jupe : on voit l’eau, à son niveau */
    '  float baisse = mBaisse( rel.xz ), plongee = camY - vHaut.y + baisse;',
    '  if ( rel.y < -0.001 && plongee > 0.0 && min( haut, camY + rel.y + baisse ) < vHaut.y ) { rel *= min( 1.0, plongee / - rel.y ); haut = vHaut.y; }',
    '  vec3 P = vec3( cameraPosition.x + rel.x, haut, cameraPosition.z + rel.z );',
    '  float dist = length( rel ), px = dist * uPixel; vec3 V = rel / dist; vec4 dxz = vec4( dFdx( rel.xz ), dFdy( rel.xz ) );',
    '  float d = - 1000.0, bati = 0.0, eau = 1.0, reste = 1.0, lumiere = 0.0; vec3 alb = vec3( 0.0 ), N = vec3( 0.0, 1.0, 0.0 ); vec2 g = vec2( 0.0 );',
    '#ifdef PRES',
    /* l’empreinte du point sur le sol, une ellipse : son petit axe choisit l’étage, sauf si elle s’étire plus que ne sait lire l’anisotropie. Un versant qui nous fait face reste donc net */
    '  vec2 dx = dxz.xy, dy = dxz.zw; vec4 f = vec4( 0.0 ); float ds = dot( dx, dx ) + dot( dy, dy ), dt = dx.x * dy.y - dx.y * dy.x, axe = sqrt( 0.5 * ( ds + sqrt( max( ds * ds - 4.0 * dt * dt, 0.0 ) ) ) ), large = max( abs( dt ) / max( axe, 1e-6 ), axe / ETIRE );',
    '  if ( vTuile.x >= 0.0 ) for ( int l = 0; l < ETAGES; l ++ ) {',
    '    vec4 h = uPhases[ l ]; float t = h.z, s = 1.0 / ( t * COTE_TAPIS ); vec4 c = uCadres[ l ]; vec2 b = min( rel.xz - c.xy, c.zw - rel.xz ) / t;',
    '    float w = clamp( min( b.x, b.y ) / 80.0, 0.0, 1.0 ) * ( 1.0 - smoothstep( 1.0, 2.0, large / t ) ) * reste;',
    '    if ( w > 0.0 ) {',
    '      vec3 u = vec3( rel.xz * s + h.xy, h.w ); w *= clamp( 4.0 * textureLod( uEtats, u, 0.0 ).r - 3.0, 0.0, 1.0 ); vec4 q = textureGrad( uTapis, u, dx * s, dy * s );',
    '      alb += w * q.rgb; lumiere += w * ( q.a - 0.5 ); f += w * textureLod( uFond, u, 0.0 ); reste -= w; if ( reste < 0.004 ) break;',
    '    }',
    '  }',
    '  if ( reste < 1.0 ) { f /= 1.0 - reste; g = pente( f.xy ); d = decode( f.z, 48.0 ); bati = f.w; }',
    '#endif',
    '  if ( vTuile.x >= 0.0 && reste > 0.004 ) {',
    '    vec3 u = vec3( vUV, vTuile.x );',
    '    vec3 a = racine( textureGrad( uClarte, u, gx, gy ).r, textureGrad( uTeinte, u, gx, gy ).rg );',
    '    vec2 p = pente( textureGrad( uPentes, vec3( vUV * 128.0 / 129.0 + 0.5 / 129.0, vTuile.x ), gx, gy ).rg ); vec4 co = textureGrad( uCouches, u, gx, gy );',
    '    if ( vTuile.w > 0.0 ) {',
    '      vec3 m = vec3( 0.5 * ( vUV + vec2( mod( vTuile.z, 2.0 ), floor( vTuile.z * 0.5 ) ) ), vTuile.y );',
    '      a = mix( a, racine( textureGrad( uClarte, m, gx * 0.5, gy * 0.5 ).r, textureGrad( uTeinte, m, gx * 0.5, gy * 0.5 ).rg ), vTuile.w );',
    '      p = mix( p, pente( textureLod( uPentes, vec3( m.xy * 128.0 / 129.0 + 0.5 / 129.0, m.z ), 0.0 ).rg ), vTuile.w );',
    '      co = mix( co, textureLod( uCouches, m, 0.0 ), vTuile.w );',
    '    }',
    '    if ( haut > 1500.0 ) { a = sqrt( sansMauve( a * a, smoothstep( 1500.0, 2100.0, haut ) ) ); float y = dot( a * a, vec3( 0.3, 0.59, 0.11 ) ); a = mix( a, sqrt( vec3( 0.165, 0.156, 0.148 ) * ( 0.6 + 1.1 * y ) ), 0.8 * smoothstep( 1900.0, 2500.0, haut ) * smoothstep( 0.46, 0.80, length( p ) ) * smoothstep( 0.16, 0.30, y ) ); }',      // la neige ne tient pas sur les parois
    '    alb += reste * a; g = mix( g, p, reste ); d = mix( min( d, 256.0 ), min( ( co.r * 255.0 / 8.0 - 16.0 ) * vCote / 512.0, 256.0 ), reste ); bati = mix( bati, co.g, reste );',
    '  } else alb /= max( 1.0 - reste, 1e-3 );',
    '  if ( vTuile.x >= 0.0 ) {',
    '    alb *= alb;',
    '#ifdef PRES',
    '    if ( dist < 1200.0 && d > 0.0 ) alb = egrener( alb, rel.xz, dist );',
    '#endif',
    '    N = normalize( vec3( - g.x, 1.0, - g.y ) ); float fl = max( 1.0, px ), sec = 5.0 * ( haut - vHaut.y - 0.6 ) - 0.0012 * vCote;',
    /* plus haut que l’eau : la berge. La photo y montre encore de l’eau : on prend la couleur de la terre, plus haut sur la pente */
    '    if ( sec > 0.0 ) {',
    '      if ( d < 0.0 ) { vec3 u = vec3( vUV + g * ( ( 0.006 - max( d, - 256.0 ) / vCote ) / ( length( g ) + 0.01 ) ), vTuile.x ), a = racine( textureLod( uClarte, u, 2.0 ).r, textureLod( uTeinte, u, 2.0 ).rg ); alb = mix( alb, a * a, min( sec / 6.0, 1.0 ) ); }',
    '      d = max( d, min( sec, 12.0 ) );',
    '    }',
    '    eau = 1.0 - smoothstep( - fl, fl, d );',
    '  } else alb = uSolMer;',
    '  float lum = mOmbreNuages( P ) * mOmbreRelief( P + vec3( 0.0, 2.0, 0.0 ) ), ombre = clamp( - 2.0 * lumiere, 0.0, 1.0 ), lampe = clamp( 4.0 * lumiere, 0.0, 2.0 );',
    '#ifdef PRES',
    '  lum *= getShadowMask();',
    '#endif',
    '  vec3 col = vec3( 0.0 );',
    '  if ( eau < 1.0 ) {',
    '    col = mTerre( alb, N, lum * ( 1.0 - 0.8 * ombre ), uNuit > 0.0 ? sqrt( mix( 0.25, 1.30, reste ) * bati * sqrt( bati ) + 7.0 * lampe ) : bati, rel ) * ( 1.0 - 0.25 * ombre );',
    /* un versant est aussi éclairé par celui d’en face, surtout s’il est à l’ombre : uSolE ne compte qu’un sol plat et ordinaire, la neige en renvoie bien plus. En montagne (monts), les sommets d’alentour cachent même une part du ciel et rendent du soleil : sans cela, un creux à l’ombre serait bleu nuit et passerait pour un lac. Près de la zone, on rejoint sa lumière */
    '    if ( vTuile.x >= 0.0 ) {',
    '      float face = max( 0.48 - 0.5 * N.y, 0.0 ), monts = haut < 500.0 ? 0.0 : 0.28 * smoothstep( 500.0, 1700.0, haut ) * smoothstep( 0.0, 12000.0, length( max( max( mCreux.xy - P.xz, P.xz - mCreux.zw ), vec2( 0.0 ) ) ) );',
    '      if ( face + monts > 0.0 ) {',
    '        float q = textureLod( uClarte, vec3( vUV, vTuile.x ), 5.0 ).r, r = clamp( q * q / 0.115, 1.4, 3.2 );',
    '        vec3 E = uSolE * ( 2.7 * r * ( face + monts ) * ( vec3( 1.12, 1.0, 0.80 ) + ( r - 1.4 ) * vec3( - 0.08, 0.0, 0.12 ) ) - face ) - uCielE * monts;',
    '        col += alb / ( 1.0 + 1.15 * alb ) * E * ( ( 1.0 - smoothstep( 0.0, 0.6, lum * ( 1.0 - 0.8 * ombre ) * dot( N, uLumDir ) ) ) * RECIPROCAL_PI );',
    '      }',
    '    }',
    '  }',
    /* pas d’écume au bord des lacs ni des fleuves, ni au pied des falaises que la maille adoucit ; ni là où, à 250 m à la ronde, la terre l’emporte sur la mer : un estuaire, une lagune, le fond d’une crique */
    '  if ( eau > 0.0 ) {',
    '    float abri = vTuile.x < 0.0 ? 0.0 : smoothstep( 2.0, 14.0, ( textureLod( uCouches, vec3( vUV, vTuile.x ), log2( 65536.0 / vCote ) ).r * 255.0 / 8.0 - 16.0 ) * vCote / 512.0 ), ferme = max( max( step( 0.05, abs( vHaut.y ) ), smoothstep( 3.0, 10.0, haut ) ), abri );',
    /* une eau fermée n’a pas de houle, et d’autant moins de vagues qu’elle est étroite : un fleuve luit au soleil, il ne crépite pas */
    '    mCalme = mix( 1.0, mix( 0.5, 0.06, smoothstep( -128.0, -30.0, d ) ), ferme );',
    '    col = mix( col, mer( rel.xz, dxz, V, dist, alb, min( d, -45.0 * ferme ), lum ), eau );',
    '  }',
    '  gl_FragColor = vec4( mBrume( col, rel, camY ), 1.0 );',
    '  #include <tonemapping_fragment>',
    '  #include <colorspace_fragment>',
    '}'
  ].join('\n');

  /* ================================================================== 4. le paysage */
  /* places : tuiles gardées dans la carte graphique (0,73 Mo chacune) ; portee : distance (m) où finissent les mailles de 32 m. Le nombre de triangles suit : au pire,
     au-dessus d’un grand aéroport et l’aile basse, 133 000 en éco, 196 000 en qualité normale et 233 000 en haute, sur les 250 000 permis */
  var QUALITES = { eco: { places: 48, portee: 2200, aniso: 4, tapis: 512, etages: 6, maille: 1.5 }, normale: { places: 56, portee: 3000, aniso: 8, tapis: 1024, etages: 6, maille: 1 }, haute: { places: 56, portee: 3400, aniso: 16, tapis: 1024, etages: 6, maille: 1 } };

  function creer(o) {
    var THREE = o.THREE || root.THREE, renderer = o.renderer, m = o.monde, E = o.sol, Q = QUALITES[o.qualite] || QUALITES.normale, G = o.glsl || m.glsl, U = o.uniformes || m.uniformes, O = E.origine || m.origine || { x: 0, z: 0 };
    var W = atelier(), aniso = Math.min(Q.aniso, renderer.capabilities.getMaxAnisotropy()), magas = magasin(THREE, renderer, Q.places, aniso), mort = false, croise = false, depuis = 9, minuterie = 0, preparations = 0, rideau = null;
    var B = E.base || m.base, D = quartiers(), R = D.rues, groupe = new THREE.Group(), jetables = [];
    groupe.name = 'europe-sol'; groupe.matrixAutoUpdate = false; R.caler(O);

    /* ---- une tuile entre dans la carte graphique ---- */
    function poser(t, k, etape) {
      if (etape === 0) magas.ecrireRelief(k, serrer(etendre(t.h, t.points, W.h), t.lac ? etendre(t.lac, t.points, W.e) : null, W.r));
      else if (etape === 1) pentes(etendre(t.h, t.points, W.h), t.C / 128, k);
      else if (etape === 2) couches(t, k);
      else if (t.photo) magas.photo(k, t.photo);
      return etape > 2;
    }
    function pentes(h, c, k) {
      var g = W.g, p = W.p, i, j, a, l = GRILLE, n = 0, m, e = 0.5 / c;
      for (j = 0, a = 0; j < l; j++) for (i = 0; i < l; i++, a++) {
        g[2 * a] = i === 0 ? (h[a + 1] - h[a]) * 2 * e : i === l - 1 ? (h[a] - h[a - 1]) * 2 * e : (h[a + 1] - h[a - 1]) * e;
        g[2 * a + 1] = j === 0 ? (h[a + l] - h[a]) * 2 * e : j === l - 1 ? (h[a] - h[a - l]) * 2 * e : (h[a + l] - h[a - l]) * e;
      }
      for (;;) {
        for (i = 0; i < l * l * 2; i++) p[i] = coder(g[i]);
        magas.ecrirePentes(k, n, l, p);
        if (++n > 6) break;
        m = l; l = l >> 1;
        for (j = 0, a = 0; j < l; j++) for (i = 0; i < l; i++, a += 2) { e = (2 * j * m + 2 * i) * 2; g[a] = 0.25 * (g[e] + g[e + 2] + g[e + 2 * m] + g[e + 2 * m + 2]); g[a + 1] = 0.25 * (g[e + 1] + g[e + 3] + g[e + 2 * m + 1] + g[e + 2 * m + 3]); }
      }
    }
    /* eau, bâti, bois et champs dans une seule texture de 128 × 128 ; les couches plus petites sont agrandies en douceur */
    function couches(t, k) {
      var s = W.c, l = CARTE, n = 0, i, j, a, b, e, q;
      function couche(v, cote, rang, force) {
        var i, j, a, x, y, x0, y0, u, w, p, r;
        if (!v) { for (a = rang; a < CARTE * CARTE * 4; a += 4) s[a] = rang ? 0 : 248; return; }
        r = cote / CARTE;
        for (j = 0, a = rang; j < CARTE; j++) {
          y = borne((j + 0.5) * r - 0.5, 0, cote - 1); y0 = Math.min(cote - 2, Math.floor(y)); w = y - y0;
          for (i = 0; i < CARTE; i++, a += 4) {
            if (r === 1) { s[a] = v[j * cote + i] * force; continue; }
            x = borne((i + 0.5) * r - 0.5, 0, cote - 1); x0 = Math.min(cote - 2, Math.floor(x)); u = x - x0; p = y0 * cote + x0;
            s[a] = ((v[p] * (1 - u) + v[p + 1] * u) * (1 - w) + (v[p + cote] * (1 - u) + v[p + cote + 1] * u) * w) * force + 0.5;
          }
        }
      }
      couche(t.eau, CARTE, 0, 8); couche(t.bati, t.batiCote || 64, 1, 17); couche(t.bois, 64, 2, 36); couche(t.champs, 64, 3, 36);
      for (;;) {
        magas.ecrireCouches(k, n, l, s);
        if (++n > 7) break;
        q = l * 4; l >>= 1;
        for (j = 0, a = 0; j < l; j++) for (i = 0, b = 2 * j * q; i < l; i++, b += 4) for (e = 0; e < 4; e++, a++, b++) s[a] = (s[b] + s[b + 4] + s[b + q] + s[b + q + 4] + 2) >> 2;
      }
    }

    var A = arbre({ base: B, sol: E, charge: o.charge, places: Q.places, portee: Q.portee, poser: poser, arrivee: function (N) { T.salir(N); } });
    var T = tapis({ THREE: THREE, renderer: renderer, magas: magas, monde: m, qualite: Q, origine: O, sol: E, arbre: A, quartiers: D, mer: U.uSolMer.value, soleil: function () { return U.uLumDir.value; }, nuit: function () { return U.uNuit.value; } });

    /* ---- les carreaux : une seule grille de 16 × 16 mailles et ses jupes, répétée ---- */
    var MAX = 512, sommets = [], indices = [], i, j;
    for (j = 0; j <= 16; j++) for (i = 0; i <= 16; i++) sommets.push(i, j, 0);
    for (j = 0; j < 16; j++) for (i = 0; i < 16; i++) { var a = j * 17 + i; indices.push(a, a + 17, a + 18, a, a + 18, a + 1); }
    function jupe(x, z, dx, dz, genre) {
      var n = sommets.length / 3, k, a, b;
      for (k = 0; k <= 16; k++) sommets.push(x + dx * k, z + dz * k, genre);
      for (k = 0; k < 16; k++) { a = (z + dz * k) * 17 + x + dx * k; b = (z + dz * (k + 1)) * 17 + x + dx * (k + 1); indices.push(a, b, n + k + 1, a, n + k + 1, n + k); }
    }
    jupe(0, 16, 0, -1, 1); jupe(16, 0, 0, 1, 1); jupe(0, 0, 1, 0, 2); jupe(16, 16, -1, 0, 2);
    var gSommets = new THREE.BufferAttribute(new Float32Array(sommets), 3), gIndices = new THREE.BufferAttribute(new Uint16Array(indices), 1), TRIANGLES = indices.length / 3;

    var propres = {
      uRelief: { value: magas.relief }, uPentes: { value: magas.pentes }, uCouches: { value: magas.couches }, uClarte: { value: magas.clarte }, uTeinte: { value: magas.teinte },
      uRayons: { value: A.rayons }, uMailles: { value: Q.portee }, ombre: true,
      uGrain: { value: [m.phase(57.3).value, m.phase(8.3, [0.616, -0.788, 0.788, 0.616]).value, m.phase(1.93, [0.31, 0.95, -0.95, 0.31]).value] }
    };
    for (var nom in T.uniformes) propres[nom] = T.uniformes[nom];
    var uniformes = m.uniformesSol ? m.uniformesSol(propres) : propres;
    var MONDE = [G.uniformes, G.ombreUniformes, G.solUniformes, G.brume, G.ombre, G.courbe].join('\n');
    function matiere(pres, creux) {
      var mat = new THREE.ShaderMaterial({ uniforms: uniformes, lights: pres, defines: { ETAGES: Q.etages, COTE_TAPIS: Q.tapis.toFixed(1), ETIRE: Math.min(12, Math.max(4, aniso)).toFixed(1) }, vertexShader: SOMMETS.replace('/*COURBE*/', G.courbe), fragmentShader: FRAGMENTS.replace('/*MONDE*/', MONDE + '\n' + G.creux + '\n' + G.mer + '\n' + G.terre) });
      if (pres) mat.defines.PRES = 1; if (creux) mat.defines.CREUX = 1;
      jetables.push(mat);
      return mat;
    }
    /* quatre dessins au plus : près ou loin, touchant ou non le rectangle de la zone */
    var lots = [];
    [[1, 0], [0, 0], [1, 1], [0, 1]].forEach(function (g) {
      var geo = new THREE.InstancedBufferGeometry(), t = [0, 1, 2].map(function () { var b = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4); b.setUsage(THREE.DynamicDrawUsage); return b; }), mesh;
      geo.setAttribute('position', gSommets); geo.setIndex(gIndices);
      geo.setAttribute('aLieu', t[0]); geo.setAttribute('aTuile', t[1]); geo.setAttribute('aCouches', t[2]); geo.instanceCount = 0;
      mesh = new THREE.Mesh(geo, matiere(!!g[0], !!g[1])); mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.receiveShadow = !!g[0]; mesh.renderOrder = g[0] ? 20 : 30;
      jetables.push(geo); groupe.add(mesh); lots.push({ mesh: mesh, geo: geo, t: t, n: 0 });
    });
    o.scene.add(groupe);

    /* ---- à chaque image ---- */
    var v = { X: 0, Y: 0, Z: 0, vx: 0, vz: 0, ax: 0, az: 0, bas: 0, point: 0.0015, plans: new Float32Array(16), large: new Float32Array(16), creux: null, plancher: 0 }, cadre = [0, 0, 0, 0], vu = false, M4 = new THREE.Matrix4(), PRES = 24000, presse = 0;
    /* les quatre plans de côté de la vue, comptés depuis la caméra ; marge : tangente élargie */
    function plans(camera, P, marge) {
      var e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, a = Math.tan(Math.min(1.45, Math.atan(1 / p[0]) + marge)), b = Math.tan(Math.min(1.45, Math.atan(1 / p[5]) + marge)), k, s, d, t;
      for (k = 0; k < 4; k++) { s = k & 1 ? -1 : 1; d = k < 2 ? 0 : 4; t = k < 2 ? a : b; P[4 * k] = s * e[d] - t * e[8]; P[4 * k + 1] = s * e[d + 1] - t * e[9]; P[4 * k + 2] = s * e[d + 2] - t * e[10]; P[4 * k + 3] = 0; }
    }
    /* jusqu’où l’image plonge sous l’horizon (radians), ses coins compris */
    function plongee(camera) {
      var e = camera.matrixWorld.elements, p = camera.projectionMatrix.elements, r = 0, i, j;
      for (i = -1; i < 2; i++) for (j = -1; j < 2; j++) r = Math.max(r, (e[9] - i / p[0] * e[1] - j / p[5] * e[5]) / Math.sqrt(1 + i * i / (p[0] * p[0]) + j * j / (p[5] * p[5])));
      return Math.asin(Math.min(1, r));
    }
    function partout(P) { for (var k = 0; k < 16; k++) P[k] = k % 4 === 3 ? 1 : 0; }
    function regarder(dt, camera) {
      var e = camera.matrixWorld.elements, X = e[12] + O.x, Z = e[14] + O.z, dx = X - v.X, dz = Z - v.Z, k, c = U.mCreux && U.mCreux.value;
      if (vu && dt > 0 && dx * dx + dz * dz < 4e6) { k = Math.min(1, dt * 1.5); v.vx += (dx / dt - v.vx) * k; v.vz += (dz / dt - v.vz) * k; } else v.vx = v.vz = 0;
      /* où l’on regarde, à plat (nul à la verticale). En douceur : un nez qui tremble ne fait rien redessiner. Mais plus de 45° d’un coup, c’est que l’on s’est retourné : la suite se presse,
         sans quoi le sol de près se dessinerait d’abord là où l’on ne regarde plus */
      k = vu && dt > 0 ? Math.max(0, 0.7 * (e[8] * e[8] + e[10] * e[10]) + v.ax * e[8] + v.az * e[10]) : 0; if (k > 0) presse = 3;
      k = vu && dt > 0 ? Math.min(1, dt * (2 + 20 * k)) : 1; v.ax += (-e[8] - v.ax) * k; v.az += (-e[10] - v.az) * k; v.bas += (plongee(camera) - v.bas) * k;
      if (U.uPixel) v.point = U.uPixel.value;
      v.X = X; v.Y = e[13]; v.Z = Z; vu = true;
      plans(camera, v.plans, 0); plans(camera, v.large, 0.2);
      v.creux = null;
      if (c && m.zonePleine) { cadre[0] = c.x + 40 + O.x; cadre[1] = c.y + 40 + O.z; cadre[2] = c.z - 40 + O.x; cadre[3] = c.w - 40 + O.z; v.creux = cadre; }
    }
    function dessiner(dt) {
      var k, N, s, c, i, g, n, l, x, z, M, q, cr = U.mCreux && U.mCreux.value, touche = cr && (!U.mCreuxK || U.mCreuxK.value > 0), a, b, d, h;
      A.montrer(v, dt);
      for (k = 0; k < 4; k++) lots[k].n = 0;
      if (ordre.length < A.nb) ordre = new Uint16Array(1024);
      for (k = 0; k < A.nb; k++) ordre[k] = k;
      var liste = ordre.subarray(0, A.nb); liste.sort(function (a, b) { return A.pD[a] - A.pD[b]; });
      for (k = 0; k < A.nb; k++) {
        i = liste[k]; N = A.pN[i]; s = A.pS[i]; c = N.C / 128; x = N.x0 + A.pI[i] * c; z = N.z0 + A.pJ[i] * c; l = 16 * s * c;
        g = A.pD[i] < PRES ? 0 : 1;
        if (touche && x - O.x < cr.z && x + l - O.x > cr.x && z - O.z < cr.w && z + l - O.z > cr.y) g += 2;
        g = lots[g]; n = g.n * 4; if (g.n >= MAX) continue; g.n++;
        a = g.t[0].array; b = g.t[1].array; d = g.t[2].array;
        a[n] = x - v.X; a[n + 1] = z - v.Z; a[n + 2] = s * c; a[n + 3] = s;
        b[n] = A.pI[i]; b[n + 1] = A.pJ[i]; b[n + 2] = N.n; b[n + 3] = N.mere && N.mere.k >= 0 ? 1 - N.arr : 0;
        M = N.mere; q = N.q; h = M && M.mere; if (h) q += 4 * M.q;
        d[n] = N.k; d[n + 1] = M ? M.k : -1; d[n + 2] = h ? h.k : -1; d[n + 3] = q;
      }
      for (k = 0; k < 4; k++) {
        g = lots[k]; g.geo.instanceCount = g.n; g.mesh.visible = g.n > 0;
        if (g.n) for (i = 0; i < 3; i++) { g.t[i].clearUpdateRanges(); g.t[i].addUpdateRange(0, g.n * 4); g.t[i].needsUpdate = true; }
      }
    }
    /* distance au sol le plus proche : celui du dessous, ou le versant d’à côté */
    function proche(x, y, z) {
      var d = y - E.hauteur(x, z), k, r, a, h;
      for (k = 0; k < 8; k++) { r = k & 1 ? 1400 : 500; a = k * Math.PI / 4; h = Math.max(0, y - E.hauteur(x + r * Math.cos(a), z + r * Math.sin(a))); d = Math.min(d, Math.sqrt(r * r + h * h)); }
      return d;
    }
    var ordre = new Uint16Array(1024), soleil = new THREE.Vector3(), nuit = false;
    /* le soleil a tourné, la nuit est tombée : le sol de près se redessine, une case après l’autre */
    function lumiere() {
      var n = U.uNuit.value > 0;
      if (n !== nuit || soleil.dot(U.uLumDir.value) < 0.997) { nuit = n; soleil.copy(U.uLumDir.value); T.dater(); }
    }

    var S = {
      groupe: groupe, arbre: A,
      maj: function (dt, camera) {
        var k, t;
        if (mort) return;
        dt = Math.min(dt || 0, 0.25); camera.updateMatrixWorld();
        regarder(dt, camera);
        depuis += dt;
        if (depuis > 0.15) { depuis = 0; v.plancher = croise ? 4 : 0; A.choisir(v); }
        /* une étape par image suffit en ligne droite. Quand il manque beaucoup de tuiles, une entière par image : une photo au plus, et pas plus de 3 ms. Le sol de près, lui, attend son tour ;
           pendant les trois secondes (« presse ») qui suivent un demi-tour, il se dessine cinq cases à la fois */
        for (k = 1, t = maintenant(); A.envoyer() && k < 5 && A.attente() > 4 && maintenant() - t < 3; k++) { /* l’étape suivante */ }
        lumiere(); presse -= dt;
        T.maj(v, proche(camera.position.x, v.Y, camera.position.z), dt, presse > 0 && k < 2 ? 5 : 2);
        dessiner(dt);
      },
      deplacer: function () { R.caler(O); },
      preparer: function (x, y, z, camera) {
        var debut = maintenant(), moi = ++preparations;
        return new Promise(function (ok) {
          rideau = ok;
          (function suite() {
            var t = maintenant(), fini;
            if (mort || moi !== preparations || renderer.getContext().isContextLost()) { ok(false); return; }          // une demande plus récente a pris la suite, ou l’écran est rendu : on a renoncé pendant le chargement
            if (camera) { camera.updateMatrixWorld(); regarder(0, camera); } else { v.X = x + O.x; v.Y = y; v.Z = z + O.z; v.vx = v.vz = v.ax = v.az = 0; v.bas = Math.PI / 2; vu = false; partout(v.large); partout(v.plans); }
            A.choisir(v); A.caler(); A.montrer(v, 0);
            while (A.envoyer() && maintenant() - t < 12) { /* derrière le rideau, on ne s’arrête pas à une photo */ }
            fini = A.attente() === 0; lumiere();
            if (fini || maintenant() - debut > 7000) fini = T.maj(v, proche(x, y, z), 1, 12, true) === 0 && fini;
            if (fini || maintenant() - debut > 12000) { A.caler(); dessiner(0); depuis = 0; ok(fini); return; }
            minuterie = setTimeout(suite, 15);
          })();
        });
      },
      croisiere: function (oui) { croise = !!oui; },
      stats: function () { var s = A.stats(), n = 0, a = 0, k; for (k = 0; k < 4; k++) { n += lots[k].n; if (lots[k].n) a++; } s.carreaux = n; s.triangles = n * TRIANGLES; s.appels = a; s.octets = magas.octets() + T.octets(); s.cases = T.faites(); return s; },
      detruire: function () {
        if (mort) return; mort = true; clearTimeout(minuterie); if (rideau) rideau(false);
        A.detruire(); o.scene.remove(groupe); jetables.forEach(function (x) { x.dispose(); }); T.detruire(); magas.detruire();
      }
    };
    return S;
  }

  GG.sim.europeSol = { creer: creer, arbre: arbre, qualites: QUALITES, bornes: bornes, portee: portee, baisse: baisse, etendre: etendre, serrer: serrer };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.europeSol;
})(typeof self !== 'undefined' ? self : globalThis);
