/*
 * Un petit pilote WebDriver, sans dépendance, pour jouer l’appli dans le vrai Safari (.github/workflows/safari.yml, machines macOS de GitHub) :
 *   ouvrir({ sur: 'mac' })       Safari du Mac
 *   ouvrir({ sur: 'iphone' })    Mobile Safari, dans le simulateur d’iPhone (le même WebKit que le téléphone, la puce graphique du Mac)
 * Rien n’est simulé dans la page ; serveur.js interdit seulement les hôtes extérieurs (relais, météo).
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { spawn, spawnSync } = require('child_process');
const attends = ms => new Promise(ok => setTimeout(ok, ms));
const sh = (c, ms) => { const r = spawnSync('/bin/bash', ['-c', c], { encoding: 'utf8', timeout: ms || 60000, maxBuffer: 1 << 26 }); return ((r.stdout || '') + (r.stderr || '')).trim(); };
exports.attends = attends; exports.sh = sh;
/* au bout de tant de minutes, l’essai s’arrête de lui-même en disant où il en était : coupé par GitHub, il ne laisse ni journal ni photo */
exports.garde = (minutes, ou) => setTimeout(() => { console.log('ÉCHEC : plus de ' + minutes + ' minutes, ' + ou()); process.exit(1); }, minutes * 60000).unref();

/* le serveur de l’essai, à part pour que rien ne l’arrête ; sans : motif des adresses qui manquent (serveur.js) */
exports.serveur = async function (sans) {
  if (process.env.GG_URL) return process.env.GG_URL;                       // le site en ligne, par exemple : pour comparer
  const port = 8642, e = Object.assign({}, process.env); if (sans) e.GG_SANS = sans;
  const x = spawn(process.execPath, [path.join(__dirname, 'serveur.js'), String(port)], { env: e, stdio: 'ignore' }); process.on('exit', () => x.kill()); await attends(1000);
  return 'http://localhost:' + port + '/index.html';
};

/* ce que macOS a écrit d’un processus tombé depuis t0 : le nom, la cause, et la pile du fil en faute ; le rapport entier est copié dans vers */
exports.incidents = function (t0, vers) {
  const d = path.join(process.env.HOME, 'Library/Logs/DiagnosticReports'), l = [];
  [d, '/Library/Logs/DiagnosticReports'].forEach(D => { let f = []; try { f = fs.readdirSync(D); } catch (e) { return; }
    f.filter(n => /\.(ips|crash)$/.test(n) && fs.statSync(path.join(D, n)).mtimeMs > t0).forEach(n => {
      const t = fs.readFileSync(path.join(D, n), 'utf8'); fs.mkdirSync(vers, { recursive: true }); fs.writeFileSync(path.join(vers, n), t);
      let r = { fichier: n }; try { const j = JSON.parse(t.slice(t.indexOf('\n') + 1)), q = j.threads[j.faultingThread], im = j.usedImages; r = { fichier: n, processus: j.procName, exception: j.exception, fin: j.termination, asi: j.asi, fil: q.name || q.queue || '', pile: q.frames.slice(0, 30).map(x => (im[x.imageIndex].name || '?') + ' ' + (x.symbol || '+' + x.imageOffset)) }; } catch (e) { r.illisible = String(e); }
      l.push(r);
    }); });
  return l;
};

/* l’iPhone simulé : celui que l’on demande, à défaut un Pro Max (440 × 956 points, l’écran de notre joueur), le plus récent qui soit là ; allumé, prêt à recevoir Safari */
exports.telephone = function (nom) {
  const l = JSON.parse(sh('xcrun simctl list -j devices available', 120000).replace(/^[^{]*/, '')).devices, tous = [];
  Object.keys(l).filter(k => /iOS/.test(k)).sort().reverse().forEach(k => l[k].forEach(a => { if (/^iPhone/.test(a.name)) tous.push({ id: a.udid, nom: a.name, ios: k.replace(/^.*iOS-/, '').replace(/-/g, '.') }); }));
  const a = tous.find(q => q.nom === nom) || tous.find(q => /^iPhone \d+ Pro Max$/.test(q.nom)) || tous.find(q => /^iPhone \d+$/.test(q.nom)) || tous[0]; if (!a) throw new Error('aucun iPhone simulé sur cette machine');
  a.demarre = sh('xcrun simctl boot ' + a.id + '; xcrun simctl bootstatus ' + a.id + ' -b | tail -1', 600000);
  return a;
};

/* un iPhone simulé qui s’allume lance cent petits programmes d’un coup (widgets, actualités…) : la machine s’essouffle, et Safari perd l’image en plein chargement.
   On attend que sa charge retombe, huit minutes au plus (ouvrir({ calme: true })) */
exports.calme = async function () {
  const t = Date.now(); let c;
  do { await attends(10000); c = parseFloat(sh('sysctl -n vm.loadavg').replace(/^[{\s]+/, '').replace(',', '.')) || 0; } while (c >= 8 && Date.now() - t < 480000);
  const d = Math.round((Date.now() - t) / 1000) + ' s, charge ' + c;
  console.log(c < 8 ? '    la machine s’est calmée en ' + d : '    la machine est encore débordée après ' + d + ' ; on joue quand même. Les plus gourmands :\n' + sh('ps -axo pcpu,pid,comm -r | head -8'));
};

/* un appui fait par la page : un sélecteur, ou un point de la fenêtre */
const TOUCHE = quoi => {
  const e = typeof quoi === 'string' ? document.querySelector(quoi) : document.elementFromPoint(quoi[0], quoi[1]); if (!e) throw new Error('rien à toucher : ' + quoi);
  const b = e.getBoundingClientRect(), x = typeof quoi === 'string' ? b.left + b.width / 2 : quoi[0], y = typeof quoi === 'string' ? b.top + b.height / 2 : quoi[1];
  const o = { bubbles: true, cancelable: true, composed: true, clientX: x, clientY: y, pointerId: 77, pointerType: 'touch', isPrimary: true, button: 0, buttons: 1 };
  e.dispatchEvent(new PointerEvent('pointerdown', o)); e.dispatchEvent(new PointerEvent('pointerup', Object.assign({}, o, { buttons: 0 }))); e.dispatchEvent(new MouseEvent('click', o)); return true;
};
/* qui a levé une erreur dans la page, et par où l’on y était venu : Safari ne dit souvent que « The object is in an invalid state. » */
const GUETTE = () => {
  if (window.__fautes) return 0; const l = window.__fautes = [], note = (ou, e) => { if (l.length < 40) l.push(ou + ' : ' + (e && (e.name + ' ' + e.message)) + ' | ' + String(e && e.stack || '').split('\n').slice(0, 9).map(x => x.replace(/https?:\/\/[^/]*\//, '')).join(' < ')); };
  const dis = a => { if (!a || typeof a !== 'object') return String(a).slice(0, 60); return (a.constructor && a.constructor.name || 'objet') + (a.width !== undefined ? ' ' + a.width + '×' + a.height : '') + (a instanceof Blob ? ' ' + a.type + ' ' + a.size : ''); };
  const enveloppe = (o, k, nom) => { const f = o[k]; if (typeof f !== 'function' || f.guette) return; const g = function () { let r; try { r = f.apply(this, arguments); } catch (e) { note(nom + '.' + k + '(' + [].map.call(arguments, dis).join(', ') + ')', e); throw e; } if (r && typeof r.then === 'function') r.then(null, e => note(nom + '.' + k + '(' + [].map.call(arguments, dis).join(', ') + '), promesse', e)); return r; }; g.guette = true; try { o[k] = g; } catch (e) { /* tant pis */ } };
  ['CanvasRenderingContext2D', 'AudioContext', 'BaseAudioContext', 'AudioScheduledSourceNode', 'AudioBufferSourceNode', 'AudioParam', 'AudioNode', 'Animation', 'Element', 'HTMLElement', 'HTMLCanvasElement', 'Document', 'WakeLock', 'ScreenOrientation', 'Cache', 'CacheStorage', 'Response', 'Blob', 'ServiceWorkerRegistration', 'IDBObjectStore'].forEach(n => { const P = window[n] && window[n].prototype; if (P) Object.getOwnPropertyNames(P).forEach(k => { const d = Object.getOwnPropertyDescriptor(P, k); if (k !== 'constructor' && d && typeof d.value === 'function' && d.writable) enveloppe(P, k, n); }); });
  ['texImage2D', 'texSubImage2D', 'texStorage2D', 'texImage3D', 'texSubImage3D', 'readPixels', 'bufferData', 'bufferSubData', 'compileShader', 'linkProgram'].forEach(k => window.WebGL2RenderingContext && enveloppe(WebGL2RenderingContext.prototype, k, 'WebGL2'));
  enveloppe(window, 'createImageBitmap', 'window'); addEventListener('unhandledrejection', e => note('promesse sans suite', e.reason)); addEventListener('error', e => note('erreur', e.error || e)); return 1;
};
const VUE = () => new Promise(ok => {
  const c = [...document.querySelectorAll('#sim-plein canvas')].sort((a, b) => b.width * b.height - a.width * a.height).find(c => { try { return !!c.getContext('webgl2'); } catch (e) { return false; } }); if (!c) return ok(null);
  /* demandée ici, cette image passe après celle du jeu, avant que le navigateur ne l’emporte */
  requestAnimationFrame(() => {
    const g = c.getContext('webgl2'), l = g.drawingBufferWidth, h = g.drawingBufferHeight, f = g.getParameter(g.READ_FRAMEBUFFER_BINDING), b = g.getParameter(g.PIXEL_PACK_BUFFER_BINDING), p = new Uint8Array(l * h * 4);
    g.bindFramebuffer(g.READ_FRAMEBUFFER, null); g.bindBuffer(g.PIXEL_PACK_BUFFER, null); g.readPixels(0, 0, l, h, g.RGBA, g.UNSIGNED_BYTE, p); g.bindFramebuffer(g.READ_FRAMEBUFFER, f); g.bindBuffer(g.PIXEL_PACK_BUFFER, b);
    const t = document.createElement('canvas'), x = (t.width = l, t.height = h, t.getContext('2d', { willReadFrequently: true })), d = x.createImageData(l, h); let s = [0, 0, 0];
    for (let y = 0; y < h; y++) d.data.set(p.subarray((h - 1 - y) * l * 4, (h - y) * l * 4), y * l * 4);
    for (let i = 0; i < d.data.length; i += 4) { d.data[i + 3] = 255; s[0] += d.data[i]; s[1] += d.data[i + 1]; s[2] += d.data[i + 2]; }
    x.putImageData(d, 0, 0); ok({ l: l, h: h, ton: s.map(v => Math.round(v / l / h)).join('.'), image: t.toDataURL('image/jpeg', 0.85).split(',')[1] });
  });
});
exports.interne = { TOUCHE, GUETTE, VUE };
/*
 * Les Mac virtuels de GitHub n’ont pas de quoi accélérer une toile : rien ne s’y relit, ne s’y colle, ne s’y répète, une image du jeu (ImageBitmap) arrive vide à la
 * carte graphique, et réduite ou coupée elle ne contient plus rien (le sol du jeu d’avion est alors noir ou bleu, version en ligne comprise). Une toile « de lecture » vit
 * dans la mémoire du processeur, et là tout marche. À poser dans la page avant de lancer un jeu ; rend « ordinaires » si la machine s’en passe (un vrai Mac).
 */
exports.toilesDeLecture = force => {
  const G = HTMLCanvasElement.prototype.getContext; if (G.doux) return 'de lecture';
  if (!force) { const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d'); x.fillRect(0, 0, 8, 8); try { if (x.getImageData(1, 1, 1, 1).data[3] === 255) return 'ordinaires'; } catch (e) { /* une machine virtuelle */ } }
  HTMLCanvasElement.prototype.getContext = function (n, o) { return n === '2d' ? G.call(this, n, Object.assign({}, o, { willReadFrequently: true })) : G.apply(this, arguments); }; HTMLCanvasElement.prototype.getContext.doux = true;
  const P = WebGL2RenderingContext.prototype;
  ['texImage2D', 'texSubImage2D', 'texImage3D', 'texSubImage3D'].forEach(k => {
    const f = P[k]; P[k] = function () {
      const a = [].slice.call(arguments), n = a.length - 1, q = a[n]; if (!(q instanceof ImageBitmap)) return f.apply(this, a);
      const c = document.createElement('canvas'), haut = this.getParameter(this.UNPACK_FLIP_Y_WEBGL), alpha = this.getParameter(this.UNPACK_PREMULTIPLY_ALPHA_WEBGL); c.width = q.width; c.height = q.height; if (q.width) c.getContext('2d').drawImage(q, 0, 0); a[n] = c;
      if (haut) this.pixelStorei(this.UNPACK_FLIP_Y_WEBGL, false); if (alpha) this.pixelStorei(this.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);          /* une ImageBitmap ne connaît pas ces deux réglages, une toile si */
      try { return f.apply(this, a); } finally { if (haut) this.pixelStorei(this.UNPACK_FLIP_Y_WEBGL, true); if (alpha) this.pixelStorei(this.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); c.width = c.height = 0; }
    };
  });
  const B = window.createImageBitmap;                      /* un fichier passe tel quel ; réduire ou couper une image se fait sur une toile, qui la remplace */
  window.createImageBitmap = async function (q, x, y, l, h, o) {
    const coupe = typeof x === 'number', op = (coupe ? o : x) || {}; if (!coupe && q instanceof Blob && !op.resizeWidth && !op.resizeHeight) return B.apply(this, arguments);
    const im = q instanceof Blob ? await B.call(this, q) : q; if (!coupe) { x = y = 0; l = im.width; h = im.height; }
    const c = document.createElement('canvas'); c.width = op.resizeWidth || Math.round(l * (op.resizeHeight || h) / h); c.height = op.resizeHeight || Math.round(h * c.width / l); const d = c.getContext('2d');
    if (op.resizeQuality) d.imageSmoothingQuality = op.resizeQuality; d.drawImage(im, x, y, l, h, 0, 0, c.width, c.height); if (im !== q) im.close(); c.close = () => { c.width = c.height = 0; }; return c;
  };
  return 'de lecture';
};
exports.ouvrir = async function (o) {
  const iphone = o.sur === 'iphone', port = o.port || 4455, tel = iphone ? exports.telephone(o.appareil) : null, dit = [];
  if (iphone) { sh('open -a Simulator --args -CurrentDeviceUDID ' + tel.id); await attends(5000); if (o.calme) await exports.calme(); }
  let D = null;
  const lance = () => { const x = D = spawn('/usr/bin/safaridriver', ['-p', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] }); x.stdout.on('data', q => dit.push(String(q))); x.stderr.on('data', q => dit.push(String(q))); x.on('exit', (c, sig) => { dit.push('safaridriver sorti (' + c + ', ' + sig + ')\n'); if (D === x) D = null; }); };
  function demande(m, u, corps, delai) {
    return new Promise((ok, non) => {
      const d = corps === undefined ? '' : JSON.stringify(corps), q = http.request({ host: 'localhost', port, method: m, path: u, headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(d) } }, r => {
        let b = ''; r.setEncoding('utf8'); r.on('data', x => { b += x; }); r.on('end', () => {
          let v; try { v = JSON.parse(b).value; } catch (e) { return non(new Error('réponse illisible (' + r.statusCode + ') : ' + b.slice(0, 300))); }
          if (v && v.error) return non(Object.assign(new Error(v.error + ' : ' + String(v.message).slice(0, 300)), { code: v.error })); ok(v);
        });
      });
      /* personne n’écoute : Node rend une erreur sans texte, sa cause est dans le code */
      q.on('error', e => non(e.message ? e : new Error(e.code || String(e)))); q.setTimeout(delai || 300000, () => q.destroy(new Error('le pilote ne répond plus'))); q.end(d);
    });
  }
  /* une machine qui allume un iPhone simulé peut mettre une minute à lancer le pilote : on attend qu’il réponde, et on le relance s’il est tombé */
  for (const t0 = Date.now(); ;) { if (!D) lance(); await attends(1500); try { await demande('GET', '/status', undefined, 20000); break; } catch (e) { if (Date.now() - t0 > 240000) { if (D) D.kill(); throw new Error('safaridriver ne répond pas : ' + e.message + '\n' + dit.join('') + sh('uptime; ps -axo pcpu,pid,comm -r | head -8')); } } }
  const veut = iphone ? { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': tel.id } : { browserName: 'Safari' };
  let s, essai = 0; for (;;) { try { s = await demande('POST', '/session', { capabilities: { alwaysMatch: veut } }, 300000); break; } catch (e) { dit.push('session ' + ++essai + ' : ' + e.message + '\n'); if (essai >= (o.essais || 5)) { if (D) D.kill(); throw new Error(e.message + '\n' + dit.join('')); }
    /* un iPhone à peine allumé fait attendre la première session, et la suivante trouve Safari « déjà pris » : on ferme les deux, et l’on recommence à neuf */
    if (iphone) { if (D) { D.kill('SIGKILL'); await attends(1500); } sh('pkill -9 safaridriver; xcrun simctl terminate ' + tel.id + ' com.apple.mobilesafari', 60000); await attends(12000); if (!D) lance(); } await attends(8000); } }
  const B = '/session/' + s.sessionId, W = { sur: o.sur, telephone: tel, capacites: s.capabilities, dit, essais: essai + 1 };
  await demande('POST', B + '/timeouts', { script: 280000, pageLoad: 180000, implicit: 0 });
  W.demande = (m, u, c, t) => demande(m, B + u, c, t);
  W.va = u => demande('POST', B + '/url', { url: u });
  W.ev = (f, ...a) => demande('POST', B + '/execute/sync', { script: 'return (' + f + ').apply(null, arguments);', args: a });
  /* f rend une promesse. La pile de Safari ne redit pas le message de l’erreur : on donne les deux */
  W.evp = async (f, ...a) => { const r = await demande('POST', B + '/execute/async', { script: 'var A = [].slice.call(arguments), fin = A.pop(); Promise.resolve().then(function () { return (' + f + ').apply(null, A); }).then(function (v) { fin({ v: v === undefined ? null : v }); }, function (e) { fin({ e: String(e) + (e && e.stack ? " | " + String(e.stack).replace(String(e), "") : "") }); });', args: a }); if (r && r.e) throw new Error(r.e); return r && r.v; };
  W.attends = async (f, delai, ...a) => { const t = Date.now(); for (;;) { const v = await W.ev(f, ...a); if (v) return v; if (Date.now() - t > (delai || 60000)) throw new Error('attente trop longue : ' + String(f).replace(/\s+/g, ' ').slice(0, 200)); await attends(200); } };
  W.trouve = async sel => { const e = await demande('POST', B + '/element', { using: 'css selector', value: sel }); return e[Object.keys(e)[0]]; };
  /* Sur l’iPhone simulé, la bulle de bienvenue de Safari (« View Bookmarks… ») avale les appuis du pilote : c’est la page qui appuie, comme le ferait un doigt */
  W.clique = async sel => {
    if (iphone) return W.ev(TOUCHE, sel);
    const va = async () => demande('POST', B + '/element/' + await W.trouve(sel) + '/click', {});
    try { return await va(); } catch (e) { if (!/intercept/.test(e.message)) throw e; await W.ev(sel => { document.querySelector(sel).scrollIntoView({ block: 'center' }); return 1; }, sel); await attends(400); return va(); }      // il était sous l’en-tête
  };
  /* un vrai doigt (ou la souris), posé en (x, y) de la fenêtre pendant ms ; vraiDoigt : par le pilote toujours, même sur l’iPhone, une fois la bulle fermée */
  W.doigt = (x, y, ms) => iphone ? W.ev(TOUCHE, [x, y]) : W.vraiDoigt(x, y, ms);
  W.vraiDoigt = (x, y, ms) => demande('POST', B + '/actions', { actions: [{ type: 'pointer', id: 'doigt', parameters: { pointerType: iphone ? 'touch' : 'mouse' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: ms || 80 }, { type: 'pointerUp', button: 0 }] }] });
  W.image = async f => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (iphone) { sh('xcrun simctl io ' + tel.id + ' screenshot ' + JSON.stringify(f)); if (fs.existsSync(f)) return; }      // tout l’écran, barres de Safari comprises
    fs.writeFileSync(f, Buffer.from(await demande('GET', B + '/screenshot'), 'base64'));
  };
  /* ce que dessine le jeu en 3D, relu dans la carte graphique : sur l’image du pilote, c’est un trou */
  W.vue = async f => { const d = await W.evp(VUE); if (!d) return null; fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(d.image, 'base64')); return d.l + ' × ' + d.h + ', ton moyen ' + d.ton; };
  /* à poser une fois la page chargée ; fautes() les rend et les oublie, avec le message que le joueur lirait */
  W.guette = () => W.ev(GUETTE);
  W.fautes = async () => { try { return await W.ev(() => { const l = (window.__fautes || []).splice(0), e = document.querySelector('.az-erreur, .co-erreur, .error'); if (e && e.textContent) l.push('à l’écran : ' + e.textContent.trim().slice(0, 200)); return l; }); } catch (e) { return ['page muette : ' + e.message.slice(0, 120)]; } };
  W.taille = (l, h) => demande('POST', B + '/window/rect', { x: 0, y: 0, width: l, height: h });
  W.fermer = async () => { try { await demande('DELETE', B, undefined, 20000); } catch (e) { /* déjà tombée */ } if (D) D.kill(); };
  return W;
};

/* de l’accueil au menu d’un jeu, par sa tuile. La première visite installe le service worker, et la page peut se recharger d’elle-même : on retape alors la tuile.
   Le doigt d’abord ; au troisième essai, le clic de la page (et on le dit). Rend le nombre d’essais */
exports.entre = async function (W, jeu, menu, image) {
  for (let i = 1; i <= 6; i++) {
    await W.attends(jeu => [...document.querySelectorAll('.game-tile[data-g="' + jeu + '"]')].some(e => e.getBoundingClientRect().width > 0), 60000, jeu); await attends(i === 1 ? 2500 : 800);
    const r = await W.ev((jeu, tape) => { window.__vie = 'debout'; const x = [...document.querySelectorAll('.game-tile[data-g="' + jeu + '"]')].find(e => e.getBoundingClientRect().width > 0); document.querySelectorAll('#tuile-essai').forEach(e => e.removeAttribute('id')); x.id = 'tuile-essai'; x.scrollIntoView({ block: 'center' }); if (tape) x.click(); const b = x.getBoundingClientRect(); return [Math.round(b.left + b.width / 2), Math.round(b.top + b.height / 2), innerWidth, innerHeight]; }, jeu, i > 3);
    await attends(500); if (i <= 3) { if (i % 2) await W.clique('#tuile-essai'); else await W.doigt(r[0], r[1]); }
    try { await W.attends(m => !!document.querySelector(m) && window.__vie === 'debout', 9000, menu); if (i > 1) console.log('    menu ouvert au ' + i + 'e essai' + (i > 3 ? ', sans le doigt' : '')); return i; } catch (e) {
      console.log('    la tuile n’a pas ouvert le menu (essai ' + i + ', ' + JSON.stringify(r) + ') : ' + JSON.stringify(await W.ev(() => ({ vie: window.__vie, ecran: (document.querySelector('.screen.active') || {}).id, texte: document.body.innerText.replace(/\s+/g, ' ').slice(0, 160), erreurs: window.__erreurs }))));
      if (image) await W.image(image.replace(/\.png$/, '-' + i + '.png'));
    }
  }
  throw new Error('le menu de « ' + jeu + ' » ne s’ouvre pas');
};

/* couche l’iPhone simulé : seul le menu du simulateur sait le faire (⌘←). Rend vrai si la page est en largeur */
exports.couche = async function (W) {
  for (let i = 0; i < 3 && !await W.ev(() => innerWidth > innerHeight); i++) { W.dit.push('couche : ' + sh('osascript -e \'tell application "Simulator" to activate\' -e \'delay 1\' -e \'tell application "System Events" to key code 123 using command down\'', 30000) + '\n'); await attends(3000); }
  return W.ev(() => innerWidth > innerHeight);
};

/* la mémoire des processus de WebKit, en Mo : celle que l’iPhone compte avant de fermer une page (« footprint »), page et puce graphique à part */
exports.memoire = function () {
  const r = { page: 0, puce: 0, detail: [] };
  sh('ps -axo pid=,comm=').split('\n').forEach(q => {
    const m = /^\s*(\d+)\s+(.*com\.apple\.WebKit\.(WebContent|GPU).*)$/.exec(q); if (!m) return;
    const t = sh('sudo -n footprint ' + m[1] + ' 2>/dev/null | head -4', 40000), v = /(?:Footprint|phys_footprint)\s*:?\s*([\d.]+)\s*(KB|MB|GB|B)/i.exec(t); if (!v) return;
    const mo = +v[1] * { B: 1 / 1048576, KB: 1 / 1024, MB: 1, GB: 1024 }[v[2].toUpperCase()], c = m[3] === 'GPU' ? 'puce' : 'page';
    r.detail.push(c + ' ' + m[1] + ' ' + Math.round(mo)); r[c] = Math.max(r[c], Math.round(mo));
  });
  return r;
};
