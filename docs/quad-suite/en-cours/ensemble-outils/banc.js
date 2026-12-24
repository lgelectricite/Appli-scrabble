/* banc.js : un seul navigateur garde ouvert, des commandes envoyees au fil de l'eau (la machine est partagee : on ne recharge pas tout a chaque question).
 *   node banc.js ouvre [nom] [l] [h] [ech]     demarre (a lancer en arriere-plan) ; ecoute sur journaux/<nom>.sock
 *   node banc.js <nom> '<code>'                execute du code async avec page, photo(nom), dort(ms), ev(fn, arg), touche(...) ; imprime le resultat (JSON) */
const net = require('net'), fs = require('fs'), path = require('path');
const ICI = path.resolve(__dirname, '..'), J = path.join(ICI, 'journaux');
const a = process.argv.slice(2);
if (a[0] === 'ouvre') ouvre(a[1] || 'banc', +a[2] || 844, +a[3] || 390, +a[4] || 1); else envoie(a[0], a[1] === '-' ? fs.readFileSync(0, 'utf8') : a[1]);
function envoie(nom, code) {
  const s = net.connect(path.join(J, nom + '.sock')); let r = '';
  s.on('connect', () => s.end(code)); s.on('data', d => { r += d; }); s.on('end', () => { process.stdout.write(r + '\n'); process.exit(0); }); s.on('error', e => { console.log('banc ferme : ' + e.message); process.exit(1); });
}
async function ouvre(nom, l, h, ech) {
  const A = require('./amis.js'); const relais = await A.relais(8842), amis = {};
  const { chromium } = require('/opt/node-tools/node_modules/playwright');
  const b = await chromium.launch({ args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--js-flags=--expose-gc'] });
  const g = { l, h, ech, console: [] };
  let ctx, page, cdp;
  async function neuve(L, H, E) {
    if (ctx) await ctx.close();
    g.l = L || g.l; g.h = H || g.h; g.ech = E || g.ech;
    ctx = await b.newContext({ viewport: { width: g.l, height: g.h }, deviceScaleFactor: g.ech, hasTouch: true, isMobile: true, serviceWorkers: 'block' });
    page = await ctx.newPage(); cdp = await ctx.newCDPSession(page);
    page.on('console', m => { const t = m.type() + ' ' + m.text(); if (!/GPU stall due to ReadPixels/.test(t)) g.console.push(t.slice(0, 1200)); }); page.on('pageerror', e => g.console.push('ERREUR ' + (e.stack || e).slice(0, 1500))); page.on('requestfailed', q => g.console.push('rate ' + q.url()));
    page.on('crash', () => g.console.push('PAGE PERDUE'));
    await page.goto('http://127.0.0.1:8832/atelier/essai.html', { waitUntil: 'load' });
    return 'ok';
  }
  const dort = ms => new Promise(ok => setTimeout(ok, ms));
  const photo = async (n, opt) => { const f = path.join(ICI, 'captures', n + '.png'); await page.screenshot(Object.assign({ path: f, timeout: 100000 }, opt || {})); return f; };
  const doigts = (type, pts) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: pts.map((p, i) => ({ x: p[0], y: p[1], id: p[2] === undefined ? i : p[2] })) });
  await neuve(l, h, ech);
  const f = path.join(J, nom + '.sock'); try { fs.unlinkSync(f); } catch (e) { /* neuf */ }
  let file = Promise.resolve();
  net.createServer({ allowHalfOpen: true }, s => {
    let c = ''; s.on('data', d => { c += d; }); s.on('error', () => { });
    s.on('end', () => {
      file = file.then(async () => {
        let r; const avant = g.console.length;
        try { r = await new (Object.getPrototypeOf(async function () { }).constructor)('page', 'photo', 'dort', 'doigts', 'cdp', 'neuve', 'g', 'b', 'A', 'amis', c)(page, photo, dort, doigts, cdp, neuve, g, b, A, amis); r = JSON.stringify(r, null, 1); } catch (e) { r = 'ECHEC ' + (e.stack || e).slice(0, 2500); }
        const n = g.console.slice(avant); if (n.length) r += '\n--- console\n' + n.slice(0, 40).join('\n');
        try { s.end(String(r)); } catch (e) { /* parti */ }
      });
    });
  }).listen(f);
  fs.writeFileSync(path.join(J, nom + '.pid'), String(process.pid));
  process.on('SIGTERM', async () => { try { await b.close(); } catch (e) { /* deja */ } process.exit(0); });
  console.log('pret ' + process.pid);
}
