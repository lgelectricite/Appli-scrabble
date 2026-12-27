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
var net = { enLigne: true, connexion: undefined, recu: 0, demandes: [], coupeApres: Infinity, change: {}, alteres: {}, lent: {}, goutte: {} };          // change : contenu servi à la place du vrai fichier ; lent : ms avant qu’il commence à venir, ou la promesse qui le retient ; goutte : ms entre deux morceaux
var magasin = {}, plein = false;
function pose(nom, v) { Object.defineProperty(globalThis, nom, { value: v, configurable: true, writable: true }); }
function url(u) { return typeof u === 'string' ? new URL(u, SITE).href : u.url; }
pose('navigator', { get onLine() { return net.enLigne; }, get connection() { return net.connexion; } });       // connexion : ce que le téléphone dit de son réseau (Safari : rien)
pose('caches', {
  delete: function (nom) { var la = !!magasin[nom]; delete magasin[nom]; return Promise.resolve(la); },
  open: function (nom) {
    var c = magasin[nom] = magasin[nom] || new Map();
    return Promise.resolve({
      match: function (u) { var b = c.get(url(u)), rate = function () { return Promise.reject(new Error('lecture')); }; return Promise.resolve(!b ? undefined : b.mort ? { blob: rate, arrayBuffer: rate } : new Response(b)); },        // mort : la réponse est là, son contenu ne vient plus
      put: function (u, r) { if (plein.call ? plein(url(u)) : plein) return Promise.reject(new Error('QuotaExceededError')); return r.blob().then(function (b) { c.set(url(u), b); }); },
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
  function rend() { return new Response(new ReadableStream({
    pull: function (c) {
      if (signal && signal.aborted) { c.error(new Error('abort')); return; }
      if (!net.enLigne || net.recu > net.coupeApres) { net.enLigne = false; c.error(new TypeError('network error')); return; }
      if (i >= corps.length) { c.close(); return; }
      var m = corps.subarray(i, i + 65536); i += m.length; net.recu += m.length;
      if (net.goutte[nom]) return pause(net.goutte[nom]).then(function () { c.enqueue(new Uint8Array(m)); });
      c.enqueue(new Uint8Array(m));
    }
  }), { headers: { 'content-length': String(corps.length) } }); }
  var l = net.lent[nom]; return l ? (l.then ? l : pause(l)).then(rend) : Promise.resolve(rend());
});
pose('createImageBitmap', function (b) { return Promise.resolve({ width: 512, height: 512, octets: b.size, close: function () {} }); });
var scripts = [];
pose('document', { baseURI: SITE + 'index.html', createElement: function () { return {}; }, head: { appendChild: function (s) {
  var f = new URL(s.src).pathname.slice(1); scripts.push(f);
  setTimeout(function () {
    if (/three\.min/.test(f)) { var rang = magasin['gggames-3d-1'] && magasin['gggames-3d-1'].get(s.src); if (!rang || rang.size === charge.TROIS.octets && !rang.casse) globalThis.THREE = {}; s.onload(); return; }        // rangé abîmé, il se charge sans rien faire
    if (!/outils|voiture-(route|missions|conduite)\.js/.test(f)) { if (fs.existsSync(path.join(RACINE, f))) s.onload(); else s.onerror(); return; }        // le reste ne sert pas ici
    try { require(path.join(RACINE, f)); s.onload(); } catch (e) { s.onerror(); }
  }, 0);
} } });

require('../js/games/registry.js');
var charge = require('../js/sim/charge.js'), C = require('../js/sim/voiture-charge.js');
var IDX = JSON.parse(fs.readFileSync(path.join(RACINE, 'data/corniche/corniche.json'), 'utf8'));
var NS = Object.keys(IDX.secteurs).length;
var CLES = { id: 'cles', voiture: 'pitchoun', trajet: { it: 'grande', de: { lieu: 'col-eze', plus: -2400 }, a: 'col-eze', apres: 200 } };
var TOUR = { id: 'tour', voiture: 'farandole', trajet: { it: 'basse' } };
function neuf() { magasin = {}; plein = false; net.enLigne = true; net.recu = 0; net.demandes = []; net.coupeApres = Infinity; net.change = {}; net.lent = {}; net.goutte = {}; net.connexion = undefined; charge.oublier(); C.oublier(); }
function relance() { net.enLigne = true; net.recu = 0; net.demandes = []; net.coupeApres = Infinity; charge.oublier(); C.oublier(); }        // l’appli fermée puis rouverte
function noms() { return Array.from((magasin[C.CACHE] || new Map()).keys()).map(function (u) { return u.replace(SITE + 'data/corniche/', ''); }); }
/* on attend ce que l’on veut voir, jamais une durée : une machine lente finit aussi */
function pause(ms) { return new Promise(function (oui) { setTimeout(oui, ms); }); }
async function jusqua(cond) { var t = Date.now(); while (!cond() && Date.now() - t < 120000) await pause(15); return !!cond(); }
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

  /* le poids annoncé avant d’avoir les vraies routes, pour chaque mission et chaque terrain du défi du jour : d’après le trait de la carte */
  var MENU = require('../js/games/voiture.js'), RT = d.route, pire = 0, ou = '', faux = [], coins = {};
  function pese(m, points) { return C._total(IDX, C._commun(IDX, m.voiture).concat(C._besoins(IDX, points).depart)); }
  x = MENU.MISSIONS.slice(); for (i = 0; i < 120; i++) { e = GG.sim.missionsVoiture.duJour(new Date(Date.UTC(2026, 11, 24 + i)).toISOString().slice(0, 10)); if (e.coin && !coins[e.coin]) { coins[e.coin] = 1; x.push(e); } }
  x.forEach(function (m) {
    var juste = pese(m, C._trace(IDX, { mission: m }, RT).points), dit = pese(m, C._trace(IDX, { mission: m, trace: MENU._chemin(m) }, null).points), k = Math.abs(dit - juste);
    if (k > pire) { pire = k; ou = m.id + (m.coin || ''); } if (k > 0.5e6) faux.push(m.id + (m.coin || ''));
  });
  verifie(!faux.length && x.length > 30, 'le poids annoncé avant de partir est juste à un demi-Mo près, sur ' + x.length + ' départs', 'au pire ' + mo(pire) + ' (' + ou + ')' + faux.join());
  verifie(!noms().some(function (c) { return /arbres-n/.test(c); }) && IDX.fichiers['mat/arbres-n.webp'] === undefined || C._commun(d.index, 'pitchoun').indexOf('mat/arbres-n.webp') === -1, 'une image dont aucune pièce ne se sert n’est ni demandée, ni comptée');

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
  var photo = n.filter(function (c) { return /^sol\//.test(c); })[0], lit = globalThis.createImageBitmap, la = function () { return noms().some(function (c) { return c.split('?')[0] === photo; }); }, avant = la();
  pose('createImageBitmap', function () { return Promise.reject(new Error('illisible')); }); pose('Image', function () { var i = this; setTimeout(function () { i.onerror(); }, 0); });
  e = await erreurDe(d.image(photo)); verifie(avant && e && e.code === 'abime' && !la(), 'une image gardée, mais illisible : on le dit, et on ne la garde pas', e && e.message);
  pose('createImageBitmap', lit); net.demandes = []; x = await d.image(photo); verifie(x && x.width && net.demandes.length === 1 && la(), '… la demande suivante la reprend au réseau');
  net.enLigne = false;
  e = await erreurDe(d.secteur(Object.keys(IDX.secteurs).filter(function (k) { return k !== loin && noms().every(function (c) { return c.indexOf('s/' + k + '.') !== 0; }); })[0]));
  verifie(e && e.code === 'hors-ligne' && /reconnectez-vous/i.test(e.message), 'hors ligne, un secteur jamais vu : erreur lisible', e && e.message);
  x = await d.secteur(loin); verifie(!!x.s, 'le même secteur que tout à l’heure : toujours là');

  console.log('--- Le lendemain, dans le métro ---');
  relance(); net.enLigne = false;
  verifie(await C.pret({ mission: CLES }), 'prête sans réseau');
  x = await C.jeu({ mission: CLES }); verifie(x.corniche.parcours.long > 2590 && net.recu === 0, 'elle se lance sans un octet de réseau');
  e = await erreurDe(C.jeu({ mission: TOUR })); verifie(e && e.code === 'hors-ligne', 'une mission trop lointaine : refus poli', e && e.message);
  vus = []; for (x of [C.toutGarder({ force: true }), charge.hd({ force: true })]) { e = await erreurDe(x); vus.push(e && e.code + ' ' + e.message); }
  verifie(vus.every(function (m) { return /^hors-ligne .*déjà arrivé est gardé/.test(m) && !/pas encore/.test(m); }), '« Tout garder » sans réseau, quand de quoi jouer est là : on ne dit pas que cela manque', vus.join(' / '));
  neuf(); net.enLigne = false; vus = []; for (x of [C.jeu({ mission: CLES }), C.poids({ mission: CLES }), C.etat(), C.toutGarder({ force: true })]) { e = await erreurDe(x); vus.push(e && e.code + ' ' + e.message); }
  verifie(vus.every(function (m) { return /^hors-ligne /.test(m) && !/voler|hangar|avion/.test(m); }), 'téléphone neuf et pas de réseau : on parle de route, pas de vol', vus[0]);
  neuf(); vus = {}; await C.jeu({ mission: CLES, progres: function (part, texte) { vus[texte] = 1; } }); verifie(!Object.keys(vus).some(function (m) { return /hangar|vol/.test(m); }), 'les mots de la barre aussi', Object.keys(vus).join(' '));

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
  /* un fichier vide ou coupé, dont la lecture ne s’aperçoit pas (un .bin brut : la circulation) : toutes les missions refusaient, et « Recharger l’application » n’y pouvait plus rien */
  async function circule() { C.oublier(); charge.oublier(); var d = await C.jeu({ mission: CLES }); return (await d.corniche.lire('voitures/circulation.bin', 'bin')).byteLength; }
  u = Array.from(magasin[C.CACHE].keys()).filter(function (k) { return /circulation\.bin/.test(k); })[0]; n = IDX.fichiers['voitures/circulation.bin']; magasin[C.CACHE].set(u, new Blob([]));
  net.enLigne = false; var sans = [await circule(), magasin[C.CACHE].get(u).size].join(); net.enLigne = true; var avec = [await circule(), magasin[C.CACHE].get(u).size].join();
  net.demandes = []; await circule(); x = net.demandes.filter(function (d) { return !/\.json$/.test(d.nom); }).length;
  verifie(sans === '0,0' && avec === [n, n].join() && !x, 'un fichier gardé vide : il reste là sans réseau, un neuf prend sa place dès que le réseau répond, et rien n’est redemandé ensuite', [sans, avec, x].join(' / '));
  /* un fichier illisible une seule fois (la mémoire manquait) n’est pas jeté si rien ne peut le remplacer : ni sans réseau, ni sur un Wi-Fi qui ne mène nulle part (le téléphone se croit en ligne). Un paquet du
     décor commun (js/sim/charge.js), puis un de la route (js/sim/voiture-charge.js), reconnu à sa taille : l’ordre de lecture change d’une machine à l’autre */
  neuf(); await C.jeu({ mission: CLES });
  var lirePaquet = GG.sim.outils.lirePaquet, vraiReseau = globalThis.fetch;
  function rangement() { return JSON.stringify(Object.keys(magasin).map(function (k) { return [k, Array.from(magasin[k].keys()).sort()]; })); }
  for (var ou of ['hors ligne', 'Wi-Fi sans Internet']) for (var quoi of ['décor commun', 'route']) {
    if (ou === 'hors ligne') net.enLigne = false; else { net.enLigne = true; pose('fetch', function () { return Promise.reject(new TypeError('Failed to fetch')); }); }
    var la = rangement(), panne = quoi;
    GG.sim.outils.lirePaquet = function (t) { if (panne && (panne === 'route' ? t.byteLength === IDX.fichiers['relief32.bin'] : !Object.values(IDX.fichiers).includes(t.byteLength))) { panne = ''; throw new Error('mémoire'); } return lirePaquet.apply(this, arguments); };
    charge.oublier(); C.oublier(); e = await erreurDe(C.jeu({ mission: CLES }));
    verifie(e && e.code === 'abime' && !panne && /de la route/.test(e.message) === (quoi === 'route') && /reconnectez-vous/.test(e.message) && rangement() === la, ou + ', un fichier illisible une fois reste sur le téléphone (' + quoi + ')', e && e.message);
    x = await C.jeu({ mission: CLES }); verifie(x && x.corniche.route, '… et le second essai démarre, toujours sans réseau');
  }
  GG.sim.outils.lirePaquet = lirePaquet; pose('fetch', vraiReseau);
  /* la réponse rangée est là, mais son contenu ne vient plus : un fichier abîmé comme un autre. Il se disait « téléchargement interrompu » à chaque essai, pour toujours, et l’avion comme la route ne s’ouvraient plus */
  for (var mort of [['gggames-3d-1', /cote-azur\/relief\.bin/, 'décor commun'], [C.CACHE, /relief32\.bin/, 'route']]) {
    neuf(); await C.jeu({ mission: CLES }); var rayon = magasin[mort[0]], clef = Array.from(rayon.keys()).filter(function (k) { return mort[1].test(k); })[0], entier = rayon.get(clef).size; rayon.set(clef, { mort: true });
    charge.oublier(); C.oublier(); net.enLigne = false; e = await erreurDe(C.jeu({ mission: CLES })); var garde = rayon.get(clef).mort;
    net.enLigne = true; for (n = 0, x = null; n < 2 && !(x && x.corniche); n++) { charge.oublier(); C.oublier(); x = await C.jeu({ mission: CLES }).catch(function (z) { return z; }); }
    verifie(e && e.code === 'abime' && garde && x && x.corniche && rayon.get(clef).size === entier, 'un fichier gardé dont le contenu ne vient plus (' + mort[2] + ') : sans réseau il reste là, avec du réseau il est repris', (e && e.message) + ' / ' + n + ' essai(s), ' + (x && x.message || 'la route s’ouvre'));
  }
  /* un réseau lent, lui, n’est pas coupé : la table du décor arrive après le délai (2,5 s), et un fichier du décor abîmé pour de bon est remplacé. Il restait là, et l’avion comme la route ne s’ouvraient plus */
  relance(); net.lent['data/cote-azur/monde.json'] = 2800; u = Array.from(magasin['gggames-3d-1'].keys()).filter(function (k) { return /relief\.bin/.test(k); })[0]; n = magasin['gggames-3d-1'].get(u).size;
  magasin['gggames-3d-1'].set(u, new Blob([new Uint8Array(n)])); e = await erreurDe(C.jeu({ mission: CLES })); charge.oublier(); C.oublier(); net.demandes = []; x = await C.jeu({ mission: CLES }).catch(function (z) { return z; });
  verifie(e && e.code === 'abime' && x && x.corniche && net.demandes.some(function (d) { return d.nom === 'data/cote-azur/relief.bin'; }), 'réseau lent, un fichier du décor abîmé pour de bon : il est repris au second essai', (e && e.message) + ' / ' + (x && x.message || 'la route s’ouvre'));
  neuf(); plein = true;
  x = await C.jeu({ mission: CLES }); verifie(x && x.corniche.route, 'téléphone plein : on joue quand même');
  e = await erreurDe(C.toutGarder({ force: true })); verifie(e && e.code === 'place', 'mais on le dit quand on veut tout garder', e && e.message);
  /* presque plein : une mise à jour de la route, ses fichiers tiennent, sa table non. Le ménage jetait quand même ceux d’avant, et la route ne s’ouvrait plus sans réseau */
  neuf(); await C.jeu({ mission: CLES }); net.change['data/corniche/corniche.json'] = Buffer.from(JSON.stringify(Object.assign({}, IDX, { version: IDX.version + 1 }))); relance(); plein = function (u) { return /corniche\.json/.test(u); };
  x = await C.jeu({ mission: CLES }); await pause(300); plein = false; n = noms().filter(function (c) { return c.indexOf('?v=' + (IDX.version + 1) + '-') > 0; }).length; relance(); net.enLigne = false; e = await C.jeu({ mission: CLES }).catch(function (z) { return z; });
  verifie(x && x.corniche.route && n > 20 && e && e.corniche && e.corniche.route, 'plus de place pour la table neuve de la route : celle d’avant reste, avec ses fichiers, et la route s’ouvre sans réseau', n + ' fichiers neufs ; ' + (e && e.message || 'la route s’ouvre'));

  var vraies = globalThis.caches; neuf(); pose('caches', { open: function () { return Promise.reject(new Error('The operation is insecure.')); }, delete: vraies.delete });
  x = await C.jeu({ mission: CLES }).catch(function (z) { return z; }); e = await erreurDe(C.toutGarder({ force: true }));
  verifie(x && x.corniche && charge.plein() && C.plein() && e && e.code === 'place', 'un navigateur qui refuse d’ouvrir sa réserve : on roule, le menu sait que rien n’est gardé, et « tout garder » le dit', e && e.message);
  pose('caches', vraies);

  /* le premier téléchargement de l’avion s’est arrêté en route (réseau coupé, « Annuler ») : une photo d’aérodrome est là, les autres non. La voiture, qui ne les montre pas, refusait de partir sans réseau */
  neuf(); await C.jeu({ mission: CLES }); x = charge._liste(monde, false).filter(function (f) { return /^aero\//.test(f.chemin); });
  magasin['gggames-3d-1'].set(x[0].url, new Blob([new Uint8Array(x[0].octets)])); n = x.length - 1;
  relance(); net.enLigne = false; vus = await C.pret({ mission: CLES }); x = await C.jeu({ mission: CLES }).catch(function (z) { return z; });
  verifie(n > 0 && vus && x && x.corniche, 'l’avion arrêté en plein téléchargement : la voiture part quand même sans réseau', n + ' photos d’aérodrome manquent ; ' + (x && x.message || 'la route s’ouvre'));
  relance(); pose('fetch', function () { return new Promise(function () {}); }); x = await C.jeu({ mission: CLES }).catch(function (z) { return z; }); pose('fetch', vraiReseau);
  verifie(x && x.corniche, '… sur un Wi-Fi muet aussi', x && x.message || 'la route s’ouvre');
  relance(); await C.jeu({ mission: CLES }); verifie(net.demandes.filter(function (q) { return /cote-azur\/aero\//.test(q.nom); }).length === n, '… et avec du réseau, elle prend celles qui manquent : la prochaine mise à jour ne les retirera pas à l’avion', n);

  /* une photo du décor qui se lit mal : le réseau en rend une neuve, sans faire attendre personne. Elle ne prend la place de l’ancienne que si c’est bien elle, et une réserve pleine n’est pas le signe qu’il manque quelque chose */
  neuf(); d = await charge.jeu('voiture'); t = magasin['gggames-3d-1']; u = Array.from(t.keys()).filter(function (k) { return /cote-azur\/loin\.webp/.test(k); })[0]; n = t.get(u).size;
  pose('createImageBitmap', function () { return Promise.reject(new Error('illisible')); }); pose('Image', function () { var i = this; setTimeout(function () { i.onerror(); }, 0); });
  var redemande = async function () { charge.oublier(); net.demandes = []; await erreurDe(d.image('loin.webp')); await jusqua(function () { return net.demandes.length; }); await pause(60); return net.demandes.length; }, tete = async function () { return Buffer.from(await t.get(u).arrayBuffer()).toString('latin1', 0, 4); };
  net.change['data/cote-azur/loin.webp'] = Buffer.from('<html>la page de connexion de l’hôtel</html>'); x = await redemande(); verifie(x >= 1 && t.get(u).size === n && await tete() === 'RIFF', 'une photo du décor illisible : une page à sa place ne la remplace pas', x + ' demande(s), ' + n + ' octets');
  net.change = {}; t.set(u, new Blob([new Uint8Array(n)])); plein = true; await redemande(); verifie(await tete() !== 'RIFF' && !charge.plein(), '… la réserve pleine : l’ancienne reste, et le téléphone n’est pas dit plein');
  plein = false; await redemande(); verifie(await tete() === 'RIFF' && t.get(u).size === n, '… et la vraie prend sa place');
  pose('createImageBitmap', lit);

  console.log('--- L’écran reste allumé tant que l’on attend un téléchargement ---');
  neuf(); var ecran = GG.sim.ecran, veille = []; GG.sim.ecran = { tenir: function (nom, oui) { veille.push(nom + (oui ? ' oui' : ' non')); } };
  await C.jeu({ mission: CLES }); await pause(20); verifie(veille[0] === 'decor oui' && veille[veille.length - 1] === 'decor non' && veille.filter(function (x) { return / oui/.test(x); }).length <= 2, 'de « Partir » à la route, puis plus', veille.join(', '));
  veille = []; net.enLigne = false; C.oublier(); await erreurDe(C.jeu({ mission: TOUR })); await pause(20); verifie(!veille.length || veille[veille.length - 1] === 'decor non', 'un départ raté rend l’écran aussi', veille.join(', '));
  net.enLigne = true; veille = []; var lache, attente = charge.tenir(new Promise(function (oui) { lache = oui; })), aussi = charge.tenir(Promise.reject(new Error('coupé'))); await erreurDe(aussi); await pause(20); x = veille.join(); lache(); await attente; await pause(20);
  verifie(x === 'decor oui' && veille.join() === 'decor oui,decor non', 'deux téléchargements à la fois : l’écran attend le dernier', veille.join(', '));
  veille = []; await charge.tenir(Promise.resolve(), true); await pause(20); verifie(!veille.length, 'un téléchargement que personne n’attend laisse le téléphone s’éteindre', veille.join(', '));
  /* un chargeur tout neuf : celui-ci a déjà demandé tous ses scripts */
  delete GG.sim.ecran; var clefC = require.resolve('../js/sim/charge.js'); delete require.cache[clefC]; var neufC = require(clefC); GG.sim.charge = charge; scripts.length = 0;
  GG.versionNeuve = true; await neufC.tenir(pause(5)); await pause(30); x = scripts.join(); delete GG.versionNeuve; await neufC.tenir(pause(5)); await pause(30);
  verifie(!x && scripts.join() === 'js/sim/ecran.js', 'la pièce qui tient l’écran vient d’elle-même, mais jamais d’une version plus neuve que celle-ci', scripts.join()); if (ecran) GG.sim.ecran = ecran;

  console.log('--- Toute la côte ---');
  neuf(); await C.jeu({ mission: CLES }); n = 0; x = await C.toutGarder({ force: true, progres: function (part) { if (part >= n) n = part; else n = 9; } });
  verifie(x.faits === NS && x.total === NS && Math.abs(n - 1) < 1e-6, 'toutGarder : ' + NS + ' secteurs sur ' + NS, mo(total(noms())));
  x = await C.etat(); verifie(x.complet && x.manquants === 0, 'état', x.texte);
  /* une mise à jour apporte les bruits : toutes les routes sont là, mais pas eux. Le menu ne dit pas « 19 secteurs sur 19 » : il dit ce qui manque, et propose de le prendre */
  t = magasin[C.CACHE]; var gardes = Array.from(t.entries()); Array.from(t.keys()).forEach(function (u) { if (/-sons\.bin/.test(u)) t.delete(u); });
  x = await C.etat(); verifie(!x.complet && x.manquants > MO && x.secteurs.faits === NS && !/secteurs/.test(x.texte) && /vrais bruits/.test(x.texte), 'toutes les routes, mais pas les bruits : on le dit', x.texte + ', ' + mo(x.manquants));
  Array.from(t.keys()).forEach(function (u) { if (/voitures\/nacre/.test(u)) t.delete(u); }); x = await C.etat(); verifie(!x.complet && /pas encore toutes les voitures/.test(x.texte) && !x.voitures.nacre, 'toutes les routes, mais pas toutes les voitures : on le dit aussi', x.texte);
  t.clear(); gardes.forEach(function (q) { t.set(q[0], q[1]); });
  net.enLigne = false; verifie(await C.pret({ mission: TOUR }), 'toutes les missions sont prêtes sans réseau');
  /* « Tout garder » d’abord, sur un téléphone neuf : le socle doit venir avec, sinon rien ne s’ouvre sans réseau */
  neuf(); x = await C.etat(); verifie(!x.complet && x.manquants > 15 * MO && x.socle.manquants > 6 * MO, 'téléphone neuf : ce qui manque, socle compté à part', mo(x.manquants) + ' et ' + mo(x.socle.manquants));
  avant = x.manquants + x.socle.manquants; n = 0; barre = null; await C.toutGarder({ force: true, progres: function (part, texte, o) { n = Math.max(n, part); barre = o; } });
  verifie(Math.abs(n - 1) < 1e-6 && barre.octets === barre.total && Math.abs(net.recu - avant) < 0.02 * avant, 'tout garder sans avoir jamais roulé : le compte annoncé est bon', mo(avant) + ' annoncés, ' + mo(net.recu) + ' reçus');
  relance(); net.enLigne = false; x = await C.etat(); verifie(x.complet && await C.pret({ mission: TOUR }) && !!(await C.jeu({ mission: TOUR })).corniche.route, 'puis l’on roule partout sans réseau, dès la première fois');
  /* rendre la place : Corniche s’en va, le socle partagé avec l’avion reste */
  n = magasin['gggames-3d-1'].size; net.enLigne = true; await C.liberer(); x = await C.etat();
  verifie(!noms().length && magasin['gggames-3d-1'].size === n && x.secteurs.faits === 0 && x.socle.manquants === 0 && !(await C.pret({ mission: CLES })), 'libérer la place : la route s’en va, le décor commun reste', x.texte);
  x = await C.jeu({ mission: CLES }); verifie(!!x.corniche.route && await C.pret({ mission: CLES }), 'et l’on peut repartir ensuite');
/* au calme : un iPhone ne dit pas s’il est en Wi-Fi. Sans l’accord du joueur, on s’en tient au trajet et à ses alentours */
  neuf(); d = (await C.jeu({ mission: CLES })).corniche; x = C._besoins(d.index, C._trace(d.index, { mission: CLES }, d.route).points); n = noms().length;
  function nouveaux() { return noms().slice(n).map(function (c) { return c.split('?')[0]; }); }
  p = await C.poids({ mission: CLES }); C.auCalme(0); await jusqua(function () { return nouveaux().length >= 4; }); C.auCalme(-1);
  vus = nouveaux(); await pause(300); verifie(vus.length >= 4 && nouveaux().length - vus.length <= 1, 'au calme : un fichier après l’autre, et l’arrêt est immédiat', vus.slice(0, 4).join(', ') + '…');
  verifie(nouveaux().every(function (c) { return x.suite.indexOf(c) !== -1; }), 'en commençant par les abords du trajet');
  C.auCalme(0); await jusqua(function () { return x.suite.every(function (c) { return nouveaux().indexOf(c) !== -1; }); }); await pause(400); C.auCalme(-1);
  verifie(nouveaux().length === x.suite.length && total(nouveaux()) === p.enRoute, 'sans accord, rien d’autre que les alentours : ce que le menu avait dit', mo(p.enRoute));
  function hors() { return nouveaux().some(function (c) { return x.suite.indexOf(c) === -1; }); }
  C.auCalme(0); await pause(400); verifie(!hors(), 'même en insistant'); C.auCalme(-1);
  net.connexion = { effectiveType: '4g', downlink: 10, type: 'cellular' }; C.auCalme(0); await pause(400); C.auCalme(-1); verifie(!hors(), 'ni quand le téléphone dit qu’il est sur le réseau mobile');
  net.connexion = { effectiveType: '4g', downlink: 10, type: 'wifi' }; C.auCalme(0); verifie(await jusqua(hors), 'en Wi-Fi déclaré, le reste de la côte arrive tout seul'); C.auCalme(-1);
  neuf(); d = (await C.jeu({ mission: CLES, toute: true })).corniche; n = noms().length; C.auCalme(0); verifie(await jusqua(hors), 'et sur un iPhone, avec l’accord du joueur'); C.auCalme(-1);

  console.log('--- Une nouvelle version de la route ---');
  neuf(); await C.jeu({ mission: CLES });
  var v2 = JSON.parse(JSON.stringify(IDX)); v2.version = IDX.version + 1; net.change['data/corniche/corniche.json'] = Buffer.from(JSON.stringify(v2));
  relance(); net.enLigne = false; verifie(await C.pret({ mission: CLES }) && !!(await C.jeu({ mission: CLES })), 'hors ligne : l’ancienne sert toujours');
  relance(); net.coupeApres = 1 * MO; x = await C.ouvrir({ mission: CLES }).catch(function (e) { return e; });
  verifie(x && x.index && x.index.version === IDX.version, 'la nouvelle n’arrive pas entière : on roule avec l’ancienne, entière', x && x.message);
  relance(); x = await C.ouvrir({ mission: CLES });
  verifie(x.index.version === v2.version, 'elle arrive : on roule avec elle');
  verifie(await jusqua(function () { return noms().every(function (c) { return c === 'corniche.json' || c.indexOf('?v=' + v2.version + '-') > 0; }); }), 'et l’ancienne s’en va');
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

  /* une voiture refaite : son ancien poste sert tant que le nouveau n’est pas arrivé. Sans lui et sans réseau, on roulerait dans une caisse vide */
  neuf();
  var v5 = JSON.parse(JSON.stringify(IDX)), PP = 'voitures/pitchoun-poste.bin', PB = 'voitures/bastidon-poste.bin';
  [PP, PB].forEach(function (c) { net.change['data/corniche/' + c] = Buffer.from('celui d’hier, ' + c); v5.fichiers[c] = net.change['data/corniche/' + c].length; });
  net.change['data/corniche/corniche.json'] = Buffer.from(JSON.stringify(v5));
  await C.jeu({ mission: CLES }); await C.jeu({ mission: CLES, voiture: 'bastidon' });
  function poste(d2, c) { return d2.lire(c, 'bin').then(function (o) { return o.byteLength; }, function (z) { return z && z.code; }); }
  function hier(c) { return noms().indexOf(c + '?v=' + v5.version + '-' + v5.fichiers[c]) >= 0; }
  relance(); net.change = {}; d = (await C.jeu({ mission: CLES })).corniche; await jusqua(function () { return !hier(PP); });      // la table d’aujourd’hui, avec du réseau, au volant de la Pitchoun
  net.enLigne = false;
  verifie(await poste(d, PP) === IDX.fichiers[PP] && !hier(PP), 'une voiture refaite arrive : l’ancienne s’en va');
  verifie(await poste(d, PB) === v5.fichiers[PB], 'une autre n’est pas encore arrivée, et plus de réseau : l’ancienne sert toujours', String(await poste(d, PB)));
  relance(); net.enLigne = false; d = (await C.jeu({ mission: CLES, voiture: 'bastidon' })).corniche; n = await poste(d, PB); net.enLigne = true; net.coupeApres = -1; x = await poste(d, PB);
  verifie(n === v5.fichiers[PB] && x === n, 'même en rouvrant l’appli, ou si le réseau coupe en chemin', n + ', ' + x);
  relance(); d = (await C.jeu({ mission: CLES, voiture: 'bastidon' })).corniche; verifie(await poste(d, PB) === IDX.fichiers[PB], 'le réseau revient : on a la nouvelle');

  /* leurs bruits : avec la voiture qu’on prend et la circulation, jamais ceux d’une autre, et « paquet » les rend tout dépliés */
  neuf(); v4 = JSON.parse(JSON.stringify(IDX)); corps = fs.readFileSync(path.join(RACINE, 'data/corniche/voitures/pitchoun-sons.bin'));
  ['pitchoun', 'circulation', 'nacre'].forEach(function (c) { v4.fichiers['voitures/' + c + '-sons.bin'] = corps.length; net.change['data/corniche/voitures/' + c + '-sons.bin'] = corps; });
  net.change['data/corniche/corniche.json'] = Buffer.from(JSON.stringify(v4));
  x = (await C.jeu({ mission: CLES })).corniche; n = noms().filter(function (c) { return /-sons\.bin/.test(c); }).map(function (c) { return c.replace(/\?.*/, ''); }).sort().join();
  verifie(n === 'voitures/circulation-sons.bin,voitures/pitchoun-sons.bin', 'les bruits de la voiture et de la circulation viennent avec elles', n);
  net.demandes = []; p = await x.lire('voitures/pitchoun-sons.bin', 'paquet');
  verifie(p.meta && p.meta.v === 1 && p.meta.moteur && p[p.meta.moteur.charge[0].s] instanceof Int16Array && net.demandes.length === 0, 'lire(…, « paquet ») : déplié, sans rien redemander au réseau', p.meta && p.meta.moteur.charge.length + ' boucles en charge');
  verifie((await x.lire('voitures/pitchoun-sons.bin', 'bin')).byteLength === corps.length, 'et lire(…, « bin ») rend toujours le fichier tel quel');
  /* une route déjà sur le téléphone, une appli qui vient d’apprendre à faire du bruit : ni un réseau absent, ni un réseau qui traîne n’empêchent de partir */
  t = magasin[C.CACHE]; Array.from(t.keys()).forEach(function (u) { if (/-sons\.bin/.test(u)) t.delete(u); });
  relance(); n = (await C.poids({ mission: CLES })).manquants; net.enLigne = false; C.oublier(); p = await C.poids({ mission: CLES }); d = await erreurDe(C.jeu({ mission: CLES }));
  verifie(n === 2 * corps.length && p.manquants === 0 && d === null, 'il ne manque que les bruits, et pas de réseau : rien à réclamer, on part', n + ' puis ' + p.manquants + (d ? ', ' + d.message : ''));
  /* « fait » : ce que les bruits font attendre, tout le reste étant là. Le minuteur du chargeur le dit ; compter depuis le début mesurerait la charge de la machine */
  var fait = 0, met = globalThis.setInterval, ote = globalThis.clearInterval, vient;
  function retient() { net.lent['data/corniche/voitures/pitchoun-sons.bin'] = new Promise(function (oui) { vient = oui; }); }         // jusqu’à ce que l’essai dise « vient() »
  globalThis.setInterval = function (f, ms) { var h = met(f, ms); if (ms === 100) h.mis = Date.now(); return h; };
  globalThis.clearInterval = function (h) { if (h && h.mis) fait = Date.now() - h.mis; ote(h); };
  relance(); var patience = C._patience(400); retient(); x = (await C.jeu({ mission: CLES })).corniche;
  verifie(fait > 300 && fait < 2000 && x.absents.join() === 'voitures/pitchoun-sons.bin', 'des bruits qui traînent ne retiennent pas le départ', fait + ' ms, absents : ' + x.absents);
  vient(); p = await x.lire('voitures/pitchoun-sons.bin', 'paquet'); n = net.demandes.filter(function (q) { return /pitchoun-sons/.test(q.nom); }).length;
  verifie(p.meta.v === 1 && n === 1 && noms().filter(function (c) { return /pitchoun-sons/.test(c); }).length === 1, '… et se prennent en arrivant, sans les redemander', n + ' demande'); C._patience(patience);
  /* rien ne vient : trois secondes suffisent ; ils viennent, mais goutte à goutte : on leur en laisse dix */
  function sansBruits() { var m = magasin[C.CACHE]; Array.from(m.keys()).forEach(function (u) { if (/-sons\.bin/.test(u)) m.delete(u); }); relance(); net.lent = {}; net.goutte = {}; }
  sansBruits(); retient(); x = (await C.jeu({ mission: CLES })).corniche; vient();
  verifie(fait > 2800 && fait < 6000 && x.absents.join() === 'voitures/pitchoun-sons.bin', 'pas un octet de ses bruits en trois secondes : on part sans eux', fait + ' ms'); globalThis.setInterval = met; globalThis.clearInterval = ote;
  sansBruits(); net.goutte['data/corniche/voitures/pitchoun-sons.bin'] = Math.ceil(4000 / Math.ceil(corps.length / 65536)); t = Date.now(); x = (await C.jeu({ mission: CLES })).corniche; t = Date.now() - t;
  verifie(t > 3500 && !x.absents.length, 'ils arrivent, lentement : on les attend, au lieu de partir avec le moteur calculé', t + ' ms'); net.goutte = {};

  /* l’avion et la voiture se partagent le décor, sur le téléphone comme en mémoire */
  neuf(); await charge.garder('avion'); x = await C.poids({ mission: CLES }); verifie(x.socle.manquants === 0 && x.manquants < 6 * MO, 'qui a déjà volé ne reprend que Corniche', mo(x.manquants));
  x = await charge.jeu('voiture'); verifie(await charge.jeu('voiture') === x, 'une seconde partie ne redéplie rien'); await charge.jeu('avion'); verifie(await charge.jeu('voiture') !== x, 'l’autre jeu a pris la place : un seul décor déplié en mémoire');
  /* une photo du décor commun, illisible (la mémoire manquait) : jamais jetée, sinon l’avion et la voiture ne partiraient plus sans réseau ; le réseau en rend une neuve, sans faire attendre */
  var PHOTO = 'data/cote-azur/sol/2_2.webp', gardee = function () { var m = magasin['gggames-3d-1']; return m.get(Array.from(m.keys()).filter(function (u) { return u.indexOf('/cote-azur/sol/2_2.webp?') > 0; })[0]); }, rateImage = function () { pose('createImageBitmap', function () { return Promise.reject(new Error('mémoire')); }); };
  d = await charge.jeu('voiture'); avant = gardee(); rateImage(); net.enLigne = false; net.demandes = []; e = await erreurDe(d.image('sol/2_2.webp')); verifie(avant && e && e.code === 'abime' && gardee() === avant && !net.demandes.length, 'une photo du décor illisible, sans réseau : elle reste sur le téléphone', e && e.message);
  pose('createImageBitmap', lit); charge.oublier(); d = await charge.jeu('voiture'); x = await d.image('sol/2_2.webp'); verifie(x && x.width, '… on repart, et elle se lit');
  net.enLigne = true; rateImage(); net.demandes = []; net.lent[PHOTO] = new Promise(function (oui) { vient = oui; }); t = Date.now(); e = [await erreurDe(d.image('sol/2_2.webp')), await erreurDe(d.image('sol/2_2.webp'))]; t = Date.now() - t;
  verifie(e[0] && e[1] && t < 2000 && gardee() === avant && photosDici().length === 1, '… avec du réseau : elle reste aussi, une neuve se demande, une seule fois, et rien ne l’attend', t + ' ms, ' + photosDici().length + ' demande');
  vient(); await jusqua(function () { return gardee() !== avant; }); net.lent = {}; pose('createImageBitmap', lit); net.demandes = []; x = await d.image('sol/2_2.webp'); verifie(gardee() && gardee() !== avant && gardee().size === avant.size && x && x.width && !net.demandes.length, '… la neuve prend sa place, et se lit sans rien redemander');
  charge.oublier(); d = await charge.jeu('voiture'); avant = gardee(); rateImage(); net.coupeApres = 0; net.recu = 1; e = await erreurDe(d.image('sol/2_2.webp')); await jusqua(function () { return !net.enLigne; }); await pause(50); pose('createImageBitmap', lit); verifie(e && gardee() === avant && await d.image('sol/2_2.webp'), '… le réseau se coupe en route : l’ancienne est toujours là');
  /* deux demandes de la table qui se croisent, et l’une reste muette : l’autre a répondu, le réseau n’est pas sourd */
  relance(); n = 0; var vrai = globalThis.fetch;
  globalThis.fetch = function (u, o) { return /cote-azur\/monde\.json/.test(String(u && u.url || u)) && !n++ ? new Promise(function () {}) : vrai(u, o); };
  p = charge.poids('voiture'); await pause(20); x = await charge.jeu('voiture'); p = await p; globalThis.fetch = vrai; verifie(n === 2 && x && p && !p.manquants && !charge.sourd(), 'une demande de la table reste muette, l’autre a répondu : le réseau n’est pas sourd', n + ' demandes');
  /* le menu pèse encore quand on touche « Partir » : deux demandes de la table se croisent, et la première répond après la seconde, en plein téléchargement */
  neuf(); var direct = globalThis.fetch, premiere = null; n = 0;
  globalThis.fetch = function (u, o) { var r = direct(u, o); return /cote-azur\/monde\.json/.test(String(u && u.url || u)) && !n++ ? new Promise(function (oui) { premiere = function () { premiere = null; oui(r); }; }) : r; };
  p = charge.poids('voiture'); await pause(20); await charge.jeu('voiture', { progres: function (part) { if (part > 0.3 && premiere) premiere(); } }); await p; globalThis.fetch = direct; await pause(100);
  relance(); net.enLigne = false; x = await charge.jeu('voiture').catch(function (y) { return y; }); verifie(n === 2 && !premiere && x && x.monde, 'deux demandes de la table qui se croisent : le décor se garde quand même, et l’on repart sans réseau', x && x.message);

  console.log('--- L’avion en Europe, loin de la Côte d’Azur : sans ses photos ---');
  function photosDici() { return net.demandes.map(function (q) { return q.nom; }).filter(function (c) { return /cote-azur\/(aero|sol|loin\.webp)/.test(c); }); }
  neuf(); p = await charge.poids('avion'); p2 = await charge.poids('avion', { loin: true }); vus = {};
  verifie(p.manquants - p2.manquants > 5e6 && p2.manquants > 3e6 && p2.vide, 'un vol lointain attend bien moins', mo(p2.manquants) + ' au lieu de ' + mo(p.manquants));
  net.demandes = []; net.recu = 0; d = await charge.jeu('avion', { loin: true, progres: function (part, texte) { vus[texte] = 1; } });
  verifie(!photosDici().length && Math.abs(net.recu - p2.manquants) < 2e5 && d.partiel && d.monde && d.loin && !/décor…|photo/i.test(Object.keys(vus)[1]), 'aucune photo d’ici n’est demandée, et le poids annoncé était le bon', mo(net.recu) + ' ; « ' + Object.keys(vus)[1] + ' »');
  x = await d.image('sol/2_2.webp'); verifie(x && x.width && photosDici().join() === 'data/cote-azur/sol/2_2.webp', 'si le joueur vient quand même jusqu’ici, chaque photo arrive à la demande');
  verifie(await charge.jeu('avion', { loin: true }) === d, 'un second vol lointain ne redéplie rien');
  relance(); net.enLigne = false; verifie((await charge.poids('avion', { loin: true })).manquants === 0 && !!(await charge.jeu('avion', { loin: true })).monde, 'le lendemain, sans réseau : il repart');
  e = await erreurDe(charge.jeu('avion')); verifie(e && e.code === 'hors-ligne', 'un vol au-dessus d’ici, lui, le dit poliment', e && e.message);
  neuf(); net.enLigne = false; magasin['gggames-3d-1'] = new Map([[SITE + 'data/cote-azur/monde.json', new Blob([JSON.stringify(monde)])], [SITE + 'data/cockpits/poids.json', new Blob(['{}'])]]);
  e = await erreurDe(charge.jeu('avion', { loin: true })); verifie(e && e.code === 'hors-ligne' && /le simulateur \(/.test(e.message) && !/décor|partout/.test(e.message), 'hors ligne, sans le simulateur : le vol lointain dit ce qui lui manque', e && e.message);
  /* un Wi-Fi sans Internet : le téléphone se croit en ligne, la demande échoue. Le menu s’en sert pour dire « Pas de réseau » */
  neuf(); await charge.jeu('avion', { loin: true }); relance(); vus = [charge.sourd()];
  vraiFetch = globalThis.fetch; globalThis.fetch = function () { return Promise.reject(new TypeError('Load failed')); };
  await charge.poids('avion'); vus.push(charge.sourd()); globalThis.fetch = vraiFetch;
  await charge.poids('avion'); vus.push(charge.sourd()); net.enLigne = false; vus.push(charge.sourd());
  verifie(vus.join() === 'false,true,false,true', 'un Wi-Fi sans Internet se reconnaît, et s’oublie dès que le réseau répond', vus.join());
  neuf(); await charge.jeu('avion', { loin: true }); relance();
  net.enLigne = true; p = await charge.poids('avion'); net.demandes = []; net.recu = 0; x = await charge.jeu('avion');
  verifie(!x.partiel && !p.vide && Math.abs(net.recu - p.manquants) < 1e5 && photosDici().length > 20 && await charge.jeu('avion', { loin: true }) === x, 'avec du réseau, il ne prend que les photos qui manquaient ; ensuite, tout sert à tous les vols', mo(net.recu));
  /* un décor plus récent, un vol lointain : il se contente du nécessaire, et l’ancien décor entier reste sur le téléphone tant que le nouveau ne l’est pas */
  var m2 = JSON.parse(JSON.stringify(monde)); m2.version = (monde.version || 1) + 1; net.change['data/cote-azur/monde.json'] = Buffer.from(JSON.stringify(m2));
  relance(); x = await charge.jeu('avion', { loin: true }); await pause(300); verifie(x.monde.version === m2.version && x.partiel && !photosDici().length, 'décor mis à jour : le vol lointain ne prend pas les nouvelles photos', mo(net.recu));
  relance(); net.enLigne = false; x = await charge.jeu('avion'); verifie(x.monde.version === monde.version && !x.partiel, '… et l’on vole toujours ici sans réseau, avec l’ancien');
  relance(); x = await charge.jeu('avion'); n = 0; await jusqua(function () { return Array.from(magasin['gggames-3d-1'].keys()).every(function (k) { return !/cote-azur\/.+\?v=/.test(k) || k.indexOf('?v=' + m2.version + '-') > 0; }) || n++ > 200; });
  verifie(x.monde.version === m2.version && n <= 200, 'le nouveau arrive en entier au premier vol d’ici, et l’ancien s’en va');

  /* le moteur 3D rangé abîmé : il se charge sans une erreur, et le jeu partait sans lui, à chaque fois ; « Recharger l’application » garde le décor, donc lui aussi */
  delete net.change['data/cote-azur/monde.json']; neuf(); await charge.jeu('avion', { loin: true }); var cleTrois = SITE + charge.TROIS.url + '?v=' + charge.TROIS.v;
  var abime = function (b) { relance(); magasin['gggames-3d-1'].set(cleTrois, b || new Blob(['var THREE'])); delete globalThis.THREE; };
  abime(); net.enLigne = false; e = await erreurDe(charge.jeu('avion', { loin: true }));
  verifie(e && e.code === 'script' && magasin['gggames-3d-1'].has(cleTrois), 'moteur 3D abîmé, sans réseau : on le dit, et rien n’est jeté', e && e.message);
  abime(); x = await charge.jeu('avion', { loin: true }).catch(function (y) { return y; });
  verifie(!!x.monde && !!globalThis.THREE && magasin['gggames-3d-1'].get(cleTrois).size === charge.TROIS.octets, '… avec du réseau : un neuf prend sa place, et l’on part', x.code);
  x = new Blob([new Uint8Array(charge.TROIS.octets)]); x.casse = true; abime(x); net.enLigne = false; e = await erreurDe(charge.jeu('avion', { loin: true })); abime(x);
  x = await charge.jeu('avion', { loin: true }).catch(function (y) { return y; });
  verifie(e && e.code === 'script' && !!x.monde && !!globalThis.THREE && !magasin['gggames-3d-1'].has(cleTrois), 'de la bonne taille, mais illisible : pareil, il laisse la place à un neuf', x.code);
  relance(); await charge.jeu('avion', { loin: true }); verifie(magasin['gggames-3d-1'].get(cleTrois).size === charge.TROIS.octets, '… gardé pour la suite');

  console.log('--- Une nouvelle version de l’appli, pendant que l’on est dans le menu ---');
  var R = GG.sim.route, pas = [];
  function voit() { pas.push(charge.occupe()); }                                                          // le tout premier pas part dans le geste, avant la promesse
  neuf(); verifie(charge.occupe() === false, 'rien ne se télécharge : l’appli peut se recharger');
  await C.jeu({ mission: CLES, progres: voit }); n = pas.length; await C.toutGarder({ force: true, progres: voit });
  verifie(n > 20 && pas.length > n + 20 && pas.slice(1).every(Boolean), 'une mission ou toute la côte se télécharge : elle attend', pas.length + ' pas');
  verifie(charge.occupe() === false, 'puis elle n’attend plus');
  neuf(); net.coupeApres = MO; await erreurDe(C.jeu({ mission: CLES })); verifie(charge.occupe() === false, 'ni quand le téléchargement est coupé en route');
  neuf(); await C.jeu({ mission: CLES }); relance(); delete GG.sim.route; GG.versionNeuve = true; n = scripts.length; p = await C.poids({ mission: CLES }); delete GG.versionNeuve;
  verifie(p.manquants === 0 && p.estime && scripts.length === n, 'peser une mission ne va pas chercher un morceau de la nouvelle : cela attend « Démarrer »');
  p = await C.poids({ mission: CLES }); GG.sim.route = R; x = await C.poids({ mission: CLES }); verifie(p.estime && !x.estime, 'un morceau qui n’est pas arrivé est redemandé, au lieu de rouler sans carte');

  console.log('--- Poids total ---');
  n = Object.keys(IDX.fichiers).reduce(function (a, c) { return a + IDX.fichiers[c]; }, 0);
  verifie(n < 25 * MO, 'data/corniche tient sous 25 Mo', mo(n));
  verifie(Object.keys(IDX.fichiers).every(function (c) { return fs.existsSync(path.join(RACINE, 'data/corniche', c)) && fs.statSync(path.join(RACINE, 'data/corniche', c)).size === IDX.fichiers[c]; }), 'chaque fichier annoncé existe, à l’octet près');

  function total(l) { return l.reduce(function (a, c) { return a + (IDX.fichiers[c.split('?')[0]] || 0); }, 0); }
  console.log(rates.length ? '\n' + rates.length + ' ÉCHEC(S) : ' + rates.join(' ; ') : '\nChargeur de Corniche : tout est bon (' + ok + ').');
  process.exit(rates.length ? 1 : 0);
})().catch(function (e) { console.log('  RATE ' + (e && e.stack || e)); process.exit(1); });
