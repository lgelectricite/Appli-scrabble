/* GGgames — Crampons : la haute finesse, carte par carte (docs/JEU-QUAD.md, § 9.1).
 * Chargé peu après l’ouverture du menu. Le jeu se joue sans ce fichier, et sans un seul « -hd.bin » : tout part avec la base, et le reste arrive en fond.
 *
 * 1. LA FILE. Les fichiers viennent de la table (quad.json), rien n’est écrit ici ; js/sim/quad-charge.js les demande morceau par morceau.
 *   var F = GG.sim.quadFinesse
 *   F.veut([cartes])         ce que l’on demande, dans l’ordre. Ce qui sert à toutes les cartes (matières, pilote, machines déjà là) vient avec la première, une seule fois
 *   F.va(plusTard?)          (re)prend. La file s’efface devant un départ, attend le réseau s’il s’en va, et repart seule ; en pleine sortie, elle se fait discrète
 *   F.arrete(carte?)         une carte sort de la file (toutes, sans « carte ») : ce qui est arrivé reste sur le téléphone, et ne sera pas redemandé
 *   F.retire(carte)          → Promise<octets> rendus : la photo de cette carte, et le reste avec la dernière
 *   F.etat()                 → { marche, cause, cartes: [en file], carte: celle qui arrive, ou '' }       cause : '' | 'reseau' (attend, repartira seule) | 'place' | 'autre' | 'retour'
 *   F.pese()                 → Promise<P> ; F.vue : la dernière pesée, tenue à jour octet par octet pendant qu’un fichier arrive
 *        P = { cartes: { id: { base: le terrain est là, octets, manque, la: tout y est } }, machines: { id: { base, octets, manque } }, commun: { octets, manque }, partage: { octets, manque }, tout: { octets, manque } }
 *        partage : ce que la prochaine carte apportera aux autres (commun, et les machines déjà là). tout : les trois cartes et les quatre machines
 *   F.prendre(carte)         octets à annoncer avant de prendre cette carte ; ce qui est déjà en file pour une autre n’est pas compté deux fois
 *   F.rendrait(carte)        octets que « retirer » rendrait
 *   F.ecoute(fn(quoi, chemin)) → arrêter()       quoi : 'octets' (au plus quatre fois par seconde), 'fichier' (entier et vérifié), 'etat', 'fini'
 *   Pour le jeu 3D : paquets.a(chemin) et paquets.guette(fn), dans js/sim/quad-charge.js.
 *
 * 2. LE MENU. F.menu(outils) → M, une seule fois : ce que js/games/quad.js en montre (l’écran « Hors ligne », la touche d’un terrain, la question posée une fois). Voir plus bas.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var QC = GG.sim.quadCharge || (typeof require === 'function' && typeof module !== 'undefined' ? require('./quad-charge.js') : null);
  var DELAIS = { reessai: 8000, auPlus: 120000, retour: 1000, absence: 18e5, dit: 250 };           /* millisecondes. absence : revenu plus d’une demi-heure après, le téléphone n’est peut-être plus en Wi-Fi : on repropose */

  var file, oreilles = [], branche = false;
  function neuve() { return { voulues: [], marche: false, cause: '', stop: null, attend: null, minuteur: 0, essais: 0, famille: null, refus: {}, absents: {}, reprise: 0, cache: 0, dit: 0 }; }
  file = neuve();
  function horsLigne() { return !!root.navigator && root.navigator.onLine === false; }
  function dit(quoi, chemin) { oreilles.slice().forEach(function (f) { try { f(quoi, chemin); } catch (e) { if (root.console) console.error(e); } }); }

  /* ---------- peser : où en est chaque carte ---------- */
  function somme(l, deja) { return { octets: QC._total(l), manque: QC._du(l, deja) }; }
  function plus(a, b) { a.octets += b.octets; a.manque += b.manque; return a; }
  function decompose(t, deja) {
    var tous = QC._liste(t, null, null, true), P = { cartes: {}, machines: {}, commun: null, partage: null, tout: null };
    function de(q, hd) { return tous.filter(function (f) { return QC._fine(f.chemin) === hd && QC._famille(f.chemin) === q && !(hd && file.absents[f.url]); }); }
    P.commun = somme(de('', true), deja); P.partage = plus({ octets: 0, manque: 0 }, P.commun); P.tout = plus({ octets: 0, manque: 0 }, P.commun);
    QC.VEHICULES.forEach(function (v) {
      var b = de('machine:' + v, false), x = P.machines[v] = somme(de('machine:' + v, true), deja);
      x.base = b.length > 0 && !QC._manque(b, deja).length;
      if (x.base) plus(P.partage, x);
      plus(P.tout, x);
    });
    Object.keys(t.cartes).forEach(function (c) {
      var x = P.cartes[c] = somme(de('carte:' + c, true), deja);
      x.base = !QC._manque(de('carte:' + c, false).concat(de('', false)), deja).length;
      x.la = x.octets > 0 && !x.manque && !P.commun.manque;
      plus(P.tout, x);
    });
    return P;
  }
  function pese() {
    return Promise.all([QC._table(), QC._rayon()]).then(function (x) {
      var P = decompose(x[0], x[1]), v = F.vue, d;
      if (file.famille !== null && v) {                        /* un fichier arrive : ce que l’on a compté en route est plus juste que ce qui est déjà rangé */
        d = file.famille.indexOf('carte:') === 0 ? file.famille.slice(6) : '';
        if (d && v.cartes[d]) { P.tout.manque += v.cartes[d].manque - P.cartes[d].manque; P.cartes[d].manque = v.cartes[d].manque; }
        else if (!d) { P.tout.manque += v.partage.manque - P.partage.manque; P.partage.manque = v.partage.manque; }
      }
      return (F.vue = P);
    });
  }
  function carte(c) { return F.vue && F.vue.cartes[c] || null; }
  function enFile(c) { return file.voulues.indexOf(c) !== -1; }
  function prendre(c) { var x = carte(c); return x ? x.manque + (file.marche && file.voulues[0] !== c ? 0 : F.vue.partage.manque) : 0; }
  function autreCarte(c) { return Object.keys(F.vue.cartes).some(function (k) { var x = F.vue.cartes[k]; return k !== c && (enFile(k) || x.manque < x.octets); }); }
  function rendrait(c) { var x = carte(c), P = F.vue; return x ? x.octets - x.manque + (autreCarte(c) ? 0 : P.commun.octets - P.commun.manque + QC.VEHICULES.reduce(function (s, v) { return s + P.machines[v].octets - P.machines[v].manque; }, 0)) : 0; }
  function etat() { var q = file.famille || ''; return { marche: file.marche, cause: file.cause, cartes: file.voulues.slice(), carte: !file.marche ? '' : q.indexOf('carte:') === 0 ? q.slice(6) : file.voulues[0] || '' }; }

  /* ---------- la file ---------- */
  /* la photo de la première carte, puis ce qui est partagé, puis les autres photos : au plus vite, une carte entière */
  function prochain(t, deja) {
    var l = QC._liste(t, null, null, true).filter(function (f) { return QC._fine(f.chemin) && !deja[f.url] && !file.absents[f.url]; }), P = F.vue, ordre = file.voulues.map(function (c) { return 'carte:' + c; }), i, x;
    function un(q) { return l.filter(function (f) { return QC._famille(f.chemin) === q; })[0]; }
    if ((x = un(ordre[0]) || l.filter(function (f) { return f.chemin === 'matieres/maisons-hd.bin'; })[0] || un(''))) return x;      /* les murs et les toits d’abord : deux mégaoctets, et tout un hameau y gagne */
    for (i = 0; i < QC.VEHICULES.length; i++) if (P.machines[QC.VEHICULES[i]].base && (x = un('machine:' + QC.VEHICULES[i]))) return x;
    for (i = 1; i < ordre.length; i++) if ((x = un(ordre[i]))) return x;
    return null;
  }
  function planifie(ms) { clearTimeout(file.minuteur); file.minuteur = setTimeout(avance, ms); }
  function assezDePlace(n) {                                   /* le téléphone sait parfois d’avance que cela ne tiendra pas : autant ne pas télécharger pour rien */
    var s = root.navigator && root.navigator.storage;
    if (!s || !s.estimate) return Promise.resolve(true);
    return s.estimate().then(function (x) { return !(x && x.quota > 0) || x.quota - (x.usage || 0) >= n; }, function () { return true; });
  }
  function octets(n) {                                         /* n : arrivés ; négatif : un morceau coupé, à reprendre */
    var P = F.vue, q = file.famille, x;
    if (q === null || !P) return;
    if (n > 0 && file.cause) { file.cause = ''; dit('etat'); }      /* le réseau est revenu quand quelque chose arrive, pas quand on réessaie */
    x = q.indexOf('carte:') === 0 ? P.cartes[q.slice(6)] : P.partage;
    x.manque = Math.max(0, x.manque - n); P.tout.manque = Math.max(0, P.tout.manque - n);
    if (Date.now() - file.dit > DELAIS.dit) { file.dit = Date.now(); dit('octets'); }
  }
  function avance() {
    var moi = file, stop, f = null, t0;
    clearTimeout(moi.minuteur);
    if (!moi.marche || moi.stop) return;
    if (!moi.voulues.length) { finit(''); return; }
    if (QC.enDepart() || Date.now() < moi.reprise) { planifie(Math.max(DELAIS.retour, moi.reprise - Date.now())); return; }
    if (horsLigne()) { if (moi.cause !== 'reseau') { moi.cause = 'reseau'; dit('etat'); } return; }              /* « online » la relancera */
    stop = moi.stop = new AbortController();
    moi.attend = Promise.all([QC._table(), QC._rayon()]).then(function (x) {
      t0 = x[0]; F.vue = decompose(x[0], x[1]);
      f = prochain(x[0], x[1]);
      if (!f) return null;
      if (moi.refus[f.url]) throw QC._erreur('autre', '');
      return assezDePlace(QC._du([f], x[1])).then(function (oui) {
        if (!oui) throw QC._erreur('place', '');
        if (stop.signal.aborted) throw QC._erreur('annule', '');
        moi.famille = QC._famille(f.chemin);
        return QC._contenu(f, stop.signal, octets, true);
      }).then(function () { return true; });
    }).then(function (encore) {
      if (moi !== file) return;
      moi.stop = null; moi.famille = null; moi.essais = 0; moi.cause = '';
      if (!encore) { QC._adopte(t0); finit(''); return; }
      return pese().then(function () { dit('fichier', f.chemin); avance(); });
    }).catch(function (e) {
      var k = e && e.code;
      if (moi !== file) return;
      moi.stop = null; moi.famille = null;
      pese().then(function () { dit('octets'); }, function () {});
      if (k === 'annule' || stop.signal.aborted) { if (moi.marche) planifie(0); return; }
      if (k === 'absent') { moi.absents[f.url] = true; planifie(0); return; }      /* annoncé, mais pas en ligne : on fait sans */
      if (k === 'place') { finit('place'); return; }
      if (k === 'autre') { if (!f || moi.refus[f.url]) { finit('autre'); return; } moi.refus[f.url] = true; planifie(0); return; }      /* la table vient d’être relue : si elle a changé, l’adresse aussi, et l’on repart */
      moi.essais++; moi.cause = 'reseau'; dit('etat');
      planifie(Math.min(DELAIS.auPlus, DELAIS.reessai * Math.pow(2, moi.essais - 1)));
    });
  }
  function finit(cause) {
    clearTimeout(file.minuteur);
    file.marche = false; file.cause = cause;
    if (!cause) file.voulues = [];
    dit(cause ? 'etat' : 'fini');
  }
  function coupe() { if (file.stop) file.stop.abort(); }
  function ecouteLeTelephone() {
    if (branche) return;
    branche = true;
    QC.surDepart = function (oui) {
      if (oui) { coupe(); return; }
      file.reprise = Date.now() + QC._DELAIS.suite;            /* le terrain se construit : on le laisse faire */
      if (file.marche && !file.stop) planifie(QC._DELAIS.suite);
    };
    if (!root.document || !root.addEventListener) return;
    root.addEventListener('online', function () { if (file.marche && !file.stop) { file.essais = 0; planifie(DELAIS.retour); } });
    root.document.addEventListener('visibilitychange', function () {
      var absent;
      if (root.document.hidden) { file.cache = Date.now(); return; }
      absent = file.cache ? Date.now() - file.cache : 0; file.cache = 0;
      if (!file.marche) return;
      if (absent > DELAIS.absence) { finit('retour'); coupe(); }
      else if (!file.stop) { file.essais = 0; planifie(DELAIS.retour); }
    });
  }

  /* ---------- ce que l’on peut lui demander ---------- */
  function veut(l) {
    file.voulues = l.filter(function (c, i) { return l.indexOf(c) === i; });
    if (!l.length || file.famille === null || file.famille.indexOf('carte:') === 0 && !enFile(file.famille.slice(6))) coupe();      /* ce qui arrive, ou allait partir, n’est plus demandé */
  }
  function va(plusTard) {                                      /* plusTard : une sortie se prépare, on lui laisse le temps de se construire */
    ecouteLeTelephone();
    file.refus = {}; file.absents = {}; file.essais = 0; file.reprise = plusTard ? Date.now() + QC._DELAIS.suite : 0; file.marche = file.voulues.length > 0; file.cause = '';
    dit('etat');
    if (!file.stop) avance();
  }
  function arrete(c) {
    veut(c ? file.voulues.filter(function (k) { return k !== c; }) : []);
    if (!file.voulues.length && file.marche) { file.marche = false; file.cause = ''; clearTimeout(file.minuteur); }
    dit('etat');
  }
  function retire(c) {
    var avant, garde;
    arrete(c);
    return Promise.resolve(file.stop && file.stop.signal.aborted ? file.attend : null).then(pese)      /* un morceau que l’on range finit d’abord */.then(function () {
      avant = rendrait(c); garde = autreCarte(c);
      return Promise.all([QC._table(), QC._gardee()]);
    }).then(function (tables) {
      return Promise.all(tables.filter(Boolean).reduce(function (l, t) {
        return l.concat(QC._liste(t, null, null, true).filter(function (f) { var q = QC._famille(f.chemin); return QC._fine(f.chemin) && (q === 'carte:' + c || !garde && q.indexOf('carte:') !== 0); }));
      }, []).map(QC._jette));
    }).then(pese).then(function () { dit('etat'); return avant; });
  }
  function oublie() { var a = file.attend, s = file.stop; clearTimeout(file.minuteur); file = neuve(); F.vue = null; if (s) s.abort(); return Promise.resolve(s ? a : null); }

  var F = GG.sim.quadFinesse = {
    vue: null, veut: veut, va: va, arrete: arrete, retire: retire, etat: etat, pese: pese, prendre: prendre, rendrait: rendrait, oublie: oublie,
    ecoute: function (fn) { oreilles.push(fn); return function () { oreilles = oreilles.filter(function (x) { return x !== fn; }); }; },
    _DELAIS: DELAIS
  };

  /* ================================================================
   * 2. LE MENU. o, prêté par js/games/quad.js (branche, à la fin) : V, D, CARTES, QUATRE, ICONES, esc, mo, ciel, lointains, morceau, profil, teinteDe, segments, enumere, leTerrain,
   *    son, info, enjeu, majPoids, enregistre, sansPlace. Chaque fonction rend une page en texte, ou '' ; V.prog.fin garde les vœux du joueur, carte par carte :
   *    1, il la veut ; 2, il l’a arrêtée ; 0, il n’en veut pas ; rien : il n’a rien dit. V.prog.vus : 'fin-oui' (pour ce terrain et les suivants), 'fin-non', 'fin-su' (il l’a trouvée seul)
   * ================================================================ */
  F.menu = function (o) {
    var V = o.V, D = o.D, mo = o.mo, SEANCE = 'gg-quad-fin', M;
    o.ICONES.fin = '<svg class="qd-ic qd-fin-i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5c.9 5.7 3.8 8.6 9.5 9.5-5.7.9-8.6 3.8-9.5 9.5-.9-5.7-3.8-8.6-9.5-9.5 5.7-.9 8.6-3.8 9.5-9.5z"/></svg>';
    function haute() { return V.prog.reglages.finesse === 'haute'; }
    function voeu(c) { return V.prog.fin[c]; }
    function possible() { return !!F.vue && !o.sansPlace(); }
    function active(c) { return enFile(c) && file.marche; }
    function reste(c) { return prendre(c); }                   /* en file comme avant de la prendre : ce qu’il reste à demander pour elle */
    function touche(txt, geste, c, cls) { return '<button type="button" class="btn' + (cls ? ' ' + cls : '') + '" data-a="fin-' + geste + '" data-v="' + c + '">' + txt + '</button>'; }
    function retirer(c) { return '<button type="button" class="qd-ote" data-a="fin-retirer" data-v="' + c + '" aria-label="Retirer la haute finesse, ' + o.CARTES[c].court + '">' + o.ICONES.croix + '</button>'; }
    function n(x) { return '<b data-n>' + mo(x) + '</b>'; }

    /* où en est une carte : [la phrase, la touche, la part arrivée (-1 : pas de jauge), quelque chose à retirer] */
    function ou(c) {
      var x = carte(c), r = reste(c), P = F.vue.partage, venu = x.manque < x.octets, t, total = x.octets + (r > x.manque || P.manque && file.voulues[0] === c ? P.octets : 0);
      if (active(c)) {
        t = file.voulues[0] !== c ? 'Ensuite\u00a0: ' + n(r) : file.cause === 'reseau' ? (horsLigne() ? 'Hors ligne' : 'Le réseau se fait attendre') + '\u00a0: encore ' + n(r) : 'Elle arrive\u00a0: encore ' + n(r);
        return [t, touche('Arrêter', 'arreter', c), file.voulues[0] === c ? 1 - r / Math.max(1, total) : -1, false];
      }
      if (x.la && !r) return [o.ICONES.coche + 'sur ce téléphone', '', -1, true];
      if (!x.base) return ['Prenez d’abord le terrain', '', -1, venu];
      if (horsLigne()) return ['Hors ligne\u00a0: il manque ' + n(r), '', -1, venu];
      if (x.la) return ['Encore ' + n(r) + ' pour les machines', touche('Compléter', 'prendre', c), -1, true];
      if (enFile(c) && file.cause === 'place') return ['Plus assez de place\u00a0: il faut ' + n(r), touche('Réessayer', 'prendre', c), -1, venu];
      if (enFile(c) && file.cause === 'autre') return ['Pas arrivée entière\u00a0: il reste ' + n(r), touche('Réessayer', 'prendre', c), -1, venu];
      if (venu) return ['Pas finie\u00a0: il reste ' + n(r), touche('Reprendre', 'prendre', c), -1, venu];
      return [n(r) + ' à télécharger', touche('Prendre', 'prendre', c), -1, false];
    }
    function jauge(part) { return part < 0 ? '' : '<div class="qd-jauge"><i data-n style="transform:scaleX(' + Math.max(0, Math.min(1, part)).toFixed(3) + ')"></i></div>'; }

    /* ---------- l’écran « Hors ligne » des réglages ---------- */
    function lignes() {
      var P = F.vue, l = Object.keys(o.CARTES).filter(function (c) { return P && P.cartes[c] && P.cartes[c].octets; });
      if (!l.length || o.sansPlace()) return '';
      if (!l.some(function (c) { var x = carte(c); return x.base || x.manque < x.octets; })) return '<h4>' + o.ICONES.fin + 'Haute finesse</h4><p>Sol, roche et machines plus nets. Elle se prend à part, une fois le terrain sur ce téléphone.</p>';
      return '<h4>' + o.ICONES.fin + 'Haute finesse</h4><p>Sol, roche et machines plus nets. Elle arrive pendant que vous jouez.</p><ul class="qd-fins">' + l.map(function (c) {
        var x = ou(c);
        return '<li class="' + (x[2] < 0 && !x[1] && x[3] ? 'ok' : '') + '"><span><b>' + o.CARTES[c].court + '</b><small>' + x[0] + '</small></span>' + x[1] + (x[3] ? retirer(c) : '') + jauge(x[2]) + '</li>' +
          (V.efface !== c ? '' : '<li class="qd-sur"><p>Retirer la haute finesse\u00a0? ' + mo(rendrait(c)) + ' rendus. Le terrain reste jouable.</p><div>' + touche('Retirer', 'retirer-oui', c, 'danger') + touche('Garder', 'retirer-non', c) + '</div></li>');
      }).join('') + '</ul>';
    }
    function stock() {
      var w = D.w, h, base, manque, fin = haute() && F.vue ? F.vue.tout.manque : 0, la = 0, poids = 0, commun;
      if (!w) return D.muet ? '<p>Il faut Internet pour connaître la place nécessaire.</p><button type="button" class="btn" data-a="peser">Réessayer</button>' : '<p>Calcul de la place…</p>';
      function ligne(dessin, nom, txt, ok) { return '<li class="' + (ok ? 'ok' : '') + '"><span class="qd-mini">' + dessin + '</span><b>' + nom + '</b><small>' + (ok ? o.ICONES.coche + 'sur ce téléphone' : txt) + '</small></li>'; }
      o.QUATRE.forEach(function (v) { var x = w.machines[v]; if (x && x.manquants) poids += x.manquants; else if (x && x.octets) la++; });
      commun = w.base + w.communs.manquants;
      h = '<div><ul>' + ligne('<svg class="qd-lointain" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" style="background:' + o.ciel(10) + '" aria-hidden="true">' + o.lointains('esterel', 10, null, 520) + '</svg>', 'Horizon et nature', mo(commun), !commun) + Object.keys(o.CARTES).map(function (c) {
        var x = w.cartes[c];
        return ligne(o.morceau(c, [60, 130, 520, 380]), o.CARTES[c].court, !x ? 'pas encore en ligne' : mo(x.manquants), x && !x.manquants);
      }).join('') + ligne(o.profil('sanglier', o.teinteDe('sanglier')), 'Machines', (la ? la + ' sur 4' : '') + (poids ? (la ? ', ' : '') + mo(poids) : la ? ', les autres arrivent' : 'pas encore en ligne'), la === 4) + '</ul>';
      base = w.base + w.reste; manque = base + fin;
      if (D.tout) h += jaugeTout();
      else h += !base ? '<p class="qd-ok">' + (o.sansPlace() ? 'Tout est prêt pour aujourd’hui. Ce téléphone ne peut pas le garder\u00a0: il faudra le reprendre la prochaine fois.' : 'Tout le jeu est là. Vous pouvez rouler partout, même sans réseau.') + '</p>' :
        o.sansPlace() ? '<p>Ce téléphone ne peut pas garder les terrains\u00a0: plus assez de place, ou navigation privée. On roule quand même, mais il faut les reprendre à chaque fois. Libérez un peu de place, puis rouvrez l’appli.</p>' : '';
      h += '</div><div>' + lignes();
      if (!D.tout && manque && !o.sansPlace() && !(file.marche && file.voulues.length === Object.keys(F.vue.cartes).length)) h += '<button type="button" class="btn big" data-a="tout">' + (base ? 'Tout garder hors ligne (' : 'Tout prendre en haute finesse (') + mo(manque) + ')</button>' + (base && fin ? '<p class="qd-petit">Dont ' + mo(fin) + ' de haute finesse, ensuite et en fond.</p>' : '');
      if (!w.vide) h += V.efface === '1' ? '<div class="qd-sur"><p>Effacer les terrains de ce téléphone' + (haute() ? ', haute finesse comprise' : '') + '\u00a0? Vos étoiles et vos chronos restent.</p><div><button type="button" class="btn danger" data-a="effacer-oui">Effacer</button><button type="button" class="btn" data-a="effacer-non">Garder</button></div></div>' : '<button type="button" class="btn link" data-a="effacer">Rendre la place prise par les terrains</button>';
      return h + (D.erreurTout ? '<p class="error qd-erreur">' + o.esc(D.erreurTout) + '</p>' : '') + '</div>';
    }
    function jaugeTout() { // tout garder : où l’on en est (majTout, dans js/games/quad.js, la fait avancer en place)
      return '<div class="qd-tout"><p>Téléchargement\u00a0: <b>' + mo(D.toutRecu) + '</b> sur ' + mo(D.toutTotal) + '</p><div class="qd-jauge"><i style="transform:scaleX(' + (D.toutTotal ? D.toutRecu / D.toutTotal : 0).toFixed(3) + ')"></i></div><button type="button" class="btn" data-a="tout-stop">Interrompre</button></div>';
    }
    function regle() {
      var P = F.vue, l = P ? Object.keys(P.cartes).filter(function (c) { return P.cartes[c].la; }).map(o.leTerrain) : [];
      return '<div class="qd-regle"><b>Finesse</b>' + o.segments('finesse', [['essentielle', 'Essentielle'], ['haute', 'Haute']], haute() ? 'haute' : 'essentielle') + '<p>' +
        (!haute() ? 'Légère à télécharger.' + (l.length ? ' La haute finesse reste sur ce téléphone, sans servir.' : ' «\u00a0Haute\u00a0» rend le sol, la roche et les machines plus nets.') :
          l.length ? 'Sol, roche et machines plus nets\u00a0: ' + o.enumere(l) + '.' : 'Sol, roche et machines plus nets. Prenez vos terrains un par un, plus bas, dans «\u00a0Hors ligne\u00a0».') + '</p></div>';
    }

    /* ---------- un terrain choisi : sa touche ---------- */
    function touchePour(c) {
      var x = possible() && carte(c), q;
      if (!x || !x.octets) return '';
      if (V.prog.vus['fin-non'] && !haute() && !active(c)) return '';
      if (!x.base) return n0(c) ? '<p>Puis ' + n(n0(c)) + ' de haute finesse, pendant que vous roulez.</p>' + touche('Sans', 'sans', c, 'link') : '';
      q = ou(c);
      if (x.la && !q[1] || horsLigne() && !active(c)) return '';
      if (x.manque === x.octets && !enFile(c)) return touche(o.ICONES.fin + '<span data-n>Haute finesse · ' + mo(reste(c)) + '</span>', 'prendre', c, 'qd-prend');
      return '<p><b>Haute finesse</b><br>' + q[0] + '</p>' + q[1] + jauge(q[2]);
    }
    function touches(c) { var h = touchePour(c); return '<div class="qd-fin" data-fin="' + c + '">' + h + '</div>'; }
    function signe(c) { var x = haute() && carte(c); return x && x.la ? '<i class="qd-hd" role="img" aria-label="en haute finesse">' + o.ICONES.fin + '</i>' : ''; }

    /* ---------- ce qui viendra de soi-même après un départ, et la question posée une fois ---------- */
    function n0(c, machines) { return apres(c, machines || o.enjeu()[1]); }
    function apres(c, machines) { // en octets, pour l’annoncer sous la grande touche
      var x = possible() && haute() && !horsLigne() && carte(c), v = voeu(c);
      if (!x || active(c) || v === 0 || v === 2 || v === undefined && !V.prog.vus['fin-oui'] || GG.sim.charge.connexionLente()) return 0;
      return x.manque + F.vue.commun.manque + QC.VEHICULES.reduce(function (s, m) { var y = F.vue.machines[m]; return s + (y.base || machines.indexOf(m) !== -1 ? y.manque : 0); }, 0);
    }
    function depart(c) { // un départ vient d’avoir tout ce qu’il lui faut : la haute finesse de ce terrain, si elle est voulue, suivra
      if (!haute()) return;
      F.pese().then(function () {
        if (!apres(c.carte, c.vehicules)) return;
        V.prog.fin[c.carte] = 1; o.enregistre();
        veut(file.voulues.concat(c.carte)); va(true);
      }).catch(function () {});
    }
    function question() {
      var p = V.prog, c = o.enjeu()[0], x = possible() && carte(c), h;
      if (!x || !x.octets) return '';
      h = file.voulues.filter(active)[0];
      if (h) return '<div class="qd-mot">' + touches(h) + '</div>';
      if (horsLigne() || !x.base || !D.w || D.w.base || !p.sorties || p.vus['fin-non'] || x.la) return '';
      if (p.vus['fin-oui'] || p.vus['fin-su']) return haute() && voeu(c) === 1 && x.manque ? '<div class="qd-mot">' + touches(c) + '</div>' : '';
      return '<div class="qd-mot"><p><b>' + o.CARTES[c].court + ' en haute finesse\u00a0?</b><br>Sol, roche et machines plus nets\u00a0: ' + mo(reste(c)) + ' à télécharger, une seule fois, pendant que vous jouez. Les autres terrains suivront, leur poids toujours dit d’avance.</p><div>' +
        touche('Oui, ' + mo(reste(c)), 'oui', c) + touche('Non merci', 'non', c, 'link') + '</div></div>';
    }

    /* ---------- les gestes ---------- */
    function prend(c) {
      V.quand = Date.now(); V.prog.reglages.finesse = 'haute'; V.prog.fin[c] = 1; V.prog.vus['fin-su'] = 1; delete V.prog.vus['fin-non']; o.enregistre();
      try { if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(function () {}); } catch (e) {}      /* que le téléphone ne fasse pas le ménage tout seul */
      veut((file.marche ? file.voulues : []).concat(c)); va();
    }
    function stoppe(c) { file.voulues.forEach(function (k) { if (!c || k === c) V.prog.fin[k] = 2; }); o.enregistre(); arrete(c); }
    M = {
      stock: stock, jauge: jaugeTout, regle: regle, touche: touches, signe: signe, question: question, apres: apres, depart: depart,
      gestes: {
        'fin-oui': function (c) { o.son('tap'); V.prog.vus['fin-oui'] = 1; V.finDite = true; prend(c); },
        'fin-non': function () { o.son('back'); V.quand = Date.now(); V.finDite = true; V.prog.vus['fin-non'] = 1; o.enregistre(); o.majPoids(); o.info('Toujours possible dans Réglages, «\u00a0Hors ligne\u00a0».'); },
        'fin-prendre': function (c) { o.son('tap'); prend(c); },
        'fin-arreter': function (c) { o.son('back'); V.quand = Date.now(); stoppe(c); },
        'fin-sans': function (c) { o.son('back'); V.quand = Date.now(); V.prog.fin[c] = 0; o.enregistre(); o.majPoids(); },
        'fin-retirer': function (c) { o.son('tap'); V.quand = Date.now(); V.efface = c; o.majPoids(); },
        'fin-retirer-non': function () { o.son('back'); V.quand = Date.now(); V.efface = ''; o.majPoids(); },
        'fin-retirer-oui': function (c) { o.son('tap'); V.quand = Date.now(); V.efface = ''; V.prog.fin[c] = 0; o.enregistre(); retire(c).then(function (x) { o.majPoids(); o.info('La place est rendue\u00a0: ' + mo(x) + '.'); }, function () { o.majPoids(); }); }
      },
      prudents: ['fin-oui', 'fin-non', 'fin-prendre', 'fin-arreter', 'fin-sans', 'fin-retirer', 'fin-retirer-oui', 'fin-retirer-non'],
      choisit: function () { if (!haute()) stoppe(); },        /* « Essentielle » : plus rien n’arrive ; ce qui est là reste, et se retire plus bas */
      reste: function () { return haute() && possible() ? F.vue.tout.manque : 0; },
      tout: function () { var l = Object.keys(F.vue.cartes); if (!M.reste()) return; l.forEach(function (c) { V.prog.fin[c] = 1; }); o.enregistre(); veut(file.voulues.concat(l)); va(); },
      vide: function () { V.prog.fin = {}; o.enregistre(); return oublie(); },
      /* un morceau de page à jour, en place : quand seuls les nombres ont bougé, on ne touche qu’à eux, et le doigt posé sur « Arrêter » ne perd pas son toucher */
      pose: function (e, h) {
        var t = document.createElement('div'), a, b;
        function os(x) { return x.replace(/(<[^>]*\sdata-n\b[^>]*?)(?:\sstyle="[^"]*")?>[^<]*/g, '$1>'); }
        t.innerHTML = h;
        if (t.innerHTML === e.innerHTML) return;
        a = e.querySelectorAll('[data-n]'); b = t.querySelectorAll('[data-n]');
        if (a.length && a.length === b.length && os(e.innerHTML) === os(t.innerHTML)) [].forEach.call(a, function (x, i) { x.textContent = b[i].textContent; x.style.cssText = b[i].style.cssText; });
        else e.innerHTML = h;
      },
      maj: function (r) { // la page est là : les touches des terrains et les signes, sans la redessiner
        [].forEach.call(r.querySelectorAll('.qd-fin[data-fin]'), function (e) { M.pose(e, touchePour(e.getAttribute('data-fin'))); });
        [].forEach.call(r.querySelectorAll('.qd-terrains [data-c="carte"]'), function (b) { var s = signe(b.getAttribute('data-v')), i = b.querySelector('.qd-hd'); if (!s && i) b.removeChild(i); else if (s && !i) b.insertAdjacentHTML('beforeend', s); });
      }
    };
    /* la page rechargée au milieu (une version neuve de l’appli, un téléphone à court de mémoire) : c’est la même séance, elle reprend seule. L’appli fermée puis rouverte : elle le propose */
    function retient() { try { if (file.marche) sessionStorage.setItem(SEANCE, JSON.stringify({ t: Date.now(), l: file.voulues })); else sessionStorage.removeItem(SEANCE); } catch (e) {} }
    F.ecoute(function (quoi) { if (quoi !== 'octets') retient(); else if (QC.enPiste()) return; o.majPoids(quoi === 'octets'); });
    try { var g = JSON.parse(sessionStorage.getItem(SEANCE)); if (g && Date.now() - g.t < DELAIS.absence && haute()) { veut(g.l.filter(function (c) { return o.CARTES[c] && voeu(c) === 1; })); va(); } } catch (e) {}
    pese().then(function () { o.majPoids(); }, function () {});
    return M;
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = F;
})(typeof self !== 'undefined' ? self : globalThis);
