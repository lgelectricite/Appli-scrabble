/*
 * GGgames — jeux 3D : l'écran de jeu (docs/JEUX-3D.md, § 4.4).
 *
 *   var e = GG.sim.ecran.ouvrir({ titre, surQuitter(cause), surPause(oui, cause) [, qualite, reglages, compteur, rendu] })
 *   e.el, e.canvas, e.hud, e.l, e.h (taille logique, l ≥ h), e.renderer, e.qualite, e.echelle, e.tourne
 *   e.boucle(fn(dt, t))   e.pause(oui)   e.enPause   e.point(evt [, sortie]) → {x, y}   e.capture()   e.fermer()
 * Compléments :
 *   GG.sim.ecran.disponible() → {ok, gpu, texte}       WebGL présent ? (texte : quoi dire sinon)
 *   GG.sim.ecran.oublie()     oublie ce que l'on a mesuré du téléphone (le joueur vient de choisir lui-même une qualité)
 *   e.qualite   le budget : textures, relief, ombres, modèles ('eco' | 'normale' | 'haute')
 *   e.finesse   la netteté : points par image et lissage. Les deux vont ensemble, sauf sur iPhone et iPad en « Auto » (voir choisirImage)
 *   ouvrir({ surReprendre(), peutReprendre() → '' | 'vol' | 'debut' })   image perdue en route : un bouton pour repartir, en plus allégé ; motReprise, motGarde : les mots du jeu, à la place de « Reprendre le vol » et « Votre vol est gardé »
 *   GG.sim.ecran.preparer({titre, sousTitre, astuces, fond (HTML), surAnnuler}) → e   à appeler DANS le geste « Décoller » :
 *        plein écran + paysage tout de suite, avec l'écran de chargement ; le prochain ouvrir() reprend cet écran
 *   e.chargement(part 0..1, texte) / e.chargement(false)   le voile s'efface seul à la première image de boucle()
 *   e.panneau({titre, texte, boutons:[{texte, genre:'jeu'|'danger'|'', action}]}) → {fermer()}
 *   e.surTaille(fn(l, h))   e.marges {h, d, b, g}  encoches en pixels, dans le repère paysage
 *        (et en CSS : var(--sa-h), var(--sa-d), var(--sa-b), var(--sa-g))
 *   e.ips  images par seconde mesurées
 *   ouvrir({ surPanne(cause) })   l'image est perdue, ou le jeu a planté : la carte est là, au jeu de se taire (sons, voix)
 *   e.sansMesure(oui)   ces images-là ne disent rien du téléphone (une carte par-dessus la 3D, le temps accéléré) : la netteté ne bouge pas
 *
 * Toute la 3D vit dans #sim-plein, par-dessus l'appli. Toujours en paysage : plein
 * écran + verrou d'orientation quand le téléphone l'accepte, sinon le contenu est
 * tourné d'un quart de tour (le haut de l'image est alors le bord droit du
 * téléphone). e.point() rend des coordonnées justes dans les deux cas.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  /* pile du bouton retour : la même que dans charge.js (qui est là en temps normal) */
  if (!GG.sim.surRetour) {
    var pile = [];
    GG.sim.surRetour = function (fn) {
      pile.push(fn);
      return function () { var i = pile.indexOf(fn); if (i !== -1) pile.splice(i, 1); };
    };
    GG.sim.retour = function () {
      for (var i = pile.length - 1; i >= 0; i--) { var ok = false; try { ok = pile[i](); } catch (e) {} if (ok) return true; }
      return false;
    };
  }

  /* pixels par pixel CSS (mini, maxi) et nombre maximal de points par image */
  var NIVEAUX = {
    eco: { min: 0.6, max: 1, points: 7e5 },
    normale: { min: 0.75, max: 1.6, points: 1.5e6 },
    haute: { min: 1, max: 2, points: 3.2e6 }
  };
  var ORDRE = ['eco', 'normale', 'haute'];
  /* « -2 » : ce qu'un téléphone avait appris avant la version 67 ne compte plus. Le jeu de voitures faisait tomber la page par sa faute (voir
     premierSommet), et l'image en restait allégée pour un mois, celle de l'avion comprise */
  var CLE = 'gg-sim-mesure-2', TEMOIN = 'gg-sim-temoin-2', JOUR = 864e5;
  try { localStorage.removeItem('gg-sim-mesure'); localStorage.removeItem('gg-sim-temoin'); } catch (e) { /* stockage fermé : rien à oublier */ }
  var essai = null, courant = null;

  function lis(cle) { try { return JSON.parse(localStorage.getItem(cle) || 'null'); } catch (e) { return null; } }
  function ecris(cle, v) { try { localStorage.setItem(cle, JSON.stringify(v)); } catch (e) {} }

  /* ---------- WebGL est-il là, et avec quelle puce ? ---------- */
  function disponible() {
    if (essai) return essai;
    var c = document.createElement('canvas'), gl = null, gpu = '';
    try { gl = c.getContext('webgl2') || c.getContext('webgl'); } catch (e) { gl = null; }
    if (gl) {
      try {
        var x = gl.getExtension('WEBGL_debug_renderer_info');
        gpu = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
      } catch (e2) {}
      try { var p = gl.getExtension('WEBGL_lose_context'); if (p) p.loseContext(); } catch (e3) {}
    }
    var r = { ok: !!gl, gpu: gpu, texte: gl ? '' : 'Ce navigateur n’affiche pas la 3D (WebGL est absent ou désactivé). ' +
      'Essayez avec Chrome ou Safari à jour, ou redémarrez le téléphone.' };
    if (gl) essai = r; // une absence peut être passagère : on redemandera
    return r;
  }

  /* premier choix de qualité : puce graphique, mémoire, cœurs, et ce qu'on a mesuré la dernière fois */
  function choisirQualite(gpu, nav) {
    nav = nav || (typeof navigator !== 'undefined' ? navigator : {});
    var mem = nav.deviceMemory || 4, coeurs = nav.hardwareConcurrency || 4, q = 'normale', m;
    if (/swiftshader|llvmpipe|software|basic render/i.test(gpu)) q = 'eco';
    else if ((m = gpu.match(/adreno[^0-9]*(\d{3})/i))) q = +m[1] < 616 ? 'eco' : +m[1] >= 650 ? 'haute' : 'normale';
    else if (/immortalis|xclipse/i.test(gpu)) q = 'haute';
    else if ((m = gpu.match(/mali-([tg]?)(\d{2,3})/i))) {
      var n = +m[2];
      q = m[1].toLowerCase() !== 'g' || n === 31 || n === 51 || n === 52 ? 'eco' : (n >= 77 && n < 100) || n >= 610 ? 'haute' : 'normale';
    } else if (/powervr.*(ge|sgx|g6)/i.test(gpu)) q = 'eco';
    else if (/apple|nvidia|geforce|radeon|iris|arc/i.test(gpu)) q = 'haute';
    if (mem <= 2 || coeurs <= 2) q = 'eco';
    else if (mem <= 4 && q === 'haute' && !/apple/i.test(gpu)) q = 'normale';
    return auPlus(q, appris(gpu).max);
  }
  function rang(q) { return ORDRE.indexOf(q); }
  function auPlus(q, max) { return max && rang(q) > rang(max) ? max : q; }

  /* ce que l'on a appris de ce téléphone : { max (il peinait), memoire (il a coupé) }. Une lenteur s'oublie en une semaine (il faisait
     peut-être chaud ce jour-là), une coupure en un mois. regle : ce qu'on disait « trop lent » avant la version 84 ne compte plus, un iPhone
     bridé à 30 images par seconde y passait pour l'être */
  function appris(gpu) {
    var v = lis(CLE), t = Date.now(), a = { max: null, memoire: null };
    if (!v || v.gpu !== gpu) return a;
    if (v.regle === 2 && rang(v.max) !== -1 && t - v.quand < 7 * JOUR) { a.max = v.max; a.quand = v.quand; }
    if (rang(v.memoire) !== -1 && t - v.coupe < 30 * JOUR) { a.memoire = v.memoire; a.coupe = v.coupe; }
    return a;
  }
  function apprend(gpu, cle, q) {
    var a = appris(gpu); a.gpu = gpu; a.regle = 2; a[cle] = q; a[cle === 'max' ? 'quand' : 'coupe'] = Date.now();
    ecris(CLE, a);
  }
  function oublie() { try { localStorage.removeItem(CLE); } catch (e) {} }
  function dessous(q) { return ORDRE[Math.max(0, rang(q) - 1)]; }

  /*
   * Budget et finesse. Un iPhone a une puce rapide et peu de mémoire : Safari ferme la page, sans un mot, quand une appli dépasse
   * son compte. En « Auto », il garde donc toute la finesse, avec les textures du budget « normale ». « Max » reste au choix du joueur.
   * Un téléphone qui a coupé en plein vol repart plus léger, quel que soit le réglage.
   */
  function choisirImage(choix, gpu, nav, ios) {
    var auto = !NIVEAUX[choix], q = auto ? choisirQualite(gpu, nav) : choix, m = appris(gpu).memoire, r = { auto: auto, qualite: q, finesse: q };
    if (auto && ios && q === 'haute') r.qualite = 'normale';
    if (m && rang(r.qualite) > rang(m)) { r.qualite = m; if (r.finesse === 'haute') r.finesse = 'normale'; }
    return r;
  }
  /* le témoin : posé quand la 3D démarre, redaté toutes les huit secondes, effacé quand elle se ferme bien. Encore là au lancement suivant,
     l'appli n'étant pas passée à l'arrière-plan : la page est tombée en plein vol, ou bien le joueur a balayé l'appli (l'iPhone n'a pas toujours
     le temps de nous le dire). Une page tombée est rechargée aussitôt : née moins de 25 s après le dernier signe de vie, c'est elle.
     Plus tard, c'est un doute : il en faut deux de suite, sans vol bien fini entre les deux, pour alléger l'image. */
  var doute = false, plusLeger = false;                             /* plusLeger : la dernière image perdue, ou la page tombée, a fait baisser la qualité */
  function temoinTrouve(gpu, naissance) {
    var t = lis(TEMOIN), p = root.performance, d;
    poseTemoin(null); doute = false;
    if (!t || t.fond || t.gpu !== gpu || rang(t.qualite) === -1 || !(Date.now() - t.quand < 7 * JOUR)) return false;
    d = (naissance || p && (p.timeOrigin || p.timing && p.timing.navigationStart) || t.quand) - t.quand;
    if (d < -1000) return false;                                      /* cette page était déjà là : le témoin vient d'un autre onglet */
    if (d > 25000 && !t.doute) { doute = true; return false; }
    plusLeger = rang(t.qualite) > 0;
    apprend(gpu, 'memoire', dessous(t.qualite));
    return true;
  }
  function poseTemoin(t) { if (t) ecris(TEMOIN, t); else try { localStorage.removeItem(TEMOIN); } catch (e) {} }

  /*
   * Safari dessine avec Metal, qui prend les valeurs « flat » au premier sommet d'un triangle ; WebGL les veut au dernier. Safari réécrit donc
   * les indices de chaque dessin « flat », et réserve à chaque fois la place du dessin plus tout ce qui le précède dans son tampon. Avec les
   * centaines de morceaux de la route, cela faisait plus d'un gigaoctet par image : l'iPhone fermait la page. En lui disant que le premier
   * sommet convient, plus rien n'est réécrit. Règle qui va avec : une valeur « flat » est la même aux trois sommets du triangle.
   */
  function premierSommet(gl) {
    var x = null;
    try { x = gl && gl.getExtension('WEBGL_provoking_vertex'); if (x) x.provokingVertexWEBGL(x.FIRST_VERTEX_CONVENTION_WEBGL); } catch (e) { x = null; }
    return !!x;
  }

  function div(cls, parent) {
    var d = document.createElement('div');
    d.className = cls;
    if (parent) parent.appendChild(d);
    return d;
  }
  function iOS() {
    return /iP(hone|ad|od)/.test(navigator.platform || '') || (/Mac/.test(navigator.platform || '') && navigator.maxTouchPoints > 1);
  }

  /*
   * Garder l'écran allumé. L'iPhone n'a le vrai verrou que depuis iOS 16.4 dans Safari, et 18.4 pour une appli posée sur l'écran d'accueil
   * (avant, la demande est acceptée et l'écran s'éteint quand même). Or on vole à l'inclinaison sans jamais toucher l'écran. Pour ceux-là :
   * une vidéo noire de huit secondes, avec une piste son silencieuse. Ni « loop » ni « muted » : le téléphone ne retient l'écran que pour
   * une vraie lecture, image et son ; on revient donc soi-même au début.
   */
  var VEILLE = 'data:video/mp4;base64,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';
  function sansVerrou(nav, page) {
    nav = nav || navigator;
    var m = /OS (\d+)_(\d+)/.exec(nav.userAgent || ''), v = m ? +m[1] + m[2] / 100 : 'cookieStore' in (page || root) ? 99 : 0;      /* un iPad se présente comme un Mac et tait sa version : le magasin de cookies est arrivé avec la 18.4 */
    return !nav.wakeLock || !!nav.standalone && v < 18.04;
  }
  /* de quoi garder l'écran allumé tant que utile() le dit : tiens() le demande, lache() le rend, encore() redemande quand un doigt se lève. ou : l'élément qui porte la vidéo */
  function eveil(ou, utile) {
    var film = null, sommeil = null, demande = false, refus = -1e9;
    function joue() {
      if (!film) {
        film = document.createElement('video');
        film.setAttribute('playsinline', ''); film.setAttribute('title', 'Écran allumé'); film.setAttribute('aria-hidden', 'true');
        film.disableRemotePlayback = true; film.src = VEILLE;
        film.style.cssText = 'position:absolute;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none';
        film.addEventListener('timeupdate', function () { if (film && film.currentTime > 6) film.currentTime = 0.1; });
        film.addEventListener('ended', tiens);                        /* page figée deux secondes au mauvais moment : il est allé au bout, on le relance. Jamais « loop » : Safari ne retient pas l'écran pour un film en boucle */
        ou.insertBefore(film, ou.firstChild);
      }
      /* il a une piste son : en partant, il met en pause la musique du menu. On la relance ; elle, ne l'arrête pas */
      if (film.paused) { try { var p = film.play(); if (p && p.then) p.then(function () { if (GG.sfx) GG.sfx.unlock(); }).catch(function () {}); } catch (x) {} }
    }
    function rends() { if (sommeil) { try { sommeil.release(); } catch (x) {} sommeil = null; } }
    function tiens() {
      if (document.hidden || !utile()) return;
      if (iOS() && sansVerrou()) { joue(); return; }
      if (sommeil || demande || !navigator.wakeLock) return;
      demande = true;                                                     /* une seule demande en route : le clic de « Reprendre » arrive ici deux fois */
      try {
        navigator.wakeLock.request('screen').then(function (w) {
          demande = false;
          if (!utile()) { w.release(); return; }
          sommeil = w;
          w.addEventListener('release', function () { if (sommeil === w) sommeil = null; });
        }).catch(function () { demande = false; refus = Date.now(); });
      } catch (x) { demande = false; }
    }
    return {
      tiens: tiens, encore: function () { if (Date.now() - refus > 3000) tiens(); },
      lache: function () { if (film) film.pause(); rends(); },
      fin: function () {
        rends();
        if (film) { try { film.pause(); film.removeAttribute('src'); film.load(); } catch (x) {} film = null; }
      }
    };
  }
  /* Hors d'une partie aussi, l'écran reste allumé le temps qu'il faut : un téléchargement que l'on attend, un salon où l'on s'attend. Chacun dit son
     nom et sa raison ; le jeu 3D, tant qu'il est ouvert, s'en charge seul. On ne rend qu'au bout de deux secondes : un téléchargement se fait souvent en
     plusieurs temps, et un iPhone en iOS 16 ne redonne rien sans un doigt posé à l'instant */
  var raisons = {}, menus = null, repit = 0;
  function attendu() { return !courant && Object.keys(raisons).length > 0; }
  function tenir(nom, oui) {
    if (oui) raisons[nom] = true; else delete raisons[nom];
    if (oui && !menus) {
      menus = eveil(document.body, attendu);
      document.addEventListener('visibilitychange', menus.tiens);
      ['click', 'pointerup', 'touchend'].forEach(function (n) { document.addEventListener(n, menus.encore); });
    }
    clearTimeout(repit);
    if (menus) { if (attendu()) menus.tiens(); else repit = setTimeout(function () { if (!attendu()) menus.lache(); }, 2000); }
  }

  /* ================================================================
   * Résolution dynamique : on mesure par fenêtres d'une quarantaine
   * d'images, et la netteté ne se juge que par comparaison. Trop lent :
   * on baisse, le temps de deux fenêtres ; si rien n'y gagne (iPhone
   * bridé à 30 images/s par l'économie d'énergie ou la chaleur, images
   * qui sautent, processeur à la peine), on la rend, et l'on n'insiste
   * plus : une demi-minute, puis le double à chaque essai inutile. Si
   * cela y gagne, on remonte voir une fois avant d'y croire : un creux
   * passager ferait croire la même chose. Fluide : on essaie de temps en
   * temps un peu plus net, et on le garde si cela ne coûte rien ; de même
   * quand baisser n'a rien donné : ce n'est pas la netteté qui coûte.
   * Bridé, on essaie de loin en loin bien plus bas (2 min, puis le double) :
   * la bride levée ne se voit pas tant que l'image ne tient pas dans 16,7 ms.
   * .lent : ce téléphone peine pour de bon et sans relâche (au plus bas, ou
   * trois minutes de suite à plus de 36 ms), la prochaine partie s'ouvre un
   * cran plus léger ; une bride à 30 images/s n'en est pas une preuve.
   *   tour      le rythme visé : 16,7 ms, ou 33,3 s'il ne sait pas mieux
   *   etape     0 rien, 1 essai plus bas, 2 retour en haut, 3 essai plus haut, 4 bridé : l'est-il encore ?
   *   H, B      la netteté de départ, celle du bas ; mH, mB leurs images (ms)
   *   ordinaire une image d'ordinaire, à la netteté du moment (ms)
   * ================================================================ */
  var TOUR = 1000 / 60;
  function Regulateur(min, max) {
    this.min = min; this.max = max; this.plafond = max;
    this.v = Math.max(min, Math.min(max, max * 0.9)); this.lent = 0;
    this.temps = 0; this.n = 0; this.somme = 0; this.vives = 0; this.trente = 0; this.passe = 0;
    this.tour = TOUR; this.etape = 0; this.k = 0; this.a = 0; this.ordinaire = 0; this.lourdes = 0; this.tiedes = 0;
    this.H = 0; this.B = 0; this.mH = 0; this.mB = 0;
    this.repos = 0; this.attente = 30000; this.monte = 6000; this.attenteHaut = 30000;
    this.vain = false; this.mieux = 0; this.sonde = 0; this.attenteSonde = 120000; // baisser n'a rien donné ; la dernière fenêtre sous 36 ms ; le prochain essai de l'étape 4
  }
  /* dt en millisecondes ; renvoie true si l'échelle a changé */
  Regulateur.prototype.image = function (dt) {
    if (!(dt > 0) || dt > 400) return false; // un accroc (chargement, notification) ne compte pas
    this.temps += dt;
    if (this.passe > 0) { this.passe--; return false; } // changer de netteté coûte une image ou deux : elles non plus
    this.n++; this.somme += dt; if (dt < 25) this.vives++; if (dt < 38) this.trente++;
    if (this.n < 40 && this.somme < 900) return false;
    var m = this.somme / this.n, vives = this.vives / this.n, trente = this.trente / this.n, avant = this.v;
    this.n = this.somme = this.vives = this.trente = 0;
    if (this.tour > TOUR && vives > 0.3) { this.tour = TOUR; this.attente = 30000; this.repos = this.temps; } // des images plus vives : la bride est levée
    if (this.etape) { this.k++; this.a += m; if (this.k > 1) this.conclut(this.a / 2, vives, trente); }
    else this.surveille(m, vives, trente);
    if (m < 36) this.mieux = this.temps; else if (this.temps - this.mieux > 180000) this.lent = 8;
    if (Math.abs(this.v - avant) < 0.004) { this.v = avant; return false; }
    this.passe = 2; return true;
  };
  Regulateur.prototype.essaie = function (etape, v) { this.etape = etape; this.k = this.a = 0; this.v = v; };
  Regulateur.prototype.bride = function () { this.tour = 2 * TOUR; this.lourdes = 0; this.sonde = this.temps + this.attenteSonde; };
  Regulateur.prototype.surveille = function (m, vives, trente) {
    var T = this.tour, v = this.v, tiede;
    if (m < 36) this.lent = 0;
    this.ordinaire = this.ordinaire ? 0.6 * this.ordinaire + 0.4 * m : m;
    this.tiedes = m > 1.12 * T ? this.tiedes + 1 : 0; tiede = this.tiedes > 7; // un peu lent, mais depuis longtemps
    if (m > 1.25 * T || tiede) {
      this.lourdes++;
      if (v < this.plafond - 1e-6 && (this.vain || v <= this.min + 1e-6) && this.temps >= this.monte && (T > TOUR || vives >= 0.1 || trente < 0.5)) {
        this.mH = this.ordinaire; this.H = v; this.essaie(3, Math.min(this.plafond, v * 1.12)); // plus net ne coûtera peut-être rien
      } else if (v <= this.min + 1e-6) {
        if (T === TOUR && this.lourdes > 1 && vives < 0.1 && trente > 0.5) this.bride(); // rien de plus bas à essayer
        else if (m > 36 && trente < 0.5) this.lent += T > TOUR ? 0.25 : 1;
      }
      else if (this.temps >= this.repos && (this.lourdes > 1 || tiede || m > 1.8 * T)) {
        this.mH = this.lourdes > 1 || tiede ? this.ordinaire : m; this.H = v; this.tiedes = 0;
        this.B = Math.max(this.min, Math.min(0.9 * v, Math.max(0.7 * v, v * Math.sqrt(0.92 * T / this.mH)))); // ce qu'il faudrait si tout venait des points
        this.essaie(1, this.B);
      }
    } else {
      this.lourdes = 0; this.lent = 0;
      if (T > TOUR && v > this.min + 1e-6 && this.temps >= this.sonde) { this.mH = this.ordinaire; this.H = v; this.essaie(4, Math.max(this.min, 0.7 * v)); }
      else if (v < this.plafond - 1e-6 && this.temps >= this.monte) { this.mH = this.ordinaire; this.H = v; this.essaie(3, Math.min(this.plafond, v * 1.12)); }
    }
  };
  Regulateur.prototype.reste = function (v, m) { this.etape = 0; this.lourdes = 0; this.v = v; this.ordinaire = m; };
  Regulateur.prototype.conclut = function (m, vives, trente) {
    var T = this.tour, trop = this.mH - T;
    if (this.etape === 4) {
      if (T === TOUR) { this.mB = m; this.essaie(2, this.H); } // des images vives : plus de bride ; reste à voir ce qui tient en haut
      else { this.reste(this.H, 0); this.attenteSonde = Math.min(480000, 2 * this.attenteSonde); this.sonde = this.temps + this.attenteSonde; }
    } else if (this.etape === 1) {
      this.mB = m;
      if ((this.vain = this.mH - m < 0.35 * trop)) { // baisser n'aide pas : ce n'est pas la carte graphique
        this.reste(this.H, 0);
        if (T === TOUR && vives < 0.1 && trente > 0.5) this.bride();
        else { this.repos = this.temps + this.attente; this.attente = Math.min(240000, 2 * this.attente); }
        if (this.mH > 38 && trente < 0.5) this.lent += 4;
      } else if (this.mH > 2 * T && m < 0.75 * this.mH && m > 0.9 * this.mH * this.B * this.B / this.H / this.H) { this.reste(this.B, m); this.monte = this.temps + this.attenteHaut; } // sans conteste, et pas plus que ne le peuvent les points (un chargement qui finit)
      else this.essaie(2, this.H);
    } else if (this.etape === 2) {
      if (m - this.mB > 0.35 * trop) { this.reste(this.B, this.mB); this.monte = this.temps + this.attenteHaut; }
      else { this.reste(this.H, m); this.repos = this.temps + 5000; }
    } else if (m - this.mH < 0.07 * T) { this.reste(this.v, m); this.monte = this.temps + 5000; this.attenteHaut = Math.max(30000, this.attenteHaut / 2); }
    else { this.reste(this.H, 0); this.monte = this.temps + this.attenteHaut; this.attenteHaut = Math.min(240000, 2 * this.attenteHaut); }
  };

  /* ================================================================
   * L'écran
   * ================================================================ */
  function creer(o) {
    var e = { l: 0, h: 0, tourne: false, enPause: false, qualite: 'normale', echelle: 1, ips: 0, marges: { h: 0, d: 0, b: 0, g: 0 } };
    var opts = o, ouvert = true, attente = true, retire = [], tailles = [], visibleRetour = null;
    var image = 0, fn = null, t = 0, dernier = 0, voulu = false, etapePlein = 0;
    var regul = null, compteur = null, ccN = 0, ccT = 0, panneaux = [], panneauPause = null, mort = false;
    var defil = { x: root.pageXOffset || 0, y: root.pageYOffset || 0 }, avantFocus = document.activeElement;

    /* ---- le DOM ---- */
    var el = document.getElementById('sim-plein');
    if (el && el.parentNode) el.parentNode.removeChild(el);
    el = document.createElement('div');
    el.id = 'sim-plein';
    el.setAttribute('role', 'application');
    el.setAttribute('aria-label', o.titre || 'Jeu en trois dimensions');
    var cadre = div('sim-cadre', el);
    var canvas = document.createElement('canvas');
    canvas.className = 'sim-canvas';
    cadre.appendChild(canvas);
    var hud = div('sim-hud', cadre);
    var voile = div('sim-voile', cadre);
    voile.innerHTML = '<div class="sim-voile-fond" aria-hidden="true"></div><div class="sim-voile-bas">' +
      '<div class="sim-voile-titre"></div><div class="sim-voile-sous"></div>' +
      '<div class="sim-jauge" role="progressbar" aria-valuemin="0" aria-valuemax="100"><i></i></div>' +
      '<div class="sim-voile-etat" aria-live="polite"></div><div class="sim-voile-astuce"></div>' +
      '<button type="button" class="sim-btn sim-voile-annule" hidden>Annuler</button></div>';
    document.body.appendChild(el);
    document.body.classList.add('sim-ouvert');
    e.el = cadre; e.racine = el; e.canvas = canvas; e.hud = hud; e.renderer = null;

    function ecoute(cible, type, f, opt) {
      if (!cible || !cible.addEventListener) return;
      cible.addEventListener(type, f, opt);
      retire.push(function () { cible.removeEventListener(type, f, opt); });
    }

    /* ---- taille et rotation ---- */
    var ori = GG.sim.inclinaison ? GG.sim.inclinaison.orienteur() : null, relire = 0;
    e.orienteur = ori; e.angleImage = 0; e.angleCss = 0;
    function horloge() { return (root.performance ? performance.now() : Date.now()) / 1000; }
    var sonde = div('sim-sonde', cadre); // mesure les encoches (padding = env(...))
    function mesure() {
      if (!ouvert) return;
      var W = el.clientWidth || root.innerWidth, H = el.clientHeight || root.innerHeight;
      if (!W || !H) return;
      var css = H > W ? 90 : 0, l = css ? H : W, h = css ? W : H, tr = css ? 'translate(' + W + 'px, 0) rotate(90deg)' : 'none';
      if (ori) { // l'image reste fixe par rapport au téléphone, même si le système tourne la page
        ori.page(W, H, GG.sim.inclinaison.angleEcran(), horloge());
        css = ori.css; l = ori.l; h = ori.h; tr = ori.transform;
        clearTimeout(relire);
        if (ori.enAttente) relire = setTimeout(mesure, 60);
      }
      var change = l !== e.l || h !== e.h || css !== e.angleCss;
      e.l = l; e.h = h; e.tourne = css % 180 !== 0; e.angleCss = css; e.angleImage = ori ? ori.image : css;
      cadre.style.width = l + 'px';
      cadre.style.height = h + 'px';
      cadre.style.transform = tr;
      el.classList.toggle('tourne', css === 90); el.classList.toggle('tourne-180', css === 180); el.classList.toggle('tourne-270', css === 270);
      el.classList.toggle('petit', h < 380); el.classList.toggle('trapu', h < 520); el.classList.toggle('mince', l < 620);      /* petit : les boutons se serrent ; trapu : pause et bilan passent en largeur (tous les téléphones couchés) */
      try {
        var cs = getComputedStyle(sonde);
        e.marges.h = parseFloat(cs.paddingTop) || 0; e.marges.d = parseFloat(cs.paddingRight) || 0;
        e.marges.b = parseFloat(cs.paddingBottom) || 0; e.marges.g = parseFloat(cs.paddingLeft) || 0;
      } catch (x) {}
      if (!change) return;
      if (e.renderer) {
        bornes();
        e.renderer.setPixelRatio(e.echelle);
        e.renderer.setSize(l, h, false);
      }
      for (var i = 0; i < tailles.length; i++) { try { tailles[i](l, h); } catch (y) { console.error(y); } }
      if (e.renderer && fn && (e.enPause || !image)) redessine();
    }
    var prevu = 0;
    function mesurePlusTard() {
      cancelAnimationFrame(prevu);
      prevu = requestAnimationFrame(mesure);
      setTimeout(mesure, 260); // certains téléphones annoncent la rotation avant de l'avoir faite
    }
    ecoute(root, 'resize', mesurePlusTard);
    ecoute(root, 'orientationchange', mesurePlusTard);
    ecoute(root.visualViewport, 'resize', mesurePlusTard);

    var pt = { x: 0, y: 0 };
    e.point = function (evt, sortie) {
      var s = sortie || pt, r = el.getBoundingClientRect(), cx = evt.clientX - r.left, cy = evt.clientY - r.top;
      if (ori) ori.point(cx, cy, s); else if (e.tourne) { s.x = cy; s.y = r.width - cx; } else { s.x = cx; s.y = cy; }
      return s;
    };
    e.surTaille = function (f) {
      tailles.push(f);
      if (e.l) f(e.l, e.h);
      return function () { var i = tailles.indexOf(f); if (i !== -1) tailles.splice(i, 1); };
    };

    /* ---- gestes du navigateur : coupés ici, et seulement ici ---- */
    function coupe(x) { if (x.cancelable !== false && !(x.target && x.target.closest && x.target.closest('.sim-defile'))) x.preventDefault(); }
    ['touchmove', 'gesturestart', 'gesturechange', 'dblclick', 'contextmenu', 'selectstart', 'dragstart'].forEach(function (n) {
      ecoute(el, n, coupe, { passive: false });
    });
    ecoute(el, 'touchstart', function (x) { // évite loupe, sélection et zoom ; les boutons gardent leur clic
      if (x.cancelable && !(x.target.closest && x.target.closest('button, input, a, .sim-defile'))) x.preventDefault();
    }, { passive: false });
    ecoute(root, 'wheel', function (x) { if (x.ctrlKey) x.preventDefault(); }, { passive: false });

    /* ---- plein écran et orientation ---- */
    function enPlein() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
    function verrouille() {
      try {
        var p = screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape');
        if (p && p.catch) p.catch(function () {});
      } catch (x) {}
      mesurePlusTard();
    }
    e.plein = function () { // à appeler pendant un geste ; sans effet (ni gêne) si le téléphone refuse
      if (!ouvert || iOS()) return;
      voulu = true;
      if (enPlein()) { verrouille(); return; }
      var d = document.documentElement, f = d.requestFullscreen || d.webkitRequestFullscreen;
      if (!f) return;
      try {
        var p = f.call(d, { navigationUI: 'hide' });
        if (p && p.then) p.then(verrouille, function () {}); else verrouille();
      } catch (x) {}
    };
    function surPlein() {
      mesurePlusTard();
      if (enPlein()) { etapePlein = 1; return; }
      // sorti du plein écran par le geste retour : on met en pause plutôt que de laisser l'avion filer
      if (etapePlein && ouvert && !attente && !e.enPause) pause(true, 'plein-ecran');
      etapePlein = 0;
    }
    ecoute(document, 'fullscreenchange', surPlein);
    ecoute(document, 'webkitfullscreenchange', surPlein);

    /* ---- écran allumé : demandé dans le geste « Décoller », et redemandé au premier toucher si le téléphone a dit non ---- */
    var repos = false, eveille = eveil(cadre, function () { return ouvert && !e.enPause && !repos; });       /* une pause oubliée laisse le téléphone s'éteindre */
    function veille() { eveille.tiens(); }
    /* la partie est finie, sa carte est là : le téléphone a le droit de s'éteindre, jusqu'à ce que l'on touche un bouton. repos(false) : le jeu repart sans que personne ait touché cet écran-ci */
    e.repos = function (oui) { repos = oui !== false; if (repos) eveille.lache(); else veille(); };
    ecoute(el, 'click', function (ev) { if (repos && !(ev.target.closest && ev.target.closest('button'))) return; repos = false; veille(); });
    ['pointerup', 'touchend'].forEach(function (n) { ecoute(el, n, eveille.encore); });      /* la scène et les leviers ne font pas de clic : le doigt qui se lève compte aussi. Après un refus (batterie faible), pas à chaque doigt */
    var revenu = -1e9;                                                /* quand l'appli est revenue devant */
    var dVie = 0;
    function signeDeVie() { var n = Date.now(); if (n - dVie > 8000) { dVie = n; temoin(document.hidden); } }
    function temoin(fond) { if (e.renderer && !mort) poseTemoin({ gpu: e.gpu, qualite: e.qualite, quand: Date.now(), fond: fond, doute: doute }); }
    ecoute(document, 'visibilitychange', function () {
      temoin(document.hidden);
      if (document.hidden) { if (!attente) pause(true, 'cache'); } else { revenu = Date.now(); veille(); mesurePlusTard(); dernier = 0; }
    });
    ecoute(root, 'pagehide', function () { temoin(true); if (!attente) pause(true, 'cache'); });
    ecoute(root, 'pageshow', function () { if (!document.hidden) temoin(false); });
    ecoute(root, 'blur', function () { temoin(true); });      /* le sélecteur d'applis de l'iPhone : le prochain signe de vie remet le témoin */

    /* ---- le voile de chargement ---- */
    function texteDe(sel, s) { voile.querySelector(sel).textContent = s || ''; }
    if (o.fond) voile.querySelector('.sim-voile-fond').innerHTML = o.fond; // dessin fourni par le menu
    texteDe('.sim-voile-titre', o.titre);
    texteDe('.sim-voile-sous', o.sousTitre);
    var astuces = (o.astuces || []).slice(), iAstuce = 0, minuteurAstuce = 0;
    function astuce() {
      if (!astuces.length) return;
      var a = voile.querySelector('.sim-voile-astuce');
      a.textContent = astuces[iAstuce++ % astuces.length];
      a.classList.remove('entre'); void a.offsetWidth; a.classList.add('entre');
      minuteurAstuce = setTimeout(astuce, 5200);
    }
    astuce();
    /* un chargement qui dure se quitte d'un doigt : l'iPhone n'a pas de bouton retour */
    var boutonAnnule = voile.querySelector('.sim-voile-annule'), minuteurAnnule = setTimeout(function () { if (attente && ouvert) boutonAnnule.hidden = false; }, 3000);
    boutonAnnule.addEventListener('click', function () { try { GG.sfx.play('tap'); } catch (x) {} if (attente) annule(); });
    e.chargement = function (part, texte) {
      if (!ouvert) return;
      signeDeVie();
      if (part === false) {
        clearTimeout(minuteurAstuce); boutonAnnule.hidden = true;
        if (voile.classList.contains('parti')) return;
        voile.classList.add('parti');
        setTimeout(function () { voile.style.display = 'none'; }, 700);
        return;
      }
      voile.classList.remove('parti');
      voile.style.display = '';
      var j = voile.querySelector('.sim-jauge');
      j.firstChild.style.transform = 'scaleX(' + Math.max(0.02, Math.min(1, part || 0)).toFixed(3) + ')';
      j.setAttribute('aria-valuenow', String(Math.round((part || 0) * 100)));
      if (texte != null) texteDe('.sim-voile-etat', texte);
    };

    /* ---- petits panneaux (pause, panne…) ---- */
    e.panneau = function (p) {
      var f = div('sim-panneau', cadre), c = div('sim-panneau-carte', f), h = document.createElement('h2');
      f.setAttribute('role', 'dialog');
      h.textContent = p.titre || '';
      c.appendChild(h);
      if (p.texte) { var tx = document.createElement('p'); tx.textContent = p.texte; c.appendChild(tx); }
      var bs = div('sim-panneau-boutons', c), moi = { el: f, fermer: function () {
        var i = panneaux.indexOf(moi);
        if (i !== -1) panneaux.splice(i, 1);
        if (f.parentNode) f.parentNode.removeChild(f);
      } };
      (p.boutons || []).forEach(function (b) {
        var bt = document.createElement('button');
        bt.type = 'button';
        bt.className = 'sim-btn ' + (b.genre || '');
        bt.textContent = b.texte;
        bt.addEventListener('click', function () { try { GG.sfx.play('tap'); } catch (x) {} b.action(moi); });
        bs.appendChild(bt);
      });
      panneaux.push(moi);
      return moi;
    };
    function quitter(cause) {
      var f = opts.surQuitter;
      if (f) { try { f(cause); } catch (x) { console.error(x); } }
      if (ouvert) e.fermer(); // au cas où le jeu ne l'aurait pas fait
    }
    /* panne sans retour : on l'explique et on ramène au menu, jamais d'écran noir. plus : un bouton de tête */
    function panne(cause, titre, texte, plus) {
      if (mort || !ouvert) return;
      mort = true;
      arrete();
      e.enPause = true;
      eveille.lache();
      if (opts.surPanne) { try { opts.surPanne(cause); } catch (x) { console.error(x); } }      /* le moteur ne doit pas continuer de sonner derrière la carte */
      e.chargement(false);
      if (panneauPause) { panneauPause.fermer(); panneauPause = null; }
      [].forEach.call(el.querySelectorAll('.sim-panneau'), function (q) { q.parentNode.removeChild(q); }); // la pause ou la carte du jeu : ses boutons ne mènent plus nulle part
      poseTemoin(null);
      e.panneau({ titre: titre, texte: texte, boutons: (plus ? [plus] : []).concat([{ texte: 'Revenir au menu', genre: plus ? '' : 'jeu', action: function (p) { p.fermer(); quitter(cause); } }]) });
    }
    /* le téléphone a repris l'image : la prochaine sera plus légère (sauf s'il l'a prise pendant que l'appli dormait), et le vol n'est pas perdu */
    function perdue() {
      var quoi = '', dort = document.hidden || Date.now() - revenu < 4000;
      if (mort || !ouvert) return;
      plusLeger = !dort && rang(e.qualite) > 0;
      if (!dort) apprend(e.gpu, 'memoire', dessous(e.qualite));
      if (opts.surReprendre) { try { quoi = opts.peutReprendre ? opts.peutReprendre() : 'debut'; } catch (x) { quoi = ''; } }
      panne('contexte', 'L’image s’est coupée', 'Le téléphone a repris la mémoire graphique (cela arrive quand beaucoup d’applis sont ouvertes). ' +
        (quoi === 'vol' ? (opts.motGarde || 'Votre vol est gardé') + (plusLeger ? '\u00a0: l’image sera un peu plus légère.' : '.') : 'Votre progression est gardée.'),
        quoi ? { texte: quoi === 'vol' ? opts.motReprise || 'Reprendre le vol' : 'Réessayer', genre: 'jeu', action: function (p) { p.fermer(); try { opts.surReprendre(); } catch (x) { console.error(x); quitter('contexte'); } } } : null);
    }

    /* ---- le rendu ---- */
    function bornes() {
      var N = NIVEAUX[e.finesse] || NIVEAUX.normale, dpr = root.devicePixelRatio || 1;
      var max = Math.max(0.5, Math.min(N.max, dpr, Math.sqrt(N.points / Math.max(1, e.l * e.h)))), min = Math.min(N.min, max);
      if (!regul) { regul = new Regulateur(min, max); if (opts.echelleFixe) regul.v = regul.min = regul.max = opts.echelleFixe; }
      else if (!opts.echelleFixe) {
        if (regul.etape) regul.reste(regul.H, 0); // téléphone tourné au milieu d'un essai : on le reprendra
        regul.plafond = regul.plafond >= regul.max ? max : Math.min(regul.plafond, max);
        regul.min = min; regul.max = max;
        regul.v = Math.max(min, Math.min(regul.plafond, regul.v));
      }
      e.echelle = regul.v;
    }
    function rendu() {
      var THREE = root.THREE, d = disponible();
      if (!THREE) throw new Error('La bibliothèque 3D n’est pas chargée.');
      if (!d.ok) throw new Error(d.texte);
      var reg = opts.reglages || GG.sim.reglages || {}, tombe = temoinTrouve(d.gpu), q = choisirImage(opts.qualite || reg.qualite, d.gpu, null, iOS());
      e.auto = q.auto; e.qualite = q.qualite; e.finesse = q.finesse; e.gpu = d.gpu; e.allegee = tombe;
      if ((tombe || opts.allegee) && plusLeger) { astuces.unshift('Image allégée pour ce téléphone'); iAstuce = 0; clearTimeout(minuteurAstuce); astuce(); }
      plusLeger = false;
      var p = { canvas: canvas, antialias: e.qualite !== 'eco', alpha: false, stencil: false, powerPreference: 'high-performance' };
      for (var k in (opts.rendu || {})) p[k] = opts.rendu[k];
      try { e.renderer = new THREE.WebGLRenderer(p); } catch (x) {
        essai = null;
        throw new Error('L’affichage 3D n’a pas pu démarrer. Fermez les autres applications, puis réessayez.');
      }
      premierSommet(e.renderer.getContext());
      temoin(document.hidden);
      /* relire chaque nuanceur compilé oblige la carte graphique à finir tout de suite : utile à l'atelier, une saccade en vol */
      if (e.renderer.debug && !/^(localhost|127\.0\.0\.1)$/.test(root.location ? root.location.hostname : '')) e.renderer.debug.checkShaderErrors = false;
      e.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      e.renderer.setClearColor(0x7fb2d9, 1);
      bornes();
      e.renderer.setPixelRatio(e.echelle);
      e.renderer.setSize(e.l, e.h, false);
      ecoute(canvas, 'webglcontextlost', function (x) {
        x.preventDefault();
        perdue();
      });
      if (opts.compteur || reg.compteur) { compteur = div('sim-ips', cadre); compteur.textContent = '…'; }
    }

    /* ---- la boucle ---- */
    var dedans = false;
    function une(dt) {
      dedans = true;
      try { fn(dt, t); dedans = false; return true; } catch (x) {
        dedans = false;
        /* image perdue au milieu d'un dessin, avant que le navigateur ait eu le temps de le dire : ce n'est pas une avarie, le vol se reprend */
        if (e.renderer && !mort) { var g = e.renderer.getContext(); if (g && g.isContextLost && g.isContextLost()) { perdue(); return false; } }
        console.error(x);
        e.erreur = x;
        panne('erreur', 'Petite avarie', 'Le simulateur a rencontré un problème et s’est arrêté proprement. Votre progression est gardée.');
        return false;
      }
    }
    // une pause demandée depuis la boucle elle-même (clavier, manette) : l'image en cours suffit
    function redessine() { if (fn && !mort && !dedans) une(0); }
    function tic(now) {
      image = 0;
      if (!ouvert || e.enPause || mort || !fn) return;
      image = requestAnimationFrame(tic);
      if (!dernier) { dernier = now; }
      var ms = now - dernier;
      if (ms > 0 && ms < 10) return; // écrans à 120 ou 144 Hz : une image sur deux suffit, et la batterie tient
      dernier = now;
      if (aPart > 0) aPart--;
      else if (regul && !opts.echelleFixe && regul.image(ms)) {
        e.echelle = regul.v;
        e.renderer.setPixelRatio(e.echelle);
      }
      if (regul && regul.lent >= 8 && !e._lent) { // vraiment trop lourd : la prochaine fois, un cran en dessous
        e._lent = true;
        if (e.auto && rang(e.finesse) > 0) apprend(e.gpu, 'max', dessous(e.finesse));
        if (opts.surLent) { try { opts.surLent(); } catch (x) {} }
      }
      ccN++; ccT += ms;
      signeDeVie();
      if (ccT >= 600) {
        e.ips = Math.round(1000 * ccN / ccT);
        if (compteur) compteur.textContent = e.ips + ' i/s · ×' + e.echelle.toFixed(2);
        ccN = 0; ccT = 0;
      }
      var dt = Math.min(0.1, ms / 1000);
      t += dt;
      if (une(dt) && !e._vu) { e._vu = true; e.chargement(false); }
    }
    function arrete() { if (image) cancelAnimationFrame(image); image = 0; }
    function relance() { if (!image && fn && ouvert && !e.enPause && !mort) { dernier = 0; image = requestAnimationFrame(tic); } }
    var aPart = 0; // images encore laissées de côté ; après, trois de plus : la première image de retour coûte cher
    function rendNettete() { if (regul && regul.etape) { regul.reste(regul.H, 0); e.echelle = regul.v; if (e.renderer) e.renderer.setPixelRatio(e.echelle); } } // pas d'image baissée pour un essai que l'on ne mesure plus
    e.sansMesure = function (oui) {
      aPart = oui ? 1e9 : aPart ? 3 : 0;
      if (oui) rendNettete();
    };
    /* appelés par n.lire() (js/sim/inclinaison.js) à chaque image */
    e.tenir = function (oui) { if (ori && ori.tenu !== !!oui) { ori.tenir(oui); mesurePlusTard(); } };
    e.gravite = function (x, y) { if (ori && ori.gravite(x, y, horloge())) mesure(); };
    e.boucle = function (f) {
      fn = f;
      attente = false; opts.surAnnuler = null;
      if (document.hidden) { pause(true, 'cache'); return; }
      relance();
    };

    /* ---- pause ---- */
    function pause(oui, cause) {
      oui = !!oui;
      if (!ouvert || mort || oui === e.enPause) return;
      e.enPause = oui;
      if (oui) e.tenir(false); // en pause, l'image suit de nouveau la page
      el.classList.toggle('en-pause', oui);
      if (oui) { arrete(); eveille.lache(); if (cause !== 'cache') { rendNettete(); redessine(); } }
      else { if (voulu && !enPlein()) e.plein(); veille(); }
      if (opts.surPause) { try { opts.surPause(oui, cause || ''); } catch (x) { console.error(x); } }
      else if (oui) {
        panneauPause = e.panneau({ titre: 'Pause', boutons: [
          { texte: 'Reprendre', genre: 'jeu', action: function () { pause(false); } },
          { texte: 'Quitter', action: function (p) { p.fermer(); quitter('pause'); } }] });
      } else if (panneauPause) { panneauPause.fermer(); panneauPause = null; }
      if (!oui) relance();
    }
    e.pause = pause;

    e.capture = function () {
      if (!e.renderer) return '';
      redessine(); // dessiner et lire dans la foulée : sinon l'image est déjà effacée
      try { return canvas.toDataURL('image/webp', 0.9); } catch (x) { return ''; }
    };

    /* ---- le bouton retour d'Android ---- */
    visibleRetour = GG.sim.surRetour(function () {
      if (!ouvert) return false;
      if (mort) { quitter('retour'); return true; }
      if (attente) { annule(); return true; }
      pause(!e.enPause, 'retour');
      return true;
    });
    function annule() {
      var f = opts.surAnnuler;
      e.fermer();
      if (f) { try { f(); } catch (x) { console.error(x); } }
    }

    /* ---- fermeture : tout est rendu comme on l'a trouvé (enchaine : un autre écran suit, on reste en plein écran) ---- */
    e.fermer = function (enchaine) {
      if (!ouvert) return;
      ouvert = false;
      arrete();
      if (e.renderer) { poseTemoin(null); doute = false; }
      cancelAnimationFrame(prevu);
      clearTimeout(minuteurAstuce); clearTimeout(minuteurAnnule);
      retire.forEach(function (f) { f(); });
      retire = []; tailles = []; panneaux = []; fn = null;
      if (visibleRetour) visibleRetour();
      eveille.fin();
      canvas.width = canvas.height = 1;                                    /* d'abord : une image perdue avant d'être réduite reste dans la mémoire de l'iPhone */
      if (e.renderer) {
        try { e.renderer.setAnimationLoop(null); e.renderer.dispose(); e.renderer.forceContextLoss(); } catch (x2) {}
        e.renderer = null;
      }
      if (el.parentNode) el.parentNode.removeChild(el);
      document.body.classList.remove('sim-ouvert');
      try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (x3) {}
      if (voulu && enPlein() && !enchaine) {
        try {
          var s = document.exitFullscreen || document.webkitExitFullscreen, p = s.call(document);
          if (p && p.catch) p.catch(function () {});
        } catch (x4) {}
      }
      root.scrollTo(defil.x, defil.y);
      try { if (avantFocus && avantFocus.focus && avantFocus !== document.body) avantFocus.focus({ preventScroll: true }); } catch (x5) {}
      if (courant === e) { courant = null; if (menus) menus.tiens(); }
      opts = {}; // plus rien à appeler : ces fonctions tiendraient en mémoire toute la partie, et celle d'avant avec elle
      musique(document.body.getAttribute('data-jeu') || 'accueil');
    };

    /* ouvrir() après preparer() : même écran, avec cette fois le rendu */
    e._adopte = function (o2) {
      for (var k in o2) if (o2[k] !== undefined) opts[k] = o2[k];
      if (o2.titre && !e._titre) { texteDe('.sim-voile-titre', o2.titre); }
      rendu();
      e._pret = true;
      return e;
    };
    e.ouvert = function () { return ouvert; };
    e._titre = !!o.titre;
    mesure();
    veille();
    musique('silence');
    return e;
  }

  function musique(nom) { try { GG.musique.ambiance(nom); } catch (e) {} }
  function copie(o) { var r = {}; for (var k in (o || {})) r[k] = o[k]; return r; }

  function preparer(o) {
    if (courant) courant.fermer();
    courant = creer(copie(o));
    if (menus) menus.lache();
    courant.plein();
    courant.chargement(0, '');
    return courant;
  }
  function ouvrir(o) {
    if (courant && courant._pret) courant.fermer();
    if (!courant) { courant = creer(copie(o)); if (menus) menus.lache(); courant.plein(); }
    try { return courant._adopte(o || {}); } catch (x) {
      if (courant) courant.fermer();
      throw x;
    }
  }

  GG.sim.ecran = {
    ouvrir: ouvrir, preparer: preparer, disponible: disponible, choisirQualite: choisirQualite, choisirImage: choisirImage, oublie: oublie,
    actuel: function () { return courant; }, tenir: tenir, NIVEAUX: NIVEAUX, _Regulateur: Regulateur, _temoinTrouve: temoinTrouve, _apprend: apprend, _sansVerrou: sansVerrou
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.ecran;
})(typeof self !== 'undefined' ? self : globalThis);
