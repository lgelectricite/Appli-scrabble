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

/* l’iPhone simulé : celui que l’on demande, à défaut le plus récent qui soit là ; allumé, prêt à recevoir Safari */
exports.telephone = function (nom) {
  const l = JSON.parse(sh('xcrun simctl list -j devices available', 120000).replace(/^[^{]*/, '')).devices, tous = [];
  Object.keys(l).filter(k => /iOS/.test(k)).sort().reverse().forEach(k => l[k].forEach(a => { if (/^iPhone/.test(a.name)) tous.push({ id: a.udid, nom: a.name, ios: k.replace(/^.*iOS-/, '').replace(/-/g, '.') }); }));
  const a = tous.find(q => q.nom === nom) || tous.find(q => /^iPhone \d+$/.test(q.nom)) || tous[0]; if (!a) throw new Error('aucun iPhone simulé sur cette machine');
  a.demarre = sh('xcrun simctl boot ' + a.id + '; xcrun simctl bootstatus ' + a.id + ' -b | tail -1', 600000);
  return a;
};

exports.ouvrir = async function (o) {
  const iphone = o.sur === 'iphone', port = o.port || 4455, tel = iphone ? exports.telephone(o.appareil) : null, dit = [];
  if (iphone) { sh('open -a Simulator --args -CurrentDeviceUDID ' + tel.id); await attends(5000); }
  const D = spawn('/usr/bin/safaridriver', ['-p', String(port)], { stdio: ['ignore', 'pipe', 'pipe'] }); D.stdout.on('data', x => dit.push(String(x))); D.stderr.on('data', x => dit.push(String(x))); await attends(1500);
  function demande(m, u, corps, delai) {
    return new Promise((ok, non) => {
      const d = corps === undefined ? '' : JSON.stringify(corps), q = http.request({ host: 'localhost', port, method: m, path: u, headers: { 'content-type': 'application/json; charset=utf-8', 'content-length': Buffer.byteLength(d) } }, r => {
        let b = ''; r.setEncoding('utf8'); r.on('data', x => { b += x; }); r.on('end', () => {
          let v; try { v = JSON.parse(b).value; } catch (e) { return non(new Error('réponse illisible (' + r.statusCode + ') : ' + b.slice(0, 300))); }
          if (v && v.error) return non(Object.assign(new Error(v.error + ' : ' + String(v.message).slice(0, 300)), { code: v.error })); ok(v);
        });
      });
      q.on('error', non); q.setTimeout(delai || 300000, () => q.destroy(new Error('le pilote ne répond plus'))); q.end(d);
    });
  }
  const veut = iphone ? { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': tel.id } : { browserName: 'Safari' };
  let s, essai = 0; for (;;) { try { s = await demande('POST', '/session', { capabilities: { alwaysMatch: veut } }, 300000); break; } catch (e) { dit.push('session ' + ++essai + ' : ' + e.message + '\n'); if (essai >= (o.essais || 5)) { D.kill(); throw new Error(e.message + '\n' + dit.join('')); } await attends(8000); } }
  const B = '/session/' + s.sessionId, W = { sur: o.sur, telephone: tel, capacites: s.capabilities, dit, essais: essai + 1 };
  await demande('POST', B + '/timeouts', { script: 280000, pageLoad: 180000, implicit: 0 });
  W.demande = (m, u, c, t) => demande(m, B + u, c, t);
  W.va = u => demande('POST', B + '/url', { url: u });
  W.ev = (f, ...a) => demande('POST', B + '/execute/sync', { script: 'return (' + f + ').apply(null, arguments);', args: a });
  /* f rend une promesse */
  W.evp = async (f, ...a) => { const r = await demande('POST', B + '/execute/async', { script: 'var A = [].slice.call(arguments), fin = A.pop(); Promise.resolve().then(function () { return (' + f + ').apply(null, A); }).then(function (v) { fin({ v: v === undefined ? null : v }); }, function (e) { fin({ e: String(e && e.stack || e) }); });', args: a }); if (r && r.e) throw new Error(r.e); return r && r.v; };
  W.attends = async (f, delai, ...a) => { const t = Date.now(); for (;;) { const v = await W.ev(f, ...a); if (v) return v; if (Date.now() - t > (delai || 60000)) throw new Error('attente trop longue : ' + String(f).replace(/\s+/g, ' ').slice(0, 200)); await attends(200); } };
  W.trouve = async sel => { const e = await demande('POST', B + '/element', { using: 'css selector', value: sel }); return e[Object.keys(e)[0]]; };
  W.clique = async sel => demande('POST', B + '/element/' + await W.trouve(sel) + '/click', {});
  /* un vrai doigt (ou la souris), posé en (x, y) de la fenêtre pendant ms */
  W.doigt = (x, y, ms) => demande('POST', B + '/actions', { actions: [{ type: 'pointer', id: 'doigt', parameters: { pointerType: iphone ? 'touch' : 'mouse' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(x), y: Math.round(y) }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: ms || 80 }, { type: 'pointerUp', button: 0 }] }] });
  W.image = async f => {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    if (iphone) { sh('xcrun simctl io ' + tel.id + ' screenshot ' + JSON.stringify(f)); if (fs.existsSync(f)) return; }      // tout l’écran, barres de Safari comprises
    fs.writeFileSync(f, Buffer.from(await demande('GET', B + '/screenshot'), 'base64'));
  };
  W.taille = (l, h) => demande('POST', B + '/window/rect', { x: 0, y: 0, width: l, height: h });
  W.fermer = async () => { try { await demande('DELETE', B, undefined, 20000); } catch (e) { /* déjà tombée */ } D.kill(); };
  return W;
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
