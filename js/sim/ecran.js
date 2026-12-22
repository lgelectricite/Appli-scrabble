/*
 * GGgames — jeux 3D : l'écran de jeu (docs/JEUX-3D.md, § 4.4).
 *
 *   var e = GG.sim.ecran.ouvrir({ titre, surQuitter(cause), surPause(oui, cause) [, qualite, reglages, compteur, rendu] })
 *   e.el, e.canvas, e.hud, e.l, e.h (taille logique, l ≥ h), e.renderer, e.qualite, e.echelle, e.tourne
 *   e.boucle(fn(dt, t))   e.pause(oui)   e.enPause   e.point(evt [, sortie]) → {x, y}   e.capture()   e.fermer()
 * Compléments :
 *   GG.sim.ecran.disponible() → {ok, gpu, texte}       WebGL présent ? (texte : quoi dire sinon)
 *   GG.sim.ecran.preparer({titre, sousTitre, astuces, fond (HTML), surAnnuler}) → e   à appeler DANS le geste « Décoller » :
 *        plein écran + paysage tout de suite, avec l'écran de chargement ; le prochain ouvrir() reprend cet écran
 *   e.chargement(part 0..1, texte) / e.chargement(false)   le voile s'efface seul à la première image de boucle()
 *   e.panneau({titre, texte, boutons:[{texte, genre:'jeu'|'danger'|'', action}]}) → {fermer()}
 *   e.surTaille(fn(l, h))   e.marges {h, d, b, g}  encoches en pixels, dans le repère paysage
 *        (et en CSS : var(--sa-h), var(--sa-d), var(--sa-b), var(--sa-g))
 *   e.ips  images par seconde mesurées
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
  var CLE = 'gg-sim-mesure';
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
    var vu = lis(CLE);
    if (vu && vu.gpu === gpu && ORDRE.indexOf(vu.max) !== -1 && ORDRE.indexOf(q) > ORDRE.indexOf(vu.max)) q = vu.max;
    return q;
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

  /* ================================================================
   * Résolution dynamique : on mesure par fenêtres d'une quarantaine
   * d'images. Trop lent : on baisse vite. Large marge pendant plusieurs
   * fenêtres : on remonte doucement. Une remontée suivie d'une rechute
   * fixe un plafond pour un moment (pas de yoyo). Si baisser ne change
   * rien (téléphone bridé à 30 images/s, processeur à la peine), on rend
   * la netteté et on cesse d'insister.
   * ================================================================ */
  function Regulateur(min, max) {
    this.min = min; this.max = max; this.plafond = max;
    this.v = Math.max(min, Math.min(max, max * 0.9));
    this.somme = 0; this.n = 0; this.temps = 0;
    this.aise = 0; this.lent = 0; this.dernierHaut = -99; this.gel = 0; this.finPlafond = 0;
    this.baisses = 0; this.avant = 0; this.vAvant = 0;
  }
  /* dt en millisecondes ; renvoie true si l'échelle a changé */
  Regulateur.prototype.image = function (dt) {
    if (dt <= 0 || dt > 400) return false; // un accroc (chargement, notification) ne compte pas
    this.somme += dt; this.n++; this.temps += dt;
    if (this.n < 40 && this.somme < 900) return false;
    var m = this.somme / this.n, avantV = this.v;
    this.somme = 0; this.n = 0;
    if (this.temps < this.gel) return false;
    if (this.plafond < this.max && this.temps > this.finPlafond) this.plafond = this.max;
    if (m > 20.8) {
      this.aise = 0;
      if (this.baisses && m > this.avant * 0.94) {
        if (this.baisses >= 2) { // baisser n'aide pas : ce n'est pas la carte graphique
          this.v = this.vAvant; this.baisses = 0; this.gel = this.temps + 30000;
          return this.v !== avantV;
        }
      } else this.baisses = 0;
      if (!this.baisses) { this.avant = m; this.vAvant = this.v; }
      if (this.temps - this.dernierHaut < 7000) { this.plafond = Math.max(this.min, this.v * 0.93); this.finPlafond = this.temps + 45000; }
      if (this.v > this.min) this.baisses++;
      this.v = Math.max(this.min, this.v * (m > 30 ? 0.8 : 0.9));
      if (avantV <= this.min + 1e-6 && m > 36) this.lent++; else if (m < 30) this.lent = 0;
    } else {
      this.baisses = 0; this.lent = 0;
      if (m < 17.7) this.aise++; else this.aise = 0;
      if (this.aise >= 5 && this.v < this.plafond) {
        this.v = Math.min(this.plafond, this.v * 1.08);
        this.aise = 2; this.dernierHaut = this.temps;
      }
    }
    return Math.abs(this.v - avantV) > 0.004;
  };

  /* ================================================================
   * L'écran
   * ================================================================ */
  function creer(o) {
    var e = { l: 0, h: 0, tourne: false, enPause: false, qualite: 'normale', echelle: 1, ips: 0, marges: { h: 0, d: 0, b: 0, g: 0 } };
    var opts = o, ouvert = true, attente = true, retire = [], tailles = [], visibleRetour = null;
    var image = 0, fn = null, t = 0, dernier = 0, voulu = false, sommeil = null, etapePlein = 0;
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
      '<div class="sim-voile-etat" aria-live="polite"></div><div class="sim-voile-astuce"></div></div>';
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
      el.classList.toggle('petit', h < 380);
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

    /* ---- écran allumé ---- */
    function veille() {
      if (!ouvert || document.hidden || sommeil || !navigator.wakeLock) return;
      try {
        navigator.wakeLock.request('screen').then(function (w) {
          if (!ouvert) { w.release(); return; }
          sommeil = w;
          w.addEventListener('release', function () { sommeil = null; });
        }).catch(function () {});
      } catch (x) {}
    }
    ecoute(document, 'visibilitychange', function () {
      if (document.hidden) { if (!attente) pause(true, 'cache'); } else { veille(); mesurePlusTard(); dernier = 0; }
    });
    ecoute(root, 'pagehide', function () { if (!attente) pause(true, 'cache'); });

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
    e.chargement = function (part, texte) {
      if (!ouvert) return;
      if (part === false) {
        clearTimeout(minuteurAstuce);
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
    /* panne sans retour : on l'explique et on ramène au menu, jamais d'écran noir */
    function panne(cause, titre, texte) {
      if (mort || !ouvert) return;
      mort = true;
      arrete();
      e.enPause = true;
      e.chargement(false);
      if (panneauPause) { panneauPause.fermer(); panneauPause = null; }
      e.panneau({ titre: titre, texte: texte, boutons: [{ texte: 'Revenir au menu', genre: 'jeu', action: function (p) { p.fermer(); quitter(cause); } }] });
    }

    /* ---- le rendu ---- */
    function bornes() {
      var N = NIVEAUX[e.qualite] || NIVEAUX.normale, dpr = root.devicePixelRatio || 1;
      var max = Math.max(0.5, Math.min(N.max, dpr, Math.sqrt(N.points / Math.max(1, e.l * e.h)))), min = Math.min(N.min, max);
      if (!regul) { regul = new Regulateur(min, max); if (opts.echelleFixe) regul.v = regul.min = regul.max = opts.echelleFixe; }
      else if (!opts.echelleFixe) {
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
      var reg = opts.reglages || GG.sim.reglages || {}, q = opts.qualite || reg.qualite;
      e.auto = !NIVEAUX[q];
      e.qualite = e.auto ? choisirQualite(d.gpu) : q;
      e.gpu = d.gpu;
      var p = { canvas: canvas, antialias: e.qualite !== 'eco', alpha: false, stencil: false, powerPreference: 'high-performance' };
      for (var k in (opts.rendu || {})) p[k] = opts.rendu[k];
      try { e.renderer = new THREE.WebGLRenderer(p); } catch (x) {
        essai = null;
        throw new Error('L’affichage 3D n’a pas pu démarrer. Fermez les autres applications, puis réessayez.');
      }
      e.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      e.renderer.setClearColor(0x7fb2d9, 1);
      bornes();
      e.renderer.setPixelRatio(e.echelle);
      e.renderer.setSize(e.l, e.h, false);
      ecoute(canvas, 'webglcontextlost', function (x) {
        x.preventDefault();
        panne('contexte', 'L’image s’est coupée', 'Le téléphone a repris la mémoire graphique (cela arrive quand beaucoup d’applis sont ouvertes). ' +
          'Votre progression est gardée\u00a0: revenez au menu et repartez.');
      });
      if (opts.compteur || reg.compteur) { compteur = div('sim-ips', cadre); compteur.textContent = '…'; }
    }

    /* ---- la boucle ---- */
    var dedans = false;
    function une(dt) {
      dedans = true;
      try { fn(dt, t); dedans = false; return true; } catch (x) {
        dedans = false;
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
      if (regul && !opts.echelleFixe && regul.image(ms)) {
        e.echelle = regul.v;
        e.renderer.setPixelRatio(e.echelle);
      }
      if (regul && regul.lent >= 8 && !e._lent) { // vraiment trop lourd : la prochaine fois, un cran en dessous
        e._lent = true;
        var i = ORDRE.indexOf(e.qualite);
        if (e.auto && i > 0) ecris(CLE, { gpu: e.gpu, max: ORDRE[i - 1] });
        if (opts.surLent) { try { opts.surLent(); } catch (x) {} }
      }
      ccN++; ccT += ms;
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
    /* appelés par n.lire() (js/sim/inclinaison.js) à chaque image */
    e.tenir = function (oui) { if (ori && ori.tenu !== !!oui) { ori.tenir(oui); mesurePlusTard(); } };
    e.gravite = function (x, y) { if (ori && ori.gravite(x, y, horloge())) mesure(); };
    e.boucle = function (f) {
      fn = f;
      attente = false;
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
      if (oui) { arrete(); if (cause !== 'cache') redessine(); }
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

    /* ---- fermeture : tout est rendu comme on l'a trouvé ---- */
    e.fermer = function () {
      if (!ouvert) return;
      ouvert = false;
      arrete();
      cancelAnimationFrame(prevu);
      clearTimeout(minuteurAstuce);
      retire.forEach(function (f) { f(); });
      retire = []; tailles = []; panneaux = []; fn = null;
      if (visibleRetour) visibleRetour();
      if (sommeil) { try { sommeil.release(); } catch (x) {} sommeil = null; }
      if (e.renderer) {
        try { e.renderer.setAnimationLoop(null); e.renderer.dispose(); e.renderer.forceContextLoss(); } catch (x2) {}
        e.renderer = null;
      }
      canvas.width = canvas.height = 1;
      if (el.parentNode) el.parentNode.removeChild(el);
      document.body.classList.remove('sim-ouvert');
      try { if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock(); } catch (x3) {}
      if (voulu && enPlein()) {
        try {
          var s = document.exitFullscreen || document.webkitExitFullscreen, p = s.call(document);
          if (p && p.catch) p.catch(function () {});
        } catch (x4) {}
      }
      root.scrollTo(defil.x, defil.y);
      try { if (avantFocus && avantFocus.focus && avantFocus !== document.body) avantFocus.focus({ preventScroll: true }); } catch (x5) {}
      if (courant === e) courant = null;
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
    courant.plein();
    courant.chargement(0, '');
    return courant;
  }
  function ouvrir(o) {
    if (courant && courant._pret) courant.fermer();
    if (!courant) { courant = creer(copie(o)); courant.plein(); }
    try { return courant._adopte(o || {}); } catch (x) {
      if (courant) courant.fermer();
      throw x;
    }
  }

  GG.sim.ecran = {
    ouvrir: ouvrir, preparer: preparer, disponible: disponible, choisirQualite: choisirQualite,
    actuel: function () { return courant; }, NIVEAUX: NIVEAUX, _Regulateur: Regulateur
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.ecran;
})(typeof self !== 'undefined' ? self : globalThis);
