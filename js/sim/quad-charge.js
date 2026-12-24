/*
 * GGgames — Crampons : le chargeur des terrains, des matières, de la nature et des véhicules (docs/JEU-QUAD.md, § 9).
 *
 *   GG.sim.quadCharge.poids(carte?, vehicules?, { hd }?) → Promise<{ octets, manquants, vide, reste, avant, communs, cartes, machines }>
 *        sans carte : tout le jeu ; avec une carte : ce qu’il faut pour y rouler (« reste » : ce qui manquera encore du jeu entier) ;
 *        dans tous les cas, le détail, où rien n’est compté deux fois : communs (matières, nature, pilote : ce qui sert à tous les terrains),
 *        cartes {id} et machines {id} (leurs seuls fichiers), chacun { octets (0 : pas encore en ligne), manquants, entame, avant }
 *        entame : une partie est déjà là. avant : une mise à jour attend, mais la version d’avant est entière sur le téléphone ; hors ligne,
 *        c’est elle qui sert, et rien ne manque
 *   GG.sim.quadCharge.jeu({ carte, vehicules:[ids], signal, progres(fait, total, texte), avant, suite, accord, hd }) → Promise<paquets>
 *        paquets = { json(chemin), tampon(chemin), image(chemin), blob(chemin) → Promise, a(chemin) → bool, table, carte }
 *        les chemins sont relatifs à data/quad/ ; tampon() rend une copie neuve à chaque appel ; blob() ne copie rien : pour les gros paquets, lus par morceaux
 *        avant : partir avec la version d’avant, si elle est entière, sans rien demander au réseau ; suite: false : ne rien prendre d’autre ensuite
 *        hd : la haute finesse (les « …-hd.bin », § 3.4), pour l’œil seulement. Sans ce mot, personne ici ne la compte ni ne la prend. Avec lui, elle vient
 *        après la base, et si elle ne peut pas venir on roule sans : « a(chemin) » dit ce qui est vraiment sur le téléphone
 *   GG.sim.quadCharge.suite({ force, accord, signal, progres(fait, total), hd }) → Promise<{ complet }>     tout le reste, au calme. Sans « force »,
 *        seulement si le joueur l’a accepté (accord), ou si le téléphone dit lui-même qu’il est sur une connexion sans compteur : Safari ne le dit
 *        jamais, et rien n’y part sans un oui. Jamais sur une connexion lente ou économe
 *   GG.sim.quadCharge.jeter({ carte, vehicules, chemin }) → Promise     le jeu ne sait pas lire un fichier pourtant entier : il s’en va (ou, sans
 *        chemin, tous ceux de ce départ), et sera repris la prochaine fois
 *   GG.sim.quadCharge.occupe() → bool          un terrain se télécharge : l’appli attend qu’il soit arrivé avant de se recharger pour changer de version
 *   GG.sim.quadCharge.plein() → bool           ce téléphone ne garde rien (plus de place, navigation privée) : on roule, mais il faudra tout reprendre
 *   GG.sim.quadCharge.effacer() → Promise      rend la place prise sur le téléphone
 *   GG.sim.quadCharge.mo(octets), .oublier() (bancs d’essai), .base (préfixe des adresses), .CACHE
 *
 * Le décor commun, Three.js et les scripts viennent de js/sim/charge.js ('quad') : ici, seulement data/quad/. Ce fichier est léger et
 * chargé avec l’appli : le menu annonce le poids d’un terrain avant de rien demander au réseau.
 *
 * LE CACHE. Tout vit dans « gggames-quad-1 », rempli ici, gardé par sw.js d’une version de l’appli à l’autre. La table des matières,
 * data/quad/quad.json, donne la taille de chaque fichier ; elle fait partie de l’adresse :
 *     data/quad/cartes/barnabe-relief.bin?v=1408233
 * Mettre une carte à jour : publier les fichiers et leur quad.json (outils/quad/table.py). Seuls ceux dont la taille a changé sont
 * repris ; pour tout reprendre, augmenter « version » dans quad.json (l’adresse devient ?v=1408233-2).
 *
 * CINQ RÈGLES
 *   1. D’abord ce que demande la carte choisie ; le reste vient ensuite, un fichier à la fois, sans gêner la partie, et jamais par surprise.
 *   2. Une coupure ne perd rien : chaque fichier arrivé est rangé aussitôt, on reprend au suivant. Vingt-cinq secondes sans un octet,
 *      et la connexion est tenue pour morte ; trois essais, de plus en plus espacés.
 *   3. Un fichier n’est bon que s’il a exactement la taille que dit la table, à l’arrivée comme à chaque relecture. Autre chose (la page d’un
 *      réseau d’hôtel, une version que le site n’a pas fini de publier) n’est jamais rangé : la table est relue, une fois, puis on le dit.
 *   4. On ne perd jamais un terrain que l’on avait : la table neuve ne remplace l’ancienne que lorsque tout ce qui se jouait hors ligne se
 *      joue encore avec elle. Les vieux fichiers partent alors.
 *   5. Un téléphone sans place (ou sans cache) joue quand même : les fichiers restent en mémoire le temps de la séance (pas la haute finesse, trop lourde).
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var CACHE = 'gggames-quad-1';
  var DOSSIER = 'data/quad/', TABLE = 'quad.json';
  var MARQUE = 'x-gg-charge';                                  /* le service worker laisse passer ces demandes : le rangement se fait ici */
  var VEHICULES = ['sanglier', 'grillon', 'sauterelle', 'tarasque'];
  var DELAIS = { silence: 25000, pause: 700, table: 15000, tableGardee: 2500, suite: 20000 };                    /* millisecondes */
  /* l’ordre d’arrivée, et ce que l’on en dit au joueur */
  var ETAPES = [[/^cartes\//, 'Le relief, mesuré au laser…'], [/^matieres\//, 'La roche, la terre et la boue…'], [/^nature\//, 'Les pierres et les arbres…'], [/^vehicules\//, 'Les machines…'], [/./, 'Les derniers détails…'], [null, 'La haute finesse…']];

  var memoire;
  function vierge() { memoire = { table: null, fraiche: false, lecture: null, blobs: {}, enCours: {}, plein: false, ferme: false, suite: null, stop: null, minuteur: 0 }; }
  vierge();

  /* ---------- erreurs lisibles ---------- */
  function erreur(code, texte) { var e = new Error(texte); e.code = code; return e; }
  function mo(octets) {                                        /* un million d’octets, comme le forfait et les réglages du téléphone */
    var v = octets / 1e6;
    return (v < 9.95 ? v.toFixed(1) : String(Math.round(v))).replace('.', ',') + '\u00a0Mo';
  }
  function horsLigne() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function erreurReseau(octets) {
    var poids = octets > 0 ? ' (' + mo(octets) + ')' : '';
    if (horsLigne()) return erreur('hors-ligne', 'Vous êtes hors ligne, et ce terrain' + poids + ' n’est pas encore sur ce téléphone. ' + (plein() ? 'Reconnectez-vous un instant.' : 'Il se télécharge une seule fois\u00a0: reconnectez-vous un instant.'));
    return erreur('reseau', 'Le téléchargement s’est interrompu. Vérifiez votre connexion et réessayez\u00a0: ce qui est déjà arrivé est gardé.');
  }
  function annule() { return erreur('annule', 'Téléchargement annulé.'); }
  function absent() { return erreur('absent', 'Ce terrain n’est pas encore en ligne. Réessayez un peu plus tard.'); }
  /* une réponse entière, mais pas la bonne : la table que l’on a lue ne vaut peut-être plus rien, elle sera relue */
  function autreChose(f, n) {
    memoire.table = null;
    if (typeof console !== 'undefined' && console.warn) console.warn('Crampons\u00a0: ' + f.chemin + ' pèse ' + n + ' octets, la table en annonce ' + f.octets + ' (outils/quad/table.py)');
    return erreur('autre', 'Ce n’est pas le terrain attendu\u00a0: le jeu se met peut-être à jour, ou ce réseau demande de s’identifier. Réessayez dans un moment.');
  }
  function verifieArret(signal) { if (signal && signal.aborted) throw annule(); }

  /* ---------- la table et les adresses ---------- */
  function adresse(u) {
    u = quadCharge.base + DOSSIER + u;
    try { return new URL(u, document.baseURI).href; } catch (e) { return u; }
  }
  function saine(t) {                                          /* une table douteuse ne sert à rien : mieux vaut le savoir tout de suite */
    if (!t || typeof t !== 'object' || !t.fichiers || typeof t.fichiers !== 'object' || !t.cartes || typeof t.cartes !== 'object') throw new Error('quad.json illisible');
    var r = { version: +t.version > 0 ? +t.version : 1, cartes: t.cartes, fichiers: {} };
    Object.keys(t.fichiers).forEach(function (c) { if (/^[\w][\w.\/-]*$/.test(c) && c.indexOf('..') === -1 && t.fichiers[c] > 0) r.fichiers[c] = Math.round(t.fichiers[c]); });
    return r;
  }
  function fine(chemin) { return /-hd\.bin$/.test(chemin); }     /* la haute finesse : facultative, et seulement pour qui la demande */
  function etape(chemin) { var i = 0; if (fine(chemin)) return ETAPES.length - 1; while (!ETAPES[i][0].test(chemin)) i++; return i; }
  function fichier(t, c) { return { chemin: c, octets: t.fichiers[c], url: adresse(c + '?v=' + t.fichiers[c] + (t.version > 1 ? '-' + t.version : '')) }; }
  /* à quoi sert un fichier : 'carte:barnabe', 'machine:grillon', ou '' s’il sert partout (matières, nature, pilote) */
  function famille(c) {
    var m = /^cartes\/([a-z0-9]+)-/.exec(c);
    if (m) return 'carte:' + m[1];
    m = /^vehicules\/([a-z0-9]+)[-.]/.exec(c);
    return m && VEHICULES.indexOf(m[1]) !== -1 ? 'machine:' + m[1] : '';
  }
  /* une machine dont le modèle n’est pas encore au catalogue roule sous la carrosserie du Sanglier : js/sim/quad-modeles.js fait de même */
  function carrosseries(t, vehicules) { return vehicules && vehicules.map(function (v) { return t.fichiers['vehicules/' + v + '.bin'] ? v : 'sanglier'; }); }
  /* tout, sauf les cartes et les véhicules que l’on n’a pas demandés, et la haute finesse sans « hd » ; le relief d’abord, les gros avant les petits */
  function liste(t, carte, vehicules, hd) {
    vehicules = carrosseries(t, vehicules);
    return Object.keys(t.fichiers).filter(function (c) {
      var q = famille(c).split(':');
      if (fine(c) && !hd) return false;
      return q[0] === 'carte' ? !carte || q[1] === carte : q[0] !== 'machine' || !vehicules || vehicules.indexOf(q[1]) !== -1;
    }).map(function (c) { return fichier(t, c); }).sort(function (a, b) { return etape(a.chemin) - etape(b.chemin) || b.octets - a.octets; });
  }
  function total(l) { return l.reduce(function (s, f) { return s + f.octets; }, 0); }
  function manque(l, deja) { return l.filter(function (f) { return !deja[f.url]; }); }
  function pareilles(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
  /* la version d’avant (v) suffit-elle, seule, à ce départ ? Pas si la neuve (t) apporte une carte ou une machine que l’ancienne ignore */
  function suffit(v, t, carte, vehicules, deja) {
    if (!v || pareilles(v, t)) return false;
    vehicules = carrosseries(t, vehicules);
    function connait(x, q) { return Object.keys(x.fichiers).some(function (c) { return famille(c) === q; }); }
    return (carte ? [carte] : Object.keys(t.cartes)).every(function (c) { return v.cartes[c] && connait(v, 'carte:' + c); }) &&
      (vehicules || VEHICULES).every(function (m) { return connait(v, 'machine:' + m) || !connait(t, 'machine:' + m); }) && !manque(liste(v, carte, vehicules), deja).length;
  }

  /* ---------- le cache ---------- */
  function avecCache() { return typeof caches !== 'undefined' && !!caches.open; }
  function ouvre() {                                           /* un cache qui refuse de s’ouvrir (navigation privée, réglages du navigateur) ne garde rien non plus : cela se dit, et se retente à chaque fois */
    if (!avecCache()) return Promise.resolve(null);
    return caches.open(CACHE).then(function (c) { memoire.ferme = false; return c; }, function () { memoire.ferme = true; return null; });
  }
  function rayon() {                                           /* les adresses déjà sur le téléphone, ou en mémoire */
    return ouvre().then(function (c) { return c ? c.keys() : []; }).catch(function () { return []; }).then(function (ks) {
      var o = {}, k;
      ks.forEach(function (q) { o[q.url] = true; });
      for (k in memoire.blobs) o[k] = true;
      return o;
    });
  }
  function ranger(url, blob) {
    return ouvre().then(function (c) {
      if (!c) return false;
      return c.put(url, new Response(blob, { headers: { 'content-type': blob.type || 'application/octet-stream', 'content-length': String(blob.size) } })).then(function () { return true; });
    }).catch(function () { memoire.plein = true; return false; });
  }
  function jette(url) { delete memoire.blobs[url]; return ouvre().then(function (c) { return c ? c.delete(url) : null; }).catch(function () {}); }

  /* ---------- un fichier, octet par octet ---------- */
  function type(u) { return /\.webp/.test(u) ? 'image/webp' : /\.json/.test(u) ? 'application/json' : 'application/octet-stream'; }
  function telecharge(f, signal, surOctets, douce) {
    return new Promise(function (oui, non) {
      var stop = typeof AbortController !== 'undefined' ? new AbortController() : null, recu = 0, morceaux = [], veille = null, fini = false;
      function finir(e, v) {
        if (fini) return;
        fini = true;
        clearTimeout(veille);
        if (signal) signal.removeEventListener('abort', arret);
        if (e) { surOctets(-recu, f); non(e); } else oui(v);
      }
      function arret() { if (stop) stop.abort(); finir(annule()); }
      function repousse() {
        clearTimeout(veille);
        veille = setTimeout(function () { if (stop) stop.abort(); finir(new Error('délai')); }, DELAIS.silence);
      }
      function compte(n) { recu += n; surOctets(n, f); }
      if (signal) {
        if (signal.aborted) { arret(); return; }
        signal.addEventListener('abort', arret);
      }
      repousse();
      var o = { cache: 'no-cache', headers: {}, credentials: 'same-origin' };                 /* le site confirme : une copie d’avant, gardée par le navigateur pendant une mise à jour, ne revient pas sans fin */
      o.headers[MARQUE] = '1';
      if (stop) o.signal = stop.signal;
      if (douce) o.priority = 'low';
      fetch(f.url, o).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var annonce = r.headers.get('content-encoding') ? 0 : (+r.headers.get('content-length') || 0);
        function complet(blob) {
          if (blob.size === f.octets) { finir(null, blob); return; }
          var e = annonce && blob.size !== annonce ? new Error('fichier incomplet') : autreChose(f, blob.size);
          e.sur = annonce > 0 && blob.size === annonce;        /* tout est venu, mais c’est autre chose : insister n’y changerait rien */
          throw e;
        }
        if (!r.body || !r.body.getReader) return r.blob().then(function (b) { if (fini) return; compte(b.size); complet(b); });
        var lecteur = r.body.getReader();
        function suivant() {
          return lecteur.read().then(function (m) {
            if (fini) return null;
            if (m.done) { complet(new Blob(morceaux, { type: type(f.url) })); return null; }
            morceaux.push(m.value);
            compte(m.value.length);
            repousse();
            return suivant();
          });
        }
        return suivant();
      }).catch(function (e) { finir(e); });
    });
  }
  function insiste(f, signal, surOctets, douce) {
    var essai = 0;
    function tente() {
      return telecharge(f, signal, surOctets, douce).catch(function (e) {
        if (e && (e.code === 'annule' || e.sur)) throw e;
        essai++;
        if (essai >= 3 || horsLigne()) throw e;
        return new Promise(function (r) { setTimeout(r, DELAIS.pause * essai * essai); }).then(function () { verifieArret(signal); return tente(); });
      });
    }
    return tente();
  }
  /* téléphone d’abord, réseau sinon ; deux demandes du même fichier n’en font qu’une, sauf si la première vient d’être annulée */
  function contenu(f, signal, surOctets, douce) {
    var e = memoire.enCours[f.url], moi;
    if (e && !(e.signal && e.signal.aborted)) return e.p;
    if (memoire.blobs[f.url]) return Promise.resolve(memoire.blobs[f.url]);
    moi = { signal: signal, p: ouvre().then(function (c) { return c ? c.match(f.url) : null; }).then(function (r) { return r ? r.blob() : null; }).catch(function () { return null; }).then(function (b) {
      if (b && b.size === f.octets) return b;
      return (b ? jette(f.url) : Promise.resolve()).then(function () {      /* rangé, mais abîmé : on le reprend */
        return insiste(f, signal, surOctets || function () {}, douce);
      }).then(function (n) {
        return ranger(f.url, n).then(function (range) { if (!range && !fine(f.chemin)) memoire.blobs[f.url] = n; return n; });
      });
    }) };
    memoire.enCours[f.url] = moi;
    function oublie() { if (memoire.enCours[f.url] === moi) delete memoire.enCours[f.url]; }
    moi.p.then(oublie, oublie);
    return moi.p;
  }
  /* plusieurs fichiers, n de front, dans l’ordre de la liste. Au premier qui échoue pour de bon, on n’en commence plus d’autre et la jauge ne
     bouge plus ; ceux qui étaient en route finissent sans bruit, et seront là à la prochaine demande. garde : on ne les prend que pour les garder,
     inutile de continuer sur un téléphone qui ne garde plus rien */
  function lot(l, n, signal, jauge, douce, garde) {
    var i = 0, files = [], k, rate = false;
    function octets(o, f) { if (!rate && !(signal && signal.aborted)) jauge.octets(o, f); }
    function un() {
      if (rate || i >= l.length || plein() && (garde || fine(l[i].chemin))) return Promise.resolve();      /* plus de place : la haute finesse ne serait pas gardée */
      try { verifieArret(signal); } catch (e) { return Promise.reject(e); }
      var f = l[i++];
      return contenu(f, signal, octets, douce).then(function () { if (!rate) jauge.fichier(f); return un(); }, function (e) { rate = true; throw e; });
    }
    for (k = 0; k < n; k++) files.push(un());
    return Promise.all(files);
  }
  function compteur(dit) {                                     /* les octets arrivés ; un fichier entier compte pour son poids, même venu par une autre demande */
    var vus = {}, c = { recu: 0,
      octets: function (n, f) { vus[f.url] = (vus[f.url] || 0) + n; c.recu += n; dit(); },
      fichier: function (f) { c.recu += f.octets - (vus[f.url] || 0); vus[f.url] = f.octets; dit(f); } };
    return c;
  }

  /* ---------- quad.json : réseau d’abord, avec un délai court quand on a de quoi rouler ---------- */
  function lis(r) { return r.json().then(saine); }
  function tableGardee() {
    return ouvre().then(function (c) { return c ? c.match(adresse(TABLE)) : null; }).then(function (r) { return r ? lis(r) : null; }).catch(function () { return null; });
  }
  function obtientTable() {                                    /* deux questions en même temps n’en font qu’une */
    var p;
    if (memoire.table) return Promise.resolve(memoire.table);
    if (memoire.lecture) return memoire.lecture;
    p = memoire.lecture = litTable();
    function fini() { if (memoire.lecture === p) memoire.lecture = null; }
    p.then(fini, fini);
    return p;
  }
  function litTable() {
    return tableGardee().then(function (gardee) {
      if (horsLigne()) { if (gardee) return gardee; throw erreurReseau(0); }
      var o = { cache: 'no-cache', headers: {} }, veille = null;
      o.headers[MARQUE] = '1';
      var reseau = fetch(adresse(TABLE), o).then(function (r) {
        if (r.status === 404) throw erreur('absent', 'Les terrains de Crampons ne sont pas encore en ligne. Réessayez un peu plus tard.');
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return lis(r);
      });
      var delai = new Promise(function (oui, non) { veille = setTimeout(function () { non(new Error('délai')); }, gardee ? DELAIS.tableGardee : DELAIS.table); });
      return Promise.race([reseau, delai]).then(function (t) { clearTimeout(veille); memoire.table = t; memoire.fraiche = true; return t; }, function (e) {
        clearTimeout(veille);
        if (gardee) { memoire.fraiche = false; return (memoire.table = gardee); }      /* réseau trop lent : on roule avec ce que l’on a, la mise à jour attendra la prochaine ouverture */
        throw e && e.code ? e : erreurReseau(0);
      });
    });
  }

  /* La table neuve ne sert hors ligne que si l’on n’y perd rien : ce qui se jouait avec l’ancienne (une carte, un véhicule) se joue avec elle.
     Quand on roule avec la table gardée, on ne touche à rien : une mise à jour à moitié venue doit pouvoir se finir. */
  function adopte(t) {
    if (!memoire.fraiche || plein()) return Promise.resolve(false);
    return Promise.all([tableGardee(), rayon()]).then(function (x) {
      var v = x[0], deja = x[1], perd = false;
      if (v) Object.keys(v.cartes).forEach(function (c) {
        if (t.cartes[c]) VEHICULES.forEach(function (q) { if (!manque(liste(v, c, [q]), deja).length && manque(liste(t, c, [q]), deja).length) perd = true; });
      });
      if (perd) return false;
      return ranger(adresse(TABLE), new Blob([JSON.stringify(t)], { type: 'application/json' })).then(function (ok) { return ok ? menage(t).then(function () { return true; }) : false; });
    });
  }
  function menage(t) {                                         /* les fichiers des versions d’avant s’en vont */
    var bons = {};
    liste(t, null, null, true).forEach(function (f) { bons[f.url] = true; });
    bons[adresse(TABLE)] = true;
    return ouvre().then(function (c) {
      return c ? c.keys().then(function (ks) { return Promise.all(ks.map(function (k) { return bons[k.url] ? null : c.delete(k); })); }) : null;
    }).catch(function () {});
  }

  /* ---------- peser ---------- */
  function poids(carte, vehicules, o) {
    var hd = !!(o && o.hd);
    return obtientTable().then(function (t) {
      if (carte && !t.cartes[carte]) throw absent();
      return Promise.all([tableGardee(), rayon()]).then(function (x) {
        var v = x[0] && !pareilles(x[0], t) ? x[0] : null, deja = x[1], seul = horsLigne(), tout = pese(liste(t, null, null, hd)), r = pese(liste(t, carte, vehicules, hd));
        function pese(l) { return { octets: total(l), manquants: total(manque(l, deja)) }; }
        function part(q) {                                     /* ce qui ne sert qu’à une carte, ou à une machine. Hors ligne, la version d’avant vaut la neuve si elle est entière */
          function a(f) { return famille(f.chemin) === q; }
          var p = pese(liste(t, null, null, hd).filter(a)), l = v && p.manquants ? liste(v, null, null, hd).filter(a) : [];
          p.entame = p.manquants > 0 && p.manquants < p.octets;
          p.avant = l.length > 0 && !manque(l, deja).length;
          if (seul && p.avant) p.manquants = 0;
          return p;
        }
        r.avant = r.manquants > 0 && suffit(v, t, carte, vehicules, deja);
        if (seul && r.avant) r.manquants = 0;
        r.vide = tout.manquants === tout.octets && !x[0]; r.reste = tout.manquants - r.manquants;
        r.communs = part(''); r.cartes = {}; r.machines = {};
        Object.keys(t.cartes).forEach(function (c) { r.cartes[c] = part('carte:' + c); });
        VEHICULES.forEach(function (m) { r.machines[m] = part('machine:' + m); });
        return r;
      });
    });
  }

  /* ---------- charger ---------- */
  var enRoute = 0;                                             /* chargements en cours ; tenir : l’appli attend leur fin avant de se recharger (js/sim/charge.js) */
  function compte(p) { function fini() { enRoute--; } var c = GG.sim.charge; enRoute++; p.then(fini, fini); return c && c.tenir ? c.tenir(p) : p; }
  function jeu(o) {
    o = o || {};
    var progres = o.progres || function () {}, signal = o.signal, carte = o.carte, vehicules = o.vehicules;
    function dit(fait, tout, texte) { try { progres(Math.max(0, Math.min(tout, fait)), tout, texte); } catch (e) {} }
    arreteSuite();                                             /* le joueur passe devant */
    dit(0, 0, 'On déplie la carte…');

    function avec(t, deja) {
      var l = liste(t, carte, vehicules), m = manque(l, deja), h = o.hd && !plein() && !horsLigne() ? manque(liste(t, carte, vehicules, true), deja).filter(function (f) { return fine(f.chemin); }) : [];
      var B = total(m), T = B + total(h), faits = {}, c = compteur(function (f) { if (f) faits[f.url] = true; dit(c.recu, T, texte()); });
      m = m.concat(h);
      function texte() { for (var i = 0; i < m.length; i++) if (!faits[m[i].url]) return ETAPES[etape(m[i].chemin)][1]; return 'On range…'; }
      if (!l.length) return Promise.reject(absent());
      if (B && horsLigne()) return Promise.reject(erreurReseau(B));
      dit(0, T, T ? texte() : 'Le terrain est là…');
      return lot(m.slice(0, m.length - h.length), 4, signal, c).then(function () {
        verifieArret(signal);
        if (!h.length) return null;
        return lot(h, 2, signal, c).catch(function () {});     /* la base est là : la haute finesse peut venir, ou manquer. Seul le joueur peut encore tout arrêter, juste après */
      }).then(function () {
        verifieArret(signal);
        dit(T, T, 'On range…');
        return adopte(t);
      }).then(function () { return livre(t); }, function (e) { throw e && e.code ? e : erreurReseau(B - c.recu); });
    }
    function livre(t) { return rayon().then(function (la) { return paquets(t, carte, la); }); }

    function essaie(encore) {
      return obtientTable().then(function (t) {
        verifieArret(signal);
        if (carte && !t.cartes[carte]) throw absent();
        return Promise.all([tableGardee(), rayon()]).then(function (x) {
          var secours = suffit(x[0], t, carte, vehicules, x[1]) ? x[0] : null;
          if (secours && o.avant) return livre(secours);
          return avec(t, x[1]).catch(function (e) {
            if (e.code === 'annule') throw e;
            /* autre chose que ce que dit la table : le site vient peut-être de changer. On la relit, et si elle a changé on repart avec, une seule fois */
            return (e.code === 'autre' && encore ? obtientTable().then(function (n) { return !pareilles(n, t); }, function () { return false; }) : Promise.resolve(false)).then(function (neuve) {
              if (neuve) return essaie(false);
              if (secours) return livre(secours);              /* la mise à jour n’a pas pu venir, l’ancienne version est entière : on roule avec */
              throw e;
            });
          });
        });
      });
    }
    return essaie(true).then(function (p) {
      if (o.suite !== false) memoire.minuteur = setTimeout(function () { compte(suite({ accord: o.accord })).catch(function () {}); }, DELAIS.suite);
      return p;
    });
  }

  /* tout le reste. Sans « force » : un fichier à la fois, en basse priorité, et seulement si l’on a le droit de prendre sans demander */
  function suite(o) {
    o = o || {};
    var c = GG.sim.charge;
    if (memoire.suite && !o.force) return memoire.suite;
    if (o.force) arreteSuite();
    if (!o.force && (horsLigne() || plein() || !c || !(o.accord ? !c.connexionLente() : c.connexionLibre()))) return Promise.resolve({ complet: false });
    var stop = typeof AbortController !== 'undefined' ? new AbortController() : null, signal = stop ? stop.signal : o.signal;
    if (stop && o.signal) { if (o.signal.aborted) stop.abort(); else o.signal.addEventListener('abort', function () { stop.abort(); }); }      /* arreteSuite() arrête aussi un « Tout garder » : le joueur passe devant */
    var p = obtientTable().then(function (t) {
      return rayon().then(function (deja) {
        var tout = liste(t, null, null, o.hd), l = manque(tout, deja), T = total(tout), n = compteur(function () { if (o.progres) o.progres(Math.min(n.recu, T), T); });
        if (l.length && horsLigne()) throw erreurReseau(total(l));
        n.recu = T - total(l);
        if (o.progres) o.progres(n.recu, T);
        return lot(l, o.force ? 3 : 1, signal, n, !o.force, true).then(function () { return adopte(t); }).then(function () {
          if (plein()) throw erreur('place', 'Ce téléphone ne peut pas tout garder\u00a0: plus assez de place, ou navigation privée.');
          return { complet: true };
        });
      });
    }).catch(function (e) { throw e && e.code ? e : erreurReseau(0); });
    function fini() { if (memoire.suite === p) { memoire.suite = null; memoire.stop = null; } }
    memoire.suite = p; memoire.stop = stop;
    p.then(fini, fini);
    return p;
  }
  function arreteSuite() {
    clearTimeout(memoire.minuteur);
    if (memoire.stop) memoire.stop.abort();
    memoire.suite = memoire.stop = null;
  }

  function plein() { return memoire.plein || memoire.ferme || !avecCache(); }
  function jeter(o) {
    o = o || {};
    return Promise.all([obtientTable(), tableGardee()]).then(function (x) {
      return Promise.all(x.filter(Boolean).reduce(function (l, t) {
        return l.concat(!o.chemin ? liste(t, o.carte, o.vehicules, true) : t.fichiers[o.chemin] ? [fichier(t, o.chemin)] : []);
      }, []).map(function (f) { return jette(f.url); }));
    }).then(function () {}, function () {});
  }
  function effacer() {
    arreteSuite();
    vierge();
    return avecCache() ? caches.delete(CACHE).catch(function () { return false; }) : Promise.resolve(false);
  }

  /* ---------- ce que le jeu reçoit ---------- */
  function paquets(t, carte, la) {                             /* la : ce qui était sur le téléphone au départ. La haute finesse qui n’y est pas ne se télécharge pas en route */
    function a(chemin) { return !!t.fichiers[chemin] && (!fine(chemin) || !!la[fichier(t, chemin).url]); }
    function prend(chemin) {
      if (!a(chemin)) return Promise.reject(erreur('absent', 'Fichier absent du jeu\u00a0: ' + chemin));
      return contenu(fichier(t, chemin)).then(null, function (e) { throw e && e.code ? e : erreurReseau(t.fichiers[chemin]); });
    }
    function lisible(chemin, p) {                              /* un fichier abîmé sur le téléphone est jeté : la prochaine fois, il sera repris */
      return p.then(null, function (e) {
        if (e && e.code) throw e;
        return jette(fichier(t, chemin).url).then(function () { var x = erreur('abime', 'Un fichier du terrain est abîmé. Réessayez\u00a0: il sera repris.'); x.chemin = chemin; throw x; });
      });
    }
    return {
      table: t, carte: carte || null,
      a: a,
      json: function (chemin) { return lisible(chemin, prend(chemin).then(function (b) { return new Response(b).text(); }).then(function (x) { return JSON.parse(x); })); },
      tampon: function (chemin) { return prend(chemin).then(function (b) { return b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer(); }); },
      image: function (chemin) { return lisible(chemin, prend(chemin).then(bitmap)); },
      blob: prend
    };
  }
  function bitmap(b) {                                         /* telle quelle : première ligne en haut, ni prémultipliée, ni convertie */
    if (typeof createImageBitmap !== 'function') return parBalise(b);
    return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(function () { return createImageBitmap(b); }).catch(function () { return parBalise(b); });
  }
  function parBalise(b) {
    return new Promise(function (oui, non) {
      if (typeof Image === 'undefined') { non(new Error('image')); return; }
      var i = new Image(), u = URL.createObjectURL(b);
      i.onload = function () { URL.revokeObjectURL(u); oui(i); };
      i.onerror = function () { URL.revokeObjectURL(u); non(new Error('image')); };
      i.src = u;
    });
  }

  var quadCharge = {
    base: '', CACHE: CACHE, VEHICULES: VEHICULES,
    poids: poids, jeu: function (o) { return compte(jeu(o)); }, suite: function (o) { return compte(suite(o)); }, jeter: jeter, effacer: effacer,
    plein: plein, occupe: function () { return enRoute > 0; }, mo: mo,
    oublier: function () { arreteSuite(); vierge(); },
    _DELAIS: DELAIS, _liste: liste, _saine: saine, _manque: manque, _total: total, _enRoute: function () { return Object.keys(memoire.enCours).length; }
  };
  GG.sim.quadCharge = quadCharge;
  if (typeof module !== 'undefined' && module.exports) module.exports = quadCharge;
})(typeof self !== 'undefined' ? self : globalThis);
