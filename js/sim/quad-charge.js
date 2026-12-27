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
 *        paquets = { json(chemin), tampon(chemin), image(chemin), blob(chemin) → Promise, a(chemin) → bool, guette(fn(chemin)) → arrêter(), table, carte }
 *        les chemins sont relatifs à data/quad/ ; tampon() rend une copie neuve à chaque appel ; blob() ne copie rien : pour les gros paquets, lus par morceaux
 *        avant : partir avec la version d’avant, si elle est entière, sans rien demander au réseau ; suite: false : ne rien prendre d’autre ensuite
 *        hd : la haute finesse (les « …-hd.bin », § 3.4), pour l’œil seulement. Sans ce mot, le jeu se sert de celle qui est déjà sur le téléphone, et personne
 *        n’en demande. true : elle vient après la base, avant de partir, et si elle ne peut pas venir on roule sans. false : a() la dit absente (« Essentielle »).
 *        Le menu, lui, ne fait pas attendre : il part avec la base, et la haute finesse arrive en fond (js/sim/quad-finesse.js)
 *        a(chemin) dit ce qui est là maintenant : pour un « -hd.bin », la réponse peut passer de non à oui pendant une sortie. guette(fn) prévient alors, une fois
 *        par fichier entier et vérifié ; appeler ce qu’elle rend en quittant la partie. Un « -hd.bin » absent ne se télécharge jamais par tampon() ou blob()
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
 *     data/quad/cartes/barnabe-relief.bin?v=1408233-9f31c0aa          (octets, puis début du SHA-1)
 * Mettre une carte à jour : publier les fichiers et leur quad.json (outils/quad/table.py). Seuls ceux dont la taille ou l’empreinte a
 * changé sont repris : une nouvelle version de l’appli ne fait donc rien retélécharger. Dans une table sans empreintes, augmenter
 * « version » reprend tout (?v=1408233-2).
 * Un gros fichier (plus de 2 Mo) se range en morceaux de 512 Kio, chacun à son adresse (…&o=0-524287), et n’est jamais recollé dans le
 * cache : une petite fiche (…&entier) dit que tout y est et que l’empreinte est la bonne. blob() rend le tout, sans copie.
 *
 * SIX RÈGLES
 *   1. D’abord ce que demande la carte choisie ; le reste vient ensuite, un fichier à la fois, sans gêner la partie, et jamais par surprise.
 *   2. Une coupure ne perd rien : chaque fichier, et chaque morceau d’un gros, est rangé aussitôt ; on reprend au suivant (en-tête Range), appli
 *      fermée ou non. Un serveur qui ne sait pas couper renvoie tout : on n’en garde que ce qui manquait. Vingt-cinq secondes sans un octet,
 *      et la connexion est tenue pour morte ; trois essais sans rien gagner, de plus en plus espacés, et l’on s’arrête.
 *   3. Un fichier n’est bon que s’il a exactement la taille et l’empreinte que dit la table (la taille seule à chaque relecture). Autre chose (la page
 *      d’un réseau d’hôtel, une version que le site n’a pas fini de publier) ne sert jamais : la table est relue, une fois, puis on le dit.
 *   4. On ne perd jamais un terrain que l’on avait : la table neuve ne remplace l’ancienne que lorsque tout ce qui se jouait hors ligne se
 *      joue encore avec elle. Les vieux fichiers partent alors.
 *   5. Un téléphone sans place (ou sans cache) joue quand même : les fichiers restent en mémoire le temps de la séance (pas la haute finesse, trop lourde).
 *   6. Ce qui vient en fond ne gêne pas une sortie : écran 3D ouvert, un morceau, puis un repos au moins quatre fois plus long.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var CACHE = 'gggames-quad-1';
  var DOSSIER = 'data/quad/', TABLE = 'quad.json';
  var MARQUE = 'x-gg-charge';                                  /* le service worker laisse passer ces demandes : le rangement se fait ici */
  var VEHICULES = ['sanglier', 'grillon', 'sauterelle', 'tarasque'];
  var DELAIS = { silence: 25000, pause: 700, table: 15000, tableGardee: 2500, suite: 20000, repos: 2000 };       /* millisecondes */
  var GROS = { des: 2e6, morceau: 524288, tranche: 4 };       /* octets, octets, morceaux par demande. WebKit garde en mémoire ce qui n’est pas encore rangé : jamais plus de 2 Mio */
  /* l’ordre d’arrivée, et ce que l’on en dit au joueur */
  var ETAPES = [[/^cartes\//, 'Le relief, mesuré au laser…'], [/^matieres\//, 'La roche, la terre et la boue…'], [/^nature\//, 'Les pierres et les arbres…'], [/^vehicules\//, 'Les machines…'], [/./, 'Les derniers détails…'], [null, 'La haute finesse…']];

  var memoire;
  function vierge() { memoire = { table: null, fraiche: false, lecture: null, blobs: {}, enCours: {}, plein: false, ferme: false, suite: null, stop: null, minuteur: 0, la: {} }; }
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
  function autreChose(f, n, sur) {                             /* sur : tout est venu, mais c’est autre chose. Insister n’y changerait rien */
    memoire.table = null;
    if (typeof console !== 'undefined' && console.warn) console.warn('Crampons\u00a0: ' + f.chemin + (n === f.octets ? ' n’a pas l’empreinte que la table annonce' : ' pèse ' + n + ' octets, la table en annonce ' + f.octets) + ' (outils/quad/table.py)');
    var e = erreur('autre', 'Ce n’est pas le terrain attendu\u00a0: le jeu se met peut-être à jour, ou ce réseau demande de s’identifier. Réessayez dans un moment.');
    e.sur = !!sur;
    return e;
  }
  function place() { return erreur('place', 'Il n’y a plus assez de place sur ce téléphone.'); }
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
    r.v = {}; Object.keys(r.fichiers).forEach(function (c) { if (t.v && /^[0-9a-f]{8}$/.test(t.v[c])) r.v[c] = t.v[c]; });      /* l’empreinte : refait au même poids, un fichier change quand même d’adresse */
    return r;
  }
  function fine(chemin) { return /-hd\.bin$/.test(chemin); }     /* la haute finesse : facultative, et seulement pour qui la demande */
  function etape(chemin) { var i = 0; if (fine(chemin)) return ETAPES.length - 1; while (!ETAPES[i][0].test(chemin)) i++; return i; }
  function fichier(t, c) { return { chemin: c, octets: t.fichiers[c], v: t.v && t.v[c] || '', url: adresse(c + '?v=' + t.fichiers[c] + (t.v && t.v[c] ? '-' + t.v[c] : t.version > 1 ? '-' + t.version : '')) }; }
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
  /* ce qu’il reste vraiment à demander : les morceaux déjà venus d’un gros fichier ne se redemandent pas */
  function du(l, deja) { var e = deja.entames || {}; return manque(l, deja).reduce(function (s, f) { return s + f.octets - Math.min(f.octets, e[f.url] || 0); }, 0); }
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
  function etalage() {                                         /* toutes les adresses rangées, ou en mémoire, morceaux et fiches compris */
    return ouvre().then(function (c) { return c ? c.keys() : []; }).catch(function () { return []; }).then(function (ks) {
      var o = {}, k;
      ks.forEach(function (q) { o[q.url] = true; });
      for (k in memoire.blobs) o[k] = true;
      return o;
    });
  }
  /* les fichiers entiers déjà là, par adresse ; entames : ce qui est arrivé des autres, en octets */
  function rayon() {
    return etalage().then(function (o) {
      var r = {}, venus = {}, fiches = {}, k, m;
      r.entames = {};
      for (k in o) {
        m = /^(.+\?v=(\d+)[^&]*)&(?:o=(\d+)-(\d+)|entier)$/.exec(k);
        if (!m) r[k] = true;
        else if (m[3] === undefined) fiches[m[1]] = +m[2];
        else if (+m[3] % GROS.morceau === 0 && +m[4] === Math.min(+m[2], +m[3] + GROS.morceau) - 1) venus[m[1]] = (venus[m[1]] || 0) + (m[4] - m[3] + 1);
      }
      for (k in venus) if (fiches[k] === venus[k]) r[k] = true; else r.entames[k] = venus[k];
      return (memoire.la = r);
    });
  }
  function reponse(blob) { return new Response(blob, { headers: { 'content-type': blob.type || 'application/octet-stream', 'content-length': String(blob.size) } }); }
  function ranger(url, blob, facultatif) {                     /* facultatif : la haute finesse. Qu’elle ne tienne pas ne dit rien du terrain, bien plus léger */
    return ouvre().then(function (c) {
      return c ? c.put(url, reponse(blob)).then(function () { return true; }) : false;
    }).catch(function () { if (!facultatif) memoire.plein = true; return false; });
  }
  function ote(urls) {
    urls.forEach(function (u) { delete memoire.blobs[u]; });
    return ouvre().then(function (c) { return c ? Promise.all(urls.map(function (u) { return c.delete(u); })) : null; }).catch(function () {});
  }
  function jette(f) { delete memoire.la[f.url]; return ote(adresses(f)); }
  /* Illisible une fois n’est pas perdu : la mémoire a pu manquer un instant. On ne jette que si le réseau peut vraiment le rendre, sinon il manquerait pour de bon */
  function siReseau(f) {
    var c = GG.sim.charge;
    return (c && c._repond ? c._repond(adresse(TABLE)) : Promise.resolve(!horsLigne())).then(function (oui) { return oui ? f() : null; }).then(function () { return null; });
  }

  /* ---------- un gros fichier : ses morceaux, et la fiche qui dit que tout y est ---------- */
  function gros(f) { return f.octets > GROS.des; }
  function morceaux(f) {
    var l = [], a, b;
    for (a = 0; a < f.octets; a = b) { b = Math.min(f.octets, a + GROS.morceau); l.push({ a: a, octets: b - a, url: f.url + '&o=' + a + '-' + (b - 1) }); }
    return l;
  }
  function fiche(f) { return f.url + '&entier'; }
  function adresses(f) { return gros(f) ? [f.url, fiche(f)].concat(morceaux(f).map(function (m) { return m.url; })) : [f.url]; }
  function reunit(f) {                                         /* → Promise<Blob|null> ; null : il en manque, et ceux qui étaient abîmés sont partis, si le réseau peut les rendre */
    var l = morceaux(f);
    return ouvre().then(function (c) {
      return Promise.all(l.map(function (m) { return memoire.blobs[m.url] || (c ? c.match(m.url).then(function (r) { return r ? r.blob() : null; }) : null); }));
    }).then(function (b) {
      var mal = l.filter(function (m, i) { return !b[i] || b[i].size !== m.octets; });
      return mal.length ? siReseau(function () { return ote(mal.map(function (m) { return m.url; })); }) : new Blob(b, { type: type(f.url) });
    }).catch(function () { return null; });
  }
  function trouve(f) {                                         /* → Promise<Blob|null> : le fichier entier, tel qu’il est sur le téléphone */
    if (memoire.blobs[f.url]) return Promise.resolve(memoire.blobs[f.url]);
    var u = gros(f) ? fiche(f) : f.url, range = false;
    return ouvre().then(function (c) { return c ? c.match(u) : null; }).then(function (r) {
      range = !!r;
      return !r ? null : gros(f) ? reunit(f) : r.blob();
    }).catch(function () { return null; }).then(function (b) {
      if (b && b.size === f.octets) return b;
      delete memoire.la[f.url];
      return range ? siReseau(function () { return ote([u]); }) : null;      /* rangé, mais abîmé : on le reprendra. D’un gros fichier, seulement les morceaux perdus */
    });
  }
  /* l’empreinte de la table, si elle y est et si le téléphone sait la calculer (jamais sur une page sans cadenas) */
  function conforme(f, b) {
    var c = root.crypto && root.crypto.subtle;
    if (!f.v || !c) return Promise.resolve(true);
    return octetsDe(b).then(function (o) { return c.digest('SHA-1', o); }).then(function (h) {
      return Array.prototype.map.call(new Uint8Array(h, 0, 4), function (x) { return (x < 16 ? '0' : '') + x.toString(16); }).join('') === f.v;
    }, function () { return true; });                          /* pas assez de mémoire pour vérifier : la taille, elle, est la bonne */
  }
  function octetsDe(b) { return b.arrayBuffer ? b.arrayBuffer() : new Response(b).arrayBuffer(); }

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
        if (r.status === 404 && fine(f.chemin)) throw erreur('absent', 'Pas encore en ligne\u00a0: ' + f.chemin);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        var annonce = r.headers.get('content-encoding') ? 0 : (+r.headers.get('content-length') || 0);
        function complet(blob) {
          if (blob.size === f.octets) { finir(null, blob); return; }
          throw annonce && blob.size !== annonce ? new Error('fichier incomplet') : autreChose(f, blob.size, annonce > 0);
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
  /* ---------- un gros fichier, morceau par morceau ---------- */
  /* une demande : n morceaux à partir du i-ième. Chacun est rangé dès qu’il est plein ; une coupure ne perd que le morceau en route.
     suivi : ce qui vaut d’un essai à l’autre { poses : morceaux rangés, entier : ce serveur ne sait pas couper, il renvoie tout } */
  function demande(f, l, la, i, n, suivi, signal, surOctets, douce) {
    var stop = typeof AbortController !== 'undefined' ? new AbortController() : null, veille = null, refuse, flottant = 0, poses = suivi.poses, a = l[i].a, b = l[i + n - 1].a + l[i + n - 1].octets - 1;
    var coupure = new Promise(function (oui, non) { refuse = non; });
    function rompt(e) { refuse(e); if (stop) stop.abort(); }
    function arret() { rompt(annule()); }
    function ou(p) { return Promise.race([p, coupure]); }      /* ce qui vient du réseau s’interrompt ; un morceau que l’on range, jamais */
    function repousse() { clearTimeout(veille); veille = setTimeout(function () { rompt(new Error('délai')); }, DELAIS.silence); }
    coupure.catch(function () {});
    if (signal) { if (signal.aborted) return Promise.reject(annule()); signal.addEventListener('abort', arret); }
    function verse(r, i, fin) {                                /* r commence au début du morceau i, et doit aller jusqu’à l’octet « fin » (non compris) */
      var parts = [], plein = 0, lu = l[i].a, lecteur;
      function prend(v) {
        if (!v.length) return Promise.resolve();
        if (i >= l.length) throw autreChose(f, lu + v.length);
        var m = l[i], k = i, d = Math.min(v.length, m.octets - plein), o;
        parts.push(v.subarray(0, d)); plein += d; lu += d;
        if (!la[k]) { flottant += d; surOctets(d, f); }
        if (plein < m.octets) return Promise.resolve();
        o = new Blob(parts, { type: 'application/octet-stream' }); parts = []; plein = 0; i++;
        return (la[k] ? Promise.resolve() : ranger(m.url, o, fine(f.chemin)).then(function (range) {
          if (!range) { if (fine(f.chemin)) throw place(); memoire.blobs[m.url] = o; }
          la[k] = true; flottant -= o.size; suivi.poses++;
        })).then(function () { return prend(v.subarray(d)); });
      }
      function fini() { if (lu < fin) throw new Error('fichier incomplet'); }
      if (!r.body || !r.body.getReader) return ou(r.arrayBuffer()).then(function (o) { clearTimeout(veille); return prend(new Uint8Array(o)); }).then(fini);
      lecteur = r.body.getReader();
      function suivant() {
        return ou(lecteur.read()).then(function (m) {
          if (m.done) return fini();
          clearTimeout(veille);                                /* le temps de ranger n’est pas du silence */
          return prend(m.value).then(function () { repousse(); return suivant(); });
        });
      }
      return suivant();
    }
    var o = { cache: 'no-store', headers: {}, credentials: 'same-origin' };      /* rien dans l’autre cache du navigateur : le morceau n’est gardé qu’une fois */
    o.headers[MARQUE] = '1';
    if (!suivi.entier) o.headers.Range = 'bytes=' + a + '-' + b;
    if (stop) o.signal = stop.signal;
    if (douce) o.priority = 'low';
    repousse();
    return ou(fetch(f.url, o)).then(function (r) {
      var annonce = r.headers.get('content-encoding') ? 0 : (+r.headers.get('content-length') || 0), m = /^bytes (\d+)-(\d+)\/(\d+|\*)$/.exec(r.headers.get('content-range') || '');
      if (r.status === 416) throw autreChose(f, +(/\/(\d+)$/.exec(r.headers.get('content-range') || '') || [])[1] || 0, true);      /* le fichier du site est plus court */
      if (r.status === 404 && fine(f.chemin)) throw erreur('absent', 'Pas encore en ligne\u00a0: ' + f.chemin);
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (/html/i.test(r.headers.get('content-type') || '')) throw autreChose(f, annonce, true);
      if (r.status === 206) {
        if (m && m[3] !== '*' && +m[3] !== f.octets) throw autreChose(f, +m[3], true);
        if (!m || +m[1] !== a || +m[2] > b || r.headers.get('content-encoding')) { suivi.entier = true; throw new Error('morceau inattendu'); }
        return verse(r, i, +m[2] + 1);
      }
      if (annonce && annonce !== f.octets) throw autreChose(f, annonce, true);
      if (!suivi.entier) { suivi.entier = true; if (douce && enPiste()) throw new Error('pas en jeu'); }      /* tout d’un coup : ce sera pour après la sortie */
      return verse(r, 0, f.octets);
    }).then(function () { finit(); if (suivi.poses === poses) throw new Error('rien de neuf'); }, function (e) { finit(); throw e; });
    function finit() { clearTimeout(veille); if (signal) signal.removeEventListener('abort', arret); if (flottant) surOctets(-flottant, f); flottant = 0; if (stop) stop.abort(); }
  }
  function tire(f, signal, surOctets, douce, suivi) {          /* ce qui manque, puis l’empreinte et la fiche. → Promise<Blob> */
    var l = morceaux(f), la;
    function un() {
      var i = 0, n = 1, max = GROS.tranche;
      while (i < l.length && la[i]) i++;
      if (i === l.length) return scelle(f);
      return repos(douce, suivi, signal).then(function (doux) {
        if (doux) max = 1;
        while (n < max && i + n < l.length && !la[i + n]) n++;
        return chrono(demande(f, l, la, i, n, suivi, signal, surOctets, douce));
      }).then(un);
    }
    return etalage().then(function (o) { la = l.map(function (m) { return !!o[m.url]; }); return un(); });
  }
  function scelle(f) {
    return reunit(f).then(function (b) {
      if (!b) throw new Error('morceau perdu');                /* le cache en a laissé partir : on les reprend */
      return conforme(f, b).then(function (bon) {
        if (!bon) return jette(f).then(function () { throw autreChose(f, b.size, true); });
        return ranger(fiche(f), new Blob(['1'], { type: 'text/plain' }), fine(f.chemin)).then(function (range) {
          if (range && !morceaux(f).some(function (m) { return memoire.blobs[m.url]; })) return b;
          if (fine(f.chemin)) throw place();
          morceaux(f).forEach(function (m) { delete memoire.blobs[m.url]; });      /* tout ou partie n’a pas pu se ranger : le terrain reste en mémoire, pour la séance */
          return (memoire.blobs[f.url] = b);
        });
      });
    });
  }
  /* écran 3D ouvert, et pas en pause : ce qui vient en fond se fait discret. Un morceau, puis un repos quatre fois plus long, et jamais de fichier d’un seul tenant */
  var dernier = { fin: 0, duree: 0 };
  function enPiste() { var e = GG.sim.ecran, a = e && e.actuel && e.actuel(); return !!a && !a.enPause; }
  function chrono(p) { var h = Date.now(); function fini() { dernier.fin = Date.now(); dernier.duree = dernier.fin - h; } p.then(fini, fini); return p; }
  function repos(douce, suivi, signal) {                       /* → Promise<bool> : on est en piste, il faut rester discret */
    if (!douce || !enPiste()) return Promise.resolve(false);
    return new Promise(function (oui, non) {
      var t = 0, jusqua = dernier.fin + Math.max(DELAIS.repos, 4 * dernier.duree);
      function arret() { clearTimeout(t); non(annule()); }
      function vois() {
        var doux = enPiste();
        if (doux && (suivi.entier || Date.now() < jusqua)) { t = setTimeout(vois, Math.min(500, DELAIS.repos)); return; }
        if (signal) signal.removeEventListener('abort', arret);
        oui(doux);
      }
      if (signal) { if (signal.aborted) { non(annule()); return; } signal.addEventListener('abort', arret); }
      vois();
    });
  }

  function insiste(f, signal, surOctets, douce) {
    var essai = 0, suivi = { poses: 0, entier: false };
    function tente() {
      var poses = suivi.poses;
      return (gros(f) ? tire(f, signal, surOctets, douce, suivi) : repos(douce, suivi, signal).then(function () { return chrono(telecharge(f, signal, surOctets, douce)); })).catch(function (e) {
        if (e && (e.code === 'annule' || e.code === 'place' || e.code === 'absent' || e.sur)) throw e;
        essai = suivi.poses > poses ? 1 : essai + 1;           /* un essai qui a rapporté un morceau n’a pas été perdu */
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
    moi = { signal: signal, p: (e ? e.p.then(function () {}, function () {}) : Promise.resolve()).then(function () { return trouve(f); }).then(function (b) {
      if (b) return b;
      return insiste(f, signal, surOctets || function () {}, douce).then(function (n) {
        if (gros(f)) return n;                                 /* déjà rangé et vérifié, morceau par morceau */
        return conforme(f, n).then(function (bon) {
          if (!bon) throw autreChose(f, n.size, true);
          return ranger(f.url, n, fine(f.chemin)).then(function (range) { if (!range && fine(f.chemin)) throw place(); if (!range) memoire.blobs[f.url] = n; return n; });
        });
      }).then(function (n) { memoire.la[f.url] = true; if (fine(f.chemin)) arrive(f); return n; }, function (e) {
        if (e && e.code === 'place') return jette(f).then(function () { throw e; });      /* à moitié venue, elle ne sert à rien : la place est rendue */
        throw e;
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
  function reclame(l, deja) { l = manque(l, deja); l.forEach(function (f) { f.du = du([f], deja); }); return l; }      /* f.du : ce qu’il en reste à demander */
  function compteur(dit) {                                     /* les octets arrivés ; un fichier entier compte pour son poids, même venu par une autre demande */
    var vus = {}, c = { recu: 0,
      octets: function (n, f) { vus[f.url] = (vus[f.url] || 0) + n; c.recu += n; dit(); },
      fichier: function (f) { var p = f.du === undefined ? f.octets : f.du; c.recu += p - (vus[f.url] || 0); vus[f.url] = p; dit(f); } };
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
    liste(t, null, null, true).forEach(function (f) { adresses(f).forEach(function (u) { bons[u] = true; }); });      /* un gros fichier à moitié venu reste : il se finira */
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
        function pese(l) { return { octets: total(l), manquants: du(l, deja) }; }
        function part(q) {                                     /* ce qui ne sert qu’à une carte, ou à une machine. Hors ligne, la version d’avant vaut la neuve si elle est entière */
          function a(f) { return famille(f.chemin) === q; }
          var p = pese(liste(t, null, null, hd).filter(a)), l = v ? liste(v, null, null, hd).filter(a) : [], la = l.length > 0 && !manque(l, deja).length;
          p.entame = p.manquants > 0 && p.manquants < p.octets;
          p.du = p.manquants;                                  /* ce que la version neuve demanderait encore */
          p.avant = p.manquants > 0 && la;                     /* entière dans la version d’avant seulement… */
          p.neuve = !!v && p.octets > 0 && !p.manquants && !la;       /* … ou dans la neuve seulement : un terrain de l’une et une machine de l’autre ne font pas un départ */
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
  function compte(p, fond) { function fini() { enRoute--; } var c = GG.sim.charge; enRoute++; p.then(fini, fini); return c && c.tenir ? c.tenir(p, fond) : p; }      /* fond : personne ne l’attend, l’écran peut s’éteindre */
  function jeu(o) {
    o = o || {};
    var progres = o.progres || function () {}, signal = o.signal, carte = o.carte, vehicules = o.vehicules;
    function dit(fait, tout, texte) { try { progres(Math.max(0, Math.min(tout, fait)), tout, texte); } catch (e) {} }
    arreteSuite();                                             /* le joueur passe devant */
    dit(0, 0, 'On déplie la carte…');

    function avec(t, deja) {
      var l = liste(t, carte, vehicules), m = reclame(l, deja), h = o.hd && !plein() && !horsLigne() ? reclame(liste(t, carte, vehicules, true), deja).filter(function (f) { return fine(f.chemin); }) : [];
      var B = du(m, deja), T = B + du(h, deja), faits = {}, c = compteur(function (f) { if (f) faits[f.url] = true; dit(c.recu, T, texte()); });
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
    function livre(t) { return rayon().then(function () { return paquets(t, carte, o.hd !== false); }); }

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
      if (o.suite !== false) memoire.minuteur = setTimeout(function () { compte(suite({ accord: o.accord }), true).catch(function () {}); }, DELAIS.suite);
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
        var tout = liste(t, null, null, o.hd), l = reclame(tout, deja), T = total(tout), n = compteur(function () { if (o.progres) o.progres(Math.min(n.recu, T), T); });
        if (l.length && horsLigne()) throw erreurReseau(du(l, deja));
        n.recu = T - du(l, deja);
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
    return siReseau(function () {
      return Promise.all([obtientTable(), tableGardee()]).then(function (x) {
        return Promise.all(x.filter(Boolean).reduce(function (l, t) {
          return l.concat(!o.chemin ? liste(t, o.carte, o.vehicules, true) : t.fichiers[o.chemin] ? [fichier(t, o.chemin)] : []);
        }, []).map(jette));
      });
    }).then(function () {}, function () {});
  }
  function effacer() {
    arreteSuite();
    vierge();
    return avecCache() ? caches.delete(CACHE).catch(function () { return false; }) : Promise.resolve(false);
  }

  /* ---------- ce que le jeu reçoit ---------- */
  var guetteurs = [];
  function arrive(f) { guetteurs.slice().forEach(function (g) { if (g.t.fichiers[f.chemin] && fichier(g.t, f.chemin).url === f.url) try { g.fn(f.chemin); } catch (e) { if (typeof console !== 'undefined' && console.error) console.error(e); } }); }
  function paquets(t, carte, hd) {                             /* hd : se servir de la haute finesse. Celle qui n’est pas là ne se télécharge pas en route, mais elle peut arriver d’ailleurs */
    function a(chemin) { return !!t.fichiers[chemin] && (!fine(chemin) || hd && !!memoire.la[fichier(t, chemin).url]); }
    function prend(chemin) {
      if (!a(chemin)) return Promise.reject(erreur('absent', 'Fichier absent du jeu\u00a0: ' + chemin));
      var f = fichier(t, chemin);
      return (fine(chemin) ? trouve(f).then(function (b) { if (!b) throw erreur('absent', 'Fichier absent du téléphone\u00a0: ' + chemin); return b; }) : contenu(f)).then(null, function (e) { throw e && e.code ? e : erreurReseau(t.fichiers[chemin]); });
    }
    function guette(fn) { var g = { t: t, fn: fn }; if (hd) guetteurs.push(g); return function () { guetteurs = guetteurs.filter(function (x) { return x !== g; }); }; }
    function lisible(chemin, p) {                              /* un fichier abîmé sur le téléphone est jeté : la prochaine fois, il sera repris */
      return p.then(null, function (e) {
        if (e && e.code) throw e;
        return siReseau(function () { return jette(fichier(t, chemin)); }).then(function () { var x = erreur('abime', 'Un fichier du terrain est abîmé. Réessayez\u00a0: il sera repris.'); x.chemin = chemin; throw x; });
      });
    }
    return {
      table: t, carte: carte || null,
      a: a,
      json: function (chemin) { return lisible(chemin, prend(chemin).then(function (b) { return new Response(b).text(); }).then(function (x) { return JSON.parse(x); })); },
      tampon: function (chemin) { return prend(chemin).then(octetsDe); },
      image: function (chemin) { return lisible(chemin, prend(chemin).then(bitmap)); },
      blob: prend, guette: guette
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

  /* un départ passe devant tout : la file de la haute finesse (js/sim/quad-finesse.js) s’efface, et ne revient qu’un moment après */
  var departs = 0;
  function depart(o) {
    function fini() { departs--; dit(); }
    function dit() { if (quadCharge.surDepart) try { quadCharge.surDepart(departs > 0); } catch (e) {} }
    departs++; dit();
    var p = compte(jeu(o)); p.then(fini, fini); return p;
  }

  var quadCharge = {
    base: '', CACHE: CACHE, VEHICULES: VEHICULES,
    poids: poids, jeu: depart, suite: function (o) { return compte(suite(o), !(o && o.force)); }, jeter: jeter, effacer: effacer,
    plein: plein, occupe: function () { return enRoute > 0; }, mo: mo,
    oublier: function () { arreteSuite(); vierge(); },
    /* pour js/sim/quad-finesse.js, et les bancs d’essai */
    surDepart: null, enDepart: function () { return departs > 0 || !!memoire.suite; }, enPiste: enPiste,
    _table: obtientTable, _gardee: tableGardee, _rayon: rayon, _contenu: contenu, _jette: jette, _adresses: adresses, _fichier: fichier, _famille: famille, _fine: fine, _du: du, _erreur: erreur, _adopte: adopte,
    _DELAIS: DELAIS, _GROS: GROS, _liste: liste, _saine: saine, _manque: manque, _total: total, _enRoute: function () { return Object.keys(memoire.enCours).length; }
  };
  GG.sim.quadCharge = quadCharge;
  if (typeof module !== 'undefined' && module.exports) module.exports = quadCharge;
})(typeof self !== 'undefined' ? self : globalThis);
