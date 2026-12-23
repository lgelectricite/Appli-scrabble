/*
 * Corniche — le chargeur (js/sim/voiture-charge.js), avec un faux réseau et un faux cache mais les vrais fichiers de data/ :
 * poids annoncé, premier téléchargement le plus léger possible, coupure et reprise, hors ligne, mise à jour, fichier abîmé, téléphone plein ;
 * et ce que l’on a ajouté au socle : charge.js (scripts, photos remises à plus tard) et sw.js (cache conservé, demandes laissées passer).
 *
 *   node tests/test_voiture_charge.js
 */
'use strict';
var fs = require('fs'), path = require('path'), vm = require('vm');
var RACINE = path.join(__dirname, '..'), SITE = 'https://essai.test/';
var MO = 1048576;

var ok = 0, rates = [];
function verifie(cond, nom, detail) {
  if (cond) { ok++; console.log('  ok   ' + nom + (detail ? '  (' + detail + ')' : '')); }
  else { rates.push(nom); console.log('  RATE ' + nom + (detail ? '  (' + detail + ')' : '')); }
}
function mo(o) { return (o / MO).toFixed(2).replace('.', ',') + ' Mo'; }

/* ================================================================== un navigateur de poche */
var net = { enLigne: true, recu: 0, demandes: [], coupeApres: Infinity, change: {}, alteres: {} };          // change : contenu servi à la place du vrai fichier
var magasin = {}, plein = false;
function pose(nom, v) { Object.defineProperty(globalThis, nom, { value: v, configurable: true, writable: true }); }
function url(u) { return typeof u === 'string' ? new URL(u, SITE).href : u.url; }
pose('navigator', { get onLine() { return net.enLigne; } });
pose('caches', {
  open: function (nom) {
    var c = magasin[nom] = magasin[nom] || new Map();
    return Promise.resolve({
      match: function (u) { var b = c.get(url(u)); return Promise.resolve(b ? new Response(b) : undefined); },
      put: function (u, r) { if (plein) return Promise.reject(new Error('QuotaExceededError')); return r.blob().then(function (b) { c.set(url(u), b); }); },
      keys: function () { return Promise.resolve(Array.from(c.keys()).map(function (k) { return { url: k }; })); },
      delete: function (u) { return Promise.resolve(c.delete(url(u))); }
    });
  }
});
pose('fetch', function (u, o) {
  var a = url(u), p = new URL(a), nom = decodeURIComponent(p.pathname.slice(1)), corps, i = 0, signal = o && o.signal;
  net.demandes.push({ nom: nom, marque: !!(o && o.headers && o.headers['x-gg-charge']), v: p.searchParams.get('v') });
  if (!net.enLigne) return Promise.reject(new TypeError('Failed to fetch'));
  corps = net.change[nom] || (fs.existsSync(path.join(RACINE, nom)) ? fs.readFileSync(path.join(RACINE, nom)) : null);
  if (!corps) return Promise.resolve(new Response('', { status: 404 }));
  return Promise.resolve(new Response(new ReadableStream({
    pull: function (c) {
      if (signal && signal.aborted) { c.error(new Error('abort')); return; }
      if (!net.enLigne || net.recu > net.coupeApres) { net.enLigne = false; c.error(new TypeError('network error')); return; }
      if (i >= corps.length) { c.close(); return; }
      var m = corps.subarray(i, i + 65536); i += m.length; net.recu += m.length; c.enqueue(new Uint8Array(m));
    }
  }), { headers: { 'content-length': String(corps.length) } }));
});
pose('createImageBitmap', function (b) { return Promise.resolve({ width: 512, height: 512, octets: b.size, close: function () {} }); });
var scripts = [];
pose('document', { baseURI: SITE + 'index.html', createElement: function () { return {}; }, head: { appendChild: function (s) {
  var f = new URL(s.src).pathname.slice(1); scripts.push(f);
  setTimeout(function () {
    if (/three\.min/.test(f)) { globalThis.THREE = {}; s.onload(); return; }
    if (!/outils|voiture-(route|missions|conduite)\.js/.test(f)) { if (fs.existsSync(path.join(RACINE, f))) s.onload(); else s.onerror(); return; }        // le reste ne sert pas ici
    try { require(path.join(RACINE, f)); s.onload(); } catch (e) { s.onerror(); }
  }, 0);
} } });

var charge = require('../js/sim/charge.js'), C = require('../js/sim/voiture-charge.js');
var IDX = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/corniche/corniche.json'), 'utf8'));
var NS = Object.keys(IDX.secteurs).length;
var CLES = { id: 'cles', voiture: 'pitchoun', trajet: { it: 'grande', de: { lieu: 'col-eze', plus: -2400 }, a: 'col-eze', apres: 200 } };
var TOUR = { id: 'tour', voiture: 'farandole', trajet: { it: 'basse' } };
function neuf() { magasin = {}; plein = false; net.enLigne = true; net.recu = 0; net.demandes = []; net.coupeApres = Infinity; net.change = {}; charge.oublier(); C.oublier(); }
function relance() { net.enLigne = true; net.recu = 0; net.demandes = []; net.coupeApres = Infinity; charge.oublier(); C.oublier(); }        // l’appli fermée puis rouverte
function noms() { return Array.from((magasin[C.CACHE] || new Map()).keys()).map(function (u) { return u.replace(SITE + 'data/corniche/', ''); }); }
function erreurDe(p) { return p.then(function () { return null; }, function (e) { return e; }); }

(async function () {
  var p, p2, d, x, e, avant, t, barre, n, vus, i;

  console.log('--- Ce qui a changé dans le socle ---');
  var sw = fs.readFileSync(path.join(RACINE, 'sw.js'), 'utf8'), S = charge._SCRIPTS.voiture;
  verifie(S[0] === 'outils' && S[S.length - 1] === 'voiture-jeu' && new Set(S).size === S.length && S.every(function (n) { return charge._GLOBAL[n]; }), 'charge.js : la liste des scripts de la voiture, « outils » d’abord, « voiture-jeu » en dernier', S.length + ' scripts');
  verifie(S.every(function (n) { return sw.indexOf("'js/sim/" + n + ".js'") !== -1; }), 'sw.js : tous ces scripts sont gardés avec l’appli');
  verifie(S.indexOf('voiture-route') < S.indexOf('voiture-trafic') && S.indexOf('cockpit') < S.indexOf('voiture-modeles') && S.indexOf('voiture-matieres') < S.indexOf('voiture-paysage'), 'chacun après ceux dont il a besoin');
  var monde = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/cote-azur/monde.json'), 'utf8')), tout = charge._requis(monde, 'avion', {}), moins = charge._requis(monde, 'voiture', {}), aero = {};
  aero[SITE + 'data/cote-azur/aero/nice.webp?v=1-1'] = true;
  verifie(tout.length === charge._liste(monde, false).length && charge._total(tout) - charge._total(moins) > 2.5 * MO, 'le socle de la voiture laisse de côté les photos à plus de 18 km', mo(charge._total(moins)) + ' au lieu de ' + mo(charge._total(tout)));
  verifie(charge._requis(monde, 'voiture', aero).length === tout.length, 'mais les garde si l’avion a déjà volé sur ce téléphone');

  /* le service worker, joué pour de bon dans un bac à sable */
  var ecoute = {}, boite = { self: { addEventListener: function (q, f) { ecoute[q] = f; }, location: { origin: 'https://essai.test' }, clients: { claim: function () {} }, skipWaiting: function () {} }, caches: caches, URL: URL, Request: Request, Response: Response, Promise: Promise, setTimeout: setTimeout, clearTimeout: clearTimeout, fetch: fetch, console: console };
  vm.runInNewContext(sw, boite);
  var gardes = ['gggames-v1', 'gggames-3d-1', 'gggames-corniche-1', 'gggames-dico-1'], effaces = [];
  boite.caches = { keys: function () { return Promise.resolve(gardes); }, delete: function (k) { effaces.push(k); return Promise.resolve(true); }, open: caches.open };
  await new Promise(function (oui) { ecoute.activate({ waitUntil: function (p) { p.then(oui); } }); });
  verifie(effaces.indexOf(C.CACHE) === -1 && effaces.indexOf('gggames-3d-1') === -1 && effaces.indexOf('gggames-v1') !== -1, 'sw.js : une mise à jour de l’appli garde « ' + C.CACHE + ' »', 'effacés : ' + effaces.join(', '));
  function demande(u, marque) { var r = { url: SITE + u, method: 'GET', headers: new Headers(marque ? { 'x-gg-charge': '1' } : {}) }, rep = null; ecoute.fetch({ request: r, respondWith: function (p) { rep = p; } }); return rep; }
  boite.caches = caches;
  verifie(demande('data/corniche/reseau.bin?v=1-2', true) === null, 'sw.js : il laisse passer les demandes du chargeur');
  neuf(); await (await caches.open(C.CACHE)).put(SITE + 'data/corniche/reseau.bin?v=1-2', new Response('gardé'));
  x = await demande('data/corniche/reseau.bin?v=1-2', false); verifie(x && await x.text() === 'gardé', 'sw.js : les autres demandes trouvent le cache de Corniche');

  console.log('--- Premier lancement, mission 1 ---');
  neuf(); t = Date.now();
  verifie(await C.pret({ mission: CLES }) === false, 'rien sur le téléphone : la mission n’est pas prête');
  p = await C.poids({ mission: CLES });
  verifie(p.estime && p.manquants === p.octets && p.octets === p.socle.octets + p.corniche.octets, 'le poids est annoncé avant de télécharger', mo(p.octets) + ' dont ' + mo(p.socle.octets) + ' de socle');
  verifie(net.demandes.filter(function (q) { return !/\.json$/.test(q.nom); }).length === 0, 'sans rien télécharger d’autre que les tables', mo(net.recu));
  net.demandes = []; net.recu = 0; barre = []; vus = {};
  x = await C.jeu({ mission: CLES, progres: function (part, texte, o) { barre.push([part, o && o.octets, o && o.total]); vus[texte] = 1; } });
  d = x.corniche;
  verifie(x.donnees && x.donnees.monde && d.reseau && d.relief32 && d.relief32.y.length === 385 * 321, 'socle et Corniche chargés, réseau et relief dépliés', ((Date.now() - t) / 1000).toFixed(1) + ' s dans Node');
  for (n = true, i = 1; i < barre.length; i++) if (barre[i][0] < barre[i - 1][0] - 1e-9) n = false;
  verifie(n && barre[barre.length - 1][0] === 1, 'une seule barre, qui ne recule jamais et finit à 1', barre.length + ' pas ; ' + Object.keys(vus).length + ' messages');
  verifie(d.route && d.parcours && Math.abs(d.parcours.long - 2600) < 5 && d.mat && d.mat.matieres && d.matieres.enrobe && d.matieres['enrobe-r'] && d.matieres.facades && d.matieres.arbres, 'd : route, parcours de la mission, matières par leur nom', Object.keys(d.matieres).length + ' images');
  var corniche = total(noms()), premier = net.recu;
  console.log('       premier téléchargement : ' + mo(premier) + ' (' + mo(corniche) + ' pour Corniche : ' + noms().filter(function (c) { return /^s\//.test(c); }).length + ' secteurs, ' + noms().filter(function (c) { return /^sol\//.test(c); }).length + ' photos)');
  verifie(corniche < 6 * MO && premier < 13.5 * MO, 'le premier téléchargement est léger', mo(p.manquants) + ' annoncés, ' + mo(premier) + ' reçus');
  verifie(Math.abs(p.manquants - premier) < 0.12 * premier, 'et l’annonce était juste à 12 % près');
  verifie(net.demandes.every(function (q) { return q.marque || /outils\.js$/.test(q.nom); }) && net.demandes.filter(function (q) { return /^data\/corniche\/.+bin|webp$/.test(q.nom); }).every(function (q) { return /^[0-9r]+(-\d+)?$/.test(q.v); }), 'demandes marquées, adresses versionnées');
  n = net.demandes.map(function (q) { return q.nom; }); verifie(new Set(n).size === n.length, 'aucun fichier demandé deux fois');
  verifie(await C.pret({ mission: CLES }) && await C.pret() && !(await C.pret({ mission: TOUR })), 'la mission 1 est prête sans réseau ; la Basse Corniche, pas encore');
  p2 = await C.poids({ mission: CLES }); verifie(p2.manquants === 0 && !p2.estime && p2.suite > 5 * MO, 'poids : plus rien à prendre pour elle', 'suite ' + mo(p2.suite));
  p2 = await C.poids({ mission: TOUR }); verifie(p2.socle.manquants === 0 && p2.manquants > 0 && p2.manquants < 4 * MO, 'mission suivante : seulement ce qui lui manque', mo(p2.manquants));
  x = await C.etat(); verifie(!x.complet && /^Hors ligne\u00a0: \d+ secteurs? sur \d+$/.test(x.texte), 'état', x.texte);

  /* tout ce que la route longe est là */
  n = Array.from(noms()).map(function (c) { return c.split('?')[0]; });
  var manqueSol = 0, s = {}, Z = IDX.zone;
  for (i = 0; i <= d.parcours.long; i += 10) { d.parcours.lire(i, s); x = 'sol/' + Math.floor((s.x - Z.x0) / IDX.tuile) + '_' + Math.floor((s.z - Z.z0) / IDX.tuile) + '.webp'; if (IDX.fichiers[x] && n.indexOf(x) === -1) manqueSol++; }
  verifie(manqueSol === 0, 'sous la route : aucune photo ne manque au départ');

  console.log('--- Pendant que l’on roule ---');
  var cle = n.filter(function (c) { return /^s\//.test(c); })[0].slice(2, -4), loin = Object.keys(IDX.secteurs).filter(function (k) { return n.indexOf('s/' + k + '.bin') === -1; })[0];
  net.demandes = [];
  x = await Promise.all([d.secteur(cle), d.secteur(cle)]); verifie(x[0].s.h && x[0] === x[1] && net.demandes.length === 0, 'un secteur du trajet : du téléphone, déplié une seule fois pour deux demandes', cle);
  x = await d.secteur(loin); verifie(x.s && x.s.h.length % (257 * 257) === 0 && net.demandes.length >= 1, 'un secteur plus loin : du réseau, puis gardé', loin);
  x = await d.lire('reseau.bin', 'bin'); verifie(x instanceof ArrayBuffer && x.byteLength === IDX.fichiers['reseau.bin'], 'lire(…, « bin ») rend un tampon');
  x = await d.image(n.filter(function (c) { return /^sol\//.test(c); })[0]); verifie(x && x.width, 'image(…)');
  e = await erreurDe(d.image('sol/99_99.webp')); verifie(e && e.code === 'absent', 'une photo qui n’existe pas : refus net, sans demande');
  net.enLigne = false;
  e = await erreurDe(d.secteur(Object.keys(IDX.secteurs).filter(function (k) { return k !== loin && noms().every(function (c) { return c.indexOf('s/' + k + '.') !== 0; }); })[0]));
  verifie(e && e.code === 'hors-ligne' && /reconnectez-vous/i.test(e.message), 'hors ligne, un secteur jamais vu : erreur lisible', e && e.message);
  x = await d.secteur(loin); verifie(!!x.s, 'le même secteur que tout à l’heure : toujours là');

  console.log('--- Le lendemain, dans le métro ---');
  relance(); net.enLigne = false;
  verifie(await C.pret({ mission: CLES }), 'prête sans réseau');
  x = await C.jeu({ mission: CLES }); verifie(x.corniche.parcours.long > 2590 && net.recu === 0, 'elle se lance sans un octet de réseau');
  e = await erreurDe(C.jeu({ mission: TOUR })); verifie(e && e.code === 'hors-ligne', 'une mission trop lointaine : refus poli', e && e.message);

  console.log('--- Coupure, reprise, annulation ---');
  neuf(); await charge.jeu('voiture'); avant = net.recu; net.coupeApres = avant + 1.6 * MO;
  e = await erreurDe(C.ouvrir({ mission: CLES })); n = total(noms());
  verifie(e && /reseau|hors-ligne/.test(e.code) && /reconnectez|réessayez/i.test(e.message), 'la connexion lâche en route : erreur lisible', e && e.message);
  verifie(n > 0.6 * MO && noms().indexOf('corniche.json') === -1, 'ce qui est arrivé est gardé, sans se dire complet', mo(n));
  relance(); x = await C.ouvrir({ mission: CLES }); verifie(!!x && net.recu < corniche - n + 0.2 * MO, 'la reprise ne demande que ce qui manque', mo(net.recu) + ' de plus');
  neuf(); await charge.jeu('voiture'); var AC = new AbortController();
  e = await erreurDe(C.ouvrir({ mission: CLES, signal: AC.signal, progres: function (part, texte, o) { if (o && o.octets > MO) AC.abort(); } })); verifie(e && e.code === 'annule', 'annuler arrête tout');
  x = await C.ouvrir({ mission: CLES }); verifie(!!x, 'et l’on peut recommencer aussitôt');

  console.log('--- Fichier abîmé, téléphone plein ---');
  var u = Array.from(magasin[C.CACHE].keys()).filter(function (k) { return /reseau\.bin/.test(k); })[0];
  magasin[C.CACHE].set(u, new Blob([new Uint8Array(IDX.fichiers['reseau.bin'])])); C.oublier();
  x = await C.ouvrir({ mission: CLES }); verifie(x && x.reseau.xm && magasin[C.CACHE].get(u).size === IDX.fichiers['reseau.bin'], 'un fichier abîmé sur le téléphone est repris tout seul');
  neuf(); plein = true;
  x = await C.jeu({ mission: CLES }); verifie(x && x.corniche.route, 'téléphone plein : on joue quand même');
  e = await erreurDe(C.toutGarder({ force: true })); verifie(e && e.code === 'place', 'mais on le dit quand on veut tout garder', e && e.message);

  console.log('--- Toute la côte ---');
  neuf(); await C.jeu({ mission: CLES }); n = 0; x = await C.toutGarder({ force: true, progres: function (part) { if (part >= n) n = part; else n = 9; } });
  verifie(x.faits === NS && x.total === NS && Math.abs(n - 1) < 1e-6, 'toutGarder : ' + NS + ' secteurs sur ' + NS, mo(total(noms())));
  x = await C.etat(); verifie(x.complet && x.manquants === 0, 'état', x.texte);
  net.enLigne = false; verifie(await C.pret({ mission: TOUR }), 'toutes les missions sont prêtes sans réseau');
  neuf(); await C.jeu({ mission: CLES }); n = noms().length; C.auCalme(0); await new Promise(function (r) { setTimeout(r, 1500); }); C.auCalme(-1);
  vus = noms().slice(n).map(function (c) { return c.split('?')[0]; }); n = noms().length; await new Promise(function (r) { setTimeout(r, 300); });
  verifie(vus.length >= 5 && noms().length - n <= 1, 'au calme : un fichier après l’autre, et l’arrêt est immédiat', vus.slice(0, 4).join(', ') + '…');
  verifie(vus.every(function (c) { return C._besoins(IDX, C._trace(IDX, { mission: CLES }, d.route).points).suite.indexOf(c) !== -1; }), 'en commençant par les abords du trajet');

  console.log('--- Une nouvelle version de la route ---');
  neuf(); await C.jeu({ mission: CLES });
  var v2 = JSON.parse(JSON.stringify(IDX)); v2.version = IDX.version + 1; net.change['data/corniche/corniche.json'] = Buffer.from(JSON.stringify(v2));
  relance(); net.enLigne = false; verifie(await C.pret({ mission: CLES }) && !!(await C.jeu({ mission: CLES })), 'hors ligne : l’ancienne sert toujours');
  relance(); net.coupeApres = 1 * MO; x = await C.ouvrir({ mission: CLES }).catch(function (e) { return e; });
  verifie(x && x.index && x.index.version === IDX.version, 'la nouvelle n’arrive pas entière : on roule avec l’ancienne, entière', x && x.message);
  relance(); x = await C.ouvrir({ mission: CLES });
  verifie(x.index.version === v2.version, 'elle arrive : on roule avec elle');
  await new Promise(function (r) { setTimeout(r, 50); });
  verifie(noms().every(function (c) { return c === 'corniche.json' || c.indexOf('?v=' + v2.version + '-') > 0; }), 'et l’ancienne s’en va');
  /* le site change pendant la partie : jamais deux versions mêlées */
  var v3 = JSON.parse(JSON.stringify(v2)), gros = Buffer.concat([fs.readFileSync(path.join(RACINE, 'data/corniche/relief32.bin')), Buffer.from([0])]);
  relance(); await charge.jeu('voiture'); await (await caches.open(C.CACHE)).delete(SITE + 'data/corniche/relief32.bin?v=' + v2.version + '-' + IDX.fichiers['relief32.bin']);
  net.change['data/corniche/relief32.bin'] = gros; v3.version++; v3.fichiers['relief32.bin'] = gros.length;
  var lus = 0, vraiFetch = globalThis.fetch;
  globalThis.fetch = function (a, o) { if (/corniche\.json/.test(url(a)) && ++lus === 2) net.change['data/corniche/corniche.json'] = Buffer.from(JSON.stringify(v3)); return vraiFetch(a, o); };
  x = await C.ouvrir({ mission: CLES }).catch(function (e) { return e; }); globalThis.fetch = vraiFetch;
  verifie(x && x.index && x.index.version === v3.version && lus === 2, 'le site change au milieu du téléchargement : on reprend avec la nouvelle table', x && x.message);

  /* les voitures : la sienne et la circulation tout de suite, les autres au calme ; une voiture qui manque n’empêche pas de rouler */
  neuf();
  var v4 = JSON.parse(JSON.stringify(IDX)), corps = Buffer.from('GGP1');
  Object.keys(v4.fichiers).forEach(function (c) { if (c.indexOf('voitures/') === 0) delete v4.fichiers[c]; });
  ['circulation.bin', 'circulation-peau.webp', 'pitchoun.bin', 'pitchoun-poste.bin', 'nacre.bin'].forEach(function (c) { v4.fichiers['voitures/' + c] = 4; if (c !== 'pitchoun-poste.bin') net.change['data/corniche/voitures/' + c] = corps; });
  net.change['data/corniche/corniche.json'] = Buffer.from(JSON.stringify(v4));
  x = (await C.jeu({ mission: CLES })).corniche; n = noms().filter(function (c) { return /^voitures/.test(c); }).map(function (c) { return c.replace(/\?.*/, ''); }).sort().join();
  verifie(n === 'voitures/circulation-peau.webp,voitures/circulation.bin,voitures/pitchoun.bin' && x.absents.join() === 'voitures/pitchoun-poste.bin', 'voitures : la sienne et la circulation d’abord ; un poste qui manque est signalé, pas bloquant');
  verifie((await x.lire('pitchoun.bin', 'bin')).byteLength === 4 && (await C.etat()).voitures.nacre === false, 'lire(« pitchoun.bin ») la trouve dans voitures/');

  console.log('--- Poids total ---');
  n = Object.keys(IDX.fichiers).reduce(function (a, c) { return a + IDX.fichiers[c]; }, 0);
  verifie(n < 25 * MO, 'data/corniche tient sous 25 Mo', mo(n));
  verifie(Object.keys(IDX.fichiers).every(function (c) { return fs.existsSync(path.join(RACINE, 'data/corniche', c)) && fs.statSync(path.join(RACINE, 'data/corniche', c)).size === IDX.fichiers[c]; }), 'chaque fichier annoncé existe, à l’octet près');

  function total(l) { return l.reduce(function (a, c) { return a + (IDX.fichiers[c.split('?')[0]] || 0); }, 0); }
  console.log(rates.length ? '\n' + rates.length + ' ÉCHEC(S) : ' + rates.join(' ; ') : '\nChargeur de Corniche : tout est bon (' + ok + ').');
  process.exit(rates.length ? 1 : 0);
})().catch(function (e) { console.log('  RATE ' + (e && e.stack || e)); process.exit(1); });
