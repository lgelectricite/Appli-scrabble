/*
 * GGgames — Corniche : le chargeur (docs/JEU-VOITURE.md, § 2.7 et 8.1). Tests : tests/test_voiture_charge.js.
 *
 *   var C = GG.sim.chargeVoiture;            o = { mission | libre:{lieu | x, z}, voiture:'pitchoun', trace:[{x, z, q}] (au choix : par où passe la mission, pour un poids juste avant d’avoir le réseau routier),
 *                                                  toute: vrai si le joueur accepte que le reste de la côte arrive tout seul (sinon : seulement sur une connexion que le téléphone dit sans compteur) }
 *   C.jeu(o + {progres, signal}) → Promise<{ donnees, corniche }>        tout, avec une seule barre : le socle (GG.sim.charge.jeu('voiture')) puis d
 *        progres(part 0..1, texte, {octets, total})
 *   C.poids(o) → Promise<{ octets, manquants, socle:{octets, manquants}, corniche:{octets, manquants}, chemin, enRoute, suite, musique, estime }>
 *        octets : de quoi partir (socle compris) ; manquants : ce qu’il reste à télécharger ; chemin : ce qui manque ensuite pour aller au bout ; enRoute : chemin + alentours, qui arrivent en roulant ;
 *        suite : tout ce qui manque de la côte, en plus de manquants ; musique : celle du menu, que js/sfx.js va chercher de son côté (0 si elle est coupée, ou déjà là) ; estime : vrai avant le premier téléchargement
 *   C.pret(o) → Promise<bool>                 jouable de bout en bout sans réseau ? (sans o : au moins le socle, le réseau et les matières)
 *   C.ouvrir(o + {progres, signal}) → Promise<d>          le nécessaire de Corniche seul ; ce qui est loin sur le trajet arrive pendant que l’on roule
 *        d = { index, reseau, relief32, mat (mat.json), matieres:{nom: image} (« enrobe », « enrobe-r », « facades »…),
 *              route (GG.sim.route déjà créée, si la pièce est là), parcours (celui de la mission, ou null), absents:[fichiers facultatifs non reçus],
 *              lire(chemin, 'bin'|'image'|'json'|'paquet') → Promise     « sol/7_5.webp », ou un nom de voitures/ : « pitchoun-poste.bin » ; « paquet » : déplié, hors du fil principal
 *              image(chemin) → Promise        raccourci de lire(chemin, 'image')
 *              secteur('c_r') → Promise<{ s, b }>       paquets dépliés, hors du fil principal si possible (b : null s’il n’y a rien à poser) }
 *   C.auCalme(ms)                 à appeler une fois la partie lancée : un fichier à la fois, le trajet et ses alentours, puis toute la côte si le joueur l’a permis (o.toute) ; C.auCalme(-1) l’arrête
 *   C.toutGarder({progres, signal, force}) → Promise<{ faits, total }>        en secteurs, socle compris ; force : même si la connexion est lente
 *   C.etat() → Promise<{ secteurs:{faits, total}, voitures:{id: bool}, octets, manquants, socle:{octets, manquants}, complet, texte }>        texte : « Hors ligne : 14 secteurs sur 19 » ; toutes les routes là, il dit ce qui manque encore
 *        octets, manquants : Corniche seule ; complet : le socle aussi est là, on roule partout sans réseau
 *   C.liberer() → Promise<bool>             retire Corniche du téléphone ; le socle, partagé avec l’avion, reste
 *   C.index() → Promise<corniche.json> ; C.oublier()
 *
 * LE CACHE « gggames-corniche-1 » n’est rempli qu’ici, et sw.js le garde d’une version de l’appli à l’autre. Chaque fichier y est rangé dès qu’il est
 * complet, sous une adresse qui porte sa version (data/corniche/reseau.bin?v=<version>-<octets>) : un téléchargement coupé reprend où il en était.
 * corniche.json n’y entre que quand le nécessaire est là : c’est lui qui sert hors ligne. Les fichiers de deux versions ne se mélangent jamais (les tronçons
 * n’y portent pas les mêmes numéros) : si la nouvelle version ne peut pas arriver et que l’ancienne suffit, on joue avec l’ancienne, entière.
 * Seules les voitures font exception, sans rapport avec les tronçons : l’ancien fichier sert tant que le nouveau n’est pas arrivé.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var CACHE = 'gggames-corniche-1';
  var DOSSIER = 'data/corniche/';
  var MARQUE = 'x-gg-charge';
  var AUTOS = ['pitchoun', 'farandole', 'girelle', 'nacre', 'bastidon'];
  var AVANCE = 5000;                      // m de trajet qu’il faut avoir avant de partir ; la suite arrive en roulant
  var LARGES = { secteur: 260, tuile: 420, secteurSuite: 1500, tuileSuite: 1300 };       // m autour du trajet ; la suite : ce que le jeu demande en roulant (AUTOUR dans voiture-jeu.js, choisirTout dans voiture-paysage.js)
  var DEVANT = 500;                       // m : le jeu cherche ses secteurs autour d’un point pris devant la voiture (T.maj, voiture-jeu.js)
  var MUSIQUE = { 'airport-lounge': 1385172, 'bossa-antigua': 1392498 };                 // octets : les morceaux du menu (ambiance « azur » de js/sfx.js)
  var INDEX = 'corniche.json';
  var PATIENCE = 10000;                   // ms laissées aux bruits enregistrés (…-sons.bin) une fois tout le reste arrivé
  var INUTILES = ['mat/arbres-n.webp'];   // livré avec les données, lu par aucune pièce : ni téléchargé, ni compté

  var M = null, calme = null, urgents = 0, ouvrierP = null, attentes = {}, numero = 0;
  function oublier() {
    M = { garde: undefined, neuf: null, rate: 0, enCours: {}, secteurs: {}, plein: false, ouvert: null, toute: false, moteur: {} };
    arreteCalme();
    if (ouvrierP) ouvrierP.then(function (w) { if (w) w.terminate(); }, function () {});
    ouvrierP = null;
  }

  /* ---------- de petits riens ---------- */
  function ch() { return GG.sim.charge; }
  function erreur(code, texte) { var e = new Error(texte); e.code = code; return e; }
  function horsLigne() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function mo(o) { return ch().mo(o); }
  function manqueReseau(octets) {
    if (horsLigne()) return erreur('hors-ligne', 'Vous êtes hors ligne, et cette route' + (octets ? ' (' + mo(octets) + ')' : '') + ' n’est pas encore sur ce téléphone. Reconnectez-vous un instant\u00a0: elle se télécharge une seule fois.');
    return erreur('reseau', 'Le téléchargement de la route s’est interrompu. Vérifiez votre connexion et réessayez\u00a0: ce qui est déjà arrivé est gardé.');
  }
  function verifieArret(signal) { if (signal && signal.aborted) throw erreur('annule', 'Téléchargement annulé.'); }
  function total(idx, l) { var s = 0, i; for (i = 0; i < l.length; i++) s += idx.fichiers[l[i]] || 0; return s; }
  function rien() {}
  /* une barre qui n’avance que dans un sens, même quand le poids estimé se précise en route */
  function barreDe(progres) {
    var haut = 0;
    return function (part, texte, d) {
      haut = Math.max(haut, Math.min(1, part));
      if (progres) { try { progres(haut, texte, d); } catch (e) {} }
    };
  }

  /* ---------- le cache ---------- */
  function adresse(idx, chemin) { return ch()._adresse(DOSSIER + chemin + '?v=' + (idx.version || 1) + '-' + idx.fichiers[chemin]); }
  function ouvreCache() {
    if (typeof caches === 'undefined' || !caches.open) return Promise.resolve(null);
    return caches.open(CACHE).catch(function () { return null; });
  }
  function rayon() {
    return ouvreCache().then(function (c) { return c ? c.keys() : []; }).then(function (ks) {
      var o = {}, i;
      for (i = 0; i < ks.length; i++) o[ks[i].url] = true;
      return o;
    }).catch(function () { return {}; });
  }
  function ranger(url, blob) {
    return ouvreCache().then(function (c) {
      if (!c) throw new Error('réserve refusée');
      return c.put(url, new Response(blob, { headers: { 'content-type': blob.type || 'application/octet-stream', 'content-length': String(blob.size) } })).then(function () { return true; });
    }).catch(function () { M.plein = true; return false; });       // plus de place : on joue quand même, sans garder
  }
  function manque(idx, l, deja) { return l.filter(function (c) { return !deja[adresse(idx, c)]; }); }
  /* une voiture ou son poste, d’avant la mise à jour : sans rapport avec les tronçons, il sert tant que le nouveau n’est pas arrivé */
  function ancien(chemin) {
    if (!facultatif(chemin)) return Promise.resolve(null);
    var u = ch()._adresse(DOSSIER + chemin);
    return ouvreCache().then(function (c) { return c ? c.keys().then(function (l) { var k = l.filter(function (x) { return x.url.split('?')[0] === u; }).pop(); return k ? c.match(k) : null; }) : null; }).then(function (r) { return r ? r.blob() : null; }).catch(function () { return null; });
  }
  /* cette version-là est maintenant celle qui sert hors ligne : les fichiers des précédentes s’en vont, sauf les voitures dont la nouvelle manque encore */
  function adopte(idx) {
    if (M.plein) return Promise.resolve();
    var bons = {}, table = ch()._adresse(DOSSIER + INDEX);
    Object.keys(idx.fichiers).forEach(function (c) { bons[adresse(idx, c)] = true; });
    bons[table] = true;
    M.garde = idx;
    return ranger(table, new Blob([JSON.stringify(idx)], { type: 'application/json' })).then(function (ok) { return ok ? ouvreCache() : null; }).then(function (c) { // la table n’a pas tenu : celle d’avant sert encore, et ses fichiers avec
      return c ? c.keys().then(function (ks) {
        var la = {}; ks.forEach(function (k) { la[k.url] = true; });
        function attend(u) { u = u.split('?')[0].split(DOSSIER)[1]; return facultatif(u) && idx.fichiers[u] && !la[adresse(idx, u)]; }
        return Promise.all(ks.map(function (k) { return bons[k.url] || attend(k.url) ? null : c.delete(k); }));
      }) : null;
    }).catch(rien);
  }

  /* ---------- corniche.json : réseau d’abord (délai court si l’on a déjà de quoi rouler), téléphone sinon ---------- */
  function lisIndex(r) { return r.json().then(function (i) { if (!i || !i.fichiers || !i.secteurs || !i.zone) throw new Error('corniche.json illisible'); INUTILES.forEach(function (c) { delete i.fichiers[c]; }); return i; }); }
  function indexGarde() {
    if (M.garde !== undefined) return Promise.resolve(M.garde);
    return ouvreCache().then(function (c) { return c ? c.match(ch()._adresse(DOSSIER + INDEX)) : null; }).then(function (r) { return r ? lisIndex(r) : null; })
      .catch(function () { return null; }).then(function (i) { if (M.garde === undefined) M.garde = i; return M.garde; });
  }
  function index() {
    if (M.neuf) return Promise.resolve(M.neuf);
    return indexGarde().then(function (garde) {
      if (horsLigne() || Date.now() - M.rate < 30000) { if (garde) return garde; if (horsLigne()) throw manqueReseau(0); }
      var o = { cache: 'no-cache', headers: {} }, horloge;
      o.headers[MARQUE] = '1';
      var reseau = fetch(ch()._adresse(DOSSIER + INDEX), o).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return lisIndex(r); });
      var delai = new Promise(function (oui, non) { horloge = setTimeout(function () { non(new Error('délai')); }, garde ? 2500 : 15000); });
      return Promise.race([reseau, delai]).then(function (i) {
        clearTimeout(horloge);
        return (M.neuf = garde && garde.version === i.version && JSON.stringify(garde.fichiers) === JSON.stringify(i.fichiers) ? garde : i);
      }, function () {
        clearTimeout(horloge); M.rate = Date.now();
        if (garde) return garde;
        throw manqueReseau(0);
      });
    });
  }

  /* ---------- un fichier : téléphone d’abord, réseau sinon (et on le garde) ---------- */
  function contenu(idx, chemin, o) {
    o = o || {};
    var octets = idx.fichiers[chemin], url;
    if (!octets) return Promise.reject(erreur('absent', 'Fichier absent du décor\u00a0: ' + chemin));
    url = adresse(idx, chemin);
    if (M.enCours[url]) {                     // déjà demandé ailleurs ; si celui-là renonce, on reprend à son compte
      return M.enCours[url].catch(function (e) {
        if (e && e.code === 'annule' && !(o.signal && o.signal.aborted)) return contenu(idx, chemin, o);
        throw e;
      });
    }
    function neuf(dit) {
      return ch()._telecharge({ url: url, octets: octets }, o.signal, dit, o.douce).then(function (b) {
        // le site vient d’être mis à jour pendant que l’on jouait : ce fichier n’est plus de la même version que les autres
        if (b.size !== octets) throw erreur('change', 'La route a été mise à jour. Relancez la partie pour en profiter.');
        return ranger(url, b).then(function () { return b; });
      });
    }
    function dAvant() { return ancien(chemin).then(function (b) { if (b) return b; throw manqueReseau(0); }); }
    var p = ouvreCache().then(function (c) { return c ? c.match(url) : null; }).then(function (r) {
      if (!r) return horsLigne() ? dAvant() : neuf(o.surOctets || rien).catch(function (e) { if (e && e.code) throw e; return dAvant(); });
      /* Rangé abîmé : il n’a plus sa taille, ou son contenu ne vient plus. Un neuf prend sa place si le réseau peut le rendre ; sinon il sert tel quel, et « lu » le dit */
      return r.blob().catch(function () { return new Blob([]); }).then(function (b) {
        if (b.size === octets) return b;
        return (ch()._repond ? ch()._repond() : Promise.resolve(!horsLigne())).then(function (oui) { return oui ? neuf(rien) : b; }).catch(function (e) { if (e && e.code === 'annule') throw e; return b; });
      });
    });
    M.enCours[url] = p;
    function fini() { delete M.enCours[url]; }
    p.then(fini, fini);
    return p;
  }
  function jette(idx, chemin) { return ouvreCache().then(function (c) { return c ? c.delete(adresse(idx, chemin)) : null; }).catch(rien); }

  /* plusieurs à la fois ; o.surOctets reçoit le total reçu, juste même si un fichier arrivait déjà par ailleurs */
  function lot(idx, l, n, o) {
    var i = 0, recu = 0, res = {}, files = [], k;
    function un() {
      if (i >= l.length) return Promise.resolve();
      var c = l[i++], vu = 0;
      function dit(n) { vu += n; recu += n; if (o.surOctets) o.surOctets(recu, c); }
      try { verifieArret(o.signal); } catch (e) { return Promise.reject(e); }
      return contenu(idx, c, { signal: o.signal, douce: o.douce, surOctets: dit }).then(function (b) {
        dit(idx.fichiers[c] - vu);
        if (o.garde) res[c] = b;
        if (o.surUn) o.surUn(c);
      }, function (e) {
        if (!(o.facultatif && o.facultatif(c)) || (e && e.code === 'annule')) throw e;
        dit(-vu);
        o.absents.push(c);
      }).then(un);
    }
    for (k = 0; k < n; k++) files.push(un());
    return Promise.all(files).then(function () { return res; });
  }

  /* ---------- déplier : dans un ouvrier qui reste là (les secteurs arrivent en roulant), sinon ici ---------- */
  function ouvrier() {
    if (ouvrierP) return ouvrierP;
    if (typeof Worker === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return (ouvrierP = Promise.resolve(null));
    ouvrierP = fetch(ch()._adresse('js/sim/outils.js')).then(function (r) { if (!r.ok) throw new Error('outils'); return r.text(); }).then(function (src) {
      var url = URL.createObjectURL(new Blob([src, '\nself.onmessage=function(e){try{var p=self.GG.sim.outils.lirePaquet(e.data.t),b=[];for(var k in p)if(p[k]&&p[k].buffer)b.push(p[k].buffer);' +
        'self.postMessage({n:e.data.n,p:p},b);}catch(x){self.postMessage({n:e.data.n,e:String(x&&x.message||x)});}};'], { type: 'text/javascript' }));
      var w = new Worker(url);
      w.onmessage = function (e) {
        var a = attentes[e.data.n];
        delete attentes[e.data.n];
        if (a) { if (e.data.e) a.non(erreur('abime', e.data.e)); else a.oui(e.data.p); }
      };
      w.onerror = function (e) {            // l’ouvrier ne marche pas ici : tout le monde passe par le fil principal
        var l = attentes, k;
        if (e.preventDefault) e.preventDefault();
        attentes = {}; ouvrierP = Promise.resolve(null);
        try { w.terminate(); } catch (x) {}
        for (k in l) l[k].non(erreur('ouvrier', 'ouvrier'));
      };
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      return w;
    }).catch(function () { return null; });
    return ouvrierP;
  }
  function deplie(blob) {
    function ici() {
      return ch()._tampon(blob).then(function (t) {
        return new Promise(function (oui, non) {
          setTimeout(function () { try { oui(GG.sim.outils.lirePaquet(t)); } catch (e) { non(erreur('abime', String(e && e.message || e))); } }, 0);
        });
      });
    }
    return ouvrier().then(function (w) {
      if (!w) return ici();
      return ch()._tampon(blob).then(function (t) {
        return new Promise(function (oui, non) { var n = ++numero; attentes[n] = { oui: oui, non: non }; w.postMessage({ n: n, t: t }, [t]); });
      }).catch(function (e) { if (e && e.code === 'abime') throw e; return ici(); });
    });
  }
  /* un fichier lu comme il faut ; abîmé sur le téléphone, il est repris une fois */
  function lu(idx, chemin, genre, o) {
    var essai = 0;
    function comme(b) {
      return genre === 'paquet' ? deplie(b) : genre === 'image' ? ch()._bitmap(b) : genre === 'json' ? ch()._tampon(b).then(function (t) { return JSON.parse(new TextDecoder().decode(t)); }) : ch()._tampon(b);
    }
    function tente() {
      return contenu(idx, chemin, o).then(function (b) {
        return comme(b).catch(function () {
          return (ch()._repond ? ch()._repond() : Promise.resolve(!horsLigne())).then(function (oui) {      /* on ne le jette que si le réseau peut le rendre : illisible une fois n’est pas perdu */
            verifieArret(o && o.signal);
            if (!oui) throw erreur('abime', 'Un fichier de la route n’a pas pu être lu. Réessayez\u00a0; si cela recommence, reconnectez-vous un instant\u00a0: il sera repris.');
            return jette(idx, chemin);
          }).then(function () {
            if (essai++) throw erreur('abime', 'Un fichier de la route est abîmé. Réessayez\u00a0: il sera retéléchargé.');
            return tente();
          });
        });
      });
    }
    return tente();
  }

  /* ---------- ce qu’il faut pour une mission ---------- */
  function auto(chemin) { var m = /^voitures\/([a-z]+)[-.]/.exec(chemin); return m && AUTOS.indexOf(m[1]) !== -1 ? m[1] : ''; }
  /* le commun : le réseau, le relief lointain, les matières, la circulation, et la voiture choisie */
  function commun(idx, voiture) {
    return Object.keys(idx.fichiers).filter(function (c) {
      return c === 'reseau.bin' || c === 'relief32.bin' || c.indexOf('mat/') === 0 || (c.indexOf('voitures/') === 0 && (!auto(c) || auto(c) === voiture));
    });
  }
  function facultatif(c) { return c.indexOf('voitures/') === 0; }        // sans elle, la pièce des voitures a son repli : on roule quand même
  function bruits(c) { return /^voitures\/.+-sons\.bin$/.test(c); }
  function parties(idx, cle) {
    return ['s/' + cle + '.bin', 'b/' + cle + '.bin'].filter(function (c) { return idx.fichiers[c]; });
  }
  function distCarre(x, z, x0, z0, l) {
    var dx = x < x0 ? x0 - x : x > x0 + l ? x - x0 - l : 0, dz = z < z0 ? z0 - z : z > z0 + l ? z - z0 - l : 0;
    return Math.sqrt(dx * dx + dz * dz);
  }
  /*
   * points : [{x, z, q}] le long du trajet. Rend { depart, chemin, suite } : à avoir avant de partir, à avoir pour aller au bout, à venir ensuite,
   * chaque liste dans l’ordre où l’on en aura besoin.
   */
  function besoins(idx, points) {
    var Z = idx.zone, S = idx.secteur, T = idx.tuile, l = [], k, i, j, cle;
    var avant = points.map(function (p, n) {                            // le point que le jeu regarde ; d’un départ sans trajet, on peut s’en aller de tous côtés
      var u = points[n - 1] || p, v = points[n + 1] || p, dx = v.x - u.x, dz = v.z - u.z, m = Math.sqrt(dx * dx + dz * dz);
      return m ? { x: p.x + dx / m * DEVANT, z: p.z + dz / m * DEVANT, r: 0 } : { x: p.x, z: p.z, r: DEVANT };
    });
    function voir(x0, z0, cote, pres, loin, fichiers, devant) {
      var a = 1e9, b = 1e9, d, n, v;                                    // abscisse où l’on en a besoin de près, de loin
      for (n = 0; n < points.length; n++) {
        d = distCarre(points[n].x, points[n].z, x0, z0, cote); v = avant[n];
        if (d < pres && points[n].q < a) a = points[n].q;
        if ((d < pres || (devant ? distCarre(v.x, v.z, x0, z0, cote) - v.r : d) < loin) && points[n].q < b) b = points[n].q;
      }
      if (b < 1e9) l.push({ f: fichiers, a: a, b: b });
    }
    for (cle in idx.secteurs) {
      k = cle.split('_');
      voir(Z.x0 + k[0] * S, Z.z0 + k[1] * S, S, LARGES.secteur, LARGES.secteurSuite, parties(idx, cle), true);
      for (i = 0; i < idx.secteurs[cle].length; i++) {
        j = idx.secteurs[cle][i].split('_');
        if (idx.fichiers['sol/' + idx.secteurs[cle][i] + '.webp']) voir(Z.x0 + j[0] * T, Z.z0 + j[1] * T, T, LARGES.tuile, LARGES.tuileSuite, ['sol/' + idx.secteurs[cle][i] + '.webp']);
      }
    }
    function tri(cle, garde) {
      return l.filter(garde).sort(function (u, v) { return u[cle] - v[cle]; }).reduce(function (r, e) { return r.concat(e.f); }, []);
    }
    return { depart: tri('a', function (e) { return e.a < AVANCE; }), chemin: tri('a', function (e) { return e.a >= AVANCE && e.a < 1e9; }), suite: tri('b', function (e) { return e.a === 1e9; }) };
  }
  /* la pièce des routes, et celle des missions qui sait lire un trajet ; toutes deux gardées avec l’appli */
  function pieces() { return ch().scripts(['outils', 'voiture-route', 'voiture-missions'], 'voiture').catch(rien); }
  function moteur(idx) {
    var cle = idx.version + '';
    if (M.moteur[cle]) return M.moteur[cle];
    var p = Promise.all([pieces(), lu(idx, 'reseau.bin', 'paquet')]).then(function (x) {
      if (!GG.sim.route) delete M.moteur[cle];                  // la pièce n’est pas arrivée : on la redemandera
      return { reseau: x[1], route: GG.sim.route ? GG.sim.route.creer(x[1], idx) : null };
    });
    M.moteur = {}; M.moteur[cle] = p;
    p.catch(function () { delete M.moteur[cle]; });
    return p;
  }
  function lieu(idx, id) { var i; for (i = 0; i < (idx.lieux || []).length; i++) if (idx.lieux[i].id === id) return idx.lieux[i]; return null; }
  /* où l’on va passer : exact avec le réseau en main, approché sans lui */
  function trace(idx, o, route) {
    var m = o.mission, P = null, pts = [], q, s, l, c, L;
    if (m && route && GG.sim.missionsVoiture && GG.sim.missionsVoiture.trajet) { try { P = GG.sim.missionsVoiture.trajet(m, route); } catch (e) { P = null; } }
    if (o.parcours) P = o.parcours;
    if (P) {
      s = {};
      for (q = 0; q < P.long; q += 60) { P.lire(q, s); pts.push({ x: s.x, z: s.z, q: q }); }
      P.lire(P.long, s); pts.push({ x: s.x, z: s.z, q: P.long });
      return { points: pts, parcours: P };
    }
    if (m && m.trajet && o.trace && o.trace.length) return { points: o.trace, parcours: null };
    if (m && m.trajet) {                                        // en attendant : les lieux nommés, en ligne droite
      l = (m.trajet.par || [m.trajet.de, m.trajet.a]).map(function (r) { return lieu(idx, r && r.lieu || r) || (r && isFinite(r.x) ? r : null); }).filter(Boolean);
      l.forEach(function (p, i) {
        var a = l[i - 1] || p, n = Math.ceil(Math.sqrt((p.x - a.x) * (p.x - a.x) + (p.z - a.z) * (p.z - a.z)) / 100), k;
        for (k = 1; k <= n; k++) pts.push({ x: a.x + (p.x - a.x) * k / n, z: a.z + (p.z - a.z) * k / n, q: (pts.length ? pts[pts.length - 1].q : 0) + 125 });
        if (!n) pts.push({ x: p.x, z: p.z, q: 0 });
      });
    }
    c = m && m.carte;
    if (!pts.length && c && isFinite(c.x)) for (q = 0; q < 12; q++) pts.push({ x: c.x + 0.6 * (c.r || 0) * Math.sin(q * Math.PI / 6), z: c.z - 0.6 * (c.r || 0) * Math.cos(q * Math.PI / 6), q: q * 100 });
    if (!pts.length) {                                          // conduite libre : autour du départ
      L = o.libre || {}; if (typeof L === 'string') L = { lieu: L };
      L = isFinite(L.x) ? L : lieu(idx, L.lieu || L.depart || (m && m.depart && m.depart.lieu) || 'col-eze') || (idx.lieux || [])[0] || { x: idx.zone.x0 + idx.zone.l / 2, z: idx.zone.z0 + idx.zone.h / 2 };
      pts.push({ x: L.x, z: L.z, q: 0 });
    }
    return { points: pts, parcours: null };
  }
  /* le lecteur de routes, seulement s’il ne coûte aucun téléchargement ; ni un rechargement de la page, quand l’appli vient de changer de version :
     cela attend « Démarrer » (scripts(), dans charge.js) */
  function moteurSiLa(idx, deja) { return deja[adresse(idx, 'reseau.bin')] && (GG.sim.route || !GG.versionNeuve) ? moteur(idx).catch(function () { return null; }) : Promise.resolve(null); }

  /* les morceaux du menu qui manquent encore à ce téléphone : l’un arrive avec le menu, l’autre au retour de la route */
  function musique() {
    var S = GG.musique, R = GG.reglages;
    if (!S || !R || !R.get('son') || !R.get('musique')) return Promise.resolve(0);
    return Promise.all(Object.keys(MUSIQUE).map(function (p) {
      return Promise.resolve().then(function () { return S.etat().piste === p || caches.match('audio/musique/' + p + '.m4a'); }).then(function (la) { return la ? 0 : MUSIQUE[p]; }, function () { return MUSIQUE[p]; });
    })).then(function (l) { return l.reduce(function (s, n) { return s + n; }, 0); });
  }
  function poids(o) {
    o = o || {};
    return Promise.all([index(), ch().poids('voiture'), musique()]).catch(function (e) { throw e && e.code === 'hors-ligne' ? manqueReseau(0) : e; }).then(function (x) {
      var idx = x[0], socle = x[1];
      return rayon().then(function (deja) {
        return moteurSiLa(idx, deja).then(function (mt) {
          var b = besoins(idx, trace(idx, o, mt && mt.route).points), l = commun(idx, o.voiture || (o.mission && o.mission.voiture) || AUTOS[0]).concat(b.depart);
          // sans réseau, ce dont on peut se passer ne se réclame pas : une route entière sur le téléphone se prend tout de suite
          var c = { octets: total(idx, l), manquants: total(idx, manque(idx, horsLigne() ? l.filter(function (n) { return !facultatif(n); }) : l, deja)) }, loin = total(idx, manque(idx, b.chemin, deja));
          return { octets: socle.octets + c.octets, manquants: socle.manquants + c.manquants, socle: { octets: socle.octets, manquants: socle.manquants }, corniche: c,
            chemin: loin, enRoute: loin + total(idx, manque(idx, b.suite, deja)), suite: total(idx, manque(idx, Object.keys(idx.fichiers), deja)) - c.manquants, musique: x[2], estime: !(mt && mt.route) };
        });
      });
    });
  }
  function pret(o) {
    return Promise.all([ch().pret('voiture'), indexGarde(), rayon()]).then(function (x) {
      var idx = x[1], deja = x[2], l;
      if (!x[0] || !idx) return false;
      l = commun(idx, o ? o.voiture || (o.mission && o.mission.voiture) || AUTOS[0] : '').filter(function (c) { return !facultatif(c); });
      if (manque(idx, l, deja).length) return false;
      if (!o) return true;
      return moteurSiLa(idx, deja).then(function (mt) {
        var b = besoins(idx, trace(idx, o, mt && mt.route).points);
        return !manque(idx, b.depart.concat(b.chemin), deja).length;
      });
    }).catch(function () { return false; });
  }

  /* ---------- ouvrir ---------- */
  function ouvrir(o) {
    o = o || {};
    var voiture = o.voiture || (o.mission && o.mission.voiture) || AUTOS[0], signal = o.signal;
    M.toute = !!o.toute;
    var donc = barreDe(o.progres);

    function avec(idx, tel) {
      var absents = [], l1 = commun(idx, voiture), manquants = 0, premier = 0, mt, b, tr, deja, coupe;
      function barre(recu) { donc(coupe * Math.min(1, (premier + recu) / Math.max(1, manquants)), manquants ? 'La route se télécharge…' : 'On déplie la carte…', manquants ? { octets: Math.min(premier + recu, manquants), total: manquants } : undefined); }
      /* les bruits enregistrés ne retiennent personne : le reste là, ils ont encore PATIENCE pour finir ; ensuite on part sans eux. Ils se rangent en
         arrivant, et la voiture les prend en roulant (voiture-jeu.js) */
      function avecBruits(l) {
        var s = l.filter(bruits), recu = [0, 0], la = {}, parti = false, tard;
        function o(i) { return { signal: signal, facultatif: facultatif, absents: absents, surUn: function (c) { la[c] = true; }, surOctets: function (n) { recu[i] = n; if (!parti) barre(recu[0] + recu[1]); } }; }
        if (!s.length) return lot(idx, l, 4, o(0));
        tard = lot(idx, s, 2, o(1)); tard.catch(rien);
        return lot(idx, l.filter(function (c) { return !bruits(c); }), 3, o(0)).then(function () {
          return Promise.race([tard, new Promise(function (oui) {
            var t0 = Date.now(), vu = t0, n = recu[1], h = setInterval(function () { var t = Date.now(); if (recu[1] !== n) { n = recu[1]; vu = t; } if (parti || t - t0 >= PATIENCE || t - vu >= Math.min(3000, PATIENCE)) { clearInterval(h); oui(); } }, 100);
            tard.then(function () { clearInterval(h); }, function () { clearInterval(h); });
          })]);
        }).then(function () { parti = true; s.forEach(function (c) { if (!la[c] && absents.indexOf(c) === -1) absents.push(c); }); });
      }
      return rayon().then(function (r) {
        deja = r;
        // en premier le réseau routier : lui seul dit exactement ce qu’il faut d’autre. En attendant, le poids est estimé
        b = besoins(idx, trace(idx, o, null).points);
        manquants = total(idx, manque(idx, l1.concat(b.depart), deja)); coupe = manquants ? 0.85 : 0.3;
        barre(0);
        return lot(idx, manque(idx, ['reseau.bin'], deja), 1, { signal: signal, surOctets: barre });
      }).then(function () { return moteur(idx); }).then(function (x) {
        verifieArret(signal);
        mt = x;
        tr = trace(idx, o, mt.route); b = besoins(idx, tr.points);
        if (tel) b.depart = b.depart.concat(b.chemin);                          // sans réseau, il faut tout le trajet
        premier = deja[adresse(idx, 'reseau.bin')] ? 0 : idx.fichiers['reseau.bin'];
        var l = manque(idx, l1.concat(b.depart).filter(function (c) { return c !== 'reseau.bin'; }), deja);
        manquants = premier + total(idx, l);
        if (!l.length) coupe = Math.min(coupe, 0.3);
        if (!l.length) return null;
        if (tel) { l = l.filter(function (c) { return !facultatif(c); }); if (l.length) throw manqueReseau(total(idx, l)); return null; }
        return avecBruits(l);
      }).then(function () {
        var noms = l1.filter(function (c) { return /^mat\/.+\.webp$/.test(c); }), res = {}, faits = 0, i = 0;
        verifieArret(signal);
        if (M.garde !== idx) adopte(idx);
        donc(coupe, 'On prépare le bitume…');
        function une() {                                                        // deux images à la fois : jamais trente décodages d’un coup
          if (i >= noms.length) return Promise.resolve();
          var c = noms[i++];
          return lu(idx, c, 'image').then(function (im) { res[c.slice(4, -5)] = im; verifieArret(signal); donc(coupe + (1 - coupe) * ++faits / (noms.length + 2), 'On prépare le bitume…'); return une(); });
        }
        return Promise.all([lu(idx, 'relief32.bin', 'paquet'), idx.fichiers['mat/mat.json'] ? lu(idx, 'mat/mat.json', 'json') : null, une(), une()]).then(function (y) {
          var d = donnees(idx, mt, y[0], y[1], res, tr.parcours);
          d.absents = absents;
          M.ouvert = { idx: idx, ordre: b.depart.concat(b.chemin, b.suite) };
          if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.persist) { try { navigator.storage.persist().catch(rien); } catch (e) {} }        // « ne pas effacer quand la place manque »
          donc(1, 'Prêt');
          return d;
        });
      });
    }
    function repli(e, garde, idx) {
      // une version plus récente n’a pas pu arriver, mais celle du téléphone suffit : on roule avec
      if ((e && (e.code === 'annule' || e.code === 'place')) || !garde || garde === idx) throw e && e.code ? e : manqueReseau(0);
      M.neuf = null;
      return avec(garde, true).catch(function () { throw e && e.code ? e : manqueReseau(0); });
    }
    return Promise.all([index(), indexGarde()]).then(function (x) {
      return avec(x[0], horsLigne()).catch(function (e) {
        if (!e || e.code !== 'change') return repli(e, x[1], x[0]);
        M.neuf = null;                                                          // le site a changé entre-temps : une seconde chance, avec la nouvelle table
        return index().then(function (neuf) { return neuf === x[0] ? repli(e, x[1], x[0]) : avec(neuf, false).catch(function (e2) { return repli(e2, x[1], neuf); }); });
      });
    });
  }
  function presse(p) { urgents++; function fin() { urgents--; } p.then(fin, fin); return p; }
  function donnees(idx, mt, relief32, mat, matieres, parcours) {
    function nomme(f) { return idx.fichiers[f] ? f : 'voitures/' + f; }
    var d = {
      index: idx, reseau: mt.reseau, route: mt.route, relief32: relief32, mat: mat, matieres: matieres, parcours: parcours, absents: [],
      lire: function (chemin, genre) { return presse(lu(idx, nomme(chemin), genre === 'image' || genre === 'json' || genre === 'paquet' ? genre : 'bin')); },        // « paquet » : déplié hors du fil principal
      image: function (chemin) { return d.lire(chemin, 'image'); },
      secteur: function (cle) {
        if (M.secteurs[cle]) return M.secteurs[cle];
        if (!idx.secteurs[cle]) return Promise.reject(erreur('absent', 'Secteur inconnu\u00a0: ' + cle));
        var p = presse(Promise.all([lu(idx, 's/' + cle + '.bin', 'paquet'), idx.fichiers['b/' + cle + '.bin'] ? lu(idx, 'b/' + cle + '.bin', 'paquet') : null]).then(function (x) { return { s: x[0], b: x[1] }; }));
        function fini() { delete M.secteurs[cle]; }                             // rien n’est gardé en mémoire : c’est au paysage de tenir ses secteurs
        M.secteurs[cle] = p; p.then(fini, fini);
        return p;
      }
    };
    return d;
  }

  /* ---------- le reste de la côte ---------- */
  function secteursFaits(idx, deja) {
    var n = 0, cle;
    for (cle in idx.secteurs) {
      if (!manque(idx, parties(idx, cle).concat(idx.secteurs[cle].map(function (t) { return 'sol/' + t + '.webp'; }).filter(function (c) { return idx.fichiers[c]; })), deja).length) n++;
    }
    return n;
  }
  /* tout, dans l’ordre utile : le trajet en cours, le commun, les secteurs un par un, les voitures */
  function toute(idx) {
    var l = (M.ouvert && M.ouvert.idx === idx ? M.ouvert.ordre : []).concat(commun(idx, '')), cle, vu = {};
    for (cle in idx.secteurs) l = l.concat(parties(idx, cle), idx.secteurs[cle].map(function (t) { return 'sol/' + t + '.webp'; }));
    return l.concat(Object.keys(idx.fichiers)).filter(function (c) { if (vu[c] || !idx.fichiers[c]) return false; vu[c] = true; return true; });
  }
  function courant() { return M.ouvert ? Promise.resolve(M.ouvert.idx) : index(); }
  function etat() {
    return Promise.all([courant(), rayon(), ch().poids('voiture')]).then(function (x) {
      var idx = x[0], deja = x[1], socle = { octets: x[2].octets, manquants: x[2].manquants }, tous = Object.keys(idx.fichiers), m = manque(idx, tous, deja), n = Object.keys(idx.secteurs).length, f = secteursFaits(idx, deja), v = {};
      AUTOS.forEach(function (a) { var l = tous.filter(function (c) { return auto(c) === a; }); v[a] = l.length > 0 && !manque(idx, l, deja).length; });
      return { secteurs: { faits: f, total: n }, voitures: v, octets: total(idx, tous), manquants: total(idx, m), socle: socle, complet: !m.length && !socle.manquants,
        // « 19 secteurs sur 19 » laisserait croire que tout est là, quand il manque des voitures ou, après une mise à jour, leurs bruits
        texte: !m.length && !socle.manquants ? 'Toute la côte est sur ce téléphone.' : 'Hors ligne\u00a0: ' + (f < n || !m.length ? f + (f > 1 ? ' secteurs sur ' : ' secteur sur ') + n : 'toutes les routes, mais ' + (m.every(bruits) ? 'pas encore les vrais bruits de toutes les voitures' : 'pas encore toutes les voitures')) };
    });
  }
  function tient() { if (M.plein) throw erreur('place', 'Il n’y a plus assez de place sur ce téléphone pour garder toute la côte.'); }
  function toutGarder(o) {
    o = o || {};
    if (!o.force && ch().connexionLente()) return etat().then(function (e) { return { faits: e.secteurs.faits, total: e.secteurs.total, attend: true }; });
    return Promise.all([courant(), rayon(), ch().poids('voiture')]).then(function (x) {
      var idx = x[0], deja = x[1], socle = x[2].manquants, l = toute(idx), t = total(idx, l) + socle, reste = manque(idx, l, deja), avant = t - socle - total(idx, reste), n = Object.keys(idx.secteurs).length, s = 0;
      function dit(recu) { if (o.progres) o.progres(t ? Math.min(1, (avant + recu) / t) : 1, 'Toute la côte se télécharge…', { octets: avant + recu, total: t }); }
      dit(0);
      // le socle d’abord : sans lui, aucune route ne s’ouvre
      return (socle ? ch().garder('voiture', { signal: o.signal, progres: function (k) { s += k; dit(Math.min(s, socle)); } }) : Promise.resolve()).then(function () {
        return lot(idx, reste, o.force ? 3 : 1, { signal: o.signal, surOctets: function (recu) { dit(socle + recu); }, douce: true });
      }).then(tient).then(function () { return adopte(idx); }).then(tient).then(function () { return { faits: n, total: n }; });
    }).catch(function (e) { // de quoi rouler est souvent déjà là : on ne dit pas que la route manque
      if (horsLigne() && (!e || !e.code || e.code === 'hors-ligne')) throw erreur('hors-ligne', 'Vous êtes hors ligne\u00a0: relancez le téléchargement quand le réseau sera revenu. Ce qui est déjà arrivé est gardé.');
      throw e && e.code ? e : manqueReseau(0);
    });
  }
  /* pendant que l’on roule : un fichier à la fois, et seulement quand rien d’urgent n’est demandé. Safari ne dit pas si l’on est en Wi-Fi :
     sans l’accord du joueur, on s’en tient alors au trajet et à ses alentours */
  function arreteCalme() { if (calme) { calme.mort = true; clearTimeout(calme.h); calme = null; } }
  function auCalme(ms) {
    arreteCalme();
    if (ms < 0 || ch().connexionLente() || typeof caches === 'undefined') return;
    var moi = calme = { mort: false, h: 0 }, l = null, idx, echecs = 0;
    function dans(t) { if (!moi.mort) moi.h = setTimeout(suite, t); }
    function suite() {
      if (moi.mort) return;
      if (urgents > 0) { dans(400); return; }
      if (horsLigne()) { l = null; dans(20000); return; }
      if (!l) {
        Promise.all([courant(), rayon()]).then(function (x) { idx = x[0]; l = manque(idx, M.toute || ch().connexionLibre() ? toute(idx) : M.ouvert ? M.ouvert.ordre : [], x[1]); if (l.length) dans(0); else moi.mort = true; }, function () { dans(20000); });
        return;
      }
      if (!l.length || M.plein) { moi.mort = true; return; }
      contenu(idx, l[0], { douce: true }).then(function () { l.shift(); echecs = 0; dans(120); }, function (e) {
        if (e && e.code === 'change' || ++echecs > 5) { moi.mort = true; return; }
        l.push(l.shift()); dans(5000 * echecs);
      });
    }
    dans(ms == null ? 8000 : ms);
  }

  function liberer() {
    oublier();
    return typeof caches === 'undefined' ? Promise.resolve(false) : caches.delete(CACHE).catch(function () { return false; });
  }

  /* ---------- le socle et Corniche, une seule barre ---------- */
  function jeu(o) {
    o = o || {};
    var donc = barreDe(o.progres);
    donc(0, 'On cherche les clés…');
    return poids(o).catch(function () { return null; }).then(function (p) {
      verifieArret(o.signal);
      var ms = p ? p.socle.manquants : 0, mc = p ? p.corniche.manquants : 0, k = ms + mc ? Math.max(0.15, Math.min(0.85, ms / (ms + mc))) : 0.55, tout = ms + mc;
      return ch().jeu('voiture', { signal: o.signal, progres: function (part, texte, d) { donc(k * part, part >= 1 || /hangar/.test(texte) ? 'On cherche les clés…' : texte, d && tout ? { octets: Math.min(d.octets, tout), total: tout } : d); } }).catch(function (e) { throw e && e.code === 'hors-ligne' ? manqueReseau(tout) : e; }).then(function (socle) {
        return ouvrir({ mission: o.mission, libre: o.libre, voiture: o.voiture, parcours: o.parcours, trace: o.trace, toute: o.toute, signal: o.signal, progres: function (part, texte, d) {
          donc(k + (1 - k) * part, texte, d ? { octets: ms + d.octets, total: ms + d.total } : d);
        } }).then(function (d) { return { donnees: socle, corniche: d }; });
      });
    });
  }

  var chargeVoiture = {
    _patience: function (ms) { var a = PATIENCE; PATIENCE = ms; return a; },          // pour les essais ; rend celle d’avant
    // tant que l’un des deux dure, l’appli ne se recharge pas pour changer de version
    jeu: function (o) { return ch().tenir(jeu(o)); }, toutGarder: function (o) { return ch().tenir(toutGarder(o)); },
    plein: function () { return M.plein || !!(ch().plein && ch().plein()); },
    index: index, poids: poids, pret: pret, ouvrir: ouvrir, auCalme: auCalme, etat: etat, liberer: liberer, oublier: oublier, CACHE: CACHE, AUTOS: AUTOS,
    _besoins: besoins, _commun: commun, _trace: trace, _toute: toute, _total: total, _adresse: adresse, _morceaux: MUSIQUE, _musique: musique
  };
  oublier();
  GG.sim.chargeVoiture = chargeVoiture;
  if (typeof module !== 'undefined' && module.exports) module.exports = chargeVoiture;
})(typeof self !== 'undefined' ? self : globalThis);
