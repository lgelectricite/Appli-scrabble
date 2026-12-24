/* node serveur.js [port] : petit serveur de l'atelier du jeu ; / = le depot (lecture seule), /atelier/ = ce dossier. Port 8801 d'office.
 * js/sim/quad-jeu.js : l'assemblage de ce dossier (outils/assembler.sh), sauf DEPOT=1.
 * js/sim/quad-(modeles|missions|sons|carte).js : ceux du depot s'ils existent, sinon les emprunts de ce dossier. SANS=quad-sons,quad-carte : fait comme si ces fichiers manquaient.
 * data/quad/vehicules/(grillon|sauterelle|tarasque)* : ceux du depot s'ils existent, sinon ceux du sanglier. */
var http = require('http'), fs = require('fs'), path = require('path');
var DEPOT = '/home/user/appli-scrabble', ICI = path.resolve(__dirname, '..'), SANS = (process.env.SANS || '').split(',').filter(Boolean), FORCE = process.env.DOUBLURE === '1';
var T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8', '.bin': 'application/octet-stream', '.txt': 'text/plain; charset=utf-8' };
var AUTRES = ['grillon', 'sauterelle', 'tarasque'];
function sosie(f) { var i, b = path.basename(f); if (fs.existsSync(f)) return f; for (i = 0; i < 3; i++) if (b.indexOf(AUTRES[i]) === 0) return path.join(path.dirname(f), b.replace(AUTRES[i], 'sanglier')); return f; }
/* la table des poids suit d'une mise a jour les ateliers qui livrent : on la sert avec les poids du moment */
function table(f, r) {
  var t = JSON.parse(fs.readFileSync(f, 'utf8')), d = path.dirname(f), k, b;
  AUTRES.forEach(function (v) { Object.keys(t.fichiers).forEach(function (c) { if (c.indexOf('vehicules/sanglier') === 0 && !t.fichiers[c.replace('sanglier', v)]) t.fichiers[c.replace('sanglier', v)] = 1; }); });
  ['barnabe', 'esterel', 'esteron'].forEach(function (c) { ['-fin.bin', '-hd.bin'].forEach(function (q) { if (fs.existsSync(path.join(d, 'cartes', c + q))) t.fichiers['cartes/' + c + q] = 1; }); });
  for (k in t.fichiers) try { t.fichiers[k] = fs.statSync(sosie(path.join(d, k))).size; } catch (e) { delete t.fichiers[k]; }
  b = Buffer.from(JSON.stringify(t)); r.writeHead(200, { 'content-type': 'application/json', 'content-length': b.length, 'cache-control': 'no-store' }); r.end(b);
}
/* atelier « rouler ensemble, la partie » : meme serveur, ce dossier-ci sous /atelier/ */
http.createServer(function (q, r) {
  var u = decodeURIComponent(q.url.split('?')[0]), base = DEPOT, f, i, m;
  if (u === '/') u = '/index.html';
  if (u.indexOf('/atelier/') === 0) { base = ICI; u = u.slice(8); }
  for (i = 0; i < SANS.length; i++) if (u === '/js/sim/' + SANS[i] + '.js') { r.writeHead(404); r.end('absent'); return; }
  f = path.normalize(path.join(base, u));
  if (f.indexOf(base) !== 0) { r.writeHead(403); r.end(); return; }
  if (u === '/js/sim/quad-jeu.js' && process.env.DEPOT !== '1') f = path.join(ICI, 'quad-jeu.js');
  /* COPIE=quad-physique,quad-sol : ces fichiers-la viennent de la copie d'essai (copie/js/sim), pas encore livres */
  if (process.env.COPIE && (m = /^\/js\/sim\/([a-z-]+)\.js$/.exec(u)) && process.env.COPIE.split(',').indexOf(m[1]) >= 0) f = path.join(ICI, 'copie/js/sim', m[1] + '.js');
  if (u === '/js/sim/quad-modeles.js' && (FORCE || !fs.existsSync(f))) f = path.join(ICI, 'quad-modeles-doublure.js');
  if ((m = /^\/js\/sim\/(quad-missions|quad-sons|quad-carte)\.js$/.exec(u)) && !fs.existsSync(f)) f = path.join(ICI, 'emprunts', m[1] + '.js');
  if (u.indexOf('/data/quad/vehicules/') === 0) f = sosie(f);
  if (u === '/data/quad/quad.json') { table(f, r); return; }
  /* quad-ponts.js est arrive avant son inscription dans les tables de charge.js : on l'y met ici, comme le fera le chef d'orchestre */
  if (u === '/js/sim/charge.js' && fs.existsSync(path.join(DEPOT, 'js/sim/quad-ponts.js'))) {
    var c = fs.readFileSync(f, 'utf8'); if (c.indexOf("'quad-ponts'") < 0) c = c.replace("'quad-effets', 'quad-nature'", "'quad-ponts', 'quad-effets', 'quad-nature'").replace("'quad-effets': 'quadEffets'", "'quad-ponts': 'quadPonts', 'quad-effets': 'quadEffets'");
    c = Buffer.from(c); r.writeHead(200, { 'content-type': T['.js'], 'content-length': c.length, 'cache-control': 'no-store' }); r.end(c); return;
  }
  fs.stat(f, function (e, s) {
    if (e || !s.isFile()) { r.writeHead(404); r.end('absent'); return; }
    r.writeHead(200, { 'content-type': T[path.extname(f)] || 'application/octet-stream', 'content-length': s.size, 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(r);
  });
}).listen(+process.argv[2] || 8801, '127.0.0.1', function () { console.log(+process.argv[2] || 8801); });
