/*
 * « Crampons » sur un banc : une partie reste ouverte dans un navigateur d’essai, et l’on y joue de petits scripts, autant qu’on veut, sans la relancer. C’est là qu’ont été vus, puis corrigés, presque tous les
 * défauts de la vidéo du 27 décembre 2026 : ce que voit le joueur en roulant, image après image, et pas seulement à l’arrêt.
 *
 *   GG_URL=http://localhost:8642/index.html node tests/outils/banc-quad.js <dossier> [port]        port : 8890 sans rien dire. DPR=2 : deux points d’écran par point.
 *   curl -s --data-binary @script.js http://127.0.0.1:8890/                                        joue le script, rend du JSON : { ok, r, ms, err }
 *   curl -s --data-binary @script.js http://127.0.0.1:8890/fond/<nom>                              la même chose sans attendre : le résultat vient dans <dossier>/traces/<nom>.json
 *   curl -s http://127.0.0.1:8890/etat                                                             { occupe, depuis (s), note (B.note) }
 *   curl -s -d fin http://127.0.0.1:8890/                                                          ferme tout
 *
 * Un script est le corps d’une fonction asynchrone ; il reçoit B, page (Playwright), fs et path. Exemple :
 *   await B.recharger(); await B.lancer({ carte: 'esterel', machine: 'grillon', heure: 13, ciel: 'beau', qualite: 'normale' });
 *   await B.poser(531, 981, 220, { vue: 'poursuite' });                                             x et z depuis le coin nord-ouest de la carte, cap en degrés
 *   const d = await B.rouler(3, { gaz: 1, bois: 220, trace: 1 });                                   trois secondes de jeu, gaz à fond, en se faufilant entre les arbres
 *   await B.photo('essai/bois'); return d;                                                          <dossier>/essai/bois.jpg
 *
 * Dans la page, « J » (banc-quad-page.js) : J.P est la partie. J.pop : ce qui apparaît d’un coup sous les yeux ; J.fixe : ce qui clignote, caméra arrêtée ; J.ombres : l’échange de la carte d’ombres ; J.visible : la part
 * de la machine que l’on voit vraiment ; J.tonneau, J.arbre, J.fou : un tonneau, un tronc, un joueur maladroit ; J.route : le conducteur du jeu sur une route. Le temps n’avance qu’à la main, et rien n’est peint entre deux
 * photos : ce que l’on voit ne dépend pas de la vitesse de la machine d’essai.
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const DOSSIER = process.argv[2], port = +(process.argv[3] || 8890), SITE = process.env.GG_URL || 'http://localhost:8642/index.html', DPR = +(process.env.DPR || 1);
if (!DOSSIER) { console.log('GG_URL=… node tests/outils/banc-quad.js <dossier> [port]'); process.exit(2); }
/* avant la page : l’horloge suit celle du jeu, que l’on avance à la main ; rien n’est peint à l’écran tant que window.PEINDRE est faux ; et l’on garde la scène et la caméra du dernier rendu */
function avant(o) {
  let k = 0; const vrai = performance.now.bind(performance); performance.now = () => { const t = vrai() + k; return o.horloge ? Math.floor(t) : t; }; window.HEURE = s => { k = s * 1000 - vrai(); }; window.VRAI = vrai; window.PEINDRE = true;
  delete Element.prototype.requestFullscreen; delete Element.prototype.webkitRequestFullscreen;
  let T, W; const garde = K => function (q) { const r = new K(q), rend = r.render; r.render = function (a, b) { if (!r.getRenderTarget() && b && b.isPerspectiveCamera) { window.RENDU = r; window.SCENE = a; window.CAMERA = b; } if (window.PEINDRE || r.getRenderTarget()) return rend.apply(r, arguments); }; return r; };
  Object.defineProperty(window, 'THREE', { configurable: true, get: () => T, set: v => { T = v; Object.defineProperty(v, 'WebGLRenderer', { configurable: true, enumerable: true, get: () => W, set: K => { W = garde(K); } }); } });
}
const PAGE = path.join(__dirname, 'banc-quad-page.js'), dans = () => fs.readFileSync(PAGE, 'utf8');
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await b.newContext({ viewport: { width: 956, height: 440 }, deviceScaleFactor: DPR, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), page = await ctx.newPage(), err = [];
  page.setDefaultTimeout(900000); page.on('pageerror', e => err.push('PAGE ' + e.message)); page.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/Failed to load resource|GPU stall|GL Driver/.test(m.text())) err.push(m.type() + ' ' + m.text().slice(0, 300)); });
  await page.addInitScript(avant, { horloge: 1 }); await page.route(u => u.hostname !== new URL(SITE).hostname, r => r.abort());
  await page.goto(SITE); await page.waitForFunction(() => window.GG && GG.byId && GG.byId.quad && GG.sim && GG.sim.quadCharge);
  await page.evaluate(dans());
  const B = {
    err, page,
    recharger: async () => { await page.goto(SITE); await page.waitForFunction(() => window.GG && GG.byId && GG.byId.quad && GG.sim && GG.sim.quadCharge); await page.evaluate(dans()); },
    lancer: o => page.evaluate(o => J.lancer(o), o),
    poser: (x, z, cap, o) => page.evaluate(([x, z, cap, o]) => J.poser(x, z, cap, o || {}), [x, z, cap, o]),
    rouler: (s, o) => page.evaluate(([s, o]) => J.rouler(s, o || {}), [s, o]),
    /* photo : l'image seule, prise dans la page juste après le rendu (sans le tableau de bord) ; ecran : toute la page */
    photo: async (nom, o) => { const u = await page.evaluate(o => J.photo(o || {}), o), f = path.join(DOSSIER, nom + '.jpg'); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, Buffer.from(u.split(',')[1], 'base64')); return f; },
    ecran: async (nom, o) => { await page.evaluate(o => J.peindre(o || {}), o); const f = path.join(DOSSIER, nom + '.png'); fs.mkdirSync(path.dirname(f), { recursive: true }); await page.screenshot({ path: f }); return f; },
    /* film : n images, une toutes les « pas » secondes de jeu ; chaque pas de 1/60 s est calculé, seule l'image gardée est peinte (tout : toutes les images sont peintes) */
    film: async (nom, n, pas, o) => { o = o || {}; const l = []; for (let i = 0; i < n; i++) { const r = await page.evaluate(([s, o]) => J.rouler(s, o), [pas, o]); l.push(r); if (o.ecran) await B.ecran(nom + '-' + String(i).padStart(3, '0'), o); else await B.photo(nom + '-' + String(i).padStart(3, '0'), o); } return l; }
  };
  http.createServer((q, r) => { let c = ''; q.on('data', d => { c += d; }); q.on('end', async () => {
    const t0 = Date.now(); let R; const n = err.length, fond = /^\/fond\/([\w-]+)$/.exec(q.url); if (q.url === '/etat') { r.end(JSON.stringify({ occupe: B.occupe || 0, depuis: B.debut ? Math.round((Date.now() - B.debut) / 1000) : 0, note: B.note || '' })); return; }
    if (c.trim() === 'fin') { r.end('{"ok":true,"r":"fin"}'); await b.close(); process.exit(0); }
    if (fond) { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end('{"ok":true,"r":"parti"}'); } B.occupe = (B.occupe || 0) + 1; B.debut = t0;
    try { const F = Object.getPrototypeOf(async function () { }).constructor; R = { ok: true, r: await new F('B', 'page', 'fs', 'path', c)(B, page, fs, path) }; } catch (e) { R = { ok: false, e: String(e.stack || e).slice(0, 1500) }; }
    R.ms = Date.now() - t0; B.occupe--; B.debut = 0; if (err.length > n) R.err = err.slice(n).slice(0, 12); if (fond) { fs.mkdirSync(path.join(DOSSIER, 'traces'), { recursive: true }); fs.writeFileSync(path.join(DOSSIER, 'traces', fond[1] + '.json'), JSON.stringify(R)); } else { r.writeHead(200, { 'Content-Type': 'application/json' }); r.end(JSON.stringify(R)); }
  }); }).listen(port, '127.0.0.1', () => console.log('banc prêt sur ' + port));
})().catch(e => { console.error('ARRET ' + (e.stack || e)); process.exit(1); });
