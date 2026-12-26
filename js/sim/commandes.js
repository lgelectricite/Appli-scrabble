/*
 * GGgames — jeux 3D : les commandes (docs/JEUX-3D.md, § 4.5).
 *
 *   var c = GG.sim.commandes.creer({ ecran, type:'avion'|'voiture', reglages, boutons, crans:{haut, bas} })
 *   c.lire(dt) → avion   : { tangage, roulis, lacet (−1..1), gaz 0..1, freins 0..1, actions:[ids], maintenus:{id:bool} }
 *                voiture : { direction (−1..1), gaz 0..1, freins 0..1, freinMain 0|1, actions, maintenus }
 *       (toujours le même objet, réutilisé : à lire tout de suite ; tangage > 0 = nez vers le haut)
 *   c.regler({inclinaison, inverse, sensibilite, gaucher, realiste | assistance})   c.etat(id, bool | 'texte')
 *   c.visible(bool)   c.gaz(v)   c.calibrer()   c.montrer(id, bool)   c.detruire()
 *   c.bute(id, bool)   au bout de sa course (volets sortis à fond…), le bouton pâlit      c.refuse(id)   il secoue la tête : non, rien à faire
 *
 * boutons : [{ id, icone, texte, nom, bascule, maintien, place, fixe, lever }] — icone : un nom de ICONES, ou un emoji ; nom : ce que dit le lecteur d'écran.
 *   place : 'haut' (à la suite de caméra et pause), 'sous' (juste dessous le dernier de cette rangée) ou [côté des gaz, bas, diamètre] ; fixe : sa place ne
 *   change pas, même au poste de pilotage ; lever : il agit quand le doigt se lève, comme « Pause » (ce qui s'ouvre ne reçoit pas cet appui).
 * Sans `boutons`, un avion reçoit BOUTONS_AVION. Identifiants d'actions, communs aux boutons, au clavier
 * et à la manette : 'train', 'volets+', 'volets-', 'freins' (maintien), 'camera', 'action', 'aerofreins',
 * 'inverseurs'. 'pause' ne passe pas par `actions` : il appelle ecran.pause() directement.
 *
 * INCLINAISON (js/sim/inclinaison.js, commande principale sur téléphone) : reglages.inclinaison vrai → le téléphone est le manche, les
 * pouces sont libres. Le manche tactile et sa zone disparaissent : glisser sur l'image fait regarder autour de soi. Un bouton « Centrer »
 * s'ajoute tout seul du côté de la main libre, avec le petit point qui montre l'ordre donné ; il rend aussi l'action 'centrer'.
 *   c.inclinaison   l'instance (n) : essai(ecran, n), n.muet()…   null si le module n'est pas chargé
 *   c.penche()      le téléphone est-il la commande en ce moment ?
 *   Passer reglages.avion ('cigale'…) et assistance : ils choisissent la course et la courbe (PROFILS).
 *
 * Place occupée (pour poser le HUD) : manche dans le coin bas gauche (≈ 190 px), manette des gaz et
 * boutons dans le coin bas droit (≈ 220 × 240 px), caméra et pause en haut à droite (≈ 130 × 66 px) ;
 * main gauche : les deux coins du bas sont échangés. Mode réaliste : palonnier en bas, au centre (190 × 44 px).
 * En inclinaison, coin de la main libre : « Centrer », et dessous les freins (assisté) ou le palonnier (réaliste ; les freins restent
 * alors sous le pouce des gaz, pour freiner et tenir l'axe en même temps) : ≈ 210 × 160 px. Le bas de l'image, au centre, est libre.
 *
 * VOITURE : deux pédales progressives, sous les pouces. On appuie n'importe où dessus : 60 % tout de suite ; le pouce monte : à fond ; il
 * descend : un filet. En inclinaison, le frein passe sous le pouce de l'autre main (le volant au doigt, lui, a besoin de cette place) ; le
 * frein à main se tient au-dessus du frein, les palettes + et − au-dessus des gaz. c.pedale(nom, bool) en retire une.
 * Clavier : flèches ou ZQSD, Espace (frein à main), A et E (rapports), K (klaxon), F (phares), C, Échap. Manette : gâchettes, A (frein à
 * main), gâchettes hautes (rapports), X (klaxon). Actions : 'monter', 'descendre', 'klaxon', 'phares', 'camera'.
 *
 * Clavier : flèches ou ZQSD (manche), A et E (palonnier), Page haut / Page bas (gaz), V et Maj+V (volets),
 * G (train), C (caméra), B (freins), Espace (action), M (carte, si le bouton existe), Échap ou P (pause).
 * Manette : stick gauche (manche), stick droit ou gâchettes hautes (palonnier), gâchettes (gaz),
 * A action, B freins, X train, Y caméra, croix haut / bas (volets), Start (pause).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* ---------- pictogrammes (dessins originaux, traits de 2 px sur 24) ---------- */
  function ic(d) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
  }
  var ICONES = {
    pause: ic('<path d="M8 5v14M16 5v14" stroke-width="3.4"/>'),
    camera: ic('<path d="M3 8.5h3.6L8.4 6h7.2l1.8 2.5H21V18H3z"/><circle cx="12" cy="13" r="3.3"/>'),
    train: ic('<path d="M4 5h16M12 5v8"/><circle cx="12" cy="17" r="3.6"/><path d="M8 5l4 5 4-5"/>'),
    'volets+': ic('<path d="M3 8c4-2.4 8-2.4 11 0"/><path d="M14 8l5 7"/><path d="M6 16h6M9 13v6"/>'),
    'volets-': ic('<path d="M3 8c4-2.4 8-2.4 11 0"/><path d="M14 8l6 1.6"/><path d="M6 16h6"/>'),
    freins: ic('<circle cx="12" cy="12" r="5"/><path d="M4.6 6.5a9.3 9.3 0 000 11M19.4 6.5a9.3 9.3 0 010 11"/>'),
    aerofreins: ic('<path d="M3 15h18"/><path d="M8 15l3-8M13 15l3-8"/>'),
    inverseurs: ic('<path d="M20 8H8a4 4 0 000 8h9"/><path d="M14 12.5l3.5 3.5L14 19.5"/>'),
    larguer: ic('<path d="M4 10a8 7 0 0116 0z"/><path d="M4 10l6.4 7M20 10l-6.4 7M12 10v7"/><rect x="9.6" y="17" width="4.8" height="4" rx=".8"/>'),
    eau: ic('<path d="M12 3.5c3.6 4.4 5.6 7.3 5.6 10a5.6 5.6 0 01-11.2 0c0-2.700 2-5.600 5.600-10z"/>'),
    fumee: ic('<path d="M3 17c3 0 3-3 6-3s3 3 6 3 3-3 6-3M3 11c3 0 3-3 6-3s3 3 6 3 3-3 6-3"/>'),
    colis: ic('<path d="M4 8l8-4 8 4v8l-8 4-8-4z"/><path d="M4 8l8 4 8-4M12 12v8"/>'),
    phares: ic('<path d="M10 6c5 0 6 3 6 6s-1 6-6 6z"/><path d="M2.500 8.500l4.500.8M2.500 12H7M2.500 15.500L7 14.700"/>'),
    klaxon: ic('<path d="M4 10v4h3l6 4V6L7 10z"/><path d="M16.500 9a4.500 4.500 0 010 6"/>'),
    carte: ic('<path d="M3 6.500l6-2.500 6 2.500 6-2.500v13.500l-6 2.500-6-2.500-6 2.500z"/><path d="M9 4v13.500M15 6.500V20"/>'),
    allure: ic('<path d="M4 6l7 6-7 6zM13 6l7 6-7 6z"/>'),
    frein: ic('<path d="M7 20l2-11h6l2 11"/><path d="M9.200 13h5.600"/>'),
    calibrer: ic('<circle cx="12" cy="12" r="7"/><path d="M12 2.500v5M12 16.500v5M2.500 12h5M16.500 12h5"/>')
  };

  var BOUTONS_AVION = [
    { id: 'train', icone: 'train', texte: 'Train' },
    { id: 'volets+', icone: 'volets+', texte: 'Volets', nom: 'Sortir les volets' },
    { id: 'volets-', icone: 'volets-', texte: 'Volets', nom: 'Rentrer les volets' },
    { id: 'freins', icone: 'freins', texte: 'Freins', maintien: true },
    { id: 'camera', icone: 'camera', texte: 'Vue' },
    { id: 'pause', icone: 'pause', texte: '' }
  ];
  var BOUTONS_VOITURE = [
    { id: 'freinmain', icone: 'freins', texte: 'Main', maintien: true },
    { id: 'camera', icone: 'camera', texte: 'Vue' },
    { id: 'pause', icone: 'pause', texte: '' }
  ];
  /* emplacements : [distance au bord côté gaz, distance au bas, diamètre], en unités (× --u) */
  var PLACES = {
    action: [84, 20, 72], freins: [164, 20, 56], train: [88, 104, 56],
    'volets-': [150, 82, 60], 'volets+': [150, 148, 60], aerofreins: [88, 168, 56], inverseurs: [228, 20, 56],
    freinmain: [124, 141, 56], klaxon: [192, 141, 56]
  };
  /* voiture inclinée : ce qui suit le frein sous l'autre pouce */
  var LIBRE_VOITURE = { freinmain: [16, 177, 56], klaxon: [110, 20, 56] };
  /* et, côté accélérateur, les deux palettes de la boîte manuelle : contre la pédale, sous le compteur ; au doigt, où les deux pédales se suivent, contre la seconde */
  var PALETTES = { monter: [104, 88, 56], descendre: [104, 24, 56] }, PALETTES_DOIGT = { monter: [206, 80, 56], descendre: [206, 18, 56] };
  /* en inclinaison, côté main libre : [distance au bord, distance au bas, diamètre] ; assisté, puis réaliste (palonnier dessous) */
  var LIBRE_MAIN = [{ centrer: [16, 98, 66], freins: [16, 18, 66] }, { centrer: [16, 84, 66] }];
  var CENTRER = { id: 'centrer', icone: '', texte: 'Centrer' };
  var LIBRES = [[88, 168, 56], [216, 84, 56], [228, 20, 56], [216, 148, 56], [152, 212, 56]];

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }

  /* La réponse du manche : morte au centre, douce au début, franche au bout.
     d : déplacement −1..1 ; zone : part morte ; droite : part droite de la réponse, plus elle est grande, moins le centre est doux. */
  function courbe(d, zone, droite) {
    var s = d < 0 ? -1 : 1, a = Math.abs(d);
    if (a <= zone) return 0;
    a = Math.min(1, (a - zone) / (1 - zone));
    droite = droite || 0.42;
    return s * (droite * a + (1 - droite) * a * a * a);
  }
  /* La part droite du doigt, pour le tangage « réaliste » : la loi de vol est déjà douce au centre (loiRealiste, avion-vol.js), un peu moins pour ces deux avions si vifs. */
  var DROIT = { cigale: 0.65, mistral: 0.42 };

  /* Orientation du téléphone → inclinaison de l'image, en degrés.
     angle : celui de l'écran, plus 90 si l'image est tournée en CSS.
     roulis > 0 : volant tourné à droite ; assiette : 0 = écran dressé, 90 = à plat. */
  function inclinaisonDe(beta, gamma, angle, sortie) {
    var r = Math.PI / 180, cb = Math.cos(beta * r), sb = Math.sin(beta * r), cg = Math.cos(gamma * r), sg = Math.sin(gamma * r);
    // le « haut » du monde, vu dans le repère du téléphone (x à droite, y en haut, z vers l'œil)
    var ux = -cb * sg, uy = sb, uz = cb * cg, a = angle * r, ca = Math.cos(a), sa = Math.sin(a);
    var d = ux * ca - uy * sa, h = ux * sa + uy * ca; // droite et haut de l'image
    sortie.roulis = -Math.asin(borne(d, -1, 1)) / r;
    sortie.assiette = Math.atan2(uz, h) / r;
    return sortie;
  }

  function creer(o) {
    var ecran = o.ecran, type = o.type === 'voiture' ? 'voiture' : 'avion';
    var R = { inclinaison: false, inverse: false, sensibilite: 1, gaucher: false, realiste: false };
    var boutons = {}, retire = [], tenus = {}, vivant = true, montre = true, u = 1;
    var files = [[], []], file = 0;
    var S = type === 'avion'
      ? { tangage: 0, roulis: 0, lacet: 0, gaz: 0, freins: 0, actions: files[1], maintenus: tenus }
      : { direction: 0, gaz: 0, freins: 0, freinMain: 0, actions: files[1], maintenus: tenus };

    var el = document.createElement('div');
    el.className = 'sim-cmd ' + type;
    ecran.el.appendChild(el);

    function ecoute(cible, t, f, opt) {
      cible.addEventListener(t, f, opt);
      retire.push(function () { cible.removeEventListener(t, f, opt); });
    }
    function cree(cls, parent) {
      var d = document.createElement('div');
      d.className = cls;
      (parent || el).appendChild(d);
      return d;
    }
    function vibre(t) { try { GG.haptic(t); } catch (e) {} }
    function agit(id) {
      if (id === 'pause') { ecran.pause(!ecran.enPause, 'bouton'); return; }
      if (ecran.enPause) return;
      if (id === 'centrer') calibrer();
      if (files[file].length < 12) files[file].push(id);
    }

    /* Un doigt par commande : chaque zone suit SON pointeur jusqu'au bout, où qu'il aille
       (capture), et se relâche si le système le lui prend (appel, geste, notification). */
    var pris = [];
    function suivi(cible, debut, bouge, fin) {
      var id = null, moi = { lache: function () { if (id !== null) { id = null; fin(true); } } };
      pris.push(moi);
      ecoute(cible, 'pointerdown', function (e) {
        if (id !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
        id = e.pointerId;
        e.preventDefault();
        e.stopPropagation();
        try { cible.setPointerCapture(id); } catch (x) {}
        debut(ecran.point(e), e);
      });
      ecoute(cible, 'pointermove', function (e) { if (e.pointerId === id) bouge(ecran.point(e), e); });
      function leve(e) {
        if (e.pointerId !== id) return;
        id = null;
        fin(e.type !== 'pointerup');
      }
      ecoute(cible, 'pointerup', leve);
      ecoute(cible, 'pointercancel', leve);
      ecoute(cible, 'lostpointercapture', leve);
      return moi;
    }
    function lacheTout() { pris.forEach(function (p) { p.lache(); }); touches = {}; }

    /* ---------- le manche : il naît sous le pouce ---------- */
    var zone = cree('sim-zone'), base = cree('sim-manche'), rond = cree('sim-manche-point', base);
    var M = { actif: false, x0: 0, y0: 0, x: 0, y: 0, dx: 0, dy: 0, rayon: 62 };
    function poseManche(x, y) { base.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)'; }
    function repos() { // sa place d'attente, bien visible au départ
      var x = R.gaucher ? ecran.l - ecran.marges.d - 104 * u : ecran.marges.g + 104 * u;
      poseManche(x, ecran.h - ecran.marges.b - 104 * u);
      rond.style.transform = 'translate(0,0)';
    }
    function majManche(p) {
      var r = M.rayon / borne(R.sensibilite || 1, 0.4, 2), dx = p.x - M.x0, dy = p.y - M.y0, d = Math.sqrt(dx * dx + dy * dy);
      // le doigt sort largement du cercle : la base le suit, on peut toujours repartir dans l'autre sens
      if (d > M.rayon * 1.35) {
        var k = (d - M.rayon * 1.35) / d;
        M.x0 += dx * k; M.y0 += dy * k;
        dx = p.x - M.x0; dy = p.y - M.y0; d = M.rayon * 1.35;
        poseManche(M.x0, M.y0);
      }
      M.dx = courbe(borne(dx / r, -1, 1), 0.07);
      M.dy = courbe(borne(dy / r, -1, 1), 0.07, type === 'avion' && R.realiste ? DROIT[R.avion] || 0.8 : 0);
      var v = d > M.rayon ? M.rayon / d : 1;
      rond.style.transform = 'translate(' + (dx * v).toFixed(1) + 'px,' + (type === 'voiture' ? '0' : (dy * v).toFixed(1)) + 'px)';
    }
    var zoneM = suivi(zone, function (p) {
      M.actif = true; M.x0 = p.x; M.y0 = p.y; M.dx = M.dy = 0;
      base.classList.add('actif');
      poseManche(p.x, p.y);
      majManche(p);
    }, majManche, function () {
      M.actif = false; M.dx = M.dy = 0;
      base.classList.remove('actif');
      repos();
    });

    /* ---------- la manette des gaz ---------- */
    var G = { v: 0, el: null, y0: 0, v0: 0, t0: 0, bouge: false, haut: 200, cible: -1, cran: 0 };
    var P = null, V = null; // palonnier, pédales
    function poseGaz() {
      if (!G.el) return;
      G.plein.style.transform = 'scaleY(' + Math.max(0.001, G.v).toFixed(3) + ')';
      G.main.style.transform = 'translateY(' + (-(G.v * G.course)).toFixed(1) + 'px)';
      G.dit.textContent = G.v >= 1 ? G.max : G.v <= 0 ? G.min : Math.round(G.v * 100) + ' %';
      G.el.setAttribute('aria-valuenow', String(Math.round(G.v * 100)));
    }
    function changeGaz(v, aimant) {
      v = borne(v, 0, 1);
      if (aimant) { if (v > 0.955) v = 1; else if (v < 0.04) v = 0; } // les deux crans
      var cran = v >= 1 ? 1 : v <= 0 ? -1 : 0;
      if (cran !== G.cran) { if (cran && aimant) vibre('medium'); G.cran = cran; if (G.el) G.el.classList.toggle('max', cran === 1); }
      if (v === G.v) return;
      G.v = v;
      poseGaz();
    }
    if (type === 'avion') {
      G.max = (o.crans && o.crans.haut) || 'Plein gaz';
      G.min = (o.crans && o.crans.bas) || 'Ralenti';
      G.el = cree('sim-gaz');
      G.el.innerHTML = '<div class="sim-gaz-rail"><i class="sim-gaz-plein"></i><b></b><b></b><b></b></div><div class="sim-gaz-main"><i></i></div><div class="sim-gaz-dit"></div>';
      G.el.setAttribute('role', 'slider');
      G.el.setAttribute('aria-label', 'Manette des gaz');
      G.el.setAttribute('aria-valuemin', '0'); G.el.setAttribute('aria-valuemax', '100');
      G.plein = G.el.querySelector('.sim-gaz-plein'); G.main = G.el.querySelector('.sim-gaz-main'); G.dit = G.el.querySelector('.sim-gaz-dit');
      suivi(G.el, function (p) {
        G.y0 = p.y; G.v0 = G.v; G.t0 = Date.now(); G.bouge = false; G.cible = -1;
        G.el.classList.add('actif');
      }, function (p) {
        // glisser : déplacement relatif, la puissance ne saute jamais sous le doigt
        if (!G.bouge && Math.abs(p.y - G.y0) < 6) return;
        if (!G.bouge) { G.bouge = true; G.y0 += p.y < G.y0 ? -6 : 6; } // le seuil se déduit, sans à-coup
        changeGaz(G.v0 + (G.y0 - p.y) / G.course, true);
        // au bout de la course, on se recale : redescendre agit tout de suite
        if (G.v0 + (G.y0 - p.y) / G.course > 1 || G.v0 + (G.y0 - p.y) / G.course < 0) { G.v0 = G.v; G.y0 = p.y; }
      }, function (annule) {
        G.el.classList.remove('actif');
        // simple appui : la manette rejoint l'endroit touché
        if (!annule && !G.bouge && Date.now() - G.t0 < 350) {
          var bas = ecran.h - ecran.marges.b - G.bas - 14 * u;
          G.cible = borne((bas - G.y0) / G.course, 0, 1);
          if (G.cible > 0.9) G.cible = 1; else if (G.cible < 0.1) G.cible = 0;
        }
      });
      /* ---------- le palonnier (mode réaliste) ---------- */
      P = { v: 0, el: cree('sim-palonnier'), x0: 0, actif: false };
      P.el.innerHTML = '<span>Palonnier</span><i></i>';
      P.main = P.el.querySelector('i');
      suivi(P.el, function (p) { P.x0 = p.x; P.actif = true; P.el.classList.add('actif'); }, function (p) {
        var d = borne((p.x - P.x0) / (62 * u), -1, 1);
        P.v = courbe(d, 0.06);
        P.main.style.transform = 'translateX(' + (d * 66 * u).toFixed(1) + 'px)';
      }, function () { P.v = 0; P.actif = false; P.el.classList.remove('actif'); P.main.style.transform = ''; });
    } else {
      /* ---------- les pédales (voiture) ---------- */
      V = { gaz: 0, frein: 0, el: {} };
      [['gaz', 'Gaz'], ['frein', 'Frein']].forEach(function (x) {
        var d = cree('sim-pedale ' + x[0]), y0 = 0, n0 = 0;
        d.innerHTML = '<i></i><span>' + x[1] + '</span>';
        V.el[x[0]] = d;
        function dose(v) { // un petit coup sous le doigt à fond et en bas : on sent la course sans la regarder
          var c = v >= 1 ? 2 : v <= 0.12 ? 1 : 0;
          V[x[0]] = v; d.firstChild.style.transform = 'scaleY(' + v.toFixed(3) + ')';
          if (c !== n0) { n0 = c; if (c) vibre('light'); }
        }
        suivi(d, function (p) { y0 = p.y; n0 = 0; d.classList.add('actif'); dose(0.6); }, function (p) { dose(borne(0.6 + (y0 - p.y) / (125 * u), 0.12, 1)); }, function () { n0 = 0; dose(0); d.classList.remove('actif'); });
      });
    }

    /* ---------- les boutons ronds ---------- */
    function poseBoutons() {
      var cote = R.gaucher ? 'left' : 'right', autre = R.gaucher ? 'right' : 'left', mg = R.gaucher ? 'var(--sa-g)' : 'var(--sa-d)', mlibre = R.gaucher ? 'var(--sa-d)' : 'var(--sa-g)';
      var MAIN = penche() ? type === 'voiture' ? LIBRE_VOITURE : LIBRE_MAIN[R.realiste ? 1 : 0] : null;
      var libres = LIBRES.slice(), pris2 = {};
      Object.keys(boutons).forEach(function (id) { if (PLACES[id]) pris2[PLACES[id].join()] = 1; });
      libres = libres.filter(function (p) { return !pris2[p.join()]; });
      /* avion de ligne, écran bas : la tirette du tableau finit à 73 u + 52 px du haut ; « Aérof. » (ou « Inv. ») et « Train » descendent d’autant dans leur colonne, vide dessous */
      var haut = 0, glisse = boutons.aerofreins && !R.gaucher ? Math.max(0, 241 * u + 107 - (ecran.h - ecran.marges.h - ecran.marges.b)) : 0;
      Object.keys(boutons).forEach(function (id) {
        var b = boutons[id], s = b.el.style, p;
        s.left = s.right = s.top = s.bottom = '';
        if (id === 'pause' || id === 'camera' || b.d.place === 'haut' || b.d.place === 'sous') {
          var sous = b.d.place === 'sous', rang = id === 'pause' ? 0 : id === 'camera' ? 1 : sous ? 1.13 + haut : 2 + haut++; // « sous » laisse sa place au bouton du tableau
          s.top = 'calc(var(--sa-h) + ' + ((sous ? 72 : 10) * u) + 'px)';
          s.right = 'calc(var(--sa-d) + ' + ((14 + rang * 62) * u).toFixed(1) + 'px)';
          if (b.d.fixe) { s.setProperty('top', s.top, 'important'); s.setProperty('right', s.right, 'important'); s.setProperty('bottom', 'auto', 'important'); s.setProperty('left', 'auto', 'important'); }
          p = [0, 0, 54];
        } else if (MAIN && MAIN[id]) { // sous le pouce de la main libre
          p = MAIN[id];
          s[autre] = 'calc(' + mlibre + ' + ' + (p[0] * u).toFixed(1) + 'px)';
          s.bottom = 'calc(var(--sa-b) + ' + (p[1] * u).toFixed(1) + 'px)';
        } else {
          p = (b.d.place && b.d.place.length === 3 && b.d.place) || type === 'voiture' && (penche() ? PALETTES : PALETTES_DOIGT)[id] || PLACES[id] || libres.shift() || [280, 20, 56];
          s[cote] = 'calc(' + mg + ' + ' + (p[0] * u).toFixed(1) + 'px)';
          s[autre] = '';
          s.bottom = 'calc(var(--sa-b) + ' + (p[1] * u - (p[0] === 88 ? glisse : 0)).toFixed(1) + 'px)';
        }
        s.width = s.height = Math.max(52, p[2] * u).toFixed(1) + 'px';
      });
    }
    var listeB = (o.boutons || (type === 'avion' ? BOUTONS_AVION : BOUTONS_VOITURE)).filter(function (d) { return d.id !== 'centrer'; });
    if (GG.sim.inclinaison) { if (type === 'voiture') listeB.push({ id: 'centrer', icone: '', texte: 'Centrer', place: 'haut' }); else listeB.push(CENTRER); }
    listeB.forEach(function (d) {
      var b = document.createElement('button');
      b.type = 'button';
      b.tabIndex = -1;
      b.className = 'sim-rond' + (d.id === 'action' ? ' grand' : '');
      b.setAttribute('data-id', d.id);
      b.setAttribute('aria-label', d.nom || d.texte || (d.id === 'pause' ? 'Pause' : d.id));
      b.innerHTML = '<span class="sim-rond-ic"></span><span class="sim-rond-tx"></span>';
      if (ICONES[d.icone]) b.firstChild.innerHTML = ICONES[d.icone]; else b.firstChild.textContent = d.id === 'centrer' ? '' : d.icone || '•';
      b.lastChild.textContent = d.texte || '';
      if (!d.texte) b.classList.add('muet');
      el.appendChild(b);
      boutons[d.id] = { el: b, d: d, on: false };
      suivi(b, function () {
        b.classList.add('appui');
        vibre('light');
        if (d.maintien) { tenus[d.id] = true; agit(d.id); } else if (d.id !== 'pause' && !d.lever) agit(d.id);
      }, function () {}, function (annule) {
        b.classList.remove('appui');
        if (d.maintien) tenus[d.id] = false;
        if ((d.id === 'pause' || d.lever) && !annule) agit(d.id); // au lever : le doigt ne traverse pas la fenêtre qui s'ouvre
      });
    });

    function place() {
      u = borne(ecran.h / 400, 0.88, 1.25);
      el.style.setProperty('--u', u.toFixed(3));
      el.classList.toggle('gaucher', !!R.gaucher);
      el.classList.toggle('realiste', !!R.realiste);
      M.rayon = 62 * u;
      if (G.el) {
        G.bas = 18 * u;
        var hauteur = borne(ecran.h - ecran.marges.h - ecran.marges.b - Math.max(100 * u, 52 * u + Math.max(52, 54 * u) + 2), 150, 250 * u);      /* son mot, au-dessus, s’arrête sous « Pause » */
        if (R.gaucher) hauteur = Math.max(150, Math.min(hauteur, ecran.h - ecran.marges.h - ecran.marges.b - G.bas - 98));      /* le carton d’étape est de ce côté-là, juste au-dessus */
        G.el.style.height = hauteur.toFixed(1) + 'px';
        G.course = hauteur - 28 * u;
        poseGaz();
      }
      poseBoutons();
      if (!M.actif) repos();
      el.classList.toggle('penche', penche());
    }

    /* ---------- clavier ---------- */
    var touches = {}, K = { t: 0, r: 0, l: 0 };
    var FLECHES = { ArrowUp: 'haut', ArrowDown: 'bas', ArrowLeft: 'gauche', ArrowRight: 'droite', PageUp: 'plus', PageDown: 'moins' };
    var CODES = { KeyW: 'haut', KeyS: 'bas', KeyA: 'gauche', KeyD: 'droite', KeyQ: 'palG', KeyE: 'palD' }; // place des touches ZQSD, A, E
    function surTouche(e, bas) {
      var c = e.target;
      if (c && /^(INPUT|TEXTAREA|SELECT)$/.test(c.tagName) && c.type !== 'range') return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      var k = FLECHES[e.key] || CODES[e.code];
      if (type === 'voiture') {
        var a = k === 'palG' ? 'descendre' : k === 'palD' ? 'monter' : e.code === 'KeyK' ? 'klaxon' : e.code === 'KeyF' ? 'phares' : e.key === ' ' && !ecran.enPause ? 'freinmain' : '';
        if (a) { e.preventDefault(); if (a === 'freinmain') { tenus.freinmain = bas; if (boutons.freinmain) boutons.freinmain.el.classList.toggle('appui', bas); } else if (bas && !e.repeat) agit(a); return; }
        if (/^[bvg]$/i.test(e.key)) return;
      }
      if (k) { touches[k] = bas; e.preventDefault(); return; }
      var t = String(e.key).toLowerCase(), id = null;
      if (t === 'b') { tenus.freins = bas; if (boutons.freins) boutons.freins.el.classList.toggle('appui', bas); if (!bas) return; id = 'freins'; }
      if (!bas) return;
      if (t === 'v') id = e.shiftKey ? 'volets-' : 'volets+';
      else if (t === 'g') id = 'train';
      else if (t === 'c') id = 'camera';
      else if (t === 'm' && boutons.carte) id = 'carte';
      else if (t === ' ' && !(ecran.enPause && c && c.tagName === 'BUTTON')) id = 'action';
      else if (t === 'escape' || t === 'p') id = 'pause';
      if (!id) return;
      e.preventDefault();
      if (!e.repeat) agit(id);
    }
    ecoute(root, 'keydown', function (e) { surTouche(e, true); });
    ecoute(root, 'keyup', function (e) { surTouche(e, false); });
    ecoute(root, 'blur', lacheTout);

    /* ---------- manette de jeu ---------- */
    var Mb = {}, axes = { x: 0, y: 0, l: 0, gaz: 0, frein: 0, la: false };
    var PADS = { 0: 'action', 2: 'train', 3: 'camera', 9: 'pause', 12: 'volets+', 13: 'volets-' };
    var PADS_V = { 2: 'klaxon', 3: 'camera', 4: 'descendre', 5: 'monter', 9: 'pause', 12: 'phares' };
    function lireManette() {
      axes.x = axes.y = axes.l = axes.gaz = axes.frein = 0; axes.la = false;
      var gs = navigator.getGamepads ? navigator.getGamepads() : null, g = null, i;
      if (!gs) return;
      for (i = 0; i < gs.length; i++) if (gs[i] && gs[i].connected && gs[i].axes.length >= 2) { g = gs[i]; break; }
      if (!g) return;
      axes.la = true;
      axes.x = courbe(g.axes[0] || 0, 0.12); axes.y = courbe(g.axes[1] || 0, 0.12, type === 'avion' && R.realiste ? DROIT[R.avion] || 0.8 : 0);          /* comme au doigt : la loi de vol est déjà douce au centre */
      var b = g.buttons;
      function v(n) { return b[n] ? b[n].value : 0; }
      axes.l = borne(courbe(g.axes[2] || 0, 0.15) + (v(5) - v(4)), -1, 1);
      axes.gaz = v(7); axes.frein = v(6);
      if (type === 'voiture') { // A : frein à main ; X : klaxon ; gâchettes hautes : rapports ; Y, Start : comme partout
        for (var q in PADS_V) { var vu = v(q) > 0.5, neuve = vu && !Mb[q]; Mb[q] = vu; if (neuve) agit(PADS_V[q]); }
        if ((v(0) > 0.5) !== !!Mb.a) { Mb.a = v(0) > 0.5; tenus.freinmain = Mb.a; }
        return;
      }
      for (var n in PADS) {
        var on = v(n) > 0.5;
        var neuf = on && !Mb[n];
        Mb[n] = on;
        if (neuf) agit(PADS[n]);
      }
      if ((v(1) > 0.5) !== !!Mb.b) { Mb.b = v(1) > 0.5; tenus.freins = Mb.b; if (Mb.b) agit('freins'); }
    }
    var guet = setInterval(function () { // en pause, la boucle dort : Start doit quand même réveiller
      if (ecran.enPause && vivant && navigator.getGamepads) lireManette();
    }, 160);

    /* ---------- inclinaison du téléphone ---------- */
    var n = GG.sim.inclinaison ? GG.sim.inclinaison.creer({ type: type, reglages: R }) : null, point = n ? GG.sim.inclinaison.repere(ecran, boutons.centrer.el.firstChild) : null;
    var SN = { roulis: 0, tangage: 0, direction: 0, vivant: false, centre: false, brut: { roulis: 0, assiette: 0, tenue: 0 } };
    function calibrer() { if (n) n.centrer(); }
    function penche() { return !!n && !!R.inclinaison; }
    function brancheInclinaison(oui) {
      if (!n) return;
      if (oui !== n.branche()) { if (oui) n.brancher(ecran); else n.debrancher(); }
      point.visible(oui);
      boutons.centrer.el.classList.toggle('cache', !oui);
      if (oui) zoneM.lache(); // un doigt resté sur le manche ne le garde pas
    }

    /* ---------- lecture, une fois par image ---------- */
    function vers(v, cible, vite, lent, dt) { // rampe : aller et retour à des vitesses différentes
      var p = (cible === 0 || (cible > 0) !== (v > 0) ? lent : vite) * dt;
      return v < cible ? Math.min(cible, v + p) : Math.max(cible, v - p);
    }
    var lissT = 0, lissR = 0;
    function lire(dt) {
      dt = dt > 0 ? Math.min(dt, 0.1) : 0;
      lireManette();
      if (n && n.branche()) { n.lire(null, SN); point.maj(SN); }
      var bas = (touches.bas ? 1 : 0) - (touches.haut ? 1 : 0), dr = (touches.droite ? 1 : 0) - (touches.gauche ? 1 : 0);
      K.t = vers(K.t, bas, 2.2, 5, dt); K.r = vers(K.r, dr, 2.6, 5.5, dt);
      K.l = vers(K.l, (touches.palD ? 1 : 0) - (touches.palG ? 1 : 0), 2.2, 5, dt);
      var filtre = false, t, r; // t > 0 : on tire (vers le bas de l'écran)
      if (M.actif) { t = M.dy; r = M.dx; }
      else if (axes.x || (axes.y && type === 'avion')) { t = axes.y; r = axes.x; }
      else if (K.r || (K.t && type === 'avion')) { t = K.t; r = K.r; } // au volant, les flèches des pédales ne prennent pas la direction
      else if (n && n.branche()) { filtre = true; t = R.inverse ? -SN.tangage : SN.tangage; r = SN.roulis; } else { t = 0; r = 0; }
      // un soupçon de lissage : ni tremblement du doigt, ni retard sensible
      var k = 1 - Math.exp(-dt / 0.045);
      if (filtre) { lissT = t; lissR = r; } // déjà filtré, et prédit : un lissage de plus ne ferait que du retard
      else { lissT += (t - lissT) * k; lissR += (r - lissR) * k; }
      if (Math.abs(lissT) < 0.002 && !t) lissT = 0;
      if (Math.abs(lissR) < 0.002 && !r) lissR = 0;
      if (type === 'avion') {
        S.tangage = R.inverse ? -lissT : lissT;
        S.roulis = lissR;
        S.lacet = borne(P.v + K.l + axes.l, -1, 1);
        var dg = (touches.plus ? 1 : 0) - (touches.moins ? 1 : 0) + axes.gaz - axes.frein;
        if (Math.abs(dg) > 0.05) { G.cible = -1; changeGaz(G.v + dg * 0.5 * dt, false); }
        else if (G.cible >= 0) {
          var ecart = G.cible - G.v, pas = 1.6 * dt;
          changeGaz(Math.abs(ecart) <= pas ? G.cible : G.v + (ecart > 0 ? pas : -pas), false);
          if (G.v === G.cible) { G.cible = -1; vibre('light'); }
        }
        S.gaz = G.v;
        S.freins = tenus.freins ? 1 : 0;
      } else {
        S.direction = lissR;
        S.gaz = vers(S.gaz, touches.haut ? 1 : Math.max(V.gaz, axes.gaz), 5, 7, dt);
        S.freins = vers(S.freins, touches.bas ? 1 : Math.max(V.frein, axes.frein), 6, 9, dt);
        S.freinMain = tenus.freinmain ? 1 : 0;
      }
      S.actions = files[file];
      file = 1 - file;
      files[file].length = 0;
      return S;
    }

    var finTaille = ecran.surTaille(place);
    var c = {
      el: el,
      lire: lire,
      regler: function (r) {
        for (var k in r) if (r[k] !== undefined) R[k] = r[k];
        if (r && r.assistance) R.realiste = r.assistance === 'realiste';
        if (P && !R.realiste) P.v = 0;
        if (n) n.regler(R);
        brancheInclinaison(!!R.inclinaison);
        if (ecran.l) place();
      },
      etat: function (id, v) {
        var b = boutons[id];
        if (!b) return;
        if (typeof v === 'string') { if (b.tx !== v) { b.tx = v; b.el.lastChild.textContent = v; b.el.classList.toggle('muet', !v); } }
        else if (b.on !== !!v) { b.on = !!v; b.el.classList.toggle('on', b.on); if (b.d.bascule) b.el.setAttribute('aria-pressed', String(b.on)); }
      },
      montrer: function (id, v) { if (boutons[id]) boutons[id].el.classList.toggle('cache', !v); },
      refuse: function (id) {
        var b = boutons[id]; if (!b) return;
        clearTimeout(b.non); b.el.classList.remove('non'); void b.el.offsetWidth; b.el.classList.add('non');
        b.non = setTimeout(function () { b.el.classList.remove('non'); }, 450); /* sinon la secousse repart toute seule au retour d’une vue */
      },
      bute: function (id, v) { var b = boutons[id]; v = !!v; if (!b || !!b.bute === v) return; b.bute = v; b.el.classList.toggle('bute', v); b.el.setAttribute('aria-disabled', String(v)); },
      visible: function (v) {
        if (montre === !!v) return;
        montre = !!v;
        el.classList.toggle('cache', !montre);
        if (!montre) lacheTout();
      },
      gaz: function (v) { if (v === undefined) return G.v; G.cible = -1; changeGaz(v, false); return G.v; },
      calibrer: calibrer,
      capteur: SN, // la dernière lecture de l'inclinaison (brut.roulis en degrés), pour tenir l'horizon dans la même image
      pedale: function (nom, oui) { if (V && V.el[nom]) V.el[nom].classList.toggle('cache', !oui); },
      inclinaison: n, // pour essai(ecran, cmd.inclinaison), muet()…
      penche: penche,
      detruire: function () {
        if (!vivant) return;
        vivant = false;
        clearInterval(guet);
        brancheInclinaison(false);
        retire.forEach(function (f) { f(); });
        retire = [];
        if (finTaille) finTaille();
        if (point) point.detruire();
        if (el.parentNode) el.parentNode.removeChild(el);
      }
    };
    c.regler(o.reglages || {});
    return c;
  }

  GG.sim.commandes = {
    creer: creer, ICONES: ICONES, BOUTONS_AVION: BOUTONS_AVION, BOUTONS_VOITURE: BOUTONS_VOITURE,
    _courbe: courbe, _inclinaison: inclinaisonDe
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.commandes;
})(typeof self !== 'undefined' ? self : globalThis);
