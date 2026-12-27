/*
 * GGgames — jeux 3D : le chargeur (docs/JEUX-3D.md, § 4.1).
 *
 *   GG.sim.charge.jeu('avion', {progres, signal, avant, loin}) → Promise<donnees>
 *       progres(part 0..1, texte, {octets, total})   octets : téléchargés / à télécharger
 *       avant : partir avec la version d'avant, si elle est entière, sans rien prendre de la neuve
 *       loin : ce vol d'Europe reste loin de la Côte d'Azur, on n'attend pas ses photos (5,5 Mo). S'il y va quand même, image() les demande une par une
 *       donnees = { monde, relief, rivage, vegetation, batiments, routes, loin,
 *                   image(chemin) → Promise<ImageBitmap | HTMLImageElement>, absents: [scripts manquants],
 *                   cockpit(fichier, 'bin'|'image') → Promise   à passer tel quel à GG.sim.cockpit.creer (option donnees) }
 *   GG.sim.charge.poids('avion', {loin}) → Promise<{octets, manquants, postes (part des postes de pilotage dans « manquants »),
 *                                           vide (rien du décor n'est là), avant (une version neuve est en ligne, celle d'avant est là, entière), hd, hdManquants}>
 *   GG.sim.charge.pret('avion')  → Promise<bool>   tout ce qu'il faut pour partir sans réseau est-il sur le téléphone ?
 *   GG.sim.charge.garder('voiture', {progres(octets), signal}) → Promise   range tout l'obligatoire sur le téléphone, sans rien ouvrir
 *   GG.sim.charge.tenir(promesse, fond) → promesse   un téléchargement mené ailleurs (Corniche) : occupe() le compte jusqu'à sa fin, et l'écran
 *                                              reste allumé jusque-là ; fond : personne ne l'attend, le téléphone peut s'éteindre
 *   GG.sim.charge.eclaire(nom, oui)            l'écran allumé hors d'une partie, pour une autre raison (le salon de Crampons)
 *   GG.sim.charge.hd({progres, signal, force}) → Promise<{octets, total, complet}>
 *   GG.sim.charge.hdAuto(ms, accord)   garde les tuiles fines, au calme ; sans l'accord du joueur, seulement si le téléphone
 *                                dit lui-même qu'il est sur une bonne connexion sans compteur (Safari ne le dit jamais)
 *   GG.sim.charge.ceder(f)       rend la main à la page, puis f : entre deux tranches d'un long calcul de chargement
 *   GG.sim.charge.messageDe(erreur) → ce que l'on en dit au joueur (menus des jeux 3D)
 *   GG.sim.charge.script(url), .oublier(), .base (préfixe des adresses, pour les bancs d'essai)
 *   GG.sim.retour(), GG.sim.surRetour(fn) → fonction qui retire l'écouteur (bouton retour d'Android)
 *
 * LE CACHE. Le décor (data/cote-azur/) et Three.js vivent dans leur propre cache,
 * « gggames-3d-1 », rempli ici et jamais effacé par une mise à jour de l'appli.
 * Chaque fichier y est rangé sous une adresse qui porte sa version :
 *     data/cote-azur/sol/0_0.webp?v=<monde.version>-<taille en octets>
 *
 * METTRE LE DÉCOR À JOUR — la règle, simple :
 *   1. refabriquer les fichiers (outils/cote-azur/) : monde.json note leur taille ;
 *   2. un fichier dont la taille a changé est retéléchargé tout seul (et lui seul) ;
 *   3. si un fichier change SANS changer de taille, ou pour tout forcer :
 *      augmenter « version » dans monde.json ;
 *   4. nouvelle version de Three.js : changer TROIS.v ci-dessous ;
 *   5. ne changer le nom du cache (ici et dans sw.js) que si sa FORME change.
 *
 * LES POSTES DE PILOTAGE (data/cockpits/) vivent dans le même cache, sous
 *     data/cockpits/ligne.bin?v=<taille en octets>
 * d'après data/cockpits/poids.json, écrit par outils/cockpits. Ils arrivent avec le
 * premier téléchargement, mais ne bloquent jamais un vol : un fichier qui manque est
 * redemandé la fois d'après, et l'avion garde son poste dessiné par programme.
 * L'ancien décor reste en place (et jouable hors ligne) tant que le nouveau ne sert pas,
 * sans réseau, tout ce qu'il servait aux trois jeux (remplace()).
 *
 * L'EUROPE (data/europe/) ne passe pas par ici : js/sim/europe.js a son chargeur et son
 * cache, « gggames-europe-1 ». Ce fichier ne charge que ses scripts, avec ceux de l'avion ;
 * il en manque un ? On vole quand même au-dessus de la Côte d'Azur.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var CACHE = 'gggames-3d-1';
  var DECOR = 'data/cote-azur/';
  var POSTES = 'data/cockpits/';
  var TROIS = { url: 'vendor/three.min.js', v: 'r159', octets: 668024 };
  var MARQUE = 'x-gg-charge'; // le service worker laisse passer ces demandes : le rangement se fait ici
  var PAQUETS = ['relief', 'rivage', 'vegetation', 'batiments', 'routes', 'loin'];
  var NOMS = { relief: 'le relief', rivage: 'le rivage', vegetation: 'les forêts', batiments: 'les villes',
    routes: 'les routes', loin: 'l’horizon' };
  var SCRIPTS = {
    // « outils » d'abord, « avion-jeu » en dernier ; un nom ajouté ici va aussi dans GLOBAL (plus bas) et dans LEGERS (sw.js)
    avion: ['outils', 'inclinaison', 'ecran', 'commandes', 'messages', 'europe', 'europe-sol', 'monde', 'decor', 'decor-aeroports', 'decor-quartiers', 'sons', 'avion-vol', 'avion-systemes', 'avion-meteo', 'avion-pilote',
      'navigation', 'carte', 'avion-urgences', 'avion-modeles', 'cockpit-cadrans', 'cockpit-amphibie', 'cockpit', 'avion-console', 'avion-ralenti', 'avion-jeu'],
    voiture: ['outils', 'voiture-charge', 'inclinaison', 'ecran', 'commandes', 'messages', 'monde', 'decor', 'sons', 'cockpit-cadrans', 'cockpit', 'avion-meteo', 'voiture-route', 'voiture-conduite',
      'voiture-trafic', 'voiture-matieres', 'voiture-paysage', 'voiture-rue', 'voiture-modeles', 'voiture-missions', 'voiture-jeu'],
    // Crampons : ses terrains et ses véhicules viennent par quad-charge.js, chargé avec l'appli
    quad: ['outils', 'inclinaison', 'quad-relief', 'quad-images', 'quad-sol', 'quad-physique', 'ecran', 'commandes', 'messages', 'monde', 'decor', 'sons', 'quad-fenetre', 'quad-ponts', 'quad-maisons', 'quad-ciel', 'quad-photo', 'quad-decor',
      'quad-effets', 'quad-nature', 'quad-modeles', 'quad-missions', 'quad-carte', 'quad-sons', 'quad-ensemble', 'quad-jeu']
  };
  function sansPostes(id) { return id === 'voiture' || id === 'quad'; } // les postes de pilotage ne servent qu'à l'avion
  // ce qu'un jeu n'attend pas ; cela vient plus tard, avec les tuiles fines ou au premier vol d'ici.
  // La voiture : les photos à plus de 18 km de sa zone. « loin », un vol d'Europe qui ne passe pas par ici : toutes les photos de la Côte d'Azur.
  // Crampons, lui, ne montre pas les pistes d'aérodrome
  var PLUS_TARD = { voiture: /^(aero\/|sol\/[01]_)/, loin: /^(aero\/|sol\/\d|loin\.webp)/, quad: /^aero\// };

  var memoire = { monde: null, postes: null, donnees: {}, scripts: {}, enCours: {}, plein: false, sourd: false, reprises: {}, rendus: {} };

  /* ---------- erreurs lisibles ---------- */
  function erreur(code, texte) {
    var e = new Error(texte);
    e.code = code;
    return e;
  }
  function mo(octets) { // un million d'octets, comme les réglages du téléphone et le forfait les comptent
    var v = octets / 1e6;
    return (v < 9.95 ? v.toFixed(1) : String(Math.round(v))).replace('.', ',') + '\u00a0Mo';
  }
  function horsLigne() {
    return typeof navigator !== 'undefined' && navigator.onLine === false;
  }
  function erreurReseau(octets, loin) {
    var poids = octets ? ' (' + mo(octets) + ')' : '';
    if (horsLigne() && loin) {
      return erreur('hors-ligne', 'Vous êtes hors ligne, et le simulateur' + poids + ' n’est pas encore entier sur ce téléphone. Il se télécharge une seule fois\u00a0: reconnectez-vous un instant.');
    }
    if (horsLigne()) {
      return erreur('hors-ligne', 'Vous êtes hors ligne, et le décor' + poids + ' n’est pas encore sur ce téléphone. ' +
        'Il se télécharge une seule fois\u00a0: reconnectez-vous un instant, et vous pourrez ensuite voler partout, même sans réseau.');
    }
    return erreur('reseau', 'Le téléchargement ' + (loin ? '' : 'du décor ') + 's’est interrompu. Vérifiez votre connexion et réessayez\u00a0: ' +
      'ce qui est déjà arrivé est gardé.');
  }
  function verifieArret(signal) {
    if (signal && signal.aborted) throw erreur('annule', 'Téléchargement annulé.');
  }

  /* ---------- adresses ---------- */
  function adresse(u) {
    u = charge.base + u;
    try { return new URL(u, document.baseURI).href; } catch (e) { return u; }
  }
  function versionne(monde, chemin) {
    return adresse(DECOR + chemin + '?v=' + (monde.version || 1) + '-' + monde.fichiers[chemin]);
  }
  function estHd(chemin) { return chemin.indexOf('sol/hd/') === 0; }
  /* la liste des fichiers : obligatoires (hd = false) ou tuiles fines (hd = true) */
  function liste(monde, hd) {
    var l = [];
    if (!hd) l.push({ chemin: '', url: adresse(TROIS.url + '?v=' + TROIS.v), octets: TROIS.octets });
    Object.keys(monde.fichiers).forEach(function (c) {
      if (estHd(c) === !!hd) l.push({ chemin: c, url: versionne(monde, c), octets: monde.fichiers[c] });
    });
    return l;
  }
  /* l'obligatoire d'un jeu ; là où l'avion a déjà volé, la voiture prend tout, elle aussi : sinon une mise à jour lui retirerait ses photos. Avec du
     réseau seulement : un téléchargement de l'avion arrêté en route ne doit pas empêcher la voiture, qui a tout ce qu'elle montre, de partir sans lui */
  function requis(monde, id, deja, loin) {
    var l = liste(monde, false), re = PLUS_TARD[loin ? 'loin' : id];
    if (!re || !loin && !horsLigne() && !memoire.sourd && Object.keys(deja || {}).some(function (u) { return u.indexOf(DECOR + 'aero/') !== -1; })) return l;
    return l.filter(function (f) { return !re.test(f.chemin); });
  }
  function total(l) { return l.reduce(function (s, f) { return s + f.octets; }, 0); }
  /* la version gardée, quand une autre est en ligne : ce jeu y a-t-il tout ce qu'il montre ? Si oui, elle peut servir encore */
  function encore(vieux, monde, id, deja, loin) {
    return !!vieux && JSON.stringify(vieux) !== JSON.stringify(monde) && !manque(requis(vieux, id, null, loin), deja).length;
  }

  /* ---------- cache ---------- */
  function avecCache() { return typeof caches !== 'undefined' && !!caches.open; }
  function ouvreCache() {
    if (!avecCache()) return Promise.resolve(null);
    return caches.open(CACHE).catch(function () { return null; });
  }
  function rayon() { // adresses déjà rangées
    return ouvreCache().then(function (c) { return c ? c.keys() : []; }).then(function (ks) {
      var o = {};
      ks.forEach(function (k) { o[k.url] = true; });
      return o;
    }).catch(function () { return {}; });
  }
  function ranger(url, blob, tantPis) { // tantPis : rien ne manque si cela ne tient pas, le téléphone n'est pas dit plein
    return ouvreCache().then(function (c) {
      if (!c) throw new Error('réserve refusée');
      return c.put(url, new Response(blob, { headers: {
        'content-type': blob.type || 'application/octet-stream', 'content-length': String(blob.size)
      } })).then(function () { return true; });
    }).catch(function () { if (!tantPis) memoire.plein = true; return false; }); // plus de place : on joue quand même
  }
  /* une fois le nouveau décor complet : on oublie les fichiers des versions d'avant */
  function menage(monde) {
    var bons = {};
    liste(monde, false).concat(liste(monde, true)).forEach(function (f) { bons[f.url] = true; });
    bons[adresse(DECOR + 'monde.json')] = true;
    listePostes(memoire.postes || {}).forEach(function (f) { bons[f.url] = true; });
    var postes = adresse(POSTES), table = adresse(POSTES + 'poids.json');
    return ouvreCache().then(function (c) {
      if (!c) return null;
      return c.keys().then(function (ks) {
        return Promise.all(ks.map(function (k) { return bons[k.url] || k.url === table || (!memoire.postes && k.url.indexOf(postes) === 0) ? null : c.delete(k); }));
      });
    }).catch(function () {});
  }

  /* ---------- téléchargement d'un fichier, octet par octet ---------- */
  function type(u) {
    return /\.webp/.test(u) ? 'image/webp' : /\.js(\?|$)/.test(u) ? 'text/javascript' : /\.json/.test(u) ? 'application/json' : 'application/octet-stream';
  }
  var DELAIS = { silence: 25000, plus: 8000 }; // plus rien depuis tant de temps : la connexion est morte ; pour un fichier dont on peut se passer, on n'attend pas si longtemps
  function telecharge(f, signal, surOctets, douce, plus) {
    return new Promise(function (oui, non) {
      var stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var recu = 0, morceaux = [], veille = null, fini = false;
      function finir(e, v) {
        if (fini) return;
        fini = true;
        clearTimeout(veille);
        if (signal) signal.removeEventListener('abort', arret);
        if (e) { surOctets(-recu); non(e); } else oui(v);
      }
      function arret() { if (stop) stop.abort(); finir(erreur('annule', 'Téléchargement annulé.')); }
      function repousse() {
        clearTimeout(veille);
        veille = setTimeout(function () { if (stop) stop.abort(); finir(new Error('délai')); }, plus ? DELAIS.plus : DELAIS.silence);
      }
      if (signal) {
        if (signal.aborted) { arret(); return; }
        signal.addEventListener('abort', arret);
      }
      repousse();
      var o = { headers: {}, credentials: 'same-origin' };
      o.headers[MARQUE] = '1';
      if (stop) o.signal = stop.signal;
      if (douce) o.priority = 'low';
      fetch(f.url, o).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var annonce = r.headers.get('content-encoding') ? 0 : (+r.headers.get('content-length') || 0);
        function complet(blob) {
          if (blob.size !== f.octets && blob.size !== annonce) throw new Error('fichier incomplet');
          finir(null, blob);
        }
        if (!r.body || !r.body.getReader) {
          return r.blob().then(function (b) { recu = b.size; surOctets(recu); complet(b); });
        }
        var lecteur = r.body.getReader();
        function suite() {
          return lecteur.read().then(function (m) {
            if (fini) return null;
            if (m.done) { complet(new Blob(morceaux, { type: type(f.url) })); return null; }
            morceaux.push(m.value);
            recu += m.value.length;
            surOctets(m.value.length);
            repousse();
            return suite();
          });
        }
        return suite();
      }).catch(function (e) { finir(e); });
    });
  }
  /* trois essais, de plus en plus espacés ; un seul pour ce dont on peut se passer */
  function insiste(f, signal, surOctets, douce, plus) {
    var essai = 0;
    function tente() {
      return telecharge(f, signal, surOctets, douce, plus).catch(function (e) {
        if (e && e.code === 'annule') throw e;
        essai++;
        if (plus || essai >= 3 || horsLigne()) throw e;
        return new Promise(function (r) { setTimeout(r, 700 * essai * essai); }).then(function () {
          verifieArret(signal);
          return tente();
        });
      });
    }
    return tente();
  }
  /* le contenu d'un fichier : téléphone d'abord, réseau sinon (et on le garde). Un fichier rangé abîmé n'a plus sa taille, ou ne vient plus du tout : un neuf
     prend sa place, si le réseau peut le rendre ; sinon il sert tel quel, et chacun s'en arrange */
  function contenu(f, signal, surOctets, douce, plus) {
    if (memoire.enCours[f.url]) return memoire.enCours[f.url];
    function neuf(dit) {
      return insiste(f, signal, dit || function () {}, douce, plus).then(function (b) {
        memoire.rendus[f.url] = b.size; // le site a pu changer depuis que l'on a lu sa table : c'est la taille qu'il lui donne aujourd'hui
        return ranger(f.url, b).then(function () { return b; });
      });
    }
    var p = ouvreCache().then(function (c) { return c ? c.match(f.url) : null; }).then(function (r) {
      if (!r) return neuf(surOctets);
      return r.blob().catch(function () { return new Blob([]); }).then(function (b) {
        if (b.size === f.octets || b.size === memoire.rendus[f.url]) return b;
        return (memoire.sourd ? Promise.resolve(false) : repond()).then(function (oui) { return oui ? neuf() : b; }).then(null, function (e) { if (e && e.code === 'annule') throw e; return b; });
      });
    });
    memoire.enCours[f.url] = p;
    function oublie() { delete memoire.enCours[f.url]; }
    p.then(oublie, oublie);
    return p;
  }
  /* plusieurs fichiers à la fois, `n` de front */
  function lot(fichiers, n, signal, surOctets, douce, garde) {
    var i = 0, res = {}, las = false;
    function un() {
      if (i >= fichiers.length) return Promise.resolve();
      var f = fichiers[i++];
      try { verifieArret(signal); } catch (e) { return Promise.reject(e); }
      if (f.plus && las) return un();
      return contenu(f, signal, surOctets, douce, f.plus).then(null, function (e) {
        if (e && e.code === 'annule') throw e;
        if (f.plus) { las = true; return null; } // ce jeu ne le montre pas : on part sans, et sans redemander les autres
        if (f.facultatif) return null; // un poste de pilotage : on volera sans
        throw e;
      }).then(function (b) {
        if (b && garde && garde(f)) res[f.chemin] = b;
        return un();
      });
    }
    var files = [];
    for (var k = 0; k < n; k++) files.push(un());
    return Promise.all(files).then(function () { return res; });
  }

  /* ---------- monde.json : la table des matières du décor ---------- */
  function lisMonde(r) {
    return r.json().then(function (m) {
      if (!m || !m.fichiers) throw new Error('monde.json illisible');
      return m;
    });
  }
  function mondeGarde() {
    return ouvreCache().then(function (c) { return c ? c.match(adresse(DECOR + 'monde.json')) : null; })
      .then(function (r) { return r ? lisMonde(r) : null; }).catch(function () { return null; });
  }
  /* réseau d'abord (délai court si l'on a déjà de quoi voler), téléphone sinon */
  function obtientMonde() {
    if (memoire.monde) return Promise.resolve(memoire.monde);
    return mondeGarde().then(function (garde) {
      if (horsLigne()) {
        if (garde) return garde;
        throw erreurReseau(0);
      }
      var o = { cache: 'no-cache', headers: {} };
      o.headers[MARQUE] = '1';
      var reseau = fetch(adresse(DECOR + 'monde.json'), o).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return lisMonde(r);
      });
      var delai = new Promise(function (oui, non) { setTimeout(function () { non(new Error('délai')); }, garde ? 2500 : 15000); });
      return Promise.race([reseau, delai]).then(function (m) { memoire.sourd = false; return memoire.monde = memoire.monde || m; }, function () { // deux demandes se sont croisées : la même table pour tous
        if (memoire.monde) return memoire.monde; // l'autre a eu sa réponse : le réseau n'est pas sourd
        memoire.sourd = true;
        if (garde) return garde;
        throw erreurReseau(0);
      });
    });
  }
  /* Le réseau répond-il vraiment ? À demander avant de jeter un fichier illisible : illisible une fois n'est pas perdu (la mémoire a pu manquer un instant), et sans réseau
     rien ne viendrait le remplacer. « En ligne » ne veut pas dire que quelque chose passe, une page de connexion d'hôtel n'est pas une réponse, et lent ne veut pas dire coupé. table : ce que l'on demande, monde.json d'ordinaire */
  var questions = {};
  function repond(table) {
    var u = table || adresse(DECOR + 'monde.json'), o = { cache: 'no-cache', headers: {} }, veille = null;
    if (horsLigne()) return Promise.resolve(false);
    if (questions[u]) return questions[u];
    o.headers[MARQUE] = '1';
    return (questions[u] = Promise.race([fetch(u, o).then(function (r) { return r.ok && !/html/i.test(r.headers && r.headers.get && r.headers.get('content-type') || ''); }), new Promise(function (oui) { veille = setTimeout(function () { oui(false); }, 8000); })])
      .catch(function () { return false; }).then(function (oui) { clearTimeout(veille); delete questions[u]; return oui; }));
  }
  /* poids.json : la table des postes de pilotage. Jamais bloquante : sans elle, une table vide */
  function obtientPostes() {
    if (memoire.postes) return Promise.resolve(memoire.postes);
    var url = adresse(POSTES + 'poids.json');
    function lis(r) { return r.json().then(function (t) { return t && typeof t === 'object' ? t : {}; }); }
    var garde = ouvreCache().then(function (c) { return c ? c.match(url) : null; }).then(function (r) { return r ? lis(r) : null; }).catch(function () { return null; });
    return garde.then(function (vieux) {
      if (horsLigne()) return vieux || {};
      var o = { cache: 'no-cache', headers: {} };
      o.headers[MARQUE] = '1';
      var reseau = fetch(url, o).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return lis(r); });
      var delai = new Promise(function (oui, non) { setTimeout(function () { non(new Error('délai')); }, vieux ? 2500 : 8000); });
      return Promise.race([reseau, delai]).then(function (t) {
        memoire.postes = t;
        ranger(url, new Blob([JSON.stringify(t)], { type: 'application/json' }));
        return t;
      }, function () { return vieux || {}; });
    });
  }
  function listePostes(table) {
    return Object.keys(table).filter(function (f) { return table[f] > 0; }).map(function (f) {
      return { chemin: 'cockpits/' + f, url: adresse(POSTES + f + '?v=' + table[f]), octets: table[f], facultatif: true };
    });
  }
  /* un fichier de poste, pour GG.sim.cockpit */
  function cockpit(fichier, genre) {
    return obtientPostes().then(function (t) {
      var f = listePostes(t).filter(function (x) { return x.chemin === 'cockpits/' + fichier; })[0];
      if (!f) throw erreur('absent', 'Poste de pilotage absent\u00a0: ' + fichier);
      return contenu(f, null, null, false).then(function (b) { // une image illisible : une neuve prendra sa place, comme pour une photo du décor
        return genre === 'bin' ? tampon(b) : bitmap(b).catch(function (e) { reprend(f); throw e; });
      });
    });
  }

  function manque(l, deja) { return l.filter(function (f) { return !deja[f.url]; }); }

  function poids(id, o) {
    return Promise.all([obtientMonde(), sansPostes(id) ? {} : obtientPostes()]).then(function (x) {
      var m = x[0];
      return Promise.all([rayon(), mondeGarde()]).then(function (y) {
        var deja = y[0], l = requis(m, id, deja, o && o.loin), h = liste(m, true);
        var p = horsLigne() ? [] : listePostes(x[1]), vide = manque(l, deja).length === l.length; // sans réseau, un poste manquant n'empêche pas de voler
        l = l.concat(p);
        // Crampons, déjà chargé cette fois-ci : rien ne manque, même si le téléphone, plein, n'a rien pu garder
        return { octets: total(l), manquants: id === 'quad' && memoire.donnees[id] ? 0 : total(manque(l, deja)), postes: total(manque(p, deja)), vide: vide,
          avant: encore(y[1], m, id, deja, o && o.loin), hd: total(h), hdManquants: total(manque(h, deja)) };
      });
    });
  }
  function pret(id) { // sans réseau, les photos d'aérodrome qui manquent à l'avion ne retiennent ni la voiture, ni Crampons
    return mondeGarde().then(function (m) {
      if (!m) return false;
      return rayon().then(function (deja) { return manque(requis(m, id), deja).length === 0; });
    }).catch(function () { return false; });
  }

  /* ---------- scripts : chacun une seule fois ---------- */
  function script(url) {
    var u = adresse(url);
    if (memoire.scripts[u]) return memoire.scripts[u];
    var p = new Promise(function (oui, non) {
      var s = document.createElement('script');
      s.src = u;
      s.async = false; // l'ordre d'exécution est celui de la demande
      s.onload = function () { oui(); };
      s.onerror = function () {
        if (s.parentNode) s.parentNode.removeChild(s);
        delete memoire.scripts[u];
        non(erreur('script', 'Un morceau du jeu manque\u00a0: ' + url));
      };
      document.head.appendChild(s);
    });
    memoire.scripts[u] = p;
    return p;
  }
  var GLOBAL = { outils: 'outils', ecran: 'ecran', commandes: 'commandes', messages: 'messages', monde: 'monde', decor: 'decor', sons: 'sons',
    europe: 'europe', 'europe-sol': 'europeSol', 'decor-aeroports': 'decorAeroports', 'decor-quartiers': 'decorQuartiers', navigation: 'navigation', carte: 'carte',
    inclinaison: 'inclinaison', 'cockpit-cadrans': 'cadrans', 'cockpit-amphibie': 'postes', cockpit: 'cockpit', 'avion-vol': 'vol', 'avion-systemes': 'systemes', 'avion-meteo': 'meteo', 'avion-pilote': 'pilote',
    'avion-urgences': 'urgences', 'avion-modeles': 'modeles', 'avion-console': 'console', 'avion-ralenti': 'ralenti', 'avion-jeu': 'avionJeu',
    'voiture-charge': 'chargeVoiture', 'voiture-route': 'route', 'voiture-conduite': 'conduite', 'voiture-trafic': 'trafic', 'voiture-matieres': 'matieres', 'voiture-paysage': 'paysage', 'voiture-rue': 'rue',
    'voiture-modeles': 'voitures', 'voiture-missions': 'missionsVoiture', 'voiture-jeu': 'voitureJeu',
    'quad-relief': 'quadRelief', 'quad-images': 'quadImages', 'quad-sol': 'quadSol', 'quad-physique': 'quadPhysique', 'quad-fenetre': 'quadFenetre', 'quad-ponts': 'quadPonts', 'quad-maisons': 'quadMaisons', 'quad-ciel': 'quadCiel', 'quad-photo': 'quadPhoto', 'quad-decor': 'quadDecor', 'quad-effets': 'quadEffets', 'quad-nature': 'quadNature',
    'quad-modeles': 'quadModeles', 'quad-missions': 'quadMissions', 'quad-carte': 'quadCarte', 'quad-sons': 'quadSons', 'quad-ensemble': 'quadEnsemble', 'quad-salon': 'quadSalon', 'quad-finesse': 'quadFinesse', 'quad-jeu': 'quadJeu' };
  function dejaLa(nom) { return !!(GLOBAL[nom] && GG.sim[GLOBAL[nom]]); }
  function absentsDe(noms) { return noms.filter(function (n) { return !dejaLa(n); }); }
  /* L'appli a changé de version pendant qu'on était dans un menu : ce qui est en mémoire est l'ancien, ce qui manque viendrait du nouveau.
     On ne les marie pas : la page se recharge, et l'appli revient au même endroit (GG.recharger, js/app.js). Si le joueur est parti jouer à
     autre chose pendant que ce jeu-ci se téléchargeait, rien ne se recharge sous ses doigts : on s'arrête là, le décor, lui, est rangé.
     Rend null quand tout va bien, sinon la promesse à rendre à la place. */
  function melange(noms, id) {
    if (!GG.versionNeuve || !GG.recharger || noms.every(dejaLa)) return null;
    if (GG.recharger(id)) return new Promise(function () {}); // la page s'en va : plus rien ne suit
    return id ? Promise.reject(erreur('annule', 'Téléchargement annulé.')) : Promise.resolve(absentsDe(noms));
  }
  /* les scripts du jeu ; ceux qui manquent sont listés, au jeu de décider */
  function scripts(noms, id) {
    var ailleurs = melange(noms, id), absents = [];
    if (ailleurs) return ailleurs;
    return Promise.all(noms.map(function (n) {
      if (dejaLa(n)) return null;
      return script('js/sim/' + n + '.js').catch(function () { absents.push(n); });
    })).then(function () { return absents; });
  }

  /* Le moteur 3D. Rangé abîmé, il se charge sans rien dire, et les trois jeux partiraient sans lui : un neuf, une fois, si le réseau peut le rendre */
  function moteur() {
    var u = TROIS.url + '?v=' + TROIS.v;
    function verifie() { if (!root.THREE) throw erreur('script', 'Le simulateur n’a pas pu démarrer. Rechargez l’application avec Internet, puis réessayez.'); }
    if (root.THREE) return null;
    return script(u).then(function () {
      if (root.THREE) return null;
      delete memoire.scripts[adresse(u)];
      return repond().then(function (oui) { return oui ? ouvreCache() : null; }).then(function (c) { return c && c.delete(adresse(u)); }).then(function (jete) { return jete ? script(u) : null; }).then(verifie);
    });
  }

  /* ---------- décompression, hors du fil principal quand c'est possible ---------- */
  function tampon(blob) { return blob.arrayBuffer ? blob.arrayBuffer() : new Response(blob).arrayBuffer(); }
  function ouvriers() {
    if (typeof Worker === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return Promise.resolve(null);
    return fetch(adresse('js/sim/outils.js')).then(function (r) {
      if (!r.ok) throw new Error('outils');
      return r.text();
    }).then(function (src) {
      var suite = '\nself.onmessage=function(e){try{var p=self.GG.sim.outils.lirePaquet(e.data.t),b=[];' +
        'for(var k in p)if(p[k]&&p[k].buffer)b.push(p[k].buffer);self.postMessage({n:e.data.n,p:p},b);}' +
        'catch(x){self.postMessage({n:e.data.n,e:String(x&&x.message||x)});}};';
      return URL.createObjectURL(new Blob([src, suite], { type: 'text/javascript' }));
    }).catch(function () { return null; });
  }
  function depaquete(blobs, surUn) {
    var noms = PAQUETS.filter(function (n) { return blobs[n + '.bin']; }), res = {};
    PAQUETS.forEach(function (n) { res[n] = null; });
    function ici(n) { // repli : sur le fil principal, en laissant respirer l'écran entre deux
      return tampon(blobs[n + '.bin']).then(function (t) {
        return new Promise(function (oui, non) {
          setTimeout(function () { try { oui(GG.sim.outils.lirePaquet(t)); } catch (e) { non(e); } }, 16);
        });
      });
    }
    return ouvriers().then(function (url) {
      var i = 0;
      function range(n, p) { res[n] = p; surUn(n); }
      function fil() {
        var w = null;
        if (url) { try { w = new Worker(url); } catch (e) { w = null; } }
        function un() {
          if (i >= noms.length) { if (w) w.terminate(); return Promise.resolve(); }
          var n = noms[i++];
          var p = !w ? ici(n) : tampon(blobs[n + '.bin']).then(function (t) {
            return new Promise(function (oui, non) {
              w.onmessage = function (e) { if (e.data.e) non(new Error(e.data.e)); else oui(e.data.p); };
              w.onerror = function (e) { if (e.preventDefault) e.preventDefault(); non(new Error('ouvrier')); };
              w.postMessage({ n: n, t: t }, [t]);
            });
          }).catch(function () { w = null; return ici(n); });
          return p.then(function (paquet) { range(n, paquet); return un(); });
        }
        return un();
      }
      // les plus gros d'abord, sur deux fils
      noms.sort(function (a, b) { return blobs[b + '.bin'].size - blobs[a + '.bin'].size; });
      return Promise.all([fil(), fil()]).then(function () {
        if (url) URL.revokeObjectURL(url);
        return res;
      });
    }).catch(function () {
      throw erreur('abime', 'Un fichier du décor est abîmé. Réessayez\u00a0: il sera retéléchargé.');
    });
  }

  /* ---------- images ---------- */
  function image(monde, chemin) {
    if (!monde.fichiers[chemin]) return Promise.reject(erreur('absent', 'Image absente du décor\u00a0: ' + chemin));
    var f = { chemin: chemin, url: versionne(monde, chemin), octets: monde.fichiers[chemin] };
    return contenu(f, null, null, estHd(chemin)).then(function (b) {
      return bitmap(b).catch(function (e) { reprend(f); throw e; });
    }, function (e) { throw e && e.code ? e : erreurReseau(0); });
  }
  /* Une photo illisible n'est jamais jetée : une fois n'est pas perdu (la mémoire a pu manquer), et sans elle l'avion ne partirait plus hors ligne. Le réseau en rend une neuve,
     qui prend sa place sans faire attendre personne : la prochaine demande la trouvera. S'il ne répond pas, ou rend autre chose, l'ancienne reste */
  function reprend(f) {
    if (memoire.reprises[f.url] || horsLigne() || memoire.sourd) return;
    memoire.reprises[f.url] = true;
    telecharge(f, null, function () {}, true).then(function (b) { return b.size === f.octets && ranger(f.url, b, true); }, function () { delete memoire.reprises[f.url]; });
  }
  /* telle quelle (première ligne = nord, pas de retournement, couleurs intactes) */
  function bitmap(b) {
    if (typeof createImageBitmap !== 'function') return parBalise(b);
    return createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
      .catch(function () { return createImageBitmap(b); })
      .catch(function () { return parBalise(b); });
  }
  function parBalise(b) {
    return new Promise(function (oui, non) {
      var i = new Image(), u = URL.createObjectURL(b);
      i.onload = function () { URL.revokeObjectURL(u); oui(i); };
      i.onerror = function () { URL.revokeObjectURL(u); non(erreur('abime', 'Image du décor illisible.')); };
      i.src = u;
    });
  }

  /* Un iPhone que l'on ne touche pas s'éteint en trente secondes, et l'appli s'arrête avec lui, téléchargement compris : tant qu'il en reste un que l'on
     attend, l'écran reste allumé. js/sim/ecran.js sait s'y prendre ; on ne va pas en chercher une version plus neuve que celle-ci */
  var tenus = 0, regardes = 0;
  function eclaire(nom, oui) {
    function dit() { var E = GG.sim.ecran; if (E && E.tenir) E.tenir(nom, typeof oui === 'function' ? oui() : oui); }
    if (GG.sim.ecran) dit(); else if (!GG.versionNeuve && (typeof oui !== 'function' || oui())) script('js/sim/ecran.js').then(dit, function () {});
  }
  function regarde(p) {
    function fin() { if (!--regardes) eclaire('decor', reste); }
    function reste() { return regardes > 0; }
    if (!regardes++) eclaire('decor', reste);
    p.then(fin, fin);
    return p;
  }
  /* fond : personne ne l'attend, le téléphone peut s'éteindre */
  function tenir(p, fond) { function fin() { tenus--; } tenus++; p.then(fin, fin); return fond ? p : regarde(p); }
  /* Une version neuve du décor est là. Pour jouer sans réseau, elle ne prend la place de celle d'avant que si elle sert tout ce que l'autre servait, aux trois jeux :
     Crampons n'attend pas les photos d'aérodrome, un vol d'Europe n'en attend aucune d'ici, et le réseau peut tomber en route. Sinon les deux restent, côte à côte */
  function remplace(monde) {
    return Promise.all([mondeGarde(), rayon()]).then(function (x) {
      function sert(m, id) { return !manque(requis(m, id), x[1]).length; }
      if (x[0] && Object.keys(SCRIPTS).some(function (id) { return sert(x[0], id) && !sert(monde, id); })) return null;
      return ranger(adresse(DECOR + 'monde.json'), new Blob([JSON.stringify(monde)], { type: 'application/json' })).then(function (ok) { return ok ? menage(monde) : null; }); // pas de place pour la table neuve : celle d'avant sert encore, et ses fichiers avec
    });
  }
  function tient() { if (memoire.plein) throw erreur('place', 'Il n’y a plus assez de place sur ce téléphone pour tout garder.'); }
  /* tout l'obligatoire d'un jeu, rangé pour jouer sans réseau, sans rien déplier */
  function garder(id, o) {
    o = o || {};
    return obtientMonde().then(function (monde) {
      return rayon().then(function (deja) {
        return lot(manque(requis(monde, id, deja), deja), 3, o.signal, o.progres, true).then(tient).then(function () { return remplace(monde); }).then(tient);
      });
    }).catch(function (e) { throw e && e.code ? e : erreurReseau(0); });
  }

  /* ---------- le chargement complet d'un jeu ---------- */
  var enCharge = 0; // un décor en cours de téléchargement : l'appli attend qu'il finisse avant de se recharger (js/app.js, auRepos)
  function jeu(id, o) {
    function fin() { enCharge--; }
    enCharge++;
    var p = chargeJeu(id, o);
    p.then(fin, fin);
    return regarde(p);
  }
  /* d.image, gardée d'une partie à l'autre : faite ici, elle ne retient ni l'écran ni la scène de la partie qui a ouvert le décor (50 Mo) */
  function lecteur(id, monde) {
    return function (chemin) {
      if (!PLUS_TARD[id] || !PLUS_TARD[id].test(chemin) || chemin.indexOf('sol/') !== 0) return image(monde, chemin);
      return rayon().then(function (la) { // une photo lointaine remise à plus tard : le monde se contente de l'horizon
        return la[versionne(monde, chemin)] ? image(monde, chemin) : Promise.reject(erreur('absent', 'Photo lointaine remise à plus tard\u00a0: ' + chemin));
      });
    };
  }
  function chargeJeu(id, o) {
    o = o || {};
    var progres = o.progres || function () {}, signal = o.signal;
    if (!SCRIPTS[id]) return Promise.reject(erreur('inconnu', 'Jeu inconnu.'));
    var ailleurs = melange(SCRIPTS[id], id);
    if (ailleurs) return ailleurs;
    if (memoire.donnees[id] && (o.loin || !memoire.donnees[id].partiel)) { progres(1, 'Prêt'); return Promise.resolve(memoire.donnees[id]); }
    memoire.donnees = {}; // un seul jeu déplié à la fois : 20 Mo, qu'un téléphone n'a pas en double
    function donc(part, texte, d) { try { progres(Math.max(0, Math.min(1, part)), texte, d); } catch (e) {} }
    donc(0, 'Ouverture du hangar…');

    function avec(monde, secours) {                    // secours : la version d'avant, qui suffit à ce vol
      var l = [], poidsManquant = 0, recu = 0, coupe = 0.12, absents = [], lus = 0, dit = o.loin ? 'Téléchargement du simulateur…' : 'Téléchargement du décor…', partiel = false;
      return Promise.all([rayon(), sansPostes(id) ? {} : obtientPostes()]).then(function (x) {
        var deja = x[0];
        verifieArret(signal);
        l = requis(monde, id, monde === memoire.monde ? deja : null, o.loin); // la version d'avant n'est plus sur le site : rien ne s'y ajoute
        l.forEach(function (f) { var re = PLUS_TARD[o.loin ? 'loin' : id]; if (re && re.test(f.chemin)) f.plus = true; }); // l'avion seul s'en sert : un réseau muet ne retient pas ce jeu-ci
        partiel = !!o.loin && manque(liste(monde, false), deja).length > manque(l, deja).length;
        if (!horsLigne()) l = l.concat(manque(listePostes(x[1]), deja));
        poidsManquant = total(manque(l, deja));
        if (manque(l, deja).every(function (f) { return f.facultatif; })) dit = 'Téléchargement des postes de pilotage…';
        coupe = poidsManquant ? 0.86 : 0.25;
        var fini = 0;
        // l'ordre : ce qui manque d'abord, pour une barre qui avance franchement
        l.sort(function (a, b) { return (deja[a.url] ? 1 : 0) - (deja[b.url] ? 1 : 0) || b.octets - a.octets; });
        if (poidsManquant) donc(0, dit, { octets: 0, total: poidsManquant });
        return lot(l, poidsManquant ? 4 : 6, signal, function (n) {
          recu += n;
          donc(coupe * Math.min(1, recu / Math.max(1, poidsManquant)), dit,
            { octets: Math.min(recu, poidsManquant), total: poidsManquant });
        }, false, function (f) {
          if (!poidsManquant) donc(coupe * (++fini) / l.length, 'Lecture du décor…');
          return /\.bin$/.test(f.chemin) && !f.facultatif;
        });
      }).then(function (blobs) {
        verifieArret(signal);
        // tout est là : cette version devient celle qui sert hors ligne (parti avec celle d'avant, on garde aussi ce qui est déjà venu de la neuve)
        if (avecCache() && !memoire.plein && monde === memoire.monde) remplace(monde);
        donc(coupe, 'Mise en route du simulateur…');
        return melange(SCRIPTS[id], id) || scripts(['outils'], id).then(function (abs) {
          if (abs.length) throw erreur('script', 'Le simulateur n’a pas pu démarrer. Rechargez l’application avec Internet, puis réessayez.');
          return Promise.all([
            moteur(),
            scripts(SCRIPTS[id].slice(1), id),
            depaquete(blobs, function (n) {
              lus++;
              donc(coupe + (1 - coupe) * lus / PAQUETS.length, 'On déplie ' + NOMS[n] + '…');
            })
          ]);
        }).then(function (r) {
          verifieArret(signal);
          absents = r[1];
          var d = r[2];
          d.monde = monde;
          d.absents = absents;
          d.partiel = partiel;                         // sans les photos d'ici : un vol au-dessus de chez nous rouvrira tout
          d.image = lecteur(id, monde);
          d.cockpit = cockpit;
          memoire.donnees[id] = d;
          donc(1, 'Prêt');
          return d;
        });
      }).catch(function (e) {
        if (e && e.code === 'annule') throw e;
        // un décor plus récent n'a pas pu arriver, mais l'ancien est complet : on vole avec
        if (secours) return avec(secours);
        if (e && e.code === 'abime') { // on ne le jette que si le réseau peut le rendre
          return repond().then(function (oui) {
            verifieArret(signal);
            if (!oui) throw erreur('abime', 'Un fichier du décor n’a pas pu être lu. Réessayez\u00a0; si cela recommence, reconnectez-vous un instant\u00a0: il sera repris.');
            return ouvreCache();
          }).then(function (c) {
            return c ? Promise.all(l.map(function (f) { return /\.bin$/.test(f.chemin) ? c.delete(f.url) : null; })) : null;
          }).then(function () { throw e; });
        }
        throw e && e.code ? e : erreurReseau(poidsManquant - recu, o.loin);
      });
    }

    return obtientMonde().then(function (monde) {
      verifieArret(signal);
      return Promise.all([mondeGarde(), rayon()]).then(function (x) {
        var vieux = x[0];
        var suffit = encore(vieux, monde, id, x[1], o.loin);
        if (o.avant && suffit) return avec(vieux); // le joueur a préféré partir tout de suite avec la version d'avant
        return avec(monde, suffit ? vieux : null);
      });
    });
  }

  /* ---------- les tuiles fines, en tâche de fond ---------- */
  function connexionLente() {
    var c = typeof navigator !== 'undefined' && navigator.connection;
    return !!(c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '') || (c.downlink && c.downlink < 0.7)));
  }
  /* partir sans rien demander : seulement si le téléphone dit que la connexion est bonne et n'est pas celle du forfait */
  function connexionLibre() {
    var c = typeof navigator !== 'undefined' && navigator.connection;
    return !!c && !connexionLente() && !/^(cellular|bluetooth|wimax)$/.test(c.type || '');
  }
  var hdEnCours = null;
  function hd(o) {
    o = o || {};
    if (!o.force && connexionLente()) return Promise.resolve({ octets: 0, total: 0, complet: false, attend: true });
    if (!avecCache()) return Promise.reject(erreur('cache', 'Ce navigateur ne sait pas garder le décor hors ligne.'));
    return obtientMonde().then(function (monde) {
      return rayon().then(function (deja) {
        var tard = manque(liste(monde, false), deja), l = tard.concat(manque(liste(monde, true), deja)), t = total(tard) + total(liste(monde, true)), recu = t - total(l);
        if (o.progres) o.progres(t ? recu / t : 1, 'Décor en haute définition…', { octets: recu, total: t });
        return lot(l, o.force ? 3 : 1, o.signal, function (n) {
          recu += n;
          if (o.progres) o.progres(t ? Math.min(1, recu / t) : 1, 'Décor en haute définition…', { octets: recu, total: t });
        }, true).then(tient).then(function () { return { octets: recu, total: t, complet: true }; });
      });
    }).catch(function (e) { // des compléments : de quoi voler est souvent déjà là, on ne dit donc pas que le décor manque
      if (horsLigne() && (!e || !e.code || e.code === 'hors-ligne')) throw erreur('hors-ligne', 'Vous êtes hors ligne\u00a0: relancez le téléchargement quand le réseau sera revenu. Ce qui est déjà arrivé est gardé.');
      throw e && e.code ? e : erreurReseau(0);
    });
  }
  function hdAuto(ms, accord) {
    if (hdEnCours || horsLigne() || !avecCache() || !(accord ? !connexionLente() : connexionLibre())) return;
    hdEnCours = setTimeout(function () {
      hd({}).then(function () { hdEnCours = null; }, function () { hdEnCours = null; });
    }, ms == null ? 20000 : ms);
  }

  /* ---------- le bouton retour d'Android ----------
     Les écrans 3D (et les sous-écrans du menu) s'empilent ici ; le dernier
     arrivé répond le premier. js/app.js appelle GG.sim.retour() d'abord. */
  var pile = [];
  GG.sim.surRetour = function (fn) {
    pile.push(fn);
    return function () { var i = pile.indexOf(fn); if (i !== -1) pile.splice(i, 1); };
  };
  GG.sim.retour = function () {
    for (var i = pile.length - 1; i >= 0; i--) {
      var ok = false;
      try { ok = pile[i](); } catch (e) { ok = false; }
      if (ok) return true;
    }
    return false;
  };

  /* Nos erreurs portent une phrase pour le joueur : un code en toutes lettres, ou du français (un accent, une apostrophe courbe). Celles du navigateur sont
     en anglais, et leur code, quand elles en ont un, est un numéro (DOMException) : on dit alors ce qu'il peut faire. */
  function messageDe(x) {
    if (x && x.message && (typeof x.code === 'string' || /[éèêàç’].*[.!]$/.test(x.message))) return x.message;
    return 'Le simulateur n’a pas pu démarrer sur ce téléphone. Fermez les autres applications et réessayez, ou choisissez la qualité «\u00a0Économe\u00a0» dans les réglages.';
  }

  /* RENDRE LA MAIN. setTimeout(f, 0) fait attendre 4 ms à chaque fois, et 30 quand l'iPhone économise sa batterie : un chargement s'y arrête cent fois. Un message
     à soi-même repart tout de suite. Toutes les soixante millisecondes, une vraie pause quand même : l'écran de chargement se dessine, et un appui est entendu. */
  var canal, suites = [], repos = 0;
  function ceder(f) {
    var t = Date.now();
    if (canal === undefined) {
      canal = null;
      try {
        canal = typeof MessageChannel === 'function' ? new MessageChannel() : null;
        if (canal && canal.port1.unref) { canal.port1.close(); canal = null; }      // Node : ouvert, il empêcherait un essai de finir
        if (canal) canal.port1.onmessage = function () { var g = suites.shift(); if (g) g(); };
      } catch (e) { canal = null; }
    }
    if (!canal || t < repos || t - repos > 60) { repos = t; setTimeout(f, 0); return; }
    suites.push(f); canal.port2.postMessage(0);
  }

  var charge = {
    coherent: true, // ce chargeur ne marie pas deux versions de l'appli (avion-jeu.js le demande)
    base: '',
    jeu: jeu, occupe: function () { return enCharge > 0; }, poids: poids, pret: pret, hdAuto: hdAuto,
    hd: function (o) { return o && o.force ? tenir(hd(o)) : hd(o); }, // « Tout garder » : on l'attend, l'écran reste allumé
    script: script, scripts: scripts, mo: mo, connexionLente: connexionLente, connexionLibre: connexionLibre,
    cockpit: cockpit,
    garder: garder, tenir: tenir, eclaire: eclaire, messageDe: messageDe, ceder: ceder,
    sourd: function () { return horsLigne() || memoire.sourd; }, // un Wi-Fi sans Internet : le téléphone se croit en ligne, mais la dernière demande est restée sans réponse
    plein: function () { return memoire.plein; }, // ce qui arrive n'a pas pu se ranger : jouable maintenant, à reprendre la prochaine fois
    oublier: function () { memoire.monde = memoire.postes = null; memoire.donnees = {}; memoire.reprises = {}; memoire.rendus = {}; memoire.plein = false; },
    _telecharge: insiste, _repond: repond, _bitmap: bitmap, _tampon: tampon, _adresse: adresse, // pour les autres chargeurs, qui rangent ailleurs mais téléchargent pareil
    _DELAIS: DELAIS, _liste: liste, _requis: requis, _postes: listePostes, _SCRIPTS: SCRIPTS, _GLOBAL: GLOBAL, _manque: manque, _total: total, CACHE: CACHE, TROIS: TROIS
  };
  /* occupe() : un décor se télécharge, l'appli attend sa fin avant de se recharger pour une nouvelle version (js/app.js) ; ce que tenir() suit compte aussi */
  var occupe = charge.occupe;
  charge.occupe = function () { return tenus > 0 || !!(occupe && occupe()); };
  GG.sim.charge = charge;
  if (typeof module !== 'undefined' && module.exports) module.exports = charge;
})(typeof self !== 'undefined' ? self : globalThis);
