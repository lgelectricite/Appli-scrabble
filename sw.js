/* Service worker : rend l'application utilisable entièrement hors ligne.
   - Les listes de mots (dictionnaire 3,4 Mo, mots courants 0,5 Mo) vivent
     dans leur propre cache : elles ne sont PAS retéléchargées à chaque mise
     à jour de l'application (seulement quand DICO change).
   - La page (index.html) est prise sur le réseau d'abord quand il y en a,
     pour qu'une nouvelle version s'affiche vite ; le cache prend le relais
     hors ligne. Tout le reste : cache d'abord.
   - Les sons (bruitages et musiques d'ambiance) ont eux aussi leur cache :
     les bruitages sont installés d'office, chaque musique est gardée dès
     qu'elle a été écoutée (ou préchargée), puis sert hors ligne.
   - Les jeux 3D : le décor (data/cote-azur/), les postes de pilotage
     (data/cockpits/, table poids.json) et la bibliothèque 3D ont leur
     cache, TROISD, rempli au premier vol par js/sim/charge.js (avec une vraie
     progression) et conservé d'une version de l'appli à l'autre. Chaque
     fichier y porte sa version dans son adresse (?v=version-octets, d'après
     monde.json) : pour mettre le décor à jour, il suffit de publier les
     nouveaux fichiers et leur monde.json ; seuls ceux qui ont changé de
     taille sont repris (augmenter « version » dans monde.json pour tout
     reprendre). Ne changer le nom du cache que si sa forme change.
   - Corniche (data/corniche/) a le sien, CORNICHE, rempli de la même façon par
     js/sim/voiture-charge.js, d'après data/corniche/corniche.json.
   - Crampons (quads et buggys) aussi : ses terrains et ses véhicules (data/quad/,
     table quad.json) vont dans QUAD, rempli par js/sim/quad-charge.js.
   - L'Europe du jeu d'avion (data/europe/) a le sien, EUROPE. js/sim/europe.js
     y range et en retire lui-même (il tient un plafond) : ici, on n'y écrit rien. */
// un numéro plus grand à chaque publication, même pour revenir en arrière :
// une version plus ancienne est refusée (voir pasEnArriere)
var CACHE = 'gggames-v86';
var TROISD = 'gggames-3d-1';
var TROISD_RE = /\/(data\/(cote-azur|cockpits)\/.+|vendor\/three\.min\.js)$/;
var CORNICHE = 'gggames-corniche-1';
var CORNICHE_RE = /\/data\/corniche\/.+/;
var QUAD = 'gggames-quad-1';
var QUAD_RE = /\/data\/quad\/.+$/;
var EUROPE = 'gggames-europe-1';
var EUROPE_RE = /\/data\/europe\/.+/;
// fichiers légers des jeux 3D : gardés avec l'appli ; un fichier pas encore
// publié (404) n'empêche pas l'installation, mais un serveur qui flanche si :
// mieux vaut garder l'ancienne version entière qu'une nouvelle à trous
var LEGERS = [
  'js/sim/outils.js',
  'js/sim/inclinaison.js',
  'js/sim/europe.js',
  'js/sim/europe-sol.js',
  'js/sim/monde.js',
  'js/sim/decor.js',
  'js/sim/decor-aeroports.js',
  'js/sim/decor-quartiers.js',
  'js/sim/ecran.js',
  'js/sim/commandes.js',
  'js/sim/messages.js',
  'js/sim/sons.js',
  'js/sim/avion-vol.js',
  'js/sim/avion-systemes.js',
  'js/sim/avion-meteo.js',
  'js/sim/avion-pilote.js',
  'js/sim/navigation.js',
  'js/sim/carte.js',
  'js/sim/avion-urgences.js',
  'js/sim/avion-modeles.js',
  'js/sim/cockpit-cadrans.js',
  'js/sim/cockpit-amphibie.js',
  'js/sim/cockpit.js',
  'js/sim/avion-console.js',
  'js/sim/avion-ralenti.js',
  'js/sim/avion-jeu.js',
  'js/sim/voiture-charge.js',
  'js/sim/voiture-route.js',
  'js/sim/voiture-conduite.js',
  'js/sim/voiture-trafic.js',
  'js/sim/voiture-matieres.js',
  'js/sim/voiture-paysage.js',
  'js/sim/voiture-rue.js',
  'js/sim/voiture-modeles.js',
  'js/sim/voiture-missions.js',
  'js/sim/voiture-jeu.js',
  'img/avion-tuile.webp',
  'img/voiture-tuile.webp',
  'img/avion-haut.webp',
  'img/avion-titre.webp',
  'img/avion-cigale.webp',
  'img/avion-mistral.webp',
  'img/avion-pelican.webp',
  'img/avion-comete.webp',
  'img/avion-zenith.webp',
  'img/avion-ch-ecole.webp',
  'img/avion-ch-utile.webp',
  'img/avion-ch-sensations.webp',
  'img/avion-ch-sangfroid.webp',
  'img/avion-ch-ligne.webp',
  'img/avion-ch-imprevus.webp',
  'img/avion-ch-urgences.webp',
  'img/avion-ch-maitrise.webp',
  // Crampons : les mêmes noms que dans IMAGES de js/games/quad.js, et des fichiers présents (tests/test_quad.js le vérifie dans les deux sens)
  'img/quad-tuile.webp',
  'img/quad-affiche.webp',
  'img/quad-barnabe.webp',
  'img/quad-esterel.webp',
  'img/quad-esteron.webp',
  'img/quad-sanglier.webp',
  'img/quad-grillon.webp',
  'img/quad-sauterelle.webp',
  'img/quad-tarasque.webp',
  'js/sim/quad-relief.js',
  'js/sim/quad-images.js',
  'js/sim/quad-sol.js',
  'js/sim/quad-physique.js',
  'js/sim/quad-fenetre.js',
  'js/sim/quad-ponts.js',
  'js/sim/quad-maisons.js',
  'js/sim/quad-ciel.js',
  'js/sim/quad-photo.js',
  'js/sim/quad-decor.js',
  'js/sim/quad-effets.js',
  'js/sim/quad-nature.js',
  'js/sim/quad-modeles.js',
  'js/sim/quad-missions.js',
  'js/sim/quad-carte.js',
  'js/sim/quad-sons.js',
  'js/sim/quad-ensemble.js',
  'js/sim/quad-salon.js',
  'js/sim/quad-finesse.js',
  'js/sim/quad-jeu.js'
];
var DICO = 'gggames-dico-2';
var DICO_URLS = ['data/mots.txt', 'data/mots-courants.txt'];
var DICO_RE = /\/data\/(mots|mots-courants)\.txt$/;
var AUDIO = 'gggames-audio-1';
var AUDIO_RE = /\/audio\/(sfx\/[a-z-]+-\d+\.wav|musique\/[a-z-]+\.m4a)$/;
// bruitages enregistrés : famille -> nombre de variantes (voir js/sfx.js)
var BRUITAGES = { 'bois-pose': 4, 'carte-glisse': 5, 'carte-pose': 4, 'carte-pousse': 3, 'cartes-eventail': 2, 'cartes-melange': 1, 'de-lancer': 4, 'des-lancer': 3, 'des-secouer': 2, 'jeton-pose': 3, 'jetons-choc': 3, 'jetons-main': 3, 'jetons-pile': 4, 'metal-touche': 3, 'plastique-tombe': 4 };
var AUDIO_URLS = [];
Object.keys(BRUITAGES).forEach(function (f) {
  for (var i = 1; i <= BRUITAGES[f]; i++) AUDIO_URLS.push('audio/sfx/' + f + '-' + i + '.wav');
});

var ASSETS = [
  './',
  'index.html',
  'manifest.webmanifest',
  'css/style.css',
  'css/games/mots.css',
  'css/games/p4.css',
  'css/games/morpion.css',
  'css/games/pendu.css',
  'css/games/bac.css',
  'css/games/bataille.css',
  'css/games/yams.css',
  'css/games/cochon.css',
  'css/games/memory.css',
  'css/games/sudoku.css',
  'css/games/meles.css',
  'css/games/motus.css',
  'css/games/croises.css',
  'css/games/fleches.css',
  'css/games/imposteur.css',
  'css/games/quiz.css',
  'css/games/huit.css',
  'css/games/cartes.css',
  'css/games/casino.css',
  'css/games/poker.css',
  'css/games/blackjack.css',
  'css/games/solitaire.css',
  'css/games/bonbons.css',
  'css/games/manoir.css',
  'css/games/chat.css',
  'css/games/avion.css',
  'css/games/avion-console.css',
  'css/games/voiture.css',
  'css/games/quad.css',
  'css/games/quad-salon.css',
  'vendor/fonts/fredoka-latin-var.woff2',
  'vendor/fonts/fredoka-latin-ext-var.woff2',
  'vendor/fonts/nunito-latin-var.woff2',
  'vendor/fonts/nunito-latin-ext-var.woff2',
  'vendor/fonts/fraunces-latin-400.woff2',
  'vendor/fonts/fraunces-latin-700.woff2',
  'vendor/qrcode.js',
  'vendor/jsQR.js',
  'js/scrabble.js',
  'js/ai.js',
  'js/ai-worker.js',
  'js/net.js',
  'js/games/registry.js',
  'js/fx.js',
  'js/sfx.js',
  'js/games/cartes.js',
  'js/online.js',
  'js/claude.js',
  'js/wallet.js',
  'js/games/motscourants.js',
  'js/games/p4.js',
  'js/games/morpion.js',
  'js/games/pendu.js',
  'js/games/bac.js',
  'js/games/bataille.js',
  'js/games/yams.js',
  'js/games/cochon.js',
  'js/games/memory.js',
  'js/games/sudoku.js',
  'js/games/meles.js',
  'js/games/motus.js',
  'js/games/croises.js',
  'js/games/fleches-data.js',
  'js/games/fleches.js',
  'js/games/imposteur.js',
  'js/games/quiz-plus.js',
  'js/games/quiz.js',
  'js/games/proche.js',
  'js/games/huit.js',
  'js/games/poker.js',
  'js/games/blackjack.js',
  'js/games/solitaire.js',
  'js/games/bonbons.js',
  'js/games/manoir.js',
  'js/games/chat.js',
  'js/sim/charge.js',
  'js/games/avion.js',
  'js/games/voiture.js',
  'js/sim/quad-charge.js',
  'js/games/quad.js',
  'js/app.js',
  'icons/favicon.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon-maskable-512.png'
];

// quelques minutes après une publication, un serveur en retard peut encore
// rendre l'ancienne version : on n'y redescend jamais (l'appli irait et
// viendrait de l'une à l'autre, en se rechargeant à chaque fois)
function pasEnArriere() {
  return caches.keys().then(function (keys) {
    keys.forEach(function (key) {
      var m = /^gggames-v(\d+)$/.exec(key);
      if (m && +m[1] > +CACHE.replace(/\D/g, '')) throw new Error('une version plus récente est déjà là : ' + key);
    });
  });
}

// remplir la réserve de cette version. Interrompue (réseau trop lent, appli
// refermée), l'installation reprend où elle en était : ce qui est déjà rangé l'a
// été par cette même version. cache:'reload' contourne le cache HTTP du
// navigateur : elle embarque toujours des fichiers frais, jamais d'anciens
function remplir(liste, facultatif) {
  return caches.open(CACHE).then(function (cache) {
    return Promise.all(liste.map(function (u) {
      return cache.match(u).then(function (deja) {
        if (deja) return null;
        return fetch(new Request(u, { cache: 'reload' })).then(function (r) {
          if (r.ok) return cache.put(u, r);
          if (!facultatif || r.status !== 404) throw new Error(u + ' : ' + r.status);
        });
      });
    }));
  });
}

self.addEventListener('install', function (event) {
  event.waitUntil(
    pasEnArriere().then(function () { return Promise.all([
      remplir(ASSETS),
      remplir(LEGERS, true),
      caches.open(AUDIO).then(function (cache) {
        return Promise.all(AUDIO_URLS.map(function (u) {
          return cache.match(u).then(function (deja) {
            if (deja) return null;
            return cache.add(new Request(u, { cache: 'reload' }));
          });
        }));
      }),
      caches.open(DICO).then(function (cache) {
        return Promise.all(DICO_URLS.map(function (u) {
          return cache.match(u).then(function (deja) {
            if (deja) return null;
            return cache.add(new Request(u, { cache: 'reload' }));
          });
        }));
      })
    ]); }).then(function () {
      return caches.open(CACHE);
    }).then(function (cache) {
      return cache.keys();
    }).then(function (la) {
      // deux publications coup sur coup : la version d'avant, qui prenait la main
      // pendant ce temps, a pu effacer cette réserve. On ne prend pas la main avec
      // une réserve trouée : l'installation recommencera à la prochaine ouverture
      if (la.length < ASSETS.length) throw new Error('réserve effacée pendant l’installation');
      return self.skipWaiting();
    })
  );
});

// « quelle version sert cette page ? » (js/app.js, versionServie)
self.addEventListener('message', function (event) {
  if (event.data && event.data.t === 'version' && event.ports[0]) event.ports[0].postMessage(CACHE);
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys().then(function (keys) {
      return Promise.all(keys.map(function (key) {
        var m = /^gggames-v(\d+)$/.exec(key);
        if (m && +m[1] > +CACHE.replace(/\D/g, '')) return null; // la version suivante s'installe déjà : sa réserve est à elle
        if (key !== CACHE && key !== DICO && key !== AUDIO && key !== TROISD && key !== CORNICHE && key !== QUAD && key !== EUROPE) return caches.delete(key);
      }));
    }).then(function () {
      return self.clients.claim();
    })
  );
});

function estLaPage(url) {
  return url.origin === self.location.origin &&
    (url.pathname.slice(-1) === '/' || /\/index\.html$/.test(url.pathname));
}

// Un fichier de l'appli absent de sa réserve (la page est déjà celle de la version suivante, qui en a ajouté un) : sur un réseau connecté mais
// muet, un script ou une feuille de style attendus sans limite laisseraient l'écran blanc. Dix secondes sans un mot, et la page s'en passe.
function bientot(demande, url) {
  if (url.origin !== self.location.origin) return fetch(demande);
  return new Promise(function (oui, non) {
    var t = setTimeout(function () { non(new Error('réseau muet : ' + url.pathname)); }, 10000);
    fetch(demande).then(function (r) { clearTimeout(t); oui(r); }, function (e) { clearTimeout(t); non(e); });
  });
}

self.addEventListener('fetch', function (event) {
  if (event.request.method !== 'GET') return;
  var url = new URL(event.request.url);
  // les listes de mots : leur cache à elles
  var m = url.origin === self.location.origin && url.pathname.match(DICO_RE);
  if (m) {
    var cle = 'data/' + m[1] + '.txt';
    event.respondWith(
      caches.open(DICO).then(function (cache) {
        return cache.match(cle).then(function (hit) {
          if (hit) return hit;
          return fetch(event.request).then(function (resp) {
            if (resp.ok) cache.put(cle, resp.clone());
            return resp;
          });
        });
      })
    );
    return;
  }
  // bruitages et musiques : leur cache à eux, gardé d'une version à l'autre
  var a = url.origin === self.location.origin && url.pathname.match(AUDIO_RE);
  if (a) {
    var cleAudio = 'audio/' + a[1];
    event.respondWith(
      caches.open(AUDIO).then(function (cache) {
        return cache.match(cleAudio).then(function (hit) {
          if (hit) return hit;
          return fetch(cleAudio).then(function (resp) {
            if (resp.ok && resp.status === 200) cache.put(cleAudio, resp.clone());
            return resp;
          });
        });
      })
    );
    return;
  }
  // jeux 3D : le chargeur (js/sim/charge.js) range lui-même ce qu'il télécharge,
  // on ne touche pas à ses demandes ; pour les autres, son cache d'abord
  var corniche = CORNICHE_RE.test(url.pathname), quad = QUAD_RE.test(url.pathname), europe = EUROPE_RE.test(url.pathname);
  if (url.origin === self.location.origin && (corniche || quad || europe || TROISD_RE.test(url.pathname))) {
    if (event.request.headers.get('x-gg-charge')) return;
    event.respondWith(caches.open(corniche ? CORNICHE : quad ? QUAD : europe ? EUROPE : TROISD).then(function (cache) {
      var table = /\/(monde|poids|corniche|quad|europe)\.json$/.test(url.pathname);
      return cache.match(event.request, { ignoreSearch: !url.search }).then(function (hit) {
        if (hit && !table) return hit;
        return fetch(event.request).then(function (resp) {
          // seules les adresses qui portent une version se gardent ; l'Europe tient ses comptes elle-même
          if (resp.ok && resp.status === 200 && !europe && url.searchParams.has('v')) cache.put(event.request, resp.clone());
          return resp;
        }, function (e) {
          return hit || cache.match(event.request, { ignoreSearch: true }).then(function (vieux) {
            if (vieux) return vieux;
            throw e;
          });
        });
      });
    }));
    return;
  }
  // la page : réseau d'abord (délai court), cache sinon
  if (estLaPage(url)) {
    event.respondWith(new Promise(function (resolve) {
      var fini = false;
      var secours = function () {
        if (fini) return;
        fini = true;
        caches.match('index.html').then(function (c) {
          resolve(c || fetch(event.request));
        });
      };
      var t = setTimeout(secours, 2500);
      fetch(event.request).then(function (resp) {
        if (fini) return;
        if (!resp.ok) { clearTimeout(t); secours(); return; }
        fini = true;
        clearTimeout(t);
        var copie = resp.clone();
        caches.open(CACHE).then(function (cache) { cache.put('index.html', copie); });
        resolve(resp);
      }).catch(function () { clearTimeout(t); secours(); });
    }));
    return;
  }
  // le cache de l'appli seulement : chercher dans tous ferait parcourir à Chrome,
  // pour chaque fichier, les milliers de tuiles gardées de l'Europe
  event.respondWith(
    caches.open(CACHE).then(function (cache) {
      return cache.match(event.request, { ignoreSearch: true }).then(function (cached) {
        if (cached) return cached;
        return bientot(event.request, url).then(function (resp) {
          // Met en cache les ressources de même origine récupérées en ligne
          if (resp.ok && url.origin === self.location.origin) cache.put(event.request, resp.clone());
          return resp;
        });
      });
    })
  );
});
