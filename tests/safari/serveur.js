/*
 * Le serveur des essais Safari : node tests/safari/serveur.js <port> [dossier]. Il sert l’appli telle quelle et glisse dans index.html un script qui
 * interdit tout hôte extérieur (le relais et la météo coûtent ou dérangent), garde les erreurs de la page (window.__erreurs, window.__dehors), compte
 * les images (window.__images) et, si localStorage « essai-oreille » est posé, écoute la sortie du son (window.ENTEND() : niveau efficace).
 * GG_SANS : les adresses qui ressemblent à ce motif répondent « introuvable » (sons.bin : les moteurs enregistrés manquent, le jeu les calcule).
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const R = path.resolve(process.argv[3] || path.join(__dirname, '../..')), SANS = process.env.GG_SANS ? new RegExp(process.env.GG_SANS) : null;
const T = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json', png: 'image/png', webp: 'image/webp', avif: 'image/avif', jpg: 'image/jpeg', svg: 'image/svg+xml', woff2: 'font/woff2', txt: 'text/plain; charset=utf-8', m4a: 'audio/mp4', mp3: 'audio/mpeg' };
const GARDE = '<script>(' + function () {
  var E = window.__erreurs = [], H = window.__dehors = [], ici = location.host;
  addEventListener('error', function (e) { E.push('erreur : ' + (e.message || e.target && (e.target.src || e.target.href) || '?') + ' ' + (e.filename || '').split('/').pop() + ':' + (e.lineno || '')); }, true);
  addEventListener('unhandledrejection', function (e) { E.push('promesse : ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)); });
  ['error', 'warn'].forEach(function (n) { var f = console[n]; console[n] = function () { if (E.length < 200 && !/three\.min\.js" are deprecated|Photo lointaine remise à plus tard/.test([].join.call(arguments, ' '))) E.push('console.' + n + ' : ' + [].slice.call(arguments).map(String).join(' ').slice(0, 400)); return f.apply(console, arguments); }; });
  var f = window.fetch; window.fetch = function (u) { var h = new URL(typeof u === 'string' ? u : u.url || String(u), document.baseURI); if (h.host !== ici && !/^(blob|data):$/.test(h.protocol)) { H.push(h.href.split('?')[0]); return Promise.reject(new TypeError('hôte extérieur interdit pendant l’essai')); } return f.apply(this, arguments); };
  var x = XMLHttpRequest.prototype.open; XMLHttpRequest.prototype.open = function (m, u) { var h = new URL(u, document.baseURI); if (h.host !== ici) { H.push(h.href.split('?')[0]); throw new Error('hôte extérieur interdit pendant l’essai'); } return x.apply(this, arguments); };
  window.__images = 0; (function une() { window.__images++; requestAnimationFrame(une); })();
  if (!window.AudioContext || !window.AnalyserNode || !localStorage.getItem('essai-oreille')) return;
  var relie = AudioNode.prototype.connect, micro = null;
  AudioNode.prototype.connect = function (d) {
    if (!(d instanceof AudioDestinationNode) || this.context instanceof OfflineAudioContext) return relie.apply(this, arguments);
    var c = this.context; if (!c.oreille) { c.oreille = c.createAnalyser(); c.oreille.fftSize = 8192; relie.call(c.oreille, d); }
    micro = c.oreille; return relie.call(this, micro);
  };
  window.ENTEND = function () { if (!micro || micro.context.state !== 'running') return 0; var t = new Float32Array(8192), n = 0, i; micro.getFloatTimeDomainData(t); for (i = 0; i < 8192; i++) n += t[i] * t[i]; return Math.sqrt(n / 8192); };
} + ')();</script>';
http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(R, path.normalize(p)); if (!f.startsWith(R)) { r.writeHead(403); return r.end(); }
  if (SANS && SANS.test(q.url)) { r.writeHead(404, { 'content-type': 'text/plain' }); return r.end('introuvable'); }
  fs.readFile(f, (e, d) => {
    if (e) { r.writeHead(404, { 'content-type': 'text/plain' }); return r.end('introuvable'); }
    if (p === '/index.html') d = Buffer.from(d.toString('utf8').replace(/<head>/i, t => t + GARDE));
    r.writeHead(200, { 'content-type': T[path.extname(f).slice(1)] || 'application/octet-stream', 'content-length': d.length, 'cache-control': 'no-cache' }); r.end(q.method === 'HEAD' ? undefined : d);
  });
}).listen(+process.argv[2] || 8642, () => console.log('port ' + (+process.argv[2] || 8642) + ', ' + R));
