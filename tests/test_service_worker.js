/*
 * Le gardien des fichiers (sw.js), joué pour de bon dans un bac à sable : un faux serveur et de fausses réserves.
 * Première installation, installation coupée puis reprise, fichier manquant, version qui recule, « quelle version sert ? », réseau muet.
 *   node tests/test_service_worker.js
 */
'use strict';
if (require.main !== module) return;
const fs = require('fs'), path = require('path'), vm = require('vm');
const SW = fs.readFileSync(path.join(__dirname, '..', 'sw.js'), 'utf8'), SITE = 'https://essai.test/appli/', VERSION = /var CACHE = '(gggames-v\d+)'/.exec(SW)[1];
let failures = 0;
function check(n, c, e) { if (c) console.log('  OK  ' + n); else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); } }
const pause = ms => new Promise(f => setTimeout(f, ms));

/* un téléphone : ses réserves restent d'une ouverture à l'autre, le gardien, lui, est relancé à neuf */
function telephone() {
  const T = { boites: {}, journal: [], regle: null, prend: 0 };
  const url = u => new URL(typeof u === 'string' ? u : u.url, SITE).href, nue = u => url(u).split('?')[0], nom = u => nue(u).replace(SITE, '');
  T.la = n => [...(T.boites[n] || new Map()).keys()].map(nom);
  const boite = n => {
    const m = T.boites[n] = T.boites[n] || new Map(), c = {
      match: (u, o) => Promise.resolve([...m.keys()].filter(k => (o && o.ignoreSearch ? k.split('?')[0] === nue(u) : k === url(u))).map(k => new Response(m.get(k)))[0]),
      put: (u, r) => r.text().then(t => { m.set(url(u), t); }),
      add: q => monde.fetch(q).then(r => { if (!r.ok) throw new TypeError('add'); return c.put(q, r); }),
      keys: () => Promise.resolve([...m.keys()].map(k => ({ url: k }))),
      delete: u => Promise.resolve(m.delete(url(u)))
    };
    return c;
  };
  const ecoute = {}, monde = {
    console, URL, Response, Promise, clearTimeout, setTimeout: (f, ms) => setTimeout(f, ms / 100),            // cent fois plus vite : dix secondes durent un dixième
    Request: function (u, o) { this.url = url(u); this.method = 'GET'; this.cache = (o || {}).cache; this.headers = { get: () => null }; },
    self: { addEventListener: (n, f) => { ecoute[n] = f; }, location: new URL(SITE), skipWaiting: () => { T.prend++; }, clients: { claim: () => Promise.resolve() } },
    caches: { keys: () => Promise.resolve(Object.keys(T.boites)), open: n => Promise.resolve(boite(n)), delete: n => Promise.resolve(delete T.boites[n]), match: u => Promise.all(Object.keys(T.boites).map(n => boite(n).match(u))).then(l => l.find(Boolean)) },
    fetch: q => { const n = nom(q), r = T.regle && T.regle(n, T.journal.length); T.journal.push({ nom: n, frais: q.cache === 'reload' }); return r === undefined || r === null ? Promise.resolve(new Response('neuf ' + n)) : Promise.resolve(r); }
  };
  vm.runInNewContext(SW, monde);
  const joue = (quoi, evt) => { let p = null; ecoute[quoi](Object.assign({ waitUntil: x => { p = x; }, respondWith: x => { p = x; } }, evt)); return p; };
  T.installe = () => { T.journal = []; T.prend = 0; return joue('install').then(() => 'installée', e => 'refusée : ' + e.message); };
  T.active = () => joue('activate');
  T.demande = (u, o) => joue('fetch', { request: Object.assign({ method: 'GET', url: url(u), headers: { get: () => null } }, o) });
  T.dit = d => new Promise(f => { ecoute.message({ data: d, ports: [{ postMessage: f }] }); setTimeout(() => f('rien'), 50); });
  return T;
}
const cote = (T, f) => Object.keys(T.boites).filter(f).reduce((s, n) => s + T.boites[n].size, 0), panne = () => Promise.reject(new TypeError('Failed to fetch'));

(async function () {
  console.log('--- Installation ---');
  let T = telephone(), x = await T.installe();
  const tout = T.journal.length, assets = T.la(VERSION).length;
  check('un téléphone neuf : tout vient, une fois chacun, et la version prend la main', x === 'installée' && T.prend === 1 && assets > 100 && new Set(T.journal.map(j => j.nom)).size === tout && cote(T, () => true) === tout, [x, assets, tout, T.prend]);
  check('… toujours frais, jamais du cache du navigateur', T.journal.every(j => j.frais));
  x = await T.installe(); check('… réinstallée par-dessus : rien à reprendre', x === 'installée' && !T.journal.length, [x, T.journal.length]);

  T = telephone(); T.regle = (n, k) => (k >= 60 ? panne() : null); x = await T.installe();
  const gardes = cote(T, () => true), avant = Object.keys(T.boites).map(n => T.la(n)).flat();
  check('coupée en route : elle ne prend pas la main', /refusée/.test(x) && T.prend === 0 && gardes === 60, [x, T.prend, gardes]);
  T.regle = null; x = await T.installe();
  check('… reprise : seulement ce qui manquait, et la version prend la main', x === 'installée' && T.prend === 1 && T.journal.length === tout - gardes && !T.journal.some(j => avant.includes(j.nom)) && cote(T, () => true) === tout, [x, T.journal.length, tout - gardes]);

  T = telephone(); T.regle = n => (n === 'js/sim/avion-jeu.js' ? new Response('', { status: 404 }) : null); x = await T.installe();
  check('un fichier léger pas encore en ligne n’empêche rien', x === 'installée' && T.prend === 1 && !T.la(VERSION).includes('js/sim/avion-jeu.js'), x);
  T = telephone(); T.regle = n => (n === 'js/app.js' ? new Response('', { status: 404 }) : null); x = await T.installe();
  check('un fichier de l’appli, si : elle ne démarrerait pas', /refusée : js\/app\.js : 404/.test(x) && T.prend === 0, x);
  T = telephone(); T.regle = n => (n === 'js/sim/avion-jeu.js' ? new Response('', { status: 503 }) : null); x = await T.installe();
  check('un serveur en panne n’est pas un fichier absent', /refusée : js\/sim\/avion-jeu\.js : 503/.test(x) && T.prend === 0, x);

  T = telephone(); T.boites['gggames-v99999'] = new Map(); x = await T.installe();
  check('une version plus récente est déjà là : on n’y revient pas, et l’on ne prend rien', /plus récente/.test(x) && !T.journal.length && T.prend === 0, x);
  T = telephone(); ['gggames-v1', 'gggames-v99999', 'gggames-3d-1', 'gggames-corniche-1', 'gggames-quad-1', 'gggames-europe-1', 'gggames-audio-1', VERSION].forEach(n => { T.boites[n] = new Map(); }); await T.active();
  check('en prenant la main : les vieilles versions s’en vont ; les décors, les sons et la version suivante restent', !T.boites['gggames-v1'] && Object.keys(T.boites).length === 7, Object.keys(T.boites));

  console.log('--- Au quotidien ---');
  T = telephone(); await T.installe(); T.journal = [];
  check('« quelle version sert cette page ? » : la sienne', await T.dit({ t: 'version' }) === VERSION && await T.dit({ t: 'autre' }) === 'rien' && await T.dit(null) === 'rien');
  check('un fichier de l’appli vient de la réserve, sans réseau, avec ou sans « ? »', await (await T.demande('js/app.js')).text() === 'neuf js/app.js' && await (await T.demande('js/app.js?x=1')).text() === 'neuf js/app.js' && !T.journal.length);
  check('« Recharger l’application » interroge bien le site : une question HEAD n’est jamais prise en main', T.demande('sw.js', { method: 'HEAD' }) === null);
  T.regle = n => (n === 'js/tout-neuf.js' ? new Promise(() => {}) : null); let d = Date.now();
  x = await T.demande('js/tout-neuf.js').then(() => 'venu', e => e.message); d = Date.now() - d;
  check('un fichier que la réserve n’a pas, sur un réseau connecté mais muet : dix secondes, puis la page s’en passe', /réseau muet/.test(x) && d >= 90 && d < 5000, [x, d]);
  T.regle = n => (n === 'js/tout-neuf.js' ? pause(20).then(() => new Response('le voici')) : null); x = await (await T.demande('js/tout-neuf.js')).text(); await pause(20); T.regle = panne;
  check('… il arrive à temps : servi, et gardé pour la suite', x === 'le voici' && await (await T.demande('js/tout-neuf.js')).text() === 'le voici', x);
  T.regle = () => pause(200).then(() => new Response('lent')); x = await T.demande('https://ailleurs.test/x').then(r => r.text(), e => e.message);
  check('… un autre site n’a pas de limite', x === 'lent', x);

  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nLe gardien des fichiers : tout est bon.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
