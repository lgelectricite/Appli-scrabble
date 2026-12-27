/* GGgames — contrôleur de l'interface. */
(function () {
  'use strict';

  var S = window.Scrabble;

  /* Nombre maximum d'invités selon le jeu choisi pour le salon. */
  function maxGuests() {
    var mod = window.GG && window.GG.byId[pendingGame];
    return mod ? mod.max - 1 : 3;
  }
  function minGuests() {
    var mod = window.GG && window.GG.byId[pendingGame];
    return mod ? Math.max(1, mod.min - 1) : 1;
  }
  function gameStarted() { return !!(state || miniState); }
  function gameScreenId() { return currentGame === 'mots' ? 'screen-game' : 'screen-mini'; }

  /* ---------- état de l'interface ---------- */
  var state = null;          // état de la partie (moteur)
  var mode = null;           // 'local' | 'solo' | 'host' | 'guest'
  var myFixedIndex = 0;      // index du joueur sur ce téléphone (modes réseau)
  var localCount = 2;        // nombre de joueurs en mode local
  var aiLevel = 'moyen';     // niveau de l'IA en mode solo
  var aiThinking = false;    // l'IA calcule son coup
  var dict = null;           // dictionnaire chargé
  var dictPromise = null;

  /* Plateforme multi-jeux */
  var currentGame = 'mots';  // jeu en cours ('mots' ou id d'un mini-jeu)
  var pendingGame = 'mots';  // jeu choisi avant le salon réseau
  var miniMod = null;        // module du mini-jeu en cours
  var miniState = null;      // état du mini-jeu
  var miniMe = 0;            // mon index joueur (modes réseau)
  var miniTimer = null;      // minuteur d'autorité (petit bac…)
  var miniLastViewer = -1;   // dernier joueur affiché (écran passe-téléphone)
  var miniCount = 2;         // nombre de joueurs (mini-jeu sur un téléphone)
  var miniBots = 0;          // adversaires IA en jeu (mode « contre l'ordinateur »)
  var miniSoloBots = 1;      // choix courant sur l'écran de config solo
  var miniBotTimer = null;   // prochaine action IA programmée
  var miniNiveau = 'moyen';  // niveau des IA (jeux qui déclarent mod.niveaux)
  var BOT_NAMES = ['🤖 Margot', '🤖 Ernest', '🤖 Suzette', '🤖 Marcel'];
  var scanner = null;
  var pending = [];          // [{index, letter, blank, rackPos}]
  var selected = -1;         // position sélectionnée dans le chevalet
  var exchangeMode = false;
  var exchangeSel = [];      // positions marquées pour l'échange
  var jokerTarget = null;    // {index, rackPos} en attente du choix de lettre
  var passHidden = false;    // écran « passez le téléphone » affiché
  var waitingHost = false;   // invité : action envoyée, réponse attendue
  var waitingTimer = null;
  var toastTimer = null;

  /* Réseau — hôte : un pair par invité ; invité : une seule connexion. */
  var hostName = '';
  var hostPeers = [];        // [{net, name, playerIndex, connected}]
  var invitePeer = null;     // pair en cours d'invitation
  var guestNet = null;       // connexion de l'invité vers l'hôte
  /* Deux façons de se relier, pour la même partie : 'qr' (WebRTC direct,
     sur place, sans Internet) ou 'online' (code de partie via le relais). */
  var netKind = 'qr';
  var onlineLien = null;     // lien vers le relais (hôte ou invité)
  var onlineCode = '';       // code de la partie en cours
  var onlineCle = '';        // (hôte) clé secrète qui lui rend SON code après une coupure
  var guestNom = '';         // (invité) prénom annoncé à l'hôte
  var guestSiege = null;     // (invité) {code, jeton, nom} : sa place réservée dans la partie
  var revanches = [];        // (hôte) prénoms des invités partants pour rejouer
  var salleAttente = [];     // (hôte) arrivés pendant la partie : ils jouent à la suivante
  var prochainPremier = 0;   // (hôte) revanche : qui commence la partie suivante

  /* Connexion absente (partie reprise après un rechargement, en attendant
     que l'invité revienne) : les envois échouent sans rien casser. */
  var NET_ABSENT = {
    send: function () { return false; },
    close: function () {},
    isOpen: function () { return false; }
  };

  /* Jeton de siège : remis à chaque invité admis, il lui rend SA place s'il
     revient (et à personne d'autre). */
  function tireJeton() {
    return window.GG.Online && window.GG.Online.tirerCle ? window.GG.Online.tirerCle()
      : String(Math.random()).slice(2) + String(Date.now());
  }

  function $(id) { return document.getElementById(id); }

  /* ---------- navigation entre écrans ----------
     Chaque écran entre avec une petite animation ; l'accent de couleur du
     jeu choisi (data-jeu sur <body>) colore bannières, boutons et en-têtes ;
     hors de l'accueil, une « garde » d'historique intercepte le bouton
     retour d'Android (voir onRetour). */
  var ECRANS_JEU = ['screen-mini', 'screen-game'];
  var ECRANS_CONFIG = ['screen-mini-setup', 'screen-host', 'screen-mots-home',
    'screen-solo-setup', 'screen-local-setup'];
  /* une nouvelle version attend peut-être l'accueil pour se poser (voir init) */
  var majAuRepos = function () {};

  var passages = 0; // changements d'écran depuis l'ouverture de l'appli
  function showScreen(id, opts) {
    opts = opts || {};
    document.querySelectorAll('.screen').forEach(function (s) {
      var on = s.id === id;
      if (on && !s.classList.contains('active')) passages++;
      s.classList.toggle('active', on);
      s.classList.toggle('retour', on && !!opts.retour);
    });
    window.scrollTo(0, 0);
    var j = null;
    if (ECRANS_JEU.indexOf(id) !== -1) j = currentGame;
    else if (ECRANS_CONFIG.indexOf(id) !== -1) j = pendingGame;
    if (j) document.body.setAttribute('data-jeu', j);
    else document.body.removeAttribute('data-jeu');
    // les vrais bruitages et la musique d'ambiance suivent le jeu affiché
    try {
      if (window.GG.sfx.contexte) window.GG.sfx.contexte(j || '');
      if (window.GG.musique) window.GG.musique.ambiance(j || 'accueil');
    } catch (e) {}
    // en partie, le décor se fige : toute la fluidité va au jeu
    document.body.classList.toggle('en-partie', ECRANS_JEU.indexOf(id) !== -1);
    if (id !== 'screen-home') poseGarde();
    if (id === 'screen-home') { renderAccueil(); majAuRepos(); }
  }

  /* ---------- bouton retour d'Android ---------- */
  var garde = false;
  function poseGarde() {
    if (garde) return;
    try { history.pushState({ gg: 1 }, ''); garde = true; } catch (e) {}
  }
  var FENETRES = ['overlay-joker', 'overlay-confirm', 'overlay-rules', 'overlay-history',
    'overlay-chat', 'overlay-switch', 'overlay-menu'];
  function onRetour() {
    garde = false;
    // l'écran 3D (pause) et les sous-écrans de son menu répondent d'abord
    if (window.GG.sim && window.GG.sim.retour && window.GG.sim.retour()) { poseGarde(); return; }
    if ($('screen-home').classList.contains('active')) return; // on laisse sortir
    for (var k = 0; k < FENETRES.length; k++) {
      if (!$(FENETRES[k]).classList.contains('hidden')) {
        if (FENETRES[k] === 'overlay-chat') chatFerme();
        else if (FENETRES[k] === 'overlay-joker') { jokerTarget = null; showOverlay('overlay-joker', false); }
        else if (FENETRES[k] === 'overlay-confirm') { confirmCb = null; showOverlay('overlay-confirm', false); }
        else showOverlay(FENETRES[k], false);
        poseGarde();
        return;
      }
    }
    if (!$('overlay-end').classList.contains('hidden')) { quitToHome(); return; }
    if (!$('overlay-pass').classList.contains('hidden')) { poseGarde(); return; }
    var enJeu = ECRANS_JEU.some(function (e) { return $(e).classList.contains('active'); });
    if (enJeu && gameStarted()) { showOverlay('overlay-menu', true); poseGarde(); return; }
    quitToHome();
  }

  var passArme = 0;
  function showOverlay(id, visible) {
    var el = $(id);
    var avant = !el.classList.contains('hidden');
    el.classList.toggle('hidden', !visible);
    // l'écran de passage arrive parfois tout seul, sous un doigt qui visait autre chose :
    // son bouton attend un instant, sinon il montrerait le jeu du suivant
    if (id === 'overlay-pass' && visible && !avant) {
      $('btn-pass-ready').disabled = true;
      clearTimeout(passArme);
      passArme = setTimeout(function () { $('btn-pass-ready').disabled = false; }, 450);
    }
    if (visible && !avant) window.GG.sfx.play(el.classList.contains('sheet') ? 'open' : 'pop');
    if (id === 'overlay-end') {
      var retourFin = $('btn-fin-retour');
      if (retourFin) retourFin.classList.add('hidden');
      if (visible) majFinReseau();
    }
  }

  function toast(msg) {
    var t = $('toast');
    t.textContent = msg;
    // relance l'animation d'entrée à chaque message
    t.classList.add('hidden');
    void t.offsetWidth;
    t.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.add('hidden'); }, 3200);
  }

  function stopScanner() {
    if (scanner) { scanner.stop(); scanner = null; }
  }

  function esc(s) {
    var d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

  function myIndex() {
    if (mode === 'local') return state ? state.current : 0;
    if (mode === 'solo') return 0; // l'humain est toujours le joueur 1
    return myFixedIndex;
  }

  function canAct() {
    if (!state || state.over || passHidden || waitingHost) return false;
    if (mode === 'solo') return state.current === 0 && !aiThinking;
    if (mode === 'local') return true;
    if (state.current !== myFixedIndex) return false;
    if (mode === 'guest') return !!(guestNet && guestNet.isOpen());
    return !partieAilleurs(); // hôte : autoritaire, peut toujours jouer son tour… sur l'écran qui tient la partie
  }

  /* =================================================================
   *  WORDS V2 — le jeu de lettres
   *
   *  Plateau objet zoomable, pose au toucher OU en glissant du chevalet,
   *  bulle de points pendant la pose, mot validé qui s'illumine, coups
   *  adverses rejoués, pioche animée, tirage au sort du premier joueur,
   *  IA dans un Web Worker, coach. Tout se retrouve à partir de l'état
   *  (reprise des parties) ; les animations ne se rejouent jamais deux
   *  fois (mémoire `vu` : identifiant de partie + longueur de l'historique).
   * ================================================================= */

  var fxM = function () { return window.GG.fx; };
  function son(nom, opts) { try { window.GG.sfx.play(nom, opts); } catch (e) {} }
  function vibre(t) { try { window.GG.haptic(t); } catch (e) {} }
  function reduit() { try { return !!window.GG.fx.reduced(); } catch (e) { return true; } }

  /* ---------- options de Words (propres à ce téléphone) ---------- */
  function motsOptions() {
    var o = lis('gg-mots-options', {}) || {};
    return { coach: o.coach !== false, refus: o.refus === 'perdu' ? 'perdu' : 'essais' };
  }
  function motsOptionsSet(cle, v) {
    var o = motsOptions();
    o[cle] = v;
    ecris('gg-mots-options', o);
  }
  function nomIA(niveau) {
    return 'IA ' + ({ facile: 'facile', moyen: 'moyenne', difficile: 'difficile', expert: 'experte' }[niveau] || 'moyenne');
  }

  var tirageEnCours = false;  // tirage au sort du premier joueur à l'écran
  var tirageVu = null;        // identifiant de la partie dont le tirage a été montré
  var delaiSuite = null;      // minuteur « après l'animation du coup »
  var ignoreClic = false;     // un glissement vient de finir : on ignore le clic qui suit
  var dernierTap = { idx: -1, t: 0 };
  var astuce = null;          // {ic, texte, fin} — petit conseil passager
  var marquePose = -1;        // case dont la tuile vient d'être posée (petite animation)
  var zoomDoigt = null;       // dernier point touché sur le plateau (le zoom se fait autour)

  /* Peut-on jouer maintenant (en plus des règles de canAct) ? */
  function peutJouer() { return canAct() && !tirageEnCours; }

  /* ---------- plateau ---------- */
  var cells = [];
  var cellCle = [];           // contenu affiché de chaque case (rendu incrémental)
  var zoom = false;
  function buildBoard() {
    var board = $('board');
    board.innerHTML = '';
    cells = [];
    cellCle = [];
    for (var i = 0; i < S.SIZE * S.SIZE; i++) {
      var cell = document.createElement('div');
      cell.className = 'cell';
      var prem = S.PREMIUM[i];
      if (prem) cell.classList.add(prem);
      if (i === S.CENTER) {
        cell.classList.add('center');
      } else if (prem) {
        var tag = document.createElement('span');
        tag.className = 'tag';
        tag.textContent = prem;
        cell.appendChild(tag);
      }
      cell.dataset.i = i;
      cell.addEventListener('click', onCellTap);
      cell.addEventListener('pointerdown', debutGlissePlateau);
      board.appendChild(cell);
      cells.push(cell);
      cellCle.push('');
    }
    // la taille d'une case suit celle du plateau (rotation, clavier, zoom)
    if (window.ResizeObserver) {
      try { new ResizeObserver(function () { majTailleCase(); }).observe($('board-scroll')); } catch (e) {}
    } else {
      window.addEventListener('resize', majTailleCase);
    }
  }

  /* Taille d'une case du plateau « au repos » (le zoom est une simple mise
     à l'échelle : pas de nouvelle mise en page, rien ne saccade). */
  var zoomK = 1;
  function majTailleCase() {
    var sc = $('board-scroll'), b = $('board');
    if (!sc || !b) return;
    var w = sc.clientWidth;
    if (!w) return;
    var c = Math.max(14, (w - 4 - 28) / 15);
    $('screen-game').style.setProperty('--c', c.toFixed(1) + 'px');
    if (zoom) appliqueZoom();
  }

  /* Taille et échelle du plateau zoomé (cases d'au moins 44 px). */
  function appliqueZoom() {
    var sc = $('board-scroll'), b = $('board'), z = $('board-zoom');
    var base = sc.clientWidth;
    if (!base) return;
    if (zoom) {
      zoomK = Math.max(1, (15 * 44 + 14 * 2 + 4) / base);
      b.style.width = base + 'px';
      b.style.height = base + 'px';
      b.style.transform = 'scale(' + zoomK.toFixed(4) + ')';
      z.style.width = (base * zoomK).toFixed(1) + 'px';
      z.style.height = (base * zoomK).toFixed(1) + 'px';
    } else {
      zoomK = 1;
      b.style.width = b.style.height = b.style.transform = '';
      z.style.width = z.style.height = '';
    }
  }

  /* Zoom : le plateau grandit (cases d'au moins 44 px) et défile sous le
     doigt. Une simple mise à l'échelle animée (« FLIP »), entièrement sur
     le compositeur : fluide même sur un petit téléphone.
     centreIdx : case à centrer ; ancre {x, y} : point de l'écran qui reste
     sous le doigt (on zoome « autour du doigt ») ; sec : sans animation. */
  function setZoom(on, centreIdx, sec, ancre) {
    var sc = $('board-scroll'), b = $('board');
    if (!sc || !b) return;
    if (on === zoom) {
      if (on && centreIdx != null) centrerSur(centreIdx, true);
      return;
    }
    var avant = b.getBoundingClientRect();
    var scAvant = sc.getBoundingClientRect();
    zoom = on;
    sc.classList.toggle('zoom', on);
    $('btn-zoom').classList.toggle('zoome', on);
    $('btn-zoom').setAttribute('aria-label', on ? 'Voir tout le plateau' : 'Zoomer sur le plateau');
    $('btn-zoom').title = on ? 'Voir tout le plateau' : 'Zoomer sur le plateau';
    appliqueZoom();
    if (on && ancre) {
      // le point du plateau sous le doigt reste sous le doigt
      sc.scrollLeft = (ancre.x - avant.left) * zoomK - (ancre.x - scAvant.left);
      sc.scrollTop = (ancre.y - avant.top) * zoomK - (ancre.y - scAvant.top);
    } else if (on) centrerSur(centreIdx != null ? centreIdx : S.CENTER, false);
    else { sc.scrollLeft = 0; sc.scrollTop = 0; }
    if (!sec && !reduit() && b.animate) {
      var apres = b.getBoundingClientRect();
      var base = sc.clientWidth;
      if (apres.width && base) {
        var k0 = avant.width / base;
        try {
          b.animate([
            { transformOrigin: '0 0', transform: 'translate(' + (avant.left - apres.left).toFixed(1) + 'px,' +
              (avant.top - apres.top).toFixed(1) + 'px) scale(' + k0.toFixed(4) + ')' },
            { transformOrigin: '0 0', transform: 'scale(' + zoomK.toFixed(4) + ')' }
          ], { duration: 300, easing: 'cubic-bezier(.22, 1, .36, 1)' });
        } catch (e) {}
      }
    }
    son(on ? 'open' : 'close', { volume: 0.45 });
  }

  function centrerSur(idx, doux) {
    var sc = $('board-scroll'), cell = cells[idx];
    if (!sc || !cell) return;
    var x = (cell.offsetLeft + cell.offsetWidth / 2) * zoomK - sc.clientWidth / 2;
    var y = (cell.offsetTop + cell.offsetHeight / 2) * zoomK - sc.clientHeight / 2;
    if (doux && sc.scrollTo) {
      try { sc.scrollTo({ left: x, top: y, behavior: 'smooth' }); return; } catch (e) {}
    }
    sc.scrollLeft = x;
    sc.scrollTop = y;
  }

  function tileHtml(letter, blank, isNew, extra) {
    var val = blank ? 0 : S.letterValue(letter);
    return '<div class="tile' + (isNew ? ' new' : '') + (blank ? ' blank' : '') + (extra ? ' ' + extra : '') + '">' +
      esc(letter) + '<span class="val">' + (val || '') + '</span></div>';
  }

  /* Rendu incrémental : seules les cases qui changent sont reconstruites
     (une animation en cours sur une tuile n'est donc pas coupée). */
  function renderBoard() {
    // dernier mot joué par un adversaire : cases mises en évidence
    var lastCells = {};
    if (state.lastMove && state.lastMove.player !== myIndex() && Array.isArray(state.lastMove.cells)) {
      state.lastMove.cells.forEach(function (ci) { lastCells[ci] = true; });
    }
    var enAttente = {};
    pending.forEach(function (p) { enAttente[p.index] = p; });
    for (var i = 0; i < cells.length; i++) {
      var t = state.board[i], p = enAttente[i];
      var cle = p ? 'p' + p.letter + (p.blank ? '*' : '') : (t ? 'f' + t.letter + (t.blank ? '*' : '') : '');
      if (cle !== cellCle[i]) {
        var old = cells[i].querySelector('.tile');
        if (old) old.remove();
        if (p) cells[i].insertAdjacentHTML('beforeend', tileHtml(p.letter, p.blank, true, i === marquePose ? 'pose' : ''));
        else if (t) cells[i].insertAdjacentHTML('beforeend', tileHtml(t.letter, t.blank, false));
        cellCle[i] = cle;
      }
      cells[i].classList.toggle('last-word', !!lastCells[i] && !p);
    }
    marquePose = -1;
  }

  /* ---------- chevalet ---------- */
  function myRack() {
    return state.players[myIndex()].rack;
  }

  function usedRackPositions() {
    var used = {};
    pending.forEach(function (p) { used[p.rackPos] = true; });
    return used;
  }

  /* Position du chevalet AVANT laquelle insérer (-1 = à la fin), d'après le doigt. */
  function rackDropTarget(rects, fromPos, clientX) {
    for (var k = 0; k < rects.length; k++) {
      if (rects[k].pos === fromPos) continue;
      if (clientX < rects[k].left + rects[k].width / 2) return rects[k].pos;
    }
    return -1;
  }

  /*
   * Déplace la lettre `fromPos` du chevalet avant la position `target`.
   * Les positions des lettres déjà posées (pending) et la sélection suivent.
   */
  function moveRackTileTo(fromPos, target) {
    var rack = myRack();
    if (target === fromPos) { render(); return; }
    var order = [];
    for (var i = 0; i < rack.length; i++) order.push(i);
    order.splice(fromPos, 1);
    var insertAt = target === -1 ? order.length : order.indexOf(target);
    if (insertAt === -1) insertAt = order.length;
    order.splice(insertAt, 0, fromPos);
    var newRack = order.map(function (o) { return rack[o]; });
    var newPosOf = {};
    order.forEach(function (o, idx) { newPosOf[o] = idx; });
    for (i = 0; i < rack.length; i++) rack[i] = newRack[i];
    pending.forEach(function (p) { p.rackPos = newPosOf[p.rackPos]; });
    exchangeSel = exchangeSel.map(function (p) { return newPosOf[p]; });
    if (selected !== -1) selected = newPosOf[selected];
    son('drop', { volume: 0.4 });
    render();
  }

  /* Tuile fantôme qui suit le doigt pendant un glissement vers le plateau. */
  var fantomeActif = null;
  function retireFantome() {
    if (fantomeActif) { fantomeActif.remove(); fantomeActif = null; }
    marqueCible(-1, false);
  }
  function creeFantome(letter, blank) {
    retireFantome();
    var f = document.createElement('div');
    fantomeActif = f;
    f.className = 'mots-fantome';
    f.setAttribute('aria-hidden', 'true');
    f.innerHTML = tileHtml(letter === S.JOKER ? '★' : letter, blank, false);
    document.body.appendChild(f);
    return f;
  }
  function bougeFantome(f, x, y) {
    if (!f) return;
    f.style.left = x + 'px';
    f.style.top = y + 'px';
  }
  function caseSous(x, y) {
    var el = document.elementFromPoint(x, y);
    var c = el && el.closest ? el.closest('#board .cell') : null;
    return c ? parseInt(c.dataset.i, 10) : -1;
  }
  function marqueCible(idx, ok) {
    cells.forEach(function (c, i) {
      c.classList.toggle('cible', i === idx && ok);
      c.classList.toggle('cible-ko', i === idx && !ok);
    });
  }
  function caseLibre(idx) {
    return idx >= 0 && !state.board[idx] && !pending.some(function (p) { return p.index === idx; });
  }

  function renderRack() {
    var rackEl = $('rack');
    // un rendu pendant un glissement (message réseau…) : on nettoie le fantôme
    if (fantomeActif && fantomeActif.dataset.depuis === 'chevalet') retireFantome();
    rackEl.innerHTML = '';
    if (!state) return;
    var rack = myRack();
    var used = usedRackPositions();
    var drag = null; // {pos, el, x, y, mode, rects, target, fantome, survol}
    rack.forEach(function (letter, pos) {
      if (used[pos]) return;
      var b = document.createElement('button');
      b.className = 'rack-tile' + (letter === S.JOKER ? ' joker' : '');
      if (passHidden) b.classList.add('hidden-face');
      if (selected === pos) b.classList.add('selected');
      if (exchangeSel.indexOf(pos) !== -1) b.classList.add('exchange');
      var val = S.letterValue(letter);
      b.innerHTML = (letter === S.JOKER ? '★' : esc(letter)) + '<span class="val">' + (val || '') + '</span>';
      b.dataset.pos = pos;
      b.setAttribute('aria-label', passHidden ? 'Lettre cachée' : (letter === S.JOKER ? 'Joker' : 'Lettre ' + letter));
      // Un appui = sélection ; glissement horizontal = réorganisation ;
      // glissement vers le haut = pose directe sur le plateau.
      b.addEventListener('pointerdown', function (e) {
        if (passHidden || (e.button !== undefined && e.button > 0)) return;
        var rects = Array.prototype.slice.call(rackEl.querySelectorAll('.rack-tile'))
          .map(function (t) {
            var r = t.getBoundingClientRect();
            return { pos: parseInt(t.dataset.pos, 10), left: r.left, width: r.width, el: t };
          });
        drag = { pos: pos, el: b, x: e.clientX, y: e.clientY, mode: null, rects: rects, target: pos,
          fantome: null, survol: null, cible: -1 };
        try { b.setPointerCapture(e.pointerId); } catch (err) {}
      });
      b.addEventListener('pointermove', function (e) {
        if (!drag || drag.el !== b) return;
        var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.mode) {
          if (dy < -14 && Math.abs(dy) > Math.abs(dx) && peutJouer() && !exchangeMode) {
            drag.mode = 'plateau';
            b.classList.add('vers-plateau');
            drag.fantome = creeFantome(letter, false);
            drag.fantome.dataset.depuis = 'chevalet';
            son('pop', { volume: 0.35 });
          } else if (Math.abs(dx) > 12) {
            drag.mode = 'chevalet';
            b.classList.add('dragging');
          } else return;
        }
        if (drag.mode === 'plateau') {
          bougeFantome(drag.fantome, e.clientX, e.clientY);
          var idx = caseSous(e.clientX, e.clientY);
          drag.cible = idx;
          marqueCible(idx, caseLibre(idx));
          // survol du plateau non zoomé : il s'agrandit autour du doigt
          drag.px = e.clientX;
          drag.py = e.clientY;
          if (idx >= 0 && !zoom) {
            if (!drag.survol) {
              drag.survol = setTimeout(function () {
                if (drag && drag.mode === 'plateau' && !zoom && caseSous(drag.px, drag.py) >= 0) {
                  setZoom(true, null, false, { x: drag.px, y: drag.py });
                  drag.cible = caseSous(drag.px, drag.py);
                  marqueCible(drag.cible, caseLibre(drag.cible));
                }
                if (drag) drag.survol = null;
              }, 380);
            }
          } else if (drag.survol) { clearTimeout(drag.survol); drag.survol = null; }
          return;
        }
        b.style.transform = 'translateX(' + dx + 'px) translateY(-6px)';
        // les autres lettres s'écartent pour montrer où celle-ci va se poser
        drag.target = rackDropTarget(drag.rects, drag.pos, e.clientX);
        var slot = drag.rects.length > 1
          ? drag.rects[1].left - drag.rects[0].left
          : drag.rects[0].width + 6;
        var fromIdx = -1, targetIdx = drag.rects.length;
        drag.rects.forEach(function (rc, di) {
          if (rc.pos === drag.pos) fromIdx = di;
          if (rc.pos === drag.target) targetIdx = di;
        });
        drag.rects.forEach(function (rc, di) {
          if (rc.pos === drag.pos) return;
          var shift = 0;
          if (di > fromIdx && di < targetIdx) shift = -slot;
          else if (di >= targetIdx && di < fromIdx) shift = slot;
          rc.el.style.transform = shift ? 'translateX(' + shift + 'px)' : '';
        });
      });
      function finGlisse(annule) {
        if (!drag || drag.el !== b) return;
        var d = drag;
        drag = null;
        if (d.survol) clearTimeout(d.survol);
        d.rects.forEach(function (rc) { rc.el.style.transform = ''; });
        b.classList.remove('dragging', 'vers-plateau');
        if (d.fantome) { if (fantomeActif === d.fantome) fantomeActif = null; d.fantome.remove(); }
        marqueCible(-1, false);
        if (annule) return;
        if (d.mode === 'plateau') {
          zoomDoigt = d.px != null ? { x: d.px, y: d.py } : null;
          if (caseLibre(d.cible) && peutJouer()) poseLettre(pos, d.cible, true);
          else render();
        } else if (d.mode === 'chevalet') moveRackTileTo(pos, d.target);
        else onRackTap(pos);
      }
      b.addEventListener('pointerup', function (e) {
        if (drag && drag.mode === 'plateau') {
          drag.cible = caseSous(e.clientX, e.clientY);
        }
        finGlisse(false);
      });
      b.addEventListener('pointercancel', function () { finGlisse(true); });
      rackEl.appendChild(b);
    });
    if (!rackEl.childElementCount && !state.over) {
      rackEl.innerHTML = pending.length ? '' : '<span class="rack-vide">Chevalet vide</span>';
    }
    marquePioche();
  }

  /* Glisser une lettre déjà posée (pas encore validée) vers une autre case,
     ou hors du plateau pour la rendre au chevalet. */
  function debutGlissePlateau(e) {
    if (!state || !peutJouer() || exchangeMode) return;
    var idx = parseInt(e.currentTarget.dataset.i, 10);
    var pIdx = pending.findIndex(function (p) { return p.index === idx; });
    if (pIdx === -1) return;
    var cell = e.currentTarget, x0 = e.clientX, y0 = e.clientY, g = null;
    var p = pending[pIdx];
    function bouge(ev) {
      if (!g) {
        if (Math.abs(ev.clientX - x0) + Math.abs(ev.clientY - y0) < 10) return;
        g = { fantome: creeFantome(p.letter, p.blank), cible: -1 };
        var t = cell.querySelector('.tile');
        if (t) t.style.opacity = '.25';
      }
      bougeFantome(g.fantome, ev.clientX, ev.clientY);
      g.cible = caseSous(ev.clientX, ev.clientY);
      marqueCible(g.cible, g.cible === idx || caseLibre(g.cible));
    }
    function fin(ev) {
      document.removeEventListener('pointermove', bouge);
      document.removeEventListener('pointerup', fin);
      document.removeEventListener('pointercancel', fin);
      if (!g) return; // simple appui : le clic s'en charge
      ignoreClic = true;
      setTimeout(function () { ignoreClic = false; }, 60);
      if (fantomeActif === g.fantome) fantomeActif = null;
      g.fantome.remove();
      marqueCible(-1, false);
      var cible = ev.type === 'pointercancel' ? idx : caseSous(ev.clientX, ev.clientY);
      var k = pending.indexOf(p);
      if (k === -1) { render(); return; }
      if (cible === idx) { render(); return; }
      if (cible >= 0 && caseLibre(cible)) {
        p.index = cible;
        marquePose = cible;
        son('place');
        vibre('light');
      } else {
        pending.splice(k, 1); // lâchée hors du plateau : retour au chevalet
        son('back', { volume: 0.5 });
      }
      render();
    }
    document.addEventListener('pointermove', bouge);
    document.addEventListener('pointerup', fin);
    document.addEventListener('pointercancel', fin);
  }

  /* ---------- rendu global ---------- */
  var scoresAffiches = null;  // scores affichés (pour les faire défiler)
  var sacAffiche = null;

  function avatarDe(i) {
    var p = state.players[i];
    if (mode === 'solo' && i === 1) return { t: '🤖', bg: 'linear-gradient(135deg,#9aa3ff,#6b5cff)' };
    var moiIci = (mode === 'solo' && i === 0) || ((mode === 'host' || mode === 'guest') && i === myFixedIndex);
    if (moiIci) { var pr = profil(); return { t: pr.av, bg: fondAvatar(pr.teinte) }; }
    var c = TEINTES[(i + 2) % TEINTES.length];
    var initiale = (String(p.name || '?').trim().charAt(0) || '?').toUpperCase();
    return { t: initiale, bg: 'linear-gradient(135deg,' + c[0] + ',' + c[1] + ')' };
  }

  function renderBadges(delaiScore) {
    var bar = $('players-bar');
    if (bar.childElementCount !== state.players.length || bar.dataset.partie !== String(state.id)) {
      bar.innerHTML = '';
      state.players.forEach(function (_, i) {
        var badge = document.createElement('div');
        badge.className = 'player-badge';
        badge.id = 'badge-' + i;
        badge.innerHTML = '<span class="pb-av"></span><span class="pb-tx"><span class="p-name"></span>' +
          '<span class="p-score">0</span></span>';
        bar.appendChild(badge);
      });
      bar.dataset.partie = String(state.id);
      scoresAffiches = null;
    }
    if (!scoresAffiches || scoresAffiches.length !== state.players.length) {
      scoresAffiches = state.players.map(function (p) { return p.score; });
    }
    bar.classList.toggle('n4', state.players.length >= 4);
    state.players.forEach(function (p, i) {
      var badge = $('badge-' + i);
      var av = avatarDe(i);
      var avEl = badge.querySelector('.pb-av');
      if (avEl.textContent !== av.t) avEl.textContent = av.t;
      avEl.style.setProperty('--av-bg', av.bg);
      badge.querySelector('.p-name').textContent = p.name;
      var sc = badge.querySelector('.p-score');
      var avant = scoresAffiches[i];
      if (avant !== p.score && !reduit()) {
        (function (el, de, a) {
          setTimeout(function () {
            fxM().countUp(el, de, a, 750);
            badge.classList.remove('gagne');
            void badge.offsetWidth;
            if (a > de) badge.classList.add('gagne');
          }, delaiScore || 0);
        })(sc, avant, p.score);
      } else {
        sc.textContent = p.score;
      }
      scoresAffiches[i] = p.score;
      badge.classList.toggle('turn', !state.over && state.current === i);
      badge.classList.toggle('me', (mode === 'host' || mode === 'guest') && i === myFixedIndex);
      badge.classList.toggle('offline', mode === 'host' && isPeerOffline(i));
      badge.classList.toggle('pense', aiThinking && mode === 'solo' && i === 1);
    });
  }

  function isPeerOffline(playerIdx) {
    if (playerIdx === 0) return false;
    for (var i = 0; i < hostPeers.length; i++) {
      if (hostPeers[i].playerIndex === playerIdx) return !hostPeers[i].connected;
    }
    return false;
  }

  /* Le sac : nombre de lettres et jauge qui se vide. */
  function renderSac() {
    var el = $('bag-count');
    var n = state.bag.length;
    if (!el.querySelector('.sac-n')) {
      el.innerHTML = '<span class="sac-ic" aria-hidden="true">🎒</span><span class="sac-n"></span>' +
        '<span class="sac-jauge" aria-hidden="true"><i></i></span>';
    }
    var nEl = el.querySelector('.sac-n');
    if (sacAffiche !== null && sacAffiche !== n && !reduit()) {
      fxM().countUp(nEl, sacAffiche, n, 600);
      el.classList.remove('secoue');
      void el.offsetWidth;
      el.classList.add('secoue');
    } else nEl.textContent = n;
    sacAffiche = n;
    var total = 102 - 7 * state.players.length;
    el.style.setProperty('--plein', Math.max(0, Math.min(100, n / total * 100)).toFixed(0) + '%');
    el.classList.toggle('vide', n === 0);
    el.title = n + ' lettre' + (n > 1 ? 's' : '') + ' dans le sac';
    el.setAttribute('aria-label', el.title);
  }

  /* Nom d'un joueur pour les messages (« L’IA » en solo). */
  function nomJoueur(i) {
    return mode === 'solo' && i === 1 ? 'L’IA' : esc(state.players[i].name);
  }

  /* Dernière action d'un autre joueur que celui qui regarde : c'est elle
     que le bandeau rappelle (un « a joué » périmé ne reste jamais affiché). */
  function derniereActionTexte() {
    var h = state.history[state.history.length - 1];
    if (!h || h.player === myIndex() || state.over || !state.players[h.player]) return '';
    var qui = nomJoueur(h.player);
    if (h.type === 'move') {
      var mots = (h.words || []).map(function (w) { return esc(w.word); }).join(' + ');
      return '<span class="last-move-info">' + qui + ' a joué <strong>' + mots + '</strong> (' +
        (h.points | 0) + ' pts)</span>';
    }
    if (h.type === 'exchange') {
      return '<span class="last-move-info neutre">' + qui + ' a échangé ' + (h.count | 0) + ' lettre' +
        ((h.count | 0) > 1 ? 's' : '') + '</span>';
    }
    if (h.refus) {
      return '<span class="last-move-info neutre">' + qui + ' : mot refusé (' + esc(h.refus) + '), tour perdu</span>';
    }
    return '<span class="last-move-info neutre">' + qui + ' a passé son tour</span>';
  }

  function renderBanner() {
    var waiting = (mode === 'host' || mode === 'guest') && state.current !== myFixedIndex;
    var html;
    if (state.over) html = 'Partie terminée';
    else if (tirageEnCours) html = 'Tirage au sort…';
    else if (mode === 'solo' && state.current === 1) html = '🤖 L’IA réfléchit<span class="tb-pts"></span>';
    else html = 'Au tour ' + window.GG.de(esc(state.players[state.current].name)) + '<strong>' + esc(state.players[state.current].name) + '</strong>' + (waiting ? '…' : '');
    html += derniereActionTexte();
    var el = $('turn-banner');
    if (el.innerHTML !== html) el.innerHTML = html;
  }

  /* Ligne d'état (quand on ne pose pas de lettres) : conseil, coach, attente. */
  function renderStatut() {
    var el = $('zone-info');
    var ic = '', tx = '', cls = '';
    var moi = myIndex();
    if (astuce && Date.now() < astuce.fin) {
      ic = astuce.ic; tx = astuce.texte; cls = 'astuce';
    } else if (state.over) {
      ic = '🏁'; tx = 'Partie terminée.';
    } else if (tirageEnCours) {
      ic = '🎲'; tx = 'Tirage au sort : la lettre la plus proche du A commence.';
    } else if (coach.messages[moi] && canAct() && !passHidden) {
      ic = '💡'; tx = coach.messages[moi]; cls = 'coach';
    } else if (mode === 'solo' && state.current === 1) {
      ic = '🤖'; tx = 'L’IA cherche son coup…';
    } else if (canAct() && exchangeMode) {
      ic = '⇄'; tx = 'Touchez les lettres à rendre au sac, puis « Échanger ».';
    } else if (canAct()) {
      if (!state.moveCount) { ic = '★'; tx = 'Premier mot : il doit passer par l’étoile du centre.'; }
      else { ic = '👆'; tx = 'Touchez une lettre puis une case, ou faites-la glisser.'; }
    } else if (waitingHost) {
      ic = '⏳'; tx = 'Envoi du coup à l’hôte…';
    } else if (!passHidden) {
      ic = '⏳'; tx = 'Au tour ' + window.GG.de(esc(state.players[state.current].name)) + '<b>' + esc(state.players[state.current].name) + '</b>.';
    }
    var html = tx ? '<span class="zi-ic">' + ic + '</span><span class="zi-tx">' + tx + '</span>' : '';
    if (el.innerHTML !== html) el.innerHTML = html;
    el.className = cls;
  }

  /* Petit conseil passager dans la ligne d'état. */
  function indice(ic, texte, ms) {
    astuce = { ic: ic, texte: texte, fin: Date.now() + (ms || 3500) };
    if (state) renderStatut();
    var z = $('zone-info');
    z.classList.remove('mots-secoue');
    void z.offsetWidth;
    z.classList.add('mots-secoue');
    setTimeout(function () { if (state && astuce && Date.now() >= astuce.fin) { astuce = null; renderStatut(); } },
      (ms || 3500) + 60);
  }

  function render() {
    if (!state) return;
    if (!state.id) state.id = 'p' + Date.now().toString(36); // partie d'avant la V2
    majTailleCase();
    var nouveaux = detecteNouveaux();
    renderBadges(nouveaux.length ? 450 : 0);
    renderSac();
    renderBanner();
    renderBoard();
    renderRack();
    renderMoveInfo();
    renderStatut();
    $('ia-pense').classList.toggle('hidden', !(aiThinking && mode === 'solo'));

    var act = peutJouer();
    $('btn-play').disabled = !act || pending.length === 0;
    $('btn-pass').disabled = !act;
    $('btn-exchange').disabled = !act || state.bag.length < S.RACK_SIZE;
    $('btn-recall').disabled = pending.length === 0;
    $('btn-shuffle').disabled = !state || state.over || passHidden;
    $('exchange-bar').classList.toggle('hidden', !exchangeMode);
    $('actions').classList.toggle('hidden', exchangeMode);
    $('btn-exchange-ok').textContent = 'Échanger (' + exchangeSel.length + ')';
    if (nouveaux.length) animeEntrees(nouveaux);
    coachPrepare();
  }

  /* Premier mot hors dictionnaire d'un coup, ou null si tout est valide.
     Sans dictionnaire (pas encore chargé) : pas de verdict (null). */
  function invalidWord(words) {
    if (!dict) return null;
    for (var i = 0; i < words.length; i++) {
      if (!dict.set.has(words[i].word)) return words[i].word;
    }
    return null;
  }

  /* L'aperçu donne-t-il un verdict (vert / rouge) ? Seulement si le
     dictionnaire est là, et jamais avec la règle classique (le verdict
     tombe à la validation, sinon on sonderait le dictionnaire gratis). */
  function verdictVisible() {
    return !!dict && !(state.regles && state.regles.refus === 'perdu');
  }

  function renderMoveInfo() {
    var el = $('move-info');
    var bulle = $('board').querySelector('.bulle');
    if (!pending.length || !peutJouer()) {
      $('btn-play').classList.remove('pret');
      el.classList.add('hidden');
      el.classList.remove('good', 'bad', 'neutre');
      if (bulle) bulle.remove();
      return;
    }
    var res = S.checkMove(state, placementsFromPending());
    var verdict = verdictVisible();
    var bad = res.ok && verdict ? invalidWord(res.words) : null;
    var bon = res.ok && !bad;
    el.classList.remove('hidden');
    el.classList.toggle('good', bon && verdict);
    el.classList.toggle('bad', !res.ok || !!bad);
    el.classList.toggle('neutre', bon && !verdict);
    var tx, ic;
    if (!res.ok) {
      ic = '⚠️'; tx = esc(res.error);
    } else if (bad) {
      ic = '❌'; tx = '« ' + esc(bad) + ' » n’est pas dans le dictionnaire.';
    } else {
      ic = verdict ? '✅' : '🔢';
      tx = res.words.map(function (w) { return '<b>' + esc(w.word) + '</b> ' + w.score; }).join(' + ') +
        (res.bingo ? ' + <b>Scrabble !</b> 50' : '') + ' = <b>' + res.total + ' pts</b>' +
        (verdict ? '' : (dict ? ' <small>(vérifié à la validation)</small>' : ' <small>(dictionnaire en chargement)</small>'));
    }
    el.innerHTML = '<span class="zi-ic">' + ic + '</span><span class="zi-tx">' + tx + '</span>';
    // bulle de points sur le plateau, près de la dernière lettre posée
    var dernier = pending[pending.length - 1].index;
    if (!bulle) {
      bulle = document.createElement('div');
      bulle.className = 'bulle';
      $('board').appendChild(bulle);
    }
    var r = Math.floor(dernier / S.SIZE), c = dernier % S.SIZE;
    bulle.style.left = ((c + 0.85) / S.SIZE * 100).toFixed(2) + '%';
    bulle.style.top = ((r < 2 ? r + 1 : r) / S.SIZE * 100).toFixed(2) + '%';
    bulle.className = 'bulle ' + (!res.ok ? 'illegal' : (bad ? 'ko' : (verdict ? 'ok' : 'neutre'))) +
      (r < 2 ? ' dessous' : '');
    $('btn-play').classList.toggle('pret', bon);
    bulle.textContent = !res.ok ? '?' : (bad ? '✗' : '+' + res.total);
  }

  function placementsFromPending() {
    return pending.map(function (p) {
      return { index: p.index, letter: p.letter, blank: p.blank };
    });
  }

  /* ---------- interactions plateau / chevalet ---------- */
  function onRackTap(pos) {
    if (!peutJouer()) {
      if (state && !state.over && !passHidden) indice('⏳', 'Ce n’est pas encore votre tour.');
      return;
    }
    if (exchangeMode) {
      var at = exchangeSel.indexOf(pos);
      if (at === -1) exchangeSel.push(pos); else exchangeSel.splice(at, 1);
      son('toggle', { volume: 0.5 });
      render();
      return;
    }
    selected = (selected === pos) ? -1 : pos;
    son('select', { volume: 0.55 });
    vibre('select');
    render();
  }

  function onCellTap(ev) {
    if (ignoreClic) { ignoreClic = false; return; }
    if (!state) return;
    var idx = parseInt(ev.currentTarget.dataset.i, 10);
    var t = Date.now();
    var double = dernierTap.idx === idx && t - dernierTap.t < 380;
    dernierTap = { idx: idx, t: double ? 0 : t };
    var doigt = ev.clientX || ev.clientY ? { x: ev.clientX, y: ev.clientY } : null;
    zoomDoigt = doigt;
    if (!peutJouer() || exchangeMode) {
      if (double) setZoom(!zoom, idx, false, doigt);
      return;
    }
    // Reprendre une lettre en attente
    var pIdx = pending.findIndex(function (p) { return p.index === idx; });
    if (pIdx !== -1) {
      pending.splice(pIdx, 1);
      son('back', { volume: 0.5 });
      render();
      return;
    }
    if (state.board[idx]) {
      if (double) { setZoom(!zoom, idx, false, doigt); return; }
      if (selected !== -1) { indice('⛔', 'Cette case est déjà occupée.'); vibre('warning'); }
      return;
    }
    if (selected === -1) {
      // double appui sur une case vide : zoom ; sinon on guide le joueur
      if (double) { setZoom(!zoom, idx, false, doigt); return; }
      indice('👆', 'Choisissez d’abord une lettre de votre chevalet, puis touchez la case.');
      var rk = $('rack');
      rk.classList.remove('attention');
      void rk.offsetWidth;
      rk.classList.add('attention');
      setTimeout(function () { rk.classList.remove('attention'); }, 600);
      son('tap', { volume: 0.4 });
      vibre('warning');
      return;
    }
    poseLettre(selected, idx, false);
  }

  /* Pose la lettre `pos` du chevalet sur la case `idx`. */
  function poseLettre(pos, idx, viaGlisse) {
    var letter = myRack()[pos];
    if (letter === S.JOKER) {
      jokerTarget = { index: idx, rackPos: pos };
      openJoker();
      return;
    }
    var el = !viaGlisse ? $('rack').querySelector('.rack-tile[data-pos="' + pos + '"]') : null;
    var depuis = null;
    if (el) {
      // position mesurée AVANT le rendu (le chevalet est reconstruit)
      var r = el.getBoundingClientRect();
      depuis = { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width };
    }
    pending.push({ index: idx, letter: letter, blank: false, rackPos: pos });
    selected = -1;
    apresPose(idx, depuis, letter, false);
  }

  /* depuis : point de départ du vol {x, y, w} (null : pas de vol). */
  function apresPose(idx, depuis, letter, blank) {
    son('place');
    vibre('light');
    var autoZoom = !zoom && pending.length === 1;
    marquePose = idx;
    if (autoZoom) setZoom(true, idx, false, zoomDoigt);
    else if (zoom) centrerSiCache(idx);
    render();
    // la tuile vole du chevalet à sa case (quand le plateau ne bouge pas)
    if (depuis && !autoZoom && !reduit()) {
      var cible = cells[idx] && cells[idx].querySelector('.tile');
      if (cible) {
        cible.classList.add('arrive');
        fxM().flyTo({ x: depuis.x, y: depuis.y }, cells[idx], { html: '<div class="mots-vol" style="width:' +
          Math.round(depuis.w) + 'px;height:' + Math.round(depuis.w * 1.08) + 'px;--c:' + Math.round(depuis.w) + 'px">' +
          tileHtml(letter, blank, true) + '</div>',
          duration: 240, arc: 0.12, scaleTo: 'auto' }).then(function () {
          cible.classList.remove('arrive');
        });
      }
    }
  }

  /* Plateau zoomé : on ramène la case posée dans le champ si besoin. */
  function centrerSiCache(idx) {
    var sc = $('board-scroll'), c = cells[idx];
    if (!sc || !c) return;
    var a = sc.getBoundingClientRect(), b = c.getBoundingClientRect();
    if (b.left < a.left || b.right > a.right || b.top < a.top || b.bottom > a.bottom) centrerSur(idx, true);
  }

  function recallAll() {
    var avait = pending.length;
    pending = [];
    selected = -1;
    if (avait) son('back', { volume: 0.5 });
    render();
  }

  /* ---------- joker ---------- */
  function openJoker() {
    var box = $('joker-letters');
    if (!box.childElementCount) {
      'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').forEach(function (l) {
        var b = document.createElement('button');
        b.textContent = l;
        b.addEventListener('click', function () {
          var jt = jokerTarget;
          if (jt && state && caseLibre(jt.index)) {
            pending.push({ index: jt.index, letter: l, blank: true, rackPos: jt.rackPos });
            selected = -1;
          } else jt = null;
          jokerTarget = null;
          showOverlay('overlay-joker', false);
          if (jt) apresPose(jt.index, null, l, true); else render();
        });
        box.appendChild(b);
      });
    }
    showOverlay('overlay-joker', true);
  }

  /* ---------- confirmation générique ---------- */
  var confirmCb = null;
  function askConfirm(title, text, cb) {
    $('confirm-title').textContent = title;
    $('confirm-text').textContent = text;
    confirmCb = cb;
    showOverlay('overlay-confirm', true);
  }

  /* ---------- actions de jeu ---------- */
  var refusInvite = { cle: '', n: 0 }; // invité : essais refusés pendant ce tour

  /* Les tuiles posées tremblent, le mot est refusé. */
  function secoueRefus() {
    pending.forEach(function (p) {
      var t = cells[p.index] && cells[p.index].querySelector('.tile');
      if (!t) return;
      t.classList.remove('refus');
      void t.offsetWidth;
      t.classList.add('refus');
    });
    fxM().shake($('board-wrap'), 6);
    son('wrong');
    vibre('error');
  }

  /* Un mot n'est pas au dictionnaire : règle choisie (essais ou tour perdu). */
  function motRefuse(bad) {
    secoueRefus();
    var classique = !!(state.regles && state.regles.refus === 'perdu');
    if (mode === 'guest') {
      // l'hôte arbitre les coups ; ce téléphone compte les essais de son joueur
      var cle = state.id + ':' + state.history.length;
      if (refusInvite.cle !== cle) refusInvite = { cle: cle, n: 0 };
      refusInvite.n++;
      if (classique || refusInvite.n >= S.ESSAIS_MAX) {
        toast('« ' + bad + ' » n’est pas dans le dictionnaire : tour perdu.');
        pending = [];
        selected = -1;
        sendAction({ kind: 'pass' });
      } else {
        var reste = S.ESSAIS_MAX - refusInvite.n;
        toast('« ' + bad + ' » n’est pas dans le dictionnaire. Encore ' + reste + ' essai' + (reste > 1 ? 's' : '') + ' ce tour-ci.');
      }
      return;
    }
    var r = S.refuseMove(state, myIndex(), bad);
    if (!r.ok) { toast(r.error); return; }
    if (r.perdu) {
      toast('« ' + bad + ' » n’est pas dans le dictionnaire : tour perdu.');
      setTimeout(function () { afterLocalAction(); }, reduit() ? 0 : 450);
    } else {
      toast('« ' + bad + ' » n’est pas dans le dictionnaire. Encore ' + r.restants + ' essai' +
        (r.restants > 1 ? 's' : '') + ' ce tour-ci.');
      sauvePartie();
      render();
    }
  }

  function doPlay() {
    if (!peutJouer() || !pending.length) return;
    var placements = placementsFromPending();
    var pre = S.checkMove(state, placements);
    if (!pre.ok) {
      secoueRefus();
      toast(pre.error);
      return;
    }
    var bad = invalidWord(pre.words);
    if (bad) { motRefuse(bad); return; }
    if (mode === 'guest') {
      sendAction({ kind: 'move', placements: placements });
      return;
    }
    var res = S.playMove(state, myIndex(), placements);
    if (!res.ok) { secoueRefus(); toast(res.error); return; }
    afterLocalAction();
  }

  function doPass() {
    if (!peutJouer()) return;
    askConfirm('Passer le tour', 'Voulez-vous vraiment passer votre tour sans jouer ? (La partie s’arrête ' +
      'quand chaque joueur a passé trois fois de suite.)', function () {
      recallAll();
      if (mode === 'guest') {
        sendAction({ kind: 'pass' });
        return;
      }
      var res = S.passTurn(state, myIndex());
      if (!res.ok) { toast(res.error); return; }
      son('whoosh', { volume: 0.5 });
      afterLocalAction();
    });
  }

  function startExchange() {
    if (!peutJouer()) return;
    recallAll();
    exchangeMode = true;
    exchangeSel = [];
    son('open', { volume: 0.4 });
    render();
  }

  function confirmExchange() {
    if (!exchangeSel.length) { toast('Touchez d’abord les lettres à échanger.'); return; }
    var rack = myRack();
    var letters = exchangeSel.map(function (pos) { return rack[pos]; });
    // les lettres rendues filent vers le sac
    if (!reduit()) {
      exchangeSel.forEach(function (pos, k) {
        var el = $('rack').querySelector('.rack-tile[data-pos="' + pos + '"]');
        if (!el) return;
        setTimeout(function () {
          fxM().flyTo(el, $('bag-count'), { duration: 420, scaleTo: 0.35, arc: 0.3, rotate: -20 });
          el.style.opacity = '0';
        }, k * 70);
      });
    }
    son('swap');
    exchangeMode = false;
    exchangeSel = [];
    if (mode === 'guest') {
      sendAction({ kind: 'exchange', letters: letters });
      return;
    }
    var res = S.exchange(state, myIndex(), letters);
    if (!res.ok) { toast(res.error); render(); return; }
    setTimeout(afterLocalAction, reduit() ? 0 : 380);
  }

  /* Mélange les lettres restées au chevalet ; celles déjà posées sur le
     plateau y restent (elles gardent leur place). */
  function shuffleRack() {
    if (!state || state.over || passHidden) return;
    var rack = myRack();
    var used = usedRackPositions();
    var libres = [];
    for (var i = 0; i < rack.length; i++) if (!used[i]) libres.push(i);
    if (libres.length < 2) return;
    var perm = libres.slice();
    for (var essai = 0; essai < 5; essai++) {
      for (var a = perm.length - 1; a > 0; a--) {
        var b = Math.floor(Math.random() * (a + 1));
        var t = perm[a]; perm[a] = perm[b]; perm[b] = t;
      }
      var change = perm.some(function (x, k) { return rack[x] !== rack[libres[k]]; });
      if (change) break;
    }
    // positions à l'écran avant le mélange (pour l'animation)
    var avant = {};
    Array.prototype.forEach.call($('rack').querySelectorAll('.rack-tile'), function (el) {
      avant[el.dataset.pos] = el.getBoundingClientRect();
    });
    var lettres = perm.map(function (x) { return rack[x]; });
    libres.forEach(function (x, k) { rack[x] = lettres[k]; });
    selected = -1;
    exchangeSel = [];
    son('shuffle');
    render();
    if (reduit()) return;
    // chaque lettre glisse de son ancienne place à la nouvelle
    libres.forEach(function (x, k) {
      var el = $('rack').querySelector('.rack-tile[data-pos="' + x + '"]');
      var de = avant[perm[k]];
      if (!el || !de || !el.animate) return;
      var r = el.getBoundingClientRect();
      try {
        el.animate([{ transform: 'translate(' + (de.left - r.left) + 'px, -10px) rotate(' + (k % 2 ? 6 : -6) + 'deg)' },
          { transform: 'none' }], { duration: 360, easing: 'cubic-bezier(.34, 1.56, .64, 1)' });
      } catch (e) {}
    });
  }

  /* Après une action jouée sur ce téléphone (solo, local, hôte). */
  function afterLocalAction() {
    pending = [];
    selected = -1;
    exchangeMode = false;
    exchangeSel = [];
    if (zoom) setZoom(false);
    if (mode === 'host') broadcastState();
    // sur un seul téléphone : le chevalet du joueur suivant reste caché
    if (mode === 'local' && !state.over) passHidden = true;
    render();
    var delai = delaiAnimation();
    clearTimeout(delaiSuite);
    if (state.over) {
      delaiSuite = setTimeout(showEnd, delai);
      return;
    }
    sauvePartie();
    if (mode === 'solo' && state.current === 1) {
      delaiSuite = setTimeout(aiTurn, Math.min(delai, 1300));
      return;
    }
    if (mode === 'local') {
      delaiSuite = setTimeout(showPassDevice, delai);
    }
  }

  /* Durée de l'animation du dernier coup (avant de passer à la suite). */
  function delaiAnimation() {
    if (reduit()) return 250;
    var h = state && state.history[state.history.length - 1];
    if (h && h.bingo) return 2600;
    if (h && h.type === 'move') return 1400;
    return 700;
  }

  /* ---------- l'IA (Web Worker, repli sur le fil principal) ---------- */
  /* Un départ qui attend le dictionnaire (3,4 Mo, la toute première fois). S'il tarde, on le dit ; et la réponse est « non » si l'on a quitté
     l'écran entre-temps, même pour y revenir : ce jeu-là s'ouvrirait par-dessus la partie que l'on joue, et l'effacerait, ou à la place de
     celui que l'on prépare. */
  function dicoIci(besoin, deja) { // deja : l'écran le dit déjà
    var visite = passages, jouait = gameStarted(), jeu = pendingGame;
    var dit = deja ? 0 : setTimeout(function () { if (passages === visite) toast('Chargement du dictionnaire…'); }, 700);
    function la() { clearTimeout(dit); return passages === visite && gameStarted() === jouait && pendingGame === jeu; }
    return (besoin ? loadDict() : Promise.resolve()).then(la, la);
  }
  function loadDict() {
    if (dict) return Promise.resolve(dict);
    if (!dictPromise) {
      dictPromise = fetch('data/mots.txt')
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.text();
        })
        .then(construitDict)
        .then(function (d) {
          dict = d;
          // le dictionnaire arrive en cours de partie : l'aperçu donne son verdict
          if (state && currentGame === 'mots' && $('screen-game').classList.contains('active')) render();
          return dict;
        })
        .catch(function (e) {
          dictPromise = null;
          throw e;
        });
    }
    return dictPromise;
  }

  /* Le Set des 315 000 mots, construit par morceaux : jamais de longue
     tâche qui figerait l'écran (l'invité le charge en pleine partie). */
  function construitDict(text) {
    return new Promise(function (resolve) {
      var mots = String(text || '').split('\n');
      var set = new Set();
      var i = 0;
      (function morceau() {
        var fin = Math.min(mots.length, i + 20000);
        for (; i < fin; i++) {
          var w = mots[i];
          if (w.charCodeAt(w.length - 1) === 13) w = w.slice(0, -1);
          if (w.length >= 2 && w.charCodeAt(0) !== 35) set.add(w);
        }
        if (i < mots.length) setTimeout(morceau, 0);
        else resolve({ set: set, trie: null, niveau: null });
      })();
    });
  }

  var ia = { worker: null, ok: typeof Worker !== 'undefined', seq: 0, attente: {}, courants: null, dernierMs: null };
  function iaWorker() {
    if (ia.worker || !ia.ok) return ia.worker;
    try {
      ia.worker = new Worker('js/ai-worker.js');
      ia.worker.onmessage = function (e) {
        var m = e.data || {};
        var cb = ia.attente[m.id];
        if (!cb) return;
        delete ia.attente[m.id];
        clearTimeout(cb.minuteur);
        if (m.type === 'erreur') cb.echec(); else cb.ok(m);
      };
      ia.worker.onerror = function (ev) {
        if (ev && ev.preventDefault) ev.preventDefault();
        // worker indisponible (fichier absent, navigateur ancien) : repli définitif
        ia.ok = false;
        try { ia.worker.terminate(); } catch (e) {}
        ia.worker = null;
        var enCours = ia.attente;
        ia.attente = {};
        Object.keys(enCours).forEach(function (k) { clearTimeout(enCours[k].minuteur); enCours[k].echec(); });
      };
    } catch (e) {
      ia.ok = false;
      ia.worker = null;
    }
    return ia.worker;
  }

  /* Calcul sur le fil principal (repli) : on laisse d'abord l'écran respirer. */
  function iaLocale(type, d) {
    return loadDict().then(function () {
      var courants = ia.courants || (ia.courants = fetch('data/mots-courants.txt')
        .then(function (r) { return r.ok ? r.text() : ''; })
        .then(function (t) { if (t) window.AI.chargeCourants(dict, t); })
        .catch(function () {}));
      return courants;
    }).then(function () {
      return new Promise(function (res) {
        setTimeout(function () {
          try {
            if (type === 'coup') res({ action: window.AI.chooseAction(S, d.state, d.joueur, dict, d.niveau) });
            else res({ coup: window.AI.meilleurCoup(S, d.state, d.joueur, dict) });
          } catch (e) { res(type === 'coup' ? { action: { kind: 'pass' } } : { coup: null }); }
        }, 60);
      });
    }).catch(function () {
      return type === 'coup' ? { action: { kind: 'pass' } } : { coup: null };
    });
  }

  function demandeIA(type, d) {
    return new Promise(function (resolve) {
      var w = iaWorker();
      if (!w) { iaLocale(type, d).then(resolve); return; }
      var id = ++ia.seq;
      var fini = false;
      function repli() { if (fini) return; fini = true; iaLocale(type, d).then(resolve); }
      ia.attente[id] = {
        ok: function (m) { if (fini) return; fini = true; resolve(m); },
        echec: repli,
        minuteur: setTimeout(function () { if (ia.attente[id]) { delete ia.attente[id]; repli(); } }, 25000)
      };
      try {
        w.postMessage({ id: id, type: type, state: d.state, joueur: d.joueur, niveau: d.niveau });
      } catch (e) {
        delete ia.attente[id];
        repli();
      }
    });
  }

  function aiTurn() {
    if (mode !== 'solo' || !state || state.over || state.current !== 1 || tirageEnCours) return;
    if (aiThinking) return;
    aiThinking = true;
    render();
    var cle = state.id + ':' + state.history.length;
    var debut = Date.now();
    demandeIA('coup', { state: state, joueur: 1, niveau: aiLevel }).then(function (rep) {
      ia.dernierMs = rep && typeof rep.ms === 'number' ? rep.ms : Date.now() - debut;
      // la partie a pu changer entre-temps (quittée, recommencée)
      if (!state || mode !== 'solo' || cle !== state.id + ':' + state.history.length || state.current !== 1) {
        aiThinking = false;
        return;
      }
      // l'IA « réfléchit » au moins un instant : on voit l'animation
      var attente = reduit() ? 0 : Math.max(0, 1000 - (Date.now() - debut));
      setTimeout(function () { joueIA(rep && rep.action, cle); }, attente);
    });
  }

  function joueIA(action, cle) {
    if (!state || mode !== 'solo' || cle !== state.id + ':' + state.history.length) { aiThinking = false; return; }
    var res = null;
    if (action && action.kind === 'move') res = S.playMove(state, 1, action.placements);
    if (!res || !res.ok) {
      if (action && action.kind === 'exchange') res = S.exchange(state, 1, action.letters);
      if (!res || !res.ok) S.passTurn(state, 1);
    }
    aiThinking = false;
    sauvePartie();
    render();
    if (state.over) {
      clearTimeout(delaiSuite);
      delaiSuite = setTimeout(showEnd, delaiAnimation());
    }
  }

  /* ---------- coach : « le meilleur coup était… » ---------- */
  var coach = { cle: null, coup: null, pret: false, messages: {} };
  function coachPrepare() {
    if (!motsOptions().coach || !state || state.over || !peutJouer() || passHidden) return;
    var joueur = myIndex();
    var cle = state.id + ':' + state.history.length + ':' + joueur;
    if (coach.cle === cle) return;
    coach.cle = cle;
    coach.coup = null;
    coach.pret = false;
    demandeIA('coach', { state: state, joueur: joueur }).then(function (rep) {
      if (coach.cle !== cle) return;
      coach.coup = rep ? rep.coup : null;
      coach.pret = true;
    });
  }
  /* Après le coup du joueur de ce téléphone : message du coach. */
  function coachApres(h, n) {
    if (!motsOptions().coach || !coach.pret || coach.cle !== state.id + ':' + n + ':' + h.player) return;
    var b = coach.coup;
    if (!b) return;
    var mot = (b.words && b.words[0] && b.words[0].word) || b.principal || '';
    var texte;
    if (h.type === 'move' && h.points >= b.total) texte = 'Bravo, le meilleur coup possible !';
    else texte = 'Meilleur coup : <b>' + esc(mot) + '</b> (' + b.total + ' pts)';
    coach.messages[h.player] = texte;
  }

  /* ---------- animations des coups ---------- */
  var vu = { id: null, n: 0 };
  var dernierVuLocal = {};  // sur un seul téléphone : où en était chaque joueur

  /* Entrées de l'historique pas encore animées sur ce téléphone. */
  function detecteNouveaux() {
    if (vu.id !== state.id || state.history.length < vu.n) {
      vu = { id: state.id, n: state.history.length };
      scoresAffiches = null;
      sacAffiche = null;
      dernierVuLocal = {};
      return [];
    }
    if (state.history.length === vu.n) return [];
    var debut = vu.n;
    vu.n = state.history.length;
    return state.history.slice(debut).map(function (h, k) { return { h: h, n: debut + k }; }).slice(-3);
  }

  function animeEntrees(liste) {
    liste.forEach(function (e, k) {
      setTimeout(function () { animeEntree(e.h, e.n); }, k * 700);
    });
  }

  /* Centre (écran) d'un groupe de cases. */
  function centreCases(idxs) {
    var x = 0, y = 0, n = 0;
    idxs.forEach(function (i) {
      if (!cells[i]) return;
      var r = cells[i].getBoundingClientRect();
      x += r.left + r.width / 2; y += r.top + r.height / 2; n++;
    });
    return n ? { x: x / n, y: y / n } : null;
  }

  function estAMoi(joueur) {
    if (mode === 'local') return true; // l'auteur du coup tient encore le téléphone
    return joueur === myIndex();
  }

  function animeEntree(h, n) {
    if (!state) return;
    var fx = fxM();
    var moi = estAMoi(h.player);
    if (moi) coachApres(h, n);
    if (mode === 'local') dernierVuLocal[h.player] = n + 1;
    if (h.type === 'move') {
      var idxs = (h.cells || []).map(function (c) { return c.i; });
      if (zoom) setZoom(false, null, true); // on voit le coup en entier (sans animation : les vols partent juste)
      if (moi) illumine(h, idxs, 0, true);
      else arriveeAdverse(h, idxs);
      return;
    }
    var badge = $('badge-' + h.player);
    if (h.type === 'exchange') {
      if (moi) { if (mode !== 'local') piocheAnimee(h.tires || 0, 200); }
      else if (badge) {
        fx.floatText(badge, '⇄ ' + (h.count | 0), { color: '#9fe7ff', size: 20 });
        son('shuffle', { volume: 0.5 });
      }
      return;
    }
    if (!moi && badge) {
      fx.floatText(badge, h.refus ? '✗ refusé' : 'passe', { color: h.refus ? '#ff9aa5' : '#c9ccf5', size: 18 });
      son('whoosh', { volume: 0.4 });
    }
  }

  /* Mot validé : les lettres s'illuminent l'une après l'autre, les points jaillissent. */
  function illumine(h, idxs, delai, moi) {
    var fx = fxM();
    idxs.forEach(function (i, k) {
      var t = cells[i] && cells[i].querySelector('.tile');
      if (!t) return;
      t.style.setProperty('--d', (delai + k * 85) + 'ms');
      t.classList.remove('eclat');
      void t.offsetWidth;
      t.classList.add('eclat');
      setTimeout(function () { t.classList.remove('eclat'); }, delai + k * 85 + 700);
    });
    var pts = h.points | 0;
    setTimeout(function () {
      var c = centreCases(idxs);
      if (c) fx.floatText(c, '+' + pts, { color: '#ffd84a', size: pts >= 40 ? 34 : 28 });
      if (h.bingo) celebreScrabble();
      else if (pts >= 30) son('combo', { level: Math.min(8, Math.floor(pts / 10)) });
      else son('correct');
      if (!h.bingo) vibre(pts >= 30 ? 'medium' : 'light');
      if (c && pts >= 20 && !h.bingo) fx.burst(c, { count: Math.min(30, 8 + pts / 2), shape: 'star' });
    }, delai + idxs.length * 85 + 80);
    // mes nouvelles lettres tirées du sac, pendant que le mot brille (pas sur un seul
    // téléphone : c'est déjà le joueur suivant qui regarde)
    if (moi && mode !== 'local' && h.tires) piocheAnimee(h.tires, delai + 250);
  }

  /* Coup adverse : ses tuiles arrivent de son badge et se posent une à une. */
  function arriveeAdverse(h, idxs) {
    var fx = fxM();
    var badge = $('badge-' + h.player);
    if (zoom) setZoom(false, null, true);
    if (reduit() || !badge) { illumine(h, idxs, 0); return; }
    idxs.forEach(function (i, k) {
      var t = cells[i] && cells[i].querySelector('.tile');
      if (!t) return;
      t.classList.add('arrive');
      var c = (h.cells[k] || {});
      setTimeout(function () {
        fx.flyTo(badge, cells[i], {
          html: '<div class="mots-vol" style="--c:' + Math.round(cells[i].offsetWidth) + 'px">' +
            tileHtml(c.l || '?', !!c.b, false) + '</div>',
          duration: 420, arc: 0.22, scaleTo: 1
        }).then(function () {
          t.classList.remove('arrive');
          son('place', { volume: 0.45 });
        });
      }, k * 110);
    });
    setTimeout(function () { illumine(h, idxs, 0); }, idxs.length * 110 + 380);
  }

  /* Nouvelles lettres : elles volent du sac jusqu'au chevalet. Les tuiles
     encore « en vol » restent cachées même si le chevalet est redessiné
     entre-temps (tour de l'IA, message réseau). */
  var pioche = { reste: 0, filet: null };
  function tuilesChevalet() { return Array.prototype.slice.call($('rack').querySelectorAll('.rack-tile')); }
  function marquePioche() {
    if (!pioche.reste) return;
    var t = tuilesChevalet();
    t.slice(-pioche.reste).forEach(function (el) { el.classList.add('a-venir'); });
  }
  function piocheAnimee(n, delai) {
    if (!n || reduit() || passHidden) return;
    n = Math.min(n, tuilesChevalet().length);
    if (!n) return;
    pioche.reste = n;
    marquePioche();
    clearTimeout(pioche.filet);
    // filet de sécurité : jamais de tuile cachée pour de bon
    pioche.filet = setTimeout(function () {
      pioche.reste = 0;
      tuilesChevalet().forEach(function (el) { el.classList.remove('a-venir'); });
    }, (delai || 0) + n * 90 + 1500);
    setTimeout(function () {
      var sac = $('bag-count');
      for (var k = 0; k < n; k++) {
        (function (k) {
          setTimeout(function () {
            var t = tuilesChevalet(), el = t[t.length - n + k];
            if (!el || passHidden) { pioche.reste = Math.max(0, pioche.reste - 1); return; }
            son('deal', { volume: 0.4 });
            fxM().flyTo(sac, el, {
              html: '<div class="mots-vol" style="width:' + Math.round(el.offsetWidth) + 'px;height:' +
                Math.round(el.offsetHeight) + 'px"><div class="tile" style="background:var(--bois)"></div></div>',
              duration: 380, arc: 0.25, scaleTo: 1
            }).then(function () {
              pioche.reste = Math.max(0, pioche.reste - 1);
              var t2 = tuilesChevalet(), el2 = t2[t2.length - n + k];
              if (el2) { el2.classList.remove('a-venir'); el2.classList.add('nouvelle'); }
            });
          }, k * 90);
        })(k);
      }
    }, delai || 0);
  }

  /* « Scrabble ! » : les 7 lettres posées d'un coup, fêtées en grand. */
  function celebreScrabble() {
    var fx = fxM();
    var el = document.createElement('div');
    el.className = 'mots-scrabble';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = '<span class="ms-t">SCRABBLE !</span><span class="ms-s">+50 points</span>';
    document.body.appendChild(el);
    setTimeout(function () { el.remove(); }, 2300);
    fx.confetti({ count: 140 });
    son('fanfare');
    vibre('success');
  }

  /* ---------- tirage au sort du premier joueur ---------- */
  function animeTirage(suite) {
    suite = suite || function () {};
    if (!state || !state.tirage || !state.tirage.length || state.history.length || tirageVu === state.id) {
      suite();
      return;
    }
    tirageVu = state.id;
    var vieux = $('mots-tirage');
    if (vieux) vieux.remove();
    tirageEnCours = true;
    var tours = state.tirage;
    var el = document.createElement('div');
    el.id = 'mots-tirage';
    var html = '<h3>🎲 Qui commence ?</h3><p class="mt-regle">Chacun pioche une lettre : la plus proche du A ' +
      'commence (le joker bat tout).</p>';
    var d = 0;
    tours.forEach(function (tour, k) {
      if (k > 0) html += '<p class="mt-regle">Égalité ! Les ex æquo repiochent :</p>';
      html += '<div class="mt-ligne">';
      var meilleur = Math.min.apply(null, tour.map(function (t) { return S.rangTirage(String(t.l)); }));
      tour.forEach(function (t) {
        var l = typeof t.l === 'string' ? t.l : '?';
        var gagne = k === tours.length - 1 && t.p === state.premier;
        var exAequo = k < tours.length - 1 && S.rangTirage(l) === meilleur;
        html += '<div class="mt-joueur' + (k === tours.length - 1 ? (gagne ? ' fin premier-a-venir' : ' fin') :
          (exAequo ? '' : ' hors-a-venir')) +
          '" data-p="' + (t.p | 0) + '"><div class="mt-tuile" style="--d:' + d + 'ms"><div class="mt-dos"></div>' +
          '<div class="tile' + (l === '?' ? ' blank' : '') + '" style="--d:' + d + 'ms">' +
          (l === '?' ? '★' : esc(l)) + '</div></div><span>' + esc((state.players[t.p] || {}).name || '') + '</span></div>';
        d += 260;
      });
      html += '</div>';
      d += 300;
    });
    var gagnant = state.players[state.premier] ? state.players[state.premier].name : '';
    html += '<p class="mt-resultat" style="animation-delay:' + d + 'ms">' + esc(gagnant) + ' commence !</p>';
    el.innerHTML = html;
    $('board-wrap').appendChild(el);
    render();
    var fini = false;
    function termine() {
      if (fini) return;
      fini = true;
      el.classList.add('sort');
      setTimeout(function () { el.remove(); }, 420);
      tirageEnCours = false;
      render();
      suite();
    }
    el.addEventListener('click', termine);
    if (reduit()) {
      el.querySelectorAll('.mt-dos').forEach(function (x) { x.style.display = 'none'; });
      setTimeout(termine, 1200);
      return;
    }
    // bruitages des lettres retournées, puis le vainqueur
    var nb = 0;
    tours.forEach(function (tour) { nb += tour.length; });
    for (var i = 0; i < nb; i++) (function (k) { setTimeout(function () { son('flip', { volume: 0.55 }); }, k * 260 + 150); })(i);
    setTimeout(function () {
      el.querySelectorAll('.mt-joueur.hors-a-venir, .mt-joueur.fin:not(.premier-a-venir)').forEach(function (x) { x.classList.add('hors'); });
      el.querySelectorAll('.premier-a-venir').forEach(function (x) { x.classList.add('premier'); });
      son('reveal');
    }, d);
    setTimeout(termine, d + 1500);
  }

  /* Début d'une partie jouée sur ce téléphone : tirage, puis la suite. */
  function debutPartie() {
    // sur un seul téléphone, personne ne voit encore de chevalet
    if (mode === 'local') passHidden = true;
    animeTirage(function () {
      if (!state) return;
      if (mode === 'local') showPassDevice();
      else if (mode === 'solo' && state.current === 1) aiTurn();
    });
  }

  /* ---------- mode local : passage du téléphone ---------- */
  function showPassDevice() {
    if (!state || state.over) return;
    passHidden = true;
    if (zoom) setZoom(false);
    $('pass-name').textContent = state.players[state.current].name;
    showOverlay('overlay-pass', true);
    son('whoosh');
    render();
  }

  /* Sur un seul téléphone : le joueur qui reprend l'appareil voit rejouer
     les coups des autres depuis son dernier tour. */
  function rejoueDepuisDernierTour() {
    if (mode !== 'local' || !state || reduit()) return;
    var moi = state.current;
    var depuis = dernierVuLocal[moi] != null ? dernierVuLocal[moi] : 0; // 1er tour : depuis le début
    var liste = [];
    for (var n = depuis; n < state.history.length; n++) {
      var h = state.history[n];
      if (h.player !== moi && h.type === 'move') liste.push({ h: h, n: n });
    }
    liste.slice(-2).forEach(function (e, k) {
      setTimeout(function () {
        arriveeAdverse(e.h, (e.h.cells || []).map(function (c) { return c.i; }));
      }, 250 + k * 1100);
    });
  }

  /* ---------- historique ---------- */
  function renderHistory() {
    var list = $('history-list');
    if (!state || !state.history.length) {
      list.innerHTML = '<p>Aucun coup joué pour l’instant.</p>';
      return;
    }
    list.innerHTML = state.history.map(function (h) {
      var name = esc(state.players[h.player] ? state.players[h.player].name : '?');
      var txt;
      if (h.type === 'move') {
        txt = (h.words || []).map(function (w) { return esc(w.word); }).join(' + ') +
          (h.bingo ? ' <em>Scrabble !</em>' : '');
      } else if (h.type === 'exchange') {
        txt = 'échange ' + (h.count | 0) + ' lettre' + ((h.count | 0) > 1 ? 's' : '');
      } else if (h.refus) {
        txt = '<span class="mh-refus">mot refusé (' + esc(h.refus) + ') : tour perdu</span>';
      } else {
        txt = 'passe son tour';
      }
      var pts = h.points | 0;
      return '<div class="h-row mh-row"><span class="mh-tx"><strong>' + name + '</strong> — ' + txt + '</span>' +
        '<span class="mh-pts' + (pts ? '' : ' zero') + '">' + (pts ? '+' + pts : '0') + '</span></div>';
    }).reverse().join('');
  }

  /* ---------- fin de partie ---------- */
  function showEnd() {
    if (!state || !state.over) return;
    var det = $('end-detail');
    var lines = [];
    var fd = state.finalDetail;
    var parJoueur = {};
    if (fd) {
      (fd.detail || []).forEach(function (d) { parJoueur[d.player] = d; });
      if (fd.reason === 'playout') {
        lines.push('<p class="fin-raison">🏁 <b>' + esc((state.players[fd.finisher] || {}).name || '') + '</b> a posé toutes ' +
          'ses lettres : celles des autres lui reviennent.</p>');
      } else {
        lines.push('<p class="fin-raison">🏁 Chacun a passé trois fois de suite : les lettres restantes ' +
          'sont déduites.</p>');
      }
    }
    var ranked = state.players.map(function (p, i) { return { name: p.name, score: Number(p.score) || 0, i: i }; })
      .sort(function (a, b) { return b.score - a.score; });
    var medailles = ['🥇 ', '🥈 ', '🥉 ', ''];
    ranked.forEach(function (r, k) {
      var d = parJoueur[r.i];
      var detail = '';
      if (d) {
        var delta = Number(d.delta) || 0;
        if (delta < 0) {
          detail = (d.avant | 0) + ' <span class="moins">− ' + (-delta) + '</span> (lettres restantes : ' +
            (Array.isArray(d.lettres) ? d.lettres : []).map(function (l) { return l === '?' ? '★' : esc(l); }).join('') + ')';
        } else if (delta > 0) {
          detail = (d.avant | 0) + ' <span class="plus">+ ' + delta + '</span> (lettres des autres)';
        } else {
          detail = (d.avant | 0) + ' (aucune lettre restante)';
        }
      }
      // ex æquo : même médaille (rang = nombre de joueurs strictement devant)
      var rang = ranked.filter(function (x) { return x.score > r.score; }).length;
      lines.push('<div class="final-line"><span class="fl-g"><span class="fl-n">' + (medailles[rang] || '') +
        esc(r.name) + '</span>' + (detail ? '<span class="fl-d">' + detail + '</span>' : '') +
        '</span><strong>' + r.score + ' pt' + (Math.abs(r.score) > 1 ? 's' : '') + '</strong></div>');
    });
    // statistiques de la partie : une ligne par joueur
    var st = S.stats(state);
    lines.push('<div class="fin-stats"><table class="fs-table" aria-label="Statistiques de la partie"><thead><tr>' +
      '<th>📊 Stats</th><th title="Meilleur mot">⭐ Meilleur mot</th><th title="Points par coup">Moy.</th>' +
      '<th title="Scrabbles">🎉</th></tr></thead><tbody>' +
      state.players.map(function (p, i) {
        var s = st[i];
        return '<tr><th>' + esc(p.name) + '</th><td>' +
          (s.meilleur ? '<b>' + esc(s.meilleur.mot) + '</b> ' + s.meilleur.points : '—') + '</td><td>' +
          String(s.moyenne).replace('.', ',') + '</td><td>' + s.scrabbles +
          (s.refus ? ' <small title="mots refusés">(' + s.refus + '✗)</small>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>');
    det.innerHTML = lines.join('');
    var w = $('end-winner');
    var gagnants = S.gagnants(state);
    if (!gagnants.length) {
      // le titre dit déjà « Égalité ! » : on nomme les ex æquo
      var tete = ranked.filter(function (x) { return x.score === ranked[0].score; })
        .map(function (x) { return x.name; });
      w.textContent = tete.length > 1 ? 'Ex æquo : ' + tete.join(' et ') : '';
    } else if (gagnants.length === 1) {
      w.textContent = mode === 'solo' && gagnants[0] === 1 ? 'L’IA gagne !' : state.players[gagnants[0]].name + ' gagne !';
    } else {
      w.textContent = gagnants.map(function (g) { return state.players[g].name; }).join(' et ') + ' gagnent !';
    }
    $('btn-end-new').classList.toggle('hidden', mode === 'guest');
    effaceSauvegarde();
    var humainsMots = mode === 'solo' ? [0] : (mode === 'local' ? null : [myFixedIndex]);
    var serreMots = false;
    if (humainsMots && gagnants.length) {
      var sw = Math.max.apply(null, gagnants.map(function (g) { return Number(state.players[g].score) || 0; }));
      var sh = Math.max.apply(null, humainsMots.map(function (g) { return Number(state.players[g].score) || 0; }));
      serreMots = sw > 0 && sh >= 0.8 * sw;
    }
    celebreFin('mots', gagnants, humainsMots, serreMots);
    showOverlay('overlay-end', true);
  }

  function newGameSamePlayers() {
    var names = state.players.map(function (p) { return p.name; });
    state = S.newGame(names, { refus: state.regles && state.regles.refus });
    pending = [];
    selected = -1;
    exchangeMode = false;
    exchangeSel = [];
    passHidden = false;
    aiThinking = false;
    coach = { cle: null, coup: null, pret: false, messages: {} };
    clearTimeout(delaiSuite);
    showOverlay('overlay-end', false);
    if (mode === 'host') {
      hostPeers.forEach(function (peer) {
        if (peer.connected) peer.net.send({ t: 'init', state: wordsRedactFor(peer.playerIndex), you: peer.playerIndex });
      });
    }
    if (zoom) setZoom(false);
    render();
    if (mode === 'host') animeTirage();
    else debutPartie();
  }

  /* Options de Words sur les écrans de configuration (solo et sur ce
     téléphone) : niveau « expert », coach, règle du mot refusé. */
  function injecteOptionsMots() {
    var niveaux = $('ai-level');
    if (niveaux && !niveaux.querySelector('[data-level="expert"]')) {
      var bx = document.createElement('button');
      bx.className = 'count-btn level-btn';
      bx.dataset.level = 'expert';
      bx.textContent = '🧠 Expert';
      niveaux.appendChild(bx);
    }
    function bloc(avant, suffixe) {
      if (!avant || $('mots-opt-coach-' + suffixe)) return;
      var d = document.createElement('div');
      d.className = 'mots-options';
      d.innerHTML =
        '<div class="reglage" role="switch" tabindex="0" id="mots-opt-coach-' + suffixe + '"><span class="rg-ic">💡</span>' +
        '<span class="rg-tx">Coach<small>Après chaque coup : le meilleur coup possible.</small></span>' +
        '<span class="interrupteur"></span></div>' +
        '<div class="reglage" role="switch" tabindex="0" id="mots-opt-refus-' + suffixe + '"><span class="rg-ic">📕</span>' +
        '<span class="rg-tx">Règle classique<small>Mot refusé = tour perdu (sinon : 3 essais par tour).</small></span>' +
        '<span class="interrupteur"></span></div>';
      avant.parentNode.insertBefore(d, avant);
      function maj() {
        var op = motsOptions();
        [['coach', op.coach], ['refus', op.refus === 'perdu']].forEach(function (x) {
          ['solo', 'local'].forEach(function (s) {
            var e = $('mots-opt-' + x[0] + '-' + s);
            if (!e) return;
            e.classList.toggle('on', !!x[1]);
            e.setAttribute('aria-checked', x[1] ? 'true' : 'false');
          });
        });
      }
      function bascule(cle) {
        return function (ev) {
          if (ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
          if (ev.type === 'keydown') ev.preventDefault();
          var op = motsOptions();
          if (cle === 'coach') motsOptionsSet('coach', !op.coach);
          else motsOptionsSet('refus', op.refus === 'perdu' ? 'essais' : 'perdu');
          son('toggle');
          maj();
        };
      }
      ['coach', 'refus'].forEach(function (cle) {
        var e = $('mots-opt-' + cle + '-' + suffixe);
        e.addEventListener('click', bascule(cle));
        e.addEventListener('keydown', bascule(cle));
      });
      maj();
    }
    bloc($('btn-solo-start'), 'solo');
    bloc($('btn-local-start'), 'local');
  }

  /* =================================================================
   *  MINI-JEUX — contrôleur générique (catalogue, local et réseau)
   * ================================================================= */

  function gameLabel() {
    if (pendingGame === 'mots') return 'Words';
    var mod = window.GG.byId[pendingGame];
    return mod ? mod.nom : '';
  }


  /* =================================================================
   *  V2 — PROFIL, STATISTIQUES, RÉCENTS, REPRISE, CÉLÉBRATION, RÉGLAGES
   * ================================================================= */

  function lis(cle, defaut) {
    try { var v = JSON.parse(localStorage.getItem(cle) || 'null'); return v == null ? defaut : v; }
    catch (e) { return defaut; }
  }
  function ecris(cle, v) {
    try { localStorage.setItem(cle, JSON.stringify(v)); } catch (e) {}
  }

  /* ---------- profil : prénom, avatar, couleur, retenus pour toujours ---------- */
  var AVATARS = ['🙂', '😎', '🤠', '🥳', '🤓', '😺', '🦊', '🐼', '🐸', '🦁', '🐯', '🐵',
    '🦄', '🐙', '👾', '🐧', '🦉', '🐨', '🐶', '🐱', '🐻', '🐰', '🦖', '🐝'];
  var TEINTES = [
    ['#ffcf5c', '#ff6b8b'], ['#6be38a', '#1fa37a'], ['#5ee7ff', '#3b82f6'],
    ['#c471f5', '#fa71cd'], ['#ffa24f', '#ff4f4f'], ['#9aa3ff', '#6b5cff'], ['#f7f7f7', '#9aa0c8']
  ];
  function profil() {
    var p = lis('gg-profil', {});
    return { nom: typeof p.nom === 'string' ? p.nom.slice(0, 14) : '', av: p.av || '🙂',
      teinte: TEINTES[p.teinte] ? p.teinte : 0 };
  }
  function profilSet(p) { ecris('gg-profil', p); majProfilChip(); }
  function monNom(defaut) { return profil().nom || defaut; }
  function fondAvatar(t) {
    var c = TEINTES[t] || TEINTES[0];
    return 'linear-gradient(135deg,' + c[0] + ',' + c[1] + ')';
  }
  function majProfilChip() {
    var p = profil();
    $('profil-av').textContent = p.av;
    $('profil-av').style.setProperty('--av-bg', fondAvatar(p.teinte));
    $('profil-nom').textContent = p.nom || 'Mon profil';
  }
  /* Un prénom tapé dans un écran de configuration devient celui du profil. */
  function retiensNom(v) {
    v = (v || '').trim().slice(0, 14);
    if (!v || /^(joueur|vous|invité)( ?\d+)?$/i.test(v)) return;
    var p = profil();
    if (p.nom === v) return;
    p.nom = v;
    profilSet(p);
  }
  var CHAMPS_MON_NOM = ['solo-name', 'msolo-name', 'mini-name-1', 'local-name-1', 'host-name', 'join-name', 'online-name'];
  function prefillNoms() {
    var n = profil().nom;
    if (!n) return;
    CHAMPS_MON_NOM.forEach(function (id) { if ($(id)) $(id).value = n; });
  }

  /* ---------- statistiques par jeu ---------- */
  function stats() { return lis('gg-stats', {}); }
  function noteStat(jeu, issue) {
    var st = stats();
    var j = st[jeu] || { jouees: 0, gagnees: 0, serie: 0, record: 0 };
    j.jouees++;
    if (issue === 'gagne') { j.gagnees++; j.serie++; j.record = Math.max(j.record, j.serie); }
    else if (issue === 'perdu') j.serie = 0;
    st[jeu] = j;
    ecris('gg-stats', st);
  }
  /* Jeux sans fin (l'aventure de Bonbons) : chaque niveau terminé compte
     dans les statistiques, une seule fois (mod.bilan → {id, issue}). */
  function noteBilan() {
    if (!miniMod || !miniMod.bilan || !miniState || mode !== 'local') return;
    var b = null;
    try { b = miniMod.bilan(miniState); } catch (e) { b = null; }
    if (!b || !b.id) return;
    var vus = lis('gg-bilans', {});
    var cle = currentGame;
    if (vus[cle] === String(b.id)) return;
    vus[cle] = String(b.id);
    ecris('gg-bilans', vus);
    noteStat(cle, b.issue === 'gagne' ? 'gagne' : b.issue === 'perdu' ? 'perdu' : 'fini');
  }
  function recents() { return lis('gg-recents', []); }
  function noteRecent(jeu) {
    var r = recents().filter(function (x) { return x !== jeu; });
    r.unshift(jeu);
    ecris('gg-recents', r.slice(0, 6));
  }

  /* ---------- la fin d'une partie se fête ----------
     gagnants : indices, [] = égalité, 'tous' = victoire collective,
     null = défaite collective, undefined = inconnu.
     humains : indices joués sur CE téléphone (null = tout le monde, hotseat). */
  /* serre : la défaite s'est jouée à peu de chose (« Perdu, de peu… »).
     Inconnu ou écrasante : simplement « Perdu… ». */
  function celebreFin(jeu, gagnants, humains, serre) {
    var fx = window.GG.fx, sfx = window.GG.sfx;
    var titre = 'Fin de partie', trophee = '🏁', issue = 'fini';
    var moiGagne = false;
    if (gagnants === 'tous') { moiGagne = true; }
    else if (Array.isArray(gagnants) && gagnants.length) {
      moiGagne = !humains || gagnants.some(function (g) { return humains.indexOf(g) !== -1; });
    }
    if (gagnants === 'tous') { titre = 'Victoire collective !'; trophee = '🏆'; issue = 'gagne'; }
    else if (gagnants === null) { titre = 'Perdu…'; trophee = '🕯️'; issue = 'perdu'; }
    else if (Array.isArray(gagnants) && !gagnants.length) { titre = 'Égalité !'; trophee = '🤝'; issue = 'egalite'; }
    else if (Array.isArray(gagnants)) {
      if (!humains) { titre = 'Bravo !'; trophee = '🏆'; issue = 'fini'; }
      else if (moiGagne) { titre = 'Victoire !'; trophee = '🏆'; issue = 'gagne'; }
      else { titre = serre ? 'Perdu, de peu…' : 'Perdu…'; trophee = serre ? '🥈' : '🎲'; issue = 'perdu'; }
    }
    $('end-titre').textContent = titre;
    $('end-trophee').textContent = trophee;
    $('overlay-end').dataset.issue = issue;
    noteStat(jeu, humains ? issue : 'fini');
    setTimeout(function () {
      if (issue === 'gagne' || (issue === 'fini' && trophee === '🏆')) {
        fx.confetti({ count: 160 });
        sfx.play('win');
        window.GG.haptic('success');
      } else if (issue === 'perdu') {
        sfx.play('lose');
        window.GG.haptic('warning');
      } else {
        sfx.play('draw');
      }
    }, 180);
  }

  /* ---------- reprendre une partie interrompue ----------
     Les parties jouées sur CE téléphone (seul contre l'IA ou à plusieurs
     en se le passant) sont enregistrées à chaque coup : bouton retour,
     appel entrant, appli fermée par Android… on reprend là où on était. */
  var SAUVE_CLE = 'gg-partie';
  var sauveMinuteur = null;
  /* « Reprendre » n'en montre qu'une, la dernière jouée, mais on n'en perd pas d'autre. Une partie se reconnaît à sa marque (« p »), que lui donne
     la page qui la joue : quitter un écran n'efface que la partie que l'on y jouait, jamais celle qui attend. Et celle dont une nouvelle prend la
     place est mise de côté ; elle revient quand la nouvelle est finie, quittée ou oubliée. */
  var COTE_CLE = 'gg-parties', COTE_MAX = 3;
  var maPartie = '', nPartie = 0;
  function sauvePartie() {
    clearTimeout(sauveMinuteur);
    sauveMinuteur = setTimeout(function () { sauveMinuteur = null; sauveMaintenant(); }, 250);
  }
  /* L'hôte d'une partie en ligne peut avoir l'appli ouverte dans deux onglets. La partie est à la dernière page qui l'a ouverte (« la » : le
     relais l'y a rejointe) : l'autre a vieilli, elle ne la rejoint plus d'elle-même, tout le monde reviendrait en arrière. Une page qui la
     demande sans jamais arriver au relais n'arrête personne. Un téléphone qui ne garde rien : on n'en sait rien */
  var PAGE_CLE = 'gg-page', PAGE = Date.now().toString(36) + Math.random().toString(36).slice(2, 8), pageSure = false;
  function prendsPage(code, la) {
    ecris(PAGE_CLE, { code: code, page: PAGE, la: !!la });
    pageSure = (lis(PAGE_CLE, null) || {}).page === PAGE;
  }
  function autrePage(code) {
    var q = pageSure ? lis(PAGE_CLE, null) : null;
    return !!q && !!q.la && q.code === code && q.page !== PAGE;
  }
  /* un jeu peut dire qu'il n'y a rien à reprendre (Bonbons sur sa carte, les simulateurs, qui gardent tout eux-mêmes) :
     ni sauvegarde, ni « la partie en cours sera perdue » en quittant */
  function rienAReprendre() {
    if (!miniState || !miniMod || mode !== 'local' || !miniMod.aReprendre) return false;
    try { return miniMod.aReprendre(miniState) === false; } catch (e) { return false; }
  }
  function sauveMaintenant() {
    var sv = null;
    if (partieAilleurs()) return;
    if (rienAReprendre()) { retirePartie(maPartie); return; }
    if (miniState && miniMod && mode === 'local' && !miniMod.over(miniState)) {
      sv = { v: 2, type: 'mini', jeu: currentGame, bots: miniBots, state: miniState, me: miniMe, ts: Date.now() };
    } else if (state && (mode === 'solo' || mode === 'local') && currentGame === 'mots' && !state.over) {
      sv = { v: 2, type: 'mots', mode: mode, niveau: aiLevel, state: state, ts: Date.now() };
    }
    else if (mode === 'host' && netKind === 'online' && onlineCode && onlineCle &&
        ((currentGame !== 'mots' && miniState && miniMod && !miniMod.over(miniState)) ||
         (currentGame === 'mots' && state && !state.over))) {
      // l'hôte en ligne : s'il recharge l'appli, il rouvre SON salon et
      // chacun retrouve sa place grâce à son jeton
      sv = { v: 2, type: 'reseau', jeu: currentGame, code: onlineCode, cle: onlineCle, hote: hostName,
        sieges: hostPeers.map(function (p) {
          return { nom: p.name, nomTape: p.nomTape || '', jeton: p.jeton || '', i: p.playerIndex };
        }),
        state: currentGame === 'mots' ? state : miniState, ts: Date.now() };
    }
    if (!sv) return;
    if (!maPartie) maPartie = PAGE + '-' + (++nPartie);
    sv.p = maPartie;
    metsDeCote();
    ecris(SAUVE_CLE, sv);
  }
  /* On quitte l'appli (écran éteint, autre appli, onglet fermé) : on
     enregistre tout de suite, sans attendre le délai habituel. */
  function sauveEnSortant() {
    if (!sauveMinuteur) return;
    clearTimeout(sauveMinuteur);
    sauveMinuteur = null;
    try { sauveMaintenant(); } catch (e) {}
  }
  window.addEventListener('pagehide', sauveEnSortant);
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'hidden') sauveEnSortant();
  });

  /* une partie gardée que l'on sait encore reprendre, ou rien */
  function bonneSauvegarde(sv) {
    if (!sv || sv.v !== 2 || !sv.state) return null;
    if (Date.now() - sv.ts > 14 * 86400000) return null; // au-delà de 2 semaines, on oublie
    if (sv.type === 'mini' && !window.GG.byId[sv.jeu]) return null;
    if (sv.type === 'reseau') {
      // une partie en ligne n'attend pas des heures : les amis sont partis
      if (Date.now() - sv.ts > 2 * 3600000 || !sv.code || !sv.cle) return null;
      if (sv.jeu !== 'mots' && !window.GG.byId[sv.jeu]) return null;
    }
    return sv;
  }
  /* Toutes les parties gardées, de la dernière jouée à la plus ancienne. Celles que l'on ne propose pas viennent derrière : trop vieilles, ou d'un jeu
     dont le fichier n'est pas venu cette fois-ci. Une horloge avancée puis remise à l'heure, un lancement raté : elles reviennent d'elles-mêmes. */
  function rangees() {
    var l = lis(COTE_CLE, []), vues = {};
    l = [lis(SAUVE_CLE, null)].concat(Array.isArray(l) ? l : []).filter(function (x) {
      if (!x || x.v !== 2 || !x.state) return false;
      if (!x.p) x.p = 'a' + x.ts; // enregistrée par une version d'avant les marques
      return !vues[x.p] && (vues[x.p] = true);
    });
    return l.filter(bonneSauvegarde).concat(l.filter(function (x) { return !bonneSauvegarde(x); }));
  }
  function parties() { return rangees().filter(bonneSauvegarde); }
  function lisSauvegarde() { return parties()[0] || null; }
  function rangeDeCote(l) {
    if (l.length) ecris(COTE_CLE, l.slice(0, COTE_MAX));
    else { try { localStorage.removeItem(COTE_CLE); } catch (e) {} }
    l.slice(COTE_MAX).forEach(regleTable);
  }
  /* Une table à jetons que l'on ne reprendra plus (oubliée, remplacée par une autre, poussée dehors, trop vieille) se règle comme si l'on s'en
     levait : la main commencée se joue, la pile revient. L'hôte d'une table en ligne en est le joueur 0. */
  function regleTable(x) {
    var mod = x.type === 'mots' ? null : window.GG.byId[x.jeu];
    if (mod && mod.cashout) { try { mod.cashout(x.state, x.me || 0); } catch (e) {} updateWallet(); }
  }
  /* Une table à jetons qui a fait son temps rend ses jetons ; jamais celle que l'on joue ici, même après une longue pause. Les autres parties trop
     vieilles restent rangées, sans se montrer : elles s'en vont quand il faut leur place. */
  function oubliePerimees() {
    var l = rangees(), finies = l.filter(function (x) {
      var mod = window.GG.byId[x.jeu];
      return x.p !== maPartie && mod && mod.cashout && !bonneSauvegarde(x);
    });
    if (!finies.length) return;
    rangeParties(l.filter(function (x) { return finies.indexOf(x) < 0; })); // d'abord sorties de la liste : jamais réglées deux fois
    finies.forEach(regleTable);
  }
  function rangeParties(l) {
    if (l.length) ecris(SAUVE_CLE, l.shift());
    else { try { localStorage.removeItem(SAUVE_CLE); } catch (e) {} }
    rangeDeCote(l);
  }
  /* La place est à la partie que l'on joue ; celle qui l'occupait se met de côté. Sauf une autre table du même jeu à jetons, qui se règle : on n'est
     assis qu'à une à la fois. Et un autre niveau du même jeu en solitaire : sa tuile l'aurait repris (niveauEnPlan). */
  function metsDeCote() {
    var la = lis(SAUVE_CLE, null);
    if (la && la.p === maPartie) return; // à chaque coup : c'est déjà elle
    oubliePerimees();
    var quittees = [];
    rangeDeCote(rangees().filter(function (x) {
      var mod = x.type === 'mots' ? null : window.GG.byId[x.jeu];
      if (x.p === maPartie) return false;
      if (mod && x.jeu === currentGame && (mod.cashout || mod.enPlan)) { quittees.push(x); return false; }
      return true;
    }));
    if (!quittees.length) return;
    try { localStorage.removeItem(SAUVE_CLE); } catch (e) {} // réglée, elle ne se reprend plus, même si la suivante ne pouvait pas s'écrire
    quittees.forEach(regleTable);
  }
  /* finie, quittée ou oubliée : elle seule s'en va, et la plus récente des autres reprend sa place */
  function retirePartie(marque) {
    if (!marque) return;
    oubliePerimees();
    rangeParties(rangees().filter(function (x) { return x.p !== marque; }));
  }
  function effaceSauvegarde() {
    clearTimeout(sauveMinuteur);
    sauveMinuteur = null;
    if (partieAilleurs()) return; // celle-ci est à l'autre écran, qui la joue encore
    retirePartie(maPartie);
  }
  /* On renonce à reprendre : une table à jetons rend d'abord la pile, telle qu'elle est maintenant (un autre onglet a pu la jouer). */
  function abandonneSauvegarde(sv) {
    sv = parties().filter(function (x) { return x.p === sv.p; })[0];
    if (!sv) return;
    retirePartie(sv.p);
    regleTable(sv);
  }
  /* la date d'une partie ou d'une place gardée ; une date à venir (horloge avancée, puis remise à l'heure) ne passe pas devant tout le reste */
  function dateDe(x) { return x && x.ts <= Date.now() + 60000 ? x.ts : 0; }
  function ilYa(ts) {
    var m = Math.round((Date.now() - ts) / 60000);
    if (m < 1) return 'à l’instant';
    if (m < 60) return 'il y a ' + m + ' min';
    var h = Math.round(m / 60);
    if (h < 24) return 'il y a ' + h + ' h';
    var j = Math.round(h / 24);
    return 'il y a ' + j + ' jour' + (j > 1 ? 's' : '');
  }
  /* Un invité en ligne dont l'appli s'est rechargée : sa place l'attend. */
  function siegeRecent() {
    var sg = lis('gg-siege', null);
    if (!sg || !sg.code || !sg.jeton || Date.now() - (sg.ts || 0) > 3 * 3600000) return null;
    return sg;
  }
  function ditAutres(n) {
    return n > 0 ? '<span class="rp-n">' + (n > 1 ? n + ' autres parties attendent' : 'Une autre partie attend') + '</span>' : '';
  }
  function renderRepriseInvite(box, sg, autres) {
    box.innerHTML = '<div class="reprise" role="button" tabindex="0" id="btn-reprise">' +
      '<span class="rp-ic">🌍</span>' +
      '<span class="rp-tx"><span class="rp-t">Revenir dans la partie</span>' +
      '<span class="rp-s">en ligne · code ' + window.GG.esc(sg.code) + ' · ' + ilYa(sg.ts) + '</span>' + ditAutres(autres) + '</span>' +
      '<span class="rp-go">Revenir ▶</span></div>' +
      '<button class="rp-x" id="btn-reprise-x" aria-label="Oublier cette partie">✕</button>';
    $('btn-reprise').addEventListener('click', function () {
      showOnlineJoin(sg.code);
      if (sg.nom) $('online-name').value = sg.nom;
      guestOnlineJoin();
    });
    $('btn-reprise-x').addEventListener('click', function () {
      try { localStorage.removeItem('gg-siege'); } catch (e) {}
      renderReprise();
    });
  }

  /* Crampons, à plusieurs : une invitation reçue pendant un autre jeu, ou une
     sortie que le téléphone a fermée. Dix minutes au plus : elle passe devant,
     sauf si l'on a joué à autre chose « depuis ». */
  function renderRappelSortie(box, depuis) {
    var quad = window.GG.byId.quad;
    var r = quad && quad.rappel ? quad.rappel() : null;
    if (!r || r[2] < depuis) return false;
    box.innerHTML = '<div class="reprise" data-jeu="quad" role="button" tabindex="0" id="btn-reprise">' +
      '<span class="rp-ic">' + catInfo('quad').icone + '</span>' +
      '<span class="rp-tx"><span class="rp-t">' + window.GG.esc(r[0]) + '</span>' +
      '<span class="rp-s">Crampons · code ' + window.GG.esc(r[1]) + '</span></span>' +
      '<span class="rp-go">Y aller ▶</span></div>' +
      '<button class="rp-x" id="btn-reprise-x" aria-label="Oublier cette sortie">✕</button>';
    $('btn-reprise').addEventListener('click', function () { quad.rappelle(true); ouvreJeu('quad'); });
    $('btn-reprise-x').addEventListener('click', function () { quad.rappelle(false); renderReprise(); });
    return true;
  }

  function renderReprise() {
    var box = $('home-reprise');
    if (!box) return;
    var sv = lisSauvegarde();
    var sg = siegeRecent();
    var autres = parties().length + (sg && !sg.parti ? 1 : 0) - 1; // celles qui attendent dessous
    if (sv && sg) { if (!sg.parti && dateDe(sg) > dateDe(sv)) sv = null; else sg = null; } // la dernière des deux
    if (renderRappelSortie(box, dateDe(sv || sg))) return;
    if (!sv) {
      if (sg) renderRepriseInvite(box, sg, autres); else box.innerHTML = '';
      return;
    }
    var info = catInfo(sv.type === 'mots' ? 'mots' : sv.jeu);
    var noms = (sv.state.players || []).map(function (p) { return p.name; });
    var qui = sv.type === 'reseau'
      ? 'en ligne avec ' + noms.slice(1).join(', ') + ' · code ' + sv.code
      : sv.type === 'mots'
      ? (sv.mode === 'solo' ? 'contre l’IA (' + sv.niveau + ')' : 'à ' + noms.length + ' sur ce téléphone')
      : (sv.bots ? 'contre ' + noms.slice(1).join(', ') : (noms.length > 1 ? 'à ' + noms.length + ' sur ce téléphone' : 'en solo'));
    box.innerHTML = '<div class="reprise" data-jeu="' + info.id + '" role="button" tabindex="0" id="btn-reprise">' +
      '<span class="rp-ic">' + info.icone + '</span>' +
      '<span class="rp-tx"><span class="rp-t">Reprendre : ' + window.GG.esc(info.nom) + '</span>' +
      '<span class="rp-s">' + window.GG.esc(qui) + ' · ' + ilYa(sv.ts) + '</span>' + ditAutres(autres) + '</span>' +
      '<span class="rp-go">Jouer ▶</span></div>' +
      '<button class="rp-x" id="btn-reprise-x" aria-label="Oublier cette partie">✕</button>';
    $('btn-reprise').addEventListener('click', function () { reprendPartie(sv); });
    // oublier une partie se confirme (une table à jetons est alors réglée)
    $('btn-reprise-x').addEventListener('click', function () {
      askConfirm('Oublier cette partie ?', 'Elle ne pourra plus être reprise' +
        (catInfo(sv.type === 'mots' ? 'mots' : sv.jeu).id === 'poker' || sv.jeu === 'blackjack'
          ? ' (vos jetons en jeu sont réglés).' : '.'), function () {
        abandonneSauvegarde(sv);
        renderReprise();
      });
    });
  }
  function encoreGardee(sv) { return parties().some(function (x) { return x.p === sv.p; }); } // le temps que le dictionnaire vienne, on a pu l'oublier
  function reprendPartie(sv) {
    // telle qu'elle est maintenant : un autre onglet a pu la mener plus loin
    sv = parties().filter(function (x) { return x.p === sv.p; })[0];
    if (!sv) { renderReprise(); return; }
    if (sv.type === 'reseau') { reprendPartieEnLigne(sv); return; }
    if (sv.type === 'mini') {
      var mod = window.GG.byId[sv.jeu];
      dicoIci(sv.jeu === 'motus' || sv.jeu === 'pendu').then(function (la) {
        if (!la || !encoreGardee(sv)) return;
        maPartie = sv.p;
        pendingGame = currentGame = sv.jeu;
        miniMod = mod;
        mode = 'local';
        miniBots = sv.bots || 0;
        miniState = sv.state;
        miniMe = sv.me || 0;
        enterMini();
      });
      return;
    }
    dicoIci(true).then(function (la) {
      if (!la || !encoreGardee(sv)) return;
      if (!dict) { toast('Impossible de charger le dictionnaire pour reprendre la partie.'); return; }
      maPartie = sv.p;
      pendingGame = currentGame = 'mots';
      mode = sv.mode;
      aiLevel = sv.niveau || 'moyen';
      state = sv.state;
      pending = [];
      selected = -1;
      enterGame();
      if (mode === 'local') showPassDevice();
      else if (mode === 'solo' && state.current === 1) aiTurn();
    });
  }

  /* L'hôte d'une partie en ligne revient (appli rechargée, téléphone
     redémarré) : il rouvre SON code, et chaque invité qui revient retrouve
     sa place grâce à son jeton — les autres attendent sur leur écran. */
  function reprendPartieEnLigne(sv) {
    if (!window.GG.Online.disponible()) { showRelaisSettings(); return; }
    dicoIci(sv.jeu === 'mots' || sv.jeu === 'motus' || sv.jeu === 'pendu').then(function (la) {
      if (!la || !encoreGardee(sv)) return;
      maPartie = sv.p;
      netKind = 'online';
      mode = 'host';
      hostName = sv.hote || monNom('Joueur 1');
      pendingGame = currentGame = sv.jeu;
      revanches = [];
      // « Reconnecter » : les minuteurs de la partie d'avant couperaient celle que l'on reprend (la manche du Petit Bac, un tour de poker…)
      clearTimeout(miniTimer); clearTimeout(miniBotTimer); clearTimeout(robotMotsMinuteur);
      hostPeers = (sv.sieges || []).map(function (x) {
        return { net: NET_ABSENT, name: x.nom, nomTape: x.nomTape || '', jeton: x.jeton || '',
          playerIndex: x.i, connected: false };
      });
      if (sv.jeu === 'mots') {
        miniState = null;
        miniMod = null;
        state = sv.state;
        myFixedIndex = 0;
        pending = [];
        selected = -1;
        enterGame();
      } else {
        state = null;
        miniMod = window.GG.byId[sv.jeu];
        miniBots = 0;
        miniState = sv.state;
        miniMe = 0;
        miniLastViewer = -1;
        enterMini();
      }
      setNetBanner(true, 'Réouverture de la partie ' + sv.code + '…');
      hostOnlineOuvre(sv.code, sv.cle, true);
    });
  }

  /* ---------- l'accueil : salutation, reprise, profil ---------- */
  var ACCROCHES = ['À quoi on joue ?', 'Une petite partie ?', 'Prêt pour la revanche ?',
    'Qui gagne ce soir ?', 'On lance les dés ?', 'Un défi entre amis ?'];
  function renderAccueil() {
    var p = profil();
    $('home-salut').textContent = p.nom ? 'Salut ' + p.nom + ' ! 👋' : 'Salut ! 👋';
    $('home-sous').textContent = ACCROCHES[Math.floor(Math.random() * ACCROCHES.length)];
    majProfilChip();
    renderBienvenue();
    renderReprise();
    if (filtreActif === 'tous') renderCatalog();
  }

  /* Première ouverture : on fait connaissance (le prénom sera proposé dans
     tous les jeux). Une carte discrète, jamais une fenêtre qui bloque. */
  function renderBienvenue() {
    var box = $('home-bienvenue');
    if (!box) return;
    var p = profil();
    if (p.nom || lis('gg-bienvenue-vu', false)) { box.innerHTML = ''; return; }
    if (box.childElementCount) return;
    box.innerHTML = '<div class="bienvenue">' +
      '<button class="bv-x" id="bv-x" aria-label="Plus tard">✕</button>' +
      '<p class="bv-t">Bienvenue sur GGgames ! 🎉</p>' +
      '<p class="bv-s">Comment vous appelez-vous ? Votre prénom sera proposé dans tous les jeux.</p>' +
      '<form class="bv-ligne" id="bv-form"><input type="text" id="bv-nom" maxlength="14" ' +
      'placeholder="Votre prénom" autocomplete="given-name" enterkeyhint="done">' +
      '<button class="btn primary" type="submit">C’est moi !</button></form></div>';
    $('bv-form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var v = $('bv-nom').value.trim().slice(0, 14);
      if (!v) { window.GG.fx.shake($('bv-nom')); window.GG.sfx.play('wrong'); return; }
      var q = profil(); q.nom = v; profilSet(q);
      ecris('gg-bienvenue-vu', true);
      window.GG.sfx.play('success');
      window.GG.haptic('success');
      window.GG.fx.confetti({ count: 60 });
      box.innerHTML = '';
      renderAccueil();
      prefillNoms();
    });
    $('bv-x').addEventListener('click', function () {
      ecris('gg-bienvenue-vu', true);
      box.innerHTML = '';
    });
  }

  /* ---------- écran « Mon profil » ---------- */
  function openProfil() {
    var p = profil();
    $('pf-nom').value = p.nom;
    $('pf-av').textContent = p.av;
    $('pf-av').style.setProperty('--av-bg', fondAvatar(p.teinte));
    $('pf-avatars').innerHTML = AVATARS.map(function (a) {
      return '<button class="' + (a === p.av ? 'active' : '') + '" data-av="' + a + '">' + a + '</button>';
    }).join('');
    $('pf-teintes').innerHTML = TEINTES.map(function (t, i) {
      return '<button class="' + (i === p.teinte ? 'active' : '') + '" data-t="' + i +
        '" style="background:linear-gradient(135deg,' + t[0] + ',' + t[1] + ')" aria-label="Couleur ' + (i + 1) + '"></button>';
    }).join('');
    $('pf-avatars').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        var q = profil(); q.av = b.dataset.av; profilSet(q);
        $('pf-avatars').querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
        $('pf-av').textContent = q.av;
        window.GG.fx.pop($('pf-av'));
      });
    });
    $('pf-teintes').querySelectorAll('button').forEach(function (b) {
      b.addEventListener('click', function () {
        var q = profil(); q.teinte = parseInt(b.dataset.t, 10); profilSet(q);
        $('pf-teintes').querySelectorAll('button').forEach(function (x) { x.classList.toggle('active', x === b); });
        $('pf-av').style.setProperty('--av-bg', fondAvatar(q.teinte));
        window.GG.fx.pop($('pf-av'));
      });
    });
    var st = stats();
    var tot = { jouees: 0, gagnees: 0, record: 0 };
    Object.keys(st).forEach(function (k) {
      tot.jouees += st[k].jouees; tot.gagnees += st[k].gagnees; tot.record = Math.max(tot.record, st[k].record);
    });
    $('pf-stats').innerHTML =
      '<div class="stat-case"><b>' + tot.jouees + '</b><span>parties</span></div>' +
      '<div class="stat-case"><b>' + tot.gagnees + '</b><span>victoires</span></div>' +
      '<div class="stat-case"><b>' + tot.record + '</b><span>meilleure série</span></div>';
    var lignes = Object.keys(st).sort(function (a, b) { return st[b].jouees - st[a].jouees; }).map(function (k) {
      var m = catInfo(k);
      if (!m) return '';
      return '<div class="stats-jeu" data-jeu="' + k + '"><span class="sj-ic">' + m.icone + '</span>' +
        '<span class="sj-n">' + window.GG.esc(m.nom) + '</span><span class="sj-v">' +
        st[k].gagnees + ' / ' + st[k].jouees + ' gagnées</span></div>';
    }).join('');
    $('pf-stats-jeux').innerHTML = lignes || '<p class="hint" style="text-align:center">Vos parties terminées apparaîtront ici.</p>';
    showScreen('screen-profil');
  }

  /* ---------- écran « Réglages » ---------- */
  function majReglages() {
    var R = window.GG.reglages;
    $('rg-son').classList.toggle('on', R.get('son') !== false);
    $('rg-vib').classList.toggle('on', R.get('vibrations') !== false);
    $('rg-anim').classList.toggle('on', R.get('animations') !== 'reduites');
    $('rg-musique').classList.toggle('on', R.get('musique') !== false);
    ['rg-son', 'rg-musique', 'rg-vib', 'rg-anim'].forEach(function (id) {
      $(id).setAttribute('aria-checked', $(id).classList.contains('on') ? 'true' : 'false');
    });
    var sonOn = R.get('son') !== false;
    $('rg-vol-effets').value = Math.round((R.get('volume') || 0) * 100);
    $('rg-vol-musique').value = Math.round((R.get('volumeMusique') || 0) * 100);
    $('rg-vol-effets').disabled = !sonOn;
    $('rg-vol-musique').disabled = !sonOn || R.get('musique') === false;
    $('rg-volumes').classList.toggle('eteint', !sonOn);
    $('rg-musique').classList.toggle('eteint', !sonOn);
    majMenuSons();
    document.body.classList.toggle('anim-reduites', R.get('animations') === 'reduites');
  }
  // les deux raccourcis du menu en jeu : musique et sons
  function majMenuSons() {
    var R = window.GG.reglages;
    var sonOn = R.get('son') !== false;
    $('btn-menu-sons').setAttribute('aria-pressed', sonOn ? 'true' : 'false');
    $('btn-menu-musique').setAttribute('aria-pressed', sonOn && R.get('musique') !== false ? 'true' : 'false');
  }
  function openReglages() {
    majReglages();
    $('rg-version').textContent = '';
    versionServie().then(function (v) { $('rg-version').textContent = v ? 'Version ' + v + '.' : ''; });
    showScreen('screen-reglages');
  }

  /* ---------- cagnotte de jetons et boutique ---------- */
  // jetons exigés pour s'installer à une table (cave du poker, mise mini du blackjack)
  var CHIP_ENTRY = { poker: 100, blackjack: 1 };

  function updateWallet() {
    if (!window.GG.wallet) return;
    $('wallet-amount').textContent = window.GG.wallet.fmt();
  }

  function renderBoutique() {
    if (!window.GG.wallet) return;
    var w = window.GG.wallet;
    $('bank-n').textContent = w.fmt();
    var msg;
    if (w.get() >= w.START) {
      msg = 'Votre cagnotte est pleine (' + w.fmt(w.START) +
        ' 🪙 ou plus) : vos gains sont à vous, la recharge hebdomadaire attendra.';
    } else {
      var ms = w.nextRefillMs();
      var j = Math.floor(ms / 86400000);
      var h = Math.floor((ms % 86400000) / 3600000);
      msg = '⏳ Recharge automatique à ' + w.fmt(w.START) + ' 🪙 dans ' +
        (j > 0 ? j + ' j ' : '') + h + ' h.';
    }
    $('bank-refill').textContent = msg;
  }

  /* Quelle version sert réellement l'appli sur ce téléphone ? (utile pour diagnostiquer une mise à jour qui n'est pas passée) Le service worker
     le dit lui-même : une réserve plus récente peut être là sans que son installation ait abouti. Celui d'avant la version 80 ne sait pas
     répondre : à défaut, la plus grande des réserves, en nombre (« v99 » n'est pas après « v100 »). */
  function versionServie() {
    return new Promise(function (oui) {
      var c = null, q;
      try { c = navigator.serviceWorker && navigator.serviceWorker.controller; } catch (e) {}
      if (!c || !window.MessageChannel) { oui(''); return; }
      q = new MessageChannel();
      q.port1.onmessage = function (e) { oui(String(e.data || '')); };
      setTimeout(function () { oui(''); }, 1500);
      c.postMessage({ t: 'version' }, [q.port2]);
    }).then(function (v) {
      if (v || !window.caches || !caches.keys) return v;
      return caches.keys().then(function (ks) {
        var n = ks.map(function (k) { return +((/^gggames-v(\d+)$/.exec(k) || [])[1] || 0); });
        n = Math.max.apply(null, n.concat(0));
        return n ? 'gggames-v' + n : '';
      });
    }).then(function (v) { return v.replace('gggames-', ''); }).catch(function () { return ''; });
  }
  function afficheVersion() {
    var el = $('version-appli');
    if (!el) return;
    el.textContent = '';
    versionServie().then(function (v) { el.textContent = v ? 'Version installée : ' + v : ''; });
  }

  function openBoutique() {
    renderBoutique();
    showScreen('screen-boutique');
    afficheVersion();
  }

  /* Vérifie qu'on a de quoi s'asseoir à une table à jetons. */
  function chipGate(gameId) {
    var need = CHIP_ENTRY[gameId];
    if (!need || !window.GG.wallet) return true;
    if (window.GG.wallet.get() >= need) return true;
    toast('Il faut au moins ' + window.GG.wallet.fmt(need) + ' 🪙 pour jouer — ' +
      'la cagnotte se recharge chaque semaine.');
    openBoutique();
    return false;
  }

  /* ---------- l'accueil V2 : des tuiles colorées rangées par catégorie ----------
     Les tuiles gardent la classe .game-tile et l'attribut data-g dont
     dépendent les tests et le reste du code ; data-jeu leur donne leurs
     couleurs (voir css/style.css). */
  var CATEGORIES = [
    { id: 'lettres', titre: 'Jeux de lettres', ic: '🔤', jeux: ['mots', 'motus', 'pendu', 'bac', 'meles', 'croises', 'fleches'] },
    { id: 'cartes', titre: 'Cartes et casino', ic: '🃏', jeux: ['poker', 'blackjack', 'huit', 'solitaire'] },
    { id: 'classiques', titre: 'Grands classiques', ic: '🎲', jeux: ['p4', 'morpion', 'bataille', 'yams', 'cochon', 'memory'] },
    { id: 'reflexion', titre: 'Réflexion', ic: '🧩', jeux: ['sudoku', 'bonbons'] },
    { id: 'soiree', titre: 'Soirée entre amis', ic: '🎉', jeux: ['imposteur', 'manoir', 'quiz', 'proche', 'chat'] },
    { id: 'simulation', titre: 'Simulation', ic: '🏁', jeux: ['avion', 'voiture', 'quad'] }
  ];
  var FILTRES = [
    { id: 'tous', t: '✨ Tous' },
    { id: 'plusieurs', t: '👥 À plusieurs' },
    { id: 'solo', t: '🤖 Seul' },
    { id: 'lettres', t: '🔤 Lettres' },
    { id: 'cartes', t: '🃏 Cartes' },
    { id: 'classiques', t: '🎲 Classiques' },
    { id: 'reflexion', t: '🧩 Réflexion' },
    { id: 'soiree', t: '🎉 Soirée' },
    { id: 'simulation', t: '🏁 Simulation' }
  ];
  var filtreActif = 'tous';

  function catInfo(id) {
    if (id === 'mots') return { id: 'mots', nom: 'Words', icone: '🔤', min: 1, max: 4, bot: true };
    return window.GG.byId[id];
  }

  // m.ensemble : à combien l'on joue au plus par le salon du jeu lui-même
  // (Crampons) ; le salon commun, lui, ne regarde que min et max
  function playersLabel(m) {
    var n = m.ensemble || m.max;
    return m.min + (n > m.min ? '–' + n : '') + ' joueur' + (n > 1 ? 's' : '');
  }

  function tuileHtml(m, i) {
    var joueurs = m.max === 1 ? 'solo' : (m.min + (m.max > m.min ? '–' + m.max : ''));
    return '<button class="game-tile" data-g="' + m.id + '" data-jeu="' + m.id + '" style="--i:' + i + '" aria-label="' +
      window.GG.esc(m.nom + ', ' + playersLabel(m)) + '">' +
      '<span class="gt-carre"><span class="gt-ic">' + m.icone + '</span>' +
      '<span class="gt-bd">' + joueurs + '</span>' +
      (m.bot ? '<span class="gt-fav gt-bot" title="Jouable seul contre l’ordinateur">🤖</span>' : '') +
      '</span><span class="gt-nm">' + window.GG.esc(m.nom) + '</span></button>';
  }

  function correspond(m, filtre) {
    if (filtre === 'tous') return true;
    if (filtre === 'plusieurs') return (m.ensemble || m.max) > 1;
    if (filtre === 'solo') return m.max === 1 || !!m.bot;
    return false;
  }
  /* Issue de secours : l'appli se reprend en entier sur le site ; c'est le seul moyen de sortir d'une mise à jour abîmée. Sans réseau, rien ne
     reviendrait : on demande donc d'abord au site s'il répond (un téléphone « en ligne » ne prouve rien, la page de connexion d'un hôtel n'est pas
     une réponse), et sinon on ne touche à rien. Les décors des jeux 3D restent, des dizaines de Mo : leurs chargeurs remplacent eux-mêmes un
     fichier abîmé. Le bas d'index.html fait la même chose pour l'appli qui ne démarre pas. */
  var DECORS_RE = /^gggames-(3d|corniche|europe|quad)-/, reprend = false;
  function siteRepond() {
    if (navigator.onLine === false) return Promise.resolve(false);
    return Promise.race([
      // HEAD : le service worker ne s'en mêle pas, c'est bien le site qui répond
      fetch('sw.js', { method: 'HEAD', cache: 'no-store' }).then(function (r) {
        return r.ok && /javascript/i.test(r.headers.get('content-type') || '');
      }),
      new Promise(function (oui) { setTimeout(function () { oui(false); }, 8000); })
    ]).catch(function () { return false; });
  }
  function rechargerPropre() {
    if (reprend) return;
    reprend = true;
    toast('Un instant…');
    siteRepond().then(function (oui) {
      if (oui) { rechargeTout(); return; }
      reprend = false;
      toast('Le site ne répond pas : rien n’a été touché. Réessayez avec Internet.');
    });
  }
  function rechargeTout() {
    var fini = function () {
      try { location.replace(location.pathname + '?maj=' + Date.now()); }
      catch (e) { location.reload(); }
    };
    var etapes = Promise.resolve();
    try {
      if (navigator.serviceWorker && navigator.serviceWorker.getRegistrations) {
        etapes = navigator.serviceWorker.getRegistrations().then(function (rs) {
          return Promise.all(rs.map(function (r) { return r.unregister(); }));
        });
      }
      etapes = etapes.then(function () {
        if (!window.caches || !caches.keys) return null;
        return caches.keys().then(function (ks) {
          return Promise.all(ks.map(function (k) { return DECORS_RE.test(k) ? null : caches.delete(k); }));
        });
      });
    } catch (e) { /* on rechargera quand même */ }
    etapes.then(fini, fini);
    setTimeout(fini, 4000); // filet : on ne reste jamais bloqué
  }

  function renderCatalog() {
    var cat = $('catalog');
    // les onglets de catégories
    var tabs = $('cat-tabs');
    if (tabs && !tabs.childElementCount) {
      tabs.innerHTML = FILTRES.map(function (f) {
        return '<button class="cat-tab' + (f.id === filtreActif ? ' active' : '') +
          '" data-filtre="' + f.id + '">' + f.t + '</button>';
      }).join('');
      tabs.querySelectorAll('.cat-tab').forEach(function (b) {
        b.addEventListener('click', function () {
          filtreActif = b.dataset.filtre;
          tabs.querySelectorAll('.cat-tab').forEach(function (x) { x.classList.toggle('active', x === b); });
          renderCatalog();
        });
      });
    }
    // Un jeu dont le fichier n'a pas pu être chargé (mise à jour interrompue,
    // fichier abîmé…) est simplement absent : JAMAIS il ne doit emporter les
    // autres avec lui.
    var manquants = [];
    var poses = 0;
    var html = '';
    var idx = 0;
    function tuiles(ids) {
      var h = '';
      ids.forEach(function (id) {
        if (id !== 'mots' && !window.GG.byId[id]) {
          // la page d'avant Crampons, servie encore quelques minutes après la publication, ne le connaît pas : rien n'est cassé, il viendra avec la neuve
          if (manquants.indexOf(id) === -1 && (id !== 'quad' || document.querySelector('script[data-quad]'))) manquants.push(id);
          return;
        }
        try { h += tuileHtml(catInfo(id), idx++); poses++; } catch (e) { manquants.push(id); }
      });
      return h;
    }
    var sections = CATEGORIES.filter(function (c) { return filtreActif === 'tous' || filtreActif === c.id; });
    if (filtreActif === 'plusieurs' || filtreActif === 'solo') {
      var ids = [];
      CATEGORIES.forEach(function (c) {
        c.jeux.forEach(function (id) {
          var m = null;
          try { m = catInfo(id); } catch (e) { m = null; }
          if (m && correspond(m, filtreActif)) ids.push(id);
        });
      });
      html += '<div class="grille-jeux">' + tuiles(ids) + '</div>';
    } else {
      // « Récemment joués » en tête, quand on regarde tout
      var rec = filtreActif === 'tous' ? recents().filter(function (id) {
        return id === 'mots' || window.GG.byId[id];
      }).slice(0, 3) : [];
      if (rec.length) {
        html += '<div class="cat-titre">🕘 Récemment joués</div><div class="grille-jeux">' +
          rec.map(function (id) { return tuileHtml(catInfo(id), idx++); }).join('') + '</div>';
      }
      sections.forEach(function (c) {
        var t = tuiles(c.jeux);
        if (!t) return;
        html += '<div class="cat-titre">' + c.ic + ' ' + c.titre + '</div><div class="grille-jeux">' + t + '</div>';
      });
    }
    // filet de sécurité : plus rien à afficher, ou des jeux à la traîne
    if (!poses) {
      html = '<div class="ecran-secours"><h3>😕 Les jeux ne se sont pas chargés</h3>' +
        '<p>Une mise à jour s’est probablement interrompue. Un appui suffit à ' +
        'tout retélécharger (gardez Internet le temps du rechargement).</p>' +
        '<button class="btn big primary" id="btn-secours">🔄 Recharger l’application</button></div>';
    } else if (manquants.length) {
      html += '<div class="maj-note">⚠️ ' + manquants.length + ' jeu' +
        (manquants.length > 1 ? 'x n’ont' : ' n’a') + ' pas pu être chargé' +
        (manquants.length > 1 ? 's' : '') + '. ' +
        '<button class="btn small" id="btn-secours">🔄 Recharger l’application</button></div>';
    }
    cat.innerHTML = html;
    var secours = cat.querySelector('#btn-secours');
    if (secours) secours.addEventListener('click', rechargerPropre);
    cat.querySelectorAll('.game-tile').forEach(function (t) {
      t.addEventListener('click', function () { ouvreJeu(t.dataset.g); });
    });
  }

  // seuls les jeux qui le disent eux-mêmes (enPlan : Bonbons au milieu d’un
  // niveau) sont concernés
  function niveauEnPlan(id) {
    var mod = window.GG.byId[id];
    if (!mod || !mod.enPlan) return null;
    return parties().filter(function (sv) {
      if (sv.type !== 'mini' || sv.jeu !== id) return false;
      try { return mod.enPlan(sv.state) === true && !mod.over(sv.state); } catch (e) { return false; }
    })[0] || null;
  }

  function ouvreJeu(id) {
    if (!chipGate(id)) return;
    window.GG.sfx.play('select');
    if (id === 'mots') {
      pendingGame = 'mots';
      prefillNoms();
      showScreen('screen-mots-home');
      return;
    }
    // jeu de pur solitaire : on entre directement, sans écran de config
    var mInfo = catInfo(id);
    if (mInfo && mInfo.max === 1) {
      // un niveau laissé en plan se retrouve : sa tuile mène au même endroit
      // que « Reprendre » au lieu d’effacer la partie (et les jokers joués)
      var enPlan = niveauEnPlan(id);
      if (enPlan) { reprendPartie(enPlan); return; }
      pendingGame = id;
      currentGame = id;
      miniMod = window.GG.byId[id];
      mode = 'local';
      miniBots = 0;
      miniState = miniMod.create([monNom('Joueur 1')], { dict: dict });
      miniMe = 0;
      enterMini();
      return;
    }
    openMiniSetup(window.GG.byId[id]);
  }

  function updateMiniNameFields() {
    for (var i = 2; i <= 4; i++) {
      var lbl = $('mini-label-' + i);
      if (lbl) lbl.classList.toggle('hidden', miniCount < i);
    }
  }

  function openMiniSetup(mod) {
    pendingGame = mod.id;
    $('mini-setup-ic').textContent = mod.icone;
    $('mini-setup-title').textContent = mod.nom;
    $('mini-setup-desc').textContent = mod.desc;
    $('mini-setup-meta').innerHTML = '<span class="jh-pill">👥 ' + playersLabel(mod) + '</span>' +
      (mod.bot ? '<span class="jh-pill">🤖 contre l’ordinateur</span>' : '') +
      (mod.netOnly ? '<span class="jh-pill">📱 un téléphone chacun</span>' : '');
    prefillNoms();
    $('btn-mini-hotseat').classList.toggle('hidden', !mod.hotseat || mod.netOnly);
    $('btn-mini-host').classList.toggle('hidden', mod.max < 2);
    $('mini-hotseat-config').classList.add('hidden');
    // jouer seul : contre des IA si le jeu en a, sinon une partie en solitaire
    var soloPossible = !!mod.bot || (mod.min === 1 && !mod.netOnly);
    $('btn-mini-solo').classList.toggle('hidden', !soloPossible);
    $('btn-mini-solo').querySelector('.mode-s').textContent = mod.bot ? 'contre l’ordinateur' : 'une partie rien que pour vous';
    $('mini-solo-config').classList.add('hidden');
    if (!mod.bot && soloPossible) {
      miniSoloBots = 0;
      ['msolo-bots-label', 'msolo-bots', 'msolo-niveau-label', 'msolo-niveau'].forEach(function (id) {
        $(id).classList.add('hidden');
      });
    }
    if (mod.bot) {
      var bb = $('msolo-bots');
      bb.innerHTML = '';
      // un jeu qui se joue aussi seul propose « aucun adversaire »
      var bMin = mod.min === 1 ? 0 : Math.max(1, mod.min - 1);
      var bMax = Math.min(BOT_NAMES.length, mod.max - 1);
      miniSoloBots = Math.max(1, bMin);
      for (var nb = bMin; nb <= bMax; nb++) {
        var btn = document.createElement('button');
        btn.className = 'count-btn' + (nb === miniSoloBots ? ' active' : '');
        btn.textContent = nb === 0 ? 'Aucun' : nb;
        btn.dataset.n = nb;
        btn.addEventListener('click', function (ev) {
          miniSoloBots = parseInt(ev.currentTarget.dataset.n, 10);
          bb.querySelectorAll('.count-btn').forEach(function (x) {
            x.classList.toggle('active', x === ev.currentTarget);
          });
        });
        bb.appendChild(btn);
      }
      $('msolo-bots-label').classList.toggle('hidden', bMin === bMax);
      bb.classList.toggle('hidden', bMin === bMax);
      // niveau de l'ordinateur : pour les jeux qui en proposent plusieurs
      var nv = $('msolo-niveau');
      var niveaux = mod.niveaux || null;
      $('msolo-niveau-label').classList.toggle('hidden', !niveaux);
      nv.classList.toggle('hidden', !niveaux);
      nv.innerHTML = '';
      if (niveaux) {
        var memo = lis('gg-niveau-' + mod.id, null);
        miniNiveau = niveaux.indexOf(memo) !== -1 ? memo : (niveaux.indexOf('moyen') !== -1 ? 'moyen' : niveaux[0]);
        var LIB = { facile: '😌 Facile', moyen: '🙂 Moyen', difficile: '😈 Difficile', expert: '🧠 Expert' };
        niveaux.forEach(function (n) {
          var bt = document.createElement('button');
          bt.className = 'count-btn' + (n === miniNiveau ? ' active' : '');
          bt.dataset.niveau = n;
          bt.textContent = LIB[n] || n;
          bt.addEventListener('click', function () {
            miniNiveau = n;
            ecris('gg-niveau-' + mod.id, n);
            nv.querySelectorAll('.count-btn').forEach(function (x) { x.classList.toggle('active', x === bt); });
          });
          nv.appendChild(bt);
        });
      }
    }
    var box = $('mini-count');
    box.innerHTML = '';
    // sur un seul téléphone : 4 noms maximum, ou moins si le jeu l'impose ;
    // « à plusieurs » commence à 2 même si le jeu se joue aussi seul
    var hotMax = Math.min(mod.hotseatMax || mod.max, 4);
    miniCount = Math.min(Math.max(mod.min, 2), hotMax);
    for (var n = mod.min; n <= hotMax; n++) {
      var b = document.createElement('button');
      b.className = 'count-btn' + (n === miniCount ? ' active' : '');
      b.textContent = n;
      b.dataset.n = n;
      b.addEventListener('click', function (ev) {
        miniCount = parseInt(ev.currentTarget.dataset.n, 10);
        box.querySelectorAll('.count-btn').forEach(function (x) {
          x.classList.toggle('active', x === ev.currentTarget);
        });
        updateMiniNameFields();
      });
      box.appendChild(b);
    }
    updateMiniNameFields();
    showScreen('screen-mini-setup');
  }

  function miniStartLocal() {
    var mod = window.GG.byId[pendingGame];
    var names = [];
    for (var i = 1; i <= miniCount; i++) {
      names.push(($('mini-name-' + i).value.trim() || 'Joueur ' + i).slice(0, 14));
    }
    dicoIci(mod.id === 'motus' || mod.id === 'pendu').then(function (la) { // ces jeux valident au dictionnaire
      if (!la) return;
      currentGame = pendingGame = mod.id;
      miniMod = mod;
      mode = 'local';
      miniBots = 0;
      miniState = mod.create(names, { dict: dict, mode: 'local' });
      miniMe = 0;
      enterMini(0); // celui qui a lancé tient le téléphone
    });
  }

  /* Jouer seul : l'humain est le joueur 0, les autres sont des IA. */
  function miniStartSolo() {
    var mod = window.GG.byId[pendingGame];
    var names = [($('msolo-name').value.trim() || 'Vous').slice(0, 14)];
    for (var i = 0; i < miniSoloBots; i++) names.push(BOT_NAMES[i]);
    dicoIci(mod.id === 'motus' || mod.id === 'pendu').then(function (la) {
      if (!la) return;
      currentGame = pendingGame = mod.id;
      miniMod = mod;
      mode = 'local';
      miniBots = miniSoloBots;
      var bots = [];
      for (var b = 1; b <= miniSoloBots; b++) bots.push(b);
      miniState = mod.create(names, { dict: dict, niveau: mod.niveaux ? miniNiveau : undefined,
        solo: true, bots: bots, mode: 'local' });
      if (mod.niveaux) miniState.niveauIA = miniNiveau;
      miniMe = 0;
      enterMini();
    });
  }

  /* La pompe des IA : après chaque changement d'état, un robot qui a
     quelque chose à faire joue UNE action, avec un petit temps de
     réflexion pour que la partie respire. Les IA reçoivent une copie de
     l'état (jamais l'original) et leurs refus restent silencieux. */
  function pumpBots() {
    if (!miniState || !miniMod || !miniMod.bot || !indicesRobots().length) return;
    clearTimeout(miniBotTimer);
    if (miniMod.over(miniState)) return;
    miniBotTimer = setTimeout(function () {
      if (!miniState || !miniMod || !miniMod.bot) return;
      if (miniMod.over(miniState)) return;
      var robots = indicesRobots();
      for (var k = 0; k < robots.length; k++) {
        var i = robots[k];
        var a = null;
        try { a = miniMod.bot(window.GG.clone(miniState), i, { dict: dict, niveau: miniState.niveauIA || 'moyen' }); } catch (e) { a = null; }
        if (!a) continue;
        var res = null;
        try { res = miniMod.apply(miniState, i, a, { dict: dict, mode: mode }); } catch (e2) { res = null; }
        if (res && res.ok) {
          if (res.timer) {
            clearTimeout(miniTimer);
            miniTimer = setTimeout(function () {
              if (miniState && miniMod) miniApplyAuthority(-1, res.timer.action, null);
            }, res.timer.ms);
          }
          miniAfterChange(); // re-rend et relance la pompe pour l'IA suivante
          return;
        }
      }
    }, delaiBots());
  }

  function indicesBots() {
    var out = [];
    if (mode === 'local' && miniBots && miniState && miniState.players) {
      for (var i = 1; i < miniState.players.length; i++) out.push(i);
    }
    return out;
  }

  /* Qui l'ordinateur fait-il jouer ? Seul contre l'IA : les adversaires.
     En ligne, chez l'hôte : un joueur qui a quitté, ou absent depuis plus de
     40 s — la partie ne reste jamais figée sur son tour. Il reprend la main
     dès qu'il revient. */
  function indicesRobots() {
    if (mode === 'local') return indicesBots();
    if (mode !== 'host' || partieAilleurs()) return [];
    return hostPeers.filter(function (p) { return p.robot && p.playerIndex; })
      .map(function (p) { return p.playerIndex; });
  }

  /* la même partie, ouverte deux fois sur cet appareil : l'autre écran la tient.
     Celui-ci s'arrête là, sans rien jouer ni enregistrer par-dessus. */
  function partieAilleurs() {
    return !!(onlineLien && onlineLien.cede) || mode === 'host' && netKind === 'online' && !!onlineCode && autrePage(onlineCode);
  }

  var DELAI_ROBOT_ABSENT = 40000;
  function robotPour(peer, actif) {
    clearTimeout(peer.robotMinuteur);
    peer.robotMinuteur = null;
    var avant = !!peer.robot;
    peer.robot = !!actif && gameStarted() && !partieAilleurs();
    if (peer.robot !== avant) {
      updateNetBanner();
      if (currentGame === 'mots') { renderBadgesSafe(); planifieRobotMots(); }
      else { miniRender(); pumpBots(); }
    }
  }
  /* un invité décroche : s'il n'est pas revenu dans 40 s, l'ordinateur prend le relais */
  function robotSiAbsent(peer) {
    clearTimeout(peer.robotMinuteur);
    if (!gameStarted() || peer.robot) return;
    peer.robotMinuteur = setTimeout(function () {
      if (!peer.connected && hostPeers.indexOf(peer) !== -1) robotPour(peer, true);
    }, DELAI_ROBOT_ABSENT);
  }

  /* Words : un joueur absent passe son tour (pas d'IA à sa place : on ne
     joue pas ses lettres pour lui). */
  var robotMotsMinuteur = null;
  function planifieRobotMots() {
    clearTimeout(robotMotsMinuteur);
    if (mode !== 'host' || currentGame !== 'mots' || !state || state.over || partieAilleurs()) return;
    var absent = hostPeers.filter(function (p) { return p.robot && p.playerIndex === state.current; })[0];
    if (!absent) return;
    robotMotsMinuteur = setTimeout(function () {
      if (mode !== 'host' || !state || state.over || state.current !== absent.playerIndex || !absent.robot || partieAilleurs()) return;
      var res = S.passTurn(state, absent.playerIndex);
      if (!res || !res.ok) return;
      broadcastState();
      render();
      if (state.over) showEnd();
    }, 1500);
  }

  /* Le rythme des IA : le jeu peut le régler (vitesse « rapide », suspense
     d'un lancer de dé…) avec mod.delaiIA(state) → millisecondes. */
  function delaiBots() {
    var d = 650 + Math.random() * 550;
    if (miniMod && typeof miniMod.delaiIA === 'function') {
      try {
        var v = miniMod.delaiIA(miniState);
        if (typeof v === 'number' && isFinite(v) && v >= 0) d = Math.min(v, 10000);
      } catch (e) {}
    }
    return d;
  }

  /* dernierVu : qui tient le téléphone en entrant (0 : celui qui vient de
     lancer la partie ; -1 : inconnu — reprise, revanche — et l'écran de
     passage s'affiche avant tout secret) */
  function enterMini(dernierVu) {
    stopScanner();
    noteRecent(currentGame);
    sauvePartie();
    showScreen('screen-mini');
    $('btn-menu-invite').classList.toggle('hidden', mode !== 'host');
    chatBadges(); // la discussion n'existe qu'entre téléphones
    miniLastViewer = typeof dernierVu === 'number' ? dernierVu : -1;
    miniRender();
    pumpBots();
    lancerTachesHote();
  }

  /* Quel joueur regarde l'écran en ce moment ? */
  function miniViewer() {
    if (mode !== 'local') return miniMe;
    if (miniBots) return 0; // contre l'ordinateur : l'humain garde l'écran
    var t = miniMod.turnOf(miniState);
    if (t >= 0) return t;
    if (miniMod.viewerOf) return miniMod.viewerOf(miniState);
    return 0;
  }

  function miniRender() {
    if (!miniState || !miniMod) return;
    var mod = miniMod;
    document.body.classList.toggle('theme-manoir', currentGame === 'manoir');
    // les jeux de table se jouent dans la salle de casino, lumière tamisée
    document.body.classList.toggle('theme-casino',
      currentGame === 'poker' || currentGame === 'blackjack' || currentGame === 'solitaire');
    var bar = $('mini-players');
    // un seul joueur : ni badge ni « au tour de » (cela n'a pas de sens)
    var seul = !!(miniState.players && miniState.players.length === 1);
    bar.classList.toggle('hidden', !!mod.noBadges || seul);
    var t = mod.turnOf(miniState);
    var robotsHote = indicesRobots();
    if (!mod.noBadges && !seul) {
      if (bar.childElementCount !== miniState.players.length) {
        bar.innerHTML = '';
        miniState.players.forEach(function () {
          var b = document.createElement('div');
          b.className = 'player-badge';
          b.innerHTML = '<span class="p-name"></span><span class="p-score">0</span>';
          bar.appendChild(b);
        });
      }
      miniState.players.forEach(function (p, i) {
        var b = bar.children[i];
        b.querySelector('.p-name').textContent = p.name;
        b.querySelector('.p-score').textContent = mod.scoreOf(miniState, i);
        b.classList.toggle('turn', t === i);
        b.classList.toggle('me', mode !== 'local' && i === miniMe);
        b.classList.toggle('offline', mode === 'host' && isPeerOffline(i));
        b.classList.toggle('robot', mode === 'host' && robotsHote.indexOf(i) !== -1);
      });
    }
    $('mini-icon').textContent = mod.icone;
    $('mini-turn').innerHTML = mod.max === 1 || seul ? '<strong>' + esc(mod.nom) + '</strong>'
      : mod.over(miniState) ? 'Partie terminée'
        : t === -1 ? '<strong>' + esc(mod.nom) + '</strong>'
          : (mode !== 'local' && t === miniMe) || (mode === 'local' && miniBots && t === 0)
            ? '<strong>À vous de jouer !</strong>'
            : 'Au tour ' + window.GG.de(esc(miniState.players[t].name)) + '<strong>' + esc(miniState.players[t].name) + '</strong>';

    var viewer = miniViewer();
    // jeux à infos cachées sur un seul téléphone : écran de passage
    // (y compris au lancement, à la reprise et à la revanche : le premier
    // joueur prend le téléphone avant de voir ses secrets)
    if (mode === 'local' && mod.hidden && !miniBots && miniState.players.length > 1 &&
        (miniLastViewer === -1 || viewer !== miniLastViewer) && !mod.over(miniState)) {
      passHidden = true;
      $('pass-name').textContent = miniState.players[viewer].name;
      showOverlay('overlay-pass', true);
      window.GG.sfx.play('whoosh');
    }
    miniLastViewer = viewer;
    if (passHidden && currentGame !== 'mots') {
      $('mini-area').innerHTML = '<p class="waiting">🙈 Écran masqué…</p>';
      return;
    }
    var viewState = mode === 'guest' ? miniState
      : (mod.redact ? mod.redact(miniState, viewer) : miniState);
    mod.render($('mini-area'), {
      state: viewState,
      me: viewer,
      mode: mode,
      act: miniAct,
      dict: dict,                     // Mot Mystère : verdict immédiat, même chez l'invité
      solo: mode === 'local' && miniBots > 0,
      bots: indicesBots()             // qui est une IA (sur ce téléphone)
    });
  }

  /* Renvoie false quand l'action n'est certainement PAS partie (lien coupé,
     coup refusé en local) : les jeux à jetons ne débitent alors rien. */
  function miniAct(action) {
    if (!miniState || !miniMod) return false;
    if (mode === 'guest') {
      if (!guestNet || !guestNet.isOpen()) { toast('Connexion perdue.'); return false; }
      guestNet.send({ t: 'ga', a: action });
      return true;
    }
    var player = mode === 'local' ? miniViewer() : 0;
    return miniApplyAuthority(player, action, null);
  }

  function miniApplyAuthority(player, action, peer) {
    /* la partie continue sur un autre écran : ici plus rien ne se joue, pas même un minuteur. Au poker, au blackjack, la mise et le gain
       partiraient une seconde fois de la même cagnotte */
    if (partieAilleurs()) { if (player !== -1 && !peer) toast('Cette partie continue sur un autre écran.'); return false; }
    var res = miniMod.apply(miniState, player, action, { dict: dict, mode: mode });
    if (!res.ok) {
      if (peer) peer.net.send({ t: 'err', msg: res.error });
      else toast(res.error);
      return false;
    }
    // un minuteur qui arrive après la bataille n'a rien changé : redessiner l'écran
    // avalerait le toucher du joueur suivant
    if (res.rien) return true;
    if (res.timer) {
      clearTimeout(miniTimer);
      miniTimer = setTimeout(function () {
        if (miniState && miniMod) miniApplyAuthority(-1, res.timer.action, null);
      }, res.timer.ms);
    }
    miniAfterChange();
    return true;
  }

  function miniAfterChange() {
    if (mode === 'host') miniBroadcast();
    noteBilan();
    sauvePartie();
    miniRender();
    if (miniMod.over(miniState)) showMiniEnd();
    pumpBots();
    lancerTachesHote();
  }

  /* Les tâches du téléphone qui arbitre : un jeu peut lui confier un travail
     en ligne (l'avis de Claude au Petit Bac…) par
       mod.tacheHote(state) → { cle, lancer() → Promise<action>, echec(e) → action }.
     Le résultat revient comme une action du « système » (joueur -1). Une
     tâche ne part qu'une fois par clé et par partie en cours ; un résultat
     qui arrive après un changement de partie est ignoré. */
  var tachesLancees = {};
  function lancerTachesHote() {
    if (mode === 'guest' || !miniMod || !miniState || typeof miniMod.tacheHote !== 'function') return;
    var t = null;
    try { t = miniMod.tacheHote(miniState); } catch (e) { t = null; }
    if (!t || !t.cle || tachesLancees[t.cle] === miniState) return;
    tachesLancees[t.cle] = miniState;
    var etat = miniState, jeu = miniMod;
    function rendre(action) {
      if (!action || miniState !== etat || miniMod !== jeu || partieAilleurs()) return;
      var res = null;
      try { res = jeu.apply(miniState, -1, action, { dict: dict, mode: mode }); } catch (e) { res = null; }
      if (res && res.ok) miniAfterChange();
    }
    var p;
    try { p = Promise.resolve(t.lancer()); } catch (e) { p = Promise.reject(e); }
    p.then(rendre, function (e) {
      var a = null;
      try { a = typeof t.echec === 'function' ? t.echec(e) : t.echec; } catch (e2) { a = null; }
      rendre(a);
    });
  }

  function showMiniEnd() {
    if (!$('overlay-end').classList.contains('hidden')) return; // déjà affichée
    $('end-detail').innerHTML = miniMod.summary(miniState);
    $('end-winner').textContent = '';
    $('btn-end-new').classList.toggle('hidden', mode === 'guest');
    effaceSauvegarde();
    var g = null;
    try { g = miniMod.gagnants ? miniMod.gagnants(miniState) : gagnantsParScore(); } catch (e) { g = null; }
    // seul contre l'IA, ou jeu solitaire : c'est bien « vous » qui gagnez
    var humains = mode === 'local'
      ? (miniBots || (miniState.players && miniState.players.length === 1) ? [0] : null)
      : [miniViewer()];
    celebreFin(currentGame, g, humains, defaiteSerree(g, humains));
    showOverlay('overlay-end', true);
  }

  /* Une défaite « de peu » : le meilleur score des humains atteint au moins
     80 % de celui du gagnant (scores numériques positifs seulement). */
  function defaiteSerree(gagnants, humains) {
    if (!Array.isArray(gagnants) || !gagnants.length || !humains || !miniMod.scoreOf) return false;
    try {
      var sc = function (i) { return Number(miniMod.scoreOf(miniState, i)); };
      var w = Math.max.apply(null, gagnants.map(sc));
      var h = Math.max.apply(null, humains.map(sc));
      if (!isFinite(w) || !isFinite(h) || w <= 0 || h < 0) return false;
      return h >= 0.8 * w;
    } catch (e) { return false; }
  }

  /* Faute de mieux : le meilleur score l'emporte (égalité : personne). */
  function gagnantsParScore() {
    if (!miniMod.scoreOf || !miniState.players) return undefined;
    var sc = miniState.players.map(function (p, i) { return Number(miniMod.scoreOf(miniState, i)); });
    if (sc.some(isNaN)) return undefined;
    var max = Math.max.apply(null, sc);
    var gs = [];
    sc.forEach(function (v, i) { if (v === max) gs.push(i); });
    return gs.length === 1 ? gs : [];
  }

  function miniRematch() {
    if (mode === 'host') { hostRejoue(currentGame); return; }
    var names = miniState.players.map(function (p) { return p.name; });
    var niveauIA = miniState.niveauIA;
    // à chaque revanche, le premier joueur change (les jeux qui le gèrent)
    var premier = ((miniState.premier || 0) + 1) % names.length;
    miniState = miniMod.create(names, { dict: dict, niveau: niveauIA, premier: premier,
      solo: miniBots > 0, bots: indicesBots(), mode: mode === 'local' ? 'local' : 'reseau' });
    if (niveauIA) miniState.niveauIA = niveauIA;
    miniLastViewer = -1;
    showOverlay('overlay-end', false);
    sauvePartie();
    if (mode === 'host') {
      hostPeers.forEach(function (peer) { if (peer.connected) sendInitTo(peer); });
    }
    miniRender();
    pumpBots();
  }

  /* ---------- fin de partie à plusieurs téléphones ----------
     L'invité peut réclamer la revanche (l'hôte voit qui est partant) ;
     l'hôte relance, ou change de jeu en gardant toute la bande. */
  var guestRevanche = false;

  function majFinReseau() {
    var fin = $('overlay-end');
    if (!fin || fin.classList.contains('hidden')) return;
    var nouv = $('btn-end-new'), chg = $('btn-end-switch'), rev = $('end-revanches');
    if (!nouv || !chg || !rev) return;
    if (mode === 'guest') {
      nouv.classList.remove('hidden');
      nouv.disabled = guestRevanche;
      nouv.textContent = guestRevanche ? '✅ Revanche demandée' : '🔁 Je veux la revanche';
      chg.classList.add('hidden');
      rev.textContent = guestRevanche
        ? 'L’hôte est prévenu. Restez sur cet écran : la partie suivante s’ouvrira toute seule.'
        : 'L’hôte peut relancer une partie : restez sur cet écran.';
      rev.classList.remove('hidden');
      return;
    }
    nouv.disabled = false;
    nouv.classList.remove('hidden');
    nouv.textContent = mode === 'host' ? '🔁 Revanche' : 'Nouvelle partie';
    chg.classList.toggle('hidden', mode !== 'host');
    if (mode !== 'host') { rev.classList.add('hidden'); return; }
    var partis = hostPeers.filter(function (p) { return !p.connected; }).map(function (p) { return p.name; });
    var morceaux = [];
    if (revanches.length) morceaux.push('🔁 Partant' + (revanches.length > 1 ? 's' : '') + ' : ' + revanches.join(', '));
    if (partis.length) morceaux.push('👋 ' + partis.join(', ') + (partis.length > 1 ? ' ne sont plus là' : ' n’est plus là'));
    var attendent = salleAttente.filter(function (p) { return p.connected; }).map(function (p) { return p.name; });
    if (attendent.length) morceaux.push('⏳ ' + attendent.join(', ') + (attendent.length > 1 ? ' attendent' : ' attend') + ' pour jouer');
    rev.textContent = morceaux.join(' · ');
    rev.classList.toggle('hidden', !morceaux.length);
  }

  /* Les jeux jouables par la bande actuelle (hôte + invités connectés). */
  function jeuxPourLaBande() {
    var n = 1 + hostPeers.concat(salleAttente).filter(function (p) { return p.connected; }).length;
    var ids = [];
    CATEGORIES.forEach(function (c) {
      c.jeux.forEach(function (id) {
        var m = null;
        try { m = catInfo(id); } catch (e) { m = null; }
        if (!m || m.max < 2 || ids.indexOf(id) !== -1) return;
        if (id !== 'mots' && !window.GG.byId[id]) return;
        if (n >= m.min && n <= m.max) ids.push(id);
      });
    });
    return ids;
  }

  function ouvreChangeJeu() {
    var ids = jeuxPourLaBande();
    var box = $('switch-jeux');
    box.innerHTML = ids.length
      ? ids.map(function (id, i) { return tuileHtml(catInfo(id), i); }).join('')
      : '<p class="hint">Aucun autre jeu ne se joue à ce nombre de joueurs.</p>';
    box.querySelectorAll('.game-tile').forEach(function (t) {
      t.addEventListener('click', function () {
        showOverlay('overlay-switch', false);
        hostRejoue(t.dataset.g);
      });
    });
    showOverlay('overlay-switch', true);
  }

  /* L'hôte relance (même jeu) ou change de jeu : seuls les joueurs encore
     connectés sont de la partie suivante, chacun reçoit le nouvel état. */
  var jeuVoulu = ''; // le dernier choisi pendant que le dictionnaire arrive
  function hostRejoue(jeu, bande) { // bande : le dictionnaire est venu, ou ne viendra pas ; ce sont les amis qui étaient là quand on l'a demandé
    var info = catInfo(jeu);
    if (!info) return;
    if (!bande && !dict && AU_DICO.test(jeu)) { // rien ne bouge en l'attendant : l'écran de fin reste là
      var finie = miniState || state, amis = connectedGuests();
      jeuVoulu = jeu;
      dicoIci(true).then(function (la) { if (la && jeuVoulu === jeu && (miniState || state) === finie) hostRejoue(jeu, amis); });
      return;
    }
    if (jeu === 'mots' && !dict) { toast('Impossible de charger le dictionnaire de Words.'); return; }
    // les joueurs encore là (celui que le réseau vient de perdre pendant l'attente garde sa place), puis ceux qui attendaient (dans la limite du jeu)
    var presents = hostPeers.filter(function (p) { return p.connected || (bande && !p.parti && bande.indexOf(p) !== -1); });
    var place = Math.max(0, info.max - 1 - presents.length);
    var entrants = salleAttente.filter(function (p) { return p.connected; }).slice(0, place);
    presents = presents.concat(entrants);
    var n = presents.length + 1, mini = Math.max(2, info.min); // en ligne on est au moins deux, même à un jeu qui se joue seul
    if (n < mini) {
      toast('Il faut au moins ' + mini + ' joueurs connectés pour ' + info.nom + '.');
      return;
    }
    if (n > info.max) {
      toast(info.nom + ' se joue à ' + info.max + ' au plus.');
      return;
    }
    if (jeu !== currentGame && !chipGate(jeu)) return;
    // on quitte proprement la table en cours : la pile revient à la cagnotte
    if (jeu !== currentGame && miniMod && miniMod.cashout && miniState) {
      try { miniMod.cashout(miniState, 0); } catch (e) {}
      updateWallet();
    }
    // même jeu : le premier joueur tourne ; autre jeu : on repart du début
    prochainPremier = jeu === currentGame && miniState ? ((miniState.premier || 0) + 1) % n : 0;
    revanches = [];
    hostPeers = presents;
    salleAttente = salleAttente.filter(function (p) { return p.connected && entrants.indexOf(p) === -1; });
    entrants.forEach(function (p) { p.enAttente = false; });
    clearTimeout(miniTimer);
    clearTimeout(miniBotTimer);
    showOverlay('overlay-end', false);
    pendingGame = jeu;
    if (jeu === 'mots') { miniState = null; miniMod = null; } else { state = null; }
    hostStartGame(true, true);
  }

  /* Réservé aux tests automatiques : affiche l'écran de fin de la partie
     en cours (certains jeux se jouent en manches sans fin). */
  window.GG.__finDePartie = function () { if (miniState && miniMod) showMiniEnd(); };

  function demandeRevanche() {
    if (!guestNet || !guestNet.isOpen()) { toast('Connexion perdue.'); return; }
    guestNet.send({ t: 'revanche' });
    guestRevanche = true;
    majFinReseau();
  }

  /* =================================================================
   *  RÉSEAU — HÔTE (serveur de la partie)
   * ================================================================= */

  function normName(n) { return (n || '').trim().toLowerCase(); }

  function uniqueName(name) {
    var base = (name || 'Joueur').slice(0, 14) || 'Joueur';
    var taken = [normName(hostName)].concat(hostPeers.concat(salleAttente).map(function (p) { return normName(p.name); }));
    var candidate = base;
    var n = 2;
    while (taken.indexOf(normName(candidate)) !== -1) {
      candidate = base.slice(0, 12) + ' ' + n;
      n++;
    }
    return candidate;
  }

  function connectedGuests() {
    return hostPeers.filter(function (p) { return p.connected; });
  }

  function lobbyNames() {
    return [hostName].concat(connectedGuests().map(function (p) { return p.name; }));
  }

  function broadcastLobby() {
    envoiATous({ t: 'lobby', names: lobbyNames(), jeu: pendingGame });
  }

  /* Un même message pour tous les invités. En ligne, un seul envoi que le
     relais recopie à chacun : à 12 joueurs, l'hôte n'écrit plus 12 fois. */
  function envoiATous(msg) {
    if (netKind === 'online' && onlineLien && onlineLien.diffuser &&
        onlineLien.diffuser(msg)) return;
    hostPeers.forEach(function (peer) {
      if (peer.connected) peer.net.send(msg);
    });
  }

  /* État Words expurgé pour un invité : ses lettres à lui, mais jamais les
     chevalets adverses ni l'ordre du sac (anti-triche). */
  function wordsRedactFor(playerIdx) {
    if (!state || state.over) return state; // fin de partie : tout devient public
    var copy = JSON.parse(JSON.stringify(state));
    copy.players.forEach(function (p, i) {
      if (i !== playerIdx) {
        p.rack = p.rack.map(function () { return '?'; });
      }
    });
    copy.bag = copy.bag.map(function () { return '?'; });
    return copy;
  }

  function broadcastState() {
    hostPeers.forEach(function (peer) {
      if (peer.connected) {
        peer.net.send({ t: 'state', state: wordsRedactFor(peer.playerIndex) });
      }
    });
    sauvePartie(); // l'hôte en ligne peut reprendre sa partie s'il recharge
    planifieRobotMots();
  }

  /* État d'un mini-jeu, expurgé des secrets pour un joueur donné. */
  function miniRedactFor(playerIdx) {
    return miniMod && miniMod.redact ? miniMod.redact(miniState, playerIdx) : miniState;
  }

  /* Diffusion de l'état : les changements d'un même instant partent en un
     seul envoi, et un invité ne reçoit rien si SA vue n'a pas changé. Sans
     secret à cacher (pas de redact), un seul message sert à tout le monde. */
  var diffusionPrevue = null;
  function miniBroadcast() {
    if (diffusionPrevue) return;
    diffusionPrevue = setTimeout(miniDiffuse, 25);
  }
  function miniDiffuse() {
    diffusionPrevue = null;
    if (mode !== 'host' || !miniState || !miniMod) return;
    if (!miniMod.redact && netKind === 'online' && onlineLien && onlineLien.diffuser) {
      var tout = JSON.stringify(miniState);
      var aJour = hostPeers.every(function (p) { return !p.connected || p.dernierEtat === tout; });
      if (!aJour && onlineLien.diffuser({ t: 'state', state: miniState })) {
        hostPeers.forEach(function (p) { if (p.connected) p.dernierEtat = tout; });
        return;
      }
      if (aJour) return;
    }
    hostPeers.forEach(function (peer) {
      if (!peer.connected) return;
      var vue = miniRedactFor(peer.playerIndex);
      var txt = JSON.stringify(vue);
      if (peer.dernierEtat === txt) return;
      if (peer.net.send({ t: 'state', state: vue }) !== false) peer.dernierEtat = txt;
    });
  }

  /* Envoie l'état initial (ou de reprise) du jeu en cours à un invité,
     avec la conversation déjà échangée. */
  function sendInitTo(peer) {
    peer.dernierEtat = null;
    if (chatLog.length) peer.net.send({ t: 'chat', msgs: chatLog.slice(-40) });
    if (currentGame !== 'mots' && miniState) {
      peer.net.send({
        t: 'init', game: currentGame,
        state: miniRedactFor(peer.playerIndex), you: peer.playerIndex
      });
    } else if (state) {
      peer.net.send({ t: 'init', game: 'mots', state: wordsRedactFor(peer.playerIndex), you: peer.playerIndex });
    }
  }

  function renderLobby() {
    var list = $('lobby-list');
    var rows = ['<div class="lobby-row you">👑 ' + esc(hostName) + ' (vous)</div>'];
    hostPeers.forEach(function (p) {
      rows.push('<div class="lobby-row' + (p.connected ? '' : ' off') + '">' +
        (p.connected ? '🟢 ' : '🔴 ') + esc(p.name || '…') +
        (p.connected ? '' : ' — déconnecté') + '</div>');
    });
    list.innerHTML = rows.join('');
    $('btn-host-start').disabled = connectedGuests().length < minGuests();
    $('btn-host-start').classList.toggle('hidden', gameStarted());
    $('btn-host-back-game').classList.toggle('hidden', !gameStarted());

    // En ligne : le code remplace les invitations une par une ; tout le monde
    // rejoint quand il veut, sans QR ni Wi-Fi commun.
    var enLigne = netKind === 'online';
    $('host-online-box').classList.toggle('hidden', !enLigne);
    $('btn-host-invite').classList.toggle('hidden', enLigne ||
      (gameStarted() ? false : hostPeers.length >= maxGuests()));
    $('btn-host-wifi').classList.toggle('hidden', enLigne);
    $('host-lobby-hint').textContent = enLigne
      ? 'Chacun peut rejoindre quand il veut : un retardataire jouera à la partie suivante.'
      : 'Invitez chaque joueur l’un après l’autre.';
    if (enLigne) $('host-code-big').textContent = onlineCode || '······';
  }

  /* Affiche/masque le bandeau « connexion perdue » sur les deux écrans de jeu. */
  function setNetBanner(visible, text) {
    ['net-banner', 'mini-net-banner'].forEach(function (id, k) {
      $(id).classList.toggle('hidden', !visible);
    });
    if (text) {
      $('net-banner-text').textContent = text;
      $('mini-net-text').textContent = text;
    }
  }

  function updateNetBanner() {
    if (mode === 'host') {
      majFinReseau(); // l'écran de fin dit aussi qui n'est plus là
      // la reconnexion au relais a la priorité sur ce bandeau
      if (netKind === 'online' && onlineLien && !onlineLien.ferme && !onlineLien.estOuvert()) return;
      var off = hostPeers.filter(function (p) { return !p.connected && !p.parti && !p.robot; });
      var partis = hostPeers.filter(function (p) { return p.parti && !p.robot; });
      var robots = hostPeers.filter(function (p) { return p.robot; });
      var morceaux = [];
      if (off.length) {
        morceaux.push(off.map(function (p) { return p.name; }).join(', ') +
          ' — déconnecté' + (off.length > 1 ? 's' : '') + ', on l’attend');
      }
      if (partis.length) {
        morceaux.push(partis.map(function (p) { return p.name; }).join(', ') +
          (partis.length > 1 ? ' ont quitté' : ' a quitté'));
      }
      if (robots.length) {
        morceaux.push('🤖 ' + (currentGame === 'mots' ? 'Tour passé pour ' : 'L’ordinateur joue pour ') +
          robots.map(function (p) { return p.name; }).join(', '));
      }
      if (gameStarted() && morceaux.length) setNetBanner(true, morceaux.join(' · ') + '.');
      else setNetBanner(false);
    }
  }

  function attachPeerHandlers(peer) {
    var net = peer.net;
    net.onMessage = function (msg) {
      if (peer.net !== net) return; // ancienne connexion, remplacée depuis
      // un message qui arrive prouve que le lien est vivant : si le pair
      // avait été marqué déconnecté (micro-coupure), on le réintègre et on
      // lui renvoie l'état à jour
      if (!peer.connected && !peer.parti && hostPeers.indexOf(peer) !== -1 &&
          msg.t !== 'hello' && msg.t !== 'quitte') {
        peer.connected = true;
        if (peer.robot || peer.robotMinuteur) robotPour(peer, false);
        updateNetBanner();
        renderBadgesSafe();
        sendInitTo(peer);
      }
      hostHandleMessage(peer, msg);
    };
    net.onOpen = function () { /* attend le « hello » de l'invité */ };
    net.onClose = function () {
      if (peer.net !== net) return; // ancienne connexion, remplacée depuis
      peer.connected = false;
      var enAttente = salleAttente.indexOf(peer);
      if (enAttente !== -1) { salleAttente.splice(enAttente, 1); majFinReseau(); return; }
      // dans le salon (partie non lancée) : on retire le pair, sinon il
      // compte comme un fantôme (« partie complète », prénom occupé…)
      if (!gameStarted()) {
        var at = hostPeers.indexOf(peer);
        if (at !== -1) hostPeers.splice(at, 1);
        broadcastLobby();
      } else if (hostPeers.indexOf(peer) !== -1) {
        robotSiAbsent(peer);
      }
      updateNetBanner();
      renderBadgesSafe();
      if (document.querySelector('#screen-host.active')) renderLobby();
    };
  }

  function renderBadgesSafe() {
    if (state && document.querySelector('#screen-game.active')) render();
  }

  /* Un invité est refusé : il l'apprend, et son téléphone raccroche. */
  function congedie(peer, msg) {
    peer.net.send({ t: 'err', msg: msg });
    peer.net.send({ t: 'adieu', msg: msg, refus: true });
    peer.net.close();
  }

  /* Admet un invité dans le salon et lui remet son jeton de siège. */
  function remetSiege(peer) {
    if (!peer.jeton) peer.jeton = tireJeton();
    peer.net.send({ t: 'siege', jeton: peer.jeton, nom: peer.name, code: onlineCode || '' });
  }

  function hostHandleMessage(peer, msg) {
    if (msg.t === 'hello') {
      // Le même téléphone redit bonjour (sa connexion a été rétablie, ou
      // l'hôte revient d'une coupure) : il retrouve simplement sa place.
      if (hostPeers.indexOf(peer) !== -1) {
        var etaitAbsent = !peer.connected;
        peer.connected = true;
        peer.parti = false;
        if (peer.robot || peer.robotMinuteur) robotPour(peer, false);
        if (invitePeer === peer) invitePeer = null;
        remetSiege(peer);
        if (gameStarted()) {
          sendInitTo(peer);
          if (etaitAbsent) { updateNetBanner(); renderBadgesSafe(); if (currentGame !== 'mots') miniRender(); }
        } else {
          broadcastLobby();
          if (document.querySelector('#screen-host.active')) renderLobby();
        }
        return;
      }
      // Un téléphone qui revient avec son jeton de siège reprend SA place,
      // même si l'hôte croit encore l'autre connexion vivante (elle traîne).
      var jeton = typeof msg.jeton === 'string' ? msg.jeton : '';
      var match = null;
      if (jeton) {
        for (var i = 0; i < hostPeers.length; i++) {
          if (hostPeers[i].jeton && hostPeers[i].jeton === jeton) { match = hostPeers[i]; break; }
        }
      }
      if (!match && !gameStarted()) {
        // Salon : nouvel invité
        if (hostPeers.length >= maxGuests()) {
          congedie(peer, 'La partie est complète.');
          return;
        }
        peer.nomTape = String(msg.name || '').slice(0, 14);
        peer.name = uniqueName(msg.name);
        peer.connected = true;
        hostPeers.push(peer);
        remetSiege(peer);
        if (invitePeer === peer) invitePeer = null;
        broadcastLobby();
        hostShowLobby();
        return;
      }
      // Partie en cours, pas de jeton : le prénom, pour une place vraiment
      // libre (téléphone qui a tout oublié, autre navigateur…).
      if (!match) {
        var nm = normName(msg.name);
        for (var k = 0; k < hostPeers.length; k++) {
          var hp = hostPeers[k];
          if (!hp.connected && (normName(hp.name) === nm || (hp.nomTape && normName(hp.nomTape) === nm))) {
            match = hp;
            break;
          }
        }
      }
      if (!match) {
        // Un ami arrive en retard : il patiente en salle d'attente et entre
        // à la partie suivante (revanche ou changement de jeu).
        if (salleAttente.indexOf(peer) === -1) {
          if (hostPeers.length + salleAttente.length >= 12) {
            congedie(peer, 'Le salon est plein.');
            return;
          }
          peer.nomTape = String(msg.name || '').slice(0, 14);
          peer.name = uniqueName(msg.name);
          peer.enAttente = true;
          salleAttente.push(peer);
          toast('⏳ ' + peer.name + ' attend la prochaine partie.');
        }
        peer.connected = true;
        remetSiege(peer);
        peer.net.send({ t: 'lobby', names: lobbyNames(), attente: true, jeu: currentGame });
        // ne pas laisser l'hôte bloqué sur « Connexion en cours… » : retour au jeu
        if (document.querySelector('#screen-host.active')) hostBackToGame();
        majFinReseau();
        return;
      }
      if (match.net !== peer.net) {
        var vieux = match.net;
        match.net = peer.net;       // d'abord : l'ancienne connexion ne compte plus
        try { vieux.close(); } catch (e) {}
      }
      match.connected = true;
      match.parti = false;
      if (match.robot || match.robotMinuteur) robotPour(match, false);
      attachPeerHandlers(match);
      if (invitePeer === peer) invitePeer = null;
      remetSiege(match);
      if (!gameStarted()) {
        broadcastLobby();
        if (document.querySelector('#screen-host.active')) renderLobby();
        return;
      }
      sendInitTo(match);
      updateNetBanner();
      if (document.querySelector('#screen-host.active')) hostBackToGame();
      if (currentGame === 'mots') render(); else miniRender();
      return;
    }

    // Message de discussion d'un invité : l'hôte le range et le rediffuse
    // (sans laisser un téléphone inonder la partie)
    if (msg.t === 'chat') {
      if (hostPeers.indexOf(peer) === -1) return;
      var now = Date.now();
      peer.chatT = (peer.chatT || []).filter(function (t) { return now - t < 10000; });
      if (peer.chatT.length >= 8) {
        peer.net.send({ t: 'err', msg: 'Doucement ! Trop de messages d’un coup.' });
        return;
      }
      peer.chatT.push(now);
      chatAjoute(peer.name || 'Invité', msg.txt);
      return;
    }

    // Un invité a quitté volontairement (et non perdu le réseau)
    if (msg.t === 'quitte') {
      var at = salleAttente.indexOf(peer);
      if (at !== -1) { salleAttente.splice(at, 1); majFinReseau(); return; }
      if (hostPeers.indexOf(peer) === -1) return;
      peer.parti = true;
      peer.connected = false;
      revanches = revanches.filter(function (n) { return n !== peer.name; });
      if (!gameStarted()) {
        hostPeers.splice(hostPeers.indexOf(peer), 1);
        broadcastLobby();
        if (document.querySelector('#screen-host.active')) renderLobby();
      } else {
        var relais = currentGame === 'mots' || (miniMod && miniMod.bot);
        toast(peer.name + ' a quitté la partie.' + (relais ? ' L’ordinateur joue à sa place.' : ''));
        robotPour(peer, true);
        updateNetBanner();
        renderBadgesSafe();
        if (currentGame !== 'mots') miniRender();
        majFinReseau();
      }
      return;
    }

    // Un invité réclame une revanche depuis l'écran de fin
    if (msg.t === 'revanche') {
      if (hostPeers.indexOf(peer) === -1 || !peer.name) return;
      if (revanches.indexOf(peer.name) === -1) {
        revanches.push(peer.name);
        toast('🔁 ' + peer.name + ' veut la revanche !');
        window.GG.sfx.play('notify');
      }
      majFinReseau();
      return;
    }

    // Action d'un invité dans un mini-jeu : l'hôte applique et valide
    if (msg.t === 'ga' && miniState && currentGame !== 'mots' && peer.playerIndex) {
      miniApplyAuthority(peer.playerIndex, msg.a || {}, peer);
      return;
    }

    if (msg.t === 'action' && state && !state.over && peer.playerIndex) {
      var res;
      if (msg.kind === 'move') {
        var pre = S.checkMove(state, msg.placements || []);
        if (pre.ok) {
          var badWord = invalidWord(pre.words);
          if (badWord) {
            // l'hôte compte les essais (l'invité dont le dictionnaire n'est
            // pas encore arrivé ne peut pas réessayer sans limite)
            var refus = S.refuseMove ? S.refuseMove(state, peer.playerIndex, badWord) : null;
            var suite = !refus || !refus.ok ? ''
              : refus.perdu ? ' Tour perdu.'
                : ' Encore ' + refus.restants + ' essai' + (refus.restants > 1 ? 's' : '') + ' ce tour-ci.';
            peer.net.send({ t: 'err', msg: '« ' + badWord + ' » n’est pas dans le dictionnaire.' + suite });
            if (refus && refus.ok) {
              broadcastState();
              render();
              if (state.over) showEnd();
            }
            return;
          }
        }
        res = S.playMove(state, peer.playerIndex, msg.placements || []);
      } else if (msg.kind === 'pass') {
        res = S.passTurn(state, peer.playerIndex);
      } else if (msg.kind === 'exchange') {
        res = S.exchange(state, peer.playerIndex, msg.letters || []);
      } else {
        res = { ok: false, error: 'Action inconnue.' };
      }
      if (!res.ok) {
        peer.net.send({ t: 'err', msg: res.error });
        return;
      }
      broadcastState();
      render();
      if (state.over) showEnd();
    }
  }

  function hostShowLobby() {
    clearTimeout(pairingTimer);
    showScreen('screen-host');
    $('host-title').textContent = (netKind === 'online' ? '🌍 Partie en ligne — ' :
      'Créer une partie — ') + gameLabel();
    $('host-step-name').classList.add('hidden');
    $('host-step-lobby').classList.remove('hidden');
    $('host-step-offer').classList.add('hidden');
    $('host-step-scan').classList.add('hidden');
    $('host-step-wait').classList.add('hidden');
    $('host-step-wifi').classList.add('hidden');
    $('host-error').classList.add('hidden');
    renderLobby();
  }

  /* ---------- QR Wi-Fi : connecter l'autre téléphone au réseau ---------- */
  /* Format standard reconnu par l'appareil photo des téléphones :
     WIFI:T:WPA;S:<nom>;P:<mot de passe>;;  (caractères spéciaux échappés) */
  function wifiEscape(s) {
    return String(s).replace(/([\\;,:"])/g, '\\$1');
  }

  function hostShowWifi() {
    showScreen('screen-host');
    ['host-step-name', 'host-step-lobby', 'host-step-offer', 'host-step-scan', 'host-step-wait']
      .forEach(function (id) { $(id).classList.add('hidden'); });
    $('host-step-wifi').classList.remove('hidden');
    try {
      $('wifi-ssid').value = localStorage.getItem('gg-wifi-ssid') || $('wifi-ssid').value;
      // le mot de passe Wi-Fi n'est jamais enregistré sur le téléphone
      localStorage.removeItem('gg-wifi-pass');
    } catch (e) {}
  }

  function makeWifiQr() {
    var ssid = $('wifi-ssid').value.trim();
    var pass = $('wifi-pass').value;
    if (!ssid) { toast('Indiquez le nom du réseau.'); return; }
    var code = pass
      ? 'WIFI:T:WPA;S:' + wifiEscape(ssid) + ';P:' + wifiEscape(pass) + ';;'
      : 'WIFI:T:nopass;S:' + wifiEscape(ssid) + ';;';
    var box = $('wifi-qr');
    window.QRTool.render(box, code);
    box.dataset.value = code;
    box.classList.remove('hidden');
    $('wifi-done').classList.remove('hidden');
    try {
      localStorage.setItem('gg-wifi-ssid', ssid);
    } catch (e) {}
  }

  function hostBackToGame() {
    stopScanner();
    if (invitePeer) { invitePeer.net.close(); invitePeer = null; }
    showScreen(gameScreenId());
    if (currentGame === 'mots') render(); else miniRender();
  }

  async function hostInvite() {
    try {
      if (invitePeer) { invitePeer.net.close(); invitePeer = null; }
      var peer = { net: new window.Net(), name: null, playerIndex: null, connected: false };
      invitePeer = peer;
      attachPeerHandlers(peer);
      $('host-step-lobby').classList.add('hidden');
      $('host-step-offer').classList.remove('hidden');
      $('host-error').classList.add('hidden');
      $('host-qr').innerHTML = '';
      $('host-code').value = '';
      $('host-paste').value = '';
      var code = await peer.net.createOffer();
      if (invitePeer !== peer) return; // invitation annulée entre-temps
      // QR = adresse de l'application + code : le scan avec l'appareil photo
      // du téléphone ouvre directement l'app en mode « rejoindre ».
      var url = appBaseUrl() + '#j=' + code;
      window.QRTool.render($('host-qr'), url);
      $('host-code').value = url;
    } catch (e) {
      showError('host-error', 'Impossible de créer l’invitation : ' + e.message);
      hostShowLobby();
    }
  }

  function hostScanAnswer() {
    $('host-step-offer').classList.add('hidden');
    $('host-step-scan').classList.remove('hidden');
    scanner = window.QRTool.scan($('host-video'), function (text) {
      hostAcceptAnswer(text);
    }, function () {
      showError('host-error',
        'Caméra indisponible. Utilisez le champ « coller le code » ci-dessous.');
      // le champ de collage est désormais toujours visible (jeu à distance)
      var det = $('host-step-scan').querySelector('details');
      if (det) det.open = true;
    });
  }

  async function hostAcceptAnswer(code) {
    stopScanner();
    if (!invitePeer) return;
    try {
      await invitePeer.net.acceptAnswer(code);
      $('host-step-scan').classList.add('hidden');
      $('host-step-wait').classList.remove('hidden');
      $('host-error').classList.add('hidden');
      armPairingWatchdog('host');
      // Le retour au salon se fait à la réception du « hello »
    } catch (e) {
      showError('host-error', e.message);
      hostScanAnswer();
    }
  }

  var AU_DICO = /^(mots|motus|pendu)$/; // ces jeux valident au dictionnaire. On l'attend avant de compter les joueurs : un ami arrivé entre-temps resterait à la porte
  function hostStartGame(pret, comptes) { // pret === true : le dictionnaire est venu, ou ne viendra pas ; comptes : les joueurs le sont déjà (hostRejoue)
    if (pret !== true && !dict && AU_DICO.test(pendingGame)) {
      dicoIci(true).then(function (la) { if (la) hostStartGame(true); });
      return;
    }
    if (pendingGame === 'mots' && !dict) { // l'hôte arbitre les mots : jamais de partie sans son dictionnaire
      toast('Impossible de charger le dictionnaire : vérifiez la connexion, puis réessayez.');
      return;
    }
    if (!comptes) hostPeers = connectedGuests();
    if (hostPeers.length < minGuests()) return;
    var names = [hostName];
    hostPeers.forEach(function (peer, i) {
      peer.playerIndex = i + 1;
      names.push(peer.name);
    });
    if (pendingGame === 'mots') {
      currentGame = 'mots';
      state = S.newGame(names);
      pending = [];
      selected = -1;
      hostPeers.forEach(function (peer) {
        peer.net.send({ t: 'init', game: 'mots', state: wordsRedactFor(peer.playerIndex), you: peer.playerIndex });
      });
      enterGame();
      return;
    }
    // Mini-jeu en réseau : l'hôte crée l'état et fait autorité
    currentGame = pendingGame;
    miniMod = window.GG.byId[currentGame];
    miniBots = 0; // en réseau, tout le monde est humain
    miniState = miniMod.create(names, { dict: dict, mode: 'reseau', premier: prochainPremier });
    prochainPremier = 0;
    miniMe = 0;
    miniLastViewer = -1;
    hostPeers.forEach(function (peer) { sendInitTo(peer); });
    enterMini();
  }

  /* =================================================================
   *  RÉSEAU — INVITÉ
   * ================================================================= */

  /* La même partie revient de chez l'hôte (coup d'un autre, connexion rétablie) :
     mon chevalet reste rangé comme je l'ai rangé. Vrai si rien n'a été joué
     entre-temps : les lettres que j'avais posées peuvent alors rester posées.
     (Un hôte tué net peut revenir un coup plus tôt et en jouer un autre : le compte y est, pas le plateau.) */
  function gardeMesLettres(avant) {
    var moi = state.players[myFixedIndex], moiAvant = avant && avant.id === state.id && avant.players[myFixedIndex];
    if (!moi || !moiAvant || moi.rack.slice().sort().join() !== moiAvant.rack.slice().sort().join()) return false;
    moi.rack = moiAvant.rack;
    return avant.history.length === state.history.length && JSON.stringify(avant.board) === JSON.stringify(state.board);
  }

  function guestHandleMessage(msg) {
    // l'hôte nous réserve une place : on garde le jeton pour la retrouver
    if (msg.t === 'siege') {
      var dejaMien = siegePour(onlineCode || '');
      guestSiege = { code: onlineCode || '', jeton: String(msg.jeton || ''), nom: String(msg.nom || '') };
      if (dejaMien && dejaMien.joue && dejaMien.jeton === guestSiege.jeton) guestSiege.joue = 1;
      if (msg.nom) guestNom = String(msg.nom);
      gardeSiege();
      return;
    }
    // l'hôte arrête la partie, ou refuse ce téléphone
    if (msg.t === 'adieu') {
      var motif = String(msg.msg || 'La partie est terminée.');
      if (msg.refus && !gameStarted()) {
        if (guestNet) { try { guestNet.close(); } catch (e) {} guestNet = null; }
        if (netKind === 'online') {
          var crampons = window.GG.byId.quad, sonCode = onlineCode;
          onlineFerme();
          if (/Crampons/.test(motif) && crampons && crampons.invite && sonCode) {
            // le code d'une sortie de Crampons, tapé ici : son salon s'en occupe
            mode = null;
            crampons.invite(sonCode, '');
            ouvreJeu('quad');
            return;
          }
          showError('online-error', motif);
          $('online-step-lobby').classList.add('hidden');
          $('online-step-code').classList.remove('hidden');
        } else {
          showError('join-error', motif);
        }
        mode = null;
        return;
      }
      try { localStorage.removeItem('gg-siege'); } catch (e) {}
      if (guestNet) { try { guestNet.close(); } catch (e) {} guestNet = null; }
      quitToHome();
      toast(motif);
      return;
    }
    if (msg.t === 'chat') {
      var avant = chatLog.length;
      chatLog = (msg.msgs || []).slice(-CHAT_MAX);
      if (chatLog.length > avant) chatRecu(); else chatRender();
      return;
    }
    if (msg.t === 'lobby') {
      // le salon s'affiche là où l'invité se trouve : écran QR ou écran « code »
      var enLigne = netKind === 'online';
      var box = $(enLigne ? 'online-lobby' : 'join-lobby');
      box.classList.remove('hidden');
      $(enLigne ? 'online-lobby-list' : 'join-lobby-list').innerHTML =
        (msg.names || []).map(function (n, i) {
          return '<div class="lobby-row">' + (i === 0 ? '👑 ' : '🟢 ') + esc(n) + '</div>';
        }).join('');
      // le jeu annoncé par l'hôte (ce téléphone le connaît-il ?)
      var infoJeu = null;
      try { infoJeu = typeof msg.jeu === 'string' ? catInfo(msg.jeu) : null; } catch (e) { infoJeu = null; }
      var quoi = infoJeu ? ' ' + infoJeu.icone + ' ' + infoJeu.nom + ' —' : '';
      $(enLigne ? 'online-waiting' : 'join-waiting').textContent = msg.attente
        ? '⏳' + quoi + ' la partie est déjà lancée : vous jouerez à la suivante. Restez sur cet écran !'
        : '⏳ Connecté !' + quoi + ' en attente du début de la partie…';
      return;
    }
    if (msg.t === 'init') {
      var jeuSuivant = msg.game || 'mots';
      // on change de jeu : la table à jetons quittée rend d'abord la pile
      if (jeuSuivant !== currentGame && miniMod && miniMod.cashout && miniState) {
        try { miniMod.cashout(miniState, miniMe); } catch (e) {}
        updateWallet();
      }
      guestRevanche = false;
      if (guestSiege && guestSiege.jeton && !guestSiege.joue) { guestSiege.joue = 1; gardeSiege(); }
      currentGame = jeuSuivant;
      waitingHost = false;
      setNetBanner(false);
      clearTimeout(waitingTimer);
      clearTimeout(pairingTimer);
      setNetBanner(false);
      showOverlay('overlay-end', false);
      if (currentGame === 'mots') {
        var enCours = state;
        miniState = null;
        miniMod = null;
        state = msg.state;
        myFixedIndex = msg.you || 1;
        if (!gardeMesLettres(enCours)) {
          pending = [];
          selected = -1;
          exchangeMode = false;
          exchangeSel = [];
        }
        enterGame();
      } else {
        state = null;
        miniMod = window.GG.byId[currentGame];
        if (!miniMod) {
          // versions décalées : ce téléphone ne connaît pas encore ce jeu
          toast('Ce jeu nécessite une version plus récente de GGgames : ' +
            'rechargez l’application (avec Internet) puis rejoignez à nouveau.');
          quitToHome();
          return;
        }
        if (!chipGate(currentGame)) { quitToHome(); return; }
        miniState = msg.state;
        miniMe = msg.you || 1;
        enterMini();
      }
      return;
    }
    if (msg.t === 'state') {
      if (!gameStarted()) return; // il attend la partie suivante : celle-ci se joue sans lui
      setNetBanner(false); // l'état arrive : le lien est vivant
      if (currentGame === 'mots') {
        var dAvant = state;
        state = msg.state;
        gardeMesLettres(dAvant);
        pending = [];
        selected = -1;
        exchangeMode = false;
        exchangeSel = [];
        waitingHost = false;
        clearTimeout(waitingTimer);
        render();
        if (state.over) showEnd();
      } else if (miniMod) {
        miniState = msg.state;
        if (!miniMod.over(miniState)) showOverlay('overlay-end', false);
        miniRender();
        if (miniMod.over(miniState)) showMiniEnd();
      }
      return;
    }
    if (msg.t === 'err') {
      waitingHost = false;
      clearTimeout(waitingTimer);
      toast(msg.msg || 'Coup refusé.');
      render();
    }
  }

  function sendAction(action) {
    if (!guestNet || !guestNet.isOpen()) { toast('Connexion perdue.'); return; }
    waitingHost = true;
    render();
    var payload = { t: 'action', kind: action.kind };
    if (action.placements) payload.placements = action.placements;
    if (action.letters) payload.letters = action.letters;
    guestNet.send(payload);
    clearTimeout(waitingTimer);
    waitingTimer = setTimeout(function () {
      if (waitingHost) {
        waitingHost = false;
        toast('Pas de réponse de l’hôte…');
        render();
      }
    }, 10000);
  }

  function guestStart() {
    mode = 'guest';
    if (guestNet) guestNet.close();
    guestNet = new window.Net();
    guestNet.onMessage = guestHandleMessage;
    guestNet.onClose = function () {
      if (gameStarted()) {
        setNetBanner(true, 'Connexion perdue.');
        waitingHost = false;
        clearTimeout(waitingTimer);
        if (currentGame === 'mots') render();
      }
    };
    var name = ($('join-name').value.trim() || 'Joueur').slice(0, 14);
    guestNet.onOpen = function () {
      // le jeton de siège (s'il y en a un) rend sa place à un joueur qui revient
      guestNet.send({ t: 'hello', name: name, jeton: guestSiege && guestSiege.jeton ? guestSiege.jeton : undefined });
    };
    $('join-step-name').classList.add('hidden');
    $('join-step-scan').classList.remove('hidden');
    $('join-step-answer').classList.add('hidden');
    $('join-error').classList.add('hidden');
    $('join-lobby').classList.add('hidden');
    $('join-waiting').textContent = '⏳ En attente de la connexion…';
    $('join-qr').innerHTML = '';
    $('join-code').value = '';
    $('join-paste').value = '';
    if (autoOffer) {
      // Invitation déjà reçue via l'URL scannée : connexion directe
      var code = autoOffer;
      autoOffer = null;
      $('join-step-scan').classList.add('hidden');
      guestGotOffer(code);
      return;
    }
    scanner = window.QRTool.scan($('join-video'), function (text) {
      guestGotOffer(text);
    }, function () {
      showError('join-error',
        'Caméra indisponible. Utilisez le champ « coller le code » ci-dessous.');
      $('join-step-scan').querySelector('details').open = true;
    });
  }

  async function guestGotOffer(code) {
    stopScanner();
    try {
      var answer = await guestNet.joinWithOffer(extractCode(code));
      $('join-step-scan').classList.add('hidden');
      $('join-step-answer').classList.remove('hidden');
      $('join-error').classList.add('hidden');
      window.QRTool.render($('join-qr'), answer);
      $('join-code').value = answer;
      armPairingWatchdog('guest');
    } catch (e) {
      showError('join-error', e.message);
      guestStart();
    }
  }

  function showError(id, msg) {
    var el = $(id);
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  /* ---------- invitations par URL (scan avec l'appareil photo natif) ---------- */
  var autoOffer = null; // code d'invitation reçu via l'URL (#j=...)

  function appBaseUrl() {
    return location.origin + location.pathname;
  }

  /* Accepte un code brut ou une URL d'invitation contenant #j=... */
  function extractCode(text) {
    text = (text || '').trim();
    var at = text.indexOf('#j=');
    if (at !== -1) {
      try { text = decodeURIComponent(text.slice(at + 3)); }
      catch (e) { text = text.slice(at + 3); }
    }
    return text;
  }

  /* Après 25 s sans connexion, affiche des conseils au lieu d'attendre en silence. */
  var pairingTimer = null;
  function armPairingWatchdog(kind) {
    clearTimeout(pairingTimer);
    pairingTimer = setTimeout(function () {
      var advice = 'La connexion tarde… Vérifiez que les deux téléphones sont sur le ' +
        'MÊME Wi-Fi (ou que l’invité est bien connecté au partage de connexion de ' +
        'l’hôte), gardez les deux écrans allumés, et autorisez la caméra si elle est ' +
        'demandée. Ensuite, annulez et recommencez l’invitation.';
      if (kind === 'host' && document.querySelector('#host-step-wait:not(.hidden)')) {
        showError('host-error', advice);
      }
      if (kind === 'guest' && document.querySelector('#screen-join.active') &&
          !(guestNet && guestNet.isOpen())) {
        showError('join-error', advice);
      }
    }, 25000);
  }

  /* ---------- reconnexion ---------- */
  function reconnect() {
    // En ligne : on relance la connexion au relais, sans quitter la partie
    if (netKind === 'online' && (mode === 'host' || mode === 'guest')) {
      if (onlineLien && !onlineLien.ferme) {
        setNetBanner(true, 'Reconnexion…');
        onlineLien.reveil();
        return;
      }
      if (onlineCode) {
        setNetBanner(true, 'Reconnexion…');
        if (mode === 'guest') { guestOnlineConnect(onlineCode, guestNom, true); return; }
        // elle a continué sur un autre écran : on la reprend là où il en est
        var sv = partieAilleurs() ? parties().filter(function (x) { return x.type === 'reseau' && x.code === onlineCode; })[0] : null;
        if (sv) reprendPartieEnLigne(sv);
        // l'autre écran l'a menée au bout, ou l'a quittée : la rouvrir d'ici ramènerait tout le monde en arrière
        else if (autrePage(onlineCode)) { quitToHome(); toast('Cette partie est finie.'); }
        else hostOnlineOuvre(onlineCode, onlineCle, true);
        return;
      }
    }
    if (mode === 'host') {
      hostShowLobby();
    } else if (mode === 'guest') {
      showScreen('screen-join');
      guestStart();
    }
  }

  /* ---------- entrée / sortie du jeu ---------- */
  function enterGame() {
    stopScanner();
    noteRecent('mots');
    if (state && !state.id) state.id = 'p' + Date.now().toString(36); // partie d'avant la V2
    // l'hôte applique sa règle du mot refusé avant le premier coup
    if (mode === 'host' && state && !state.history.length && !state.moveCount) {
      state.regles = { refus: motsOptions().refus };
      broadcastState();
    }
    sauvePartie();
    showScreen('screen-game');
    $('btn-menu-invite').classList.toggle('hidden', mode !== 'host');
    chatBadges();
    clearTimeout(delaiSuite);
    if (zoom) setZoom(false);
    // le dictionnaire se charge en tâche de fond (l'invité aussi : l'aperçu
    // reste neutre tant qu'il n'est pas là, puis donne son verdict)
    if (!dict) loadDict().catch(function () {});
    // l'IA (et le coach) se préparent dans leur Web Worker
    if (mode === 'solo' || motsOptions().coach) {
      var w = iaWorker();
      if (w) { try { w.postMessage({ id: 0, type: 'init' }); } catch (e) {} }
    }
    render();
    // en réseau, chaque téléphone montre le tirage au sort du premier joueur
    if (mode === 'host' || mode === 'guest') animeTirage();
  }

  function quitToHome() {
    // un jeu gourmand (la carte d'Europe de l'avion) rend sa mémoire
    if (miniMod && miniMod.quitte) { try { miniMod.quitte(); } catch (e) {} }
    // la partie continue dans un autre onglet : sa pile, sa sauvegarde et son siège sont à lui
    var ailleurs = partieAilleurs();
    // on quitte une table à jetons : la pile du joueur retourne dans sa cagnotte
    if (!ailleurs && miniMod && miniMod.cashout && miniState) {
      try { miniMod.cashout(miniState, miniViewer()); } catch (e) {}
    }
    if (!ailleurs) effaceSauvegarde();
    maPartie = '';
    updateWallet();
    stopScanner();
    autoOffer = null; // une vieille invitation ne doit jamais être rejouée
    // on prévient les autres : un départ voulu n'est pas une coupure
    if (mode === 'host') {
      envoiATous({ t: 'adieu', msg: 'L’hôte a arrêté la partie.' });
      if (netKind !== 'online') salleAttente.forEach(function (p) { p.net.send({ t: 'adieu', msg: 'L’hôte a arrêté la partie.' }); });
    }
    if (mode === 'guest') {
      if (guestNet && guestNet.isOpen()) guestNet.send({ t: 'quitte' });
      if (!ailleurs) { try { localStorage.removeItem('gg-siege'); } catch (e) {} }
    }
    hostPeers.concat(salleAttente).forEach(function (p) {
      clearTimeout(p.robotMinuteur);
      try { p.net.close(); } catch (e) {}
    });
    clearTimeout(robotMotsMinuteur);
    hostPeers = [];
    salleAttente = [];
    revanches = [];
    guestRevanche = false;
    guestSiege = null;
    clearTimeout(diffusionPrevue);
    diffusionPrevue = null;
    if (invitePeer) { invitePeer.net.close(); invitePeer = null; }
    if (guestNet) { guestNet.close(); guestNet = null; }
    state = null;
    mode = null;
    pending = [];
    selected = -1;
    exchangeMode = false;
    exchangeSel = [];
    passHidden = false;
    waitingHost = false;
    aiThinking = false;
    miniState = null;
    miniMod = null;
    currentGame = 'mots';
    pendingGame = 'mots';
    miniLastViewer = -1;
    miniBots = 0;
    clearTimeout(miniBotTimer);
    clearTimeout(miniTimer);
    clearTimeout(pairingTimer);
    ['overlay-pass', 'overlay-joker', 'overlay-confirm', 'overlay-history',
     'overlay-menu', 'overlay-switch', 'overlay-end'].forEach(function (id) { showOverlay(id, false); });
    setNetBanner(false);
    chatReset();
    onlineFerme();
    netKind = 'qr';
    document.body.classList.remove('theme-manoir');
    document.body.classList.remove('theme-casino');
    showScreen('screen-home', { retour: true });
  }

  /* =================================================================
   *  DISCUSSION EN PARTIE — un chat commun à tous les jeux en réseau
   *
   *  Les messages suivent le même chemin que les coups : l'invité envoie à
   *  l'hôte, l'hôte tient la conversation et la renvoie à tout le monde.
   *  Rien n'est enregistré : elle vit le temps de la partie.
   * ================================================================= */

  var chatLog = [];          // [{n: prénom, t: texte, h: heure}]
  var chatNonLus = 0;
  var chatOuvert = false;
  var CHAT_MAX = 200;
  var CHAT_EMOJIS = ['👍', '😂', '😮', '😭', '🔥', '🍀', '👏', '🤔'];

  function heureCourte() {
    var d = new Date();
    return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
  }

  function chatDispo() {
    return (mode === 'host' || mode === 'guest') &&
      (gameStarted() || document.querySelector('#screen-mini.active'));
  }

  /* Hôte : range un message et le renvoie à tous. */
  function chatAjoute(nom, texte) {
    var t = String(texte || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (!t) return;
    chatLog.push({ n: nom, t: t, h: heureCourte() });
    if (chatLog.length > CHAT_MAX) chatLog.shift();
    if (mode === 'host') envoiATous({ t: 'chat', msgs: chatLog.slice(-40) });
    chatRecu();
  }

  function chatEnvoyer(texte) {
    var t = String(texte || '').trim();
    if (!t) return;
    if (mode === 'host') { chatAjoute(hostName || 'Hôte', t); return; }
    if (mode === 'guest' && guestNet && guestNet.isOpen()) {
      guestNet.send({ t: 'chat', txt: t });
    }
  }

  /* Un message est arrivé : la conversation se met à jour même fermée
     (elle s'ouvre alors instantanément), et une pastille prévient. */
  function chatRecu() {
    chatRender();
    if (chatOuvert) return;
    chatNonLus++;
    chatBadges();
  }

  function chatBadges() {
    ['mini-chat-badge', 'game-chat-badge'].forEach(function (id) {
      var b = $(id);
      if (!b) return;
      b.textContent = chatNonLus > 9 ? '9+' : String(chatNonLus);
      b.classList.toggle('hidden', chatNonLus === 0);
    });
    // la Discussion EST une conversation : pas de 💬 en double dans l'en-tête
    var visible = chatDispo() && currentGame !== 'chat';
    ['btn-mini-chat', 'btn-game-chat'].forEach(function (id) {
      var b = $(id);
      if (b) b.classList.toggle('hidden', !visible);
    });
  }

  function chatRender() {
    var log = $('chat-log');
    if (!log) return;
    var moi = mode === 'host' ? (hostName || 'Hôte')
      : (miniState && miniState.players && miniState.players[miniMe]
        ? miniState.players[miniMe].name
        : (state && state.players && state.players[myFixedIndex]
          ? state.players[myFixedIndex].name : ''));
    log.innerHTML = chatLog.length
      ? chatLog.map(function (m) {
        var mine = m.n === moi;
        return '<div class="chat-row' + (mine ? ' mine' : '') + '">' +
          '<div class="chat-bub">' +
          (mine ? '' : '<div class="chat-nom">' + esc(m.n) + '</div>') +
          '<div class="chat-txt">' + esc(m.t) + '</div>' +
          '<div class="chat-h">' + esc(m.h) + '</div></div></div>';
      }).join('')
      : '<p class="chat-vide">💬 Personne n’a encore parlé.<br>Lancez la conversation !</p>';
    log.scrollTop = log.scrollHeight;
  }

  function chatOuvre() {
    chatOuvert = true;
    chatNonLus = 0;
    chatBadges();
    var q = $('chat-quick');
    if (q && !q.childElementCount) {
      q.innerHTML = CHAT_EMOJIS.map(function (e) {
        return '<button class="chat-q" data-e="' + e + '">' + e + '</button>';
      }).join('');
      q.querySelectorAll('.chat-q').forEach(function (b) {
        b.addEventListener('pointerdown', function (ev) { ev.preventDefault(); });
        b.addEventListener('click', function () { chatEnvoyer(b.dataset.e); });
      });
    }
    chatRender();
    showOverlay('overlay-chat', true);
    var inp = $('chat-in');
    if (inp) setTimeout(function () { inp.focus(); }, 60);
  }

  function chatFerme() {
    chatOuvert = false;
    showOverlay('overlay-chat', false);
    chatBadges();
  }

  function chatReset() {
    chatLog = [];
    chatNonLus = 0;
    chatOuvert = false;
    showOverlay('overlay-chat', false);
    chatBadges();
  }

  /* =================================================================
   *  MODE EN LIGNE — un code de partie, chacun chez soi
   *
   *  Le relais (dossier relay/) ne fait que transmettre : l'hôte reste
   *  l'arbitre et les pairs qu'il voit ici présentent exactement la même
   *  interface que le WebRTC du mode QR. Tout le reste de l'application
   *  (salon, reconnexion, jeux) est donc partagé, sans une ligne en double.
   * ================================================================= */

  function onlineFerme() {
    if (onlineLien) { try { onlineLien.close(); } catch (e) {} }
    onlineLien = null;
    onlineCode = '';
    onlineCle = '';
  }

  /* Le lien d'invitation dit aussi QUI invite et à QUOI (carte d'accueil). */
  function lienDePartie(code) {
    var q = '?jeu=' + encodeURIComponent(pendingGame || currentGame || '') +
      '&de=' + encodeURIComponent(hostName || '');
    return appBaseUrl() + q + '#c=' + code;
  }

  function texteInvitation() {
    var nom = gameLabel();
    return (hostName ? hostName + ' t’invite' : 'Je t’invite') +
      (nom ? ' à jouer à ' + nom : ' à jouer') + ' sur GGgames ! 🎲\n\n' +
      'Touche ce lien pour rejoindre la partie : ' + lienDePartie(onlineCode) + '\n\n' +
      '(ou, dans l’appli : « Rejoindre avec un code » → ' + onlineCode + ')';
  }

  /* Clé de ce téléphone auprès du relais : une connexion fantôme laissée
     par un changement de réseau lui cède la place. */
  function cleAppareil() {
    var c = lis('gg-cle-appareil', '');
    if (typeof c !== 'string' || c.length < 8) { c = tireJeton(); ecris('gg-cle-appareil', c); }
    return c;
  }

  /* La place de l'invité, gardée sur ce téléphone. joue : la partie y a
     commencé, ce n'est plus un simple salon. */
  function gardeSiege() {
    if (netKind !== 'online' || !onlineCode) return;
    ecris('gg-siege', { code: onlineCode, jeton: guestSiege.jeton, nom: guestSiege.nom, ts: Date.now(), joue: guestSiege.joue });
  }
  /* Le jeton de siège connu pour ce code (en mémoire, ou gardé 24 h). */
  function siegePour(code) {
    if (guestSiege && guestSiege.code === code && guestSiege.jeton) return guestSiege;
    var sv = lis('gg-siege', null);
    if (sv && sv.code === code && sv.jeton && Date.now() - (sv.ts || 0) < 86400000) return sv;
    return null;
  }

  /* L'hôte ouvre un salon en ligne : le code s'affiche, les invités arrivent. */
  function hostOnlineCreate() {
    hostName = ($('host-name').value.trim() || 'Joueur 1').slice(0, 14);
    netKind = 'online';
    mode = 'host';
    hostPeers = [];
    invitePeer = null;
    revanches = [];
    $('host-step-name').classList.add('hidden');
    $('host-step-wait').classList.remove('hidden');
    $('host-error').classList.add('hidden');
    $('host-step-wait').querySelector('.waiting').textContent = '⏳ Ouverture de la partie…';
    hostOnlineOuvre(null, null, false);
  }

  /* Ouvre (ou rouvre, après une coupure ou un rechargement : même code, même
     clé) le salon de l'hôte sur le relais. */
  function hostOnlineOuvre(code, cle, enJeu) {
    onlineFerme();
    if (code) prendsPage(code);
    var lien = window.GG.Online.heberger({
      code: code || undefined,
      cle: cle || undefined,
      ailleurs: function () { return !!onlineCode && autrePage(onlineCode); },
      onPret: function (c) {
        prendsPage(c, true);
        onlineCode = c;
        if (enJeu || gameStarted()) {
          setNetBanner(false);
          updateNetBanner();
          hostPeers.forEach(function (p) { if (p.connected) sendInitTo(p); else robotSiAbsent(p); }); // après un rechargement aussi : qui ne revient pas est remplacé
          sauvePartie();
          return;
        }
        hostShowLobby();
      },
      onRetour: function () {
        // de retour après une coupure : chacun reçoit l'état à jour
        if (gameStarted()) hostPeers.forEach(function (p) { if (p.connected) sendInitTo(p); });
        else broadcastLobby();
        updateNetBanner();
      },
      onPair: function (pair) {
        // nouveau téléphone dans le salon : on attend son « bonjour »,
        // exactement comme avec un QR code
        var peer = { net: pair, name: null, playerIndex: null, connected: false };
        attachPeerHandlers(peer);
      },
      onEtat: function (txt) {
        if (txt) setNetBanner(true, txt === 'Reconnexion…' ? 'Reconnexion au serveur…' : txt);
        else { setNetBanner(false); updateNetBanner(); }
      },
      onErreur: function (txt, definitif) {
        if (!definitif) { toast(txt); return; }
        if (gameStarted()) {
          setNetBanner(true, txt);
          renderBadgesSafe(); // Words : les touches s'éteignent si la partie continue ailleurs
          return;
        }
        showError('host-error', txt);
        $('host-step-wait').classList.add('hidden');
        $('host-step-name').classList.remove('hidden');
        onlineFerme();
      }
    });
    onlineLien = lien;
    onlineCle = lien ? lien.cle : '';
    if (code) onlineCode = code;
  }

  /* Un invité rejoint avec le code annoncé. */
  function guestOnlineJoin() {
    var code = ($('online-code').value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    var nom = ($('online-name').value.trim() || 'Joueur').slice(0, 14);
    if (code.length < 4) {
      showError('online-error', 'Entrez le code de la partie (6 caractères).');
      return;
    }
    if (!window.GG.Online.disponible()) { showRelaisSettings(); return; }

    $('online-step-code').classList.add('hidden');
    $('online-step-lobby').classList.remove('hidden');
    $('online-error').classList.add('hidden');
    $('online-lobby').classList.add('hidden');
    $('online-waiting').textContent = '⏳ Connexion à la partie…';
    guestOnlineConnect(code, nom, !!siegePour(code));
  }

  /* Connexion (ou reconnexion) d'un invité : un seul « bonjour » par
     connexion, avec le jeton de siège s'il en a un. */
  function guestOnlineConnect(code, nom, reprise) {
    netKind = 'online';
    mode = 'guest';
    if (guestNet) { try { guestNet.close(); } catch (e) {} }
    guestNet = null;
    onlineFerme();
    onlineCode = code;
    guestNom = nom;

    onlineLien = window.GG.Online.rejoindre({
      code: code,
      cle: cleAppareil(),
      reprise: reprise,
      onPair: function (pair) {
        guestNet = pair;
        pair.onMessage = guestHandleMessage;
        pair.onClose = function () {
          if (guestNet !== pair) return;
          if (gameStarted()) {
            setNetBanner(true, 'Connexion perdue.');
            waitingHost = false;
            clearTimeout(waitingTimer);
            if (currentGame === 'mots') render();
          }
        };
        // le relais appelle onOpen à chaque connexion (une seule fois chacune)
        pair.onOpen = function () {
          var siege = siegePour(code);
          pair.send({ t: 'hello', name: (siege && siege.nom) || guestNom, jeton: siege ? siege.jeton : undefined });
        };
      },
      onEtat: function (txt) {
        if (gameStarted()) {
          if (txt) setNetBanner(true, txt); else setNetBanner(false);
        } else if (txt) {
          $('online-waiting').textContent = '⏳ ' + txt;
        }
      },
      onErreur: function (txt, definitif, pourquoi) {
        if (!definitif) { toast(txt); return; }
        if (gameStarted()) { setNetBanner(true, txt); return; }
        // le relais ne connaît plus ce code : l'hôte est parti. La place ne passe plus devant les parties d'ici ; mais elle reste à nous, s'il rouvre la sienne.
        // Une partie commencée dont l'hôte s'est endormi (« parti ») garde son rang : il la rouvre en reprenant son téléphone
        var sg = (pourquoi === 'inconnu' || pourquoi === 'parti') && siegePour(code);
        if (sg && !(pourquoi === 'parti' && sg.joue)) ecris('gg-siege', { code: code, jeton: sg.jeton, nom: sg.nom, ts: sg.ts || Date.now(), parti: 1 });
        showError('online-error', txt);
        $('online-step-lobby').classList.add('hidden');
        $('online-step-code').classList.remove('hidden');
        onlineFerme();
        mode = null;
      }
    });
  }

  function showOnlineJoin(codePreRempli, invit) {
    netKind = 'online';
    // la carte d'invitation : qui invite, et à quoi (depuis le lien reçu)
    var carte = $('online-invit');
    if (carte) {
      var info = invit && invit.jeu ? catInfo(invit.jeu) : null;
      if (invit && (invit.de || info)) {
        carte.innerHTML = '<span class="oi-ic">' + (info ? info.icone : '🎲') + '</span>' +
          '<span class="oi-tx"><span class="oi-t">' +
          (invit.de ? '<strong>' + esc(invit.de) + '</strong> vous invite' : 'On vous invite') +
          '</span><span class="oi-s">' + (info ? esc(info.nom) : 'Partie en ligne') + '</span></span>';
        if (info) carte.setAttribute('data-jeu', info.id); else carte.removeAttribute('data-jeu');
        carte.classList.remove('hidden');
      } else {
        carte.classList.add('hidden');
      }
    }
    $('online-step-code').classList.remove('hidden');
    $('online-step-lobby').classList.add('hidden');
    $('online-error').classList.add('hidden');
    $('online-lobby').classList.add('hidden');
    if (codePreRempli) $('online-code').value = codePreRempli;
    else {
      // l'appli s'est rechargée pendant une partie : le code est encore connu
      var sg = siegeRecent();
      if (sg) $('online-code').value = sg.code;
    }
    showScreen('screen-online');
    if (!window.GG.Online.disponible()) showRelaisSettings();
  }

  function showRelaisSettings() {
    $('relais-url').value = window.GG.Online.serveur();
    $('relais-etat').textContent = window.GG.Online.disponible()
      ? '✅ Serveur en service — vous n’avez rien à faire ici.'
      : '⚠️ Aucun serveur : le jeu à distance est indisponible tant qu’une ' +
        'adresse n’est pas collée ici. (Le jeu sur place, par QR code, ' +
        'fonctionne sans.)';
    showScreen('screen-relais');
  }

  function testerRelais() {
    var url = window.GG.Online.normaliser($('relais-url').value);
    if (!url) { $('relais-etat').textContent = '⚠️ Entrez d’abord une adresse.'; return; }
    $('relais-etat').textContent = '⏳ Test en cours…';
    var ws;
    var fini = false;
    var stop = function (txt) {
      if (fini) return;
      fini = true;
      $('relais-etat').textContent = txt;
      if (ws) { try { ws.close(); } catch (e) {} }
    };
    setTimeout(function () { stop('❌ Pas de réponse : vérifiez l’adresse.'); }, 8000);
    try {
      ws = new WebSocket(url + '/salon/TEST00?r=h');
    } catch (e) {
      stop('❌ Adresse invalide.');
      return;
    }
    ws.onmessage = function (ev) {
      var m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.sys === 'bienvenue') stop('✅ Le serveur répond : tout est prêt !');
      else if (m.sys === 'refus') stop('✅ Le serveur répond (salon d’essai occupé, c’est bon signe).');
    };
    ws.onerror = function () { stop('❌ Connexion impossible : vérifiez l’adresse.'); };
  }

  /* ---------- partage par message (jouer à distance) ----------
     Le téléphone ouvre son propre menu de partage (Messages, WhatsApp,
     e-mail…) ; s'il ne sait pas faire, on se rabat sur la copie. */
  function shareText(textareaId, titre, intro) {
    var el = $(textareaId);
    var texte = intro + '\n\n' + el.value;
    if (navigator.share) {
      navigator.share({ title: titre, text: texte })
        .catch(function () { /* partage annulé : rien à signaler */ });
      return;
    }
    copyText(textareaId, 'Copié : collez-le dans votre messagerie.');
  }

  /* ---------- copie dans le presse-papiers ---------- */
  function copyText(textareaId, dit) {
    var el = $(textareaId);
    function fait() { toast(dit || 'Code copié.'); }
    /* le presse-papiers refuse parfois (autorisation, page à l’arrière-plan) : l’ancienne méthode, sinon on dit quoi faire */
    function secours() {
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) {}
      if (ok) fait(); else toast('Copie refusée\u00a0: appuyez longuement sur le code, puis «\u00a0Copier\u00a0».');
    }
    el.select();
    el.setSelectionRange(0, el.value.length);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(el.value).then(fait, secours);
    else secours();
  }

  /* ---------- écouteurs ---------- */
  function init() {
    buildBoard();

    // Accueil : catalogue des jeux, profil, reprise
    majReglages();
    renderCatalog();
    renderAccueil();
    prefillNoms();
    window.addEventListener('popstate', onRetour);

    // Profil et réglages
    $('btn-profil').addEventListener('click', openProfil);
    $('btn-reglages').addEventListener('click', openReglages);
    $('btn-rg-profil').addEventListener('click', openProfil);
    $('btn-rg-boutique').addEventListener('click', openBoutique);
    $('btn-rg-maj').addEventListener('click', rechargerPropre);
    $('pf-nom').addEventListener('input', function () {
      var q = profil();
      q.nom = $('pf-nom').value.trim().slice(0, 14);
      profilSet(q);
      prefillNoms();
    });
    function bascule(id, cle, valeurOn, valeurOff) {
      function go() {
        var R = window.GG.reglages;
        var on = $(id).classList.contains('on');
        R.set(cle, on ? valeurOff : valeurOn);
        if (cle === 'son' && window.GG.sfx.setOn) window.GG.sfx.setOn(!on);
        // la musique demande le son : l'activer rallume le son si besoin
        if (cle === 'musique' && !on && R.get('son') === false && window.GG.sfx.setOn) window.GG.sfx.setOn(true);
        majReglages();
        if (!on) { window.GG.sfx.play('toggle'); window.GG.haptic('select'); }
      }
      $(id).addEventListener('click', go);
      $(id).addEventListener('keydown', function (ev) {
        if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); go(); }
      });
    }
    bascule('rg-son', 'son', true, false);
    bascule('rg-musique', 'musique', true, false);
    // volumes : on entend le résultat en glissant
    var essaiVolume = 0;
    $('rg-vol-effets').addEventListener('input', function () {
      window.GG.reglages.set('volume', (+this.value || 0) / 100);
      var t = Date.now();
      if (t - essaiVolume > 140) { essaiVolume = t; window.GG.sfx.play('tick'); }
    });
    $('rg-vol-musique').addEventListener('input', function () {
      window.GG.reglages.set('volumeMusique', (+this.value || 0) / 100);
    });
    $('btn-menu-musique').addEventListener('click', function () {
      var R = window.GG.reglages;
      var on = R.get('son') !== false && R.get('musique') !== false;
      R.set('musique', !on);
      if (!on && R.get('son') === false && window.GG.sfx.setOn) window.GG.sfx.setOn(true);
      majReglages();
    });
    $('btn-menu-sons').addEventListener('click', function () {
      var on = window.GG.reglages.get('son') !== false;
      if (window.GG.sfx.setOn) window.GG.sfx.setOn(!on);
      else window.GG.reglages.set('son', !on);
      majReglages();
    });
    bascule('rg-vib', 'vibrations', true, false);
    bascule('rg-anim', 'animations', 'normales', 'reduites');
    // un prénom tapé quelque part devient celui du profil
    document.addEventListener('change', function (ev) {
      if (ev.target && CHAMPS_MON_NOM.indexOf(ev.target.id) !== -1) retiensNom(ev.target.value);
    });
    // petits bruits et vibrations d'interface (les jeux ont les leurs)
    document.addEventListener('click', function (ev) {
      var b = ev.target && ev.target.closest &&
        ev.target.closest('.btn, .count-btn, .icon-btn, .cat-tab, .avatars button, .teintes button, .chat-q');
      if (!b || b.disabled || b.closest('#mini-area') || b.closest('#board') || b.closest('#rack')) return;
      window.GG.sfx.play('tap');
      window.GG.haptic('select');
    }, true);
    if (window.GG.fx.autoRipple) window.GG.fx.autoRipple('.btn:not(.link), .count-btn, .mode-btn, .cat-tab');
    // les sons lourds (dés, jetons, cartes…) se préparent au repos, dès que
    // le son est déverrouillé : jamais d'à-coup au premier lancer de dé
    try { if (window.GG.sfx.prepare) window.GG.sfx.prepare(); } catch (e) {}

    // Cagnotte de jetons : jauge d'accueil et boutique
    if (window.GG.wallet) {
      $('btn-wallet').addEventListener('click', openBoutique);
      window.GG.wallet.onChange(function () {
        updateWallet();
        if ($('screen-boutique').classList.contains('active')) renderBoutique();
      });
      // table de poker fermée brutalement (appli tuée) : la cave est remboursée
      // — sauf si la partie est enregistrée : on la reprendra, jetons compris
      try { oubliePerimees(); } catch (e) {}
      try {
        var orphan = JSON.parse(localStorage.getItem('gg-poker-open') || 'null');
        var memeTable = orphan && rangees().some(function (x) { return x.state.gameId === orphan.gameId; });
        if (orphan && orphan.invested && !memeTable) {
          window.GG.wallet.add(orphan.invested);
          localStorage.removeItem('gg-poker-open');
        }
      } catch (e) {}
      updateWallet();
    }

    function openHostScreen(kind) {
      netKind = kind || 'qr';
      onlineFerme();
      showScreen('screen-host');
      $('host-title').textContent = (netKind === 'online' ? '🌍 Partie en ligne — ' :
        'Créer une partie — ') + gameLabel();
      $('host-step-name').classList.remove('hidden');
      ['host-step-lobby', 'host-step-offer', 'host-step-scan', 'host-step-wait', 'host-step-wifi']
        .forEach(function (id) { $(id).classList.add('hidden'); });
      $('host-error').classList.add('hidden');
      $('host-name-hint').textContent = netKind === 'online'
        ? 'Votre téléphone reste l’arbitre de la partie. Un code de 6 caractères ' +
          'sera affiché : donnez-le à vos amis, où qu’ils soient.'
        : 'Votre téléphone servira de serveur. Tous les téléphones doivent être sur ' +
          'le même Wi-Fi, ou connectés à votre partage de connexion (pas besoin d’Internet).';
      if (netKind === 'online' && !window.GG.Online.disponible()) showRelaisSettings();
    }

    function openJoinScreen() {
      autoOffer = null; // entrée manuelle : on scanne, on ne rejoue pas un vieux code
      showScreen('screen-join');
      $('join-step-name').classList.remove('hidden');
      $('join-step-scan').classList.add('hidden');
      $('join-step-answer').classList.add('hidden');
      $('join-error').classList.add('hidden');
    }

    $('btn-mode-solo').addEventListener('click', function () { prefillNoms(); showScreen('screen-solo-setup'); });
    $('btn-mode-local').addEventListener('click', function () { prefillNoms(); showScreen('screen-local-setup'); });
    $('btn-mode-host').addEventListener('click', function () {
      pendingGame = 'mots';
      openHostScreen();
    });
    $('btn-home-join').addEventListener('click', openJoinScreen);

    // Mini-jeux : configuration
    $('btn-mini-hotseat').addEventListener('click', function () {
      $('mini-hotseat-config').classList.remove('hidden');
      $('mini-solo-config').classList.add('hidden');
    });
    $('btn-mini-solo').addEventListener('click', function () {
      $('mini-solo-config').classList.remove('hidden');
      $('mini-hotseat-config').classList.add('hidden');
    });
    $('btn-mini-start').addEventListener('click', miniStartLocal);
    $('btn-msolo-start').addEventListener('click', miniStartSolo);
    $('btn-mini-host').addEventListener('click', function () { openHostScreen('qr'); });
    $('btn-mini-online').addEventListener('click', function () { openHostScreen('online'); });
    $('btn-mode-online').addEventListener('click', function () {
      pendingGame = 'mots';
      openHostScreen('online');
    });
    $('btn-home-online').addEventListener('click', function () { showOnlineJoin(''); });
    $('btn-online-go').addEventListener('click', guestOnlineJoin);
    $('online-code').addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter') guestOnlineJoin();
    });
    $('btn-online-settings').addEventListener('click', showRelaisSettings);
    $('btn-relais-save').addEventListener('click', function () {
      var n = window.GG.Online.setServeur($('relais-url').value);
      $('relais-url').value = n;
      $('relais-etat').textContent = n
        ? '✅ Enregistré : ' + n
        : 'Adresse effacée : le jeu à distance est de nouveau indisponible.';
      toast(n ? 'Serveur enregistré.' : 'Serveur effacé.');
    });
    $('btn-relais-test').addEventListener('click', testerRelais);
    $('btn-forcer-maj').addEventListener('click', rechargerPropre);

    // Discussion pendant la partie
    $('btn-mini-chat').addEventListener('click', chatOuvre);
    $('btn-game-chat').addEventListener('click', chatOuvre);
    $('btn-chat-close').addEventListener('click', chatFerme);
    $('btn-chat-send').addEventListener('pointerdown', function (ev) { ev.preventDefault(); });
    $('btn-chat-send').addEventListener('click', function () {
      var inp = $('chat-in');
      chatEnvoyer(inp.value);
      inp.value = '';
      inp.focus();
    });
    $('chat-in').addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter') return;
      chatEnvoyer(ev.target.value);
      ev.target.value = '';
    });
    $('btn-host-whatsapp').addEventListener('click', function () {
      // WhatsApp s'ouvre avec le message prêt à partir (ou WhatsApp Web)
      var url = 'https://wa.me/?text=' + encodeURIComponent(texteInvitation());
      try { window.open(url, '_blank', 'noopener'); } catch (e) { location.href = url; }
    });
    $('btn-host-share-code').addEventListener('click', function () {
      var texte = texteInvitation();
      if (navigator.share) {
        navigator.share({ title: 'GGgames — partie en ligne', text: texte })
          .catch(function () {});
        return;
      }
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(texte)
          .then(function () { toast('Code et lien copiés.'); })
          .catch(function () { toast('Code : ' + onlineCode); });
      } else {
        toast('Code : ' + onlineCode);
      }
    });
    $('btn-mini-menu').addEventListener('click', function () { showOverlay('overlay-menu', true); });
    $('btn-mini-reconnect').addEventListener('click', reconnect);

    // Règles du jeu en cours
    var MOTS_REGLES = '<p><strong>🎯 Le but :</strong> marquer plus de points que les autres ' +
      'en posant des mots sur la grille, comme au jeu de lettres classique.</p>' +
      '<p><strong>🎲 Qui commence ?</strong> Chacun pioche une lettre : la plus proche du A ' +
      'commence (le joker bat tout ; en cas d’égalité, les ex æquo repiochent).</p>' +
      '<p><strong>👆 Poser ses lettres :</strong> touchez une lettre du chevalet puis une case, ' +
      'ou faites-la glisser jusqu’à la case. Le plateau s’agrandit tout seul pour viser ' +
      'facilement ; touchez 🔍 (ou deux fois une case vide) pour zoomer ou voir tout le ' +
      'plateau. Touchez une lettre posée pour la reprendre. Le premier mot passe par ' +
      'l’étoile du centre ; ensuite, chaque mot touche ceux déjà posés.</p>' +
      '<p><strong>🔢 Les points :</strong> chaque lettre a une valeur ; les cases colorées ' +
      'multiplient la lettre (LD ×2, LT ×3) ou le mot (MD ×2, MT ×3). Poser ses 7 lettres ' +
      'd’un coup (« Scrabble ! ») rapporte 50 points bonus.</p>' +
      '<p><strong>📕 Mot refusé :</strong> chaque mot doit exister dans le dictionnaire ' +
      'français. Par défaut, on peut retenter : 3 essais par tour, au 3ᵉ refus le tour est ' +
      'perdu. Avec la <em>règle classique</em> (option), un mot refusé fait perdre le tour ' +
      'et l’aperçu ne dit pas à l’avance si le mot existe.</p>' +
      '<p><strong>⇄ Échanger :</strong> possible tant que le sac contient au moins 7 lettres ; ' +
      'l’échange prend le tour.</p>' +
      '<p><strong>🏁 Fin de partie :</strong> quand un joueur a posé toutes ses lettres et que ' +
      'le sac est vide (il gagne la valeur des lettres restant aux autres, qui la perdent), ou ' +
      'quand chaque joueur a passé trois fois de suite (règlement international du Scrabble ' +
      'classique : un échange ou un coup, même à 0 point, n’est pas un « je passe ») ; chacun ' +
      'perd alors la valeur de ses lettres.</p>' +
      '<p><strong>💡 Coach :</strong> en option, après chaque coup, le meilleur coup possible ' +
      'vous est montré.</p>';
    function showRules() {
      var isMots = document.getElementById('screen-game').classList.contains('active');
      var titre, corps;
      if (isMots || currentGame === 'mots') {
        titre = '🔤 Words';
        corps = MOTS_REGLES;
      } else if (miniMod) {
        titre = miniMod.icone + ' ' + miniMod.nom;
        corps = miniMod.regles || ('<p>' + esc(miniMod.desc) + '</p>');
      } else {
        return;
      }
      $('rules-title').textContent = titre;
      $('rules-body').innerHTML = corps;
      showOverlay('overlay-rules', true);
    }
    $('btn-rules').addEventListener('click', showRules);
    $('btn-setup-rules').addEventListener('click', function () {
      var mod = window.GG.byId[pendingGame];
      if (!mod) return;
      $('rules-title').textContent = mod.icone + ' ' + mod.nom;
      $('rules-body').innerHTML = mod.regles || ('<p>' + esc(mod.desc) + '</p>');
      showOverlay('overlay-rules', true);
    });
    $('btn-mini-rules').addEventListener('click', showRules);
    $('btn-rules-close').addEventListener('click', function () {
      showOverlay('overlay-rules', false);
    });

    // Retours
    document.querySelectorAll('[data-back]').forEach(function (b) {
      b.addEventListener('click', function () { quitToHome(); });
    });

    // Choix du nombre de joueurs (mode local) — uniquement les boutons de
    // CET écran : les boutons de niveau IA partagent la classe count-btn
    document.querySelectorAll('#player-count .count-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        localCount = parseInt(b.dataset.n, 10);
        document.querySelectorAll('#player-count .count-btn').forEach(function (x) {
          x.classList.toggle('active', x === b);
        });
        $('local-label-3').classList.toggle('hidden', localCount < 3);
        $('local-label-4').classList.toggle('hidden', localCount < 4);
      });
    });

    // Partie solo contre l'IA (niveau « expert » et options de Words ajoutés ici)
    injecteOptionsMots();
    document.querySelectorAll('.level-btn').forEach(function (b) {
      b.addEventListener('click', function () {
        aiLevel = b.dataset.level;
        document.querySelectorAll('.level-btn').forEach(function (x) {
          x.classList.toggle('active', x === b);
        });
      });
    });
    $('btn-solo-start').addEventListener('click', function () {
      var name = ($('solo-name').value.trim() || 'Joueur').slice(0, 14);
      var btn = $('btn-solo-start');
      btn.disabled = true;
      $('solo-loading').classList.remove('hidden');
      dicoIci(true, true).then(function (la) {
        btn.disabled = false;
        $('solo-loading').classList.add('hidden');
        if (!la) return;
        if (!dict) { toast('Impossible de charger le dictionnaire. Une connexion Internet est nécessaire la toute première fois.'); return; }
        mode = 'solo';
        state = S.newGame([name, nomIA(aiLevel)], { refus: motsOptions().refus });
        pending = [];
        selected = -1;
        passHidden = false;
        aiThinking = false;
        enterGame();
        debutPartie();
      });
    });

    // Partie locale
    $('btn-local-start').addEventListener('click', function () {
      var names = [];
      for (var i = 1; i <= localCount; i++) {
        names.push(($('local-name-' + i).value.trim() || 'Joueur ' + i).slice(0, 14));
      }
      var btn = $('btn-local-start');
      btn.disabled = true;
      dicoIci(true).then(function (la) {
        btn.disabled = false;
        if (!la) return;
        if (!dict) toast('Dictionnaire indisponible : les mots ne seront pas vérifiés.');
        mode = 'local';
        state = S.newGame(names, { refus: motsOptions().refus });
        pending = [];
        selected = -1;
        passHidden = false;
        enterGame();
        debutPartie();
      });
    });

    // Hôte
    $('btn-host-create').addEventListener('click', function () {
      myFixedIndex = 0;
      loadDict().catch(function () {}); // en tâche de fond pendant l'appairage
      if (netKind === 'online') { hostOnlineCreate(); return; }
      hostName = ($('host-name').value.trim() || 'Joueur 1').slice(0, 14);
      mode = 'host';
      hostPeers = [];
      hostShowLobby();
    });
    $('btn-host-invite').addEventListener('click', hostInvite);
    $('btn-host-wifi').addEventListener('click', hostShowWifi);
    $('btn-wifi-make').addEventListener('click', makeWifiQr);
    $('btn-wifi-back').addEventListener('click', hostShowLobby);
    $('btn-host-start').addEventListener('click', hostStartGame);
    $('btn-host-back-game').addEventListener('click', hostBackToGame);
    $('btn-host-scan-answer').addEventListener('click', hostScanAnswer);
    $('btn-host-copy').addEventListener('click', function () { copyText('host-code'); });
    $('btn-host-share').addEventListener('click', function () {
      shareText('host-code', 'GGgames — invitation',
        'Je t’invite à jouer sur GGgames ! Ouvre ce lien, entre ton prénom, ' +
        'puis renvoie-moi le code de réponse que tu obtiens :');
    });
    $('btn-host-paste-ok').addEventListener('click', function () {
      hostAcceptAnswer($('host-paste').value);
    });

    // Invité
    $('btn-join-scan').addEventListener('click', guestStart);
    $('btn-join-copy').addEventListener('click', function () { copyText('join-code'); });
    $('btn-join-share').addEventListener('click', function () {
      shareText('join-code', 'GGgames — ma réponse',
        'Voici mon code de réponse : colle-le dans GGgames ' +
        '(bouton « Scanner la réponse ») et la partie démarre !');
    });
    $('btn-join-paste-ok').addEventListener('click', function () {
      guestGotOffer($('join-paste').value);
    });

    // Jeu
    $('btn-play').addEventListener('click', doPlay);
    $('btn-pass').addEventListener('click', doPass);
    $('btn-exchange').addEventListener('click', startExchange);
    $('btn-exchange-ok').addEventListener('click', confirmExchange);
    $('btn-exchange-cancel').addEventListener('click', function () {
      exchangeMode = false;
      exchangeSel = [];
      render();
    });
    $('btn-recall').addEventListener('click', recallAll);
    $('btn-shuffle').addEventListener('click', shuffleRack);
    $('btn-reconnect').addEventListener('click', reconnect);
    $('btn-zoom').addEventListener('click', function () {
      var centre = pending.length ? pending[pending.length - 1].index : S.CENTER;
      setZoom(!zoom, centre);
    });
    // tests automatisés : accès en lecture à la partie de Words en cours
    window.GGMotsTest = {
      etat: function () { return state; },
      rendu: function () { render(); },
      mode: function () { return mode; },
      dico: function () { return !!dict; },
      ia: function () { return { worker: !!ia.worker, ok: ia.ok, dernierMs: ia.dernierMs }; },
      zoom: function () { return zoom; },
      // un coup proposé par l'IA pour le joueur de ce téléphone (les tests le jouent à la main)
      suggestion: function (niveau) {
        if (!dict || !state) return null;
        window.AI.prepare(dict);
        return window.AI.chooseAction(S, state, myIndex(), dict, niveau || 'moyen');
      }
    };

    // Passage du téléphone
    $('btn-pass-ready').addEventListener('click', function () {
      passHidden = false;
      showOverlay('overlay-pass', false);
      if (currentGame === 'mots') { render(); rejoueDepuisDernierTour(); } else miniRender();
    });

    // Joker
    $('btn-joker-cancel').addEventListener('click', function () {
      jokerTarget = null;
      showOverlay('overlay-joker', false);
    });

    // Confirmation
    $('btn-confirm-yes').addEventListener('click', function () {
      showOverlay('overlay-confirm', false);
      if (confirmCb) { var cb = confirmCb; confirmCb = null; cb(); }
    });
    $('btn-confirm-no').addEventListener('click', function () {
      confirmCb = null;
      showOverlay('overlay-confirm', false);
    });

    // Historique
    $('btn-history').addEventListener('click', function () {
      renderHistory();
      showOverlay('overlay-history', true);
    });
    $('btn-history-close').addEventListener('click', function () {
      showOverlay('overlay-history', false);
    });

    // Menu
    $('btn-menu').addEventListener('click', function () { showOverlay('overlay-menu', true); });
    $('btn-menu-resume').addEventListener('click', function () { showOverlay('overlay-menu', false); });
    $('btn-menu-close').addEventListener('click', function () { showOverlay('overlay-menu', false); });
    $('btn-menu-invite').addEventListener('click', function () {
      showOverlay('overlay-menu', false);
      hostShowLobby();
    });
    $('btn-menu-quit').addEventListener('click', function () {
      showOverlay('overlay-menu', false);
      var ouverte = miniMod && miniMod.enQuittant ? miniMod.enQuittant() : ''; // une sortie de Crampons ouverte à d'autres
      if (ouverte) { askConfirm('Quitter Crampons', ouverte, quitToHome); return; }
      if (rienAReprendre()) { quitToHome(); return; }
      askConfirm('Quitter la partie', 'La partie en cours sera perdue. Continuer ?', quitToHome);
    });

    // Fin de partie
    $('btn-end-new').addEventListener('click', function () {
      if (mode === 'guest') { demandeRevanche(); return; }
      if (mode === 'host') { hostRejoue(currentGame); return; }
      if (currentGame === 'mots') newGameSamePlayers(); else miniRematch();
    });
    $('btn-end-switch').addEventListener('click', ouvreChangeJeu);
    // admirer le plateau final (grille remplie, dernier coup…) puis revenir
    $('btn-end-voir').addEventListener('click', function () {
      showOverlay('overlay-end', false);
      $('btn-fin-retour').classList.remove('hidden');
    });
    $('btn-fin-retour').addEventListener('click', function () {
      $('btn-fin-retour').classList.add('hidden');
      showOverlay('overlay-end', true);
    });
    $('btn-switch-close').addEventListener('click', function () { showOverlay('overlay-switch', false); });
    $('btn-end-home').addEventListener('click', quitToHome);

    // Invitation reçue en scannant le QR avec l'appareil photo du téléphone :
    // l'URL contient le code (#j=...) → on ouvre directement l'écran « rejoindre ».
    // (au chargement, mais aussi si l'app était déjà ouverte : hashchange)
    function handleInviteHash() {
      // lien d'une partie EN LIGNE : ?jeu=poker&de=Loïc#c=PLUME7 → écran
      // « rejoindre » avec la carte d'invitation (qui invite, à quel jeu)
      if (location.hash && location.hash.indexOf('#c=') === 0) {
        var court = location.hash.slice(3).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
        var invit = null;
        try {
          var q = new URLSearchParams(location.search);
          if (q.get('jeu') || q.get('de')) invit = { jeu: q.get('jeu') || '', de: (q.get('de') || '').slice(0, 14) };
        } catch (e) {}
        history.replaceState(null, '', location.pathname);
        // un jeu qui a son propre salon (Crampons) reçoit lui-même ses invités,
        // même si son menu est déjà ouvert
        var hote = court && invit && window.GG.byId[invit.jeu];
        if (hote && hote.invite) {
          if (hote.invite(court, invit.de)) return;
          if (!gameStarted()) ouvreJeu(hote.id);
          else toast((invit.de || 'On') + ' vous invite dans ' + hote.nom + '\u00a0: finissez votre partie, l’invitation vous y attend.');
          return;
        }
        if (gameStarted() || !court) return;
        showOnlineJoin(court, invit);
        return;
      }
      if (!(location.hash && location.hash.indexOf('#j=') === 0)) return;
      var code = extractCode(location.hash);
      history.replaceState(null, '', location.pathname + location.search);
      if (gameStarted()) return; // partie en cours : on ne stocke rien
      autoOffer = code;
      showScreen('screen-join');
      $('join-step-name').classList.remove('hidden');
      $('join-step-scan').classList.add('hidden');
      $('join-step-answer').classList.add('hidden');
      $('join-error').classList.add('hidden');
      $('btn-join-scan').textContent = 'Se connecter à la partie';
    }
    handleInviteHash();
    window.addEventListener('hashchange', handleInviteHash);

    // L'appli s'est rechargée pour changer de version alors qu'on était dans le
    // menu d'un jeu (GG.recharger, plus bas) : on y revient.
    var reprise = '';
    try { reprise = sessionStorage.getItem('gg-reprise') || ''; sessionStorage.removeItem('gg-reprise'); } catch (e) {}
    if (reprise && window.GG.byId[reprise] && !gameStarted()) {
      ouvreJeu(reprise);
      toast('Nouvelle version installée\u00a0: vous pouvez reprendre');
    } else if (!gameStarted() && $('screen-home').classList.contains('active') && window.GG.byId.quad && window.GG.byId.quad.sortieGardee &&
        window.GG.byId.quad.sortieGardee() > Math.max(dateDe(lisSauvegarde()), dateDe(siegeRecent()))) {
      ouvreJeu('quad'); // la page s'est rechargée au milieu d'une sortie de Crampons : son salon y reprend sa place, sauf si l'on a joué à autre chose depuis
    }

    // Service worker (fonctionnement hors ligne + mise à jour automatique)
    if ('serviceWorker' in navigator) {
      // L'appli posée sur l'écran d'accueil peut rester ouverte des jours sans
      // jamais se recharger : on cherche la nouvelle version au lancement, puis
      // chaque fois qu'on revient dedans, au plus une fois par demi-heure.
      var cherchee = Date.now();
      var chercheMaj = function (reg) {
        cherchee = Date.now();
        // sans réseau, ce n'est que partie remise : on redemandera au prochain retour
        try { if (reg && reg.update) reg.update().catch(function () { cherchee = 0; }); } catch (e) {}
      };
      var rechercheMaj = function () {
        if (Date.now() - cherchee < 30 * 60000) return;
        cherchee = Date.now();
        navigator.serviceWorker.getRegistration().then(chercheMaj).catch(function () {});
      };
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') rechercheMaj();
      });
      navigator.serviceWorker.register('sw.js').then(function (reg) {
        chercheMaj(reg);
        // une installation cassée en route (réseau coupé) : on la reprendra au prochain retour, sans attendre
        reg.addEventListener('updatefound', function () {
          var w = reg.installing;
          if (w) w.addEventListener('statechange', function () { if (w.state === 'redundant') cherchee = 0; });
        });
        // badge « prête pour le mode avion » quand tout est en cache
        var showReady = function () {
          var b = document.getElementById('offline-badge');
          if (b) b.classList.remove('hidden');
        };
        if (navigator.serviceWorker.controller) showReady();
        else navigator.serviceWorker.ready.then(function () {
          setTimeout(showReady, 1500); // laisse la première installation finir
        }).catch(function () {});
      }).catch(function () {});
      // Quand une NOUVELLE version prend la main (pas la toute première
      // installation), on recharge la page pour l'afficher. Jamais en pleine
      // partie, ni salon, ni appairage (un reload fermerait les connexions
      // WebRTC), ni pendant qu'on choisit un jeu : la mise à jour attend, et
      // se pose toute seule au prochain passage à l'accueil.
      var hadController = !!navigator.serviceWorker.controller;
      var enAttente = false, rechargee = false, delaiMaj = 0;
      // recharger prend un instant : un jeu touché entre-temps s'ouvrirait pour
      // disparaître aussitôt. On ne touche plus à rien ; si la page est encore là
      // dix secondes plus tard, on lui rend la main.
      var recharge = function () {
        rechargee = true;
        document.body.style.pointerEvents = 'none';
        setTimeout(function () { rechargee = false; document.body.style.pointerEvents = ''; }, 10000);
        location.reload();
      };
      var auRepos = function () {
        var a = document.activeElement;
        var charge = window.GG.sim && window.GG.sim.charge;
        return !gameStarted() && mode === null && $('screen-home').classList.contains('active') &&
          !(charge && charge.occupe && charge.occupe()) && // le décor d'un jeu 3D finit d'arriver
          !document.querySelector('.overlay:not(.hidden)') && !(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
      };
      majAuRepos = function (delai) {
        clearTimeout(delaiMaj);
        if (rechargee) return;
        if (!enAttente) { rechercheMaj(); return; }
        // le temps de lire « La partie est terminée » avant de recharger
        delaiMaj = setTimeout(function () {
          if (rechargee) return;
          // à l'accueil mais occupé (une fenêtre ouverte, un prénom qu'on tape) : un peu plus tard
          if (!auRepos()) { if ($('screen-home').classList.contains('active')) majAuRepos(4000); return; }
          // un message à l'écran (« L'hôte a arrêté la partie ») se lit jusqu'au bout
          if (!$('toast').classList.contains('hidden')) { majAuRepos(500); return; }
          recharge();
        }, delai === undefined ? 3000 : delai);
      };
      navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController) { hadController = true; return; }
        enAttente = true;
        window.GG.versionNeuve = true;
        majAuRepos(0);
      });
      // Un jeu qui charge ses morceaux au dernier moment (les jeux 3D, voir
      // js/sim/charge.js) ne doit pas marier ceux d'avant, déjà en mémoire, à
      // ceux de la nouvelle version : il demande ici à recharger la page. Refusé
      // (faux) si le joueur n'est plus devant le menu de ce jeu-là : il a pu en
      // ouvrir un autre pendant le téléchargement.
      window.GG.recharger = function (id) {
        if (rechargee) return true;
        if (!miniState || !miniMod || !miniMod.avantRecharge || id && id !== currentGame || !$('screen-mini').classList.contains('active')) return false;
        try {
          miniMod.avantRecharge();
          sessionStorage.setItem('gg-reprise', currentGame);
        } catch (e) {}
        recharge();
        return true;
      };
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
